import { describe, expect, it } from "vitest";
import type { BackupSchedule } from "./backup-config.js";
import { BACKUP_STALE_AFTER_MS } from "./backup-config.js";
import { backupArchiveKey } from "./backup-keys.js";
import { nextFireMs, type ScheduleClock } from "./backup-schedule.js";
import { readDestinationStatus } from "./backup-status.js";
import { BackupSupervisor } from "./backup-supervisor.js";
import type { StorageBackend } from "./storage-backend.js";
import { BACKUP_NODE_ID } from "./testing/backup-node.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const madrid = async (): Promise<ScheduleClock> => ({
  timeZone: "Europe/Madrid",
  dayCutover: "05:00",
  cutoverChanges: [],
});
const at11pm = (days: "daily" | number[]): BackupSchedule => ({
  kind: "wall-clock",
  days,
  at: { hour: 23, minute: 0 },
});
const WEEKDAYS = [1, 2, 3, 4, 5];
const ms = (iso: string) => Date.parse(iso);
/** 4 September 2026 is a Friday; Madrid is two hours ahead of UTC. */
const FRIDAY = ms("2026-09-04T23:00:20+02:00");
const TUESDAY = ms("2026-09-08T23:00:20+02:00");

const holding = (mtimeMs: number, id = "folder"): StorageBackend => ({
  id,
  put: async () => {},
  putFile: async () => {},
  getFile: async () => {},
  get: async () => Buffer.alloc(0),
  delete: async () => {},
  deleteMany: async () => {},
  close: () => {},
  list: async () => [
    { key: backupArchiveKey(new Date(mtimeMs), { nodeId: BACKUP_NODE_ID }), size: 1, mtimeMs },
  ],
});

const planner =
  (schedule: BackupSchedule, readClock = madrid) =>
  async (last: Date) =>
    nextFireMs(schedule, await readClock(), last, "seed");

async function overdue(
  last: number,
  now: number,
  schedule: BackupSchedule,
  readClock = madrid,
): Promise<boolean> {
  const read = readDestinationStatus(
    holding(last),
    BACKUP_STALE_AFTER_MS,
    new Date(now),
    BACKUP_NODE_ID,
    undefined,
    planner(schedule, readClock),
  );
  return (await read.status).stale;
}

