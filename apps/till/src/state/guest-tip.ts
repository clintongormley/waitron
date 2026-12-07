import { decimal, percentOf } from "@waitron/shared";

/** The tip percentages the guest is offered, the same at every venue. */
export const GUEST_TIP_PERCENTS = [5, 10, 15] as const;

export type GuestTipPercent = (typeof GUEST_TIP_PERCENTS)[number];

export interface GuestTipOption {
  percent: GuestTipPercent;
  /** Null while the bill's total is unknown. */
  amount: string | null;
}

/**
 * The tip a percentage of `total` comes to, rounded half away from zero to the cent. The chosen
 * percentage is held rather than this amount, so a bill that changes is worked out again.
 */
export function guestTipAmount(
  total: string | null,
  percent: GuestTipPercent | null,
): string | null {
  if (total === null || percent === null) return null;
  return percentOf(decimal(total), decimal(String(percent)));
}

export function guestTipOptions(total: string | null): GuestTipOption[] {
  return GUEST_TIP_PERCENTS.map((percent) => ({ percent, amount: guestTipAmount(total, percent) }));
}

/** Done hands the tip over only once there is one to hand over. */
export function guestTipDone(total: string | null, percent: GuestTipPercent | null): boolean {
  return guestTipAmount(total, percent) !== null;
}
