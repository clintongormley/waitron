import { compareDecimal, decimal, type Decimal } from "./money.js";

export const DEFAULT_TIP_RATES = ["5", "10", "15"] as const;

type TipRateFault =
  | "management.request_invalid"
  | "payment.tip_rates_required"
  | "payment.tip_rate_duplicate"
  | "payment.tip_rate_out_of_range";

const MIN = decimal("0");
const MAX = decimal("100");

export function parseSuggestedTipRates(
  input: unknown,
): { ok: true; rates: string[] } | { ok: false; code: TipRateFault; index: number | null } {
  if (!Array.isArray(input) || input.length > DEFAULT_TIP_RATES.length)
    return { ok: false, code: "management.request_invalid", index: null };
  const rates = new Set<Decimal>();
  for (const [index, raw] of input.entries()) {
    if (raw === "") continue;
    if (typeof raw !== "string" || !/^-?\d+(?:\.\d{1,2})?$/.test(raw))
      return { ok: false, code: "management.request_invalid", index };
    const rate = decimal(
      raw
        .replace(/^(-?)0+(?=\d)/, "$1")
        .replace(/(\.\d*?)0+$/, "$1")
        .replace(/\.$/, ""),
    );
    if (compareDecimal(rate, MIN) <= 0 || compareDecimal(rate, MAX) > 0)
      return { ok: false, code: "payment.tip_rate_out_of_range", index };
    if (rates.has(rate)) return { ok: false, code: "payment.tip_rate_duplicate", index };
    rates.add(rate);
  }
  return rates.size === 0
    ? { ok: false, code: "payment.tip_rates_required", index: 0 }
    : { ok: true, rates: [...rates].sort(compareDecimal) };
}
