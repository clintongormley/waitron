import { addShortcut } from "../test/menu-home-fixture.js";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { menuItems, withTransaction, type Transaction } from "@waitron/db";
import type {
  IncludeFolder,
  MenuStructureMemberInput,
  MenuStructureSaveInput,
} from "@waitron/shared";
import { useMenuDb } from "../test/fixtures.js";
import { menusFixture, offerOf, product, section } from "../test/menus-fixture.js";
import { writeContentLanguages } from "./content-languages.js";
import { saveMenuStructure } from "./index.js";
import { readMenuHome } from "./menu-home.js";
import { readMenuStructure, requireMenuRoot } from "./menu-structure.js";
import { deleteProducts } from "./delete.js";
import {
  createMenu,
  deactivateMenu,
  listMenuOffers,
  menuPrices,
  updateMenuItem,
} from "./operations.js";
import { addMember, createSectionIn, readSection } from "./sections.js";
import { writeMenuVariantPrices } from "../test/menu-variant-prices.js";

const fx = useMenuDb();
const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(fx.db, fn);
const newId = () => crypto.randomUUID();
const member = (ref: ReturnType<typeof product>, id: string = newId()) => ({ id, ...ref });
const folder: IncludeFolder = { showAsFolder: true, overrides: {} };
const draftSection = (
  sectionId: string,
  rows: MenuStructureMemberInput[] = [],
  id: string = newId(),
) => ({
  id,
  kind: "section" as const,
  sectionId,
  internalName: "Owned section",
  names: {},
  image: null,
  color: null,
  rows,
});
const save = (menuId: string, draft: MenuStructureSaveInput) =>
  app((tx) => saveMenuStructure(tx, menuId, draft));

it("swaps same-product members, keeps a moved child and its offer, and syncs menus that include it", async () => {
  const f = await menusFixture(fx.db);
  const before = await app(async (tx) => {
    const parent = await createSectionIn(tx, f.lunchRoot, { internalName: "Old parent" });
    const child = await createSectionIn(tx, parent.id, { internalName: "Kept child" });
    const first = await addMember(tx, child.id, product(f.soup));
    const second = (await readMenuStructure(tx, f.lunch)).nodes.find(
      (row) => row.ref.kind === "product",
    )!;
    const childMember = (await readSection(tx, parent.id)).members[0]!;
    const shortcut = await addShortcut(tx, f.lunch, section(parent.id));
    await addMember(tx, f.dinnerRoot, section(f.lunchRoot));
    return {
      parent,
      child,
      first,
      second,
      childMember,
      shortcut,
      offer: await offerOf(tx, f.lunch, f.soup),
    };
  });
  const extra = member(product(f.extraLemon));
  expect(
    await save(f.lunch, {
      rows: [
        draftSection(
          before.child.id,
          [member(product(f.soup), before.second.memberId), extra],
          before.childMember.id,
        ),
        member(product(f.soup), before.first.id),
      ],
      prices: [{ productId: f.soup, price: "6.25" }],
    }),
  ).toEqual({ dropped: [] });
  const after = await app((tx) => readMenuStructure(tx, f.lunch));
  expect(after.nodes.map((node) => node.memberId)).toEqual([
    before.childMember.id,
    before.first.id,
  ]);
  expect(after.nodes[0]?.internalName).toBe("Owned section");
  await expect(app((tx) => readSection(tx, before.parent.id))).rejects.toMatchObject({
    code: "menu_section.not_found",
  });
  expect(after.nodes[0]?.children?.map((node) => node.memberId)).toEqual([
    before.second.memberId,
    extra.id,
  ]);
  expect(await app((tx) => offerOf(tx, f.lunch, f.soup))).toBe(before.offer);
  expect(
    (await fx.db.select().from(menuItems).where(eq(menuItems.id, before.offer)))[0]?.grossPrice,
  ).toBe(625);
  expect((await app((tx) => readMenuHome(tx, f.lunch))).shortcuts).toMatchObject([
    { memberId: before.shortcut.id, ref: { kind: "missing", name: "Lunch Menu › Old parent" } },
  ]);
  expect(
    (await app((tx) => listMenuOffers(tx, [f.dinner]))).map((offer) => offer.productId),
  ).toContain(f.extraLemon);
});

