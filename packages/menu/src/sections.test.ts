import {
  draftSection,
  editStructure,
  removeDraftSection,
  saveSingleInclude,
} from "../test/menu-structure-fixture.js";
import { addShortcut } from "../test/menu-home-fixture.js";
import { createIncludedMenu as createSection } from "../test/included-menu.js";
import type { SectionInput, MemberRef, SectionMember } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { withTransaction, type Transaction } from "@waitron/db";
import { seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { seedLegacySellingUnits, useMenuDb } from "../test/fixtures.js";
import { createMenu, createCategory, createProduct, listMenuOffers } from "./operations.js";
import { readMenuHome } from "./menu-home.js";
import { setProductVariants } from "./variants.js";
import { writeContentLanguages } from "./content-languages.js";
import * as sectionStructure from "./section-structure.js";
import { addMember, addProducts, createSectionIn, readSection, removeMember } from "./sections.js";

// Section authoring and member writes. The cases with two transactions started together, and the
// constraint experiments on the tables themselves, are in sections.db.test.ts.
const fx = useMenuDb();
beforeEach(() => seedVenueSettings(fx.db));
const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(fx.db, fn);

const product = (productId: string): MemberRef => ({ kind: "product", productId });
const section = (sectionId: string): MemberRef => ({ kind: "section", sectionId });
const refs = (members: SectionMember[]) => members.map((member) => member.ref);
const positions = (members: SectionMember[]) => members.map((member) => member.position);

interface Fixture {
  lunchMenu: string;
  dinnerMenu: string;
  category: string;
  lemonade: string;
  water: string;
  lager: string;
  bread: string;
  /** A variant of lager: a `products` row with a parent. */
  pint: string;
}

async function fixture(): Promise<Fixture> {
  await seedTaxpayer(fx.db);
  await seedLegacySellingUnits(fx.db);
  return app(async (tx) => {
    const lunch = await createMenu(tx, { name: "Lunch menu" });
    const dinner = await createMenu(tx, { name: "Dinner menu" });
    const category = await createCategory(tx, { name: "Beverages" });
    // Three different names per product, so a read of the wrong one cannot pass by accident.
    const make = async (name: string) =>
      (
        await createProduct(tx, {
          categoryId: category.id,
          name: `${name} (staff)`,
          customerName: { en: `${name} (customer)` },
          kitchenName: `${name} (kitchen)`,
          pricingUnit: "each",
          unitPrice: "2",
        })
      ).id;
    const lager = await make("Lager");
    const [pint] = await setProductVariants(
      tx,
      lager,
      [
        {
          name: "Pint",
          customerName: null,
          kitchenName: null,
          image: null,
          unitPrice: null,
          available: true,
        },
      ],
      "en",
    );
    return {
      lunchMenu: lunch.id,
      dinnerMenu: dinner.id,
      category: category.id,
      lemonade: await make("Lemonade"),
      water: await make("Water"),
      lager,
      bread: await make("Bread"),
      pint: pint!.id,
    };
  });
}

/** The root or home section `createMenu` gave the menu. */
async function menuOwned(role: "menu_root" | "home_layout", menuId: string): Promise<string> {
  const { rows } = await fx.db.execute<{ id: string }>(sql`
    select id from sections where owner_menu_id = ${menuId} and role = ${role}`);
  return rows[0]!.id;
}

/** A member written directly, for a list the generic writes refuse. */
async function rawMember(sectionId: string, ref: MemberRef, position: number): Promise<string> {
  const id = crypto.randomUUID();
  await fx.db.execute(sql`
    insert into section_members (id, section_id, position, product_id, child_section_id)
    values (${id}, ${sectionId}, ${position},
      ${ref.kind === "product" ? ref.productId : null},
      ${ref.kind === "section" ? ref.sectionId : null})`);
  return id;
}

/** `count` copies of a product, written in one statement; the ids sort in the order returned. */
async function cloneProducts(templateId: string, count: number): Promise<string[]> {
  const { rows } = await fx.db.execute<{ name: string }>(sql`pragma table_info(products)`);
  const columns = rows.map((row) => row.name);
  const picked = columns.map((column) =>
    column === "id" ? sql`'bulk-' || substr('000000' || n, -6)` : sql.identifier(column),
  );
  await fx.db.execute(sql`
    insert into products (${sql.join(
      columns.map((column) => sql.identifier(column)),
      sql`, `,
    )})
    with recursive seq(n) as (select 1 union all select n + 1 from seq where n < ${count})
    select ${sql.join(picked, sql`, `)} from seq, products where products.id = ${templateId}`);
  return Array.from({ length: count }, (_, index) => `bulk-${String(index + 1).padStart(6, "0")}`);
}

async function createOwned(tx: Transaction, input: SectionInput) {
  const { rows } = await tx.execute<{ id: string }>(
    sql`select sections.id from sections join menus on menus.id = sections.owner_menu_id where menus.name = 'Lunch menu' and sections.role = 'menu_root' limit 1`,
  );
  return createSectionIn(tx, rows[0]!.id, input);
}
const owned = (internalName: string) => app((tx) => createOwned(tx, { internalName }));
const create = (internalName: string) => app((tx) => createSection(tx, { internalName }));

let hook: MockInstance<typeof sectionStructure.onStructureChanged>;
beforeEach(() => {
  hook = vi.spyOn(sectionStructure, "onStructureChanged");
});
afterEach(() => {
  hook.mockRestore();
});

describe("section details", () => {
  async function saveDetails(
    tx: Transaction,
    menu: string,
    id: string,
    patch: Partial<SectionInput>,
  ) {
    await editStructure(tx, menu, (rows) => {
      Object.assign(draftSection(rows, id), patch);
    });
    return readSection(tx, id);
  }
  it("creates, reads and updates an owned section", async () => {
    const f = await fixture();
    await app((tx) =>
      writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] }),
    );
    const drinks = await app((tx) =>
      createOwned(tx, {
        internalName: "  Drinks  ",
        names: { en: "Something to drink", es: "ES drinks" },
        color: "teal",
      }),
    );
    expect(drinks).toEqual({
      id: drinks.id,
      internalName: "Drinks",
      names: { en: "Something to drink", es: "ES drinks" },
      image: null,
      color: "teal",
      members: [],
    });
    // Customer names are optional.
    const specials = await owned("Specials");
    expect(specials.names).toEqual({});
    expect(await app((tx) => readSection(tx, drinks.id))).toEqual(drinks);

    const updated = await app((tx) =>
      saveDetails(tx, f.lunchMenu, drinks.id, {
        internalName: "Cold drinks",
        names: {},
        color: null,
      }),
    );
    expect(updated).toEqual({ ...drinks, internalName: "Cold drinks", names: {}, color: null });
    expect(await app((tx) => saveDetails(tx, f.lunchMenu, drinks.id, { color: "grey" }))).toEqual({
      ...updated,
      color: "grey",
    });
    expect(await app((tx) => saveDetails(tx, f.lunchMenu, drinks.id, {}))).toEqual({
      ...updated,
      color: "grey",
    });
  });

  it("refuses an empty internal name", async () => {
    const f = await fixture();
    const drinks = await owned("Drinks");
    for (const internalName of ["", "   ", 7 as unknown as string]) {
      await expect(app((tx) => createOwned(tx, { internalName }))).rejects.toMatchObject({
        code: "menu_section.invalid",
        params: { field: "internalName" },
      });
      await expect(
        app((tx) => saveDetails(tx, f.lunchMenu, drinks.id, { internalName })),
      ).rejects.toMatchObject({
        code: "menu_section.invalid",
        params: { field: "rows.0.internalName" },
      });
    }
    expect((await app((tx) => readSection(tx, drinks.id))).internalName).toBe("Drinks");
  });

  it("refuses malformed customer names, colour and image", async () => {
    const f = await fixture();
    const drinks = await owned("Drinks");
    const refused: [Partial<SectionInput>, { field: string }][] = [
      [{ names: "ES drinks" as unknown as Record<string, string> }, { field: "names" }],
      [{ names: ["ES drinks"] as unknown as Record<string, string> }, { field: "names" }],
      [{ names: null as unknown as Record<string, string> }, { field: "names" }],
      [{ color: "#abcdef" as never }, { field: "color" }],
      [{ color: "burgundy" as never }, { field: "color" }],
      [{ image: 7 as unknown as string }, { field: "image" }],
      // No media row holds this file.
      [{ image: `${"a".repeat(64)}.jpg` }, { field: "image" }],
    ];
    for (const [patch, params] of refused) {
      await expect(
        app((tx) => saveDetails(tx, f.lunchMenu, drinks.id, patch)),
      ).rejects.toMatchObject({
        code: "menu_section.invalid",
        params: { field: "rows.0." + params.field },
      });
      await expect(
        app((tx) => createOwned(tx, { internalName: "New", ...patch })),
      ).rejects.toMatchObject({ code: "menu_section.invalid", params });
    }
    await expect(
      app((tx) =>
        saveDetails(tx, f.lunchMenu, drinks.id, { names: { en: 7 as unknown as string } }),
      ),
    ).rejects.toMatchObject({ code: "content.translation_invalid" });
    await expect(
      app((tx) => saveDetails(tx, f.lunchMenu, drinks.id, { names: { "not a language": "x" } })),
    ).rejects.toMatchObject({ code: "content.language_invalid" });
    expect(await app((tx) => readSection(tx, drinks.id))).toEqual(drinks);
  });

  it("saves customer names without default text and permits clearing them", async () => {
    const f = await fixture();
    await app((tx) =>
      writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] }),
    );
    const drinks = await owned("Drinks");
    const created = await app((tx) =>
      createOwned(tx, { internalName: "ES drinks", names: { es: "ES drinks" } }),
    );
    expect(created.names).toEqual({ es: "ES drinks" });
    expect((await app((tx) => readSection(tx, created.id))).names).toEqual({ es: "ES drinks" });
    expect(
      (await app((tx) => saveDetails(tx, f.lunchMenu, drinks.id, { names: { es: "ES drinks" } })))
        .names,
    ).toEqual({ es: "ES drinks" });
    expect(
      (
        await app((tx) =>
          saveDetails(tx, f.lunchMenu, drinks.id, { names: { en: "Drinks", es: "ES drinks" } }),
        )
      ).names,
    ).toEqual({ en: "Drinks", es: "ES drinks" });
    expect(
      (await app((tx) => saveDetails(tx, f.lunchMenu, drinks.id, { names: {} }))).names,
    ).toEqual({});
  });

  it("refuses to read a section that does not exist", async () => {
    await fixture();
    const missing = crypto.randomUUID();
    await expect(app((tx) => readSection(tx, missing))).rejects.toMatchObject({
      code: "menu_section.not_found",
      params: { sectionId: missing },
    });
  });
});

