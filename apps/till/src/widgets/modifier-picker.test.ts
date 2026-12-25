import { page, userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatMoney, DEFAULT_HOME_ORDER } from "@waitron/shared";
import { WorkingOrderStore } from "../state/working-order.js";
import { productAsVariant } from "../state/order-line.js";
import {
  choiceSelected,
  cleanupWidgets,
  extraCount,
  lineNoteBox,
  stepPortionsTo,
  measured,
  mountWidget,
  pickerCancel,
  quantityButton,
} from "./test-helpers.js";
import "./menu-browser.js";
import { enterCount } from "./count-row.test-helpers.js";
import type { TillMenuBrowser } from "./menu-browser.js";
import {
  TillModifierPicker,
  type ModifierChangeDetail,
  type ModifierConfirmDetail,
} from "./modifier-picker.js";
import type { OfferedExtrasList, OfferedModifier } from "../api/client.js";
import { sellingValuesOf, type TillProduct, type TillZoneMenu } from "../api/menu-api.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import {
  currentContentLanguages,
  setContentLanguages,
  type WtInput,
  type WtTextarea,
} from "@waitron/ui";

/**
 * Every fixture below gives a list, a label and a picked product THREE DIFFERENT texts for their
 * three names (staff / customer / kitchen), so a surface reading the wrong one fails rather than
 * passing on a shared string (CLAUDE.md §3). The picker is a staff surface: it reads the plain
 * staff name everywhere.
 */
function offeredItem(
  productId: string,
  staff: string,
  price: string,
  maxQuantity: number | null = 1,
  preselected = false,
) {
  return {
    presentation: {
      name: staff,
      customerName: { es: `${staff} menu (es)`, en: `${staff} menu` },
      kitchenName: `${staff} KDS`,
      variantName: null,
      variantCustomerName: null,
      variantKitchenName: null,
    },
    portion: "1",
    unit: {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { en: "Each", es: "Each (es)", ca: "Each (ca)", eu: "Each (eu)", gl: "Each (gl)" },
      hardwareUnit: null,
      id: "00000000-0000-0000-0000-000000000001",
      abbreviation: { en: "ea", es: "pc", ca: "u", eu: "u", gl: "u" },
      precision: 0,
    },
    productId,
    name: staff,
    customerName: { es: `${staff} menu (es)`, en: `${staff} menu` },
    kitchenName: `${staff} KDS`,
    price,
    maxQuantity,
    preselected,
    addAllergens: null,
    suitableFor: [],
  };
}

/** "Cooking": one options list, two labels, "Medium" preselected by the offer. */
const cookedList: OfferedModifier = {
  kind: "options",
  id: "list-cooked",
  name: "Cooking",
  customerName: { es: "Cooking menu" },
  kitchenName: "Cooking KDS",
  defaultLabelId: "label-medium",
  labels: [
    {
      id: "label-rare",
      name: "Rare",
      customerName: { es: "Rare menu" },
      kitchenName: "Rare KDS",
      available: true,
    },
    {
      id: "label-medium",
      name: "Medium",
      customerName: { es: "Medium menu" },
      kitchenName: "Medium KDS",
      available: true,
    },
  ],
};

/** "Extras": optional, at most two picks in total; cheese may be taken three times. */
const extrasList: OfferedModifier = {
  kind: "extras",
  id: "list-extras",
  name: "Extras",
  customerName: { es: "Extras menu" },
  kitchenName: "Extras KDS",
  minPicks: 0,
  maxPicks: 2,
  items: [offeredItem("p-bacon", "Bacon", "1.50"), offeredItem("p-cheese", "Cheese", "1.00", 3)],
};

/** "Bread": exactly one pick required — the "choose your bread" case. */
const breadList: OfferedModifier = {
  kind: "extras",
  id: "list-bread",
  name: "Bread",
  customerName: { es: "Bread menu" },
  kitchenName: "Bread KDS",
  minPicks: 1,
  maxPicks: 1,
  items: [offeredItem("p-white", "White", "0.00"), offeredItem("p-rye", "Rye", "0.50")],
};

// The browser matches a product to its menu by its offer: every harness mounts one product at a
// time, so they can share one.
const base = {
  menuItemId: "offer-dish",
  pricingUnit: "each" as const,
  category: null,
  allergens: null,
};

// A plain product with nothing offered — the common tap, which must ring up straight away.
const coffee: TillProduct = {
  ...base,
  id: "cafe",
  name: "Coffee",
  customerName: { es: "Coffee menu" },
  unitPrice: "1.50",
};

// A weight product — the kg-keypad path, which the picker must never intercept.
const resume: TillProduct = {
  ...base,
  id: "resume",
  name: "Ham",
  customerName: { es: "Ham menu" },
  pricingUnit: "weight",
  unitPrice: "10.00",
};

// A burger offering its lists in this order: extras, then the options list. The picker must draw
// them in exactly that order — it is the product's own attachment order and nothing re-sorts it.
const burger: TillProduct = {
  ...base,
  id: "burger",
  name: "Burger",
  customerName: { es: "Burger menu" },
  unitPrice: "8.00",
  offeredModifiers: [extrasList, cookedList],
};

// A dish whose one list REQUIRES a pick.
const sandwich: TillProduct = {
  ...base,
  id: "sandwich",
  name: "Sandwich",
  customerName: { es: "Sandwich menu" },
  unitPrice: "5.00",
  offeredModifiers: [breadList],
};

/** The size the runner started at — a test that resizes the iframe hands it back here. */
const viewport = { width: window.innerWidth, height: window.innerHeight };

afterEach(async () => {
  await page.viewport(viewport.width, viewport.height);
  cleanupWidgets();
  if (vi.isMockFunction(history.pushState)) vi.mocked(history.pushState).mockRestore();
  if (vi.isMockFunction(history.replaceState)) vi.mocked(history.replaceState).mockRestore();
});

/** The menu browser offering `product` alone, the way a till mounts it. */
async function mountBrowser(product: TillProduct, store: WorkingOrderStore) {
  const menu: TillZoneMenu = {
    id: "menu",
    name: "Menu",
    isDefault: true,
    orderable: true,
    endedPeriodName: null,
    audience: "customer",
    versionId: "v1",
    structure: {
      members: [{ kind: "product", menuItemId: product.menuItemId!, productId: product.id }],
    },
    home: {
      shortcuts: [],
      order: DEFAULT_HOME_ORDER,
    },
  };
  return mountWidget<TillMenuBrowser>("till-menu-browser", { menu, products: [product], store });
}

function pickerOf(grid: TillMenuBrowser): TillModifierPicker | null {
  return grid.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker");
}

/** Tap the tile whose accessible text contains `name`. */
function tapTile(grid: TillMenuBrowser, name: string): void {
  const tile = [...grid.shadowRoot!.querySelectorAll("wt-button")].find((b) =>
    b.textContent?.includes(name),
  );
  if (tile === undefined) throw new Error(`no tile for ${name}`);
  (tile as HTMLElement).click();
}

/** The Add (confirm) button inside the picker. */
function addButton(picker: TillModifierPicker): HTMLElement & { disabled: boolean } {
  return picker.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(".confirm")!;
}

type Choice = HTMLElement & { disabled: boolean };

/** An extras item's tile, or null when it is drawn as a counted row with a stepper instead. */
function pickBox(picker: TillModifierPicker, listId: string, productId: string): Choice | null {
  const choice = picker.shadowRoot!.querySelector<Choice>(`#pick-${listId}-${productId}`);
  return choice?.matches("wt-choice-tile") ? choice : null;
}

/** A label's tile inside an options list. */
function labelRadio(picker: TillModifierPicker, listId: string, labelId: string): Choice {
  return picker.shadowRoot!.querySelector<Choice>(`#label-${listId}-${labelId}`)!;
}

function stepButton(
  picker: TillModifierPicker,
  listId: string,
  productId: string,
  step: -1 | 1,
): Choice | null {
  const stepper = picker.shadowRoot!.querySelector(`#pick-${listId}-${productId} wt-stepper`);
  return stepper ? quantityButton(stepper, step) : null;
}

const incButton = (picker: TillModifierPicker, listId: string, productId: string) =>
  stepButton(picker, listId, productId, 1);
const decButton = (picker: TillModifierPicker, listId: string, productId: string) =>
  stepButton(picker, listId, productId, -1);

function stepCount(picker: TillModifierPicker, listId: string, productId: string): string {
  return String(extraCount(picker, `pick-${listId}-${productId}`));
}

/** Asks for one more past a disabled +: the stepper's own refusal is bypassed, so what holds the
 * count is the picker's handler. */
