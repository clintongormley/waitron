import { type Decimal, compareDecimal, decimal, sumDecimals } from "@waitron/shared";
import type { SentSlice } from "./sent-panel.js";

export interface SentWindowCount {
  quantity: Decimal;
  served: Decimal;
}

/** Whether a row's "n of m served" applies: some of it served, not all. */
export const partlyServed = ({ served, quantity }: SentWindowCount): boolean =>
  compareDecimal(served, decimal("0")) > 0 && compareDecimal(served, quantity) < 0;

/** The portions in `own` and `served`, a slice in both counted once. */
export function sentWindowShare(
  own: readonly SentSlice[],
  served: readonly SentSlice[] = [],
): SentWindowCount {
  const slices = [...new Set([...own, ...served])];
  const total = (some: readonly SentSlice[]) =>
    sumDecimals(some.map((slice) => decimal(slice.quantity)));
  return {
    quantity: total(slices),
    served: total(slices.filter((slice) => slice.kind === "served")),
  };
}
