import {
  draftSection,
  editStructure,
  saveFolder,
} from "@waitron/menu/test/menu-structure-fixture.js";
import { sampleImage } from "./testing/sample-image.js";
import { createHash } from "node:crypto";
import { columnsFromOverrides } from "@waitron/menu";
import { storedMenuParts } from "@waitron/menu/test/menu-parts.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, type Logger } from "drizzle-orm";
import {
  withTransaction,
  CORE_MIGRATIONS,
  customerMenuStyles,
  customThemes,
  departments,
  menus,
  products,
  workingOrderLines,
  type Transaction,
  mediaBlobs,
  mediaImages,
  readActivityForSubject,
} from "@waitron/db";
import {
  writeContentLanguages,
  readContentLanguages,
  createMenu,
  createProduct,
  createUnit,
  setProductVariants,
  addMember,
  sections,
  optionLists,
  optionLabels,
  extraLists,
  listContentTranslationGaps,
  listTranslationGapReport,
  previewMenu,
  publishMenu,
} from "@waitron/menu";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedPerson,
  seedTaxpayer,
  seedBusinessDay,
  seedVenueSettings,
  seedWorkingOrder,
} from "@waitron/db/testing/seed.js";
import { sql } from "drizzle-orm";
import {
  uploadImage,
  imageExists,
  readImageBytes,
  updateImage,
  deleteImage,
  readImage,
  listImageUsages,
  listImages,
} from "./images.js";
import { datedImagePageQuery } from "./image-page-query.js";
import { MEDIA_MODULE } from "./module.js";
import type { PreparedImage } from "./prepare.js";
import { samplePreparedImage } from "./testing/sample-image.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});
beforeEach(async () => {
  await seedPerson(suite.db, { id: "person-1", displayName: "Test person-1" });
  await seedPerson(suite.db, { id: "manager-ana", displayName: "Test manager-ana" });
  await seedPerson(suite.db, { id: "manager-luis", displayName: "Test manager-luis" });
  await seedPerson(suite.db, {
    id: "person-default-switch",
    displayName: "Test person-default-switch",
  });
});

/** A photo ready to store. A different width is a different photo (`testing/sample-image.ts`). */
const prepare = (width: number): Promise<PreparedImage> => samplePreparedImage({ width });
const photo = await prepare(8);
beforeEach(() => seedVenueSettings(suite.db));

async function missingImageNames(tx: Transaction, language: string) {
  const [report] = await listTranslationGapReport(
    tx,
    { defaultLanguage: language, languages: [language] },
    [MEDIA_MODULE.contentTranslations!],
  );
  return report!.gaps.filter(({ kind }) => kind === "image").map(({ id }) => id);
}

describe("image library", () => {
  it("does not read the same image row again when counting its uses", async () => {
    await withTransaction(suite.db, async (tx) => {
      const image = await uploadImage(
        tx,
        { image: photo, names: { en: "Bread" } },
        { fallbackLanguage: "en" },
      );
      const selects = vi.spyOn(tx, "select");
      expect((await readImage(tx, image.image.id)).usageCount).toBe(0);
      expect(selects).toHaveBeenCalledTimes(8);
      selects.mockRestore();
    });
  });

  it("stores a prepared photo with required default metadata and reuses it for a repeat upload", async () => {
    await withTransaction(suite.db, async (tx) => {
      await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "fr"] });
      const first = await uploadImage(
        tx,
        {
          image: photo,
          names: { en: "Bread" },
        },
        { fallbackLanguage: "es" },
      );
      expect(first.created).toBe(true);
      expect(first.image.filename).toBe(photo.filename);
      expect(first.image.filename).toMatch(/^[a-f0-9]{64}\.webp$/);
      expect(first.image).toMatchObject({ width: 8, height: 6 });
      // Prepared again from the same upload, not the same object: the reuse rests on prepareImage
      // giving identical bytes for identical input.
      const duplicate = await uploadImage(
        tx,
        { image: await prepare(8), names: { en: "Other" } },
        { fallbackLanguage: "es" },
      );
      expect(duplicate).toEqual({ created: false, image: first.image });
      const stored = await readImageBytes(tx, first.image.filename);
      expect(stored?.bytes).toEqual(photo.bytes);
      expect(stored?.contentType).toBe("image/webp");
    });
  });
});

describe("unknown images and other refusals", () => {
  it("refuses an id that names no image when reading it, listing its uses or deleting it", async () => {
    const imageId = crypto.randomUUID();
    for (const call of [
      (tx: Transaction): Promise<unknown> => readImage(tx, imageId),
      (tx: Transaction) => listImageUsages(tx, imageId),
      (tx: Transaction) => deleteImage(tx, imageId, null),
    ]) {
      await expect(withTransaction(suite.db, call)).rejects.toMatchObject({
        code: "image.not_found",
        params: { imageId },
      });
    }
  });

  it("reports an edit to an unknown id as not found, ahead of any fault in the edit itself", async () => {
    const imageId = crypto.randomUUID();
    for (const names of [{ en: "Bread" }, { fr: "Pain" }] as Record<string, string>[]) {
      await expect(
        withTransaction(suite.db, (tx) => updateImage(tx, imageId, { names }, "en")),
      ).rejects.toMatchObject({ code: "image.not_found", params: { imageId } });
    }
  });

  it("passes a database failure during the translation check through unchanged", async () => {
    // Every malformed map is refused before the translation check, so a database failure is what
    // reaches its re-throw. The table is dropped inside the transaction, which rolls it back.
    await expect(
      withTransaction(suite.db, async (tx) => {
        await tx.execute(sql`drop table settings`);
        return uploadImage(tx, { image: photo, names: { en: "Bread" } });
      }),
    ).rejects.toThrow("no such table: settings");
  });
});

