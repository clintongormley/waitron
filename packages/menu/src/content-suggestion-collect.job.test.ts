import { storedMenuParts } from "../test/menu-parts.js";
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  contentSuggestions,
  CORE_MIGRATIONS,
  menus,
  extraLists,
  kitchenCourses,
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
import { deleteProducts } from "./delete.js";
import { createMenu, createProduct, deactivateMenu } from "./operations.js";
import { writeContentLanguages } from "./content-languages.js";
import type { HouseStyleExample, SuggestionItem } from "./content-suggestion-types.js";
import { addOversizedFamily, missingSent } from "../test/suggestion-fixture.js";
import {
  buildSuggestionJob,
  buildDraftSuggestionJob,
  collectSuggestionItems,
  HOUSE_STYLE_BYTE_LIMIT,
  HOUSE_STYLE_LIMIT,
  JOB_BYTE_LIMIT,
  JOB_ITEM_LIMIT,
  readHouseStyle,
  TEXT_LIMIT,
  type SuggestionJobDraft,
} from "./content-suggestion-collect.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
beforeEach(() => seedVenueSettings(suite.db));
const THREE: ContentLanguages = { defaultLanguage: "ca", languages: ["ca", "es", "en"] };
const context = { fallbackLanguage: "ca", required: [] };
const LUNCH_NAMES = { ca: "CLIENT-CA Lunch", es: "CLIENT-ES Lunch", en: "CLIENT-EN Lunch" };

interface Lunch {
  menuId: string;
  rootId: string;
}
interface Job {
  version: number;
  country: string;
  languages: { default: string; enabled: string[] };
  items: SuggestionItem[];
  houseStyle: HouseStyleExample[];
}

async function rootOf(tx: Transaction, menuId: string): Promise<string> {
  const [row] = await storedMenuParts(tx, menuId).then((rows) =>
    rows.map((row) => ({ root: row.rootSectionId })),
  );
  return row!.root;
}

/** Seeds the taxpayer (country "ES"), saves ca, es and en, and makes Lunch with complete names. */
async function inVenue<T>(body: (tx: Transaction, lunch: Lunch) => Promise<T>): Promise<T> {
  await seedTaxpayer(suite.db);
  return withTransaction(suite.db, async (tx) => {
    await writeContentLanguages(tx, THREE);
    const menu = await createMenu(tx, { name: "STAFF Lunch", names: LUNCH_NAMES });
    return body(tx, { menuId: menu.id, rootId: await rootOf(tx, menu.id) });
  });
}

const all = (name: string) => ({
  ca: `CLIENT-CA ${name}`,
  es: `CLIENT-ES ${name}`,
  en: `CLIENT-EN ${name}`,
});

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

async function manyProducts(
  tx: Transaction,
  lunch: Lunch,
  count: number,
  make: (index: number) => {
    name: string;
    customerName: Record<string, string> | null;
    categoryId?: string;
  },
): Promise<void> {
  for (let start = 0; start < count; start += 100) {
    const rows = Array.from({ length: Math.min(100, count - start) }, (_, offset) => {
      const { name, customerName, categoryId = null } = make(start + offset);
      return {
        menuId: lunch.menuId,
        categoryId,
        name,
        kitchenName: `KITCHEN ${start + offset}`,
        customerName,
        pricingUnit: "each",
        unitPrice: 300,
      };
    });
    await tx.insert(products).values(rows);
  }
}

