import { expectButtonEdges } from "./button-row.test-helpers.js";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import {
  choiceSelected,
  cleanupWidgets,
  mountWidget,
  expectNoA11yViolations,
} from "./test-helpers.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { EMPTY_MENU_FILTERS } from "../menu-filter.js";
import type { OfferedExtraItem } from "../api/client.js";
import type { TillProduct } from "../api/menu-api.js";
import { TillModifierPicker } from "./modifier-picker.js";

const noNuts = { diets: [], exclude: { nuts: "all" as const } };
const extra = (
  id: string,
  allergens: OfferedExtraItem["addAllergens"],
  preselected = false,
): OfferedExtraItem => ({
  productId: id,
  name: id,
  customerName: { en: `${id} customer` },
  kitchenName: `${id} kitchen`,
  presentation: {
    name: id,
    customerName: { en: `${id} customer` },
    kitchenName: `${id} kitchen`,
    variantName: null,
    variantCustomerName: null,
    variantKitchenName: null,
  },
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
  price: "1.00",
  maxQuantity: 1,
  preselected,
  addAllergens: allergens,
  suitableFor: [],
});
const dish = (defaults = true, minPicks = 0): TillProduct => ({
  id: "salad",
  name: "Salad",
  customerName: { en: "Guest salad" },
  kitchenName: "Cold salad",
  pricingUnit: "each",
  unitPrice: "5.00",
  category: null,
  allergens: {},
  offeredModifiers: [
    {
      kind: "extras",
      id: "toppings",
      name: "Toppings",
      customerName: { en: "Guest toppings" },
      kitchenName: "Cold toppings",
      minPicks,
      maxPicks: 3,
      items: [
        extra("Walnuts", { nuts: { kinds: ["walnuts"] } }, defaults),
        extra("Seeds", {}, defaults),
        extra("Unknown", null),
        extra("Herbs", {}),
      ],
    },
  ],
});
const startLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(startLocale);
});

it.each(["light", "dark"] as const)(
  "asks before removing named defaults, then keeps compatible defaults (%s)",
  async (theme) => {
    const { el, host } = await mountWidget<TillModifierPicker>(
      "till-modifier-picker",
      { product: dish(), filters: noNuts },
      theme,
    );
    const confirm = vi.fn();
    el.addEventListener("wt-modifier-confirm", confirm);
    const add = el.shadowRoot!.querySelector(".confirm")!;
    expect(add.hasAttribute("disabled")).toBe(true);
    expect(el.shadowRoot!.querySelector(".allergen-removal")!.textContent).toContain("Walnuts");
    el.confirm();
    expect(confirm).not.toHaveBeenCalled();
    await expectNoA11yViolations(host);
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".remove-extras")!);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".allergen-removal")).toBeNull();
    expect(add.hasAttribute("disabled")).toBe(false);
    el.confirm();
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0]![0].detail.extras).toEqual([
      { listId: "toppings", productId: "Seeds", name: "Seeds", price: "1.00", quantity: 1 },
    ]);
    await expectNoA11yViolations(host);
  },
);

it("cancels the default-removal question without adding a dish", async () => {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product: dish(),
    filters: noNuts,
  });
  const confirm = vi.fn();
  const cancelled = new Promise((resolve) =>
    el.addEventListener("wt-modifier-cancel", resolve, { once: true }),
  );
  el.addEventListener("wt-modifier-confirm", confirm);
  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLElement>(".allergen-removal .cancel-removal")!,
  );
  await cancelled;
  expect(confirm).not.toHaveBeenCalled();
});

it.each([
  ["en-GB", "Don't add Salad"],
  ["es-ES", undefined],
])(
  "the question's way out says, in %s, that it closes without adding the dish",
  async (locale, label) => {
    setLocale(locale);
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product: dish(),
      filters: noNuts,
    });
    const out = el.shadowRoot!.querySelector<HTMLElement>(".allergen-removal .cancel-removal")!;
    expect(out.textContent!.trim()).toBe(
      label ?? fill(t("modifier.remove_extras_dont_add"), { dish: "Salad" }),
    );
    expect(out.textContent).not.toBe(t("action.cancel"));
    const confirm = vi.fn();
    const cancelled = new Promise((resolve) =>
      el.addEventListener("wt-modifier-cancel", resolve, { once: true }),
    );
    el.addEventListener("wt-modifier-confirm", confirm);
    await userEvent.click(out);
    await cancelled;
    expect(confirm).not.toHaveBeenCalled();
  },
);

