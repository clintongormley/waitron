import { registerBookingRoom } from "./booking-room-job.js";
import { createJobRunner } from "./job-runner.js";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { zoneLayoutsOn } from "./floor-layout-due.js";
import { expect, it, onTestFinished, vi } from "vitest";
import { moduleCoreServices } from "./parties.js";
import { OPERATOR, seat, inTx, setupPartyVenue } from "./testing/party-venue.js";
import { beside } from "./booking-room-beside.js";
import {
  CORE_CHANGE_SOURCES,
  billDepartures,
  floorPlanTables,
  incidents,
  installChangeFeed,
  parties,
  partyTables,
  subscribeToChanges,
  diningTables,
  tableTypes,
  workingOrders,
} from "@waitron/db";
import { eq } from "drizzle-orm";
import { createTable } from "./testing/live-table.js";
import { listTables } from "./tables.js";
import { defaultLayout } from "./testing/floor-sets.js";
import { readLayout, saveLayout } from "./floor-plan.js";
import { resetZone } from "./floor-today-store.js";
import { takeOffToday } from "./floor-today-edits.js";
import { writeMerge } from "./floor-today-merges.js";
import { bookingRoom, bookingRoomFor, roomAt, roomDay } from "./booking-room.js";
import { plannedZone, setsDepartment, standardAndDinner } from "./testing/floor-today-venue.js";
import {
  VENUE_SERVICE_CHANGE_SOURCES,
  replaceMenuWeek,
  replaceZoneClosedWeek,
  saveSpecialDay,
} from "@waitron/venue-service";
import {
  BOOKINGS_CHANGE_SOURCES,
  BOOKINGS_CUSTOMERS,
  BOOKINGS_TABLE_REMOVAL,
  bookings,
  bookingTables,
  settleBookingDays,
} from "@waitron/bookings";
import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("uses the venue day, skips the missing hour and takes the first repeated minute", async () => {
  const venue = await setupPartyVenue(suite.db);
  await seedBusinessDay(suite.db, { timeZone: "Europe/Madrid", dayCutover: "05:00:00" });
  const { bookingRoom } = moduleCoreServices(venue.cfg, [], () => new Date());
  const arrival = (date: string, time: string) =>
    inTx(venue, (tx) => bookingRoom.arrival(tx, { date, time }));
  expect(await arrival("2026-03-29", "00:15")).toEqual({
    instant: new Date("2026-03-28T23:15:00Z"),
    businessDay: "2026-03-28",
  });
  expect(await arrival("2026-03-29", "02:30")).toBeNull();
  expect(await arrival("2026-10-25", "02:30:00")).toEqual({
    instant: new Date("2026-10-25T00:30:00Z"),
    businessDay: "2026-10-24",
  });
  expect((await arrival("2026-10-25", "02:30:45"))?.instant).toEqual(
    new Date("2026-10-25T00:30:45Z"),
  );
  expect((await arrival("2026-10-25", "05:00"))?.businessDay).toBe("2026-10-25");
});

it("counts a one-square gap and half the shorter edge, in either direction", () => {
  const centre = { x: 10, y: 10, width: 8, height: 8, rotation: 0 };
  const places = new Map([
    ["centre", centre],
    ["right", { ...centre, x: 19, y: 16, height: 4 }],
    ["corner", { ...centre, x: 2, y: 17, height: 4 }],
    ["above", { ...centre, y: 2 }],
    ["far", { ...centre, y: 20 }],
    ["turned", { ...centre, x: 2, rotation: 90 }],
  ]);
  expect(beside(centre, places)).toEqual({ across: ["right"], down: ["above"] });
  expect(beside(places.get("right")!, places).across).toContain("centre");
});

it("measures a turned rectangle along its own sides", () => {
  const table = { x: 10, y: 10, width: 12, height: 4, rotation: 90 };
  expect(
    beside(
      table,
      new Map([
        ["end", { ...table, y: 23 }],
        ["side", { ...table, x: 15 }],
        ["overlap", { ...table, y: 14 }],
      ]),
    ),
  ).toEqual({ across: ["end"], down: ["side"] });
});

const now = new Date("2026-10-10T12:00:00Z");
const tomorrow = new Date("2026-10-11T12:00:00Z");

async function plannedRoom() {
  const venue = await setupPartyVenue(suite.db);
  const zoneId = venue.tables.zoneId;
  return inTx(venue, async (tx) => {
    const ref = await defaultLayout(tx, zoneId);
    const { departmentId, revision } = await readLayout(tx, ref);
    const [type] = await tx
      .insert(tableTypes)
      .values({
        departmentId,
        name: "Four places",
        seats: 4,
        lostPerSide: 2,
      })
      .returning();
    const entry = (key: string, x: number | null) => ({
      key,
      label: key,
      seats: null,
      typeId: type!.id,
      fixed: key === "C",
      placement:
        x === null ? null : { x, y: 0, width: 8, height: 8, rotation: 0, shape: "rect" as const },
      partKeys: [] as string[],
    });
    const { ids } = await saveLayout(
      tx,
      [],
      ref,
      {
        revision,
        tables: [
          entry("A", 0),
          entry("B", 9),
          entry("C", 30),
          entry("Spare", null),
          entry("D", null),
          entry("E", null),
          { ...entry("Long", 50), typeId: undefined, seats: 7, partKeys: ["D", "E"] },
        ],
      },
      now,
    );
    await resetZone(tx, [], zoneId, now, "due");
    const rows = await tx.select().from(diningTables).where(eq(diningTables.zoneId, zoneId));
    const id = (key: string) => rows.find((row) => row.planTableId === ids[key])!.id;
    return { venue, zoneId, departmentId, id, entry, ids, ref };
  });
}

