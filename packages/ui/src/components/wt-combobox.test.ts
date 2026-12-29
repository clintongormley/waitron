import { afterEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, emulateForcedColours, host, mount, mountInShadowRoot } from "../test-helpers.js";
import "./wt-combobox.js";
import {
  DROPDOWN_ICONS,
  SEARCH_THRESHOLD,
  type ComboboxOption,
  type WtCombobox,
} from "./wt-combobox.js";
import { registerIcons } from "./wt-icon.js";
import { fontSizes } from "@waitron/ui-core/theme";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import "./wt-dialog.js";
import type { WtDialog } from "./wt-dialog.js";
import "./wt-input.js";
import { mountThemed } from "../a11y-helpers.js";
import { focusFirstInvalid } from "../interactive.js";
import { submitOnEnter } from "../submit-on-enter.js";
import { leastName } from "./wt-combobox-value-line.js";
import { searchListWords } from "../i18n/search.js";

test("the dropdown chevron paints wide enough to read", async () => {
  registerIcons({ "test-dropdown-chevron": DROPDOWN_ICONS["chevron-down"]! });
  const icon = await mount('<wt-icon name="test-dropdown-chevron" size="lg"></wt-icon>');
  const path = icon.shadowRoot!.querySelector("path")!;
  expect(path.getBoundingClientRect().width).toBeGreaterThanOrEqual(13);
});

test("names and draws the picked icon in the trigger and option", async () => {
  registerIcons({ "test-station": "M1 1H15V15H1Z" });
  const { el, trigger } = await mountCombobox(`<wt-combobox label="Show"></wt-combobox>`);
  el.options = [
    { value: "station", label: "Bar", icon: "test-station", iconLabel: "Prep station" },
  ];
  el.value = "station";
  await el.updateComplete;
  expect(trigger.querySelector('wt-icon[name="test-station"]')).not.toBeNull();
  await expect.element(trigger).toHaveAccessibleName(/Prep station.*Bar/);
  trigger.click();
  await el.updateComplete;
  await expect
    .element(el.shadowRoot!.querySelector<HTMLElement>('[role="option"]')!)
    .toHaveAccessibleName(/Prep station.*Bar/);
});

test("can put an icon after its label in the trigger and option", async () => {
  registerIcons({ "test-station": "M1 1H15V15H1Z" });
  const { el, trigger } = await mountCombobox(`<wt-combobox label="Show"></wt-combobox>`);
  el.options = [
    {
      value: "station",
      label: "Bar",
      icon: "test-station",
      iconLabel: "Prep station",
      iconPosition: "end",
    },
  ];
  el.value = "station";
  await el.updateComplete;
  const label = trigger.querySelector<HTMLElement>(".value")!;
  const icon = trigger.querySelector<HTMLElement>(".icon")!;
  expect(icon.getBoundingClientRect().left).toBeGreaterThanOrEqual(
    label.getBoundingClientRect().right,
  );
  await expect.element(trigger).toHaveAccessibleName(/Bar.*Prep station/);
  trigger.click();
  await el.updateComplete;
  const option = el.shadowRoot!.querySelector<HTMLElement>('[role="option"]')!;
  expect(
    option.querySelector(".option-label")!.compareDocumentPosition(option.querySelector(".icon")!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await expect.element(option).toHaveAccessibleName(/Bar.*Prep station/);
});

test("shows an option's trailing detail in its row and the selected field", async () => {
  const { el, trigger } = await mountCombobox('<wt-combobox label="Card machine"></wt-combobox>');
  el.options = [{ value: "terrace", label: "Terrace terminal", trailing: "SumUp" }];
  el.value = "terrace";
  await el.updateComplete;
  await expect.element(trigger).toHaveAccessibleName(/Terrace terminal.*SumUp/);
  expect(trigger.textContent).toContain("SumUp");
  await userEvent.click(trigger);
  const option = el.shadowRoot!.querySelector<HTMLElement>('[role="option"]')!;
  await expect.element(option).toHaveAccessibleName("Terrace terminal SumUp");
  expect(option.part.contains("selected-option")).toBe(true);
  const detail = option.querySelector<HTMLElement>(".option-trailing")!;
  expect(detail.getBoundingClientRect().left).toBeGreaterThanOrEqual(
    option.querySelector(".option-label")!.getBoundingClientRect().right,
  );
});

test("the closed field gives its chevron a larger slot", async () => {
  const { el } = await mountCombobox();
  const chevron = el.shadowRoot!.querySelector<HTMLElement>(".chevron")!;
  expect(chevron.getBoundingClientRect().width).toBeGreaterThanOrEqual(18);
});

test("a narrow field keeps enough value room beside the larger chevron", async () => {
  const { el } = await mountCombobox();
  el.style.width = "205px";
  const value = el.shadowRoot!.querySelector<HTMLElement>(".value")!;
  expect(value.clientWidth).toBeGreaterThanOrEqual(159);
});

test.each(["placeholder", "chosen label"])(
  "a long %s is cut inside a grid column instead of widening it",
  async (shown) => {
    const long = "Close for today starts with this station chosen, whatever the screen width";
    const el = (await mount(
      `<wt-combobox label="Station" ${shown === "placeholder" ? `hint="${long}"` : ""}></wt-combobox>`,
    )) as WtCombobox;
    if (shown === "chosen label") {
      el.options = [{ value: "a", label: long }];
      el.value = "a";
      await el.updateComplete;
    }
    host.style.display = "grid";
    host.style.width = "200px";
    const value = el.shadowRoot!.querySelector<HTMLElement>(".value")!;
    expect(value.textContent).toBe(long);
    expect(el.getBoundingClientRect().width).toBeLessThanOrEqual(200);
    expect(value.scrollWidth).toBeGreaterThan(value.clientWidth);
  },
);

const pageLanguage = document.documentElement.lang;
afterEach(() => {
  cleanup();
  document.documentElement.lang = pageLanguage;
});

async function mountCombobox(html = '<wt-combobox label="Dietary tags"></wt-combobox>') {
  const el = (await mount(html)) as WtCombobox;
  const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!;
  const popup = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  return { el, trigger, popup };
}

test("sorts labels within groups while keeping empty and fixed anchors", async () => {
  const options: ComboboxOption[] = [
    { value: "", label: "Use default", group: "One" },
    { value: "z", label: "Zulu", group: "One" },
    { value: "a", label: "Alpha", group: "One", disabled: true },
    { value: "fixed", label: "Middle", group: "One", fixed: true },
    { value: "d", label: "Delta", group: "One" },
    { value: "b", label: "Beta", group: "One" },
    { value: "action", label: "Add", group: "One", action: true },
    { value: "s", label: "Sierra", group: "Two" },
    { value: "c", label: "Charlie", group: "Two" },
  ];
  const original = [...options];
  const el = await mountWith('<wt-combobox label="Choices"></wt-combobox>', options);
  expect(optionRows(el).map((row) => row.textContent!.trim())).toEqual([
    "Use default",
    "Alpha",
    "Zulu",
    "Middle",
    "Beta",
    "Delta",
    "Add",
    "Charlie",
    "Sierra",
  ]);
  expect(options).toEqual(original);
  el.preserveOrder = true;
  await el.updateComplete;
  expect(optionRows(el).map((row) => row.textContent!.trim())).toEqual(
    original.map((o) => o.label),
  );
});

test("reorders in the live page language while keeping the active option", async () => {
  document.documentElement.lang = "en";
  const el = await mountWith('<wt-combobox label="Choices" search="never"></wt-combobox>', [
    { value: "enye", label: "Ñoquis" },
    { value: "n", label: "Nuez" },
  ]);
  const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!;
  trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(activeRowText(el, listbox(el))).toBe("Ñoquis");
  document.documentElement.lang = "es";
  await expect
    .poll(() => optionRows(el).map((row) => row.textContent!.trim()))
    .toEqual(["Nuez", "Ñoquis"]);
  expect(activeRowText(el, listbox(el))).toBe("Ñoquis");
  await userEvent.keyboard("{Enter}");
  expect(el.value).toBe("enye");
});

test("a list opened from the keyboard draws no ring of its own inside the panel's edge", async () => {
  const el = await mountWith('<wt-combobox label="Printer" search="never"></wt-combobox>', [
    { value: "bar", label: "Bar printer" },
    { value: "office", label: "Office printer" },
  ]);
  const { field, trigger } = fieldParts(el);
  const previous = document.createElement("button");
  host.prepend(previous);
  previous.focus();
  await userEvent.tab();
  expect(el.shadowRoot!.activeElement).toBe(trigger);
  expect(getComputedStyle(field).outlineStyle).toBe("solid");
  await userEvent.keyboard("{ArrowDown}");
  const list = listbox(el);
  expect(list.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(field).outlineStyle).toBe("none");
  expect(getComputedStyle(list).outlineStyle).toBe("none");
  const active = el.shadowRoot!.querySelector<HTMLElement>(".option.active")!;
  expect(getComputedStyle(active).outlineStyle).not.toBe("none");
  await userEvent.keyboard("{Escape}");
  expect(el.shadowRoot!.activeElement).toBe(trigger);
  expect(getComputedStyle(field).outlineStyle).toBe("solid");
});

test("a boxed dropdown takes keyboard focus with its border alone", async () => {
  const el = await mountWith(
    '<wt-combobox label="Paper" variant="boxed" search="never"></wt-combobox>',
  );
  const previous = document.createElement("button");
  host.prepend(previous);
  previous.focus();
  await userEvent.tab();
  const { field, trigger } = fieldParts(el);
  expect(el.shadowRoot!.activeElement).toBe(trigger);
  expect(getComputedStyle(field).borderBottomWidth).toBe("2px");
  expect(getComputedStyle(field).outlineStyle).toBe("none");
});

test("a list opened from the keyboard keeps its ring in a contrast theme", async () => {
  await emulateForcedColours("active");
  try {
    const el = await mountWith('<wt-combobox label="Printer" search="never"></wt-combobox>', [
      { value: "bar", label: "Bar printer" },
      { value: "office", label: "Office printer" },
    ]);
    el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.focus();
    await userEvent.keyboard("{ArrowDown}");
    const list = listbox(el);
    expect(list.matches(":focus-visible")).toBe(true);
    expect(getComputedStyle(list).outlineStyle).not.toBe("none");
  } finally {
    await emulateForcedColours(null);
  }
});

test("closed typeahead and equal-ranked search use the label order", async () => {
  const el = await mountWith('<wt-combobox label="Choices" search="never"></wt-combobox>', [
    { value: "two", label: "Berry 2" },
    { value: "one", label: "Berry 1" },
  ]);
  el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.focus();
  await userEvent.keyboard("b");
  expect(el.value).toBe("one");
  el.search = "always";
  await el.updateComplete;
  await userEvent.keyboard("b");
  await el.updateComplete;
  expect(optionRows(el).map((row) => row.textContent!.trim())).toEqual(["Berry 1", "Berry 2"]);
});

test("renders its label", async () => {
  const { el } = await mountCombobox();
  expect(el.shadowRoot!.querySelector("label")?.textContent?.trim()).toBe("Dietary tags");
});

test("associates the visible label with the trigger, so clicking the label opens the panel", async () => {
  const { el, trigger, popup } = await mountCombobox();
  const label = el.shadowRoot!.querySelector("label")!;
  expect(trigger.id).toMatch(/^wt-combobox-trigger-\d+$/);
  expect(label.htmlFor).toBe(trigger.id);
  await userEvent.click(label);
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(true));
});

test("a named combobox uses that semantic name for the trigger's id and name attribute", async () => {
  const { el, trigger } = await mountCombobox(
    '<wt-combobox label="Dietary tags" name="tags"></wt-combobox>',
  );
  expect(trigger.id).toBe("tags");
  expect(trigger.getAttribute("name")).toBe("tags");
  expect(el.shadowRoot!.querySelector("label")!.htmlFor).toBe("tags");
});

test("falls back to a forwarded aria-label when there is no visible label", async () => {
  const el = await mountWith('<wt-combobox aria-label="Dietary tags"></wt-combobox>');
  el.value = "vegan";
  await el.updateComplete;
  const trigger = el.shadowRoot!.querySelector(".trigger")!;
  await expect.element(page.elementLocator(trigger)).toHaveAccessibleName("Dietary tags Vegan");
  // The panel's search box takes the same fallback, so it is not left called just "Search".
  expect(el.shadowRoot!.querySelector(".search")!.getAttribute("aria-label")).toBe("Dietary tags");
});

test("the panel's search box asks the browser not to fill it", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  expect(el.shadowRoot!.querySelector(".search")!.getAttribute("autocomplete")).toBe("off");
});

test("a visible label takes precedence over a forwarded aria-label", async () => {
  const el = await mountWith(
    '<wt-combobox label="Dietary tags" aria-label="Ignored"></wt-combobox>',
  );
  el.value = "vegan";
  await el.updateComplete;
  const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!;
  await expect.element(page.elementLocator(trigger)).toHaveAccessibleName("Dietary tags Vegan");
  await userEvent.click(trigger);
  expect(el.shadowRoot!.querySelector(".search")!.getAttribute("aria-label")).toBe("Dietary tags");
});

test("opens the panel on trigger click and reflects aria-expanded", async () => {
  const { trigger, popup } = await mountCombobox();
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
  expect(popup.matches(":popover-open")).toBe(true);
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
});

test("closes on Escape and returns focus to the trigger", async () => {
  const { el, trigger, popup } = await mountCombobox();
  await userEvent.click(trigger);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(false));
  expect(el.shadowRoot!.activeElement).toBe(trigger);
});

test("positions the popup against the trigger before the first painted frame", async () => {
  const { trigger, popup } = await mountCombobox();
  const firstFrame = new Promise<DOMRect>((resolve) => {
    trigger.addEventListener(
      "click",
      () => requestAnimationFrame(() => resolve(popup.getBoundingClientRect())),
      { once: true },
    );
  });
  await userEvent.click(trigger);
  const bounds = await firstFrame;
  const anchor = trigger.getBoundingClientRect();
  expect(bounds.top).toBeCloseTo(anchor.bottom, 0);
  expect(bounds.left).toBeCloseTo(anchor.left, 0);
});

test("does not open when disabled", async () => {
  const { trigger, popup } = await mountCombobox(
    '<wt-combobox label="Dietary tags" disabled></wt-combobox>',
  );
  await userEvent.click(trigger, { force: true });
  expect(popup.matches(":popover-open")).toBe(false);
});

test("meets the tap target and paints from the theme tokens", async () => {
  const { el, trigger } = await mountCombobox();
  host.style.setProperty("--wt-tap-min", "52px");
  host.style.setProperty("--wt-color-field-fill", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-field-underline", "rgb(4, 5, 6)");
  expect(trigger.getBoundingClientRect().height).toBeGreaterThanOrEqual(52);
  const field = el.shadowRoot!.querySelector(".field")!;
  expect(getComputedStyle(field).backgroundColor).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(field).boxShadow).toBe("rgb(4, 5, 6) 0px -1px 0px 0px inset");
  expect(getComputedStyle(trigger).borderStyle).toBe("none");
});

const TAGS = [
  { value: "gluten-free", label: "Gluten-free" },
  { value: "vegan", label: "Vegan" },
  { value: "vegetarian", label: "Vegetarian" },
];

async function mountWithOptions() {
  const mounted = await mountCombobox();
  mounted.el.options = TAGS;
  await mounted.el.updateComplete;
  return mounted;
}

test("an option row paints the page-background token on hover", async () => {
  const { el, trigger } = await mountWithOptions();
  // --wt-color-surface-raised equals the panel's own white in the light theme, so it would be
  // invisible there.
  host.style.setProperty("--wt-color-bg", "rgb(4, 5, 6)");
  await userEvent.click(trigger);
  const option = el.shadowRoot!.querySelector<HTMLElement>(".option")!;
  expect(getComputedStyle(option).backgroundColor).not.toBe("rgb(4, 5, 6)");
  await userEvent.hover(option);
  expect(getComputedStyle(option).backgroundColor).toBe("rgb(4, 5, 6)");
});

test("lists every option when the panel opens", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const rows = el.shadowRoot!.querySelectorAll('[role="option"]');
  expect([...rows].map((row) => row.textContent?.trim())).toEqual([
    "Gluten-free",
    "Vegan",
    "Vegetarian",
  ]);
});

test("filters the option list as the search box is typed into", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.type(search, "veg");
  const rows = el.shadowRoot!.querySelectorAll('[role="option"]');
  expect([...rows].map((row) => row.textContent?.trim())).toEqual(["Vegan", "Vegetarian"]);
});

const DRINKS: ComboboxOption[] = [
  { value: "virgin", label: "Virgin Mary" },
  { value: "ginger", label: "Ginger Ale" },
  { value: "tonic-gin", label: "Tonic Gin" },
  { value: "gin-tonic", label: "Gin & Tónic" },
  { value: "gin", label: "Gin" },
];

function optionLabels(el: WtCombobox): (string | undefined)[] {
  return [...el.shadowRoot!.querySelectorAll('[role="option"]')].map((row) =>
    row.textContent?.trim(),
  );
}

async function openSearch(options: ComboboxOption[]) {
  const el = await mountWith('<wt-combobox label="Drinks"></wt-combobox>', options);
  await userEvent.click(fieldParts(el).trigger);
  return { el, search: el.shadowRoot!.querySelector<HTMLInputElement>(".search")! };
}

test("the search finds every word in any order and lists the closest first", async () => {
  const { el, search } = await openSearch(DRINKS);
  await userEvent.type(search, "gin");
  expect(optionLabels(el)).toEqual([
    "Gin",
    "Gin & Tónic",
    "Tonic Gin",
    "Ginger Ale",
    "Virgin Mary",
  ]);
  await userEvent.clear(search);
  await userEvent.type(search, "tonic gin");
  expect(optionLabels(el)).toEqual(["Gin & Tónic", "Tonic Gin"]);
});

const PRINTERS: ComboboxOption[] = [
  { value: "bar", label: "Bar", trailing: "80 mm · switched off" },
  { value: "office", label: "Office", trailing: "A4" },
  { value: "kitchen", label: "Kitchen", trailing: "80 mm" },
];

function rowNames(el: WtCombobox): (string | undefined)[] {
  return [...el.shadowRoot!.querySelectorAll('[role="option"] .option-label')].map((label) =>
    label.textContent?.trim(),
  );
}

test("a search also finds an option by its trailing text, with words split between the two", async () => {
  const { el, search } = await openSearch(PRINTERS);
  await userEvent.type(search, "a4");
  expect(rowNames(el)).toEqual(["Office"]);
  await userEvent.clear(search);
  await userEvent.type(search, "office a4");
  expect(rowNames(el)).toEqual(["Office"]);
  await userEvent.clear(search);
  await userEvent.type(search, "80 mm");
  // Ranked as any search: the shorter text is the closer match.
  expect(rowNames(el)).toEqual(["Kitchen", "Bar"]);
});

test("an option whose label matches comes before one matched only by its trailing text", async () => {
  const { el, search } = await openSearch(PRINTERS);
  // "Bar"'s trailing holds "off" as a whole word, a closer match than the start of "Office".
  await userEvent.type(search, "off");
  expect(rowNames(el)).toEqual(["Office", "Bar"]);
});

test("a trailing space finishes the word", async () => {
  const { el, search } = await openSearch(DRINKS);
  await userEvent.type(search, "gin ");
  expect(optionLabels(el)).toEqual(["Gin", "Gin & Tónic", "Tonic Gin"]);
});

test("a search of only punctuation lists nothing", async () => {
  const { el, search } = await openSearch(DRINKS);
  await userEvent.type(search, "&");
  expect(optionLabels(el)).toEqual([]);
});

test("a search of only spaces is no search", async () => {
  const { el, search } = await openSearch(DRINKS);
  await userEvent.type(search, "  ");
  expect(optionLabels(el)).toEqual([
    "Gin",
    "Gin & Tónic",
    "Ginger Ale",
    "Tonic Gin",
    "Virgin Mary",
  ]);
});

test("matches are ranked within each group, and the groups keep their order", async () => {
  const { el, search } = await openSearch([
    { value: "pink", label: "Pink Gin", group: "A" },
    { value: "fizz", label: "Gin Fizz", group: "A" },
    { value: "tonic", label: "Tonic" },
    { value: "ginger", label: "Ginger", group: "B" },
    { value: "gin", label: "Gin", group: "B" },
  ]);
  await userEvent.type(search, "gin");
  const groups = [...el.shadowRoot!.querySelectorAll<HTMLElement>('[role="group"]')];
  expect(
    groups.map((group) => [
      el.shadowRoot!.getElementById(group.getAttribute("aria-labelledby")!)!.textContent!.trim(),
      ...[...group.querySelectorAll('[role="option"]')].map((row) => row.textContent!.trim()),
    ]),
  ).toEqual([
    ["A", "Gin Fizz", "Pink Gin"],
    ["B", "Gin", "Ginger"],
  ]);
});

test("the add row is not offered for a label that differs only in accents or capitals", async () => {
  const { el, search } = await openSearch([{ value: "cafe", label: "Café" }]);
  el.allowAdd = true;
  await el.updateComplete;
  await userEvent.type(search, "CAFE");
  expect(el.shadowRoot!.querySelector(".add")).toBeNull();
  await userEvent.type(search, "s");
  expect(el.shadowRoot!.querySelector(".add")).not.toBeNull();
});

test("the search and the add row follow an option's new label, even on the same option object", async () => {
  const coffeeOption: ComboboxOption = { value: "cafe", label: "Café" };
  const { el, search } = await openSearch([coffeeOption, { value: "te", label: "Té" }]);
  el.allowAdd = true;
  await el.updateComplete;
  await userEvent.type(search, "cafe");
  expect(optionLabels(el)).toEqual(["Café"]);
  expect(el.shadowRoot!.querySelector(".add")).toBeNull();
  coffeeOption.label = "Cortado";
  el.options = [...el.options];
  await el.updateComplete;
  expect(optionLabels(el)).toEqual(["Add 'cafe'"]);
  await userEvent.clear(search);
  await userEvent.type(search, "CORTADO");
  expect(optionLabels(el)).toEqual(["Cortado"]);
  expect(el.shadowRoot!.querySelector(".add")).toBeNull();
});

test("filtering is case-insensitive", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.type(search, "VEG");
  expect(el.shadowRoot!.querySelectorAll('[role="option"]')).toHaveLength(2);
});

test("shows noResultsLabel when nothing matches and allowAdd is off", async () => {
  const { el, trigger } = await mountWithOptions();
  el.noResultsLabel = "Nothing found";
  await el.updateComplete;
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.type(search, "zzz");
  expect(el.shadowRoot!.querySelector(".empty")?.textContent).toBe("Nothing found");
  expect(el.shadowRoot!.querySelectorAll('[role="option"]')).toHaveLength(0);
});

test.each(["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "on a %s page with no words passed, searches in that language",
  async (lang) => {
    const words = searchListWords(lang);
    expect(words).not.toEqual(searchListWords("en"));
    document.documentElement.lang = lang;
    const { el, trigger } = await mountWithOptions();
    await userEvent.click(trigger);
    const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
    expect(search.placeholder).toBe(words.search);
    await userEvent.type(search, "zzz");
    expect(el.shadowRoot!.querySelector(".empty")?.textContent).toBe(words.noResults);
  },
);

test("an open list's search words follow the page language when it changes", async () => {
  document.documentElement.lang = "en";
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  expect(search.placeholder).toBe(searchListWords("en").search);
  document.documentElement.lang = "es-ES";
  await expect.poll(() => search.placeholder).toBe(searchListWords("es-ES").search);
  await userEvent.type(search, "zzz");
  expect(el.shadowRoot!.querySelector(".empty")?.textContent).toBe(
    searchListWords("es-ES").noResults,
  );
});

test("an unnamed list's search box is called by the page language's search word", async () => {
  document.documentElement.lang = "es-ES";
  const el = await mountWith("<wt-combobox></wt-combobox>");
  await userEvent.click(el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!);
  expect(el.shadowRoot!.querySelector(".search")!.getAttribute("aria-label")).toBe(
    searchListWords("es-ES").search,
  );
});

test("a caller's own search words win over the page language", async () => {
  document.documentElement.lang = "es-ES";
  const { el, trigger } = await mountWithOptions();
  el.searchPlaceholder = "Find a tag";
  el.noResultsLabel = "Nothing found";
  await el.updateComplete;
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  expect(search.placeholder).toBe("Find a tag");
  await userEvent.type(search, "zzz");
  expect(el.shadowRoot!.querySelector(".empty")?.textContent).toBe("Nothing found");
});

test("focuses the search box on open, and Escape returns focus to the trigger from there", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  expect(el.shadowRoot!.activeElement).toBe(search);
  await userEvent.type(search, "veg");
  await userEvent.keyboard("{Escape}");
  expect(el.shadowRoot!.activeElement).toBe(trigger);
});

test("resets the search box each time the panel is reopened", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.type(search, "veg");
  await userEvent.keyboard("{Escape}");
  await userEvent.click(trigger);
  expect(el.shadowRoot!.querySelector<HTMLInputElement>(".search")!.value).toBe("");
  expect(el.shadowRoot!.querySelectorAll('[role="option"]')).toHaveLength(3);
});

test("arrow keys move the active option, reflected in aria-activedescendant", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  search.focus();
  await userEvent.keyboard("{ArrowDown}");
  const rows = el.shadowRoot!.querySelectorAll('[role="option"]');
  expect(search.getAttribute("aria-activedescendant")).toBe(rows[0].id);
  expect(rows[0].classList.contains("active")).toBe(true);
  await userEvent.keyboard("{ArrowDown}");
  expect(search.getAttribute("aria-activedescendant")).toBe(rows[1].id);
  await userEvent.keyboard("{ArrowUp}");
  expect(search.getAttribute("aria-activedescendant")).toBe(rows[0].id);
});

test("ArrowUp with no row active goes to the last row, and the arrows wrap at both ends", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  search.focus();
  const active = () =>
    [...el.shadowRoot!.querySelectorAll('[role="option"]')].map((row) =>
      row.classList.contains("active"),
    );
  await userEvent.keyboard("{ArrowUp}");
  expect(active()).toEqual([false, false, true]);
  await userEvent.keyboard("{End}");
  expect(active()).toEqual([false, false, true]);
  await userEvent.keyboard("{ArrowDown}");
  expect(active()).toEqual([true, false, false]);
  await userEvent.keyboard("{ArrowUp}");
  expect(active()).toEqual([false, false, true]);
});

test("Home and End jump to the first and last option", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  search.focus();
  await userEvent.keyboard("{End}");
  const rows = el.shadowRoot!.querySelectorAll('[role="option"]');
  expect(rows[rows.length - 1].classList.contains("active")).toBe(true);
  await userEvent.keyboard("{Home}");
  expect(el.shadowRoot!.querySelectorAll('[role="option"]')[0].classList.contains("active")).toBe(
    true,
  );
});

test("typing resets the active row to the first match", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.type(search, "veg");
  expect(el.shadowRoot!.querySelectorAll('[role="option"]')[0].classList.contains("active")).toBe(
    true,
  );
});

test("the search input carries combobox ARIA wiring", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  expect(search.getAttribute("role")).toBe("combobox");
  expect(search.getAttribute("aria-expanded")).toBe("true");
  expect(search.getAttribute("aria-controls")).toBe(
    el.shadowRoot!.querySelector('[role="listbox"]')!.id,
  );
});

test("clicking an option selects it, closes the panel, and emits wt-change (single-select)", async () => {
  const { el, trigger, popup } = await mountWithOptions();
  let received: string | undefined;
  el.addEventListener("wt-change", (e) => {
    received = (e as CustomEvent<{ value: string }>).detail.value;
  });
  await userEvent.click(trigger);
  await userEvent.click(el.shadowRoot!.querySelectorAll('[role="option"]')[1]);
  expect(received).toBe("vegan");
  expect(el.value).toBe("vegan");
  expect(popup.matches(":popover-open")).toBe(false);
  expect(el.shadowRoot!.querySelector(".value")!.textContent?.trim()).toBe("Vegan");
});

test("Enter on the active option selects it", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.keyboard("{ArrowDown}{Enter}");
  expect(el.value).toBe("gluten-free");
  void search;
});

test("shows the placeholder when nothing is selected", async () => {
  const { el } = await mountWithOptions();
  el.placeholder = "Choose a tag";
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".value")!.textContent?.trim()).toBe("Choose a tag");
});

test("multi-select: clicking an option toggles it, keeps the panel open, and emits values", async () => {
  const { el, trigger, popup } = await mountCombobox(
    '<wt-combobox label="Dietary tags" multiple></wt-combobox>',
  );
  el.options = TAGS;
  await el.updateComplete;
  const received: string[][] = [];
  el.addEventListener("wt-change", (e) => {
    received.push((e as CustomEvent<{ values: string[] }>).detail.values);
  });
  await userEvent.click(trigger);
  const rows = el.shadowRoot!.querySelectorAll('[role="option"]');
  await userEvent.click(rows[0]);
  await userEvent.click(rows[1]);
  expect(el.values).toEqual(["gluten-free", "vegan"]);
  expect(received).toEqual([["gluten-free"], ["gluten-free", "vegan"]]);
  expect(popup.matches(":popover-open")).toBe(true);
  await userEvent.click(rows[0]);
  expect(el.values).toEqual(["vegan"]);
});

test("the listbox is aria-multiselectable only in multiple mode", async () => {
  const { el: single, trigger: singleTrigger } = await mountWithOptions();
  await userEvent.click(singleTrigger);
  expect(
    single.shadowRoot!.querySelector('[role="listbox"]')!.getAttribute("aria-multiselectable"),
  ).toBe("false");
  // The open panel is a fixed overlay covering where the second combobox mounts, and would swallow
  // the click below.
  await userEvent.keyboard("{Escape}");

  const { el: multi, trigger: multiTrigger } = await mountCombobox(
    '<wt-combobox label="Dietary tags" multiple></wt-combobox>',
  );
  multi.options = TAGS;
  await multi.updateComplete;
  await userEvent.click(multiTrigger);
  expect(
    multi.shadowRoot!.querySelector('[role="listbox"]')!.getAttribute("aria-multiselectable"),
  ).toBe("true");
});

