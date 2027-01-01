import { expect, it, vi } from "vitest";
import type { MenuStructure, MenuStructureNode } from "../api/menu-api.js";
import type { MenuPriceRow } from "@waitron/shared";
import { MenuStructureDraft } from "./menu-structure-draft.js";
import { combinedFixture } from "./test-helpers.js";
import type { Product } from "../api/client.js";

const product = (memberId: string): MenuStructureNode => ({
  memberId,
  ref: { kind: "product", productId: "coffee" },
});

const included: MenuStructureNode = {
  memberId: "include",
  ref: { kind: "section", sectionId: "drinks-root" },
  includedMenuId: "drinks",
  folder: { showAsFolder: true, overrides: {} },
  children: [product("inside")],
};

function tree(...nodes: MenuStructureNode[]): MenuStructure {
  return {
    rootSectionId: "root",
    root: { id: "root", internalName: "Lunch", names: {}, color: null, image: null, members: [] },
    nodes,
    includable: [],
    placeableSetMenus: [],
    includedBy: [],
  };
}

function coffee(price: string): MenuPriceRow {
  return {
    menuItemId: "coffee-item",
    productId: "coffee",
    name: "Coffee",
    categoryId: null,
    placements: [["drinks-root"]],
    override: price,
    effectivePrice: price,
    available: false,
    variants: [],
    combined: combinedFixture("coffee", price, [], price, "3.00", {}),
  };
}

it("keeps one placement when append names a product the list already holds", () => {
  const draft = new MenuStructureDraft();
  draft.accept(tree(product("first")), []);
  draft.append("root", [product("second")]);
  expect(draft.input().rows).toEqual([{ id: "first", ...product("first").ref }]);
  expect(draft.dirty).toBe(false);
});

it.each(["inner", "missing"])("keeps the section when a move cannot reach %s", (destination) => {
  const draft = new MenuStructureDraft();
  draft.accept(
    tree({
      memberId: "outer-row",
      ref: { kind: "section", sectionId: "outer" },
      children: [
        {
          memberId: "inner-row",
          ref: { kind: "section", sectionId: "inner" },
          children: [product("one")],
        },
      ],
    }),
    [],
  );
  const before = draft.input();
  expect(draft.move([{ listId: "root", memberId: "outer-row" }], destination)).toBe(false);
  expect(draft.input()).toEqual(before);
  expect(draft.dirty).toBe(false);
});

it("preserves an explicit price with only an included placement, even while sold out", () => {
  const draft = new MenuStructureDraft();
  draft.accept(tree(included), [coffee("4.00")]);
  draft.append("root", [{ memberId: "chips", ref: { kind: "product", productId: "chips" } }]);
  expect(draft.input().prices).toEqual([{ productId: "coffee", price: "4.00" }]);
  expect(draft.input().rows[0]).toEqual({
    id: "include",
    kind: "include",
    menuId: "drinks",
    folder: included.folder,
  });
});

it("keeps an included product eligible for Edit before its own photo placement is saved", () => {
  const draft = new MenuStructureDraft();
  draft.accept(tree(included), []);
  draft.append("root", [product("own")]);
  expect(draft.savedProductIds()).toEqual(new Set(["coffee"]));
  expect(draft.savedProductIds(true)).toEqual(new Set());
  draft.accept(tree(included, product("own")), []);
  expect(draft.savedProductIds(true)).toEqual(new Set(["coffee"]));
});

it("leaves the arrangement alone if a selected member disappeared before a move", () => {
  const draft = new MenuStructureDraft();
  draft.accept(tree(product("first"), included), []);
  const before = draft.input();

  expect(
    draft.move(
      [
        { listId: "root", memberId: "first" },
        { listId: "root", memberId: "gone" },
      ],
      "root",
    ),
  ).toBe(false);
  expect(draft.input()).toEqual(before);
  expect(draft.dirty).toBe(false);
});