it("reads the coming plan with working ids, type losses and one row for a joined table", async () => {
  const { venue, zoneId, departmentId, id } = await plannedRoom();
  const room = await inTx(venue, (tx) => roomAt(tx, departmentId, now, tomorrow));
  expect(room.layout.tables).toMatchObject([
    {
      id: id("A"),
      zoneId,
      seats: 4,
      lostPerSide: 2,
      moveable: true,
      beside: { across: [id("B")], down: [] },
    },
    { id: id("B"), beside: { across: [id("A")], down: [] } },
    { id: id("C"), moveable: false },
  ]);
  expect(room.layout.units).toMatchObject([{ tableIds: [id("D"), id("E")], zoneId, seats: 7 }]);
  expect(room.zones.find((zone) => zone.id === zoneId)?.tables).toEqual([
    { ids: [id("A")], name: "A", seats: 4 },
    { ids: [id("B")], name: "B", seats: 4 },
    { ids: [id("C")], name: "C", seats: 4 },
    { ids: [id("D"), id("E")], name: "Long", seats: 7 },
  ]);
});

it("uses the till join and removal only on the day laid out", async () => {
  const { venue, departmentId, id } = await plannedRoom();
  await inTx(venue, async (tx) => {
    await writeMerge(tx, {
      movingId: id("B"),
      targetId: id("A"),
      side: "right",
      seats: 6,
      free: true,
    });
    await takeOffToday(tx, id("C"), [], now);
    const today = await roomAt(tx, departmentId, now, now);
    expect(today.layout.tables).toEqual([]);
    expect(today.layout.units).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tableIds: [id("A"), id("B")], seats: 6 }),
        expect.objectContaining({ tableIds: [id("D"), id("E")], seats: 7 }),
      ]),
    );
    expect((await roomAt(tx, departmentId, now, tomorrow)).layout.tables.map((t) => t.id)).toEqual([
      id("A"),
      id("B"),
      id("C"),
    ]);
  });
});

it("keeps a table off today when the same plan is edited", async () => {
  const { venue, departmentId, zoneId, id } = await plannedRoom();
  await inTx(venue, async (tx) => {
    await takeOffToday(tx, id("C"), [], now);
    const ref = await defaultLayout(tx, zoneId);
    const { tables, revision } = await readLayout(tx, ref);
    await saveLayout(
      tx,
      [],
      ref,
      {
        revision,
        tables: tables.map((t) => ({
          id: t.id,
          key: t.id,
          label: t.label,
          seats: t.seats,
          fixed: t.fixed,
          typeId: t.typeId ?? undefined,
          placement: t.label === "C" ? { ...t.placement!, x: 31 } : t.placement,
          partKeys: t.partIds,
        })),
      },
      now,
    );
    expect((await roomAt(tx, departmentId, now, now)).layout.tables.map((t) => t.id)).toEqual([
      id("A"),
      id("B"),
    ]);
  });
});

it("shows both plans over the day, with the dinner join only at dinner", async () => {
  const venue = await setupPartyVenue(suite.db);
  const { d, live } = await standardAndDinner(
    venue,
    now,
    [
      { key: "a", label: "One" },
      { key: "b", label: "Two" },
      { key: "pair", label: "Pair", partKeys: ["a", "b"] },
    ],
    { standard: { a: 0, b: 10 }, dinner: { pair: 0 } },
  );
  await inTx(venue, async (tx) => {
    const dinner = await roomAt(tx, d.departmentId, now, new Date("2026-10-11T19:00Z"));
    expect(dinner.layout.units).toMatchObject([{ tableIds: [live("a"), live("b")], seats: 4 }]);
    expect(dinner.layout.tables).toEqual([]);
    const evening = new Date("2026-10-10T19:00Z");
    await resetZone(tx, [], d.zoneId, evening, "due");
    const tonight = await roomDay(tx, d.departmentId, evening, "2026-10-10");
    expect(tonight.zones.flatMap((z) => z.tables.map((t) => t.name))).toEqual([
      "One",
      "Pair",
      "Two",
    ]);
    await replaceZoneClosedWeek(
      tx,
      d.zoneId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        ranges: [
          { startsAt: "12:00", endsAt: "13:00" },
          { startsAt: "20:00", endsAt: "20:30" },
        ],
      })),
      1,
      now,
    );
    const day = await roomDay(tx, d.departmentId, now, "2026-10-11");
    expect(day.periods).toEqual([
      {
        name: "Lunch",
        zones: [
          expect.objectContaining({
            tables: [
              expect.objectContaining({ name: "One" }),
              expect.objectContaining({ name: "Two" }),
            ],
          }),
        ],
        startsAt: new Date("2026-10-11T10:00Z"),
        endsAt: new Date("2026-10-11T13:00Z"),
      },
      {
        name: "Dinner",
        zones: dinner.zones,
        startsAt: new Date("2026-10-11T18:00Z"),
        endsAt: new Date("2026-10-11T21:00Z"),
      },
    ]);
    expect(day.zones).toMatchObject([
      {
        id: d.zoneId,
        tables: [
          { ids: [live("a")], name: "One" },
          { ids: [live("a"), live("b")], name: "Pair" },
          { ids: [live("b")], name: "Two" },
        ],
      },
    ]);
  });
});

