import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { removePackRecord, savePackRecord, withTransaction } from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readGoLiveSwap, writeGoLiveSwap } from "@waitron/provisioning";
import { AppError } from "@waitron/shared";
import { createTurns } from "./backup-turns.js";
import { saveDiskRoot } from "./disk-root.js";
import { goLiveCleanupJob, leftDiskKeyJob, type GoLiveCleanupDeps } from "./go-live-cleanup.js";
import { createJobRunner } from "./job-runner.js";
import { recoveryPackAlertSource } from "./recovery-pack-alert.js";
import { confirmMasterKey, diskHost } from "./testing/go-live.js";

const pruning = vi.hoisted(() => ({ delayMs: 0 }));
vi.mock("./disk-root.js", async (original) => {
  const real = await original<typeof import("./disk-root.js")>();
  const pruneDiskRoots: typeof real.pruneDiskRoots = async (...asked) => {
    await sleep(pruning.delayMs);
    return real.pruneDiskRoots(...asked);
  };
  return { ...real, pruneDiskRoots };
});

const live = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const [PRACTICE, NEW, SWAP] = ["go-live/practice", "go-live/live", "go-live/swap.json"];
const TEN_MINUTES = 600_000;
const PRACTICE_KEY = "0123456789abcdef";
const log = vi.fn();
let stateDir: string;
/** The held clock, in minutes. */
let minute: number;
let host: ReturnType<typeof diskHost>;
let deps: GoLiveCleanupDeps;

const at = (path: string) => join(stateDir, path);
const there = () => [PRACTICE, NEW, SWAP].filter((path) => existsSync(at(path)));
const keyFiles = () => readdir(at("disk-root"));
const keyOf = (slot: string) => slot.split("/")[1]!;
/** Makes live a new master key as the Dashboard does: its key file, its slot, then its row. */
const newKey = (during?: () => Promise<unknown>, madeBy?: string) =>
  confirmMasterKey(
    { turns: deps.turns, practice: live.db, practiceNodeId: "live-box" },
    {
      ...host,
      writeDiskMasterKey: async (boxId, key, retire) => {
        await saveDiskRoot(stateDir, key);
        await host.writeDiskMasterKey(boxId, key, retire);
      },
    },
    during,
    madeBy,
  );

beforeEach(async () => {
  stateDir = await mkdtemp(join(tmpdir(), "go-live-cleanup-"));
  const files = [
    ...["venue/venue.db", "venue/node.db", "trading.env"].map((name) => `${PRACTICE}/${name}`),
    ...[`${NEW}/flows/setup/record.json`, `${NEW}/fiscal-readiness-db-1/venue.db`],
    ...["venue/venue.db", "trading.env", `disk-root/${PRACTICE_KEY}`],
  ];
  for (const file of files) {
    await mkdir(dirname(at(file)), { recursive: true });
    await writeFile(at(file), file);
  }
  const venue = (path: string) => ({ root: "venue" as const, path });
  await writeGoLiveSwap(stateDir, {
    ...{ version: 1, to: "live", opened: true },
    ...{ practiceNodeId: "practice-box", liveNodeId: "live-box" },
    incoming: [venue("venue.db"), venue("node.db"), { root: "state", path: "trading.env" }],
  });
  minute = 0;
  pruning.delayMs = 0;
  log.mockClear();
  host = diskHost(`practice-box/${PRACTICE_KEY}`);
  deps = {
    ...{ stateDir, live: live.db, nodeId: "live-box", turns: createTurns(), log },
    ...{ clockUnconfirmed: () => false, clockHoldsBegun: () => 0 },
    steadyMs: () => minute * 60_000,
    writeDiskMasterSlot: host.writeDiskMasterSlot,
  };
});
afterEach(async () => {
  expect(existsSync(at("venue/venue.db"))).toBe(true);
  await rm(stateDir, { recursive: true, force: true });
});

