import { centsToDecimal, decimalToCents } from "./cents.js";
import { equalShare } from "./equal-share.js";
import { compareDecimal, decimal, subtractDecimal, type Decimal } from "./money.js";

/** What is left of a typed tip for the whole table once `paid` is taken off it, null where nothing
 * is. */
export function agreedTipLeft(agreed: Decimal, paid: Decimal): Decimal | null {
  const left = subtractDecimal(agreed, paid);
  return compareDecimal(left, decimal("0.00")) <= 0 ? null : left;
}

/** One guest's equal part of what is left of that tip, null where there is none; `guestsLeft`
 * counts this guest. Given `guestsPaid`, those who paid since the tip was agreed, it is never above
 * the part they would have had if everybody before them had taken theirs. */
export function agreedTipShare(
  agreed: Decimal,
  paid: Decimal,
  guestsLeft: number,
  guestsPaid = 0,
): Decimal | null {
  const left = agreedTipLeft(agreed, paid);
  if (guestsLeft < 1 || left === null) return null;
  const guests = guestsPaid + guestsLeft;
  const cents = decimalToCents(agreed);
  const own = Math.floor(cents / guests) + (guestsPaid < cents % guests ? 1 : 0);
  const part = Math.min(own, decimalToCents(equalShare(left, guestsLeft)));
  return part === 0 ? null : centsToDecimal(part);
}