it("keeps every diary row when the zone is closed for the whole business day", async () => {
  const { venue, zoneId, departmentId, id } = await plannedRoom();
  await inTx(venue, async (tx) => {
    await replaceZoneClosedWeek(
      tx,
      zoneId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        ranges: [{ startsAt: "05:00", endsAt: "05:00" }],
      })),
      1,
      now,
    );
    expect((await roomAt(tx, departmentId, now, tomorrow)).layout).toEqual({
      tables: [],
      units: [],
    });
    const day = await roomDay(tx, departmentId, now, "2026-10-11");
    expect(day.zones.find((zone) => zone.id === zoneId)?.tables.map((row) => row.ids)).toEqual([
      [id("A")],
      [id("B")],
      [id("C")],
      [id("D"), id("E")],
    ]);
  });
});

it("keeps tables on a closed special day but excludes a zone during its own closure", async () => {
  const { venue, zoneId, departmentId } = await plannedRoom();
  await inTx(venue, async (tx) => {
    await replaceZoneClosedWeek(
      tx,
      zoneId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        ranges: [{ startsAt: "19:00", endsAt: "23:00" }],
      })),
      1,
      now,
    );
    await saveSpecialDay(
      tx,
      null,
      {
        name: "Holiday",
        repeatsYearly: false,
        dates: [{ date: "2026-10-11", closedAllDay: true }],
        paint: [],
      },
      now,
      1,
    );
    expect((await roomAt(tx, departmentId, now, tomorrow)).layout.tables).toHaveLength(3);
    expect((await roomAt(tx, departmentId, now, new Date("2026-10-10T18:00Z"))).layout).toEqual({
      tables: [],
      units: [],
    });
    expect((await roomAt(tx, departmentId, now, new Date("2026-10-11T18:00Z"))).layout).toEqual({
      tables: [],
      units: [],
    });
    const day = await roomDay(tx, departmentId, now, "2026-10-11");
    expect(day.periods).toEqual([]);
    expect(day.zones.find((zone) => zone.id === zoneId)?.tables).toHaveLength(4);
  });
});

it("links each arrival to its layout and counts a seated booking once across its joined tables", async () => {
  const { venue, departmentId, id } = await plannedRoom();
  const other = await setsDepartment(venue, now);
  const booked = await seat(venue, id("D"), 4);
  const walkIn = await seat(venue, id("A"), 2);
  await inTx(venue, async (tx) => {
    const { bookingRoom: room } = moduleCoreServices(venue.cfg, [], () => now, BOOKINGS_CUSTOMERS);
    const [booking] = await tx
      .insert(bookings)
      .values({
        ...(await bookingSlot(tx, "2026-10-10", "13:00:00", room)),
        departmentId,
        createdBy: OPERATOR,
        partySize: 4,
        contactName: "Lee",
        tabId: booked.tabId,
        status: "seated",
      })
      .returning();
    await tx
      .update(parties)
      .set({ satDownAt: "2026-10-10T11:04:00.000Z" })
      .where(eq(parties.id, booked.partyId));
    await tx
      .update(parties)
      .set({ satDownAt: null, openedAt: "2026-10-10T11:57:00.000Z" })
      .where(eq(parties.id, walkIn.partyId));
    await takeOffToday(tx, id("C"), [], now);
    const result = await room.read(tx, {
      departmentId,
      now,
      arrivals: new Map([
        ["lunch", now],
        ["next", tomorrow],
        ["later", new Date("2026-10-11T12:15Z")],
      ]),
    });
    expect(result.layouts.size).toBe(2);
    expect(result.inUse).toHaveLength(2);
    expect(result.inUse).toEqual(
      expect.arrayContaining([
        {
          tableIds: [id("D"), id("E")],
          since: new Date("2026-10-10T11:04Z"),
          bookingId: booking!.id,
        },
        { tableIds: [id("A")], since: new Date("2026-10-10T11:57Z"), bookingId: null },
      ]),
    );
    expect(result.layouts.get(result.layoutOf.get("lunch")!)?.tables.map((t) => t.id)).toEqual([
      id("A"),
      id("B"),
    ]);
    expect(result.layouts.get(result.layoutOf.get("next")!)?.tables.map((t) => t.id)).toEqual([
      id("A"),
      id("B"),
      id("C"),
    ]);
    const empty = { now, arrivals: new Map<string, Date>() };
    expect((await room.read(tx, { ...empty, departmentId: other.departmentId })).inUse).toEqual([]);
    await tx.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, booking!.id));
    expect((await room.read(tx, { ...empty, departmentId })).inUse.map((p) => p.bookingId)).toEqual(
      [null, null],
    );
    const day = await room.day(tx, { departmentId, businessDay: "2026-10-10" });
    expect(day.zones.flatMap((z) => z.tables.map((t) => t.name))).not.toContain("C");
  });
});

