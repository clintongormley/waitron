import { editorFields } from "../test/editor-fields.js";
import type { ProductEditorSaveBody } from "@waitron/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  kitchenCourses,
  products,
  productTakeawayVatRates,
  settings,
  VENUE_SETTINGS,
  withTransaction,
} from "@waitron/db";
import { seedBusinessDay, seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { listProducts, updateProduct } from "./operations.js";
import {
  readProductEditor,
  readTakeawayVatRatesOf,
  saveProductEditor,
  type ProductEditorInput,
  type ProductEditorValue,
} from "./product-editor.js";
import { createUnit } from "./units.js";
import { createCategory } from "./categories.js";
import { createExtraList } from "./extras.js";
import { createOptionList } from "./options.js";
import { listProductVariants, setProductVariants } from "./variants.js";
import { readTakeawayVatSchedules, venueDateAt } from "./takeaway-vat-rates.js";
import { customItemProduct } from "./custom-item-products.js";
import {
  countingReadsOf,
  countingSettingsReads,
  plantStoredCategory,
  plantStoredUnit,
  storedUnitId,
  useMenuDb,
} from "../test/fixtures.js";
import { libraryImageName, seedLibraryImages } from "../test/library-images.js";

const fx = useMenuDb();
beforeEach(() => seedLibraryImages(fx.db, "coffee.webp"));
let input: ProductEditorInput;

beforeEach(async () => {
  await seedTaxpayer(fx.db);
  await seedVenueSettings(fx.db);
  const setup = await withTransaction(fx.db, async (tx) => ({
    unit: await createUnit(
      tx,
      {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { en: "each" },
        precision: 0,
        abbreviation: { en: "u" },
      },
      "en",
    ),
  }));
  input = {
    name: "Coffee",
    customerName: { en: "Coffee", es: "ES coffee" },
    // A non-default value so the canonical save/read round-trip proves ordering is actually persisted.
    ordering: "not_sold_separately",
    description: { en: "Freshly roasted" },
    kitchenName: "BAR COFFEE",
    unitId: setup.unit.id,
    unitPrice: "9.00",
    active: true,
    available: false,
    takeawayVatRate: "21.00",
    image: null,
    variants: [
      {
        name: "Small",
        customerName: null,
        kitchenName: null,
        image: null,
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
        available: true,
        active: true,
      },
    ],
    categoryId: null,
    modifiers: [],
    allergens: null,
    dietaryDeclarations: ["vegan"],
    color: null,
  };
});

it("saves a new product through the editor with no menu", async () => {
  const saved = await withTransaction(fx.db, (tx) => saveProductEditor(tx, null, input, "en"));
  expect(saved).toMatchObject({ name: "Coffee", unitPrice: "9.00" });
  expect(saved.variants.map((variant) => variant.name)).toEqual(["Small", "Large"]);
  expect(await withTransaction(fx.db, (tx) => readProductEditor(tx, saved.id))).toEqual(saved);
});

it("uses at most eight product reads on an unchanged three-variant save", async () => {
  await withTransaction(fx.db, async (tx) => {
    const variants = [...input.variants, { ...input.variants[0]!, name: "Medium" }];
    const saved = await saveProductEditor(tx, null, { ...input, unitId: null, variants }, "en");
    const counted = countingReadsOf(tx, products);
    expect(await saveProductEditor(counted.tx, saved.id, editorFields(saved), "en")).toEqual(saved);
    expect(counted.reads()).toBeLessThanOrEqual(8);
  });
});

it("round-trips cereal and nut kinds through the editor and stored published declaration", async () => {
  const allergens = {
    gluten: { kinds: ["wheat", "barley"] },
    nuts: { kinds: ["almonds"] },
    eggs: {},
  };
  const result = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, null, { ...input, allergens }, "en"),
  );
  expect(result.allergens).toEqual({
    gluten: { kinds: ["barley", "wheat"] },
    nuts: { kinds: ["almonds"] },
    eggs: {},
  });
  const [stored] = await fx.db
    .select({ allergens: products.allergens })
    .from(products)
    .where(eq(products.id, result.id));
  expect(stored).toEqual({
    allergens: { gluten: { kinds: ["barley", "wheat"] }, nuts: { kinds: ["almonds"] }, eggs: {} },
  });
});

describe("one save builds one query on the content-language setting", () => {
  const named = (name: string) => ({
    name,
    customerName: { en: name },
    kitchenName: null,
    image: null,
    unitPrice: "2.00",
    available: true,
    active: true,
  });

  it("by the product editor, for a product with three named variants", async () => {
    const reads = await withTransaction(fx.db, async (tx) => {
      const counting = countingSettingsReads(tx);
      await saveProductEditor(
        counting.tx,
        null,
        { ...input, variants: [named("Small"), named("Medium"), named("Large")] },
        "en",
      );
      return counting.reads();
    });
    expect(reads).toBe(1);
  });

  it("by a variant save of three named variants", async () => {
    const reads = await withTransaction(fx.db, async (tx) => {
      const { id } = await saveProductEditor(tx, null, { ...input, variants: [] }, "en");
      const counting = countingSettingsReads(tx);
      await setProductVariants(
        counting.tx,
        id,
        [named("Small"), named("Medium"), named("Large")],
        "en",
      );
      return counting.reads();
    });
    expect(reads).toBe(1);
  });
});

it("refuses a new product while no venue is saved", async () => {
  await fx.db.delete(settings).where(eq(settings.module, VENUE_SETTINGS.module));
  await expect(
    withTransaction(fx.db, (tx) => saveProductEditor(tx, null, input, "en")),
  ).rejects.toMatchObject({ code: "venue.not_found" });
});

it("reads a product with no unit as unitId null", async () => {
  const saved = await withTransaction(fx.db, (tx) => saveProductEditor(tx, null, input, "en"));
  // `execute` is synchronous on this engine and hands back rows rather than a promise of them
  // (`packages/store/src/node-sqlite-adapter.ts`), so the value is wrapped for a caller whose
  // parameter is typed as a promise.
  await withTransaction(fx.db, (tx) =>
    Promise.resolve(tx.execute(sql`update products set unit_id = null where id = ${saved.id}`)),
  );
  const value = await withTransaction(fx.db, (tx) => readProductEditor(tx, saved.id));
  expect(value.unitId).toBeNull();
});

it("saves and reads the canonical editor shape with independent content and variants", async () => {
  const saved = await withTransaction(fx.db, (tx) => saveProductEditor(tx, null, input, "en"));
  expect(saved).toEqual({
    ...input,
    id: saved.id,
    parentId: null,
    inherited: null,
    variants: input.variants.map((v, i) => ({ ...v, id: saved.variants[i]!.id, active: true })),
    courseId: null,
    takeawayVatRateWas: "21.00",
    takeawayVatChanges: [],
  });
  expect(await withTransaction(fx.db, (tx) => readProductEditor(tx, saved.id))).toEqual(saved);
  const updated = await withTransaction(fx.db, (tx) =>
    saveProductEditor(
      tx,
      saved.id,
      {
        ...editorFields(saved),
        description: null,
        kitchenName: " ",
        available: true,
        allergens: {},
        dietaryDeclarations: [],
      },
      "en",
    ),
  );
  expect(updated).toEqual({
    ...saved,
    description: null,
    kitchenName: null,
    available: true,
    allergens: {},
    dietaryDeclarations: [],
  });
});