describe("membership and order", () => {
  it("appends each member and refuses the same product or section twice in one list", async () => {
    const f = await fixture();
    const drinks = await create("Drinks");
    const beer = await create("Beer");
    await app((tx) => addMember(tx, drinks.id, product(f.lemonade)));
    const added = await app((tx) => addMember(tx, drinks.id, section(beer.id)));
    expect(added).toEqual({ id: added.id, position: 1, ref: section(beer.id) });
    await expect(app((tx) => addMember(tx, drinks.id, product(f.lemonade)))).rejects.toMatchObject({
      code: "menu_section.member_duplicate",
      params: { sectionId: drinks.id },
    });
    await expect(app((tx) => addMember(tx, drinks.id, section(beer.id)))).rejects.toMatchObject({
      code: "menu_section.member_duplicate",
      params: { sectionId: drinks.id },
    });
    const members = (await app((tx) => readSection(tx, drinks.id))).members;
    expect(refs(members)).toEqual([product(f.lemonade), section(beer.id)]);
    expect(positions(members)).toEqual([0, 1]);
  });

  it("refuses a member that is no product, a variant, or a section that does not exist", async () => {
    const f = await fixture();
    const drinks = await create("Drinks");
    const missing = crypto.randomUUID();
    for (const ref of [product(missing), product(f.pint)])
      await expect(app((tx) => addMember(tx, drinks.id, ref))).rejects.toMatchObject({
        code: "menu_section.membership_invalid",
      });
    await expect(app((tx) => addMember(tx, drinks.id, section(missing)))).rejects.toMatchObject({
      code: "menu_section.not_found",
      params: { sectionId: missing },
    });
    await expect(app((tx) => addMember(tx, missing, product(f.water)))).rejects.toMatchObject({
      code: "menu_section.not_found",
      params: { sectionId: missing },
    });
    expect((await app((tx) => readSection(tx, drinks.id))).members).toEqual([]);
  });

  it("adds several products at once, skipping those already in the list", async () => {
    const f = await fixture();
    const drinks = await create("Drinks");
    await app((tx) => addMember(tx, drinks.id, product(f.water)));
    expect(await app((tx) => addProducts(tx, drinks.id, [f.lemonade, f.water, f.lager]))).toEqual({
      added: 2,
    });
    expect(refs((await app((tx) => readSection(tx, drinks.id))).members)).toEqual([
      product(f.water),
      product(f.lemonade),
      product(f.lager),
    ]);
    expect(await app((tx) => addProducts(tx, drinks.id, []))).toEqual({ added: 0 });
  });

  it("adds more products than one statement can bind, every one in the order given", async () => {
    const f = await fixture();
    const drinks = await create("Drinks");
    await app((tx) => addMember(tx, drinks.id, product(f.water)));
    // The committed one-insert-per-row loop took this many; one statement binding them all did not.
    const ids = await cloneProducts(f.lemonade, 20_000);

    expect(await app((tx) => addProducts(tx, drinks.id, ids))).toEqual({ added: ids.length });

    const { members } = await app((tx) => readSection(tx, drinks.id));
    expect(refs(members)).toEqual([product(f.water), ...ids.map(product)]);
    expect(positions(members)).toEqual(members.map((_, index) => index));
  });

  it("refuses a product named twice, or a variant, however far apart in the list", async () => {
    const f = await fixture();
    const drinks = await create("Drinks");
    const ids = await cloneProducts(f.lemonade, 1_500);
    for (const late of [ids[0]!, f.pint])
      await expect(app((tx) => addProducts(tx, drinks.id, [...ids, late]))).rejects.toMatchObject({
        code: "menu_section.membership_invalid",
      });
    expect((await app((tx) => readSection(tx, drinks.id))).members).toEqual([]);
  });

  it("refuses a whole batch naming an unknown product, a variant or one product twice", async () => {
    const f = await fixture();
    const drinks = await create("Drinks");
    for (const ids of [
      [f.lemonade, crypto.randomUUID()],
      [f.lemonade, f.pint],
      [f.lemonade, f.lemonade],
      "nope" as unknown as string[],
    ])
      await expect(app((tx) => addProducts(tx, drinks.id, ids))).rejects.toMatchObject({
        code: "menu_section.membership_invalid",
      });
    expect((await app((tx) => readSection(tx, drinks.id))).members).toEqual([]);
  });

  it("moves a member, and a list sharing the same section keeps its own order", async () => {
    const f = await fixture();
    const drinks = await create("Drinks");
    const favourites = await create("Favourites");
    const beer = await create("Beer");
    for (const list of [drinks.id, favourites.id]) {
      await app((tx) => addMember(tx, list, product(f.lemonade)));
      await app((tx) => addMember(tx, list, product(f.water)));
      await app((tx) => addMember(tx, list, section(beer.id)));
    }
    const beerInDrinks = (await app((tx) => readSection(tx, drinks.id))).members[2]!;
    await app((tx) =>
      editStructure(tx, drinks.ownerMenuId, (rows) => {
        rows.unshift(rows.pop()!);
      }),
    );
    const moved = (await app((tx) => readSection(tx, drinks.id))).members;
    expect(refs(moved)).toEqual([section(beer.id), product(f.lemonade), product(f.water)]);
    expect(positions(moved)).toEqual([0, 1, 2]);
    expect(moved[0]).toEqual({ ...beerInDrinks, position: 0 });
    expect(refs((await app((tx) => readSection(tx, favourites.id))).members)).toEqual([
      product(f.lemonade),
      product(f.water),
      section(beer.id),
    ]);
    await app((tx) =>
      editStructure(tx, drinks.ownerMenuId, (rows) => {
        rows.push(rows.shift()!);
      }),
    );
    expect(refs((await app((tx) => readSection(tx, drinks.id))).members)).toEqual([
      product(f.lemonade),
      product(f.water),
      section(beer.id),
    ]);
  });

  it("lists a list's members in order, a menu's own list included", async () => {
    const f = await fixture();
    const root = await menuOwned("menu_root", f.lunchMenu);
    const drinks = await create("Drinks");
    await app((tx) => addProducts(tx, root, [f.water, f.lemonade]));
    await app((tx) =>
      editStructure(tx, f.lunchMenu, (rows) => {
        rows.splice(1, 0, {
          id: crypto.randomUUID(),
          kind: "include",
          menuId: drinks.ownerMenuId,
          folder: { showAsFolder: true, overrides: {} },
        });
      }),
    );
    const members = (await app((tx) => readSection(tx, root))).members;
    expect(refs(members)).toEqual([product(f.water), section(drinks.id), product(f.lemonade)]);
    expect(positions(members)).toEqual([0, 1, 2]);
    expect((await app((tx) => readSection(tx, drinks.id))).members).toEqual([]);
  });

  it("removes a member and renumbers what is left", async () => {
    const f = await fixture();
    const drinks = await create("Drinks");
    await app((tx) => addProducts(tx, drinks.id, [f.lemonade, f.water, f.lager]));
    const [, water] = (await app((tx) => readSection(tx, drinks.id))).members;
    await app((tx) => removeMember(tx, drinks.id, water!.id));
    const members = (await app((tx) => readSection(tx, drinks.id))).members;
    expect(refs(members)).toEqual([product(f.lemonade), product(f.lager)]);
    expect(positions(members)).toEqual([0, 1]);
  });

  it("refuses a member id the list does not hold", async () => {
    const f = await fixture();
    const drinks = await create("Drinks");
    const other = await create("Other");
    const held = await app((tx) => addMember(tx, other.id, product(f.water)));
    for (const memberId of [crypto.randomUUID(), held.id]) {
      await expect(app((tx) => removeMember(tx, drinks.id, memberId))).rejects.toMatchObject({
        code: "menu_section.not_found",
        params: { sectionId: drinks.id, memberId },
      });
    }
    expect((await app((tx) => readSection(tx, other.id))).members).toEqual([held]);
  });

  it("gives a nested section's products no direct membership of the list holding it", async () => {
    const f = await fixture();
    const drinks = await create("Drinks");
    const beer = await create("Beer");
    await app((tx) => addMember(tx, beer.id, product(f.lager)));
    await app((tx) => addMember(tx, drinks.id, section(beer.id)));
    expect(refs((await app((tx) => readSection(tx, drinks.id))).members)).toEqual([
      section(beer.id),
    ]);
    // Lager reached through Beer is not already a member of Drinks, so adding it is no duplicate.
    await app((tx) => addMember(tx, drinks.id, product(f.lager)));
    expect(refs((await app((tx) => readSection(tx, drinks.id))).members)).toEqual([
      section(beer.id),
      product(f.lager),
    ]);
  });
});

