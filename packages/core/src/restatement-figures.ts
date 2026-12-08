import "./errors.js";
import { eq } from "drizzle-orm";
import { sales } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import type { FiledVersionFigures, VatBreakdownLine } from "@waitron/fiscal";
import {
  AppError,
  centsToDecimal,
  decimal,
  decimalToBasisPoints,
  decimalToCents,
} from "@waitron/shared";
import type { SaleId } from "@waitron/shared";

export type Figures = FiledVersionFigures;

/**
 * The figures a restatement files: `replaced` plus `change`, rate by rate in whole cents. A rate
 * whose base and VAT both end at zero is left out (decision S5). The replaced figures' rates come
 * first, in their order, then any rate only the change carries.
 */
export function restate(replaced: Figures, change: Figures): Figures {
  const byRate = new Map<number, { rate: VatBreakdownLine["rate"]; base: number; tax: number }>();
  for (const line of [...replaced.vatBreakdown, ...change.vatBreakdown]) {
    const key = decimalToBasisPoints(line.rate);
    const sum = byRate.get(key) ?? { rate: line.rate, base: 0, tax: 0 };
    sum.base += decimalToCents(line.base);
    sum.tax += decimalToCents(line.tax);
    byRate.set(key, sum);
  }
  return {
    total: centsToDecimal(decimalToCents(replaced.total) + decimalToCents(change.total)),
    vatBreakdown: [...byRate.values()]
      .filter((sum) => sum.base !== 0 || sum.tax !== 0)
      .map((sum) => ({
        rate: sum.rate,
        base: centsToDecimal(sum.base),
        tax: centsToDecimal(sum.tax),
      })),
  };
}

/**
 * Whether the record check (`validate`, @waitron/verifactu's `dist/validate.js`) would refuse a
 * record filing `figures` that is not a correction by differences, an R2 or an R3. It checks
 * `MACRODATO_REQUIRED`, which `validate` applies to every record (a total of 100,000,000.00 or
 * more, without the flag no record of ours carries), and the two checks `validate` skips on those
 * three (`formulaExempt`): `S1_CUOTA_REPERCUTIDA_SIGN` (VAT on no base, base and VAT of opposite
 * signs, or no VAT on a base whose VAT rounds to a cent or more) and
 * `S1_CUOTA_REPERCUTIDA_FORMULA` (VAT more than 10.00 from base times rate, in floating-point euros
 * as `validate` computes it). `inclusiveTolerance` also refuses VAT exactly 10.00 off, counted in
 * whole cents and basis points. Menu's `vatSignRefused` (packages/menu/src/pricing.ts) carries the
 * same sign rule.
 */
export function recordCheckRefuses(
  figures: Figures,
  { inclusiveTolerance = false }: { inclusiveTolerance?: boolean } = {},
): boolean {
  if (Math.abs(decimalToCents(figures.total)) >= 10_000_000_000) return true;
  return figures.vatBreakdown.some((group) => {
    const base = decimalToCents(group.base);
    const tax = decimalToCents(group.tax);
    const rate = decimalToBasisPoints(group.rate);
    return (
      (tax === 0 ? Math.abs(base * rate) >= 5_000 : base === 0) ||
      (base < 0 && tax > 0) ||
      (base > 0 && tax < 0) ||
      (inclusiveTolerance
        ? absolute(BigInt(tax) * 10_000n - BigInt(base) * BigInt(rate)) >= 10_000_000n
        : Math.abs(Number(group.tax) - (Number(group.base) * Number(group.rate)) / 100) > 10)
    );
  });
}

function absolute(value: bigint): bigint {
  return value < 0n ? -value : value;
}

/** A stored VAT split, as `sales.vat_breakdown` and `sales.restated_vat_breakdown` hold it. */
export type StoredSplit = readonly { rate: string; base: string; tax: string }[];

