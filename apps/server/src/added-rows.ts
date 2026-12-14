import type { saleLines } from "@waitron/db";
import { AppError } from "@waitron/shared";
import "./errors.js";

type StoredLine = typeof saleLines.$inferSelect;

/** A row a version of an invoice filed naming no row of the invoice, with what later such rows
 * left of it: money in cents, quantity in thousandths. */
export interface AddedRow {
  row: StoredLine;
  dishLineIds: readonly string[];
  gross: number;
  base: number;
  quantity: number;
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
 * Takes the row `off`, which takes money off naming no row of the invoice, off the rows of `added`
 * that charge what it charges: the same product at the same rate, as a dish's own row or as an
 * extra, for one of its dish lines, or for none when it is linked to none. Oldest first, each down
 * to nothing before the next; a row taken down to nothing gives up all its base, and the last takes
 * the rest. Answers false, taking nothing, when no row of `added` charges what `off` charges.
 * Refuses `sale.correction_history_unusable` when `off` takes off more than they have left, adds
 * money, or takes off base with no gross.
 */
export function takeOffAdded(added: readonly AddedRow[], off: AddedRow): boolean {
  if (off.gross === 0 && off.base === 0) return true;
  const from = added.filter(
    ({ row, dishLineIds }) =>
      productKey(row) === productKey(off.row) &&
      row.vatRate === off.row.vatRate &&
      (row.parentLineId === null) === (off.row.parentLineId === null) &&
      (off.dishLineIds.length === 0
        ? dishLineIds.length === 0
        : dishLineIds.some((id) => off.dishLineIds.includes(id))),
  );
  if (from.length === 0) return false;
  let gross = -off.gross;
  let base = -off.base;
  let quantity = -off.quantity;
  let last: AddedRow | undefined;
  for (const entry of from) {
    const take = Math.min(entry.gross, gross);
    if (take <= 0) continue;
    const taken = take === gross ? base : entry.base;
    const fewer = Math.min(entry.quantity, quantity);
    entry.gross -= take;
    entry.base -= taken;
    entry.quantity -= fewer;
    gross -= take;
    base -= taken;
    quantity -= fewer;
    last = entry;
    if (gross === 0) break;
  }
  if (gross !== 0 || last === undefined) unusable();
  return true;
}

export function unusable(): never {
  throw new AppError("sale.correction_history_unusable", {});
}
