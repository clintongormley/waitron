import { createHash } from "node:crypto";
import { readSettings, type Transaction } from "@waitron/db";
import { canonicalJson, type CopyLocation, type PackCopies } from "@waitron/recovery-pack";
import { hasCode, isAppError, normalisePrefix } from "@waitron/shared";
import type { BucketConfig } from "@waitron/stream";
import { isRecord, parseArchiveSettings, parseStoredBucket } from "./archive-settings.js";
import {
  BACKUP_SETTINGS,
  type BackupDocument,
  type StoredArchive,
  type StoredStream,
} from "./backup-settings-document.js";

/** `digest` is absent when there is no copy, and when the settings could not be read. */
export type CopyPlaces = { copies: PackCopies | "unreadable"; digest?: string };

/** The saved settings are parsed with these in place of the sealed keys, so none is opened. */
const STAND_IN = { accessKeyId: "held", secretAccessKey: "held" };

/** `null` when the saved document is not one this version can read. */
export async function readBackupDocument(tx: Transaction): Promise<BackupDocument | null> {
  try {
    return (await readSettings(tx, BACKUP_SETTINGS)).doc;
  } catch (error) {
    if (isAppError(error) && hasCode(error, "settings.invalid")) return null;
    throw error;
  }
}

function locationOf({ endpoint, region, bucket, prefix }: BucketConfig): CopyLocation {
  const folder = normalisePrefix(prefix).slice(0, -1);
  return {
    ...(endpoint === undefined ? {} : { address: endpoint }),
    bucket,
    region,
    ...(folder === "" ? {} : { folder }),
  };
}

function streamLocation({ endpoint, ...stream }: StoredStream): CopyLocation {
  return locationOf(
    parseStoredBucket({ ...stream, ...(endpoint === null ? {} : { endpoint }), ...STAND_IN }),
  );
}

function scheduledPlaces(archive: StoredArchive): { copies: PackCopies; dirs: string[] } {
  if (archive.enabled === false) return { copies: {}, dirs: [] };
  const hasBucket =
    Array.isArray(archive.destinations) &&
    archive.destinations.some((d) => isRecord(d) && d.kind === "s3");
  const { cloud, destinations } = parseArchiveSettings(archive, hasBucket ? STAND_IN : null);
  const own = destinations.find((d) => d.kind === "s3");
  const dirs = destinations.flatMap((d) => (d.kind === "local-fs" ? [d.dir] : [])).sort();
  return {
    copies: {
      ...(own === undefined ? {} : { scheduled: locationOf(own.bucket) }),
      ...(cloud ? { cloud } : {}),
      ...(dirs.length === 0 ? {} : { boxFolder: true }),
    },
    dirs,
  };
}

/** Where the copies are now, as a recovery pack prints them. */
export function copyPlaces(doc: BackupDocument | null): CopyPlaces {
  if (doc === null) return { copies: "unreadable" };
  try {
    const { copies: scheduled, dirs } =
      doc.archive === null ? { copies: {}, dirs: [] } : scheduledPlaces(doc.archive);
    const copies: PackCopies = {
      ...(doc.stream === null ? {} : { continuous: streamLocation(doc.stream) }),
      ...scheduled,
    };
    if (Object.keys(copies).length === 0) return { copies };
    const digest = createHash("sha256").update(canonicalJson({ copies, dirs })).digest("hex");
    return { copies, digest };
  } catch (error) {
    if (isAppError(error) && hasCode(error, "backup.archive_settings_invalid"))
      return { copies: "unreadable" };
    throw error;
  }
}
