import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { bookingProfiles, ONLINE_BOOKING_SETTINGS } from "@waitron/bookings";
import { departments, floorZones, readSettings, saveSettings, withTransaction } from "@waitron/db";
import { seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createDepartment } from "@waitron/venue-service";
import { practiceVenue, setUpImporting } from "./testing/practice-export.js";
import { useTestProducer } from "./testing/test-producer.js";

useTestProducer();
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("carries booking profiles to a new venue, emptying a removed zone's id and leaving a deleted department's behind", async () => {
  const practice = await practiceVenue(source);
  const { departmentId } = (await source.db.select().from(floorZones))[0]!;
  const patio = await seedZone(source.db, { name: "Patio", departmentId });
  const closed = await seedZone(source.db, { name: "Closed", departmentId, active: false });
  const open = { zoneId: patio.id, sizes: [null, 0, 4], walkInTables: 2 };
  const busy = {
    departmentId,
    name: "Busy",
    colour: "teal",
    arrivals: { kind: "sittings", times: ["13:30", "21:00"] },
    largestParty: 3,
    zones: [open],
    accept: { kind: "sometimes", partiesOver: 6, lessThanHours: null },
  } as const;
  const quiet = {
    departmentId,
    name: "Quiet",
    colour: "lime",
    arrivals: { kind: "any", everyMinutes: 30, keptMinutes: 120, guestsPerTime: null },
    accept: { kind: "never" },
  } as const;
  const stored = await source.db.insert(bookingProfiles).values([busy, quiet]).returning();
  await source.db.insert(bookingProfiles).values({
    ...quiet,
    name: "Closed zone",
    zones: [{ ...open, zoneId: closed.id }, open],
  });
  const deleted = await withTransaction(source.db, (tx) =>
    createDepartment(tx, { name: "Deleted" }),
  );
  await source.db.insert(bookingProfiles).values({ ...quiet, departmentId: deleted.id });
  await source.db.update(departments).set({ active: false }).where(eq(departments.id, deleted.id));

  const bundle = await practice.exported();
  await setUpImporting(target, practice.importInto(bundle));

  const arrived = await target.db.select().from(bookingProfiles);
  expect(arrived).toHaveLength(3);
  expect(arrived).toEqual(expect.arrayContaining(stored));
  expect(arrived.find(({ name }) => name === "Closed zone")!.zones).toEqual([
    { ...open, zoneId: null },
    open,
  ]);
});

it("gives two departments that take bookings an address of their own", async () => {
  const practice = await practiceVenue(source);
  const [first, second] = await withTransaction(source.db, async (tx) => {
    const ids: string[] = [];
    const { doc } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
    for (const name of ["Red Door", "Red Door!"]) {
      const { id } = await createDepartment(tx, { name });
      ids.push(id);
      doc[id] = {
        enabled: true,
        opens: { kind: "daily", days: 60 },
        lastBookingMinutes: 60,
        lastChangeMinutes: 120,
        lateMinutes: 15,
        message: {},
      };
    }
    await saveSettings(tx, ONLINE_BOOKING_SETTINGS, { doc, expectedRevision: 0, personId: null });
    return ids as [string, string];
  });

  await setUpImporting(target, practice.importInto(await practice.exported()));

  const { doc } = await withTransaction(target.db, (tx) =>
    readSettings(tx, ONLINE_BOOKING_SETTINGS),
  );
  expect(doc).toMatchObject({
    [first]: { enabled: true, address: "red-door" },
    [second]: { enabled: true, address: "red-door-2" },
  });
});

it("refuses a file whose profile could not have been saved", async () => {
  const practice = await practiceVenue(source);
  const { departmentId } = (await source.db.select().from(floorZones))[0]!;
  await source.db.insert(bookingProfiles).values({
    departmentId,
    name: "Busy",
    colour: "teal",
    arrivals: { kind: "sittings", times: [] },
    accept: { kind: "never" },
  });
  const bundle = await practice.exported();
  await expect(setUpImporting(target, practice.importInto(bundle))).rejects.toMatchObject({
    code: "setup.request_invalid",
    params: { field: "booking_profiles.arrivals" },
  });
});
