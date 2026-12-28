import { centsToDecimal, stringToCents } from "@waitron/shared";
import { billMoneyWords, fill } from "../i18n/bill-money-strings.js";
import type { PAYMENT_METHODS } from "./history.js";
import { refundMaximum, type RefundOffer } from "./way-lines.js";

interface Paid {
  id: string;
  method: keyof typeof PAYMENT_METHODS;
  payer?: string;
  uncountedCash?: true;
}

/** Cash, then a guest's cards, then a booking's payments: the guests' own money goes back first. */
const PAYOUT_ORDER = { cash: 0, card: 1, booking_advance: 2 };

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
  if (order === "cash-first")
    parts.sort((a, b) => PAYOUT_ORDER[a.payment.method] - PAYOUT_ORDER[b.payment.method]);
  return parts.flatMap(({ payment, amount }) => {
    const cents = Math.min(left, stringToCents(amount));
    left -= cents;
    return cents ? [{ payment, amount: centsToDecimal(cents) }] : [];
  });
}

/** Whose money each way gives back of `requested`, named when the ways differ, or when it is the
 * guests' and `payments` includes a booking's payment. */
export function whoseMoney(
  offers: readonly RefundOffer[],
  payments: readonly Paid[],
  locale: string,
  requested?: string | null,
) {
  const words = billMoneyWords(locale);
  const names = offers.map((offer) => {
    const most = refundMaximum(offer.maximum, requested);
    const from = payoutParts(payments, offer, most, "as-offered").flatMap(
      ({ payment }) => payment ?? [],
    );
    if (!from.length) return "";
    const booked = from.filter(({ method }) => method === "booking_advance");
    const all = booked.length === from.length;
    if (all && !booked.some((paid) => paid.payer)) return words["bill_pay.method_booking"];
    const payer = [
      ...new Set(booked.map((paid) => paid.payer || words["bill_pay.method_booking"])),
    ].join(" · ");
    if (all) return fill(words["refund_payout.paid_booking"], { payer });
    return [words["refund_payout.paid_guests"], payer].filter(Boolean).join(" · ");
  });
  const differ = new Set(names.filter(Boolean)).size > 1;
  const booked = payments.some(({ method }) => method === "booking_advance");
  return (offer: RefundOffer) => {
    const name = names[offers.indexOf(offer)]!;
    return differ || (booked && name === words["refund_payout.paid_guests"]) ? name : "";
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