describe("metadata and references", () => {
  it("requires a default name", async () => {
    const good = { image: photo, names: { en: "Bread" } };
    const options = { fallbackLanguage: "en" };
    for (const [input, code] of [
      [{ ...good, names: { fr: "Pain" } }, "image.translation_required"],
      [{ ...good, names: { en: "a".repeat(201) } }, "image.invalid_metadata"],
    ] as const) {
      await expect(
        withTransaction(suite.db, (tx) => uploadImage(tx, input as typeof good, options)),
      ).rejects.toMatchObject({ code });
    }
  });

  it("edits metadata without changing bytes, and removes unused images", async () => {
    await withTransaction(suite.db, async (tx) => {
      const first = await uploadImage(
        tx,
        {
          image: photo,
          names: { en: "Bread" },
        },
        { fallbackLanguage: "en" },
      );
      const second = await uploadImage(
        tx,
        {
          image: await prepare(13),
          names: { en: "Cake" },
        },
        { fallbackLanguage: "en" },
      );
      const edited = await updateImage(
        tx,
        first.image.id,
        { names: { en: "Sourdough", fr: "Pain" } },
        "en",
      );
      expect(edited.filename).toBe(first.image.filename);
      expect(edited.names).toEqual({ en: "Sourdough", fr: "Pain" });
      expect(await deleteImage(tx, second.image.id, null)).toEqual({ deleted: true, uses: [] });
      expect(await readImageBytes(tx, second.image.filename)).toBeNull();
    });
  });

  it("shows active and inactive product uses and blocks deletion until every use is cleared", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const { image } = await uploadImage(
        tx,
        { image: photo, names: { en: "Bread" } },
        { fallbackLanguage: "en" },
      );
      // `unit_price` counts whole cents, so 200 is the 2.00 this fixture means.
      const [inserted] = await tx
        .insert(products)
        .values({
          name: "Bread",

          unitPrice: 200,
          image: image.filename,
          active: false,
        })
        .returning({ id: products.id });
      const uses = [
        {
          kind: "product",
          id: inserted!.id,

          name: "Bread",
          active: false,
        },
      ];
      expect(await listImageUsages(tx, image.id)).toEqual(uses);
      expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: false, uses });
      expect(await readActivityForSubject(tx, { kind: "media_image", id: image.id })).toEqual([]);
      expect((await readImage(tx, image.id)).usageCount).toBe(1);
      await tx.execute(sql`update products set image = null`);
      expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: true, uses: [] });
    });
  });

  it("blocks deletion of a photo a product VARIANT uses, and releases it when cleared", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const { image } = await uploadImage(
        tx,
        { image: photo, names: { en: "Large loaf" } },
        { fallbackLanguage: "en" },
      );
      // The PRODUCT carries no photo; only its variant does, which is the case a product-only scan
      // misses — the variant photo would be deletable while the variant still points at it.
      const [product] = await tx
        .insert(products)
        .values({
          name: "Bread",

          unitPrice: 200,
        })
        .returning({ id: products.id });
      // A variant is a `products` row with a `parent_id`.
      const [variant] = await tx
        .insert(products)
        .values({
          parentId: product!.id,
          name: "Large",
          unitPrice: 300,
          image: image.filename,
        })
        .returning({ id: products.id });
      const uses = [
        {
          kind: "variant",
          id: variant!.id,
          productId: product!.id,

          name: "Bread (Large)",
          active: true,
          productActive: true,
        },
      ];
      expect(await listImageUsages(tx, image.id)).toEqual(uses);
      expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: false, uses });
      // The detail read and the list read must agree: the list's count is its own SQL, so a use the
      // scan finds but the count misses would show the library a free photo that refuses to delete.
      expect((await readImage(tx, image.id)).usageCount).toBe(1);
      expect((await listImages(tx, {})).images[0]!.usageCount).toBe(1);
      await tx.execute(sql`update products set image = null where id = ${variant!.id}`);
      expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: true, uses: [] });
    });
  });

  it("counts no use for a variant that shows its parent's photo", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const { image } = await uploadImage(
        tx,
        { image: photo, names: { en: "Loaf" } },
        { fallbackLanguage: "en" },
      );
      const [product] = await tx
        .insert(products)
        .values({
          name: "Bread",

          unitPrice: 200,
          image: image.filename,
        })
        .returning({ id: products.id });
      // No photo of its own: it borrows the parent's, which is the parent's use, not its own.
      await tx.insert(products).values({ parentId: product!.id, name: "Large", unitPrice: 300 });
      const uses = [{ kind: "product", id: product!.id, name: "Bread", active: true }];
      expect(await listImageUsages(tx, image.id)).toEqual(uses);
      expect((await readImage(tx, image.id)).usageCount).toBe(1);
      expect((await listImages(tx, {})).images[0]!.usageCount).toBe(1);
    });
  });

  it("reports a variant inactive when it is removed or its product is Inactive", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const { image } = await uploadImage(
        tx,
        { image: photo, names: { en: "Loaf" } },
        { fallbackLanguage: "en" },
      );
      const top = { pricingUnit: "each", unitPrice: 200 };
      await tx.insert(products).values([
        { ...top, id: "p-on", name: "Bread", image: image.filename },
        { ...top, id: "p-off", name: "Cake", active: false },
      ]);
      // Every variant id sorts BEFORE its product's, so the products-first order is the reader's.
      await tx.insert(products).values([
        { id: "a-kept", parentId: "p-on", name: "Large", image: image.filename },
        {
          id: "a-of-inactive",
          parentId: "p-off",
          name: "Slice",
          image: image.filename,
        },
        {
          id: "a-removed",
          parentId: "p-on",
          name: "Small",
          active: false,
          image: image.filename,
        },
      ]);
      const variant = (
        id: string,
        productId: string,
        name: string,
        active: boolean,
        productActive: boolean,
      ) => ({
        kind: "variant",
        id,
        productId,

        name,
        active,
        productActive,
      });
      expect(await listImageUsages(tx, image.id)).toEqual([
        { kind: "product", id: "p-on", name: "Bread", active: true },
        variant("a-kept", "p-on", "Bread (Large)", true, true),
        variant("a-of-inactive", "p-off", "Cake (Slice)", false, false),
        variant("a-removed", "p-on", "Bread (Small)", false, true),
      ]);
    });
  });

  it("reports a missing name as a translation gap", async () => {
    await withTransaction(suite.db, async (tx) => {
      await uploadImage(
        tx,
        { image: photo, names: { en: "Bread", fr: "Pain" } },
        { fallbackLanguage: "en" },
      );
      const nameless = await uploadImage(
        tx,
        {
          image: await prepare(16),
          names: { en: "Cake" },
        },
        { fallbackLanguage: "en" },
      );
      expect(await missingImageNames(tx, "fr")).toEqual([nameless.image.id]);
    });
  });
});

