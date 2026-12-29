import { savedBackupConfirmation } from "./backup-confirmation.js";
import { supervisorWithJob } from "./testing/backup-supervisor.js";
import { createJobRunner } from "./job-runner.js";
import { BACKUP_NODE_ID } from "./testing/backup-node.js";
// The supervisor's lifecycle against a REAL migrated venue directory.
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import * as store from "@waitron/store";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  openVenueDatabase,
  nodes,
  runMigrations,
  withTransaction,
  type SingletonRole,
  type VenueDatabase,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { BACKUP_ROOM_NOTE_FILE } from "@waitron/provisioning";
import { readBackupRoomNote } from "./backup-room-note.js";
import {
  backupAlertSource,
  recordBackupOutcome,
  type BackupOutcomeHolder,
} from "./alert-sources.js";
import type { ArchiveSettings } from "./archive-settings.js";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { gunzipSync } from "node:zlib";
import { decryptArtifactUnderBackupKey } from "./artifact-cipher.js";
import { decryptBackupFile, readArtifactFileHeader } from "./artifact-cipher-file.js";
import { makeMasterKey } from "@waitron/credentials";
import * as shutdownBackup from "./admin-shutdown-backup.js";
import * as placement from "./backup-data-placement.js";
import { holdRecoveryKey } from "./testing/recovery-key.js";
import { backupKeyEnv, heldBackupKey } from "./testing/backup-key.js";
import { mintMasterKey } from "./testing/master-key.js";
import { unpackArchive } from "./backup-archive.js";
import { buildBackupBackend } from "./backup-backends.js";
import { loadBackupSettings, resolveBackupConfig, type BackupConfig } from "./backup-config.js";
import type { LatestClockStep } from "./backup-sweep.js";
import { backupArchiveKey, parseBackupArchiveKey } from "./backup-keys.js";
import { createStagingTurn } from "./backup-staging-turn.js";
import {
  BackupSupervisor,
  backupsJob,
  keyFingerprint,
  type BackupSupervisorDeps,
} from "./backup-supervisor.js";
import { LocalFsBackend } from "./local-fs-backend.js";
import { START_FREE_SPACE_FLOOR } from "./start-space.js";
import type { BackupDestination, StorageBackend } from "./storage-backend.js";
import { ALL_MODULES } from "./modules.js";
import { RECOVERY_FILES } from "./state-secrets.js";
import { LiveEvents } from "./live-api.js";
import { AppError } from "@waitron/shared";
import * as cloudArchive from "./cloud-archive-target.js";
import "./errors.js";

vi.mock("node:fs/promises", { spy: true });
afterEach(() => {
  vi.mocked(fs.rename).mockReset();
  vi.restoreAllMocks();
});

// Migrated once and COPIED per test: the sweep only reads the database and copies the file.
let templateDir: string;
const scratch: string[] = [];

function gate<T = void>() {
  let release!: () => void;
  let entered!: (value: T) => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const reached = new Promise<T>((resolve) => {
    entered = resolve;
  });
  return { release, entered, released, reached };
}

async function makeVenueDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "waitron-bsup-venue-"));
  scratch.push(dir);
  await cp(templateDir, dir, { recursive: true });
  return dir;
}

beforeAll(async () => {
  templateDir = await mkdtemp(join(tmpdir(), "waitron-bsup-template-"));
  scratch.push(templateDir);
  const store = await openVenueDatabase(templateDir);
  try {
    for (const options of migrationOptionsFor(manifestSets(), null)) {
      await runMigrations(store.venue, options);
    }
    await mintMasterKey(store.venue, { bytes: SUPERVISOR_MASTER_KEY });
  } finally {
    // Closed before anything copies the directory, so the copy is not taken mid-write.
    await store.close();
  }
}, 120_000);

const SUPERVISOR_MASTER_KEY = makeMasterKey();
const KEY_RECORDS = [
  heldBackupKey(SUPERVISOR_MASTER_KEY, 1),
  heldBackupKey(SUPERVISOR_MASTER_KEY, 2),
];
const STRONG_KEY_1 = KEY_RECORDS[0]!.key;
const STRONG_KEY_2 = KEY_RECORDS[1]!.key;
/** Opens an archive's bytes under backup key text, as the box holds it. */
const openUnder = (bytes: Uint8Array, key: string) =>
  decryptArtifactUnderBackupKey(bytes, Buffer.from(key, "base64url"));

type LogLine = { level: string; event: string };

interface Refs {
  config: BackupConfig | undefined;
  role: SingletonRole;
  venueDir: string;
  logs: LogLine[];
}

async function makeStateDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "waitron-bsup-state-"));
  scratch.push(dir);
  await mkdir(join(dir, "tls"), { recursive: true });
  // `collectStateSecrets` fails the tick unless every RECOVERY_FILES path exists.
  for (const rel of RECOVERY_FILES) await writeFile(join(dir, rel), `dummy ${rel}`);
  return dir;
}

async function makeDestDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "waitron-bsup-dest-"));
  scratch.push(dir);
  return dir;
}

function localFsConfig(dirs: string[], recoveryKey: string): BackupConfig {
  const record = KEY_RECORDS.find((held) => held.key === recoveryKey)!;
  return {
    revision: undefined,
    enabled: true,
    destinations: dirs.map((dir, i) => ({
      kind: "local-fs",
      id: i === 0 ? "primary" : `d${i}`,
      dir,
    })),
    recoveryKey,
    schedule: { kind: "interval", ms: 60 * 60 * 1000 }, // hourly: one immediate copy, then it sleeps
    retain: 7,
    retainDays: 30,
    staleAfterMs: 2 * 24 * 60 * 60 * 1000,
    destinationTimeoutMs: 15 * 60 * 1000,
    keyRotatedAt: undefined,
    keyNumber: record.keyNumber,
    masterKeyId: record.masterKeyId,
    masterKeyDay: record.masterKeyDay,
  };
}

function makeSupervisor(
  refs: Refs,
  stateDir: string,
  overrides: Partial<BackupSupervisorDeps> = {},
): BackupSupervisor {
  return supervisorWithJob({
    nodeId: BACKUP_NODE_ID,
    buildConfig: async () => refs.config,

    readSingletonRole: () => refs.role,
    venueDir: refs.venueDir,
    modules: ALL_MODULES,
    environment: "production",
    stateDir,
    jitterSeed: "seed",
    readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
    log: (level, event) => refs.logs.push({ level, event }),
    ...overrides,
  });
}

async function listArchives(dir: string): Promise<string[]> {
  const names = await readdir(dir).catch(() => [] as string[]);
  return names.filter((n) => n.startsWith("waitron-") && n.endsWith(".backup.enc")).sort();
}

async function poll<T>(fn: () => Promise<T | undefined>, timeoutMs = 20_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v !== undefined) return v;
    if (Date.now() >= end) throw new Error("poll timed out");
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function waitForArchive(dir: string): Promise<string[]> {
  return poll(async () => {
    const arch = await listArchives(dir);
    return arch.length > 0 ? arch : undefined;
  });
}

// The archive is visible in the folder a moment before the sweep reports it stored.
async function waitForArchiveUnderCurrentKey(sup: BackupSupervisor): Promise<void> {
  await poll(async () => ((await sup.status()).archiveUnderCurrentKey ? true : undefined));
}

async function waitForEvent(refs: Refs, event: string): Promise<void> {
  await poll(async () => (refs.logs.some((l) => l.event === event) ? true : undefined));
}

