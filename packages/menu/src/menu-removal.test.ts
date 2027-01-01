import { draftSection, editStructure } from "../test/menu-structure-fixture.js";
import { addShortcut } from "../test/menu-home-fixture.js";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { menuItems, menuItemVariantOverrides, products, sectionMembers } from "@waitron/db";
import { and, eq, inArray } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { captureError, withTransaction, type Transaction } from "@waitron/db";
import { useMenuDb } from "../test/fixtures.js";
import { menusFixture, offerOf, product, section } from "../test/menus-fixture.js";
import { createCategory } from "./categories.js";
import { deleteProductItems } from "./product-items.js";
import { readMenuHome } from "./menu-home.js";
import { menuStatus, previewMenu, publishMenu } from "./menu-publication.js";
import * as menuRemoval from "./menu-removal.js";
import { menusHolding, takeOffMenus } from "./menu-removal.js";
import { readMenuStructure } from "./menu-structure.js";
import { deleteProducts } from "./delete.js";
import {
  createMenu,
  createProduct,
  deactivateMenu,
  listMenuOffers,
  menuPrices,
  updateMenuItem,
  updateProduct,
} from "./operations.js";
import { readProductEditor, saveProductEditor } from "./product-editor.js";
import { addMember, addProducts, createSectionIn } from "./sections.js";
import { listProductVariants, setMenuVariantPrice, setProductVariants } from "./variants.js";

const fx = useMenuDb();
beforeEach(async () => {
  await seedPerson(fx.db, { id: "person-1", displayName: "Test person-1" });
});

const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(fx.db, fn);

async function codeOf(fn: () => Promise<unknown>): Promise<unknown> {
  return ((await captureError(fn)) as { code?: unknown }).code;
}

async function removalFixture() {
  await menusFixture(fx.db);
  return app(async (tx) => {
    const tapasFolder = (await createCategory(tx, { name: "Tapas" })).id;
    const tapas = (await createMenu(tx, { name: "Tapas" })).id;
    const terrace = (await createMenu(tx, { name: "Terrace" })).id;
    const make = async (name: string) =>
      (
        await createProduct(tx, {
          categoryId: tapasFolder,
          name,
          pricingUnit: "each",
          unitPrice: "4.00",
          allergens: {},
        })
      ).id;
    const omelette = await make("Omelette");
    const croquette = await make("Croquettes");
    const half = async (productId: string) =>
      (
        await setProductVariants(
          tx,
          productId,
          [
            {
              name: "Half",
              customerName: null,
              kitchenName: null,
              image: null,
              unitPrice: "2.50",
              available: true,
            },
          ],
          "en",
        )
      )[0]!.id;
    const omeletteHalf = await half(omelette);
    const croquetteHalf = await half(croquette);

    const tapasRoot = (await readMenuStructure(tx, tapas)).rootSectionId;
    const terraceRoot = (await readMenuStructure(tx, terrace)).rootSectionId;
    await addMember(tx, tapasRoot, product(croquette));
    await addMember(tx, tapasRoot, product(omelette));
    const fried = (await createSectionIn(tx, tapasRoot, { internalName: "Fried" })).id;
    await addMember(tx, fried, product(omelette));
    await addMember(tx, fried, product(croquette));
    const starters = (await createSectionIn(tx, terraceRoot, { internalName: "Starters" })).id;
    const cold = (await createSectionIn(tx, starters, { internalName: "Cold" })).id;
    await addMember(tx, cold, product(omelette));
    await addMember(tx, cold, product(croquette));

    for (const menuId of [tapas, terrace])
      for (const [productId, variantId] of [
        [omelette, omeletteHalf],
        [croquette, croquetteHalf],
      ] as const) {
        const offer = await offerOf(tx, menuId, productId);
        await setMenuVariantPrice(tx, offer, variantId, "3.00", menuId);
      }
    await addShortcut(tx, tapas, product(croquette));
    await addShortcut(tx, tapas, product(omelette));
    await addShortcut(tx, tapas, section(fried));
    return {
      tapasFolder,
      tapas,
      terrace,
      tapasRoot,
      fried,
      starters,
      cold,
      omelette,
      croquette,
      omeletteHalf,
      croquetteHalf,
    };
  });
}