it("asks only about the department's own bills, one that came from another department included", async () => {
  const { venue, departmentId, id } = await plannedRoom();
  const other = await setsDepartment(venue, now);
  const [roof1, roof2] = await inTx(venue, async (tx) => [
    await createTable(tx, { label: "Roof 1", zoneId: other.zoneId }),
    await createTable(tx, { label: "Roof 2", zoneId: other.zoneId }),
  ]);
  const inside = await seat(venue, id("A"), 2);
  const moved = await seat(venue, roof1!.id, 2);
  const roof = await seat(venue, roof2!.id, 2);
  await inTx(venue, async (tx) => {
    const booked = async (tabId: string, departmentId: string) => {
      const [row] = await tx
        .insert(bookings)
        .values({
          ...(await bookingSlot(tx, "2026-10-10", "13:00:00", bookingRoom)),
          departmentId,
          createdBy: OPERATOR,
          partySize: 2,
          contactName: "Lee",
          tabId,
          status: "seated",
        })
        .returning();
      return row!.id;
    };
    const movedBooking = await booked(moved.tabId, other.departmentId);
    const roofBooking = await booked(roof.tabId, other.departmentId);
    await tx
      .update(workingOrders)
      .set({ partyId: inside.partyId, billNumber: 2 })
      .where(eq(workingOrders.id, moved.tabId));
    await tx.insert(billDepartures).values({ billId: moved.tabId, partyId: moved.partyId });

    const asked = vi.fn(BOOKINGS_CUSTOMERS.read);
    const room = bookingRoomFor(() => now, { ...BOOKINGS_CUSTOMERS, read: asked });
    const inUse = async (of: string) => {
      asked.mockClear();
      const answer = await room.read(tx, { departmentId: of, now, arrivals: new Map() });
      return {
        bookings: answer.inUse.map((p) => p.bookingId).sort(),
        bills: asked.mock.calls.flatMap(([, bills]) => [...bills]).sort(),
      };
    };
    expect(await inUse(departmentId)).toEqual({ bookings: [null], bills: [inside.tabId] });
    expect(await inUse(other.departmentId)).toEqual({
      bookings: [movedBooking, roofBooking].sort(),
      bills: [moved.tabId, roof.tabId].sort(),
    });

    await tx.delete(partyTables).where(eq(partyTables.partyId, moved.partyId));
    expect(await inUse(departmentId)).toEqual({
      bookings: [movedBooking],
      bills: [inside.tabId, moved.tabId].sort(),
    });
    expect(await inUse(other.departmentId)).toEqual({
      bookings: [roofBooking],
      bills: [roof.tabId],
    });
  });
});

it("ends a late service at the spring jump and at the second autumn 02:30", async () => {
  const venue = await setupPartyVenue(suite.db);
  const painted = new Date("2026-03-01T10:00Z");
  const { departmentId, zoneId, dinnerPeriod, lunchPeriod } = await setsDepartment(venue, painted);
  const zones = [{ id: zoneId, name: expect.any(String), tables: [] }];
  await inTx(venue, async (tx) => {
    await replaceMenuWeek(
      tx,
      departmentId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        slots: [
          { periodId: dinnerPeriod, startsAt: "00:30", endsAt: "02:30" },
          { periodId: lunchPeriod, startsAt: "02:30", endsAt: "03:30" },
        ],
      })),
      painted,
      1,
    );
    expect((await roomDay(tx, departmentId, painted, "2026-03-28")).periods).toEqual([
      {
        name: "Dinner",
        zones,
        startsAt: new Date("2026-03-28T23:30Z"),
        endsAt: new Date("2026-03-29T01:00Z"),
      },
      {
        name: "Lunch",
        zones,
        startsAt: new Date("2026-03-29T01:00Z"),
        endsAt: new Date("2026-03-29T01:30Z"),
      },
    ]);
    expect((await roomDay(tx, departmentId, painted, "2026-10-24")).periods).toEqual([
      {
        name: "Dinner",
        zones,
        startsAt: new Date("2026-10-24T22:30Z"),
        endsAt: new Date("2026-10-25T01:30Z"),
      },
      {
        name: "Lunch",
        zones,
        startsAt: new Date("2026-10-25T00:30Z"),
        endsAt: new Date("2026-10-25T02:30Z"),
      },
    ]);
  });
});

it("leaves out a planned join until every member has a working id", async () => {
  const { venue, departmentId, id } = await plannedRoom();
  await inTx(venue, async (tx) => {
    await tx
      .update(diningTables)
      .set({ planTableId: null })
      .where(eq(diningTables.id, id("D")));
    const room = await roomAt(tx, departmentId, now, tomorrow);
    expect(room.layout.units).toEqual([]);
    expect(room.zones.flatMap((zone) => zone.tables.map((t) => t.name))).toEqual(["A", "B", "C"]);
  });
});

it("reads plans once and matches the floor at each service and on a special day", async () => {
  const venue = await setupPartyVenue(suite.db);
  const { d } = await standardAndDinner(venue, now, [{ key: "a", label: "One" }], {
    standard: { a: 0 },
    dinner: { a: 10 },
  });
  const { bookingRoom } = moduleCoreServices(venue.cfg, [], () => now);
  await inTx(venue, async (tx) => {
    await saveSpecialDay(
      tx,
      null,
      {
        name: "Holiday",
        repeatsYearly: false,
        dates: [{ date: "2026-10-12", closedAllDay: true }],
        paint: [],
      },
      now,
      1,
    );
    const arrivals = new Map<string, Date>();
    const expected = new Map<string, string>();
    for (const day of ["2026-10-11", "2026-10-12"]) {
      for (const time of ["12:00", "12:15", "19:00"]) {
        const id = day + "T" + time + "Z";
        const at = new Date(id);
        arrivals.set(id, at);
        const { rows } = await zoneLayoutsOn(tx, [d.zoneId], at, day);
        expected.set(id, JSON.stringify([[d.zoneId, false, rows.get(d.zoneId)!.id]]));
      }
    }
    expect(new Set(expected.values()).size).toBe(2);
    const reads = vi.spyOn(tx, "select");
    const read = () => bookingRoom.read(tx, { departmentId: d.departmentId, now, arrivals });
    expect((await read()).layoutOf).toEqual(expected);
    const count = reads.mock.calls.length;
    reads.mockClear();
    arrivals.set("same", new Date(tomorrow));
    arrivals.set("later", new Date("2026-10-11T12:30Z"));
    await read();
    expect(reads.mock.calls).toHaveLength(count);
    reads.mockRestore();
  });
});

