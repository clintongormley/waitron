import { readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { diskRoot, masterKeyId, sealingPublicKey } from "@waitron/credentials";
import { readCurrentMasterKey, type Database, type Transaction } from "@waitron/db";
import type { Logger } from "@waitron/server-kit";
import { AppError, isAppError } from "@waitron/shared";
import { DISK_ROOT_DIR, openBackupQuery, RESTORE_DISK_ROOT_FILE } from "@waitron/store";
import { errnoOf } from "./errno.js";
import { mkdirDurable, syncFolderHolding, writeFileDurable } from "./fs-atomic.js";
import "./errors.js";

export const diskKeyId = (masterKey: Uint8Array) =>
  masterKeyId(sealingPublicKey(masterKey)).toString("hex");

export async function currentDiskKeyId(db: Database | Transaction): Promise<string | undefined> {
  const current = await readCurrentMasterKey(db);
  return current === null ? undefined : masterKeyId(current.publicKey).toString("hex");
}

export async function diskKeyIdInCopy(databasePath: string): Promise<string | undefined> {
  const opened = await openBackupQuery(databasePath);
  try {
    for await (const row of opened.query.rows(
      "select public_key from master_keys order by number desc limit 1",
    )) {
      if (row.public_key instanceof Uint8Array) return masterKeyId(row.public_key).toString("hex");
    }
  } finally {
    await opened.close();
  }
}

export async function readDiskRoot(stateDir: string, keyId: string): Promise<Buffer | undefined> {
  try {
    const root = await readFile(join(stateDir, DISK_ROOT_DIR, keyId));
    if (root.length === 32) return root;
    root.fill(0);
    return undefined;
  } catch (error) {
    if (errnoOf(error) !== "ENOENT") throw error;
    return undefined;
  }
}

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

/** The files that `pruneDiskRoots` deletes: none where the folder is missing. */
export async function oldDiskRoots(stateDir: string, currentKeyId?: string): Promise<string[]> {
  const names = await readdir(join(stateDir, DISK_ROOT_DIR)).catch((error: unknown) => {
    if (errnoOf(error) !== "ENOENT") throw error;
    return [];
  });
  return names.filter((name) => /^[0-9a-f]{16}(?:\.tmp)?$/.test(name) && name !== currentKeyId);
}

export async function pruneDiskRoots(stateDir: string, currentKeyId: string): Promise<void> {
  const folder = join(stateDir, DISK_ROOT_DIR);
  for (const name of await oldDiskRoots(stateDir, currentKeyId))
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

function matchesRestoreKey(staged: Buffer, keyId: string): boolean {
  return staged.length === 40 && staged.subarray(0, 8).toString("hex") === keyId;
}

export async function readStagedDiskRoot(
  stateDir: string,
  databasePath: string,
): Promise<Buffer | undefined> {
  const staged = await readFile(join(stateDir, RESTORE_DISK_ROOT_FILE)).catch((error: unknown) => {
    if (errnoOf(error) !== "ENOENT") throw error;
    return undefined;
  });
  if (staged === undefined) return undefined;
  try {
    const keyId = await diskKeyIdInCopy(databasePath);
    if (keyId !== undefined && matchesRestoreKey(staged, keyId)) return staged;
    throw new AppError("restore.flow_unreadable", {});
  } catch (error) {
    staged.fill(0);
    throw error;
  }
}

export async function publishRestoreDiskRoot(
  stateDir: string,
  keyId: string | undefined,
  staged: Buffer,
  log: Logger,
): Promise<void> {
  try {
    // The flow's key ID binds the staged root to the database being placed.
    if (keyId === undefined || !matchesRestoreKey(staged, keyId))
      throw new AppError("restore.flow_unreadable", {});
    await writeDiskRoot(stateDir, keyId, staged.subarray(8));
  } catch (error) {
    // Printing a recovery pack can recreate the root after a local storage failure.
    log("warn", "restore.disk_root_write_failed", {
      errorCode: isAppError(error) ? error.code : (errnoOf(error) ?? "unknown"),
    });
  }
}
