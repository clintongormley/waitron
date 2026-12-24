import { expect, it } from "vitest";
import type { FrozenExtraItem, FrozenOffer, MenuDocument } from "./menu-document-types.js";
import {
  isCustomerMenuAddress,
  isCustomerMenuFontFile,
  publicGuestMenu as prepareGuestMenu,
} from "./guest-menu.js";

const unit = {
  id: "each",
  staffName: "Internal unit",
  staffAbbreviation: "iu",
  name: { en: "Each" },
  abbreviation: { en: "ea" },
  precision: 0,
  hardwareUnit: null,
};
const offer: FrozenOffer = {
  id: "item",
  menuId: "private-menu",
  productId: "private-product",
  menuName: "Internal menu",
  name: "Internal soup",
  customerName: { en: "Soup", es: "Soup ES" },
  kitchenName: "KITCHEN SOUP",
  unitPrice: "4.00",
  grossPrice: "99.00",
  unit,
  allergens: null,
  diet: null,
  dietOverride: null,
  dietaryDeclarations: [],
  description: { en: "Hot soup" },
  image: "private.jpg",
  placements: [[]],
  variants: [],
  offeredModifiers: [],
};
function document(dish: FrozenOffer = offer): MenuDocument {
  return {
    format: 9,
    menuNames: {},
    menuId: "private-menu",
    menuName: "Lunch",
    includedMenuHashes: { secret: "hash" },
    home: {
      shortcuts: [],
      order: "menu_first",
    },
    root: { members: [{ kind: "product", menuItemId: "item", productId: "private-product" }] },
    offers: { item: dish },
  };
}
const eachUnitId = "canonical-each";
const publicGuestMenu = (
  doc: MenuDocument,
  languages: Parameters<typeof prepareGuestMenu>[1],
  requested: string | readonly string[],
) => prepareGuestMenu(doc, languages, requested, eachUnitId);

const config = { defaultLanguage: "en", languages: ["en", "es", "de"] };
const project = (dish = offer, language = "es") =>
  publicGuestMenu(document(dish), config, language);

it("allows only resolved guest content, with the effective price and reviewed state", () => {
  expect(project()).toEqual({
    name: "Lunch",
    language: "es",
    languages: ["en", "es", "de"],
    members: [
      {
        kind: "product",
        name: "Soup ES",
        description: "Hot soup",
        image: "private.jpg",
        price: { min: "4.00", max: "4.00" },
        unit: "ea",
        allergens: null,
        dietary: [],
        variants: [],
        modifiers: [],
      },
    ],
  });
});

it("identifies a one-tap offer only in an ordering menu", () => {
  const doc = document({ ...offer, unit: { ...unit, id: eachUnitId } });
  doc.root.members.push({ kind: "product", menuItemId: "hidden", productId: "staff" });
  doc.offers.hidden = { ...offer, ordering: "staff_only" };
  const order = prepareGuestMenu(doc, config, "en", eachUnitId, {
    edition: "lunch",
    maxQuantity: 4,
  });
  expect(order.ordering).toEqual({ edition: "lunch", maxQuantity: 4 });
  expect(order.members).toMatchObject([
    {
      menuItemId: "item",
      productId: offer.productId,
      dishId: offer.productId,
      counted: true,
      name: "Soup",
      unit: "",
    },
  ]);
  expect(
    prepareGuestMenu(doc, config, "en", eachUnitId, "shareable").members[0],
  ).not.toHaveProperty("menuItemId");
});

it("distinguishes counted servings from measured units even with a printed unit", () => {
  const ordering = { edition: "lunch", maxQuantity: 4 };
  const byUnit = (soldUnit: FrozenOffer["unit"]) =>
    prepareGuestMenu(document({ ...offer, unit: soldUnit }), config, "en", eachUnitId, ordering)
      .members[0];
  expect(byUnit(unit)).toMatchObject({ unit: "ea", counted: true });
  expect(byUnit({ ...unit, measure: true })).toMatchObject({ unit: "ea", counted: false });
});