it("revisits tomorrow after a change to opening hours and stops at handover", async () => {
  const { venue, departmentId, zoneId } = await plannedRoom();
  const { bookingRoom } = moduleCoreServices(venue.cfg, [], () => now, BOOKINGS_CUSTOMERS);
  const runner = createJobRunner({ now: () => now, log: vi.fn() });
  try {
    await inTx(venue, async (tx) => {
      await tx.insert(bookings).values({
        ...(await bookingSlot(tx, "2026-10-11", "15:00", bookingRoom)),
        departmentId,
        createdBy: OPERATOR,
        partySize: 4,
        contactName: "Lee",
        chosenBy: "waitron",
      });
    });
    await installChangeFeed(suite.db, VENUE_SERVICE_CHANGE_SOURCES);
    registerBookingRoom(runner, suite.db, bookingRoom, () => true, vi.fn());
    const assigned = () =>
      inTx(venue, async (tx) => (await tx.select().from(bookingTables)).length);
    await inTx(venue, (tx) =>
      replaceZoneClosedWeek(
        tx,
        zoneId,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          ranges: [{ startsAt: "19:00", endsAt: "23:00" }],
        })),
        1,
        now,
      ),
    );
    expect(await assigned()).toBe(0);
    await vi.waitFor(async () => expect(await assigned()).toBe(1), { timeout: 3000 });
    runner.signalStepdown();
    await vi.waitFor(() => expect(runner.views()["booking.room"]?.state).toBe("stopped"));
  } finally {
    await runner.stopJobs();
  }
});

it("moves tomorrow's automatic booking to B in the first pass after removing A", async () => {
  const { venue, departmentId, id, entry, ids, ref } = await plannedRoom();
  const { bookingRoom } = moduleCoreServices(venue.cfg, [], () => now, BOOKINGS_CUSTOMERS);
  const bookingId = await inTx(venue, async (tx) => {
    const key = await seedBooking(tx, {
      ...(await bookingSlot(tx, "2026-10-11", "15:00", bookingRoom)),
      departmentId,
      createdBy: OPERATOR,
      partySize: 4,
      contactName: "Lee",
      chosenBy: "waitron",
      tableId: id("A"),
    });
    const { revision } = await readLayout(tx, ref);
    await saveLayout(
      tx,
      [BOOKINGS_TABLE_REMOVAL],
      ref,
      {
        revision,
        tables: [{ ...entry("B", 9), id: ids.B! }],
      },
      now,
    );
    return key;
  });
  await settleBookingDays(suite.db, bookingRoom, now, true, new AbortController().signal);
  expect(await suite.db.select().from(bookingTables)).toMatchObject([
    { bookingId, tableId: id("B") },
  ]);
});

it("wakes for booking tables without revisiting later days and retries a real layout change only on the primary", async () => {
  const { venue, departmentId, id } = await plannedRoom();
  const { bookingRoom } = moduleCoreServices(venue.cfg, [], () => now, BOOKINGS_CUSTOMERS);
  const runner = createJobRunner({ now: () => now, log: vi.fn() });
  const add = vi.spyOn(runner, "add").mockImplementation(() => {});
  const wake = vi.spyOn(runner, "wake");
  let primary = true;
  await installChangeFeed(suite.db, [
    ...BOOKINGS_CHANGE_SOURCES,
    ...CORE_CHANGE_SOURCES.filter(({ table }) => table === "dining_tables"),
  ]);
  registerBookingRoom(runner, suite.db, bookingRoom, () => primary, vi.fn());
  const job = add.mock.calls[0]![0];
  const pass = () => job.pass({ now, signal: new AbortController().signal });
  try {
    await inTx(venue, async (tx) => {
      for (const date of ["2026-10-10", "2026-10-11"]) {
        await seedBooking(tx, {
          ...(await bookingSlot(tx, date, "15:00", bookingRoom)),
          departmentId,
          createdBy: OPERATOR,
          partySize: 4,
          contactName: "Lee",
          chosenBy: "waitron",
          tableId: date === "2026-10-10" ? id("A") : null,
        });
      }
    });
    expect(wake).toHaveBeenCalledWith("booking.room");
    await pass();
    expect(await suite.db.select().from(bookingTables)).toHaveLength(1);
    wake.mockClear();
    await inTx(venue, async (tx) => {
      await tx
        .update(diningTables)
        .set({ label: "Patio" })
        .where(eq(diningTables.id, id("B")));
      await tx
        .update(bookings)
        .set({ contactName: "Jo" })
        .where(eq(bookings.departmentId, departmentId));
    });
    expect(wake).toHaveBeenCalledWith("booking.room");
    primary = false;
    expect(job.applies()).toBe(false);
    wake.mockClear();
    const gathering = pass();
    await inTx(venue, async (tx) =>
      tx
        .update(bookings)
        .set({ contactName: "Jay" })
        .where(eq(bookings.departmentId, departmentId))
        .run(),
    );
    await gathering;
    expect(wake).not.toHaveBeenCalled();
    expect(await suite.db.select().from(bookingTables)).toHaveLength(1);
    primary = true;
    vi.spyOn(bookingRoom, "read").mockRejectedValueOnce(new Error("layout unavailable"));
    await expect(pass()).rejects.toThrow("layout unavailable");
    await pass();
    expect(await suite.db.select().from(bookingTables)).toHaveLength(2);
  } finally {
    await job.onStop!();
    await runner.stopJobs();
  }
});

