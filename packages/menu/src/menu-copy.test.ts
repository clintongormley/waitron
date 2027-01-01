import { addShortcut, editMenuHome } from "../test/menu-home-fixture.js";
import { storedMenuParts } from "../test/menu-parts.js";
import { and, asc, eq, inArray, getTableColumns } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  menus,
  menuItems,
  menuItemVariantOverrides,
  menuReleases,
  menuVersions,
  sectionMembers,
  sections,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { seedPerson, seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { seedLegacySellingUnits, useMenuDb } from "../test/fixtures.js";
import { SECTION_NAME } from "./sections.js";
import { duplicateMenu } from "./menu-copy.js";
import { createMenu, createProduct, deactivateMenu, updateMenuItem } from "./operations.js";
import { readMenuHome } from "./menu-home.js";
import { readMenuStructure, requireMenuRoot } from "./menu-structure.js";
import { menuStatus, previewMenu, publishMenu } from "./menu-publication.js";
import { editStructure, saveFolder } from "../test/menu-structure-fixture.js";
import { addMember, createSectionIn, removeMember } from "./sections.js";
import { membersOf } from "./section-members.js";
import { DEFAULT_CUSTOMER_MENU_PRINT, type MemberRef, type TileRef } from "@waitron/shared";
import { setProductVariants } from "./variants.js";
import { writeMenuVariantPrices } from "../test/menu-variant-prices.js";

const fx = useMenuDb();
beforeEach(async () => {
  await seedPerson(fx.db, { id: "person-1", displayName: "Test person-1" });
});

const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(fx.db, fn);

interface Fixture {
  lunch: string;
  desserts: string;
  dessertsRoot: string;
  cakes: string;
  burger: string;
  lemonade: string;
  large: string;
  water: string;
  juice: string;
}

/**
 * Lunch holds a nested section with a product and a sub-section, a product, and an include of
 * Desserts shown with its own folder; its home has a shortcut to its own section, one to a section
 * of Desserts (reachable only through the include) and one left missing by a deleted section.
 */
async function fixture(): Promise<Fixture> {
  await seedTaxpayer(fx.db);
  await seedVenueSettings(fx.db);
  await seedLegacySellingUnits(fx.db);
  return app(async (tx) => {
    const lunch = (
      await createMenu(tx, {
        name: "Lunch",
        names: { en: "Lunch menu", es: "Daily menu" },
        color: "orange",
      })
    ).id;
    const desserts = (await createMenu(tx, { name: "Desserts" })).id;
    const dessertsRoot = await requireMenuRoot(tx, desserts);
    const cakes = (await createSectionIn(tx, dessertsRoot, { internalName: "Cakes" })).id;
    const make = async (name: string, unitPrice: string) =>
      (
        await createProduct(tx, {
          categoryId: null,
          name,
          pricingUnit: "each",
          unitPrice,
        })
      ).id;
    const burger = await make("Burger", "12.00");
    const lemonade = await make("Lemonade", "3.00");
    const water = await make("Water", "2.00");
    const juice = await make("Juice", "2.75");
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

    const lunchRoot = await requireMenuRoot(tx, lunch);
    const drinks = (
      await createSectionIn(tx, lunchRoot, {
        internalName: "Drinks",
        names: { en: "Drinks", es: "Bebidas" },
        color: "blue",
      })
    ).id;
    await addMember(tx, drinks, { kind: "product", productId: lemonade });
    const cold = (await createSectionIn(tx, drinks, { internalName: "Cold" })).id;
    await addMember(tx, cold, { kind: "product", productId: water });
    await addMember(tx, lunchRoot, { kind: "product", productId: burger });
    const include = await addMember(tx, lunchRoot, { kind: "section", sectionId: dessertsRoot });
    await saveFolder(tx, lunch, include.id, {
      showAsFolder: false,
      overrides: { names: { en: "Sweets" }, color: "teal" },
    });
    const juiceMember = await addMember(tx, lunchRoot, { kind: "product", productId: juice });
    await removeMember(tx, lunchRoot, juiceMember.id);

    await addShortcut(tx, lunch, { kind: "section", sectionId: drinks });
    await addShortcut(tx, lunch, { kind: "section", sectionId: cakes });
    const temporary = (await createSectionIn(tx, lunchRoot, { internalName: "Specials" })).id;
    await addShortcut(tx, lunch, { kind: "section", sectionId: temporary });
    await editStructure(tx, lunch, (rows) => {
      rows.pop();
    });

    await editMenuHome(tx, lunch, (draft) => {
      draft.order = "menu_first";
    });

    const burgerItem = await itemOf(tx, lunch, burger);
    await updateMenuItem(tx, lunch, burgerItem, { grossPrice: "11.50" });
    const lemonadeItem = await itemOf(tx, lunch, lemonade);
    await writeMenuVariantPrices(tx, lemonadeItem, [{ variantId: large!.id, price: "3.20" }]);
    return {
      lunch,
      desserts,
      dessertsRoot,
      cakes,
      burger,
      lemonade,
      large: large!.id,
      water,
      juice,
    };
  }).then(async (f) => {
    const { hash } = await app((tx) => previewMenu(tx, f.lunch));
    await app((tx) => publishMenu(tx, f.lunch, hash, "person-1"));
    return f;
  });
}

async function itemOf(tx: Transaction, menuId: string, productId: string): Promise<string> {
  const rows = await tx
    .select({ id: menuItems.id, productId: menuItems.productId })
    .from(menuItems)
    .where(eq(menuItems.menuId, menuId));
  return rows.find((row) => row.productId === productId)!.id;
}

async function rowsOf(menuId: string) {
  return app(async (tx) => {
    const owned = await tx
      .select({ ...getTableColumns(sections), internalName: SECTION_NAME })
      .from(sections)
      .innerJoin(menus, eq(menus.id, sections.ownerMenuId))
      .where(eq(sections.ownerMenuId, menuId))
      .orderBy(asc(sections.id));
    const members = await tx
      .select()
      .from(sectionMembers)
      .where(
        inArray(
          sectionMembers.sectionId,
          owned.map((section) => section.id),
        ),
      )
      .orderBy(asc(sectionMembers.sectionId), asc(sectionMembers.position), asc(sectionMembers.id));
    const [details] = await storedMenuParts(tx, menuId);
    const items = await tx
      .select()
      .from(menuItems)
      .where(eq(menuItems.menuId, menuId))
      .orderBy(asc(menuItems.id));
    const overrides = await tx
      .select({
        menuItemId: menuItemVariantOverrides.menuItemId,
        productId: menuItemVariantOverrides.productId,
        variantId: menuItemVariantOverrides.variantId,
        price: menuItemVariantOverrides.price,
      })
      .from(menuItemVariantOverrides)
      .innerJoin(menuItems, eq(menuItems.id, menuItemVariantOverrides.menuItemId))
      .where(eq(menuItems.menuId, menuId))
      .orderBy(asc(menuItemVariantOverrides.menuItemId));
    const versions = await tx.select().from(menuVersions).where(eq(menuVersions.menuId, menuId));
    const publications = await tx
      .select()
      .from(menuReleases)
      .where(eq(menuReleases.menuId, menuId));
    return { owned, members, details: details!, items, overrides, versions, publications };
  });
}

/** Labels each section the menu owns by its role and internal name, so two menus' reads compare. */
function sectionLabels(rows: Awaited<ReturnType<typeof rowsOf>>): Map<string, string> {
  return new Map(
    rows.owned.map((section) => [
      section.id,
      section.role === "section" ? `section:${section.internalName}` : section.role,
    ]),
  );
}

/** The value with every owned section id replaced by its label and every member id dropped. */
function relabelled(value: unknown, labels: ReadonlyMap<string, string>): unknown {
  return JSON.parse(JSON.stringify(value), (key, item: unknown) =>
    key === "memberId" || key === "id"
      ? undefined
      : typeof item === "string" && labels.has(item)
        ? labels.get(item)
        : item,
  );
}

describe("duplicateMenu", () => {
  it("remaps print choices for a copied section and its loose dishes, retaining the include", async () => {
    const f = await fixture();
    await app(async (tx) => {
      const root = await requireMenuRoot(tx, f.lunch);
      const starters = (await createSectionIn(tx, root, { internalName: "Starters" })).id;
      const soup = (await createSectionIn(tx, starters, { internalName: "Soup" })).id;
      await tx
        .update(menus)
        .set({
          customerPrintPreferences: {
            ...DEFAULT_CUSTOMER_MENU_PRINT,
            sections: [f.dessertsRoot, f.lunch, starters, soup],
            excludedSections: [f.lunch, starters],
            pageBreakSections: [f.dessertsRoot],
            sidePanelSections: [f.dessertsRoot, f.lunch, starters, soup],
          },
        })
        .where(eq(menus.id, f.lunch));

      const copy = await duplicateMenu(tx, f.lunch, "Print copy");
      const [copied] = await tx
        .select()
        .from(sections)
        .where(and(eq(sections.ownerMenuId, copy.id), eq(sections.internalName, "Starters")));
      const [saved] = await tx.select().from(menus).where(eq(menus.id, copy.id));
      expect(copied!.id).not.toBe(starters);
      expect(saved!.customerPrintPreferences).toEqual({
        ...DEFAULT_CUSTOMER_MENU_PRINT,
        sections: [f.dessertsRoot, copy.id, copied!.id],
        excludedSections: [copy.id, copied!.id],
        pageBreakSections: [f.dessertsRoot],
        sidePanelSections: [f.dessertsRoot, copy.id, copied!.id],
      });
    });
  });

  it("copies the menu's working copy into a new unpublished menu and leaves the source as it was", async () => {
    const f = await fixture();
    const before = await rowsOf(f.lunch);

    const copy = await app((tx) => duplicateMenu(tx, f.lunch, "Lunch (copy)"));

    expect(copy.id).not.toBe(f.lunch);
    expect(copy.name).toBe("Lunch (copy)");
    const [stored] = await fx.db.select().from(menus).where(eq(menus.id, copy.id));
    expect(stored!.name).toBe("Lunch (copy)");
    const copiedStructure = await app((tx) => readMenuStructure(tx, copy.id));
    expect(copiedStructure.root.internalName).toBe("Lunch (copy)");
    const [root] = await fx.db
      .select({ name: sections.internalName })
      .from(sections)
      .where(eq(sections.id, copiedStructure.rootSectionId));
    expect(root!.name).toBeNull();

    const source = await rowsOf(f.lunch);
    expect(source).toEqual(before);

    const copied = await rowsOf(copy.id);
    const sourceIds = new Set(source.owned.map((section) => section.id));
    for (const section of copied.owned) expect(sourceIds.has(section.id)).toBe(false);
    expect(copied.owned.every((section) => section.ownerMenuId === copy.id)).toBe(true);

    const byRole = (rows: typeof source.owned) =>
      rows
        .map(({ internalName, names, role, image, color }) => ({
          internalName,
          names,
          role,
          image,
          color,
        }))
        .sort((a, b) => `${a.role}${a.internalName}`.localeCompare(`${b.role}${b.internalName}`));
    expect(byRole(copied.owned)).toEqual(
      byRole(source.owned).map((section) =>
        section.role === "menu_root" ? { ...section, internalName: "Lunch (copy)" } : section,
      ),
    );

    // Members, list by list and position by position: own sections remapped, the include and the
    // shortcut into the included menu left pointing where they did.
    const sourceLabels = sectionLabels(source);
    const copyLabels = sectionLabels(copied);
    const membersBy = (rows: typeof source, labels: Map<string, string>) =>
      rows.members
        .map(({ sectionId, childSectionId, ...rest }) => ({
          ...rest,
          id: undefined,
          section: labels.get(sectionId)!,
          child: childSectionId === null ? null : (labels.get(childSectionId) ?? childSectionId),
        }))
        .sort((a, b) =>
          `${a.section}${String(a.position).padStart(4, "0")}`.localeCompare(
            `${b.section}${String(b.position).padStart(4, "0")}`,
          ),
        );
    const copiedMembers = membersBy(copied, copyLabels);
    expect(copiedMembers).toEqual(membersBy(source, sourceLabels));
    expect(copiedMembers).toContainEqual(expect.objectContaining({ child: f.dessertsRoot }));
    expect(copiedMembers).toContainEqual(
      expect.objectContaining({ section: "home_layout", child: f.cakes }),
    );
    expect(copiedMembers).toContainEqual(
      expect.objectContaining({ section: "home_layout", missingName: expect.any(String) }),
    );
    expect(copiedMembers).toContainEqual(
      expect.objectContaining({
        child: f.dessertsRoot,
        showAsFolder: false,
        folderNames: { en: "Sweets" },
        folderColor: "teal",
        folderColorFixed: true,
        folderImage: null,
        folderImageFixed: false,
      }),
    );
    for (const member of copied.members)
      if (member.childSectionId !== null && member.childSectionId !== f.dessertsRoot)
        expect(member.childSectionId === f.cakes || copyLabels.has(member.childSectionId)).toBe(
          true,
        );

    const { rootSectionId: sourceRoot, homeSectionId: sourceHome } = source.details;
    const { rootSectionId: copyRoot, homeSectionId: copyHome } = copied.details;
    const display = {
      ...source.details,
      menuId: undefined,
      rootSectionId: undefined,
      homeSectionId: undefined,
    };
    expect({
      ...copied.details,
      menuId: undefined,
      rootSectionId: undefined,
      homeSectionId: undefined,
    }).toEqual(display);
    expect(display).toEqual({ homeOrder: "menu_first" });
    expect(copyLabels.get(copyRoot)).toBe("menu_root");
    expect(copyLabels.get(copyHome)).toBe("home_layout");
    expect(sourceLabels.get(sourceRoot)).toBe("menu_root");
    expect(sourceLabels.get(sourceHome)).toBe("home_layout");

    const offers = (rows: typeof source) =>
      rows.items
        .map(({ productId, grossPrice }) => ({ productId, grossPrice }))
        .sort((a, b) => a.productId.localeCompare(b.productId));
    expect(offers(copied)).toEqual(offers(source));
    expect(offers(source)).toContainEqual({ productId: f.burger, grossPrice: 1150 });
    expect(offers(source)).toContainEqual({ productId: f.juice, grossPrice: null });
    const sourceItemIds = new Set(source.items.map((item) => item.id));
    for (const item of copied.items) expect(sourceItemIds.has(item.id)).toBe(false);
    const prices = (rows: typeof source) =>
      rows.overrides.map(({ productId, variantId, price }) => ({ productId, variantId, price }));
    expect(prices(copied)).toEqual(prices(source));
    expect(prices(source)).toEqual([{ productId: f.lemonade, variantId: f.large, price: 320 }]);
    const copiedItemIds = new Set(copied.items.map((item) => item.id));
    for (const override of copied.overrides)
      expect(copiedItemIds.has(override.menuItemId)).toBe(true);

    expect(source.versions).toHaveLength(1);
    expect(source.publications).toHaveLength(1);
    expect(copied.versions).toEqual([]);
    expect(copied.publications).toEqual([]);
    const status = await app((tx) => menuStatus(tx, [f.lunch, copy.id]));
    expect(status.get(copy.id)!.state).toBe("unpublished");
    expect(status.get(f.lunch)!.state).toBe("current");

    const structure = (menuId: string) =>
      app(async (tx) => {
        const read = await readMenuStructure(tx, menuId);
        return { root: { ...read.root, internalName: undefined }, nodes: read.nodes };
      });
    const copyMenuIds = new Map([...copyLabels, [copy.id, "this menu"]]);
    const sourceMenuIds = new Map([...sourceLabels, [f.lunch, "this menu"]]);
    expect(relabelled(await structure(copy.id), copyMenuIds)).toEqual(
      relabelled(await structure(f.lunch), sourceMenuIds),
    );
    const home = (menuId: string) => app((tx) => readMenuHome(tx, menuId));
    expect(relabelled(await home(copy.id), copyMenuIds)).toEqual(
      relabelled(await home(f.lunch), sourceMenuIds),
    );
  });

  it("stores no price on the copy of an ordinary menu for a product with an Active variant, leaving the source's", async () => {
    const f = await fixture();
    // The writers refuse this price, so it stands for one left by an earlier release.
    await fx.db
      .update(menuItems)
      .set({ grossPrice: 900 })
      .where(and(eq(menuItems.menuId, f.lunch), eq(menuItems.productId, f.lemonade)));

    const copy = await app((tx) => duplicateMenu(tx, f.lunch, "Lunch (copy)"));

    const priceOf = async (menuId: string, productId: string) =>
      (await rowsOf(menuId)).items.find((item) => item.productId === productId)!.grossPrice;
    expect(await priceOf(copy.id, f.lemonade)).toBeNull();
    expect(await priceOf(copy.id, f.burger)).toBe(1150);
    expect(await priceOf(f.lunch, f.lemonade)).toBe(900);
  });

  it("keeps stored positions and the source's order where members share a position", async () => {
    await seedTaxpayer(fx.db);
    const source = (await app((tx) => createMenu(tx, { name: "Tied" }))).id;
    const entries = 20;
    await app(async (tx) => {
      const root = await requireMenuRoot(tx, source);
      const [details] = await storedMenuParts(tx, source);
      await tx.insert(sections).values(
        Array.from({ length: entries }, (_, i) => ({
          id: `tie-section-${i}`,
          internalName: `Entry ${i}`,
          ownerMenuId: source,
        })),
      );
      // Member ids sort in the reverse of the entries' numbering, so a reader's tie-break is seen.
      const tied = (sectionId: string, kind: string) =>
        Array.from({ length: entries }, (_, i) => ({
          id: `tie-${kind}-${String(entries - i).padStart(2, "0")}`,
          sectionId,
          position: 3,
          childSectionId: `tie-section-${i}`,
        }));
      await tx
        .insert(sectionMembers)
        .values([...tied(root, "member"), ...tied(details!.homeSectionId, "shortcut")]);
    });

    const copy = (await app((tx) => duplicateMenu(tx, source, "Tied copy"))).id;

    const orders = (menuId: string) =>
      app(async (tx) => {
        const names = new Map(
          (await tx.select().from(sections).where(eq(sections.ownerMenuId, menuId))).map(
            (section) => [section.id, section.internalName],
          ),
        );
        const named = (members: readonly { position: number; ref: MemberRef | TileRef }[]) =>
          members.map(({ position, ref }) => [
            position,
            ref.kind === "section" ? names.get(ref.sectionId) : ref.kind,
          ]);
        const [details] = await storedMenuParts(tx, menuId);
        return {
          structure: named((await readMenuStructure(tx, menuId)).root.members),
          home: (await readMenuHome(tx, menuId)).shortcuts.map(({ position, name }) => [
            position,
            name,
          ]),
          rootRows: named(await membersOf(tx, details!.rootSectionId)),
          homeRows: named(await membersOf(tx, details!.homeSectionId, "home_layout")),
        };
      });
    const sourceOrders = await orders(source);
    expect(sourceOrders.structure).toEqual(
      Array.from({ length: entries }, (_, i) => [3, `Entry ${entries - 1 - i}`]),
    );
    expect(sourceOrders.home).toEqual(sourceOrders.structure);
    expect(sourceOrders.rootRows).toEqual(sourceOrders.structure);
    expect(sourceOrders.homeRows).toEqual(sourceOrders.structure);
    expect(await orders(copy)).toEqual(sourceOrders);
  });

  it("refuses a menu that does not exist with menu.not_found", async () => {
    await seedTaxpayer(fx.db);
    await expect(
      app((tx) => duplicateMenu(tx, "00000000-0000-4000-8000-000000000000", "Copy")),
    ).rejects.toMatchObject({ code: "menu.not_found" });
  });

  it("refuses a blank name and writes nothing", async () => {
    const f = await fixture();
    const count = async () => (await fx.db.select().from(menus)).length;
    const menuRows = await count();
    await expect(app((tx) => duplicateMenu(tx, f.lunch, "   "))).rejects.toMatchObject({
      code: "menu_section.invalid",
      params: { field: "internalName" },
    });
    expect(await count()).toBe(menuRows);
  });
  it.each(["Lunch", "  lUNCH  ", "Desserts"])(
    "refuses the taken copy name %j without changing either menu",
    async (name) => {
      const f = await fixture();
      const before = await fx.db.select().from(menus);
      const source = await rowsOf(f.lunch);
      const other = await rowsOf(f.desserts);
      await expect(app((tx) => duplicateMenu(tx, f.lunch, name))).rejects.toMatchObject({
        code: "menu.name_taken",
        params: { field: "name" },
      });
      expect(await fx.db.select().from(menus)).toEqual(before);
      expect(await rowsOf(f.lunch)).toEqual(source);
      expect(await rowsOf(f.desserts)).toEqual(other);
    },
  );
  it("reserves the composed name of an active menu until deletion and refuses copying the deleted menu", async () => {
    const f = await fixture();
    const held = await app((tx) => createMenu(tx, { name: "Caf\u00e9" }));
    const before = await fx.db.select().from(menus);
    await expect(app((tx) => duplicateMenu(tx, f.lunch, "  CAFE\u0301  "))).rejects.toMatchObject({
      code: "menu.name_taken",
      params: { field: "name" },
    });
    expect(await fx.db.select().from(menus)).toEqual(before);
    const distinct = await app((tx) => duplicateMenu(tx, f.lunch, "Cafe"));
    expect(distinct.name).toBe("Cafe");
    await app((tx) => deactivateMenu(tx, held.id));
    await expect(app((tx) => duplicateMenu(tx, held.id, "Fresh menu"))).rejects.toMatchObject({
      code: "menu.deleted",
    });
    expect((await app((tx) => duplicateMenu(tx, f.lunch, "  CAFE\u0301  "))).name).toBe(
      "CAFE\u0301",
    );
  });
});
