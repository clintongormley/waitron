import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BACKUP_DOWNLOAD_DIR, VENUE_FILE } from "@waitron/store";
import * as store from "@waitron/store";
import { makeMasterKey } from "@waitron/credentials";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { BackupOutcomeHolder } from "./alert-sources.js";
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
import { RECOVERY_FILES } from "./state-secrets.js";
import { heldBackupKey } from "./testing/backup-key.js";
import { BACKUP_NODE_ID } from "./testing/backup-node.js";
import { mintMasterKey } from "./testing/master-key.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const PERSON = "00000000-0000-4000-8000-000000000051";
const OTHER = "00000000-0000-4000-8000-000000000052";
const MASTER_KEY = makeMasterKey();
const HELD = heldBackupKey(MASTER_KEY);

afterEach(() => vi.restoreAllMocks());

async function folder(name: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), `waitron-bdl-${name}-`));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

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
  const stateDir = await folder("state");
  const at = { now: new Date("2026-12-20T10:00:00.000Z") };
  const uses = { capture: options.capture ?? writes("the backup"), env: backupKeyEnv(HELD) };
  const log = vi.fn();
  const make = (over: Partial<BackupDownloadDeps> = {}) =>
    createBackupDownload({
      supervisor: { captureDownload: (input) => uses.capture(input) },
      db: suite.db,
      nodeId: BACKUP_NODE_ID,
      stateDir,
      readBoxEnv: async () => uses.env,
      now: () => at.now,
      changed: () => {},
      wake: () => {},
      log,
      maxBytes: options.maxBytes,
      ...over,
    });
  const files = () => readdir(join(stateDir, BACKUP_DOWNLOAD_DIR)).catch(() => []);
  return { download: await make(), again: make, at, uses, files, stateDir, log };
}

const pass = (download: BackupDownload, signal = new AbortController().signal) =>
  download.job().pass({ now: new Date(), signal });

async function ready(download: BackupDownload) {
  download.start(PERSON);
  await pass(download);
  const view = download.view();
  if (view.status !== "ready") throw new Error(`not ready: ${JSON.stringify(view)}`);
  return view;
}

/** A capture that has written part of its file and waits for its signal. */
function hanging() {
  const started = gate();
  const capture: Capture = async ({ downloadPath, attempt }) => {
    await writeFile(downloadPath, "part");
    started.open();
    await new Promise<void>((resolve) => attempt.addEventListener("abort", () => resolve()));
    throw attempt.reason;
  };
  return { capture, started: started.opened };
}