describe("a product's and a variant's takeaway VAT rate", () => {
  const saveNew = (body: unknown) =>
    withTransaction(fx.db, (tx) => saveProductEditor(tx, null, body, "en"));
  const read = (id: string) =>
    withTransaction(fx.db, (tx) => readProductEditor(tx, id, new Date()));
  const day = "2026-03-17";
  const save = (id: string, body: object, rateDay?: string) =>
    withTransaction(fx.db, (tx) =>
      saveProductEditor(
        tx,
        id,
        editorFields(body),
        "en",
        rateDay === undefined ? undefined : () => Promise.resolve(rateDay),
        new Date(),
      ),
    );
  const listedVariant = async (parentId: string, variantId: string) =>
    (await withTransaction(fx.db, (tx) => listProducts(tx, new Date())))
      .find((product) => product.id === parentId)!
      .variants.find((variant) => variant.id === variantId)!;

  it("round-trips a product's rate, stored as one row from the beginning of time", async () => {
    await seedBusinessDay(fx.db);
    const saved = await saveNew({ ...input, takeawayVatRate: "4.00" });
    expect(saved.takeawayVatRate).toBe("4.00");
    expect((await read(saved.id)).takeawayVatRate).toBe("4.00");
    const schedules = await withTransaction(fx.db, (tx) =>
      readTakeawayVatSchedules(tx, [saved.id]),
    );
    expect(schedules.get(saved.id)).toEqual([{ from: null, rate: "4.00" }]);
    expect(await save(saved.id, { ...saved, takeawayVatRate: "10.00" }, day)).toMatchObject({
      takeawayVatRate: "10.00",
    });
  });

  it("reads a variant without a rate of its own as null, carrying its parent's", async () => {
    const saved = await saveNew({ ...input, takeawayVatRate: "4.00" });
    const variantId = saved.variants[0]!.id;
    const variant = await read(variantId);
    expect(variant.takeawayVatRate).toBeNull();
    expect(variant.inherited!.takeawayVatRate).toBe("4.00");
    expect((await listedVariant(saved.id, variantId)).effective.takeawayVatRate).toBe("4.00");
  });

  it("reads a variant set to its own rate as its own, and a blank gives it back its parent's", async () => {
    await seedBusinessDay(fx.db);
    const saved = await saveNew({ ...input, takeawayVatRate: "4.00" });
    const variantId = saved.variants[0]!.id;
    const value = await read(variantId);
    expect(await save(variantId, { ...value, takeawayVatRate: "21.00" }, day)).toMatchObject({
      takeawayVatRate: "21.00",
      inherited: { takeawayVatRate: "4.00" },
    });
    expect((await listedVariant(saved.id, variantId)).effective.takeawayVatRate).toBe("21.00");
    const listedParent = (await withTransaction(fx.db, (tx) => listProducts(tx, new Date()))).find(
      (product) => product.id === saved.id,
    )!;
    expect(listedParent.takeawayVatRate).toBe("4.00");
    expect(await save(variantId, { ...value, takeawayVatRateWas: "21.00" }, day)).toEqual(value);
    expect((await listedVariant(saved.id, variantId)).effective.takeawayVatRate).toBe("4.00");
  });

  it("lists the rate in force on the venue's date today", async () => {
    await seedBusinessDay(fx.db);
    const saved = await saveNew({ ...input, takeawayVatRate: "10.00" });
    await fx.db.insert(productTakeawayVatRates).values([
      { productId: saved.id, startsOn: "2000-01-01", rate: 400 },
      { productId: saved.id, startsOn: "2999-01-01", rate: 2100 },
    ]);
    const listed = (await withTransaction(fx.db, (tx) => listProducts(tx, new Date()))).find(
      (product) => product.id === saved.id,
    )!;
    expect(listed.takeawayVatRate).toBe("4.00");
    expect((await read(saved.id)).takeawayVatRate).toBe("4.00");
  });

  const threeVariants = (name: string) =>
    saveNew({
      ...input,
      name,
      takeawayVatRate: "4.00",
      variants: [...input.variants, { ...input.variants[0]!, name: "Medium" }],
    });

  it("lists whether each variant's rate is its own, even where it equals its product's", async () => {
    await seedBusinessDay(fx.db);
    const saved = await threeVariants("Own rates");
    const [following, ownSame, ownDifferent] = saved.variants.map((variant) => variant.id);
    await fx.db.insert(productTakeawayVatRates).values([
      { productId: ownSame!, startsOn: null, rate: 400 },
      { productId: ownDifferent!, startsOn: null, rate: 2100 },
    ]);
    const listed = await Promise.all(
      [following!, ownSame!, ownDifferent!].map((id) => listedVariant(saved.id, id)),
    );
    expect(
      listed.map((variant) => [variant.effective.takeawayVatRate, variant.ownTakeawayVatRate]),
    ).toEqual([
      ["4.00", false],
      ["4.00", true],
      ["21.00", true],
    ]);
  });

  it("reads whose rate is its own in no extra query, however many variants are listed", async () => {
    await seedBusinessDay(fx.db);
    const reads = () =>
      withTransaction(fx.db, async (tx) => {
        const select = vi.spyOn(tx, "select");
        try {
          await listProducts(tx, new Date());
          return select.mock.calls.length;
        } finally {
          select.mockRestore();
        }
      });
    const plain = await saveNew({ ...input, name: "Plain", variants: [] });
    // A dated row makes every listing below read the venue's date, whatever the variants hold.
    await fx.db
      .insert(productTakeawayVatRates)
      .values({ productId: plain.id, startsOn: "2000-01-01", rate: 400 });
    const withoutVariants = await reads();
    await threeVariants("First");
    expect(await reads()).toBe(withoutVariants);
    const second = await threeVariants("Second");
    await fx.db
      .insert(productTakeawayVatRates)
      .values(
        second.variants.map((variant) => ({ productId: variant.id, startsOn: null, rate: 2100 })),
      );
    expect(await reads()).toBe(withoutVariants);
  });

  const ownRows = (productId: string) =>
    fx.db
      .select({ startsOn: productTakeawayVatRates.startsOn, rate: productTakeawayVatRates.rate })
      .from(productTakeawayVatRates)
      .where(eq(productTakeawayVatRates.productId, productId))
      .orderBy(productTakeawayVatRates.startsOn);
  const datedRows = [
    { startsOn: null, rate: 1000 },
    { startsOn: "2000-01-01", rate: 400 },
    { startsOn: "2999-01-01", rate: 2100 },
  ];

  it("keeps a product's and a variant's dated rows when a save leaves today's rate as it was", async () => {
    await seedBusinessDay(fx.db);
    const saved = await saveNew({ ...input, takeawayVatRate: "10.00" });
    const variantId = saved.variants[0]!.id;
    await save(variantId, { ...(await read(variantId)), takeawayVatRate: "10.00" }, day);
    await fx.db
      .delete(productTakeawayVatRates)
      .where(sql`${productTakeawayVatRates.productId} in (${saved.id}, ${variantId})`);
    await fx.db
      .insert(productTakeawayVatRates)
      .values([
        ...datedRows.map((row) => ({ productId: saved.id, ...row })),
        ...datedRows.map((row) => ({ productId: variantId, ...row })),
      ]);
    const product = await read(saved.id);
    expect(product.takeawayVatRate).toBe("4.00");
    await save(saved.id, { ...product, name: "Coffee renamed" });
    expect(await ownRows(saved.id)).toEqual(datedRows);
    const variant = await read(variantId);
    expect(variant.takeawayVatRate).toBe("4.00");
    await save(variantId, { ...variant, name: "Small renamed" });
    expect(await ownRows(variantId)).toEqual(datedRows);
    expect(await ownRows(saved.id)).toEqual(datedRows);
  });

  it("keeps a variant taking its parent's rate without rows when a save sends none", async () => {
    const saved = await saveNew({ ...input, takeawayVatRate: "4.00" });
    const variantId = saved.variants[0]!.id;
    const variant = await read(variantId);
    expect(variant.takeawayVatRate).toBeNull();
    await save(variantId, { ...variant, name: "Small renamed" });
    expect(await ownRows(variantId)).toEqual([]);
    expect(await ownRows(saved.id)).toEqual([{ startsOn: null, rate: 400 }]);
  });

  it("dates a changed rate from today, keeping earlier and later rows", async () => {
    await seedBusinessDay(fx.db);
    const saved = await saveNew({ ...input, takeawayVatRate: "10.00" });
    await fx.db
      .insert(productTakeawayVatRates)
      .values(datedRows.slice(1).map((row) => ({ productId: saved.id, ...row })));
    const product = await read(saved.id);
    expect(product.takeawayVatRate).toBe("4.00");
    await save(saved.id, { ...product, takeawayVatRate: "10.00" }, day);
    expect(await ownRows(saved.id)).toEqual([
      { startsOn: null, rate: 1000 },
      { startsOn: "2000-01-01", rate: 400 },
      { startsOn: day, rate: 1000 },
      { startsOn: "2999-01-01", rate: 2100 },
    ]);
  });

  describe("a save changing the rate, against the rate the editor read", () => {
    const nextDay = "2026-03-18";
    const neverDated = async (): Promise<string> => {
      throw new Error("rateDay was called");
    };
    const productAt10 = async () => {
      await seedBusinessDay(fx.db);
      return saveNew({ ...input, takeawayVatRate: "10.00" });
    };
    const insertRow = (productId: string, startsOn: string, rate: number) =>
      fx.db.insert(productTakeawayVatRates).values({ productId, startsOn, rate });
    const storedName = async (productId: string) =>
      (
        await fx.db.select({ name: products.name }).from(products).where(eq(products.id, productId))
      )[0]!.name;

    it("writes the new rate from the day handed in, keeping a later row", async () => {
      const saved = await productAt10();
      await insertRow(saved.id, "2999-01-01", 2100);
      const opened = await read(saved.id);
      expect(opened.takeawayVatRateWas).toBe("10.00");
      await save(saved.id, { ...opened, takeawayVatRate: "4.00" }, day);
      expect(await ownRows(saved.id)).toEqual([
        { startsOn: null, rate: 1000 },
        { startsOn: day, rate: 400 },
        { startsOn: "2999-01-01", rate: 2100 },
      ]);
    });

    it("leaves the rates alone when the field was not touched, though they moved since the read", async () => {
      const saved = await productAt10();
      const opened = await read(saved.id);
      await insertRow(saved.id, day, 2100);
      await withTransaction(fx.db, (tx) =>
        saveProductEditor(
          tx,
          saved.id,
          { ...editorFields(opened), name: "Coffee renamed" },
          "en",
          neverDated,
          new Date(),
        ),
      );
      expect(await ownRows(saved.id)).toEqual([
        { startsOn: null, rate: 1000 },
        { startsOn: day, rate: 2100 },
      ]);
      expect(await storedName(saved.id)).toBe("Coffee renamed");
    });

    it("refuses a change made against a rate that has moved since the read, saving nothing", async () => {
      const saved = await productAt10();
      const opened = await read(saved.id);
      await insertRow(saved.id, day, 2100);
      await expect(
        save(saved.id, { ...opened, name: "Coffee renamed", takeawayVatRate: "4.00" }, day),
      ).rejects.toMatchObject({
        code: "product.takeaway_vat_changed",
        params: { productId: saved.id, field: "takeawayVatRate", rate: "21.00" },
      });
      expect(await ownRows(saved.id)).toEqual([
        { startsOn: null, rate: 1000 },
        { startsOn: day, rate: 2100 },
      ]);
      expect(await storedName(saved.id)).toBe("Coffee");
    });

    it("refuses a changed rate on an update that does not say what it read", async () => {
      const saved = await productAt10();
      const opened: Partial<ProductEditorValue> = await read(saved.id);
      delete opened.takeawayVatRateWas;
      await expect(
        save(saved.id, { ...opened, takeawayVatRate: "4.00" }, day),
      ).rejects.toMatchObject({ code: "product.takeaway_vat_changed", params: { rate: "10.00" } });
      expect(await ownRows(saved.id)).toEqual([{ startsOn: null, rate: 1000 }]);
    });

    it("compares a read rate no area offers rather than refusing it as malformed", async () => {
      const saved = await productAt10();
      await expect(
        save(
          saved.id,
          { ...(await read(saved.id)), takeawayVatRate: "4.00", takeawayVatRateWas: "5.00" },
          day,
        ),
      ).rejects.toMatchObject({ code: "product.takeaway_vat_changed", params: { rate: "10.00" } });
    });

    it("creates at the submitted rate without reading the day", async () => {
      await seedBusinessDay(fx.db);
      const created = await withTransaction(fx.db, (tx) =>
        saveProductEditor(tx, null, { ...input, takeawayVatRate: "10.00" }, "en", neverDated),
      );
      expect(await ownRows(created.id)).toEqual([{ startsOn: null, rate: 1000 }]);
    });

    it("fails as the day fails when a rate would be written, writing nothing", async () => {
      const saved = await productAt10();
      const refused = new Error("clock.unconfirmed");
      await expect(
        withTransaction(fx.db, async (tx) =>
          saveProductEditor(
            tx,
            saved.id,
            {
              ...editorFields(await readProductEditor(tx, saved.id, new Date())),
              name: "Coffee renamed",
              takeawayVatRate: "4.00",
            },
            "en",
            () => Promise.reject(refused),
            new Date(),
          ),
        ),
      ).rejects.toBe(refused);
      expect(await ownRows(saved.id)).toEqual([{ startsOn: null, rate: 1000 }]);
      expect(await storedName(saved.id)).toBe("Coffee");
    });

    it("refuses a stale draft that sends today's rate while the day cannot be read, and saves it without a row once it can", async () => {
      const saved = await productAt10();
      const opened = await read(saved.id);
      await insertRow(saved.id, day, 2100);
      const stale = { ...editorFields(opened), name: "Coffee renamed", takeawayVatRate: "21.00" };
      const refused = new Error("clock.unconfirmed");
      await expect(
        withTransaction(fx.db, (tx) =>
          saveProductEditor(tx, saved.id, stale, "en", () => Promise.reject(refused), new Date()),
        ),
      ).rejects.toBe(refused);
      expect(await storedName(saved.id)).toBe("Coffee");
      await save(saved.id, stale, day);
      expect(await ownRows(saved.id)).toEqual([
        { startsOn: null, rate: 1000 },
        { startsOn: day, rate: 2100 },
      ]);
      expect(await storedName(saved.id)).toBe("Coffee renamed");
    });

    it("gives a variant starting its own rate its product's earlier rows, and refuses following again the next day", async () => {
      const saved = await productAt10();
      const variantId = saved.variants[0]!.id;
      const opened = await read(variantId);
      expect(opened.takeawayVatRateWas).toBeNull();
      await save(variantId, { ...opened, takeawayVatRate: "21.00" }, day);
      expect(await ownRows(variantId)).toEqual([
        { startsOn: null, rate: 1000 },
        { startsOn: day, rate: 2100 },
      ]);
      await expect(
        save(variantId, { ...opened, takeawayVatRate: null, takeawayVatRateWas: "21.00" }, nextDay),
      ).rejects.toMatchObject({
        code: "product.takeaway_vat_history",
        params: { productId: variantId, reason: "own_rate_before_today", productRate: "10.00" },
      });
      expect(await ownRows(variantId)).toEqual([
        { startsOn: null, rate: 1000 },
        { startsOn: day, rate: 2100 },
      ]);
    });

    it("lets a variant given its own rate follow its product again the same day, dropping its rows", async () => {
      const saved = await productAt10();
      const variantId = saved.variants[0]!.id;
      const changed = await save(
        variantId,
        { ...(await read(variantId)), takeawayVatRate: "4.00" },
        day,
      );
      expect(await ownRows(variantId)).toEqual([
        { startsOn: null, rate: 1000 },
        { startsOn: day, rate: 400 },
      ]);
      await save(variantId, { ...changed, takeawayVatRate: null, takeawayVatRateWas: "4.00" }, day);
      expect(await ownRows(variantId)).toEqual([]);
    });
  });

  it("refuses a save to a hidden custom-item product as no product, writing nothing", async () => {
    for (const rateBp of [1000, null]) {
      const hidden = await withTransaction(fx.db, (tx) => customItemProduct(tx, rateBp));
      const before = await ownRows(hidden);
      await expect(
        save(hidden, { ...input, customerName: null, variants: [], takeawayVatRate: "4.00" }, day),
      ).rejects.toMatchObject({ code: "product.not_found", params: { productId: hidden } });
      expect(await ownRows(hidden)).toEqual(before);
    }
  });

  it("refuses to open a hidden custom-item product in the editor, as no product", async () => {
    for (const rateBp of [1000, null]) {
      const hidden = await withTransaction(fx.db, (tx) => customItemProduct(tx, rateBp));
      await expect(read(hidden)).rejects.toMatchObject({
        code: "product.not_found",
        params: { productId: hidden },
      });
    }
  });

  it("refuses a product with no rate, or a blank one", async () => {
    for (const body of [
      { ...input, takeawayVatRate: undefined },
      { ...input, takeawayVatRate: null },
    ])
      await expect(saveNew(body)).rejects.toMatchObject({
        code: "product.invalid",
        params: { field: "takeawayVatRate" },
      });
  });

  it("refuses a rate the area does not offer", async () => {
    await expect(saveNew({ ...input, takeawayVatRate: "5.00" })).rejects.toMatchObject({
      code: "product.invalid",
      params: { field: "takeawayVatRate" },
    });
  });

  it("refuses a rate the area does not offer on an existing product", async () => {
    const saved = await saveNew(input);
    await expect(save(saved.id, { ...saved, takeawayVatRate: "5.00" })).rejects.toMatchObject({
      code: "product.invalid",
      params: { field: "takeawayVatRate" },
    });
  });

  it("refuses a rate the area does not offer on a variant", async () => {
    const saved = await saveNew(input);
    const variantId = saved.variants[0]!.id;
    await expect(
      save(variantId, { ...(await read(variantId)), takeawayVatRate: "5.00" }),
    ).rejects.toMatchObject({ code: "product.invalid", params: { field: "takeawayVatRate" } });
  });

  it("reads a variant's and its product's rate rows once when a save changes the variant's rate", async () => {
    await seedBusinessDay(fx.db);
    const saved = await saveNew({ ...input, takeawayVatRate: "10.00" });
    const variantId = saved.variants[0]!.id;
    for (const takeawayVatRate of ["21.00", null]) {
      const reads = await withTransaction(fx.db, async (tx) => {
        const opened = await readProductEditor(tx, variantId, new Date());
        const counting = countingReadsOf(tx, productTakeawayVatRates);
        await saveProductEditor(
          counting.tx,
          variantId,
          { ...editorFields(opened), takeawayVatRate },
          "en",
          () => Promise.resolve(day),
          new Date(),
        );
        return counting.reads();
      });
      // One for the save, one for the value it answers.
      expect(reads).toBe(2);
    }
  });

  it("fails loudly when a caller hands no day to a save that writes a rate, or no instant to a read of a dated rate", async () => {
    await seedBusinessDay(fx.db);
    const saved = await saveNew({ ...input, takeawayVatRate: "10.00" });
    await expect(
      withTransaction(fx.db, (tx) =>
        saveProductEditor(tx, saved.id, { ...editorFields(saved), takeawayVatRate: "4.00" }, "en"),
      ),
    ).rejects.toThrow("saveProductEditor was given no rateDay");
    await fx.db
      .insert(productTakeawayVatRates)
      .values({ productId: saved.id, startsOn: "2000-01-01", rate: 400 });
    await expect(withTransaction(fx.db, (tx) => readProductEditor(tx, saved.id))).rejects.toThrow(
      "readProductEditor was given no instant",
    );
  });

  it("lists the scheduled changes, its own rows after today, and none for a variant following it", async () => {
    await seedBusinessDay(fx.db);
    const saved = await saveNew({ ...input, takeawayVatRate: "10.00" });
    const at = new Date();
    const today = await withTransaction(fx.db, (tx) => venueDateAt(tx, at));
    await fx.db.insert(productTakeawayVatRates).values([
      { productId: saved.id, startsOn: today, rate: 400 },
      { productId: saved.id, startsOn: "2999-01-01", rate: 2100 },
    ]);
    const opened = await withTransaction(fx.db, (tx) => readProductEditor(tx, saved.id, at));
    expect(opened.takeawayVatRate).toBe("4.00");
    expect(opened.takeawayVatChanges).toEqual([{ from: "2999-01-01", rate: "21.00" }]);
    const variant = await withTransaction(fx.db, (tx) =>
      readProductEditor(tx, saved.variants[0]!.id, at),
    );
    expect(variant.takeawayVatRate).toBeNull();
    expect(variant.takeawayVatChanges).toEqual([]);
  });

  it("reads the three takeaway fields alone as readProductEditor answers them, for a scheduled change and a variant following it", async () => {
    await seedBusinessDay(fx.db);
    const saved = await saveNew({ ...input, takeawayVatRate: "10.00" });
    const at = new Date();
    const today = await withTransaction(fx.db, (tx) => venueDateAt(tx, at));
    await fx.db.insert(productTakeawayVatRates).values([
      { productId: saved.id, startsOn: today, rate: 400 },
      { productId: saved.id, startsOn: "2999-01-01", rate: 2100 },
    ]);
    const cases = [
      [
        saved.id,
        {
          takeawayVatRate: "4.00",
          takeawayVatRateWas: "4.00",
          takeawayVatChanges: [{ from: "2999-01-01", rate: "21.00" }],
        },
      ],
      [
        saved.variants[0]!.id,
        { takeawayVatRate: null, takeawayVatRateWas: null, takeawayVatChanges: [] },
      ],
    ] as const;
    for (const [id, expected] of cases) {
      const fields = await withTransaction(fx.db, (tx) => readTakeawayVatRatesOf(tx, id, today));
      expect(fields, id).toEqual(expected);
      const { takeawayVatRate, takeawayVatRateWas, takeawayVatChanges } = await withTransaction(
        fx.db,
        (tx) => readProductEditor(tx, id, at),
      );
      expect(fields, id).toEqual({ takeawayVatRate, takeawayVatRateWas, takeawayVatChanges });
    }
    const unknown = crypto.randomUUID();
    await expect(
      withTransaction(fx.db, (tx) => readTakeawayVatRatesOf(tx, unknown, today)),
    ).rejects.toMatchObject({ code: "product.not_found", params: { productId: unknown } });
  });

  describe("a product stored at a rate the area no longer offers", () => {
    const productAt5 = async () => {
      await seedBusinessDay(fx.db);
      const saved = await saveNew({ ...input, takeawayVatRate: "10.00" });
      await fx.db
        .update(productTakeawayVatRates)
        .set({ rate: 500 })
        .where(eq(productTakeawayVatRates.productId, saved.id));
      return read(saved.id);
    };
    const storedName = async (productId: string) =>
      (
        await fx.db.select({ name: products.name }).from(products).where(eq(products.id, productId))
      )[0]!.name;

    it.each([
      ["equal to the rate sent", "5.00"],
      ["missing", undefined],
      ["stale, the rate sent being today's", "10.00"],
    ])(
      "saves its other fields with its own rate sent back, the rate it read %s, writing no rate",
      async (_, was) => {
        const opened: Partial<ProductEditorValue> = await productAt5();
        expect(opened.takeawayVatRate).toBe("5.00");
        if (was === undefined) delete opened.takeawayVatRateWas;
        else opened.takeawayVatRateWas = was;
        await save(opened.id!, { ...opened, name: "Coffee renamed" });
        expect(await ownRows(opened.id!)).toEqual([{ startsOn: null, rate: 500 }]);
        expect(await storedName(opened.id!)).toBe("Coffee renamed");
      },
    );

    it("still refuses a change to a rate the area does not offer", async () => {
      const opened = await productAt5();
      await save(opened.id, { ...opened, takeawayVatRate: "10.00" }, day);
      const changed = await read(opened.id);
      await expect(
        save(opened.id, { ...changed, takeawayVatRate: "5.00" }, day),
      ).rejects.toMatchObject({ code: "product.invalid", params: { field: "takeawayVatRate" } });
    });
  });

  it("refuses a body still naming the retired takeaway VAT class", async () => {
    for (const takeawayVatClass of ["general", null])
      await expect(saveNew({ ...input, takeawayVatClass })).rejects.toMatchObject({
        code: "product.invalid",
        params: { field: "takeawayVatClass" },
      });
  });
});

