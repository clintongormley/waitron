import { and, eq, isNull, sql } from "drizzle-orm";
import {
  billReopenings,
  invoiceSeries,
  persons,
  readTaxpayer,
  saleLines,
  saleSettlements,
  sales,
  type Transaction,
} from "@waitron/db";
import { formatInvoiceNumber, soldGrosses } from "@waitron/core";
import type { FiscalBackend } from "@waitron/fiscal";
import {
  AppError,
  type Decimal,
  compareDecimal,
  decimal,
  centsToDecimal,
  saleId as brandSaleId,
  shareByWeight,
  sumDecimals,
  thousandthsToDecimal,
} from "@waitron/shared";
import type { TradingContext } from "./trading-context.js";
import { readAdvanceOrderLabel } from "./advance-order-label.js";
import { markGivenBackInPart } from "./corrective-lines-in-part.js";
import { withPrintedParts } from "./printed-set-menu-parts.js";
import { receiptLines } from "./receipt-adjustments.js";
import { readReceiptIssuer } from "./receipt-issuer.js";
import { readInvoiceTyping } from "./invoice-typing.js";
import { readReceiptOrder } from "./receipt-order.js";
import { readReceiptPresentation } from "./receipt-presentation.js";
import { readVersionLines } from "./restated-receipt-lines.js";
import { readSalePayments } from "./sale-payments.js";
import { receiptQr, type TillSaleResult } from "./till-sale.js";
import { issuedByIdSql, resolveTransactionScope } from "./find-bill-transactions.js";
import {
  hasStoredLines,
  readStoredOrder,
  type GrossOrder,
  type OrderLineIdentity,
} from "./stored-order-lines.js";
import "./errors.js";

/**
 * The sale's bill as stored, null when it has none or the bill has no stored lines; and the bill
 * line each filed row was priced from, as the settled-bill read pairs them: by position in the
 * stored order (`readStoredOrder`), whose line numbers can have gaps where the filed rows' have
 * none. `identities` is null when there is no stored bill or it no longer prices to the filed rows,
 * as stored or with each free item given its share (`freeItemShares`); the receipt then prints one
 * entry per dish, without a percentage. `grosses` holds each row's sold amount.
 */
async function billLinesFiled(
  tx: Transaction,
  workingOrderId: string | null,
  dishes: readonly (typeof saleLines.$inferSelect)[],
  grosses: ReadonlyMap<string, Decimal>,
): Promise<{
  stored: GrossOrder | null;
  identities: Pick<OrderLineIdentity, "id" | "lineIds">[] | null;
}> {
  if (workingOrderId === null || !(await hasStoredLines(tx, workingOrderId))) {
    return { stored: null, identities: null };
  }
  const stored = await readStoredOrder(tx, workingOrderId);
  const same = (a: string, b: string) => compareDecimal(decimal(a), decimal(b)) === 0;
  const filedAs = (amounts: readonly Decimal[] | null) =>
    amounts !== null && amounts.every((amount, i) => same(amount, grosses.get(dishes[i]!.id)!));
  const paired =
    stored.gross.lines.length === dishes.length &&
    stored.gross.lines.every((line, i) =>
      same(line.quantity, thousandthsToDecimal(dishes[i]!.quantity)),
    ) &&
    (filedAs(stored.gross.lines.map((line) => line.lineGross)) ||
      filedAs(freeItemShares(stored.gross.total, dishes, grosses)));
  return {
    stored,
    identities: paired
      ? stored.identities.map(({ id, lineIds }) => ({
          id,
          ...(lineIds === undefined ? {} : { lineIds }),
        }))
      : null,
  };
}

/**
 * The bill's `total` shared over the filed rows by menu price (a row's filed list total, else its
 * total), as `shareFreeItems` shared it at issue; null when no row has a menu price.
 */
function freeItemShares(
  total: Decimal,
  dishes: readonly (typeof saleLines.$inferSelect)[],
  grosses: ReadonlyMap<string, Decimal>,
): Decimal[] | null {
  const menuPrices = dishes.map((row) =>
    row.listGross === null ? grosses.get(row.id)! : centsToDecimal(row.listGross),
  );
  return compareDecimal(sumDecimals(menuPrices), decimal("0")) > 0
    ? shareByWeight(total, menuPrices)
    : null;
}