test("multi-select renders a selection indicator per option reflecting its selected state", async () => {
  const { el, trigger } = await mountCombobox(
    '<wt-combobox label="Dietary tags" multiple></wt-combobox>',
  );
  el.options = TAGS;
  el.values = ["vegan"];
  await el.updateComplete;
  await userEvent.click(trigger);
  const marks = el.shadowRoot!.querySelectorAll<HTMLElement>(".option .check");
  expect([...marks].map((mark) => mark.classList.contains("checked"))).toEqual([
    false,
    true,
    false,
  ]);
});

test("the multi-select indicator is decorative, not a nested interactive control", async () => {
  const { el, trigger } = await mountCombobox(
    '<wt-combobox label="Dietary tags" multiple></wt-combobox>',
  );
  el.options = TAGS;
  await el.updateComplete;
  await userEvent.click(trigger);
  expect(el.shadowRoot!.querySelectorAll('.option input, .option [role="checkbox"]')).toHaveLength(
    0,
  );
  const mark = el.shadowRoot!.querySelector<HTMLElement>(".option .check")!;
  expect(mark.getAttribute("aria-hidden")).toBe("true");
  expect(mark.hasAttribute("tabindex")).toBe(false);
});

test("fits whole picked names in list order and restores them as the field gets wider", async () => {
  document.documentElement.lang = "en-GB";
  const { el } = await mountCombobox(
    '<wt-combobox label="Roles" multiple show-empty-option></wt-combobox>',
  );
  const { value } = fieldParts(el);
  el.style.width = "190px";
  el.options = [
    { value: "", label: "Everyone" },
    { value: "supervisor", label: "Supervisor for all dining rooms" },
    { value: "staff", label: "Staff", disabled: true },
    { value: "manager", label: "Floor manager", valueLabel: "Manager" },
  ];
  el.values = ["supervisor", "", "staff", "manager"];
  await el.updateComplete;
  await expect.poll(() => value.textContent?.trim()).toBe("Manager, Staff +1");
  expect(value.scrollWidth).toBe(value.clientWidth);

  el.style.width = "440px";
  await expect
    .poll(() => value.textContent?.trim())
    .toBe("Manager, Staff, Supervisor for all dining rooms");

  el.values = ["staff"];
  await el.updateComplete;
  expect(value.textContent?.trim()).toBe("Staff");

  el.values = [];
  await el.updateComplete;
  expect(value.textContent?.trim()).toBe("Everyone");
});

test("the picked names give a field its width when it sits between other controls", async () => {
  const outer = await mount(
    '<div style="width: 440px"><wt-combobox multiple style="display: inline-block"></wt-combobox></div>',
  );
  const el = outer.querySelector<WtCombobox>("wt-combobox")!;
  el.options = TAGS;
  el.values = ["vegetarian", "vegan", "gluten-free"];
  await el.updateComplete;
  const { value } = fieldParts(el);
  expect(value.textContent?.trim()).toBe("Gluten-free, Vegan, Vegetarian");
  outer.style.width = "180px";
  expect(el.getBoundingClientRect().width).toBeLessThanOrEqual(180);
  await expect.poll(() => value.textContent?.trim()).toBe("Gluten-free +2");
});

test("the larger boxed text fits without cutting the last visible name", async () => {
  const { el } = await mountCombobox(
    '<wt-combobox multiple variant="boxed" style="width: 240px; --wt-font-size-lg: var(--wt-font-size-xl)"></wt-combobox>',
  );
  el.options = [
    { value: "alpha", label: "Alpha" },
    { value: "bravo", label: "Bravo" },
    { value: "charlie", label: "Charlie" },
  ];
  el.values = ["alpha", "bravo", "charlie"];
  await el.updateComplete;
  const { value } = fieldParts(el);
  expect(value.textContent?.trim()).toBe("Alpha, Bravo +1");
  expect(value.scrollWidth).toBe(value.clientWidth);
});

test("picked names refit as soon as they change, counting what is picked now", async () => {
  const { el } = await mountCombobox('<wt-combobox multiple style="width: 200px"></wt-combobox>');
  el.options = [
    { value: "ale", label: "Ale" },
    { value: "bun", label: "Bun" },
    { value: "cod", label: "Cod fillet" },
    { value: "zebra", label: "Zebra crossing garden" },
  ];
  el.values = ["ale", "bun", "zebra"];
  await el.updateComplete;
  const { value } = fieldParts(el);
  expect(value.textContent?.trim()).toBe("Ale, Bun +1");
  // The same number of names, the first unchanged.
  el.values = ["ale", "cod", "zebra"];
  await el.updateComplete;
  expect(value.textContent?.trim()).toBe("Ale, Cod fillet +1");
  // Narrow the field until only the first name fits, then keep just the first two of the earlier
  // picks: the count drops at once.
  el.style.width = "110px";
  await expect.poll(() => value.textContent?.trim()).toBe("Ale +2");
  el.values = ["ale", "cod"];
  await el.updateComplete;
  expect(value.textContent?.trim()).toBe("Ale +1");
});

test("a field too narrow for even the first picked name shows only the count", async () => {
  const { el } = await mountCombobox('<wt-combobox multiple style="width: 100px"></wt-combobox>');
  el.options = TAGS;
  el.values = ["vegetarian", "vegan", "gluten-free"];
  await el.updateComplete;
  expect(fieldParts(el).value.textContent?.trim()).toBe("+3");
});

test("searching the open list leaves unchanged picked names alone", async () => {
  const { el, trigger } = await mountCombobox(
    '<wt-combobox multiple style="width: 150px"></wt-combobox>',
  );
  el.options = TAGS;
  el.values = ["vegetarian", "vegan", "gluten-free"];
  await el.updateComplete;
  await userEvent.click(trigger);
  await new Promise<void>((done) =>
    requestAnimationFrame(() => requestAnimationFrame(() => done())),
  );
  const measure = el.shadowRoot!.querySelector(".picked-measure")!;
  const writes = vi.fn();
  const observer = new MutationObserver(writes);
  observer.observe(measure, { childList: true });
  try {
    const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
    search.value = "vegetarian";
    search.dispatchEvent(new Event("input"));
    await el.updateComplete;
    expect(optionRows(el).map((row) => row.textContent?.trim())).toEqual(["Vegetarian"]);
    expect(writes).not.toHaveBeenCalled();
    expect(observer.takeRecords()).toEqual([]);
  } finally {
    observer.disconnect();
  }
});

test("wt-change bubbles and crosses shadow boundaries", async () => {
  const el = (await mountInShadowRoot(
    '<wt-combobox label="Dietary tags"></wt-combobox>',
  )) as WtCombobox;
  el.options = TAGS;
  await el.updateComplete;
  let received: CustomEvent<{ value: string }> | undefined;
  document.addEventListener(
    "wt-change",
    (e) => {
      received = e as CustomEvent<{ value: string }>;
    },
    { once: true },
  );
  // Clicked programmatically: a nested shadow root is outside applyTokens' reach, so the trigger has
  // no box for a real pointer click to land on.
  const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!;
  trigger.click();
  await el.updateComplete;
  el.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')[0].click();
  expect(received?.detail.value).toBe("gluten-free");
});

test("the add row is hidden unless allowAdd is set", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.type(search, "kosher");
  expect(el.shadowRoot!.querySelector(".add")).toBeNull();
});

test("the add row appears for unmatched text once allowAdd is set, and not for an exact match", async () => {
  const { el, trigger } = await mountWithOptions();
  el.allowAdd = true;
  await el.updateComplete;
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.type(search, "kosher");
  expect(el.shadowRoot!.querySelector(".add")?.textContent?.trim()).toBe("Add 'kosher'");
  await userEvent.clear(search);
  await userEvent.type(search, "Vegan");
  expect(el.shadowRoot!.querySelector(".add")).toBeNull();
});

test("the add row replaces noResultsLabel, never shows both", async () => {
  const { el, trigger } = await mountWithOptions();
  el.allowAdd = true;
  await el.updateComplete;
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.type(search, "kosher");
  expect(el.shadowRoot!.querySelector(".empty")).toBeNull();
});

test("activating the add row emits wt-combobox-add with the typed text and never creates the option itself", async () => {
  const { el, trigger } = await mountWithOptions();
  el.allowAdd = true;
  await el.updateComplete;
  let received: string | undefined;
  el.addEventListener("wt-combobox-add", (e) => {
    received = (e as CustomEvent<{ text: string }>).detail.text;
  });
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.type(search, "kosher");
  await userEvent.click(el.shadowRoot!.querySelector(".add")!);
  expect(received).toBe("kosher");
  expect(el.options).toEqual(TAGS);
  expect(el.value).toBe("");
});

test("activating add closes a single-select panel but leaves a multi-select panel open", async () => {
  const single = await mountWithOptions();
  single.el.allowAdd = true;
  await single.el.updateComplete;
  await userEvent.click(single.trigger);
  await userEvent.type(single.el.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "kosher");
  await userEvent.click(single.el.shadowRoot!.querySelector(".add")!);
  expect(single.popup.matches(":popover-open")).toBe(false);

  const multi = await mountCombobox('<wt-combobox label="Dietary tags" multiple></wt-combobox>');
  multi.el.options = TAGS;
  multi.el.allowAdd = true;
  await multi.el.updateComplete;
  await userEvent.click(multi.trigger);
  await userEvent.type(multi.el.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "kosher");
  await userEvent.click(multi.el.shadowRoot!.querySelector(".add")!);
  expect(multi.popup.matches(":popover-open")).toBe(true);
});

test("Enter on the active add row also activates it", async () => {
  const { el, trigger } = await mountWithOptions();
  el.allowAdd = true;
  await el.updateComplete;
  let received: string | undefined;
  el.addEventListener("wt-combobox-add", (e) => {
    received = (e as CustomEvent<{ text: string }>).detail.text;
  });
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.type(search, "kosher");
  await userEvent.keyboard("{End}{Enter}");
  expect(received).toBe("kosher");
});

test.each([
  ["always", 3, false, true],
  ["never", 3, false, false],
  ["auto", 7, false, false],
  ["auto", 8, false, true],
  ["never", 3, true, true],
] as const)(
  "required state follows search=%s, count=%i, allow-add=%s",
  async (search, count, allowAdd, searchable) => {
    const { el, trigger } = await mountCombobox(
      '<wt-combobox label="Dietary tags" required></wt-combobox>',
    );
    el.search = search;
    el.allowAdd = allowAdd;
    el.options = Array.from({ length: count }, (_, i) => ({
      value: String(i),
      label: `Choice ${i}`,
    }));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-required]")?.textContent).toBe("*");
    await userEvent.click(trigger);
    const input = el.shadowRoot!.querySelector(".search");
    const list = el.shadowRoot!.querySelector('[role="listbox"]')!;
    expect(input !== null).toBe(searchable);
    expect(list.getAttribute("aria-required")).toBe(searchable ? null : "true");
    if (input) expect(input.getAttribute("aria-required")).toBe("true");
    el.required = false;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-required]")).toBeNull();
    expect(list.getAttribute("aria-required")).toBe(searchable ? null : "false");
    if (input) expect(input.getAttribute("aria-required")).toBe("false");
  },
);

test("links explanatory error text to the trigger and sets aria-invalid", async () => {
  const { el } = await mountCombobox(
    '<wt-combobox label="Dietary tags" error="Choose at least one tag"></wt-combobox>',
  );
  const trigger = el.shadowRoot!.querySelector(".trigger")!;
  const error = el.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  expect(trigger.getAttribute("aria-invalid")).toBe("true");
  expect(trigger.getAttribute("aria-describedby")).toBe(error.id);
  expect(error.textContent).toBe("Choose at least one tag");
});

test("exposes its error text as the error part, so a screen can line it up with its own fields", async () => {
  const { el } = await mountCombobox(
    '<wt-combobox label="Dietary tags" error="Choose at least one tag"></wt-combobox>',
  );
  expect(el.shadowRoot!.querySelector('[part="error"]')!.textContent).toBe(
    "Choose at least one tag",
  );
});

test.each(["light", "dark"] as const)(
  "exposes its arrow as the chevron part, so one screen can size and colour it without changing the others (%s theme)",
  async (theme) => {
    const el = (await mountThemed(
      '<wt-combobox label="Printer"></wt-combobox><wt-combobox label="Language" data-sized></wt-combobox>',
      theme,
    )) as WtCombobox;
    const style = document.createElement("style");
    style.textContent =
      "wt-combobox[data-sized]::part(chevron) { width: 16px; height: 16px; color: rgb(1, 2, 3); }";
    host.appendChild(style);
    const sized = host.querySelector<WtCombobox>("wt-combobox[data-sized]")!;
    await sized.updateComplete;
    const arrow = (box: Element) => box.shadowRoot!.querySelector<HTMLElement>(".chevron")!;
    expect(arrow(sized).getAttribute("part")).toBe("chevron");
    expect(arrow(sized).getBoundingClientRect().width).toBe(16);
    expect(getComputedStyle(arrow(sized)).color).toBe("rgb(1, 2, 3)");
    const large = document.createElement("span");
    large.style.cssText = "display: block; width: var(--wt-font-size-lg)";
    host.append(large);
    expect(large.getBoundingClientRect().width).toBe(18);
    const { width, height } = arrow(el).getBoundingClientRect();
    expect([width, height]).toEqual([18, 18]);
    expect(getComputedStyle(arrow(el)).color).toBe(mutedTokenColour());
  },
);

test("wires the invalid property to aria-invalid independently of error text", async () => {
  const el = await mount("<wt-combobox invalid></wt-combobox>");
  expect(el.shadowRoot!.querySelector(".trigger")!.getAttribute("aria-invalid")).toBe("true");
});

test("invalid state paints the bottom line and the label from the danger token", async () => {
  const el = await mount('<wt-combobox label="Dietary tags" invalid></wt-combobox>');
  host.style.setProperty("--wt-color-danger", "rgb(13, 14, 15)");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  const field = el.shadowRoot!.querySelector(".field")!;
  expect(getComputedStyle(field).boxShadow).toBe("rgb(13, 14, 15) 0px -3px 0px 0px inset");
  expect(getComputedStyle(el.shadowRoot!.querySelector("label")!).color).toBe("rgb(13, 14, 15)");
});

test("a disabled trigger paints the paler fill, a dashed line and muted text, at full opacity", async () => {
  const el = await mount('<wt-combobox label="Dietary tags" disabled></wt-combobox>');
  host.style.setProperty("--wt-opacity-disabled", "0.3");
  host.style.setProperty("--wt-color-field-fill-disabled", "rgb(21, 22, 23)");
  host.style.setProperty("--wt-color-text-muted", "rgb(24, 25, 26)");
  const field = el.shadowRoot!.querySelector(".field")!;
  const trigger = el.shadowRoot!.querySelector(".trigger")!;
  expect(field.hasAttribute("data-disabled")).toBe(true);
  expect(getComputedStyle(field).backgroundColor).toBe("rgb(21, 22, 23)");
  expect(getComputedStyle(field, "::after").borderBottomStyle).toBe("dashed");
  expect(getComputedStyle(trigger).color).toBe("rgb(24, 25, 26)");
  expect(getComputedStyle(trigger).opacity).toBe("1");
  expect(getComputedStyle(trigger).cursor).toBe("not-allowed");
});

async function mountWithManyOptions(count = 20) {
  const mounted = await mountCombobox();
  mounted.el.options = Array.from({ length: count }, (_, index) => ({
    value: String(index),
    label: `Option ${index}`,
  }));
  await mounted.el.updateComplete;
  return mounted;
}

test("keyboard navigation keeps the active option inside the scrolling list", async () => {
  const { el, trigger } = await mountWithManyOptions();
  await userEvent.click(trigger);
  await userEvent.keyboard("{End}");
  await vi.waitFor(() => {
    const list = el.shadowRoot!.querySelector(".list")!.getBoundingClientRect();
    const active = el.shadowRoot!.querySelector(".option.active")!.getBoundingClientRect();
    expect(active.bottom).toBeLessThanOrEqual(list.bottom);
  });
});

/** Holds that `row` lies inside the list's visible box. */
function expectRowInView(el: WtCombobox, row: Element) {
  const list = el.shadowRoot!.querySelector(".list")!;
  const listBox = list.getBoundingClientRect();
  const box = row.getBoundingClientRect();
  expect(list.scrollHeight, "the list scrolls").toBeGreaterThan(list.clientHeight);
  expect(box.top).toBeGreaterThanOrEqual(listBox.top);
  expect(box.bottom).toBeLessThanOrEqual(listBox.bottom);
}

for (const search of ["always", "never"] as const) {
  test(`a click opens a list (search="${search}") scrolled to its chosen row, with no row active`, async () => {
    const { el, trigger } = await mountWithManyOptions();
    el.search = search;
    el.value = "18";
    await el.updateComplete;
    await userEvent.click(trigger);
    await vi.waitFor(() => {
      const chosen = el.shadowRoot!.querySelector('.option[aria-selected="true"]')!;
      expect(chosen.textContent!.trim()).toBe("Option 18");
      expectRowInView(el, chosen);
    });
    expect(el.shadowRoot!.querySelector(".option.active")).toBeNull();
    expect(el.shadowRoot!.querySelector("[aria-activedescendant]")).toBeNull();
  });
}

test("a click opens a multiple choice scrolled to its first chosen row, with no row active", async () => {
  const { el, trigger } = await mountWithManyOptions();
  el.multiple = true;
  el.values = ["19", "10"];
  await el.updateComplete;
  await userEvent.click(trigger);
  await vi.waitFor(() => {
    const chosen = [...el.shadowRoot!.querySelectorAll('.option[aria-selected="true"]')];
    expect(chosen.map((row) => row.textContent!.trim())).toEqual(["Option 10", "Option 19"]);
    expectRowInView(el, chosen[0]!);
  });
  expect(el.shadowRoot!.querySelector(".option.active")).toBeNull();
});

function searchBox(el: WtCombobox): HTMLInputElement {
  return el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
}

/** Reports, per key, whether a listener cancelled it. */
function pressAt(target: HTMLElement, ...keys: string[]): boolean[] {
  return keys.map(
    (key) =>
      !target.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, composed: true, cancelable: true }),
      ),
  );
}

test("disabling an open panel closes it, so nothing further can be selected", async () => {
  const { el, trigger, popup } = await mountCombobox(
    '<wt-combobox label="Dietary tags" multiple></wt-combobox>',
  );
  el.options = TAGS;
  await el.updateComplete;
  await userEvent.click(trigger);
  el.disabled = true;
  await el.updateComplete;
  expect(popup.matches(":popover-open")).toBe(false);
  // A real keystroke can reach the hidden search box only in the moment after the panel closes, so
  // the keys are dispatched at it, to reach it every time.
  const changed = vi.fn();
  el.addEventListener("wt-change", changed);
  // Only the search box's own key handler cancels these keys, so a cancelled key reached it.
  expect(pressAt(searchBox(el), "ArrowDown", "Enter")).toEqual([true, true]);
  expect(el.values).toEqual([]);
  expect(changed).not.toHaveBeenCalled();
});

test("disabling an open panel also stops the add row announcing a new option", async () => {
  const { el, trigger, popup } = await mountCombobox(
    '<wt-combobox label="Dietary tags" allow-add multiple></wt-combobox>',
  );
  el.options = TAGS;
  await el.updateComplete;
  const added = vi.fn();
  el.addEventListener("wt-combobox-add", added);
  await userEvent.click(trigger);
  await userEvent.type(searchBox(el), "kosher");
  el.disabled = true;
  await el.updateComplete;
  expect(popup.matches(":popover-open")).toBe(false);
  expect(pressAt(searchBox(el), "End", "Enter")).toEqual([true, true]);
  expect(added).not.toHaveBeenCalled();
});

test("navigating an empty list never points aria-activedescendant at a missing row", async () => {
  const { el, trigger } = await mountCombobox();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.keyboard("{ArrowUp}");
  await el.updateComplete;
  expect(search.getAttribute("aria-activedescendant")).toBeNull();
  await userEvent.keyboard("{Home}");
  await el.updateComplete;
  expect(search.getAttribute("aria-activedescendant")).toBeNull();
});

test("without show-empty-option, an empty value uses the placeholder even when an option carries it", async () => {
  const { el } = await mountCombobox(
    '<wt-combobox label="Dietary tags" placeholder="Choose a tag"></wt-combobox>',
  );
  el.options = [{ value: "", label: "Unset" }];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".value")!.textContent?.trim()).toBe("Choose a tag");
});

test("the popup stays inside the bottom gutter once its width is set", async () => {
  const { el, trigger, popup } = await mountCombobox();
  el.options = TAGS.map((tag) => ({
    ...tag,
    label: "A long option label that wraps onto several lines",
  }));
  el.style.cssText = `position: fixed; left: 20px; top: ${innerHeight - 100}px; width: 150px`;
  await el.updateComplete;
  // Pressed near the chevron: at this width the resting label covers the trigger's middle.
  const { width, height } = trigger.getBoundingClientRect();
  await userEvent.click(trigger, { position: { x: width - 20, y: height - 8 } });
  await new Promise(requestAnimationFrame);
  expect(popup.matches(":popover-open")).toBe(true);
  expect(popup.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight - 8);
});

test("a panel whose rows wrap at its widest stays inside the bottom gutter after the window narrows", async () => {
  const [viewportWidth, viewportHeight] = [innerWidth, innerHeight];
  const { el, trigger, popup } = await mountCombobox();
  el.options = TAGS.map((tag) => ({
    ...tag,
    label: `${tag.label}: a description long enough to run well past the right edge of a narrow window, so that it wraps onto several lines there`,
  }));
  const openNearTheBottom = async () => {
    el.style.cssText = `position: fixed; left: 20px; top: ${innerHeight - 100}px; width: 150px`;
    await el.updateComplete;
    const { width, height } = trigger.getBoundingClientRect();
    await userEvent.click(trigger, { position: { x: width - 20, y: height - 8 } });
    await new Promise(requestAnimationFrame);
  };
  // A first opening alone cannot show that the width is set before the panel is measured: unsized,
  // the panel is as wide as the viewport, within 16px of its final width, so these rows wrap the same.
  // Opened first in a window wide enough for each row to fit on one line, it keeps the width limit
  // set for that window.
  await page.viewport(1600, viewportHeight);
  try {
    await openNearTheBottom();
    await userEvent.keyboard("{Escape}");
    await page.viewport(viewportWidth, viewportHeight);
    await openNearTheBottom();
    const lines = document.createRange();
    lines.selectNodeContents(el.shadowRoot!.querySelector(".option-label")!);
    expect(lines.getClientRects().length).toBeGreaterThan(1);
    expect(popup.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight - 8);
  } finally {
    await page.viewport(viewportWidth, viewportHeight);
  }
});

test("reopening after a filtered search fits the full list, not the filtered one", async () => {
  const { el, trigger, popup } = await mountWithManyOptions();
  el.style.cssText = `position: fixed; left: 20px; top: ${innerHeight - 100}px; width: 250px`;
  await el.updateComplete;
  await userEvent.click(trigger);
  await userEvent.type(el.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "Option 19");
  await userEvent.keyboard("{Escape}");
  await userEvent.click(trigger);
  await new Promise(requestAnimationFrame);
  expect(popup.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight - 8);
});

test("names each part it points ARIA at with its own generated id", async () => {
  const { el } = await mountCombobox(
    '<wt-combobox label="Dietary tags" error="Choose at least one tag"></wt-combobox>',
  );
  expect(el.shadowRoot!.querySelector("label")!.id).toMatch(/^wt-combobox-label-\d+$/);
  expect(el.shadowRoot!.querySelector('[role="listbox"]')!.id).toMatch(/^wt-combobox-listbox-\d+$/);
  expect(el.shadowRoot!.querySelector("[data-error]")!.id).toMatch(/^wt-combobox-error-\d+$/);
});

test("on an English page with no words passed, labels the search box and the empty list in English", async () => {
  document.documentElement.lang = "en";
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  expect(search.placeholder).toBe("Search");
  await userEvent.type(search, "zzz");
  expect(el.shadowRoot!.querySelector(".empty")!.textContent!.trim()).toBe("No results");
});

describe("the closed trigger's accessible name is its label, then its own text", () => {
  async function triggerNamed(html: string, values: string[] = []) {
    const el = await mountWith(html);
    if (el.multiple) el.values = values;
    else if (values[0]) el.value = values[0];
    await el.updateComplete;
    return page.elementLocator(el.shadowRoot!.querySelector(".trigger")!);
  }

  test("a labelled choice with a value names the label and the value", async () => {
    const trigger = await triggerNamed('<wt-combobox label="Dietary tags"></wt-combobox>', [
      "vegan",
    ]);
    await expect.element(trigger).toHaveAccessibleName("Dietary tags Vegan");
  });

  test("with nothing chosen, the placeholder follows the label", async () => {
    const trigger = await triggerNamed(
      '<wt-combobox label="Dietary tags" placeholder="Choose one"></wt-combobox>',
    );
    await expect.element(trigger).toHaveAccessibleName("Dietary tags Choose one");
  });

  test("hide-label still names the label first", async () => {
    const trigger = await triggerNamed('<wt-combobox label="Course" hide-label></wt-combobox>', [
      "vegan",
    ]);
    await expect.element(trigger).toHaveAccessibleName("Course Vegan");
  });

  test("a forwarded aria-label stands in for the label", async () => {
    const trigger = await triggerNamed('<wt-combobox aria-label="Dietary tags"></wt-combobox>', [
      "vegan",
    ]);
    await expect.element(trigger).toHaveAccessibleName("Dietary tags Vegan");
  });

  test("a multiple choice includes picked names in the trigger name", async () => {
    const trigger = await triggerNamed(
      '<wt-combobox label="Dietary tags" multiple></wt-combobox>',
      ["gluten-free", "vegan"],
    );
    await expect.element(trigger).toHaveAccessibleName("Dietary tags Gluten-free, Vegan");
  });
});

describe("the closed trigger is a select-only combobox", () => {
  test("the trigger is found by role combobox with its name, and controls the listbox", async () => {
    const el = await mountWith(`<wt-combobox label="Dietary tags" value="vegan"></wt-combobox>`);
    const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!;
    const name = "Dietary tags Vegan";
    await expect.element(page.getByRole("combobox", { name, exact: true })).toBe(trigger);
    const listbox = el.shadowRoot!.querySelector('[role="listbox"]')!;
    expect(trigger.getAttribute("aria-controls")).toBe(listbox.id);
    expect(trigger.getAttribute("aria-haspopup")).toBe("listbox");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  test("the trigger says it is required only when it is", async () => {
    const el = await mountWith(`<wt-combobox label="Dietary tags" required></wt-combobox>`);
    const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!;
    expect(trigger.getAttribute("aria-required")).toBe("true");
    el.required = false;
    await el.updateComplete;
    expect(trigger.hasAttribute("aria-required")).toBe(false);
  });

  test("open with a search box, the trigger stays expanded on the listbox the search box drives", async () => {
    const el = await mountWith('<wt-combobox label="Dietary tags" search="always"></wt-combobox>');
    const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!;
    await userEvent.click(trigger);
    const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.getAttribute("aria-controls")).toBe(search.getAttribute("aria-controls"));
  });
});

test("shows the picked labels with no final conjunction", async () => {
  const { el } = await mountCombobox('<wt-combobox label="Dietary tags" multiple></wt-combobox>');
  el.options = TAGS;
  el.values = ["gluten-free", "vegan"];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".value")!.textContent!.trim()).toBe("Gluten-free, Vegan");
});

test("shows nothing in the trigger when nothing is selected and no placeholder was given", async () => {
  const { el } = await mountWithOptions();
  expect(el.shadowRoot!.querySelector(".value")!.textContent!.trim()).toBe("");
});

test("a combobox that has never been opened lists everything and has no active row", async () => {
  const { el } = await mountWithOptions();
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  expect(search.value).toBe("");
  expect(search.hasAttribute("aria-activedescendant")).toBe(false);
  expect(el.shadowRoot!.querySelectorAll('[role="option"]')).toHaveLength(3);
  expect(el.shadowRoot!.querySelector(".option.active")).toBeNull();
});

test("ignores leading spaces; a trailing space finishes the word; the add row trims both", async () => {
  const { el, trigger } = await mountWithOptions();
  el.allowAdd = true;
  await el.updateComplete;
  let added: string | undefined;
  el.addEventListener("wt-combobox-add", (e) => {
    added = (e as CustomEvent<{ text: string }>).detail.text;
  });
  await userEvent.click(trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.type(search, "  veg");
  expect(
    [...el.shadowRoot!.querySelectorAll('[role="option"]')].map((r) => r.textContent!.trim()),
  ).toEqual(["Vegan", "Vegetarian", "Add 'veg'"]);
  await userEvent.type(search, "  ");
  expect(
    [...el.shadowRoot!.querySelectorAll('[role="option"]')].map((r) => r.textContent!.trim()),
  ).toEqual(["Add 'veg'"]);
  await userEvent.click(el.shadowRoot!.querySelector(".add")!);
  expect(added).toBe("veg");
});

test("an exact match surrounded by spaces still offers no add row", async () => {
  const { el, trigger } = await mountWithOptions();
  el.allowAdd = true;
  await el.updateComplete;
  await userEvent.click(trigger);
  await userEvent.type(el.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "  Vegan  ");
  expect(el.shadowRoot!.querySelector(".add")).toBeNull();
});

test("single-select marks only the chosen row as selected", async () => {
  const { el, trigger } = await mountWithOptions();
  el.value = "vegan";
  await el.updateComplete;
  await userEvent.click(trigger);
  const rows = el.shadowRoot!.querySelectorAll('[role="option"]');
  expect([...rows].map((row) => row.getAttribute("aria-selected"))).toEqual([
    "false",
    "true",
    "false",
  ]);
});

test("multi-select with nothing chosen shows the placeholder, not a count of zero", async () => {
  const { el } = await mountCombobox(
    '<wt-combobox label="Dietary tags" multiple placeholder="Choose tags"></wt-combobox>',
  );
  el.options = TAGS;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".value")!.textContent!.trim()).toBe("Choose tags");
});

test("a single-select value no longer among the options shows the placeholder", async () => {
  const { el } = await mountCombobox(
    '<wt-combobox label="Dietary tags" placeholder="Choose a tag" value="halal"></wt-combobox>',
  );
  el.options = TAGS;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".value")!.textContent!.trim()).toBe("Choose a tag");
});

test("a multi-select value no longer among the options shows the placeholder", async () => {
  const { el } = await mountCombobox(
    '<wt-combobox label="Dietary tags" multiple placeholder="Choose tags"></wt-combobox>',
  );
  el.options = TAGS;
  el.values = ["halal"];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".value")!.textContent!.trim()).toBe("Choose tags");
});

