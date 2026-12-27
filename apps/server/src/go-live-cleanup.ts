import { existsSync } from "node:fs";
import { lstat, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Database } from "@waitron/db";
import { codeOf } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import {
  GO_LIVE_DIR,
  GO_LIVE_NEW_DIR,
  GO_LIVE_PRACTICE_DIR,
  GO_LIVE_SWAP_FILE,
} from "@waitron/store";
import { pruneDiskRoots } from "./disk-root.js";
import { errnoOf } from "./errno.js";
import { removeFileDurable, syncFolderHolding } from "./fs-atomic.js";
import { keepOnlySlot, slotLeft, type DiskSlotDeps } from "./go-live-discard.js";
import { packNotReceived } from "./go-live-pack-note.js";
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
  steadyMs?: () => number;
}

const unfinished = (reason: string) => new AppError("go_live.swap_unfinished", {}, { reason });
const errorCode = (error: unknown) => errnoOf(error) ?? codeOf(error);

/** Deletes the practice restaurant of a box whose live one has opened, and then the swap file. */
export function goLiveCleanupJob(deps: GoLiveCleanupDeps): JobDefinition {
  const { stateDir, live, nodeId, log, steadyMs = () => performance.now() } = deps;
  const at = (path: string) => join(stateDir, path);
  let confirmedSince: number | undefined;
  /** An earlier start deleted practice, so a disk that refuses again no longer holds up upgrades. */
  let lastTry: boolean | undefined;

  async function cleanUp(): Promise<void> {
    // A link would lead the deletion out of the state folder.
    if (!(await lstat(at(GO_LIVE_DIR))).isDirectory()) throw unfinished("not_a_folder");
    lastTry ??= !existsSync(at(GO_LIVE_PRACTICE_DIR));
    for (const folder of [GO_LIVE_PRACTICE_DIR, GO_LIVE_NEW_DIR])
      await rm(at(folder), { recursive: true, force: true });
    // Were practice to come back after a power cut with no swap file, every start would refuse.
    await syncFolderHolding(at(GO_LIVE_PRACTICE_DIR));
    const prune = (keyId: string) => pruneDiskRoots(stateDir, keyId);
    // While nobody has live's recovery pack, practice's is the only one that opens the disk.
    const leave = () => packNotReceived(stateDir, live);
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
      if (deps.clockUnconfirmed()) confirmedSince = undefined;
      else confirmedSince ??= steadyMs();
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
