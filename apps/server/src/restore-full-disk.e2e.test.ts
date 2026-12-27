import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { receiveSetupArchive } from "./setup-archive-upload.js";
// Needs its own filesystem of 64 MiB or less: the folder WAITRON_FULL_DISK_ROOT/restore names, or on
// macOS a disk image the harness makes with hdiutil (`./testing/full-disk.ts`). Without one each case
// is reported SKIPPED; with CI=true or WAITRON_REQUIRE_TEST_TOOLS=1 it FAILS instead (testing-guide.md,
// "The full-disk start tests run on a small filesystem").
import { existsSync, realpathSync } from "node:fs";
import nativeFs, { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { probeEnvironmentMove } from "@waitron/provisioning";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { encryptArtifact } from "./artifact-cipher.js";
import { backupArchiveKey } from "./backup-keys.js";
import { takeDriveFile } from "./drive-backup-files.js";
import type { ArchiveEntry } from "./backup-archive.js";
import type { BackupManifest } from "./backup-manifest.js";
import { formatEnvFile } from "./env-file.js";
import { ALL_MODULES } from "./modules.js";
import { restoreFromArtifact, validateArtifact, validateArtifactFile } from "./restore.js";
import { REQUIRE_FULL_DISK, openSmallDisk, type SmallDisk } from "./testing/full-disk.js";
import { packSealedArchive } from "./testing/master-key-archive.js";
import { HELD_MASTER_KEY_TEXT } from "./testing/recovery-key.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
});
const KIB = 1024;
const MIB = 1024 * KIB;
const KEY = "correct horse battery staple";
const MANIFEST: BackupManifest = {
  manifestVersion: 1,
  createdAt: "2026-09-05T00:00:00.000Z",
  environment: "preproduction",
  modules: {},
};
const identity = (nodeId: string) =>
  formatEnvFile({
    WAITRON_NODE_ID: nodeId,
    DATABASE_URL: "postgres://app@localhost/waitron",
    WAITRON_MIGRATIONS_DATABASE_URL: "postgres://owner@localhost/waitron",
    WAITRON_ENV: "preproduction",
  });
const ARCHIVE_IDENTITY = identity("c0000000-0000-4000-8000-000000000008");
const OLD_IDENTITY = identity("c0000000-0000-4000-8000-0000000000aa");
const OLD_SECRET = "WAITRON_VAULT_MASTER_KEY=0ldbeef\n";
const OLD_VENUE = Buffer.from("SQLite format 3\u0000 — the box's own, never opened by this suite");

function databaseBytes(fillerBytes: number): Buffer {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("create table filler (bytes blob)");
    if (fillerBytes > 0)
      db.prepare("insert into filler values (?)").run(Buffer.alloc(fillerBytes, 7));
    return Buffer.from(db.serialize());
  } finally {
    db.close();
  }
}

function artifact(databaseFiller: number, extraSecrets: ArchiveEntry[] = []): Uint8Array {
  const entries: ArchiveEntry[] = [
    { name: "manifest.json", bytes: Buffer.from(JSON.stringify(MANIFEST)) },
    { name: "db.dump", bytes: databaseBytes(databaseFiller) },
    { name: "node.dump", bytes: databaseBytes(0) },
    { name: "secrets/secrets.env", bytes: Buffer.from("WAITRON_VAULT_MASTER_KEY=deadbeef\n") },
    { name: "secrets/trading.env", bytes: Buffer.from(ARCHIVE_IDENTITY) },
    ...extraSecrets,
  ];
  return encryptArtifact(packSealedArchive(entries), KEY);
}

let opened: ReturnType<typeof openSmallDisk> | undefined;
let disk: SmallDisk | undefined;
let stagingDir: string | undefined;

beforeAll(() => {
  opened = openSmallDisk("restore", 32);
  if (opened.ok) disk = opened.disk;
  else if (!REQUIRE_FULL_DISK) console.warn(`restore full-disk tests SKIPPED: ${opened.reason}`);
});
afterEach(async () => {
  disk?.unfill();
  if (stagingDir !== undefined) await rm(stagingDir, { recursive: true, force: true });
  stagingDir = undefined;
});
afterAll(() => disk?.close());

function needDisk(ctx: { skip: (note?: string) => never }): SmallDisk {
  if (disk !== undefined) return disk;
  const reason = opened !== undefined && !opened.ok ? opened.reason : "the disk was not opened";
  if (REQUIRE_FULL_DISK) throw new Error(`full-disk tests cannot run: ${reason}`);
  return ctx.skip(reason);
}

