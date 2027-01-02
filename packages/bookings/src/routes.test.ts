import { bookingSlot, seedBooking } from "./testing/booking-slot.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { removeBuiltInPermissionForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import {
  departments,
  diningTables,
  outgoingMail,
  withTransaction,
  type Database,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { hashPin, registerModulePermissions, startManagementSession } from "@waitron/identity";
import { addDay, AppError } from "@waitron/shared";
import { MANAGEMENT_COOKIE, type Logger } from "@waitron/server-kit";
import type { ModuleRouteContext } from "@waitron/module";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";
import { paintDay, sittings } from "./testing/booking-slot.js";
import { fakeCore, type FakeCore } from "./testing/fake-core.js";
import { BOOKINGS_PERMISSIONS } from "./permissions.js";
import { bookingTables, bookings } from "./schema/bookings.js";
import { queueBookingEmail } from "./online/guest-mail.js";
import { BOOKINGS_ROUTES } from "./routes.js";

// A manager holds `booking.manage` only once the module's seat is registered, as boot does.
registerModulePermissions(BOOKINGS_PERMISSIONS);

// `core.seatTable` is `fakeCore`: the real verb lives in apps/server, which a module cannot import.
const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });

const noopLog: Logger = () => {};

interface Venue {
  /** The route context `BOOKINGS_ROUTES.mount` receives — `core.seatTable` bound to this venue. */
  ctx: ModuleRouteContext;
  core: FakeCore;
  managerId: string;
  /** A live MANAGEMENT session cookie for a `manager` (holds `booking.manage`). */
  managerCookie: string;
  /** A live MANAGEMENT session cookie for a `staff` person (no `booking.manage`, so the gate refuses it). */
  staffCookie: string;
}

/** Hand-seeded rather than `applyVenue`, which would import `@waitron/composition`'s `ALL_MODULES`
 * and close a composition → bookings → composition cycle. */
async function setupVenue(): Promise<Venue> {
  const db: Database = suite.db;
  await seedVenue(db, {
    name: "Main room",
    invoiceLocales: ["es-ES"],
  });
  await seedZone(db, { name: "Dining room" });
  const nodeId = await seedNode(db);

  const { managerId, managerSid, staffSid } = await withTransaction(db, async (tx: Transaction) => {
    const [mgr] = await seedPersons(tx, {
      displayName: `The Manager ${crypto.randomUUID()}`,
      pinHash: hashPin("1234"),
      role: "manager",
    });
    const [stf] = await seedPersons(tx, {
      displayName: `The Clerk ${crypto.randomUUID()}`,
      pinHash: hashPin("1234"),
      role: "staff",
    });
    const managerSession = await startManagementSession(tx, {
      method: "password",
      personId: mgr!.id,
    });
    const staffSession = await startManagementSession(tx, {
      method: "password",
      personId: stf!.id,
    });
    return {
      managerId: mgr!.id,
      managerSid: managerSession.token,
      staffSid: staffSession.token,
    };
  });

  const core = fakeCore({ nodeId });
  return {
    ctx: { db, cfg: {}, core },
    core,
    managerId,
    managerCookie: `${MANAGEMENT_COOKIE}=${managerSid}`,
    staffCookie: `${MANAGEMENT_COOKIE}=${staffSid}`,
  };
}

function mountApp(ctx: ModuleRouteContext): Hono {
  const app = new Hono();
  BOOKINGS_ROUTES.mount(app, ctx, noopLog);
  return app;
}

async function seedTable(label = "12", zoneId?: string): Promise<string> {
  zoneId ??= (await seedZone(suite.db, { name: label })).id;
  const [row] = await suite.db
    .insert(diningTables)
    .values({ label, zoneId })
    .returning({ id: diningTables.id });
  await suite.db.update(diningTables).set({ onFloor: true }).where(eq(diningTables.id, row!.id));
  return row!.id;
}

async function send(
  app: Hono,
  method: "POST" | "PATCH" | "GET",
  path: string,
  cookie: string,
  body?: unknown,
): Promise<Response> {
  const headers: Record<string, string> = { cookie };
  if (body !== undefined) headers["content-type"] = "application/json";
  return app.request(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

interface BookingRow {
  id: string;
  status: string;
  tabId: string | null;
  bookingTime: string;
  contactName: string;
}

async function listOn(app: Hono, cookie: string, date: string): Promise<BookingRow[]> {
  const res = await send(app, "GET", `/management-api/bookings?date=${date}`, cookie);
  expect(res.status).toBe(200);
  return (await res.json()) as BookingRow[];
}

function bookingBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    bookingDate: "2026-08-20",
    bookingTime: "20:00",
    partySize: 4,
    contactName: "Taylor",
    ...overrides,
  };
}

