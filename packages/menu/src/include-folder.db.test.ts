import { asc, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  captureError,
  menuItems,
  sectionMembers,
  sections,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useMenuDb } from "../test/fixtures.js";
import { menusFixture, type MenusFixture } from "../test/menus-fixture.js";
import { writeContentLanguages } from "./content-languages.js";
import { saveFolder } from "../test/menu-structure-fixture.js";
import { overridesFromRow } from "./include-folder.js";
import { readMenuStructure } from "./menu-structure.js";
import type { IncludeFolderInput } from "@waitron/shared";
import { libraryImageName, seedLibraryImages } from "../test/library-images.js";

const fx = useMenuDb();
beforeEach(() => seedLibraryImages(fx.db, "drinks.jpg"));
const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(fx.db, fn);

async function refusalOf(fn: () => Promise<unknown>): Promise<unknown> {
  const error = (await captureError(fn)) as { code?: unknown; params?: unknown };
  return { code: error.code, params: error.params };
}

/** The menus fixture, with a photo and a colour written straight into the Drinks root, so a read
 * that answered the folder's instead of the included menu's own would differ. */
async function fixture(): Promise<MenusFixture & { include: string; soupMember: string }> {
  const f = await menusFixture(fx.db);
  await app((tx) =>
    tx
      .update(sections)
      .set({ image: libraryImageName("drinks.jpg"), color: "teal" })
      .where(eq(sections.id, f.drinks)),
  );
  const { nodes } = await app((tx) => readMenuStructure(tx, f.lunch));
  return {
    ...f,
    include: nodes.find((node) => node.includedMenuId === f.drinksMenu)!.memberId,
    soupMember: nodes.find((node) => node.ref.kind === "product")!.memberId,
  };
}

const storedRow = async (memberId: string) => {
  const [row] = await fx.db.select().from(sectionMembers).where(eq(sectionMembers.id, memberId));
  return row && { showAsFolder: row.showAsFolder, overrides: overridesFromRow(row) };
};

async function save(tx: Transaction, menuId: string, memberId: string, input: IncludeFolderInput) {
  await saveFolder(tx, menuId, memberId, input);
  return (await readMenuStructure(tx, menuId)).nodes.find((node) => node.memberId === memberId)!
    .folder;
}

