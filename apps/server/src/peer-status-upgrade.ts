import { isReleaseVersion } from "@waitron/shared";
import { isRecord } from "./boot-peer-check.js";
import {
  lastOfferedUpgrade,
  systemDay,
  type BoxHostClient,
  type LastOfferedUpgrade,
  type UpgradeStatus,
} from "./box-host-client.js";

const HOST_READ_MS = 10_000;
const HOST_STALE_MS = 3 * HOST_READ_MS;

export interface PeerUpgrade {
  /** The release the spare runs, or `null` for a build that is not one. */
  version: string | null;
  /**
   * Its host was read lately and has no Waitron upgrade and no trial of its own system open, and it
   * is not about to restart, whatever version it runs; `false` also when that is not known or
   * `version` is `null`.
   */
  finished: boolean;
  /** The last upgrade its host reports; `null` also when that is not known. */
  result: LastOfferedUpgrade | null;
  /** The day of its own system; absent when that is not known, or on a box installed by hand. */
  system?: string;
}

/**
 * Each call answers at once from the last reading of the host and starts the next one when it is
 * due, so a slow host never delays the answer another box waits for.
 */
export function createUpgradeAnswer(
  host: Pick<BoxHostClient, "upgradeStatus">,
  version: string | null,
  restarting: () => boolean = () => false,
): () => PeerUpgrade {
  let last: { at: number; status: UpgradeStatus } | null = null;
  let startedAt = -Infinity;
  let reading = false;
  const read = async (at: number) => {
    reading = true;
    startedAt = at;
    const status = await host.upgradeStatus?.().catch(() => null);
    last = status && !status.unread ? { at, status } : null;
    reading = false;
  };
  return () => {
    const now = performance.now();
    if (!reading && now - startedAt >= HOST_READ_MS) void read(now);
    const status = last !== null && now - last.at <= HOST_STALE_MS ? last.status : null;
    const busy = status?.installing || status?.trial || restarting();
    return {
      version,
      finished: version !== null && status !== null && !busy,
      result: status?.result ?? null,
      ...systemDay(status?.system),
    };
  };
}

/** What a spare sent, or `null` for what this box cannot read; an unreadable result or system day is dropped. */
export function readablePeerUpgrade(value: unknown): PeerUpgrade | null {
  if (!isRecord(value)) return null;
  const { version, finished, result, system } = value;
  if (version !== null && (typeof version !== "string" || !isReleaseVersion(version))) return null;
  if (typeof finished !== "boolean") return null;
  return { version, finished, result: lastOfferedUpgrade(result), ...systemDay(system) };
}
