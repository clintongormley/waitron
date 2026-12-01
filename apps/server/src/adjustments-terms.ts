import { isPercentBp, percentReduction } from "@waitron/adjustments";
import { compareDecimal, decimal, MONEY_SCALE, toScale, type Decimal } from "@waitron/shared";
import type { AdjustmentAsk } from "./adjustments-apply.js";
import { invalid } from "./bill-allocation.js";

const ZERO = decimal("0");

/** Refuses a percentage or an amount that does not fit the action. */
export function refuseInvalidTerms(ask: AdjustmentAsk): void {
  if (ask.action === "discount_percent") {
    if (ask.amount !== undefined) throw invalid("amount");
    const bp = ask.percentBp;
    if (!isPercentBp(bp) || bp === 0) throw invalid("percentBp");
    return;
  }
  if (ask.percentBp !== undefined) throw invalid("percentBp");
  if (ask.action === "discount_amount") {
    const amount = ask.amount;
    if (
      amount === undefined ||
      compareDecimal(amount, ZERO) <= 0 ||
      compareDecimal(toScale(amount, MONEY_SCALE), amount) !== 0
    ) {
      throw invalid("amount");
    }
    return;
  }
  if (ask.amount !== undefined) throw invalid("amount");
}

/** The discount a percentage or an amount asks for off `base`, checked against the action. */
export function requestedDiscount(ask: AdjustmentAsk, base: Decimal): Decimal {
  refuseInvalidTerms(ask);
  if (ask.action === "discount_percent") return percentReduction(base, ask.percentBp!);
  if (ask.action === "discount_amount") return ask.amount!;
  return base;
}
