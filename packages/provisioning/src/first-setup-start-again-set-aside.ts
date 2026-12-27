import {
  RECORDS_DIR,
  VENUE_FILE,
  NODE_FILE,
  SECRETS_ENV_FILE,
  BACKUP_ENV_FILE,
  BACKUP_ROOM_NOTE_FILE,
  WAL_SUFFIX,
  SHM_SUFFIX,
  JOURNAL_SUFFIX,
  formatEnvFile,
  parseEnvFile,
} from "@waitron/store";
import { singleLineKeyRingVariables } from "@waitron/credentials";
import { mkdirDurable, stagedPath, writeFileDurable } from "./fs-atomic.js";

import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";
import { lockVenueDatabase } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { deleteBackupRoomNote } from "./backup-room-note-file.js";
import { deleteStagedBackupKey } from "./staged-backup-key-file.js";
import { canonicalFirstSetupRoots } from "./first-setup-directories.js";
import {
  readStartAgainChoices,
  type StartAgainChoiceRecord,
} from "./first-setup-start-again-choice.js";
import { readStartAgainMarker } from "./first-setup-start-again-deletion.js";
import type { StartAgainUnit } from "./first-setup-start-again-leftovers.js";
import { START_AGAIN_SET_ASIDE_DIR } from "./first-setup-start-again-names.js";
import { syncFolder } from "./folder-sync.js";

import "./errors.js";

export interface SetAsideIo {
  lstat: typeof fs.lstat;
  mkdir: typeof fs.mkdir;
  rmdir: typeof fs.rmdir;
  rename: (from: string, to: string) => Promise<void>;
  /** Creates `path` (never over anything) holding `bytes` with exactly `mode`, flushed to disk. */
  writeRing?: (path: string, bytes: Buffer, mode: number) => Promise<void>;
}

type Root = "venue" | "state";
type Roots = { stateDir: string; venueDir: string };
type Destinations = { readonly state: string; readonly venue: string };

const defaultIo: SetAsideIo = {
  lstat: fs.lstat,
  mkdir: fs.mkdir,
  rmdir: fs.rmdir,
  rename: fs.rename,
};
const PROBE = ".first-setup-set-aside-probe-";
const LEFTOVER_PROBE =
  /^\.first-setup-set-aside-probe-\d+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MODE = 0o700;
const RING = SECRETS_ENV_FILE;
const LEFTOVER_RING_TEMP =
  /^\.secrets\.env\.set-aside-\d+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const codeOf = (error: unknown) =>
  String(
    (error !== null && typeof error === "object" && (error as { code?: unknown }).code) ||
      "unknown",
  );
const rootDir = (roots: Roots, root: Root) => (root === "venue" ? roots.venueDir : roots.stateDir);
const failed = (code: string, label: string) =>
  new AppError(
    "setup.start_again_incomplete",
    {},
    { reason: `set-aside failed: ${code} ${label}` },
  );

/**
 * What stands at a root's set-aside name when it is not a real folder: `symlink`, `file` or
 * `other`; null when nothing is there or a real folder is. A Move never puts files through one.
 */
async function notASetAsideFolder(root: string, io: SetAsideIo): Promise<string | null> {
  return notAFolder(join(root, START_AGAIN_SET_ASIDE_DIR), io);
}

async function notAFolder(path: string, io: SetAsideIo): Promise<string | null> {
  let info;
  try {
    info = await io.lstat(path);
  } catch (error) {
    if (codeOf(error) === "ENOENT") return null;
    throw error;
  }
  if (info.isDirectory()) return null;
  return info.isSymbolicLink() ? "symlink" : info.isFile() ? "file" : "other";
}

export function setAsideDestinations(stem: string): { state: string; venue: string } {
  const folder = `${START_AGAIN_SET_ASIDE_DIR}/${stem}`;
  return { state: `${folder}/state`, venue: `${folder}/venue` };
}

