import { asc, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  translationSources,
  withTransaction,
  type Transaction,
  type TranslationSourceRow,
} from "@waitron/db";
import { seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import type { MenuStructureMemberInput, ProductEditorSaveBody } from "@waitron/shared";
import { useMenuDb } from "../test/fixtures.js";
import { writeContentLanguages } from "./content-languages.js";
import { createExtraList, deleteExtraList, updateExtraList } from "./extras.js";
import { saveMenuStructure } from "./menu-structure-save.js";
import { requireMenuRoot } from "./menu-structure.js";
import { createMenu, createProduct, updateMenuDetails } from "./operations.js";
import { createOptionList, deleteOptionList, updateOptionList } from "./options.js";
import { saveProductEditor } from "./product-editor.js";
import { createUnit, deleteUnit, updateUnit } from "./units.js";

type Names = Record<string, string>;
interface Item {
  id: string;
  save: (names: Names) => Promise<unknown>;
}

const fx = useMenuDb();
const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(fx.db, fn);
const newId = () => crypto.randomUUID();

beforeEach(async () => {
  await seedTaxpayer(fx.db);
  await seedVenueSettings(fx.db);
  await app((tx) =>
    writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "en", "fr"] }),
  );
});

const stored = () =>
  fx.db
    .select()
    .from(translationSources)
    .orderBy(asc(translationSources.itemId), asc(translationSources.language));
afterEach(async () => {
  expect((await stored()).filter((row) => row.language === "")).toEqual([]);
});
const notes = async (field: TranslationSourceRow["field"] = "name") =>
  Object.fromEntries(
    (await stored())
      .filter((row) => row.field === field)
      .map(({ language, madeFrom }) => [language, madeFrom]),
  );

async function unitItem(names: Names): Promise<Item> {
  const { id } = await app((tx) =>
    createUnit(
      tx,
      {
        staffName: "STAFF unit",
        staffAbbreviation: "su",
        name: names,
        abbreviation: {},
        precision: 0,
      },
      "es",
    ),
  );
  return { id, save: (name) => app((tx) => updateUnit(tx, id, { name }, "es")) };
}

/** Past the form, which refuses a language with a region. */
async function rawUnitItem(names: Names): Promise<Item> {
  const { id } = await unitItem({});
  const save = async (name: Names) =>
    fx.db.run(sql`update units set name = ${JSON.stringify(name)} where id = ${id}`);
  await save(names);
  return { id, save };
}

async function abbreviationItem(names: Names): Promise<Item> {
  const { id } = await unitItem({});
  const save = (abbreviation: Names) => app((tx) => updateUnit(tx, id, { abbreviation }, "es"));
  await save(names);
  return { id, save };
}

function editorBody(customerName: Names, variants: ProductEditorSaveBody["variants"] = []) {
  return {
    name: "STAFF dish",
    customerName,
    ordering: "public",
    description: null,
    kitchenName: "KITCHEN dish",
    unitId: null,
    unitPrice: "9.00",
    active: true,
    available: true,
    takeawayVatRate: "21.00",
    image: null,
    variants,
    categoryId: null,
    modifiers: [],
    allergens: null,
    dietaryDeclarations: [],
    color: null,
  };
}

async function productItem(names: Names): Promise<Item> {
  const { id } = await app((tx) => saveProductEditor(tx, null, editorBody(names), "es"));
  return { id, save: (next) => app((tx) => saveProductEditor(tx, id, editorBody(next), "es")) };
}

async function variantItem(names: Names): Promise<Item> {
  const variant = (customerName: Names, id?: string) => ({
    ...(id === undefined ? {} : { id }),
    name: "STAFF size",
    customerName,
    kitchenName: null,
    image: null,
    unitPrice: "2.00",
    available: true,
    active: true,
  });
  const parent = await app((tx) =>
    saveProductEditor(tx, null, editorBody({ es: "ES dish" }, [variant(names)]), "es"),
  );
  const id = parent.variants[0]!.id!;
  return {
    id,
    save: (next) =>
      app((tx) =>
        saveProductEditor(tx, parent.id, editorBody({ es: "ES dish" }, [variant(next, id)]), "es"),
      ),
  };
}

const optionBody = (customerName: Names | null, labels: { id: string; customerName: Names }[]) => ({
  name: "STAFF options",
  customerName,
  kitchenName: null,
  active: true,
  defaultLabelId: null,
  labels: labels.map((label) => ({ ...label, name: `STAFF ${label.id}`, kitchenName: null })),
});

