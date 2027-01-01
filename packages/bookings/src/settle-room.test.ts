import { addDay } from "@waitron/shared";
import { BOOKINGS_CHANGE_SOURCES } from "./classification.js";
import { eq } from "drizzle-orm";
import { bookingTables, bookings } from "./schema/bookings.js";
import {
  departments,
  diningTables,
  installChangeFeed,
  subscribeToChanges,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { BookingRoom } from "@waitron/module";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { createBooking, getBooking, updateBooking, type CreateBookingInput } from "./bookings.js";
import { BOOKINGS_FLOOR_ANNOTATIONS } from "./floor.js";
import { readRoom, settleRoom, settleBookingDays } from "./settle-room.js";
import { bookingSlot, keptFor, paintDay, seedBooking, sittings } from "./testing/booking-slot.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";
import { at, businessDay, oneTable } from "./testing/one-table.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS });
beforeEach(() => seedVenue(suite.db, { timeZone: "UTC" }));

it("saves two simultaneous requests for the last table and assigns it only once", async () => {
  const { room, ask, id, createdBy } = await withTransaction(suite.db, oneTable);
  const save = (contactName: string) =>
    withTransaction(suite.db, (tx) =>
      createBooking(
        tx,
        {
          departmentId: ask.departmentId,
          bookingDate: businessDay,
          bookingTime: "19:00",
          partySize: 2,
          contactName,
          createdBy,
        },
        undefined,
        room,
      ),
    );
  const results = await Promise.all([save("Taylor"), save("Morgan")]);
  await withTransaction(suite.db, async (tx) => {
    const first = await getBooking(tx, results[0].id);
    const second = await getBooking(tx, results[1].id);
    expect([first?.tables, second?.tables]).toEqual(
      expect.arrayContaining([[{ id, name: "12" }], []]),
    );
    expect([first?.chosenBy, second?.chosenBy]).toEqual(["waitron", "waitron"]);
  });
});

it("places the edited booking and fills its old day when the party moves", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, book, id } = await oneTable(tx);
    const moving = await book("19:00");
    const waiting = await book("19:30");
    const tables = async (key: string) => (await getBooking(tx, key))?.tables.map((t) => t.id);
    await updateBooking(tx, moving, { partySize: 4 }, undefined, room);
    expect(await tables(moving)).toEqual([id]);
    expect(await tables(waiting)).toEqual([]);
    await updateBooking(tx, moving, { bookingDate: "2027-01-09" }, undefined, room);
    expect(await tables(moving)).toEqual([id]);
    expect(await tables(waiting)).toEqual([id]);
  });
});

it("drops the old zone when moving a booking to another department", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, book, zoneId, units } = await oneTable(tx);
    const key = await book("19:00");
    await tx.update(bookings).set({ wantedZoneId: zoneId }).where(eq(bookings.id, key));
    const [roof] = await tx
      .insert(departments)
      .values({ name: "Roof", tradingName: "Roof" })
      .returning();
    const zone = await seedZone(tx, { name: "Roof", departmentId: roof!.id });
    const [table] = await tx
      .insert(diningTables)
      .values({ zoneId: zone.id, label: "R1" })
      .returning();
    units[0] = { tableIds: [table!.id], zoneId: zone.id, seats: 4, order: 0 };
    await updateBooking(tx, key, { departmentId: roof!.id }, undefined, room);
    expect(await getBooking(tx, key)).toMatchObject({
      wantedZoneId: null,
      tables: [{ id: table!.id }],
    });
  });
});

it("hands a staff choice back to Waitron when the table field is cleared", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, book, id } = await oneTable(tx);
    const key = await book("19:00");
    await updateBooking(tx, key, { tableId: id }, undefined, room);
    expect((await getBooking(tx, key))?.chosenBy).toBe("person");
    await updateBooking(tx, key, { tableId: null }, undefined, room);
    expect(await getBooking(tx, key)).toMatchObject({ chosenBy: "waitron", tables: [{ id }] });
  });
});

