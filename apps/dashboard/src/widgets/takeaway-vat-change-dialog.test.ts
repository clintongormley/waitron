import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtButton, WtCombobox, WtFormActions, WtInput } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { TakeawayVatChangeDialog } from "./takeaway-vat-change-dialog.js";
import "./takeaway-vat-change-dialog.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

async function fixture(props: Partial<TakeawayVatChangeDialog> = {}) {
  setLocale("en-GB");
  const { el } = await mountWidget<TakeawayVatChangeDialog>(
    "dashboard-takeaway-vat-change-dialog",
    {
      open: true,
      productName: "Paella",
      rates: ["10", "21"],
      earliest: "2027-01-01",
      ...props,
    },
  );
  const saved = vi.fn();
  el.addEventListener("save", (event) => saved((event as CustomEvent).detail));
  await el.updateComplete;
  const root = el.shadowRoot!;
  return {
    el,
    saved,
    root,
    rate: () => root.querySelector<WtCombobox>("wt-combobox[name=takeawayVatRate]")!,
    from: () => root.querySelector<WtInput>("wt-input[name=takeawayVatFrom]")!,
    save: () => root.querySelector<WtButton>("[data-test=takeaway-vat-save]")!,
    bottom: () => root.querySelector<WtFormActions>("wt-form-actions")!.error,
  };
}

async function setFrom(el: TakeawayVatChangeDialog, input: WtInput, value: string) {
  input.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

it("marks both fields required, starts From at the earliest day and keeps Save quiet until a rate is chosen", async () => {
  const { el, rate, from, save } = await fixture();
  expect(rate().required).toBe(true);
  expect(from().required).toBe(true);
  expect(from().type).toBe("date");
  expect(from().value).toBe("2027-01-01");
  expect(rate().options.map((option) => option.value)).toEqual(["10", "21"]);
  expect(save().disabled).toBe(true);
  expect(save().variant).toBe("secondary");
  await chooseOption(rate(), "21");
  await el.updateComplete;
  expect(save().disabled).toBe(false);
  expect(save().variant).toBe("primary");
  await setFrom(el, from(), "");
  expect(save().disabled).toBe(true);
  expect(save().variant).toBe("secondary");
});

it("refuses a day before the earliest under From and keeps Save disabled", async () => {
  const { el, rate, from, save, saved } = await fixture();
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-12-31");
  expect(from().error).toBe("Choose 1 Jan 2027 or a later day.");
  expect(save().disabled).toBe(true);
  save().click();
  expect(saved).not.toHaveBeenCalled();
  await setFrom(el, from(), "2027-01-01");
  expect(from().error).toBe("");
  expect(save().disabled).toBe(false);
});

it("sends one save with the rate and the day, then waits for its host", async () => {
  const { el, rate, from, save, saved } = await fixture();
  await chooseOption(rate(), "10");
  await setFrom(el, from(), "2027-03-01");
  await userEvent.click(save());
  save().click();
  expect(saved.mock.calls).toEqual([[{ rate: "10", from: "2027-03-01" }]]);
  el.busy = true;
  await el.updateComplete;
  expect(save().loading).toBe(true);
  expect(rate().disabled).toBe(true);
  expect(from().disabled).toBe(true);
  save().click();
  expect(saved).toHaveBeenCalledTimes(1);
  el.busy = false;
  el.refusal = { code: "clock.unconfirmed" };
  await el.updateComplete;
  expect(save().disabled).toBe(false);
  await userEvent.click(save());
  expect(saved).toHaveBeenCalledTimes(2);
});

it("refuses to save while the venue's day is unknown, rather than taking the browser's", async () => {
  const { el, rate, from, save, saved, bottom } = await fixture({ earliest: null });
  expect(from().value).toBe("");
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2027-03-01");
  expect(save().disabled).toBe(true);
  save().click();
  expect(saved).not.toHaveBeenCalled();
  expect(bottom()).toBe(
    "The venue's date is not known, so no change can be scheduled. Reload the dashboard to confirm the venue's time zone.",
  );
});

it.each([
  [{ code: "product.invalid", params: { field: "takeawayVatFrom" } }, "from"],
  [{ code: "management.request_invalid", params: { field: "from" } }, "from"],
  [{ code: "product.invalid", params: { field: "takeawayVatRate" } }, "rate"],
  [{ code: "management.request_invalid", params: { field: "rate" } }, "rate"],
] as const)("puts a refusal naming a field under that field (%s)", async (error, field) => {
  const { el, rate, from, bottom } = await fixture();
  await chooseOption(rate(), "21");
  el.refusal = error;
  await el.updateComplete;
  const shown = field === "from" ? from() : rate();
  const other = field === "from" ? rate() : from();
  expect(shown.error).not.toBe("");
  expect(other.error).toBe("");
  expect(bottom()).toBe("Correct the highlighted fields to continue.");
  if (field === "from") await setFrom(el, from(), "2027-02-01");
  else await chooseOption(rate(), "10");
  await el.updateComplete;
  expect(shown.error).toBe("");
  expect(bottom()).toBe("");
});

it.each([
  [
    { code: "product.takeaway_vat_change_gone", params: { reason: "changed" } },
    "en-GB",
    "Someone else changed or removed the change for that day meanwhile. The product's rates are shown again.",
  ],
  [
    { code: "product.takeaway_vat_change_gone", params: { reason: "started" } },
    "en-GB",
    "That change has already started, so it can no longer be changed or removed.",
  ],
  [
    { code: "product.takeaway_vat_change_gone", params: { reason: "changed" } },
    "es-ES",
    "Otra persona ha cambiado o quitado el cambio de ese día mientras tanto. Se vuelven a mostrar los tipos de IVA del producto.",
  ],
  [
    { code: "product.takeaway_vat_change_gone", params: { reason: "started" } },
    "es-ES",
    "Ese cambio ya ha empezado, así que ya no se puede cambiar ni quitar.",
  ],
  [
    { code: "clock.unconfirmed" },
    "en-GB",
    "Not recorded: the box is waiting for its time to be confirmed. Confirm it on the Box status page, or with “Check the time” on a till.",
  ],
] as const)("shows %s's own words as the one bottom message (%s)", async (error, locale, words) => {
  const { el, rate, from, bottom } = await fixture();
  setLocale(locale);
  await chooseOption(rate(), "21");
  el.refusal = error;
  await el.updateComplete;
  expect(bottom()).toBe(words);
  expect(rate().error).toBe("");
  expect(from().error).toBe("");
});

it("names the products and shows the host's note", async () => {
  const { el, root } = await fixture({
    productName: "",
    count: 3,
    note: "Cola zero keeps its own rate",
  });
  expect(root.querySelector("[data-test=takeaway-vat-subject]")?.textContent?.trim()).toBe(
    "3 products",
  );
  expect(root.querySelector("[data-test=takeaway-vat-note]")?.textContent?.trim()).toBe(
    "Cola zero keeps its own rate",
  );
  el.count = 1;
  await el.updateComplete;
  expect(root.querySelector("[data-test=takeaway-vat-subject]")?.textContent?.trim()).toBe(
    "1 product",
  );
});

it("names one product and draws no note line without one", async () => {
  const { root } = await fixture();
  expect(root.querySelector("[data-test=takeaway-vat-subject]")?.textContent?.trim()).toBe(
    "Paella",
  );
  expect(root.querySelector("[data-test=takeaway-vat-note]")).toBeNull();
});
