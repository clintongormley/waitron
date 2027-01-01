import { addShortcut } from "../test/menu-home-fixture.js";
import { seedPerson, seedPhotoMetadata } from "@waitron/db/testing/seed.js";
import { beforeEach, describe, expect, it } from "vitest";
import {
  readActivityForSubject,
  activityLog,
  categories,
  extraListItems,
  extraLists,
  mediaImages,
  menuItems,
  menuItemVariantOverrides,
  menuReleases,
  products,
  sectionMembers,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useMenuDb } from "../test/fixtures.js";
import { menusFixture, product, section } from "../test/menus-fixture.js";
import {
  deleteProducts,
  deleteMenu,
  menusDependingOnDelete,
  assertProductWritable,
  assertOffPublishedMenus,
  publishedMenusHolding,
} from "./delete.js";
import { addMember, createSectionIn, removeMember } from "./sections.js";
import { saveMenuStructure } from "./menu-structure-save.js";
import { readMenuStructure } from "./menu-structure.js";
import {
  insertVersion,
  patchLiveMenu,
  previewMenu,
  publishMenu,
  readLiveMenu,
} from "./menu-publication.js";
import {
  cancelMenuPublication,
  queueMenuPublication,
  rescheduleMenuPublication,
} from "./menu-schedule.js";
import { eq } from "drizzle-orm";
import { listProductVariants, setProductVariants } from "./variants.js";
import { readProductEditor, saveProductEditor } from "./product-editor.js";
import { moveProductItems, deleteProductItems, setProductAvailability } from "./product-items.js";
import { createExtraList, getExtraList, updateExtraList } from "./extras.js";
import { offerOf } from "../test/menus-fixture.js";
import { createMenu, deactivateMenu, updateMenuItem, updateProduct } from "./operations.js";

import { createCategory } from "./categories.js";
import { saveMenuHome } from "./menu-home.js";

const fx = useMenuDb();
beforeEach(async () => {
  await seedPerson(fx.db, { id: "person-1", displayName: "Test person-1" });
});

const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(fx.db, fn);
const T0 = new Date("2026-10-08T10:00:00.000Z");
const later = new Date("2026-10-09T10:00:00.000Z");

async function publish(menuId: string, at = T0) {
  const { hash } = await app((tx) => previewMenu(tx, menuId));
  return app((tx) => publishMenu(tx, menuId, hash, "person-1", { at }));
}
async function queue(menuId: string, activatesAt: Date) {
  const { hash } = await app((tx) => previewMenu(tx, menuId));
  return app((tx) => queueMenuPublication(tx, menuId, hash, activatesAt, "person-1", { at: T0 }));
}
const holding = (ids: string[], at = T0) => app((tx) => publishedMenusHolding(tx, ids, at));
const menuIds = async (id: string, at = T0) => (await holding([id], at)).get(id)?.map((m) => m.id);

it.each([
  "dish",
  "dish with a photo in the delete request",
  "variant",
  "variant deleted by its own id",
])("lets the photo be deleted separately after deleting a %s", async (kind) => {
  const f = await menusFixture(fx.db);
  const photo = `${"b".repeat(64)}.png`;
  const id = kind.startsWith("dish") ? f.lemonade : f.large;
  await seedPhotoMetadata(fx.db, { filename: photo, names: {} });
  await app((tx) => updateProduct(tx, id, { image: photo }));
  const deletePhoto = () =>
    app((tx) => tx.delete(mediaImages).where(eq(mediaImages.filename, photo)).returning());
  await expect(deletePhoto()).rejects.toThrow("products_media_image_fk");

  if (kind === "dish") await app((tx) => deleteProducts(tx, [id], "person-1"));
  else if (kind === "dish with a photo in the delete request")
    await app((tx) => updateProduct(tx, id, { active: false, image: photo }));
  else if (kind === "variant deleted by its own id") await app((tx) => deleteProducts(tx, [id]));
  else {
    const [variant] = await app((tx) => listProductVariants(tx, f.lemonade));
    await app((tx) => setProductVariants(tx, f.lemonade, [{ ...variant!, active: false }], "en"));
  }

  expect(await deletePhoto()).toEqual([expect.objectContaining({ filename: photo })]);
});

it("names the published grandparent after the middle draft drops Drinks", async () => {
  const f = await menusFixture(fx.db);
  const dropDrinks = async (menuId: string) => {
    const { root, rootSectionId } = await app((tx) => readMenuStructure(tx, menuId));
    const drinks = root.members.find(
      ({ ref }) => ref.kind === "section" && ref.sectionId === f.drinks,
    )!;
    await app((tx) => removeMember(tx, rootSectionId, drinks.id));
  };
  await dropDrinks(f.dinner);
  await app((tx) => addMember(tx, f.dinnerRoot, section(f.lunchRoot)));
  await publish(f.drinksMenu);
  await publish(f.lunch);
  await publish(f.dinner);
  await dropDrinks(f.lunch);
  expect(await app((tx) => menusDependingOnDelete(tx, f.drinksMenu, T0))).toEqual([
    { id: f.dinner, name: "Dinner Menu" },
    { id: f.lunch, name: "Lunch Menu" },
  ]);
});

