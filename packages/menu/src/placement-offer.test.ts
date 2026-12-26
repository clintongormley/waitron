import { expect, it } from "vitest";
import { mainMenuOffers, placementOffer, placementSetOffer } from "./placement-offer.js";

const versions = new Map([["lunch", "v2"]]);
const source = {
  id: "original",
  productId: "soup",
  menuId: "lunch",
  available: true,
  allergens: { milk: {}, eggs: {} },
  variants: [],
  offeredModifiers: [],
};
const other = { ...source, id: "other", allergens: { eggs: {}, milk: {} } };

it("prefers the original item even when a different match comes first", () => {
  expect(placementOffer(source, null, [], [other, source], versions)).toEqual({
    menuItemId: "original",
    menuVersionId: "v2",
  });
});

it("takes the only available match on an orderable menu", () => {
  const offers = [
    { ...source, menuId: "closed" },
    { ...other, id: "gone", available: false },
    { ...other, id: "bread", productId: "bread" },
    other,
  ];
  expect(placementOffer(source, null, [], offers, versions)).toEqual({
    menuItemId: "other",
    menuVersionId: "v2",
  });
});

it("refuses competing matches before comparing declarations", () => {
  expect(
    placementOffer(source, null, [], [other, { ...other, id: "third", allergens: null }], versions),
  ).toBe("ambiguous");
});

const large = { id: "large", available: true, allergens: null };
const dish = { ...source, variants: [large] };
it("chooses the destination main size even when the staff entry survives", () => {
  const staff = { ...dish, menuId: "staff" };
  const main = { ...dish, id: "main" };
  const live = new Map([...versions, ["staff", "v1"] as const]);
  const place = (entry: Parameters<typeof placementOffer>[3][number]) =>
    placementOffer(staff, "large", [], [staff, entry], live, live, "lunch");
  expect(place(main)).toEqual({ menuItemId: "main", menuVersionId: "v2" });
  expect(place({ ...main, variants: [{ ...large, id: "small" }] })).toEqual({
    menuItemId: "original",
    menuVersionId: "v1",
  });
  expect(place({ ...main, available: false })).toBe("missing");
  expect(place({ ...main, allergens: null })).toBe("allergens");
});

it("requires the selected variant to be available", () => {
  const variants = [
    { ...large, id: "small" },
    { ...large, available: false },
  ];
  const offers = [other, { ...other, variants }];
  expect(placementOffer(dish, "large", [], offers, versions)).toBe("missing");
});

it("checks the dish and selected variant separately, including unreviewed allergens", () => {
  const match = { ...other, variants: [large] };
  expect(placementOffer(dish, "large", [], [match], versions)).toEqual({
    menuItemId: "other",
    menuVersionId: "v2",
  });
  const changed = { ...match, allergens: { milk: {} } };
  const reviewed = { ...match, variants: [{ ...large, allergens: {} }] };
  expect(placementOffer(dish, "large", [], [changed], versions)).toBe("allergens");
  expect(placementOffer(dish, "large", [], [reviewed], versions)).toBe("allergens");
});

it("compares only chosen extras and ignores the order of declared kinds", () => {
  const extras = (kinds: ("wheat" | "rye")[]) => [
    {
      kind: "extras" as const,
      id: "sides",
      items: [{ productId: "bread", addAllergens: { gluten: { kinds } } }],
    },
  ];
  const original = { ...source, offeredModifiers: extras(["wheat", "rye"]) };
  const chosen = [{ listId: "sides", productId: "bread" }];
  const changed = { ...other, offeredModifiers: extras(["wheat"]) };
  expect(placementOffer(original, null, chosen, [other], versions)).toEqual({
    missingExtra: "bread",
  });
  expect(placementOffer(original, null, chosen, [changed], versions)).toBe("allergens");
  expect(placementOffer(original, null, [], [changed], versions)).toEqual({
    menuItemId: "other",
    menuVersionId: "v2",
  });
  const reordered = { ...other, offeredModifiers: extras(["rye", "wheat"]) };
  expect(placementOffer(original, null, chosen, [reordered], versions)).toEqual({
    menuItemId: "other",
    menuVersionId: "v2",
  });
});

it.each([
  ["table Burger sold out", false, true],
  ["table Salad at 14:02", true, false],
  ["table Toast at 14:02", true, false],
  ["table Salad at 13:58", true, true],
  ["counter cake sold out", false, true],
  ["counter Salad at 14:02", true, false],
] as const)("keeps the original entry for the destination checks: %s", (_, available, open) => {
  const item = { ...source, available };
  expect(
    placementOffer(
      source,
      null,
      [],
      [other, item],
      versions,
      open ? new Set(["lunch"]) : new Set(),
    ),
  ).toEqual({
    menuItemId: source.id,
    menuVersionId: "v2",
  });
});

it("keeps a staff dish when the main menu lists it only as an extra", () => {
  const staff = { ...source, menuId: "staff" };
  const extra = { ...other, ordering: "not_sold_separately" as const };
  const live = new Map([...versions, ["staff", "staff-v1"] as const]);
  expect.soft(mainMenuOffers([staff, extra])("lunch", staff, null)).toBe(staff);
  expect(placementOffer(staff, null, [], [staff, extra], live, live, "lunch")).toEqual({
    menuItemId: staff.id,
    menuVersionId: "staff-v1",
  });
});

it("keeps a set-only dish with its own item, variant, extras and declarations", () => {
  const dish = { ...source, ordering: "not_sold_separately" };
  const place = (offer: Parameters<typeof placementSetOffer>[3]) =>
    placementSetOffer(dish, null, [], offer, "v2");
  expect(place(dish)).toEqual({ menuItemId: "original", menuVersionId: "v2" });
  expect(place(undefined)).toBe("missing");
  expect(place(other)).toBe("missing");
  expect(place({ ...dish, productId: "bread" })).toBe("missing");
  expect(place({ ...dish, available: false })).toBe("unavailable");
  expect(
    placementSetOffer(
      dish,
      "large",
      [],
      { ...dish, variants: [{ ...large, available: false }] },
      "v2",
    ),
  ).toBe("unavailable");
  expect(place({ ...dish, allergens: null })).toBe("allergens");
  expect(placementSetOffer(dish, "large", [], dish, "v2")).toBe("missing");
  expect(
    placementSetOffer(dish, null, [{ listId: "side", productId: "bread" }], dish, "v2"),
  ).toEqual({ missingExtra: "bread" });
});
