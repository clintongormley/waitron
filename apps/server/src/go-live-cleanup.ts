import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  readCurrentMasterKey,
  readSettings,
  RECOVERY_PACK_SETTINGS,
  type Database,
} from "@waitron/db";
import { codeOf } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { GO_LIVE_NEW_DIR, GO_LIVE_PRACTICE_DIR, GO_LIVE_SWAP_FILE } from "@waitron/store";
import { currentDiskKeyId, oldDiskRoots, pruneDiskRoots } from "./disk-root.js";
import { errnoOf } from "./errno.js";
import { removeFileDurable, syncFolderHolding } from "./fs-atomic.js";
import { keepOnlySlot, slotLeft, type DiskSlotDeps } from "./go-live-discard.js";
import type { JobDefinition } from "./job-runner.js";
import "./errors.js";

const CONFIRMED_MS = 120_000;
const LOOK_MS = 15_000;
const RETRY_MS = 600_000;

export interface GoLiveCleanupDeps extends DiskSlotDeps {
  stateDir: string;
  live: Database;
  nodeId: string;
  clockUnconfirmed: () => boolean;
  /** Goes up with each hold: one can begin and end between two looks. */
  clockHoldsBegun: () => number;
  steadyMs?: () => number;
}

const unfinished = (reason: string) => new AppError("go_live.swap_unfinished", {}, { reason });
const errorCode = (error: unknown) => errnoOf(error) ?? codeOf(error);

/** Whether live runs under a key whose pack nobody is known to have saved, so that an older pack may
 * be the only one that opens the disk. A key's maker proves nothing: the box takes the key before
 * the page shows it. The key that came from practice does not count: practice's pack has it.
 * `pending` stands only until live's first new pack is used, so a later one's key is not covered. */
async function keyNotSaved(live: Database): Promise<boolean> {
  const { pending, carriedKey } = (await readSettings(live, RECOVERY_PACK_SETTINGS)).doc;
  const key = await readCurrentMasterKey(live);
  return pending === true && key !== null && key.number !== carriedKey;
}

/** False when the old slots or key files are still there. */
function keepCurrentKey(deps: GoLiveCleanupDeps, noneLeft = async () => false): Promise<boolean> {
  const { stateDir, live, nodeId, log } = deps;
  const prune = (keyId: string) => pruneDiskRoots(stateDir, keyId);
  const leave = async () => (await keyNotSaved(live)) || (await noneLeft());
  return keepOnlySlot(live, nodeId, deps, prune, leave).catch((error: unknown) => {
    slotLeft(log, errorCode(error));
    return false;
  });
}

/** One more try, at a start, to remove what an earlier removal left. It asks nothing of the disk
 * host, which removes nothing when the current key has no slot, while no other key's file is left. */
export function leftDiskKeyJob(deps: GoLiveCleanupDeps): JobDefinition {
  const noneLeft = async () => {
    const current = await currentDiskKeyId(deps.live);
    return (await oldDiskRoots(deps.stateDir, current)).length === 0;
  };
  const pass = async () => {
    await keepCurrentKey(deps, noneLeft);
    return { nextDueAt: null, finished: true } as const;
  };
  return { ...goLiveCleanupJob(deps), pass };
}

/** Deletes the practice restaurant of a box whose live one has opened, and then the swap file. */
export function goLiveCleanupJob(deps: GoLiveCleanupDeps): JobDefinition {
  const { stateDir, log, steadyMs = () => performance.now() } = deps;
  const at = (path: string) => join(stateDir, path);
  let confirmedSince: number | undefined;
  let holdsSeen: number | undefined;
  /** An earlier start deleted practice, so a disk that refuses again no longer holds up a restore. */
  let lastTry: boolean | undefined;

  async function cleanUp(): Promise<void> {
    lastTry ??= !existsSync(at(GO_LIVE_PRACTICE_DIR));
    for (const folder of [GO_LIVE_PRACTICE_DIR, GO_LIVE_NEW_DIR])
      await rm(at(folder), { recursive: true, force: true });
    // Were practice to come back after a power cut with no swap file, every start would refuse.
    await syncFolderHolding(at(GO_LIVE_PRACTICE_DIR));
    if (!(await keepCurrentKey(deps)) && !lastTry) throw unfinished("disk_slot_left");
    await removeFileDurable(at(GO_LIVE_SWAP_FILE));
  }

  return {
    name: "go_live.cleanup",
    applies: () => true,
    minSleepMs: 0,
    maxSleepMs: RETRY_MS,
    backoff: { firstMs: RETRY_MS, maxMs: RETRY_MS },
    async pass() {
      const holds = deps.clockHoldsBegun();
      if (deps.clockUnconfirmed()) confirmedSince = undefined;
      else if (confirmedSince === undefined || holds !== holdsSeen) confirmedSince = steadyMs();
      holdsSeen = holds;
      if (confirmedSince === undefined || steadyMs() - confirmedSince < CONFIRMED_MS)
        return { nextDueAt: null, waitMs: LOOK_MS };
      await cleanUp().catch((error: unknown) => {
        log("warn", "go_live.cleanup_not_finished", { errorCode: errorCode(error) });
        throw error;
      });
      return { nextDueAt: null, finished: true };
    },
  };
}
