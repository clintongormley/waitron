import { driveSchedule } from "./testing/backup-schedule.js";
import { BACKUP_NODE_ID, OTHER_BACKUP_NODE_ID } from "./testing/backup-node.js";
// Each case injects the archive step; the supervisor supplies the worker copy.
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { AppError } from "@waitron/shared";
import { withTransaction, type NodeDatabase } from "@waitron/db";
import { setupVenue } from "./testing/venue-fixtures.js";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { resolveVenueClock } from "./report-api.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { gunzipSync } from "node:zlib";
import { HELD_BACKUP_FRAME, HELD_MASTER_KEY, openUnderHeldKey } from "./testing/recovery-key.js";
import * as archiveEntries from "./archive-entries.js";
import { unpackArchive } from "./backup-archive.js";
import type { BackupManifest } from "./backup-manifest.js";
import type { ClockStep } from "@waitron/fiscal";
import {
  type BackupSweepDeps,
  type ManifestBuilder,
  clockStepHold,
  createBackupSchedule,
  pruneBackend,
  runOnce,
} from "./backup-sweep.js";
import type { BackupOutcomeHolder } from "./alert-sources.js";
import { createCloudArchiveTarget, type CloudArchiveTarget } from "./cloud-archive-target.js";
import type { BackupSchedule } from "./backup-config.js";
import { longestFireAheadMs, nextFireMs } from "./backup-schedule.js";
import { createStagingTurn } from "./backup-staging-turn.js";
import { backupArchiveKey, parseBackupArchiveKey } from "./backup-keys.js";
import { LocalFsBackend } from "./local-fs-backend.js";
import { ALL_MODULES } from "./modules.js";
import { RECOVERY_FILES } from "./state-secrets.js";
import type { StorageBackend, StoredObject } from "./storage-backend.js";

import { unsealNodeState } from "./sealed-state.js";
import { mintMasterKey } from "./testing/master-key.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
});
beforeAll(async () => {
  await mintMasterKey(suite.db, { bytes: HELD_MASTER_KEY });
});
const NODE_COPY = {
  archiveTo: (path: string) => writeFile(path, "NODE"),
} as unknown as NodeDatabase;

const FIXED_MANIFEST: BackupManifest = {
  manifestVersion: 1,
  createdAt: "2026-09-05T00:00:00.000Z",
  environment: "preproduction",
  modules: { core: 3 },
};
const fixedManifest: ManifestBuilder = async () => FIXED_MANIFEST;

const archiveSpy = () => vi.fn(async (outFile: string) => writeFile(outFile, "DUMP-BYTES"));

async function makeStateDir(skip?: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "backup-state-"));
  for (const rel of RECOVERY_FILES) {
    if (rel === skip) continue;
    const target = join(dir, rel);
    await mkdir(join(dir, dirname(rel)), { recursive: true });
    await writeFile(target, `${rel}-contents`);
  }
  return dir;
}

// `list` returns keys in REVERSE insertion order, honouring the interface's newest-first contract.
class FakeBackend implements StorageBackend {
  objects = new Map<string, Buffer>();
  constructor(
    readonly id: string,
    private failPut = false,
  ) {}
  async put(key: string, bytes: Uint8Array) {
    if (this.failPut) throw new Error("boom");
    this.objects.set(key, Buffer.from(bytes));
  }
  async putFile(key: string, path: string) {
    await this.put(key, await readFile(path));
  }
  async getFile(key: string, path: string) {
    await writeFile(path, await this.get(key));
  }
  async get(key: string) {
    return this.objects.get(key)!;
  }
  async list(prefix: string): Promise<StoredObject[]> {
    return [...this.objects.keys()]
      .reverse()
      .filter((k) => k.startsWith(prefix))
      .map((k) => ({ key: k, size: 0, mtimeMs: 0 }));
  }
  async delete(key: string) {
    this.objects.delete(key);
  }
  async deleteMany(keys: string[]) {
    for (const key of keys) this.objects.delete(key);
  }
  close() {}
}

/** The one archive key a tick stamped 2026-09-05T00:00:00Z stored; its nonce is random. */
function keyIn(backend: FakeBackend): string {
  const keys = [...backend.objects.keys()].filter(
    (k) => parseBackupArchiveKey(k)?.timestamp.getTime() === Date.UTC(2026, 8, 5),
  );
  expect(keys).toHaveLength(1);
  return keys[0];
}