describe("cycles", () => {
  it("refuses a section containing itself, directly or through others", async () => {
    await fixture();
    const a = await create("A");
    const b = await create("B");
    const c = await create("C");
    await app((tx) => addMember(tx, a.id, section(b.id)));
    await app((tx) => addMember(tx, b.id, section(c.id)));
    for (const [parent, child] of [
      [a.id, a.id],
      [b.id, a.id],
      [c.id, a.id],
    ] as const)
      await expect(app((tx) => addMember(tx, parent, section(child)))).rejects.toMatchObject({
        code: "menu_section.member_cycle",
        params: { sectionId: parent, childSectionId: child },
      });
    expect(refs((await app((tx) => readSection(tx, c.id))).members)).toEqual([]);
  });
});

describe("roles", () => {
  it("refuses an owned section or home section as an inclusion", async () => {
    const f = await fixture();
    const target = await create("Target");
    const own = await owned("Own");
    const layout = await menuOwned("home_layout", f.lunchMenu);
    for (const id of [own.id, layout])
      await expect(app((tx) => addMember(tx, target.id, section(id)))).rejects.toMatchObject({
        code: "menu_section.wrong_role",
      });
  });

  it("accepts members into a menu's root list", async () => {
    const f = await fixture();
    const root = await menuOwned("menu_root", f.lunchMenu);
    const drinks = await create("Drinks");
    await app((tx) => addMember(tx, root, section(drinks.id)));
    await app((tx) => addMember(tx, root, product(f.bread)));
    expect(refs((await app((tx) => readSection(tx, root))).members)).toEqual([
      section(drinks.id),
      product(f.bread),
    ]);
  });

  it("refuses every generic member write into a home section", async () => {
    const f = await fixture();
    const layout = await menuOwned("home_layout", f.lunchMenu);
    const drinks = await create("Drinks");
    const tile = await rawMember(layout, section(drinks.id), 0);
    const writes: ((tx: Transaction) => Promise<unknown>)[] = [
      (tx) => addMember(tx, layout, product(f.water)),
      (tx) => addProducts(tx, layout, [f.water]),
      (tx) => removeMember(tx, layout, tile),
    ];
    for (const write of writes)
      await expect(app(write)).rejects.toMatchObject({
        code: "menu_section.wrong_role",
        params: { sectionId: layout },
      });
    expect(refs((await app((tx) => readSection(tx, layout))).members)).toEqual([
      section(drinks.id),
    ]);
  });
});

