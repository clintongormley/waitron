import { once } from "node:events";
import { chmod, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BACKUP_DOWNLOAD_DIR, VENUE_FILE } from "@waitron/store";
import * as store from "@waitron/store";
import { makeMasterKey } from "@waitron/credentials";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { readArtifactFileHeader } from "./artifact-cipher-file.js";
import { backupKeyEnv } from "./backup-env-writer.js";
import type { BackupConfig } from "./backup-config.js";
import {
  BACKUP_DOWNLOAD_KEEP_MS,
  createBackupDownload,
  type BackupDownload,
  type BackupDownloadDeps,
} from "./backup-download.js";
import { parseBackupArchiveKey } from "./backup-keys.js";
import { createStagingTurn } from "./backup-staging-turn.js";
import { BackupSupervisor } from "./backup-supervisor.js";
import { SPACE_LOW_BYTES } from "./free-space-watch.js";
import { ALL_MODULES } from "./modules.js";
import { RECOVERY_FILES, unpackStateFiles } from "./state-secrets.js";
import { heldBackupKey } from "./testing/backup-key.js";
import { BACKUP_NODE_ID } from "./testing/backup-node.js";
import { mintMasterKey } from "./testing/master-key.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const PERSON = "00000000-0000-4000-8000-000000000051";
const OTHER = "00000000-0000-4000-8000-000000000052";
const MASTER_KEY = makeMasterKey();
const HELD = heldBackupKey(MASTER_KEY);

afterEach(() => vi.restoreAllMocks());

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
}

type Capture = BackupDownloadDeps["supervisor"]["captureDownload"];
const writes =
  (text: string): Capture =>
  async ({ downloadPath }) => {
    await writeFile(downloadPath, text);
    return "made";
  };

/** One box's download; `again` is the same box after a restart. */
async function box(options: { capture?: Capture; maxBytes?: number } = {}) {
  await mintMasterKey(suite.db, { bytes: MASTER_KEY });
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-bdl-"));
  onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
  const at = { now: new Date("2026-12-20T10:00:00.000Z") };
  const uses = { capture: options.capture ?? writes("the backup"), env: backupKeyEnv(HELD) };
  const [log, wake, changed] = [vi.fn(), vi.fn(), vi.fn()];
  const make = (over: Partial<BackupDownloadDeps> = {}) =>
    createBackupDownload({
      supervisor: { captureDownload: (input) => uses.capture(input), current: () => ({}) },
      db: suite.db,
      nodeId: BACKUP_NODE_ID,
      stateDir,
      readBoxEnv: async () => uses.env,
      now: () => at.now,
      changed,
      wake,
      log,
      maxBytes: options.maxBytes,
      ...over,
    });
  const files = () => readdir(join(stateDir, BACKUP_DOWNLOAD_DIR)).catch(() => []);
  const download = await make();
  /** Starts a file whose copy has written a part and waits for its signal. */
  const copying = async (run: () => unknown = () => pass(download)) => {
    const started = gate();
    uses.capture = async ({ downloadPath, attempt }) => {
      await writeFile(downloadPath, "part");
      started.open();
      return untilAborted(attempt);
    };
    const { id } = download.start(PERSON) as { id: string };
    const passing = run();
    await Promise.race([started.opened, passing]);
    return { id, passing };
  };
  return { download, again: make, copying, at, uses, files, stateDir, log, wake, changed };
}

const pass = (download: BackupDownload, signal = new AbortController().signal) =>
  download.job().pass({ now: new Date(), signal });

async function prepare(download: BackupDownload) {
  download.start(PERSON);
  await pass(download);
  return download.view();
}

async function ready(download: BackupDownload) {
  const view = await prepare(download);
  if (view.status !== "ready") throw new Error(`not ready: ${JSON.stringify(view)}`);
  return view;
}

async function untilAborted(signal: AbortSignal): Promise<never> {
  await once(signal, "abort");
  throw signal.reason;
}

