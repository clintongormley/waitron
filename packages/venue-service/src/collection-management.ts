import { saveSettings, type Transaction, type SettingsChange } from "@waitron/db";
import { AppError } from "@waitron/shared";
import {
  COLLECTION_SETTINGS,
  readCollectionSettings,
  type CollectionSettings,
} from "./collection-settings.js";
import { collectionDay, listServiceZones } from "./operations.js";

export async function collectionCounters(tx: Transaction) {
  return (await listServiceZones(tx)).filter((zone) => zone.serviceMode !== "table_tab");
}

export async function isCollectionCounter(tx: Transaction, zoneId: string) {
  return (await collectionCounters(tx)).some((zone) => zone.id === zoneId);
}

export async function saveCollectionSettings(
  tx: Transaction,
  change: SettingsChange<CollectionSettings>,
) {
  const zoneId = change.doc?.zoneId;
  if (zoneId != null && !(await isCollectionCounter(tx, zoneId)))
    throw new AppError("settings.invalid", { module: COLLECTION_SETTINGS.module, field: "zoneId" });
  return saveSettings(tx, COLLECTION_SETTINGS, change);
}

export async function readCollectionManagement(tx: Transaction, at: Date) {
  const settings = await readCollectionSettings(tx);
  const counters = await collectionCounters(tx);
  const counter = counters.find(({ id }) => id === settings.doc.zoneId);
  const day = counter && (await collectionDay(tx, counter.id, at));
  const periods =
    day?.periods.map(({ menuId, startsAt, endsAt }) => ({
      menu: day.menus.find((menu) => menu.menuId === menuId)!.document.menuName,
      startsAt,
      endsAt,
    })) ?? [];
  return { ...settings, counters, periods };
}