async function createBooking(
  app: Hono,
  cookie: string,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const res = await send(app, "POST", "/management-api/bookings", cookie, bookingBody(overrides));
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

describe("Bookings API (routes, gates and request screens)", () => {
  it("arranges in the requested zone and keeps the overnight end when the zone changes", async () => {
    const { ctx, managerCookie, core } = await setupVenue();
    const app = mountApp(ctx);
    await seedTable();
    await seedTable("14");
    const rows = await suite.db.select().from(diningTables).orderBy(diningTables.label);
    const units = rows.map(({ id, zoneId }, order) => ({
      tableIds: [id],
      zoneId,
      seats: 4,
      order,
    }));
    core.bookingRoom.read = async (_, { arrivals }) => ({
      layoutOf: new Map([...arrivals.keys()].map((key) => [key, "floor"])),
      layouts: new Map([["floor", { units, tables: [] }]]),
      inUse: [],
    });
    const date = "2030-01-05";
    const id = await createBooking(app, managerCookie, {
      bookingDate: date,
      zoneId: rows[1]!.zoneId,
      until: "01:30",
    });
    const change = (patch: Record<string, unknown>) =>
      send(app, "PATCH", `/management-api/bookings/${id}`, managerCookie, patch);
    const diary = () => listOn(app, managerCookie, date);
    expect(await diary()).toMatchObject([
      { tables: [{ id: rows[1]!.id }], untilAt: "2030-01-06T01:30:00.000Z" },
    ]);
    expect((await change({ zoneId: rows[0]!.zoneId })).status).toBe(204);
    expect(await diary()).toMatchObject([
      { tables: [{ id: rows[0]!.id }], untilAt: "2030-01-06T01:30:00.000Z" },
    ]);
    expect((await change({ until: "20:00" })).status).toBe(204);
    expect(await diary()).toMatchObject([
      { wantedZoneId: rows[0]!.zoneId, untilAt: "2030-01-06T20:00:00.000Z" },
    ]);
    expect((await change({ zoneId: null, until: "21:15" })).status).toBe(204);
    expect(await diary()).toMatchObject([
      { wantedZoneId: null, untilAt: "2030-01-05T21:15:00.000Z" },
    ]);
  });

  it("refuses an unknown zone and an end time with seconds", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    for (const [field, value] of [
      ["zoneId", randomUUID()],
      ["until", "23:00:00"],
    ] as const) {
      const res = await send(
        app,
        "POST",
        "/management-api/bookings",
        managerCookie,
        bookingBody({ [field]: value }),
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { params: { field } } });
    }
  });

  it("keeps staff choices in order until the manager returns the choice to Waitron", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const zone = await seedZone(suite.db, { name: "Hall" });
    const first = await seedTable("12", zone.id);
    const second = await seedTable("14", zone.id);
    const outside = await seedTable("Patio 1");
    const id = await createBooking(app, managerCookie, { tables: [second, first] });
    const change = (tables: string[] | null) =>
      send(app, "PATCH", `/management-api/bookings/${id}`, managerCookie, { tables });
    const diary = () => listOn(app, managerCookie, "2026-08-20");
    expect(await diary()).toMatchObject([
      { chosenBy: "person", tables: [{ id: second }, { id: first }] },
    ]);
    const mixed = await change([second, first, outside]);
    expect(mixed.status).toBe(400);
    expect(await mixed.json()).toMatchObject({
      error: {
        code: "booking.tables_in_different_zones",
        params: { field: "tableId", firstTable: "14", secondTable: "Patio 1" },
      },
    });
    const missing = randomUUID();
    const refused = await change([first, missing]);
    expect(await refused.json()).toMatchObject({
      error: { code: "table.not_found", params: { tableId: missing } },
    });
    expect(await diary()).toMatchObject([{ tables: [{ id: second }, { id: first }] }]);
    expect((await change([second])).status).toBe(204);
    expect(await diary()).toMatchObject([{ chosenBy: "person", tables: [{ id: second }] }]);
    expect((await change(null)).status).toBe(204);
    expect(await diary()).toMatchObject([{ chosenBy: "waitron", tables: [] }]);
  });

  it("refuses an empty, repeated or ambiguous table choice", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const tableId = await seedTable();
    for (const fields of [
      { tables: [] },
      { tables: [tableId, tableId] },
      { tableId, tables: null },
    ]) {
      const res = await send(
        app,
        "POST",
        "/management-api/bookings",
        managerCookie,
        bookingBody(fields),
      );
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "tables" } },
      });
    }
  });

  it("shows free tables and hours in Tables even before the first booking", async () => {
    const { ctx, managerCookie, core } = await setupVenue();
    const app = mountApp(ctx);
    const [department] = await suite.db.select().from(departments);
    const zones = [
      { id: "roof", name: "Roof", tables: [{ ids: ["a", "b"], name: "Pair", seats: 4 }] },
    ];
    core.bookingRoom.day = async (_, { businessDay, departmentId }) => ({
      zones: departmentId === department!.id ? zones : [],
      periods: [
        {
          name: "Lunch",
          zones,
          startsAt: new Date(businessDay + "T12:00Z"),
          endsAt: new Date(businessDay + "T15:00Z"),
        },
      ],
    });
    const url = "/management-api/bookings?date=2026-08-20&view=tables";
    expect(await listOn(app, managerCookie, "2026-08-20")).toEqual([]);
    const response = await send(app, "GET", url, managerCookie);
    expect(await response.json()).toEqual({
      bookings: [],
      timeZone: expect.any(String),
      rooms: [
        {
          id: department!.id,
          name: department!.name,
          zones,
          periods: [
            {
              name: "Lunch",
              zones,
              startsAt: "2026-08-20T12:00:00.000Z",
              endsAt: "2026-08-20T15:00:00.000Z",
            },
          ],
        },
      ],
    });
    const id = await createBooking(app, managerCookie);
    expect(await (await send(app, "GET", url, managerCookie)).json()).toMatchObject({
      bookings: [{ id, departmentId: department!.id }],
      rooms: [{ zones }],
    });
  });

  it("lists arrivals with their department's service period, excluding the closing instant", async () => {
    const { ctx, managerCookie, core } = await setupVenue();
    const app = mountApp(ctx);
    const [department] = await suite.db.select().from(departments);
    const calls: unknown[] = [];
    core.bookingRoom.day = async (_, ask) => {
      calls.push(ask);
      return {
        zones: [],
        periods: [
          {
            name: "Dinner",
            zones: [],
            startsAt: new Date("2026-08-20T20:00:00Z"),
            endsAt: new Date("2026-08-20T22:00:00Z"),
          },
        ],
      };
    };
    await createBooking(app, managerCookie);
    await createBooking(app, managerCookie, { bookingTime: "22:00" });
    const rows = await listOn(app, managerCookie, "2026-08-20");
    expect(rows).toMatchObject([
      {
        diary: {
          department: department!.name,
          period: "Dinner",
          periodStart: "2026-08-20T20:00:00.000Z",
          timeZone: expect.any(String),
        },
        seatDay: { startAt: expect.any(String), endAt: expect.any(String) },
      },
      { diary: { department: department!.name, period: null } },
    ]);
    expect(calls).toEqual([{ departmentId: department!.id, businessDay: "2026-08-20" }]);
  });

  it("marks in the diary only the booking whose email was refused for good", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    await createBooking(app, managerCookie);
    await createBooking(app, managerCookie, { bookingTime: "22:00" });
    const [first] = await listOn(app, managerCookie, "2026-08-20");
    await withTransaction(suite.db, async (tx) => {
      await tx.update(bookings).set({ email: "ada@example.test" });
      const now = new Date("2026-08-20T10:00:00.000Z");
      await queueBookingEmail(tx, first!.id, "booking_confirmed", { now });
      await tx.update(outgoingMail).set({ status: "rejected", finishedAt: now.toISOString() });
    });
    const rows = await listOn(app, managerCookie, "2026-08-20");
    expect(rows).toEqual([
      expect.objectContaining({ id: first!.id, emailFailed: true }),
      expect.not.objectContaining({ emailFailed: expect.anything() }),
    ]);
  });

  it("gives each booking its sitting, when it turns late and whether its end is open", async () => {
    const { ctx, managerCookie, core } = await setupVenue();
    const app = mountApp(ctx);
    core.bookingRoom.day = async (_, { businessDay: day }) => {
      const [startsAt, endsAt] = [new Date(`${day}T17:00Z`), new Date(`${day}T23:30Z`)];
      return { zones: [], periods: [{ name: "Dinner", startsAt, endsAt, zones: [] }] };
    };
    const [department] = await suite.db.select().from(departments);
    const facts = async (date: string) =>
      (
        (await listOn(app, managerCookie, date)) as unknown as {
          lateAt: string | null;
          openEnded: boolean;
          diary: { sitting: string | null };
        }[]
      ).map(({ lateAt, openEnded, diary }) => [diary.sitting, lateAt, openEnded]);
    await withTransaction(suite.db, (tx) =>
      paintDay(tx, department!.id, "2026-08-20", { "20:00-23:00": sittings("20:30", "22:30") }),
    );
    const cancelled = await createBooking(app, managerCookie, { bookingTime: "20:00" });
    await createBooking(app, managerCookie, { bookingTime: "21:00" });
    await createBooking(app, managerCookie, { bookingTime: "22:30" });
    await createBooking(app, managerCookie, { bookingDate: "2026-08-21", bookingTime: "21:00" });
    await suite.db.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, cancelled));
    expect(await facts("2026-08-20")).toEqual([
      [null, null, false],
      ["20:30", "2026-08-20T21:15:00.000Z", false],
      ["22:30", "2026-08-20T22:45:00.000Z", true],
    ]);
    expect(await facts("2026-08-21")).toEqual([[null, "2026-08-21T21:15:00.000Z", false]]);
  });

  it("gives a booking in a service period no sitting from before the period", async () => {
    const { ctx, managerCookie, core } = await setupVenue();
    const app = mountApp(ctx);
    const [department] = await suite.db.select().from(departments);
    const madrid = (date: string, time: string) => new Date(`${date}T${time}+02:00`);
    core.bookingRoom.arrival = async (_, { date, time }) => ({
      instant: madrid(date, time),
      businessDay: time < "06:00" ? addDay(date, -1) : date,
    });
    core.bookingRoom.day = async (_, { businessDay: day }) => ({
      zones: [],
      periods: [
        { name: "Lunch", startsAt: madrid(day, "12:00"), endsAt: madrid(day, "16:00"), zones: [] },
        {
          name: "Dinner",
          startsAt: madrid(day, "20:00"),
          endsAt: madrid(addDay(day, 1), "02:00"),
          zones: [],
        },
      ],
    });
    const [thursday, friday] = ["2026-08-20", "2026-08-21"];
    await withTransaction(suite.db, async (tx) => {
      await paintDay(tx, department!.id, thursday, { "12:00-16:00": sittings("13:00", "15:00") });
      await paintDay(tx, department!.id, friday, {
        "12:00-15:30": sittings("13:00"),
        "20:00-01:30": sittings("20:30", "23:00"),
      });
    });
    const grouped = async (date: string) =>
      (await listOn(app, managerCookie, date)).map((row) => {
        const { bookingTime, diary } = row as unknown as {
          bookingTime: string;
          diary: { period: string | null; sitting: string | null };
        };
        return [bookingTime.slice(0, 5), diary.period, diary.sitting];
      });
    for (const bookingTime of ["14:30", "19:45", "21:00"])
      await createBooking(app, managerCookie, { bookingDate: thursday, bookingTime });
    for (const bookingTime of ["20:15", "21:00"])
      await createBooking(app, managerCookie, { bookingDate: friday, bookingTime });
    await createBooking(app, managerCookie, {
      bookingDate: addDay(friday, 1),
      bookingTime: "00:45",
    });
    expect(await grouped(thursday)).toEqual([
      ["14:30", "Lunch", "13:00"],
      ["19:45", null, null],
      ["21:00", "Dinner", null],
    ]);
    expect(await grouped(friday)).toEqual([
      ["20:15", "Dinner", null],
      ["21:00", "Dinner", "20:30"],
      ["00:45", "Dinner", "23:00"],
    ]);
  });

  it("keeps both automatic tables when an edit resends the first with a corrected phone", async () => {
    const { ctx, managerCookie, core } = await setupVenue();
    const app = mountApp(ctx);
    const tableId = await seedTable();
    const second = await seedTable("14");
    const id = await createBooking(app, managerCookie, { tableId });
    await suite.db.update(bookings).set({ chosenBy: "waitron" }).where(eq(bookings.id, id));
    await suite.db.insert(bookingTables).values({ bookingId: id, tableId: second, position: 1 });
    core.bookingRoom.read = async () => {
      throw new Error("a phone correction must not arrange the room");
    };
    const response = await send(
      app,
      "PATCH",
      `/management-api/bookings/${id}`,
      managerCookie,
      bookingBody({ tableId, contactPhone: "612345678" }),
    );
    expect(response.status).toBe(204);
    const [saved] = await suite.db.select().from(bookings).where(eq(bookings.id, id));
    expect(saved).toMatchObject({ contactPhone: "612345678", chosenBy: "waitron" });
    const held = await suite.db
      .select()
      .from(bookingTables)
      .where(eq(bookingTables.bookingId, id))
      .orderBy(bookingTables.position);
    expect(held.map((t) => t.tableId)).toEqual([tableId, second]);
  });

  it.each(["create", "update", "seat"] as const)(
    "400s an unknown body table on %s with table.not_found",
    async (action) => {
      const { ctx, managerCookie } = await setupVenue();
      const app = mountApp(ctx);
      const tableId = "00000000-0000-0000-0000-000000000000";
      const id = action === "create" ? null : await createBooking(app, managerCookie);
      const path =
        action === "create"
          ? "/management-api/bookings"
          : `/management-api/bookings/${id}${action === "seat" ? "/seat" : ""}`;
      const res = await send(
        app,
        action === "update" ? "PATCH" : "POST",
        path,
        managerCookie,
        action === "create" ? bookingBody({ tableId }) : { tableId },
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: "table.not_found", params: { tableId } } });
    },
  );

  it.each(["cancel", "no-show", "seat", "complete"] as const)(
    "409s an edit after %s with booking.invalid_transition",
    async (action) => {
      const { ctx, managerCookie } = await setupVenue();
      const app = mountApp(ctx);
      const tableId = await seedTable();
      const id = await createBooking(app, managerCookie, { tableId });
      if (action === "complete") {
        expect(
          (await send(app, "POST", `/management-api/bookings/${id}/seat`, managerCookie, {}))
            .status,
        ).toBe(200);
      }
      const moved = await send(
        app,
        "POST",
        `/management-api/bookings/${id}/${action}`,
        managerCookie,
        action === "cancel" || action === "no-show" ? { payments: [] } : {},
      );
      expect(moved.status).toBe(action === "complete" ? 204 : 200);
      const before = await listOn(app, managerCookie, "2026-08-20");
      const res = await send(app, "PATCH", `/management-api/bookings/${id}`, managerCookie, {
        partySize: 6,
      });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({
        error: { code: "booking.invalid_transition", params: { bookingId: id } },
      });
      expect(await listOn(app, managerCookie, "2026-08-20")).toEqual(before);
    },
  );

  it("404s an edit of an absent booking with booking.not_found", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = "00000000-0000-0000-0000-000000000000";
    const res = await send(app, "PATCH", `/management-api/bookings/${id}`, managerCookie, {
      partySize: 6,
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: "booking.not_found", params: { bookingId: id } },
    });
  });

  it("keeps two people's different changes, each sent as the Dashboard's window sends it", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await createBooking(app, managerCookie);
    for (const body of [{ partySize: 3 }, { bookingDate: "2026-08-20", bookingTime: "22:15" }]) {
      const res = await send(app, "PATCH", `/management-api/bookings/${id}`, managerCookie, body);
      expect(res.status).toBe(204);
    }
    expect(await listOn(app, managerCookie, "2026-08-20")).toMatchObject([
      { id, partySize: 3, bookingTime: "22:15:00" },
    ]);
  });

  it("runs the manager happy path: create → list → patch → seat → read-back", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const tableId = await seedTable();

    const id = await createBooking(app, managerCookie, {
      tableId,
      contactPhone: "600111222",
      notes: "Window seat",
    });

    const listed = await listOn(app, managerCookie, "2026-08-20");
    const created = listed.find((r) => r.id === id);
    expect(created).toMatchObject({ status: "booked", tabId: null, contactName: "Taylor" });

    // PATCH every updatable field at once (exercises every `screenPatch` present-branch).
    const patchRes = await send(app, "PATCH", `/management-api/bookings/${id}`, managerCookie, {
      bookingDate: "2026-08-20",
      bookingTime: "21:30",
      partySize: 6,
      contactName: "Taylor party",
      contactPhone: "600333444",
      notes: "Now a bigger table",
      tableId,
    });
    expect(patchRes.status).toBe(204);
    const afterPatch = (await listOn(app, managerCookie, "2026-08-20")).find((r) => r.id === id);
    // The seconds come from `storedTime` (`./bookings.ts`), on an update as on a create.
    expect(afterPatch).toMatchObject({ bookingTime: "21:30:00", contactName: "Taylor party" });

    const seatRes = await send(
      app,
      "POST",
      `/management-api/bookings/${id}/seat`,
      managerCookie,
      {},
    );
    expect(seatRes.status).toBe(200);
    const { tabId } = (await seatRes.json()) as { tabId: string };
    expect(tabId).toEqual(expect.any(String));

    const seated = (await listOn(app, managerCookie, "2026-08-20")).find((r) => r.id === id);
    expect(seated).toMatchObject({ status: "seated", tabId });
  });

  it("seats with an explicit tableId in the body when the booking has none", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const tableId = await seedTable("7");
    const id = await createBooking(app, managerCookie);

    const seatRes = await send(app, "POST", `/management-api/bookings/${id}/seat`, managerCookie, {
      tableId,
    });
    expect(seatRes.status).toBe(200);
    const seated = (await listOn(app, managerCookie, "2026-08-20")).find((r) => r.id === id);
    expect(seated?.status).toBe("seated");
  });

  it.each(["cancel", "no-show"])(
    "gives the freed table to the waiting booking after %s",
    async (action) => {
      const { ctx, managerCookie, core } = await setupVenue();
      const app = mountApp(ctx);
      const tableId = await seedTable();
      core.bookingRoom.read = async (_, { arrivals }) => ({
        layoutOf: new Map([...arrivals.keys()].map((key) => [key, "floor"])),
        layouts: new Map([
          [
            "floor",
            { units: [{ tableIds: [tableId], zoneId: "room", seats: 4, order: 0 }], tables: [] },
          ],
        ]),
        inUse: [],
      });
      const bookingDate = "2030-01-05";
      const id = await createBooking(app, managerCookie, { bookingDate, tableId });
      const waiting = await createBooking(app, managerCookie, { bookingDate });
      const held = () =>
        suite.db
          .select({ tableId: bookingTables.tableId })
          .from(bookingTables)
          .where(eq(bookingTables.bookingId, waiting));
      expect(await held()).toEqual([]);
      const res = await send(
        app,
        "POST",
        `/management-api/bookings/${id}/${action}`,
        managerCookie,
        { payments: [] },
      );
      expect(res.status).toBe(200);
      expect(await held()).toEqual([{ tableId }]);
    },
  );

  it("commits cancellation before a failed attempt to rearrange the room", async () => {
    const { ctx, managerCookie, core } = await setupVenue();
    const app = mountApp(ctx);
    const id = await createBooking(app, managerCookie);
    await createBooking(app, managerCookie);
    let seen: string | undefined;
    core.bookingRoom.read = async () => {
      const [row] = await suite.db.select().from(bookings).where(eq(bookings.id, id));
      seen = row?.status;
      throw new Error("floor unavailable");
    };
    const res = await send(app, "POST", `/management-api/bookings/${id}/cancel`, managerCookie, {
      payments: [],
    });
    expect(res.status).toBe(200);
    expect(seen).toBe("cancelled");
    expect((await listOn(app, managerCookie, "2026-08-20")).find((b) => b.id === id)?.status).toBe(
      "cancelled",
    );
  });

  it("cancels a booking (200) and reflects it in the day list", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await createBooking(app, managerCookie);
    const res = await send(app, "POST", `/management-api/bookings/${id}/cancel`, managerCookie, {
      payments: [],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ correctives: [] });
    const row = (await listOn(app, managerCookie, "2026-08-20")).find((r) => r.id === id);
    expect(row?.status).toBe("cancelled");
  });

  it("marks a booking no-show (200)", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await createBooking(app, managerCookie);
    const res = await send(app, "POST", `/management-api/bookings/${id}/no-show`, managerCookie, {
      payments: [],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ correctives: [] });
    const row = (await listOn(app, managerCookie, "2026-08-20")).find((r) => r.id === id);
    expect(row?.status).toBe("no_show");
  });

  it("completes a seated booking (204)", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const tableId = await seedTable();
    const id = await createBooking(app, managerCookie, { tableId });
    await send(app, "POST", `/management-api/bookings/${id}/seat`, managerCookie, {});
    const res = await send(
      app,
      "POST",
      `/management-api/bookings/${id}/complete`,
      managerCookie,
      {},
    );
    expect(res.status).toBe(204);
    const row = (await listOn(app, managerCookie, "2026-08-20")).find((r) => r.id === id);
    expect(row?.status).toBe("completed");
  });

  it("refuses every booking route to a staff-role session — 403 authorization.not_permitted", async () => {
    const { ctx, managerCookie, staffCookie } = await setupVenue();
    const app = mountApp(ctx);
    // An id that exists, so the refusal is the gate and not a not_found masking it.
    const id = await createBooking(app, managerCookie);

    const expect403 = async (res: Response) => {
      expect(res.status).toBe(403);
      expect((await res.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });
    };

    await expect403(
      await send(app, "GET", "/management-api/bookings?date=2026-08-20", staffCookie),
    );
    await expect403(
      await send(app, "POST", "/management-api/bookings", staffCookie, bookingBody()),
    );
    await expect403(
      await send(app, "PATCH", `/management-api/bookings/${id}`, staffCookie, { partySize: 3 }),
    );
    await expect403(
      await send(app, "POST", `/management-api/bookings/${id}/seat`, staffCookie, {}),
    );
    await expect403(
      await send(app, "POST", `/management-api/bookings/${id}/cancel`, staffCookie, {
        payments: [],
      }),
    );
    await expect403(
      await send(app, "POST", `/management-api/bookings/${id}/no-show`, staffCookie, {
        payments: [],
      }),
    );
    await expect403(
      await send(app, "POST", `/management-api/bookings/${id}/complete`, staffCookie, {}),
    );
  });

  it("rejects an unauthenticated request → 401 management_session.required", async () => {
    const { ctx } = await setupVenue();
    const app = mountApp(ctx);
    const res = await send(app, "POST", "/management-api/bookings", "", bookingBody());
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management_session.required" },
    });
  });

  it("rejects a non-positive party size → 400 booking.invalid", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const res = await send(
      app,
      "POST",
      "/management-api/bookings",
      managerCookie,
      bookingBody({ partySize: 0 }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "booking.invalid", params: { partySize: 0 } },
    });
  });

  it("rejects an empty PATCH body → 400 management.request_invalid", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await createBooking(app, managerCookie);
    const res = await send(app, "PATCH", `/management-api/bookings/${id}`, managerCookie, {});
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "patch" } },
    });
  });

  it("rejects a non-uuid :id → 400 shared.invalid_id", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const res = await send(
      app,
      "POST",
      "/management-api/bookings/not-a-uuid/cancel",
      managerCookie,
      {},
    );
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "shared.invalid_id", params: { kind: "BookingId" } },
    });
  });

  it("rejects an illegal lifecycle transition → 409 booking.invalid_transition", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await createBooking(app, managerCookie);
    // A booking is `booked`; only a `seated` one may complete, so this is an illegal move.
    const res = await send(
      app,
      "POST",
      `/management-api/bookings/${id}/complete`,
      managerCookie,
      {},
    );
    expect(res.status).toBe(409);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "booking.invalid_transition", params: { bookingId: id } },
    });
  });

  it("404s a lifecycle move on an absent booking → booking.not_found", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const absent = "00000000-0000-0000-0000-000000000000";
    const res = await send(
      app,
      "POST",
      `/management-api/bookings/${absent}/cancel`,
      managerCookie,
      { payments: [] },
    );
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "booking.not_found", params: { bookingId: absent } },
    });
  });

  describe("a guest's email, language and allergens", () => {
    const setup = async () => {
      const { ctx, managerCookie } = await setupVenue();
      const app = mountApp(ctx);
      return {
        create: (fields: Record<string, unknown>) => createBooking(app, managerCookie, fields),
        post: (fields: Record<string, unknown>) =>
          send(app, "POST", "/management-api/bookings", managerCookie, bookingBody(fields)),
        patch: (id: string, fields: Record<string, unknown>) =>
          send(app, "PATCH", `/management-api/bookings/${id}`, managerCookie, fields),
        stored: async (id: string) =>
          (await listOn(app, managerCookie, "2026-08-20")).find((row) => row.id === id),
      };
    };
    const set = (id: string, fields: Partial<typeof bookings.$inferInsert>) =>
      suite.db.update(bookings).set(fields).where(eq(bookings.id, id));
    const refusal = (field: string) => ({
      error: { code: "management.request_invalid", params: { field } },
    });
    const given = { email: "ann@example.com", language: "es", allergens: ["nuts", "milk"] };

    it("stores them on a create, and never a source staff send", async () => {
      const { create, stored } = await setup();
      const id = await create({ ...given, email: " ann@example.com ", source: "online" });
      expect(await stored(id)).toMatchObject({ ...given, source: "staff" });
    });

    it.each([
      [{}, null],
      [{ email: null, language: null, allergens: null }, null],
      [{ email: "", language: "", allergens: [] }, []],
    ])("stores nothing for %j but an answered No", async (fields, allergens) => {
      const { create, stored } = await setup();
      expect(await stored(await create(fields))).toMatchObject({
        email: null,
        language: null,
        allergens,
      });
    });

    it("changes only the ones an edit names", async () => {
      const { create, patch, stored } = await setup();
      const id = await create(given);
      expect((await patch(id, { allergens: [] })).status).toBe(204);
      expect(await stored(id)).toMatchObject({ ...given, allergens: [] });
      expect((await patch(id, { email: " bea@example.com " })).status).toBe(204);
      expect(await stored(id)).toMatchObject({ email: "bea@example.com", language: "es" });
      expect((await patch(id, { email: "", language: "", allergens: null })).status).toBe(204);
      expect(await stored(id)).toMatchObject({ email: null, language: null, allergens: null });
      expect((await patch(id, { email: "ann@example.com", language: "es" })).status).toBe(204);
      expect(await stored(id)).toMatchObject({ email: "ann@example.com", language: "es" });
      expect(await (await patch(id, { source: "online" })).json()).toEqual(refusal("patch"));
    });

    it("refuses a wrong one by its field and stores nothing", async () => {
      const { create, post, patch, stored } = await setup();
      const id = await create(given);
      for (const [field, values] of Object.entries({
        email: ["ann", 1, `${"a".repeat(309)}@example.com`],
        language: ["de", "es ", 1],
        allergens: ["nuts", ["pollen"], ["nuts", "nuts"], [1]],
      }))
        for (const value of values)
          for (const answer of [
            await post({ ...given, [field]: value }),
            await patch(id, { [field]: value }),
          ]) {
            expect(answer.status, `${field} ${JSON.stringify(value)}`).toBe(400);
            expect(await answer.json()).toEqual(refusal(field));
          }
      expect(await stored(id)).toMatchObject(given);
      expect(await suite.db.select().from(bookings)).toHaveLength(1);
    });

    it("needs a language with an email, on the booking as the save leaves it", async () => {
      const { create, post, patch } = await setup();
      const refused = async (answer: Response) => {
        expect(answer.status).toBe(400);
        expect(await answer.json()).toEqual(refusal("language"));
      };
      await refused(await post({ email: given.email }));
      await refused(await patch(await create({}), { email: given.email }));
      await refused(await patch(await create(given), { language: null }));
      expect((await patch(await create({ language: "es" }), { email: given.email })).status).toBe(
        204,
      );
    });

    it("lets an edit pass over an older booking's email without a language", async () => {
      const { create, patch, stored } = await setup();
      const id = await create({});
      await set(id, { email: given.email });
      expect((await patch(id, { notes: "Window" })).status).toBe(204);
      expect(
        (await patch(id, { email: given.email, language: null, notes: "Terrace" })).status,
      ).toBe(204);
      expect(await stored(id)).toMatchObject({ email: given.email, notes: "Terrace" });
      expect(await (await patch(id, { email: "bea@example.com" })).json()).toEqual(
        refusal("language"),
      );
    });

    it("keeps a stored language the venue no longer offers, but takes no other", async () => {
      const { create, patch, stored } = await setup();
      const id = await create({});
      await set(id, { language: "fr" });
      expect((await patch(id, { language: "fr", email: given.email })).status).toBe(204);
      expect(await stored(id)).toMatchObject({ language: "fr", email: given.email });
      expect(await (await patch(id, { language: "de" })).json()).toEqual(refusal("language"));
    });
  });

  it("400s a missing or malformed date query → management.request_invalid", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    for (const path of ["/management-api/bookings", "/management-api/bookings?date=2026-13-40"]) {
      const res = await send(app, "GET", path, managerCookie);
      expect(res.status).toBe(400);
      expect((await res.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "date" } },
      });
    }
  });

  it("400s malformed create-body fields via the request screens", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const bad: Record<string, unknown>[] = [
      { bookingDate: "2026-99-99" }, // requirePeriod
      { bookingTime: "7pm" }, // requireTime bad format
      { bookingTime: 2000 }, // requireTime non-string
      { partySize: 2.5 }, // requireInteger non-integer
      { partySize: "four" }, // requireInteger non-number
      { contactName: 42 }, // requireString non-string
      { contactPhone: 600 }, // requireString on optional
      { notes: [] }, // requireString on optional
      { tableId: "not-a-uuid" }, // requireBodyUuid
    ];
    for (const override of bad) {
      const res = await send(
        app,
        "POST",
        "/management-api/bookings",
        managerCookie,
        bookingBody(override),
      );
      expect(res.status).toBe(400);
      expect((await res.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "management.request_invalid" },
      });
    }
  });

  it("400s an out-of-range but well-shaped bookingTime at the screen, never a downstream 500", async () => {
    // The screen is the only refusal: the column is plain text and would store `25:61`.
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);

    const bad = await send(
      app,
      "POST",
      "/management-api/bookings",
      managerCookie,
      bookingBody({ bookingTime: "25:61" }),
    );
    expect(bad.status).toBe(400);
    expect((await bad.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "bookingTime" } },
    });

    const good = await send(
      app,
      "POST",
      "/management-api/bookings",
      managerCookie,
      bookingBody({ bookingTime: "20:00" }),
    );
    expect(good.status).toBe(201);
  });

  it("accepts an explicit null for the blank optionals a create body carries (the real-form shape)", async () => {
    // The dashboard's form sends a blank optional as explicit `null` (`./dashboard/booking-form.ts`).
    // On a create there is no prior value to clear, so `null` means absent.
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const res = await send(app, "POST", "/management-api/bookings", managerCookie, {
      ...bookingBody(),
      contactPhone: null,
      notes: null,
      tableId: null,
    });
    expect(res.status).toBe(201);
    const id = ((await res.json()) as { id: string }).id;

    const listRes = await send(
      app,
      "GET",
      "/management-api/bookings?date=2026-08-20",
      managerCookie,
    );
    expect(listRes.status).toBe(200);
    const row = ((await listRes.json()) as Array<Record<string, unknown>>).find((r) => r.id === id);
    expect(row).toMatchObject({
      status: "booked",
      contactPhone: null,
      notes: null,
      tables: [],
    });
  });
});

