import { render } from "lit";
import { expect, it, onTestFinished, vi } from "vitest";
import { currentLocale, setLocale, type DashboardModuleContext } from "@waitron/dashboard-kit";
import { BO, PAST } from "../testing/customer-bookings.js";
import { BOOKINGS_DASHBOARD } from "./index.js";

it("gives a customer's page what became of each booking and its payments, and reads one again quietly", async () => {
  const locale = currentLocale();
  onTestFinished(() => setLocale(locale));
  setLocale("en");
  const request = vi.fn(async () => PAST);
  const view = BOOKINGS_DASHBOARD.customerBookings!.create(
    {
      request,
      invoicePreviewHref: (day: string, id: string) => `/invoices/${day}/${id}`,
    } as unknown as DashboardModuleContext,
    {
      element: document.createElement("dashboard-booking-facts"),
      bookings: () => [BO, PAST],
      changed: async () => undefined,
      open: () => undefined,
      closed: () => undefined,
      focusLost: () => undefined,
    },
  );
  expect([view.status(BO), view.status(PAST)]).toEqual(["Booked", "Cancelled"]);
  expect(view.payments(BO)).toEqual([]);
  const lines = document.createElement("div");
  render(view.payments(PAST), lines);
  expect(lines.textContent).toContain("S/2");
  expect(lines.querySelector("a")!.getAttribute("href")).toBe("/invoices/2026-11-05/s-2");
  expect(view.loadFailure()).toBe("Bookings could not be loaded.");
  expect(await view.refreshBooking("bk-past")).toEqual(PAST);
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/management-api/bookings/bk-past",
    "GET",
    undefined,
    expect.objectContaining({ passive: true }),
  );
});
