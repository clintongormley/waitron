import { unusedBookingAdvances } from "@waitron/module/src/testing/booking-advances.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import type { TradingContext } from "./trading-context.js";
import { createZone } from "./testing/service-zone.js";
import {
  VENUE_SERVICE_ROUTES,
  addFloorPlanSet,
  createDepartment,
  createServiceZone,
  menuPeriods,
  readBusinessDayScheduleRevision,
  replaceMenuWeek,
  replaceZoneClosedWeek,
} from "@waitron/venue-service";

import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { diningTables, floorZones, tableTypes, withTransaction } from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedBusinessDay, seedNode, seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { hashPin, registerModulePermissions, startManagementSession } from "@waitron/identity";
import { BOOKINGS_PERMISSIONS, BOOKINGS_ROUTES, bookings, bookingTables } from "@waitron/bookings";
import { jobOrigin, nodeId as brandNodeId } from "@waitron/shared";
import { MANAGEMENT_COOKIE, type Logger } from "@waitron/server-kit";
import { setNeedsClearingInEveryDepartment } from "./testing/needs-clearing.js";
import type { ModuleRouteContext } from "@waitron/module";
import { createTable } from "./testing/live-table.js";
import { finishTable, moduleCoreServices, seatTable } from "./testing/party-close-fixture.js";
import { markTableCleared } from "./party-close.js";
import { ALL_MODULES, enabledTableRemovals } from "./modules.js";
import { readLayout, saveLayout, type ZonePlanSave } from "./floor-plan.js";
import { defaultLayout } from "./testing/floor-sets.js";
import { standardAndDinner } from "./testing/floor-today-venue.js";
import { ensureToday, resetZone } from "./floor-today-store.js";
import { takeOffToday } from "./floor-today-edits.js";
import "./errors.js";

// The `seatBooking ↔ seatTable` edge with the REAL `apps/server` `seatTable` — the one seam the
// bookings package's own route suite cannot pin, since a module cannot import apps/server and so its
// route tests bind a `fakeCore`. Here the generic mount receives the same `core` closure boot builds,
// and the seat route drives it end to end.
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let db: Database;
beforeAll(() => {
  db = suite.db;
});

// booking.manage is not in identity's static catalog: a manager holds it only once the module's
// permissions seat is folded into the ladder, which boot does via registerModulePermissions.
registerModulePermissions(BOOKINGS_PERMISSIONS);

const REMOVALS = enabledTableRemovals(ALL_MODULES);
const LOCALE = "es-ES";
const NOW = new Date("2026-08-20T12:00:00Z");
const noopLog: Logger = () => {};

interface Venue {
  tillCfg: TradingContext;
  ctx: ModuleRouteContext;
  managerId: string;
  managerCookie: string;
}

