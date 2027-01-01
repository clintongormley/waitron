import { bookings, bookingTables } from "./schema/bookings.js";
import { bookingSlot } from "./testing/booking-slot.js";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { sql, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { departments, newId, nowIso, withTransaction, diningTables } from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { AppError } from "@waitron/shared";
import { getBooking } from "./bookings.js";
import { BOOKINGS_TABLE_REMOVAL } from "./table-removal.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";
import "./errors.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });

let db: Database;
beforeAll(() => {
  db = suite.db;
});

async function setupVenue(timeZone = "Europe/Madrid"): Promise<void> {
  await seedVenue(db, {
    name: "Front counter",
    invoiceLocales: ["es-ES"],
    timeZone,
  });
}

async function makeTable(label: string): Promise<string> {
  const zone = await seedZone(db, { name: label });
  const row = await db.execute<{ id: string }>(sql`
    insert into dining_tables (id, created_at, zone_id, label)
    values (${newId()}, ${nowIso()}, ${zone!.id}, ${label})
    returning id`);
  await db.update(diningTables).set({ onFloor: true }).where(eq(diningTables.id, row.rows[0]!.id));
  return row.rows[0]!.id;
}

async function insertBooking(fields: {
  tableId: string;
  date: string;
  time?: string;
  status?: string;
  contact?: string;
}): Promise<string> {
  const personId = await seedPerson(db, { id: "booking-reader" });
  const id = newId();
  const slot = await bookingSlot(db, fields.date, fields.time ?? "20:00:00");
  await db.execute(sql`
    insert into bookings
      (department_id, business_day, arrives_at, until_at, id, created_at, booking_date, booking_time, party_size, contact_name, created_by, status)
    values
      (${slot.departmentId}, ${slot.businessDay}, ${slot.arrivesAt}, ${slot.untilAt}, ${id}, ${nowIso()}, ${fields.date}, ${fields.time ?? "20:00:00"}, 2, ${fields.contact ?? "Ana"}, ${personId}, ${fields.status ?? "booked"})`);
  await db.insert(bookingTables).values({ bookingId: id, tableId: fields.tableId, position: 0 });
  return id;
}

function inTx<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(db, fn);
}

function refusalsOf(tableIds: string[]) {
  return inTx((tx) => BOOKINGS_TABLE_REMOVAL.refuse(tx, tableIds, AFTER_MADRID_MIDNIGHT));
}

// 2026-09-15T22:30:00Z is 00:30 on 2026-09-16 in Madrid (CEST, UTC+2): the venue's today is the
// 16th while the UTC date is still the 15th.
const AFTER_MADRID_MIDNIGHT = new Date("2026-09-15T22:30:00Z");