it("saves a product's own colour, lists it, and clears it", async () => {
  const saved = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, null, { ...input, color: "blue" }, "en"),
  );
  expect(saved.color).toBe("blue");
  expect(await withTransaction(fx.db, (tx) => readProductEditor(tx, saved.id))).toMatchObject({
    color: "blue",
  });
  const [listed] = await withTransaction(fx.db, (tx) => listProducts(tx, new Date()));
  expect(listed).toMatchObject({ id: saved.id, color: "blue" });
  const cleared = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, saved.id, { ...editorFields(saved), color: null }, "en"),
  );
  expect(cleared.color).toBeNull();
  expect(await withTransaction(fx.db, (tx) => readProductEditor(tx, saved.id))).toMatchObject({
    color: null,
  });
});

it("saves a variant listed with a blank price as blank, and reads it back blank", async () => {
  const saved = await withTransaction(fx.db, (tx) =>
    saveProductEditor(
      tx,
      null,
      { ...input, variants: [{ ...input.variants[0]!, unitPrice: null }, input.variants[1]!] },
      "en",
    ),
  );
  expect(saved.variants.map((variant) => variant.unitPrice)).toEqual([null, "3.00"]);
  const again = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, saved.id, editorFields(saved), "en"),
  );
  expect(again.variants.map((variant) => variant.unitPrice)).toEqual([null, "3.00"]);
});

