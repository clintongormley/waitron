import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { WtButton } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { PaymentsSettingsPanel } from "./payments-settings-panel.js";
import "./payments-screen.js";

const cases = ["light", "dark"].flatMap((theme) =>
  ["en-GB", "es-ES"].map((locale) => ({ theme: theme as "light" | "dark", locale })),
);
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

it.each(cases)(
  "Card readers settings on a Prepare box: $locale / $theme",
  async ({ theme, locale }) => {
    setLocale(locale);
    for (const state of ["off", "on", "changed", "saving", "save-refused", "read-error"] as const) {
      const api = {
        getPaymentSettings: async () => {
          if (state === "read-error") throw { code: "server.unavailable" };
          return {
            tipsEnabled: true,
            testProviders: state === "on",
            testProvidersAvailable: true,
            revision: 1,
          };
        },
        savePaymentSettings: async () => {
          if (state === "save-refused") throw { code: "payment.test_providers_prepare_only" };
          return new Promise(() => {});
        },
      } as unknown as DashboardApi;
      const { el, host } = await mountWidget<PaymentsSettingsPanel>(
        "dashboard-payments-settings",
        { api },
        theme,
      );
      const root = el.shadowRoot!;
      if (state === "read-error") {
        await expect
          .poll(() => root.querySelector("[data-test=read-error] [data-first-read-retry]"))
          .toBeTruthy();
      } else {
        const providers = page.getByRole("switch", { name: t("payments.test_providers_label") });
        await (state === "on"
          ? expect.element(providers).toBeChecked()
          : expect.element(providers).not.toBeChecked());
        if (state !== "off" && state !== "on") {
          await providers.click();
          const save = root.querySelector<WtButton>("wt-form-actions wt-button")!;
          await expect.poll(() => save.disabled).toBe(false);
          if (state !== "changed") save.click();
          if (state === "saving") await expect.poll(() => save.loading).toBe(true);
          if (state === "save-refused")
            await expect
              .poll(
                () => root.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error,
              )
              .not.toBe("");
        }
      }
      await expectNoA11yViolations(host);
      host.remove();
    }
  },
);
