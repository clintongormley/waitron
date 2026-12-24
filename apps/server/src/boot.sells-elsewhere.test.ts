import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveCloudVenueId, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { expect, it, vi } from "vitest";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { seedModuleSettings } from "../test/module-settings.js";
import * as cloudClient from "./cloud-client.js";
import { DEV_DEVICE_HEADER } from "./device-session.js";
import { copyMigrationsRoot, tradingBootEnv } from "./testing/boot-trading-fixture.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { freePorts } from "./testing/free-ports.js";
import { seedSessionDevice } from "./testing/session-device.js";
import { setupVenue } from "./testing/venue-fixtures.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { startServer, httpPort } = ephemeralServerFixture();
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("a box started after the live box replaced it tells its tills", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "waitron-boot-elsewhere-"));
  const cloud = await installationFixture();
  const origin = vi.spyOn(cloudClient, "loadCloudOrigin").mockReturnValue(cloud.options.origin);
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    const venue = await setupVenue(suite.db);
    const deviceId = await seedSessionDevice(suite.db);
    cloud.replaceByLiveBox();
    await cloud.client.refresh();
    await withTransaction(suite.db, (tx) => saveCloudVenueId(tx, cloud.venueId));
    await mkdir(join(scratch, "cloud"));
    await copyFile(
      join(cloud.stateDir, "cloud/connection.json"),
      join(scratch, "cloud/connection.json"),
    );
    const migrationsRoot = join(scratch, "migrations");
    await copyMigrationsRoot(migrationsRoot);
    await seedModuleSettings(suite.db, { "fiscal-none": false });
    const [port] = await freePorts(1);
    const env = {
      ...tradingBootEnv(suite.db, scratch, venue.cfg.nodeId, migrationsRoot),
      WAITRON_HTTP_PORT: String(port),
      WAITRON_CLOUD_ORIGIN: cloud.options.origin,
      WAITRON_ENV: "dev",
    };
    server = await startServer(env, env);
    const response = await fetch(`http://127.0.0.1:${httpPort()}/api/device/equipment`, {
      headers: { [DEV_DEVICE_HEADER]: deviceId },
    });
    expect(response.status).toBe(200);
    const read = (await response.json()) as {
      notices: { code: string }[];
      noticesUnavailable: string[];
    };
    expect(read.noticesUnavailable).toEqual([]);
    expect(
      read.notices.map(({ code }) => code).filter((code) => code.startsWith("venue.")),
    ).toEqual(["venue.sells_elsewhere"]);
  } finally {
    await server?.close();
    origin.mockRestore();
    await cloud.close();
    await rm(scratch, { recursive: true, force: true });
  }
});
