import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { syncDirectory, writeFileDurable } from "../upgrades/transaction.mjs";

const HEADER = "# GRUB Environment Block\n";
const NOTE_BYTES = 1024;

/** The boot part is not encrypted, so somebody can leave a link or a folder where a note belongs. */
const found = (path) =>
  fs.lstat(path).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });

const readText = async (path) =>
  (await found(path))?.isFile() ? (await fs.readFile(path, "latin1")).slice(0, NOTE_BYTES) : "";

/** GRUB does not read the disk's journal, so a note is written over its old bytes, never renamed. */
async function writeNote(path, line) {
  if ((await found(path))?.isFile() === false) await fs.rm(path, { recursive: true });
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
export async function writeMark(paths, system) {
  await removeMark(paths);
  const owner = { uid: process.getuid(), gid: process.getgid() };
  await writeFileDurable(markPath(paths), `${system}\n`, owner);
}
export async function removeMark(paths) {
  await fs.rm(markPath(paths), { force: true, recursive: true });
  await syncDirectory(paths.boot);
}

/** The running and the usual system, each `a`, `b` or null, and what the trial's mark holds, if any. */
export async function readNotes(paths) {
  const cmdline = await fs.readFile(paths.cmdline, "utf8");
  const running = /(?:^|\s)rd\.waitron\.system=([ab])(?=\s|$)/.exec(cmdline)?.[1] ?? null;
  const note = await readText(usualPath(paths));
  const names = note.startsWith(HEADER) ? [...note.matchAll(/^usual=(.*)$/gm)] : [];
  const usual = names.length === 1 && /^[ab]$/.test(names[0][1]) ? names[0][1] : null;
  const mark = (await readText(markPath(paths))).trim() || null;
  return { running, usual, mark };
}
