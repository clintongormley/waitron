import { editSecondName, nameTargets } from "./form-translations.test-fixture.js";
import { useLocale } from "../testing/locale-setup.js";
import { page, userEvent } from "vitest/browser";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { EMPTY_REQUIRED, registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { cleanupWidgets, closeReportsDelivered, mountWidget } from "./test-helpers.js";
import { formMessageOf, inputContentBox, typedTextBox } from "@waitron/ui/src/test-helpers.js";
// Value import (not `import type`): pulls the module in for its `@customElement` side effect, so
// `mountWidget` can create `dashboard-extra-list-form`.
import { ExtraListForm } from "./extra-list-form.js";
import type { ExtraList, ExtraListInput, Product } from "../api/client.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";

useLocale("en-GB");

registerIcons(DASHBOARD_ICONS);
afterEach(cleanupWidgets);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const BACON = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const EGG = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";
const BACON_ITEM = "11111111-1111-4111-8111-111111111111";
const EGG_ITEM = "22222222-2222-4222-8222-222222222222";

/**
 * The two products below are priced DIFFERENTLY on purpose: the inheritance hint is only checkable
 * when a placeholder taken from the wrong product would read differently from the right one.
 *
 * All THREE of a product's names read differently too (CLAUDE.md §3). A blank `kitchenName` would
 * fall back to the staff name, so a cell reading the kitchen name where the staff name belongs would
 * pass whichever one it read.
 */
function product(overrides: Partial<Product> = {}): Product {
  return {
    id: BACON,
    modifiers: [],
    categoryId: "category-1",
    name: "Bacon",
    customerName: { es: "Smoked bacon strips" },
    unitId: "00000000-0000-0000-0000-000000000001",
    unit: {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "00000000-0000-0000-0000-000000000001",
      name: { es: "Single unit" },
      precision: 0,
      abbreviation: { es: "ud" },
    },
    description: null,
    kitchenName: "BCN",
    dietaryDeclarations: [],
    pricingUnit: "each",
    unitPrice: "1.50",
    takeawayVatRate: "10.00",
    active: true,
    available: true,
    ordering: "not_sold_separately",
    allergens: null,
    diet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
    dietOverride: null,
    image: null,
    color: null,
    variants: [],
    courseId: null,
    ...overrides,
  };
}

const products: Product[] = [
  product(),
  product({
    id: EGG,
    name: "Fried egg",
    customerName: { es: "Fried egg topping" },
    kitchenName: "FRIEDEGG",
    unitPrice: "0.80",
  }),
];

/**
 * The three names read DIFFERENTLY everywhere in this fixture (CLAUDE.md §3): a surface that shows
 * the staff name where the customer name belongs fails instead of passing by coincidence.
 */
const addons: ExtraList = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Add-ons",
  customerName: { en: "Make it yours", es: "Add a topping" },
  kitchenName: "ADD",
  minPicks: 0,
  maxPicks: 2,
  active: true,
  items: [
    { id: BACON_ITEM, productId: BACON, maxQuantity: 2, preselected: true, price: "2.00" },
    { id: EGG_ITEM, productId: EGG, maxQuantity: 1, preselected: false, price: null },
  ],
};

/** The picker offers no product the list holds, so a duplicate comes only from a list the form is
 * given. */
const baconTwice: ExtraList = {
  ...addons,
  id: "44444444-4444-4444-8444-444444444444",
  items: [
    { id: BACON_ITEM, productId: BACON, maxQuantity: 1, preselected: false, price: null },
    { id: EGG_ITEM, productId: BACON, maxQuantity: 1, preselected: false, price: null },
  ],
};

const languages = { defaultLanguage: "en", languages: ["en", "es"] };

async function mount(props: Partial<ExtraListForm> = {}) {
  return mountWidget<ExtraListForm>("dashboard-extra-list-form", {
    open: true,
    languages,
    products,
    ...props,
  });
}

function field<T extends Element>(el: ExtraListForm, name: string): T {
  return el.shadowRoot!.querySelector<T>(`[name="${name}"]`)!;
}

/** Type into a `wt-input` the way the primitive announces a change. */
async function type(el: ExtraListForm, name: string, value: string): Promise<void> {
  field(el, name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

/** Flip a `wt-switch` the way the primitive announces a change. */
async function toggle(el: ExtraListForm, name: string, checked: boolean): Promise<void> {
  field(el, name).dispatchEvent(
    new CustomEvent("wt-change", { detail: { checked }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

async function click(el: ExtraListForm, testId: string): Promise<void> {
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${testId}"]`)!.click();
  await el.updateComplete;
}

function picker(el: ExtraListForm): HTMLElementTagNameMap["wt-combobox"] {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    '[data-test="add-product"]',
  )!;
}

async function openPicker(el: ExtraListForm): Promise<HTMLElementTagNameMap["wt-combobox"]> {
  const combobox = picker(el);
  await combobox.updateComplete;
  combobox.shadowRoot!.querySelector<HTMLElement>("button.trigger")!.click();
  await combobox.updateComplete;
  return combobox;
}

async function addItem(el: ExtraListForm, name: string): Promise<void> {
  const combobox = await openPicker(el);
  const option = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (row) => row.textContent!.trim() === name,
  );
  if (option === undefined) throw new Error(`the picker offers no product called ${name}`);
  option.click();
  await el.updateComplete;
}

function text(el: ExtraListForm, testId: string): string {
  return el.shadowRoot!.querySelector(`[data-test="${testId}"]`)!.textContent!.trim();
}

async function bottomOf(el: ExtraListForm): Promise<string> {
  const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}

const saveOf = (el: ExtraListForm): HTMLElementTagNameMap["wt-button"] =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!;

/** Save as a form opened and left untouched draws it: quiet and disabled. */
function expectSaveQuiet(el: ExtraListForm): void {
  expect(saveOf(el).disabled).toBe(true);
  expect(saveOf(el).variant).toBe("secondary");
}

const errorOf = (el: ExtraListForm, name: string): string =>
  field<HTMLElementTagNameMap["wt-input"]>(el, name).error;

/** Counts submissions as well as capturing the last one: a composed event re-emitted without
 * stopping the original arrives twice, and a single-shot listener cannot see that. */
function record(host: HTMLElement) {
  const seen: ExtraListInput[] = [];
  host.addEventListener("wt-submit", (event) => {
    seen.push((event as CustomEvent<{ value: ExtraListInput }>).detail.value);
  });
  return seen;
}

it("submits a new list once, minting an id for every item it was given", async () => {
  const { el, host } = await mount();
  const submitted = record(host);

  await type(el, "name", "Add-ons");
  await type(el, "customer-name-en", "Make it yours");
  disclosure(el).open = true;
  await disclosure(el).updateComplete;
  await editSecondName(el, "Add a topping");
  await type(el, "kitchen-name", "ADD");
  await type(el, "max-picks", "2");
  await addItem(el, "Bacon");
  await type(el, "item-0-max-quantity", "3");
  await toggle(el, "item-0-preselected", true);
  await type(el, "item-0-price", "2.00");
  await addItem(el, "Fried egg");
  await click(el, "save");

  expect(submitted).toHaveLength(1);
  const value = submitted[0]!;
  expect(value.items.map((item) => item.id)).toEqual([
    expect.stringMatching(UUID),
    expect.stringMatching(UUID),
  ]);
  expect(value).toEqual({
    name: "Add-ons",
    customerName: { en: "Make it yours", es: "Add a topping" },
    kitchenName: "ADD",
    minPicks: 0,
    maxPicks: 2,
    active: true,
    items: [
      {
        id: value.items[0]!.id,
        productId: BACON,
        maxQuantity: 3,
        preselected: true,
        price: "2.00",
      },
      { id: value.items[1]!.id, productId: EGG, maxQuantity: 1, preselected: false, price: null },
    ],
  });
});

it("submits an edit under the ids it was given, keeping the fields it did not touch", async () => {
  const { el, host } = await mount({ value: addons });
  const submitted = record(host);

  await type(el, "item-0-max-quantity", "4");
  await toggle(el, "active", false);
  await click(el, "save");

  expect(submitted).toEqual([
    {
      name: "Add-ons",
      customerName: addons.customerName,
      kitchenName: "ADD",
      minPicks: 0,
      maxPicks: 2,
      active: false,
      items: [{ ...addons.items[0]!, maxQuantity: 4 }, { ...addons.items[1]! }],
    },
  ]);
});

it("clears an item's maximum from two through one to no limit and submits null", async () => {
  const { el, host } = await mount({ value: addons });
  const submitted = record(host);
  const stepper = field<HTMLElementTagNameMap["wt-number-stepper"]>(el, "item-0-max-quantity");
  const decrease = stepper.shadowRoot!.querySelector<HTMLButtonElement>('[data-step="-1"]')!;
  decrease.click();
  await el.updateComplete;
  expect(stepper.value).toBe("1");
  decrease.click();
  await el.updateComplete;
  expect(stepper.value).toBe("");
  expect(stepper.shadowRoot!.querySelector("input")!.placeholder).toBe("∞");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.items[0]!.maxQuantity).toBeNull();
});

it("shows each row's product by its STAFF name, not the customer-facing or kitchen one", async () => {
  const { el } = await mount({ value: addons });

  expect(text(el, "item-0-product")).toBe("Bacon");
  expect(text(el, "item-1-product")).toBe("Fried egg");
  expect(el.shadowRoot!.textContent).not.toContain("Smoked bacon strips");
  expect(el.shadowRoot!.textContent).not.toContain("Fried egg topping");
  expect(el.shadowRoot!.textContent).not.toContain("BCN");
  expect(el.shadowRoot!.textContent).not.toContain("FRIEDEGG");
});

it("hints an inherited price with the product's own and submits it as null", async () => {
  const { el, host } = await mount();
  const submitted = record(host);

  await type(el, "name", "Add-ons");
  await addItem(el, "Fried egg");
  await addItem(el, "Bacon");

  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "item-0-price").value).toBe("");
  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-price").inherited).toEqual({
    value: "0.80",
    inTable: true,
    suffix: t("inherit.suffix"),
  });
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "item-1-price").inherited?.value).toBe(
    "1.50",
  );

  await click(el, "save");
  expect(submitted[0]!.items.map((item) => item.price)).toEqual([null, null]);
});

it("submits a typed price as a string, even when it is the product's own price", async () => {
  const { el, host } = await mount();
  const submitted = record(host);

  await type(el, "name", "Add-ons");
  await addItem(el, "Fried egg");
  await type(el, "item-0-price", "0.80");
  await click(el, "save");

  expect(submitted[0]!.items[0]!.price).toBe("0.80");
});

it("marks a typed zero as an override and returns to the inherited price when cleared", async () => {
  const { el } = await mount({ value: addons });
  const price = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-1-price");
  expect(price.overriding).toBe(false);
  await type(el, "item-1-price", "0");
  await price.updateComplete;
  expect(price.overriding).toBe(true);
  await type(el, "item-1-price", "");
  await price.updateComplete;
  expect(price.overriding).toBe(false);
  expect(price.inherited?.value).toBe("0.80");
  await type(el, "item-1-price", " ");
  await price.updateComplete;
  expect(price.overriding).toBe(false);
});

it.each([390, 310])(
  "keeps the quantity, portion and price fields clear of one another at %ipx",
  async (frame) => {
    const width = innerWidth;
    const height = innerHeight;
    await page.viewport(frame, 844);
    onTestFinished(() => page.viewport(width, height));
    const { el } = await mount({
      value: { ...addons, items: [addons.items[0]!, { ...addons.items[1]!, portion: "0.250" }] },
      products: [
        frame === 310
          ? product({ unit: { ...products[0]!.unit!, staffAbbreviation: "bottle" } })
          : products[0]!,
        product({ ...products[1]!, unitId: KG.id, unit: KG }),
      ],
    });
    const wrap = el.shadowRoot!.querySelector<HTMLElement>(".table-wrap")!;
    expect(wrap.scrollWidth).toBe(wrap.clientWidth);
    expect(wrap.querySelector("thead")!.checkVisibility()).toBe(false);
    const [whole, measured] = wrap.querySelectorAll("tbody tr");
    expect(whole!.querySelector('wt-price-input[name$="-portion"]')).toBeNull();
    await expect
      .element(page.getByRole("textbox", { name: t("extras.portion"), exact: true }))
      .toBeVisible();
    const box = (row: Element, tag: string) => row.querySelector(tag)!.getBoundingClientRect();
    const price = box(whole!, "wt-price-input");
    const wholeQuantity = box(whole!, "wt-number-stepper");
    if (frame === 310) expect(price.height).toBe(wholeQuantity.height);
    expect(box(whole!, "wt-switch").bottom).toBeLessThanOrEqual(price.top);
    expect(wholeQuantity.top).toBe(price.top);
    expect(wholeQuantity.right).toBeLessThan(price.left);
    const measuredPrice = box(measured!, 'wt-price-input[name$="-price"]');
    expect(measuredPrice.left).toBeCloseTo(price.left, 0);
    expect(measuredPrice.right).toBeCloseTo(price.right, 0);
    const quantity = box(measured!, "wt-number-stepper");
    const portion = box(measured!, 'wt-price-input[name$="-portion"]');
    expect(quantity.top).toBe(measuredPrice.top);
    if (frame === 390) {
      expect(portion.top).toBe(measuredPrice.top);
      expect(quantity.right).toBeLessThanOrEqual(portion.left);
      expect(portion.right).toBeLessThanOrEqual(measuredPrice.left);
      const quantityLabel = measured!.querySelector("td:nth-child(3) .card-label")!;
      expect(firstLine(quantityLabel).right).toBeLessThanOrEqual(portion.left);
    } else {
      expect(portion.top).toBeGreaterThanOrEqual(measuredPrice.bottom);
    }
    whole!.querySelector<HTMLElement>(".handle")!.focus();
    for (const control of ["wt-switch", "wt-button", "wt-number-stepper"]) {
      await userEvent.keyboard("{Tab}");
      expect(el.shadowRoot!.activeElement).toBe(whole!.querySelector(control));
    }
  },
);

it.each([
  ["grams", "g", { hardwareUnit: "kg" as const }, "0.050", "50"],
  ["millilitres", "ml", { hardwareUnit: "l" as const }, "1.000", "1000"],
  ["a venue's own unit", "srv", { abbreviation: { en: "srv" }, precision: 0 }, "1000", "1000"],
])("shows %s whole inside the Portion field, beside the amount", async (...row) => {
  const [, unit, unitFields, portion, shown] = row;
  const width = innerWidth;
  const height = innerHeight;
  onTestFinished(() => page.viewport(width, height));
  for (const frame of [1280, 390, 310]) {
    await page.viewport(frame, 844);
    const { el, host } = await mount({
      value: { ...addons, items: [{ ...addons.items[0]!, portion }] },
      products: [product({ unitId: KG.id, unit: { ...KG, ...unitFields } })],
    });
    const root = field(el, "item-0-portion").shadowRoot!;
    const input = root.querySelector("input")!;
    const suffix = root.querySelector('[part="unit"]');
    expect(suffix?.textContent, `${frame}`).toBe(unit);
    expect(input.value).toBe(shown);
    const text = document.createRange();
    text.selectNodeContents(suffix!);
    const drawn = text.getBoundingClientRect();
    const outer = root.querySelector('[part~="field"]')!.getBoundingClientRect();
    expect(drawn.width).toBeGreaterThan(5);
    expect(suffix!.checkVisibility({ visibilityProperty: true })).toBe(true);
    expect(suffix!.scrollWidth).toBeLessThanOrEqual(suffix!.clientWidth);
    expect(input.scrollWidth, `${frame}`).toBeLessThanOrEqual(input.clientWidth);
    expect(drawn.left).toBeGreaterThanOrEqual(input.getBoundingClientRect().right);
    expect(drawn.right).toBeLessThanOrEqual(outer.right);
    expect(drawn.bottom).toBeLessThanOrEqual(outer.bottom);

    const box = page.getByRole("textbox", { name: t("extras.portion"), exact: true });
    await expect.element(box).toHaveAccessibleDescription(unit);
    await type(el, "item-0-portion", "");
    await click(el, "save");
    if (frame === 390) {
      const label = el.shadowRoot!.querySelector('[data-test="item-0-portion-cell"] .card-label')!;
      const star = label.querySelector("[data-required]")!;
      expect(star).not.toBeNull();
      expect(getComputedStyle(label).color).toBe(getComputedStyle(star).color);
    }
    await expect.element(box).toHaveAccessibleDescription(unit);
    host.remove();
  }
});

