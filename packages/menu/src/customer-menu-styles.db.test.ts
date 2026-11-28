import { customerMenuStyles, menus, withTransaction, type Transaction } from "@waitron/db";
import { seedPhotoMetadata, seedVenue } from "@waitron/db/testing/seed.js";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { useMenuDb } from "../test/fixtures.js";
import {
  customerMenuAppearanceFor,
  readCustomerMenuStyles,
  writeCustomerMenuStyle,
} from "./customer-menu-styles.js";
import { foldName } from "./name-uniqueness.js";
import { createMenu, deactivateMenu } from "./operations.js";

const fx = useMenuDb();
const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(fx.db, fn);
const houseLogo = `${"c".repeat(64)}.png`;
const terraceLogo = `${"d".repeat(64)}.png`;
const defaultAppearance = { pageColor: "#fbf7ef" };
const terraceAppearance = { pageColor: "#1f2928", textFont: "serif" } as const;
const courtyardAppearance = { headingFont: "serif" } as const;

beforeEach(() => seedVenue(fx.db, { name: "Main" }));

async function addStyle(
  tx: Transaction,
  name: string,
  appearance: object,
  { isDefault = false, logoImage = null as string | null } = {},
) {
  const [style] = await tx
    .insert(customerMenuStyles)
    .values({ name, nameKey: foldName(name), isDefault, appearance, logoImage })
    .returning({ id: customerMenuStyles.id });
  return style!.id;
}

async function fixture() {
  await seedPhotoMetadata(fx.db, { filename: houseLogo, names: {} });
  await seedPhotoMetadata(fx.db, { filename: terraceLogo, names: {} });
  return app(async (tx) => {
    // Styles and menus go in out of name order, so only the list's sorts can put them in order.
    const terraceId = await addStyle(tx, "Terrace", terraceAppearance, { logoImage: terraceLogo });
    const courtyardId = await addStyle(tx, "Courtyard", courtyardAppearance);
    const defaultId = await addStyle(tx, "House", defaultAppearance, {
      isDefault: true,
      logoImage: houseLogo,
    });
    const editing = await createMenu(tx, { name: "Lunch" });
    const set = await createMenu(tx, {
      name: "Lunch special",
      kind: "set_menu",
      setPrice: "12.00",
    });
    const dinner = await createMenu(tx, { name: "Dinner" });
    const brunch = await createMenu(tx, { name: "Brunch" });
    const breakfast = await createMenu(tx, { name: "Breakfast" });
    const archived = await createMenu(tx, { name: "Old terrace" });
    const assign = (menuId: string, styleId: string) =>
      tx.update(menus).set({ customerMenuStyleId: styleId }).where(eq(menus.id, menuId));
    await assign(editing.id, terraceId);
    await assign(dinner.id, terraceId);
    await assign(breakfast.id, defaultId);
    await assign(archived.id, terraceId);
    await deactivateMenu(tx, archived.id);
    return {
      defaultId,
      terraceId,
      courtyardId,
      menuId: editing.id,
      dinner,
      brunch,
      breakfast,
      set,
      archived,
    };
  });
}

const styleCount = async () => (await fx.db.select().from(customerMenuStyles)).length;

const styleOf = async (menuId: string) =>
  (
    await fx.db
      .select({ styleId: menus.customerMenuStyleId })
      .from(menus)
      .where(eq(menus.id, menuId))
  )[0]?.styleId;

describe("readCustomerMenuStyles", () => {
  it("lists styles by name, each with the other active menus it shows in name order, an unused one with none", async () => {
    const f = await fixture();

    const styles = await app((tx) => readCustomerMenuStyles(tx, f.menuId));

    expect(styles).toEqual([
      {
        id: f.courtyardId,
        name: "Courtyard",
        isDefault: false,
        appearance: courtyardAppearance,
        affectedMenus: [],
      },
      {
        id: f.defaultId,
        name: "House",
        isDefault: true,
        appearance: { ...defaultAppearance, logoImage: houseLogo },
        affectedMenus: [
          { id: f.breakfast.id, name: "Breakfast" },
          { id: f.brunch.id, name: "Brunch" },
        ],
        defaultMenus: [{ id: f.brunch.id, name: "Brunch" }],
      },
      {
        id: f.terraceId,
        name: "Terrace",
        isDefault: false,
        appearance: { ...terraceAppearance, logoImage: terraceLogo },
        affectedMenus: [{ id: f.dinner.id, name: "Dinner" }],
      },
    ]);
  });

  it("asks for a reset when no style is the default", async () => {
    const f = await fixture();
    await app((tx) =>
      tx
        .update(customerMenuStyles)
        .set({ isDefault: false })
        .where(eq(customerMenuStyles.id, f.defaultId)),
    );

    await expect(app((tx) => readCustomerMenuStyles(tx, f.menuId))).rejects.toMatchObject({
      code: "menu.reset_required",
      params: { menuId: f.menuId },
    });
  });

  it("refuses a deleted menu and a set menu", async () => {
    const f = await fixture();

    await expect(app((tx) => readCustomerMenuStyles(tx, f.archived.id))).rejects.toMatchObject({
      code: "menu.deleted",
      params: { menuId: f.archived.id },
    });
    await expect(app((tx) => readCustomerMenuStyles(tx, f.set.id))).rejects.toMatchObject({
      code: "set_menu.wrong_place",
      params: { menuId: f.set.id },
    });
  });
});

