import { describe, expect, it } from "vitest";
import {
  dishGross,
  displayQuantity,
  extraGross,
  lineGross,
  needsModifierPicker,
  offeredListsOf,
  quantityLabel,
  quantityPlaces,
  toWireCustomLine,
  toWireLineExtras,
  toWireModifiers,
  toWireProductIdentity,
} from "./order-line.js";
import type { OrderLine, SelectedExtra } from "./working-order.js";
import { sellingValuesOf, type TillProduct } from "../api/menu-api.js";

// A gross-1.50 espresso.
const coffee: TillProduct = {
  id: "cafe",
  name: "Café",
  customerName: { es: "Café para el cliente" },
  unit: {
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "unit-each",
    name: { en: "unit", es: "unidad" },
    abbreviation: { en: "ea", es: "ud" },
    precision: 0,
    hardwareUnit: null,
  },
  unitPrice: "1.50",
  category: null,
  allergens: null,
};

// A weight product priced per kg: 10.00/kg gross.
const ham: TillProduct = {
  id: "jamon",
  name: "Jamón",
  customerName: { es: "Jamón para el cliente" },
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
  category: "charcutería",
  allergens: null,
};

const shot: SelectedExtra = {
  listId: "list-extras",
  productId: "p-shot",
  name: "Café extra",
  price: "0.50",
  quantity: 1,
};

