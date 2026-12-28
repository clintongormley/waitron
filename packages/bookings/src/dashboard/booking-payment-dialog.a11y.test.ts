import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseOption, cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import type { Booking, BookingApi } from "./client.js";
import type { BookingPaymentDialog } from "./booking-payment-dialog.js";
import type { BookingsScreen } from "./bookings-screen.js";
import { paymentWays } from "./test-helpers.js";
import "./booking-payment-dialog.js";
import "./bookings-screen.js";

const ACME: Booking = {
  id: "bk-acme",
  bookingDate: "2026-12-14",
  bookingTime: "21:00:00",
  partySize: 40,
  contactName: "Acme SL",
  contactPhone: null,
  notes: null,
  tableId: "t-7",
  tableName: "Table 7",
  tabId: null,
  status: "booked",
  payments: [
    {
      saleId: "sale-f3",
      documentSaleId: "sale-f3",
      invoiceNumber: "F/3",
      issuedOn: "2026-12-07",
      total: "1000.00",
      kind: "full",
      waiting: true,
      left: "1000.00",
      purpose: "deposit" as const,
      outcome: null,
      correctiveGoes: "none" as const,
      place: "outside_waitron" as const,
      usedOn: null,
    },
  ],
};

let locale: string;
beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  cleanup();
  setLocale(locale);
});

describe.each(["light", "dark"] as const)("Record a payment accessibility (%s)", (theme) => {
  it("keeps the receipt form, the company fields and a refusal accessible", async () => {
    const el = (await mountThemed(
      "<dashboard-booking-payment-dialog></dashboard-booking-payment-dialog>",
      theme,
    )) as BookingPaymentDialog;
    el.api = {
      readPaymentDelivery: async () =>
        paymentWays({
          receipt: { ...paymentWays().receipt, startsOn: null },
          invoice: { ...paymentWays().invoice, startsOn: null },
        }),
    } as unknown as BookingApi;
    el.booking = ACME;
    el.open = true;
    await el.updateComplete;
    await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
    await expect
      .poll(() => el.shadowRoot!.querySelector("wt-invoice-recipient-fields"))
      .not.toBeNull();
    await expectNoA11yViolations(host);

    const amount = el
      .shadowRoot!.querySelector("wt-price-input")!
      .shadowRoot!.querySelector("input")!;
    amount.value = "1000.00";
    amount.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=record-payment]")!.click();
    await el.updateComplete;
    const purpose = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(
      "wt-segmented-control[name=purpose]",
    )!;
    await purpose.updateComplete;
    expect([purpose.invalid, purpose.error]).toEqual([true, ""]);
    await expectNoA11yViolations(host);

    await chooseOption(purpose, "deposit");
    expect(el.shadowRoot!.querySelector("wt-combobox[name=printer]")!).toHaveProperty(
      "error",
      EMPTY_REQUIRED,
    );
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=swap-invoice-kind]")!.click();
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=record-payment]")!.click();
    await el.updateComplete;
    el.refusal = { code: "server.internal" };
    await el.updateComplete;
    await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-input[name=taxId]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("keeps the receipt accessible with neither way, and while its printers cannot be read", async () => {
    const el = (await mountThemed(
      "<dashboard-booking-payment-dialog></dashboard-booking-payment-dialog>",
      theme,
    )) as BookingPaymentDialog;
    const none = { printers: [], startsOn: null };
    const readPaymentDelivery = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue({ drawers: [], receipt: none, invoice: none, emailAvailable: false });
    el.api = { readPaymentDelivery } as unknown as BookingApi;
    el.booking = ACME;
    el.open = true;
    const retry = () => el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
    await expect.poll(retry).not.toBeNull();
    await expectNoA11yViolations(host);
    retry()!.click();
    await expect.poll(() => el.shadowRoot!.querySelector("[data-test=no-way]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("keeps a booking's payment lines, what became of each, and its Email button accessible", async () => {
    const kept = {
      ...ACME.payments[0]!,
      saleId: "sale-s2",
      documentSaleId: "sale-s2",
      invoiceNumber: "S/2",
      kind: "ticket" as const,
      purpose: "advance" as const,
      waiting: false,
      left: null,
      correctiveGoes: null,
      outcome: { kind: "kept" as const, on: "2026-12-14" },
    };
    const api = {
      listTables: vi.fn().mockResolvedValue([]),
      listBookings: vi.fn().mockResolvedValue([{ ...ACME, payments: [...ACME.payments, kept] }]),
    } as unknown as BookingApi;
    const box = await mountThemed('<div style="inline-size: 1280px"></div>', theme);
    const el = document.createElement("dashboard-bookings-screen") as BookingsScreen;
    el.api = api;
    box.append(el);
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=payment-state]"))
      .not.toBeNull();
    await expectNoA11yViolations(host);
  });
});
