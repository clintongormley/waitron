import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { CORE_MIGRATIONS, diningTables, floorZones, tableMerges } from "@waitron/db";
import { seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { guestTableHeader } from "./guest-table.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const now = new Date("2026-12-23T12:00:00Z");
const visit = { tableId: "a", partyId: null as string | null };
const read = (hours: "open" | "area_closed" | "outside_hours" = "open", seated = false) =>
  guestTableHeader(
    suite.db,
    seated ? { ...visit, partyId: "party" } : visit,
    now,
    async () => hours,
  );

beforeEach(async () => {
  await seedZone(suite.db, { id: "room", name: "Dining room" });
  await suite.db.insert(diningTables).values({ id: "a", label: "Window", zoneId: "room" });
});

it("keeps the menu available and distinguishes seating, service hours and clearing", async () => {
  const db = suite.db;
  expect(await read()).toMatchObject({
    place: "room",
    table: { name: "Window", area: "Dining room" },
    payFirst: false,
    ordering: { state: "menu_only", bookedFor: null },
  });
  await db.update(floorZones).set({ tableOrdering: "once_seated" });
  expect((await read()).ordering.state).toBe("not_seated");
  expect((await read("open", true)).ordering.state).toBe("open");
  await db.update(floorZones).set({ tableOrdering: "on_their_own" });
  expect((await read()).ordering.state).toBe("open");
  for (const reason of ["area_closed", "outside_hours"] as const)
    expect((await read(reason, true)).ordering.state).toBe(reason);
  await db.update(diningTables).set({ needsClearingSince: now.toISOString() });
  expect((await read()).ordering.state).toBe("to_clear");
  await db.update(floorZones).set({ active: false });
  await expect(read()).rejects.toMatchObject({ code: "service_zone.not_found" });
});

it("shows only the booking time when another member of a joined table is due", async () => {
  const db = suite.db;
  await db.update(floorZones).set({ tableOrdering: "on_their_own" });
  await db.insert(tableMerges).values({ id: "pair", zoneId: "room", name: "Corner", seats: 4 });
  await db.insert(diningTables).values({ id: "b", label: "Door", zoneId: "room" });
  await db
    .update(diningTables)
    .set({
      onFloor: true,
      mergeId: "pair",
      mergeBeforeX: 1,
      mergeBeforeY: 1,
      mergeBeforeRotation: 0,
    });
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