/** The lines `sale`'s receipt prints of its own filed rows, and the rows that are not advances. */
async function printedLines(tx: Transaction, sale: typeof sales.$inferSelect) {
  const rows = withPrintedParts(
    await tx
      .select()
      .from(saleLines)
      .where(eq(saleLines.saleId, sale.id))
      .orderBy(saleLines.lineNo),
  );
  const byId = new Map(rows.map((row) => [row.id, row.lineNo]));
  const grosses = soldGrosses(rows, sale.vatBreakdown);
  // `receiptLines` adds the lines that take an advance off, naming each advance.
  const dishes = rows.filter((row) => row.advanceRole !== "deduction");
  const bill = await billLinesFiled(tx, sale.workingOrderId, dishes, grosses);
  const { lines: receiptRows, ...billAdjustments } = await receiptLines(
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
        hardwareUnit: row.hardwareUnit,
        quantity: thousandthsToDecimal(row.quantity),
        priceQuantity: thousandthsToDecimal(row.priceQuantity),
        lineGross: grosses.get(row.id)!,
        parentLineNo: row.parentLineId === null ? null : byId.get(row.parentLineId),
        setMenuRole: row.setMenuRole,
      })),
    },
    dishes.map((row, i) => ({
      ...(bill.identities?.[i] ?? { id: row.id }),
      // A correction's lines take none: the bill's comps and discounts were made on the original's.
      listUnitGross:
        sale.correctsSaleId !== null || row.listGross === null || row.listUnitPriceGross === null
          ? null
          : centsToDecimal(row.listUnitPriceGross),
    })),
    sale.id,
    bill.stored,
  );
  // `receiptLines` answers one row per entry of `dishes`, in order, then the advances.
  return {
    dishes,
    lines: {
      ...billAdjustments,
      lines: await markGivenBackInPart(
        tx,
        sale,
        dishes,
        receiptRows.map((line, i) =>
          sale.correctsSaleId !== null &&
          dishes[i]?.setMenuRole === "dish" &&
          dishes[i].listGross !== null &&
          line.listGross === undefined
            ? { ...line, correctsPricedDish: true as const }
            : line,
        ),
      ),
    },
  };
}

/** The lines the receipt of sale `saleId` prints of its filed rows, as {@link readTransactionReceipt}
 * prints them. */
export async function readFiledReceiptLines(
  tx: Transaction,
  saleId: string,
): Promise<Pick<TillSaleResult, "lines" | "billAdjustments">> {
  const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
  return (await printedLines(tx, sale!)).lines;
}

export async function readTransactionReceipt(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  saleId: string,
  settlement: { justSettled?: boolean } = {},
): Promise<TillSaleResult> {
  return (await readTransactionReceiptWithBill(backend, tx, cfg, saleId, settlement)).ticket;
}

export async function readTransactionReceiptWithBill(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  saleId: string,
  settlement: { justSettled?: boolean } = {},
): Promise<{
  ticket: TillSaleResult;
  workingOrderId: string | null;
  billId?: string;
  issuedBy: string | null;
  closedByBox?: true;
}> {
  const scope = await resolveTransactionScope(tx, saleId);
  const [issued] = await tx
    .select({
      sale: sales,
      code: invoiceSeries.code,
      settlementId: saleSettlements.id,
      issuedBy: persons.displayName,
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .leftJoin(persons, eq(persons.id, issuedByIdSql(sql`${sales}`)))
    .where(eq(sales.id, saleId));
  if (issued === undefined) throw new AppError("sale.not_found", { saleId });
  const { sale } = issued;
  const { total, vatBreakdown, lines } = await readVersionLines(tx, sale, (printed) =>
    printedLines(tx, printed),
  );
  const filed = await backend.filedReceiptFor(tx, brandSaleId(saleId));
  const issuer = await readReceiptIssuer(backend, tx, brandSaleId(saleId), sale);
  const taxpayer = issuer.issuer === undefined ? await readTaxpayer(tx) : undefined;
  const groupId =
    sale.workingOrderId ??
    (scope.workingOrderIds.length === 1 ? scope.workingOrderIds[0] : undefined);
  const ticket: TillSaleResult = {
    ...((await readAdvanceOrderLabel(tx, sale)) ??
      (groupId === undefined
        ? { orderLabel: null, orderNumber: 0 }
        : await readReceiptOrder(tx, groupId))),
    ...(await readReceiptPresentation(tx, sale, sale.locale, cfg.practiceMode === true, taxpayer)),
    ...issuer,
    ...(issuer.issuer === undefined && taxpayer != null
      ? {
          issuer: {
            venueName: taxpayer.legalName,
            nif: taxpayer.taxId,
            ...(sale.taxpayerDomicile === null ? {} : { domicile: sale.taxpayerDomicile }),
          },
        }
      : {}),
    ...(issuer.invoiceType === undefined ? await readInvoiceTyping(tx, sale) : {}),
    issuedOffsetMinutes: sale.issuedOffsetMinutes,
    locale: sale.locale,
    namesLocale: sale.invoiceLocales[0]!,
    invoiceNumber: formatInvoiceNumber(issued.code, sale.invoiceNumber),
    issuedAt: new Date(sale.issuedAt).toISOString(),
    total,
    vatBreakdown,
    ...lines,
    ...(await readSalePayments(tx, sale, issued.settlementId !== null, settlement)),
    ...receiptQr(backend, filed?.verificationUrl),
  };
  // The box reopens a bill only to correct it: nobody had left it open for the box to close.
  const reopenedByBox = and(
    eq(billReopenings.correctiveSaleId, sale.id),
    isNull(billReopenings.reopenedBy),
  );
  return {
    ticket,
    workingOrderId: sale.workingOrderId,
    issuedBy: issued.issuedBy,
    ...(sale.correctsSaleId !== null &&
    sale.source === "business_day_close" &&
    !(await tx.$count(billReopenings, reopenedByBox))
      ? { closedByBox: true }
      : {}),
    ...(sale.correctsSaleId !== null && groupId !== undefined ? { billId: groupId } : {}),
  };
}
