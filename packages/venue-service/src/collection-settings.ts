import { isCustomerMenuAddress, isUuid } from "@waitron/shared";
import {
  defineSettingsDocument,
  readSettings,
  type SettingsParse,
  type Transaction,
} from "@waitron/db";
import { isRecord } from "./request-keys.js";

export interface CollectionSettings {
  enabled: boolean;
  address?: string;
  zoneId: string | null;
  preparationMinutes: number;
  intervalMinutes: number;
  limit: number;
}

const defaultCollection = (): CollectionSettings => ({
  enabled: false,
  zoneId: null,
  preparationMinutes: 20,
  intervalMinutes: 15,
  limit: 6,
});

/** Reads a document that holds one entry for each department id. */
export function byDepartment<T extends object>(parse: (value: unknown) => SettingsParse<T>) {
  return (value: unknown): SettingsParse<Record<string, T>> => {
    if (!isRecord(value)) return { ok: false, field: "doc" };
    const doc: Record<string, T> = {};
    for (const [id, entry] of Object.entries(value)) {
      if (!isUuid(id)) return { ok: false, field: "departmentId" };
      const result = parse(entry);
      if (!result.ok) return result;
      doc[id] = result.doc;
    }
    return { ok: true, doc };
  };
}

export type Addressed = { enabled: boolean; address?: string };

/** Lowers an entry's address and refuses one already in `taken`. */
export function parseAddress<T extends Addressed>(doc: T, taken: Set<string>): SettingsParse<T> {
  if (!Object.hasOwn(doc, "address")) return { ok: true, doc };
  const address = typeof doc.address === "string" ? doc.address.toLowerCase() : "";
  if (!isCustomerMenuAddress(address) || taken.has(address)) return { ok: false, field: "address" };
  taken.add(address);
  return { ok: true, doc: { ...doc, address } };
}

export const COLLECTION_SETTINGS = defineSettingsDocument<Record<string, CollectionSettings>>({
  module: "collection",
  version: 1,
  transfers: true,
  defaults: () => ({}),
  parse(input) {
    const addresses = new Set<string>();
    return byDepartment<CollectionSettings>((value) => {
      if (!isRecord(value)) return { ok: false, field: "doc" };
      if (typeof value.enabled !== "boolean") return { ok: false, field: "enabled" };
      if (value.zoneId !== null || value.enabled) {
        if (typeof value.zoneId !== "string" || !value.zoneId)
          return { ok: false, field: "zoneId" };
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
      const extra = Object.keys(value).find(
        (key) => !["enabled", "zoneId", "address", ...fields].includes(key),
      );
      if (extra !== undefined) return { ok: false, field: extra };
      return parseAddress(value as unknown as CollectionSettings, addresses);
    })(input);
  },
  clearMissing: (doc, held) =>
    Object.fromEntries(
      Object.entries(doc)
        .filter(([id]) => held("departments", id))
        .map(([id, settings]) => [
          id,
          settings.zoneId === null || held("floor_zones", settings.zoneId)
            ? settings
            : { ...settings, enabled: false, zoneId: null },
        ]),
    ),
});

export async function collectionChoice(tx: Transaction, departmentId?: string) {
  const { doc, revision } = await readSettings(tx, COLLECTION_SETTINGS);
  const ids = Object.keys(doc);
  const id = departmentId ?? (ids.length === 1 ? ids[0] : undefined);
  return {
    departmentId: id,
    ambiguous: departmentId === undefined && ids.length > 1,
    revision,
    doc: (id && Object.hasOwn(doc, id) ? doc[id] : undefined) ?? defaultCollection(),
  };
}

// A pause is working state, so an open configuration form must keep its own revision.
type Pause = { paused: boolean; until: number | null };
export const COLLECTION_PAUSE = defineSettingsDocument<Record<string, Pause>>({
  module: "collection_pause",
  version: 1,
  transfers: false,
  defaults: () => ({}),
  parse: byDepartment<Pause>((value) => {
    if (!isRecord(value)) return { ok: false, field: "doc" };
    const { paused, until } = value;
    if (typeof paused !== "boolean") return { ok: false, field: "paused" };
    if (until !== null && (typeof until !== "number" || new Date(until).getTime() !== until))
      return { ok: false, field: "until" };
    return { ok: true, doc: { paused, until } };
  }),
});

export async function collectionPause(tx: Transaction, at: Date, departmentId: string) {
  const doc = (await readSettings(tx, COLLECTION_PAUSE)).doc[departmentId];
  if (!doc?.paused || (doc.until !== null && doc.until <= at.getTime())) return null;
  return {
    state: "paused" as const,
    opensAt: doc.until === null ? null : new Date(doc.until).toISOString(),
  };
}
