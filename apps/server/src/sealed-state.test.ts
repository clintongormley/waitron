import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sealingPublicKey } from "@waitron/credentials";
import { CORE_MIGRATIONS, withTransaction, type Database } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { openBackupQuery } from "@waitron/store";
import {
  BACKUP_ROOM_NOTE_FILE,
  BACKUP_ROOM_START_DELETED_FILE,
  stagedPath,
} from "@waitron/provisioning";
import type { ArchiveEntry } from "./backup-archive.js";
import type { BackupManifest } from "./backup-manifest.js";
import { ALL_MODULES } from "./modules.js";
import {
  collectSealedEntries,
  createSealedStateRefresher,
  sealedStateJob,
  readSealedStateRow,
  sealNodeState,
  unsealNodeState,
  writeSealedStateRow,
  type SealedStateDeps,
  type SealedStateStatus,
} from "./sealed-state.js";
import { fakeTimerDelay } from "./testing/fake-timer-delay.js";
import { createJobRunner, type JobRunner } from "./job-runner.js";
import { RECOVERY_FILES } from "./state-secrets.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

const KEY = Buffer.from("000102030405060708090a0b0c0d0e0f", "hex");
const OTHER_KEY = Buffer.from("101112131415161718191a1b1c1d1e1f", "hex");
const PUBLIC_KEY = sealingPublicKey(KEY);
const OTHER_PUBLIC_KEY = sealingPublicKey(OTHER_KEY);
const NODE_ID = "33333333-3333-4333-8333-333333333333";
const MANIFEST: BackupManifest = {
  manifestVersion: 1,
  createdAt: "2026-09-23T00:00:00.000Z",
  environment: "preproduction",
  modules: { core: 1 },
};
const REQUIRED = RECOVERY_FILES.map((rel) => `secrets/${rel}`);

let stateDir: string;
beforeEach(async () => {
  stateDir = await mkdtemp(join(tmpdir(), "sealed-state-"));
  for (const rel of RECOVERY_FILES) {
    await mkdir(join(stateDir, dirname(rel)), { recursive: true });
    await writeFile(join(stateDir, rel), `${rel}-contents`);
  }
});
afterEach(async () => {
  await rm(stateDir, { recursive: true, force: true });
});

const names = (entries: ArchiveEntry[]) => entries.map((e) => e.name);
const text = (entries: ArchiveEntry[], name: string) =>
  Buffer.from(entries.find((e) => e.name === name)!.bytes).toString("utf8");

/** The code and params an AppError carries, or the thrown value itself when nothing was a code. */
function paramsThrownBy(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    const { code, params } = error as { code?: unknown; params?: unknown };
    return code === undefined ? error : { code, params };
  }
  return "nothing thrown";
}

/** The code an AppError carries, or the thrown value itself when nothing was a code. */
function codeThrownBy(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return (error as { code?: unknown }).code ?? error;
  }
  return "nothing thrown";
}

const deps = (over: Partial<SealedStateDeps> = {}): SealedStateDeps => ({
  db: suite.db,
  node: suite.node,
  nodeId: NODE_ID,
  stateDir,
  modules: ALL_MODULES,
  resolvers: {},
  environment: "preproduction",
  readSealingKey: async () => PUBLIC_KEY,
  now: () => new Date("2026-09-23T10:00:00.000Z"),
  log: vi.fn(),
  status: { failedSince: null, errorCode: null },
  ...over,
});

const row = () => withTransaction(suite.db, (tx) => readSealedStateRow(tx, NODE_ID));

describe("collectSealedEntries", () => {
  it("carries every archive entry except the database copy, in the archive's order", async () => {
    await writeFile(join(stateDir, "backup.env"), "WAITRON_BACKUP_RECOVERY_KEY=x\n");
    const entries = await collectSealedEntries({
      stateDir,
      modules: ALL_MODULES,
      resolvers: {},
      snapshotNode: async () => Buffer.from("node"),
      manifest: MANIFEST,
    });
    expect(names(entries)).toEqual([
      "manifest.json",
      "node.dump",
      ...REQUIRED,
      "secrets/backup.env",
    ]);
    expect(JSON.parse(text(entries, "manifest.json"))).toEqual(MANIFEST);
    expect(text(entries, "secrets/secrets.env")).toBe("secrets.env-contents");
  });
});