it("reports a malformed create body with no menu", async () => {
  await expect(
    withTransaction(fx.db, (tx) => saveProductEditor(tx, null, { ...input, name: null }, "en")),
  ).rejects.toMatchObject({ code: "product.invalid", params: { field: "name" } });
});

it("saves a product with exactly one variant, or none", async () => {
  // One variant is allowed.
  const one = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, null, { ...input, variants: [input.variants[0]!] }, "en"),
  );
  expect(one.variants).toEqual([{ ...input.variants[0]!, id: expect.any(String), active: true }]);
  expect(
    (await withTransaction(fx.db, (tx) => listProducts(tx, new Date()))).map((p) => p.id),
  ).toEqual([one.id]);
  const none = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, null, { ...input, name: "Tea", variants: [] }, "en"),
  );
  expect(none.variants).toEqual([]);
});

describe("a removed variant in the parent's editor", () => {
  beforeEach(async () => {
    await withTransaction(fx.db, (tx) =>
      seedVenueSettings(tx, { defaultContentLanguage: "en", contentLanguages: ["en", "es"] }),
    );
  });
  const save = (productId: string | null, body: object) =>
    withTransaction(fx.db, (tx) => saveProductEditor(tx, productId, editorFields(body), "en"));
  const read = (productId: string) =>
    withTransaction(fx.db, (tx) => readProductEditor(tx, productId));
  const flags = (value: { variants: { name: string; active: boolean }[] }) =>
    value.variants.map(({ name, active }) => ({ name, active }));

  it("omits a deleted variant on reopening and keeps its stored row after saving again", async () => {
    const saved = await save(null, input);
    await save(saved.id, {
      ...saved,
      variants: [saved.variants[0]!, { ...saved.variants[1]!, active: false }],
    });
    const value = await read(saved.id);
    expect(value.variants).toEqual([saved.variants[0]]);
    await save(saved.id, value);
    expect((await read(saved.id)).variants).toEqual(value.variants);
    expect(await read(saved.variants[1]!.id!)).toMatchObject({ name: "Large", active: false });
  });

  it("is archived when sent active false, and refuses becoming Active again", async () => {
    const saved = await save(null, input);
    const [small, large] = saved.variants;
    await save(saved.id, { ...saved, variants: [small!, { ...large!, active: false }] });
    expect(flags(await read(saved.id))).toEqual([{ name: "Small", active: true }]);
    await expect(
      save(saved.id, { ...saved, variants: [small!, { ...large!, active: true }] }),
    ).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: large!.id, field: "variants.1.active" },
    });
    expect(flags(await read(saved.id))).toEqual([{ name: "Small", active: true }]);
  });

  it("keeps other edits when a deleted row still names a missing photo", async () => {
    const saved = await save(null, input);
    const [small, large] = saved.variants;
    const variants = [small!, { ...large!, active: false }];
    await save(saved.id, { ...saved, variants });
    await save(saved.id, {
      ...saved,
      name: "House coffee",
      variants: [small!, { ...large!, active: false, image: libraryImageName("gone.webp") }],
    });
    expect((await read(saved.id)).name).toBe("House coffee");
  });

  it("refuses a body whose variant leaves out active, naming that variant's field", async () => {
    const noActive: Record<string, unknown> = { ...input.variants[1]! };
    delete noActive.active;
    await expect(
      save(null, { ...input, variants: [input.variants[0]!, noActive] }),
    ).rejects.toMatchObject({ code: "product.invalid", params: { field: "variants.1.active" } });
  });

  it("saves incomplete names on active variants while retaining archived variant refusals", async () => {
    const spanishOnly = { customerName: { es: "ES large" } };
    const saved = await save(null, input);
    const [small, large] = saved.variants;
    const inactive = await save(saved.id, {
      ...saved,
      variants: [small!, { ...large!, ...spanishOnly, active: false }],
    });
    expect(inactive.variants).toEqual([small]);
    const archived = await read(large!.id!);
    expect(archived).toMatchObject({ ...spanishOnly, active: false });
    const updated = await save(saved.id, {
      ...saved,
      variants: [
        { ...small!, ...spanishOnly },
        { ...large!, ...spanishOnly, active: false },
      ],
    });
    expect(updated.variants[0]!.customerName).toEqual({ es: "ES large" });
    expect(await read(large!.id!)).toEqual(archived);
    await expect(
      save(saved.id, {
        ...saved,
        variants: [
          small!,
          { ...large!, customerName: { en: "Large", es: "ES large" }, active: true },
        ],
      }),
    ).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: large!.id, field: "variants.1.active" },
    });
    expect(await read(saved.id)).toEqual(updated);
  });

  it("refuses either active state on an archived variant's own page, retaining its untranslated name", async () => {
    const spanishOnly = { customerName: { es: "ES large" } };
    const saved = await save(null, input);
    const [small, large] = saved.variants;
    await save(saved.id, {
      ...saved,
      variants: [small!, { ...large!, ...spanishOnly, active: false }],
    });
    const own = await read(large!.id!);
    await expect(save(large!.id!, { ...own, active: false })).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: large!.id },
    });
    expect(await read(large!.id!)).toMatchObject({ ...spanishOnly, active: false });
    await expect(save(large!.id!, { ...own, active: true })).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: large!.id },
    });
    expect(await read(large!.id!)).toMatchObject({ active: false });
  });
});

