import {
  compareDecimal,
  decimal,
  equalShare,
  shareByWeight,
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

const ZERO = decimal("0.00");

/** The tip a guest's share opens with already chosen. */
export type GuestTipPart = { percent: GuestTipPercent } | { tip: string };

/** The tips of `payments`: received or being taken, less what has been given back. */
function tipsOn(payments: readonly BillPaymentView[]): Decimal {
  const live = payments.filter(({ state }) => state === "received" || state === "pending");
  return sumDecimals(live.map((payment) => decimal(refundableOf(payment).tip)));
}

/** An agreed percentage, unless it comes to no tip on `amount`; kept while `amount` is unknown. */
function percentPart(percent: GuestTipPercent, amount: string | null): GuestTipPart | null {
  return amount !== null && chosenGuestTip(amount, percent) === null ? null : { percent };
}

/** One guest's part of the agreed tip, null where there is none. A typed total's is an equal share
 * of what the tips of the bill's payments since, and `itemsTips` (see `agreedItemsTip`), have left of
 * it; `guestsLeft` counts this guest. */
export function agreedShareTip(
  agreed: AgreedTip | null,
  on: {
    share: string | null;
    payments: readonly BillPaymentView[];
    guestsLeft: number;
    itemsTips: string;
  },
): GuestTipPart | null {
  if (agreed === null) return null;
  if (agreed.kind === "percent") return percentPart(agreed.percent, on.share);
  const unpaid = unpaidOf(agreed, on.payments, decimal(on.itemsTips));
  if (on.guestsLeft < 1 || unpaid === null) return null;
  return { tip: equalShare(unpaid, on.guestsLeft) };
}

/** What is left of a typed total once the tips of the bill's payments since, and `elsewhere`, are
 * taken off it; null where nothing is. */
function unpaidOf(
  agreed: Extract<AgreedTip, { kind: "total" }>,
  payments: readonly BillPaymentView[],
  elsewhere: Decimal,
): Decimal | null {
  const since = payments.filter(({ id }) => !agreed.before.includes(id));
  const unpaid = subtractDecimal(subtractDecimal(decimal(agreed.tip), tipsOn(since)), elsewhere);
  return compareDecimal(unpaid, ZERO) <= 0 ? null : unpaid;
}

/** The part of the agreed tip on the dishes one guest pays for, priced `dishes`, null where there is
 * none. A typed total's is what is unpaid of it in proportion to the bill's price still to pay,
 * `outstanding`. Dishes paid for leave with their tip on a bill of their own, so this bill's
 * `payments` never show it: `itemsTips` is the sum of those tips since the agreement. */
export function agreedItemsTip(
  agreed: AgreedTip | null,
  on: {
    dishes: string | null;
    outstanding: string | null;
    payments: readonly BillPaymentView[];
    itemsTips: string;
  },
): GuestTipPart | null {
  if (agreed === null) return null;
  if (agreed.kind === "percent") return percentPart(agreed.percent, on.dishes);
  if (on.dishes === null || on.outstanding === null) return null;
  const unpaid = unpaidOf(agreed, on.payments, decimal(on.itemsTips));
  if (unpaid === null) return null;
  const dishes = decimal(on.dishes);
  if (compareDecimal(dishes, ZERO) <= 0) return null;
  const rest = subtractDecimal(decimal(on.outstanding), dishes);
  const [tip] = shareByWeight(unpaid, [dishes, compareDecimal(rest, ZERO) < 0 ? ZERO : rest]);
  return compareDecimal(tip!, ZERO) === 0 ? null : { tip: tip! };
}