describe("BOOKINGS_TABLE_REMOVAL.refuse", () => {
  it("refuses while a booking from the venue's today on is booked at the table", async () => {
    await setupVenue();
    const today = await makeTable("T1");
    const later = await makeTable("T2");
    await insertBooking({ tableId: today, date: "2026-09-16" });
    await insertBooking({ tableId: later, date: "2026-10-01" });

    for (const tableId of [today, later]) {
      const err = (await refusalsOf([tableId])).get(tableId);
      expect(err).toBeInstanceOf(AppError);
      expect(err).toMatchObject({ code: "table.booked", params: { tableId } });
    }
  });

  it("keeps a table for a late guest after midnight until the end of its stay", async () => {
    await setupVenue();
    const id = await makeTable("Seven");
    const booking = await insertBooking({ tableId: id, date: "2026-09-15", time: "23:50:00" });
    await db.execute(
      sql`update bookings set arrives_at='2026-09-15T21:50:00.000Z', until_at='2026-09-15T23:50:00.000Z' where id=${booking}`,
    );
    const protectedAt = (now: string) =>
      inTx((tx) => BOOKINGS_TABLE_REMOVAL.refuse(tx, [id], new Date(now)));
    expect((await protectedAt("2026-09-15T23:49:59.999Z")).has(id)).toBe(true);
    expect((await protectedAt("2026-09-15T23:50:00Z")).has(id)).toBe(false);
  });

  it("answers for several tables in one call, refusing only the booked ones", async () => {
    await setupVenue();
    const booked = await makeTable("T7");
    const free = await makeTable("T8");
    const twice = await makeTable("T9");
    await insertBooking({ tableId: booked, date: "2026-09-16" });
    await insertBooking({ tableId: twice, date: "2026-09-16" });
    await insertBooking({ tableId: twice, date: "2026-09-20" });

    const refusals = await refusalsOf([booked, free, twice]);

    expect([...refusals.keys()].sort()).toEqual([booked, twice].sort());
    expect(refusals.get(twice)).toMatchObject({ code: "table.booked", params: { tableId: twice } });
    expect((await refusalsOf([])).size).toBe(0);
  });

  it("names the earliest upcoming booking's date and time, by date before time", async () => {
    await setupVenue();
    const t = await makeTable("T10");
    const other = await makeTable("T11");
    await insertBooking({ tableId: t, date: "2026-09-20", time: "19:00:00" });
    await insertBooking({ tableId: t, date: "2026-09-17", time: "22:00:00" });
    await insertBooking({ tableId: t, date: "2026-09-17", time: "21:30:00" });
    await insertBooking({
      tableId: t,
      date: "2026-09-16",
      time: "09:00:00",
      status: "cancelled",
    });
    await insertBooking({ tableId: other, date: "2026-09-16", time: "08:00:00" });

    const refusals = await refusalsOf([t, other]);

    expect(refusals.get(t)?.params).toEqual({ tableId: t, date: "2026-09-17", time: "21:30" });
    expect(refusals.get(other)?.params).toEqual({
      tableId: other,
      date: "2026-09-16",
      time: "08:00",
    });
  });

  it("does not refuse for the venue's yesterday, a cancelled or completed booking today, or another table", async () => {
    await setupVenue();
    const t = await makeTable("T3");
    const other = await makeTable("T4");
    // The UTC date of `now`, but yesterday on the venue's wall clock.
    await insertBooking({ tableId: t, date: "2026-09-15" });
    await insertBooking({ tableId: t, date: "2026-09-16", status: "cancelled" });
    await insertBooking({ tableId: t, date: "2026-09-16", status: "completed" });
    await insertBooking({ tableId: other, date: "2026-09-16" });

    expect((await refusalsOf([t])).size).toBe(0);
  });

  it("protects seated guests even at a Waitron table, but ignores a no-show", async () => {
    await setupVenue();
    const t = await makeTable("T6");
    const seated = await insertBooking({ tableId: t, date: "2026-09-16", status: "seated" });
    await db.update(bookings).set({ chosenBy: "waitron" }).where(eq(bookings.id, seated));
    expect((await refusalsOf([t])).get(t)?.code).toBe("table.booked");
    await db.update(bookings).set({ status: "completed" }).where(eq(bookings.id, seated));
    await insertBooking({ tableId: t, date: "2026-09-16", status: "no_show" });

    expect((await refusalsOf([t])).size).toBe(0);
  });

  it("reads today in the default zone when the venue's zone is one Intl rejects", async () => {
    await setupVenue("Not/AZone");
    const t = await makeTable("T5");
    await insertBooking({ tableId: t, date: "2026-09-16" });

    expect((await refusalsOf([t])).get(t)).toMatchObject({
      code: "table.booked",
      params: { tableId: t },
    });
  });
});

it("treats a request at a table exactly as a booking", async () => {
  await setupVenue();
  const tableId = await makeTable("Online");
  const id = await insertBooking({ tableId, date: "2026-09-16" });
  const [{ departmentId }] = await db.select().from(bookings);
  const answers = () =>
    inTx(async (tx) => ({
      refused: [...(await BOOKINGS_TABLE_REMOVAL.refuse(tx, [tableId], AFTER_MADRID_MIDNIGHT))],
      table: await BOOKINGS_TABLE_REMOVAL.deleteRefusals!(tx, [tableId], AFTER_MADRID_MIDNIGHT),
      department: await BOOKINGS_TABLE_REMOVAL.deleteRefusals!(
        tx,
        [],
        AFTER_MADRID_MIDNIGHT,
        departmentId,
      ),
      listed: await BOOKINGS_TABLE_REMOVAL.bookingsOnTables!(
        tx,
        [tableId],
        "2026-09-16",
        "2026-09-16",
        AFTER_MADRID_MIDNIGHT,
      ),
      wholeDay: await BOOKINGS_TABLE_REMOVAL.bookingsOnTables!(
        tx,
        [tableId],
        "2026-09-16",
        "2026-09-16",
        null,
      ),
    }));
  const booked = await answers();
  expect(Object.values(booked).map((found) => found.length)).toEqual([1, 1, 1, 1, 1]);
  await db.update(bookings).set({ status: "requested" }).where(eq(bookings.id, id));
  expect(await answers()).toEqual(booked);
});