it("finds another table for a staff choice whose zone closes, and leaves it there when the zone opens", async () => {
  const { venue, zoneId, departmentId, id } = await plannedRoom();
  const { table, master } = await plannedZone(venue, [{ key: "Inside" }], now);
  await inTx(venue, async (tx) => {
    const [type] = await tx.select().from(tableTypes);
    await tx
      .update(floorPlanTables)
      .set({ typeId: type!.id })
      .where(eq(floorPlanTables.id, master.Inside!));
  });
  const { bookingRoom } = moduleCoreServices(venue.cfg, [], () => now, BOOKINGS_CUSTOMERS);
  const close = (ranges: { startsAt: string; endsAt: string }[]) =>
    inTx(venue, (tx) =>
      replaceZoneClosedWeek(
        tx,
        zoneId,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ranges })),
        1,
        now,
      ),
    );
  const book = (contactName: string, time: string, tableId: string) =>
    inTx(venue, async (tx) =>
      seedBooking(tx, {
        ...(await bookingSlot(tx, "2026-10-11", time, bookingRoom)),
        departmentId,
        createdBy: OPERATOR,
        partySize: 2,
        contactName,
        chosenBy: "person",
        tableId,
      }),
    );
  const lee = await book("Lee", "19:30", id("B"));
  const ana = await book("Ana", "19:45", id("C"));
  const losses = new Set<string>();
  const { refreshBookingWarning } = await import("./booking-room-alert.js");
  const settled = async () => {
    await settleBookingDays(suite.db, bookingRoom, now, true, new AbortController().signal, losses);
    await inTx(venue, (tx) => refreshBookingWarning(tx, losses, now));
    losses.clear();
    const { found } = await inTx(venue, (tx) => BOOKINGS_CUSTOMERS.find(tx, [lee, ana]));
    return new Map(found.map((b) => [b.contactName, [b.chosenBy, ...b.tables.map((t) => t.id)]]));
  };

  expect(await settled()).toEqual(
    new Map([
      ["Lee", ["person", id("B")]],
      ["Ana", ["person", id("C")]],
    ]),
  );
  await close([{ startsAt: "19:00", endsAt: "23:00" }]);
  // One table is free elsewhere, and Lee arrives first.
  expect(await settled()).toEqual(
    new Map([
      ["Lee", ["waitron", table.Inside]],
      ["Ana", ["waitron"]],
    ]),
  );
  expect(await suite.db.select().from(incidents)).toMatchObject([
    { code: "booking.no_table", params: { count: 1, bookingIds: [ana] } },
  ]);
  await close([]);
  // Waitron's own first choice in the zone is A.
  expect(await settled()).toEqual(
    new Map([
      ["Lee", ["waitron", table.Inside]],
      ["Ana", ["waitron", id("A")]],
    ]),
  );
  expect(
    (await suite.db.select().from(incidents)).filter((r) => r.acknowledgedAt === null),
  ).toEqual([]);
});

it("combines released and rearranged bookings, then clears the warning when none still need a table", async () => {
  const { venue, departmentId, id } = await plannedRoom();
  const { bookingRoom } = moduleCoreServices(venue.cfg, [], () => now, BOOKINGS_CUSTOMERS);
  const runner = createJobRunner({ now: () => now, log: vi.fn() });
  const add = vi.spyOn(runner, "add").mockImplementation(() => {});
  registerBookingRoom(runner, suite.db, bookingRoom, () => true, vi.fn());
  const job = add.mock.calls[0]![0];
  const pass = async (at = now) => {
    await job.pass({ now: at, signal: new AbortController().signal });
    return (await suite.db.select().from(incidents)).filter((r) => r.acknowledgedAt === null);
  };
  const guest = { createdBy: OPERATOR, contactName: "Lee", chosenBy: "waitron" } as const;
  const book = (date: string, tableId?: string, partySize = 100) =>
    inTx(venue, async (tx) => {
      const slot = await bookingSlot(tx, date, "19:00", bookingRoom);
      return seedBooking(tx, { ...slot, ...guest, departmentId, partySize, tableId });
    });
  try {
    await book("2026-10-10");
    const moved = await book("2026-10-11", id("A"), 2);
    const later = await book("2026-10-11", id("B"));
    await inTx(venue, async (tx) => {
      for (const key of ["A", "B"]) await BOOKINGS_TABLE_REMOVAL.release(tx, id(key), key);
    });
    vi.spyOn(bookingRoom, "read").mockRejectedValueOnce(new Error("layout unavailable"));
    await expect(pass()).rejects.toThrow("layout unavailable");
    const first = await pass();
    const params = { count: 1, businessDay: "2026-10-11", bookingIds: [later] };
    expect(first).toMatchObject([{ code: "booking.no_table", severity: "warning", params }]);
    const warning = first[0]!.id;
    expect(await suite.db.select().from(bookingTables)).toMatchObject([{ bookingId: moved }]);
    const earlier = await book("2026-10-10", id("C"));
    await inTx(venue, (tx) => takeOffToday(tx, id("C"), [], now));
    const both = { count: 2, businessDay: "2026-10-10", bookingIds: [earlier, later] };
    expect(await pass()).toMatchObject([{ id: warning, params: both }]);
    await inTx(venue, (tx) =>
      tx.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, earlier)),
    );
    expect(await pass()).toMatchObject([{ id: warning, params }]);
    await inTx(venue, (tx) =>
      tx.insert(bookingTables).values({ bookingId: later, tableId: id("C"), position: 0 }),
    );
    expect(await pass()).toEqual([]);
    await inTx(venue, (tx) => BOOKINGS_TABLE_REMOVAL.release(tx, id("C"), "C"));
    expect(await pass()).toMatchObject([{ params }]);
    expect(await pass(new Date("2026-10-12T12:00:00Z"))).toEqual([]);
  } finally {
    await job.onStop!();
    await runner.stopJobs();
  }
});