describe("order-line pricing", () => {
  describe("lineGross", () => {
    it("prices a plain each line as unitPrice × quantity", () => {
      const line: OrderLine = { product: coffee, quantity: "2" };
      expect(lineGross(line)).toBe("3.00");
    });

    it("prices a weight line as unitPrice × kg", () => {
      const line: OrderLine = { product: ham, quantity: "0.320" };
      expect(lineGross(line)).toBe("3.20");
    });

    it("adds each extras pick at the dish quantity", () => {
      const line: OrderLine = { product: coffee, quantity: "2", extras: [shot] };
      // (1.50 + 0.50) × 2 = 4.00
      expect(lineGross(line)).toBe("4.00");
    });

    it("an options answer costs nothing", () => {
      const line: OrderLine = {
        product: coffee,
        quantity: "2",
        options: [{ listId: "list-cooked", labelId: "label-medium" }],
      };
      expect(lineGross(line)).toBe("3.00");
    });

    describe("per-pick quantity", () => {
      it("a pick of 2 on a dish-quantity-3 line contributes its price × 6", () => {
        const line: OrderLine = {
          product: coffee,
          quantity: "3",
          extras: [{ ...shot, quantity: 2 }],
        };
        // dish 1.50 × 3 = 4.50; extra 0.50 × (3 × 2) = 3.00; total 7.50
        expect(lineGross(line)).toBe("7.50");
      });
    });
  });

  describe("dishGross", () => {
    it("prices only the dish, ignoring its extras", () => {
      const line: OrderLine = { product: coffee, quantity: "2", extras: [shot] };
      expect(dishGross(line)).toBe("3.00");
    });
  });

  describe("extraGross", () => {
    it("prices a pick at its price × dish quantity when it is taken once", () => {
      const line: OrderLine = { product: coffee, quantity: "2", extras: [shot] };
      expect(extraGross(line, shot)).toBe("1.00");
    });

    it("a pick of 2 on a dish-quantity-3 line returns its price × 6", () => {
      const extra: SelectedExtra = { ...shot, quantity: 2 };
      const line: OrderLine = { product: coffee, quantity: "3", extras: [extra] };
      // 0.50 × (3 × 2) = 3.00
      expect(extraGross(line, extra)).toBe("3.00");
    });
  });

  describe("quantityLabel", () => {
    it("labels every line with its selected unit", () => {
      expect(quantityLabel({ product: ham, quantity: "0.320" })).toBe("0.32 kg");
      expect(quantityLabel({ product: coffee, quantity: "2" })).toBe("2 ea");
    });

    it("drops the trailing zeros of a quantity the server returned", () => {
      expect(quantityLabel({ product: coffee, quantity: "1.000" })).toBe("1 ea");
      expect(quantityLabel({ product: coffee, quantity: "10.000" })).toBe("10 ea");
      expect(quantityLabel({ product: ham, quantity: "2.000" })).toBe("2 kg");
      expect(quantityLabel({ product: ham, quantity: "1.500" })).toBe("1.5 kg");
      expect(quantityLabel({ product: ham, quantity: "0.005" })).toBe("0.005 kg");
    });

    it("reads the quantity alone when the unit has no name to show", () => {
      const nameless = {
        ...coffee,
        unit: {
          staffName: "",
          staffAbbreviation: "",
          id: "",
          name: {},
          abbreviation: {},
          precision: 3,
          hardwareUnit: null,
        },
      };
      expect(quantityLabel({ product: nameless, quantity: "2" })).toBe("2");
    });
  });

  describe("displayQuantity", () => {
    it("shortens a whole-count unit's quantity and leaves a weighed one as it came", () => {
      expect(displayQuantity(coffee, "2.000")).toBe("2");
      expect(displayQuantity(ham, "0.350")).toBe("0.350");
    });
  });

  describe("quantityPlaces", () => {
    it("counts the places after the point, trailing zeros aside", () => {
      expect(quantityPlaces("0.350")).toBe(2);
      expect(quantityPlaces("2.000")).toBe(0);
      expect(quantityPlaces("2.")).toBe(0);
      expect(quantityPlaces("10")).toBe(0);
      expect(quantityPlaces("1.005")).toBe(3);
    });
  });

  describe("toWireLineExtras", () => {
    it("forwards the note when the line carries one", () => {
      const line: OrderLine = { product: coffee, quantity: "1", note: "no mayo" };
      expect(toWireLineExtras(line)).toEqual({ note: "no mayo" });
    });

    it("returns an empty object when the line carries no note", () => {
      const plain: OrderLine = { product: coffee, quantity: "1" };
      expect(toWireLineExtras(plain)).toEqual({});
    });
  });

  describe("toWireModifiers", () => {
    it("sends one entry per answered list, picks grouped under their own list", () => {
      const line: OrderLine = {
        product: coffee,
        quantity: "1",
        extras: [
          shot,
          { ...shot, productId: "p-syrup", name: "Sirope", price: "0.40", quantity: 2 },
          { ...shot, listId: "list-milk", productId: "p-oat", name: "Avena", price: "0.30" },
        ],
        options: [{ listId: "list-cooked", labelId: "label-medium" }],
      };
      expect(toWireModifiers(line)).toEqual({
        extras: [
          {
            listId: "list-extras",
            picks: [
              { productId: "p-shot", quantity: 1 },
              { productId: "p-syrup", quantity: 2 },
            ],
          },
          { listId: "list-milk", picks: [{ productId: "p-oat", quantity: 1 }] },
        ],
        options: [{ listId: "list-cooked", labelId: "label-medium" }],
      });
    });

    it("omits both keys on a line that answered nothing", () => {
      const plain: OrderLine = { product: coffee, quantity: "1" };
      expect(toWireModifiers(plain)).toEqual({});
    });

    it("sends a not-offered pick under its stored list, and drops one naming no list or product", () => {
      const notOffered = { name: "Leche", price: "0.75", quantity: 2 };
      const line: OrderLine = {
        product: coffee,
        quantity: "1",
        extras: [shot],
        notOfferedExtras: [
          { ...notOffered, listId: "list-extras", productId: "p-milk" },
          { ...notOffered, listId: "list-gone", productId: "p-oat" },
          { ...notOffered, listId: null, productId: "p-soy" },
          { ...notOffered, listId: "list-gone", productId: null },
        ],
      };
      expect(toWireModifiers(line)).toEqual({
        extras: [
          {
            listId: "list-extras",
            picks: [
              { productId: "p-shot", quantity: 1 },
              { productId: "p-milk", quantity: 2 },
            ],
          },
          { listId: "list-gone", picks: [{ productId: "p-oat", quantity: 2 }] },
        ],
      });
    });

    it("never sends a display value — a pick names its product and count alone", () => {
      const line: OrderLine = { product: coffee, quantity: "1", extras: [shot] };
      const wire = toWireModifiers(line);
      expect(wire.extras![0]!.picks[0]).toEqual({ productId: "p-shot", quantity: 1 });
    });
  });

  describe("toWireProductIdentity", () => {
    it("sends the menu item and no product id", () => {
      expect(toWireProductIdentity({ id: "cafe", menuItemId: "mi-cafe" })).toEqual({
        menuItemId: "mi-cafe",
      });
    });

    it("sends the chosen variant beside the menu item", () => {
      expect(
        toWireProductIdentity({ id: "cafe", menuItemId: "mi-cafe", variantId: "v-large" }),
      ).toEqual({ menuItemId: "mi-cafe", variantId: "v-large" });
    });

    it("sends the menu version the line was priced against, as an assertion of what staff saw", () => {
      expect(
        toWireProductIdentity({ id: "cafe", menuItemId: "mi-cafe", menuVersionId: "version-2" }),
      ).toEqual({ menuItemId: "mi-cafe", menuVersionId: "version-2" });
    });

    it("refuses a product with no menu item, naming the product", () => {
      expect(() => toWireProductIdentity({ id: "cafe" })).toThrow(/cafe/);
    });
  });
});

it("rounds each extras pick before summing", () => {
  const line: OrderLine = {
    product: ham,
    quantity: "0.125",
    extras: [{ ...shot, quantity: 2 }],
  };
  // dish 10.00 × 0.125 = 1.25; extra 0.50 × (0.125 × 2) = 0.125 → 0.13 rounded on its own row.
  expect(lineGross(line)).toBe("1.38");
});

