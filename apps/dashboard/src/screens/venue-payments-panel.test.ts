import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import type { PaymentSettingsView } from "../api/payments-api.js";
import { setLocale, t } from "../i18n/t.js";
import { en as english } from "../i18n/strings.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { VenuePaymentsPanel } from "./venue-payments-panel.js";
import "./venue-payments-panel.js";

const initial: PaymentSettingsView = {
  tipsEnabled: false,
  testProviders: true,
  testProvidersAvailable: false,
  revision: 3,
};

async function mount(
  testProvidersAvailable = false,
  savePaymentSettings = vi.fn(async (draft) => ({ ...draft, testProvidersAvailable, revision: 4 })),
  getPaymentSettings = async () => ({ ...initial, testProvidersAvailable }),
) {
  setLocale("en");
  const { el } = await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    api: { getPaymentSettings, savePaymentSettings } as unknown as DashboardApi,
  });
  await expect.element(page.getByRole("switch", { name: "Offer tips at the till" })).toBeVisible();
  return { el, savePaymentSettings };
}

/** The drawn hint starts where the switch's label starts, just under it, smaller and muted. */
function expectHintUnderLabel(root: ShadowRoot, text: string) {
  const control = root.querySelector("wt-switch")!;
  const label = control.shadowRoot!.querySelector("label")!;
  const hint = root.querySelector<HTMLElement>(".switch-hint")!;
  expect(hint.getAttribute("aria-hidden")).toBe("true");
  expect(hint.textContent!.trim()).toBe(text);
  const words = document.createRange();
  words.selectNodeContents(hint);
  const [labelBox, hintBox] = [label.getBoundingClientRect(), words.getBoundingClientRect()];
  expect(Math.abs(hintBox.left - labelBox.left)).toBeLessThan(1);
  expect(hintBox.top - labelBox.bottom).toBeGreaterThanOrEqual(0);
  expect(hintBox.top - labelBox.bottom).toBeLessThan(8);
  const [labelStyle, hintStyle] = [getComputedStyle(label), getComputedStyle(hint)];
  expect(parseFloat(hintStyle.fontSize)).toBeLessThan(parseFloat(labelStyle.fontSize));
  expect(hintStyle.color).not.toBe(labelStyle.color);
}

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

it("draws the Payments box with the tips switch alone and keeps Save quiet until it changes", async () => {
  const { el, savePaymentSettings } = await mount();
  await expect.element(page.getByRole("heading", { name: "Payments" })).toBeVisible();
  await expect
    .element(page.getByText("Staff can add a tip when taking a payment at the till.").first())
    .toBeVisible();
  expect(el.shadowRoot!.querySelectorAll("wt-switch")).toHaveLength(1);
  expect(el.shadowRoot!.querySelector("[data-test=edit]")).toBeNull();
  const tips = page.getByText("Offer tips at the till", { exact: true });
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect.element(save).toBeDisabled();
  await tips.click();
  await expect.element(save).toBeEnabled();
  await tips.click();
  await expect.element(save).toBeDisabled();
  await tips.click();
  await save.click();
  // Test accounts were read on, but a box that is not a Prepare box never sends them on.
  expect(savePaymentSettings).toHaveBeenCalledExactlyOnceWith({
    tipsEnabled: true,
    testProviders: false,
    revision: 3,
  });
  await expect.element(save).toBeDisabled();
});

it("draws the tips hint under the switch's label, smaller and muted", async () => {
  const { el } = await mount();
  expectHintUnderLabel(el.shadowRoot!, "Staff can add a tip when taking a payment at the till.");
});

