import { lstat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readDeploymentEnvironment } from "@waitron/db";
import { enabledModules, fiscalSlot } from "@waitron/module";
import { VENUE_FILE, WAL_SUFFIX, SHM_SUFFIX } from "@waitron/store";
import { ALL_MODULES } from "./modules.js";
import { readModuleConfig } from "./module-config.js";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { lastSaleAt } from "./box-health.js";
import { mkdir, mkdtemp, rm, rmdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { diskKey } from "@waitron/credentials";
import { decodeMasterKeyCode } from "@waitron/shared";
import { diskKeyId } from "./disk-root.js";
import { masterSlotTokens, runDiskCommand } from "../../../scripts/box/disk-start.mjs";
import { diskRecoveryKeyPassphrase } from "../../../scripts/box/disk-recovery-key.mjs";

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
      await run("dmsetup", ["remove", "--retry", view]);
    }
  } finally {
    await run("losetup", ["-d", loop]);
  }
}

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

function unlockKey(code: string, slots: ReturnType<typeof masterSlotTokens>) {
  let master: Uint8Array;
  try {
    master = decodeMasterKeyCode(code);
  } catch {
    return null;
  }
  let key: Uint8Array;
  let slot: string;
  try {
    const id = diskKeyId(master);
    const match = slots.find((s) => s.masterKeyId === id);
    if (!match) return null;
    key = diskKey(master, match.boxId);
    slot = match.slot;
  } finally {
    master.fill(0);
  }
  const passphrase = diskRecoveryKeyPassphrase(key);
  key.fill(0);
  return { slot, passphrase };
}

async function inspectUnlocked(
  run: Run,
  command: typeof runDiskCommand,
  loop: string,
  root: string,
  slot: string,
  passphrase: Uint8Array,
) {
  try {
    const scratch = await mkdtemp(join(root, "waitron-inspect-"));
    const name = basename(scratch);
    const mount = join(scratch, "volumes");
    try {
      await mkdir(mount);
      const opened = await command(
        "cryptsetup",
        ["open", "--readonly", "--key-slot", slot, "--key-file", "/proc/self/fd/3", loop, name],
        passphrase,
      );
      if (opened.status !== 0) return { status: opened.status === 2 ? "wrong-key" : "unavailable" };
      try {
        return {
          status: "ok",
          ...(await readDiskSnapshot(run, name, scratch, readSnapshotVenue)),
        };
      } finally {
        await run("cryptsetup", ["close", name]);
      }
    } finally {
      // Never recurse into a mount that might still be live.
      await rm(join(scratch, "cow"), { force: true });
      await rmdir(mount);
      await rmdir(scratch);
    }
  } finally {
    passphrase.fill(0);
  }
}

export async function inspectDisk(
  partition: string,
  uuid: string,
  code: string,
  command = runDiskCommand,
  root = "/run",
) {
  const run: Run = async (name, args) => {
    const result = await command(name, args);
    if (result.status !== 0) throw new Error("Inspection unavailable");
    return result.stdout;
  };
  try {
    if (!partition?.startsWith("/dev/") || !uuid) return { status: "unavailable" };
    const loop = (await run("losetup", ["--read-only", "-f", "--show", partition])).trim();
    try {
      if ((await run("cryptsetup", ["luksUUID", loop])).trim() !== uuid)
        return { status: "unavailable" };
      const metadata = JSON.parse(
        await run("cryptsetup", ["luksDump", "--dump-json-metadata", loop]),
      ) as { keyslots: Record<string, unknown> };
      const slots = masterSlotTokens(metadata).filter((s) =>
        Object.hasOwn(metadata.keyslots, s.slot),
      );
      if (!slots.length) return { status: "no-master-slot" };
      const key = unlockKey(code, slots);
      if (!key) return { status: "wrong-key" };
      return await inspectUnlocked(run, command, loop, root, key.slot, key.passphrase);
    } finally {
      await run("losetup", ["-d", loop]);
    }
  } catch {
    return { status: "unavailable" };
  }
}

if (import.meta.main) {
  const input = readFileSync(0);
  // A stop sent to Node alone must leave time for cleanup. A group signal can kill the tools too.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.on(signal, () => undefined);
  try {
    console.log(
      JSON.stringify(await inspectDisk(process.argv[2]!, process.argv[3]!, input.toString())),
    );
  } finally {
    input.fill(0);
  }
}