type Removal = Awaited<ReturnType<typeof removalFixture>>;

/** Bread, with no variants, in the Tapas folder, on Tapas' top level and Terrace's Cold list, with
 * a menu price of 5.00 on both: the case where the product's own menu price must be reset. */
async function pricedBread(r: Removal): Promise<string> {
  const bread = await app(async (tx) => {
    const id = (
      await createProduct(tx, {
        categoryId: r.tapasFolder,
        name: "Bread",
        pricingUnit: "each",
        unitPrice: "4.00",
        allergens: {},
      })
    ).id;
    await addMember(tx, (await readMenuStructure(tx, r.tapas)).rootSectionId, product(id));
    await addMember(tx, r.cold, product(id));
    for (const menuId of [r.tapas, r.terrace])
      await updateMenuItem(tx, menuId, await offerOf(tx, menuId, id), { grossPrice: "5.00" });
    return id;
  });
  for (const menuId of [r.tapas, r.terrace])
    expect(await offerSettings(menuId, bread)).toEqual({ grossPrice: 500, variantPrices: 0 });
  return bread;
}

async function publish(menuId: string) {
  const { hash } = await app((tx) => previewMenu(tx, menuId));
  await app((tx) => publishMenu(tx, menuId, hash, "person-1"));
}

async function states(menuIds: readonly string[]) {
  const status = await app((tx) => menuStatus(tx, menuIds));
  return menuIds.map((menuId) => status.get(menuId)!.state);
}

async function memberRowsNaming(productId: string) {
  return fx.db.select().from(sectionMembers).where(eq(sectionMembers.productId, productId));
}

async function listProducts(sectionId: string) {
  const rows = await fx.db
    .select()
    .from(sectionMembers)
    .where(eq(sectionMembers.sectionId, sectionId));
  return rows
    .sort((a, b) => a.position - b.position)
    .map((row) => ({ position: row.position, productId: row.productId }));
}

/** The product's price row on the menu and how many variant price rows hang off it. */
async function offerSettings(menuId: string, productId: string) {
  const [row] = await fx.db
    .select({ id: menuItems.id, grossPrice: menuItems.grossPrice })
    .from(menuItems)
    .where(and(eq(menuItems.menuId, menuId), eq(menuItems.productId, productId)));
  const overrides = await fx.db
    .select()
    .from(menuItemVariantOverrides)
    .where(inArray(menuItemVariantOverrides.menuItemId, [row!.id]));
  return { grossPrice: row!.grossPrice, variantPrices: overrides.length };
}

async function expectOffEveryMenu(r: Removal, productId: string) {
  expect(await memberRowsNaming(productId)).toEqual([]);
  for (const menuId of [r.tapas, r.terrace])
    expect(await offerSettings(menuId, productId)).toEqual({ grossPrice: null, variantPrices: 0 });
}

async function expectStillOnEveryMenu(r: Removal, productId: string) {
  expect(await memberRowsNaming(productId)).toHaveLength(4);
  for (const menuId of [r.tapas, r.terrace])
    expect(await offerSettings(menuId, productId)).toEqual({ grossPrice: null, variantPrices: 1 });
}

