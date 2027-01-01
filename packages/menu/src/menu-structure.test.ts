import { editStructure, removeDraftSection } from "../test/menu-structure-fixture.js";
import { storedMenuParts } from "../test/menu-parts.js";
import { createIncludedMenu as createSection } from "../test/included-menu.js";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  menus,
  menuItems,
  menuItemVariantOverrides,
  sections,
  setMenuVariantExclusions,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { seedLegacySellingUnits, useMenuDb } from "../test/fixtures.js";
import { deleteProducts } from "./delete.js";
import {
  addProductToMenu,
  createMenu,
  createProduct,
  deactivateMenu,
  listMenuOffers,
  listMenus,
  menuPrices,
  updateMenuDetails,
  updateMenuItem,
  updateProduct,
} from "./operations.js";
import { createExtraList } from "./extras.js";
import { addSetMenuDishes } from "./set-menus.js";
import { writeProductModifiers } from "./product-modifiers.js";
import * as menuStructure from "./menu-structure.js";
import * as sectionGraph from "./section-graph.js";
import { readMenuStructure, syncMenuOffers } from "./menu-structure.js";
import { createCategory } from "./categories.js";
import { SECTION_NAME, addMember, createSectionIn, removeMember } from "./sections.js";
import { setProductVariants } from "./variants.js";
import { saveMenuStructure } from "./menu-structure-save.js";
import type { MemberRef } from "@waitron/shared";
import { writeMenuVariantPrices } from "../test/menu-variant-prices.js";

// A menu's structure and the settings rows it keeps in step with it.
const fx = useMenuDb();
const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(fx.db, fn);

const product = (productId: string) => ({ kind: "product", productId }) as const;
const section = (sectionId: string) => ({ kind: "section", sectionId }) as const;

function stripPresentation(node: import("./menu-structure.js").MenuStructureNode): object {
  return {
    memberId: node.memberId,
    ref: node.ref,
    ...(node.children === undefined ? {} : { children: node.children.map(stripPresentation) }),
  };
}
interface Fixture {
  lunch: string;
  dinner: string;
  lunchRoot: string;
  dinnerRoot: string;
  lemonade: string;
  /** A variant of lemonade. */
  large: string;
  water: string;
  burger: string;
  juice: string;
  drinks: string;
  favourites: string;
}

async function fixture(): Promise<Fixture> {
  await seedTaxpayer(fx.db);
  await seedVenueSettings(fx.db);
  await seedLegacySellingUnits(fx.db);
  return app(async (tx) => {
    const lunch = await createMenu(tx, { name: "Lunch menu" });
    const dinner = await createMenu(tx, { name: "Dinner menu" });
    // Three different names per product, so a read of the wrong one cannot pass by accident.
    const make = async (name: string, unitPrice: string) =>
      (
        await createProduct(tx, {
          categoryId: null,
          name: `${name} (staff)`,
          customerName: { en: `${name} (customer)` },
          kitchenName: `${name} (kitchen)`,
          pricingUnit: "each",
          unitPrice,
        })
      ).id;
    const lemonade = await make("Lemonade", "3.00");
    const [large] = await setProductVariants(
      tx,
      lemonade,
      [
        {
          name: "Large",
          customerName: null,
          kitchenName: null,
          image: null,
          unitPrice: "3.50",
          available: true,
        },
      ],
      "en",
    );
    return {
      lunch: lunch.id,
      dinner: dinner.id,
      lunchRoot: (await readMenuStructure(tx, lunch.id)).rootSectionId,
      dinnerRoot: (await readMenuStructure(tx, dinner.id)).rootSectionId,
      lemonade,
      large: large!.id,
      water: await make("Water", "2.00"),
      burger: await make("Burger", "12.00"),
      juice: await make("Juice", "2.75"),
      drinks: (await createSection(tx, { internalName: "Drinks" })).id,
      favourites: (await createSection(tx, { internalName: "Favourites" })).id,
    };
  });
}

/** The member of `sectionId` holding `ref`. */
async function memberHolding(
  sectionId: string,
  ref: Extract<MemberRef, { kind: "product" | "section" }>,
): Promise<string> {
  const { rows } = await fx.db.execute<{ id: string }>(sql`
    select id from section_members where section_id = ${sectionId}
      and ${ref.kind === "product" ? sql`product_id = ${ref.productId}` : sql`child_section_id = ${ref.sectionId}`}`);
  return rows[0]!.id;
}

async function menuItemRow(tx: Transaction, menuId: string, productId: string) {
  const [row] = await tx
    .select()
    .from(menuItems)
    .where(and(eq(menuItems.menuId, menuId), eq(menuItems.productId, productId)));
  return row;
}

/** What a menu says about one product beyond reaching it. */
async function settingsOf(tx: Transaction, menuId: string, productId: string) {
  const row = (await menuItemRow(tx, menuId, productId))!;
  const variantOverrides = await tx
    .select({
      variantId: menuItemVariantOverrides.variantId,
      price: menuItemVariantOverrides.price,
    })
    .from(menuItemVariantOverrides)
    .where(eq(menuItemVariantOverrides.menuItemId, row.id));
  return {
    id: row.id,
    grossPrice: row.grossPrice,
    variantOverrides,
  };
}

const offerNames = async (menuId: string) =>
  (await app((tx) => listMenuOffers(tx, [menuId]))).map((offer) => offer.name);

