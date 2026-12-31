import { missingSent, productEvidence } from "../test/suggestion-fixture.js";
import { storedMenuParts } from "../test/menu-parts.js";
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  categories,
  contentSuggestions,
  extraLists,
  optionLabels,
  optionLists,
  products,
  sections,
  units,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import type { ContentLanguages } from "@waitron/shared";
import { createCategory } from "./categories.js";
import { createMenu, createProduct, deactivateMenu, deactivateProduct } from "./operations.js";
import { writeContentLanguages } from "./content-languages.js";
import {
  listAbsentTranslationRefs,
  listTranslationGapRows,
  listTranslationTargets,
  resolveTranslationTargets,
} from "./content-translation-targets.js";
import type { TranslationRef } from "./content-translation-types.js";
import type { SuggestionItem } from "./content-suggestion-types.js";
import { setIncludeFolder } from "./include-folder.js";
import { addMember } from "./sections.js";
import {
  buildSuggestionJob,
  collectSuggestionItems,
  isLiveTarget,
  parseSuggestionRef,
  pruneSuggestions,
  readSuggestionGaps,
  suggestionRef,
  TEXT_LIMIT,
} from "./content-suggestion-collect.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
beforeEach(() => seedVenueSettings(suite.db));
const THREE: ContentLanguages = { defaultLanguage: "ca", languages: ["ca", "es", "en"] };
const ONE: ContentLanguages = { defaultLanguage: "ca", languages: ["ca"] };
const context = { fallbackLanguage: "ca", required: [] };
const KINDS = [
  "product",
  "variant",
  "option_list",
  "option_label",
  "extra_list",
  "menu",
  "section",
  "included_menu",
  "unit",
];

interface Lunch {
  menuId: string;
  rootId: string;
}

async function rootOf(tx: Transaction, menuId: string): Promise<string> {
  const [row] = await storedMenuParts(tx, menuId).then((rows) =>
    rows.map((row) => ({ root: row.rootSectionId })),
  );
  return row!.root;
}

/** Seeds the taxpayer, saves the languages and makes Lunch, whose own names are complete. */
async function inVenue<T>(
  config: ContentLanguages,
  body: (tx: Transaction, lunch: Lunch) => Promise<T>,
): Promise<T> {
  await seedTaxpayer(suite.db);
  return withTransaction(suite.db, async (tx) => {
    await writeContentLanguages(tx, config);
    const menu = await createMenu(tx, {
      name: "STAFF Lunch",
      names: Object.fromEntries(
        config.languages.map((language) => [language, `CLIENT-${language.toUpperCase()} Lunch`]),
      ),
    });
    return body(tx, { menuId: menu.id, rootId: await rootOf(tx, menu.id) });
  });
}

async function product(
  tx: Transaction,
  name: string,
  customerName: Record<string, string> | null,
  categoryId: string | null = null,
): Promise<string> {
  const created = await createProduct(tx, {
    categoryId,
    unitId: null,
    name: `STAFF ${name}`,
    kitchenName: `KITCHEN ${name}`,
    customerName,
    unitPrice: "3.00",
  });
  return created.id;
}

/** Written directly: the variant editor refuses a customer-facing name with no default-language text. */
async function variant(
  tx: Transaction,
  parentId: string,
  name: string,
  customerName: Record<string, string> | null,
): Promise<string> {
  const [row] = await tx
    .insert(products)
    .values({
      parentId,
      name: `STAFF ${name}`,
      kitchenName: `KITCHEN ${name}`,
      customerName,
    })
    .returning({ id: products.id });
  return row!.id;
}

async function optionList(
  tx: Transaction,
  name: string,
  customerName: Record<string, string> | null,
): Promise<string> {
  const [row] = await tx
    .insert(optionLists)
    .values({ name: `STAFF ${name}`, kitchenName: `KITCHEN ${name}`, customerName })
    .returning({ id: optionLists.id });
  return row!.id;
}

async function optionLabel(
  tx: Transaction,
  listId: string,
  name: string,
  customerName: Record<string, string> | null,
): Promise<string> {
  const [row] = await tx
    .insert(optionLabels)
    .values({ listId, name: `STAFF ${name}`, kitchenName: `KITCHEN ${name}`, customerName })
    .returning({ id: optionLabels.id });
  return row!.id;
}