test("a combobox with no error text has no error paragraph and describes its trigger with nothing", async () => {
  const { el, trigger } = await mountCombobox();
  expect(el.shadowRoot!.querySelector("[data-error]")).toBeNull();
  expect(trigger.hasAttribute("aria-describedby")).toBe(false);
});

test("the panel does not say there are no results while it is listing options", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  expect(el.shadowRoot!.querySelector(".empty")).toBeNull();
});

test("only the row the keyboard is on carries the active outline", async () => {
  const { el, trigger } = await mountWithOptions();
  // The class alone is not the promise in this test's name: with the `.active` outline rule
  // deleted the class assertion below still passes, so the painted outline is asserted too.
  host.style.setProperty("--wt-state-outline", "3px solid rgb(1, 2, 3)");
  await userEvent.click(trigger);
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')];
  expect(rows.map((row) => row.classList.contains("active"))).toEqual([false, true, false]);
  expect(rows.map((row) => getComputedStyle(row).outlineStyle)).toEqual(["none", "solid", "none"]);
  expect(getComputedStyle(rows[1]!).outlineColor).toBe("rgb(1, 2, 3)");
});

test("the add row takes the active outline only when the keyboard is on it", async () => {
  const { el, trigger } = await mountWithOptions();
  el.allowAdd = true;
  await el.updateComplete;
  await userEvent.click(trigger);
  await userEvent.type(el.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "veg");
  expect(el.shadowRoot!.querySelector(".add")!.classList.contains("active")).toBe(false);
  await userEvent.keyboard("{End}");
  const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')];
  expect(rows.map((row) => row.classList.contains("active"))).toEqual([false, false, true]);
  expect(el.shadowRoot!.querySelector(".add.active")).not.toBeNull();
  expect(rows.map((row) => getComputedStyle(row).outlineStyle)).toEqual(["none", "none", "solid"]);
});

/** A throw inside one of the component's async keydown handlers escapes as a promise rejection
    nothing awaits, so this is the only place a test can see it. */
function collectEscapedErrors(): { reasons: unknown[]; stop: () => void } {
  const reasons: unknown[] = [];
  const onRejection = (event: PromiseRejectionEvent) => {
    reasons.push(event.reason);
    event.preventDefault();
  };
  window.addEventListener("unhandledrejection", onRejection);
  return { reasons, stop: () => window.removeEventListener("unhandledrejection", onRejection) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("the panel keeps its navigation keys and leaves ordinary typing alone", async () => {
  const { el, trigger } = await mountCombobox(
    '<wt-combobox label="Dietary tags" multiple></wt-combobox>',
  );
  el.options = TAGS;
  await el.updateComplete;
  await userEvent.click(trigger);
  const seen: [string, boolean][] = [];
  const record = (event: Event) => {
    const key = event as KeyboardEvent;
    seen.push([key.key, key.defaultPrevented]);
  };
  // Listening on the search box itself, not on an ancestor: selecting with Enter stops the
  // keydown propagating, which would hide that key from any listener further up.
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  search.addEventListener("keydown", record);
  await userEvent.keyboard("{ArrowDown}{ArrowUp}{Home}{End}{Enter}a");
  expect(seen).toEqual([
    ["ArrowDown", true],
    ["ArrowUp", true],
    ["Home", true],
    ["End", true],
    ["Enter", true],
    ["a", false],
  ]);
});

test("ArrowUp steps back one row rather than jumping to the first", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  await userEvent.keyboard("{End}{ArrowUp}");
  const rows = el.shadowRoot!.querySelectorAll('[role="option"]');
  expect([...rows].map((row) => row.classList.contains("active"))).toEqual([false, true, false]);
});

test("Enter with no row chosen selects nothing, adds nothing and raises nothing", async () => {
  const { el, trigger, popup } = await mountWithOptions();
  const changed = vi.fn();
  const added = vi.fn();
  el.addEventListener("wt-change", changed);
  el.addEventListener("wt-combobox-add", added);
  const escaped = collectEscapedErrors();
  try {
    await userEvent.click(trigger);
    await userEvent.keyboard("{Enter}");
    await settle();
  } finally {
    escaped.stop();
  }
  expect(escaped.reasons).toEqual([]);
  expect(changed).not.toHaveBeenCalled();
  expect(added).not.toHaveBeenCalled();
  expect(el.value).toBe("");
  expect(popup.matches(":popover-open")).toBe(true);
});

test("switching adding off stops Enter announcing what was the add row", async () => {
  const { el, trigger } = await mountWithOptions();
  el.allowAdd = true;
  await el.updateComplete;
  const added = vi.fn();
  el.addEventListener("wt-combobox-add", added);
  await userEvent.click(trigger);
  await userEvent.type(el.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "kosher");
  el.allowAdd = false;
  await el.updateComplete;
  await userEvent.keyboard("{Enter}");
  await settle();
  expect(added).not.toHaveBeenCalled();
});

test("arrowing up after the option list is replaced with a shorter one raises nothing", async () => {
  const { el, trigger, popup } = await mountWithManyOptions();
  const escaped = collectEscapedErrors();
  try {
    await userEvent.click(trigger);
    await userEvent.keyboard("{End}");
    el.options = TAGS;
    await el.updateComplete;
    await userEvent.keyboard("{ArrowUp}");
    await settle();
  } finally {
    escaped.stop();
  }
  expect(escaped.reasons).toEqual([]);
  expect(popup.matches(":popover-open")).toBe(true);
});

test("the click that activates the add row is not left to the page behind the panel", async () => {
  const { el, trigger } = await mountWithOptions();
  el.allowAdd = true;
  await el.updateComplete;
  let added: string | undefined;
  el.addEventListener("wt-combobox-add", (e) => {
    added = (e as CustomEvent<{ text: string }>).detail.text;
  });
  const pageClicks = vi.fn();
  document.addEventListener("click", pageClicks);
  try {
    await userEvent.click(trigger);
    await userEvent.type(el.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "kosher");
    pageClicks.mockClear();
    await userEvent.click(el.shadowRoot!.querySelector(".add")!);
  } finally {
    document.removeEventListener("click", pageClicks);
  }
  expect(added).toBe("kosher");
  expect(pageClicks).not.toHaveBeenCalled();
});

test("wt-combobox-add bubbles and crosses shadow boundaries", async () => {
  const el = (await mountInShadowRoot(
    '<wt-combobox label="Dietary tags" allow-add></wt-combobox>',
  )) as WtCombobox;
  el.options = TAGS;
  await el.updateComplete;
  let received: CustomEvent<{ text: string }> | undefined;
  document.addEventListener(
    "wt-combobox-add",
    (e) => {
      received = e as CustomEvent<{ text: string }>;
    },
    { once: true },
  );
  // Driven programmatically for the same reason as the wt-change test above: this nested shadow
  // root is outside applyTokens' reach, so the trigger has no box for a real pointer to land on.
  el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.click();
  await el.updateComplete;
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  search.value = "kosher";
  search.dispatchEvent(new Event("input", { bubbles: true }));
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>(".add")!.click();
  expect(received?.detail.text).toBe("kosher");
});

test("choosing an option returns focus to the trigger", async () => {
  const { el, trigger } = await mountWithOptions();
  await userEvent.click(trigger);
  await userEvent.click(el.shadowRoot!.querySelectorAll('[role="option"]')[1]);
  expect(el.shadowRoot!.activeElement).toBe(trigger);
});

test("a selection made after the panel has closed still hands focus back to the trigger", async () => {
  const { el, trigger, popup } = await mountWithOptions();
  await userEvent.click(trigger);
  await userEvent.keyboard("{ArrowDown}");
  el.disabled = true;
  await el.updateComplete;
  el.disabled = false;
  await el.updateComplete;
  expect(popup.matches(":popover-open")).toBe(false);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  expect(el.shadowRoot!.activeElement).toBe(search);
  // Dispatched at the search box because that is where the closed panel left the shadow root's
  // focus, asserted directly above.
  search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await el.updateComplete;
  expect(el.value).toBe("gluten-free");
  expect(el.shadowRoot!.activeElement).toBe(trigger);
});

test("a panel stays open when the field is disabled and re-enabled before the next render", async () => {
  const { el, trigger, popup } = await mountWithOptions();
  await userEvent.click(trigger);
  el.disabled = true;
  el.disabled = false;
  await el.updateComplete;
  expect(popup.matches(":popover-open")).toBe(true);
});

test("a click delivered to a disabled trigger does not open the panel", async () => {
  const { trigger, popup } = await mountCombobox(
    '<wt-combobox label="Dietary tags" disabled></wt-combobox>',
  );
  // Dispatched, because a browser never delivers a click to a disabled button: what is under test
  // is the component's own refusal, not the button's disabled attribute.
  trigger.dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }),
  );
  expect(popup.matches(":popover-open")).toBe(false);
});

test("the Escape that closes the panel is consumed and never reaches the page behind it", async () => {
  const { trigger, popup } = await mountWithOptions();
  const pageKeys = vi.fn();
  let panelKey: KeyboardEvent | undefined;
  popup.addEventListener("keydown", (event) => {
    panelKey = event as KeyboardEvent;
  });
  document.addEventListener("keydown", pageKeys);
  try {
    await userEvent.click(trigger);
    await userEvent.keyboard("{Escape}");
  } finally {
    document.removeEventListener("keydown", pageKeys);
  }
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(false));
  expect(panelKey?.defaultPrevented).toBe(true);
  expect(pageKeys).not.toHaveBeenCalled();
});

test("Home scrolls the first option back into view", async () => {
  const { el, trigger } = await mountWithManyOptions();
  await userEvent.click(trigger);
  const list = el.shadowRoot!.querySelector<HTMLElement>(".list")!;
  await userEvent.keyboard("{End}");
  await vi.waitFor(() => expect(list.scrollTop).toBeGreaterThan(0));
  await userEvent.keyboard("{Home}");
  await vi.waitFor(() => expect(list.scrollTop).toBe(0));
});

test("moving to an option that is already in view does not jog the list", async () => {
  const { el, trigger } = await mountWithManyOptions();
  await userEvent.click(trigger);
  const list = el.shadowRoot!.querySelector<HTMLElement>(".list")!;
  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
  await userEvent.keyboard("{Home}{ArrowDown}");
  await settle();
  expect(list.scrollTop).toBe(0);
});

test("a panel whose rows are narrower than its trigger is as wide as the trigger and sits under it when there is room", async () => {
  const { el, trigger, popup } = await mountCombobox();
  el.options = [{ value: "a", label: "A" }];
  el.style.cssText = "position: fixed; left: 120px; top: 40px; width: 240px";
  await el.updateComplete;
  await userEvent.click(trigger);
  await new Promise(requestAnimationFrame);
  const box = popup.getBoundingClientRect();
  expect(box.width).toBeCloseTo(240, 0);
  expect(box.left).toBeCloseTo(120, 0);
  expect(box.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
});

test("a panel whose trigger overhangs the right edge stops at the viewport's 8px gutter", async () => {
  const { el, trigger, popup } = await mountCombobox();
  el.options = [{ value: "a", label: "A" }];
  el.style.cssText = `position: fixed; left: ${innerWidth - 160}px; top: 40px; width: 240px`;
  await el.updateComplete;
  const { height } = trigger.getBoundingClientRect();
  await userEvent.click(trigger, { position: { x: 120, y: height - 8 } });
  await new Promise(requestAnimationFrame);
  const box = popup.getBoundingClientRect();
  // The exact margin, plus the width: a panel that merely wrapped narrower at the edge would
  // satisfy "inside the viewport" without having been moved at all.
  expect(box.width).toBeCloseTo(240, 0);
  expect(box.right).toBeCloseTo(innerWidth - 8, 0);
});

test("a panel whose trigger overhangs the left edge starts at the viewport edge", async () => {
  const { el, trigger, popup } = await mountCombobox();
  el.options = [{ value: "a", label: "A" }];
  el.style.cssText = "position: fixed; left: -60px; top: 40px; width: 240px";
  await el.updateComplete;
  await userEvent.click(trigger);
  await new Promise(requestAnimationFrame);
  const box = popup.getBoundingClientRect();
  expect(box.width).toBeCloseTo(240, 0);
  expect(box.left).toBeCloseTo(0, 0);
});

/** Opens a compact combobox whose trigger is `width` px wide at `left`, with a short chosen row
 * and one long row. */
async function openNarrow(left: number, width: number, longLabel: string, search = "never") {
  const { el, trigger, popup } = await mountCombobox(
    `<wt-combobox label="Pricing unit" hide-label search="${search}"></wt-combobox>`,
  );
  el.options = [
    { value: "kg", label: "kg" },
    { value: "__add__", label: longLabel, action: true },
  ];
  el.value = "kg";
  el.style.cssText = `position: fixed; left: ${left}px; top: 40px; width: ${width}px`;
  await el.updateComplete;
  await userEvent.click(trigger);
  await new Promise(requestAnimationFrame);
  const [short, long] = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".option-label")];
  return { el, trigger, popup, short: short!, long: long! };
}

test("a narrow trigger's panel widens to fit its longest row on one line, inside the viewport", async () => {
  const { trigger, popup, short, long } = await openNarrow(120, 60, "Add a new unit of measure");
  const box = popup.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(trigger.getBoundingClientRect().width + 60);
  // One line: the long label is no taller than the one-word label above it.
  expect(long.getBoundingClientRect().height).toBeCloseTo(short.getBoundingClientRect().height, 0);
  expect(box.left).toBeCloseTo(120, 0);
  expect(box.right).toBeLessThanOrEqual(innerWidth - 8);
});

test("a narrow trigger near the right edge moves its widened panel left rather than wrapping a row", async () => {
  const left = innerWidth - 100;
  const { popup, short, long } = await openNarrow(left, 60, "Add a new unit of measure");
  const box = popup.getBoundingClientRect();
  expect(long.getBoundingClientRect().height).toBeCloseTo(short.getBoundingClientRect().height, 0);
  expect(box.left).toBeLessThan(left);
  expect(box.right).toBeCloseTo(innerWidth - 8, 0);
});

test("reopened near the right edge after a longer option arrives, the panel is measured at full width", async () => {
  const left = innerWidth - 100;
  const { el, trigger, popup } = await openNarrow(left, 60, "Add");
  // Closed with the panel's position from this opening still written on it.
  await userEvent.keyboard("{Escape}");
  el.options = [
    { value: "kg", label: "kg" },
    { value: "__add__", label: "Add a new unit of measure", action: true },
  ];
  await el.updateComplete;
  await userEvent.click(trigger);
  await new Promise(requestAnimationFrame);
  const [short, long] = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".option-label")];
  expect(long!.getBoundingClientRect().height).toBeCloseTo(
    short!.getBoundingClientRect().height,
    0,
  );
  expect(popup.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth - 8);
});

test("a panel whose longest row is wider than the screen stops at both 8px gutters", async () => {
  const { popup, long } = await openNarrow(120, 60, "Add a new unit ".repeat(20).trim());
  const box = popup.getBoundingClientRect();
  expect(box.left).toBeCloseTo(8, 0);
  expect(box.right).toBeCloseTo(innerWidth - 8, 0);
  // The row wraps inside the panel rather than running past it.
  expect(long.getBoundingClientRect().right).toBeLessThanOrEqual(box.right);
});

test("the search box does not widen a narrow trigger's panel", async () => {
  const { trigger, popup } = await openNarrow(120, 100, "Add", "always");
  expect(popup.getBoundingClientRect().width).toBeCloseTo(trigger.getBoundingClientRect().width, 0);
});

// The filled field box, the list panel, and what a native select needs (A178).

registerIcons({
  check: "M2 8 L6 12 L14 4",
  "chevron-down": "M3 6 L8 11 L13 6",
  leaf: "M2 14 L14 2",
});

function fieldParts(el: WtCombobox) {
  const root = el.shadowRoot!;
  return {
    field: root.querySelector<HTMLElement>(".field")!,
    label: root.querySelector<HTMLLabelElement>("label"),
    trigger: root.querySelector<HTMLButtonElement>(".trigger")!,
    value: root.querySelector<HTMLElement>(".value")!,
    chevron: root.querySelector<HTMLElement>(".chevron")!,
    popup: root.querySelector<HTMLElement>("[popover]")!,
  };
}

async function mountWith(html: string, options: ComboboxOption[] = TAGS) {
  const el = (await mount(html)) as WtCombobox;
  el.options = options;
  await el.updateComplete;
  return el;
}

function optionRows(el: WtCombobox): HTMLElement[] {
  return [...el.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')];
}

test("a dropdown draws its labels, chosen value and placeholder at a text field's sizes for each", async () => {
  const chosen = await mountWith('<wt-combobox label="Course" value="vegan"></wt-combobox>');
  host.insertAdjacentHTML(
    "beforeend",
    '<wt-combobox label="Course"></wt-combobox>' +
      '<wt-combobox label="Course" placeholder="Choose a course"></wt-combobox>' +
      '<wt-input label="Name"></wt-input><wt-input label="Name" value="Ana"></wt-input>' +
      '<wt-input label="Name" placeholder="Type a name"></wt-input>',
  );
  const empty = host.querySelector<WtCombobox>("wt-combobox:not([value], [placeholder])")!;
  const prompted = host.querySelector<WtCombobox>("wt-combobox[placeholder]")!;
  empty.options = TAGS;
  prompted.options = TAGS;
  type Input = HTMLElement & { updateComplete: Promise<unknown> };
  const [emptyInput, filledInput, promptedInput] = [...host.querySelectorAll<Input>("wt-input")];
  await Promise.all([
    empty.updateComplete,
    prompted.updateComplete,
    emptyInput!.updateComplete,
    filledInput!.updateComplete,
    promptedInput!.updateComplete,
  ]);
  const placeholder = fieldParts(prompted).value;
  expect(placeholder.classList.contains("placeholder")).toBe(true);
  const nativePlaceholder = promptedInput!.shadowRoot!.querySelector("input")!;
  const inputLabel = emptyInput!.shadowRoot!.querySelector(".field-label")!;
  const inputValue = filledInput!.shadowRoot!.querySelector("input")!;
  expect(emptyInput!.shadowRoot!.querySelector(".field")!.getAttribute("data-label")).toBe("rest");
  expect(fieldParts(empty).field.getAttribute("data-label")).toBe("rest");
  const size = (el: Element) => getComputedStyle(el).fontSize;
  const sizes = () => ({
    restingLabel: size(fieldParts(empty).label!),
    floatedLabel: size(fieldParts(chosen).label!),
    value: size(fieldParts(chosen).value),
    placeholder: size(placeholder),
  });
  const expected = () => ({
    restingLabel: size(inputLabel),
    floatedLabel: size(filledInput!.shadowRoot!.querySelector(".field-label")!),
    value: size(inputValue),
    placeholder: getComputedStyle(nativePlaceholder, "::placeholder").fontSize,
  });
  expect(expected()).toMatchObject({ restingLabel: "14px", value: "14px" });
  expect(sizes()).toEqual(expected());
  host.style.setProperty("--wt-font-size-md", "17px");
  for (const field of [filledInput!, promptedInput!, chosen, prompted]) {
    field.style.setProperty("--wt-text-control-font-size", "19px");
  }
  expect(expected()).toMatchObject({ restingLabel: "17px", value: "19px" });
  expect(sizes()).toEqual(expected());
});

test("an empty dropdown's chevron is centred on the box with its resting label, and a filled one's on its value", async () => {
  const empty = await mountWith('<wt-combobox label="Province (optional)"></wt-combobox>');
  host.insertAdjacentHTML(
    "beforeend",
    '<wt-combobox label="Province" value="vegan"></wt-combobox>',
  );
  const filled = host.querySelector<WtCombobox>("wt-combobox[value]")!;
  filled.options = TAGS;
  await filled.updateComplete;
  const middle = (el: Element) => {
    const box = el.getBoundingClientRect();
    return box.top + box.height / 2;
  };
  const e = fieldParts(empty);
  expect(e.field.getAttribute("data-label")).toBe("rest");
  expect(Math.abs(middle(e.chevron) - middle(e.field))).toBeLessThanOrEqual(1);
  expect(Math.abs(middle(e.chevron) - middle(e.label!))).toBeLessThanOrEqual(1);
  const f = fieldParts(filled);
  expect(Math.abs(middle(f.chevron) - middle(f.value))).toBeLessThanOrEqual(1);
  expect(middle(f.chevron)).toBeGreaterThan(middle(f.field) + 4);
});

for (const scale of [100, 130] as const) {
  test(`at ${scale}% text a dropdown keeps one height at rest, focused and filled, with its resting chevron centred`, async () => {
    const el = await mountWith('<wt-combobox label="Province"></wt-combobox>');
    for (const [name, size] of Object.entries(fontSizes(scale, WAITRON_DEFAULTS)))
      host.style.setProperty(name, size);
    const { field, label, trigger, value, chevron } = fieldParts(el);
    expect(getComputedStyle(value).fontSize).toBe(scale === 100 ? "14px" : "18px");
    const middle = (part: Element) => {
      const box = part.getBoundingClientRect();
      return box.top + box.height / 2;
    };
    expect(field.getAttribute("data-label")).toBe("rest");
    const resting = field.getBoundingClientRect().height;
    expect(Math.abs(middle(chevron) - middle(field))).toBeLessThanOrEqual(1);
    expect(Math.abs(middle(chevron) - middle(label!))).toBeLessThanOrEqual(1);
    trigger.focus();
    expect(field.matches(":focus-within")).toBe(true);
    const focused = field.getBoundingClientRect().height;
    trigger.blur();
    el.value = "vegan";
    await el.updateComplete;
    expect(field.getAttribute("data-label")).toBe("float");
    expect({ focused, filled: field.getBoundingClientRect().height }).toEqual({
      focused: resting,
      filled: resting,
    });
  });
}

test("the trigger is the control of a filled field box, with the label resting while nothing is chosen", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  host.style.setProperty("--wt-field-height", "70px");
  host.style.setProperty("--wt-font-size-md", "17px");
  const { field, label, trigger } = fieldParts(el);
  expect(field.getAttribute("part")).toBe("field");
  expect(field.contains(trigger)).toBe(true);
  expect(field.contains(label)).toBe(true);
  expect(trigger.classList.contains("field-control")).toBe(true);
  expect(field.getAttribute("data-label")).toBe("rest");
  expect(field.hasAttribute("data-compact")).toBe(false);
  expect(field.getBoundingClientRect().height).toBe(70);
  expect(getComputedStyle(label!).fontSize).toBe("17px");
  const fieldBox = field.getBoundingClientRect();
  const triggerBox = trigger.getBoundingClientRect();
  expect(triggerBox.width).toBe(fieldBox.width);
  expect(triggerBox.height).toBe(fieldBox.height);
});

for (const [what, attrs] of [
  ["a chosen value", 'value="vegan"'],
  ["a hint", 'hint="Pick the main one"'],
  ["a placeholder", 'placeholder="Choose a tag"'],
] as const) {
  test(`with ${what}, the trigger's label floats small at the top`, async () => {
    const el = await mountWith(`<wt-combobox label="Dietary tags" ${attrs}></wt-combobox>`);
    host.style.setProperty("--wt-font-size-sm", "11px");
    const { field, label } = fieldParts(el);
    expect(field.getAttribute("data-label")).toBe("float");
    expect(getComputedStyle(label!).fontSize).toBe("11px");
    expect(label!.getBoundingClientRect().top).toBeLessThan(
      field.getBoundingClientRect().top + field.getBoundingClientRect().height / 2,
    );
  });
}

test("a value chosen in the list, or set from code after the first render, floats the label", async () => {
  const picked = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  await userEvent.click(fieldParts(picked).trigger);
  await userEvent.click(optionRows(picked)[1]!);
  expect(fieldParts(picked).field.getAttribute("data-label")).toBe("float");

  const coded = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  expect(fieldParts(coded).field.getAttribute("data-label")).toBe("rest");
  coded.value = "vegan";
  await coded.updateComplete;
  expect(fieldParts(coded).field.getAttribute("data-label")).toBe("float");
});

test("a value naming no option leaves the label resting", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags" value="halal"></wt-combobox>');
  expect(fieldParts(el).field.getAttribute("data-label")).toBe("rest");
});

test("the chevron sits inside the field box, at least --wt-space-3 from its trailing edge", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags" value="vegan"></wt-combobox>');
  host.style.setProperty("--wt-space-3", "13px");
  const { field, chevron, trigger } = fieldParts(el);
  expect(trigger.contains(chevron)).toBe(true);
  const fieldBox = field.getBoundingClientRect();
  const chevronBox = chevron.getBoundingClientRect();
  expect(chevronBox.width).toBeGreaterThan(0);
  expect(fieldBox.right - chevronBox.right).toBeGreaterThanOrEqual(13);
  expect(chevronBox.left).toBeGreaterThan(fieldBox.left + fieldBox.width / 2);
  expect(chevronBox.top).toBeGreaterThanOrEqual(fieldBox.top);
  expect(chevronBox.bottom).toBeLessThanOrEqual(fieldBox.bottom);
});

test("focusing the closed trigger draws the focus line and label colour, and no focus ring of its own", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-field-label-focus", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  const { field, label, trigger } = fieldParts(el);
  el.focus();
  expect(el.shadowRoot!.activeElement).toBe(trigger);
  expect(getComputedStyle(field).boxShadow).toBe("rgb(1, 2, 3) 0px -3px 0px 0px inset");
  expect(getComputedStyle(label!).color).toBe("rgb(4, 5, 6)");
  expect(getComputedStyle(trigger).outlineStyle).toBe("none");
});

test("opening sets data-open, and with a search box the field box drops its focus marking while the list is open", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  host.style.setProperty("--wt-color-field-underline", "rgb(7, 7, 7)");
  host.style.setProperty("--wt-color-text-muted", "rgb(8, 8, 8)");
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  const { field, label, trigger, popup, chevron } = fieldParts(el);
  expect(getComputedStyle(chevron).color).toBe("rgb(8, 8, 8)");
  expect(field.hasAttribute("data-open")).toBe(false);
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(field.hasAttribute("data-open")).toBe(true));
  // Focus back on the trigger with the list still open is the one state where the field box holds
  // focus while open, so it is what tells data-open's override apart from plain focus-within.
  trigger.focus();
  expect(popup.matches(":popover-open")).toBe(true);
  expect(field.matches(":focus-within")).toBe(true);
  expect(getComputedStyle(field).boxShadow).toBe("rgb(7, 7, 7) 0px -1px 0px 0px inset");
  expect(getComputedStyle(label!).color).toBe("rgb(8, 8, 8)");
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(field.hasAttribute("data-open")).toBe(false));
  expect(getComputedStyle(field).boxShadow).toBe("rgb(1, 2, 3) 0px -2px 0px 0px inset");
});

test("with no search box, the field box keeps its focus marking while the list is open", async () => {
  const el = await mountWith('<wt-combobox label="Paper" search="never"></wt-combobox>');
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-field-label-focus", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  const { field, label, trigger, popup } = fieldParts(el);
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(field.hasAttribute("data-open")).toBe(true));
  expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector('[role="listbox"]'));
  expect(getComputedStyle(field).boxShadow).toBe("rgb(1, 2, 3) 0px -3px 0px 0px inset");
  expect(getComputedStyle(label!).color).toBe("rgb(4, 5, 6)");
  trigger.focus();
  expect(popup.matches(":popover-open")).toBe(true);
  expect(getComputedStyle(field).boxShadow).toBe("rgb(1, 2, 3) 0px -3px 0px 0px inset");
});

test("with no search box, disabling the field closes its list without a focus line in between", async () => {
  const el = await mountWith('<wt-combobox label="Paper" search="never"></wt-combobox>');
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-field-label-focus", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-text-muted", "rgb(16, 17, 18)");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  const { field, label, trigger, popup } = fieldParts(el);
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(field.hasAttribute("data-open")).toBe(true));
  el.disabled = true;
  await el.updateComplete;
  expect(popup.matches(":popover-open")).toBe(false);
  expect(field.hasAttribute("data-open")).toBe(true);
  expect(field.hasAttribute("data-disabled")).toBe(true);
  expect(getComputedStyle(field).boxShadow).toBe("none");
  expect(getComputedStyle(label!).color).toBe("rgb(16, 17, 18)");
});

test("with no search box, an invalid field keeps the danger line while the list is open", async () => {
  const el = await mountWith('<wt-combobox label="Paper" search="never" invalid></wt-combobox>');
  host.style.setProperty("--wt-color-danger", "rgb(13, 14, 15)");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  const { field, label, trigger } = fieldParts(el);
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(field.hasAttribute("data-open")).toBe(true));
  expect(getComputedStyle(field).boxShadow).toBe("rgb(13, 14, 15) 0px -3px 0px 0px inset");
  expect(getComputedStyle(label!).color).toBe("rgb(13, 14, 15)");
});

test("an error marks the field box invalid as the invalid property does", async () => {
  const withError = await mountWith(
    '<wt-combobox label="Dietary tags" error="Choose one"></wt-combobox>',
  );
  const plain = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  expect(fieldParts(withError).field.hasAttribute("data-invalid")).toBe(true);
  expect(fieldParts(plain).field.hasAttribute("data-invalid")).toBe(false);
});

test("a focused invalid trigger keeps the danger line and label", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags" invalid></wt-combobox>');
  host.style.setProperty("--wt-color-danger", "rgb(13, 14, 15)");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  el.focus();
  const { field, label } = fieldParts(el);
  expect(getComputedStyle(field).boxShadow).toBe("rgb(13, 14, 15) 0px -3px 0px 0px inset");
  expect(getComputedStyle(label!).color).toBe("rgb(13, 14, 15)");
});

test("the chosen label paints from the field-value token, and the placeholder muted", async () => {
  const chosen = await mountWith('<wt-combobox label="Dietary tags" value="vegan"></wt-combobox>');
  host.style.setProperty("--wt-color-field-value", "rgb(31, 32, 33)");
  expect(getComputedStyle(fieldParts(chosen).value).color).toBe("rgb(31, 32, 33)");
  expect(getComputedStyle(fieldParts(chosen).value).fontStyle).toBe("normal");

  const empty = await mountWith(
    '<wt-combobox label="Dietary tags" placeholder="Choose a tag"></wt-combobox>',
  );
  host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  expect(getComputedStyle(fieldParts(empty).value).color).toBe("rgb(7, 8, 9)");
});

