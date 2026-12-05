import { readSimulatedCardPayment } from "./receipt-presentation.js";
import { readInvoiceTyping } from "./invoice-typing.js";
import { deliversAsFullInvoice } from "./invoice-selection.js";
import { readSaleLetterhead } from "./sale-letterhead.js";
import "./errors.js";
import { eq } from "drizzle-orm";
import {
  invoiceSeries,
  readTaxpayer,
  saleSettlements,
  sales,
  saleLines,
  workingOrderLines,
  type Transaction,
} from "@waitron/db";
import { formatInvoiceNumber, receiptGrosses } from "@waitron/core";
import type { FiscalBackend } from "@waitron/fiscal";
import {
  AppError,
  centsToDecimal,
  saleId as brandSaleId,
  subtractDecimal,
  thousandthsToDecimal,
  resolveReceiptTrim,
} from "@waitron/shared";
import { readReceiptLanguage } from "@waitron/menu";
import type { TradingContext } from "./trading-context.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import { receiptLines } from "./receipt-adjustments.js";
import { markGivenBackInPart } from "./corrective-lines-in-part.js";
import { withPrintedParts } from "./printed-set-menu-parts.js";
import { readVersionLines } from "./restated-receipt-lines.js";
import { readReceiptOrder } from "./receipt-order.js";
import { readAdvanceOrderLabel } from "./advance-order-label.js";
import { readReceiptGuests } from "./receipt-guests.js";
import { resolvePrintedLogo } from "./receipt-venue-logo.js";
import { readSalePayments } from "./sale-payments.js";
import { readDeferredPayment } from "./receipt-deferred-payment.js";
import { receiptQr } from "./till-sale.js";
import { VENUE_SERVICE } from "./modules.js";

/** The A4 document of a sale delivered as a full invoice; refuses any other sale. */
export function readInvoiceDocument(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  saleId: string,
): Promise<ReceiptDocumentInput> {
  return readDocument(backend, tx, cfg, saleId, deliversAsFullInvoice);
}

export function readReceiptEmailDocument(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  saleId: string,
): Promise<ReceiptDocumentInput> {
  return readDocument(backend, tx, cfg, saleId, () => true);
}

async function readDocument(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  saleId: string,
  admits: (sale: typeof sales.$inferSelect) => boolean,
): Promise<ReceiptDocumentInput> {
  const [issued] = await tx
    .select({ sale: sales, code: invoiceSeries.code, settlementId: saleSettlements.id })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .where(eq(sales.id, saleId));
  if (issued === undefined) throw new AppError("invoice_delivery.not_found", {});
  const { sale } = issued;
  if (!admits(sale)) throw new AppError("invoice_delivery.full_invoice_required", {});
  const { total, vatBreakdown, lines } = await readVersionLines(tx, sale, (printed) =>
    documentLines(tx, printed),
  );
  const filed = await backend.filedReceiptFor(tx, brandSaleId(saleId));
  const taxpayer = filed?.issuer === undefined ? await readTaxpayer(tx) : null;
  if (filed?.issuer === undefined && taxpayer === null) throw new Error("Invoice has no taxpayer");
  const issuer = {
    venueName: filed?.issuer?.legalName ?? taxpayer!.legalName,
    nif: filed?.issuer?.taxId ?? taxpayer!.taxId,
    ...(sale.taxpayerDomicile === null ? {} : { domicile: sale.taxpayerDomicile }),
  };
  const diagnostic = (event: {
    operation: string;
    code: string;
    receiptId?: 1;
    departmentId?: string;
  }) => console.warn("receipt.optional_read_failed", event);
  const header = await readSaleLetterhead(tx, sale);
  const current = await readReceiptLanguage(tx);
  const department =
    header?.departmentId == null
      ? null
      : await VENUE_SERVICE.readPrintedDepartmentReceipt(
          tx,
          {
            ...cfg,
            receiptLanguages: [...new Set([sale.locale, current.locale])],
            receiptDiagnostic: diagnostic,
          },
          header.departmentId,
          "80mm",
        );
  const { venue, logo } = await resolvePrintedLogo(tx, department, "80mm", diagnostic);
  const authored = department?.receipt ?? null;
  const receipt = resolveReceiptTrim(authored, venue, sale.locale, current.locale);
  const guests = await readReceiptGuests(tx, saleId);
  const deferredPayment = await readDeferredPayment(tx, saleId);
  return {
    issuer,
    receipt,
    logo,
    receiptHeader: header?.departmentId == null ? undefined : header,
    venueAddress: [],
    invoiceLocale: sale.locale,
    namesLocale: sale.invoiceLocales[0]!,
    simulated: cfg.practiceMode,
    simulatedCardPayment: await readSimulatedCardPayment(tx, saleId, cfg.practiceMode === true),
    ...(guests === undefined ? {} : { guests }),
    ...(deferredPayment === undefined ? {} : { deferredPayment }),
    result: {
      ...(sale.workingOrderId === null
        ? { orderLabel: null, orderNumber: 0 }
        : await readReceiptOrder(tx, sale.workingOrderId)),
      ...(await readAdvanceOrderLabel(tx, sale)),
      ...(await readInvoiceTyping(tx, sale)),
      issuer,
      locale: sale.locale,
      namesLocale: sale.invoiceLocales[0]!,
      invoiceNumber: formatInvoiceNumber(issued.code, sale.invoiceNumber),
      issuedAt: new Date(sale.issuedAt).toISOString(),
      issuedOffsetMinutes: sale.issuedOffsetMinutes,
      total,
      vatBreakdown,
      ...lines,
      ...(await readSalePayments(tx, sale, issued.settlementId !== null)),
      ...receiptQr(backend, filed?.verificationUrl),
    },
  };
}

