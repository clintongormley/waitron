import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { menuFontBytes, menuFontHash, menuFontName } from "../test/customer-menu-font.js";
import type { MenuDocument } from "@waitron/shared";
import { validateMenuConfiguration } from "./configuration-transfer.js";
import { MENU_DOCUMENT_FORMAT, menuDocumentHash } from "./menu-document.js";

/** The root and Home section a save gives every menu (`createMenuShell`). */
function menuShells(menuIds: readonly string[]): Record<string, unknown>[] {
  return menuIds.flatMap((id) => [
    { id: `${id}-root`, role: "menu_root", internal_name: null, owner_menu_id: id },
    { id: `${id}-home`, role: "home_layout", internal_name: "Home", owner_menu_id: id },
  ]);
}

function refusal(code: string, name: string) {
  return expect.objectContaining({ code, params: { field: "name", name } });
}

describe("validateMenuConfiguration: uploaded customer menu fonts", () => {
  const font = {
    name: menuFontName,
    hash: menuFontHash,
    bytes: `\\x${menuFontBytes.toString("hex")}`,
  };
  const nonFont = Buffer.from("bad");
  const style = {
    name: "Default",
    name_key: "default",
    is_default: 1,
    appearance: JSON.stringify({ textFont: "system" }),
    heading_font_hash: menuFontHash,
    text_font_hash: menuFontHash,
  };
  const invalidField = (field: string) =>
    expect.objectContaining({ code: "setup.request_invalid", params: { field } });

  it("accepts one uploaded font used for both headings and text", () => {
    expect(() =>
      validateMenuConfiguration({ media_fonts: [font], customer_menu_styles: [style] }),
    ).not.toThrow();
  });

  it.each(["heading_font_hash", "text_font_hash"])(
    "refuses a style with an unknown font in %s",
    (field) => {
      expect(() =>
        validateMenuConfiguration({
          media_fonts: [font],
          customer_menu_styles: [{ ...style, [field]: "a".repeat(64) }],
        }),
      ).toThrowError(invalidField(`customer_menu_styles.${field}`));
    },
  );

  it.each([
    ["a second row for the same hash", [font, { ...font, name: "Copy.woff2" }]],
    ["a filename containing a directory", [{ ...font, name: "nested/menu.woff2" }]],
    ["trailing junk after valid hex bytes", [{ ...font, bytes: `${font.bytes}zz` }]],
    [
      "non-font bytes with their correct hash",
      [
        {
          ...font,
          hash: createHash("sha256").update(nonFont).digest("hex"),
          bytes: `\\x${nonFont.toString("hex")}`,
        },
      ],
    ],
  ])("refuses %s before importing a font", (_description, rows) => {
    expect(() => validateMenuConfiguration({ media_fonts: rows })).toThrowError(
      invalidField("media_fonts"),
    );
  });
});

describe("validateMenuConfiguration: category names", () => {
  it("refuses two top-level categories sharing a name, with an explicit or default parent", () => {
    expect(() =>
      validateMenuConfiguration({
        categories: [
          { id: "c1", name: "ES drinks" },
          { id: "c2", name: " es drinks ", parent_id: null },
        ],
      }),
    ).toThrowError(refusal("category.name_taken", "es drinks"));
  });

  it("refuses two categories with one parent sharing a name", () => {
    expect(() =>
      validateMenuConfiguration({
        categories: [
          { id: "top", name: "Menu" },
          { id: "c1", name: "Desserts", parent_id: "top" },
          { id: "c2", name: "DESSERTS", parent_id: "top" },
        ],
      }),
    ).toThrowError(refusal("category.name_taken", "DESSERTS"));
  });

  it("accepts one name under different parents, and a parent sharing its child's name", () => {
    expect(() =>
      validateMenuConfiguration({
        categories: [
          { id: "lunch", name: "Lunch" },
          { id: "dinner", name: "Dinner" },
          { id: "c1", name: "Mains", parent_id: "lunch" },
          { id: "c2", name: "Mains", parent_id: "dinner" },
          { id: "c3", name: "Dinner", parent_id: "dinner" },
        ],
      }),
    ).not.toThrow();
  });
});

