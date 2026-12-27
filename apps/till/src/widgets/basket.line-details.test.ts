import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { userEvent } from "vitest/browser";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import { WorkingOrderStore, type OrderLine } from "../state/working-order.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { sellingValuesOf, type TillProduct } from "../api/menu-api.js";
import { productAsVariant } from "../state/order-line.js";
import { decimal, formatMoney, PORTIONS_AT_ONCE } from "@waitron/shared";
import { productUnit } from "./product-name.js";
import type { WtStepper } from "@waitron/ui";
import type { WtInput } from "@waitron/ui";
import type { ModifierConfirmDetail, TillModifierPicker } from "./modifier-picker.js";
import { dish as listedDish } from "../screens/till-table-order-screen.sent-prices.test-helpers.js";
import { TillBasket, type StoredLines } from "./basket.js";
import { TillCounterScreen } from "../screens/till-counter-screen.js";
import { ham } from "../screens/till-table-order-screen.test-helpers.js";
import { offeredExtra } from "../../test/dish-options.js";
import type { HeldOrder } from "../api/orders-api.js";
import { basketLinesOf } from "../state/held-order.js";
import {
  choiceSelected,
  cleanupWidgets,
  expectButtonsNamed,
  expectRingInside,
  extraCount,
  extraStepButton,
  mountWidget,
  pickerCancel,
  quantityButton,
  recordedGroups,
} from "./test-helpers.js";

const dish: TillProduct = {
  id: "soup",
  menuItemId: "offer-soup",
  name: "Staff soup",
  customerName: { en: "Customer soup" },
  unitPrice: "5.00",
  pricingUnit: "each",
  category: null,
  allergens: { nuts: { kinds: ["walnuts"] } },
  dietaryDeclarations: ["vegan"],
};
afterEach(cleanupWidgets);

async function opening() {
  const store = new WorkingOrderStore();
  store.addProduct({ ...dish, id: "other", menuItemId: "offer-other", name: "Other dish" }, "1");
  store.addProduct(dish, "2", { note: "No salt" });
  const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true });
  return { store, el, line: store.lines[1]! };
}
const noteField = '[data-test="line-note"]';
const portions = (picker: TillModifierPicker) =>
  picker.shadowRoot!.querySelector<WtStepper>(".dish-options-foot wt-stepper");
const pickerOf = (el: TillBasket) =>
  el.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker");

it("keeps the details open on a line of a store the basket was handed when that store changes", async () => {
  const { el } = await opening();
  const handed = new WorkingOrderStore();
  handed.addProduct(dish, "1");
  el.store = handed;
  await el.updateComplete;
  el.openLineDetails(handed.lines[0]!);
  await el.updateComplete;
  expect(pickerOf(el)).not.toBeNull();
  handed.sending = false;
  await el.updateComplete;
  expect(pickerOf(el)).not.toBeNull();
});

it("closes the details when the basket is handed another store, and does not reopen them on the way back", async () => {
  const { el, store, line } = await opening();
  el.openLineDetails(line);
  await el.updateComplete;
  expect(pickerOf(el)).not.toBeNull();
  el.store = new WorkingOrderStore();
  await el.updateComplete;
  el.store = store;
  await el.updateComplete;
  expect(pickerOf(el)).toBeNull();
});

it("A738 extra and note removal stage the same panel without changing the line", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(
    {
      ...dish,
      offeredModifiers: [
        {
          kind: "extras",
          id: "sides",
          name: "Sides",
          customerName: null,
          kitchenName: null,
          minPicks: 1,
          maxPicks: 2,
          items: [
            {
              presentation: {
                name: "Staff cheese",
                customerName: null,
                kitchenName: null,
                variantName: null,
                variantCustomerName: null,
                variantKitchenName: null,
              },
              productId: "cheese",
              name: "Staff cheese",
              customerName: null,
              kitchenName: null,
              portion: "1",
              unit: {
                id: EACH_UNIT_ID,
                staffName: "Staff unit",
                staffAbbreviation: "su",
                name: { en: "Each" },
                abbreviation: { en: "ea" },
                precision: 0,
                hardwareUnit: null,
              },
              price: "0.50",
              maxQuantity: 2,
              preselected: false,
              addAllergens: { milk: {} },
              suitableFor: ["vegetarian"],
            },
          ],
        },
      ],
    },
    "2",
    {
      note: "No salt",
      extras: [
        {
          listId: "sides",
          productId: "cheese",
          name: "Staff cheese",
          price: "0.50",
          quantity: 1,
        },
      ],
    },
  );
  const { el } = await mountWidget<TillBasket>("till-basket", {
    store,
    lineDetails: true,
    allowPickRemoval: true,
    makeAtStations: [
      { id: "bar", name: "Bar" },
      { id: "kitchen", name: "Kitchen" },
    ] as TillBasket["makeAtStations"],
  });
  expect(el.shadowRoot!.querySelector("[data-make-at]")).toBeNull();
  expectButtonsNamed(el.shadowRoot!.querySelector(".entry")!, [
    `${t("basket.decrease")} Staff soup`,
    `${t("basket.increase")} Staff soup`,
    `${t("line.options.button")} · Staff soup`,
    `${t("action.remove")} Staff soup`,
    "No salt",
    `${t("action.remove")} ${t("line.note.kitchen")}`,
    `${t("action.remove")} Staff cheese`,
  ]);
  expect(el.shadowRoot!.querySelector(".note-toggle")).toBeNull();
  const remove = el.shadowRoot!.querySelector<HTMLElement>("[data-remove-extra]");
  expect(remove).not.toBeNull();
  await userEvent.click(remove!);
  await el.updateComplete;
  const picker = pickerOf(el)!;
  await picker.updateComplete;
  expect(store.lines[0]!.extras).toHaveLength(1);
  expect(extraCount(picker, "pick-sides-cheese")).toBe(0);
  const save = picker.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(".confirm")!;
  expect(save.disabled).toBe(false);
  await userEvent.click(save);
  await picker.updateComplete;
  expect(save.disabled).toBe(true);
  expect(picker.shadowRoot!.querySelector(".choice-group .error")).not.toBeNull();
  expect(store.lines[0]!.extras).toHaveLength(1);
  await userEvent.click(pickerCancel(picker));
  await el.updateComplete;
  expect(store.lines[0]!.extras).toHaveLength(1);
  const noteRemove = el.shadowRoot!.querySelector<HTMLElement>("[data-remove-note]");
  expect(noteRemove).not.toBeNull();
  await userEvent.click(noteRemove!);
  await el.updateComplete;
  const notePicker = pickerOf(el)!;
  await notePicker.updateComplete;
  expect(notePicker.shadowRoot!.querySelector<WtInput>(noteField)!.value).toBe("");
  expect(store.lines[0]!.note).toBe("No salt");
  await userEvent.click(notePicker.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
  expect(store.lines[0]!.note).toBeUndefined();
  expect(store.lines[0]!.extras?.[0]?.name).toBe("Staff cheese");
});