/** Starts the job anew on the real runner, until it ends or the held clock reads `end`. */
async function runUntil(
  end: number,
  { onRetry, stepdown }: { onRetry?: () => Promise<unknown>; stepdown?: boolean } = {},
) {
  let stop!: () => void;
  const stopped = new Promise<void>((done) => (stop = done));
  const runner = createJobRunner({
    ...{ now: () => new Date(minute * 60_000), monotonicMs: () => minute * 60_000 },
    ...{ log, subscribe: () => () => {} },
    async delay(ms, signal) {
      if (signal.aborted) return;
      if (ms === TEN_MINUTES) await onRetry?.();
      if (minute + ms / 60_000 <= end) return void (minute += ms / 60_000);
      minute = end;
      stop();
      await new Promise((done) => signal.addEventListener("abort", done, { once: true }));
    },
  });
  runner.add({ ...goLiveCleanupJob(deps), onStop: async () => stop() });
  if (stepdown) runner.signalStepdown();
  await stopped;
  await runner.stopJobs();
}

it("deletes nothing before the time has been confirmed for two minutes in a row", async () => {
  const slot = await newKey();
  deps.clockUnconfirmed = () => minute < 1 || minute === 2.5;
  // Confirmed for a minute and a half, not at 2:30, and again from 2:45.
  await runUntil(4 + 44 / 60);
  expect(there()).toEqual([PRACTICE, NEW, SWAP]);
  expect(await keyFiles()).toHaveLength(2);
  deps.clockUnconfirmed = () => false;
  minute = 0;
  await runUntil(1 + 59 / 60);
  expect(there()).toEqual([PRACTICE, NEW, SWAP]);
  minute = 0;
  await runUntil(2);
  expect(there()).toEqual([]);
  expect(host.slots).toEqual([slot]);
  expect(await keyFiles()).toEqual([keyOf(slot)]);
  expect(log).not.toHaveBeenCalled();
});

it("waits two minutes again after a hold that began and ended between two looks", async () => {
  await newKey();
  // The looks are at 1:00 and 1:15.
  deps.clockHoldsBegun = () => (minute > 1.1 ? 1 : 0);
  await runUntil(3);
  expect(there()).toEqual([PRACTICE, NEW, SWAP]);
  minute = 0;
  await runUntil(3.25);
  expect(there()).toEqual([]);
});

it("keeps a new master key that is being made meanwhile", async () => {
  await newKey();
  let running!: Promise<void>;
  const slot = await newKey(async () => {
    running = runUntil(2);
    await vi.waitFor(() => expect(there()).toEqual([SWAP]));
    // Long enough for a job that takes no turn to name the old key.
    await sleep(100);
  });
  await running;
  expect(there()).toEqual([]);
  expect(host.slots).toEqual([slot]);
  expect(await keyFiles()).toEqual([keyOf(slot)]);
});

it("keeps the key file of a master key begun while the disk host is at work", async () => {
  await newKey();
  let making!: Promise<string>;
  deps.writeDiskMasterSlot = async (slot) => {
    making = newKey();
    await host.writeDiskMasterSlot(slot);
  };
  // Long enough for that key's file to be there, were the old files deleted after the turn.
  pruning.delayMs = 100;
  await runUntil(2);
  const slot = await making;
  expect(host.slots).toContain(slot);
  expect(await keyFiles()).toContain(keyOf(slot));
});

it.each<[string, () => Promise<unknown>, string[], string?]>([
  [
    "practice is deleted and that has not reached the disk",
    () => chmod(at("go-live"), 0o300),
    [SWAP],
    "EACCES",
  ],
  [
    "the slot is gone and the key file is not",
    async () => {
      deps.writeDiskMasterSlot = async (slot) => {
        await host.writeDiskMasterSlot(slot);
        throw new Error("cut");
      };
    },
    [SWAP],
  ],
  [
    "half of practice is deleted",
    async () => {
      // What a killed process leaves: rm works from the inside out.
      await rm(at(`${PRACTICE}/venue`), { recursive: true });
      deps.clockUnconfirmed = () => true;
    },
    [PRACTICE, NEW, SWAP],
  ],
])("finishes at the next start after a stop when %s", async (_, cut, left, errorCode) => {
  const slot = await newKey();
  const whole = { ...deps };
  await cut();
  await runUntil(5);
  expect(there()).toEqual(left);
  if (errorCode !== undefined)
    expect(log).toHaveBeenCalledWith("warn", "go_live.cleanup_not_finished", { errorCode });
  await chmod(at("go-live"), 0o700);
  expect((await readGoLiveSwap(stateDir))!.opened).toBe(true);
  deps = whole;
  await runUntil(10);
  expect(there()).toEqual([]);
  expect(host.slots).toEqual([slot]);
  expect(await keyFiles()).toEqual([keyOf(slot)]);
});

