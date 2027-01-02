import type { ProductEditorSaveBody } from "@waitron/shared";
import { describe, expect, it } from "vitest";
import { parseProductEditorInput, type ProductEditorInput } from "./product-editor-input.js";

const unitId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const categoryId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const extrasListId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const optionsListId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const input: ProductEditorInput = {
  name: "Coffee",
  customerName: { en: "Coffee", es: "ES coffee" },
  // Not the column default, so a parser that dropped the field and let storage default it fails.
  ordering: "staff_only",
  description: null,
  kitchenName: null,
  image: null,
  unitId,
  unitPrice: "9.00",
  // Active and Available carry DIFFERENT values, so a parser that reads one into the other fails.
  active: true,
  available: false,
  takeawayVatRate: "21.00",
  variants: [],
  categoryId: null,
  modifiers: [],
  allergens: null,
  dietaryDeclarations: [],
  color: null,
};
const parse = (value: unknown) => parseProductEditorInput(value, { isVariant: false });
const parseVariant = (value: unknown) => parseProductEditorInput(value, { isVariant: true });

// A variant's inherited fields, each left blank so it reads its parent's.
const inheriting = {
  ...input,
  description: null,
  image: null,
  unitId: null,
  unitPrice: null,
  takeawayVatRate: null,
  categoryId: null,
  allergens: null,
  dietaryDeclarations: null,
};

it("accepts a blank for every inherited field of a variant, its price included", () => {
  expect(parseVariant(inheriting)).toEqual(inheriting);
});
it("parses a variant's own values for the fields it overrides", () => {
  expect(
    parseVariant({
      ...inheriting,
      unitPrice: "3.5",
      dietaryDeclarations: ["vegan"],
    }),
  ).toEqual({
    ...inheriting,
    unitPrice: "3.50",
    dietaryDeclarations: ["vegan"],
  });
});
it("refuses a blank unitPrice on a product with no parent, naming it", () => {
  expect(() => parse({ ...input, unitPrice: null })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "unitPrice" } }),
  );
});
it("keeps declared labels and refuses a retired diet override by name", () => {
  const declared = { ...input, dietaryDeclarations: ["halal"] };
  expect(parse(declared)).toEqual(declared);
  expect(() => parse({ ...declared, dietOverride: { vegan: "yes" } })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "dietOverride" } }),
  );
});
it("refuses blank dietary declarations on a product with no parent, as any malformed list", () => {
  expect(() => parse({ ...input, dietaryDeclarations: null })).toThrow(
    expect.objectContaining({ code: "diet.declaration_invalid" }),
  );
});
it("still refuses a malformed price or tax on a variant", () => {
  expect(() => parseVariant({ ...inheriting, unitPrice: "1.001" })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "unitPrice" } }),
  );
  expect(() => parseVariant({ ...inheriting, vatClass: "none" })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "vatClass" } }),
  );
});
it("refuses variants or attached lists on a variant, which offers its parent's", () => {
  const variant = {
    name: "Small",
    customerName: null,
    kitchenName: null,
    image: null,
    unitPrice: "2.00",
    available: true,
  };
  expect(() => parseVariant({ ...inheriting, variants: [variant] })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "variants" } }),
  );
  expect(() =>
    parseVariant({ ...inheriting, modifiers: [{ kind: "extras", id: extrasListId }] }),
  ).toThrow(expect.objectContaining({ code: "product.invalid", params: { field: "modifiers" } }));
});
it("carries a parent id through, lower-cased, and omits it when the body has none", () => {
  expect(parse(input)).not.toHaveProperty("parentId");
  expect(parse({ ...input, parentId: null }).parentId).toBeNull();
  expect(parseVariant({ ...inheriting, parentId: unitId.toUpperCase() }).parentId).toBe(unitId);
});
it.each(["not-a-uuid", 42, false])("refuses a malformed parent id %j", (parentId) => {
  expect(() => parseVariant({ ...inheriting, parentId })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "parentId" } }),
  );
});

