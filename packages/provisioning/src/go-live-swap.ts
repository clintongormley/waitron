import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { AppError } from "@waitron/shared";
import {
  BACKUP_ENV_FILE,
  DATABASE_FILES,
  DISK_ROOT_DIR,
  ENVIRONMENT_RECOVERY_MOVE_FILE,
  GO_LIVE_DIR,
  GO_LIVE_NEW_DIR,
  GO_LIVE_PRACTICE_DIR,
  GO_LIVE_SWAP_FILE,
  JOURNAL_SUFFIX,
  LOGS_DIR,
  MODULE_RECORDS_DIR,
  NODE_FILE,
  RECORDS_DIR,
  RECOVERY_LOCK_FILE,
  RECOVERY_STATE_FILE,
  SCRATCH_DIR,
  SECRETS_ENV_FILE,
  SHM_SUFFIX,
  SPARE_SPACE_FILE,
  SPARE_SPACE_RELEASED_FILE,
  STOP_MARK_FILE,
  TLS_DIR,
  TRADING_ENV_FILE,
  VENUE_DIR_NAME,
  VENUE_FILE,
  VENUE_LITESTREAM_DIR,
  WAL_SUFFIX,
} from "@waitron/store";
import { readDurableHostJson } from "./durable-host-json.js";
import type { EnvironmentMovePiece } from "./environment-recovery-move.js";
import { writeFileDurable } from "./fs-atomic.js";
import "./errors.js";

/** Says which of its two restaurants a box is, from the write of its file until that is removed. */
export interface GoLiveSwap {
  version: 1;
  to: "live" | "practice";
  practiceNodeId: string;
  liveNodeId: string;
  /** What comes in: root and path say where each piece ends up. */
  incoming: EnvironmentMovePiece[];
}

/** The entries of the state folder that no swap moves, in either direction. */
const STAYS: ReadonlySet<string> = new Set([
  ...[SECRETS_ENV_FILE, TLS_DIR, DISK_ROOT_DIR, SPARE_SPACE_FILE, SPARE_SPACE_RELEASED_FILE],
  ...[RECOVERY_STATE_FILE, RECOVERY_LOCK_FILE, STOP_MARK_FILE, LOGS_DIR, RECORDS_DIR, SCRATCH_DIR],
  ...[VENUE_DIR_NAME, ENVIRONMENT_RECOVERY_MOVE_FILE, GO_LIVE_DIR],
]);
const NEEDED = [`venue/${VENUE_FILE}`, `venue/${NODE_FILE}`, `state/${TRADING_ENV_FILE}`];
const FROM_LIVE = new Set([
  ...DATABASE_FILES.flatMap((file) =>
    [WAL_SUFFIX, SHM_SUFFIX, JOURNAL_SUFFIX, ""].map((suffix) => `venue/${file}${suffix}`),
  ),
  `venue/${VENUE_LITESTREAM_DIR}`,
  ...[TRADING_ENV_FILE, BACKUP_ENV_FILE, MODULE_RECORDS_DIR].map((name) => `state/${name}`),
]);
const DISK_KEY = /^disk-root\/[0-9a-f]{16}$/;

const unfinished = (reason: string) => new AppError("go_live.swap_unfinished", {}, { reason });

export async function incomingPieces(
  stateDir: string,
  to: GoLiveSwap["to"],
): Promise<EnvironmentMovePiece[]> {
  const from = join(stateDir, to === "live" ? GO_LIVE_NEW_DIR : GO_LIVE_PRACTICE_DIR);
  const list = async (root: EnvironmentMovePiece["root"], folder: string, prefix = "") => {
    const names = await readdir(join(from, folder)).catch((error: NodeJS.ErrnoException) => {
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

export async function writeGoLiveSwap(stateDir: string, swap: GoLiveSwap): Promise<void> {
  await writeFileDurable(join(stateDir, GO_LIVE_SWAP_FILE), JSON.stringify(swap), 0o600);
}