it("shows the whole keyboard focus ring on a dish's and an extra's ×, inside its tap area", async () => {
  const store = new WorkingOrderStore();
  const extra = { listId: "sides", productId: "cheese", name: "Staff cheese", price: "0.50" };
  store.addProduct(dish, "1", { extras: [{ ...extra, quantity: 1 }] });
  const { el } = await mountWidget<TillBasket>("till-basket", {
    store,
    lineDetails: true,
    allowPickRemoval: true,
  });
  const crosses = [...el.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.remove")];
  expect(crosses.map((cross) => cross.getAttribute("aria-label"))).toEqual([
    `${t("action.remove")} Staff soup`,
    `${t("action.remove")} Staff cheese`,
  ]);
  for (const cross of crosses) await expectRingInside(cross);
});

it.each(["info", "hold", "double click", "note"])(
  "A738 opens the same plain-dish row's panel from %s after a sibling is removed",
  async (entry) => {
    const { store, el, line } = await opening();
    store.removeLine(0);
    await el.updateComplete;
    const row = el.shadowRoot!.querySelector<HTMLElement>(".line")!;
    if (entry === "info")
      await userEvent.click(row.querySelector<HTMLElement>("[data-line-detail]")!);
    if (entry === "hold")
      await userEvent.click(row.querySelector<HTMLElement>(".name")!, { delay: 650 });
    if (entry === "double click")
      await userEvent.dblClick(row.querySelector<HTMLElement>(".name")!);
    if (entry === "note")
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".line-extras-note")!);
    await el.updateComplete;
    expect(pickerOf(el), `missing row's panel for ${entry}`).not.toBeNull();
    expect(el.shadowRoot!.querySelectorAll("till-modifier-picker")).toHaveLength(1);
    expect(pickerOf(el)!.product.name).toBe("Staff soup");
    expect(pickerOf(el)!.initialSelections?.note).toBe("No salt");
    expect(store.lines).toHaveLength(1);
    expect(store.lines[0]).toBe(line);
    expect(line.quantity).toBe("2");
  },
);

it("A738 never opens a stale line or opens inspection during an order request", async () => {
  const { el, store, line } = await opening();
  expect(typeof el.openLineDetails).toBe("function");
  store.removeLine(1);
  el.openLineDetails(line);
  await el.updateComplete;
  expect(pickerOf(el)).toBeNull();
  el.orderInFlight = true;
  el.openLineDetails(store.lines[0]!);
  await el.updateComplete;
  expect(pickerOf(el)).toBeNull();
});

it("ignores a retained Remove click while an order is in flight", async () => {
  const { el, store, line } = await opening();
  const remove = el.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.remove")[1]!;
  el.orderInFlight = true;
  remove.click();
  expect(store.lines).toContain(line);

  el.orderInFlight = false;
  await el.updateComplete;
  remove.click();
  expect(store.lines).not.toContain(line);
});

it("A738 collection inspection without a listing has no editable note or Save", async () => {
  const prior = currentLocale();
  setLocale("en-GB");
  try {
    const { el, store, line } = await opening();
    Object.assign(el, { readOnly: true, storedLines: null });
    await el.updateComplete;
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>('[data-line-detail="1"]')!);
    await el.updateComplete;
    const picker = pickerOf(el)!;
    expect(picker).not.toBeNull();
    await picker.updateComplete;
    expect(picker.shadowRoot!.querySelector(noteField)).toBeNull();
    expect(picker.shadowRoot!.querySelector(".confirm")).toBeNull();
    expect(picker.shadowRoot!.textContent).toContain("No salt");
    expect(picker.shadowRoot!.textContent).toContain("Walnuts");
    expect(picker.shadowRoot!.textContent).toContain("Vegan");
    expect(pickerCancel(picker).getAttribute("aria-label")).toBe("Back");
    picker.dispatchEvent(
      new CustomEvent("wt-modifier-confirm", {
        detail: { product: dish, note: "Changed", quantity: "3" },
        bubbles: true,
        composed: true,
      }),
    );
    expect(line.note).toBe("No salt");
    expect(line.quantity).toBe("2");
    expect(store.lines).toHaveLength(2);
  } finally {
    setLocale(prior);
  }
});

it("A738 a retrieved placed order keeps its Counter basket read-only without adjustment facts", async () => {
  const store = new WorkingOrderStore();
  store.loadFrom("placed-order", [{ product: dish, quantity: "2", note: "Recorded note" }]);
  const { el } = await mountWidget<TillCounterScreen>("till-counter-screen", {
    store,
    stage: "collect",
    storedLines: null,
  });
  const basket = el.shadowRoot!.querySelector<TillBasket>("till-basket")!;
  await basket.updateComplete;
  await userEvent.click(basket.shadowRoot!.querySelector<HTMLElement>("[data-line-detail]")!);
  await basket.updateComplete;
  const picker = pickerOf(basket)!;
  await picker.updateComplete;
  expect(picker.shadowRoot!.querySelector(noteField)).toBeNull();
  expect(picker.shadowRoot!.querySelector(".confirm")).toBeNull();
  expect(basket.shadowRoot!.querySelector(".step-inc")).toBeNull();
  expect(basket.shadowRoot!.querySelector(".remove")).toBeNull();
  expect(store.lines[0]!.note).toBe("Recorded note");
});

it("A738 sent inspection keeps frozen answers after the offered list disappears", async () => {
  const store = new WorkingOrderStore();
  store.loadFrom("placed", [
    {
      product: { ...dish, offeredModifiers: [] },
      quantity: "2",
      optionSnapshots: [
        {
          listName: { en: "Preparation staff" },
          labelName: { en: "Rare staff" },
          listCustomerName: { en: "Customer list" },
          labelCustomerName: { en: "Customer rare" },
          listKitchenName: "Kitchen list",
          labelKitchenName: "Kitchen rare",
        },
      ],
    },
  ]);
  const { el } = await mountWidget<TillBasket>("till-basket", {
    store,
    lineDetails: true,
    readOnly: true,
  });
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-line-detail]")!);
  await el.updateComplete;
  const picker = pickerOf(el)!;
  await picker.updateComplete;
  expect(recordedGroups(picker)).toContainEqual(["Preparation staff", "Rare staff"]);
  expect(picker.shadowRoot!.textContent).not.toContain("Kitchen rare");
  expect(picker.shadowRoot!.textContent).not.toContain("Customer rare");
});

it("heads a sent answer with its recorded list name after the live list is renamed, in the menu's order", async () => {
  const list = (id: string, name: string, label: string) => ({
    kind: "options" as const,
    id,
    name,
    customerName: null,
    kitchenName: null,
    defaultLabelId: null,
    labels: [
      { id: label, name: `${label} live`, customerName: null, kitchenName: null, available: true },
    ],
  });
  const snapshot = (listId: string, listName: string, labelName: string) => ({
    listId,
    listName: { en: listName },
    labelName: { en: labelName },
    listCustomerName: null,
    labelCustomerName: null,
    listKitchenName: null,
    labelKitchenName: null,
  });
  const store = new WorkingOrderStore();
  store.loadFrom("placed", [
    {
      product: {
        ...dish,
        offeredModifiers: [
          list("size", "Portion renamed", "small"),
          list("prep", "Preparation renamed", "rare"),
        ],
      },
      quantity: "2",
      options: [
        { listId: "prep", labelId: "rare" },
        { listId: "size", labelId: "small" },
      ],
      optionSnapshots: [
        snapshot("prep", "Preparation staff", "Rare staff"),
        snapshot("size", "Portion staff", "Small staff"),
      ],
    },
  ]);
  const { el } = await mountWidget<TillBasket>("till-basket", {
    store,
    lineDetails: true,
    readOnly: true,
  });
  el.openLineDetails(store.lines[0]!);
  await el.updateComplete;
  const picker = pickerOf(el)!;
  await picker.updateComplete;
  expect(recordedGroups(picker).slice(1)).toEqual([
    ["Portion staff", "Small staff"],
    ["Preparation staff", "Rare staff"],
  ]);
});