describe("runOnce (fan-out)", () => {
  let staging: string;
  let mediaDir: string;
  let stateDir: string;
  beforeEach(async () => {
    staging = await mkdtemp(join(tmpdir(), "backup-staging-"));
    mediaDir = await mkdtemp(join(tmpdir(), "backup-media-"));
    await writeFile(join(mediaDir, "abc123.jpg"), "IMG");
    stateDir = await makeStateDir();
  });
  afterEach(async () => {
    for (const d of [staging, mediaDir, stateDir])
      if (d !== undefined) await rm(d, { recursive: true, force: true });
  });

  const deps = (backends: StorageBackend[], log = vi.fn()) => ({
    nodeId: BACKUP_NODE_ID,
    backends,
    db: suite.db,
    node: NODE_COPY,
    modules: ALL_MODULES,
    environment: "preproduction" as const,
    resolvers: { media: mediaDir },
    stateDir,
    buildManifest: fixedManifest,
    backupKey: HELD_BACKUP_FRAME,
    stagingDir: staging,
    retain: 7,
    // Far off, so only the count cap bites here; `pruneBackend`'s own case pins the age cap.
    retainDays: 3650,
    destinationTimeoutMs: 60_000,
    signal: new AbortController().signal,
    sleep: vi.fn(),
    log,
    now: () => new Date("2026-09-05T00:00:00Z"),
    archive: async (outFile: string) => {
      await writeFile(outFile, "DUMP-BYTES");
    },
  });

  const entriesOf = (backend: FakeBackend): Map<string, Buffer> =>
    new Map(
      unpackArchive(gunzipSync(openUnderHeldKey(backend.objects.get(keyIn(backend))!))).map((e) => [
        e.name,
        Buffer.from(e.bytes),
      ]),
    );

  it("with one kept, keeps the archive it just stored over an earlier one from the same second", async () => {
    // The largest nonce a UUID can carry, so the key tie-break alone would keep this one.
    const earlier = backupArchiveKey(new Date("2026-09-05T00:00:00Z"), {
      nodeId: BACKUP_NODE_ID,
      nonce: "ffffffff-ffff-ffff-ffff-ffffffffffff",
    });
    const a = new FakeBackend("a");
    a.objects.set(earlier, Buffer.from("old"));
    await runOnce({ ...deps([a]), retain: 1 });
    expect([...a.objects.keys()]).toHaveLength(1);
    expect(a.objects.has(earlier)).toBe(false);
    expect(entriesOf(a).get("db.dump")!.toString()).toBe("DUMP-BYTES");
  });

  it("keeps the archives a recent step of the box's clock holds, and asks for the step each run", async () => {
    const day = 24 * 60 * 60 * 1000;
    const nowMs = Date.parse("2026-09-05T00:00:00Z");
    const behind = backupArchiveKey(new Date(nowMs - 401 * day), { nodeId: BACKUP_NODE_ID });
    const ahead = backupArchiveKey(new Date(nowMs + 399 * day), { nodeId: BACKUP_NODE_ID });
    const a = new FakeBackend("a");
    a.objects.set(behind, Buffer.from("behind"));
    a.objects.set(ahead, Buffer.from("ahead"));
    const latestClockStep = vi.fn(async () => ({
      confirmedAt: new Date(nowMs - day).toISOString(),
      stepMs: 400 * day,
    }));

    await runOnce({ ...deps([a]), retain: 2, retainDays: 7, latestClockStep });

    expect(latestClockStep).toHaveBeenCalledOnce();
    expect(a.objects.size).toBe(3);
    expect(a.objects.has(behind)).toBe(true);
    expect(a.objects.has(ahead)).toBe(true);
  });

  it("stores the archive and deletes nothing while the box is setting its clock", async () => {
    const old = backupArchiveKey(new Date("2026-09-01T00:00:00Z"), { nodeId: BACKUP_NODE_ID });
    const a = new FakeBackend("a");
    a.objects.set(old, Buffer.from("old"));

    await runOnce({
      ...deps([a]),
      retain: 1,
      retainDays: 1,
      latestClockStep: async () => "setting",
    });

    expect(a.objects.size).toBe(2);
    expect(a.objects.has(old)).toBe(true);
  });

  it("stores the archive and deletes nothing when the step cannot be read, and logs why", async () => {
    const old = backupArchiveKey(new Date("2026-09-01T00:00:00Z"), { nodeId: BACKUP_NODE_ID });
    const a = new FakeBackend("a");
    a.objects.set(old, Buffer.from("old"));
    const log = vi.fn();
    const latestClockStep = async () => {
      throw Object.assign(new Error("disk I/O error"), { code: "EIO" });
    };

    await runOnce({ ...deps([a], log), retain: 1, latestClockStep });

    expect(a.objects.size).toBe(2);
    expect(a.objects.has(old)).toBe(true);
    expect(log).toHaveBeenCalledWith("warn", "backup.clock_step_unreadable", {
      errorCode: "unknown",
      errno: "EIO",
    });
  });

  it("reports the capture time only for a completed upload", async () => {
    const stored = new FakeBackend("stored");
    const now = vi.fn(() => new Date("2026-09-04T23:58:00Z"));
    const put = stored.putFile.bind(stored);
    vi.spyOn(stored, "putFile").mockImplementation(async (key, file) => {
      await put(key, file);
      now.mockReturnValue(new Date("2026-09-05T00:02:00Z"));
    });
    const onConfirmed = vi.fn();
    await runOnce({ ...deps([new FakeBackend("failed", true), stored]), onConfirmed, now });
    expect(onConfirmed.mock.calls).toEqual([["stored", "2026-09-04T23:58:00.000Z"]]);
  });

  it("encrypts the archive once and fans the SAME ciphertext to every backend", async () => {
    const a = new FakeBackend("a");
    const b = new FakeBackend("b");
    await runOnce(deps([a, b]));
    const key = keyIn(a);
    expect(keyIn(b)).toBe(key);
    // Encrypted once: byte-identical ciphertext to every backend.
    expect(b.objects.get(key)!.equals(a.objects.get(key)!)).toBe(true);
    expect(entriesOf(a).get("db.dump")!.toString()).toBe("DUMP-BYTES");
  });

  it("assembles the manifest, database and secret entries, and copies no photo files from disk", async () => {
    const a = new FakeBackend("a");
    await runOnce(deps([a]));
    const entries = entriesOf(a);
    // Photo bytes travel inside the database dump.
    expect(entries.has("manifest.json")).toBe(true);
    expect(entries.has("db.dump")).toBe(true);
    expect(entries.has("media/abc123.jpg")).toBe(false);
    expect([...entries.values()].some((bytes) => bytes.toString() === "IMG")).toBe(false);
    expect(entries.get("secrets/trading.env")!.toString()).toBe("trading.env-contents");
    const sealed = unsealNodeState(entries.get("sealed.wsp")!, HELD_MASTER_KEY);
    for (const rel of RECOVERY_FILES.filter((name) => name !== "trading.env")) {
      expect(entries.has(`secrets/${rel}`)).toBe(false);
      expect(sealed.find(({ name }) => name === `secrets/${rel}`)?.bytes).toEqual(
        Buffer.from(`${rel}-contents`),
      );
    }
    expect(JSON.parse(entries.get("manifest.json")!.toString())).toEqual(FIXED_MANIFEST);
  });

  it("captures backup.env when present and skips it when absent", async () => {
    await writeFile(join(stateDir, "backup.env"), "ARCHIVE_FOLDER=/mnt/usb\n");
    const a = new FakeBackend("a");
    await runOnce(deps([a]));
    const entries = entriesOf(a);
    const sealed = unsealNodeState(entries.get("sealed.wsp")!, HELD_MASTER_KEY);
    expect(sealed.find(({ name }) => name === "secrets/backup.env")?.bytes).toEqual(
      Buffer.from("ARCHIVE_FOLDER=/mnt/usb\n"),
    );

    // Absent, they are skipped and the tick still succeeds.
    const bare = await makeStateDir();
    try {
      const b = new FakeBackend("b");
      await runOnce({ ...deps([b]), stateDir: bare });
      const bareEntries = entriesOf(b);
      const bareSecrets = unsealNodeState(bareEntries.get("sealed.wsp")!, HELD_MASTER_KEY).map(
        ({ name }) => name,
      );
      expect(bareSecrets).not.toContain("secrets/backup.env");
      expect(bareSecrets).toContain("secrets/secrets.env");
    } finally {
      await rm(bare, { recursive: true, force: true });
    }
  });

  it("packs the archive in a fixed entry order: manifest, database, node copy, trading identity, sealed packet, mark", async () => {
    await writeFile(join(stateDir, "backup.env"), "ARCHIVE_FOLDER=/mnt/usb\n");
    const a = new FakeBackend("a");
    await runOnce(deps([a]));
    const order = unpackArchive(gunzipSync(openUnderHeldKey(a.objects.get(keyIn(a))!))).map(
      (e) => e.name,
    );
    expect(order).toEqual([
      "manifest.json",
      "db.dump",
      "node.dump",
      "secrets/trading.env",
      "sealed.wsp",
      "backup-mark.json",
    ]);
  });

  it("fail-visible: a throwing manifest build ships NO partial archive and never dumps", async () => {
    const a = new FakeBackend("a");
    const boom = new Error("journal unreadable");
    const failingManifest: ManifestBuilder = async () => {
      throw boom;
    };
    const archive = archiveSpy();
    await expect(runOnce({ ...deps([a]), buildManifest: failingManifest, archive })).rejects.toBe(
      boom,
    );
    expect(a.objects.size).toBe(0);
    expect(archive).not.toHaveBeenCalled();
  });

  it("fail-visible: an incomplete state dir (missing a recovery file) ships NO partial archive and never dumps", async () => {
    const a = new FakeBackend("a");
    const incompleteState = await makeStateDir("secrets.env"); // omit the vault key
    const archive = archiveSpy();
    try {
      await expect(
        runOnce({ ...deps([a]), stateDir: incompleteState, archive }),
      ).rejects.toMatchObject({
        code: "recovery.state_incomplete",
        params: { missing: "secrets.env" },
      });
      expect(a.objects.size).toBe(0);
      expect(archive).not.toHaveBeenCalled();
    } finally {
      await rm(incompleteState, { recursive: true, force: true });
    }
  });

  it("a failing backend does not stop the others", async () => {
    const good = new FakeBackend("good");
    const bad = new FakeBackend("bad", true);
    const log = vi.fn();
    await runOnce(deps([bad, good], log));
    expect(good.objects.size).toBe(1);
    expect(log).toHaveBeenCalledWith(
      "warn",
      "backup.destination_failed",
      expect.objectContaining({ destination: "bad" }),
    );
  });

  it("surfaces the errno of a NodeJS.ErrnoException in backup.destination_failed", async () => {
    const enospc = Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
    const failing: StorageBackend = {
      id: "full-disk",
      async put() {
        throw enospc;
      },
      async putFile(key, path, call) {
        await this.put(key, await readFile(path), call);
      },
      async getFile(key, path, call) {
        await writeFile(path, await this.get(key, call));
      },
      async get() {
        return Buffer.alloc(0);
      },
      async list() {
        return [];
      },
      async delete() {},
      async deleteMany() {},
      close() {},
    };
    const log = vi.fn();
    await runOnce(deps([failing], log));
    expect(log).toHaveBeenCalledWith(
      "warn",
      "backup.destination_failed",
      expect.objectContaining({ destination: "full-disk", errorCode: "unknown", errno: "ENOSPC" }),
    );
  });

  it("records each destination's last outcome: a failure lands in outcomes.failed, a success clears it", async () => {
    const good = new FakeBackend("good");
    const bad = new FakeBackend("bad", true);
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    await runOnce({ ...deps([good, bad]), outcomes });
    expect(outcomes.failed.has("bad")).toBe(true);
    expect(outcomes.failed.get("bad")).toEqual({ at: "2026-09-05T00:00:00.000Z" });
    expect(outcomes.failed.has("good")).toBe(false);
    const recovered = new FakeBackend("bad");
    await runOnce({ ...deps([recovered]), outcomes });
    expect(outcomes.failed.has("bad")).toBe(false);
  });

  it.each([
    [401, true],
    [403, true],
    [503, undefined],
    [null, undefined],
  ])("notes a storage's %s answer as refused access: %s", async (status, refused) => {
    const good = new FakeBackend("good");
    const bad = new FakeBackend("bad");
    bad.putFile = async (key) => {
      throw new AppError("backup.destination_request_failed", {
        operation: "put",
        key,
        status,
        name: "AnswerRefused",
      });
    };
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    const schedule = createBackupSchedule({
      ...deps([good, bad]),
      schedule: { kind: "interval", ms: 60_000 },
      jitterSeed: "n",
      readClock: vi.fn(),
      outcomes,
    });
    await schedule.start("manual", new AbortController().signal);
    const at = "2026-09-05T00:00:00.000Z";
    expect(outcomes).toEqual({
      failed: new Map([["bad", refused ? { at, refused } : { at }]]),
      stored: new Map([["good", at]]),
    });
  });

  const cloudClock = { timeZone: "Europe/Madrid", dayCutover: "04:00", cutoverChanges: [] };

  it("shares one staged copy with both box-key destinations and the Cloud target", async () => {
    const local = new FakeBackend("local");
    const bucket = new FakeBackend("bucket");
    const archive = archiveSpy();
    const store = vi.fn<CloudArchiveTarget["store"]>(async (input) => {
      const chunks = [];
      for await (const chunk of input.entries()) chunks.push(chunk);
      const packed = Buffer.concat(chunks);
      expect(input.plaintextBytes).toBe(packed.length);
      expect(input.clock).toEqual(cloudClock);
      expect(input.modules).toEqual({ core: 3 });
      expect(unpackArchive(packed).find((entry) => entry.name === "db.dump")?.bytes).toEqual(
        Buffer.from("DUMP-BYTES"),
      );
      return { stored: true, errorCode: null };
    });
    const onDestinationResult = vi.fn();
    await runOnce({
      ...deps([local, bucket]),
      archive,
      cloud: {
        target: { id: "cloud", roomNeeded: async () => 0, store },
        readClock: async () => cloudClock,
      },
      onDestinationResult,
    });
    expect(archive).toHaveBeenCalledTimes(1);
    expect(local.objects.get(keyIn(local))).toEqual(bucket.objects.get(keyIn(bucket)));
    expect(store).toHaveBeenCalledTimes(1);
    expect(onDestinationResult).toHaveBeenCalledWith({
      id: "cloud",
      stored: true,
      uploadErrorCode: null,
      pruneErrorCode: null,
    });
  });

  it("checks space for new and waiting Cloud files after storing locally", async () => {
    const archive = archiveSpy();
    const roomNeeded = vi.fn(async (estimate: number) => estimate + 49 + 200);
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    const local = new FakeBackend("local");
    const onDestinationResult = vi.fn();
    await runOnce({
      ...deps([local]),
      onDestinationResult,
      archive,
      outcomes,
      stagingEstimateBytes: async () => 100,
      spaceFloorBytes: 0,
      spaceAimBytes: 0,
      statfs: async () => ({ bavail: 548, frsize: 1 }),
      cloud: {
        target: { id: "cloud", roomNeeded, store: vi.fn() },
        readClock: async () => cloudClock,
      },
    });
    expect(roomNeeded).toHaveBeenCalledOnce();
    expect(archive).toHaveBeenCalledOnce();
    expect(local.objects.size).toBe(1);
    expect(outcomes.runStopped).toBeUndefined();
    expect(onDestinationResult).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "cloud",
        stored: false,
        uploadErrorCode: "backup.staging_space_low",
      }),
    );
  });

  it("waits for the node copy when the backup manifest fails", async () => {
    let startedCopy!: () => void;
    const copying = new Promise<void>((resolve) => {
      startedCopy = resolve;
    });
    let finishCopy!: () => void;
    const copyCanFinish = new Promise<void>((resolve) => {
      finishCopy = resolve;
    });
    const failure = new Error("manifest refused");
    const attempt = runOnce({
      ...deps([]),
      buildManifest: async () => {
        await copying;
        throw failure;
      },
      node: {
        archiveTo: async (path: string) => {
          startedCopy();
          await copyCanFinish;
          await writeFile(path, "NODE");
        },
      } as NodeDatabase,
    });
    const completed = vi.fn();
    void attempt.catch(completed);
    try {
      await copying;
      // Both rejection and the caller's observer run before this macrotask if collection is skipped.
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(completed).not.toHaveBeenCalled();
    } finally {
      finishCopy();
      await expect(attempt).rejects.toBe(failure);
    }
    expect(await readdir(join(stateDir, "scratch"))).toEqual([]);
  });

  it("releases the staging turn before Cloud uses the private copy", async () => {
    const turn = createStagingTurn();
    const archive = vi.fn(async (path: string) => {
      expect(turn.backupRunning()).toBe(true);
      await writeFile(path, "DUMP-BYTES");
    });
    const store = vi.fn<CloudArchiveTarget["store"]>(async (input) => {
      const freed = await turn.ifNoBackup(async () => readdir(staging));
      expect(freed).toEqual({ ran: true, value: [] });
      const chunks = [];
      for await (const chunk of input.entries()) chunks.push(chunk);
      expect(
        unpackArchive(Buffer.concat(chunks)).find((entry) => entry.name === "db.dump")?.bytes,
      ).toEqual(Buffer.from("DUMP-BYTES"));
      return { stored: true, errorCode: null };
    });
    const onDestinationResult = vi.fn();
    const schedule = createBackupSchedule({
      ...deps([]),
      archive,
      stagingTurn: turn,
      schedule: { kind: "interval", ms: 3_600_000 },
      readClock: async () => cloudClock,
      jitterSeed: "box",
      cloud: {
        target: { id: "cloud", roomNeeded: async () => 0, store },
        readClock: async () => cloudClock,
      },
      onDestinationResult,
    });
    await schedule.pass(new Date("2026-09-05T00:00:00Z"), new AbortController().signal);
    expect(onDestinationResult).toHaveBeenCalledWith({
      id: "cloud",
      stored: true,
      uploadErrorCode: null,
      pruneErrorCode: null,
    });
    expect(dirname(dirname(archive.mock.calls[0]![0]))).toBe(join(stateDir, "scratch"));
    expect(await readdir(join(stateDir, "scratch"))).toEqual([]);
  });

  it("checks room again before packing when the staged copy outgrows its estimate", async () => {
    const store = vi.fn(async () => ({ stored: true, errorCode: null }));
    const onDestinationResult = vi.fn();
    const statfs = vi.fn(async () => ({ bavail: 100, frsize: 1 }));
    await runOnce({
      ...deps([]),
      stagingEstimateBytes: async () => 1,
      spaceFloorBytes: 0,
      spaceAimBytes: 0,
      statfs,
      cloud: {
        target: { id: "cloud", roomNeeded: async (size) => size, store },
        readClock: async () => cloudClock,
      },
      onDestinationResult,
    });
    expect(store).not.toHaveBeenCalled();
    expect(onDestinationResult).toHaveBeenCalledWith({
      id: "cloud",
      stored: false,
      uploadErrorCode: "backup.staging_space_low",
      pruneErrorCode: null,
    });
  });

  it("asks for room for the packed Cloud copy, its key entry included", async () => {
    const roomNeeded = vi.fn(async () => 0);
    let packed = 0;
    await runOnce({
      ...deps([]),
      stagingEstimateBytes: async () => 1,
      spaceFloorBytes: 0,
      spaceAimBytes: 0,
      statfs: async () => ({ bavail: 1_000_000, frsize: 1 }),
      cloud: {
        target: {
          id: "cloud",
          roomNeeded,
          store: async (input) => {
            for await (const chunk of input.entries()) packed += chunk.length;
            return { stored: true, errorCode: null };
          },
        },
        readClock: async () => cloudClock,
      },
    });
    expect(packed).toBeGreaterThan(0);
    expect(roomNeeded).toHaveBeenLastCalledWith(packed);
  });

  it("reports a Cloud failure, not a stopped run, when the Cloud copy's key entry cannot be made", async () => {
    const keyEntry = vi.spyOn(archiveEntries, "cloudCopyKeyEntry").mockImplementationOnce(() => {
      throw new Error("no key entry");
    });
    onTestFinished(() => keyEntry.mockRestore());
    const box = new FakeBackend("box");
    const store = vi.fn(async () => ({ stored: true, errorCode: null }));
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    const onDestinationResult = vi.fn();
    const run = runOnce({
      ...deps([box]),
      cloud: {
        target: { id: "cloud", roomNeeded: async () => 0, store },
        readClock: async () => cloudClock,
      },
      outcomes,
      onDestinationResult,
    });
    await expect(run).resolves.toBeUndefined();
    expect(keyEntry).toHaveBeenCalledOnce();
    expect(entriesOf(box).get("db.dump")!.toString()).toBe("DUMP-BYTES");
    expect(outcomes.runStopped).toBeUndefined();
    expect([...outcomes.failed.keys()]).toEqual(["cloud"]);
    expect(onDestinationResult).toHaveBeenLastCalledWith({
      id: "cloud",
      stored: false,
      uploadErrorCode: "unknown",
      pruneErrorCode: null,
    });
    expect(store).not.toHaveBeenCalled();
    expect(await readdir(join(stateDir, "scratch"))).toEqual([]);
  });

  it("stores the local backup and reports the refused Cloud destination on every run", async () => {
    const dir = join(stateDir, "local-backups");
    const local = new LocalFsBackend("local", dir);
    const onDestinationResult = vi.fn();
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    const statfs = vi.fn(async () => ({ bavail: 1_000_000, frsize: 1 }));
    statfs.mockResolvedValueOnce({ bavail: 300, frsize: 1 });
    const input = {
      ...deps([local]),
      cloud: {
        target: createCloudArchiveTarget({
          stateDir,
          connection: undefined,
          sourceNodeId: BACKUP_NODE_ID,
          isPrimary: () => true,
          upload: vi.fn(),
        }),
        readClock: async () => cloudClock,
      },
      stagingEstimateBytes: async () => 100,
      spaceFloorBytes: 0,
      spaceAimBytes: 0,
      statfs,
      outcomes,
      onDestinationResult,
    };
    await runOnce(input);
    expect(await readdir(dir)).toHaveLength(1);
    await runOnce(input);
    expect(await readdir(dir)).toHaveLength(2);
    expect(onDestinationResult.mock.calls.filter(([result]) => result.id === "cloud")).toEqual(
      Array(2).fill([
        {
          id: "cloud",
          stored: false,
          uploadErrorCode: "cloud.unavailable",
          pruneErrorCode: null,
        },
      ]),
    );
    expect(outcomes.failed.has("cloud")).toBe(true);
  });

  it.each([true, false])(
    "waits for the live copy at startup for at most an hour (opens %s)",
    async (opens) => {
      const local = new FakeBackend("local");
      const base = deps([local]);
      let elapsed = 0;
      let live: boolean | undefined;
      const store = vi.fn(async () => ({ stored: true, errorCode: null }));
      const schedule = createBackupSchedule({
        ...base,
        steadyNow: () => elapsed,
        schedule: { kind: "interval", ms: 3600000 },
        jitterSeed: BACKUP_NODE_ID,
        readClock: async () => cloudClock,
        cloud: {
          liveCopy: () => live,
          readClock: async () => cloudClock,
          target: {
            id: "cloud",
            store,
            roomNeeded: async () => 0,
            readCaptureState: async () => ({
              storedAt: base.now().getTime() - 86400000,
              pending: false,
              weeklyVenueId: "venue",
            }),
          },
        },
      });
      const pass = () => schedule.pass(new Date(base.now().getTime() + elapsed), base.signal);
      await pass();
      expect(local.objects.size).toBe(0);
      elapsed = opens ? 1000 : 3599999;
      if (opens) live = true;
      else {
        await pass();
        expect(local.objects.size).toBe(0);
        elapsed++;
      }
      await pass();
      expect(local.objects.size).toBe(1);
      expect(store).toHaveBeenCalledTimes(opens ? 0 : 1);
    },
  );

  it("keeps local delivery independent of weekly Cloud on restart and settings save", async () => {
    const local = new FakeBackend("local");
    const store = vi.fn(async () => ({ stored: true, errorCode: null }));
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    let live = true;
    const checkWeekly = vi.fn(async () => false);
    const base = deps([local]);
    const archive = vi.fn(base.archive);
    const saved = {
      storedAt: Date.parse("2026-09-04T00:00Z"),
      pending: false,
      weeklyVenueId: "venue",
      pendingAt: undefined as number | undefined,
    };
    const readCaptureState = vi.fn(async (): Promise<typeof saved | null> => saved);
    const reconcile = vi.fn(async () => {
      saved.pending = false;
      return { stored: true, errorCode: null };
    });
    const stagingTurn = createStagingTurn();
    const restart = (backends: StorageBackend[], resumeCloudDeadline = true) =>
      createBackupSchedule({
        ...base,
        archive,
        stagingTurn,
        backends,
        outcomes,
        resumeCloudDeadline,
        schedule: { kind: "interval", ms: 3600000 },
        jitterSeed: BACKUP_NODE_ID,
        readClock: async () => cloudClock,
        cloud: {
          liveCopy: () => live,
          readClock: async () => cloudClock,
          target: {
            id: "cloud",
            roomNeeded: async () => 0,
            store,
            checkWeekly,
            reconcile,
            readCaptureState,
          },
        },
      });
    const pass = (backends: StorageBackend[], resume = true) =>
      restart(backends, resume).pass(base.now(), base.signal);
    await pass([]);
    expect(archive).not.toHaveBeenCalled();
    readCaptureState.mockResolvedValueOnce(null);
    await pass([], false);
    expect(archive).not.toHaveBeenCalled();
    saved.pending = true;
    saved.pendingAt = base.now().getTime() - 3_600_000;
    await pass([]);
    await pass([], false);
    expect(reconcile).not.toHaveBeenCalled();
    saved.pendingAt -= 2 * 3_600_000;
    reconcile.mockImplementationOnce(async () => {
      saved.pendingAt = base.now().getTime();
      throw Error("offline");
    });
    await pass([]);
    await pass([], false);
    expect(reconcile).toHaveBeenCalledOnce();
    base.now = () => new Date("2026-09-06T00:00:00Z");
    reconcile.mockClear();
    outcomes.failed.set("cloud", { at: base.now().toISOString() });
    await pass([]);
    expect(reconcile).toHaveBeenCalledOnce();
    expect(archive).not.toHaveBeenCalled();
    saved.pending = true;
    reconcile.mockClear();
    const waiting = new FakeBackend("local");
    let delivered = 0;
    let stagingDuringRetry;
    reconcile.mockImplementationOnce(async () => {
      stagingDuringRetry = stagingTurn.backupRunning();
      delivered = waiting.objects.size;
      saved.pending = false;
      return { stored: true, errorCode: null };
    });
    await pass([waiting]);
    expect(reconcile).toHaveBeenCalledOnce();
    expect(delivered).toBe(1);
    expect.soft(stagingDuringRetry).toBe(false);
    saved.pending = true;
    archive.mockRejectedValueOnce(Error("no space"));
    await pass([waiting]);
    expect(reconcile).toHaveBeenCalledTimes(2);
    archive.mockClear();
    readCaptureState.mockRejectedValueOnce(Error("state unreadable"));
    await pass([], false);
    expect(outcomes.failed.has("cloud")).toBe(true);
    expect(archive).not.toHaveBeenCalled();
    readCaptureState.mockRejectedValueOnce(Error("state unreadable"));
    const independent = new FakeBackend("local");
    await pass([independent], false);
    expect(independent.objects.size).toBe(1);
    await pass([local], false);
    expect(local.objects.size).toBe(1);
    expect(outcomes.failed.has("cloud")).toBe(false);
    expect(store).not.toHaveBeenCalled();
    await restart([]).start("manual", base.signal);
    expect(store).toHaveBeenCalledTimes(1);
    live = false;
    checkWeekly.mockClear();
    await pass([]);
    expect(checkWeekly).toHaveBeenCalledOnce();
    expect(store).toHaveBeenCalledTimes(2);
    live = true;
    for (const id of ["stream", "spare"]) {
      outcomes.failed.set(id, { at: base.now().toISOString() });
      await pass([]);
      outcomes.failed.clear();
    }
    expect(store).toHaveBeenCalledTimes(4);
    saved.storedAt = Date.parse("2026-08-30T00:00Z");
    await pass([]);
    expect(store).toHaveBeenCalledTimes(5);
    saved.storedAt = Date.parse("2026-09-04T00:00Z");
    checkWeekly.mockResolvedValueOnce(true);
    await pass([], false);
    expect(store).toHaveBeenCalledTimes(6);
  });

  it("keeps the original interval after restart with Cloud and a local destination", async () => {
    const storedAt = Date.parse(FIXED_MANIFEST.createdAt);
    const interval = 86_400_000;
    const due = new Date(storedAt + interval);
    let now = new Date(storedAt + 3_600_000);
    let steady = 0;
    const local = new FakeBackend("local");
    const store = vi.fn(async () => ({ stored: true, errorCode: null }));
    const schedule = createBackupSchedule({
      ...deps([local]),
      schedule: { kind: "interval", ms: interval },
      jitterSeed: BACKUP_NODE_ID,
      readClock: async () => cloudClock,
      cloud: {
        target: {
          id: "cloud",
          roomNeeded: async () => 0,
          store,
          readCaptureState: async () => ({ storedAt, pending: false }),
        },
        readClock: async () => cloudClock,
      },
      now: () => now,
      steadyNow: () => steady,
    });
    const signal = new AbortController().signal;
    expect(await schedule.pass(now, signal)).toEqual({
      nextDueAt: due,
      waitMs: interval - 3_600_000,
    });
    expect(local.objects.size).toBe(0);
    expect(store).not.toHaveBeenCalled();
    steady += due.getTime() - now.getTime();
    now = due;
    expect(await schedule.pass(due, signal)).toEqual({
      nextDueAt: new Date(due.getTime() + interval),
      waitMs: interval,
    });
    expect(local.objects.size).toBe(1);
    expect(store).toHaveBeenCalledTimes(1);
  });

  it("defers a nightly copy during a slow Cloud upload and runs it once the upload finishes", async () => {
    const day = 86_400_000;
    const start = Date.parse(FIXED_MANIFEST.createdAt);
    let elapsed = day - 60_000;
    const now = () => new Date(start + elapsed);
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => (release = resolve));
    const copies: string[] = [];
    const schedule = createBackupSchedule({
      ...deps([]),
      now,
      steadyNow: () => elapsed,
      schedule: { kind: "interval", ms: day },
      jitterSeed: BACKUP_NODE_ID,
      readClock: async () => cloudClock,
      cloud: {
        readClock: async () => cloudClock,
        target: {
          id: "cloud",
          roomNeeded: async () => 0,
          readCaptureState: async () => ({ storedAt: start, pending: false }),
          async store(input) {
            copies.push(input.at.toISOString());
            await waiting;
            return { stored: true, errorCode: null };
          },
        },
      },
    });
    const signal = new AbortController().signal;
    const pass = () => schedule.pass(now(), signal);
    expect((await pass()).nextDueAt).toEqual(new Date(start + day));
    const manual = schedule.start("manual", signal);
    try {
      await vi.waitFor(() => expect(copies).toHaveLength(1), { timeout: 10_000 });
      elapsed = day;
      expect((await pass()).nextDueAt).toEqual(new Date(start + day + 60_000));
    } finally {
      release();
      await manual;
    }
    elapsed += 60_000;
    expect((await pass()).nextDueAt).toEqual(new Date(start + elapsed + day));
    expect(copies).toEqual(["2026-09-05T23:59:00.000Z", "2026-09-06T00:01:00.000Z"]);
  });

  it("takes the resumed Cloud deadline after its remaining steady time when the clock steps back 400 days", async () => {
    const storedAt = Date.parse(FIXED_MANIFEST.createdAt);
    const interval = 86_400_000;
    let now = new Date(storedAt + 3_600_000);
    let steady = 0;
    const local = new FakeBackend("local");
    const store = vi.fn(async () => ({ stored: true, errorCode: null }));
    const shown: Array<number | null> = [];
    const schedule = createBackupSchedule({
      ...deps([local]),
      schedule: { kind: "interval", ms: interval },
      jitterSeed: BACKUP_NODE_ID,
      readClock: async () => cloudClock,
      cloud: {
        target: {
          id: "cloud",
          roomNeeded: async () => 0,
          store,
          readCaptureState: async () => ({ storedAt, pending: false }),
        },
        readClock: async () => cloudClock,
      },
      now: () => now,
      steadyNow: () => steady,
      onScheduled: (at) => shown.push(at),
    });
    const signal = new AbortController().signal;
    expect(await schedule.pass(now, signal)).toEqual({
      nextDueAt: new Date(storedAt + interval),
      waitMs: interval - 3_600_000,
    });
    steady += interval - 3_600_000 - 1;
    now = new Date(storedAt + interval - 1 - 400 * interval);
    expect(await schedule.pass(now, signal)).toEqual({
      nextDueAt: new Date(now.getTime() + 1),
      waitMs: 1,
    });
    expect(local.objects.size).toBe(0);
    steady += 1;
    now = new Date(now.getTime() + 1);
    expect(await schedule.pass(now, signal)).toEqual({
      nextDueAt: new Date(now.getTime() + interval),
      waitMs: interval,
    });
    expect(local.objects.size).toBe(1);
    expect(shown).toEqual([
      storedAt + interval,
      storedAt + interval - 400 * interval,
      null,
      now.getTime() + interval,
    ]);
  });

  it("takes the resumed Cloud deadline on time when reading the saved copy takes 30 seconds", async () => {
    const storedAt = Date.parse(FIXED_MANIFEST.createdAt);
    const interval = 86_400_000;
    const due = storedAt + interval;
    let now = new Date(storedAt + 3_600_000);
    let steady = 0;
    const local = new FakeBackend("local");
    const shown: Array<number | null> = [];
    const schedule = createBackupSchedule({
      ...deps([local]),
      schedule: { kind: "interval", ms: interval },
      jitterSeed: BACKUP_NODE_ID,
      readClock: async () => cloudClock,
      cloud: {
        target: {
          id: "cloud",
          roomNeeded: async () => 0,
          store: async () => ({ stored: true, errorCode: null }),
          readCaptureState: async () => {
            now = new Date(now.getTime() + 30_000);
            steady += 30_000;
            return { storedAt, pending: false };
          },
        },
        readClock: async () => cloudClock,
      },
      now: () => now,
      steadyNow: () => steady,
      onScheduled: (at) => shown.push(at),
    });
    const signal = new AbortController().signal;
    expect((await schedule.pass(now, signal)).nextDueAt).toEqual(new Date(due));
    steady += due - now.getTime();
    now = new Date(due);
    expect((await schedule.pass(now, signal)).nextDueAt).toEqual(new Date(due + interval));
    expect(local.objects.size).toBe(1);
    expect(shown).toEqual([due, null, due + interval]);
  });

  it("stores a Cloud-only backup without encrypting under the box key", async () => {
    const store = vi.fn<CloudArchiveTarget["store"]>(async () => {
      expect((await readdir(staging)).filter((name) => name.startsWith("backup-encrypt-"))).toEqual(
        [],
      );
      return { stored: true, errorCode: null };
    });
    await runOnce({
      ...deps([]),
      cloud: {
        target: { id: "cloud", roomNeeded: async () => 0, store },
        readClock: async () => cloudClock,
      },
    });
    expect(store).toHaveBeenCalledTimes(1);
  });

  it("prunes each backend to retain", async () => {
    const a = new FakeBackend("a");
    for (const d of ["2026-09-03T00:00:00Z", "2026-09-04T00:00:00Z"])
      a.objects.set(backupArchiveKey(new Date(d), { nodeId: BACKUP_NODE_ID }), Buffer.from("old"));
    await runOnce({ ...deps([a]), retain: 1 });
    expect(a.objects.size).toBe(1);
    keyIn(a);
  });

  it("chmods the staged plaintext copy to 0600 before it is read/encrypted", async () => {
    // Observed from inside `put`, where the staged file still exists. The injected archive writes
    // 0o644, so a missing chmod fails this.
    const staged = join(staging, "waitron-20260905T000000Z.dump");
    let observedMode = -1;
    const probe: StorageBackend = {
      id: "probe",
      async put() {
        observedMode = (await stat(staged)).mode & 0o777;
      },
      async putFile(key, path, call) {
        await this.put(key, await readFile(path), call);
      },
      async getFile(key, path, call) {
        await writeFile(path, await this.get(key, call));
      },
      async get() {
        return Buffer.alloc(0);
      },
      async list() {
        return [];
      },
      async delete() {},
      async deleteMany() {},
      close() {},
    };
    await runOnce({
      ...deps([probe]),
      archive: async (outFile: string) => {
        await writeFile(outFile, "DUMP-BYTES", { mode: 0o644 });
      },
    });
    expect(observedMode).toBe(0o600);
  });

  it("leaves no staging file behind", async () => {
    const a = new FakeBackend("a");
    await runOnce(deps([a]));
    expect(await readdir(staging)).toEqual([]);
  });

  it("takes the node copy outside staging and leaves nothing behind", async () => {
    const copies: string[] = [];
    const node = {
      archiveTo: async (path: string) => {
        copies.push(path);
        await writeFile(path, "NODE");
      },
    } as unknown as NodeDatabase;
    await runOnce({ ...deps([new FakeBackend("a")]), node });
    expect(copies).toHaveLength(1);
    expect(copies[0]!.startsWith(staging)).toBe(false);
    expect(await stat(dirname(copies[0]!)).catch(() => null)).toBeNull();
  });
});