describe("collectSealedEntries with the backup room's files present", () => {
  it("holds none of them", async () => {
    for (const name of [
      BACKUP_ROOM_NOTE_FILE,
      stagedPath(BACKUP_ROOM_NOTE_FILE),
      BACKUP_ROOM_START_DELETED_FILE,
      `${BACKUP_ROOM_START_DELETED_FILE}.tmp`,
    ])
      await writeFile(join(stateDir, name), '{"version":1}');
    const entries = await collectSealedEntries({
      stateDir,
      modules: ALL_MODULES,
      resolvers: {},
      snapshotNode: async () => Buffer.from("node"),
      manifest: MANIFEST,
    });
    expect(names(entries)).toEqual(["manifest.json", "node.dump", ...REQUIRED]);
  });
});

describe("sealNodeState / unsealNodeState", () => {
  const entries: ArchiveEntry[] = [
    { name: "manifest.json", bytes: Buffer.from(JSON.stringify(MANIFEST)) },
    { name: "secrets/secrets.env", bytes: Buffer.from("WAITRON_CREDENTIALS_KEY=abc\n") },
  ];

  it("gives back the same entries under the master key it was sealed to", () => {
    const opened = unsealNodeState(sealNodeState(entries, PUBLIC_KEY), KEY);
    expect(names(opened)).toEqual(names(entries));
    expect(text(opened, "secrets/secrets.env")).toBe("WAITRON_CREDENTIALS_KEY=abc\n");
  });

  it("opens nothing under a different master key", () => {
    const sealed = sealNodeState(entries, PUBLIC_KEY);
    expect(paramsThrownBy(() => unsealNodeState(sealed, OTHER_KEY))).toEqual({
      code: "backup.artifact_invalid",
      params: { reason: "sealed_packet.other_master_key" },
    });
  });

  it("opens nothing once a byte of the sealed row has changed", () => {
    const sealed = Buffer.from(sealNodeState(entries, PUBLIC_KEY));
    sealed[sealed.length - 1] ^= 0xff;
    expect(paramsThrownBy(() => unsealNodeState(sealed, KEY))).toEqual({
      code: "backup.artifact_invalid",
      params: { reason: "sealed_packet.unopenable" },
    });
  });

  it("refuses bytes that are not a sealed row at all by the packet's own reason", () => {
    expect(paramsThrownBy(() => unsealNodeState(Buffer.from("not sealed"), KEY))).toEqual({
      code: "backup.artifact_invalid",
      params: { reason: "sealed_packet.malformed" },
    });
  });

  it("does not carry the plaintext in the sealed bytes", () => {
    const sealed = Buffer.from(sealNodeState(entries, PUBLIC_KEY));
    expect(sealed.includes(Buffer.from("WAITRON_CREDENTIALS_KEY"))).toBe(false);
  });
});

describe("readSealedStateRow", () => {
  it("reads only the named node's row", async () => {
    const otherNode = "44444444-4444-4444-8444-444444444444";
    const at = new Date("2026-09-23T10:00:00.000Z");
    await withTransaction(suite.db, async (tx) => {
      await writeSealedStateRow(tx, NODE_ID, Buffer.from("this node"), at);
      await writeSealedStateRow(tx, otherNode, Buffer.from("other node"), at);
    });
    const read = (nodeId: string) =>
      withTransaction(suite.db, (tx) => readSealedStateRow(tx, nodeId));
    expect(Buffer.from((await read(NODE_ID))!).toString("utf8")).toBe("this node");
    expect(Buffer.from((await read(otherNode))!).toString("utf8")).toBe("other node");
    expect(await read("55555555-5555-4555-8555-555555555555")).toBeNull();
  });
});

