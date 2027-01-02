import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { formatAbsoluteDate, formatMoney } from "@waitron/shared";
import { paymentOf } from "../../test/bill-pay-app.js";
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
const rows = (el: TillBillPayDialog) =>
  [...root(el).querySelectorAll("[data-booking-payment]")] as (HTMLElement & {
    label: string;
    description: string;
    amount: string;
    opens: boolean;
  })[];
describe("Pay's booking payments", () => {
  it("lists each waiting booking payment above what is to pay, this table's first, naming its kind, number, payer, booking day, guests and amount", async () => {
    const el = await mount();

    const section = root(el).querySelector("[data-booking-payments]")!;
    expect(text(section.querySelector("h3"))).toBe("Put a booking payment on this bill");
    expect(
      section.compareDocumentPosition(root(el).querySelector("[data-quiet-pay-amount]")!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const day = formatAbsoluteDate("2026-12-14", "en");
    expect(rows(el).map((row) => [row.label, row.description, row.amount, row.opens])).toEqual([
      [
        "Full invoice F/3 · Acme\u00a0SL",
        `Booking for ${day} · 40\u00a0guests`,
        money("1000.00"),
        false,
      ],
      [
        "Receipt S/9 · Marta\u00a0Ruiz",
        `Booking for ${day} · 1\u00a0guest`,
        money("300.00"),
        false,
      ],
    ]);
  });

  it("words the list in Spanish", async () => {
    setLocale("es");
    try {
      const el = await mount();
      expect(text(root(el).querySelector("[data-booking-payments] h3"))).toBe(
        es["bill_pay.booking_payments"],
      );
      expect([rows(el)[0]!.label, rows(el)[0]!.description]).toEqual([
        `${es["bill_pay.kind_full"]} F/3 · Acme\u00a0SL`,
        `Reserva del ${formatAbsoluteDate("2026-12-14", "es")} · 40\u00a0comensales`,
      ]);
    } finally {
      setLocale("en");
    }
  });

  it("shows no list when none waits", async () => {
    const el = await mount({ balance: balanceOf({ bookingPaymentsWaiting: [] }) });
    expect(root(el).querySelector("[data-booking-payments]")).toBeNull();
  });
});

it.each([
  [{ code: "advance.not_waiting", status: 409 }, "This booking's payment is no longer waiting."],
  [new Error("boom"), "Request unsuccessful, please try again."],
] as const)("shows a refused booking payment beside the list", async (error, message) => {
  const el = await mount({ takeOff: vi.fn().mockRejectedValue(error) });
  await userEvent.click(rows(el)[0]!);
  await expect
    .poll(() => text(root(el).querySelector("[data-booking-payments] [role=alert]")))
    .toBe(message);
});

it.each([false, true])(
  "keeps the refusal under the used payment after refresh, another waiting %s",
  async (another) => {
    const refreshed = balanceOf({ bookingPaymentsWaiting: another ? [ruiz] : [] });
    const el = await mount({
      balance: balanceOf({ bookingPaymentsWaiting: another ? [acme, ruiz] : [acme] }),
      takeOff: vi.fn().mockRejectedValueOnce({ code: "advance.not_waiting", status: 409 }),
      rereadBalance: async () => {
        el.balance = refreshed;
        return refreshed;
      },
    });
    await userEvent.click(rows(el)[0]!);
    await expect.poll(() => el.balance).toBe(refreshed);
    const used = root(el).querySelector('[data-booking-payment="sale-f3"]');
    expect(used).toHaveProperty("disabled", true);
    expect(text(used!.nextElementSibling)).toBe("This booking's payment is no longer waiting.");
    if (another) {
      await userEvent.click(rows(el).find((row) => row.dataset.bookingPayment === ruiz.saleId)!);
      await expect
        .poll(() => rows(el).map((row) => row.dataset.bookingPayment))
        .toEqual([ruiz.saleId]);
      expect(root(el).querySelector("[role=alert]")).toBeNull();
    }
  },
);

it.each(["cash", "outside_waitron"] as const)(
  "drops the refusal once the bill holds the booking's payment, paid by %s",
  async (method) => {
    const el = await mount({
      takeOff: vi.fn().mockRejectedValue({ code: "advance.not_waiting", status: 409 }),
      rereadBalance: async () => {
        const held = paymentOf({ method, booking: true, saleId: acme.saleId, hasTicket: true });
        el.balance = balanceOf({ bookingPaymentsWaiting: [ruiz], payments: [held] });
        return el.balance;
      },
    });
    await userEvent.click(rows(el)[0]!);
    await expect
      .poll(() => rows(el).map((row) => row.dataset.bookingPayment))
      .toEqual([ruiz.saleId]);
    expect(root(el).querySelector("[data-booking-payments] [role=alert]")).toBeNull();
  },
);

it("applies the selected payment only once while waiting for the box", async () => {
  let answer!: () => void;
  const takeOff = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
  const el = await mount({ takeOff });
  rows(el)[0]!.click();
  rows(el)[1]!.click();
  await el.updateComplete;
  expect(takeOff).toHaveBeenCalledExactlyOnceWith("sale-f3");
  expect(rows(el)[0]).toHaveProperty("disabled", true);
  expect(rows(el)[0]).toHaveProperty("busy", true);
  expect(rows(el)[1]).toHaveProperty("busy", false);
  expect(root(el).querySelector("[data-quiet-pay-card]")).toHaveProperty("disabled", true);
  answer();
  await expect.poll(() => rows(el)[0]).toHaveProperty("disabled", false);
});

describe("a booking payment in the payments list", () => {
  const taken: BillPaymentView = {
    id: "bp-1",
    submissionId: "s-1",
    kind: "contribution",
    shareOf: null,
    method: "outside_waitron",
    booking: true,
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
      const payments = [{ ...taken, method: "cash" as const }];
      const el = await mount({ balance: { ...after, payments } });
      expect(
        root(el).querySelector<HTMLElementTagNameMap["wt-menu-row"]>("[data-payment] wt-menu-row")!
          .label,
      ).toBe(es["bill_pay.method_booking"]);
    } finally {
      setLocale("en");
    }
  });
});