// A mounted route answers through the `run` error boundary as JSON even when it 404s, so an unmounted
// route is told apart by the absence of `application/json`, not by the status alone.
describe("routes seat inversion — deletion proof", () => {
  const UUID = "00000000-0000-4000-8000-000000000000";
  const SEVEN: [method: "GET" | "POST" | "PATCH", path: string][] = [
    ["GET", "/management-api/bookings?date=2026-08-20"],
    ["POST", "/management-api/bookings"],
    ["PATCH", `/management-api/bookings/${UUID}`],
    ["POST", `/management-api/bookings/${UUID}/seat`],
    ["POST", `/management-api/bookings/${UUID}/cancel`],
    ["POST", `/management-api/bookings/${UUID}/no-show`],
    ["POST", `/management-api/bookings/${UUID}/complete`],
  ];

  it("with the bookings descriptor's `routes` omitted, all seven routes fall through to a plain 404", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const modules: { routes?: typeof BOOKINGS_ROUTES }[] = [{}];
    const app = new Hono();
    for (const m of modules) m.routes?.mount(app, ctx, noopLog);
    for (const [method, path] of SEVEN) {
      const res = await send(app, method, path, managerCookie, method === "GET" ? undefined : {});
      expect(res.status, `${method} ${path}`).toBe(404);
      expect(res.headers.get("content-type") ?? "", `${method} ${path}`).not.toContain(
        "application/json",
      );
    }
  });

  it("positive control: WITH the `routes` seat present, none of the seven is an unmounted 404", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const modules: { routes?: typeof BOOKINGS_ROUTES }[] = [{ routes: BOOKINGS_ROUTES }];
    const app = new Hono();
    for (const m of modules) m.routes?.mount(app, ctx, noopLog);
    for (const [method, path] of SEVEN) {
      const res = await send(app, method, path, managerCookie, method === "GET" ? undefined : {});
      expect(res.headers.get("content-type") ?? "", `${method} ${path}`).toContain(
        "application/json",
      );
    }
  });
});

