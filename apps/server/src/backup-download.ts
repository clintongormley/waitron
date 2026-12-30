import { randomUUID } from "node:crypto";
import { mkdir, open, readdir, readFile, rm, stat, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { readCurrentMasterKey, type Database } from "@waitron/db";
import { codeOf } from "@waitron/server-kit";
import { hasCode, isAppError } from "@waitron/shared";
import { BACKUP_DOWNLOAD_DIR, BACKUP_DOWNLOAD_MARK_FILE } from "@waitron/store";
import { loadBackupKey } from "./backup-config.js";
import type { BackupKeyRecord } from "./backup-env-writer.js";
import { backupKeyFacts } from "./backup-key-record.js";
import { backupArchiveKey } from "./backup-keys.js";
import type { BackupSupervisor } from "./backup-supervisor.js";
import { fullDiskFailure } from "./boot-failure.js";
import { errnoOf } from "./errno.js";
import { freeBytes } from "./free-bytes.js";
import { SPACE_LOW_BYTES } from "./free-space-watch.js";
import { removeFileDurable, writeFileDurable } from "./fs-atomic.js";
import type { JobDefinition } from "./job-runner.js";
import type { Logger } from "./logger.js";
import { MAX_ARCHIVE_UPLOAD_BYTES } from "./setup-archive-upload.js";

export const BACKUP_DOWNLOAD_KEEP_MS = 3_600_000;
const DELETE_AGAIN_MS = 60_000;
/** Refusals that last until the box holds a backup key it can use; a reload of the backups wakes the
 * job to look again. */
const KEY_REFUSALS: readonly string[] = ["no_key", "older_key"];
type KeyRefusal = "no_key" | "older_key";

export type BackupDownloadRefusal =
  | "over_limit"
  | "no_room"
  | "no_key"
  | "older_key"
  | "settings_changed"
  | "box_restarted"
  | "unknown";

/** `askedBy` is the person whose press started the file. */
type Asked = { id: string; askedBy: string };
/** `neededBytes` counts the space the box keeps free, so it is always more than `availableBytes`. */
type RoomFigures = { neededBytes: number; availableBytes: number };
export type BackupDownloadView =
  | { status: "idle" }
  | { status: "idle"; cause: KeyRefusal }
  | ({ status: "making" } & Asked)
  | ({ status: "ready"; name: string; bytes: number; until: string } & Asked)
  | ({ status: "refused"; cause: BackupDownloadRefusal } & Partial<RoomFigures> & Asked);

export interface BackupDownload {
  view(): BackupDownloadView;
  /** Starts a file, or answers the one already being made or ready. */
  start(personId: string): BackupDownloadView;
  /** False when `id` is not being made. The part written goes as the job unwinds. */
  cancel(id: string): boolean;
  /** False when `id` is not the ready file. */
  remove(id: string, reason?: "sent"): Promise<boolean>;
  /** The ready file, already open, so a save finishes whatever deletes it. The caller closes it. */
  open(id: string): Promise<{ name: string; bytes: number; handle: FileHandle } | null>;
  /** Called once the venue holds a new master key: the ready file opens only with the old one. */
  masterKeyTaken(): Promise<void>;
  stopForShutdown(): void;
  job(): JobDefinition;
}

export interface BackupDownloadDeps {
  supervisor: Pick<BackupSupervisor, "captureDownload"> & { current(): { recoveryKey?: string } };
  db: Database;
  nodeId: string;
  stateDir: string;
  readBoxEnv: () => Promise<Record<string, string | undefined>>;
  now: () => Date;
  changed: () => void;
  wake: () => void;
  log: Logger;
  onFailure?: (error: unknown) => void;
  /** DI for tests; defaults to `MAX_ARCHIVE_UPLOAD_BYTES`. */
  maxBytes?: number;
}

type Making = Asked & {
  status: "making";
  controller: AbortController;
  /** Leaves the mark on disk, so the next start says the box restarted. */
  keepMark?: true;
};
type Ready = Asked & { status: "ready"; name: string; bytes: number; until: number };
type Refused = Asked & {
  status: "refused";
  cause: BackupDownloadRefusal;
  until: number;
  figures?: RoomFigures;
};

export async function createBackupDownload(deps: BackupDownloadDeps): Promise<BackupDownload> {
  const { log, stateDir } = deps;
  const dir = join(stateDir, BACKUP_DOWNLOAD_DIR);
  const mark = join(stateDir, BACKUP_DOWNLOAD_MARK_FILE);
  const maxBytes = deps.maxBytes ?? MAX_ARCHIVE_UPLOAD_BYTES;
  const untilNextHour = () => deps.now().getTime() + BACKUP_DOWNLOAD_KEEP_MS;
  const refusal = ({ id, askedBy }: Asked, cause: BackupDownloadRefusal): Refused => ({
    status: "refused",
    id,
    askedBy,
    cause,
    until: KEY_REFUSALS.includes(cause) ? Infinity : untilNextHour(),
  });
  let current: Making | Ready | Refused | undefined;
  /** Why the last pass found no backup key the box can use. */
  let keyRefusal: KeyRefusal | undefined;
  let stopped = false;

  /** False, and logged, when something is left: a file for a later pass, the mark for the next start. */
  const quietly = async (work: Promise<unknown>): Promise<boolean> => {
    try {
      await work;
    } catch (error) {
      if (errnoOf(error) === "ENOENT") return true;
      log("warn", "backup.download_remove_failed", { errno: errnoOf(error) ?? null });
      return false;
    }
    return true;
  };
  const removeMark = () => quietly(removeFileDurable(mark));
  async function removeOthers(): Promise<void> {
    const found = await readdir(dir);
    // Read after the folder is listed: a file started meanwhile is either kept or not listed.
    const kept = current?.status === "refused" ? undefined : current?.id;
    const others = found.filter((id) => id !== kept);
    await Promise.all(others.map((id) => rm(join(dir, id), { recursive: true, force: true })));
  }
  /** Deletes every file but the one being made or ready; false when one is left. */
  const sweep = () => quietly(removeOthers());

  try {
    const { id, askedBy } = JSON.parse(await readFile(mark, "utf8")) as Partial<Asked>;
    if (typeof id === "string" && typeof askedBy === "string")
      current = refusal({ id, askedBy }, "box_restarted");
    else await removeMark();
  } catch (error) {
    if (errnoOf(error) !== "ENOENT") {
      log("warn", "backup.download_mark_unreadable", { errno: errnoOf(error) ?? null });
      await removeMark();
    }
  }

  /** A record past its hour is gone to every reader, before a pass deletes it. */
  const live = () =>
    current === undefined || current.status === "making" || current.until > deps.now().getTime()
      ? current
      : undefined;

  function view(): BackupDownloadView {
    const record = live();
    if (record === undefined)
      return keyRefusal === undefined ? { status: "idle" } : { status: "idle", cause: keyRefusal };
    const { id, askedBy } = record;
    if (record.status === "making") return { status: "making", id, askedBy };
    if (record.status === "refused")
      return { status: "refused", id, askedBy, cause: record.cause, ...record.figures };
    const { name, bytes } = record;
    const until = new Date(record.until).toISOString();
    return { status: "ready", id, askedBy, name, bytes, until };
  }

  function become(next: typeof current): void {
    current = next;
    deps.changed();
  }

  function stopMaking(next: BackupDownloadRefusal | undefined): void {
    if (current?.status !== "making") return;
    const { controller } = current;
    become(next === undefined ? undefined : refusal(current, next));
    controller.abort();
    deps.wake();
  }

  async function removeReady(): Promise<void> {
    if (current?.status !== "ready") return;
    become(undefined);
    if (!(await sweep())) deps.wake();
  }

  async function currentKey(): Promise<BackupKeyRecord | KeyRefusal> {
    const env = await deps.readBoxEnv();
    const masterKey = await readCurrentMasterKey(deps.db);
    const facts = backupKeyFacts(env, masterKey?.publicKey ?? null);
    const key = facts === null ? undefined : loadBackupKey(env);
    if (key === undefined || masterKey === null) return "no_key";
    const running = deps.supervisor.current().recoveryKey ?? key.key;
    return facts!.fromCurrentMasterKey && running === key.key ? key : "older_key";
  }

  async function capture(
    record: Making,
    attempt: AbortSignal,
  ): Promise<Ready | BackupDownloadRefusal> {
    const { id, askedBy } = record;
    const key = await currentKey();
    if (typeof key === "string") return key;
    const name = backupArchiveKey(deps.now(), { nodeId: deps.nodeId });
    const downloadPath = join(dir, id, name);
    await mkdir(join(dir, id), { recursive: true, mode: 0o700 });
    const outcome = await deps.supervisor.captureDownload({
      attempt,
      key,
      downloadPath,
      spaceFloorBytes: SPACE_LOW_BYTES,
    });
    if (outcome !== "made") return outcome;
    const { size: bytes } = await stat(downloadPath);
    if (bytes > maxBytes) return "over_limit";
    return { status: "ready", id, askedBy, name, bytes, until: untilNextHour() };
  }

  async function failed(record: Making, error: unknown): Promise<Refused | BackupDownloadRefusal> {
    if (isAppError(error) && hasCode(error, "backup.staging_space_low")) {
      const { neededBytes, availableBytes, afterDeleting } = error.params;
      // Only a room step sets it, and a download's one room step is before the copy.
      if (afterDeleting === undefined) return "no_room";
      return { ...refusal(record, "no_room"), figures: { neededBytes, availableBytes } };
    }
    if (["ENOSPC", "EDQUOT"].includes(errnoOf(error) ?? "")) return "no_room";
    if (fullDiskFailure(error, await freeBytes(stateDir))) return "no_room";
    deps.onFailure?.(error);
    log("error", "backup.download_failed", {
      errorCode: codeOf(error),
      errno: errnoOf(error) ?? null,
    });
    return "unknown";
  }

  async function make(record: Making, stopping: AbortSignal): Promise<void> {
    const attempt = AbortSignal.any([record.controller.signal, stopping]);
    let result: Ready | Refused | BackupDownloadRefusal;
    try {
      const { id, askedBy } = record;
      await writeFileDurable(mark, JSON.stringify({ id, askedBy }), 0o600);
      attempt.throwIfAborted();
      result = await capture(record, attempt);
    } catch (error) {
      result = attempt.aborted ? "unknown" : await failed(record, error);
    }
    if (stopping.aborted && current === record) record.keepMark = true;
    // Before the file is shown as ready, so a restart never says a finished file was not.
    if (!record.keepMark) await removeMark();
    if (current === record) {
      const cause = stopping.aborted ? "box_restarted" : result;
      become(typeof cause === "string" ? refusal(record, cause) : cause);
    }
  }

  const making = (): Making | undefined => (current?.status === "making" ? current : undefined);

  const job: JobDefinition = {
    name: "backups.download",
    applies: () => true,
    minSleepMs: 1_000,
    maxSleepMs: BACKUP_DOWNLOAD_KEEP_MS,
    backoff: { firstMs: 60_000, maxMs: BACKUP_DOWNLOAD_KEEP_MS },
    async onStop() {
      stopped = true;
      const next = making();
      if (next !== undefined) await make(next, AbortSignal.abort());
    },
    async pass({ signal }) {
      for (let next = making(); next !== undefined; next = making()) {
        await sweep();
        await make(next, signal);
      }
      // A key that cannot be read changes nothing, and is read again in a minute.
      const key = await currentKey().catch(() => undefined);
      const last = keyRefusal;
      if (key !== undefined) keyRefusal = typeof key === "string" ? key : undefined;
      const held = current?.status === "refused" && KEY_REFUSALS.includes(current.cause);
      if (held && typeof key === "object") become(undefined);
      else if (keyRefusal !== last) deps.changed();
      if (current !== undefined && live() === undefined) {
        become(undefined);
        await removeMark();
      }
      const again =
        (await sweep()) && key !== undefined ? Infinity : deps.now().getTime() + DELETE_AGAIN_MS;
      const ends = current === undefined || current.status === "making" ? Infinity : current.until;
      const next = Math.min(again, ends);
      return { nextDueAt: next === Infinity ? null : new Date(next) };
    },
  };

  return {
    view,
    start(personId) {
      const held = live();
      if (held !== undefined && held.status !== "refused") return view();
      const asked = { id: randomUUID(), askedBy: personId };
      if (stopped) become(refusal(asked, "unknown"));
      else become({ ...asked, status: "making", controller: new AbortController() });
      deps.wake();
      return view();
    },
    cancel(id) {
      if (current?.status !== "making" || current.id !== id) return false;
      stopMaking(undefined);
      return true;
    },
    async remove(id, reason) {
      // A transfer can finish after the hour for opening the file has passed.
      const record = reason === "sent" ? current : live();
      if (record?.status !== "ready" || record.id !== id) return false;
      await removeReady();
      return true;
    },
    async open(id) {
      const record = live();
      if (record?.status !== "ready" || record.id !== id) return null;
      const { name, bytes } = record;
      try {
        return { name, bytes, handle: await open(join(dir, id, name), "r") };
      } catch (error) {
        if (errnoOf(error) === "ENOENT") return null;
        throw error;
      }
    },
    async masterKeyTaken() {
      stopMaking("settings_changed");
      await removeReady();
    },
    stopForShutdown() {
      if (current?.status === "making") current.keepMark = true;
      stopMaking("unknown");
    },
    job: () => job,
  };
}