async function optionListItem(names: Names): Promise<Item> {
  const labels = [{ id: newId(), customerName: {} }];
  const { id } = await app((tx) => createOptionList(tx, optionBody(names, labels), "es"));
  return {
    id,
    save: (next) => app((tx) => updateOptionList(tx, id, optionBody(next, labels), "es")),
  };
}

async function optionLabelItem(names: Names): Promise<Item & { listId: string }> {
  const id = newId();
  const { id: listId } = await app((tx) =>
    createOptionList(tx, optionBody(null, [{ id, customerName: names }]), "es"),
  );
  return {
    id,
    listId,
    save: (next) =>
      app((tx) =>
        updateOptionList(tx, listId, optionBody(null, [{ id, customerName: next }]), "es"),
      ),
  };
}

async function extraListItem(names: Names): Promise<Item> {
  const offered = await app((tx) =>
    createProduct(tx, {
      name: "STAFF extra",
      customerName: { es: "ES extra" },
      categoryId: null,
      unitId: null,
      unitPrice: "1.00",
    }),
  );
  const body = (customerName: Names) => ({
    name: "STAFF extras",
    customerName,
    kitchenName: null,
    active: true,
    minPicks: 0,
    maxPicks: null,
    items: [{ productId: offered.id, price: "1.00" }],
  });
  const { id } = await app((tx) => createExtraList(tx, body(names), "es"));
  return { id, save: (next) => app((tx) => updateExtraList(tx, id, body(next), "es")) };
}

async function menuItem(names: Names): Promise<Item> {
  const { menu, root } = await app(async (tx) => {
    const menu = await createMenu(tx, { name: "STAFF menu", names });
    return { menu, root: await requireMenuRoot(tx, menu.id) };
  });
  return { id: root, save: (next) => app((tx) => updateMenuDetails(tx, menu.id, { names: next })) };
}

const structure = (menuId: string, rows: MenuStructureMemberInput[]) =>
  app((tx) => saveMenuStructure(tx, menuId, { rows, prices: [] }));

async function sectionItem(names: Names): Promise<Item & { menuId: string }> {
  const menu = await app((tx) => createMenu(tx, { name: "STAFF holder" }));
  const id = newId();
  const memberId = newId();
  const save = (next: Names) =>
    structure(menu.id, [
      {
        id: memberId,
        kind: "section",
        sectionId: id,
        internalName: "STAFF section",
        names: next,
        image: null,
        color: null,
        rows: [],
      },
    ]);
  await save(names);
  return { id, menuId: menu.id, save };
}

async function includedMenuItem(names: Names): Promise<Item> {
  const { holder, child } = await app(async (tx) => ({
    holder: await createMenu(tx, { name: "STAFF holder" }),
    child: await createMenu(tx, { name: "STAFF child", names: { es: "ES child" } }),
  }));
  const id = newId();
  const save = (next: Names) =>
    structure(holder.id, [
      {
        id,
        kind: "include",
        menuId: child.id,
        folder: { showAsFolder: true, overrides: { names: next } },
      },
    ]);
  await save(names);
  return { id, save };
}

describe("a form's save that changes one language's text", () => {
  it.each([
    ["product", "product", "name", productItem],
    ["variant", "product", "name", variantItem],
    ["option list", "option_list", "name", optionListItem],
    ["option label", "option_label", "name", optionLabelItem],
    ["extra list", "extra_list", "name", extraListItem],
    ["menu", "section", "name", menuItem],
    ["section", "section", "name", sectionItem],
    ["unit name", "unit", "name", unitItem],
    ["unit abbreviation", "unit", "abbreviation", abbreviationItem],
  ] as const)(
    "keeps the old names beside the %s's other language",
    async (_, kind, field, make) => {
      const names = { es: "ES one", en: "EN one" };
      const item = await make(names);
      expect(await stored()).toEqual([]);
      await item.save({ es: "ES two", en: "EN one" });
      expect(await stored()).toEqual([
        { kind, itemId: item.id, field, language: "en", madeFrom: names },
      ]);
    },
  );
});

