import { equalShare } from "./equal-share.js";
import { compareDecimal, decimal, subtractDecimal, type Decimal } from "./money.js";

/** What is left of a typed tip for the whole table once `paid` is taken off it, null where nothing
 * is. */
export function agreedTipLeft(agreed: Decimal, paid: Decimal): Decimal | null {
  const left = subtractDecimal(agreed, paid);
  return compareDecimal(left, decimal("0.00")) <= 0 ? null : left;
}

/** One guest's equal part of what is left of that tip, null where there is none; `guestsLeft`
 * counts this guest. */
export function agreedTipShare(agreed: Decimal, paid: Decimal, guestsLeft: number): Decimal | null {
  const left = agreedTipLeft(agreed, paid);
  return guestsLeft < 1 || left === null ? null : equalShare(left, guestsLeft);
}