it("credits Waitron with the replacement when a staff table leaves the plan", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, book, ask, id, units, zoneId } = await oneTable(tx);
    const bookingId = await book("20:00");
    await updateBooking(tx, bookingId, { tableId: id }, undefined, room);
    const [replacement] = await tx.insert(diningTables).values({ zoneId, label: "14" }).returning();
    units[0]!.tableIds = [replacement!.id];
    await settleRoom(tx, room, ask);
    expect(await getBooking(tx, bookingId)).toMatchObject({
      chosenBy: "waitron",
      tables: [{ id: replacement!.id }],
    });
  });
});

it("asks the room for the layout of other arrivals beside the bookings", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, book, ask } = await oneTable(tx);
    const id = await book("19:00");
    const { layoutOf } = await readRoom(tx, room, ask, [["20:15", at("20:15")]]);
    expect(new Set(layoutOf.keys())).toEqual(new Set([id, "20:15"]));
  });
});

it("tells the party of a seated booking and none for a walk-in", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, book, ask, id, inUse } = await oneTable(tx);
    const bookingId = await book("17:00");
    await tx.update(bookings).set({ status: "seated" }).where(eq(bookings.id, bookingId));
    inUse.push(
      { tableIds: [id], since: at("17:00"), bookingId },
      { tableIds: [id], since: at("17:00"), bookingId: null },
    );
    const { question } = await readRoom(tx, room, ask);
    expect(question.busy.map(({ party }) => party)).toEqual([2, null]);
  });
});

it("gives the last table to the earliest waiting booking even inside two hours", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, book, ask, id } = await oneTable(tx);
    const later = await book("19:30");
    const first = await book("19:00");
    await settleRoom(tx, room, ask);
    expect((await getBooking(tx, first))?.tables).toEqual([{ id, name: "12" }]);
    expect((await getBooking(tx, later))?.tables).toEqual([]);
  });
});

it.each([
  ["a walk-in", "17:15", null, "19:14", "19:15"],
  ["an overstaying walk-in", "15:00", null, "18:29", "18:30"],
  ["a seated booking", "17:15", "18:45", "18:44", "18:45"],
  ["an overstaying booking", "17:15", "17:50", "18:29", "18:30"],
] as const)("holds the table until the end of %s", async (_, since, until, before, release) => {
  await withTransaction(suite.db, async (tx) => {
    const { room, book, ask, id, inUse } = await oneTable(tx);
    let bookingId: string | null = null;
    if (until) {
      bookingId = await book("16:00");
      await tx
        .update(bookings)
        .set({
          status: "seated",
          untilAt: at(until).toISOString(),
        })
        .where(eq(bookings.id, bookingId));
    }
    inUse.push({ tableIds: [id], since: at(since), bookingId });
    const early = await book(before);
    const next = await book(release);
    expect((await settleRoom(tx, room, { ...ask, wanted: early })).found).toBe(false);
    expect((await getBooking(tx, early))?.tables).toEqual([]);
    expect(await settleRoom(tx, room, { ...ask, wanted: next })).toEqual({
      found: true,
      moved: [next],
    });
    expect((await getBooking(tx, next))?.tables).toEqual([{ id, name: "12" }]);
  });
});

it("keeps a request's table from a new party", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, book, ask, id } = await oneTable(tx);
    const request = await book("19:00", "requested");
    await tx.insert(bookingTables).values({ bookingId: request, tableId: id, position: 0 });
    const wanted = await book("19:30");
    expect(await settleRoom(tx, room, { ...ask, wanted })).toEqual({ found: false, moved: [] });
    expect((await getBooking(tx, wanted))?.tables).toEqual([]);
    expect((await getBooking(tx, request))?.tables).toEqual([{ id, name: "12" }]);
  });
});

