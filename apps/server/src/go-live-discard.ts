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
export type DiskSlotDeps = Pick<PracticeSlotDeps, "turns" | "writeDiskMasterSlot" | "log">;

export const slotLeft = (log: Logger, errorCode: string) =>
  log("warn", "go_live.disk_slot_retire_failed", { errorCode });

/** Has the disk host remove every master-key slot but the one of box `boxId` for its database's
 * current key, unless `leave` says to touch nothing; `also` runs in the same turn. False when that
 * database holds no key. */
export async function keepOnlySlot(
  database: Database,
  boxId: string,
  { turns, writeDiskMasterSlot, log }: DiskSlotDeps,
  also?: (keyId: string) => Promise<void>,
  leave?: () => Promise<boolean>,
): Promise<boolean> {
  if (writeDiskMasterSlot === undefined) return true;
  // A new master key's slot is added before the key is saved: outside a turn this would remove it.
  return turns(async () => {
    if (await leave?.()) return true;
    const masterKeyId = await currentDiskKeyId(database);
    if (masterKeyId === undefined) {
      slotLeft(log, "no_key");
      return false;
    }
    const keep = { retire: true, diskKey: null, currentMasterKeyId: null };
    await writeDiskMasterSlot({ boxId, masterKeyId, ...keep });
    await also?.(masterKeyId);
    return true;
  });
}

/** Throws away what a run made, finished or not. A slot left behind goes at the next try. */
export async function discardLive(deps: PracticeSlotDeps & { stateDir: string }): Promise<void> {
  const { stateDir, practice, practiceNodeId, log } = deps;
  await keepOnlySlot(practice, practiceNodeId, deps).catch((error: unknown) =>
    slotLeft(log, codeOf(error)),
  );
  // Answers nothing for a `scratch` that is a link.
  const found = (await listScratch(stateDir, log)) ?? [];
  if (found.includes(WORK_FOLDER)) await deleteScratchEntries(stateDir, [WORK_FOLDER], log);
}
