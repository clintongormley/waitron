import { lockVenueDatabase, readVenueHolder } from "@waitron/db";
import { codeOf } from "@waitron/server-kit";
import { isAppError, nodeId } from "@waitron/shared";
import { HANDOVER_DIR, REPLACED_FILE, STOP_MARK_FILE } from "@waitron/store";
import { lstat, readFile, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { errnoOf } from "./errno.js";
import { mkdirDurable, syncFolderHolding, writeFileDurable } from "./fs-atomic.js";
import type { Logger } from "./logger.js";
import type { BucketReplacement } from "./stream-host.js";

const MARK = { version: 1, mark: "restart" };

export interface PreviousStop {
  restart: boolean;
  heartbeatAt: string | null;
}

export function writeRestartMark(stateDir: string): Promise<void> {
  return writeFileDurable(join(stateDir, STOP_MARK_FILE), JSON.stringify(MARK), 0o600);
}

export async function clearRestartMark(stateDir: string): Promise<void> {
  await clearMark(join(stateDir, STOP_MARK_FILE));
}

export function writeReplacementMark(stateDir: string, evidence: BucketReplacement): Promise<void> {
  return writeFileDurable(join(stateDir, REPLACED_FILE), JSON.stringify(evidence), 0o600);
}

export function hasReplacementMark(stateDir: string): Promise<boolean> {
  return hasMark(join(stateDir, REPLACED_FILE));
}

function relinquishmentMark(stateDir: string, sourceId: string): string {
  return join(stateDir, HANDOVER_DIR, `relinquished-${nodeId(sourceId)}`);
}

export async function writeRelinquishmentMark(stateDir: string, sourceId: string): Promise<void> {
  const file = relinquishmentMark(stateDir, sourceId);
  const folder = dirname(file);
  await mkdirDurable(folder, 0o700);
  // Capture may already have created the folder without syncing its parent.
  await syncFolderHolding(folder);
  await writeFileDurable(file, "", 0o600);
}

export function hasRelinquishmentMark(stateDir: string, sourceId: string): Promise<boolean> {
  return hasMark(relinquishmentMark(stateDir, sourceId));
}

async function hasMark(file: string): Promise<boolean> {
  try {
    await lstat(file);
    return true;
  } catch (error) {
    if (errnoOf(error) === "ENOENT") return false;
    throw error;
  }
}

export function clearReplacementMark(stateDir: string): Promise<void> {
  return clearMark(join(stateDir, REPLACED_FILE));
}

async function clearMark(file: string): Promise<void> {
  try {
    await unlink(file);
  } catch (error) {
    if (errnoOf(error) === "ENOENT") return;
    throw error;
  }
  await syncFolderHolding(file);
}

export async function readPreviousStop(
  { stateDir, venueDir }: { stateDir: string; venueDir: string },
  log: Logger,
  lockVenue = lockVenueDatabase,
  readHolder = readVenueHolder,
): Promise<PreviousStop> {
  // Taking the venue lock overwrites the preceding process's heartbeat.
  const holder = readHolder(venueDir);
  const heartbeatAt = holder?.kind === "server" ? holder.heartbeatAt : null;
  const file = join(stateDir, STOP_MARK_FILE);
  let restart = false;
  try {
    await lstat(file);
    const hold = await lockVenue(venueDir);
    try {
      const mark: unknown = JSON.parse(await readFile(file, "utf8"));
      restart =
        typeof mark === "object" &&
        mark !== null &&
        "version" in mark &&
        mark.version === MARK.version &&
        "mark" in mark &&
        mark.mark === MARK.mark;
      if (!restart) log("warn", "server.stop_mark_unreadable");
    } catch (error) {
      if (errnoOf(error) !== "ENOENT") log("warn", "server.stop_mark_unreadable");
    } finally {
      try {
        await clearRestartMark(stateDir);
      } finally {
        hold.release();
      }
    }
  } catch (error) {
    if (isAppError(error) && error.code === "provisioning.database_in_use")
      return { restart: false, heartbeatAt: null };
    if (errnoOf(error) !== "ENOENT")
      log("warn", "server.stop_mark_unreadable", { errorCode: codeOf(error) });
  }
  return { restart, heartbeatAt };
}
