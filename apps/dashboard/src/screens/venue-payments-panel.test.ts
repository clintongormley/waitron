import { EMPTY_REQUIRED } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import type { PaymentSettingsView } from "../api/payments-api.js";
import { setLocale, t } from "../i18n/t.js";
import { en as english } from "../i18n/strings.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { VenuePaymentsPanel } from "./venue-payments-panel.js";
import "./venue-payments-panel.js";

const initial: PaymentSettingsView = {
  tipsEnabled: false,
  showTipsImmediately: false,
  tipRates: ["5", "10", "15"],
  revision: 3,
};

async function mount(
  savePaymentSettings = vi.fn(async (draft) => ({ ...initial, ...draft, revision: 4 })),
  getPaymentSettings = async () => initial,
) {
  setLocale("en");
  const { el } = await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    canConfigure: true,
    api: {
      tipSharing: async () => null,
      getPaymentSettings,
      savePaymentSettings,
    } as unknown as DashboardApi,
  });
  await expect
    .element(page.getByRole("switch", { name: "Offer tips before paying" }))
    .toBeVisible();
  return { el, savePaymentSettings };
}

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

it("explains why sharing is unavailable before the first clock-in even with offers off", async () => {
  await mount();
  await expect.element(page.getByText("Nobody has clocked in yet.")).toBeVisible();
  await expect.element(page.getByRole("switch")).not.toBeChecked();
});

it("omits the clock-in notice once someone has clocked in", async () => {
  setLocale("en");
  const { el } = await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    canConfigure: true,
    api: {
      getPaymentSettings: async () => initial,
      tipSharing: async () => ({
        today: "2026-12-26",
        people: [],
        departments: [{ id: "d", name: "Deli", choice: null }],
      }),
    } as unknown as DashboardApi,
  });
  await expect
    .element(page.getByRole("switch", { name: "Offer tips before paying" }))
    .toBeVisible();
  expect(el.shadowRoot!.textContent).not.toContain("Nobody has clocked in yet.");
});

it("saves an equal split with offers off and starts the next edit today", async () => {
  const saved = { method: "equal", from: "2026-12-01", personIds: ["p"] };
  const saveTipSharing = vi
    .fn()
    .mockResolvedValue({ choice: { ...saved, method: "hours" }, first: false })
    .mockResolvedValueOnce({ choice: saved, first: true })
    .mockResolvedValueOnce({ choice: { ...saved, method: "own" }, first: false });
  const { el } = await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    canConfigure: true,
    api: {
      getPaymentSettings: async () => initial,
      tipSharing: async () => ({
        today: "2026-12-26",
        people: [{ id: "p", displayName: "Ana" }],
        departments: [{ id: "d", name: "Deli", choice: null }],
      }),
      saveTipSharing,
    } as unknown as DashboardApi,
  });
  const save = page.getByRole("button", { name: "Save" });
  await page.getByRole("radio", { name: "Shared" }).click();
  await expect.element(page.getByRole("radio", { name: "By hours" })).toBeChecked();
  const segmented = el.shadowRoot!.querySelector("wt-segmented-control")!;
  expect(
    (el.shadowRoot!.textContent! + segmented.shadowRoot!.textContent!).match(/Shares/g),
  ).toHaveLength(1);
  const date = () => el.shadowRoot!.querySelector("wt-input")!;
  expect(date().value).toBe("2026-12-26");
  date().dispatchEvent(new CustomEvent("wt-change", { detail: { value: "" } }));
  await save.click();
  const people = el.shadowRoot!.querySelector("wt-combobox")!;
  expect(people.error).toBe(EMPTY_REQUIRED);
  expect(date().error).toBe(EMPTY_REQUIRED);
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(people);
  await expect.element(save).toBeDisabled();
  expect(saveTipSharing).not.toHaveBeenCalled();
  await page.getByRole("radio", { name: "Equal" }).click();
  await page.getByRole("combobox").click();
  await page.getByRole("option", { name: "Ana" }).click();
  await page.getByRole("heading", { name: "Payments" }).click();
  expect(people.error).toBe("");
  expect(date().error).toBe(EMPTY_REQUIRED);
  const input = date().shadowRoot!.querySelector("input")!;
  input.focus();
  await userEvent.keyboard("01");
  expect(input.validity.badInput).toBe(true);
  await expect.element(page.getByText("Enter a valid date.")).toBeVisible();
  await expect.element(save).toBeDisabled();
  date().dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2026-12-27" } }));
  await expect.element(save).toBeDisabled();
  await expect.element(page.getByText("The date cannot be after today.")).toBeVisible();
  date().dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2026-12-01" } }));
  await save.click();
  expect(saveTipSharing).toHaveBeenCalledWith({
    departmentId: "d",
    original: null,
    method: "equal",
    from: "2026-12-01",
    personIds: ["p"],
  });
  await expect.element(save).toBeDisabled();
  await page.getByRole("radio", { name: "Each waiter keeps their own" }).click();
  expect(date().value).toBe("2026-12-26");
  expect(el.shadowRoot!.querySelector("wt-segmented-control")).toBeNull();
  date().dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2026-11-30" } }));
  await save.click();
  await page.getByRole("radio", { name: "Shared" }).click();
  await save.click();
  expect(saveTipSharing.mock.calls[2]![0].original).toEqual({ ...saved, method: "own" });
});