describe("Bookings API: a booking's payments", () => {
  const ACME = {
    taxId: "B12345674",
    legalName: "Acme SL",
    address: "Calle Mayor 2, 28013 Madrid, Madrid",
    countryCode: "ES",
  };
  const E1 = {
    amount: "1000.00",
    place: "outside_waitron",
    receivedOn: "2026-12-05",
    invoice: { kind: "full", recipient: ACME },
  };
  const e1 = () => ({ ...E1, submissionId: randomUUID() });

  async function acmeBooking(app: Hono, cookie: string): Promise<string> {
    return createBooking(app, cookie, {
      bookingDate: "2026-12-14",
      bookingTime: "21:00",
      partySize: 40,
      contactName: "Acme SL",
    });
  }

  it("records a payment as the signed-in manager and lists it on its booking", async () => {
    const { ctx, core, managerId, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await acmeBooking(app, managerCookie);
    const res = await send(app, "POST", `/management-api/bookings/${id}/payments`, managerCookie, {
      ...e1(),
      note: "  Bank transfer 28 Dec ",
      recordedBy: "00000000-0000-4000-8000-000000000000",
    });
    expect(res.status).toBe(201);
    const { saleId } = (await res.json()) as { saleId: string };
    expect(core.issued[0]).not.toHaveProperty("purpose");
    expect(core.issued).toEqual([
      expect.objectContaining({
        bookingId: id,
        amount: "1000.00",
        place: "outside_waitron",
        note: "Bank transfer 28 Dec",
        receivedOn: "2026-12-05",
        invoice: { kind: "full", recipient: ACME },
        operatorId: managerId,
      }),
    ]);
    const listed = await send(
      app,
      "GET",
      "/management-api/bookings?date=2026-12-14",
      managerCookie,
    );
    expect(((await listed.json()) as { payments: unknown[] }[])[0]!.payments).toEqual([
      {
        saleId,
        place: "outside_waitron",
        documentSaleId: saleId,
        invoiceNumber: "F/1",
        issuedOn: "2026-12-07",
        total: "1000.00",
        kind: "full",
        waiting: true,
        left: "1000.00",
        outcome: null,
        correctiveGoes: "none",
        usedOn: null,
      },
    ]);
  });

  it.each(["seat", "complete", "no-show", "cancel", "payments"])(
    "409s %s on a guest's request with booking.invalid_transition",
    async (action) => {
      const { ctx, core, managerCookie } = await setupVenue();
      const app = mountApp(ctx);
      const tableId = await seedTable();
      const id = await createBooking(app, managerCookie, { tableId });
      await suite.db.update(bookings).set({ status: "requested" }).where(eq(bookings.id, id));
      const path = `/management-api/bookings/${id}/${action}`;
      const closes = action === "no-show" || action === "cancel";
      const body = action === "payments" ? e1() : closes ? { payments: [] } : {};
      const res = await send(app, "POST", path, managerCookie, body);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({
        error: { code: "booking.invalid_transition", params: { bookingId: id } },
      });
      expect(await listOn(app, managerCookie, "2026-08-20")).toMatchObject([
        { id, status: "requested", tabId: null, payments: [] },
      ]);
      expect(core.issued).toEqual([]);
    },
  );

  it("refuses a person without booking.manage and issues nothing", async () => {
    const { ctx, core, managerCookie, staffCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await acmeBooking(app, managerCookie);
    const res = await send(
      app,
      "POST",
      `/management-api/bookings/${id}/payments`,
      staffCookie,
      e1(),
    );
    expect(res.status).toBe(403);
    expect(core.issued).toEqual([]);
  });

  it.each([
    ["amount", { amount: "0.00" }],
    ["amount", { amount: "-5.00" }],
    ["amount", { amount: "10.5" }],
    ["amount", { amount: 1000 }],
    ["place", { place: undefined }],
    ["place", { place: "none" }],
    ["note", { note: 123 }],
    ["note", { note: "x".repeat(201) }],
    ["receivedOn", { receivedOn: "5/12/2026" }],
    ["invoice", { invoice: { kind: "receipt" } }],
    ["invoice.recipient", { invoice: { kind: "full" } }],
    ["submissionId", { submissionId: "1" }],
  ] as const)("refuses a bad %s and issues nothing", async (field, change) => {
    const { ctx, core, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await acmeBooking(app, managerCookie);
    const res = await send(app, "POST", `/management-api/bookings/${id}/payments`, managerCookie, {
      ...e1(),
      ...change,
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "management.request_invalid", params: { field } },
    });
    expect(core.issued).toEqual([]);
  });

  it.each([
    ["a simplified invoice", { kind: "ticket" }],
    [
      "a full invoice to a foreign recipient",
      {
        kind: "full",
        recipient: {
          ...ACME,
          identifierType: "02",
          identifierCountryCode: "FR",
          countryCode: "FR",
        },
      },
    ],
  ])("issues %s as requested", async (_case, invoice) => {
    const { ctx, core, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await acmeBooking(app, managerCookie);
    const res = await send(app, "POST", `/management-api/bookings/${id}/payments`, managerCookie, {
      ...e1(),
      invoice,
    });
    expect(res.status).toBe(201);
    expect(core.issued).toEqual([expect.objectContaining({ bookingId: id, invoice })]);
  });

  it.each([
    ["invoice", { invoice: "full" }],
    ["invoice.recipient", { invoice: { kind: "full", recipient: "Acme SL" } }],
    ["invoice.recipient", { invoice: { kind: "full", recipient: { ...ACME, legalName: 7 } } }],
    ["invoice.recipient", { invoice: { kind: "full", recipient: { ...ACME, identifierType: 2 } } }],
  ] as const)("refuses a malformed %s and issues nothing", async (field, change) => {
    const { ctx, core, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await acmeBooking(app, managerCookie);
    const res = await send(app, "POST", `/management-api/bookings/${id}/payments`, managerCookie, {
      ...e1(),
      ...change,
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "management.request_invalid", params: { field } },
    });
    expect(core.issued).toEqual([]);
  });

  it("emails a booking's own payment as the signed-in manager, and refuses another booking's sale", async () => {
    const { ctx, core, managerId, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await acmeBooking(app, managerCookie);
    const other = await acmeBooking(app, managerCookie);
    const pay = async (bookingId: string) => {
      const res = await send(
        app,
        "POST",
        `/management-api/bookings/${bookingId}/payments`,
        managerCookie,
        e1(),
      );
      return ((await res.json()) as { saleId: string }).saleId;
    };
    const saleId = await pay(id);
    const otherSale = await pay(other);
    const requestKey = "11111111-1111-4111-8111-111111111111";
    const body = { requestKey, recipient: "accounts@acme.example" };

    const sent = await send(
      app,
      "POST",
      `/management-api/bookings/${id}/payments/${saleId}/invoice-deliveries`,
      managerCookie,
      body,
    );
    expect(sent.status).toBe(200);
    expect(await sent.json()).toEqual({ id: expect.any(String), status: "queued" });
    expect(core.emailed).toEqual([
      { saleId, requestKey, personId: managerId, recipient: "accounts@acme.example" },
    ]);

    const refused = await send(
      app,
      "POST",
      `/management-api/bookings/${id}/payments/${otherSale}/invoice-deliveries`,
      managerCookie,
      body,
    );
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "saleId" } },
    });
    expect(core.emailed).toHaveLength(1);
  });

  it("answers 409 invoice_delivery.active when the payment's print is still waiting", async () => {
    const { ctx, core, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await acmeBooking(app, managerCookie);
    const paid = await send(
      app,
      "POST",
      `/management-api/bookings/${id}/payments`,
      managerCookie,
      e1(),
    );
    const { saleId } = (await paid.json()) as { saleId: string };
    core.bookingAdvances.emailBookingAdvance = () =>
      Promise.reject(new AppError("invoice_delivery.active" as never, {} as never));
    const refused = await send(
      app,
      "POST",
      `/management-api/bookings/${id}/payments/${saleId}/invoice-deliveries`,
      managerCookie,
      { requestKey: "11111111-1111-4111-8111-111111111111", recipient: "accounts@acme.example" },
    );
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: "invoice_delivery.active", params: {} },
    });
  });

  it("answers 500 settings.invalid when the stored venue printers document cannot be read", async () => {
    const { ctx, core, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await acmeBooking(app, managerCookie);
    await send(app, "POST", `/management-api/bookings/${id}/payments`, managerCookie, e1());
    const params = { module: "venue_printers", field: "receiptPrinterId" };
    core.bookingAdvances.describeAdvances = () =>
      Promise.reject(new AppError("settings.invalid", params));
    const res = await send(app, "GET", `/management-api/bookings?date=2026-12-14`, managerCookie);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: "settings.invalid", params } });
  });

  const PRINTER_ID = "abcdefab-1111-4111-8111-111111111111";
  const OFFICE = { id: PRINTER_ID, name: "Office", paper: "a4", switchedOff: false } as const;
  const NO_WAY = { printers: [], startsOn: null };

  it.each([
    [
      { medium: "print", printerId: PRINTER_ID.toUpperCase() },
      { medium: "print", printerId: PRINTER_ID },
    ],
    [
      { medium: "email", recipient: " ana@example.com " },
      { medium: "email", recipient: "ana@example.com" },
    ],
  ])("asks core to send the document the way staff chose: %o", async (delivery, sent) => {
    const { ctx, core, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await acmeBooking(app, managerCookie);
    const res = await send(app, "POST", `/management-api/bookings/${id}/payments`, managerCookie, {
      ...e1(),
      delivery,
    });
    expect(res.status).toBe(201);
    expect(core.issued.map((req) => req.delivery)).toEqual([sent]);
  });

  it.each([
    ["delivery", "print"],
    ["delivery", { medium: "none" }],
    ["delivery.printerId", { medium: "print", printerId: "1" }],
    ["delivery.recipient", { medium: "email", recipient: "not an address" }],
    ["delivery.recipient", { medium: "email" }],
  ])("refuses a malformed %s and issues nothing", async (field, delivery) => {
    const { ctx, core, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await acmeBooking(app, managerCookie);
    const res = await send(app, "POST", `/management-api/bookings/${id}/payments`, managerCookie, {
      ...e1(),
      delivery,
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "management.request_invalid", params: { field } },
    });
    expect(core.issued).toEqual([]);
  });

  it.each([
    ["neither way", "ticket", "recorded", {}],
    ["only an A4 printer", "ticket", "recorded", { invoice: "office" }],
    ["only an A4 printer", "full", "refused", { invoice: "office" }],
    ["email", "ticket", "refused", { emailAvailable: true }],
  ] as const)("with %s, a %s payment naming no way is %s", async (_, kind, outcome, works) => {
    const { ctx, core, managerCookie } = await setupVenue();
    core.ways = {
      drawers: [],
      receipt: NO_WAY,
      invoice: "invoice" in works ? { printers: [OFFICE], startsOn: PRINTER_ID } : NO_WAY,
      emailAvailable: "emailAvailable" in works,
    };
    const app = mountApp(ctx);
    const id = await acmeBooking(app, managerCookie);
    const res = await send(app, "POST", `/management-api/bookings/${id}/payments`, managerCookie, {
      ...e1(),
      ...(kind === "ticket" && { invoice: { kind } }),
    });
    if (outcome === "recorded") {
      expect(res.status).toBe(201);
      expect(core.issued.map((req) => req.delivery)).toEqual([null]);
    } else {
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "delivery" } },
      });
      expect(core.issued).toEqual([]);
    }
  });

  it.each([
    ["invoice_delivery.printer_invalid", "delivery.printerId"],
    ["invoice_delivery.email_unavailable", "delivery.recipient"],
  ] as const)("answers 409 %s naming %s when core refuses the way", async (code, field) => {
    const { ctx, core, managerCookie } = await setupVenue();
    core.bookingAdvances.issueBookingAdvance = () =>
      Promise.reject(new AppError(code as never, { field } as never));
    const app = mountApp(ctx);
    const id = await acmeBooking(app, managerCookie);
    const res = await send(app, "POST", `/management-api/bookings/${id}/payments`, managerCookie, {
      ...e1(),
      delivery: { medium: "print", printerId: PRINTER_ID },
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: { code, params: { field } } });
  });

  it("reads the ways a payment's document can go, for the booking's table", async () => {
    const { ctx, core, managerCookie } = await setupVenue();
    core.ways = {
      drawers: [],
      receipt: NO_WAY,
      invoice: { printers: [OFFICE], startsOn: PRINTER_ID },
      emailAvailable: true,
    };
    const app = mountApp(ctx);
    const tableId = await seedTable();
    const id = await createBooking(app, managerCookie, {
      bookingDate: "2026-12-14",
      bookingTime: "21:00",
      partySize: 40,
      contactName: "Acme SL",
      tableId,
    });
    const res = await send(
      app,
      "GET",
      `/management-api/bookings/${id}/payment-delivery`,
      managerCookie,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(core.ways);
    expect(core.waysAsked).toEqual([tableId]);
  });

  it("refuses that read without booking.manage, and for an unknown booking", async () => {
    const { ctx, core, managerCookie, staffCookie } = await setupVenue();
    const app = mountApp(ctx);
    const read = (id: string, cookie: string) =>
      send(app, "GET", `/management-api/bookings/${id}/payment-delivery`, cookie);
    expect((await read(await acmeBooking(app, managerCookie), staffCookie)).status).toBe(403);
    const unknown = await read(randomUUID(), managerCookie);
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { code: "booking.not_found" } });
    expect(core.waysAsked).toEqual([]);
  });

  it("answers one booking by its id as the day's list does, and not found for another id", async () => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const read = (id: string) => send(app, "GET", `/management-api/bookings/${id}`, managerCookie);
    const id = await acmeBooking(app, managerCookie);
    await acmeBooking(app, managerCookie);
    await send(app, "POST", `/management-api/bookings/${id}/payments`, managerCookie, e1());
    const booking = (await (await read(id)).json()) as BookingRow & { bookingDate: string };
    expect(booking).toMatchObject({
      id,
      payments: [{ total: "1000.00" }],
      seatDay: {
        startAt: "2026-12-14T05:00:00.000Z",
        endAt: "2026-12-15T05:00:00.000Z",
      },
    });
    const listed = await listOn(app, managerCookie, booking.bookingDate);
    expect(listed.find((row) => row.id === id)).toEqual({
      ...booking,
      diary: {
        department: "Test floor department",
        period: null,
        sitting: null,
        timeZone: "Europe/Madrid",
      },
    });
    const absent = randomUUID();
    const res = await read(absent);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: "booking.not_found", params: { bookingId: absent } },
    });
    expect((await read("nobody")).status).toBe(400);
  });

  it("needs the bookings permission to read one booking by its id", async () => {
    const { ctx, managerCookie, staffCookie } = await setupVenue();
    const app = mountApp(ctx);
    for (const id of [await acmeBooking(app, managerCookie), randomUUID()]) {
      const res = await send(app, "GET", `/management-api/bookings/${id}`, staffCookie);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    }
  });

  it("refuses an email request with no valid address and sends nothing", async () => {
    const { ctx, core, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const id = await acmeBooking(app, managerCookie);
    const res = await send(
      app,
      "POST",
      `/management-api/bookings/${id}/payments`,
      managerCookie,
      e1(),
    );
    const { saleId } = (await res.json()) as { saleId: string };
    const refused = await send(
      app,
      "POST",
      `/management-api/bookings/${id}/payments/${saleId}/invoice-deliveries`,
      managerCookie,
      { requestKey: "11111111-1111-4111-8111-111111111111", recipient: "not an address" },
    );
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "recipient" } },
    });
    expect(core.emailed).toEqual([]);
  });
});