describe("search and sorting", () => {
  it("pages a date-sorted library list in SQL", async () => {
    await withTransaction(suite.db, async (tx) => {
      const added = [];
      for (const index of [0, 1, 2, 3]) {
        added.push(
          (
            await uploadImage(
              tx,
              {
                image: await prepare(180 + index),
                names: { en: `Photo ${index}` },
              },
              { fallbackLanguage: "en" },
            )
          ).image,
        );
        await tx
          .update(mediaImages)
          .set({ createdAt: new Date(2026, 0, index + 1) })
          .where(eq(mediaImages.id, added[index]!.id));
      }
      const product = { unitPrice: 200, image: added[3]!.filename };
      await tx.insert(products).values([
        { ...product, name: "First dish" },
        { ...product, name: "Second dish" },
      ]);
      const { logger } = (tx as unknown as { session: { logger: Logger } }).session;
      const logQuery = vi.spyOn(logger, "logQuery");
      const result = await listImages(tx, { offset: 1, limit: 1 });
      const statements = [...logQuery.mock.calls];
      logQuery.mockRestore();
      expect(result.total).toBe(4);
      expect(result.unusedTotal).toBe(3);
      expect(result.images.map((image) => image.id)).toEqual([added[2]!.id]);

      const statement = datedImagePageQuery(tx, "desc", 1, 1).toSQL();
      expect(statement.sql).toMatch(/order by .*created_at.*desc.*id.*asc/);
      expect(statement.sql).toMatch(/limit \? offset \?/);
      expect(statement.params).toEqual([1, 1]);
      expect(statements).toContainEqual([statement.sql, [1, 1]]);
      const ascending = datedImagePageQuery(tx, "asc", 2, 3).toSQL();
      expect(ascending.sql).toMatch(/order by .*created_at.*asc.*id.*asc/);
      expect(ascending.params).toEqual([3, 2]);
    });
  });

  it("returns zero totals for an empty library with or without Show", async () => {
    await withTransaction(suite.db, async (tx) => {
      const empty = { images: [], total: 0, unusedTotal: 0 };
      expect(await listImages(tx)).toEqual(empty);
      expect(await listImages(tx, { show: "unused" })).toEqual(empty);
    });
  });

  it("applies search and Show before paging and reports the unused count for the search", async () => {
    await withTransaction(suite.db, async (tx) => {
      const add = async (name: string, width: number, height: number) =>
        (
          await uploadImage(
            tx,
            { image: await samplePreparedImage({ width, height }), names: { en: name } },
            { fallbackLanguage: "en" },
          )
        ).image;
      const used = await add("Bread A", 799, 900);
      await tx.insert(products).values({ name: "Bread", unitPrice: 200, image: used.filename });
      await add("Bread B", 800, 900);
      const unused = await add("Bread C", 798, 900);
      await add("Bread D", 2400, 900);
      await add("Cheese", 797, 900);

      const search = { query: "bread", sort: "name", offset: 1, limit: 1 } as const;
      const unusedPage = await listImages(tx, { ...search, show: "unused" });
      expect(unusedPage).toMatchObject({ total: 3, unusedTotal: 3 });
      expect(unusedPage.images.map(({ id }) => id)).toEqual([unused.id]);
      const lowResolution = await listImages(tx, { ...search, show: "low_resolution" });
      expect(lowResolution).toMatchObject({ total: 2, unusedTotal: 3 });
      expect(lowResolution.images.map(({ id }) => id)).toEqual([unused.id]);
    });
  });

  it("matches a finished word whole, and treats a query as text", async () => {
    await withTransaction(suite.db, async (tx) => {
      await uploadImage(tx, { image: photo, names: { en: "Bread" } }, { fallbackLanguage: "en" });
      expect(await listImages(tx, { query: "bre " })).toEqual({
        images: [],
        total: 0,
        unusedTotal: 0,
      });
      expect((await listImages(tx, { query: "'; drop table products; --" })).total).toBe(0);
    });
  });

  it("sorts by the requested name, its base and then the site default, with stable pages", async () => {
    await withTransaction(suite.db, async (tx) => {
      await writeContentLanguages(tx, {
        defaultLanguage: "es",
        languages: ["es", "en", "en-GB", "fr"],
      });
      const added = [];
      for (let n = 0; n < 3; n++)
        added.push(
          (
            await uploadImage(
              tx,
              {
                image: await prepare(9 + n),
                names: {
                  es: ["Zulu", "Alpha", "Bravo"][n]!,
                  ...(n === 1 ? { en: "Yankee" } : {}),
                  ...(n === 0 ? { fr: "Aardvark" } : {}),
                },
              },
              { fallbackLanguage: "es" },
            )
          ).image,
        );
      // Through the table, so the `ts` column's own mapping writes the ISO string: a raw
      // `tx.execute` with a `Date` as its first bound value wrote nothing and raised nothing, which
      // left the date ordering below to the id tiebreak.
      for (let n = 0; n < 3; n++)
        await tx
          .update(mediaImages)
          .set({ createdAt: new Date(2026, 0, n + 1) })
          .where(eq(mediaImages.id, added[n]!.id));
      const ids = (result: Awaited<ReturnType<typeof listImages>>) =>
        result.images.map((image) => image.id);
      expect(ids(await listImages(tx))).toEqual([added[2]!.id, added[1]!.id, added[0]!.id]);
      expect(ids(await listImages(tx, { sort: "date", direction: "asc" }))).toEqual(
        added.map((image) => image.id),
      );
      expect(ids(await listImages(tx, { sort: "name", language: "de" }))).toEqual([
        added[1]!.id,
        added[2]!.id,
        added[0]!.id,
      ]);
      expect(
        ids(await listImages(tx, { sort: "name", language: "de", direction: "desc" })),
      ).toEqual([added[0]!.id, added[2]!.id, added[1]!.id]);
      expect(ids(await listImages(tx, { sort: "name", language: "fr" }))).toEqual(
        added.map((image) => image.id),
      );
      await tx
        .update(mediaImages)
        .set({ names: { ...added[0]!.names, "en-GB": "Aardvark" } })
        .where(eq(mediaImages.id, added[0]!.id));
      expect(ids(await listImages(tx, { sort: "name", language: "en-GB" }))).toEqual([
        added[0]!.id,
        added[2]!.id,
        added[1]!.id,
      ]);
      const first = await listImages(tx, { limit: 2 });
      const second = await listImages(tx, { offset: 2, limit: 2 });
      expect(first.total).toBe(3);
      expect(second.total).toBe(3);
      expect([...ids(first), ...ids(second)]).toEqual(ids(await listImages(tx)));
      expect(first.images[0]).not.toHaveProperty("bytes");
      expect(await listImages(tx, { offset: 9 })).toEqual({ images: [], total: 3, unusedTotal: 3 });
    });
  });
});

