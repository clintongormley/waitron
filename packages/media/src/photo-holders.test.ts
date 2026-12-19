import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  customerMenuStyles,
  customThemes,
  menus,
  products,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedDepartmentReceipt,
  seedPerson,
  seedTaxpayer,
  seedVenue,
} from "@waitron/db/testing/seed.js";
import {
  columnsFromOverrides,
  createMenu,
  menuReleases,
  menuVersionImages,
  previewMenu,
  publishMenu,
  readMenuStructure,
  sectionMembers,
  sections,
} from "@waitron/menu";
import { departments } from "@waitron/venue-service";
import { deleteImage, listImages, listImageUsages, uploadImage } from "./images.js";
import { PHOTO_HOLDERS } from "./photo-holders.js";
import { samplePreparedImage } from "./testing/sample-image.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const photo = await samplePreparedImage({ width: 23 });
const lightPhoto = await samplePreparedImage({ width: 29 });

async function upload(tx: Transaction, image: typeof photo) {
  return (await uploadImage(tx, { image, names: { en: "Photo" } }, { fallbackLanguage: "en" }))
    .image;
}

async function usageCount(tx: Transaction, imageId: string): Promise<number | undefined> {
  return (await listImages(tx, {})).images.find((image) => image.id === imageId)?.usageCount;
}

type KeyOf<H> = H extends { table: infer T extends string; column: infer C extends string }
  ? `${T}.${C}`
  : never;
type HolderKey = KeyOf<(typeof PHOTO_HOLDERS)[number]>;

describe("the photo holder list", () => {
  it("names exactly the columns the database protects a photo for", () => {
    const triggers = suite.db.all<{ sql: string }>(
      sql`select sql from sqlite_master where type = 'trigger' and tbl_name = 'media_images' and sql like '%DELETE ON media_images%'`,
    );
    const fromTriggers = triggers.map(({ sql: body }) => {
      const match = /SELECT 1 FROM (\w+)[\s\S]*?WHERE (?:\w+\.)?(\w+) = old\.filename/.exec(body);
      expect(match, body).not.toBeNull();
      return `${match![1]}.${match![2]} -> filename`;
    });
    const fromForeignKeys = suite.db.all<{ holder: string }>(
      sql`select m.name || '.' || f."from" || ' -> ' || f."to" as holder
        from sqlite_master m, pragma_foreign_key_list(m.name) f
        where m.type = 'table' and f."table" = 'media_images'`,
    );
    expect([...fromTriggers, ...fromForeignKeys.map(({ holder }) => holder)].sort()).toEqual(
      PHOTO_HOLDERS.map((h) => `${h.table}.${h.column} -> ${h.refersTo}`).sort(),
    );
  });
});

/** Seeds one use of `filename` in the holder's column and returns how to clear it. */
type SeedUse = (tx: Transaction, filename: string) => Promise<() => Promise<void>>;

const SEED_USE: Record<HolderKey, SeedUse> = {
  "products.image": async (tx, filename) => {
    const [row] = await tx
      .insert(products)
      .values({ name: "Bread", unitPrice: 200, image: filename })
      .returning();
    return async () => {
      await tx.update(products).set({ image: null }).where(eq(products.id, row!.id));
    };
  },
  "sections.image": async (tx, filename) => {
    const menu = await createMenu(tx, { name: "Lunch", image: filename });
    const root = (await readMenuStructure(tx, menu.id)).rootSectionId;
    return async () => {
      await tx.update(sections).set({ image: null }).where(eq(sections.id, root));
    };
  },
  "section_members.folder_image": async (tx, filename) => {
    const [menu] = await tx.insert(menus).values({ name: "Lunch" }).returning();
    const [root] = await tx
      .insert(sections)
      .values({ internalName: null, role: "menu_root", ownerMenuId: menu!.id })
      .returning();
    const [member] = await tx
      .insert(sectionMembers)
      .values({
        sectionId: root!.id,
        position: 0,
        missingName: "Old drinks",
        ...columnsFromOverrides({ image: filename }),
      })
      .returning();
    return async () => {
      await tx
        .update(sectionMembers)
        .set({ folderImage: null })
        .where(eq(sectionMembers.id, member!.id));
    };
  },
  "menu_version_images.filename": async (tx, filename) => {
    await seedPerson(tx, { id: "manager", displayName: "Test manager" });
    const menu = await createMenu(tx, { name: "Lunch" });
    const { versionId } = await publishMenu(
      tx,
      menu.id,
      (await previewMenu(tx, menu.id)).hash,
      "manager",
    );
    await tx.insert(menuVersionImages).values({ versionId, filename });
    return async () => {
      await tx
        .update(menuReleases)
        .set({ state: "superseded" })
        .where(eq(menuReleases.versionId, versionId));
    };
  },
  "departments.receipt_logo_image_id": async (tx, filename) => {
    await seedVenue(tx, { name: "Dining room", invoiceLocales: ["es-ES"] });
    const [row] = await tx
      .insert(departments)
      .values({ name: "Dining", tradingName: "Room" })
      .returning();
    await seedDepartmentReceipt(tx, row!.id, { logo: filename });
    return async () => {
      await tx
        .update(departments)
        .set({ receiptLogoImageId: null, receiptText: {} })
        .where(eq(departments.id, row!.id));
    };
  },
  "custom_themes.logo_light_image": async (tx, filename) => {
    const [row] = await tx
      .insert(customThemes)
      .values({ name: "Zest", nameKey: "zest", theme: {}, logoLightImage: filename })
      .returning();
    return async () => {
      await tx
        .update(customThemes)
        .set({ logoLightImage: null })
        .where(eq(customThemes.id, row!.id));
    };
  },
  "custom_themes.logo_dark_image": async (tx, filename) => {
    const light = await upload(tx, lightPhoto);
    const [row] = await tx
      .insert(customThemes)
      .values({
        name: "Night",
        nameKey: "night",
        theme: {},
        logoLightImage: light.filename,
        logoDarkImage: filename,
      })
      .returning();
    return async () => {
      await tx
        .update(customThemes)
        .set({ logoDarkImage: null })
        .where(eq(customThemes.id, row!.id));
    };
  },
  "customer_menu_styles.logo_image": async (tx, filename) => {
    const [row] = await tx
      .insert(customerMenuStyles)
      .values({ name: "Lunch style", nameKey: "lunch style", appearance: {}, logoImage: filename })
      .returning();
    return async () => {
      await tx
        .update(customerMenuStyles)
        .set({ logoImage: null })
        .where(eq(customerMenuStyles.id, row!.id));
    };
  },
};

it.each(PHOTO_HOLDERS.map((holder) => `${holder.table}.${holder.column}` as HolderKey))(
  "a photo %s names is counted, listed and kept until that use is cleared",
  async (key) => {
    await seedTaxpayer(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const image = await upload(tx, photo);
      const clear = await SEED_USE[key](tx, image.filename);
      expect(await usageCount(tx, image.id)).toBe(1);
      expect(await listImageUsages(tx, image.id)).toHaveLength(1);
      expect((await deleteImage(tx, image.id, null)).deleted).toBe(false);

      await clear();
      expect(await usageCount(tx, image.id)).toBe(0);
      expect(await deleteImage(tx, image.id, null)).toEqual({ deleted: true, uses: [] });
    });
  },
);