const alerts = () => recoveryPackAlertSource.read({ tx: live.db as never, now: new Date() });

const drawn = { madeAt: "2026-12-29T09:00:00.000Z", madeBy: null, cloudQr: false };
const pend = (record: Parameters<typeof savePackRecord>[1], pending = true) =>
  withTransaction(live.db, (tx) => savePackRecord(tx, record, undefined, pending));
const packSaved = (number: number) => pend({ ...drawn, number, masterKeyPack: number }, false);
/** Makes a key that a person took from live's Dashboard, whose pack is unused. */
const takenKey = async (number: number) => {
  const madeBy = await seedPerson(live.db);
  const slot = await newKey(undefined, madeBy);
  await pend({ ...drawn, madeBy, number, masterKeyPack: number });
  return slot;
};
const withRecord = (record: Parameters<typeof savePackRecord>[1]) => async () => {
  const slot = await newKey();
  await pend(record);
  return slot;
};

it.each<[string, string, () => Promise<string>, string[]]>([
  ["removes", "has practice's own key", withRecord({ pending: true, carriedKey: 1 }), []],
  ["leaves", "has a key somebody took from it", () => takenKey(1), [PRACTICE_KEY]],
  ["leaves", "has a key that Go live made", withRecord({ pending: true }), [PRACTICE_KEY]],
  [
    "leaves",
    "has a key that Go live made, with its pack drawn",
    withRecord({ ...drawn, number: 1, masterKeyPack: 1 }),
    [PRACTICE_KEY],
  ],
])("%s practice's slot while live %s and nobody has saved its pack", async (...row) => {
  const [, , make, left] = row;
  const slot = await make();
  await runUntil(2);
  expect(there()).toEqual([]);
  expect(host.slots).toEqual([...left.map((key) => `practice-box/${key}`), slot]);
  expect((await keyFiles()).sort()).toEqual([...left, keyOf(slot)].sort());
  expect(log).not.toHaveBeenCalled();
  const code = "backup.recovery_pack_not_received";
  expect(await alerts()).toEqual([
    { key: code, code, params: {}, severity: "error", since: null, screen: "backup" },
  ]);
});

it("removes the slots a new key's confirmation could not, once its pack is saved", async () => {
  await newKey();
  await pend({ pending: true, carriedKey: 1 });
  const slot = await takenKey(2);
  expect(host.slots).toHaveLength(3);
  await packSaved(2);
  await runUntil(2);
  expect(there()).toEqual([]);
  expect(host.slots).toEqual([slot]);
  expect(await keyFiles()).toEqual([keyOf(slot)]);
  expect(await alerts()).toEqual([]);
});

it("leaves practice's slot while live has none of its own for the key they share", async () => {
  await newKey();
  await pend({ pending: true, carriedKey: 1 });
  const practices = `practice-box/${PRACTICE_KEY}`;
  host.slots.splice(0, host.slots.length, practices);
  await runUntil(3);
  await runUntil(6);
  expect(there()).toEqual([]);
  expect(host.slots).toEqual([practices]);
  expect(await keyFiles()).toHaveLength(2);
});

it("forgets a lost pack once a new one is saved, though that comes in the job's turn", async () => {
  await newKey();
  await withTransaction(live.db, (tx) => savePackRecord(tx, { pending: true }));
  let running!: Promise<void>;
  const slot = await newKey(async () => {
    expect(await alerts()).toHaveLength(1);
    running = runUntil(2);
    await vi.waitFor(() => expect(there()).toEqual([SWAP]));
    // Long enough for a look at the record that waits for no turn.
    await sleep(100);
    await withTransaction(live.db, removePackRecord);
  });
  await running;
  expect(await alerts()).toEqual([]);
  expect(host.slots).toEqual([slot]);
  expect(await keyFiles()).toEqual([keyOf(slot)]);
});