describe("one search rule with every other search", () => {
  const add = async (tx: Transaction, width: number, names: Record<string, string>) =>
    (await uploadImage(tx, { image: await prepare(width), names }, { fallbackLanguage: "en" }))
      .image.id;
  const ids = async (tx: Transaction, options: Parameters<typeof listImages>[1]) =>
    (await listImages(tx, { limit: 100, fallbackLanguage: "en", ...options })).images.map(
      (image) => image.id,
    );

  it("finds every word in any order, ignoring accents, and inside a word while typing", async () => {
    await withTransaction(suite.db, async (tx) => {
      const coffee = await add(tx, 400, { en: "Café con leche" });
      await add(tx, 401, { en: "Fish & chips" });
      expect(await ids(tx, { query: "leche cafe" })).toEqual([coffee]);
      expect(await ids(tx, { query: "ech" })).toEqual([coffee]);
      expect(await listImages(tx, { query: "&" })).toEqual({
        images: [],
        total: 0,
        unusedTotal: 0,
      });
    });
  });

  it("lists the library for a relevance sort with no search", async () => {
    await withTransaction(suite.db, async (tx) => {
      const bread = await add(tx, 410, { en: "Bread" });
      const butter = await add(tx, 411, { en: "Butter" });
      const listed = await listImages(tx, { query: "", sort: "relevance" });
      expect(listed.total).toBe(2);
      expect(listed.images.map((image) => image.id).sort()).toEqual([bread, butter].sort());
    });
  });

  it("finishes a word at a space or punctuation, and finds nothing for a query of no words", async () => {
    await withTransaction(suite.db, async (tx) => {
      const names = [
        "Chicken",
        "Grilled chicken",
        "Chicken wings",
        "Chicken, grilled",
        "Chi tea",
        "Pan-fried fish",
        "Chef's bread",
        "Back\\slash",
        "The plate",
      ];
      for (const [index, name] of names.entries()) await add(tx, 420 + index, { en: name });
      const found = async (query: string) =>
        (await listImages(tx, { query, limit: 100, fallbackLanguage: "en" })).images
          .map((image) => image.names.en)
          .sort();
      expect(await found("chick")).toEqual([
        "Chicken",
        "Chicken wings",
        "Chicken, grilled",
        "Grilled chicken",
      ]);
      for (const query of ["chick ", "chick,", '"chick"', "chi wings"])
        expect(await found(query)).toEqual([]);
      expect(await found("wings chi")).toEqual(["Chicken wings"]);
      expect(await found("pan-fr")).toEqual(["Pan-fried fish"]);
      expect(await found("chef's")).toEqual(["Chef's bread"]);
      expect(await found("Back\\slash")).toEqual(["Back\\slash"]);
      expect(await found("the")).toEqual(["The plate"]);
      for (const query of ["---", "!!!", "\\", '""']) expect(await found(query)).toEqual([]);
    });
  });

  it("needs one translation to hold every word", async () => {
    await withTransaction(suite.db, async (tx) => {
      await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] });
      const toast = await add(tx, 402, { en: "Toast", es: "Tostada" });
      expect(await ids(tx, { query: "tostada" })).toEqual([toast]);
      expect(await ids(tx, { query: "toast tostada" })).toEqual([]);
      // Ranked by its closest translation, not its first.
      const gingerbread = await add(tx, 408, { en: "Gingerbread", es: "Gin" });
      const ginger = await add(tx, 409, { en: "Ginger" });
      expect(await ids(tx, { query: "gin" })).toEqual([gingerbread, ginger]);
    });
  });

  it("lists the closest matches first, and in name or date order when sorted by either", async () => {
    await withTransaction(suite.db, async (tx) => {
      const virgin = await add(tx, 403, { en: "Virgin" });
      const ginger = await add(tx, 404, { en: "Ginger" });
      const apple = await add(tx, 405, { en: "Apple gin" });
      const gin = await add(tx, 406, { en: "Gin" });
      await add(tx, 407, { en: "Tonic" });
      expect(await ids(tx, { query: "gin" })).toEqual([gin, apple, ginger, virgin]);
      expect(await ids(tx, { query: "gin", sort: "name" })).toEqual([apple, gin, ginger, virgin]);
      for (const [day, id] of [gin, virgin, apple, ginger].entries())
        await tx
          .update(mediaImages)
          .set({ createdAt: new Date(2026, 0, day + 1) })
          .where(eq(mediaImages.id, id));
      expect(await ids(tx, { query: "gin", sort: "date", direction: "asc" })).toEqual([
        gin,
        virgin,
        apple,
        ginger,
      ]);
    });
  });
  it("breaks a tie among matches by ascending id", async () => {
    const low = "00000000-0000-4000-8000-000000000001";
    const high = "00000000-0000-4000-8000-000000000002";
    const createdAt = new Date(2026, 0, 1);
    await withTransaction(suite.db, async (tx) => {
      // The higher id is stored first, so storage order alone would list it first.
      for (const [id, width] of [
        [high, 301],
        [low, 302],
      ] as const) {
        const picture = await prepare(width);
        await tx
          .insert(mediaBlobs)
          .values({ hash: picture.filename.slice(0, 64), format: "webp", bytes: picture.bytes });
        await tx.insert(mediaImages).values({
          id,
          filename: picture.filename,
          originalHash: picture.filename.slice(0, 64),
          names: { en: "Gin" },
          createdAt,
          width: picture.width,
          height: picture.height,
        });
      }
      for (const sort of ["relevance", "date"] as const)
        expect(await ids(tx, { query: "gin", sort })).toEqual([low, high]);
    });
  });
});

describe("input boundaries", () => {
  it.each([
    { query: "x".repeat(501) },
    { query: `${"x".repeat(499)}${" ".repeat(2)}` },
    { offset: -1 },
    { offset: 0.5 },
    { limit: 0 },
    { limit: 101 },
    { limit: NaN },
    { sort: "random" },
    { direction: "sideways" },
  ])("rejects invalid search options %j", async (options) => {
    await expect(
      withTransaction(suite.db, (tx) =>
        listImages(tx, options as Parameters<typeof listImages>[1]),
      ),
    ).rejects.toMatchObject({ code: "image.invalid_query" });
  });

  it.each([
    { extension: "jpg", contentType: "image/jpeg" },
    { extension: "png", contentType: "image/png" },
    { extension: "webp", contentType: "image/webp" },
  ])("serves a stored .$extension row as $contentType", async ({ extension, contentType }) => {
    // Uploads store WebP only; .jpg and .png rows still arrive through configuration transfer,
    // which copies a bundle's bytes unchanged.
    const bytes = await sampleImage({
      width: 8,
      height: 6,
      format: extension === "jpg" ? "jpeg" : (extension as "png" | "webp"),
    });
    const filename = `${createHash("sha256").update(bytes).digest("hex")}.${extension}`;
    await withTransaction(suite.db, async (tx) => {
      await tx.insert(mediaBlobs).values({
        hash: filename.slice(0, 64),
        format: extension as "jpg" | "png" | "webp",
        bytes,
      });
      await tx.insert(mediaImages).values({
        filename,
        originalHash: filename.slice(0, 64),
        names: { en: "Dish" },
        width: 8,
        height: 6,
      });
      expect(await readImageBytes(tx, filename)).toEqual({ bytes, contentType });
      expect(
        await readImageBytes(tx, filename.slice(0, 64) + (extension === "webp" ? ".jpg" : ".webp")),
      ).toBeNull();
    });
  });

  it("says whether the library holds a filename, and stops once the image is deleted", async () => {
    await withTransaction(suite.db, async (tx) => {
      const { image } = await uploadImage(
        tx,
        { image: photo, names: { en: "Bread" } },
        { fallbackLanguage: "en" },
      );
      expect(await imageExists(tx, image.filename)).toBe(true);
      expect(await imageExists(tx, `${"0".repeat(64)}.webp`)).toBe(false);
      await deleteImage(tx, image.id, null);
      expect(await imageExists(tx, image.filename)).toBe(false);
    });
  });

  it("rejects malformed translation maps", async () => {
    const input = { image: photo, names: { en: "Dish" } };
    for (const names of [null, [], { zz: "unknown" }, { "en-GB": "A", "en-gb": "B" }, { en: 42 }]) {
      await expect(
        withTransaction(suite.db, (tx) =>
          uploadImage(tx, { ...input, names } as unknown as typeof input, {}),
        ),
      ).rejects.toThrow();
    }
  });
});

