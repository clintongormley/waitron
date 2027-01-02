import { expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { newId, nodes, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { addRotaShift, createStaffRole } from "@waitron/staffing";
import { createDepartment, deleteDepartment } from "@waitron/venue-service";
import {
  shiftSwaps,
  saveLeaveChange,
  readTipHistory,
  attendanceAnswers,
  payPeriodClosures,
} from "@waitron/workforce";
import {
  insertAbsence,
  insertShiftSwap,
  insertTimeEntry,
  seedAttendanceDay,
} from "@waitron/workforce/test/fixtures.js";
import { floorDeletionFor } from "./floor-delete.js";
import { createStation } from "./kitchen.js";
import { deleteStation } from "./station-delete.js";
import { goLive } from "./testing/go-live.js";
import { rowsIn } from "./testing/missing-ids.js";
import { practiceVenue } from "./testing/practice-export.js";
import { useTestProducer } from "./testing/test-producer.js";

useTestProducer();
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

const today = "2026-12-26";
const inPractice = <T>(work: Parameters<typeof withTransaction<T>>[1]) =>
  withTransaction(source.db, work);

/** A practice venue with a department to work in, and what adds a shift there as the rota does. */
async function practiceRota() {
  const { administrator: ann } = await practiceVenue(source);
  const [luke] = await seedPersons(source.db, { displayName: "Luke" });
  const area = await inPractice(async (tx) => {
    const { id } = await createDepartment(tx, { name: "Terrace" });
    return { kind: "department" as const, id };
  });
  const cook = { name: "Cook", colour: "grey" } as const;
  const { id: staffRoleId } = await inPractice((tx) =>
    createStaffRole(tx, cook, { personId: ann }),
  );
  const add = (week: string, businessDay: string, startsAt: string, endsAt: string, rest = {}) => {
    const input = { week, businessDay, startsAt, endsAt, personId: ann, area, staffRoleId };
    return inPractice((tx) => addRotaShift(tx, { ...input, ...rest }));
  };
  return { ann, luke: luke!.id, area, staffRoleId, add };
}

const liveIds = (table: string) =>
  rowsIn(target.db, table)
    .map(({ id }) => id)
    .sort();

// A shift at midnight belongs to the business day before. The clocks change in the second and third.
it.each([
  ["2026-12-21", "2026-12-25", "2026-12-26", "2026-12-25T23:00:00Z"],
  ["2027-03-22", "2027-03-27", "2027-03-28", "2027-03-27T23:00:00Z"],
  ["2027-10-25", "2027-10-30", "2027-10-31", "2027-10-30T22:00:00Z"],
])("in the week of %s, a shift late on %s stays and one at midnight comes", async (...dates) => {
  const [week, yesterday, day, midnight] = dates;
  const { ann, add } = await practiceRota();
  await add(week, yesterday, "20:00", "23:45");
  const comes = await add(week, yesterday, "00:00", "04:00");
  await goLive(source, target, ann, { today: day });
  expect(rowsIn(target.db, "shifts")).toEqual([
    expect.objectContaining({ id: comes, starts_at: midnight }),
  ]);
});

it("a week begun before today brings only its remaining shifts, and an ended week nothing", async () => {
  const { ann, add } = await practiceRota();
  const [begun, ended] = ["2026-12-21", "2026-12-14"];
  await add(ended, "2026-12-20", "09:00", "17:00");
  await add(begun, "2026-12-24", "09:00", "17:00");
  const coming = [
    await add(begun, "2026-12-26", "09:00", "17:00"),
    await add(begun, "2026-12-27", "09:00", "17:00"),
    await add("2026-12-28", "2026-12-28", "09:00", "17:00"),
  ];
  await goLive(source, target, ann, { today });
  expect(liveIds("shifts")).toEqual(coming.sort());
  const weeks = rowsIn(target.db, "roster_versions").map((version) => version.period_start);
  expect(weeks.sort()).toEqual([begun, "2026-12-28"]);
});

it("on a Monday, a shift after midnight stays with Sunday's week", async () => {
  const { ann, add } = await practiceRota();
  await add("2026-12-21", "2026-12-27", "00:00", "04:00");
  await goLive(source, target, ann, { today: "2026-12-28" });
  expect(liveIds("shifts")).toEqual([]);
});

it("holidays ending today come, and those ended yesterday stay", async () => {
  const { ann: personId } = await practiceRota();
  const startsOn = "2026-12-20";
  await insertAbsence(source.db, { personId, startsOn, endsOn: "2026-12-25" });
  const endsOn = "2026-12-27";
  const comes = await insertAbsence(source.db, { personId, startsOn, endsOn, status: "approved" });
  const edit = { startsOn, endsOn, lastDay: today, changeId: newId(), changedByPersonId: personId };
  await inPractice((tx) => saveLeaveChange(tx, comes, edit));
  await goLive(source, target, personId, { today });
  expect(liveIds("absences")).toEqual([comes]);
  expect(JSON.parse(String(rowsIn(target.db, "absences")[0]!.changes))).toMatchObject([edit]);
});

it("an open swap comes only when both its shifts do", async () => {
  const { ann, luke, add } = await practiceRota();
  const shift = (day: string, personId: string) =>
    add("2026-12-21", day, "09:00", "17:00", { personId });
  const [past, next] = [await shift("2026-12-25", ann), await shift("2026-12-27", ann)];
  const [backPast, back] = [await shift("2026-12-25", luke), await shift("2026-12-27", luke)];
  const swap = (status: string, fromShiftId: string, toShiftId: string | null) => {
    const people = { requestedByPersonId: ann, toPersonId: luke };
    return insertShiftSwap(source.db, { ...people, status, fromShiftId, toShiftId });
  };
  const coming = [
    await swap("requested", next, back),
    await swap("accepted", next, back),
    await swap("requested", next, null),
  ];
  const requestId = newId();
  const offerId = newId();
  await source.db.insert(shiftSwaps).values([
    { id: requestId, requestedByPersonId: ann, fromShiftId: next, toPersonId: null },
    {
      id: offerId,
      requestId,
      requestedByPersonId: ann,
      fromShiftId: next,
      toPersonId: luke,
      toShiftId: back,
    },
  ]);
  coming.push(requestId, offerId);
  await swap("approved", next, back);
  await swap("rejected", next, back);
  await swap("requested", past, null);
  await swap("requested", past, back);
  await swap("accepted", next, backPast);
  await goLive(source, target, ann, { today });
  expect(liveIds("shift_swaps")).toEqual(coming.sort());
  expect(rowsIn(target.db, "shift_swaps").find((row) => row.id === offerId)).toMatchObject({
    request_id: requestId,
  });
});

it("a shift at a removed station or department comes without its place", async () => {
  const { ann, area, staffRoleId, add } = await practiceRota();
  const { id } = await inPractice((tx) => createStation(tx, { name: "Grill" }));
  const { id: departmentId } = await inPractice((tx) => createDepartment(tx, { name: "Roof" }));
  const on = (day: string, rest = {}) => add("2026-12-21", day, "09:00", "17:00", rest);
  const kept = await on("2026-12-26");
  const atStation = await on("2026-12-26", { area: { kind: "station", id } });
  const atDepartment = await on("2026-12-27", { area: { kind: "department", id: departmentId } });
  await inPractice((tx) => deleteStation(tx, id));
  await inPractice((tx) => deleteDepartment(tx, floorDeletionFor([]), departmentId, new Date()));
  await goLive(source, target, ann, { today });
  const places = rowsIn(target.db, "shifts").map((row) => [
    row.id,
    [row.station_id, row.department_id, row.staff_role_id],
  ]);
  expect(Object.fromEntries(places)).toEqual({
    [kept]: [null, area.id, staffRoleId],
    [atStation]: [null, null, null],
    [atDepartment]: [null, null, null],
  });
});

it("hours worked, attendance answers and closed pay periods stay", async () => {
  const { ann: personId } = await practiceRota();
  const [node] = await source.db.select().from(nodes);
  const [startAt, endAt] = [`${today}T05:00:00Z`, "2026-12-27T05:00:00Z"];
  await insertTimeEntry(source.db, { nodeId: node!.id, personId, eventAt: startAt });
  await seedAttendanceDay(source.db, { businessDay: today, startAt, endAt });
  await source.db.insert(attendanceAnswers).values({
    ...{ id: newId(), personId, requestedByPersonId: personId, authorizedByPersonId: personId },
    ...{ action: "confirm", input: {} as never, entryIds: [newId()], createdAt: startAt },
  });
  await source.db.insert(payPeriodClosures).values({
    ...{ nodeId: node!.id, periodStart: today, periodEnd: "2026-12-27", sequenceNo: 1 },
    ...{
      clock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
      closureHash: "0".repeat(64),
    },
    ...{ scheduledCloseAt: endAt, closedAt: endAt },
    snapshot: { sessions: [], entries: [], summaries: [], markedAutomaticEntryIds: [] },
  });
  await goLive(source, target, personId, { today });
  for (const table of [
    "time_entries",
    "attendance_answers",
    "attendance_days",
    "pay_period_closures",
  ]) {
    expect(rowsIn(source.db, table), table).toHaveLength(1);
    expect(rowsIn(target.db, table), table).toEqual([]);
  }
});

it("starts the current tip list on the first live business day without practice history", async () => {
  const { ann, luke, area } = await practiceRota();
  await inPractice(async (tx) => {
    await tx.execute(sql`insert into tip_rules (department_id, starts_on, method) values
      (${area.id}, '2026-01-01', 'hours'), (${area.id}, '2026-02-01', 'equal')`);
    await tx.execute(sql`insert into tip_members (department_id, person_id, starts_on, ends_before) values
      (${area.id}, ${ann}, '2026-01-01', null), (${area.id}, ${luke}, '2026-01-01', '2026-02-01')`);
  });
  await goLive(source, target, ann, { today, now: new Date("2026-12-26T01:00:00Z") });
  expect(await withTransaction(target.db, (tx) => readTipHistory(tx, area.id))).toMatchObject({
    rules: [{ from: "2026-12-25", method: "equal" }],
    members: [{ from: "2026-12-25", personId: ann, until: null }],
  });
});
