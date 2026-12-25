import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { paymentLines, type BookingPaymentFacts } from "./booking-payment-line.js";

const deposit: BookingPaymentFacts = {
  kind: "ticket",
  purpose: "deposit",
  invoiceNumber: "S/4",
  total: "40.00",
  issuedOn: "2026-12-07",
  outcome: null,
  usedOn: null,
};
const drawn = document.createElement("div");
afterEach(() => render(null, drawn));
const lines = (
  payment: BookingPaymentFacts,
  locale: string,
  href?: (payment: BookingPaymentFacts) => string,
) => {
  render(paymentLines([payment], locale, href), drawn);
  return [...drawn.querySelectorAll('[part="booking-payment-line"]')].map((line) =>
    line.textContent!.replace(/\s+/g, " "),
  );
};

it.each([
  ["en-GB", "Deposit: Receipt S/4 · €40.00 · 7 Dec 2026"],
  ["es-ES", "Señal: Ticket S/4 · 40,00 € · 7 dic 2026"],
  ["ca-ES", "Senyal: Tiquet S/4 · 40,00 € · 7 de des. 2026"],
  ["ca-ES-valencia", "Senyal: Tiquet S/4 · 40,00 € · 7 de des. 2026"],
  ["gl-ES", "Sinal: Tícket S/4 · 40,00 € · 7 dec. 2026"],
])("words a booking's payment in %s, with no link", (locale, line) => {
  expect(lines(deposit, locale)).toEqual([line]);
  expect(drawn.querySelector("a")).toBeNull();
});

it("links the document's number where its page is given", () => {
  lines(deposit, "en-GB", ({ issuedOn }) => `/invoices/${issuedOn}`);
  const link = drawn.querySelector("a")!;
  expect(link.getAttribute("href")).toBe("/invoices/2026-12-07");
  expect(link.textContent).toBe("S/4");
});

it.each<[Partial<BookingPaymentFacts>, string]>([
  [{ outcome: { kind: "kept", on: "2026-12-14" } }, "Kept by the restaurant"],
  [{ outcome: { kind: "given_back", on: "2026-12-14" } }, "Refunded in cash · 14 Dec 2026"],
  [{ usedOn: { table: "Terrace 3" } }, "Used on Terrace 3's bill"],
  [{ usedOn: { table: null } }, "Used on a bill"],
])("says what became of the payment: %o", (patch, state) => {
  expect(lines({ ...deposit, ...patch, kind: "full", purpose: "advance" }, "en-GB")).toEqual([
    "Advance payment: Full invoice S/4 · €40.00 · 7 Dec 2026",
    state,
  ]);
});