/** The lines `sale`'s A4 document prints of its own rows, and the rows that are not advances. */
async function documentLines(tx: Transaction, sale: typeof sales.$inferSelect) {
  const rows = withPrintedParts(
    await tx
      .select()
      .from(saleLines)
      .where(eq(saleLines.saleId, sale.id))
      .orderBy(saleLines.lineNo),
  );
  const byId = new Map(rows.map((row) => [row.id, row.lineNo]));
  const filedGrosses = receiptGrosses(rows, sale.vatBreakdown);
  // `receiptLines` adds the lines that take an advance off, naming each advance.
  const dishes = rows.filter((row) => row.advanceRole !== "deduction");
  const orderLines =
    sale.workingOrderId === null
      ? []
      : await tx
          .select({ id: workingOrderLines.id, lineNo: workingOrderLines.lineNo })
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, sale.workingOrderId));
  const orderIds = new Map(orderLines.map((row) => [row.lineNo, row.id]));
  // Draft ids locate saved adjustments; names and price figures come from sale snapshots.
  const answered = await receiptLines(
    tx,
    sale.workingOrderId,
    {
      lines: dishes.map((row) => ({
        lineNo: row.lineNo,
        descriptions: row.descriptions,
        variantDescriptions: row.variantDescriptions,
        variantName: row.variantName,
        optionSnapshots: row.optionSnapshots,
        unitName: row.unitName,
        unitPrecision: row.unitPrecision,
        quantity: thousandthsToDecimal(row.quantity),
        priceQuantity: thousandthsToDecimal(row.priceQuantity),
        // `receiptLines` adds a divided set menu's part back.
        lineGross:
          row.setMenuPart === null
            ? filedGrosses.get(row.id)!
            : subtractDecimal(filedGrosses.get(row.id)!, centsToDecimal(row.setMenuPart)),
        parentLineNo: row.parentLineId === null ? null : byId.get(row.parentLineId),
        setMenuRole: row.setMenuRole,
      })),
    },
    dishes.map((row) => ({
      id: orderIds.get(row.lineNo) ?? row.id,
      // A correction's lines take none: the bill's comps and discounts were made on the original's.
      listUnitGross:
        sale.correctsSaleId !== null || row.listUnitPriceGross === null
          ? null
          : centsToDecimal(row.listUnitPriceGross),
    })),
    sale.id,
  );
  return {
    dishes,
    lines: { ...answered, lines: await markGivenBackInPart(tx, sale, dishes, answered.lines) },
  };
}