describe("the one prepared file", () => {
  it("makes one file for two presses and remembers who pressed first", async () => {
    const capture = vi.fn(writes("the backup"));
    const { download, again, at } = await box({ capture, maxBytes: 10 });
    expect(download.view()).toEqual({ status: "idle" });
    const first = download.start(PERSON);
    expect(first).toEqual({ status: "making", id: expect.any(String), askedBy: PERSON });
    expect(download.start(OTHER)).toEqual(first);
    await pass(download);
    const view = download.view();
    expect(view).toEqual({
      ...first,
      status: "ready",
      name: expect.any(String),
      bytes: 10,
      until: "2026-12-20T11:00:00.000Z",
    });
    const named = parseBackupArchiveKey((view as { name: string }).name);
    expect(named).toMatchObject({ nodeId: BACKUP_NODE_ID, timestamp: at.now });
    expect(download.start(OTHER)).toEqual(view);
    await pass(download);
    expect(capture).toHaveBeenCalledTimes(1);
    expect((await again()).view()).toEqual({ status: "idle" });
  });

  it("deletes a file past its hour under a save, and before copying another", async () => {
    const { download, uses, at, files } = await box();
    const { id } = await ready(download);
    const { handle } = (await download.open(id))!;
    at.now = new Date(at.now.getTime() + BACKUP_DOWNLOAD_KEEP_MS - 1);
    expect((await pass(download)).nextDueAt).toEqual(new Date("2026-12-20T11:00:00.000Z"));
    expect(download.view()).toMatchObject({ status: "ready", id });
    at.now = new Date(at.now.getTime() + 1);
    expect(download.view()).toEqual({ status: "idle" });
    expect(await download.open(id)).toBeNull();
    await pass(download);
    expect(await files()).toEqual([]);
    expect(await handle.readFile("utf8")).toBe("the backup");
    await handle.close();
    await ready(download);

    at.now = new Date(at.now.getTime() + BACKUP_DOWNLOAD_KEEP_MS);
    const next = download.start(OTHER) as { id: string };
    uses.capture = async (input) => {
      expect(await files()).toEqual([next.id]);
      return writes("the next backup")(input);
    };
    await pass(download);
    expect(download.view()).toMatchObject({ status: "ready", id: next.id });
    expect(await files()).toEqual([next.id]);
  });

  it("deletes a file past its hour when the key cannot be read, and looks again in a minute", async () => {
    const { download, uses, at, files } = await box();
    await ready(download);
    Object.defineProperty(uses, "env", { get: () => expect.unreachable() });
    at.now = new Date(at.now.getTime() + BACKUP_DOWNLOAD_KEEP_MS);
    expect((await pass(download)).nextDueAt).toEqual(new Date(at.now.getTime() + 60_000));
    expect(await files()).toEqual([]);
  });

  it("cancels only the file named, leaves nothing and makes the next one", async () => {
    const { download, copying, uses, files } = await box();
    const { id, passing } = await copying();
    expect(download.cancel("another")).toBe(false);
    expect(download.cancel(id)).toBe(true);
    expect(download.view()).toEqual({ status: "idle" });
    uses.capture = writes("the next backup");
    download.start(OTHER);
    await passing;
    expect(download.view()).toMatchObject({ status: "ready", askedBy: OTHER, bytes: 15 });
    expect(await files()).toHaveLength(1);
  });

  it("Delete takes only the ready file named; a new master key takes it or stops one being made", async () => {
    const { download, copying, files } = await box();
    const { id } = await ready(download);
    expect(await download.remove("another")).toBe(false);
    expect(await files()).toEqual([id]);
    expect(await download.remove(id)).toBe(true);
    expect(download.view()).toEqual({ status: "idle" });
    expect(await files()).toEqual([]);
    await ready(download);
    await download.masterKeyTaken();
    expect(download.view()).toEqual({ status: "idle" });
    expect(await files()).toEqual([]);
    const { passing } = await copying();
    await download.masterKeyTaken();
    await passing;
    expect(download.view()).toMatchObject({ status: "refused", cause: "settings_changed" });
    expect(await files()).toEqual([]);
  });

  it.skipIf(process.getuid?.() === 0).each([
    ["the hour", 0],
    ["Delete", 1],
    ["a new master key", 1],
    ["a refused file", 0],
  ])("comes back in a minute when %s could not delete it", async (how, woken) => {
    const { download, at, files, stateDir, wake } = await box({
      capture: async (input) => {
        await writes("the backup")(input);
        await chmod(dirname(input.downloadPath), 0o500);
        return how === "a refused file" ? "settings_changed" : "made";
      },
    });
    const { id } = (await prepare(download)) as { id: string };
    wake.mockClear();
    if (how === "the hour") at.now = new Date(at.now.getTime() + BACKUP_DOWNLOAD_KEEP_MS);
    if (how === "Delete") expect(await download.remove(id)).toBe(true);
    if (how === "a new master key") await download.masterKeyTaken();
    expect(wake).toHaveBeenCalledTimes(woken);
    expect((await pass(download)).nextDueAt).toEqual(new Date(at.now.getTime() + 60_000));
    expect(await files()).toEqual([id]);
    await chmod(join(stateDir, BACKUP_DOWNLOAD_DIR, id), 0o700);
    await pass(download);
    expect(await files()).toEqual([]);
  });

  it.each([
    ["a crash", null],
    ["a clean stop", "box_restarted"],
    ["a stop before its pass", "box_restarted"],
    ["Shut down this box", "unknown"],
  ])("says after %s that the box restarted", async (how, cause) => {
    const { download, copying, again, at, files } = await box();
    const stopping = new AbortController();
    const { id, passing } = await copying(() =>
      how === "a stop before its pass" ? download.job().onStop!() : pass(download, stopping.signal),
    );
    if (how === "a clean stop") stopping.abort();
    if (how === "Shut down this box") download.stopForShutdown();
    if (how !== "a crash") {
      await passing;
      expect(download.view()).toMatchObject({ status: "refused", cause });
      expect(await files()).toEqual([]);
    }
    if (how === "a stop before its pass")
      expect(download.start(OTHER)).toMatchObject({ status: "refused", cause: "unknown" });
    const restarted = await again();
    const refused = { status: "refused", id, askedBy: PERSON, cause: "box_restarted" };
    expect(restarted.view()).toEqual(refused);
    at.now = new Date(at.now.getTime() + BACKUP_DOWNLOAD_KEEP_MS);
    await pass(restarted);
    expect(restarted.view()).toEqual({ status: "idle" });
    expect((await again()).view()).toEqual({ status: "idle" });
    stopping.abort();
    await passing;
  });

  it.each([
    ["no_key", {}, undefined],
    ["older_key", backupKeyEnv(heldBackupKey(makeMasterKey())), undefined],
    ["no_room", undefined, Object.assign(new Error("full"), { code: "ENOSPC" })],
    ["unknown", undefined, new Error("a fault")],
    ["over_limit", undefined, undefined],
  ])("refuses with %s", async (cause, env, failure) => {
    const { download, uses, files, again } = await box({
      capture: failure ? async () => Promise.reject(failure) : writes("the backup"),
      maxBytes: 9,
    });
    if (env !== undefined) uses.env = env as typeof uses.env;
    expect(await prepare(download)).toMatchObject({ status: "refused", cause, askedBy: PERSON });
    expect(await files()).toEqual([]);
    expect((await again()).view()).toEqual({ status: "idle" });
  });

  it.each([
    ["no_key", {}],
    ["older_key", backupKeyEnv(heldBackupKey(makeMasterKey()))],
  ])(
    "says %s before a press, and keeps the refusal past its hour, until the box holds a key it can use",
    async (cause, env) => {
      const { download, uses, at, changed } = await box();
      const held = uses.env;
      uses.env = env as typeof uses.env;
      await pass(download);
      await pass(download);
      expect([download.view(), changed.mock.calls.length]).toEqual([{ status: "idle", cause }, 1]);
      uses.env = held;
      await pass(download);
      expect([download.view(), changed.mock.calls.length]).toEqual([{ status: "idle" }, 2]);
      uses.env = env as typeof uses.env;
      await prepare(download);
      at.now = new Date(at.now.getTime() + BACKUP_DOWNLOAD_KEEP_MS);
      expect((await pass(download)).nextDueAt).toBeNull();
      expect(download.view()).toMatchObject({ status: "refused", cause });
      uses.env = held;
      await pass(download);
      expect(download.view()).toEqual({ status: "idle" });
    },
  );
});

