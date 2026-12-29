import { expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { Alert } from "@waitron/module";
import { TESTED_SYSTEM_DATE } from "../../../scripts/box/system/tested-date.mjs";
import { boxHostRequests, type BoxHostRequests } from "./box-host-client.js";
import {
  ephemeralServerFixture,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { noBoxHostPath } from "./testing/fake-box-host.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { setupVenue } from "./testing/venue-fixtures.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { startServer, httpPort } = ephemeralServerFixture();
const migrations = migrationOptionsFor(manifestSets(), null);
const suite = useVenueDb({ migrations });

it("the running server offers a system update, alerts about it and prepares it", async () => {
  const venue = await setupVenue(suite.db);
  const system = { date: "2026-01-31", wentBack: false, step: null, reason: null };
  const systemRead = vi.fn<NonNullable<BoxHostRequests["systemRead"]>>(async () => ({
    available: true,
    ...system,
    state: "updated",
    target: "2026-01-31",
    at: "2026-02-01T10:00:00.000Z",
  }));
  const systemPrepare = vi.fn<NonNullable<BoxHostRequests["systemPrepare"]>>(async () => ({
    available: true,
  }));
  const start = (env: Record<string, string>) =>
    startServer(env, env, {
      boxHost: {
        ...synchronisedBoxHost(),
        upgradeStatus: async () => ({
          result: {
            attemptId: "attempt-1",
            finishedAt: "2026-02-02T03:10:00.000Z",
            fromVersion: "1.2.1",
            toVersion: "1.2.2",
            status: "upgraded",
          },
          waiting: null,
        }),
      },
      boxHostRequests: {
        ...boxHostRequests({ socketPath: noBoxHostPath() }),
        systemRead,
        systemPrepare,
      },
      builtRelease: { bundled: true, version: "1.2.2" },
    });
  const options = {
    db: suite.db,
    nodeId: venue.cfg.nodeId,
    scratchPrefix: "waitron-boot-system-",
    start,
    httpPort,
  };
  await withTradingBootServer(options, async (base) => {
    const read = async (path: string, cookie: string) =>
      (await fetch(`${base}${path}`, { headers: { cookie } })).json() as Promise<{
        system?: unknown;
        alerts: Alert[];
      }>;
    const alerts = async (cookie: string) =>
      (await read("/management-api/alerts", cookie)).alerts
        .filter((alert) => alert.code.startsWith("upgrade."))
        .map(({ code, area, since }) => ({ code, area, since }));
    expect((await read("/api/box/health", venue.managerCookie)).system).toEqual({
      state: "available",
      date: TESTED_SYSTEM_DATE,
    });
    expect(await alerts(venue.managerCookie)).toEqual([
      { code: "upgrade.system_waiting", area: "box", since: "2026-02-02T03:10:00.000Z" },
    ]);
    expect(await alerts(venue.staffCookie)).toEqual([]);
    const prepared = await fetch(`${base}/api/box/system/prepare`, {
      method: "POST",
      headers: { cookie: venue.managerCookie },
    });
    expect({ status: prepared.status, body: await prepared.json() }).toEqual({
      status: 200,
      body: {},
    });
    expect(systemPrepare.mock.calls[0]![0]).toEqual({ date: TESTED_SYSTEM_DATE });
  });
});
