import { columnsFromOverrides } from "./include-folder.js";
import { storedMenuParts } from "../test/menu-parts.js";
import { beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  extraLists,
  optionLabels,
  optionLists,
  products,
  sectionMembers,
  sections,
  units,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import type { ContentLanguages } from "@waitron/shared";
import type { ContentTranslationContribution } from "@waitron/module";
import {
  listContentTranslationGaps,
  readContentLanguages,
  writeContentLanguages,
} from "./content-languages.js";
import {
  listTranslationGapCounts,
  listTranslationGapReport,
} from "./content-translation-report.js";
import { createMenu, createProduct, deactivateMenu, deactivateProduct } from "./operations.js";
import { setIncludeFolder } from "./include-folder.js";
import { addMember, createSectionIn } from "./sections.js";
import { setProductVariants } from "./variants.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
beforeEach(() => seedVenueSettings(suite.db));

// A Barcelona venue whose default is Spanish: Catalan is the region's other required language and
// English is an extra one.
const SPANISH_DEFAULT: ContentLanguages = { defaultLanguage: "es", languages: ["es", "ca", "en"] };
const CATALAN_DEFAULT: ContentLanguages = { defaultLanguage: "ca", languages: ["ca", "es", "en"] };

async function venue(tx: Transaction, config: ContentLanguages = SPANISH_DEFAULT) {
  await writeContentLanguages(tx, config);
  // A menu's customer names are its root's; complete here, so only what a case adds is missing.
  return createMenu(tx, {
    name: "Lunch",
    names: { es: "CLIENT-ES Almuerzo", ca: "CLIENT-CA Dinar", en: "CLIENT-EN Lunch" },
  });
}

/** The three names differ, so a report reading the customer-facing or kitchen name where the staff
 * name belongs fails. */
async function bread(
  tx: Transaction,
  customerName: Record<string, string> | null = { es: "CLIENT-ES Tomato bread" },
) {
  return createProduct(tx, {
    categoryId: null,
    name: "STAFF Bread",
    customerName,
    kitchenName: "KITCHEN Bread",
    unitPrice: "3.00",
    pricingUnit: "each",
  });
}

async function report(tx: Transaction, config: ContentLanguages = SPANISH_DEFAULT) {
  const languages = await listTranslationGapReport(tx, config);
  return (language: string) => languages.find((entry) => entry.language === language)!.gaps;
}

/** Lunch includes Drinks. Drinks' staff name, its own customer names and the folder's fixed ones
 * are three different texts, so a report naming the folder by the wrong one fails. */
async function lunchIncludingDrinks(tx: Transaction, lunchId: string) {
  const rootOf = async (menuId: string) =>
    (
      await storedMenuParts(tx, menuId).then((rows) =>
        rows.map((row) => ({ root: row.rootSectionId })),
      )
    )[0]!.root;
  const drinks = await createMenu(tx, {
    name: "STAFF Drinks",
    names: { es: "CLIENT-ES Drinks", ca: "CLIENT-CA Drinks", en: "CLIENT-EN Drinks" },
  });
  const lunchRoot = await rootOf(lunchId);
  const drinksRoot = await rootOf(drinks.id);
  const added = await addMember(tx, lunchRoot, { kind: "section", sectionId: drinksRoot });
  return { lunchRoot, drinksRoot, member: added.id };
}

describe("the missing-translations report", () => {
  it("lists a product with a Spanish customer name under Catalan and English, by its staff name, and not under Spanish", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const product = await bread(tx);
      const gaps = await report(tx);
      const listed = { kind: "product", id: product.id, name: "STAFF Bread", reason: "partial" };
      expect(gaps("ca")).toEqual([listed]);
      expect(gaps("en")).toEqual([listed]);
      expect(gaps("es")).toEqual([]);
    });
  });

  it("drops the product from Catalan alone once a Catalan name is saved", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const product = await bread(tx);
      await tx
        .update(products)
        .set({ customerName: { es: "CLIENT-ES Tomato bread", ca: "CLIENT-CA Bread with tomato" } })
        .where(eq(products.id, product.id));
      const gaps = await report(tx);
      expect(gaps("ca")).toEqual([]);
      expect(gaps("en").map((gap) => gap.id)).toEqual([product.id]);
    });
  });

  it("lists something with no customer-facing name under every enabled language", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const product = await bread(tx, null);
      const listed = { kind: "product", id: product.id, name: "STAFF Bread", reason: "absent" };
      const spanish = await report(tx);
      expect(spanish("ca")).toEqual([listed]);
      expect(spanish("en")).toEqual([listed]);
      expect(spanish("es")).toEqual([listed]);
      const catalan = await report(tx, CATALAN_DEFAULT);
      expect(catalan("es")).toEqual([listed]);
      expect(catalan("en")).toEqual([listed]);
      expect(catalan("ca")).toEqual([listed]);
    });
  });

  it("lists a customer name with no text in the default language under the default", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      // No save path writes this, so it is written directly, as a receipt would then print nothing.
      const product = await bread(tx, { ca: "CLIENT-CA Bread with tomato" });
      const gaps = await report(tx);
      expect(gaps("es")).toEqual([
        { kind: "product", id: product.id, name: "STAFF Bread", reason: "partial" },
      ]);
      expect(gaps("ca")).toEqual([]);
    });
  });

  it("lists each kind with what holds it, including an unnamed extras list, and leaves out a removed variant", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const menu = await venue(tx);
      const parent = await bread(tx, null);
      const variant = (name: string) => ({
        name,
        customerName: { es: `CLIENT-ES ${name}` },
        kitchenName: `KITCHEN ${name}`,
        image: null,
        unitPrice: "2.00",
        available: true,
      });
      const [small, large] = await setProductVariants(
        tx,
        parent.id,
        [
          variant("STAFF Small"),
          variant("STAFF Large"),
          { ...variant("STAFF Medium"), customerName: null },
        ],
        "es",
      );
      const medium = (
        await setProductVariants(
          tx,
          parent.id,
          [small!, { ...variant("STAFF Medium"), customerName: null }],
          "es",
        )
      )[1]!;
      const [list] = await tx
        .insert(optionLists)
        .values({
          name: "STAFF Doneness",
          customerName: { es: "CLIENT-ES Doneness" },
          kitchenName: "K",
        })
        .returning({ id: optionLists.id });
      const [spice] = await tx
        .insert(optionLists)
        .values({ name: "STAFF Spice", kitchenName: "KITCHEN Spice" })
        .returning({ id: optionLists.id });
      const [label] = await tx
        .insert(optionLabels)
        .values({ listId: list!.id, name: "STAFF Rare", customerName: { es: "CLIENT-ES Rare" } })
        .returning({ id: optionLabels.id });
      const [extras] = await tx
        .insert(extraLists)
        .values({ name: "STAFF Sides", customerName: { es: "CLIENT-ES Sides" } })
        .returning({ id: extraLists.id });
      const [sauces] = await tx.insert(extraLists).values({ name: "STAFF Sauces" }).returning();
      const [section] = await tx
        .insert(sections)
        .values({
          internalName: "STAFF Drinks",
          names: { es: "CLIENT-ES Drinks" },
          ownerMenuId: menu.id,
        })
        .returning({ id: sections.id });
      const [details] = await storedMenuParts(tx, menu.id).then((rows) =>
        rows.map((row) => ({ root: row.rootSectionId })),
      );
      await tx
        .update(sections)
        .set({ names: { es: "CLIENT-ES Carta" } })
        .where(eq(sections.id, details!.root));
      const [unit] = await tx
        .insert(units)
        .values({
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: { ca: "CA portion", es: "portion" },
          abbreviation: { es: "rac" },
          precision: 0,
        })
        .returning({ id: units.id });

      const english = (await report(tx))("en");
      const menuParent = { id: menu.id, name: "Lunch" };
      expect(english).toEqual([
        { kind: "product", id: parent.id, name: "STAFF Bread", reason: "absent" },
        {
          kind: "variant",
          id: medium.id,
          name: "STAFF Medium",
          reason: "absent",
          parent: { id: parent.id, name: "STAFF Bread" },
        },
        {
          kind: "variant",
          id: small!.id,
          name: "STAFF Small",
          reason: "partial",
          parent: { id: parent.id, name: "STAFF Bread" },
        },
        { kind: "option_list", id: list!.id, name: "STAFF Doneness", reason: "partial" },
        { kind: "option_list", id: spice!.id, name: "STAFF Spice", reason: "absent" },
        {
          kind: "option_label",
          id: label!.id,
          name: "STAFF Rare",
          reason: "partial",
          parent: { id: list!.id, name: "STAFF Doneness" },
        },
        { kind: "extra_list", id: sauces!.id, name: "STAFF Sauces", reason: "absent" },
        { kind: "extra_list", id: extras!.id, name: "STAFF Sides", reason: "partial" },
        { kind: "menu", id: details!.root, name: "Lunch", reason: "partial", parent: menuParent },
        {
          kind: "section",
          id: section!.id,
          name: "STAFF Drinks",
          reason: "partial",
          parent: menuParent,
        },
        { kind: "unit", id: unit!.id, name: "Staff unit", reason: "partial" },
      ]);
      expect(english.map((gap) => gap.id)).not.toContain(large!.id);
    });
  });

  it("lists a folder's fixed names missing a language as an included menu, under the including menu", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const lunch = await venue(tx);
      const { member, lunchRoot } = await lunchIncludingDrinks(tx, lunch.id);
      expect((await report(tx))("ca")).toEqual([]);

      await setIncludeFolder(tx, lunchRoot, member, {
        showAsFolder: true,
        overrides: { names: { es: "FOLDER-ES Barra", ca: "" } },
      });
      await tx
        .update(sectionMembers)
        .set({ ...columnsFromOverrides({ names: { es: "FOLDER-ES Barra", ca: "" } }) })
        .where(eq(sectionMembers.id, member));
      // A section and a unit missing Catalan too, so the order of the kinds shows.
      const [desserts] = await tx
        .insert(sections)
        .values({
          internalName: "STAFF Desserts",
          names: { es: "CLIENT-ES Desserts" },
          ownerMenuId: lunch.id,
        })
        .returning({ id: sections.id });
      const [unit] = await tx
        .insert(units)
        .values({
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: { es: "portion" },
          abbreviation: { es: "rac" },
          precision: 0,
        })
        .returning({ id: units.id });

      const gaps = await report(tx);
      const lunchParent = { id: lunch.id, name: "Lunch" };
      expect(gaps("ca")).toEqual([
        {
          kind: "section",
          id: desserts!.id,
          name: "STAFF Desserts",
          reason: "partial",
          parent: lunchParent,
        },
        {
          kind: "included_menu",
          id: member,
          name: "STAFF Drinks",
          reason: "partial",
          parent: lunchParent,
        },
        { kind: "unit", id: unit!.id, name: "Staff unit", reason: "partial" },
      ]);
      expect(gaps("es")).toEqual([]);
      expect(gaps("en").map((gap) => gap.kind)).toEqual(["section", "unit"]);
    });
  });

  it("lists an include placed under a sub-section under the including menu, not the included one", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const lunch = await venue(tx);
      const { lunchRoot, drinksRoot } = await lunchIncludingDrinks(tx, lunch.id);
      const bar = await createSectionIn(tx, lunchRoot, {
        internalName: "STAFF Bar",
        names: { es: "CLIENT-ES Barra", ca: "CLIENT-CA Barra", en: "CLIENT-EN Bar" },
      });
      const wineBar = await createSectionIn(tx, bar.id, {
        internalName: "STAFF Wine bar",
        names: { es: "CLIENT-ES Vinoteca", ca: "CLIENT-CA Vinoteca", en: "CLIENT-EN Wine bar" },
      });
      const nested = await addMember(tx, wineBar.id, { kind: "section", sectionId: drinksRoot });
      await setIncludeFolder(tx, wineBar.id, nested.id, {
        showAsFolder: true,
        overrides: { names: { es: "FOLDER-ES Barra", ca: "" } },
      });
      await tx
        .update(sectionMembers)
        .set({ ...columnsFromOverrides({ names: { es: "FOLDER-ES Barra", ca: "" } }) })
        .where(eq(sectionMembers.id, nested.id));

      expect((await report(tx))("ca")).toEqual([
        {
          kind: "included_menu",
          id: nested.id,
          name: "STAFF Drinks",
          reason: "partial",
          parent: { id: lunch.id, name: "Lunch" },
        },
      ]);
    });
  });

  it("names a unit with no text in the default language by its staff name", async () => {
    await withTransaction(suite.db, async (tx) => {
      await writeContentLanguages(tx, SPANISH_DEFAULT);
      const [unit] = await tx
        .insert(units)
        .values({
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: { ca: "CA portion" },
          abbreviation: { ca: "rac" },
          precision: 0,
        })
        .returning({ id: units.id });
      expect((await report(tx))("es")).toEqual([
        { kind: "unit", id: unit!.id, name: "Staff unit", reason: "partial" },
      ]);
    });
  });

  it("lists a unit whose name has no text at all with its staff name", async () => {
    await withTransaction(suite.db, async (tx) => {
      await writeContentLanguages(tx, SPANISH_DEFAULT);
      const [unit] = await tx
        .insert(units)
        .values({
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: {},
          abbreviation: { es: "rac" },
          precision: 0,
        })
        .returning({ id: units.id });
      expect((await report(tx))("es")).toEqual([
        { kind: "unit", id: unit!.id, name: "Staff unit", reason: "partial" },
      ]);
    });
  });

  it("orders two things with the same staff name by id", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      // Two Active products share a staff name only as data written before the unique-name rule,
      // so the first is renamed aside past the product paths while the second is made.
      const first = (await bread(tx)).id;
      await tx.update(products).set({ name: "aside" }).where(eq(products.id, first));
      const second = (await bread(tx)).id;
      await tx.update(products).set({ name: "STAFF Bread" }).where(eq(products.id, first));
      const ids = [first, second];
      expect((await report(tx))("ca").map((gap) => gap.id)).toEqual([...ids].sort());
    });
  });

  it("answers every enabled language in the configuration's order, a complete one with no gaps", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      await venue(tx);
      expect(await listTranslationGapReport(tx, SPANISH_DEFAULT)).toEqual([
        { language: "es", gaps: [] },
        { language: "ca", gaps: [] },
        { language: "en", gaps: [] },
      ]);
    });
  });

  it("keeps the shared gap read aligned with the report for an absent name", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const product = await bread(tx, null);
      expect((await report(tx))("ca").map((gap) => gap.id)).toEqual([product.id]);
      expect(await listContentTranslationGaps(tx, "ca")).toEqual([
        { kind: "product", id: product.id },
      ]);
    });
  });

  describe("leaves out what nobody can order", () => {
    it("a deleted product in both the report and the default-change check", async () => {
      await seedTaxpayer(suite.db);
      await withTransaction(suite.db, async (tx) => {
        const product = await bread(tx);
        expect((await report(tx))("ca")).toHaveLength(1);
        await deactivateProduct(tx, product.id);
        expect((await report(tx))("ca")).toEqual([]);
        expect(await listContentTranslationGaps(tx, "ca")).toEqual([]);
        await writeContentLanguages(tx, CATALAN_DEFAULT);
        expect(await readContentLanguages(tx, "es")).toEqual(CATALAN_DEFAULT);
      });
    });

    it("the variants of a deleted product", async () => {
      await seedTaxpayer(suite.db);
      await withTransaction(suite.db, async (tx) => {
        const product = await bread(tx);
        await setProductVariants(
          tx,
          product.id,
          [
            {
              name: "STAFF Small",
              customerName: { es: "CLIENT-ES ES small" },
              kitchenName: "KITCHEN Small",
              image: null,
              unitPrice: "2.00",
              available: true,
            },
          ],
          "es",
        );
        expect((await report(tx))("ca")).toHaveLength(2);
        await deactivateProduct(tx, product.id);
        expect((await report(tx))("ca")).toEqual([]);
        expect(await listContentTranslationGaps(tx, "ca")).toEqual([]);
        await writeContentLanguages(tx, CATALAN_DEFAULT);
        expect(await readContentLanguages(tx, "es")).toEqual(CATALAN_DEFAULT);
      });
    });

    it("an active variant retained under an archived product", async () => {
      await seedTaxpayer(suite.db);
      await withTransaction(suite.db, async (tx) => {
        const product = await bread(tx, null);
        const [variant] = await setProductVariants(
          tx,
          product.id,
          [
            {
              name: "STAFF Small",
              customerName: { es: "CLIENT-ES ES small" },
              kitchenName: "KITCHEN Small",
              image: null,
              unitPrice: "2.00",
              available: true,
            },
          ],
          "es",
        );
        expect(await listContentTranslationGaps(tx, "ca")).toEqual([
          { kind: "product", id: product.id },
          { kind: "variant", id: variant!.id, productId: product.id },
        ]);
        await tx.update(products).set({ active: false }).where(eq(products.id, product.id));
        expect((await report(tx))("ca")).toEqual([]);
        expect(await listContentTranslationGaps(tx, "ca")).toEqual([]);
        await writeContentLanguages(tx, CATALAN_DEFAULT);
        expect(await readContentLanguages(tx, "es")).toEqual(CATALAN_DEFAULT);
      });
    });

    it("a switched-off options list and its options", async () => {
      await withTransaction(suite.db, async (tx) => {
        await writeContentLanguages(tx, SPANISH_DEFAULT);
        const [list] = await tx
          .insert(optionLists)
          .values({
            name: "STAFF Doneness",
            customerName: { es: "CLIENT-ES Doneness" },
            active: false,
          })
          .returning({ id: optionLists.id });
        await tx
          .insert(optionLabels)
          .values({ listId: list!.id, name: "STAFF Rare", customerName: { es: "CLIENT-ES Rare" } });
        await tx.insert(optionLabels).values({ listId: list!.id, name: "STAFF Well done" });
        expect((await report(tx))("ca")).toEqual([]);
        expect(await listContentTranslationGaps(tx, "ca")).toEqual([]);
        await writeContentLanguages(tx, CATALAN_DEFAULT);
        expect(await readContentLanguages(tx, "es")).toEqual(CATALAN_DEFAULT);
        await tx.update(optionLists).set({ active: true }).where(eq(optionLists.id, list!.id));
        expect((await report(tx))("ca")).toHaveLength(3);
      });
    });

    it("a switched-off extras list", async () => {
      await withTransaction(suite.db, async (tx) => {
        await writeContentLanguages(tx, SPANISH_DEFAULT);
        await tx.insert(extraLists).values({
          name: "STAFF Sides",
          customerName: { es: "CLIENT-ES Sides" },
          active: false,
        });
        expect((await report(tx))("ca")).toEqual([]);
        expect(await listContentTranslationGaps(tx, "ca")).toEqual([]);
        await writeContentLanguages(tx, CATALAN_DEFAULT);
        expect(await readContentLanguages(tx, "es")).toEqual(CATALAN_DEFAULT);
        await tx.update(extraLists).set({ active: true });
        expect((await report(tx))("ca")).toHaveLength(1);
      });
    });

    it("the folder an include of a switched-off menu fixes", async () => {
      await seedTaxpayer(suite.db);
      await withTransaction(suite.db, async (tx) => {
        const lunch = await venue(tx);
        const { member, lunchRoot } = await lunchIncludingDrinks(tx, lunch.id);
        await setIncludeFolder(tx, lunchRoot, member, {
          showAsFolder: true,
          overrides: { names: { es: "FOLDER-ES Barra", ca: "" } },
        });
        await tx
          .update(sectionMembers)
          .set({ ...columnsFromOverrides({ names: { es: "FOLDER-ES Barra", ca: "" } }) })
          .where(eq(sectionMembers.id, member));
        expect((await report(tx))("ca")).toHaveLength(1);
        await deactivateMenu(tx, lunch.id);
        expect((await report(tx))("ca")).toEqual([]);
        expect(await listContentTranslationGaps(tx, "ca")).toEqual([]);
        await writeContentLanguages(tx, CATALAN_DEFAULT);
        expect(await readContentLanguages(tx, "es")).toEqual(CATALAN_DEFAULT);
      });
    });

    it("the sections and customer names of a switched-off menu", async () => {
      await seedTaxpayer(suite.db);
      await withTransaction(suite.db, async (tx) => {
        const menu = await venue(tx);
        await tx.insert(sections).values({
          internalName: "STAFF Drinks",
          names: { es: "CLIENT-ES Drinks" },
          ownerMenuId: menu.id,
        });
        await tx.insert(sections).values({ internalName: "STAFF Desserts", ownerMenuId: menu.id });
        const [details] = await storedMenuParts(tx, menu.id).then((rows) =>
          rows.map((row) => ({ root: row.rootSectionId })),
        );
        await tx.update(sections).set({ names: {} }).where(eq(sections.id, details!.root));
        expect((await report(tx))("ca")).toHaveLength(3);
        await deactivateMenu(tx, menu.id);
        expect((await report(tx))("ca")).toEqual([]);
        expect(await listContentTranslationGaps(tx, "ca")).toEqual([]);
        await writeContentLanguages(tx, CATALAN_DEFAULT);
        expect(await readContentLanguages(tx, "es")).toEqual(CATALAN_DEFAULT);
      });
    });
  });
});

