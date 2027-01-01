import { usualStay } from "./stay.js";
import { addDay } from "@waitron/shared";
import { bookingSlot } from "./testing/booking-slot.js";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { sql, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_TIME_ZONE,
  billAdvances,
  billPayments,
  newId,
  nowIso,
  withTransaction,
  diningTables,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedBusinessDay,
  seedCashSale,
  seedNode,
  seedVenue,
  seedWorkingOrder,
  seedZone,
} from "@waitron/db/testing/seed.js";
import { cancelBooking, completeSeatedBill, getBooking, seatBooking } from "./bookings.js";
import { bookingAdvances } from "./schema/booking-advances.js";
import { createDepartment } from "@waitron/venue-service";
import { bookingTables, bookings } from "./schema/bookings.js";
import { BOOKINGS_FLOOR_ANNOTATIONS } from "./floor.js";
import { fakeCore } from "./testing/fake-core.js";
import { readOnlineBookingSettings, saveOnlineBookingSettings } from "./online/settings.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";
import "./errors.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });

let db: Database;
beforeAll(() => {
  db = suite.db;
});

let offset: string;
async function setupVenue(opts: { timeZone?: string } = {}): Promise<void> {
  offset = opts.timeZone === "Pacific/Kiritimati" ? "+14:00" : "+02:00";
  await seedVenue(db, {
    name: "Front counter",
    invoiceLocales: ["es-ES"],
    timeZone: opts.timeZone ?? DEFAULT_TIME_ZONE,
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

/** Insert a booking row directly: Ana, a party of 2, booked unless `status` says otherwise. */
async function insertBooking(fields: {
  tableId: string | null;
  date: string;
  time: string;
  status?: string;
  departmentId?: string;
}): Promise<string> {
  const id = newId();
  await withTransaction(db, async (tx) => {
    const personId = await seedPerson(tx, { id: "booking-reader" });
    const slot = {
      ...(await bookingSlot(tx, fields.date, fields.time)),
      businessDay: fields.time < "06:00" ? addDay(fields.date, -1) : fields.date,
      ...usualStay(new Date(fields.date + "T" + fields.time + offset)),
    };
    await tx.execute(sql`
      insert into bookings
        (department_id, business_day, arrives_at, until_at, id, created_at, booking_date, booking_time, party_size, contact_name, created_by, status)
      values
        (${fields.departmentId ?? slot.departmentId}, ${slot.businessDay}, ${slot.arrivesAt}, ${slot.untilAt}, ${id}, ${nowIso()}, ${fields.date}, ${fields.time}, 2, 'Ana', ${personId}, ${fields.status ?? "booked"})`);
    if (fields.tableId !== null)
      await tx
        .insert(bookingTables)
        .values({ bookingId: id, tableId: fields.tableId, position: 0 });
  });
  return id;
}

function annotate(
  now: Date,
  tableIds: string[],
): Promise<Map<string, { reservedTime: string | null; late?: true }>> {
  return withTransaction(db, async (tx: Transaction) => {
    return BOOKINGS_FLOOR_ANNOTATIONS.annotate(tx, now, tableIds);
  });
}

// 2026-09-15T10:00:00Z → Madrid (CEST, UTC+2 in September) 12:00 on 2026-09-15.
const MADRID_NOON = new Date("2026-09-15T10:00:00Z");

describe("BOOKINGS_FLOOR_ANNOTATIONS.annotate", () => {
  it("keeps a late party across midnight only within the same business day", async () => {
    await setupVenue();
    const tableId = await makeTable("Night");
    const late = await insertBooking({ tableId, date: "2026-09-15", time: "23:50" });
    await insertBooking({ tableId, date: "2026-09-16", time: "05:50" });
    const at = async (utc: string) => (await annotate(new Date(utc), [tableId])).get(tableId);
    const midnight = new Date("2026-09-15T22:05:00Z");
    expect(await at(midnight.toISOString())).toEqual({
      reservedTime: "23:50",
      reservationDue: true,
      late: true,
    });
    expect(
      await withTransaction(db, (tx) =>
        BOOKINGS_FLOOR_ANNOTATIONS.seating!.read(tx, midnight, tableId),
      ),
    ).toMatchObject({ id: late });
    expect(await at("2026-09-16T03:59:00Z")).toEqual({
      reservedTime: "05:50",
      nextDay: true,
      reservationDue: true,
    });
    expect(await at("2026-09-16T04:00:00Z")).toEqual({ reservedTime: null });
  });

  it("marks a table's reservation as due from its venue minute until the end of its stay", async () => {
    await setupVenue();
    const tableId = await makeTable("7");
    await insertBooking({ tableId, date: "2026-09-15", time: "12:00" });
    expect((await annotate(new Date("2026-09-15T09:59:59Z"), [tableId])).get(tableId)).toEqual({
      reservedTime: "12:00",
    });
    expect((await annotate(MADRID_NOON, [tableId])).get(tableId)).toEqual({
      reservedTime: "12:00",
      reservationDue: true,
    });
    expect((await annotate(new Date("2026-09-15T11:59:59.999Z"), [tableId])).get(tableId)).toEqual({
      reservedTime: "12:00",
      reservationDue: true,
      late: true,
    });
    expect((await annotate(new Date("2026-09-15T12:00:00Z"), [tableId])).get(tableId)).toEqual({
      reservedTime: null,
    });
  });

  it("returns the table's next booked reservation later today as HH:MM", async () => {
    await setupVenue();
    const t = await makeTable("7");
    await insertBooking({ tableId: t, date: "2026-09-15", time: "14:00" });
    const m = await annotate(MADRID_NOON, [t]);
    expect(m.get(t)).toEqual({ reservedTime: "14:00" });
  });

  it("returns reservedTime null when the table has no upcoming booked reservation", async () => {
    await setupVenue();
    const t = await makeTable("8");
    const m = await annotate(MADRID_NOON, [t]);
    expect(m.get(t)).toEqual({ reservedTime: null });
  });

  it("carries one entry per input tableId (empty set → empty map)", async () => {
    await setupVenue();
    const t = await makeTable("8b");
    const m = await annotate(MADRID_NOON, [t]);
    expect([...m.keys()]).toEqual([t]);
    expect(await annotate(MADRID_NOON, [])).toEqual(new Map());
  });

  it("excludes past-time, non-booked-status, and other-day reservations", async () => {
    await setupVenue();
    const t = await makeTable("9");
    // Past-time today (now = 12:00): excluded.
    await insertBooking({ tableId: t, date: "2026-09-15", time: "09:00" });
    // Future today but not `booked`: each excluded.
    await insertBooking({ tableId: t, date: "2026-09-15", time: "15:00", status: "seated" });
    await insertBooking({ tableId: t, date: "2026-09-15", time: "16:00", status: "cancelled" });
    await insertBooking({ tableId: t, date: "2026-09-15", time: "17:00", status: "no_show" });
    await insertBooking({ tableId: t, date: "2026-09-15", time: "18:00", status: "completed" });
    // Booked but a different day: excluded.
    await insertBooking({ tableId: t, date: "2026-09-16", time: "13:00" });
    const m = await annotate(MADRID_NOON, [t]);
    expect(m.get(t)).toEqual({ reservedTime: null });
  });

  it.each([
    ["requested", "14:00"],
    ["declined", null],
    ["withdrawn", null],
    ["missed", null],
  ])("shows for a %s booking the time %s", async (status, reservedTime) => {
    await setupVenue();
    const tableId = await makeTable("Online");
    await insertBooking({ tableId, date: "2026-09-15", time: "14:00", status });
    expect((await annotate(MADRID_NOON, [tableId])).get(tableId)).toEqual({ reservedTime });
  });

  it("returns the earliest of two future booked reservations", async () => {
    await setupVenue();
    const t = await makeTable("10");
    await insertBooking({ tableId: t, date: "2026-09-15", time: "20:00" });
    await insertBooking({ tableId: t, date: "2026-09-15", time: "13:30" });
    const m = await annotate(MADRID_NOON, [t]);
    expect(m.get(t)).toEqual({ reservedTime: "13:30" });
  });

  it("does not crash when the saved venue zone is an invalid IANA zone (falls back to the default)", async () => {
    await setupVenue({ timeZone: "Not/AZone" });
    const t = await makeTable("13");
    await insertBooking({ tableId: t, date: "2026-09-15", time: "14:00" });
    const m = await annotate(MADRID_NOON, [t]);
    expect(m.get(t)).toEqual({ reservedTime: "14:00" });
  });

  it("derives venue-local 'today' from the saved venue zone, not UTC (date boundary)", async () => {
    // now = 2026-09-01T23:00:00Z. In Pacific/Kiritimati (UTC+14) that is 2026-09-02 13:00 — a DIFFERENT
    // calendar day than the UTC 2026-09-01.
    await setupVenue({ timeZone: "Pacific/Kiritimati" });
    const clock = new Date("2026-09-01T23:00:00Z");
    const t = await makeTable("11");
    await insertBooking({ tableId: t, date: "2026-09-02", time: "15:00" });
    // A booking on the UTC day (2026-09-01) must NOT surface — it is yesterday at the venue.
    await insertBooking({ tableId: t, date: "2026-09-01", time: "23:30" });
    const m = await annotate(clock, [t]);
    expect(m.get(t)).toEqual({ reservedTime: "15:00" });
  });

  it("derives venue-local 'now' from the saved venue zone (hour boundary)", async () => {
    // Same instant/tz → venue now is 2026-09-02 13:00. 11:00 (its two hours over) excluded; 14:00 (after) surfaces.
    await setupVenue({ timeZone: "Pacific/Kiritimati" });
    const clock = new Date("2026-09-01T23:00:00Z");
    const t = await makeTable("12");
    await insertBooking({ tableId: t, date: "2026-09-02", time: "11:00" });
    await insertBooking({ tableId: t, date: "2026-09-02", time: "14:00" });
    const m = await annotate(clock, [t]);
    expect(m.get(t)).toEqual({ reservedTime: "14:00" });
  });

  it("keeps a passed reservation until its stay ends, and drops it at that moment", async () => {
    await setupVenue();
    const within = await makeTable("14");
    const over = await makeTable("15");
    const lastMinute = await makeTable("16");
    await insertBooking({ tableId: within, date: "2026-09-15", time: "11:45" });
    await insertBooking({ tableId: over, date: "2026-09-15", time: "10:00" });
    await insertBooking({ tableId: lastMinute, date: "2026-09-15", time: "10:01" });
    const m = await annotate(MADRID_NOON, [within, over, lastMinute]);
    const passed = { reservationDue: true, late: true };
    expect(m.get(within)).toEqual({ reservedTime: "11:45", ...passed });
    expect(m.get(over)).toEqual({ reservedTime: null });
    expect(m.get(lastMinute)).toEqual({ reservedTime: "10:01", ...passed });
  });

  it("marks a booking late once its department's own minutes are over", async () => {
    await setupVenue();
    const [standard, patient] = [await makeTable("Bar"), await makeTable("Hall")];
    await insertBooking({ tableId: standard, date: "2026-09-15", time: "12:00" });
    const departmentId = await withTransaction(db, async (tx) => {
      const { id } = await createDepartment(tx, { name: "Hall" });
      const { doc } = await readOnlineBookingSettings(tx, id);
      await saveOnlineBookingSettings(tx, id, {
        doc: { ...doc, lateMinutes: 40 },
        expectedRevision: 0,
        personId: "booking-reader",
      });
      return id;
    });
    await insertBooking({ tableId: patient, date: "2026-09-15", time: "12:00", departmentId });
    const lateAt = async (utc: string) => {
      const m = await annotate(new Date(`2026-09-15T${utc}Z`), [standard, patient]);
      return [m.get(standard)?.late, m.get(patient)?.late];
    };
    expect(await lateAt("10:14:59.999")).toEqual([undefined, undefined]);
    expect(await lateAt("10:15:00")).toEqual([true, undefined]);
    expect(await lateAt("10:15:01")).toEqual([true, undefined]);
    expect(await lateAt("10:39:59.999")).toEqual([true, undefined]);
    expect(await lateAt("10:40:00")).toEqual([true, true]);
  });

  it("never marks a guest's request late", async () => {
    await setupVenue();
    const t = await makeTable("19");
    await insertBooking({ tableId: t, date: "2026-09-15", time: "10:01", status: "requested" });
    expect((await annotate(MADRID_NOON, [t])).get(t)).toEqual({
      reservedTime: "10:01",
      reservationDue: true,
    });
  });

  it("labels the table with a late booking until it is closed, while seating offers the nearer next one", async () => {
    await setupVenue();
    const t = await makeTable("18");
    const late = await insertBooking({ tableId: t, date: "2026-09-15", time: "11:00" });
    const next = await insertBooking({ tableId: t, date: "2026-09-15", time: "12:15" });
    const shown = async () => {
      const seat = await withTransaction(db, (tx) =>
        BOOKINGS_FLOOR_ANNOTATIONS.seating!.read(tx, MADRID_NOON, t),
      );
      return [(await annotate(MADRID_NOON, [t])).get(t), seat?.id];
    };
    expect(await shown()).toEqual([
      { reservedTime: "11:00", reservationDue: true, late: true },
      next,
    ]);
    expect(
      await withTransaction(db, (tx) =>
        BOOKINGS_FLOOR_ANNOTATIONS.relocation!.read(tx, MADRID_NOON, t, "12:15", next),
      ),
    ).toMatchObject({ id: next });
    await db.update(bookings).set({ status: "no_show" }).where(eq(bookings.id, late));
    expect(await shown()).toEqual([{ reservedTime: "12:15" }, next]);
  });

  it("builds each format once per zone and reuses it across floor polls", async () => {
    // Zones no other test uses, so the module cache is cold when the spy is installed.
    const tzA = "Asia/Tokyo";
    const tzB = "America/New_York";
    await setupVenue({ timeZone: tzA });
    const t = await makeTable("tz");

    const Formatter = Intl.DateTimeFormat;
    const spy = vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (locales, options) {
      return new Formatter(locales, options);
    });
    try {
      for (const zone of [tzA, tzB]) {
        if (zone !== tzA) {
          await db.execute(
            sql`update settings set doc = json_set(doc, '$.timeZone', ${zone}) where module = 'business_day'`,
          );
        }
        await annotate(MADRID_NOON, [t]);
        const formats = spy.mock.calls
          .filter(([, options]) => options?.timeZone === zone)
          .map((args) => JSON.stringify(args));
        expect(formats.length).toBeGreaterThan(0);
        expect(new Set(formats).size).toBe(formats.length);
        spy.mockClear();
        await annotate(MADRID_NOON, [t]);
        expect(spy).not.toHaveBeenCalled();
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("never caches an invalid timezone as valid — repeated polls still fall back to the default", async () => {
    // A failed formatter construction (invalid zone) must not be memoized as if valid; every poll of
    // an invalid zone re-throws and falls back, so the 14:00 Madrid-default booking keeps surfacing.
    await setupVenue({ timeZone: "Not/AZone" });
    const t = await makeTable("invalid-cache");
    await insertBooking({ tableId: t, date: "2026-09-15", time: "14:00" });
    expect((await annotate(MADRID_NOON, [t])).get(t)).toEqual({ reservedTime: "14:00" });
    expect((await annotate(MADRID_NOON, [t])).get(t)).toEqual({ reservedTime: "14:00" });
  });
});

describe("booking for seating", () => {
  it("shows the same late booking as the map, ahead of the upcoming booking", async () => {
    await setupVenue();
    const tableId = await makeTable("Seating");
    const otherTable = await makeTable("Other table");
    await insertBooking({ tableId, date: "2026-09-14", time: "11:35" });
    await insertBooking({ tableId, date: "2026-09-15", time: "11:31", status: "cancelled" });
    await insertBooking({ tableId: otherTable, date: "2026-09-15", time: "11:32" });
    await insertBooking({ tableId, date: "2026-09-15", time: "10:00" });
    await insertBooking({ tableId, date: "2026-09-15", time: "11:45" });
    await insertBooking({ tableId, date: "2026-09-15", time: "12:20" });

    const booking = await withTransaction(db, async (tx) =>
      BOOKINGS_FLOOR_ANNOTATIONS.seating?.read(tx, MADRID_NOON, tableId),
    );
    expect(booking).toMatchObject({ time: "11:45", name: "Ana", partySize: 2, note: null });
    expect((await annotate(MADRID_NOON, [tableId])).get(tableId)).toEqual({
      reservedTime: "11:45",
      reservationDue: true,
      late: true,
    });
  });

  it("offers the booking nearest to now, and the later of two equally near", async () => {
    await setupVenue();
    const tableId = await makeTable("Seating");
    for (const time of ["20:00", "22:00", "13:00", "13:30"])
      await insertBooking({ tableId, date: "2026-09-15", time });
    const offered = async (utc: string) =>
      (
        await withTransaction(db, (tx) =>
          BOOKINGS_FLOOR_ANNOTATIONS.seating!.read(tx, new Date(`2026-09-15T${utc}Z`), tableId),
        )
      )?.time;
    expect(await offered("18:20:00")).toBe("20:00");
    expect(await offered("19:45:00")).toBe("22:00");
    expect(await offered("11:15:00")).toBe("13:30");
  });

  it.each([
    ["12:30", "12:30"],
    ["12:31", null],
  ])("returns %s to the seating screen only within 30 minutes", async (time, shown) => {
    await setupVenue();
    const tableId = await makeTable("Seating");
    await insertBooking({ tableId, date: "2026-09-15", time });
    const booking = await withTransaction(db, async (tx) =>
      BOOKINGS_FLOOR_ANNOTATIONS.seating?.read(tx, MADRID_NOON, tableId),
    );
    expect(booking === null ? null : booking?.time).toBe(shown);
  });
});

it("offers the booking to seat, not an earlier request", async () => {
  await setupVenue();
  const tableId = await makeTable("Seating");
  await insertBooking({ tableId, date: "2026-09-15", time: "12:00", status: "requested" });
  const read = () =>
    withTransaction(db, (tx) => BOOKINGS_FLOOR_ANNOTATIONS.seating!.read(tx, MADRID_NOON, tableId));
  expect(await read()).toBeNull();
  const id = await insertBooking({ tableId, date: "2026-09-15", time: "12:15" });
  expect(await read()).toMatchObject({ id });
});

describe("seating a booked guest", () => {
  // 00:30 on 16 September in Madrid, while UTC is still on the 15th.
  const justAfterMidnight = new Date("2026-09-15T22:30:00Z");

  it("opens the tab with the booking's name and party and marks the booking seated on it", async () => {
    await setupVenue();
    const tableId = await makeTable("Window");
    const bookingId = await insertBooking({ tableId, date: "2026-09-16", time: "00:45" });
    const parties: { name: string; partySize: number }[] = [];

    const seated = await withTransaction(db, async (tx) =>
      BOOKINGS_FLOOR_ANNOTATIONS.seating!.open(
        tx,
        justAfterMidnight,
        tableId,
        bookingId,
        async (party) => {
          parties.push(party);
          const tab = await seedWorkingOrder(tx);
          return { tabId: tab.id, label: "Window" };
        },
      ),
    );

    expect(parties).toEqual([{ name: "Ana", partySize: 2 }]);
    expect(seated.label).toBe("Window");
    expect(await withTransaction(db, (tx) => getBooking(tx, bookingId))).toMatchObject({
      status: "seated",
      tables: [{ id: tableId }],
      tabId: seated.tabId,
    });
  });

  it.each([
    ["another table", { status: "booked", date: "2026-09-16", otherTable: true }],
    ["another day", { status: "booked", date: "2026-09-15", otherTable: false }],
    ["a cancelled booking", { status: "cancelled", date: "2026-09-16", otherTable: false }],
    ["a request", { status: "requested", date: "2026-09-16", otherTable: false }],
  ])("refuses to seat %s and opens no tab", async (_case, c) => {
    await setupVenue();
    const tableId = await makeTable("Window");
    const elsewhere = await makeTable("Door");
    const bookingId = await insertBooking({
      tableId,
      date: c.date,
      time: "00:45",
      status: c.status,
    });
    const seat = vi.fn(async () => ({ tabId: "never" }));

    await expect(
      withTransaction(db, (tx) =>
        BOOKINGS_FLOOR_ANNOTATIONS.seating!.open(
          tx,
          justAfterMidnight,
          c.otherTable ? elsewhere : tableId,
          bookingId,
          seat,
        ),
      ),
    ).rejects.toMatchObject({ code: "booking.invalid_transition", params: { bookingId } });
    expect(seat).not.toHaveBeenCalled();
    expect(await withTransaction(db, (tx) => getBooking(tx, bookingId))).toMatchObject({
      status: c.status,
      tabId: null,
    });
  });
});

describe("moving a due booking", () => {
  it("lists the first booking still waiting or later today at each destination", async () => {
    await setupVenue();
    const tableId = await makeTable("Target");
    const elsewhere = await makeTable("Terrace");
    const excluded = await makeTable("Window");
    const date = "2026-09-15";
    await insertBooking({ tableId, date, time: "10:00" });
    await insertBooking({ tableId, date, time: "11:30:45" });
    await insertBooking({ tableId, date, time: "12:30" });
    await insertBooking({ tableId: elsewhere, date, time: "18:30" });
    await insertBooking({ tableId: excluded, date, time: "12:00" });
    await insertBooking({ tableId: elsewhere, date, time: "17:15", status: "cancelled" });
    const { destinationBookings: choices } = await withTransaction(db, (tx) =>
      BOOKINGS_FLOOR_ANNOTATIONS.relocation!.destinationBookings(
        tx,
        MADRID_NOON,
        [tableId, elsewhere],
        "moving",
      ),
    );
    expect(choices).toHaveLength(2);
    expect(choices).toEqual(
      expect.arrayContaining([
        { tableId, time: "11:30", name: "Ana", partySize: 2 },
        { tableId: elsewhere, time: "18:30", name: "Ana", partySize: 2 },
      ]),
    );
  });

  it("matches the exact booking on its table, calendar date and minute for Take off", async () => {
    await setupVenue();
    const source = await makeTable("Source");
    const target = await makeTable("Target");
    const date = "2026-09-15";
    const time = "20:00";
    const id = await insertBooking({ tableId: source, date, time });
    const tomorrow = await insertBooking({ tableId: source, date: "2026-09-16", time });
    const cancelled = await insertBooking({ tableId: source, date, time, status: "cancelled" });
    const read = (tableId: string, minute: string, bookingId: string) =>
      withTransaction(db, (tx) =>
        BOOKINGS_FLOOR_ANNOTATIONS.relocation!.read(tx, MADRID_NOON, tableId, minute, bookingId),
      );
    expect(await read(source, time, id)).toEqual({ id, time, name: "Ana", partySize: 2 });
    expect(await read(source, time, crypto.randomUUID())).toBeNull();
    expect(await read(target, time, id)).toBeNull();
    expect(await read(source, "20:01", id)).toBeNull();
    expect(await read(source, time, tomorrow)).toBeNull();
    expect(await read(source, time, cancelled)).toBeNull();
  });

  it.each(["10:00", "20:00"])("does not move the %s booking when it is not due", async (time) => {
    await setupVenue();
    const sourceId = await makeTable("Source");
    const targetId = await makeTable("Target");
    const id = await insertBooking({ tableId: sourceId, date: "2026-09-15", time });
    await expect(
      withTransaction(db, (tx) =>
        BOOKINGS_FLOOR_ANNOTATIONS.relocation!.move(tx, MADRID_NOON, {
          id,
          sourceId,
          targetId,
          time,
        }),
      ),
    ).rejects.toMatchObject({ code: "booking.invalid_transition" });
    expect(await getBooking(db, id)).toMatchObject({ tables: [{ id: sourceId }] });
  });

  it.each(["cancelled", "reassigned", "same minute"] as const)(
    "refuses a move after a booking change or clash (%s)",
    async (change) => {
      await setupVenue();
      const sourceId = await makeTable("Source");
      const targetId = await makeTable("Target");
      const date = "2026-09-15";
      const id = await insertBooking({ tableId: sourceId, date, time: "12:00:15" });
      if (change === "same minute") {
        await insertBooking({ tableId: targetId, date, time: "12:00:30" });
      } else {
        if (change === "cancelled")
          await db.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, id));
        else
          await db
            .update(bookingTables)
            .set({ tableId: targetId })
            .where(eq(bookingTables.bookingId, id));
      }
      await expect(
        withTransaction(db, (tx) =>
          BOOKINGS_FLOOR_ANNOTATIONS.relocation?.move(tx, MADRID_NOON, {
            id,
            sourceId,
            targetId,
            time: "12:00",
          }),
        ),
      ).rejects.toMatchObject({
        code: change === "same minute" ? "table.booked" : "booking.invalid_transition",
      });
      const [row] = await db.select().from(bookingTables).where(eq(bookingTables.bookingId, id));
      expect(row?.tableId).toBe(change === "reassigned" ? targetId : sourceId);
    },
  );

  it("reads a request at a destination, and refuses its time to another party", async () => {
    await setupVenue();
    const tableId = await makeTable("Target");
    const time = "14:00";
    const id = await insertBooking({ tableId, date: "2026-09-15", time, status: "requested" });
    await withTransaction(db, async (tx) => {
      const relocation = BOOKINGS_FLOOR_ANNOTATIONS.relocation!;
      const guest = { time, name: "Ana", partySize: 2 };
      const moving = newId();
      expect(await relocation.destinationBookings(tx, MADRID_NOON, [tableId], moving)).toEqual({
        destinationBookings: [{ tableId, ...guest }],
        movingTableIds: [],
      });
      expect(await relocation.read(tx, MADRID_NOON, tableId, time, id)).toEqual({ id, ...guest });
      await expect(
        relocation.checkDestination(tx, MADRID_NOON, tableId, time, moving),
      ).rejects.toMatchObject({ code: "table.booked" });
    });
  });

  it.each([
    ["10:01", "booked"],
    ["11:45", "booked"],
    ["11:45", "requested"],
  ])("moves the %s party, %s, to the destination table", async (time, status) => {
    await setupVenue();
    const sourceId = await makeTable("Source");
    const targetId = await makeTable("Target");
    const id = await insertBooking({ tableId: sourceId, date: "2026-09-15", time, status });
    await withTransaction(db, (tx) =>
      BOOKINGS_FLOOR_ANNOTATIONS.relocation!.move(tx, MADRID_NOON, {
        id,
        sourceId,
        targetId,
        time,
      }),
    );
    expect(await getBooking(db, id)).toMatchObject({
      tables: [{ id: targetId }],
      status,
    });
  });

  it("offers no destination bookings for no tables, without reading the database", async () => {
    await expect(
      BOOKINGS_FLOOR_ANNOTATIONS.relocation!.destinationBookings(
        {} as never,
        MADRID_NOON,
        [],
        "moving",
      ),
    ).resolves.toEqual({ destinationBookings: [], movingTableIds: [] });
  });

  it("reads the due booking shown on a table at its minute", async () => {
    await setupVenue();
    const tableId = await makeTable("Window");
    const id = await insertBooking({ tableId, date: "2026-09-15", time: "11:45:20" });
    const read = await withTransaction(db, (tx) =>
      BOOKINGS_FLOOR_ANNOTATIONS.relocation!.read(tx, MADRID_NOON, tableId, "11:45"),
    );
    expect(read).toEqual({ id, name: "Ana", partySize: 2, time: "11:45" });
  });

  it.each([
    ["not yet due", "12:30", "12:30", "booked"],
    ["past the end of its stay", "10:00", "10:00", "booked"],
    ["shown at another minute", "11:45", "11:50", "booked"],
    ["cancelled", "11:45", "11:45", "cancelled"],
  ])("reads no booking to move when it is %s", async (_case, time, shownTime, status) => {
    await setupVenue();
    const tableId = await makeTable("Window");
    await insertBooking({ tableId, date: "2026-09-15", time, status });
    const read = await withTransaction(db, (tx) =>
      BOOKINGS_FLOOR_ANNOTATIONS.relocation!.read(tx, MADRID_NOON, tableId, shownTime),
    );
    expect(read).toBeNull();
  });

  it("refuses a destination booked at the shown minute and accepts one free then", async () => {
    await setupVenue();
    const booked = await makeTable("Booked");
    const free = await makeTable("Free");
    await insertBooking({ tableId: booked, date: "2026-09-15", time: "12:00:30" });
    await insertBooking({ tableId: free, date: "2026-09-15", time: "12:01" });
    await expect(
      withTransaction(db, (tx) =>
        BOOKINGS_FLOOR_ANNOTATIONS.relocation!.checkDestination(
          tx,
          MADRID_NOON,
          booked,
          "12:00",
          "moving",
        ),
      ),
    ).rejects.toMatchObject({
      code: "table.booked",
      params: { tableId: booked, date: "2026-09-15", time: "12:00" },
    });
    await expect(
      withTransaction(db, (tx) =>
        BOOKINGS_FLOOR_ANNOTATIONS.relocation!.checkDestination(
          tx,
          MADRID_NOON,
          free,
          "12:00",
          "moving",
        ),
      ),
    ).resolves.toBeUndefined();
  });
});

describe("a booking's tables and bill", () => {
  const { relocation, seating } = BOOKINGS_FLOOR_ANNOTATIONS;
  const today = "2026-09-15";

  async function joinedTables(...labels: string[]) {
    const ids = [];
    for (const label of labels) ids.push(await makeTable(label));
    const [first] = await db.select().from(diningTables).where(eq(diningTables.id, ids[0]!));
    for (const id of ids)
      await db.update(diningTables).set({ zoneId: first!.zoneId }).where(eq(diningTables.id, id));
    return ids;
  }

  async function payAhead(bookingId: string) {
    await seedBusinessDay(db);
    const { saleId } = await seedCashSale(db);
    await db.insert(bookingAdvances).values({
      bookingId,
      advanceSaleId: saleId,
      recordedBy: "booking-reader",
      submissionId: newId(),
      fingerprint: "seeded",
    });
    return saleId;
  }

  const found = (id: string) => withTransaction(db, (tx) => getBooking(tx, id));

  it("follows its bill to new tables, and leaves every other booking where it is", async () => {
    await setupVenue();
    const old = await makeTable("Old");
    const moved = await joinedTables("New 2", "New 1");
    const [bill, otherBill] = [await seedWorkingOrder(db), await seedWorkingOrder(db)];
    const at = { tableId: old, date: today, time: "11:45" };
    const seated = await insertBooking({ ...at, status: "seated" });
    const done = await insertBooking({ ...at, status: "completed" });
    const other = await insertBooking({ ...at, status: "seated" });
    for (const [id, tabId] of [
      [seated, bill.id],
      [done, bill.id],
      [other, otherBill.id],
    ] as const)
      await db.update(bookings).set({ tabId }).where(eq(bookings.id, id));

    await withTransaction(db, (tx) => seating!.reseat(tx, [bill.id], moved, async () => false));

    expect(await found(seated)).toMatchObject({
      status: "seated",
      tables: [{ name: "New 2" }, { name: "New 1" }],
    });
    for (const id of [done, other])
      expect(await found(id)).toMatchObject({ tables: [{ id: old }] });
  });

  it("is finished once it has left its tables, unless its booking payment is still waiting", async () => {
    await setupVenue();
    const tableId = await makeTable("Window");
    const bill = await seedWorkingOrder(db);
    const ids = [];
    for (let n = 0; n < 2; n++) {
      const id = await insertBooking({ tableId, date: today, time: "11:45", status: "seated" });
      await db.update(bookings).set({ tabId: bill.id }).where(eq(bookings.id, id));
      ids.push(id);
    }
    const sale = await payAhead(ids[0]!);

    await withTransaction(db, (tx) =>
      seating!.reseat(tx, [bill.id], [], async (sales) => sales.includes(sale)),
    );

    expect(await found(ids[0]!)).toMatchObject({ status: "seated", tables: [] });
    expect(await found(ids[1]!)).toMatchObject({ status: "completed", tables: [] });
  });

  it("offers to seat only the booking that holds all the chosen tables, with what it paid", async () => {
    await setupVenue();
    const [one, two] = (await joinedTables("One", "Two")) as [string, string];
    await insertBooking({ tableId: one, date: today, time: "11:45" });
    const joined = await insertBooking({ tableId: one, date: today, time: "12:10" });
    await db.insert(bookingTables).values({ bookingId: joined, tableId: two, position: 1 });
    const sale = await payAhead(joined);

    const booking = await withTransaction(db, (tx) =>
      seating!.read(tx, MADRID_NOON, one, async (sales) => "20.00 for " + sales.join(), [one, two]),
    );

    expect(booking).toMatchObject({ id: joined, time: "12:10", paid: "20.00 for " + sale });
  });

  it("does not stand in its own way when it moves, even hours before it is due", async () => {
    await setupVenue();
    const sourceId = await makeTable("Source");
    const targetId = await makeTable("Target");
    const id = await insertBooking({ tableId: sourceId, date: today, time: "20:00" });
    const next = await insertBooking({ tableId: sourceId, date: today, time: "21:00" });
    const destinations = await withTransaction(db, (tx) =>
      relocation!.destinationBookings(tx, MADRID_NOON, [sourceId, targetId], id),
    );
    expect(destinations).toEqual({
      destinationBookings: [{ tableId: sourceId, time: "21:00", name: "Ana", partySize: 2 }],
      movingTableIds: [sourceId],
    });

    await withTransaction(db, (tx) =>
      relocation!.move(tx, MADRID_NOON, { id, sourceId, targetId, time: "20:00", takeOff: true }),
    );

    expect(await found(id)).toMatchObject({ tables: [{ id: targetId }] });
    expect(await found(next)).toMatchObject({ tables: [{ id: sourceId }] });
  });

  it("puts what it paid ahead on the bill its guests are seated with", async () => {
    await setupVenue();
    const tableId = await makeTable("Window");
    const id = await insertBooking({ tableId, date: today, time: "12:10" });
    const sale = await payAhead(id);
    const core = fakeCore({ nodeId: await seedNode(db) });
    const apply = vi.spyOn(core.bookingAdvances, "applySeatedAdvances");
    const seatedBy = "booking-reader";
    const { tabId } = await withTransaction(db, (tx) => seatBooking(tx, id, { seatedBy }, core));
    expect(apply).toHaveBeenCalledExactlyOnceWith(expect.anything(), tabId, seatedBy, [sale]);
  });

  it("cannot be cancelled once its payment is on a bill, and is completed with that bill only", async () => {
    await setupVenue();
    const tableId = await makeTable("Window");
    const id = await insertBooking({ tableId, date: today, time: "11:45", status: "seated" });
    const bill = await seedWorkingOrder(db);
    await db.update(bookings).set({ tabId: bill.id }).where(eq(bookings.id, id));
    const advanceSaleId = await payAhead(id);
    const personId = "booking-reader";
    const [payment] = await db
      .insert(billPayments)
      .values({
        workingOrderId: bill.id,
        submissionId: newId(),
        fingerprint: "seeded",
        kind: "contribution",
        method: "cash",
        applied: 1000,
        tendered: 1000,
        state: "received",
        receivedAt: nowIso(),
        requestedBy: personId,
        source: "dashboard",
      })
      .returning({ id: billPayments.id });
    await db
      .insert(billAdvances)
      .values({ workingOrderId: bill.id, advanceSaleId, billPaymentId: payment!.id });

    const core = fakeCore({ nodeId: "unused" }).bookingAdvances;
    const by = { core, payments: [], managementSessionId: newId(), personId };
    await expect(withTransaction(db, (tx) => cancelBooking(tx, id, by))).rejects.toMatchObject({
      code: "booking.invalid_transition",
      params: { bookingId: id },
    });

    const other = await seedWorkingOrder(db);
    for (const [closed, status] of [
      [other.id, "seated"],
      [bill.id, "completed"],
    ] as const) {
      await withTransaction(db, (tx) => completeSeatedBill(tx, closed));
      expect(await found(id)).toMatchObject({ status });
    }
  });
});
