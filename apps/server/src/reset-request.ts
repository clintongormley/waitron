import { SETUP_OPERATION_FILE } from "@waitron/store";
import { RESET_REQUEST_FILE, TRADING_ENV_FILE } from "@waitron/store";
import { assertVenueFirstSetupAllowed } from "@waitron/provisioning";
import { existsSync } from "node:fs";
import { lstat, readFile, readdir, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";
import {
  lockVenueDatabase,
  openVenueDatabase,
  readNodeMembership,
  type Database,
  type NodeDatabase,
  type VenueLock,
} from "@waitron/db";
import { readPinnedPrimaryKey } from "@waitron/node-db";
import { hasOperationalVenue, readTaxpayerIdentities } from "@waitron/provisioning";
import { codeOf } from "@waitron/server-kit";
import {
  hasOrphanedVenuePages,
  BACKUP_ENV_FILE,
  DISK_ROOT_DIR,
  RESTORE_DISK_ROOT_FILE,
  NODE_FILE,
  PAIR_COPY_DIR,
  PAIR_STORE_DIR,
  SECRETS_ENV_FILE,
  TLS_DIR,
  TLS_REPAIR_FLOW_DIR,
  TLS_JOINED_FILE,
  VENUE_FILE,
} from "@waitron/store";
import { wipeVenueDatabases } from "./db-wipe.js";
import { PENDING_ADOPTION_FILE, readPendingAdoption } from "./finish-adoption.js";
import { failedAtFolderSync, writeFileDurable } from "./fs-atomic.js";
import { joinedAnotherBox } from "./box-tls-install.js";
import type { Logger } from "./logger.js";
import { createSetupOperationStore, isUnfinishedAdopt } from "./setup-operation.js";
import { copyNeededLink, signedJoinRemoval } from "./spare-copy.js";
import { reachDisk } from "./sync-path.js";

const MARKER = RESET_REQUEST_FILE;

export interface StagedResetDeps {
  stateDir: string;
  /** The directory holding `venue.db` and `node.db`. */
  venueDir: string;
  log: Logger;
}

/** Stage the reset of the adopt `operationId`, for the next start to carry out. */
export async function stageResetRequest(stateDir: string, operationId: string): Promise<void> {
  await writeResetMarker(stateDir, { version: 1, operationId });
}

export async function stageRemovedSpareReset(
  stateDir: string,
  removedSpareId: string,
): Promise<void> {
  await writeResetMarker(stateDir, { version: 2, removedSpareId });
}

async function writeResetMarker(stateDir: string, request: object): Promise<void> {
  try {
    await writeFileDurable(join(stateDir, MARKER), JSON.stringify(request), 0o600);
  } catch (error) {
    if (failedAtFolderSync(error)) await rm(join(stateDir, MARKER), { force: true });
    throw error;
  }
}

function noStagedCopy(stateDir: string): Promise<boolean> {
  return lstat(join(stateDir, PAIR_COPY_DIR)).then(
    () => false,
    (err: NodeJS.ErrnoException) => err.code === "ENOENT",
  );
}

export async function canResetRemovedSpare(
  stateDir: string,
  db: Database,
  node: NodeDatabase,
  nodeId: string,
): Promise<boolean> {
  const pending = await readPendingAdoption(stateDir);
  if (pending?.standby?.nodeId !== nodeId) return false;
  if ((await copyNeededLink({ db, node, nodeId })) === undefined) return false;
  const pin = await readPinnedPrimaryKey(node, nodeId);
  return (
    pin !== null &&
    pin.primaryNodeId === pending.originNodeId &&
    signedJoinRemoval(await readNodeMembership(db), pin, nodeId) &&
    (await noStagedCopy(stateDir)) &&
    (await readTaxpayerIdentities(db)).length === 0 &&
    !(await hasOperationalVenue(db))
  );
}

/** Finish clearing the join before setup opens either database. */
export async function runRemovedSpareReset(deps: StagedResetDeps): Promise<boolean> {
  const marker = join(deps.stateDir, MARKER);
  // An unreadable request belongs to the normal startup failure counter.
  const possibleRequest = await readResetMarker(deps.stateDir).catch(() => null);
  if (parseResetMarker(possibleRequest)?.version !== 2) return false;
  const hold = await lockVenueDatabase(deps.venueDir);
  try {
    const request = parseResetMarker(await readResetMarker(deps.stateDir));
    if (request?.version !== 2 || typeof request.removedSpareId !== "string") return false;
    if (request.phase !== undefined && request.phase !== "deleting") return false;
    const deleting = request.phase === "deleting";
    let allowed = false;
    let reason = "removed_spare_changed";
    try {
      await assertVenueFirstSetupAllowed(deps.venueDir, deps.stateDir);
      if (deleting) {
        allowed = (await noStagedCopy(deps.stateDir)) && !(await holdsVenue(deps.venueDir));
      } else if ([VENUE_FILE, NODE_FILE].every((file) => existsSync(join(deps.venueDir, file)))) {
        const store = await openVenueDatabase(deps.venueDir);
        try {
          allowed = await canResetRemovedSpare(
            deps.stateDir,
            store.venue,
            store.node,
            request.removedSpareId,
          );
        } finally {
          await store.close();
        }
      }
    } catch (error) {
      allowed = false;
      reason = codeOf(error);
    }
    if (!allowed) {
      await rm(marker, { force: true });
      deps.log("warn", "setup.reset_discarded", { reason });
      return false;
    }
    // A1735: "so what files are set aside? nobody can access those files anyway, so why are we doing that?"
    // The owner chose "2", to delete this empty, removed join (Lane D questions, 1 Dec 11:52).
    // Keep that decision on disk before erasing the signed chart, so a restart can finish it.
    if (!deleting) await writeResetMarker(deps.stateDir, { ...request, phase: "deleting" });
    await wipeVenueDatabases(deps.venueDir, deps.stateDir);
    await clearJoinedSetup(deps.stateDir);
    // The next join reopens this store at the same path (Lane D watcher, 1 Dec 12:16).
    await rm(join(deps.stateDir, PAIR_STORE_DIR), { recursive: true, force: true });
    await rm(join(deps.stateDir, TRADING_ENV_FILE), { force: true });
    await reachDisk(deps.venueDir);
    await reachDisk(deps.stateDir);
    await rm(marker, { force: true });
    await reachDisk(deps.stateDir);
    deps.log("info", "setup.reset_done", {});
    return true;
  } finally {
    hold.release();
  }
}

function parseResetMarker(
  raw: string | null,
): { version?: unknown; operationId?: unknown; removedSpareId?: unknown; phase?: unknown } | null {
  try {
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

async function readResetMarker(stateDir: string): Promise<string | null> {
  try {
    return await readFile(join(stateDir, MARKER), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function stagedOperationId(raw: string): string | null {
  const marker = parseResetMarker(raw);
  return marker?.version === 1 && typeof marker.operationId === "string"
    ? marker.operationId
    : null;
}

async function recordMatches(stateDir: string, operationId: string): Promise<boolean> {
  const record = await createSetupOperationStore(stateDir)
    .read()
    .catch(() => null);
  return isUnfinishedAdopt(record) && record.id === operationId;
}

async function holdsVenue(venueDir: string): Promise<boolean> {
  // Opening would create an empty file whose unmigrated tables fail the read, and a reset re-run
  // after its wipe meets exactly that.
  if (hasOrphanedVenuePages(join(venueDir, VENUE_FILE))) return true;
  if (!existsSync(join(venueDir, VENUE_FILE))) return false;
  let store: Awaited<ReturnType<typeof openVenueDatabase>> | undefined;
  try {
    store = await openVenueDatabase(venueDir);
    const taxpayer = await readTaxpayerIdentities(store.venue);
    const venues = await hasOperationalVenue(store.venue);
    return taxpayer.length > 0 || venues;
  } catch {
    return true;
  } finally {
    await store?.close();
  }
}

async function refusal(deps: StagedResetDeps, raw: string): Promise<string | null> {
  const operationId = stagedOperationId(raw);
  if (operationId === null) return "marker_invalid";
  if (existsSync(join(deps.stateDir, TRADING_ENV_FILE))) return "trading_configured";
  if (!(await recordMatches(deps.stateDir, operationId))) return "operation_mismatch";
  if (await holdsVenue(deps.venueDir)) return "venue_present";
  return null;
}

/** Whether `path` is a real folder, not a link, holding nothing; one it cannot read is not. */
async function emptyRealFolder(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isDirectory() && (await readdir(path)).length === 0;
  } catch {
    return false;
  }
}

/**
 * On a box that joined another, removes `tls/`'s contents and then `tls/joined.json`, so a re-run
 * cut short still finds the box joined; then `tls/` itself when it is an empty real folder, which a
 * start would take for a lost certificate. A linked `tls/` is only emptied.
 */
export async function removeJoinedTls(stateDir: string): Promise<void> {
  const tlsDir = join(stateDir, TLS_DIR);
  if (await joinedAnotherBox(stateDir)) {
    for (const name of await readdir(tlsDir)) {
      if (join(TLS_DIR, name) !== TLS_JOINED_FILE) {
        await rm(join(tlsDir, name), { recursive: true, force: true });
      }
    }
    await rm(join(stateDir, TLS_JOINED_FILE), { force: true });
  }
  if (await emptyRealFolder(tlsDir)) await rmdir(tlsDir);
}

async function clearJoinedSetup(stateDir: string): Promise<void> {
  await rm(join(stateDir, DISK_ROOT_DIR), { recursive: true, force: true });
  await rm(join(stateDir, RESTORE_DISK_ROOT_FILE), { force: true });
  // The joined authority, vault key and backup settings can belong to the main box.
  if (await joinedAnotherBox(stateDir)) {
    await rm(join(stateDir, TLS_REPAIR_FLOW_DIR), { recursive: true, force: true });
    await rm(join(stateDir, SECRETS_ENV_FILE), { force: true });
    await rm(join(stateDir, BACKUP_ENV_FILE), { force: true });
  }
  await removeJoinedTls(stateDir);
  for (const file of [PENDING_ADOPTION_FILE, SETUP_OPERATION_FILE]) {
    await rm(join(stateDir, file), { force: true });
  }
}

/**
 * Whether a staged reset passes `refusal`'s marker, `trading.env` and operation-record checks and
 * will empty `tls/` because this box joined another, or will remove the empty real `tls/` that
 * reset leaves when cut short after its joined record and `secrets.env` went; `runStagedReset`
 * repeats those checks, and the rest, under the venue lock.
 */
export async function stagedResetEmptiesTls(stateDir: string): Promise<boolean> {
  const raw = await readFile(join(stateDir, MARKER), "utf8").catch(() => null);
  const operationId = raw === null ? null : stagedOperationId(raw);
  return (
    operationId !== null &&
    !existsSync(join(stateDir, TRADING_ENV_FILE)) &&
    (await recordMatches(stateDir, operationId)) &&
    ((await joinedAnotherBox(stateDir)) ||
      (!existsSync(join(stateDir, SECRETS_ENV_FILE)) &&
        (await emptyRealFolder(join(stateDir, TLS_DIR)))))
  );
}

/**
 * Carry out a staged reset of an adopt that stopped partway; the caller runs it before anything in
 * this process opens the venue database. Every check runs under the venue lock, and any that fails
 * discards the request having deleted nothing. Returns true only when the reset ran.
 */
export async function runStagedReset(
  deps: StagedResetDeps,
  lock: (venueDir: string) => Promise<VenueLock> = lockVenueDatabase,
): Promise<boolean> {
  const markerPath = join(deps.stateDir, MARKER);
  const raw = await readResetMarker(deps.stateDir);
  if (raw === null) return false;
  const hold = await lock(deps.venueDir);
  try {
    await assertVenueFirstSetupAllowed(deps.venueDir, deps.stateDir);
    const reason = await refusal(deps, raw);
    if (reason !== null) {
      await rm(markerPath, { force: true });
      deps.log("warn", "setup.reset_discarded", { reason });
      return false;
    }
    await wipeVenueDatabases(deps.venueDir, deps.stateDir);
    await clearJoinedSetup(deps.stateDir);
    // Last, so a start cut short re-runs the reset; once the record is gone a re-run discards.
    await rm(markerPath, { force: true });
    deps.log("info", "setup.reset_done", {});
    return true;
  } finally {
    hold.release();
  }
}

export { RESET_REQUEST_FILE } from "@waitron/store";