describe("the one prepared file", () => {
  it("makes one file for two presses and remembers who pressed first", async () => {
    const capture = vi.fn(writes("the backup"));
    const { download, at } = await box({ capture });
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
  });

  it("lets two people save at once, finishes a save the hour overtakes, then leaves nothing", async () => {
    const { download, at, files } = await box();
    const { id } = await ready(download);
    const [one, two] = [(await download.open(id))!, (await download.open(id))!];
    expect(await one.handle.readFile("utf8")).toBe("the backup");
    await one.handle.close();
    at.now = new Date(at.now.getTime() + BACKUP_DOWNLOAD_KEEP_MS - 1);
    expect((await pass(download)).nextDueAt).toEqual(new Date("2026-12-20T11:00:00.000Z"));
    expect(download.view()).toMatchObject({ status: "ready", id });
    at.now = new Date(at.now.getTime() + 1);
    expect(download.view()).toEqual({ status: "idle" });
    expect(await download.open(id)).toBeNull();
    await pass(download);
    expect(await files()).toEqual([]);
    expect(await two.handle.readFile("utf8")).toBe("the backup");
    await two.handle.close();
  });

  it("cancels only the file named, leaves nothing and makes the next one", async () => {
    const { capture, started } = hanging();
    const { download, uses, files } = await box({ capture });
    const first = download.start(PERSON);
    const passing = pass(download);
    await started;
    expect(download.cancel("another")).toBe(false);
    expect(download.cancel((first as { id: string }).id)).toBe(true);
    expect(download.view()).toEqual({ status: "idle" });
    uses.capture = writes("the next backup");
    download.start(OTHER);
    await passing;
    expect(download.view()).toMatchObject({ status: "ready", askedBy: OTHER, bytes: 15 });
    expect(await files()).toHaveLength(1);
  });

  it("deletes only the ready file named", async () => {
    const { download, files } = await box();
    const { id } = await ready(download);
    expect(await download.remove("another")).toBe(false);
    expect(await files()).toHaveLength(1);
    expect(await download.remove(id)).toBe(true);
    expect(download.view()).toEqual({ status: "idle" });
    expect(await files()).toEqual([]);
  });

  it("a new master key deletes the ready file and stops one being made", async () => {
    const { capture, started } = hanging();
    const { download, uses, files } = await box();
    await ready(download);
    await download.masterKeyTaken();
    expect(download.view()).toEqual({ status: "idle" });
    expect(await files()).toEqual([]);
    uses.capture = capture;
    download.start(PERSON);
    const passing = pass(download);
    await started;
    await download.masterKeyTaken();
    await passing;
    expect(download.view()).toMatchObject({ status: "refused", cause: "settings_changed" });
    expect(await files()).toEqual([]);
  });

  it("deletes a file past its hour before copying the next, when Prepare beats the clean-up", async () => {
    const { download, uses, at, files } = await box();
    await ready(download);
    at.now = new Date(at.now.getTime() + BACKUP_DOWNLOAD_KEEP_MS);
    const { id } = download.start(OTHER) as { id: string };
    const held: string[][] = [];
    uses.capture = async (input) => {
      held.push(await files());
      return writes("the next backup")(input);
    };
    await pass(download);
    expect(download.view()).toMatchObject({ status: "ready", id });
    expect([...held, await files()]).toEqual([[id], [id]]);
  });

  it.skipIf(process.getuid?.() === 0).each([
    ["the hour", 0],
    ["Delete", 1],
    ["a new master key", 1],
    ["a refused file", 0],
  ])("comes back in a minute when %s could not delete it", async (how, woken) => {
    const { again, at, files, stateDir } = await box();
    const wake = vi.fn();
    const download = await again({
      wake,
      supervisor: {
        captureDownload: async (input) => {
          await writes("the backup")(input);
          await chmod(dirname(input.downloadPath), 0o500);
          return how === "a refused file" ? "older_key" : "made";
        },
      },
    });
    const { id } = download.start(PERSON) as { id: string };
    await pass(download);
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
    [10, { status: "ready" }, 1],
    [9, { status: "refused", cause: "over_limit" }, 0],
  ])("with a limit of %i bytes, a 10-byte file ends %o", async (maxBytes, view, kept) => {
    const { download, files } = await box({ maxBytes });
    download.start(PERSON);
    await pass(download);
    expect(download.view()).toMatchObject(view);
    expect(await files()).toHaveLength(kept);
  });

  it.each(["a clean stop", "a crash"])("says after %s that the box restarted", async (how) => {
    const { capture, started } = hanging();
    const { download, again, at, files } = await box({ capture });
    const stopping = new AbortController();
    const { id } = download.start(PERSON) as { id: string };
    const passing = pass(download, stopping.signal);
    await started;
    const stop = async () => {
      stopping.abort();
      await passing;
    };
    if (how === "a clean stop") {
      await stop();
      expect(await files()).toEqual([]);
    }
    const restarted = await again();
    const refused = { status: "refused", id, askedBy: PERSON, cause: "box_restarted" };
    expect(restarted.view()).toEqual(refused);
    at.now = new Date(at.now.getTime() + BACKUP_DOWNLOAD_KEEP_MS);
    await pass(restarted);
    expect(restarted.view()).toEqual({ status: "idle" });
    if (how === "a clean stop") expect((await again()).view()).toEqual({ status: "idle" });
    await stop();
  });

  it("says nothing after a restart once the file was ready", async () => {
    const { download, again } = await box();
    await ready(download);
    expect((await again()).view()).toEqual({ status: "idle" });
  });

  it("stops for Shut down this box, and says so after the restart", async () => {
    const { capture, started } = hanging();
    const { download, again, files } = await box({ capture });
    download.start(PERSON);
    const passing = pass(download);
    await started;
    download.stopForShutdown();
    await passing;
    expect(download.view()).toMatchObject({ status: "refused", cause: "unknown" });
    expect(await files()).toEqual([]);
    expect((await again()).view()).toMatchObject({ status: "refused", cause: "box_restarted" });
  });

  it("never shows a file as being made once its job has stopped", async () => {
    const { download, again } = await box();
    download.start(PERSON);
    await download.job().onStop!();
    expect(download.view()).toMatchObject({ status: "refused", cause: "box_restarted" });
    expect((await again()).view()).toMatchObject({ cause: "box_restarted", askedBy: PERSON });
    expect(download.start(OTHER)).toMatchObject({ status: "refused", cause: "unknown" });
  });

  it.each([
    ["no_key", {}, undefined],
    ["older_key", backupKeyEnv(heldBackupKey(makeMasterKey())), undefined],
    ["no_room", undefined, Object.assign(new Error("full"), { code: "ENOSPC" })],
    ["unknown", undefined, new Error("a fault")],
  ])("refuses with %s", async (cause, env, failure) => {
    const { download, uses, files, again } = await box({
      capture: async () => Promise.reject(failure),
    });
    if (env !== undefined) uses.env = env as typeof uses.env;
    download.start(PERSON);
    await pass(download);
    expect(download.view()).toMatchObject({ status: "refused", cause, askedBy: PERSON });
    expect(await files()).toEqual([]);
    expect((await again()).view()).toEqual({ status: "idle" });
  });
});

