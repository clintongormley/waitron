import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import type { OfferedExtraItem, OfferedExtrasList, OfferedModifier } from "../src/api/client.js";
import type { TillProduct } from "../src/api/menu-api.js";

/** A dish with each kind of group the options panel draws: a doneness with a default, a paid
 * sauce list allowing one, a side list allowing two with a free choice, and a counted cheese with
 * an allergen mark. Staff, customer and kitchen names differ throughout. */
export function offeredExtra(
  productId: string,
  name: string,
  price: string,
  extra: Partial<OfferedExtraItem> = {},
): OfferedExtraItem {
  return {
    presentation: {
      name,
      customerName: { es: `${name} on the menu` },
      kitchenName: `${name} KDS`,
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
    productId,
    name,
    customerName: { es: `${name} on the menu` },
    kitchenName: `${name} KDS`,
    price,
    maxQuantity: 1,
    preselected: false,
    addAllergens: null,
    suitableFor: [],
    ...extra,
  };
}

export const doneness: OfferedModifier = {
  kind: "options",
  id: "doneness",
  name: "Doneness",
  customerName: { es: "Doneness on the menu" },
  kitchenName: "Doneness KDS",
  defaultLabelId: "medium",
  labels: [
    {
      id: "rare",
      name: "Rare",
      customerName: { es: "Rare on the menu" },
      kitchenName: "Rare KDS",
      available: true,
    },
    {
      id: "medium",
      name: "Medium",
      customerName: { es: "Medium on the menu" },
      kitchenName: "Medium KDS",
      available: true,
    },
  ],
};

export const sauce: OfferedExtrasList = {
  kind: "extras",
  id: "sauce",
  name: "Sauce",
  customerName: { es: "Sauce on the menu" },
  kitchenName: "Sauce KDS",
  minPicks: 0,
  maxPicks: 1,
  items: [
    offeredExtra("pepper", "Pepper", "1.50"),
    offeredExtra("bearnaise", "Bearnaise", "1.50", { addAllergens: { eggs: {} } }),
  ],
};

export const side: OfferedExtrasList = {
  kind: "extras",
  id: "side",
  name: "Side",
  customerName: { es: "Side on the menu" },
  kitchenName: "Side KDS",
  minPicks: 0,
  maxPicks: 2,
  items: [
    offeredExtra("chips", "Chips", "0.00"),
    offeredExtra("salad", "Salad", "2.00"),
    offeredExtra("rice", "Rice", "1.00"),
  ],
};

export const cheese: OfferedExtrasList = {
  kind: "extras",
  id: "cheese",
  name: "Cheese",
  customerName: { es: "Cheese on the menu" },
  kitchenName: "Cheese KDS",
  minPicks: 0,
  maxPicks: null,
  items: [
    offeredExtra("cheddar", "Cheddar", "1.00", { maxQuantity: 3, addAllergens: { milk: {} } }),
  ],
};

export const sirloin: TillProduct = {
  id: "sirloin",
  menuItemId: "offer-sirloin",
  name: "Sirloin",
  customerName: { es: "Sirloin on the menu" },
  kitchenName: "Sirloin KDS",
  unitPrice: "20.00",
  pricingUnit: "each",
  category: null,
  allergens: null,
  offeredModifiers: [doneness, sauce, side, cheese],
};
