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
import { createMenu, deactivateMenu } from "./operations.js";

const fx = useMenuDb();
const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(fx.db, fn);
const logo = `${"c".repeat(64)}.png`;
const defaultAppearance = { pageColor: "#fbf7ef" };
const terraceAppearance = { pageColor: "#1f2928", textFont: "serif" } as const;

beforeEach(() => seedVenue(fx.db, { name: "Main" }));

async function addStyle(tx: Transaction, name: string, appearance: object, isDefault = false) {
  const [style] = await tx
    .insert(customerMenuStyles)
    .values({ name, nameKey: name.toLowerCase(), isDefault, appearance, logoImage: logo })
    .returning({ id: customerMenuStyles.id });
  return style!.id;
}

async function fixture() {
  await seedPhotoMetadata(fx.db, { filename: logo, names: {} });
  return app(async (tx) => {
    const defaultId = await addStyle(tx, "House", defaultAppearance, true);
    const terraceId = await addStyle(tx, "Terrace", terraceAppearance);
    const editing = await createMenu(tx, { name: "Lunch" });
    const dinner = await createMenu(tx, { name: "Dinner" });
    const brunch = await createMenu(tx, { name: "Brunch" });
    const archived = await createMenu(tx, { name: "Old terrace" });
    const set = await createMenu(tx, {
      name: "Lunch special",
      kind: "set_menu",
      setPrice: "12.00",
    });
    const assign = (menuId: string, styleId: string) =>
      tx.update(menus).set({ customerMenuStyleId: styleId }).where(eq(menus.id, menuId));
    await assign(editing.id, terraceId);
    await assign(dinner.id, terraceId);
    await assign(archived.id, terraceId);
    await deactivateMenu(tx, archived.id);
    return {
      defaultId,
      terraceId,
      menuId: editing.id,
      dinner,
      brunch,
      set,
      archived,
    };
  });
}

const styleOf = async (menuId: string) =>
  (
    await fx.db
      .select({ styleId: menus.customerMenuStyleId })
      .from(menus)
      .where(eq(menus.id, menuId))
  )[0]?.styleId;

describe("readCustomerMenuStyles", () => {
  it("lists styles by name with the other active menus each one shows", async () => {
    const f = await fixture();

    const styles = await app((tx) => readCustomerMenuStyles(tx, f.menuId));

    expect(styles).toEqual([
      {
        id: f.defaultId,
        name: "House",
        isDefault: true,
        appearance: defaultAppearance,
        affectedMenus: [
          { id: f.brunch.id, name: "Brunch" },
          { id: f.set.id, name: "Lunch special" },
        ],
      },
      {
        id: f.terraceId,
        name: "Terrace",
        isDefault: false,
        appearance: terraceAppearance,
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
  it("saves a new appearance on the style itself", async () => {
    const f = await fixture();
    const appearance = { headingColor: "#f5b995" };

    const saved = await app((tx) => writeCustomerMenuStyle(tx, f.menuId, f.terraceId, appearance));

    expect(saved).toEqual({
      id: f.terraceId,
      name: "Terrace",
      isDefault: false,
      appearance,
      affectedMenus: [{ id: f.dinner.id, name: "Dinner" }],
    });
    const [stored] = await fx.db
      .select({ appearance: customerMenuStyles.appearance })
      .from(customerMenuStyles)
      .where(eq(customerMenuStyles.id, f.terraceId));
    expect(stored?.appearance).toEqual(appearance);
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
      appearance: { textFont: "system" },
      affectedMenus: [],
    });
    expect(created.id).not.toBe(f.terraceId);
    const [stored] = await fx.db
      .select()
      .from(customerMenuStyles)
      .where(eq(customerMenuStyles.id, created.id));
    expect(stored).toMatchObject({ nameKey: "garden", logoImage: logo });
    expect(await styleOf(f.menuId)).toBe(created.id);
    expect(await styleOf(f.dinner.id)).toBe(f.terraceId);
  });

  it.each([
    ["a blank name", "   ", "management.request_invalid"],
    ["a name that differs only in case", " terrace ", "customer_menu.style_name_taken"],
  ])("refuses a copy with %s and leaves the menu's style", async (_, copyName, code) => {
    const f = await fixture();

    await expect(
      app((tx) => writeCustomerMenuStyle(tx, f.menuId, f.defaultId, {}, copyName)),
    ).rejects.toMatchObject({ code, params: { field: "name" } });
    expect(await styleOf(f.menuId)).toBe(f.terraceId);
    expect(await fx.db.select().from(customerMenuStyles)).toHaveLength(2);
  });
});

describe("customerMenuAppearanceFor", () => {
  it("gives a menu its own style, else the default style, and nothing for an unknown menu", async () => {
    const f = await fixture();

    const read = (menuId: string) => app((tx) => customerMenuAppearanceFor(tx, menuId));

    expect(await read(f.menuId)).toEqual(terraceAppearance);
    expect(await read(f.brunch.id)).toEqual(defaultAppearance);
    expect(await read("missing-menu")).toBeUndefined();
  });
});