it("sorts accented names alphabetically in both directions across pages", async () => {
  // `Éclair` sorts between `Bread` and `Zest`; under a code-point comparison the lowercased
  // `éclair` (U+00E9) would sort after `zest`.
  await withTransaction(suite.db, async (tx) => {
    for (const [index, name] of ["Zest", "Éclair", "Apple", "Bread"].entries()) {
      await uploadImage(
        tx,
        {
          image: await prepare(109 + index),
          names: { en: name },
        },
        { fallbackLanguage: "en" },
      );
    }
    for (const direction of ["asc", "desc"] as const) {
      const query = {
        sort: "name" as const,
        direction,
        limit: 2,
        fallbackLanguage: "en",
      };
      const first = await listImages(tx, query);
      const second = await listImages(tx, { ...query, offset: 2 });
      expect(first.total).toBe(4);
      const expected = ["Apple", "Bread", "Éclair", "Zest"];
      expect([...first.images, ...second.images].map((image) => image.names.en)).toEqual(
        direction === "asc" ? expected : expected.reverse(),
      );
    }
  });
});

it("sorts by the default when the requested language was disabled while retaining its translations", async () => {
  await withTransaction(suite.db, async (tx) => {
    await writeContentLanguages(tx, { defaultLanguage: "fr", languages: ["fr"] });
    const first = await uploadImage(
      tx,
      {
        image: photo,
        names: { fr: "Abricot", en: "Zebra" },
      },
      {},
    );
    const second = await uploadImage(
      tx,
      {
        image: await prepare(17),
        names: { fr: "Poire", en: "Apple" },
      },
      {},
    );
    const result = await listImages(tx, { sort: "name", language: "en" });
    expect(result.images.map((image) => image.id)).toEqual([first.image.id, second.image.id]);
    expect(result.images[0]!.names.en).toBe("Zebra");
  });
});

it("protects an image used by sections, a menu's own list among them, and counts each use", async () => {
  const { createSectionIn, sections } = await import("@waitron/menu");
  await seedTaxpayer(suite.db);
  await withTransaction(suite.db, async (tx) => {
    const { image } = await uploadImage(tx, { image: photo, names: { en: "Drinks" } }, {});
    const [menu] = await tx.insert(menus).values({ name: "Lunch root" }).returning({
      id: menus.id,
    });
    const [root] = await tx
      .insert(sections)
      .values({
        internalName: null,
        role: "menu_root",
        ownerMenuId: menu!.id,
        image: image.filename,
      })
      .returning({ id: sections.id });
    const drinks = await createSectionIn(tx, root!.id, {
      internalName: "Drinks (internal)",
      names: { en: "Drinks (customer)" },
      image: image.filename,
    });
    const uses = [
      {
        kind: "section" as const,
        id: drinks.id,
        internalName: "Drinks (internal)",
        ownerMenuId: menu!.id,
      },
      { kind: "section" as const, id: root!.id, internalName: "Lunch root", ownerMenuId: menu!.id },
    ].sort((a, b) => a.id.localeCompare(b.id));
    expect(await listImageUsages(tx, image.id)).toEqual(uses);
    expect((await readImage(tx, image.id)).usageCount).toBe(2);
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(2);
    expect((await listImages(tx, { show: "unused" })).unusedTotal).toBe(0);
    expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: false, uses });
    await editStructure(tx, menu!.id, (rows) => {
      draftSection(rows, drinks.id).image = null;
    });
    await tx.update(sections).set({ image: null }).where(eq(sections.id, root!.id));
    expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: true, uses: [] });
  });
});

it("protects the photo an include's folder names, even switched off, and counts the use", async () => {
  const { sectionMembers, sections } = await import("@waitron/menu");
  await seedTaxpayer(suite.db);
  await withTransaction(suite.db, async (tx) => {
    const { image } = await uploadImage(tx, { image: photo, names: { en: "Folder photo" } }, {});
    const [lunch] = await tx.insert(menus).values({ name: "Lunch Menu" }).returning({
      id: menus.id,
    });
    const [drinksMenu] = await tx.insert(menus).values({ name: "Drinks" }).returning({
      id: menus.id,
    });
    const [lunchRoot] = await tx
      .insert(sections)
      .values({ internalName: null, role: "menu_root", ownerMenuId: lunch!.id })
      .returning({ id: sections.id });
    const [drinksRoot] = await tx
      .insert(sections)
      .values({
        internalName: null,
        names: { en: "Drinks (customer)" },
        role: "menu_root",
        ownerMenuId: drinksMenu!.id,
      })
      .returning({ id: sections.id });
    const [member] = await tx
      .insert(sectionMembers)
      .values({
        sectionId: lunchRoot!.id,
        position: 0,
        childSectionId: drinksRoot!.id,
        ...columnsFromOverrides({ names: { en: "Wines (folder)" }, image: image.filename }),
      })
      .returning({ id: sectionMembers.id });
    const uses = [
      {
        kind: "menu_include" as const,
        id: member!.id,
        menuId: lunch!.id,
        menuName: "Lunch Menu",
        includedMenuName: "Drinks",
      },
    ];
    expect(await listImageUsages(tx, image.id)).toEqual(uses);
    expect((await readImage(tx, image.id)).usageCount).toBe(1);
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(1);
    expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: false, uses });
    await tx
      .update(sectionMembers)
      .set({ showAsFolder: false })
      .where(eq(sectionMembers.id, member!.id));
    expect(await listImageUsages(tx, image.id)).toEqual(uses);
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(1);
    expect((await listImages(tx, { show: "unused" })).unusedTotal).toBe(0);
    await tx
      .update(sectionMembers)
      .set({ ...columnsFromOverrides({ image: null }) })
      .where(eq(sectionMembers.id, member!.id));
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(0);
    expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: true, uses: [] });
  });
});

it("lists a folder photo held by a member that includes no section, under its missing name, as the count and the delete trigger see it", async () => {
  const { sectionMembers, sections } = await import("@waitron/menu");
  await seedTaxpayer(suite.db);
  await withTransaction(suite.db, async (tx) => {
    const { image } = await uploadImage(tx, { image: photo, names: { en: "Folder photo" } }, {});
    const [lunch] = await tx.insert(menus).values({ name: "Lunch Menu" }).returning({
      id: menus.id,
    });
    const [lunchRoot] = await tx
      .insert(sections)
      .values({ internalName: null, role: "menu_root", ownerMenuId: lunch!.id })
      .returning({ id: sections.id });
    const [member] = await tx
      .insert(sectionMembers)
      .values({
        sectionId: lunchRoot!.id,
        position: 0,
        missingName: "Old drinks",
        ...columnsFromOverrides({ image: image.filename }),
      })
      .returning({ id: sectionMembers.id });
    const uses = [
      {
        kind: "menu_include" as const,
        id: member!.id,
        menuId: lunch!.id,
        menuName: "Lunch Menu",
        includedMenuName: "Old drinks",
      },
    ];
    expect(await listImageUsages(tx, image.id)).toEqual(uses);
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(1);
    expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: false, uses });
  });
});

