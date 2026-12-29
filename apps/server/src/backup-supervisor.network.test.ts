import { supervisorWithJob } from "./testing/backup-supervisor.js";
import { BACKUP_NODE_ID } from "./testing/backup-node.js";
import { makeMasterKey } from "@waitron/credentials";
import { heldBackupKey } from "./testing/backup-key.js";
import { mintMasterKey } from "./testing/master-key.js";
// What the supervisor's status says about each destination when one of them is slow or failing,
// against a real migrated venue and real folder destinations.
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { openVenueDatabase, runMigrations } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError } from "@waitron/shared";
import type { BackupConfig } from "./backup-config.js";
import { buildBackupBackend } from "./backup-backends.js";
import {
  BackupSupervisor,
  keyFingerprint,
  type BackupSupervisorDeps,
  type SupervisedDestinationStatus,
} from "./backup-supervisor.js";
import { LocalFsBackend } from "./local-fs-backend.js";
import { ALL_MODULES } from "./modules.js";
import { RECOVERY_FILES } from "./state-secrets.js";
import type { StorageCall } from "./storage-backend.js";
import "./errors.js";

let templateDir: string;
const scratch: string[] = [];

beforeAll(async () => {
  templateDir = await mkdtemp(join(tmpdir(), "waitron-bsupnet-template-"));
  scratch.push(templateDir);
  const store = await openVenueDatabase(templateDir);
  try {
    for (const options of migrationOptionsFor(manifestSets(), null)) {
      await runMigrations(store.venue, options);
    }
    await mintMasterKey(store.venue, { bytes: MASTER });
  } finally {
    await store.close();
  }
}, 120_000);

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

async function makeVenueDir(): Promise<string> {
  const dir = await tempDir("waitron-bsupnet-venue-");
  await cp(templateDir, dir, { recursive: true });
  return dir;
}

async function makeStateDir(): Promise<string> {
  const dir = await tempDir("waitron-bsupnet-state-");
  await mkdir(join(dir, "tls"), { recursive: true });
  for (const rel of RECOVERY_FILES) await writeFile(join(dir, rel), `dummy ${rel}`);
  return dir;
}

const MASTER = makeMasterKey();
const KEY_ONE = heldBackupKey(MASTER, 1);
const KEY_TWO = heldBackupKey(MASTER, 2);

/** The config's key fields for one backup key: its text, number and master key id and day
 * together. */
function backupKeyFields(record: typeof KEY_ONE): Partial<BackupConfig> {
  return {
    recoveryKey: record.key,
    keyNumber: record.keyNumber,
    masterKeyId: record.masterKeyId,
    masterKeyDay: record.masterKeyDay,
  };
}

function config(
  destinations: { id: string; dir: string }[],
  overrides: Partial<BackupConfig> = {},
): BackupConfig {
  return {
    revision: undefined,
    enabled: true,
    destinations: destinations.map((d) => ({ kind: "local-fs", ...d })),
    recoveryKey: KEY_ONE.key,
    schedule: { kind: "interval", ms: 60 * 60 * 1000 },
    retain: 7,
    retainDays: 30,
    staleAfterMs: 2 * 24 * 60 * 60 * 1000,
    destinationTimeoutMs: 15 * 60 * 1000,
    keyRotatedAt: undefined,
    keyNumber: KEY_ONE.keyNumber,
    masterKeyId: KEY_ONE.masterKeyId,
    masterKeyDay: KEY_ONE.masterKeyDay,
    ...overrides,
  };
}

type LogLine = { level: string; event: string; fields: Record<string, unknown> | undefined };

async function supervisor(
  cfg: () => BackupConfig,
  logs: LogLine[],
  statusReadTimeoutMs?: number,
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>,
  extra: Partial<BackupSupervisorDeps> = {},
): Promise<BackupSupervisor> {
  return supervisorWithJob({
    nodeId: BACKUP_NODE_ID,
    buildConfig: async () => cfg(),

    readSingletonRole: () => "primary",
    venueDir: await makeVenueDir(),
    modules: ALL_MODULES,
    environment: "production",
    stateDir: await makeStateDir(),
    jitterSeed: "seed",
    readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
    log: (level, event, fields) =>
      logs.push({ level, event, fields: fields as Record<string, unknown> | undefined }),
    statusReadTimeoutMs,
    sleep,
    ...extra,
  });
}

