import { CORE_MIGRATIONS, staffRoles, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seasons, specialDayDates, specialDays } from "@waitron/venue-service";
import { setBreakRule, WORKFORCE_MIGRATIONS } from "@waitron/workforce";
import { expect, it } from "vitest";
import { seedVenueWithStaff } from "../test/seed.js";
import { saveSeasonStaffing, saveSpecialDayStaffing } from "./paint.js";
import { readStaffingYear } from "./year.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });
const read = (year: number) =>
  withTransaction(suite.db, (tx) => readStaffingYear(tx, year, new Date("2026-12-24T12:00:00Z")));

it("counts today through December with special hours and a full closure", async () => {
  const venue = await seedVenueWithStaff(suite.db);
  const role = await withTransaction(suite.db, async (tx) => {
    const [role] = await tx.insert(staffRoles).values({ name: "Chef" }).returning();
    const area = { kind: "station", id: venue.stationId } as const;
    const block = { staffRoleId: role!.id, headcount: 2, startsAt: "12:00", endsAt: "16:00" };
    await saveSeasonStaffing(tx, venue.seasonId, [
      { area, weekday: 4, blocks: [block] },
      { area, weekday: 5, blocks: [block] },
    ]);
    const [special] = await tx.insert(specialDays).values({ name: "Closing early" }).returning();
    const [date] = await tx
      .insert(specialDayDates)
      .values({ specialDayId: special!.id, date: "2026-12-31" })
      .returning();
    await tx
      .insert(specialDayDates)
      .values({ specialDayId: special!.id, date: "2026-12-25", closedAllDay: true });
    await saveSpecialDayStaffing(tx, special!.id, [
      { area, dateId: date!.id, blocks: [{ ...block, headcount: 1, endsAt: "14:00" }] },
    ]);
    return role!.id;
  });
  expect((await read(2026)).seasons).toMatchObject([
    { start: "2026-12-24", end: "2026-12-31", required: { [role]: 600 } },
  ]);
});

it("splits a season at New Year and changes season on Tuesday 1 June", async () => {
  await seedVenueWithStaff(suite.db);
  await withTransaction(suite.db, async (tx) => {
    await tx.insert(seasons).values({ name: "Winter", startsOn: "11-01" });
  });
  expect((await read(2027)).seasons).toMatchObject([
    { name: "Winter", start: "2027-01-01", end: "2027-05-31" },
    { name: "Summer", start: "2027-06-01", end: "2027-10-31" },
    { name: "Winter", start: "2027-11-01", end: "2027-12-31" },
  ]);
  expect((await read(2025)).seasons).toEqual([]);
});

it("deducts a break only for the position that continues into the touching block", async () => {
  const v = await seedVenueWithStaff(suite.db);
  const role = await withTransaction(suite.db, async (tx) => {
    await setBreakRule(tx, { minutes: 15, overMinutes: 360, counts: false });
    const [role] = await tx.insert(staffRoles).values({ name: "Server" }).returning();
    await saveSeasonStaffing(tx, v.seasonId, [
      {
        area: { kind: "department", id: v.departmentId },
        weekday: 5,
        blocks: [
          { staffRoleId: role!.id, headcount: 2, startsAt: "12:00", endsAt: "16:00" },
          { staffRoleId: role!.id, headcount: 1, startsAt: "16:00", endsAt: "20:00" },
        ],
      },
    ]);
    return role!.id;
  });
  expect((await read(2026)).seasons[0]!.required[role]).toBe(705);
});