describe("writeCustomerMenuStyle", () => {
  it("saves a new appearance on that style alone", async () => {
    const f = await fixture();
    const appearance = { headingColor: "#f5b995" };

    const saved = await app((tx) => writeCustomerMenuStyle(tx, f.menuId, f.terraceId, appearance));

    expect(saved).toEqual({
      id: f.terraceId,
      name: "Terrace",
      isDefault: false,
      appearance: { ...appearance, logoImage: terraceLogo },
      affectedMenus: [{ id: f.dinner.id, name: "Dinner" }],
    });
    const stored = await fx.db
      .select({ name: customerMenuStyles.name, appearance: customerMenuStyles.appearance })
      .from(customerMenuStyles);
    expect(Object.fromEntries(stored.map(({ name, appearance }) => [name, appearance]))).toEqual({
      Courtyard: courtyardAppearance,
      House: defaultAppearance,
      Terrace: appearance,
    });
  });

  it.each([undefined, "Copy"])("refuses an unknown style (copy name %s)", async (copyName) => {
    const f = await fixture();

    await expect(
      app((tx) => writeCustomerMenuStyle(tx, f.menuId, "missing-style", {}, copyName)),
    ).rejects.toMatchObject({ code: "management.request_invalid", params: { field: "styleId" } });
  });

  it("copies a style under a new name with the source's logo and gives it to the menu", async () => {
    const f = await fixture();

    const created = await app((tx) =>
      writeCustomerMenuStyle(tx, f.menuId, f.terraceId, { textFont: "system" }, "  Garden  "),
    );

    expect(created).toEqual({
      id: expect.any(String),
      name: "Garden",
      isDefault: false,
      appearance: { textFont: "system", logoImage: terraceLogo },
      affectedMenus: [],
    });
    expect(created.id).not.toBe(f.terraceId);
    const [stored] = await fx.db
      .select()
      .from(customerMenuStyles)
      .where(eq(customerMenuStyles.id, created.id));
    expect(stored).toMatchObject({ nameKey: "garden", logoImage: terraceLogo });
    expect(await styleOf(f.menuId)).toBe(created.id);
    expect(await styleOf(f.dinner.id)).toBe(f.terraceId);
  });

  it.each([
    ["a blank name", "   ", "management.request_invalid"],
    [
      "another style's name in different case with surrounding spaces",
      " tERRACE ",
      "customer_menu.style_name_taken",
    ],
  ])("refuses a copy with %s and leaves the menu's style", async (_, copyName, code) => {
    const f = await fixture();

    await expect(
      app((tx) => writeCustomerMenuStyle(tx, f.menuId, f.defaultId, {}, copyName)),
    ).rejects.toMatchObject({ code, params: { field: "name" } });
    expect(await styleOf(f.menuId)).toBe(f.terraceId);
    expect(await styleCount()).toBe(3);
  });

  it.each([
    ["a deleted menu", "archived", "menu.deleted", "terraceId"],
    ["a set menu", "set", "set_menu.wrong_place", null],
  ] as const)(
    "refuses a copy for %s, adding no style and leaving the menu's style",
    async (_, menu, code, assigned) => {
      const f = await fixture();
      const menuId = f[menu].id;

      await expect(
        app((tx) => writeCustomerMenuStyle(tx, menuId, f.terraceId, {}, "Garden")),
      ).rejects.toMatchObject({ code, params: { menuId } });
      expect(await styleCount()).toBe(3);
      expect(await styleOf(menuId)).toBe(assigned ? f[assigned] : null);
    },
  );
});

describe("customerMenuAppearanceFor", () => {
  it("gives a menu its own style, else the default style, and nothing for an unknown menu", async () => {
    const f = await fixture();

    const read = (menuId: string) => app((tx) => customerMenuAppearanceFor(tx, menuId));

    expect(await read(f.menuId)).toEqual({ ...terraceAppearance, logoImage: terraceLogo });
    expect(await read(f.brunch.id)).toEqual({ ...defaultAppearance, logoImage: houseLogo });
    expect(await read("missing-menu")).toBeUndefined();
  });
});
