import { expect, it } from "vitest";
import type { RefundOffer } from "./way-lines.js";
import { payoutParts, uncountedCash, whoseMoney } from "./whose-money.js";

const cash = { id: "cash", method: "cash" } as const;
const phone = { id: "phone", method: "cash", uncountedCash: true } as const;
const card = { id: "card", method: "card" } as const;
const booking = { id: "booking", method: "booking_advance" } as const;
const acme = { ...booking, payer: "Acme" };

const offer = (method: RefundOffer["method"], ...ids: string[]): RefundOffer => ({
  method,
  ...(ids.length === 1
    ? { paymentId: ids[0]! }
    : { shares: ids.map((paymentId) => ({ paymentId, amount: "5.00" })) }),
  maximum: `${ids.length * 5}.00`,
  available: true,
});

it("gives the guests' own money back first, or in the order offered, up to the amount", () => {
  const shares = offer("cash", "booking", "card", "cash");
  const paid = [booking, card, cash];
  expect(payoutParts(paid, shares, "7.00")).toEqual([
    { payment: cash, amount: "5.00" },
    { payment: card, amount: "2.00" },
  ]);
  expect(payoutParts(paid, shares, "7.00", "as-offered")).toEqual([
    { payment: booking, amount: "5.00" },
    { payment: card, amount: "2.00" },
  ]);
  expect(payoutParts(paid, offer("cash", "cash"))).toEqual([{ payment: cash, amount: "5.00" }]);
});

it.each([
  ["no booking", [cash, card], [offer("cash", "cash"), offer("card", "card")], ["", ""]],
  ["only guests' money", [cash, acme], [offer("cash", "cash")], ["Paid by guests"]],
  ["one booking's money", [acme], [offer("cash", "booking")], [""]],
  [
    "a way for each",
    [cash, acme],
    [offer("cash", "cash"), offer("outside_waitron", "booking")],
    ["Paid by guests", "Paid by Acme"],
  ],
  [
    "both in one way",
    [cash, acme],
    [offer("cash", "cash", "booking"), offer("outside_waitron", "booking")],
    ["Paid by guests · Acme", "Paid by Acme"],
  ],
  [
    "a booking with no name",
    [cash, booking],
    [offer("cash", "cash"), offer("outside_waitron", "booking"), offer("card", "gone")],
    ["Paid by guests", "Booking payment", ""],
  ],
] as const)("names whose money goes back: %s", (_, payments, offers, names) => {
  expect(offers.map(whoseMoney(offers, payments, "en-GB"))).toEqual(names);
});

it("names only whose money the amount asked for reaches", () => {
  const offers = [offer("cash", "cash", "booking")];
  const name = (requested?: string) =>
    whoseMoney(offers, [cash, acme], "es-ES", requested)(offers[0]!);
  expect(name("5.00")).toBe("Pagado por los comensales");
  expect(name("5.01")).toBe("");
});

it("counts cash as never in a drawer only when all that goes back is", () => {
  const both = offer("cash", "phone", "cash");
  expect(uncountedCash([cash, phone], both, "5.00")).toBe(true);
  expect(uncountedCash([cash, phone], both, "5.01")).toBe(false);
  expect(uncountedCash([], offer("cash", "gone"), "5.00")).toBe(false);
});