describe("createBackupSchedule (passes driven with injected archive + sleep)", () => {
  let staging: string;
  let stateDir: string;
  beforeEach(async () => {
    staging = await mkdtemp(join(tmpdir(), "backup-loop-staging-"));
    stateDir = await makeStateDir();
  });
  afterEach(async () => {
    for (const d of [staging, stateDir])
      if (d !== undefined) await rm(d, { recursive: true, force: true });
  });

  type LoopOverrides = Partial<BackupSweepDeps> & Pick<BackupSweepDeps, "signal" | "sleep" | "log">;
  // Unless a test brings its own steady clock, each fake sleep moves it on by the time slept.
  const loopDeps = (backend: StorageBackend, overrides: LoopOverrides): BackupSweepDeps => {
    let steady = 0;
    return {
      nodeId: BACKUP_NODE_ID,
      backends: [backend],
      db: suite.db,
      node: NODE_COPY,
      modules: ALL_MODULES,
      environment: "preproduction",
      resolvers: {},
      stateDir,
      buildManifest: fixedManifest,
      backupKey: HELD_BACKUP_FRAME,
      stagingDir: staging,
      schedule: { kind: "interval", ms: 10 },
      retain: 7,
      retainDays: 30,
      destinationTimeoutMs: 60_000,
      jitterSeed: "loop-node",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      archive: async (outFile: string) => {
        await writeFile(outFile, "DUMP-BYTES");
      },
      steadyNow: () => steady,
      ...overrides,
      sleep:
        overrides.steadyNow === undefined
          ? async (ms, signal) => {
              steady += Math.max(0, ms);
              await overrides.sleep(ms, signal);
            }
          : overrides.sleep,
    };
  };

  it("dumps once, fans to the backend, logs backup.destination_completed, then exits on abort", async () => {
    const controller = new AbortController();
    const backend = new FakeBackend("only");
    const logged: Array<[string, string]> = [];

    await driveSchedule(
      loopDeps(backend, {
        signal: controller.signal,
        log: (level, event) => logged.push([level, event]),
        archive: async (outFile) => {
          await writeFile(outFile, "DUMP-BYTES");
        },
        now: () => new Date("2026-09-05T00:00:00Z"),
        sleep: async () => {
          controller.abort();
        },
      }),
    );

    expect(backend.objects.size).toBe(1);
    expect(logged).toContainEqual(["info", "backup.destination_completed"]);
  });

  it("logs backup.failed and keeps looping when the dump throws, then exits cleanly", async () => {
    const controller = new AbortController();
    const backend = new FakeBackend("only");
    const logged: Array<[string, string]> = [];
    let dumpCalls = 0;
    let ticks = 0;

    // `sleep` advances this clock by the chunk it is handed, so the next tick fires.
    let nowMs = Date.parse("2026-09-05T00:00:00Z");
    await driveSchedule(
      loopDeps(backend, {
        signal: controller.signal,
        log: (level, event) => logged.push([level, event]),
        now: () => new Date(nowMs),
        archive: async () => {
          dumpCalls += 1;
          throw new Error("the archive copy exploded");
        },
        sleep: async (chunk: number) => {
          ticks += 1;
          nowMs += chunk;
          if (ticks >= 2) controller.abort();
        },
      }),
    );

    expect(logged).toContainEqual(["warn", "backup.failed"]);
    expect(dumpCalls).toBeGreaterThanOrEqual(2);
  });

  it("passes the AppError code through backup.failed's errorCode field", async () => {
    const controller = new AbortController();
    const backend = new FakeBackend("only");
    const logged: Array<[string, string, Record<string, unknown> | undefined]> = [];

    await driveSchedule(
      loopDeps(backend, {
        signal: controller.signal,
        log: (level, event, fields) => logged.push([level, event, fields]),
        archive: async () => {
          throw new Error("plain error, not an AppError");
        },
        sleep: async () => {
          controller.abort();
        },
      }),
    );

    const failure = logged.find(([, event]) => event === "backup.failed");
    expect(failure).toBeDefined();
    // Never the raw message.
    expect(failure![2]).toMatchObject({ errorCode: "unknown" });
  });

  it("checks abort again after the tick and never sleeps when it aborted mid-tick", async () => {
    const controller = new AbortController();
    // Aborts once the archive is stored, since an abort before then stops the store.
    const backend = new (class extends FakeBackend {
      override async put(key: string, bytes: Uint8Array) {
        await super.put(key, bytes);
        controller.abort();
      }
    })("only");
    const sleep = vi.fn();

    await driveSchedule(
      loopDeps(backend, {
        signal: controller.signal,
        log: vi.fn(),
        sleep,
      }),
    );

    expect(backend.objects.size).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("a tick that THROWS while aborted is a cancellation, not a backup.failed", async () => {
    // Otherwise every routine shutdown mid-copy would log a false failure.
    const controller = new AbortController();
    const backend = new FakeBackend("only");
    const log = vi.fn();

    await driveSchedule(
      loopDeps(backend, {
        signal: controller.signal,
        log,
        archive: async () => {
          controller.abort();
          throw new Error("the archive copy was interrupted by shutdown");
        },
        sleep: vi.fn(),
      }),
    );

    expect(log).not.toHaveBeenCalledWith("warn", "backup.failed", expect.anything());
  });

  it("an already-aborted signal ends the loop without a dump or a backup.failed", async () => {
    const backend = new FakeBackend("only");
    const log = vi.fn();
    const archive = vi.fn(async (outFile: string) => {
      await writeFile(outFile, "DUMP-BYTES");
    });

    await driveSchedule(
      loopDeps(backend, { signal: AbortSignal.abort(), log, sleep: vi.fn(), archive }),
    );

    expect(archive).not.toHaveBeenCalled();
    expect(backend.objects.size).toBe(0);
    expect(log).not.toHaveBeenCalledWith("warn", "backup.failed", expect.anything());
  });

  it("takes one dump immediately on start, then waits for the next fire", async () => {
    const controller = new AbortController();
    const backend = new FakeBackend("only");
    const archive = vi.fn(async (outFile: string) => {
      await writeFile(outFile, "DUMP-BYTES");
    });

    await driveSchedule(
      loopDeps(backend, {
        signal: controller.signal,
        log: vi.fn(),
        now: () => new Date("2026-09-05T00:00:00Z"),
        archive,
        sleep: async () => {
          expect(archive).toHaveBeenCalledTimes(1);
          controller.abort();
        },
      }),
    );

    expect(archive).toHaveBeenCalledTimes(1);
    expect(backend.objects.size).toBe(1);
  });

  it("a transient readClock rejection does not kill the sweep; it retries and a later tick runs", async () => {
    const controller = new AbortController();
    const backend = new FakeBackend("only");
    const logged: Array<[string, string]> = [];
    let clockCalls = 0;
    let dumpCalls = 0;
    let nowMs = Date.parse("2026-09-05T00:00:00Z");

    await driveSchedule(
      loopDeps(backend, {
        signal: controller.signal,
        schedule: { kind: "wall-clock", days: "daily", at: { hour: 3, minute: 0 } },
        log: (level, event) => logged.push([level, event]),
        now: () => new Date(nowMs),
        readClock: async () => {
          clockCalls += 1;
          if (clockCalls === 1) throw new Error("clock read failed");
          return { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
        },
        archive: async (outFile) => {
          dumpCalls += 1;
          await writeFile(outFile, "DUMP-BYTES");
        },
        sleep: async (chunk: number) => {
          nowMs += chunk;
          if (dumpCalls >= 2) controller.abort();
        },
      }),
    );

    expect(logged).toContainEqual(["warn", "backup.schedule_failed"]);
    expect(dumpCalls).toBeGreaterThanOrEqual(2);
    expect(clockCalls).toBeGreaterThanOrEqual(2);
  });

  it("reports an interval pass's remaining wait in steady time, whatever the wall clock reads", async () => {
    const HOUR = 3_600_000;
    const DAY = 24 * HOUR;
    const start = Date.parse("2026-11-03T12:00:00Z");
    let now = new Date(start);
    let steady = 0;
    const schedule = createBackupSchedule(
      loopDeps(new FakeBackend("only"), {
        signal: new AbortController().signal,
        schedule: { kind: "interval", ms: DAY },
        log: vi.fn(),
        now: () => now,
        steadyNow: () => steady,
        sleep: vi.fn(),
      }),
    );
    const signal = new AbortController().signal;
    expect(await schedule.pass(now, signal)).toEqual({
      nextDueAt: new Date(start + DAY),
      waitMs: DAY,
    });
    steady += HOUR;
    now = new Date(start - 400 * DAY);
    expect(await schedule.pass(now, signal)).toEqual({
      nextDueAt: new Date(now.getTime() + DAY - HOUR),
      waitMs: DAY - HOUR,
    });
  });

  it("rejects the pass, logging no schedule failure, when telling the next calendar deadline throws", async () => {
    const backend = new FakeBackend("only");
    const logged: string[] = [];
    const now = new Date("2026-09-05T00:00:00Z");
    const schedule = createBackupSchedule(
      loopDeps(backend, {
        signal: new AbortController().signal,
        schedule: { kind: "wall-clock", days: "daily", at: { hour: 3, minute: 0 } },
        log: (_level, event) => logged.push(event),
        now: () => now,
        sleep: vi.fn(),
        onScheduled: (at) => {
          if (at !== null) throw new Error("notify failed");
        },
      }),
    );
    await expect(schedule.pass(now, new AbortController().signal)).rejects.toThrow("notify failed");
    expect(backend.objects.size).toBe(1);
    expect(logged).not.toContain("backup.schedule_failed");
  });

  it("ends quietly when a clock read fails because the sweep is being stopped", async () => {
    const controller = new AbortController();
    const backend = new FakeBackend("only");
    const logged: Array<[string, string]> = [];
    let sleeps = 0;

    await driveSchedule(
      loopDeps(backend, {
        signal: controller.signal,
        schedule: { kind: "wall-clock", days: "daily", at: { hour: 3, minute: 0 } },
        log: (level, event) => logged.push([level, event]),
        now: () => new Date("2026-09-05T00:00:00Z"),
        readClock: async () => {
          controller.abort();
          throw new Error("clock read interrupted by shutdown");
        },
        archive: async (outFile) => {
          await writeFile(outFile, "DUMP-BYTES");
        },
        sleep: async () => {
          sleeps += 1;
        },
      }),
    );

    expect(backend.objects.size).toBe(1);
    expect(logged.filter(([, event]) => event === "backup.schedule_failed")).toEqual([]);
    expect(sleeps).toBe(0);
  });

  it("keeps an existing backup deadline through a zone change and uses the saved clock next cycle", async () => {
    const venue = await setupVenue(suite.db);
    const controller = new AbortController();
    const backend = new FakeBackend("clock-edit");
    let now = new Date("2026-10-06T00:00:00Z");
    let edited = false;
    const archivedAt: string[] = [];
    const sleeps: number[] = [];
    await driveSchedule(
      loopDeps(backend, {
        db: suite.db,
        node: suite.node,
        signal: controller.signal,
        log: vi.fn(),
        now: () => now,
        schedule: { kind: "wall-clock", days: "daily", at: "auto" },
        readClock: () => withTransaction(suite.db, (tx) => resolveVenueClock(tx, venue.cfg.nodeId)),
        archive: async (outFile) => {
          archivedAt.push(now.toISOString());
          await writeFile(outFile, "DUMP-BYTES");
        },
        sleep: async (ms) => {
          sleeps.push(ms);
          if (!edited) {
            await seedBusinessDay(suite.db, { timeZone: "Atlantic/Canary" });
            edited = true;
          }
          now = new Date(now.getTime() + ms);
          if (archivedAt.length === 3) controller.abort();
        },
      }),
    );
    expect(archivedAt).toEqual([
      "2026-10-06T00:00:00.000Z",
      "2026-10-06T03:36:00.000Z",
      "2026-10-06T04:36:00.000Z",
    ]);
    expect(sleeps.slice(0, 6)).toEqual([3600000, 3600000, 3600000, 2160000, 3600000, 3600000]);
    expect(backend.objects.size).toBe(3);
  });

  it("exposes its retained interval deadline until abort clears it", async () => {
    const controller = new AbortController();
    const observed: Array<number | null> = [];
    const instant = Date.parse("2026-10-06T00:00:00Z");
    await driveSchedule(
      loopDeps(new FakeBackend("preview"), {
        signal: controller.signal,
        log: vi.fn(),
        now: () => new Date(instant),
        onScheduled: (at) => observed.push(at),
        sleep: async () => {
          expect(observed.at(-1)).toBe(instant + 10);
          controller.abort();
        },
      }),
    );
    expect(observed).toEqual([null, instant + 10, null]);
  });

  it("waits to a wall-clock schedule's nextFireMs, reading the clock each cycle", async () => {
    const controller = new AbortController();
    const backend = new FakeBackend("only");
    let clockReads = 0;

    await driveSchedule(
      loopDeps(backend, {
        signal: controller.signal,
        log: vi.fn(),
        now: () => new Date("2026-09-05T00:00:00Z"),
        schedule: { kind: "wall-clock", days: "daily", at: { hour: 3, minute: 0 } },
        readClock: async () => {
          clockReads += 1;
          return { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
        },
        archive: async (outFile) => {
          await writeFile(outFile, "DUMP-BYTES");
        },
        sleep: async () => {
          controller.abort();
        },
      }),
    );

    expect(clockReads).toBe(1);
    expect(backend.objects.size).toBe(1);
  });
  it("takes an immediate archive after restart even before the last advertised deadline", async () => {
    const backend = new FakeBackend("restart");
    const archived: string[] = [];
    const advertised: Array<number | null> = [];
    for (const stamp of ["2026-11-03T12:00:00Z", "2026-11-03T12:00:01Z"]) {
      const controller = new AbortController();
      await driveSchedule(
        loopDeps(backend, {
          signal: controller.signal,
          now: () => new Date(stamp),
          log: vi.fn(),
          schedule: { kind: "wall-clock", days: "daily", at: "auto" },
          readClock: async () => ({
            timeZone: "Europe/Madrid",
            dayCutover: "05:00",
            cutoverChanges: [{ effectiveBusinessDay: "2026-11-04", dayCutover: "07:00" }],
          }),
          onScheduled: (at) => advertised.push(at),
          archive: async (path) => {
            archived.push(stamp);
            await writeFile(path, "DUMP-BYTES");
          },
          sleep: async () => {
            expect(advertised.at(-1)).toBe(Date.parse("2026-11-04T06:36:00Z"));
            controller.abort();
          },
        }),
      );
    }
    expect(archived).toEqual(["2026-11-03T12:00:00Z", "2026-11-03T12:00:01Z"]);
    expect(backend.objects.size).toBe(2);
  });

  it("keeps an advertised archive deadline through dated replace/cancel and recomputes from the next date", async () => {
    const controller = new AbortController();
    let abortAfterStore = false;
    const backend = new (class extends FakeBackend {
      override async put(key: string, bytes: Uint8Array) {
        await super.put(key, bytes);
        if (abortAfterStore) controller.abort();
      }
    })("dated");
    let now = new Date("2026-11-03T12:00:00Z");
    let changes = [{ effectiveBusinessDay: "2026-11-04", dayCutover: "07:00" }];
    const archived: string[] = [];
    const deadlines: Array<number | null> = [];
    let waits = 0;
    await driveSchedule(
      loopDeps(backend, {
        signal: controller.signal,
        now: () => now,
        log: vi.fn(),
        schedule: { kind: "wall-clock", days: "daily", at: "auto" },
        readClock: async () => ({
          timeZone: "Europe/Madrid",
          dayCutover: "05:00",
          cutoverChanges: changes,
        }),
        onScheduled: (at) => deadlines.push(at),
        archive: async (outFile) => {
          archived.push(now.toISOString());
          await writeFile(outFile, "DUMP-BYTES");
          if (archived.length === 3) abortAfterStore = true;
        },
        sleep: async (ms) => {
          waits++;
          if (waits === 1) changes = [{ effectiveBusinessDay: "2026-11-04", dayCutover: "03:00" }];
          if (waits === 2) changes = [];
          if (waits === 3) changes = [{ effectiveBusinessDay: "2026-11-04", dayCutover: "03:00" }];
          expect(deadlines.at(-1)).toBe(
            Date.parse(archived.length === 1 ? "2026-11-04T06:36:00Z" : "2026-11-05T02:36:00Z"),
          );
          now = new Date(now.getTime() + ms);
        },
      }),
    );
    expect(archived).toEqual([
      "2026-11-03T12:00:00.000Z",
      "2026-11-04T06:36:00.000Z",
      "2026-11-05T02:36:00.000Z",
    ]);
    expect(backend.objects.size).toBe(3);
  });

  describe("a step back of the box's clock during the wait", () => {
    const HOUR = 3600000;
    const DAY = 24 * HOUR;

    // Steps the clock back by `stepMs` at the first wait, which takes no time, then moves it on by
    // each wait; stops at the second archive, or after three days of waiting.
    async function archivesAfterStep(schedule: BackupSchedule, start: string, stepMs: number) {
      const controller = new AbortController();
      let now = Date.parse(start);
      let steady = 0;
      const archived: number[] = [];
      const deadlines: Array<number | null> = [];
      let waited = 0;
      await driveSchedule(
        loopDeps(new FakeBackend("step"), {
          signal: controller.signal,
          now: () => new Date(now),
          log: vi.fn(),
          schedule,
          readClock: async () => ({
            timeZone: "Europe/Madrid",
            dayCutover: "05:00",
            cutoverChanges: [],
          }),
          onScheduled: (at) => deadlines.push(at),
          steadyNow: () => steady,
          archive: async (outFile) => {
            archived.push(now);
            await writeFile(outFile, "DUMP-BYTES");
            if (archived.length === 2) controller.abort();
          },
          sleep: async (ms) => {
            if (waited === 0) now -= stepMs;
            else {
              now += ms;
              steady += ms;
            }
            waited += ms;
            if (waited > 3 * DAY) controller.abort();
          },
        }),
      );
      return {
        archived,
        deadlines: deadlines.filter((at) => at !== null),
        stepped: Date.parse(start) - stepMs,
      };
    }

    it("takes the next archive one interval after a step back 400 days", async () => {
      const { archived, stepped } = await archivesAfterStep(
        { kind: "interval", ms: DAY },
        "2026-11-03T12:00:00Z",
        400 * DAY,
      );
      expect(archived).toHaveLength(2);
      expect(archived[1]).toBe(stepped + DAY);
    });

    it("takes the next archive at the next 03:00 after a step back 400 days", async () => {
      const { archived } = await archivesAfterStep(
        { kind: "wall-clock", days: "daily", at: { hour: 3, minute: 0 } },
        "2026-11-03T12:00:00Z",
        400 * DAY,
      );
      expect(archived.map((at) => new Date(at).toISOString())).toEqual([
        "2026-11-03T12:00:00.000Z",
        "2025-09-30T01:00:00.000Z",
      ]);
    });

    it("with no step, takes the next archive one interval on", async () => {
      const { archived, deadlines } = await archivesAfterStep(
        { kind: "interval", ms: DAY },
        "2026-11-03T12:00:00Z",
        0,
      );
      expect(archived[1]! - archived[0]!).toBe(DAY);
      expect(deadlines).toEqual([archived[0]! + DAY]);
    });

    it("keeps its interval deadline through any step, showing it again only when the step moves it more than a second", async () => {
      const start = Date.parse("2026-11-03T12:00:00Z");
      for (const [stepMs, shownAgain] of [
        [0, false],
        [1, false],
        [1000, false],
        [1001, true],
        [400 * DAY, true],
      ] as const) {
        const { archived, deadlines, stepped } = await archivesAfterStep(
          { kind: "interval", ms: DAY },
          "2026-11-03T12:00:00Z",
          stepMs,
        );
        expect(archived).toEqual([start, stepped + DAY]);
        expect(deadlines).toEqual(shownAgain ? [start + DAY, stepped + DAY] : [start + DAY]);
      }
    });

    for (const [direction, stepMs, clock] of [
      ["back", -400 * DAY, "injected"],
      ["forward", 400 * DAY, "injected"],
      ["back", -400 * DAY, "default"],
    ] as const)
      it(`takes the next interval archive one interval of steady time after the first when the clock steps ${direction} 400 days an hour into the wait${clock === "default" ? ", on the default steady clock" : ""}`, async () => {
        const controller = new AbortController();
        const start = Date.parse("2026-11-03T12:00:00Z");
        let now = start;
        let steady = 0;
        let waits = 0;
        const archived: Array<{ wall: number; steady: number }> = [];
        const deadlines: Array<number | null> = [];
        const elapsed =
          clock === "default"
            ? vi.spyOn(performance, "now").mockImplementation(() => steady)
            : null;
        await driveSchedule(
          loopDeps(new FakeBackend("step"), {
            signal: controller.signal,
            now: () => new Date(now),
            steadyNow: clock === "default" ? undefined : () => steady,
            log: vi.fn(),
            schedule: { kind: "interval", ms: DAY },
            onScheduled: (at) => deadlines.push(at),
            archive: async (outFile) => {
              archived.push({ wall: now, steady });
              await writeFile(outFile, "DUMP-BYTES");
              if (archived.length === 2) controller.abort();
            },
            sleep: async (ms) => {
              now += ms;
              steady += ms;
              waits += 1;
              if (waits === 1) now += stepMs;
              if (waits > 72) controller.abort();
            },
          }),
        ).finally(() => elapsed?.mockRestore());
        expect(archived).toEqual([
          { wall: start, steady: 0 },
          { wall: start + stepMs + DAY, steady: DAY },
        ]);
        expect(deadlines.filter((at) => at !== null)).toEqual([start + DAY, start + stepMs + DAY]);
      });

    it("keeps a 03:00 deadline through a step back that leaves it exactly as far ahead as a daily fire can be, and not a millisecond more", async () => {
      // 12:00Z → 03:00 Madrid is 14 h ahead; a daily fire can lie 49 h ahead.
      for (const [stepMs, kept] of [
        [35 * HOUR, true],
        [35 * HOUR + 1, false],
      ] as const) {
        const { deadlines } = await archivesAfterStep(
          { kind: "wall-clock", days: "daily", at: { hour: 3, minute: 0 } },
          "2026-11-03T12:00:00Z",
          stepMs,
        );
        expect(deadlines[0]).toBe(Date.parse("2026-11-04T02:00:00Z"));
        expect(deadlines.length === 1).toBe(kept);
      }
    });

    it("sleeps toward a fire that lies further ahead than the bound when the clock did not step", async () => {
      // Antarctica/Troll changes its clocks by two hours, so a day start moved from 00:00 to
      // 23:59 across that night puts the automatic fire 54 minutes past the bound, with no step.
      const clock = {
        timeZone: "Antarctica/Troll",
        dayCutover: "00:00",
        cutoverChanges: [{ effectiveBusinessDay: "2026-10-26", dayCutover: "23:59" }],
      };
      const schedule: BackupSchedule = { kind: "wall-clock", days: "daily", at: "auto" };
      const now = Date.parse("2026-10-24T22:41:00Z");
      expect(nextFireMs(schedule, clock, new Date(now), "loop-node") - now).toBeGreaterThan(
        longestFireAheadMs(schedule),
      );
      const controller = new AbortController();
      let reads = 0;
      const sleeps: number[] = [];
      await driveSchedule(
        loopDeps(new FakeBackend("troll"), {
          signal: controller.signal,
          now: () => new Date(now),
          log: vi.fn(),
          schedule,
          readClock: async () => {
            reads++;
            if (reads >= 5) controller.abort();
            return clock;
          },
          sleep: async (ms) => {
            sleeps.push(ms);
            controller.abort();
          },
        }),
      );
      expect({ reads, sleeps }).toEqual({ reads: 1, sleeps: [HOUR] });
    });
  });

  describe("the staging turn", () => {
    it("a run whose sweep is stopped while it waits copies nothing", async () => {
      const turn = createStagingTurn();
      let releaseDeletion!: () => void;
      const deletion = turn.ifNoBackup(
        () =>
          new Promise<void>((resolve) => {
            releaseDeletion = resolve;
          }),
      );
      const controller = new AbortController();
      const backend = new FakeBackend("only");
      const archive = archiveSpy();
      const log = vi.fn();
      const sweep = driveSchedule(
        loopDeps(backend, {
          signal: controller.signal,
          log,
          sleep: vi.fn(),
          archive,
          stagingTurn: turn,
        }),
      );
      await new Promise<void>((resolve) => setImmediate(resolve));
      controller.abort();
      releaseDeletion();
      await deletion;
      await sweep;

      expect(archive).not.toHaveBeenCalled();
      expect(await readdir(staging)).toEqual([]);
      expect(backend.objects.size).toBe(0);
      expect(log).not.toHaveBeenCalledWith("warn", "backup.failed", expect.anything());
      expect(turn.backupRunning()).toBe(false);
      await expect(turn.ifNoBackup(async () => "free")).resolves.toEqual({
        ran: true,
        value: "free",
      });
    });

    it("holds the turn while the copy runs, and frees it after the tick's clean-up", async () => {
      const turn = createStagingTurn();
      const controller = new AbortController();
      const backend = new FakeBackend("only");
      const seen: Array<{ running: boolean; deletion: unknown }> = [];
      await driveSchedule(
        loopDeps(backend, {
          signal: controller.signal,
          log: vi.fn(),
          stagingTurn: turn,
          archive: async (outFile) => {
            seen.push({
              running: turn.backupRunning(),
              deletion: await turn.ifNoBackup(async () => "deleted"),
            });
            await writeFile(outFile, "DUMP-BYTES");
          },
          sleep: async () => {
            controller.abort();
          },
        }),
      );

      expect(seen).toEqual([{ running: true, deletion: { ran: false } }]);
      expect(backend.objects.size).toBe(1);
      expect(await readdir(staging)).toEqual([]);
      expect(turn.backupRunning()).toBe(false);
      await expect(turn.ifNoBackup(async () => "free")).resolves.toEqual({
        ran: true,
        value: "free",
      });
    });

    it("a tick whose copy throws frees the turn and is logged backup.failed", async () => {
      const turn = createStagingTurn();
      const controller = new AbortController();
      const logged: Array<[string, string]> = [];
      await driveSchedule(
        loopDeps(new FakeBackend("only"), {
          signal: controller.signal,
          log: (level, event) => logged.push([level, event]),
          stagingTurn: turn,
          archive: async () => {
            throw new Error("the archive copy exploded");
          },
          sleep: async () => {
            controller.abort();
          },
        }),
      );

      expect(logged).toContainEqual(["warn", "backup.failed"]);
      expect(turn.backupRunning()).toBe(false);
      await expect(turn.ifNoBackup(async () => "free")).resolves.toEqual({
        ran: true,
        value: "free",
      });
    });
  });
});

describe("pruneBackend (dual count + age retention)", () => {
  it("a promoted spare keeps the other node's archives outside its own retention slots", async () => {
    const backend = new FakeBackend("shared");
    const nowMs = Date.parse("2026-11-12T12:00:00Z");
    const ownOld = backupArchiveKey(new Date(nowMs - 86_400_000), { nodeId: BACKUP_NODE_ID });
    const ownNew = backupArchiveKey(new Date(nowMs), { nodeId: BACKUP_NODE_ID });
    const otherOld = backupArchiveKey(new Date(nowMs - 2 * 86_400_000), {
      nodeId: OTHER_BACKUP_NODE_ID,
    });
    const otherNew = backupArchiveKey(new Date(nowMs + 1_000), { nodeId: OTHER_BACKUP_NODE_ID });
    const oldName = "waitron-20260101T120000Z-00000000-0000-4000-8000-000000000001.backup.enc";
    const unknown = "personal-note.txt";
    for (const key of [ownOld, ownNew, otherOld, otherNew, oldName, unknown])
      backend.objects.set(key, Buffer.from("archive"));

    await pruneBackend(
      backend,
      1,
      365,
      nowMs,
      { signal: new AbortController().signal },
      BACKUP_NODE_ID,
    );

    expect([...backend.objects.keys()].sort()).toEqual(
      [ownNew, otherOld, otherNew, oldName, unknown].sort(),
    );
  });

  it("prunes by count AND age, whichever bites first", async () => {
    const backend = new FakeBackend("dual");
    const nowMs = Date.parse("2026-09-20T00:00:00Z");
    const day = 24 * 60 * 60 * 1000;
    const key = (ms: number) =>
      backupArchiveKey(new Date(ms), {
        nodeId: BACKUP_NODE_ID,
        nonce: "00000000-0000-4000-8000-000000000000",
      });
    const ages = [20, 10, 2, 1, 0];
    for (const d of ages) backend.objects.set(key(nowMs - d * day), Buffer.from(`age-${d}`));

    // Age 2d is within the count cap of 3 but past the 1-day age cap.
    await pruneBackend(
      backend,
      3,
      1,
      nowMs,
      { signal: new AbortController().signal },
      BACKUP_NODE_ID,
    );

    const survivors = [...backend.objects.keys()].sort();
    expect(survivors).toEqual(
      [
        key(nowMs),
        key(nowMs - 1 * day), // exactly the age cap, which is kept
      ].sort(),
    );
    expect(backend.objects.has(key(nowMs - 2 * day))).toBe(false);
    expect(backend.objects.has(key(nowMs - 10 * day))).toBe(false);
    expect(backend.objects.has(key(nowMs - 20 * day))).toBe(false);
  });

  it("age is read from each key's own stamp, not filesystem mtime", async () => {
    // FakeBackend reports every mtime as 0, so an mtime-based prune would delete this.
    const backend = new FakeBackend("mtime");
    const nowMs = Date.parse("2026-09-20T00:00:00Z");
    const freshKey = backupArchiveKey(new Date(nowMs), { nodeId: BACKUP_NODE_ID });
    backend.objects.set(freshKey, Buffer.from("fresh"));
    await pruneBackend(
      backend,
      7,
      1,
      nowMs,
      { signal: new AbortController().signal },
      BACKUP_NODE_ID,
    );
    expect(backend.objects.has(freshKey)).toBe(true);
  });

  it("leaves a listed name the parser rejects and prunes the rest", async () => {
    const dir = await mkdtemp(join(tmpdir(), "backup-prune-odd-"));
    try {
      const nowMs = Date.UTC(2026, 9, 13);
      const fresh = backupArchiveKey(new Date(Date.UTC(2026, 9, 12)), { nodeId: BACKUP_NODE_ID });
      const oldPlain = backupArchiveKey(new Date(Date.UTC(2025, 0, 2)), { nodeId: BACKUP_NODE_ID });
      const oldOdd = "waitron-20250101T000000Z-a\\b.backup.enc";
      for (const name of [fresh, oldPlain, oldOdd]) await writeFile(join(dir, name), "x");

      await pruneBackend(
        new LocalFsBackend("odd", dir),
        5,
        30,
        nowMs,
        {
          signal: new AbortController().signal,
        },
        BACKUP_NODE_ID,
      );

      expect((await readdir(dir)).sort()).toEqual([fresh, oldOdd].sort());
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("does not count a name the parser rejects toward the kept newest", async () => {
    const dir = await mkdtemp(join(tmpdir(), "backup-prune-odd-slot-"));
    try {
      const nowMs = Date.UTC(2026, 9, 13);
      const plain = backupArchiveKey(new Date(Date.UTC(2026, 9, 10)), { nodeId: BACKUP_NODE_ID });
      const odd = "waitron-20261011T000000Z-a\\b.backup.enc";
      await writeFile(join(dir, plain), "x");
      await writeFile(join(dir, odd), "x");
      await utimes(join(dir, plain), 1000, 1000);
      await utimes(join(dir, odd), 2000, 2000);

      await pruneBackend(
        new LocalFsBackend("odd", dir),
        1,
        3650,
        nowMs,
        {
          signal: new AbortController().signal,
        },
        BACKUP_NODE_ID,
      );

      expect((await readdir(dir)).sort()).toEqual([plain, odd].sort());
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
describe("pruneBackend across a step the box made to its clock", () => {
  const call = () => ({ signal: new AbortController().signal });
  const day = 24 * 60 * 60 * 1000;
  const nowMs = Date.parse("2026-10-31T03:00:00Z");
  const stepAt = nowMs - day;
  let n = 0;
  const key = (ms: number) =>
    backupArchiveKey(new Date(ms), {
      nodeId: BACKUP_NODE_ID,
      nonce: `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, "0")}`,
    });
  function holding(stamps: number[]) {
    const backend = new FakeBackend("step");
    const keys = stamps.map(key);
    for (const k of keys) backend.objects.set(k, Buffer.from(k));
    return { backend, keys };
  }
  const kept = (backend: FakeBackend) => [...backend.objects.keys()].sort();
  /** A whole step, as `readClockStepHold` passes; the hold reads only its `confirmedAt`. */
  const stepOf = (confirmedAt: string, stepMs: number): ClockStep => ({ confirmedAt, stepMs });
  const hold = (stepMs: number, at = nowMs, retainDays = 7) =>
    clockStepHold(stepOf(new Date(stepAt).toISOString(), stepMs), at, retainDays);

  it("keeps the newest archives stamped before a +400-day step, up to the count, and applies both caps to the others", async () => {
    const behind = [0, 1, 2, 3, 4].map((d) => stepAt - 400 * day - d * day);
    const { backend, keys } = holding([...behind, stepAt + 60_000, nowMs - 60_000, nowMs]);

    await pruneBackend(backend, 2, 7, nowMs, call(), BACKUP_NODE_ID, undefined, hold(400 * day));

    expect(kept(backend)).toEqual([keys[0]!, keys[1]!, keys[6]!, keys[7]!].sort());
  });

  it("keeps the archives stamped ahead before a -400-day step, and each new one up to the count", async () => {
    const ahead = [0, 1, 2].map((d) => stepAt + 400 * day - d * day);
    const after = [stepAt + 60_000, nowMs - 12 * 3_600_000, nowMs - 60_000, nowMs];
    const { backend, keys } = holding([...ahead, ...after]);

    await pruneBackend(backend, 3, 7, nowMs, call(), BACKUP_NODE_ID, undefined, hold(-400 * day));

    expect(kept(backend)).toEqual([...keys.slice(0, 3), ...keys.slice(4)].sort());
  });

  it("holds nothing once the step is as old as the age cap, so pruning is as without one", () => {
    expect(hold(400 * day, stepAt + 7 * day - 1)).toEqual({
      fromMs: stepAt,
      toMs: stepAt + 7 * day - 1 + 60_000,
    });
    expect(hold(400 * day, stepAt + 7 * day)).toBeUndefined();
    expect(hold(-400 * day, stepAt + 8 * day)).toBeUndefined();
    expect(clockStepHold(null, nowMs, 7)).toBeUndefined();
  });

  it("prunes as without a step once the hold has lapsed, after either step", async () => {
    const later = stepAt + 8 * day;
    const behind = holding([stepAt - 400 * day, later - day, later]);
    await pruneBackend(
      behind.backend,
      3,
      7,
      later,
      call(),
      BACKUP_NODE_ID,
      undefined,
      hold(400 * day, later),
    );
    expect(kept(behind.backend)).toEqual([behind.keys[1]!, behind.keys[2]!].sort());

    const ahead = holding([stepAt + 400 * day, later - day, later]);
    await pruneBackend(
      ahead.backend,
      2,
      7,
      later,
      call(),
      BACKUP_NODE_ID,
      undefined,
      hold(-400 * day, later),
    );
    expect(kept(ahead.backend)).toEqual([ahead.keys[1]!, ahead.keys[2]!].sort());
  });

  it("holds nothing for a step dated more than a minute ahead of now", () => {
    const ahead = (ms: number) =>
      clockStepHold(stepOf(new Date(ms).toISOString(), 400 * day), nowMs, 7);
    expect(ahead(nowMs + 60_000 + 1)).toBeUndefined();
    expect(ahead(nowMs + 400 * day)).toBeUndefined();
    expect(ahead(nowMs + 60_000)).toEqual({ fromMs: nowMs + 60_000, toMs: nowMs + 60_000 });
  });

  it("prunes to the count over thirty daily runs after a step dated ahead, which the time service then undid", async () => {
    const retain = 3;
    const confirmedAt = new Date(stepAt + 400 * day).toISOString();
    const backend = new FakeBackend("ahead-step");
    for (let i = 0; i < 30; i++) {
      const at = stepAt + i * day;
      const stored = key(at);
      backend.objects.set(stored, Buffer.from(stored));
      const held = clockStepHold(stepOf(confirmedAt, 400 * day), at, 7);
      await pruneBackend(backend, retain, 7, at, call(), BACKUP_NODE_ID, stored, held);
      expect(backend.objects.size).toBeLessThanOrEqual(retain);
    }
  });

  it("never keeps more than twice the count over sixty daily runs with a small step every six days", async () => {
    const retain = 3;
    const backend = new FakeBackend("small-steps");
    const start = stepAt - 60 * day;
    for (let i = 0; i < 60; i++) {
      const at = start + i * day;
      const stored = key(at);
      backend.objects.set(stored, Buffer.from(stored));
      const confirmedAt = new Date(start + Math.floor(i / 6) * 6 * day).toISOString();
      const held = clockStepHold(stepOf(confirmedAt, 5_000), at, 7);
      await pruneBackend(backend, retain, 7, at, call(), BACKUP_NODE_ID, stored, held);
      expect(backend.objects.size).toBeLessThanOrEqual(2 * retain);
      expect(backend.objects.has(stored)).toBe(true);
    }
  });

  it("ranks an archive stamped exactly at the step, or exactly a minute ahead, as any other", async () => {
    const atStep = holding([stepAt, nowMs]);
    await pruneBackend(
      atStep.backend,
      1,
      7,
      nowMs,
      call(),
      BACKUP_NODE_ID,
      undefined,
      hold(400 * day),
    );
    expect(kept(atStep.backend)).toEqual([atStep.keys[1]!]);

    const atTolerance = holding([nowMs + 60_000, nowMs - 60_000]);
    await pruneBackend(
      atTolerance.backend,
      1,
      7,
      nowMs,
      call(),
      BACKUP_NODE_ID,
      undefined,
      hold(400 * day),
    );
    expect(kept(atTolerance.backend)).toEqual([atTolerance.keys[0]!]);
  });

  it("with no step, ranks an archive stamped more than a minute ahead after every other", async () => {
    const { backend, keys } = holding([nowMs + 400 * day, nowMs + 60_000, nowMs - day]);

    await pruneBackend(backend, 1, 3650, nowMs, call(), BACKUP_NODE_ID);

    expect(kept(backend)).toEqual([keys[1]!]);
  });

  it("never deletes the archive this run stored while a step holds others", async () => {
    const { backend, keys } = holding([
      stepAt - 400 * day,
      nowMs - 60_000,
      nowMs - 120_000,
      nowMs - 180_000,
    ]);

    await pruneBackend(backend, 1, 7, nowMs, call(), BACKUP_NODE_ID, keys[3], hold(400 * day));

    expect(kept(backend)).toEqual([keys[0]!, keys[1]!, keys[3]!].sort());
  });

  it("never lets the held archives fill the destination over thirty daily runs", async () => {
    const retain = 3;
    const ahead = [0, 1, 2].map((d) => stepAt + 400 * day - d * day);
    const { backend, keys } = holding(ahead);
    const heldAtStep = new Set(keys);
    for (let i = 0; i < 30; i++) {
      const at = stepAt + i * day + 3_600_000;
      const stored = key(at);
      backend.objects.set(stored, Buffer.from(stored));
      await pruneBackend(
        backend,
        retain,
        14,
        at,
        call(),
        BACKUP_NODE_ID,
        stored,
        hold(-400 * day, at, 14),
      );
      expect(backend.objects.size).toBeLessThanOrEqual(retain + heldAtStep.size);
      expect(backend.objects.has(stored)).toBe(true);
      const stampedAhead = kept(backend).filter(
        (k) => parseBackupArchiveKey(k)!.timestamp.getTime() > at + 60_000,
      );
      for (const k of stampedAhead) expect(heldAtStep.has(k)).toBe(true);
    }
  });
});
describe("pruneBackend (which names it reads, in what order, and how it deletes)", () => {
  const call = () => ({ signal: new AbortController().signal });
  const nowMs = Date.UTC(2026, 9, 13);
  const day = 24 * 60 * 60 * 1000;
  const nonce = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

  // Lists in exactly the order given, and records every delete it is asked for.
  function recordingBackend(listed: string[], list?: () => Promise<StoredObject[]>) {
    const record = { batches: [] as string[][], singles: [] as string[], maxInFlight: 0 };
    let inFlight = 0;
    const backend: StorageBackend = {
      id: "recording",
      put: async () => {},
      putFile: async () => {},
      getFile: async () => {},
      get: async () => Buffer.alloc(0),
      close: () => {},
      list: list ?? (async () => listed.map((key) => ({ key, size: 0, mtimeMs: 0 }))),
      delete: async (key) => {
        record.singles.push(key);
      },
      deleteMany: async (keys) => {
        inFlight++;
        record.maxInFlight = Math.max(record.maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 1));
        record.batches.push([...keys]);
        inFlight--;
      },
    };
    return { backend, record };
  }

  it("never deletes a malformed, foreign or old-format name, and none of them takes a kept slot", async () => {
    const newest = backupArchiveKey(new Date(nowMs - 1 * day), {
      nodeId: BACKUP_NODE_ID,
      nonce: nonce(1),
    });
    const older = backupArchiveKey(new Date(nowMs - 2 * day), {
      nodeId: BACKUP_NODE_ID,
      nonce: nonce(2),
    });
    const foreign = [
      "waitron-20261012T235959Z.backup.enc",
      `waitron-20261012T235959Z-${nonce(0xabc).toUpperCase()}.backup.enc`,
      `waitron-20261012T235959Z-${nonce(4)}.backup.enc.part`,
      `waitron-20261332T000000Z-${nonce(5)}.backup.enc`,
      "waitron-notes.txt",
    ];
    const { backend, record } = recordingBackend([...foreign, newest, older]);
    await pruneBackend(backend, 1, 3650, nowMs, call(), BACKUP_NODE_ID);
    expect(record.batches).toEqual([[older]]);
    expect(record.singles).toEqual([]);
  });

  it("keeps the larger key of two archives from the same second, whatever order the list gives", async () => {
    const at = new Date(nowMs - day);
    const low = backupArchiveKey(at, { nodeId: BACKUP_NODE_ID, nonce: nonce(1) });
    const high = backupArchiveKey(at, { nodeId: BACKUP_NODE_ID, nonce: nonce(2) });
    for (const listed of [
      [low, high],
      [high, low],
    ]) {
      const { backend, record } = recordingBackend(listed);
      await pruneBackend(backend, 1, 3650, nowMs, call(), BACKUP_NODE_ID);
      expect(record.batches).toEqual([[low]]);
    }
  });

  it("keeps the archive this run just stored over a same-second archive with a larger key", async () => {
    const at = new Date(nowMs - day);
    const stored = backupArchiveKey(at, { nodeId: BACKUP_NODE_ID, nonce: nonce(1) });
    const other = backupArchiveKey(at, { nodeId: BACKUP_NODE_ID, nonce: nonce(2) });
    for (const listed of [
      [stored, other],
      [other, stored],
    ]) {
      const { backend, record } = recordingBackend(listed);
      await pruneBackend(backend, 1, 3650, nowMs, call(), BACKUP_NODE_ID, stored);
      expect(record.batches).toEqual([[other]]);
    }
  });

  it("never deletes the archive this run just stored, even behind newer stamps", async () => {
    const stored = backupArchiveKey(new Date(nowMs - 2 * day), {
      nodeId: BACKUP_NODE_ID,
      nonce: nonce(1),
    });
    const newer = backupArchiveKey(new Date(nowMs - day), {
      nodeId: BACKUP_NODE_ID,
      nonce: nonce(2),
    });
    const { backend, record } = recordingBackend([newer, stored]);
    await pruneBackend(backend, 1, 3650, nowMs, call(), BACKUP_NODE_ID, stored);
    expect(record.batches).toEqual([]);
  });

  it("orders by the stamp in the name, not by the file's mtime", async () => {
    const dir = await mkdtemp(join(tmpdir(), "backup-prune-order-"));
    try {
      const newer = backupArchiveKey(new Date(nowMs - 1 * day), {
        nodeId: BACKUP_NODE_ID,
        nonce: nonce(1),
      });
      const older = backupArchiveKey(new Date(nowMs - 5 * day), {
        nodeId: BACKUP_NODE_ID,
        nonce: nonce(2),
      });
      await writeFile(join(dir, newer), "x");
      await writeFile(join(dir, older), "x");
      // The older archive was touched last, so a newest-by-mtime list puts it first.
      await utimes(join(dir, newer), 1000, 1000);
      await utimes(join(dir, older), 2000, 2000);

      await pruneBackend(new LocalFsBackend("order", dir), 1, 3650, nowMs, call(), BACKUP_NODE_ID);

      expect(await readdir(dir)).toEqual([newer]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("deletes more than 1,000 expired archives in batches of at most 1,000, one batch at a time", async () => {
    const keep = backupArchiveKey(new Date(nowMs), { nodeId: BACKUP_NODE_ID, nonce: nonce(0) });
    const expired = Array.from({ length: 1005 }, (_, i) =>
      backupArchiveKey(new Date(nowMs - 10 * day - i * 1000), {
        nodeId: BACKUP_NODE_ID,
        nonce: nonce(i + 1),
      }),
    );
    const { backend, record } = recordingBackend([keep, ...expired]);
    await pruneBackend(backend, 5000, 1, nowMs, call(), BACKUP_NODE_ID);
    expect(record.batches.map((b) => b.length)).toEqual([1000, 5]);
    expect(record.batches.flat().sort()).toEqual([...expired].sort());
    expect(record.maxInFlight).toBe(1);
    expect(record.singles).toEqual([]);
  });

  it("asks for no delete when nothing is past either cap", async () => {
    const { backend, record } = recordingBackend([
      backupArchiveKey(new Date(nowMs), { nodeId: BACKUP_NODE_ID, nonce: nonce(1) }),
    ]);
    await pruneBackend(backend, 5, 30, nowMs, call(), BACKUP_NODE_ID);
    expect(record.batches).toEqual([]);
  });

  it("deletes nothing and rejects when the listing fails", async () => {
    const refused = new Error("list refused");
    const { backend, record } = recordingBackend([], () => Promise.reject(refused));
    await expect(pruneBackend(backend, 0, 0, nowMs, call(), BACKUP_NODE_ID)).rejects.toBe(refused);
    expect(record.batches).toEqual([]);
    expect(record.singles).toEqual([]);
  });
});

// The default manifest builder, which every case above replaces, against a real migrated venue.
describe("runOnce with the real buildManifest (a migrated venue)", () => {
  let staging: string;
  let stateDir: string;
  beforeEach(async () => {
    staging = await mkdtemp(join(tmpdir(), "backup-real-staging-"));
    stateDir = await makeStateDir();
  });
  afterEach(async () => {
    for (const d of [staging, stateDir])
      if (d !== undefined) await rm(d, { recursive: true, force: true });
  });

  it("packs a real manifest (env + a positive core schema version) into the archive", async () => {
    const a = new FakeBackend("a");
    await runOnce({
      nodeId: BACKUP_NODE_ID,
      backends: [a],
      db: suite.db,
      node: suite.node,
      modules: ALL_MODULES,
      environment: "preproduction",
      resolvers: {},
      stateDir,
      // No `buildManifest`, so the real default runs.
      backupKey: HELD_BACKUP_FRAME,
      stagingDir: staging,
      retain: 7,
      retainDays: 3650,
      destinationTimeoutMs: 60_000,
      signal: new AbortController().signal,
      log: vi.fn(),
      now: () => new Date("2026-09-05T00:00:00Z"),
      archive: async (outFile) => {
        await writeFile(outFile, "DUMP-BYTES");
      },
    });
    const entries = new Map(
      unpackArchive(gunzipSync(openUnderHeldKey(a.objects.get(keyIn(a))!))).map((e) => [
        e.name,
        Buffer.from(e.bytes),
      ]),
    );
    const manifest = JSON.parse(entries.get("manifest.json")!.toString()) as BackupManifest;
    expect(manifest.environment).toBe("preproduction");
    expect(manifest.createdAt).toBe("2026-09-05T00:00:00.000Z");
    expect(manifest.modules.core).toBeGreaterThan(0);
  });
});

describe("pruneBackend after a restore", () => {
  const day = 24 * 60 * 60 * 1000;
  const restoredAt = "2026-12-25T10:00:00.000Z";
  const restoredMs = Date.parse(restoredAt);
  async function left(stamps: number[], nowMs: number, mark?: string, step?: string) {
    const backend = new FakeBackend("restored");
    for (const ms of stamps)
      backend.objects.set(backupArchiveKey(new Date(ms), { nodeId: BACKUP_NODE_ID }), Buffer.of(1));
    const call = { signal: new AbortController().signal };
    const held = clockStepHold(step ? { confirmedAt: step } : null, nowMs, 30);
    await pruneBackend(backend, 7, 30, nowMs, call, BACKUP_NODE_ID, undefined, held, mark);
    return [...backend.objects.keys()]
      .map((key) => parseBackupArchiveKey(key)!.timestamp.getTime())
      .sort((a, b) => a - b);
  }
  const older = Array.from({ length: 21 }, (_, i) => restoredMs - (21 - i) * day);
  const newer = Array.from({ length: 10 }, (_, i) => restoredMs + (i + 1) * day);
  const nowMs = newer.at(-1)!;
  const kept = newer.slice(-7);

  it("keeps every archive from before the restore and applies the limits to the newer ones", async () => {
    const all = [...older, ...newer];
    expect(await left(all, nowMs, restoredAt)).toEqual([...older, ...kept]);
    expect(await left(all, nowMs)).toEqual(kept);
  });

  it("keeps archives a wrong clock stamped a year back or ahead", async () => {
    const back = older.map((ms) => ms - 365 * day);
    const ahead = older.map((ms) => ms + 365 * day);
    const after = await left([...back, ...newer, ...ahead], nowMs, restoredAt);
    expect(after).toEqual([...back, ...kept, ...ahead]);
  });

  it("holds until 90 days after the restore, and no longer", async () => {
    const end = restoredMs + 90 * day;
    expect(await left(older, end - 1, restoredAt)).toEqual(older);
    expect(await left(older, end, restoredAt)).toEqual([]);
  });

  it("applies a clock step's hold to the archives made since the restore", async () => {
    const step = new Date(nowMs + 39 * day).toISOString();
    const after = await left([...older, ...newer], nowMs + 40 * day, restoredAt, step);
    expect(after).toEqual([...older, ...kept]);
  });
});