describe("creating a menu", () => {
  it("makes a root and a Home section the menu owns, with shortcuts shown first", async () => {
    await seedTaxpayer(fx.db);
    const menu = await app((tx) => createMenu(tx, { name: "Lunch menu" }));
    const owned = await app((tx) =>
      tx
        .select({ id: sections.id, role: sections.role, internalName: SECTION_NAME })
        .from(sections)
        .innerJoin(menus, eq(menus.id, sections.ownerMenuId))
        .where(eq(sections.ownerMenuId, menu.id)),
    );
    const [details] = await app((tx) => storedMenuParts(tx, menu.id));
    const root = owned.find((row) => row.role === "menu_root")!;
    const layout = owned.find((row) => row.role === "home_layout")!;
    expect(owned).toHaveLength(2);
    expect(root.internalName).toBe("Lunch menu");
    expect(details).toEqual({
      menuId: menu.id,
      rootSectionId: root.id,
      homeSectionId: layout.id,
      homeOrder: "home_first",
    });
    expect(await app((tx) => readMenuStructure(tx, menu.id))).toEqual({
      rootSectionId: root.id,
      root: {
        id: root.id,
        internalName: "Lunch menu",
        names: {},
        image: null,
        color: null,
        members: [],
      },
      nodes: [],
      includable: [],
      includedBy: [],
      placeableSetMenus: [],
    });
  });

  it("keeps the root's internal name the menu's name when the menu is renamed", async () => {
    await seedTaxpayer(fx.db);
    const menu = await app((tx) => createMenu(tx, { name: "Lunch menu" }));
    await app((tx) => updateMenuDetails(tx, menu.id, { name: "Weekday lunch" }));
    const { rootSectionId } = await app((tx) => readMenuStructure(tx, menu.id));
    const [root] = await app((tx) =>
      tx
        .select({ internalName: SECTION_NAME })
        .from(sections)
        .innerJoin(menus, eq(menus.id, sections.ownerMenuId))
        .where(eq(sections.id, rootSectionId)),
    );
    expect(root).toEqual({ internalName: "Weekday lunch" });
  });

  it("reads saved menu presentation back when reopening its details", async () => {
    await seedTaxpayer(fx.db);
    const menu = await app((tx) =>
      createMenu(tx, {
        name: "Lunch menu",
        names: { en: "Lunch", es: "Almuerzo" },
        color: "orange",
      }),
    );
    const before = await app((tx) => readMenuStructure(tx, menu.id));
    expect(before.root).toMatchObject({
      internalName: "Lunch menu",
      names: { en: "Lunch", es: "Almuerzo" },
      image: null,
      color: "orange",
    });
    await app((tx) =>
      updateMenuDetails(tx, menu.id, {
        name: "Weekday lunch",
        names: before.root.names,
        image: before.root.image,
        color: before.root.color,
      }),
    );
    expect((await app((tx) => readMenuStructure(tx, menu.id))).root).toEqual({
      ...before.root,
      internalName: "Weekday lunch",
    });
  });

  it("refuses the structure of a menu that does not exist", async () => {
    await seedTaxpayer(fx.db);
    await expect(app((tx) => readMenuStructure(tx, crypto.randomUUID()))).rejects.toMatchObject({
      code: "menu.not_found",
    });
  });
});

describe("a menu offers what its structure reaches", () => {
  it("offers an included menu's products in order on every menu using it", async () => {
    const f = await fixture();
    await app(async (tx) => {
      await addMember(tx, f.drinks, product(f.lemonade));
      await addMember(tx, f.drinks, product(f.water));
      await addMember(tx, f.lunchRoot, section(f.drinks));
    });
    const lunchOffers = await app((tx) => listMenuOffers(tx, [f.lunch]));
    expect(lunchOffers.map((offer) => [offer.productId, offer.placements])).toEqual([
      [f.lemonade, [[f.drinks]]],
      [f.water, [[f.drinks]]],
    ]);
    const rows = await app((tx) =>
      tx.select({ id: menuItems.id }).from(menuItems).where(eq(menuItems.menuId, f.lunch)),
    );
    expect(rows.map((row) => row.id).sort()).toEqual(lunchOffers.map((offer) => offer.id).sort());

    await app((tx) => addMember(tx, f.dinnerRoot, section(f.drinks)));
    await app((tx) => addMember(tx, f.drinks, product(f.juice)));
    for (const menuId of [f.lunch, f.dinner]) {
      const offers = await app((tx) => listMenuOffers(tx, [menuId]));
      expect(offers.map((offer) => offer.productId)).toEqual([f.lemonade, f.water, f.juice]);
      expect(offers[2]).toMatchObject({ grossPrice: null, unitPrice: "2.75" });
    }
  });

  it("writes every including menu's rows inside the transaction that changed the included menu", async () => {
    const f = await fixture();
    await app(async (tx) => {
      await addMember(tx, f.lunchRoot, section(f.drinks));
      await addMember(tx, f.dinnerRoot, section(f.drinks));
    });
    await app(async (tx) => {
      await addMember(tx, f.drinks, product(f.juice));
      // Read before the commit, in the writing transaction.
      expect(await menuItemRow(tx, f.lunch, f.juice)).toBeDefined();
      expect(await menuItemRow(tx, f.dinner, f.juice)).toBeDefined();
    });
  });

  it("reorders one menu's top level without moving another menu's", async () => {
    const f = await fixture();
    await app(async (tx) => {
      await addMember(tx, f.drinks, product(f.lemonade));
      for (const root of [f.lunchRoot, f.dinnerRoot]) {
        await addMember(tx, root, section(f.drinks));
        await addMember(tx, root, product(f.burger));
      }
    });
    await app((tx) => editStructure(tx, f.lunch, (rows) => rows.reverse()));
    expect(await offerNames(f.lunch)).toEqual(["Burger (staff)", "Lemonade (staff)"]);
    expect(await offerNames(f.dinner)).toEqual(["Lemonade (staff)", "Burger (staff)"]);
  });

  it("names every path a product is placed on, with [] for the top level", async () => {
    const f = await fixture();
    const beer = await app((tx) => createSection(tx, { internalName: "Beer" }));
    await app(async (tx) => {
      await addMember(tx, beer.id, product(f.lemonade));
      await addMember(tx, f.drinks, section(beer.id));
      await addMember(tx, f.favourites, product(f.lemonade));
      await addMember(tx, f.lunchRoot, section(f.favourites));
      await addMember(tx, f.lunchRoot, section(f.drinks));
      await addMember(tx, f.lunchRoot, product(f.lemonade));
    });
    const [offer] = await app((tx) => listMenuOffers(tx, [f.lunch]));
    expect(offer!.placements).toEqual([[f.favourites], [f.drinks, beer.id], []]);
    const structure = await app((tx) => readMenuStructure(tx, f.lunch));
    expect({
      rootSectionId: structure.rootSectionId,
      nodes: structure.nodes.map(stripPresentation),
    }).toEqual({
      rootSectionId: f.lunchRoot,
      nodes: [
        {
          memberId: expect.any(String),
          ref: section(f.favourites),
          children: [{ memberId: expect.any(String), ref: product(f.lemonade) }],
        },
        {
          memberId: expect.any(String),
          ref: section(f.drinks),
          children: [
            {
              memberId: expect.any(String),
              ref: section(beer.id),
              children: [{ memberId: expect.any(String), ref: product(f.lemonade) }],
            },
          ],
        },
        {
          memberId: await memberHolding(f.lunchRoot, product(f.lemonade)),
          ref: product(f.lemonade),
        },
      ],
    });
  });

  it("orders a product reached along several paths at the first place the structure reaches it", async () => {
    const f = await fixture();
    await app(async (tx) => {
      await addMember(tx, f.drinks, product(f.lemonade));
      await addMember(tx, f.drinks, product(f.water));
      await addMember(tx, f.favourites, product(f.juice));
      await addMember(tx, f.favourites, section(f.drinks));
      await addMember(tx, f.lunchRoot, product(f.water));
      await addMember(tx, f.lunchRoot, section(f.favourites));
      await addMember(tx, f.lunchRoot, section(f.drinks));
      await addMember(tx, f.lunchRoot, product(f.burger));
    });
    const offers = await app((tx) => listMenuOffers(tx, [f.lunch]));
    expect(offers.map((offer) => [offer.productId, offer.placements])).toEqual([
      [f.water, [[], [f.favourites, f.drinks], [f.drinks]]],
      [f.juice, [[f.favourites]]],
      [f.lemonade, [[f.favourites, f.drinks], [f.drinks]]],
      [f.burger, [[]]],
    ]);
  });

  it("orders several menus by name, each in its own structure's order", async () => {
    const f = await fixture();
    await app(async (tx) => {
      await addMember(tx, f.lunchRoot, product(f.water));
      await addMember(tx, f.lunchRoot, product(f.burger));
      await addMember(tx, f.dinnerRoot, product(f.burger));
      await addMember(tx, f.dinnerRoot, product(f.water));
    });
    const offers = await app((tx) => listMenuOffers(tx, [f.lunch, f.dinner]));
    expect(offers.map((offer) => [offer.menuName, offer.name])).toEqual([
      ["Dinner menu", "Burger (staff)"],
      ["Dinner menu", "Water (staff)"],
      ["Lunch menu", "Water (staff)"],
      ["Lunch menu", "Burger (staff)"],
    ]);
  });
});