it("preserves unavailable and unreviewed rather than choosing defaults", () => {
  expect(parse(input)).toEqual(input);
  expect(parseVariant({ ...input, unitId: null })).toEqual({ ...input, unitId: null });
});
it.each(["public", "staff_only", "not_sold_separately"] as const)(
  "carries the ordering %s through",
  (ordering) => {
    expect(parse({ ...input, ordering }).ordering).toBe(ordering);
  },
);
it("requires the ordering in the body", () => {
  const noOrdering: Record<string, unknown> = { ...input };
  delete noOrdering.ordering;
  expect(() => parse(noOrdering)).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "ordering" } }),
  );
});
it.each(["secret", "Public", "", true, 1, null])("refuses the ordering %j", (ordering) => {
  expect(() => parse({ ...input, ordering })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "ordering" } }),
  );
});
it.each([true, false])(
  "refuses the retired soldAlone field (%j) rather than silently ignoring it",
  (soldAlone) => {
    expect(() => parse({ ...input, soldAlone })).toThrow(
      expect.objectContaining({ code: "product.invalid", params: { field: "soldAlone" } }),
    );
  },
);
it("keeps omitted availability absent on the product and its listed variants", () => {
  const body: ProductEditorSaveBody = { ...input };
  delete body.available;
  const variant = {
    name: "Small",
    customerName: null,
    kitchenName: null,
    image: null,
    unitPrice: "2.00",
    active: true,
  };
  const parsed = parse({ ...body, variants: [variant] });
  expect(parsed).not.toHaveProperty("available");
  expect(parsed.variants).toEqual([variant]);
});
it.each([null, "true", 0])("refuses explicit malformed availability %j", (available) => {
  expect(() => parse({ ...input, available })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "available" } }),
  );
});
it("carries active through apart from available, and requires it in the body", () => {
  const parsed = parse({ ...input, active: false, available: true });
  expect({ active: parsed.active, available: parsed.available }).toEqual({
    active: false,
    available: true,
  });
  const noActive: Record<string, unknown> = { ...input };
  delete noActive.active;
  expect(() => parse(noActive)).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "active" } }),
  );
  expect(() => parse({ ...input, active: "yes" })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "active" } }),
  );
});
it("parses an explicit null unit as null (the Each option)", () => {
  expect(parse({ ...input, unitId: null }).unitId).toBeNull();
});
it("still rejects a non-null non-uuid unit", () => {
  expect(() => parse({ ...input, unitId: "not-a-uuid" })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "unitId" } }),
  );
});
it("takes a product's takeaway rate, and a variant's own or null for its parent's", () => {
  expect(parse(input)).toHaveProperty("takeawayVatRate", "21.00");
  expect(parseVariant({ ...inheriting, takeawayVatRate: "4.00" })).toHaveProperty(
    "takeawayVatRate",
    "4.00",
  );
  expect(parseVariant(inheriting)).toHaveProperty("takeawayVatRate", null);
});
it.each([undefined, null, 21, false])(
  "refuses a missing or malformed takeaway rate %j on a product",
  (takeawayVatRate) => {
    expect(() => parse({ ...input, takeawayVatRate })).toThrow(
      expect.objectContaining({ code: "product.invalid", params: { field: "takeawayVatRate" } }),
    );
  },
);
it.each([undefined, 21, false])(
  "refuses a missing or malformed takeaway rate %j on a variant",
  (takeawayVatRate) => {
    expect(() => parseVariant({ ...inheriting, takeawayVatRate })).toThrow(
      expect.objectContaining({ code: "product.invalid", params: { field: "takeawayVatRate" } }),
    );
  },
);
describe("the takeaway rate the editor read, on an update", () => {
  const parseUpdate = (value: unknown, isVariant = false) =>
    parseProductEditorInput(value, { isVariant, update: true });
  it("takes any well-formed rate, a rate no area offers included, at two places", () => {
    expect(parseUpdate({ ...input, takeawayVatRateWas: "5.00" })).toHaveProperty(
      "takeawayVatRateWas",
      "5.00",
    );
    expect(parseUpdate({ ...input, takeawayVatRateWas: "10" })).toHaveProperty(
      "takeawayVatRateWas",
      "10.00",
    );
  });
  it("takes null, a variant following its product, and leaves a missing one missing", () => {
    expect(parseUpdate({ ...inheriting, takeawayVatRateWas: null }, true)).toHaveProperty(
      "takeawayVatRateWas",
      null,
    );
    expect(parseUpdate(input)).not.toHaveProperty("takeawayVatRateWas");
  });
  it.each(["abc", "", 10, false, "1e3"])("refuses a malformed rate %j", (takeawayVatRateWas) => {
    expect(() => parseUpdate({ ...input, takeawayVatRateWas })).toThrow(
      expect.objectContaining({
        code: "product.invalid",
        params: { field: "takeawayVatRateWas" },
      }),
    );
  });
  it("refuses the previous rate on a create", () => {
    expect(() => parse({ ...input, takeawayVatRateWas: "5.00" })).toThrow(
      expect.objectContaining({ code: "product.invalid", params: { field: "takeawayVatRateWas" } }),
    );
  });
});
it.each(["general", null])(
  "refuses a body still naming the retired takeaway class %j, on a product or a variant",
  (takeawayVatClass) => {
    for (const run of [
      () => parse({ ...input, takeawayVatClass }),
      () => parseVariant({ ...inheriting, takeawayVatClass }),
    ])
      expect(run).toThrow(
        expect.objectContaining({
          code: "product.invalid",
          params: { field: "takeawayVatClass" },
        }),
      );
  },
);
it.each(["general", null, "", "none", false])(
  "refuses a body still naming the retired eat-in class %j, on a product or a variant",
  (vatClass) => {
    for (const run of [
      () => parse({ ...input, vatClass }),
      () => parseVariant({ ...inheriting, vatClass }),
    ])
      expect(run).toThrow(
        expect.objectContaining({ code: "product.invalid", params: { field: "vatClass" } }),
      );
  },
);
it("parses a body without an eat-in class into a save that names none", () => {
  expect(parse(input)).not.toHaveProperty("vatClass");
  expect(parseVariant(inheriting)).not.toHaveProperty("vatClass");
});
it.each([undefined, null, [], "product"])("rejects a malformed body %j", (body) => {
  expect(() => parse(body)).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "product" } }),
  );
});
it.each([
  ["unitPrice", "10000000000"],
  ["unitPrice", "1.001"],
  ["unitPrice", "1e2"],
  ["unitPrice", "-1"],
  ["available", 0],
  ["name", 42],
  ["name", ""],
  ["name", "   "],
  ["customerName", { en: 42 }],
  ["customerName", "Coffee"],
  ["description", { en: 42 }],
  ["description", undefined],
  ["kitchenName", 42],
  ["image", false],
  ["categoryId", undefined],
  ["categoryId", "not-an-id"],
  ["inherited", null],
  ["takeawayVatChanges", []],
  ["declarationMenus", []],
  ["primaryCategoryId", categoryId],
  // The retired membership list is refused, not ignored: ignoring it would report a save the
  // caller meant differently as a success.
  ["categoryIds", []],
] as const)("rejects malformed %s (%j)", (field, value) => {
  expect(() => parse({ ...input, [field]: value })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field } }),
  );
});
it("takes any category as the main one, lower-cased", () => {
  expect(parse({ ...input, categoryId: categoryId.toUpperCase() })).toEqual({
    ...input,
    categoryId,
  });
  expect(parse({ ...input, categoryId: null })).toMatchObject({ categoryId: null });
});
it("refuses a body that still carries labelIds, rather than dropping them", () => {
  expect(() => parse({ ...input, labelIds: [] })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "labelIds" } }),
  );
  expect(() => parseVariant({ ...inheriting, labelIds: [] })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "labelIds" } }),
  );
});
it("refuses a unit on a variant, which always has its parent's", () => {
  expect(() => parseVariant({ ...inheriting, unitId })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "unitId" } }),
  );
});
it("refuses a main category on a variant, which always has its parent's", () => {
  expect(() => parseVariant({ ...inheriting, categoryId: categoryId })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "categoryId" } }),
  );
});
it("takes a product's own colour, and reads an absent or null one as none", () => {
  expect(parse({ ...input, color: "red" })).toEqual({ ...input, color: "red" });
  expect(parse({ ...input, color: null })).toEqual({ ...input, color: null });
  const withoutColor: Partial<ProductEditorInput> = { ...input };
  delete withoutColor.color;
  expect(parse(withoutColor)).toEqual({ ...input, color: null });
});
// An empty or blank colour is refused, never read as "no colour", as categories and sections
// refuse it.
it.each(["", "  ", "#B12525", "#b12525", "chartreuse", 5])(
  "refuses the colour %j, naming the field",
  (color) => {
    expect(() => parse({ ...input, color })).toThrow(
      expect.objectContaining({ code: "product.invalid", params: { field: "color" } }),
    );
  },
);
it("refuses a colour on a variant, which always has its parent's, and takes a null one", () => {
  expect(() => parseVariant({ ...inheriting, color: "red" })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "color" } }),
  );
  expect(parseVariant({ ...inheriting, color: null })).toEqual({ ...inheriting, color: null });
});
it("normalizes optional text and prices without mutating caller or copied allergen kinds", () => {
  const original = {
    ...input,
    description: { en: " " },
    kitchenName: " BAR ",
    unitPrice: "2.5",
    allergens: { gluten: { kinds: ["wheat"] } },
  };
  const parsed = parse(original);
  expect(parsed).toEqual({
    ...input,
    description: null,
    kitchenName: "BAR",
    unitPrice: "2.50",
    allergens: { gluten: { kinds: ["wheat"] } },
  });
  parsed.allergens!.gluten!.kinds!.push("barley");
  expect(original.allergens.gluten.kinds).toEqual(["wheat"]);
});

