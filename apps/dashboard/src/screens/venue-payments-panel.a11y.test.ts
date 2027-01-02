import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtButton } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { VenuePaymentsPanel } from "./venue-payments-panel.js";
import "./venue-payments-panel.js";

const cases = ["light", "dark"].flatMap((theme) =>
  ["en-GB", "es-ES"].map((locale) => ({ theme: theme as "light" | "dark", locale })),
);
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

it.each(cases)("Payments box: $locale / $theme", async ({ theme, locale }) => {
  setLocale(locale);
  for (const state of ["view", "changed", "saving", "save-refused", "read-error"] as const) {
    const api = {
      tipSharing: async () => null,
      getPaymentSettings: async () => {
        if (state === "read-error") throw { code: "server.unavailable" };
        return {
          tipsEnabled: false,
          showTipsImmediately: false,
          tipRates: ["5", "10", "15"],
          revision: 1,
        };
      },
      savePaymentSettings: async () => {
        if (state === "save-refused") throw { code: "server.unavailable" };
        return new Promise(() => {});
      },
    } as unknown as DashboardApi;
    const { el, host } = await mountWidget<VenuePaymentsPanel>(
      "dashboard-venue-payments-panel",
      { api, canConfigure: true },
      theme,
    );
    const root = el.shadowRoot!;
    if (state === "read-error") {
      await expect
        .poll(() => root.querySelector("[data-test=read-error] [data-first-read-retry]"))
        .toBeTruthy();
    } else {
      const tips = page.getByRole("switch", { name: t("venue_settings.tips_label") });
      await expect.element(tips).not.toBeChecked();
      if (state !== "view") {
        await tips.click();
        const save = root.querySelector<WtButton>("wt-form-actions wt-button")!;
        await expect.poll(() => save.disabled).toBe(false);
        if (state === "saving") {
          save.focus();
          await userEvent.keyboard("{Enter}");
          await expect.poll(() => save.loading).toBe(true);
          await save.updateComplete;
          expect(root.activeElement).toBe(save);
        } else if (state === "save-refused") save.click();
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
});

it.each(["light", "dark"] as const)("department tip choices in %s", async (theme) => {
  const { host } = await mountWidget<VenuePaymentsPanel>(
    "dashboard-venue-payments-panel",
    {
      canConfigure: true,
      api: {
        getPaymentSettings: async () => ({
          tipsEnabled: false,
          showTipsImmediately: false,
          tipRates: [],
          revision: 1,
        }),
        saveTipSharing: () => new Promise(() => {}),
        tipSharing: async () => ({
          today: "2026-12-26",
          people: [{ id: "p", displayName: "Ana" }],
          departments: ["Bar", "Deli"].map((name) => ({ id: name, name, choice: null })),
        }),
      } as unknown as DashboardApi,
    },
    theme,
  );
  await page.getByRole("button", { name: /Deli/ }).click();
  await page.getByRole("radio", { name: "Shared" }).click();
  await expect.element(page.getByRole("combobox")).toBeVisible();
  const save = page.getByRole("button", { name: "Save" }).last();
  await save.click();
  await expect.element(page.getByRole("combobox")).toHaveAttribute("aria-invalid", "true");
  await expect.element(save).toBeDisabled();
  await expectNoA11yViolations(host);
  await page.getByRole("combobox").click();
  await page.getByRole("option", { name: "Ana" }).click();
  await expect.element(save).toBeEnabled();
  const button = save.element() as HTMLButtonElement;
  button.focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(save).toHaveAttribute("aria-busy", "true");
  expect(button.matches(":focus")).toBe(true);
});