it("reports a request's lost table when the room no longer has the table", async () => {
  const released: unknown[] = [];
  onTestFinished(
    subscribeToChanges(({ resources }) => {
      for (const r of resources) if (r.type === "bookings.released") released.push(r.id);
    }),
  );
  const request = await withTransaction(suite.db, async (tx) => {
    const { room, book, ask, id, units } = await oneTable(tx);
    const asks = await book("20:00", "requested");
    await tx.insert(bookingTables).values({ bookingId: asks, tableId: id, position: 0 });
    units.length = 0;
    await settleRoom(tx, room, ask);
    expect((await getBooking(tx, asks))?.tables).toEqual([]);
    return asks;
  });
  expect(released).toEqual([request]);
});

it.each([
  ["19:59", "waitron", "12", "booked"],
  ["20:00", "waitron", "14", "booked"],
  ["20:00", "person", "12", "booked"],
  ["20:00", "waitron", "14", "requested"],
] as const)("at 18:00 a %s booking chosen by %s gets table %s (%s)", async (...row) => {
  const [time, chosenBy, label, status] = row;
  await withTransaction(suite.db, async (tx) => {
    const { room, book, ask, id, units, zoneId } = await oneTable(tx);
    const [small] = await tx.insert(diningTables).values({ zoneId, label: "14" }).returning();
    units.push({ tableIds: [small!.id], zoneId, seats: 2, order: 1 });
    const bookingId = await book(time, status);
    await tx.update(bookings).set({ chosenBy }).where(eq(bookings.id, bookingId));
    await tx.insert(bookingTables).values({ bookingId, tableId: id, position: 0 });
    await settleRoom(tx, room, ask);
    expect((await getBooking(tx, bookingId))?.tables.map((t) => t.name)).toEqual([label]);
  });
});

it("fills today's freed table and revisits later days only for a layout change", async () => {
  const { room, ask, id, today, tomorrow, yesterday, inUse } = await withTransaction(
    suite.db,
    async (tx) => {
      const setup = await oneTable(tx);
      const anotherDay = async (date: string) =>
        seedBooking(tx, {
          ...(await bookingSlot(tx, date, "19:00")),
          departmentId: setup.ask.departmentId,
          createdBy: setup.createdBy,
          partySize: 2,
          contactName: "Taylor",
          chosenBy: "waitron",
        });
      return {
        ...setup,
        today: await setup.book("19:00"),
        tomorrow: await anotherDay("2027-01-09"),
        yesterday: await anotherDay("2027-01-07"),
      };
    },
  );
  const held = () =>
    withTransaction(suite.db, async (tx) => {
      const result = [];
      for (const key of [yesterday, today, tomorrow])
        result.push((await getBooking(tx, key))?.tables.map((t) => t.id));
      return result;
    });
  const pass = (future: boolean) =>
    settleBookingDays(suite.db, room, ask.now, future, new AbortController().signal);
  inUse.push({ tableIds: [id], since: ask.now, bookingId: null });
  await pass(false);
  expect(await held()).toEqual([[], [], []]);
  inUse.pop();
  await pass(false);
  expect(await held()).toEqual([[], [id], []]);
  await pass(true);
  expect(await held()).toEqual([[], [id], [id]]);
});