it.each([
  [null, "variants.0"],
  [{ id: "bad", name: "Small", unitPrice: "2.00", available: true, active: true }, "variants.0.id"],
  [{ name: null, unitPrice: "2.00", available: true, active: true }, "variants.0.name"],
  [
    { name: "Small", customerName: { en: 42 }, unitPrice: "2.00", available: true, active: true },
    "variants.0.customerName",
  ],
  [
    { name: "Small", kitchenName: 42, unitPrice: "2.00", available: true, active: true },
    "variants.0.kitchenName",
  ],
  [
    { name: "Small", image: 42, unitPrice: "2.00", available: true, active: true },
    "variants.0.image",
  ],
  [{ name: "Small", unitPrice: "2.001", available: true, active: true }, "variants.0.unitPrice"],
  [{ name: "Small", unitPrice: "2.00", available: "yes", active: true }, "variants.0.available"],
  [{ name: "Small", unitPrice: "2.00", available: true }, "variants.0.active"],
  [{ name: "Small", unitPrice: "2.00", available: true, active: null }, "variants.0.active"],
  [{ name: "Small", unitPrice: "2.00", available: true, active: "yes" }, "variants.0.active"],
] as const)("rejects a malformed variant %j", (variant, field) => {
  // A malformed variant is rejected while parsing that variant.
  expect(() => parse({ ...input, variants: [variant] })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field } }),
  );
});
it("names the row and unknown field of a listed variant", () => {
  const row = { name: "Small", unitPrice: null, active: true };
  expect(() => parse({ ...input, variants: [row, { ...row, name: "Large", price: "4" }] })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "variants.1.price" } }),
  );
});