it("ends on a box whose disk is not encrypted", async () => {
  await rm(at("disk-root"), { recursive: true });
  deps.writeDiskMasterSlot = undefined;
  await runUntil(2);
  expect(there()).toEqual([]);
});

it("removes no slot and no key file while live has no master key, and tries again", async () => {
  let slot = "";
  await runUntil(12, {
    onRetry: async () => {
      expect(there()).toEqual([SWAP]);
      expect(host.slots).toEqual([`practice-box/${PRACTICE_KEY}`]);
      expect(await keyFiles()).toEqual([PRACTICE_KEY]);
      slot = await newKey();
    },
  });
  expect(there()).toEqual([]);
  expect(host.slots).toEqual([slot]);
  expect(await keyFiles()).toEqual([keyOf(slot)]);
});

it("tries a refused slot every ten minutes, and once more after a restart", async () => {
  await newKey();
  const writeDiskMasterSlot = vi.fn(() => Promise.reject(new AppError("box_host.busy", {})));
  deps.writeDiskMasterSlot = writeDiskMasterSlot;
  await runUntil(31);
  expect(writeDiskMasterSlot).toHaveBeenCalledTimes(3);
  expect(there()).toEqual([SWAP]);
  expect(await keyFiles()).toHaveLength(2);
  await runUntil(33);
  expect(writeDiskMasterSlot).toHaveBeenCalledTimes(4);
  expect(there()).toEqual([]);
  expect(log).toHaveBeenLastCalledWith("warn", "go_live.disk_slot_retire_failed", {
    errorCode: "box_host.busy",
  });
});

it("still ends after the box handed over", async () => {
  await newKey();
  await runUntil(2, { stepdown: true });
  expect(there()).toEqual([]);
});

/** A later start's one try, on a box that is in no swap. */
async function nextStart() {
  const asked = vi.fn(deps.writeDiskMasterSlot!);
  const job = leftDiskKeyJob({ ...deps, writeDiskMasterSlot: asked });
  const context = { now: new Date(), signal: new AbortController().signal };
  expect(await job.pass(context)).toEqual({ nextDueAt: null, finished: true });
  return asked.mock.calls.length > 0;
}

it("removes at a later start the old key that the disk would not give up", async () => {
  await newKey();
  await pend({ pending: true, carriedKey: 1 });
  await runUntil(2);
  const slot = await takenKey(2);
  const held = [...host.slots];
  expect(await nextStart()).toBe(false);
  expect(host.slots).toEqual(held);
  expect(await keyFiles()).toHaveLength(2);
  await packSaved(2);
  deps.writeDiskMasterSlot = () => Promise.reject(new AppError("box_host.busy", {}));
  expect(await nextStart()).toBe(true);
  expect(log).toHaveBeenLastCalledWith("warn", "go_live.disk_slot_retire_failed", {
    errorCode: "box_host.busy",
  });
  expect(host.slots).toHaveLength(2);
  deps.writeDiskMasterSlot = host.writeDiskMasterSlot;
  expect(await nextStart()).toBe(true);
  expect(host.slots).toEqual([slot]);
  expect(await keyFiles()).toEqual([keyOf(slot)]);
  log.mockClear();
  await writeFile(at("disk-root/.DS_Store"), "");
  expect(await nextStart()).toBe(false);
  await rm(at("disk-root"), { recursive: true });
  expect(await nextStart()).toBe(false);
  expect(log).not.toHaveBeenCalled();
});

it.each<[string, () => Promise<unknown>]>([
  ["nobody has saved the current key's pack", withRecord({ pending: true })],
  ["there is no current key", async () => {}],
  ["the current key has no slot", () => newKey().then(() => host.slots.pop())],
])("keeps the old key at a later start while %s", async (_, prepare) => {
  await prepare();
  const held = [...host.slots];
  await nextStart();
  expect(host.slots).toEqual(held);
  expect(await keyFiles()).toContain(PRACTICE_KEY);
});