it("takes a request along when its zone moves to another department", async () => {
  await setupVenue();
  const tableId = await makeTable("Online");
  const id = await insertBooking({ tableId, date: "2026-09-16", status: "requested" });
  await db.insert(departments).values({ id: "terrace", name: "Terrace", tradingName: "Terrace" });
  const [table] = await db.select().from(diningTables).where(eq(diningTables.id, tableId));
  await inTx((tx) =>
    BOOKINGS_TABLE_REMOVAL.moveZoneBookings!(tx, table!.zoneId!, "terrace", AFTER_MADRID_MIDNIGHT),
  );
  expect(await inTx((tx) => getBooking(tx, id))).toMatchObject({ departmentId: "terrace" });
});

describe("BOOKINGS_TABLE_REMOVAL.release", () => {
  it.each(["booked", "requested"])(
    "lets a Waitron party (%s) lose all its tables when one goes",
    async (status) => {
      await setupVenue();
      const tableId = await makeTable("First");
      const other = await makeTable("Second");
      const id = await insertBooking({ tableId, date: "2026-09-18", status });
      await db.update(bookings).set({ chosenBy: "waitron" }).where(eq(bookings.id, id));
      await db.insert(bookingTables).values({ bookingId: id, tableId: other, position: 1 });
      expect.soft((await refusalsOf([tableId])).size).toBe(0);
      expect
        .soft(
          await inTx((tx) =>
            BOOKINGS_TABLE_REMOVAL.deleteRefusals!(tx, [tableId], AFTER_MADRID_MIDNIGHT),
          ),
        )
        .toEqual([]);
      await inTx((tx) => BOOKINGS_TABLE_REMOVAL.release(tx, tableId, "First"));
      expect(await inTx((tx) => getBooking(tx, id))).toMatchObject({ tables: [] });
    },
  );

  it("keeps the table's name on past bookings when it lets go", async () => {
    await setupVenue();
    const t = await makeTable("Terrace 4");
    const other = await makeTable("Terrace 5");
    const past = await insertBooking({ tableId: t, date: "2026-09-01", status: "completed" });
    const kept = await insertBooking({ tableId: other, date: "2026-09-01" });

    await inTx((tx) => BOOKINGS_TABLE_REMOVAL.release(tx, t, "Terrace 4"));

    const released = await inTx((tx) => getBooking(tx, past));
    expect(released).toMatchObject({ tables: [{ id: null, name: "Terrace 4" }] });
    const untouched = await inTx((tx) => getBooking(tx, kept));
    expect(untouched).toMatchObject({ tables: [{ id: other, name: "Terrace 5" }] });
  });
});

