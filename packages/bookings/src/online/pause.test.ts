import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import {
  departments,
  newId,
  readSettings,
  readVenueClock,
  saveSettings,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPerson, seedVenue } from "@waitron/db/testing/seed.js";
import { businessDayAt } from "@waitron/shared";
import { createDepartment } from "@waitron/venue-service";
import { BOOKINGS_TEST_MIGRATIONS } from "../testing/migrations.js";
import { ONLINE_BOOKING_PAUSE, pausedDay, setPause } from "./pause.js";
import { ONLINE_BOOKING_SETTINGS, readOnlineBookingSettings } from "./settings.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });
const scoped = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, fn);

// Madrid is an hour ahead of these, and its business day starts at 05:00.
const EVENING = new Date("2027-01-09T19:00Z");
const LAST_MINUTE = new Date("2027-01-10T03:59Z");
const NEXT_DAY = new Date("2027-01-10T04:00Z");

let personId: string;
let room: string;
let bar: string;

beforeEach(async () => {
  await seedVenue(suite.db, { timeZone: "Europe/Madrid", dayCutover: "05:00" });
  await scoped(async (tx) => {
    personId = await seedPerson(tx);
    room = (await createDepartment(tx, { name: "Room" })).id;
    bar = (await createDepartment(tx, { name: "Bar" })).id;
    const doc = { ...(await readOnlineBookingSettings(tx, room)).doc, enabled: true };
    const change = { doc: { [room]: doc, [bar]: doc }, expectedRevision: 0, personId };
    await saveSettings(tx, ONLINE_BOOKING_SETTINGS, change);
  });
});

const pause = (departmentId: string, paused = true, now = EVENING) =>
  scoped((tx) => setPause(tx, departmentId, paused, { now, personId }));
const day = (departmentId: string, now = EVENING) =>
  scoped(async (tx) => pausedDay(tx, departmentId, businessDayAt(await readVenueClock(tx), now)));

it("pauses one department until its business day ends", async () => {
  expect(await day(room)).toBeNull();
  await pause(room);
  expect(await day(room)).toBe("2027-01-09");
  expect(await day(room, LAST_MINUTE)).toBe("2027-01-09");
  expect(await day(room, NEXT_DAY)).toBeNull();
  expect(await day(bar)).toBeNull();
});

it("pauses the evening before when chosen after midnight", async () => {
  await pause(room, true, LAST_MINUTE);
  expect(await day(room, EVENING)).toBe("2027-01-09");
  expect(await day(room, NEXT_DAY)).toBeNull();
});

it("takes the same choice twice, and resumes one department alone", async () => {
  await pause(room);
  await pause(room);
  await pause(bar);
  expect(await day(room)).toBe("2027-01-09");
  await pause(room, false);
  await pause(room, false);
  expect(await day(room)).toBeNull();
  expect(await day(bar)).toBe("2027-01-09");
});

it("drops the days that are over at the next choice, a deleted department's too", async () => {
  await pause(room);
  await suite.db.update(departments).set({ active: false }).where(eq(departments.id, room));
  await pause(bar, true, NEXT_DAY);
  const { doc } = await scoped((tx) => readSettings(tx, ONLINE_BOOKING_PAUSE));
  expect(doc).toEqual({ [bar]: { businessDay: "2027-01-10" } });
});

it.each([
  ["doc", "2027-01-09"],
  ["businessDay", { businessDay: "2027-02-30" }],
  ["until", { businessDay: "2027-01-09", until: null }],
])("refuses a stored entry with a wrong %s", (field, entry) => {
  expect(ONLINE_BOOKING_PAUSE.parse({ [newId()]: entry })).toEqual({ ok: false, field });
});
