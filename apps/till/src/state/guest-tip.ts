import {
  compareDecimal,
  decimal,
  isZeroDecimal,
  percentOf,
  subtractDecimal,
} from "@waitron/shared";
import { typedMoney } from "./bill-payment.js";
import type { GuestBillView } from "./guest-bill.js";

/** The tip percentages the guest can be offered, the same at every venue. */
export const GUEST_TIP_PERCENTS = [5, 10, 15] as const;

export type GuestTipPercent = (typeof GUEST_TIP_PERCENTS)[number];

export interface GuestTipOption {
  percent: GuestTipPercent;
  /** Null while the bill's total is unknown. */
  amount: string | null;
}

/** The tip a percentage of `total` comes to, rounded half away from zero to the cent. */
export function guestTipAmount(
  total: string | null,
  percent: GuestTipPercent | null,
): string | null {
  if (total === null || percent === null) return null;
  return percentOf(decimal(total), decimal(String(percent)));
}

export function guestTipOptions(total: string | null): GuestTipOption[] {
  return GUEST_TIP_PERCENTS.filter(
    (percent) => total === null || chosenGuestTip(total, percent) !== null,
  ).map((percent) => ({ percent, amount: guestTipAmount(total, percent) }));
}

export function guestTipLeavable(total: string | null): boolean {
  return guestTipOptions(total).length > 0;
}

/** Whether the guest is offered a tip: never on a failed read, whose total is unknown for good,
 * though a total still being read offers all three percentages. */
export function guestTipShown(
  view: Pick<GuestBillView, "total" | "failed"> | null,
  tipOffered: boolean,
): boolean {
  return tipOffered && view !== null && !view.failed && guestTipLeavable(view.total);
}

/** The tip Done hands over, null until there is one to hand over: a tip of €0.00 is none. */
export function chosenGuestTip(
  total: string | null,
  percent: GuestTipPercent | null,
): string | null {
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