export async function setAsideStateFolders(stateDir: string): Promise<string[]> {
  const folders = await fs
    .readdir(join(stateDir, START_AGAIN_SET_ASIDE_DIR), {
      withFileTypes: true,
    })
    .catch((error: unknown) => {
      if (codeOf(error) === "ENOENT") return [];
      throw error;
    });
  return folders
    .filter((folder) => folder.isDirectory())
    .map((folder) => join(stateDir, setAsideDestinations(folder.name).state));
}

export function setAsideFolderPaths(
  roots: Roots,
  destinations: Destinations,
): Record<Root, string> {
  return {
    state: join(roots.stateDir, destinations.state),
    venue: join(roots.stateDir, destinations.venue),
  };
}

/**
 * Box-named empty probe folders a cut left, in each root and in any set-aside stem folder, and
 * half-written ring copies (plain files with this code's temporary name, in state-root stem folders).
 */
async function removeLeftoverProbes(roots: Roots, io: SetAsideIo): Promise<void> {
  const list = async (folder: string) => {
    try {
      return await fs.readdir(folder);
    } catch (error) {
      if (["ENOENT", "ENOTDIR"].includes(codeOf(error))) return [];
      throw error;
    }
  };
  // Descends only into real folders, so nothing is read or removed through a link.
  const folders: string[] = [];
  const stemFolders: string[] = [];
  for (const root of [roots.stateDir, roots.venueDir]) {
    folders.push(root);
    if (root !== roots.stateDir || (await notASetAsideFolder(root, io)) !== null) continue;
    const base = join(root, START_AGAIN_SET_ASIDE_DIR);
    for (const stem of await list(base)) {
      const stemFolder = join(base, stem);
      if ((await notAFolder(stemFolder, io)) !== null) continue;
      folders.push(stemFolder);
      if (root === roots.stateDir) stemFolders.push(stemFolder);
      for (const sub of ["state", "venue"])
        if ((await notAFolder(join(stemFolder, sub), io)) === null)
          folders.push(join(stemFolder, sub));
    }
  }
  for (const folder of folders)
    for (const name of await list(folder))
      if (LEFTOVER_PROBE.test(name))
        try {
          await io.rmdir(join(folder, name));
        } catch (error) {
          // Not empty, or not a folder: not a probe this code left, so it stays.
          if (!["ENOTEMPTY", "EEXIST", "ENOTDIR"].includes(codeOf(error))) throw error;
        }
  // A half-written copy of the key ring a cut left; only a plain file this code named.
  for (const folder of stemFolders)
    for (const name of await list(folder))
      if (
        (LEFTOVER_RING_TEMP.test(name) || name === stagedPath(RING)) &&
        (await io.lstat(join(folder, name))).isFile()
      )
        await fs.unlink(join(folder, name));
}

/**
 * D4 step 1, before the record: the set-aside folders, then a rename probe from each source root
 * the units use into its destination. A failure removes the empty folders this call made; `EXDEV`
 * refuses `setup.start_again_set_aside_unavailable`, anything else is thrown as it came. Returns
 * the folders it made, deepest first.
 */