describe("needsModifierPicker", () => {
  const wine = (available: boolean) => ({
    ...sellingValuesOf(coffee),
    id: "wine-125",
    name: "125 ml",
    unitPrice: "4.50",
    available,
  });

  // A product with variants is never rung up as itself: tapping it always asks which.
  it("is true for a product with variants, whether or not one is available", () => {
    expect(needsModifierPicker({ ...coffee, variants: [wine(true)] })).toBe(true);
    expect(needsModifierPicker({ ...coffee, variants: [wine(false)] })).toBe(true);
  });

  it("is false for a product offering neither a variant nor a list", () => {
    expect(needsModifierPicker({ ...coffee, variants: [], offeredModifiers: [] })).toBe(false);
  });
});

describe("offeredListsOf", () => {
  const extrasList = {
    kind: "extras" as const,
    id: "list-milk",
    name: "Leches",
    customerName: null,
    kitchenName: null,
    minPicks: 0,
    maxPicks: null,
    items: [],
  };
  const optionsList = {
    kind: "options" as const,
    id: "list-size",
    name: "Tamaño",
    customerName: null,
    kitchenName: null,
    defaultLabelId: null,
    publishedDefaultLabelId: null,
    labels: [],
  };
  const unit = (measure: boolean): NonNullable<TillProduct["unit"]> => ({
    id: "unit-ml",
    staffName: "Staff unit",
    staffAbbreviation: "su",
    name: { en: "millilitre", es: "mililitro" },
    abbreviation: { en: "ml", es: "ml" },
    precision: 0,
    hardwareUnit: null,
    ...(measure ? { measure: true as const } : {}),
  });

  it("offers no extras list on a dish sold in a measure, but keeps its options list", () => {
    const wine = { ...coffee, unit: unit(true), offeredModifiers: [extrasList, optionsList] };
    expect(offeredListsOf(wine)).toEqual([optionsList]);
    expect(needsModifierPicker(wine)).toBe(true);
  });

  it("asks nothing on a dish sold in a measure whose only list is an extras list", () => {
    expect(
      needsModifierPicker({ ...coffee, unit: unit(true), offeredModifiers: [extrasList] }),
    ).toBe(false);
  });

  it("keeps every list on a dish sold in whole portions, a ración or Each", () => {
    const portion = { ...coffee, unit: unit(false), offeredModifiers: [extrasList, optionsList] };
    expect(offeredListsOf(portion)).toEqual([extrasList, optionsList]);
    const each: TillProduct = { ...coffee, offeredModifiers: [extrasList, optionsList] };
    delete each.unit;
    expect(offeredListsOf(each)).toEqual([extrasList, optionsList]);
  });
});

describe("toWireCustomLine", () => {
  const custom = { name: "Birthday cake", unitPriceGross: "12.50", takeawayRateBp: 1000 };
  const product: TillProduct = {
    id: "custom-1",
    name: "Birthday cake",
    pricingUnit: "each",
    unitPrice: "12.50",
    category: null,
    allergens: null,
  };

  it("sends a new line's typed name, price and rate, and nothing that names a menu dish", () => {
    const line: OrderLine = {
      product,
      quantity: "2",
      custom,
      makeAt: "kitchen",
      note: "No candles",
    };
    expect(toWireCustomLine(line, "takeaway")).toEqual({
      custom,
      quantity: "2",
      makeAt: "kitchen",
      note: "No candles",
    });
  });

  it("sends Nowhere as null", () => {
    expect(toWireCustomLine({ product, quantity: "1", custom }, "takeaway")).toEqual({
      custom,
      quantity: "1",
      makeAt: null,
    });
  });

  it("sends a stored line by its id alone, never echoing its name or price", () => {
    for (const stored of [custom, true as const]) {
      const line: OrderLine = { product, quantity: "1", custom: stored, workingOrderLineId: "l-1" };
      expect(toWireCustomLine(line, "takeaway")).toEqual({
        workingOrderLineId: "l-1",
        custom: true,
        quantity: "1",
        makeAt: null,
      });
    }
  });

  it("eaten here, sends no rate, whatever the line remembers from a takeaway basket", () => {
    expect(toWireCustomLine({ product, quantity: "1", custom }, "eat_in")).toEqual({
      custom: { ...custom, takeawayRateBp: null },
      quantity: "1",
      makeAt: null,
    });
    expect(custom.takeawayRateBp).toBe(1000);
  });

  it("refuses a stored line that has lost its id: the server takes no such line", () => {
    expect(() => toWireCustomLine({ product, quantity: "1", custom: true }, "eat_in")).toThrow(
      /stored custom line/,
    );
  });
});