describe("a product that leaves a menu starts fresh there", () => {
  /**
   * Review Focus 4: Lemonade under Favourites and Drinks on Lunch, with a Lunch price for its
   * Large variant. The product carries Ice extras. Dinner holds Lemonade at its top level with a
   * Large price of its own, which nothing below may touch. Juice, which has no variants, sits in
   * Drinks on Lunch at 2.50 and on Dinner's top level at 3.25: the product's own menu price.
   */
  async function lemonadeOnLunch() {
    const f = await fixture();
    const settings = await app(async (tx) => {
      await addMember(tx, f.favourites, product(f.lemonade));
      await addMember(tx, f.drinks, product(f.lemonade));
      await addMember(tx, f.drinks, product(f.water));
      await addMember(tx, f.drinks, product(f.juice));
      await addMember(tx, f.lunchRoot, section(f.favourites));
      await addMember(tx, f.lunchRoot, section(f.drinks));
      await addMember(tx, f.dinnerRoot, product(f.lemonade));
      await addMember(tx, f.dinnerRoot, product(f.juice));
      const lunchItem = (await menuItemRow(tx, f.lunch, f.lemonade))!;
      const dinnerItem = (await menuItemRow(tx, f.dinner, f.lemonade))!;
      await writeMenuVariantPrices(tx, lunchItem.id, [{ variantId: f.large, price: "3.00" }]);
      await writeMenuVariantPrices(tx, dinnerItem.id, [{ variantId: f.large, price: "3.25" }]);
      const juiceLunch = (await menuItemRow(tx, f.lunch, f.juice))!;
      const juiceDinner = (await menuItemRow(tx, f.dinner, f.juice))!;
      await updateMenuItem(tx, f.lunch, juiceLunch.id, { grossPrice: "2.50" });
      await updateMenuItem(tx, f.dinner, juiceDinner.id, { grossPrice: "3.25" });
      const ice = await createExtraList(tx, { name: "Ice", items: [{ productId: f.water }] }, "en");
      await writeProductModifiers(tx, f.lemonade, [{ kind: "extras", id: ice.id }]);

      return {
        lunch: await settingsOf(tx, f.lunch, f.lemonade),
        dinner: await settingsOf(tx, f.dinner, f.lemonade),
        juice: {
          lunch: await settingsOf(tx, f.lunch, f.juice),
          dinner: await settingsOf(tx, f.dinner, f.juice),
        },
      };
    });
    expect(settings.lunch).toMatchObject({
      variantOverrides: [{ variantId: f.large, price: 300 }],
    });
    expect(settings.juice.lunch).toMatchObject({ grossPrice: 250 });
    return { f, settings };
  }

  /** Juice's Lunch price is gone, on the SAME row; Dinner's is untouched; and adding Juice back
   * offers the product's own price. */
  async function expectJuiceFresh(
    f: Fixture,
    before: Awaited<ReturnType<typeof lemonadeOnLunch>>["settings"],
  ) {
    const after = await app(async (tx) => ({
      lunch: await settingsOf(tx, f.lunch, f.juice),
      dinner: await settingsOf(tx, f.dinner, f.juice),
    }));
    expect(after.lunch).toEqual({
      id: before.juice.lunch.id,
      grossPrice: null,
      variantOverrides: [],
    });
    expect(after.dinner).toEqual(before.juice.dinner);
    await app((tx) => addMember(tx, f.lunchRoot, product(f.juice)));
    const offer = (await app((tx) => listMenuOffers(tx, [f.lunch]))).find(
      (candidate) => candidate.productId === f.juice,
    )!;
    expect(offer).toMatchObject({ id: before.juice.lunch.id, grossPrice: null, unitPrice: "2.75" });
  }

  const removeFromFavourites = async (f: Fixture) => {
    const held = await memberHolding(f.favourites, product(f.lemonade));
    await app((tx) => removeMember(tx, f.favourites, held));
  };

  /** Everything Lunch said is gone, on the SAME row; Dinner's own price is untouched; and adding
   * Lemonade back offers the product's own prices. */
  async function expectFresh(
    f: Fixture,
    before: Awaited<ReturnType<typeof lemonadeOnLunch>>["settings"],
  ) {
    const after = await app(async (tx) => ({
      lunch: await settingsOf(tx, f.lunch, f.lemonade),
      dinner: await settingsOf(tx, f.dinner, f.lemonade),
    }));
    expect(after.lunch).toEqual({
      id: before.lunch.id,
      grossPrice: null,
      variantOverrides: [],
    });
    expect(after.dinner).toEqual(before.dinner);
    await app((tx) => addMember(tx, f.lunchRoot, product(f.lemonade)));
    const offer = (await app((tx) => listMenuOffers(tx, [f.lunch]))).find(
      (candidate) => candidate.productId === f.lemonade,
    )!;
    expect(offer).toMatchObject({ id: before.lunch.id, grossPrice: null, unitPrice: "3.00" });
    expect(offer.variants).toEqual([
      expect.objectContaining({ id: f.large, menuPrice: null, unitPrice: "3.50" }),
    ]);
    expect(offer.offeredModifiers).toMatchObject([
      { kind: "extras", name: "Ice", items: [{ productId: f.water }] },
    ]);
  }

  it("keeps everything while another path still reaches the product", async () => {
    const { f, settings } = await lemonadeOnLunch();
    await removeFromFavourites(f);
    expect(await app((tx) => settingsOf(tx, f.lunch, f.lemonade))).toEqual(settings.lunch);
    const [offer] = await app((tx) => listMenuOffers(tx, [f.lunch]));
    expect(offer).toMatchObject({ productId: f.lemonade, variants: [{ menuPrice: "3.00" }] });
  });

  it("resets when it is removed from the last list holding it", async () => {
    const { f, settings } = await lemonadeOnLunch();
    await removeFromFavourites(f);
    const held = await memberHolding(f.drinks, product(f.lemonade));
    await app((tx) => removeMember(tx, f.drinks, held));
    const juice = await memberHolding(f.drinks, product(f.juice));
    await app((tx) => removeMember(tx, f.drinks, juice));
    await expectFresh(f, settings);
    await expectJuiceFresh(f, settings);
  });

  it("resets when the last section reaching it is removed from the menu", async () => {
    const { f, settings } = await lemonadeOnLunch();
    await removeFromFavourites(f);
    const held = await memberHolding(f.lunchRoot, section(f.drinks));
    await app((tx) => removeMember(tx, f.lunchRoot, held));
    await expectFresh(f, settings);
    await expectJuiceFresh(f, settings);
  });

  it("resets when the last section reaching it is deleted", async () => {
    const { f, settings } = await lemonadeOnLunch();
    await removeFromFavourites(f);
    await app(async (tx) => {
      const child = await createSectionIn(tx, f.drinks, { internalName: "Owned drinks" });
      await addMember(tx, child.id, product(f.lemonade));
      await removeMember(tx, f.drinks, await memberHolding(f.drinks, product(f.lemonade)));
      await removeDraftSection(
        tx,
        (await sectionGraph.loadSectionGraph(tx)).ownerMenu(child.id)!,
        child.id,
      );
    });
    await expectFresh(f, settings);
  });

  it("resets when the other section is deleted after it left this one", async () => {
    const { f, settings } = await lemonadeOnLunch();
    const held = await memberHolding(f.drinks, product(f.lemonade));
    await app((tx) => removeMember(tx, f.drinks, held));
    expect(await app((tx) => settingsOf(tx, f.lunch, f.lemonade))).toEqual(settings.lunch);
    await app(async (tx) => {
      const child = await createSectionIn(tx, f.favourites, { internalName: "Owned favourites" });
      await addMember(tx, child.id, product(f.lemonade));
      await removeMember(tx, f.favourites, await memberHolding(f.favourites, product(f.lemonade)));
      await removeDraftSection(
        tx,
        (await sectionGraph.loadSectionGraph(tx)).ownerMenu(child.id)!,
        child.id,
      );
    });
    await expectFresh(f, settings);
  });

  it("resets when a nested section was the last path to it", async () => {
    const { f, settings } = await lemonadeOnLunch();
    await removeFromFavourites(f);
    const soft = await app((tx) => createSection(tx, { internalName: "Soft drinks" }));
    await app(async (tx) => {
      await addMember(tx, soft.id, product(f.lemonade));
      await addMember(tx, f.drinks, section(soft.id));
      await removeMember(tx, f.drinks, await memberHolding(f.drinks, product(f.lemonade)));
    });
    expect(await app((tx) => settingsOf(tx, f.lunch, f.lemonade))).toEqual(settings.lunch);
    const nested = await memberHolding(f.drinks, section(soft.id));
    await app((tx) => removeMember(tx, f.drinks, nested));
    await expectFresh(f, settings);
  });

  it("takes a product made inactive off every list and resets its settings on each menu, and refusing restoration puts it back on none", async () => {
    const { f, settings } = await lemonadeOnLunch();
    await app((tx) => updateProduct(tx, f.lemonade, { active: false }));
    await app((tx) => updateProduct(tx, f.juice, { active: false }));
    expect(await offerNames(f.lunch)).toEqual(["Water (staff)"]);
    await expect(
      app((tx) => updateProduct(tx, f.lemonade, { active: true })),
    ).rejects.toMatchObject({ code: "product.deleted", params: { productId: f.lemonade } });
    expect(await offerNames(f.lunch)).toEqual(["Water (staff)"]);
    expect(await offerNames(f.dinner)).toEqual([]);
    const { rows } = await fx.db.execute<{ id: string }>(
      sql`select id from section_members where product_id = ${f.lemonade}`,
    );
    expect(rows).toEqual([]);
    const after = await app(async (tx) => ({
      lunch: await settingsOf(tx, f.lunch, f.lemonade),
      dinner: await settingsOf(tx, f.dinner, f.lemonade),
    }));
    expect(after).toEqual({
      lunch: { id: settings.lunch.id, grossPrice: null, variantOverrides: [] },
      dinner: { id: settings.dinner.id, grossPrice: null, variantOverrides: [] },
    });
    expect(
      await app(async (tx) => ({
        lunch: await settingsOf(tx, f.lunch, f.juice),
        dinner: await settingsOf(tx, f.dinner, f.juice),
      })),
    ).toEqual({
      lunch: { id: settings.juice.lunch.id, grossPrice: null, variantOverrides: [] },
      dinner: { id: settings.juice.dinner.id, grossPrice: null, variantOverrides: [] },
    });
  });

  it("keeps the overrides when another included menu takes its place in one step", async () => {
    const f = await fixture();
    const before = await app(async (tx) => {
      await addMember(tx, f.drinks, product(f.lemonade));
      await addMember(tx, f.drinks, product(f.juice));
      await addMember(tx, f.lunchRoot, product(f.burger));
      await addMember(tx, f.lunchRoot, section(f.drinks));
      const item = (await menuItemRow(tx, f.lunch, f.lemonade))!;
      await writeMenuVariantPrices(tx, item.id, [{ variantId: f.large, price: "3.00" }]);
      const juice = (await menuItemRow(tx, f.lunch, f.juice))!;
      await updateMenuItem(tx, f.lunch, juice.id, { grossPrice: "2.50" });
      return settingsOf(tx, f.lunch, f.lemonade);
    });
    const drinksMember = await memberHolding(f.lunchRoot, section(f.drinks));
    const copy = await app(async (tx) => {
      const copy = await createSection(tx, { internalName: "Lunch drinks" });
      await addMember(tx, copy.id, product(f.lemonade));
      await addMember(tx, copy.id, product(f.juice));
      await editStructure(tx, f.lunch, (rows) => {
        const inclusion = rows.find((row) => row.id === drinksMember);
        if (inclusion?.kind !== "include") throw new Error("Missing drinks");
        inclusion.menuId = copy.ownerMenuId;
      });
      return copy;
    });
    expect(await app((tx) => settingsOf(tx, f.lunch, f.lemonade))).toEqual(before);
    expect(await app((tx) => settingsOf(tx, f.lunch, f.juice))).toMatchObject({ grossPrice: 250 });
    const structure = await app((tx) => readMenuStructure(tx, f.lunch));
    expect(structure.nodes.map((node) => node.ref)).toEqual([product(f.burger), section(copy.id)]);
    const [, offer] = await app((tx) => listMenuOffers(tx, [f.lunch]));
    expect(offer).toMatchObject({ productId: f.lemonade, placements: [[copy.id]] });
  });

  it("resets the overrides when the same swap is made as a removal and an add in two transactions", async () => {
    const f = await fixture();
    await app(async (tx) => {
      await addMember(tx, f.drinks, product(f.lemonade));
      await addMember(tx, f.drinks, product(f.juice));
      await addMember(tx, f.lunchRoot, section(f.drinks));
      const item = (await menuItemRow(tx, f.lunch, f.lemonade))!;
      await writeMenuVariantPrices(tx, item.id, [{ variantId: f.large, price: "3.00" }]);
      const juice = (await menuItemRow(tx, f.lunch, f.juice))!;
      await updateMenuItem(tx, f.lunch, juice.id, { grossPrice: "2.50" });
    });
    const copy = await app(async (tx) => {
      const copy = await createSection(tx, { internalName: "Lunch drinks" });
      await addMember(tx, copy.id, product(f.lemonade));
      await addMember(tx, copy.id, product(f.juice));
      return copy;
    });
    const drinksMember = await memberHolding(f.lunchRoot, section(f.drinks));
    await app((tx) => removeMember(tx, f.lunchRoot, drinksMember));
    await app((tx) => addMember(tx, f.lunchRoot, section(copy.id)));
    expect(await app((tx) => settingsOf(tx, f.lunch, f.lemonade))).toMatchObject({
      grossPrice: null,
      variantOverrides: [],
    });
    expect(await app((tx) => settingsOf(tx, f.lunch, f.juice))).toMatchObject({ grossPrice: null });
  });
});