function forceStep(picker: TillModifierPicker, listId: string, productId: string): void {
  const stepper = picker.shadowRoot!.querySelector<HTMLElement & { value: number }>(
    `#pick-${listId}-${productId} wt-stepper`,
  )!;
  stepper.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: stepper.value + 1 },
      bubbles: true,
      composed: true,
    }),
  );
}

/** The words the picker shows, with each tile's label and hint, which a tile draws in its own
 * shadow root. */
function shownText(picker: TillModifierPicker): string {
  const tiles = [
    ...picker.shadowRoot!.querySelectorAll<HTMLElement & { label: string; hint: string }>(
      "wt-choice-tile",
    ),
  ];
  return [
    picker.shadowRoot!.textContent,
    ...tiles.map((tile) => `${tile.label} ${tile.hint}`),
  ].join(" ");
}

/** The amount one pick of the first counted extra supplies, on the small line under its name. */
const portionShown = (picker: TillModifierPicker) =>
  picker.shadowRoot!.querySelector(".counted-choice-label .choice-portion")!.textContent!.trim();

/** An unsent row opened with no choices made. */
async function openedRow(product: TillProduct) {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product,
    initialSelections: {},
    lineDetails: true,
  });
  return el;
}

/** The fields a sent dish's change window holds. */
async function inlineFields(product: TillProduct) {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product,
    initialSelections: {},
    lineDetails: true,
    inline: true,
  });
  return el;
}

/** Open the picker over a product via the grid, returning the mounted picker. */
async function openPicker(product: TillProduct, tile: string, store: WorkingOrderStore) {
  const { el } = await mountBrowser(product, store);
  tapTile(el, tile);
  await el.updateComplete;
  const picker = pickerOf(el)!;
  await picker.updateComplete;
  return { el, picker };
}

