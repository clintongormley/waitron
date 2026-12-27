import { stat } from "node:fs/promises";
import { dirname } from "node:path";
import { AppError, isAppError, hasCode } from "@waitron/shared";
import { realOrNearest } from "./disk-usage.js";
import { freeBytes, type Statfs } from "./free-bytes.js";
import { capacity } from "./setup-archive-upload.js";
import { START_FREE_SPACE_FLOOR } from "./start-space.js";

export async function requireBackupReadSpace(
  root: string,
  neededBytes: number,
  statfs?: Statfs,
): Promise<void> {
  const availableBytes = await freeBytes(root, statfs);
  if (availableBytes === null || availableBytes < neededBytes)
    throw new AppError("backup.staging_space_low", {
      neededBytes,
      availableBytes: availableBytes ?? 0,
    });
}

type Destination = { stateDir: string; venueDir?: string; statfs?: Statfs };

async function requireRoom(dir: string, bytes: number, statfs?: Statfs) {
  try {
    await requireBackupReadSpace(dir, START_FREE_SPACE_FLOOR + bytes, statfs);
  } catch (error) {
    if (isAppError(error) && hasCode(error, "backup.staging_space_low")) throw capacity();
    throw error;
  }
}

export async function requireLiveCopySpace(file: string, statfs?: Statfs) {
  await requireRoom(dirname(file), (await stat(file)).size, statfs);
}

// Setup cannot see a recovery operation supplied by file at restart. Allow for its working
// pair until placement knows whether it needs one. A same-disk rename costs no second file.
export async function requireRestoreSpace(
  deps: Destination,
  copy: { databasePath: string; nodeDump: Uint8Array },
  options: { live?: boolean; working?: string; skipSecrets?: boolean },
) {
  const size = (await stat(copy.databasePath)).size;
  const node = copy.nodeDump.byteLength;
  const source = options.working ?? dirname(copy.databasePath);
  const { existing } = await realOrNearest(source);
  const target = (await realOrNearest(deps.venueDir ?? deps.stateDir)).existing;
  const separate = (await stat(existing)).dev !== (await stat(target)).dev;
  const scratch = (options.live ? size : 0) + (options.working ? size + node : 0);
  const final = (separate ? size : 0) + (options.skipSecrets ? 0 : node);
  if (separate && scratch) await requireRoom(existing, scratch, deps.statfs);
  const needed = final + (separate ? 0 : scratch);
  if (needed) await requireRoom(target, needed, deps.statfs);
}