describe("through the backup supervisor", () => {
  const OLD_BACKUP = "waitron-20261201T000000Z.old.backup.enc";
  const EVERY_HOUR = { kind: "interval", ms: 3_600_000 } as const;

  async function realBox(backups: "on" | "off" | "never set up" = "never set up") {
    const venueDir = dirname(suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file);
    const f = await box();
    for (const file of RECOVERY_FILES) {
      await mkdir(dirname(join(f.stateDir, file)), { recursive: true });
      await writeFile(join(f.stateDir, file), "Synthetic recovery fixture");
    }
    const saved = await folder("saved");
    await writeFile(join(saved, OLD_BACKUP), "an old backup");
    const settings: { config: BackupConfig | undefined } = {
      config:
        backups === "never set up"
          ? undefined
          : ({
              enabled: backups === "on",
              destinations: [{ kind: "local-fs", id: "primary", dir: saved }],
              ...HELD,
              recoveryKey: HELD.key,
              schedule: EVERY_HOUR,
              retain: 7,
              retainDays: 365,
              staleAfterMs: 1,
              destinationTimeoutMs: 60_000,
            } as unknown as BackupConfig),
    };
    const databaseBytes = (await stat(join(venueDir, VENUE_FILE))).size;
    const disk = { free: () => 2 * databaseBytes + SPACE_LOW_BYTES };
    const outcomes: BackupOutcomeHolder = { failed: new Map() };
    const stagingTurn = createStagingTurn();
    const supervisor = new BackupSupervisor({
      buildConfig: async () => settings.config,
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
      outcomes,
    });
    onTestFinished(() => supervisor.stop());
    await supervisor.reload();
    const download = await f.again({ supervisor });
    return { ...f, download, supervisor, settings, disk, databaseBytes, stagingTurn, saved };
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

  it("refuses a disk one byte short with nothing copied and the old backup kept", async () => {
    const { download, disk, files, saved, databaseBytes } = await realBox("on");
    const copy = vi.spyOn(store, "archiveInWorker");
    disk.free = () => 2 * databaseBytes + SPACE_LOW_BYTES - 1;
    download.start(PERSON);
    await pass(download);
    expect(download.view()).toMatchObject({ status: "refused", cause: "no_room" });
    expect(copy).not.toHaveBeenCalled();
    expect(await files()).toEqual([]);
    expect(await readFile(join(saved, OLD_BACKUP), "utf8")).toBe("an old backup");
  });

  it.each(["before packing", "while packing"])("drops the file short of room %s", async (when) => {
    const { download, disk, files } = await realBox();
    const realCopy = store.archiveInWorker;
    vi.spyOn(store, "archiveInWorker").mockImplementation(async (source, target, signal) => {
      await realCopy(source, target, signal);
      const copied = (await stat(target)).size;
      let readings = 0;
      disk.free = () =>
        when === "before packing"
          ? copied + SPACE_LOW_BYTES - 1
          : (readings++ === 0 ? copied : 0) + SPACE_LOW_BYTES;
    });
    download.start(PERSON);
    await pass(download);
    expect(download.view()).toMatchObject({ status: "refused", cause: "no_room" });
    expect(await files()).toEqual([]);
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
      await new Promise<void>((resolve) => signal!.addEventListener("abort", () => resolve()));
      throw signal!.reason;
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
    download.start(PERSON);
    await pass(download);
    expect(download.view()).toMatchObject({ status: "refused", cause: "older_key" });
  });
});