async function setupVenue(): Promise<Venue> {
  await seedVenue(db, {
    name: "Counter service",
    invoiceLocales: [LOCALE],
  });
  const nodeId = await seedNode(db);
  const tillCfg: TradingContext = {
    nodeId: brandNodeId(nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
  const manager = await withTransaction(db, async (tx) => {
    // Through the table definition: `persons.id` is a `$defaultFn` generator a raw insert never
    // reaches.
    const [p] = await seedPersons(tx, {
      displayName: "The Manager",
      pinHash: hashPin("1234"),
      role: "manager",
    });
    const session = await startManagementSession(tx, { method: "password", personId: p!.id });
    return { id: p!.id, sid: session.token };
  });
  const ctx: ModuleRouteContext = {
    db,
    cfg: {},
    // What boot wires (boot.ts): the module reaches the seat verb ONLY through this seat.
    core: {
      ...moduleCoreServices(tillCfg, enabledTableRemovals(ALL_MODULES), () => NOW),
      bookingAdvances: unusedBookingAdvances(),
    },
  };
  return {
    tillCfg,
    ctx,
    managerId: manager.id,
    managerCookie: `${MANAGEMENT_COOKIE}=${manager.sid}`,
  };
}

function mountApp(ctx: ModuleRouteContext): Hono {
  const app = new Hono();
  BOOKINGS_ROUTES.mount(app, ctx, noopLog);
  return app;
}

async function post(app: Hono, path: string, cookie: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { cookie };
  if (body !== undefined) headers["content-type"] = "application/json";
  return app.request(path, {
    method: "POST",
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

it("stores the department and two elapsed hours on both clock changes", async () => {
  const v = await setupVenue();
  await seedBusinessDay(db, { timeZone: "Europe/Madrid", dayCutover: "05:00:00" });
  const { departmentId } = await seedZone(db, { name: "Dining room" });
  const app = mountApp(v.ctx);
  const url = "/management-api/bookings";
  const created = await post(app, url, v.managerCookie, {
    bookingDate: "2026-03-29",
    bookingTime: "01:30",
    partySize: 2,
    contactName: "Lee",
  });
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const saved = async () =>
    (await db.execute(sql`select * from bookings where id = ${id}`)).rows[0];
  expect(await saved()).toMatchObject({
    department_id: departmentId,
    business_day: "2026-03-28",
    arrives_at: "2026-03-29T00:30:00.000Z",
    until_at: "2026-03-29T02:30:00.000Z",
  });
  const evening = await app.request(url + "?date=2026-03-28", {
    headers: { cookie: v.managerCookie },
  });
  expect(await evening.json()).toMatchObject([
    { id, diary: { timeZone: "Europe/Madrid" }, seatDay: { startAt: expect.any(String) } },
  ]);
  const calendar = await app.request(url + "?date=2026-03-29&calendar=true", {
    headers: { cookie: v.managerCookie },
  });
  expect(await calendar.json()).toMatchObject([{ id, businessDay: "2026-03-28" }]);
  const edited = await app.request(`${url}/${id}`, {
    method: "PATCH",
    headers: { cookie: v.managerCookie, "content-type": "application/json" },
    body: JSON.stringify({ bookingDate: "2026-10-25", bookingTime: "02:30" }),
  });
  expect(edited.status).toBe(204);
  expect(await saved()).toMatchObject({
    department_id: departmentId,
    business_day: "2026-10-24",
    arrives_at: "2026-10-25T00:30:00.000Z",
    until_at: "2026-10-25T02:30:00.000Z",
  });
});

it("rejects a skipped minute on creation and a date-only edit without a table", async () => {
  const v = await setupVenue();
  await seedBusinessDay(db, { timeZone: "Europe/Madrid" });
  await seedZone(db, { name: "Dining room" });
  const app = mountApp(v.ctx);
  const url = "/management-api/bookings";
  const draft = {
    bookingDate: "2027-03-28",
    bookingTime: "02:30",
    partySize: 2,
    contactName: "Lee",
  };
  const created = await post(app, url, v.managerCookie, { ...draft, bookingDate: "2027-03-27" });
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const edited = await app.request(`${url}/${id}`, {
    method: "PATCH",
    headers: { cookie: v.managerCookie, "content-type": "application/json" },
    body: JSON.stringify({ bookingDate: draft.bookingDate }),
  });
  for (const response of [edited, await post(app, url, v.managerCookie, draft)]) {
    expect.soft(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "booking.invalid", params: { field: "bookingTime" } },
    });
  }
});

it.each(["20:00", "13:30"])(
  "moves a booking at %s with the zone so staff can edit and seat it",
  async (bookingTime) => {
    const v = await setupVenue();
    const app = mountApp(v.ctx);
    VENUE_SERVICE_ROUTES.mount(app, v.ctx, noopLog);
    const { zoneId, tableId, destination } = await withTransaction(db, async (tx) => {
      const zone = await createZone(tx, { name: "Tables" });
      const table = await createTable(tx, { label: "7", zoneId: zone.id });
      const bar = await createDepartment(tx, { name: "Bar" });
      return { zoneId: zone.id, tableId: table.id, destination: bar.id };
    });
    const url = "/management-api/bookings";
    const reserve = async (bookingDate: string) => {
      const res = await post(app, url, v.managerCookie, {
        bookingDate,
        bookingTime,
        partySize: 2,
        contactName: "Lee",
        tableId,
      });
      expect(res.status).toBe(201);
      return ((await res.json()) as { id: string }).id;
    };
    const department = async (id: string) =>
      (await db.execute(sql`select department_id from bookings where id = ${id}`)).rows[0]!
        .department_id;
    const past = await reserve("2026-08-19");
    const id = await reserve("2026-08-20");
    const source = await department(id);
    const headers = { cookie: v.managerCookie, "content-type": "application/json" };
    const move = await app.request(`/management-api/venue-service/zones/${zoneId}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ departmentId: destination }),
    });
    expect(move.status).toBe(204);
    expect(await department(past)).toBe(source);
    const departmentId = await department(id);
    expect.soft(departmentId).toBe(destination);
    const edit = await app.request(`${url}/${id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ departmentId, tableId, notes: "Window" }),
    });
    const seat = await post(app, `${url}/${id}/seat`, v.managerCookie);
    expect.soft(edit.status, await edit.text()).toBe(204);
    expect(seat.status, await seat.text()).toBe(200);
  },
);

describe("bookings seat route → real seatTable", () => {
  it("opens a real working-order tab and seats the booking with its tab id", async () => {
    const v = await setupVenue();
    const app = mountApp(v.ctx);

    // A table to reserve, and a `booked` reservation on it (the seat reuses the booking's own table).
    const tableId = await withTransaction(db, async (tx: Transaction) => {
      const { id } = await createTable(tx, {
        label: "7",
        zoneId: (await createZone(tx, { name: "Tables" })).id,
      });
      return id;
    });
    const created = await post(app, "/management-api/bookings", v.managerCookie, {
      bookingDate: "2026-08-20",
      bookingTime: "20:00",
      partySize: 4,
      contactName: "Green",
      tableId,
    });
    expect(created.status).toBe(201);
    const bookingId = ((await created.json()) as { id: string }).id;

    const res = await post(app, `/management-api/bookings/${bookingId}/seat`, v.managerCookie);
    expect(res.status).toBe(200);
    const { tabId } = (await res.json()) as { tabId: string };
    expect(tabId).toMatch(/^[0-9a-f-]{36}$/);

    // The booking is seated with the REAL tab id, and that id names a real OPEN working_orders row.
    await withTransaction(db, async (tx) => {
      const booking = await tx.execute<{ status: string; tab_id: string | null }>(
        sql`select status, tab_id from bookings where id = ${bookingId}`,
      );
      expect(booking.rows[0]).toEqual({ status: "seated", tab_id: tabId });
      const order = await tx.execute<{ id: string; status: string }>(
        sql`select id, status from working_orders where id = ${tabId}`,
      );
      expect(order.rows[0]).toEqual({ id: tabId, status: "open" });
      // The party is seated as a party, opened by the manager who seated the booking, for its size.
      const party = await tx.execute<{ opened_by: string; guest_count: number; state: string }>(
        sql`select v.opened_by, v.guest_count, v.state from parties v
            join working_orders wo on wo.party_id = v.id where wo.id = ${tabId}`,
      );
      expect(party.rows).toEqual([{ opened_by: v.managerId, guest_count: 4, state: "open" }]);
    });
  });

  it("opens the booking's tab as the dashboard, at the booking's venue", async () => {
    const v = await setupVenue();
    const app = mountApp(v.ctx);
    const tableId = await withTransaction(db, async (tx: Transaction) => {
      const { id } = await createTable(tx, {
        label: "9",
        zoneId: (await createZone(tx, { name: "Tables" })).id,
      });
      return id;
    });
    const created = await post(app, "/management-api/bookings", v.managerCookie, {
      bookingDate: "2026-08-20",
      bookingTime: "20:30",
      partySize: 2,
      contactName: "Ruiz",
      tableId,
    });
    expect(created.status).toBe(201);
    const bookingId = ((await created.json()) as { id: string }).id;

    const res = await post(app, `/management-api/bookings/${bookingId}/seat`, v.managerCookie);
    expect(res.status).toBe(200);
    const { tabId } = (await res.json()) as { tabId: string };

    const order = await db.execute<{
      source: string;
      device_id: string | null;
    }>(
      sql`select wo.source, wo.device_id
            from working_orders wo join bookings b on b.tab_id = wo.id
           where wo.id = ${tabId}`,
    );
    expect(order.rows).toEqual([
      {
        source: "dashboard",
        device_id: null,
      },
    ]);
  });

  it("refuses seating a booking at a table that needs clearing with 409 table.needs_clearing", async () => {
    const v = await setupVenue();
    const app = mountApp(v.ctx);
    const tableId = await withTransaction(db, async (tx: Transaction) => {
      const { id } = await createTable(tx, {
        label: "8",
        zoneId: (await createZone(tx, { name: "Tables" })).id,
      });
      await setNeedsClearingInEveryDepartment(tx, true);
      const seated = await seatTable(
        tx,
        { ...v.tillCfg, origin: jobOrigin("dashboard") },
        {
          tableId: id,
          guestCount: 2,
          operatorId: v.managerId,
        },
      );
      await finishTable(tx, {
        partyId: seated.partyId,
        expectedPartyRevision: seated.revision,
        operatorId: v.managerId,
      });
      return id;
    });
    const created = await post(app, "/management-api/bookings", v.managerCookie, {
      bookingDate: "2026-08-20",
      bookingTime: "21:00",
      partySize: 2,
      contactName: "Lewis",
      tableId,
    });
    expect(created.status).toBe(201);
    const bookingId = ((await created.json()) as { id: string }).id;

    const res = await post(app, `/management-api/bookings/${bookingId}/seat`, v.managerCookie);

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: { code: "table.needs_clearing", params: { tableId } },
    });
    await withTransaction(db, async (tx) => {
      const booking = await tx.execute<{ status: string; tab_id: string | null }>(
        sql`select status, tab_id from bookings where id = ${bookingId}`,
      );
      expect(booking.rows[0]).toEqual({ status: "booked", tab_id: null });
      const open = await tx.execute<{ n: number }>(
        sql`select count(*) as n from parties where state = 'open'`,
      );
      expect(open.rows[0]!.n).toBe(0);
      const table = await tx.execute<{ needs_clearing_since: string | null }>(
        sql`select needs_clearing_since from dining_tables where id = ${tableId}`,
      );
      expect(table.rows[0]!.needs_clearing_since).not.toBeNull();
    });
  });

  it("refuses seating a booking at a table in a zone that does not take table bills with 400 service_zone.mode_incompatible", async () => {
    const v = await setupVenue();
    const app = mountApp(v.ctx);
    const { tableId, zoneId } = await withTransaction(db, async (tx: Transaction) => {
      const counter = await createDepartment(tx, { name: "Counter" });
      const zone = await createServiceZone(tx, {
        name: "Bar",
        departmentId: counter.id,
        orderStart: "counter",
      });
      const { id } = await createTable(tx, { label: "B1", zoneId: zone.id });
      return { tableId: id, zoneId: zone.id };
    });
    const created = await post(app, "/management-api/bookings", v.managerCookie, {
      bookingDate: "2026-08-20",
      bookingTime: "21:15",
      partySize: 2,
      contactName: "Sanz",
      tableId,
    });
    expect(created.status).toBe(201);
    const bookingId = ((await created.json()) as { id: string }).id;

    const res = await post(app, `/management-api/bookings/${bookingId}/seat`, v.managerCookie);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "service_zone.mode_incompatible", params: { zoneId, expected: "table_tab" } },
    });
    const booking = await db.execute<{ status: string; tab_id: string | null }>(
      sql`select status, tab_id from bookings where id = ${bookingId}`,
    );
    expect(booking.rows[0]).toEqual({ status: "booked", tab_id: null });
  });

  it("refuses seating a booking at a table that needs moving with 409 table.needs_moving", async () => {
    const v = await setupVenue();
    const app = mountApp(v.ctx);
    const removals = enabledTableRemovals(ALL_MODULES);
    const now = NOW;
    const tableId = await withTransaction(db, async (tx: Transaction) => {
      const { id: zoneId } = await createZone(tx, { name: "Terrace" });
      const layout = await defaultLayout(tx, zoneId);
      const at = (x: number) => ({
        x,
        y: 0,
        width: 8,
        height: 8,
        shape: "rect" as const,
        rotation: 0,
      });
      const { ids, revision } = await saveLayout(tx, removals, layout, {
        revision: 0,
        tables: [{ key: "t", label: "9", seats: 4, fixed: false, placement: at(0), partKeys: [] }],
      });
      const plan = await readLayout(tx, layout);
      const id = plan.tables.find((t) => t.id === ids.t)!.liveTableId!;
      const seated = await seatTable(
        tx,
        { ...v.tillCfg, origin: jobOrigin("dashboard") },
        { tableId: id, guestCount: 2, operatorId: v.managerId },
      );
      await saveLayout(tx, removals, layout, {
        revision,
        tables: [
          {
            id: ids.t,
            key: "t",
            label: "9",
            seats: 4,
            fixed: false,
            placement: at(40),
            partKeys: [],
          },
        ],
      });
      await resetZone(tx, removals, zoneId, now, "due");
      await finishTable(tx, {
        partyId: seated.partyId,
        expectedPartyRevision: seated.revision,
        operatorId: v.managerId,
      });
      await markTableCleared(tx, id);
      await ensureToday(tx, removals, now);
      return id;
    });
    const created = await post(app, "/management-api/bookings", v.managerCookie, {
      bookingDate: "2026-08-20",
      bookingTime: "21:00",
      partySize: 2,
      contactName: "Lewis",
      tableId,
    });
    expect(created.status).toBe(201);
    const bookingId = ((await created.json()) as { id: string }).id;

    const res = await post(app, `/management-api/bookings/${bookingId}/seat`, v.managerCookie);

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: { code: "table.needs_moving", params: { tableId } },
    });
    await withTransaction(db, async (tx) => {
      const booking = await tx.execute<{ status: string; tab_id: string | null }>(
        sql`select status, tab_id from bookings where id = ${bookingId}`,
      );
      expect(booking.rows[0]).toEqual({ status: "booked", tab_id: null });
      const open = await tx.execute<{ n: number }>(
        sql`select count(*) as n from parties where state = 'open'`,
      );
      expect(open.rows[0]!.n).toBe(0);
    });
  });

  it("refuses seating a booking at a table taken off today with 409 table.taken_off", async () => {
    const v = await setupVenue();
    const app = mountApp(v.ctx);
    const removals = enabledTableRemovals(ALL_MODULES);
    const tableId = await withTransaction(db, async (tx: Transaction) => {
      const { id: zoneId } = await createZone(tx, { name: "Patio" });
      const layout = await defaultLayout(tx, zoneId);
      const { ids } = await saveLayout(tx, removals, layout, {
        revision: 0,
        tables: [
          {
            key: "t",
            label: "10",
            seats: 4,
            fixed: false,
            placement: { x: 0, y: 0, width: 8, height: 8, shape: "rect", rotation: 0 },
            partKeys: [],
          },
        ],
      });
      const plan = await readLayout(tx, layout);
      const id = plan.tables.find((t) => t.id === ids.t)!.liveTableId!;
      await ensureToday(tx, removals, NOW);
      await takeOffToday(tx, id, removals, NOW);
      return id;
    });
    const created = await post(app, "/management-api/bookings", v.managerCookie, {
      bookingDate: "2026-08-20",
      bookingTime: "21:00",
      partySize: 2,
      contactName: "Lewis",
      tableId,
    });
    expect(created.status).toBe(201);
    const bookingId = ((await created.json()) as { id: string }).id;

    const res = await post(app, `/management-api/bookings/${bookingId}/seat`, v.managerCookie);

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      error: { code: "table.taken_off", params: { tableId } },
    });
    await withTransaction(db, async (tx) => {
      const booking = await tx.execute<{ status: string; tab_id: string | null }>(
        sql`select status, tab_id from bookings where id = ${bookingId}`,
      );
      expect(booking.rows[0]).toEqual({ status: "booked", tab_id: null });
      const held = await tx.execute<{ n: number }>(
        sql`select count(*) as n from party_tables where table_id = ${tableId}`,
      );
      expect(held.rows[0]!.n).toBe(0);
      const open = await tx.execute<{ n: number }>(
        sql`select count(*) as n from parties where state = 'open'`,
      );
      expect(open.rows[0]!.n).toBe(0);
    });
  });

  it("seats a booking at a saved group's real member", async () => {
    const v = await setupVenue();
    const app = mountApp(v.ctx);
    const table = await withTransaction(db, async (tx: Transaction) => {
      const { id: zoneId } = await createZone(tx, { name: "Counter" });
      const entry = (
        key: string,
        label: string,
        seats: number,
        partKeys: string[] = [],
      ): ZonePlanSave["tables"][number] => ({
        key,
        label,
        seats,
        fixed: false,
        placement:
          partKeys.length === 0
            ? null
            : { x: 0, y: 0, width: 8, height: 8, shape: "rect", rotation: 0 },
        partKeys,
      });
      const layout = await defaultLayout(tx, zoneId);
      const { ids } = await saveLayout(tx, enabledTableRemovals(ALL_MODULES), layout, {
        revision: 0,
        tables: [
          entry("c3", "Counter 3", 2),
          entry("c4", "Counter 4", 6),
          entry("c5", "Counter 5", 4),
          entry("long", "Long table", 10, ["c3", "c4", "c5"]),
        ],
      });
      const plan = await readLayout(tx, layout);
      const live = (key: string) => plan.tables.find((t) => t.id === ids[key])!.liveTableId!;
      return { long: live("long"), c3: live("c3") };
    });
    const created = await post(app, "/management-api/bookings", v.managerCookie, {
      bookingDate: "2026-08-20",
      bookingTime: "21:00",
      partySize: 8,
      contactName: "Lewis",
      tableId: table.c3,
    });
    expect(created.status).toBe(201);
    const bookingId = ((await created.json()) as { id: string }).id;

    const res = await post(app, `/management-api/bookings/${bookingId}/seat`, v.managerCookie, {
      tableId: table.c3,
    });

    expect(res.status, await res.clone().text()).toBe(200);
    await withTransaction(db, async (tx) => {
      const booking = await tx.execute<{ status: string; tab_id: string | null }>(
        sql`select status, tab_id from bookings where id = ${bookingId}`,
      );
      expect(booking.rows[0]).toMatchObject({ status: "seated", tab_id: expect.any(String) });
      const open = await tx.execute<{ n: number }>(
        sql`select count(*) as n from parties where state = 'open'`,
      );
      expect(open.rows[0]!.n).toBe(1);
    });
  });
});

