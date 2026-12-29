import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { syncDirectory, writeFileDurable } from "../upgrades/transaction.mjs";

const HEADER = "# GRUB Environment Block\n";
const NOTE_BYTES = 1024;

async function readText(path) {
  try {
    return (await fs.readFile(path, "latin1")).slice(0, NOTE_BYTES);
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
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

export const writeUsual = (paths, system) => writeNote(usualPath(paths), `usual=${system}\n`);
export const writeOnce = (paths, system) => writeNote(oncePath(paths), `once=${system}\n`);
export const clearOnce = (paths) => writeNote(oncePath(paths), "");
export const writeMark = (paths, system) => writeFileDurable(markPath(paths), `${system}\n`);
export async function removeMark(paths) {
  await fs.rm(markPath(paths), { force: true });
  await syncDirectory(paths.boot);
}

/** Which system runs, which is the usual one and which is on trial: each `a`, `b` or null. */
export async function readNotes(paths) {
  const cmdline = await fs.readFile(paths.cmdline, "utf8");
  const running = /(?:^|\s)rd\.waitron\.system=([ab])(?=\s|$)/.exec(cmdline)?.[1] ?? null;
  const note = await readText(usualPath(paths));
  const names = note.startsWith(HEADER) ? [...note.matchAll(/^usual=(.*)$/gm)] : [];
  const usual = names.length === 1 && /^[ab]$/.test(names[0][1]) ? names[0][1] : null;
  const mark = /^([ab])\n$/.exec(await readText(markPath(paths)))?.[1] ?? null;
  return { running, usual, mark };
}
