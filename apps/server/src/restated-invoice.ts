import { asc, eq, inArray, sql } from "drizzle-orm";
import { correctivesOf, saleLines, sales, type Transaction } from "@waitron/db";
import type { VatBreakdownLine } from "@waitron/fiscal";
import {
  AppError,
  basisPointsToDecimal,
  centsToDecimal,
  decimal,
  decimalToCents,
  type Decimal,
} from "@waitron/shared";
import { receiptGrosses } from "./filed-grosses.js";
import "./errors.js";

type StoredLine = typeof saleLines.$inferSelect;

/** The corrected bill a restatement prints. */
export interface RestatedInvoice {
  /** Every line of the invoice, at its quantity. `discount` is what the versions gave back off its
   * own price (its gross less any divided set menu's share it carries), from 0 up to that price;
   * `setMenuPartTaken` is what they gave back off that share, from 0 up to it, which a document
   * prints with the set menu. `baseTaken` is the base the versions' rows naming it took off, so
   * its filed base after them is its own less this. */
  rows: { line: StoredLine; discount: Decimal; setMenuPartTaken: Decimal; baseTaken: Decimal }[];
  /** By rate, what the versions gave back naming no line. */
  reductions: { rate: Decimal; gross: Decimal }[];
  total: Decimal;
  vatBreakdown: VatBreakdownLine[];
}

type PrintedVersion = Pick<
  typeof sales.$inferSelect,
  "id" | "correctsSaleId" | "restatesSaleId" | "restatedTotal" | "restatedVatBreakdown"
>;

/**
 * The corrected bill of the restatement `sale`, null when `sale` restates nothing. It counts the
 * versions from the invoice up to `sale`, never a later one, and a correction by differences of the
 * invoice written before `sale`. Refused with `sale.correction_history_unusable` when a counted row
 * names a line not on the invoice, or the lines' gross less discounts, set-menu shares taken and
 * reductions is not `sale`'s restated total.
 */
export async function readRestatedInvoice(
  tx: Transaction,
  sale: PrintedVersion,
): Promise<RestatedInvoice | null> {
  if (
    sale.restatesSaleId === null ||
    sale.correctsSaleId === null ||
    sale.restatedTotal === null ||
    sale.restatedVatBreakdown === null
  ) {
    return null;
  }
  const invoiceId = sale.correctsSaleId;
  // UNION, not UNION ALL: a row already in the line is not added again, so a cycle ends the walk.
  const { rows: path } = await tx.execute<{ id: string }>(sql`
    with recursive line(id, restates) as (
      select id, restates_sale_id from ${sales} where id = ${sale.id}
      union
      select version.id, version.restates_sale_id from ${sales} version
        join line on version.id = line.restates
    )
    select id from line where restates is not null
  `);
  const versions = new Set(path.map((row) => row.id));
  const correctives = await tx
    .select({
      id: sales.id,
      restatesSaleId: sales.restatesSaleId,
      vatBreakdown: sales.vatBreakdown,
      rowid: sql<number>`${sales}.rowid`,
    })
    .from(sales)
    .where(correctivesOf(sql`${sales}`, sql`${invoiceId}`))
    .orderBy(sql`${sales}.rowid`);
  const printed = correctives.find((row) => row.id === sale.id);
  if (printed === undefined) unusable();
  // Written order, not issue time, which a clock stepped back puts out of order; `rowid` is the
  // order `sales` rows were written on this box (`standingAtReissue`, orders-sales'
  // invoice-typing.ts).
  const counted = correctives.filter(
    (row) => versions.has(row.id) || (row.restatesSaleId === null && row.rowid < printed.rowid),
  );

  const [invoice] = await tx
    .select({ vatBreakdown: sales.vatBreakdown })
    .from(sales)
    .where(eq(sales.id, invoiceId));
  if (invoice === undefined) unusable();
  const lines = await tx
    .select()
    .from(saleLines)
    .where(eq(saleLines.saleId, invoiceId))
    .orderBy(asc(saleLines.lineNo));
  const grossOf = receiptGrosses(lines, invoice.vatBreakdown);
  const countedLines =
    counted.length === 0
      ? []
      : await tx
          .select()
          .from(saleLines)
          .where(
            inArray(
              saleLines.saleId,
              sql`(select value from json_each(${JSON.stringify(counted.map((row) => row.id))}))`,
            ),
          )
          .orderBy(saleLines.saleId, saleLines.lineNo);

  const taken = new Map<string, { sold: number; part: number; base: number }>();
  const reduced = new Map<number, number>();
  for (const corrective of counted) {
    const own = countedLines.filter((row) => row.saleId === corrective.id);
    const grosses = receiptGrosses(own, corrective.vatBreakdown);
    for (const row of own) {
      const gross = decimalToCents(grosses.get(row.id)!);
      if (row.correctsLineId === null) {
        reduced.set(row.vatRate, (reduced.get(row.vatRate) ?? 0) - gross);
      } else if (grossOf.has(row.correctsLineId)) {
        // A give-back on a divided set menu's dish takes the share first and stores what it took.
        const part = -(row.setMenuPart ?? 0);
        const was = taken.get(row.correctsLineId) ?? { sold: 0, part: 0, base: 0 };
        taken.set(row.correctsLineId, {
          sold: was.sold - gross - part,
          part: was.part + part,
          base: was.base - row.lineTotal,
        });
      } else {
        unusable();
      }
    }
  }

  let remaining = 0;
  const rows = lines.map((line) => {
    const gross = decimalToCents(grossOf.get(line.id)!);
    const share = Math.max(line.setMenuPart ?? 0, 0);
    const { sold, part, base } = taken.get(line.id) ?? { sold: 0, part: 0, base: 0 };
    // The give-back flow refuses taking more than is left on a line (`sale.correction_amount_invalid`)
    // and takes a share only up to what is left of it (core's `correctionLinesFor`); a stored row
    // past a bound is refused by the sum check below when its version's total counted all of it.
    const discount = clamp(sold, Math.max(gross - share, 0));
    const setMenuPartTaken = clamp(part, share);
    remaining += gross - discount - setMenuPartTaken;
    return {
      line,
      discount: centsToDecimal(discount),
      setMenuPartTaken: centsToDecimal(setMenuPartTaken),
      baseTaken: centsToDecimal(base),
    };
  });
  const reductions = [...reduced]
    .filter(([, cents]) => cents !== 0)
    .sort(([a], [b]) => a - b)
    .map(([rate, cents]) => {
      remaining -= cents;
      return { rate: basisPointsToDecimal(rate), gross: centsToDecimal(cents) };
    });
  if (remaining !== sale.restatedTotal) unusable();
  return {
    rows,
    reductions,
    total: centsToDecimal(sale.restatedTotal),
    vatBreakdown: sale.restatedVatBreakdown.map((group) => ({
      rate: decimal(group.rate),
      base: decimal(group.base),
      tax: decimal(group.tax),
    })),
  };
}

function clamp(cents: number, most: number): number {
  return Math.min(Math.max(cents, 0), most);
}

function unusable(): never {
  throw new AppError("sale.correction_history_unusable", {});
}
