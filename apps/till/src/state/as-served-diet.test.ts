import { describe, expect, it } from "vitest";
import { unsentNutrition } from "../widgets/unsent-nutrition.js";
import { asServedAllergens } from "./as-served.js";
import type { OrderLine } from "./working-order.js";
import type { OfferedExtraItem } from "../api/client.js";
import type { TillProduct } from "../api/menu-api.js";

function item(productId: string): OfferedExtraItem {
  return {
    presentation: {
      name: productId,
      customerName: { en: `${productId} for the customer` },
      kitchenName: `${productId} KDS`,
      variantName: null,
      variantCustomerName: null,
      variantKitchenName: null,
    },
    portion: "1",
    unit: {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { en: "Each", es: "Unidad", ca: "Unitat", eu: "Unitatea", gl: "Unidade" },
      hardwareUnit: null,
      id: "00000000-0000-0000-0000-000000000001",
      abbreviation: { en: "ea", es: "ud", ca: "u", eu: "u", gl: "u" },
      precision: 0,
    },
    productId,
    name: productId,
    customerName: { en: `${productId} for the customer` },
    kitchenName: `${productId} KDS`,
    price: "0.00",
    maxQuantity: 1,
    preselected: false,
    addAllergens: null,
    suitableFor: [],
  };
}

function product(dietaryDeclarations: string[], items: OfferedExtraItem[]): TillProduct {
  return {
    id: "dish",
    name: "dish",
    customerName: { en: "dish for the customer" },
    pricingUnit: "each",
    unitPrice: "1.00",
    category: null,
    allergens: null,
    dietaryDeclarations,
    offeredModifiers: [
      {
        kind: "extras",
        id: "list",
        name: "Extras",
        customerName: { en: "Extras for the customer" },
        kitchenName: "Extras KDS",
        minPicks: 0,
        maxPicks: null,
        items,
      },
    ],
  };
}

/** A pick never changes the line's diet or allergens: each dish shows its OWN figures. */
function line(prod: TillProduct, ...pickedProductIds: string[]): OrderLine {
  return {
    product: prod,
    quantity: "1",
    ...(pickedProductIds.length === 0
      ? {}
      : {
          extras: pickedProductIds.map((productId) => ({
            listId: "list",
            productId,
            name: productId,
            price: "0.00",
            quantity: 1,
          })),
        }),
  };
}

describe("unsent dish labels", () => {
  it("keeps the dish's own declarations with or without a selected extra", () => {
    const prod = product(["vegan", "halal"], [{ ...item("bacon"), suitableFor: ["halal"] }]);
    const labels = ["vegan", "vegetarian", "halal", "no_meat", "no_fish"];
    expect(unsentNutrition(line(prod)).dietaryDeclarations).toEqual(labels);
    expect(unsentNutrition(line(prod, "bacon")).dietaryDeclarations).toEqual(labels);
  });

  it("does not add vegan for a no-cheese extra", () => {
    const prod = product(["vegetarian"], [item("no-cheese")]);
    expect(unsentNutrition(line(prod, "no-cheese")).dietaryDeclarations).toEqual([
      "vegetarian",
      "no_meat",
      "no_fish",
    ]);
  });

  it("keeps a dish without labels unlabelled", () => {
    expect(unsentNutrition(line(product([], []))).dietaryDeclarations).toEqual([]);
  });
});

it("shows the dish's own allergens, ignoring a selected extra that used to add one", () => {
  const prod = product(["vegan"], []);
  prod.allergens = { gluten: { kinds: ["wheat" as const] } };
  prod.offeredModifiers = [
    {
      kind: "extras",
      id: "list",
      name: "Extras",
      customerName: { en: "Extras for the customer" },
      kitchenName: "Extras KDS",
      minPicks: 0,
      maxPicks: null,
      items: [{ ...item("cheese"), addAllergens: { milk: {} } }],
    },
  ];
  expect(Object.keys(asServedAllergens(line(prod, "cheese")).allergens).sort()).toEqual(["gluten"]);
});

it("the dish's own allergens and diet ignore a canonical extras selection", () => {
  const prod = product(["vegan"], []);
  prod.allergens = {};
  prod.offeredModifiers = [
    {
      kind: "extras",
      id: "list",
      name: "Extras",
      customerName: { en: "Extras for the customer" },
      kitchenName: "Extras KDS",
      minPicks: 0,
      maxPicks: null,
      items: [{ ...item("bacon"), addAllergens: { milk: {} } }],
    },
  ];
  const selected = line(prod, "bacon");
  // The selected bacon extra's meat and milk are never folded into the dish's own figures.
  expect(unsentNutrition(selected).dietaryDeclarations).toEqual([
    "vegan",
    "vegetarian",
    "no_meat",
    "no_fish",
  ]);
  expect(asServedAllergens(selected).allergens).toEqual({});
});

it.each(["answered here", "frozen by the server"] as const)(
  "the dish's own allergens and diet ignore an options answer (%s)",
  (source) => {
    const prod = product(["vegetarian"], []);
    prod.allergens = { milk: {} };
    prod.offeredModifiers = [
      {
        kind: "options",
        id: "list-milk",
        name: "Leche",
        customerName: { en: "Milk for the customer" },
        kitchenName: "Leche KDS",
        defaultLabelId: null,
        labels: [
          {
            id: "label-oat",
            name: "Avena",
            customerName: { en: "Oat for the customer" },
            kitchenName: "Avena KDS",
            available: true,
          },
        ],
      },
    ];
    const selected: OrderLine = {
      product: prod,
      quantity: "1",
      ...(source === "answered here"
        ? { options: [{ listId: "list-milk", labelId: "label-oat" }] }
        : {
            optionSnapshots: [
              {
                listName: { en: "Leche" },
                listCustomerName: { en: "Milk for the customer" },
                listKitchenName: "Leche KDS",
                labelName: { en: "Avena" },
                labelCustomerName: { en: "Oat for the customer" },
                labelKitchenName: "Avena KDS",
              },
            ],
          }),
    };
    // The oat answer does not strip the dish's OWN milk allergen or {plant,dairy} diet.
    expect(asServedAllergens(selected)).toEqual({
      allergens: { milk: {} },
      pending: false,
    });
    expect(unsentNutrition(selected).dietaryDeclarations).toEqual([
      "vegetarian",
      "no_meat",
      "no_fish",
    ]);
  },
);

it("a dish declaring only kosher claims nothing about vegan, vegetarian or halal", () => {
  const prod = product(["kosher"], []);
  delete prod.offeredModifiers;
  expect(unsentNutrition(line(prod)).dietaryDeclarations).toEqual(["kosher"]);
});

it("an unreviewed dish's allergens read pending with nothing listed; a reviewed one does not", () => {
  const unreviewed = product([], []);
  expect(asServedAllergens(line(unreviewed))).toEqual({ allergens: {}, pending: true });
  const reviewed = product([], []);
  reviewed.allergens = {};
  expect(asServedAllergens(line(reviewed))).toEqual({ allergens: {}, pending: false });
});
