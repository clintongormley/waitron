import { readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { diskRoot, masterKeyId, sealingPublicKey } from "@waitron/credentials";
import { AppError } from "@waitron/shared";
import { DISK_ROOT_DIR, RESTORE_DISK_ROOT_FILE } from "@waitron/store";
import { errnoOf } from "./errno.js";
import { mkdirDurable, syncFolderHolding, writeFileDurable } from "./fs-atomic.js";
import "./errors.js";

export const diskKeyId = (masterKey: Uint8Array) =>
  masterKeyId(sealingPublicKey(masterKey)).toString("hex");

export async function writeDiskRoot(stateDir: string, keyId: string, root: Buffer): Promise<void> {
  const folder = join(stateDir, DISK_ROOT_DIR);
  await mkdirDurable(folder, 0o700);
  await writeFileDurable(join(folder, keyId), root, 0o600, { exactMode: true });
}

export async function saveDiskRoot(stateDir: string, masterKey: Uint8Array): Promise<void> {
  const root = diskRoot(masterKey);
  try {
    await writeDiskRoot(stateDir, diskKeyId(masterKey), root);
  } finally {
    root.fill(0);
  }
}

export async function pruneDiskRoots(stateDir: string, currentKeyId: string): Promise<void> {
  const folder = join(stateDir, DISK_ROOT_DIR);
  const names = await readdir(folder);
  for (const name of names)
    if (/^[0-9a-f]{16}(?:\.tmp)?$/.test(name) && name !== currentKeyId)
      await rm(join(folder, name), { force: true });
  await syncFolderHolding(join(folder, currentKeyId));
}

export function restoreDiskRoot(masterKey: Uint8Array): Buffer {
  const root = diskRoot(masterKey);
  try {
    return Buffer.concat([Buffer.from(diskKeyId(masterKey), "hex"), root]);
  } finally {
    root.fill(0);
  }
}

export async function readStagedDiskRoot(stateDir: string): Promise<Buffer | undefined> {
  return readFile(join(stateDir, RESTORE_DISK_ROOT_FILE)).catch((error: unknown) => {
    if (errnoOf(error) !== "ENOENT") throw error;
    return undefined;
  });
}

export async function publishRestoreDiskRoot(
  stateDir: string,
  keyId: string | undefined,
  staged: Buffer,
): Promise<void> {
  // The flow's key ID binds the staged root to the database being placed.
  if (staged.length !== 40 || staged.subarray(0, 8).toString("hex") !== keyId)
    throw new AppError("restore.flow_unreadable", {});
  await writeDiskRoot(stateDir, keyId, staged.subarray(8));
}