describe("BOOKINGS_TABLE_REMOVAL.deleteRefusals", () => {
  it("names coming staff choices and seated guests, including earlier sittings, in date/time/id order", async () => {
    await setupVenue();
    const t = await makeTable("Hierarchy");
    const other = await makeTable("Elsewhere");
    const later = await insertBooking({
      tableId: t,
      date: "2026-09-20",
      time: "09:00:00",
      contact: "Luis",
    });
    const evening = await insertBooking({
      tableId: t,
      date: "2026-09-17",
      time: "21:00:00",
      contact: "Eva",
    });
    await insertBooking({ tableId: t, date: "2026-09-15" });
    const past = await insertBooking({ tableId: t, date: "2026-09-01", status: "seated" });
    const tiedA = await insertBooking({ tableId: t, date: "2026-09-17" });
    const tiedB = await insertBooking({ tableId: t, date: "2026-09-17" });
    for (const status of ["cancelled", "no_show", "completed"]) {
      await insertBooking({ tableId: t, date: "2026-09-01", status });
    }
    await insertBooking({ tableId: other, date: "2026-09-01" });

    const result = await inTx((tx) =>
      BOOKINGS_TABLE_REMOVAL.deleteRefusals!(tx, [t], AFTER_MADRID_MIDNIGHT),
    );

    const expected = [
      { id: past, date: "2026-09-01", time: "20:00", contact: "Ana" },
      ...[tiedA, tiedB]
        .sort()
        .map((id) => ({ id, date: "2026-09-17", time: "20:00", contact: "Ana" })),
      { id: evening, date: "2026-09-17", time: "21:00", contact: "Eva" },
      { id: later, date: "2026-09-20", time: "09:00", contact: "Luis" },
    ];
    expect(result).toEqual(
      expected.map(({ id, date, time, contact }) => ({
        code: "table.booked",
        params: { tableId: t, date, time },
        targets: [{ id, name: contact, booking: { date, time } }],
      })),
    );
    expect(
      await inTx((tx) => BOOKINGS_TABLE_REMOVAL.deleteRefusals!(tx, [], AFTER_MADRID_MIDNIGHT)),
    ).toEqual([]);
    expect(await inTx((tx) => getBooking(tx, past))).toMatchObject({
      tables: [{ id: t, name: "Hierarchy" }],
    });
  });
});

it("keeps a late guest's department after midnight until the end of the stay", async () => {
  await setupVenue();
  const tableId = await makeTable("Seven");
  const id = await insertBooking({ tableId, date: "2026-09-15", time: "23:50:00" });
  const [row] = await db
    .update(bookings)
    .set({ arrivesAt: "2026-09-15T21:50:00.000Z", untilAt: "2026-09-15T23:50:00.000Z" })
    .where(eq(bookings.id, id))
    .returning();
  const refused = (now: string) =>
    inTx((tx) => BOOKINGS_TABLE_REMOVAL.deleteRefusals!(tx, [], new Date(now), row!.departmentId));
  expect(await refused("2026-09-15T22:30:00Z")).toMatchObject([
    { code: "department.booked", targets: [{ id }] },
  ]);
  expect(await refused("2026-09-15T23:50:00Z")).toEqual([]);
});

describe("BOOKINGS_TABLE_REMOVAL.bookingsOnTables", () => {
  it("lists the booked reservations on the tables within the dates, by date then time", async () => {
    await setupVenue();
    const t = await makeTable("Patio 1");
    const u = await makeTable("Patio 2");
    const kept = await makeTable("Patio 3");
    const last = await insertBooking({
      tableId: t,
      date: "2026-09-18",
      time: "21:00:00",
      contact: "Eva",
    });
    const second = await insertBooking({
      tableId: u,
      date: "2026-09-16",
      time: "13:00:00",
      contact: "Luis",
    });
    const first = await insertBooking({
      tableId: t,
      date: "2026-09-16",
      time: "09:30:00",
      contact: "Ana",
    });
    await insertBooking({ tableId: t, date: "2026-09-15", contact: "Before" });
    await insertBooking({ tableId: t, date: "2026-09-19", contact: "After" });
    await insertBooking({ tableId: u, date: "2026-09-17", status: "cancelled", contact: "Gone" });
    await insertBooking({ tableId: u, date: "2026-09-17", status: "seated", contact: "Sat" });
    await insertBooking({ tableId: kept, date: "2026-09-17", contact: "Other" });

    const listed = await inTx((tx) =>
      BOOKINGS_TABLE_REMOVAL.bookingsOnTables!(
        tx,
        [t, u],
        "2026-09-16",
        "2026-09-18",
        AFTER_MADRID_MIDNIGHT,
      ),
    );

    expect(listed).toEqual([
      { id: first, partySize: 2, tableId: t, guestName: "Ana", date: "2026-09-16", time: "09:30" },
      {
        id: second,
        partySize: 2,
        tableId: u,
        guestName: "Luis",
        date: "2026-09-16",
        time: "13:00",
      },
      { id: last, partySize: 2, tableId: t, guestName: "Eva", date: "2026-09-18", time: "21:00" },
    ]);
    expect(
      await inTx((tx) =>
        BOOKINGS_TABLE_REMOVAL.bookingsOnTables!(tx, [], "2026-09-16", "2026-09-18", null),
      ),
    ).toEqual([]);
  });

  it("lists those not seated until their stay ends, or everybody of the day", async () => {
    await setupVenue();
    const tableId = await makeTable("Patio 1");
    const day = "2026-09-16";
    await insertBooking({ tableId, date: day, time: "12:00:00", status: "seated", contact: "Sat" });
    await insertBooking({ tableId, date: day, time: "13:15:00", contact: "Late" });
    await insertBooking({ tableId, date: day, time: "21:00:00", contact: "Eva" });
    const names = async (expectedAt: string | null) =>
      (
        await inTx((tx) =>
          BOOKINGS_TABLE_REMOVAL.bookingsOnTables!(
            tx,
            [tableId],
            day,
            day,
            expectedAt === null ? null : new Date(`${day}T${expectedAt}Z`),
          ),
        )
      ).map(({ guestName }) => guestName);
    expect(await names("15:14:59")).toEqual(["Late", "Eva"]);
    expect(await names("15:15:00")).toEqual(["Eva"]);
    expect(await names(null)).toEqual(["Sat", "Late", "Eva"]);
  });
});

