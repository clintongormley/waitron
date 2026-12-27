import type { AlertSource, OngoingAlert } from "@waitron/module";
import { type BuiltRelease, compareReleaseVersions } from "@waitron/shared";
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
  return { status, lastOffered: async () => (await status()).result };
}

/** Raised while an offered version newer than the running one went back, or has waited 14 days,
 * counted from the failure when another version went back after the first night, and for 14 days
 * while the running version did not open at first. A build without a release version raises none. */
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
      const since =
        failed !== null && failed.finishedAt > waiting.since ? failed.finishedAt : waiting.since;
      if (days(since) >= 14 && newer(waiting.version))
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
