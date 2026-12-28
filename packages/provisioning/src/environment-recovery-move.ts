import * as fs from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  STATE_LAYOUT,
  SETUP_CLOCK_STEP_FILE,
  MODULE_RECORDS_DIR,
  HANDOVER_DIR,
  PROBLEM_REPORTS_DIR,
  REQUIRED_BACKUP_STATE,
  OPTIONAL_BACKUP_STATE,
  DISK_ROOT_DIR,
  RESTORE_DISK_ROOT_FILE,
  RESTORE_FLOW_STAGING_PREFIX,
  SCRATCH_DIR,
  ENVIRONMENT_RECOVERY_MOVE_FILE,
  REPLACED_RESET_FILE,
  BACKUP_ROOM_NOTE_FILE,
  SPARE_SPACE_FILE,
  SPARE_SPACE_RELEASED_FILE,
  RECOVERY_LOCK_FILE,
  START_AGAIN_GUESSES_FILE,
  RECOVERY_STATE_FILE,
  START_REPORTS_FILE,
  LOGS_DIR,
  RECORDS_DIR,
  VENUE_DIR_NAME,
  TLS_DIR,
  TLS_JOINED_FILE,
  STREAM_RESTORE_PREFIX,
  RESTORE_ENTRY_PREFIX,
  INCOMING_SUFFIX,
  REPLACED_DATABASE_PREFIX,
  VENUE_WAL_FILE,
  VENUE_FILE,
  SHM_SUFFIX,
  JOURNAL_SUFFIX,
  NODE_WAL_FILE,
  NODE_FILE,
  KEPT_SETTINGS_DIR,
  VENUE_LITESTREAM_DIR,
} from "@waitron/store";
import { lockVenueDatabase } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { FIRST_SETUP_HOST_FILES } from "./first-setup-state.js";
import { canonicalFirstSetupRoots } from "./first-setup-directories.js";
import { readDurableHostJson } from "./durable-host-json.js";
import { stagedPath, syncFolderHolding, writeFileDurable } from "./fs-atomic.js";
import { syncFolder, removeAndSync } from "./folder-sync.js";
import { deleteBackupRoomNote } from "./backup-room-note-file.js";
import {
  prepareSetAside,
  makeDestinationFolders,
  setAsideDestinations,
  movePiece,
  type SetAsideIo,
} from "./first-setup-start-again-set-aside.js";
import type { StartAgainUnit } from "./first-setup-start-again-leftovers.js";
import { setAsideUnreadablePreparations } from "./module-preparation-state.js";
import "./errors.js";

type Roots = { stateDir: string; venueDir: string };
export type EnvironmentMovePiece = { root: "state" | "venue"; path: string };
type Piece = EnvironmentMovePiece;
interface Move {
  version: 1;
  roots: Roots;
  pieces: Piece[];
  setAside: { state: string; venue: string };
}
export const KEEP: ReadonlySet<string> = new Set([
  SPARE_SPACE_FILE,
  SPARE_SPACE_RELEASED_FILE,
  RECOVERY_LOCK_FILE,
  START_AGAIN_GUESSES_FILE,
  RECOVERY_STATE_FILE,
  START_REPORTS_FILE,
  LOGS_DIR,
  RECORDS_DIR,
  VENUE_DIR_NAME,
  BACKUP_ROOM_NOTE_FILE,
  ENVIRONMENT_RECOVERY_MOVE_FILE,
  REPLACED_RESET_FILE,
]);
const VENUE = [
  VENUE_WAL_FILE,
  `${VENUE_FILE}${SHM_SUFFIX}`,
  `${VENUE_FILE}${JOURNAL_SUFFIX}`,
  VENUE_FILE,
  NODE_WAL_FILE,
  `${NODE_FILE}${SHM_SUFFIX}`,
  `${NODE_FILE}${JOURNAL_SUFFIX}`,
  NODE_FILE,
  KEPT_SETTINGS_DIR,
  VENUE_LITESTREAM_DIR,
  "first-setup-workspaces",
  "first-setup-selection.json",
  "first-setup-retirement.json",
  "first-setup-workspace.json",
];
const STATE = [
  ...new Set([
    ...STATE_LAYOUT.filter((entry) => entry.reset === "deleted").map((entry) => entry.name),
    ...FIRST_SETUP_HOST_FILES,
  ]),
].filter((name) => !KEEP.has(name));
const incoming = [VENUE_FILE, NODE_FILE].map((name) => name + INCOMING_SUFFIX);
const replacedFolder = (name: string) =>
  name.startsWith(REPLACED_DATABASE_PREFIX) && !name.includes("/") && !name.includes("\\");