it("looks at every booking of a crowded day, one short transaction at a time", async () => {
  const { room, ask, read } = await withTransaction(suite.db, async (tx) => {
    const setup = await oneTable(tx);
    const rows = await tx
      .insert(diningTables)
      .values(
        Array.from({ length: 60 }, (_, i) => ({
          zoneId: setup.zoneId,
          label: `T${i}`,
          onFloor: true,
        })),
      )
      .returning();
    const tables = rows.map(({ id, zoneId }, order) => ({
      id,
      zoneId,
      order,
      seats: 4,
      lostPerSide: 1,
      moveable: true,
      beside: { across: [], down: [] },
    }));
    const read = vi.fn<BookingRoom["read"]>(async (_, { arrivals }) => ({
      layoutOf: new Map([...arrivals.keys()].map((key) => [key, "front"])),
      layouts: new Map([["front", { units: [], tables }]]),
      inUse: [],
    }));
    const book = async (partySize: number, time: string) => {
      const key = await setup.book(time);
      await tx.update(bookings).set({ partySize }).where(eq(bookings.id, key));
      return key;
    };
    await book(1000, "19:00");
    for (let i = 0; i < 7; i++) await book(6, "19:01");
    for (let i = 0; i < 22; i++) await book(4, "19:02");
    return { ...setup, room: { ...setup.room, read }, read };
  });
  const placed = async () =>
    withTransaction(
      suite.db,
      async (tx) => new Set((await tx.select().from(bookingTables)).map((t) => t.bookingId)).size,
    );
  const controller = new AbortController();
  read.mockImplementationOnce(async (...args) => {
    controller.abort();
    return read(...args);
  });
  await settleBookingDays(suite.db, room, ask.now, true, controller.signal);
  expect(await placed()).toBe(1);
  read.mockClear();
  await settleBookingDays(suite.db, room, ask.now, true, new AbortController().signal);
  expect(await placed()).toBe(29);
  expect(read.mock.calls.length).toBeGreaterThan(1);
  read.mockClear();
  await settleBookingDays(suite.db, room, ask.now, true, new AbortController().signal);
  expect(read).toHaveBeenCalledTimes(1);
});

it("gives a request a table on its own, on a day with no booking", async () => {
  const { room, ask, id, request } = await withTransaction(suite.db, async (tx) => {
    const setup = await oneTable(tx);
    return { ...setup, request: await setup.book("19:00", "requested") };
  });
  await settleBookingDays(suite.db, room, ask.now, false, new AbortController().signal);
  expect(await withTransaction(suite.db, (tx) => getBooking(tx, request))).toMatchObject({
    tables: [{ id }],
  });
});

it("releases the writer between 200 days and emits no changes on a settled pass", async () => {
  const { room, ask } = await withTransaction(suite.db, async (tx) => {
    const setup = await oneTable(tx);
    for (let i = 1; i <= 200; i++)
      await seedBooking(tx, {
        ...(await bookingSlot(tx, addDay(businessDay, i), "19:00")),
        departmentId: setup.ask.departmentId,
        createdBy: setup.createdBy,
        partySize: 2,
        contactName: "Lee",
        chosenBy: "waitron",
      });
    return setup;
  });
  await installChangeFeed(suite.db, BOOKINGS_CHANGE_SOURCES);
  const controller = new AbortController();
  const pass = (signal: AbortSignal) => settleBookingDays(suite.db, room, ask.now, true, signal);
  let notices = 0;
  const unsubscribe = subscribeToChanges(({ resources }) => {
    if (resources.some((r) => r.type === "bookings")) {
      notices++;
      controller.abort();
    }
  });
  const count = () =>
    withTransaction(suite.db, async (tx) => (await tx.select().from(bookingTables)).length);
  try {
    await pass(controller.signal);
    expect(await count()).toBe(1);
    const signal = new AbortController().signal;
    await pass(signal);
    expect(await count()).toBe(200);
    notices = 0;
    await pass(signal);
    expect(notices).toBe(0);
  } finally {
    unsubscribe();
  }
});

it("refuses an automatic unit spanning two saved zones", async () => {
  const { room, ask, key } = await withTransaction(suite.db, async (tx) => {
    const { room, ask, book, units } = await oneTable(tx);
    const zone = await seedZone(tx, { name: "Garden", departmentId: ask.departmentId });
    const [other] = await tx
      .insert(diningTables)
      .values({ zoneId: zone.id, label: "G1" })
      .returning();
    units[0]!.tableIds.push(other!.id);
    return { room, ask, key: await book("21:00") };
  });
  await expect(withTransaction(suite.db, (tx) => settleRoom(tx, room, ask))).rejects.toMatchObject({
    code: "booking.tables_in_different_zones",
    params: { field: "tableId", firstTable: "12", secondTable: "G1" },
  });
  expect(await withTransaction(suite.db, (tx) => getBooking(tx, key))).toMatchObject({
    tables: [],
  });
});