/** The columns a version of an invoice is read with to find what it files (`filedVersionOf`). */
export const versionFigureColumns = {
  id: sales.id,
  total: sales.total,
  vatBreakdown: sales.vatBreakdown,
  restatedTotal: sales.restatedTotal,
  restatedVatBreakdown: sales.restatedVatBreakdown,
};

/** What {@link versionFigureColumns} reads. */
export type VersionFigures = Pick<
  typeof sales.$inferSelect,
  "id" | "total" | "vatBreakdown" | "restatedTotal" | "restatedVatBreakdown"
>;

/**
 * The figures a version of an invoice files: a restatement's restated ones, else its own. Refuses
 * an unknown sale with `sale.not_found`.
 */
export async function figuresOfVersion(tx: Transaction, saleId: SaleId): Promise<Figures> {
  const [row] = await tx.select(versionFigureColumns).from(sales).where(eq(sales.id, saleId));
  if (row === undefined) throw new AppError("sale.not_found", { saleId });
  return storedFigures(filedVersionOf(row));
}

/**
 * The figures of the invoice's latest version `latest` (`latestVersionOf`). Refused with
 * `sale.correction_history_unusable` unless they plus every correction by differences (one
 * restating nothing) are the invoice's own plus every correction's change, total and rate by rate.
 */
export async function latestVersionFigures(
  tx: Transaction,
  latest: SaleId,
  invoice: { total: number; vatBreakdown: StoredSplit },
  corrections: readonly {
    total: number;
    vatBreakdown: StoredSplit;
    restatesSaleId: string | null;
  }[],
): Promise<Figures> {
  const replaced = await figuresOfVersion(tx, latest);
  const none: Figures = { total: decimal("0.00"), vatBreakdown: [] };
  const recorded = [invoice, ...corrections].reduce(
    (sum, row) => restate(sum, storedFigures(row)),
    none,
  );
  const expected = corrections
    .filter((row) => row.restatesSaleId === null)
    .reduce((sum, row) => restate(sum, storedFigures(row)), replaced);
  if (!sameFigures(recorded, restate(expected, none))) {
    throw new AppError("sale.correction_history_unusable", {});
  }
  return replaced;
}

/** A stored version's filed total in whole cents and split: a restatement's restated ones, else its own. */
export function filedVersionOf(row: {
  total: number;
  vatBreakdown: StoredSplit;
  restatedTotal: number | null;
  restatedVatBreakdown: StoredSplit | null;
}): { total: number; vatBreakdown: StoredSplit } {
  return row.restatedTotal === null || row.restatedVatBreakdown === null
    ? { total: row.total, vatBreakdown: row.vatBreakdown }
    : { total: row.restatedTotal, vatBreakdown: row.restatedVatBreakdown };
}

/** Figures from a stored total in whole cents and a stored VAT split. */
export function storedFigures(row: { total: number; vatBreakdown: StoredSplit }): Figures {
  return {
    total: centsToDecimal(row.total),
    vatBreakdown: row.vatBreakdown.map((group) => ({
      rate: decimal(group.rate),
      base: decimal(group.base),
      tax: decimal(group.tax),
    })),
  };
}

/**
 * Whether two sets of figures agree: the same total, and at each rate the same base and VAT, in
 * whole cents and in any rate order. Keyed by rate, so of two lines one set holds at one rate,
 * only the last is compared.
 */
export function sameFigures(a: Figures, b: Figures): boolean {
  const splitOf = (figures: Figures) =>
    new Map(
      figures.vatBreakdown.map((line) => [
        decimalToBasisPoints(line.rate),
        [decimalToCents(line.base), decimalToCents(line.tax)].join(),
      ]),
    );
  const left = splitOf(a);
  const right = splitOf(b);
  return (
    decimalToCents(a.total) === decimalToCents(b.total) &&
    left.size === right.size &&
    [...left].every(([rate, amounts]) => right.get(rate) === amounts)
  );
}
