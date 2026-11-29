import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { withTransaction, type Transaction } from "@waitron/db";
import { seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { seedLegacySellingUnits, useMenuDb } from "../test/fixtures.js";
import { createMenu, createProduct, listProducts } from "./operations.js";
import {
  createCategory,
  listCategories,
  readCategory,
  updateCategory,
  setMainReportingCategory,
} from "./categories.js";
import { deleteCategory, moveProductItems } from "./product-items.js";
import { writeContentLanguages, listContentTranslationGaps } from "./content-languages.js";

// Authoring results. The cases with two transactions started together are in
// categories.db.test.ts.
const fx = useMenuDb();
beforeEach(() => seedVenueSettings(fx.db));
const byId = <T extends { id: string }>(rows: readonly T[]): T[] =>
  [...rows].sort((a, b) => a.id.localeCompare(b.id));

async function fixture() {
  await seedTaxpayer(fx.db);
  await seedLegacySellingUnits(fx.db);
  const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(fx.db, fn);
  await app((tx) => writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "fr"] }));
  const food = await app((tx) => createCategory(tx, { name: "Food" }));
  const drinks = await app((tx) => createCategory(tx, { name: "Drinks" }));
  const menu = await app((tx) => createMenu(tx, { name: "Lunch" }));
  const product = await app((tx) =>
    createProduct(tx, {
      categoryId: null,
      name: "Toast",
      pricingUnit: "each",
      unitPrice: "2",
    }),
  );
  return { app, food, drinks, menu, product };
}
describe("category authoring", () => {
  it("keeps the name, and gives a product a main category with no membership", async () => {
    const { app, food, drinks, product } = await fixture();
    expect(food).toEqual({
      id: food.id,
      name: "Food",
      parentId: null,
      color: null,
    });
    expect(await app((tx) => setMainReportingCategory(tx, product.id, food.id))).toEqual({
      primaryCategoryId: food.id,
    });
    // Moving it is a plain replacement: nothing is kept in the category it left.
    await app((tx) => setMainReportingCategory(tx, product.id, drinks.id));
    const [listed] = await app((tx) => listProducts(tx, new Date()));
    expect(listed).toMatchObject({
      id: product.id,
      categoryId: drinks.id,
      primaryCategoryId: drinks.id,
    });
    expect(listed).not.toHaveProperty("categoryIds");
    expect(listed).not.toHaveProperty("labelIds");
    expect(
      await app((tx) =>
        listProducts(tx, new Date()).then((rows) =>
          rows.filter((p) => p.primaryCategoryId === food.id),
        ),
      ),
    ).toEqual([]);
    expect(
      (await app((tx) => listProducts(tx, new Date())))
        .filter((p) => p.primaryCategoryId === drinks.id)
        .map(({ id, name, active, primaryCategoryId }) => ({
          id,
          name,
          active,
          primaryCategoryId,
        })),
    ).toEqual([
      {
        id: product.id,
        name: product.name,
        active: true,
        primaryCategoryId: drinks.id,
      },
    ]);
    expect(await app((tx) => setMainReportingCategory(tx, product.id, null))).toEqual({
      primaryCategoryId: null,
    });
    expect((await app((tx) => listProducts(tx, new Date())))[0]!.categoryId).toBeNull();
    // Sorted by id: two rows written in one millisecond tie on `created_at`, and the ID then
    // decides their order (operations.test.ts, "settles a created_at tie").
    expect(byId(await app((tx) => listCategories(tx)))).toEqual(byId([food, drinks]));
  });
  it("refuses an unknown category or product, and leaves the main category as it was", async () => {
    const { app, food, product } = await fixture();
    await app((tx) => setMainReportingCategory(tx, product.id, food.id));
    const missing = crypto.randomUUID();
    await expect(
      app((tx) => setMainReportingCategory(tx, product.id, missing)),
    ).rejects.toMatchObject({ code: "category.not_found", params: { categoryId: missing } });
    await expect(app((tx) => setMainReportingCategory(tx, missing, food.id))).rejects.toMatchObject(
      { code: "product.not_found", params: { productId: missing } },
    );
    expect(
      await app((tx) =>
        listProducts(tx, new Date()).then((rows) =>
          rows.filter((p) => p.primaryCategoryId === food.id),
        ),
      ),
    ).toMatchObject([{ id: product.id, primaryCategoryId: food.id }]);
  });
  it("rejects deep cycles, and a delete moves children and products to the parent by default", async () => {
    const { app, food, drinks, product } = await fixture();
    const child = await app((tx) => createCategory(tx, { name: "Sandwiches", parentId: food.id }));
    const leaf = await app((tx) => createCategory(tx, { name: "Toast", parentId: child.id }));
    for (const parentId of [food.id, leaf.id])
      await expect(app((tx) => updateCategory(tx, food.id, { parentId }))).rejects.toMatchObject({
        code: "category.parent_cycle",
      });
    // A category below the deleted one takes the deleted one's place in the tree, and so do its
    // products: `child`'s parent is `food`.
    await app((tx) => setMainReportingCategory(tx, product.id, child.id));
    await app((tx) => deleteCategory(tx, child.id));
    expect((await app((tx) => readCategory(tx, leaf.id))).parentId).toBe(food.id);
    expect(
      await app((tx) =>
        listProducts(tx, new Date()).then((rows) =>
          rows.filter((p) => p.primaryCategoryId === food.id),
        ),
      ),
    ).toMatchObject([{ id: product.id, primaryCategoryId: food.id }]);
    // A top-level category's products become Uncategorised and its children top-level.
    await app((tx) => deleteCategory(tx, food.id));
    expect((await app((tx) => readCategory(tx, leaf.id))).parentId).toBeNull();
    const { rows } = await fx.db.execute<{ category_id: string | null }>(
      sql`select category_id from products where id = ${product.id}`,
    );
    expect(rows).toEqual([{ category_id: null }]);
    await app((tx) => deleteCategory(tx, drinks.id));
    expect((await app((tx) => listCategories(tx))).map((c) => c.id)).toEqual([leaf.id]);
  });
  it("rejects a main category naming an unknown category id", async () => {
    const { app, product } = await fixture();
    await expect(
      app((tx) => setMainReportingCategory(tx, product.id, crypto.randomUUID())),
    ).rejects.toMatchObject({ code: "category.not_found" });
  });
  it("never reports a category name as a translation gap, so a default-language change passes", async () => {
    const { app } = await fixture();
    expect(
      (await app((tx) => listContentTranslationGaps(tx, "fr"))).map((gap) => gap.kind),
    ).not.toContain("category");
    await app((tx) =>
      writeContentLanguages(tx, { defaultLanguage: "fr", languages: ["fr", "en"] }),
    );
  });
  it("stores a category's colour on create and returns it from every read", async () => {
    const { app, food } = await fixture();
    const red = await app((tx) =>
      createCategory(tx, { name: "Starters", parentId: food.id, color: "#b12525" }),
    );
    expect(red).toEqual({ id: red.id, name: "Starters", parentId: food.id, color: "#b12525" });
    expect(await app((tx) => readCategory(tx, red.id))).toEqual(red);
    expect((await app((tx) => listCategories(tx))).find((c) => c.id === red.id)).toEqual(red);
  });
  it("changes, keeps and clears a category's colour, leaving its name and parent", async () => {
    const { app, food } = await fixture();
    const child = await app((tx) =>
      createCategory(tx, { name: "Starters", parentId: food.id, color: "#b12525" }),
    );
    expect(await app((tx) => updateCategory(tx, child.id, { color: "#256bb1" }))).toEqual({
      id: child.id,
      name: "Starters",
      parentId: food.id,
      color: "#256bb1",
    });
    expect(await app((tx) => updateCategory(tx, child.id, { name: "X" }))).toEqual({
      id: child.id,
      name: "X",
      parentId: food.id,
      color: "#256bb1",
    });
    expect(await app((tx) => updateCategory(tx, child.id, { color: null }))).toEqual({
      id: child.id,
      name: "X",
      parentId: food.id,
      color: null,
    });
    expect(await app((tx) => readCategory(tx, child.id))).toMatchObject({ color: null });
  });
  it("keeps a category's colour when it is moved", async () => {
    const { app, food, drinks } = await fixture();
    const child = await app((tx) =>
      createCategory(tx, { name: "Starters", parentId: food.id, color: "#b12525" }),
    );
    await app((tx) => moveProductItems(tx, { productIds: [], categoryIds: [child.id] }, drinks.id));
    expect(await app((tx) => readCategory(tx, child.id))).toEqual({
      id: child.id,
      name: "Starters",
      parentId: drinks.id,
      color: "#b12525",
    });
  });
  it.each(["#B12525", "red", 5, ""])(
    "refuses the colour %j as category.invalid on color, on create and on update",
    async (color) => {
      const { app, food } = await fixture();
      await app((tx) => updateCategory(tx, food.id, { color: "#b12525" }));
      const bad = color as unknown as string;
      await expect(
        app((tx) => createCategory(tx, { name: "Starters", color: bad })),
      ).rejects.toMatchObject({ code: "category.invalid", params: { field: "color" } });
      await expect(app((tx) => updateCategory(tx, food.id, { color: bad }))).rejects.toMatchObject({
        code: "category.invalid",
        params: { field: "color" },
      });
      expect(await app((tx) => readCategory(tx, food.id))).toMatchObject({ color: "#b12525" });
      expect((await app((tx) => listCategories(tx))).map((c) => c.name)).not.toContain("Starters");
    },
  );
});

