import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtBanner, WtButton, WtCombobox, WtInput } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { formatCalendarDay, formatDayAndMonth } from "@waitron/dashboard-kit";
import { vatRateText } from "../i18n/domain.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { TakeawayVatChangeDialog } from "./takeaway-vat-change-dialog.js";
import "./takeaway-vat-change-dialog.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

const PAST_NOTE =
  "15 Sept 2026 is before today. Sales from today take 21%. Tickets already issued stay as they are and nothing is sent to AEAT: the takeaway sales charged another rate since 15 Sept go on a report for your accountant.";
const TODAY_REFUSED = "A scheduled change can't start today.";

async function fixture(props: Partial<TakeawayVatChangeDialog> = {}) {
  setLocale("en-GB");
  const { el } = await mountWidget<TakeawayVatChangeDialog>(
    "dashboard-takeaway-vat-change-dialog",
    {
      open: true,
      productName: "Bottle of house red",
      rates: ["10", "21"],
      today: "2026-11-29",
      earliest: "2026-11-30",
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
    rate: () => root.querySelector<WtCombobox>("wt-combobox[name=takeawayVatRate]")!,
    from: () => root.querySelector<WtInput>("wt-input[name=takeawayVatFrom]")!,
    save: () => root.querySelector<WtButton>("[data-test=takeaway-vat-save]")!,
    pastNote: () => root.querySelector<WtBanner>("wt-banner[data-test=takeaway-vat-past-note]"),
    hostNote: () => root.querySelector("[data-test=takeaway-vat-note]"),
  };
}

async function setFrom(el: TakeawayVatChangeDialog, input: WtInput, value: string) {
  input.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

it("accepts a day before today, shows the past-day note as an info banner with no action and saves it as a correction", async () => {
  const { el, saved, rate, from, save, pastNote, hostNote } = await fixture();
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-09-15");
  const banner = pastNote()!;
  expect(banner.tone).toBe("info");
  expect(banner.actionLabel).toBe("");
  expect(banner.message).toBe(PAST_NOTE);
  expect(hostNote()).toBeNull();
  await userEvent.click(save());
  await el.updateComplete;
  expect(from().error).toBe("");
  expect(saved).toHaveBeenCalledExactlyOnceWith({
    rate: "21",
    from: "2026-09-15",
    correction: true,
  });
});

it("draws the past-day note only while a rate and a day before today are both chosen", async () => {
  const { el, rate, from, pastNote } = await fixture();
  await setFrom(el, from(), "2026-09-15");
  expect(pastNote()).toBeNull();
  await chooseOption(rate(), "21");
  await el.updateComplete;
  expect(pastNote()).not.toBeNull();
  await setFrom(el, from(), "2026-12-15");
  expect(pastNote()).toBeNull();
});

it("keeps the host's note as its own element beside the past-day note", async () => {
  const { el, rate, from, pastNote, hostNote } = await fixture({
    note: "Cola zero keeps its own rate.",
  });
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-09-15");
  expect(pastNote()!.message).toBe(PAST_NOTE);
  expect(hostNote()!.textContent!.trim()).toBe("Cola zero keeps its own rate.");
});

it("says until when a later change is already set", async () => {
  const { el, rate, from, pastNote } = await fixture({ until: "2027-01-01" });
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-09-15");
  expect(pastNote()!.message).toBe(
    "15 Sept 2026 is before today. Sales from today take 21% until 1 Jan 2027. Tickets already issued stay as they are and nothing is sent to AEAT: the takeaway sales charged another rate since 15 Sept go on a report for your accountant.",
  );
});

it("words the past-day note in Spanish", async () => {
  const { el, rate, from, pastNote } = await fixture();
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-09-15");
  setLocale("es-ES");
  await el.updateComplete;
  expect(pastNote()!.message).toBe(
    es["takeaway_vat_change.past_note"]
      .replace("{day}", formatCalendarDay("2026-09-15", "es-ES"))
      .replace("{rate}", vatRateText("21", "es-ES"))
      .replace("{since}", formatDayAndMonth("2026-09-15", "es-ES")),
  );
});

it("refuses today under From when the first later day is tomorrow, and holds Save", async () => {
  const { el, saved, rate, from, save, pastNote } = await fixture();
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-11-29");
  expect(pastNote()).toBeNull();
  await userEvent.click(save());
  await el.updateComplete;
  expect(saved).not.toHaveBeenCalled();
  expect(from().error).toBe(TODAY_REFUSED);
  expect(save().disabled).toBe(true);
  await setFrom(el, from(), "2026-11-28");
  expect(from().error).toBe("");
  expect(save().disabled).toBe(false);
});

it("saves a later day as a change, with no correction and no past-day note", async () => {
  const { el, saved, rate, from, save, pastNote } = await fixture();
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-12-15");
  expect(pastNote()).toBeNull();
  await userEvent.click(save());
  expect(saved).toHaveBeenCalledExactlyOnceWith({ rate: "21", from: "2026-12-15" });
});

it("refuses a day before the earliest as before when the host gives no today", async () => {
  const { el, saved, rate, from, save, pastNote } = await fixture({ today: null });
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-09-15");
  expect(pastNote()).toBeNull();
  await userEvent.click(save());
  await el.updateComplete;
  expect(saved).not.toHaveBeenCalled();
  expect(from().error).toBe("The earliest day for a scheduled change is 30 Nov 2026.");
});

it("says a correction's day is no longer before today when the server refuses it", async () => {
  const { el, saved, rate, from, save } = await fixture();
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-11-28");
  await userEvent.click(save());
  expect(saved).toHaveBeenCalledExactlyOnceWith({
    rate: "21",
    from: "2026-11-28",
    correction: true,
  });
  el.refusal = { code: "product.invalid", params: { field: "takeawayVatFrom" } };
  await el.updateComplete;
  expect(from().error).toBe("That day is no longer before today.");
});

const DAY_MOVED = "Today's date changed while this window was open.";

it("sends nothing when the venue's day moves past a day chosen as today, and says today's date changed", async () => {
  const { el, saved, rate, from, save } = await fixture({
    today: "2026-11-30",
    earliest: "2026-11-30",
  });
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-11-30");
  el.today = "2026-12-01";
  el.earliest = "2026-12-01";
  await el.updateComplete;
  await userEvent.click(save());
  await el.updateComplete;
  expect(saved).not.toHaveBeenCalled();
  expect(from().error).toBe(DAY_MOVED);
  expect(from().value).toBe("");
  await setFrom(el, from(), "2026-11-30");
  expect(from().error).toBe("");
  await userEvent.click(save());
  expect(saved).toHaveBeenCalledExactlyOnceWith({
    rate: "21",
    from: "2026-11-30",
    correction: true,
  });
});

it("sends nothing when the venue's day moves two days past a later day the editor chose", async () => {
  const { el, saved, rate, from, save } = await fixture();
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-11-30");
  el.today = "2026-12-01";
  el.earliest = "2026-12-02";
  await el.updateComplete;
  await userEvent.click(save());
  await el.updateComplete;
  expect(saved).not.toHaveBeenCalled();
  expect(from().error).toBe(DAY_MOVED);
});

it("still records a day chosen as before today after the venue's day moves on", async () => {
  const { el, saved, rate, from, save } = await fixture();
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-09-15");
  el.today = "2026-11-30";
  el.earliest = "2026-12-01";
  await el.updateComplete;
  await userEvent.click(save());
  expect(saved).toHaveBeenCalledExactlyOnceWith({
    rate: "21",
    from: "2026-09-15",
    correction: true,
  });
});

it("words the moved-day refusal in Spanish", async () => {
  const { el, rate, from, save } = await fixture({ today: "2026-11-30", earliest: "2026-11-30" });
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-11-30");
  el.today = "2026-12-01";
  el.earliest = "2026-12-01";
  await el.updateComplete;
  await userEvent.click(save());
  setLocale("es-ES");
  await el.updateComplete;
  expect(from().error).toBe(es["takeaway_vat_change.day_moved"]);
});

it("empties From and says why as soon as the venue's day moves past a day chosen as today, with no past-day note", async () => {
  const { el, saved, rate, from, save, pastNote } = await fixture({
    today: "2026-11-30",
    earliest: "2026-11-30",
  });
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-11-30");
  el.today = "2026-12-01";
  el.earliest = "2026-12-01";
  await el.updateComplete;
  expect(from().value).toBe("");
  expect(from().error).toBe(DAY_MOVED);
  expect(pastNote()).toBeNull();
  expect(saved).not.toHaveBeenCalled();
  await userEvent.click(save());
  expect(saved).not.toHaveBeenCalled();
});

it("judges a day chosen while the venue's day was unknown once it is known, and records it as a correction", async () => {
  const { el, saved, rate, from, save, pastNote } = await fixture({ today: null, earliest: null });
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-09-15");
  el.today = "2026-11-29";
  el.earliest = "2026-11-30";
  await el.updateComplete;
  expect(from().value).toBe("2026-09-15");
  expect(from().error).toBe("");
  expect(pastNote()!.message).toBe(PAST_NOTE);
  await userEvent.click(save());
  expect(saved).toHaveBeenCalledExactlyOnceWith({
    rate: "21",
    from: "2026-09-15",
    correction: true,
  });
});

it("after the venue's day becomes known, still empties a later day chosen then once the day moves past it", async () => {
  const { el, saved, rate, from, save } = await fixture({ today: null, earliest: null });
  await chooseOption(rate(), "21");
  await setFrom(el, from(), "2026-11-30");
  el.today = "2026-11-29";
  el.earliest = "2026-11-30";
  await el.updateComplete;
  expect(from().value).toBe("2026-11-30");
  el.today = "2026-12-01";
  el.earliest = "2026-12-02";
  await el.updateComplete;
  expect(from().value).toBe("");
  expect(from().error).toBe(DAY_MOVED);
  await userEvent.click(save());
  expect(saved).not.toHaveBeenCalled();
});
