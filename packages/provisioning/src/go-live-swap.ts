import * as fs from "node:fs/promises";
import { join } from "node:path";
import { lockVenueDatabase } from "@waitron/db";
import { AppError } from "@waitron/shared";
import {
  BACKUP_ENV_FILE,
  CLOUD_DIR,
  DATABASE_FILES,
  DISK_ROOT_DIR,
  GO_LIVE_DIR,
  GO_LIVE_GONE_DIR,
  GO_LIVE_NEW_DIR,
  GO_LIVE_PRACTICE_DIR,
  GO_LIVE_SWAP_FILE,
  JOURNAL_SUFFIX,
  MODULE_RECORDS_DIR,
  NODE_FILE,
  SCRATCH_DIR,
  SECRETS_ENV_FILE,
  SETUP_CLOCK_STEP_FILE,
  SHM_SUFFIX,
  STOP_MARK_FILE,
  TLS_DIR,
  TRADING_ENV_FILE,
  VENUE_DIR_NAME,
  VENUE_FILE,
  VENUE_LITESTREAM_DIR,
  WAL_SUFFIX,
} from "@waitron/store";
import { readDurableHostJson } from "./durable-host-json.js";
import { deleteBackupRoomNote } from "./backup-room-note-file.js";
import {
  KEEP,
  environmentMoveInventory,
  environmentMovePiecePath,
  present,
  unit,
  type EnvironmentMovePiece,
} from "./environment-recovery-move.js";
import { canonicalFirstSetupRoots } from "./first-setup-directories.js";
import {
  makeDestinationFolders,
  movePiece,
  type SetAsideIo,
} from "./first-setup-start-again-set-aside.js";
import { failedAtFolderSync, syncFolderHolding, writeFileDurable } from "./fs-atomic.js";
import "./errors.js";

type Roots = { stateDir: string; venueDir: string };

/** Says which of its two restaurants a box is, from the write of its file until that is removed. */
export interface GoLiveSwap {
  version: 1;
  to: "live" | "practice";
  practiceNodeId: string;
  liveNodeId: string;
  /** What comes in: root and path say where each piece ends up. */
  incoming: EnvironmentMovePiece[];
  /** Live may have sold: from here on no start moves or checks anything, and there is no way back. */
  opened?: true;
}

/** The entries of the state folder that no swap moves, in either direction. */
const STAYS: ReadonlySet<string> = new Set([
  ...KEEP,
  ...[SECRETS_ENV_FILE, TLS_DIR, DISK_ROOT_DIR, STOP_MARK_FILE, SCRATCH_DIR, GO_LIVE_DIR],
]);
const NEEDED = [`venue/${VENUE_FILE}`, `venue/${NODE_FILE}`, `state/${TRADING_ENV_FILE}`];
const FROM_LIVE = new Set([
  ...DATABASE_FILES.flatMap((file) =>
    [WAL_SUFFIX, SHM_SUFFIX, JOURNAL_SUFFIX, ""].map((suffix) => `venue/${file}${suffix}`),
  ),
  `venue/${VENUE_LITESTREAM_DIR}`,
  ...[TRADING_ENV_FILE, BACKUP_ENV_FILE, CLOUD_DIR, MODULE_RECORDS_DIR, SETUP_CLOCK_STEP_FILE].map(
    (name) => `state/${name}`,
  ),
]);
const DISK_KEY = /^disk-root\/[0-9a-f]{16}$/;

const nameOf = ({ root, path }: EnvironmentMovePiece) => `${root}/${path}`;
const unfinished = (reason: string) => new AppError("go_live.swap_unfinished", {}, { reason });

function sourceOf(stateDir: string, to: GoLiveSwap["to"]): Roots {
  const from = join(stateDir, to === "live" ? GO_LIVE_NEW_DIR : GO_LIVE_PRACTICE_DIR);
  return { stateDir: from, venueDir: join(from, VENUE_DIR_NAME) };
}

export async function incomingPieces(
  stateDir: string,
  to: GoLiveSwap["to"],
): Promise<EnvironmentMovePiece[]> {
  const { stateDir: from } = sourceOf(stateDir, to);
  const list = async (root: EnvironmentMovePiece["root"], folder: string, prefix = "") => {
    const names = await fs.readdir(join(from, folder)).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw unfinished(error.code ?? "unreadable");
    });
    return names.map((name) => ({ root, path: prefix + name }));
  };
  const venue = await list("venue", VENUE_DIR_NAME);
  const state = (await list("state", "")).filter(({ path }) => path !== VENUE_DIR_NAME);
  if (to === "practice") return [...venue, ...state];
  const keys = await list("state", DISK_ROOT_DIR, `${DISK_ROOT_DIR}/`);
  return [
    ...[...venue, ...state].filter(({ root, path }) => FROM_LIVE.has(`${root}/${path}`)),
    ...keys.filter(({ path }) => DISK_KEY.test(path)),
  ];
}