it("updateProduct's categoryId sets the main category, with no membership coupling", async () => {
  const { updateProduct } = await import("./operations.js");
  const { app, food, drinks, product } = await fixture();
  const second = await app((tx) =>
    createProduct(tx, {
      categoryId: drinks.id,
      name: "Coffee",
      pricingUnit: "each",
      unitPrice: "1",
    }),
  );
  await app((tx) => updateProduct(tx, product.id, { categoryId: food.id }));
  await app((tx) => updateProduct(tx, product.id, { categoryId: drinks.id }));
  expect(
    byId(
      (await app((tx) => listProducts(tx, new Date()))).map(
        ({ id, categoryId, primaryCategoryId }) => ({
          id,
          categoryId,
          primaryCategoryId,
        }),
      ),
    ),
  ).toEqual(
    byId([
      { id: product.id, categoryId: drinks.id, primaryCategoryId: drinks.id },
      { id: second.id, categoryId: drinks.id, primaryCategoryId: drinks.id },
    ]),
  );
  await app((tx) => updateProduct(tx, product.id, { categoryId: null }));
  expect(
    await app((tx) =>
      listProducts(tx, new Date()).then((rows) =>
        rows.filter((p) => p.primaryCategoryId === drinks.id),
      ),
    ),
  ).toMatchObject([{ id: second.id }]);
  await expect(
    app((tx) => updateProduct(tx, product.id, { categoryId: crypto.randomUUID() })),
  ).rejects.toMatchObject({ code: "category.not_found" });
});