const historyFolders = new Set([MODULE_RECORDS_DIR, HANDOVER_DIR, PROBLEM_REPORTS_DIR]);
const secretTargets = new Set([...REQUIRED_BACKUP_STATE, ...OPTIONAL_BACKUP_STATE]);
function workingSecret(path: string) {
  const name = path.replace(/(?:\.incoming(?:\.tmp)?|\.restore-previous)$/, "");
  return (
    name !== path &&
    (secretTargets.has(name) ||
      (name.startsWith(MODULE_RECORDS_DIR + "/") &&
        /^[a-z][a-z0-9-]*\.json$/.test(name.slice(MODULE_RECORDS_DIR.length + 1))))
  );
}

export async function interruptedVenueFiles(roots: Roots) {
  const pieces: Piece[] = [];
  for (const entry of await fs.readdir(roots.venueDir, { withFileTypes: true })) {
    if (
      (entry.isDirectory() && replacedFolder(entry.name)) ||
      (entry.isFile() && incoming.includes(entry.name))
    )
      pieces.push({ root: "venue", path: entry.name });
  }
  return pieces;
}

export async function workingSecrets(stateDir: string, pieces: Piece[]) {
  for (const dir of ["", TLS_DIR, MODULE_RECORDS_DIR]) {
    if (pieces.some((p) => p.root === "state" && p.path === dir)) continue;
    const folder = join(stateDir, dir);
    if (!(await present(folder, realIo))) continue;
    const info = await fs.lstat(folder);
    if (dir === TLS_DIR && info.isSymbolicLink()) continue;
    if (!info.isDirectory()) throw unfinished();
    for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (workingSecret(path) && entry.isFile()) pieces.push({ root: "state", path });
    }
  }
}
const staging = (name: string) =>
  [STREAM_RESTORE_PREFIX, RESTORE_ENTRY_PREFIX].some(
    (prefix) => name.startsWith(prefix) && !name.includes("/") && !name.includes("\\"),
  );