it("places only the edited automatic arrival again inside two hours", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, book, ask, id, units, zoneId } = await oneTable(tx);
    const fixed = await book("19:00");
    const moving = await book("22:00");
    await settleRoom(tx, room, ask);
    const [other] = await tx.insert(diningTables).values({ zoneId, label: "14" }).returning();
    units.push({ tableIds: [other!.id], zoneId, seats: 4, order: 1 });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(ask.now);
      await updateBooking(tx, moving, { bookingTime: "18:45" }, undefined, room);
      expect((await getBooking(tx, moving))?.tables).toEqual([{ id: other!.id, name: "14" }]);
      expect((await getBooking(tx, fixed))?.tables).toEqual([{ id, name: "12" }]);
    } finally {
      vi.useRealTimers();
    }
  });
});

const edits = [{ bookingTime: "21:00" }, { bookingDate: "2027-01-09" }, { partySize: 5 }];
it.each(edits)("reports a lost table after %j and checks a staff choice", async (edit) => {
  const released: unknown[] = [];
  onTestFinished(
    subscribeToChanges(({ resources }) => {
      for (const r of resources) if (r.type === "bookings.released") released.push(r.id);
    }),
  );
  const id = await withTransaction(suite.db, async (tx) => {
    const { room, book, ask, id, units } = await oneTable(tx);
    const key = await book("19:00");
    await settleRoom(tx, room, ask);
    units.length = 0;
    const dinner = async () => "Dinner";
    await updateBooking(tx, key, edit, dinner, room);
    expect((await getBooking(tx, key))?.tables).toEqual([]);
    await expect(updateBooking(tx, key, { tableId: id }, dinner, room)).rejects.toMatchObject({
      code: "booking.table_off_layout",
    });
    const other = await book("16:00");
    await updateBooking(tx, other, { bookingTime: "17:00" }, dinner, room);
    await tx.insert(bookingTables).values({ bookingId: other, tableId: id, position: 0 });
    await updateBooking(tx, other, { tableId: null }, dinner, room);
    return key;
  });
  expect(released).toEqual([id]);
});

it.each([
  ["moves by itself to a free table", true, businessDay, "14"],
  ["stays where it is with no free table", false, businessDay, "12"],
  ["is left alone by a walk-in of the day before", true, "2027-01-07", "12"],
] as const)(
  "a booking three hours away %s when a walk-in stays until the next sitting",
  async (_, free, since, label) => {
    await withTransaction(suite.db, async (tx) => {
      const { room, book, ask, id, inUse, units, zoneId } = await oneTable(tx);
      if (free) {
        const [other] = await tx.insert(diningTables).values({ zoneId, label: "14" }).returning();
        units.push({ tableIds: [other!.id], zoneId, seats: 4, order: 1 });
      }
      await paintDay(tx, ask.departmentId, businessDay, {
        "13:00-23:30": sittings("13:00", "21:30"),
      });
      const bookingId = await book("21:00");
      await tx.insert(bookingTables).values({ bookingId, tableId: id, position: 0 });
      inUse.push({ tableIds: [id], since: new Date(since + "T17:00Z"), bookingId: null });
      await settleRoom(tx, room, ask);
      expect((await getBooking(tx, bookingId))?.tables.map((t) => t.name)).toEqual([label]);
    });
  },
);