interface Box {
  stateDir: string;
  venueDir: string;
}

/** The state and venue folders on the small disk; the staging folder, which validation fills with
 * the decrypted copy, on the normal one. */
async function oldBox(small: SmallDisk, name: string): Promise<Box> {
  const root = realpathSync(small.folder(name));
  const box = { stateDir: join(root, "state"), venueDir: join(root, "venue") };
  await mkdir(box.stateDir, { mode: 0o700 });
  await mkdir(box.venueDir, { mode: 0o700 });
  await suite.node.archiveTo(join(box.venueDir, "node.db"));
  await writeFile(join(box.venueDir, "venue.db"), OLD_VENUE);
  await writeFile(join(box.stateDir, "trading.env"), OLD_IDENTITY);
  await writeFile(join(box.stateDir, "secrets.env"), OLD_SECRET);
  stagingDir = await mkdtemp(join(tmpdir(), "waitron-restore-full-disk-staging-"));
  return box;
}

async function restore(box: Box, bytes: Uint8Array): Promise<unknown> {
  try {
    await restoreFromArtifact({
      artifact: bytes,
      recoveryKey: KEY,
      masterKey: HELD_MASTER_KEY_TEXT,
      venueDir: box.venueDir,
      stateDir: box.stateDir,
      stagingDir: stagingDir!,
      statfs: async () => ({ bavail: 2 ** 32, frsize: 1 }),
      migrationsRoot: null,
      modules: ALL_MODULES,
      environment: "preproduction",
      migrate: vi.fn(async () => {
        throw new Error("the restore placed its database");
      }),
      log: () => {},
    });
  } catch (error) {
    return error;
  }
  throw new Error("the restore did not fail");
}

async function expectOldBox(box: Box): Promise<void> {
  expect(await readFile(join(box.venueDir, "venue.db"))).toEqual(OLD_VENUE);
  expect(await readFile(join(box.stateDir, "trading.env"), "utf8")).toBe(OLD_IDENTITY);
  expect(await readFile(join(box.stateDir, "secrets.env"), "utf8")).toBe(OLD_SECRET);
  expect(existsSync(join(box.stateDir, "trading.env.replaced"))).toBe(false);
  expect(existsSync(join(box.stateDir, "flows/restore/record.json"))).toBe(false);
  const working = [
    ...(await readdir(box.stateDir, { recursive: true })),
    ...(await readdir(box.venueDir, { recursive: true })),
  ].filter((name) => /\.(incoming|restore-previous)(\.tmp)?$/.test(name));
  expect(working).toEqual([]);
}

it("a disk too full for the secrets refuses before anything is replaced", async (ctx) => {
  const small = needDisk(ctx);
  const box = await oldBox(small, "secrets");
  const bytes = artifact(0, [
    { name: "secrets/tls/server.pem", bytes: Buffer.alloc(2 * MIB, "c") },
  ]);
  small.fill(512 * KIB);
  expect(small.free()).toBeGreaterThan(64 * KIB);
  expect(small.free()).toBeLessThan(MIB);

  const openedPaths: string[] = [];
  const realOpen = nativeFs.open;
  const spy = vi.spyOn(nativeFs, "open").mockImplementation(async (...args) => {
    if (args[1] === "w") openedPaths.push(String(args[0]));
    return realOpen(...args);
  });
  syncBuiltinESMExports();
  let thrown: unknown;
  try {
    thrown = await restore(box, bytes);
  } finally {
    spy.mockRestore();
    syncBuiltinESMExports();
  }

  expect(thrown).toMatchObject({ code: "ENOSPC", syscall: "write" });
  // The rebuild marker is written before the secrets are staged; had it taken the failure, no
  // staged file would have been opened.
  expect(openedPaths.at(-1)).toBe(join(box.stateDir, "tls", "server.pem.incoming.tmp"));
  await expectOldBox(box);
}, 120_000);

it("a disk with room for the secrets but not the database puts the identity back", async (ctx) => {
  const small = needDisk(ctx);
  const box = await oldBox(small, "database");
  const bytes = artifact(4 * MIB);
  small.fill(MIB);
  expect(small.free()).toBeLessThan(4 * MIB);

  const thrown = await restore(box, bytes);

  // Staging is on the other filesystem, so the database is copied, not renamed.
  expect(thrown).toMatchObject({
    code: "ENOSPC",
    syscall: "copyfile",
    dest: join(box.venueDir, "venue.db.incoming"),
  });
  await expectOldBox(box);
}, 120_000);