describe("Bookings API: no-show and cancel with a waiting payment", () => {
  const ticket = () => ({
    amount: "40.00",
    place: "outside_waitron",
    receivedOn: "2026-08-10",
    invoice: { kind: "ticket" },
    submissionId: randomUUID(),
  });

  async function paidBooking() {
    const venue = await setupVenue();
    const filings: string[] = [];
    const withIssuance = venue.core.bookingAdvances.withIssuance;
    venue.core.bookingAdvances.withIssuance = (db, fn) => {
      filings.push("withIssuance");
      return withIssuance(db, fn);
    };
    const app = mountApp(venue.ctx);
    const id = await createBooking(app, venue.managerCookie);
    const paid = await send(
      app,
      "POST",
      `/management-api/bookings/${id}/payments`,
      venue.managerCookie,
      ticket(),
    );
    expect(paid.status).toBe(201);
    const { saleId } = (await paid.json()) as { saleId: string };
    filings.length = 0;
    const listed = (await listOn(app, venue.managerCookie, "2026-08-20")).find((r) => r.id === id)!;
    const payments = (
      listed as unknown as { payments: { saleId: string; left: string; invoiceNumber: string }[] }
    ).payments.map(({ saleId, left, invoiceNumber }) => ({ saleId, amount: left, invoiceNumber }));
    const statusOf = async () =>
      (await listOn(app, venue.managerCookie, "2026-08-20")).find((r) => r.id === id)!.status;
    return { ...venue, app, id, saleId, payments, filings, statusOf };
  }

  const sessionOf = (cookie: string) => cookie.split("=")[1]!;

  it("a booking manager without sale.refund can keep a deposit but cannot return it", async () => {
    const { app, core, id, saleId, payments, managerCookie, statusOf } = await paidBooking();
    await withTransaction(suite.db, (tx) =>
      removeBuiltInPermissionForTest(tx, "manager", "sale.refund"),
    );
    const base = `/management-api/bookings/${id}`;
    const refund = { payments, deposit: "give_back", place: "outside_waitron" };
    for (const [suffix, body] of [
      [`payments/${saleId}/give-back`, { ...payments[0], place: "outside_waitron" }],
      ["cancel", refund],
      ["no-show", refund],
    ] as const) {
      const res = await send(app, "POST", `${base}/${suffix}`, managerCookie, body);
      expect(res.status, suffix).toBe(403);
      expect(await res.json()).toMatchObject({
        error: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
      });
    }
    expect(core.credited).toEqual([]);
    expect(await statusOf()).toBe("booked");
    const kept = await send(app, "POST", `${base}/cancel`, managerCookie, {
      payments,
      deposit: "keep",
    });
    expect(kept.status).toBe(200);
    expect(core.credited).toMatchObject([{ outcome: "kept" }]);
  });

  it("no-show with keep credits the waiting payment as kept, for the signed-in manager, inside the seat's withIssuance", async () => {
    const { app, core, id, saleId, payments, filings, managerCookie, managerId, statusOf } =
      await paidBooking();
    const res = await send(app, "POST", `/management-api/bookings/${id}/no-show`, managerCookie, {
      payments,
      note: "Discarded",
      place: "outside_waitron",
      deposit: "keep",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      correctives: [{ saleId, invoiceNumber: "R/1", emailed: false }],
    });
    expect(filings).toEqual(["withIssuance"]);
    expect(core.credited).toEqual([
      {
        saleIds: [saleId],
        payments,
        outcome: "kept",
        authz: { managementSessionId: sessionOf(managerCookie) },
        personId: managerId,
      },
    ]);
    expect(await statusOf()).toBe("no_show");
  });

  it.each(["cancel", "no-show"])(
    "%s naming payments with no choice, or one it does not know, is refused field deposit and stays booked",
    async (verb) => {
      const { app, core, id, payments, managerCookie, statusOf, filings } = await paidBooking();
      for (const body of [
        { payments },
        { payments, deposit: null },
        { payments, deposit: "maybe" },
      ]) {
        const res = await send(
          app,
          "POST",
          `/management-api/bookings/${id}/${verb}`,
          managerCookie,
          body,
        );
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({
          error: { code: "management.request_invalid", params: { field: "deposit" } },
        });
      }
      expect(filings).toEqual([]);
      expect(core.credited).toEqual([]);
      expect(await statusOf()).toBe("booked");
    },
  );

  it.each(["cancel", "no-show"])(
    "%s answers each corrective's number and whether its email went, as core reports them",
    async (verb) => {
      const { app, core, id, saleId, payments, managerCookie } = await paidBooking();
      const credit = core.bookingAdvances.creditBookingAdvances;
      core.bookingAdvances.creditBookingAdvances = async (tx, req) =>
        (await credit(tx, req)).map((each) => ({ ...each, invoiceNumber: "FR/9", emailed: true }));
      const res = await send(app, "POST", `/management-api/bookings/${id}/${verb}`, managerCookie, {
        payments,
        deposit: "keep",
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        correctives: [{ saleId, invoiceNumber: "FR/9", emailed: true }],
      });
    },
  );

  it("requires a drawer id or Outside before filing any return", async () => {
    const { app, core, id, saleId, payments, managerCookie, filings, statusOf } =
      await paidBooking();
    for (const [suffix, body] of [
      [`payments/${saleId}/give-back`, payments[0]],
      ["cancel", { payments, deposit: "give_back" }],
      ["no-show", { payments, deposit: "give_back", place: "none" }],
    ] as const) {
      const res = await send(
        app,
        "POST",
        `/management-api/bookings/${id}/${suffix}`,
        managerCookie,
        body,
      );
      expect(res.status, suffix).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "place" } },
      });
    }
    expect(filings).toEqual([]);
    expect(core.credited).toEqual([]);
    expect(await statusOf()).toBe("booked");
  });

  it("no-show with give_back credits it as given_back", async () => {
    const { app, core, id, saleId, payments, managerCookie, managerId, statusOf } =
      await paidBooking();
    const res = await send(app, "POST", `/management-api/bookings/${id}/no-show`, managerCookie, {
      payments,
      note: "  SumUp TX123 ",
      deposit: "give_back",
      place: "outside_waitron",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      correctives: [{ saleId, invoiceNumber: "R/1", emailed: false }],
    });
    expect(core.credited).toEqual([
      {
        saleIds: [saleId],
        payments,
        outcome: "given_back",
        place: "outside_waitron",
        note: "SumUp TX123",
        authz: { managementSessionId: sessionOf(managerCookie) },
        personId: managerId,
      },
    ]);
    expect(await statusOf()).toBe("no_show");
  });

  it("cancel with give_back credits it as given_back", async () => {
    const { app, core, id, saleId, payments, managerCookie, managerId, statusOf } =
      await paidBooking();
    const res = await send(app, "POST", `/management-api/bookings/${id}/cancel`, managerCookie, {
      payments,
      note: "   ",
      deposit: "give_back",
      place: "outside_waitron",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      correctives: [{ saleId, invoiceNumber: "R/1", emailed: false }],
    });
    expect(core.credited).toMatchObject([
      { saleIds: [saleId], outcome: "given_back", place: "outside_waitron" },
    ]);
    expect(core.credited).toMatchObject([
      { authz: { managementSessionId: sessionOf(managerCookie) }, personId: managerId },
    ]);
    expect(core.credited[0]?.note).toBeUndefined();
    expect(await statusOf()).toBe("cancelled");
  });

  it.each([
    "sale.correction_not_admitted",
    "sale.correction_history_unusable",
    "invoice_correction.already_open",
    "fiscal.fingerprint_mismatch",
    "fiscal.chain_handed_over",
  ])("a filing refused %s answers 409 and leaves it booked", async (code) => {
    const { app, core, id, payments, managerCookie, statusOf } = await paidBooking();
    core.bookingAdvances.creditBookingAdvances = () =>
      Promise.reject(new AppError(code as never, {} as never));
    const res = await send(app, "POST", `/management-api/bookings/${id}/no-show`, managerCookie, {
      payments,
      deposit: "keep",
    });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(code);
    expect(await statusOf()).toBe("booked");
  });
  it("a close naming payments other than those waiting answers 409 booking.payments_changed and stays booked", async () => {
    const { app, core, id, payments, managerCookie, statusOf } = await paidBooking();
    for (const [verb, body] of [
      ["no-show", { payments: [] }],
      ["no-show", { payments: [{ ...payments[0]!, amount: "30.00" }], deposit: "keep" }],
      ["cancel", { payments: [{ ...payments[0]!, invoiceNumber: "F/9" }], deposit: "keep" }],
    ] as const) {
      const res = await send(
        app,
        "POST",
        `/management-api/bookings/${id}/${verb}`,
        managerCookie,
        body,
      );
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: { code: "booking.payments_changed", params: {} } });
    }
    expect(core.credited).toEqual([]);
    expect(await statusOf()).toBe("booked");
  });

  it.each([
    ["no-show", "unexpected", "body"],
    ["no-show", 7, "body"],
    ["cancel", [], "body"],
    ["no-show", undefined, "payments"],
    ["no-show", {}, "payments"],
    ["cancel", { payments: {} }, "payments"],
    ["cancel", { payments: [null] }, "payments"],
    ["cancel", { payments: [{ saleId: "s", amount: "40", invoiceNumber: "F/1" }] }, "payments"],
    ["cancel", { payments: [{ saleId: "s", amount: "40.00" }] }, "payments"],
    ["cancel", { payments: [{ amount: "40.00", invoiceNumber: "F/1" }] }, "payments"],
    ["cancel", { payments: [], deposit: "keep" }, "deposit"],
    ["cancel", { payments: [], deposit: null }, "deposit"],
    ["no-show", { payments: [], deposit: "keep" }, "deposit"],
    ["no-show", { payments: [], deposit: null }, "deposit"],
  ])("%s with the body %j is refused field %s and stays booked", async (verb, body, field) => {
    const { app, core, id, managerCookie, statusOf, filings } = await paidBooking();
    const res = await send(
      app,
      "POST",
      `/management-api/bookings/${id}/${verb}`,
      managerCookie,
      body,
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "management.request_invalid", params: { field } },
    });
    expect(filings).toEqual([]);
    expect(core.credited).toEqual([]);
    expect(await statusOf()).toBe("booked");
  });

  describe("Refund… gives a waiting payment back", () => {
    const giveBackPath = (id: string, saleId: string) =>
      `/management-api/bookings/${id}/payments/${saleId}/give-back`;

    it("answers 200 with each corrective, crediting it given_back for the signed-in manager inside the seat's withIssuance", async () => {
      const { app, core, id, saleId, payments, filings, managerCookie, managerId, statusOf } =
        await paidBooking();
      const { amount, invoiceNumber } = payments[0]!;
      const drawer = randomUUID();
      const res = await send(app, "POST", giveBackPath(id, saleId), managerCookie, {
        amount,
        invoiceNumber,
        note: "Discarded",
        place: drawer,
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        correctives: [{ saleId, invoiceNumber: "R/1", emailed: false }],
      });
      expect(filings).toEqual(["withIssuance"]);
      expect(core.credited).toEqual([
        {
          saleIds: [saleId],
          payments,
          outcome: "given_back",
          place: drawer,
          authz: { managementSessionId: sessionOf(managerCookie) },
          personId: managerId,
        },
      ]);
      expect(await statusOf()).toBe("booked");
    });

    it("answers each corrective's number and whether its email went, as core reports them", async () => {
      const { app, core, id, saleId, payments, managerCookie } = await paidBooking();
      const credit = core.bookingAdvances.creditBookingAdvances;
      core.bookingAdvances.creditBookingAdvances = async (tx, req) =>
        (await credit(tx, req)).map((each) => ({ ...each, invoiceNumber: "FR/9", emailed: true }));
      const res = await send(app, "POST", giveBackPath(id, saleId), managerCookie, {
        note: " Return 42 ",
        place: "outside_waitron",
        amount: payments[0]!.amount,
        invoiceNumber: payments[0]!.invoiceNumber,
      });
      expect(core.credited[0]?.note).toBe("Return 42");
      expect(await res.json()).toEqual({
        correctives: [{ saleId, invoiceNumber: "FR/9", emailed: true }],
      });
    });

    it("a second press answers 409 advance.not_waiting and credits nothing more", async () => {
      const { app, core, id, saleId, payments, managerCookie } = await paidBooking();
      const body = {
        place: "outside_waitron",
        amount: payments[0]!.amount,
        invoiceNumber: payments[0]!.invoiceNumber,
      };
      expect((await send(app, "POST", giveBackPath(id, saleId), managerCookie, body)).status).toBe(
        200,
      );
      const again = await send(app, "POST", giveBackPath(id, saleId), managerCookie, body);
      expect(again.status).toBe(409);
      expect(await again.json()).toEqual({
        error: { code: "advance.not_waiting", params: { advanceSaleId: saleId } },
      });
      expect(core.credited).toHaveLength(1);
    });

    it("give-back for another booking's sale: management.request_invalid field saleId, seat never called", async () => {
      const { app, core, saleId, payments, managerCookie } = await paidBooking();
      const other = await createBooking(app, managerCookie);
      let asked = 0;
      const giveBack = core.bookingAdvances.giveBackBookingAdvance;
      core.bookingAdvances.giveBackBookingAdvance = (tx, req) => {
        asked += 1;
        return giveBack(tx, req);
      };
      const res = await send(app, "POST", giveBackPath(other, saleId), managerCookie, {
        place: "outside_waitron",
        amount: payments[0]!.amount,
        invoiceNumber: payments[0]!.invoiceNumber,
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "saleId" } },
      });
      expect(asked).toBe(0);
      expect(core.credited).toEqual([]);
    });

    it("without booking.manage: refused 403 and credits nothing", async () => {
      const { app, core, id, saleId, payments, staffCookie } = await paidBooking();
      const res = await send(app, "POST", giveBackPath(id, saleId), staffCookie, {
        place: "outside_waitron",
        amount: payments[0]!.amount,
        invoiceNumber: payments[0]!.invoiceNumber,
      });
      expect(res.status).toBe(403);
      expect(core.credited).toEqual([]);
    });

    it.each([
      [[], "body"],
      [{ invoiceNumber: "F/1" }, "amount"],
      [{ amount: "40", invoiceNumber: "F/1" }, "amount"],
      [{ amount: 40, invoiceNumber: "F/1" }, "amount"],
      [{ amount: "40.00" }, "invoiceNumber"],
      [{ amount: "40.00", invoiceNumber: 1 }, "invoiceNumber"],
    ])("the body %j is refused field %s and credits nothing", async (body, field) => {
      const { app, core, id, saleId, managerCookie, filings } = await paidBooking();
      const res = await send(app, "POST", giveBackPath(id, saleId), managerCookie, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "management.request_invalid", params: { field } },
      });
      expect(filings).toEqual([]);
      expect(core.credited).toEqual([]);
    });
  });
});