it("draws the Payments box with the tips switch alone and keeps Save quiet until it changes", async () => {
  const { el, savePaymentSettings } = await mount();
  await expect.element(page.getByRole("heading", { name: "Payments" })).toBeVisible();
  expect(el.shadowRoot!.textContent).not.toContain(
    "Staff can add a tip when taking a payment at the till.",
  );
  expect(el.shadowRoot!.querySelectorAll("wt-switch")).toHaveLength(1);
  expect(el.shadowRoot!.querySelector("[data-test=edit]")).toBeNull();
  const tips = page.getByText("Offer tips before paying", { exact: true });
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect.element(save).toBeDisabled();
  await tips.click();
  await expect.element(save).toBeEnabled();
  await tips.click();
  await expect.element(save).toBeDisabled();
  await tips.click();
  await save.click();
  expect(savePaymentSettings).toHaveBeenCalledExactlyOnceWith({
    tipsEnabled: true,
    showTipsImmediately: false,
    tipRates: ["5", "10", "15"],
    revision: 3,
  });
  await expect.element(save).toBeDisabled();
});

it("saves when to show suggestions without editing a rate and hides the choice when off", async () => {
  const { savePaymentSettings } = await mount(undefined, async () => ({
    ...initial,
    tipsEnabled: true,
  }));
  const immediate = page.getByRole("radio", { name: "Straight away" });
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect.element(page.getByRole("radio", { name: "Ask first" })).toBeChecked();
  await immediate.click();
  await save.click();
  expect(savePaymentSettings).toHaveBeenCalledExactlyOnceWith({
    ...initial,
    tipsEnabled: true,
    showTipsImmediately: true,
  });
  await expect.element(save).toBeDisabled();
  await page.getByRole("switch").click();
  expect(immediate.query()).toBeNull();
  await page.getByRole("switch").click();
  await expect.element(immediate).toBeChecked();
  await expect.element(save).toBeDisabled();
});

it("keeps the suggested rate and its percent sign at opposite ends of the box", async () => {
  const { el } = await mount(undefined, async () => ({ ...initial, tipsEnabled: true }));
  const first = page.getByRole("textbox", { name: "Suggested tip 1" });
  await first.fill("10");
  await page.getByRole("heading", { name: "Payments" }).click();
  const control = el.shadowRoot!.querySelector("wt-price-input")!;
  const field = control.getBoundingClientRect();
  const unit = control.shadowRoot!.querySelector('[part="unit"]')!.getBoundingClientRect();
  const amount = first.element();
  const style = getComputedStyle(amount);
  expect(style.textAlign).toBe("start");
  expect(amount.getBoundingClientRect().left + parseFloat(style.paddingLeft)).toBeLessThan(
    field.left + field.width / 4,
  );
  expect(unit.right - unit.width / 2).toBeGreaterThan(field.right - field.width / 4);
});

