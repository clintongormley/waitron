import { afterEach, expect, it, vi } from "vitest";
import { HoursApi } from "../api/hours.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { change, click } from "../../test/manager-hours-fixtures.js";
import { codeMessage } from "../i18n/codes.js";
import "./venue-staff-hours-panel.js";
import type { VenueStaffHoursPanel } from "./venue-staff-hours-panel.js";

afterEach(cleanupWidgets);

it.each(["light", "dark"] as const)(
  "%s retries a failed read and keeps the number and holiday warning on a refused save",
  async (theme) => {
    const request = vi
      .fn(async () => ({ graceDays: 3, holidayCoverageComplete: false }) as never)
      .mockRejectedValueOnce({ code: "connection.failed" });
    const { el, host } = await mountWidget<VenueStaffHoursPanel>(
      "dashboard-venue-staff-hours-panel",
      { api: new HoursApi(request) },
      theme,
    );
    const root = el.shadowRoot!;
    await expect.poll(() => root.querySelector("[data-first-read-failed]")).toBeTruthy();
    await expectNoA11yViolations(host);
    await click(root, "[data-first-read-failed] wt-button");
    await expect.poll(() => root.querySelector("dd")).toBeTruthy();
    await expectNoA11yViolations(host);
    await click(root, "[data-test=edit]");
    await expectNoA11yViolations(host);
    await change(root, "closeGraceDays", "4");
    request.mockRejectedValueOnce({ code: "connection.failed" });
    await click(root, "[data-save-close-grace]");
    await expect
      .poll(() => root.querySelector("wt-form-actions")?.error)
      .toBe(codeMessage("connection.failed"));
    expect(root.querySelector("wt-number-stepper")?.value).toBe("4");
    expect(root.querySelector(".settings-note + wt-form-actions")).toBeTruthy();
    await expectNoA11yViolations(host);
  },
);
