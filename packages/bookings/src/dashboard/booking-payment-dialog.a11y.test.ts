import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseOption, cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import type { Booking, BookingApi } from "./client.js";
import type { BookingPaymentDialog } from "./booking-payment-dialog.js";
import type { BookingsScreen } from "./bookings-screen.js";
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
  tableLabel: "7",
  tableName: "Table 7",
  tabId: null,
  status: "booked",
  createdBy: "p1",
  createdAt: "2026-12-01T10:00:00.000Z",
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
    el.booking = ACME;
    el.open = true;
    await el.updateComplete;
    await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
    await expectNoA11yViolations(host);

    await chooseOption(el.shadowRoot!.querySelector("wt-segmented-control")!, "full");
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=record-payment]")!.click();
    await el.updateComplete;
    el.refusal = { code: "server.internal" };
    await el.updateComplete;
    await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-invoice-recipient-fields")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("keeps a booking's payment line and its Email button accessible", async () => {
    const api = {
      listTables: vi.fn().mockResolvedValue([]),
      listBookings: vi.fn().mockResolvedValue([ACME]),
    } as unknown as BookingApi;
    const box = await mountThemed('<div style="inline-size: 1280px"></div>', theme);
    const el = document.createElement("dashboard-bookings-screen") as BookingsScreen;
    el.api = api;
    box.append(el);
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=payment-line]"))
      .not.toBeNull();
    await expectNoA11yViolations(host);
  });
});
