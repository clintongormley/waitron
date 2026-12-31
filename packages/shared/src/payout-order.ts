import { centsToDecimal, stringToCents } from "./cents.js";

const PAYOUT_ORDER = { cash: 0, card: 1, booking_advance: 2 };

interface Paid {
  id: string;
  method: keyof typeof PAYOUT_ORDER;
}

interface Offer {
  paymentId?: string;
  shares?: readonly { paymentId: string; amount: string }[];
  maximum: string;
}

/** What each payment gives back of `amount`, the first repaid first. "cash-first" is cash, then a
 * guest's cards, then a booking's payments: the guests' own money goes back first. */
export function payoutParts<P extends Paid>(
  payments: readonly P[],
  offer: Offer,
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
