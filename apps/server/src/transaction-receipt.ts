import { eq } from "drizzle-orm";
import {
  invoiceSeries,
  readTaxpayer,
  saleLines,
  saleSettlements,
  sales,
  type Transaction,
} from "@waitron/db";
import { formatInvoiceNumber } from "@waitron/core";
import type { FiscalBackend } from "@waitron/fiscal";
import {
  AppError,
  type Decimal,
  compareDecimal,
  decimal,
  subtractDecimal,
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
import { readRestatedInvoice } from "./restated-invoice.js";
import { withRestatedDiscounts } from "./restated-receipt-lines.js";
import { readSalePayments } from "./sale-payments.js";
import { receiptQr, type TillSaleResult } from "./till-sale.js";
import { resolveTransactionScope } from "./find-bill-transactions.js";
import {
  hasStoredLines,
  readStoredOrder,
  type GrossOrder,
  type OrderLineIdentity,
} from "./stored-order-lines.js";
import { receiptGrosses } from "./filed-grosses.js";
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
  const filedGrosses = receiptGrosses(rows, sale.vatBreakdown);
  // What each row was sold at: a divided set menu's part is the set menu's price, not the row's.
  const grosses = new Map(
    rows.map((row) => [
      row.id,
      row.setMenuPart === null
        ? filedGrosses.get(row.id)!
        : subtractDecimal(filedGrosses.get(row.id)!, centsToDecimal(row.setMenuPart)),
    ]),
  );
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

export async function readTransactionReceipt(
  backend: FiscalBackend,
  tx: Transaction,
  cfg: TradingContext,
  saleId: string,
): Promise<TillSaleResult> {
  const scope = await resolveTransactionScope(tx, saleId);
  const [issued] = await tx
    .select({ sale: sales, code: invoiceSeries.code, settlementId: saleSettlements.id })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .where(eq(sales.id, saleId));
  if (issued === undefined) throw new AppError("sale.not_found", { saleId });
  const { sale } = issued;
  const restated = await readRestatedInvoice(tx, sale);
  let lines;
  if (restated === null) {
    ({ lines } = await printedLines(tx, sale));
  } else {
    // A restatement prints the invoice's lines with what its versions gave back taken off them.
    const [invoice] = await tx.select().from(sales).where(eq(sales.id, sale.correctsSaleId!));
    const printed = await printedLines(tx, invoice!);
    lines = {
      ...printed.lines,
      lines: withRestatedDiscounts(printed.lines.lines, printed.dishes, restated),
      ...(restated.reductions.length === 0 ? {} : { reductions: restated.reductions }),
    };
  }
  const filed = await backend.filedReceiptFor(tx, brandSaleId(saleId));
  const issuer = await readReceiptIssuer(backend, tx, brandSaleId(saleId), sale);
  const taxpayer = issuer.issuer === undefined ? await readTaxpayer(tx) : null;
  const groupId =
    sale.workingOrderId ??
    (scope.workingOrderIds.length === 1 ? scope.workingOrderIds[0] : undefined);
  return {
    ...((await readAdvanceOrderLabel(tx, sale)) ??
      (groupId === undefined
        ? { orderLabel: null, orderNumber: 0 }
        : await readReceiptOrder(tx, groupId))),
    ...(await readReceiptPresentation(tx, sale, sale.locale, cfg.practiceMode === true)),
    ...issuer,
    ...(issuer.issuer === undefined && taxpayer !== null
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
    total: restated?.total ?? centsToDecimal(sale.total),
    vatBreakdown: restated?.vatBreakdown ?? sale.vatBreakdown,
    ...lines,
    ...(await readSalePayments(tx, sale, issued.settlementId !== null)),
    ...receiptQr(backend, filed?.verificationUrl),
  };
}