it("changes the product's unit on update", async () => {
  const saved = await withTransaction(fx.db, (tx) => saveProductEditor(tx, null, input, "en"));
  const other = await withTransaction(fx.db, (tx) =>
    createUnit(
      tx,
      {
        staffName: "Kilogram",
        staffAbbreviation: "su",
        name: { en: "kg" },
        precision: 3,
        abbreviation: { en: "u" },
      },
      "en",
    ),
  );
  const updated = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, saved.id, { ...editorFields(saved), unitId: other.id }, "en"),
  );
  expect(updated.unitId).toBe(other.id);
});

it.each(["image", "variants.1.image"])("names a missing photo at %s", async (field) => {
  const image = libraryImageName("removed.webp");
  const body =
    field === "image"
      ? { ...input, image }
      : { ...input, variants: [input.variants[0], { ...input.variants[1], image }] };
  await expect(
    withTransaction(fx.db, (tx) => saveProductEditor(tx, null, body, "en")),
  ).rejects.toMatchObject({
    code: "product.invalid",
    params: { field, reason: "image.not_found" },
  });
});

it("rolls back product and variants when a supporting association fails", async () => {
  // An attachment naming no stored list is the failure this reaches for: the product and its
  // variants roll back with it.
  await expect(
    withTransaction(fx.db, (tx) =>
      saveProductEditor(
        tx,
        null,
        { ...input, modifiers: [{ kind: "extras", id: crypto.randomUUID() }] },
        "en",
      ),
    ),
  ).rejects.toMatchObject({ code: "product.invalid", params: { field: "modifiers.0.id" } });
  expect(await withTransaction(fx.db, (tx) => listProducts(tx, new Date()))).toEqual([]);
});

it("round-trips real category, extras and options associations in the order they were sent", async () => {
  const associations = await withTransaction(fx.db, async (tx) => {
    const topping = await saveProductEditor(
      tx,
      null,
      { ...input, name: "Bacon", customerName: null, variants: [] },
      "en",
    );
    return {
      category: await createCategory(tx, { name: "Drinks" }),
      sauces: await createExtraList(
        tx,
        { name: "Sauces", items: [{ productId: topping.id, portion: "1" }] },
        "en",
      ),
      doneness: await createOptionList(tx, { name: "Doneness", labels: [{ name: "Rare" }] }, "en"),
    };
  });
  // An options list BEFORE an extras list, so the read-back proves the stored order is the body's
  // and not the two tables' own.
  const sent = [
    { kind: "options" as const, id: associations.doneness.id },
    { kind: "extras" as const, id: associations.sauces.id },
  ];
  const saved = await withTransaction(fx.db, (tx) =>
    saveProductEditor(
      tx,
      null,
      {
        ...input,
        categoryId: associations.category.id,
        modifiers: sent,
      },
      "en",
    ),
  );
  expect(saved.categoryId).toBe(associations.category.id);
  expect(saved.modifiers).toEqual(sent);
  // And the same order comes back from a fresh read, not just from the save's own return value.
  const reread = await withTransaction(fx.db, (tx) => readProductEditor(tx, saved.id));
  expect(reread.modifiers).toEqual(sent);
  // A later save replaces the whole list, in the new order.
  const reordered = await withTransaction(fx.db, (tx) =>
    saveProductEditor(
      tx,
      saved.id,
      {
        ...editorFields(reread),
        categoryId: associations.category.id,
        modifiers: [sent[1]!],
      },
      "en",
    ),
  );
  expect(reordered.modifiers).toEqual([sent[1]]);
});

it("refuses a categoryId naming nothing, and rolls the whole product back", async () => {
  const missing = crypto.randomUUID();
  const body = { ...input, categoryId: missing };
  await expect(
    withTransaction(fx.db, (tx) => saveProductEditor(tx, null, body, "en")),
  ).rejects.toMatchObject({ code: "category.not_found", params: { categoryId: missing } });
  expect(await withTransaction(fx.db, (tx) => listProducts(tx, new Date()))).toEqual([]);
});

it.each([
  ["unitId", "not-an-id"],
  ["labelIds", []],
  ["modifiers", null],
  ["variants", null],
  ["name", null],
  ["categoryId", "not-an-id"],
  ["image", 42],
] as const)("rejects malformed %s before writing", async (field, value) => {
  await expect(
    withTransaction(fx.db, (tx) =>
      saveProductEditor(tx, null, { ...input, [field]: value } as ProductEditorInput, "en"),
    ),
  ).rejects.toMatchObject({ code: "product.invalid", params: { field } });
  expect(await withTransaction(fx.db, (tx) => listProducts(tx, new Date()))).toEqual([]);
});

/**
 * The refusals reachable from the product editor that name something OTHER than a field. The
 * dashboard puts a refusal's message beside the input it belongs to, and it can only do that from
 * what the refusal actually carries — so these shapes are pinned here, at the end that produces
 * them, rather than assumed at the end that reads them.
 */
async function refusal(value: unknown): Promise<{ code: string; params: unknown }> {
  const error = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, null, value, "en").then(
      () => null,
      (error: unknown) => error as { code: string; params: unknown },
    ),
  );
  if (error === null) throw new Error("the save was accepted");
  return { code: error.code, params: error.params };
}

it("saves and rereads product and variant names without default-language text", async () => {
  const product = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, null, { ...input, customerName: { es: "ES coffee" } }, "en"),
  );
  expect(product.customerName).toEqual({ es: "ES coffee" });
  expect(
    (await withTransaction(fx.db, (tx) => readProductEditor(tx, product.id))).customerName,
  ).toEqual({ es: "ES coffee" });
  const variants = await withTransaction(fx.db, (tx) =>
    saveProductEditor(
      tx,
      null,
      {
        ...input,
        name: "Tea",
        variants: input.variants.map((variant, index) =>
          index === 1 ? { ...variant, customerName: { es: "ES large" } } : variant,
        ),
      },
      "en",
    ),
  );
  expect(variants.variants[1]!.customerName).toEqual({ es: "ES large" });
  expect(
    (await withTransaction(fx.db, (tx) => readProductEditor(tx, variants.id))).variants[1]!
      .customerName,
  ).toEqual({ es: "ES large" });
});

