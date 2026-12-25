import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { endSlideOf } from "@waitron/ui/src/test-helpers.js";
import { formatMoney } from "@waitron/shared";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { cleanupWidgets, expectSlidesAway, mountWidget, pickerCancel } from "./test-helpers.js";
import { TillTenderPay } from "./tender-pay.js";
import type { TillModifierPicker } from "./modifier-picker.js";
import { sellingValuesOf, type TillProduct } from "../api/menu-api.js";

const ham: TillProduct = {
  id: "ham",
  name: "Ham",
  customerName: { es: "Ham for the customer" },
  unit: {
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "unit-kg",
    name: { en: "kg", es: "kg" },
    abbreviation: { en: "kg", es: "kg" },
    precision: 3,
    hardwareUnit: "kg",
  },
  unitPrice: "10.00",
  category: "charcuterie",
  allergens: null,
};

const ownKilo: TillProduct = { ...ham, unit: { ...ham.unit!, hardwareUnit: null } };

/** A weighed dish whose one question is its variant, so Add opens the modifier picker. */
const hamWithVariants: TillProduct = {
  ...ham,
  variants: [
    {
      ...sellingValuesOf(ham),
      id: "v-acorn-fed",
      name: "Acorn-fed",
      unitPrice: "30.00",
      available: true,
    },
    {
      ...sellingValuesOf(ham),
      id: "v-serrano",
      name: "Serrano",
      unitPrice: "10.00",
      available: true,
    },
  ],
};

async function press(el: TillTenderPay, key: string): Promise<void> {
  const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
  await (pad as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
  await el.updateComplete;
}

async function type(el: TillTenderPay, keys: string): Promise<void> {
  for (const key of keys) await press(el, key);
}

const query = (el: TillTenderPay, selector: string) => el.shadowRoot!.querySelector(selector);
const click = (el: TillTenderPay, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();

async function openPicker(
  store: WorkingOrderStore,
  props: Partial<TillTenderPay> = {},
  dish = hamWithVariants,
): Promise<{
  el: TillTenderPay;
  picker: TillModifierPicker;
}> {
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store, ...props });
  store.emit("product-selected", dish);
  await el.updateComplete;
  await type(el, "250");
  click(el, ".add");
  await el.updateComplete;
  const picker = el.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker")!;
  await picker.updateComplete;
  return { el, picker };
}

afterEach(cleanupWidgets);

it("rings a whole weight typed with a trailing decimal point", async () => {
  const store = new WorkingOrderStore();
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
  store.emit("product-selected", ownKilo);
  await el.updateComplete;
  await type(el, "2.");
  expect(query(el, ".add")!.hasAttribute("disabled")).toBe(false);
  click(el, ".add");
  expect(store.lines).toHaveLength(1);
  expect(store.lines[0]!.quantity).toBe("2");
  expect(store.total).toBe("20.00");
});

it("weighs a dish priced per kilogram in grams, and rings kilograms", async () => {
  const store = new WorkingOrderStore();
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
  store.emit("product-selected", ham);
  await el.updateComplete;
  const field = el.shadowRoot!.querySelector("wt-price-input")!;
  expect(field.getAttribute("unit")).toBe("g");
  await type(el, "200.");
  click(el, ".add");
  await el.updateComplete;
  expect(store.lines).toEqual([]);
  expect(field.error).toBe(t("line.amount_whole"));
  for (let i = 0; i < 4; i++) await press(el, "backspace");
  await type(el, "1250");
  click(el, ".add");
  expect(store.lines).toEqual([{ product: ham, quantity: "1.25" }]);
  expect(store.total).toBe("12.50");
});

it("weighs 0200 typed over 75 as 200 g, and refuses an amount too long to save", async () => {
  const store = new WorkingOrderStore();
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
  store.emit("product-selected", ham);
  await el.updateComplete;
  const field = el.shadowRoot!.querySelector("wt-price-input")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  await userEvent.fill(input, "75");
  await userEvent.fill(input, "9".repeat(20));
  click(el, ".add");
  await el.updateComplete;
  expect(store.lines).toEqual([]);
  expect(field.error).toBe(t("line.amount_whole"));
  await userEvent.fill(input, "0200");
  await el.updateComplete;
  click(el, ".add");
  expect(store.lines).toEqual([{ product: ham, quantity: "0.2" }]);
});

it("keeps a dish being weighed in its unit when the menu's unit for it changes", async () => {
  const weighed: TillProduct = { ...ham, menuItemId: "offer-ham" };
  const store = new WorkingOrderStore();
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
  store.emit("product-selected", weighed);
  await el.updateComplete;
  await type(el, "2000");
  el.products = [{ ...weighed, unit: { ...weighed.unit!, precision: 0, hardwareUnit: "g" } }];
  await el.updateComplete;
  click(el, ".add");
  expect(store.lines).toEqual([{ product: weighed, quantity: "2" }]);
});

it("refuses a fourth decimal in a venue's own unit of three", async () => {
  const store = new WorkingOrderStore();
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
  store.emit("product-selected", ownKilo);
  await el.updateComplete;
  await type(el, "1.2345");
  click(el, ".add");
  await el.updateComplete;
  expect(store.lines).toEqual([]);
  expect(el.shadowRoot!.querySelector("wt-price-input")!.error).toBe(t("line.quantity_invalid"));
});