describe("a menu's settings for a product it no longer reaches", () => {
  it("refuses a setting for a product the menu no longer reaches", async () => {
    const f = await fixture();
    await app((tx) => addMember(tx, f.lunchRoot, product(f.lemonade)));
    const item = (await app((tx) => menuItemRow(tx, f.lunch, f.lemonade)))!;
    const held = await memberHolding(f.lunchRoot, product(f.lemonade));
    await app((tx) => removeMember(tx, f.lunchRoot, held));
    for (const write of [
      (tx: Transaction): Promise<unknown> =>
        updateMenuItem(tx, f.lunch, item.id, { grossPrice: "1.00" }),
      (tx: Transaction) => updateMenuItem(tx, f.dinner, item.id, { grossPrice: "1.00" }),
    ])
      await expect(app(write)).rejects.toMatchObject({ code: "menu_item.not_found" });
    const price = { productId: f.lemonade, variantId: f.large };
    expect(
      await app((tx) =>
        saveMenuStructure(tx, f.lunch, { rows: [], prices: [{ ...price, price: "1.00" }] }),
      ),
    ).toEqual({ dropped: [{ ...price, reason: "unreachable" }] });
    expect(await app((tx) => settingsOf(tx, f.lunch, f.lemonade))).toMatchObject({
      grossPrice: null,
      variantOverrides: [],
    });
  });
});

