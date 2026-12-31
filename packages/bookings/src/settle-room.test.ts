import { eq } from "drizzle-orm";
import { bookingTables, bookings } from "./schema/bookings.js";
import { diningTables, withTransaction, type Transaction } from "@waitron/db";
import { seedPerson, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { BookingRoom } from "@waitron/module";
import { expect, it } from "vitest";
import { createBooking, getBooking, updateBooking } from "./bookings.js";
import { settleRoom } from "./settle-room.js";
import { bookingSlot, seedBooking } from "./testing/booking-slot.js";
import { fakeCore } from "./testing/fake-core.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS });
const businessDay = "2027-01-08";
const at = (time: string) => new Date(businessDay + "T" + time + "Z");

async function oneTable(tx: Transaction) {
  const createdBy = await seedPerson(tx);
  const { id: zoneId, departmentId } = await seedZone(tx, { name: "Dining" });
  const [table] = await tx
    .insert(diningTables)
    .values({ zoneId, label: "12", onFloor: true })
    .returning();
  const id = table!.id;
  const inUse: { tableIds: string[]; since: Date; bookingId: string | null }[] = [];
  const units = [{ tableIds: [id], zoneId, seats: 4, order: 0 }];
  const room: BookingRoom = {
    ...fakeCore({ nodeId: "unused" }).bookingRoom,
    async read(_, { arrivals }) {
      return {
        layoutOf: new Map([...arrivals.keys()].map((key) => [key, "front"])),
        layouts: new Map([["front", { units, tables: [] }]]),
        inUse,
      };
    },
  };
  const book = async (time: string) =>
    seedBooking(tx, {
      ...(await bookingSlot(tx, businessDay, time)),
      departmentId,
      createdBy,
      partySize: 2,
      contactName: "Taylor",
      chosenBy: "waitron",
    });
  const ask = { departmentId, businessDay, now: at("18:00"), steps: 100 };
  return { room, book, ask, id, inUse, units, zoneId, createdBy };
}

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

it.each([
  ["19:59", "waitron", "12"],
  ["20:00", "waitron", "14"],
  ["20:00", "person", "12"],
] as const)("at 18:00 a %s booking chosen by %s gets table %s", async (time, chosenBy, label) => {
  await withTransaction(suite.db, async (tx) => {
    const { room, book, ask, id, units, zoneId } = await oneTable(tx);
    const [small] = await tx.insert(diningTables).values({ zoneId, label: "14" }).returning();
    units.push({ tableIds: [small!.id], zoneId, seats: 2, order: 1 });
    const bookingId = await book(time);
    await tx.update(bookings).set({ chosenBy }).where(eq(bookings.id, bookingId));
    await tx.insert(bookingTables).values({ bookingId, tableId: id, position: 0 });
    await settleRoom(tx, room, ask);
    expect((await getBooking(tx, bookingId))?.tables.map((t) => t.name)).toEqual([label]);
  });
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
