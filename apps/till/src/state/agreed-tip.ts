import {
  compareDecimal,
  decimal,
  equalShare,
  subtractDecimal,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
import type { BillPaymentView } from "../api/payments-api.js";
import { refundableOf } from "./bill-payment.js";
import { chosenGuestTip, type GuestTipPercent } from "./guest-tip.js";

/** What the guest chose on the whole bill, to be shared out when the waiter then splits it.
 * `before` holds the ids of the payments on the bill at that moment, whose tips are no part of it. */
export type AgreedTip =
  | { kind: "percent"; percent: GuestTipPercent }
  | { kind: "total"; tip: string; before: readonly string[] };

/** The tip a guest's share opens with already chosen. */
export type GuestTipPart = { percent: GuestTipPercent } | { tip: string };

/** The tips of `payments`: received or being taken, less what has been given back. */
function tipsOn(payments: readonly BillPaymentView[]): Decimal {
  const live = payments.filter(({ state }) => state === "received" || state === "pending");
  return sumDecimals(live.map((payment) => decimal(refundableOf(payment).tip)));
}

/** One guest's part of the agreed tip, null where there is none. A typed total's is an equal share
 * of what the tips of the bill's payments since have left of it; `guestsLeft` counts this guest. */
export function agreedShareTip(
  agreed: AgreedTip | null,
  on: { share: string | null; payments: readonly BillPaymentView[]; guestsLeft: number },
): GuestTipPart | null {
  if (agreed === null) return null;
  if (agreed.kind === "percent") {
    const { percent } = agreed;
    return on.share !== null && chosenGuestTip(on.share, percent) === null ? null : { percent };
  }
  const since = on.payments.filter(({ id }) => !agreed.before.includes(id));
  const unpaid = subtractDecimal(decimal(agreed.tip), tipsOn(since));
  if (on.guestsLeft < 1 || compareDecimal(unpaid, decimal("0")) <= 0) return null;
  return { tip: equalShare(unpaid, on.guestsLeft) };
}
