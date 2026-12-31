import { describe, expect, it } from "vitest";
import type { BuiltRelease } from "@waitron/shared";
import type { UpgradeStatus, WaitingUpgrade } from "./box-host-client.js";
import type { PeerUpgrade } from "./peer-status-upgrade.js";
import {
  sharedUpgradeReading,
  spareAlertSource,
  systemUpdateAlertSource,
  upgradeAlertSource,
} from "./upgrade-alert.js";

const NOW = new Date("2026-12-27T10:00:00.000Z");
const DAY_MS = 86_400_000;

const wentBack: UpgradeStatus["result"] = {
  attemptId: "attempt-1",
  finishedAt: "2026-12-27T03:10:00.000Z",
  fromVersion: "1.2.1",
  toVersion: "1.2.3",
  status: "rolled-back",
};
const opened = { ...wentBack, toVersion: "1.2.2", status: "upgraded", notOpened: true } as const;
const waitingFor = (days: number, version = "1.2.3"): WaitingUpgrade => ({
  version,
  since: new Date(NOW.getTime() - days * DAY_MS).toISOString(),
  reason: "busy",
});

async function raised(
  status: Partial<UpgradeStatus>,
  release: BuiltRelease = { bundled: true, version: "1.2.2" },
  now = NOW,
) {
  const source = upgradeAlertSource({
    status: async () => ({ result: null, waiting: null, ...status }),
    release,
  });
  return source.read({ tx: {} as never, now });
}
const codes = async (...args: Parameters<typeof raised>) =>
  (await raised(...args)).map((alert) => alert.code);

it("counts fourteen days from permission and then reports the latest obstacle", async () => {
  const permission = { personId: "manager", at: waitingFor(13).since };
  const waiting = { ...waitingFor(30), permission };
  expect(await raised({ waiting: { ...waiting, reason: "backup" } })).toEqual([]);
  expect(await raised({ waiting })).toEqual([]);
  expect(await raised({ waiting }, undefined, new Date(NOW.getTime() + DAY_MS))).toMatchObject([
    { code: "upgrade.waiting", since: permission.at, params: { reason: "busy" } },
  ]);
});

it("refreshes the shared reading immediately after a decision", async () => {
  let waiting: WaitingUpgrade | null = waitingFor(20);
  const reading = sharedUpgradeReading(
    { upgradeStatus: async () => ({ waiting, result: null }) },
    () => NOW,
  );
  expect((await reading.status()).waiting).toEqual(waiting);
  waiting = null;
  reading.clear();
  expect((await reading.status()).waiting).toBeNull();
});

describe("systemUpdateAlertSource", () => {
  const source = (waits = true) =>
    systemUpdateAlertSource({ updateWaits: async () => waits, tested: "2026-12-10" });
  const read = (at: string, waits?: boolean) =>
    source(waits).read({ tx: {} as never, now: new Date(at) });

  it.each([
    ["available until fourteen days after", "2026-12-24T23:59:59.999Z", "upgrade.system_available"],
    ["waiting from fourteen days after", "2026-12-25T00:00:00.000Z", "upgrade.system_waiting"],
  ])("says an update is %s the end of the tested day", async (_when, at, code) => {
    expect(await read(at)).toEqual([
      { key: code, code, severity: "warning", since: null, screen: "box-status", params: {} },
    ]);
  });

  it("says nothing once the system has the tested day", async () => {
    expect(await read("2027-01-20T00:00:00.000Z", false)).toEqual([]);
  });

  it("is for whoever manages the system, about the box", () => {
    expect(source()).toMatchObject({
      area: "box",
      permission: "system.manage",
      readOutsideTransaction: true,
    });
  });
});

describe("spareAlertSource, on an upgrade that went back", () => {
  const read = (spare: Partial<PeerUpgrade> | null, now = NOW) =>
    spareAlertSource({
      spare: async () => spare && { version: "1.2.2", finished: true, result: wentBack, ...spare },
      tested: "2026-12-10",
    }).read({ tx: {} as never, now });
  const failed = {
    key: "spare.upgrade_failed",
    code: "spare.upgrade_failed",
    severity: "warning",
    since: wentBack!.finishedAt,
    screen: "box-status",
    params: { toVersion: "1.2.3", runningVersion: "1.2.2" },
  };

  it("says at once which version the spare went back from and which one it runs", async () => {
    expect(await read({}, new Date(wentBack!.finishedAt))).toEqual([failed]);
  });

  it("says it before the spare's old system", async () => {
    expect(await read({ system: "2026-12-09" })).toEqual([
      failed,
      expect.objectContaining({ code: "spare.system_behind" }),
    ]);
  });

  it.each<[string, Partial<PeerUpgrade> | null]>([
    ["once the spare runs that version", { version: "1.2.3" }],
    ["once the spare runs a newer one", { version: "1.3.0" }],
    ["when its last upgrade worked", { result: { ...wentBack!, status: "upgraded" } }],
    ["when its last upgrade is not known", { result: null }],
    ["when the spare's version is not known", { version: null }],
    ["when the spare has not answered", null],
  ])("says nothing %s", async (_when, spare) => {
    expect(await read(spare)).toEqual([]);
  });
});