describe("putting a product on a menu's top level", () => {
  it("adds it to the root with an optional menu price, and refuses what cannot be offered", async () => {
    const f = await fixture();
    const item = await app((tx) =>
      addProductToMenu(tx, { menuId: f.lunch, productId: f.water, grossPrice: "2.50" }),
    );
    expect(item).toEqual({
      id: item.id,
      menuId: f.lunch,
      productId: f.water,
      grossPrice: "2.50",
    });
    const blank = await app((tx) =>
      addProductToMenu(tx, { menuId: f.lunch, productId: f.lemonade }),
    );
    expect(blank.grossPrice).toBeNull();
    expect(
      (await app((tx) => readMenuStructure(tx, f.lunch))).nodes.map((node) => node.ref),
    ).toEqual([product(f.water), product(f.lemonade)]);
    for (const [input, code] of [
      [{ menuId: crypto.randomUUID(), productId: f.lemonade }, "menu.not_found"],
      [{ menuId: f.lunch, productId: crypto.randomUUID() }, "product.not_found"],
      [{ menuId: f.lunch, productId: f.large }, "menu_item.variant_not_allowed"],
      [{ menuId: f.lunch, productId: f.lemonade }, "menu_section.member_duplicate"],
    ] as const)
      await expect(app((tx) => addProductToMenu(tx, input))).rejects.toMatchObject({ code });
  });
});