it("ignores a retired venue logo for usage counts and deletion", async () => {
  await seedTaxpayer(suite.db);
  await withTransaction(suite.db, async (tx) => {
    const { image } = await uploadImage(tx, { image: photo, names: { en: "Logo" } }, {});
    const { image: other } = await uploadImage(
      tx,
      { image: await prepare(21), names: { en: "Other" } },
      {},
    );

    expect(await listImageUsages(tx, image.id)).toEqual([]);
    expect(await listImageUsages(tx, other.id)).toEqual([]);
    expect((await readImage(tx, image.id)).usageCount).toBe(0);
    const counts = (images: { id: string; usageCount: number }[]) =>
      Object.fromEntries(images.map((each) => [each.id, each.usageCount]));
    for (const sort of ["date", "name"] as const)
      expect(counts((await listImages(tx, { sort })).images)).toEqual({
        [image.id]: 0,
        [other.id]: 0,
      });
    expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: true, uses: [] });
    expect(await readImageBytes(tx, image.filename)).toBeNull();

    expect((await readImage(tx, other.id)).usageCount).toBe(0);
  });
});

it("protects an image only a live menu version names, and releases it once another version is live", async () => {
  const {
    addMember,
    createMenu,
    createProduct,
    previewMenu,
    publishMenu,
    readMenuStructure,
    updateProduct,
  } = await import("@waitron/menu");
  await seedTaxpayer(suite.db);
  const publish = async (tx: Transaction, menuId: string) =>
    publishMenu(tx, menuId, (await previewMenu(tx, menuId)).hash, "person-1");
  await withTransaction(suite.db, async (tx) => {
    const { image } = await uploadImage(tx, { image: photo, names: { en: "Lemonade" } }, {});
    const menu = await createMenu(tx, { name: "Lunch Menu" });
    const lemonade = await createProduct(tx, {
      categoryId: null,
      name: "Lemonade",
      pricingUnit: "each",
      unitPrice: "3.00",
      image: image.filename,
    });
    const { rootSectionId } = await readMenuStructure(tx, menu.id);
    await addMember(tx, rootSectionId, { kind: "product", productId: lemonade.id });
    const first = await publish(tx, menu.id);
    // The working state lets go; the live version still shows the photo.
    await updateProduct(tx, lemonade.id, { image: null });
    const uses = [
      {
        kind: "menu_version" as const,
        id: first.versionId,
        menuId: menu.id,
        menuName: "Lunch Menu",
        number: 1,
      },
    ];
    expect(await listImageUsages(tx, image.id)).toEqual(uses);
    expect((await readImage(tx, image.id)).usageCount).toBe(1);
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(1);
    expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: false, uses });
    await publish(tx, menu.id);
    expect(await listImageUsages(tx, image.id)).toEqual([]);
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(0);
    expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: true, uses: [] });
  });
});

it("protects an image only a queued menu edition names, counts it as a use, and frees it once cancelled", async () => {
  const {
    addMember,
    cancelMenuPublication,
    createMenu,
    createProduct,
    previewMenu,
    publishMenu,
    queueMenuPublication,
    readMenuStructure,
    updateProduct,
  } = await import("@waitron/menu");
  await seedTaxpayer(suite.db);
  await withTransaction(suite.db, async (tx) => {
    const { image } = await uploadImage(tx, { image: photo, names: { en: "Lemonade" } }, {});
    const menu = await createMenu(tx, { name: "Lunch Menu" });
    const lemonade = await createProduct(tx, {
      categoryId: null,
      name: "Lemonade",
      pricingUnit: "each",
      unitPrice: "3.00",
    });
    const { rootSectionId } = await readMenuStructure(tx, menu.id);
    await addMember(tx, rootSectionId, { kind: "product", productId: lemonade.id });
    await publishMenu(tx, menu.id, (await previewMenu(tx, menu.id)).hash, "person-1");
    await updateProduct(tx, lemonade.id, { image: image.filename });
    const activatesAt = new Date(Date.now() + 60 * 60 * 1000);
    const queued = await queueMenuPublication(
      tx,
      menu.id,
      (await previewMenu(tx, menu.id)).hash,
      activatesAt,
      "manager-ana",
    );
    // The working state lets go; the queued edition still shows the photo.
    await updateProduct(tx, lemonade.id, { image: null });
    const uses = [
      {
        kind: "scheduled_menu_version" as const,
        id: queued.versionId,
        menuId: menu.id,
        menuName: "Lunch Menu",
        number: 2,
        activatesAt: activatesAt.toISOString(),
      },
    ];
    expect(await listImageUsages(tx, image.id)).toEqual(uses);
    expect((await readImage(tx, image.id)).usageCount).toBe(1);
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(1);
    expect((await listImages(tx, { show: "unused" })).unusedTotal).toBe(0);
    expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: false, uses });
    await cancelMenuPublication(tx, menu.id, queued.versionId, "manager-luis");
    expect(await listImageUsages(tx, image.id)).toEqual([]);
    expect((await readImage(tx, image.id)).usageCount).toBe(0);
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(0);
    expect((await listImages(tx, { show: "unused" })).unusedTotal).toBe(1);
    expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: true, uses: [] });
  });
});

it("keeps receipt and theme logos out of Not used and counts both slots of one theme once", async () => {
  await seedTaxpayer(suite.db);
  await withTransaction(suite.db, async (tx) => {
    const { image: receipt } = await uploadImage(tx, { image: photo, names: { en: "Receipt" } });
    const { image: theme } = await uploadImage(tx, {
      image: await prepare(9),
      names: { en: "Theme" },
    });
    await tx
      .insert(departments)
      .values({ name: "Dining", tradingName: "Dining", receiptLogoImageId: receipt.id });
    await tx.insert(customThemes).values({
      name: "House theme",
      nameKey: "House theme",
      theme: {},
      logoLightImage: theme.filename,
      logoDarkImage: theme.filename,
    });
    const page = await listImages(tx);
    expect(page.images.map(({ usageCount }) => usageCount)).toEqual([1, 1]);
    expect(await listImages(tx, { show: "unused" })).toEqual({
      images: [],
      total: 0,
      unusedTotal: 0,
    });
  });
});

it("counts a customer menu logo and names the style blocking deletion", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { image } = await uploadImage(tx, { image: photo, names: { en: "Logo" } }, {});
    const [style] = await tx
      .insert(customerMenuStyles)
      .values({
        name: "Lunch style",
        nameKey: "lunch style",
        appearance: {},
        logoImage: image.filename,
      })
      .returning({ id: customerMenuStyles.id });
    const uses = [{ kind: "customer_menu_style", id: style!.id, name: "Lunch style" }];
    expect(await listImages(tx, { show: "unused" })).toEqual({
      images: [],
      total: 0,
      unusedTotal: 0,
    });
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(1);
    expect((await readImage(tx, image.id)).usageCount).toBe(1);
    expect(await deleteImage(tx, image.id, "manager-ana")).toEqual({ deleted: false, uses });
  });
});

