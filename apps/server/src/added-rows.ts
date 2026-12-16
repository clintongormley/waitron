import { AppError } from "@waitron/shared";
import "./errors.js";

/** In cents. */
interface Money {
  gross: number;
  base: number;
}

/** What tells one row of a dish from another: the dish's own row and each of its extras'. */
export function productKey(row: {
  productId?: string | null;
  name: string;
  variantName?: string | null;
}): string {
  return JSON.stringify([row.productId ?? null, row.name, row.variantName ?? null]);
}

/**
 * Takes off `left`, what stands of a row a correction added, a later row naming it, its money
 * signed as filed. Refused when that row adds money, moves base with no gross, or takes off more
 * than is left.
 */
export function lowerAdded(left: Money, by: Money): void {
  if (by.gross === 0 && by.base === 0) return;
  if (by.gross >= 0 || left.gross + by.gross < 0) unusable();
  left.gross += by.gross;
  left.base += by.base;
}

export function unusable(): never {
  throw new AppError("sale.correction_history_unusable", {});
}
