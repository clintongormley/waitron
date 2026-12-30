import { afterEach, expect, it, vi } from "vitest";
import { LiveData } from "@waitron/dashboard-kit";
import { HoursApi } from "../api/hours.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { click } from "../../test/manager-hours-fixtures.js";
import "./venue-staff-hours-panel.js";
import type { VenueStaffHoursPanel } from "./venue-staff-hours-panel.js";

afterEach(cleanupWidgets);

it("refreshes an untouched editor and closes it when leaving the Venue tab", async () => {
  let graceDays = 3;
  const api = new HoursApi(
    async () => ({ graceDays, holidayCoverageComplete: true }) as never,
    new LiveData(),
  );
  const { el } = await mountWidget<VenueStaffHoursPanel>("dashboard-venue-staff-hours-panel", {
    api,
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("dd")).toBeTruthy();
  await click(root, "[data-test=edit]");
  graceDays = 1;
  api.invalidate();
  await expect.poll(() => root.querySelector("wt-number-stepper")?.value).toBe("1");
  el.dispatchEvent(new Event("venue-settings-hidden"));
  await el.updateComplete;
  expect(root.querySelector("wt-number-stepper")).toBeNull();
  expect(root.querySelector("dd")?.textContent?.trim()).toMatch(/^1 /);
});

it("keeps a weekly card hidden while Venue shows a shared connection error", async () => {
  const onConnectionFailure = vi.fn();
  const request = vi.fn(async () => null as never);
  const api = new HoursApi(request, new LiveData());
  const { el } = await mountWidget<VenueStaffHoursPanel>("dashboard-venue-staff-hours-panel", {
    api,
    onConnectionFailure,
  });
  await expect.poll(() => el.hidden).toBe(true);
  request.mockRejectedValueOnce({ code: "connection.failed" });
  api.invalidate();
  await expect.poll(() => onConnectionFailure).toHaveBeenCalledWith(true, expect.any(Function));
  await el.updateComplete;
  expect(el.hidden).toBe(true);
});