it("warns about a guest's request that lost its table, until the request is declined", async () => {
  const { venue, departmentId, id } = await plannedRoom();
  const { bookingRoom } = moduleCoreServices(venue.cfg, [], () => now, BOOKINGS_CUSTOMERS);
  const { refreshBookingWarning } = await import("./booking-room-alert.js");
  const request = await inTx(venue, async (tx) => {
    const slot = await bookingSlot(tx, "2026-10-11", "19:00", bookingRoom);
    const guest = { contactName: "Lee", partySize: 2, chosenBy: "waitron" } as const;
    const asked = { source: "online", status: "requested", createdBy: null } as const;
    return seedBooking(tx, { ...slot, ...guest, ...asked, departmentId, tableId: id("A") });
  });
  const released: string[] = [];
  onTestFinished(
    subscribeToChanges(({ resources }) => {
      for (const r of resources) if (r.type === "bookings.released") released.push(r.id!);
    }),
  );
  await inTx(venue, (tx) => BOOKINGS_TABLE_REMOVAL.release(tx, id("A"), "A"));
  expect(released).toEqual([request]);
  const warnings = async () => {
    await inTx(venue, (tx) => refreshBookingWarning(tx, new Set(released), now));
    return (await suite.db.select().from(incidents)).filter((r) => r.acknowledgedAt === null);
  };
  const params = { count: 1, businessDay: "2026-10-11", bookingIds: [request] };
  expect(await warnings()).toMatchObject([{ code: "booking.no_table", params }]);
  await suite.db.update(bookings).set({ status: "declined" }).where(eq(bookings.id, request));
  expect(await warnings()).toEqual([]);
});

it("warns about a late booking that lost its table until its stay ends, not until the day does", async () => {
  const { venue, departmentId } = await plannedRoom();
  const { bookingRoom } = moduleCoreServices(venue.cfg, [], () => now, BOOKINGS_CUSTOMERS);
  const { refreshBookingWarning } = await import("./booking-room-alert.js");
  const slot = await inTx(venue, (tx) => bookingSlot(tx, "2026-10-10", "19:00", bookingRoom));
  const late = await inTx(venue, async (tx) => {
    const guest = { contactName: "Lee", partySize: 2, chosenBy: "waitron" } as const;
    return seedBooking(tx, { ...slot, ...guest, createdBy: OPERATOR, departmentId });
  });
  const stayEnds = Date.parse(slot.untilAt);
  const warnings = async (at: number) => {
    await inTx(venue, (tx) => refreshBookingWarning(tx, new Set([late]), new Date(at)));
    return (await suite.db.select().from(incidents)).filter((r) => r.acknowledgedAt === null);
  };
  expect(await warnings(stayEnds - 60_000)).toMatchObject([{ params: { bookingIds: [late] } }]);
  expect(await warnings(stayEnds)).toEqual([]);
});

it("never chooses a table deleted from the plan, though it still stands today", async () => {
  const { venue, zoneId, departmentId, id } = await plannedRoom();
  const { bookingRoom } = moduleCoreServices(venue.cfg, [], () => now, BOOKINGS_CUSTOMERS);
  const chosen = async () => {
    const bookingId = await inTx(venue, async (tx) =>
      seedBooking(tx, {
        ...(await bookingSlot(tx, "2026-10-10", "20:00", bookingRoom)),
        departmentId,
        createdBy: OPERATOR,
        partySize: 2,
        contactName: "Lee",
        chosenBy: "waitron",
      }),
    );
    await settleBookingDays(suite.db, bookingRoom, now, true, new AbortController().signal);
    return inTx(venue, async (tx) => {
      await tx.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, bookingId));
      const mine = eq(bookingTables.bookingId, bookingId);
      return (await tx.select().from(bookingTables).where(mine)).map(({ tableId }) => tableId);
    });
  };
  await inTx(venue, (tx) => resetZone(tx, [], zoneId, now, "due"));
  expect(await chosen()).toEqual([id("A")]);
  await inTx(venue, async (tx) => {
    const layout = await defaultLayout(tx, zoneId);
    const { revision, tables } = await readLayout(tx, layout);
    const kept = tables
      .filter((t) => t.liveTableId !== id("A"))
      .map((t) => ({ ...t, key: t.id, partKeys: t.partIds, shortName: undefined }));
    await saveLayout(tx, [], layout, { revision, tables: kept }, now);
  });
  expect(await inTx(venue, (tx) => listTables(tx, now))).toContainEqual(
    expect.objectContaining({ id: id("A"), onlyOn: "2026-10-10" }),
  );
  expect(await chosen()).toEqual([id("B")]);
});

