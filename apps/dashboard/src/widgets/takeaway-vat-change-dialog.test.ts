import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtButton, WtCombobox, WtFormActions, WtInput } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { es } from "../i18n/strings.js";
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
  el.addEventListener("takeaway-vat-save", (event) => saved((event as CustomEvent).detail));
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

const FIX = "Correct the highlighted fields to continue.";

it("marks both fields required, starts From at the earliest day and keeps Save quiet until the draft changes", async () => {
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
});

it("says nothing about errors until Save is pressed, then marks each failing field and holds Save", async () => {
  const { el, rate, from, save, saved, bottom } = await fixture();
  await setFrom(el, from(), "");
  expect(save().disabled).toBe(false);
  expect(from().error).toBe("");
  expect(rate().error).toBe("");
  expect(bottom()).toBe("");
  await userEvent.click(save());
  await el.updateComplete;
  expect(saved).not.toHaveBeenCalled();
  expect(from().error).toBe("Choose a day.");
  expect(rate().error).toBe("Choose a rate.");
  expect(bottom()).toBe(FIX);
  expect(save().disabled).toBe(true);
  expect(save().variant).toBe("primary");
  await chooseOption(rate(), "21");
  await el.updateComplete;
  expect(rate().error).toBe("");
  expect(save().disabled).toBe(true);
  await setFrom(el, from(), "2027-02-01");
  expect(from().error).toBe("");
  expect(bottom()).toBe("");
  expect(save().disabled).toBe(false);
});

it("refuses a day before the earliest under From once Save is pressed, and holds Save", async () => {
  const { el, rate, from, save, saved, bottom } = await fixture();
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-12-31");
  expect(from().error).toBe("");
  await userEvent.click(save());
  await el.updateComplete;
  expect(saved).not.toHaveBeenCalled();
  expect(from().error).toBe("The earliest day for a scheduled change is 1 Jan 2027.");
  expect(bottom()).toBe(FIX);
  expect(save().disabled).toBe(true);
  await setFrom(el, from(), "2027-01-01");
  expect(from().error).toBe("");
  expect(save().disabled).toBe(false);
});

it("gives a partial date typed in the real date field the words for a missing day", async () => {
  const { el, rate, from, save, saved } = await fixture();
  await chooseOption(rate(), "21");
  const native = from().shadowRoot!.querySelector("input")!;
  await userEvent.clear(native);
  await userEvent.type(native, "12");
  await el.updateComplete;
  expect(native.validity.badInput || native.value === "").toBe(true);
  await userEvent.click(save());
  await el.updateComplete;
  expect(saved).not.toHaveBeenCalled();
  expect(from().error).toBe("Choose a day.");
});

it("sends one save with the rate and the day, and sends nothing while its host is busy", async () => {
  const { el, rate, from, save, saved } = await fixture();
  el.addEventListener("takeaway-vat-save", () => {
    el.busy = true;
  });
  await chooseOption(rate(), "10");
  await setFrom(el, from(), "2027-03-01");
  await userEvent.click(save());
  save().click();
  expect(saved.mock.calls).toEqual([[{ rate: "10", from: "2027-03-01" }]]);
  await el.updateComplete;
  expect(save().loading).toBe(true);
  expect(save().disabled).toBe(true);
  expect(save().variant).toBe("primary");
  expect(rate().disabled).toBe(true);
  expect(from().disabled).toBe(true);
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
  expect(bottom()).toBe("The venue's date is not known, so no change can be scheduled.");
});

it("says in Spanish why a change cannot be scheduled when the venue's day is unknown", async () => {
  const { el, bottom } = await fixture({ earliest: null });
  setLocale("es-ES");
  await el.updateComplete;
  expect(bottom()).toBe(es["takeaway_vat_change.day_unknown"]);
  expect(bottom()).not.toContain(es["venue_settings.title"]);
});

it("fills From with the earliest day when it arrives after opening and From is untouched", async () => {
  const { el, rate, from, save } = await fixture({ earliest: null });
  el.earliest = "2027-01-01";
  await el.updateComplete;
  expect(from().value).toBe("2027-01-01");
  expect(save().disabled).toBe(true);
  await chooseOption(rate(), "21");
  await el.updateComplete;
  expect(save().disabled).toBe(false);
});

it("leaves a From the person typed when the earliest day changes", async () => {
  const { el, from } = await fixture();
  await setFrom(el, from(), "2027-05-01");
  el.earliest = "2027-01-02";
  await el.updateComplete;
  expect(from().value).toBe("2027-05-01");
});

const tooEarlyEs = (day: string) =>
  es["takeaway_vat_change.too_early"].replace(
    "{day}",
    new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeZone: "UTC" }).format(
      new Date(`${day}T00:00:00Z`),
    ),
  );

