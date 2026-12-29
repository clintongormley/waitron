import { describe, expect, it } from "vitest";
import type { BuiltRelease } from "@waitron/shared";
import type { UpgradeStatus, WaitingUpgrade } from "./box-host-client.js";
import {
  sharedUpgradeReading,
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
  const installed: UpgradeStatus["result"] = {
    ...wentBack,
    toVersion: "1.2.2",
    status: "upgraded",
  };
  const alerts = (
    result: UpgradeStatus["result"],
    now: Date,
    waits = true,
    release: BuiltRelease = { bundled: true, version: "1.2.2" },
  ) =>
    systemUpdateAlertSource({
      updateWaits: async () => waits,
      status: async () => ({ result, waiting: null }),
      release,
      tested: "2026-12-10",
    }).read({ tx: {} as never, now });
  const alert = (code: string, since: string) => [
    { key: code, code, severity: "warning", since, screen: "box-status", params: {} },
  ];
  const after = (since: string, days: number, ms = 0) =>
    new Date(Date.parse(since) + days * DAY_MS + ms);

  it("says an update is available until fourteen days after Waitron's upgrade, then that it waits", async () => {
    const since = installed.finishedAt;
    expect(await alerts(installed, after(since, 14, -1))).toEqual(
      alert("upgrade.system_available", since),
    );
    expect(await alerts(installed, after(since, 14))).toEqual(
      alert("upgrade.system_waiting", since),
    );
  });

  it.each([
    ["no offered upgrade is recorded", null],
    ["the last one went back", { ...wentBack, fromVersion: "1.2.2" }],
    ["the last one installed another version", { ...installed, toVersion: "1.2.1" }],
  ] as const)("counts from the end of the tested day when %s", async (_when, result) => {
    const since = "2026-12-11T00:00:00.000Z";
    expect(await alerts(result, after(since, 14, -1))).toEqual(
      alert("upgrade.system_available", since),
    );
    expect(await alerts(result, after(since, 14))).toEqual(alert("upgrade.system_waiting", since));
  });

  it("says nothing once the system has the tested day", async () => {
    expect(await alerts(installed, after(installed.finishedAt, 20), false)).toEqual([]);
  });

  it("is for whoever manages the system, about the box", () => {
    const deps = {
      updateWaits: async () => true,
      status: async () => ({ result: null, waiting: null }),
    };
    expect(systemUpdateAlertSource({ ...deps, release: { bundled: false } })).toMatchObject({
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