describe("a menu saved whole with a named included menu", () => {
  const names = { es: "ES one", en: "EN one" };

  it("writes the names each language stands beside, the same on every unchanged save", async () => {
    const item = await includedMenuItem(names);
    expect(await stored()).toEqual([]);
    await item.save(names);
    const once = await stored();
    expect(once).toEqual(
      ["en", "es"].map((language) => ({
        kind: "included_menu",
        itemId: item.id,
        field: "name",
        language,
        madeFrom: names,
      })),
    );
    await item.save(names);
    expect(await stored()).toEqual(once);
  });

  it("keeps the first text through two changes, and starts again for a redone translation", async () => {
    const item = await includedMenuItem(names);
    await item.save({ es: "ES two", en: "EN one" });
    await item.save({ es: "ES three", en: "EN one" });
    expect((await notes()).en).toEqual(names);
    await item.save({ es: "ES three", en: "EN two" });
    await item.save({ es: "ES four", en: "EN two" });
    expect((await notes()).en).toEqual({ es: "ES three", en: "EN two" });
  });

  it("fills in the main text given to a name that had none", async () => {
    const item = await includedMenuItem({ en: "EN one" });
    await item.save({ en: "EN one" });
    expect(await notes()).toEqual({ en: { en: "EN one" } });
    await item.save({ en: "EN one", es: "ES one" });
    await item.save({ en: "EN one", es: "ES two" });
    expect((await notes()).en).toEqual({ en: "EN one", es: "ES one" });
  });

  it("forgets an old translation that comes back beside a newer main text", async () => {
    const item = await includedMenuItem(names);
    await item.save({ es: "ES two", en: "EN two" });
    const change = (next: Names) =>
      fx.db.run(
        sql`update section_members set folder_names = ${JSON.stringify(next)} where id = ${item.id}`,
      );
    await change({ es: "ES two", en: "EN one" });
    expect((await notes()).en).toBeUndefined();
  });
});

describe("which names a translation is kept beside", () => {
  const names = { es: "ES one", en: "EN one" };

  it("keeps the first text through two changes", async () => {
    const item = await unitItem(names);
    await item.save({ es: "ES two", en: "EN one" });
    await item.save({ es: "ES three", en: "EN one" });
    expect(await notes()).toEqual({ en: names });
  });

  it("leaves the old names in place when the text is put back", async () => {
    const item = await unitItem(names);
    await item.save({ es: "ES two", en: "EN one" });
    await item.save(names);
    expect(await notes()).toEqual({ en: names });
  });

  it("keeps nothing when one save changes both languages", async () => {
    const item = await unitItem(names);
    await item.save({ es: "ES two", en: "EN two" });
    expect(await stored()).toEqual([]);
  });

  it("clears a translation's row when it is redone, and keeps the other language beside it", async () => {
    const item = await unitItem({ ...names, fr: "FR one" });
    await item.save({ es: "ES two", en: "EN one", fr: "FR one" });
    await item.save({ es: "ES two", en: "EN two", fr: "FR one" });
    expect(await notes()).toEqual({
      es: { es: "ES two", en: "EN one", fr: "FR one" },
      fr: { es: "ES one", en: "EN one", fr: "FR one" },
    });
  });

  it("clears a removed translation's row and keeps the main text's", async () => {
    const item = await unitItem(names);
    await item.save({ es: "ES two", en: "EN one" });
    await item.save({ es: "ES two" });
    expect(await notes()).toEqual({ es: { es: "ES two", en: "EN one" } });
  });

  it("writes nothing when a blank is filled", async () => {
    const item = await unitItem({ es: "ES one" });
    await item.save(names);
    await item.save({ ...names, fr: "FR one" });
    expect(await stored()).toEqual([]);
  });

  it("fills in a main text that was blank when the row was written", async () => {
    const item = await unitItem({ en: "EN one", fr: "FR one" });
    await item.save({ en: "EN one", fr: "FR two" });
    await item.save({ en: "EN one", fr: "FR two", es: "ES one" });
    expect(await notes()).toEqual({ en: { en: "EN one", fr: "FR one" } });
    await item.save({ en: "EN one", fr: "FR two", es: "ES two" });
    expect(await notes()).toEqual({
      en: { en: "EN one", fr: "FR one", es: "ES one" },
      fr: { en: "EN one", fr: "FR two", es: "ES one" },
    });
  });

  it("reads a language with a region as one language", async () => {
    const item = await rawUnitItem({ es: "ES one", "pt-BR": "PT one" });
    await item.save({ es: "ES two", "pt-BR": "PT one" });
    expect(await notes()).toEqual({ "pt-BR": { es: "ES one", "pt-BR": "PT one" } });
    await item.save({ es: "ES two", "pt-BR": "PT two" });
    expect((await notes())["pt-BR"]).toBeUndefined();
  });

  it("skips a name held under no language, and keeps the other languages' names", async () => {
    const item = await rawUnitItem({ "": "stray", ...names });
    await item.save({ "": "stray", es: "ES two", en: "EN one" });
    await item.save({ "": "stray", es: "ES three", en: "EN one" });
    expect(await notes()).toEqual({ en: names });
  });

  it("writes nothing when only other columns are saved", async () => {
    const item = await unitItem(names);
    await app((tx) => updateUnit(tx, item.id, { staffName: "STAFF other", precision: 2 }, "es"));
    await fx.db.run(sql`update units set name = '{"en":"EN one","es":"ES one"}'`);
    expect(await stored()).toEqual([]);
  });
});