function mayComeIn(piece: Partial<EnvironmentMovePiece> | null): boolean {
  if ((piece?.root !== "state" && piece?.root !== "venue") || typeof piece.path !== "string")
    return false;
  const parts = piece.path.split("/");
  if (parts.some((part) => ["", ".", ".."].includes(part))) return false;
  return DISK_KEY.test(piece.path) || !STAYS.has(parts[0]!);
}

function isSwap(value: unknown): value is GoLiveSwap {
  const swap = value as Partial<GoLiveSwap>;
  return (
    swap.version === 1 &&
    (swap.to === "live" || swap.to === "practice") &&
    (swap.opened === undefined || (swap.opened === true && swap.to === "live")) &&
    [swap.practiceNodeId, swap.liveNodeId].every((id) => typeof id === "string" && id !== "") &&
    Array.isArray(swap.incoming) &&
    swap.incoming.every(mayComeIn) &&
    NEEDED.every((name) => swap.incoming!.some(({ root, path }) => `${root}/${path}` === name))
  );
}

/** Null only when the file does not exist and nothing of practice's is set aside. */
export async function readGoLiveSwap(stateDir: string): Promise<GoLiveSwap | null> {
  let value: unknown;
  try {
    value = await readDurableHostJson(join(stateDir, GO_LIVE_SWAP_FILE), 64 * 1024);
  } catch {
    throw unfinished("swap_file_unreadable");
  }
  if (value === null) {
    if ((await incomingPieces(stateDir, "practice")).length > 0) throw unfinished("swap_file_lost");
    return null;
  }
  if (!isSwap(value)) throw unfinished("swap_file_invalid");
  return value;
}

/** For the way to live: only `goBackToPractice` turns a box back. */
export async function writeGoLiveSwap(stateDir: string, swap: GoLiveSwap): Promise<void> {
  if (swap.to !== "live") throw unfinished("not_live");
  await writeSwapFile(stateDir, swap);
}

/** Checks no direction, so it stays inside this package. */
export async function writeSwapFile(stateDir: string, swap: GoLiveSwap): Promise<void> {
  if (!isSwap(swap)) throw unfinished("swap_file_invalid");
  await writeFileDurable(join(stateDir, GO_LIVE_SWAP_FILE), JSON.stringify(swap), 0o600);
}

/** Writes down, before the first till can connect, that the live restaurant `nodeId` opens. False
 * on a box that is in no swap. */
export async function openGoLiveSwap(stateDir: string, nodeId: string): Promise<boolean> {
  const swap = await readGoLiveSwap(stateDir);
  if (swap === null) return false;
  if (swap.opened) {
    // The write of an earlier start may have ended before its folder reached the disk.
    await syncFolderHolding(join(stateDir, GO_LIVE_SWAP_FILE));
    return true;
  }
  if (swap.to !== "live" || swap.liveNodeId !== nodeId) throw unfinished("not_live");
  await writeGoLiveSwap(stateDir, { ...swap, opened: true });
  return true;
}

async function outgoingPieces(roots: Roots): Promise<EnvironmentMovePiece[]> {
  const readiness = (await fs.readdir(roots.stateDir)).filter((name) =>
    name.startsWith("fiscal-readiness-db-"),
  );
  return [
    ...(await environmentMoveInventory(roots)),
    ...readiness.map((path) => ({ root: "state" as const, path })),
  ].filter(({ root, path }) => root === "venue" || !STAYS.has(path));
}

/** `venue.db` comes in first and `trading.env` last, whatever order the swap file lists. */
function inOrder(incoming: readonly EnvironmentMovePiece[]): EnvironmentMovePiece[] {
  const turn = (piece: EnvironmentMovePiece) => [0, 1, 3][NEEDED.indexOf(nameOf(piece))] ?? 2;
  return [...incoming].sort((a, b) => turn(a) - turn(b));
}

/**
 * Finishes the swap from wherever an earlier start stopped. While `venue.db` waits in its folder
 * the old box's pieces may still have to go out; once it has left, they are all out. A piece that
 * is gone out of turn was lost: what stands in its place could be the old box's. Only a disk key
 * may be gone, because a new master key replaces it; it never says how far the swap got.
 */
