import { codeOf } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { BACKUP_KEY_PREFIX, ownArchiveStamp } from "./backup-keys.js";
import type { StorageBackend, StoredObject } from "./storage-backend.js";
import "./errors.js";

export type SupervisedDestinationStatus = DestinationStatus & {
  storedUnderCurrentKey: boolean;
  uploadErrorCode: string | null;
  pruneErrorCode: string | null;
};

export type SupervisedBackupStatus =
  | { configured: false; loadErrorCode?: string }
  | { configured: true; destinations: SupervisedDestinationStatus[] };

export const STATUS_READ_TIMEOUT_MS = 30_000;

/**
 * A destination holding no backup of this box's, or one that could not be read, reads `stale: true`
 * with null times: unhealthy, not absent. A Waitron Cloud this box is no longer connected to keeps
 * `lastBackupAt` while the box holds it. `readErrorCode` is the read's code, never its message.
 * `lastBackupStartedAt` is when that backup's run began, before its copy was taken: a change made
 * before it is in that backup, a later one may not be.
 * `awaitingFirst`: the place was read and shows no backup of this box's (for Waitron Cloud, this
 * box's own file records none for the current connection), and a backup is running or the first one
 * planned since the settings were last saved is not due yet.
 * `keyRefused`: the storage refused the access key at the last backup there.
 * `cloudElsewhere`: the restaurant went live on another box, so this one cannot connect again.
 */
export type DestinationStatus = {
  id: string;
  dueAt?: string;
  lastBackupAt: string | null;
  lastBackupStartedAt: string | null;
  ageSeconds: number | null;
  stale: boolean;
  readErrorCode: string | null;
  awaitingFirst?: true;
  keyRefused?: true;
  cloudElsewhere?: true;
};

/** `loadErrorCode`: the stored settings could not be used, so nothing is configured. */
export type BackupStatus =
  | { configured: false; loadErrorCode?: string }
  | { configured: true; destinations: DestinationStatus[] };

export const unreadDestination = (id: string, readErrorCode: string | null): DestinationStatus => ({
  id,
  lastBackupAt: null,
  lastBackupStartedAt: null,
  ageSeconds: null,
  stale: true,
  readErrorCode,
});

export interface DestinationRead {
  /** Answers by the read limit, as timed out if the listing has not answered by then. */
  status: Promise<DestinationStatus>;
  /** Resolves once the listing itself has settled, which can be after `status` answers; it never
   * resolves for a listing that never settles. */
  settled: Promise<void>;
}

/** When the backup planned after `last` is due; rejects if that cannot be worked out. */
export type PlannedAfter = (last: Date) => Promise<number>;

/** Dated over `staleAfterMs` ahead, or over that old and a day past the next backup planned after
 * it, if that can be worked out. A backup stored within an hour before a planned time counts as
 * that one: the scheduler plans from the end of the whole run, and a storage's clock can be behind. */
export async function isOverdue(
  storedAtMs: number,
  staleAfterMs: number,
  now: Date,
  planned?: PlannedAfter,
): Promise<boolean> {
  const ageMs = now.getTime() - storedAtMs;
  if (ageMs <= staleAfterMs) return ageMs < -staleAfterMs;
  const due = await planned?.(new Date(storedAtMs + 3_600_000)).catch(() => undefined);
  return due === undefined || now.getTime() - due > 86_400_000;
}

/** One destination's freshness. The listing is aborted at the limit, but a folder listing's
 * `readdir` takes no abort signal, so `status` does not wait for it to stop. */
export function readDestinationStatus(
  backend: StorageBackend,
  staleAfterMs: number,
  now: Date,
  nodeId: string,
  readTimeoutMs: number = STATUS_READ_TIMEOUT_MS,
  planned?: PlannedAfter,
): DestinationRead {
  const controller = new AbortController();
  const timedOut = new AppError("backup.destination_timed_out", { timeoutMs: readTimeoutMs });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      // Before the abort, so a listing that fails on the abort answers as timed out, not uncoded.
      reject(timedOut);
      controller.abort(timedOut);
    }, readTimeoutMs);
  });
  let listing: Promise<StoredObject[]>;
  try {
    listing = backend.list(BACKUP_KEY_PREFIX, { signal: controller.signal });
  } catch (err) {
    // No async wrapper: its extra ticks let the timer-order tests pass whichever order the timer uses.
    listing = Promise.reject(err);
  }
  const settled = listing.then(
    () => clearTimeout(timer),
    () => clearTimeout(timer),
  );
  // `Promise.race` subscribes to the listing, so a failure after the limit is handled, not lost.
  const status = Promise.race([listing, limit]).then(
    (objects) => freshness(backend.id, objects, staleAfterMs, now, nodeId, planned),
    (err) => unreadDestination(backend.id, codeOf(err)),
  );
  return { status, settled };
}

async function freshness(
  id: string,
  objects: StoredObject[],
  staleAfterMs: number,
  now: Date,
  nodeId: string,
  planned?: PlannedAfter,
): Promise<DestinationStatus> {
  // The listing is newest-first. A local folder's mtimes come from the box's clock, so after a
  // step back an archive can sit further ahead than staleAfterMs; it says nothing about how
  // recent the last backup is, so the newest archive not that far ahead is judged instead.
  const archives = objects.flatMap((object) => {
    const startedAt = ownArchiveStamp(object.key, nodeId);
    return startedAt === null ? [] : [{ ...object, startedAt }];
  });
  if (archives.length === 0) return unreadDestination(id, null);
  const judged = archives.find(({ mtimeMs }) => mtimeMs - now.getTime() <= staleAfterMs);
  const newest = judged ?? archives[0]!;
  const ageMs = now.getTime() - newest.mtimeMs;
  return {
    id,
    lastBackupAt: new Date(newest.mtimeMs).toISOString(),
    lastBackupStartedAt: newest.startedAt.toISOString(),
    ageSeconds: Math.floor(ageMs / 1000),
    stale: await isOverdue(newest.mtimeMs, staleAfterMs, now, planned),
    readErrorCode: null,
  };
}
