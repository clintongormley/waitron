import { beforeEach, expect, it } from "vitest";
import {
  departments,
  floorPlanPlacements,
  floorPlans,
  floorPlanSets,
  floorPlanTables,
  floorZones,
  nowIso,
  tableTypes,
  withTransaction,
} from "@waitron/db";
import { seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { eq } from "drizzle-orm";
import { BOOKINGS_TEST_MIGRATIONS } from "../testing/migrations.js";
import { readMostGuests } from "./most-guests.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });

let room: string;
let everyday: string;
/** Tables for 4 and for 6, each losing a seat on every side that touches another. */
let four: string;
let six: string;
let inside: Zone;
let terrace: Zone;
interface Zone {
  id: string;
  plan: string;
}

const most = () => withTransaction(suite.db, (tx) => readMostGuests(tx, room));

async function plan(zoneId: string, setId: string) {
  const [row] = await suite.db
    .insert(floorPlans)
    .values({ zoneId, setId, savedAt: nowIso() })
    .returning();
  return row!.id;
}

async function zone(name: string): Promise<Zone> {
  const { id } = await seedZone(suite.db, { name, departmentId: room });
  return { id, plan: await plan(id, everyday) };
}

async function place(planId: string, planTableId: string) {
  const at = { x: 0, y: 0, width: 4, height: 4, shape: "rect", rotation: 0 } as const;
  await suite.db.insert(floorPlanPlacements).values({ planId, planTableId, ...at });
}

async function table(
  { id: zoneId, plan }: Zone,
  values: Partial<typeof floorPlanTables.$inferInsert>,
  planId: string | null = plan,
): Promise<string> {
  const label = crypto.randomUUID();
  const [type] = await suite.db
    .select()
    .from(tableTypes)
    .where(eq(tableTypes.id, values.typeId ?? ""));
  const [row] = await suite.db
    .insert(floorPlanTables)
    .values({ zoneId, label, seats: type?.seats, ...values })
    .returning();
  if (planId !== null) await place(planId, row!.id);
  return row!.id;
}

const set = async (name: string, isDefault = false) =>
  (
    await suite.db.insert(floorPlanSets).values({ departmentId: room, name, isDefault }).returning()
  )[0]!.id;

const type = async (seats: number, lostPerSide = 1) =>
  (
    await suite.db
      .insert(tableTypes)
      .values({ departmentId: room, name: `For ${seats}`, seats, lostPerSide })
      .returning()
  )[0]!.id;

beforeEach(async () => {
  await seedVenue(suite.db, { name: "Casa Delgado", invoiceLocales: ["en-GB"] });
  room = (
    await suite.db.insert(departments).values({ name: "Room", tradingName: "Room" }).returning()
  )[0]!.id;
  everyday = await set("Everyday", true);
  [four, six] = [await type(4), await type(6)];
  [inside, terrace] = [await zone("Inside"), await zone("Terrace")];
});

it("joins a zone's moveable tables, less the seats lost where they touch, up to a profile's most", async () => {
  expect(await most()).toBeNull();
  await table(inside, { typeId: four });
  expect(await most()).toBe(4);
  await table(inside, { typeId: four });
  expect(await most()).toBe(6);
  for (let i = 0; i < 8; i++) await table(inside, { typeId: four });
  expect(await most()).toBe(20);
});

it("never joins two tables that stay where they are, and joins the better one to the others", async () => {
  await table(inside, { typeId: four, fixed: true });
  await table(inside, { typeId: six, fixed: true });
  expect(await most()).toBe(6);
  await table(inside, { typeId: four });
  expect(await most()).toBe(8);
});

it("keeps one table when joining it would seat fewer", async () => {
  const typeId = await type(5, 4);
  for (let i = 0; i < 2; i++) await table(inside, { typeId });
  expect(await most()).toBe(5);
});

it("never joins tables of two zones, and leaves out a closed zone", async () => {
  await table(inside, { typeId: four });
  await table(terrace, { typeId: six });
  expect(await most()).toBe(6);
  await suite.db.update(floorZones).set({ active: false }).where(eq(floorZones.id, terrace.id));
  expect(await most()).toBe(4);
});

it("counts a table joined in the plan as one, and not the tables it is made of", async () => {
  const long = await table(inside, { seats: 7 });
  for (let i = 0; i < 2; i++) await table(inside, { typeId: four, partOfTableId: long });
  await table(inside, { typeId: four });
  expect(await most()).toBe(7);
});

it("joins only tables that stand in one layout, and forgets a deleted one", async () => {
  await table(inside, { typeId: four });
  const winter = await plan(inside.id, await set("Winter"));
  const large = await table(inside, { typeId: six }, winter);
  await table(inside, { typeId: six }, null);
  expect(await most()).toBe(6);
  await suite.db.delete(floorPlanPlacements).where(eq(floorPlanPlacements.planTableId, large));
  await suite.db.delete(floorPlanTables).where(eq(floorPlanTables.id, large));
  expect(await most()).toBe(4);
});