it("saves the decimal rates and fills the boxes from the saved answer", async () => {
  const savePaymentSettings = vi.fn().mockResolvedValue({
    ...initial,
    tipsEnabled: true,
    showTipsImmediately: false,
    tipRates: ["10", "12.5"],
    revision: 4,
  });
  await mount(savePaymentSettings, async () => ({ ...initial, tipsEnabled: true }));
  const first = page.getByRole("textbox", { name: "Suggested tip 1" });
  const third = page.getByRole("textbox", { name: "Suggested tip 3" });
  await first.fill("12,5");
  await third.fill("");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(savePaymentSettings).toHaveBeenCalledExactlyOnceWith({
    tipsEnabled: true,
    showTipsImmediately: false,
    tipRates: ["12.5", "10", ""],
    revision: 3,
  });
  await first.click();
  await expect.element(first).toHaveValue("10");
  await expect.element(third).toHaveValue("");
});

it("marks all empty suggested tips as one required group and focuses the first", async () => {
  const { el, savePaymentSettings } = await mount(undefined, async () => ({
    ...initial,
    tipsEnabled: true,
  }));
  const rates = page.getByRole("textbox", { name: /Suggested tip/ });
  for (const rate of rates.all()) await rate.fill("");
  const save = page.getByRole("button", { name: "Save" });
  await save.click();
  await expect.poll(() => rates.first().element().matches(":focus")).toBe(true);
  expect(el.shadowRoot!.querySelector("#tips-label [data-required]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("#tips-error")).toBeNull();
  expect(page.getByRole("group", { name: "Suggested tips" }).element()).toHaveAccessibleDescription(
    /Required/,
  );
  for (const rate of rates.all())
    await expect.element(rate).toHaveAttribute("aria-invalid", "true");
  await expect.element(save).toBeDisabled();
  expect(savePaymentSettings).not.toHaveBeenCalled();
  await rates.last().fill("8");
  await expect.element(save).toBeEnabled();
});

it("marks the offending box and shows its refusal below the three boxes", async () => {
  const { el, savePaymentSettings } = await mount(undefined, async () => ({
    ...initial,
    tipsEnabled: true,
  }));
  const third = page.getByRole("textbox", { name: "Suggested tip 3" });
  await third.fill("12.345");
  await page.getByRole("heading", { name: "Payments" }).click();
  await expect.element(page.getByRole("button", { name: "Save" })).toBeDisabled();
  await expect.element(third).toHaveAttribute("aria-invalid", "true");
  await expect
    .element(page.getByText("A suggested tip must be a number with at most two decimal places."))
    .toBeVisible();
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
  expect(savePaymentSettings).not.toHaveBeenCalled();
});

it("marks the right box when the server refuses a rate after an empty box", async () => {
  const savePaymentSettings = vi.fn(async ({ tipRates }: { tipRates: string[] }) => {
    throw {
      code: "payment.tip_rate_duplicate",
      params: { field: `tipRates.${tipRates.indexOf("15")}` },
    };
  });
  await mount(savePaymentSettings, async () => ({ ...initial, tipsEnabled: true }));
  const second = page.getByRole("textbox", { name: "Suggested tip 2" });
  const third = page.getByRole("textbox", { name: "Suggested tip 3" });
  await second.fill("");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .element(page.getByRole("alert").getByText("Each suggested tip must be different."))
    .toBeVisible();
  expect(third.element().getAttribute("aria-invalid")).toBe("true");
  expect(second.element().getAttribute("aria-invalid")).not.toBe("true");
});

it("saves switching tips off even when a hidden rate would be refused", async () => {
  const { savePaymentSettings } = await mount(undefined, async () => ({
    ...initial,
    tipsEnabled: true,
  }));
  await page.getByRole("textbox", { name: "Suggested tip 1" }).fill("0");
  await page.getByRole("switch", { name: "Offer tips before paying" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(savePaymentSettings).toHaveBeenCalledExactlyOnceWith({ tipsEnabled: false, revision: 3 });
  await expect.element(page.getByRole("group", { name: "Suggested tips" })).not.toBeInTheDocument();
  await page.getByRole("switch", { name: "Offer tips before paying" }).click();
  await expect.element(page.getByRole("textbox", { name: "Suggested tip 1" })).toHaveValue("5");
});

it("keeps the tips switch label without a repeated spoken description", async () => {
  const { el } = await mount();
  expect(
    el
      .shadowRoot!.querySelector("wt-switch")!
      .shadowRoot!.querySelector("input")!
      .hasAttribute("aria-describedby"),
  ).toBe(false);
});

it("keeps the person's tips change after a newer save", async () => {
  const getPaymentSettings = vi
    .fn()
    .mockResolvedValueOnce(initial)
    .mockResolvedValue({ ...initial, showTipsImmediately: true, revision: 4 });
  const savePaymentSettings = vi
    .fn()
    .mockRejectedValueOnce({ code: "settings.out_of_date", params: { revision: 4 } })
    .mockImplementation(async (draft) => ({
      ...draft,
      revision: 5,
    }));
  await mount(savePaymentSettings, getPaymentSettings);
  const tips = page.getByRole("switch", { name: "Offer tips before paying" });
  await page.getByText("Offer tips before paying", { exact: true }).click();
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
    [{ tipsEnabled: true, showTipsImmediately: false, tipRates: ["5", "10", "15"], revision: 3 }],
    [{ tipsEnabled: true, showTipsImmediately: false, tipRates: ["5", "10", "15"], revision: 4 }],
  ]);
  await expect.element(save).toBeDisabled();
});

it("says what failed beside Save and keeps the draft", async () => {
  const savePaymentSettings = vi.fn().mockRejectedValue({ code: "server.unavailable" });
  await mount(savePaymentSettings);
  const tips = page.getByRole("switch", { name: "Offer tips before paying" });
  await tips.click();
  const save = page.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect
    .element(page.getByText(codeMessage("server.unavailable"), { exact: true }))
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
    canConfigure: true,
    api: { tipSharing: async () => null, getPaymentSettings } as unknown as DashboardApi,
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("[data-test=read-error]")).toBeTruthy();
  expect(root.querySelector("[data-test=read-error] [role=alert]")?.textContent?.trim()).toBe(
    codeMessage("server.unavailable"),
  );
  expect(root.querySelector("wt-switch, wt-form-actions")).toBeNull();
  const retry = root.querySelector<HTMLElement>("[data-test=read-error] [data-first-read-retry]")!;
  expect(retry.textContent!.trim()).toBe("Try again");
  retry.click();
  await expect
    .element(page.getByRole("switch", { name: "Offer tips before paying" }))
    .toBeVisible();
  expect(getPaymentSettings).toHaveBeenCalledTimes(2);
  expect(root.querySelector("[data-test=read-error]")).toBeNull();
  expect(root.querySelector("[data-test=read-error] [data-first-read-retry]")).toBeNull();
});

it("says a conflicting save was refused in Catalan for a Catalan session", async () => {
  setLocale("ca-ES");
  const savePaymentSettings = vi
    .fn()
    .mockRejectedValue({ code: "settings.out_of_date", params: { revision: 4 } });
  const { el } = await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    canConfigure: true,
    api: {
      tipSharing: async () => null,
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
    canConfigure: true,
    api: {
      tipSharing: async () => null,
      getPaymentSettings: async () => initial,
    } as unknown as DashboardApi,
  });
  for (const key of ["venue_settings.card.payments", "venue_settings.tips_label"] as const)
    expect(t(key)).not.toBe(english[key]);
  await expect
    .element(page.getByRole("heading", { name: t("venue_settings.card.payments") }))
    .toBeVisible();
  await expect
    .element(page.getByRole("switch", { name: t("venue_settings.tips_label") }))
    .toBeVisible();
  await expect.element(page.getByRole("switch")).toHaveAccessibleDescription("");
});

