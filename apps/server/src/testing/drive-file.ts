import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { backupArchiveKey } from "../backup-keys.js";

export interface DriveFile {
  drive: string;
  path: string;
}

/** Writes `bytes` under a backup name in `<root>/<drive>/backups/`, as a USB drive holding a
 * backup lies below the drives folder, and answers the `{drive, path}` a page sends for it. */
export async function placeOnDrive(
  root: string,
  bytes: Uint8Array,
  { drive = "sda1", at = new Date("2026-06-01T10:00:00Z") }: { drive?: string; at?: Date } = {},
): Promise<DriveFile> {
  const name = backupArchiveKey(at, { nodeId: "d0000000-0000-4000-8000-000000000001" });
  await mkdir(join(root, drive, "backups"), { recursive: true });
  await writeFile(join(root, drive, "backups", name), bytes);
  return { drive, path: `backups/${name}` };
}