it("refuses a list with no staff name, beside the name field", async () => {
  const { el, host } = await mount();
  const submitted = record(host);

  await addItem(el, "Bacon");
  await click(el, "save");

  expect(submitted).toEqual([]);
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "name").error).toBe(EMPTY_REQUIRED);
  expect(await bottomOf(el)).toBe("");
  expect(el.shadowRoot!.querySelector("wt-form-error-summary")).toBeNull();
});

it("refuses a maximum below the minimum on the MAXIMUM field, as the contract names it", async () => {
  const { el, host } = await mount({ value: addons });
  const submitted = record(host);

  await type(el, "min-picks", "3");
  await click(el, "save");

  expect(submitted).toEqual([]);
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "max-picks").error).toBe(
    t("extras.max_picks_too_low"),
  );
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "min-picks").error).toBe("");
  expect(await bottomOf(el)).toBe("");
});

it("refuses a pick bound that is not a whole number within the allowed limit", async () => {
  const { el, host } = await mount({ value: addons });
  const submitted = record(host);

  // Above `MAX_MODIFIER_INTEGER` (packages/menu/src/modifier-limits.ts).
  await type(el, "min-picks", "2147483648");
  await click(el, "save");

  expect(submitted).toEqual([]);
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "min-picks").error).toBe(
    t("extras.picks_invalid"),
  );
  expect(await bottomOf(el)).toBe("");

  await type(el, "min-picks", "1");
  await type(el, "max-picks", "one");
  await click(el, "save");
  expect(submitted).toEqual([]);
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "max-picks").error).toBe(
    t("extras.picks_invalid"),
  );
});

it("refuses an active list with no products, and saves the same list once it is disabled", async () => {
  setLocale("es-ES");
  const { el, host } = await mount();
  const submitted = record(host);

  await type(el, "name", "Add-ons");
  await click(el, "save");

  expect(submitted).toEqual([]);
  expect(field<HTMLElementTagNameMap["wt-combobox"]>(el, "add-product").error).toBe(EMPTY_REQUIRED);
  expect(el.shadowRoot!.querySelector('[data-test="items-error"]')).toBeNull();
  expect(field<HTMLElementTagNameMap["wt-combobox"]>(el, "add-product").required).toBe(true);
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);

  await toggle(el, "active", false);
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.items).toEqual([]);
});

it("refuses the same product offered twice, beside the second row", async () => {
  const { el, host } = await mount({ value: baconTwice });
  const submitted = record(host);

  await type(el, "kitchen-name", "XTR");
  await click(el, "save");

  expect(submitted).toEqual([]);
  expect(text(el, "item-1-product-error")).toBe(t("extras.duplicate_product"));
  expect(el.shadowRoot!.querySelector('[data-test="item-0-product-error"]')).toBeNull();
  expect(await bottomOf(el)).toBe("");

  await click(el, "remove-item-1");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.items.map((item) => item.productId)).toEqual([BACON]);
});

it("refuses a maximum quantity that is not a whole number of at least 1", async () => {
  const { el, host } = await mount({ value: addons });
  const submitted = record(host);

  await type(el, "item-1-max-quantity", "0");
  await click(el, "save");

  expect(submitted).toEqual([]);
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "item-1-max-quantity").error).toBe(
    t("extras.quantity_invalid"),
  );
  expect(await bottomOf(el)).toBe("");
});

it("shows the extras price error when an invalid edit loses focus", async () => {
  const { el } = await mount({ value: addons });
  const price = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-price");
  const input = price.shadowRoot!.querySelector("input")!;
  input.focus();
  input.value = "1.505";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  expect(price.error).toBe("");
  input.blur();
  await el.updateComplete;
  expect(price.error).toBe(t("extras.price_invalid"));
  await price.updateComplete;
  expect(input.getAttribute("aria-invalid")).toBe("true");
});

it("refuses a price the product-price rule does not accept", async () => {
  const { el, host } = await mount({ value: addons });
  const submitted = record(host);

  // `isProductPrice` (packages/menu/src/price-limits.ts) allows no leading zero and at most
  // two decimals, so both of these are refused where `1.50` and `0.80` are not.
  await type(el, "item-0-price", "007");
  await click(el, "save");
  expect(submitted).toEqual([]);
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "item-0-price").error).toBe(
    t("extras.price_invalid"),
  );
  expect(await bottomOf(el)).toBe("");

  await type(el, "item-0-price", "1.505");
  await click(el, "save");
  expect(submitted).toEqual([]);

  await type(el, "item-0-price", "1.50");
  await click(el, "save");
  expect(submitted[0]!.items[0]!.price).toBe("1.50");
});

it("puts a rejected field's message beside the input the server named, with Save working once anything changes", async () => {
  const { el } = await mount({
    value: addons,
    fieldErrors: {
      kitchenName: "Too long for the kitchen.",
      "items.1.maxQuantity": "Too many of those.",
      "items.0.productId": "That product was deleted.",
    },
  });

  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "kitchen-name").error).toBe(
    "Too long for the kitchen.",
  );
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "item-1-max-quantity").error).toBe(
    "Too many of those.",
  );
  expect(text(el, "item-0-product-error")).toBe("That product was deleted.");
  expect(await bottomOf(el)).toBe("");
  expectSaveQuiet(el);

  await type(el, "name", "Extras");
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "kitchen-name").error).toBe(
    "Too long for the kitchen.",
  );
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "item-1-max-quantity").error).toBe(
    "Too many of those.",
  );
  expect(text(el, "item-0-product-error")).toBe("That product was deleted.");
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).disabled).toBe(false);
});

it("keeps a rejected item's message on that item after it is moved", async () => {
  const { el } = await mount({
    value: addons,
    fieldErrors: { "items.1.maxQuantity": "Too many of those." },
  });
  // A refusal takes focus when it arrives; let it land before the handle is focused.
  await new Promise((resolve) => setTimeout(resolve));

  const handle = el.shadowRoot!.querySelector<HTMLElement>(`[data-test="drag-${EGG_ITEM}"]`)!;
  handle.focus();
  await userEvent.keyboard("{ArrowUp}");
  await el.updateComplete;

  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "item-0-max-quantity").error).toBe(
    "Too many of those.",
  );
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "item-1-max-quantity").error).toBe("");
});

it("submits the items in the order the operator moved them into", async () => {
  const { el, host } = await mount({ value: addons });
  const submitted = record(host);

  const handle = el.shadowRoot!.querySelector<HTMLElement>(`[data-test="drag-${BACON_ITEM}"]`)!;
  handle.focus();
  await userEvent.keyboard("{ArrowDown}");
  await el.updateComplete;
  await click(el, "save");

  expect(submitted[0]!.items.map((item) => item.id)).toEqual([EGG_ITEM, BACON_ITEM]);
  expect(submitted[0]!.items.map((item) => item.productId)).toEqual([EGG, BACON]);
});

it("names a product it was given no row for rather than rendering an empty cell", async () => {
  const { el } = await mount({ value: addons, products: [products[0]!] });

  expect(text(el, "item-0-product")).toBe("Bacon");
  expect(text(el, "item-1-product")).toBe(t("extras.unknown_product"));
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "item-1-price").inherited).toBeUndefined();
});

it("offers every product it was given to an empty list, and adds nothing until one is chosen", async () => {
  const { el } = await mount();

  expect(picker(el).options).toEqual([
    { value: BACON, label: "Bacon" },
    { value: EGG, label: "Fried egg" },
  ]);

  const combobox = await openPicker(el);
  await userEvent.keyboard("{Escape}");
  await combobox.updateComplete;
  expect(el.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(0);

  await addItem(el, "Bacon");
  expect(el.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(picker(el).value).toBe("");
});

it.each([
  ["en", "Add a product", "Bacon added."],
  ["es", "Añadir un producto", "Se ha añadido Bacon."],
] as const)(
  "adds a chosen product at once and announces it in %s",
  async (locale, prompt, announcement) => {
    setLocale(locale);
    try {
      const { el } = await mount();
      const combobox = await openPicker(el);
      expect(combobox.placeholder).toBe(prompt);
      expect(el.shadowRoot!.querySelector('[data-test="add-item"]')).toBeNull();

      const bacon = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (row) => row.textContent!.trim() === "Bacon",
      )!;
      bacon.click();
      await el.updateComplete;
      await combobox.updateComplete;

      expect(text(el, "item-0-product")).toBe("Bacon");
      expect(combobox.value).toBe("");
      expect(combobox.shadowRoot!.activeElement).toBe(
        combobox.shadowRoot!.querySelector("button.trigger"),
      );
      expect(text(el, "added-status")).toBe(announcement);
    } finally {
      setLocale("en");
      cleanupWidgets();
    }
  },
);

it("announces a product whose name holds a replacement pattern as written", async () => {
  const { el } = await mount({ products: [product({ name: "Bread $&" })] });
  await addItem(el, "Bread $&");
  expect(text(el, "added-status")).toBe(t("extras.product_added").split("{name}").join("Bread $&"));
  const max = field<HTMLElementTagNameMap["wt-number-stepper"]>(el, "item-0-max-quantity");
  expect(max.decreaseLabel("Max $&")).toBe(t("action.decrease").split("{label}").join("Max $&"));
  expect(max.increaseLabel("Max $&")).toBe(t("action.increase").split("{label}").join("Max $&"));
});

it("adds nothing when the picker closes without a choice", async () => {
  const { el } = await mount();
  const combobox = await openPicker(el);

  await userEvent.keyboard("{Escape}");
  await combobox.updateComplete;
  await el.updateComplete;

  expect(el.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(0);
  expect(combobox.value).toBe("");
});

it("announces a product again when it is removed and re-added", async () => {
  const { el } = await mount();
  await addItem(el, "Bacon");
  expect(text(el, "added-status")).toBe("Bacon added.");

  await click(el, "remove-item-0");
  expect(text(el, "added-status")).toBe("");
  await addItem(el, "Bacon");
  expect(text(el, "added-status")).toBe("Bacon added.");
  expect(el.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(1);
});

it("adds and announces nothing from a change received while busy", async () => {
  const { el } = await mount({ busy: true });
  picker(el).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: BACON }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(el.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(0);
  expect(text(el, "added-status")).toBe("");
});

it("leaves out of the picker every product a new list already holds", async () => {
  const { el } = await mount();

  await addItem(el, "Bacon");

  expect(picker(el).options).toEqual([{ value: EGG, label: "Fried egg" }]);
});

it("leaves out of the picker every product an edited list already holds", async () => {
  const { el } = await mount({ value: { ...addons, items: [addons.items[0]!] } });

  expect(picker(el).options).toEqual([{ value: EGG, label: "Fried egg" }]);
});

it("offers a removed row's product again", async () => {
  const { el } = await mount({ value: addons });

  await click(el, "remove-item-0");

  expect(picker(el).options).toEqual([{ value: BACON, label: "Bacon" }]);
  await addItem(el, "Bacon");
  expect(text(el, "item-1-product")).toBe("Bacon");
});

it("says every product is already on the list once none is left to add", async () => {
  const expected = {
    en: "Every product is already on the list.",
    es: "Todos los productos ya están en la lista.",
    "ca-ES-valencia": "Tots els productes ja estan en la llista.",
  };
  for (const locale of ["en", "es", "ca-ES-valencia"] as const) {
    setLocale(locale);
    try {
      const { el } = await mount({ value: addons });
      const combobox = await openPicker(el);

      expect(combobox.options, locale).toEqual([]);
      expect(combobox.shadowRoot!.querySelector(".empty")!.textContent!.trim(), locale).toBe(
        expected[locale],
      );

      await click(el, "remove-item-1");
      expect(picker(el).noResultsLabel, locale).toBe(t("extras.no_products_found"));
    } finally {
      setLocale("en");
      cleanupWidgets();
    }
  }
});

it("keeps the no-match sentence when it was given no products at all", async () => {
  const { el } = await mount({ products: [] });

  expect(picker(el).noResultsLabel).toBe(t("extras.no_products_found"));
});

it("says no product matches when a search finds none while products are left to add", async () => {
  const { el } = await mount({ value: { ...addons, items: [addons.items[0]!] } });
  const combobox = await openPicker(el);

  await userEvent.type(combobox.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "zzz");
  await combobox.updateComplete;

  expect(combobox.shadowRoot!.querySelector(".empty")!.textContent!.trim()).toBe(
    t("extras.no_products_found"),
  );
});

it("emits one wt-cancel, and neither event while it is saving", async () => {
  const { el, host } = await mount({ value: addons, busy: true });
  let cancels = 0;
  host.addEventListener("wt-cancel", () => cancels++);
  const submitted = record(host);

  await click(el, "cancel");
  await click(el, "save");
  expect(cancels).toBe(0);
  expect(submitted).toEqual([]);

  el.busy = false;
  await el.updateComplete;
  await click(el, "cancel");
  expect(cancels).toBe(1);
});

it("sends one wt-cancel when the dialog reports its close after the form has been closed", async () => {
  const { el, host } = await mount({ value: addons });
  let cancels = 0;
  host.addEventListener("wt-cancel", () => cancels++);

  await click(el, "cancel");
  el.open = false;
  await el.updateComplete;
  await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  await closeReportsDelivered();

  expect(cancels).toBe(1);
});

it("sends one wt-cancel when its dialog is dismissed with Escape while the form is open", async () => {
  const { el, host } = await mount({ value: addons });
  let cancels = 0;
  host.addEventListener("wt-cancel", () => cancels++);

  const closed = new Promise((resolve) =>
    el.shadowRoot!.querySelector("wt-modal")!.addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.keyboard("{Escape}");
  await closed;
  await vi.waitFor(() => expect(cancels).toBe(1));
  await closeReportsDelivered();

  expect(el.shadowRoot!.querySelector("wt-modal")!.open).toBe(false);
  expect(cancels).toBe(1);
});

it("paints field errors with shared feedback and keeps the row controls tappable", async () => {
  const { el, host } = await mount();
  host.style.setProperty("--wt-color-danger", "rgb(13, 14, 15)");
  host.style.setProperty("--wt-tap-min", "44px");

  el.fieldErrors = { items: "Something is wrong." };
  await el.updateComplete;

  const error = el.shadowRoot!.querySelector<HTMLElement>('[data-test="items-error"]')!;
  expect(getComputedStyle(error).color).toBe("rgb(13, 14, 15)");
  expect(getComputedStyle(error).contain).toBe("inline-size");

  el.value = baconTwice;
  await el.updateComplete;
  await type(el, "kitchen-name", "XTR");
  await click(el, "save");
  const duplicate = el.shadowRoot!.querySelector<HTMLElement>(
    '[data-test="item-1-product-error"]',
  )!;
  expect(getComputedStyle(duplicate).color).toBe("rgb(13, 14, 15)");
  expect(getComputedStyle(duplicate).contain).toBe("inline-size");

  const handle = el.shadowRoot!.querySelector<HTMLElement>(
    `[data-test="drag-${
      el.shadowRoot!.querySelector("tbody tr")!.getAttribute("data-item") ?? ""
    }"]`,
  )!;
  const { width, height } = handle.getBoundingClientRect();
  expect({ width: width >= 44, height: height >= 44 }).toEqual({ width: true, height: true });
});

it("labels the phone price per portion in Catalan", async () => {
  const locale = currentLocale();
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => setLocale(locale));
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(390, 844);
  setLocale("ca-ES");
  const { el } = await mount({ value: addons });
  const label = field(el, "item-0-price").previousElementSibling!;
  await expect.element(page.elementLocator(label)).toBeVisible();
  expect(label.textContent).toBe("Preu per ració");
});

// A lone `wt-input` in a `<td>` has no width of its own, so an automatic table layout gives the
// column whatever its HEADER needs and nothing more. Measured, not asserted on text — `.value` reads
// "12.50" either way.
it("shows a whole price, not a truncated one, at phone width", async () => {
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(390, 844);
  try {
    const { el } = await mount({
      value: {
        ...addons,
        items: [
          { id: BACON_ITEM, productId: BACON, maxQuantity: 2, preselected: true, price: "12.50" },
        ],
      },
    });
    const priceInput = field<HTMLElement>(el, "item-0-price").shadowRoot!.querySelector("input")!;
    expect({
      value: priceInput.value,
      overflowing: priceInput.scrollWidth > priceInput.clientWidth,
    }).toEqual({ value: "12.50", overflowing: false });
  } finally {
    await page.viewport(width, height);
  }
});

it("puts each list-level refusal beside the input it names, and a switch's in the bottom message", async () => {
  const { el } = await mount({
    value: addons,
    fieldErrors: {
      customerName: "Needs a customer-facing name.",
      minPicks: "Too many required.",
      maxPicks: "Too many allowed.",
      active: "Cannot be switched off.",
    },
  });

  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "customer-name-en").error).toBe(
    "Needs a customer-facing name.",
  );
  expect(disclosure(el).querySelector("dd .error")).toBeNull();
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "min-picks").error).toBe(
    "Too many required.",
  );
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "max-picks").error).toBe("Too many allowed.");
  expect(await bottomOf(el)).toBe("Cannot be switched off.");
});

