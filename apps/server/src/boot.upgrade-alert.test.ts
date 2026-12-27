import { expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { Alert } from "@waitron/module";
import {
  ephemeralServerFixture,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { setupVenue } from "./testing/venue-fixtures.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { startServer, httpPort } = ephemeralServerFixture();
const migrations = migrationOptionsFor(manifestSets(), null);
const suite = useVenueDb({ migrations });

it("the running server shows a manager both upgrade alerts, and a waiter neither", async () => {
  const venue = await setupVenue(suite.db);
  const upgradeStatus = vi.fn(async () => ({
    result: {
      attemptId: "attempt-1",
      finishedAt: "2026-11-21T03:10:00.000Z",
      fromVersion: "1.2.2",
      toVersion: "1.2.3",
      status: "rolled-back" as const,
    },
    waiting: { version: "1.2.4", since: "2026-11-01T02:30:00.000Z", reason: "space" as const },
  }));
  const start = (env: Record<string, string>) =>
    startServer(env, env, {
      boxHost: { ...synchronisedBoxHost(), upgradeStatus },
      builtRelease: { bundled: true, version: "1.2.2" },
    });
  const options = {
    db: suite.db,
    nodeId: venue.cfg.nodeId,
    scratchPrefix: "waitron-boot-upgrade-",
    start,
    httpPort,
  };
  await withTradingBootServer(options, async (base) => {
    const upgradeAlerts = async (cookie: string) => {
      const response = await fetch(`${base}/management-api/alerts`, {
        headers: { cookie },
      });
      expect(response.status).toBe(200);
      const { alerts } = (await response.json()) as { alerts: Alert[] };
      return alerts
        .filter((alert) => alert.code.startsWith("upgrade."))
        .map(({ code, area, params }) => ({ code, area, params }));
    };
    expect(await upgradeAlerts(venue.managerCookie)).toEqual([
      {
        code: "upgrade.failed",
        area: "box",
        params: { toVersion: "1.2.3", runningVersion: "1.2.2" },
      },
      { code: "upgrade.waiting", area: "box", params: { reason: "space" } },
    ]);
    expect(await upgradeAlerts(venue.staffCookie)).toEqual([]);
    await upgradeAlerts(venue.managerCookie);
    expect(upgradeStatus).toHaveBeenCalledTimes(1);
  });
});