it("drops deleted placements and prices, a parent price with variants, and an unreachable price", async () => {
  const f = await menusFixture(fx.db);
  const include = { id: newId(), kind: "include" as const, menuId: f.drinksMenu, folder };
  const soup = member(product(f.soup));
  const lager = member(product(f.lager));
  const replaced = member(product(f.lemonade));
  const deletedSet = await app((tx) =>
    createMenu(tx, { name: "Old Set", kind: "set_menu", setPrice: "20" }),
  );
  const set = { id: newId(), kind: "set_menu" as const, menuId: deletedSet.id };
  await app(async (tx) => {
    await deactivateMenu(tx, deletedSet.id);
    await deleteProducts(tx, [f.soup]);
    await deactivateMenu(tx, f.drinksMenu);
  });
  expect(
    await save(f.lunch, {
      rows: [lager, include, soup, replaced, set],
      prices: [
        { productId: f.soup, price: "4.00" },
        { productId: f.lemonade, price: "5.00" },
        { productId: f.burger, price: "9.00" },
      ],
    }),
  ).toEqual({
    dropped: [
      { memberId: include.id, reason: "deleted" },
      { memberId: soup.id, reason: "deleted" },
      { memberId: set.id, reason: "deleted" },
      { productId: f.soup, reason: "deleted" },
      { productId: f.lemonade, reason: "has_variants" },
      { productId: f.burger, reason: "unreachable" },
    ],
  });
  expect(
    (await app((tx) => readMenuStructure(tx, f.lunch))).nodes.map((node) => node.memberId),
  ).toEqual([lager.id, replaced.id]);
});

it("recreates missing draft rows, uses draft translations on retained rows, and scopes and clears variant prices", async () => {
  const f = await menusFixture(fx.db);
  const kept = newId();
  const recreated = newId();
  const include = newId();
  const rows: MenuStructureMemberInput[] = [
    {
      id: include,
      kind: "include",
      menuId: f.drinksMenu,
      folder: {
        showAsFolder: false,
        overrides: { names: { fr: "Drinks translation" }, color: null },
      },
    },
    { ...draftSection(kept), names: { fr: "Kept translation" } },
    { ...draftSection(recreated), names: { fr: "Restored translation" } },
  ];
  await app(async (tx) => {
    await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "fr"] });
    await saveMenuStructure(tx, f.lunch, { rows, prices: [] });
    await saveMenuStructure(tx, f.lunch, { rows: [rows[1]!], prices: [] });
    await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en"] });
    await updateMenuItem(tx, f.drinksMenu, await offerOf(tx, f.drinksMenu, f.lager), {
      grossPrice: "4.50",
    });
    await writeMenuVariantPrices(tx, await offerOf(tx, f.drinksMenu, f.lemonade), [
      { variantId: f.large, price: "3.75" },
    ]);
  });
  await expect(app((tx) => readSection(tx, recreated))).rejects.toMatchObject({
    code: "menu_section.not_found",
  });
  const price = { productId: f.lemonade, variantId: f.large, price: "0.00" };
  const sourcePrices = await app((tx) => menuPrices(tx, f.drinksMenu));
  await save(f.lunch, { rows, prices: [price] });
  const saved = await app((tx) => readMenuStructure(tx, f.lunch));
  expect(saved.nodes[0]).toMatchObject({
    memberId: include,
    folder: rows[0]!.folder,
  });
  expect(saved.nodes.slice(1)).toMatchObject([
    { ref: section(kept), names: { fr: "Kept translation" } },
    { ref: section(recreated), names: { fr: "Restored translation" } },
  ]);
  const lemonade = async () =>
    (await app((tx) => menuPrices(tx, f.lunch))).find((offer) => offer.productId === f.lemonade);
  expect((await lemonade())?.variants).toMatchObject([{ variantId: f.large, price: "0.00" }]);
  await app(async (tx) =>
    updateMenuItem(tx, f.lunch, await offerOf(tx, f.lunch, f.lager), { grossPrice: "4.25" }),
  );
  await save(f.lunch, {
    rows: [
      {
        id: include,
        kind: "include",
        menuId: f.drinksMenu,
        folder: {
          ...folder,
          overrides: { names: { en: "New folder title", fr: "Old folder translation" } },
        },
      },
      {
        ...draftSection(kept, [], rows[1]!.id),
        names: { en: "New section title", fr: "Old section translation" },
      },
      rows[2]!,
    ],
    prices: [],
  });
  expect((await lemonade())?.variants).toMatchObject([{ variantId: f.large, price: null }]);
  const lunchPrices = await app((tx) => menuPrices(tx, f.lunch));
  expect(lunchPrices.find((offer) => offer.productId === f.lager)?.override).toBeNull();
  const retained = (await app((tx) => readMenuStructure(tx, f.lunch))).nodes;
  expect(retained[0]).toMatchObject({
    folder: {
      showAsFolder: true,
      overrides: { names: { en: "New folder title", fr: "Old folder translation" } },
    },
  });
  expect(retained[1]?.names).toEqual({ en: "New section title", fr: "Old section translation" });
  expect(await app((tx) => menuPrices(tx, f.drinksMenu))).toEqual(sourcePrices);
});