it("A738 applies quantity and note together to the same unsent line", async () => {
  const { el, store, line } = await opening();
  el.openLineDetails(line);
  await el.updateComplete;
  const picker = pickerOf(el)!;
  await picker.updateComplete;
  const quantity = portions(picker);
  expect(quantity, "row's panel needs a quantity stepper").not.toBeNull();
  expect(
    picker.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(".confirm")!.disabled,
  ).toBe(true);
  quantityButton(quantity!).click();
  picker
    .shadowRoot!.querySelector<WtInput>(noteField)!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: " No onion " } }));
  await picker.updateComplete;
  expect(line.quantity).toBe("2");
  expect(line.note).toBe("No salt");
  const observations: { quantity: string; note?: string }[] = [];
  store.on("changed", () => observations.push({ quantity: line.quantity, note: line.note }));
  await userEvent.click(picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
  await el.updateComplete;
  expect(store.lines[1]).toBe(line);
  expect(observations).toEqual([{ quantity: "3", note: "No onion" }]);
  expect(pickerOf(el)).toBeNull();
});

it("A738 a refused raise leaves quantity and note together unchanged", async () => {
  const { el, store, line } = await opening();
  store.canSelectProduct = () => false;
  el.openLineDetails(line);
  await el.updateComplete;
  const picker = pickerOf(el)!;
  await picker.updateComplete;
  const quantity = portions(picker);
  expect(quantity).not.toBeNull();
  quantityButton(quantity!).click();
  await picker.updateComplete;
  quantityButton(quantity!).click();
  picker
    .shadowRoot!.querySelector<WtInput>(noteField)!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Changed" } }));
  await picker.updateComplete;
  await userEvent.click(picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
  expect(line.quantity).toBe("2");
  expect(line.note).toBe("No salt");
  expect(pickerOf(el)).toBe(picker);
  await picker.updateComplete;
  expect(
    picker.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(".confirm")!.disabled,
  ).toBe(false);
  store.canSelectProduct = undefined;
  await userEvent.click(picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
  expect(line.quantity).toBe("4");
  expect(line.note).toBe("Changed");
});

it("a line note's label draws the Bold weight", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(dish, "1", { note: "No salt" });
  const { el } = await mountWidget<TillBasket>("till-basket", { store });
  el.parentElement!.style.setProperty("--wt-font-weight-bold", "800");
  const label = el.shadowRoot!.querySelector<HTMLElement>(".line-extras-label")!;
  expect(label.textContent).toContain(":");
  expect(getComputedStyle(label).fontWeight).toBe("800");
});

it.each([
  { nutrition: { allergens: { milk: {} }, dietaryDeclarations: ["halal"] }, want: "Milk" },
  { nutrition: undefined, want: "The declaration was not recorded when this dish was sent." },
])(
  "uses the sent declaration in a read-only counter dish panel ($want)",
  async ({ nutrition, want }) => {
    const locale = currentLocale();
    onTestFinished(() => setLocale(locale));
    setLocale("en");
    const store = new WorkingOrderStore();
    store.loadFrom(
      "wo-9",
      [
        {
          product: dish,
          quantity: "2.000",
          workingOrderLineId: "l-1",
          extras: [
            { listId: "sides", productId: "side", name: "Side", quantity: 1, price: "1.00" },
          ],
        },
      ],
      undefined,
      4,
    );
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store,
      lineDetails: true,
      readOnly: true,
      storedLines: {
        orderId: "wo-9",
        revision: 4,
        lines: [
          {
            ...listedDish,
            id: "l-1",
            productId: dish.id,
            quantity: "2.000",
            unitPriceGross: "5.00",
            sentAt: "2026-11-12T08:00:00Z",
            nutrition,
          },
          {
            ...listedDish,
            id: "l-extra",
            lineNo: 2,
            productId: "side",
            parentLineNo: 1,
            listId: "sides",
            sentAt: "2026-11-12T08:00:00Z",
            nutrition: { allergens: { eggs: {} }, dietaryDeclarations: ["kosher"] },
          },
        ],
      },
    });
    expect(el.shadowRoot!.querySelector(".option .name")?.textContent?.trim()).toBe("Side");
    store.refreshDeclarations([
      { ...dish, allergens: { sesame: {} }, dietaryDeclarations: ["halal"] },
    ]);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".extra-allergens")?.textContent?.trim()).toBe("Eggs");
    el.nutritionLines = el.storedLines;
    el.storedLines = null;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".extra-allergens")?.textContent?.trim()).toBe("Eggs");
    el.openLineDetails(store.lines[0]!);
    await el.updateComplete;
    const picker = pickerOf(el)!;
    await picker.updateComplete;
    expect(picker.shadowRoot!.textContent).toContain(want);
    expect(picker.shadowRoot!.textContent).not.toContain("Walnuts");
    expect(picker.shadowRoot!.textContent).not.toContain("Vegan");
    if (nutrition !== undefined) {
      expect(picker.shadowRoot!.textContent).toContain("Recorded when sent");
      expect(el.shadowRoot!.querySelector('wt-icon[name="allergen-milk"]')).not.toBeNull();
    }
  },
);

it("refreshes an open variant line's declaration while retaining staged edits", async () => {
  const { el, line, store } = await opening();
  line.product = { ...line.product, variantId: "small" };
  el.openLineDetails(line);
  await el.updateComplete;
  const picker = pickerOf(el)!;
  await picker.updateComplete;
  picker
    .shadowRoot!.querySelector<WtInput>(noteField)!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Staged note" } }));
  const dirty = store.dirty;
  const savedProduct = line.product;
  line.product = { ...savedProduct, allergens: { sesame: {} }, dietaryDeclarations: ["halal"] };
  store.emit("changed");
  await el.updateComplete;
  await picker.updateComplete;
  expect(picker.product.allergens).toEqual({ sesame: {} });
  expect(pickerOf(el)).toBe(picker);
  expect(picker.shadowRoot!.querySelector<WtInput>(noteField)!.value).toBe("Staged note");
  expect(line.note).toBe("No salt");
  expect(store.dirty).toBe(dirty);
});

const sizes: NonNullable<TillProduct["variants"]> = [
  {
    ...sellingValuesOf(dish),
    id: "v-cup",
    name: "Cup",
    unitPrice: "5.00",
    available: true,
  },
  {
    ...sellingValuesOf(dish),
    id: "v-bowl",
    name: "Bowl",
    unitPrice: "8.00",
    available: true,
  },
];
const cupOfSoup = productAsVariant({ ...dish, menuItemId: "mi-soup", variants: sizes }, sizes[0]!);
const sizeTile = (picker: TillModifierPicker, id: string) =>
  picker.shadowRoot!.querySelector<HTMLElement>(`#variant-${id}`)!;
const topLine = (picker: TillModifierPicker) => {
  const bar = picker.shadowRoot!.querySelector("wt-top-bar")!;
  return [bar.heading, bar.subtitle];
};

it("reopens an unsent line on its variant and saves a changed one into the line", async () => {
  const locale = currentLocale();
  onTestFinished(() => setLocale(locale));
  setLocale("en");
  const store = new WorkingOrderStore();
  store.addProduct(cupOfSoup, "1");
  const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true });
  el.openLineDetails(store.lines[0]!);
  await el.updateComplete;
  const picker = pickerOf(el)!;
  await picker.updateComplete;
  expect(choiceSelected(sizeTile(picker, "v-cup"))).toBe(true);
  expect(topLine(picker)).toEqual(["Staff soup (Cup)", formatMoney("5.00", currentLocale())]);
  await userEvent.click(sizeTile(picker, "v-bowl"));
  await picker.updateComplete;
  expect(topLine(picker)).toEqual(["Staff soup (Bowl)", formatMoney("8.00", currentLocale())]);
  await userEvent.click(picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
  await el.updateComplete;
  expect(pickerOf(el)).toBeNull();
  expect(store.lines[0]!.product.variantId).toBe("v-bowl");
  const shown = el.shadowRoot!.textContent!;
  expect(shown).toContain("Bowl");
  expect(shown).not.toContain("Cup");
  expect(shown).toContain(formatMoney("8.00", currentLocale()));
});