describe("included folders in Save", () => {
  it("keeps fixed-none apart from follow in the dedicated folder columns", async () => {
    const f = await fixture();
    await app((tx) =>
      writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] }),
    );
    for (const [overrides, columns] of [
      [
        {},
        {
          folder_names: null,
          folder_image: null,
          folder_image_fixed: 0,
          folder_color: null,
          folder_color_fixed: 0,
        },
      ],
      [
        { image: null, color: null },
        {
          folder_names: null,
          folder_image: null,
          folder_image_fixed: 1,
          folder_color: null,
          folder_color_fixed: 1,
        },
      ],
      [
        { image: libraryImageName("drinks.jpg"), color: "blue", names: { es: "Desserts" } },
        {
          folder_names: '{"es":"Desserts"}',
          folder_image: libraryImageName("drinks.jpg"),
          folder_image_fixed: 1,
          folder_color: "blue",
          folder_color_fixed: 1,
        },
      ],
    ] as const) {
      await app((tx) => save(tx, f.lunch, f.include, { showAsFolder: true, overrides }));
      expect(
        (
          await fx.db
            .execute(sql`select folder_names, folder_image, folder_image_fixed, folder_color, folder_color_fixed
        from section_members where id = ${f.include}`)
        ).rows,
      ).toEqual([columns]);
      const structure = await app((tx) => readMenuStructure(tx, f.lunch));
      expect(structure.nodes.find((node) => node.memberId === f.include)!.folder).toEqual({
        showAsFolder: true,
        overrides,
      });
    }
  });

  it("stores the switch and the overrides, and readMenuStructure answers them on the include", async () => {
    const f = await fixture();
    const folder = { showAsFolder: false, overrides: { names: { en: "Bar" } } };
    expect(await app((tx) => save(tx, f.lunch, f.include, folder))).toEqual(folder);
    expect(await storedRow(f.include)).toEqual(folder);
    const { nodes } = await app((tx) => readMenuStructure(tx, f.lunch));
    const drinks = nodes.find((node) => node.memberId === f.include)!;
    expect(drinks).toMatchObject({
      folder,
      internalName: "Drinks",
      names: { en: "Something to drink" },
      image: libraryImageName("drinks.jpg"),
      color: "teal",
    });
    const soup = nodes.find((node) => node.memberId === f.soupMember)!;
    expect("folder" in soup).toBe(false);
    const dinner = await app((tx) => readMenuStructure(tx, f.dinner));
    expect(dinner.nodes.find((node) => node.includedMenuId === f.drinksMenu)!.folder).toEqual({
      showAsFolder: true,
      overrides: {},
    });
    const mains = dinner.nodes.find((node) => node.ref.kind === "section" && !node.includedMenuId)!;
    expect("folder" in mains).toBe(false);
  });

  it("trims fixed names, removes blank overrides, and drops an empty map", async () => {
    const f = await fixture();
    await app((tx) =>
      writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] }),
    );
    expect(
      await app((tx) =>
        save(tx, f.lunch, f.include, {
          showAsFolder: true,
          overrides: { names: { en: " Bar ", es: "  " }, color: "blue" },
        }),
      ),
    ).toEqual({
      showAsFolder: true,
      overrides: { names: { en: "Bar" }, color: "blue" },
    });
    expect(
      await app((tx) =>
        save(tx, f.lunch, f.include, {
          showAsFolder: true,
          overrides: { names: {}, image: null },
        }),
      ),
    ).toEqual({ showAsFolder: true, overrides: { image: null } });
    expect(await storedRow(f.include)).toEqual({ showAsFolder: true, overrides: { image: null } });
  });

  it("keeps the fixed name and colour when switching off the folder", async () => {
    const f = await fixture();
    const overrides = { names: { en: "Bar" }, color: "blue" } as const;
    await app((tx) => save(tx, f.lunch, f.include, { showAsFolder: true, overrides }));
    expect(await app((tx) => save(tx, f.lunch, f.include, { showAsFolder: false }))).toEqual({
      showAsFolder: false,
      overrides,
    });
    expect(await storedRow(f.include)).toEqual({ showAsFolder: false, overrides });
  });

  it("saves partial overrides and reveals inherited default text after a clear", async () => {
    const f = await fixture();
    await app((tx) =>
      writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] }),
    );
    const accepted = { showAsFolder: true, overrides: { names: { es: "Bebidas" } } };
    expect(
      await app((tx) =>
        save(tx, f.lunch, f.include, {
          showAsFolder: true,
          overrides: { names: { en: "", es: "Bebidas" } },
        }),
      ),
    ).toEqual(accepted);
    expect(await storedRow(f.include)).toEqual(accepted);
    expect(await app((tx) => save(tx, f.lunch, f.include, accepted))).toEqual(accepted);
  });

  it("clearing every fixed name reveals the included menu's names", async () => {
    const f = await fixture();
    const blank = { showAsFolder: true, overrides: { names: { en: "" } } };
    expect(await app((tx) => save(tx, f.lunch, f.include, blank))).toEqual({
      showAsFolder: true,
      overrides: {},
    });
    expect(await storedRow(f.include)).toEqual({ showAsFolder: true, overrides: {} });
    const { nodes } = await app((tx) => readMenuStructure(tx, f.lunch));
    expect(nodes.find((node) => node.memberId === f.include)!.names).toEqual({
      en: "Something to drink",
    });
  });

  it("refuses a bad colour, a photo not in the library, and names that are not text", async () => {
    const f = await fixture();
    const cases: [unknown, string][] = [
      [{ color: "#abcdef" }, "color"],
      [{ color: 5 }, "color"],
      [{ color: { hex: "blue" } }, "color"],
      [{ image: libraryImageName("not-in-library.jpg") }, "image"],
      [{ image: 5 }, "image"],
      [{ image: true }, "image"],
      [{ names: { en: 7 } }, "names"],
      [{ names: "Bar" }, "names"],
      [{ names: ["Bar"] }, "names"],
      [{ names: null }, "names"],
      [{ names: { "not a language": "Bar" } }, "names"],
      [{ names: { EN: "Bar" } }, "names"],
      [{ names: { en: "Bar" }, note: "x" }, "overrides"],
      ["Bar", "overrides"],
      [null, "overrides"],
      [["Bar"], "overrides"],
    ];
    for (const [overrides, field] of cases)
      expect(
        await refusalOf(() =>
          app((tx) =>
            save(tx, f.lunch, f.include, {
              showAsFolder: true,
              overrides,
            } as IncludeFolderInput),
          ),
        ),
        JSON.stringify(overrides),
      ).toEqual({ code: "menu_section.invalid", params: { field: "rows.0.folder." + field } });
    expect(await storedRow(f.include)).toEqual({ showAsFolder: true, overrides: {} });
  });

  it("does not change the included menu, or which menus reach the include", async () => {
    const f = await fixture();
    const offers = () =>
      fx.db.select().from(menuItems).orderBy(asc(menuItems.menuId), asc(menuItems.productId));
    const drinksBefore = await app((tx) => readMenuStructure(tx, f.drinksMenu));
    const offersBefore = await offers();
    await app((tx) =>
      save(tx, f.lunch, f.include, {
        showAsFolder: false,
        overrides: { names: { en: "Bar" }, image: null, color: "blue" },
      }),
    );
    expect(await app((tx) => readMenuStructure(tx, f.drinksMenu))).toEqual(drinksBefore);
    expect(await offers()).toEqual(offersBefore);
  });
});
