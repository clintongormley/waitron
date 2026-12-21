import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkingOrderStore } from "../state/working-order.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./basket.js";
import type { StoredLines, TillBasket } from "./basket.js";
import type { TillProduct } from "../api/menu-api.js";

const coffee: TillProduct = {
  id: "coffee",
  name: "Coffee",
  customerName: { es: "Coffee for the customer" },
  pricingUnit: "each",
  unitPrice: "1.50",
  category: null,
  allergens: null,
};

const ham: TillProduct = {
  id: "ham",
  name: "Ham",
  customerName: { es: "Ham for the customer" },
  pricingUnit: "weight",
  unitPrice: "10.00",
  category: "cured meats",
  allergens: null,
};

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("till-basket a11y (%s theme)", (theme) => {
  it("an empty basket has no violations", async () => {
    const store = new WorkingOrderStore();
    const { host } = await mountWidget<TillBasket>("till-basket", { store }, theme);
    await expectNoA11yViolations(host);
  });

  it("a basket whose edits are paused has no violations", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el, host } = await mountWidget<TillBasket>("till-basket", { store }, theme);
    store.lockEdits();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(".edits-paused")).not.toBeNull(), {
      timeout: 2000,
    });
    await expectNoA11yViolations(host);
  });

  it("a populated basket (with remove controls) has no violations", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    store.addProduct(ham, "0.320");
    const { host } = await mountWidget<TillBasket>("till-basket", { store }, theme);
    await expectNoA11yViolations(host);
  });

  it("a retrieved basket marking a line and a pick as not offered has no violations", async () => {
    const store = new WorkingOrderStore();
    store.loadFrom("held-1", [
      {
        product: coffee,
        quantity: "2",
        notOffered: true,
        notOfferedExtras: [
          { productId: "p-milk", listId: "list-milk", name: "Milk", price: "0.75", quantity: 2 },
        ],
      },
    ]);
    const { host } = await mountWidget<TillBasket>("till-basket", { store }, theme);
    await expectNoA11yViolations(host);
  });

  it("a stored order offering Cancel, Discount… and a struck price on a dish, and Cancel on its extra, has no violations", async () => {
    const store = new WorkingOrderStore();
    store.loadFrom(
      "wo-9",
      [
        {
          workingOrderLineId: "l-1",
          product: coffee,
          quantity: "2",
          extras: [
            { listId: "list-1", productId: "milk", name: "Milk", price: "0.30", quantity: 1 },
          ],
        },
        { workingOrderLineId: "l-2", product: { ...coffee, unitPrice: "0.00" }, quantity: "1" },
      ],
      undefined,
      4,
    );
    const line = {
      productId: "coffee",
      parentLineNo: null,
      quantity: "2.000",
      unitPrecision: 0,
      unitPriceGross: "1.50",
      servedAt: null,
      courseId: null,
      sentAt: null,
      firedAt: null,
      state: null,
      changesAfterSending: null,
      groupId: null,
      note: null,
      listId: null,
      menuItemId: null,
      parentProductId: null,
    };
    const storedLines: StoredLines = {
      orderId: "wo-9",
      revision: 4,
      lines: [
        {
          customerName: "Customer name",
          stationId: null,
          movable: false,
          ...line,
          id: "l-1",
          lineNo: 1,
          sentAt: "2026-09-30T09:00:00.000Z",
          state: "queued",
          changesAfterSending: "held-or-waiting",
        },
        {
          customerName: "Customer name",
          stationId: null,
          movable: false,
          ...line,
          id: "l-3",
          lineNo: 3,
          parentLineNo: 1,
          productId: "milk",
          listId: "list-1",
          unitPrecision: null,
          unitPriceGross: "0.30",
        },
        {
          customerName: "Customer name",
          stationId: null,
          movable: false,
          ...line,
          id: "l-2",
          lineNo: 2,
          quantity: "1.000",
          unitPriceGross: "0.00",
          listUnitPriceGross: "1.50",
        },
      ],
    };
    const { el, host } = await mountWidget<TillBasket>(
      "till-basket",
      { store, storedLines },
      theme,
    );
    expect(el.shadowRoot!.querySelectorAll('[data-comp-dish~="l-3"]')).toHaveLength(0);
    expect(el.shadowRoot!.querySelectorAll("[data-cancel-extra]")).toHaveLength(1);
    await expectNoA11yViolations(host);
  });

  it("a basket marking lines a menu change blocks has no violations", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    store.addProduct(ham, "0.320");
    store.setBlocked(["unavailable", "extra_removed"]);
    const { host } = await mountWidget<TillBasket>("till-basket", { store }, theme);
    await expectNoA11yViolations(host);
  });

  it("a line with the note editor OPEN has no violations (order-line customisation)", async () => {
    const steak: TillProduct = {
      ...coffee,
      id: "steak",
      name: "Steak",
      customerName: { es: "Steak for the customer" },
      unitPrice: "18.00",
    };
    const store = new WorkingOrderStore();
    store.addProduct(steak, "1", { note: "no butter" });
    const { el, host } = await mountWidget<TillBasket>("till-basket", { store }, theme);
    // Open the inline editor so the note textarea and its sub-row are in the tree when scanned.
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="line-note-button-0"]')!.click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("a line with picks, an answer and the Modifiers control has no violations", async () => {
    const bacon = {
      presentation: {
        name: "Bacon",
        customerName: { es: "Bacon menu" },
        kitchenName: "Bacon KDS",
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
      productId: "p-bacon",
      name: "Bacon",
      customerName: { es: "Bacon menu" },
      kitchenName: "Bacon KDS",
      price: "1.50",
      maxQuantity: 3,
      preselected: false,
      addAllergens: { milk: {} },
      suitableFor: ["halal" as const],
    };
    const burger: TillProduct = {
      ...coffee,
      id: "burger",
      name: "Hamburger",
      customerName: { es: "Hamburger menu" },
      unitPrice: "10.00",
      allergens: { gluten: { kinds: ["wheat" as const] } },
      offeredModifiers: [
        {
          kind: "extras",
          id: "list-extras",
          name: "Extras",
          customerName: { es: "Extras menu" },
          kitchenName: "Extras KDS",
          minPicks: 0,
          maxPicks: null,
          items: [bacon],
        },
      ],
    };
    const store = new WorkingOrderStore();
    store.addProduct(burger, "1", {
      extras: [
        { listId: "list-extras", productId: "p-bacon", name: "Bacon", price: "1.50", quantity: 2 },
      ],
      options: [{ listId: "list-cut", labelId: "label-thin" }],
      optionSnapshots: [
        {
          listName: { es: "Slice" },
          listCustomerName: { es: "Slice menu" },
          listKitchenName: "Slice KDS",
          labelName: { es: "Thin" },
          labelCustomerName: { es: "Thin menu" },
          labelKitchenName: "Thin KDS",
        },
      ],
    });
    const { host, el } = await mountWidget<TillBasket>("till-basket", { store }, theme);
    expect(el.shadowRoot!.querySelector('[data-diet="halal"]')).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("a basket holding dishes that carry diet profiles has no violations", async () => {
    const store = new WorkingOrderStore();
    const salad: TillProduct = {
      ...coffee,
      id: "salad",
      name: "Salad",
      customerName: { es: "Salad for the customer" },
      dietOverride: { vegan: "yes", vegetarian: "yes" },
    };
    const meat: TillProduct = {
      ...coffee,
      id: "meat",
      name: "Chop",
      customerName: { es: "Chop for the customer" },
      dietOverride: { vegan: "no", vegetarian: "no", addContains: ["meat"] },
    };
    const mystery: TillProduct = {
      ...coffee,
      id: "mystery",
      name: "Dish of the day",
      customerName: { es: "Dish of the day for the customer" },
      dietOverride: null,
    };
    store.addProduct(salad, "1");
    store.addProduct(meat, "1");
    store.addProduct(mystery, "1");
    const { host } = await mountWidget<TillBasket>("till-basket", { store }, theme);
    await expectNoA11yViolations(host);
  });
});