describe("replace", () => {
  it("puts the new member at the old one's position", async () => {
    const f = await fixture();
    const drinks = await create("Drinks");
    const beer = await create("Beer");
    await app((tx) => addProducts(tx, drinks.id, [f.lemonade, f.water, f.bread]));
    const [, water] = (await app((tx) => readSection(tx, drinks.id))).members;
    await app((tx) =>
      editStructure(tx, drinks.ownerMenuId, (rows) => {
        rows[1] = {
          id: water!.id,
          kind: "include",
          menuId: beer.ownerMenuId,
          folder: { showAsFolder: true, overrides: {} },
        };
      }),
    );
    const replaced = (await app((tx) => readSection(tx, drinks.id))).members[1];
    expect(replaced).toEqual({ id: water!.id, position: 1, ref: section(beer.id) });
    expect(refs((await app((tx) => readSection(tx, drinks.id))).members)).toEqual([
      product(f.lemonade),
      section(beer.id),
      product(f.bread),
    ]);
    // Back to a product: the section reference is cleared with it.
    await app((tx) =>
      editStructure(tx, drinks.ownerMenuId, (rows) => {
        rows[1] = { id: water!.id, kind: "product", productId: f.lager };
      }),
    );
    expect(refs((await app((tx) => readSection(tx, drinks.id))).members)).toEqual([
      product(f.lemonade),
      product(f.lager),
      product(f.bread),
    ]);
    // Replacing a member with what it already holds changes nothing.
    await app((tx) =>
      editStructure(tx, drinks.ownerMenuId, (rows) => {
        rows[1] = { id: water!.id, kind: "product", productId: f.lager };
      }),
    );
    expect(refs((await app((tx) => readSection(tx, drinks.id))).members)).toEqual([
      product(f.lemonade),
      product(f.lager),
      product(f.bread),
    ]);
  });

  it("tells the structure hook once, with the menus of the final structure", async () => {
    const f = await fixture();
    const lunchRoot = await menuOwned("menu_root", f.lunchMenu);
    const dinnerRoot = await menuOwned("menu_root", f.dinnerMenu);
    const drinks = await create("Drinks");
    const summer = await create("Summer drinks");
    await app((tx) => addMember(tx, drinks.id, product(f.lemonade)));
    await app((tx) => addMember(tx, summer.id, product(f.water)));
    const inLunch = await app((tx) => addMember(tx, lunchRoot, section(drinks.id)));
    await app((tx) => addMember(tx, dinnerRoot, section(drinks.id)));
    hook.mockClear();
    await app((tx) =>
      saveSingleInclude(
        tx,
        f.lunchMenu,
        summer.ownerMenuId,
        { showAsFolder: true, overrides: {} },
        inLunch.id,
      ),
    );
    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook.mock.calls[0]![1]).toEqual([f.lunchMenu]);
  });
});