it("puts an item's price refusal beside that item's price, and its preselection's in the bottom message", async () => {
  const { el } = await mount({
    value: addons,
    fieldErrors: { "items.1.price": "Too cheap.", "items.0.preselected": "Not allowed here." },
  });

  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "item-1-price").error).toBe("Too cheap.");
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "item-0-price").error).toBe("");
  expect(el.shadowRoot!.querySelector('[data-test="items-error"]')).toBeNull();
  expect(await bottomOf(el)).toBe("Not allowed here.");
});

it.each([
  ["an item as a whole", "items.0"],
  ["an item field with no cell", "items.0.id"],
  ["an item the form does not hold", "items.7.price"],
  ["a list field with no input", "items"],
])(
  "shows a refusal naming %s under the items table, with Save working once anything changes",
  async (_what, path) => {
    const { el } = await mount({ value: addons, fieldErrors: { [path]: "Something is wrong." } });

    expect(text(el, "items-error")).toBe("Something is wrong.");
    expect(await bottomOf(el)).toBe("");
    expectSaveQuiet(el);

    await type(el, "kitchen-name", "XTR");
    expect(text(el, "items-error")).toBe("Something is wrong.");
    expect(await bottomOf(el)).toBe("");
    expect(saveOf(el).disabled).toBe(false);
  },
);

it("moves a rejected item's message under the items table once that item is removed", async () => {
  const { el } = await mount({ value: addons, fieldErrors: { "items.1.price": "Too cheap." } });
  expect(el.shadowRoot!.querySelector('[data-test="items-error"]')).toBeNull();

  await click(el, "remove-item-1");

  expect(text(el, "items-error")).toBe("Too cheap.");
  // Removing the item was the change to the field the refusal named, so nothing is left to fix.
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("submits a blank minimum as 0, the contract's own default", async () => {
  const { el, host } = await mount({ value: { ...addons, minPicks: 1 } });
  const submitted = record(host);

  await type(el, "min-picks", "  ");
  await click(el, "save");

  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.minPicks).toBe(0);
});

it("holds the dialog open against Escape only while it is saving", async () => {
  const { el } = await mount({ value: addons });
  const modal = el.shadowRoot!.querySelector("wt-modal")!;
  const press = (key: string) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    modal.dispatchEvent(event);
    return event.defaultPrevented;
  };

  expect(press("Escape")).toBe(false);
  el.busy = true;
  await el.updateComplete;
  expect(press("Escape")).toBe(true);
  expect(press("Enter")).toBe(false);
});

it("ignores a drag whose row was removed mid-gesture, leaving the save's messages in place", async () => {
  const third = { id: "44444444-4444-4444-8444-444444444444", name: "Cheese", unitPrice: "1.00" };
  const { el, host } = await mount({
    value: {
      ...addons,
      items: [
        ...addons.items,
        { id: third.id, productId: third.id, maxQuantity: 1, preselected: false, price: null },
      ],
    },
    products: [...products, product(third)],
  });
  const submitted = record(host);
  const handle = el.shadowRoot!.querySelector<HTMLElement>(`[data-test="drag-${BACON_ITEM}"]`)!;
  handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));

  await click(el, "remove-item-0");
  await type(el, "name", "");
  await click(el, "save");
  expect(errorOf(el, "name")).toBe(EMPTY_REQUIRED);
  expect(await bottomOf(el)).toBe("");

  const firstRow = el.shadowRoot!.querySelector("tbody tr")!.getBoundingClientRect();
  document.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      pointerId: 1,
      clientY: firstRow.top + firstRow.height / 2,
    }),
  );
  document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
  await el.updateComplete;

  expect(errorOf(el, "name")).toBe(EMPTY_REQUIRED);
  expect(await bottomOf(el)).toBe("");
  await type(el, "name", "Add-ons");
  await click(el, "save");
  expect(submitted[0]!.items.map((item) => item.id)).toEqual([EGG_ITEM, third.id]);
});

function disclosure(el: ExtraListForm): HTMLElementTagNameMap["wt-disclosure"] {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
    '[data-test="names-section"]',
  )!;
}

it("folds the customer-facing names into a closed section that lists them", async () => {
  const { el } = await mount({
    value: { ...addons, customerName: { es: "Add a topping" }, kitchenName: "ADD" },
  });
  const section = disclosure(el);

  expect(section.tagName).toBe("WT-DISCLOSURE");
  expect(section.open).toBe(false);
  expect(section.heading).toBe(t("extras.customer_names"));
  expect(field(el, "customer-name-en").closest("wt-disclosure")).toBe(section);
  expect(field(el, "customer-name-es")).toBeNull();
  expect(section.querySelector("dd")?.textContent?.trim()).toBe("Add a topping");
  expect(field(el, "name").closest("wt-disclosure")).toBeNull();
  expect(section.summaryFields).toEqual([{ label: "Spanish", value: "Add a topping" }]);

  await type(el, "customer-name-en", "Make it yours");
  expect(section.summaryFields).toEqual([
    { label: "English", value: "Make it yours" },
    { label: "Spanish", value: "Add a topping" },
  ]);
});

it.each([
  ["customerName", true],
  ["kitchenName", false],
  ["name", false],
])("opens the names section when the server refuses %s: %s", async (path, opened) => {
  const { el } = await mount({ value: addons, fieldErrors: { [path]: "Refused." } });
  await disclosure(el).updateComplete;
  expect({ hasError: disclosure(el).hasError, open: disclosure(el).open }).toEqual({
    hasError: opened,
    open: opened,
  });
});

it("draws the kitchen name as its own field directly under Name, shown while the names section is closed", async () => {
  const { el } = await mount({ value: addons });
  const kitchen = field<HTMLElementTagNameMap["wt-input"]>(el, "kitchen-name");

  expect(disclosure(el).open).toBe(false);
  expect(kitchen.closest("wt-disclosure")).toBeNull();
  expect(field(el, "name").nextElementSibling).toBe(kitchen);
  expect(kitchen.checkVisibility()).toBe(true);
  expect(kitchen.value).toBe("ADD");
});

it.each([
  ["en", "Customer-facing names"],
  ["es", "Nombres para el cliente"],
])("heads the folded section with the customer-facing names alone (%s)", async (locale, words) => {
  setLocale(locale);
  try {
    const { el } = await mount({ value: addons });
    expect(disclosure(el).heading).toBe(words);
  } finally {
    setLocale("en");
  }
});

it("hints each blank name with what it falls back to, following the fields it copies as they are typed", async () => {
  const { el } = await mount({ value: { ...addons, customerName: {}, kitchenName: null } });
  const hints = () => [
    field<HTMLElementTagNameMap["wt-input"]>(el, "kitchen-name").inherited?.value,
    ...customerHints(el),
  ];

  expect(hints()).toEqual(["Add-ons", "Add-ons", "Add-ons"]);
  await type(el, "customer-name-en", "Make it yours");
  expect(hints()).toEqual(["Add-ons", "Add-ons", "Make it yours"]);
  await type(el, "name", "Toppings");
  expect(hints()).toEqual(["Toppings", "Toppings", "Make it yours"]);
  await type(el, "customer-name-en", "");
  expect(hints()).toEqual(["Toppings", "Toppings", "Toppings"]);
});

it("never hints a customer-facing name with the kitchen name, which keeps its own text", async () => {
  const { el } = await mount({ value: { ...addons, customerName: {} } });
  const input = (name: string) => field<HTMLElementTagNameMap["wt-input"]>(el, name);
  const hints = () => customerHints(el);

  expect(input("kitchen-name").value).toBe("ADD");
  expect(hints()).toEqual(["Add-ons", "Add-ons"]);
  await type(el, "customer-name-en", "Make it yours");
  expect(hints()).toEqual(["Add-ons", "Make it yours"]);
  await type(el, "kitchen-name", "EXTRAS");
  expect(input("kitchen-name").value).toBe("EXTRAS");
  expect(hints()).toEqual(["Add-ons", "Make it yours"]);
});

it("lists the customer-facing names in the closed section's line, but not the kitchen name", async () => {
  const { el } = await mount({ value: addons });

  expect(disclosure(el).summaryFields).toEqual([
    { label: "English", value: "Make it yours" },
    { label: "Spanish", value: "Add a topping" },
  ]);
});

it("draws each language name in the line's own weight with a colon, before its name, on the closed line", async () => {
  const { el } = await mount({ value: addons });
  const section = disclosure(el);
  await section.updateComplete;
  const line = section.shadowRoot!.querySelector(".summary")!;
  expect(line.textContent!.replace(/\s+/g, " ").trim()).toBe(
    "English: Make it yours · Spanish: Add a topping",
  );
  const labels = [...line.querySelectorAll(".summary-label")];
  expect(labels.map((label) => label.textContent)).toEqual(["English:", "Spanish:"]);
  const weight = getComputedStyle(line).fontWeight;
  expect(labels.map((label) => getComputedStyle(label).fontWeight)).toEqual([weight, weight]);
});

function customerHints(el: ExtraListForm) {
  return [
    field<HTMLElementTagNameMap["wt-input"]>(el, "customer-name-" + el.languages.defaultLanguage)
      .inherited?.value ?? "",
    disclosure(el).querySelector("dd dashboard-inherited-mark")?.textContent?.trim() ?? "",
  ];
}

function namesShown(el: ExtraListForm) {
  const hints = customerHints(el);
  if (
    field<HTMLElementTagNameMap["wt-input"]>(el, "customer-name-" + el.languages.defaultLanguage)
      .value
  )
    hints[0] = "";
  return { line: disclosure(el).summaryFields, hints };
}

it("keeps inherited names in the fields and leaves the closed line empty", async () => {
  const { el, host } = await mount({ value: { ...addons, customerName: null } });
  const submitted = record(host);

  expect(namesShown(el)).toEqual({
    line: [],
    hints: ["Add-ons", "Add-ons"],
  });

  await type(el, "name", "Toppings");
  expect(namesShown(el)).toEqual({
    line: [],
    hints: ["Toppings", "Toppings"],
  });
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "customer-name-en").value).toBe("");
  expect(disclosure(el).querySelector("dd")?.textContent?.trim()).toBe("Toppings");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.customerName).toBeNull();
});

it("shows only a fixed name on the closed line while blank fields follow the default language, then the staff name", async () => {
  const { el, host } = await mount({ value: { ...addons, customerName: { en: "Make it yours" } } });
  const submitted = record(host);

  expect(namesShown(el)).toEqual({
    line: [{ label: "English", value: "Make it yours" }],
    hints: ["", "Make it yours"],
  });
  expectSaveQuiet(el);
  await type(el, "kitchen-name", "XTR");
  await click(el, "save");
  expect(submitted[0]!.customerName).toEqual({ en: "Make it yours" });

  await type(el, "customer-name-en", "");
  expect(namesShown(el)).toEqual({
    line: [],
    hints: ["Add-ons", "Add-ons"],
  });
});

it("keeps disabled regional names out of the main fields and preserves them when another field changes", async () => {
  const stored = { "en-GB": "Make it yours", "es-ES": "Add a topping" };
  const { el, host } = await mount({ value: { ...addons, customerName: stored } });
  const submitted = record(host);

  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "customer-name-en").value).toBe("");
  expect(disclosure(el).querySelector("dd")?.textContent?.trim()).toBe("Add-ons");
  expect(namesShown(el)).toEqual({
    line: [],
    hints: ["Add-ons", "Add-ons"],
  });
  expectSaveQuiet(el);
  await type(el, "kitchen-name", "XTR");
  await click(el, "save");
  expect(submitted[0]!.customerName).toEqual(stored);
});

it("ignores a regional-only name when the main and default names are blank", async () => {
  const { el } = await mount({ value: { ...addons, customerName: { "en-GB": "Make it yours" } } });

  expect(namesShown(el)).toEqual({
    line: [],
    hints: ["Add-ons", "Add-ons"],
  });
});

it("saves an edited main name while keeping its separately stored regional names", async () => {
  const { el, host } = await mount({
    value: { ...addons, customerName: { "en-GB": "Make it yours", "es-ES": "Add a topping" } },
  });
  const submitted = record(host);

  await type(el, "customer-name-en", "Your way");
  await click(el, "save");
  expect(submitted[0]!.customerName).toEqual({
    en: "Your way",
    "en-GB": "Make it yours",
    "es-ES": "Add a topping",
  });
});

it("never fills a blank default-language field from another language", async () => {
  const { el, host } = await mount({ value: { ...addons, customerName: { es: "Add a topping" } } });
  const submitted = record(host);

  expect(namesShown(el)).toEqual({
    line: [{ label: "Spanish", value: "Add a topping" }],
    hints: ["Add-ons", ""],
  });
  expectSaveQuiet(el);
  await type(el, "kitchen-name", "XTR");
  await click(el, "save");
  expect(submitted[0]!.customerName).toEqual({ es: "Add a topping" });
});