describe("through the backup supervisor", () => {
  const OLD_BACKUP = "waitron-20261201T000000Z.old.backup.enc";

  async function realBox(backups: "on" | "off" | "never set up" = "never set up") {
    const venueDir = dirname(suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file);
    const f = await box();
    const recovery = RECOVERY_FILES.map((file) => [file, "Synthetic recovery fixture"]);
    await unpackStateFiles(Object.fromEntries(recovery), f.stateDir);
    const saved = await mkdtemp(join(f.stateDir, "saved-"));
    await writeFile(join(saved, OLD_BACKUP), "an old backup");
    const config =
      backups === "never set up"
        ? undefined
        : ({
            enabled: backups === "on",
            destinations: [{ kind: "local-fs", id: "primary", dir: saved }],
            ...HELD,
            recoveryKey: HELD.key,
            schedule: { kind: "interval", ms: 3_600_000 },
            retain: 7,
            retainDays: 365,
            staleAfterMs: 1,
            destinationTimeoutMs: 60_000,
          } as unknown as BackupConfig);
    const databaseBytes = (await stat(join(venueDir, VENUE_FILE))).size;
    const disk = { free: () => 2 * databaseBytes + SPACE_LOW_BYTES };
    const stagingTurn = createStagingTurn();
    const supervisor = new BackupSupervisor({
      buildConfig: async () => config,
      readSingletonRole: () => "primary",
      venueDir,
      modules: ALL_MODULES,
      environment: "preproduction",
      stateDir: f.stateDir,
      nodeId: BACKUP_NODE_ID,
      jitterSeed: "download",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: f.log,
      statfs: async () => ({ bavail: disk.free(), frsize: 1 }),
      stagingTurn,
    });
    onTestFinished(() => supervisor.stop());
    await supervisor.reload();
    const download = await f.again({ supervisor });
    return { ...f, download, supervisor, disk, databaseBytes, stagingTurn, saved };
  }

  it.each(["on", "off", "never set up"] as const)(
    "makes the nightly kind of file with backups %s, beside the old backups",
    async (backups) => {
      const { download, files, saved, stateDir } = await realBox(backups);
      const { id, name, bytes } = await ready(download);
      const path = join(stateDir, BACKUP_DOWNLOAD_DIR, id, name);
      expect(await files()).toEqual([id]);
      expect((await stat(path)).size).toBe(bytes);
      expect(await readArtifactFileHeader(path)).toMatchObject({ keyNumber: HELD.keyNumber });
      expect(await readdir(saved)).toEqual([OLD_BACKUP]);
      expect(await readdir(join(stateDir, store.BACKUP_STAGING_DIR))).toEqual([]);
    },
  );

  it.each(["to copy", "before packing", "while packing"])("needs room %s", async (when) => {
    const { download, disk, files, saved, databaseBytes } = await realBox("on");
    const realCopy = store.archiveInWorker;
    const copy = vi.spyOn(store, "archiveInWorker").mockImplementation(async (...args) => {
      await realCopy(...args);
      const copied = (await stat(args[1])).size;
      let readings = 0;
      disk.free = () =>
        when === "before packing"
          ? copied + SPACE_LOW_BYTES - 1
          : (readings++ === 0 ? copied : 0) + SPACE_LOW_BYTES;
    });
    if (when === "to copy") disk.free = () => 2 * databaseBytes + SPACE_LOW_BYTES - 1;
    const view = await prepare(download);
    expect(view).toMatchObject({ status: "refused", cause: "no_room" });
    const neededBytes = 2 * databaseBytes + SPACE_LOW_BYTES;
    if (when === "to copy")
      expect(view).toMatchObject({ neededBytes, availableBytes: neededBytes - 1 });
    else expect(Object.keys(view).sort()).toEqual(["askedBy", "cause", "id", "status"]);
    expect(copy).toHaveBeenCalledTimes(when === "to copy" ? 0 : 1);
    expect(await files()).toEqual([]);
    expect(await readFile(join(saved, OLD_BACKUP), "utf8")).toBe("an old backup");
  });

  it("waits for a scheduled run before it copies", async () => {
    const { download, stagingTurn } = await realBox();
    const copy = vi.spyOn(store, "archiveInWorker");
    const running = gate();
    const scheduled = stagingTurn.runBackup(() => running.opened);
    const capture = vi.spyOn(stagingTurn, "runBackup");
    download.start(PERSON);
    const passing = pass(download);
    await vi.waitFor(() => expect(capture).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(copy).not.toHaveBeenCalled();
    expect(download.view()).toMatchObject({ status: "making" });
    running.open();
    await scheduled;
    await passing;
    expect(download.view()).toMatchObject({ status: "ready" });
  });

  it("changed backup settings stop a file being made and leave a ready one", async () => {
    const { download, supervisor, files } = await realBox();
    const { id } = await ready(download);
    await supervisor.reload();
    expect(download.view()).toMatchObject({ status: "ready", id });
    await download.remove(id);
    const copying = gate();
    vi.spyOn(store, "archiveInWorker").mockImplementation(async (_source, _target, signal) => {
      copying.open();
      await untilAborted(signal!);
    });
    download.start(PERSON);
    const passing = pass(download);
    await copying.opened;
    await supervisor.reload();
    await passing;
    expect(download.view()).toMatchObject({ status: "refused", cause: "settings_changed" });
    expect(await files()).toEqual([]);
  });

  it("refuses while the running backups still use the key from before the last change", async () => {
    const { download, uses } = await realBox("on");
    uses.env = backupKeyEnv(heldBackupKey(MASTER_KEY, 2));
    expect(await prepare(download)).toMatchObject({ status: "refused", cause: "older_key" });
  });
});
