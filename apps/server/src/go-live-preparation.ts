import { menus, readSettings, type Transaction, type PreparationSource } from "@waitron/db";
import { liveVersions, menuStatus, previewMenu } from "@waitron/menu";
import { AppError } from "@waitron/shared";
import { eq } from "drizzle-orm";
import { BACKUP_SETTINGS } from "./backup-settings-document.js";

export type PracticeCloud = Pick<
  PreparationSource,
  "origin" | "venueId" | "installationId" | "remoteAccess"
>;

export async function readPreparation(
  tx: Transaction,
  cloud: PracticeCloud,
  destination: "file" | "live",
): Promise<PreparationSource> {
  const { archive } = (await readSettings(tx, BACKUP_SETTINGS)).doc;

  return {
    origin: cloud.origin,
    venueId: cloud.venueId,
    installationId: cloud.installationId,
    remoteAccess: cloud.remoteAccess,
    cloudBackups: archive?.enabled === true && archive.cloud === true,
    menus: await preparationMenus(tx, destination),
  };
}

async function preparationMenus(tx: Transaction, destination: "file" | "live") {
  const rows = await tx
    .select({
      id: menus.id,
      name: menus.name,
      address: menus.onlineAddress,
      online: menus.onlineEnabled,
    })
    .from(menus)
    .where(eq(menus.active, true));
  const ids = rows.map((row) => row.id);
  const published = new Set<string>();
  if (destination !== "file") {
    for (const id of (await liveVersions(tx, ids, "metadata")).keys()) published.add(id);
  } else {
    const statuses = await menuStatus(tx, ids);
    for (const { id, name } of rows) {
      const state = statuses.get(id)?.state;
      if (state === "current") published.add(id);
      if (state !== "changed") continue;
      const preview = await previewMenu(tx, id);
      const price = preview.changes
        .filter((change) => change.kind === "price_changed")
        .find((change) => change.from !== change.to);
      throw new AppError("configuration_export.menu_changed", {
        menuId: id,
        menu: name,
        ...(price && {
          dish: price.variant ? [price.name, price.variant.name].join(" · ") : price.name,
          draft: price.to,
          live: price.from,
        }),
      });
    }
  }
  return rows
    .filter((row) => row.address !== null || published.has(row.id))
    .map(({ id, address, online }) => ({
      id,
      address,
      online,
      published: published.has(id),
    }));
}