it("draws the question in a warning box, its two buttons 52 tall as the foot's Add", async () => {
  const { el, host } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product: dish(),
    filters: noNuts,
  });
  host.style.setProperty("--wt-color-warning", "rgb(138, 83, 1)");
  const removal = el.shadowRoot!.querySelector<HTMLElement>(".allergen-removal")!;
  expect(removal.querySelector(".cancel-removal + .remove-extras")).not.toBeNull();
  expectButtonEdges(removal.querySelector(".remove-extras")!);
  const drawn = getComputedStyle(removal);
  expect(drawn.borderTopStyle).toBe("solid");
  expect(drawn.borderTopColor).toBe("rgb(138, 83, 1)");
  for (const choice of removal.querySelectorAll("wt-button")) {
    const face = choice.shadowRoot!.querySelector("button")!;
    expect(face.getBoundingClientRect().height, choice.className).toBeCloseTo(52, 0);
  }
});

it("omits incompatible optional and unknown choices without asking when none were defaults", async () => {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product: dish(false),
    filters: noNuts,
  });
  expect(el.shadowRoot!.querySelector(".allergen-removal")).toBeNull();
  expect(el.shadowRoot!.textContent).not.toContain("Walnuts");
  expect(el.shadowRoot!.textContent).not.toContain("Unknown");
  const confirm = vi.fn();
  el.addEventListener("wt-modifier-confirm", confirm);
  el.confirm();
  expect(confirm.mock.calls[0]![0].detail.extras).toBeUndefined();
});

it("still needs a compatible replacement after removing a required default", async () => {
  const product = dish(true, 2);
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product,
    filters: noNuts,
  });
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".remove-extras")!);
  await el.updateComplete;
  const add = el.shadowRoot!.querySelector<HTMLElement>(".confirm")!;
  expect(add.hasAttribute("disabled")).toBe(false);
  add.click();
  await el.updateComplete;
  expect(add.hasAttribute("disabled")).toBe(true);
  const herbs = el.shadowRoot!.querySelector<HTMLElement & { label: string }>(
    "#pick-toppings-Herbs",
  )!;
  expect(herbs.label).toContain("Herbs");
  await userEvent.click(herbs);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".confirm")!.hasAttribute("disabled")).toBe(false);
});

it.each([EMPTY_MENU_FILTERS, { diets: [], exclude: { nuts: [] } }])(
  "preserves defaults without an active exclusion",
  async (filters) => {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product: dish(),
      filters,
    });
    const confirm = vi.fn();
    el.addEventListener("wt-modifier-confirm", confirm);
    el.confirm();
    expect(
      confirm.mock.calls[0]![0].detail.extras.map((item: { productId: string }) => item.productId),
    ).toEqual(["Walnuts", "Seeds"]);
  },
);

it("leaves saved selections unchanged even when a host supplies exclusions", async () => {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product: dish(),
    filters: noNuts,
    initialSelections: {
      extras: [
        { listId: "toppings", productId: "Walnuts", name: "Walnuts", price: "1.00", quantity: 1 },
      ],
    },
  });
  expect(el.shadowRoot!.querySelector(".allergen-removal")).toBeNull();
  const walnuts = el.shadowRoot!.querySelector<HTMLElement & { label: string }>(
    "wt-choice-tile#pick-toppings-Walnuts",
  )!;
  expect(walnuts.label).toBe("Walnuts");
  expect(choiceSelected(walnuts)).toBe(true);
});

it.each([false, true])(
  "asks before dropping an already-picked extra after declarations change (default %s)",
  async (preselected) => {
    const product = dish(false);
    const list = product.offeredModifiers![0]!;
    if (list.kind !== "extras") throw new Error("extras");
    list.items = [extra("Seeds", {}, preselected), extra("Herbs", {})];
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product,
      filters: noNuts,
    });
    if (!preselected)
      await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("#pick-toppings-Seeds")!);
    const confirm = vi.fn();
    el.addEventListener("wt-modifier-confirm", confirm);
    el.product = {
      ...product,
      offeredModifiers: [
        {
          ...list,
          items: [
            extra("Seeds", { nuts: { kinds: ["walnuts"] } }, preselected),
            extra("Herbs", {}),
          ],
        },
      ],
    };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".allergen-removal")?.textContent).toContain("Seeds");
    expect(el.shadowRoot!.querySelector(".confirm")!.hasAttribute("disabled")).toBe(true);
    el.confirm();
    expect(confirm).not.toHaveBeenCalled();
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".remove-extras")!);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".allergen-removal")).toBeNull();
    el.confirm();
    expect(confirm.mock.calls[0]![0].detail.extras).toBeUndefined();
  },
);
