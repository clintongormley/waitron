import { afterEach, beforeEach, expect, it } from "vitest";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget, pickerCancel } from "./test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { TillProduct } from "../api/menu-api.js";
import { WorkingOrderStore } from "../state/working-order.js";
import type { TillModifierPicker } from "./modifier-picker.js";
import type { TillBasket } from "./basket.js";
import "./basket.js";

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

class BasketLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  store = new WorkingOrderStore();
  override render() {
    return html`<till-basket .store=${this.store} .lineDetails=${true}></till-basket
      >${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("basket-leave-test-app", BasketLeaveApp);

let prior = "";
beforeEach(() => {
  prior = currentLocale();
  setLocale("en");
});
afterEach(() => setLocale(prior));
afterEach(cleanupWidgets);

const pickerOf = (el: TillBasket) =>
  el.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker");
async function editing() {
  const { el: host } = await mountWidget<BasketLeaveApp>("basket-leave-test-app", {});
  host.store.loadFrom("draft", [{ product: steak, quantity: "1", ...answered }]);
  await host.updateComplete;
  const basket = host.shadowRoot!.querySelector<TillBasket>("till-basket")!;
  await basket.updateComplete;
  return { host, basket, store: host.store };
}
async function opened(basket: TillBasket) {
  basket.openLineDetails(basket.store.lines[0]!);
  await basket.updateComplete;
  const picker = pickerOf(basket)!;
  await picker.updateComplete;
  return picker;
}
const tile = (picker: TillModifierPicker, id: string) =>
  picker.shadowRoot!.querySelector<HTMLElement>(`#${id}`)!;

it("× with nothing changed closes at once, and with a change asks first", async () => {
  const { host, basket, store } = await editing();
  let picker = await opened(basket);
  pickerCancel(picker).click();
  await expect.poll(() => pickerOf(basket)).toBeNull();
  picker = await opened(basket);
  tile(picker, "label-doneness-medium").click();
  await picker.updateComplete;
  pickerCancel(picker).click();
  await host.updateComplete;
  const q = host.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => q.open).toBe(true);
  expect(pickerOf(basket)).toBe(picker);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => pickerOf(basket)).toBeNull();
  expect(store.lines[0]!.options).toEqual([{ listId: "doneness", labelId: "rare" }]);
});