describe("BOOKINGS_TABLE_REMOVAL for a department", () => {
  const departmentOf = async (id: string) => (await inTx((tx) => getBooking(tx, id)))!.departmentId;

  it("moves a zone's coming bookings with it, and no past, seated or other zone's booking", async () => {
    await setupVenue();
    const table = await makeTable("Terrace");
    const elsewhere = await makeTable("Room");
    const [row] = await db.select().from(diningTables).where(eq(diningTables.id, table));
    const coming = await insertBooking({ tableId: table, date: "2026-09-16" });
    const stay = [
      await insertBooking({ tableId: table, date: "2026-09-14" }),
      await insertBooking({ tableId: table, date: "2026-09-16", status: "seated" }),
      await insertBooking({ tableId: elsewhere, date: "2026-09-16" }),
    ];
    const before = await departmentOf(coming);
    const bar = "booking-bar";
    await db.insert(departments).values({ id: bar, name: "Bar", tradingName: "Bar" });

    await inTx((tx) =>
      BOOKINGS_TABLE_REMOVAL.moveZoneBookings!(tx, row!.zoneId!, bar, AFTER_MADRID_MIDNIGHT),
    );

    expect(await departmentOf(coming)).toBe(bar);
    for (const id of stay) expect(await departmentOf(id)).toBe(before);
  });

  it("refuses for its bookings without a table too, naming each booking once", async () => {
    await setupVenue();
    const tableId = await makeTable("Window");
    const refusals = (departmentId: string) =>
      inTx((tx) =>
        BOOKINGS_TABLE_REMOVAL.deleteRefusals!(tx, [tableId], AFTER_MADRID_MIDNIGHT, departmentId),
      );
    const onTable = await insertBooking({ tableId, date: "2026-09-16" });
    const department = await departmentOf(onTable);
    expect((await refusals(department)).map(({ code }) => code)).toEqual(["table.booked"]);

    const loose = [
      await insertBooking({ tableId, date: "2026-09-17", contact: "Eva" }),
      await insertBooking({ tableId, date: "2026-09-15" }),
      await insertBooking({ tableId, date: "2026-09-17", status: "cancelled" }),
    ];
    for (const id of loose) await db.delete(bookingTables).where(eq(bookingTables.bookingId, id));

    const both = await refusals(department);
    expect(both).toHaveLength(2);
    expect(both[1]).toEqual({
      code: "department.booked",
      params: { departmentId: department },
      targets: [{ id: loose[0], name: "Eva", booking: { date: "2026-09-17", time: "20:00" } }],
    });
  });
});