async function extraList(
  tx: Transaction,
  name: string,
  customerName: Record<string, string> | null,
): Promise<string> {
  const [row] = await tx
    .insert(extraLists)
    .values({ name: `STAFF ${name}`, kitchenName: `KITCHEN ${name}`, customerName })
    .returning({ id: extraLists.id });
  return row!.id;
}

async function section(
  tx: Transaction,
  menuId: string,
  name: string,
  names: Record<string, string>,
): Promise<string> {
  const [row] = await tx
    .insert(sections)
    .values({ internalName: `STAFF ${name}`, names, ownerMenuId: menuId })
    .returning({ id: sections.id });
  return row!.id;
}

async function rename(tx: Transaction, productId: string, name: string): Promise<void> {
  await tx.update(products).set({ name }).where(eq(products.id, productId));
}

const position = (ref: string) => KINDS.indexOf(ref.slice(0, ref.indexOf(":")));
const compareRefs = (a: string, b: string) => position(a) - position(b) || (a < b ? -1 : 1);
const sortRefs = (refs: string[]) => [...refs].sort(compareRefs);
const inListOrder = <T extends { ref: string }>(rows: T[]) =>
  [...rows].sort((a, b) => compareRefs(a.ref, b.ref));

describe("suggestion refs", () => {
  it("writes a ref as kind and id, and reads back only a well-formed one", () => {
    expect(suggestionRef({ kind: "option_label", id: "abc" })).toBe("option_label:abc");
    expect(parseSuggestionRef("option_label:abc")).toEqual({ kind: "option_label", id: "abc" });
    expect(parseSuggestionRef("section:a:b")).toEqual({ kind: "section", id: "a:b" });
    for (const ref of ["", "product", "product:", ":abc", "widget:abc"])
      expect(parseSuggestionRef(ref)).toBeNull();
  });
});

describe("what counts as still there", () => {
  it("lists the live items with no customer-facing name at all, in the dialog's order, and nothing else", async () => {
    await inVenue(THREE, async (tx, lunch) => {
      const breadId = await product(tx, "Bread", null);
      const oilId = await product(tx, "Oil", {});
      const wineId = await product(tx, "Wine", { ca: "CLIENT-CA Wine" });
      const glassId = await variant(tx, wineId, "Glass", null);
      const donenessId = await optionList(tx, "Doneness", null);
      const rareId = await optionLabel(tx, donenessId, "Rare", {});
      const sauces = await extraList(tx, "Sauces", null);
      await tx.insert(units).values({
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { ca: "CLIENT-CA CA portion" },
        abbreviation: { ca: "r." },
        precision: 0,
      });
      const bar = await createMenu(tx, { name: "STAFF Bar", names: { ca: "CLIENT-CA Bar" } });
      const barRoot = await rootOf(tx, bar.id);
      await tx.update(sections).set({ names: {} }).where(eq(sections.id, barRoot));
      const dishes = await section(tx, lunch.menuId, "Dishes", {});
      const flatbread = await product(tx, "Flatbread", null);
      await deactivateProduct(tx, flatbread);
      const vermouth = await product(tx, "Vermouth", { ca: "CLIENT-CA Vermouth" });
      await variant(tx, vermouth, "Large vermouth", null);
      await tx.update(products).set({ active: false }).where(eq(products.id, vermouth));
      const spice = await optionList(tx, "Spicy", { ca: "CLIENT-CA Spicy" });
      await optionLabel(tx, spice, "Very", null);
      await tx.update(optionLists).set({ active: false }).where(eq(optionLists.id, spice));
      const terrace = await createMenu(tx, {
        name: "STAFF Terrace",
        names: { ca: "CLIENT-CA Terrace" },
      });
      await section(tx, terrace.id, "Desserts", {});
      await deactivateMenu(tx, terrace.id);

      expect((await listAbsentTranslationRefs(tx)).map(suggestionRef)).toEqual(
        sortRefs([
          `product:${breadId}`,
          `product:${oilId}`,
          `variant:${glassId}`,
          `option_list:${donenessId}`,
          `option_label:${rareId}`,
          `extra_list:${sauces}`,
          `menu:${barRoot}`,
          `section:${dishes}`,
        ]),
      );
    });
  });

  it("treats only a present, eligible item whose own row and owner are active as live", async () => {
    await inVenue(THREE, async (tx, lunch) => {
      const breadId = await product(tx, "Bread", null);
      const flatbread = await product(tx, "Flatbread", null);
      await deactivateProduct(tx, flatbread);
      const vermouth = await product(tx, "Vermouth", null);
      const largeId = await variant(tx, vermouth, "Large vermouth", null);
      await tx.update(products).set({ active: false }).where(eq(products.id, vermouth));
      const drinks = await createMenu(tx, {
        name: "STAFF Drinks",
        names: { ca: "CLIENT-CA Drinks" },
      });
      const include = await addMember(tx, lunch.rootId, {
        kind: "section",
        sectionId: await rootOf(tx, drinks.id),
      });
      await deactivateMenu(tx, drinks.id);
      const refs: TranslationRef[] = [
        { kind: "product", id: breadId },
        { kind: "product", id: "no-such-product" },
        { kind: "product", id: largeId },
        { kind: "product", id: flatbread },
        { kind: "variant", id: largeId },
        { kind: "included_menu", id: include.id },
      ];
      const { targets } = await resolveTranslationTargets(tx, "ca", refs, context);
      expect(targets.map((entry) => isLiveTarget(entry))).toEqual([
        true,
        false,
        false,
        false,
        false,
        false,
      ]);
      // Each refusal above rests on one flag alone: a variant asked for as a product on
      // `eligible`, the deleted product on `active`, the variant of the deleted product on
      // `ownerActive`. The include of a switched-off menu is already not eligible.
      expect(
        targets.map(
          (entry) =>
            entry.state === "present" && {
              eligible: entry.target.eligible,
              active: entry.structure.active,
              ownerActive: entry.structure.ownerActive,
            },
        ),
      ).toEqual([
        { eligible: true, active: true, ownerActive: true },
        false,
        { eligible: false, active: true, ownerActive: true },
        { eligible: true, active: false, ownerActive: true },
        { eligible: true, active: true, ownerActive: false },
        { eligible: false, active: true, ownerActive: true },
      ]);
    });
  });
});

