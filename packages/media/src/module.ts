import { validateMediaConfiguration } from "./configuration-transfer.js";
import { MEDIA_ROUTES } from "./routes.js";
import { mediaImages } from "@waitron/db";
import { sql } from "drizzle-orm";
import { contentTranslationGap } from "@waitron/menu";
import { normalizeImageMetadata, updateImage } from "./images.js";
import type { ModulePermission, WaitronModule } from "@waitron/module";
import type { ChangeSource } from "@waitron/shared";
import { MEDIA_BACKUP_VERIFICATION } from "./backup-verification.js";
import { PHOTO_HOLDERS } from "./photo-holders.js";
export { MEDIA_TABLES } from "./tables.js";

export const MEDIA_CHANGE_SOURCES: readonly ChangeSource[] = [
  { table: "media_images", type: "media_images" },
];
export const MEDIA_CONFIGURATION_TRANSFER = {
  kind: "tables",
  validate: validateMediaConfiguration,
  tables: [
    { name: "media_blobs", before: ["media_images"] },
    {
      name: "media_images",
      before: PHOTO_HOLDERS.filter((holder) => "transferredAfterPhotos" in holder).map(
        (holder) => holder.table,
      ),
    },
  ],
} as const;
export const MEDIA_PERMISSIONS: readonly ModulePermission[] = [];
export const MEDIA_MODULE: WaitronModule = {
  name: "media",
  version: "0.0.0",
  tier: "mandatory",
  requires: { core: "*", modules: { menu: "*", "venue-service": "*" } },
  tablesIn: "core",
  backup: { verification: MEDIA_BACKUP_VERIFICATION },
  changes: MEDIA_CHANGE_SOURCES,
  configurationTransfer: MEDIA_CONFIGURATION_TRANSFER,
  permissions: MEDIA_PERMISSIONS,
  routes: MEDIA_ROUTES,
  contentTranslations: {
    kind: "image",
    permission: "menu.manage",
    href: "/images",
    candidates(mainLanguage) {
      const { id, names, originalFilename, filename } = mediaImages;
      const mainName = sql`json_extract(${names}, ${`$."${mainLanguage}"`})`;
      return sql`select ${id} as id,
        coalesce(nullif(trim(${mainName}), ''), ${originalFilename}, ${filename}) as name,
        ${names} as names from ${mediaImages}`;
    },
    async writeNames(tx, id, names, fallbackLanguage) {
      await updateImage(tx, id, { names }, fallbackLanguage);
    },
    acceptsSuggestion(names, config) {
      try {
        return !contentTranslationGap([normalizeImageMetadata({ names }).names], config);
      } catch {
        return false;
      }
    },
    suggestionSource(names, config) {
      return (
        [config.defaultLanguage, ...config.languages]
          .map((language) => names[language]?.trim())
          .find((text) => text) ?? ""
      );
    },
  },
};
