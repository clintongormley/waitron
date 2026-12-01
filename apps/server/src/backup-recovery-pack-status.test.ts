import { describe, expect, it } from "vitest";
import type { PackRecord } from "@waitron/db";
import type { BackupSchedule } from "./backup-config.js";
import {
  keepOldPackUntil,
  packStatus,
  type PackStatusInput,
} from "./backup-recovery-pack-status.js";

const DAY = 24 * 60 * 60 * 1000;
const daily = { kind: "wall-clock", days: "daily", at: { hour: 3, minute: 30 } } as const;

const RECORD: PackRecord = {
  number: 3,
  madeAt: "2026-10-12T10:00:00.000Z",
  madeBy: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  cloudQr: false,
  masterKeyPack: 2,
};

const base: PackStatusInput = {
  record: RECORD,
  madeByName: "Martha Green",
  cloudOpen: false,
  backupsUseOlderKey: false,
  masterKey: { number: 1, name: "2026-10-01 · AAAA", madeAt: new Date("2026-10-01T09:00:00.000Z") },
  earlierKeyName: null,
  retention: { count: 7, days: 30 },
  schedule: daily,
  now: new Date("2026-10-12T11:00:00.000Z"),
};

const status = (over: Partial<PackStatusInput> = {}) => packStatus({ ...base, ...over });

describe("the latest pack", () => {
  it("is null, and not up to date, with no record", () => {
    expect(status({ record: null, madeByName: null })).toEqual({
      latest: null,
      upToDate: false,
      cloudMissing: false,
      masterKey: { name: "2026-10-01 · AAAA", pack: null },
      keep: null,
      backupsUseOlderKey: false,
    });
  });

  it("is the record, with its maker's name, and up to date", () => {
    expect(status()).toEqual({
      latest: { number: 3, madeAt: "2026-10-12T10:00:00.000Z", madeByName: "Martha Green" },
      upToDate: true,
      cloudMissing: false,
      masterKey: { name: "2026-10-01 · AAAA", pack: 2 },
      keep: null,
      backupsUseOlderKey: false,
    });
  });

  it("names nobody when the person who made it is gone", () => {
    expect(status({ madeByName: null }).latest!.madeByName).toBeNull();
  });

  it("names no master key before the first, even with a record", () => {
    expect(status({ masterKey: null })).toMatchObject({ masterKey: null, keep: null });
  });
});

describe("the Cloud QR code", () => {
  it.each([
    ["printed, Cloud open", true, true, false],
    ["printed, Cloud not open", true, false, false],
    ["not printed, Cloud open", false, true, true],
    ["not printed, Cloud not open", false, false, false],
  ] as const)("%s", (_label, cloudQr, cloudOpen, missing) => {
    const answer = status({ record: { ...RECORD, cloudQr }, cloudOpen });
    expect(answer.cloudMissing).toBe(missing);
    expect(answer.upToDate).toBe(!missing);
  });

  it("is not missing with no record, Cloud open", () => {
    expect(status({ record: null, cloudOpen: true })).toMatchObject({
      cloudMissing: false,
      upToDate: false,
    });
  });
});

describe("keeping the pack with the earlier master key", () => {
  const second = {
    number: 2,
    name: "2026-10-20 · BBBB",
    madeAt: new Date("2026-10-20T09:00:00.000Z"),
  };
  // Daily archives keeping 7: the last one made with the earlier key is gone 8 days after the change.
  const until = "2026-10-28T09:00:00.000Z";
  const keepAt = (now: string) =>
    status({ masterKey: second, earlierKeyName: "2026-10-01 · AAAA", now: new Date(now) }).keep;

  it("names the earlier key until the date counted from the new key's making", () => {
    expect(keepAt("2026-10-20T09:00:00.000Z")).toEqual({ keyName: "2026-10-01 · AAAA", until });
    expect(keepAt("2026-10-28T08:59:59.999Z")).toEqual({ keyName: "2026-10-01 · AAAA", until });
  });

  it("is gone from that date on", () => {
    expect(keepAt(until)).toBeNull();
  });

  it("is never given for the first master key", () => {
    expect(
      status({ earlierKeyName: "2026-09-01 · ZZZZ", now: new Date("2026-10-01T09:00:00.000Z") })
        .keep,
    ).toBeNull();
  });
});

describe("the date a pack made before a master-key change can go", () => {
  const now = new Date("2026-10-25T07:00:00.000Z");
  const after = (days: number) => new Date(now.getTime() + days * DAY).toISOString();

  it("waits until the archives made before it should be gone (daily schedule)", () => {
    // min(7 daily archives, 30 days) after the change, plus one interval: 7 + 1 days, over the
    // bucket copy's 7.
    expect(keepOldPackUntil({ retention: { count: 7, days: 30 }, schedule: daily, now })).toBe(
      after(8),
    );
  });

  it("takes the longest gap between a weekly schedule's days as its interval", () => {
    const schedule: BackupSchedule = {
      kind: "wall-clock",
      days: [1, 3],
      at: { hour: 3, minute: 0 },
    };
    // Monday and Wednesday: the longest gap is Wednesday to Monday, 5 days; min(7 × 5, 30) + 5 = 35.
    expect(keepOldPackUntil({ retention: { count: 7, days: 30 }, schedule, now })).toBe(after(35));
  });

  it("uses an interval schedule's own interval, and the age cap when it is sooner", () => {
    const schedule = { kind: "interval", ms: 2 * DAY } as const;
    expect(keepOldPackUntil({ retention: { count: 50, days: 10 }, schedule, now })).toBe(after(12));
  });

  it("keeps the bucket copy's seven days when the box keeps no archives", () => {
    expect(keepOldPackUntil({ retention: undefined, schedule: undefined, now })).toBe(after(7));
  });

  it("keeps the bucket copy's seven days when the archives should be gone sooner", () => {
    // min(5 daily archives, 30 days) plus one interval is 6 days, under the bucket copy's 7.
    expect(keepOldPackUntil({ retention: { count: 5, days: 30 }, schedule: daily, now })).toBe(
      after(7),
    );
  });
});

describe("backups still on the older key", () => {
  it.each([true, false])("passes %s through", (value) => {
    expect(status({ backupsUseOlderKey: value }).backupsUseOlderKey).toBe(value);
  });
});