it.each([
  [{ allergens: { peanut: { presence: "contains" } } }, "allergen.invalid_code"],
  [{ allergens: { milk: { kinds: ["wheat"] } } }, "allergen.invalid_kind"],
  [{ dietaryDeclarations: ["carnivore"] }, "diet.declaration_invalid"],
])("refuses nutrition input without naming any field (%#)", async (patch, code) => {
  const { code: thrown, params } = await refusal({ ...input, ...patch });
  expect(thrown).toBe(code);
  // Nothing here says "allergens" or "dietary", so a refusal of either cannot reach a field on the
  // editor's Allergens and diet group.
  expect(Object.keys(params as Record<string, unknown>)).not.toContain("field");
});

describe("a variant's own page", () => {
  // The parent and its variant carry DIFFERENT values on every field a case reads, and three
  // different names each, so a read or write that takes the wrong row fails.
  let parentId: string;
  let variantId: string;
  let categories: { parent: string; own: string };
  let kgUnitId: string;
  let routing: { courseId: string };
  beforeEach(async () => {
    const setup = await withTransaction(fx.db, async (tx) => {
      await seedVenueSettings(tx, {
        name: "Main",
        invoiceLocales: ["en-GB"],
      });
      await seedBusinessDay(tx);
      const [course] = await tx
        .insert(kitchenCourses)
        .values({ name: "Drinks" })
        .returning({ id: kitchenCourses.id });
      const parentCategory = await createCategory(tx, { name: "Coffee" });
      const ownCategory = await createCategory(tx, { name: "Espresso" });
      const kg = await createUnit(
        tx,
        {
          staffName: "Kilogram",
          staffAbbreviation: "su",
          name: { en: "kg" },
          precision: 3,
          abbreviation: { en: "kg" },
        },
        "en",
      );
      await tx.execute(sql`update units set hardware_unit = 'kg' where id = ${kg.id}`);
      const parent = await saveProductEditor(
        tx,
        null,
        {
          ...input,
          customerName: { en: "A cup of coffee" },
          image: libraryImageName("coffee.webp"),
          active: true,
          unitId: kg.id,
          categoryId: parentCategory.id,
          allergens: { milk: {} },
          variants: [
            {
              name: "Small",
              customerName: { en: "Small coffee" },
              kitchenName: "SM",
              image: null,
              unitPrice: "2.00",
              available: true,
              active: true,
            },
          ],
        },
        "en",
      );
      await tx.update(products).set({ courseId: course!.id }).where(eq(products.id, parent.id));
      return {
        parent,
        parentCategory: parentCategory.id,
        ownCategory: ownCategory.id,
        kg: kg.id,
        routing: { courseId: course!.id },
      };
    });
    routing = setup.routing;
    parentId = setup.parent.id;
    variantId = setup.parent.variants[0]!.id;
    categories = { parent: setup.parentCategory, own: setup.ownCategory };
    kgUnitId = setup.kg;
  });

  const read = (id: string) =>
    withTransaction(fx.db, (tx) => readProductEditor(tx, id, new Date()));
  const day = "2026-03-17";
  const save = (id: string, body: object) =>
    withTransaction(fx.db, (tx) =>
      saveProductEditor(tx, id, editorFields(body), "en", () => Promise.resolve(day), new Date()),
    );
  const storedRow = async (id: string) =>
    (
      await fx.db
        .select({
          unitPrice: products.unitPrice,
          unitId: products.unitId,
          categoryId: products.categoryId,
          allergens: products.allergens,
          dietaryDeclarations: products.dietaryDeclarations,
        })
        .from(products)
        .where(eq(products.id, id))
    )[0];

  it("reads a variant's own names and its blanks as blanks, with its parent's values beside them", async () => {
    expect(await read(variantId)).toEqual({
      id: variantId,
      parentId,
      name: "Small",
      customerName: { en: "Small coffee" },
      kitchenName: "SM",
      ordering: "public",
      active: true,
      available: true,
      description: null,
      image: null,
      unitId: null,
      unitPrice: "2.00",
      takeawayVatRate: null,
      takeawayVatRateWas: null,
      takeawayVatChanges: [],
      categoryId: null,
      color: null,
      allergens: null,
      dietaryDeclarations: null,
      courseId: null,
      modifiers: [],
      variants: [],
      inherited: {
        name: "Coffee",
        description: { en: "Freshly roasted" },
        image: libraryImageName("coffee.webp"),
        unitPrice: "9.00",
        takeawayVatRate: "21.00",
        unitId: kgUnitId,
        categoryId: categories.parent,
        courseId: routing.courseId,
        allergens: { milk: {} },
        dietaryDeclarations: ["vegan"],
      },
    });
    const parent = await read(parentId);
    expect(parent.parentId).toBeNull();
    expect(parent.inherited).toBeNull();
  });

  it("stores a variant's own takeaway rate, and a blank clears it", async () => {
    const value = await read(variantId);
    expect(await save(variantId, { ...value, takeawayVatRate: "0.00" })).toMatchObject({
      takeawayVatRate: "0.00",
      inherited: value.inherited,
    });
    const stored = async () =>
      (
        await fx.db
          .select({
            startsOn: productTakeawayVatRates.startsOn,
            rate: productTakeawayVatRates.rate,
          })
          .from(productTakeawayVatRates)
          .where(eq(productTakeawayVatRates.productId, variantId))
      ).map((row) => [row.startsOn, row.rate]);
    expect(await stored()).toEqual([
      [null, 2100],
      [day, 0],
    ]);
    expect(await save(variantId, { ...value, takeawayVatRateWas: "0.00" })).toEqual(value);
    expect(await stored()).toEqual([]);
  });

  it("reads the parent's current staff name after a rename", async () => {
    expect((await read(variantId)).inherited).toMatchObject({ name: "Coffee" });
    await withTransaction(fx.db, (tx) => updateProduct(tx, parentId, { name: "Coffee renamed" }));
    expect((await read(variantId)).inherited).toMatchObject({ name: "Coffee renamed" });
  });

  it("keeps a blank blank when the read value is saved back unchanged", async () => {
    const value = await read(variantId);
    expect(await save(variantId, value)).toEqual(value);
    expect(await storedRow(variantId)).toEqual({
      unitPrice: 200,
      unitId: null,
      categoryId: null,
      allergens: null,
      dietaryDeclarations: null,
    });
  });

  it("overrides an inherited field with a value, and a blank returns it to inheriting", async () => {
    const value = await read(variantId);
    const overridden = await save(variantId, {
      ...value,
      unitPrice: "2.50",
      allergens: { eggs: {} },
      dietaryDeclarations: ["halal"],
    });
    expect(overridden).toMatchObject({
      unitPrice: "2.50",
      allergens: { eggs: {} },
      dietaryDeclarations: ["halal"],
      inherited: value.inherited,
    });
    expect(await storedRow(variantId)).toMatchObject({ unitId: null });
    const cleared = await save(variantId, value);
    expect(cleared).toEqual(value);
    expect(await storedRow(variantId)).toEqual({
      unitPrice: 200,
      unitId: null,
      categoryId: null,
      allergens: null,
      dietaryDeclarations: null,
    });
    // A blank price follows the parent's, and the parent's own list shows it blank.
    const blankPrice = await save(variantId, { ...value, unitPrice: null });
    expect(blankPrice.unitPrice).toBeNull();
    expect((await read(parentId)).variants[0]!.unitPrice).toBeNull();
  });

  describe("holding a category of its own, stored before a variant always took its parent's", () => {
    beforeEach(() => plantStoredCategory(fx.db, variantId, categories.own));

    it("reads no category of its own, and its parent's beside it", async () => {
      expect(await read(variantId)).toMatchObject({
        categoryId: null,
        inherited: { categoryId: categories.parent },
      });
    });

    it("refuses a category of its own, naming the field, and leaves the row as it was", async () => {
      const before = await storedRow(variantId);
      expect(before).toMatchObject({ categoryId: categories.own });
      await expect(
        save(variantId, { ...(await read(variantId)), categoryId: categories.parent }),
      ).rejects.toMatchObject({ code: "product.invalid", params: { field: "categoryId" } });
      expect(await storedRow(variantId)).toEqual(before);
    });

    it("clears the stored category when the read value is saved back", async () => {
      const value = await read(variantId);
      expect(await save(variantId, value)).toEqual(value);
      expect(await storedRow(variantId)).toMatchObject({ categoryId: null });
    });
  });

  describe("holding a unit of its own, stored before a variant always took its parent's", () => {
    beforeEach(() => plantStoredUnit(fx.db, variantId, input.unitId!));
    const storedUnit = (id: string) => withTransaction(fx.db, (tx) => storedUnitId(tx, id));

    it("reads no unit of its own, and its parent's beside it", async () => {
      expect(await read(variantId)).toMatchObject({
        unitId: null,
        inherited: { unitId: kgUnitId },
      });
    });

    it("refuses a unit of its own, naming the field, and leaves the row and its unit as they were", async () => {
      const before = await storedRow(variantId);
      expect(before).toMatchObject({ unitId: input.unitId });
      expect(await storedUnit(variantId)).toBe(input.unitId);
      await expect(
        save(variantId, { ...(await read(variantId)), unitId: kgUnitId }),
      ).rejects.toMatchObject({ code: "product.invalid", params: { field: "unitId" } });
      expect(await storedRow(variantId)).toEqual(before);
      expect(await storedUnit(variantId)).toBe(input.unitId);
    });

    it("clears the stored unit when the read value is saved back", async () => {
      const value = await read(variantId);
      expect(await save(variantId, value)).toEqual(value);
      expect(await storedRow(variantId)).toMatchObject({ unitId: null });
      expect(await storedUnit(variantId)).toBeNull();
    });
  });

  describe("holding a colour of its own, which no save writes", () => {
    beforeEach(() =>
      fx.db.update(products).set({ color: "red" }).where(eq(products.id, variantId)),
    );
    const storedColor = async () =>
      (
        await fx.db
          .select({ color: products.color })
          .from(products)
          .where(eq(products.id, variantId))
      )[0]!.color;

    it("reads no colour of its own", async () => {
      expect(await storedColor()).toBe("red");
      expect((await read(variantId)).color).toBeNull();
    });

    it("clears the stored colour when the read value is saved back", async () => {
      const value = await read(variantId);
      expect(await save(variantId, value)).toEqual(value);
      expect(await storedColor()).toBeNull();
    });
  });

  it("removes the variant from the parent editor and leaves its attached lists alone", async () => {
    const before = await read(parentId);
    await expect(
      save(variantId, { ...(await read(variantId)), active: false }),
    ).rejects.toMatchObject({ code: "product.invalid", params: { field: "active" } });
    await save(parentId, { ...before, variants: [{ ...before.variants[0]!, active: false }] });
    const after = await read(parentId);
    expect(after).toEqual({ ...before, variants: [] });
  });

  it.each([
    ["a different parent", () => crypto.randomUUID()],
    ["no parent", () => null],
  ])("refuses a variant's body naming %s", async (_label, parent) => {
    await expect(
      save(variantId, { ...inheritingBody(), parentId: parent() }),
    ).rejects.toMatchObject({ code: "product.invalid", params: { field: "parentId" } });
  });

  it("accepts a variant's body naming its own parent", async () => {
    await expect(
      save(variantId, { ...inheritingBody(), parentId: parentId.toUpperCase() }),
    ).resolves.toMatchObject({ parentId });
  });

  it("refuses a parent named on a product with none, on an update and on a create", async () => {
    await expect(save(parentId, { ...input, parentId })).rejects.toMatchObject({
      code: "product.invalid",
      params: { field: "parentId" },
    });
    await expect(
      withTransaction(fx.db, (tx) => saveProductEditor(tx, null, { ...input, parentId }, "en")),
    ).rejects.toMatchObject({ code: "product.invalid", params: { field: "parentId" } });
  });

  it("refuses a blank unitPrice on a product with no parent", async () => {
    await expect(save(parentId, { ...input, unitPrice: null })).rejects.toMatchObject({
      code: "product.invalid",
      params: { field: "unitPrice" },
    });
  });

  it("refuses variants or attached lists on a variant", async () => {
    await expect(
      save(variantId, { ...inheritingBody(), variants: input.variants }),
    ).rejects.toMatchObject({ code: "product.invalid", params: { field: "variants" } });
    const list = await withTransaction(fx.db, (tx) =>
      createOptionList(tx, { name: "Milk", labels: [{ name: "Oat" }] }, "en"),
    );
    await expect(
      save(variantId, { ...inheritingBody(), modifiers: [{ kind: "options", id: list.id }] }),
    ).rejects.toMatchObject({ code: "product.invalid", params: { field: "modifiers" } });
  });

  /** A variant body that inherits every field. */
  function inheritingBody() {
    return {
      ...input,
      takeawayVatRate: null,
      name: "Small",
      customerName: null,
      kitchenName: null,
      description: null,
      unitId: null,
      unitPrice: null,
      variants: [],
      allergens: null,
      dietaryDeclarations: null,
    };
  }
});