const realIo: SetAsideIo = fs;
const unfinished = () => new AppError("setup.environment_move_unfinished", {});
export async function present(path: string, io: SetAsideIo): Promise<boolean> {
  try {
    await io.lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
export const unit = (piece: Piece): StartAgainUnit => ({
  ...piece,
  why: "not-created",
  pieces: [piece.path],
  entries: [],
});
export const environmentMovePiecePath = (roots: Roots, piece: Piece) =>
  join(piece.root === "state" ? roots.stateDir : roots.venueDir, piece.path);

/** Shared with the replaced box’s deletion list and the Go live swap. Interrupted restores belong
 * only to Move. */
export async function environmentMoveInventory(roots: Roots): Promise<Piece[]> {
  const state = [...STATE, ...(await fs.readdir(roots.stateDir)).filter(staging)];
  if (await present(join(roots.stateDir, TLS_JOINED_FILE), realIo)) state.push(TLS_DIR);
  const pieces: Piece[] = [];
  for (const [root, names] of [
    ["venue", VENUE],
    ["state", state],
  ] as const)
    for (const path of names) {
      const piece = { root, path };
      if (await present(environmentMovePiecePath(roots, piece), realIo)) pieces.push(piece);
    }
  return pieces;
}

async function discardDiskRoots(stateDir: string): Promise<void> {
  const scratch = join(stateDir, SCRATCH_DIR);
  const scratchIsDirectory = await fs.lstat(scratch).then(
    (entry) => entry.isDirectory(),
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return false;
    },
  );
  const staged = scratchIsDirectory ? await fs.readdir(scratch, { withFileTypes: true }) : [];
  const roots = [join(stateDir, DISK_ROOT_DIR), join(stateDir, RESTORE_DISK_ROOT_FILE)];
  const stagingPrefix = basename(RESTORE_FLOW_STAGING_PREFIX);
  for (const entry of staged) {
    if (!entry.isDirectory() || !entry.name.startsWith(stagingPrefix)) continue;
    const root = join(scratch, entry.name, DISK_ROOT_DIR);
    roots.push(root, stagedPath(root));
  }
  // Disk roots can be derived again from the master key and must stay out of retained records.
  for (const root of roots) {
    if (!(await present(root, realIo))) continue;
    await fs.rm(root, { recursive: true, force: true });
    await syncFolderHolding(root);
  }
}

async function move(record: Move, io: SetAsideIo) {
  try {
    const folders = await makeDestinationFolders(
      record.roots,
      { listed: { units: record.pieces }, setAside: record.setAside },
      io,
    );
    await deleteBackupRoomNote(record.roots.stateDir);
    await discardDiskRoots(record.roots.stateDir);
    for (const piece of record.pieces) {
      const source = await present(environmentMovePiecePath(record.roots, piece), io);
      const destination = await present(join(folders[piece.root], piece.path), io);
      if (source && destination) throw unfinished();
      if (source) await movePiece(record.roots, folders, unit(piece), piece.path, io);
    }
    return { roots: record.roots, folders, setAside: record.setAside };
  } catch (error) {
    throw new AppError(
      "setup.environment_move_unfinished",
      {},
      {
        reason:
          error instanceof AppError
            ? error.code
            : ((error as NodeJS.ErrnoException).code ?? "move_failed"),
      },
    );
  }
}

/** The caller holds the venue folder from its mismatch/password checks through this Move. */
export function beginEnvironmentMove(given: Roots, io: SetAsideIo = realIo) {
  return beginMove(given, io, "environment");
}

export function beginSetupMove(given: Roots, io: SetAsideIo = realIo) {
  return beginMove(given, io, "setup");
}

async function copyHistory(from: string, to: string) {
  await fs.mkdir(to, { mode: 0o700 });
  for (const entry of await fs.readdir(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) await copyHistory(source, target);
    else if (entry.isFile()) {
      await fs.copyFile(source, target, fs.constants.COPYFILE_EXCL);
      await using file = await fs.open(target, "r");
      await file.sync();
    } else throw unfinished();
  }
  await syncFolder(to);
}

/** A restore can cancel a reset. No unfinished Move may then claim the restored files. */
export async function archiveBeforeReset(roots: Roots, reportsSkipped: () => void) {
  const presentNames = (await fs.readdir(roots.stateDir)).filter((name) =>
    historyFolders.has(name),
  );
  if (!presentNames.length) return;
  const setAside = setAsideDestinations(`${Date.now()}-${randomUUID()}`);
  const folders = await makeDestinationFolders(
    roots,
    { listed: { units: [{ root: "state" }] }, setAside },
    realIo,
  );
  try {
    for (const name of presentNames) {
      const source = join(roots.stateDir, name);
      const target = join(folders.state, name);
      try {
        if (!(await fs.lstat(source)).isDirectory()) throw unfinished();
        await copyHistory(source, target);
      } catch (error) {
        if (name !== PROBLEM_REPORTS_DIR) throw error;
        reportsSkipped();
        await fs.rm(target, { recursive: true, force: true });
      }
    }
    await syncFolder(folders.state);
  } catch (error) {
    await fs.rm(dirname(folders.state), { recursive: true, force: true });
    throw error;
  }
}

async function beginMove(given: Roots, io: SetAsideIo, purpose: "environment" | "setup") {
  const roots = await canonicalFirstSetupRoots(given);
  if (await present(join(roots.stateDir, ENVIRONMENT_RECOVERY_MOVE_FILE), realIo))
    throw unfinished();
  const pieces = (await environmentMoveInventory(roots)).filter(
    (piece) =>
      piece.root !== "state" ||
      (piece.path !== DISK_ROOT_DIR &&
        (purpose !== "setup" ||
          (piece.path !== SETUP_CLOCK_STEP_FILE && !historyFolders.has(piece.path)))),
  );
  pieces.push(...(await interruptedVenueFiles(roots)));
  await workingSecrets(roots.stateDir, pieces);
  const setAside = setAsideDestinations(`${Date.now()}-${randomUUID()}`);
  await prepareSetAside(roots, pieces.map(unit), setAside, io);
  if (purpose === "setup") await setAsideUnreadablePreparations(roots.stateDir);
  const record: Move = { version: 1, roots, pieces, setAside };
  await writeFileDurable(
    join(roots.stateDir, ENVIRONMENT_RECOVERY_MOVE_FILE),
    JSON.stringify(record),
    0o600,
  );
  return move(record, io);
}

/**
 * The Move's rename test from each root, on a throwaway set-aside name; throws as the Move would
 * refuse, and removes the folders it made either way.
 */
export async function probeEnvironmentMove(given: Roots, io: SetAsideIo = realIo): Promise<void> {
  const roots = await canonicalFirstSetupRoots(given);
  const units = (["state", "venue"] as const).map((root) => unit({ root, path: "probe" }));
  const setAside = setAsideDestinations(`${Date.now()}-${randomUUID()}`);
  for (const folder of await prepareSetAside(roots, units, setAside, io)) await io.rmdir(folder);
}

function parse(value: unknown): Move {
  const record = value as Move;
  if (
    record?.version !== 1 ||
    typeof record.roots?.stateDir !== "string" ||
    typeof record.roots?.venueDir !== "string" ||
    !Array.isArray(record.pieces) ||
    typeof record.setAside?.state !== "string" ||
    typeof record.setAside.venue !== "string"
  )
    throw unfinished();
  const stem = record.setAside.state.split("/").at(-2);
  if (stem === undefined || !/^\d+-[0-9a-f-]{36}$/.test(stem)) throw unfinished();
  for (const piece of record.pieces)
    if (
      piece === null ||
      typeof piece !== "object" ||
      typeof piece.path !== "string" ||
      !(
        (piece.root === "venue" &&
          (VENUE.includes(piece.path) ||
            incoming.includes(piece.path) ||
            replacedFolder(piece.path))) ||
        (piece.root === "state" &&
          (STATE.includes(piece.path) ||
            piece.path === TLS_DIR ||
            staging(piece.path) ||
            workingSecret(piece.path)))
      )
    )
      throw unfinished();
  return record;
}

/** Takes the recorded venue lock; a destination alone already completed its rename. */
export async function resumeEnvironmentMove(given: Roots, io: SetAsideIo = realIo) {
  const value = await readDurableHostJson(
    join(given.stateDir, ENVIRONMENT_RECOVERY_MOVE_FILE),
    64 * 1024,
  );
  if (value === null) return null;
  const record = parse(value);
  const canonical = await canonicalFirstSetupRoots(record.roots);
  if (
    canonical.stateDir !== record.roots.stateDir ||
    canonical.venueDir !== record.roots.venueDir ||
    canonical.stateDir !== (await canonicalFirstSetupRoots(given)).stateDir
  )
    throw unfinished();
  const expected = setAsideDestinations(record.setAside.state.split("/").at(-2)!);
  if (expected.state !== record.setAside.state || expected.venue !== record.setAside.venue)
    throw unfinished();
  const hold = await lockVenueDatabase(canonical.venueDir);
  try {
    return await move(record, io);
  } finally {
    hold.release();
  }
}

export async function finishEnvironmentMove(stateDir: string): Promise<void> {
  await removeAndSync(join(stateDir, ENVIRONMENT_RECOVERY_MOVE_FILE), "file");
}