it("lists a live version and a queued edition of one menu in number order, then only the activated one", async () => {
  const {
    activateDueMenuPublications,
    addMember,
    createMenu,
    createProduct,
    previewMenu,
    publishMenu,
    queueMenuPublication,
    readMenuStructure,
    updateProduct,
  } = await import("@waitron/menu");
  await seedTaxpayer(suite.db);
  await withTransaction(suite.db, async (tx) => {
    const { image } = await uploadImage(tx, { image: photo, names: { en: "Lemonade" } }, {});
    const menu = await createMenu(tx, { name: "Lunch Menu" });
    const lemonade = await createProduct(tx, {
      categoryId: null,
      name: "Lemonade",
      pricingUnit: "each",
      unitPrice: "3.00",
      image: image.filename,
    });
    const { rootSectionId } = await readMenuStructure(tx, menu.id);
    await addMember(tx, rootSectionId, { kind: "product", productId: lemonade.id });
    const first = await publishMenu(tx, menu.id, (await previewMenu(tx, menu.id)).hash, "person-1");
    // A price change makes the queued edition differ from the live version; both show the photo.
    await updateProduct(tx, lemonade.id, { unitPrice: "3.50" });
    const activatesAt = new Date(Date.now() + 60 * 60 * 1000);
    const queued = await queueMenuPublication(
      tx,
      menu.id,
      (await previewMenu(tx, menu.id)).hash,
      activatesAt,
      "manager-ana",
    );
    await updateProduct(tx, lemonade.id, { image: null });
    const live = { id: first.versionId, menuId: menu.id, menuName: "Lunch Menu" };
    const next = { id: queued.versionId, menuId: menu.id, menuName: "Lunch Menu" };
    expect(await listImageUsages(tx, image.id)).toEqual([
      { kind: "menu_version", ...live, number: 1 },
      {
        kind: "scheduled_menu_version",
        ...next,
        number: 2,
        activatesAt: activatesAt.toISOString(),
      },
    ]);
    expect((await readImage(tx, image.id)).usageCount).toBe(2);
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(2);
    const { activated } = await activateDueMenuPublications(
      tx,
      new Date(activatesAt.getTime() + 60 * 1000),
    );
    expect(activated).toHaveLength(1);
    expect(await listImageUsages(tx, image.id)).toEqual([
      { kind: "menu_version", ...next, number: 2 },
    ]);
    expect((await readImage(tx, image.id)).usageCount).toBe(1);
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(1);
  });
});

it("protects the photo of a product a live menu version offers only as an extra", async () => {
  const {
    addMember,
    createMenu,
    createExtraList,
    createProduct,
    previewMenu,
    publishMenu,
    readMenuStructure,
    updateProduct,
    writeProductModifiers,
  } = await import("@waitron/menu");
  await seedTaxpayer(suite.db);
  const publish = async (tx: Transaction, menuId: string) =>
    publishMenu(tx, menuId, (await previewMenu(tx, menuId)).hash, "person-1");
  await withTransaction(suite.db, async (tx) => {
    const { image } = await uploadImage(tx, { image: photo, names: { en: "Lemon" } }, {});
    const menu = await createMenu(tx, { name: "Lunch Menu" });
    const make = (name: string, photoName: string | null) =>
      createProduct(tx, {
        categoryId: null,
        name,
        pricingUnit: "each",
        unitPrice: "3.00",
        ...(photoName === null ? {} : { image: photoName }),
      });
    const lemonade = await make("Lemonade", null);
    const lemon = await make("Extra lemon", image.filename);
    const list = await createExtraList(
      tx,
      { name: "Extras", minPicks: 0, maxPicks: 1, items: [{ productId: lemon.id, price: "0.40" }] },
      "en",
    );
    await writeProductModifiers(tx, lemonade.id, [{ kind: "extras", id: list.id }]);
    const { rootSectionId } = await readMenuStructure(tx, menu.id);
    await addMember(tx, rootSectionId, { kind: "product", productId: lemonade.id });

    const first = await publish(tx, menu.id);
    // The working state lets go; the live version still shows the photo.
    await updateProduct(tx, lemon.id, { image: null });
    const uses = [
      {
        kind: "menu_version" as const,
        id: first.versionId,
        menuId: menu.id,
        menuName: "Lunch Menu",
        number: 1,
      },
    ];
    expect(await listImageUsages(tx, image.id)).toEqual(uses);
    expect((await readImage(tx, image.id)).usageCount).toBe(1);
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(1);
    expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: false, uses });
    await publish(tx, menu.id);
    expect(await listImageUsages(tx, image.id)).toEqual([]);
    expect((await readImage(tx, image.id)).usageCount).toBe(0);
    expect((await listImages(tx, {})).images[0]!.usageCount).toBe(0);
    expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: true, uses: [] });
  });
});

describe("relevance scores and tie-breaks", () => {
  const ids = async (tx: Transaction, options: Parameters<typeof listImages>[1]) =>
    (await listImages(tx, options)).images.map((image) => image.id);

  it("breaks a name or date tie by ascending id in both directions", async () => {
    const low = "00000000-0000-4000-8000-000000000001";
    const high = "00000000-0000-4000-8000-000000000002";
    const createdAt = new Date(2026, 0, 1);
    await withTransaction(suite.db, async (tx) => {
      // The higher id is stored first, so storage order alone would list it first.
      for (const [id, width] of [
        [high, 301],
        [low, 302],
      ] as const) {
        const picture = await prepare(width);
        await tx
          .insert(mediaBlobs)
          .values({ hash: picture.filename.slice(0, 64), format: "webp", bytes: picture.bytes });
        await tx.insert(mediaImages).values({
          id,
          filename: picture.filename,
          originalHash: picture.filename.slice(0, 64),
          names: { en: "Bread" },
          createdAt,
          width: picture.width,
          height: picture.height,
        });
      }
      for (const sort of ["name", "date"] as const) {
        for (const direction of ["asc", "desc"] as const) {
          expect(await ids(tx, { sort, direction })).toEqual([low, high]);
        }
      }
    });
  });

  it("ranks a whole-word match above a match on the start of a longer word", async () => {
    const low = "00000000-0000-4000-8000-000000000001";
    const high = "00000000-0000-4000-8000-000000000002";
    await withTransaction(suite.db, async (tx) => {
      // The id tie-break alone would list the prefix-only match, which has the lower id, first.
      for (const [id, width, name] of [
        [low, 301, "Chicken"],
        [high, 302, "Chick peas"],
      ] as const) {
        const picture = await prepare(width);
        await tx
          .insert(mediaBlobs)
          .values({ hash: picture.filename.slice(0, 64), format: "webp", bytes: picture.bytes });
        await tx.insert(mediaImages).values({
          id,
          filename: picture.filename,
          originalHash: picture.filename.slice(0, 64),
          names: { en: name },
          width: picture.width,
          height: picture.height,
        });
      }
      const options = { fallbackLanguage: "en" } as const;
      expect(await ids(tx, { ...options, query: "chick" })).toEqual([high, low]);
    });
  });

  it("sorts an image with no name in the listing's default language as an empty name", async () => {
    await withTransaction(suite.db, async (tx) => {
      await tx.execute(sql`delete from settings where module = 'venue'`);
      // No stored language settings, so each call's fallback is the default it validates against.
      const english = await uploadImage(
        tx,
        { image: await prepare(200), names: { en: "Bread" } },
        { fallbackLanguage: "en" },
      );
      const french = await uploadImage(
        tx,
        { image: await prepare(201), names: { fr: "Abricot" } },
        { fallbackLanguage: "fr" },
      );
      const options = { sort: "name", fallbackLanguage: "fr" } as const;
      expect(await ids(tx, { ...options, direction: "asc" })).toEqual([
        english.image.id,
        french.image.id,
      ]);
      expect(await ids(tx, { ...options, direction: "desc" })).toEqual([
        french.image.id,
        english.image.id,
      ]);
    });
  });
});