it("cancelling the weighed dish's picker rings nothing and returns to idle", async () => {
  const store = new WorkingOrderStore();
  const { el, picker } = await openPicker(store);
  pickerCancel(picker).click();
  await el.updateComplete;
  expect(query(el, "till-modifier-picker")).toBeNull();
  expect(store.lines).toHaveLength(0);
  expect(query(el, ".pay")).not.toBeNull();
});

it("Escape closes the weighed dish's options beside the order column at once, ringing nothing, and they slide away", async () => {
  const store = new WorkingOrderStore();
  const { el, picker } = await openPicker(store, {
    readOrderSheetInsets: () => ({ start: 200, end: 0 }),
  });
  el.style.setProperty("--wt-duration-move", "9s");
  const dialog = picker.shadowRoot!.querySelector("wt-dialog")!;
  await dialog.updateComplete;
  expect(dialog.querySelector("wt-full-screen-panel[rising]")).not.toBeNull();
  await endSlideOf(picker);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(picker.inert || !picker.isConnected).toBe(true));
  await expectSlidesAway(picker);
  expect(store.lines).toHaveLength(0);
});

it("a second confirm from the picker before it closes rings the weighed dish once", async () => {
  const store = new WorkingOrderStore();
  const { picker } = await openPicker(store);
  const errors: unknown[] = [];
  const onError = (event: ErrorEvent) => {
    errors.push(event.error);
    event.preventDefault();
  };
  window.addEventListener("error", onError);
  try {
    const confirm = () =>
      picker.dispatchEvent(
        new CustomEvent("wt-modifier-confirm", {
          detail: { product: { ...ham, variantId: "v-acorn-fed", unitPrice: "30.00" } },
          bubbles: true,
          composed: true,
        }),
      );
    // Both land before Lit removes the picker, as a double tap would.
    confirm();
    confirm();
  } finally {
    window.removeEventListener("error", onError);
  }
  expect(errors).toEqual([]);
  expect(store.lines).toHaveLength(1);
  expect(store.lines[0]!.product.variantId).toBe("v-acorn-fed");
  expect(store.lines[0]!.quantity).toBe("0.25");
});

it("weighing only, shows nothing until a weighed dish is selected, then weighs it and adds it", async () => {
  const store = new WorkingOrderStore();
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store, weighOnly: true });
  expect(el.shadowRoot!.textContent!.trim()).toBe("");
  expect(query(el, "wt-button")).toBeNull();

  store.emit("product-selected", ham);
  await el.updateComplete;
  await type(el, "250");
  click(el, ".add");
  await el.updateComplete;

  expect(store.lines).toEqual([{ product: ham, quantity: "0.25" }]);
  expect(query(el, "wt-button")).toBeNull();
});

it("decimal input weight is shown in Spanish and stored at the same quantity", async () => {
  setLocale("es");
  const store = new WorkingOrderStore();
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store });
  store.emit("product-selected", ownKilo);
  await el.updateComplete;
  await type(el, "0.250");
  const field = el.shadowRoot!.querySelector("wt-price-input")!;
  await field.updateComplete;
  expect(field.shadowRoot!.querySelector("input")!.value).toBe("0,250");
  click(el, ".add");
  await el.updateComplete;
  expect(store.lines[0]!.quantity).toBe("0.250");
  setLocale("en");
});

it("forwards the active exclusions into a new weighed dish's choices", async () => {
  const store = new WorkingOrderStore();
  const filters = { diets: [], exclude: { nuts: "all" as const } };
  const product = {
    ...hamWithVariants,
    variants: hamWithVariants.variants!.map((variant, index) => ({
      ...variant,
      allergens: index === 0 ? { nuts: {} } : {},
    })),
  };
  const { el } = await mountWidget<TillTenderPay>("till-tender-pay", { store, filters });
  store.emit("product-selected", product);
  await el.updateComplete;
  await type(el, "250");
  click(el, ".add");
  await el.updateComplete;
  const picker = el.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker")!;
  await picker.updateComplete;
  expect(picker.filters).toBe(filters);
  picker.confirm();
  expect(store.lines[0]!.product.variantId).toBe("v-serrano");
  expect(store.lines[0]!.quantity).toBe("0.25");
});

it("adds a weighed dish with choices at its weight, with no portion stepper", async () => {
  const store = new WorkingOrderStore();
  const { picker } = await openPicker(store);
  expect(picker.shadowRoot!.querySelector(".dish-options-foot wt-stepper")).toBeNull();
  picker.shadowRoot!.querySelector<HTMLElement>("#variant-v-acorn-fed")!.click();
  await picker.updateComplete;
  const add = picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!;
  // 0.250 kg at 30.00
  expect(add.textContent).toContain(formatMoney("7.50", currentLocale()));
  add.click();
  expect(store.lines).toHaveLength(1);
  expect(store.lines[0]!.product.variantId).toBe("v-acorn-fed");
  expect(store.lines[0]!.quantity).toBe("0.25");
});

it("rings one of a weighed dish's size sold by the piece, not the weight", async () => {
  const store = new WorkingOrderStore();
  const [acorn, serrano] = hamWithVariants.variants!;
  const variants = [acorn!, { ...serrano!, unit: undefined, pricingUnit: "each" as const }];
  const { picker } = await openPicker(store, {}, { ...hamWithVariants, variants });
  picker.shadowRoot!.querySelector<HTMLElement>("#variant-v-serrano")!.click();
  await picker.updateComplete;
  picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
  expect(store.lines).toMatchObject([{ quantity: "1", product: { variantId: "v-serrano" } }]);
  expect(store.total).toBe("10.00");
});
