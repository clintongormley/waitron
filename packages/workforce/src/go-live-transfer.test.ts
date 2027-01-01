import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  insertAbsence,
  insertDraftShift,
  insertRosterVersion,
  insertShiftSwap,
  seedPerson,
} from "../test/fixtures.js";
import { suite } from "../test/hours-fixtures.js";
import { WORKFORCE_BOX_TRANSFER } from "./go-live-transfer.js";

/** The rows of `table` that going live on Wednesday 9 December 2026 takes. */
async function taken(table: string): Promise<string[]> {
  const rule = WORKFORCE_BOX_TRANSFER.tables.find(({ name }) => name === table)!;
  if (!("onlyWhere" in rule)) throw new Error(`${table} has no condition`);
  const where = rule.onlyWhere({ today: "2026-12-09", sessionId: "", sameTaxpayer: true });
  const rows = await suite.db.all<{ id: string }>(
    sql.raw(`select id from ${table} where ${where}`),
  );
  return rows.map(({ id }) => id).sort();
}

it("takes the rota from today on, by the day a shift starts on the clock, with its open swaps", async () => {
  const ana = await seedPerson(suite.db, "Ana");
  const ben = await seedPerson(suite.db, "Ben");
  const week = (periodStart: string, periodEnd: string) =>
    insertRosterVersion(suite.db, { periodStart, periodEnd });
  const last = await week("2026-11-30", "2026-12-06");
  const current = await week("2026-12-07", "2026-12-13");
  const next = await week("2026-12-14", "2026-12-20");
  expect(await taken("roster_versions")).toEqual([current, next].sort());

  const shift = (rosterVersionId: string, startsAt: string, endsAt: string) =>
    insertDraftShift(suite.db, {
      personId: ana,
      rosterVersionId,
      startsAt,
      startsOffsetMinutes: 60,
      endsAt,
      endsOffsetMinutes: 60,
    });
  await shift(last, "2026-12-04T09:00:00Z", "2026-12-04T17:00:00Z");
  const tuesday = await shift(current, "2026-12-08T18:00:00Z", "2026-12-08T22:00:00Z");
  // 00:30 on Wednesday in Madrid, still Tuesday in UTC.
  const midnight = await shift(current, "2026-12-08T23:30:00Z", "2026-12-09T05:00:00Z");
  const monday = await shift(next, "2026-12-14T09:00:00Z", "2026-12-14T17:00:00Z");
  expect(await taken("shifts")).toEqual([midnight, monday].sort());

  const swap = (fromShiftId: string, toShiftId: string | null, status: string) =>
    insertShiftSwap(suite.db, {
      requestedByPersonId: ana,
      toPersonId: ben,
      fromShiftId,
      toShiftId,
      status,
    });
  const open = [
    await swap(monday, null, "requested"),
    await swap(midnight, monday, "accepted"),
  ].sort();
  await swap(monday, null, "rejected");
  await swap(tuesday, null, "requested");
  await swap(monday, tuesday, "accepted");
  expect(await taken("shift_swaps")).toEqual(open);
});

it("takes leave that has not ended before today", async () => {
  const personId = await seedPerson(suite.db, "Ana");
  const leave = (startsOn: string, endsOn: string) =>
    insertAbsence(suite.db, { personId, startsOn, endsOn, status: "approved" });
  await leave("2026-12-01", "2026-12-08");
  const underWay = await leave("2026-12-07", "2026-12-09");
  const booked = await leave("2026-12-28", "2026-12-31");
  expect(await taken("absences")).toEqual([underWay, booked].sort());
});
