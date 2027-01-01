import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { currentLocale, setLocale, codeMessage } from "@waitron/dashboard-kit";
import { chooseOptions, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { BookingForm } from "./booking-form.js";

const initialLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(initialLocale);
});

async function change(el: BookingForm, id: string, value: string) {
  el.shadowRoot!.querySelector(`[data-test=${id}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value } }),
  );
  await el.updateComplete;
}

const field = (el: BookingForm, id: string) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`[data-test=${id}]`)!;
const bottom = async (el: BookingForm) => {
  const row = el.shadowRoot!.querySelector("wt-form-actions")!;
  await row.updateComplete;
  return (await formMessageOf(row))?.textContent?.trim() ?? "";
};

async function save(el: BookingForm) {
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm]")!.click();
  await el.updateComplete;
}

async function expectDisabled(el: BookingForm, disabled: boolean) {
  const button =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=confirm]")!;
  await button.updateComplete;
  expect(button.shadowRoot!.querySelector("button")!.disabled).toBe(disabled);
}

async function mount() {
  return (
    await mountWidget<BookingForm>("dashboard-booking-form", {
      open: true,
      defaultDate: "2026-10-14",
      tables: [
        { id: "table", label: "1", zoneId: "zone", planTableId: null, createdAt: "2026-10-14" },
      ],
    })
  ).el;
}

async function validExceptName(el: BookingForm) {
  await change(el, "booking-time", "20:00");
  await change(el, "party-size", "4");
}

describe.each(["en", "es"] as const)("booking field validation (%s)", (locale) => {
  it("keeps the blank Name and Table refusal beside their fields", async () => {
    setLocale(locale);
    const el = await mount();
    await validExceptName(el);
    el.tableRefusal = "table.not_found";
    await el.updateComplete;
    const phone = field(el, "contact-phone");
    await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
    await phone.updateComplete;
    phone.focus();
    expect(el.shadowRoot!.activeElement).toBe(phone);
    await save(el);
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(field(el, "contact-name"));
    expect(await bottom(el)).toBe("");
    expect(field(el, "contact-name").error).toBe(EMPTY_REQUIRED);
    expect(el.shadowRoot!.querySelector("wt-combobox")!.error).toBe(codeMessage("table.not_found"));
    await expectDisabled(el, true);
    await change(el, "contact-name", "Morgan");
    expect(field(el, "contact-name").error).toBe("");
    expect(await bottom(el)).toBe("");
    await expectDisabled(el, false);
    await chooseOptions(el.shadowRoot!.querySelector("wt-combobox")!, ["table"]);
    await el.updateComplete;
    expect(await bottom(el)).toBe("");
  });

  it("marks every bad field after Save, focuses the first and keeps checking until corrected", async () => {
    setLocale(locale);
    const el = await mount();
    const ids = ["booking-date", "booking-time", "party-size", "contact-name"];
    for (const id of ids) {
      expect(field(el, id).required).toBe(true);
      expect(field(el, id).error).toBe("");
    }
    expect(await bottom(el)).toBe("");
    await change(el, "booking-date", "");
    const phone = field(el, "contact-phone");
    await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
    await phone.updateComplete;
    phone.focus();
    expect(el.shadowRoot!.activeElement).toBe(phone);
    await save(el);
    expect(field(el, "booking-date").error).toBe(EMPTY_REQUIRED);
    expect(field(el, "booking-time").error).toBe(EMPTY_REQUIRED);
    expect(field(el, "party-size").error).toBe(EMPTY_REQUIRED);
    expect(field(el, "contact-name").error).toBe(EMPTY_REQUIRED);
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(field(el, "booking-date"));
    expect(await bottom(el)).toBe("");
    await expectDisabled(el, true);
    await change(el, "contact-phone", "600100200");
    expect(field(el, "contact-name").error).toBe(EMPTY_REQUIRED);
    await change(el, "booking-date", "2026-10-14");
    expect(field(el, "booking-date").error).toBe("");
    expect(field(el, "booking-time").error).toBe(EMPTY_REQUIRED);
    await validExceptName(el);
    await expectDisabled(el, true);
    await change(el, "contact-name", "Morgan");
    expect(await bottom(el)).toBe("");
    await expectDisabled(el, false);
    await change(el, "party-size", "0");
    expect(field(el, "party-size").error).toBe(codeMessage("booking.party_invalid"));
    await expectDisabled(el, true);
    await change(el, "party-size", "999");
    expect(field(el, "party-size").error).toBe("");
    await change(el, "party-size", "1000");
    expect(field(el, "party-size").error).toBe(codeMessage("booking.party_invalid"));
    await expectDisabled(el, true);
    el.open = false;
    await el.updateComplete;
    el.open = true;
    await el.updateComplete;
    expect(await bottom(el)).toBe("");
    for (const id of ids) expect(field(el, id).error).toBe("");
    await expectDisabled(el, true);
  });
});

it("keeps Save in the footer and local correction text at the field", async () => {
  setLocale("en");
  const el = await mount();
  await validExceptName(el);
  await save(el);
  const row = el.shadowRoot!.querySelector("wt-form-actions");
  expect(row?.getAttribute("slot")).toBe("footer");
  await row!.updateComplete;
  expect(await formMessageOf(row!)).toBeNull();
  expect(field(el, "contact-name").error).toBe(EMPTY_REQUIRED);
  expect(row!.contains(el.shadowRoot!.querySelector("[data-test=confirm]"))).toBe(true);
});

it("flags a fractional party size on leaving and allows stepping after correction", async () => {
  setLocale("en");
  const el = await mount();
  await change(el, "booking-time", "20:00");
  await change(el, "contact-name", "Morgan");
  const party = field(el, "party-size");
  await party.updateComplete;
  const input = party.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "2.5");
  expect(party.error).toBe("");
  input.blur();
  await el.updateComplete;
  expect(party.error).toBe(codeMessage("booking.party_invalid"));
  await expectDisabled(el, true);
  await userEvent.fill(input, "4");
  expect(party.error).toBe("");
  await expectDisabled(el, false);
  party.shadowRoot!.querySelector<HTMLButtonElement>('button[data-step="1"]')!.click();
  await el.updateComplete;
  expect(input.value).toBe("5");
});

it.each([
  ["booking-date", "Enter a valid date."],
  ["booking-time", "Enter a valid time."],
])("explains an incomplete %s after Save", async (id, message) => {
  setLocale("en");
  const el = await mount();
  await change(el, "contact-name", "Morgan");
  await change(el, id, "");
  const control = field(el, id);
  await control.updateComplete;
  const input = control.shadowRoot!.querySelector("input")!;
  input.focus();
  await userEvent.keyboard("1");
  expect(input.validity.badInput).toBe(true);
  await save(el);
  await control.updateComplete;
  const description = control.shadowRoot!.getElementById(input.getAttribute("aria-describedby")!);
  expect(description?.textContent?.trim()).toBe(message);
});
