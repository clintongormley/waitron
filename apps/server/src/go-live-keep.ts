import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { lockVenueDatabase } from "@waitron/db";
import { incomingPieces, readGoLiveSwap, writeGoLiveSwap } from "@waitron/provisioning";
import { codeOf } from "@waitron/server-kit";
import {
  GO_LIVE_DIR,
  GO_LIVE_NEW_DIR,
  GO_LIVE_PRACTICE_DIR,
  GO_LIVE_SWAP_FILE,
  VENUE_DIR_NAME,
} from "@waitron/store";
import { errnoOf } from "./errno.js";
import { failedAtFolderSync, removeFileDurable } from "./fs-atomic.js";
import type { GoLiveKeep } from "./go-live.js";
import { refuseGoLive } from "./go-live-refused.js";
import type { Logger } from "./logger.js";
import { clearRestartMark, writeRestartMark } from "./stop-mark.js";
import { reachDisk } from "./sync-path.js";

export interface KeepIo {
  reachDisk: (path: string) => Promise<void>;
  rename: (from: string, to: string) => Promise<void>;
}

/** Each file and folder in `folder`, before the folder itself. */
async function flushTree(folder: string, io: KeepIo): Promise<void> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    await (entry.isDirectory() ? flushTree(path, io) : io.reachDisk(path));
  }
  await io.reachDisk(folder);
}

/** Makes the box live at its next start, whose `resumeGoLiveSwap` moves the files. */
export function createGoLiveKeep(
  { stateDir, venueDir }: { stateDir: string; venueDir: string },
  log: Logger,
  io: KeepIo = { reachDisk, rename },
): GoLiveKeep {
  const at = (path: string) => join(stateDir, path);
  const live = at(GO_LIVE_NEW_DIR);
  let begun = false;
  return {
    async save({ folder, practiceNodeId, nodeId: liveNodeId }) {
      // A start run beside this server deletes a build that no swap file names, under this lock.
      const hold = await lockVenueDatabase(venueDir);
      try {
        if ((await readGoLiveSwap(stateDir)) !== null) refuseGoLive("change_unfinished");
        begun = true;
        await mkdir(at(`${GO_LIVE_PRACTICE_DIR}/${VENUE_DIR_NAME}`), {
          recursive: true,
          mode: 0o700,
        });
        // An earlier try may have made them and not reached the disk.
        for (const made of [at(GO_LIVE_PRACTICE_DIR), at(GO_LIVE_DIR), stateDir])
          await io.reachDisk(made);
        await flushTree(folder, io);
        await io.rename(folder, live);
        for (const parent of [dirname(folder), at(GO_LIVE_DIR)]) await io.reachDisk(parent);
        await writeRestartMark(stateDir);
        const incoming = await incomingPieces(stateDir, "live");
        // Once this file is there the box is live, so nothing after it may fail the save.
        await writeGoLiveSwap(stateDir, {
          ...{ version: 1, to: "live", practiceNodeId, liveNodeId, incoming },
        }).catch((error: unknown) => {
          if (!failedAtFolderSync(error)) throw error;
          log("warn", "go_live.swap_not_flushed", { errorCode: errnoOf(error) ?? codeOf(error) });
        });
      } finally {
        hold.release();
      }
    },
    async clear() {
      if (!begun) return;
      await removeFileDurable(at(GO_LIVE_SWAP_FILE));
      await clearRestartMark(stateDir);
      await rm(live, { recursive: true, force: true });
      begun = false;
    },
  };
}
