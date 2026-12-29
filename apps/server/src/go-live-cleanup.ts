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
import { pruneDiskRoots } from "./disk-root.js";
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

/** Whether live runs under a key that Go live made: it was shown to nobody, so only practice's own
 * can open the disk. A key that came from practice, or that a person took from live, has a slot of
 * live's own. The pack's number does not tell them apart: Go live draws a pack for its key too. */
async function keyShownToNobody(live: Database): Promise<boolean> {
  const { pending, carriedKey } = (await readSettings(live, RECOVERY_PACK_SETTINGS)).doc;
  const key = await readCurrentMasterKey(live);
  return pending === true && key !== null && key.madeBy === null && key.number !== carriedKey;
}

/** Deletes the practice restaurant of a box whose live one has opened, and then the swap file. */
export function goLiveCleanupJob(deps: GoLiveCleanupDeps): JobDefinition {
  const { stateDir, live, nodeId, log, steadyMs = () => performance.now() } = deps;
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
    const prune = (keyId: string) => pruneDiskRoots(stateDir, keyId);
    const tidied = await keepOnlySlot(live, nodeId, deps, prune, () =>
      keyShownToNobody(live),
    ).catch((error: unknown) => {
      slotLeft(log, errorCode(error));
      return false;
    });
    if (!tidied && !lastTry) throw unfinished("disk_slot_left");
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