it.each([
  [
    { code: "product.invalid", params: { field: "takeawayVatFrom" } },
    "from",
    "That day is too early for a scheduled change.",
    es["takeaway_vat_change.later_day"],
  ],
  [
    { code: "management.request_invalid", params: { field: "from" } },
    "from",
    "The earliest day for a scheduled change is 1 Jan 2027.",
    tooEarlyEs("2027-01-01"),
  ],
  [
    { code: "product.invalid", params: { field: "takeawayVatRate" } },
    "rate",
    "Choose a rate.",
    es["takeaway_vat_change.rate_required"],
  ],
  [
    { code: "management.request_invalid", params: { field: "rate" } },
    "rate",
    "Choose a rate.",
    es["takeaway_vat_change.rate_required"],
  ],
] as const)(
  "puts a refusal naming a field under that field in its own words (%o)",
  async (error, field, words, wordsEs) => {
    const { el, rate, from, bottom, save } = await fixture();
    await chooseOption(rate(), "21");
    el.refusal = error;
    await el.updateComplete;
    const shown = field === "from" ? from() : rate();
    const other = field === "from" ? rate() : from();
    expect(shown.error).toBe(words);
    expect(other.error).toBe("");
    expect(bottom()).toBe(FIX);
    expect(save().disabled).toBe(false);
    setLocale("es-ES");
    await el.updateComplete;
    expect(shown.error).toBe(wordsEs);
    setLocale("en-GB");
    if (field === "from") await setFrom(el, from(), "2027-02-01");
    else await chooseOption(rate(), "10");
    await el.updateComplete;
    expect(shown.error).toBe("");
    expect(bottom()).toBe("");
  },
);

it("names the new earliest day in a From refusal once the earliest day has moved past the chosen one", async () => {
  const { el, rate, from } = await fixture();
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2027-01-01");
  el.refusal = { code: "product.invalid", params: { field: "takeawayVatFrom" } };
  el.earliest = "2027-01-02";
  await el.updateComplete;
  expect(from().value).toBe("2027-01-01");
  expect(from().error).toBe("The earliest day for a scheduled change is 2 Jan 2027.");
  setLocale("es-ES");
  await el.updateComplete;
  expect(from().error).toBe(tooEarlyEs("2027-01-02"));
});

it("accepts a From later than the earliest day and explains a date refusal under From", async () => {
  const { el, rate, from, save } = await fixture();
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2027-03-01");
  await el.updateComplete;
  expect(from().error).toBe("");
  expect(save().disabled).toBe(false);
  el.refusal = { code: "product.invalid", params: { field: "takeawayVatFrom" } };
  await el.updateComplete;
  expect(from().error).toBe("That day is too early for a scheduled change.");
  setLocale("es-ES");
  await el.updateComplete;
  expect(from().error).toBe(es["takeaway_vat_change.later_day"]);
});

it("words a From refusal as a missing day when there is no earliest day", async () => {
  const { el, from } = await fixture({ earliest: null });
  el.refusal = { code: "product.invalid", params: { field: "takeawayVatFrom" } };
  await el.updateComplete;
  expect(from().error).toBe("Choose a day.");
});

it.each([
  [
    { code: "product.takeaway_vat_change_gone", params: { reason: "changed" } },
    "The takeaway VAT for that day changed meanwhile.",
  ],
  [
    { code: "product.takeaway_vat_change_gone", params: { reason: "started" } },
    "That change has already started, so it can no longer be removed.",
  ],
  [
    { code: "clock.unconfirmed" },
    "Not recorded: the box is waiting for its time to be confirmed. Confirm it on the Box status page, or with “Check the time” on a till.",
  ],
] as const)(
  "shows %o's own words as the one bottom message, in English and Spanish",
  async (error, words) => {
    const { el, rate, from, bottom } = await fixture();
    await chooseOption(rate(), "21");
    el.refusal = error;
    await el.updateComplete;
    expect(bottom()).toBe(words);
    expect(rate().error).toBe("");
    expect(from().error).toBe("");
    setLocale("es-ES");
    await el.updateComplete;
    const spanish = codeMessage(error.code, "es-ES", "params" in error ? error.params : undefined);
    expect(spanish).not.toBe(codeMessage("server.internal", "es-ES"));
    expect(spanish).not.toBe(words);
    expect(bottom()).toBe(spanish);
  },
);

it("starts again with no messages when its host closes and reopens it", async () => {
  const { el, rate, from, save, bottom } = await fixture();
  await setFrom(el, from(), "");
  await userEvent.click(save());
  el.refusal = { code: "clock.unconfirmed" };
  await el.updateComplete;
  expect(bottom()).not.toBe("");
  el.open = false;
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;
  expect(bottom()).toBe("");
  expect(rate().error).toBe("");
  expect(from().error).toBe("");
  expect(from().value).toBe("2027-01-01");
  el.refusal = { code: "product.invalid", params: { field: "takeawayVatFrom" } };
  await el.updateComplete;
  expect(from().error).not.toBe("");
  el.open = false;
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;
  expect(from().error).toBe("");
  expect(bottom()).toBe("");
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

it("keeps Enter in a field inside the dialog while Save is off, so a form around it does not act on it", async () => {
  const { el, from, save, saved } = await fixture();
  const outside = vi.fn();
  el.parentElement!.addEventListener("keydown", (event) => {
    if (event.key === "Enter") outside();
  });
  expect(save().disabled).toBe(true);
  await userEvent.click(from().shadowRoot!.querySelector("input")!);
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(outside).not.toHaveBeenCalled();
  expect(saved).not.toHaveBeenCalled();
  await userEvent.keyboard("a");
  expect(outside).not.toHaveBeenCalled();
});
