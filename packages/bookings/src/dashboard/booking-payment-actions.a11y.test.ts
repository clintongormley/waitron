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
  tables: [],
  tabId: null,
  status: "booked",
  payments: [
    {
      saleId: "sale-s4",
      documentSaleId: "sale-s4",
      invoiceNumber: "S/4",
      issuedOn: "2026-12-07",
      total: "40.00",
      kind: "ticket",
      waiting: true,
      left: "40.00",
      outcome: null,
      correctiveGoes: "none" as const,
      place: "outside_waitron" as const,
      usedOn: null,
    },
  ],
};

afterEach(cleanup);

describe.each(["light", "dark"] as const)("Booking payment confirmations (%s)", (theme) => {
  it.each([
    [390, "No-show", "Refund €40.00…"],
    [1280, "No-show", "Refund €40.00…"],
    [390, "Cancel booking", "Refund €40.00…"],
    [1280, "Cancel booking", "Refund €40.00…"],
    [390, "Refund €40.00 advance payment…", "Record €40.00 refunded"],
    [1280, "Refund €40.00 advance payment…", "Record €40.00 refunded"],
  ])("asks accessibly at %i px after %s", async (width, control, choice) => {
    await page.viewport(width, 900);
    const host = await mountThemed("<div></div>", theme);
    const el = document.createElement("dashboard-bookings-screen");
    el.api = {
      readPaymentDelivery: async () => ({ drawers: [] }),
      listRequests: async () => [],
      listPauses: async () => [],
      listTables: async () => [],
      listBookings: async () => [booking],
    } as unknown as BookingApi;
    host.append(el);
    await page.getByRole("button", { name: "Booking actions: Morgan" }).click();
    await page.getByRole("button", { name: control, exact: true }).click();
    await expect.element(page.getByRole("dialog")).toBeVisible();
    await expect.element(page.getByRole("button", { name: choice, exact: true })).toBeVisible();
    await expectNoA11yViolations(host);
  });
});