export async function prepareSetAside(
  roots: Roots,
  units: readonly StartAgainUnit[],
  destinations: Destinations,
  io: SetAsideIo = defaultIo,
): Promise<string[]> {
  const folders = setAsideFolderPaths(roots, destinations);
  const used = (["state", "venue"] as const).filter((root) =>
    units.some((unit) => unit.root === root),
  );
  const parent = await notAFolder(join(roots.stateDir, RECORDS_DIR), io);
  if (parent !== null)
    throw new AppError(
      "setup.start_again_set_aside_unavailable",
      {},
      { reason: `set-aside failed: ${parent} state/${RECORDS_DIR}` },
    );
  if (used.length > 0) {
    const found = await notASetAsideFolder(roots.stateDir, io);
    if (found !== null)
      throw new AppError(
        "setup.start_again_set_aside_unavailable",
        {},
        { reason: `set-aside failed: ${found} state/${START_AGAIN_SET_ASIDE_DIR}` },
      );
  }
  const made: string[] = [];
  let probeAt: string | null = null;
  try {
    const records = join(roots.stateDir, RECORDS_DIR);
    const existed = await io.lstat(records).then(
      () => true,
      (error: unknown) => {
        if (codeOf(error) === "ENOENT") return false;
        throw error;
      },
    );
    await mkdirDurable(records, MODE);
    if (!existed) made.push(records);
    await removeLeftoverProbes(roots, io);
    for (const root of used) {
      const stemFolder = dirname(folders[root]);
      const base = dirname(stemFolder);
      if ((await io.mkdir(base, { recursive: true, mode: MODE })) !== undefined) made.push(base);
      if (!made.includes(stemFolder)) {
        try {
          await io.mkdir(stemFolder, { mode: MODE });
        } catch (error) {
          if (codeOf(error) === "EEXIST") throw new AppError("setup.attempt_conflict", {});
          throw error;
        }
        made.push(stemFolder);
      }
      if (folders[root] !== stemFolder) {
        await io.mkdir(folders[root], { mode: MODE });
        made.push(folders[root]);
      }
    }
    for (const root of used) {
      const name = `${PROBE}${basename(dirname(folders[root]))}`;
      const probe = join(rootDir(roots, root), name);
      await io.mkdir(probe, { mode: MODE });
      probeAt = probe;
      await io.rename(probe, join(folders[root], name));
      probeAt = join(folders[root], name);
      await io.rmdir(probeAt);
      probeAt = null;
    }
  } catch (error) {
    for (const folder of [...(probeAt === null ? [] : [probeAt]), ...made.reverse()])
      await io.rmdir(folder).catch(() => undefined);
    if (codeOf(error) === "EXDEV")
      throw new AppError(
        "setup.start_again_set_aside_unavailable",
        {},
        { reason: "rename crosses filesystems" },
      );
    throw error;
  }
  return made.reverse();
}

/** `top`, then every folder below it down to `bottom`, which is inside it or is it. */
function chain(top: string, bottom: string): string[] {
  const out = [top];
  for (const name of relative(top, bottom)
    .split(sep)
    .filter((part) => part !== ""))
    out.push(join(out.at(-1)!, name));
  return out;
}

/** The record's destination folders, made if absent, each synced from its root down. */
export async function makeDestinationFolders(
  roots: Roots,
  record: { listed: { units: readonly Pick<StartAgainUnit, "root">[] }; setAside: Destinations },
  io: SetAsideIo,
): Promise<Record<Root, string>> {
  const folders = setAsideFolderPaths(roots, record.setAside);
  for (const root of ["state", "venue"] as const) {
    if (!record.listed.units.some((unit) => unit.root === root)) continue;
    const at = "state";
    // A link there would take the pieces somewhere else.
    for (const folder of chain(roots.stateDir, folders[root]).slice(1)) {
      const found = await notAFolder(folder, io).catch((error: unknown) => codeOf(error));
      if (found !== null) throw failed(found, `${at}/${relative(roots.stateDir, folder)}`);
    }
    try {
      // Made without a sync before the record; each folder's entry is synced before a piece lands.
      await io.mkdir(folders[root], { recursive: true, mode: MODE });
      for (const folder of chain(roots.stateDir, folders[root])) await syncFolder(folder);
    } catch (error) {
      throw failed(codeOf(error), `${at}/${record.setAside[root]}`);
    }
  }
  return folders;
}

/**
 * Refuses a piece when `base` or any folder between it and the piece is a link, a file or anything
 * else but a folder (a missing one passes): a link there could lead outside the roots.
 */
async function refuseUnrealParents(
  base: string,
  piece: string,
  label: string,
  io: SetAsideIo,
): Promise<void> {
  for (const folder of chain(base, dirname(join(base, piece)))) {
    const found = await notAFolder(folder, io);
    if (found !== null) throw failed(found, label);
  }
}