it("adds shareable ids only to dishes listed in the public menu", () => {
  const productId = "e63762b0-da86-4f4e-920b-23de0e97ab33";
  const doc = document({ ...offer, productId });
  doc.root.members = [
    { kind: "product", menuItemId: "item", productId },
    { kind: "product", menuItemId: "hidden", productId: "10000000-0000-4000-8000-000000000001" },
  ];
  doc.offers.hidden = { ...offer, ordering: "staff_only" };

  const published = prepareGuestMenu(doc, config, "es", eachUnitId, "shareable");
  expect(published.members).toHaveLength(1);
  expect(published.members[0]).toMatchObject({ name: "Soup ES", dishId: productId });
  expect(prepareGuestMenu(doc, config, "es", eachUnitId, "online").members[0]).not.toHaveProperty(
    "dishId",
  );
  expect(prepareGuestMenu(doc, config, "es", eachUnitId, "print").members[0]).toMatchObject({
    members: [expect.not.objectContaining({ dishId: expect.anything() })],
  });
});

it("uses the published customer title, shows set-menu cards and leaves hidden standalone dishes out", () => {
  const doc = document({ ...offer, unit: { ...unit, id: eachUnitId } });
  const dish = { kind: "product", menuItemId: "item", productId: "private-product" } as const;
  doc.menuNames = { en: "Lunch for customers", es: "Lunch ES" };
  doc.offers.staff = { ...offer, ordering: "staff_only" };
  doc.offers.extra = { ...offer, ordering: "not_sold_separately" };
  doc.setMenus = {
    fixed: {
      name: "Staff set menu",
      terms: { price: "18.50", names: { en: "Three courses" }, lines: [] },
      courses: {},
      root: { members: [] },
      offers: {},
      changedAt: "2026-11-26T17:00:00.000Z",
    },
  };
  doc.setMenus.plain = {
    ...doc.setMenus.fixed!,
    name: "Seasonal menu",
    terms: { price: "20.00", names: {}, lines: [] },
  };
  doc.root.members = [
    {
      kind: "section",
      sectionId: "hidden",
      internalName: "Hidden choices",
      names: {},
      image: null,
      color: null,
      members: [
        { ...dish, menuItemId: "staff" },
        { ...dish, menuItemId: "extra" },
      ],
    },
    dish,
    { kind: "set_menu", menuId: "fixed", name: "Staff placement" },
    { kind: "set_menu", menuId: "plain", name: "Another placement" },
  ];

  expect(publicGuestMenu(doc, config, "ja")).toEqual({
    name: "Lunch for customers",
    language: "en",
    languages: ["en", "es", "de"],
    members: [
      {
        kind: "product",
        name: "Soup",
        description: "Hot soup",
        price: { min: "4.00", max: "4.00" },
        image: "private.jpg",
        unit: "",
        allergens: null,
        dietary: [],
        variants: [],
        modifiers: [],
      },
      { kind: "set_menu", name: "Three courses", price: "18.50", lines: [] },
      { kind: "set_menu", name: "Seasonal menu", price: "20.00", lines: [] },
    ],
  });
});

it.each([false, true])("puts loose dishes in a print row (%s)", (included) => {
  const doc = document();
  const [dish] = doc.root.members;
  doc.offers.sectionItem = { ...offer, customerName: { en: "Toast" } };
  doc.offers.looseItem = { ...offer, customerName: { en: "Nuts" } };
  doc.root.members = [
    {
      kind: "section",
      sectionId: "first",
      internalName: "Starters",
      names: {},
      image: null,
      color: null,
      members: [{ kind: "product", productId: "toast", menuItemId: "sectionItem" }],
    },
    included
      ? {
          kind: "section",
          direct: true,
          sectionId: "include",
          internalName: "Included menu",
          names: {},
          image: null,
          color: null,
          members: [dish!],
        }
      : dish!,
    { kind: "product", productId: "nuts", menuItemId: "looseItem" },
  ];
  expect(publicGuestMenu(doc, config, "en").members.map(({ name }) => name)).toEqual([
    "Starters",
    "Soup",
    "Nuts",
  ]);
  const print = prepareGuestMenu(doc, config, "en", eachUnitId, "print");
  expect(print.members.map(({ name }) => name)).toEqual(
    included ? ["", "Starters", "Included menu"] : ["", "Starters"],
  );
  expect(print.members[0]).toMatchObject({
    kind: "section",
    printSectionId: doc.menuId,
    members: (included ? ["Nuts"] : ["Soup", "Nuts"]).map((name) => ({ name })),
  });
  expect(print.members.find(({ name }) => name === "Starters")).toMatchObject({
    printSectionId: "first",
  });
  if (included) {
    const include = print.members.at(-1);
    expect(include).toMatchObject({
      printSectionId: "include",
      members: [{ name: "Soup" }],
    });
    expect(include).not.toHaveProperty("direct");
  }
});

