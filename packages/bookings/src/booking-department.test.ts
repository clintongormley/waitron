import { departments, diningTables, floorZones, withTransaction } from "@waitron/db";
import { seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { bookingDepartment } from "./bookings.js";
import { BOOKINGS_TEST_MIGRATIONS } from "./testing/migrations.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS });

it("uses the default only without tables and asks when two departments have tables", async () => {
  const db = suite.db;
  const front = await seedZone(db, { name: "Front" });
  const [other] = await db
    .insert(departments)
    .values({ name: "Roof", tradingName: "Roof" })
    .returning();
  const roof = await seedZone(db, { name: "Roof", departmentId: other!.id });
  const choose = (departmentId?: string, tableId?: string) =>
    withTransaction(db, (tx) => bookingDepartment(tx, departmentId, tableId));
  expect(await choose()).toBe(front.departmentId);
  await db.insert(diningTables).values([
    { zoneId: roof.id, label: "1", onFloor: true },
    { zoneId: roof.id, label: "2", onFloor: true },
    { zoneId: front.id, label: "3", onFloor: false },
  ]);
  expect(await choose()).toBe(roof.departmentId);
  const [table] = await db
    .insert(diningTables)
    .values({ zoneId: front.id, label: "4", onFloor: true })
    .returning();
  await expect(choose()).rejects.toMatchObject({ code: "booking.department_required" });
  expect(await choose(roof.departmentId)).toBe(roof.departmentId);
  expect(await choose(undefined, table!.id)).toBe(front.departmentId);
  await expect(choose(roof.departmentId, table!.id)).rejects.toMatchObject({
    code: "table.not_found",
  });
  await expect(choose("unknown")).rejects.toMatchObject({ code: "booking.department_required" });
});

it("leaves a department with only counter tables out of its own choice", async () => {
  const db = suite.db;
  const dining = await seedZone(db, { name: "Dining" });
  const [other] = await db
    .insert(departments)
    .values({ name: "Bar", tradingName: "Bar" })
    .returning();
  const bar = await seedZone(db, { name: "Bar", departmentId: other!.id });
  await db.update(floorZones).set({ orderStart: "counter" }).where(eq(floorZones.id, bar.id));
  const [, stool] = await db
    .insert(diningTables)
    .values([
      { zoneId: dining.id, label: "1", onFloor: true },
      { zoneId: bar.id, label: "B1", onFloor: true },
    ])
    .returning();
  const choose = (tableId?: string) =>
    withTransaction(db, (tx) => bookingDepartment(tx, undefined, tableId));
  expect(await choose(stool!.id)).toBe(bar.departmentId);
  expect(await choose()).toBe(dining.departmentId);
});
