import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup } from "@waitron/ui/src/test-helpers.js";
import type { Booking, BookingApi } from "./client.js";
import "./bookings-screen.js";

const booking: Booking = {
  id: "bk-1",
  bookingDate: "2026-12-14",
  bookingTime: "13:30:00",
  partySize: 4,
  contactName: "Morgan",
  contactPhone: null,
  notes: null,
  tableId: null,
  tableLabel: null,
  tableName: null,
  tabId: null,
  status: "booked",
  createdBy: "p1",
  createdAt: "2026-12-13T10:00:00Z",
  payments: [],
};

afterEach(cleanup);

describe.each(["light", "dark"] as const)("Bookings (%s)", (theme) => {
  it.each([390, 1280])("shows the named controls accessibly at %i px", async (width) => {
    await page.viewport(width, 900);
    const host = await mountThemed("<div></div>", theme);
    const el = document.createElement("dashboard-bookings-screen");
    el.api = {
      listTables: async () => [],
      listBookings: async () => [booking],
    } as unknown as BookingApi;
    host.append(el);
    if (width === 390) await page.getByRole("button", { name: "Booking actions: Morgan" }).click();
    await expect
      .element(page.getByRole("button", { name: "Record a payment…", exact: true }))
      .toBeVisible();
    await expectNoA11yViolations(host);
  });

  it.each([
    [390, "Refund €40.00 deposit…"],
    [1280, "Refund…"],
  ])("shows a waiting payment's Refund accessibly at %i px", async (width, refund) => {
    await page.viewport(width, 900);
    const host = await mountThemed("<div></div>", theme);
    const el = document.createElement("dashboard-bookings-screen");
    const payment = {
      saleId: "sale-s4",
      documentSaleId: "sale-s4",
      invoiceNumber: "S/4",
      issuedOn: "2026-12-07",
      total: "40.00",
      kind: "ticket" as const,
      waiting: true,
      left: "40.00",
      purpose: "deposit" as const,
      outcome: null,
      correctiveGoes: "none" as const,
      usedOn: null,
    };
    el.api = {
      listTables: async () => [],
      listBookings: async () => [{ ...booking, payments: [payment] }],
    } as unknown as BookingApi;
    host.append(el);
    if (width === 390) await page.getByRole("button", { name: "Booking actions: Morgan" }).click();
    await expect.element(page.getByRole("button", { name: refund, exact: true })).toBeVisible();
    await expectNoA11yViolations(host);
  });
});
