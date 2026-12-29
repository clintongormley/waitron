import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { readSettings, RECOVERY_PACK_SETTINGS, type Database } from "@waitron/db";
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
    // While nobody has saved live's recovery pack, practice's still has to open the disk.
    const leave = async () =>
      (await readSettings(live, RECOVERY_PACK_SETTINGS)).doc.pending === true;
    const tidied = await keepOnlySlot(live, nodeId, deps, prune, leave).catch((error: unknown) => {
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
