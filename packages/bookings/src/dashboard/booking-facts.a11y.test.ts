import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup } from "@waitron/ui/src/test-helpers.js";
import type { Booking } from "./client.js";
import "./booking-facts.js";

const BO: Booking = {
  id: "bk-1",
  bookingDate: "2026-11-20",
  bookingTime: "21:00:00",
  partySize: 3,
  contactName: "Bo Li ".repeat(30).trim(),
  contactPhone: "612 345 678",
  notes: null,
  tableId: null,
  tableName: "Terrace 5",
  tabId: null,
  status: "no_show",
  payments: [
    {
      saleId: "s-2",
      documentSaleId: "s-2",
      invoiceNumber: "S/2",
      issuedOn: "2026-11-05",
      total: "30.00",
      kind: "ticket",
      waiting: false,
      left: null,
      purpose: "deposit",
      outcome: { kind: "kept", on: "2026-11-21" },
      correctiveGoes: null,
      usedOn: null,
    },
  ],
};

afterEach(cleanup);

describe.each(["light", "dark"] as const)("a past booking's facts (%s)", (theme) => {
  it.each([
    [390, 351],
    [1280, 576],
  ])("is as wide as Order details at %i px, and accessible", async (width, expected) => {
    await page.viewport(width, 900);
    const host = await mountThemed("<div></div>", theme);
    const el = document.createElement("dashboard-booking-facts");
    el.booking = BO;
    el.invoicePreviewHref = () => "/invoices/s-2";
    host.append(el);
    const dialog = () =>
      el.shadowRoot!.querySelector("wt-dialog")?.shadowRoot?.querySelector("dialog");
    await expect.poll(() => dialog()?.open).toBe(true);
    expect(dialog()!.offsetWidth).toBe(expected);
    const name = el.shadowRoot!.querySelector("dd")!;
    expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
    await expectNoA11yViolations(host);
  });
});
