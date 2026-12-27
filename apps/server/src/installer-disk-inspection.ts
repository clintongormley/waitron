type Run = (command: string, args: string[]) => Promise<string>;

export async function readDiskSnapshot<T>(
  run: Run,
  name: string,
  scratch: string,
  read: (mount: string) => Promise<T>,
): Promise<T> {
  if ((await run("stat", ["-f", "-c", "%T", scratch])).trim() !== "tmpfs")
    throw new Error("Disk inspection needs tmpfs");
  const origin = `/dev/mapper/${name}`;
  const sectors = (await run("blockdev", ["--getsz", origin])).trim();
  const view = `${name}-view`;
  const mount = `${scratch}/volumes`;
  const changes = `${scratch}/cow`;
  await run("truncate", ["-s", "64M", changes]);
  const loop = (await run("losetup", ["-f", "--show", changes])).trim();
  try {
    // Btrfs may need to replay a committed sale even on a read-only mount.
    await run("dmsetup", [
      "create",
      view,
      "--table",
      `0 ${sectors} snapshot ${origin} ${loop} N 8`,
    ]);
    try {
      await run("mount", [
        "-t",
        "btrfs",
        "-o",
        "nodev,nosuid,noexec,subvol=@volumes",
        `/dev/mapper/${view}`,
        mount,
      ]);
      try {
        return await read(mount);
      } finally {
        await run("umount", [mount]);
      }
    } finally {
      await run("dmsetup", ["remove", view]);
    }
  } finally {
    await run("losetup", ["-d", loop]);
  }
}

import { lstat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readDeploymentEnvironment } from "@waitron/db";
import { enabledModules, fiscalSlot } from "@waitron/module";
import { VENUE_FILE, WAL_SUFFIX, SHM_SUFFIX } from "@waitron/store";
import { ALL_MODULES } from "./modules.js";
import { readModuleConfig } from "./module-config.js";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { lastSaleAt } from "./box-health.js";

async function optionalFile(file: string) {
  return lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
}

export async function readSnapshotVenue(mount: string) {
  let venueDir = mount;
  for (const part of ["waitron_state", "_data", "venue"]) {
    venueDir = join(venueDir, part);
    if (!(await lstat(venueDir)).isDirectory()) throw new Error("Invalid volume");
  }
  const file = join(venueDir, VENUE_FILE);
  const wal = await optionalFile(file + WAL_SUFFIX);
  if (wal?.isFile() && wal.size > 0 && !(await optionalFile(file + SHM_SUFFIX)))
    await writeFile(file + SHM_SUFFIX, "", { flag: "wx", mode: 0o600 });
  return readRecoveryDatabase(
    { stateDir: join(mount, "waitron_state", "_data"), venueDir },
    async (db) => {
      const environment = await readDeploymentEnvironment(db);
      if (environment === null) throw new Error("Unknown environment");
      const { outbox } = fiscalSlot(enabledModules(ALL_MODULES, await readModuleConfig(db)), null);
      return {
        lastSaleAt: await lastSaleAt(db),
        unsentRecords: environment === "production" && outbox ? await outbox.countUnsent(db) : null,
      };
    },
  );
}
