import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { openFreshManagementSession } from "@waitron/identity/test/fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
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

it.each([true, false])(
  "safe mode belongs to this box (%s) and leaves saved modules on",
  async (own) => {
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
          file = join(env.WAITRON_STATE_DIR!, "safe-mode.json");
          await writeFile(file, marker);
          return startServer(env, env, { restart });
        },
      },
      async (base) => {
        const session = await fetch(base + "/management-api/session/me", {
          headers: { cookie: MANAGEMENT_COOKIE + "=" + token },
        });
        expect(session.status).toBe(200);
        expect(((await session.json()) as { safeMode?: boolean }).safeMode).toBe(own || undefined);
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
        expect
          .soft(await response.json())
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
          const manager = await openFreshManagementSession(suite.db, "manager");
          expect((await end(manager.token)).status).toBe(403);
          expect(await readFile(file, "utf8")).toBe(marker);
          expect(restart).not.toHaveBeenCalled();
          expect((await end(token)).status).toBe(202);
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