it("opens a sent line's panel read-only, offering no other variant, and refuses a save of one", async () => {
  const store = new WorkingOrderStore();
  store.loadFrom(
    "wo-9",
    [{ product: cupOfSoup, quantity: "1", workingOrderLineId: "l-1" }],
    undefined,
    4,
  );
  const { el } = await mountWidget<TillBasket>("till-basket", {
    store,
    lineDetails: true,
    storedLines: {
      orderId: "wo-9",
      revision: 4,
      lines: [
        {
          ...listedDish,
          id: "l-1",
          productId: "v-cup",
          quantity: "1.000",
          unitPriceGross: "5.00",
          sentAt: "2026-11-12T08:00:00Z",
        },
      ],
    },
  });
  el.openLineDetails(store.lines[0]!);
  await el.updateComplete;
  const picker = pickerOf(el)!;
  await picker.updateComplete;
  expect(picker.readOnly).toBe(true);
  expect(topLine(picker)).toEqual(["Staff soup (Cup)", formatMoney("5.00", currentLocale())]);
  expect(picker.shadowRoot!.querySelectorAll('[id^="variant-"]')).toHaveLength(0);
  expect(picker.shadowRoot!.querySelector(".confirm")).toBeNull();
  const save = new CustomEvent<ModifierConfirmDetail>("wt-modifier-confirm", {
    detail: {
      product: productAsVariant(cupOfSoup, sizes[1]!),
      quantity: "1",
      note: "",
      extras: [],
      options: [],
    },
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  picker.dispatchEvent(save);
  await el.updateComplete;
  expect(save.defaultPrevented).toBe(true);
  expect(store.lines[0]!.product).toBe(cupOfSoup);
  expect(store.dirty).toBe(false);
});

describe("editing a row through the dish options panel", () => {
  const offeredItem = (productId: string, name: string, price: string) => ({
    presentation: {
      name,
      customerName: null,
      kitchenName: null,
      variantName: null,
      variantCustomerName: null,
      variantKitchenName: null,
    },
    productId,
    name,
    customerName: null,
    kitchenName: null,
    portion: "1",
    unit: {
      id: EACH_UNIT_ID,
      staffName: "Each",
      staffAbbreviation: "ea",
      name: { en: "Each" },
      abbreviation: { en: "ea" },
      precision: 0,
      hardwareUnit: null,
    },
    price,
    maxQuantity: 1,
    preselected: false,
    addAllergens: null,
    suitableFor: [],
  });
  const steak: TillProduct = {
    id: "steak",
    menuItemId: "offer-steak",
    name: "Steak",
    unitPrice: "20.00",
    pricingUnit: "each",
    category: null,
    allergens: null,
    offeredModifiers: [
      {
        kind: "options",
        id: "doneness",
        name: "Doneness",
        customerName: null,
        kitchenName: null,
        defaultLabelId: "medium",
        labels: [
          { id: "rare", name: "Rare", customerName: null, kitchenName: null, available: true },
          { id: "medium", name: "Medium", customerName: null, kitchenName: null, available: true },
        ],
      },
      {
        kind: "extras",
        id: "sauce",
        name: "Sauce",
        customerName: null,
        kitchenName: null,
        minPicks: 0,
        maxPicks: 1,
        items: [offeredItem("pepper", "Pepper", "1.50"), offeredItem("blue", "Blue", "2.00")],
      },
    ],
  };
  const answered = {
    options: [{ listId: "doneness", labelId: "rare" }],
    extras: [{ listId: "sauce", productId: "pepper", name: "Pepper", price: "1.50", quantity: 1 }],
  };

  let prior = "";
  beforeEach(() => {
    prior = currentLocale();
    setLocale("en");
  });
  afterEach(() => setLocale(prior));

  async function editing(
    product: TillProduct = steak,
    quantity = "1",
    selection: Partial<OrderLine> = answered,
  ) {
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [{ product, quantity, ...selection }]);
    const { el: basket } = await mountWidget<TillBasket>("till-basket", {
      store,
      lineDetails: true,
    });
    return { basket, store };
  }
  async function opened(basket: TillBasket, note = false) {
    basket.openLineDetails(basket.store.lines[0]!, { note });
    await basket.updateComplete;
    const picker = pickerOf(basket)!;
    await picker.updateComplete;
    return picker;
  }
  const save = (picker: TillModifierPicker) =>
    picker.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(".confirm");
  const tile = (picker: TillModifierPicker, id: string) =>
    picker.shadowRoot!.querySelector<HTMLElement>(`#${id}`)!;

  it("Options opens the full-screen panel with the row's answers picked and Save with the row's amount", async () => {
    const { basket, store } = await editing();
    const picker = await opened(basket);
    const dialog = picker.shadowRoot!.querySelector("wt-dialog")!;
    expect(dialog.fullScreen).toBe(true);
    expect(dialog.querySelector("wt-top-bar")!.heading).toBe("Steak");
    expect(choiceSelected(tile(picker, "label-doneness-rare"))).toBe(true);
    expect(choiceSelected(tile(picker, "label-doneness-medium"))).toBe(false);
    expect(choiceSelected(tile(picker, "pick-sauce-pepper"))).toBe(true);
    expect(save(picker)!.textContent!.trim()).toBe(
      fill(t("modifier.save_amount"), { amount: formatMoney("21.50", currentLocale()) }),
    );
    expect(save(picker)!.disabled).toBe(true);
    tile(picker, "pick-sauce-blue").click();
    await picker.updateComplete;
    expect(save(picker)!.textContent!.trim()).toBe(
      fill(t("modifier.save_amount"), { amount: formatMoney("22.00", currentLocale()) }),
    );
    expect(save(picker)!.disabled).toBe(false);
    save(picker)!.click();
    await basket.updateComplete;
    expect(pickerOf(basket)).toBeNull();
    expect(store.lines[0]!.extras?.map((extra) => extra.productId)).toEqual(["blue"]);
    expect(store.lines[0]!.options).toEqual([{ listId: "doneness", labelId: "rare" }]);
  });

  it("reads Save alone at a zero amount", async () => {
    const { basket } = await editing({ ...steak, unitPrice: "0.00" }, "1", {
      options: answered.options,
    });
    const picker = await opened(basket);
    expect(save(picker)!.textContent!.trim()).toBe(t("modifier.save"));
  });

  describe("a row the box prices inside a set menu", () => {
    async function inMenu(amount: string, covered = true, partly?: true) {
      const { basket } = await editing(steak, partly ? "2" : "1");
      basket.coursePrices = new Map([
        [basket.store.lines[0]!, { amount: decimal(amount), covered, ...(partly && { partly }) }],
      ]);
      await basket.updateComplete;
      return opened(basket);
    }
    const subtitle = (picker: TillModifierPicker) =>
      picker.shadowRoot!.querySelector("wt-top-bar")!.subtitle;

    it("reads Save with no amount and shows the row's supplement under the name", async () => {
      const picker = await inMenu("5.00");
      expect(save(picker)!.textContent!.trim()).toBe(t("modifier.save"));
      expect(subtitle(picker)).toBe(`+${formatMoney("5.00", currentLocale())}`);
      tile(picker, "pick-sauce-blue").click();
      await picker.updateComplete;
      expect(save(picker)!.textContent!.trim()).toBe(t("modifier.save"));
    });

    it("shows nothing under the name when the row adds nothing", async () => {
      const picker = await inMenu("0.00");
      expect(save(picker)!.textContent!.trim()).toBe(t("modifier.save"));
      expect(subtitle(picker)).toBe("");
    });

    it("reads Save with no amount and shows the box's amount for a row split between a set menu and its own price", async () => {
      const picker = await inMenu("23.00", false, true);
      expect(save(picker)!.textContent!.trim()).toBe(t("modifier.save"));
      expect(subtitle(picker)).toBe(formatMoney("23.00", currentLocale()));
      tile(picker, "pick-sauce-blue").click();
      await picker.updateComplete;
      expect(save(picker)!.textContent!.trim()).toBe(t("modifier.save"));
    });

    it("keeps the dish's price and Save's amount on a row priced on its own", async () => {
      const picker = await inMenu("21.50", false);
      expect(save(picker)!.textContent!.trim()).toBe(
        fill(t("modifier.save_amount"), { amount: formatMoney("21.50", currentLocale()) }),
      );
      expect(subtitle(picker)).toContain(formatMoney("20.00", currentLocale()));
    });
  });

  it("Note opens the panel with the note field shown and focused", async () => {
    const { basket } = await editing(steak, "1", { ...answered, note: "" });
    const options = await opened(basket);
    const field = options.shadowRoot!.querySelector<HTMLElement>('wt-input[data-test="line-note"]');
    expect(field).not.toBeNull();
    expect(options.shadowRoot!.querySelector(".add-note")).toBeNull();
    expect(options.shadowRoot!.activeElement).not.toBe(field);
    pickerCancel(options).click();
    await expect.poll(() => pickerOf(basket)).toBeNull();
    const note = await opened(basket, true);
    await expect
      .poll(() => note.shadowRoot!.activeElement)
      .toBe(note.shadowRoot!.querySelector('wt-input[data-test="line-note"]'));
  });

  describe("a note holding a line break", () => {
    const twoInstructions = "No salt\nSauce separately";
    const nativeNote = (picker: TillModifierPicker) =>
      picker
        .shadowRoot!.querySelector<WtInput>(noteField)!
        .shadowRoot!.querySelector<HTMLInputElement>("input")!;

    it("keeps its instructions apart when staff type into it and press Save", async () => {
      const { basket, store } = await editing(steak, "1", { ...answered, note: twoInstructions });
      const picker = await opened(basket, true);
      const input = nativeNote(picker);
      expect(input.value).toBe("No salt/Sauce separately");
      await userEvent.click(input);
      input.setSelectionRange(input.value.length, input.value.length);
      await userEvent.keyboard("!");
      await picker.updateComplete;
      await userEvent.click(save(picker)!);
      await expect.poll(() => pickerOf(basket)).toBeNull();
      expect(store.lines[0]!.note).toBe("No salt/Sauce separately!");
    });

    it("counts typing into it and undoing that as no change, and keeps its line breaks", async () => {
      const { basket, store } = await editing(steak, "1", { ...answered, note: twoInstructions });
      const picker = await opened(basket, true);
      const input = nativeNote(picker);
      await userEvent.click(input);
      input.setSelectionRange(input.value.length, input.value.length);
      await userEvent.keyboard("!");
      await picker.updateComplete;
      expect(save(picker)!.disabled).toBe(false);
      await userEvent.keyboard("{Backspace}");
      await picker.updateComplete;
      expect(input.value).toBe("No salt/Sauce separately");
      expect(save(picker)!.disabled).toBe(true);
      await userEvent.keyboard(" ");
      await picker.updateComplete;
      expect(save(picker)!.disabled).toBe(true);
      await userEvent.click(tile(picker, "label-doneness-medium"));
      await picker.updateComplete;
      await userEvent.click(save(picker)!);
      await expect.poll(() => pickerOf(basket)).toBeNull();
      expect(store.lines[0]!.note).toBe(twoInstructions);
    });

    it("is never longer on one line than as saved, so a note near the limit stays inside it", async () => {
      const nearLimit = `${"a".repeat(98)}\n${"b".repeat(50)}\r\n${"c".repeat(48)}`;
      expect(nearLimit).toHaveLength(199);
      const { basket, store } = await editing(steak, "1", { ...answered, note: nearLimit });
      const picker = await opened(basket, true);
      const input = nativeNote(picker);
      expect(input.value).toBe(`${"a".repeat(98)}/${"b".repeat(50)}/${"c".repeat(48)}`);
      await userEvent.click(input);
      input.setSelectionRange(input.value.length, input.value.length);
      await userEvent.keyboard("!");
      await picker.updateComplete;
      await userEvent.click(save(picker)!);
      await expect.poll(() => pickerOf(basket)).toBeNull();
      expect(store.lines[0]!.note).toHaveLength(199);
    });

    it("is saved unchanged when staff change something else", async () => {
      const { basket, store } = await editing(steak, "1", { ...answered, note: twoInstructions });
      const picker = await opened(basket);
      await userEvent.click(tile(picker, "label-doneness-medium"));
      await picker.updateComplete;
      await userEvent.click(save(picker)!);
      await expect.poll(() => pickerOf(basket)).toBeNull();
      expect(store.lines[0]!.note).toBe(twoInstructions);
    });
  });

  it("changing a sold-out size to an available one allows more portions", async () => {
    const { basket, store } = await editing(cupOfSoup, "1", {});
    store.setBlocked(["unavailable"]);
    const picker = await opened(basket);
    expect(topLine(picker)[1]).toBe(`${formatMoney("5.00", currentLocale())} · Sold out`);
    await userEvent.click(sizeTile(picker, "v-bowl"));
    expect(topLine(picker)[1]).toBe(formatMoney("8.00", currentLocale()));
    expect(portions(picker)!.max).toBe(PORTIONS_AT_ONCE);
  });

  it.each(["weight", "count"])("explains a sold-out increase in %s before saving", async (kind) => {
    const { basket, store } =
      kind === "weight" ? await editing(ham, "0.250", {}) : await editing(steak, "1");
    const picker = await opened(basket);
    if (kind === "weight") {
      const field = picker.shadowRoot!.querySelector('wt-price-input[name="quantity"]')!;
      field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "300" } }));
    } else quantityButton(portions(picker)!).click();
    await picker.updateComplete;
    expect(save(picker)!.disabled).toBe(false);
    store.setBlocked(["unavailable"]);
    await basket.updateComplete;
    await picker.updateComplete;
    expect(save(picker)!.disabled).toBe(true);
    if (kind === "weight") {
      const field = picker.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
        'wt-price-input[name="quantity"]',
      )!;
      expect(field.error).toBe("Sold out");
    } else expect(picker.shadowRoot!.textContent).toContain("Sold out");
  });

  it("the options for a sold-out dish allow fewer portions but no more", async () => {
    const { basket, store } = await editing(steak, "2");
    store.setBlocked(["unavailable"]);
    const picker = await opened(basket);
    const stepper = portions(picker)!;
    expect(stepper.max).toBe(2);
    quantityButton(stepper, -1).click();
    await picker.updateComplete;
    save(picker)!.click();
    await basket.updateComplete;
    expect(store.lines[0]!.quantity).toBe("1");
  });

  it("a whole-portion row gets the foot's stepper, never below its own count, and saves its count", async () => {
    const { basket, store } = await editing(steak, "120");
    const picker = await opened(basket);
    expect(picker.shadowRoot!.querySelector('[name="quantity"]')).toBeNull();
    const stepper = picker.shadowRoot!.querySelector<WtStepper>(".dish-options-foot wt-stepper")!;
    expect(stepper.value).toBe(120);
    expect(stepper.max).toBe(120);
    expect(save(picker)!.disabled).toBe(true);
    quantityButton(stepper, -1).click();
    await picker.updateComplete;
    save(picker)!.click();
    await basket.updateComplete;
    expect(store.lines[0]!.quantity).toBe("119");
  });

  it("a whole-portion row's stepper tops out at the most one write may add", async () => {
    const { basket } = await editing(steak, "2");
    const picker = await opened(basket);
    const stepper = picker.shadowRoot!.querySelector<WtStepper>(".dish-options-foot wt-stepper")!;
    expect(stepper.value).toBe(2);
    expect(stepper.max).toBe(PORTIONS_AT_ONCE);
  });

  it("a row whose count is not whole keeps its quantity field", async () => {
    const { basket } = await editing(steak, "1.5");
    const picker = await opened(basket);
    expect(picker.shadowRoot!.querySelector(".dish-options-foot wt-stepper")).toBeNull();
    expect(picker.shadowRoot!.querySelector<WtInput>('wt-input[name="quantity"]')!.value).toBe(
      "1.5",
    );
  });

  it("a weighed row keeps its amount field below the note", async () => {
    const { basket, store } = await editing(ham, "0.250", {});
    const picker = await opened(basket);
    expect(picker.shadowRoot!.querySelector("wt-dialog")!.fullScreen).toBe(true);
    expect(picker.shadowRoot!.querySelector(".dish-options-foot wt-stepper")).toBeNull();
    const amount = picker.shadowRoot!.querySelector<HTMLElement & { label: string }>(
      'wt-price-input[name="quantity"]',
    )!;
    expect(amount).not.toBeNull();
    expect(amount.label).toBe(t("line.amount"));
    expect(amount.getAttribute("unit")).toBe("g");
    const note = picker.shadowRoot!.querySelector('[data-test="line-note"]')!;
    expect(note.compareDocumentPosition(amount) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    amount.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "300" } }));
    await picker.updateComplete;
    save(picker)!.click();
    await basket.updateComplete;
    expect(store.lines[0]!.quantity).toBe("0.3");
  });

  it("a menu update that changes the dish's unit shows the amount the open sheet will save", async () => {
    const weighed: TillProduct = { ...ham, menuItemId: "offer-ham" };
    const { basket, store } = await editing(weighed, "1.000", {});
    const picker = await opened(basket);
    const amount = picker.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
      'wt-price-input[name="quantity"]',
    )!;
    amount.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2000" } }));
    const inGrams: TillProduct = {
      ...weighed,
      unit: { ...productUnit(weighed), id: "gram", precision: 0, hardwareUnit: "g" },
      unitPrice: "0.03",
    };
    basket.zone = { products: [inGrams], menus: [] };
    store.adoptLines(new Map([[0, { ...store.lines[0]!, product: inGrams }]]));
    await basket.updateComplete;
    await picker.updateComplete;
    expect(pickerOf(basket)).toBe(picker);
    expect([amount.value, amount.unit]).toEqual(["2", "g"]);
    expect(save(picker)!.textContent).toContain(formatMoney("0.06", currentLocale()));
    save(picker)!.click();
    await basket.updateComplete;
    expect(store.lines[0]!.quantity).toBe("2");
    expect(store.lines[0]!.product).toBe(inGrams);
  });

  async function pressPickerPad(picker: TillModifierPicker, keys: Iterable<string>) {
    for (const key of keys) {
      picker
        .shadowRoot!.querySelector("till-numeric-pad")!
        .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!
        .click();
      await picker.updateComplete;
    }
  }

  it("Save refuses zero under the field alone and stays grey when the amount is cleared", async () => {
    const { basket, store } = await editing(ham, "1.250", {});
    const picker = await opened(basket);
    const quantity = picker.shadowRoot!.querySelector<HTMLElement & { error: string }>(
      '[name="quantity"]',
    )!;
    expect(quantity.error).toBe("");
    for (const keys of [["0"], ["backspace"]]) {
      await pressPickerPad(picker, keys);
      if (keys[0] === "0") {
        expect(save(picker)!.disabled).toBe(false);
        expect(quantity.error).toBe("");
        await userEvent.click(save(picker)!);
      }
      expect(quantity.error).toBe(t("line.amount_whole"));
      expect(save(picker)!.disabled).toBe(true);
      expect(picker.shadowRoot!.querySelector("[data-error]")).toBeNull();
      save(picker)!.click();
      await basket.updateComplete;
      expect(store.lines[0]!.quantity).toBe("1.250");
    }
  });

  async function savedRow(note: string, sent = true) {
    const store = new WorkingOrderStore();
    store.loadFrom(
      "wo-9",
      [{ product: steak, quantity: "2", workingOrderLineId: "l-1", note, ...answered }],
      undefined,
      4,
    );
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store,
      lineDetails: true,
      readOnly: !sent,
      storedLines: {
        orderId: "wo-9",
        revision: 4,
        lines: [
          {
            ...listedDish,
            id: "l-1",
            productId: "steak",
            quantity: "2.000",
            unitPriceGross: "20.00",
            sentAt: sent ? "2026-11-12T08:00:00Z" : null,
          },
          {
            ...listedDish,
            id: "l-pepper",
            lineNo: 2,
            parentLineNo: 1,
            productId: "pepper",
            listId: "sauce",
            quantity: "0.500",
            unitName: { en: "kg" },
          },
        ],
      },
    });
    return { el, picker: await opened(el) };
  }

  it("a sent row's details show the panel with Back only", async () => {
    const { el, picker } = await savedRow("Well rested");
    expect(picker.shadowRoot!.querySelector("wt-dialog")!.fullScreen).toBe(true);
    expect(pickerCancel(picker).getAttribute("aria-label")).toBe(t("action.back"));
    expect(save(picker)).toBeNull();
    expect(picker.shadowRoot!.querySelector("wt-stepper")).toBeNull();
    expect(picker.shadowRoot!.querySelector('[data-test="line-note"]')).toBeNull();
    expect(picker.shadowRoot!.querySelector("wt-choice-tile")).toBeNull();
    expect(recordedGroups(picker)).toEqual([
      [t("table.split_quantity"), "2"],
      ["Doneness", "Rare"],
      ["Sauce", "Pepper\u00a00.25\u00a0kg"],
      [t("line.note.button"), "Well rested"],
    ]);
    pickerCancel(picker).click();
    await expect.poll(() => pickerOf(el)).toBeNull();
  });

  it("shows a saved extra's measure in a read-only panel before sending", async () => {
    const { picker } = await savedRow("", false);
    expect(recordedGroups(picker)).toContainEqual(["Sauce", "Pepper\u00a00.25\u00a0kg"]);
  });

  it("a sent row's note keeps its line breaks", async () => {
    const { picker } = await savedRow("No salt\nSauce separately");
    const note = [...picker.shadowRoot!.querySelectorAll<HTMLElement>(".recorded-value")].at(-1)!;
    expect(getComputedStyle(note).whiteSpace).toBe("pre-line");
    expect(note.innerText).toBe("No salt\nSauce separately");
  });

  it("the basket draws no Modifiers button on a row with choices", async () => {
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [{ product: steak, quantity: "1", ...answered }]);
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    expectButtonsNamed(el.shadowRoot!.querySelector(".entry")!, [
      `${t("basket.decrease")} Steak`,
      `${t("basket.increase")} Steak`,
      `${t("line.note.button")} Steak`,
      `${t("action.remove")} Steak`,
    ]);
  });
});