export async function moveGoLivePieces(
  given: Roots,
  swap: GoLiveSwap,
  io: SetAsideIo = fs,
): Promise<void> {
  if (swap.opened) return;
  try {
    const roots = await canonicalFirstSetupRoots(given);
    // The lock wipes the heartbeat by which this start sees that the last server crashed.
    if ((await stillWaiting(roots, swap, io)).length === 0) return;
    const hold = await lockVenueDatabase(roots.venueDir);
    try {
      await move(roots, swap, io);
    } finally {
      hold.release();
    }
  } catch (error) {
    const { reason, code } = error as { reason?: string; code?: string };
    throw unfinished(reason ?? code ?? "move_failed");
  }
}

/** The pieces that have not come in yet, in order; refuses when one was lost. */
async function stillWaiting(
  roots: Roots,
  swap: GoLiveSwap,
  io: SetAsideIo,
): Promise<EnvironmentMovePiece[]> {
  const inside = sourceOf(roots.stateDir, swap.to);
  const waiting: EnvironmentMovePiece[] = [];
  const lost: string[] = [];
  for (const piece of inOrder(swap.incoming)) {
    if (await present(environmentMovePiecePath(inside, piece), io)) waiting.push(piece);
    else if (DISK_KEY.test(piece.path)) continue;
    else if (waiting.length > 0 || !(await present(environmentMovePiecePath(roots, piece), io)))
      lost.push(nameOf(piece));
  }
  // Once all are in, the new box may have run and removed files of its own, but never these.
  const missing = lost.find((name) => waiting.length > 0 || NEEDED.includes(name));
  if (missing !== undefined) throw unfinished(`missing ${missing}`);
  return waiting;
}

async function move(roots: Roots, swap: GoLiveSwap, io: SetAsideIo): Promise<void> {
  const waiting = await stillWaiting(roots, swap, io);
  if (waiting.length === 0) return;

  // A first write that never reached the disk must not leave the moves below without a reason.
  await writeSwapFile(roots.stateDir, swap);
  await deleteBackupRoomNote(roots.stateDir);
  if (nameOf(waiting[0]!) === NEEDED[0]) {
    const aside = swap.to === "live" ? GO_LIVE_PRACTICE_DIR : GO_LIVE_GONE_DIR;
    const out = await outgoingPieces(roots);
    const folders = await makeDestinationFolders(
      roots,
      { listed: { units: out }, setAside: { state: aside, venue: `${aside}/${VENUE_DIR_NAME}` } },
      io,
    );
    for (const piece of out) await movePiece(roots, folders, unit(piece), piece.path, io);
  }
  const inside = sourceOf(roots.stateDir, swap.to);
  const box = { state: roots.stateDir, venue: roots.venueDir };
  for (const piece of waiting) await movePiece(inside, box, unit(piece), piece.path, io);
}

type HasSold = () => Promise<boolean>;

/** The swap file of a live restaurant that can still give way to practice; refuses any other, and
 * any doubt. `hasSold` says whether live holds a sale, payment, refund or invoice record. */
export async function checkWayBack(given: Roots, hasSold: HasSold): Promise<GoLiveSwap> {
  const roots = await canonicalFirstSetupRoots(given);
  const swap = await readGoLiveSwap(roots.stateDir);
  if (swap?.to !== "live") throw unfinished("not_live");
  if (swap.opened) throw unfinished("opened");
  // Practice may still be on its way out, and what is missing from its list would be thrown away.
  if ((await stillWaiting(roots, swap, fs)).length > 0) throw unfinished("not_in_place");
  const sold = await hasSold().catch((error: { code?: string }) => {
    throw unfinished(error.code ?? "unreadable");
  });
  if (sold) throw unfinished("opened");
  return swap;
}

/**
 * Has the next start put practice back. No start can open live between the check and the write: each
 * reads the swap file again once it holds the venue folder (`runEntry`, `openGoLiveSwap`), and the
 * folder is held here throughout.
 */
export async function goBackToPractice(
  given: Roots,
  hasSold: HasSold,
  authorize: () => Promise<void>,
): Promise<void> {
  const hold = await lockVenueDatabase(given.venueDir);
  try {
    const swap = await checkWayBack(given, hasSold);
    await authorize();
    const incoming = await incomingPieces(given.stateDir, "practice");
    await writeSwapFile(given.stateDir, { ...swap, to: "practice", incoming }).catch((error) => {
      // The file is in its place, and the next start writes it again before it moves anything.
      if (!failedAtFolderSync(error)) throw error;
    });
  } finally {
    hold.release();
  }
}
