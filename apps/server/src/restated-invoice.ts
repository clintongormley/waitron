import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  correctivesOf,
  invoiceCorrections,
  saleLineDishes,
  saleLines,
  sales,
  type Transaction,
} from "@waitron/db";
import type { VatBreakdownLine } from "@waitron/fiscal";
import {
  basisPointsToDecimal,
  centsToDecimal,
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  type Decimal,
} from "@waitron/shared";
import { receiptGrosses } from "@waitron/core";
import { takeOffAdded, unusable, type AddedRow } from "./added-rows.js";
import { correctionOpenedOn } from "./correction-opened-on.js";
import "./errors.js";

type StoredLine = typeof saleLines.$inferSelect;

/** The corrected bill a restatement prints. */
export interface RestatedInvoice {
  /** Every line of the invoice, at its quantity, then each line a version added naming no line of
   * it, unless later lines naming no line of the invoice took all of it off, as `takeOffAdded`
   * takes them off. `discount` is what the versions whose give-back named
   * dishes gave back off its own price (its gross less any divided set menu's share it
   * carries), from 0 up to that price; `setMenuPartTaken` is what they gave back off that share,
   * from 0 up to it, which a document prints with the set menu. `baseTaken` is the base those
   * versions' rows naming it took off. An added line's `discount` and `baseTaken` are its share of
   * what those later lines took off. */
  rows: { line: StoredLine; discount: Decimal; setMenuPartTaken: Decimal; baseTaken: Decimal }[];
  /** By rate, what each version filed at that rate, base and VAT, less its rows reversing a
   * deduction line, its rows naming a dish, its added lines and the lines taking them off: its
   * goodwill, give or take a rounding cent, and below zero when only that cent. A version whose
   * give-back named no dish (`invoice_corrections.line_ids` null) keeps its rows naming a dish here. */
  reductions: { rate: Decimal; gross: Decimal; base: Decimal; tax: Decimal }[];
  /** The deduction lines a version reversed whole, which the corrected bill no longer takes off;
   * their rows stay in `rows`, with nothing given back. */
  backedOut: string[];
  total: Decimal;
  vatBreakdown: VatBreakdownLine[];
}

type PrintedVersion = Pick<
  typeof sales.$inferSelect,
  "id" | "correctsSaleId" | "restatesSaleId" | "restatedTotal" | "restatedVatBreakdown"
>;

