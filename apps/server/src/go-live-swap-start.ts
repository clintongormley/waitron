import { lstat, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import {
  deploymentEnvironmentFor,
  lockVenueDatabase,
  nodes,
  readDeploymentEnvironment,
  type Database,
} from "@waitron/db";
import { box } from "@waitron/node-db";
import { moveGoLivePieces, readGoLiveSwap, type GoLiveSwap } from "@waitron/provisioning";
import { codeOf } from "@waitron/server-kit";
import { AppError, isAppError, readVariable } from "@waitron/shared";
import {
  GO_LIVE_DIR,
  GO_LIVE_NEW_DIR,
  GO_LIVE_PRACTICE_DIR,
  GO_LIVE_SWAP_FILE,
  SETUP_CLOCK_STEP_FILE,
  NODE_FILE,
  TRADING_ENV_FILE,
  VENUE_DIR_NAME,
  VENUE_FILE,
} from "@waitron/store";
import { diskKeyIdInCopy, pruneDiskRoots } from "./disk-root.js";
import { keptTradingEnv } from "./emergency-copy-placement.js";
import { errnoOf } from "./errno.js";
import { removeFileDurable } from "./fs-atomic.js";
import type { EntryDeps } from "./node-entry-deps.js";
import { changeState } from "./node-entry-recovery-state.js";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { cleared } from "./recovery-state.js";
import { readOnCopy } from "./restore-handover.js";
import "./errors.js";

const unfinished = (reason: string) => new AppError("go_live.swap_unfinished", {}, { reason });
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
  // `runEntry` looks again under its own lock.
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

/** Reads a database of a box that is not running. */
export function readStopped<T>(
  roots: Pick<EntryDeps, "stateDir" | "venueDir">,
  read: (db: Database) => Promise<T>,
  file: typeof VENUE_FILE | typeof NODE_FILE = VENUE_FILE,
): Promise<T | null> {
  return readRecoveryDatabase(roots, read, file).catch((error: unknown) => {
    // A power cut can leave side files that SQLite repairs, which only a copy may be.
    if (codeOf(error) !== "setup.not_ready") throw error;
    return readOnCopy(roots, read, file);
  });
}

/**
 * Refuses the other restaurant's `trading.env`, `venue.db` or `node.db`, and changes none.
 * Nothing else catches the other's `node.db`, which holds that box's signing key. `venue.db` may
 * name more boxes: a spare is one.
 */
async function checkSwapped(roots: EntryDeps, swap: GoLiveSwap): Promise<void> {
  if (swap.opened) return;
  const live = swap.to === "live";
  const nodeId = live ? swap.liveNodeId : swap.practiceNodeId;
  const environment = live ? "production" : "preproduction";
  const check = async (piece: string, holds: () => Promise<boolean>) => {
    const right = await holds().catch((error: unknown) => {
      throw unfinished(`${errnoOf(error) ?? codeOf(error)} ${piece}`);
    });
    if (!right) throw unfinished(`wrong ${piece}`);
  };
  await check(TRADING_ENV_FILE, async () => {
    const trading = (await keptTradingEnv(roots.stateDir)) ?? {};
    const named = deploymentEnvironmentFor(readVariable(trading, "WAITRON_ENV"));
    return named === environment && readVariable(trading, "WAITRON_NODE_ID") === nodeId;
  });
  const checkFile = (
    file: typeof VENUE_FILE | typeof NODE_FILE,
    holds: (db: Database) => Promise<boolean>,
  ) => check(`venue/${file}`, async () => (await readStopped(roots, holds, file)) ?? false);
  const inVenue = async (db: Database) => {
    const boxes = await db.select({ id: nodes.id }).from(nodes).where(eq(nodes.id, nodeId));
    return boxes.length > 0 && (await readDeploymentEnvironment(db)) === environment;
  };
  await checkFile(VENUE_FILE, inVenue);
  const inNode = async (db: Database) =>
    (await db.select({ id: box.nodeId }).from(box).where(eq(box.nodeId, nodeId))).length > 0;
  await checkFile(NODE_FILE, inNode);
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
    await checkSwapped(deps, swap);
    if (swap.to === "practice") await endWayBack(deps);
    else if (
      swap.incoming.some((piece) => piece.root === "state" && piece.path === SETUP_CLOCK_STEP_FILE)
    )
      await removeFileDurable(join(deps.stateDir, GO_LIVE_DIR, SETUP_CLOCK_STEP_FILE)).catch(
        warned(deps, "go_live.clock_note_not_deleted"),
      );
    return swap;
  } catch (error) {
    if (isAppError(error) && error.code === "go_live.swap_unfinished") throw error;
    throw unfinished(errnoOf(error) ?? codeOf(error));
  }
}