it("keeps an open edit on Deli when Bar appears and reloads a refused list", async () => {
  const liveData = new LiveData();
  const original = { method: "own", personIds: ["p"], from: "2026-12-01" };
  const deli = { id: "d", name: "Deli", choice: original };
  const view = {
    today: "2026-12-26",
    people: [
      { id: "p", displayName: "Ana", pending: true },
      { id: "b", displayName: "Bar only", pending: true },
    ],
  };
  const tipSharing = vi
    .fn()
    .mockResolvedValueOnce({ ...view, departments: [deli] })
    .mockResolvedValueOnce({ ...view, departments: [{ id: "b", name: "Bar", choice: null }, deli] })
    .mockResolvedValue({
      ...view,
      departments: [{ ...deli, choice: { ...original, method: "equal" } }],
    });
  const saveTipSharing = vi
    .fn()
    .mockRejectedValueOnce({ code: "management.request_invalid", params: { field: "personIds" } })
    .mockRejectedValue({ code: "settings.out_of_date" });
  const { el } = await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    canConfigure: true,
    api: {
      liveData,
      getPaymentSettings: async () => initial,
      tipSharing,
      saveTipSharing,
    } as unknown as DashboardApi,
  });
  await expect
    .element(page.getByRole("radio", { name: "Each waiter keeps their own" }))
    .toBeChecked();
  const date = () => el.shadowRoot!.querySelector('[name="from"]');
  expect(date()).toBeNull();
  await page.getByRole("radio", { name: "Shared" }).click();
  expect(date()).not.toBeNull();
  await page.getByRole("radio", { name: "Each waiter keeps their own" }).click();
  expect(date()).toBeNull();
  await expect.element(page.getByText("1 Dec 2026"), { timeout: 1500 }).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Save" })).toBeDisabled();
  await page.getByRole("radio", { name: "Shared" }).click();
  await page.getByRole("combobox").click();
  await expect.element(page.getByRole("option", { name: "Ana" })).toBeVisible();
  await expect.element(page.getByRole("option", { name: "Bar only" })).not.toBeInTheDocument();
  await page.getByRole("heading", { name: "Payments" }).click();
  liveData.invalidate([{ type: "settings.payments" }]);
  await expect.poll(() => tipSharing.mock.calls.length).toBe(2);
  const save = page.getByRole("button", { name: "Save" });
  await save.click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-combobox")!.error).toBe(
    "The request contains invalid information.",
  );
  await save.click();
  expect(saveTipSharing).toHaveBeenCalledWith({
    departmentId: "d",
    original,
    method: "hours",
    from: view.today,
    personIds: ["p"],
  });
  await expect.element(page.getByRole("radio", { name: "Equal" })).toBeChecked();
  await expect.element(save).toBeDisabled();
  await expect.element(page.getByText(t("venue_settings.payments_refreshed"))).toBeVisible();
  tipSharing.mockResolvedValueOnce({ ...view, departments: [deli] });
  liveData.invalidate([{ type: "tip_rules" }]);
  await expect
    .element(page.getByRole("radio", { name: "Each waiter keeps their own" }), { timeout: 1000 })
    .toBeChecked();
  tipSharing.mockResolvedValueOnce({
    ...view,
    departments: [{ ...deli, choice: { ...original, personIds: [] } }],
  });
  liveData.invalidate([{ type: "tip_members" }]);
  await expect
    .poll(() => el.shadowRoot!.querySelector("wt-combobox")!.values, { timeout: 1000 })
    .toEqual([]);
});