it.each(["published", "queued"])(
  "names a %s parent after its draft drops the include",
  async (edition) => {
    const f = await menusFixture(fx.db);
    const member = await app((tx) => addMember(tx, f.dinnerRoot, section(f.lunchRoot)));
    if (edition === "published") await publish(f.dinner);
    else await queue(f.dinner, later);
    await app((tx) => removeMember(tx, f.dinnerRoot, member.id));
    expect(await app((tx) => menusDependingOnDelete(tx, f.lunch, T0))).toEqual([
      { id: f.dinner, name: "Dinner Menu" },
    ]);
  },
);

it("names a set menu's direct holder and the menu that includes it", async () => {
  const f = await menusFixture(fx.db);
  const holders = await app(async (tx) => {
    const set = await createMenu(tx, {
      name: "Daily",
      kind: "set_menu",
      setPrice: "14.00",
    });
    await addMember(tx, f.lunchRoot, { kind: "set_menu", menuId: set.id });
    await addMember(tx, f.dinnerRoot, section(f.lunchRoot));
    return menusDependingOnDelete(tx, set.id, T0);
  });
  expect(holders).toEqual([
    { id: f.dinner, name: "Dinner Menu" },
    { id: f.lunch, name: "Lunch Menu" },
  ]);
});

it("removes a deleted set menu’s placement from the holder’s draft", async () => {
  const f = await menusFixture(fx.db);
  const set = await app(async (tx) => {
    const set = await createMenu(tx, {
      name: "Daily",
      kind: "set_menu",
      setPrice: "14.00",
    });
    await addMember(tx, f.lunchRoot, { kind: "set_menu", menuId: set.id });
    return set;
  });
  const read = () => app((tx) => readMenuStructure(tx, f.lunch));
  expect((await read()).nodes.map(({ ref }) => ref)).toContainEqual({
    kind: "set_menu",
    menuId: set.id,
  });
  await app((tx) => deleteMenu(tx, set.id, "person-1"));
  const draft = await read();
  expect(draft.nodes.some(({ ref }) => ref.kind === "set_menu")).toBe(false);
  expect(draft.nodes.map(({ ref }) => ref)).toContainEqual(product(f.soup));
});

it("takes a deleted included menu out of a current draft even if a deleted menu also included it", async () => {
  const f = await menusFixture(fx.db);
  const refs = async () =>
    (await app((tx) => readMenuStructure(tx, f.dinner))).nodes.map(({ ref }) => ref);
  expect(await refs()).toContainEqual(section(f.drinks));

  await app((tx) => deleteMenu(tx, f.lunch, "person-1"));
  await app((tx) => deleteMenu(tx, f.drinksMenu, "person-1"));

  expect(await refs()).toEqual([section(f.mains)]);
});

it("excludes inactive parents from the draft structure and publication advice", async () => {
  const f = await menusFixture(fx.db);
  const read = () => app((tx) => readMenuStructure(tx, f.lunch));
  await app((tx) => addMember(tx, f.dinnerRoot, section(f.lunchRoot)));
  await publish(f.lunch);
  await publish(f.dinner);
  await app((tx) => updateProduct(tx, f.soup, { unitPrice: "9.00" }));
  const alsoOn = async () => (await app((tx) => previewMenu(tx, f.lunch))).changes[0]?.alsoOn;
  const parents = (await read()).includedBy;
  expect([parents, await alsoOn()]).toEqual([
    [{ id: f.dinner, name: "Dinner Menu" }],
    ["Dinner Menu"],
  ]);
  await app((tx) => deactivateMenu(tx, f.dinner));
  expect([(await read()).includedBy, await alsoOn()]).toEqual([[], undefined]);
});

it("keeps a published include of an inactive menu until the parent is republished", async () => {
  const f = await menusFixture(fx.db);
  const parent = await app((tx) => createMenu(tx, { name: "Evening" }));
  const root = (await app((tx) => readMenuStructure(tx, parent.id))).rootSectionId;
  await app((tx) => addMember(tx, root, section(f.lunchRoot)));
  await publish(parent.id);
  await app((tx) => deactivateMenu(tx, f.lunch));
  const at = new Date(T0.getTime() + 1000);
  const correction = await app(async (tx) =>
    patchLiveMenu(
      tx,
      parent.id,
      [
        {
          target: { kind: "offer", menuItemId: await offerOf(tx, parent.id, f.soup) },
          field: "price",
          value: "8.00",
        },
      ],
      "person-1",
      { at },
    ),
  );
  const saved = await app((tx) => readLiveMenu(tx, parent.id, at));
  expect(saved?.versionId).toBe(correction.versionId);
  expect(saved?.document.includedMenuHashes).toHaveProperty(f.lunch);
  await publish(parent.id, new Date(at.getTime() + 1000));
  const replaced = await app((tx) => readLiveMenu(tx, parent.id, later));
  expect(replaced?.document.includedMenuHashes).not.toHaveProperty(f.lunch);
});