test("each row is the dropdown row height tall, and a hovered row paints the page background", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  host.style.setProperty("--wt-dropdown-row-height", "53px");
  host.style.setProperty("--wt-color-bg", "rgb(4, 5, 6)");
  await userEvent.click(fieldParts(el).trigger);
  const rows = optionRows(el);
  expect(rows.map((row) => row.getBoundingClientRect().height)).toEqual([53, 53, 53]);
  await userEvent.hover(rows[2]!);
  expect(getComputedStyle(rows[2]!).backgroundColor).toBe("rgb(4, 5, 6)");
});

/** `count` choices; with `groups`, the first half under "A4 printers" and the rest under
 * "Receipt printers", as the till's invoice delivery list draws them. */
function printers(count: number, groups: boolean): ComboboxOption[] {
  return Array.from({ length: count }, (_, index) => ({
    value: String(index),
    label: `Printer ${index}`,
    ...(groups ? { group: index < count / 2 ? "A4 printers" : "Receipt printers" } : {}),
  }));
}

async function openList(options: ComboboxOption[]) {
  const el = await mountWith('<wt-combobox label="Deliver to"></wt-combobox>', options);
  await userEvent.click(fieldParts(el).trigger);
  const list = el.shadowRoot!.querySelector<HTMLElement>(".list")!;
  const row = optionRows(el)[0]!.getBoundingClientRect().height;
  return { el, list, row };
}

// The six-row cap leaves out the list's own padding, so even a plain list of six choices tucks its
// last row under the bottom edge by the top padding; a grouped list may do no more than that.
test("a list with two group headings and six choices shows every choice as a plain list of six does, unscrolled", async () => {
  const { el, list } = await openList(printers(6, true));
  expect(el.shadowRoot!.querySelectorAll(".group-heading")).toHaveLength(2);
  const bottom =
    list.getBoundingClientRect().bottom + parseFloat(getComputedStyle(list).paddingTop);
  expect(list.scrollTop).toBe(0);
  for (const row of optionRows(el)) {
    expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(bottom + 0.5);
  }
});

test("a plain list of seven choices is cut to six rows' height and scrolls", async () => {
  const { list, row } = await openList(printers(7, false));
  expect(list.getBoundingClientRect().height).toBeCloseTo(row * 6, 0);
  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
});

test("a grouped list of eight choices grows only by its headings among the first six, and scrolls", async () => {
  const { el, list, row } = await openList(printers(8, true));
  const headings = [...el.shadowRoot!.querySelectorAll(".group-heading")].map(
    (heading) => heading.getBoundingClientRect().height,
  );
  expect(list.getBoundingClientRect().height).toBeCloseTo(row * 6 + headings[0]! + headings[1]!, 0);
  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
});

test("the chosen row's label is bold with a tick at its trailing end, and no other row has either", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags" value="vegan"></wt-combobox>');
  host.style.setProperty("--wt-font-weight-bold", "800");
  host.style.setProperty("--wt-space-3", "13px");
  await userEvent.click(fieldParts(el).trigger);
  const rows = optionRows(el);
  const labelOf = (row: HTMLElement) => row.querySelector<HTMLElement>(".option-label")!;
  expect(rows.map((row) => getComputedStyle(labelOf(row)).fontWeight)).toEqual([
    "400",
    "800",
    "400",
  ]);
  expect(rows.map((row) => row.querySelectorAll('wt-icon[name="check"]').length)).toEqual([
    0, 1, 0,
  ]);
  const tick = rows[1]!.querySelector<HTMLElement>('wt-icon[name="check"]')!;
  expect(tick.getAttribute("aria-hidden")).toBe("true");
  expect(rows[1]!.lastElementChild).toBe(tick);
  expect(rows[1]!.getBoundingClientRect().right - tick.getBoundingClientRect().right).toBeCloseTo(
    13,
    0,
  );
});

test("the search box is outlined in the primary colour on the surface, and its area carries the first shadow", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  host.style.setProperty("--wt-color-surface", "rgb(1, 1, 1)");
  host.style.setProperty("--wt-color-primary", "rgb(2, 2, 2)");
  host.style.setProperty("--wt-field-line-width", "3px");
  host.style.setProperty("--wt-radius-md", "7px");
  host.style.setProperty("--wt-shadow-1", "rgb(3, 3, 3) 0px 2px 0px 0px");
  await userEvent.click(fieldParts(el).trigger);
  const search = searchBox(el);
  const style = getComputedStyle(search);
  expect(style.backgroundColor).toBe("rgb(1, 1, 1)");
  for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
    expect(style[`border${side}Color`]).toBe("rgb(2, 2, 2)");
    expect(style[`border${side}Style`]).toBe("solid");
    expect(style[`border${side}Width`]).toBe("3px");
  }
  expect(style.borderTopLeftRadius).toBe("7px");
  expect(style.borderBottomRightRadius).toBe("7px");
  const area = el.shadowRoot!.querySelector<HTMLElement>(".search-area")!;
  expect(area.contains(search)).toBe(true);
  expect(getComputedStyle(area).boxShadow).toBe("rgb(3, 3, 3) 0px 2px 0px 0px");
  expect(el.shadowRoot!.activeElement).toBe(search);
  expect(search.matches(":focus-visible")).toBe(true);
  expect(style.outlineStyle).toBe("none");
});

function manyOptions(count: number): ComboboxOption[] {
  return Array.from({ length: count }, (_, index) => ({
    value: String(index),
    label: `Option ${index}`,
  }));
}

test("the search box shows by default whatever the number of options", async () => {
  const el = await mountWith('<wt-combobox label="Paper"></wt-combobox>', manyOptions(2));
  expect(el.search).toBe("always");
  expect(el.shadowRoot!.querySelector(".search")).not.toBeNull();
});

test(`search="auto" shows the search box only above ${SEARCH_THRESHOLD} options`, async () => {
  expect(SEARCH_THRESHOLD).toBe(7);
  const seven = await mountWith(
    '<wt-combobox label="Paper" search="auto"></wt-combobox>',
    manyOptions(7),
  );
  expect(seven.shadowRoot!.querySelector(".search")).toBeNull();
  const eight = await mountWith(
    '<wt-combobox label="Paper" search="auto"></wt-combobox>',
    manyOptions(8),
  );
  expect(eight.shadowRoot!.querySelector(".search")).not.toBeNull();
});

test('search="never" shows no search box, even with many options or for a multiple choice', async () => {
  const many = await mountWith(
    '<wt-combobox label="Paper" search="never"></wt-combobox>',
    manyOptions(20),
  );
  expect(many.shadowRoot!.querySelector(".search")).toBeNull();
  const multiple = await mountWith(
    '<wt-combobox label="Paper" search="never" multiple></wt-combobox>',
    manyOptions(20),
  );
  expect(multiple.shadowRoot!.querySelector(".search")).toBeNull();
});

test('allow-add shows the search box even with search="never"', async () => {
  const el = await mountWith(
    '<wt-combobox label="Paper" search="never" allow-add></wt-combobox>',
    manyOptions(2),
  );
  expect(el.shadowRoot!.querySelector(".search")).not.toBeNull();
});

test("a list without a search box still opens and picks a clicked row", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags" search="never"></wt-combobox>');
  const { trigger, popup } = fieldParts(el);
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(true));
  await userEvent.click(optionRows(el)[2]!);
  expect(el.value).toBe("vegetarian");
  expect(popup.matches(":popover-open")).toBe(false);
});

test("an option's icon is drawn before its label and hidden from screen readers", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>', [
    { value: "vegan", label: "Vegan", icon: "leaf" },
    { value: "halal", label: "Halal" },
  ]);
  await userEvent.click(fieldParts(el).trigger);
  const [without, withIcon] = optionRows(el);
  const icon = withIcon!.querySelector<HTMLElement>('wt-icon[name="leaf"]')!;
  expect(icon.getAttribute("aria-hidden")).toBe("true");
  const label = withIcon!.querySelector<HTMLElement>(".option-label")!;
  expect(icon.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(icon.getBoundingClientRect().right).toBeLessThanOrEqual(
    label.getBoundingClientRect().left,
  );
  expect(without!.querySelector("wt-icon")).toBeNull();
  expect(withIcon!.textContent!.trim()).toBe("Vegan");
});

const DESCRIBED: ComboboxOption[] = [
  { value: "public", label: "Public", description: "Can be ordered on its own." },
  { value: "staff", label: "Staff only", description: "Only staff can order it on its own." },
  { value: "plain", label: "Plain" },
];

test("an option's description is a second line under its label, inside the row, muted and small", async () => {
  const el = await mountWith(
    '<wt-combobox label="Ordering" value="staff" preserve-order></wt-combobox>',
    DESCRIBED,
  );
  host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-font-size-sm", "11px");
  host.style.setProperty("--wt-font-weight-bold", "800");
  await userEvent.click(fieldParts(el).trigger);
  const [, staff] = optionRows(el);
  const label = staff!.querySelector<HTMLElement>(".option-label")!;
  const description = staff!.querySelector<HTMLElement>(".option-description")!;
  expect(description.textContent!.trim()).toBe("Only staff can order it on its own.");
  const row = staff!.getBoundingClientRect();
  const labelBox = label.getBoundingClientRect();
  const lineBox = description.getBoundingClientRect();
  expect(lineBox.top).toBeGreaterThanOrEqual(labelBox.bottom);
  expect(lineBox.left).toBeCloseTo(labelBox.left, 0);
  expect(lineBox.top).toBeGreaterThanOrEqual(row.top);
  expect(lineBox.bottom).toBeLessThanOrEqual(row.bottom);
  expect(getComputedStyle(description).color).toBe("rgb(7, 8, 9)");
  expect(getComputedStyle(description).fontSize).toBe("11px");
  // The chosen row's label is bold; its description is not.
  expect(getComputedStyle(label).fontWeight).toBe("800");
  expect(getComputedStyle(description).fontWeight).toBe("400");
  // The tick still ends the row.
  expect(staff!.lastElementChild).toBe(staff!.querySelector('wt-icon[name="check"]'));
});

test("a screen reader names a described option by both its lines, so it hears the description with the row", async () => {
  const el = await mountWith(
    '<wt-combobox label="Ordering" preserve-order></wt-combobox>',
    DESCRIBED,
  );
  await userEvent.click(fieldParts(el).trigger);
  const [, staff, plain] = optionRows(el);
  await expect
    .element(page.elementLocator(staff!))
    .toHaveAccessibleName("Staff only Only staff can order it on its own.");
  await expect.element(page.elementLocator(staff!)).toHaveAccessibleDescription("");
  await expect.element(page.elementLocator(plain!)).toHaveAccessibleName("Plain");
  await expect.element(page.elementLocator(plain!)).toHaveAccessibleDescription("");
});

test("after filtering, the active row is still named by its own two lines", async () => {
  const el = await mountWith(
    '<wt-combobox label="Ordering" search="always" preserve-order></wt-combobox>',
    [
      ...DESCRIBED,
      { value: "meal", label: "Staff meal", description: "Given to staff at no charge." },
    ],
  );
  await userEvent.click(fieldParts(el).trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.type(search, "staff");
  await userEvent.keyboard("{ArrowDown}");
  expect(optionRows(el).map((row) => row.querySelector(".option-label")!.textContent)).toEqual([
    "Staff only",
    "Staff meal",
  ]);
  const active = el.shadowRoot!.getElementById(search.getAttribute("aria-activedescendant")!)!;
  expect(active).toBe(optionRows(el)[1]);
  await expect
    .element(page.elementLocator(active))
    .toHaveAccessibleName("Staff meal Given to staff at no charge.");
  await expect.element(page.elementLocator(active)).toHaveAccessibleDescription("");
});

test("an option without a description, or with an empty one, draws its label alone, with no second line and no labelledby or describedby", async () => {
  const el = await mountWith('<wt-combobox label="Ordering" preserve-order></wt-combobox>', [
    ...DESCRIBED,
    { value: "blank", label: "Blank", description: "" },
  ]);
  await userEvent.click(fieldParts(el).trigger);
  for (const row of optionRows(el).slice(2)) {
    expect(row.querySelector(".option-description")).toBeNull();
    expect(row.hasAttribute("aria-describedby")).toBe(false);
    expect(row.hasAttribute("aria-labelledby")).toBe(false);
    expect([...row.children].map((child) => child.className)).toEqual(["option-label"]);
  }
});

test("the closed field shows the chosen option's label alone, without its description", async () => {
  const el = await mountWith(
    '<wt-combobox label="Ordering" value="public" preserve-order></wt-combobox>',
    DESCRIBED,
  );
  expect(fieldParts(el).value.textContent!.trim()).toBe("Public");
  expect(fieldParts(el).trigger.hasAttribute("aria-describedby")).toBe(false);
  // Closed, the list is not drawn, so its descriptions are not on screen either.
  expect(fieldParts(el).popup.checkVisibility()).toBe(false);
});

test("a long description wraps inside the panel rather than widening it", async () => {
  const { el, trigger, popup } = await mountCombobox(
    '<wt-combobox label="Ordering" search="never"></wt-combobox>',
  );
  el.options = [
    { value: "a", label: "A", description: "Only staff can order it on its own. ".repeat(4) },
  ];
  el.style.cssText = "position: fixed; left: 40px; top: 40px; width: 240px";
  await el.updateComplete;
  await userEvent.click(trigger);
  await new Promise(requestAnimationFrame);
  const description = el.shadowRoot!.querySelector<HTMLElement>(".option-description")!;
  expect(popup.getBoundingClientRect().width).toBeCloseTo(240, 0);
  expect(description.getBoundingClientRect().right).toBeLessThanOrEqual(
    popup.getBoundingClientRect().right,
  );
  expect(description.getClientRects().length).toBeGreaterThan(0);
  expect(description.getBoundingClientRect().height).toBeGreaterThan(
    2 * el.shadowRoot!.querySelector<HTMLElement>(".option-label")!.getBoundingClientRect().height,
  );
});

const WITH_DISABLED: ComboboxOption[] = [
  { value: "rye", label: "Rye" },
  { value: "wine", label: "Wine", disabled: true, description: "Has variants." },
  { value: "olives", label: "Olives" },
];

/** Playwright waits for an aria-disabled element to become enabled before clicking it; a person can
 * still press a greyed row. */
const FORCE = { force: true } as const;

function changesOf(el: WtCombobox): unknown[] {
  const changes: unknown[] = [];
  el.addEventListener("wt-change", (event) => changes.push((event as CustomEvent).detail));
  return changes;
}

test("a disabled option is marked aria-disabled and drawn in the muted token, its label and its description alike", async () => {
  const el = await mountWith(
    '<wt-combobox label="Product" preserve-order></wt-combobox>',
    WITH_DISABLED,
  );
  host.style.setProperty("--wt-color-text", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  await userEvent.click(fieldParts(el).trigger);
  const [rye, wine] = optionRows(el);
  expect(wine!.getAttribute("aria-disabled")).toBe("true");
  expect(rye!.hasAttribute("aria-disabled")).toBe(false);
  expect(getComputedStyle(wine!.querySelector(".option-label")!).color).toBe("rgb(7, 8, 9)");
  expect(getComputedStyle(wine!.querySelector(".option-description")!).color).toBe("rgb(7, 8, 9)");
  expect(getComputedStyle(rye!.querySelector(".option-label")!).color).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(wine!).cursor).toBe("not-allowed");
  expect(getComputedStyle(rye!).cursor).toBe("pointer");
});

test("a hovered disabled option does not paint the hover background a choosable one does", async () => {
  const el = await mountWith(
    '<wt-combobox label="Product" preserve-order></wt-combobox>',
    WITH_DISABLED,
  );
  host.style.setProperty("--wt-color-bg", "rgb(4, 5, 6)");
  await userEvent.click(fieldParts(el).trigger);
  const [rye, wine] = optionRows(el);
  await userEvent.hover(wine!);
  expect(getComputedStyle(wine!).backgroundColor).not.toBe("rgb(4, 5, 6)");
  await userEvent.hover(rye!);
  expect(getComputedStyle(rye!).backgroundColor).toBe("rgb(4, 5, 6)");
});

test("a disabled primary row draws its label and icon in the muted token, not the primary one", async () => {
  const el = await mountWith('<wt-combobox label="Members"></wt-combobox>', [
    { value: "new-staff", label: "New member…", icon: "leaf", primary: true, disabled: true },
    { value: "new-station", label: "New station…", icon: "leaf", primary: true },
  ]);
  host.style.setProperty("--wt-color-text-muted", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-primary-text", "rgb(7, 8, 9)");
  await userEvent.click(fieldParts(el).trigger);
  const [disabled, enabled] = optionRows(el);
  expect(disabled!.getAttribute("aria-disabled")).toBe("true");
  expect(getComputedStyle(disabled!).color).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(disabled!.querySelector("wt-icon")!).color).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(enabled!).color).toBe("rgb(7, 8, 9)");
  expect(getComputedStyle(enabled!.querySelector("wt-icon")!).color).toBe("rgb(7, 8, 9)");
});

test("clicking a disabled option chooses nothing, sends no change and leaves the list open", async () => {
  const el = await mountWith(
    '<wt-combobox label="Product" preserve-order></wt-combobox>',
    WITH_DISABLED,
  );
  const changes = changesOf(el);
  await userEvent.click(fieldParts(el).trigger);
  await userEvent.click(optionRows(el)[1]!, FORCE);
  expect(el.value).toBe("");
  expect(changes).toEqual([]);
  expect(fieldParts(el).popup.matches(":popover-open")).toBe(true);
  // A choosable row still chooses afterwards.
  await userEvent.click(optionRows(el)[2]!);
  expect(changes).toEqual([{ value: "olives" }]);
});

test("the arrows reach a disabled option, and Enter on it chooses nothing and submits nothing", async () => {
  const el = await mountWith(
    '<wt-combobox label="Product" preserve-order></wt-combobox>',
    WITH_DISABLED,
  );
  const changes = changesOf(el);
  await userEvent.click(fieldParts(el).trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  expect(search.getAttribute("aria-activedescendant")).toBe(optionRows(el)[1]!.id);
  const [enterPrevented] = pressKeys(search, "Enter");
  expect(enterPrevented).toBe(true);
  await el.updateComplete;
  expect(el.value).toBe("");
  expect(changes).toEqual([]);
  expect(fieldParts(el).popup.matches(":popover-open")).toBe(true);
  await userEvent.keyboard("{ArrowDown}{Enter}");
  expect(changes).toEqual([{ value: "olives" }]);
});

test("without a search box, Enter and Space on a disabled option choose nothing", async () => {
  const el = await mountWith(
    '<wt-combobox label="Product" search="never" preserve-order></wt-combobox>',
    WITH_DISABLED,
  );
  const changes = changesOf(el);
  await userEvent.click(fieldParts(el).trigger);
  const list = el.shadowRoot!.querySelector<HTMLElement>(".list")!;
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  expect(list.getAttribute("aria-activedescendant")).toBe(optionRows(el)[1]!.id);
  expect(pressKeys(list, "Enter", " ")).toEqual([true, true]);
  await el.updateComplete;
  expect(el.value).toBe("");
  expect(changes).toEqual([]);
  expect(fieldParts(el).popup.matches(":popover-open")).toBe(true);
});

test("in a multiple choice, a disabled option is never toggled on", async () => {
  const el = await mountWith(
    '<wt-combobox label="Product" multiple preserve-order></wt-combobox>',
    WITH_DISABLED,
  );
  const changes = changesOf(el);
  await userEvent.click(fieldParts(el).trigger);
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
  await userEvent.click(optionRows(el)[1]!, FORCE);
  expect(el.values).toEqual([]);
  expect(changes).toEqual([]);
});

test("a disabled action row sends no action", async () => {
  const el = await mountWith('<wt-combobox label="Unit"></wt-combobox>', [
    { value: "add-unit", label: "Add unit…", action: true, disabled: true },
  ]);
  const actions = vi.fn();
  el.addEventListener("wt-combobox-action", actions);
  await userEvent.click(fieldParts(el).trigger);
  await userEvent.click(optionRows(el)[0]!, FORCE);
  await userEvent.keyboard("{ArrowDown}{Enter}");
  expect(actions).not.toHaveBeenCalled();
});

test("a search finds a disabled option and shows it with its description, named by both its lines", async () => {
  const el = await mountWith(
    '<wt-combobox label="Product" preserve-order></wt-combobox>',
    WITH_DISABLED,
  );
  await userEvent.click(fieldParts(el).trigger);
  await userEvent.type(el.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "wi");
  const rows = optionRows(el);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.getAttribute("aria-disabled")).toBe("true");
  expect(el.shadowRoot!.querySelector(".empty")).toBeNull();
  await expect.element(page.elementLocator(rows[0]!)).toHaveAccessibleName("Wine Has variants.");
  await expect.element(page.elementLocator(rows[0]!)).toHaveAccessibleDescription("");
});

test("type-ahead on a closed list without a search box steps over a disabled option", async () => {
  const el = await mountWith('<wt-combobox label="Pantry" search="never"></wt-combobox>', [
    { value: "pepper", label: "Pepper", disabled: true },
    { value: "paper", label: "Paper" },
  ]);
  const changes = changesOf(el);
  fieldParts(el).trigger.focus();
  pressKeys(fieldParts(el).trigger, "p");
  await el.updateComplete;
  expect(el.value).toBe("paper");
  expect(changes).toEqual([{ value: "paper" }]);
});

test("type-ahead in an open list without a search box moves onto a disabled option, as the arrows do", async () => {
  const el = await mountWith('<wt-combobox label="Pantry" search="never"></wt-combobox>', [
    { value: "pepper", label: "Pepper", disabled: true },
    { value: "paper", label: "Paper" },
  ]);
  const changes = changesOf(el);
  await userEvent.click(fieldParts(el).trigger);
  const list = el.shadowRoot!.querySelector<HTMLElement>(".list")!;
  pressKeys(list, "p");
  await el.updateComplete;
  expect(list.getAttribute("aria-activedescendant")).toBe(optionRows(el)[0]!.id);
  expect(changes).toEqual([]);
});

const GROUPED: ComboboxOption[] = [
  { value: "ana", label: "Ann", group: "Staff" },
  { value: "luis", label: "Lewis", group: "Staff" },
  { value: "bar", label: "Bar", group: "Stations" },
  { value: "grill", label: "Grill", group: "Stations" },
];

test("options sharing a group render under one heading, inside a group the heading names", async () => {
  const el = await mountWith('<wt-combobox label="Members"></wt-combobox>', GROUPED);
  await userEvent.click(fieldParts(el).trigger);
  const groups = [...el.shadowRoot!.querySelectorAll<HTMLElement>('[role="group"]')];
  expect(groups).toHaveLength(2);
  const listbox = el.shadowRoot!.querySelector('[role="listbox"]')!;
  for (const [index, name] of ["Staff", "Stations"].entries()) {
    const group = groups[index]!;
    expect(listbox.contains(group)).toBe(true);
    const heading = el.shadowRoot!.getElementById(group.getAttribute("aria-labelledby")!)!;
    expect(heading.textContent!.trim()).toBe(name);
    expect(heading.getAttribute("role")).not.toBe("option");
    expect(heading.closest('[role="option"]')).toBeNull();
  }
  expect(
    groups.map((group) =>
      [...group.querySelectorAll('[role="option"]')].map((row) => row.textContent!.trim()),
    ),
  ).toEqual([
    ["Ann", "Lewis"],
    ["Bar", "Grill"],
  ]);
});

test("ungrouped options render without a group", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  await userEvent.click(fieldParts(el).trigger);
  expect(el.shadowRoot!.querySelector('[role="group"]')).toBeNull();
});

test("a group split by an ungrouped option starts a new heading when it resumes", async () => {
  const el = await mountWith('<wt-combobox label="Members"></wt-combobox>', [
    { value: "ana", label: "Ann", group: "Staff" },
    { value: "none", label: "Nobody" },
    { value: "luis", label: "Lewis", group: "Staff" },
  ]);
  await userEvent.click(fieldParts(el).trigger);
  const groups = [...el.shadowRoot!.querySelectorAll('[role="group"]')];
  expect(groups.map((group) => group.textContent!.replace(/\s+/g, " ").trim())).toEqual([
    "Staff Ann",
    "Staff Lewis",
  ]);
  expect(optionRows(el).map((row) => row.textContent!.trim())).toEqual(["Ann", "Nobody", "Lewis"]);
});

const WITH_PRIMARY: ComboboxOption[] = [
  { value: "ana", label: "Ann", group: "Staff" },
  { value: "new-staff", label: "New member…", group: "Staff", icon: "check", primary: true },
  { value: "bar", label: "Bar", group: "Stations" },
];

test("a primary row paints its label and icon in the primary token, hovered or not, and no other row does", async () => {
  const el = await mountWith('<wt-combobox label="Members"></wt-combobox>', WITH_PRIMARY);
  host.style.setProperty("--wt-color-primary-text", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-bg", "rgb(4, 5, 6)");
  await userEvent.click(fieldParts(el).trigger);
  const [plain, primary, other] = optionRows(el);
  expect(getComputedStyle(primary!).color).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(primary!.querySelector("wt-icon")!).color).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(plain!).color).not.toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(other!).color).not.toBe("rgb(1, 2, 3)");
  await userEvent.hover(primary!);
  expect(getComputedStyle(primary!).backgroundColor).toBe("rgb(4, 5, 6)");
  expect(getComputedStyle(primary!).color).toBe("rgb(1, 2, 3)");
});

test("an action row is not painted in the primary token unless it asks to be", async () => {
  const el = await mountWith('<wt-combobox label="Unit"></wt-combobox>', [
    { value: "kg", label: "Kilogram" },
    { value: "add-unit", label: "Add unit…", action: true },
  ]);
  host.style.setProperty("--wt-color-primary-text", "rgb(1, 2, 3)");
  await userEvent.click(fieldParts(el).trigger);
  expect(getComputedStyle(optionRows(el)[1]!).color).not.toBe("rgb(1, 2, 3)");
});

test("a primary row sharing a group sits last inside that group", async () => {
  const el = await mountWith('<wt-combobox label="Members"></wt-combobox>', WITH_PRIMARY);
  await userEvent.click(fieldParts(el).trigger);
  const groups = [...el.shadowRoot!.querySelectorAll<HTMLElement>('[role="group"]')];
  expect(
    groups.map((group) =>
      [...group.querySelectorAll('[role="option"]')].map((row) => row.textContent!.trim()),
    ),
  ).toEqual([["Ann", "New member…"], ["Bar"]]);
});

const WITH_ACTION: ComboboxOption[] = [
  { value: "kg", label: "Kilogram" },
  { value: "add-unit", label: "Add unit…", action: true },
];

test("clicking an action row announces it, closes the list, and never changes the value", async () => {
  const el = await mountWith('<wt-combobox label="Unit" value="kg"></wt-combobox>', WITH_ACTION);
  const changed = vi.fn();
  const actions: string[] = [];
  el.addEventListener("wt-change", changed);
  el.addEventListener("wt-combobox-action", (event) =>
    actions.push((event as CustomEvent<{ value: string }>).detail.value),
  );
  const { trigger, popup } = fieldParts(el);
  await userEvent.click(trigger);
  const row = optionRows(el)[1]!;
  expect(row.getAttribute("aria-selected")).toBe("false");
  await userEvent.click(row);
  expect(actions).toEqual(["add-unit"]);
  expect(el.value).toBe("kg");
  expect(changed).not.toHaveBeenCalled();
  expect(popup.matches(":popover-open")).toBe(false);
  expect(el.shadowRoot!.activeElement).toBe(trigger);
});

test("a screen's own rule for the action-option part draws on the action row alone", async () => {
  // The dashboard's extra list form (extra-list-form.ts) rules a line above its picker's "New product" action row.
  const el = (await mountInShadowRoot(
    '<wt-combobox label="Product" preserve-order></wt-combobox>' +
      "<style>wt-combobox::part(action-option) { border-block-start: 3px solid rgb(1, 2, 3); }</style>",
  )) as WtCombobox;
  el.options = [
    { value: "cola", label: "Cola" },
    { value: "new-product", label: "New product", action: true, primary: true },
  ];
  await el.updateComplete;
  fieldParts(el).trigger.click();
  await el.updateComplete;
  expect(optionRows(el).map((row) => getComputedStyle(row).borderTopWidth)).toEqual(["0px", "3px"]);
});

test("an action row is never shown as chosen, even when the value matches it", async () => {
  const el = await mountWith(
    '<wt-combobox label="Unit" value="add-unit"></wt-combobox>',
    WITH_ACTION,
  );
  await userEvent.click(fieldParts(el).trigger);
  expect(optionRows(el).map((row) => row.getAttribute("aria-selected"))).toEqual([
    "false",
    "false",
  ]);
  expect(el.shadowRoot!.querySelector('wt-icon[name="check"]')).toBeNull();
});

test("wt-combobox-action bubbles out of shadow roots, and its click stops at the component", async () => {
  const el = (await mountInShadowRoot('<wt-combobox label="Unit"></wt-combobox>')) as WtCombobox;
  el.options = WITH_ACTION;
  await el.updateComplete;
  let received: CustomEvent<{ value: string }> | undefined;
  const listener = (event: Event) => (received = event as CustomEvent<{ value: string }>);
  document.addEventListener("wt-combobox-action", listener, { once: true });
  const pageClicks = vi.fn();
  document.addEventListener("click", pageClicks);
  try {
    el.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!.click();
    await el.updateComplete;
    pageClicks.mockClear();
    optionRows(el)[1]!.click();
  } finally {
    document.removeEventListener("click", pageClicks);
  }
  expect(received?.detail).toEqual({ value: "add-unit" });
  expect(received?.bubbles).toBe(true);
  expect(received?.composed).toBe(true);
  expect(pageClicks).not.toHaveBeenCalled();
});

test("a disabled combobox refuses an action row", async () => {
  const el = await mountWith('<wt-combobox label="Unit"></wt-combobox>', WITH_ACTION);
  const actions = vi.fn();
  el.addEventListener("wt-combobox-action", actions);
  el.disabled = true;
  await el.updateComplete;
  optionRows(el)[1]!.click();
  expect(actions).not.toHaveBeenCalled();
});

