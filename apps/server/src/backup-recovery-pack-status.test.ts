import { describe, expect, it, vi } from "vitest";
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
  readKeyName: async () => null,
};

const status = (over: Partial<PackStatusInput> = {}) => packStatus({ ...base, ...over });

describe("the latest pack", () => {
  it("is null with no record", async () => {
    expect(await status({ record: null, madeByName: null })).toEqual({
      latest: null,
      cloudMissing: false,
      copiesChanged: false,
      masterKey: { name: "2026-10-01 · AAAA", pack: null },
      keep: null,
      backupsUseOlderKey: false,
    });
  });

  it("is the record, with its maker's name", async () => {
    expect(await status()).toEqual({
      latest: { number: 3, madeAt: "2026-10-12T10:00:00.000Z", madeByName: "Martha Green" },
      cloudMissing: false,
      copiesChanged: false,
      masterKey: { name: "2026-10-01 · AAAA", pack: 2 },
      keep: null,
      backupsUseOlderKey: false,
    });
  });

  it("names nobody when the person who made it is gone", async () => {
    expect((await status({ madeByName: null })).latest!.madeByName).toBeNull();
  });

  it("names no master key before the first, even with a record", async () => {
    expect(await status({ masterKey: null })).toMatchObject({ masterKey: null, keep: null });
  });
});

describe("the Cloud QR code", () => {
  it.each([
    ["printed, Cloud open", true, true, false],
    ["printed, Cloud not open", true, false, false],
    ["not printed, Cloud open", false, true, true],
    ["not printed, Cloud not open", false, false, false],
  ] as const)("%s", async (_label, cloudQr, cloudOpen, missing) => {
    const answer = await status({ record: { ...RECORD, cloudQr }, cloudOpen });
    expect(answer.cloudMissing).toBe(missing);
  });

  it("is not missing with no record, Cloud open", async () => {
    expect(await status({ record: null, cloudOpen: true })).toMatchObject({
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
  ])("%s", async (_label, copiesDigest, places, changed) => {
    const answer = await status({ record: { ...RECORD, copiesDigest }, places });
    expect(answer.copiesChanged).toBe(changed);
  });

  it.each([now(there), { copies: "unreadable" as const }])(
    "have not changed with no record (%j)",
    async (places) => {
      expect((await status({ record: null, places })).copiesChanged).toBe(false);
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
  const names = new Map([[1, "2026-10-01 · AAAA"]]);
  const readKeyName = vi.fn(async (number: number) => names.get(number) ?? null);
  const keepWith = async (over: Partial<PackStatusInput> = {}) =>
    (await status({ masterKey: second, readKeyName, ...over })).keep;

  it("dates the earlier key by when the current one was made", async () => {
    readKeyName.mockClear();
    expect(await keepWith()).toStrictEqual({
      keyName: "2026-10-01 · AAAA",
      replacedAt: "2026-10-20T08:30:00.000Z",
    });
    expect(readKeyName.mock.calls).toEqual([[1]]);
  });

  it("names the key just before a later key", async () => {
    readKeyName.mockClear();
    names.set(2, "2026-10-20 · BBBB");
    expect(
      await keepWith({
        masterKey: {
          number: 3,
          name: "2026-11-02 · CCCC",
          madeAt: new Date("2026-11-02T10:15:00.000Z"),
          madeBy: RECORD.madeBy,
        },
      }),
    ).toStrictEqual({ keyName: "2026-10-20 · BBBB", replacedAt: "2026-11-02T10:15:00.000Z" });
    expect(readKeyName.mock.calls).toEqual([[2]]);
  });

  it("is not given when the earlier key cannot be read", async () => {
    expect(await keepWith({ readKeyName: async () => null })).toBeNull();
  });

  it("is not given with no record, without reading the earlier key", async () => {
    readKeyName.mockClear();
    expect(await keepWith({ record: null, madeByName: null })).toBeNull();
    expect(readKeyName).not.toHaveBeenCalled();
  });

  it("is never given for the first master key, which reads no earlier one", async () => {
    readKeyName.mockClear();
    expect((await status({ readKeyName })).keep).toBeNull();
    expect(readKeyName).not.toHaveBeenCalled();
  });

  it("is never given for setup's key after an earlier setup attempt's row, which reads no earlier one", async () => {
    readKeyName.mockClear();
    expect(await keepWith({ masterKey: { ...second, madeBy: null } })).toBeNull();
    expect(readKeyName).not.toHaveBeenCalled();
  });
});

describe("backups still on the older key", () => {
  it.each([true, false])("passes %s through", async (value) => {
    expect((await status({ backupsUseOlderKey: value })).backupsUseOlderKey).toBe(value);
  });
});
