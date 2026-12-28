import { customerMenuStyles, menus, withTransaction, type Transaction } from "@waitron/db";
import { seedPhotoMetadata, seedVenue } from "@waitron/db/testing/seed.js";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { menuFontBytes, menuFontHash, menuFontName } from "../test/customer-menu-font.js";
import { useMenuDb } from "../test/fixtures.js";
import { prepareCustomerMenuFont, readCustomerMenuFont } from "./customer-menu-fonts.js";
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
          { id: f.set.id, name: "Lunch special" },
        ],
        defaultMenus: [
          { id: f.brunch.id, name: "Brunch" },
          { id: f.set.id, name: "Lunch special" },
        ],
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

  it("refuses a deleted menu and offers styles to a set menu", async () => {
    const f = await fixture();

    await expect(app((tx) => readCustomerMenuStyles(tx, f.archived.id))).rejects.toMatchObject({
      code: "menu.deleted",
      params: { menuId: f.archived.id },
    });
    expect(await app((tx) => readCustomerMenuStyles(tx, f.set.id))).toHaveLength(3);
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

  it.each([
    ["headingFontFile", "textFontFile"],
    ["textFontFile", "headingFontFile"],
  ] as const)("clearing %s preserves the font still used by %s", async (cleared, retained) => {
    const f = await fixture();
    const base64 = menuFontBytes.toString("base64");
    const upload = (name: string) =>
      prepareCustomerMenuFont({ name, base64 }, () => {
        throw new Error("The bundled menu font must be accepted as an upload");
      })!;
    const reference = { hash: menuFontHash, name: menuFontName };
    const saved = await app((tx) =>
      writeCustomerMenuStyle(tx, f.menuId, f.terraceId, {
        headingFontFile: upload(menuFontName),
        textFontFile: upload("The same font.woff2"),
      }),
    );
    const appearance = () => app((tx) => customerMenuAppearanceFor(tx, f.menuId));
    const bytes = () => app((tx) => readCustomerMenuFont(tx, menuFontHash));
    const uploadedAppearance = {
      logoImage: terraceLogo,
      headingFontFile: reference,
      textFontFile: reference,
    };
    expect(saved.appearance).toEqual(uploadedAppearance);
    expect(await appearance()).toEqual(uploadedAppearance);

    await app((tx) => writeCustomerMenuStyle(tx, f.menuId, f.terraceId, { [cleared]: null }));

    expect(await appearance()).toEqual({ logoImage: terraceLogo, [retained]: reference });
    expect(await bytes()).toEqual(new Uint8Array(menuFontBytes));

    await app((tx) => writeCustomerMenuStyle(tx, f.menuId, f.terraceId, { [retained]: null }));

    expect(await appearance()).toEqual({ logoImage: terraceLogo });
    expect(await bytes()).toBeUndefined();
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

  it("refuses a copy for a deleted menu and assigns a copy to an active set", async () => {
    const f = await fixture();
    const copy = (id: string) =>
      app((tx) => writeCustomerMenuStyle(tx, id, f.terraceId, {}, "Garden"));
    await expect(copy(f.archived.id)).rejects.toMatchObject({
      code: "menu.deleted",
      params: { menuId: f.archived.id },
    });
    expect(await styleCount()).toBe(3);
    expect(await styleOf(f.archived.id)).toBe(f.terraceId);
    const saved = await copy(f.set.id);
    expect(await styleOf(f.set.id)).toBe(saved.id);
  });
});

describe("customerMenuAppearanceFor", () => {
  it("gives a menu its own style, else the default style, and nothing for an unknown menu", async () => {
    const f = await fixture();

    const read = (menuId: string) => app((tx) => customerMenuAppearanceFor(tx, menuId));

    expect(await read(f.menuId)).toEqual({ ...terraceAppearance, logoImage: terraceLogo });
    expect(await read(f.brunch.id)).toEqual({ ...defaultAppearance, logoImage: houseLogo });
    expect(await app((tx) => customerMenuAppearanceFor(tx, null))).toEqual({
      ...defaultAppearance,
      logoImage: houseLogo,
    });
    expect(await read("missing-menu")).toBeUndefined();
  });
});