async function emptySharingList() {
  const savePaymentSettings = vi
    .fn()
    .mockResolvedValue({ ...initial, tipsEnabled: true, revision: 4 });
  const { el } = await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    canConfigure: true,
    api: {
      getPaymentSettings: async () => initial,
      savePaymentSettings,
      tipSharing: async () => ({
        today: "2026-12-26",
        people: [{ id: "p", displayName: "Ana" }],
        departments: [
          { id: "d", name: "Deli", choice: { method: "own", personIds: [], from: "2026-12-01" } },
        ],
      }),
    } as unknown as DashboardApi,
  });
  const save = page.getByRole("button", { name: "Save" });
  await page.getByRole("switch", { name: "Offer tips before paying" }).click();
  const third = page.getByRole("textbox", { name: "Suggested tip 3" });
  const people = el.shadowRoot!.querySelector("wt-combobox")!;
  return { el, savePaymentSettings, people, save, third };
}

it("leaves an unchanged empty sharing list alone when a tip is wrong", async () => {
  const { people, third, save } = await emptySharingList();
  await third.fill("12.345");
  await userEvent.keyboard("{Enter}");
  await expect.element(third).toHaveAttribute("aria-invalid", "true");
  expect(people.error).toBe("");
  await expect.element(save).toBeDisabled();
});