it("sends test accounts exactly as read on a Prepare box", async () => {
  const { savePaymentSettings } = await mount(true);
  await page.getByText("Offer tips at the till", { exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(savePaymentSettings).toHaveBeenCalledExactlyOnceWith({
    tipsEnabled: true,
    testProviders: true,
    revision: 3,
  });
});

it("keeps the person's tips change and refreshes test accounts after a newer save", async () => {
  const prepare = { ...initial, testProvidersAvailable: true };
  const getPaymentSettings = vi
    .fn()
    .mockResolvedValueOnce(prepare)
    .mockResolvedValue({ ...prepare, tipsEnabled: false, testProviders: false, revision: 4 });
  const savePaymentSettings = vi
    .fn()
    .mockRejectedValueOnce({ code: "settings.out_of_date", params: { revision: 4 } })
    .mockImplementation(async (draft) => ({
      ...draft,
      testProvidersAvailable: true,
      revision: 5,
    }));
  await mount(true, savePaymentSettings, getPaymentSettings);
  const tips = page.getByRole("switch", { name: "Offer tips at the till" });
  await page.getByText("Offer tips at the till", { exact: true }).click();
  const save = page.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await vi.waitFor(() => expect(getPaymentSettings).toHaveBeenCalledTimes(2), { timeout: 1000 });
  await expect.element(tips).toBeChecked();
  await expect
    .element(page.getByText("Payment settings changed while you were editing.", { exact: true }))
    .toBeVisible();
  await expect.element(save).toBeEnabled();
  expect(savePaymentSettings).toHaveBeenCalledTimes(1);
  await save.click();
  expect(savePaymentSettings.mock.calls).toEqual([
    [{ tipsEnabled: true, testProviders: true, revision: 3 }],
    [{ tipsEnabled: true, testProviders: false, revision: 4 }],
  ]);
  await expect.element(save).toBeDisabled();
});

it("says what failed beside Save and keeps the draft", async () => {
  const savePaymentSettings = vi
    .fn()
    .mockRejectedValue({ code: "payment.test_providers_prepare_only" });
  await mount(true, savePaymentSettings);
  const tips = page.getByRole("switch", { name: "Offer tips at the till" });
  await tips.click();
  const save = page.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect
    .element(
      page.getByText(
        "You can use test accounts on a Prepare box only. Your changes were not saved.",
      ),
    )
    .toBeVisible();
  await expect.element(tips).toBeChecked();
  await expect.element(save).toBeEnabled();
});

it("shows a read failure with Retry and no switch, and Retry recovers", async () => {
  setLocale("en");
  const getPaymentSettings = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.unavailable" })
    .mockResolvedValue(initial);
  const { el } = await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    api: { getPaymentSettings } as unknown as DashboardApi,
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("[data-test=read-error]")).toBeTruthy();
  expect(root.querySelector("[data-test=read-error]")!.getAttribute("role")).toBe("alert");
  expect(root.querySelector("wt-switch, wt-form-actions")).toBeNull();
  const retry = root.querySelector<HTMLElement>("[data-test=retry]")!;
  expect(retry.textContent!.trim()).toBe("Retry");
  retry.click();
  await expect.element(page.getByRole("switch", { name: "Offer tips at the till" })).toBeVisible();
  expect(getPaymentSettings).toHaveBeenCalledTimes(2);
  expect(root.querySelector("[data-test=read-error]")).toBeNull();
  expect(root.querySelector("[data-test=retry]")).toBeNull();
});

it("says a conflicting save was refused in Catalan for a Catalan session", async () => {
  setLocale("ca-ES");
  const savePaymentSettings = vi
    .fn()
    .mockRejectedValue({ code: "settings.out_of_date", params: { revision: 4 } });
  const { el } = await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    api: {
      getPaymentSettings: async () => initial,
      savePaymentSettings,
    } as unknown as DashboardApi,
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("wt-switch")).toBeTruthy();
  await page.getByRole("switch").click();
  await page.getByRole("button", { name: t("action.save"), exact: true }).click();
  await expect
    .poll(() => root.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error)
    .toBe(t("venue_settings.payments_refreshed"));
  expect(t("venue_settings.payments_refreshed")).not.toBe(
    english["venue_settings.payments_refreshed"],
  );
});

it("uses the Spanish catalogue's words", async () => {
  setLocale("es-ES");
  await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    api: { getPaymentSettings: async () => initial } as unknown as DashboardApi,
  });
  for (const key of ["venue_settings.card.payments", "venue_settings.tips_label"] as const)
    expect(t(key)).not.toBe(english[key]);
  await expect
    .element(page.getByRole("heading", { name: t("venue_settings.card.payments") }))
    .toBeVisible();
  await expect
    .element(page.getByRole("switch", { name: t("venue_settings.tips_label") }))
    .toBeVisible();
  await expect.element(page.getByText(t("venue_settings.tips_hint")).first()).toBeVisible();
});