describe("another module's contributed names", () => {
  function images(seen: string[]): ContentTranslationContribution {
    return {
      kind: "image",
      permission: "menu.manage",
      href: "/images",
      candidates(mainLanguage) {
        seen.push(mainLanguage);
        return sql`select 'image-terrace' as id, 'Terrace photo' as name,
            '{"es":"CLIENT-ES Terraza","ca":"CLIENT-CA Terrassa"}' as names
          union all select 'image-bar', 'Bar photo', null`;
      },
      writeNames: async () => {},
    };
  }

  it("lists a contributed image missing a language, named by its main-language name", async () => {
    await seedTaxpayer(suite.db);
    const seen: string[] = [];
    await withTransaction(suite.db, async (tx) => {
      await venue(tx);
      const gaps = await listTranslationGapReport(tx, SPANISH_DEFAULT, [images(seen)]);
      const imageGaps = (language: string) =>
        gaps.find((entry) => entry.language === language)!.gaps.filter((g) => g.kind === "image");
      expect(imageGaps("es")).toEqual([
        { kind: "image", id: "image-bar", name: "Bar photo", reason: "absent" },
      ]);
      expect(imageGaps("en")).toEqual([
        { kind: "image", id: "image-bar", name: "Bar photo", reason: "absent" },
        { kind: "image", id: "image-terrace", name: "Terrace photo", reason: "partial" },
      ]);
    });
    expect(seen).toEqual(["es"]);
  });

  it("leaves a contribution out of a count that does not ask for its kind", async () => {
    await seedTaxpayer(suite.db);
    const seen: string[] = [];
    await withTransaction(suite.db, async (tx) => {
      await venue(tx);
      expect(
        await listTranslationGapCounts(tx, SPANISH_DEFAULT, ["product"], [images(seen)]),
      ).toEqual([
        { language: "es", count: 0 },
        { language: "ca", count: 0 },
        { language: "en", count: 0 },
      ]);
      expect(
        await listTranslationGapCounts(tx, SPANISH_DEFAULT, ["product", "image"], [images(seen)]),
      ).toEqual([
        { language: "es", count: 1 },
        { language: "ca", count: 1 },
        { language: "en", count: 2 },
      ]);
    });
    expect(seen).toEqual(["es"]);
  });
});