describe("a product made Inactive comes off every menu", () => {
  it("updateProduct refuses a published product; historical removal clears every list and price while preserving its neighbour", async () => {
    const r = await removalFixture();
    const bread = await pricedBread(r);
    await publish(r.tapas);
    await publish(r.terrace);
    expect(await states([r.tapas, r.terrace])).toEqual(["current", "current"]);

    await expect(
      app((tx) => updateProduct(tx, r.omelette, { active: false })),
    ).rejects.toMatchObject({
      code: "product.on_live_menu",
      params: {
        products: [
          { id: r.omelette, name: "Omelette" },
          { id: r.omeletteHalf, name: "Half" },
        ],
        menus: expect.arrayContaining([
          { id: r.tapas, name: "Tapas" },
          { id: r.terrace, name: "Terrace" },
        ]),
      },
    });
    await app(async (tx) => {
      await tx
        .update(products)
        .set({ active: false })
        .where(inArray(products.id, [r.omelette, bread]));
      await takeOffMenus(tx, [r.omelette, bread]);
    });

    await expectOffEveryMenu(r, r.omelette);
    await expectOffEveryMenu(r, bread);
    expect(await states([r.tapas, r.terrace])).toEqual(["changed", "changed"]);
    await expectStillOnEveryMenu(r, r.croquette);
    expect(await listProducts(r.tapasRoot)).toEqual([
      { position: 0, productId: r.croquette },
      { position: 1, productId: null },
    ]);
    expect(await listProducts(r.fried)).toEqual([{ position: 0, productId: r.croquette }]);
    expect(await listProducts(r.cold)).toEqual([{ position: 0, productId: r.croquette }]);
  });

  it("refuses restoration and remains off every menu", async () => {
    const r = await removalFixture();
    const bread = await pricedBread(r);
    await app((tx) => updateProduct(tx, r.omelette, { active: false }));
    await app((tx) => updateProduct(tx, bread, { active: false }));
    await expect(
      app((tx) => updateProduct(tx, r.omelette, { active: true })),
    ).rejects.toMatchObject({ code: "product.deleted", params: { productId: r.omelette } });
    await expectOffEveryMenu(r, r.omelette);
    await expectOffEveryMenu(r, bread);
  });

  it("through deleteProducts", async () => {
    const r = await removalFixture();
    const bread = await pricedBread(r);
    await app((tx) => deleteProducts(tx, [r.omelette]));
    await app((tx) => deleteProducts(tx, [bread]));
    await expectOffEveryMenu(r, r.omelette);
    await expectOffEveryMenu(r, bread);
    await expectStillOnEveryMenu(r, r.croquette);
  });

  it("through the product editor's save with active false", async () => {
    const r = await removalFixture();
    const bread = await pricedBread(r);
    for (const productId of [r.omelette, bread])
      await app(async (tx) => {
        const value = await readProductEditor(tx, productId);
        await saveProductEditor(tx, productId, { ...value, active: false }, "en");
      });
    await expectOffEveryMenu(r, r.omelette);
    await expectOffEveryMenu(r, bread);
    await expectStillOnEveryMenu(r, r.croquette);
  });

  it("for every product one Disable of a product selection names", async () => {
    const r = await removalFixture();
    const bread = await pricedBread(r);
    await app((tx) =>
      deleteProductItems(
        tx,
        { productIds: [r.omelette, r.croquette, bread], categoryIds: [] },
        "delete",
      ),
    );
    await expectOffEveryMenu(r, r.omelette);
    await expectOffEveryMenu(r, bread);
    await expectOffEveryMenu(r, r.croquette);
    expect(await listProducts(r.tapasRoot)).toEqual([{ position: 0, productId: null }]);
  });

  it("for a product disabled beside a folder deleted with its contents moved up", async () => {
    const r = await removalFixture();
    const bread = await pricedBread(r);
    await app((tx) =>
      deleteProductItems(
        tx,
        { productIds: [r.omelette, bread], categoryIds: [r.tapasFolder] },
        "move_up",
      ),
    );
    await expectOffEveryMenu(r, r.omelette);
    await expectOffEveryMenu(r, bread);
    await expectStillOnEveryMenu(r, r.croquette);
  });

  it("for every product in a folder deleted with its contents", async () => {
    const r = await removalFixture();
    const bread = await pricedBread(r);
    await app((tx) =>
      deleteProductItems(tx, { productIds: [], categoryIds: [r.tapasFolder] }, "delete"),
    );
    await expectOffEveryMenu(r, r.omelette);
    await expectOffEveryMenu(r, bread);
    await expectOffEveryMenu(r, r.croquette);
  });

  it("refuses a published inclusion; historical removal clears its settings and changes both previews", async () => {
    const f = await menusFixture(fx.db);
    await publish(f.lunch);
    await publish(f.dinner);
    await expect(
      app((tx) => updateProduct(tx, f.lemonade, { active: false })),
    ).rejects.toMatchObject({
      code: "product.on_live_menu",
      params: {
        products: [
          { id: f.lemonade, name: "Lemonade" },
          { id: f.large, name: "Large" },
        ],
      },
    });
    await app(async (tx) => {
      await tx.update(products).set({ active: false }).where(eq(products.id, f.lemonade));
      await takeOffMenus(tx, [f.lemonade]);
    });
    expect(await memberRowsNaming(f.lemonade)).toEqual([]);
    const [lunchRow] = await fx.db
      .select({ grossPrice: menuItems.grossPrice })
      .from(menuItems)
      .where(and(eq(menuItems.menuId, f.lunch), eq(menuItems.productId, f.lemonade)));
    expect(lunchRow).toEqual({ grossPrice: null });
    expect(await states([f.lunch, f.dinner])).toEqual(["changed", "changed"]);
  });

  it("leaves a missing tile, named with the product's name, where its Device Home Page shortcut was", async () => {
    const r = await removalFixture();
    await app((tx) => updateProduct(tx, r.omelette, { active: false }));
    const home = await app((tx) => readMenuHome(tx, r.tapas));
    expect(home.shortcuts.map(({ position, ref }) => ({ position, ref }))).toEqual([
      { position: 0, ref: product(r.croquette) },
      { position: 1, ref: { kind: "missing", name: "Omelette" } },
      { position: 2, ref: section(r.fried) },
    ]);
  });
});