it("updates field fallbacks and shows only enabled languages on the closed line", async () => {
  const { el } = await mount({ value: { ...addons, customerName: { es: "Add a topping" } } });

  el.languages = { defaultLanguage: "es", languages: ["es", "en"] };
  await el.updateComplete;
  expect(namesShown(el)).toEqual({
    line: [{ label: "Spanish", value: "Add a topping" }],
    hints: ["", "Add a topping"],
  });

  el.languages = { defaultLanguage: "en", languages: ["en", "ca"] };
  await el.updateComplete;
  expect(namesShown(el)).toEqual({
    line: [],
    hints: ["Add-ons", "Add-ons"],
  });
});

it("leaves a language out of the closed line while nothing at all names the list", async () => {
  const { el } = await mount();

  expect(disclosure(el).summaryFields).toEqual([]);
  disclosure(el).open = true;
  await disclosure(el).updateComplete;
  await editSecondName(el, "Add a topping");
  expect(disclosure(el).summaryFields).toEqual([{ label: "Spanish", value: "Add a topping" }]);
  await type(el, "name", "Add-ons");
  expect(disclosure(el).summaryFields).toEqual([{ label: "Spanish", value: "Add a topping" }]);
});

it("shows a kitchen-name refusal under the kitchen field without marking the names section", async () => {
  const { el } = await mount({ value: addons, fieldErrors: { kitchenName: "Too long." } });
  await disclosure(el).updateComplete;

  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "kitchen-name").error).toBe("Too long.");
  expect({ hasError: disclosure(el).hasError, open: disclosure(el).open }).toEqual({
    hasError: false,
    open: false,
  });
});

it("focuses the kitchen field when a refusal naming it arrives, leaving the names section closed", async () => {
  const { el } = await mount({ value: addons });
  el.fieldErrors = { kitchenName: "Too long." };
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve));

  const kitchen = field<HTMLElement>(el, "kitchen-name");
  expect(disclosure(el).open).toBe(false);
  expect(kitchen.shadowRoot!.activeElement).toBe(kitchen.shadowRoot!.querySelector("input"));
});

it("shows New product first with a plus icon and no divider", async () => {
  const { el } = await mount({ canCreateProduct: true });
  await openPicker(el);
  const product = page.getByRole("option", { name: "Fried egg" });
  const create = page.getByRole("option", { name: "New product…" });
  await expect.element(create).toBeVisible();
  expect(getComputedStyle(product.element()).borderBlockStartWidth).toBe("0px");
  expect(create.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
    product.element().getBoundingClientRect().top,
  );
  expect(getComputedStyle(create.element()).borderBlockEndWidth).toBe("0px");
  expect(create.element().querySelector('wt-icon[name="plus"]')).not.toBeNull();
  await userEvent.type(
    el
      .shadowRoot!.querySelector('[name="add-product"]')!
      .shadowRoot!.querySelector<HTMLInputElement>(".search")!,
    "Cheese",
  );
  expect(page.getByRole("option", { name: /Cheese/ }).query()).not.toBeNull();
});

it("puts the minimum and maximum choices side by side as clearable steppers from 1, showing None and No limit while empty", async () => {
  const { el } = await mount({ value: addons });
  const row = el.shadowRoot!.querySelector('[data-test="picks-row"]')!;
  const min = field<HTMLElementTagNameMap["wt-number-stepper"]>(el, "min-picks");
  const max = field<HTMLElementTagNameMap["wt-number-stepper"]>(el, "max-picks");

  expect([min.tagName, max.tagName]).toEqual(["WT-NUMBER-STEPPER", "WT-NUMBER-STEPPER"]);
  expect([min.parentElement, max.parentElement]).toEqual([row, row]);
  expect([min.label, max.label]).toEqual([t("extras.min_picks"), t("extras.max_picks")]);
  expect([min.placeholder, max.placeholder]).toEqual([
    t("extras.picks_none"),
    t("extras.picks_no_limit"),
  ]);
  expect([min.hint, max.hint]).toEqual(["", ""]);
  const maxInput = max.shadowRoot!.querySelector("input")!;
  expect(maxInput.value).toBe("2");
  expect(maxInput.hasAttribute("aria-describedby")).toBe(false);
  expect([min.min, max.min]).toEqual([1, 1]);
  expect([min.clearable, max.clearable]).toEqual([true, true]);
  expect(min.increaseLabel(min.label)).toBe(
    t("action.increase").replace("{label}", t("extras.min_picks")),
  );
  expect(max.decreaseLabel(max.label)).toBe(
    t("action.decrease").replace("{label}", t("extras.max_picks")),
  );
});

it("saves the minimum one higher after its + button is pressed", async () => {
  const { el, host } = await mount({ value: addons });
  const submitted = record(host);

  field(el, "min-picks").shadowRoot!.querySelector<HTMLButtonElement>('[data-step="1"]')!.click();
  await el.updateComplete;
  await click(el, "save");

  expect(submitted[0]!.minPicks).toBe(1);
});

it("sets the choices under a Number of choices heading, in English and Spanish, with no line under it", async () => {
  for (const [locale, heading] of [
    ["en", "Number of choices"],
    ["es", "Número de selecciones"],
  ] as const) {
    setLocale(locale);
    try {
      const { el } = await mount({ value: addons });
      const group = el.shadowRoot!.querySelector<HTMLFieldSetElement>(
        'fieldset[data-test="picks"]',
      )!;
      const legend = group.querySelector("legend")!;
      expect(legend.textContent!.trim(), locale).toBe(heading);
      expect(group.contains(el.shadowRoot!.querySelector('[data-test="picks-row"]'))).toBe(true);
      expect(group.querySelector("p")).toBeNull();
      expect(group.hasAttribute("aria-describedby")).toBe(false);
    } finally {
      setLocale("en");
      cleanupWidgets();
    }
  }
});

it("paints the choices heading from tokens", async () => {
  const { el, host } = await mount({ value: addons });
  host.style.setProperty("--wt-color-text-muted", "rgb(41, 42, 43)");
  host.style.setProperty("--wt-font-size-sm", "11px");
  host.style.setProperty("--wt-space-3", "13px");
  const group = el.shadowRoot!.querySelector('fieldset[data-test="picks"]')!;
  const legend = group.querySelector("legend")!;
  expect(getComputedStyle(legend).color).toBe("rgb(41, 42, 43)");
  expect(getComputedStyle(legend).fontSize).toBe("11px");
  expect(getComputedStyle(legend).marginBlockEnd).toBe("13px");
  expect(getComputedStyle(group).borderTopStyle).toBe("none");
});

it("leaves the product editor's group-heading gap between the choices heading and the boxes", async () => {
  const { el } = await mount({ value: addons });
  const group = el.shadowRoot!.querySelector('fieldset[data-test="picks"]')!;
  const legend = group.querySelector("legend")!;
  const row = el.shadowRoot!.querySelector('[data-test="picks-row"]')!;
  const space = parseFloat(getComputedStyle(group).getPropertyValue("--wt-space-3"));
  expect(space).toBeGreaterThan(0);
  const gap = row.getBoundingClientRect().top - legend.getBoundingClientRect().bottom;
  expect(gap).toBeCloseTo(space, 0);
});

it.each([
  [1280, "en", "None", "No limit"],
  [1280, "es", "Ninguna", "Sin límite"],
  [390, "en", "None", "No limit"],
  [390, "es", "Ninguna", "Sin límite"],
] as const)(
  "shows both choices placeholders in full at %ipx in %s",
  async (frame, locale, minimum, maximum) => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(frame, 844);
    setLocale(locale);
    try {
      const { el } = await mount({ value: { ...addons, minPicks: 0, maxPicks: null } });
      for (const [name, placeholder] of [
        ["min-picks", minimum],
        ["max-picks", maximum],
      ] as const) {
        const input = field(el, name).shadowRoot!.querySelector("input")!;
        expect([input.value, input.placeholder], name).toEqual(["", placeholder]);
        expect(input.matches(":placeholder-shown"), name).toBe(true);
        expect(input.hasAttribute("aria-describedby"), name).toBe(false);
        expect(field(el, name).shadowRoot!.querySelector("[data-hint]"), name).toBeNull();
        const style = getComputedStyle(input);
        const probe = document.createElement("span");
        probe.style.font = style.font;
        probe.style.position = "absolute";
        probe.style.whiteSpace = "pre";
        probe.textContent = input.placeholder;
        document.body.append(probe);
        const needed = probe.getBoundingClientRect().width;
        probe.remove();
        const room =
          input.getBoundingClientRect().width -
          parseFloat(style.borderLeftWidth) -
          parseFloat(style.borderRightWidth) -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight);
        expect(needed, `${name} at ${frame}px in ${locale}`).toBeLessThanOrEqual(room);
      }
    } finally {
      setLocale("en");
      await page.viewport(width, height);
    }
  },
);

it("shows a saved minimum of 0 as the empty box, and saves it back as 0 when another field changes", async () => {
  const { el, host } = await mount({ value: { ...addons, minPicks: 0 } });
  const submitted = record(host);
  const min = field<HTMLElementTagNameMap["wt-number-stepper"]>(el, "min-picks");
  expect(min.value).toBe("");
  expectSaveQuiet(el);
  await type(el, "kitchen-name", "XTR");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.minPicks).toBe(0);
});

it("starts a new list with an empty minimum", async () => {
  const { el } = await mount();
  expect(field<HTMLElementTagNameMap["wt-number-stepper"]>(el, "min-picks").value).toBe("");
});

it("clears a minimum of 1 with its − button, and saves the list with a minimum of 0", async () => {
  const { el, host } = await mount({ value: { ...addons, minPicks: 1, maxPicks: 2 } });
  const submitted = record(host);
  const min = field<HTMLElementTagNameMap["wt-number-stepper"]>(el, "min-picks");

  min.shadowRoot!.querySelector<HTMLButtonElement>('[data-step="-1"]')!.click();
  await el.updateComplete;
  await min.updateComplete;
  expect(min.value).toBe("");
  await click(el, "save");

  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.minPicks).toBe(0);
});

it("saves an empty minimum with a maximum of 1", async () => {
  const { el, host } = await mount({ value: { ...addons, minPicks: 0, maxPicks: 1 } });
  const submitted = record(host);
  expectSaveQuiet(el);
  await type(el, "kitchen-name", "XTR");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect([submitted[0]!.minPicks, submitted[0]!.maxPicks]).toEqual([0, 1]);
});

it("keeps a typed minimum of 0 as typed, and saves it as 0", async () => {
  const { el, host } = await mount({ value: { ...addons, minPicks: 1 } });
  const submitted = record(host);
  await type(el, "min-picks", "0");
  expect(field<HTMLElementTagNameMap["wt-number-stepper"]>(el, "min-picks").value).toBe("0");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.minPicks).toBe(0);
});

it("refuses a typed maximum of 0 beside the field", async () => {
  const { el, host } = await mount({ value: addons });
  const submitted = record(host);

  await type(el, "max-picks", "0");
  await click(el, "save");

  expect(submitted).toEqual([]);
  expect(errorOf(el, "max-picks")).toBe(t("extras.max_picks_zero"));
  expect(await bottomOf(el)).toBe("");
  expect(t("extras.max_picks_zero")).toBe("Enter 1 or more, or leave it empty for no limit.");
});

it("clears a maximum of 1 with its − button, and saves the list with no limit", async () => {
  const { el, host } = await mount({ value: { ...addons, maxPicks: 1 } });
  const submitted = record(host);
  const max = field<HTMLElementTagNameMap["wt-number-stepper"]>(el, "max-picks");

  max.shadowRoot!.querySelector<HTMLButtonElement>('[data-step="-1"]')!.click();
  await el.updateComplete;
  await max.updateComplete;
  expect(max.value).toBe("");
  expect(max.shadowRoot!.querySelector("input")!.value).toBe("");
  await click(el, "save");

  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.maxPicks).toBeNull();
});

it("gives the maximum the standard stepper width, not a wider one of its own", async () => {
  const { el } = await mount({ value: addons });
  const root = getComputedStyle(el).getPropertyValue("--wt-stepper-field-width").trim();
  for (const name of ["min-picks", "max-picks"]) {
    expect(
      getComputedStyle(field(el, name)).getPropertyValue("--wt-stepper-field-width").trim(),
      name,
    ).toBe(root);
  }
  expect(root).toBe("5.5rem");
});

it("sets Maximum choices just after Minimum choices on a wide screen, not at the far side of the form", async () => {
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(1280, 844);
  try {
    const { el, host } = await mount({ value: addons });
    host.style.setProperty("--wt-space-3", "12px");
    const boxOf = (name: string) =>
      field(el, name).shadowRoot!.querySelector(".field")!.getBoundingClientRect();
    const min = boxOf("min-picks");
    const max = boxOf("max-picks");
    expect(max.top).toBe(min.top);
    expect(max.left - min.right).toBe(12);
  } finally {
    await page.viewport(width, height);
  }
});

it.each([
  [390, "es"],
  [640, "es"],
  [640, "en"],
  [1280, "es"],
] as const)(
  "keeps both choices' refusals inside the choices row at %ipx in %s",
  async (frame, locale) => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(frame, 844);
    setLocale(locale);
    try {
      const { el } = await mount({ value: addons });
      await type(el, "min-picks", "-1");
      await type(el, "max-picks", "-1");
      await click(el, "save");
      const row = el.shadowRoot!.querySelector('[data-test="picks-row"]')!.getBoundingClientRect();
      for (const name of ["min-picks", "max-picks"]) {
        const stepper = field<HTMLElementTagNameMap["wt-number-stepper"]>(el, name);
        await stepper.updateComplete;
        const message = stepper.shadowRoot!.querySelector<HTMLElement>("[data-error]")!;
        expect(message.textContent, name).toBe(t("extras.picks_invalid"));
        const at = `${name} at ${frame}px in ${locale}`;
        expect(stepper.getBoundingClientRect().right, at).toBeLessThanOrEqual(row.right + 0.5);
        expect(message.getBoundingClientRect().right, at).toBeLessThanOrEqual(row.right + 0.5);
        expect(message.scrollWidth, at).toBeLessThanOrEqual(message.clientWidth);
      }
    } finally {
      setLocale("en");
      await page.viewport(width, height);
    }
  },
);

it("keeps the choices steppers together wherever both fit", async () => {
  const width = window.innerWidth,
    height = window.innerHeight;
  try {
    for (const [w, sideBySide] of [
      [1280, true],
      [390, true],
      [240, false],
    ] as const) {
      await page.viewport(w, 844);
      expect(window.innerWidth).toBe(w);
      const { el } = await mount({ value: addons });
      const min = field(el, "min-picks").getBoundingClientRect();
      const max = field(el, "max-picks").getBoundingClientRect();
      expect(sideBySide ? max.top === min.top : max.top >= min.bottom, `at ${w}px`).toBe(true);
      cleanupWidgets();
    }
  } finally {
    await page.viewport(width, height);
  }
});

