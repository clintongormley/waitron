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
    if (width === 390) {
      await page.getByRole("button", { name: "Booking actions: Morgan" }).click();
      await expect.element(page.getByRole("button", { name: "Record a payment…" })).toBeVisible();
    } else {
      await expect.element(page.getByRole("button", { name: "Record a payment" })).toBeVisible();
    }
    await expectNoA11yViolations(host);
  });
});
