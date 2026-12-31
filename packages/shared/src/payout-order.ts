const PAYOUT_ORDER = { cash: 0, card: 1, booking_advance: 2 };

type Paid = { method: keyof typeof PAYOUT_ORDER };

/** Cash, then a guest's cards, then a booking's payments: the guests' own money goes back first. */
export const byPayoutOrder = (a: Paid, b: Paid) => PAYOUT_ORDER[a.method] - PAYOUT_ORDER[b.method];