it("refuses changes to an inactive menu's draft, device home and publications", async () => {
  const f = await menusFixture(fx.db);
  await publish(f.lunch);
  const offer = await app(async (tx) => {
    const offer = await offerOf(tx, f.lunch, f.soup);
    await addShortcut(tx, f.lunch, product(f.soup));
    return offer;
  });
  const queued = await queue(f.lunch, later);
  await app(async (tx) => {
    await deactivateMenu(tx, f.lunch);
    for (const write of [
      () => saveMenuStructure(tx, f.lunch, { rows: [], prices: [] }),
      () => createSectionIn(tx, f.lunchRoot, { internalName: "Desserts" }),
      () => updateMenuItem(tx, f.lunch, offer, { grossPrice: "9.00" }),
      () => saveMenuHome(tx, f.lunch, { order: "menu_first", shortcuts: [] }),
      () => cancelMenuPublication(tx, f.lunch, queued.versionId, "person-1", T0),
      () => rescheduleMenuPublication(tx, f.lunch, queued.versionId, later, "person-1", { at: T0 }),
      () =>
        patchLiveMenu(
          tx,
          f.lunch,
          [{ target: { kind: "offer", menuItemId: offer }, field: "price", value: "8.00" }],
          "person-1",
          { at: T0 },
        ),
    ])
      await expect(write()).rejects.toMatchObject({ code: "menu.deleted" });
  });
});

describe("publishedMenusHolding", () => {
  it("names the live menu for a dish, its variant and an extras item", async () => {
    const f = await menusFixture(fx.db);
    await publish(f.lunch);
    for (const id of [f.lemonade, f.large, f.extraLemon])
      expect(await menuIds(id)).toEqual([f.lunch]);
    expect(await menuIds(f.burger)).toBeUndefined();
  });

  it("names the live menu for a product present only in its stored home shortcuts", async () => {
    const f = await menusFixture(fx.db);
    const { document } = await app((tx) => previewMenu(tx, f.lunch));
    const shortcutOnly = {
      ...document,
      root: { members: [] },
      offers: {},
      home: {
        ...document.home,
        shortcuts: [product(f.soup), { kind: "empty" as const }],
      },
    };
    await app(async (tx) => {
      const versionId = await insertVersion(tx, {
        menuId: f.lunch,
        number: 1,
        document: shortcutOnly,
        contentHash: "shortcut-only",
        createdAt: T0,
        createdBy: "person-1",
      });
      await tx
        .insert(menuReleases)
        .values({ menuId: f.lunch, versionId, state: "live", activatesAt: T0 });
    });
    expect(await menuIds(f.soup)).toEqual([f.lunch]);
    expect(await menuIds(f.lemonade)).toBeUndefined();
  });

  it("returns no holdings for an empty request", async () => {
    const f = await menusFixture(fx.db);
    await publish(f.lunch);
    expect(await holding([])).toEqual(new Map());
    await app((tx) => assertOffPublishedMenus(tx, []));
  });

  it("deduplicates live and future holdings and orders menus by their staff names", async () => {
    const f = await menusFixture(fx.db);
    await publish(f.lunch);
    await app((tx) => addMember(tx, f.lunchRoot, product(f.burger)));
    await queue(f.lunch, later);
    await publish(f.dinner);
    expect((await holding([f.lemonade, f.lemonade])).get(f.lemonade)).toEqual([
      { id: f.dinner, name: "Dinner Menu" },
      { id: f.lunch, name: "Lunch Menu" },
    ]);
  });

  it("does not count a draft or an obsolete published version", async () => {
    const f = await menusFixture(fx.db);
    expect(await menuIds(f.soup)).toBeUndefined();
    await publish(f.lunch);
    const { root } = await app((tx) => readMenuStructure(tx, f.lunch));
    const soup = root.members.find(
      (member) => member.ref.kind === "product" && member.ref.productId === f.soup,
    )!;
    await app((tx) => removeMember(tx, f.lunchRoot, soup.id));
    expect(await menuIds(f.soup)).toEqual([f.lunch]);
    await publish(f.lunch, new Date(T0.getTime() + 60_000));
    expect(await menuIds(f.soup, new Date(T0.getTime() + 120_000))).toBeUndefined();
    expect(await menuIds(f.lemonade)).toEqual([f.lunch]);
  });

  it("does not count an older overdue queued version after a newer queued version becomes live", async () => {
    const f = await menusFixture(fx.db);
    await queue(f.lunch, later);
    const { root } = await app((tx) => readMenuStructure(tx, f.lunch));
    const soup = root.members.find(
      (member) => member.ref.kind === "product" && member.ref.productId === f.soup,
    )!;
    await app((tx) => removeMember(tx, f.lunchRoot, soup.id));
    const newest = new Date(later.getTime() + 60_000);
    await queue(f.lunch, newest);
    expect(await menuIds(f.soup, later)).toEqual([f.lunch]);
    expect(await menuIds(f.soup, newest)).toBeUndefined();
    expect(await menuIds(f.lemonade, newest)).toEqual([f.lunch]);
  });

  it("counts a dish, a variant and an extras item on a version queued for later", async () => {
    const f = await menusFixture(fx.db);
    await queue(f.lunch, later);
    for (const id of [f.lemonade, f.large, f.extraLemon])
      expect(await menuIds(id)).toEqual([f.lunch]);
  });

  it("counts a queued version whose time has come before it is settled", async () => {
    const f = await menusFixture(fx.db);
    await queue(f.dinner, later);
    expect(await menuIds(f.burger, later)).toEqual([f.dinner]);
    expect(await menuIds(f.burger, new Date(later.getTime() + 60_000))).toEqual([f.dinner]);
  });

  it("does not count a cancelled queued version", async () => {
    const f = await menusFixture(fx.db);
    const edition = await queue(f.dinner, later);
    await app((tx) => cancelMenuPublication(tx, f.dinner, edition.versionId, "person-1", T0));
    expect(await menuIds(f.burger)).toBeUndefined();
    expect(await menuIds(f.burger, new Date(later.getTime() + 60_000))).toBeUndefined();
  });

  it("does not count an inactive menu's live version", async () => {
    const f = await menusFixture(fx.db);
    await publish(f.dinner);
    await app((tx) => deactivateMenu(tx, f.dinner));
    expect(await menuIds(f.burger)).toBeUndefined();
  });
});