it.each([
  [1280, "en"],
  [1280, "es"],
  [390, "en"],
  [390, "es"],
] as const)("keeps extras controls beside the product at %ipx in %s", async (frame, locale) => {
  const width = window.innerWidth;
  const height = window.innerHeight;
  await page.viewport(frame, 844);
  setLocale(locale);
  try {
    const { el } = await mount({
      value: { ...addons, items: addons.items.map((item) => ({ ...item, price: "9999.99" })) },
      products,
    });
    const cells = el
      .shadowRoot!.querySelector(`tr[data-item="${BACON_ITEM}"]`)!
      .querySelectorAll("td");
    const handle = cells[0]!.querySelector<HTMLElement>("[data-test^=drag-]")!;
    const preselected = cells[3]!.querySelector("wt-switch")!;
    const remove = cells[6]!.querySelector("wt-button")!;
    expect(cells[0]!.getBoundingClientRect().width).toBeLessThanOrEqual(
      handle.getBoundingClientRect().width + 2,
    );
    expect(cells[1]!.getBoundingClientRect().width).toBeGreaterThan(
      cells[0]!.getBoundingClientRect().width,
    );
    if (frame === 1280)
      expect(cells[3]!.getBoundingClientRect().width, "Preselected column").toBeLessThanOrEqual(
        preselected.getBoundingClientRect().width + 8,
      );
    else {
      const name = cells[1]!.querySelector('[data-test="item-0-product"]')!;
      const firstField = cells[2]!.querySelector("wt-number-stepper")!;
      const price = cells[5]!.querySelector("wt-price-input")!;
      const nameEdge = name.getBoundingClientRect().left;
      expect(nameEdge).toBeGreaterThanOrEqual(handle.getBoundingClientRect().right);
      expect(firstField.getBoundingClientRect().left, "quantity aligns with the name").toBe(
        nameEdge,
      );
      expect(price.getBoundingClientRect().left, "price follows quantity").toBeGreaterThan(
        firstField.getBoundingClientRect().right,
      );
      expect(price.getBoundingClientRect().top, "price sits beside quantity").toBeLessThan(
        firstField.getBoundingClientRect().bottom,
      );
      const label = cells[3]!.querySelector(".card-label")!;
      expect(label.checkVisibility()).toBe(true);
      expect(label.getBoundingClientRect().left).toBeGreaterThanOrEqual(
        cells[1]!.getBoundingClientRect().right,
      );
      expect(label.getBoundingClientRect().right).toBeLessThan(
        preselected.getBoundingClientRect().left,
      );
    }
    expect(cells[6]!.getBoundingClientRect().width, "remove column").toBeLessThanOrEqual(
      remove.getBoundingClientRect().width + 2,
    );
    const wrap = el.shadowRoot!.querySelector<HTMLElement>(".table-wrap")!;
    const tableWidth = wrap.querySelector("table")!.getBoundingClientRect().width;
    expect(wrap.scrollWidth, "content stays within the table").toBeLessThanOrEqual(
      tableWidth + 0.5,
    );
    if (frame === 1280) expect(wrap.scrollWidth).toBeLessThanOrEqual(wrap.clientWidth);
    wrap.scrollLeft = wrap.scrollWidth;
    const bounds = wrap.getBoundingClientRect();
    for (const row of wrap.querySelectorAll("tbody tr")) {
      const priceField = row.querySelector("wt-price-input")!.shadowRoot!;
      const price = priceField.querySelector("input")!;
      const bin = row.querySelector("wt-button")!;
      const unit = document.createRange();
      unit.selectNodeContents(priceField.querySelector('[part="unit"]')!);
      expect(new Set(Array.from(unit.getClientRects(), ({ top }) => top)).size).toBe(1);
      expect(price.scrollWidth, "all price digits fit").toBeLessThanOrEqual(price.clientWidth);
      expect(price.getBoundingClientRect().left).toBeGreaterThanOrEqual(bounds.left);
      expect(bin.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right + 0.5);
    }
  } finally {
    setLocale("en");
    await page.viewport(width, height);
  }
});

it.each([
  [1280, "en"],
  [1280, "es"],
] as const)(
  "keeps an empty extras table's Preselected heading readable at %ipx in %s",
  async (frame, locale) => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    await page.viewport(frame, 844);
    setLocale(locale);
    try {
      const { el } = await mount({ value: { ...addons, items: [] } });
      const heading = el.shadowRoot!.querySelectorAll("thead th")[3]!;
      const range = document.createRange();
      range.selectNodeContents(heading);
      expect(range.getClientRects().length, `${frame}px in ${locale}`).toBeLessThanOrEqual(2);
      const text = range.getBoundingClientRect();
      const table = el.shadowRoot!.querySelector("table")!.getBoundingClientRect();
      expect(text.left, `${frame}px in ${locale}`).toBeGreaterThanOrEqual(table.left);
      expect(text.right, `${frame}px in ${locale}`).toBeLessThanOrEqual(table.right);
      const quantity = el
        .shadowRoot!.querySelectorAll("thead th")[2]!
        .querySelector(".quantity-heading")!;
      expect(text.left, `after Maximum quantity at ${frame}px in ${locale}`).toBeGreaterThanOrEqual(
        quantity.getBoundingClientRect().right,
      );
    } finally {
      setLocale("en");
      await page.viewport(width, height);
    }
  },
);

it.each([
  [1280, "en"],
  [1280, "es"],
] as const)(
  "keeps extras columns in place when a longer product is added at %ipx in %s",
  async (frame, locale) => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    await page.viewport(frame, 844);
    setLocale(locale);
    try {
      const longer = "Homemade croquettes, ham and cheese";
      const { el } = await mount({
        value: { ...addons, items: [addons.items[0]!] },
        products: [products[0]!, product({ ...products[1]!, name: longer })],
      });
      const starts = () =>
        [...el.shadowRoot!.querySelectorAll("thead th")]
          .slice(2)
          .map((heading) => heading.getBoundingClientRect().left);
      const before = starts();
      await addItem(el, longer);
      const after = starts();
      for (let index = 0; index < before.length; index++) {
        expect(after[index], `column ${index + 3} at ${frame}px in ${locale}`).toBeCloseTo(
          before[index]!,
          0,
        );
      }
    } finally {
      setLocale("en");
      await page.viewport(width, height);
    }
  },
);

it.each([1280, 390])("wraps an unbroken product name inside its cell at %ipx", async (frame) => {
  const width = window.innerWidth;
  const height = window.innerHeight;
  await page.viewport(frame, 844);
  try {
    const { el } = await mount({
      value: { ...addons, items: [addons.items[0]!] },
      products: [product({ name: "Supercalifragilisticexpialidociouscroquette" })],
    });
    const productCell = el.shadowRoot!.querySelector(
      `tr[data-item="${BACON_ITEM}"] td:nth-child(2)`,
    ) as HTMLElement;
    expect(productCell.scrollWidth, `${frame}px`).toBeLessThanOrEqual(productCell.clientWidth);
  } finally {
    await page.viewport(width, height);
  }
});

it("refuses a maximum quantity of 0 TYPED into its stepper", async () => {
  const { el, host } = await mount({ value: addons });
  const submitted = record(host);
  const stepper = field<HTMLElementTagNameMap["wt-number-stepper"]>(el, "item-1-max-quantity");
  expect(stepper.tagName).toBe("WT-NUMBER-STEPPER");
  expect(stepper.min).toBe(1);
  expect(stepper.hideLabel).toBe(true);

  const input = stepper.shadowRoot!.querySelector("input")!;
  input.value = "0";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  await click(el, "save");

  expect(submitted).toEqual([]);
  expect(stepper.error).toBe(t("extras.quantity_invalid"));
});

const KG = {
  staffName: "Staff unit",
  staffAbbreviation: "su",
  id: "unit-kg",
  name: { en: "Kilogram", es: "Kilos" },
  precision: 3,
  abbreviation: { en: "kg", es: "kilo" },
};

it("requires a weighed extra portion and hints the price for that portion", async () => {
  const { el, host } = await mount({
    products: [product({ unitId: KG.id, unit: KG, unitPrice: "100.00" })],
  });
  const submitted = record(host);
  await type(el, "name", "Extras");
  await addItem(el, "Bacon");

  const portion = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion");
  expect(portion).not.toBeNull();
  expect(
    field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-price").inherited,
  ).toBeUndefined();
  await click(el, "save");
  expect(submitted).toHaveLength(0);
  expect(portion.error).toBe(EMPTY_REQUIRED);

  await type(el, "item-0-portion", "0.050");
  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-price").inherited?.value).toBe(
    "5.00",
  );
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.items[0]!.portion).toBe("0.050");
});

it("types a portion of a product priced per kilogram in grams, and saves kilograms", async () => {
  const { el, host } = await mount({
    value: { ...addons, items: [{ ...addons.items[1]!, productId: BACON, portion: "0.050" }] },
    products: [
      product({ unitId: KG.id, unit: { ...KG, hardwareUnit: "kg" }, unitPrice: "100.00" }),
    ],
  });
  const submitted = record(host);
  const portion = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion");
  const price = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-price");
  expect([portion.value, portion.unit]).toEqual(["50", "g"]);
  expect(price.getAttribute("unit")).toBe("");
  expect(price.inherited?.value).toBe("5.00");

  await type(el, "item-0-portion", "12.5");
  expect(price.inherited).toBeUndefined();
  await click(el, "save");
  expect(submitted).toHaveLength(0);
  expect([portion.value, portion.error]).toEqual(["12.5", t("extras.portion_whole")]);

  await type(el, "item-0-portion", "75");
  expect(portion.value).toBe("75");
  expect(price.inherited?.value).toBe("7.50");
  await click(el, "save");
  expect(submitted[0]!.items[0]!.portion).toBe("0.075");
});

it("saves a portion of 0200 typed over 75 as 200 g, and refuses one too long to save", async () => {
  const { el, host } = await mount({
    value: { ...addons, items: [{ ...addons.items[0]!, portion: "0.050" }] },
    products: [product({ unitId: KG.id, unit: { ...KG, hardwareUnit: "kg" } })],
  });
  const submitted = record(host);
  const portion = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion");
  const input = portion.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "75");
  await userEvent.fill(input, "9".repeat(20));
  await click(el, "save");
  expect(submitted).toHaveLength(0);
  expect(portion.error).toBe(t("extras.portion_whole"));
  await userEvent.fill(input, "0200");
  await el.updateComplete;
  await click(el, "save");
  expect(submitted[0]!.items[0]!.portion).toBe("0.2");
});

it.each([
  ["grams", { id: "gram", precision: 0, hardwareUnit: "g" as const }, "2", "2"],
  ["a venue's own unit", { id: "tray" }, "2", "2"],
])(
  "shows what Save will send once the product's unit changes to %s under a typed portion",
  async (_name, unit, shown, saved) => {
    const inKilograms = product({ unitId: KG.id, unit: { ...KG, hardwareUnit: "kg" } });
    const { el, host } = await mount({
      value: { ...addons, items: [{ ...addons.items[0]!, portion: "0.050" }] },
      products: [inKilograms],
    });
    const submitted = record(host);
    const portion = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion");
    await type(el, "item-0-portion", "2000");
    el.products = [product({ unitId: unit.id, unit: { ...KG, ...unit } })];
    await el.updateComplete;
    expect(portion.value).toBe(shown);
    await click(el, "save");
    expect(submitted[0]!.items[0]!.portion).toBe(saved);
  },
);

it("empties a refused portion once the product's unit changes, and still refuses it", async () => {
  const { el, host } = await mount({
    value: { ...addons, items: [{ ...addons.items[0]!, portion: "0.050" }] },
    products: [product({ unitId: KG.id, unit: { ...KG, hardwareUnit: "kg" } })],
  });
  const submitted = record(host);
  const portion = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion");
  await type(el, "item-0-portion", "12.5");
  el.products = [
    product({ unitId: "gram", unit: { ...KG, id: "gram", precision: 0, hardwareUnit: "g" } }),
  ];
  await el.updateComplete;
  expect(portion.value).toBe("");
  await click(el, "save");
  expect(submitted).toHaveLength(0);
  expect(portion.error).toBe(EMPTY_REQUIRED);
});

it("keeps text that is no amount in the field when the product's unit becomes the kilogram, and refuses it", async () => {
  const { el, host } = await mount({
    value: { ...addons, items: [{ ...addons.items[0]!, portion: "0.050" }] },
    products: [product({ unitId: KG.id, unit: KG })],
  });
  const submitted = record(host);
  const portion = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion");
  await type(el, "item-0-portion", "nope");
  el.products = [product({ unitId: KG.id, unit: { ...KG, hardwareUnit: "kg" } })];
  await el.updateComplete;
  expect([portion.value, portion.unit]).toEqual(["nope", "g"]);
  await click(el, "save");
  expect(submitted).toHaveLength(0);
  expect(portion.error).toBe(t("extras.portion_whole"));
});

it("shows every decimal of a portion in a venue's unit called %", async () => {
  const { el } = await mount({
    value: { ...addons, items: [{ ...addons.items[0]!, portion: "0.125" }] },
    products: [product({ unitId: KG.id, unit: { ...KG, abbreviation: { en: "%" } } })],
  });
  const root = field(el, "item-0-portion").shadowRoot!;
  expect(root.querySelector('[part="unit"]')!.textContent).toBe("%");
  expect(root.querySelector("input")!.value).toBe("0.125");
});

it("shows a measured portion without trailing zeroes and keeps the entered precision on Save", async () => {
  const { el, host } = await mount({
    value: { ...addons, items: [{ ...addons.items[0]!, portion: "0.250" }] },
    products: [product({ unitId: KG.id, unit: KG })],
  });
  const submitted = record(host);
  const portion = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion");
  const input = portion.shadowRoot!.querySelector("input")!;
  expect(input.value).toBe("0.25");
  await userEvent.fill(input, "0.500");
  await el.updateComplete;
  expect(input.value).toBe("0.500");
  input.blur();
  await el.updateComplete;
  await portion.updateComplete;
  expect(input.value).toBe("0.5");
  await click(el, "save");
  expect(submitted[0]!.items[0]!.portion).toBe("0.500");
});

it("keeps an unchanged saved portion after its unit loses precision", async () => {
  const { el, host } = await mount({
    value: {
      ...addons,
      items: [{ ...addons.items[0]!, portion: "0.055" }],
    },
    products: [product({ unitId: KG.id, unit: { ...KG, precision: 2 } })],
  });
  const submitted = record(host);

  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion").value).toBe("0.055");
  expect(text(el, "item-0-portion-warning")).toContain("0.055");
  await type(el, "name", "Updated extras");
  await click(el, "save");
  expect(submitted[0]!.items[0]!.portion).toBe("0.055");

  await type(el, "item-0-portion", "0.056");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion").error).toBe(
    t("extras.portion_invalid"),
  );

  await type(el, "item-0-portion", "0.06");
  await click(el, "save");
  expect(submitted[1]!.items[0]!.portion).toBe("0.06");
});

it("marks malformed portion input beside its field without crashing the form", async () => {
  const { el, host } = await mount({
    products: [product({ unitId: KG.id, unit: KG, unitPrice: "100.00" })],
  });
  const submitted = record(host);
  await type(el, "name", "Extras");
  await addItem(el, "Bacon");
  await type(el, "item-0-portion", "nope");
  await click(el, "save");
  expect(submitted).toHaveLength(0);
  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion").error).toBe(
    t("extras.portion_invalid"),
  );
  expect(await bottomOf(el)).toBe("");
});
const PORTION = {
  staffName: "Staff unit",
  staffAbbreviation: "su",
  id: "unit-portion",
  name: { en: "Portion", es: "Serving" },
  precision: 0,
  abbreviation: {},
};

it("shows and speaks a unit beside the price only for a product sold as Each", async () => {
  const { el } = await mount({
    value: {
      ...addons,
      items: addons.items.map((item) => ({ ...item, price: "1.50", portion: "0.050" })),
    },
    products: [
      product({ unitId: KG.id, unit: { ...KG, hardwareUnit: "kg" }, unitPrice: "100.00" }),
      eachEgg,
    ],
  });
  const read = (name: string) => {
    const root = field(el, name).shadowRoot!;
    const ids = root.querySelector("input")!.getAttribute("aria-describedby") ?? "";
    const spoken = ids.split(/\s+/).map((id) => root.getElementById(id)?.textContent?.trim() ?? "");
    return { drawn: root.querySelector('[part="unit"]')?.textContent?.trim(), spoken };
  };
  expect(read("item-0-portion")).toMatchObject({ drawn: "g" });
  expect(read("item-0-price").drawn).toBeUndefined();
  expect(read("item-0-price").spoken).toEqual(["€"]);
  expect(read("item-1-price").drawn).toBe("ea");
  expect(read("item-1-price").spoken).toEqual(["€", "ea"]);
});