async function manyVariants(
  tx: Transaction,
  lunch: Lunch,
  parentId: string,
  count: number,
  make: (index: number) => { name: string; customerName: Record<string, string> | null },
): Promise<void> {
  for (let start = 0; start < count; start += 100) {
    const rows = Array.from({ length: Math.min(100, count - start) }, (_, offset) => ({
      menuId: lunch.menuId,
      parentId,
      kitchenName: `KITCHEN variant ${start + offset}`,
      ...make(start + offset),
    }));
    await tx.insert(products).values(rows);
  }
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

const parsed = (draft: SuggestionJobDraft | null): Job => JSON.parse(draft!.body) as Job;

describe("the house style", () => {
  it("spreads the house style across kinds and categories and stops at 300", async () => {
    await inVenue(async (tx, lunch) => {
      const a = await createCategory(tx, { name: "CAT A" });
      const b = await createCategory(tx, { name: "CAT B" });
      await manyProducts(tx, lunch, 400, (index) => ({
        name: `STAFF A-${index}`,
        customerName: { ca: `CLIENT-CA A-${index}` },
        categoryId: a.id,
      }));
      await manyProducts(tx, lunch, 5, (index) => ({
        name: `STAFF B-${index}`,
        customerName: { ca: `CLIENT-CA B-${index}` },
        categoryId: b.id,
      }));
      const list = await optionList(tx, "Doneness", { ca: "CLIENT-CA Doneness" });
      for (let index = 0; index < 5; index += 1)
        await optionLabel(tx, list, `Label ${index}`, { ca: `CLIENT-CA Label ${index}` });

      const examples = await readHouseStyle(tx, THREE.languages);
      expect(examples).toHaveLength(HOUSE_STYLE_LIMIT);
      expect(examples.filter((example) => example.staffName.startsWith("STAFF B-"))).toHaveLength(
        5,
      );
      expect(examples.filter((example) => example.kind === "option_label")).toHaveLength(5);
      expect(examples.filter((example) => example.kind === "option_list")).toHaveLength(1);
      expect(examples.filter((example) => example.kind === "menu")).toHaveLength(1);
    });
  });

  it("takes one example from each group in turn, each group in id order, and the limit cuts the list", async () => {
    await inVenue(async (tx) => {
      const a = await createCategory(tx, { name: "CAT A" });
      const b = await createCategory(tx, { name: "CAT B" });
      const firstA = await product(tx, "A1", { ca: "CLIENT-CA A1" }, a.id);
      const secondA = await product(tx, "A2", { ca: "CLIENT-CA A2" }, a.id);
      await product(tx, "B1", { ca: "CLIENT-CA B1" }, b.id);
      const [earlier, later] =
        firstA < secondA ? ["STAFF A1", "STAFF A2"] : ["STAFF A2", "STAFF A1"];

      expect(
        (await readHouseStyle(tx, THREE.languages)).map((example) => example.staffName),
      ).toEqual(["STAFF Lunch", earlier, "STAFF B1", later]);
      expect(
        (await readHouseStyle(tx, THREE.languages, 2)).map((example) => example.staffName),
      ).toEqual(["STAFF Lunch", earlier]);
    });
  });

  it("fills the limit from one group alone", async () => {
    await inVenue(async (tx) => {
      const ids = [
        await product(tx, "Bread", { fr: "CLIENT-FR Bread" }),
        await product(tx, "Wine", { fr: "CLIENT-FR Wine" }),
        await product(tx, "Salt", { fr: "CLIENT-FR Salt" }),
      ];
      const [first, second] = (await tx.select().from(products))
        .filter((row) => ids.includes(row.id))
        .sort((a, b) => (a.id < b.id ? -1 : 1));
      expect((await readHouseStyle(tx, ["fr"], 2)).map((example) => example.staffName)).toEqual([
        first!.name,
        second!.name,
      ]);
    });
  });

  it("counts only an example it keeps toward a group's share of the limit", async () => {
    await inVenue(async (tx) => {
      const a = await product(tx, "A", { fr: "CLIENT-FR A" });
      const b = await product(tx, "B", { fr: "CLIENT-FR B" });
      const [earlier, kept] = a < b ? [a, "B"] : [b, "A"];
      // Too long by JavaScript's length, which TEXT_LIMIT counts, though SQLite counts 251 characters.
      await tx
        .update(products)
        .set({ customerName: { fr: "😀".repeat(TEXT_LIMIT / 2 + 1) } })
        .where(eq(products.id, earlier));
      const expected = [
        { kind: "product", staffName: `STAFF ${kept}`, names: { fr: `CLIENT-FR ${kept}` } },
      ];
      expect(await readHouseStyle(tx, ["fr"], 1)).toEqual(expected);
      await tx
        .update(products)
        .set({ name: "😀".repeat(TEXT_LIMIT / 2 + 1), customerName: { fr: "CLIENT-FR" } })
        .where(eq(products.id, earlier));
      expect(await readHouseStyle(tx, ["fr"], 1)).toEqual(expected);
    });
  });

  it("leaves out a Home section, as the translations dialog does", async () => {
    await inVenue(async (tx, lunch) => {
      await createMenu(tx, {
        name: "STAFF Terrace",
        names: { ca: "CLIENT-CA Terrace" },
      });
      const [bare] = await tx
        .insert(menus)
        .values({ name: "Other Home" })
        .returning({ id: menus.id });
      await tx
        .update(sections)
        .set({ ownerMenuId: bare!.id, role: "home_layout", internalName: "Other Home" })
        .where(eq(sections.id, lunch.rootId));
      expect(
        (await readHouseStyle(tx, THREE.languages)).map((example) => example.staffName),
      ).toEqual(["STAFF Terrace"]);
    });
  });

  it("takes a live menu's section with a saved name", async () => {
    await inVenue(async (tx, lunch) => {
      await section(tx, lunch.menuId, "Desserts", { ca: "CLIENT-CA Desserts" });
      expect(await readHouseStyle(tx, THREE.languages)).toContainEqual({
        kind: "section",
        staffName: "STAFF Desserts",
        names: { ca: "CLIENT-CA Desserts" },
      });
    });
  });

  it("leaves out a name Cloud would refuse, a language the venue does not use, and anything gone", async () => {
    await inVenue(async (tx) => {
      const blankStaff = await product(tx, "Blank", { ca: "CLIENT-CA White" });
      await rename(tx, blankStaff, "\t");
      const longStaff = await product(tx, "Long", { ca: "CLIENT-CA Long" });
      await rename(tx, longStaff, "S".repeat(TEXT_LIMIT + 1));
      await product(tx, "Bread", {
        ca: "C".repeat(TEXT_LIMIT + 1),
        es: "CLIENT-ES Bread",
        fr: "CLIENT-FR Bread",
      });
      await product(tx, "Oil", { ca: "  " });
      await product(tx, "Salt", null);
      const flatbread = await product(tx, "Flatbread", { ca: "CLIENT-CA Flatbread" });
      await deleteProducts(tx, [flatbread]);
      const vermouth = await product(tx, "Vermouth", { ca: "CLIENT-CA Vermouth" });
      await variant(tx, vermouth, "Large vermouth", { ca: "CLIENT-CA Large vermouth" });
      await tx.update(products).set({ active: false }).where(eq(products.id, vermouth));
      const wineId = await product(tx, "Wine", { ca: "CLIENT-CA Wine" });
      await variant(tx, wineId, "Glass", { ca: "CLIENT-CA Glass" });
      const spice = await optionList(tx, "Spicy", { ca: "CLIENT-CA Spicy" });
      await optionLabel(tx, spice, "Very", { ca: "CLIENT-CA Very" });
      await tx.update(optionLists).set({ active: false }).where(eq(optionLists.id, spice));
      const terrace = await createMenu(tx, {
        name: "STAFF Terrace",
        names: { ca: "CLIENT-CA Terrace" },
      });
      await section(tx, terrace.id, "Desserts", { ca: "CLIENT-CA Desserts" });
      await deactivateMenu(tx, terrace.id);
      await extraList(tx, "Sauces", { ca: "CLIENT-CA Sauces" });
      await tx.insert(units).values({
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { ca: "CLIENT-CA CA portion" },
        abbreviation: { ca: "r." },
        precision: 0,
      });

      const byName = (a: HouseStyleExample, b: HouseStyleExample) =>
        a.staffName < b.staffName ? -1 : 1;
      expect([...(await readHouseStyle(tx, THREE.languages))].sort(byName)).toEqual(
        (
          [
            { kind: "variant", staffName: "STAFF Glass", names: { ca: "CLIENT-CA Glass" } },
            { kind: "menu", staffName: "STAFF Lunch", names: LUNCH_NAMES },
            { kind: "product", staffName: "STAFF Bread", names: { es: "CLIENT-ES Bread" } },
            { kind: "extra_list", staffName: "STAFF Sauces", names: { ca: "CLIENT-CA Sauces" } },
            { kind: "product", staffName: "STAFF Wine", names: { ca: "CLIENT-CA Wine" } },
          ] as HouseStyleExample[]
        ).sort(byName),
      );
    });
  });
});

describe("the job body", () => {
  it("carries the venue's country and languages, and the keys the contract names and no others", async () => {
    await inVenue(async (tx) => {
      const breadId = await product(tx, "Bread", { ca: "CLIENT-CA Bread" });
      const draft = await buildSuggestionJob(tx, context, new Set());
      const job = parsed(draft);
      expect(Object.keys(job)).toEqual(["version", "country", "languages", "items", "houseStyle"]);
      expect(job).toMatchObject({
        version: 1,
        country: "ES",
        languages: { default: "ca", enabled: ["ca", "es", "en"] },
      });
      expect(job.items).toEqual([
        {
          ref: `product:${breadId}`,
          kind: "product",
          family: `product:${breadId}`,
          category: null,
          staffName: "STAFF Bread",
          existing: { ca: "CLIENT-CA Bread" },
          missing: ["es", "en"],
        },
      ]);
      expect(Object.keys(job.items[0]!)).toEqual([
        "ref",
        "kind",
        "family",
        "category",
        "staffName",
        "existing",
        "missing",
      ]);
      expect(job.houseStyle).toEqual([
        { kind: "menu", staffName: "STAFF Lunch", names: LUNCH_NAMES },
        { kind: "product", staffName: "STAFF Bread", names: { ca: "CLIENT-CA Bread" } },
      ]);
      expect(draft).toMatchObject({
        sent: { [`product:${breadId}`]: { missing: ["es", "en"] } },
        included: 1,
        heads: 0,
        remaining: 0,
      });
      expect(Buffer.byteLength(draft!.body)).toBe(draft!.bytes);
    });
  });

  it("returns null when nothing is missing", async () => {
    await inVenue(async (tx) => {
      expect(await buildSuggestionJob(tx, context, new Set())).toBeNull();
    });
  });

  it("pairs a set-menu section with its single root and collects each course as its own family", async () => {
    await inVenue(async (tx) => {
      await tx.insert(kitchenCourses).values({
        id: "first",
        name: "STAFF First course",
        customerNames: { ca: "First in Catalan", es: "First in Spanish" },
      });
      const menu = await createMenu(tx, {
        name: "Lunch special",
        kind: "set_menu",
        setPrice: "12.00",
        names: LUNCH_NAMES,
      });
      const root = await rootOf(tx, menu.id);
      const mains = await section(tx, menu.id, "Mains", { ca: "Mains", es: "Mains in Spanish" });
      const draft = await buildSuggestionJob(tx, context, new Set());
      const items = parsed(draft).items;
      expect(items.map(({ ref, kind, family, missing }) => [ref, kind, family, missing])).toEqual([
        [`set_menu:${root}`, "menu", `set_menu:${root}`, []],
        [`section:${mains}`, "section", `set_menu:${root}`, ["en"]],
        ["course:first", "course", "course:first", ["en"]],
      ]);
      expect(
        parsed(draft).houseStyle.find(({ staffName }) => staffName === "Lunch special"),
      ).toEqual({
        kind: "menu",
        staffName: "Lunch special",
        names: LUNCH_NAMES,
      });
      expect(items[2]).toEqual({
        ref: "course:first",
        family: "course:first",
        kind: "course",
        category: null,
        staffName: "STAFF First course",
        existing: { ca: "First in Catalan", es: "First in Spanish" },
        missing: ["en"],
      });
    });
  });

  it("sends a complete family head as context, once, with nothing missing, before its first member", async () => {
    await inVenue(async (tx, lunch) => {
      const beers = await createCategory(tx, { name: "TAP BEERS" });
      const draftBeer = await product(tx, "Draft", all("Draft"), beers.id);
      const pint = await variant(tx, draftBeer, "Pint", {
        ca: "CLIENT-CA Pint",
        en: "CLIENT-EN Pint",
      });
      const bottle = await variant(tx, draftBeer, "Bottle", {
        ca: "CLIENT-CA Bottle",
        en: "CLIENT-EN Bottle",
      });
      const donenessId = await optionList(tx, "Doneness", all("Doneness"));
      const rareId = await optionLabel(tx, donenessId, "Rare", {
        ca: "CLIENT-CA Rare",
        es: "CLIENT-ES Rare",
      });
      const dishes = await section(tx, lunch.menuId, "Dishes", {
        ca: "CLIENT-CA Dishes",
        en: "CLIENT-EN Mains",
      });

      const draft = await buildSuggestionJob(tx, context, new Set());
      const items = parsed(draft).items;
      const [first, second] = [`variant:${pint}`, `variant:${bottle}`].sort();
      expect(items.map((item) => item.ref)).toEqual([
        `product:${draftBeer}`,
        first,
        second,
        `option_list:${donenessId}`,
        `option_label:${rareId}`,
        `menu:${lunch.rootId}`,
        `section:${dishes}`,
      ]);
      expect(items[0]).toEqual({
        ref: `product:${draftBeer}`,
        kind: "product",
        family: `product:${draftBeer}`,
        category: "TAP BEERS",
        staffName: "STAFF Draft",
        existing: all("Draft"),
        missing: [],
      });
      expect(items[3]).toEqual({
        ref: `option_list:${donenessId}`,
        kind: "option_list",
        family: `option_list:${donenessId}`,
        category: null,
        staffName: "STAFF Doneness",
        existing: all("Doneness"),
        missing: [],
      });
      expect(items[5]).toEqual({
        ref: `menu:${lunch.rootId}`,
        kind: "menu",
        family: `menu:${lunch.rootId}`,
        category: null,
        staffName: "STAFF Lunch",
        existing: LUNCH_NAMES,
        missing: [],
      });
      expect(missingSent(draft!.sent)).toEqual({
        [`variant:${pint}`]: ["es"],
        [`variant:${bottle}`]: ["es"],
        [`option_label:${rareId}`]: ["en"],
        [`section:${dishes}`]: ["es"],
      });
      expect(draft).toMatchObject({ included: 7, heads: 3, remaining: 0 });
      expect(Object.keys(draft!.sent)).toHaveLength(draft!.included - draft!.heads);
    });
  });

  it("sends an excluded head again as context, and a head with its own gaps once, as an item", async () => {
    await inVenue(async (tx) => {
      const draftBeer = await product(tx, "Draft", {
        ca: "CLIENT-CA Draft beer",
        en: "CLIENT-EN Draft beer",
      });
      const pint = await variant(tx, draftBeer, "Pint", {
        ca: "CLIENT-CA Pint",
        en: "CLIENT-EN Pint",
      });

      const later = await buildSuggestionJob(tx, context, new Set([`product:${draftBeer}`]));
      expect(parsed(later).items).toEqual([
        {
          ref: `product:${draftBeer}`,
          kind: "product",
          family: `product:${draftBeer}`,
          category: null,
          staffName: "STAFF Draft",
          existing: { ca: "CLIENT-CA Draft beer", en: "CLIENT-EN Draft beer" },
          missing: [],
        },
        {
          ref: `variant:${pint}`,
          kind: "variant",
          family: `product:${draftBeer}`,
          category: null,
          staffName: "STAFF Pint",
          existing: { ca: "CLIENT-CA Pint", en: "CLIENT-EN Pint" },
          missing: ["es"],
        },
      ]);
      expect(missingSent(later!.sent)).toEqual({ [`variant:${pint}`]: ["es"] });
      expect(later).toMatchObject({ included: 2, heads: 1, remaining: 0 });

      const first = await buildSuggestionJob(tx, context, new Set());
      expect(parsed(first).items.map(({ ref, missing }) => ({ ref, missing }))).toEqual([
        { ref: `product:${draftBeer}`, missing: ["es"] },
        { ref: `variant:${pint}`, missing: ["es"] },
      ]);
      expect(first).toMatchObject({ included: 2, heads: 0 });
    });
  });

  it("sends a head whose own gaps all have waiting suggestions as context, before its first member", async () => {
    await inVenue(async (tx) => {
      const draftBeer = await product(tx, "Draft", {
        ca: "CLIENT-CA Draft beer",
        en: "CLIENT-EN Draft beer",
      });
      const pint = await variant(tx, draftBeer, "Pint", {
        ca: "CLIENT-CA Pint",
        en: "CLIENT-EN Pint",
      });
      await tx.insert(contentSuggestions).values({
        kind: "product",
        itemId: draftBeer,
        language: "es",
        text: "CLIENT-ES Draft",
        expected: "{}",
      });

      const draft = await buildSuggestionJob(tx, context, new Set());
      expect(parsed(draft).items).toEqual([
        {
          ref: `product:${draftBeer}`,
          kind: "product",
          family: `product:${draftBeer}`,
          category: null,
          staffName: "STAFF Draft",
          existing: { ca: "CLIENT-CA Draft beer", en: "CLIENT-EN Draft beer" },
          missing: [],
        },
        {
          ref: `variant:${pint}`,
          kind: "variant",
          family: `product:${draftBeer}`,
          category: null,
          staffName: "STAFF Pint",
          existing: { ca: "CLIENT-CA Pint", en: "CLIENT-EN Pint" },
          missing: ["es"],
        },
      ]);
      expect(missingSent(draft!.sent)).toEqual({ [`variant:${pint}`]: ["es"] });
      expect(draft).toMatchObject({ included: 2, heads: 1, remaining: 0 });
    });
  });

  it("sends a member without its head when Cloud would refuse the head", async () => {
    await inVenue(async (tx) => {
      const draftBeer = await product(tx, "Draft", all("Draft"));
      await rename(tx, draftBeer, "S".repeat(TEXT_LIMIT + 1));
      const pint = await variant(tx, draftBeer, "Pint", {
        ca: "CLIENT-CA Pint",
        en: "CLIENT-EN Pint",
      });
      const draft = await buildSuggestionJob(tx, context, new Set());
      expect(parsed(draft).items.map((item) => [item.ref, item.family])).toEqual([
        [`variant:${pint}`, `product:${draftBeer}`],
      ]);
      expect(draft).toMatchObject({ included: 1, heads: 0 });
    });
  });
});

describe("the job's limits", () => {
  it("stops adding items at 1,000 and leaves the rest for the next job", async () => {
    await inVenue(async (tx, lunch) => {
      await manyProducts(tx, lunch, JOB_ITEM_LIMIT + 1, (index) => ({
        name: `STAFF Item ${index}`,
        customerName: { ca: `CLIENT-CA Item ${index}`, en: `CLIENT-EN Item ${index}` },
      }));
      const first = await buildSuggestionJob(tx, context, new Set());
      expect(first).toMatchObject({ included: JOB_ITEM_LIMIT, heads: 0, remaining: 1 });
      expect(Object.keys(first!.sent)).toHaveLength(JOB_ITEM_LIMIT);
      expect(parsed(first).items).toHaveLength(JOB_ITEM_LIMIT);
      const second = await buildSuggestionJob(tx, context, new Set(Object.keys(first!.sent)));
      expect(second).toMatchObject({ included: 1, heads: 0, remaining: 0 });
    });
  });

  it("counts a context head among the job's 1,000 items, and sends it again beside a member a later job carries", async () => {
    await inVenue(async (tx, lunch) => {
      const glass = await product(tx, "Glass", all("Glass"));
      await manyVariants(tx, lunch, glass, JOB_ITEM_LIMIT - 1, (index) => ({
        name: `STAFF Glass ${index}`,
        customerName: { ca: `CLIENT-CA Glass ${index}`, en: `CLIENT-EN Glass ${index}` },
      }));
      const bread = await product(tx, "Bread", { ca: "CLIENT-CA Bread", en: "CLIENT-EN Bread" });

      const first = await buildSuggestionJob(tx, context, new Set());
      expect(
        parsed(first)
          .items.slice(0, 2)
          .map((item) => [item.ref, item.missing]),
      ).toEqual([
        [`product:${bread}`, ["es"]],
        [`product:${glass}`, []],
      ]);
      expect(first).toMatchObject({ included: JOB_ITEM_LIMIT, heads: 1, remaining: 1 });
      expect(Object.keys(first!.sent)).toHaveLength(JOB_ITEM_LIMIT - 1);

      const second = await buildSuggestionJob(tx, context, new Set(Object.keys(first!.sent)));
      expect(parsed(second).items[0]!.ref).toBe(`product:${glass}`);
      expect(second).toMatchObject({ included: 2, heads: 1, remaining: 0 });
    });
  });

  it("does not split a context head from its member at the item limit", async () => {
    await inVenue(async (tx, lunch) => {
      await manyProducts(tx, lunch, JOB_ITEM_LIMIT - 1, (index) => ({
        name: `STAFF Item ${index}`,
        customerName: { ca: `CLIENT-CA Item ${index}`, en: `CLIENT-EN Item ${index}` },
      }));
      const glass = await product(tx, "Glass", all("Glass"));
      await variant(tx, glass, "Large glass", {
        ca: "CLIENT-CA Large glass",
        en: "CLIENT-EN Large glass",
      });
      const first = await buildSuggestionJob(tx, context, new Set());
      expect(first).toMatchObject({ included: JOB_ITEM_LIMIT - 1, heads: 0, remaining: 1 });
      expect(parsed(first).items.some((item) => item.ref === `product:${glass}`)).toBe(false);
    });
  });

  it("stops adding items at 1 MiB, counting every byte the body holds", async () => {
    await inVenue(async (tx, lunch) => {
      const wide = "é".repeat(TEXT_LIMIT);
      await manyProducts(tx, lunch, 800, (index) => ({
        name: `${"é".repeat(TEXT_LIMIT - 3)}${String(index).padStart(3, "0")}`,
        customerName: { es: wide, en: wide },
      }));
      const draft = (await buildSuggestionJob(tx, context, new Set()))!;
      const job = parsed(draft);
      expect(Buffer.byteLength(draft.body)).toBe(draft.bytes);
      expect(draft.bytes).toBeLessThanOrEqual(JOB_BYTE_LIMIT);
      expect(draft.included).toBeLessThan(800);
      expect(draft).toMatchObject({ heads: 0, remaining: 800 - draft.included });
      expect(Object.keys(draft.sent)).toHaveLength(draft.included);
      const [next] = await collectSuggestionItems(tx, context, new Set(Object.keys(draft.sent)));
      expect(draft.bytes + 1 + Buffer.byteLength(JSON.stringify(next))).toBeGreaterThan(
        JOB_BYTE_LIMIT,
      );
      for (const item of job.items) {
        expect(item.staffName.length).toBeLessThanOrEqual(TEXT_LIMIT);
        for (const text of Object.values(item.existing))
          expect(text.length).toBeLessThanOrEqual(TEXT_LIMIT);
      }
      expect(Buffer.byteLength(JSON.stringify(job.houseStyle))).toBeLessThanOrEqual(
        HOUSE_STYLE_BYTE_LIMIT,
      );
    });
  });

  it("builds a job with no item when the first item and its head pass 1 MiB", async () => {
    await inVenue(async (tx) => {
      const { variantId } = await addOversizedFamily(tx);
      const items = await collectSuggestionItems(tx, context, new Set());
      expect(items[0]!.ref).toBe(`variant:${variantId}`);
      const draft = await buildSuggestionJob(tx, context, new Set());
      expect(draft).toMatchObject({ included: 0, heads: 0, remaining: items.length });
      expect(missingSent(draft!.sent)).toEqual({});
      expect(parsed(draft).items).toEqual([]);
      expect(Buffer.byteLength(draft!.body)).toBe(draft!.bytes);
    });
  });

  it("keeps the house style to a quarter of the job, in the order it was chosen", async () => {
    await inVenue(async (tx, lunch) => {
      const wide = "ü".repeat(TEXT_LIMIT);
      await manyProducts(tx, lunch, HOUSE_STYLE_LIMIT, (index) => ({
        name: `STAFF Item ${index}`,
        customerName: { ca: wide, es: wide, en: wide },
      }));
      await product(tx, "Bread", { ca: "CLIENT-CA Bread" });
      const full = await readHouseStyle(tx, THREE.languages);
      const job = parsed(await buildSuggestionJob(tx, context, new Set()));
      const kept = job.houseStyle.length;
      expect(full).toHaveLength(HOUSE_STYLE_LIMIT);
      expect(kept).toBeGreaterThan(0);
      expect(job.houseStyle).toEqual(full.slice(0, kept));
      expect(Buffer.byteLength(JSON.stringify(job.houseStyle))).toBeLessThanOrEqual(
        HOUSE_STYLE_BYTE_LIMIT,
      );
      expect(Buffer.byteLength(JSON.stringify(full.slice(0, kept + 1)))).toBeGreaterThan(
        HOUSE_STYLE_BYTE_LIMIT,
      );
      expect(job.items).toHaveLength(1);
    });
  });
});

describe("one draft", () => {
  it("uses only the draft's blank names even when a saved suggestion is hidden", async () => {
    await inVenue(async (tx) => {
      const id = await product(tx, "Bread", { ca: "CLIENT-CA Bread" });
      await tx.insert(contentSuggestions).values({
        kind: "product",
        itemId: id,
        language: "es",
        text: "CLIENT-ES Bread",
        expected: "{}",
      });
      const job = await buildDraftSuggestionJob(tx, context, {
        kind: "product",
        id,
        staffName: "STAFF Toast",
        category: "Breakfast",
        names: { ca: "CLIENT-CA Toast", es: "", en: "CLIENT-EN Toast" },
      });
      expect(job.items).toEqual([
        {
          kind: "product",
          ref: "product:" + id,
          family: "product:" + id,
          staffName: "STAFF Toast",
          category: "Breakfast",
          existing: { ca: "CLIENT-CA Toast", en: "CLIENT-EN Toast" },
          missing: ["es"],
        },
      ]);
      expect(job.houseStyle).toContainEqual({
        kind: "menu",
        staffName: "STAFF Lunch",
        names: LUNCH_NAMES,
      });
      expect(await tx.select().from(contentSuggestions)).toMatchObject([
        { text: "CLIENT-ES Bread" },
      ]);
    });
  });

  it("sends an unsaved variant with its parent for context and skips omitted inherited names", async () => {
    await inVenue(async (tx) => {
      const job = await buildDraftSuggestionJob(tx, context, {
        kind: "variant",
        parent: "STAFF Juice",
        staffName: "STAFF Large",
        category: null,
        names: { ca: "CLIENT-CA Large", en: "  " },
      });
      expect(job.items).toMatchObject([
        { kind: "product", ref: "product:parent", staffName: "STAFF Juice", missing: [] },
        {
          kind: "variant",
          ref: "variant:draft",
          family: "product:parent",
          existing: { ca: "CLIENT-CA Large" },
          missing: ["en"],
        },
      ]);
    });
  });

  it("refuses disabled languages and drafts with no blank name", async () => {
    await inVenue(async (tx) => {
      const draft = { kind: "product", staffName: "STAFF Tea", category: null } as const;
      for (const names of [{ fr: "" }, all("Tea")]) {
        await expect(
          buildDraftSuggestionJob(tx, context, { ...draft, names }),
        ).rejects.toMatchObject({ code: "content.translation_invalid" });
      }
    });
  });
});

it("rejects malformed or oversized draft fields before creating a Cloud job", async () => {
  await inVenue(async (tx) => {
    const draft = {
      kind: "product",
      staffName: "STAFF Tea",
      category: null,
      names: { ca: "", en: "A".repeat(TEXT_LIMIT) },
    };
    const long = "A".repeat(TEXT_LIMIT + 1);
    for (const change of [
      { staffName: long },
      { category: long },
      { id: "" },
      { kind: "menu" },
      { kind: "variant" },
      { parent: "STAFF Pot" },
      { names: { ca: "", en: long } },
      { names: { ca: 3 } },
      { names: null },
      { extra: true },
    ]) {
      await expect(
        buildDraftSuggestionJob(tx, context, { ...draft, ...change }),
      ).rejects.toMatchObject({ code: "content.translation_invalid" });
    }
    const job = await buildDraftSuggestionJob(tx, context, draft);
    expect(job.items[0]?.existing.en).toBe(draft.names.en);
  });
});