it("keeps to the painted profile's zones, unless staff name one or the booking is already elsewhere", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, book, ask, units, zoneId } = await oneTable(tx);
    const { departmentId } = ask;
    const bar = await seedZone(tx, { name: "Bar", departmentId });
    const stools = await tx
      .insert(diningTables)
      .values(["B1", "B2", "B3"].map((label) => ({ zoneId: bar.id, label })))
      .returning();
    for (const { id } of stools)
      units.push({ tableIds: [id], zoneId: bar.id, seats: 2, order: units.length });
    await paintDay(tx, departmentId, businessDay, {
      "20:00-23:00": { zones: [{ zoneId, sizes: [], walkInTables: 0 }] },
    });
    const tables = async (key: string) => (await getBooking(tx, key))?.tables.map((t) => t.name);
    const unpainted = await book("23:30");
    const painted = await book("21:00");
    const named = await book("21:00");
    await tx.update(bookings).set({ wantedZoneId: bar.id }).where(eq(bookings.id, named));
    const atBar = await book("21:00");
    await tx
      .insert(bookingTables)
      .values({ bookingId: atBar, tableId: stools[1]!.id, position: 0 });
    await settleRoom(tx, room, ask);
    expect(await tables(unpainted)).toEqual(["B1"]);
    expect(await tables(painted)).toEqual(["12"]);
    expect(await tables(named)).toEqual(["B1"]);
    expect(await tables(atBar)).toEqual(["B2"]);
  });
});

it("keeps a table booked after midnight as the evening before is painted", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, ask, createdBy } = await oneTable(tx);
    const { departmentId } = ask;
    await paintDay(tx, departmentId, businessDay, { "20:00-02:00": keptFor(90) });
    const instant = new Date("2027-01-09T00:30:00Z");
    const late = { ...room, arrival: async () => ({ instant, businessDay }) };
    const { id } = await createBooking(
      tx,
      {
        departmentId,
        bookingDate: "2027-01-09",
        bookingTime: "00:30",
        partySize: 2,
        contactName: "Taylor",
        createdBy,
      },
      undefined,
      late,
    );
    expect(await getBooking(tx, id)).toMatchObject({ untilAt: "2027-01-09T02:00:00.000Z" });
  });
});

async function walkInAsk(tx: Transaction, spare: string[]) {
  const { room, book, ask, id, units, zoneId } = await oneTable(tx);
  const { departmentId, now } = ask;
  const addTable = async (label: string) =>
    (await tx.insert(diningTables).values({ zoneId, label }).returning())[0]!.id;
  for (const label of spare)
    units.push({ tableIds: [await addTable(label)], zoneId, seats: 4, order: units.length });
  await paintDay(tx, departmentId, businessDay, { "13:00-23:30": keptFor(180) });
  const bookAt = async (
    tableId: string,
    time: string,
    chosenBy: "waitron" | "person",
    status?: "requested",
  ) => {
    const bookingId = await book(time, status);
    await tx.update(bookings).set({ chosenBy }).where(eq(bookings.id, bookingId));
    await tx.insert(bookingTables).values({ bookingId, tableId, position: 0 });
    return bookingId;
  };
  const reach = async (...tableIds: string[]) => {
    const before = await tx.select().from(bookingTables);
    const { walkInReach } = BOOKINGS_FLOOR_ANNOTATIONS.seating!;
    const answer = await walkInReach(tx, room, { departmentId, now, tableIds });
    expect(await tx.select().from(bookingTables)).toEqual(before);
    return Object.fromEntries(answer);
  };
  return { id, addTable, bookAt, reach };
}

it.each([
  ["moves when another table is free", ["14"], "20:59", "moves"],
  ["stays when no other table is free", [], "20:59", "stays"],
  ["stays when it is exactly two hours away", ["14"], "20:00", "stays"],
  ["stays when it is two hours and four minutes away", ["14"], "20:04", "stays"],
  ["moves when it is two hours and five minutes away", ["14"], "20:05", "moves"],
  ["is not reached when it arrives as the walk-in's time ends", ["14"], "21:00", null],
  ["is not reached when it is under two hours away", ["14"], "19:59", null],
])("on a walk-in's table, a booking Waitron placed %s", async (_, spare, time, answer) => {
  await withTransaction(suite.db, async (tx) => {
    const { id, bookAt, reach } = await walkInAsk(tx, spare);
    const bookingId = await bookAt(id, time, "waitron");
    expect(await reach(id)).toEqual(answer ? { [bookingId]: answer } : {});
  });
});