test("a hint describes the trigger through a hidden paragraph, before the error", async () => {
  const el = await mountWith(
    '<wt-combobox label="Dietary tags" hint="Pick the main one" error="Choose one"></wt-combobox>',
  );
  const { trigger } = fieldParts(el);
  const hint = el.shadowRoot!.querySelector<HTMLElement>("[data-hint]")!;
  const error = el.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
  expect(hint.textContent).toBe("Pick the main one");
  expect(trigger.getAttribute("aria-describedby")).toBe(`${hint.id} ${error.id}`);
  expect(hint.id).toMatch(/^wt-combobox-hint-\d+$/);
  expect(hint.getBoundingClientRect().width).toBeLessThanOrEqual(1);
  expect(getComputedStyle(hint).position).toBe("absolute");
});

test("the hint shows as the trigger's placeholder while nothing is chosen, and a placeholder wins over it", async () => {
  const el = await mountWith(
    '<wt-combobox label="Dietary tags" hint="Pick the main one"></wt-combobox>',
  );
  const { value } = fieldParts(el);
  expect(value.textContent!.trim()).toBe("Pick the main one");
  expect(value.classList.contains("placeholder")).toBe(true);
  el.value = "vegan";
  await el.updateComplete;
  expect(value.textContent!.trim()).toBe("Vegan");

  const both = await mountWith(
    '<wt-combobox label="Dietary tags" hint="Pick the main one" placeholder="Choose a tag"></wt-combobox>',
  );
  expect(fieldParts(both).value.textContent!.trim()).toBe("Choose a tag");
});

test("a combobox with no hint renders no hint paragraph", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  expect(el.shadowRoot!.querySelector("[data-hint]")).toBeNull();
});

test("hide-label draws no label, names the trigger by its label, and makes the field compact", async () => {
  const el = await mountWith('<wt-combobox label="Course" hide-label></wt-combobox>');
  host.style.setProperty("--wt-tap-min", "47px");
  el.value = "vegan";
  await el.updateComplete;
  const { field, trigger } = fieldParts(el);
  expect(el.shadowRoot!.querySelector("label")).toBeNull();
  await expect.element(page.elementLocator(trigger)).toHaveAccessibleName("Course Vegan");
  expect(field.hasAttribute("data-compact")).toBe(true);
  expect(field.getBoundingClientRect().height).toBe(47);
  expect(trigger.getBoundingClientRect().height).toBe(47);
});

test("a combobox named only by aria-label is compact too", async () => {
  const el = await mountWith('<wt-combobox aria-label="Course"></wt-combobox>');
  host.style.setProperty("--wt-tap-min", "47px");
  const { field } = fieldParts(el);
  expect(field.hasAttribute("data-compact")).toBe(true);
  expect(field.getBoundingClientRect().height).toBe(47);
});

test("places field help beside the field box, nesting it in neither the label nor the box", async () => {
  const el = (await mount(
    '<wt-combobox label="Dietary tags"><button slot="help">?</button></wt-combobox>',
  )) as WtCombobox;
  const { field, label } = fieldParts(el);
  const slot = el.shadowRoot!.querySelector<HTMLSlotElement>('slot[name="help"]')!;
  expect(label!.contains(slot)).toBe(false);
  expect(field.contains(slot)).toBe(false);
  expect(slot.assignedElements()[0]?.textContent).toBe("?");
});

test("field help sits outside the field box, at its trailing side and centred on it", async () => {
  const el = (await mount(
    '<wt-combobox label="Dietary tags"><button slot="help">?</button></wt-combobox>',
  )) as WtCombobox;
  const fieldBox = fieldParts(el).field.getBoundingClientRect();
  const helpBox = el.querySelector("button")!.getBoundingClientRect();
  expect(helpBox.left).toBeGreaterThanOrEqual(fieldBox.right);
  expect(
    Math.abs(helpBox.top + helpBox.height / 2 - (fieldBox.top + fieldBox.height / 2)),
  ).toBeLessThanOrEqual(1);
});

test("a long chosen label at phone width is one line cut with an ellipsis, ending before the chevron", async () => {
  const long =
    "Set lunch with a starter, a main course, a dessert, bread and a drink included for the table "
      .repeat(2)
      .slice(0, 120);
  expect(long).toHaveLength(120);
  const el = await mountWith('<wt-combobox label="Menu" value="long"></wt-combobox>', [
    { value: "long", label: long },
  ]);
  host.style.width = "390px";
  const short = await mountWith('<wt-combobox label="Menu" value="short"></wt-combobox>', [
    { value: "short", label: "Menu" },
  ]);
  host.style.width = "390px";
  const { value, chevron, field } = fieldParts(el);
  expect(value.textContent!.trim()).toBe(long);
  expect(getComputedStyle(value).textOverflow).toBe("ellipsis");
  expect(value.scrollWidth).toBeGreaterThan(value.clientWidth);
  expect(value.getBoundingClientRect().height).toBe(
    fieldParts(short).value.getBoundingClientRect().height,
  );
  expect(value.getBoundingClientRect().right).toBeLessThanOrEqual(
    chevron.getBoundingClientRect().left,
  );
  expect(field.getBoundingClientRect().width).toBeLessThanOrEqual(390);
});

test("a long label stops short of the chevron", async () => {
  const el = await mountWith(
    `<wt-combobox label="${"The kitchen station this product is sent to ".repeat(3)}" value="vegan"></wt-combobox>`,
  );
  host.style.width = "390px";
  const { label, chevron } = fieldParts(el);
  expect(label!.getBoundingClientRect().right).toBeLessThanOrEqual(
    chevron.getBoundingClientRect().left,
  );
});

test("a press on a narrow field's resting label, where it covers the trigger's middle, opens the list", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  el.style.cssText = "position: fixed; left: 20px; top: 40px; width: 150px";
  await el.updateComplete;
  const { trigger, label, popup, field } = fieldParts(el);
  expect(field.getAttribute("data-label")).toBe("rest");
  const box = trigger.getBoundingClientRect();
  const atMiddle = el.shadowRoot!.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  expect(label!.contains(atMiddle)).toBe(true);
  // Forced only past Playwright's own check that nothing covers the trigger: the press still lands
  // at the trigger's middle, on the label, which is the path under test.
  await userEvent.click(trigger, { force: true });
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(true));
  expect(popup.getBoundingClientRect().height).toBeGreaterThan(0);
});

// The keyboard and screen-reader behaviour of a select (A178, spec section 7.2).

function listbox(el: WtCombobox): HTMLElement {
  return el.shadowRoot!.querySelector<HTMLElement>('[role="listbox"]')!;
}

function activeRowText(el: WtCombobox, owner: HTMLElement): string | undefined {
  const id = owner.getAttribute("aria-activedescendant");
  if (id === null) return undefined;
  const row = el.shadowRoot!.getElementById(id);
  expect(row?.getAttribute("role")).toBe("option");
  return row!.textContent!.trim();
}

/** Lets a key's release, and any click it would cause, run before the list is looked at. */
const afterRelease = () => new Promise((resolve) => setTimeout(resolve, 50));

for (const [name, keys] of [
  ["ArrowDown", "{ArrowDown}"],
  ["ArrowUp", "{ArrowUp}"],
  ["Alt+ArrowDown", "{Alt>}{ArrowDown}{/Alt}"],
  ["Enter", "{Enter}"],
  ["Space", " "],
] as const) {
  test(`${name} on the closed trigger opens the list with the chosen row active, and it stays open once released`, async () => {
    const el = await mountWith('<wt-combobox label="Dietary tags" value="vegan"></wt-combobox>');
    const { trigger, popup } = fieldParts(el);
    trigger.focus();
    await userEvent.keyboard(keys);
    await afterRelease();
    expect(popup.matches(":popover-open")).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(el.shadowRoot!.activeElement).toBe(searchBox(el));
    expect(activeRowText(el, searchBox(el))).toBe("Vegan");
    expect(el.value).toBe("vegan");
  });
}

test("Space on the closed trigger leaves the search box it opens empty", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  const { trigger } = fieldParts(el);
  trigger.focus();
  await userEvent.keyboard(" ");
  await afterRelease();
  expect(el.shadowRoot!.activeElement).toBe(searchBox(el));
  expect(searchBox(el).value).toBe("");
});

test("opening from the keyboard with nothing chosen makes the first row active", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(activeRowText(el, searchBox(el))).toBe("Gluten-free");
});

test("opening a multiple choice from the keyboard makes its first chosen row active", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags" multiple></wt-combobox>');
  el.values = ["vegetarian", "vegan"];
  await el.updateComplete;
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(activeRowText(el, searchBox(el))).toBe("Vegan");
});

test("opening an empty list from the keyboard makes no row active", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>', []);
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(fieldParts(el).popup.matches(":popover-open")).toBe(true);
  expect(searchBox(el).hasAttribute("aria-activedescendant")).toBe(false);
});

test("opening from the keyboard places the list under the trigger", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  el.style.cssText = "position: fixed; left: 120px; top: 40px; width: 240px";
  await el.updateComplete;
  const { trigger, popup } = fieldParts(el);
  trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  await new Promise(requestAnimationFrame);
  const box = popup.getBoundingClientRect();
  expect(box.width).toBeCloseTo(240, 0);
  expect(box.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
});

test("opening from the keyboard scrolls a half-hidden field just into view; a click leaves the page where it is", async () => {
  const wrapper = await mount(
    '<div style="height: 200px; overflow: auto"><div style="height: 300px"></div>' +
      '<wt-combobox label="Dietary tags" search="never"></wt-combobox><div style="height: 600px"></div></div>',
  );
  const el = wrapper.querySelector("wt-combobox") as WtCombobox;
  el.options = TAGS;
  await el.updateComplete;
  const { trigger, popup } = fieldParts(el);
  const halfHidden = () => {
    popup.hidePopover();
    wrapper.scrollTop = 300 + trigger.offsetHeight / 2 - 200;
    return wrapper.scrollTop;
  };

  const before = halfHidden();
  trigger.click();
  await el.updateComplete;
  expect(popup.matches(":popover-open")).toBe(true);
  expect(wrapper.scrollTop).toBe(before);

  halfHidden();
  trigger.focus({ preventScroll: true });
  pressKeys(trigger, "ArrowDown");
  await el.updateComplete;
  expect(popup.matches(":popover-open")).toBe(true);
  expect(trigger.getBoundingClientRect().bottom).toBeCloseTo(
    wrapper.getBoundingClientRect().bottom,
    0,
  );
});

test("a printable key on a closed searchable trigger opens the list with that character searched for", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  const { trigger, popup } = fieldParts(el);
  trigger.focus();
  await userEvent.keyboard("v");
  await afterRelease();
  expect(popup.matches(":popover-open")).toBe(true);
  expect(searchBox(el).value).toBe("v");
  expect(el.shadowRoot!.activeElement).toBe(searchBox(el));
  expect(optionRows(el).map((row) => row.textContent!.trim())).toEqual(["Vegan", "Vegetarian"]);
  expect(activeRowText(el, searchBox(el))).toBe("Vegan");
});

/** Dispatched in one turn, so the keys always fall inside type-ahead's 500 ms however slow the
 * runner; reports, per key, whether the component cancelled it. */
function pressKeys(target: HTMLElement, ...keys: string[]): boolean[] {
  return keys.map(
    (key) =>
      !target.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, composed: true, cancelable: true }),
      ),
  );
}

const PANTRY: ComboboxOption[] = [
  { value: "new", label: "Pack a new one…", action: true },
  { value: "olive", label: "Olive" },
  { value: "pepper", label: "Pepper" },
  { value: "paper", label: "Paper" },
  { value: "pasta", label: "Pasta" },
];

test("typing on a closed list without a search box chooses the first option starting with the typed text, without opening", async () => {
  const el = await mountWith(
    '<wt-combobox label="Pantry" search="never" preserve-order></wt-combobox>',
    PANTRY,
  );
  const changes: string[] = [];
  el.addEventListener("wt-change", (event) =>
    changes.push((event as CustomEvent<{ value: string }>).detail.value),
  );
  const { trigger, popup, value } = fieldParts(el);
  trigger.focus();
  pressKeys(trigger, "p", "a");
  await el.updateComplete;
  expect(el.value).toBe("paper");
  expect(changes).toEqual(["pepper", "paper"]);
  expect(popup.matches(":popover-open")).toBe(false);
  expect(value.textContent!.trim()).toBe("Paper");
  expect(el.shadowRoot!.activeElement).toBe(trigger);
});

test("type-ahead that matches the option already chosen sends no change", async () => {
  const el = await mountWith(
    '<wt-combobox label="Pantry" search="never" value="olive" preserve-order></wt-combobox>',
    PANTRY,
  );
  const changed = vi.fn();
  el.addEventListener("wt-change", changed);
  fieldParts(el).trigger.focus();
  pressKeys(fieldParts(el).trigger, "o", "l");
  expect(el.value).toBe("olive");
  expect(changed).not.toHaveBeenCalled();
});

test("type-ahead that matches nothing leaves the value alone", async () => {
  const el = await mountWith(
    '<wt-combobox label="Pantry" search="never" value="olive" preserve-order></wt-combobox>',
    PANTRY,
  );
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("z");
  expect(el.value).toBe("olive");
});

test("the typed text starts again 500 ms after the last key", async () => {
  const el = await mountWith(
    '<wt-combobox label="Pantry" search="never" preserve-order></wt-combobox>',
    PANTRY,
  );
  const { trigger } = fieldParts(el);
  // Dispatched rather than typed: the page's timers are faked here, and a real keystroke travels
  // through the test runner, which needs them.
  const press = (key: string) =>
    trigger.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    press("p");
    press("a");
    expect(el.value).toBe("paper");
    vi.advanceTimersByTime(499);
    press("s");
    expect(el.value).toBe("pasta");
    vi.advanceTimersByTime(500);
    press("o");
    expect(el.value).toBe("olive");
  } finally {
    vi.useRealTimers();
  }
});

test("a repeated first letter steps through the options starting with it", async () => {
  const el = await mountWith(
    '<wt-combobox label="Pantry" search="never" preserve-order></wt-combobox>',
    PANTRY,
  );
  const { trigger } = fieldParts(el);
  const press = (key: string) =>
    trigger.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const seen: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      press("p");
      seen.push(el.value);
      vi.advanceTimersByTime(500);
    }
    expect(seen).toEqual(["pepper", "paper", "pasta", "pepper"]);
  } finally {
    vi.useRealTimers();
  }
});

test("the same letter pressed again inside 500 ms steps on to the next option starting with it, on a closed trigger", async () => {
  const el = await mountWith(
    '<wt-combobox label="Pantry" search="never" preserve-order></wt-combobox>',
    PANTRY,
  );
  const { trigger } = fieldParts(el);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const seen: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      pressKeys(trigger, "p");
      seen.push(el.value);
      vi.advanceTimersByTime(100);
    }
    expect(seen).toEqual(["pepper", "paper", "pasta", "pepper"]);
  } finally {
    vi.useRealTimers();
  }
});

test("the same letter pressed again inside 500 ms steps on to the next row starting with it, in an open list", async () => {
  const el = await mountWith(
    '<wt-combobox label="Pantry" search="never" preserve-order></wt-combobox>',
    PANTRY,
  );
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  const list = listbox(el);
  expect(activeRowText(el, list)).toBe("Pack a new one…");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const seen: (string | undefined)[] = [];
    for (let i = 0; i < 4; i += 1) {
      pressKeys(list, "p");
      await el.updateComplete;
      seen.push(activeRowText(el, list));
      vi.advanceTimersByTime(100);
    }
    expect(seen).toEqual(["Pepper", "Paper", "Pasta", "Pepper"]);
    expect(el.value).toBe("");
  } finally {
    vi.useRealTimers();
  }
});

/** Sorted by label without preserve-order: Olive, Pickle, Pita. */
const JARS: ComboboxOption[] = [
  { value: "pita", label: "Pita" },
  { value: "olive", label: "Olive" },
  { value: "pickle", label: "Pickle" },
];

test("a second letter that still matches the option type-ahead reached keeps it, rather than going back to an earlier match", async () => {
  const el = await mountWith(
    '<wt-combobox label="Jar" search="never" value="pickle"></wt-combobox>',
    JARS,
  );
  const changes = changesOf(el);
  const { trigger, popup } = fieldParts(el);
  trigger.focus();
  expect(pressKeys(trigger, "p", "i")).toEqual([true, true]);
  await el.updateComplete;
  expect(el.value).toBe("pita");
  expect(changes).toEqual([{ value: "pita" }]);
  expect(popup.matches(":popover-open")).toBe(false);
});

test("type-ahead that matches nothing keeps an option chosen further down the list", async () => {
  const el = await mountWith(
    '<wt-combobox label="Jar" search="never" value="pita"></wt-combobox>',
    JARS,
  );
  const changes = changesOf(el);
  fieldParts(el).trigger.focus();
  pressKeys(fieldParts(el).trigger, "z");
  await el.updateComplete;
  expect(el.value).toBe("pita");
  expect(changes).toEqual([]);
});

test("type-ahead skips a busy option sorted first on a closed trigger, and lands on it in an open list", async () => {
  // The till's card reader picker (pay-equipment.ts) disables a busy reader.
  const readers: ComboboxOption[] = [
    { value: "r2", label: "Reader 2" },
    { value: "r1", label: "Reader 1", disabled: true },
  ];
  const el = await mountWith('<wt-combobox label="Reader" search="never"></wt-combobox>', readers);
  const changes = changesOf(el);
  const { trigger } = fieldParts(el);
  trigger.focus();
  pressKeys(trigger, "r");
  await el.updateComplete;
  expect(el.value).toBe("r2");
  expect(changes).toEqual([{ value: "r2" }]);

  const open = await mountWith(
    '<wt-combobox label="Reader" search="never"></wt-combobox>',
    readers,
  );
  await userEvent.click(fieldParts(open).trigger);
  const list = listbox(open);
  pressKeys(list, "r");
  await open.updateComplete;
  expect(activeRowText(open, list)).toBe("Reader 1");
  expect(open.value).toBe("");
});

test("each key restarts type-ahead's 500 ms, so a slow word is still read whole", async () => {
  // The till's receipt printer picker (pay-equipment.ts) lists printers in the order they arrive.
  const el = await mountWith(
    '<wt-combobox label="Receipt printer" search="never" preserve-order></wt-combobox>',
    [
      { value: "office", label: "Office" },
      { value: "patio", label: "Patio" },
      { value: "pantry", label: "Pantry" },
      { value: "pass", label: "Pass" },
    ],
  );
  const { trigger } = fieldParts(el);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    pressKeys(trigger, "p");
    vi.advanceTimersByTime(300);
    pressKeys(trigger, "a");
    vi.advanceTimersByTime(300);
    pressKeys(trigger, "s");
    expect(el.value).toBe("pass");
  } finally {
    vi.useRealTimers();
  }
});

test("the arrow keys are kept from scrolling the page, on an open list and on the trigger of one", async () => {
  const el = await mountWith(
    '<wt-combobox label="Paper" search="never"></wt-combobox>',
    manyOptions(5),
  );
  const { trigger } = fieldParts(el);
  await userEvent.click(trigger);
  expect(pressKeys(listbox(el), "ArrowDown", "ArrowUp")).toEqual([true, true]);
  trigger.focus();
  expect(pressKeys(trigger, "ArrowDown")).toEqual([true]);
  await el.updateComplete;
  expect(activeRowText(el, listbox(el))).toBe("Option 0");
});

test("Tab from the trigger of an open list closes it and moves focus on", async () => {
  const { el, after } = await mountBetween(
    '<wt-combobox label="Dietary tags" value="vegan" search="never"></wt-combobox>',
  );
  const { trigger, popup } = fieldParts(el);
  await userEvent.click(trigger);
  trigger.focus();
  await userEvent.keyboard("{Tab}");
  expect(popup.matches(":popover-open")).toBe(false);
  expect(document.activeElement).toBe(after);
  expect(el.value).toBe("vegan");
});

test("keys with a modifier, and type-ahead on a closed multiple choice, change nothing", async () => {
  const el = await mountWith(
    '<wt-combobox label="Pantry" search="never" preserve-order></wt-combobox>',
    PANTRY,
  );
  const { trigger, popup } = fieldParts(el);
  const press = (init: KeyboardEventInit) =>
    !trigger.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
    );
  expect(press({ key: "p", ctrlKey: true })).toBe(false);
  expect(press({ key: "p", metaKey: true })).toBe(false);
  expect(press({ key: "Tab" })).toBe(false);
  expect(el.value).toBe("");
  expect(popup.matches(":popover-open")).toBe(false);

  const multi = await mountWith(
    '<wt-combobox label="Pantry" search="never" multiple preserve-order></wt-combobox>',
    PANTRY,
  );
  fieldParts(multi).trigger.dispatchEvent(
    new KeyboardEvent("keydown", { key: "p", bubbles: true, cancelable: true }),
  );
  expect(multi.values).toEqual([]);
  expect(fieldParts(multi).popup.matches(":popover-open")).toBe(false);
});

test("a disabled trigger ignores the keys that open the list", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags" disabled></wt-combobox>');
  const { trigger, popup } = fieldParts(el);
  trigger.dispatchEvent(
    new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
  );
  await el.updateComplete;
  expect(popup.matches(":popover-open")).toBe(false);
});

test("in an open list, ArrowDown on the last row wraps to the first and ArrowUp on the first wraps to the last", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags" value="vegetarian"></wt-combobox>');
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(activeRowText(el, searchBox(el))).toBe("Vegetarian");
  await userEvent.keyboard("{ArrowDown}");
  expect(activeRowText(el, searchBox(el))).toBe("Gluten-free");
  await userEvent.keyboard("{ArrowUp}");
  expect(activeRowText(el, searchBox(el))).toBe("Vegetarian");
});

test("without a search box the list itself takes focus and names the active row", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags" search="never"></wt-combobox>');
  const { trigger } = fieldParts(el);
  const list = listbox(el);
  trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(list.tagName).toBe("UL");
  expect(list.getAttribute("tabindex")).toBe("-1");
  expect(el.shadowRoot!.activeElement).toBe(list);
  expect(activeRowText(el, list)).toBe("Gluten-free");
  await userEvent.keyboard("{ArrowUp}");
  expect(activeRowText(el, list)).toBe("Vegetarian");
  await userEvent.keyboard("{ArrowDown}");
  expect(activeRowText(el, list)).toBe("Gluten-free");
  await userEvent.keyboard("{End}");
  expect(activeRowText(el, list)).toBe("Vegetarian");
  await userEvent.keyboard("{Home}");
  expect(activeRowText(el, list)).toBe("Gluten-free");
});

test("a list with a search box leaves focus and the active row to the search box", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(listbox(el).hasAttribute("tabindex")).toBe(false);
  expect(listbox(el).hasAttribute("aria-activedescendant")).toBe(false);
});

test("a click opens a list without a search box with focus on the list", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags" search="never"></wt-combobox>');
  await userEvent.click(fieldParts(el).trigger);
  expect(el.shadowRoot!.activeElement).toBe(listbox(el));
  expect(listbox(el).hasAttribute("aria-activedescendant")).toBe(false);
});

test("Enter on the active row of a list without a search box picks it and closes the list", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags" search="never"></wt-combobox>');
  const { trigger, popup } = fieldParts(el);
  trigger.focus();
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
  expect(el.value).toBe("vegan");
  expect(popup.matches(":popover-open")).toBe(false);
  expect(el.shadowRoot!.activeElement).toBe(trigger);
});

test("Space on the active row of a multiple list without a search box toggles it and keeps the list open", async () => {
  const el = await mountWith(
    '<wt-combobox label="Dietary tags" search="never" multiple></wt-combobox>',
  );
  const { trigger, popup } = fieldParts(el);
  expect(el.shadowRoot!.querySelector(".search")).toBeNull();
  trigger.focus();
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  await userEvent.keyboard(" ");
  expect(el.values).toEqual(["vegan"]);
  await userEvent.keyboard(" ");
  expect(el.values).toEqual([]);
  await afterRelease();
  expect(popup.matches(":popover-open")).toBe(true);
});

test("Enter with no active row in a list without a search box picks nothing", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags" search="never"></wt-combobox>');
  const changed = vi.fn();
  el.addEventListener("wt-change", changed);
  await userEvent.click(fieldParts(el).trigger);
  await userEvent.keyboard("{Enter}");
  expect(changed).not.toHaveBeenCalled();
  expect(fieldParts(el).popup.matches(":popover-open")).toBe(true);
});

test("a printable key in an open list without a search box moves to the next row starting with it", async () => {
  const el = await mountWith(
    '<wt-combobox label="Pantry" search="never" preserve-order></wt-combobox>',
    PANTRY,
  );
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(activeRowText(el, listbox(el))).toBe("Pack a new one…");
  expect(pressKeys(listbox(el), "p", "a")).toEqual([true, true]);
  await el.updateComplete;
  expect(activeRowText(el, listbox(el))).toBe("Paper");
  expect(el.value).toBe("");
});

test("other keys in a list without a search box are left alone", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags" search="never"></wt-combobox>');
  await userEvent.click(fieldParts(el).trigger);
  const cancelled = !listbox(el).dispatchEvent(
    new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true }),
  );
  expect(cancelled).toBe(false);
});

async function mountBetween(combobox: string, options: ComboboxOption[] = TAGS) {
  const wrapper = await mount(
    `<div><button data-before>Before</button>${combobox}<button data-after>After</button></div>`,
  );
  const el = wrapper.querySelector("wt-combobox") as WtCombobox;
  el.options = options;
  await el.updateComplete;
  return {
    el,
    before: wrapper.querySelector("[data-before]")!,
    after: wrapper.querySelector("[data-after]")!,
  };
}

for (const search of ["always", "never"] as const) {
  test(`Tab in an open list (search="${search}") picks nothing, closes, and moves focus on`, async () => {
    const { el, after } = await mountBetween(
      `<wt-combobox label="Dietary tags" value="vegan" search="${search}"></wt-combobox>`,
    );
    const changed = vi.fn();
    el.addEventListener("wt-change", changed);
    fieldParts(el).trigger.focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    await userEvent.keyboard("{Tab}");
    expect(fieldParts(el).popup.matches(":popover-open")).toBe(false);
    expect(document.activeElement).toBe(after);
    expect(el.value).toBe("vegan");
    expect(changed).not.toHaveBeenCalled();
  });

  test(`Shift+Tab in an open list (search="${search}") closes it and moves focus back`, async () => {
    const { el, before } = await mountBetween(
      `<wt-combobox label="Dietary tags" value="vegan" search="${search}"></wt-combobox>`,
    );
    fieldParts(el).trigger.focus();
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(fieldParts(el).popup.matches(":popover-open")).toBe(false);
    expect(document.activeElement).toBe(before);
    expect(el.value).toBe("vegan");
  });
}

test("focus moving out of both the list and the trigger closes the list", async () => {
  const { el, after } = await mountBetween('<wt-combobox label="Dietary tags"></wt-combobox>');
  await userEvent.click(fieldParts(el).trigger);
  (after as HTMLElement).focus();
  expect(fieldParts(el).popup.matches(":popover-open")).toBe(false);
  expect(el.value).toBe("");
});

test("a search ranks the matches inside one group, the closest first under its one heading", async () => {
  // The dashboard's venue languages panel (venue-languages-panel.ts) lists the official languages
  // first, then the others, each by name.
  const official = ["Basque", "Catalan", "Galician", "Spanish"];
  const others = ["Dutch", "French", "German", "Italian"];
  const el = await mountWith('<wt-combobox label="Language" search="auto"></wt-combobox>', [
    ...official.map((label) => ({ value: label, label, group: "Official languages" })),
    ...others.map((label) => ({ value: label, label, group: "Other languages" })),
  ]);
  await userEvent.click(fieldParts(el).trigger);
  await userEvent.keyboard("s");
  await el.updateComplete;
  expect(el.shadowRoot!.querySelectorAll('[role="group"]')).toHaveLength(1);
  expect(optionRows(el).map((row) => row.textContent!.trim())).toEqual(["Spanish", "Basque"]);
});

test("arrows step over group headings", async () => {
  const el = await mountWith('<wt-combobox label="Members" search="never"></wt-combobox>', GROUPED);
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  const seen = [activeRowText(el, listbox(el))];
  for (let i = 0; i < 3; i += 1) {
    await userEvent.keyboard("{ArrowDown}");
    seen.push(activeRowText(el, listbox(el)));
  }
  expect(seen).toEqual(["Ann", "Lewis", "Bar", "Grill"]);
});

for (const search of ["always", "never"] as const) {
  test(`Enter on an action row (search="${search}") sends wt-combobox-action and keeps the value`, async () => {
    const el = await mountWith(
      `<wt-combobox label="Unit" value="kg" search="${search}"></wt-combobox>`,
      WITH_ACTION,
    );
    const actions: string[] = [];
    const changed = vi.fn();
    el.addEventListener("wt-combobox-action", (event) =>
      actions.push((event as CustomEvent<{ value: string }>).detail.value),
    );
    el.addEventListener("wt-change", changed);
    fieldParts(el).trigger.focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(actions).toEqual(["add-unit"]);
    expect(el.value).toBe("kg");
    expect(changed).not.toHaveBeenCalled();
  });
}

test("inside an open wt-dialog, Escape closes the list and not the dialog; a second Escape closes the dialog", async () => {
  const dialog = (await mount(`<wt-dialog heading="Edit product">
      <wt-combobox label="Dietary tags"></wt-combobox>
    </wt-dialog>`)) as WtDialog;
  dialog.open = true;
  await dialog.updateComplete;
  const el = dialog.querySelector("wt-combobox") as WtCombobox;
  el.options = TAGS;
  await el.updateComplete;
  const closes = vi.fn();
  dialog.addEventListener("wt-close", closes);
  const { trigger, popup } = fieldParts(el);
  await userEvent.click(trigger);
  await new Promise(requestAnimationFrame);
  expect(popup.matches(":popover-open")).toBe(true);
  const box = popup.getBoundingClientRect();
  expect(box.height).toBeGreaterThan(0);
  expect(box.top).toBeGreaterThanOrEqual(0);
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.bottom).toBeLessThanOrEqual(innerHeight);
  expect(box.right).toBeLessThanOrEqual(innerWidth);
  const onTop = el.shadowRoot!.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  expect(popup.contains(onTop)).toBe(true);

  await userEvent.keyboard("{Escape}");
  await afterRelease();
  expect(popup.matches(":popover-open")).toBe(false);
  expect(dialog.open).toBe(true);
  expect(closes).not.toHaveBeenCalled();
  expect(el.shadowRoot!.activeElement).toBe(trigger);

  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(dialog.open).toBe(false));
  expect(closes).toHaveBeenCalledTimes(1);
});