it.each(["create", "edit"])(
  "refuses a table outside the requested department on %s",
  async (action) => {
    const { ctx, managerCookie } = await setupVenue();
    const app = mountApp(ctx);
    const tableId = await seedTable();
    const id = action === "edit" ? await createBooking(app, managerCookie, { tableId }) : null;
    const [other] = await suite.db
      .insert(departments)
      .values({ name: "Roof", tradingName: "Roof" })
      .returning();
    const departmentId = other!.id;
    const res = id
      ? await send(app, "PATCH", `/management-api/bookings/${id}`, managerCookie, {
          tableId,
          departmentId,
        })
      : await send(
          app,
          "POST",
          "/management-api/bookings",
          managerCookie,
          bookingBody({ tableId, departmentId }),
        );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "table.not_found", params: { tableId } } });
  },
);

it("requires a department for an unassigned booking when two have tables", async () => {
  const { ctx, managerCookie } = await setupVenue();
  const app = mountApp(ctx);
  const tableId = await seedTable();
  const [roof] = await suite.db
    .insert(departments)
    .values({ name: "Roof", tradingName: "Roof" })
    .returning();
  const zone = await seedZone(suite.db, { name: "Roof", departmentId: roof!.id });
  await suite.db.insert(diningTables).values({ label: "R", zoneId: zone.id, onFloor: true });

  for (const departmentId of [undefined, randomUUID()]) {
    const res = await send(
      app,
      "POST",
      "/management-api/bookings",
      managerCookie,
      bookingBody({ tableId: null, departmentId }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "booking.department_required", params: {} },
    });
  }
  const id = await createBooking(app, managerCookie, { tableId: null, departmentId: roof!.id });
  const seat = await send(app, "POST", `/management-api/bookings/${id}/seat`, managerCookie, {
    tableId,
  });
  expect(seat.status).toBe(400);
  expect(await seat.json()).toEqual({ error: { code: "table.not_found", params: { tableId } } });
  const dining = (await suite.db.select().from(departments)).find((d) => d.isDefault)!;
  const edit = await send(app, "PATCH", `/management-api/bookings/${id}`, managerCookie, {
    departmentId: dining.id,
  });
  expect(edit.status).toBe(204);
  expect(await listOn(app, managerCookie, "2026-08-20")).toMatchObject([
    { id, departmentId: dining.id, tables: [] },
  ]);
});