describe("free default choice with incomplete menu and image text", () => {
  it("switches with all nine menu kinds and a real image gap without rewriting their rows", async () => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] });
      const menu = await createMenu(tx, {
        name: "Staff menu",
        names: { en: "Customer menu" },
      });
      const included = await createMenu(tx, {
        name: "Staff included menu",
        names: { en: "Customer included" },
      });
      const root = async (id: string) => (await storedMenuParts(tx, id))[0]!.rootSectionId;
      const menuRoot = await root(menu.id);
      const member = await addMember(tx, menuRoot, {
        kind: "section",
        sectionId: await root(included.id),
      });
      await saveFolder(tx, menu.id, member.id, {
        showAsFolder: true,
        overrides: { names: { en: "Folder" } },
      });
      await tx.insert(sections).values({
        ownerMenuId: menu.id,
        internalName: "Staff section",
        names: { en: "Customer section" },
      });
      const unit = await createUnit(
        tx,
        {
          staffName: "Staff kilogram",
          staffAbbreviation: "skg",
          name: { en: "Kilogram" },
          abbreviation: { en: "kg" },
          precision: 3,
        },
        "en",
      );
      const product = await createProduct(tx, {
        categoryId: null,
        name: "ES potatoes",
        kitchenName: "KITCHEN POTATOES",
        customerName: { en: "Potatoes" },
        unitId: unit.id,
        unitPrice: "2.00",
      });
      await setProductVariants(
        tx,
        product.id,
        [
          {
            name: "Staff variant",
            kitchenName: "KITCHEN VARIANT",
            customerName: { en: "Customer variant" },
            image: null,
            unitPrice: "3.00",
            available: true,
          },
        ],
        "en",
      );
      const [list] = await tx
        .insert(optionLists)
        .values({ name: "Staff list", customerName: { en: "Customer list" } })
        .returning();
      await tx
        .insert(optionLabels)
        .values({ listId: list!.id, name: "Staff label", customerName: { en: "Customer label" } });
      await tx
        .insert(extraLists)
        .values({ name: "Staff extras", customerName: { en: "Customer extras" } });
      const uploaded = await uploadImage(
        tx,
        { image: photo, names: { en: "Image" } },
        { fallbackLanguage: "en" },
      );
      expect(await missingImageNames(tx, "es")).toEqual([uploaded.image.id]);
      const snapshot = async () => {
        const tables = (
          await tx.execute<{ name: string }>(
            sql`select name from sqlite_master where type = 'table' order by name`,
          )
        ).rows;
        const rows: Record<string, unknown> = {};
        for (const { name } of tables) {
          const query =
            name === "settings"
              ? sql`select module, version, case when module = 'venue' then null else revision end as revision, case when module = 'venue' then json_remove(doc, '$.contentLanguages', '$.defaultContentLanguage') else doc end as doc, case when module = 'venue' then null else updated_at end as updated_at, case when module = 'venue' then null else updated_by end as updated_by from settings`
              : name === "activity_log"
                ? sql`select * from activity_log where not (kind = 'settings.saved' and subject_id = 'venue')`
                : sql`select * from ${sql.identifier(name)}`;
          rows[name] = (await tx.execute(query)).rows;
        }
        return rows;
      };
      expect((await listContentTranslationGaps(tx, "es")).map(({ kind }) => kind).sort()).toEqual([
        "extra_list",
        "menu_include",
        "menu_section",
        "menu_section",
        "menu_section",
        "option_label",
        "option_list",
        "product",
        "unit",
        "variant",
      ]);
      const { hash } = await previewMenu(tx, menu.id);
      await publishMenu(tx, menu.id, hash, "person-default-switch");
      await seedVenueSettings(tx, {
        name: "Saved-order venue",
        invoiceLocales: ["en"],
      });
      await seedBusinessDay(tx);
      const order = await seedWorkingOrder(tx, { source: "dashboard", orderNumber: 17 });
      await tx.insert(workingOrderLines).values({
        workingOrderId: order.id,
        lineNo: 1,
        name: "Recorded staff potatoes",
        descriptions: { en: "Recorded potatoes" },
        unitName: { en: "recorded-kg" },
        quantity: 1000,
        unitPriceGross: 200,
        lineTotal: 200,
      });
      const before = await snapshot();
      expect(before["menu_versions"]).toHaveLength(1);
      expect(before["menu_releases"]).toHaveLength(1);
      expect(before["working_order_lines"]).toHaveLength(1);
      await expect(
        writeContentLanguages(tx, { defaultLanguage: "es", languages: ["en", "es"] }),
      ).resolves.toBeUndefined();
      expect(await readContentLanguages(tx, "en")).toEqual({
        defaultLanguage: "es",
        languages: ["es", "en"],
      });
      expect(await snapshot()).toEqual(before);
      expect(await missingImageNames(tx, "es")).toEqual([uploaded.image.id]);
    });
  });

  it("still refuses an image metadata write missing the newly selected default", async () => {
    const id = await withTransaction(suite.db, async (tx) => {
      await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] });
      const result = await uploadImage(
        tx,
        { image: await prepare(81), names: { en: "Original" } },
        { fallbackLanguage: "en" },
      );
      await writeContentLanguages(tx, { defaultLanguage: "es", languages: ["en", "es"] });
      return result.image.id;
    });
    await expect(
      withTransaction(suite.db, (tx) => updateImage(tx, id, { names: { en: "Changed" } }, "en")),
    ).rejects.toMatchObject({ code: "image.translation_required", params: { language: "es" } });
    await withTransaction(suite.db, async (tx) =>
      expect((await readImage(tx, id)).names).toEqual({ en: "Original" }),
    );
  });
});
