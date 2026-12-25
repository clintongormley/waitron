import {
  guestTipAmount,
  compareDecimal,
  decimal,
  isZeroDecimal,
  subtractDecimal,
} from "@waitron/shared";
import { typedMoney } from "./bill-payment.js";
import type { GuestBillView } from "./guest-bill.js";

export { guestTipAmount, guestTipOptions } from "@waitron/shared";
/** A guest can type a tip even when no suggested rate rounds to a cent. */
export function guestTipLeavable(total: string | null): boolean {
  return total === null || compareDecimal(decimal(total), decimal("0")) > 0;
}

/** A read still in flight shows unavailable choices; a failed read offers none. */
export function guestTipShown(
  view: Pick<GuestBillView, "total" | "failed"> | null,
  tipOffered: boolean,
): boolean {
  return tipOffered && view !== null && !view.failed && guestTipLeavable(view.total);
}

/** A rate that rounds to zero leaves no tip. */
export function chosenGuestTip(total: string | null, percent: number | null): string | null {
  const amount = guestTipAmount(total, percent);
  return amount === null || isZeroDecimal(decimal(amount)) ? null : amount;
}

/** The tip above the bill, null when the guest pays the bill itself. */
export interface CustomGuestTip {
  tip: string | null;
}

/**
 * What Done hands over for the total the guest typed: null, keeping Done off, while the bill's total
 * is unknown or the entry is not an amount at least the bill; otherwise the tip above the bill, null
 * when the guest typed the bill itself.
 */
export function customGuestTip(total: string | null, typed: string): CustomGuestTip | null {
  const pays = typedMoney(typed);
  if (total === null || pays === null) return null;
  const bill = decimal(total);
  if (compareDecimal(pays, bill) < 0) return null;
  const tip = subtractDecimal(pays, bill);
  return { tip: isZeroDecimal(tip) ? null : tip };
}

/** Whether the guest typed an amount below a known bill. */
export function customGuestShort(total: string | null, typed: string): boolean {
  const pays = typedMoney(typed);
  return total !== null && pays !== null && compareDecimal(pays, decimal(total)) < 0;
}
