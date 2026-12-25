import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup } from "@waitron/ui/src/test-helpers.js";
import { PAST } from "../testing/customer-bookings.js";
import "./booking-facts.js";

const LONG_NAME = "Bo Li ".repeat(30).trim();

afterEach(cleanup);

describe.each(["light", "dark"] as const)("a past booking's facts (%s)", (theme) => {
  it.each([
    [390, 351],
    [1280, 576],
  ])("is as wide as Order details at %i px, and accessible", async (width, expected) => {
    await page.viewport(width, 900);
    const host = await mountThemed("<div></div>", theme);
    const el = document.createElement("dashboard-booking-facts");
    el.booking = { ...PAST, contactName: LONG_NAME };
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