describe("relative variant import names", () => {
  it("accepts Single under Seagrams Gin and London Gin, and as a product", () => {
    expect(() =>
      validateMenuConfiguration({
        products: [
          { id: "s", name: "Seagrams Gin", active: 1, parent_id: null },
          { id: "l", name: "London Gin", active: 1, parent_id: null },
          { id: "p", name: "Single", active: 1, parent_id: null },
          { id: "sv", name: "Single", active: 1, parent_id: "s" },
          { id: "lv", name: "Single", active: 1, parent_id: "l" },
        ],
      }),
    ).not.toThrow();
  });
  it("refuses Single twice under Seagrams Gin with omitted active flags", () => {
    expect(() =>
      validateMenuConfiguration({
        products: [
          { id: "s", name: "Seagrams Gin", parent_id: null },
          { id: "v1", name: "Single", parent_id: "s" },
          { id: "v2", name: " single ", parent_id: "s" },
        ],
      }),
    ).toThrowError(refusal("product.name_taken", "single"));
  });
});

describe("validateMenuConfiguration: product names", () => {
  it("accepts an Active variant named like another Active product", () => {
    expect(() =>
      validateMenuConfiguration({
        products: [
          { id: "p1", name: "Black Coffee", active: 1, parent_id: null },
          { id: "p2", name: "Coffee", active: 1, parent_id: null },
          { id: "v1", name: " black coffee ", active: 1, parent_id: "p2" },
        ],
      }),
    ).not.toThrow();
  });

  it("counts a product or variant with no Active flag as Active, as the column's default does", () => {
    expect(() =>
      validateMenuConfiguration({
        products: [
          { id: "p1", name: "Water", parent_id: null },
          { id: "p2", name: "water", parent_id: null },
        ],
      }),
    ).toThrowError(refusal("product.name_taken", "water"));
    expect(() =>
      validateMenuConfiguration({
        products: [
          { id: "p1", name: "Coffee", parent_id: null },
          { id: "v1", name: "Black Coffee", parent_id: "p1" },
          { id: "v2", name: "black coffee", active: 1, parent_id: "p1" },
        ],
      }),
    ).toThrowError(refusal("product.name_taken", "black coffee"));
  });

  it.each([true, false, "1", "0", null, 2])(
    "refuses a product whose Active flag is %j, which no export writes",
    (active) => {
      expect(() =>
        validateMenuConfiguration({
          products: [{ id: "p1", name: "Water", active, parent_id: null }],
        }),
      ).toThrowError(
        expect.objectContaining({
          code: "setup.request_invalid",
          params: { field: "products.active" },
        }),
      );
    },
  );

  it("does not count an Inactive product, nor a variant of one, nor an Inactive variant", () => {
    expect(() =>
      validateMenuConfiguration({
        products: [
          { id: "p1", name: "Water", active: 1, parent_id: null },
          { id: "p2", name: "Water", active: 0, parent_id: null },
          { id: "p3", name: "Juice", active: 0, parent_id: null },
          { id: "v1", name: "Water", active: 1, parent_id: "p3" },
          { id: "p4", name: "Wine", active: 1, parent_id: null },
          { id: "v2", name: "Water", active: 0, parent_id: "p4" },
        ],
      }),
    ).not.toThrow();
  });

  it("does not compare a category's name with a product's", () => {
    expect(() =>
      validateMenuConfiguration({
        categories: [{ id: "c1", name: "Water" }],
        products: [{ id: "p1", name: "Water", active: 1, parent_id: null }],
      }),
    ).not.toThrow();
  });

  it.each([7, null, undefined])("refuses a category or product whose name is %j", (name) => {
    const row = name === undefined ? {} : { name };
    expect(() => validateMenuConfiguration({ categories: [{ id: "c1", ...row }] })).toThrowError(
      expect.objectContaining({
        code: "setup.request_invalid",
        params: { field: "categories.name" },
      }),
    );
    expect(() =>
      validateMenuConfiguration({
        products: [{ id: "p1", ...row, active: 0, parent_id: null }],
      }),
    ).toThrowError(
      expect.objectContaining({
        code: "setup.request_invalid",
        params: { field: "products.name" },
      }),
    );
  });

  it("accepts a bundle without the tables", () => {
    expect(() => validateMenuConfiguration({})).not.toThrow();
  });
});