it("projects set-menu choices from their published courses, supplements and declarations", () => {
  const doc = document();
  const placed = (menuItemId: string) => ({
    kind: "product" as const,
    menuItemId,
    productId: "product-" + menuItemId,
  });
  const choice = { ...offer, countsAsCourseId: "main", variants: [] };
  doc.root.members = [{ kind: "set_menu", menuId: "fixed", name: "Staff placement" }];
  doc.setMenus = {
    fixed: {
      name: "Lunch set",
      changedAt: "2026-11-26T17:00:00.000Z",
      terms: {
        price: "18.50",
        names: {},
        lines: [
          { id: "start", count: 2, courseIds: ["soup", "main"] },
          { id: "end", count: 1, courseIds: ["dessert"] },
        ],
      },
      courses: {
        main: { name: "Mains", names: { en: "Main course" } },
        soup: { name: "Soup course", names: { es: "Soup course ES" } },
        dessert: { name: "Dessert", names: {} },
      },
      root: { members: ["bread", "soup", "staff"].map(placed) },
      offers: {
        soup: {
          ...choice,
          countsAsCourseId: null,
          allergens: { milk: {} },
          unitPrice: "2.50",
          variants: [
            {
              ...offer,
              id: "cup",
              name: "Staff cup",
              customerName: { en: "Cup" },
              countsAsCourseId: "soup",
              unitPrice: "2.50",
              menuPrice: null,
              pricingUnit: "each",
              allergens: { gluten: { kinds: ["wheat"] } },
            },
            {
              ...offer,
              id: "sweet",
              name: "Sweet",
              customerName: null,
              countsAsCourseId: "dessert",
              unitPrice: "0.00",
              menuPrice: null,
              pricingUnit: "each",
              dietaryDeclarations: ["vegan"],
            },
          ],
        },
        bread: {
          ...choice,
          name: "Grilled bread",
          customerName: null,
          ordering: "not_sold_separately",
          unitPrice: "0.00",
          unit: { ...unit, id: eachUnitId },
          allergens: { nuts: { kinds: ["almonds"] } },
        },
        staff: { ...choice, ordering: "staff_only" },
      },
    },
  };

  const ordering = { edition: "lunch", maxQuantity: 4 };
  expect(prepareGuestMenu(doc, config, "es", eachUnitId, ordering).members).toMatchObject([
    {
      setMenuId: "fixed",
      lines: [
        {
          count: 2,
          courseIds: ["soup", "main"],
          choices: [
            {
              menuItemId: "bread",
              productId: "product-bread",
              variantId: null,
              countsAsCourseId: "main",
            },
            {
              menuItemId: "soup",
              productId: "product-soup",
              variantId: "cup",
              countsAsCourseId: "soup",
              price: "2.50",
            },
          ],
        },
        { courseIds: ["dessert"], choices: [{ variantId: "sweet", countsAsCourseId: "dessert" }] },
      ],
    },
  ]);
  doc.setMenus.fixed!.offers.bread!.offeredModifiers = [
    {
      kind: "options",
      id: "cooking",
      name: "Cooking",
      customerName: null,
      kitchenName: null,
      defaultLabelId: null,
      labels: [{ id: "rare", name: "Rare", kitchenName: null, customerName: null }],
    },
  ];
  expect(prepareGuestMenu(doc, config, "es", eachUnitId, ordering).members[0]).toMatchObject({
    setMenuId: "fixed",
    lines: [
      {
        choices: [
          {
            menuItemId: "bread",
            modifiers: [
              { kind: "options", listId: "cooking", labels: ["Rare"], labelIds: ["rare"] },
            ],
          },
          { menuItemId: "soup" },
        ],
      },
      { courseIds: ["dessert"] },
    ],
  });
  expect(publicGuestMenu(doc, config, "es").members).toEqual([
    {
      kind: "set_menu",
      name: "Lunch set",
      price: "18.50",
      lines: [
        {
          count: 2,
          courses: ["Soup course ES", "Main course"],
          choices: [
            {
              name: "Grilled bread",
              price: "0.00",
              unit: "",
              allergens: { nuts: { kinds: ["almonds"] } },
              dietary: [],
            },
            {
              name: "Soup ES (Cup)",
              price: "2.50",
              unit: "ea",
              allergens: { gluten: { kinds: ["wheat"] } },
              dietary: [],
            },
          ],
        },
        {
          count: 1,
          courses: ["Dessert"],
          choices: [
            {
              name: "Soup ES (Sweet)",
              price: "0.00",
              unit: "ea",
              allergens: null,
              dietary: ["vegan"],
            },
          ],
        },
      ],
    },
  ]);
});
it("sends the selling precision and scale unit for the dish and its variants only when ordering", () => {
  const kg = { ...unit, id: "mass", precision: 3, hardwareUnit: "kg" as const };
  const doc = document({
    ...offer,
    unit: kg,
    variants: [
      {
        ...offer,
        id: "cut",
        unit: { ...unit, id: "grams", hardwareUnit: "g" },
        menuPrice: null,
        pricingUnit: "weight",
      },
    ],
  });
  const ordering = { edition: "lunch", maxQuantity: 4 };
  expect(prepareGuestMenu(doc, config, "en", eachUnitId, ordering).members[0]).toMatchObject({
    measure: { id: "mass", precision: 3, hardwareUnit: "kg" },
    variants: [{ measure: { id: "grams", precision: 0, hardwareUnit: "g" } }],
  });
  expect(prepareGuestMenu(doc, config, "en", eachUnitId).members[0]).not.toHaveProperty("measure");
  expect(prepareGuestMenu(doc, config, "en", eachUnitId).members[0]).not.toHaveProperty(
    "variants.0.measure",
  );
});