describe("createSealedStateRefresher", () => {
  it("writes this node's row, which the key opens to the state files and a manifest read off the database", async () => {
    const log = vi.fn();
    expect(await createSealedStateRefresher(deps({ log })).refresh()).toBe("sealed");
    const entries = unsealNodeState((await row())!, KEY);
    expect(names(entries)).toEqual(["manifest.json", "node.dump", ...REQUIRED]);
    const manifest = JSON.parse(text(entries, "manifest.json")) as BackupManifest;
    expect(manifest.environment).toBe("preproduction");
    expect(manifest.createdAt).toBe("2026-09-23T10:00:00.000Z");
    // Read off the migrated database, not a fixture: core is applied, so its version is above 0.
    expect(manifest.modules.core).toBeGreaterThan(0);
    expect(log).toHaveBeenCalledWith("info", "backup.sealed_state_refreshed", {
      entries: entries.length,
    });
  });

  it("the sealed state carries node.dump", async () => {
    suite.node.run(sql`create table node_probe (value text)`);
    try {
      suite.node.run(sql`insert into node_probe (value) values ('this box')`);
      expect(await createSealedStateRefresher(deps()).refresh()).toBe("sealed");
      const entries = unsealNodeState((await row())!, KEY);
      const copy = join(stateDir, "node.copy");
      await writeFile(copy, entries.find((e) => e.name === "node.dump")!.bytes);
      const opened = await openBackupQuery(copy);
      try {
        const values = [];
        for await (const probe of opened.query.rows("select value from node_probe"))
          values.push(probe.value);
        expect(values).toEqual(["this box"]);
      } finally {
        await opened.close();
      }
    } finally {
      suite.node.run(sql`drop table node_probe`);
    }
  });

  it("replaces the row rather than adding one, and carries each file as it now reads", async () => {
    const refresher = createSealedStateRefresher(deps());
    await refresher.refresh();
    await writeFile(join(stateDir, "backup.env"), "WAITRON_BACKUP_INTERVAL_SECONDS=120\n");
    await refresher.refresh();
    const count = await suite.db.execute<{ n: number }>(
      sql`select count(*) as n from node_sealed_state`,
    );
    expect(count.rows[0]!.n).toBe(1);
    expect(text(unsealNodeState((await row())!, KEY), "secrets/backup.env")).toBe(
      "WAITRON_BACKUP_INTERVAL_SECONDS=120\n",
    );
  });

  it("writes nothing when the box has no master key to seal to", async () => {
    const log = vi.fn();
    const outcome = await createSealedStateRefresher(
      deps({ readSealingKey: async () => null, log }),
    ).refresh();
    expect(outcome).toBe("no_key");
    expect(await row()).toBeNull();
    expect(log).toHaveBeenCalledWith("info", "backup.sealed_state_skipped", {
      reason: "no_master_key",
    });
  });

  it("reports a missing state file by its code, never throws, and keeps the row it had", async () => {
    const log = vi.fn();
    const refresher = createSealedStateRefresher(deps({ log }));
    await refresher.refresh();
    await rm(join(stateDir, "secrets.env"));
    expect(await refresher.refresh()).toBe("failed");
    expect(log).toHaveBeenCalledWith("warn", "backup.sealed_state_failed", {
      errorCode: "recovery.state_incomplete",
    });
    // A failed refresh must not blank the row a rebuild would need.
    expect(text(unsealNodeState((await row())!, KEY), "secrets/secrets.env")).toBe(
      "secrets.env-contents",
    );
  });

  it("remembers since when refreshes have failed, and forgets once one seals", async () => {
    let at = new Date("2026-09-23T10:00:00.000Z");
    const status: SealedStateStatus = { failedSince: null, errorCode: null };
    const refresher = createSealedStateRefresher(deps({ status, now: () => at }));
    await rm(join(stateDir, "secrets.env"));
    expect(await refresher.refresh()).toBe("failed");
    expect(status.failedSince).toBe("2026-09-23T10:00:00.000Z");
    expect(status.errorCode).toBe("recovery.state_incomplete");
    at = new Date("2026-09-23T11:00:00.000Z");
    expect(await refresher.refresh()).toBe("failed");
    expect(status.failedSince).toBe("2026-09-23T10:00:00.000Z");
    // A later failure with another cause replaces the cause but keeps the first time.
    await mkdir(join(stateDir, "secrets.env"));
    expect(await refresher.refresh()).toBe("failed");
    expect(status.failedSince).toBe("2026-09-23T10:00:00.000Z");
    expect(status.errorCode).toBe("unknown");
    await rm(join(stateDir, "secrets.env"), { recursive: true });
    await writeFile(join(stateDir, "secrets.env"), "secrets.env-contents");
    expect(await refresher.refresh()).toBe("sealed");
    expect(status.failedSince).toBeNull();
    expect(status.errorCode).toBeNull();
  });

  it("names a full disk as the cause of a failed refresh", async () => {
    const status: SealedStateStatus = { failedSince: null, errorCode: null };
    const full = Object.assign(new Error("database or disk is full"), { errcode: 13 });
    const refresher = createSealedStateRefresher(
      deps({ status, readSealingKey: () => Promise.reject(full) }),
    );
    expect(await refresher.refresh()).toBe("failed");
    expect(status.errorCode).toBe("storage.disk_full");
  });

  // Without a key no row is expected, so there is nothing out of date to warn about.
  it("forgets a failure once the box has no master key to seal to", async () => {
    let key: typeof PUBLIC_KEY | null = PUBLIC_KEY;
    const status: SealedStateStatus = { failedSince: null, errorCode: null };
    const refresher = createSealedStateRefresher(deps({ status, readSealingKey: async () => key }));
    await rm(join(stateDir, "secrets.env"));
    expect(await refresher.refresh()).toBe("failed");
    expect(status.failedSince).not.toBeNull();
    key = null;
    expect(await refresher.refresh()).toBe("no_key");
    expect(status.failedSince).toBeNull();
    expect(status.errorCode).toBeNull();
  });

  it("logs a system error's code beside its own, and never its message or path", async () => {
    const log = vi.fn();
    const refresher = createSealedStateRefresher(deps({ log }));
    // A directory where a state file should be: reading it fails with EISDIR, not ENOENT.
    await rm(join(stateDir, "secrets.env"));
    await mkdir(join(stateDir, "secrets.env"));
    expect(await refresher.refresh()).toBe("failed");
    expect(log).toHaveBeenCalledWith("warn", "backup.sealed_state_failed", {
      errorCode: "unknown",
      errno: "EISDIR",
    });
  });

  it("lets a node copy still writing into its folder finish, then logs the state read's own failure", async () => {
    const log = vi.fn();
    let copyFinished = false;
    const busyCopy = async (path: string): Promise<void> => {
      for (let part = 0; part < 10; part += 1) {
        await writeFile(join(dirname(path), `part-${part}`), "x");
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await writeFile(path, "NODE");
      copyFinished = true;
    };
    const node = new Proxy(suite.node, {
      get: (target, key) => {
        if (key === "archiveTo") return busyCopy;
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const refresher = createSealedStateRefresher(deps({ log, node }));
    await rm(join(stateDir, "secrets.env"));
    await mkdir(join(stateDir, "secrets.env"));
    expect(await refresher.refresh()).toBe("failed");
    expect(copyFinished).toBe(true);
    expect(log).toHaveBeenCalledWith("warn", "backup.sealed_state_failed", {
      errorCode: "unknown",
      errno: "EISDIR",
    });
  });

  it("logs no errno for a thrown value whose code is not a system error's", async () => {
    const log = vi.fn();
    const leak = Object.assign(new Error("boom"), { code: `open ${stateDir}/secrets.env` });
    const refresher = createSealedStateRefresher(
      deps({
        log,
        readSealingKey: () => Promise.reject(leak),
      }),
    );
    expect(await refresher.refresh()).toBe("failed");
    expect(log).toHaveBeenCalledWith("warn", "backup.sealed_state_failed", {
      errorCode: "unknown",
    });
  });

  it("answers by what the refresh did whatever the logger does, and the next refresh still runs", async () => {
    const log = vi.fn(() => {
      throw new Error("log sink down");
    });
    let reads = 0;
    const refresher = createSealedStateRefresher(
      deps({
        log,
        readSealingKey: async () => {
          reads += 1;
          return reads === 1 ? PUBLIC_KEY : OTHER_PUBLIC_KEY;
        },
      }),
    );
    expect(await refresher.refresh()).toBe("sealed");
    expect(await refresher.refresh()).toBe("sealed");
    // The second refresh committed its row under the second key, which replaced the first key's.
    const sealedNow = await row();
    expect(codeThrownBy(() => unsealNodeState(sealedNow!, OTHER_KEY))).toBe("nothing thrown");
    expect(codeThrownBy(() => unsealNodeState(sealedNow!, KEY))).toBe("backup.artifact_invalid");
    await rm(join(stateDir, "secrets.env"));
    expect(await refresher.refresh()).toBe("failed");
    expect(log).toHaveBeenCalledTimes(3);
  });

  it("answers failed without rejecting when the thrown value's code cannot be read, and the next refresh still runs", async () => {
    const status: SealedStateStatus = { failedSince: null, errorCode: null };
    const unreadable = {
      get code(): never {
        throw new Error("no code");
      },
    };
    let reads = 0;
    const refresher = createSealedStateRefresher(
      deps({
        readSealingKey: async () => {
          reads += 1;
          if (reads === 1) throw unreadable;
          return PUBLIC_KEY;
        },
        status,
      }),
    );
    expect(await refresher.refresh()).toBe("failed");
    expect(status.failedSince).toBe("2026-09-23T10:00:00.000Z");
    expect(status.errorCode).toBe("unknown");
    expect(await refresher.refresh()).toBe("sealed");
  });

  it("runs one refresh at a time, so a slow refresh cannot land after a newer one", async () => {
    // The first refresh reads the OLD key and is held there; the second reads the new one. Run side
    // by side, the second would finish first and the first would then overwrite it with a row only
    // the old key opens.
    let releaseFirst!: () => void;
    const firstHeld = new Promise<void>((resolve) => (releaseFirst = resolve));
    let reads = 0;
    const refresher = createSealedStateRefresher(
      deps({
        readSealingKey: async () => {
          reads += 1;
          if (reads === 1) {
            await firstHeld;
            return PUBLIC_KEY;
          }
          return OTHER_PUBLIC_KEY;
        },
      }),
    );
    const first = refresher.refresh();
    const second = refresher.refresh();
    // Give the second every chance to finish on its own; queued behind the first, it cannot.
    await Promise.race([second, new Promise((resolve) => setTimeout(resolve, 3000))]);
    releaseFirst();
    await Promise.all([first, second]);
    const sealedNow = await row();
    expect(codeThrownBy(() => unsealNodeState(sealedNow!, OTHER_KEY))).toBe("nothing thrown");
  }, 20_000);

  it("a burst of requests during a running refresh causes exactly one more refresh", async () => {
    let releaseFirst!: () => void;
    const firstHeld = new Promise<void>((resolve) => (releaseFirst = resolve));
    let reads = 0;
    const refresher = createSealedStateRefresher(
      deps({
        readSealingKey: async () => {
          reads += 1;
          if (reads === 1) await firstHeld;
          return PUBLIC_KEY;
        },
      }),
    );
    const first = refresher.refresh();
    const burst = Array.from({ length: 10 }, () => refresher.refresh());
    releaseFirst();
    expect(await first).toBe("sealed");
    expect(await Promise.all(burst)).toEqual(Array.from({ length: 10 }, () => "sealed"));
    expect(reads).toBe(2);
  });

  it("a node change made while a refresh is running is in the final sealed row", async () => {
    suite.node.run(sql`create table node_probe (value text)`);
    try {
      suite.node.run(sql`insert into node_probe (value) values ('before')`);
      let releaseFirst!: () => void;
      const firstHeld = new Promise<void>((resolve) => (releaseFirst = resolve));
      let firstAtWrite!: () => void;
      const firstWriting = new Promise<void>((resolve) => (firstAtWrite = resolve));
      let writes = 0;
      // The first refresh is held as it asks for the row's write lock, after its node snapshot.
      const db = new Proxy(suite.db, {
        get(target, prop) {
          if (prop === "withWriteLock") {
            return async (work: Parameters<Database["withWriteLock"]>[0]) => {
              if ((writes += 1) === 1) {
                firstAtWrite();
                await firstHeld;
              }
              return target.withWriteLock(work);
            };
          }
          const value: unknown = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      const refresher = createSealedStateRefresher(deps({ db }));
      let firstDone = false;
      const first = refresher.refresh().finally(() => (firstDone = true));
      await firstWriting;
      suite.node.run(sql`update node_probe set value = 'during'`);
      const second = refresher.refresh();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(firstDone).toBe(false);
      releaseFirst();
      await Promise.all([first, second]);
      const entries = unsealNodeState((await row())!, KEY);
      const copy = join(stateDir, "node.copy");
      await writeFile(copy, entries.find((e) => e.name === "node.dump")!.bytes);
      const opened = await openBackupQuery(copy);
      try {
        const values = [];
        for await (const probe of opened.query.rows("select value from node_probe"))
          values.push(probe.value);
        expect(values).toEqual(["during"]);
      } finally {
        await opened.close();
      }
    } finally {
      suite.node.run(sql`drop table node_probe`);
    }
  });

  it("settles its tail only once every queued refresh has finished", async () => {
    let releaseFirst!: () => void;
    const firstHeld = new Promise<void>((resolve) => (releaseFirst = resolve));
    let reads = 0;
    let finished = 0;
    const refresher = createSealedStateRefresher(
      deps({
        readSealingKey: async () => {
          reads += 1;
          if (reads === 1) await firstHeld;
          return PUBLIC_KEY;
        },
        log: () => {
          finished += 1;
        },
      }),
    );
    void refresher.refresh();
    void refresher.refresh();
    let settled = false;
    const tail = refresher.settled().then(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(settled).toBe(false);
    releaseFirst();
    await tail;
    expect(finished).toBe(2);
  });
});

describe("sealed state on the runner", () => {
  let runner: JobRunner;
  const log = vi.fn();
  beforeEach(() => {
    log.mockClear();
    runner = createJobRunner({
      now: () => new Date(),
      monotonicMs: () => Date.now(),
      delay: fakeTimerDelay,
      log,
      subscribe: () => () => {},
    });
  });
  afterEach(async () => {
    await runner.stopJobs();
    await runner.stopServices();
  });

  it("waits after boot and refreshes on wake, coalescing a burst during it", async () => {
    let release!: () => void;
    const refresh = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve("sealed");
          }),
      )
      .mockResolvedValue("sealed");
    runner.add(sealedStateJob({ refresh, settled: async () => {} }, () => {}));
    expect(refresh).not.toHaveBeenCalled();
    runner.wake("backups.sealed_state");
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1), { timeout: 3_000 });
    for (let i = 0; i < 8; i++) runner.wake("backups.sealed_state");
    release();
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2), { timeout: 3_000 });
  });

  it("reports a failed refresh as degraded with its own alert, then clears after a successful refresh", async () => {
    const refresh = vi.fn().mockResolvedValueOnce("failed").mockResolvedValue("sealed");
    runner.add(sealedStateJob({ refresh, settled: async () => {} }, () => {}));
    runner.wake("backups.sealed_state");
    await vi.waitFor(
      () =>
        expect(runner.views()["backups.sealed_state"]).toMatchObject({
          consecutiveFailures: 1,
          ownFailureAlert: "backup.sealed_state_failed",
          throwsSinceClean: 0,
        }),
      { timeout: 3_000 },
    );
    expect(log).not.toHaveBeenCalled();
    runner.wake("backups.sealed_state");
    await vi.waitFor(
      () =>
        expect(runner.views()["backups.sealed_state"]).toMatchObject({
          consecutiveFailures: 0,
          failingSince: null,
        }),
      { timeout: 3_000 },
    );
  });

  it("unhooks commits, seals once more, then waits for an external refresh at close", async () => {
    const order: string[] = [];
    let release!: () => void;
    runner.add(
      sealedStateJob(
        {
          refresh: async () => {
            order.push("final refresh");
            return "sealed";
          },
          settled: async () => {
            order.push("settling");
            await new Promise<void>((resolve) => {
              release = resolve;
            });
            order.push("settled");
          },
        },
        () => {
          order.push("unsubscribed");
        },
      ),
    );
    const closing = runner.stopJobs();
    try {
      await vi.waitFor(() => expect(order).toEqual(["unsubscribed", "final refresh", "settling"]));
    } finally {
      release?.();
      await closing;
    }
    expect(order).toEqual(["unsubscribed", "final refresh", "settling", "settled"]);
  });
});