it("moves a dish into a new empty section without changing an included menu", () => {
  const draft = new MenuStructureDraft();
  draft.accept(
    tree(
      product("first"),
      included,
      {
        memberId: "sides-row",
        ref: { kind: "section", sectionId: "sides" },
        internalName: "Sides",
      },
      {
        memberId: "drinks-row",
        ref: { kind: "section", sectionId: "drinks" },
        internalName: "Drinks",
      },
    ),
    [],
  );
  expect(draft.move([{ listId: "root", memberId: "first" }], "drinks")).toBe(true);
  expect(
    draft
      .input()
      .rows.filter((row) => row.kind === "section")
      .map(({ sectionId, rows }) => [sectionId, rows.map(({ id }) => id)]),
  ).toEqual([
    ["sides", []],
    ["drinks", ["first"]],
  ]);
  expect(draft.structure?.nodes.find(({ memberId }) => memberId === "include")).toEqual(included);
});

it("keeps equivalent price edits clean and changes only the edited variant", () => {
  const draft = new MenuStructureDraft();
  draft.accept(tree(product("first")), [
    {
      ...coffee("4.00"),
      override: null,
      variants: [
        { variantId: "small", price: "4.00", available: true },
        { variantId: "large", price: "5.00", available: true },
      ],
    },
  ]);

  draft.setPrice("coffee", "small", " 4.0 ");
  expect(draft.priceChanged("coffee", "small")).toBe(false);
  expect(draft.dirty).toBe(false);
  draft.setPrice("coffee", "small", "4.25");
  expect(draft.input().prices).toEqual([
    { productId: "coffee", variantId: "small", price: "4.25" },
    { productId: "coffee", variantId: "large", price: "5.00" },
  ]);
});

it("omits the price only when its last placement is removed and restores it if re-added", () => {
  const draft = new MenuStructureDraft();
  draft.accept(tree(included, product("outside")), [coffee("4.00")]);
  draft.remove([{ listId: "root", memberId: "outside" }]);
  expect(draft.input().prices).toEqual([{ productId: "coffee", price: "4.00" }]);
  draft.remove([{ listId: "root", memberId: "include" }]);
  expect(draft.input().prices).toEqual([]);
  draft.append("root", [product("new")]);
  expect(draft.input().prices).toEqual([{ productId: "coffee", price: "4.00" }]);
});

it("refreshes saved prices when clean and holds the manager's values while dirty", () => {
  const draft = new MenuStructureDraft();
  draft.accept(tree(included), [coffee("4.00")]);
  draft.accept(tree(included), [coffee("5.00")]);
  expect(draft.input().prices).toEqual([{ productId: "coffee", price: "5.00" }]);
  draft.append("root", [product("new")]);
  draft.accept(tree(included), [coffee("6.00")]);
  expect(draft.input().prices).toEqual([{ productId: "coffee", price: "5.00" }]);
  draft.restore();
  expect(draft.input().prices).toEqual([{ productId: "coffee", price: "6.00" }]);
  expect(draft.input().rows.map(({ id }) => id)).toEqual(["include"]);
});

it("uses a shared price for both placements and reveals the clash when that price is cleared", () => {
  const draft = new MenuStructureDraft();
  draft.accept(tree(included, product("outside")), []);
  const catalog = [{ id: "coffee", unitPrice: "3.00", variants: [] }] as unknown as Product[];
  draft.include("drinks", tree(product("inside")), [coffee("4.00")]);
  expect(draft.offers(catalog, new Map([["drinks", "Drinks"]])).get("coffee")?.price.state).toBe(
    "clash",
  );
  draft.setPrice("coffee", undefined, "3.50");
  expect(draft.input().prices).toEqual([{ productId: "coffee", price: "3.50" }]);
  expect(draft.offers(catalog, new Map()).get("coffee")?.price).toMatchObject({
    state: "decided",
    source: { kind: "own" },
    value: "3.50",
  });
  draft.setPrice("coffee", undefined, "");
  expect(draft.offers(catalog, new Map()).get("coffee")?.price.state).toBe("clash");
});

