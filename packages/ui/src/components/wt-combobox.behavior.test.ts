import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, mount } from "../test-helpers.js";
import "./wt-combobox.js";
import type { ComboboxOption, WtCombobox } from "./wt-combobox.js";

afterEach(cleanup);

async function picker(markup: string, options: ComboboxOption[]) {
  const el = (await mount(markup)) as WtCombobox;
  el.options = options;
  await el.updateComplete;
  const root = el.shadowRoot!;
  return {
    el,
    trigger: root.querySelector<HTMLButtonElement>("button")!,
    popup: root.querySelector<HTMLElement>("[popover]")!,
    list: root.querySelector<HTMLElement>('[role="listbox"]')!,
  };
}

function printers(count: number): ComboboxOption[] {
  return Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(2, "0");
    return { value: number, label: `Printer ${number}` };
  });
}

test("starting a search from the trigger shows and highlights the first match", async () => {
  const { trigger, popup, list } = await picker(
    '<wt-combobox label="Printer" search="always" value="30"></wt-combobox>',
    printers(30),
  );
  trigger.focus();
  await userEvent.keyboard("p");
  const search = popup.querySelector<HTMLInputElement>("input")!;
  const first = list.querySelector('[role="option"]')!;
  expect(search.value).toBe("p");
  expect(first.textContent?.trim()).toBe("Printer 01");
  expect(search.getAttribute("aria-activedescendant")).toBe(first.id);
  expect(first.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    list.getBoundingClientRect().top,
  );
  expect(first.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    list.getBoundingClientRect().bottom,
  );
});

test("a list refreshed above the printer field stays there when one result could fit below", async () => {
  const { el, trigger, popup } = await picker(
    '<wt-combobox label="Printer" search="always"></wt-combobox>',
    printers(20),
  );
  el.style.cssText = "position: fixed; bottom: 180px; left: 20px; width: 240px";
  await userEvent.click(trigger);
  const field = trigger.getBoundingClientRect();
  expect(popup.getBoundingClientRect().bottom).toBeLessThanOrEqual(field.top);
  el.options = [{ value: "office", label: "Office printer" }];
  await el.updateComplete;
  await expect
    .element(page.getByRole("option", { name: "Office printer" }), { timeout: 500 })
    .toBeVisible();
  const filtered = popup.getBoundingClientRect();
  expect(filtered.height).toBeLessThan(innerHeight - field.bottom - 8);
  expect(filtered.bottom).toBeLessThanOrEqual(field.top);
});

test("filtering a list below the printer field keeps the first result beside the field", async () => {
  const { el, trigger, popup } = await picker(
    '<wt-combobox label="Printer" search="always"></wt-combobox>',
    printers(30),
  );
  el.style.cssText = "position: fixed; top: 24px; left: 20px; width: 240px";
  await userEvent.click(trigger);
  const field = trigger.getBoundingClientRect();
  expect(popup.getBoundingClientRect().top).toBeCloseTo(field.bottom, 0);
  await userEvent.fill(popup.querySelector("input")!, "Printer 30");
  await expect
    .element(page.getByRole("option", { name: "Printer 30" }), { timeout: 500 })
    .toBeVisible();
  expect(popup.getBoundingClientRect().top).toBeCloseTo(field.bottom, 0);
});

test("turning on stable width reserves room for an existing long printer name", async () => {
  const { el, trigger } = await picker(
    '<wt-combobox label="Printer" value="bar" style="display: inline-block"></wt-combobox>',
    [
      { value: "bar", label: "Bar" },
      { value: "terrace", label: "Downstairs terrace receipt printer by the back door" },
    ],
  );
  const narrowWidth = trigger.getBoundingClientRect().width;
  el.stableWidth = true;
  await el.updateComplete;
  const reservedWidth = trigger.getBoundingClientRect().width;
  expect(reservedWidth).toBeGreaterThan(narrowWidth);
  el.value = "terrace";
  await el.updateComplete;
  expect(trigger.getBoundingClientRect().width).toBe(reservedWidth);
});

test("a printer with paper details lines up with a chosen printer that has no details", async () => {
  const { trigger, list } = await picker(
    '<wt-combobox label="Printer" value="bar"></wt-combobox>',
    [
      { value: "bar", label: "Bar" },
      { value: "office", label: "Office", trailing: "A4" },
    ],
  );
  await userEvent.click(trigger);
  const chosenLabel = list.querySelector('[aria-selected="true"] .option-label')!;
  const otherDetail = list.querySelector(".option-trailing")!;
  expect(chosenLabel.textContent).toBe("Bar");
  expect(otherDetail.textContent).toBe("A4");
  expect(otherDetail.getBoundingClientRect().right).toBeCloseTo(
    chosenLabel.getBoundingClientRect().right,
    0,
  );
});

test("a multiple-choice field includes the details of its sole selected option", async () => {
  const { el, trigger } = await picker('<wt-combobox label="Printers" multiple></wt-combobox>', [
    { value: "bar", label: "Bar", trailing: "80 mm" },
    { value: "office", label: "Office", trailing: "A4" },
  ]);
  el.values = ["bar"];
  await el.updateComplete;
  expect(trigger.textContent).toContain("80 mm");
  await expect.element(trigger, { timeout: 500 }).toHaveAccessibleName("Printers Bar 80 mm");
});

test("the printer pickup field reads its supplied summary when both roles are selected", async () => {
  const { el, trigger } = await picker(
    '<wt-combobox label="Pickup roles" multiple show-empty-option></wt-combobox>',
    [
      { value: "", label: "None" },
      { value: "receipt", label: "Receipt printer" },
      { value: "payment_slip", label: "Payment slip printer" },
    ],
  );
  el.values = ["receipt", "payment_slip"];
  el.selectedValuesLabel = "Receipt and payment slip";
  await el.updateComplete;
  expect(trigger.querySelector('[part="value"]')?.textContent?.trim()).toBe(
    "Receipt and payment slip",
  );
  await expect
    .element(trigger, { timeout: 500 })
    .toHaveAccessibleName("Pickup roles Receipt and payment slip");
});

test("a named option icon is exposed as an image", async () => {
  const { trigger } = await picker('<wt-combobox label="Station"></wt-combobox>', [
    { value: "bar", label: "Bar", icon: "check", iconLabel: "Default station" },
    { value: "terrace", label: "Terrace", icon: "check" },
  ]);
  await userEvent.click(trigger);
  expect(page.getByRole("img").elements()).toHaveLength(1);
  await expect
    .element(page.getByRole("img", { name: "Default station" }), { timeout: 500 })
    .toBeVisible();
  await expect
    .element(page.getByRole("option", { name: "Terrace" }), { timeout: 500 })
    .toBeVisible();
});