describe("the gaps a run starts from", () => {
  const missingByRef = async (tx: Transaction) =>
    Object.fromEntries(
      [...(await readSuggestionGaps(tx, context))].map(([ref, gap]) => [ref, [...gap.missing]]),
    );

  it("holds every live item blank in at least one enabled language, with the languages it is blank in", async () => {
    await inVenue(THREE, async (tx, lunch) => {
      const noEn = await product(tx, "Bread", { ca: "CLIENT-CA Bread", es: "CLIENT-ES Bread" });
      const noDefault = await product(tx, "Oil", {
        es: "CLIENT-ES Oil",
        en: "CLIENT-EN Oil",
      });
      const spaces = await product(tx, "Salt", {
        ca: "CLIENT-CA Salt",
        es: "  ",
        en: "CLIENT-EN Salt",
      });
      const honey = await product(tx, "Honey", {
        ca: "CLIENT-CA Honey",
        es: "\t",
        en: "CLIENT-EN Honey",
      });
      await product(tx, "Wine", {
        ca: "CLIENT-CA Wine",
        es: "CLIENT-ES Wine",
        en: "CLIENT-EN Wine",
      });
      const nameless = await product(tx, "Flatbread", null);
      const empty = await product(tx, "Cheese", {});
      const gone = await product(tx, "Vermouth", null);
      await deactivateProduct(tx, gone);
      const glass = await variant(tx, noEn, "Large bread", { en: "CLIENT-EN Big bread" });
      const doneness = await optionList(tx, "Doneness", null);
      const rare = await optionLabel(tx, doneness, "Rare", { ca: "CLIENT-CA Rare" });
      const sauces = await extraList(tx, "Sauces", null);
      const sides = await extraList(tx, "Side dishes", { ca: "CLIENT-CA Side dishes" });
      const [portion] = await tx
        .insert(units)
        .values({
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: { ca: "CLIENT-CA CA portion", es: "CLIENT-ES Portion" },
          abbreviation: { ca: "r." },
          precision: 0,
        })
        .returning({ id: units.id });
      const drinks = await createMenu(tx, {
        name: "STAFF Drinks",
        names: { ca: "CLIENT-CA Drinks", es: "CLIENT-ES Drinks" },
      });
      const drinksRoot = await rootOf(tx, drinks.id);
      const include = await addMember(tx, lunch.rootId, { kind: "section", sectionId: drinksRoot });
      await setIncludeFolder(
        tx,
        lunch.rootId,
        include.id,
        {
          showAsFolder: false,
          overrides: { names: { ca: "CLIENT-CA House drinks" }, color: null, image: null },
        },
        "ca",
      );
      const mains = await section(tx, lunch.menuId, "Dishes", {});

      expect(await missingByRef(tx)).toEqual({
        [`product:${noEn}`]: ["en"],
        [`product:${noDefault}`]: ["ca"],
        [`product:${spaces}`]: ["es"],
        [`product:${honey}`]: ["es"],
        [`product:${nameless}`]: ["ca", "es", "en"],
        [`product:${empty}`]: ["ca", "es", "en"],
        [`variant:${glass}`]: ["ca", "es"],
        [`option_list:${doneness}`]: ["ca", "es", "en"],
        [`option_label:${rare}`]: ["es", "en"],
        [`extra_list:${sauces}`]: ["ca", "es", "en"],
        [`extra_list:${sides}`]: ["es", "en"],
        [`menu:${drinksRoot}`]: ["en"],
        [`section:${mains}`]: ["ca", "es", "en"],
        [`included_menu:${include.id}`]: ["en"],
        [`unit:${portion!.id}`]: ["en"],
      });
      const listed = new Set<string>();
      for (const language of THREE.languages) {
        let after: string | null = null;
        do {
          const page = await listTranslationTargets(tx, language, after ? { after } : {}, context);
          for (const row of page.rows) listed.add(suggestionRef(row));
          after = page.next;
        } while (after !== null);
      }
      for (const ref of await listAbsentTranslationRefs(tx)) listed.add(suggestionRef(ref));
      expect((await listTranslationGapRows(tx, THREE)).map(suggestionRef)).toEqual(
        sortRefs([...listed]),
      );
    });
  });

  it("treats tabs and newlines as missing text when collecting suggestions", async () => {
    await inVenue(THREE, async (tx) => {
      const breadId = await product(tx, "Bread", { ca: "CLIENT-CA Bread", es: "\t" });
      const oilId = await product(tx, "Oil", { ca: "\n", es: "CLIENT-ES Oil" });
      expect(await missingByRef(tx)).toEqual({
        [`product:${breadId}`]: ["es", "en"],
        [`product:${oilId}`]: ["ca", "en"],
      });
      const items = await collectSuggestionItems(tx, context, new Set());
      expect(items.map(({ ref, existing, missing }) => ({ ref, existing, missing }))).toEqual(
        inListOrder([
          { ref: `product:${breadId}`, existing: { ca: "CLIENT-CA Bread" }, missing: ["es", "en"] },
          {
            ref: `product:${oilId}`,
            existing: { es: "CLIENT-ES Oil" },
            missing: ["ca", "en"],
          },
        ]),
      );
    });
  });

  it("collects from, prunes against and builds a job from the gaps it is handed, leaving them as they were", async () => {
    await inVenue(THREE, async (tx) => {
      const breadId = await product(tx, "Bread", { ca: "CLIENT-CA Bread" });
      const oilId = await product(tx, "Oil", { ca: "CLIENT-CA Oil" });
      const gaps = await readSuggestionGaps(tx, context);
      await tx
        .update(products)
        .set({ customerName: { ca: "CLIENT-CA Oil", es: "CLIENT-ES Oil", en: "CLIENT-EN Oil" } })
        .where(eq(products.id, oilId));
      await tx.insert(contentSuggestions).values([
        {
          kind: "product",
          itemId: breadId,
          language: "es",
          text: "CLIENT-ES Bread",
          expected: await productEvidence(tx, breadId, "es"),
        },
        {
          kind: "product",
          itemId: oilId,
          language: "es",
          text: "CLIENT-ES Oil",
          expected: await productEvidence(tx, oilId, "es"),
        },
      ]);

      await pruneSuggestions(tx, context, gaps);
      expect(await tx.select().from(contentSuggestions)).toHaveLength(2);
      const items = await collectSuggestionItems(tx, context, new Set(), gaps);
      expect(items.map(({ ref, missing }) => ({ ref, missing }))).toEqual(
        inListOrder([
          { ref: `product:${breadId}`, missing: ["en"] },
          { ref: `product:${oilId}`, missing: ["en"] },
        ]),
      );
      const draft = await buildSuggestionJob(tx, context, new Set(), gaps);
      expect(missingSent(draft!.sent)).toEqual({
        [`product:${breadId}`]: ["en"],
        [`product:${oilId}`]: ["en"],
      });
      for (const gap of gaps.values()) expect([...gap.missing]).toEqual(["es", "en"]);

      await pruneSuggestions(tx, context);
      expect(
        (await tx.select({ itemId: contentSuggestions.itemId }).from(contentSuggestions)).map(
          (row) => row.itemId,
        ),
      ).toEqual([breadId]);
    });
  });

  it("holds a one-language venue's names with no text at all, and its names blank in that language", async () => {
    await inVenue(ONE, async (tx) => {
      const nameless = await product(tx, "Flatbread", null);
      const empty = await product(tx, "Cheese", {});
      const blank = await product(tx, "Bread", { ca: " ", es: "CLIENT-ES Bread" });
      await product(tx, "Wine", { ca: "CLIENT-CA Wine" });
      expect(await missingByRef(tx)).toEqual({
        [`product:${nameless}`]: ["ca"],
        [`product:${empty}`]: ["ca"],
        [`product:${blank}`]: ["ca"],
      });
    });
  });
});