/**
 * The corrected bill of the restatement `sale`, null when `sale` restates nothing. It counts the
 * versions from the invoice up to `sale`, never a later one. Refused with
 * `sale.correction_history_unusable` when a counted row names a line not on the invoice, a
 * deduction line is reversed other than by one row with its rate and its gross and base negated, a
 * line naming no line of the invoice, linked to a dish line, that does not add a dish takes off
 * more than is left of the added rows charging what it charges, adds money or takes off base with
 * no gross, or the gross of the lines not reversed, less discounts, set-menu shares taken and
 * reductions, is not `sale`'s restated total.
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
  const { rows: path } = await tx.execute<{ id: string; restates: string }>(sql`
    with recursive line(id, restates) as (
      select id, restates_sale_id from ${sales} where id = ${sale.id}
      union
      select version.id, version.restates_sale_id from ${sales} version
        join line on version.id = line.restates
    )
    select id, restates from line where restates is not null
  `);
  // Oldest version first: a line taking an added dish off follows the version that added it.
  const restatesOf = new Map(path.map((row) => [row.id, row.restates]));
  const versions = new Map<string, number>();
  for (let at: string | undefined = sale.id; at !== undefined && restatesOf.has(at);) {
    if (versions.has(at)) break;
    versions.set(at, -versions.size);
    at = restatesOf.get(at);
  }
  const correctives = await tx
    .select({ id: sales.id, vatBreakdown: sales.vatBreakdown })
    .from(sales)
    .where(correctivesOf(sql`${sales}`, sql`${invoiceId}`));
  if (!correctives.some((row) => row.id === sale.id)) unusable();
  const counted = correctives
    .filter((row) => versions.has(row.id))
    .sort((a, b) => versions.get(a.id)! - versions.get(b.id)!);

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

  // Filing shares a give-back that named no dish over every dish by price, so its rows name
  // lines; the paper shows what staff gave: a reduction at each rate.
  const namedNoDish = new Set(
    counted.length === 0
      ? []
      : (
          await tx
            .select({ id: invoiceCorrections.correctiveSaleId })
            .from(invoiceCorrections)
            .where(
              and(
                inArray(invoiceCorrections.originalSaleId, correctionOpenedOn(invoiceId)),
                isNull(invoiceCorrections.lineIds),
                inArray(
                  invoiceCorrections.correctiveSaleId,
                  counted.map((row) => row.id),
                ),
              ),
            )
        ).map((row) => row.id),
  );

  const unnamed = countedLines.filter((row) => row.correctsLineId === null);
  const dishLinesOf = new Map<string, string[]>();
  if (unnamed.length > 0) {
    const links = await tx
      .select({ row: saleLineDishes.saleLineId, dish: saleLineDishes.dishLineId })
      .from(saleLineDishes)
      .where(
        inArray(
          saleLineDishes.saleLineId,
          sql`(select value from json_each(${JSON.stringify(unnamed.map((row) => row.id))}))`,
        ),
      );
    for (const { row, dish } of links)
      dishLinesOf.set(row, [...(dishLinesOf.get(row) ?? []), dish]);
  }

  const deductions = new Set(
    lines.filter((line) => line.advanceRole === "deduction").map((line) => line.id),
  );
  const reversed = new Map<string, { rate: number; gross: number; base: number }[]>();
  const taken = new Map<string, { sold: number; part: number; base: number }>();
  const reduced = new Map<number, { gross: number; base: number }>();
  const added: (AddedRow & { charged: number })[] = [];
  for (const corrective of counted) {
    const own = countedLines.filter((row) => row.saleId === corrective.id);
    const grosses = receiptGrosses(own, corrective.vatBreakdown);
    // What a version gave back naming no line, at a rate, is what it filed at that rate less its
    // rows naming a line, its added dishes and what it took off them: a rate's VAT is filed rounded
    // once, not row by row.
    const reduce = (rate: number, gross: number, base: number) => {
      const was = reduced.get(rate) ?? { gross: 0, base: 0 };
      reduced.set(rate, { gross: was.gross + gross, base: was.base + base });
    };
    for (const band of corrective.vatBreakdown) {
      const base = decimalToCents(decimal(band.base));
      reduce(
        decimalToBasisPoints(decimal(band.rate)),
        -base - decimalToCents(decimal(band.tax)),
        -base,
      );
    }
    // A row reversing a deduction line counts against that line whatever the give-back named.
    for (const row of own) {
      if (row.correctsLineId === null || !deductions.has(row.correctsLineId)) continue;
      const gross = decimalToCents(grosses.get(row.id)!);
      reduce(row.vatRate, gross, row.lineTotal);
      reversed.set(row.correctsLineId, [
        ...(reversed.get(row.correctsLineId) ?? []),
        { rate: row.vatRate, gross, base: row.lineTotal },
      ]);
    }
    // A line naming no row that adds a dish prints as a row. Any other comes off the rows versions
    // added that charge what it charges (`takeOffAdded`); with no such row, or when `takeOffAdded`
    // answers "short" for a line linked to no dish, it stays in the reduction as goodwill.
    for (const row of own) {
      if (row.correctsLineId !== null) continue;
      const gross = decimalToCents(grosses.get(row.id)!);
      const entry = {
        row,
        dishLineIds: dishLinesOf.get(row.id) ?? [],
        gross,
        base: row.lineTotal,
        quantity: row.quantity,
      };
      if (row.quantity > 0 && gross >= 0) {
        reduce(row.vatRate, gross, row.lineTotal);
        added.push({ ...entry, charged: gross });
      } else {
        const took = takeOffAdded(added, entry);
        if (took === "taken") reduce(row.vatRate, gross, row.lineTotal);
        else if (took === "short" && entry.dishLineIds.length > 0) unusable();
      }
    }
    if (namedNoDish.has(corrective.id)) continue;
    for (const row of own) {
      if (row.correctsLineId === null || deductions.has(row.correctsLineId)) continue;
      const gross = decimalToCents(grosses.get(row.id)!);
      reduce(row.vatRate, gross, row.lineTotal);
      if (grossOf.has(row.correctsLineId)) {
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
  const backedOut: string[] = [];
  const rows = lines.map((line) => {
    const gross = decimalToCents(grossOf.get(line.id)!);
    const reversals = reversed.get(line.id);
    if (reversals !== undefined) {
      const [reversal] = reversals;
      if (
        reversals.length !== 1 ||
        reversal!.rate !== line.vatRate ||
        reversal!.gross !== -gross ||
        reversal!.base !== -line.lineTotal
      ) {
        unusable();
      }
      backedOut.push(line.id);
      return { line, discount: ZERO, setMenuPartTaken: ZERO, baseTaken: ZERO };
    }
    const share = Math.max(line.setMenuPart ?? 0, 0);
    const { sold, part, base } = taken.get(line.id) ?? { sold: 0, part: 0, base: 0 };
    // Core files by differences a change past these bounds (`restatesWithinLines`); the clamps
    // cover rows stored outside `recordCorrection`.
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
  for (const { row, charged, gross, base } of added) {
    if (charged !== 0 && gross === 0) continue;
    remaining += gross;
    rows.push({
      line: row,
      discount: centsToDecimal(charged - gross),
      setMenuPartTaken: ZERO,
      baseTaken: centsToDecimal(row.lineTotal - base),
    });
  }
  const reductions = [...reduced]
    .filter(([, { gross, base }]) => gross !== 0 || base !== 0)
    .sort(([a], [b]) => a - b)
    .map(([rate, { gross, base }]) => {
      remaining -= gross;
      return {
        rate: basisPointsToDecimal(rate),
        gross: centsToDecimal(gross),
        base: centsToDecimal(base),
        tax: centsToDecimal(gross - base),
      };
    });
  if (remaining !== sale.restatedTotal) unusable();
  return {
    rows,
    reductions,
    backedOut,
    total: centsToDecimal(sale.restatedTotal),
    vatBreakdown: sale.restatedVatBreakdown.map((group) => ({
      rate: decimal(group.rate),
      base: decimal(group.base),
      tax: decimal(group.tax),
    })),
  };
}

const ZERO = centsToDecimal(0);

function clamp(cents: number, most: number): number {
  return Math.min(Math.max(cents, 0), most);
}
