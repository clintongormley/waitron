import { defineSettingsDocument, readSettings, type Transaction } from "@waitron/db";
import { isRecord } from "./request-keys.js";

export interface CollectionSettings {
  enabled: boolean;
  zoneId: string | null;
  preparationMinutes: number;
  intervalMinutes: number;
  limit: number;
}

export const COLLECTION_SETTINGS = defineSettingsDocument<CollectionSettings>({
  module: "collection",
  version: 1,
  transfers: false,
  defaults: () => ({
    enabled: false,
    zoneId: null,
    preparationMinutes: 20,
    intervalMinutes: 15,
    limit: 6,
  }),
  parse(value) {
    if (!isRecord(value)) return { ok: false, field: "doc" };
    if (typeof value.enabled !== "boolean") return { ok: false, field: "enabled" };
    if (value.zoneId !== null || value.enabled) {
      if (typeof value.zoneId !== "string" || !value.zoneId) return { ok: false, field: "zoneId" };
    }
    const fields = ["preparationMinutes", "intervalMinutes", "limit"] as const;
    for (const field of fields) {
      const n = value[field];
      if (
        typeof n !== "number" ||
        !Number.isSafeInteger(n) ||
        n < 1 ||
        (field !== "limit" && n > 1440)
      )
        return { ok: false, field };
    }
    const extra = Object.keys(value).find((key) => !["enabled", "zoneId", ...fields].includes(key));
    if (extra !== undefined) return { ok: false, field: extra };
    return { ok: true, doc: value as unknown as CollectionSettings };
  },
});

export function readCollectionSettings(tx: Transaction) {
  return readSettings(tx, COLLECTION_SETTINGS);
}