/** Renames one piece into its folder, never over anything, and syncs both parents. */
export async function movePiece(
  roots: Roots,
  folders: Record<Root, string>,
  unit: StartAgainUnit,
  piece: string,
  io: SetAsideIo,
): Promise<void> {
  const from = join(rootDir(roots, unit.root), piece);
  const to = join(folders[unit.root], piece);
  try {
    const present = await io.lstat(to).then(
      () => true,
      (error: unknown) => {
        if (codeOf(error) === "ENOENT") return false;
        throw error;
      },
    );
    if (present) throw failed("EEXIST", `${unit.root}/${piece}`);
    await refuseUnrealParents(rootDir(roots, unit.root), piece, `${unit.root}/${piece}`, io);
    await refuseUnrealParents(folders[unit.root], piece, `${unit.root}/${piece}`, io);
    await io.mkdir(dirname(to), { recursive: true, mode: MODE });
    await io.rename(from, to);
    await syncFolder(dirname(from));
    for (const folder of chain(folders[unit.root], dirname(to))) await syncFolder(folder);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw failed(codeOf(error), `${unit.root}/${piece}`);
  }
}

const DATABASES = new Set([VENUE_FILE, NODE_FILE]);
const SIDE_SUFFIXES = [WAL_SUFFIX, SHM_SUFFIX, JOURNAL_SUFFIX] as const;

/**
 * Before a database's main file, its last piece, moves: a side file still at its source. The
 * recorded side pieces have moved by then, so one present was not recorded, and would stay behind
 * holding committed rows (D2). Its name, or null.
 */
async function unrecordedSideFile(
  roots: Roots,
  unit: StartAgainUnit,
  piece: string,
  io: SetAsideIo,
): Promise<string | null> {
  if (unit.root !== "venue" || piece !== unit.path || !DATABASES.has(piece)) return null;
  for (const suffix of SIDE_SUFFIXES) {
    const side = `${piece}${suffix}`;
    try {
      await io.lstat(join(roots.venueDir, side));
      return side;
    } catch (error) {
      if (codeOf(error) !== "ENOENT") throw failed(codeOf(error), `venue/${side}`);
    }
  }
  return null;
}

async function deleteNoteFirst(stateDir: string): Promise<void> {
  try {
    await deleteBackupRoomNote(stateDir);
  } catch (error) {
    throw failed(codeOf(error), `state/${BACKUP_ROOM_NOTE_FILE}`);
  }
  try {
    await deleteStagedBackupKey(stateDir);
  } catch (error) {
    throw failed(codeOf(error), `state/${BACKUP_ENV_FILE}`);
  }
}

/**
 * Copies the box's key ring into the Move's stem folder on the state root, before any piece moves:
 * the moved databases' sealed rows open only with it, and a later join replaces the ring whole.
 * The copy holds the ring in use: `environmentKeys` is the vault key variables the real environment
 * sets non-empty, which win over the file's at every start. With none, the file's bytes and
 * permission bits as they are; with some, the file's variables as a start reads them, with those in
 * their place, mode 0600. Written under a temporary name, flushed, renamed and the folder synced, so
 * a cut leaves no copy or a whole one. A copy already there is left as it is; with no ring file and
 * none set there is nothing to copy.
 */
