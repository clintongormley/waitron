import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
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
const rows = (el: TillBillPayDialog) =>
  [...root(el).querySelectorAll("[data-booking-payment]")] as (HTMLElement & {
    label: string;
    description: string;
    amount: string;
    opens: boolean;
  })[];
const step = (el: TillBillPayDialog) => root(el).querySelector("[data-take-off]");
const button = (el: TillBillPayDialog, name: string) =>
  root(el).querySelector<HTMLElement>(`[data-take-off-${name}]`);

describe("Pay's booking payments", () => {
  it("lists each waiting booking payment above what is to pay, this table's first, naming its kind, number, payer, booking day, guests and amount", async () => {
    const el = await mount();

    const section = root(el).querySelector("[data-booking-payments]")!;
    expect(text(section.querySelector("h3"))).toBe("Booking payments");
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
        true,
      ],
      ["Receipt S/9 · Marta\u00a0Ruiz", `Booking for ${day} · 1\u00a0guest`, money("300.00"), true],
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

describe("Take off", () => {
  it("asks first, with the payment and what is still to pay after it, Take off over Stop, and sends nothing until Take off", async () => {
    const takeOff = vi.fn().mockResolvedValue(undefined);
    const el = await mount({ takeOff });

    await userEvent.click(rows(el)[0]!);
    await el.updateComplete;

    expect(step(el)).not.toBeNull();
    const bar = root(el).querySelector("wt-top-bar")!;
    expect([bar.heading, bar.subtitle, bar.backLabel]).toEqual(["Take off", "Bill 1", "Pay"]);
    expect(text(root(el).querySelector("[data-take-off-question]"))).toBe(
      `Take off ${money("1000.00")} paid by Acme SL? This cannot be undone.`,
    );
    expect(
      [...root(el).querySelectorAll("[data-take-off-facts] > div")].map((row) => text(row)),
    ).toEqual([
      `Full invoice F/3 · Acme SL ${money("1000.00")}`,
      `Still to pay after it ${money("400.00")}`,
    ]);
    expect(button(el, "confirm")!.getAttribute("variant")).toBe("primary");
    expect(button(el, "stop")!.getAttribute("variant")).toBe("secondary");
    expect(
      button(el, "confirm")!.compareDocumentPosition(button(el, "stop")!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(takeOff).not.toHaveBeenCalled();

    await userEvent.click(button(el, "confirm")!);
    await vi.waitFor(() => expect(step(el)).toBeNull());
    expect(takeOff).toHaveBeenCalledExactlyOnceWith("sale-f3");
  });

  it("words the question in Spanish, with Aplicar", async () => {
    setLocale("es");
    try {
      const el = await mount({ takeOff: vi.fn() });
      await userEvent.click(rows(el)[0]!);
      await el.updateComplete;
      expect(root(el).querySelector("wt-top-bar")!.heading).toBe("Aplicar");
      expect(text(root(el).querySelector("[data-take-off-question]"))).toBe(
        es["bill_pay.take_off_question"]
          .replace("{amount}", money("1000.00"))
          .replace("{payer}", "Acme SL")
          .replace(/\s+/g, " "),
      );
      expect([text(button(el, "confirm")), text(button(el, "stop"))]).toEqual(["Aplicar", "Parar"]);
    } finally {
      setLocale("en");
    }
  });

  it("Stop goes back to Pay and sends nothing", async () => {
    const takeOff = vi.fn();
    const el = await mount({ takeOff });
    await userEvent.click(rows(el)[0]!);
    await el.updateComplete;

    await userEvent.click(button(el, "stop")!);
    await el.updateComplete;

    expect(step(el)).toBeNull();
    expect(rows(el)).toHaveLength(2);
    expect(takeOff).not.toHaveBeenCalled();
  });

  it("refused as no longer waiting: the question goes, the red line says so, and Stop is the one choice", async () => {
    const el = await mount({
      takeOff: vi.fn().mockRejectedValue({ code: "advance.not_waiting", status: 409 }),
    });
    await userEvent.click(rows(el)[0]!);
    await el.updateComplete;
    await userEvent.click(button(el, "confirm")!);

    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-take-off-refusal]"))).toBe(
        "This booking's payment is no longer waiting.",
      ),
    );
    const action = button(el, "stop")!;
    const line = root(el)
      .querySelector("[data-take-off-refusal] [role=alert]")!
      .getBoundingClientRect();
    expect(line.top).toBeGreaterThan(
      action.closest("wt-foot-button-bar")!.getBoundingClientRect().top,
    );
    expect(action.getBoundingClientRect().top - line.bottom).toBeCloseTo(12, 0);
    expect(root(el).querySelector("[data-take-off-question]")).toBeNull();
    expect(
      [...root(el).querySelectorAll("[data-take-off-facts] > div")].map((row) => text(row)),
    ).toEqual([`Full invoice F/3 · Acme SL ${money("1000.00")}`]);
    expect(button(el, "confirm")).toBeNull();
    expect(button(el, "stop")).not.toBeNull();
  });

  it("refused as more than the bill: the two amounts as rows and the red line naming both", async () => {
    const el = await mount({
      balance: balanceOf({ total: "800.00", outstanding: "800.00" }),
      takeOff: vi.fn().mockRejectedValue({
        code: "advance.exceeds_bill",
        status: 409,
        advances: "1000.00",
        mealTotal: "800.00",
      }),
    });
    await userEvent.click(rows(el)[0]!);
    await el.updateComplete;
    await userEvent.click(button(el, "confirm")!);

    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-take-off-refusal]"))).toBe(
        `The booking's payment (${money("1000.00")}) is more than this bill (${money("800.00")}).`,
      ),
    );
    expect(root(el).querySelector("[data-take-off-question]")).toBeNull();
    expect(
      [...root(el).querySelectorAll("[data-take-off-facts] > div")].map((row) => text(row)),
    ).toEqual([`Full invoice F/3 · Acme SL ${money("1000.00")}`, `This bill ${money("800.00")}`]);
    expect(button(el, "confirm")).toBeNull();
  });

  it("an unexplained failure keeps the question and Take off, under the generic line", async () => {
    const el = await mount({ takeOff: vi.fn().mockRejectedValue(new Error("boom")) });
    await userEvent.click(rows(el)[0]!);
    await el.updateComplete;
    await userEvent.click(button(el, "confirm")!);

    await vi.waitFor(() =>
      expect(text(root(el).querySelector("[data-take-off-refusal]"))).toBe(
        "Request unsuccessful, please try again.",
      ),
    );
    expect(root(el).querySelector("[data-take-off-question]")).not.toBeNull();
    expect(button(el, "confirm")).not.toBeNull();
  });

  it("presses once: Take off is busy while it is sent", async () => {
    let answer!: () => void;
    const takeOff = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const el = await mount({ takeOff });
    await userEvent.click(rows(el)[0]!);
    await el.updateComplete;
    button(el, "confirm")!.click();
    button(el, "confirm")!.click();
    await el.updateComplete;
    expect(takeOff).toHaveBeenCalledTimes(1);
    expect((button(el, "confirm") as HTMLElement & { loading: boolean }).loading).toBe(true);
    answer();
    await vi.waitFor(() => expect(step(el)).toBeNull());
  });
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
    expect(text(row.querySelector(".payment-head"))).toBe("Payment 1: Booking payment · Received");
    expect(text(row.querySelector("[data-payment-ticket]"))).toBe(
      `Full invoice F/3, ${formatAbsoluteDate("2026-12-07", "en")}: ${money("1000.00")} · VAT 10%: base ${money("909.09")}, VAT ${money("90.91")}`,
    );
  });

  it("a booking payment shows no Refund", async () => {
    const el = await mount({ balance: after, quiet: false });
    expect(root(el).querySelector("[data-payment]")).not.toBeNull();
    expect(root(el).querySelector("[data-payment-refund]")).toBeNull();
  });

  it("names the method in Spanish", async () => {
    setLocale("es");
    try {
      const el = await mount({ balance: after });
      expect(text(root(el).querySelector("[data-payment] .payment-head"))).toBe(
        `${es["bill_pay.payment"].replace("{n}", "1").replace("{method}", es["bill_pay.method_booking"])} · ${es["bill_pay.state_received"]}`,
      );
    } finally {
      setLocale("en");
    }
  });
});

it("shows the step at phone width with Take off and Stop in view", async () => {
  await page.viewport(390, 844);
  const el = await mount({ takeOff: vi.fn() });
  await userEvent.click(rows(el)[0]!);
  await el.updateComplete;
  const stop = button(el, "stop")!.getBoundingClientRect();
  expect(stop.bottom).toBeLessThanOrEqual(844);
  expect(stop.width).toBeGreaterThan(300);
});