async function mountInSubmitForm(combobox: string) {
  const form = (await mount(`<form>
      ${combobox}
      <button type="button" data-submit>Save</button>
    </form>`)) as HTMLFormElement;
  const button = form.querySelector<HTMLButtonElement>("[data-submit]")!;
  const submitted = vi.fn();
  button.addEventListener("click", submitted);
  form.addEventListener("keydown", (event) => submitOnEnter(event, button));
  const el = form.querySelector("wt-combobox") as WtCombobox;
  el.options = TAGS;
  await el.updateComplete;
  return { el, submitted };
}

test("Enter on a closed trigger in a form wired with submitOnEnter opens the list and submits nothing", async () => {
  const { el, submitted } = await mountInSubmitForm(
    '<wt-combobox label="Dietary tags"></wt-combobox>',
  );
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("{Enter}");
  await afterRelease();
  expect(fieldParts(el).popup.matches(":popover-open")).toBe(true);
  expect(submitted).not.toHaveBeenCalled();
});

test("Enter in the search box with no row active, in a form wired with submitOnEnter, submits nothing", async () => {
  const { el, submitted } = await mountInSubmitForm(
    '<wt-combobox label="Dietary tags"></wt-combobox>',
  );
  await userEvent.click(fieldParts(el).trigger);
  await userEvent.type(searchBox(el), "zzz");
  expect(searchBox(el).hasAttribute("aria-activedescendant")).toBe(false);
  await userEvent.keyboard("{Enter}");
  await afterRelease();
  expect(submitted).not.toHaveBeenCalled();
  expect(el.value).toBe("");
});

test("Enter on a row in the search box, in a form wired with submitOnEnter, picks it and submits nothing", async () => {
  const { el, submitted } = await mountInSubmitForm(
    '<wt-combobox label="Dietary tags"></wt-combobox>',
  );
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await afterRelease();
  expect(el.value).toBe("gluten-free");
  expect(submitted).not.toHaveBeenCalled();
});

test("a failed submission's focusFirstInvalid focuses an invalid combobox's trigger", async () => {
  await mount(`<form>
      <wt-input label="Name" name="name" value="Ann"></wt-input>
      <wt-combobox label="Unit" name="unit" error="Choose a unit"></wt-combobox>
    </form>`);
  const form = host.querySelector("form")!;
  const el = host.querySelector("wt-combobox") as WtCombobox;
  const focused = await focusFirstInvalid(form);
  expect(focused).toBe(fieldParts(el).trigger);
  expect(el.shadowRoot!.activeElement).toBe(fieldParts(el).trigger);
});

test("ArrowDown in an empty list leaves no row active, and reaches the first row once options arrive", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>', []);
  await userEvent.click(fieldParts(el).trigger);
  await userEvent.keyboard("{ArrowDown}");
  expect(searchBox(el).hasAttribute("aria-activedescendant")).toBe(false);
  el.options = TAGS;
  await el.updateComplete;
  await userEvent.keyboard("{ArrowDown}");
  expect(activeRowText(el, searchBox(el))).toBe("Gluten-free");
});

test("a printable key that matches nothing opens the list with no row active", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("z");
  expect(fieldParts(el).popup.matches(":popover-open")).toBe(true);
  expect(searchBox(el).value).toBe("z");
  expect(searchBox(el).hasAttribute("aria-activedescendant")).toBe(false);
});

test("a printable key matching no row in an open list without a search box keeps the active row", async () => {
  const el = await mountWith(
    '<wt-combobox label="Pantry" search="never" preserve-order></wt-combobox>',
    PANTRY,
  );
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  expect(activeRowText(el, listbox(el))).toBe("Olive");
  await userEvent.keyboard("z");
  expect(activeRowText(el, listbox(el))).toBe("Olive");
});

test("pressing the label while the list is open closes it, and does not open it again", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  const { trigger, label, popup } = fieldParts(el);
  await userEvent.click(trigger);
  await userEvent.type(searchBox(el), "veg");
  const toggles: string[] = [];
  popup.addEventListener("toggle", (event) => toggles.push((event as ToggleEvent).newState));
  await userEvent.click(label!);
  await new Promise(requestAnimationFrame);
  expect(toggles).toEqual(["closed"]);
  expect(popup.matches(":popover-open")).toBe(false);
  // A later press on the closed field's label still opens it.
  await userEvent.click(label!);
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(true));
});

test("a value that names an action row shows nothing chosen", async () => {
  const el = await mountWith(
    '<wt-combobox label="Unit" value="add-unit" placeholder="Choose a unit"></wt-combobox>',
    WITH_ACTION,
  );
  const { value } = fieldParts(el);
  expect(value.textContent!.trim()).toBe("Choose a unit");
  expect(value.classList.contains("placeholder")).toBe(true);

  const multi = await mountWith(
    '<wt-combobox label="Unit" multiple placeholder="Choose units"></wt-combobox>',
    WITH_ACTION,
  );
  multi.values = ["add-unit"];
  await multi.updateComplete;
  expect(fieldParts(multi).value.textContent!.trim()).toBe("Choose units");
});

test("type-ahead on a closed list ignores the search text left from an earlier opening", async () => {
  const eight = manyOptions(8).map((option, index) => ({
    ...option,
    label: ["Olive", "Pepper", "Paper", "Pasta", "Rice", "Salt", "Sugar", "Tea"][index]!,
  }));
  const el = await mountWith('<wt-combobox label="Pantry" search="auto"></wt-combobox>', eight);
  const { trigger, popup } = fieldParts(el);
  await userEvent.click(trigger);
  await userEvent.type(searchBox(el), "sa");
  await userEvent.keyboard("{Escape}");
  expect(popup.matches(":popover-open")).toBe(false);
  el.options = eight.slice(0, 7);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".search")).toBeNull();
  pressKeys(trigger, "r");
  expect(el.value).toBe("4");
});

test("Space, Enter and printable keys in a list without a search box are consumed", async () => {
  const el = await mountWith(
    '<wt-combobox label="Pantry" search="never" multiple preserve-order></wt-combobox>',
    PANTRY,
  );
  await userEvent.click(fieldParts(el).trigger);
  expect(pressKeys(listbox(el), "o", " ", "Enter")).toEqual([true, true, true]);
});

test("type-ahead in a long list without a search box scrolls the row it reaches into view", async () => {
  const options = [
    ...Array.from({ length: 19 }, (_, index) => ({
      value: String(index),
      label: `Apple ${index}`,
    })),
    { value: "zest", label: "Zest" },
  ];
  const el = await mountWith('<wt-combobox label="Pantry" search="never"></wt-combobox>', options);
  await userEvent.click(fieldParts(el).trigger);
  const list = listbox(el);
  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
  pressKeys(list, "z");
  await vi.waitFor(() => {
    const row = el.shadowRoot!.querySelector(".option.active")!.getBoundingClientRect();
    expect(row.bottom).toBeLessThanOrEqual(list.getBoundingClientRect().bottom);
  });
  expect(activeRowText(el, list)).toBe("Zest");
});

test("pressing the label while the list is open leaves focus on the trigger", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  const { trigger, label, popup } = fieldParts(el);
  await userEvent.click(trigger);
  expect(el.shadowRoot!.activeElement).toBe(searchBox(el));
  await userEvent.click(label!);
  await new Promise(requestAnimationFrame);
  expect(popup.matches(":popover-open")).toBe(false);
  expect(document.activeElement).toBe(el);
  expect(el.shadowRoot!.activeElement).toBe(trigger);
});

test("a label press that ends without a click on the label does not swallow a later scripted click", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  const { trigger, label, popup } = fieldParts(el);
  await userEvent.click(trigger);
  // Pressed on the label and released elsewhere, as a drag off it would: no click on the label.
  label!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
  document.body.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, composed: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await userEvent.keyboard("{Escape}");
  expect(popup.matches(":popover-open")).toBe(false);
  label!.click();
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(true));
});

test("a label press cancelled by the browser does not swallow a later scripted click", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  const { trigger, label, popup } = fieldParts(el);
  await userEvent.click(trigger);
  label!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
  label!.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, composed: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await userEvent.keyboard("{Escape}");
  label!.click();
  await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(true));
});

test("a touch tap on the label whose click arrives a task after the release still closes an open list", async () => {
  const el = await mountWith('<wt-combobox label="Dietary tags"></wt-combobox>');
  const { trigger, label, popup } = fieldParts(el);
  await userEvent.click(trigger);
  const toggles: string[] = [];
  popup.addEventListener("toggle", (event) => toggles.push((event as ToggleEvent).newState));
  const touch = { bubbles: true, composed: true, cancelable: true, pointerId: 7 };
  label!.dispatchEvent(new PointerEvent("pointerdown", { ...touch, pointerType: "touch" }));
  label!.dispatchEvent(new PointerEvent("pointerup", { ...touch, pointerType: "touch" }));
  // A dispatched release does not light-dismiss the popover, so this stands in for that.
  popup.hidePopover();
  // On touch, Chromium can deliver the tap's click a task after the release.
  await new Promise((resolve) => setTimeout(resolve, 0));
  label!.dispatchEvent(new PointerEvent("click", { ...touch, pointerType: "touch" }));
  await new Promise(requestAnimationFrame);
  expect(toggles).toEqual(["closed"]);
  expect(popup.matches(":popover-open")).toBe(false);
  expect(el.shadowRoot!.activeElement).toBe(trigger);
});

test('search="auto" dropping to the threshold while the list is open keeps it open, with the list taking the keys', async () => {
  const el = await mountWith(
    '<wt-combobox label="Paper" search="auto"></wt-combobox>',
    manyOptions(SEARCH_THRESHOLD + 1),
  );
  const { trigger, popup } = fieldParts(el);
  trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(el.shadowRoot!.activeElement).toBe(searchBox(el));
  el.options = manyOptions(SEARCH_THRESHOLD);
  await el.updateComplete;
  await settle();
  expect(el.shadowRoot!.querySelector(".search")).toBeNull();
  expect(popup.matches(":popover-open")).toBe(true);
  expect(el.shadowRoot!.activeElement).toBe(listbox(el));
  expect(activeRowText(el, listbox(el))).toBe("Option 0");
  await userEvent.keyboard("{ArrowDown}");
  expect(activeRowText(el, listbox(el))).toBe("Option 1");
});

test('search="auto" rising past the threshold while the list is open moves the keys to the new search box', async () => {
  const el = await mountWith(
    '<wt-combobox label="Paper" search="auto"></wt-combobox>',
    manyOptions(SEARCH_THRESHOLD),
  );
  const { trigger, popup } = fieldParts(el);
  trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(el.shadowRoot!.activeElement).toBe(listbox(el));
  el.options = manyOptions(SEARCH_THRESHOLD + 1);
  await el.updateComplete;
  await settle();
  expect(popup.matches(":popover-open")).toBe(true);
  expect(el.shadowRoot!.activeElement).toBe(searchBox(el));
  expect(activeRowText(el, searchBox(el))).toBe("Option 0");
  await userEvent.keyboard("{ArrowDown}");
  expect(activeRowText(el, searchBox(el))).toBe("Option 1");
});

test("an option change while the list is open leaves focus on the trigger when it was there", async () => {
  const el = await mountWith(
    '<wt-combobox label="Paper" search="auto"></wt-combobox>',
    manyOptions(SEARCH_THRESHOLD + 1),
  );
  const { trigger, popup } = fieldParts(el);
  await userEvent.click(trigger);
  trigger.focus();
  el.options = manyOptions(SEARCH_THRESHOLD);
  await el.updateComplete;
  await settle();
  expect(popup.matches(":popover-open")).toBe(true);
  expect(el.shadowRoot!.activeElement).toBe(trigger);
});

/** Opens a list without a search box from the keyboard and moves to its last row. */
async function openOnLastRow(html: string, count = 5): Promise<WtCombobox> {
  const el = await mountWith(html, manyOptions(count));
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("{ArrowDown}{End}");
  expect(activeRowText(el, listbox(el))).toBe(`Option ${count - 1}`);
  return el;
}

test("a shortened option list moves the active row to the first row when the active option is gone", async () => {
  const el = await openOnLastRow('<wt-combobox label="Paper" search="never"></wt-combobox>');
  el.options = manyOptions(1);
  await el.updateComplete;
  expect(activeRowText(el, listbox(el))).toBe("Option 0");
  await userEvent.keyboard("{Enter}");
  expect(el.value).toBe("0");
});

test("a changed option list keeps the same option active when it is still there", async () => {
  const el = await openOnLastRow('<wt-combobox label="Paper" search="never"></wt-combobox>');
  el.options = manyOptions(5).slice(2);
  await el.updateComplete;
  expect(activeRowText(el, listbox(el))).toBe("Option 4");
  await userEvent.keyboard("{ArrowUp}");
  expect(activeRowText(el, listbox(el))).toBe("Option 3");
});

test("a changed option list that drops the active option moves to the chosen row", async () => {
  const el = await openOnLastRow(
    '<wt-combobox label="Paper" search="never" value="1"></wt-combobox>',
  );
  el.options = manyOptions(3);
  await el.updateComplete;
  expect(activeRowText(el, listbox(el))).toBe("Option 1");
});

test("an emptied option list leaves no row active", async () => {
  const el = await openOnLastRow('<wt-combobox label="Paper" search="never"></wt-combobox>');
  el.options = [];
  await el.updateComplete;
  expect(listbox(el).hasAttribute("aria-activedescendant")).toBe(false);
});

test("a changed option list leaves a list opened by a click with no row active", async () => {
  const el = await mountWith(
    '<wt-combobox label="Paper" search="never"></wt-combobox>',
    manyOptions(5),
  );
  await userEvent.click(fieldParts(el).trigger);
  el.options = manyOptions(3);
  await el.updateComplete;
  expect(listbox(el).hasAttribute("aria-activedescendant")).toBe(false);
});

test("a changed option list keeps the add row active while it is still offered", async () => {
  const el = await mountWith('<wt-combobox label="Paper" allow-add></wt-combobox>', manyOptions(5));
  const added = vi.fn();
  el.addEventListener("wt-combobox-add", added);
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("Zed");
  expect(activeRowText(el, searchBox(el))).toBe("Add 'Zed'");
  el.options = [...manyOptions(3), { value: "zed-one", label: "Zed one" }];
  await el.updateComplete;
  expect(activeRowText(el, searchBox(el))).toBe("Add 'Zed'");
  await userEvent.keyboard("{Enter}");
  expect(added).toHaveBeenCalledOnce();
  expect(el.value).toBe("");
});

test("a changed option list that stops offering the active add row moves to the first row", async () => {
  const el = await mountWith('<wt-combobox label="Paper" allow-add></wt-combobox>', manyOptions(5));
  fieldParts(el).trigger.focus();
  await userEvent.keyboard("Zed");
  expect(activeRowText(el, searchBox(el))).toBe("Add 'Zed'");
  el.options = [...manyOptions(3), { value: "zed", label: "Zed" }];
  await el.updateComplete;
  expect(activeRowText(el, searchBox(el))).toBe("Zed");
});

for (const search of ["always", "never"] as const) {
  test(`the arrow keys on the trigger of an open list (search="${search}") move the active row and focus back into the list`, async () => {
    const el = await mountWith(
      `<wt-combobox label="Paper" search="${search}"></wt-combobox>`,
      manyOptions(5),
    );
    const { trigger, popup } = fieldParts(el);
    await userEvent.click(trigger);
    trigger.focus();
    const owner = search === "always" ? searchBox(el) : listbox(el);
    await userEvent.keyboard("{ArrowDown}");
    expect(popup.matches(":popover-open")).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(owner);
    expect(activeRowText(el, owner)).toBe("Option 0");
    for (const [key, row] of [
      ["{ArrowUp}", "Option 4"],
      ["{Home}", "Option 0"],
      ["{End}", "Option 4"],
    ] as const) {
      trigger.focus();
      await userEvent.keyboard(key);
      expect(activeRowText(el, owner), key).toBe(row);
      expect(el.shadowRoot!.activeElement).toBe(owner);
    }
  });
}

test("DROPDOWN_ICONS holds a path that draws for the chevron and for the tick", () => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  svg.append(path);
  document.body.append(svg);
  try {
    expect(Object.keys(DROPDOWN_ICONS).sort()).toEqual(["check", "chevron-down"]);
    for (const [name, d] of Object.entries(DROPDOWN_ICONS)) {
      path.setAttribute("d", d);
      expect(path.getTotalLength(), name).toBeGreaterThan(0);
    }
  } finally {
    svg.remove();
  }
});

const TREE: ComboboxOption[] = [
  { value: "", label: "Uncategorised" },
  { value: "drinks", label: "Drinks", valueLabel: "Drinks", depth: 0 },
  {
    value: "alcoholic",
    label: "Alcoholic drinks",
    valueLabel: "Drinks › Alcoholic drinks",
    depth: 1,
  },
  {
    value: "cocktails",
    label: "Cocktails",
    valueLabel: "Drinks › Alcoholic drinks › Cocktails",
    depth: 2,
  },
  { value: "food", label: "Food", valueLabel: "Food", depth: 0 },
];

function rowTexts(el: WtCombobox): string[] {
  return optionRows(el).map((row) => row.textContent!.trim());
}

function startPaddings(el: WtCombobox): string[] {
  return optionRows(el).map((row) => getComputedStyle(row).paddingInlineStart);
}

test("with no search text, a row is indented by its depth times --wt-space-4 beyond its own start padding", async () => {
  const el = await mountWith('<wt-combobox label="Category" preserve-order></wt-combobox>', TREE);
  host.style.setProperty("--wt-space-3", "10px");
  host.style.setProperty("--wt-space-4", "7px");
  await userEvent.click(fieldParts(el).trigger);
  expect(rowTexts(el)).toEqual([
    "Uncategorised",
    "Drinks",
    "Alcoholic drinks",
    "Cocktails",
    "Food",
  ]);
  expect(startPaddings(el)).toEqual(["10px", "10px", "17px", "24px", "10px"]);
});

test("the closed trigger shows a chosen option's valueLabel, while its row in the list shows its label", async () => {
  const el = await mountWith(
    '<wt-combobox label="Category" value="cocktails" preserve-order></wt-combobox>',
    TREE,
  );
  expect(fieldParts(el).value.textContent!.trim()).toBe("Drinks › Alcoholic drinks › Cocktails");
  await userEvent.click(fieldParts(el).trigger);
  const chosen = el.shadowRoot!.querySelector('[role="option"][aria-selected="true"]')!;
  expect(chosen.textContent!.trim()).toBe("Cocktails");
});

test("a multiple choice with one option chosen shows that option's valueLabel", async () => {
  const el = await mountWith(
    '<wt-combobox label="Category" multiple preserve-order></wt-combobox>',
    TREE,
  );
  el.values = ["alcoholic"];
  await el.updateComplete;
  expect(fieldParts(el).value.textContent!.trim()).toBe("Drinks › Alcoholic drinks");
});

test("while searching, a row matches on its valueLabel and shows it, with no indent; clearing the search restores both", async () => {
  const el = await mountWith('<wt-combobox label="Category" preserve-order></wt-combobox>', TREE);
  host.style.setProperty("--wt-space-3", "10px");
  host.style.setProperty("--wt-space-4", "7px");
  await userEvent.click(fieldParts(el).trigger);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  await userEvent.type(search, "drinks alcoholic");
  expect(rowTexts(el)).toEqual([
    "Drinks › Alcoholic drinks",
    "Drinks › Alcoholic drinks › Cocktails",
  ]);
  expect(startPaddings(el)).toEqual(["10px", "10px"]);
  await userEvent.clear(search);
  expect(rowTexts(el)).toHaveLength(TREE.length);
  expect(startPaddings(el)).toEqual(["10px", "10px", "17px", "24px", "10px"]);
});

test("at phone width, a panel near the right edge that widens for a search's full paths stays inside the gutter", async () => {
  const [viewportWidth, viewportHeight] = [innerWidth, innerHeight];
  await page.viewport(390, 844);
  try {
    const el = await mountWith(
      '<wt-combobox label="Category" hide-label preserve-order></wt-combobox>',
      TREE,
    );
    el.style.cssText = "position: fixed; left: 230px; top: 40px; width: 150px";
    await el.updateComplete;
    const { trigger, popup } = fieldParts(el);
    await userEvent.click(trigger);
    await new Promise(requestAnimationFrame);
    const opened = popup.getBoundingClientRect();
    expect(opened.right).toBeLessThanOrEqual(innerWidth - 8);
    await userEvent.type(
      el.shadowRoot!.querySelector<HTMLInputElement>(".search")!,
      "drinks alcoholic",
    );
    await new Promise(requestAnimationFrame);
    expect(rowTexts(el)).toEqual([
      "Drinks › Alcoholic drinks",
      "Drinks › Alcoholic drinks › Cocktails",
    ]);
    const searched = popup.getBoundingClientRect();
    // Wider than when it opened, or the panel never had to move to stay on screen.
    expect(searched.width).toBeGreaterThan(opened.width);
    expect(searched.left).toBeGreaterThanOrEqual(8);
    expect(searched.right).toBeLessThanOrEqual(innerWidth - 8);
  } finally {
    await page.viewport(viewportWidth, viewportHeight);
  }
});

test("a panel opened near the bottom keeps its search box where it was while a search shrinks the list", async () => {
  const el = await mountWith(
    '<wt-combobox label="Category" hide-label preserve-order></wt-combobox>',
    TREE,
  );
  el.style.cssText = `position: fixed; left: 20px; top: ${innerHeight - 60}px; width: 250px`;
  await el.updateComplete;
  const { trigger, popup } = fieldParts(el);
  await userEvent.click(trigger);
  await new Promise(requestAnimationFrame);
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  const before = search.getBoundingClientRect().top;
  // Pulled up above the trigger, or a shrinking list could not have moved it down.
  expect(popup.getBoundingClientRect().top).toBeLessThan(trigger.getBoundingClientRect().bottom);
  await userEvent.type(search, "cocktails");
  await new Promise(requestAnimationFrame);
  expect(rowTexts(el)).toEqual(["Drinks › Alcoholic drinks › Cocktails"]);
  expect(search.getBoundingClientRect().top).toBeCloseTo(before, 0);
  const box = popup.getBoundingClientRect();
  expect(box.top).toBeGreaterThanOrEqual(8);
  expect(box.bottom).toBeLessThanOrEqual(innerHeight - 8);
});

test("a search matching an option's label but not its valueLabel does not find it", async () => {
  const el = await mountWith('<wt-combobox label="Category"></wt-combobox>', [
    { value: "a", label: "Leaf", valueLabel: "Branch › Twig" },
    { value: "b", label: "Leafy", depth: 1 },
  ]);
  await userEvent.click(fieldParts(el).trigger);
  await userEvent.type(el.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "leaf");
  expect(rowTexts(el)).toEqual(["Leafy"]);
});

test("a described row shows its valueLabel while searching", async () => {
  const el = await mountWith('<wt-combobox label="Category"></wt-combobox>', [
    { value: "a", label: "Twig", valueLabel: "Branch › Twig", description: "Small", depth: 1 },
  ]);
  await userEvent.click(fieldParts(el).trigger);
  await userEvent.type(el.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "twig");
  expect(el.shadowRoot!.querySelector(".option-label")!.textContent!.trim()).toBe("Branch › Twig");
});

test("stable-width reserves the width of each option's closed text, its valueLabel when it has one", async () => {
  const el = await mountWith(
    '<wt-combobox label="Category" stable-width preserve-order></wt-combobox>',
    TREE,
  );
  const reserved = [...el.shadowRoot!.querySelectorAll(".width-option")].map((span) =>
    span.textContent!.trim(),
  );
  expect(reserved).toEqual([
    "Uncategorised",
    "Drinks",
    "Drinks › Alcoholic drinks",
    "Drinks › Alcoholic drinks › Cocktails",
    "Food",
  ]);
});

const ANY_TAG: ComboboxOption[] = [{ value: "", label: "Any tag" }, ...TAGS];

test("a multiple choice with show-empty-option shows its empty option chosen, in value text, while nothing is chosen", async () => {
  const el = await mountWith(
    '<wt-combobox label="Dietary tags" multiple show-empty-option placeholder="Choose tags"></wt-combobox>',
    ANY_TAG,
  );
  const { value, trigger } = fieldParts(el);
  expect(value.textContent!.trim()).toBe("Any tag");
  expect(value.classList.contains("placeholder")).toBe(false);
  await userEvent.click(trigger);
  const rows = optionRows(el);
  expect(rows.map((row) => row.getAttribute("aria-selected"))).toEqual([
    "true",
    "false",
    "false",
    "false",
  ]);
  expect(rows[0]!.querySelector(".check")!.classList.contains("checked")).toBe(true);
});

test("choosing the empty option of a multiple choice clears its values and reports it once", async () => {
  const el = await mountWith(
    '<wt-combobox label="Dietary tags" multiple show-empty-option></wt-combobox>',
    ANY_TAG,
  );
  el.values = ["vegan", "vegetarian"];
  await el.updateComplete;
  const received: string[][] = [];
  el.addEventListener("wt-change", (event) =>
    received.push((event as CustomEvent<{ values: string[] }>).detail.values),
  );
  await userEvent.click(fieldParts(el).trigger);
  expect(optionRows(el)[0]!.getAttribute("aria-selected")).toBe("false");
  await userEvent.click(optionRows(el)[0]!);
  expect(el.values).toEqual([]);
  expect(received).toEqual([[]]);
  expect(optionRows(el)[0]!.getAttribute("aria-selected")).toBe("true");
  await userEvent.click(optionRows(el)[0]!);
  expect(received).toEqual([[]]);
  await userEvent.click(optionRows(el)[2]!);
  expect(el.values).toEqual(["vegan"]);
  expect(received).toEqual([[], ["vegan"]]);
  expect(optionRows(el)[0]!.getAttribute("aria-selected")).toBe("false");
});

test("Enter on the highlighted empty option of a multiple choice clears its values and reports it once", async () => {
  const el = await mountWith(
    '<wt-combobox label="Dietary tags" multiple show-empty-option></wt-combobox>',
    ANY_TAG,
  );
  el.values = ["vegan", "vegetarian"];
  await el.updateComplete;
  const received: string[][] = [];
  el.addEventListener("wt-change", (event) =>
    received.push((event as CustomEvent<{ values: string[] }>).detail.values),
  );
  await userEvent.click(fieldParts(el).trigger);
  expect(
    el.shadowRoot!.querySelector('[role="listbox"]')!.getAttribute("aria-multiselectable"),
  ).toBe("true");
  const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
  search.focus();
  await userEvent.keyboard("{Home}");
  expect(search.getAttribute("aria-activedescendant")).toBe(optionRows(el)[0]!.id);
  await userEvent.keyboard("{Enter}");
  expect(el.values).toEqual([]);
  expect(received).toEqual([[]]);
  expect(optionRows(el)[0]!.getAttribute("aria-selected")).toBe("true");
  await userEvent.keyboard("{Enter}");
  expect(received).toEqual([[]]);
});

test("stable-width reserves named choices including disabled options and excludes actions", async () => {
  const el = await mountWith(
    '<wt-combobox label="Dietary tags" multiple show-empty-option stable-width></wt-combobox>',
    [
      ...ANY_TAG,
      { value: "kosher", label: "Kosher", disabled: true },
      { value: "new", label: "New tag", action: true },
    ],
  );
  await el.updateComplete;
  const reserved = () =>
    [...el.shadowRoot!.querySelectorAll(".width-option")].map((span) => span.textContent!.trim());
  expect(reserved()).toEqual(["Any tag", "Gluten-free", "Vegan", "Vegetarian", "Kosher"]);
  el.options = [{ value: "", label: "Any tag" }, TAGS[0]!];
  await el.updateComplete;
  expect(reserved()).toEqual(["Any tag", "Gluten-free"]);
});

test("the reserved width stays the same when picks change in an intrinsic-width field", async () => {
  const el = await mountWith(
    '<wt-combobox label="Dietary tags" multiple show-empty-option stable-width style="display: inline-block"></wt-combobox>',
    [...ANY_TAG, { value: "kosher", label: "Approved kosher dishes" }],
  );
  const { trigger, value } = fieldParts(el);
  const before = trigger.getBoundingClientRect().width;
  const reservation = trigger.querySelector(".width-option");
  el.values = ["gluten-free", "vegan", "vegetarian"];
  await el.updateComplete;
  expect(value.textContent?.trim()).toBe("Gluten-free, Vegan +1");
  expect(trigger.getBoundingClientRect().width).toBe(before);
  expect(trigger.querySelector(".width-option")).toBe(reservation);
});

test("reinserted after removal while open reports closed and opens normally again", async () => {
  const { el, trigger, popup } = await mountCombobox();
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
  expect(popup.matches(":popover-open")).toBe(true);

  el.remove();
  host.append(el);
  await el.updateComplete;
  expect(popup.matches(":popover-open")).toBe(false);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");

  await userEvent.click(trigger);
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
  expect(popup.matches(":popover-open")).toBe(true);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
  expect(popup.matches(":popover-open")).toBe(false);
});

test("removal during opening does not let a pending toggle report a closed popup as open", async () => {
  const { el, trigger, popup } = await mountCombobox();
  const toggled = new Promise<void>((resolve) =>
    popup.addEventListener("toggle", () => resolve(), { once: true }),
  );
  trigger.click();
  expect(popup.matches(":popover-open")).toBe(true);
  el.remove();
  await toggled;

  host.append(el);
  await el.updateComplete;
  expect(popup.matches(":popover-open")).toBe(false);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  await userEvent.click(trigger);
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
  expect(popup.matches(":popover-open")).toBe(true);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
});

const MUTED_DEFAULT: ComboboxOption[] = [
  { value: "", label: "Default set", icon: "leaf", muted: true },
  { value: "terrace", label: "Terrace", icon: "leaf" },
];

