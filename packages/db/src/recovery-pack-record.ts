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
 * current master key; `cloudQr`, whether the latest pack printed Cloud's emergency-start QR code.
 */
export interface PackRecord {
  number: number;
  madeAt: string;
  madeBy: string | null;
  cloudQr: boolean;
  masterKeyPack: number;
  /** SHA-256 of the places the latest pack printed for the copies; absent when it named none. */
  copiesDigest?: string;
}

// Setup can save the key even when drawing its PDF fails.
type PackSettings = (PackRecord & { pending?: true }) | { pending: true };

const FIELDS = new Set([
  "pending",
  "number",
  "madeAt",
  "madeBy",
  "cloudQr",
  "masterKeyPack",
  "copiesDigest",
]);

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1;
}

function isIsoTime(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const time = new Date(value);
  return !Number.isNaN(time.getTime()) && time.toISOString() === value;
}

export const RECOVERY_PACK_SETTINGS = defineSettingsDocument<PackSettings>({
  module: "recovery_pack",
  version: 1,
  // A pack describes the venue that printed it, never one set up from its export.
  transfers: false,
  defaults: () => ({ number: 0, madeAt: "", madeBy: null, cloudQr: false, masterKeyPack: 0 }),
  // An allow-list, so nothing secret can reach a backup through this document.
  parse(input: unknown): SettingsParse<PackSettings> {
    if (typeof input !== "object" || input === null || Array.isArray(input))
      return { ok: false, field: "doc" };
    const value = input as Record<string, unknown>;
    for (const field of Object.keys(value)) if (!FIELDS.has(field)) return { ok: false, field };
    if ("pending" in value && value.pending !== true) return { ok: false, field: "pending" };
    if (value.pending && Object.keys(value).length === 1)
      return { ok: true, doc: { pending: true } };
    const { number, madeAt, madeBy, cloudQr, masterKeyPack, copiesDigest } = value;
    if (!isCount(number)) return { ok: false, field: "number" };
    if (!isIsoTime(madeAt)) return { ok: false, field: "madeAt" };
    if (madeBy !== null && !(typeof madeBy === "string" && isUuid(madeBy)))
      return { ok: false, field: "madeBy" };
    if (typeof cloudQr !== "boolean") return { ok: false, field: "cloudQr" };
    if (!isCount(masterKeyPack) || masterKeyPack > number)
      return { ok: false, field: "masterKeyPack" };
    if (
      copiesDigest !== undefined &&
      !(typeof copiesDigest === "string" && /^[0-9a-f]{64}$/.test(copiesDigest))
    )
      return { ok: false, field: "copiesDigest" };
    const record = {
      number,
      madeAt,
      madeBy,
      cloudQr,
      masterKeyPack,
      ...(copiesDigest === undefined ? {} : { copiesDigest }),
    };
    return { ok: true, doc: value.pending ? { ...record, pending: true } : record };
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
  if (saved.revision === 0 || !("number" in saved.doc))
    return { record: null, revision: saved.revision };
  const { number, madeAt, madeBy, cloudQr, masterKeyPack, copiesDigest } = saved.doc;
  return {
    record: {
      number,
      madeAt,
      madeBy,
      cloudQr,
      masterKeyPack,
      ...(copiesDigest === undefined ? {} : { copiesDigest }),
    },
    revision: saved.revision,
  };
}

/** Refused with `settings.out_of_date` when the record changed since `revision` was read; with no
 * `revision`, replaces whatever is saved now. */
export async function savePackRecord(
  tx: Transaction,
  record: PackRecord | { pending: true },
  revision?: number,
  pending?: boolean,
): Promise<void> {
  const saved = await readSettings(tx, RECOVERY_PACK_SETTINGS);
  const keepPending = pending ?? saved.doc.pending;
  await saveSettings(tx, RECOVERY_PACK_SETTINGS, {
    doc: keepPending ? { ...record, pending: true } : record,
    expectedRevision: revision ?? saved.revision,
    personId: "madeBy" in record ? record.madeBy : null,
  });
}

export async function removePackRecord(tx: Transaction): Promise<void> {
  await removeSettings(tx, RECOVERY_PACK_SETTINGS);
}
