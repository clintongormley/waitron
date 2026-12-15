import { page } from "vitest/browser";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, expect, it, vi } from "vitest";
import { formatAbsoluteTime } from "@waitron/shared";
import { setHelpMode, type WtInput } from "@waitron/ui";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { venueDetailsFixture, venueClockPreviewFixture } from "../testing/venue-details-fixture.js";
import type { DashboardApi } from "../api/client.js";
import { setLocale } from "../i18n/t.js";
import { VenueDetailsPanel } from "./venue-details-panel.js";

afterEach(async () => {
  cleanupWidgets();
  setHelpMode(false);
  setLocale("es-ES");
  await page.viewport(1280, 900);
});
const cases = ["light", "dark"].flatMap((theme) =>
  ["en-GB", "es-ES"].flatMap((locale) =>
    [390, 1280].map((width) => ({ theme: theme as "light" | "dark", locale, width })),
  ),
);

it.each(cases)(
  "renders and scans venue details in $locale, $theme, $width px",
  async ({ theme, locale, width }) => {
    await page.viewport(width, 900);
    expect(window.innerWidth).toBe(width);
    setLocale(locale);
    for (const state of [
      "read-only",
      "locked",
      "legacy-null",
      "invalid",
      "edited-name",
      "stale",
      "loading",
      "read-error",
      "refresh-error",
      "clock-preview",
      "clock-loading",
      "clock-error",
      "clock-unavailable",
    ]) {
      const model = venueDetailsFixture(
        state === "legacy-null"
          ? { addressLine1: null, postalCode: null, city: null, province: null }
          : state.startsWith("clock-")
            ? { dayCutover: "02:30" }
            : {},
      );
      if (state === "locked") {
        model.hasSales = true;
        model.policy.timeZone = { decision: "refuse", reasons: ["sales"] };
        model.policy.dayCutover = { decision: "refuse", reasons: ["sales"] };
      }
      const api = {
        liveData: new LiveData(),
        getVenueDetails: vi.fn().mockResolvedValue(model),
        getVenueClockPreview: vi.fn().mockResolvedValue(venueClockPreviewFixture()),
        patchVenueDetails: vi.fn().mockResolvedValue({
          changed: true,
          model: venueDetailsFixture({ addressLine1: "New street" }),
        }),
      } as unknown as DashboardApi;
      if (state === "loading")
        vi.mocked(api.getVenueDetails).mockImplementation(() => new Promise(() => undefined));
      if (state === "read-error")
        vi.mocked(api.getVenueDetails).mockRejectedValue({ code: "connection.failed" });
      if (state === "refresh-error")
        vi.mocked(api.getVenueDetails)
          .mockResolvedValueOnce(model)
          .mockRejectedValue({ code: "connection.failed" });
      if (state === "stale")
        vi.mocked(api.patchVenueDetails).mockRejectedValue({
          code: "venue.detail_changed",
          params: { field: "addressLine1" },
        });
      if (state === "clock-loading")
        vi.mocked(api.getVenueClockPreview).mockImplementation(() => new Promise(() => undefined));
      if (state === "clock-error")
        vi.mocked(api.getVenueClockPreview).mockRejectedValue({ code: "connection.failed" });
      if (state === "clock-unavailable")
        vi.mocked(api.getVenueClockPreview).mockResolvedValue({
          ...venueClockPreviewFixture(),
          current: null,
        });
      setHelpMode(state === "locked");
      const { el, host } = await mountWidget<VenueDetailsPanel>(
        "dashboard-venue-details-panel",
        { api, readOnly: state === "read-only" },
        theme,
      );
      const flush = async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        await el.updateComplete;
      };
      await flush();
      if (!["read-only", "loading", "read-error"].includes(state)) {
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=edit]")!.click();
        await flush();
        if (state.startsWith("clock-")) {
          el.shadowRoot!.querySelector("[name=timeZone]")!.dispatchEvent(
            new CustomEvent("wt-change", {
              detail: { value: "Atlantic/Canary" },
              bubbles: true,
              composed: true,
            }),
          );
          await flush();
          if (state === "clock-preview")
            expect(
              el.shadowRoot!.querySelector("[data-test=clock-preview]")?.textContent,
            ).toContain(
              formatAbsoluteTime("2027-03-28T01:30:00.000Z", locale, { timeZone: "UTC" }),
            );
        }
        if (["invalid", "edited-name", "stale", "refresh-error"].includes(state)) {
          const name = state === "edited-name" ? "venueName" : "addressLine1";
          const field = el.shadowRoot!.querySelector<WtInput>(`[name=${name}]`)!;
          field.dispatchEvent(
            new CustomEvent("wt-change", {
              detail: { value: state === "invalid" ? " " : "New street" },
              bubbles: true,
              composed: true,
            }),
          );
          await flush();
          if (state !== "edited-name") {
            el.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
            await flush();
          }
        }
      }
      const saveAction =
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]");
      if (state === "locked")
        expect([saveAction?.variant, saveAction?.disabled]).toEqual(["secondary", true]);
      if (state === "stale")
        expect([saveAction?.variant, saveAction?.disabled]).toEqual(["primary", false]);
      await expectNoA11yViolations(host);
      expect(el.scrollWidth).toBeLessThanOrEqual(width);
      await page.screenshot({
        element: host,
        path: `__screenshots__/look/venue-details-panel-${locale}-${theme}-${width}-${state}.png`,
      });
      const preview = el.shadowRoot!.querySelector("[data-test=clock-preview]");
      if (preview) {
        preview.scrollIntoView({ block: "start" });
        await page.screenshot({
          path: `__screenshots__/look/venue-details-panel-${locale}-${theme}-${width}-${state}-preview.png`,
        });
      }
      const actions = el.shadowRoot!.querySelector("wt-form-actions");
      if (actions) {
        actions.scrollIntoView({ block: "end" });
        await page.screenshot({
          path: `__screenshots__/look/venue-details-panel-${locale}-${theme}-${width}-${state}-bottom.png`,
        });
      }
      cleanupWidgets();
    }
  },
  30_000,
);
