import type { AlertSource, OngoingAlert } from "@waitron/module";
import { addDay, type BuiltRelease, compareReleaseVersions } from "@waitron/shared";
import { TESTED_SYSTEM_DATE } from "../../../scripts/box/system/tested-date.mjs";
import type { BoxHostClient, UpgradeStatus } from "./box-host-client.js";
import "./errors.js";
import type { PeerUpgrade } from "./peer-status-upgrade.js";
import { createTtlCache } from "./ttl-cache.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** What the host says of its upgrades, shared by every reader of it for a minute. */
export function sharedUpgradeReading(host: Pick<BoxHostClient, "upgradeStatus">, now: () => Date) {
  const cache = createTtlCache<UpgradeStatus>({ ttlMs: 60_000, now });
  const status = () =>
    cache.get(
      "status",
      async () => (await host.upgradeStatus?.()) ?? { result: null, waiting: null },
    );
  return { status, clear: cache.clear, lastOffered: async () => (await status()).result };
}

export function upgradeAlertSource(deps: {
  status: () => Promise<UpgradeStatus>;
  release: BuiltRelease;
}): AlertSource {
  return {
    area: "box",
    permission: "system.manage",
    readOutsideTransaction: true,
    async read({ now }) {
      const runningVersion = deps.release.bundled ? deps.release.version : null;
      if (runningVersion === null) return [];
      const days = (since: string) => (now.getTime() - Date.parse(since)) / DAY_MS;
      const newer = (version: string) => compareReleaseVersions(version, runningVersion) > 0;
      const { result, waiting } = await deps.status();
      const shared = { severity: "warning", screen: "box-status" } as const;
      const alerts: OngoingAlert[] = [];
      const failed = result?.status === "rolled-back" && newer(result.toVersion) ? result : null;
      if (failed !== null)
        alerts.push({
          ...shared,
          key: "upgrade.failed",
          code: "upgrade.failed",
          since: failed.finishedAt,
          params: { toVersion: failed.toVersion, runningVersion },
        });
      if (result?.notOpened && result.toVersion === runningVersion && days(result.finishedAt) < 14)
        alerts.push({
          ...shared,
          key: "upgrade.not_opened",
          code: "upgrade.not_opened",
          since: result.finishedAt,
          params: { runningVersion },
        });
      if (waiting === null || waiting.version === failed?.toVersion) return alerts;
      const start = waiting.permission?.at ?? waiting.since;
      const since = failed !== null && failed.finishedAt > start ? failed.finishedAt : start;
      if (
        ((!waiting.permission && waiting.reason === "backup") || days(since) >= 14) &&
        newer(waiting.version)
      )
        alerts.push({
          ...shared,
          key: "upgrade.waiting",
          code: "upgrade.waiting",
          since,
          params: { reason: waiting.reason },
        });
      return alerts;
    },
  };
}

/** Counted from the end of the tested day, not from the Waitron upgrade that brought it. */
const fourteenDaysPast = (tested: string, now: Date) =>
  now.getTime() - Date.parse(`${addDay(tested, 1)}T00:00:00.000Z`) >= 14 * DAY_MS;

export function systemUpdateAlertSource({
  updateWaits,
  tested = TESTED_SYSTEM_DATE,
}: {
  updateWaits: () => Promise<boolean>;
  tested?: string;
}): AlertSource {
  return {
    area: "box",
    permission: "system.manage",
    readOutsideTransaction: true,
    async read({ now }) {
      if (!(await updateWaits())) return [];
      const code = fourteenDaysPast(tested, now)
        ? "upgrade.system_waiting"
        : "upgrade.system_available";
      return [
        { key: code, code, severity: "warning", since: null, screen: "box-status", params: {} },
      ];
    },
  };
}

/** A spare installs Waitron and its own system's updates by itself; this says when either did not work. */
export function spareAlertSource({
  spare,
  tested = TESTED_SYSTEM_DATE,
}: {
  spare: () => Promise<PeerUpgrade | null>;
  tested?: string;
}): AlertSource {
  const shared = { severity: "warning", screen: "box-status" } as const;
  return {
    area: "box",
    permission: "system.manage",
    readOutsideTransaction: true,
    async read({ now }) {
      const { version = null, system, result = null } = (await spare()) ?? {};
      const alerts: OngoingAlert[] = [];
      if (
        version !== null &&
        result?.status === "rolled-back" &&
        compareReleaseVersions(result.toVersion, version) > 0
      )
        alerts.push({
          ...shared,
          key: "spare.upgrade_failed",
          code: "spare.upgrade_failed",
          since: result.finishedAt,
          params: { toVersion: result.toVersion, runningVersion: version },
        });
      if (system === undefined || system >= tested || !fourteenDaysPast(tested, now)) return alerts;
      const installedAt = result?.status === "upgraded" ? Date.parse(result.finishedAt) : -Infinity;
      if (now.getTime() - installedAt <= 3 * DAY_MS) return alerts;
      const code = "spare.system_behind";
      alerts.push({ ...shared, key: code, code, since: null, params: {} });
      return alerts;
    },
  };
}
