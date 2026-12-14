import {
  DEFAULT_TIP_RATES,
  compareDecimal,
  decimal,
  isZeroDecimal,
  percentOf,
  subtractDecimal,
} from "@waitron/shared";
import { typedMoney } from "./bill-payment.js";
import type { GuestBillView } from "./guest-bill.js";

export interface GuestTipOption {
  percent: number;
  /** Null while the bill's total is unknown. */
  amount: string | null;
}

/** The tip a percentage of `total` comes to, rounded half away from zero to the cent. */
export function guestTipAmount(total: string | null, percent: number | null): string | null {
  if (total === null || percent === null) return null;
  return percentOf(decimal(total), decimal(String(percent)));
}

export function guestTipOptions(
  total: string | null,
  rates: readonly string[] = DEFAULT_TIP_RATES,
  agreed: number | null = null,
): GuestTipOption[] {
  const percents = rates.map(Number);
  if (agreed !== null && !percents.includes(agreed)) {
    percents.push(agreed);
    percents.sort((a, b) => a - b);
  }
  return percents
    .map((percent) => ({ percent, amount: guestTipAmount(total, percent) }))
    .filter(({ amount }) => amount === null || !isZeroDecimal(decimal(amount)));
}

export function guestTipLeavable(
  total: string | null,
  rates: readonly string[] = DEFAULT_TIP_RATES,
  agreed: number | null = null,
): boolean {
  return guestTipOptions(total, rates, agreed).length > 0;
}

/** A read still in flight shows unavailable choices; a failed read offers none. */
export function guestTipShown(
  view: Pick<GuestBillView, "total" | "failed"> | null,
  tipOffered: boolean,
  rates: readonly string[] = DEFAULT_TIP_RATES,
): boolean {
  return tipOffered && view !== null && !view.failed && guestTipLeavable(view.total, rates);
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