it("shows each portion with its own product's unit, abbreviated where it can be, and no unit beside its price", async () => {
  const before = currentLocale();
  setLocale("en-GB");
  onTestFinished(() => setLocale(before));
  const { el } = await mount({
    value: addons,
    products: [
      product({ unitId: KG.id, unit: KG }),
      product({ id: EGG, name: "Fried egg", unitPrice: "0.80", unitId: PORTION.id, unit: PORTION }),
    ],
  });
  const first = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-price");
  const second = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-1-price");

  expect([first.tagName, first.unit, second.unit]).toEqual(["WT-PRICE-INPUT", "", ""]);
  expect(
    [0, 1].map(
      (index) => field<HTMLElementTagNameMap["wt-price-input"]>(el, `item-${index}-portion`).unit,
    ),
  ).toEqual(["kg", "su"]);
  expect([first.fixedUnit, first.hideLabel, first.label]).toEqual([true, true, t("extras.price")]);
  expect(first.shadowRoot!.querySelector("button")).toBeNull();
});

it("reads a unit in the dashboard language before the configured default", async () => {
  const before = currentLocale();
  setLocale("en-GB");
  onTestFinished(() => setLocale(before));
  const { el } = await mount({
    value: addons,
    languages: { defaultLanguage: "en", languages: ["es", "en"] },
    products: [
      product({ unitId: KG.id, unit: KG }),
      product({ id: EGG, name: "Fried egg", unitPrice: "0.80", unitId: PORTION.id, unit: PORTION }),
    ],
  });
  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion").unit).toBe("kg");
  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-1-portion").unit).toBe("su");
});

it("removes a product with an icon-only bin button that keeps its spoken name", async () => {
  const { el } = await mount({ value: addons });
  const remove = el.shadowRoot!.querySelector<HTMLElement>('[data-test="remove-item-1"]')!;

  expect(remove.getAttribute("aria-label")).toBe(`${t("extras.remove_item")}: Fried egg`);
  expect(remove.getAttribute("variant")).toBe("ghost");
  expect(remove.querySelector("wt-icon")!.getAttribute("name")).toBe("bin");
  expect(remove.textContent!.trim()).toBe("");
});

it("heads the price over the bin column too, with no heading of the bin's own", async () => {
  const { el } = await mount({ value: addons });
  const headings = [...el.shadowRoot!.querySelectorAll("thead th")];
  const rowCells = el.shadowRoot!.querySelector("tbody tr")!.children.length;

  expect(headings.at(-1)!.textContent!.trim()).toBe("Price");
  expect(headings.at(-1)!.getAttribute("colspan")).toBe("2");
  expect(headings.reduce((sum, th) => sum + Number(th.getAttribute("colspan") ?? 1), 0)).toBe(
    rowCells,
  );
});

/** A zero-size inline-block's bottom edge is its baseline, so where one lands says where the text
 * line it joined has its baseline. */
function probe(): HTMLElement {
  const mark = document.createElement("span");
  mark.style.cssText = "display: inline-block; width: 0; height: 0; vertical-align: baseline";
  return mark;
}

function textBaseline(parent: Element): number {
  const mark = probe();
  parent.append(mark);
  const top = mark.getBoundingClientRect().top;
  mark.remove();
  return top;
}

/** An `<input>` takes no children, so the mark joins the input's own baseline group in the flex or
 * grid box around it instead, placed straight after the input so it shares the input's line when a
 * unit has wrapped under it. The input is set to baseline alignment for the reading, and the
 * reading is refused if that moved it. */
function inputBaseline(control: Element): number {
  const input = control.shadowRoot!.querySelector("input")!;
  const before = input.getBoundingClientRect();
  const mark = probe();
  mark.style.alignSelf = "baseline";
  mark.style.gridRow = "1";
  mark.style.gridColumn = getComputedStyle(input.parentElement!).display.includes("grid")
    ? "2"
    : "auto";
  const alignSelf = input.style.alignSelf;
  input.style.alignSelf = "baseline";
  input.after(mark);
  const top = mark.getBoundingClientRect().top;
  const after = input.getBoundingClientRect();
  mark.remove();
  input.style.alignSelf = alignSelf;
  expect({ top: after.top, height: after.height }).toEqual({
    top: before.top,
    height: before.height,
  });
  return top;
}

it.each([1280])("lines up the text baselines across a product row at %ipx", async (frame) => {
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(frame, 844);
  try {
    const { el } = await mount({ value: addons });
    const row = el.shadowRoot!.querySelector(`tr[data-item="${BACON_ITEM}"]`)!;
    const name = textBaseline(row.querySelector('[data-test="item-0-product"]')!);
    const quantity = inputBaseline(row.querySelector("wt-number-stepper")!);
    const price = inputBaseline(row.querySelector("wt-price-input")!);
    expect(window.innerWidth).toBe(frame);
    expect(Math.abs(quantity - name), "quantity").toBeLessThanOrEqual(1);
    expect(Math.abs(price - name), "price").toBeLessThanOrEqual(1);
  } finally {
    await page.viewport(width, height);
  }
});

it("drops each row's Preselected text, where the column heading names it", async () => {
  const width = window.innerWidth,
    height = window.innerHeight;
  try {
    for (const frame of [1280, 390] as const) {
      await page.viewport(frame, 844);
      expect(window.innerWidth).toBe(frame);
      const { el } = await mount({ value: addons });
      const toggle = field(el, "item-0-preselected");
      expect(toggle.shadowRoot!.querySelector("label"), `at ${frame}px`).toBeNull();
      expect(toggle.shadowRoot!.querySelector("input")!.getAttribute("aria-label")).toBe(
        t("extras.preselected"),
      );
      cleanupWidgets();
    }
  } finally {
    await page.viewport(width, height);
  }
});

it.each([1280, 390])(
  "names a Preselected switch without drawing its repeated label at %ipx",
  async (frame) => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    await page.viewport(frame, 844);
    try {
      const { el } = await mount({ value: addons });
      const toggle = field<HTMLElementTagNameMap["wt-switch"]>(el, "item-0-preselected");
      expect(toggle.shadowRoot!.querySelector("label")).toBeNull();
      expect(toggle.shadowRoot!.querySelector("input")!.getAttribute("aria-label")).toBe(
        t("extras.preselected"),
      );
    } finally {
      await page.viewport(width, height);
    }
  },
);

it("draws every row's price box the same width, whatever its unit", async () => {
  const { el } = await mount({
    value: addons,
    products: [
      product({ unitId: KG.id, unit: KG }),
      product({ id: EGG, name: "Fried egg", unitPrice: "0.80", unitId: PORTION.id, unit: PORTION }),
    ],
  });
  const box = (name: string) =>
    field(el, name).shadowRoot!.querySelector("input")!.getBoundingClientRect().width;
  expect(box("item-0-price")).toBe(box("item-1-price"));
});

it("reads a product with no unit as sold by the each, as the product editor does", async () => {
  const unknown = "cccccccc-3333-4333-8333-cccccccccccc";
  const { el } = await mount({
    value: {
      ...addons,
      items: [
        ...addons.items,
        {
          id: "55555555-5555-4555-8555-555555555555",
          productId: unknown,
          maxQuantity: 1,
          preselected: false,
          price: "1.00",
        },
      ],
    },
    products: [
      product({ unitId: undefined, unit: undefined }),
      product({ id: EGG, name: "Fried egg", unitPrice: "0.80", unitId: KG.id, unit: KG }),
    ],
  });
  const unit = (name: string) => field<HTMLElementTagNameMap["wt-price-input"]>(el, name).unit;

  expect(unit("item-0-price")).toBe(t("editor.unit_each"));
  expect(unit("item-1-price")).toBe("");
  // A product this form was given no row for has no known unit, so it claims none.
  expect(unit("item-2-price")).toBe("");
  const suffix = field(el, "item-0-price").shadowRoot!.querySelector('[part="unit"]')!;
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(1100, 844);
  expect(getComputedStyle(suffix).display).not.toBe("none");
  await page.viewport(390, 844);
  expect(getComputedStyle(suffix).display).toBe("none");
});

it("marks Maximum quantity as optional when an item can have no limit", async () => {
  const { el } = await mount({ value: addons });
  const heading = [...el.shadowRoot!.querySelectorAll("thead th")][2]!;
  const marker = heading.querySelector<HTMLElement>("[data-required]");

  expect(marker).toBeNull();
  expect(heading.textContent!.trim()).toBe(t("extras.max_quantity"));
  expect(
    field<HTMLElementTagNameMap["wt-number-stepper"]>(el, "item-0-max-quantity").required,
  ).toBe(false);
});

it("keeps the Extras Preselected label whole at phone widths in English and Spanish", async () => {
  const { innerWidth: width, innerHeight: height } = window;
  const previous = currentLocale();
  onTestFinished(async () => {
    setLocale(previous);
    await page.viewport(width, height);
  });
  for (const frame of [390, 310]) {
    await page.viewport(frame, 844);
    for (const locale of ["en", "es"] as const) {
      setLocale(locale);
      const { el } = await mount({ value: addons });
      const toggle = field(el, "item-0-preselected");
      const label = toggle.parentElement!.querySelector(".card-label")!;
      const text = document.createRange();
      text.selectNodeContents(label);
      const context = `${locale} at ${frame}px`;
      expect(text.getClientRects().length, context).toBe(1);
      const word = text.getBoundingClientRect();
      const cell = toggle.parentElement!.getBoundingClientRect();
      const control = toggle.getBoundingClientRect();
      expect(word.left >= cell.left && word.right <= cell.right, context).toBe(true);
      expect(word.right <= control.left || word.bottom <= control.top, context).toBe(true);
      cleanupWidgets();
    }
  }
});

const GRAM = {
  staffName: "Staff unit",
  staffAbbreviation: "su",
  id: "unit-g",
  name: { en: "Gram", es: "Grams" },
  precision: 0,
  abbreviation: { en: "g", es: "g" },
};
it("keeps an Extras price, its unit and its error readable on a phone in English and Spanish", async () => {
  const { innerWidth: width, innerHeight: height } = window;
  await page.viewport(390, 844);
  const previous = currentLocale();
  onTestFinished(async () => {
    setLocale(previous);
    await page.viewport(width, height);
  });
  for (const locale of ["en", "es"] as const) {
    setLocale(locale);
    const { el } = await mount({
      value: { ...addons, items: [{ ...addons.items[0]!, price: "9999.99" }, addons.items[1]!] },
      products: [product({ unitId: GRAM.id, unit: GRAM }), products[1]!],
    });
    el.style.setProperty("--wt-font-size-md", "22px");
    const price = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-price");
    const root = price.shadowRoot!;
    const input = root.querySelector("input")!;
    const sign = root.querySelector('[part="currency"]')!;
    const measuredSign = () =>
      parseFloat(getComputedStyle(sign).getPropertyValue("--currency-width"));
    await vi.waitFor(() => expect(measuredSign()).toBeCloseTo(sign.getBoundingClientRect().width));
    const amount = typedTextBox(input);
    const content = inputContentBox(input);
    expect(amount.right - amount.left, `${locale} amount`).toBeLessThanOrEqual(
      content.right - content.left + 1,
    );
    expect(root.querySelector('[part="unit"]'), "a measured product's price").toBeNull();
    const unit = field(el, "item-1-price").shadowRoot!.querySelector('[part="unit"]')!;
    expect(unit.textContent?.trim()).toBe(locale === "en" ? "su" : "ud");
    const unitText = document.createRange();
    unitText.selectNodeContents(unit);
    const unitEnd =
      unit.getBoundingClientRect().right - parseFloat(getComputedStyle(unit).paddingRight);
    expect(unitText.getBoundingClientRect().right, `${locale} unit`).toBeLessThanOrEqual(unitEnd);
    await type(el, "item-0-price", "3.501");
    price.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    await el.updateComplete;
    await price.updateComplete;
    const error = root.querySelector("[data-error]")!;
    expect(error).toBeVisible();
    expect(
      getComputedStyle(root.querySelector('[part="field"]')!, "::before").backgroundColor,
    ).toBe(getComputedStyle(error).color);
    const wrap = el.shadowRoot!.querySelector(".table-wrap")!;
    expect(wrap.scrollWidth, `${locale} card`).toBeLessThanOrEqual(wrap.clientWidth);
    cleanupWidgets();
  }
});

it("draws the euro sign in each item's price where the language writes it, on a wide screen and a phone", async () => {
  const width = window.innerWidth,
    height = window.innerHeight;
  try {
    for (const [locale, side] of [
      ["en-GB", "before"],
      ["es-ES", "after"],
    ] as const)
      for (const frame of [1280, 390]) {
        setLocale(locale);
        await page.viewport(frame, 844);
        const { el } = await mount({
          value: {
            ...addons,
            items: addons.items.map((item) => ({ ...item, price: "9999.99" })),
          },
        });
        // The field measures its sign after layout, and pads the amount clear of it then.
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const at = `${locale} at ${frame}px`;
        const price = field<HTMLElement & { locale: string }>(el, "item-0-price");
        expect(price.locale, at).toBe(locale);
        const sign = price.shadowRoot!.querySelector<HTMLElement>('[part~="currency"]')!;
        expect(sign.textContent, at).toBe("€");
        const input = price.shadowRoot!.querySelector("input")!;
        const box = input.getBoundingClientRect();
        const signBox = sign.getBoundingClientRect();
        // Inside the amount box, on its side, and never over the typed amount.
        expect(signBox.left, at).toBeGreaterThanOrEqual(box.left);
        expect(signBox.right, at).toBeLessThanOrEqual(box.right);
        const amount = typedTextBox(input);
        const gap = side === "before" ? amount.left - signBox.right : signBox.left - amount.right;
        expect(getComputedStyle(input).textAlign, at).toBe("end");
        expect(gap, at).toBeGreaterThanOrEqual(-1);
        expect(gap, at).toBeLessThan(12);
        expect(input.scrollWidth, `${at}: the amount is cut off`).toBeLessThanOrEqual(
          input.clientWidth,
        );
        cleanupWidgets();
      }
  } finally {
    setLocale("en");
    await page.viewport(width, height);
  }
});

it.each([
  ["en-GB", 1280],
  ["en-GB", 390],
  ["en-GB", 340],
  ["es-ES", 1280],
  ["es-ES", 390],
  ["es-ES", 340],
] as const)(
  "keeps the euro sign beside a measured extra's price, which has no unit, in %s at %ipx",
  async (locale, frame) => {
    const { innerWidth: width, innerHeight: height } = window;
    const previous = currentLocale();
    onTestFinished(async () => {
      setLocale(previous);
      await page.viewport(width, height);
    });
    setLocale(locale);
    await page.viewport(frame, 844);
    const { el } = await mount({
      value: {
        ...addons,
        items: [{ ...addons.items[0]!, price: "4.20", portion: "0.200" }],
      },
      products: [product({ unitId: KG.id, unit: KG })],
    });
    const root = field(el, "item-0-price").shadowRoot!;
    const input = root.querySelector("input")!;
    const sign = root.querySelector('[part~="currency"]')!;
    await vi.waitFor(() => {
      const amount = typedTextBox(input);
      const box = sign.getBoundingClientRect();
      const gap = locale === "en-GB" ? amount.left - box.right : box.left - amount.right;
      expect(gap).toBeGreaterThanOrEqual(-1);
      expect(gap).toBeLessThan(12);
    });
  },
);