it("keeps a second included menu's saved arrangement until its own refresh", () => {
  const desserts: MenuStructureNode = {
    ...included,
    memberId: "desserts-include",
    includedMenuId: "desserts",
    ref: { kind: "section", sectionId: "desserts-root" },
    children: [product("saved-dessert")],
  };
  const draft = new MenuStructureDraft();
  draft.accept(tree(included, desserts), []);
  const arrangement = () =>
    draft.structure?.nodes.map(({ children }) => children?.map(({ memberId }) => memberId));

  draft.include("drinks", tree(product("new-drink")), []);
  expect(arrangement()).toEqual([["new-drink"], ["saved-dessert"]]);
  draft.include("desserts", tree(product("new-dessert")), []);
  expect(arrangement()).toEqual([["new-drink"], ["new-dessert"]]);
});

it("refreshes an included menu's children while holding a dirty draft's existing prices", () => {
  const draft = new MenuStructureDraft();
  draft.accept(tree(included), [coffee("4.00")]);
  draft.append("root", [{ memberId: "chips", ref: { kind: "product", productId: "chips" } }]);
  draft.include("drinks", tree(), []);
  expect(draft.structure?.nodes[0]?.children).toEqual([]);
  expect(draft.input().prices).toEqual([{ productId: "coffee", price: "4.00" }]);
});

it("undoes only the last removal, restoring its price and position", () => {
  const draft = new MenuStructureDraft();
  const tea = { memberId: "tea-row", ref: { kind: "product", productId: "tea" } } as const;
  const water = { memberId: "water-row", ref: { kind: "product", productId: "water" } } as const;
  draft.accept(tree(included, tea, water), [
    { ...coffee("2.00"), productId: "tea" },
    coffee("4.00"),
  ]);
  draft.remove([{ listId: "root", memberId: "tea-row" }]);
  draft.remove([{ listId: "root", memberId: "include" }]);
  expect(draft.input().prices).toEqual([]);

  draft.include("drinks", tree(), []);
  draft.undoRemoval();

  expect(draft.input().rows.map(({ id }) => id)).toEqual(["include", "water-row"]);
  expect(draft.structure?.nodes[0]?.children).toEqual([]);
  expect(draft.input().prices).toEqual([{ productId: "coffee", price: "4.00" }]);
});

const subsequentEdits: Array<[string, (draft: MenuStructureDraft) => void]> = [
  ["price", (draft) => draft.setPrice("coffee", undefined, "3.50")],
  ["move", (draft) => draft.move([{ listId: "root", memberId: "keep" }], "specials")],
  [
    "section",
    (draft) =>
      draft.editSection("specials", {
        internalName: "Seasonal",
        names: {},
        color: null,
        image: null,
      }),
  ],
  ["included menu folder", (draft) => draft.editFolder("root", "include", { showAsFolder: false })],
];

it.each(subsequentEdits)("ends the removal offer after a %s edit", (_, edit) => {
  const draft = new MenuStructureDraft();
  const tea = { memberId: "tea", ref: { kind: "product", productId: "tea" } } as const;
  const specials = {
    memberId: "specials",
    ref: { kind: "section", sectionId: "specials" },
  } as const;
  draft.accept(tree(tea, product("keep"), specials, included), []);
  draft.remove([{ listId: "root", memberId: "tea" }]);
  edit(draft);
  expect(draft.canUndoRemoval).toBe(false);
});