describe("a product an extras list offers", () => {
  const save = (productId: string | null, body: object) =>
    withTransaction(fx.db, (tx) => saveProductEditor(tx, productId, editorFields(body), "en"));
  const read = (productId: string) =>
    withTransaction(fx.db, (tx) => readProductEditor(tx, productId));
  const stored = (id: string) => withTransaction(fx.db, (tx) => listProductVariants(tx, id));
  const small = () => ({ ...input.variants[0]!, active: false });
  const large = () => ({ ...input.variants[1]!, active: true });

  let coffeeId: string;
  let offering: { id: string; name: string }[];
  beforeEach(async () => {
    const coffee = await save(null, { ...input, variants: [] });
    const tea = await save(null, { ...input, name: "Tea", customerName: null, variants: [] });
    coffeeId = coffee.id;
    // Created in the reverse of name order, beside a list that offers only another product, so
    // the refusal's list has to be the offering lists by name.
    offering = await withTransaction(fx.db, async (tx) => {
      const toppings = await createExtraList(
        tx,
        {
          name: "Toppings",
          items: [
            { productId: tea.id, portion: "1" },
            { productId: coffee.id, portion: "1" },
          ],
        },
        "en",
      );
      await createExtraList(
        tx,
        { name: "Sides", items: [{ productId: tea.id, portion: "1" }] },
        "en",
      );
      const addOns = await createExtraList(
        tx,
        { name: "Add-ons", items: [{ productId: coffee.id, portion: "1" }] },
        "en",
      );
      return [
        { id: addOns.id, name: "Add-ons" },
        { id: toppings.id, name: "Toppings" },
      ];
    });
  });

  it("refuses a parent's save that adds an Active variant, naming every list that offers it", async () => {
    const saved = await read(coffeeId);

    await expect(save(coffeeId, { ...saved, variants: [small(), large()] })).rejects.toMatchObject({
      code: "product.offered_as_extra",
      params: { field: "variants.1.active", extraLists: offering },
    });
    expect((await read(coffeeId)).variants).toEqual([]);
  });

  it("refuses a parent's save that makes an Inactive variant Active again", async () => {
    const withInactive = await save(coffeeId, { ...(await read(coffeeId)), variants: [small()] });
    expect(withInactive.variants).toEqual([]);
    const [deleted] = await stored(coffeeId);

    await expect(
      save(coffeeId, {
        ...withInactive,
        variants: [{ ...deleted!, active: true }],
      }),
    ).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: deleted!.id, field: "variants.0.active" },
    });
    expect((await stored(coffeeId)).map((variant) => variant.active)).toEqual([false]);
  });

  it("refuses a variant's own save that makes it Active", async () => {
    const withInactive = await save(coffeeId, { ...(await read(coffeeId)), variants: [small()] });
    expect(withInactive.variants).toEqual([]);
    const [deleted] = await stored(coffeeId);
    const variantId = deleted!.id;
    const own = await read(variantId);

    await expect(save(variantId, { ...own, active: true })).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: variantId },
    });
    expect(await read(variantId)).toMatchObject({ active: false });
  });

  it("keeps archived variants in storage and refuses changing their own page", async () => {
    const saved = await save(coffeeId, {
      ...(await read(coffeeId)),
      variants: [small(), { ...large(), active: false }],
    });
    expect(saved.variants).toEqual([]);
    const variants = await stored(coffeeId);
    expect(variants.map((variant) => variant.active)).toEqual([false, false]);

    const variantId = variants[0]!.id;
    const own = await read(variantId);
    await expect(
      save(variantId, { ...own, name: "Small cup", active: false }),
    ).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: variantId },
    });
    expect(await read(variantId)).toEqual(own);
    // The offered product itself is saved Active: only a VARIANT's own save is checked.
    expect(await save(coffeeId, { ...(await read(coffeeId)), active: true })).toMatchObject({
      active: true,
    });
  });

  it("adds variants and refuses restoring an archived one even when no list offers its parent", async () => {
    const juice = await save(null, { ...input, name: "Juice", customerName: null, variants: [] });

    const added = await save(juice.id, { ...juice, variants: [small(), large()] });
    const variants = await stored(juice.id);
    expect(added.variants).toEqual([variants[1]]);
    expect(variants.map((variant) => variant.active)).toEqual([false, true]);
    await expect(
      save(juice.id, {
        ...added,
        variants: [{ ...variants[0]!, active: true }, variants[1]!],
      }),
    ).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: variants[0]!.id, field: "variants.0.active" },
    });
    expect((await stored(juice.id)).map((variant) => variant.active)).toEqual([false, true]);

    const variantId = variants[0]!.id;
    await expect(
      save(variantId, { ...(await read(variantId)), active: false }),
    ).rejects.toMatchObject({ code: "product.deleted", params: { productId: variantId } });
    await expect(
      save(variantId, { ...(await read(variantId)), active: true }),
    ).rejects.toMatchObject({ code: "product.deleted", params: { productId: variantId } });
    expect(await read(variantId)).toMatchObject({ active: false });
  });
});

