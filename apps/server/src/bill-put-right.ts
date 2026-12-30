import {
  correctionTargetFor,
  restate,
  reversed,
  standingFigures,
  storedFigures,
} from "@waitron/core";
import { receiptLabelsFor } from "@waitron/country-packs";
import { correctivesOf, saleLines, sales, type Transaction } from "@waitron/db";
import { splitGross } from "@waitron/menu";
import {
  centsToDecimal,
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  isAppError,
  saleId as brandSaleId,
} from "@waitron/shared";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { advancesAtClose } from "./advances-within.js";
import type { ReopenedBillChange } from "./bill-reopen-change.js";
import { figuresOf } from "./bill-reopen-change-deductions.js";
import { givenBackSql } from "./closed-bill-money.js";
import type { SaleOriginConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { priceForIssuance, type PricedInvoice } from "./working-order-invoice.js";
import "./errors.js";

type Figures = Parameters<typeof restate>[0];

const NOTHING: Figures = { total: centsToDecimal(0), vatBreakdown: [] };

const REFUSALS: ReadonlySet<string> = new Set([
  "bill.dish_holds_goodwill",
  "bill.overpaid",
  "sale.correction_breakdown_invalid",
  "sale.correction_exceeds_total",
  "sale.correction_history_unusable",
  "sale.correction_not_whole",
  "sale.correction_reopening_invalid",
  "sale.correction_unsupported",
]);

/** {@link differenceFromFiled}'s answer. */
export type BillDifference = Omit<ReopenedBillChange, "invoice"> & {
  /** The bill priced now; null for one holding no dish. */
  invoice: PricedInvoice | null;
  difference: true;
  /** It is filed against another invoice than the reopening started from, so `bill_reopenings`
   * refuses to name it. */
  otherInvoice: boolean;
};

/** Whether the close of `billId` that `error` refused files {@link differenceFromFiled} instead. */
export const putsRight = (tx: Transaction, billId: string, error: unknown): boolean =>
  isAppError(error) && REFUSALS.has(error.code) && anotherBoxFiled(tx, billId);

/** Whether a correction or full invoice of the bill's sale, or a correction of one of its advances,
 * came back from another box. */
export function anotherBoxFiled(tx: Transaction, billId: string): boolean {
  const returned = tx.get(sql`select 1 from sales own join sales c on (
      ${correctivesOf(sql`c`, sql`own.id`)}
      or c.id in (select ri.invoice_sale_id from sale_reissues ri where ri.original_sale_id = own.id)
      or c.id in (select x.id from bill_payments p join bill_advances d on d.bill_payment_id = p.id
        join sales x on ${correctivesOf(sql`x`, sql`d.advance_sale_id`)}
        where p.working_order_id = own.working_order_id))
    join returned_rows b on b.row_id = c.id
    where own.working_order_id = ${billId} limit 1`);
  return returned !== undefined;
}

/**
 * What the reopened bill `billId` says, less what every box has filed for its sale: one line a VAT
 * rate, naming no dish. Its advances take off no more than its dishes come to. `pricing` is null for
 * a bill holding no dish. Pricing writes what `priceForIssuance` writes.
 */
export async function differenceFromFiled(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock">,
  cfg: SaleOriginConfig,
  billId: string,
  pricing: { closing: { reopenedAt: string }; chosenCardAllowed?: true } | null,
): Promise<BillDifference> {
  const [own] = await tx.select().from(sales).where(eq(sales.workingOrderId, billId));
  const ownId = brandSaleId(own!.id);
  const invoice =
    pricing &&
    (await priceForIssuance(tx, deps.clock, deps.backend, cfg, billId, {
      ...pricing,
      asked: false,
      advances: await advancesAtClose(tx, cfg, billId, true),
    }));
  // Its receipt can stand below zero at a rate where its advances were charged at another.
  const deducted = (invoice?.deductionLines ?? [])
    .map((line) => {
      const vatRate = decimalToBasisPoints(decimal(line.vatRate));
      const base = decimalToCents(decimal(line.lineTotal));
      return figuresOf({ row: { vatRate }, gross: decimalToCents(line.lineGross), base });
    })
    .reduce(restate, NOTHING);
  const meal = restate(invoice?.priced ?? NOTHING, reversed(deducted));
  const says = restate(neverBelowZero(await withGiveBacks(tx, ownId, meal)), deducted);
  const change = restate(says, reversed(await standingFigures(tx, ownId)));
  const groups = change.vatBreakdown.flatMap(({ rate, base, tax }) => {
    const gross = decimalToCents(base) + decimalToCents(tax);
    if (gross === 0) return [];
    // A cent the boxes rounded differently can leave a base past its gross.
    const within = Math.min(Math.max(decimalToCents(base), Math.min(gross, 0)), Math.max(gross, 0));
    return [{ rate, gross, base: within }];
  });
  const correctsSaleId = await correctionTargetFor(tx, ownId);
  const reopened = tx.get<{ invoiceId: string }>(sql`
    select iif(v.restates_sale_id is null, v.id, v.corrects_sale_id) as invoiceId
    from bill_reopenings r join sales v on v.id = r.reopened_version_id
    where r.working_order_id = ${billId} and r.closed_at is null`)!;
  const nameIn = (locale: string) => receiptLabelsFor(locale).rectificationAmount;
  return {
    invoice,
    difference: true,
    otherInvoice: reopened.invoiceId !== correctsSaleId,
    correctsSaleId,
    total: centsToDecimal(groups.reduce((sum, { gross }) => sum + gross, 0)),
    lines: groups.map(({ rate, gross, base }, index) => ({
      lineNo: index + 1,
      productId: null,
      name: nameIn("en-GB"),
      descriptions: Object.fromEntries(
        own!.invoiceLocales.map((locale) => [locale, nameIn(locale)]),
      ),
      quantity: gross > 0 ? "1" : "-1",
      unitPrice: centsToDecimal(Math.abs(gross)),
      vatRate: rate,
      lineTotal: centsToDecimal(base),
      lineGross: centsToDecimal(gross),
      correctsLineId: null,
    })),
    split: groups.map(({ rate, gross, base }) => ({
      rate,
      base: centsToDecimal(base),
      tax: centsToDecimal(gross - base),
    })),
    identities: groups.map(() => ({ dishLineIds: [] })),
    changed: groups.length > 0,
    onlyMovedOff: false,
  };
}

/** `priced` less the money given back on the sale `ownId`, which stays given. What a give-back took
 * off an advance's deduction is in the advances already. */
async function withGiveBacks(tx: Transaction, ownId: string, priced: Figures): Promise<Figures> {
  let figures = priced;
  const givenBack = await tx
    .select()
    .from(sales)
    .where(and(correctivesOf(sql`${sales}`, sql`${ownId}`), givenBackSql(sql`${sales}`)));
  for (const correction of givenBack) {
    figures = restate(figures, storedFigures(correction));
    const deductions = await tx
      .select()
      .from(saleLines)
      .where(and(eq(saleLines.saleId, correction.id), isNotNull(saleLines.deductsSaleId)));
    for (const row of deductions)
      figures = restate(
        figures,
        reversed(figuresOf({ row, gross: row.lineGross!, base: row.lineTotal })),
      );
  }
  return figures;
}

/** `figures` with no VAT rate below 0.00: what one falls short by comes off the others. */
function neverBelowZero({ vatBreakdown }: Figures): Figures {
  const rates = vatBreakdown.map((group) => ({
    group,
    gross: decimalToCents(group.base) + decimalToCents(group.tax),
  }));
  let short = -rates.reduce((sum, { gross }) => sum + Math.min(gross, 0), 0);
  let total = 0;
  const kept = rates.flatMap(({ group, gross }) => {
    const off = Math.min(short, Math.max(gross, 0));
    short -= off;
    const left = Math.max(gross, 0) - off;
    total += left;
    if (left === 0) return [];
    if (off === 0) return [group];
    return [{ rate: group.rate, ...splitGross(centsToDecimal(left), group.rate) }];
  });
  return { total: centsToDecimal(total), vatBreakdown: kept };
}
