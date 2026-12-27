import { describe, expect, it } from "vitest";
import type { PackRecord } from "@waitron/db";
import { packStatus, type PackStatusInput } from "./backup-recovery-pack-status.js";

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
  places: { copies: {} },
  backupsUseOlderKey: false,
  masterKey: {
    number: 1,
    name: "2026-10-01 · AAAA",
    madeAt: new Date("2026-10-01T09:00:00.000Z"),
    madeBy: null,
  },
};

const status = (over: Partial<PackStatusInput> = {}) => packStatus({ ...base, ...over });

describe("the latest pack", () => {
  it("is null with no record", () => {
    expect(status({ record: null, madeByName: null })).toEqual({
      latest: null,
      cloudMissing: false,
      copiesChanged: false,
      masterKey: { name: "2026-10-01 · AAAA", pack: null },
      keep: null,
      backupsUseOlderKey: false,
    });
  });

  it("is the record, with its maker's name", () => {
    expect(status()).toEqual({
      latest: { number: 3, madeAt: "2026-10-12T10:00:00.000Z", madeByName: "Martha Green" },
      cloudMissing: false,
      copiesChanged: false,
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
  });

  it("is not missing with no record, Cloud open", () => {
    expect(status({ record: null, cloudOpen: true })).toMatchObject({
      latest: null,
      cloudMissing: false,
    });
  });
});

describe("where the copies are", () => {
  const [there, moved] = ["0a".repeat(32), "0b".repeat(32)];
  const now = (digest: string) => ({ copies: { cloud: true } as const, digest });
  const none = { copies: {} };
  it.each([
    ["named, still there", there, now(there), false],
    ["named, moved", there, now(moved), true],
    ["named, none now", there, none, false],
    ["not named, some now", undefined, now(there), true],
    ["not named, none now", undefined, none, false],
    ["named, unreadable now", there, { copies: "unreadable" as const }, null],
    ["not named, unreadable now", undefined, { copies: "unreadable" as const }, null],
  ])("%s", (_label, copiesDigest, places, changed) => {
    const answer = status({ record: { ...RECORD, copiesDigest }, places });
    expect(answer.copiesChanged).toBe(changed);
  });

  it.each([now(there), { copies: "unreadable" as const }])(
    "have not changed with no record (%j)",
    (places) => {
      expect(status({ record: null, places }).copiesChanged).toBe(false);
    },
  );
});

describe("keeping the pack with the earlier master key", () => {
  const second = {
    number: 2,
    name: "2026-10-20 · BBBB",
    madeAt: new Date("2026-10-20T08:30:00.000Z"),
    madeBy: RECORD.madeBy,
  };
  it("dates earlier packs by the current master key", () => {
    expect(status({ masterKey: second }).keep).toStrictEqual({
      replacedAt: "2026-10-20T08:30:00.000Z",
    });
  });

  it("omits the date without a pack", () => {
    expect(status({ masterKey: second, record: null, madeByName: null }).keep).toBeNull();
  });

  it("omits the date for a first key even when made by a person", () => {
    expect(status({ masterKey: { ...second, number: 1 } }).keep).toBeNull();
  });

  it("omits the date for setup's key after an earlier setup attempt", () => {
    expect(status({ masterKey: { ...second, madeBy: null } }).keep).toBeNull();
  });
});

describe("backups still on the older key", () => {
  it.each([true, false])("passes %s through", (value) => {
    expect(status({ backupsUseOlderKey: value }).backupsUseOlderKey).toBe(value);
  });
});