async function keepRingCopy(
  roots: Roots,
  destinations: Destinations,
  environmentKeys: Readonly<Record<string, string>>,
  io: SetAsideIo,
) {
  let label = `state/${RING}`;
  try {
    let file: { bytes: Buffer; mode: number } | null = null;
    try {
      const handle = await fs.open(join(roots.stateDir, RING), "r");
      try {
        const mode = (await handle.stat()).mode & 0o777;
        file = { bytes: await handle.readFile(), mode };
      } finally {
        await handle.close();
      }
    } catch (error) {
      if (codeOf(error) !== "ENOENT") throw error;
    }
    const ring =
      Object.keys(environmentKeys).length === 0
        ? file
        : {
            bytes: Buffer.from(
              formatEnvFile({
                ...(file === null ? {} : parseEnvFile(file.bytes.toString("utf8"))),
                ...singleLineKeyRingVariables(environmentKeys),
              }),
            ),
            mode: 0o600,
          };
    if (ring === null) return;
    const stemFolder = join(roots.stateDir, dirname(destinations.state));
    for (const folder of chain(roots.stateDir, stemFolder).slice(1)) {
      const found = await notAFolder(folder, io);
      if (found !== null) throw failed(found, `state/${relative(roots.stateDir, folder)}`);
    }
    const copy = join(stemFolder, RING);
    label = `state/${relative(roots.stateDir, copy)}`;
    const present = await io.lstat(copy).then(
      () => true,
      (error: unknown) => {
        if (codeOf(error) === "ENOENT") return false;
        throw error;
      },
    );
    if (present) return;
    await io.mkdir(stemFolder, { recursive: true, mode: MODE });
    for (const folder of chain(roots.stateDir, stemFolder)) await syncFolder(folder);
    const publish =
      io.writeRing ??
      ((path: string, bytes: Buffer, mode: number) =>
        writeFileDurable(path, bytes, mode, { exactMode: true, overwrite: false }));
    await publish(copy, ring.bytes, ring.mode);
  } catch (error) {
    if (error instanceof AppError) throw error;
    const code = codeOf(error);
    throw failed(
      code,
      code === "EEXIST" ? `${label} (or staging file ${stagedPath(RING)})` : label,
    );
  }
}

/**
 * D4 steps 3 and 4: renames each unit's pieces, in survey order and each unit's move order, into
 * the record's folders. Never overwrites: a present
 * destination refuses. The caller holds the venue lock.
 */
export async function moveStartAgainUnits(
  roots: Roots,
  record: StartAgainChoiceRecord,
  environmentKeys: Readonly<Record<string, string>>,
  io: SetAsideIo = defaultIo,
): Promise<void> {
  if (record.choice !== "move" || record.setAside === null)
    throw new AppError("setup.attempt_invalid", {});
  await deleteNoteFirst(roots.stateDir);
  const folders = await makeDestinationFolders(roots, { ...record, setAside: record.setAside }, io);
  await keepRingCopy(roots, record.setAside, environmentKeys, io);
  for (const unit of record.listed.units)
    for (const piece of unit.pieces) {
      const side = await unrecordedSideFile(roots, unit, piece, io);
      if (side !== null) throw failed("unrecorded", `venue/${side}`);
      await movePiece(roots, folders, unit, piece, io);
    }
}

type Seen = {
  path: string;
  type: string;
  ino: string;
  size: string | null;
  mtimeNs: string | null;
};
const byPath = (a: Seen, b: Seen) => (a.path < b.path ? -1 : 1);

/** The piece and everything under it as the survey records entries; null when the piece is absent. */
async function entriesAt(base: string, piece: string, io: SetAsideIo): Promise<Seen[] | null> {
  const out: Seen[] = [];
  const visit = async (path: string, top: boolean): Promise<boolean> => {
    let info;
    try {
      info = await io.lstat(join(base, path), { bigint: true });
    } catch (error) {
      if (top && codeOf(error) === "ENOENT") return false;
      throw error;
    }
    const ino = info.ino.toString();
    if (info.isFile())
      out.push({
        path,
        type: "file",
        ino,
        size: info.size.toString(),
        mtimeNs: info.mtimeNs.toString(),
      });
    else if (info.isDirectory()) {
      out.push({ path, type: "folder", ino, size: null, mtimeNs: null });
      for (const child of await fs.readdir(join(base, path)))
        await visit(`${path}/${child}`, false);
    } else out.push({ path, type: "other", ino, size: null, mtimeNs: null });
    return true;
  };
  if (!(await visit(piece, true))) return null;
  return out.sort(byPath);
}

