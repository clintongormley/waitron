import type { AlertSource, OngoingAlert } from "@waitron/module";
import { addDay, type BuiltRelease, compareReleaseVersions } from "@waitron/shared";
import { TESTED_SYSTEM_DATE } from "../../../scripts/box/system/tested-date.mjs";
import type { BoxHostClient, UpgradeStatus } from "./box-host-client.js";
import "./errors.js";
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

/** When the update became available: at the upgrade that installed the running release. Without that
 * record (a console upgrade, or a later upgrade that went back) the end of the tested day stands in,
 * which is earlier. */
function availableSince(tested: string, result: UpgradeStatus["result"], release: BuiltRelease) {
  const installed =
    result?.status === "upgraded" && release.bundled && result.toVersion === release.version;
  return installed ? result.finishedAt : `${addDay(tested, 1)}T00:00:00.000Z`;
}

export function systemUpdateAlertSource({
  updateWaits,
  status,
  release,
  tested = TESTED_SYSTEM_DATE,
}: {
  updateWaits: () => Promise<boolean>;
  status: () => Promise<UpgradeStatus>;
  release: BuiltRelease;
  tested?: string;
}): AlertSource {
  return {
    area: "box",
    permission: "system.manage",
    readOutsideTransaction: true,
    async read({ now }) {
      if (!(await updateWaits())) return [];
      const since = availableSince(tested, (await status()).result, release);
      const named =
        now.getTime() - Date.parse(since) < 14 * DAY_MS
          ? ({ key: "upgrade.system_available", code: "upgrade.system_available" } as const)
          : ({ key: "upgrade.system_waiting", code: "upgrade.system_waiting" } as const);
      return [{ ...named, severity: "warning", since, screen: "box-status", params: {} }];
    },
  };
}
