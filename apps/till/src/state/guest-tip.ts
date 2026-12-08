import { decimal, isZeroDecimal, percentOf } from "@waitron/shared";

/** The tip percentages the guest is offered, the same at every venue. */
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

/** Leaves out a percentage that comes to €0.00; while the total is unknown, shows all three. */
export function guestTipOptions(total: string | null): GuestTipOption[] {
  return GUEST_TIP_PERCENTS.filter(
    (percent) => total === null || chosenGuestTip(total, percent) !== null,
  ).map((percent) => ({ percent, amount: guestTipAmount(total, percent) }));
}

export function guestTipLeavable(total: string | null): boolean {
  return guestTipOptions(total).length > 0;
}

/** The tip Done hands over, null until there is one to hand over: a tip of €0.00 is none. */
export function chosenGuestTip(
  total: string | null,
  percent: GuestTipPercent | null,
): string | null {
  const amount = guestTipAmount(total, percent);
  return amount === null || isZeroDecimal(decimal(amount)) ? null : amount;
}