it("puts the unit beside the amount on a phone and a wide screen", async () => {
  const width = window.innerWidth,
    height = window.innerHeight;
  try {
    for (const frame of [1280, 390]) {
      await page.viewport(frame, 844);
      expect(window.innerWidth).toBe(frame);
      const { el } = await mount({
        value: addons,
        products: [product({ unitId: KG.id, unit: KG }), products[1]!],
      });
      const price = field(el, "item-1-price").shadowRoot!;
      const input = price.querySelector("input")!.getBoundingClientRect();
      const unit = price.querySelector(".unit")!.getBoundingClientRect();
      expect(
        unit.top === input.top && unit.left === input.right,
        `at ${frame}px: ${JSON.stringify({ input, unit })}`,
      ).toBe(true);
      cleanupWidgets();
    }
  } finally {
    await page.viewport(width, height);
  }
});

// ---------------------------------------------------------------------------
// When it speaks about errors

it("says nothing about errors before the first submission, and Save works", async () => {
  const { el } = await mount({ value: addons });
  await type(el, "name", "");
  await type(el, "item-0-price", "007");

  expect(errorOf(el, "name")).toBe("");
  expect(errorOf(el, "item-0-price")).toBe("");
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("on an invalid submission focuses the first invalid field, keeps what was typed and disables Save", async () => {
  const { el } = await mount({ value: addons });
  await type(el, "kitchen-name", "ADDS");
  await type(el, "item-1-price", "007");
  await click(el, "save");
  await new Promise((resolve) => setTimeout(resolve));

  const price = field<HTMLElement>(el, "item-1-price");
  expect(price.shadowRoot!.activeElement).toBe(price.shadowRoot!.querySelector("input"));
  expect(field<HTMLElementTagNameMap["wt-input"]>(el, "kitchen-name").value).toBe("ADDS");
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);
});

it("focuses the product picker when the active list is empty", async () => {
  const { el } = await mount();
  await type(el, "name", "Add-ons");
  await click(el, "save");
  await new Promise((resolve) => setTimeout(resolve));

  expect(el.shadowRoot!.activeElement).toBe(
    field<HTMLElementTagNameMap["wt-combobox"]>(el, "add-product"),
  );
});

it("re-checks every change after a failed submission, and Save works again once all are fixed", async () => {
  const { el } = await mount({ value: addons });
  await type(el, "name", " ");
  await type(el, "item-0-price", "007");
  await click(el, "save");

  await type(el, "name", "Add-ons");
  expect(errorOf(el, "name")).toBe("");
  expect(errorOf(el, "item-0-price")).toBe(t("extras.price_invalid"));
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);

  await type(el, "name", "");
  expect(errorOf(el, "name")).toBe(EMPTY_REQUIRED);

  await type(el, "name", "Add-ons");
  await type(el, "item-0-price", "0.70");
  expect(errorOf(el, "item-0-price")).toBe("");
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("keeps a field's refusal until that field changes, with Save working once anything changes", async () => {
  const { el } = await mount({ value: addons, fieldErrors: { "items.1.price": "Too cheap." } });
  expect(errorOf(el, "item-1-price")).toBe("Too cheap.");
  expectSaveQuiet(el);

  await type(el, "item-0-price", "0.90");
  expect(errorOf(el, "item-1-price")).toBe("Too cheap.");
  expect(saveOf(el).disabled).toBe(false);

  await type(el, "item-1-price", "1.20");
  expect(errorOf(el, "item-1-price")).toBe("");
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("clears a translated name's refusal only when that language's value changes", async () => {
  const { el } = await mount({
    value: addons,
    fieldErrors: { customerName: "Rejected English." },
  });

  disclosure(el).open = true;
  await disclosure(el).updateComplete;
  await editSecondName(el, "Ponle algo");
  expect(errorOf(el, "customer-name-en")).toBe("Rejected English.");
  expect(saveOf(el).disabled).toBe(false);

  await type(el, "customer-name-en", "Add something");
  expect(errorOf(el, "customer-name-en")).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("clears a refusal about the items as a whole once the items change", async () => {
  const { el } = await mount({ value: addons, fieldErrors: { items: "Something is wrong." } });
  expect(text(el, "items-error")).toBe("Something is wrong.");
  expectSaveQuiet(el);

  // The stored item is preselected, so switching it off is the change.
  await toggle(el, "item-0-preselected", false);

  expect(el.shadowRoot!.querySelector('[data-test="items-error"]')).toBeNull();
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

it("focuses the field a refusal names when the refusal arrives, opening its folded section", async () => {
  const { el } = await mount({ value: addons });
  el.fieldErrors = { customerName: "Too long." };
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve));

  const customer = field<HTMLElement>(el, "customer-name-en");
  expect(disclosure(el).open).toBe(true);
  expect(customer.shadowRoot!.activeElement).toBe(customer.shadowRoot!.querySelector("input"));
});

it("keeps a refusal naming no field in the bottom message alone, leaving Save working once anything changes until it is submitted again", async () => {
  const { el, host } = await mount({ value: addons, fieldErrors: { _form: "Not found." } });
  const submitted = record(host);

  expect(await bottomOf(el)).toBe("Not found.");
  expect(el.shadowRoot!.querySelector('[data-test="items-error"]')).toBeNull();
  expectSaveQuiet(el);

  await type(el, "kitchen-name", "XTR");
  expect(await bottomOf(el)).toBe("Not found.");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);

  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(await bottomOf(el)).toBe("");
});

it("shows a fresh refusal after the same fields were edited and submitted again", async () => {
  const refused = { kitchenName: "Too long.", _form: "Not found." };
  const { el, host } = await mount({ value: addons, fieldErrors: refused });
  const submitted = record(host);

  await type(el, "kitchen-name", "CK");
  expect(errorOf(el, "kitchen-name")).toBe("");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(await bottomOf(el)).toBe("");

  el.fieldErrors = { ...refused };
  await el.updateComplete;
  expect(errorOf(el, "kitchen-name")).toBe("Too long.");
  expect(await bottomOf(el)).toBe("Not found.");
  expect(saveOf(el).disabled).toBe(false);
});

it("starts again when reopened: no messages, Save quiet, and working after an edit", async () => {
  const { el } = await mount();
  await type(el, "kitchen-name", "XTR");
  await click(el, "save");
  expect(errorOf(el, "name")).toBe(EMPTY_REQUIRED);
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);

  el.open = false;
  await el.updateComplete;
  el.open = true;
  await el.updateComplete;

  expect(errorOf(el, "name")).toBe("");
  expect(el.shadowRoot!.querySelector('[data-test="items-error"]')).toBeNull();
  expect(await bottomOf(el)).toBe("");
  expectSaveQuiet(el);

  await type(el, "kitchen-name", "XTR");
  expect(errorOf(el, "name")).toBe("");
  expect(el.shadowRoot!.querySelector('[data-test="items-error"]')).toBeNull();
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
});

const WINE = "cccccccc-3333-4333-8333-cccccccccccc";
const CIDER = "dddddddd-4444-4444-8444-dddddddddddd";

function variant(name: string, flags: { active: boolean; available: boolean }) {
  return {
    id: crypto.randomUUID(),
    name,
    customerName: null,
    kitchenName: null,
    image: null,
    unitPrice: null,
    courseId: null,
    ...flags,
    allergensInherited: true,
    ownTakeawayVatRate: false,
    effective: {
      allergens: null,
      unitPrice: "4.00",
      takeawayVatRate: "21.00",
      categoryId: null,
      courseId: null,
    },
  };
}

const wineGlass = variant("Glass", { active: true, available: false });

/** Wine's only Active variant is Unavailable, which the server still refuses
 * (`assertNoParentsWithVariants`, packages/menu/src/extras.ts); cider's only variant is
 * Inactive, which it accepts. */
const withVariants: Product[] = [
  ...products,
  product({
    id: WINE,
    name: "Wine",
    customerName: { es: "House red wine" },
    kitchenName: "WINE",
    variants: [wineGlass],
  }),
  product({
    id: CIDER,
    name: "Cider",
    customerName: { es: "Apple cider" },
    kitchenName: "CIDER",
    variants: [variant("Bottle", { active: false, available: true })],
  }),
];

it("offers a product with an Active variant greyed, saying why on its second line, in English and Spanish", async () => {
  const expected = {
    en: "Has variants, so it can't be an extra",
    es: "Tiene variantes, así que no puede ser un extra",
  };
  for (const locale of ["en", "es"] as const) {
    setLocale(locale);
    try {
      const { el } = await mount({ products: withVariants });
      expect(picker(el).options, locale).toEqual([
        { value: BACON, label: "Bacon" },
        { value: CIDER, label: "Cider" },
        { value: EGG, label: "Fried egg" },
        { value: WINE, label: "Wine", disabled: true, description: expected[locale] },
        { value: wineGlass.id, label: "Wine (Glass)" },
      ]);
    } finally {
      setLocale("en");
      cleanupWidgets();
    }
  }
});

it("adds no row for a greyed product pressed in the picker", async () => {
  const { el } = await mount({ products: withVariants });
  const combobox = await openPicker(el);
  const wine = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (row) => row.querySelector(".option-label")?.textContent === "Wine",
  )!;
  expect(wine.getAttribute("aria-disabled")).toBe("true");

  wine.click();
  await el.updateComplete;

  expect(el.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(0);
  expect(text(el, "added-status")).toBe("");
});

it("finds a greyed product by a search, with its reason, rather than coming up empty", async () => {
  const { el } = await mount({ products: withVariants });
  const combobox = await openPicker(el);

  await userEvent.type(combobox.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "win");
  await combobox.updateComplete;

  const rows = [...combobox.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')];
  expect(
    rows.map((row) => [
      row.querySelector(".option-label")!.textContent,
      row.querySelector(".option-description")?.textContent,
      row.getAttribute("aria-disabled"),
    ]),
  ).toEqual([
    ["Wine", "Has variants, so it can't be an extra", "true"],
    ["Wine (Glass)", undefined, null],
  ]);
  expect(combobox.shadowRoot!.querySelector(".empty")).toBeNull();
});

it("keeps the saved variant order under its alphabetically sorted parent", async () => {
  const bottle = variant("Bottle", { active: true, available: true });
  const catalogue = withVariants.map((entry) =>
    entry.id === WINE ? { ...entry, variants: [wineGlass, bottle] } : entry,
  );
  const { el } = await mount({ products: catalogue });
  const combobox = await openPicker(el);
  expect(
    [...combobox.shadowRoot!.querySelectorAll(".option-label")].map((row) => row.textContent),
  ).toEqual(["Bacon", "Cider", "Fried egg", "Wine", "Wine (Glass)", "Wine (Bottle)"]);
});

it("adds and reopens a measured variant under its staff name", async () => {
  const sliced = {
    ...wineGlass,
    name: "Sliced",
    customerName: { en: "Hand-cut" },
    kitchenName: "SLICE",
  };
  const { el, host } = await mount({
    products: [
      ...products,
      product({ id: WINE, name: "Ham", unitId: KG.id, unit: KG, variants: [sliced] }),
    ],
  });
  const submitted = record(host);
  await type(el, "name", "Extras");
  const combobox = await openPicker(el);
  await userEvent.type(combobox.shadowRoot!.querySelector<HTMLInputElement>(".search")!, "sliced");
  expect(combobox.shadowRoot!.querySelector(".option-label")?.textContent).toBe("Ham (Sliced)");
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await el.updateComplete;
  expect(text(el, "item-0-product")).toBe("Ham (Sliced)");
  expect(picker(el).options.some(({ value }) => value === sliced.id)).toBe(false);

  await type(el, "item-0-portion", "0.250");
  const price = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-price");
  expect([price.inherited?.value, price.unit]).toEqual(["1.00", ""]);
  await click(el, "save");
  expect(submitted[0]!.items[0]).toMatchObject({
    productId: sliced.id,
    portion: "0.250",
    price: null,
  });

  el.open = false;
  await el.updateComplete;
  el.value = {
    ...addons,
    items: [{ ...addons.items[0]!, productId: sliced.id, portion: "0.250" }],
  };
  el.open = true;
  await el.updateComplete;
  expect(text(el, "item-0-product")).toBe("Ham (Sliced)");
});

const wineOnList: ExtraList = {
  ...addons,
  items: [
    { id: BACON_ITEM, productId: WINE, maxQuantity: 1, preselected: false, price: null },
    { id: EGG_ITEM, productId: EGG, maxQuantity: 1, preselected: false, price: null },
  ],
};

it("marks a listed product that has an Active variant on its row before any save, in English and Spanish, without holding Save once anything changes", async () => {
  const expected = {
    en: "Has variants, so it can't be an extra.",
    es: "Tiene variantes, así que no puede ser un extra.",
  };
  for (const locale of ["en", "es"] as const) {
    setLocale(locale);
    try {
      const { el } = await mount({ value: wineOnList, products: withVariants });
      expect(text(el, "item-0-product-error"), locale).toBe(expected[locale]);
      expect(el.shadowRoot!.querySelector('[data-test="item-1-product-error"]')).toBeNull();
      expect(await bottomOf(el), locale).toBe("");
      expect(saveOf(el).hasAttribute("disabled"), locale).toBe(true);
      expect(saveOf(el).variant, locale).toBe("secondary");

      await type(el, "kitchen-name", "XTR");
      expect(text(el, "item-0-product-error"), locale).toBe(expected[locale]);
      expect(await bottomOf(el), locale).toBe("");
      expect(saveOf(el).hasAttribute("disabled"), locale).toBe(false);
    } finally {
      setLocale("en");
      cleanupWidgets();
    }
  }
});

it("does not mark a listed product whose only variant is Inactive", async () => {
  const { el } = await mount({
    value: { ...wineOnList, items: [{ ...wineOnList.items[0]!, productId: CIDER }] },
    products: withVariants,
  });
  expect(el.shadowRoot!.querySelector('[data-test="item-0-product-error"]')).toBeNull();
});

it("refuses to save a list holding a product with an Active variant, and saves once that row is removed", async () => {
  const { el, host } = await mount({ value: wineOnList, products: withVariants });
  const submitted = record(host);

  await type(el, "kitchen-name", "XTR");
  await click(el, "save");

  expect(submitted).toEqual([]);
  expect(text(el, "item-0-product-error")).toBe(t("extras.has_variants_remove"));
  expect(await bottomOf(el)).toBe("");
  expect(saveOf(el).hasAttribute("disabled")).toBe(true);

  await click(el, "remove-item-0");
  expect(saveOf(el).hasAttribute("disabled")).toBe(false);
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.items.map((item) => item.productId)).toEqual([EGG]);
});

// ---------------------------------------------------------------------------
// Portion, in a column of its own beside Price

/** The id a product read reports for a product sold by the unit (`EACH_UNIT_ID`,
 * packages/menu/src/unit-validation.ts). */
const EACH_ID = "00000000-0000-0000-0000-000000000001";
const EACH = {
  staffName: "Staff unit",
  staffAbbreviation: "su",
  id: EACH_ID,
  name: { en: "Each", es: "Single unit" },
  precision: 0,
  abbreviation: { en: "ea", es: "ud" },
};
/** Like GRAM above, this measure has no decimals, so only the unit's identity tells it from Each. */
const MILLILITRE = {
  staffName: "Staff unit",
  staffAbbreviation: "su",
  id: "unit-ml",
  name: { en: "Millilitre", es: "Millilitres" },
  precision: 0,
  abbreviation: { en: "ml" },
};

const eachBacon = product({ unitId: EACH_ID, unit: EACH });
const eachEgg = product({
  id: EGG,
  name: "Fried egg",
  unitPrice: "0.80",
  unitId: EACH_ID,
  unit: EACH,
});

function portionCell(el: ExtraListForm, index: number): HTMLTableCellElement {
  return el.shadowRoot!.querySelector<HTMLTableCellElement>(
    `[data-test="item-${index}-portion-cell"]`,
  )!;
}

function headingTexts(el: ExtraListForm): string[] {
  return [...el.shadowRoot!.querySelectorAll("thead th")].map((th) => th.textContent!.trim());
}

it("heads Portion and Price as two columns, Portion first, even when every item is sold by the unit", async () => {
  const { el } = await mount({ value: addons, products: [eachBacon, eachEgg] });
  const headings = headingTexts(el);
  const portionAt = headings.indexOf(t("extras.portion"));

  expect(portionAt).toBeGreaterThan(-1);
  expect(headings[portionAt + 1]).toBe("Price");
  const row = el.shadowRoot!.querySelector(`tr[data-item="${BACON_ITEM}"]`)!;
  const cells = [...row.children];
  expect(cells.indexOf(portionCell(el, 0))).toBe(portionAt);
  expect(cells[portionAt + 1]!.querySelector("wt-price-input")).not.toBeNull();
  expect(portionCell(el, 0).querySelector("wt-price-input")).toBeNull();
});

it("shows a saved unit-sold item's portion as a plain 1, and saves one unit when another field changes", async () => {
  const { el, host } = await mount({
    value: { ...addons, items: addons.items.map((item) => ({ ...item, portion: "1.000" })) },
    products: [eachBacon, eachEgg],
  });
  const submitted = record(host);

  expect(portionCell(el, 1).textContent!.trim()).toBe("1");
  expect(field(el, "item-1-portion")).toBeNull();
  expect(portionCell(el, 1).querySelector("wt-price-input, input, .required")).toBeNull();
  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-1-price").inherited?.value).toBe(
    "0.80",
  );

  expectSaveQuiet(el);
  await type(el, "kitchen-name", "XTR");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.items.map((item) => item.portion)).toEqual([undefined, undefined]);
});

it("neither multiplies the inherited price by a stale saved portion nor sends it back", async () => {
  const { el, host } = await mount({
    value: { ...addons, items: [{ ...addons.items[1]!, portion: "2.000" }] },
    products: [eachBacon, eachEgg],
  });
  const submitted = record(host);

  expect(portionCell(el, 0).textContent!.trim()).toBe("1");
  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-price").inherited?.value).toBe(
    "0.80",
  );
  expectSaveQuiet(el);
  await type(el, "kitchen-name", "XTR");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect("portion" in submitted[0]!.items[0]!).toBe(false);
});

it("shows a newly added unit-sold item's portion as 1 and saves it with no portion error", async () => {
  const { el, host } = await mount({ products: [eachBacon, eachEgg] });
  const submitted = record(host);
  await type(el, "name", "Extras");
  await addItem(el, "Fried egg");

  expect(portionCell(el, 0).textContent!.trim()).toBe("1");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect("portion" in submitted[0]!.items[0]!).toBe(false);
});

it.each([
  ["a weighed product with decimals", KG],
  ["a whole-gram product", GRAM],
  ["a whole-millilitre product", MILLILITRE],
])("asks for %s's portion in the Portion column as soon as it is added", async (_what, unit) => {
  const { el, host } = await mount({
    products: [product({ unitId: unit.id, unit, unitPrice: "100.00" })],
  });
  const submitted = record(host);
  await type(el, "name", "Extras");
  await addItem(el, "Bacon");

  const portion = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion");
  expect(portion.closest("td")).toBe(portionCell(el, 0));
  expect(portion.required).toBe(true);
  expect(portion.value).toBe("");
  await click(el, "save");
  expect(submitted).toHaveLength(0);
  expect(portion.error).toBe(EMPTY_REQUIRED);

  await type(el, "item-0-portion", "2");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.items[0]!.portion).toBe("2");
});