describe("takeOffMenus", () => {
  it("writes nothing for a product on no list, and every menu keeps its status", async () => {
    const r = await removalFixture();
    await publish(r.tapas);
    await publish(r.terrace);
    const loose = await app(
      async (tx) =>
        (
          await createProduct(tx, {
            categoryId: null,
            name: "Tomato soup",
            pricingUnit: "each",
            unitPrice: "4.00",
            allergens: {},
          })
        ).id,
    );
    const snapshot = async () => ({
      members: await fx.db.select().from(sectionMembers).orderBy(sectionMembers.id),
      offers: await fx.db.select().from(menuItems).orderBy(menuItems.id),
      variantPrices: await fx.db
        .select()
        .from(menuItemVariantOverrides)
        .orderBy(menuItemVariantOverrides.menuItemId, menuItemVariantOverrides.variantId),
    });
    const before = await snapshot();

    await app((tx) => takeOffMenus(tx, [loose]));

    expect(await snapshot()).toEqual(before);
    expect(await states([r.tapas, r.terrace])).toEqual(["current", "current"]);
  });
});

describe("an Inactive product cannot be added to a menu list", () => {
  async function inactive(): Promise<string> {
    return app(async (tx) => {
      const { id } = await createProduct(tx, {
        categoryId: null,
        name: "Tomato soup",
        pricingUnit: "each",
        unitPrice: "4.00",
        allergens: {},
      });
      await deleteProducts(tx, [id]);
      return id;
    });
  }

  it("by addProducts", async () => {
    const r = await removalFixture();
    const gazpacho = await inactive();
    expect(await codeOf(() => app((tx) => addProducts(tx, r.cold, [gazpacho])))).toBe(
      "menu_section.membership_invalid",
    );
    expect(await memberRowsNaming(gazpacho)).toEqual([]);
  });

  it("by addMember", async () => {
    const r = await removalFixture();
    const gazpacho = await inactive();
    expect(await codeOf(() => app((tx) => addMember(tx, r.cold, product(gazpacho))))).toBe(
      "menu_section.membership_invalid",
    );
    expect(await memberRowsNaming(gazpacho)).toEqual([]);
  });

  it("drops a replacement with an inactive dish on Save", async () => {
    const r = await removalFixture();
    const gazpacho = await inactive();
    const [held] = await fx.db
      .select({ id: sectionMembers.id })
      .from(sectionMembers)
      .where(and(eq(sectionMembers.sectionId, r.cold), eq(sectionMembers.productId, r.omelette)));
    const result = await app((tx) =>
      editStructure(tx, r.terrace, (rows) => {
        const cold = draftSection(draftSection(rows, r.starters).rows, r.cold);
        const index = cold.rows.findIndex((row) => row.id === held!.id);
        cold.rows[index] = { id: held!.id, kind: "product", productId: gazpacho };
      }),
    );
    expect(result.dropped).toContainEqual({ memberId: held!.id, reason: "deleted" });
    expect(await memberRowsNaming(gazpacho)).toEqual([]);
  });

  it("and one a list holds anyway, written past the refusing writers, is left out of the menu's offers and prices", async () => {
    const r = await removalFixture();
    const gazpacho = await inactive();
    await fx.db
      .insert(sectionMembers)
      .values({ sectionId: r.cold, position: 2, productId: gazpacho });
    await fx.db
      .insert(menuItems)
      .values({ menuId: r.terrace, productId: gazpacho, grossPrice: 450 });

    const offered = await app((tx) => listMenuOffers(tx, [r.terrace]));
    expect(offered.map((offer) => offer.productId)).toEqual([r.omelette, r.croquette]);
    const priced = await app((tx) => menuPrices(tx, r.terrace));
    expect(priced.map((row) => row.productId)).toEqual([r.omelette, r.croquette]);
  });
});