describe("booking writes check the floor plan due at the booked time", () => {
  async function bookingInService() {
    const v = await setupVenue();
    const floor = await standardAndDinner(
      { db },
      new Date("2026-10-09T11:00:00Z"),
      [
        { key: "six", label: "Table 6" },
        { key: "seven", label: "Table 7" },
        { key: "eight", label: "Table 8" },
        { key: "join", label: "Table 7 + 8", partKeys: ["seven", "eight"] },
      ],
      {
        standard: { six: 0, seven: 10, eight: 20 },
        dinner: { six: null, join: 0 },
      },
    );
    const app = mountApp(v.ctx);
    const endpoint = "/management-api/bookings";
    const draft = {
      bookingDate: "2026-10-09",
      partySize: 4,
      contactName: "Morgan",
      tableId: floor.live("six"),
    };
    return {
      floor,
      create: (bookingTime: string, tableId = draft.tableId, bookingDate = draft.bookingDate) =>
        post(app, endpoint, v.managerCookie, { ...draft, bookingTime, tableId, bookingDate }),
      preview: (body: Record<string, unknown>) =>
        post(app, `${endpoint}/preview`, v.managerCookie, {
          bookingDate: draft.bookingDate,
          partySize: draft.partySize,
          ...body,
        }),
      edit: (id: string, patch: Record<string, unknown>) =>
        app.request(`${endpoint}/${id}`, {
          method: "PATCH",
          headers: { cookie: v.managerCookie, "content-type": "application/json" },
          body: JSON.stringify(patch),
        }),
      seat: (id: string) => post(app, `${endpoint}/${id}/seat`, v.managerCookie),
    };
  }

  async function expectDinnerRefusal(response: Response) {
    expect(response.status, await response.clone().text()).toBe(400);
    expect(await response.json()).toMatchObject({
      error: {
        code: "booking.table_off_layout",
        params: { field: "tableId", layoutName: "Dinner" },
      },
    });
  }

  it.each(["18:00", "21:30"])("refuses Table 6 at %s and names Dinner", async (time) => {
    const { create } = await bookingInService();
    await expectDinnerRefusal(await create(time));
  });

  it("keeps the Lunch slot when a time-only edit would move Table 6 into Dinner", async () => {
    const { create, edit } = await bookingInService();
    const noon = await create("13:00");
    expect(noon.status, await noon.clone().text()).toBe(201);
    const { id } = (await noon.json()) as { id: string };

    await expectDinnerRefusal(await edit(id, { bookingTime: "21:30" }));
    const saved = await db.execute<{ booking_time: string }>(
      sql`select booking_time from bookings where id = ${id}`,
    );
    expect(saved.rows[0]?.booking_time).toBe("13:00:00");
  });

  it("checks an edit that changes only the booking date", async () => {
    const { create, edit, floor } = await bookingInService();
    const { departmentId, lunchPeriod, dinnerPeriod } = floor.d;
    const lunch = { periodId: lunchPeriod, startsAt: "12:00", endsAt: "15:00" };
    const dinner = { periodId: dinnerPeriod, startsAt: "20:00", endsAt: "23:00" };
    await withTransaction(db, async (tx) =>
      replaceMenuWeek(
        tx,
        departmentId,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          slots: weekday === 6 ? [lunch] : [lunch, dinner],
        })),
        new Date("2026-10-09T06:00:00Z"),
        await readBusinessDayScheduleRevision(tx),
      ),
    );
    const saturday = await create("21:30", undefined, "2026-10-10");
    expect(saturday.status, await saturday.clone().text()).toBe(201);
    const { id } = (await saturday.json()) as { id: string };

    await expectDinnerRefusal(await edit(id, { bookingDate: "2026-10-09" }));
  });

  it("checks an edit that changes only the assigned table", async () => {
    const { create, edit, floor } = await bookingInService();
    const saved = await create("21:30", floor.live("seven"));
    expect(saved.status, await saved.clone().text()).toBe(201);
    const { id } = (await saved.json()) as { id: string };

    await expectDinnerRefusal(await edit(id, { tableId: floor.live("six") }));
  });

  it("lets staff correct a name when the original slot no longer passes the layout check", async () => {
    const { create, edit, floor } = await bookingInService();
    const saved = await create("13:00");
    expect(saved.status, await saved.clone().text()).toBe(201);
    const { id } = (await saved.json()) as { id: string };

    await floor.update(floor.d.dinner);
    await expectDinnerRefusal(await create("13:00"));
    const response = await edit(id, {
      contactName: "Alex Morgan",
      bookingDate: "2026-10-09",
      bookingTime: "13:00",
      tableId: floor.live("six"),
    });
    expect(response.status, await response.clone().text()).toBe(204);
  });

  async function deleteTableSix({
    d,
    live,
  }: Awaited<ReturnType<typeof bookingInService>>["floor"]) {
    const layout = { setId: d.standard, zoneId: d.zoneId };
    await withTransaction(db, async (tx) => {
      const { revision, tables } = await readLayout(tx, layout);
      const kept = tables
        .filter((t) => t.liveTableId !== live("six"))
        .map((t) => ({ ...t, key: t.id, partKeys: t.partIds, shortName: undefined }));
      await saveLayout(tx, REMOVALS, layout, { revision, tables: kept });
    });
  }

  it("takes a deleted table only for the service it still stands in", async () => {
    const { create, floor } = await bookingInService();
    await floor.onto(floor.d.standard);
    await deleteTableSix(floor);
    const lunch = await create("13:00");
    expect(lunch.status, await lunch.clone().text()).toBe(201);
    await expectDinnerRefusal(await create("21:30"));
    const tomorrow = await create("13:00", undefined, "2026-10-10");
    expect(tomorrow.status, await tomorrow.clone().text()).toBe(400);
    expect(await tomorrow.json()).toMatchObject({
      error: { code: "booking.table_off_layout", params: { layoutName: "Standard" } },
    });
  });

  const heldTables = async (id: string) => {
    const rows = await db.select().from(bookingTables).where(eq(bookingTables.bookingId, id));
    return rows.map(({ tableId }) => tableId);
  };

  it.each([
    ["2026-10-09", "21:30", true, "on its last evening"],
    ["2026-10-10", "00:30", true, "after midnight on its last evening"],
    ["2026-10-09", "00:30", false, "after midnight the evening before"],
    ["2026-10-10", "21:30", false, "the evening after"],
  ])("previews a deleted table at %s %s as the save takes it (%s), %s", async (...row) => {
    const [bookingDate, bookingTime, taken] = row;
    const { preview, create, edit, floor } = await bookingInService();
    await withTransaction(db, async (tx) =>
      replaceMenuWeek(
        tx,
        floor.d.departmentId,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, slots: [] })),
        new Date("2026-10-09T06:00:00Z"),
        await readBusinessDayScheduleRevision(tx),
      ),
    );
    await floor.onto(floor.d.standard);
    await deleteTableSix(floor);
    const six = floor.live("six");
    const slot = { bookingDate, bookingTime, tables: [six] };
    const other = await create("13:00", floor.live("seven"));
    const { id: bookingId } = (await other.json()) as { id: string };
    const shown = [await preview(slot), await preview({ bookingId, ...slot })];
    const saved = [await create(bookingTime, six, bookingDate), await edit(bookingId, slot)];
    if (!taken) {
      const refusal = { error: { code: "booking.table_off_layout" } };
      for (const answer of [...shown, ...saved]) {
        expect(answer.status).toBe(400);
        expect(await answer.json()).toMatchObject(refusal);
      }
      return;
    }
    for (const answer of shown)
      expect(await answer.json()).toMatchObject({ tables: [{ id: six }], problem: null });
    expect(saved.map(({ status }) => status)).toEqual([201, 204]);
    const { id: created } = (await saved[0]!.json()) as { id: string };
    expect([await heldTables(created), await heldTables(bookingId)]).toEqual([[six], [six]]);
  });

  it.each([true, false])(
    "previews a staff-chosen table in a zone closed since as the save gives it, another free: %s",
    async (another) => {
      const { preview, create, edit, floor } = await bookingInService();
      const saved = await create("13:00", floor.live("seven"));
      const { id: bookingId } = (await saved.json()) as { id: string };
      const terrace = await withTransaction(db, async (tx) => {
        const { departmentId, standard: setId } = floor.d;
        const [type] = await tx
          .insert(tableTypes)
          .values({ departmentId, name: "Six places", seats: 6, lostPerSide: 2 })
          .returning();
        const { id } = await createServiceZone(tx, { departmentId, name: "Terrace" });
        const layout = { setId, zoneId: id };
        const nine = {
          key: "nine",
          label: "Table 9",
          seats: null,
          typeId: type!.id,
          fixed: false,
          partKeys: [],
          placement: { x: 0, y: 0, width: 8, height: 8, shape: "rect" as const, rotation: 0 },
        };
        const { revision } = await readLayout(tx, layout);
        await saveLayout(tx, REMOVALS, layout, { revision, tables: [nine] });
        return (await readLayout(tx, layout)).tables[0]!.liveTableId!;
      });
      const lunch = await create("10:00", terrace);
      expect(lunch.status, await lunch.clone().text()).toBe(201);
      if (!another) expect((await create("13:00", terrace)).status).toBe(201);
      const ranges = [{ startsAt: "12:30", endsAt: "14:30" }];
      const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ranges }));
      await withTransaction(db, (tx) =>
        replaceZoneClosedWeek(tx, floor.d.zoneId, week, 1, new Date("2026-10-09T09:00:00Z")),
      );
      expect(await heldTables(bookingId)).toEqual([floor.live("seven")]);

      const change = { partySize: 5 };
      const shown = await (await preview({ bookingId, bookingTime: "13:00", ...change })).json();
      const free = another ? [terrace] : [];
      expect(shown).toMatchObject({
        tables: free.map((id) => ({ id })),
        problem: another ? null : { kind: "none" },
        // Waitron's own choice is not listed with the table's other bookings.
        alsoBooked: [],
      });
      expect((await edit(bookingId, change)).status).toBe(204);
      expect(await heldTables(bookingId)).toEqual(free);
      const [row] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
      expect(row!.chosenBy).toBe("waitron");
    },
  );

  const LUNCH = new Date("2026-10-09T11:00:00Z");
  const DINNER = new Date("2026-10-09T19:30:00Z");

  async function deletedDuringLunch() {
    const service = await bookingInService();
    const { floor } = service;
    const standing = () =>
      withTransaction(db, async (tx) => {
        const [row] = await tx
          .select({ onFloor: diningTables.onFloor })
          .from(diningTables)
          .where(eq(diningTables.id, floor.live("six")));
        return row?.onFloor ?? false;
      });
    return {
      ...service,
      standing,
      async startLunchAndDelete() {
        await withTransaction(db, (tx) => resetZone(tx, REMOVALS, floor.d.zoneId, LUNCH, "due"));
        await deleteTableSix(floor);
        expect(await standing()).toBe(true);
      },
      startDinner: () => withTransaction(db, (tx) => ensureToday(tx, REMOVALS, DINNER)),
    };
  }

  it("refuses a deleted table for Dinner when Dinner uses the same floor plan as Lunch", async () => {
    const { create, floor, standing, startLunchAndDelete, startDinner } =
      await deletedDuringLunch();
    await withTransaction(db, (tx) =>
      tx
        .update(menuPeriods)
        .set({ floorPlanSetId: floor.d.standard })
        .where(eq(menuPeriods.id, floor.d.dinnerPeriod)),
    );
    await startLunchAndDelete();
    const lunch = await create("13:00");
    expect(lunch.status, await lunch.clone().text()).toBe(201);
    const dinner = await create("21:30");
    expect(dinner.status, await dinner.clone().text()).toBe(400);
    expect(await dinner.json()).toMatchObject({
      error: { code: "booking.table_off_layout", params: { layoutName: "Standard" } },
    });
    // A booking still to come would keep the table on the floor.
    await withTransaction(db, (tx) => tx.update(bookings).set({ status: "completed" }));
    await startDinner();
    expect(await standing()).toBe(false);
  });

  it("takes a deleted table for Dinner when Dinner's floor plan has no layout for its zone", async () => {
    const { create, floor, standing, startLunchAndDelete, startDinner } =
      await deletedDuringLunch();
    await startLunchAndDelete();
    // Deleting a table writes the layouts its zone lacks, so the plan without one comes after.
    await withTransaction(db, async (tx) => {
      const { departmentId, dinnerPeriod } = floor.d;
      const setId = await addFloorPlanSet(tx, { departmentId, name: "Party" });
      await tx
        .update(menuPeriods)
        .set({ floorPlanSetId: setId })
        .where(eq(menuPeriods.id, dinnerPeriod));
    });
    await startDinner();
    expect(await standing()).toBe(true);
    const dinner = await create("21:30");
    expect(dinner.status, await dinner.clone().text()).toBe(201);
  });

  it("accepts a placed join member at Dinner", async () => {
    const { create, floor } = await bookingInService();
    const response = await create("21:30", floor.live("seven"));
    expect(response.status, await response.clone().text()).toBe(201);
  });

  it("accepts a table in a room without a saved Dinner plan", async () => {
    const { create, floor } = await bookingInService();
    const tableId = await withTransaction(db, async (tx) => {
      const department = await createDepartment(tx, {
        name: "Terrace service",
      });
      const { id: zoneId } = await createServiceZone(tx, {
        name: "Terrace",
        departmentId: department.id,
      });
      const layout = await defaultLayout(tx, zoneId);
      const { ids } = await saveLayout(tx, enabledTableRemovals(ALL_MODULES), layout, {
        revision: 0,
        tables: [
          {
            key: "terrace",
            label: "Terrace 1",
            seats: 4,
            fixed: false,
            partKeys: [],
            placement: { x: 0, y: 0, width: 8, height: 8, shape: "rect", rotation: 0 },
          },
        ],
      });
      const plan = await readLayout(tx, layout);
      await tx
        .update(floorZones)
        .set({ departmentId: floor.d.departmentId })
        .where(eq(floorZones.id, zoneId));
      return plan.tables.find(({ id }) => id === ids.terrace)!.liveTableId!;
    });
    const response = await create("21:30", tableId);
    expect(response.status, await response.clone().text()).toBe(201);
  });

  it("keeps a seated booking's status refusal on a layout-conflicting edit", async () => {
    const { create, edit, seat } = await bookingInService();
    const noon = await create("13:00");
    expect(noon.status, await noon.clone().text()).toBe(201);
    const { id } = (await noon.json()) as { id: string };
    const seated = await seat(id);
    expect(seated.status, await seated.clone().text()).toBe(200);

    const response = await edit(id, { bookingTime: "21:30" });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "booking.invalid_transition" } });
  });
});
