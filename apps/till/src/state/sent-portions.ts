import {
  type Decimal,
  MONEY_SCALE,
  compareDecimal,
  decimal,
  divideDecimal,
  multiplyDecimal,
  negateDecimal,
  subtractDecimal,
  sumDecimals,
  toScale,
} from "@waitron/shared";
import type { SentSlice } from "./sent-panel.js";
import { type SentRow, push, sentPortionId, toRow } from "./sent-sections.js";

/** A row of more than one whole portion, none weighed or cancelled but charged, unfolds into rows
 * of one. */
export function unfolds(row: SentRow): boolean {
  return (
    row.state !== "cancelled_charged" &&
    Number(row.quantity) > 1 &&
    row.slices.every(
      (slice) =>
        slice.row.unitPrecision === 0 &&
        slice.row.countsWholePortions !== false &&
        /^\d+$/.test(slice.quantity),
    )
  );
}

const ZERO = decimal("0");
const CENT = decimal("0.01");

/** `total`, in whole cents, over `count` to the cent, rounded toward zero. */
function share(total: Decimal, count: Decimal): Decimal {
  if (compareDecimal(total, ZERO) < 0) return negateDecimal(share(negateDecimal(total), count));
  const each = divideDecimal(total, count, MONEY_SCALE);
  return compareDecimal(multiplyDecimal(each, count), total) > 0
    ? subtractDecimal(each, CENT)
    : each;
}

/** `total` shared between `count` dishes to the cent, rounded toward zero, the last taking what
 * is left, so no dish's sign differs from the total's. */
export function shareAmong(total: Decimal, count: number): Decimal[] {
  const each = share(total, decimal(String(count)));
  const last = subtractDecimal(total, multiplyDecimal(each, decimal(String(count - 1))));
  return Array.from({ length: count }, (_, index) => (index === count - 1 ? last : each));
}

/** An unfolded row's portions, each a row of one: a line's served portions before its unserved
 * ones, and its price shared between them by `shareAmong`. */
export function sentPortions(row: SentRow): SentRow[] {
  const lines = new Map<string, SentSlice[]>();
  for (const slice of row.slices) push(lines, sentPortionId(slice), slice);
  return [...lines].flatMap(([id, slices]) => {
    const count = slices.reduce((total, slice) => total + Number(slice.quantity), 0);
    // A portion keeps its place in the stored line when the two states draw separate rows.
    const first = slices[0]!;
    const start =
      first.kind === "fired" || first.kind === "held" ? Number(first.row.servedQuantity) : 0;
    const amounts = shareAmong(sumDecimals(slices.map((slice) => decimal(slice.amount))), count);
    const kinds = slices.flatMap((slice) => Array<SentSlice>(Number(slice.quantity)).fill(slice));
    return kinds.map((slice, index) => ({
      ...toRow([
        {
          ...slice,
          quantity: "1",
          amount: toScale(amounts[index]!, MONEY_SCALE),
        },
      ]),
      id: `${id}#${start + index}`,
    }));
  });
}
