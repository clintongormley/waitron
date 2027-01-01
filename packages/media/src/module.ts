import { validateMediaConfiguration } from "./configuration-transfer.js";
import { MEDIA_ROUTES } from "./routes.js";
import { imageTranslations } from "./images.js";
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
  contentTranslations: imageTranslations,
};
