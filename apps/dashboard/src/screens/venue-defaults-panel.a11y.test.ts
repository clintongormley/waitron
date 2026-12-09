import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { WtCombobox } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { VenueDefaults } from "../api/venue-api.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import type { VenueDefaultsPanel } from "./venue-defaults-panel.js";
import "./venue-defaults-panel.js";

const MADRID: VenueDefaults = {
  defaultTakeawayVatRate: "10.00",
  takeawayVat: true,
  vatRates: ["0.00", "4.00", "10.00", "21.00"],
};
const cases = ["light", "dark"].flatMap((theme) =>
  ["en-GB", "es-ES"].map((locale) => ({ theme: theme as "light" | "dark", locale })),
);
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

it.each(cases)("Defaults card: $locale / $theme", async ({ theme, locale }) => {
  setLocale(locale);
  for (const state of ["view", "edit", "changed", "saving", "field-error"] as const) {
    const api = {
      getVenueDefaults: async () => MADRID,
      putVenueDefaults: async () => {
        if (state === "saving") return new Promise(() => {});
        throw { code: "product.invalid", params: { field: "defaultTakeawayVatRate" } };
      },
    } as unknown as DashboardApi;
    const { el, host } = await mountWidget<VenueDefaultsPanel>(
      "dashboard-venue-defaults-panel",
      { api },
      theme,
    );
    const root = el.shadowRoot!;
    await expect.poll(() => root.querySelector("[data-test=edit]")).toBeTruthy();
    if (state !== "view") {
      root.querySelector<HTMLElement>("[data-test=edit]")!.click();
      await expect
        .poll(() => root.querySelector("wt-combobox[name=defaultTakeawayVatRate]"))
        .toBeTruthy();
    }
    const rate = root.querySelector<WtCombobox>("wt-combobox[name=defaultTakeawayVatRate]");
    if (state === "changed" || state === "saving") {
      root.querySelector("wt-combobox[name=defaultTakeawayVatRate]")!.dispatchEvent(
        new CustomEvent("wt-change", {
          detail: { value: "0.00" },
          bubbles: true,
          composed: true,
        }),
      );
      await el.updateComplete;
      const save = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
      expect(save.disabled).toBe(false);
      if (state === "saving") {
        save.click();
        await expect.poll(() => save.loading).toBe(true);
      }
    }
    if (state === "field-error") {
      rate!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "4.00" }, bubbles: true, composed: true }),
      );
      await el.updateComplete;
      root.querySelector<HTMLElement>("[data-test=save]")!.click();
      await expect.poll(() => rate!.error).not.toBe("");
    }
    await expectNoA11yViolations(host);
    await page.screenshot({
      element: host,
      path: `__screenshots__/look/a755-defaults-${locale}-${theme}-${state}.png`,
    });
    host.remove();
  }
});

it.each(cases)(
  "Defaults card read failure at phone width: $locale / $theme",
  async ({ theme, locale }) => {
    setLocale(locale);
    await page.viewport(390, 900);
    try {
      const api = {
        getVenueDefaults: async () => {
          throw { code: "management.failed" };
        },
      } as unknown as DashboardApi;
      const { el, host } = await mountWidget<VenueDefaultsPanel>(
        "dashboard-venue-defaults-panel",
        { api },
        theme,
      );
      await expect
        .poll(() => el.shadowRoot!.querySelector("[data-first-read-failed]"))
        .toBeTruthy();
      await expectNoA11yViolations(host);
      expect(el.scrollWidth).toBeLessThanOrEqual(390);
    } finally {
      await page.viewport(1280, 900);
    }
  },
);