const recordedFor = (unit: StartAgainUnit, piece: string): Seen[] =>
  unit.entries
    .filter((entry) => entry.path === piece || entry.path.startsWith(`${piece}/`))
    .map((entry) => ({ ...entry }))
    .sort(byPath);

/** The latest Move record for the marker on the box, or null when there is no marker or no Move. Takes canonical roots. */
export async function recordedStartAgainMove(
  roots: Roots,
): Promise<(StartAgainChoiceRecord & { setAside: Destinations }) | null> {
  const marker = await readStartAgainMarker(roots.venueDir);
  if (marker === null || marker.version === 2) return null;
  const records = await readStartAgainChoices(roots.stateDir, marker);
  const record = records.filter((each) => each.choice === "move").at(-1);
  return record?.setAside ? { ...record, setAside: record.setAside } : null;
}

/**
 * D4 "After a cut", at every start before the finisher: with a marker and a Move record for it
 * (the latest), finishes that Move piece by piece into the folders the record names. A piece at
 * its source exactly as recorded, with nothing at its destination, is renamed; one gone from its
 * source and at its destination exactly as recorded is already moved; anything else stops,
 * moving nothing more. Removes nothing but empty probe folders and half-written ring copies (plain
 * files with this code's temporary name, in state-root stem folders).
 */
export async function resumeStartAgainSetAside(
  roots: Roots,
  environmentKeys: Readonly<Record<string, string>>,
  io: SetAsideIo = defaultIo,
): Promise<"none" | "resumed" | "stopped"> {
  const canonical = await canonicalFirstSetupRoots(roots);
  const latestMove = () => recordedStartAgainMove(canonical);
  if ((await latestMove()) === null) return "none";
  const hold = await lockVenueDatabase(canonical.venueDir);
  try {
    const record = await latestMove();
    if (record === null) return "none";
    await deleteNoteFirst(canonical.stateDir);
    await removeLeftoverProbes(canonical, io);
    const folders = await makeDestinationFolders(canonical, record, io);
    await keepRingCopy(canonical, record.setAside, environmentKeys, io);
    for (const unit of record.listed.units)
      for (const piece of unit.pieces) {
        const expected = JSON.stringify(recordedFor(unit, piece));
        let source: Seen[] | null;
        let destination: Seen[] | null;
        const label = `${unit.root}/${piece}`;
        try {
          await refuseUnrealParents(rootDir(canonical, unit.root), piece, label, io);
          await refuseUnrealParents(folders[unit.root], piece, label, io);
          source = await entriesAt(rootDir(canonical, unit.root), piece, io);
          destination = await entriesAt(folders[unit.root], piece, io);
        } catch (error) {
          if (error instanceof AppError) throw error;
          throw failed(codeOf(error), label);
        }
        if (destination === null && JSON.stringify(source) === expected) {
          if ((await unrecordedSideFile(canonical, unit, piece, io)) !== null) return "stopped";
          await movePiece(canonical, folders, unit, piece, io);
        } else if (source === null && JSON.stringify(destination) === expected) continue;
        else return "stopped";
      }
    return "resumed";
  } finally {
    hold.release();
  }
}

export async function setAsideUnreadableModuleRecord(
  stateDir: string,
  path: string,
): Promise<void> {
  if (!(await fs.lstat(path)).isFile()) throw failed("unexpected", path);
  for (const name of [RECORDS_DIR, START_AGAIN_SET_ASIDE_DIR])
    if ((await notAFolder(join(stateDir, name), defaultIo)) !== null)
      throw failed("unexpected", name);
  const folder = join(stateDir, START_AGAIN_SET_ASIDE_DIR, `${Date.now()}-${randomUUID()}`);
  await mkdirDurable(folder, MODE);
  await fs.rename(path, join(folder, basename(path)));
  await syncFolder(folder);
  await syncFolder(dirname(path));
}
