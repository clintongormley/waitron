import { expect, it } from "vitest";
import { byPayoutOrder } from "./payout-order.js";

it("gives back cash, then cards, then a booking's payments, each in the order it came", () => {
  const paid = [
    { id: "booking", method: "booking_advance" },
    { id: "card 1", method: "card" },
    { id: "cash", method: "cash" },
    { id: "card 2", method: "card" },
  ] as const;
  expect([...paid].sort(byPayoutOrder).map(({ id }) => id)).toEqual([
    "cash",
    "card 1",
    "card 2",
    "booking",
  ]);
});
