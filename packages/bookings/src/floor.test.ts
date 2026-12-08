import { seedPerson } from "@waitron/db/testing/seed.js";
import { sql, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_TIME_ZONE, newId, nowIso, withTransaction, diningTables } from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue, seedWorkingOrder, seedZone } from "@waitron/db/testing/seed.js";
import { getBooking } from "./bookings.js";
import { BOOKINGS_FLOOR_ANNOTATIONS } from "./floor.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";
import "./errors.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });

let db: Database;
beforeAll(() => {
  db = suite.db;
});

async function setupVenue(opts: { timeZone?: string } = {}): Promise<void> {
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

/** Insert a booking row directly — this read test only needs rows in the table. */
async function insertBooking(fields: {
  tableId: string | null;
  date: string;
  time: string;
  status?: string;
}): Promise<void> {
  await withTransaction(db, async (tx) => {
    const personId = await seedPerson(tx, { id: "booking-reader" });
    await tx.execute(sql`
      insert into bookings
        (id, created_at, table_id, booking_date, booking_time, party_size, contact_name, created_by, status)
      values
        (${newId()}, ${nowIso()}, ${fields.tableId}, ${fields.date}, ${fields.time}, 2, 'Ana', ${personId}, ${fields.status ?? "booked"})`);
  });
}

function annotate(
  now: Date,
  tableIds: string[],
): Promise<Map<string, { reservedTime: string | null }>> {
  return withTransaction(db, async (tx: Transaction) => {
    return BOOKINGS_FLOOR_ANNOTATIONS.annotate(tx, now, tableIds);
  });
}

// 2026-09-15T10:00:00Z → Madrid (CEST, UTC+2 in September) 12:00 on 2026-09-15.
const MADRID_NOON = new Date("2026-09-15T10:00:00Z");

describe("BOOKINGS_FLOOR_ANNOTATIONS.annotate", () => {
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
    // Same instant/tz → venue now is 2026-09-02 13:00. 12:00 (before) excluded; 14:00 (after) surfaces.
    await setupVenue({ timeZone: "Pacific/Kiritimati" });
    const clock = new Date("2026-09-01T23:00:00Z");
    const t = await makeTable("12");
    await insertBooking({ tableId: t, date: "2026-09-02", time: "12:00" });
    await insertBooking({ tableId: t, date: "2026-09-02", time: "14:00" });
    const m = await annotate(clock, [t]);
    expect(m.get(t)).toEqual({ reservedTime: "14:00" });
  });

  it("keeps a just-passed reservation within the grace window (inclusive floor), drops it beyond", async () => {
    // now = Madrid 12:00, grace 30 min → grace floor 11:30. 11:45 (within) surfaces; 11:15 (beyond) gone;
    // 11:30 (the exact inclusive floor) STILL surfaces — a `>=`→`>` regression would drop it.
    await setupVenue();
    const within = await makeTable("14");
    const beyond = await makeTable("15");
    const boundary = await makeTable("16");
    await insertBooking({ tableId: within, date: "2026-09-15", time: "11:45" });
    await insertBooking({ tableId: beyond, date: "2026-09-15", time: "11:15" });
    await insertBooking({ tableId: boundary, date: "2026-09-15", time: "11:30" });
    const m = await annotate(MADRID_NOON, [within, beyond, boundary]);
    expect(m.get(within)).toEqual({ reservedTime: "11:45" });
    expect(m.get(beyond)).toEqual({ reservedTime: null });
    expect(m.get(boundary)).toEqual({ reservedTime: "11:30" });
  });

  it("builds the Intl.DateTimeFormat once per timezone and reuses it across polls (memoized)", async () => {
    // Zones no other test uses, so the module cache is cold when the spy is installed.
    const tzA = "Asia/Tokyo";
    const tzB = "America/New_York";
    await setupVenue({ timeZone: tzA });
    const t = await makeTable("tz");

    // Return a genuine instance: a bare construct-through spy's object makes `formatToParts` throw
    // "incompatible receiver". It must be a `function` expression: with an arrow the count below
    // reads two constructions instead of one, for a reason not established.
    const OriginalDTF = Intl.DateTimeFormat;
    const spy = vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (
      ...args: ConstructorParameters<typeof Intl.DateTimeFormat>
    ): Intl.DateTimeFormat {
      return new OriginalDTF(...args);
    } as unknown as typeof Intl.DateTimeFormat);
    try {
      await annotate(MADRID_NOON, [t]); // same zone, twice
      await annotate(MADRID_NOON, [t]);
      await db.execute(
        sql`update settings set doc = json_set(doc, '$.timeZone', ${tzB}) where module = 'business_day'`,
      );
      await annotate(MADRID_NOON, [t]); // a different zone

      const builtFor = (tz: string): Intl.DateTimeFormat[] =>
        spy.mock.results
          .filter(
            (_r, i) =>
              (spy.mock.calls[i]![1] as Intl.DateTimeFormatOptions | undefined)?.timeZone === tz,
          )
          .map((r) => r.value as Intl.DateTimeFormat);
      // One construction for tzA despite two polls (non-memoized code builds two per poll → four).
      expect(builtFor(tzA)).toHaveLength(1);
      // A different zone keys a distinct, separately-built formatter.
      expect(builtFor(tzB)).toHaveLength(1);
      expect(builtFor(tzA)[0]).not.toBe(builtFor(tzB)[0]);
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
    await insertBooking({ tableId, date: "2026-09-15", time: "11:29" });
    await insertBooking({ tableId, date: "2026-09-15", time: "11:45" });
    await insertBooking({ tableId, date: "2026-09-15", time: "12:20" });

    const booking = await withTransaction(db, async (tx) =>
      BOOKINGS_FLOOR_ANNOTATIONS.seating?.read(tx, MADRID_NOON, tableId),
    );
    expect(booking).toMatchObject({ time: "11:45", name: "Ana", partySize: 2, note: null });
    expect((await annotate(MADRID_NOON, [tableId])).get(tableId)).toEqual({
      reservedTime: "11:45",
    });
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

describe("seating a booked guest", () => {
  async function bookingIdOn(tableId: string, time: string): Promise<string> {
    const rows = await db.execute<{ id: string }>(
      sql`select id from bookings where table_id = ${tableId} and booking_time = ${time}`,
    );
    return rows.rows[0]!.id;
  }

  it("opens the tab with the booking's name and party and marks the booking seated on it", async () => {
    await setupVenue();
    const tableId = await makeTable("Window");
    await insertBooking({ tableId, date: "2026-09-15", time: "12:15" });
    const bookingId = await bookingIdOn(tableId, "12:15");
    const parties: { name: string; partySize: number }[] = [];

    const seated = await withTransaction(db, async (tx) =>
      BOOKINGS_FLOOR_ANNOTATIONS.seating!.open(
        tx,
        MADRID_NOON,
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
      tableId,
      tabId: seated.tabId,
    });
  });

  it.each([
    ["another table", { status: "booked", date: "2026-09-15", otherTable: true }],
    ["another day", { status: "booked", date: "2026-09-16", otherTable: false }],
    ["a cancelled booking", { status: "cancelled", date: "2026-09-15", otherTable: false }],
  ])("refuses to seat %s and opens no tab", async (_case, c) => {
    await setupVenue();
    const tableId = await makeTable("Window");
    const elsewhere = await makeTable("Door");
    await insertBooking({ tableId, date: c.date, time: "12:15", status: c.status });
    const bookingId = await bookingIdOn(tableId, "12:15");
    const seat = vi.fn(async () => ({ tabId: "never" }));

    await expect(
      withTransaction(db, (tx) =>
        BOOKINGS_FLOOR_ANNOTATIONS.seating!.open(
          tx,
          MADRID_NOON,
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