describe("a backup is overdue only once a planned one was missed", () => {
  it.each<[string, BackupSchedule, string]>([
    ["at 23:00", at11pm(WEEKDAYS), "2026-09-04T23:00:20+02:00"],
    [
      "when the box chooses",
      { kind: "wall-clock", days: WEEKDAYS, at: "auto" },
      "2026-09-04T05:41:00+02:00",
    ],
  ])("Monday to Friday %s is never overdue from Friday to Monday's backup", async (...row) => {
    const [, schedule, stored] = row;
    const last = ms(stored);
    const monday = await planner(schedule)(new Date(last));
    expect(new Date(monday).getUTCDay()).toBe(1);
    for (let now = last; now <= monday + HOUR; now += 3 * HOUR)
      expect(await overdue(last, now, schedule), new Date(now).toISOString()).toBe(false);
  });

  it("Friday's backup, then nothing: overdue once Tuesday's hour has passed", async () => {
    const tuesday = ms("2026-09-08T23:00:00+02:00");
    expect(await overdue(FRIDAY, tuesday, at11pm(WEEKDAYS))).toBe(false);
    expect(await overdue(FRIDAY, tuesday + 1, at11pm(WEEKDAYS))).toBe(true);
  });

  it.each([
    ["22:52", "while a slower place was still uploading"],
    ["22:59:50", "by a storage whose clock is behind"],
  ])("Friday's backup stamped %s, %s, waits for Monday's", async (time) => {
    const at = (now: string) => overdue(ms(`2026-09-04T${time}+02:00`), ms(now), at11pm(WEEKDAYS));
    expect(await at("2026-09-07T22:00:00+02:00")).toBe(false);
    expect(await at("2026-09-08T23:00:01+02:00")).toBe(true);
  });

  it("a backup stored over an hour before Friday's planned one does not count as it", async () => {
    const stored = ms("2026-09-04T21:59:00+02:00");
    expect(await overdue(stored, stored + 2 * DAY, at11pm(WEEKDAYS))).toBe(false);
    expect(await overdue(stored, stored + 2 * DAY + 1, at11pm(WEEKDAYS))).toBe(true);
  });

  it("Tuesday's backup, then nothing: overdue on Thursday", async () => {
    expect(await overdue(TUESDAY, TUESDAY + 2 * DAY, at11pm(WEEKDAYS))).toBe(false);
    expect(await overdue(TUESDAY, TUESDAY + 2 * DAY + 1, at11pm(WEEKDAYS))).toBe(true);
  });

  it("nightly: overdue past two days", async () => {
    expect(await overdue(FRIDAY, FRIDAY + 2 * DAY, at11pm("daily"))).toBe(false);
    expect(await overdue(FRIDAY, FRIDAY + 2 * DAY + 1, at11pm("daily"))).toBe(true);
  });

  it("every three days: overdue a day after the one missed", async () => {
    const every: BackupSchedule = { kind: "interval", ms: 3 * DAY };
    expect(await overdue(FRIDAY, FRIDAY + 4 * DAY + HOUR, every)).toBe(false);
    expect(await overdue(FRIDAY, FRIDAY + 4 * DAY + HOUR + 1, every)).toBe(true);
  });

  it.each<[string, () => Promise<ScheduleClock>]>([
    ["cannot be read", () => Promise.reject(new Error("unread"))],
    ["name no real time zone", async () => ({ ...(await madrid()), timeZone: "Not/AZone" })],
  ])("day settings that %s leave the two-day rule alone", async (_name, readClock) => {
    expect(await overdue(FRIDAY, FRIDAY + 2 * DAY, at11pm(WEEKDAYS), readClock)).toBe(false);
    expect(await overdue(FRIDAY, FRIDAY + 2 * DAY + 1, at11pm(WEEKDAYS), readClock)).toBe(true);
  });
});

it("BackupSupervisor.status() judges each folder by the schedule and reads the day settings once", async () => {
  let now = FRIDAY;
  let clockReads = 0;
  let unreadable = false;
  const sup = new BackupSupervisor({
    nodeId: BACKUP_NODE_ID,
    buildConfig: async () => ({
      revision: undefined,
      enabled: true,
      destinations: [
        { kind: "local-fs", id: "folder", dir: "/unused" },
        { kind: "local-fs", id: "second", dir: "/unused-too" },
      ],
      recoveryKey: "unused",
      schedule: at11pm(WEEKDAYS),
      retain: 7,
      retainDays: 30,
      staleAfterMs: BACKUP_STALE_AFTER_MS,
      destinationTimeoutMs: 60_000,
      keyRotatedAt: undefined,
      keyNumber: 1,
      masterKeyId: "unused",
      masterKeyDay: "2026-09-01",
    }),
    // A box that is not the primary reads its places but takes no backup.
    readSingletonRole: () => "secondary",
    venueDir: "/unused",
    modules: [],
    environment: "preproduction",
    stateDir: "/unused",
    jitterSeed: "seed",
    readClock: () => {
      clockReads++;
      return unreadable ? Promise.reject(new Error("unread")) : madrid();
    },
    log: () => {},
    buildBackend: (dest) => holding(FRIDAY, dest.id),
    now: () => new Date(now),
  });
  const stale = async () => {
    const { backupStatus } = await sup.status();
    if (!backupStatus.configured) throw new Error("not configured");
    return backupStatus.destinations.map((d) => [d.id, d.stale, d.readErrorCode]);
  };
  try {
    await sup.reload();
    now = ms("2026-09-07T22:00:00+02:00");
    clockReads = 0;
    expect(await stale()).toEqual([
      ["folder", false, null],
      ["second", false, null],
    ]);
    expect(clockReads).toBe(1);
    unreadable = true;
    expect(await stale()).toEqual([
      ["folder", true, null],
      ["second", true, null],
    ]);
    unreadable = false;
    now = ms("2026-09-08T23:00:01+02:00");
    expect(await stale()).toEqual([
      ["folder", true, null],
      ["second", true, null],
    ]);
  } finally {
    await sup.stop();
  }
});