afterAll(async () => {
  for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

it.each(["failed upload", "damaged copy"] as const)(
  "retains the earlier archive after a shutdown backup has a %s",
  async (failure) => {
    const folder = await makeDestDir();
    const stateDir = await makeStateDir();
    const config = { ...localFsConfig([folder], STRONG_KEY_1), retain: 1 };
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    const backend = new (class extends LocalFsBackend {
      override async getFile(
        key: string,
        output: string,
        call: Parameters<StorageBackend["getFile"]>[2],
      ) {
        await super.getFile(key, output, call);
        await truncate(output, 1);
      }
    })("primary", folder);
    const sup = new BackupSupervisor({
      buildConfig: async () => config,
      readSingletonRole: () => "primary",
      venueDir: await makeVenueDir(),
      modules: ALL_MODULES,
      environment: "production",
      stateDir,
      nodeId: BACKUP_NODE_ID,
      jitterSeed: "shutdown",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      buildBackend: () => backend,
      outcomes,
      log: () => {},
    });
    try {
      await sup.reload();
      await sup.runNow();
      const [previous] = await listArchives(folder);
      expect(previous).toBeDefined();
      if (failure === "failed upload") {
        const refused = new AppError("backup.destination_timed_out", { timeoutMs: 10 });
        vi.spyOn(backend, "putFile").mockRejectedValueOnce(refused);
        await expect(sup.runForShutdown(new AbortController().signal, null)).rejects.toBe(refused);
        expect(outcomes.failed.has("primary")).toBe(true);
        expect(await listArchives(folder)).toEqual([previous]);
        return;
      }
      await expect(sup.runForShutdown(new AbortController().signal, null)).rejects.toMatchObject({
        code: "backup.archive_invalid",
        params: { reason: "read_back_mismatch" },
      });
      expect(await listArchives(folder)).toEqual(expect.arrayContaining([previous]));
      expect(await listArchives(folder)).toHaveLength(2);
    } finally {
      await sup.stop();
    }
  },
);

it("rehearses placement of only the shutdown archive database and clears the copy", async () => {
  const folder = await makeDestDir();
  const { sup, restoreScratch, outcomes } = await shutdownSupervisor([folder]);
  const { rm: remove } = await vi.importActual<typeof fs>("node:fs/promises");
  let rehearsalState: string[] | undefined;
  vi.spyOn(fs, "rm").mockImplementation(async (path, options) => {
    if (dirname(String(path)) === restoreScratch)
      rehearsalState = await readdir(join(String(path), "state"));
    await remove(path, options);
  });
  try {
    await sup.runForShutdown(new AbortController().signal, null);
    expect(await listArchives(folder)).toHaveLength(1);
    expect(outcomes.failed.has("primary")).toBe(false);
    expect(rehearsalState).toEqual([]);
    expect(await readdir(restoreScratch)).toEqual([]);
  } finally {
    await sup.stop();
  }
});

it("keeps one staged shutdown archive until the upload and readback finish", async () => {
  const folder = await makeDestDir();
  const { sup, backends, restoreScratch } = await shutdownSupervisor([folder]);
  const backend: StorageBackend = backends[0]!;
  const choice = gate();
  const put = backend.putFile.bind(backend);
  const calls = vi.spyOn(backend, "putFile").mockImplementation(async (key, source, call) => {
    await call.onUploadTimeout?.(call.signal);
    await put(key, source, call);
  });
  const readBack = vi.spyOn(backend, "getFile");
  let running: Promise<void> | undefined;
  try {
    await sup.runNow();
    expect(calls.mock.calls[0]?.[2]).toEqual({ signal: expect.any(AbortSignal) });
    const waiting = gate<"waiting">();
    running = sup.runForShutdown(new AbortController().signal, null, async () => {
      waiting.entered("waiting");
      await choice.released;
    });
    expect(await Promise.race([waiting.reached, running.then(() => "done")])).toBe("waiting");
    expect(calls).toHaveBeenCalledTimes(2);
    const source = calls.mock.calls[1]![1];
    expect((await stat(source)).size).toBeGreaterThan(0);
    expect(readBack).not.toHaveBeenCalled();
    choice.release();
    await running;
    expect(calls).toHaveBeenCalledTimes(2);
    expect(readBack).toHaveBeenCalledWith(
      calls.mock.calls[1]![0],
      expect.any(String),
      expect.anything(),
    );
    await expect(stat(source)).rejects.toHaveProperty("code", "ENOENT");
    expect(await readdir(restoreScratch)).toEqual([]);
  } finally {
    choice.release();
    await running?.catch(() => {});
    await sup.stop();
  }
});

async function shutdownSupervisor(
  folders: string[],
  statfs?: BackupSupervisorDeps["statfs"],
  secondDestination?: BackupConfig["destinations"][number],
) {
  const stateDir = await makeStateDir();
  const venueDir = await makeVenueDir();
  const venue = await openVenueDatabase(venueDir);
  try {
    await withTransaction(venue.venue, (tx) =>
      tx.insert(nodes).values({ id: BACKUP_NODE_ID, name: "Shutdown box" }),
    );
  } finally {
    await venue.close();
  }
  await writeFile(join(stateDir, "trading.env"), `WAITRON_NODE_ID=${BACKUP_NODE_ID}\n`);
  await writeFile(
    join(stateDir, "secrets.env"),
    `WAITRON_CREDENTIALS_KEY=${Buffer.alloc(32, 5).toString("base64")}\n`,
  );
  await holdRecoveryKey(stateDir, STRONG_KEY_1);
  const outcomes: BackupOutcomeHolder = {
    failed: new Map([["primary", { at: new Date().toISOString() }]]),
  };
  const backends = folders.map(
    (folder, index) => new LocalFsBackend(index ? `d${index}` : "primary", folder),
  );
  const config = localFsConfig(folders, STRONG_KEY_1);
  if (secondDestination !== undefined) config.destinations[1] = secondDestination;
  const sup = new BackupSupervisor({
    buildConfig: async () => ({ ...config, retain: 1 }),
    readSingletonRole: () => "primary",
    venueDir,
    modules: ALL_MODULES,
    environment: "production",
    stateDir,
    nodeId: BACKUP_NODE_ID,
    jitterSeed: "shutdown",
    outcomes,
    statfs,
    buildBackend: (dest) => backends.find((backend) => backend.id === dest.id)!,
    readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
    log: () => {},
  });
  await sup.reload();
  return {
    sup,
    backends,
    stateDir,
    restoreScratch: join(stateDir, "scratch", "restore"),
    outcomes,
  };
}

describe("multi-destination shutdown", () => {
  const outside: BackupConfig["destinations"][number] = {
    id: "d1",
    kind: "s3",
    bucket: {
      region: "eu-north-1",
      bucket: "evening-backups",
      prefix: "restaurant",
      accessKeyId: "test-key-id",
      secretAccessKey: "test-secret-key",
    },
  };

  it("confirms a checked outside backup only after readback succeeds", async () => {
    const { sup, backends, stateDir } = await shutdownSupervisor(
      [await makeDestDir(), await makeDestDir()],
      undefined,
      outside,
    );
    try {
      vi.spyOn(backends[1]!, "getFile").mockRejectedValueOnce(new Error("unreadable"));
      const run = () => sup.runForShutdown(new AbortController().signal, null);
      await expect(run()).rejects.toThrow("unreadable");
      expect(await savedBackupConfirmation(stateDir)).toBeNull();
      await run();
      expect(await savedBackupConfirmation(stateDir)).toEqual(expect.any(String));
    } finally {
      await sup.stop();
    }
  });

  it("remembers only a successful outside capture when the local copy keeps working", async () => {
    const { sup, backends, stateDir } = await shutdownSupervisor(
      [await makeDestDir(), await makeDestDir()],
      undefined,
      outside,
    );
    try {
      const file = join(stateDir, store.BACKUP_CONFIRMATION_FILE);
      const put = vi.spyOn(backends[1]!, "putFile").mockRejectedValueOnce(new Error("offline"));
      await sup.runNow();
      expect(existsSync(file)).toBe(false);
      await sup.runNow();
      const saved = await savedBackupConfirmation(stateDir);
      const listing = vi
        .spyOn(backends[1]!, "list")
        .mockImplementation(() => new Promise<never>(() => {}));
      expect(await sup.lastOutsideBackup()).toBe(saved);
      expect(listing).not.toHaveBeenCalled();
      expect(saved?.slice(0, 19)).toBe(
        parseBackupArchiveKey(put.mock.calls[1]![0])!.timestamp.toISOString().slice(0, 19),
      );
    } finally {
      await sup.stop();
    }
  });

  it("checks both saved copies with one rehearsal and cleans up before the next read", async () => {
    const folders = [await makeDestDir(), await makeDestDir()];
    const {
      sup,
      backends: [first, second],
      restoreScratch,
    } = await shutdownSupervisor(folders);
    const place = vi.spyOn(placement, "placeBackupData");
    const get = second!.getFile.bind(second!);
    const secondRead = vi
      .spyOn(second!, "getFile")
      .mockImplementation(async (key, output, call) => {
        expect(await readdir(restoreScratch)).toEqual([basename(dirname(output))]);
        expect(place).toHaveBeenCalledTimes(1);
        await get(key, output, call);
      });
    const firstRead = vi.spyOn(first!, "getFile");
    try {
      await sup.runForShutdown(new AbortController().signal, null);
      const [key] = await listArchives(folders[0]!);
      expect(key).toBeDefined();
      expect(await listArchives(folders[1]!)).toEqual([key]);
      expect(firstRead).toHaveBeenCalledWith(key, expect.any(String), expect.anything());
      expect(secondRead).toHaveBeenCalledWith(key, expect.any(String), expect.anything());
      expect(await readFile(join(folders[1]!, key!))).toEqual(
        await readFile(join(folders[0]!, key!)),
      );
      expect(place).toHaveBeenCalledTimes(1);
      expect(await readdir(restoreScratch)).toEqual([]);
    } finally {
      await sup.stop();
    }
  });

  it("waits for the busy run and requires a fresh remote upload even when the folder succeeds", async () => {
    let full = false;
    const folders = [await makeDestDir(), await makeDestDir()];
    const {
      sup,
      backends: [first, second],
    } = await shutdownSupervisor(
      folders,
      async () => ({ bavail: full ? 0 : 1_000_000_000, frsize: 4096 }),
      outside,
    );
    const signal = new AbortController().signal;
    try {
      const local = vi.spyOn(first!, "putFile");
      const remote = vi.spyOn(second!, "putFile");
      const earlier = sup.runNow();
      const upgrade = sup.runForUpgrade(signal);
      await earlier;
      expect(await upgrade).toBe(true);
      expect(remote).toHaveBeenCalledTimes(2);
      full = true;
      expect(await sup.runForUpgrade(signal)).toBe(false);
      expect(remote).toHaveBeenCalledTimes(2);
      full = false;
      remote.mockRejectedValue(new Error("offline"));
      expect(await sup.runForUpgrade(signal)).toBe(false);
      expect(local).toHaveBeenCalledTimes(3);
    } finally {
      await sup.stop();
    }
  });

  it("refuses a second destination's upload failure and keeps earlier copies across retries", async () => {
    const folders = [await makeDestDir(), await makeDestDir()];
    const {
      sup,
      backends: [first, second],
    } = await shutdownSupervisor(folders, undefined, outside);
    const refused = new AppError("backup.destination_timed_out", { timeoutMs: 10 });
    const readBack = vi.spyOn(first!, "getFile");
    try {
      await sup.runNow();
      const previous = await listArchives(folders[0]!);
      expect(previous).toHaveLength(1);
      vi.spyOn(second!, "putFile").mockRejectedValue(refused);
      const failedDestination = vi.fn();
      for (const count of [2, 3]) {
        failedDestination.mockClear();
        await expect(
          sup.runForShutdown(new AbortController().signal, null, undefined, failedDestination),
        ).rejects.toBe(refused);
        expect(failedDestination.mock.calls).toEqual([["evening-backups/restaurant/"]]);
        const archives = await listArchives(folders[0]!);
        expect(archives).toEqual(expect.arrayContaining(previous));
        expect(archives).toHaveLength(count);
      }
      expect(await listArchives(folders[1]!)).toEqual(previous);
      expect(readBack).not.toHaveBeenCalled();
      expect((await sup.status()).backupStatus).toMatchObject({
        destinations: [expect.anything(), { id: "d1", uploadErrorCode: refused.code }],
      });
    } finally {
      await sup.stop();
    }
  });

  it("reports the first failing destination in configuration order", async () => {
    const folders = [await makeDestDir(), await makeDestDir()];
    const {
      sup,
      backends: [first, second],
    } = await shutdownSupervisor(folders);
    const firstError = new AppError("backup.destination_timed_out", { timeoutMs: 10 });
    const secondError = new AppError("backup.destination_object_too_large", { maxBytes: 1 });
    const failed: string[] = [];
    vi.spyOn(first!, "putFile").mockImplementation(async () => {
      await new Promise<void>((resolve) => setImmediate(resolve));
      failed.push("first");
      throw firstError;
    });
    vi.spyOn(second!, "putFile").mockImplementation(async () => {
      failed.push("second");
      throw secondError;
    });
    try {
      const failedDestination = vi.fn();
      await expect(
        sup.runForShutdown(new AbortController().signal, null, undefined, failedDestination),
      ).rejects.toBe(firstError);
      expect(failedDestination.mock.calls).toEqual([[folders[0]]]);
      expect(failed).toEqual(["second", "first"]);
    } finally {
      await sup.stop();
    }
  });

  it("needs rehearsal space for the first read and only ciphertext space for the next", async () => {
    const rehearse = vi.spyOn(shutdownBackup, "rehearseShutdownBackup");
    let rehearsalShortfall = 1;
    let ciphertextShortfall = 0;
    const {
      sup,
      backends: [first, second],
    } = await shutdownSupervisor([await makeDestDir(), await makeDestDir()], async (dir) => {
      if (!basename(dir).startsWith("shutdown-"))
        return { frsize: 1, bavail: Number.MAX_SAFE_INTEGER };
      const [{ bytes, plaintextBytes }] = rehearse.mock.lastCall!;
      const available =
        firstRead.mock.calls.length === 0
          ? 2 * (bytes + plaintextBytes) - rehearsalShortfall
          : bytes - ciphertextShortfall;
      return { frsize: 1, bavail: START_FREE_SPACE_FLOOR + available };
    });
    const firstRead = vi.spyOn(first!, "getFile");
    const secondRead = vi.spyOn(second!, "getFile");
    try {
      await expect(sup.runForShutdown(new AbortController().signal, null)).rejects.toMatchObject({
        code: "backup.staging_space_low",
      });
      expect(firstRead).not.toHaveBeenCalled();
      rehearsalShortfall = 0;
      ciphertextShortfall = 1;
      const failedDestination = vi.fn();
      await expect(
        sup.runForShutdown(new AbortController().signal, null, undefined, failedDestination),
      ).rejects.toMatchObject({ code: "backup.staging_space_low" });
      expect(failedDestination).not.toHaveBeenCalled();
      expect(firstRead).toHaveBeenCalledOnce();
      expect(secondRead).not.toHaveBeenCalled();
      firstRead.mockClear();
      ciphertextShortfall = 0;
      await sup.runForShutdown(new AbortController().signal, null);
    } finally {
      await sup.stop();
    }
  });

  it.each([
    { problem: "same-length corruption at the first destination", index: 0, readFails: false },
    { problem: "same-length corruption at the second destination", index: 1, readFails: false },
    { problem: "a failed read from the second destination", index: 1, readFails: true },
  ])("names the destination on $problem", async ({ index, readFails }) => {
    const folders = [await makeDestDir(), await makeDestDir()];
    const { sup, backends, restoreScratch } = await shutdownSupervisor(folders);
    const backend = backends[index]!;
    const get = backend.getFile.bind(backend);
    vi.spyOn(backend, "getFile").mockImplementation(async (key, output, call) => {
      if (readFails) throw new AppError("backup.destination_timed_out", { timeoutMs: 10 });
      await get(key, output, call);
      const bytes = await readFile(output);
      bytes[0] = bytes[0]! ^ 1;
      await writeFile(output, bytes);
    });
    try {
      const failedDestination = vi.fn();
      await expect(
        sup.runForShutdown(new AbortController().signal, null, undefined, failedDestination),
      ).rejects.toMatchObject(
        readFails
          ? { code: "backup.destination_timed_out", params: { timeoutMs: 10 } }
          : { code: "backup.archive_invalid", params: { reason: "read_back_mismatch" } },
      );
      expect(failedDestination.mock.calls).toEqual([[folders[index]]]);
      expect(await readdir(restoreScratch)).toEqual([]);
    } finally {
      await sup.stop();
    }
  });

  it("cancels during the second read and lets it settle before cleaning up", async () => {
    const {
      sup,
      backends: [, second],
      restoreScratch,
    } = await shutdownSupervisor([await makeDestDir(), await makeDestDir()]);
    const reading = gate<string>();
    const cancelled = gate();
    const remove = vi.spyOn(fs, "rm");
    vi.spyOn(second!, "getFile").mockImplementation(async (_key, output, { signal }) => {
      await writeFile(output, "partial download");
      const abort = () => cancelled.entered();
      signal!.addEventListener("abort", abort, { once: true });
      try {
        reading.entered(output);
        await cancelled.released;
        signal!.throwIfAborted();
      } finally {
        signal!.removeEventListener("abort", abort);
      }
    });
    const controller = new AbortController();
    const failedDestination = vi.fn();
    const shutdown = sup.runForShutdown(controller.signal, null, undefined, failedDestination);
    try {
      const output = await Promise.race([
        reading.reached,
        shutdown.then(() => {
          throw new Error("Read was skipped");
        }),
      ]);
      controller.abort();
      await cancelled.reached;
      await new Promise<void>((resolve) => setImmediate(resolve));
      const removed = () => remove.mock.calls.some(([file]) => file === dirname(output));
      expect(removed()).toBe(false);
      cancelled.release();
      await expect(shutdown).rejects.toMatchObject({ code: "backup.destination_cancelled" });
      expect(failedDestination).not.toHaveBeenCalled();
      expect(removed()).toBe(true);
      expect(await readdir(restoreScratch)).toEqual([]);
    } finally {
      cancelled.release();
      await shutdown.catch(() => {});
      await sup.stop();
    }
  });
});

it.each(["damaged ciphertext", "insufficient rehearsal space"] as const)(
  "removes the candidate download after %s",
  async (failure) => {
    const stateDir = await makeStateDir();
    await expect(
      shutdownBackup.prepareShutdownDownload(
        "checked.backup.enc",
        async (path) => {
          await writeFile(path, "damaged archive");
          return 512;
        },
        {
          stateDir,
          signal: new AbortController().signal,
          recoveryKey: STRONG_KEY_1,
          modules: ALL_MODULES,
          migrationsRoot: null,
          environment: "preproduction",
          log: () => {},
          ...(failure === "insufficient rehearsal space"
            ? { statfs: async () => ({ bavail: 0, frsize: 1 }) }
            : {}),
        },
      ),
    ).rejects.toMatchObject({
      code:
        failure === "insufficient rehearsal space"
          ? "backup.staging_space_low"
          : "backup.archive_invalid",
    });
    expect(await readdir(join(stateDir, "scratch", "restore"))).toEqual([]);
  },
);

describe("BackupSupervisor lifecycle (a real migrated venue directory)", () => {
  it("publishes settings, uploaded archives and destination outcomes", async () => {
    const dest = await makeDestDir();
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const bus = new LiveEvents();
    const snapshots: unknown[] = [];
    const sup = makeSupervisor(refs, await makeStateDir(), { bus });
    bus.subscribe((event) => {
      if (event.kind === "change") snapshots.push({ change: event.change, current: sup.current() });
    });
    try {
      await sup.reload();
      await waitForArchiveUnderCurrentKey(sup);
      await waitForEvent(refs, "backup.destination_completed");
      const stored = await listArchives(dest);
      expect(stored).toHaveLength(1);
      expect(parseBackupArchiveKey(stored[0])?.nodeId).toBe(BACKUP_NODE_ID);
      const status = await sup.status();
      expect(status.backupStatus).toMatchObject({
        configured: true,
        destinations: [{ stale: false }],
      });
    } finally {
      await sup.stop();
    }
    expect(snapshots.length).toBeGreaterThanOrEqual(3);
    expect(snapshots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          change: { resources: [{ type: "backup_status" }] },
          current: expect.objectContaining({ enabled: true }),
        }),
      ]),
    );
  }, 60_000);

  it("a backup file names its master key id, day and N and opens with key N only", async () => {
    const dest = await makeDestDir();
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_2),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const sup = makeSupervisor(refs, await makeStateDir());
    const out = await makeDestDir();
    try {
      await sup.reload();
      await waitForArchiveUnderCurrentKey(sup);
      const [name] = await listArchives(dest);
      const path = join(dest, name!);
      expect(await readArtifactFileHeader(path)).toEqual({
        version: 2,
        masterKeyId: Buffer.from(KEY_RECORDS[1]!.masterKeyId, "hex"),
        keyNumber: 2,
        masterKeyDay: KEY_RECORDS[1]!.masterKeyDay,
      });
      await expect(decryptBackupFile(path, join(out, "under-2"), STRONG_KEY_2)).resolves.toMatch(
        /^[0-9a-f]{64}$/,
      );
      await expect(
        decryptBackupFile(path, join(out, "under-1"), STRONG_KEY_1),
      ).rejects.toMatchObject({ code: "recovery.passphrase_invalid" });
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("keeps Cloud freshness across a key rotation and starts a fresh backup", async () => {
    const refs: Refs = {
      config: { ...localFsConfig([], STRONG_KEY_1), cloud: true },
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    vi.spyOn(cloudArchive, "cloudArchiveAvailable").mockReturnValue(true);
    let storedAt = Date.now();
    let resume!: () => void;
    const resumed = new Promise<void>((resolve) => (resume = resolve));
    const store = vi
      .fn<cloudArchive.CloudArchiveTarget["store"]>(async () => {
        await resumed;
        return { stored: false, errorCode: "cloud.unavailable" };
      })
      .mockResolvedValueOnce({ stored: true, errorCode: null });
    const sup = makeSupervisor(refs, await makeStateDir(), {
      outcomes,
      cloudTarget: {
        id: "cloud",
        readCaptureState: async () => ({ storedAt, pending: store.mock.calls.length === 0 }),
        roomNeeded: async (estimate) => estimate,
        store,
      },
    });
    try {
      await sup.reload({ resumeCloudDeadline: true });
      await waitForEvent(refs, "backup.destination_completed");
      expect((await sup.status()).archiveUnderCurrentKey).toBe(false);
      refs.config = { ...refs.config!, recoveryKey: STRONG_KEY_2 };
      await sup.reload();
      await vi.waitFor(() => expect(store).toHaveBeenCalledTimes(2), { timeout: 5_000 });
      const { backupStatus } = await sup.status();
      expect(backupStatus).toMatchObject({
        destinations: [
          {
            lastBackupAt: new Date(storedAt).toISOString(),
            lastBackupStartedAt: new Date(storedAt).toISOString(),
            stale: false,
          },
        ],
      });
      storedAt -= refs.config!.staleAfterMs;
      expect((await sup.status()).backupStatus).toMatchObject({ destinations: [{ stale: true }] });
      resume();
      await waitForEvent(refs, "backup.destination_failed");
      expect((await sup.status()).backupStatus).toMatchObject({
        configured: true,
        destinations: [{ id: "cloud", uploadErrorCode: "cloud.unavailable" }],
      });
      const source = backupAlertSource({
        listStatus: async () => (await sup.status()).backupStatus,
        outcomes,
        now: () => new Date(),
        readStream: () => ({ state: "off" }),
      });
      expect(await source.read({ tx: {} as never, now: new Date() })).toContainEqual(
        expect.objectContaining({ key: "backup.destination_failed:cloud" }),
      );
    } finally {
      resume();
      await sup.stop();
    }
  }, 60_000);

  it("enable from off writes an archive whose db.dump opens as the venue database", async () => {
    const workerCopy = vi.spyOn(store, "archiveInWorker");
    const dest = await makeDestDir();
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const sup = makeSupervisor(refs, await makeStateDir());
    try {
      await sup.reload();
      const [name] = await waitForArchive(dest);
      await waitForArchiveUnderCurrentKey(sup);
      expect(sup.current().enabled).toBe(true);
      expect(workerCopy).toHaveBeenCalledWith(
        join(refs.venueDir, store.VENUE_FILE),
        expect.any(String),
        expect.any(AbortSignal),
      );
      expect(sup.current().keyFingerprint).toBe(keyFingerprint(STRONG_KEY_1));
      expect((await sup.status()).archiveUnderCurrentKey).toBe(true);

      // The archive's `db.dump` opens as a database and answers a query against the venue's schema.
      const entries = unpackArchive(
        gunzipSync(openUnder(await readFile(join(dest, name!)), STRONG_KEY_1)),
      );
      const copy = join(await makeDestDir(), "restored.db");
      await writeFile(copy, Buffer.from(entries.find((e) => e.name === "db.dump")!.bytes));
      const { DatabaseSync } = await import("node:sqlite");
      const opened = new DatabaseSync(copy);
      try {
        const rows = opened
          .prepare(
            "select count(*) as n from sqlite_master where type = 'table' and name = 'taxpayer'",
          )
          .all() as { n: number }[];
        expect(rows[0]!.n).toBe(1);
      } finally {
        opened.close();
      }
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("archives while a write transaction is held on another handle", async () => {
    const dest = await makeDestDir();
    const venueDir = await makeVenueDir();
    const boot = await openVenueDatabase(venueDir);
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "primary",
      venueDir,
      logs: [],
    };
    const sup = makeSupervisor(refs, await makeStateDir());
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    let opened!: () => void;
    const transactionOpen = new Promise<void>((r) => {
      opened = r;
    });
    // Without `transactionOpen` the archive could land before the transaction started.
    const transaction = boot.venue.withWriteLock(async () => {
      opened();
      await held;
    });
    try {
      await transactionOpen;
      await sup.reload();
      await waitForArchive(dest);
      expect(refs.logs.some((l) => l.event === "backup.failed")).toBe(false);
    } finally {
      release();
      await transaction;
      await sup.stop();
      await boot.close();
    }
  }, 60_000);

  it("change destination closes the old handle and writes to the new dir", async () => {
    const destA = await makeDestDir();
    const destB = await makeDestDir();
    const refs: Refs = {
      config: localFsConfig([destA], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const sup = makeSupervisor(refs, await makeStateDir());
    try {
      await sup.reload();
      await waitForArchive(destA);
      const aCount = (await listArchives(destA)).length;

      refs.config = localFsConfig([destB], STRONG_KEY_1);
      await sup.reload();
      await waitForArchive(destB);
      expect((await listArchives(destA)).length).toBe(aCount);
      expect((await listArchives(destB)).length).toBeGreaterThan(0);
      expect(sup.current().destinations.map((d) => (d.kind === "local-fs" ? d.dir : d.id))).toEqual(
        [destB],
      );
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("rotate takes an immediate copy under the new key and updates the fingerprint", async () => {
    const dest = await makeDestDir();
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const sup = makeSupervisor(refs, await makeStateDir());
    try {
      await sup.reload();
      await waitForArchive(dest);
      expect(sup.current().keyFingerprint).toBe(keyFingerprint(STRONG_KEY_1));

      refs.config = localFsConfig([dest], STRONG_KEY_2);
      await sup.reload();
      // Two archives can share a second, so the name does not say which is newer: look for any
      // archive the new key opens.
      await poll(async () => {
        for (const name of await listArchives(dest)) {
          try {
            const plain = gunzipSync(openUnder(await readFile(join(dest, name)), STRONG_KEY_2));
            if (unpackArchive(plain).some((e) => e.name === "manifest.json")) return true;
          } catch (error) {
            if (!(error instanceof AppError) || error.code !== "recovery.passphrase_invalid")
              throw error;
          }
        }
        return undefined;
      });
      await waitForArchiveUnderCurrentKey(sup);
      expect(sup.current().keyFingerprint).toBe(keyFingerprint(STRONG_KEY_2));
      expect((await sup.status()).archiveUnderCurrentKey).toBe(true);
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("archiveUnderCurrentKey is false when every destination fails", async () => {
    // A tick completes but stores nothing, so a "a tick ran" flag would be wrong here.
    const dest = await makeDestDir();
    await chmod(dest, 0o500);
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const sup = makeSupervisor(refs, await makeStateDir());
    try {
      await sup.reload();
      // False because it failed, not because it has not run yet.
      await waitForEvent(refs, "backup.destination_failed");
      expect(await listArchives(dest)).toEqual([]);
      expect((await sup.status()).archiveUnderCurrentKey).toBe(false);
    } finally {
      await sup.stop();
      await chmod(dest, 0o700);
    }
  }, 60_000);

  it("a copied old-key archive with a post-reload mtime does NOT make archiveUnderCurrentKey true", async () => {
    // An mtime does not prove the key: a copied old-key archive can land with a fresh one.
    const dest = await makeDestDir();
    const venueDir = await makeVenueDir();
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "primary",
      venueDir,
      logs: [],
    };
    const sup = supervisorWithJob({
      nodeId: BACKUP_NODE_ID,
      buildConfig: async () => refs.config,

      readSingletonRole: () => refs.role,
      venueDir,
      modules: ALL_MODULES,
      environment: "production",
      stateDir: await makeStateDir(),
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: (level, event) => refs.logs.push({ level, event }),
      // Only the copy fails, so the tick reaches it.
      openVenue: async (dir) => {
        vi.spyOn(store, "archiveInWorker").mockRejectedValue(
          new Error("the copy fails so the sweep stores nothing"),
        );
        return openVenueDatabase(dir);
      },
    });
    try {
      await sup.reload();
      await waitForEvent(refs, "backup.failed");
      await writeFile(
        join(dest, backupArchiveKey(new Date("2020-01-01T00:00:00Z"), { nodeId: BACKUP_NODE_ID })),
        "old-key-ciphertext",
      );
      const s = await sup.status();
      // Visible to the freshness read…
      expect(s.backupStatus.configured).toBe(true);
      if (s.backupStatus.configured) {
        expect(s.backupStatus.destinations[0].lastBackupAt).not.toBeNull();
      }
      // …but this sweep stored nothing under the current key.
      expect(s.archiveUnderCurrentKey).toBe(false);
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("hands the staging turn it is given to the sweep, which holds it while the copy runs", async () => {
    const dest = await makeDestDir();
    const venueDir = await makeVenueDir();
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "primary",
      venueDir,
      logs: [],
    };
    const turn = createStagingTurn();
    let copyStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      copyStarted = resolve;
    });
    let releaseCopy!: () => void;
    const held = new Promise<void>((resolve) => {
      releaseCopy = resolve;
    });
    const sup = supervisorWithJob({
      nodeId: BACKUP_NODE_ID,
      buildConfig: async () => refs.config,

      readSingletonRole: () => refs.role,
      venueDir,
      modules: ALL_MODULES,
      environment: "production",
      stateDir: await makeStateDir(),
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: (level, event) => refs.logs.push({ level, event }),
      stagingTurn: turn,
      openVenue: async (dir) => {
        const realArchive = store.archiveInWorker;
        vi.spyOn(store, "archiveInWorker").mockImplementation(async (source, outFile, signal) => {
          copyStarted();
          await held;
          await realArchive(source, outFile, signal);
        });
        return openVenueDatabase(dir);
      },
    });
    try {
      await sup.reload();
      await started;
      expect(turn.backupRunning()).toBe(true);
      await expect(turn.ifNoBackup(async () => "deleted")).resolves.toEqual({ ran: false });
      releaseCopy();
      await waitForArchive(dest);
    } finally {
      releaseCopy();
      await sup.stop();
    }
    expect(turn.backupRunning()).toBe(false);
  }, 60_000);

  it("an old-key archive stored while reload() waits for the old sweep does NOT make archiveUnderCurrentKey true", async () => {
    const dest = await makeDestDir();
    const venueDir = await makeVenueDir();
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "primary",
      venueDir,
      logs: [],
    };
    let entered!: () => void;
    const oldCopyEntered = new Promise<void>((r) => (entered = r));
    let release!: () => void;
    const oldCopyReleased = new Promise<void>((r) => (release = r));
    let opens = 0;
    // The first sweep's pruning, which runs after its archive is stored, is held until the second
    // reload is waiting for it.
    const realList = LocalFsBackend.prototype.list;
    let lists = 0;
    const list = vi.spyOn(LocalFsBackend.prototype, "list").mockImplementation(async function (
      this: LocalFsBackend,
      ...args
    ) {
      if (lists++ === 0) {
        entered();
        await oldCopyReleased;
      }
      return realList.apply(this, args);
    });
    const sup = supervisorWithJob({
      nodeId: BACKUP_NODE_ID,
      buildConfig: async () => refs.config,

      readSingletonRole: () => refs.role,
      venueDir,
      modules: ALL_MODULES,
      environment: "production",
      stateDir: await makeStateDir(),
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: (level, event) => refs.logs.push({ level, event }),
      // The second sweep's copy fails, so nothing is ever stored under the new key.
      openVenue: async (dir) => {
        if (opens++ !== 0)
          vi.spyOn(store, "archiveInWorker").mockRejectedValue(
            new Error("the new sweep stores nothing"),
          );
        return openVenueDatabase(dir);
      },
    });
    try {
      await sup.reload();
      await oldCopyEntered;
      refs.config = localFsConfig([dest], STRONG_KEY_2);
      const reloading = sup.reload();
      release();
      await reloading;
      await waitForEvent(refs, "backup.failed");

      // The old sweep did store, under the old key, during the reload.
      const [archive] = await listArchives(dest);
      expect(archive).toBeDefined();
      const bytes = await readFile(join(dest, archive!));
      expect(() => openUnder(bytes, STRONG_KEY_1)).not.toThrow();
      expect(sup.current().keyFingerprint).toBe(keyFingerprint(STRONG_KEY_2));
      expect((await sup.status()).archiveUnderCurrentKey).toBe(false);
    } finally {
      await sup.stop();
      list.mockRestore();
    }
  }, 60_000);

  it("a venue directory that will not open leaves backup off and never throws at the caller", async () => {
    // The positive twin is `enable from off` above.
    const dest = await makeDestDir();
    const venueDir = await makeDestDir();
    await writeFile(join(venueDir, "venue.db"), "not a database, just bytes");
    const refs: Refs = {
      config: { ...localFsConfig([dest], STRONG_KEY_1), revision: "saved", cloud: true },
      role: "primary",
      venueDir,
      logs: [],
    };
    const repaired = await makeVenueDir();
    let directory = venueDir;
    const sup = makeSupervisor(refs, await makeStateDir(), {
      openVenue: () => openVenueDatabase(directory),
    });
    try {
      await expect(sup.reload()).resolves.toBeUndefined();
      expect(refs.logs.some((l) => l.event === "backup.disabled_open_failed")).toBe(true);
      expect(sup.openFailed).toBe(true);
      expect(sup.current().enabled).toBe(false);
      await new Promise((r) => setTimeout(r, 300));
      expect(await listArchives(dest)).toEqual([]);
      expect(sup.plannedAfter()).toBeTypeOf("function");
      expect(sup.watchSettings()).toMatchObject({
        revision: "saved",
        cloud: true,
        destinations: [{ id: "primary" }],
      });
      expect((await sup.status()).backupStatus).toEqual({ configured: false });
      directory = repaired;
      await sup.reload();
      expect(sup.openFailed).toBe(false);
      expect(sup.current().enabled).toBe(true);
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("reads as not configured, with no archive under the current key, with no config or no destination", async () => {
    for (const config of [undefined, localFsConfig([], STRONG_KEY_1)]) {
      const refs: Refs = {
        config,
        role: "primary",
        venueDir: await makeVenueDir(),
        logs: [],
      };
      const sup = makeSupervisor(refs, await makeStateDir());
      try {
        await sup.reload();
        const s = await sup.status();
        expect({ backup: s.backupStatus, archive: s.archiveUnderCurrentKey }).toEqual({
          backup: { configured: false },
          archive: false,
        });
      } finally {
        await sup.stop();
      }
    }
  }, 60_000);

  it("a non-primary node runs no duty", async () => {
    const dest = await makeDestDir();
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "secondary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const sup = makeSupervisor(refs, await makeStateDir());
    try {
      await sup.reload();
      expect(sup.current().enabled).toBe(false);
      expect(refs.logs.some((l) => l.event === "backup.disabled")).toBe(true);
      await new Promise((r) => setTimeout(r, 300));
      expect(await listArchives(dest)).toEqual([]);
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("a concurrent reload is refused with backup.reload_in_progress (latched)", async () => {
    // A hanging `buildConfig` holds the first reload inside its critical section.
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const sup = supervisorWithJob({
      nodeId: BACKUP_NODE_ID,
      buildConfig: async () => {
        await gate;
        return undefined;
      },

      readSingletonRole: () => "primary",
      venueDir: await makeVenueDir(),
      modules: ALL_MODULES,
      environment: "production",
      stateDir: await makeStateDir(),
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: () => {},
    });
    const first = sup.reload();
    await expect(sup.reload()).rejects.toMatchObject({ code: "backup.reload_in_progress" });
    release();
    await first;
    await sup.stop();
  });

  it("a stop() racing a reload() leaves no running worker and no open database", async () => {
    // Without the `#stopped` guard, a reload interleaved with `stop()` would open the venue and start
    // a sweep after `stop()` returned.
    const dest = await makeDestDir();
    let opened = 0;
    let closed = 0;
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const sup = supervisorWithJob({
      nodeId: BACKUP_NODE_ID,
      buildConfig: async () => refs.config,

      readSingletonRole: () => refs.role,
      venueDir: refs.venueDir,
      modules: ALL_MODULES,
      environment: "production",
      stateDir: await makeStateDir(),
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: (level, event) => refs.logs.push({ level, event }),
      openVenue: async (dir): Promise<VenueDatabase> => {
        const store = await openVenueDatabase(dir);
        opened += 1;
        const orig = store.close.bind(store);
        return {
          venue: store.venue,
          node: store.node,
          close: async () => {
            closed += 1;
            await orig();
          },
        };
      },
    });
    const reloading = sup.reload();
    await sup.stop();
    await reloading.catch(() => {});
    // A window for a leaked worker to start.
    await new Promise((r) => setTimeout(r, 300));
    expect(sup.current().enabled).toBe(false);
    expect(opened).toBe(closed);
  }, 60_000);
});

describe("BackupSupervisor — stop() landing inside a reload, and a worker that fails", () => {
  it("adopts no config and opens nothing when stop() lands while the config is being read", async () => {
    const dest = await makeDestDir();
    const reading = gate();
    let opens = 0;
    const sup = supervisorWithJob({
      nodeId: BACKUP_NODE_ID,
      buildConfig: async () => {
        reading.entered();
        await reading.released;
        return localFsConfig([dest], STRONG_KEY_1);
      },

      readSingletonRole: () => "primary",
      venueDir: await makeVenueDir(),
      modules: ALL_MODULES,
      environment: "production",
      stateDir: await makeStateDir(),
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: () => {},
      openVenue: async (dir) => {
        opens += 1;
        return openVenueDatabase(dir);
      },
    });
    const reloading = sup.reload();
    await reading.reached;
    await sup.stop();
    reading.release();
    await reloading;

    expect(opens).toBe(0);
    expect(sup.current()).toMatchObject({ enabled: false, destinations: [], schedule: undefined });
  });

  it("closes the venue it just opened, even if closing fails, when stop() lands during the open", async () => {
    const dest = await makeDestDir();
    const opening = gate();
    let closes = 0;
    const logs: LogLine[] = [];
    const sup = supervisorWithJob({
      nodeId: BACKUP_NODE_ID,
      buildConfig: async () => localFsConfig([dest], STRONG_KEY_1),

      readSingletonRole: () => "primary",
      venueDir: await makeVenueDir(),
      modules: ALL_MODULES,
      environment: "production",
      stateDir: await makeStateDir(),
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: (level, event) => logs.push({ level, event }),
      openVenue: async () => {
        opening.entered();
        await opening.released;
        return {
          close: async () => {
            closes += 1;
            throw new Error("closing failed");
          },
        } as unknown as VenueDatabase;
      },
    });
    const reloading = sup.reload();
    await opening.reached;
    await sup.stop();
    opening.release();

    await expect(reloading).resolves.toBeUndefined();
    expect(closes).toBe(1);
    expect(sup.current().enabled).toBe(false);
    expect(logs).toEqual([]);
  });

  it("stop() settles after a completed copy even when the handle will not close", async () => {
    const dest = await makeDestDir();
    let closes = 0;
    const sup = supervisorWithJob({
      nodeId: BACKUP_NODE_ID,
      buildConfig: async () => localFsConfig([dest], STRONG_KEY_1),

      readSingletonRole: () => "primary",
      venueDir: await makeVenueDir(),
      modules: ALL_MODULES,
      environment: "production",
      stateDir: await makeStateDir(),
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: () => {},
      openVenue: async (dir) => {
        const store = await openVenueDatabase(dir);
        return {
          venue: store.venue,
          node: store.node,
          close: async () => {
            closes += 1;
            await store.close();
            throw new Error("closing failed");
          },
        };
      },
    });
    try {
      await sup.reload();
      await waitForArchiveUnderCurrentKey(sup);
    } finally {
      await expect(sup.stop()).resolves.toBeUndefined();
    }
    expect(closes).toBe(1);
    expect(sup.current().enabled).toBe(false);
  }, 60_000);
});

describe("BackupSupervisor when a destination fails to build", () => {
  async function failingBuild(throwFor: string, config: () => BackupConfig) {
    const built: string[] = [];
    const closedBackends: string[] = [];
    const scheduled: Array<number | null> = [];
    let venueCloses = 0;
    let failing = true;
    const sup = supervisorWithJob({
      nodeId: BACKUP_NODE_ID,
      buildConfig: async () => config(),

      readSingletonRole: () => "primary",
      venueDir: await makeVenueDir(),
      modules: ALL_MODULES,
      environment: "production",
      stateDir: await makeStateDir(),
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: () => {},
      onScheduled: (at) => scheduled.push(at),
      openVenue: async (dir) => {
        const store = await openVenueDatabase(dir);
        return {
          venue: store.venue,
          node: store.node,
          close: async () => {
            venueCloses += 1;
            await store.close();
          },
        };
      },
      buildBackend: (dest) => {
        if (failing && dest.id === throwFor) {
          throw new AppError("backup.destination_key_invalid", { field: "prefix" });
        }
        if (dest.kind !== "local-fs") throw new Error("local-fs destinations only");
        built.push(dest.id);
        const backend = new LocalFsBackend(dest.id, dest.dir);
        backend.close = () => {
          closedBackends.push(dest.id);
        };
        return backend;
      },
    });
    return {
      sup,
      built,
      closedBackends,
      scheduled,
      venueCloses: () => venueCloses,
      buildable: () => {
        failing = false;
      },
    };
  }

  it("rethrows, closes the destination already built and the venue, and runs no sweep when the second throws", async () => {
    const [a, b] = [await makeDestDir(), await makeDestDir()];
    const run = await failingBuild("d1", () => localFsConfig([a, b], STRONG_KEY_1));

    await expect(run.sup.reload()).rejects.toMatchObject({
      code: "backup.destination_key_invalid",
    });

    expect(run.sup.current().enabled).toBe(false);
    expect(run.built).toEqual(["primary"]);
    expect(run.closedBackends).toEqual(["primary"]);
    expect(run.venueCloses()).toBe(1);
    await new Promise((r) => setTimeout(r, 300));
    expect(run.scheduled).toEqual([]);
    expect(await listArchives(a)).toEqual([]);
    await run.sup.stop();
    expect(run.venueCloses()).toBe(1);
  });

  it("rethrows and closes the venue when the first destination throws, with nothing built", async () => {
    const [a, b] = [await makeDestDir(), await makeDestDir()];
    const run = await failingBuild("primary", () => localFsConfig([a, b], STRONG_KEY_1));

    await expect(run.sup.reload()).rejects.toMatchObject({
      code: "backup.destination_key_invalid",
    });

    expect(run.sup.current().enabled).toBe(false);
    expect(run.built).toEqual([]);
    expect(run.closedBackends).toEqual([]);
    expect(run.venueCloses()).toBe(1);
    await new Promise((r) => setTimeout(r, 300));
    expect(run.scheduled).toEqual([]);
    expect(await listArchives(a)).toEqual([]);
    expect(await listArchives(b)).toEqual([]);
    await run.sup.stop();
    expect(run.venueCloses()).toBe(1);
  });

  it("a later reload with buildable destinations starts the sweep", async () => {
    const [a, b] = [await makeDestDir(), await makeDestDir()];
    const run = await failingBuild("d1", () => localFsConfig([a, b], STRONG_KEY_1));
    await expect(run.sup.reload()).rejects.toMatchObject({
      code: "backup.destination_key_invalid",
    });

    run.buildable();
    try {
      await run.sup.reload();
      expect(run.sup.current().enabled).toBe(true);
      await waitForArchive(b);
    } finally {
      await run.sup.stop();
    }
    expect(run.venueCloses()).toBe(2);
  });
});

describe("BackupSupervisor closes the sweep's destinations", () => {
  it("closes each destination once, after the sweep has settled, on stop", async () => {
    const order: string[] = [];
    const close = vi.spyOn(LocalFsBackend.prototype, "close").mockImplementation(function (
      this: LocalFsBackend,
    ) {
      order.push(`close ${this.id}`);
    });
    try {
      const [a, b] = [await makeDestDir(), await makeDestDir()];
      const refs: Refs = {
        config: localFsConfig([a, b], STRONG_KEY_1),
        role: "primary",
        venueDir: await makeVenueDir(),
        logs: [],
      };
      const sup = supervisorWithJob({
        nodeId: BACKUP_NODE_ID,
        buildConfig: async () => refs.config,

        readSingletonRole: () => refs.role,
        venueDir: refs.venueDir,
        modules: ALL_MODULES,
        environment: "production",
        stateDir: await makeStateDir(),
        jitterSeed: "seed",
        readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
        log: (level, event) => refs.logs.push({ level, event }),
        onScheduled: (at) => order.push(at === null ? "unscheduled" : "scheduled"),
      });
      await sup.reload();
      await waitForArchive(b);
      await poll(async () => (order.includes("scheduled") ? true : undefined));
      expect(close).not.toHaveBeenCalled();
      await sup.stop();
      expect(order.slice(-3)).toEqual(["unscheduled", "close primary", "close d1"]);
      expect(close).toHaveBeenCalledTimes(2);
    } finally {
      close.mockRestore();
    }
  });

  it("still closes the other destinations when one destination's close throws, and stop() settles", async () => {
    const closed: string[] = [];
    const close = vi.spyOn(LocalFsBackend.prototype, "close").mockImplementation(function (
      this: LocalFsBackend,
    ) {
      closed.push(this.id);
      if (this.id === "primary") throw new AppError("backup.reload_in_progress", {});
    });
    try {
      const [a, b] = [await makeDestDir(), await makeDestDir()];
      const logs: Array<{ level: string; event: string; fields: unknown }> = [];
      const sup = supervisorWithJob({
        nodeId: BACKUP_NODE_ID,
        buildConfig: async () => localFsConfig([a, b], STRONG_KEY_1),

        readSingletonRole: () => "primary",
        venueDir: await makeVenueDir(),
        modules: ALL_MODULES,
        environment: "production",
        stateDir: await makeStateDir(),
        jitterSeed: "seed",
        readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
        log: (level, event, fields) => logs.push({ level, event, fields }),
      });
      await sup.reload();
      await waitForArchive(b);
      await expect(sup.stop()).resolves.toBeUndefined();
      expect(closed).toEqual(["primary", "d1"]);
      expect(logs).toContainEqual({
        level: "warn",
        event: "backup.destination_close_failed",
        fields: { destination: "primary", errorCode: "backup.reload_in_progress" },
      });
    } finally {
      close.mockRestore();
    }
  });
});

describe("BackupSupervisor with a switched-off record or a bucket destination", () => {
  const SECRET = "bucket-secret-access-key";
  const REVISION = "6f1c2a43-8a49-4d0f-9b51-4d4f4c7c2a10";

  function supervisorFor(config: BackupConfig, built: BackupDestination[], venueDir: string) {
    return supervisorWithJob({
      nodeId: BACKUP_NODE_ID,
      buildConfig: async () => config,

      readSingletonRole: () => "primary",
      venueDir,
      modules: ALL_MODULES,
      environment: "production",
      stateDir: venueDir,
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: () => {},
      buildBackend: (dest) => {
        built.push(dest);
        return new LocalFsBackend(dest.id, venueDir);
      },
    });
  }

  it("runs no sweep for a switched-off record, yet reports it", async () => {
    const dest = await makeDestDir();
    const built: BackupDestination[] = [];
    const sup = supervisorFor(
      {
        ...localFsConfig([dest], STRONG_KEY_1),

        revision: REVISION,
        enabled: false,
      },
      built,
      await makeStateDir(),
    );
    try {
      await sup.reload();
      expect(built).toEqual([]);
      expect(await listArchives(dest)).toEqual([]);
      expect(sup.current()).toMatchObject({
        enabled: false,
        storedDisabled: true,

        revision: REVISION,
        destinations: [{ id: "primary", kind: "local-fs", dir: dest }],
      });
    } finally {
      await sup.stop();
    }
  });

  it("reads a switched-off record as archives off: no destination is opened, no alert is overdue", async () => {
    const dest = await makeDestDir();
    const built: BackupDestination[] = [];
    const sup = supervisorFor(
      {
        ...localFsConfig([dest], STRONG_KEY_1),

        revision: REVISION,
        enabled: false,
      },
      built,
      await makeStateDir(),
    );
    try {
      await sup.reload();
      const status = await sup.status();
      expect(built).toEqual([]);
      expect(status.backupStatus).toEqual({ configured: false });
      expect(status.destinations).toEqual([{ id: "primary", kind: "local-fs", dir: dest }]);
      const streaming = () => ({
        state: "streaming" as const,
        generation: "gen-0-node-a-20260915T110000Z",
        reason: null,
        stateSince: new Date().toISOString(),
        bucketProblem: null,
        lagMs: 0,
        lastConfirmedUploadAt: new Date().toISOString(),
      });
      const alerts = backupAlertSource({
        listStatus: async () => (await sup.status()).backupStatus,
        outcomes: { failed: new Map() },
        now: () => new Date(),
        readStream: streaming,
      });
      expect(await alerts.read({ tx: {} as never, now: new Date() })).toEqual([]);
    } finally {
      await sup.stop();
    }
  });

  it("keeps archives off and reports the code when the settings could not be loaded", async () => {
    const dest = await makeDestDir();
    const built: BackupDestination[] = [];
    const logs: { level: string; event: string; fields: unknown }[] = [];
    let load: BackupConfig | { loadErrorCode: string } = {
      loadErrorCode: "credentials.decrypt_failed",
    };
    const sup = supervisorWithJob({
      nodeId: BACKUP_NODE_ID,
      buildConfig: async () => load,

      readSingletonRole: () => "primary",
      venueDir: await makeVenueDir(),
      modules: ALL_MODULES,
      environment: "production",
      stateDir: await makeStateDir(),
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: (level, event, fields) => logs.push({ level, event, fields }),
      buildBackend: (dest) => {
        built.push(dest);
        return new LocalFsBackend(dest.id, dest.kind === "local-fs" ? dest.dir : "/");
      },
    });
    try {
      await sup.reload();
      expect(logs).toContainEqual({
        level: "error",
        event: "backup.archive_settings_unusable",
        fields: { errorCode: "credentials.decrypt_failed" },
      });
      expect(sup.current()).toMatchObject({
        enabled: false,
        destinations: [],
        loadErrorCode: "credentials.decrypt_failed",
      });
      expect((await sup.status()).backupStatus).toEqual({
        configured: false,
        loadErrorCode: "credentials.decrypt_failed",
      });
      expect(built).toEqual([]);

      load = localFsConfig([dest], STRONG_KEY_1);
      await sup.reload();
      expect(sup.current()).toMatchObject({ enabled: true, loadErrorCode: null });
    } finally {
      await sup.stop();
    }
  });

  it("reports an enabled environment config as not stored switched off", async () => {
    const dest = await makeDestDir();
    const sup = supervisorFor(localFsConfig([dest], STRONG_KEY_1), [], await makeStateDir());
    try {
      await sup.reload();
      expect(sup.current()).toMatchObject({
        storedDisabled: false,

        revision: null,
      });
    } finally {
      await sup.stop();
    }
  });

  it("reports nothing configured without a record", async () => {
    const refs: Refs = {
      config: undefined,
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const sup = makeSupervisor(refs, await makeStateDir());
    await sup.reload();
    expect(sup.current()).toMatchObject({ revision: null, storedDisabled: false });
  });

  it("shows a bucket destination's place, never its secret", async () => {
    const sup = supervisorFor(
      {
        ...localFsConfig([], STRONG_KEY_1),
        enabled: false,

        revision: REVISION,
        destinations: [
          {
            kind: "s3",
            id: "bucket",

            bucket: {
              endpoint: "https://s3.example.test",
              region: "eu-north-1",
              bucket: "owner-bucket",
              prefix: "waitron",
              accessKeyId: "AKIAVIEW",
              secretAccessKey: SECRET,
            },
          },
        ],
      },
      [],
      await makeStateDir(),
    );
    try {
      await sup.reload();
      const destinations = sup.current().destinations;
      expect(destinations).toEqual([
        {
          id: "bucket",
          kind: "s3",
          endpoint: "https://s3.example.test",
          region: "eu-north-1",
          bucket: "owner-bucket",
          prefix: "waitron",
          accessKeyId: "AKIAVIEW",
          namespace: "waitron/",
          credentialPresent: true,
        },
      ]);
      expect(JSON.stringify(destinations)).not.toContain(SECRET);
    } finally {
      await sup.stop();
    }
  });
});

describe("BackupSupervisor hands each run the room hooks", () => {
  const HOUR = 60 * 60 * 1000;

  async function folderWithOldAndNewest(): Promise<{
    dest: string;
    oldKey: string;
    newestKey: string;
  }> {
    const dest = await makeDestDir();
    const oldKey = backupArchiveKey(new Date(Date.now() - 2 * HOUR), { nodeId: BACKUP_NODE_ID });
    const newestKey = backupArchiveKey(new Date(Date.now() - HOUR), { nodeId: BACKUP_NODE_ID });
    // Sparse, so it is large enough to cover the run's need without filling the disk.
    await writeFile(join(dest, oldKey), "");
    await truncate(join(dest, oldKey), 3 * 1024 ** 3);
    await writeFile(join(dest, newestKey), "newest");
    return { dest, oldKey, newestKey };
  }

  function supervisorFor(
    refs: Refs,
    stateDir: string,
    extra: Partial<BackupSupervisorDeps>,
  ): BackupSupervisor {
    return supervisorWithJob({
      nodeId: BACKUP_NODE_ID,
      buildConfig: async () => refs.config,

      readSingletonRole: () => refs.role,
      venueDir: refs.venueDir,
      modules: ALL_MODULES,
      environment: "production",
      stateDir,
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: (level, event) => refs.logs.push({ level, event }),
      ...extra,
    });
  }

  it("deletes the old archive on its first run when the disk is short, and records the alert", async () => {
    const { dest, oldKey, newestKey } = await folderWithOldAndNewest();
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const recordArchivesDeleted = vi.fn(async () => {});
    // No room while the old archive is there; plenty once it is gone.
    const statfs = async () => ({
      bavail: (await listArchives(dest)).includes(oldKey) ? 0 : 2 ** 40,
      frsize: 1,
    });
    const sup = supervisorFor(refs, await makeStateDir(), {
      readInstallationStart: async () => new Date(Date.now() - 24 * HOUR),
      recordArchivesDeleted,
      statfs,
    });
    try {
      await sup.reload();
      await waitForArchiveUnderCurrentKey(sup);
    } finally {
      await sup.stop();
    }
    const archives = await listArchives(dest);
    expect(archives).not.toContain(oldKey);
    expect(archives).toContain(newestKey);
    expect(archives).toHaveLength(2);
    expect(recordArchivesDeleted).toHaveBeenCalledOnce();
    expect(recordArchivesDeleted).toHaveBeenCalledWith(
      [expect.objectContaining({ destination: "primary", key: oldKey })],
      expect.any(Date),
    );
  }, 60_000);

  it("hands each run the box's latest clock step, so the archives it holds are kept", async () => {
    const dest = await makeDestDir();
    const behindKey = backupArchiveKey(new Date(Date.now() - 400 * 24 * HOUR), {
      nodeId: BACKUP_NODE_ID,
    });
    await writeFile(join(dest, behindKey), "behind");
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const latestClockStep = vi.fn(async () => ({
      confirmedAt: new Date(Date.now() - HOUR).toISOString(),
      stepMs: 400 * 24 * HOUR,
    }));
    const sup = supervisorFor(refs, await makeStateDir(), { latestClockStep });
    try {
      await sup.reload();
      await waitForArchiveUnderCurrentKey(sup);
    } finally {
      await sup.stop();
    }
    expect(latestClockStep).toHaveBeenCalled();
    expect(await listArchives(dest)).toContain(behindKey);
  }, 60_000);

  it("hands each run the stored restore time, so an archive from before it is kept", async () => {
    const { dest, oldKey } = await folderWithOldAndNewest();
    const refs: Refs = {
      config: resolveBackupConfig({
        env: backupKeyEnv(KEY_RECORDS[0]!),
        sealed: {
          ...localFsConfig([dest], STRONG_KEY_1),
          revision: "6f1c2a43-8a49-4d0f-9b51-4d4f4c7c2a10",
          cloud: false,
          retention: { count: 1, days: 30 },
          restoredAt: new Date().toISOString(),
        },
      }),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const sup = supervisorFor(refs, await makeStateDir(), {});
    try {
      await sup.reload();
      await waitForArchiveUnderCurrentKey(sup);
    } finally {
      await sup.stop();
    }
    expect(await listArchives(dest)).toContain(oldKey);
  }, 60_000);

  it("deletes nothing without the two hooks, and the run is refused", async () => {
    const { dest, oldKey, newestKey } = await folderWithOldAndNewest();
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    const sup = supervisorFor(refs, await makeStateDir(), {
      outcomes,
      statfs: async () => ({ bavail: 0, frsize: 1 }),
    });
    try {
      await sup.reload();
      await poll(async () => outcomes.runStopped);
    } finally {
      await sup.stop();
    }
    expect(outcomes.runStopped?.code).toBe("backup.staging_space_low");
    expect(await listArchives(dest)).toEqual([oldKey, newestKey].sort());
  }, 60_000);
});

describe("BackupSupervisor keeps the backup room note in step", () => {
  const NODE = BACKUP_NODE_ID;
  const STARTED = new Date("2026-10-01T08:00:00.000Z");
  const OTHER_DEVICE = -1;

  const notePath = (stateDir: string) => join(stateDir, BACKUP_ROOM_NOTE_FILE);

  async function stateWithNote(): Promise<string> {
    const stateDir = await makeStateDir();
    await writeFile(notePath(stateDir), "an earlier note");
    return stateDir;
  }

  const unreachableBucket = (id: string): StorageBackend => {
    const offline = async (): Promise<never> => {
      throw new Error("bucket offline");
    };
    return {
      id,
      put: offline,
      putFile: offline,
      getFile: offline,
      get: offline,
      list: offline,
      delete: offline,
      deleteMany: offline,
      close: () => {},
    };
  };

  function supervisorFor(
    refs: Refs,
    stateDir: string,
    extra: Partial<BackupSupervisorDeps> = {},
  ): BackupSupervisor {
    return supervisorWithJob({
      buildConfig: async () => refs.config,

      readSingletonRole: () => refs.role,
      venueDir: refs.venueDir,
      modules: ALL_MODULES,
      environment: "production",
      stateDir,
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: (level, event) => refs.logs.push({ level, event }),
      nodeId: NODE,
      readInstallationStart: async () => STARTED,
      ...extra,
    });
  }

  it("a primary's reload writes a note naming only the local folders on the venue's disk", async () => {
    const sameDisk = await realpath(await makeDestDir());
    const otherDisk = await realpath(await makeDestDir());
    const config = localFsConfig([sameDisk, otherDisk], STRONG_KEY_1);
    config.destinations.push({
      kind: "s3",
      id: "bucket",

      bucket: {
        endpoint: "https://s3.example.test",
        region: "eu-north-1",
        bucket: "owner-bucket",
        prefix: "waitron",
        accessKeyId: "AKIAVIEW",
        secretAccessKey: "bucket-secret",
      },
    });
    const refs: Refs = {
      config,
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const stateDir = await makeStateDir();
    const sup = supervisorFor(refs, stateDir, {
      buildBackend: (dest) =>
        dest.kind === "s3" ? unreachableBucket(dest.id) : new LocalFsBackend(dest.id, dest.dir),
      deviceOf: async (path) => (path === otherDisk ? OTHER_DEVICE : (await stat(path)).dev),
    });
    try {
      await sup.reload();
    } finally {
      await sup.stop();
    }
    const note = JSON.parse(await readFile(notePath(stateDir), "utf8")) as Record<string, unknown>;
    expect(note).toMatchObject({
      version: 1,
      nodeId: NODE,
      installationStartedAt: STARTED.toISOString(),
      folders: [{ destination: "primary", dir: sameDisk }],
    });
  }, 60_000);

  it("a reload records a folder configured through a link by both the link and where it leads", async () => {
    const target = await realpath(await makeDestDir());
    const link = join(await realpath(await makeDestDir()), "backups-link");
    await symlink(target, link);
    const refs: Refs = {
      config: localFsConfig([link], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const stateDir = await makeStateDir();
    const sup = supervisorFor(refs, stateDir);
    try {
      await sup.reload();
    } finally {
      await sup.stop();
    }
    const note = JSON.parse(await readFile(notePath(stateDir), "utf8")) as Record<string, unknown>;
    expect(note.folders).toEqual([{ destination: "primary", dir: target, configuredDir: link }]);
  }, 60_000);

  it("a reload as a standby deletes an existing note", async () => {
    const refs: Refs = {
      config: localFsConfig([await makeDestDir()], STRONG_KEY_1),
      role: "secondary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const stateDir = await stateWithNote();
    const sup = supervisorFor(refs, stateDir);
    try {
      await sup.reload();
    } finally {
      await sup.stop();
    }
    expect(existsSync(notePath(stateDir))).toBe(false);
  });

  it("a reload with backups switched off deletes an existing note", async () => {
    const refs: Refs = {
      config: { ...localFsConfig([await makeDestDir()], STRONG_KEY_1), enabled: false },
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const stateDir = await stateWithNote();
    const sup = supervisorFor(refs, stateDir);
    try {
      await sup.reload();
    } finally {
      await sup.stop();
    }
    expect(existsSync(notePath(stateDir))).toBe(false);
  });

  it("an installation start that throws leaves no note, and backups still run", async () => {
    const refs: Refs = {
      config: localFsConfig([await makeDestDir()], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const stateDir = await stateWithNote();
    const sup = supervisorFor(refs, stateDir, {
      readInstallationStart: async () => {
        throw new Error("unreadable");
      },
    });
    try {
      await sup.reload();
      expect(sup.current().enabled).toBe(true);
    } finally {
      await sup.stop();
    }
    expect(existsSync(notePath(stateDir))).toBe(false);
  }, 60_000);

  it("a reload whose settings read throws leaves no note", async () => {
    const refs: Refs = {
      config: undefined,
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const stateDir = await stateWithNote();
    const sup = supervisorFor(refs, stateDir, {
      buildConfig: async () => {
        throw new Error("settings unreadable");
      },
    });
    try {
      await expect(sup.reload()).rejects.toThrow("settings unreadable");
    } finally {
      await sup.stop();
    }
    expect(existsSync(notePath(stateDir))).toBe(false);
  });

  it("a stop() while the settings are being read leaves no note", async () => {
    let release!: () => void;
    let entered!: () => void;
    const released = new Promise<void>((r) => (release = r));
    const reached = new Promise<void>((r) => (entered = r));
    const dest = await makeDestDir();
    const refs: Refs = {
      config: undefined,
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const stateDir = await stateWithNote();
    const sup = supervisorFor(refs, stateDir, {
      buildConfig: async () => {
        entered();
        await released;
        return localFsConfig([dest], STRONG_KEY_1);
      },
    });
    const reloading = sup.reload();
    await reached;
    await sup.stop();
    release();
    await reloading;
    expect(existsSync(notePath(stateDir))).toBe(false);
  });

  it("a stop() while the note's folders are being judged writes no note at all", async () => {
    let release!: () => void;
    let entered!: () => void;
    const released = new Promise<void>((r) => (release = r));
    const reached = new Promise<void>((r) => (entered = r));
    const renames: string[] = [];
    const actual = await vi.importActual<typeof fs>("node:fs/promises");
    vi.mocked(fs.rename).mockImplementation(async (from, to) => {
      if (String(to).endsWith(BACKUP_ROOM_NOTE_FILE)) renames.push(String(to));
      await actual.rename(from, to);
    });
    const refs: Refs = {
      config: localFsConfig([await makeDestDir()], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const stateDir = await stateWithNote();
    const sup = supervisorFor(refs, stateDir, {
      deviceOf: async (path) => {
        entered();
        await released;
        return (await stat(path)).dev;
      },
    });
    const reloading = sup.reload();
    await reached;
    await sup.stop();
    release();
    await reloading;
    expect(renames).toEqual([]);
    expect(existsSync(notePath(stateDir))).toBe(false);
  }, 60_000);

  it("a stop() while the note is being written deletes it once written", async () => {
    let renamed = false;
    let release!: () => void;
    let entered!: () => void;
    const released = new Promise<void>((r) => (release = r));
    const reached = new Promise<void>((r) => (entered = r));
    const refs: Refs = {
      config: localFsConfig([await makeDestDir()], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const stateDir = await stateWithNote();
    const actual = await vi.importActual<typeof fs>("node:fs/promises");
    vi.mocked(fs.rename).mockImplementation(async (from, to) => {
      if (String(to) === notePath(stateDir)) {
        entered();
        await released;
        await actual.rename(from, to);
        renamed = true;
      } else await actual.rename(from, to);
    });
    const sup = supervisorFor(refs, stateDir);
    const reloading = sup.reload();
    await reached;
    await sup.stop();
    release();
    await reloading;
    expect(renamed).toBe(true);
    expect(existsSync(notePath(stateDir))).toBe(false);
  }, 60_000);

  const readNote = async (stateDir: string) =>
    JSON.parse(await readFile(notePath(stateDir), "utf8")) as Record<string, unknown>;
  const DAY = 86_400_000;
  const stepAt = (confirmedAt: string): LatestClockStep => ({ confirmedAt, stepMs: -400 * DAY });

  it("writes the latest clock step with the running age cap, and rewrites the note at each step", async () => {
    let step: LatestClockStep = stepAt("2026-10-28T08:00:00.000Z");
    const refs: Refs = {
      config: localFsConfig([await makeDestDir()], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const stateDir = await makeStateDir();
    const sup = supervisorFor(refs, stateDir, { latestClockStep: async () => step });
    try {
      await sup.reload();
      expect((await readNote(stateDir)).clockStep).toEqual({
        confirmedAt: "2026-10-28T08:00:00.000Z",
        retainDays: 30,
      });
      step = stepAt("2026-10-29T09:00:00.000Z");
      await sup.noteClockStep();
      expect((await readNote(stateDir)).clockStep).toEqual({
        confirmedAt: "2026-10-29T09:00:00.000Z",
        retainDays: 30,
      });
      step = null;
      await sup.noteClockStep();
      expect(await readNote(stateDir)).not.toHaveProperty("clockStep");
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("writes a note the start can read when the step's size is a fraction of a millisecond", async () => {
    const refs: Refs = {
      config: localFsConfig([await makeDestDir()], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const stateDir = await makeStateDir();
    const sup = supervisorFor(refs, stateDir, {
      latestClockStep: async () => ({
        confirmedAt: "2026-10-28T08:00:00.000Z",
        stepMs: -34_560_000_000.5,
      }),
    });
    try {
      await sup.reload();
    } finally {
      await sup.stop();
    }
    const read = await readBackupRoomNote({ stateDir, venueDir: refs.venueDir, nodeId: NODE });
    expect(read).toMatchObject({
      note: { clockStep: { confirmedAt: "2026-10-28T08:00:00.000Z", retainDays: 30 } },
    });
  }, 60_000);

  it.each<[string, () => Promise<LatestClockStep>]>([
    ["while the box is setting its clock", async () => "setting"],
    [
      "when the step cannot be read",
      async () => {
        throw new Error("unreadable");
      },
    ],
  ])(
    "leaves no note %s, and backups still run",
    async (_label, latestClockStep) => {
      const refs: Refs = {
        config: localFsConfig([await makeDestDir()], STRONG_KEY_1),
        role: "primary",
        venueDir: await makeVenueDir(),
        logs: [],
      };
      const stateDir = await stateWithNote();
      const sup = supervisorFor(refs, stateDir, { latestClockStep });
      try {
        await sup.reload();
        expect(sup.current().enabled).toBe(true);
        expect(existsSync(notePath(stateDir))).toBe(false);
      } finally {
        await sup.stop();
      }
    },
    60_000,
  );

  it("a rewrite whose step cannot be read deletes the note and logs it as a run does", async () => {
    let reads = 0;
    let unreadable = false;
    const refs: Refs = {
      config: localFsConfig([await makeDestDir()], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const stateDir = await makeStateDir();
    const logged: unknown[][] = [];
    const sup = supervisorFor(refs, stateDir, {
      latestClockStep: async () => {
        reads += 1;
        if (unreadable) throw new Error("unreadable");
        return stepAt("2026-10-28T08:00:00.000Z");
      },
      log: (...call) => logged.push(call),
    });
    try {
      await sup.reload();
      // The note's write and the run's immediate copy have each read the step.
      await poll(async () => (reads >= 2 ? true : undefined));
      expect(existsSync(notePath(stateDir))).toBe(true);
      unreadable = true;
      logged.length = 0;
      await sup.noteClockStep();
      expect(existsSync(notePath(stateDir))).toBe(false);
      // The run may log its own progress meanwhile.
      expect(
        logged.filter(
          ([, event]) =>
            event === "backup.clock_step_unreadable" || event === "backup.room_note_write_failed",
        ),
      ).toEqual([
        ["warn", "backup.clock_step_unreadable", { errorCode: "unknown", errno: undefined }],
      ]);
    } finally {
      await sup.stop();
    }
  }, 60_000);

  it("writes no note at a step while backups are off or once stopped", async () => {
    const refs: Refs = {
      config: { ...localFsConfig([await makeDestDir()], STRONG_KEY_1), enabled: false },
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const stateDir = await makeStateDir();
    const latestClockStep = async () => stepAt("2026-10-28T08:00:00.000Z");
    const off = supervisorFor(refs, stateDir, { latestClockStep });
    await off.reload();
    await off.noteClockStep();
    expect(existsSync(notePath(stateDir))).toBe(false);
    await off.stop();

    refs.config = localFsConfig([await makeDestDir()], STRONG_KEY_1);
    const stopped = supervisorFor(refs, stateDir, { latestClockStep });
    await stopped.reload();
    await stopped.stop();
    await rm(notePath(stateDir));
    await stopped.noteClockStep();
    expect(existsSync(notePath(stateDir))).toBe(false);
  }, 60_000);

  it.each(["a stop()", "a reload that switches backups off"])(
    "a step's rewrite in flight when %s arrives leaves no note",
    async (arrival) => {
      let blocked = false;
      let release!: () => void;
      let entered!: () => void;
      const released = new Promise<void>((r) => (release = r));
      const reached = new Promise<void>((r) => (entered = r));
      const refs: Refs = {
        config: localFsConfig([await makeDestDir()], STRONG_KEY_1),
        role: "primary",
        venueDir: await makeVenueDir(),
        logs: [],
      };
      const stateDir = await makeStateDir();
      const sup = supervisorFor(refs, stateDir, {
        latestClockStep: async () => {
          if (blocked) {
            entered();
            await released;
          }
          return stepAt("2026-10-28T08:00:00.000Z");
        },
      });
      try {
        await sup.reload();
        blocked = true;
        const noting = sup.noteClockStep();
        await reached;
        let arriving: Promise<void>;
        if (arrival === "a stop()") arriving = sup.stop();
        else {
          refs.config = { ...refs.config!, enabled: false };
          arriving = sup.reload();
        }
        release();
        await Promise.all([noting, arriving]);
        expect(existsSync(notePath(stateDir))).toBe(false);
      } finally {
        await sup.stop();
      }
    },
    60_000,
  );
});

describe("BackupSupervisor keeps each settings load failure's safe facts", () => {
  type Load = Awaited<ReturnType<BackupSupervisorDeps["buildConfig"]>>;

  function supervisorLoading(next: () => Promise<Load>, at?: () => Date) {
    let clock = Date.parse("2026-10-29T10:00:00.000Z");
    const logs: { level: string; event: string; fields: unknown }[] = [];
    const sup = new BackupSupervisor({
      nodeId: BACKUP_NODE_ID,
      buildConfig: next,

      readSingletonRole: () => "primary",
      venueDir: "/nonexistent/never-opened",
      modules: ALL_MODULES,
      environment: "production",
      stateDir: "/nonexistent/never-written",
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: (level, event, fields) => logs.push({ level, event, fields }),
      now: at ?? (() => new Date((clock += 1000))),
    });
    return { sup, logs };
  }

  const failure = (keyVersion: number): Load => ({
    loadErrorCode: "credentials.key_version_unknown",
    loadErrorDetail: { keyVersion },
    record: { digest: `digest-${keyVersion}`, writtenAt: "2026-10-28T09:00:00.000Z" },
  });

  it("starts with no failures and no clean load", () => {
    const { sup } = supervisorLoading(async () => undefined);
    expect(sup.loadHistory()).toEqual({
      failures: [],
      lastCleanLoadAt: null,
      latestLoadFailed: false,
    });
  });

  it("keeps the five newest failures, newest first, timed by its clock", async () => {
    let n = 0;
    const { sup } = supervisorLoading(async () => failure(++n));
    for (let i = 0; i < 6; i++) await sup.reload();
    const { failures } = sup.loadHistory();
    expect(failures.map((f) => f.detail)).toEqual([
      { keyVersion: 6 },
      { keyVersion: 5 },
      { keyVersion: 4 },
      { keyVersion: 3 },
      { keyVersion: 2 },
    ]);
    expect(failures[0]).toEqual({
      at: "2026-10-29T10:00:06.000Z",
      code: "credentials.key_version_unknown",
      detail: { keyVersion: 6 },
      recordDigest: "digest-6",
      recordWrittenAt: "2026-10-28T09:00:00.000Z",
    });
    expect(sup.current().loadErrorCode).toBe("credentials.key_version_unknown");
  });

  it("keeps a failure with no detail or record as nulls", async () => {
    const { sup } = supervisorLoading(async () => ({ loadErrorCode: "unknown" }));
    await sup.reload();
    expect(sup.loadHistory().failures).toEqual([
      {
        at: "2026-10-29T10:00:01.000Z",
        code: "unknown",
        detail: null,
        recordDigest: null,
        recordWrittenAt: null,
      },
    ]);
  });

  it("logs the detail beside the code, never the record's digest", async () => {
    const { sup, logs } = supervisorLoading(async () => failure(4));
    await sup.reload();
    expect(logs).toContainEqual({
      level: "error",
      event: "backup.archive_settings_unusable",
      fields: { errorCode: "credentials.key_version_unknown", detail: { keyVersion: 4 } },
    });
    expect(JSON.stringify(logs)).not.toContain("digest-4");
  });

  it("keeps the failures across a clean load and stamps when it happened", async () => {
    let load: Load = failure(1);
    const { sup } = supervisorLoading(async () => load);
    await sup.reload();
    load = undefined;
    await sup.reload();
    expect(sup.loadHistory()).toEqual({
      failures: [expect.objectContaining({ detail: { keyVersion: 1 } })],
      lastCleanLoadAt: "2026-10-29T10:00:02.000Z",
      latestLoadFailed: false,
    });
    expect(sup.current().loadErrorCode).toBeNull();
  });

  it("says whether the latest load failed by the order of the loads, not by their times", async () => {
    let load: Load = failure(1);
    const times = [
      "2026-10-29T10:30:00.000Z",
      "2026-10-29T09:00:00.000Z",
      "2026-10-29T08:00:00.000Z",
    ];
    const { sup } = supervisorLoading(
      async () => load,
      () => new Date(times.shift()!),
    );
    await sup.reload();
    expect(sup.loadHistory().latestLoadFailed).toBe(true);

    load = undefined;
    await sup.reload();
    expect(sup.loadHistory()).toMatchObject({
      failures: [{ at: "2026-10-29T10:30:00.000Z" }],
      lastCleanLoadAt: "2026-10-29T09:00:00.000Z",
      latestLoadFailed: false,
    });

    load = failure(2);
    await sup.reload();
    expect(sup.loadHistory()).toMatchObject({
      failures: [{ at: "2026-10-29T08:00:00.000Z" }, { at: "2026-10-29T10:30:00.000Z" }],
      lastCleanLoadAt: "2026-10-29T09:00:00.000Z",
      latestLoadFailed: true,
    });
  });

  it("answers a copy the caller cannot change the history through", async () => {
    const { sup } = supervisorLoading(async () => failure(1));
    await sup.reload();
    const first = sup.loadHistory();
    first.failures.pop();
    expect(() => {
      (sup.loadHistory().failures[0] as { code: string }).code = "changed";
    }).toThrow(TypeError);
    expect(sup.loadHistory().failures).toEqual([
      expect.objectContaining({ code: "credentials.key_version_unknown" }),
    ]);
  });

  it("records nothing when stop() lands while the settings are being read", async () => {
    let release!: () => void;
    let entered!: () => void;
    const released = new Promise<void>((r) => (release = r));
    const reached = new Promise<void>((r) => (entered = r));
    const { sup } = supervisorLoading(async () => {
      entered();
      await released;
      return failure(1);
    });
    const reloading = sup.reload();
    await reached;
    await sup.stop();
    release();
    await reloading;
    expect(sup.loadHistory()).toEqual({
      failures: [],
      lastCleanLoadAt: null,
      latestLoadFailed: false,
    });
  });
});

describe("scheduled backup passes", () => {
  async function prepared(overrides: Partial<BackupSupervisorDeps> = {}) {
    const dest = await makeDestDir();
    const refs: Refs = {
      config: localFsConfig([dest], STRONG_KEY_1),
      role: "primary",
      venueDir: await makeVenueDir(),
      logs: [],
    };
    const now = overrides.now ?? (() => new Date("2026-11-17T12:00:00Z"));
    const sup = new BackupSupervisor({
      nodeId: BACKUP_NODE_ID,
      buildConfig: async () => refs.config,
      readSingletonRole: () => refs.role,
      venueDir: refs.venueDir,
      modules: ALL_MODULES,
      environment: "production",
      stateDir: await makeStateDir(),
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      // These cases never step the clock, so the steady clock moves with it.
      steadyNow: () => now().getTime(),
      log: () => {},
      ...overrides,
      now,
    });
    return { sup, refs, dest };
  }

  it("notifies after every reload, including disabled settings", async () => {
    const onReloaded = vi.fn();
    const { sup, refs } = await prepared({ onReloaded });
    refs.config = undefined;
    try {
      await sup.reload();
      await sup.reload();
      expect(onReloaded).toHaveBeenCalledTimes(2);
    } finally {
      await sup.stop();
    }
  });

  it("reload builds no loop; a due pass backs up and keeps its next fire time", async () => {
    const { sup, dest } = await prepared();
    try {
      await sup.reload();
      expect(await listArchives(dest)).toEqual([]);
      const signal = new AbortController().signal;
      expect(await sup.pass(new Date("2026-11-17T12:00:00Z"), signal)).toEqual({
        nextDueAt: new Date("2026-11-17T13:00:00Z"),
        waitMs: 3_600_000,
      });
      expect(await listArchives(dest)).toHaveLength(1);
      expect(await sup.pass(new Date("2026-11-17T12:30:00Z"), signal)).toEqual({
        nextDueAt: new Date("2026-11-17T13:00:00Z"),
        waitMs: 3_600_000,
      });
      expect(await listArchives(dest)).toHaveLength(1);
    } finally {
      await sup.stop();
    }
  });

  it("refuses a manual backup while a scheduled backup is copying", async () => {
    const copy = gate();
    const archive = store.archiveInWorker;
    vi.spyOn(store, "archiveInWorker").mockImplementation(async (...args) => {
      copy.entered();
      await copy.released;
      await archive(...args);
    });
    const { sup, dest } = await prepared();
    let scheduled: Promise<unknown> | undefined;
    try {
      await sup.reload();
      scheduled = sup.pass(new Date("2026-11-17T12:00:00Z"), new AbortController().signal);
      await copy.reached;
      expect(() => sup.runNow()).toThrow(
        expect.objectContaining({ code: "backup.run_in_progress" }),
      );
      copy.release();
      await scheduled;
      expect(await listArchives(dest)).toHaveLength(1);
    } finally {
      copy.release();
      await scheduled;
      await sup.stop();
    }
  });

  it("retries a due backup after a manual backup without moving the scheduled deadline", async () => {
    let now = new Date("2026-11-17T12:00:00Z");
    const deadlines = vi.fn();
    const bus = new LiveEvents();
    const { sup, dest } = await prepared({ now: () => now, onScheduled: deadlines, bus });
    const published: ReturnType<BackupSupervisor["status"]>[] = [];
    bus.subscribe((event) => {
      if (event.kind === "change" && event.change.resources.some((r) => r.type === "backup_status"))
        published.push(sup.status());
    });
    const copy = gate();
    const pass = () => sup.pass(now, new AbortController().signal);
    let manual: Promise<void> | undefined;
    try {
      await sup.reload();
      await pass();
      deadlines.mockClear();
      const archive = store.archiveInWorker;
      vi.spyOn(store, "archiveInWorker").mockImplementationOnce(async (...args) => {
        copy.entered();
        await copy.released;
        await archive(...args);
      });
      now = new Date("2026-11-17T12:50:00Z");
      await Promise.all(published);
      published.length = 0;
      manual = sup.runNow();
      await copy.reached;
      expect(sup.runStartedAt).toBe(now.toISOString());
      expect(await published[0]).toMatchObject({
        activeRun: { kind: "manual", startedAt: now.toISOString() },
      });
      now = new Date("2026-11-17T13:00:00Z");
      expect(await pass()).toEqual({ nextDueAt: new Date("2026-11-17T13:01:00Z") });
      expect(deadlines).not.toHaveBeenCalled();
      copy.release();
      await manual;
      expect(await published.at(-1)).not.toHaveProperty("activeRun");
      expect(await listArchives(dest)).toHaveLength(2);
      now = new Date("2026-11-17T13:01:00Z");
      expect(await pass()).toEqual({
        nextDueAt: new Date("2026-11-17T14:01:00Z"),
        waitMs: 3_600_000,
      });
      expect(await listArchives(dest)).toHaveLength(3);
    } finally {
      copy.release();
      await manual;
      await Promise.all(published);
      await sup.stop();
    }
  });

  it("cancels a checked shutdown while an already running manual backup finishes", async () => {
    const copy = gate();
    const archive = store.archiveInWorker;
    vi.spyOn(store, "archiveInWorker").mockImplementation(async (...args) => {
      copy.entered();
      await copy.released;
      await archive(...args);
    });
    const { sup, dest } = await prepared();
    let manual: Promise<void> | undefined;
    let shutdown: Promise<void> | undefined;
    try {
      await sup.reload();
      manual = sup.runNow();
      await copy.reached;
      const controller = new AbortController();
      const reason = new Error("Cancelled shutdown");
      let refusal: unknown;
      shutdown = sup.runForShutdown(controller.signal, null).catch((error) => {
        refusal = error;
      });
      controller.abort(reason);
      await vi.waitFor(() => expect(refusal).toBe(reason));
      copy.release();
      await manual;
      await shutdown;
      expect(await listArchives(dest)).toHaveLength(1);
    } finally {
      copy.release();
      await Promise.all([manual, shutdown]);
      await sup.stop();
    }
  });

  it("drains the manual copy before reload closes its destination and reports the stop", async () => {
    const copy = gate<AbortSignal>();
    const archive = store.archiveInWorker;
    vi.spyOn(store, "archiveInWorker").mockImplementation(async (source, target, signal) => {
      copy.entered(signal!);
      await copy.released;
      await archive(source, target, signal);
    });
    const backends: StorageBackend[] = [];
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    const { sup, refs, dest } = await prepared({
      outcomes,
      buildBackend: (destination) => {
        const backend = buildBackupBackend(destination);
        backends.push(backend);
        return backend;
      },
    });
    let manual: Promise<void> | undefined;
    let reloading: Promise<void> | undefined;
    try {
      await sup.reload();
      const close = vi.spyOn(backends[0]!, "close");
      manual = sup.runNow();
      const signal = await copy.reached;
      refs.config = localFsConfig([dest], STRONG_KEY_2);
      reloading = sup.reload();
      await vi.waitFor(() => expect(signal.aborted).toBe(true));
      expect(() => sup.runNow()).toThrow(
        expect.objectContaining({ code: "backup.reload_in_progress" }),
      );
      expect(close).not.toHaveBeenCalled();
      copy.release();
      await Promise.all([manual, reloading]);
      expect(close).toHaveBeenCalledOnce();
      expect(await listArchives(dest)).toEqual([]);
      expect(await sup.status()).toHaveProperty("runStoppedCode", "backup.settings_changed");
    } finally {
      copy.release();
      await Promise.all([manual, reloading]);
      await sup.stop();
    }
  });

  it("a reload aborts a copy before it can upload under the replaced settings", async () => {
    let entered!: () => void;
    let release!: () => void;
    const reached = new Promise<void>((r) => {
      entered = r;
    });
    const held = new Promise<void>((r) => {
      release = r;
    });
    const combinedSignals = vi.spyOn(AbortSignal, "any");
    const { sup, refs, dest } = await prepared({
      openVenue: async (dir) => {
        const archive = store.archiveInWorker;
        vi.spyOn(store, "archiveInWorker").mockImplementation(async (source, file, signal) => {
          entered();
          await held;
          await archive(source, file, signal);
        });
        return openVenueDatabase(dir);
      },
    });
    let running: Promise<unknown> | undefined;
    let loading: Promise<void> | undefined;
    try {
      await sup.reload();
      running = sup.pass(new Date("2026-11-17T12:00:00Z"), new AbortController().signal);
      await reached;
      const combined = combinedSignals.mock.results[0]!.value as AbortSignal;
      refs.config = undefined;
      loading = sup.reload();
      await vi.waitFor(() => expect(combined.aborted).toBe(true));
      release();
      await Promise.all([running, loading]);
      expect(await listArchives(dest)).toEqual([]);
      expect(sup.current().enabled).toBe(false);
    } finally {
      release();
      await Promise.all([running, loading]);
      await sup.stop();
    }
  });

  it("a runner stop reaches the copy and prevents upload", async () => {
    let entered!: (signal: AbortSignal) => void;
    let release!: () => void;
    const reached = new Promise<AbortSignal>((resolve) => {
      entered = resolve;
    });
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const archive = store.archiveInWorker;
    vi.spyOn(store, "archiveInWorker").mockImplementation(async (source, target, signal) => {
      entered(signal!);
      await held;
      await archive(source, target, signal);
    });
    const { sup, dest } = await prepared();
    const controller = new AbortController();
    let running: Promise<unknown> | undefined;
    try {
      await sup.reload();
      running = sup.pass(new Date("2026-11-17T12:00:00Z"), controller.signal);
      const copySignal = await reached;
      controller.abort();
      expect(copySignal.aborted).toBe(true);
      release();
      await running;
      expect(await listArchives(dest)).toEqual([]);
    } finally {
      release();
      await running;
      await sup.stop();
    }
  });

  it("a primary pass reloads settings last loaded while not primary", async () => {
    const { sup, refs, dest } = await prepared();
    refs.role = "secondary";
    try {
      await sup.reload();
      expect(sup.current().enabled).toBe(false);
      refs.role = "primary";
      await sup.pass(new Date("2026-11-17T12:00:00Z"), new AbortController().signal);
      expect(await listArchives(dest)).toHaveLength(1);
      expect(sup.current().enabled).toBe(true);
    } finally {
      await sup.stop();
    }
  });

  it("refuses a backup asked for on a box that is not the main one, reloading, or stopped, and a download while its backups use an older key", async () => {
    const reload = gate();
    let held = false;
    const { sup, refs, dest } = await prepared({
      buildConfig: async () => {
        if (held) reload.entered();
        if (held) await reload.released;
        return refs.config;
      },
    });
    onTestFinished(() => (reload.release(), sup.stop()));
    const attempt = new AbortController().signal;
    const key = KEY_RECORDS[0]!;
    const file = { attempt, key, downloadPath: join(dest, "asked.wbk"), spaceFloorBytes: 0 };
    const asks = [
      async () => sup.runNow(),
      () => sup.runForShutdown(attempt, null),
      () => sup.runForShutdownDownload(attempt, key, null),
      () => sup.captureDownload(file),
    ];
    const answers = () =>
      Promise.all(asks.map((ask) => ask().catch((error: AppError) => error.code)));
    await sup.reload();
    refs.role = "secondary";
    expect(await answers()).toEqual(Array(4).fill("backup.not_primary"));
    refs.role = "primary";
    expect(await sup.captureDownload({ ...file, key: KEY_RECORDS[1]! })).toBe("older_key");
    held = true;
    const loading = sup.reload();
    await reload.reached;
    const busy = "backup.reload_in_progress";
    expect(await answers()).toEqual([busy, busy, busy, "settings_changed"]);
    reload.release();
    await loading;
    await sup.stop();
    expect(await answers()).toEqual(Array(4).fill("backup.not_enabled"));
    expect(await readdir(dest)).toEqual([]);
  });

  it("a pass during a reload retries in one minute", async () => {
    let release!: () => void;
    let entered!: () => void;
    const reached = new Promise<void>((r) => {
      entered = r;
    });
    const waiting = new Promise<void>((r) => {
      release = r;
    });
    const { sup } = await prepared({
      buildConfig: async () => {
        entered();
        await waiting;
        return undefined;
      },
    });
    const loading = sup.reload();
    try {
      await reached;
      expect(
        await sup.pass(new Date("2026-11-17T12:00:00Z"), new AbortController().signal),
      ).toEqual({ nextDueAt: new Date("2026-11-17T12:01:00Z") });
    } finally {
      release();
      await loading;
      await sup.stop();
    }
  });

  it("a due job makes no backup after demotion and closes its supervisor", async () => {
    let at = new Date("2026-11-17T12:00:00Z");
    let closes = 0;
    const { sup, refs, dest } = await prepared({
      now: () => at,
      openVenue: async (dir) => {
        const store = await openVenueDatabase(dir);
        const close = store.close.bind(store);
        return {
          ...store,
          close: async () => {
            closes++;
            await close();
          },
        };
      },
    });
    const runner = createJobRunner({ now: () => at, log: () => {}, subscribe: () => () => {} });
    try {
      await sup.reload();
      runner.add(backupsJob(sup, () => refs.role === "primary"));
      await vi.waitFor(() => expect(runner.views()["backups.scheduled"]?.state).toBe("waiting"), {
        timeout: 5000,
      });
      expect(await listArchives(dest)).toHaveLength(1);
      refs.role = "secondary";
      at = new Date("2026-11-17T13:00:00Z");
      runner.wake("backups.scheduled");
      await vi.waitFor(
        () => {
          const view = runner.views()["backups.scheduled"]!;
          expect(view.lastTurnAt).toBe(at.toISOString());
          expect(view.state).not.toBe("running");
        },
        { timeout: 5000 },
      );
      await runner.stopJobs();
      expect(await listArchives(dest)).toHaveLength(1);
      expect(closes).toBe(1);
    } finally {
      await runner.stopJobs();
      await sup.stop();
    }
  });

  it("a settings reload wakes the job and uses the new key", async () => {
    const runner = createJobRunner({
      now: () => new Date("2026-11-17T12:00:00Z"),
      log: () => {},
      subscribe: () => () => {},
    });
    const { sup, refs, dest } = await prepared({
      onReloaded: () => runner.wake("backups.scheduled"),
    });
    try {
      await sup.reload();
      runner.add(backupsJob(sup, () => refs.role === "primary"));
      await vi.waitFor(async () => expect((await sup.status()).archiveUnderCurrentKey).toBe(true), {
        timeout: 5000,
      });
      refs.config = localFsConfig([dest], STRONG_KEY_2);
      await sup.reload();
      await vi.waitFor(async () => expect((await sup.status()).archiveUnderCurrentKey).toBe(true), {
        timeout: 5000,
      });
      const archives = await listArchives(dest);
      expect(archives).toHaveLength(2);
      const bodies = await Promise.all(archives.map((key) => readFile(join(dest, key))));
      expect(
        bodies.filter((body) => {
          try {
            openUnder(body, STRONG_KEY_2);
            return true;
          } catch {
            return false;
          }
        }),
      ).toHaveLength(1);
      refs.role = "secondary";
      runner.wake("backups.scheduled");
      await vi.waitFor(
        () => expect(runner.views()["backups.scheduled"]?.state).toBe("not_applicable"),
        { timeout: 5000 },
      );
    } finally {
      await runner.stopJobs();
      await sup.stop();
    }
    expect(await listArchives(dest)).toHaveLength(2);
  });
});

describe("BackupSupervisor says why a place holds no backup it can show", () => {
  const SAVED_AT = "2026-11-17T12:00:00.000Z";
  const nightly = { kind: "wall-clock", days: "daily", at: { hour: 23, minute: 0 } } as const;

  async function prepared(
    choice: Partial<ArchiveSettings> = {},
    overrides: Partial<BackupSupervisorDeps> = {},
  ) {
    const dest = await makeDestDir();
    const settings: ArchiveSettings = {
      revision: "6f1c2a43-8a49-4d0f-9b51-4d4f4c7c2a10",
      enabled: true,
      cloud: false,
      destinations: [{ kind: "local-fs", id: "primary", dir: dest }],
      schedule: nightly,
      retention: { count: 7, days: 30 },
      destinationTimeoutMs: 900_000,
      ...choice,
    };
    const clock = { now: new Date(SAVED_AT) };
    const stateDir = overrides.stateDir ?? (await makeStateDir());
    const sup = new BackupSupervisor({
      nodeId: BACKUP_NODE_ID,
      buildConfig: () =>
        loadBackupSettings({
          env: backupKeyEnv(KEY_RECORDS[0]!),
          readSealedWithMeta: async () => ({
            meta: { keyVersion: 1, writtenAt: SAVED_AT, digest: "0123456789abcdef" },
            settings,
          }),
        }),
      readSingletonRole: () => "primary",
      venueDir: await makeVenueDir(),
      modules: ALL_MODULES,
      environment: "production",
      stateDir,
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      steadyNow: () => clock.now.getTime(),
      log: () => {},
      now: () => clock.now,
      ...overrides,
    });
    const place = async () => {
      const { backupStatus } = await sup.status();
      if (!backupStatus.configured) throw new Error("backups are not set up");
      return backupStatus.destinations[0]!;
    };
    return { sup, dest, clock, stateDir, place };
  }

  it("says a place with nothing in it is waiting for its first backup until the planned time has passed", async () => {
    const { sup, clock, place } = await prepared();
    try {
      await sup.reload();
      clock.now = new Date("2026-11-17T22:59:59Z");
      expect(await place()).toMatchObject({
        awaitingFirst: true,
        stale: true,
        lastBackupAt: null,
        readErrorCode: null,
      });
      clock.now = new Date("2026-11-17T23:00:00Z");
      expect(await place()).not.toHaveProperty("awaitingFirst");
      clock.now = new Date("2026-11-17T22:00:00Z");
      await sup.runNow();
      // The folder dates its files by the machine's own clock.
      clock.now = new Date();
      expect(await place()).toMatchObject({ stale: false, lastBackupAt: expect.any(String) });
      expect(await place()).not.toHaveProperty("awaitingFirst");
    } finally {
      await sup.stop();
    }
  });

  it("raises no alert until the first planned backup is due, then says there is none yet when it never started", async () => {
    const { sup, clock } = await prepared();
    const bell = backupAlertSource({
      listStatus: async () => (await sup.status()).backupStatus,
      outcomes: { failed: new Map() },
      now: () => clock.now,
      readStream: () => ({
        state: "streaming",
        generation: "gen-0-node-a-20261117T110000Z",
        reason: null,
        stateSince: SAVED_AT,
        bucketProblem: null,
        lagMs: 0,
        lastConfirmedUploadAt: SAVED_AT,
      }),
    });
    const alerts = () => bell.read({ tx: {} as never, now: clock.now });
    try {
      await sup.reload();
      clock.now = new Date("2026-11-17T22:59:59Z");
      expect(await alerts()).toEqual([]);
      clock.now = new Date("2026-11-18T09:00:00Z");
      expect(await alerts()).toEqual([
        expect.objectContaining({
          code: "backup.destination_overdue",
          params: { destination: "primary", noneYet: true },
          severity: "error",
        }),
      ]);
    } finally {
      await sup.stop();
    }
  });

  it("does not say a place waits for its first backup when it could not be read or the plan is not known", async () => {
    const unread = await prepared(
      {},
      {
        buildBackend: (dest) => {
          const backend = new LocalFsBackend(dest.id, "/unused");
          backend.list = async () => {
            throw new AppError("backup.destination_timed_out", { timeoutMs: 1 });
          };
          return backend;
        },
      },
    );
    const noClock = await prepared(
      {},
      {
        readClock: () => Promise.reject(new Error("no venue clock")),
      },
    );
    try {
      await unread.sup.reload();
      expect(await unread.place()).toMatchObject({ readErrorCode: "backup.destination_timed_out" });
      expect(await unread.place()).not.toHaveProperty("awaitingFirst");
      await noClock.sup.reload();
      expect(await noClock.place()).toMatchObject({ lastBackupAt: null, readErrorCode: null });
      expect(await noClock.place()).not.toHaveProperty("awaitingFirst");
    } finally {
      await unread.sup.stop();
      await noClock.sup.stop();
    }
  });

  it("still waits while that first backup is running", async () => {
    const copy = gate();
    const archive = store.archiveInWorker;
    vi.spyOn(store, "archiveInWorker").mockImplementation(async (...args) => {
      copy.entered();
      await copy.released;
      await archive(...args);
    });
    const { sup, clock, place } = await prepared();
    let run: Promise<unknown> | undefined;
    try {
      await sup.reload();
      clock.now = new Date("2026-11-18T09:00:00Z");
      expect(await place()).not.toHaveProperty("awaitingFirst");
      run = sup.runNow();
      await copy.reached;
      expect(await place()).toMatchObject({ awaitingFirst: true });
    } finally {
      copy.release();
      await run;
      await sup.stop();
    }
  });

  it("passes on that the storage refused the access key", async () => {
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    const { sup, place } = await prepared({}, { outcomes });
    const failWith = (status: number) =>
      recordBackupOutcome(
        outcomes,
        "primary",
        false,
        SAVED_AT,
        new AppError("backup.destination_request_failed", {
          operation: "put",
          key: "k",
          status,
          name: "Refused",
        }),
      );
    try {
      await sup.reload();
      failWith(403);
      expect(await place()).toMatchObject({ keyRefused: true });
      failWith(500);
      expect(await place()).not.toHaveProperty("keyRefused");
    } finally {
      await sup.stop();
    }
  });

  it.each([
    ["was ended", "revoke", { readErrorCode: "backup.cloud_disconnected" }],
    ["cannot be reached", "offline", { readErrorCode: "cloud.unavailable" }],
  ] as const)(
    "tells a Cloud connection that has ended from a Cloud that cannot be reached: it %s",
    async (_name, change, expected) => {
      const cloud = await installationFixture(undefined, { snapshots: () => "ready" });
      const { sup, place } = await prepared(
        { cloud: true, destinations: [] },
        { readCloudStatus: cloud.client.status },
      );
      try {
        await cloud.client.refresh();
        await sup.reload();
        expect(await place()).toMatchObject({ id: "cloud", readErrorCode: null });
        cloud[change]();
        await cloud.client.refresh().catch(() => undefined);
        vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 90 * 86_400_000 });
        const found = await place();
        expect(found).toMatchObject({ ...expected, stale: true, lastBackupAt: null });
        expect(found).not.toHaveProperty("cloudElsewhere");
        expect(found).not.toHaveProperty("dueAt");
      } finally {
        vi.useRealTimers();
        await sup.stop();
        await cloud.close();
      }
    },
  );

  it("tells a box that holds no Cloud connection, as after a restore, from a Cloud that cannot be reached", async () => {
    const cloud = await installationFixture(undefined, { unpaired: true });
    const { sup, place } = await prepared(
      { cloud: true, destinations: [] },
      { readCloudStatus: cloud.client.status },
    );
    try {
      await sup.reload();
      expect((await cloud.client.status()).state).toBe("not_connected");
      expect(await place()).toMatchObject({ readErrorCode: "backup.cloud_disconnected" });
    } finally {
      await sup.stop();
      await cloud.close();
    }
  });

  it("says when the restaurant went live on another box", async () => {
    const cloud = await installationFixture(undefined, { snapshots: () => "ready" });
    const { sup, place } = await prepared(
      { cloud: true, destinations: [] },
      { readCloudStatus: cloud.client.status },
    );
    try {
      await cloud.client.refresh();
      cloud.replaceByLiveBox();
      await cloud.client.refresh();
      await sup.reload();
      expect(await place()).toMatchObject({
        readErrorCode: "backup.cloud_disconnected",
        cloudElsewhere: true,
      });
    } finally {
      await sup.stop();
      await cloud.close();
    }
  });

  it("skips a fresh weekly file on restart and settings save but sends one for an upgrade", async () => {
    const cloud = await installationFixture(undefined, { snapshots: () => "ready" });
    const store = vi.fn(async () => ({ stored: true, errorCode: null }));
    const { sup, clock } = await prepared(
      { cloud: true, destinations: [], schedule: { kind: "interval", ms: 3600000 } },
      {
        readCloudStatus: cloud.client.status,
        liveCopy: () => true,
        cloudTarget: {
          id: "cloud",
          readCaptureState: async () => ({
            storedAt: Date.parse("2026-11-16T23:00Z"),
            pending: false,
            weeklyVenueId: "venue",
          }),
          roomNeeded: async () => 0,
          store,
        },
      },
    );
    const signal = new AbortController().signal;
    try {
      await cloud.client.refresh();
      for (const resumeCloudDeadline of [true, false]) {
        await sup.reload({ resumeCloudDeadline });
        await sup.pass(clock.now, signal);
      }
      expect(store).not.toHaveBeenCalled();
      expect(await sup.runForUpgrade(signal)).toBe(true);
      expect(store).toHaveBeenCalledOnce();
    } finally {
      await sup.stop();
      await cloud.close();
    }
  });

  it.each([true, false])("reports the weekly deadline with a local folder: %s", async (local) => {
    const cloud = await installationFixture(undefined, { snapshots: () => "ready" });
    let saved: boolean | Error = true;
    let live: boolean | undefined;
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    const { sup, clock } = await prepared(
      { cloud: true, ...(local ? {} : { destinations: [] }) },
      {
        outcomes,
        liveCopy: () => live,
        readCloudStatus: cloud.client.status,
        cloudTarget: {
          id: "cloud",
          readCaptureState: async () => {
            if (saved instanceof Error) throw saved;
            return saved
              ? {
                  storedAt: Date.parse("2026-11-16T23:00Z"),
                  pending: false,
                  weeklyVenueId: "venue",
                }
              : undefined;
          },
          roomNeeded: async () => 0,
          store: async () => ({ stored: true, errorCode: null }),
        },
      },
    );
    const dates = async () => {
      const { backupStatus } = await sup.status(true);
      if (!backupStatus.configured) throw new Error("backups are not set up");
      return backupStatus.destinations.map(({ id, dueAt, readErrorCode }) => ({
        readErrorCode,
        id,
        dueAt,
      }));
    };
    try {
      await cloud.client.refresh();
      await sup.reload();
      expect((await sup.status(true)).cloudWeekly).toBe("now");
      live = true;
      await sup.pass(clock.now, new AbortController().signal);
      const weekly = {
        id: "cloud",
        readErrorCode: null,
        dueAt: "2026-11-23T23:00:00.000Z",
      };
      const folder = { id: "primary", readErrorCode: null, dueAt: "2026-11-17T23:00:00.000Z" };
      expect(await dates()).toEqual(local ? [folder, weekly] : [weekly]);
      live = false;
      expect((await sup.status(true)).cloudWeekly).toBe("paused");
      expect((await dates()).at(-1)?.dueAt).toBe(folder.dueAt);
      live = true;
      for (const id of ["stream", "spare"]) {
        outcomes.failed.set(id, { at: clock.now.toISOString() });
        expect((await sup.status(true)).cloudWeekly).toBe("paused");
        expect((await dates()).at(-1)?.dueAt).toBe(folder.dueAt);
        outcomes.failed.clear();
      }
      expect((await sup.status(true)).cloudWeekly).toBe("now");
      expect((await dates()).at(-1)).toEqual(weekly);
      saved = false;
      expect((await dates()).at(-1)).toEqual({ id: "cloud", readErrorCode: null });
      saved = true;
      cloud.offline();
      await cloud.client.refresh().catch(() => undefined);
      expect((await dates()).at(-1)).toEqual({ ...weekly, readErrorCode: "cloud.unavailable" });
      saved = new Error("no timing");
      expect((await dates()).at(-1)?.readErrorCode).toBe("cloud.unavailable");
      await sup.reload();
      if (local) expect((await dates())[0]).toEqual({ id: "primary", readErrorCode: null });
    } finally {
      await sup.stop();
      await cloud.close();
    }
  });

  it("judges weekly Cloud by the missed Monday or the first loss, even without a live copy", async () => {
    const cloud = await installationFixture(undefined, { snapshots: () => "ready" });
    const storedAt = Date.parse("2026-11-16T23:00Z");
    let replacementDueAt: number | undefined;
    let confirmedAt: number | undefined;
    const { sup, clock, place } = await prepared(
      { cloud: true, destinations: [] },
      {
        readCloudStatus: cloud.client.status,
        cloudTarget: {
          id: "cloud",
          readCaptureState: async () => ({
            storedAt,
            pending: false,
            weeklyVenueId: "venue",
            replacementDueAt,
            confirmedAt,
          }),
          roomNeeded: async () => 0,
          store: async () => {
            throw new Error("unexpected upload");
          },
        },
      },
    );
    try {
      await cloud.client.refresh();
      await sup.reload();
      clock.now = new Date("2026-11-24T23:00Z");
      expect((await place()).stale).toBe(false);
      clock.now = new Date(clock.now.getTime() + 1);
      expect((await place()).stale).toBe(true);
      replacementDueAt = Date.parse("2026-11-17T12:00Z");
      clock.now = new Date("2026-11-18T12:00Z");
      expect(await place()).toMatchObject({
        dueAt: SAVED_AT,
        stale: false,
        lastBackupAt: null,
        lastBackupStartedAt: null,
      });
      confirmedAt = Date.parse("2026-11-09T23:00Z");
      clock.now = new Date(clock.now.getTime() + 1);
      expect(await place()).toMatchObject({
        dueAt: SAVED_AT,
        stale: true,
        lastBackupAt: "2026-11-09T23:00:00.000Z",
      });
    } finally {
      await sup.stop();
      await cloud.close();
    }
  });

  it("gives the last Cloud backup's time while the box still has it, and none after", async () => {
    const cloud = await installationFixture(undefined, { snapshots: () => "ready" });
    const stateDir = await makeStateDir();
    const { registration } = await cloud.client.status();
    const target = cloudArchive.createCloudArchiveTarget({
      stateDir,
      connection: cloud.client,
      sourceNodeId: BACKUP_NODE_ID,
      isPrimary: () => true,
      upload: async () => {},
    });
    const { sup, clock, place } = await prepared(
      { cloud: true, destinations: [] },
      { stateDir, cloudTarget: target, readCloudStatus: cloud.client.status },
    );
    const file = join(stateDir, "cloud/snapshots/state.json");
    try {
      await cloud.client.refresh();
      await mkdir(dirname(file), { recursive: true });
      await writeFile(
        file,
        JSON.stringify({
          version: 1,
          installationId: registration!.installationId,
          venueId: registration!.venueId,
          lastMonth: "2026-11",
          storedAt: Date.parse("2026-11-16T23:00:00Z"),
        }),
      );
      cloud.revoke();
      await cloud.client.refresh();
      await sup.reload();
      expect(await place()).toMatchObject({
        readErrorCode: "backup.cloud_disconnected",
        lastBackupAt: "2026-11-16T23:00:00.000Z",
        // A removal must not take this backup as made since a takeover (`recoveredRecordsBackup`).
        lastBackupStartedAt: null,
        ageSeconds: 13 * 3600,
        stale: true,
      });
      await writeFile(file, "damaged");
      expect(await place()).toMatchObject({
        readErrorCode: "backup.cloud_disconnected",
        lastBackupAt: null,
      });
      clock.now = new Date("2026-11-17T12:05:00Z");
      await rm(file);
      expect(await place()).toMatchObject({
        readErrorCode: "backup.cloud_disconnected",
        lastBackupAt: null,
        ageSeconds: null,
      });
    } finally {
      await sup.stop();
      await cloud.close();
    }
  });
});