describe("text that is not a map of names", () => {
  it("never refuses a save of a product's names, malformed or null", async () => {
    const item = await productItem({ es: "ES one", en: "EN one" });
    const write = (text: string | null) =>
      fx.db.run(sql`update products set customer_name = ${text} where id = ${item.id}`);
    for (const text of ["{broken", null, '"ES"', "[1]", "{broken", '{"es":1,"en":null}', null]) {
      await write(text);
      const [row] = await fx.db.all<{ text: string | null }>(
        sql`select customer_name as text from products where id = ${item.id}`,
      );
      expect(row!.text).toBe(text);
    }
    expect(await stored()).toEqual([]);
  });

  it("never refuses a save over a malformed stored row, and replaces the row", async () => {
    const item = await unitItem({ es: "ES one", en: "EN one" });
    await item.save({ es: "ES two", en: "EN one" });
    await fx.db.run(sql`update translation_sources set made_from = '{broken'`);
    await item.save({ es: "ES three", en: "EN one" });
    expect(await notes()).toEqual({ en: { es: "ES two", en: "EN one" } });
  });

  it("never refuses a menu's save over a malformed stored row", async () => {
    const names = { es: "ES one", en: "EN one" };
    const item = await includedMenuItem(names);
    await item.save(names);
    await fx.db.run(sql`update translation_sources set made_from = '{broken'`);
    await item.save(names);
    expect(await notes()).toEqual({ es: names, en: names });
  });
});

describe("a deleted item", () => {
  const names = { es: "ES one", en: "EN one" };
  const changed = { es: "ES two", en: "EN one" };

  it.each([
    [
      "unit",
      async () => {
        const item = await unitItem(names);
        return { ...item, remove: (tx: Transaction) => deleteUnit(tx, item.id) };
      },
    ],
    [
      "extra list",
      async () => {
        const item = await extraListItem(names);
        return { ...item, remove: (tx: Transaction) => deleteExtraList(tx, item.id) };
      },
    ],
    [
      "option list",
      async () => {
        const item = await optionListItem(names);
        return { ...item, remove: (tx: Transaction) => deleteOptionList(tx, item.id) };
      },
    ],
    [
      "option label with its list",
      async () => {
        const item = await optionLabelItem(names);
        return { ...item, remove: (tx: Transaction) => deleteOptionList(tx, item.listId) };
      },
    ],
    [
      "section",
      async () => {
        const item = await sectionItem(names);
        return {
          ...item,
          remove: (tx: Transaction) => saveMenuStructure(tx, item.menuId, { rows: [], prices: [] }),
        };
      },
    ],
  ] as const)("takes a %s's rows and no other item's", async (_, make) => {
    const other = await productItem(names);
    await other.save(changed);
    const item = await make();
    await item.save(changed);
    expect(await stored()).toHaveLength(2);
    await app<unknown>(item.remove);
    expect((await stored()).map((row) => row.itemId)).toEqual([other.id]);
  });
});

it("leaves another item's rows alone when a name changes", async () => {
  const [first, second] = [
    await productItem({ es: "ES one", en: "EN one" }),
    await unitItem({ es: "ES unit", en: "EN unit" }),
  ];
  await first.save({ es: "ES two", en: "EN one" });
  await second.save({ es: "ES unit two", en: "EN unit" });
  await second.save({ es: "ES unit two", en: "EN unit two" });
  expect((await stored()).filter((row) => row.language === "en")).toMatchObject([
    { itemId: first.id, madeFrom: { es: "ES one", en: "EN one" } },
  ]);
});