it("lets staff save tip offers after reverting a change to an empty sharing list", async () => {
  const { el, savePaymentSettings, people, save, third } = await emptySharingList();
  await page.getByRole("radio", { name: "Shared" }).click();
  await third.fill("12.345");
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  await expect.poll(() => third.element().matches(":focus")).toBe(true);
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("2 fields are not valid.");
  expect(people.error).toBe(EMPTY_REQUIRED);
  await expect.element(third).toHaveAttribute("aria-invalid", "true");
  await page.getByRole("combobox").click();
  await page.getByRole("option", { name: "Ana" }).click();
  await page.getByRole("heading", { name: "Payments" }).click();
  expect(people.error).toBe("");
  await expect.element(third).toHaveAttribute("aria-invalid", "true");
  await expect.element(save).toBeDisabled();
  people.dispatchEvent(new CustomEvent("wt-change", { detail: { values: [] } }));
  await third.fill("15");
  expect(people.error).toBe(EMPTY_REQUIRED);
  await page.getByRole("radio", { name: "Each waiter keeps their own" }).click();
  expect(people.error).toBe("");
  await expect.element(save).toBeEnabled();
  await save.click();
  expect(savePaymentSettings).toHaveBeenCalledWith({ ...initial, tipsEnabled: true });
});

it("keeps a department's missing people marked when payment settings refresh", async () => {
  const liveData = new LiveData();
  const getPaymentSettings = vi
    .fn()
    .mockResolvedValueOnce(initial)
    .mockResolvedValue({ ...initial, tipsEnabled: true, revision: 4 });
  const { el } = await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    canConfigure: true,
    api: {
      liveData,
      getPaymentSettings,
      tipSharing: async () => ({
        today: "2026-12-26",
        people: [{ id: "p", displayName: "Ana" }],
        departments: ["Cafe", "Deli"].map((name) => ({ id: name, name, choice: null })),
      }),
    } as unknown as DashboardApi,
  });
  await page.getByRole("button", { name: /Deli/ }).click();
  await page.getByRole("radio", { name: "Shared" }).click();
  const save = page.getByRole("button", { name: "Save" }).last();
  await save.click();
  const people = el.shadowRoot!.querySelector("wt-combobox")!;
  expect(people.error).toBe(EMPTY_REQUIRED);
  liveData.invalidate([{ type: "settings.payments" }]);
  await expect.poll(() => el.shadowRoot!.querySelector("wt-switch")!.checked).toBe(true);
  expect(people.error).toBe(EMPTY_REQUIRED);
  await expect.element(save).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: /Cafe/ }).click();
  await page.getByRole("radio", { name: "Shared" }).click();
  expect(el.shadowRoot!.querySelector("wt-combobox")!.error).toBe("");
  await expect.element(save).toBeEnabled();
});

it("marks a refused department list and clears the refresh warning on reopening", async () => {
  const { el } = await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    canConfigure: true,
    api: {
      getPaymentSettings: async () => initial,
      tipSharing: async () => ({
        today: "2026-12-26",
        people: [{ id: "p", displayName: "Ana" }],
        departments: ["Cafe", "Deli"].map((name) => ({
          id: name,
          name,
          choice: { method: "hours", personIds: ["p"], from: "2026-12-01" },
        })),
      }),
      saveTipSharing: vi
        .fn()
        .mockRejectedValueOnce({
          code: "management.request_invalid",
          params: { field: "personIds" },
        })
        .mockRejectedValue({ code: "settings.out_of_date" }),
    } as unknown as DashboardApi,
  });
  const deli = page.getByRole("button", { name: /Deli/ });
  await deli.click();
  await page.getByRole("radio", { name: "Each waiter keeps their own" }).click();
  const people = el.shadowRoot!.querySelector("wt-combobox")!;
  const bounds = people.getBoundingClientRect();
  expect
    .soft(
      bounds.top -
        page.getByRole("radio", { name: "Shared" }).element().getBoundingClientRect().bottom,
    )
    .toBeLessThan(40);
  expect
    .soft(
      el.shadowRoot!.querySelector('[name="from"]')!.getBoundingClientRect().top - bounds.bottom,
    )
    .toBeLessThan(20);
  const save = page.getByRole("button", { name: "Save" }).last();
  await save.click();
  await expect.poll(() => people.error).toBe("The request contains invalid information.");
  await save.click();
  const warning = page.getByText(t("venue_settings.payments_refreshed"));
  await expect.element(warning).toBeVisible();
  await deli.click();
  await expect.element(warning, { timeout: 1000 }).not.toBeInTheDocument();
});