it.each([T0, later, new Date(later.getTime() + 60_000)])(
  "does not count an inactive menu's queued version at %s",
  async (at) => {
    const f = await menusFixture(fx.db);
    await queue(f.dinner, later);
    await app((tx) => deactivateMenu(tx, f.dinner));
    expect(await menuIds(f.burger, at)).toBeUndefined();
  },
);

describe("assertOffPublishedMenus", () => {
  it("refuses with the products and menus", async () => {
    const f = await menusFixture(fx.db);
    await publish(f.lunch);
    await expect(
      app((tx) => assertOffPublishedMenus(tx, [f.lemonade, f.burger, f.lemonade])),
    ).rejects.toMatchObject({
      code: "product.on_live_menu",
      params: {
        products: [{ id: f.lemonade, name: "Lemonade" }],
        menus: [{ id: f.lunch, name: "Lunch Menu" }],
      },
    });
  });
  it("names each blocked product and deduplicates menus shared by several products", async () => {
    const f = await menusFixture(fx.db);
    await publish(f.lunch);
    await publish(f.dinner);
    await expect(
      app((tx) => assertOffPublishedMenus(tx, [f.lemonade, f.large, f.extraLemon])),
    ).rejects.toMatchObject({
      code: "product.on_live_menu",
      params: {
        products: [
          { id: f.lemonade, name: "Lemonade" },
          { id: f.large, name: "Large" },
          { id: f.extraLemon, name: "Extra lemon" },
        ],
        menus: [
          { id: f.dinner, name: "Dinner Menu" },
          { id: f.lunch, name: "Lunch Menu" },
        ],
      },
    });
  });
  it("passes a product no published menu includes", async () => {
    const f = await menusFixture(fx.db);
    await publish(f.lunch);
    await app((tx) => assertOffPublishedMenus(tx, [f.burger]));
  });
});

const deletedProductRefusal = (productId: string) => ({
  code: "product.deleted",
  params: { productId },
});
const switchOff = (id: string) =>
  app((tx) => tx.update(products).set({ active: false }).where(eq(products.id, id)));
const row = async (id: string) =>
  (await app((tx) => tx.select().from(products).where(eq(products.id, id))))[0];
const snapshot = () =>
  app(async (tx) => ({
    products: await tx.select().from(products),
    categories: await tx.select().from(categories),
    extras: await tx.select().from(extraListItems),
    members: await tx.select().from(sectionMembers),
    menuItems: await tx.select().from(menuItems),
    variantPrices: await tx.select().from(menuItemVariantOverrides),
  }));
const blocked = (f: Awaited<ReturnType<typeof menusFixture>>) => ({
  code: "product.on_live_menu",
  params: {
    products: [
      { id: f.lemonade, name: "Lemonade" },
      { id: f.large, name: "Large" },
    ],
    menus: [{ id: f.lunch, name: "Lunch Menu" }],
  },
});