describe("till-modifier-picker", () => {
  it("labels a portioned extra with its staff abbreviation when customer maps are empty", async () => {
    const portioned = {
      ...extrasList,
      maxPicks: null,
      items: [
        {
          ...offeredItem("p-ham", "Ham", "5.00", 3),
          portion: "0.050",
          unit: {
            id: "unit-kg",
            staffName: "Staff mass",
            staffAbbreviation: "staff-kg",
            name: {},
            abbreviation: {},
            precision: 3,
            hardwareUnit: null,
          },
        },
      ],
    } satisfies OfferedModifier;
    const { picker } = await openPicker(
      { ...burger, offeredModifiers: [portioned] },
      "Burger",
      new WorkingOrderStore(),
    );
    expect(picker.shadowRoot!.querySelector(".counted-choice-name")!.textContent!.trim()).toBe(
      "Ham",
    );
    expect(portionShown(picker)).toBe("0.050 staff-kg");
    expect(picker.shadowRoot!.querySelector(".counted-choice-hint")!.textContent!.trim()).toBe(
      `+${formatMoney("5.00", currentLocale())}`,
    );
  });

  it("shows the exact amount and unit supplied by a priced extra pick", async () => {
    const portioned = {
      ...extrasList,
      maxPicks: null,
      items: [
        {
          ...offeredItem("p-ham", "Ham", "5.00", 3),
          portion: "0.050",
          unit: {
            staffName: "Staff unit",
            staffAbbreviation: "su",
            id: "unit-kg",
            name: { en: "Kilogram" },
            abbreviation: { en: "kg", es: "kg" },
            precision: 3,
            hardwareUnit: "kg",
          },
        },
      ],
    } satisfies OfferedModifier;
    const { picker } = await openPicker(
      { ...burger, offeredModifiers: [portioned] },
      "Burger",
      new WorkingOrderStore(),
    );

    expect(picker.shadowRoot!.querySelector(".counted-choice-name")!.textContent!.trim()).toBe(
      "Ham",
    );
    expect(portionShown(picker)).toBe("50 g");
    expect(picker.shadowRoot!.querySelector(".counted-choice-hint")!.textContent!.trim()).toBe(
      `+${formatMoney("5.00", currentLocale())}`,
    );
  });

  for (const [locale, expected] of [
    ["es-ES", "1,00 pt"],
    ["en-GB", "1.00 srv"],
  ] as const)
    it(`writes a portion with the ${locale} decimal mark`, async () => {
      const prior = currentLocale();
      const priorLanguages = currentContentLanguages();
      setLocale(locale);
      setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] });
      try {
        const portioned = {
          ...extrasList,
          maxPicks: null,
          items: [
            {
              ...offeredItem("p-salad", "Salad", "5.00", 3),
              portion: "1.00",
              unit: {
                id: "unit-serving",
                staffName: "Serving",
                staffAbbreviation: "sv",
                name: { es: "Serving (es)", en: "Serving" },
                abbreviation: { es: "pt", en: "srv" },
                precision: 2,
                hardwareUnit: null,
              },
            },
          ],
        } satisfies OfferedModifier;
        const { picker } = await openPicker(
          { ...burger, offeredModifiers: [portioned] },
          "Burger",
          new WorkingOrderStore(),
        );
        expect(picker.shadowRoot!.querySelector(".counted-choice-name")!.textContent!.trim()).toBe(
          "Salad",
        );
        expect(portionShown(picker)).toBe(expected);
      } finally {
        cleanupWidgets();
        setContentLanguages(priorLanguages);
        setLocale(prior);
      }
    });

  it("registers as a custom element", () => {
    expect(customElements.get("till-modifier-picker")).toBe(TillModifierPicker);
  });

  it("rings up a product that offers nothing straight away, opening no picker", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountBrowser(coffee, store);
    tapTile(el, "Coffee");
    await el.updateComplete;
    expect(store.lines).toEqual([{ product: coffee, quantity: "1" }]);
    expect(pickerOf(el)).toBeNull();
  });

  it("never intercepts a weight product (the kg-keypad path is unchanged)", async () => {
    const store = new WorkingOrderStore();
    const seen: TillProduct[] = [];
    store.on("product-selected", (p) => seen.push(p as TillProduct));
    const { el } = await mountBrowser({ ...resume, offeredModifiers: [extrasList] }, store);
    tapTile(el, "Ham");
    await el.updateComplete;
    expect(seen).toHaveLength(1);
    expect(store.lines).toHaveLength(0);
    expect(pickerOf(el)).toBeNull();
  });

  it("draws the inline fields' choices as tiles, each group named by its heading and rule", async () => {
    const picker = await inlineFields(burger);
    const root = picker.shadowRoot!;
    expect(root.querySelectorAll("input")).toHaveLength(0);
    expect(
      [...root.querySelectorAll('[role="group"]')].map((group) => group.getAttribute("aria-label")),
    ).toEqual(["Extras, Choose up to 2", "Cooking, Choose one"]);
    expect(pickBox(picker, "list-extras", "p-bacon")!.localName).toBe("wt-choice-tile");
    expect(labelRadio(picker, "list-cooked", "label-rare").localName).toBe("wt-choice-tile");
    expect(incButton(picker, "list-extras", "p-cheese")).not.toBeNull();
  });

  it("draws the dish's lists in the order they are offered, by their STAFF names", async () => {
    const { picker } = await openPicker(burger, "Burger", new WorkingOrderStore());
    const headings = [...picker.shadowRoot!.querySelectorAll(".choice-heading-name")].map((l) =>
      l.textContent!.trim(),
    );
    expect(headings).toEqual(["Extras", "Cooking"]);
    expect(picker.shadowRoot!.querySelector(".minimum-picks")).toBeNull();
    // The staff wording, never the diner's or the cook's.
    expect(shownText(picker)).toContain("Bacon");
    expect(shownText(picker)).not.toContain("Bacon menu");
    expect(shownText(picker)).not.toContain("Bacon KDS");
    expect(shownText(picker)).not.toContain("Cooking menu");
  });

  it("prices each offered item at the price the offer resolved", async () => {
    const { picker } = await openPicker(burger, "Burger", new WorkingOrderStore());
    expect(shownText(picker)).toContain(formatMoney("1.50", currentLocale()));
    expect(shownText(picker)).toContain(formatMoney("1.00", currentLocale()));
  });

  it("gives a once-only item a tile and a repeatable item a stepper", async () => {
    const { picker } = await openPicker(burger, "Burger", new WorkingOrderStore());
    expect(pickBox(picker, "list-extras", "p-bacon")!.localName).toBe("wt-choice-tile");
    expect(incButton(picker, "list-extras", "p-bacon")).toBeNull();
    expect(pickBox(picker, "list-extras", "p-cheese")).toBeNull();
    expect(incButton(picker, "list-extras", "p-cheese")).not.toBeNull();
    expect(stepCount(picker, "list-extras", "p-cheese")).toBe("0");
    expect(decButton(picker, "list-extras", "p-cheese")!.disabled).toBe(true);
  });

  it("keeps Add blocked when the last bread cannot meet the minimum", async () => {
    const list = {
      ...breadList,
      minPicks: 2,
      maxPicks: 2,
      items: [{ ...breadList.items[0]!, maxQuantity: 1 }],
    };
    const { picker } = await openPicker(
      { ...sandwich, offeredModifiers: [list] },
      "Sandwich",
      new WorkingOrderStore(),
    );
    expect(addButton(picker).disabled).toBe(true);
  });

  it("marks both missing lists on Add and clears each as it is filled", async () => {
    const store = new WorkingOrderStore();
    const { picker } = await openPicker(
      { ...sandwich, offeredModifiers: [breadList, { ...extrasList, minPicks: 2 }, cookedList] },
      "Sandwich",
      store,
    );
    expect(picker.shadowRoot!.querySelector('[role="group"]')!.getAttribute("aria-label")).toBe(
      "Bread, Choose one",
    );
    const root = picker.shadowRoot!;
    const errors = () =>
      [...root.querySelectorAll('[aria-invalid="true"]')].map((group) =>
        root.getElementById(group.getAttribute("aria-describedby")!)!.textContent!.trim(),
      );
    expect(errors()).toEqual([]);
    expect(addButton(picker).disabled).toBe(false);
    addButton(picker).click();
    await picker.updateComplete;
    expect(store.lines).toHaveLength(0);
    expect(errors()).toEqual(["Bread — choose one.", "Extras — choose 2."]);
    await expect.poll(() => root.activeElement).toBe(root.querySelector(".choice-group"));
    expect(addButton(picker).disabled).toBe(true);
    pickBox(picker, "list-bread", "p-white")!.click();
    await picker.updateComplete;
    expect(errors()).toEqual(["Extras — choose 2."]);
    incButton(picker, "list-extras", "p-cheese")!.click();
    await picker.updateComplete;
    expect(addButton(picker).disabled).toBe(true);
    incButton(picker, "list-extras", "p-cheese")!.click();
    await picker.updateComplete;
    expect(addButton(picker).disabled).toBe(false);
    expect(errors()).toEqual([]);
    expect(choiceSelected(labelRadio(picker, "list-cooked", "label-medium")!)).toBe(true);
    addButton(picker).click();
    await picker.updateComplete;
    expect(store.lines).toHaveLength(1);
  });

  it.each([
    ["en-GB", 1, "Bread, Choose 1 to 2"],
    ["es-ES", 2, "Bread, Elige 2"],
  ] as const)(
    "names the minimum in the group's rule in %s, with no line under it, until %i picks",
    async (locale, minimum, message) => {
      const prior = currentLocale();
      setLocale(locale);
      try {
        const { picker } = await openPicker(
          { ...sandwich, offeredModifiers: [{ ...breadList, minPicks: minimum, maxPicks: 2 }] },
          "Sandwich",
          new WorkingOrderStore(),
        );
        const group = picker.shadowRoot!.querySelector('[role="group"]')!;
        const hint = () => group.querySelector(".error");
        expect(hint()).toBeNull();
        expect(group.getAttribute("aria-label")).toBe(message);
        expect(addButton(picker).disabled).toBe(false);
        pickBox(picker, "list-bread", "p-white")!.click();
        await picker.updateComplete;
        if (minimum === 2) {
          expect(hint()).toBeNull();
          expect(group.getAttribute("aria-label")).toBe(message);
          expect(addButton(picker).disabled).toBe(false);
          pickBox(picker, "list-bread", "p-rye")!.click();
          await picker.updateComplete;
        }
        expect(hint()).toBeNull();
        expect(group.getAttribute("aria-label")).toBe(message);
        expect(addButton(picker).disabled).toBe(false);
      } finally {
        setLocale(prior);
      }
    },
  );

  it.each([390, 1024])(
    "draws the inline fields' tiles two to a row with an 8 px gap, each row as wide as their count field, at %i",
    async (width) => {
      await page.viewport(width, 768);
      const picker = await inlineFields(burger);
      await measured();
      const root = picker.shadowRoot!;
      const field = root.querySelector('[name="quantity"]')!.getBoundingClientRect();
      const choices = [...root.querySelectorAll<HTMLElement>(".choice-tiles > *")];
      expect(choices.map((choice) => choice.id)).toEqual([
        "pick-list-extras-p-bacon",
        "pick-list-extras-p-cheese",
        "label-list-cooked-label-rare",
        "label-list-cooked-label-medium",
      ]);
      expect(pickBox(picker, "list-extras", "p-bacon")).toBe(choices[0]);
      const rows = new Map<number, DOMRect[]>();
      for (const choice of choices) {
        const box = choice.getBoundingClientRect();
        rows.set(Math.round(box.top), [...(rows.get(Math.round(box.top)) ?? []), box]);
        expect(choice.scrollWidth).toBeLessThanOrEqual(choice.clientWidth);
        if (choice.localName !== "wt-choice-tile")
          expect(Math.abs(box.right - field.right)).toBeLessThanOrEqual(1);
      }
      expect(choices[3]!.getBoundingClientRect().top).toBeCloseTo(
        choices[2]!.getBoundingClientRect().top,
        0,
      );
      for (const row of rows.values()) {
        expect(row.length).toBeLessThanOrEqual(2);
        expect(Math.abs(row[0]!.left - field.left)).toBeLessThanOrEqual(1);
        if (row.length === 2) {
          expect(Math.abs(row[1]!.right - field.right)).toBeLessThanOrEqual(1);
          expect(row[1]!.left - row[0]!.right).toBeCloseTo(8, 0);
        }
      }
    },
  );

  it("caps a list at maxPicks on the summed count", async () => {
    const { picker } = await openPicker(burger, "Burger", new WorkingOrderStore());
    incButton(picker, "list-extras", "p-cheese")!.click();
    incButton(picker, "list-extras", "p-cheese")!.click();
    await picker.updateComplete;
    expect(stepCount(picker, "list-extras", "p-cheese")).toBe("2");
    // Two of the list's allowance of two are taken: its own `+` and the untaken box both close.
    expect(incButton(picker, "list-extras", "p-cheese")!.disabled).toBe(true);
    expect(pickBox(picker, "list-extras", "p-bacon")!.disabled).toBe(true);
    // A click on a disabled `wt-button` still reaches the handler (the host takes it), so the cap
    // has to hold in the step itself, not only in Add's guard.
    forceStep(picker, "list-extras", "p-cheese");
    await picker.updateComplete;
    expect(stepCount(picker, "list-extras", "p-cheese")).toBe("2");
  });

  it("caps one item at its own maxQuantity below the list's allowance", async () => {
    const roomy: TillProduct = {
      ...burger,
      offeredModifiers: [{ ...extrasList, maxPicks: null }],
    };
    const { picker } = await openPicker(roomy, "Burger", new WorkingOrderStore());
    for (let i = 0; i < 3; i += 1) incButton(picker, "list-extras", "p-cheese")!.click();
    await picker.updateComplete;
    expect(stepCount(picker, "list-extras", "p-cheese")).toBe("3");
    expect(incButton(picker, "list-extras", "p-cheese")!.disabled).toBe(true);
    // An uncapped list leaves every other item takeable.
    expect(pickBox(picker, "list-extras", "p-bacon")!.disabled).toBe(false);
  });

  it("lets an uncapped item increase past three while respecting the list maximum", async () => {
    const offered = offeredItem("p-cheese", "Cheese", "1.00", null);
    const roomy: TillProduct = {
      ...burger,
      offeredModifiers: [{ ...extrasList, maxPicks: 5, items: [offered] }],
    };
    const { picker } = await openPicker(roomy, "Burger", new WorkingOrderStore());
    for (let i = 0; i < 5; i += 1) incButton(picker, "list-extras", "p-cheese")!.click();
    await picker.updateComplete;
    expect(stepCount(picker, "list-extras", "p-cheese")).toBe("5");
    expect(incButton(picker, "list-extras", "p-cheese")!.disabled).toBe(true);
  });

  it("starts a preselected item picked once", async () => {
    const preselected: TillProduct = {
      ...burger,
      offeredModifiers: [
        {
          ...extrasList,
          items: [
            offeredItem("p-bacon", "Bacon", "1.50", 1, true),
            offeredItem("p-cheese", "Cheese", "1.00", 3, true),
          ],
        },
      ],
    };
    const { picker } = await openPicker(preselected, "Burger", new WorkingOrderStore());
    expect(choiceSelected(pickBox(picker, "list-extras", "p-bacon")!)).toBe(true);
    expect(stepCount(picker, "list-extras", "p-cheese")).toBe("1");
  });

  it("preselects an options list's default label and requires exactly one", async () => {
    const { picker } = await openPicker(burger, "Burger", new WorkingOrderStore());
    expect(choiceSelected(labelRadio(picker, "list-cooked", "label-medium")!)).toBe(true);
    expect(choiceSelected(labelRadio(picker, "list-cooked", "label-rare")!)).toBe(false);
    expect(addButton(picker).disabled).toBe(false);
    labelRadio(picker, "list-cooked", "label-rare").click();
    await picker.updateComplete;
    expect(choiceSelected(labelRadio(picker, "list-cooked", "label-rare")!)).toBe(true);
    expect(choiceSelected(labelRadio(picker, "list-cooked", "label-medium")!)).toBe(false);
  });

  it("asks for an unanswered option on Add", async () => {
    const undecided: TillProduct = {
      ...burger,
      offeredModifiers: [{ ...cookedList, defaultLabelId: null }],
    };
    const store = new WorkingOrderStore();
    const { picker } = await openPicker(undecided, "Burger", store);
    for (const label of ["label-rare", "label-medium"])
      expect(choiceSelected(labelRadio(picker, "list-cooked", label))).toBe(false);
    expect(addButton(picker).disabled).toBe(false);
    addButton(picker).click();
    await picker.updateComplete;
    const group = picker.shadowRoot!.querySelector(".choice-group")!;
    await expect.poll(() => picker.shadowRoot!.activeElement).toBe(group);
    expect(group.querySelector(".error")?.textContent).toContain("Cooking — choose one");
    expect(addButton(picker).disabled).toBe(true);
    expect(store.lines).toHaveLength(0);
    labelRadio(picker, "list-cooked", "label-rare").click();
    await picker.updateComplete;
    expect(addButton(picker).disabled).toBe(false);
    addButton(picker).click();
    await picker.updateComplete;
    expect(store.lines.map((line) => line.options)).toEqual([
      [{ listId: "list-cooked", labelId: "label-rare" }],
    ]);
  });

  it("says so, and blocks Add, when an options list offers no label at all", async () => {
    const empty: TillProduct = {
      ...burger,
      offeredModifiers: [{ ...cookedList, defaultLabelId: null, labels: [] }],
    };
    const { picker } = await openPicker(empty, "Burger", new WorkingOrderStore());
    expect(addButton(picker).disabled).toBe(true);
    expect(picker.shadowRoot!.querySelector('[role="alert"]')!.textContent).toContain("Cooking");
  });

  it("sums the dish and every pick into the running price", async () => {
    const roomy: TillProduct = {
      ...burger,
      offeredModifiers: [{ ...extrasList, maxPicks: null }, cookedList],
    };
    const { picker } = await openPicker(roomy, "Burger", new WorkingOrderStore());
    expect(picker.shadowRoot!.textContent).toContain(formatMoney("8.00", currentLocale()));
    pickBox(picker, "list-extras", "p-bacon")!.click();
    await picker.updateComplete;
    expect(picker.shadowRoot!.textContent).toContain(formatMoney("9.50", currentLocale()));
    // A pick taken twice is priced twice; the options answer above it adds nothing.
    incButton(picker, "list-extras", "p-cheese")!.click();
    incButton(picker, "list-extras", "p-cheese")!.click();
    await picker.updateComplete;
    expect(picker.shadowRoot!.textContent).toContain(formatMoney("11.50", currentLocale()));
  });

  it("rings the dish with its picks and its answers on Add, then closes", async () => {
    const store = new WorkingOrderStore();
    const push = vi.spyOn(history, "pushState");
    // An uncapped list, so three picks in total are allowed and the emitted order can be read.
    const roomy: TillProduct = {
      ...burger,
      offeredModifiers: [{ ...extrasList, maxPicks: null }, cookedList],
    };
    const { el, picker } = await openPicker(roomy, "Burger", store);
    pickBox(picker, "list-extras", "p-bacon")!.click();
    incButton(picker, "list-extras", "p-cheese")!.click();
    incButton(picker, "list-extras", "p-cheese")!.click();
    labelRadio(picker, "list-cooked", "label-rare").click();
    await picker.updateComplete;
    addButton(picker).click();
    await el.updateComplete;

    const line = store.lines[0]!;
    expect(line.product).toBe(roomy);
    expect(line.extras).toEqual([
      { listId: "list-extras", productId: "p-bacon", name: "Bacon", price: "1.50", quantity: 1 },
      { listId: "list-extras", productId: "p-cheese", name: "Cheese", price: "1.00", quantity: 2 },
    ]);
    expect(line.options).toEqual([{ listId: "list-cooked", labelId: "label-rare" }]);
    expect(line.optionSnapshots).toEqual([
      {
        listId: "list-cooked",
        listName: { es: "Cooking" },
        listCustomerName: { es: "Cooking menu" },
        listKitchenName: "Cooking KDS",
        labelName: { es: "Rare" },
        labelCustomerName: { es: "Rare menu" },
        labelKitchenName: "Rare KDS",
      },
    ]);
    expect(pickerOf(el)).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("leaves a list the operator answered nothing on off the line entirely", async () => {
    const store = new WorkingOrderStore();
    const optional: TillProduct = { ...burger, offeredModifiers: [extrasList] };
    const { el, picker } = await openPicker(optional, "Burger", store);
    addButton(picker).click();
    await el.updateComplete;
    expect(store.lines).toEqual([{ product: optional, quantity: "1" }]);
  });

  it("unticking a pick removes it from the running price and from the line", async () => {
    const store = new WorkingOrderStore();
    const { el, picker } = await openPicker(burger, "Burger", store);
    pickBox(picker, "list-extras", "p-bacon")!.click();
    await picker.updateComplete;
    expect(picker.shadowRoot!.textContent).toContain(formatMoney("9.50", currentLocale()));
    pickBox(picker, "list-extras", "p-bacon")!.click();
    await picker.updateComplete;
    expect(picker.shadowRoot!.textContent).toContain(formatMoney("8.00", currentLocale()));
    addButton(picker).click();
    await el.updateComplete;
    expect(store.lines[0]!.extras).toBeUndefined();
  });

  it("steps a pick back to zero and deselects it", async () => {
    const store = new WorkingOrderStore();
    const { el, picker } = await openPicker(burger, "Burger", store);
    incButton(picker, "list-extras", "p-cheese")!.click();
    await picker.updateComplete;
    decButton(picker, "list-extras", "p-cheese")!.click();
    await picker.updateComplete;
    expect(stepCount(picker, "list-extras", "p-cheese")).toBe("0");
    addButton(picker).click();
    await el.updateComplete;
    expect(store.lines[0]!.extras).toBeUndefined();
  });

  it("counts the same product picked off two lists separately", async () => {
    const store = new WorkingOrderStore();
    const twice: TillProduct = {
      ...burger,
      offeredModifiers: [
        extrasList,
        { ...breadList, minPicks: 0, items: [offeredItem("p-bacon", "Bacon", "2.00")] },
      ],
    };
    const { el, picker } = await openPicker(twice, "Burger", store);
    pickBox(picker, "list-extras", "p-bacon")!.click();
    pickBox(picker, "list-bread", "p-bacon")!.click();
    await picker.updateComplete;
    addButton(picker).click();
    await el.updateComplete;
    expect(store.lines[0]!.extras).toEqual([
      { listId: "list-extras", productId: "p-bacon", name: "Bacon", price: "1.50", quantity: 1 },
      { listId: "list-bread", productId: "p-bacon", name: "Bacon", price: "2.00", quantity: 1 },
    ]);
  });

  it("refuses to confirm while a required list is unsatisfied (the guard)", async () => {
    const store = new WorkingOrderStore();
    const { el, picker } = await openPicker(sandwich, "Sandwich", store);
    addButton(picker).click();
    await el.updateComplete;
    expect(store.lines).toHaveLength(0);
    expect(pickerOf(el)).not.toBeNull();
  });

  it("closes without ringing when cancelled", async () => {
    const store = new WorkingOrderStore();
    const { el, picker } = await openPicker(burger, "Burger", store);
    pickerCancel(picker).click();
    await el.updateComplete;
    expect(pickerOf(el)).toBeNull();
    expect(store.lines).toHaveLength(0);
  });

  describe("reopening a line's answers", () => {
    it("seeds the picker from the line's own answers, not from the offer's defaults", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: burger,
        initialSelections: {
          extras: [
            {
              listId: "list-extras",
              productId: "p-cheese",
              name: "Cheese",
              price: "1.00",
              quantity: 2,
            },
          ],
          options: [{ listId: "list-cooked", labelId: "label-rare" }],
        },
      });
      expect(stepCount(el, "list-extras", "p-cheese")).toBe("2");
      expect(choiceSelected(pickBox(el, "list-extras", "p-bacon")!)).toBe(false);
      expect(choiceSelected(labelRadio(el, "list-cooked", "label-rare")!)).toBe(true);
      expect(choiceSelected(labelRadio(el, "list-cooked", "label-medium")!)).toBe(false);
    });

    it("does not re-apply a default over a draft that deliberately picked nothing", async () => {
      const preselected: TillProduct = {
        ...burger,
        offeredModifiers: [
          { ...extrasList, items: [offeredItem("p-bacon", "Bacon", "1.50", 1, true)] },
        ],
      };
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: preselected,
        initialSelections: { extras: [] },
      });
      expect(choiceSelected(pickBox(el, "list-extras", "p-bacon")!)).toBe(false);
    });

    it("seeds once: a re-set product does not reset what the operator has already picked", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: burger,
      });
      incButton(el, "list-extras", "p-cheese")!.click();
      await el.updateComplete;
      expect(stepCount(el, "list-extras", "p-cheese")).toBe("1");
      el.product = structuredClone(burger);
      await el.updateComplete;
      expect(stepCount(el, "list-extras", "p-cheese")).toBe("1");
    });

    it.each(["Add", "Done"])(
      "asks on %s instead of replacing a stale answer with the new default",
      async (action) => {
        const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
          product: { ...burger, offeredModifiers: [cookedList] },
          ...(action === "Done"
            ? {
                lineDetails: true,
                removeDraft: { disabled: false, run: vi.fn() },
                initialSelections: {
                  options: [{ listId: cookedList.id, labelId: "label-medium" }],
                },
              }
            : {}),
        });
        expect(addButton(el).disabled).toBe(false);
        el.product = {
          ...burger,
          offeredModifiers: [
            {
              ...cookedList,
              defaultLabelId: "label-other",
              labels: [
                {
                  id: "label-other",
                  name: "Well done",
                  customerName: { es: "Well done menu" },
                  kitchenName: "Well done KDS",
                  available: true,
                },
              ],
            },
          ],
        };
        await el.updateComplete;
        expect(addButton(el).disabled).toBe(false);
        expect(choiceSelected(labelRadio(el, "list-cooked", "label-other")!)).toBe(false);
        const sent = vi.fn();
        el.addEventListener("wt-modifier-confirm", sent);
        addButton(el).click();
        expect(sent).not.toHaveBeenCalled();
        const group = el.shadowRoot!.querySelector(".choice-group")!;
        await expect.poll(() => el.shadowRoot!.activeElement).toBe(group);
        expect(group.querySelector(".error")?.textContent).toContain("Cooking — choose one");
        expect(addButton(el).disabled).toBe(true);
        expect(el.isConnected).toBe(true);
      },
    );

    it("blocks Add when a seeded pick is no longer offered, rather than dropping it silently", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: burger,
        initialSelections: {
          extras: [
            {
              listId: "list-extras",
              productId: "p-gone",
              name: "Gone",
              price: "1.00",
              quantity: 1,
            },
          ],
          options: [{ listId: "list-cooked", labelId: "label-rare" }],
        },
      });
      expect(addButton(el).disabled).toBe(true);
      expect(el.shadowRoot!.querySelector('[role="alert"]')).not.toBeNull();
    });
  });

  describe("variants", () => {
    const wine = (id: string, unitPrice: string, available = true) => ({
      id,
      name: `${id} staff`,
      customerName: { en: `${id} menu`, es: `${id} menu (es)` },
      kitchenName: `${id} KDS`,
      unitPrice,
      available,
      // Every selling value differs from the parent's (`coffee`'s), so a chosen product that kept
      // the parent's fails the pick tests below.
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "unit-litre",
        name: { es: "litro" },
        abbreviation: { es: "l" },
        precision: 3,
        hardwareUnit: null,
      },
      pricingUnit: "weight" as const,
      category: `${id} category`,
      allergens: { sulphites: {} },
      diet: { vegan: "yes" as const, vegetarian: "yes" as const, contains: [] },
      dietOverride: { vegan: "yes" as const },
      dietaryDeclarations: ["vegan"],
      courseId: `${id} course`,
    });
    // The parent's price is 4.00: "125 ml" is dearer, "Wine 100" cheaper, "Wine 150" the same.
    const wineProduct: TillProduct = {
      ...coffee,
      name: "House wine",
      unitPrice: "4.00",
      menuItemId: "offer-wine",
      variants: [wine("Wine 100", "3.50", false), wine("125 ml", "5.50"), wine("Wine 150", "4.00")],
    };

    const radios = (picker: TillModifierPicker) => [
      ...picker.shadowRoot!.querySelectorAll<Choice>('wt-choice-tile[id^="variant-"]'),
    ];
    const tiles = (picker: TillModifierPicker) =>
      radios(picker) as (Choice & { label: string; hint: string })[];

    async function enterAmount(picker: TillModifierPicker) {
      picker
        .shadowRoot!.querySelector('[name="quantity"]')!
        .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "0.15" } }));
      await picker.updateComplete;
    }

    it("reopens on a line's variant no longer available, and saves only once another is chosen", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: productAsVariant(wineProduct, wineProduct.variants![0]!),
        quantity: "1",
        lineDetails: true,
        initialSelections: {},
      });
      const [gone, glass] = radios(el);
      expect([choiceSelected(gone!), gone!.disabled]).toEqual([true, true]);
      el.shadowRoot!.querySelector('[name="quantity"]')!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "2" } }),
      );
      await el.updateComplete;
      expect(choiceSelected(gone!)).toBe(true);
      expect(addButton(el).disabled).toBe(true);
      glass!.click();
      await el.updateComplete;
      expect(addButton(el).disabled).toBe(false);
    });

    it("lists the variants only, never the parent, by their STAFF names", async () => {
      const { picker } = await openPicker(wineProduct, "House wine", new WorkingOrderStore());
      expect(radios(picker).map((radio) => radio.id)).toEqual([
        "variant-Wine 100",
        "variant-125 ml",
        "variant-Wine 150",
      ]);
      const text = [
        picker.shadowRoot!.querySelector('[role="group"]')!.textContent!,
        ...tiles(picker).map((tile) => tile.label),
      ].join(" ");
      expect(text).toContain("125 ml staff");
      expect(text).not.toContain("125 ml menu (es)");
      expect(text).not.toContain("House wine");
    });

    it("preselects the first available variant in variant order, so Add is enabled at once", async () => {
      const store = new WorkingOrderStore();
      const { el, picker } = await openPicker(wineProduct, "House wine", store);
      expect(radios(picker).map((radio) => choiceSelected(radio))).toEqual([false, true, false]);
      expect(addButton(picker).disabled).toBe(false);
      await enterAmount(picker);
      addButton(picker).click();
      await el.updateComplete;
      expect(store.lines[0]!.product).toMatchObject({
        name: "House wine",
        variantId: "125 ml",
        variantName: "125 ml staff",
        variantCustomerName: { en: "125 ml menu", es: "125 ml menu (es)" },
        variantKitchenName: "125 ml KDS",
        unitPrice: "5.50",
      });
    });

    it("shows an unavailable variant disabled", async () => {
      const { picker } = await openPicker(wineProduct, "House wine", new WorkingOrderStore());
      expect(radios(picker).map((radio) => radio.disabled)).toEqual([true, false, false]);
    });

    it("shows each variant as its name and full price only, whether dearer, cheaper or equal to its parent", async () => {
      const { picker } = await openPicker(wineProduct, "House wine", new WorkingOrderStore());
      const rows = tiles(picker).map((tile) =>
        `${tile.label} ${tile.hint} ${tile.textContent}`.replace(/\s+/g, " ").trim(),
      );
      expect(rows).toEqual([
        `Wine 100 staff ${formatMoney("3.50", currentLocale())}/l`,
        `125 ml staff ${formatMoney("5.50", currentLocale())}/l`,
        `Wine 150 staff ${formatMoney("4.00", currentLocale())}/l`,
      ]);
    });

    it("uses the chosen size's menu for extras and options", async () => {
      const store = new WorkingOrderStore();
      const lunch = {
        ...burger,
        menuItemId: "lunch",
        offeredModifiers: [
          { ...extrasList, items: [offeredItem("p-bacon", "Bacon", "0.50")] },
          cookedList,
        ],
      };
      const small = {
        ...sellingValuesOf(burger),
        id: "small",
        name: "Small",
        unitPrice: "5.00",
        available: true,
      };
      const { el, picker } = await openPicker(
        {
          ...burger,
          offeredModifiers: [extrasList],
          variants: [
            small,
            { ...small, id: "large", name: "Large", unitPrice: "9.00", sizeOffer: lunch },
          ],
        },
        "Burger",
        store,
      );
      radios(picker)[1]!.click();
      await picker.updateComplete;
      pickBox(picker, "list-extras", "p-bacon")!.click();
      await picker.updateComplete;
      addButton(picker).click();
      await el.updateComplete;
      expect(store.lines).toMatchObject([
        {
          product: { menuItemId: "lunch", variantId: "large" },
          extras: [{ productId: "p-bacon", price: "0.50" }],
          options: [{ listId: "list-cooked", labelId: "label-medium" }],
        },
      ]);
    });

    it("rings the chosen variant's price after another is picked", async () => {
      const store = new WorkingOrderStore();
      const { el, picker } = await openPicker(wineProduct, "House wine", store);
      radios(picker)[2]!.click();
      await picker.updateComplete;
      await enterAmount(picker);
      addButton(picker).click();
      await el.updateComplete;
      expect(store.lines[0]!.product).toMatchObject({ variantId: "Wine 150", unitPrice: "4.00" });
    });

    it("sells the chosen variant under its own unit, VAT, course, allergens and diet, not the parent's", async () => {
      const store = new WorkingOrderStore();
      const { el, picker } = await openPicker(wineProduct, "House wine", store);
      await enterAmount(picker);
      addButton(picker).click();
      await el.updateComplete;
      const chosen = wineProduct.variants![1]!;
      expect(store.lines[0]!.product).toMatchObject({
        id: "cafe",
        variantId: "125 ml",
        unit: chosen.unit,
        pricingUnit: "weight",
        category: "125 ml category",
        allergens: { sulphites: {} },
        diet: chosen.diet,
        dietOverride: chosen.dietOverride,
        dietaryDeclarations: ["vegan"],
        courseId: "125 ml course",
      });
    });
  });

  describe("what blocks Add reads as more than body copy", () => {
    /** Computed style of the first element matching `selector` inside the picker. */
    function styleOf(picker: TillModifierPicker, selector: string): CSSStyleDeclaration {
      return getComputedStyle(picker.shadowRoot!.querySelector<HTMLElement>(selector)!);
    }

    it("sets the per-list counter apart from the bold capital group name beside it", async () => {
      const { picker } = await openPicker(burger, "Burger", new WorkingOrderStore());
      const counter = styleOf(picker, ".choice-heading-rule");
      const name = styleOf(picker, ".choice-heading-name");
      expect(counter.textTransform).toBe("none");
      expect(name.textTransform).toBe("uppercase");
      expect(Number(counter.fontWeight)).toBeLessThan(Number(name.fontWeight));
      // A paragraph with no rule of its own keeps the user agent's 1em margins, which is also the
      // only em-derived spacing this file would carry.
      expect(counter.marginTop).toBe("0px");
    });

    it("fades an unavailable variant's tile", async () => {
      const wineVariant = (id: string, available: boolean) => ({
        ...sellingValuesOf(coffee),
        id,
        name: id,
        unitPrice: "4.00",
        available,
      });
      const winePicker = await openedRow({
        ...coffee,
        name: "House wine",
        variants: [wineVariant("Sold out", false), wineVariant("Open", true)],
      });
      const [soldOut, open] = [
        ...winePicker.shadowRoot!.querySelectorAll<Choice>('[id^="variant-"]'),
      ];
      expect([soldOut!.disabled, open!.disabled]).toEqual([true, false]);
      const faded = (tile: Element) =>
        getComputedStyle(tile.shadowRoot!.querySelector("button")!).opacity;
      expect(faded(soldOut!)).not.toBe(faded(open!));
    });

    it("moves a one-pick list's choice in the inline fields rather than shutting the others off", async () => {
      const picker = await inlineFields(sandwich);
      pickBox(picker, "list-bread", "p-white")!.click();
      await picker.updateComplete;
      const [white, rye] = [
        pickBox(picker, "list-bread", "p-white")!,
        pickBox(picker, "list-bread", "p-rye")!,
      ];
      expect(rye.disabled).toBe(false);
      rye.click();
      await picker.updateComplete;
      expect([choiceSelected(white), choiceSelected(rye)]).toEqual([false, true]);
    });

    it("marks an options list with nothing to choose as a refusal, not as prose", async () => {
      const empty: TillProduct = {
        ...burger,
        offeredModifiers: [extrasList, { ...cookedList, defaultLabelId: null, labels: [] }],
      };
      const reads = (picker: TillModifierPicker) => {
        const refusal = styleOf(picker, '[role="alert"]');
        const rule = styleOf(picker, ".choice-heading-rule");
        expect(refusal.color).not.toBe(rule.color);
        expect(Number(refusal.fontWeight)).toBeGreaterThan(Number(rule.fontWeight));
      };
      reads(await inlineFields(empty));
      cleanupWidgets();
      const { picker: panel } = await openPicker(empty, "Burger", new WorkingOrderStore());
      expect(addButton(panel).disabled).toBe(true);
      reads(panel);
    });

    it("marks a pick the dish no longer offers as a refusal, not as prose", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: burger,
        initialSelections: {
          extras: [
            {
              listId: "list-extras",
              productId: "p-gone",
              name: "Gone",
              price: "1.00",
              quantity: 1,
            },
          ],
          options: [{ listId: "list-cooked", labelId: "label-rare" }],
        },
      });
      expect(addButton(el).disabled).toBe(true);
      const alert = styleOf(el, '[role="alert"]');
      const rule = styleOf(el, ".choice-heading-rule");
      expect(alert.color).not.toBe(rule.color);
      expect(Number(alert.fontWeight)).toBeGreaterThan(Number(rule.fontWeight));
    });
  });

  describe("reaching the actions", () => {
    /** A dish with the lists a real burger carries — six extras and four cooking points. Its body is
     * taller than a phone screen, which is the case the actions have to survive. */
    const loadedBurger: TillProduct = {
      ...burger,
      offeredModifiers: [
        {
          ...(extrasList as OfferedModifier & { kind: "extras" }),
          items: [
            offeredItem("p-bacon", "Bacon", "1.50"),
            offeredItem("p-cheese", "Cheese", "1.00", 3),
            offeredItem("p-egg", "Egg", "1.20"),
            offeredItem("p-onion", "Caramelised onion", "0.80"),
            offeredItem("p-jalapeno", "Jalapenos", "0.60"),
            offeredItem("p-avocado", "Avocado", "1.80"),
          ],
          maxPicks: 6,
        },
        {
          ...(cookedList as OfferedModifier & { kind: "options" }),
          labels: [
            ...(cookedList as OfferedModifier & { kind: "options" }).labels,
            {
              id: "label-well",
              name: "Well done",
              customerName: { es: "Well done menu" },
              kitchenName: "Well done KDS",
              available: true,
            },
            {
              id: "label-blue",
              name: "Blue",
              customerName: { es: "Blue menu" },
              kitchenName: "Blue KDS",
              available: true,
            },
          ],
        },
      ],
    };

    /** Both viewports are measured with `page.viewport`, which resizes the iframe the components
     * actually render in; `commands.setViewportSize` resizes the outer page and leaves the iframe
     * at its default, so a width claim taken through it measures nothing (testing-guide.md). Each
     * case reads `window.innerWidth` back before it asserts anything about a layout. */
    it.each([
      [390, 844],
      [1024, 768],
    ])("keeps the close and Add on screen at %ix%i", async (width, height) => {
      await page.viewport(width, height);
      const { picker } = await openPicker(loadedBurger, "Burger", new WorkingOrderStore());
      expect(window.innerWidth).toBe(width);
      expect(window.innerHeight).toBe(height);
      const confirm = addButton(picker).getBoundingClientRect();
      const cancel = pickerCancel(picker).getBoundingClientRect();
      expect(confirm.bottom).toBeLessThanOrEqual(height);
      expect(cancel.bottom).toBeLessThanOrEqual(height);
      expect(cancel.top).toBeGreaterThanOrEqual(0);
      expect(confirm.top).toBeGreaterThanOrEqual(0);
    });
  });

  describe("per-line note", () => {
    /** The note's own textarea; null only when there is no note field at all. */
    function noteBox(picker: TillModifierPicker): HTMLTextAreaElement | HTMLInputElement | null {
      const field = picker.shadowRoot!.querySelector('[data-test="line-note"]');
      if (field === null) return null;
      const box = field.shadowRoot?.querySelector<HTMLTextAreaElement | HTMLInputElement>(
        "textarea, input",
      );
      if (!box) throw new Error("the note field is on screen but has not drawn its textarea");
      return box;
    }

    it("shows a note textarea for every product the picker opens over", async () => {
      const { picker } = await openPicker(burger, "Burger", new WorkingOrderStore());
      expect(noteBox(picker)).not.toBeNull();
      expect(noteBox(picker)!.maxLength).toBe(200);
    });

    it("takes the note in the dashed kitchen-note field, capped at the server's 200 characters", async () => {
      const { picker } = await openPicker(burger, "Burger", new WorkingOrderStore());
      const field = picker.shadowRoot!.querySelector<WtInput>('wt-input[data-test="line-note"]');
      expect(field).not.toBeNull();
      expect(field!.name).toBe("note");
      expect(field!.label).toBe(t("line.note.kitchen"));
      expect(field!.placeholder).toBe(t("line.note.kitchen"));
      expect(field!.maxlength).toBe(200);
    });

    it("carries the typed note on Add (through to the rung line)", async () => {
      const store = new WorkingOrderStore();
      const { el, picker } = await openPicker(burger, "Burger", store);
      const note = noteBox(picker)!;
      note.value = "well seasoned, no butter";
      note.dispatchEvent(new Event("input"));
      await picker.updateComplete;
      addButton(picker).click();
      await el.updateComplete;
      expect(store.lines[0]!.note).toBe("well seasoned, no butter");
    });

    it("keeps the note out of a reopen unless asked to edit it", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: burger,
        initialSelections: { extras: [], options: [], note: "no salt" },
      });
      expect(noteBox(el)).toBeNull();
    });

    it("shows and seeds the line's note on a reopen that edits it, and carries the edited note", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: burger,
        initialSelections: {
          extras: [],
          options: [{ listId: "list-cooked", labelId: "label-rare" }],
          note: "no salt",
        },
        withNote: true,
      });
      expect(noteBox(el)!.value).toBe("no salt");
      let detail: ModifierConfirmDetail | undefined;
      el.addEventListener("wt-modifier-confirm", (e) => (detail = (e as CustomEvent).detail));
      const note = noteBox(el)!;
      note.value = "no salt, well done";
      note.dispatchEvent(new Event("input"));
      await el.updateComplete;
      addButton(el).click();
      expect(detail!.note).toBe("no salt, well done");
    });

    it("folds a whitespace-only note to nothing (not chosen)", async () => {
      const store = new WorkingOrderStore();
      const optional: TillProduct = { ...burger, offeredModifiers: [extrasList] };
      const { el, picker } = await openPicker(optional, "Burger", store);
      const note = noteBox(picker)!;
      note.value = "   ";
      note.dispatchEvent(new Event("input"));
      await picker.updateComplete;
      addButton(picker).click();
      await el.updateComplete;
      expect(store.lines).toEqual([{ product: optional, quantity: "1" }]);
    });
  });

  describe("inline mode", () => {
    /** A line of two Burgers, cooked medium, cheese once and a note: what a Sent row's window edits. */
    const edited = {
      product: burger,
      quantity: "2",
      lineDetails: true,
      withNote: true,
      initialSelections: {
        extras: [
          {
            listId: "list-extras",
            productId: "p-cheese",
            name: "Cheese",
            price: "1.00",
            quantity: 1,
          },
        ],
        options: [{ listId: "list-cooked", labelId: "label-medium" }],
        note: "no salt",
      },
    };
    function reports(picker: TillModifierPicker): ModifierChangeDetail[] {
      const seen: ModifierChangeDetail[] = [];
      picker.addEventListener("wt-modifier-change", (event) =>
        seen.push((event as CustomEvent<ModifierChangeDetail>).detail),
      );
      return seen;
    }
    async function makeEdits(picker: TillModifierPicker) {
      if (picker.inline) await enterCount(picker.shadowRoot!.querySelector("wt-count-row")!, "3");
      else await stepPortionsTo(picker, 3);
      incButton(picker, "list-extras", "p-cheese")!.click();
      labelRadio(picker, "list-cooked", "label-rare").click();
      const field = picker.shadowRoot!.querySelector<WtTextarea>('[data-test="line-note"]')!;
      await field.updateComplete;
      const box = lineNoteBox(picker);
      box.value = "no salt, well done";
      box.dispatchEvent(new Event("input"));
      await picker.updateComplete;
    }

    it("draws only its fields: no panel, no actions, no variants or course", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        ...edited,
        product: {
          ...burger,
          variants: [
            {
              ...sellingValuesOf(burger),
              id: "big",
              name: "Big",
              unitPrice: "9.00",
              available: true,
            },
          ],
        },
        inline: true,
      });
      const root = el.shadowRoot!;
      expect(root.querySelector("wt-dialog")).toBeNull();
      expect(root.querySelector(".confirm")).toBeNull();
      expect(root.querySelector(".cancel")).toBeNull();
      expect(root.querySelector('[id^="variant-"]')).toBeNull();
      expect(root.querySelector('wt-combobox[name="course"]')).toBeNull();
      expect(root.querySelector('wt-count-row[name="quantity"]')).not.toBeNull();
      expect(labelRadio(el, "list-cooked", "label-rare")).not.toBeNull();
      expect(stepCount(el, "list-extras", "p-cheese")).toBe("1");
      expect(root.querySelector('[data-test="line-note"]')).not.toBeNull();
    });

    it("tells its host when the draft changes, and when it is back where it opened", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        ...edited,
        inline: true,
      });
      const seen = reports(el);
      labelRadio(el, "list-cooked", "label-rare").click();
      await el.updateComplete;
      expect(seen.at(-1)).toMatchObject({ changed: true, savable: true });
      labelRadio(el, "list-cooked", "label-medium").click();
      await el.updateComplete;
      expect(seen.at(-1)).toMatchObject({ changed: false, savable: false });
      const count = seen.length;
      el.requestUpdate();
      await el.updateComplete;
      expect(seen, "an update that changes nothing reports nothing").toHaveLength(count);
    });

    it("reports a note's typing only when it moves whether the draft changed", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        ...edited,
        inline: true,
      });
      const seen = reports(el);
      const field = el.shadowRoot!.querySelector<WtTextarea>('[data-test="line-note"]')!;
      await field.updateComplete;
      const box = field.shadowRoot!.querySelector("textarea")!;
      for (const value of ["no salt,", "no salt, w", "no salt, we"]) {
        box.value = value;
        box.dispatchEvent(new Event("input"));
        await el.updateComplete;
      }
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ changed: true, savable: true });
    });

    it("reports the count and extras a confirm would send, as they move", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        ...edited,
        inline: true,
      });
      const seen = reports(el);
      incButton(el, "list-extras", "p-cheese")!.click();
      await el.updateComplete;
      expect(seen.at(-1)).toMatchObject({
        quantity: "2",
        extras: [{ listId: "list-extras", productId: "p-cheese", quantity: 2 }],
      });
      await enterCount(el.shadowRoot!.querySelector("wt-count-row")!, "3");
      await el.updateComplete;
      expect(seen.at(-1)).toMatchObject({ quantity: "3" });
    });

    it("allows one attempt before blocking an unanswered required list", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: sandwich,
        quantity: "1",
        lineDetails: true,
        withNote: true,
        initialSelections: {},
        inline: true,
      });
      const seen = reports(el);
      await enterCount(el.shadowRoot!.querySelector("wt-count-row")!, "2");
      await el.updateComplete;
      expect(seen.at(-1)).toMatchObject({ changed: true, savable: true });
      el.confirm();
      await el.updateComplete;
      expect(seen.at(-1)).toMatchObject({ changed: true, savable: false });
      pickBox(el, "list-bread", "p-white")!.click();
      await el.updateComplete;
      expect(seen.at(-1)).toMatchObject({ changed: true, savable: true });
    });

    it("is not savable while disabled, and savable again once enabled", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        ...edited,
        inline: true,
      });
      const seen = reports(el);
      labelRadio(el, "list-cooked", "label-rare").click();
      await el.updateComplete;
      expect(seen.at(-1)).toMatchObject({ changed: true, savable: true });
      el.disabled = true;
      await el.updateComplete;
      expect(seen.at(-1)).toMatchObject({ changed: true, savable: false });
      el.disabled = false;
      await el.updateComplete;
      expect(seen.at(-1)).toMatchObject({ changed: true, savable: true });
    });

    it("confirms with the detail the panel's Save gives for the same edits", async () => {
      const panelPicker = (
        await mountWidget<TillModifierPicker>("till-modifier-picker", { ...edited })
      ).el;
      await makeEdits(panelPicker);
      let fromPanel: ModifierConfirmDetail | undefined;
      panelPicker.addEventListener(
        "wt-modifier-confirm",
        (e) => (fromPanel = (e as CustomEvent<ModifierConfirmDetail>).detail),
      );
      addButton(panelPicker).click();
      cleanupWidgets();
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        ...edited,
        inline: true,
      });
      const seen = reports(el);
      await makeEdits(el);
      let fromInline: ModifierConfirmDetail | undefined;
      el.addEventListener(
        "wt-modifier-confirm",
        (e) => (fromInline = (e as CustomEvent<ModifierConfirmDetail>).detail),
      );
      el.confirm();
      await el.updateComplete;
      expect(fromPanel).toMatchObject({ quantity: "3", note: "no salt, well done" });
      expect(fromInline).toEqual(fromPanel);
      expect({ quantity: seen.at(-2)!.quantity, extras: seen.at(-2)!.extras }).toEqual({
        quantity: fromPanel!.quantity,
        extras: fromPanel!.extras,
      });
      expect(seen.at(-1), "a saved draft is the new baseline").toMatchObject({
        changed: false,
        savable: false,
      });
    });

    it("keeps the draft changed when its host refuses the confirm", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        ...edited,
        inline: true,
      });
      const seen = reports(el);
      labelRadio(el, "list-cooked", "label-rare").click();
      await el.updateComplete;
      el.addEventListener("wt-modifier-confirm", (event) => event.preventDefault());
      el.confirm();
      await el.updateComplete;
      expect(seen.at(-1)).toMatchObject({ changed: true, savable: true });
    });

    it("shows a bad quantity only once confirmed, then reports it unsavable", async () => {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        ...edited,
        inline: true,
      });
      const seen = reports(el);
      const field = el.shadowRoot!.querySelector("wt-count-row")!;
      await enterCount(field, "0");
      await el.updateComplete;
      expect(field.error).toBe("");
      expect(seen.at(-1)).toMatchObject({ changed: true, savable: true });
      const sent: ModifierConfirmDetail[] = [];
      el.addEventListener("wt-modifier-confirm", (e) =>
        sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
      );
      el.confirm();
      await el.updateComplete;
      expect(sent).toEqual([]);
      expect(field.error).toBe(t("line.quantity_invalid"));
      expect(seen.at(-1)).toMatchObject({ changed: true, savable: false });
    });
  });

  it.each([390, 1280])(
    "says a quantity refusal under the field alone, with no line above the actions, and focuses it at %i",
    async (width) => {
      await page.viewport(width, 844);
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: burger,
        quantity: "1.5",
        lineDetails: true,
        initialSelections: { options: [{ listId: "list-cooked", labelId: "label-medium" }] },
      });
      const field = el.shadowRoot!.querySelector<HTMLElement & { error: string }>(
        'wt-input[name="quantity"]',
      )!;
      field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "0" } }));
      await el.updateComplete;
      expect(el.shadowRoot!.activeElement).not.toBe(field);
      await userEvent.click(addButton(el));
      await expect.poll(() => field.error).toBe(t("line.quantity_invalid"));
      await expect.poll(() => el.shadowRoot!.activeElement).toBe(field);
      expect(el.shadowRoot!.querySelector(".form-message")).toBeNull();
    },
  );

  it("offers no extras list on a dish weighed on a scale or sold in a unit with decimals", async () => {
    // The server refuses extras on such a dish (`extras.unsupported_product`); its options list stays.
    const litre: TillProduct = {
      ...burger,
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "unit-l",
        name: { en: "litre" },
        abbreviation: { en: "l" },
        precision: 3,
        hardwareUnit: null,
      },
    };
    for (const product of [litre, { ...resume, offeredModifiers: burger.offeredModifiers }]) {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", { product });
      expect(labelRadio(el, "list-cooked", "label-rare")).not.toBeNull();
      expect(el.shadowRoot!.querySelector('[id^="pick-list-extras-"]')).toBeNull();
      cleanupWidgets();
    }
  });
});

