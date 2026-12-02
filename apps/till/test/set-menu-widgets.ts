import {
  setMenuCopyOf,
  type BillSetMenuState,
  type MenuOfferVariant,
  type ServedSetMenuCopy,
  type ServedSetMenuOffer,
} from "@waitron/shared";
import type { OrderLine } from "../src/state/working-order.js";
import type { MenuFilters } from "../src/menu-filter.js";
import { setMenuChoice } from "../src/widgets/set-menu-filter.js";
import type { TillSetMenuFolder } from "../src/widgets/set-menu-folder.js";

export const courses = { starter: "Starter", main: "Main", drink: "Drink" };

function dish(id: string, name: string, course: string, price: string): ServedSetMenuOffer {
  return {
    id,
    productId: `product-${id}`,
    grossPrice: null,
    menuName: "Lunch",
    placements: [[]],
    menuId: "lunch",
    name,
    kitchenName: `${name} for kitchen`,
    customerName: { en: `${name} for customers` },
    ordering: "not_sold_separately",
    available: true,
    image: null,
    description: null,
    category: null,
    allergens: null,
    diet: null,
    dietOverride: null,
    dietaryDeclarations: [],
    courseId: course,
    unit: {
      id: "each",
      staffName: "Each",
      staffAbbreviation: "ea",
      name: { en: "each" },
      abbreviation: { en: "ea" },
      precision: 0,
      hardwareUnit: null,
    },
    offeredModifiers: [],
    variants: [],
    unitPrice: price,
    countsAsCourseId: course,
    variantCountsAs: {},
  };
}

const soup = dish("soup", "Soup", "starter", "0.00");
const sirloin = dish("sirloin", "Sirloin", "main", "5.00");

export const daily: ServedSetMenuCopy = {
  key: "daily-copy",
  menuId: "daily",
  name: "Daily menu",
  changedAt: "2026-11-19T10:00:00Z",
  terms: {
    price: "14.00",
    names: {},
    lines: [
      { id: "starters", count: 2, courseIds: ["starter"] },
      { id: "mains", count: 1, courseIds: ["main", "starter"] },
      { id: "drinks", count: 1, courseIds: ["drink"] },
    ],
  },
  structure: { members: [] },
  offers: [
    soup,
    sirloin,
    { ...dish("ham", "Ham", "starter", "3.00"), unit: { ...soup.unit, measure: true } },
    { ...dish("water", "Water", "drink", "0.00"), available: false },
  ],
};

export const special: ServedSetMenuCopy = {
  ...daily,
  key: "special-copy",
  menuId: "special",
  name: "Special menu",
  terms: {
    ...daily.terms,
    price: "19.00",
    lines: [{ id: "special-main", count: 1, courseIds: ["main"] }],
  },
  offers: [{ ...sirloin, unitPrice: "0.00" }, dish("sea-bass", "Sea bass", "main", "0.00")],
};

/** A set menu with one Starter line and one Main line, where Squid's small size counts as a
 * starter and its large size as a main, holding `allergens.small` and `allergens.large`. Squid's
 * small size is the Starter line's only choice; Sirloin, a main, declares no allergens. */
export function splitSquid(allergens: {
  small: ServedSetMenuOffer["allergens"];
  large: ServedSetMenuOffer["allergens"];
}): ServedSetMenuCopy {
  const squid = dish("squid", "Squid", "starter", "0.00");
  const size = (id: string, held: ServedSetMenuOffer["allergens"]): MenuOfferVariant => ({
    id,
    name: id,
    customerName: null,
    kitchenName: null,
    image: null,
    unitPrice: "0.00",
    menuPrice: null,
    available: true,
    unit: squid.unit,
    pricingUnit: "each",
    category: null,
    allergens: held,
    diet: null,
    dietOverride: null,
    dietaryDeclarations: [],
    courseId: null,
  });
  return {
    ...special,
    key: "tasting-copy",
    menuId: "tasting",
    name: "Tasting menu",
    terms: {
      ...special.terms,
      lines: [
        { id: "tasting-starter", count: 1, courseIds: ["starter"] },
        { id: "tasting-main", count: 1, courseIds: ["main"] },
      ],
    },
    offers: [
      {
        ...squid,
        countsAsCourseId: null,
        variants: [size("squid-small", allergens.small), size("squid-large", allergens.large)],
        variantCountsAs: { "squid-small": "starter", "squid-large": "main" },
      },
      { ...sirloin, allergens: {} },
    ],
  };
}

export const bill: BillSetMenuState = {
  recorded: { daily: "lunch", special: "lunch" },
  exact: true,
  copies: [setMenuCopyOf(daily, "lunch"), setMenuCopyOf(special, "lunch")],
  setMenus: [
    { lineId: "daily-1", lineNo: 1, copyId: daily.key },
    { lineId: "daily-2", lineNo: 2, copyId: daily.key },
    { lineId: "special-1", lineNo: 3, copyId: special.key },
  ],
  dishes: [
    {
      lineId: "sent-sirloin",
      setMenuLineId: "daily-1",
      place: 1,
      productId: sirloin.productId,
      variantId: null,
      priceCents: 500,
      countsAsCourseId: "main",
      movable: true,
    },
  ],
};

export const seaBass: OrderLine = {
  draftLineId: "fresh-sea-bass",
  setMenuId: special.menuId,
  product: {
    id: "product-sea-bass",
    name: "Sea bass",
    unitPrice: "0.00",
    pricingUnit: "each",
    category: null,
    allergens: null,
  },
  quantity: "1",
};

/** A folder's `choiceOf` judged under `filters` alone, with no corrected copy of the bill's. */
export const filtered =
  (filters: MenuFilters): TillSetMenuFolder["choiceOf"] =>
  (pick) =>
    setMenuChoice(pick, filters);
