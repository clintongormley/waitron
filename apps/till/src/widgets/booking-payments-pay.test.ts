import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatAbsoluteDate, formatMoney } from "@waitron/shared";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import "./bill-pay-dialog.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { BillBalance, BillPaymentView, WaitingBookingPayment } from "../api/payments-api.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

const acme: WaitingBookingPayment = {
  saleId: "sale-f3",
  invoiceNumber: "F/3",
  kind: "full",
  payer: "Acme SL",
  bookingDate: "2026-12-14",
  partySize: 40,
  left: "1000.00",
  atThisTable: true,
};
const ruiz: WaitingBookingPayment = {
  saleId: "sale-s9",
  invoiceNumber: "S/9",
  kind: "ticket",
  payer: "Marta Ruiz",
  bookingDate: "2026-12-14",
  partySize: 1,
  left: "300.00",
  atThisTable: false,
};

function balanceOf(over: Partial<BillBalance> = {}): BillBalance {
  return {
    workingOrderId: "wo-4",
    revision: 0,
    status: "open",
    total: "1400.00",
    received: "0.00",
    reserved: "0.00",
    outstanding: "1400.00",
    tips: "0.00",
    payments: [],
    bookingPaymentsWaiting: [acme, ruiz],
    ...over,
  };
}

async function mount(over: Partial<TillBillPayDialog> = {}) {
  const { el } = await mountWidget<TillBillPayDialog>("till-bill-pay-dialog", {
    balance: balanceOf(),
    quiet: true,
    way: "whole",
    tableName: "Table 7",
    billName: "Bill 1",
    cardReader: "simulator",
    ...over,
  });
  return el;
}

const root = (el: TillBillPayDialog) => el.shadowRoot!;
const text = (node: Element | ShadowRoot | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const money = (amount: string) => formatMoney(amount, currentLocale());
it("keeps waiting payments from this table and other tables out of Pay", async () => {
  const el = await mount();
  expect(root(el).querySelector("[data-quiet-pay-card]")).not.toBeNull();
  expect(root(el).querySelector("[data-booking-payment]")).toBeNull();
});

describe("a booking payment in the payments list", () => {
  const taken: BillPaymentView = {
    id: "bp-1",
    submissionId: "s-1",
    kind: "contribution",
    shareOf: null,
    method: "booking_advance",
    entry: null,
    applied: "1000.00",
    tip: "0.00",
    tendered: null,
    change: null,
    state: "received",
    createdAt: "2026-12-14T20:00:00.000Z",
    receivedAt: "2026-12-14T20:00:00.000Z",
    refunds: [],
    hasTicket: true,
    saleId: "sale-f3",
    ticket: {
      invoiceNumber: "F/3",
      kind: "full",
      issuedOn: "2026-12-07",
      total: "1000.00",
      vatBreakdown: [{ rate: "10.00", base: "909.09", tax: "90.91" }],
    },
    left: "1000.00",
    tipLeft: "0.00",
  };
  const after = balanceOf({
    received: "1000.00",
    outstanding: "400.00",
    payments: [taken],
    bookingPaymentsWaiting: [],
  });

  it("names the method Booking payment and its full invoice with the single-day date", async () => {
    const el = await mount({ balance: after });
    const row = root(el).querySelector("[data-payment]")!;
    expect(row.querySelector("wt-menu-row")!.label).toBe("Booking payment");
    expect(text(row.querySelector("[data-payment-ticket]"))).toBe(
      `Full invoice F/3, ${formatAbsoluteDate("2026-12-07", "en")}: ${money("1000.00")} · VAT 10%: base ${money("909.09")}, VAT ${money("90.91")}`,
    );
  });

  it("names the method in Spanish", async () => {
    setLocale("es");
    try {
      const el = await mount({ balance: after });
      expect(
        root(el).querySelector<HTMLElementTagNameMap["wt-menu-row"]>("[data-payment] wt-menu-row")!
          .label,
      ).toBe(es["bill_pay.method_booking"]);
    } finally {
      setLocale("en");
    }
  });
});
