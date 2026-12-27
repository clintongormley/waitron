import { lstat, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { lockVenueDatabase } from "@waitron/db";
import { moveGoLivePieces, readGoLiveSwap, type GoLiveSwap } from "@waitron/provisioning";
import { codeOf } from "@waitron/server-kit";
import { AppError, isAppError } from "@waitron/shared";
import {
  GO_LIVE_DIR,
  GO_LIVE_NEW_DIR,
  GO_LIVE_PRACTICE_DIR,
  GO_LIVE_SWAP_FILE,
  VENUE_DIR_NAME,
  VENUE_FILE,
} from "@waitron/store";
import { diskKeyIdInCopy, pruneDiskRoots } from "./disk-root.js";
import { errnoOf } from "./errno.js";
import { removeFileDurable } from "./fs-atomic.js";
import type { EntryDeps } from "./node-entry-deps.js";
import { changeState } from "./node-entry-recovery-state.js";
import { cleared } from "./recovery-state.js";
import "./errors.js";

const missing = (error: unknown) => errnoOf(error) === "ENOENT";
function ignoreMissing(error: unknown): void {
  if (!missing(error)) throw error;
}
const warned = (deps: EntryDeps, event: string) => (error: unknown) => {
  if (!missing(error)) deps.log("warn", event, { errorCode: errnoOf(error) ?? codeOf(error) });
};

/** The swap file, or null once a build that none names is deleted. */
async function readSwap(deps: EntryDeps): Promise<GoLiveSwap | null> {
  const build = join(deps.stateDir, GO_LIVE_NEW_DIR);
  const swap = await readGoLiveSwap(deps.stateDir);
  if (swap !== null || (await lstat(build).catch(ignoreMissing)) === undefined) return swap;
  const kept = warned(deps, "go_live.build_not_deleted");
  const hold = await (deps.lockVenue ?? lockVenueDatabase)(deps.venueDir).catch(kept);
  if (hold === undefined) return null;
  try {
    // A server this start was run beside may have written the file before it let the folder go.
    const written = await readGoLiveSwap(deps.stateDir);
    if (written === null) await rm(build, { recursive: true }).catch(kept);
    return written;
  } finally {
    hold.release();
  }
}

/** Any stop in here is finished by the next start, for as long as the swap file is there. */
async function endWayBack(deps: EntryDeps): Promise<void> {
  const { stateDir, venueDir } = deps;
  await diskKeyIdInCopy(join(venueDir, VENUE_FILE))
    .then((keyId) => (keyId === undefined ? undefined : pruneDiskRoots(stateDir, keyId)))
    .catch(warned(deps, "go_live.disk_slots_not_deleted"));
  await changeState(deps, cleared);
  // Refused while a file is in them: it is practice's, and without the swap file nothing says so.
  const aside = join(stateDir, GO_LIVE_PRACTICE_DIR);
  for (const folder of [join(aside, VENUE_DIR_NAME), aside])
    await rmdir(folder).catch(ignoreMissing);
  await removeFileDurable(join(stateDir, GO_LIVE_SWAP_FILE));
  const rest = rm(join(stateDir, GO_LIVE_DIR), { recursive: true });
  await rest.catch(warned(deps, "go_live.build_not_deleted"));
}

/** Finishes a swap between practice and live; null when the box is in none. */
export async function resumeGoLiveSwap(deps: EntryDeps): Promise<GoLiveSwap | null> {
  try {
    const swap = await readSwap(deps);
    if (swap === null) return null;
    await moveGoLivePieces(deps, swap);
    if (swap.to === "practice") await endWayBack(deps);
    return swap;
  } catch (error) {
    if (isAppError(error) && error.code === "go_live.swap_unfinished") throw error;
    const reason = errnoOf(error) ?? codeOf(error);
    throw new AppError("go_live.swap_unfinished", {}, { reason });
  }
}
