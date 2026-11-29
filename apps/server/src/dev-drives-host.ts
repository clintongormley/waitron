import { readVariable } from "@waitron/shared";
import { readdir } from "node:fs/promises";
import { STORAGE_DRIVE_NAME } from "../../../scripts/box/host-protocol.mjs";
import type { StorageDrive } from "./box-host-client.js";
import type { DriveHost } from "./drive-backup-files.js";

/** A development stack has no box host, so in development mode `WAITRON_DEV_DRIVES_DIR`'s
 * subfolders named like a drive are listed as readable drives mounted there. */
export function devDrivesHost(
  devMode: boolean,
  env: Readonly<Record<string, string | undefined>>,
  real: DriveHost,
): DriveHost {
  const root = readVariable(env, "WAITRON_DEV_DRIVES_DIR");
  if (!devMode || !root) return real;
  return {
    places: real.places,
    root,
    requests: {
      storageList: async () => {
        let entries;
        try {
          entries = await readdir(root, { withFileTypes: true });
        } catch (error) {
          return {
            available: false,
            reason: "missing",
            detail: String((error as NodeJS.ErrnoException).code),
          };
        }
        const drives: StorageDrive[] = entries
          .filter((entry) => entry.isDirectory() && STORAGE_DRIVE_NAME.test(entry.name))
          .map((entry): StorageDrive => ({
            drive: entry.name,
            fileSystem: "other",
            readable: true,
          }))
          .sort((a, b) => a.drive.localeCompare(b.drive));
        return { available: true, drives };
      },
      storageRelease: async () => ({ available: true, released: 0 }),
    },
  };
}