describe("guest requests", () => {
  it.each(["accept", "decline"] as const)(
    "gates the list and %s and records the session's answer",
    async (action) => {
      const { ctx, core, managerCookie, managerId, staffCookie } = await setupVenue();
      const app = mountApp(ctx);
      const slot = await bookingSlot(suite.db, "2099-01-02", "20:00");
      const id = await withTransaction(suite.db, (tx) =>
        seedBooking(tx, {
          ...slot,
          source: "online",
          status: "requested",
          partySize: 2,
          contactName: "Alex",
          asks: "always",
          email: "alex@example.test",
        }),
      );
      const list = (cookie: string) =>
        send(app, "GET", "/management-api/bookings/requests", cookie);
      const message = "a".repeat(200);
      const answer = (cookie: string, text = message) =>
        send(app, "POST", `/management-api/bookings/${id}/${action}`, cookie, {
          departmentId: slot.departmentId,
          answeredBy: randomUUID(),
          ...(action === "decline" && { message: text }),
        });
      expect((await list(staffCookie)).status).toBe(403);
      expect((await answer(staffCookie)).status).toBe(403);
      expect(await (await list(managerCookie)).json()).toMatchObject([{ id, asks: "always" }]);
      if (action === "decline") {
        const refused = await answer(managerCookie, message + "a");
        expect(refused.status).toBe(400);
        expect(await refused.json()).toMatchObject({
          error: { code: "management.request_invalid", params: { field: "message" } },
        });
      }
      let seen: string | undefined;
      core.bookingRoom.read = async () => {
        seen = (await suite.db.select().from(bookings).where(eq(bookings.id, id)).get())?.status;
        throw new Error("floor unavailable");
      };
      expect((await answer(managerCookie)).status).toBe(204);
      expect(seen).toBe(action === "decline" ? "declined" : undefined);
      expect(await (await list(managerCookie)).json()).toEqual([]);
      expect(await suite.db.select().from(bookings).where(eq(bookings.id, id)).get()).toMatchObject(
        { answeredBy: managerId },
      );
      const mail = await suite.db.select().from(outgoingMail).where(eq(outgoingMail.subjectId, id));
      expect(mail).toContainEqual(
        expect.objectContaining(
          action === "accept"
            ? { kind: "booking_confirmed" }
            : { kind: "booking_declined", params: { message } },
        ),
      );
      const second = await answer(managerCookie);
      expect(second.status).toBe(409);
      expect(await second.json()).toMatchObject({
        error: {
          code: "booking.already_answered",
          params: {
            by: { displayName: expect.stringMatching(/^The Manager /) },
            answer: action === "accept" ? "accepted" : "declined",
          },
        },
      });
    },
  );
});