it("raises each active size once across placements and undoes back to the typed price", () => {
  const draft = new MenuStructureDraft();
  draft.accept(tree(included, product("outside")), []);
  draft.include("drinks", tree(product("inside")), [coffee("3.00")]);
  const products = [
    {
      id: "coffee",
      unitPrice: "3.00",
      variants: [
        { id: "small", unitPrice: "6.00" },
        { id: "large", unitPrice: "8.00" },
        { id: "old", active: false },
      ],
    },
  ] as unknown as Product[];
  draft.setPrice("coffee", "large", "8.05");
  const before = draft.input();
  expect(draft.raisePrices(products, "10", true, draft.setPrice.bind(draft))).toBe(2);
  expect(draft.input().prices).toEqual([
    { productId: "coffee", variantId: "large", price: "8.86" },
    { productId: "coffee", variantId: "small", price: "6.60" },
  ]);
  draft.undoRemoval();
  expect(draft.input()).toEqual(before);
});

it("leaves all prices alone for an unloaded menu, a clash, an invalid increase or overflow", () => {
  const draft = new MenuStructureDraft();
  draft.accept(tree(product("outside"), included), []);
  const products = [{ id: "coffee", unitPrice: "3.00" }] as Product[];
  const blocked = vi.fn();
  const raise = (amount: string) =>
    draft.raisePrices(products, amount, false, draft.setPrice.bind(draft), blocked);
  expect(raise("1")).toBe(0);
  expect(blocked).toHaveBeenCalledWith("unloaded", "drinks");
  draft.include("drinks", tree(product("inside")), [coffee("4.00")]);
  expect(raise("1")).toBe(0);
  expect(blocked).toHaveBeenCalledWith("clash", "coffee");
  expect(draft.dirty).toBe(false);
  draft.setPrice("coffee", undefined, "007");
  expect(raise("1")).toBe(0);
  expect(blocked).toHaveBeenCalledWith("invalid", "coffee");
  expect(draft.price("coffee")).toBe("007");
  draft.setPrice("coffee", undefined, "3.50");
  for (const amount of ["", "0", "-1", "9999999999"]) expect(raise(amount)).toBe(0);
  expect(draft.price("coffee")).toBe("3.50");
  expect(raise("1.00")).toBe(1);
  expect(draft.price("coffee")).toBe("4.50");
});

it("keeps a rounded-away increase inherited and counts only the price that rose", () => {
  const draft = new MenuStructureDraft();
  draft.accept(tree(included, product("outside")), []);
  draft.include("drinks", tree(product("inside")), [coffee("3.00")]);
  const products = [
    {
      id: "coffee",
      unitPrice: "3.00",
      variants: [
        { id: "small", unitPrice: "0.10" },
        { id: "large", unitPrice: "8.00" },
      ],
    },
  ] as unknown as Product[];
  const raise = (delta: string) =>
    draft.raisePrices(products, delta, true, draft.setPrice.bind(draft));
  expect(raise("0.01")).toBe(0);
  expect(draft.dirty).toBe(false);
  expect(raise("1")).toBe(1);
  expect(draft.input().prices).toEqual([
    { productId: "coffee", variantId: "large", price: "8.08" },
  ]);
});

it.each(["section", "included_menu"] as const)(
  "sends a %s review once even if Undo left the names unchanged",
  (kind) => {
    const draft = new MenuStructureDraft();
    const details = { internalName: "Sides", names: {}, color: null, image: null };
    draft.accept(
      tree(
        kind === "included_menu"
          ? included
          : { ...details, memberId: "row", ref: { kind: "section", sectionId: "s" } },
      ),
      [],
    );
    const reviewedNames = {
      edits: [
        {
          kind,
          id: kind === "section" ? "s" : "include",
          language: "es",
          field: "name" as const,
          expected: "saved",
          text: null,
          suggestionId: "offer",
        },
      ],
    };
    if (kind === "section") draft.editSection("s", { ...details, reviewedNames });
    else draft.editFolder("root", "include", { showAsFolder: true, reviewedNames });
    expect(draft.dirty).toBe(true);
    expect(draft.input()).toMatchObject({ reviewedNames });
    draft.commit();
    expect(draft.dirty).toBe(false);
    expect(draft.input()).not.toHaveProperty("reviewedNames");
  },
);