describe("syncing menus that have no structure", () => {
  it("does nothing for no menus, or a menu with no details row", async () => {
    await seedTaxpayer(fx.db);
    await app((tx) => syncMenuOffers(tx, []));
    await app((tx) => syncMenuOffers(tx, [crypto.randomUUID()]));
    expect(await app((tx) => tx.select().from(menuItems))).toEqual([]);
  });
});

describe("a set menu's revision after a sync with no earlier graph", () => {
  const saved = new Date("2026-01-02T03:04:05.000Z");

  /** A set menu offering water, its revision put back to `saved`. */
  async function cleanSetMenu(f: Fixture): Promise<string> {
    return app(async (tx) => {
      const set = await createMenu(tx, {
        name: "Daily menu",
        kind: "set_menu",
        setPrice: "14.00",
      });
      await addSetMenuDishes(tx, set.id, [{ productId: f.water, excludedVariantIds: [] }]);
      await tx.update(menus).set({ updatedAt: saved }).where(eq(menus.id, set.id));
      return set.id;
    });
  }

  const revision = async (menuId: string) =>
    (await app((tx) => tx.select().from(menus).where(eq(menus.id, menuId))))[0]!.updatedAt;

  it("keeps the saved revision of a set menu the sync finds nothing to repair in", async () => {
    const f = await fixture();
    const set = await cleanSetMenu(f);
    await app((tx) =>
      tx.insert(menuItems).values({ menuId: set, productId: f.burger, grossPrice: null }),
    );
    await app((tx) => syncMenuOffers(tx, [set]));
    expect(await revision(set)).toEqual(saved);
  });

  it.each(["a price", "a variant price", "a variant exclusion"])(
    "moves the revision of a set menu whose leftover row held only %s",
    async (held) => {
      const f = await fixture();
      const set = await cleanSetMenu(f);
      await app(async (tx) => {
        const [row] = await tx
          .insert(menuItems)
          .values({
            menuId: set,
            productId: f.lemonade,
            grossPrice: held === "a price" ? 300 : null,
          })
          .returning({ id: menuItems.id });
        const menuItemId = row!.id;
        const variant = { menuItemId, productId: f.lemonade, variantId: f.large };
        if (held === "a variant price")
          await tx.insert(menuItemVariantOverrides).values({ ...variant, price: 300 });
        if (held === "a variant exclusion")
          await tx.insert(setMenuVariantExclusions).values(variant);
      });
      await app((tx) => syncMenuOffers(tx, [set]));
      expect(await revision(set)).not.toEqual(saved);
    },
  );

  it("moves the revision of a set menu missing a row for a dish it offers", async () => {
    const f = await fixture();
    const set = await cleanSetMenu(f);
    await app((tx) => tx.delete(menuItems).where(eq(menuItems.menuId, set)));
    await app((tx) => syncMenuOffers(tx, [set]));
    expect(await revision(set)).not.toEqual(saved);
  });
});

describe("which rows a sync resets", () => {
  /** A row Lunch does not reach that still holds a price and an override, written past the
   * settings writes' reachability check. */
  async function strayRow(f: Fixture): Promise<string> {
    return app(async (tx) => {
      const [row] = await tx
        .insert(menuItems)
        .values({ menuId: f.lunch, productId: f.lemonade, grossPrice: 250 })
        .returning({ id: menuItems.id });
      await tx
        .insert(menuItemVariantOverrides)
        .values({ menuItemId: row!.id, productId: f.lemonade, variantId: f.large, price: 300 });
      return row!.id;
    });
  }

  it("resets every row the menu does not reach when no earlier graph is given", async () => {
    const f = await fixture();
    const stray = await strayRow(f);
    await app((tx) => syncMenuOffers(tx, [f.lunch]));
    const [row] = await app((tx) => tx.select().from(menuItems).where(eq(menuItems.id, stray)));
    expect(row).toMatchObject({ grossPrice: null });
    expect(
      await app((tx) =>
        tx
          .select()
          .from(menuItemVariantOverrides)
          .where(eq(menuItemVariantOverrides.menuItemId, stray)),
      ),
    ).toEqual([]);
  });

  it("resets only what a structure write took off the menu", async () => {
    const f = await fixture();
    const stray = await strayRow(f);
    await app((tx) => addMember(tx, f.lunchRoot, product(f.water)));
    const [row] = await app((tx) => tx.select().from(menuItems).where(eq(menuItems.id, stray)));
    expect(row).toMatchObject({ grossPrice: 250 });
    expect(
      await app((tx) =>
        tx
          .select({ price: menuItemVariantOverrides.price })
          .from(menuItemVariantOverrides)
          .where(eq(menuItemVariantOverrides.menuItemId, stray)),
      ),
    ).toEqual([{ price: 300 }]);
  });
});

