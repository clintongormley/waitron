import { isUuid } from "@waitron/shared";
import type { Database, Transaction } from "./client.js";
import {
  defineSettingsDocument,
  readSettings,
  removeSettings,
  saveSettings,
  type SettingsParse,
} from "./settings.js";

/**
 * The venue's latest recovery pack. `masterKeyPack` is the number of the pack that showed the
 * current master key, and `masterKeySince` when that key took over: for a key after the first,
 * the time of the confirm that took it, not the key's `made_at`. `cloudQr` is whether the latest
 * pack printed Cloud's emergency-start QR code.
 */
export interface PackRecord {
  number: number;
  madeAt: string;
  madeBy: string | null;
  cloudQr: boolean;
  masterKeyPack: number;
  masterKeySince: string;
}

const FIELDS = new Set([
  "number",
  "madeAt",
  "madeBy",
  "cloudQr",
  "masterKeyPack",
  "masterKeySince",
]);

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1;
}

function isIsoTime(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const time = new Date(value);
  return !Number.isNaN(time.getTime()) && time.toISOString() === value;
}

export const RECOVERY_PACK_SETTINGS = defineSettingsDocument<PackRecord>({
  module: "recovery_pack",
  version: 1,
  // A pack describes the venue that printed it, never one set up from its export.
  transfers: false,
  defaults: () => ({
    number: 0,
    madeAt: "",
    madeBy: null,
    cloudQr: false,
    masterKeyPack: 0,
    masterKeySince: "",
  }),
  // An allow-list, so nothing secret can reach a backup through this document.
  parse(input: unknown): SettingsParse<PackRecord> {
    if (typeof input !== "object" || input === null || Array.isArray(input))
      return { ok: false, field: "doc" };
    const value = input as Record<string, unknown>;
    for (const field of Object.keys(value)) if (!FIELDS.has(field)) return { ok: false, field };
    const { number, madeAt, madeBy, cloudQr, masterKeyPack, masterKeySince } = value;
    if (!isCount(number)) return { ok: false, field: "number" };
    if (!isIsoTime(madeAt)) return { ok: false, field: "madeAt" };
    if (madeBy !== null && !(typeof madeBy === "string" && isUuid(madeBy)))
      return { ok: false, field: "madeBy" };
    if (typeof cloudQr !== "boolean") return { ok: false, field: "cloudQr" };
    if (!isCount(masterKeyPack) || masterKeyPack > number)
      return { ok: false, field: "masterKeyPack" };
    if (!isIsoTime(masterKeySince)) return { ok: false, field: "masterKeySince" };
    return { ok: true, doc: { number, madeAt, madeBy, cloudQr, masterKeyPack, masterKeySince } };
  },
});

export async function readPackRecord(db: Database | Transaction): Promise<PackRecord | null> {
  return (await readPackRecordForSave(db)).record;
}

/** The record and the revision a save that replaces it names. */
export async function readPackRecordForSave(
  db: Database | Transaction,
): Promise<{ record: PackRecord | null; revision: number }> {
  const saved = await readSettings(db, RECOVERY_PACK_SETTINGS);
  return { record: saved.revision === 0 ? null : saved.doc, revision: saved.revision };
}

/** Refused with `settings.out_of_date` when the record changed since `revision` was read; with no
 * `revision`, replaces whatever is saved now. */
export async function savePackRecord(
  tx: Transaction,
  record: PackRecord,
  revision?: number,
): Promise<void> {
  await saveSettings(tx, RECOVERY_PACK_SETTINGS, {
    doc: record,
    expectedRevision: revision ?? (await readSettings(tx, RECOVERY_PACK_SETTINGS)).revision,
    personId: record.madeBy,
  });
}

export async function removePackRecord(tx: Transaction): Promise<void> {
  await removeSettings(tx, RECOVERY_PACK_SETTINGS);
}