describe("deleting products", () => {
  it("archives a product and its variants and removes draft placements", async () => {
    const f = await menusFixture(fx.db);
    expect((await row(f.lemonade))!.active).toBe(true);
    expect((await row(f.large))!.active).toBe(true);
    expect(
      await app((tx) =>
        tx.select().from(sectionMembers).where(eq(sectionMembers.productId, f.lemonade)),
      ),
    ).toHaveLength(1);
    await app((tx) => updateProduct(tx, f.lemonade, { active: false }));
    expect((await row(f.lemonade))!.active).toBe(false);
    expect((await app((tx) => listProductVariants(tx, f.lemonade))).map((v) => v.active)).toEqual([
      false,
    ]);
    expect(
      await app((tx) =>
        tx.select().from(sectionMembers).where(eq(sectionMembers.productId, f.lemonade)),
      ),
    ).toEqual([]);
  });
  it("takes an archived product out of extras lists", async () => {
    const f = await menusFixture(fx.db);
    expect(
      await app((tx) =>
        tx.select().from(extraListItems).where(eq(extraListItems.productId, f.extraLemon)),
      ),
    ).toHaveLength(1);
    await app((tx) => deleteProducts(tx, [f.extraLemon]));
    expect((await row(f.extraLemon))!.active).toBe(false);
    expect(
      await app((tx) =>
        tx.select().from(extraListItems).where(eq(extraListItems.productId, f.extraLemon)),
      ),
    ).toEqual([]);
  });
  it("refuses an archive with a simultaneous name edit without changing any state", async () => {
    const f = await menusFixture(fx.db);
    await publish(f.lunch);
    const before = await snapshot();
    await expect(
      app((tx) => updateProduct(tx, f.lemonade, { name: "Renamed", active: false })),
    ).rejects.toMatchObject(blocked(f));
    expect(await snapshot()).toEqual(before);
  });
  it("refuses reactivation and any other edit of an archived product", async () => {
    const f = await menusFixture(fx.db);
    await app((tx) => updateProduct(tx, f.burger, { active: false }));
    const before = await row(f.burger);
    for (const patch of [{ active: true }, { unitPrice: "9" }])
      await expect(app((tx) => updateProduct(tx, f.burger, patch))).rejects.toMatchObject(
        deletedProductRefusal(f.burger),
      );
    expect(await row(f.burger)).toEqual(before);
  });
  it("refuses editing an active variant whose parent is archived", async () => {
    const f = await menusFixture(fx.db);
    await switchOff(f.lemonade);
    const before = await row(f.large);
    await expect(app((tx) => updateProduct(tx, f.large, { unitPrice: "3" }))).rejects.toMatchObject(
      deletedProductRefusal(f.large),
    );
    expect(await row(f.large)).toEqual(before);
  });
  it("refuses a batch naming an active variant whose parent was deleted", async () => {
    const f = await menusFixture(fx.db);
    await switchOff(f.lemonade);
    const before = [await row(f.burger), await row(f.large)];
    expect(before[1]).toMatchObject({ active: true, available: true });
    await expect(
      app((tx) => setProductAvailability(tx, [f.burger, f.large], false)),
    ).rejects.toMatchObject(deletedProductRefusal(f.large));
    expect([await row(f.burger), await row(f.large)]).toEqual(before);
  });
  it("refuses editor saves of an archived product", async () => {
    const f = await menusFixture(fx.db);
    await app((tx) => updateProduct(tx, f.burger, { active: false }));
    const value = await app((tx) => readProductEditor(tx, f.burger));
    await expect(
      app((tx) => saveProductEditor(tx, f.burger, { ...value, active: true }, "en")),
    ).rejects.toMatchObject(deletedProductRefusal(f.burger));
    expect(await app((tx) => readProductEditor(tx, f.burger))).toEqual(value);
  });
  it("a deleting editor save releases photos without saving the other draft changes", async () => {
    const f = await menusFixture(fx.db);
    const value = await app((tx) => readProductEditor(tx, f.lemonade));
    await app((tx) =>
      saveProductEditor(
        tx,
        f.lemonade,
        {
          ...value,
          active: false,
          name: "Renamed",
          variants: value.variants.map((v) => ({ ...v, name: `${v.name} x` })),
        },
        "en",
      ),
    );
    const after = await app((tx) => readProductEditor(tx, f.lemonade));
    expect(after).toEqual({
      ...value,
      active: false,
      image: null,
      variants: [],
    });
    expect(await app((tx) => listProductVariants(tx, f.lemonade))).toEqual(
      value.variants.map((v) => ({ ...v, active: false, image: null })),
    );
  });
  it("refuses a bulk folder deletion atomically when one contained family is live", async () => {
    const f = await menusFixture(fx.db);
    await publish(f.lunch);
    const before = await snapshot();
    await expect(
      app((tx) =>
        deleteProductItems(tx, { productIds: [f.burger], categoryIds: [f.softDrinks] }, "delete"),
      ),
    ).rejects.toMatchObject({
      code: "product.on_live_menu",
      params: {
        products: expect.arrayContaining([
          { id: f.lemonade, name: "Lemonade" },
          { id: f.large, name: "Large" },
          { id: f.lager, name: "Lager" },
          { id: f.soup, name: "Soup" },
          { id: f.extraLemon, name: "Extra lemon" },
        ]),
        menus: [{ id: f.lunch, name: "Lunch Menu" }],
      },
    });
    expect(await snapshot()).toEqual(before);
  });
  it("a folder delete skips an already archived family still present on a live menu", async () => {
    const f = await menusFixture(fx.db);
    await publish(f.lunch);
    await switchOff(f.lemonade);
    const before = await snapshot();
    await app((tx) =>
      deleteProductItems(tx, { productIds: [f.lemonade], categoryIds: [] }, "move_up"),
    );
    expect(await snapshot()).toEqual(before);
  });
  it("preserves each caller's missing-product refusal", async () => {
    const f = await menusFixture(fx.db);
    const value = await app((tx) => readProductEditor(tx, f.burger));
    await expect(app((tx) => saveProductEditor(tx, "missing", value, "en"))).rejects.toMatchObject({
      code: "product.not_found",
      params: { productId: "missing" },
    });
    await expect(
      app((tx) => deleteProductItems(tx, { productIds: ["missing"], categoryIds: [] }, "delete")),
    ).rejects.toMatchObject({ code: "product.not_found", params: { productId: "missing" } });
  });
});

