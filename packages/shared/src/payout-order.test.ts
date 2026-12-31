import { expect, it } from "vitest";
import { payoutParts } from "./payout-order.js";

const booking = { id: "booking", method: "booking_advance" } as const;
const card1 = { id: "card 1", method: "card" } as const;
const cash = { id: "cash", method: "cash" } as const;
const card2 = { id: "card 2", method: "card" } as const;
const paid = [booking, card1, cash, card2];
const offer = {
  shares: paid.map(({ id }) => ({ paymentId: id, amount: "5.00" })),
  maximum: "20.00",
};

it("gives back cash, then cards, then a booking's payments, each in the order it came", () => {
  expect(payoutParts(paid, offer).map(({ payment }) => payment.id)).toEqual([
    "cash",
    "card 1",
    "card 2",
    "booking",
  ]);
});

it("gives back in the order offered, up to the amount", () => {
  expect(payoutParts(paid, offer, "7.50", "as-offered")).toEqual([
    { payment: booking, amount: "5.00" },
    { payment: card1, amount: "2.50" },
  ]);
});

it("gives back the whole of an offer from one payment", () => {
  expect(payoutParts(paid, { paymentId: "cash", maximum: "3.00" })).toEqual([
    { payment: cash, amount: "3.00" },
  ]);
});