it("resolves parent and variant names independently and prices each variant", () => {
  const dish: FrozenOffer = {
    ...offer,
    variants: [
      {
        ...offer,
        id: "size",
        name: "Large staff",
        customerName: null,
        menuPrice: "88.00",
        unitPrice: "6.00",
        pricingUnit: "each" as const,
        allergens: { gluten: { kinds: ["wheat" as const] } },
        dietaryDeclarations: ["vegan" as const],
      },
      {
        ...offer,
        id: "small",
        name: "Small staff",
        customerName: { en: "Small" },
        menuPrice: null,
        unitPrice: "3.00",
        pricingUnit: "each" as const,
        allergens: {},
        dietaryDeclarations: [],
      },
    ],
  };
  const ordering = { edition: "lunch", maxQuantity: 4 };
  expect(
    prepareGuestMenu(document(dish), config, "en", eachUnitId, ordering).members[0],
  ).toMatchObject({
    variants: [{ variantId: "size" }, { variantId: "small" }],
  });
  const item = project(dish).members[0]!;
  expect(item).not.toHaveProperty("variants.0.variantId");
  expect(item).toMatchObject({
    name: "Soup ES",
    price: { min: "3.00", max: "6.00" },
    variants: [
      {
        name: "Large staff",
        price: "6.00",
        allergens: { gluten: { kinds: ["wheat"] } },
        dietary: ["vegan"],
      },
      { name: "Small", price: "3.00", allergens: {}, dietary: [] },
    ],
  });
  expect(JSON.stringify(item)).not.toContain("KITCHEN");
});
it("keeps section order and direct includes when a set-menu placement has no published copy", () => {
  const doc = document();
  const member = doc.root.members[0]!;
  doc.root.members = [
    {
      kind: "section",
      sectionId: "private",
      internalName: "Staff starter",
      names: { es: "Starters ES" },
      image: "private.jpg",
      color: "red",
      members: [member],
    },
    { kind: "set_menu", menuId: "fixed-price-menu", name: "Set menu" },
    {
      kind: "section",
      direct: true,
      sectionId: "included",
      includedMenu: { id: "hidden", name: "Hidden menu" },
      internalName: "Hidden folder",
      names: {},
      image: null,
      color: null,
      members: [member],
    },
    member,
  ];
  expect(publicGuestMenu(doc, config, "es").members.map((m) => [m.kind, m.name])).toEqual([
    ["section", "Starters ES"],
    ["product", "Soup ES"],
    ["product", "Soup ES"],
  ]);
});
it.each<{
  unitKind: string;
  frozenUnit: FrozenExtraItem["unit"];
  displayUnit: { unit: string; servingUnit?: string };
}>([
  {
    unitKind: "a serving",
    frozenUnit: { ...unit, name: { en: "Serving", es: "Portion" }, precision: 2, measure: false },
    displayUnit: { unit: "ea", servingUnit: "Portion" },
  },
  {
    unitKind: "a measure with no unit code",
    frozenUnit: { ...unit, name: { en: "Litre" }, abbreviation: { en: "l" }, measure: true },
    displayUnit: { unit: "l" },
  },
  {
    unitKind: "the canonical Each unit",
    frozenUnit: { ...unit, id: eachUnitId, measure: false },
    displayUnit: { unit: "" },
  },
  { unitKind: "a published unit without the flag", frozenUnit: unit, displayUnit: { unit: "ea" } },
])("$unitKind keeps extra declarations", ({ frozenUnit, displayUnit }) => {
  const dish: FrozenOffer = {
    ...offer,
    offeredModifiers: [
      {
        kind: "extras",
        id: "list",
        name: "Internal extras",
        customerName: { en: "Extras" },
        kitchenName: "KITCHEN LIST",
        minPicks: 0,
        maxPicks: 2,
        items: [
          {
            productId: "extra",
            presentation: {
              name: "Staff bread",
              customerName: { es: "Bread ES", en: "chips", "en-US": "fries" },
              kitchenName: "KITCHEN BREAD",
              variantName: "Staff size",
              variantCustomerName: null,
              variantKitchenName: "KITCHEN SIZE",
            },
            portion: "2.000",
            unit: frozenUnit,
            name: "Ignore combined",
            customerName: null,
            kitchenName: "KITCHEN",
            price: "1.50",
            maxQuantity: 2,
            preselected: false,
            addAllergens: { nuts: { kinds: ["almonds"] } },
            suitableFor: ["vegetarian"],
            image: "private.jpg",
          },
        ],
      },
      {
        kind: "options",
        id: "option",
        name: "Internal cook",
        customerName: { en: "Cooking" },
        kitchenName: "KITCHEN",
        defaultLabelId: "label",
        labels: [
          {
            id: "label",
            name: "Internal rare",
            customerName: { en: "Rare" },
            kitchenName: "KITCHEN",
          },
        ],
      },
    ],
  };
  const ordering = { edition: "lunch", maxQuantity: 4 };
  expect(
    prepareGuestMenu(document(dish), config, "en", eachUnitId, ordering).members[0],
  ).toMatchObject({
    modifiers: [
      { listId: "list", minPicks: 0, maxPicks: 2, items: [{ productId: "extra", maxQuantity: 2 }] },
      { listId: "option", labelIds: ["label"], defaultLabelId: "label" },
    ],
  });
  const item = project(dish).members[0]!;
  if (item.kind !== "product") throw new Error("Expected a dish");
  expect(item.modifiers).toEqual([
    {
      kind: "extras",
      name: "Extras",
      items: [
        {
          name: "Bread ES (Staff size)",
          price: "1.50",
          portion: "2.000",
          ...displayUnit,
          preselected: false,
          allergens: { nuts: { kinds: ["almonds"] } },
          dietary: ["vegetarian"],
        },
      ],
    },
    { kind: "options", name: "Cooking", labels: ["Rare"] },
  ]);
  const group = dish.offeredModifiers[0]!;
  if (group.kind !== "extras") throw new Error("Expected offered extras");
  group.items[0]!.preselected = true;
  const regional = publicGuestMenu(
    document(dish),
    { defaultLanguage: "en", languages: ["en", "es", "en-US"] },
    "en-US",
  ).members[0]!;
  if (regional.kind !== "product" || regional.modifiers[0]!.kind !== "extras")
    throw new Error("Expected extras");
  expect(regional.modifiers[0].items[0]).toMatchObject({
    name: "fries (Staff size)",
    preselected: true,
  });
});