it("parses a variant listed with a blank price as blank, so it follows the product's", () => {
  const blank = {
    name: "Small",
    customerName: null,
    kitchenName: null,
    image: null,
    unitPrice: null,
    available: true,
    active: true,
  };
  expect(parse({ ...input, variants: [blank] }).variants).toEqual([blank]);
  // Only an explicit null is a blank: a variant that omits its price is refused, not defaulted.
  const noPrice: Record<string, unknown> = { ...blank };
  delete noPrice.unitPrice;
  expect(() => parse({ ...input, variants: [blank, noPrice] })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "variants.1.unitPrice" } }),
  );
});
it("accepts none, one or two variants, and parses each variant's own names", () => {
  const one = {
    name: "Small",
    customerName: null,
    kitchenName: null,
    image: null,
    unitPrice: "2.00",
    available: true,
    active: true,
  };
  // A product with exactly one variant is allowed.
  expect(parse({ ...input, variants: [one] }).variants).toEqual([one]);
  expect(parse({ ...input, variants: [] }).variants).toEqual([]);
  const parsed = parse({
    ...input,
    variants: [
      {
        name: " Small ",
        customerName: { en: "Small cup" },
        kitchenName: " SM ",
        image: "s.png",
        unitPrice: "2",
        available: true,
        active: true,
      },
      {
        name: "Large",
        customerName: null,
        kitchenName: null,
        image: null,
        unitPrice: "3.00",
        available: false,
        active: false,
      },
    ],
  });
  expect(parsed.variants).toEqual([
    {
      name: "Small",
      customerName: { en: "Small cup" },
      kitchenName: "SM",
      image: "s.png",
      unitPrice: "2.00",
      available: true,
      active: true,
    },
    {
      name: "Large",
      customerName: null,
      kitchenName: null,
      image: null,
      unitPrice: "3.00",
      available: false,
      active: false,
    },
  ]);
});
it("carries each variant's active apart from its available, so a removed one is saved Inactive", () => {
  const variant = (active: boolean, available: boolean) => ({
    name: "Small",
    customerName: null,
    kitchenName: null,
    image: null,
    unitPrice: "2.00",
    available,
    active,
  });
  expect(
    parse({ ...input, variants: [variant(false, true), variant(true, false)] }).variants.map(
      ({ active, available }) => ({ active, available }),
    ),
  ).toEqual([
    { active: false, available: true },
    { active: true, available: false },
  ]);
});
it("treats a blank customer name as absent on the product and its variants", () => {
  const parsed = parse({ ...input, customerName: { en: "  " } });
  expect(parsed.customerName).toBeNull();
});
it("rejects a repeated variant ID even with a different case", () => {
  const variant = { id: unitId, name: "Small", unitPrice: "2.00", available: true, active: true };
  expect(() =>
    parse({
      ...input,
      variants: [variant, { ...variant, id: unitId.toUpperCase() }],
    }),
  ).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field: "variants.1.id" } }),
  );
});

