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
 * The figures a version of an invoice files: a restatement's restated ones, else its own. Refuses
 * an unknown sale with `sale.not_found`.
 */
export async function figuresOfVersion(tx: Transaction, saleId: SaleId): Promise<Figures> {
  const [row] = await tx
    .select({
      total: sales.total,
      vatBreakdown: sales.vatBreakdown,
      restatedTotal: sales.restatedTotal,
      restatedVatBreakdown: sales.restatedVatBreakdown,
    })
    .from(sales)
    .where(eq(sales.id, saleId));
  if (row === undefined) throw new AppError("sale.not_found", { saleId });
  return storedFigures(filedVersionOf(row));
}

type StoredSplit = readonly { rate: string; base: string; tax: string }[];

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
export function storedFigures(row: {
  total: number;
  vatBreakdown: readonly { rate: string; base: string; tax: string }[];
}): Figures {
  return {
    total: centsToDecimal(row.total),
    vatBreakdown: row.vatBreakdown.map((group) => ({
      rate: decimal(group.rate),
      base: decimal(group.base),
      tax: decimal(group.tax),
    })),
  };
}
