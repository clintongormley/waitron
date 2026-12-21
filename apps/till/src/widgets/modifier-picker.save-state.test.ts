import { afterEach, beforeEach, expect, it } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import "./modifier-picker.js";
import type { ModifierConfirmDetail, TillModifierPicker } from "./modifier-picker.js";
import type { LineSelection } from "../state/working-order.js";
import type { OfferedModifier } from "../api/client.js";
import type { TillProduct } from "../api/menu-api.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

function offeredItem(productId: string, staff: string, price: string) {
  return {
    presentation: {
      name: staff,
      customerName: { es: `${staff} menu` },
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
    customerName: { es: `${staff} menu` },
    kitchenName: `${staff} KDS`,
    price,
    maxQuantity: 1,
    preselected: false,
    addAllergens: null,
    suitableFor: [],
  };
}

/** A required list: at least one side must be picked. */
const sides: OfferedModifier = {
  kind: "extras",
  id: "list-sides",
  name: "Sides",
  customerName: { es: "Sides menu" },
  kitchenName: "Garnish KDS",
  minPicks: 1,
  maxPicks: 2,
  items: [offeredItem("p-chips", "Chips", "0.00"), offeredItem("p-salad", "Salad", "1.00")],
};

const cooked: OfferedModifier = {
  kind: "options",
  id: "list-cooked",
  name: "Doneness",
  customerName: { es: "Doneness menu" },
  kitchenName: "Doneness KDS",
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

const burger: TillProduct = {
  id: "burger",
  name: "Burger",
  customerName: { es: "Burger menu" },
  pricingUnit: "each",
  unitPrice: "8.00",
  category: null,
  allergens: null,
  offeredModifiers: [sides, cooked],
};

/** What a line read back from the basket carries: chips and medium. */
const stored: LineSelection = {
  extras: [
    { listId: "list-sides", productId: "p-chips", name: "Chips", price: "0.00", quantity: 1 },
  ],
  options: [{ listId: "list-cooked", labelId: "label-medium" }],
};

async function mount(props: Partial<TillModifierPicker>): Promise<TillModifierPicker> {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product: burger,
    ...props,
  });
  return el;
}
function confirmButton(el: TillModifierPicker) {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(".confirm")!;
}
/** What Save looks like and whether a person can press it: the host's state and its inner button's. */
async function saveState(el: TillModifierPicker) {
  await el.updateComplete;
  const save = confirmButton(el);
  await save.updateComplete;
  return {
    variant: save.variant,
    disabled: save.disabled,
    innerDisabled: save.shadowRoot!.querySelector("button")!.disabled,
  };
}
const quiet = { variant: "secondary", disabled: true, innerDisabled: true };
const ready = { variant: "primary", disabled: false, innerDisabled: false };
const blocked = { variant: "primary", disabled: true, innerDisabled: true };
async function pick(el: TillModifierPicker, id: string) {
  el.shadowRoot!.querySelector<HTMLElement>(`#${id}`)!.click();
  await el.updateComplete;
}
function confirmations(el: TillModifierPicker) {
  const sent: ModifierConfirmDetail[] = [];
  el.addEventListener("wt-modifier-confirm", (event) =>
    sent.push((event as CustomEvent<ModifierConfirmDetail>).detail),
  );
  return sent;
}

it("edit mode opens with Save quiet and disabled", async () => {
  const el = await mount({ initialSelections: stored });
  expect(await saveState(el)).toEqual(quiet);
});

it("in edit mode one changed choice makes Save primary and enabled, and changing it back makes it quiet again", async () => {
  const el = await mount({ initialSelections: stored });
  await pick(el, "label-list-cooked-label-rare");
  expect(await saveState(el)).toEqual(ready);
  await pick(el, "label-list-cooked-label-medium");
  expect(await saveState(el)).toEqual(quiet);
});

// A host `.click()` reaches Save's listener even while its inner button is disabled, so this
// presses the host: what it proves is that the handler itself sends nothing for untouched choices.
it("a press that reaches Save's handler on untouched choices sends nothing", async () => {
  const el = await mount({ initialSelections: stored });
  const sent = confirmations(el);
  confirmButton(el).click();
  await el.updateComplete;
  expect(sent).toEqual([]);
});