it("moves just the first date and starts a change of people or method today", async () => {
  const choice = { method: "own", personIds: ["p"], from: "2026-12-10" };
  const moved = { ...choice, from: "2026-12-01" };
  const saveTipSharing = vi.fn().mockResolvedValue({ choice: moved, first: true });
  const { el } = await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    canConfigure: true,
    api: {
      getPaymentSettings: async () => initial,
      tipSharing: async () => ({
        today: "2026-12-26",
        people: [{ id: "p", displayName: "Ana" }],
        departments: [{ id: "d", name: "Deli", choice, first: true }],
      }),
      saveTipSharing,
    } as unknown as DashboardApi,
  });
  const save = page.getByRole("button", { name: "Save" });
  await expect.element(save).toBeDisabled();
  const date = () => el.shadowRoot!.querySelector("wt-input");
  expect(date()?.value).toBe(choice.from);
  date()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: moved.from } }));
  await page.getByRole("radio", { name: "Shared" }).click();
  expect(date()?.value).toBe(moved.from);
  await page.getByRole("radio", { name: "Each waiter keeps their own" }).click();
  expect(date()?.value).toBe(moved.from);
  await save.click();
  expect(saveTipSharing).toHaveBeenCalledWith({ departmentId: "d", original: choice, ...moved });
  await expect.element(save).toBeDisabled();
  expect(date()?.value).toBe(moved.from);
  await page.getByRole("radio", { name: "Shared" }).click();
  expect(date()?.value).toBe("2026-12-26");
  await page.getByRole("radio", { name: "Each waiter keeps their own" }).click();
  expect(date()?.value).toBe(moved.from);
  await expect.element(save).toBeDisabled();
  date()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2026-12-26" } }));
  await page.getByRole("radio", { name: "Shared" }).click();
  await page.getByRole("radio", { name: "Each waiter keeps their own" }).click();
  expect(date()?.value).toBe("2026-12-26");
  await expect.element(save).toBeEnabled();
});

async function mountSharing(names: string[], saveTipSharing: unknown) {
  const view = { today: "2026-12-26", people: [{ id: "p", displayName: "Ana" }] };
  const choice = { method: "hours", personIds: ["p"], from: "2026-12-01" };
  const departments = names.map((name) => ({ id: name, name, choice }));
  await mountWidget<VenuePaymentsPanel>("dashboard-venue-payments-panel", {
    canConfigure: true,
    api: {
      getPaymentSettings: async () => initial,
      tipSharing: vi
        .fn()
        .mockResolvedValueOnce({ ...view, departments })
        .mockRejectedValue({ code: "connection.failed" }),
      saveTipSharing,
    } as unknown as DashboardApi,
  });
  if (names.length > 1) await page.getByRole("button", { name: /Deli/ }).click();
  await page.getByRole("radio", { name: "Each waiter keeps their own" }).click();
  await page.getByRole("button", { name: "Save" }).last().click();
}

it("keeps a department's window and choice after a refusal, and says when the list cannot be read again", async () => {
  const saveTipSharing = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.unavailable" })
    .mockRejectedValue({ code: "settings.out_of_date" });
  await mountSharing(["Cafe", "Deli"], saveTipSharing);
  const says = (code: string) =>
    expect.element(page.getByRole("dialog").getByText(codeMessage(code))).toBeVisible();
  await says("server.unavailable");
  await page.getByRole("button", { name: "Save" }).last().click();
  await says("connection.failed");
  await expect
    .element(page.getByRole("radio", { name: "Each waiter keeps their own" }))
    .toBeChecked();
});

it("says the only department's sharing was not read again after a newer change", async () => {
  await mountSharing(["Deli"], vi.fn().mockRejectedValue({ code: "settings.out_of_date" }));
  await expect.element(page.getByText(codeMessage("connection.failed"))).toBeVisible();
});

it("says the tips settings were not read again after a newer change, and keeps the edit", async () => {
  await mount(
    vi.fn().mockRejectedValue({ code: "settings.out_of_date" }),
    vi.fn().mockResolvedValueOnce(initial).mockRejectedValue({ code: "connection.failed" }),
  );
  await page.getByRole("switch").click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect.element(page.getByText(codeMessage("connection.failed"))).toBeVisible();
  await expect.element(page.getByRole("switch")).toBeChecked();
});