describe("the structure hook", () => {
  it("is told once per member write, including the owner and every including menu", async () => {
    const f = await fixture();
    const lunchRoot = await menuOwned("menu_root", f.lunchMenu);
    const drinks = await create("Drinks");
    await app((tx) => addMember(tx, lunchRoot, section(drinks.id)));
    const expectOneCall = () => {
      expect(hook).toHaveBeenCalledTimes(1);
      expect(hook.mock.calls[0]![1]).toEqual([f.lunchMenu, drinks.ownerMenuId].sort());
      hook.mockClear();
    };
    hook.mockClear();
    const water = await app((tx) => addMember(tx, drinks.id, product(f.water)));
    expectOneCall();
    await app((tx) => addProducts(tx, drinks.id, [f.lemonade]));
    expectOneCall();
    await app((tx) =>
      editStructure(tx, drinks.ownerMenuId, (rows) => {
        rows.reverse();
      }),
    );
    expectOneCall();
    await app((tx) => removeMember(tx, drinks.id, water.id));
    expectOneCall();
  });
  it("works out an owned section delete's menus before the cascade removes the link", async () => {
    const f = await fixture();
    const drinks = await owned("Drinks");
    hook.mockClear();
    await app((tx) => removeDraftSection(tx, f.lunchMenu, drinks.id));
    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook.mock.calls[0]![1]).toEqual([f.lunchMenu]);
  });
});

