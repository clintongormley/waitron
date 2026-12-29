import { readCloudVenueId, type Database } from "@waitron/db";
import { hasOnlineMenu } from "@waitron/menu";
import type { AlertSource, OngoingAlert } from "@waitron/module";
import { steadyNow } from "@waitron/shared";
import type { CloudConnection } from "./cloud-client.js";
import type { ServerConfig } from "./config.js";
import "./errors.js";

const DOWN_AFTER_MS = 5 * 60_000;
type Down = { since: Date; from: number };

/** Raised once a main production box with a menu marked online and a saved Cloud number has gone
 * five minutes without a "ready" answer about it. Every look reads what the box already holds and
 * asks nothing of the network. */
export function createCustomerMenuAlert(
  { environment, safeMode }: Pick<ServerConfig, "environment"> & { safeMode?: boolean },
  db: Database,
  connection: Pick<CloudConnection, "customerMenuStatus" | "status"> | undefined,
  isMain: () => boolean,
  now: () => Date,
  steady = steadyNow,
) {
  let down: Down | null = null;
  let inFlight: Promise<Down | null> | undefined;

  async function read(since: Date, from: number) {
    const notReady =
      !safeMode &&
      environment === "production" &&
      isMain() &&
      (await hasOnlineMenu(db)) &&
      (await readCloudVenueId(db)) !== null &&
      (await connection?.customerMenuStatus().catch(() => undefined))?.status !== "ready";
    return (down = notReady ? (down ?? { since, from }) : null);
  }

  const look = (at: Date) =>
    (inFlight ??= read(at, steady()).finally(() => (inFlight = undefined)));

  const source: AlertSource = {
    area: "diagnostics",
    permission: "system.manage",
    readOutsideTransaction: true,
    async read({ now: at }) {
      const found = await look(at);
      if (found === null || steady() - found.from < DOWN_AFTER_MS) return [];
      const held = await connection?.status().catch(() => undefined);
      const alert: Pick<OngoingAlert, "code"> =
        held?.installation?.state !== "revoked"
          ? { code: "customer_menu.unreachable" }
          : held.installation.replaced
            ? { code: "customer_menu.box_replaced" }
            : { code: "customer_menu.cloud_ended" };
      return [
        {
          ...alert,
          key: alert.code,
          severity: "warning",
          since: found.since.toISOString(),
          screen: "cloud",
          params: {},
        },
      ];
    },
  };

  return {
    source,
    /** Looks before each turn of a job's work, so the minutes count with no dashboard open. */
    lookingFirst: (work?: (signal: AbortSignal) => Promise<void>) =>
      async function (signal: AbortSignal) {
        await look(now()).catch(() => undefined);
        await work?.(signal);
      },
  };
}