describe("A1694 the opened row's Contains adds the picked extras' allergens", () => {
  const breads = {
    kind: "extras" as const,
    id: "breads",
    name: "Breads",
    customerName: null,
    kitchenName: null,
    minPicks: 0,
    maxPicks: null,
    items: [
      offeredExtra("bread", "Bread", "1.00", { maxQuantity: 3, addAllergens: { gluten: {} } }),
      offeredExtra("butter", "Butter", "0.50", { maxQuantity: 3, addAllergens: { milk: {} } }),
    ],
  };
  const bread = { listId: "breads", productId: "bread", name: "Bread", price: "1.00" };
  /** The pills under the Contains heading, not the diet pills below them. */
  const contains = (picker: TillModifierPicker) => {
    const heading = [
      ...picker.shadowRoot!.querySelectorAll("[data-line-nutrition] .choice-heading"),
    ].find((each) => each.textContent!.trim() === "Contains");
    return [...(heading?.nextElementSibling?.querySelectorAll(".allergen-chip") ?? [])].map(
      (chip) => chip.textContent!.trim(),
    );
  };
  const notReviewed = (picker: TillModifierPicker) =>
    [
      ...picker.shadowRoot!.querySelectorAll("[data-line-nutrition] [data-extras-not-reviewed]"),
    ].map((line) => line.textContent!.trim());
  async function openUnsent(allergens: TillProduct["allergens"]) {
    const store = new WorkingOrderStore();
    store.addProduct({ ...dish, allergens, offeredModifiers: [breads] }, "1", {
      extras: [{ ...bread, quantity: 2 }],
    });
    const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true });
    el.openLineDetails(store.lines[0]!);
    await el.updateComplete;
    const picker = pickerOf(el)!;
    await picker.updateComplete;
    return { store, picker };
  }

  let prior = "";
  beforeEach(() => {
    prior = currentLocale();
    setLocale("en");
  });
  afterEach(() => setLocale(prior));

  it("lists an unsent row's picked extras' allergens beside the dish's, following picks before Save", async () => {
    const { store, picker } = await openUnsent({ fish: {} });
    expect(contains(picker)).toEqual(["Fish", "Cereals containing gluten"]);
    await userEvent.click(extraStepButton(picker, "pick-breads-butter"));
    await picker.updateComplete;
    expect(contains(picker)).toEqual(["Fish", "Cereals containing gluten", "Milk"]);
    await userEvent.click(extraStepButton(picker, "pick-breads-bread", -1));
    await userEvent.click(extraStepButton(picker, "pick-breads-bread", -1));
    await picker.updateComplete;
    expect(contains(picker)).toEqual(["Fish", "Milk"]);
    expect(store.lines[0]!.extras).toEqual([{ ...bread, quantity: 2 }]);
  });

  it("names the picked extras whose allergens nobody has reviewed, following picks", async () => {
    const store = new WorkingOrderStore();
    const unreviewed = {
      ...breads,
      items: breads.items.map((item) => ({ ...item, addAllergens: null })),
    };
    store.addProduct({ ...dish, allergens: { fish: {} }, offeredModifiers: [unreviewed] }, "1", {
      extras: [{ ...bread, quantity: 1 }],
    });
    const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true });
    el.openLineDetails(store.lines[0]!);
    await el.updateComplete;
    const picker = pickerOf(el)!;
    await picker.updateComplete;
    expect(contains(picker)).toEqual(["Fish"]);
    expect(notReviewed(picker)).toEqual(["Not yet reviewed: Bread"]);
    await userEvent.click(extraStepButton(picker, "pick-breads-butter"));
    await picker.updateComplete;
    expect(notReviewed(picker)).toEqual(["Not yet reviewed: Bread and Butter"]);
    setLocale("es");
    picker.requestUpdate();
    await picker.updateComplete;
    expect(notReviewed(picker)).toEqual([
      fill(t("allergens.extras_not_reviewed", "es"), { extras: "Bread y Butter" }),
    ]);
    setLocale("gl-ES");
    picker.requestUpdate();
    await picker.updateComplete;
    expect(notReviewed(picker)).toEqual([
      fill(t("allergens.extras_not_reviewed", "gl-ES"), { extras: "Bread e Butter" }),
    ]);
    setLocale("en");
    await userEvent.click(extraStepButton(picker, "pick-breads-bread", -1));
    await userEvent.click(extraStepButton(picker, "pick-breads-butter", -1));
    await picker.updateComplete;
    expect(notReviewed(picker)).toEqual([]);
    expect(contains(picker)).toEqual(["Fish"]);
  });

  it("names an unreviewed extra once when it is picked from two lists, by the first list's name", async () => {
    const store = new WorkingOrderStore();
    const unreviewedBread = { ...breads.items[0]!, addAllergens: null };
    const sides = {
      ...breads,
      id: "sides",
      name: "Sides",
      items: [{ ...unreviewedBread, name: "Bread roll" }],
    };
    store.addProduct(
      {
        ...dish,
        allergens: { fish: {} },
        offeredModifiers: [{ ...breads, items: [unreviewedBread] }, sides],
      },
      "1",
      { extras: [{ ...bread, quantity: 1 }] },
    );
    const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true });
    el.openLineDetails(store.lines[0]!);
    await el.updateComplete;
    const picker = pickerOf(el)!;
    await picker.updateComplete;
    await userEvent.click(extraStepButton(picker, "pick-sides-bread"));
    await picker.updateComplete;
    expect(extraCount(picker, "pick-sides-bread")).toBe(1);
    expect(notReviewed(picker)).toEqual(["Not yet reviewed: Bread"]);
  });

  it("keeps a dish whose allergens are not reviewed as not reviewed, whatever its extras carry", async () => {
    const { picker } = await openUnsent(null);
    const section = picker.shadowRoot!.querySelector("[data-line-nutrition]")!;
    expect(section.textContent).toContain("Allergens not yet reviewed");
    expect(section.textContent).not.toContain("Contains");
    expect(section.textContent).not.toContain("Cereals containing gluten");
  });

  const sentAt = "2026-11-12T08:00:00Z";
  const sentRows: StoredLines = {
    orderId: "wo-9",
    revision: 4,
    lines: [
      {
        ...listedDish,
        id: "l-1",
        productId: dish.id,
        quantity: "1.000",
        unitPriceGross: "5.00",
        sentAt,
        nutrition: { allergens: { fish: {} }, dietaryDeclarations: [] },
      },
      {
        ...listedDish,
        id: "l-extra",
        lineNo: 2,
        productId: "bread",
        parentLineNo: 1,
        listId: "breads",
        sentAt,
        nutrition: { allergens: { eggs: {} }, dietaryDeclarations: [] },
      },
    ],
  };
  async function openSent(lines: OrderLine[], basket: { readOnly?: true } = {}) {
    const store = new WorkingOrderStore();
    store.loadFrom("wo-9", lines, undefined, 4);
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store,
      lineDetails: true,
      ...basket,
      storedLines: sentRows,
    });
    el.openLineDetails(store.lines[0]!);
    await el.updateComplete;
    const picker = pickerOf(el)!;
    await picker.updateComplete;
    return picker;
  }

  it.each([
    {
      menu: "changed",
      offered: [{ ...breads, items: [{ ...breads.items[0]!, addAllergens: { sesame: {} } }] }],
    },
    { menu: "withdrawn", offered: [] },
  ])(
    "uses a sent row's recorded extra allergens when the menu's extra is $menu",
    async ({ offered }) => {
      const picker = await openSent(
        [
          {
            product: { ...dish, offeredModifiers: offered },
            quantity: "1",
            workingOrderLineId: "l-1",
            extras: [{ ...bread, quantity: 1 }],
          },
        ],
        { readOnly: true },
      );
      expect(contains(picker)).toEqual(["Eggs", "Fish"]);
    },
  );

  it("counts the recorded allergens of a sent row's extra the menu withdrew, as a held order loads it", async () => {
    const heldBread = { ...bread, quantity: 1, descriptions: {}, kitchenName: null };
    const held = {
      lines: [
        {
          menuItemId: dish.menuItemId,
          workingOrderLineId: "l-1",
          quantity: "1.000",
          product: dish,
          extras: [heldBread],
        },
      ],
    } as unknown as HeldOrder;
    const { lines } = basketLinesOf(
      held,
      sentRows,
      [{ ...dish, offeredModifiers: [] }],
      () => undefined,
    );
    expect(lines[0]!.extras).toBeUndefined();
    expect(lines[0]!.notOfferedExtras).toEqual([{ ...bread, quantity: 1 }]);
    const picker = await openSent(lines);
    expect(picker.readOnly).toBe(true);
    expect(contains(picker)).toEqual(["Eggs", "Fish"]);
  });

  it("names a sent row's unreviewed extras as recorded, after the menu renames one and withdraws another", async () => {
    const butter = { listId: "breads", productId: "butter", name: "Butter", price: "0.50" };
    const held = {
      lines: [
        {
          menuItemId: dish.menuItemId,
          workingOrderLineId: "l-1",
          quantity: "1.000",
          product: dish,
          extras: [bread, butter].map((extra) => ({
            ...extra,
            quantity: 1,
            descriptions: {},
            kitchenName: null,
          })),
        },
      ],
    } as unknown as HeldOrder;
    const unreviewed = { allergens: null, dietaryDeclarations: [] };
    const storedLines: StoredLines = {
      ...sentRows,
      lines: [
        sentRows.lines[0]!,
        { ...sentRows.lines[1]!, quantity: "1.000", nutrition: unreviewed },
        {
          ...sentRows.lines[1]!,
          id: "l-butter",
          lineNo: 3,
          productId: "butter",
          quantity: "1.000",
          nutrition: unreviewed,
        },
      ],
    };
    const renamed = { ...breads, items: [{ ...breads.items[0]!, name: "Toast" }] };
    const { lines } = basketLinesOf(
      held,
      storedLines,
      [{ ...dish, offeredModifiers: [renamed] }],
      () => undefined,
    );
    const store = new WorkingOrderStore();
    store.loadFrom("wo-9", lines, undefined, 4);
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store,
      lineDetails: true,
      storedLines,
    });
    el.openLineDetails(store.lines[0]!);
    await el.updateComplete;
    const picker = pickerOf(el)!;
    await picker.updateComplete;
    expect(picker.readOnly).toBe(true);
    expect(recordedGroups(picker)).toContainEqual(["Breads", "Bread"]);
    expect(notReviewed(picker)).toEqual(["Not yet reviewed: Bread and Butter"]);
  });

  it("names a sent row's extra whose recorded line carries no allergen information", async () => {
    const unrecorded = { ...sentRows.lines[1]! };
    delete unrecorded.nutrition;
    const storedLines: StoredLines = { ...sentRows, lines: [sentRows.lines[0]!, unrecorded] };
    const store = new WorkingOrderStore();
    store.loadFrom(
      "wo-9",
      [
        {
          product: { ...dish, offeredModifiers: [breads] },
          quantity: "1",
          workingOrderLineId: "l-1",
          extras: [{ ...bread, quantity: 1 }],
        },
      ],
      undefined,
      4,
    );
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store,
      lineDetails: true,
      storedLines,
    });
    el.openLineDetails(store.lines[0]!);
    await el.updateComplete;
    const picker = pickerOf(el)!;
    await picker.updateComplete;
    expect(picker.readOnly).toBe(true);
    expect(contains(picker)).toEqual(["Fish"]);
    expect(notReviewed(picker)).toEqual(["Not yet reviewed: Bread"]);
  });

  it("names an editable row's kept extra that the menu no longer offers, with the dish withdrawn", async () => {
    const doneness = {
      kind: "options" as const,
      id: "doneness",
      name: "Doneness",
      customerName: null,
      kitchenName: null,
      defaultLabelId: null,
      labels: [
        { id: "rare", name: "Rare", customerName: null, kitchenName: null, available: true },
      ],
    };
    const store = new WorkingOrderStore();
    store.loadFrom("draft", [
      {
        product: { ...dish, allergens: { fish: {} }, offeredModifiers: [doneness] },
        quantity: "1",
        notOffered: true,
        notOfferedExtras: [{ ...bread, quantity: 1 }],
      },
    ]);
    const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true });
    el.openLineDetails(store.lines[0]!);
    await el.updateComplete;
    const picker = pickerOf(el)!;
    await picker.updateComplete;
    expect(picker.readOnly).toBe(false);
    expect(picker.shadowRoot!.querySelector(".retained-extras")!.textContent).toContain("Bread");
    expect(contains(picker)).toEqual(["Fish"]);
    expect(notReviewed(picker)).toEqual(["Not yet reviewed: Bread"]);
  });

  it("leaves out an unsent row's extra the menu withdrew from a dish still on it, so Save keeps only what the panel offers", async () => {
    const held = {
      lines: [
        {
          menuItemId: dish.menuItemId,
          workingOrderLineId: "l-1",
          quantity: "1.000",
          product: dish,
          extras: [{ ...bread, quantity: 1, descriptions: {}, kitchenName: null }],
        },
      ],
    } as unknown as HeldOrder;
    const unsentRows: StoredLines = {
      ...sentRows,
      lines: sentRows.lines.map((row) => ({ ...row, sentAt: null, firedAt: null })),
    };
    const { lines } = basketLinesOf(
      held,
      unsentRows,
      [{ ...dish, offeredModifiers: [{ ...breads, items: [breads.items[1]!] }] }],
      () => undefined,
    );
    expect(lines[0]!.notOffered).toBeUndefined();
    expect(lines[0]!.extras).toBeUndefined();
    expect(lines[0]!.notOfferedExtras).toEqual([{ ...bread, quantity: 1 }]);
    const store = new WorkingOrderStore();
    store.loadFrom("wo-9", lines, undefined, 4);
    const { el } = await mountWidget<TillBasket>("till-basket", {
      store,
      lineDetails: true,
      storedLines: unsentRows,
    });
    el.openLineDetails(store.lines[0]!);
    await el.updateComplete;
    const picker = pickerOf(el)!;
    await picker.updateComplete;
    expect(picker.readOnly).toBe(false);
    expect(picker.shadowRoot!.querySelector(".retained-extras")).toBeNull();
    expect(picker.shadowRoot!.querySelector(".confirm")!.textContent!.trim()).toBe(
      fill(t("modifier.save_amount"), { amount: formatMoney("5.00", currentLocale()) }),
    );
  });
});