describe("a menu's prices", () => {
  const itemOf = async (menuId: string, productId: string) =>
    (await app((tx) => menuItemRow(tx, menuId, productId)))!.id;

  it("lists each product the menu reaches once, with every path to it and none through a section it does not reach", async () => {
    const f = await fixture();
    const unrelated = await app((tx) => createSection(tx, { internalName: "Dinner drinks" }));
    await app(async (tx) => {
      await addMember(tx, f.favourites, product(f.lemonade));
      await addMember(tx, f.drinks, product(f.lemonade));
      await addMember(tx, unrelated.id, product(f.lemonade));
      await addMember(tx, unrelated.id, product(f.juice));
      await addMember(tx, f.lunchRoot, section(f.favourites));
      await addMember(tx, f.lunchRoot, section(f.drinks));
      await addMember(tx, f.lunchRoot, product(f.water));
      await addMember(tx, f.dinnerRoot, section(unrelated.id));
    });
    expect(
      (await app((tx) => menuPrices(tx, f.lunch))).map(({ combined, ...row }) => {
        void combined;
        return row;
      }),
    ).toEqual([
      {
        menuItemId: await itemOf(f.lunch, f.lemonade),
        productId: f.lemonade,
        name: "Lemonade (staff)",
        categoryId: null,
        placements: [[f.favourites], [f.drinks]],
        override: null,
        effectivePrice: "3.00",
        available: true,
        variants: [{ variantId: f.large, price: null, available: true }],
      },
      {
        menuItemId: await itemOf(f.lunch, f.water),
        productId: f.water,
        name: "Water (staff)",
        categoryId: null,
        placements: [[]],
        override: null,
        effectivePrice: "2.00",
        available: true,
        variants: [],
      },
    ]);
  });

  it("keeps an override equal to the product's price when that price changes, and a cleared one follows it", async () => {
    const f = await fixture();
    await app(async (tx) => {
      await addMember(tx, f.lunchRoot, product(f.juice));
      await addMember(tx, f.lunchRoot, product(f.water));
    });
    const juiceItem = await itemOf(f.lunch, f.juice);
    const waterItem = await itemOf(f.lunch, f.water);
    await app(async (tx) => {
      await updateMenuItem(tx, f.lunch, juiceItem, { grossPrice: "2.75" });
      await updateMenuItem(tx, f.lunch, waterItem, { grossPrice: "1.80" });
      await updateMenuItem(tx, f.lunch, waterItem, { grossPrice: null });
      await updateProduct(tx, f.juice, { unitPrice: "3.15" });
      await updateProduct(tx, f.water, { unitPrice: "2.20" });
    });
    const rows = await app((tx) => menuPrices(tx, f.lunch));
    expect(
      rows.map(({ productId, override, effectivePrice, combined }) => ({
        productId,
        override,
        effectivePrice,
        price: combined.price,
      })),
    ).toEqual([
      {
        productId: f.juice,
        override: "2.75",
        effectivePrice: "2.75",
        price: {
          state: "decided",
          value: "2.75",
          source: { kind: "own" },
          otherwise: {
            state: "decided",
            value: "3.15",
            source: { kind: "product" },
            otherwise: null,
          },
        },
      },
      {
        productId: f.water,
        override: null,
        effectivePrice: "2.20",
        price: { state: "decided", value: "2.20", source: { kind: "product" }, otherwise: null },
      },
    ]);
  });

  it("lists a sold-out product, and an inactive product not at all", async () => {
    const f = await fixture();
    await app(async (tx) => {
      for (const productId of [f.lemonade, f.water, f.burger, f.juice])
        await addMember(tx, f.lunchRoot, product(productId));
    });
    await app(async (tx) => {
      await updateProduct(tx, f.water, { available: false });
      await deleteProducts(tx, [f.burger]);
    });
    const rows = await app((tx) => menuPrices(tx, f.lunch));
    expect(rows.map(({ name, available }) => [name, available])).toEqual([
      ["Lemonade (staff)", true],
      ["Water (staff)", false],
      ["Juice (staff)", true],
    ]);
    // A till's offers still leave the inactive product out.
    expect(
      (await app((tx) => listMenuOffers(tx, [f.lunch]))).map(({ productId }) => productId),
    ).toEqual([f.lemonade, f.water, f.juice]);
  });

  it("carries each variant's own Available", async () => {
    const f = await fixture();
    const { small } = await app(async (tx) => {
      const variants = await setProductVariants(
        tx,
        f.lemonade,
        [
          {
            id: f.large,
            name: "Large",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "3.50",
            available: true,
          },
          {
            name: "Small",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "2.50",
            available: false,
          },
        ],
        "en",
      );
      await addMember(tx, f.lunchRoot, product(f.lemonade));
      return { small: variants.find((variant) => variant.name === "Small")!.id };
    });
    const [row] = await app((tx) => menuPrices(tx, f.lunch));
    expect(row!.variants.map(({ variantId, available }) => [variantId, available])).toEqual([
      [f.large, true],
      [small, false],
    ]);
    // A sold-out variant does not make the product read sold out.
    expect(row!.available).toBe(true);
  });

  it("carries the Active variants as the variants read gives them, and leaves the Inactive one out", async () => {
    const f = await fixture();
    const { small } = await app(async (tx) => {
      const variants = await setProductVariants(
        tx,
        f.lemonade,
        [
          {
            id: f.large,
            name: "Large",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "3.50",
            available: true,
          },
          {
            name: "Small",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "2.50",
            available: true,
          },
          {
            name: "Jug",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "9.00",
            available: true,
            active: false,
          },
        ],
        "en",
      );
      await addMember(tx, f.lunchRoot, product(f.lemonade));
      await addMember(tx, f.dinnerRoot, product(f.lemonade));
      return {
        small: variants.find((variant) => variant.name === "Small")!.id,
      };
    });
    const lunchItem = await itemOf(f.lunch, f.lemonade);
    await app((tx) =>
      writeMenuVariantPrices(tx, lunchItem, [{ variantId: f.large, price: "3.25" }]),
    );
    const [lunchRow] = await app((tx) => menuPrices(tx, f.lunch));
    const [dinnerRow] = await app((tx) => menuPrices(tx, f.dinner));
    expect(lunchRow!.variants).toEqual([
      { variantId: f.large, price: "3.25", available: true },
      { variantId: small, price: null, available: true },
    ]);
    expect(lunchRow!.combined.variants.map(({ variantId }) => variantId)).toEqual([f.large, small]);
    expect(dinnerRow!.combined.variants.map(({ variantId }) => variantId)).toEqual([
      f.large,
      small,
    ]);
    // Dinner sets nothing for any variant, and lists no Inactive Jug either.
    expect(dinnerRow!.variants).toEqual([
      { variantId: f.large, price: null, available: true },
      { variantId: small, price: null, available: true },
    ]);
  });

  it("lists neither an Inactive product nor its Active variant", async () => {
    const f = await fixture();
    await app((tx) => addMember(tx, f.lunchRoot, product(f.lemonade)));
    expect((await app((tx) => menuPrices(tx, f.lunch))).map(({ productId }) => productId)).toEqual([
      f.lemonade,
    ]);
    await app((tx) => deleteProducts(tx, [f.lemonade]));
    expect(await app((tx) => menuPrices(tx, f.lunch))).toEqual([]);
  });

  it("names the product's reporting category by id", async () => {
    const f = await fixture();
    const cheese = await app(async (tx) => {
      const category = await createCategory(tx, { name: "Cheese" });
      const created = await createProduct(tx, {
        categoryId: category.id,
        name: "Manchego (staff)",
        customerName: { en: "Manchego (customer)" },
        kitchenName: "Manchego (kitchen)",
        pricingUnit: "each",
        unitPrice: "6.00",
      });
      await addMember(tx, f.lunchRoot, product(created.id));
      return { categoryId: category.id, productId: created.id };
    });
    expect(await app((tx) => menuPrices(tx, f.lunch))).toMatchObject([
      { productId: cheese.productId, name: "Manchego (staff)", categoryId: cheese.categoryId },
    ]);
  });

  it("lists nothing for a menu that reaches nothing, or while the menu is inactive", async () => {
    const f = await fixture();
    expect(await app((tx) => menuPrices(tx, f.lunch))).toEqual([]);
    await app((tx) => addMember(tx, f.lunchRoot, product(f.water)));
    expect(await app((tx) => menuPrices(tx, f.lunch))).toHaveLength(1);
    await app((tx) => deactivateMenu(tx, f.lunch));
    expect(await app((tx) => menuPrices(tx, f.lunch))).toEqual([]);
  });

  it("refuses a menu that does not exist", async () => {
    await seedTaxpayer(fx.db);
    await expect(app((tx) => menuPrices(tx, crypto.randomUUID()))).rejects.toMatchObject({
      code: "menu.not_found",
    });
  });
});

