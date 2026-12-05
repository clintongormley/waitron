import type { saleLines } from "@waitron/db";
import {
  type Decimal,
  addDecimal,
  basisPointsToDecimal,
  compareDecimal,
  decimal,
  decimalToCents,
  percentOf,
  centsToDecimal,
  subtractDecimal,
} from "@waitron/shared";

type FiledRow = Pick<typeof saleLines.$inferSelect, "id" | "lineTotal" | "lineGross" | "vatRate">;

/**
 * Each of a sale's filed rows' gross by row id: its `line_gross`, or, where that is null, its base
 * with its VAT; such rows at one rate then share the difference from the filed VAT bands at that
 * rate in equal whole cents, any left over going a cent each from the last such row back. `rows`
 * are all the sale's rows.
 */
export function receiptGrosses(
  rows: readonly FiledRow[],
  bands: readonly { rate: string; base: string; tax: string }[],
): Map<string, Decimal> {
  const cents = new Map(
    rows.map((row) => {
      const base = centsToDecimal(row.lineTotal);
      return [
        row.id,
        row.lineGross ??
          decimalToCents(addDecimal(base, percentOf(base, basisPointsToDecimal(row.vatRate)))),
      ];
    }),
  );
  const byRate: { rate: Decimal; cents: number }[] = [];
  for (const band of bands) {
    const rate = decimal(band.rate);
    const gross = decimalToCents(decimal(band.base)) + decimalToCents(decimal(band.tax));
    const same = byRate.find((total) => compareDecimal(total.rate, rate) === 0);
    if (same === undefined) byRate.push({ rate, cents: gross });
    else same.cents += gross;
  }
  for (const band of byRate) {
    const atRate = rows.filter(
      (row) => compareDecimal(basisPointsToDecimal(row.vatRate), band.rate) === 0,
    );
    const open = atRate.filter((row) => row.lineGross === null).reverse();
    if (open.length === 0) continue;
    const left = band.cents - atRate.reduce((sum, row) => sum + cents.get(row.id)!, 0);
    const each = Math.trunc(left / open.length);
    const odd = Math.abs(left % open.length);
    open.forEach((row, index) => {
      cents.set(row.id, cents.get(row.id)! + each + (index < odd ? Math.sign(left) : 0));
    });
  }
  return new Map([...cents].map(([id, amount]) => [id, centsToDecimal(amount)]));
}

/**
 * What each row was sold at: its `receiptGrosses` figure less the divided set menu's part it
 * carries, since that part is the set menu's price, not the row's.
 */
export function soldGrosses(
  rows: readonly (FiledRow & { setMenuPart: number | null })[],
  bands: readonly { rate: string; base: string; tax: string }[],
): Map<string, Decimal> {
  const filed = receiptGrosses(rows, bands);
  return new Map(
    rows.map((row) => [
      row.id,
      row.setMenuPart === null
        ? filed.get(row.id)!
        : subtractDecimal(filed.get(row.id)!, centsToDecimal(row.setMenuPart)),
    ]),
  );
}
