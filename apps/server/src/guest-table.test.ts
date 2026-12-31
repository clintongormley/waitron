import { bookingRoom } from "./booking-room.js";
import { bookingSlot } from "@waitron/bookings/testing/booking-slot.js";
import { bookings } from "@waitron/bookings";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { ALL_MODULES, enabledFloorAnnotators } from "./modules.js";
import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { departments, diningTables, floorZones, guestTableOrders, tableMerges } from "@waitron/db";
import { seedZone, seedPerson, seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { allowTableOrders } from "./guest-approval.js";
import { guestTableHeader } from "./guest-table.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const now = new Date("2026-12-23T12:00:00Z");
const visit = { bills: [], tableId: "a", partyId: null as string | null };
const read = (hours: "open" | "area_closed" | "outside_hours" = "open", seated = false) =>
  guestTableHeader(
    suite.db,
    seated ? { ...visit, partyId: "party" } : visit,
    now,
    async () => hours,
  );

beforeEach(async () => {
  await seedZone(suite.db, { id: "room", name: "Dining room" });
  await suite.db
    .insert(diningTables)
    .values({ id: "a", label: "Window", zoneId: "room", onFloor: true });
});

it("uses department ordering unless the room has its own choice", async () => {
  await suite.db.update(departments).set({ phoneOrders: true });
  expect((await read()).ordering.state).toBe("open");
  await suite.db.update(floorZones).set({ tableOrdering: "off" });
  expect((await read()).ordering.state).toBe("menu_only");
  await suite.db.update(floorZones).set({ tableOrdering: null });
  await suite.db.update(departments).set({ phoneOrders: false });
  expect((await read()).ordering.state).toBe("menu_only");
});

it("keeps the menu available and distinguishes seating, service hours and clearing", async () => {
  const db = suite.db;
  await seedVenue(db);
  expect(await read()).toMatchObject({
    place: "room",
    table: { name: "Window", area: "Dining room" },
    payFirst: false,
    ordering: { state: "menu_only", bookedFor: null },
  });
  await db.update(floorZones).set({ tableOrdering: "on" });
  expect((await read("open", true)).ordering.state).toBe("open");
  expect((await read()).ordering.state).toBe("open");
  for (const reason of ["area_closed", "outside_hours"] as const)
    expect((await read(reason, true)).ordering.state).toBe(reason);
  await db.update(diningTables).set({ needsClearingSince: now.toISOString() });
  expect((await read()).ordering.state).toBe("to_clear");
  await db.update(floorZones).set({ orderStart: "table", tablePayFirst: true });
  expect((await read()).payFirst).toBe(true);
  await db.update(diningTables).set({ needsClearingSince: null });
  const duringPayment = (ready: boolean) =>
    guestTableHeader(db, visit, now, async () => "open", undefined, ready);
  expect((await duringPayment(true)).ordering.state).toBe("open");
  expect((await duringPayment(false)).ordering.state).toBe("menu_only");
  expect((await duringPayment(true)).ordering.state).toBe("open");
  await db.update(floorZones).set({ active: false });
  await expect(read()).rejects.toMatchObject({ code: "service_zone.not_found" });
});

async function joinTables() {
  const db = suite.db;
  await db.update(floorZones).set({ tableOrdering: "on" });
  await db.insert(tableMerges).values({ id: "pair", zoneId: "room", name: "Corner", seats: 4 });
  await db.insert(diningTables).values({ id: "b", label: "Door", zoneId: "room" });
  await db.update(diningTables).set({
    onFloor: true,
    mergeId: "pair",
    mergeBeforeX: 1,
    mergeBeforeY: 1,
    mergeBeforeRotation: 0,
  });
}

it("reports a declined table to every phone until staff allow orders again", async () => {
  const db = suite.db;
  await db.update(floorZones).set({ tableOrdering: "on" });
  await db.insert(guestTableOrders).values({
    submissionId: "order",
    tableId: visit.tableId,
    phoneId: "phone",
    dishes: 1,
    cents: 700,
    reason: "declined",
  });
  expect((await read()).ordering.state).toBe("declined");
  await joinTables();
  const neighbour = () => guestTableHeader(db, { ...visit, tableId: "b" }, now, async () => "open");
  expect((await neighbour()).ordering.state).toBe("declined");
  await allowTableOrders(db, visit.tableId);
  expect((await neighbour()).ordering.state).toBe("open");
  expect((await read()).ordering.state).toBe("open");
});

it("shows only the booking time when another member of a joined table is due", async () => {
  const db = suite.db;
  await joinTables();
  const writes = () => db.get(sql`select total_changes() as n`);
  const before = writes();
  const header = await guestTableHeader(
    db,
    visit,
    now,
    async () => "open",
    async (_tx, _at, id) =>
      id === "b"
        ? { id: "private", name: "Pat", time: "13:25", note: "private", partySize: 2 }
        : null,
  );
  expect(header.table.name).toBe("Corner");
  expect(header.ordering).toEqual({ state: "booked_soon", bookedFor: "13:25" });
  expect(writes()).toEqual(before);
  await db
    .update(diningTables)
    .set({ needsClearingSince: now.toISOString() })
    .where(eq(diningTables.id, "b"));
  expect((await read()).ordering.state).toBe("to_clear");
});

it("uses the enabled seating module at the thirty-minute booking boundary", async () => {
  const db = suite.db;
  await seedVenue(db, { timeZone: "Europe/Madrid" });
  await db.update(floorZones).set({ tableOrdering: "on" });
  await db.insert(bookings).values({
    tableId: "a",
    ...(await bookingSlot(db, "2026-12-23", "13:30", bookingRoom)),
    partySize: 2,
    contactName: "Pat",
    createdBy: await seedPerson(db),
    status: "booked",
  });
  const scan = (at: Date, partyId: string | null = null) =>
    guestTableHeader(
      db,
      { ...visit, partyId },
      at,
      async () => "open",
      enabledFloorAnnotators(ALL_MODULES).find((a) => a.seating)?.seating?.read,
    );
  expect((await scan(now, "seated")).ordering.state).toBe("open");
  expect((await scan(now)).ordering).toEqual({ state: "booked_soon", bookedFor: "13:30" });
  expect((await scan(new Date(now.getTime() - 60000))).ordering.state).toBe("open");
  expect((await read()).ordering.state).toBe("open");
});