describe("deletion boundaries", () => {
  it("archives a variant alone and removes its draft price without removing its parent", async () => {
    const f = await menusFixture(fx.db);
    await app(async (tx) => {
      await tx.insert(menuItemVariantOverrides).values({
        menuItemId: await offerOf(tx, f.lunch, f.lemonade),
        productId: f.lemonade,
        variantId: f.large,
        price: 450,
      });
    });
    expect(await app((tx) => tx.select().from(menuItemVariantOverrides))).toHaveLength(1);
    const parent = await row(f.lemonade);
    await app((tx) => deleteProducts(tx, [f.large, f.large]));
    expect((await row(f.large))!.active).toBe(false);
    expect(await row(f.lemonade)).toEqual(parent);
    expect(await app((tx) => tx.select().from(menuItemVariantOverrides))).toEqual([]);
    expect(
      await app((tx) =>
        tx.select().from(sectionMembers).where(eq(sectionMembers.productId, f.lemonade)),
      ),
    ).toHaveLength(1);
  });
  it("the writable guard permits an active product and leaves missing rows to callers", async () => {
    const f = await menusFixture(fx.db);
    await app(async (tx) => {
      await assertProductWritable(tx, f.burger);
      await assertProductWritable(tx, "missing");
      await updateProduct(tx, f.burger, { name: "Cheeseburger" });
    });
    expect((await row(f.burger))!.name).toBe("Cheeseburger");
    await app((tx) => updateProduct(tx, f.burger, { active: false }));
    await expect(app((tx) => assertProductWritable(tx, f.burger))).rejects.toMatchObject(
      deletedProductRefusal(f.burger),
    );
    await switchOff(f.lemonade);
    await expect(app((tx) => assertProductWritable(tx, f.large))).rejects.toMatchObject(
      deletedProductRefusal(f.large),
    );
  });
  it("an empty or missing archive request writes nothing", async () => {
    await menusFixture(fx.db);
    const before = await snapshot();
    await app(async (tx) => {
      await deleteProducts(tx, []);
      await deleteProducts(tx, ["missing"]);
    });
    expect(await snapshot()).toEqual(before);
  });
});