it.each([
  ["moves when another table is free", ["14"], "moves"],
  ["stays when no other table is free", [], "stays"],
])("on a walk-in's table, a guest's request %s", async (_, spare, answer) => {
  await withTransaction(suite.db, async (tx) => {
    const { id, bookAt, reach } = await walkInAsk(tx, spare);
    const request = await bookAt(id, "20:30", "waitron", "requested");
    expect(await reach(id)).toEqual({ [request]: answer });
  });
});

it("on a walk-in's tables, a booking a person placed stays, even off the plan", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { id, addTable, bookAt, reach } = await walkInAsk(tx, ["14", "15"]);
    const person = await bookAt(id, "20:30", "person");
    expect(await reach(id)).toEqual({ [person]: "stays" });
    const offPlan = await addTable("16");
    const moved = await bookAt(offPlan, "20:30", "waitron");
    const kept = await bookAt(offPlan, "20:30", "person");
    expect(await reach(offPlan)).toEqual({ [moved]: "moves", [kept]: "stays" });
  });
});

/** The one table, inside, seats two and is kept for walk-ins; one on the terrace seats four. */
async function keptInside(tx: Transaction) {
  const one = await oneTable(tx);
  const { units, zoneId: inside, ask, book } = one;
  const { departmentId, now } = ask;
  const terrace = (await seedZone(tx, { name: "Terrace", departmentId })).id;
  units[0]!.seats = 2;
  const addTable = async (label: string, zoneId: string, seats: number) => {
    const [table] = await tx.insert(diningTables).values({ zoneId, label }).returning();
    units.push({ tableIds: [table!.id], zoneId, seats, order: units.length });
    return table!.id;
  };
  const outside = await addTable("T1", terrace, 4);
  const paint = (insideSizes: (number | null)[], walkInTables: number, largestParty?: number) =>
    paintDay(tx, departmentId, businessDay, {
      "13:00-23:30": {
        largestParty,
        zones: [
          { zoneId: inside, sizes: insideSizes, walkInTables },
          { zoneId: terrace, sizes: [], walkInTables: 0 },
        ],
      },
    });
  const coupleAt = async (tableId: string, source: "online" | "staff") => {
    const bookingId = await book("21:00");
    await tx.update(bookings).set({ source }).where(eq(bookings.id, bookingId));
    await tx.insert(bookingTables).values({ bookingId, tableId, position: 0 });
    return bookingId;
  };
  const tablesOf = async (id: string) => (await getBooking(tx, id))?.tables.map((t) => t.name);
  const party = (partySize: number, guest?: CreateBookingInput["guest"]) => ({
    departmentId,
    bookingDate: businessDay,
    bookingTime: "21:00",
    partySize,
    contactName: "Morgan",
    createdBy: one.createdBy,
    guest,
  });
  const save = async (...of: Parameters<typeof party>) =>
    (await createBooking(tx, party(...of), undefined, one.room, now)).id;
  return { ...one, inside, terrace, outside, addTable, paint, coupleAt, tablesOf, save };
}

it.each([
  ["online", "T1"],
  ["staff", "12"],
] as const)(
  "puts the room in order with a couple booked by %s at table %s, one being kept for walk-ins",
  async (source, label) => {
    await withTransaction(suite.db, async (tx) => {
      const { room, ask, outside, paint, coupleAt, tablesOf } = await keptInside(tx);
      await paint([], 1);
      const couple = await coupleAt(outside, source);
      await settleRoom(tx, room, ask);
      expect(await tablesOf(couple)).toEqual([label]);
    });
  },
);

