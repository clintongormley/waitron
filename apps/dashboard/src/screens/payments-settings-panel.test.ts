import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import type { PaymentSettingsView } from "../api/payments-api.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { PaymentsSettingsPanel } from "./payments-settings-panel.js";
import "./payments-screen.js";

const initial: PaymentSettingsView = {
  tipsEnabled: true,
  testProviders: false,
  testProvidersAvailable: true,
  revision: 3,
};

async function mount(
  savePaymentSettings = vi.fn(async (draft) => ({
    ...draft,
    testProvidersAvailable: true,
    revision: 4,
  })),
  getPaymentSettings = async () => initial,
) {
  setLocale("en");
  const { el } = await mountWidget<PaymentsSettingsPanel>("dashboard-payments-settings", {
    api: {
      getPaymentSettings,
      savePaymentSettings,
    } as unknown as DashboardApi,
  });
  await expect
    .element(page.getByRole("switch", { name: "Use card providers' test accounts" }))
    .toBeVisible();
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

it("keeps only the test-accounts switch, quiet until it changes, and sends tips as read", async () => {
  const { el, savePaymentSettings } = await mount();
  await expect.element(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  expect(el.shadowRoot!.querySelectorAll("wt-switch")).toHaveLength(1);
  await expect
    .element(page.getByRole("switch", { name: "Offer tips at the till" }))
    .not.toBeInTheDocument();
  const providers = page.getByText("Use card providers' test accounts", { exact: true });
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect.element(save).toBeDisabled();
  await providers.click();
  await expect.element(save).toBeEnabled();
  await providers.click();
  await expect.element(save).toBeDisabled();
  await providers.click();
  await save.click();
  expect(savePaymentSettings).toHaveBeenCalledExactlyOnceWith({
    tipsEnabled: true,
    testProviders: true,
    revision: 3,
  });
  await expect.element(save).toBeDisabled();
});

it("draws the test-accounts hint under the switch's label, smaller and muted", async () => {
  const { el } = await mount();
  expectHintUnderLabel(
    el.shadowRoot!,
    "On this Prepare box, take card payments through your provider's test account instead of the card simulator.",
  );
});

it("draws nothing and reports no simulator on a box that is not a Prepare box", async () => {
  setLocale("en");
  const simulator = vi.fn();
  const getPaymentSettings = vi.fn(async () => ({ ...initial, testProvidersAvailable: false }));
  const { el } = await mountWidget<PaymentsSettingsPanel>("dashboard-payments-settings", {
    api: { getPaymentSettings } as unknown as DashboardApi,
  });
  el.addEventListener("payment-simulator-changed", simulator);
  await vi.waitFor(() => expect(getPaymentSettings).toHaveBeenCalled());
  await el.updateComplete;
  expect(el.hidden).toBe(true);
  expect(el.getBoundingClientRect().height).toBe(0);
  expect(el.shadowRoot!.querySelector("h2, wt-switch, wt-button, [role=status]")).toBeNull();
  expect(simulator).not.toHaveBeenCalled();
});

it("shows a failed first read under its heading with Try again, and Try again recovers", async () => {
  setLocale("en");
  const getPaymentSettings = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.unavailable" })
    .mockResolvedValue(initial);
  const { el } = await mountWidget<PaymentsSettingsPanel>("dashboard-payments-settings", {
    api: { getPaymentSettings } as unknown as DashboardApi,
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("[data-test=read-error]")).toBeTruthy();
  expect(el.hidden).toBe(false);
  expect(root.querySelector("[data-test=read-error]")!.getAttribute("role")).toBe("alert");
  await expect.element(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  expect(root.querySelector("wt-switch, wt-form-actions")).toBeNull();
  const retry = root.querySelector<HTMLElement>("[data-test=retry]")!;
  expect(retry.textContent!.trim()).toBe("Try again");
  retry.click();
  await expect
    .element(page.getByRole("switch", { name: "Use card providers' test accounts" }))
    .toBeVisible();
  expect(getPaymentSettings).toHaveBeenCalledTimes(2);
  expect(root.querySelector("[data-test=read-error]")).toBeNull();
  expect(root.querySelector("[data-test=retry]")).toBeNull();
});

it.each([
  [false, true],
  [true, false],
])(
  "reports whether card payments are simulated on a Prepare box (test accounts %s)",
  async (testProviders, simulated) => {
    setLocale("en");
    const events: boolean[] = [];
    const el = document.createElement("dashboard-payments-settings");
    el.api = {
      getPaymentSettings: async () => ({ ...initial, testProviders }),
    } as unknown as DashboardApi;
    el.addEventListener("payment-simulator-changed", (event) =>
      events.push((event as CustomEvent<boolean>).detail),
    );
    document.body.append(el);
    try {
      await vi.waitFor(() => expect(events).toEqual([simulated]));
      expect(el.hidden).toBe(false);
    } finally {
      el.remove();
    }
  },
);

it("keeps the person's test-accounts change and refreshes tips after a newer save", async () => {
  const getPaymentSettings = vi
    .fn()
    .mockResolvedValueOnce(initial)
    .mockResolvedValue({ ...initial, tipsEnabled: false, revision: 4 });
  const savePaymentSettings = vi
    .fn()
    .mockRejectedValueOnce({ code: "settings.out_of_date", params: { revision: 4 } })
    .mockImplementation(async (draft) => ({
      ...draft,
      testProvidersAvailable: true,
      revision: 5,
    }));
  await mount(savePaymentSettings, getPaymentSettings);
  const providers = page.getByRole("switch", { name: "Use card providers' test accounts" });
  await page.getByText("Use card providers' test accounts", { exact: true }).click();
  const save = page.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await vi.waitFor(() => expect(getPaymentSettings).toHaveBeenCalledTimes(2), { timeout: 1000 });
  await expect.element(providers).toBeChecked();
  await expect
    .element(page.getByText("Payment settings changed while you were editing.", { exact: true }))
    .toBeVisible();
  await expect.element(save).toBeEnabled();
  expect(savePaymentSettings).toHaveBeenCalledTimes(1);
  await save.click();
  expect(savePaymentSettings.mock.calls).toEqual([
    [{ tipsEnabled: true, testProviders: true, revision: 3 }],
    [{ tipsEnabled: false, testProviders: true, revision: 4 }],
  ]);
  await expect.element(save).toBeDisabled();
});

it("explains a Prepare-only refusal beside Save and keeps the draft", async () => {
  const savePaymentSettings = vi
    .fn()
    .mockRejectedValue({ code: "payment.test_providers_prepare_only" });
  await mount(savePaymentSettings);
  const providers = page.getByRole("switch", { name: "Use card providers' test accounts" });
  await providers.click();
  const save = page.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect
    .element(
      page.getByText(
        "You can use test accounts on a Prepare box only. Your changes were not saved.",
      ),
    )
    .toBeVisible();
  await expect.element(providers).toBeChecked();
  await expect.element(save).toBeEnabled();
});