describe("spareAlertSource, on the spare's own system", () => {
  const code = "spare.system_behind";
  const at = Date.parse("2026-12-25T00:00:00.000Z");
  const behind = { version: "1.2.2", finished: true, system: "2026-12-09" };
  const ended = (ms: number) => ({
    result: { ...opened, finishedAt: new Date(at - 3 * DAY_MS - ms).toISOString() },
  });
  const read = (change: Partial<PeerUpgrade> | null = {}, now = at) =>
    spareAlertSource({
      spare: async () => change && { ...behind, ...ended(DAY_MS), ...change },
      tested: "2026-12-10",
    }).read({ tx: {} as never, now: new Date(now) });

  it.each([
    ["an installation over three days ago", ended(1)],
    ["none", { result: null }],
    ["one yesterday that went back", { result: { ...ended(0).result, status: "rolled-back" } }],
  ] as const)("says that the spare is behind when it reports %s", async (_what, change) => {
    expect(await read(change)).toEqual([
      { key: code, code, severity: "warning", since: null, screen: "box-status", params: {} },
    ]);
  });

  it.each<[string, Partial<PeerUpgrade> | null, number?]>([
    ["until fourteen days after the tested day", {}, at - 1],
    ["for three days after an installation", ended(0)],
    ["about a spare on the tested day", { system: "2026-12-10" }],
    ["about a system with no known date", { system: undefined }],
    ["when the spare has not answered", null],
  ])("says nothing %s", async (_when, change, now) => {
    expect(await read(change, now)).toEqual([]);
  });

  it("is for whoever manages the system, about the box", () => {
    expect(spareAlertSource({ spare: async () => null })).toMatchObject({
      area: "box",
      permission: "system.manage",
      readOutsideTransaction: true,
    });
  });
});

describe("upgradeAlertSource", () => {
  it.each([0, 15])("warns once about an unconfirmed backup after %i days", async (days) => {
    const waiting = { ...waitingFor(days), reason: "backup" as const };
    expect(await raised({ waiting })).toMatchObject([
      { code: "upgrade.waiting", since: waiting.since, params: { reason: "backup" } },
    ]);
  });

  it("says nothing at 13 days and warns at 14", async () => {
    expect(await raised({ waiting: waitingFor(13) })).toEqual([]);
    expect(await raised({ waiting: waitingFor(14) })).toEqual([
      {
        key: "upgrade.waiting",
        code: "upgrade.waiting",
        severity: "warning",
        since: "2026-12-13T10:00:00.000Z",
        screen: "box-status",
        params: { reason: "busy" },
      },
    ]);
  });

  it("says that Cloud could not be asked", async () => {
    const [alert] = await raised({ waiting: { ...waitingFor(14), reason: "cloud" } });
    expect(alert?.params).toEqual({ reason: "cloud" });
  });

  it("names the version that went back and the one really running", async () => {
    expect(await raised({ result: wentBack })).toEqual([
      {
        key: "upgrade.failed",
        code: "upgrade.failed",
        severity: "warning",
        since: "2026-12-27T03:10:00.000Z",
        screen: "box-status",
        params: { toVersion: "1.2.3", runningVersion: "1.2.2" },
      },
    ]);
  });

  it("says nothing about an upgrade that succeeded", async () => {
    expect(await raised({ result: { ...opened, notOpened: undefined } })).toEqual([]);
  });

  it("says for 14 days that the running version did not start properly at first", async () => {
    const [until, code] = [Date.parse(opened.finishedAt) + 14 * DAY_MS, "upgrade.not_opened"];
    const shared = { severity: "warning", since: opened.finishedAt, screen: "box-status" };
    expect(await raised({ result: opened }, undefined, new Date(until - 1))).toEqual([
      { ...shared, key: code, code, params: { runningVersion: "1.2.2" } },
    ]);
    expect(await codes({ result: opened }, undefined, new Date(until))).toEqual([]);
    expect(await codes({ result: opened }, { bundled: true, version: "1.2.1" })).toEqual([]);
  });

  it.each(["1.2.3", "1.2.10"])("clears both alerts while %s runs", async (version) => {
    const running = { bundled: true, version } as const;
    expect(await codes({ result: wentBack }, running)).toEqual([]);
    expect(await codes({ waiting: waitingFor(20) }, running)).toEqual([]);
  });

  it("a version that went back alerts once, not also as waiting", async () => {
    expect(await codes({ result: wentBack, waiting: waitingFor(20) })).toEqual(["upgrade.failed"]);
    const earlier = { ...wentBack, finishedAt: "2026-12-10T03:10:00.000Z" };
    expect(await codes({ result: earlier, waiting: waitingFor(20, "1.2.4") })).toEqual([
      "upgrade.failed",
      "upgrade.waiting",
    ]);
  });

  describe("another version waiting after one went back on 21 November", () => {
    const finishedAt = "2026-11-21T03:10:00.000Z";
    const waitingSince = async (firstNight: string, now: string) =>
      (
        await raised(
          {
            result: { ...wentBack, finishedAt },
            waiting: { version: "1.2.4", since: firstNight, reason: "busy" },
          },
          undefined,
          new Date(now),
        )
      )
        .filter((alert) => alert.code === "upgrade.waiting")
        .map((alert) => alert.since);

    it("counts the 14 days from the failure when the first night was earlier", async () => {
      const firstNight = "2026-11-01T02:30:00.000Z";
      expect(await waitingSince(firstNight, "2026-12-04T03:10:00.000Z")).toEqual([]);
      expect(await waitingSince(firstNight, "2026-12-05T03:10:00.000Z")).toEqual([finishedAt]);
    });

    it("counts them from the first night when that was later", async () => {
      const firstNight = "2026-11-25T02:30:00.000Z";
      expect(await waitingSince(firstNight, "2026-12-08T02:30:00.000Z")).toEqual([]);
      expect(await waitingSince(firstNight, "2026-12-09T02:30:00.000Z")).toEqual([firstNight]);
    });
  });

  it.each([{ bundled: false }, { bundled: true, version: null }] as const)(
    "says nothing on a build without a release version: %j",
    async (release) => {
      expect(await codes({ result: wentBack, waiting: waitingFor(20, "1.2.4") }, release)).toEqual(
        [],
      );
    },
  );
});