describe("optional product customer translations", () => {
  const save = (id: string | null, body: object) =>
    withTransaction(fx.db, (tx) => saveProductEditor(tx, id, editorFields(body), "en"));
  const read = (id: string) => withTransaction(fx.db, (tx) => readProductEditor(tx, id));

  beforeEach(async () => {
    await withTransaction(fx.db, (tx) =>
      seedVenueSettings(tx, {
        defaultContentLanguage: "es",
        contentLanguages: ["es", "en"],
      }),
    );
  });

  it("opens an oversized description and accepts a correction to 4096 bytes", async () => {
    const saved = await save(null, { ...input, variants: [] });
    const limit = "☕".repeat(1365) + "!";
    const description = { en: limit + "a" };
    await withTransaction(fx.db, (tx) =>
      tx.update(products).set({ description }).where(eq(products.id, saved.id)),
    );
    const opened = await read(saved.id);
    expect(opened.description).toEqual(description);
    await expect(save(saved.id, opened)).rejects.toMatchObject({
      code: "product.invalid",
      params: { field: "description" },
    });
    const corrected = await save(saved.id, { ...opened, description: { en: limit } });
    expect(corrected.description).toEqual({ en: limit });
  });

  it.each([null, {}, { en: " Potatoes " }])(
    "saves Spanish blank with distinct staff and kitchen names: %j",
    async (customerName) => {
      const saved = await save(null, {
        ...input,
        name: "ES potatoes",
        kitchenName: "KITCHEN POTATOES",
        customerName,
        variants: [],
      });
      const expected = customerName?.en ? { en: "Potatoes" } : null;
      expect(saved).toMatchObject({
        name: "ES potatoes",
        kitchenName: "KITCHEN POTATOES",
        customerName: expected,
      });
      expect((await read(saved.id)).customerName).toEqual(expected);
    },
  );

  it("keeps canonical disabled translations supplied when creating a product and a variant", async () => {
    const saved = await save(null, {
      ...input,
      customerName: { fr: "FR coffee", "es-ES": "Regional coffee" },
      variants: [
        {
          ...input.variants[0]!,
          customerName: { fr: "FR small coffee", "es-ES": "Regional small coffee" },
        },
      ],
    });
    expect(saved.customerName).toEqual({ fr: "FR coffee", "es-ES": "Regional coffee" });
    expect(saved.variants[0]!.customerName).toEqual({
      fr: "FR small coffee",
      "es-ES": "Regional small coffee",
    });
  });

  it.each([null, {}, { en: "Coffee changed" }])(
    "replaces enabled entries and preserves disabled product and variant text: %j",
    async (customerName) => {
      const saved = await save(null, {
        ...input,
        customerName: { es: "ES coffee", en: "Coffee", fr: "FR coffee" },
        variants: [
          { ...input.variants[0]!, customerName: { es: "ES small", en: "Small", fr: "FR small" } },
        ],
      });
      const changed = await save(saved.id, {
        ...saved,
        customerName,
        variants: [{ ...saved.variants[0]!, customerName }],
      });
      const productName = { ...customerName, fr: "FR coffee" };
      const variantName = { ...customerName, fr: "FR small" };
      expect(changed.customerName).toEqual(productName);
      expect(changed.variants[0]!.customerName).toEqual(variantName);
      const reread = await read(saved.id);
      expect(reread.customerName).toEqual(productName);
      expect(reread.variants[0]!.customerName).toEqual(variantName);
    },
  );

  it("preserves omitted product and nested variant maps", async () => {
    const saved = await save(null, {
      ...input,
      variants: [{ ...input.variants[0]!, customerName: { es: "ES small", fr: "FR small" } }],
    });
    const omitted: Record<string, unknown> = { ...saved };
    const variant: Record<string, unknown> = { ...saved.variants[0]! };
    delete omitted.customerName;
    delete variant.customerName;
    omitted.variants = [variant];
    const changed = await save(saved.id, omitted);
    expect(changed.customerName).toEqual(saved.customerName);
    expect(changed.variants[0]!.customerName).toEqual({ es: "ES small", fr: "FR small" });
  });

  it.each([{ fr: "Changed" }, { fr: " " }, { de: "Neu" }])(
    "refuses a disabled-language edit and leaves the whole product unchanged: %j",
    async (customerName) => {
      const saved = await save(null, {
        ...input,
        customerName: { es: "ES coffee", fr: "FR coffee" },
        variants: [],
      });
      await expect(save(saved.id, { ...saved, customerName })).rejects.toMatchObject({
        code: "content.translation_invalid",
      });
      expect(await read(saved.id)).toEqual(saved);
    },
  );

  it("clears a variant's last translation through its own editor without copying its parent's names", async () => {
    const saved = await save(null, input);
    const variant = await read(saved.variants[0]!.id);
    const changed = await save(variant.id, { ...variant, customerName: {} });
    expect(changed.customerName).toBeNull();
    expect(changed.name).toBe("Small");
    expect((await read(saved.id)).customerName).toEqual({ en: "Coffee", es: "ES coffee" });
  });

  it.each([{ ES: "ES coffee" }, { "es-es": "ES coffee" }, { en: "é".repeat(2048) + "a" }])(
    "refuses noncanonical or oversized customer text: %j",
    async (customerName) => {
      await expect(save(null, { ...input, customerName, variants: [] })).rejects.toMatchObject({
        code: "content.translation_invalid",
      });
    },
  );
});

it("preserves later dish and variant availability during an unrelated editor save", async () => {
  const loaded = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, null, { ...input, available: true }, "en"),
  );
  await withTransaction(fx.db, async (tx) => {
    await updateProduct(tx, loaded.id, { available: false });
    await updateProduct(tx, loaded.variants[0]!.id, { available: false });
  });
  const body: ProductEditorSaveBody = editorFields(loaded);
  delete body.available;
  const variants: ProductEditorSaveBody["variants"] = structuredClone(loaded.variants);
  for (const variant of variants) delete variant.available;
  const saved = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, loaded.id, { ...body, unitPrice: "10.00", variants }, "en"),
  );
  expect(saved.unitPrice).toBe("10.00");
  expect(saved.available).toBe(false);
  expect(saved.variants.map((v) => [v.id, v.available])).toEqual([
    [loaded.variants[0]!.id, false],
    [loaded.variants[1]!.id, true],
  ]);
  const restored = await withTransaction(fx.db, (tx) =>
    saveProductEditor(
      tx,
      loaded.id,
      { ...body, available: true, variants: variants.map((v) => ({ ...v, available: true })) },
      "en",
    ),
  );
  expect(restored.available).toBe(true);
  expect(restored.variants.map((v) => v.available)).toEqual([true, true]);
});
it("preserves a variant's later availability on its own page and restores it explicitly", async () => {
  const parent = await withTransaction(fx.db, (tx) => saveProductEditor(tx, null, input, "en"));
  const loaded = await withTransaction(fx.db, (tx) =>
    readProductEditor(tx, parent.variants[0]!.id),
  );
  await withTransaction(fx.db, (tx) => updateProduct(tx, loaded.id, { available: false }));
  const body: ProductEditorSaveBody = editorFields(loaded);
  delete body.available;
  const saved = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, loaded.id, { ...body, unitPrice: "4.00" }, "en"),
  );
  expect(saved.unitPrice).toBe("4.00");
  expect(saved.available).toBe(false);
  const restored = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, loaded.id, { ...body, available: true }, "en"),
  );
  expect(restored.available).toBe(true);
});
it("creates available products and variants when their save flags are absent", async () => {
  const body: ProductEditorSaveBody = { ...input };
  delete body.available;
  const variants: ProductEditorSaveBody["variants"] = structuredClone(input.variants);
  for (const variant of variants) delete variant.available;
  const saved = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, null, { ...body, variants }, "en"),
  );
  expect(saved.available).toBe(true);
  expect(saved.variants.map((v) => v.available)).toEqual([true, true]);
});

it("stores repeated allergen kinds once through create and update", async () => {
  const repeated = { gluten: { kinds: ["wheat", "wheat", "barley"] } };
  const wanted = { gluten: { kinds: ["barley", "wheat"] } };
  const created = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, null, { ...input, allergens: repeated }, "en"),
  );
  expect(created.allergens).toEqual(wanted);
  const updated = await withTransaction(fx.db, (tx) =>
    saveProductEditor(tx, created.id, { ...editorFields(created), allergens: repeated }, "en"),
  );
  expect(updated.allergens).toEqual(wanted);
});