it("finds a menu's root and Home sections by role without a side row", async () => {
  await app(async (tx) => {
    const [menu] = await tx.insert(menus).values({ name: "Role roots" }).returning();
    const [root, home] = await tx
      .insert(sections)
      .values([
        { internalName: null, role: "menu_root", ownerMenuId: menu!.id },
        { internalName: "Home", role: "home_layout", ownerMenuId: menu!.id },
      ])
      .returning();
    expect(await menuStructure.menuRoot(tx, menu!.id)).toBe(root!.id);
    expect(await menuStructure.menuHome(tx, menu!.id)).toBe(home!.id);
    expect(await menuStructure.menuRoots(tx, [menu!.id])).toEqual(new Map([[menu!.id, root!.id]]));
  });
});

describe("all menu structures", () => {
  it("keeps included and empty menus while loading one section graph", async () => {
    const f = await fixture();
    await app(async (tx) => {
      await addMember(tx, f.lunchRoot, section(f.drinks));
      await addMember(tx, f.drinks, product(f.water));
      await deactivateMenu(tx, f.dinner);
      const expected = [];
      for (const menu of await listMenus(tx))
        if (menu.id !== f.dinner)
          expected.push({ menu, structure: await readMenuStructure(tx, menu.id) });
      const load = vi.spyOn(sectionGraph, "loadSectionGraph");
      try {
        expect(await menuStructure.readMenuStructures(tx)).toEqual(expected);
        expect(load).toHaveBeenCalledOnce();
      } finally {
        load.mockRestore();
      }
    });
  });

  it("returns an empty list when there are no menus", async () => {
    expect(await app((tx) => menuStructure.readMenuStructures(tx))).toEqual([]);
  });

  it("refuses a listed menu that has no root", async () => {
    const [menu] = await app((tx) =>
      tx.insert(menus).values({ name: "Missing root" }).returning({ id: menus.id }),
    );
    await expect(app((tx) => menuStructure.readMenuStructures(tx))).rejects.toMatchObject({
      code: "menu.not_found",
      params: { menuId: menu!.id },
    });
  });
});