describe("collecting what is missing", () => {
  it("collects every missing name across the nine kinds with its family, its category and its staff name", async () => {
    await inVenue(THREE, async (tx, lunch) => {
      const beers = await createCategory(tx, { name: "TAP BEERS" });
      const draftBeer = await product(tx, "Draft", { ca: "CLIENT-CA Draft beer" }, beers.id);
      const pint = await variant(tx, draftBeer, "Pint", { en: "CLIENT-EN Pint" });
      const donenessId = await optionList(tx, "Doneness", {
        ca: "CLIENT-CA Doneness",
        es: "CLIENT-ES Doneness",
      });
      const rareId = await optionLabel(tx, donenessId, "Rare", { ca: "CLIENT-CA Rare" });
      const sides = await extraList(tx, "Sides", { ca: "CLIENT-CA Side dishes" });
      const drinks = await createMenu(tx, {
        name: "STAFF Drinks",
        names: { ca: "CLIENT-CA Drinks", es: "CLIENT-ES Drinks" },
      });
      const drinksRoot = await rootOf(tx, drinks.id);
      const dishes = await section(tx, lunch.menuId, "Dishes", { ca: "CLIENT-CA Dishes" });
      const include = await addMember(tx, lunch.rootId, { kind: "section", sectionId: drinksRoot });
      await setIncludeFolder(
        tx,
        lunch.rootId,
        include.id,
        {
          showAsFolder: false,
          overrides: {
            names: { ca: "CLIENT-CA House drinks" },
            color: "teal",
            image: null,
          },
        },
        "ca",
      );
      const [racio] = await tx
        .insert(units)
        .values({
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: { ca: "CLIENT-CA CA portion", es: "CLIENT-ES Portion" },
          abbreviation: { ca: "r." },
          precision: 0,
        })
        .returning({ id: units.id });

      expect(await collectSuggestionItems(tx, context, new Set())).toEqual([
        {
          ref: `product:${draftBeer}`,
          kind: "product",
          family: `product:${draftBeer}`,
          category: "TAP BEERS",
          staffName: "STAFF Draft",
          existing: { ca: "CLIENT-CA Draft beer" },
          missing: ["es", "en"],
        },
        {
          ref: `variant:${pint}`,
          kind: "variant",
          family: `product:${draftBeer}`,
          category: "TAP BEERS",
          staffName: "STAFF Pint",
          existing: { en: "CLIENT-EN Pint" },
          missing: ["ca", "es"],
        },
        {
          ref: `option_list:${donenessId}`,
          kind: "option_list",
          family: `option_list:${donenessId}`,
          category: null,
          staffName: "STAFF Doneness",
          existing: { ca: "CLIENT-CA Doneness", es: "CLIENT-ES Doneness" },
          missing: ["en"],
        },
        {
          ref: `option_label:${rareId}`,
          kind: "option_label",
          family: `option_list:${donenessId}`,
          category: null,
          staffName: "STAFF Rare",
          existing: { ca: "CLIENT-CA Rare" },
          missing: ["es", "en"],
        },
        {
          ref: `extra_list:${sides}`,
          kind: "extra_list",
          family: `extra_list:${sides}`,
          category: null,
          staffName: "STAFF Sides",
          existing: { ca: "CLIENT-CA Side dishes" },
          missing: ["es", "en"],
        },
        {
          ref: `menu:${drinksRoot}`,
          kind: "menu",
          family: `menu:${drinksRoot}`,
          category: null,
          staffName: "STAFF Drinks",
          existing: { ca: "CLIENT-CA Drinks", es: "CLIENT-ES Drinks" },
          missing: ["en"],
        },
        {
          ref: `section:${dishes}`,
          kind: "section",
          family: `menu:${lunch.rootId}`,
          category: null,
          staffName: "STAFF Dishes",
          existing: { ca: "CLIENT-CA Dishes" },
          missing: ["es", "en"],
        },
        {
          ref: `included_menu:${include.id}`,
          kind: "included_menu",
          family: `included_menu:${include.id}`,
          category: null,
          staffName: "STAFF Drinks",
          existing: { ca: "CLIENT-CA House drinks", es: "CLIENT-ES Drinks" },
          missing: ["en"],
        },
        {
          ref: `unit:${racio!.id}`,
          kind: "unit",
          family: `unit:${racio!.id}`,
          category: null,
          staffName: "Staff unit",
          existing: { ca: "CLIENT-CA CA portion", es: "CLIENT-ES Portion" },
          missing: ["en"],
        },
      ]);
    });
  });

  it("asks for every enabled language, the default included, for a name with no customer-facing text", async () => {
    await inVenue(THREE, async (tx) => {
      const breadId = await product(tx, "Bread", null);
      expect(await collectSuggestionItems(tx, context, new Set())).toEqual([
        {
          ref: `product:${breadId}`,
          kind: "product",
          family: `product:${breadId}`,
          category: null,
          staffName: "STAFF Bread",
          existing: {},
          missing: ["ca", "es", "en"],
        },
      ]);
    });
  });

  it("a one-language venue gets its empty names in that language", async () => {
    await inVenue(ONE, async (tx, lunch) => {
      const blank = await product(tx, "Bread", null);
      const empty = await product(tx, "Oil", {});
      const named = await product(tx, "Wine", { ca: "CLIENT-CA Wine" });
      const glass = await variant(tx, named, "Glass", null);
      const doneness = await optionList(tx, "Doneness", null);
      const rare = await optionLabel(tx, doneness, "Rare", {});
      const sauces = await extraList(tx, "Sauces", null);
      const bar = await createMenu(tx, { name: "STAFF Bar", names: { ca: "CLIENT-CA Bar" } });
      const barRoot = await rootOf(tx, bar.id);
      await tx.update(sections).set({ names: {} }).where(eq(sections.id, barRoot));
      const mains = await section(tx, lunch.menuId, "Dishes", {});
      const expected = (
        kind: SuggestionItem["kind"],
        id: string,
        family: string,
        staffName: string,
      ): SuggestionItem => ({
        ref: `${kind}:${id}`,
        kind,
        family,
        category: null,
        staffName,
        existing: {},
        missing: ["ca"],
      });
      expect(await collectSuggestionItems(tx, context, new Set())).toEqual(
        inListOrder([
          expected("product", blank, `product:${blank}`, "STAFF Bread"),
          expected("product", empty, `product:${empty}`, "STAFF Oil"),
          expected("variant", glass, `product:${named}`, "STAFF Glass"),
          expected("option_list", doneness, `option_list:${doneness}`, "STAFF Doneness"),
          expected("option_label", rare, `option_list:${doneness}`, "STAFF Rare"),
          expected("extra_list", sauces, `extra_list:${sauces}`, "STAFF Sauces"),
          expected("menu", barRoot, `menu:${barRoot}`, "STAFF Bar"),
          expected("section", mains, `menu:${lunch.rootId}`, "STAFF Dishes"),
        ]),
      );
    });
  });

  it("a name blank in every language is asked for in every language", async () => {
    await inVenue(THREE, async (tx) => {
      const breadId = await product(tx, "Bread", { ca: " ", es: "" });
      const [item] = await collectSuggestionItems(tx, context, new Set());
      expect(item).toMatchObject({
        ref: `product:${breadId}`,
        existing: {},
        missing: ["ca", "es", "en"],
      });
    });
  });

  it("collects absent and partly named extras lists with each missing language", async () => {
    await inVenue(THREE, async (tx) => {
      const sauces = await extraList(tx, "Sauces", null);
      const desserts = await extraList(tx, "Desserts", {});
      const sides = await extraList(tx, "Side dishes", { ca: "CLIENT-CA Side dishes" });
      expect(
        (await collectSuggestionItems(tx, context, new Set())).map(({ ref, missing }) => ({
          ref,
          missing,
        })),
      ).toEqual(
        inListOrder([
          { ref: `extra_list:${sauces}`, missing: ["ca", "es", "en"] },
          { ref: `extra_list:${desserts}`, missing: ["ca", "es", "en"] },
          { ref: `extra_list:${sides}`, missing: ["es", "en"] },
        ]),
      );
    });
  });

  it("never asks for a language the item already has, and sends only enabled languages as existing", async () => {
    await inVenue(THREE, async (tx) => {
      const breadId = await product(tx, "Bread", { ca: "CLIENT-CA Bread", fr: "CLIENT-FR Bread" });
      expect(await collectSuggestionItems(tx, context, new Set())).toEqual([
        expect.objectContaining({
          ref: `product:${breadId}`,
          existing: { ca: "CLIENT-CA Bread" },
          missing: ["es", "en"],
        }),
      ]);
    });
  });

  it("leaves out a language with a waiting suggestion and an item with a waiting placeholder, and reads the gaps before either", async () => {
    await inVenue(THREE, async (tx) => {
      const half = await product(tx, "Bread", { ca: "CLIENT-CA Bread" });
      const placeholder = await product(tx, "Oil", { ca: "CLIENT-CA Oil" });
      const fixed = await product(tx, "Wine", { ca: "CLIENT-CA Wine" });
      const covered = await product(tx, "Salt", { ca: "CLIENT-CA Salt" });
      const complete = await product(tx, "Honey", {
        ca: "CLIENT-CA Honey",
        es: "CLIENT-ES Honey",
        en: "CLIENT-EN Honey",
      });
      await tx.insert(contentSuggestions).values([
        { kind: "product", itemId: half, language: "es", text: "CLIENT-ES Bread", expected: "{}" },
        { kind: "product", itemId: placeholder, language: null, placeholder: true },
        {
          kind: "product",
          itemId: fixed,
          language: null,
          fixField: "internal",
          fixWrong: "Wine",
          fixRight: "Red wine",
        },
        {
          kind: "product",
          itemId: covered,
          language: "es",
          text: "CLIENT-ES Salt",
          expected: "{}",
        },
        {
          kind: "product",
          itemId: covered,
          language: "en",
          text: "CLIENT-EN Salt",
          expected: "{}",
        },
        {
          kind: "product",
          itemId: complete,
          language: "es",
          text: "CLIENT-ES New honey",
          expected: "{}",
        },
      ]);

      const items = await collectSuggestionItems(tx, context, new Set());
      expect(items.map(({ ref, missing }) => ({ ref, missing }))).toEqual(
        inListOrder([
          { ref: `product:${half}`, missing: ["en"] },
          { ref: `product:${fixed}`, missing: ["es", "en"] },
        ]),
      );
      const gaps = await readSuggestionGaps(tx, context);
      expect(sortRefs([...gaps.keys()])).toEqual(
        sortRefs([half, placeholder, fixed, covered].map((id) => `product:${id}`)),
      );
      for (const gap of gaps.values()) expect([...gap.missing]).toEqual(["es", "en"]);
    });
  });

  it("sends no blank name as existing when a waiting suggestion covers its language", async () => {
    await inVenue(THREE, async (tx) => {
      const breadId = await product(tx, "Bread", { ca: "CLIENT-CA Bread" });
      await tx
        .update(products)
        .set({ customerName: { ca: "CLIENT-CA Bread", es: "   " } })
        .where(eq(products.id, breadId));
      await tx.insert(contentSuggestions).values({
        kind: "product",
        itemId: breadId,
        language: "es",
        text: "CLIENT-ES Bread",
        expected: "{}",
      });
      expect(await collectSuggestionItems(tx, context, new Set())).toEqual([
        expect.objectContaining({
          ref: `product:${breadId}`,
          existing: { ca: "CLIENT-CA Bread" },
          missing: ["en"],
        }),
      ]);
    });
  });

  it("walks every page of the listing and resolves past one batch of 100", async () => {
    await inVenue(THREE, async (tx, lunch) => {
      await tx.insert(products).values(
        Array.from({ length: 120 }, (_, index) => ({
          menuId: lunch.menuId,
          name: `STAFF Item ${index}`,
          kitchenName: `KITCHEN Item ${index}`,
          customerName: { ca: `CLIENT-CA Item ${index}` },

          unitPrice: 300,
        })),
      );
      const items = await collectSuggestionItems(tx, context, new Set());
      expect(items).toHaveLength(120);
      expect(new Set(items.map((item) => item.ref)).size).toBe(120);
      expect(items.every((item) => item.missing.join() === "es,en")).toBe(true);
    });
  });

  it("leaves out every excluded ref", async () => {
    await inVenue(THREE, async (tx) => {
      const breadId = await product(tx, "Bread", null);
      const oilId = await product(tx, "Oil", null);
      const items = await collectSuggestionItems(tx, context, new Set([`product:${breadId}`]));
      expect(items.map((item) => item.ref)).toEqual([`product:${oilId}`]);
    });
  });

  it.each<[string, ContentLanguages]>([
    ["a one-language venue", ONE],
    ["a three-language venue", THREE],
  ])(
    "leaves out a deleted product and every variant of a deleted product in %s",
    async (_, config) => {
      await inVenue(config, async (tx) => {
        const live = await product(tx, "Bread", null);
        const gone = await product(tx, "Flatbread", null);
        await variant(tx, gone, "Small flatbread", null);
        await deactivateProduct(tx, gone);
        const closed = await product(tx, "Vermouth", { ca: "CLIENT-CA Vermouth" });
        await variant(tx, closed, "Large vermouth", null);
        // The variant row stays active: only its product's flag says the family is gone.
        await tx.update(products).set({ active: false }).where(eq(products.id, closed));
        expect(
          (await collectSuggestionItems(tx, context, new Set())).map((item) => item.ref),
        ).toEqual([`product:${live}`]);
      });
    },
  );

  it("leaves out an item Cloud would refuse, and a name or a category it would refuse, without refusing the rest", async () => {
    await inVenue(THREE, async (tx) => {
      const blankStaff = await product(tx, "Blank", { ca: "CLIENT-CA White" });
      await rename(tx, blankStaff, "\t");
      const longStaff = await product(tx, "Long", { ca: "CLIENT-CA Long" });
      await rename(tx, longStaff, "S".repeat(TEXT_LIMIT + 1));
      const edge = await product(tx, "Edge", { ca: "CLIENT-CA Edge" });
      await rename(tx, edge, "S".repeat(TEXT_LIMIT));
      const longName = await product(tx, "Bread", {
        ca: "C".repeat(TEXT_LIMIT + 1),
        es: "CLIENT-ES Bread",
      });
      const blankCategory = await createCategory(tx, { name: "Blank" });
      await tx.update(categories).set({ name: "   " }).where(eq(categories.id, blankCategory.id));
      const unnamed = await product(tx, "Oil", { ca: "CLIENT-CA Oil" }, blankCategory.id);
      const unnamedVariant = await variant(tx, unnamed, "Small oil", {
        ca: "CLIENT-CA Small oil",
      });
      const longCategory = await createCategory(tx, { name: "Long" });
      await tx
        .update(categories)
        .set({ name: "C".repeat(TEXT_LIMIT + 1) })
        .where(eq(categories.id, longCategory.id));
      const shut = await product(tx, "Wine", { ca: "CLIENT-CA Wine" }, longCategory.id);
      await variant(tx, shut, "Red wine", { ca: "CLIENT-CA Red wine" });

      const items = await collectSuggestionItems(tx, context, new Set());
      expect(items.map((item) => item.ref)).toEqual(
        sortRefs([
          `product:${edge}`,
          `product:${longName}`,
          `product:${unnamed}`,
          `variant:${unnamedVariant}`,
        ]),
      );
      const byRef = new Map(items.map((item) => [item.ref, item]));
      expect(byRef.get(`product:${edge}`)!.staffName).toBe("S".repeat(TEXT_LIMIT));
      expect(byRef.get(`product:${longName}`)).toMatchObject({ missing: ["en"] });
      expect(byRef.get(`product:${longName}`)!.existing).toEqual({ es: "CLIENT-ES Bread" });
      expect(byRef.get(`product:${unnamed}`)!.category).toBeNull();
      expect(byRef.get(`variant:${unnamedVariant}`)!.category).toBeNull();
    });
  });
});