// ── The product's ordered attachment list (`modifiers`) ────────────────────────────────────────
//
// Each entry names one list and which KIND of list it is, and the array's order is the order a diner
// is offered them.
//
// The field names below are INDEXED (`modifiers.0.kind`), as the `variants` screen's are
// (`variants.0.id`) and as the refusals `assertRefsExist` (product-modifiers.ts) throws when the ids
// are checked against the stored lists. A bare `modifiers` here would hand the editor two different
// field shapes for one bad input, depending on which layer caught it. The whole-array refusals (not
// an array, absent) stay bare, because no entry is at fault.

it("keeps a mixed extras-and-options list in the order the body sent, and lower-cases the ids", () => {
  const sent = [
    { kind: "options", id: optionsListId.toUpperCase() },
    { kind: "extras", id: extrasListId },
    { kind: "options", id: extrasListId },
  ];
  expect(parse({ ...input, modifiers: sent }).modifiers).toEqual([
    { kind: "options", id: optionsListId },
    { kind: "extras", id: extrasListId },
    // The same id under the OTHER kind is a different list, so it is not a duplicate.
    { kind: "options", id: extrasListId },
  ]);
});

it.each([
  ["a non-array", "modifiers", "nope"],
  ["an absent list", "modifiers", undefined],
  ["a non-object entry", "modifiers.0", ["nope"]],
  ["a null entry", "modifiers.0", [null]],
  ["an unknown kind", "modifiers.0.kind", [{ kind: "sauces", id: extrasListId }]],
  ["a missing kind", "modifiers.0.kind", [{ id: extrasListId }]],
  ["a non-uuid id", "modifiers.0.id", [{ kind: "extras", id: "not-a-uuid" }]],
  ["a missing id", "modifiers.0.id", [{ kind: "extras" }]],
  [
    "the same list twice under one kind",
    "modifiers.1.id",
    [
      { kind: "extras", id: extrasListId },
      { kind: "extras", id: extrasListId.toUpperCase() },
    ],
  ],
] as const)("rejects %s in modifiers, naming %s", (_label, field, value) => {
  expect(() => parse({ ...input, modifiers: value })).toThrow(
    expect.objectContaining({ code: "product.invalid", params: { field } }),
  );
});

it.each(["modifierIds", "optionGroupIds"] as const)(
  "refuses the legacy %s field rather than silently ignoring it",
  (legacy) => {
    // Silently dropping it would save a product with NO attachments and report success, which is the
    // one outcome a caller still on the old contract could not tell from having worked.
    expect(() => parse({ ...input, [legacy]: [extrasListId] })).toThrow(
      expect.objectContaining({ code: "product.invalid", params: { field: legacy } }),
    );
    // Even an empty legacy array is refused: it still says the caller is on the old contract.
    expect(() => parse({ ...input, [legacy]: [] })).toThrow(
      expect.objectContaining({ code: "product.invalid", params: { field: legacy } }),
    );
  },
);
