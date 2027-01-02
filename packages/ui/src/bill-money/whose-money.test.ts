import { expect, it } from "vitest";
import { adoptStyles, html, render } from "lit";
import { billMoneyWords } from "../i18n/bill-money-strings.js";
import { refundWayStyles, type RefundOffer } from "./way-lines.js";
import { bookingPayment, payoutParts, uncountedCash, whoseMoney } from "./whose-money.js";

const cash = { id: "cash", method: "cash" } as const;
const phone = { id: "phone", method: "cash", uncountedCash: true } as const;
const card = { id: "card", method: "card" } as const;
const booking = { id: "booking", method: "cash", booking: true } as const;
const acme = { ...booking, payer: "Acme" };

const offer = (method: RefundOffer["method"], ...ids: string[]): RefundOffer => ({
  method,
  ...(ids.length === 1
    ? { paymentId: ids[0]! }
    : { shares: ids.map((paymentId) => ({ paymentId, amount: "5.00" })) }),
  maximum: `${ids.length * 5}.00`,
  available: true,
});

const words = (line: unknown) => {
  const root = document.createElement("div");
  render(html`${line}`, root);
  return root.textContent!.replace(/\s+/g, " ").trim();
};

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
    ["Guests €5.00 · Acme €5.00", "Paid by Acme"],
  ],
  [
    "a booking with no name",
    [cash, booking],
    [offer("cash", "cash"), offer("outside_waitron", "booking"), offer("card", "gone")],
    ["Paid by guests", "Booking payment", ""],
  ],
  [
    "two bookings",
    [acme, { ...booking, id: "berta", payer: "Berta" }],
    [offer("cash", "booking", "berta")],
    ["Acme €5.00 · Berta €5.00"],
  ],
  [
    "a booking's money left on a bill guests paid too",
    [cash, acme],
    [offer("cash", "booking"), offer("outside_waitron", "booking")],
    ["Paid by Acme", "Paid by Acme"],
  ],
  [
    "a booking's money beside a card that took none",
    [{ ...card, state: "declined" }, acme],
    [offer("cash", "booking")],
    [""],
  ],
] as const)("names whose money goes back: %s", (_, payments, offers, names) => {
  expect(offers.map(whoseMoney(payments, "en-GB")).map(words)).toEqual(names);
});

const share = (paymentId: string, amount: string) => ({ paymentId, amount });
const over = (method: RefundOffer["method"], maximum: string, ...shares: object[]) =>
  ({ method, maximum, available: true, shares }) as RefundOffer;
const inCash = over("cash", "8.00", share("cash", "5.00"), share("booking", "3.00"));
const outside = over("outside_waitron", "8.00", share("booking", "3.00"), share("cash", "5.00"));
const left = over("cash", "3.00", share("booking", "3.00"));
it.each([
  [inCash, acme, "8.00", "Guests €5.00 · Acme €3.00"],
  [outside, acme, "8.00", "Acme €3.00 · Guests €5.00"],
  [inCash, acme, "6.00", "Guests €5.00 · Acme €1.00"],
  [outside, acme, "6.00", "Acme €3.00 · Guests €3.00"],
  [inCash, acme, "5.00", "Paid by guests"],
  [left, acme, "3.00", "Paid by Acme"],
  [inCash, booking, "8.00", "Guests €5.00 · Booking payment €3.00"],
])("follows the amount typed: %#", (offered, booked, amount, line) => {
  expect(words(whoseMoney([cash, booked], "en-GB", amount)(offered))).toBe(line);
});

it("names two payers in the reader's language", () => {
  const guests = billMoneyWords("es-ES")["refund_payout.guests"];
  expect(words(whoseMoney([cash, acme], "es-ES", "6.00")(inCash))).toBe(
    `${guests} 5,00 € · Acme 1,00 €`,
  );
});

it("keeps a name with its amount where the line wraps", () => {
  const root = document.createElement("div");
  adoptStyles(root.attachShadow({ mode: "open" }), [refundWayStyles]);
  root.style.width = "max-content";
  document.body.append(root);
  render(
    html`${whoseMoney([cash, { ...booking, payer: "Acme SL" }], "en-GB", "8.00")(inCash)}`,
    root.shadowRoot!,
  );
  root.style.width = `${root.getBoundingClientRect().width - 5}px`;
  const parts = [...root.shadowRoot!.querySelectorAll(".dot-part")];
  const [guests, company] = parts.map((part) => part.getBoundingClientRect());
  root.remove();
  expect(company!.top).toBeGreaterThanOrEqual(guests!.bottom - 1);
  expect(company!.height).toBeCloseTo(guests!.height, 0);
});

it("names a booking's payment only on a bill that holds somebody else's too", () => {
  expect(bookingPayment([cash, acme], acme, "en-GB")).toBe("Booking payment · Acme");
  expect(bookingPayment([cash, booking], booking, "en-GB")).toBe("Booking payment");
  expect(bookingPayment([cash, acme], cash, "en-GB")).toBe("");
  expect(bookingPayment([{ ...cash, state: "failed" }, acme], acme, "en-GB")).toBe("");
});

it("knows a booking's payment by its mark when it was paid outside Waitron", () => {
  const away = { ...acme, method: "outside_waitron" } as const;
  expect(words(whoseMoney([cash, away], "en-GB", "6.00")(inCash))).toBe(
    "Guests €5.00 · Acme €1.00",
  );
  expect(bookingPayment([cash, away], away, "en-GB")).toBe("Booking payment · Acme");
  expect(payoutParts([away, card], offer("cash", "booking", "card"), "5.00")).toEqual([
    { payment: card, amount: "5.00" },
  ]);
});

it("counts cash as never in a drawer only when all that goes back is", () => {
  const both = offer("cash", "phone", "cash");
  expect(uncountedCash([cash, phone], both, "5.00")).toBe(true);
  expect(uncountedCash([cash, phone], both, "5.01")).toBe(false);
  expect(uncountedCash([], offer("cash", "gone"), "5.00")).toBe(false);
});
