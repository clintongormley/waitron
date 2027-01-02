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
  payments: [],
};

const LATE_ALLERGIC = { lateAt: "2020-01-01T00:00:00Z", allergens: ["nuts"] };

afterEach(cleanup);

describe.each(["light", "dark"] as const)("Bookings (%s)", (theme) => {
  it("names the timeline booking and its actions", async () => {
    await page.viewport(1280, 900);
    const host = await mountThemed("<div></div>", theme);
    const el = document.createElement("dashboard-bookings-screen");
    const start = "2026-12-14T13:30:00Z";
    const end = "2026-12-14T15:00:00Z";
    el.api = {
      listRequests: async () => [],
      listPauses: async () => [],
      listTables: async () => [],
      listBookings: async () => [booking],
      tablesDay: async () => ({
        timeZone: "UTC",
        rooms: [
          {
            id: "room",
            name: "Bar",
            zones: [],
            periods: [
              {
                name: "Lunch",
                zones: [
                  { id: "z", name: "Garden", tables: [{ ids: ["a"], name: "Window", seats: 2 }] },
                ],
                startsAt: start,
                endsAt: end,
              },
            ],
          },
        ],
        bookings: [
          {
            ...booking,
            departmentId: "room",
            arrivesAt: start,
            untilAt: end,
            diary: { period: "Lunch", department: "Bar", timeZone: "UTC" },
            ...LATE_ALLERGIC,
          },
        ],
      }),
    } as unknown as BookingApi;
    host.append(el);
    await page.getByText("Tables", { exact: true }).click();
    const block = page.getByRole("button", { name: /Morgan.*No table/ });
    await expect.element(block).toBeVisible();
    await expectNoA11yViolations(host);
    await block.click();
    await expect
      .element(page.getByRole("button", { name: "Record a payment…", exact: true }))
      .toBeVisible();
    await expectNoA11yViolations(host);
  });

  it.each([390, 1280])("names the pause menu and its strips at %i px", async (width) => {
    await page.viewport(width, 900);
    const host = await mountThemed("<div></div>", theme);
    const el = document.createElement("dashboard-bookings-screen");
    el.api = {
      listRequests: async () => [],
      listPauses: async () => [
        { departmentId: "d-1", department: "Restaurant", paused: true },
        { departmentId: "d-2", department: "Terrace", paused: false },
      ],
      listTables: async () => [],
      listBookings: async () => [booking],
    } as unknown as BookingApi;
    host.append(el);
    await expect.element(page.getByText(/^Restaurant · Online bookings are paused/)).toBeVisible();
    await expectNoA11yViolations(host);
    await page.getByRole("button", { name: "Online bookings", exact: true }).click();
    await expect
      .element(page.getByRole("button", { name: "Terrace · Pause online bookings for today" }))
      .toBeVisible();
    await expectNoA11yViolations(host);
  });

  it.each([390, 1280])("shows a late guest's allergies accessibly at %i px", async (width) => {
    await page.viewport(width, 900);
    const host = await mountThemed("<div></div>", theme);
    const el = document.createElement("dashboard-bookings-screen");
    el.api = {
      listRequests: async () => [],
      listPauses: async () => [],
      listTables: async () => [],
      listBookings: async () => [{ ...booking, ...LATE_ALLERGIC }],
    } as unknown as BookingApi;
    host.append(el);
    await expect.element(page.getByText("Allergic to: Nuts")).toBeVisible();
    await expect.element(page.getByText("Late", { exact: true })).toBeVisible();
    await expectNoA11yViolations(host);
  });

  it.each([390, 1280])("shows the named controls accessibly at %i px", async (width) => {
    await page.viewport(width, 900);
    const host = await mountThemed("<div></div>", theme);
    const el = document.createElement("dashboard-bookings-screen");
    el.api = {
      listRequests: async () => [],
      listPauses: async () => [],
      listTables: async () => [],
      listBookings: async () => [{ ...booking, emailFailed: true }],
    } as unknown as BookingApi;
    host.append(el);
    await page.getByRole("button", { name: "Booking actions: Morgan" }).click();
    await expect
      .element(page.getByRole("button", { name: "Record a payment…", exact: true }))
      .toBeVisible();
    await expectNoA11yViolations(host);
  });

  it.each([
    [390, "Refund €40.00 advance payment…"],
    [1280, "Refund €40.00 advance payment…"],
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
      outcome: null,
      correctiveGoes: "none" as const,
      place: "outside_waitron" as const,
      usedOn: null,
    };
    el.api = {
      listRequests: async () => [],
      listPauses: async () => [],
      listTables: async () => [],
      listBookings: async () => [{ ...booking, payments: [payment] }],
    } as unknown as BookingApi;
    host.append(el);
    await page.getByRole("button", { name: "Booking actions: Morgan" }).click();
    await expect.element(page.getByRole("button", { name: refund, exact: true })).toBeVisible();
    await expectNoA11yViolations(host);
  });
});