it("marks the Portion heading required only while a row asks for a portion", async () => {
  const { el } = await mount({ value: addons, products: [eachBacon, eachEgg] });
  const heading = () =>
    [...el.shadowRoot!.querySelectorAll("thead th")].find(
      (th) => th.textContent!.trim().replaceAll("*", "").trim() === t("extras.portion"),
    )!;
  expect(heading().querySelector(".required")).toBeNull();

  el.products = [product({ unitId: MILLILITRE.id, unit: MILLILITRE }), eachEgg];
  await el.updateComplete;
  expect(heading().querySelector(".required")).not.toBeNull();
});

it("holds a mixed list's two kinds of row apart", async () => {
  const { el, host } = await mount({
    value: {
      ...addons,
      items: [
        { ...addons.items[0]!, portion: "250.000" },
        { ...addons.items[1]!, portion: "1.000" },
      ],
    },
    products: [product({ unitId: MILLILITRE.id, unit: MILLILITRE }), eachEgg],
  });
  const submitted = record(host);

  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion").value).toBe("250");
  expect(portionCell(el, 1).textContent!.trim()).toBe("1");
  expect(field(el, "item-1-portion")).toBeNull();
  expectSaveQuiet(el);
  await type(el, "kitchen-name", "XTR");
  await click(el, "save");
  expect(submitted[0]!.items.map((item) => item.portion)).toEqual(["250.000", undefined]);
  expect(submitted[0]!.items[0]!.price).toBe("2.00");
});

it("switches a row between an editable portion and a fixed 1 when its product's unit changes", async () => {
  const { el, host } = await mount({ products: [eachBacon] });
  const submitted = record(host);
  await type(el, "name", "Extras");
  await addItem(el, "Bacon");
  expect(portionCell(el, 0).textContent!.trim()).toBe("1");

  el.products = [product({ unitId: MILLILITRE.id, unit: MILLILITRE })];
  await el.updateComplete;
  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion").required).toBe(true);
  await click(el, "save");
  expect(submitted).toHaveLength(0);
  expect(errorOf(el, "item-0-portion")).toBe(EMPTY_REQUIRED);

  el.products = [eachBacon];
  await el.updateComplete;
  expect(field(el, "item-0-portion")).toBeNull();
  expect(portionCell(el, 0).textContent!.trim()).toBe("1");
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect("portion" in submitted[0]!.items[0]!).toBe(false);
});

it("shows the same Portion cells before a save and after the list is reopened with what the server returns, and saves them again", async () => {
  const { el, host } = await mount({
    products: [product({ unitId: MILLILITRE.id, unit: MILLILITRE }), eachEgg],
  });
  const submitted = record(host);
  await type(el, "name", "Extras");
  await addItem(el, "Fried egg");
  await addItem(el, "Bacon");
  await type(el, "item-1-portion", "250");
  const before = [
    portionCell(el, 0).textContent!.trim(),
    field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-1-portion").value,
  ];
  await click(el, "save");
  const sent = submitted[0]!;

  el.open = false;
  await el.updateComplete;
  el.value = {
    id: "55555555-5555-4555-8555-555555555555",
    ...sent,
    items: sent.items.map((item) => ({
      id: item.id!,
      productId: item.productId,
      maxQuantity: item.maxQuantity,
      preselected: item.preselected,
      price: item.price,
      portion: item.portion === undefined ? "1.000" : `${item.portion}.000`,
    })),
  } as ExtraList;
  el.open = true;
  await el.updateComplete;

  expect(before).toEqual(["1", "250"]);
  expect(portionCell(el, 0).textContent!.trim()).toBe("1");
  expect(field(el, "item-0-portion")).toBeNull();
  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-1-portion").value).toBe("250");

  expectSaveQuiet(el);
  await type(el, "kitchen-name", "XTR");
  await click(el, "save");
  expect(submitted).toHaveLength(2);
  const resent = submitted[1]!.items;
  expect(resent.map((item) => item.productId)).toEqual([EGG, BACON]);
  expect("portion" in resent[0]!, "the Each row sends no portion").toBe(false);
  expect(resent[1]!.portion).toBe("250.000");
});

/** A text's FIRST line box, however many lines it wraps to. */
function firstLine(node: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(node);
  return range.getClientRects()[0]!;
}

it.each([
  [1280, "light"],
  [1280, "dark"],
  [390, "light"],
  [390, "dark"],
] as const)(
  "draws the drag handle's icon within the first line of a tall row's product name at %ipx (%s)",
  async (frame, theme) => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(frame, 844);
    try {
      const { el } = await mountWidget<ExtraListForm>(
        "dashboard-extra-list-form",
        {
          open: true,
          languages,
          value: {
            ...addons,
            items: [{ ...addons.items[0]!, portion: "0.055" }, addons.items[1]!],
          },
          products: [
            product({
              name: "Smoked streaky bacon from the farm down the road, cut thick and fried until it is crisp at the edges",
              unitId: KG.id,
              unit: { ...KG, precision: 2 },
            }),
            products[1]!,
          ],
        },
        theme,
      );
      expect(el.parentElement!.getAttribute("data-theme")).toBe(theme);
      const row = el.shadowRoot!.querySelector<HTMLElement>(`tr[data-item="${BACON_ITEM}"]`)!;
      const name = row.querySelector('[data-test="item-0-product"]')!;
      const handle = row.querySelector<HTMLElement>(`[data-test="drag-${BACON_ITEM}"]`)!;
      const icon = handle.querySelector("wt-icon") ?? handle;
      const box = icon.getBoundingClientRect();
      const handleBox = handle.getBoundingClientRect();
      const nameLines = (() => {
        const range = document.createRange();
        range.selectNodeContents(name);
        return range.getClientRects().length;
      })();

      expect(window.innerWidth).toBe(frame);
      // Only a row taller than its handle can tell the first line from the row's middle.
      expect(row.getBoundingClientRect().height).toBeGreaterThan(handleBox.height * 1.5);
      expect(nameLines, "the name wraps").toBeGreaterThan(1);
      const line = firstLine(name);
      const iconMiddle = (box.top + box.bottom) / 2;
      // The middle, not the whole icon: line boxes differ by a pixel between machines' fonts.
      expect(
        iconMiddle >= line.top && iconMiddle <= line.bottom,
        JSON.stringify({ icon: box, line }),
      ).toBe(true);
      if (frame === 390) {
        for (const selector of ["wt-switch", "wt-button"] as const) {
          const control = row.querySelector(selector)!.getBoundingClientRect();
          const middle = (control.top + control.bottom) / 2;
          expect.soft(middle, selector).toBeGreaterThanOrEqual(line.top);
          expect.soft(middle, selector).toBeLessThanOrEqual(line.bottom);
        }
      }
      expect({ width: handleBox.width >= 44, height: handleBox.height >= 44 }).toEqual({
        width: true,
        height: true,
      });
    } finally {
      await page.viewport(width, height);
    }
  },
);

it("opens in the wide modal size on a desktop, for the items table", async () => {
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(1280, 844);
  try {
    const { el } = await mount({ value: addons });
    const dialog = el.shadowRoot!.querySelector("wt-modal")!.shadowRoot!.querySelector("dialog")!;
    // 64rem; at 1280px wide the side margins leave the window 1232px.
    expect(dialog.getBoundingClientRect().width).toBeCloseTo(1024, 0);
  } finally {
    await page.viewport(width, height);
  }
});

it("decimal input extra portion shows Spanish and submits the exact portion", async () => {
  setLocale("es");
  const { el, host } = await mount({
    products: [product({ unitId: KG.id, unit: KG, unitPrice: "100.00" })],
  });
  const submitted = record(host);
  await type(el, "name", "Extras");
  await addItem(el, "Bacon");
  const control = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion");
  await control.updateComplete;
  const native = control.shadowRoot!.querySelector("input")!;
  for (const separator of [".", ","]) {
    native.value = `0${separator}125`;
    native.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    await control.updateComplete;
    expect(native.value).toBe("0,125");
  }
  await click(el, "save");
  expect(submitted).toHaveLength(1);
  expect(submitted[0]!.items[0]!.portion).toBe("0.125");
});

it("leaves archived products out of the extras picker while keeping active products", async () => {
  const { el } = await mount({ products: [product({ active: false }), products[1]!] });
  const combobox = await openPicker(el);
  expect(combobox.options).toEqual([{ value: EGG, label: "Fried egg" }]);
  expect(
    [...combobox.shadowRoot!.querySelectorAll('[role="option"]')].map((row) =>
      row.textContent!.trim(),
    ),
  ).toEqual(["Fried egg"]);
});

it("shows the staff abbreviation on an extras item's portion when every translated field is blank", async () => {
  const { el } = await mount({
    value: addons,
    products: [
      product({
        unitId: "staff-unit",
        unit: {
          id: "staff-unit",
          staffName: "Staff tray",
          staffAbbreviation: "st",
          name: {},
          abbreviation: {},
          precision: 0,
        },
      }),
      product({ id: EGG, name: "Fried egg", unitPrice: "0.80", unitId: PORTION.id, unit: PORTION }),
    ],
  });
  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-portion").unit).toBe("st");
  expect(field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-0-price").unit).toBe("");
});

it("keeps its native dialog open through repeated Escape while busy without a coordinator", async () => {
  const { el, host } = await mount({ value: addons });
  const modal = el.shadowRoot!.querySelector("wt-modal")!;
  await modal.updateComplete;
  const field = el.shadowRoot!.querySelector("wt-input")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  input.focus();
  expect(field.shadowRoot!.activeElement).toBe(input);
  const cancelled = vi.fn();
  host.addEventListener("wt-cancel", cancelled);
  el.busy = true;
  await el.updateComplete;
  await modal.updateComplete;
  for (let press = 0; press < 2; press++) {
    await userEvent.keyboard("{Escape}");
    await closeReportsDelivered();
    expect(modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
  }
  expect(cancelled).not.toHaveBeenCalled();
  el.busy = false;
  await el.updateComplete;
  await modal.updateComplete;
  input.focus();
  const closed = new Promise((resolve) =>
    modal.addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.keyboard("{Escape}");
  await closed;
  expect(cancelled).toHaveBeenCalledOnce();
});

it.each(["en", "es"] as const)(
  "heads mixed Each and measured extras with Price in %s",
  async (locale) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mount({
        value: addons,
        products: [eachBacon, product({ id: EGG, unitId: KG.id, unit: KG })],
      });
      expect(el.shadowRoot!.querySelector("th:last-child")!.textContent!.trim()).toBe(
        locale === "en" ? "Price" : "Precio",
      );
      const price = field<HTMLElementTagNameMap["wt-price-input"]>(el, "item-1-price");
      await price.updateComplete;
      await expect
        .element(page.elementLocator(price.shadowRoot!.querySelector("input")!))
        .toHaveAccessibleName(locale === "en" ? "Price per portion" : "Precio por porción");
    } finally {
      setLocale(previous);
    }
  },
);

it("sends the reviewed translation with an inactive extras list", async () => {
  const { el, host } = await mount({
    value: { ...addons, active: false },
    api: {
      getContentTranslationTargets: nameTargets([addons], false),
    } as unknown as ExtraListForm["api"],
  });
  const submitted = record(host);
  disclosure(el).open = true;
  await disclosure(el).updateComplete;
  await editSecondName(el, "Pick a topping");
  await click(el, "save");
  expect(submitted).toMatchObject([
    {
      customerName: { es: "Pick a topping" },
      reviewedNames: {
        edits: [{ kind: "extra_list", id: addons.id, language: "es", text: "Pick a topping" }],
      },
    },
  ]);
});
