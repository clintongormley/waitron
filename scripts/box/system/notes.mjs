import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { syncDirectory, writeFileDurable } from "../upgrades/transaction.mjs";

const HEADER = "# GRUB Environment Block\n";
const NOTE_BYTES = 1024;

/**
 * @typedef {'a'|'b'} System
 * @typedef {{boot:string, cmdline:string}} NotePaths
 */

/** @param {string} path */
async function readText(path) {
  try {
    return (await fs.readFile(path, "latin1")).slice(0, NOTE_BYTES);
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
}

/** @returns {Promise<System|null>} the system a note names, or null if it is damaged */
async function readNote(path, name) {
  const text = await readText(path);
  const values = [...text.matchAll(new RegExp(`^${name}=(.*)$`, "gm"))].map(([, value]) => value);
  if (!text.startsWith(HEADER) || values.length !== 1) return null;
  return values[0] === "a" || values[0] === "b" ? values[0] : null;
}

/**
 * GRUB does not read the disk's journal, so a note is written over its old bytes, never renamed into
 * place. O_NOFOLLOW: the boot part is not encrypted, so somebody can leave a link there.
 */
async function writeNote(path, line) {
  const { O_RDWR, O_CREAT, O_NOFOLLOW } = constants;
  const handle = await fs.open(path, O_RDWR | O_CREAT | O_NOFOLLOW, 0o600);
  try {
    await handle.writeFile((HEADER + line).padEnd(NOTE_BYTES, "#"));
    await handle.truncate(NOTE_BYTES);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

const usualPath = ({ boot }) => join(boot, "usual.env");
const oncePath = ({ boot }) => join(boot, "once.env");
const markPath = ({ boot }) => join(boot, "trial");

/** @param {NotePaths} paths @param {System} system */
export const writeUsual = (paths, system) => writeNote(usualPath(paths), `usual=${system}\n`);
/** @param {NotePaths} paths @param {System} system */
export const writeOnce = (paths, system) => writeNote(oncePath(paths), `once=${system}\n`);
/** @param {NotePaths} paths */
export const clearOnce = (paths) => writeNote(oncePath(paths), "");
/** @param {NotePaths} paths @param {System} system */
export const writeMark = (paths, system) => writeFileDurable(markPath(paths), `${system}\n`);
/** @param {NotePaths} paths */
export async function removeMark(paths) {
  await fs.rm(markPath(paths), { force: true });
  await syncDirectory(paths.boot);
}

/**
 * Which system runs, what the notes say and whether this start is a trial. `trial` follows the same
 * rule as deploy/box/dracut/95waitron/unlock.sh.
 * @param {NotePaths} paths
 * @returns {Promise<{running:System|null, usual:System|null, once:System|null, mark:System|null, trial:boolean}>}
 */
export async function readNotes(paths) {
  const cmdline = await fs.readFile(paths.cmdline, "utf8");
  const running = /** @type {System|null} */ (
    /(?:^|\s)rd\.waitron\.system=([ab])(?=\s|$)/.exec(cmdline)?.[1] ?? null
  );
  const usual = await readNote(usualPath(paths), "usual");
  const once = await readNote(oncePath(paths), "once");
  const mark = /** @type {System|null} */ (
    /^([ab])\n$/.exec(await readText(markPath(paths)))?.[1] ?? null
  );
  const trial = running !== null && mark === running && usual !== null && usual !== running;
  return { running, usual, once, mark, trial };
}
