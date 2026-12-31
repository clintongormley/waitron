import { expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { Alert } from "@waitron/module";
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

vi.mock("../../../scripts/box/system/tested-date.mjs", () => ({
  TESTED_SYSTEM_DATE: "2026-02-01",
}));

vi.mock("./spare-follow.js", async (original) => {
  const real = await original<typeof import("./spare-follow.js")>();
  const upgrade = async () => ({
    version: "1.2.2",
    finished: true,
    result: null,
    system: "2026-01-31",
  });
  return {
    ...real,
    startSpareFollow: (...args: Parameters<typeof real.startSpareFollow>) => ({
      ...real.startSpareFollow(...args),
      upgrade,
    }),
  };
});

const { startServer, httpPort } = ephemeralServerFixture();
const migrations = migrationOptionsFor(manifestSets(), null);
const suite = useVenueDb({ migrations });

it("the running server offers a system update, alerts about it and prepares it", async () => {
  const venue = await setupVenue(suite.db);
  const systemRead: BoxHostRequests["systemRead"] = async () => ({
    available: true,
    date: "2026-01-31",
    state: "idle",
    step: null,
    target: null,
    reason: null,
    wentBack: false,
    at: null,
  });
  const systemPrepare = vi.fn(async () => ({ available: true }) as const);
  const start = (env: Record<string, string>) =>
    startServer(env, env, {
      boxHost: {
        ...synchronisedBoxHost(),
        upgradeStatus: async () => ({
          result: {
            attemptId: "attempt-1",
            // A recent Waitron upgrade does not postpone the alert.
            finishedAt: new Date().toISOString(),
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
  const { nodeId } = venue.cfg;
  const options = { db: suite.db, nodeId, scratchPrefix: "waitron-boot-system-", start, httpPort };
  await withTradingBootServer(options, async (base) => {
    const send = async (path: string, method = "GET") => {
      const headers = { cookie: venue.managerCookie };
      return (await fetch(`${base}${path}`, { method, headers })).json();
    };
    expect(await send("/api/box/health")).toMatchObject({
      system: { state: "available", date: "2026-02-01" },
    });
    const { alerts } = (await send("/management-api/alerts")) as { alerts: Alert[] };
    expect(alerts.filter(({ code }) => code.startsWith("upgrade."))).toMatchObject([
      { code: "upgrade.system_waiting", area: "box", since: null },
    ]);
    // As soon as the box has started.
    expect(alerts.filter(({ code }) => code.startsWith("spare."))).toMatchObject([
      { code: "spare.system_behind", area: "box", since: null },
    ]);
    expect(await send("/api/box/system/prepare", "POST")).toEqual({});
    expect(systemPrepare).toHaveBeenCalledWith(
      { date: "2026-02-01" },
      expect.objectContaining({ source: "person" }),
    );
  });
});