async function variantFixture() {
  const r = await removalFixture();
  const omeletteWhole = await app(async (tx) => {
    const [half] = await listProductVariants(tx, r.omelette);
    const whole = (
      await setProductVariants(
        tx,
        r.omelette,
        [
          half!,
          {
            name: "Whole",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "7.00",
            available: true,
          },
        ],
        "en",
      )
    )[1]!.id;
    for (const menuId of [r.tapas, r.terrace])
      await setMenuVariantPrice(tx, await offerOf(tx, menuId, r.omelette), whole, "6.00", menuId);
    return whole;
  });
  return { ...r, omeletteWhole };
}

type VariantRemoval = Awaited<ReturnType<typeof variantFixture>>;

/** The menus holding a price row for the variant, in menu-id order. */
async function menusPricing(variantId: string): Promise<string[]> {
  const rows = await fx.db
    .select({ menuId: menuItems.menuId })
    .from(menuItemVariantOverrides)
    .innerJoin(menuItems, eq(menuItems.id, menuItemVariantOverrides.menuItemId))
    .where(eq(menuItemVariantOverrides.variantId, variantId));
  return rows.map((row) => row.menuId).sort();
}

const bothMenus = (r: VariantRemoval) => [r.tapas, r.terrace].sort();

describe("a variant made Inactive loses its price on every menu", () => {
  const ways: [string, (r: VariantRemoval) => Promise<unknown>][] = [
    [
      "through its own editor save",
      (r) =>
        app(async (tx) => {
          const value = await readProductEditor(tx, r.omeletteHalf);
          await saveProductEditor(tx, r.omeletteHalf, { ...value, active: false }, "en");
        }),
    ],
    [
      "through its product's editor save sending it Inactive",
      (r) =>
        app(async (tx) => {
          const value = await readProductEditor(tx, r.omelette);
          const variants = value.variants.map((variant) =>
            variant.id === r.omeletteHalf ? { ...variant, active: false } : variant,
          );
          await saveProductEditor(tx, r.omelette, { ...value, variants }, "en");
        }),
    ],
    [
      "through setProductVariants leaving it out",
      (r) =>
        app(async (tx) => {
          const whole = (await listProductVariants(tx, r.omelette)).find(
            (variant) => variant.id === r.omeletteWhole,
          );
          await setProductVariants(tx, r.omelette, [whole!], "en");
        }),
    ],
  ];

  it.each(ways)(
    "%s refuses a published variant; historical removal clears its prices and preserves every sibling",
    async (_, makeInactive) => {
      const r = await variantFixture();
      expect(await menusPricing(r.omeletteHalf)).toEqual(bothMenus(r));
      await publish(r.tapas);
      await publish(r.terrace);
      expect(await states([r.tapas, r.terrace])).toEqual(["current", "current"]);

      await expect(makeInactive(r)).rejects.toMatchObject({
        code: "product.on_live_menu",
        params: { products: [{ id: r.omeletteHalf, name: "Half" }] },
      });
      expect(await menusPricing(r.omeletteHalf)).toEqual(bothMenus(r));
      await app(async (tx) => {
        await tx.update(products).set({ active: false }).where(eq(products.id, r.omeletteHalf));
        await menuRemoval.dropMenuPrices(tx, [r.omeletteHalf]);
      });

      expect(await menusPricing(r.omeletteHalf)).toEqual([]);
      expect(await menusPricing(r.omeletteWhole)).toEqual(bothMenus(r));
      expect(await menusPricing(r.croquetteHalf)).toEqual(bothMenus(r));
      expect(await memberRowsNaming(r.omelette)).toHaveLength(4);
      expect(await states([r.tapas, r.terrace])).toEqual(["changed", "changed"]);
    },
  );

  it("is left out of each menu's prices and refuses restoration without changing its siblings", async () => {
    const r = await variantFixture();
    const variantsPriced = async (menuId: string) =>
      (await app((tx) => menuPrices(tx, menuId)))
        .find((row) => row.productId === r.omelette)!
        .variants.map(({ variantId, price }) => ({ variantId, price }));
    const variantsOffered = async (menuId: string) =>
      (await app((tx) => listMenuOffers(tx, [menuId])))
        .find((offer) => offer.productId === r.omelette)!
        .variants.map(({ id, menuPrice }) => ({ id, menuPrice }));
    await app(async (tx) => {
      const whole = (await listProductVariants(tx, r.omelette)).find(
        (variant) => variant.id === r.omeletteWhole,
      );
      await setProductVariants(tx, r.omelette, [whole!], "en");
    });
    for (const menuId of [r.tapas, r.terrace]) {
      expect(await variantsPriced(menuId)).toEqual([{ variantId: r.omeletteWhole, price: "6.00" }]);
      expect(await variantsOffered(menuId)).toEqual([{ id: r.omeletteWhole, menuPrice: "6.00" }]);
    }

    await expect(
      app(async (tx) => {
        const variants = await listProductVariants(tx, r.omelette);
        await setProductVariants(
          tx,
          r.omelette,
          variants.map((variant) => ({ ...variant, active: true })),
          "en",
        );
      }),
    ).rejects.toMatchObject({ code: "product.deleted", params: { productId: r.omeletteHalf } });

    for (const menuId of [r.tapas, r.terrace]) {
      expect(await variantsPriced(menuId)).toEqual([{ variantId: r.omeletteWhole, price: "6.00" }]);
      expect(await variantsOffered(menuId)).toEqual([{ id: r.omeletteWhole, menuPrice: "6.00" }]);
    }
  });

  it("cannot be given a menu price by setMenuVariantPrice", async () => {
    const r = await variantFixture();
    await app((tx) => updateProduct(tx, r.omeletteHalf, { active: false }));
    const offer = await app((tx) => offerOf(tx, r.tapas, r.omelette));
    expect(
      await codeOf(() =>
        app((tx) => setMenuVariantPrice(tx, offer, r.omeletteHalf, "3.20", r.tapas)),
      ),
    ).toBe("product.variant_not_found");
    expect(await menusPricing(r.omeletteHalf)).toEqual([]);
  });
});