it("gives an online booking without a table one kept for walk-ins", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, ask, book, outside, paint, coupleAt, tablesOf } = await keptInside(tx);
    await paint([], 1);
    await coupleAt(outside, "online");
    const waiting = await book("21:00");
    await tx.update(bookings).set({ source: "online" }).where(eq(bookings.id, waiting));
    await settleRoom(tx, room, ask);
    expect(await tablesOf(waiting)).toEqual(["12"]);
  });
});

it("leaves an online booking at the kept table it already has", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, ask, id, paint, coupleAt, tablesOf } = await keptInside(tx);
    await paint([], 1);
    const couple = await coupleAt(id, "online");
    await settleRoom(tx, room, ask);
    expect(await tablesOf(couple)).toEqual(["12"]);
  });
});

it("moves an online booking to a kept table when a staff save needs its own", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { outside, paint, coupleAt, tablesOf, save } = await keptInside(tx);
    await paint([], 1);
    const couple = await coupleAt(outside, "online");
    expect(await tablesOf(await save(4))).toEqual(["T1"]);
    expect(await tablesOf(couple)).toEqual(["12"]);
  });
});

it.each([
  ["online", "T1"],
  ["staff", "14"],
] as const)(
  "gives a couple booked by %s who lose their table table %s, inside taking one couple online",
  async (source, label) => {
    await withTransaction(suite.db, async (tx) => {
      const { room, ask, id, inside, units, ...rest } = await keptInside(tx);
      const { addTable, paint, coupleAt, tablesOf } = rest;
      await addTable("14", inside, 2);
      const gone = await addTable("15", inside, 2);
      units.pop();
      await paint([null, 1], 0);
      const first = await coupleAt(id, "online");
      const second = await coupleAt(gone, source);
      await settleRoom(tx, room, ask);
      expect(await tablesOf(first)).toEqual(["12"]);
      expect(await tablesOf(second)).toEqual([label]);
    });
  },
);

it("finds a table for a party larger than the profile's largest when staff save it", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { room, ask, id, paint, coupleAt, tablesOf, save } = await keptInside(tx);
    await paint([], 0, 2);
    const online = await coupleAt(id, "online");
    await updateBooking(tx, online, { partySize: 4 }, undefined, room, ask.now);
    expect(await tablesOf(online)).toEqual(["T1"]);
    await updateBooking(tx, online, { partySize: 2 }, undefined, room, ask.now);
    expect(await tablesOf(await save(4))).toEqual(["T1"]);
  });
});

it("keeps a guest's own save to the offered areas, the limits and the tables for walk-ins", async () => {
  await withTransaction(suite.db, async (tx) => {
    const { inside, terrace, paint, tablesOf, save } = await keptInside(tx);
    await paint([], 1, 3);
    expect(await tablesOf(await save(2, { zoneIds: [inside], stays: false }))).toEqual([]);
    expect(await tablesOf(await save(4, { zoneIds: [terrace], stays: false }))).toEqual([]);
    expect(await tablesOf(await save(2, { zoneIds: [terrace], stays: false }))).toEqual(["T1"]);
  });
});

it.each([
  [true, "T1"],
  [false, "12"],
])("changes a guest's booking with stays %s to table %s", async (stays, label) => {
  await withTransaction(suite.db, async (tx) => {
    const { room, ask, inside, outside, ...rest } = await keptInside(tx);
    const { terrace, paint, coupleAt, tablesOf } = rest;
    await paint([], 0);
    const couple = await coupleAt(outside, "staff");
    const guest = { zoneIds: [inside, terrace], stays };
    await updateBooking(tx, couple, { partySize: 1, guest }, undefined, room, ask.now);
    expect(await tablesOf(couple)).toEqual([label]);
  });
});
