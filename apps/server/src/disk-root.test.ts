import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { DISK_ROOT_DIR, RESTORE_DISK_ROOT_FILE } from "@waitron/store";
import { publishRestoreDiskRoot, readDiskRoot, readStagedDiskRoot } from "./disk-root.js";

const KEY_ID = "0011223344556677";
let stateDir: string;

beforeEach(async () => {
  stateDir = await mkdtemp(join(tmpdir(), "disk-root-"));
});

afterEach(async () => {
  await rm(stateDir, { recursive: true, force: true });
});

it("reads no disk root from a file that is not 32 bytes long", async () => {
  await mkdir(join(stateDir, DISK_ROOT_DIR));
  await writeFile(join(stateDir, DISK_ROOT_DIR, KEY_ID), Buffer.alloc(31, 7));

  expect(await readDiskRoot(stateDir, KEY_ID)).toBeUndefined();
});

it("passes on a disk root it cannot read for any reason but its absence", async () => {
  await mkdir(join(stateDir, DISK_ROOT_DIR, KEY_ID), { recursive: true });

  await expect(readDiskRoot(stateDir, KEY_ID)).rejects.toMatchObject({ code: "EISDIR" });
});

it("passes on a staged restore disk root it cannot read for any reason but its absence", async () => {
  await mkdir(join(stateDir, RESTORE_DISK_ROOT_FILE), { recursive: true });

  await expect(readStagedDiskRoot(stateDir, join(stateDir, "venue.db"))).rejects.toMatchObject({
    code: "EISDIR",
  });
});

it("writes no disk root and logs the restore flow as unreadable when the copy names no key", async () => {
  const logged: unknown[][] = [];

  await publishRestoreDiskRoot(stateDir, undefined, Buffer.alloc(40), (...entry) => {
    logged.push(entry);
  });

  expect(logged).toEqual([
    ["warn", "restore.disk_root_write_failed", { errorCode: "restore.flow_unreadable" }],
  ]);
  expect(await readdir(stateDir)).toEqual([]);
});
