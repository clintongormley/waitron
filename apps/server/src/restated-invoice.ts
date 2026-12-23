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
import { lowerAdded, unusable } from "./added-rows.js";
import { correctionOpenedOn } from "./correction-opened-on.js";
import "./errors.js";

type StoredLine = typeof saleLines.$inferSelect;

/** The corrected bill a restatement prints. */
export interface RestatedInvoice {
  /** Every line of the invoice, at its quantity, then each line a version added naming no line,
   * unless the versions counted here took all of it off: every one but those whose give-back named
   * no dish (`invoice_corrections.line_ids` null). `discount` is what they took off its own price
   * (its gross less any divided set menu's share it carries), from 0 up to that price;
   * `setMenuPartTaken` is what they took off that share, from 0 up to it, which a document prints
   * with the set menu. `baseTaken` is the base their rows naming it took off. An added line's
   * `discount` and `baseTaken` are all that they took off it. */
  rows: { line: StoredLine; discount: Decimal; setMenuPartTaken: Decimal; baseTaken: Decimal }[];
  /** By rate, what each version filed at that rate, base and VAT, less its rows reversing a
   * deduction line, its rows naming a dish and its added lines: its goodwill, give or take a
   * rounding cent, and below zero when only that cent. A version whose
   * give-back named no dish (`invoice_corrections.line_ids` null) keeps its rows naming a dish here. */
  reductions: { rate: Decimal; gross: Decimal; base: Decimal; tax: Decimal }[];
  /** The deduction lines a version reversed whole, which the corrected bill no longer takes off;
   * their rows stay in `rows`, with nothing given back. */
  backedOut: string[];
  /** Each version prints its advances after the dishes, including reversals. */
  deductionIds: Map<string, string[]>;
  /** The versions counted, newest first. */
  versions: string[];
  /** Of `rows`, those the corrected bill still charges above 0.00, no advance among them. */
  charged: StoredLine[];
  /** In cents, what each advance the corrected bill still takes off comes to, below zero. */
  advances: RateMoney[];
  total: Decimal;
  vatBreakdown: VatBreakdownLine[];
}

/** An amount at one rate, in basis points and cents. */
export interface RateMoney {
  rate: number;
  gross: number;
  base: number;
}

type PrintedVersion = Pick<
  typeof sales.$inferSelect,
  "id" | "correctsSaleId" | "restatesSaleId" | "restatedTotal" | "restatedVatBreakdown"
>;

/**
 * The corrected bill of the restatement `sale`, null when `sale` restates nothing. It counts the
 * versions from the invoice up to `sale`, never a later one. Refused with
 * `sale.correction_history_unusable` when a counted row names a line neither on the invoice nor
 * added by a version, a deduction line is reversed other than by one row with its rate and its gross
 * and base negated, a line linked to a dish takes money off naming no line, a line takes off an
 * added one what `lowerAdded` refuses, or the gross of the lines not reversed, less discounts,
 * set-menu shares taken and reductions, is not `sale`'s restated total.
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
  // Oldest version first: a line naming an added one follows the version that added it.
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
  const linkedToDish = new Set(
    unnamed.length === 0
      ? []
      : (
          await tx
            .select({ id: saleLineDishes.saleLineId })
            .from(saleLineDishes)
            .where(
              inArray(
                saleLineDishes.saleLineId,
                sql`(select value from json_each(${JSON.stringify(unnamed.map((row) => row.id))}))`,
              ),
            )
        ).map((row) => row.id),
  );

  const deductions = new Set(
    lines.filter((line) => line.advanceRole === "deduction").map((line) => line.id),
  );
  const deductionIds = new Map<string, string[]>();
  const reversed = new Map<string, { rate: number; gross: number; base: number }[]>();
  const taken = new Map<string, { sold: number; part: number; base: number }>();
  const reduced = new Map<number, { gross: number; base: number }>();
  const added = new Map<
    string,
    { row: StoredLine; charged: number; gross: number; base: number }
  >();
  for (const corrective of counted) {
    const own = countedLines.filter((row) => row.saleId === corrective.id);
    const grosses = receiptGrosses(own, corrective.vatBreakdown);
    // What a version gave back naming no line, at a rate, is what it filed at that rate less its
    // rows naming a line and its added dishes: a rate's VAT is filed rounded once, not row by row.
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
    // A later version reverses the replacement by its own line id.
    const advances = own.filter((row) => row.advanceRole === "deduction");
    deductionIds.set(
      corrective.id,
      advances.map((row) => row.id),
    );
    for (const row of advances) {
      if (row.correctsLineId !== null) continue;
      const gross = grosses.get(row.id)!;
      reduce(row.vatRate, decimalToCents(gross), row.lineTotal);
      deductions.add(row.id);
      lines.push(row);
      grossOf.set(row.id, gross);
    }
    for (const row of own) {
      if (row.correctsLineId !== null || row.advanceRole === "deduction") continue;
      const gross = decimalToCents(grosses.get(row.id)!);
      if (row.quantity <= 0 || gross < 0) {
        if (linkedToDish.has(row.id)) unusable();
        continue;
      }
      reduce(row.vatRate, gross, row.lineTotal);
      added.set(row.id, { row, charged: gross, gross, base: row.lineTotal });
    }
    if (namedNoDish.has(corrective.id)) continue;
    for (const row of own) {
      if (row.correctsLineId === null || deductions.has(row.correctsLineId)) continue;
      const gross = decimalToCents(grosses.get(row.id)!);
      reduce(row.vatRate, gross, row.lineTotal);
      const addition = added.get(row.correctsLineId);
      if (addition !== undefined) {
        lowerAdded(addition, { gross, base: row.lineTotal });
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
  const backedOut: string[] = [];
  const charged: StoredLine[] = [];
  const advances: RateMoney[] = [];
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
    if (line.advanceRole === "deduction")
      advances.push({ rate: line.vatRate, gross, base: line.lineTotal });
    else if (gross - discount - setMenuPartTaken > 0) charged.push(line);
    return {
      line,
      discount: centsToDecimal(discount),
      setMenuPartTaken: centsToDecimal(setMenuPartTaken),
      baseTaken: centsToDecimal(base),
    };
  });
  for (const { row, charged: was, gross, base } of added.values()) {
    if (was !== 0 && gross === 0) continue;
    remaining += gross;
    if (gross > 0) charged.push(row);
    rows.push({
      line: row,
      discount: centsToDecimal(was - gross),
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
    deductionIds,
    versions: [...versions.keys()],
    charged,
    advances,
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