describe("deleting several sections", () => {
  const lunchRootOf = (f: Fixture) => menuOwned("menu_root", f.lunchMenu);
  const rootMembers = async (f: Fixture) =>
    (await app(async (tx) => readSection(tx, await lunchRootOf(f)))).members;
  const gone = async (id: string) =>
    expect(app((tx) => readSection(tx, id))).rejects.toMatchObject({
      code: "menu_section.not_found",
    });

  it("deletes two sibling sections in one call and renumbers their list with no gap", async () => {
    const f = await fixture();
    const a = await owned("A");
    const b = await owned("B");
    const c = await owned("C");
    const d = await owned("D");
    await app((tx) =>
      editStructure(tx, f.lunchMenu, (rows) => {
        rows.splice(2, 1);
        rows.splice(0, 1);
      }),
    );
    await gone(a.id);
    await gone(c.id);
    const members = await rootMembers(f);
    expect(refs(members)).toEqual([section(b.id), section(d.id)]);
    expect(positions(members)).toEqual([0, 1]);
  });

  it("renumbers a list when two sections side by side in it are deleted", async () => {
    const f = await fixture();
    const root = await lunchRootOf(f);
    const a = await owned("A");
    const b = await owned("B");
    const c = await owned("C");
    await app((tx) => addMember(tx, root, product(f.lemonade)));
    await app((tx) =>
      editStructure(tx, f.lunchMenu, (rows) => {
        rows.splice(1, 2);
      }),
    );
    await gone(b.id);
    await gone(c.id);
    const members = await rootMembers(f);
    expect(refs(members)).toEqual([section(a.id), product(f.lemonade)]);
    expect(positions(members)).toEqual([0, 1]);
  });

  it("deletes a parent and all its descendants", async () => {
    const f = await fixture();
    const parent = await owned("Parent");
    const child = await app((tx) => createSectionIn(tx, parent.id, { internalName: "Child" }));
    const grandchild = await app((tx) =>
      createSectionIn(tx, child.id, { internalName: "Grandchild" }),
    );
    const kept = await owned("Kept");
    await app((tx) => removeDraftSection(tx, f.lunchMenu, parent.id));
    await gone(parent.id);
    await gone(child.id);
    await gone(grandchild.id);
    const members = await rootMembers(f);
    expect(refs(members)).toEqual([section(kept.id)]);
    expect(positions(members)).toEqual([0]);
  });

  it("turns a home shortcut to any deleted section into a Missing one with its path name", async () => {
    const f = await fixture();
    const drinks = await owned("Drinks");
    const beer = await app((tx) => createSectionIn(tx, drinks.id, { internalName: "Beer" }));
    const wine = await owned("Wine");
    await app(async (tx) => {
      await addShortcut(tx, f.lunchMenu, { kind: "section", sectionId: beer.id });
      await addShortcut(tx, f.lunchMenu, { kind: "section", sectionId: wine.id });
    });
    await app((tx) =>
      editStructure(tx, f.lunchMenu, (rows) => {
        rows.length = 0;
      }),
    );
    const shortcuts = (await app((tx) => readMenuHome(tx, f.lunchMenu))).shortcuts;
    expect(shortcuts.map((t) => [t.position, t.missingName])).toEqual([
      [0, "Lunch menu › Drinks › Beer"],
      [1, "Lunch menu › Wine"],
    ]);
  });

  it("deletes a section of an included menu, and the including menu loses its product", async () => {
    const f = await fixture();
    const drinks = await create("Drinks");
    const juices = await app((tx) => createSectionIn(tx, drinks.id, { internalName: "Juices" }));
    await app(async (tx) => {
      await addMember(tx, juices.id, product(f.lemonade));
      await addMember(tx, drinks.id, product(f.water));
      await addMember(tx, await menuOwned("menu_root", f.lunchMenu), section(drinks.id));
    });
    const offered = async () =>
      (await app((tx) => listMenuOffers(tx, [f.lunchMenu]))).map((offer) => offer.productId);
    expect(await offered()).toContain(f.lemonade);
    hook.mockClear();
    await app((tx) => removeDraftSection(tx, drinks.ownerMenuId, juices.id));
    await gone(juices.id);
    expect(await offered()).toEqual([f.water]);
    expect(hook.mock.calls[0]![1]).toEqual([f.lunchMenu, drinks.ownerMenuId].sort());
  });
});
