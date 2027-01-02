import { html, type TemplateResult } from "lit";
import {
  addDecimal,
  centsToDecimal,
  decimal,
  formatMoney,
  stringToCents,
  type Decimal,
} from "@waitron/shared";
import { dotParts } from "../dot-parts.js";
import { billMoneyWords, fill } from "../i18n/bill-money-strings.js";
import type { PaymentWay } from "./history.js";
import { refundMaximum, type RefundOffer } from "./way-lines.js";

interface Payer extends PaymentWay {
  payer?: string;
  state?: string;
}
interface Paid extends Payer {
  id: string;
  uncountedCash?: true;
}

/** Cash, then a guest's cards, then a booking's payments: the guests' own money goes back first. */
const payoutOrder = ({ method, booking }: Payer) => (booking ? 2 : method === "card" ? 1 : 0);

export function payoutParts<P extends Paid>(
  payments: readonly P[],
  offer: RefundOffer,
  amount: string = offer.maximum,
  order: "cash-first" | "as-offered" = "cash-first",
) {
  const shares = offer.shares ?? [{ paymentId: offer.paymentId!, amount: offer.maximum }];
  let left = stringToCents(amount);
  const parts = shares.map((share) => ({
    payment: payments.find((p) => p.id === share.paymentId)!,
    amount: share.amount,
  }));
  if (order === "cash-first") parts.sort((a, b) => payoutOrder(a.payment) - payoutOrder(b.payment));
  return parts.flatMap(({ payment, amount }) => {
    const cents = Math.min(left, stringToCents(amount));
    left -= cents;
    return cents ? [{ payment, amount: centsToDecimal(cents) }] : [];
  });
}

const payerOf = ({ booking, payer }: Payer, words: ReturnType<typeof billMoneyWords>) =>
  booking ? payer || words["bill_pay.method_booking"] : words["refund_payout.guests"];

function twoPayers(payments: readonly Payer[], words: ReturnType<typeof billMoneyWords>) {
  const paid = payments.filter(({ state = "received" }) => state === "received");
  return new Set(paid.map((payment) => payerOf(payment, words))).size > 1;
}

/** "Booking payment · Acme SL" for a booking's `payment`, on a bill that holds somebody else's too. */
export function bookingPayment(payments: readonly Payer[], payment: Payer, locale: string) {
  const words = billMoneyWords(locale);
  if (!payment.booking || !twoPayers(payments, words)) return "";
  return [words["bill_pay.method_booking"], payment.payer].filter(Boolean).join(" · ");
}

/** Each payer and what is theirs of `parts`, the first repaid first; nothing for a single payer. */
export function payerAmounts(
  parts: readonly { payment: Paid; amount: string }[],
  locale: string,
): TemplateResult | undefined {
  const words = billMoneyWords(locale);
  const payers = new Map<string, Decimal>();
  for (const { payment, amount } of parts) {
    const name = payerOf(payment, words);
    payers.set(name, addDecimal(payers.get(name) ?? decimal("0.00"), decimal(amount)));
  }
  if (payers.size < 2) return undefined;
  return html`${dotParts(
    [...payers].map(([name, amount]) => `${name} ${formatMoney(amount, locale)}`),
  )}`;
}

/** Whose money each way gives back of `requested`, on a bill that holds a booking's payment and
 * somebody else's; `payments` are all the bill's. */
export function whoseMoney(
  payments: readonly Paid[],
  locale: string,
  requested?: string | null,
  showBookingPayer = false,
) {
  const words = billMoneyWords(locale);
  const shared = twoPayers(payments, words);
  return (offer: RefundOffer): TemplateResult | string => {
    const most = refundMaximum(offer.maximum, requested);
    const parts = payoutParts(payments, offer, most, "as-offered").filter(({ payment }) => payment);
    const first = parts[0]?.payment;
    if (!first || (!shared && !(showBookingPayer && first.booking))) return "";
    const amounts = payerAmounts(parts, locale);
    if (amounts) return amounts;
    if (!first.booking) return words["refund_payout.paid_guests"];
    if (!first.payer) return words["bill_pay.method_booking"];
    return fill(words["refund_payout.paid_booking"], { payer: first.payer });
  };
}

/** Whether all the cash given back is money no drawer or float counted. The box takes the
 * payments of one request in the order offered. */
export const uncountedCash = (
  payments: readonly Paid[],
  cash: RefundOffer,
  amount: string,
): boolean =>
  payoutParts(payments, cash, amount, "as-offered").every(({ payment }) => payment?.uncountedCash);
