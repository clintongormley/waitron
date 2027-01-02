import { asc, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  contentSuggestions,
  kitchenCourses,
  products,
  translationSources,
  withTransaction,
  type Transaction,
  type TranslationSourceRow,
} from "@waitron/db";
import { seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import {
  TRANSLATION_GAP_KINDS,
  type MenuStructureMemberInput,
  type ProductEditorSaveBody,
  type TranslationGapKind,
} from "@waitron/shared";
import { useMenuDb } from "../test/fixtures.js";
import { writeContentLanguages } from "./content-languages.js";
import { resolveTranslationCells } from "./content-translation-cells.js";
import { listTranslationReferences } from "./content-translation-pages.js";
import { listTranslationGapCounts } from "./content-translation-report.js";
import { clearOldMainLanguageSources } from "./content-translation-sources.js";
import type { TranslationCellEdit, TranslationField } from "./content-translation-types.js";
import { saveContentTranslations } from "./content-translations.js";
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

async function unitItem(names: Names, staffName = "STAFF unit"): Promise<Item> {
  const { id } = await app((tx) =>
    createUnit(
      tx,
      {
        staffName,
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

async function extraListItem(names: Names) {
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
  return {
    id,
    body,
    save: (next: Names) => app((tx) => updateExtraList(tx, id, body(next), "es")),
  };
}

async function courseItem(names: Names): Promise<Item> {
  const [row] = await fx.db
    .insert(kitchenCourses)
    .values({ name: "STAFF course", customerNames: names })
    .returning();
  const save = (customerNames: Names) =>
    fx.db.update(kitchenCourses).set({ customerNames }).where(eq(kitchenCourses.id, row!.id));
  return { id: row!.id, save };
}

const setMenuItem = (names: Names) => menuItem(names, { kind: "set_menu", setPrice: "14.00" });
async function menuItem(
  names: Names,
  terms: { kind: "menu" } | { kind: "set_menu"; setPrice: string } = { kind: "menu" },
): Promise<Item> {
  const { menu, root } = await app(async (tx) => {
    const menu = await createMenu(tx, { name: "STAFF menu", names, ...terms });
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

async function includedMenuItem(names: Names): Promise<Item & { remove: () => Promise<unknown> }> {
  const id = newId();
  const { holder, child } = await app(async (tx) => ({
    holder: await createMenu(tx, { name: `STAFF holder ${id}` }),
    child: await createMenu(tx, { name: `STAFF child ${id}`, names: { es: "ES child" } }),
  }));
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
  return { id, save, remove: () => structure(holder.id, []) };
}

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

  it.each(["", 'a"b', "$[0]"])(
    "skips a name held under %j, and keeps the other languages' names",
    async (key) => {
      const item = await rawUnitItem({ [key]: "stray", ...names });
      await item.save({ [key]: "stray", es: "ES two", en: "EN one" });
      await item.save({ [key]: "stray", es: "ES three", en: "EN one" });
      expect(await notes()).toEqual({ en: names });
    },
  );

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

it("leaves another unit's rows alone when a name changes, and when the unit is deleted", async () => {
  const names = { es: "ES one", en: "EN one" };
  const first = await unitItem(names);
  const second = await unitItem({ es: "ES unit", en: "EN unit" }, "STAFF second");
  await first.save({ es: "ES two", en: "EN one" });
  const firstRow = { kind: "unit", itemId: first.id, field: "name", language: "en" };
  const expected = [{ ...firstRow, madeFrom: names }];
  await second.save({ es: "ES unit", en: "EN unit two" });
  await second.save({ es: "ES unit", en: "EN unit" });
  const ofFirst = async () => (await stored()).filter((row) => row.itemId === first.id);
  expect(await ofFirst()).toEqual(expected);
  await app((tx) => deleteUnit(tx, second.id));
  expect(await stored()).toEqual(expected);
});

const context = { fallbackLanguage: "es", required: ["es"] };
const languages = { defaultLanguage: "es", languages: ["es", "en", "fr"] };
const one = { es: "ES one", en: "EN one" };
const two = { es: "ES two", en: "EN one" };

async function cell(
  kind: TranslationGapKind,
  id: string,
  language = "en",
  field: TranslationField = "name",
) {
  const page = await app((tx) =>
    resolveTranslationCells(tx, [{ kind, id, language, field }], context),
  );
  return page.cells[0]!;
}
const unitWas = async (id: string, language = "en") => (await cell("unit", id, language)).was;
const outOfDate = async (kinds?: TranslationGapKind[]) =>
  Object.fromEntries(
    (await app((tx) => listTranslationGapCounts(tx, languages, kinds))).map((row) => [
      row.language,
      "outOfDate" in row ? row.outOfDate : "absent",
    ]),
  );

describe("the old main text an out-of-date translation is read with", () => {
  it.each([
    ["product", "product", "name", productItem],
    ["variant", "product", "name", variantItem],
    ["option_list", "option_list", "name", optionListItem],
    ["option_label", "option_label", "name", optionLabelItem],
    ["extra_list", "extra_list", "name", extraListItem],
    ["menu", "section", "name", menuItem],
    ["set_menu", "section", "name", setMenuItem],
    ["section", "section", "name", sectionItem],
    ["included_menu", "included_menu", "name", includedMenuItem],
    ["unit", "unit", "name", unitItem],
    ["unit", "unit", "abbreviation", abbreviationItem],
    ["course", "course", "name", courseItem],
  ] as const)("comes with a %s's (kept as %s) %s, and with its count", async (...row) => {
    const [kind, storedKind, field, make] = row;
    const item = await make(one);
    expect(await stored()).toEqual([]);
    expect(await cell(kind, item.id, "en", field)).not.toHaveProperty("was");
    await item.save(two);
    // A menu's save deletes its included menus first, which keeps a row for every language.
    expect(await stored()).toEqual(
      (kind === "included_menu" ? ["en", "es"] : ["en"]).map((language) => ({
        kind: storedKind,
        itemId: item.id,
        field,
        language,
        madeFrom: one,
      })),
    );
    expect(await cell(kind, item.id, "en", field)).toMatchObject({ text: "EN one", was: "ES one" });
    expect(await cell(kind, item.id, "es", field)).not.toHaveProperty("was");
    expect(await outOfDate([kind])).toEqual({ es: "absent", en: 1, fr: "absent" });
  });

  it("is never part of the text a save is checked against", async () => {
    const item = await unitItem(one);
    await item.save(two);
    const noted = await cell("unit", item.id);
    expect(noted.was).toBe("ES one");
    await fx.db.delete(translationSources);
    expect({ ...(await cell("unit", item.id)), was: "ES one" }).toEqual(noted);
  });

  it.each<[string, Names]>([
    ["the main text is put back", one],
    ["the main text is emptied", { en: "EN one" }],
    ["the translation is removed", { es: "ES two" }],
    ["the translation is redone", { es: "ES three", en: "EN two" }],
  ])("goes when %s", async (_, next) => {
    const item = await unitItem(one);
    await item.save(two);
    expect(await unitWas(item.id)).toBe("ES one");
    await item.save(next);
    expect(await cell("unit", item.id)).not.toHaveProperty("was");
    expect((await outOfDate()).en).toBe("absent");
  });

  it("is absent when the main text was blank before", async () => {
    const item = await rawUnitItem({ es: "  ", en: "EN one" });
    await item.save({ es: "ES one", en: "EN one" });
    await item.save({ es: " ", en: "EN one" });
    expect(await unitWas(item.id)).toBeUndefined();
    await fx.db.run(sql`update translation_sources set made_from = '{"es":" ","en":"EN one"}'`);
    await item.save({ es: "ES two", en: "EN one" });
    expect(await unitWas(item.id)).toBeUndefined();
    expect((await outOfDate()).en).toBe("absent");
  });

  it("stays away from an included menu saved unchanged, or with no main text of its own", async () => {
    const same = await includedMenuItem(one);
    await same.save(one);
    expect(await cell("included_menu", same.id)).not.toHaveProperty("was");
    const inheriting = await includedMenuItem({ en: "EN one" });
    await inheriting.save({ en: "EN one" });
    await fx.db.run(sql`update sections set names = '{"es":"ES other"}'`);
    expect(await cell("included_menu", inheriting.id)).not.toHaveProperty("was");
    expect((await outOfDate()).en).toBe("absent");
  });

  it("counts a unit once for its name and abbreviation, and a deleted product never", async () => {
    const unit = await unitItem(one);
    const both = (es: string) =>
      app((tx) =>
        updateUnit(tx, unit.id, { name: { ...one, es }, abbreviation: { es, en: "en" } }, "es"),
      );
    await both("ES one");
    await both("ES two");
    expect((await stored()).filter((row) => row.itemId === unit.id)).toHaveLength(2);
    const product = await productItem(one);
    await product.save(two);
    expect((await outOfDate()).en).toBe(2);
    await fx.db.update(products).set({ active: false }).where(eq(products.id, product.id));
    expect((await outOfDate()).en).toBe(1);
  });

  it("lists under Out of date exactly the items the counts count", async () => {
    const config = { defaultLanguage: "es", languages: ["es", "en", "fr", "en-GB"] };
    await app((tx) => writeContentLanguages(tx, config));
    const words = (es: string) => ({ es, en: "EN one", fr: "FR one" });
    const unit = await unitItem({}, "STAFF both");
    const saveUnit = (es: string) =>
      app((tx) =>
        updateUnit(tx, unit.id, { name: words(es), abbreviation: { es, en: "e", fr: "f" } }, "es"),
      );
    await saveUnit("ES one");
    await saveUnit("ES two");
    const deleted = await productItem(words("ES one"));
    await deleted.save(words("ES two"));
    await fx.db.update(products).set({ active: false }).where(eq(products.id, deleted.id));
    const french = await productItem({ es: "ES one", fr: "FR one" });
    await french.save({ es: "ES two", fr: "FR one" });
    const regional = await rawUnitItem({ es: "ES one", "en-GB": "GB one" });
    await regional.save({ es: "ES two", "en-GB": "GB one" });
    await unitItem(one, "STAFF current");

    const list = (...chosen: string[]) =>
      app((tx) =>
        listTranslationReferences(tx, { languages: chosen, show: "outdated" }, context, [
          ...TRANSLATION_GAP_KINDS,
        ]),
      );
    const unitRef = { kind: "unit", id: unit.id };
    const regionalRef = { kind: "unit", id: regional.id };
    const frenchRef = { kind: "product", id: french.id };
    const english = await list("en");
    const inFrench = await list("fr");
    const british = await list("en-GB");
    expect(english).toEqual([unitRef]);
    expect(inFrench).toEqual([frenchRef, unitRef]);
    expect(british).toEqual([regionalRef]);
    expect(await list("en", "fr")).toEqual([frenchRef, unitRef]);
    expect(await list("es")).toEqual([]);
    const counts = await app((tx) => listTranslationGapCounts(tx, config));
    expect(Object.fromEntries(counts.map((row) => [row.language, row.outOfDate]))).toEqual({
      es: undefined,
      en: english.length,
      fr: inFrench.length,
      "en-GB": british.length,
    });
  });
});

describe("a save in the translations window", () => {
  const edit = async (id: string, text: string, language = "en"): Promise<TranslationCellEdit> => ({
    kind: "unit",
    id,
    language,
    field: "name",
    expected: (await cell("unit", id, language)).expected,
    text,
  });
  const save = (edits: TranslationCellEdit[]) =>
    app((tx) => saveContentTranslations(tx, { edits }, context));
  async function outOfDateUnit() {
    const item = await unitItem({ ...one, fr: "FR one" });
    await item.save({ ...two, fr: "FR one" });
    return item.id;
  }

  it("the product Save settles only the unchanged name the form reviewed", async () => {
    const item = await productItem({ ...one, fr: "FR one" });
    const names = { ...two, fr: "FR one" };
    await item.save(names);
    const { expected, text, was } = await cell("product", item.id);
    expect(was).toBe("ES one");
    await app((tx) =>
      saveProductEditor(
        tx,
        item.id,
        {
          ...editorBody(names),
          reviewedNames: {
            edits: [
              { kind: "product", id: item.id, field: "name", language: "en", expected, text },
            ],
          },
        },
        "es",
      ),
    );
    expect(await cell("product", item.id)).not.toHaveProperty("was");
    expect((await cell("product", item.id, "fr")).was).toBe("ES one");
  });

  it("keeps a translation as it is when the same text is saved again", async () => {
    const id = await outOfDateUnit();
    const { saved } = await save([await edit(id, "EN one")]);
    expect(saved[0]).toMatchObject({ text: "EN one" });
    expect(saved[0]).not.toHaveProperty("was");
    expect(await unitWas(id)).toBeUndefined();
    expect(await unitWas(id, "fr")).toBe("ES one");
  });

  it("keeps a translation saved unchanged together with a new main text", async () => {
    const id = await outOfDateUnit();
    const { saved } = await save([await edit(id, "ES three", "es"), await edit(id, "EN one")]);
    expect(saved[1]).not.toHaveProperty("was");
    expect(await unitWas(id)).toBeUndefined();
    expect(await unitWas(id, "fr")).toBe("ES one");
  });

  const undo = async (id: string, text: string) =>
    save([{ ...(await edit(id, text)), suggestionId: "suggestion" }]);

  it("still says a translation is out of date when its suggestion is undone", async () => {
    const id = await outOfDateUnit();
    const { saved } = await undo(id, "EN one");
    expect(saved[0]).toMatchObject({ text: "EN one", was: "ES one" });
    await save([await edit(id, "EN one")]);
    expect(await unitWas(id)).toBeUndefined();
  });

  it("starts again for a changed text, also one sent with a suggestion", async () => {
    await undo(await outOfDateUnit(), "EN two");
    expect(Object.keys(await notes())).toEqual(["es", "fr"]);
  });

  describe("an AI spelling correction", () => {
    const wrong = { es: "Gmabas", en: "Prawns", fr: "Crevettes" };
    async function offerFix(kind: TranslationGapKind, id: string, language = "es") {
      const { expected, text } = await cell(kind, id, language);
      await fx.db.insert(contentSuggestions).values({
        kind,
        itemId: id,
        language,
        expected,
        fixField: language,
        fixWrong: text,
        fixRight: `${text} fixed`,
      });
      return { kind, id, language, field: "name" as const, expected, text: `${text} fixed` };
    }

    it("settles a unit correction and checks the abbreviation against its own field", async () => {
      const { id } = await unitItem(wrong);
      const fix = await offerFix("unit", id);
      const { expected } = await cell("unit", id, "es", "abbreviation");
      const savePair = (text: string) =>
        app((tx) =>
          updateUnit(
            tx,
            id,
            {
              name: { ...wrong, es: fix.text },
              abbreviation: { es: "pr" },
              reviewedNames: { edits: [fix, { ...fix, field: "abbreviation", expected, text }] },
            },
            "es",
          ),
        );
      await expect(savePair(fix.text)).rejects.toMatchObject({
        code: "content.translation_invalid",
      });
      expect((await cell("unit", id, "es")).text).toBe("Gmabas");
      await savePair("pr");
      expect((await cell("unit", id, "es", "abbreviation")).text).toBe("pr");
      expect(await unitWas(id)).toBeUndefined();
      expect(await fx.db.select().from(contentSuggestions)).toEqual([]);
    });

    it("settles the extra list correction when saving its items", async () => {
      const { id, body } = await extraListItem(wrong);
      const fix = await offerFix("extra_list", id);
      await app((tx) =>
        updateExtraList(
          tx,
          id,
          {
            ...body({ ...wrong, es: fix.text }),
            reviewedNames: { edits: [fix] },
          },
          "es",
        ),
      );
      expect(await cell("extra_list", id, "es")).toMatchObject({ text: "Gmabas fixed" });
      expect(await cell("extra_list", id)).not.toHaveProperty("was");
      expect(await fx.db.select().from(contentSuggestions)).toEqual([]);
    });

    it("settles corrections for the option list and its label together", async () => {
      const label = newId();
      const body = (customerName: Names) => optionBody(customerName, [{ id: label, customerName }]);
      const { id } = await app((tx) => createOptionList(tx, body(wrong), "es"));
      const edits = [await offerFix("option_list", id), await offerFix("option_label", label)];
      const saved = await app((tx) =>
        updateOptionList(
          tx,
          id,
          {
            ...body({ ...wrong, es: "Gmabas fixed" }),
            reviewedNames: { edits },
          },
          "es",
        ),
      );
      expect(saved.customerName?.es).toBe("Gmabas fixed");
      expect(saved.labels[0]?.customerName?.es).toBe("Gmabas fixed");
      expect(await cell("option_list", id)).not.toHaveProperty("was");
      expect(await cell("option_label", label)).not.toHaveProperty("was");
      expect(await fx.db.select().from(contentSuggestions)).toEqual([]);
    });

    it("settles a reviewed spelling fix with the product and marks a later typed change", async () => {
      const item = await productItem(wrong);
      const fix = await offerFix("product", item.id);
      await app((tx) =>
        saveProductEditor(
          tx,
          item.id,
          {
            ...editorBody({ ...wrong, es: fix.text }),
            reviewedNames: { edits: [fix] },
          },
          "es",
        ),
      );
      expect(await cell("product", item.id)).not.toHaveProperty("was");
      expect(await fx.db.select().from(contentSuggestions)).toEqual([]);
      await item.save({ ...wrong, es: "ES new" });
      expect((await cell("product", item.id)).was).toBe("Gmabas fixed");
    });

    it("reviews a variant with its parent without settling the parent's suggestion", async () => {
      const variant = {
        name: "STAFF size",
        customerName: wrong,
        kitchenName: null,
        image: null,
        unitPrice: "2.00",
        available: true,
        active: true,
      };
      const parent = await app((tx) =>
        saveProductEditor(tx, null, editorBody(wrong, [variant]), "es"),
      );
      const id = parent.variants[0]!.id!;
      await offerFix("product", parent.id);
      const fix = await offerFix("variant", id);
      await app((tx) =>
        saveProductEditor(
          tx,
          parent.id,
          {
            ...editorBody(wrong, [{ ...variant, id, customerName: { ...wrong, es: fix.text } }]),
            reviewedNames: { edits: [fix] },
          },
          "es",
        ),
      );
      expect((await cell("variant", id, "es")).text).toBe("Gmabas fixed");
      expect(await cell("variant", id)).not.toHaveProperty("was");
      expect(
        await fx.db.select({ id: contentSuggestions.itemId }).from(contentSuggestions),
      ).toEqual([{ id: parent.id }]);
    });

    it.each([
      ["another item", { id: newId() }],
      ["another kind", { kind: "unit" }],
      ["different text", { text: "Other" }],
      ["a disabled language", { language: "de", text: null }],
    ] as const)("refuses a product review for %s", async (_, change) => {
      const item = await productItem(wrong);
      const fix = await offerFix("product", item.id);
      const body = editorBody({ ...wrong, es: fix.text });
      const reviewedNames = { edits: [{ ...fix, ...change }] };
      await expect(
        app((tx) => saveProductEditor(tx, item.id, { ...body, reviewedNames }, "es")),
      ).rejects.toMatchObject({ code: "content.translation_invalid" });
      expect((await cell("product", item.id, "es")).text).toBe("Gmabas");
      expect(await fx.db.select().from(contentSuggestions)).toHaveLength(1);
    });

    it("cannot dismiss a different item's suggestion through the product form", async () => {
      const item = await productItem(wrong);
      const other = await unitItem(wrong);
      const fix = await offerFix("unit", other.id);
      await expect(
        app((tx) =>
          saveProductEditor(
            tx,
            item.id,
            {
              ...editorBody({ ...wrong, es: fix.text }),
              reviewedNames: { edits: [fix] },
            },
            "es",
          ),
        ),
      ).rejects.toMatchObject({ code: "content.translation_invalid" });
      expect((await cell("product", item.id, "es")).text).toBe("Gmabas");
      expect(await fx.db.select().from(contentSuggestions)).toHaveLength(1);
    });

    it.each([
      ["unit", unitItem],
      ["variant", variantItem],
      ["menu", menuItem],
      ["included_menu", includedMenuItem],
    ] as const)("keeps a %s's translations up to date when accepted", async (kind, make) => {
      const { id, save: saveForm } = await make(wrong);
      await save([await offerFix(kind, id)]);
      expect(await cell(kind, id)).not.toHaveProperty("was");
      expect((await outOfDate([kind])).fr).toBe("absent");
      await saveForm({ ...wrong, es: "Langostinos" });
      expect(await cell(kind, id)).toMatchObject({ was: "Gmabas fixed" });
    });

    it("leaves a translation that was out of date before it, and other items, as they were", async () => {
      const item = await unitItem({ es: "ES old", en: "Prawns", fr: "FR old" });
      await item.save({ ...wrong, en: "Prawns" });
      const other = await unitItem(wrong, "STAFF other");
      await other.save({ ...wrong, es: "Langostinos" });
      await save([await offerFix("unit", item.id)]);
      expect(await unitWas(item.id)).toBe("ES old");
      expect(await unitWas(item.id, "fr")).toBeUndefined();
      expect(await unitWas(other.id)).toBe("Gmabas");
    });

    it("marks the translations when a person's own text is saved instead", async () => {
      const { id } = await unitItem(wrong);
      await save([{ ...(await offerFix("unit", id)), text: "Langostinos" }]);
      expect(await unitWas(id)).toBe("Gmabas");
    });

    it("leaves the same spelling of an abbreviation alone", async () => {
      const { id } = await unitItem(wrong);
      const abbreviate = (es: string) =>
        app((tx) => updateUnit(tx, id, { abbreviation: { es, en: "pr" } }, "es"));
      await abbreviate("Gmabas");
      await abbreviate("gb");
      await save([await offerFix("unit", id)]);
      expect((await cell("unit", id, "en", "abbreviation")).was).toBe("Gmabas");
    });

    it("moves on two corrected languages of one item", async () => {
      const { id } = await unitItem(wrong);
      await save([await offerFix("unit", id), await offerFix("unit", id, "en")]);
      expect((await notes()).fr).toEqual({
        es: "Gmabas fixed",
        en: "Prawns fixed",
        fr: "Crevettes",
      });
    });
  });
});

describe("another main language", () => {
  const switchTo = (defaultLanguage: string) =>
    app(async (tx) => {
      await clearOldMainLanguageSources(tx, "es", defaultLanguage);
      await writeContentLanguages(tx, { ...languages, defaultLanguage });
    });

  it("takes the old main language's rows and leaves the others", async () => {
    const item = await unitItem({ ...one, fr: "FR one" });
    await item.save({ ...two, fr: "FR one" });
    await item.save({ es: "ES two", en: "EN two", fr: "FR one" });
    await switchTo("es");
    expect(Object.keys(await notes())).toEqual(["es", "fr"]);
    await switchTo("en");
    expect(await unitWas(item.id, "es")).toBeUndefined();
    expect(await unitWas(item.id, "fr")).toBe("EN one");
  });
});

it("starts afresh when an included menu is taken out of its menu and added again", async () => {
  const kept = await includedMenuItem(one);
  await kept.save(one);
  const item = await includedMenuItem(one);
  await item.save(two);
  expect((await cell("included_menu", item.id)).was).toBe("ES one");
  await item.remove();
  expect((await stored()).map((row) => row.itemId)).toEqual([kept.id, kept.id]);
  await item.save({ es: "ES three", en: "EN one" });
  expect(await cell("included_menu", item.id)).not.toHaveProperty("was");
});
