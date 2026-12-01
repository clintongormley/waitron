import type { saleLines } from "@waitron/db";
import {
  type Decimal,
  addDecimal,
  basisPointsToDecimal,
  compareDecimal,
  decimal,
  percentOf,
  subtractDecimal,
  centsToDecimal,
} from "@waitron/shared";

type FiledRow = Pick<typeof saleLines.$inferSelect, "id" | "lineTotal" | "lineGross" | "vatRate">;

/**
 * Each of a sale's filed rows' gross by row id: its `line_gross`, or, where that is null, its
 * share of the filed VAT band at its rate. `rows` are all the sale's rows.
 */
export function receiptGrosses(
  rows: readonly FiledRow[],
  bands: readonly { rate: string; base: string; tax: string }[],
): Map<string, Decimal> {
  const amounts = new Map(
    rows.map((row) => {
      const base = centsToDecimal(row.lineTotal);
      return [
        row.id,
        row.lineGross === null
          ? addDecimal(base, percentOf(base, basisPointsToDecimal(row.vatRate)))
          : centsToDecimal(row.lineGross),
      ];
    }),
  );
  for (const band of bands) {
    const atRate = rows.filter(
      (row) => compareDecimal(basisPointsToDecimal(row.vatRate), decimal(band.rate)) === 0,
    );
    const last = [...atRate].reverse().find((row) => row.lineGross === null);
    if (last === undefined) continue;
    // The filed VAT group owns rounding; only an absent line gross takes its remainder.
    let remainder = addDecimal(decimal(band.base), decimal(band.tax));
    for (const row of atRate)
      if (row.id !== last.id) remainder = subtractDecimal(remainder, decimal(amounts.get(row.id)!));
    amounts.set(last.id, remainder);
  }
  return amounts;
}
