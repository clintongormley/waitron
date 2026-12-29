import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { drain } from "@waitron/fiscal-verifactu";
import { expectRepeatedSales } from "@waitron/fiscal-verifactu/test/repeated-sales.js";
import { openFreshManagementSession } from "@waitron/identity/test/fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { randomUUID } from "node:crypto";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { expect, it, vi } from "vitest";
import { decodeConfigurationBundle } from "./configuration-transfer.js";
import { BOOKINGS_CUSTOMERS } from "@waitron/bookings";
import { afterFailure, readRecoveryState } from "./recovery-state.js";
import * as alerts from "./alert-sources.js";
import * as menuAlerts from "./customer-menu-alert.js";
import * as copies from "./customer-copy-api.js";
import * as cloud from "./cloud-client.js";
import * as menu from "./customer-menu-public-view.js";
import { ALL_MODULES } from "./modules.js";
import { provisionBillVenue } from "./testing/bill-venue.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import {
  ephemeralServerFixture,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import { seedSessionDevice } from "./testing/session-device.js";
import { setupVenue } from "./testing/venue-fixtures.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { startServer, httpPort } = ephemeralServerFixture();
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it.each([true, false, "damaged"] as const)(
  "safe mode belongs to this box (%s) and leaves saved modules on",
  async (saved) => {
    using backups = vi.spyOn(alerts, "backupAlertSource");
    using online = vi.spyOn(menuAlerts, "createCustomerMenuAlert");
    using copy = vi.spyOn(copies, "mountCustomerCopyApi");
    const own = saved === true;
    const { cfg } = await setupVenue(suite.db);
    const { token } = await openFreshManagementSession(suite.db, "admin");
    const cookie = await deviceCookieForTest(suite.db, await seedSessionDevice(suite.db));
    const marker = JSON.stringify({
      nodeId: own ? cfg.nodeId : randomUUID(),
      startedAt: new Date().toISOString(),
    });
    const restart = vi.fn();
    let file: string;
    await withTradingBootServer(
      {
        db: suite.db,
        nodeId: cfg.nodeId,
        scratchPrefix: "boot-safe-mode-",
        httpPort,
        start: async (env) => {
          env.WAITRON_ONBOARDING_INTENT = "prepare";
          file = join(env.WAITRON_STATE_DIR!, "safe-mode.json");
          await writeFile(file, saved === "damaged" ? "{" : marker);
          return startServer(env, env, { restart });
        },
      },
      async (base) => {
        expect.soft(backups.mock.calls[0]?.[0].safeMode).toBe(own);
        expect.soft(online.mock.calls[0]?.[0].safeMode).toBe(own);
        expect(copy.mock.calls[0]?.[1].customerBookings).toBe(BOOKINGS_CUSTOMERS);
        const session = await fetch(base + "/management-api/session/me", {
          headers: { cookie: MANAGEMENT_COOKIE + "=" + token },
        });
        expect(session.status).toBe(200);
        const me = (await session.json()) as { safeMode?: boolean; stoppedModules?: string[] };
        expect(me.safeMode).toBe(own || undefined);
        expect.soft(me.stoppedModules?.sort()).toEqual(own ? ["bookings", "payments"] : undefined);
        const equipment = await fetch(base + "/api/device/equipment", { headers: { cookie } });
        expect(equipment.status).toBe(200);
        const { notices } = (await equipment.json()) as { notices: { code: string }[] };
        expect(notices.filter((n) => n.code === "box.safe_mode")).toEqual(
          own
            ? [
                {
                  owner: "box-mode",
                  key: "box.safe_mode",
                  code: "box.safe_mode",
                  severity: "warning",
                  params: {},
                },
              ]
            : [],
        );
        const response = await fetch(base + "/management-api/modules", {
          headers: { cookie: MANAGEMENT_COOKIE + "=" + token },
        });
        expect(response.status).toBe(200);
        const rows = await response.json();
        expect
          .soft(rows)
          .toContainEqual(expect.objectContaining({ category: "card-provider", enabled: true }));
        expect
          .soft(rows)
          .toEqual(
            expect.arrayContaining(
              ["bookings", "payments"].map((id) =>
                expect.objectContaining({ id, enabled: true, applied: !own }),
              ),
            ),
          );
        const bookings = await fetch(base + "/management-api/bookings?date=2026-12-29", {
          headers: { cookie: MANAGEMENT_COOKIE + "=" + token },
        });
        expect.soft(bookings.status).toBe(own ? 404 : 200);
        const end = (session: string) =>
          fetch(base + "/api/box/end-safe-mode", {
            method: "POST",
            headers: { cookie: MANAGEMENT_COOKIE + "=" + session, origin: base },
          });
        if (own) {
          const passphrase = "a strong passphrase";
          const exported = await fetch(base + "/management-api/configuration-export", {
            method: "POST",
            headers: {
              cookie: MANAGEMENT_COOKIE + "=" + token,
              origin: base,
              "content-type": "application/json",
            },
            body: JSON.stringify({ passphrase }),
          });
          expect(exported.status).toBe(200);
          const bundle = decodeConfigurationBundle(
            new Uint8Array(await exported.arrayBuffer()),
            passphrase,
          );
          expect(Object.keys(bundle.modules)).toEqual(
            expect.arrayContaining(["bookings", "payments"]),
          );
          const manager = await openFreshManagementSession(suite.db, "manager");
          expect((await end(manager.token)).status).toBe(403);
          expect(await readFile(file, "utf8")).toBe(marker);
          expect(restart).not.toHaveBeenCalled();
          expect((await readRecoveryState(dirname(file))).triedAgain).toBeUndefined();
          expect((await end(token)).status).toBe(202);
          const failure = afterFailure(
            await readRecoveryState(dirname(file)),
            "unknown",
            new Date(),
          );
          expect(failure.level).toBe("recovery");
          expect(failure.triedSafeMode).toBeUndefined();
          expect(restart).toHaveBeenCalledExactlyOnceWith("restart");
        } else {
          expect((await end(token)).status).toBe(404);
          expect(restart).not.toHaveBeenCalled();
        }
        await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" });
      },
    );
  },
);