it.each([
  ["menu root as a section", "menu_section.member_cycle", "rows.0"],
  ["include cycle", "menu_section.member_cycle", "rows.0"],
  ["set menu cycle", "menu_section.member_cycle", "rows.0"],
  ["crossed branches", "menu_section.member_cycle", "rows.1"],
  ["ancestor", "menu_section.member_cycle", "rows.0.rows.0.rows.0"],
  ["duplicate", "menu_section.member_duplicate", "rows.1"],
  ["duplicate include", "menu_section.member_duplicate", "rows.1"],
  ["duplicate set menu", "menu_section.member_duplicate", "rows.1"],
  ["missing photo", "menu_section.invalid", "rows.0.image"],
  ["folder color", "menu_section.invalid", "rows.0.rows.1.folder.color"],
  ["section name", "menu_section.invalid", "rows.0.internalName"],
  ["variant as a dish", "menu_section.membership_invalid", "rows.0.productId"],
  ["ordinary menu as a set menu", "set_menu.not_found", "rows.0.menuId"],
  ["set menu as an included menu", "set_menu.wrong_place", "rows.0.menuId"],
  ["repeated dish price", "product.invalid", "prices.1.price"],
  ["repeated variant price", "product.invalid", "prices.1.price"],
  ["another dish's variant price", "product.variant_not_found", "prices.1.variantId"],
  ["another menu's section", "menu_section.wrong_role", "rows.0.sectionId"],
  ["row id repeated in another list", "menu_section.membership_invalid", "rows.1.id"],
  ["section's row id repeated inside it", "menu_section.membership_invalid", "rows.0.id"],
  ["another menu's dish row id", "menu_section.membership_invalid", "rows.0.rows.0.id"],
  ["another menu's section row id", "menu_section.membership_invalid", "rows.0.id"],
  ["this menu's own Home page row id", "menu_section.membership_invalid", "rows.0.id"],
  ["another menu's Home page row id", "menu_section.membership_invalid", "rows.0.id"],
] as const)("refuses %s at the submitted row", async (caseName, code, field) => {
  const f = await menusFixture(fx.db);
  const a = newId();
  const draft: MenuStructureSaveInput = { rows: [], prices: [] };
  switch (caseName) {
    case "menu root as a section":
      draft.rows = [draftSection(f.lunchRoot)];
      break;
    case "include cycle":
      await app((tx) => addMember(tx, f.dinnerRoot, section(f.lunchRoot)));
      draft.rows = [{ id: newId(), kind: "include", menuId: f.dinner, folder }];
      break;
    case "set menu cycle":
      draft.rows = [{ id: newId(), kind: "set_menu", menuId: f.lunch }];
      break;
    case "crossed branches": {
      const b = newId();
      draft.rows = [draftSection(a, [draftSection(b)]), draftSection(b, [draftSection(a)])];
      break;
    }
    case "ancestor":
      draft.rows = [draftSection(a, [draftSection(newId(), [draftSection(a)])])];
      break;
    case "duplicate":
      draft.rows = [member(product(f.soup)), member(product(f.soup))];
      break;
    case "duplicate include": {
      const row = { kind: "include" as const, menuId: f.drinksMenu, folder };
      draft.rows = [
        { ...row, id: newId() },
        { ...row, id: newId() },
      ];
      break;
    }
    case "duplicate set menu": {
      const set = await app((tx) =>
        createMenu(tx, { name: "Lunch set", kind: "set_menu", setPrice: "20" }),
      );
      const row = { kind: "set_menu" as const, menuId: set.id };
      draft.rows = [
        { ...row, id: newId() },
        { ...row, id: newId() },
      ];
      break;
    }
    case "missing photo":
      draft.rows = [{ ...draftSection(a), image: "a".repeat(64) + ".jpg" }];
      break;
    case "section name":
      draft.rows = [{ ...draftSection(a), internalName: " " }];
      break;
    case "folder color":
      draft.rows = [
        draftSection(a, [
          member(product(f.soup)),
          {
            id: newId(),
            kind: "include",
            menuId: f.drinksMenu,
            folder: { showAsFolder: true, overrides: { color: "#0000ff" as never } },
          },
        ]),
      ];
      break;
    case "variant as a dish":
      draft.rows = [member(product(f.large))];
      break;
    case "ordinary menu as a set menu":
      draft.rows = [{ id: newId(), kind: "set_menu", menuId: f.dinner }];
      break;
    case "set menu as an included menu": {
      const set = await app((tx) =>
        createMenu(tx, { name: "Lunch set", kind: "set_menu", setPrice: "20" }),
      );
      draft.rows = [{ id: newId(), kind: "include", menuId: set.id, folder }];
      break;
    }
    case "repeated dish price":
      draft.rows = [member(product(f.soup))];
      draft.prices = [
        { productId: f.soup, price: "6.00" },
        { productId: f.soup, price: "7.00" },
      ];
      break;
    case "repeated variant price":
      draft.rows = [member(product(f.lemonade))];
      draft.prices = [
        { productId: f.lemonade, variantId: f.large, price: "6.00" },
        { productId: f.lemonade, variantId: f.large, price: "7.00" },
      ];
      break;
    case "another dish's variant price":
      draft.rows = [member(product(f.soup))];
      draft.prices = [
        { productId: f.soup, price: "6.00" },
        { productId: f.soup, variantId: f.large, price: "6.00" },
      ];
      break;
    case "another menu's section":
      draft.rows = [draftSection(f.mains)];
      break;
    case "row id repeated in another list":
      draft.rows = [
        draftSection(newId(), [member(product(f.soup), a)]),
        member(product(f.lager), a),
      ];
      break;
    case "section's row id repeated inside it":
      draft.rows = [draftSection(newId(), [member(product(f.soup), a)], a)];
      break;
    case "another menu's dish row id": {
      const [row] = (await app((tx) => readSection(tx, f.mains))).members;
      draft.rows = [draftSection(a, [member(product(f.soup), row!.id)])];
      break;
    }
    case "another menu's section row id": {
      const { nodes } = await app((tx) => readMenuStructure(tx, f.dinner));
      const row = nodes.find(({ ref }) => ref.kind === "section" && ref.sectionId === f.mains)!;
      draft.rows = [draftSection(a, [], row.memberId)];
      break;
    }
    case "this menu's own Home page row id": {
      const shortcut = await app((tx) => addShortcut(tx, f.lunch, product(f.soup)));
      draft.rows = [member(product(f.soup), shortcut.id)];
      break;
    }
    case "another menu's Home page row id": {
      const shortcut = await app((tx) => addShortcut(tx, f.dinner, product(f.burger)));
      draft.rows = [member(product(f.soup), shortcut.id)];
      break;
    }
  }
  await app(async (tx) =>
    updateMenuItem(tx, f.lunch, await offerOf(tx, f.lunch, f.soup), { grossPrice: "5.50" }),
  );
  const before = await app((tx) => readMenuStructure(tx, f.lunch));
  const prices = await app((tx) => menuPrices(tx, f.lunch));
  expect(prices.find(({ productId }) => productId === f.soup)?.override).toBe("5.50");
  await expect(save(f.lunch, draft)).rejects.toMatchObject({ code, params: { field } });
  expect(await app((tx) => readMenuStructure(tx, f.lunch))).toEqual(before);
  expect(await app((tx) => menuPrices(tx, f.lunch))).toEqual(prices);
});