describe("an extra's declared allergens, before it is picked", () => {
  /** The burger's extras list with `bacon` and `cheese` replaced by the given declarations. */
  function burgerDeclaring(
    bacon: Partial<OfferedExtrasList["items"][number]>,
    cheese: Partial<OfferedExtrasList["items"][number]> = {},
  ): TillProduct {
    const extras = extrasList as OfferedExtrasList;
    const [baconItem, cheeseItem] = extras.items;
    return {
      ...burger,
      offeredModifiers: [
        {
          ...extras,
          items: [
            { ...baconItem!, ...bacon },
            { ...cheeseItem!, ...cheese },
          ],
        },
        cookedList,
      ],
    };
  }

  function chips(picker: TillModifierPicker, productId: string): string[] {
    return [
      ...picker.shadowRoot!.querySelectorAll(
        `[data-test="pick-list-extras-${productId}-allergens"] .allergen-chip`,
      ),
    ].map((chip) => chip.textContent!.trim());
  }

  it("shows a tile extra's allergen inside its label, and in the tile's name", async () => {
    const product = burgerDeclaring({ addAllergens: { milk: {} } });
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", { product });
    const box = pickBox(el, "list-extras", "p-bacon")!;
    expect(choiceSelected(box)).toBe(false);
    expect(chips(el, "p-bacon")).toEqual(["Milk"]);
    expect(box.querySelector('[data-test="pick-list-extras-p-bacon-allergens"]')).not.toBeNull();
    await expect.element(page.getByRole("button", { name: /Bacon.*Milk/ })).toBeInTheDocument();
  });

  it("shows every allergen a stepper extra declares, sorted", async () => {
    const product = burgerDeclaring({}, { addAllergens: { nuts: {}, milk: {} } });
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", { product });
    expect(pickBox(el, "list-extras", "p-cheese")).toBeNull();
    expect(stepCount(el, "list-extras", "p-cheese")).toBe("0");
    expect(chips(el, "p-cheese")).toEqual(["Milk", "Nuts"]);
  });

  it("adds nothing to the row of an extra whose allergens nobody entered", async () => {
    const product = burgerDeclaring({ addAllergens: null });
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", { product });
    const row = pickBox(el, "list-extras", "p-bacon")! as Choice & { label: string; hint: string };
    expect(`${row.label} ${row.hint} ${row.textContent}`.replace(/\s+/g, " ").trim()).toBe(
      `Bacon +${formatMoney("1.50", currentLocale())} 1 ea`,
    );
  });

  it("draws the allergen but no diet badge for an extra suitable for vegans", async () => {
    const product = burgerDeclaring({ addAllergens: { milk: {} }, suitableFor: ["vegan"] });
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", { product });
    expect(chips(el, "p-bacon")).toEqual(["Milk"]);
    expect(el.shadowRoot!.querySelector("[data-diet]")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain(t("diet.vegan"));
  });

  for (const theme of ["light", "dark"] as const)
    it(`fits the longest Spanish allergen name at phone width (${theme})`, async () => {
      const prior = currentLocale();
      setLocale("es-ES");
      await page.viewport(390, 844);
      try {
        const product = burgerDeclaring(
          { addAllergens: { sulphites: {} } },
          { addAllergens: { sulphites: {} } },
        );
        const { el } = await mountWidget<TillModifierPicker>(
          "till-modifier-picker",
          { product },
          theme,
        );
        expect(chips(el, "p-bacon")).toEqual(["Dióxido de azufre y sulfitos"]);
        expect(chips(el, "p-cheese")).toEqual(["Dióxido de azufre y sulfitos"]);
        const modal = el.shadowRoot!.querySelector("wt-dialog")!;
        await modal.updateComplete;
        const dialog = modal.shadowRoot!.querySelector("dialog")!;
        expect(dialog.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
        expect(dialog.getBoundingClientRect().right).toBeLessThanOrEqual(390);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
        for (const chip of el.shadowRoot!.querySelectorAll(".allergen-chip"))
          expect(chip.getBoundingClientRect().right).toBeLessThanOrEqual(
            dialog.getBoundingClientRect().right,
          );
        await page.screenshot({
          element: dialog,
          path: `__screenshots__/a1517-5-extra-allergens/es-ES-${theme}-390.png`,
        });
      } finally {
        cleanupWidgets();
        setLocale(prior);
      }
    });
});
