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
  /** Every line of the invoice, at its quantity, with what the versions gave back on it: from 0 up
   * to its whole gross. */
  rows: { line: StoredLine; discount: Decimal }[];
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
 * invoice issued before `sale` (by issue time, then insertion order). Refused with
 * `sale.correction_history_unusable` when a counted row names a line not on the invoice, or the
 * lines' gross less discounts and reductions is not `sale`'s restated total.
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
      issuedAt: sales.issuedAt,
      rowid: sql<number>`${sales}.rowid`,
    })
    .from(sales)
    .where(correctivesOf(sql`${sales}`, sql`${invoiceId}`));
  const printed = correctives.find((row) => row.id === sale.id);
  if (printed === undefined) unusable();
  const before = (row: { issuedAt: string; rowid: number }) =>
    row.issuedAt < printed.issuedAt ||
    (row.issuedAt === printed.issuedAt && row.rowid < printed.rowid);
  const counted = correctives.filter(
    (row) => versions.has(row.id) || (row.restatesSaleId === null && before(row)),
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
          );

  const taken = new Map<string, number>();
  const reduced = new Map<number, number>();
  for (const corrective of counted) {
    const own = countedLines.filter((row) => row.saleId === corrective.id);
    const grosses = receiptGrosses(own, corrective.vatBreakdown);
    for (const row of own) {
      const gross = decimalToCents(grosses.get(row.id)!);
      if (row.correctsLineId === null) {
        reduced.set(row.vatRate, (reduced.get(row.vatRate) ?? 0) - gross);
      } else if (grossOf.has(row.correctsLineId)) {
        taken.set(row.correctsLineId, (taken.get(row.correctsLineId) ?? 0) - gross);
      } else {
        unusable();
      }
    }
  }

  let remaining = 0;
  const rows = lines.map((line) => {
    const gross = decimalToCents(grossOf.get(line.id)!);
    const discount = Math.min(Math.max(taken.get(line.id) ?? 0, 0), Math.max(gross, 0));
    remaining += gross - discount;
    return { line, discount: centsToDecimal(discount) };
  });
  const reductions = [...reduced]
    .filter(([, cents]) => cents !== 0)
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

function unusable(): never {
  throw new AppError("sale.correction_history_unusable", {});
}