describe("saving a product or variant that was Inactive already", () => {
  it("runs no removal, where saving an Active one Inactive runs the one its kind needs", async () => {
    const r = await variantFixture();
    const lists = vi.spyOn(menuRemoval, "takeOffMenus");
    const prices = vi.spyOn(menuRemoval, "dropMenuPrices");
    try {
      const editorSave = (id: string) =>
        app(async (tx) => {
          const value = await readProductEditor(tx, id);
          await saveProductEditor(tx, id, { ...value, active: false }, "en");
        });
      const keepOnlyWhole = () =>
        app(async (tx) => {
          const whole = (await listProductVariants(tx, r.omelette)).find(
            (variant) => variant.id === r.omeletteWhole,
          );
          await setProductVariants(tx, r.omelette, [whole!], "en");
        });

      await editorSave(r.croquette);
      await expect(editorSave(r.croquetteHalf)).rejects.toMatchObject({
        code: "product.deleted",
        params: { productId: r.croquetteHalf },
      });
      await keepOnlyWhole();
      expect(lists.mock.calls.map(([, ids]) => ids)).toEqual([[r.croquette]]);
      expect(prices.mock.calls.map(([, ids]) => ids)).toEqual([
        [r.croquetteHalf],
        [r.omeletteHalf],
      ]);

      lists.mockClear();
      prices.mockClear();
      await expect(editorSave(r.croquette)).rejects.toMatchObject({
        code: "product.deleted",
        params: { productId: r.croquette },
      });
      await expect(
        app((tx) => updateProduct(tx, r.croquette, { active: false })),
      ).rejects.toMatchObject({ code: "product.deleted", params: { productId: r.croquette } });
      await expect(editorSave(r.croquetteHalf)).rejects.toMatchObject({
        code: "product.deleted",
        params: { productId: r.croquetteHalf },
      });
      await expect(
        app((tx) => updateProduct(tx, r.croquetteHalf, { active: false })),
      ).rejects.toMatchObject({ code: "product.deleted", params: { productId: r.croquetteHalf } });
      await keepOnlyWhole();
      expect(lists).not.toHaveBeenCalled();
      expect(prices).not.toHaveBeenCalled();
    } finally {
      lists.mockRestore();
      prices.mockRestore();
    }
  });
});