describe("variants and extras", () => {
  it("refuses switching an archived variant back on at its body position", async () => {
    const f = await menusFixture(fx.db);
    await app((tx) => updateProduct(tx, f.large, { active: false }));
    const [large] = await app((tx) => listProductVariants(tx, f.lemonade));
    const before = await snapshot();
    await expect(
      app((tx) =>
        setProductVariants(
          tx,
          f.lemonade,
          [
            { ...large!, id: undefined, name: "Small", active: true },
            { ...large!, active: true },
          ],
          "en",
        ),
      ),
    ).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: f.large, field: "variants.1.active" },
    });
    expect(await snapshot()).toEqual(before);
  });

  it("leaves every archived variant column unchanged while retaining body positions", async () => {
    const f = await menusFixture(fx.db);
    const [large] = await app((tx) => listProductVariants(tx, f.lemonade));
    await app((tx) =>
      setProductVariants(
        tx,
        f.lemonade,
        [large!, { ...large!, id: undefined, name: "Small" }],
        "en",
      ),
    );
    await app((tx) => updateProduct(tx, f.large, { active: false }));
    const before = await row(f.large);
    const [, small] = await app((tx) => listProductVariants(tx, f.lemonade));
    await app((tx) =>
      setProductVariants(
        tx,
        f.lemonade,
        [
          { ...small!, name: "Medium" },
          {
            ...large!,
            active: false,
            name: "Changed",
            customerName: { es: "No English" },
            kitchenName: "CHANGED",
            image: "changed.jpg",
            unitPrice: "99.00",
            available: false,
          },
          { ...large!, id: undefined, name: "Tiny" },
        ],
        "en",
      ),
    );
    expect(await row(f.large)).toEqual(before);
    const rows = await app((tx) =>
      tx.select().from(products).where(eq(products.parentId, f.lemonade)),
    );
    expect(rows.find((v) => v.id === small!.id)).toMatchObject({ name: "Medium", variantOrder: 0 });
    expect(rows.find((v) => v.name === "Tiny")).toMatchObject({ active: true, variantOrder: 2 });
  });

  it("writes nothing to an omitted already archived variant", async () => {
    const f = await menusFixture(fx.db);
    await app((tx) => updateProduct(tx, f.large, { active: false }));
    const before = await row(f.large);
    await app((tx) =>
      setProductVariants(
        tx,
        f.lemonade,
        [
          {
            name: "Small",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "2.00",
            available: true,
          },
        ],
        "en",
      ),
    );
    expect(await row(f.large)).toEqual(before);
  });

  it("refuses a variants write to an archived parent", async () => {
    const f = await menusFixture(fx.db);
    await app((tx) => updateProduct(tx, f.lemonade, { active: false }));
    const before = await snapshot();
    await expect(app((tx) => setProductVariants(tx, f.lemonade, [], "en"))).rejects.toMatchObject(
      deletedProductRefusal(f.lemonade),
    );
    expect(await snapshot()).toEqual(before);
  });

  it.each(["live", "scheduled"] as const)(
    "keeps an omitted variant but refuses deleting it on a %s menu",
    async (publication) => {
      const f = await menusFixture(fx.db);
      if (publication === "live") await publish(f.lunch);
      else await queue(f.lunch, new Date(Date.now() + 86_400_000));
      const [large] = await app((tx) => listProductVariants(tx, f.lemonade));
      const before = await snapshot();
      expect(await app((tx) => setProductVariants(tx, f.lemonade, [], "en"))).toEqual([large]);
      expect(await snapshot()).toEqual(before);
      const inputs = [{ ...large!, active: false, name: "Changed" }];
      await expect(
        app((tx) => setProductVariants(tx, f.lemonade, inputs, "en")),
      ).rejects.toMatchObject({
        code: "product.on_live_menu",
        params: {
          products: [{ id: f.large, name: "Large" }],
          menus: [{ id: f.lunch, name: "Lunch Menu" }],
        },
      });
      expect(await snapshot()).toEqual(before);
    },
  );

  it.each(["explicit", "omitted"] as const)(
    "removes extras and draft prices only for explicit deletion (%s)",
    async (mode) => {
      const f = await menusFixture(fx.db);
      await app(async (tx) => {
        await createExtraList(tx, { name: "Sizes", items: [{ productId: f.large }] }, "en");
        await tx.insert(menuItemVariantOverrides).values({
          menuItemId: await offerOf(tx, f.lunch, f.lemonade),
          productId: f.lemonade,
          variantId: f.large,
          price: 450,
        });
      });
      const [large] = await app((tx) => listProductVariants(tx, f.lemonade));
      await app((tx) =>
        setProductVariants(
          tx,
          f.lemonade,
          mode === "explicit" ? [{ ...large!, active: false }] : [],
          "en",
        ),
      );
      if (mode === "omitted") {
        expect((await row(f.large))!.active).toBe(true);
        expect(
          await fx.db.select().from(extraListItems).where(eq(extraListItems.productId, f.large)),
        ).toHaveLength(1);
        expect(await fx.db.select().from(menuItemVariantOverrides)).toMatchObject([
          { variantId: f.large, price: 450 },
        ]);
        return;
      }
      expect((await row(f.large))!.active).toBe(false);
      expect(
        await app((tx) =>
          tx.select().from(extraListItems).where(eq(extraListItems.productId, f.large)),
        ),
      ).toEqual([]);
      expect(await app((tx) => tx.select().from(menuItemVariantOverrides))).toEqual([]);
    },
  );

  it.each(["create", "update"] as const)(
    "refuses an archived extras item in a %s body at its position atomically",
    async (mode) => {
      const f = await menusFixture(fx.db);
      await app((tx) => updateProduct(tx, f.extraLemon, { active: false }));
      const before = await app(async (tx) => ({
        lists: await tx.select().from(extraLists),
        items: await tx.select().from(extraListItems),
      }));
      const input = {
        name: "Changed extras",
        items: [{ productId: f.burger }, { productId: f.extraLemon }],
      };
      await expect(
        app((tx) =>
          mode === "create"
            ? createExtraList(tx, input, "en")
            : updateExtraList(tx, f.extrasList, input, "en"),
        ),
      ).rejects.toMatchObject({
        code: "product.deleted",
        params: { productId: f.extraLemon, field: "items.1.productId" },
      });
      expect(
        await app(async (tx) => ({
          lists: await tx.select().from(extraLists),
          items: await tx.select().from(extraListItems),
        })),
      ).toEqual(before);
    },
  );

  it("still creates and updates lists containing active variants and products", async () => {
    const f = await menusFixture(fx.db);
    const list = await app((tx) =>
      createExtraList(tx, { name: "Sizes", items: [{ productId: f.large }] }, "en"),
    );
    await app((tx) =>
      updateExtraList(
        tx,
        list.id,
        { name: "Extras changed", items: [{ productId: f.extraLemon }] },
        "en",
      ),
    );
    expect(await app((tx) => getExtraList(tx, list.id))).toMatchObject({
      name: "Extras changed",
      items: [{ productId: f.extraLemon }],
    });
  });
});

it.each(["create", "update"] as const)(
  "refuses an active extras variant whose parent is archived in a %s body atomically",
  async (mode) => {
    const f = await menusFixture(fx.db);
    await switchOff(f.lemonade);
    expect((await row(f.large))!.active).toBe(true);
    const before = await app(async (tx) => ({
      lists: await tx.select().from(extraLists),
      items: await tx.select().from(extraListItems),
      tree: await tx.select().from(products),
    }));
    const input = {
      name: "Changed parent-archived extras",
      items: [{ productId: f.burger }, { productId: f.large }],
    };
    await expect(
      app((tx) =>
        mode === "create"
          ? createExtraList(tx, input, "en")
          : updateExtraList(tx, f.extrasList, input, "en"),
      ),
    ).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: f.large, field: "items.1.productId" },
    });
    expect(
      await app(async (tx) => ({
        lists: await tx.select().from(extraLists),
        items: await tx.select().from(extraListItems),
        tree: await tx.select().from(products),
      })),
    ).toEqual(before);
  },
);