describe("validateMenuConfiguration: colours", () => {
  const coloured = (table: string, color: unknown) =>
    table === "products"
      ? { products: [{ id: "p1", name: "Water", active: 1, parent_id: null, color }] }
      : {
          [table]: [
            {
              name: "Category",
              color,
              ...(table === "sections" ? { internal_name: "Section" } : {}),
            },
          ],
        };

  it.each(["products", "categories"])(
    "refuses a %s colour that is outside the named palette",
    (table) => {
      for (const color of [
        "#256bb1;position:fixed;inset:0",
        "#256BB1",
        "#256bb1",
        "chartreuse",
        "",
        7,
      ]) {
        expect(() => validateMenuConfiguration(coloured(table, color))).toThrowError(
          expect.objectContaining({
            code: "setup.request_invalid",
            params: { field: `${table}.color` },
          }),
        );
      }
    },
  );

  it.each(["products", "categories"])(
    "accepts a %s colour that is named, null or absent",
    (table) => {
      for (const color of ["blue", null, undefined]) {
        expect(() => validateMenuConfiguration(coloured(table, color))).not.toThrow();
      }
    },
  );
  it("accepts only named, null or omitted section colours", () => {
    for (const color of ["teal", null, undefined])
      expect(() => validateMenuConfiguration(coloured("sections", color))).not.toThrow();
    for (const color of ["#256bb1", "burgundy", "", 7])
      expect(() => validateMenuConfiguration(coloured("sections", color))).toThrowError(
        expect.objectContaining({
          code: "setup.request_invalid",
          params: { field: "sections.color" },
        }),
      );
  });
});

describe("validateMenuConfiguration: a variant's category and colour", () => {
  const parent = { id: "gin", name: "Gin", category_id: "spirits", color: "blue" };
  const withVariant = (variant: Record<string, unknown>) => ({
    products: [parent, { id: "single", name: "Single", parent_id: "gin", ...variant }],
  });

  it.each([
    ["category_id", "spirits"],
    ["color", "blue"],
  ])("refuses a variant that stores its own %s", (column, value) => {
    expect(() => validateMenuConfiguration(withVariant({ [column]: value }))).toThrowError(
      expect.objectContaining({
        code: "setup.request_invalid",
        params: { field: `products.${column}` },
      }),
    );
  });

  it("accepts a variant storing neither, and a product with its own category and colour", () => {
    expect(() =>
      validateMenuConfiguration(withVariant({ category_id: null, color: null })),
    ).not.toThrow();
    expect(() => validateMenuConfiguration(withVariant({}))).not.toThrow();
  });
});

describe("validateMenuConfiguration: each menu's root and Home sections", () => {
  const menus = [
    { id: "lunch", kind: "menu" },
    { id: "set", kind: "set_menu", set_price: 1400 },
  ];
  const sections = [
    ...menuShells(["lunch", "set"]),
    { id: "beer", role: "section", internal_name: "Beer", owner_menu_id: "lunch" },
  ];
  const refusedAs = (field: string) =>
    expect.objectContaining({ code: "setup.request_invalid", params: { field } });

  it("accepts menus of both kinds that each own one root and one Home section", () => {
    expect(() => validateMenuConfiguration({ menus, sections })).not.toThrow();
  });

  it.each([{ order: null }, { order: ["home_first"] }])(
    "refuses $order as a menu's home order",
    ({ order }) => {
      expect(() =>
        validateMenuConfiguration({
          menus: menus.map((menu) => (menu.id === "lunch" ? { ...menu, home_order: order } : menu)),
          sections,
        }),
      ).toThrowError(refusedAs("menus.home_order"));
    },
  );

  it.each([
    ["lunch", "menu_root"],
    ["lunch", "home_layout"],
    ["set", "menu_root"],
    ["set", "home_layout"],
  ])("refuses menu %s without its %s section", (menuId, role) => {
    expect(() =>
      validateMenuConfiguration({
        menus,
        sections: sections.filter((row) => !(row.owner_menu_id === menuId && row.role === role)),
      }),
    ).toThrowError(refusedAs("sections.owner_menu_id"));
  });

  it.each(["menu_root", "home_layout"])("refuses a menu owning two %s sections", (role) => {
    const second = { id: "second", role, owner_menu_id: "lunch" };
    expect(() =>
      validateMenuConfiguration({
        menus,
        sections: [
          ...sections,
          role === "menu_root" ? second : { ...second, internal_name: "Home" },
        ],
      }),
    ).toThrowError(refusedAs("sections.owner_menu_id"));
  });
});

it("accepts a menu order or leaves an omitted order to use the default", () => {
  expect(() =>
    validateMenuConfiguration({
      menus: [{ id: "m1", home_order: "menu_first" }, { id: "m2" }],
      sections: menuShells(["m1", "m2"]),
    }),
  ).not.toThrow();
});