it("the rename check Go live asks refuses a venue folder on another disk", async (ctx) => {
  const box = await oldBox(needDisk(ctx), "two-disks");
  await expect(
    probeEnvironmentMove({ stateDir: realpathSync(stagingDir!), venueDir: box.venueDir }),
  ).rejects.toMatchObject({ reason: "rename crosses filesystems" });
  await expectOldBox(box);
});

for (const kind of ["buffer", "file"]) {
  it(`refuses a full ${kind} staging disk as capacity, cleans scratch and keeps the old box`, async (ctx) => {
    const small = needDisk(ctx);
    const box = await oldBox(small, `upload-staging-${kind}`);
    await rm(stagingDir!, { recursive: true, force: true });
    stagingDir = small.folder(`upload-scratch-${kind}`);
    const bytes = artifact(2 * MIB);
    const artifactPath = join(box.stateDir, "source.enc");
    await writeFile(artifactPath, bytes);
    small.fill(512 * KIB);
    const deps = {
      ...box,
      stagingDir,
      recoveryKey: KEY,
      masterKey: HELD_MASTER_KEY_TEXT,
      migrationsRoot: null,
      modules: ALL_MODULES,
      environment: "preproduction" as const,
    };
    await expect(
      kind === "file"
        ? validateArtifactFile({ ...deps, artifactPath })
        : validateArtifact({ ...deps, artifact: bytes }),
    ).rejects.toMatchObject({ code: "restore.archive_resource_limit" });
    expect(await readdir(stagingDir)).toEqual([]);
    await expectOldBox(box);
  });
}

it("a streamed upload stops above the reserve on the small filesystem and removes ciphertext", async (ctx) => {
  const small = needDisk(ctx);
  const dir = small.folder("receive");
  small.fill(512 * KIB);
  let cancelled = false;
  const body = new ReadableStream({
    pull(c) {
      c.enqueue(new Uint8Array(64 * KIB));
    },
    cancel() {
      cancelled = true;
    },
  });
  const request = new Request("http://localhost/upload", {
    method: "POST",
    body,
    duplex: "half",
  } as RequestInit);
  await expect(receiveSetupArchive(request, dir, { reserveBytes: 64 * KIB })).rejects.toMatchObject(
    { code: "restore.archive_resource_limit" },
  );
  expect(cancelled).toBe(true);
  expect(await readdir(dir)).toEqual([]);
  expect(small.free()).toBeGreaterThan(64 * KIB);
});
it("protects a reserve even when the whole upload would fit on the filesystem", async (ctx) => {
  const small = needDisk(ctx);
  const dir = small.folder("reserve-control");
  const free = small.free();
  expect(free).toBeGreaterThan(4 * MIB);
  let consumed = 0;
  const body = new ReadableStream({
    pull(c) {
      if (consumed === 4 * MIB) c.close();
      else {
        c.enqueue(new Uint8Array(64 * KIB));
        consumed += 64 * KIB;
      }
    },
  });
  const request = new Request("http://localhost/upload", {
    method: "POST",
    body,
    duplex: "half",
  } as RequestInit);
  await expect(
    receiveSetupArchive(request, dir, { reserveBytes: free - MIB }),
  ).rejects.toMatchObject({ code: "restore.archive_resource_limit" });
  expect(consumed).toBeLessThan(4 * MIB);
  expect(await readdir(dir)).toEqual([]);
});

it("a disk that fills during a drive copy answers restore.archive_resource_limit and leaves no partial copy", async (ctx) => {
  const small = needDisk(ctx);
  const dir = small.folder("drive-copy");
  const drives = await mkdtemp(join(tmpdir(), "waitron-restore-full-disk-drives-"));
  try {
    const name = backupArchiveKey(new Date("2026-06-01T10:00:00Z"), {
      nodeId: "c0000000-0000-4000-8000-000000000008",
    });
    await mkdir(join(drives, "sda1"));
    await writeFile(join(drives, "sda1", name), Buffer.alloc(4 * MIB, 5));
    small.fill(MIB);
    expect(small.free()).toBeLessThan(4 * MIB);
    await expect(
      takeDriveFile(
        { drive: "sda1", path: name },
        { root: drives, stagingDir: dir, freeBytes: async () => 1024 ** 4 },
      ),
    ).rejects.toMatchObject({ code: "restore.archive_resource_limit" });
    expect(await readdir(dir)).toEqual([]);
    expect((await readFile(join(drives, "sda1", name))).length).toBe(4 * MIB);
  } finally {
    await rm(drives, { recursive: true, force: true });
  }
});
