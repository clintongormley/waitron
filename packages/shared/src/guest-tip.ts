import { decimal, isZeroDecimal, percentOf } from "./money.js";
import { DEFAULT_TIP_RATES } from "./suggested-tip-rates.js";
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