async function poll<T>(fn: () => Promise<T | undefined> | T | undefined): Promise<T> {
  const end = Date.now() + 30_000;
  for (;;) {
    const v = await fn();
    if (v !== undefined) return v;
    if (Date.now() >= end) throw new Error("poll timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
}

const count = (logs: LogLine[], event: string, destination: string) =>
  logs.filter((l) => l.event === event && l.fields?.destination === destination).length;

/** Answers only when the caller gives up on it. */
function stall(call: StorageCall): Promise<never> {
  return new Promise((_resolve, reject) => {
    call.signal.addEventListener("abort", () => reject(new Error("stalled call stopped")), {
      once: true,
    });
  });
}

function gate() {
  let entered!: () => void;
  const reached = new Promise<void>((r) => (entered = r));
  let release!: () => void;
  const released = new Promise<void>((r) => (release = r));
  return { entered, reached, release, released };
}

/** `LocalFsBackend` keeps its folder private; the tests below tell destinations apart by it. */
const folderOf = (backend: LocalFsBackend) => (backend as unknown as { dir: string }).dir;

function byId(destinations: SupervisedDestinationStatus[], id: string) {
  const found = destinations.find((d) => d.id === id);
  if (found === undefined) throw new Error(`no destination ${id}`);
  return found;
}

function nextRun() {
  let scheduled: string | undefined;
  return {
    onScheduled(at: number | null) {
      scheduled = at === null ? undefined : new Date(at).toISOString();
    },
    read: () => poll(() => scheduled),
  };
}

async function destinations(sup: BackupSupervisor) {
  const s = await sup.status();
  if (!s.backupStatus.configured) throw new Error("not configured");
  return { status: s, destinations: s.backupStatus.destinations };
}

describe("BackupSupervisor status, one destination at a time", () => {
  it("a stalled remote beside a local destination that stored: only the local one stored under the current key, and status answers at the remote read's limit", async () => {
    const realPut = LocalFsBackend.prototype.putFile;
    const realList = LocalFsBackend.prototype.list;
    vi.spyOn(LocalFsBackend.prototype, "putFile").mockImplementation(function (
      this: LocalFsBackend,
      key,
      path,
      call,
    ) {
      return this.id === "remote" ? stall(call) : realPut.call(this, key, path, call);
    });
    vi.spyOn(LocalFsBackend.prototype, "list").mockImplementation(function (
      this: LocalFsBackend,
      prefix,
      call,
    ) {
      return this.id === "remote" ? stall(call) : realList.call(this, prefix, call);
    });
    const logs: LogLine[] = [];
    const cfg = config(
      [
        { id: "local", dir: await tempDir("waitron-bsupnet-local-") },
        { id: "remote", dir: await tempDir("waitron-bsupnet-remote-") },
      ],
      // The limit covers the local destination's real copy too, which a busy runner can slow past
      // a few hundred milliseconds; only the stalled remote may reach it.
      { destinationTimeoutMs: 5_000 },
    );
    const next = nextRun();
    const sup = await supervisor(() => cfg, logs, 400, undefined, next);
    try {
      await sup.reload();
      await poll(() =>
        count(logs, "backup.destination_completed", "local") > 0 &&
        count(logs, "backup.destination_failed", "remote") > 0
          ? true
          : undefined,
      );

      const dueAt = await next.read();
      const started = Date.now();
      const { status, destinations: ds } = await destinations(sup);
      const elapsed = Date.now() - started;

      expect(elapsed).toBeGreaterThanOrEqual(350);
      expect(elapsed).toBeLessThan(5_000);
      expect(status.archiveUnderCurrentKey).toBe(true);
      expect(byId(ds, "local")).toEqual(
        expect.objectContaining({
          stale: false,
          readErrorCode: null,
          storedUnderCurrentKey: true,
          uploadErrorCode: null,
          pruneErrorCode: null,
        }),
      );
      expect(byId(ds, "remote")).toEqual({
        id: "remote",
        dueAt,
        lastBackupAt: null,
        lastBackupStartedAt: null,
        ageSeconds: null,
        stale: true,
        readErrorCode: "backup.destination_timed_out",
        storedUnderCurrentKey: false,
        uploadErrorCode: "backup.destination_timed_out",
        pruneErrorCode: null,
      });
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("an upload that stored and a pruning that failed stays stored under the current key, with the pruning's code", async () => {
    const realList = LocalFsBackend.prototype.list;
    let lists = 0;
    vi.spyOn(LocalFsBackend.prototype, "list").mockImplementation(function (
      this: LocalFsBackend,
      prefix,
      call,
    ) {
      // The sweep's pruning lists first; the status read after it lists for real.
      if (lists++ === 0)
        return Promise.reject(new AppError("backup.destination_key_invalid", { field: "key" }));
      return realList.call(this, prefix, call);
    });
    const logs: LogLine[] = [];
    const dir = await tempDir("waitron-bsupnet-local-");
    const sup = await supervisor(() => config([{ id: "local", dir }]), logs);
    try {
      await sup.reload();
      await poll(() =>
        count(logs, "backup.destination_prune_failed", "local") > 0 ? true : undefined,
      );
      const { status, destinations: ds } = await destinations(sup);
      expect(status.archiveUnderCurrentKey).toBe(true);
      expect(byId(ds, "local")).toEqual(
        expect.objectContaining({
          stale: false,
          storedUnderCurrentKey: true,
          uploadErrorCode: null,
          pruneErrorCode: "backup.destination_key_invalid",
        }),
      );
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("a later tick's success clears the upload code, and a later clean pruning clears the pruning code", async () => {
    const realPut = LocalFsBackend.prototype.putFile;
    const realList = LocalFsBackend.prototype.list;
    let failPut = true;
    let failPrune = false;
    vi.spyOn(LocalFsBackend.prototype, "putFile").mockImplementation(function (
      this: LocalFsBackend,
      key,
      path,
      call,
    ) {
      if (failPut)
        return Promise.reject(new AppError("backup.destination_key_invalid", { field: "key" }));
      return realPut.call(this, key, path, call);
    });
    vi.spyOn(LocalFsBackend.prototype, "list").mockImplementation(function (
      this: LocalFsBackend,
      prefix,
      call,
    ) {
      if (failPrune)
        return Promise.reject(new AppError("backup.destination_object_too_large", { maxBytes: 1 }));
      return realList.call(this, prefix, call);
    });
    // A tick is counted by the outcome it logs, never by the waits around it: the sweep can wait
    // more than once before a tick, or not at all. A wait is let go at once while the tick asked
    // for has not reported, and held once it has, so no status read overlaps a tick.
    const logs: LogLine[] = [];
    const ticks = () =>
      count(logs, "backup.destination_completed", "local") +
      count(logs, "backup.destination_failed", "local") +
      count(logs, "backup.destination_prune_failed", "local");
    let wanted = 1;
    let held: (() => void) | undefined;
    const sleep = (ms: number, signal: AbortSignal) =>
      new Promise<void>((resolve) => {
        const go = () => void setTimeout(resolve, ms);
        if (ticks() < wanted) go();
        else held = go;
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
    const tickReported = () =>
      poll(() => {
        expect(logs.filter((l) => l.event === "backup.failed")).toEqual([]);
        return ticks() >= wanted && held !== undefined ? true : undefined;
      });
    const nextTick = async () => {
      wanted = ticks() + 1;
      const go = held;
      held = undefined;
      go?.();
      await tickReported();
    };
    // The next clock read after `stepBack` is set reads an hour early, so the sweep finds its next
    // tick not yet due and waits again before running it.
    let stepBack = false;
    const now = () => {
      const at = Date.now() - (stepBack ? 60 * 60 * 1000 : 0);
      stepBack = false;
      return new Date(at);
    };
    const dir = await tempDir("waitron-bsupnet-local-");
    const sup = await supervisor(
      () => config([{ id: "local", dir }], { schedule: { kind: "interval", ms: 1 } }),
      logs,
      undefined,
      sleep,
      { now },
    );
    const local = async () => {
      const d = byId((await destinations(sup)).destinations, "local");
      return {
        stored: d.storedUnderCurrentKey,
        upload: d.uploadErrorCode,
        prune: d.pruneErrorCode,
      };
    };
    const records: unknown[] = [];
    try {
      await sup.reload();
      await tickReported();
      records.push(await local());

      failPut = false;
      failPrune = true;
      await nextTick();
      failPrune = false;
      records.push(await local());

      failPut = true;
      await nextTick();
      failPut = false;
      records.push(await local());

      stepBack = true;
      await nextTick();
      records.push(await local());

      failPut = true;
      await nextTick();
      records.push(await local());
    } finally {
      await sup.stop();
    }
    expect(records).toEqual([
      { stored: false, upload: "backup.destination_key_invalid", prune: null },
      { stored: true, upload: null, prune: "backup.destination_object_too_large" },
      // A failed upload stores nothing, so it leaves the earlier pruning's code standing.
      {
        stored: true,
        upload: "backup.destination_key_invalid",
        prune: "backup.destination_object_too_large",
      },
      { stored: true, upload: null, prune: null },
      // A later failed upload does not undo the earlier store in this sweep.
      { stored: true, upload: "backup.destination_key_invalid", prune: null },
    ]);
  }, 60_000);

  it("a reload starts a fresh record, and a result the replaced sweep reports while reload() waits is not counted", async () => {
    const realList = LocalFsBackend.prototype.list;
    let lists = 0;
    let entered!: () => void;
    const oldPruneEntered = new Promise<void>((r) => (entered = r));
    let release!: () => void;
    const oldPruneReleased = new Promise<void>((r) => (release = r));
    vi.spyOn(LocalFsBackend.prototype, "list").mockImplementation(async function (
      this: LocalFsBackend,
      prefix,
      call,
    ) {
      // The first sweep's pruning, after its upload stored, is held until the reload waits on it.
      if (lists++ === 0) {
        entered();
        await oldPruneReleased;
        // Answers even though the reload has stopped this sweep, so the old sweep reports a result.
        return realList.call(this, prefix, { signal: new AbortController().signal });
      }
      return realList.call(this, prefix, call);
    });
    const realPut = LocalFsBackend.prototype.putFile;
    let failPuts = false;
    vi.spyOn(LocalFsBackend.prototype, "putFile").mockImplementation(function (
      this: LocalFsBackend,
      key,
      path,
      call,
    ) {
      if (failPuts)
        return Promise.reject(new AppError("backup.destination_key_invalid", { field: "key" }));
      return realPut.call(this, key, path, call);
    });
    const logs: LogLine[] = [];
    const dir = await tempDir("waitron-bsupnet-local-");
    const sup = await supervisor(() => config([{ id: "local", dir }]), logs);
    try {
      await sup.reload();
      await oldPruneEntered;
      failPuts = true;
      const reloading = sup.reload();
      release();
      await reloading;
      await poll(() => (count(logs, "backup.destination_failed", "local") > 0 ? true : undefined));
      const { status, destinations: ds } = await destinations(sup);
      expect(count(logs, "backup.destination_completed", "local")).toBe(1);
      expect(status.archiveUnderCurrentKey).toBe(false);
      expect(byId(ds, "local")).toEqual(
        expect.objectContaining({
          storedUnderCurrentKey: false,
          uploadErrorCode: "backup.destination_key_invalid",
          pruneErrorCode: null,
        }),
      );
      expect((await readdir(dir)).length).toBeGreaterThan(0);
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("a reload clears what the replaced sweep stored, until the new sweep stores", async () => {
    const realPut = LocalFsBackend.prototype.putFile;
    const newUpload = gate();
    let holdNextPut = false;
    vi.spyOn(LocalFsBackend.prototype, "putFile").mockImplementation(async function (
      this: LocalFsBackend,
      key,
      path,
      call,
    ) {
      if (holdNextPut) {
        holdNextPut = false;
        newUpload.entered();
        await newUpload.released;
      }
      return realPut.call(this, key, path, call);
    });
    const logs: LogLine[] = [];
    const dir = await tempDir("waitron-bsupnet-local-");
    let cfg = config([{ id: "local", dir }]);
    const sup = await supervisor(() => cfg, logs);
    const local = async () => {
      const { status, destinations: ds } = await destinations(sup);
      const d = byId(ds, "local");
      return {
        stored: d.storedUnderCurrentKey,
        upload: d.uploadErrorCode,
        prune: d.pruneErrorCode,
        archive: status.archiveUnderCurrentKey,
      };
    };
    try {
      await sup.reload();
      await poll(async () => ((await local()).archive ? true : undefined));
      expect(await local()).toEqual({ stored: true, upload: null, prune: null, archive: true });

      holdNextPut = true;
      cfg = config([{ id: "local", dir }], backupKeyFields(KEY_TWO));
      await sup.reload();
      await newUpload.reached;
      expect(await local()).toEqual({ stored: false, upload: null, prune: null, archive: false });

      newUpload.release();
      await poll(async () => ((await local()).archive ? true : undefined));
      expect(await local()).toEqual({ stored: true, upload: null, prune: null, archive: true });
    } finally {
      newUpload.release();
      await sup.stop();
    }
  }, 60_000);

  it("a status read that overlaps a reload reports the settings and the record of the sweep it began under", async () => {
    const realPut = LocalFsBackend.prototype.putFile;
    const realList = LocalFsBackend.prototype.list;
    let failPut = true;
    vi.spyOn(LocalFsBackend.prototype, "putFile").mockImplementation(function (
      this: LocalFsBackend,
      key,
      path,
      call,
    ) {
      if (failPut)
        return Promise.reject(new AppError("backup.destination_key_invalid", { field: "key" }));
      return realPut.call(this, key, path, call);
    });
    const dirA = await tempDir("waitron-bsupnet-a-");
    const dirB = await tempDir("waitron-bsupnet-b-");
    const listingA = gate();
    let holdListingA = false;
    vi.spyOn(LocalFsBackend.prototype, "list").mockImplementation(async function (
      this: LocalFsBackend,
      prefix,
      call,
    ) {
      if (holdListingA && folderOf(this) === dirA) {
        holdListingA = false;
        listingA.entered();
        await listingA.released;
      }
      return realList.call(this, prefix, call);
    });
    const logs: LogLine[] = [];
    const keyOne = KEY_ONE.key;
    let cfg = config([{ id: "usb", dir: dirA }], backupKeyFields(KEY_ONE));
    const next = nextRun();
    const sup = await supervisor(() => cfg, logs, undefined, undefined, next);
    try {
      await sup.reload();
      await poll(() =>
        count(logs, "backup.destination_failed", "usb") > 0 && !sup.running ? true : undefined,
      );

      const dueAt = await next.read();
      holdListingA = true;
      const reading = sup.status();
      await listingA.reached;

      cfg = config([{ id: "usb", dir: dirB }], backupKeyFields(KEY_TWO));
      failPut = false;
      await sup.reload();
      await poll(async () => ((await sup.status()).archiveUnderCurrentKey ? true : undefined));

      listingA.release();
      const overlapped = await reading;
      if (!overlapped.backupStatus.configured) throw new Error("not configured");
      expect({
        fingerprint: overlapped.keyFingerprint,
        folders: overlapped.destinations,
        archive: overlapped.archiveUnderCurrentKey,
        usb: byId(overlapped.backupStatus.destinations, "usb"),
      }).toEqual({
        fingerprint: keyFingerprint(keyOne),
        folders: [{ id: "usb", kind: "local-fs", dir: dirA }],
        archive: false,
        usb: {
          id: "usb",
          dueAt,
          lastBackupAt: null,
          lastBackupStartedAt: null,
          ageSeconds: null,
          stale: true,
          readErrorCode: null,
          storedUnderCurrentKey: false,
          uploadErrorCode: "backup.destination_key_invalid",
          pruneErrorCode: null,
        },
      });
    } finally {
      listingA.release();
      await sup.stop();
    }
  }, 60_000);

  it("after a stop, closes each destination it built for a status read once the read has settled", async () => {
    const closed: string[] = [];
    vi.spyOn(LocalFsBackend.prototype, "list").mockImplementation(function (
      this: LocalFsBackend,
      _prefix,
      call,
    ) {
      return this.id === "remote" ? stall(call) : Promise.resolve([]);
    });
    vi.spyOn(LocalFsBackend.prototype, "close").mockImplementation(function (this: LocalFsBackend) {
      closed.push(this.id);
      if (this.id === "local") throw new AppError("backup.reload_in_progress", {});
    });
    const logs: LogLine[] = [];
    const cfg = config([
      { id: "local", dir: await tempDir("waitron-bsupnet-local-") },
      { id: "remote", dir: await tempDir("waitron-bsupnet-remote-") },
    ]);
    const sup = await supervisor(() => cfg, logs, 100);
    await sup.reload();
    await sup.stop();
    closed.length = 0;
    const s = await sup.status();
    expect(s.backupStatus.configured).toBe(true);
    expect(closed.sort()).toEqual(["local", "remote"]);
    expect(logs).toContainEqual({
      level: "warn",
      event: "backup.destination_close_failed",
      fields: { destination: "local", errorCode: "backup.reload_in_progress" },
    });
  }, 60_000);

  it("after a stop, answers at the read limit but closes a destination only once its late listing has settled", async () => {
    const events: string[] = [];
    const realList = LocalFsBackend.prototype.list;
    vi.spyOn(LocalFsBackend.prototype, "list").mockImplementation(function (
      this: LocalFsBackend,
      prefix,
      call,
    ) {
      if (this.id !== "remote") return realList.call(this, prefix, call);
      return new Promise((_resolve, reject) => {
        call.signal.addEventListener(
          "abort",
          () => {
            events.push("listing aborted");
            setTimeout(() => {
              events.push("listing settled");
              reject(new Error("stopped late"));
            }, 2_000);
          },
          { once: true },
        );
      });
    });
    vi.spyOn(LocalFsBackend.prototype, "close").mockImplementation(function (this: LocalFsBackend) {
      events.push(`${this.id} closed`);
    });
    const logs: LogLine[] = [];
    const cfg = config([
      { id: "local", dir: await tempDir("waitron-bsupnet-local-") },
      { id: "remote", dir: await tempDir("waitron-bsupnet-remote-") },
    ]);
    const sup = await supervisor(() => cfg, logs, 100);
    await sup.reload();
    await sup.stop();
    events.length = 0;

    const started = Date.now();
    const s = await sup.status();
    events.push("status returned");
    expect(Date.now() - started).toBeLessThan(1_000);
    if (!s.backupStatus.configured) throw new Error("not configured");
    expect(byId(s.backupStatus.destinations, "remote").readErrorCode).toBe(
      "backup.destination_timed_out",
    );
    await poll(() => (events.includes("remote closed") ? true : undefined));
    expect(events.filter((e) => e !== "local closed")).toEqual([
      "listing aborted",
      "status returned",
      "listing settled",
      "remote closed",
    ]);
    expect(events).toContain("local closed");
  }, 60_000);

  it("after a stop, a destination whose listing throws before it returns a promise reads with that code, beside a healthy sibling, and is closed", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    const closed: string[] = [];
    vi.spyOn(LocalFsBackend.prototype, "close").mockImplementation(function (this: LocalFsBackend) {
      closed.push(this.id);
    });
    const logs: LogLine[] = [];
    const cfg = config([
      { id: "local", dir: await tempDir("waitron-bsupnet-local-") },
      { id: "remote", dir: await tempDir("waitron-bsupnet-remote-") },
    ]);
    let throwOnList = false;
    const sup = await supervisor(() => cfg, logs, 100, undefined, {
      buildBackend: (dest) => {
        const backend = buildBackupBackend(dest);
        if (throwOnList && dest.id === "local") backend.list = async () => [];
        if (throwOnList && dest.id === "remote")
          backend.list = () => {
            throw new AppError("backup.destination_key_invalid", { field: "prefix" });
          };
        return backend;
      },
    });
    try {
      await sup.reload();
      await sup.stop();
      closed.length = 0;
      throwOnList = true;

      const s = await sup.status();
      if (!s.backupStatus.configured) throw new Error("not configured");
      expect(byId(s.backupStatus.destinations, "remote").readErrorCode).toBe(
        "backup.destination_key_invalid",
      );
      expect(byId(s.backupStatus.destinations, "local").readErrorCode).toBeNull();
      await poll(() => (closed.length === 2 ? true : undefined));
      expect(closed.sort()).toEqual(["local", "remote"]);
      // Past the read limit, where an unobserved timer rejection would surface.
      await new Promise((r) => setTimeout(r, 300));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  }, 60_000);

  it("reports an archive under the current key once one destination stored, while a sibling's upload is still stalled", async () => {
    const realPut = LocalFsBackend.prototype.putFile;
    const remoteUpload = gate();
    vi.spyOn(LocalFsBackend.prototype, "putFile").mockImplementation(function (
      this: LocalFsBackend,
      key,
      path,
      call,
    ) {
      if (this.id !== "remote") return realPut.call(this, key, path, call);
      remoteUpload.entered();
      return stall(call);
    });
    const logs: LogLine[] = [];
    const cfg = config([
      { id: "local", dir: await tempDir("waitron-bsupnet-local-") },
      { id: "remote", dir: await tempDir("waitron-bsupnet-remote-") },
    ]);
    const sup = await supervisor(() => cfg, logs);
    try {
      await sup.reload();
      await remoteUpload.reached;
      await poll(() =>
        count(logs, "backup.destination_completed", "local") > 0 ? true : undefined,
      );
      const { status, destinations: ds } = await destinations(sup);
      expect(count(logs, "backup.destination_failed", "remote")).toBe(0);
      expect({
        archive: status.archiveUnderCurrentKey,
        local: byId(ds, "local").storedUnderCurrentKey,
        remote: byId(ds, "remote").storedUnderCurrentKey,
      }).toEqual({ archive: true, local: true, remote: false });
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("a destination whose upload stored reads stored while its own pruning is stalled, and keeps it when the pruning times out", async () => {
    const realList = LocalFsBackend.prototype.list;
    const prune = gate();
    let lists = 0;
    vi.spyOn(LocalFsBackend.prototype, "list").mockImplementation(function (
      this: LocalFsBackend,
      prefix,
      call,
    ) {
      // The sweep's pruning lists first; the status reads after it list for real.
      if (lists++ === 0) {
        prune.entered();
        return stall(call);
      }
      return realList.call(this, prefix, call);
    });
    const logs: LogLine[] = [];
    const dir = await tempDir("waitron-bsupnet-local-");
    const sup = await supervisor(
      () => config([{ id: "local", dir }], { destinationTimeoutMs: 1_500 }),
      logs,
    );
    const local = async () => {
      const { status, destinations: ds } = await destinations(sup);
      const d = byId(ds, "local");
      return {
        archive: status.archiveUnderCurrentKey,
        stored: d.storedUnderCurrentKey,
        upload: d.uploadErrorCode,
        prune: d.pruneErrorCode,
      };
    };
    try {
      await sup.reload();
      await prune.reached;
      expect(await local()).toEqual({ archive: true, stored: true, upload: null, prune: null });
      expect(count(logs, "backup.destination_prune_failed", "local")).toBe(0);

      await poll(() =>
        count(logs, "backup.destination_prune_failed", "local") > 0 ? true : undefined,
      );
      expect(await local()).toEqual({
        archive: true,
        stored: true,
        upload: null,
        prune: "backup.destination_timed_out",
      });
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("after a stop, a destination that cannot be built reads stale with its code beside the others, and every one that was built is closed", async () => {
    const closed: string[] = [];
    vi.spyOn(LocalFsBackend.prototype, "close").mockImplementation(function (this: LocalFsBackend) {
      closed.push(this.id);
    });
    let failRemote = false;
    const logs: LogLine[] = [];
    const cfg = config([
      { id: "local", dir: await tempDir("waitron-bsupnet-local-") },
      { id: "remote", dir: await tempDir("waitron-bsupnet-remote-") },
      { id: "usb", dir: await tempDir("waitron-bsupnet-usb-") },
    ]);
    const sup = await supervisor(() => cfg, logs, undefined, undefined, {
      buildBackend: (dest) => {
        if (failRemote && dest.id === "remote")
          throw new AppError("backup.destination_key_invalid", { field: "prefix" });
        return buildBackupBackend(dest);
      },
    });
    await sup.reload();
    await sup.stop();
    closed.length = 0;
    failRemote = true;

    const s = await sup.status();
    if (!s.backupStatus.configured) throw new Error("not configured");
    expect(s.backupStatus.destinations.map((d) => d.id)).toEqual(["local", "remote", "usb"]);
    expect(byId(s.backupStatus.destinations, "remote")).toEqual(
      expect.objectContaining({
        lastBackupAt: null,
        lastBackupStartedAt: null,
        ageSeconds: null,
        stale: true,
        readErrorCode: "backup.destination_key_invalid",
      }),
    );
    expect(byId(s.backupStatus.destinations, "local").readErrorCode).toBeNull();
    expect(byId(s.backupStatus.destinations, "usb").readErrorCode).toBeNull();
    expect(closed.sort()).toEqual(["local", "usb"]);
  }, 60_000);
});

describe("BackupSupervisor keeps one status client per destination", () => {
  /** Every destination client built, the sweep's and the status reads' alike, in build order. */
  function recording() {
    const built: { id: string; dir: string; closed: boolean }[] = [];
    const buildBackend: BackupSupervisorDeps["buildBackend"] = (dest) => {
      const backend = buildBackupBackend(dest);
      const record = { id: dest.id, dir: dest.kind === "local-fs" ? dest.dir : "", closed: false };
      built.push(record);
      const close = backend.close.bind(backend);
      backend.close = () => {
        record.closed = true;
        close();
      };
      return backend;
    };
    return { built, buildBackend };
  }

  it("reuses the status client across reads, replaces it when the settings change, and closes it when the destination goes and when the server stops", async () => {
    const { built, buildBackend } = recording();
    const dirA = await tempDir("waitron-bsupnet-a-");
    const dirB = await tempDir("waitron-bsupnet-b-");
    const dirC = await tempDir("waitron-bsupnet-c-");
    let cfg = config([{ id: "usb", dir: dirA }]);
    const logs: LogLine[] = [];
    const sup = await supervisor(() => cfg, logs, undefined, undefined, { buildBackend });
    try {
      await sup.reload();
      const sweepBuilds = built.length;
      await destinations(sup);
      await destinations(sup);
      await destinations(sup);
      const statusUsbA = built.slice(sweepBuilds);
      expect(statusUsbA.map(({ id, dir, closed }) => ({ id, dir, closed }))).toEqual([
        { id: "usb", dir: dirA, closed: false },
      ]);

      // Same settings again: the reload's sweep builds anew, the status client stays.
      await sup.reload();
      await destinations(sup);
      expect(built.filter((b) => b.dir === dirA && b.closed === false)).toHaveLength(2);
      expect(statusUsbA[0]!.closed).toBe(false);

      cfg = config([
        { id: "usb", dir: dirB },
        { id: "spare", dir: dirC },
      ]);
      await sup.reload();
      await destinations(sup);
      await poll(() => (statusUsbA[0]!.closed ? true : undefined));
      const statusSpare = built.filter((b) => b.id === "spare").at(-1)!;
      const statusUsbB = built.filter((b) => b.dir === dirB).at(-1)!;

      cfg = config([{ id: "usb", dir: dirB }]);
      await sup.reload();
      await poll(() => (statusSpare.closed ? true : undefined));
      expect(statusUsbB.closed).toBe(false);

      await sup.stop();
      await poll(() => (statusUsbB.closed ? true : undefined));
      expect(built.every(({ closed }) => closed)).toBe(true);
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("keeps the status client on a box that is not the primary, whose status still reads the destinations", async () => {
    const { built, buildBackend } = recording();
    const cfg = config([{ id: "usb", dir: await tempDir("waitron-bsupnet-a-") }]);
    const logs: LogLine[] = [];
    let role: ReturnType<BackupSupervisorDeps["readSingletonRole"]> = "primary";
    const sup = await supervisor(() => cfg, logs, undefined, undefined, {
      buildBackend,
      readSingletonRole: () => role,
    });
    try {
      await sup.reload();
      const sweepBuilds = built.length;
      await destinations(sup);
      const statusClient = built[sweepBuilds]!;

      role = "secondary";
      await sup.reload();
      expect(sup.current().enabled).toBe(false);
      await new Promise((r) => setTimeout(r, 50));
      expect(statusClient.closed).toBe(false);

      await destinations(sup);
      expect(built).toHaveLength(sweepBuilds + 1);
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("closes the status client when a reload cannot open the venue and so leaves backups off", async () => {
    const { built, buildBackend } = recording();
    const cfg = config([{ id: "usb", dir: await tempDir("waitron-bsupnet-a-") }]);
    const logs: LogLine[] = [];
    let opens = 0;
    const sup = await supervisor(() => cfg, logs, undefined, undefined, {
      buildBackend,
      openVenue: async (dir) => {
        opens += 1;
        if (opens > 1) throw new Error("venue will not open");
        return openVenueDatabase(dir);
      },
    });
    try {
      await sup.reload();
      const sweepBuilds = built.length;
      await destinations(sup);
      const statusClient = built[sweepBuilds]!;
      expect(statusClient.closed).toBe(false);

      await sup.reload();
      expect(logs.some((l) => l.event === "backup.disabled_open_failed")).toBe(true);
      await poll(() => (statusClient.closed ? true : undefined));
    } finally {
      await sup.stop();
    }
  }, 60_000);
});