it("keeps one cash sale series and chain through startup faults in ordering, bookings and Cloud", async () => {
  const db = suite.db;
  const {
    cfg: { nodeId },
    cookie,
    offerFor,
  } = await provisionBillVenue(db, { printReceipts: true });
  const sell = async (base: string, safe: boolean) => {
    const equipment = await fetch(base + "/api/device/equipment", { headers: { cookie } });
    expect(equipment.status).toBe(200);
    const { notices } = (await equipment.json()) as { notices: { code: string }[] };
    expect(notices.some((n) => n.code === "box.safe_mode")).toBe(safe);
    const id = randomUUID();
    const response = await fetch(base + "/api/working-orders/" + id + "/payments", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        dining: "eat_in",
        submissionId: id,
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "3.00",
        basket: { lines: [{ menuItemId: offerFor("Small beer"), quantity: "1" }] },
      }),
    });
    expect(response.status, await response.text()).toBe(200);
  };
  await withTradingBootServer(
    {
      db,
      nodeId,
      scratchPrefix: "safe-sales-",
      httpPort,
      start: async (env) => {
        const file = join(env.WAITRON_STATE_DIR!, "safe-mode.json");
        const boot = () => startServer(env, env, { boxHost: synchronisedBoxHost() });
        const sellOnce = async (server: Awaited<ReturnType<typeof boot>>, safe: boolean) => {
          try {
            await sell("http://127.0.0.1:" + httpPort(), safe);
          } finally {
            await server.close();
          }
        };
        await sellOnce(await boot(), false);
        const bookings = ALL_MODULES.find((m) => m.name === "bookings")!.routes!;
        const fail = (part: string) => () => {
          throw new Error(part);
        };
        const broken = {
          ...env,
          WAITRON_CLOUD_ORIGIN: "https://cloud.example.test",
          WAITRON_CUSTOMER_MENU_APP_DIR: env.WAITRON_STATE_DIR!,
          WAITRON_CUSTOMER_MENU_SOCKET: join(env.WAITRON_STATE_DIR!, "customer.sock"),
        };
        const restart = () => startServer(broken, broken, { boxHost: synchronisedBoxHost() });
        {
          using orders = vi.spyOn(menu, "createPublicMenuView");
          using routes = vi.spyOn(bookings, "mount");
          using connection = vi.spyOn(cloud, "createCloudConnection");
          orders.mockImplementation(fail("ordering"));
          await expect(restart()).rejects.toThrow("ordering");
          routes.mockImplementation(fail("bookings"));
          await expect(restart()).rejects.toThrow("bookings");
          connection.mockImplementation(fail("Cloud"));
          await expect(restart()).rejects.toThrow("Cloud");
          await writeFile(file, JSON.stringify({ nodeId }));
          await sellOnce(await restart(), true);
          await sellOnce(await restart(), true);
        }
        await unlink(file);
        return boot();
      },
    },
    (base) => sell(base, false),
  );
  expectRepeatedSales(db, 4);
  const now = new Date();
  const client = createFakeAeat({ serverNow: now }).client();
  const result = await drain(
    { db, environment: "preproduction", resolveClient: async () => client, skipRetryMs: 300_000 },
    now,
  );
  expect(result.recordsAccepted).toBe(4);
}, 60_000);
