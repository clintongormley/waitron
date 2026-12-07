import { customerMenuStyles, menus, withTransaction } from "@waitron/db";
import { seedPhotoMetadata, seedVenue } from "@waitron/db/testing/seed.js";
import { eq, inArray } from "drizzle-orm";
import { expect, it } from "vitest";
import { useMenuDb } from "../test/fixtures.js";
import * as styles from "./customer-menu-styles.js";
import { createMenu } from "./operations.js";

const { checkedCustomerMenuAppearance } = styles;
const fx = useMenuDb();

function refuse(field: string): never {
  throw new Error(field);
}

it.each([
  {},
  { pageColor: "#fbf7ef", textFont: "system" },
  { headingFont: "noto-sans", uppercaseNames: true, dishLines: false },
  {
    pageColor: "#1f2928",
    textColor: "#f5f1e7",
    headingColor: "#f5b995",
    textFont: "serif",
    headingFont: "system",
  },
])("preserves a valid style and its absent fields", (appearance) => {
  expect(checkedCustomerMenuAppearance(appearance, refuse)).toEqual(appearance);
});

it.each([
  [null, "appearance"],
  [[], "appearance"],
  [{ pageColor: "red" }, "pageColor"],
  [{ textColor: null }, "textColor"],
  [{ headingColor: "#abc" }, "headingColor"],
  [{ headingFont: "display" }, "headingFont"],
  [{ textFont: ["serif"] }, "textFont"],
  [{ logo: "photo.webp" }, "logo"],
  [{ uppercaseNames: "true" }, "uppercaseNames"],
  [{ dishLines: 1 }, "dishLines"],
])("refuses invalid style %j at %s", (input, field) => {
  expect(() => checkedCustomerMenuAppearance(input, refuse)).toThrowError(field);
});

async function fixture() {
  await seedVenue(fx.db, { name: "Main" });
  return withTransaction(fx.db, async (tx) => {
    const [base, terrace] = await tx
      .insert(customerMenuStyles)
      .values([
        {
          name: "Default",
          nameKey: "default",
          isDefault: true,
          appearance: { pageColor: "#ffffff" },
        },
        { name: "Terrace", nameKey: "terrace", appearance: { pageColor: "#1f2928" } },
      ])
      .returning({ id: customerMenuStyles.id });
    const lunch = await createMenu(tx, { name: "Lunch" });
    const dinner = await createMenu(tx, { name: "Dinner" });
    const set = await createMenu(tx, { name: "Daily set", kind: "set_menu", setPrice: "12.00" });
    await tx.update(menus).set({ customerMenuStyleId: base!.id }).where(eq(menus.id, dinner.id));
    return { lunch, dinner, set, base: base!.id, terrace: terrace!.id };
  });
}

it("changes the default appearance only for menus following the venue default", async () => {
  const { lunch, dinner, set, base, terrace } = await fixture();
  await withTransaction(fx.db, async (tx) => {
    const before = await styles.readCustomerMenuStyles(tx, lunch.id);
    expect(before.find((style) => style.id === base)?.defaultMenus).toEqual([
      { id: set.id, name: "Daily set" },
      { id: lunch.id, name: "Lunch" },
    ]);
    const after = await styles.manageCustomerMenuStyle(tx, lunch.id, terrace, {
      action: "make-default",
    });
    expect(after.filter((style) => style.isDefault).map(({ id }) => id)).toEqual([terrace]);
    expect(await styles.customerMenuAppearanceFor(tx, lunch.id)).toEqual({ pageColor: "#1f2928" });
    expect(await styles.customerMenuAppearanceFor(tx, dinner.id)).toEqual({ pageColor: "#ffffff" });
  });
});

it("keeps styles in use and clears archived references when deleting an unused style", async () => {
  const { lunch, dinner, set, base, terrace } = await fixture();
  const manage = (styleId: string) =>
    withTransaction(fx.db, (tx) =>
      styles.manageCustomerMenuStyle(tx, lunch.id, styleId, { action: "delete" }),
    );
  await expect(manage(base)).rejects.toMatchObject({
    code: "customer_menu.style_is_default",
    params: { menus: ["Daily set", "Dinner", "Lunch"] },
  });
  const heldBy = inArray(menus.id, [dinner.id, set.id]);
  await fx.db.update(menus).set({ customerMenuStyleId: terrace }).where(heldBy);
  await expect(manage(terrace)).rejects.toMatchObject({
    code: "customer_menu.style_in_use",
    params: { menus: ["Daily set", "Dinner"] },
  });
  await fx.db.update(menus).set({ active: false }).where(heldBy);
  const remaining = await manage(terrace);
  expect(remaining.map(({ id }) => id)).toEqual([base]);
  const [archived] = await fx.db.select().from(menus).where(eq(menus.id, dinner.id));
  expect(archived?.customerMenuStyleId).toBeNull();
});

it("renames a style, refusing a blank name or one another style holds in any case", async () => {
  const { lunch, base, terrace } = await fixture();
  const rename = (name: string) =>
    withTransaction(fx.db, (tx) =>
      styles.manageCustomerMenuStyle(tx, lunch.id, terrace, { action: "rename", name }),
    );
  await expect(rename("   ")).rejects.toMatchObject({
    code: "management.request_invalid",
    params: { field: "name" },
  });
  await expect(rename(" DEFAULT ")).rejects.toMatchObject({
    code: "customer_menu.style_name_taken",
    params: { field: "name" },
  });
  const renamed = await rename("  Garden  ");
  expect(renamed.map(({ id, name }) => ({ id, name }))).toEqual([
    { id: base, name: "Default" },
    { id: terrace, name: "Garden" },
  ]);
  const [stored] = await fx.db
    .select({ nameKey: customerMenuStyles.nameKey })
    .from(customerMenuStyles)
    .where(eq(customerMenuStyles.id, terrace));
  expect(stored?.nameKey).toBe("garden");
});

it("takes a logo from the image library and refuses one that is not there", async () => {
  const { lunch, terrace } = await fixture();
  const libraryLogo = `${"f".repeat(64)}.png`;
  await seedPhotoMetadata(fx.db, { filename: libraryLogo, names: {} });
  const saved = await withTransaction(fx.db, (tx) =>
    styles.writeCustomerMenuStyle(tx, lunch.id, terrace, { logoImage: libraryLogo }),
  );
  expect(saved.appearance).toEqual({ logoImage: libraryLogo });
  await expect(
    withTransaction(fx.db, (tx) =>
      styles.writeCustomerMenuStyle(tx, lunch.id, terrace, {
        pageColor: "#000000",
        logoImage: `${"e".repeat(64)}.png`,
      }),
    ),
  ).rejects.toMatchObject({ code: "management.request_invalid", params: { field: "logoImage" } });
  const [stored] = await fx.db
    .select({ appearance: customerMenuStyles.appearance, logoImage: customerMenuStyles.logoImage })
    .from(customerMenuStyles)
    .where(eq(customerMenuStyles.id, terrace));
  expect(stored).toEqual({ appearance: {}, logoImage: libraryLogo });
});