it("Save explains a missing side on first press and waits for a choice", async () => {
  const el = await mount({ initialSelections: stored });
  await pick(el, "pick-list-sides-p-chips");
  const sent = confirmations(el);
  const error = () => el.shadowRoot!.querySelector(".choice-group .error");
  expect(error()).toBeNull();
  expect(await saveState(el)).toEqual(ready);
  confirmButton(el).shadowRoot!.querySelector("button")!.click();
  expect(await saveState(el)).toEqual(blocked);
  expect(sent).toEqual([]);
  expect(error()?.textContent).toContain("Sides — choose at least 1");
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(error()!.closest(".choice-group"));
  await pick(el, "pick-list-sides-p-salad");
  expect(error()).toBeNull();
  expect(await saveState(el)).toEqual(ready);
  confirmButton(el).click();
  expect(sent).toHaveLength(1);
});

it("a change made before the picker turns busy keeps Save primary but disabled", async () => {
  const el = await mount({ initialSelections: stored });
  await pick(el, "label-list-cooked-label-rare");
  el.disabled = true;
  expect(await saveState(el)).toEqual(blocked);
});

it("on a weighed row, pressing Save on an unreadable amount keeps Save primary but disabled", async () => {
  const el = await mount({
    product: {
      ...burger,
      unit: {
        id: "kg",
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { en: "Kilograms" },
        abbreviation: { en: "kg" },
        precision: 3,
        hardwareUnit: null,
      },
    },
    quantity: "1.250",
    lineDetails: true,
    initialSelections: stored,
  });
  const sent = confirmations(el);
  el.shadowRoot!.querySelector('[name="quantity"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "abc" } }),
  );
  await el.updateComplete;
  confirmButton(el).click();
  expect(sent).toEqual([]);
  expect(await saveState(el)).toEqual(blocked);
});

it("after a save that leaves the picker open, Save is quiet again", async () => {
  const el = await mount({ initialSelections: stored });
  const sent = confirmations(el);
  await pick(el, "label-list-cooked-label-rare");
  confirmButton(el).click();
  expect(sent).toHaveLength(1);
  expect(await saveState(el)).toEqual(quiet);
});

it("add mode opens with Add primary and enabled", async () => {
  const el = await mount({ product: { ...burger, offeredModifiers: [cooked] } });
  expect(await saveState(el)).toEqual(ready);
});

it("in add mode a press with the offer's defaults sends them", async () => {
  const el = await mount({ product: { ...burger, offeredModifiers: [cooked] } });
  const sent = confirmations(el);
  confirmButton(el).click();
  expect(sent).toHaveLength(1);
  expect(sent[0]!.options).toEqual([{ listId: "list-cooked", labelId: "label-medium" }]);
  expect(sent[0]!.extras).toBeUndefined();
});

const buttonFill = (host: Element) =>
  getComputedStyle(host.shadowRoot!.querySelector("button")!).backgroundColor;

it.each(["light", "dark"] as const)(
  "in add mode Add turns quiet like Cancel after a failed press, and blue once it is made (%s theme)",
  async (theme) => {
    const { el } = await mountWidget<TillModifierPicker>(
      "till-modifier-picker",
      { product: burger },
      theme,
    );
    const { el: secondary } = await mountWidget<HTMLElementTagNameMap["wt-button"]>(
      "wt-button",
      { variant: "secondary" },
      theme,
    );
    const cancelFill = buttonFill(secondary);
    expect(await saveState(el)).toEqual(ready);
    expect(buttonFill(confirmButton(el))).not.toBe(cancelFill);
    confirmButton(el).click();
    expect(await saveState(el)).toEqual(quiet);
    expect(buttonFill(confirmButton(el))).toBe(cancelFill);
    await pick(el, "pick-list-sides-p-chips");
    expect(await saveState(el)).toEqual(ready);
    expect(buttonFill(confirmButton(el))).not.toBe(cancelFill);
  },
);
