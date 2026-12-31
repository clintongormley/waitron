import {
  correctionTargetFor,
  restate,
  reversed,
  standingFigures,
  storedFigures,
} from "@waitron/core";
import { receiptLabelsFor } from "@waitron/country-packs";
import {
  cameBackSql,
  correctivesOf,
  saleLines,
  sales,
  withRecoverableWrite,
  type Transaction,
} from "@waitron/db";
import { splitGross } from "@waitron/menu";
import {
  centsToDecimal,
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  isAppError,
  saleId as brandSaleId,
  stringToCents,
  type SaleId,
} from "@waitron/shared";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { productKey } from "./added-rows.js";
import { advancesAtClose } from "./advances-within.js";
import {
  changeSinceLastClose,
  invoiceReopenedFrom,
  type ReopenedBillChange,
} from "./bill-reopen-change.js";
import { figuresOf } from "./bill-reopen-change-deductions.js";
import { reversedLines } from "./cancel-credit.js";
import { givenBackSql } from "./closed-bill-money.js";
import { filedByDifference } from "./closed-money-counted-once.js";
import { groupBy } from "./group-by.js";
import type { SaleOriginConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { priceForIssuance, type PricedInvoice } from "./working-order-invoice.js";
import "./errors.js";

type Figures = Parameters<typeof restate>[0];
type Pricing = Omit<NonNullable<Parameters<typeof changeSinceLastClose>[4]>, "dishesOnly">;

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
 * came back from another box. One join over the three would make SQLite read every sale. */
export function anotherBoxFiled(tx: Transaction, billId: string): boolean {
  const returned = tx.get(sql`select 1 from sales own where own.working_order_id = ${billId} and (
    exists (select 1 from sales c join returned_rows b on b.row_id = c.id
      where ${correctivesOf(sql`c`, sql`own.id`)})
    or exists (select 1 from sale_reissues ri join returned_rows b on b.row_id = ri.invoice_sale_id
      where ri.original_sale_id = own.id)
    or exists (select 1 from bill_payments p join bill_advances d on d.bill_payment_id = p.id
      join sales x on ${correctivesOf(sql`x`, sql`d.advance_sale_id`)}
      join returned_rows b on b.row_id = x.id where p.working_order_id = own.working_order_id))`);
  return returned !== undefined;
}

/** What a close of `billId` files, unless filing it is refused: {@link changeSinceLastClose}, or
 * {@link differenceFromFiled} when that is refused ({@link putsRight}) or, unless `onlyIfRefused`,
 * {@link countsAgain}. */
export async function changeToFile(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock">,
  cfg: SaleOriginConfig,
  billId: string,
  pricing: Pricing,
  onlyIfRefused = false,
): Promise<ReopenedBillChange | BillDifference> {
  const change = await withRecoverableWrite(
    tx,
    () => changeSinceLastClose(tx, deps, cfg, billId, pricing),
    (error) => {
      if (!putsRight(tx, billId, error)) throw error;
      return null;
    },
  );
  if (change !== null && (onlyIfRefused || !countsAgain(tx, billId, change))) return change;
  return differenceFromFiled(tx, deps, cfg, billId, pricing);
}

/** Whether `lines` count again what is filed already: a difference, an advance another box took back
 * off the bill's receipt, or a dish it swapped for the same one at the same price and VAT rate. */
function countsAgain(tx: Transaction, billId: string, { lines }: ReopenedBillChange): boolean {
  if (lines.length === 0 || !anotherBoxFiled(tx, billId)) return false;
  const advance = lines.some(({ deductsSaleId }) => deductsSaleId) ? 1 : 0;
  const filed = tx.get(sql`select 1 from sales own
    join sales c on ${correctivesOf(sql`c`, sql`own.id`)} join sale_lines l on l.sale_id = c.id
    where own.working_order_id = ${billId} and iif(l.deducts_sale_id is null,
      ${filedByDifference}, ${advance} and ${cameBackSql(sql`c`)})`);
  const swapped = [...groupBy(lines, (l) => productKey(l) + l.vatRate).values()].every(
    (own) => own.length > 1 && own.reduce((sum, l) => sum + stringToCents(l.lineGross!), 0) === 0,
  );
  return filed !== undefined || swapped;
}

/**
 * What the reopened bill `billId` says, less what every box has filed for its sale: one line a VAT
 * rate, naming no dish, and once nothing of the meal is left, the {@link endedAdvances}. Its advances
 * take off no more than its dishes come to. `pricing` is null for a bill holding no dish. Pricing
 * writes what `priceForIssuance` writes.
 */
export async function differenceFromFiled(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock">,
  cfg: SaleOriginConfig,
  billId: string,
  pricing: Pricing | null,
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
  const left = neverBelowZero(await withGiveBacks(tx, ownId, meal));
  const says = restate(left, deducted);
  const change = restate(says, reversed(await standingFigures(tx, ownId)));
  const correctsSaleId = await correctionTargetFor(tx, ownId);
  const reversals = decimalToCents(left.total) === 0 ? await endedAdvances(tx, correctsSaleId) : [];
  const groups = change.vatBreakdown.flatMap(({ rate, base, tax }) => {
    const gross = decimalToCents(base) + decimalToCents(tax);
    if (gross === 0) return [];
    // A cent the boxes rounded differently can leave a base past its gross.
    const within = Math.min(Math.max(decimalToCents(base), Math.min(gross, 0)), Math.max(gross, 0));
    return [{ rate, gross, base: within }];
  });
  // Without them the correction would read as leaving dishes an advance still pays for.
  const ended = reversals.filter((line) => groups.some(({ rate }) => sameRate(rate, line.vatRate)));
  const amounts = groups.flatMap(({ rate, gross, base }) => {
    const own = ended.filter((line) => sameRate(rate, line.vatRate));
    const rest = own.reduce((cents, line) => cents - stringToCents(line.lineGross!), gross);
    const net = own.reduce((cents, line) => cents - stringToCents(line.lineTotal), base);
    return rest === 0 ? [] : [{ rate, gross: rest, base: net }];
  });
  const nameIn = (locale: string) => receiptLabelsFor(locale).rectificationAmount;
  const lines = amounts.map(({ rate, gross, base }) => ({
    productId: null,
    name: nameIn("en-GB"),
    descriptions: Object.fromEntries(own!.invoiceLocales.map((locale) => [locale, nameIn(locale)])),
    quantity: gross > 0 ? "1" : "-1",
    unitPrice: centsToDecimal(Math.abs(gross)),
    vatRate: rate,
    lineTotal: centsToDecimal(base),
    lineGross: centsToDecimal(gross),
    correctsLineId: null,
  }));
  return {
    invoice,
    difference: true,
    otherInvoice: (await invoiceReopenedFrom(tx, billId)) !== correctsSaleId,
    correctsSaleId,
    total: centsToDecimal(groups.reduce((sum, { gross }) => sum + gross, 0)),
    lines: [...lines, ...ended].map((line, index) => ({ ...line, lineNo: index + 1 })),
    split: groups.map(({ rate, gross, base }) => ({
      rate,
      base: centsToDecimal(base),
      tax: centsToDecimal(gross - base),
    })),
    identities: [...lines, ...ended].map(() => ({ dishLineIds: [] })),
    changed: groups.length > 0,
    onlyMovedOff: false,
  };
}

const sameRate = (left: string, right: string) =>
  decimalToBasisPoints(decimal(left)) === decimalToBasisPoints(decimal(right));

/** The lines reversing what the invoice `saleId` still takes off for advances whose own receipts
 * now come to 0.00. */
async function endedAdvances(tx: Transaction, saleId: SaleId) {
  const rows = await tx
    .select()
    .from(saleLines)
    .where(
      and(
        isNotNull(saleLines.deductsSaleId),
        sql`${saleLines.saleId} in (select ${saleId} union
          select c.id from sales c where ${correctivesOf(sql`c`, sql`${saleId}`)})`,
      ),
    );
  const taken = new Set(rows.map((row) => row.correctsLineId));
  const ended = [];
  for (const row of rows) {
    if (row.correctsLineId !== null || taken.has(row.id)) continue;
    const advance = await correctionTargetFor(tx, brandSaleId(row.deductsSaleId!));
    if (decimalToCents((await standingFigures(tx, advance)).total) === 0) ended.push(row);
  }
  return reversedLines(ended);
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