it("keeps the enabled regional guest page and inherits every unchanged dish name", () => {
  const doc = document({
    ...offer,
    name: "Staff potatoes",
    customerName: { en: "chips", "en-US": "fries" },
  });
  const languages = { defaultLanguage: "en", languages: ["en", "en-US", "es"] };
  expect(publicGuestMenu(doc, languages, "en-US")).toMatchObject({
    language: "en-US",
    members: [{ name: "fries" }],
  });
  for (const language of ["en", "en-GB", "es", "en-CA"]) {
    expect(publicGuestMenu(doc, languages, language).members[0]!.name).toBe("chips");
  }
  expect(publicGuestMenu(document(), languages, "en-US").members[0]!.name).toBe("Soup");
});

it("matches phone preferences before resolving authored text and keeps saved link order", () => {
  const doc = document({
    ...offer,
    customerName: { en: "chips", "en-US": "fries", es: "Spanish potatoes" },
  });
  const config = { defaultLanguage: "es", languages: ["en-US", "es", "en"] };
  for (const [preferences, language, name] of [
    [["fr", "en-US"], "en-US", "fries"],
    [["en-GB", "es"], "en", "chips"],
    [["de"], "es", "Spanish potatoes"],
  ] as const) {
    expect(publicGuestMenu(doc, config, preferences)).toMatchObject({
      language,
      languages: ["en-US", "es", "en"],
      members: [{ name }],
    });
  }
  expect(
    publicGuestMenu(doc, { defaultLanguage: "en-US", languages: ["en", "en-US"] }, "en-AU")
      .language,
  ).toBe("en");
  expect(
    publicGuestMenu(
      doc,
      { defaultLanguage: "en-US", languages: ["en-GB", "en-US", "es"] },
      "en-AU",
    ),
  ).toMatchObject({ language: "en-US", languages: ["en-GB", "en-US", "es"] });
});

