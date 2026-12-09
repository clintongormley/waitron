import {
  MONEY_SCALE,
  compareDecimal,
  decimal,
  equalShare,
  subtractDecimal,
  sumDecimals,
  toScale,
} from "@waitron/shared";
import type { BillPaymentView } from "../api/payments-api.js";
import { refundableOf } from "./bill-payment.js";
import { chosenGuestTip, type GuestTipPercent } from "./guest-tip.js";

/** What the guest chose on the whole bill, to be shared out when the waiter then splits it.
 * `tipsThen` is {@link billTips} at that moment. */
export type AgreedTip =
  { kind: "percent"; percent: GuestTipPercent } | { kind: "total"; tip: string; tipsThen: string };

/** The tip a guest's share opens with already chosen. */
export type GuestTipPart = { percent: GuestTipPercent } | { tip: string };

/** The tips on a bill: received or being taken, less what has been given back. */
export function billTips(payments: readonly BillPaymentView[]): string {
  const live = payments.filter(({ state }) => state === "received" || state === "pending");
  return toScale(
    sumDecimals(live.map((payment) => decimal(refundableOf(payment).tip))),
    MONEY_SCALE,
  );
}

/** One guest's part of the agreed tip, null where there is none. A typed total's is an equal share
 * of what the bill's tips since have left of it; `guestsLeft` counts this guest. */
export function agreedShareTip(
  agreed: AgreedTip | null,
  on: { share: string | null; tipsNow: string; guestsLeft: number },
): GuestTipPart | null {
  if (agreed === null) return null;
  if (agreed.kind === "percent") {
    const { percent } = agreed;
    return on.share !== null && chosenGuestTip(on.share, percent) === null ? null : { percent };
  }
  const tip = decimal(agreed.tip);
  const since = subtractDecimal(decimal(on.tipsNow), decimal(agreed.tipsThen));
  // A tip from before the agreement given back since adds nothing to what was agreed.
  const unpaid = compareDecimal(since, decimal("0")) < 0 ? tip : subtractDecimal(tip, since);
  if (on.guestsLeft < 1 || compareDecimal(unpaid, decimal("0")) <= 0) return null;
  return { tip: equalShare(unpaid, on.guestsLeft) };
}
