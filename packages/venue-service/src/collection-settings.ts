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
  transfers: true,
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
  clearMissing: (doc, held) =>
    doc.zoneId === null || held("floor_zones", doc.zoneId)
      ? doc
      : { ...doc, enabled: false, zoneId: null },
});

export function readCollectionSettings(tx: Transaction) {
  return readSettings(tx, COLLECTION_SETTINGS);
}

// A pause is working state, so an open configuration form must keep its own revision.
export const COLLECTION_PAUSE = defineSettingsDocument<{
  paused: boolean;
  until: number | null;
}>({
  module: "collection_pause",
  version: 1,
  transfers: false,
  defaults: () => ({ paused: false, until: null }),
  parse(value) {
    if (!isRecord(value)) return { ok: false, field: "doc" };
    const { paused, until } = value;
    if (typeof paused !== "boolean") return { ok: false, field: "paused" };
    if (until !== null && (typeof until !== "number" || new Date(until).getTime() !== until))
      return { ok: false, field: "until" };
    return { ok: true, doc: { paused, until } };
  },
});

export async function collectionPause(tx: Transaction, at: Date) {
  const { doc } = await readSettings(tx, COLLECTION_PAUSE);
  if (!doc.paused || (doc.until !== null && doc.until <= at.getTime())) return null;
  return {
    state: "paused" as const,
    opensAt: doc.until === null ? null : new Date(doc.until).toISOString(),
  };
}