it.each(["create", "update"] as const)(
  "keeps a variant with an active parent eligible for an extras %s",
  async (mode) => {
    const f = await menusFixture(fx.db);
    const input = {
      name: "Active parent extras",
      items: [{ productId: f.burger }, { productId: f.large }],
    };
    const saved = await app((tx) =>
      mode === "create"
        ? createExtraList(tx, input, "en")
        : updateExtraList(tx, f.extrasList, input, "en"),
    );
    expect(
      (await app((tx) => getExtraList(tx, saved.id))).items.map((item) => item.productId),
    ).toEqual([f.burger, f.large]);
  },
);

it("still moves a deleted product into a folder and out of it", async () => {
  const f = await menusFixture(fx.db);
  await app((tx) => updateProduct(tx, f.burger, { categoryId: null }));
  await app((tx) => deleteProducts(tx, [f.burger]));
  await app((tx) =>
    moveProductItems(tx, { productIds: [f.burger], categoryIds: [] }, f.softDrinks),
  );
  expect(await row(f.burger)).toMatchObject({ active: false, categoryId: f.softDrinks });
  await app((tx) => moveProductItems(tx, { productIds: [f.burger], categoryIds: [] }, null));
  expect(await row(f.burger)).toMatchObject({ active: false, categoryId: null });
});

it("lets an active variant reuse an archived variant's staff name while preserving the archived row", async () => {
  const f = await menusFixture(fx.db);
  const [large] = await app((tx) => listProductVariants(tx, f.lemonade));
  await app((tx) => deleteProducts(tx, [f.large]));
  const before = await row(f.large);
  await app((tx) =>
    setProductVariants(
      tx,
      f.lemonade,
      [
        { ...large!, active: false },
        { ...large!, id: undefined, active: true },
      ],
      "en",
    ),
  );
  expect(await row(f.large)).toEqual(before);
  const family = await app((tx) => listProductVariants(tx, f.lemonade));
  expect(family.filter((v) => v.active).map((v) => v.name)).toEqual(["Large"]);
  const current = family.find((v) => v.active)!;
  await expect(
    app((tx) =>
      setProductVariants(
        tx,
        f.lemonade,
        [{ ...large!, active: false }, current, { ...current, id: undefined }],
        "en",
      ),
    ),
  ).rejects.toMatchObject({ code: "product.name_taken" });
});

describe("product deletion history", () => {
  it.each(["person-1", null])(
    "records an archived product with its variants and person %s",
    async (personId) => {
      const f = await menusFixture(fx.db);
      if (personId !== null)
        await seedPerson(fx.db, { id: personId, displayName: "Archive manager" });
      await app(async (tx) => {
        const existing = await listProductVariants(tx, f.lemonade);
        await setProductVariants(
          tx,
          f.lemonade,
          [
            ...existing,
            {
              name: "Small",
              customerName: null,
              kitchenName: null,
              image: null,
              unitPrice: null,
              available: true,
            },
          ],
          "en",
        );
      });
      const variants = (await app((tx) => listProductVariants(tx, f.lemonade)))
        .filter((v) => v.active)
        .map((v) => v.id)
        .sort();
      await app((tx) => deleteProducts(tx, [f.lemonade], personId));
      const entries = await readActivityForSubject(fx.db, { kind: "product", id: f.lemonade });
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        kind: "product.deleted",
        personId,
        data: { name: "Lemonade", variantIds: variants },
      });
      await app((tx) => deleteProducts(tx, [f.lemonade], personId));
      expect(await readActivityForSubject(fx.db, { kind: "product", id: f.lemonade })).toEqual(
        entries,
      );
    },
  );
});

it("records each product once when a bulk folder deletion also selects its products", async () => {
  await menusFixture(fx.db);
  const ids = Array.from(
    { length: 1000 },
    (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  );
  const folder = await app((tx) => createCategory(tx, { name: "Bulk archive" }));
  await app(async (tx) => {
    for (let offset = 0; offset < ids.length; offset += 100)
      await tx.insert(products).values(
        ids.slice(offset, offset + 100).map((id, index) => ({
          id,
          name: `Archived dish ${offset + index}`,
          categoryId: folder.id,
          unitPrice: 100,
        })),
      );
    // Selecting the full set twice exposes repeats regardless of the folder query's row order.
    await deleteProductItems(tx, { productIds: ids, categoryIds: [folder.id] }, "delete");
  });
  expect(await readActivityForSubject(fx.db, { kind: "product", id: ids.at(-1)! })).toHaveLength(1);
  const events = await fx.db
    .select({ subjectId: activityLog.subjectId })
    .from(activityLog)
    .where(eq(activityLog.kind, "product.deleted"));
  expect(events.map((row) => row.subjectId).sort()).toEqual(ids);
});
