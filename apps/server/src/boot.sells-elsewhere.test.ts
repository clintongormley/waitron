import { copyFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveCloudVenueId, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { expect, it, vi } from "vitest";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { seedModuleSettings } from "../test/module-settings.js";
import * as membership from "./node-membership-api.js";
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

it.each(["normal", "safe", "later", "takeover"])("practice box replacement (%s)", async (mode) => {
  const scratch = await mkdtemp(join(tmpdir(), "waitron-boot-elsewhere-"));
  const cloud = await installationFixture(undefined, { startupRenewal: true });
  const apply = vi.spyOn(membership, "applyCloudEmergencyChart");
  const origin = vi.spyOn(cloudClient, "loadCloudOrigin").mockReturnValue(cloud.options.origin);
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    const venue = await setupVenue(suite.db);
    const deviceId = await seedSessionDevice(suite.db);
    if (mode === "takeover") cloud.revoke("practice chart");
    else {
      cloud.replaceByLiveBox();
      if (mode !== "later") await cloud.client.refresh();
    }
    if (mode !== "normal")
      await writeFile(
        join(scratch, "safe-mode.json"),
        JSON.stringify({ nodeId: venue.cfg.nodeId }),
      );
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
    if (mode === "takeover") {
      await vi.waitFor(
        () =>
          expect(apply).toHaveBeenCalledWith(
            expect.anything(),
            "practice chart",
            expect.any(Function),
          ),
        { timeout: 3000 },
      );
      return;
    }
    await vi.waitFor(
      async () => {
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
      },
      { timeout: 3000 },
    );
  } finally {
    await server?.close();
    apply.mockRestore();
    origin.mockRestore();
    await cloud.close();
    await rm(scratch, { recursive: true, force: true });
  }
});