it.each([
  ["later that day", "2026-10-10T12:00:00Z"],
  ["within two hours", "2026-10-10T18:00:00Z"],
])("gives a booking moved to a service without its table another one, %s", async (_, at) => {
  const venue = await setupPartyVenue(suite.db);
  const plan = [
    { key: "a", label: "Lunch only" },
    { key: "b", label: "Dinner only" },
  ];
  const { d, live } = await standardAndDinner(venue, now, plan, {
    standard: { a: 0 },
    dinner: { b: 0 },
  });
  const core = moduleCoreServices(venue.cfg, [], () => new Date(at));
  onTestFinished(() => void vi.useRealTimers());
  vi.setSystemTime(new Date(at));
  await inTx(venue, async (tx) => {
    const [type] = await tx
      .insert(tableTypes)
      .values({ departmentId: d.departmentId, name: "Four places", seats: 4, lostPerSide: 2 })
      .returning();
    await tx.update(floorPlanTables).set({ typeId: type!.id });
    const id = await seedBooking(tx, {
      ...(await bookingSlot(tx, "2026-10-10", "14:00:00", core.bookingRoom)),
      departmentId: d.departmentId,
      createdBy: OPERATOR,
      partySize: 2,
      contactName: "Lee",
      chosenBy: "waitron",
      tableId: live("a"),
    });
    const patch = { bookingTime: "21:00" };
    await BOOKINGS_CUSTOMERS.change(tx, id, patch, core.bookingTableOffLayout, core.bookingRoom);
    const held = await tx
      .select({ tableId: bookingTables.tableId })
      .from(bookingTables)
      .where(eq(bookingTables.bookingId, id));
    expect(held).toEqual([{ tableId: live("b") }]);
  });
});

it("refuses a person's table while its zone is closed, as the room reader closes it", async () => {
  const { venue, zoneId, departmentId, id } = await plannedRoom();
  const core = moduleCoreServices(venue.cfg, [], () => now);
  await inTx(venue, async (tx) => {
    await replaceZoneClosedWeek(
      tx,
      zoneId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        ranges: [{ startsAt: "19:00", endsAt: "23:00" }],
      })),
      1,
      now,
    );
    const bookingId = await seedBooking(tx, {
      ...(await bookingSlot(tx, "2026-10-11", "13:00:00", core.bookingRoom)),
      departmentId,
      createdBy: OPERATOR,
      partySize: 2,
      contactName: "Lee",
      chosenBy: "person",
      tableId: id("A"),
    });
    const change = (bookingTime: string) =>
      BOOKINGS_CUSTOMERS.change(
        tx,
        bookingId,
        { bookingTime },
        core.bookingTableOffLayout,
        core.bookingRoom,
      );
    await expect(change("20:30")).rejects.toMatchObject({
      code: "booking.zone_closed",
      params: { field: "tableId", closedZoneName: expect.any(String) },
    });
    await change("18:00");
    await change("23:00");
  });
});

it("marks overdue requests missed on the first pass and arranges the day again", async () => {
  const { venue, departmentId, id } = await plannedRoom();
  const { bookingRoom } = moduleCoreServices(venue.cfg, [], () => now, BOOKINGS_CUSTOMERS);
  const { request, waiting } = await inTx(venue, async (tx) => {
    const slot = await bookingSlot(tx, "2099-10-11", "15:00", bookingRoom);
    const guest = { ...slot, departmentId, partySize: 2, chosenBy: "waitron" } as const;
    const request = await seedBooking(tx, {
      ...guest,
      contactName: "Lee",
      source: "online",
      status: "requested",
      tableId: id("A"),
    });
    const waiting = await seedBooking(tx, { ...guest, contactName: "Sam", createdBy: OPERATOR });
    return { request, waiting };
  });
  const runner = createJobRunner({ now: () => now, log: vi.fn() });
  const add = vi.spyOn(runner, "add").mockImplementation(() => {});
  let primary = false;
  registerBookingRoom(runner, suite.db, bookingRoom, () => primary, vi.fn());
  onTestFinished(async () => {
    for (const [job] of add.mock.calls) await job.onStop?.();
    await runner.stopJobs();
  });
  const job = add.mock.calls.find(([j]) => j.name === "booking.missed_requests")?.[0];
  expect(job).toBeDefined();
  expect(job!.applies()).toBe(false);
  primary = true;
  expect(job!.applies()).toBe(true);
  await job!.pass({ now: new Date("2099-10-11T21:00:00Z"), signal: new AbortController().signal });
  expect(await suite.db.select().from(bookings).where(eq(bookings.id, request))).toMatchObject([
    { status: "missed" },
  ]);
  expect(
    await suite.db.select().from(bookingTables).where(eq(bookingTables.bookingId, waiting)),
  ).toHaveLength(1);
});