it.each([
  ["a", true],
  ["3-course-lunch", true],
  ["a".repeat(63), true],
  ["lunch-", false],
  ["lunch\n", false],
])("checks the customer menu address %j", (address, valid) => {
  expect(isCustomerMenuAddress(address)).toBe(valid);
});

function fontHeader(size = 52, unpacked = 2 * 1024 * 1024): Uint8Array {
  const bytes = new Uint8Array(size);
  const header = new DataView(bytes.buffer);
  header.setUint32(0, 0x774f4632);
  header.setUint32(4, 0x00010000);
  header.setUint32(8, size);
  header.setUint16(12, 1);
  header.setUint32(16, unpacked);
  header.setUint32(20, 2);
  return bytes;
}

it("accepts WOFF2 TrueType and OpenType headers at the size limits", () => {
  const trueType = fontHeader(256 * 1024);
  const openType = fontHeader();
  new DataView(openType.buffer).setUint32(4, 0x4f54544f);
  expect(isCustomerMenuFontFile(trueType)).toBe(true);
  expect(isCustomerMenuFontFile(openType)).toBe(true);
});

it.each([
  ["short header", () => new Uint8Array(47)],
  ["compressed size", () => fontHeader(256 * 1024 + 1)],
  ["unpacked size", () => fontHeader(52, 2 * 1024 * 1024 + 1)],
  [
    "signature",
    () => {
      const font = fontHeader();
      font[0] = 0;
      return font;
    },
  ],
  [
    "collection",
    () => {
      const font = fontHeader();
      new DataView(font.buffer).setUint32(4, 0x74746366);
      return font;
    },
  ],
  ["length", () => fontHeader().subarray(0, 51)],
] as const)("rejects a WOFF2 header with an invalid %s", (_description, bytes) => {
  expect(isCustomerMenuFontFile(bytes())).toBe(false);
});
