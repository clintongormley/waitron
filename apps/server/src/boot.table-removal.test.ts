import { bookingSlot } from "@waitron/bookings/testing/booking-slot.js";
import { seedModuleSettings } from "../test/module-settings.js";
import { mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { bookings } from "@waitron/bookings";
import { diningTables, floorResetTables, stampDeployment, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { persons, startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createDepartment, createServiceZone } from "@waitron/venue-service";
import type { StartedServer } from "./boot.js";
import { ALL_MODULES } from "./modules.js";
import { readLayout, saveLayout } from "./floor-plan.js";
import { resetZone } from "./floor-today-store.js";
import { createClockVenue } from "./testing/clock-venue.js";
import { defaultLayout } from "./testing/floor-sets.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { copyMigrationsRoot, awaitListening } from "./testing/boot-harness.js";
import { freePorts } from "./testing/free-ports.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { beforeServerStarts, startServer, httpPort } = ephemeralServerFixture();

for (const [mode, status] of [
  ["enabled", "cancelled"],
  ["disabled", "cancelled"],
  ["never installed", "cancelled"],
  ["disabled", "booked"],
] as const) {
  describe(`table removal through trading boot, bookings ${mode}, ${status}`, () => {
    const retained = status === "booked";
    const installed = mode !== "never installed";
    const omitted = new Set(["fiscal-none", ...(installed ? [] : ["bookings"])]);
    const modules = ALL_MODULES.filter((module) => !omitted.has(module.name));
    const suite = useVenueDb({
      migrations: migrationOptionsFor(
        manifestSets().filter((set) => !omitted.has(set.name)),
        null,
      ),
    });

    it(
      retained
        ? "keeps a future booking linked and refuses management deletion with bookings switched off"
        : "removes the dropped table and its waiting reset without losing the recorded booking label",
      async () => {
        beforeServerStarts();
        const now = new Date();
        const venue = await createClockVenue(suite.db, () => now, modules);
        const fixture = await withTransaction(suite.db, async (tx) => {
          const department = await createDepartment(tx, {
            name: "Dining room",
          });
          const zone = await createServiceZone(tx, {
            name: "Terrace",
            departmentId: department.id,
          });
          const layout = await defaultLayout(tx, zone.id);
          await saveLayout(
            tx,
            [],
            layout,
            {
              revision: 0,
              tables: [
                {
                  key: "a",
                  label: "Old terrace table",
                  seats: 4,
                  fixed: false,
                  placement: null,
                  partKeys: [],
                },
              ],
            },
            now,
          );
          const plan = await readLayout(tx, layout);
          const tableId = plan.tables[0]!.liveTableId!;
          await resetZone(tx, [], zone.id, now, "due");
          let bookingId: string | undefined;
          if (installed) {
            const [booking] = await tx
              .insert(bookings)
              .values({
                tableId,
                ...(await bookingSlot(tx, "2099-01-01", "20:00")),
                partySize: 2,
                contactName: "Ann",
                createdBy: venue.personId,
                status,
              })
              .returning({ id: bookings.id });
            bookingId = booking!.id;
          }
          await saveLayout(tx, [], layout, { revision: 1, tables: [] }, now);
          if (!installed) {
            await tx
              .update(floorResetTables)
              .set({ remove: true, pending: true })
              .where(eq(floorResetTables.tableId, tableId));
          }
          if (installed) {
            await resetZone(tx, [], zone.id, now, "due");
            expect(
              await tx
                .select({ id: diningTables.id })
                .from(diningTables)
                .where(eq(diningTables.id, tableId)),
            ).toEqual([{ id: tableId }]);
            expect(
              await tx
                .select({ remove: floorResetTables.remove, pending: floorResetTables.pending })
                .from(floorResetTables)
                .where(eq(floorResetTables.tableId, tableId)),
            ).toEqual([{ remove: true, pending: true }]);
          }
          let managementToken: string | undefined;
          if (retained) {
            const [admin] = await tx
              .select({ id: persons.id })
              .from(persons)
              .where(eq(persons.email, "owner@example.test"));
            managementToken = (
              await startManagementSession(tx, { method: "password", personId: admin!.id })
            ).token;
          }
          return { tableId, bookingId, zoneId: zone.id, managementToken };
        });
        await stampDeployment(suite.db, "preproduction");
        const scratch = await mkdtemp(join(tmpdir(), "waitron-table-removal-"));
        let server: StartedServer | undefined;
        try {
          await copyMigrationsRoot(join(scratch, "migrations"));
          await seedModuleSettings(suite.db, {
            "fiscal-none": false,
            bookings: mode === "enabled",
          });
          const database = suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file;
          const [port] = await freePorts(1);
          const serverEnv = {
            WAITRON_HTTP_LANDING_PORT: "0",
            WAITRON_HTTP_PORT: String(port),
            WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
            WAITRON_CREDENTIALS_KEY_VERSION: "1",
            WAITRON_STATE_DIR: scratch,
            WAITRON_VENUE_DIR: dirname(database),
            WAITRON_NODE_ID: venue.cfg.nodeId,
            WAITRON_MIGRATIONS_DIR: join(scratch, "migrations"),
            WAITRON_ENV: "preproduction",
          };
          server = await startServer(serverEnv);
          await awaitListening(httpPort());
          for (let pass = 0; pass < 3; pass += 1) {
            const response = await fetch(`http://127.0.0.1:${httpPort()}/api/tables/state`, {
              headers: { cookie: venue.cookie },
            });
            expect(response.status, await response.clone().text()).toBe(200);
            expect((await response.json()) as { id: string }[]).not.toEqual(
              expect.arrayContaining([expect.objectContaining({ id: fixture.tableId })]),
            );
            expect(
              await suite.db
                .select({ id: diningTables.id })
                .from(diningTables)
                .where(eq(diningTables.id, fixture.tableId)),
            ).toEqual(retained ? [{ id: fixture.tableId }] : []);
            expect(
              await suite.db
                .select({ remove: floorResetTables.remove, pending: floorResetTables.pending })
                .from(floorResetTables)
                .where(eq(floorResetTables.tableId, fixture.tableId)),
            ).toEqual(retained ? [{ remove: true, pending: true }] : []);
          }
          if (fixture.bookingId !== undefined) {
            expect(
              await suite.db
                .select({
                  tableId: bookings.tableId,
                  tableLabel: bookings.tableLabel,
                  status: bookings.status,
                  contactName: bookings.contactName,
                })
                .from(bookings)
                .where(eq(bookings.id, fixture.bookingId)),
            ).toEqual([
              {
                tableId: retained ? fixture.tableId : null,
                tableLabel: retained ? null : "Old terrace table",
                status,
                contactName: "Ann",
              },
            ]);
          } else {
            expect(
              suite.db.all(
                sql`select name from sqlite_master where type = 'table' and name = 'bookings'`,
              ),
            ).toEqual([]);
          }
          if (fixture.managementToken !== undefined) {
            const impact = await fetch(
              `http://127.0.0.1:${httpPort()}/management-api/zones/${fixture.zoneId}/delete-impact`,
              { headers: { cookie: `${MANAGEMENT_COOKIE}=${fixture.managementToken}` } },
            );
            expect(impact.status, await impact.clone().text()).toBe(200);
            expect(await impact.json()).toMatchObject({
              refusals: [
                {
                  code: "table.booked",
                  params: { tableId: fixture.tableId, date: "2099-01-01", time: "20:00" },
                },
              ],
            });
            for (const enabled of [true, false, true]) {
              const headers = {
                cookie: `${MANAGEMENT_COOKIE}=${fixture.managementToken}`,
                "Content-Type": "application/json",
              };
              const menu = await fetch(`http://127.0.0.1:${httpPort()}/management-api/modules`, {
                headers,
              });
              expect(menu.status).toBe(200);
              const row = ((await menu.json()) as { id: string; revision: number }[]).find(
                (row) => row.id === "bookings",
              )!;
              const saved = await fetch(
                `http://127.0.0.1:${httpPort()}/management-api/modules/bookings/state`,
                {
                  method: "PUT",
                  headers,
                  body: JSON.stringify({ enabled, revision: row.revision }),
                },
              );
              expect(saved.status, await saved.clone().text()).toBe(200);
              expect(await saved.json()).toMatchObject({ enabled, applied: !enabled });
              await server.close();
              beforeServerStarts();
              server = await startServer(serverEnv);
              await awaitListening(httpPort());
              const response = await fetch(
                `http://127.0.0.1:${httpPort()}/management-api/bookings?date=2099-01-01`,
                { headers },
              );
              expect(response.status, await response.clone().text()).toBe(enabled ? 200 : 404);
              expect(
                await suite.db
                  .select({ id: bookings.id, status: bookings.status })
                  .from(bookings)
                  .where(eq(bookings.id, fixture.bookingId!)),
              ).toEqual([{ id: fixture.bookingId, status: "booked" }]);
            }
          }
        } finally {
          await server?.close();
          await rm(scratch, { recursive: true, force: true });
        }
      },
    );
  });
}