/** What `--wt-color-text-muted` resolves to under the host's theme. */
function mutedTokenColour(): string {
  const probe = document.createElement("span");
  probe.style.color = "var(--wt-color-text-muted)";
  host.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

test("the empty option changes neither the names nor their colour when real values are picked", async () => {
  const el = await mountWith(
    '<wt-combobox label="Floor plans" multiple show-empty-option></wt-combobox>',
    [...MUTED_DEFAULT, { value: "garden", label: "Garden" }],
  );
  el.values = ["", "terrace"];
  await el.updateComplete;
  expect(fieldParts(el).value.textContent).toBe("Terrace");
  el.values = ["", "terrace", "garden"];
  await el.updateComplete;
  expect(fieldParts(el).value.textContent).toBe("Garden, Terrace");
  expect(fieldParts(el).value.classList.contains("muted")).toBe(false);
  expect(getComputedStyle(fieldParts(el).value).color).not.toBe(mutedTokenColour());
});

describe.each(["light", "dark"] as const)("a muted option (%s theme)", (theme) => {
  async function mountMuted(attributes: string): Promise<WtCombobox> {
    const el = (await mountThemed(
      `<wt-combobox label="Floor plan" show-empty-option ${attributes}></wt-combobox>`,
      theme,
    )) as WtCombobox;
    el.options = MUTED_DEFAULT;
    await el.updateComplete;
    return el;
  }

  test("its row is drawn in the muted token and a plain row is not", async () => {
    const el = await mountMuted("");
    await userEvent.click(fieldParts(el).trigger);
    const [muted, plain] = optionRows(el);
    const colour = mutedTokenColour();
    expect(getComputedStyle(muted!.querySelector(".option-label")!).color).toBe(colour);
    expect(getComputedStyle(muted!.querySelector("wt-icon")!).color).toBe(colour);
    expect(getComputedStyle(plain!.querySelector(".option-label")!).color).not.toBe(colour);
    expect(getComputedStyle(plain!.querySelector("wt-icon")!).color).not.toBe(colour);
  });

  test("the closed field draws a muted choice in the muted token, upright, and a plain choice not", async () => {
    const el = await mountMuted("");
    const colour = mutedTokenColour();
    expect(fieldParts(el).value.textContent).toBe("Default set");
    expect(getComputedStyle(fieldParts(el).value).color).toBe(colour);
    expect(getComputedStyle(fieldParts(el).value).fontStyle).toBe("normal");
    el.value = "terrace";
    await el.updateComplete;
    expect(fieldParts(el).value.textContent).toBe("Terrace");
    expect(getComputedStyle(fieldParts(el).value).color).not.toBe(colour);
  });
});

describe("field stays clear of its open list", () => {
  test.each(["never", "always"] as const)(
    "search=%s opens above a field near the bottom",
    async (search) => {
      await page.viewport(390, 400);
      try {
        const { el, trigger, popup } = await mountCombobox();
        el.search = search;
        el.options = Array.from({ length: 20 }, (_, index) => ({
          value: String(index),
          label: `Option ${index}`,
        }));
        el.style.cssText = "position: fixed; left: 20px; bottom: 12px; width: 250px";
        await el.updateComplete;
        trigger.focus();
        await userEvent.keyboard("{ArrowDown}");
        const anchor = trigger.getBoundingClientRect();
        const box = popup.getBoundingClientRect();
        expect(box.bottom).toBeLessThanOrEqual(anchor.top);
        expect(box.top).toBeGreaterThanOrEqual(8);
        await userEvent.keyboard("{End}");
        await vi.waitFor(() => {
          const last = el.shadowRoot!.querySelectorAll<HTMLElement>(".option")[19]!;
          expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
            popup.getBoundingClientRect().bottom,
          );
        });
      } finally {
        await page.viewport(1280, 900);
      }
    },
  );

  test("an above search panel stays above the field as matches shrink and grow", async () => {
    const { el, trigger, popup } = await mountWithManyOptions();
    el.style.cssText = "position: fixed; left: 20px; bottom: 12px; width: 250px";
    await el.updateComplete;
    trigger.focus();
    await userEvent.keyboard("{ArrowDown}");
    const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
    await userEvent.fill(search, "Option 19");
    expect(el.shadowRoot!.querySelectorAll(".option")).toHaveLength(1);
    expect(popup.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      trigger.getBoundingClientRect().top,
    );
    await userEvent.fill(search, "");
    expect(el.shadowRoot!.querySelectorAll(".option").length).toBeGreaterThan(10);
    expect(popup.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      trigger.getBoundingClientRect().top,
    );
  });

  test("when neither side fits, the list scrolls below without covering a middle field or its search", async () => {
    await page.viewport(390, 320);
    try {
      const { el, trigger, popup } = await mountWithManyOptions();
      el.style.cssText = "position: fixed; left: 20px; top: 100px; width: 250px";
      await el.updateComplete;
      trigger.focus();
      await userEvent.keyboard("{ArrowDown}");
      const box = popup.getBoundingClientRect();
      const list = el.shadowRoot!.querySelector<HTMLElement>(".list")!;
      expect(box.top).toBeCloseTo(trigger.getBoundingClientRect().bottom, 0);
      expect(box.bottom).toBeLessThanOrEqual(innerHeight - 8);
      expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
      const search = el.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
      expect(search.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom);
      await userEvent.keyboard("{End}");
      await vi.waitFor(() => expect(list.scrollTop).toBeGreaterThan(0));
    } finally {
      await page.viewport(1280, 900);
    }
  });

  test("resize keeps the active last row visible and stops placing a removed field", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    await page.viewport(900, 800);
    try {
      const { el, trigger, popup } = await mountWithManyOptions();
      el.style.cssText = "position: fixed; right: 12px; top: 24px; width: 250px";
      await el.updateComplete;
      trigger.focus();
      await userEvent.keyboard("{ArrowDown}{End}");
      await page.viewport(390, 400);
      await vi.waitFor(() => {
        const box = popup.getBoundingClientRect();
        expect(box.right).toBeLessThanOrEqual(innerWidth - 8);
        expect(box.bottom).toBeLessThanOrEqual(innerHeight - 8);
        const last = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".option")].at(-1)!;
        expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom);
      });
      const listener = add.mock.calls.find(([type]) => type === "resize")![1];
      remove.mockClear();
      el.remove();
      expect(remove).toHaveBeenCalledWith("resize", listener);
    } finally {
      add.mockRestore();
      remove.mockRestore();
      await page.viewport(1280, 900);
    }
  });

  test("growing options in an open panel above the field keeps its bottom above the field", async () => {
    await page.viewport(390, 500);
    try {
      const { el, trigger, popup } = await mountCombobox();
      el.search = "never";
      el.options = [{ value: "one", label: "One" }];
      el.style.cssText = "position: fixed; left: 20px; bottom: 12px; width: 250px";
      await el.updateComplete;
      await userEvent.click(trigger);
      const initialHeight = popup.getBoundingClientRect().height;
      el.options = Array.from({ length: 20 }, (_, index) => ({
        value: String(index),
        label: `Option ${index}`,
      }));
      await el.updateComplete;
      expect(el.shadowRoot!.querySelectorAll(".option")).toHaveLength(20);
      expect(popup.getBoundingClientRect().height).toBeGreaterThan(initialHeight + 100);
      expect(popup.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        trigger.getBoundingClientRect().top,
      );
      expect(popup.getBoundingClientRect().top).toBeGreaterThanOrEqual(8);
    } finally {
      await page.viewport(1280, 900);
    }
  });
});

test("grouped options add one indent and keep the same row spacing, including search", async () => {
  const el = await mountWith('<wt-combobox label="Members" search="always"></wt-combobox>', [
    { value: "all", label: "All" },
    { value: "none", label: "None" },
    { value: "ann", label: "Ann", group: "Staff" },
    { value: "lewis", label: "Lewis", group: "Staff", depth: 1 },
  ]);
  host.style.setProperty("--wt-space-3", "11px");
  host.style.setProperty("--wt-space-4", "19px");
  await userEvent.click(fieldParts(el).trigger);
  const rows = optionRows(el);
  const heading = el.shadowRoot!.querySelector<HTMLElement>(".group-heading")!;
  const boxes = rows.map((row) => row.getBoundingClientRect());
  expect({
    plainGap: boxes[1]!.top - boxes[0]!.bottom,
    groupGap: boxes[3]!.top - boxes[2]!.bottom,
    groupHeightDifference: boxes[2]!.height - boxes[0]!.height,
    groupIndent:
      parseFloat(getComputedStyle(rows[2]!).paddingInlineStart) -
      parseFloat(getComputedStyle(heading).paddingInlineStart),
    groupedDepthPadding: parseFloat(getComputedStyle(rows[3]!).paddingInlineStart),
  }).toEqual({
    plainGap: 0,
    groupGap: 0,
    groupHeightDifference: 0,
    groupIndent: 19,
    groupedDepthPadding: 49,
  });
  await userEvent.type(el.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "Lewis");
  await el.updateComplete;
  expect(optionRows(el)).toHaveLength(1);
  expect(parseFloat(getComputedStyle(optionRows(el)[0]!).paddingInlineStart)).toBe(30);
});

/** A keydown an input method owns: flagged as composing, or, as Safari sends it, with key code 229. */
function composingKey(how: "isComposing" | "keyCode 229", key = "Enter"): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    composed: true,
    cancelable: true,
    isComposing: how === "isComposing",
  });
  if (how === "keyCode 229") Object.defineProperty(event, "keyCode", { value: 229 });
  return event;
}

test.each(["isComposing", "keyCode 229"] as const)(
  "an Enter that confirms an input-method character (%s) in the search box chooses nothing",
  async (how) => {
    const { el, trigger } = await mountWithOptions();
    await userEvent.click(trigger);
    await userEvent.keyboard("{ArrowDown}");
    const event = composingKey(how);
    searchBox(el).dispatchEvent(event);
    await el.updateComplete;
    expect(el.value).toBe("");
    expect(event.defaultPrevented).toBe(false);

    await userEvent.keyboard("{Enter}");
    expect(el.value).toBe("gluten-free");
  },
);

test.each(["isComposing", "keyCode 229"] as const)(
  "an Escape or arrow key an input method owns (%s) in the search box leaves the list alone",
  async (how) => {
    const { el, trigger, popup } = await mountWithOptions();
    await userEvent.click(trigger);
    for (const key of ["ArrowDown", "ArrowUp", "Escape"]) {
      const event = composingKey(how, key);
      searchBox(el).dispatchEvent(event);
      await el.updateComplete;
      expect(event.defaultPrevented).toBe(false);
    }
    expect(popup.matches(":popover-open")).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(searchBox(el));

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(false));
  },
);

test("search text follows the body size and doubled browser text", async () => {
  const rootStyle = document.documentElement.getAttribute("style");
  try {
    const { el, trigger } = await mountCombobox(
      '<wt-combobox label="Choice" search="always"></wt-combobox>',
    );
    trigger.click();
    await el.updateComplete;
    const control = el.shadowRoot!.querySelector("input.search")!;
    expect(getComputedStyle(control).fontSize).toBe("14px");
    document.documentElement.style.fontSize = "32px";
    expect(getComputedStyle(control).fontSize).toBe("28px");
    host.style.setProperty("--wt-font-size-md", "2rem");
    expect(getComputedStyle(control).fontSize).toBe("64px");
  } finally {
    if (rootStyle === null) document.documentElement.removeAttribute("style");
    else document.documentElement.setAttribute("style", rootStyle);
  }
});

const inheritNone: ComboboxOption = {
  value: "",
  label: "Heredar: Ninguno",
  valueLabel: "Ninguno",
  inherited: true,
};
const explicitNone = { value: "none", label: "Ninguno" };

test("the trigger shows a distinct inherited choice even with a hidden label", async () => {
  const { el, trigger } = await mountCombobox(
    `<wt-combobox label="Course" hide-label placeholder="Choose"></wt-combobox>`,
  );
  el.options = [explicitNone, inheritNone];
  el.inheritedSuffix = "heredado";
  await el.updateComplete;
  const arrow = () => trigger.querySelector('wt-icon[name="inherit"]');
  const description = () =>
    trigger
      .getAttribute("aria-describedby")
      ?.split(" ")
      .map((id) => el.shadowRoot!.getElementById(id)?.textContent?.trim());
  expect(trigger.querySelector(".value")!.textContent!.trim()).toBe("Ninguno");
  expect(arrow()?.checkVisibility()).toBe(true);
  expect(arrow()?.getAttribute("aria-hidden")).toBe("true");
  expect(getComputedStyle(arrow()!).color).toBe(mutedTokenColour());
  expect(getComputedStyle(trigger.querySelector(".value")!).color).toBe(mutedTokenColour());
  expect(description()).toEqual(["heredado"]);

  el.inTable = true;
  await el.updateComplete;
  expect(trigger.querySelector(".value")!.textContent!.trim()).toBe("Ninguno");
  expect(arrow()?.checkVisibility() ?? false).toBe(false);
  expect(description()).toEqual(["heredado"]);
  await userEvent.click(trigger);
  const inheritRow = optionRows(el)[0]!;
  const rowArrow = inheritRow.querySelector('wt-icon[name="inherit"]')!;
  expect(rowArrow.checkVisibility()).toBe(true);
  expect(getComputedStyle(rowArrow).color).toBe(mutedTokenColour());
  expect(getComputedStyle(inheritRow).color).toBe(mutedTokenColour());
  await userEvent.keyboard("{Escape}");
  el.inTable = false;
  el.value = "none";
  await el.updateComplete;
  expect(trigger.querySelector(".value")!.textContent!.trim()).toBe("Ninguno");
  expect(arrow()?.checkVisibility() ?? false).toBe(false);
  expect(description()).toBeUndefined();
});

test("keeps the inherit row first during search and Enter picks a matching ordinary choice", async () => {
  const { el, trigger } = await mountCombobox();
  el.options = [explicitNone, inheritNone, { value: "mains", label: "Mains" }];
  await el.updateComplete;
  trigger.focus();
  await userEvent.keyboard("ning");
  expect(optionRows(el).map((row) => row.querySelector(".option-label")!.textContent)).toEqual([
    "Heredar: Ninguno",
    "Ninguno",
  ]);
  expect(optionRows(el)[0]!.querySelector('wt-icon[name="inherit"]')).not.toBeNull();
  await userEvent.keyboard("{Enter}");
  expect(el.value).toBe("none");
});

test("an unmatched search leaves Enter idle until the inherit row is chosen", async () => {
  document.documentElement.lang = "en";
  const { el, trigger, popup } = await mountCombobox();
  el.options = [explicitNone, inheritNone];
  el.value = "none";
  await el.updateComplete;
  await userEvent.click(trigger);
  await userEvent.type(searchBox(el), "zzz");
  expect(optionRows(el)).toHaveLength(1);
  expect(optionRows(el)[0]!.querySelector(".option-label")!.textContent).toBe("Heredar: Ninguno");
  expect(popup.querySelector(".empty")?.textContent).toBe("No results");
  expect(searchBox(el).getAttribute("aria-activedescendant")).toBeNull();
  await userEvent.keyboard("{Enter}");
  expect(el.value).toBe("none");
  expect(popup.matches(":popover-open")).toBe(true);
  await userEvent.keyboard("{ArrowDown}{Enter}");
  expect(el.value).toBe("");
});

test("keeps the add action active after an unmatched search with an inherit row", async () => {
  const { el, trigger } = await mountCombobox();
  const add = vi.fn();
  el.addEventListener("wt-combobox-add", add);
  el.options = [explicitNone, inheritNone];
  el.allowAdd = true;
  await el.updateComplete;
  trigger.focus();
  await userEvent.keyboard("z");
  await userEvent.keyboard("{Enter}");
  expect(add).toHaveBeenCalledOnce();
  expect(add.mock.calls[0]![0].detail).toEqual({ text: "z" });
});

test.each([false, true])(
  "a search refresh chooses the first match if present (%s)",
  async (hasMatch) => {
    const { el, trigger, popup } = await mountCombobox();
    el.options = [inheritNone, { value: "mains", label: "Mains" }];
    await el.updateComplete;
    trigger.focus();
    await userEvent.keyboard("mai");
    el.options = [
      inheritNone,
      hasMatch ? { value: "main-courses", label: "Main courses" } : explicitNone,
    ];
    await el.updateComplete;
    await userEvent.keyboard("{Enter}");
    expect(el.value).toBe(hasMatch ? "main-courses" : "");
    expect(popup.matches(":popover-open")).toBe(!hasMatch);
  },
);

test("keeps a search action first without giving it Enter when a choice matches", async () => {
  const { el, trigger } = await mountCombobox();
  el.search = "always";
  el.preserveOrder = true;
  el.options = [
    {
      value: "new",
      label: "Add category",
      action: true,
      actionLabelForSearch: (text: string) => (text ? `Add ${text}` : "Add category"),
    },
    { value: "tea", label: "Tea" },
  ];
  const action = vi.fn();
  el.addEventListener("wt-combobox-action", action);
  await el.updateComplete;
  trigger.focus();
  await userEvent.keyboard("T");
  expect(optionRows(el).map((row) => row.textContent!.trim())).toEqual(["Add T", "Tea"]);
  await userEvent.keyboard("{Enter}");
  expect(el.value).toBe("tea");

  await userEvent.keyboard("Tea");
  expect(optionRows(el).map((row) => row.textContent!.trim())).toEqual(["Add Tea", "Tea"]);
  await userEvent.keyboard("{Home}{Enter}");
  expect(action.mock.calls.map(([event]) => event.detail)).toEqual([{ value: "new", text: "Tea" }]);

  await userEvent.keyboard("Cocoa  {Enter}");
  expect(action.mock.calls.map(([event]) => event.detail)).toEqual([
    { value: "new", text: "Tea" },
    { value: "new", text: "Cocoa" },
  ]);
  expect(el.value).toBe("tea");
});

test("an inherited choice without an inherited suffix gives the trigger no description", async () => {
  const { el, trigger } = await mountCombobox();
  el.options = [explicitNone, inheritNone];
  await el.updateComplete;
  expect(trigger.querySelector(".value")!.textContent!.trim()).toBe("Ninguno");
  expect(trigger.hasAttribute("aria-describedby")).toBe(false);
  expect(el.shadowRoot!.querySelectorAll(".hint")).toHaveLength(0);
});

test("every part naming the trigger is drawn, whether or not the choice is inherited", async () => {
  registerIcons({ "test-station": "M1 1H15V15H1Z" });
  const { el, trigger } = await mountCombobox();
  const named = () =>
    trigger
      .getAttribute("aria-labelledby")!
      .split(" ")
      .map((id) => el.shadowRoot!.getElementById(id)?.textContent?.trim());
  el.options = [explicitNone, { ...inheritNone, icon: "test-station", iconLabel: "Prep station" }];
  await el.updateComplete;
  expect(named()).toEqual(["Dietary tags", "Ninguno"]);
  el.value = "none";
  await el.updateComplete;
  expect(named()).toEqual(["Dietary tags", "Ninguno"]);
});

test("turning multiple choice off puts the inherit row first again", async () => {
  const { el, trigger } = await mountCombobox();
  el.multiple = true;
  el.options = [explicitNone, inheritNone, { value: "mains", label: "Mains" }];
  await el.updateComplete;
  const labels = () => optionRows(el).map((row) => row.querySelector(".option-label")!.textContent);
  await userEvent.click(trigger);
  expect(labels()).toEqual(["Ninguno", "Heredar: Ninguno", "Mains"]);
  await userEvent.keyboard("{Escape}");
  el.multiple = false;
  await el.updateComplete;
  await userEvent.click(trigger);
  expect(labels()).toEqual(["Heredar: Ninguno", "Mains", "Ninguno"]);
});

test("a refresh that drops the active row moves to the chosen one, not the inherit row", async () => {
  const { el, trigger } = await mountCombobox();
  el.options = [
    inheritNone,
    { value: "mains", label: "Mains" },
    { value: "starters", label: "Starters" },
  ];
  el.value = "starters";
  await el.updateComplete;
  trigger.focus();
  await userEvent.keyboard("{ArrowDown}");
  expect(activeRowText(el, searchBox(el))).toBe("Starters");
  await userEvent.keyboard("{ArrowUp}");
  expect(activeRowText(el, searchBox(el))).toBe("Mains");
  el.options = [
    inheritNone,
    { value: "starters", label: "Starters" },
    { value: "sweets", label: "Sweets" },
  ];
  await el.updateComplete;
  expect(activeRowText(el, searchBox(el))).toBe("Starters");
});

test("a refresh that keeps the active first row leaves it active", async () => {
  const { el, trigger } = await mountCombobox();
  el.options = [
    inheritNone,
    { value: "mains", label: "Mains" },
    { value: "starters", label: "Starters" },
  ];
  el.value = "starters";
  await el.updateComplete;
  trigger.focus();
  await userEvent.keyboard("{ArrowDown}{Home}");
  expect(activeRowText(el, searchBox(el))).toBe("Heredar: Ninguno");
  el.options = [...el.options, { value: "sweets", label: "Sweets" }];
  await el.updateComplete;
  expect(activeRowText(el, searchBox(el))).toBe("Heredar: Ninguno");
});

const PAPER_PRINTERS: ComboboxOption[] = [
  { value: "bar", label: "Bar", trailing: "receipt paper" },
  { value: "kitchen", label: "House kitchen printer", trailing: "receipt paper" },
  { value: "office", label: "Office", trailing: "A4" },
];

test("in a single choice with trailing text, the chosen row's trailing text ends where every other row's does", async () => {
  const el = await mountWith(
    '<wt-combobox label="Printer" value="kitchen" preserve-order></wt-combobox>',
    PAPER_PRINTERS,
  );
  await userEvent.click(fieldParts(el).trigger);
  const rights = optionRows(el).map(
    (row) => row.querySelector<HTMLElement>(".option-trailing")!.getBoundingClientRect().right,
  );
  expect(rights[1]).toBeCloseTo(rights[0]!, 0);
  expect(rights[2]).toBeCloseTo(rights[0]!, 0);
});

test("an open row leaves at least 16 px between its label and its trailing text", async () => {
  const el = await mountWith(
    '<wt-combobox label="Printer" value="bar" preserve-order></wt-combobox>',
    PAPER_PRINTERS,
  );
  await userEvent.click(fieldParts(el).trigger);
  for (const row of optionRows(el)) {
    const label = row.querySelector<HTMLElement>(".option-label")!.getBoundingClientRect();
    const trailing = row.querySelector<HTMLElement>(".option-trailing")!.getBoundingClientRect();
    expect(trailing.left - label.right).toBeGreaterThanOrEqual(16);
  }
});

test("the closed field leaves at least 16 px before its trailing text and 8 px after it, before the chevron", async () => {
  const el = await mountWith(
    '<wt-combobox label="Printer" value="kitchen" style="display: inline-block"></wt-combobox>',
    PAPER_PRINTERS,
  );
  const { trigger, value, chevron } = fieldParts(el);
  const trailing = trigger.querySelector<HTMLElement>(".option-trailing")!.getBoundingClientRect();
  expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth);
  expect(trailing.left - value.getBoundingClientRect().right).toBeGreaterThanOrEqual(16);
  expect(chevron.getBoundingClientRect().left - trailing.right).toBeGreaterThanOrEqual(8);
});

test("stable-width reserves each option's name with its trailing text, so a long name is not cut", async () => {
  const el = await mountWith(
    '<wt-combobox label="Printer" value="bar" stable-width style="display: inline-block"></wt-combobox>',
    PAPER_PRINTERS,
  );
  const { trigger, value } = fieldParts(el);
  const reserved = [...trigger.querySelectorAll(".width-option")].map((span) =>
    [...span.children].map((part) => part.textContent),
  );
  expect(reserved).toEqual([
    ["Bar", "receipt paper"],
    ["House kitchen printer", "receipt paper"],
    ["Office", "A4"],
  ]);
  const width = trigger.getBoundingClientRect().width;
  el.value = "kitchen";
  await el.updateComplete;
  expect(trigger.getBoundingClientRect().width).toBe(width);
  expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth);
  const trailing = trigger.querySelector<HTMLElement>(".option-trailing")!;
  expect(trailing.textContent).toBe("receipt paper");
  expect(trailing.getBoundingClientRect().right).toBeLessThanOrEqual(
    fieldParts(el).chevron.getBoundingClientRect().left,
  );
});

test("stable-width with trailing text still cuts a name too long for the field's maximum width", async () => {
  const long = "Downstairs terrace receipt printer by the back door";
  const el = await mountWith(
    '<wt-combobox label="Printer" value="long" stable-width style="display: inline-block"></wt-combobox>',
    [...PAPER_PRINTERS, { value: "long", label: long, trailing: "receipt paper" }],
  );
  el.style.setProperty("--wt-field-max-width", "260px");
  const { trigger, value } = fieldParts(el);
  expect(el.getBoundingClientRect().width).toBeLessThanOrEqual(260);
  expect(value.scrollWidth).toBeGreaterThan(value.clientWidth);
  const trailing = trigger.querySelector<HTMLElement>(".option-trailing")!.getBoundingClientRect();
  expect(trailing.right).toBeLessThanOrEqual(fieldParts(el).chevron.getBoundingClientRect().left);
});

const LONG_STATUS = "80 mm · deactivated · in the basement bar area";

/** The characters of an element's text, in order, each with where it is drawn; a collapsed
 * character, drawn nowhere, is left out. */
function drawnCharacters(el: HTMLElement): { char: string; rect: DOMRect }[] {
  const characters: { char: string; rect: DOMRect }[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    for (let i = 0; i < node.length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rect = range.getBoundingClientRect();
      if (rect.height > 0) characters.push({ char: node.data[i]!, rect });
    }
  }
  return characters;
}

/** Whether a character drawn at `rect` falls outside `box` across the line, so is clipped. */
const clippedOut = (rect: DOMRect, box: DOMRect) =>
  rect.right <= box.left + 0.5 || rect.left >= box.right - 0.5;

/** The lines an element's text is laid out on, read from where each character falls, clipped or
 * not; a line's `right` is where its last visible character ends. */
function textLines(el: HTMLElement): { text: string; right: number }[] {
  const box = el.getBoundingClientRect();
  const lines: { top: number; text: string; right: number }[] = [];
  for (const { char, rect } of drawnCharacters(el)) {
    const right = char.trim() && !clippedOut(rect, box) ? rect.right : -Infinity;
    const line = lines.find((entry) => Math.abs(entry.top - rect.top) < 1);
    if (line) {
      line.text += char;
      line.right = Math.max(line.right, right);
    } else lines.push({ top: rect.top, text: char, right });
  }
  return lines.map(({ text, right }) => ({ text: text.trim(), right }));
}

/** Whether an element's text is drawn whole on one line, inside its box. */
function drawnWhole(el: HTMLElement): boolean {
  const lines = textLines(el);
  return lines.length === 1 && lines[0]!.right <= el.getBoundingClientRect().right + 0.01;
}

/** The closed field's parts, with its trailing text. */
function closedParts(el: WtCombobox) {
  const parts = fieldParts(el);
  return {
    ...parts,
    line: parts.trigger.querySelector<HTMLElement>(".value-line")!,
    trailing: parts.trigger.querySelector<HTMLElement>(".value-line .option-trailing")!,
  };
}

/** Sets the width the closed field's name, gap and trailing text share to `width` px. */
async function setLineWidth(el: WtCombobox, width: number) {
  const { line } = closedParts(el);
  el.style.width = `${el.getBoundingClientRect().width + width - line.getBoundingClientRect().width}px`;
  await new Promise(requestAnimationFrame);
  expect(line.getBoundingClientRect().width).toBeCloseTo(width, 1);
}

/** How wide `text` is drawn in the closed name's font. */
function nameWidth(el: WtCombobox, text: string): number {
  return widthInFont(fieldParts(el).value, text);
}