it("refuses a set menu sent as an ordinary menu and keeps its supplements", async () => {
  const f = await menusFixture(fx.db);
  const { set, dish } = await app(async (tx) => {
    const set = await createMenu(tx, { name: "Lunch set", kind: "set_menu", setPrice: "20" });
    const dish = await addMember(tx, await requireMenuRoot(tx, set.id), product(f.soup));
    await updateMenuItem(tx, set.id, await offerOf(tx, set.id, f.soup), { grossPrice: "3.50" });
    return { set, dish };
  });
  const items = () => fx.db.select().from(menuItems).where(eq(menuItems.menuId, set.id));
  const before = await items();
  expect(before).toMatchObject([{ productId: f.soup, grossPrice: 350 }]);
  await expect(
    save(set.id, { rows: [member(product(f.soup), dish.id)], prices: [] }),
  ).rejects.toMatchObject({ code: "set_menu.wrong_place", params: { menuId: set.id } });
  expect(await items()).toEqual(before);
});

it("drops a variant deleted meanwhile, as a row and as a price", async () => {
  const f = await menusFixture(fx.db);
  const lemonade = member(product(f.lemonade));
  const large = member(product(f.large));
  await app((tx) => deleteProducts(tx, [f.large]));
  expect(
    await save(f.lunch, {
      rows: [lemonade, large],
      prices: [{ productId: f.lemonade, variantId: f.large, price: "4.00" }],
    }),
  ).toEqual({
    dropped: [
      { memberId: large.id, reason: "deleted" },
      { productId: f.lemonade, variantId: f.large, reason: "deleted" },
    ],
  });
});

it.each(["first", "second"] as const)(
  "drops a deleted dish's row sharing a kept row's id, sent %s",
  async (deletedAt) => {
    const f = await menusFixture(fx.db);
    const id = newId();
    const kept = member(product(f.soup), id);
    const deleted = member(product(f.lager), id);
    await app((tx) => deleteProducts(tx, [f.lager]));
    expect(
      await save(f.lunch, {
        rows: deletedAt === "first" ? [deleted, kept] : [kept, deleted],
        prices: [],
      }),
    ).toEqual({ dropped: [{ memberId: id, reason: "deleted" }] });
    expect((await app((tx) => readMenuStructure(tx, f.lunch))).nodes).toMatchObject([
      { memberId: id, ref: product(f.soup) },
    ]);
  },
);

it("refuses saves addressed to a deleted menu", async () => {
  const f = await menusFixture(fx.db);
  await app((tx) => deactivateMenu(tx, f.drinksMenu));
  await expect(save(f.drinksMenu, { rows: [], prices: [] })).rejects.toMatchObject({
    code: "menu.deleted",
  });
});
