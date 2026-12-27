import { basename } from "node:path";
import type { Database } from "@waitron/db";
import { codeOf } from "@waitron/server-kit";
import { GO_LIVE_BUILD_DIR } from "@waitron/store";
import type { Turns } from "./backup-turns.js";
import type { DiskMasterSlot } from "./box-host-client.js";
import { currentDiskKeyId } from "./disk-root.js";
import type { Logger } from "./logger.js";
import { deleteScratchEntries, listScratch } from "./scratch.js";

export const WORK_FOLDER = basename(GO_LIVE_BUILD_DIR);

export interface PracticeSlotDeps {
  practice: Database;
  practiceNodeId: string;
  /** The server's own backup turns, which a new master key is confirmed in. */
  turns: Turns;
  /** Absent where the disk is not encrypted. */
  writeDiskMasterSlot?: ((slot: DiskMasterSlot) => Promise<unknown>) | undefined;
  log: Logger;
}

const slotLeft = (log: Logger, errorCode: string) =>
  log("warn", "go_live.disk_slot_retire_failed", { errorCode });

/** Has the disk host remove every master-key slot but practice's own. */
export async function keepPracticeSlot(deps: PracticeSlotDeps): Promise<void> {
  const { practice, practiceNodeId: boxId, turns, writeDiskMasterSlot, log } = deps;
  if (writeDiskMasterSlot === undefined) return;
  // A new master key's slot is added before the key is saved: outside a turn this would remove it.
  await turns(async () => {
    const masterKeyId = await currentDiskKeyId(practice);
    if (masterKeyId === undefined) return slotLeft(log, "no_key");
    const keep = { retire: true, diskKey: null, currentMasterKeyId: null };
    await writeDiskMasterSlot({ boxId, masterKeyId, ...keep });
  });
}

/** Throws away what a run made, finished or not. A slot left behind goes at the next try. */
export async function discardLive(deps: PracticeSlotDeps & { stateDir: string }): Promise<void> {
  const { stateDir, log } = deps;
  await keepPracticeSlot(deps).catch((error: unknown) => slotLeft(log, codeOf(error)));
  // Answers nothing for a `scratch` that is a link.
  const found = (await listScratch(stateDir, log)) ?? [];
  if (found.includes(WORK_FOLDER)) await deleteScratchEntries(stateDir, [WORK_FOLDER], log);
}