describe("menusHolding", () => {
  it("counts each active menu whose structure reaches the products once, an including menu too, and a variant by its product", async () => {
    const f = await menusFixture(fx.db);
    const count = (ids: string[]) => app((tx) => menusHolding(tx, ids));
    // Lemonade sits in the Drinks menu's root, which Lunch and Dinner both include.
    expect(await count([f.lemonade])).toBe(3);
    expect(await count([f.large])).toBe(3);
    expect(await count([f.lemonade, f.lager, f.large])).toBe(3);
    expect(await count([f.burger])).toBe(1);
    expect(await count([f.soup, f.burger])).toBe(2);
    expect(await count([f.extraLemon])).toBe(0);
    expect(await count([])).toBe(0);

    await app((tx) => deactivateMenu(tx, f.dinner));
    expect(await count([f.lemonade])).toBe(2);
    expect(await count([f.burger])).toBe(0);
  });

  it("does not count a menu whose Device Home Page alone holds the product", async () => {
    const r = await removalFixture();
    const gazpacho = await app(async (tx) => {
      const id = (
        await createProduct(tx, {
          categoryId: null,
          name: "Tomato soup",
          pricingUnit: "each",
          unitPrice: "4.00",
          allergens: {},
        })
      ).id;
      await tx.insert(sectionMembers).values({
        id: crypto.randomUUID(),
        sectionId: (await readMenuHome(tx, r.tapas)).homeSectionId,
        position: 9,
        productId: id,
      });
      return id;
    });
    expect(await app((tx) => menusHolding(tx, [gazpacho]))).toBe(0);
    expect(await app((tx) => menusHolding(tx, [r.omelette, gazpacho]))).toBe(2);
  });
});