/** How wide `text` is drawn on one line in `el`'s font. */
function widthInFont(el: HTMLElement, text: string): number {
  const probe = document.createElement("span");
  probe.style.font = getComputedStyle(el).font;
  probe.style.whiteSpace = "pre";
  probe.textContent = text;
  document.body.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

/** The trailing text's drawn width with the space after it, while it is drawn whole. */
function trailingWidth(trailing: HTMLElement): number {
  return (
    trailing.getBoundingClientRect().width + parseFloat(getComputedStyle(trailing).marginInlineEnd)
  );
}

const cutShort = (el: HTMLElement) => el.scrollWidth > el.clientWidth;
const besideName = (trailing: HTMLElement, value: HTMLElement) => {
  const a = trailing.getBoundingClientRect();
  const b = value.getBoundingClientRect();
  return Math.abs(a.top + a.height / 2 - (b.top + b.height / 2)) < 1;
};
const underName = (trailing: HTMLElement, value: HTMLElement) =>
  trailing.getBoundingClientRect().top >= value.getBoundingClientRect().bottom - 0.5 &&
  Math.abs(trailing.getBoundingClientRect().left - value.getBoundingClientRect().left) < 1;

test("a closed name's least is its first word and an ellipsis, six characters where that word is longer, or a short single word whole", () => {
  expect(
    [
      "Bar",
      " Bar ",
      "Kitchen",
      "Downstairs",
      "Back bar",
      " Back bar",
      "Back\tbar",
      "Office printer",
      "Downstairs terrace",
    ].map(leastName),
  ).toEqual([
    "Bar",
    " Bar ",
    "Kitchen",
    "Downst…",
    "Back…",
    "Back…",
    "Back…",
    "Office…",
    "Downst…",
  ]);
});

test("a closed field whose name and trailing text both fit draws both whole on one line", async () => {
  const el = await mountWith('<wt-combobox label="Printer" value="bar"></wt-combobox>', [
    { value: "bar", label: "Back bar", trailing: "receipt paper · switched off" },
  ]);
  const whole = nameWidth(el, "Back bar") + 16 + trailingWidth(closedParts(el).trailing);
  await setLineWidth(el, Math.ceil(whole) + 40);
  const { value, trailing, chevron, line } = closedParts(el);
  expect(cutShort(value)).toBe(false);
  expect(drawnWhole(trailing)).toBe(true);
  expect(besideName(trailing, value)).toBe(true);
  expect(trailing.getBoundingClientRect().right).toBeLessThanOrEqual(
    chevron.getBoundingClientRect().left - 7,
  );
  expect(line.getBoundingClientRect().right - trailing.getBoundingClientRect().right).toBeCloseTo(
    parseFloat(getComputedStyle(trailing).marginInlineEnd),
    0,
  );
});

test("a closed field too narrow for both cuts the name first and keeps its trailing text whole beside it", async () => {
  const el = await mountWith('<wt-combobox label="Printer" value="long"></wt-combobox>', [
    { value: "long", label: "Downstairs terrace receipt printer", trailing: "receipt paper" },
  ]);
  const least = nameWidth(el, "Downst…") + 16 + trailingWidth(closedParts(el).trailing);
  expect(least + 40).toBeLessThan(nameWidth(el, "Downstairs terrace receipt printer"));
  await setLineWidth(el, Math.ceil(least) + 40);
  const { value, trailing } = closedParts(el);
  expect(cutShort(value)).toBe(true);
  expect(getComputedStyle(value).textOverflow).toBe("ellipsis");
  expect(drawnWhole(trailing)).toBe(true);
  expect(besideName(trailing, value)).toBe(true);
  expect(trailing.getBoundingClientRect().left - value.getBoundingClientRect().right).toBeCloseTo(
    16,
    0,
  );
});

test("a closed field cuts the name before its trailing text as soon as the two no longer fit side by side", async () => {
  const status = "80 mm · switched off · in the upstairs bar";
  for (const [short, nameWhole] of [
    [0, true],
    [2, false],
  ] as const) {
    const el = await mountWith('<wt-combobox label="Printer" value="bar"></wt-combobox>', [
      { value: "bar", label: "Back bar", trailing: status },
    ]);
    const { value, trailing } = closedParts(el);
    const whole = nameWidth(el, "Back bar") + 16 + trailingWidth(trailing);
    await setLineWidth(el, Math.ceil(whole) - short);
    expect(cutShort(value), `${short} px short`).toBe(!nameWhole);
    expect(drawnWhole(trailing), `${short} px short`).toBe(true);
    expect(besideName(trailing, value), `${short} px short`).toBe(true);
    cleanup();
  }
});

test("a closed field keeps the name's first word and an ellipsis beside its trailing text, and below that puts the trailing text under the name", async () => {
  const status = "receipt paper · switched off";
  for (const [label, kept] of [
    ["Back bar", "Back…"],
    ["Downstairs terrace receipt printer", "Downst…"],
  ] as const) {
    for (const [spare, beside] of [
      [1, true],
      [-2, false],
    ] as const) {
      const el = await mountWith('<wt-combobox label="Printer" value="p"></wt-combobox>', [
        { value: "p", label, trailing: status },
      ]);
      const { value, trailing } = closedParts(el);
      const least = nameWidth(el, kept) + 16 + trailingWidth(trailing);
      await setLineWidth(el, Math.ceil(least) + spare);
      const where = `${label}, ${spare} px spare`;
      expect(besideName(trailing, value), where).toBe(beside);
      expect(underName(trailing, value), where).toBe(!beside);
      expect(drawnWhole(trailing), where).toBe(true);
      if (beside)
        expect(value.getBoundingClientRect().width, where).toBeGreaterThanOrEqual(
          nameWidth(el, kept) - 0.5,
        );
      cleanup();
    }
  }
});

test("at the Hardware dialog's phone width, trailing text goes under a whole short name", async () => {
  const el = await mountWith('<wt-combobox label="Printer" value="bar"></wt-combobox>', [
    { value: "bar", label: "Back bar", trailing: "receipt paper · deactivated" },
  ]);
  const { value, trailing, trigger, chevron } = closedParts(el);
  const oneLine = trigger.getBoundingClientRect().height;
  const alone = trailingWidth(trailing);
  expect(alone + 2).toBeLessThan(nameWidth(el, "Back…") + 16 + alone);
  await setLineWidth(el, Math.ceil(alone) + 2);
  expect(cutShort(value)).toBe(false);
  expect(underName(trailing, value)).toBe(true);
  expect(drawnWhole(trailing)).toBe(true);
  expect(trailing.getBoundingClientRect().right).toBeLessThanOrEqual(
    chevron.getBoundingClientRect().left,
  );
  expect(trigger.getBoundingClientRect().height).toBeGreaterThan(oneLine);
});

test("at the Hardware dialog's phone width, a long name is cut on its own line with its trailing text whole under it", async () => {
  const el = await mountWith('<wt-combobox label="Printer" value="long"></wt-combobox>', [
    {
      value: "long",
      label: "Downstairs terrace receipt printer",
      trailing: "receipt paper · switched off",
    },
  ]);
  const alone = trailingWidth(closedParts(el).trailing);
  expect(alone + 2).toBeLessThan(nameWidth(el, "Downstairs terrace receipt printer"));
  await setLineWidth(el, Math.ceil(alone) + 2);
  const { value, trailing, line } = closedParts(el);
  expect(cutShort(value)).toBe(true);
  expect(value.getBoundingClientRect().right).toBeCloseTo(line.getBoundingClientRect().right, 0);
  expect(underName(trailing, value)).toBe(true);
  expect(drawnWhole(trailing)).toBe(true);
});

/** Whether trailing text is drawn whole, its lines breaking only between its words. */
function wrappedWhole(trailing: HTMLElement, text: string): boolean {
  const lines = textLines(trailing);
  const box = trailing.getBoundingClientRect().right + 0.01;
  return (
    lines.map((line) => line.text).join(" ") === text &&
    lines.every((line) => line.right <= box) &&
    !cutShort(trailing)
  );
}

test("at the Hardware dialog's phone width, trailing text too wide for its own line wraps between words, every word shown", async () => {
  const status = "receipt paper · deactivated";
  const el = await mountWith('<wt-combobox label="Printer" value="bar"></wt-combobox>', [
    { value: "bar", label: "Back bar", trailing: status },
  ]);
  await setLineWidth(el, Math.ceil(trailingWidth(closedParts(el).trailing)) - 2);
  const { value, trailing, chevron } = closedParts(el);
  expect(cutShort(value)).toBe(false);
  expect(underName(trailing, value)).toBe(true);
  expect(textLines(trailing)).toHaveLength(2);
  expect(wrappedWhole(trailing, status)).toBe(true);
  expect(trailing.getBoundingClientRect().right).toBeLessThanOrEqual(
    chevron.getBoundingClientRect().left,
  );
});

/** The lines of an element's text that show inside its box, each with where its first and last
 * visible characters fall; a character drawn outside the box is clipped, so is left out. */
function visibleLines(el: HTMLElement): { text: string; left: number; right: number }[] {
  const box = el.getBoundingClientRect();
  const lines: { top: number; text: string; left: number; right: number }[] = [];
  for (const { char, rect } of drawnCharacters(el)) {
    if (clippedOut(rect, box)) continue;
    const [left, right] = char.trim() ? [rect.left, rect.right] : [Infinity, -Infinity];
    const line = lines.find((entry) => Math.abs(entry.top - rect.top) < 1);
    if (line) {
      line.text += char;
      line.left = Math.min(line.left, left);
      line.right = Math.max(line.right, right);
    } else lines.push({ top: rect.top, text: char, left, right });
  }
  return lines.map(({ text, left, right }) => ({ text: text.trim(), left, right }));
}

test("trailing text wrapped under the name starts its next part on a new line at its left edge, with no separator at either line's end or start", async () => {
  const status = "receipt paper · deactivated";
  const el = await mountWith('<wt-combobox label="Printer" value="bar"></wt-combobox>', [
    { value: "bar", label: "Back bar", trailing: status },
  ]);
  const { trailing } = closedParts(el);
  expect(visibleLines(trailing).map((line) => line.text)).toEqual([status]);
  const space = parseFloat(getComputedStyle(trailing).marginInlineEnd);
  const part = Math.max(
    widthInFont(trailing, "receipt paper"),
    widthInFont(trailing, "deactivated"),
  );
  const width = Math.ceil(part + space) + 4;
  expect(width).toBeLessThan(trailingWidth(trailing) - 4);
  await setLineWidth(el, width);
  const { value, chevron } = closedParts(el);
  expect(underName(trailing, value)).toBe(true);
  const lines = visibleLines(trailing);
  expect(lines.map((line) => line.text)).toEqual(["receipt paper", "deactivated"]);
  const left = trailing.getBoundingClientRect().left;
  for (const line of lines) {
    expect(line.left).toBeCloseTo(left, 0);
    expect(line.right).toBeLessThanOrEqual(chevron.getBoundingClientRect().left);
  }
  expect(trailing.textContent).toBe(status);
});

test("a closed field breaks a trailing word only where that word alone is wider than its line", async () => {
  const el = await mountWith('<wt-combobox label="Printer" value="bar"></wt-combobox>', [
    { value: "bar", label: "Bar", trailing: "deactivated" },
  ]);
  await setLineWidth(el, Math.floor(widthInFont(closedParts(el).trailing, "deactivated") / 2));
  const { trailing, line } = closedParts(el);
  expect(textLines(trailing).length).toBeGreaterThan(1);
  expect(
    textLines(trailing)
      .map((each) => each.text)
      .join(""),
  ).toBe("deactivated");
  expect(cutShort(trailing)).toBe(false);
  expect(trailing.getBoundingClientRect().right).toBeLessThanOrEqual(
    line.getBoundingClientRect().right,
  );
});

test("a narrow closed field moves long trailing text under the chosen name, keeping the name whole", async () => {
  const el = await mountWith(
    '<wt-combobox label="Printer" value="bar" stable-width style="width: 300px"></wt-combobox>',
    [{ value: "bar", label: "Back bar", trailing: LONG_STATUS }, ...PAPER_PRINTERS.slice(1)],
  );
  const { value, trailing, chevron } = closedParts(el);
  expect(value.clientWidth).toBeGreaterThan(0);
  expect(cutShort(value)).toBe(false);
  expect(underName(trailing, value)).toBe(true);
  expect(textLines(trailing).length).toBeGreaterThan(1);
  expect(wrappedWhole(trailing, LONG_STATUS)).toBe(true);
  expect(trailing.getBoundingClientRect().right).toBeLessThanOrEqual(
    chevron.getBoundingClientRect().left,
  );
});

test("a narrow closed field still shows short trailing text whole beside the chosen name", async () => {
  const el = await mountWith(
    '<wt-combobox label="Printer" value="bar" stable-width style="width: 300px"></wt-combobox>',
    [{ value: "bar", label: "Back bar", trailing: "80 mm" }, ...PAPER_PRINTERS.slice(1)],
  );
  const { trigger, value, chevron } = fieldParts(el);
  const trailing = trigger.querySelector<HTMLElement>(".value-line .option-trailing")!;
  expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth);
  expect(trailing.scrollWidth).toBeLessThanOrEqual(trailing.clientWidth);
  expect(chevron.getBoundingClientRect().left - trailing.getBoundingClientRect().right).toBeCloseTo(
    8,
    0,
  );
});

test("a narrow closed field keeps short trailing text whole beside a name too long to fit", async () => {
  const long = "Downstairs terrace receipt printer by the back door";
  const el = await mountWith(
    '<wt-combobox label="Printer" value="long" style="width: 300px"></wt-combobox>',
    [{ value: "long", label: long, trailing: "80 mm" }],
  );
  const { trigger, value } = fieldParts(el);
  const trailing = trigger.querySelector<HTMLElement>(".value-line .option-trailing")!;
  expect(value.scrollWidth).toBeGreaterThan(value.clientWidth);
  expect(trailing.clientWidth).toBeGreaterThan(0);
  expect(trailing.scrollWidth).toBeLessThanOrEqual(trailing.clientWidth);
});

test("a narrow closed field with a long name and long trailing text gives the name its own line and wraps the trailing text under it between words", async () => {
  const el = await mountWith(
    '<wt-combobox label="Printer" value="long" style="width: 300px"></wt-combobox>',
    [{ value: "long", label: "Downstairs terrace receipt printer", trailing: LONG_STATUS }],
  );
  const { value, trailing, chevron } = closedParts(el);
  expect(cutShort(value)).toBe(false);
  expect(underName(trailing, value)).toBe(true);
  expect(textLines(trailing).length).toBeGreaterThan(1);
  expect(wrappedWhole(trailing, LONG_STATUS)).toBe(true);
  expect(trailing.getBoundingClientRect().right).toBeLessThanOrEqual(
    chevron.getBoundingClientRect().left - 7,
  );
});

test("an open row with a description and trailing text gives the description the width the trailing text leaves", async () => {
  const el = await mountWith(
    '<wt-combobox label="Printer" value="kitchen" preserve-order style="width: 320px"></wt-combobox>',
    [
      { value: "kitchen", label: "Kitchen", trailing: "58 mm" },
      { value: "bar", label: "Bar", description: "Drinks and bar snacks", trailing: "80 mm" },
    ],
  );
  await userEvent.click(fieldParts(el).trigger);
  const bar = optionRows(el)[1]!;
  const label = bar.querySelector<HTMLElement>(".option-label")!.getBoundingClientRect();
  const description = bar.querySelector<HTMLElement>(".option-description")!;
  const trailing = bar.querySelector<HTMLElement>(".option-trailing")!.getBoundingClientRect();
  expect(trailing.left - description.getBoundingClientRect().right).toBeCloseTo(16, 0);
  expect(description.getClientRects().length).toBe(1);
  expect(description.getBoundingClientRect().height).toBeLessThan(2 * label.height);
});

test("an open row on a 320 px screen wraps long trailing text whole, ending at the row's end, beside its name", async () => {
  const [width, height] = [window.innerWidth, window.innerHeight];
  await page.viewport(320, 700);
  onTestFinished(() => page.viewport(width, height));
  const el = await mountWith(
    '<wt-combobox label="Printer" value="kitchen" preserve-order></wt-combobox>',
    [
      { value: "kitchen", label: "Kitchen", trailing: "58 mm" },
      { value: "bar", label: "Back bar", trailing: LONG_STATUS },
    ],
  );
  await userEvent.click(fieldParts(el).trigger);
  const [kitchen, bar] = optionRows(el);
  const label = bar!.querySelector<HTMLElement>(".option-label")!;
  const trailing = bar!.querySelector<HTMLElement>(".option-trailing")!;
  expect(label.clientWidth).toBeGreaterThan(0);
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
  expect(label.getBoundingClientRect().height).toBeCloseTo(
    kitchen!.querySelector(".option-label")!.getBoundingClientRect().height,
    0,
  );
  const lines = textLines(trailing);
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.map((line) => line.text).join(" ")).toBe(LONG_STATUS);
  const edge = kitchen!
    .querySelector<HTMLElement>(".option-trailing")!
    .getBoundingClientRect().right;
  for (const line of lines) expect(line.right).toBeCloseTo(edge, 0);
  expect(trailing.getBoundingClientRect().right).toBeLessThanOrEqual(
    bar!.querySelector(".tick-space")!.getBoundingClientRect().left,
  );
});

test("an open row breaks a trailing word too long for its share rather than draw past it", async () => {
  const [width, height] = [window.innerWidth, window.innerHeight];
  await page.viewport(320, 700);
  onTestFinished(() => page.viewport(width, height));
  const word = "Deactivateddeactivateddeactivateddeactivated";
  const el = await mountWith(
    '<wt-combobox label="Printer" value="kitchen" preserve-order></wt-combobox>',
    [
      { value: "kitchen", label: "Kitchen", trailing: "58 mm" },
      { value: "bar", label: "Back bar", trailing: word },
    ],
  );
  await userEvent.click(fieldParts(el).trigger);
  const bar = optionRows(el)[1]!;
  const trailing = bar.querySelector<HTMLElement>(".option-trailing")!;
  const lines = textLines(trailing);
  expect(lines.map((line) => line.text).join("")).toBe(word);
  const right = trailing.getBoundingClientRect().right;
  for (const line of lines) expect(line.right).toBeLessThanOrEqual(right + 0.01);
  expect(right).toBeLessThanOrEqual(bar.querySelector(".tick-space")!.getBoundingClientRect().left);
});

test("an open row with a long name and long trailing text gives each half the line", async () => {
  const [width, height] = [window.innerWidth, window.innerHeight];
  await page.viewport(316, 700);
  onTestFinished(() => page.viewport(width, height));
  const el = await mountWith(
    '<wt-combobox label="Printer" value="kitchen" preserve-order></wt-combobox>',
    [
      { value: "kitchen", label: "Kitchen", trailing: "58 mm" },
      {
        value: "long",
        label: "Downstairs terrace receipt printer",
        trailing: "80 mm · switched off · in the upstairs bar",
      },
    ],
  );
  host.style.margin = "0 8px";
  await userEvent.click(fieldParts(el).trigger);
  expect(fieldParts(el).popup.getBoundingClientRect().width).toBeCloseTo(300, 0);
  const row = optionRows(el)[1]!;
  const half = (row.querySelector(".option-line")!.getBoundingClientRect().width - 16) / 2;
  const label = row.querySelector<HTMLElement>(".option-label")!.getBoundingClientRect().width;
  const trailing = row.querySelector<HTMLElement>(".option-trailing")!;
  expect(label).toBeCloseTo(half, 0);
  expect(trailing.getBoundingClientRect().width).toBeCloseTo(half, 0);
  expect(textLines(trailing).length).toBeGreaterThan(1);
});

/** An element's width when drawn at `size` (`min-content`: its longest word; `max-content`: its
 * whole text on one line). */
function widthAt(el: HTMLElement, size: "min-content" | "max-content"): number {
  el.style.width = size;
  const width = el.getBoundingClientRect().width;
  el.style.width = "";
  return width;
}

/** Opens a pick-one list of `options` and returns its rows' parts, with how much of the list a
 * row's line does not get. Where `width` is given, the window is sized so that its 8 px gutters
 * hold the field and the list to `width` rounded to a whole pixel; the caller restores the window. */
async function openTrailingRows(options: ComboboxOption[], value: string, width: number | null) {
  if (width !== null) await page.viewport(Math.round(width) + 16, 700);
  const el = await mountWith(
    `<wt-combobox label="Printer" value="${value}" preserve-order></wt-combobox>`,
    options,
  );
  if (width !== null) host.style.margin = "0 8px";
  await userEvent.click(fieldParts(el).trigger);
  const rows = optionRows(el).map((row) => ({
    line: row.querySelector<HTMLElement>(".option-line")!,
    label: row.querySelector<HTMLElement>(".option-label")!,
    trailing: row.querySelector<HTMLElement>(".option-trailing")!,
  }));
  const chrome =
    fieldParts(el).popup.getBoundingClientRect().width -
    rows[0]!.line.getBoundingClientRect().width;
  return { el, rows, chrome };
}

test("a short name keeps trailing text that fits beside it on one line, and wraps it between words a pixel narrower", async () => {
  const [width, height] = [window.innerWidth, window.innerHeight];
  onTestFinished(() => page.viewport(width, height));
  const options = [
    { value: "kitchen", label: "Kitchen", trailing: "receipt paper" },
    { value: "bar", label: "Back bar", trailing: "receipt paper · switched off" },
  ];
  const measured = await openTrailingRows(options, "bar", null);
  const bar = measured.rows[1]!;
  const needs = widthAt(bar.label, "max-content") + 16 + widthAt(bar.trailing, "max-content");
  cleanup();
  for (const [spare, lines] of [
    [1, 1],
    [-1, 2],
  ] as const) {
    const { rows } = await openTrailingRows(options, "bar", needs + spare + measured.chrome);
    const drawn = textLines(rows[1]!.trailing);
    expect(drawn.length, `${spare} px spare`).toBe(lines);
    expect(drawn.map((line) => line.text).join(" "), `${spare} px spare`).toBe(
      options[1]!.trailing,
    );
    expect(textLines(rows[1]!.label).length, `${spare} px spare`).toBe(1);
    cleanup();
  }
});

test("an open row's trailing text wrapped onto two lines shows no separator at either line's end or start", async () => {
  const [width, height] = [window.innerWidth, window.innerHeight];
  onTestFinished(() => page.viewport(width, height));
  const options = [
    { value: "kitchen", label: "Kitchen", trailing: "receipt paper" },
    { value: "bar", label: "Back bar", trailing: "receipt paper · switched off" },
  ];
  const measured = await openTrailingRows(options, "bar", null);
  const bar = measured.rows[1]!;
  expect(visibleLines(bar.trailing).map((line) => line.text)).toEqual([options[1]!.trailing]);
  const needs = widthAt(bar.label, "max-content") + 16 + widthAt(bar.trailing, "max-content");
  cleanup();
  const { rows } = await openTrailingRows(options, "bar", needs - 1 + measured.chrome);
  const trailing = rows[1]!.trailing;
  const lines = visibleLines(trailing);
  expect(lines.map((line) => line.text)).toEqual(["receipt paper", "switched off"]);
  for (const line of lines)
    expect(line.right).toBeCloseTo(trailing.getBoundingClientRect().right, 0);
  expect(trailing.textContent).toBe(options[1]!.trailing);
});

test("a narrow open row wraps its name rather than break a trailing word, while both longest words fit", async () => {
  const [width, height] = [window.innerWidth, window.innerHeight];
  onTestFinished(() => page.viewport(width, height));
  const options = [
    { value: "kitchen", label: "Kitchen", trailing: "receipt paper" },
    { value: "terrace", label: "Terrace", trailing: "receipt paper · busy" },
    { value: "bar", label: "Back bar", trailing: "receipt paper · deactivated" },
  ];
  const measured = await openTrailingRows(options, "bar", null);
  const bar = measured.rows[2]!;
  // Room for "Back" and "deactivated" side by side, but not for "Back bar" beside "deactivated".
  const words = widthAt(bar.label, "min-content") + 16 + widthAt(bar.trailing, "min-content");
  expect(widthAt(bar.label, "max-content") - widthAt(bar.label, "min-content")).toBeGreaterThan(4);
  cleanup();
  const { el, rows } = await openTrailingRows(options, "bar", words + 3 + measured.chrome);
  rows.forEach(({ trailing }, index) => {
    const drawn = textLines(trailing).map((line) => line.text);
    expect(drawn.join(" "), drawn.join(" / ")).toBe(options[index]!.trailing);
  });
  const name = rows[2]!.label;
  expect(textLines(name).map((line) => line.text)).toEqual(["Back", "bar"]);
  expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
  const edge = rows[0]!.trailing.getBoundingClientRect().right;
  for (const { label, trailing } of rows) {
    expect(trailing.getBoundingClientRect().right).toBeCloseTo(edge, 0);
    const gap = trailing.getBoundingClientRect().left - label.getBoundingClientRect().right;
    expect(gap).toBeGreaterThanOrEqual(15.5);
  }
  const { trigger, popup } = fieldParts(el);
  expect(popup.getBoundingClientRect().width).toBeCloseTo(trigger.getBoundingClientRect().width, 0);
});

test("beside a row whose trailing text wraps, a short row keeps its trailing text on one line at the row's end", async () => {
  const [width, height] = [window.innerWidth, window.innerHeight];
  await page.viewport(390, 700);
  onTestFinished(() => page.viewport(width, height));
  const kitchen = { value: "kitchen", label: "Kitchen", trailing: "58 mm" };
  const rowOf = async (options: ComboboxOption[]) => {
    const el = await mountWith(
      '<wt-combobox label="Printer" value="kitchen" preserve-order></wt-combobox>',
      options,
    );
    host.style.margin = "0 17px";
    await userEvent.click(fieldParts(el).trigger);
    const row = optionRows(el)[0]!;
    const trailing = row.querySelector<HTMLElement>(".option-trailing")!;
    const tick = row.querySelector<HTMLElement>(".tick")!.getBoundingClientRect();
    return { row: row.getBoundingClientRect(), trailing, tick, el };
  };
  const alone = await rowOf([kitchen, { value: "bar", label: "Bar", trailing: "80 mm" }]);
  const expected = {
    height: alone.row.height,
    end: alone.row.right - alone.trailing.getBoundingClientRect().right,
    gap: alone.tick.left - alone.trailing.getBoundingClientRect().right,
  };
  cleanup();
  const beside = await rowOf([kitchen, { value: "bar", label: "Back bar", trailing: LONG_STATUS }]);
  const wrapped = optionRows(beside.el)[1]!.querySelector<HTMLElement>(".option-trailing")!;
  expect(textLines(wrapped).length).toBeGreaterThan(1);
  expect(drawnWhole(beside.trailing)).toBe(true);
  expect(beside.row.height).toBeCloseTo(expected.height, 0);
  expect(beside.row.right - beside.trailing.getBoundingClientRect().right).toBeCloseTo(
    expected.end,
    0,
  );
  expect(beside.tick.left - beside.trailing.getBoundingClientRect().right).toBeCloseTo(
    expected.gap,
    0,
  );
});

test("stable-width with trailing text opens a list exactly as wide as the closed field", async () => {
  for (const value of ["kitchen", "bar"]) {
    const el = await mountWith(
      `<wt-combobox label="Printer" value="${value}" stable-width style="display: inline-block"></wt-combobox>`,
      PAPER_PRINTERS,
    );
    await userEvent.click(fieldParts(el).trigger);
    const { trigger, popup } = fieldParts(el);
    expect(popup.getBoundingClientRect().width).toBeCloseTo(
      trigger.getBoundingClientRect().width,
      0,
    );
    cleanup();
  }
});

test("a narrow field in a wide window opens a list wider than the field, its long row's name and trailing text each on one line", async () => {
  const [width, height] = [window.innerWidth, window.innerHeight];
  await page.viewport(1024, 700);
  onTestFinished(() => page.viewport(width, height));
  const el = await mountWith(
    '<wt-combobox label="Printer" value="kitchen" preserve-order style="width: 172px"></wt-combobox>',
    [
      { value: "kitchen", label: "Kitchen", trailing: "58 mm" },
      {
        value: "long",
        label: "Downstairs terrace receipt printer by the doors",
        trailing: "receipt paper · switched off",
      },
    ],
  );
  host.style.margin = "0 17px";
  await userEvent.click(fieldParts(el).trigger);
  const { trigger, popup } = fieldParts(el);
  const field = trigger.getBoundingClientRect();
  const list = popup.getBoundingClientRect();
  expect(list.width).toBeGreaterThan(field.width + 100);
  expect(list.left).toBeGreaterThanOrEqual(8);
  expect(list.right).toBeLessThanOrEqual(innerWidth - 8);
  const row = optionRows(el)[1]!;
  expect(textLines(row.querySelector<HTMLElement>(".option-label")!).length).toBe(1);
  const trailing = textLines(row.querySelector<HTMLElement>(".option-trailing")!);
  expect(trailing.map((line) => line.text)).toEqual(["receipt paper · switched off"]);
});

test("on a phone, a long trailing row widens the list past its field only as far as the 8 px gutters, and shares its line there", async () => {
  const [width, height] = [window.innerWidth, window.innerHeight];
  await page.viewport(390, 700);
  onTestFinished(() => page.viewport(width, height));
  const cases = [
    { status: "80 mm · switched off · in the upstairs bar", stable: "" },
    { status: LONG_STATUS, stable: "" },
    { status: LONG_STATUS, stable: "stable-width" },
  ];
  for (const { status, stable } of cases) {
    const el = await mountWith(
      `<wt-combobox label="Printer" value="bar" preserve-order ${stable}></wt-combobox>`,
      [
        { value: "kitchen", label: "Kitchen", trailing: "58 mm" },
        { value: "bar", label: "Back bar", trailing: status },
      ],
    );
    host.style.margin = "0 17px";
    await userEvent.click(fieldParts(el).trigger);
    const { trigger, popup } = fieldParts(el);
    const field = trigger.getBoundingClientRect();
    const list = popup.getBoundingClientRect();
    expect(list.width, `${stable} ${status}: width`).toBeGreaterThan(field.width);
    expect(list.left, `${stable} ${status}: left`).toBeGreaterThanOrEqual(8);
    expect(list.right, `${stable} ${status}: right`).toBeLessThanOrEqual(innerWidth - 8);
    if (status === LONG_STATUS) {
      expect(list.left, `${stable}: left`).toBeCloseTo(8, 0);
      expect(list.right, `${stable}: right`).toBeCloseTo(innerWidth - 8, 0);
    }
    const [kitchen, bar] = optionRows(el);
    const label = bar!.querySelector<HTMLElement>(".option-label")!;
    const trailing = bar!.querySelector<HTMLElement>(".option-trailing")!;
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    expect(label.getBoundingClientRect().height).toBeCloseTo(
      kitchen!.querySelector(".option-label")!.getBoundingClientRect().height,
      0,
    );
    const lines = textLines(trailing);
    expect(lines.map((line) => line.text).join(" "), status).toBe(status);
    if (status === LONG_STATUS) expect(lines.length, stable).toBeGreaterThan(1);
    const right = trailing.getBoundingClientRect().right;
    for (const line of lines) expect(line.right, status).toBeLessThanOrEqual(right + 0.01);
    cleanup();
  }
});

test("a single choice without trailing text keeps no space for a tick on its unchosen rows", async () => {
  const el = await mountWith(
    '<wt-combobox label="Dietary tags" value="vegan" preserve-order></wt-combobox>',
  );
  await userEvent.click(fieldParts(el).trigger);
  const rows = optionRows(el);
  for (const row of [rows[0]!, rows[2]!]) {
    expect([...row.children].map((child) => child.className)).toEqual(["option-label"]);
    const label = row.querySelector<HTMLElement>(".option-label")!.getBoundingClientRect();
    expect(row.getBoundingClientRect().right - label.right).toBeCloseTo(
      parseFloat(getComputedStyle(row).paddingInlineEnd),
      0,
    );
  }
});

test("a zone can inherit, choose Any till explicitly or select several named tills", async () => {
  const el = await mountWith(
    '<wt-combobox label="Tills" multiple show-empty-option></wt-combobox>',
    [
      { value: "any", label: "Any till", fixed: true, exclusive: true },
      { value: "", label: "Inherit: Hall", valueLabel: "Hall", inherited: true },
      { value: "bar", label: "Bar" },
      { value: "hall", label: "Hall" },
    ],
  );
  const { trigger } = fieldParts(el);
  const changes: string[][] = [];
  el.addEventListener("wt-change", (event) =>
    changes.push((event as CustomEvent<{ values: string[] }>).detail.values),
  );
  await userEvent.click(trigger);
  const [inherit, any, bar, hall] = optionRows(el);
  expect(inherit!.textContent).toContain("Inherit: Hall");
  expect(inherit!.getAttribute("aria-selected")).toBe("true");
  await userEvent.click(bar!);
  await userEvent.click(hall!);
  await userEvent.click(any!);
  expect(trigger.textContent).toContain("Any till");
  expect(any!.getAttribute("aria-selected")).toBe("true");
  expect(inherit!.getAttribute("aria-selected")).toBe("false");
  await userEvent.click(bar!);
  await userEvent.click(inherit!);
  expect(changes).toEqual([["bar"], ["bar", "hall"], ["any"], ["bar"], []]);
  expect(trigger.textContent).toContain("Hall");
  expect(trigger.querySelector('wt-icon[name="inherit"]')).not.toBeNull();
});