describe("validateMenuConfiguration: many siblings", () => {
  it("judges a hundred thousand categories under one parent", () => {
    const categories = Array.from({ length: 100_000 }, (_, index) => ({
      id: `c${index}`,
      name: `Category ${index}`,
    }));
    const started = performance.now();
    expect(() => validateMenuConfiguration({ categories })).not.toThrow();
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

describe("validateMenuConfiguration: include folders", () => {
  const sections = [
    { id: "lunch-root", role: "menu_root" },
    { id: "drinks-root", role: "menu_root" },
    { id: "home", role: "home_layout", internal_name: "Home" },
    { id: "beer", role: "section", internal_name: "Beer" },
  ];
  const include = { id: "m1", section_id: "lunch-root", child_section_id: "drinks-root" };
  const bundle = (member: Record<string, unknown>) => ({
    sections,
    section_members: [{ ...include, ...member }],
  });
  const refusedAs = (field: string) =>
    expect.objectContaining({ code: "setup.request_invalid", params: { field } });

  it.each([
    ...[
      "not json",
      "[]",
      '"Bar"',
      "5",
      "{}",
      '{"en":7}',
      '{"not a language":"Bar"}',
      '{"EN":"Bar"}',
      { en: "Bar" },
      7,
    ].map((value): [string, unknown] => ["folder_names", value]),
    ...[2, "1", true, null].flatMap((value): [string, unknown][] => [
      ["folder_image_fixed", value],
      ["folder_color_fixed", value],
    ]),
    ["folder_image", "bad.jpg"],
    ["folder_image", 5],
    ["folder_color", "#abcdef"],
    ["folder_color", "burgundy"],
    ["folder_color", 5],
  ])("refuses malformed imported %s of %j", (field, value) => {
    expect(() =>
      validateMenuConfiguration(
        bundle({
          [field as string]: value,
          folder_image_fixed: field === "folder_image_fixed" ? value : 1,
          folder_color_fixed: field === "folder_color_fixed" ? value : 1,
        }),
      ),
    ).toThrowError(refusedAs(`section_members.${field}`));
  });

  it.each(["image", "color"])("refuses a fixed folder %s without its flag", (field) => {
    expect(() =>
      validateMenuConfiguration(
        bundle({ [`folder_${field}`]: field === "image" ? `${"a".repeat(64)}.webp` : "blue" }),
      ),
    ).toThrowError(refusedAs(`section_members.folder_${field}`));
  });

  it("accepts following, fixed-none and fixed-value folders on an include", () => {
    for (const member of [
      {
        show_as_folder: 0,
        folder_names: '{"en":"Bar","es":"Barra"}',
        folder_image: `${"a".repeat(64)}.webp`,
        folder_image_fixed: 1,
        folder_color: "blue",
        folder_color_fixed: 1,
      },
      {
        show_as_folder: 1,
        folder_image: null,
        folder_image_fixed: 1,
        folder_color: null,
        folder_color_fixed: 1,
      },
      { show_as_folder: false, folder_names: null },
      { show_as_folder: true },
      {},
    ])
      expect(() => validateMenuConfiguration(bundle(member)), JSON.stringify(member)).not.toThrow();
  });

  it.each(['{"en":" Bar"}', '{"en":"Bar "}', '{"en":"Bar","es":"\\tBarra"}'])(
    "refuses an imported folder name a save would trim: %s",
    (folder_names) => {
      expect(() => validateMenuConfiguration(bundle({ folder_names }))).toThrowError(
        refusedAs("section_members.folder_names"),
      );
    },
  );

  it.each(['{"en":"Bar","es":""}', '{"en":""}', '{"en":"  "}'])(
    "refuses an imported folder name a save would drop as empty: %s",
    (folder_names) => {
      expect(() => validateMenuConfiguration(bundle({ folder_names }))).toThrowError(
        refusedAs("section_members.folder_names"),
      );
    },
  );

  it("refuses an imported folder name too long for a save", () => {
    const folder_names = JSON.stringify({ en: "é".repeat(2049) });
    expect(() => validateMenuConfiguration(bundle({ folder_names }))).toThrowError(
      refusedAs("section_members.folder_names"),
    );
  });

  it.each(["yes", 2, null, "1"])("refuses a show_as_folder of %j", (show_as_folder) => {
    expect(() => validateMenuConfiguration(bundle({ show_as_folder }))).toThrowError(
      refusedAs("section_members.show_as_folder"),
    );
  });

  it("refuses folder settings on non-includes and accepts their defaults", () => {
    for (const placement of [
      { section_id: "lunch-root", child_section_id: null, product_id: "p1" },
      { section_id: "lunch-root", child_section_id: "beer" },
      { section_id: "home", child_section_id: "drinks-root" },
      { section_id: "lunch-root", child_section_id: "not-in-bundle" },
      { section_id: "not-in-bundle", child_section_id: "drinks-root" },
      { section_id: "home", child_section_id: null, missing_name: "Gone" },
    ]) {
      for (const [folder, field] of [
        [{ show_as_folder: 0 }, "show_as_folder"],
        [{ folder_color_fixed: 1 }, "folder_color_fixed"],
        [{ folder_image_fixed: 1 }, "folder_image_fixed"],
        [{ folder_names: '{"en":"Bar"}' }, "folder_names"],
      ] as const)
        expect(() => validateMenuConfiguration(bundle({ ...placement, ...folder }))).toThrowError(
          refusedAs(`section_members.${field}`),
        );
      for (const folder of [
        {},
        { show_as_folder: 1, folder_names: null, folder_image_fixed: 0, folder_color_fixed: 0 },
      ])
        expect(() => validateMenuConfiguration(bundle({ ...placement, ...folder }))).not.toThrow();
    }
  });

  it.each([
    ["menu_root", "Duplicate"],
    ["section", null],
    ["home_layout", null],
  ])("refuses an imported %s with stored name %j", (role, internal_name) => {
    expect(() =>
      validateMenuConfiguration({ sections: [{ id: "bad", role, internal_name }] }),
    ).toThrowError(refusedAs("sections.internal_name"));
  });
});

describe("validateMenuConfiguration: Inactive products stay off menus", () => {
  const sections = [
    { id: "lunch-root", role: "menu_root" },
    { id: "home", role: "home_layout", internal_name: "Home" },
    { id: "beer", role: "section", internal_name: "Beer" },
  ];
  const bundle = (active: 0 | 1, variantActive: 0 | 1, sectionId: string) => ({
    sections,
    products: [
      { id: "gin", name: "Gin", active, parent_id: null },
      { id: "single", name: "Single", active: variantActive, parent_id: "gin" },
    ],
    section_members: [
      { id: "m1", section_id: sectionId, child_section_id: null, product_id: "gin" },
    ],
    menu_item_variant_overrides: [{ menu_item_id: "i1", product_id: "gin", variant_id: "single" }],
  });
  const refusedAs = (field: string) =>
    expect.objectContaining({ code: "setup.request_invalid", params: { field } });

  it.each(["lunch-root", "beer", "home"])(
    "refuses an Inactive product placed in %s",
    (sectionId) => {
      expect(() => validateMenuConfiguration(bundle(0, 1, sectionId))).toThrowError(
        refusedAs("section_members.product_id"),
      );
    },
  );

  it("refuses a menu price for an Inactive variant", () => {
    expect(() => validateMenuConfiguration(bundle(1, 0, "beer"))).toThrowError(
      refusedAs("menu_item_variant_overrides.variant_id"),
    );
  });

  it("accepts the same rows with the product and variant Active, or with no Active flag", () => {
    for (const sectionId of ["lunch-root", "beer", "home"])
      expect(() => validateMenuConfiguration(bundle(1, 1, sectionId))).not.toThrow();
    const flagless = bundle(1, 1, "beer");
    expect(() =>
      validateMenuConfiguration({
        ...flagless,
        products: flagless.products.map((row) => ({ ...row, active: undefined })),
      }),
    ).not.toThrow();
  });
});

describe("explicit unit staff identity on configuration import", () => {
  const unit = {
    id: "weight",
    staff_name: "Kilogram",
    staff_abbreviation: "kg",
    name: {},
    abbreviation: {},
    precision: 3,
    hardware_unit: "kg",
    seed_key: "kg",
  };
  it("accepts blank translation maps without mutating retained disabled translations", () => {
    const rows = {
      units: [unit, { ...unit, id: "other", name: { es: "Peso" }, abbreviation: { es: "p" } }],
    };
    const before = structuredClone(rows);
    expect(() => validateMenuConfiguration(rows)).not.toThrow();
    expect(rows).toEqual(before);
  });
  it("validates the raw JSON strings carried by a configuration export without rewriting them", () => {
    const row = { ...unit, name: '{"de":"Gewicht","en":"Weight"}', abbreviation: "{}" };
    const before = structuredClone(row);
    expect(() => validateMenuConfiguration({ units: [row] })).not.toThrow();
    expect(row).toEqual(before);
  });
  for (const field of ["staff_name", "staff_abbreviation"] as const) {
    it.each([undefined, null, "", "  ", 7, "é".repeat(2049)])(
      `refuses imported ${field} %j`,
      (value) => {
        expect(() =>
          validateMenuConfiguration({ units: [{ ...unit, [field]: value }] }),
        ).toThrowError(
          expect.objectContaining({
            code: "setup.request_invalid",
            params: { field: `units.${field}` },
          }),
        );
      },
    );
  }
  for (const field of ["name", "abbreviation"] as const) {
    it.each([null, [], { en: 7 }, { EN: "Weight" }])(
      `refuses malformed imported ${field} %j`,
      (value) => {
        expect(() =>
          validateMenuConfiguration({ units: [{ ...unit, [field]: value }] }),
        ).toThrowError(
          expect.objectContaining({
            code: "setup.request_invalid",
            params: { field: `units.${field}` },
          }),
        );
      },
    );
  }
  it.each([-1, 4, 1.5, "3"])("refuses imported precision %j", (precision) => {
    expect(() => validateMenuConfiguration({ units: [{ ...unit, precision }] })).toThrowError(
      expect.objectContaining({
        code: "setup.request_invalid",
        params: { field: "units.precision" },
      }),
    );
  });
});

describe("imported option and extras lists", () => {
  it.each([null, true, false, "1", 2])("refuses an imported default flag of %j", (is_default) => {
    expect(() =>
      validateMenuConfiguration({ option_labels: [{ name: "Choice", list_id: "a", is_default }] }),
    ).toThrowError(
      expect.objectContaining({
        code: "setup.request_invalid",
        params: { field: "option_labels.is_default" },
      }),
    );
  });
  it.each([0, -1, "1"])("refuses an imported maximum of %j", (max_picks) => {
    expect(() =>
      validateMenuConfiguration({ extra_lists: [{ name: "Sides", min_picks: 0, max_picks }] }),
    ).toThrowError(
      expect.objectContaining({
        code: "setup.request_invalid",
        params: { field: "extra_lists.max_picks" },
      }),
    );
    for (const max_picks of [undefined, null, 1])
      expect(() =>
        validateMenuConfiguration({ extra_lists: [{ name: "Sides", min_picks: 0, max_picks }] }),
      ).not.toThrow();
  });
  it.each(["option_lists", "option_labels", "extra_lists"])(
    "refuses an imported blank name in %s",
    (table) => {
      for (const name of ["", "  ", null, 42])
        expect(() => validateMenuConfiguration({ [table]: [{ name }] })).toThrowError(
          expect.objectContaining({
            code: "setup.request_invalid",
            params: { field: `${table}.name` },
          }),
        );
      expect(() => validateMenuConfiguration({ [table]: [{ name: "Choice" }] })).not.toThrow();
    },
  );
  it("refuses two preselected labels in one imported list", () => {
    const label = { name: "Choice", list_id: "a", is_default: 1 };
    expect(() =>
      validateMenuConfiguration({ option_labels: [label, { ...label, name: "Other" }] }),
    ).toThrowError(
      expect.objectContaining({
        code: "setup.request_invalid",
        params: { field: "option_labels.is_default" },
      }),
    );
    expect(() =>
      validateMenuConfiguration({
        option_labels: [
          label,
          { ...label, list_id: "b" },
          { ...label, is_default: 0 },
          { name: "No default", list_id: "a" },
        ],
      }),
    ).not.toThrow();
  });
});

describe("set menus in a configuration bundle", () => {
  const setMenu = { id: "set", kind: "set_menu", set_price: 1400 };
  const menu = { id: "ordinary", kind: "menu" };
  const invalid = (field: string) =>
    expect.objectContaining({ code: "setup.request_invalid", params: { field } });

  it.each([1_000_001, -1, 1400.5, "1400", null])("refuses a set-menu price of %j", (setPrice) => {
    expect(() =>
      validateMenuConfiguration({ menus: [{ ...setMenu, set_price: setPrice }] }),
    ).toThrow(invalid("menus.set_price"));
  });

  it.each([0, 1_000_000])("accepts a whole-cent set-menu price of %i", (setPrice) => {
    expect(() =>
      validateMenuConfiguration({
        menus: [menu, { ...setMenu, set_price: setPrice }],
        sections: menuShells(["ordinary", "set"]),
      }),
    ).not.toThrow();
  });

  it.each([
    ["menu_items.gross_price", { gross_price: 1_000_001 }, []],
    [
      "menu_item_variant_overrides.price",
      { gross_price: null },
      [{ menu_item_id: "dish", variant_id: "large", price: 1_000_001 }],
    ],
  ] as const)("refuses an over-limit surcharge at %s", (field, values, overrides) => {
    expect(() =>
      validateMenuConfiguration({
        menus: [setMenu],
        menu_items: [{ id: "dish", menu_id: "set", ...values }],
        menu_item_variant_overrides: [...overrides],
      }),
    ).toThrow(invalid(field));
  });

  it("accepts null and boundary set-menu surcharges and higher ordinary prices", () => {
    expect(() =>
      validateMenuConfiguration({
        menus: [setMenu, menu],
        sections: menuShells(["set", "ordinary"]),
        menu_items: [
          { id: "dish", menu_id: "set", gross_price: null },
          { id: "fish", menu_id: "set", gross_price: 1_000_000 },
          { id: "ordinary-item", menu_id: "ordinary", gross_price: 1_000_001 },
        ],
        menu_item_variant_overrides: [
          { menu_item_id: "dish", variant_id: "large", price: 1_000_000 },
          { menu_item_id: "ordinary-item", variant_id: "small", price: 1_000_001 },
        ],
      }),
    ).not.toThrow();
  });

  it.each([
    ["set_menu_lines", "menu_id", "ordinary"],
    ["set_menu_variant_exclusions", "menu_item_id", "ordinary-item"],
  ])("refuses %s attached to an ordinary menu", (table, column, id) => {
    expect(() =>
      validateMenuConfiguration({
        menus: [menu, setMenu],
        menu_items: [{ id: "ordinary-item", menu_id: "ordinary" }],
        [table]: [{ [column]: id }],
      }),
    ).toThrow(invalid(`${table}.${column}`));
  });
});

describe("validateMenuConfiguration: takeaway VAT rates", () => {
  const products = [
    { id: "gin", name: "Gin", parent_id: null },
    { id: "single", name: "Single", parent_id: "gin" },
  ];
  const refused = (field: string) =>
    expect.objectContaining({ code: "setup.request_invalid", params: { field } });

  it("refuses a top-level product with no row from the beginning", () => {
    expect(() =>
      validateMenuConfiguration({
        products,
        product_takeaway_vat_rates: [{ product_id: "gin", starts_on: "2027-01-01", rate: 1000 }],
      }),
    ).toThrowError(refused("product_takeaway_vat_rates.product_id"));
  });

  it("refuses a variant whose own rows have none from the beginning", () => {
    expect(() =>
      validateMenuConfiguration({
        products,
        product_takeaway_vat_rates: [
          { product_id: "gin", starts_on: null, rate: 1000 },
          { product_id: "single", starts_on: "2027-01-01", rate: 2100 },
        ],
      }),
    ).toThrowError(refused("product_takeaway_vat_rates.product_id"));
  });

  it("refuses a variant with two rows from the beginning", () => {
    expect(() =>
      validateMenuConfiguration({
        products,
        product_takeaway_vat_rates: [
          { product_id: "gin", starts_on: null, rate: 1000 },
          { product_id: "single", starts_on: null, rate: 1000 },
          { product_id: "single", starts_on: null, rate: 2100 },
        ],
      }),
    ).toThrowError(refused("product_takeaway_vat_rates.starts_on"));
  });

  it("refuses a product with two rows from one day", () => {
    expect(() =>
      validateMenuConfiguration({
        products,
        product_takeaway_vat_rates: [
          { product_id: "gin", starts_on: null, rate: 1000 },
          { product_id: "gin", starts_on: "2027-01-01", rate: 2100 },
          { product_id: "gin", starts_on: "2027-01-01", rate: 1000 },
        ],
      }),
    ).toThrowError(refused("product_takeaway_vat_rates.starts_on"));
  });

  it.each(["2027-02-30", "2027-1-01", "2027-01-01T00:00", "", 20270101])(
    "refuses a start day of %j, which is not a calendar date",
    (startsOn) => {
      expect(() =>
        validateMenuConfiguration({
          products,
          product_takeaway_vat_rates: [
            { product_id: "gin", starts_on: null, rate: 1000 },
            { product_id: "gin", starts_on: startsOn, rate: 2100 },
          ],
        }),
      ).toThrowError(refused("product_takeaway_vat_rates.starts_on"));
    },
  );

  it("refuses a row naming a product the bundle does not carry", () => {
    expect(() =>
      validateMenuConfiguration({
        products,
        product_takeaway_vat_rates: [
          { product_id: "gin", starts_on: null, rate: 1000 },
          { product_id: "tonic", starts_on: null, rate: 2100 },
        ],
      }),
    ).toThrowError(refused("product_takeaway_vat_rates.product_id"));
  });

  it("accepts a variant without rows, a variant with its own first row, and dated rows after the first", () => {
    expect(() =>
      validateMenuConfiguration({
        products: [...products, { id: "double", name: "Double", parent_id: "gin" }],
        product_takeaway_vat_rates: [
          { product_id: "gin", starts_on: null, rate: 1000 },
          { product_id: "gin", starts_on: "2028-02-29", rate: 2100 },
          { product_id: "double", starts_on: null, rate: 2100 },
          { product_id: "double", starts_on: "2027-01-01", rate: 1000 },
        ],
      }),
    ).not.toThrow();
  });
});

it.each(["{", JSON.stringify({ paper: "letter" })])(
  "refuses invalid printed menu preferences from a configuration export (%s)",
  (customer_print_preferences) => {
    expect(() =>
      validateMenuConfiguration({
        menus: [{ id: "menu", customer_print_preferences }],
        sections: menuShells(["menu"]),
      }),
    ).toThrowError(
      expect.objectContaining({
        code: "setup.request_invalid",
        params: { field: "menus.customer_print_preferences" },
      }),
    );
  },
);

describe("validateMenuConfiguration: published editions", () => {
  const photo = `${"a".repeat(64)}.jpg`;
  const other = `${"b".repeat(64)}.jpg`;
  const section = (image: string): MenuDocument["root"]["members"][number] => ({
    kind: "section",
    sectionId: image,
    internalName: "Desserts",
    names: {},
    image,
    color: null,
    members: [],
  });
  const document: MenuDocument = {
    format: MENU_DOCUMENT_FORMAT,
    menuNames: {},
    menuId: "lunch",
    menuName: "Lunch",
    root: { members: [section(other), section(photo)] },
    offers: {},
    home: { shortcuts: [], order: "menu_first" },
  };
  const edition = (of: MenuDocument) => ({
    id: "first",
    menu_id: "lunch",
    document: JSON.stringify(of),
    content_hash: menuDocumentHash(of),
  });
  const photoRows = (...filenames: string[]) =>
    filenames.map((filename) => ({ version_id: "first", filename }));
  const withoutOffers = { ...document, offers: undefined } as unknown as MenuDocument;
  const refusedFor = (field: string) =>
    expect.objectContaining({ code: "setup.request_invalid", params: { field } });

  it("accepts an unchanged edition of its own menu holding the photos its document names", () => {
    expect(() =>
      validateMenuConfiguration({
        menu_versions: [
          edition(document),
          { ...edition({ ...document, root: { members: [] } }), id: "second" },
        ],
        menu_version_images: photoRows(other, photo),
      }),
    ).not.toThrow();
  });

  it.each<[string, Record<string, unknown>]>([
    ["with no document", {}],
    ["whose document is not JSON", { ...edition(document), document: "{" }],
    ["whose document is null", { ...edition(document), document: "null" }],
    ["whose document has no offers", edition(withoutOffers)],
    ["in another format", edition({ ...document, format: 8 as never })],
    ["naming another menu", edition({ ...document, menuId: "dinner" })],
    [
      "changed since",
      { ...edition(document), document: edition({ ...document, menuName: "Brunch" }).document },
    ],
  ])("refuses an edition %s", (_what, row) => {
    expect(() =>
      validateMenuConfiguration({
        menu_versions: [row],
        menu_version_images: photoRows(photo, other),
      }),
    ).toThrowError(refusedFor("menu_versions.document"));
  });

  it.each<[string, Record<string, unknown>[] | undefined]>([
    ["no photo rows", undefined],
    ["a photo row missing", photoRows(photo)],
    ["an extra photo row", photoRows(photo, other, `${"c".repeat(64)}.jpg`)],
    ["another photo's row", photoRows(photo, `${"c".repeat(64)}.jpg`)],
    ["its row under another edition", [...photoRows(photo), { version_id: "x", filename: other }]],
  ])("refuses an edition with %s", (_what, rows) => {
    expect(() =>
      validateMenuConfiguration({ menu_versions: [edition(document)], menu_version_images: rows! }),
    ).toThrowError(refusedFor("menu_version_images.filename"));
  });
});
