import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stampDeployment } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { expect, it, vi } from "vitest";
import * as cloudClient from "./cloud-client.js";
import { copyMigrationsRoot, tradingBootEnv } from "./testing/boot-trading-fixture.js";
import {
  ephemeralServerFixture,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { freePorts } from "./testing/free-ports.js";
import { setupVenue } from "./testing/venue-fixtures.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { startServer, httpPort } = ephemeralServerFixture();
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

const CLOUD = {
  WAITRON_CLOUD_ORIGIN: "https://cloud.example.test",
  WAITRON_DEMO_CLOUD_SIGN_IN: "enabled",
  WAITRON_MANAGEMENT_RP_ID: "dashboard.example.com",
  WAITRON_MANAGEMENT_ORIGIN: "https://dashboard.example.com",
};

it.each(["demo", "prepare"] as const)(
  "a box whose settings file names no mode starts in the %s its database records",
  async (practice) => {
    const venue = await setupVenue(suite.db);
    await stampDeployment(suite.db, "preproduction", practice);
    const connect = vi.spyOn(cloudClient, "createCloudConnection");
    try {
      await withTradingBootServer(
        {
          db: suite.db,
          nodeId: venue.cfg.nodeId,
          scratchPrefix: "waitron-boot-practice-",
          start: (env) => startServer({ ...env, ...CLOUD }),
          httpPort,
        },
        async (base) => {
          const read = await fetch(`${base}/management-api/locales`);
          expect(await read.json()).toMatchObject({ onboardingIntent: practice });
          const signIn = connect.mock.calls[0]![0].signIn;
          expect({ demo: signIn?.demo, prepare: signIn?.prepare }).toEqual({
            demo: practice === "demo",
            prepare: practice === "prepare",
          });
        },
      );
    } finally {
      connect.mockRestore();
    }
  },
);

it("a box whose settings file and database name different modes refuses to start", async () => {
  const venue = await setupVenue(suite.db);
  await stampDeployment(suite.db, "preproduction", "prepare");
  await expect(
    withTradingBootServer(
      {
        db: suite.db,
        nodeId: venue.cfg.nodeId,
        scratchPrefix: "waitron-boot-practice-",
        start: (env) => startServer({ ...env, WAITRON_ONBOARDING_INTENT: "demo" }),
        httpPort,
      },
      async () => {},
    ),
  ).rejects.toMatchObject({
    code: "server.config_invalid",
    params: { variable: "WAITRON_ONBOARDING_INTENT", reason: "intent_database_mismatch" },
  });
});

it("a box that is not set up takes no mode from a Demo setup that failed half way", async () => {
  await stampDeployment(suite.db, "preproduction", "demo");
  const connect = vi.spyOn(cloudClient, "createCloudConnection");
  const scratch = await mkdtemp(join(tmpdir(), "waitron-boot-practice-"));
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    const migrationsRoot = join(scratch, "migrations");
    await copyMigrationsRoot(migrationsRoot);
    const [port] = await freePorts(1);
    const env: Record<string, string> = {
      ...tradingBootEnv(suite.db, scratch, "", migrationsRoot),
      ...CLOUD,
      WAITRON_HTTP_PORT: String(port),
    };
    delete env.WAITRON_NODE_ID;
    server = await startServer(env);
    expect(connect.mock.calls[0]![0].signIn).toMatchObject({ demo: false, prepare: false });
  } finally {
    await server?.close();
    connect.mockRestore();
    await rm(scratch, { recursive: true, force: true });
  }
});
