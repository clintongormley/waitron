import * as venueService from "@waitron/venue-service";
import * as scheduleReads from "./schedule-reads.js";
import { setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { sql } from "drizzle-orm";
import { afterEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  departments,
  kitchenStations,
  readVenueClock,
  staffRoles,
  type Transaction,
  newId,
  withFoldedPersonChanges,
} from "@waitron/db";
import { seedNode } from "@waitron/db/testing/seed.js";
import { persons } from "@waitron/identity";
import { businessDayBounds, type BusinessDayClock } from "@waitron/shared";
import { attendanceFixture } from "../test/attendance-fixture.js";
import { shifts } from "./schema/shifts.js";
import {
  insertAbsence,
  insertDraftShift,
  insertRosterVersion,
  seedAttendanceDay,
} from "../test/fixtures.js";
import * as api from "./index.js";
import { savedTipAssignments } from "./tip-assignments.js";
import * as attendanceReads from "./attendance-reads.js";
import * as recordReads from "./record-reads.js";
import * as closureReads from "./pay-period-reads.js";
import { readAttendanceRevision } from "./attendance-responses.js";
import type { AttendanceCommandPayload, HoursSelection } from "./attendance-contract.js";

const f = attendanceFixture();
const clock: BusinessDayClock = {
  timeZone: "Europe/Madrid",
  dayCutover: "05:00",
  cutoverChanges: [],
};
const now = new Date("2026-10-31T23:30:00Z");
afterEach(() => vi.useRealTimers());

function read(
  selection: HoursSelection = { kind: "month", date: "2026-01-05" },
  subject = f.personId,
  at = now,
  venueClock = clock,
) {
  expect(api).toHaveProperty("readPersonHours", expect.any(Function));
  return f.run((tx) =>
    api.readPersonHours(tx, {
      personId: subject,
      selection,
      clock: venueClock,
      now: at,
    }),
  );
}
function manager(
  selection: HoursSelection = { kind: "pay-period", date: "2026-01-05" },
  venueClock = clock,
) {
  expect(api).toHaveProperty("readManagerHours", expect.any(Function));
  return f.run((tx) => api.readManagerHours(tx, { selection, clock: venueClock, now }));
}
async function expectFullHistoryResult<T>(actual: T, getHours: () => Promise<T>) {
  const loadInputs = attendanceReads.readAttendanceInboxInputs;
  const allInputs = vi
    .spyOn(attendanceReads, "readAttendanceInboxInputs")
    .mockImplementation((tx, personId) => loadInputs(tx, personId));
  const allEntries = vi
    .spyOn(recordReads, "readOutstandingHoursEntries")
    .mockImplementation((tx, { personId }) => recordReads.readRecordedEntries(tx, { personId }));
  try {
    expect(await getHours()).toEqual(actual);
  } finally {
    allEntries.mockRestore();
    allInputs.mockRestore();
  }
}
async function event(
  kind: "clockIn" | "clockOut" | "breakStart" | "breakEnd",
  at: string,
  offsetMinutes = 0,
  personId = f.personId,
) {
  await f.run((tx) => f.backend[kind](tx, { ...f.event(at), offsetMinutes, personId }));
  return (await f.entries()).at(-1)!.id;
}
async function shift(date = "2026-01-05", personId = f.personId) {
  const start = await event("clockIn", `${date}T09:00:00Z`, 0, personId);
  const end = await event("clockOut", `${date}T17:00:00Z`, 0, personId);
  return { start, end };
}
async function send(
  payload: AttendanceCommandPayload,
  requester = f.personId,
  subject = f.personId,
  nodeId = f.nodeId,
) {
  const expectedRevision = await f.run((tx) => readAttendanceRevision(tx, subject));
  return f.run((tx) =>
    api.executeAttendanceCommand(tx, {
      nodeId,
      requestedByPersonId: requester,
      authorizedByPersonId: requester,
      origin: f.event("").origin,
      command: { ...payload, commandId: newId(), expectedRevision },
      now,
    }),
  );
}
function request(target: string, at = "2026-01-05T18:00:00Z", questionId: string | null = null) {
  return send({
    action: "request",
    questionId,
    changes: [{ target: { entryId: target }, at, offsetMinutes: 0 }],
    reason: "I left later",
  });
}
async function automatic() {
  const start = await f.open();
  const end = await f.run((tx) =>
    f.backend.recordAutomaticClose(tx, { ...f.event("2026-01-05T17:00:00Z"), openEntryId: start }),
  );
  const questionId = await f.run((tx) =>
    api.upsertAttendanceQuestion(
      tx,
      {
        personId: f.personId,
        day: f.day(),
        shiftKey: `open:${start}`,
        kind: "automatic-out",
        missingKinds: [],
        openEntryId: start,
        automaticEntryId: end,
        evidenceKeys: ["order:last"],
      },
      now,
      f.dayId,
    ),
  );
  return { start, end, questionId };
}
function freeze() {
  return f.run((tx) =>
    api.closePayPeriod(tx, {
      paidBreakPolicy: null,
      nodeId: f.nodeId,
      period: { start: "2026-01-01", end: "2026-02-01" },
      clock,
      now: "2026-02-01T04:00:00Z",
      origin: f.event("").origin,
    }),
  );
}

it("reports the venue's payroll cutoff on a later week without including the closed month's snapshot", async () => {
  await shift();
  const selection = { kind: "week", date: "2026-02-10" } as const;
  expect(await read(selection)).toMatchObject({ payrollClosedBefore: null, closures: [] });
  await freeze();
  expect(await read(selection)).toMatchObject({ payrollClosedBefore: "2026-02-01", closures: [] });
});

it("shows a finished overnight shift on its start date while its hours count", async () => {
  await event("clockIn", "2026-01-05T21:00:00Z", 60);
  await event("clockOut", "2026-01-06T03:00:00Z", 60);

  const hours = await read();
  const day = await f.run((tx) =>
    api.readAttendanceDay(tx, { personId: f.personId, date: "2026-01-05" }),
  );
  expect(hours.workedMinutes).toBe(360);
  expect(hours.days[4]).toMatchObject({
    date: "2026-01-05",
    workedMinutes: 360,
    approval: { status: "pending", digest: expect.stringMatching(/^[A-F0-9]{64}$/) },
  });
  expect(day.approval).toEqual(hours.days[4]!.approval);
  expect(hours.days[5]?.approval).toBeUndefined();
});

it("shows an automatic close as awaiting approval until a second shift opens on that date", async () => {
  await automatic();
  expect((await read()).days[4]?.approval?.status).toBe("pending");
  await event("clockIn", "2026-01-05T19:00:00Z");
  const hours = await read();
  expect(hours.workedMinutes).toBe(480);
  expect(hours.days[4]?.approval).toBeUndefined();
});

function approveDay(
  digest: string,
  { actorPersonId = f.manager, personId = f.personId, date = "2026-01-05" } = {},
) {
  return f.run((tx) =>
    api.approveAttendanceDay(tx, {
      personId,
      date,
      digest,
      actorPersonId,
      nodeId: f.nodeId,
      origin: f.event("").origin,
      now,
    }),
  );
}

it("records approval without changing the times or re-queuing automatic clock work", async () => {
  await shift();
  await freeze();
  const before = await read();
  const approval = before.days[4]!.approval!;
  const { work } = await f.state();
  await approveDay(approval.digest);
  await approveDay(approval.digest);

  const after = await read();
  expect(after.days[4]?.approval).toEqual({ ...approval, status: "approved" });
  expect(after.workedMinutes).toBe(480);
  expect(after.record.entries.map(({ entry }) => entry.entryKind)).toEqual(["in", "out"]);
  const day = await f.run((tx) =>
    api.readAttendanceDay(tx, { personId: f.personId, date: "2026-01-05" }),
  );
  expect(day.approval).toEqual(after.days[4]?.approval);
  expect(day.record.entries.map(({ entry }) => entry.entryKind)).toEqual(["in", "out"]);
  expect(after.record.closedPeriodImpacts).toEqual([]);
  expect((await f.state()).work).toEqual(work);
  const entries = await f.entries();
  expect(entries.slice(0, -1).map((entry) => entry.entryKind)).toEqual(["in", "out"]);
  expect(entries.at(-1)).toMatchObject({
    entryKind: "day_approval",
    recordedByPersonId: f.manager,
    eventAt: "2026-01-05T09:00:00.000Z",
    approvalDigest: approval.digest,
    selfApproved: false,
  });
  expect(api.verifyChain(await f.run((tx) => api.readChain(tx, { nodeId: f.nodeId })))).toEqual({
    ok: true,
  });
});

it("keeps a correction draft valid when another day is approved", async () => {
  await shift();
  const { end } = await shift("2026-01-06");
  const before = await read();
  const expectedRevision = await f.run((tx) => readAttendanceRevision(tx, f.personId));
  await approveDay(before.days[4]!.approval!.digest);

  const answer = await f.run((tx) =>
    api.executeAttendanceCommand(tx, {
      nodeId: f.nodeId,
      requestedByPersonId: f.personId,
      authorizedByPersonId: f.personId,
      origin: f.event("").origin,
      command: {
        action: "request",
        questionId: null,
        reason: "I left later",
        changes: [{ target: { entryId: end }, at: "2026-01-06T18:00:00Z", offsetMinutes: 0 }],
        commandId: newId(),
        expectedRevision,
      },
      now,
    }),
  );
  expect((await f.entries()).at(-1)).toMatchObject({
    id: answer.entryIds[0],
    correctionStatus: "requested",
    correctsEntryId: end,
  });
});

it("requires a fresh approval when another shift completes on the same day", async () => {
  await shift();
  const first = (await read()).days[4]!.approval!;
  await approveDay(first.digest);
  await event("clockIn", "2026-01-05T20:00:00Z");
  await expect(approveDay(first.digest)).rejects.toMatchObject({
    code: "attendance.state_changed",
  });
  await event("clockOut", "2026-01-05T23:00:00Z");
  const current = (await read()).days[4]!.approval!;
  expect(current.status).toBe("pending");
  expect(current.digest).not.toBe(first.digest);
  await expect(approveDay(first.digest)).rejects.toMatchObject({
    code: "attendance.state_changed",
  });
  await approveDay(current.digest);
  expect((await read()).days[4]?.approval).toEqual({ ...current, status: "approved" });
});

it("keeps a midnight retime out of the earlier day's approval", async () => {
  const start = await event("clockIn", "2026-01-05T23:00:00Z");
  await event("clockOut", "2026-01-06T03:00:00Z");
  const first = (await read()).days[4]!.approval!;
  await approveDay(first.digest);
  const change = await request(start, "2026-01-06T00:00:00Z");
  await send({ action: "approve", itemId: change.entryIds[0]! }, f.manager, f.personId);
  const hours = await read();
  expect(hours.days[4]?.approval).toBeUndefined();
  expect(hours.days[5]).toMatchObject({ workedMinutes: 180, approval: { status: "pending" } });
});

it("refuses self-approval for a default manager and permits it for an administrator", async () => {
  await shift("2026-01-05", f.manager);
  const approval = (await read(undefined, f.manager)).days[4]!.approval!;
  await expect(
    approveDay(approval.digest, { actorPersonId: f.personId, personId: f.manager }),
  ).rejects.toMatchObject({ code: "attendance.not_permitted" });
  await expect(approveDay(approval.digest, { personId: f.manager })).rejects.toMatchObject({
    code: "attendance.not_permitted",
  });

  await setBuiltInRoleForTest(f.suite.db, f.manager, "admin");
  await approveDay(approval.digest, { personId: f.manager });
  expect((await f.entries()).at(-1)).toMatchObject({
    entryKind: "day_approval",
    recordedByPersonId: f.manager,
    selfApproved: true,
  });
});

it.each(["2026-02-30", "9999-12-31"])(
  "refuses to approve the impossible work date %s and records nothing",
  async (date) => {
    await shift();
    const approval = (await read()).days[4]!.approval!;
    const before = await f.entries();
    await expect(approveDay(approval.digest, { date })).rejects.toMatchObject({
      code: "attendance.invalid",
      params: { reason: "record_scope_or_period" },
    });
    expect(await f.entries()).toEqual(before);
  },
);

it("reads the venue snapshot once for the whole team and keeps each person's total separate", async () => {
  await shift();
  await freeze();
  const readClosures = vi.spyOn(closureReads, "readClosures");
  try {
    const hours = await manager({ kind: "pay-period", date: "2026-01-05" });
    expect(hours.people.length).toBeGreaterThan(1);
    expect(
      hours.people.find((person) => person.personId === f.personId)?.hours.closures[0]
        ?.frozenWorkedMinutes,
    ).toBe(480);
    expect(
      hours.people.find((person) => person.personId !== f.personId)?.hours.closures[0]
        ?.frozenWorkedMinutes,
    ).toBe(0);
    expect(readClosures).toHaveBeenCalledTimes(1);
  } finally {
    readClosures.mockRestore();
  }
});

it("defaults the window to the venue business date while the local calendar is in November", async () => {
  const value = await read({ kind: "month" });
  expect(value).toMatchObject({
    personId: f.personId,
    selection: { kind: "month" },
    businessDay: "2026-10-31",
    period: { start: "2026-10-01", end: "2026-11-01" },
    clock,
    asOf: "2026-10-31T23:30:00.000Z",
    workedMinutes: 0,
  });
  expect(value.days).toHaveLength(31);
  expect(value.days[0]).toEqual({ date: "2026-10-01", sessions: [], workedMinutes: 0 });
  expect(value.days.at(-1)).toEqual({ date: "2026-10-31", sessions: [], workedMinutes: 0 });
});
it.each([
  ["week", "2027-01-01", "2026-12-28", "2027-01-04", 7],
  ["week", "2026-01-05", "2026-01-05", "2026-01-12", 7],
  ["month", "2024-02-29", "2024-02-01", "2024-03-01", 29],
] as const)("resolves %s around %s with exclusive end", async (kind, date, start, end, count) => {
  const value = await read({ kind, date });
  expect(value.period).toEqual({ start, end });
  expect(value.days).toHaveLength(count);
  expect(value.days.some((d) => d.date === end)).toBe(false);
});
it("the default business date can differ from UTC today", async () => {
  const value = await read({ kind: "week" }, f.personId, new Date("2026-01-05T01:00:00Z"));
  expect(value.businessDay).toBe("2026-01-04");
  expect(value.period).toEqual({ start: "2025-12-29", end: "2026-01-05" });
});
it("keeps an overnight 210-minute shift and both end dates on its stored local start date", async () => {
  await event("clockIn", "2026-01-31T21:00:00Z", 60);
  await event("breakStart", "2026-01-31T22:00:00Z", 60);
  await event("breakEnd", "2026-01-31T22:30:00Z", 60);
  await event("clockOut", "2026-02-01T01:00:00Z", 60);
  await f.suite.db.run(
    sql`update settings set doc = json_set(doc, '$.timeZone', ${"America/New_York"}) where module = 'business_day'`,
  );
  const value = await read(undefined, f.personId, now, { ...clock, timeZone: "America/New_York" });
  expect(value.workedMinutes).toBe(210);
  expect(value.days.at(-1)).toMatchObject({
    date: "2026-01-31",
    workedMinutes: 210,
    sessions: [
      {
        workDate: "2026-01-31",
        startedAt: "2026-01-31T21:00:00.000Z",
        endedAt: "2026-02-01T01:00:00.000Z",
        startOffsetMinutes: 60,
        endOffsetMinutes: 60,
        breakMinutes: 30,
        workedMinutes: 210,
      },
    ],
  });
  expect(value.record.entries.map((e) => e.entry.offsetMinutes)).toEqual([60, 60, 60, 60]);
  expect((await read({ kind: "month", date: "2026-02-01" })).workedMinutes).toBe(0);
});
it("retains different DST offsets and 120 actual minutes", async () => {
  await event("clockIn", "2026-10-25T00:30:00Z", 120);
  await event("clockOut", "2026-10-25T02:30:00Z", 60);
  const value = await read({ kind: "month", date: "2026-10-25" });
  expect(value.workedMinutes).toBe(120);
  expect(value.days[24]!.sessions[0]).toMatchObject({
    startOffsetMinutes: 120,
    endOffsetMinutes: 60,
    workedMinutes: 120,
  });
});
it("sums split shifts once and leaves zero days and exclusive-end work out", async () => {
  await shift();
  await event("clockIn", "2026-01-05T19:00:00Z");
  await event("clockOut", "2026-01-05T21:00:00Z");
  await shift("2026-02-01");
  const value = await read();
  expect(value.workedMinutes).toBe(600);
  expect(value.days[4]!.workedMinutes).toBe(600);
  expect(value.days[4]!.sessions.map((s) => s.workedMinutes)).toEqual([480, 120]);
  expect(value.days[5]).toEqual({ date: "2026-01-06", sessions: [], workedMinutes: 0 });
});
it("shows old open work and its current break without inventing a completed session", async () => {
  const start = await f.open();
  let value = await read({ kind: "week", date: "2026-10-31" });
  expect(value.openShifts).toMatchObject([{ start: { entryId: start }, breakStart: null }]);
  const pause = await event("breakStart", "2026-01-05T12:00:00Z");
  value = await read({ kind: "week", date: "2026-10-31" });
  expect(value.workedMinutes).toBe(0);
  expect(value.record.sessions).toEqual([]);
  expect(value.openShifts).toMatchObject([
    { start: { entryId: start }, breakStart: { entryId: pause } },
  ]);
  expect(value.record.entries.map((e) => e.entry.entryId)).toEqual([start, pause]);
  await event("breakEnd", "2026-01-05T12:30:00Z");
  expect((await read()).openShifts[0]!.breakStart).toBeNull();
});
it("still shows the selected month if an unrelated old entry has incomplete attribution", async () => {
  await f.run((tx) =>
    api.appendToChain(
      tx,
      { nodeId: f.nodeId },
      {
        personId: f.personId,
        entryKind: "out",
        eventAt: "2024-01-05T17:00:00Z",
        eventOffsetMinutes: 0,
        recordedByPersonId: f.personId,
        origin: f.event("").origin,
      },
    ),
  );
  const { start, end } = await shift();
  const value = await read();
  expect(value.workedMinutes).toBe(480);
  expect(value.record.entries.map((row) => row.entry.entryId)).toEqual([start, end]);
});
it("counts an unacknowledged automatic end and keeps it visible while a retime awaits approval", async () => {
  const { end, questionId } = await automatic();
  let value = await read();
  expect(value.workedMinutes).toBe(480);
  expect(value.openShifts).toEqual([]);
  expect(value.pending.automaticEntryIds).toEqual([end]);
  expect(value.pending.prompts.map((p) => p.id)).toEqual([questionId]);
  expect(value.record.entries.find((e) => e.entry.entryId === end)).toMatchObject({
    author: { kind: "automatic", personId: null },
    effective: true,
    confirmed: true,
    confirmedByWorker: false,
  });
  const requested = await request(end, undefined, questionId);
  value = await read();
  expect(value.pending.prompts).toEqual([]);
  expect(value.pending.items.map((i) => [i.id, i.status])).toEqual([
    [requested.entryIds[0], "waiting-manager"],
  ]);
  expect(value.pending.automaticEntryIds).toEqual([end]);
  expect(value.workedMinutes).toBe(480);
  await send({ action: "approve", itemId: requested.entryIds[0]! }, f.manager);
  value = await read();
  expect(value.workedMinutes).toBe(540);
  expect(value.pending.automaticEntryIds).toEqual([]);
  expect(value.pending.items).toEqual([]);
  expect(value.record.entries.find((e) => e.entry.entryId === end)).toMatchObject({
    effective: false,
    corrected: true,
  });
  expect(value.record.entries.at(-1)).toMatchObject({
    effective: true,
    entry: { eventAt: "2026-01-05T18:00:00.000Z" },
  });
});
it("worker acknowledgement changes no minutes and is separate from an automatic closure marker", async () => {
  const { end, questionId } = await automatic();
  await freeze();
  expect((await read()).pending.automaticEntryIds).toEqual([end]);
  await send({ action: "confirm", questionId });
  const value = await read();
  expect(value.workedMinutes).toBe(480);
  expect(value.pending).toEqual({ prompts: [], items: [], automaticEntryIds: [] });
  expect(value.record.entries.find((e) => e.entry.entryId === end)).toMatchObject({
    confirmed: true,
    confirmedByWorker: true,
  });
});
it("a proposal and then dispute retain 480 and old outstanding history in an empty selected week", async () => {
  const { end } = await shift();
  const proposed = await send(
    {
      action: "propose",
      personId: f.personId,
      changes: [{ target: { entryId: end }, at: "2026-01-05T18:00:00Z", offsetMinutes: 0 }],
      reason: "Check finish",
    },
    f.manager,
  );
  expect((await read()).workedMinutes).toBe(480);
  expect((await read()).pending.prompts.map((p) => p.itemId)).toEqual([proposed.entryIds[0]]);
  const disputed = await send({
    action: "disagree",
    itemId: proposed.entryIds[0]!,
    reason: "I left at five",
  });
  const value = await read({ kind: "week", date: "2026-10-31" });
  expect(value.workedMinutes).toBe(0);
  expect(value.pending.prompts).toEqual([]);
  expect(value.pending.items.map((i) => [i.id, i.status])).toEqual([
    [proposed.entryIds[0], "disputed"],
  ]);
  expect(value.record.entries.map((e) => e.entry.entryId)).toEqual(
    expect.arrayContaining([end, proposed.entryIds[0]!, disputed.entryIds[0]!]),
  );
  expect((await read()).workedMinutes).toBe(480);
});
it("keeps old missing questions and unacknowledged automatic history outside a selected empty month", async () => {
  const { start, end, questionId } = await automatic();
  const value = await read({ kind: "month", date: "2026-10-31" });
  expect(value.workedMinutes).toBe(0);
  expect(value.pending.automaticEntryIds).toEqual([end]);
  expect(value.pending.prompts.map((p) => p.id)).toEqual([questionId]);
  expect(value.record.entries.map((e) => e.entry.entryId)).toEqual([start, end]);
});
async function managerMonth(date: string) {
  const result = await manager({ kind: "pay-period", date });
  return result.people.find((person) => person.personId === f.personId)!.hours;
}

it("puts an overnight automatic finish, its question and a finish correction in the shift's start month", async () => {
  const start = await event("clockIn", "2026-01-31T21:00:00Z", 60);
  const end = await f.run((tx) =>
    f.backend.recordAutomaticClose(tx, {
      ...f.event("2026-02-01T04:30:00Z"),
      offsetMinutes: 60,
      openEntryId: start,
    }),
  );
  const day = {
    businessDay: "2026-02-01",
    startAt: "2026-02-01T04:00:00.000Z",
    endAt: "2026-02-02T04:00:00.000Z",
  };
  const question = await f.run(async (tx) =>
    api.upsertAttendanceQuestion(
      tx,
      {
        personId: f.personId,
        day,
        shiftKey: `open:${start}`,
        kind: "automatic-out",
        missingKinds: [],
        openEntryId: start,
        automaticEntryId: end,
        evidenceKeys: [],
      },
      now,
      await seedAttendanceDay(tx, day),
    ),
  );
  const january = await managerMonth("2026-01-31");
  const february = await managerMonth("2026-02-01");
  expect(january.pending.prompts.map((prompt) => [prompt.id, prompt.workDate])).toEqual([
    [question, "2026-01-31"],
  ]);
  expect(january.pending.automaticEntryIds).toEqual([end]);
  expect(await api.countMonthlyHoursIssues(f.suite.db, january.period)).toBe(0);
  expect(february.pending).toEqual({ prompts: [], items: [], automaticEntryIds: [] });
  await f.suite.db
    .update(api.attendanceQuestions)
    .set({ active: false, inactiveReason: "rota_superseded" })
    .where(eq(api.attendanceQuestions.id, question));
  expect((await managerMonth("2026-01-31")).pending.automaticEntryIds).toEqual([end]);
  expect((await managerMonth("2026-02-01")).pending.automaticEntryIds).toEqual([]);
  const correction = await request(end, "2026-02-01T05:00:00Z");
  expect(await api.countMonthlyHoursIssues(f.suite.db, january.period)).toBe(1);
  expect(await api.readMissingTimes(f.suite.db, january.period)).toMatchObject({ count: 0 });
  expect(await api.countMonthlyHoursIssues(f.suite.db, february.period)).toBe(0);
  expect((await managerMonth("2026-01-31")).pending.items.map((item) => item.id)).toEqual(
    correction.entryIds,
  );
  expect((await managerMonth("2026-02-01")).pending.items).toEqual([]);
  expect(
    (await read({ kind: "month", date: "2026-02-01" })).pending.items.map((item) => item.id),
  ).toEqual(correction.entryIds);
});

it("retains the original and proposed history in both months when a retime moves the start", async () => {
  const { start, end } = await shift("2026-02-01");
  const request = await send({
    action: "request",
    questionId: null,
    changes: [{ target: { entryId: start }, at: "2026-01-31T23:00:00Z", offsetMinutes: 0 }],
    reason: "I started during the night shift",
  });
  for (const month of ["2026-01-01", "2026-02-01"]) {
    const value = await managerMonth(month);
    expect(value.pending.items.map((item) => item.id)).toEqual(request.entryIds);
    expect(value.record.entries.map((entry) => entry.entry.entryId)).toEqual(
      expect.arrayContaining([start, ...request.entryIds]),
    );
  }
  const march = await managerMonth("2026-03-01");
  expect(march.pending.items).toEqual([]);
  expect(march.record.entries.map((entry) => entry.entry.entryId)).not.toContain(end);
  expect(march.record.entries).toEqual([]);
});

it("keeps a disputed overnight finish with the original shift after the reply is recorded", async () => {
  await event("clockIn", "2026-01-31T20:00:00Z");
  const end = await event("clockOut", "2026-02-01T03:00:00Z");
  const proposed = await send(
    {
      action: "propose",
      personId: f.personId,
      changes: [{ target: { entryId: end }, at: "2026-02-01T04:00:00Z", offsetMinutes: 0 }],
      reason: "Check finish",
    },
    f.manager,
  );
  await send({ action: "disagree", itemId: proposed.entryIds[0]!, reason: "I left at three" });
  expect((await managerMonth("2026-01-31")).pending.items.map((item) => item.id)).toEqual(
    proposed.entryIds,
  );
  expect((await managerMonth("2026-02-01")).pending.items).toEqual([]);
});

it("uses the proposed start month when both clocks are missing on an overnight shift", async () => {
  const proposed = await send(
    {
      action: "propose",
      personId: f.personId,
      changes: [
        { target: { missingKind: "in" }, at: "2026-01-31T20:00:00Z", offsetMinutes: 0 },
        { target: { missingKind: "out" }, at: "2026-02-01T04:00:00Z", offsetMinutes: 0 },
      ],
      reason: "Both stamps are missing",
    },
    f.manager,
  );
  const january = await managerMonth("2026-01-31");
  expect(january.pending.items.map((item) => item.id)).toEqual([proposed.commandId]);
  expect(january.pending.prompts.map((prompt) => prompt.itemId)).toEqual([proposed.commandId]);
  expect(await api.countMonthlyHoursIssues(f.suite.db, january.period)).toBe(0);
  const february = await managerMonth("2026-02-01");
  expect(february.pending.items).toEqual([]);
  expect(february.pending.prompts).toEqual([]);
});

it("keeps a requested missing finish with its overnight shift's start month", async () => {
  await event("clockIn", "2026-01-31T22:00:00Z");
  const requested = await send({
    action: "request",
    questionId: null,
    changes: [{ target: { missingKind: "out" }, at: "2026-02-01T03:00:00Z", offsetMinutes: 0 }],
    reason: "I forgot to clock out",
  });
  const january = await managerMonth("2026-01-31");
  expect(january.pending.items.map((item) => item.id)).toEqual(requested.entryIds);
  const february = await managerMonth("2026-02-01");
  expect(february.pending.items).toEqual([]);
});

it("links a missing-times question to its open shift and keeps it in the start month", async () => {
  const start = await f.open("2026-01-06T01:00:00Z");
  const question = await f.run((tx) =>
    api.upsertAttendanceQuestion(
      tx,
      {
        personId: f.personId,
        day: f.day(),
        shiftKey: `open:${start}`,
        kind: "missing-times",
        missingKinds: ["out"],
        openEntryId: start,
        automaticEntryId: null,
        evidenceKeys: [],
      },
      now,
      f.dayId,
    ),
  );
  const january = await managerMonth("2026-01-01");
  const missing = await api.readMissingTimes(f.suite.db, {
    start: "2026-01-05",
    end: "2026-01-06",
  });
  expect(missing).toEqual({ count: 1, first: { personId: f.personId, date: "2026-01-06" } });
  using reads = vi.spyOn(recordReads, "readOutstandingHoursEntries");
  expect(
    await api.readMissingTimes(f.suite.db, { start: "2026-01-06", end: "2026-01-07" }),
  ).toMatchObject({ count: 0 });
  expect(reads).not.toHaveBeenCalled();
  expect(january.openShifts).toMatchObject([{ start: { entryId: start }, questionId: question }]);
  expect(january.pending.prompts.map((prompt) => prompt.id)).toEqual([question]);
  const february = await managerMonth("2026-02-01");
  expect(february.openShifts).toEqual([]);
  expect(february.pending.prompts).toEqual([]);
  expect(february.record.entries).toEqual([]);
});

it("reads only the current shift boundary once a competing correction has changed the target", async () => {
  await shift("2026-01-02");
  const { end } = await shift();
  await request(end);
  const proposal = await send(
    {
      action: "propose",
      personId: f.personId,
      changes: [{ target: { entryId: end }, at: "2026-01-05T19:00:00Z", offsetMinutes: 0 }],
      reason: "Later finish",
    },
    f.manager,
  );
  await send({ action: "accept", itemId: proposal.entryIds[0]! });
  const latest = await shift("2026-03-02");
  const entries = await f.run((tx) =>
    recordReads.readOutstandingHoursEntries(tx, {
      personId: f.personId,
      questionWindows: [],
      questionEntryIds: [],
    }),
  );
  expect(entries.map(({ entryId }) => entryId)).toEqual([latest.end]);
  const getHours = () => read({ kind: "month", date: "2026-03-02" });
  const hours = await getHours();
  expect(hours.pending.items).toEqual([]);
  await expectFullHistoryResult(hours, getHours);
});
it("matches full-history Hours with a year of settled shifts and older outstanding work", async () => {
  const { questionId } = await automatic();
  const automaticEnd = async (date: string) => {
    const start = await f.open(`${date}T09:00:00Z`);
    return f.run((tx) =>
      f.backend.recordAutomaticClose(tx, { ...f.event(`${date}T17:00:00Z`), openEntryId: start }),
    );
  };
  const unconfirmed = await automaticEnd("2026-01-06");
  const { end: disputedEnd } = await shift("2026-01-07");
  const proposal = await send(
    {
      action: "propose",
      personId: f.personId,
      changes: [{ target: { entryId: disputedEnd }, at: "2026-01-07T18:00:00Z", offsetMinutes: 0 }],
      reason: "Check finish",
    },
    f.manager,
  );
  const disputed = proposal.entryIds[0]!;
  await send({ action: "disagree", itemId: disputed, reason: "I left at five" });

  const { end: anotherEnd } = await shift("2026-01-08");
  const {
    entryIds: [declined],
  } = await request(anotherEnd, "2026-01-08T18:00:00Z");
  await send({ action: "decline", itemId: declined! }, f.manager);

  const { start: missingDayStart, end: missingDayEnd } = await shift("2026-01-09");
  const missingDay = {
    businessDay: "2026-01-09",
    startAt: "2026-01-09T04:00:00.000Z",
    endAt: "2026-01-10T04:00:00.000Z",
  };
  const missingQuestion = await f.run(async (tx) => {
    const dayId = await seedAttendanceDay(tx, missingDay);
    return api.upsertAttendanceQuestion(
      tx,
      {
        personId: f.personId,
        day: missingDay,
        shiftKey: "another-shift",
        kind: "missing-times",
        missingKinds: ["in", "out"],
        openEntryId: null,
        automaticEntryId: null,
        evidenceKeys: ["order:another"],
      },
      now,
      dayId,
    );
  });
  const pair = await send({
    action: "request",
    questionId: missingQuestion,
    changes: [
      { target: { missingKind: "in" }, at: "2026-01-09T22:00:00Z", offsetMinutes: 0 },
      { target: { missingKind: "out" }, at: "2026-01-10T05:00:00Z", offsetMinutes: 0 },
    ],
    reason: "I missed both stamps",
  });
  const decline = await send({ action: "decline", itemId: pair.commandId }, f.manager);
  // Exercise a saved resolution pointing outside the question's day and other entry families.
  await f.suite.db
    .update(api.attendanceQuestions)
    .set({ resolvedByEntryId: declined! })
    .where(eq(api.attendanceQuestions.id, questionId));
  // A linked decline leaves the question open even when the saved resolution names a clock-in.
  await f.suite.db
    .update(api.attendanceQuestions)
    .set({ resolvedByEntryId: missingDayStart })
    .where(eq(api.attendanceQuestions.id, missingQuestion));
  const confirmed = await automaticEnd("2026-01-10");
  await f.run((tx) =>
    f.backend.confirmAutomaticEntry(tx, {
      nodeId: f.nodeId,
      entryId: confirmed,
      workerPersonId: f.personId,
      origin: f.event("").origin,
    }),
  );

  const { end: pendingEnd } = await shift("2026-01-05", f.other);
  const pending = await f.run((tx) =>
    f.backend.requestCorrection(tx, {
      nodeId: f.nodeId,
      correctsEntryId: pendingEnd,
      at: "2026-01-06T18:00:00Z",
      offsetMinutes: 0,
      actorPersonId: f.other,
      origin: f.event("").origin,
      reason: "I left the following day",
    }),
  );
  await shift("2026-01-06", f.other);
  await f.run(async (tx) => {
    for (
      let date = new Date("2026-01-11T00:00:00Z");
      date < new Date("2027-01-11T00:00:00Z");
      date.setUTCDate(date.getUTCDate() + 1)
    ) {
      const day = date.toISOString().slice(0, 10);
      await f.backend.clockIn(tx, f.event(`${day}T09:00:00Z`));
      await f.backend.clockOut(tx, f.event(`${day}T17:00:00Z`));
    }
  });
  await automaticEnd("2027-01-11");
  const start = await f.open("2027-01-12T09:00:00Z");
  const pause = await event("breakStart", "2027-01-12T12:00:00Z");
  const getHours = (date: string) =>
    f.run((tx) =>
      api.readManagerHours(tx, {
        selection: { kind: "pay-period", date },
        clock,
        now: new Date("2027-01-12T12:30:00Z"),
      }),
    );
  const loadOutstanding = recordReads.readOutstandingHoursEntries;
  let workerRows = Infinity;
  const outstanding = vi
    .spyOn(recordReads, "readOutstandingHoursEntries")
    .mockImplementation(async (tx, scope) => {
      const entries = await loadOutstanding(tx, scope);
      if (scope.personId === f.personId) workerRows = entries.length;
      return entries;
    });
  const june = await getHours("2026-06-16").finally(() => outstanding.mockRestore());
  expect(workerRows).toBeLessThan(32);
  const juneHours = june.people.find((person) => person.personId === f.personId)!.hours;
  expect(juneHours.workedMinutes).toBe(14_400);
  for (const { hours } of june.people) {
    expect(hours.openShifts).toEqual([]);
    expect(hours.pending).toEqual({ items: [], prompts: [], automaticEntryIds: [] });
  }
  const current = await getHours("2027-01-11");
  expect(
    current.people.find((person) => person.personId === f.personId)!.hours.openShifts,
  ).toMatchObject([{ start: { entryId: start }, breakStart: { entryId: pause } }]);
  const january = await getHours("2026-01-05");
  const { hours } = january.people.find((person) => person.personId === f.personId)!;
  const { hours: otherHours } = january.people.find((person) => person.personId === f.other)!;
  expect(hours.pending.items.map(({ id, status }) => ({ id, status }))).toEqual([
    { id: disputed, status: "disputed" },
  ]);
  expect(hours.pending.automaticEntryIds).toContain(unconfirmed);
  expect(hours.pending.automaticEntryIds).not.toContain(confirmed);
  expect(hours.pending.prompts.map(({ id }) => id)).toEqual([questionId, missingQuestion]);
  expect(hours.pending.prompts[1]!.history.map(({ entryId }) => entryId)).toEqual([
    missingDayStart,
    missingDayEnd,
    ...pair.entryIds,
    ...decline.entryIds,
  ]);
  expect(otherHours.pending.items).toMatchObject([
    { id: pending, status: "waiting-manager", readyToApply: false },
  ]);

  await expectFullHistoryResult(june, () => getHours("2026-06-16"));
  await expectFullHistoryResult(january, () => getHours("2026-01-05"));
  const ownJuly = () =>
    read({ kind: "month", date: "2026-07-01" }, f.personId, new Date("2027-01-12T12:30:00Z"));
  await expectFullHistoryResult(await ownJuly(), ownJuly);
});
it("keeps stored self-approval after the administrator becomes staff", async () => {
  await setBuiltInRoleForTest(f.suite.db, f.personId, "admin");
  const { end } = await shift();
  const requested = await request(end);
  const approval = await send({ action: "approve", itemId: requested.entryIds[0]! });
  await setBuiltInRoleForTest(f.suite.db, f.personId, "staff");
  const value = await read();
  expect(value.workedMinutes).toBe(540);
  expect(value.record.entries.find((e) => e.entry.entryId === approval.entryIds[0])).toMatchObject({
    selfApproved: true,
    author: { kind: "manager", personId: f.personId },
  });
});
it("keeps frozen 480, scoped snapshots and late 540 distinct after cadence and zone change", async () => {
  const { end } = await shift();
  await shift(undefined, f.other);
  const closed = await freeze();
  const requested = await request(end);
  await send({ action: "approve", itemId: requested.entryIds[0]! }, f.manager);
  await f.run((tx) => api.setPayPeriodSettings(tx, { frequency: "weekly", anchorDate: null }));
  const changedClock = { ...clock, timeZone: "America/New_York", dayCutover: "07:00" };
  const value = await read({ kind: "week", date: "2026-01-05" }, f.personId, now, changedClock);
  expect(value.period).toEqual({ start: "2026-01-05", end: "2026-01-12" });
  expect(value.workedMinutes).toBe(540);
  expect(value.closures).toEqual([
    {
      closureId: closed.id,
      period: { start: "2026-01-01", end: "2026-02-01" },
      clock,
      scheduledCloseAt: closed.scheduledCloseAt,
      closedAt: closed.closedAt,
      closureHash: closed.closureHash,
      frozenWorkedMinutes: 480,
    },
  ]);
  const snapshot = value.record.closures[0]!.snapshot;
  expect(snapshot.sessions.map((s) => s.personId)).toEqual([f.personId]);
  expect(snapshot.entries.map((e) => e.entry.personId)).toEqual([f.personId, f.personId]);
  expect(snapshot.summaries.map((s) => s.personId)).toEqual([f.personId]);
  expect(value.record.closedPeriodImpacts).toEqual([
    {
      closureId: closed.id,
      personId: f.personId,
      beforeWorkedMinutes: 480,
      afterWorkedMinutes: 540,
      deltaWorkedMinutes: 60,
    },
  ]);
  const listed = await manager(undefined, changedClock);
  expect(listed.period).toEqual({ start: "2026-01-01", end: "2026-02-01" });
  expect(listed.people.find((p) => p.personId === f.personId)!.hours.closures[0]!.closureHash).toBe(
    closed.closureHash,
  );
  expect((await f.suite.db.select().from(api.payPeriodClosures))[0]!.snapshot).toEqual(
    closed.snapshot,
  );
});
it("follows late other-node corrections moving a whole shift across a closed month", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-05T20:00:00Z"));
  const { start, end } = await shift();
  const closed = await freeze();
  vi.setSystemTime(new Date("2026-03-10T12:00:00Z"));
  const second = await seedNode(f.suite.db);
  for (const [target, at] of [
    [end, "2026-02-05T17:00:00Z"],
    [start, "2026-02-05T09:00:00Z"],
  ]) {
    const proposed = await send(
      {
        action: "propose",
        personId: f.personId,
        changes: [{ target: { entryId: target! }, at: at!, offsetMinutes: 0 }],
        reason: "February shift",
      },
      f.manager,
      f.personId,
      second,
    );
    await send({ action: "accept", itemId: proposed.entryIds[0]! });
  }
  const jan = await read();
  const feb = await read({ kind: "month", date: "2026-02-05" });
  expect(jan.workedMinutes).toBe(0);
  expect(feb.workedMinutes).toBe(480);
  expect(jan.record.closedPeriodImpacts).toEqual([
    {
      closureId: closed.id,
      personId: f.personId,
      beforeWorkedMinutes: 480,
      afterWorkedMinutes: 0,
      deltaWorkedMinutes: -480,
    },
  ]);
  for (const value of [jan, feb]) {
    expect(value.record.entries).toHaveLength(6);
    expect(value.record.entries.filter((e) => e.entry.nodeId === second)).toHaveLength(2);
    expect(
      value.record.entries
        .filter((e) => e.entry.correctsEntryId)
        .every((e) => e.entry.recordedAt === "2026-03-10T12:00:00.000Z"),
    ).toBe(true);
    expect(value.record.entries.map((e) => e.entry.entryId)).toEqual(
      expect.arrayContaining([start, end]),
    );
  }
  expect(jan.closures[0]!.frozenWorkedMinutes).toBe(480);
});
it("never leaks another person through own open/pending/history/closures", async () => {
  const own = await shift();
  await shift(undefined, f.other);
  const ownRequest = await request(own.end);
  const value = await read();
  expect(value.workedMinutes).toBe(480);
  expect(value.pending.items.map((i) => i.id)).toEqual([ownRequest.entryIds[0]]);
  expect(value.record.entries.every((e) => e.entry.personId === f.personId)).toBe(true);
  expect(value.openShifts).toEqual([]);
});
it("counts a shift clocked in on one node and out on another once", async () => {
  const second = await seedNode(f.suite.db);
  await f.run((tx) => f.backend.clockIn(tx, f.event("2026-01-05T09:00:00Z")));
  await f.run((tx) =>
    f.backend.clockOut(tx, { ...f.event("2026-01-05T17:00:00Z"), nodeId: second }),
  );
  const value = await read();
  expect(value.record.sessions.map((s) => s.workedMinutes)).toEqual([480]);
  expect(value.workedMinutes).toBe(480);
  const closed = await freeze();
  expect(closed.snapshot.sessions.map((s) => [s.personId, s.workedMinutes])).toEqual([
    [f.personId, 480],
  ]);
  const before = await f.entries();
  expect(await f.process({ facts: [] })).toEqual({ automaticEntryIds: [], questionIds: [] });
  expect(await f.entries()).toEqual(before);
});
it("manager includes minimal names, zero-hour people and suspended history without mutating any attendance facts", async () => {
  await shift(undefined, f.other);
  await f.suite.db
    .update(persons)
    .set(withFoldedPersonChanges({ status: "suspended" }))
    .where(eq(persons.id, f.other));
  await automatic();
  const closed = await freeze();
  const state = await f.state();
  const closures = await f.suite.db.select().from(api.payPeriodClosures);
  const value = await manager();
  expect(value.people.map((p) => p.displayName)).toEqual(["Manager", "Other", "Worker"]);
  expect(value.people.map((p) => Object.keys(p).sort())).toEqual([
    ["displayName", "hours", "personId"],
    ["displayName", "hours", "personId"],
    ["displayName", "hours", "personId"],
  ]);
  expect(value.people.find((p) => p.personId === f.manager)!.hours.workedMinutes).toBe(0);
  expect(value.people.find((p) => p.personId === f.other)!.hours.workedMinutes).toBe(480);
  expect(value.people.find((p) => p.personId === f.personId)!.hours.closures[0]!.closureHash).toBe(
    closed.closureHash,
  );
  await read();
  expect(await f.state()).toEqual(state);
  expect(await f.suite.db.select().from(api.payPeriodClosures)).toEqual(closures);
});
it.each(["", "bad", "2026-02-30", "9999-12-31", null])(
  "refuses invalid or unrepresentable date %s",
  async (date) => {
    await expect(read({ kind: "month", date } as HoursSelection)).rejects.toMatchObject({
      code: "attendance.invalid",
    });
  },
);
it("refuses empty scopes and unknown window kinds instead of reading the venue", async () => {
  await expect(read(undefined, "")).rejects.toMatchObject({ code: "attendance.invalid" });
  await expect(read({ kind: "fortnight" } as unknown as HoursSelection)).rejects.toMatchObject({
    code: "attendance.invalid",
  });
});

it("uses the paid policy for worker and manager hours while retaining raw pauses", async () => {
  for (const [kind, at] of [
    ["clockIn", "09:00"],
    ["breakStart", "12:00"],
    ["breakEnd", "12:20"],
    ["clockOut", "15:40"],
  ] as const)
    await event(kind, `2026-01-05T${at}:00Z`);
  const policy = { thresholdMinutes: 300, allowanceMinutes: 20, splitGapMinutes: 90 };
  const input = { selection: { kind: "month" as const, date: "2026-01-05" }, clock, now };
  const own = await f.run((tx) =>
    api.readPersonHours(tx, { ...input, personId: f.personId }, policy),
  );
  const team = await f.run((tx) => api.readManagerHours(tx, input, policy));
  expect(own.workedMinutes).toBe(400);
  expect(own.days.find((day) => day.date === "2026-01-05")!.sessions[0]).toMatchObject({
    workedMinutes: 400,
    breakMinutes: 20,
  });
  expect(team.people.find((person) => person.personId === f.personId)!.hours.workedMinutes).toBe(
    400,
  );
});

async function listWorker(from = "2026-01-05", id = "deli", name = "Deli") {
  await f.run(async (tx) => {
    await tx.insert(departments).values({ id, name, tradingName: name });
    await api.saveTipChoice(tx, id, from, {
      method: "hours",
      from,
      personIds: [f.personId],
    });
  });
}

async function minutesForDepartment(
  tx: Transaction,
  period: Parameters<typeof api.readTipMinutes>[1],
  clock: BusinessDayClock,
  policy: api.PaidBreakPolicy | null,
  department: Parameters<typeof api.readTipMinutes>[4][number] = {
    departmentId: "deli",
    openings: new Map(),
  },
) {
  const totals = await api.readTipMinutes(tx, period, clock, policy, [department]);
  return totals.get(department.departmentId)!;
}

it("keeps January's unpaid pause in hours and tips when February starts paying it", async () => {
  for (const date of ["2026-01-05", "2026-02-05"]) {
    await event("clockIn", date + "T09:00:00Z");
    await event("breakStart", date + "T12:00:00Z");
    await event("breakEnd", date + "T12:20:00Z");
    await event("clockOut", date + "T15:40:00Z");
  }
  await listWorker();
  await freeze();
  await f.run(async (tx) => {
    await api.setBreakRule(tx, { minutes: 20, overMinutes: 300, counts: true });
    const policy = await api.readPaidBreakPolicy(tx);
    const tips = await minutesForDepartment(
      tx,
      { start: "2026-01-01", end: "2026-03-01" },
      clock,
      policy,
    );
    expect.soft(tips.get("2026-01-05")?.get(f.personId)).toBe(380);
    expect(tips.get("2026-02-05")?.get(f.personId)).toBe(400);
    const hours = await api.readPersonHours(
      tx,
      {
        personId: f.personId,
        selection: { kind: "month", date: "2026-01-05" },
        clock,
        now,
      },
      policy,
    );
    expect(hours.workedMinutes).toBe(380);
  });
});

it("counts tip minutes on the trading day of clock-in and updates only after approval", async () => {
  await shift();
  await event("clockIn", "2026-01-06T01:00:00Z");
  await event("breakStart", "2026-01-06T02:00:00Z");
  await event("breakEnd", "2026-01-06T02:30:00Z");
  const end = await event("clockOut", "2026-01-06T05:00:00Z");
  await shift("2026-01-06");
  await listWorker();
  const minutes = () =>
    f.run((tx) =>
      minutesForDepartment(tx, { start: "2026-01-05", end: "2026-01-06" }, clock, {
        thresholdMinutes: 180,
        allowanceMinutes: 15,
        splitGapMinutes: 60,
      }),
    );
  const correction = await request(end, "2026-01-06T06:00:00Z");
  expect(await minutes()).toEqual(new Map([["2026-01-05", new Map([[f.personId, 705]])]]));
  await send({ action: "approve", itemId: correction.entryIds[0]! }, f.manager);
  expect(await minutes()).toEqual(new Map([["2026-01-05", new Map([[f.personId, 765]])]]));
});

it("never projects an unfinished shift into department tip minutes", async () => {
  await event("clockIn", "2026-01-06T01:00:00Z");
  await event("breakStart", "2026-01-06T01:30:00Z");
  await event("breakEnd", "2026-01-06T01:40:00Z");
  await event("breakStart", "2026-01-06T03:00:00Z");
  await listWorker();
  vi.setSystemTime(new Date("2026-01-06T03:30:00Z"));
  try {
    expect(
      await f.run((tx) =>
        minutesForDepartment(tx, { start: "2026-01-05", end: "2026-01-07" }, clock, null),
      ),
    ).toEqual(new Map());
  } finally {
    vi.useRealTimers();
  }
});

async function assign(
  tx: Transaction,
  entryId: string,
  rows: { at: number; departments: string[]; chosen?: boolean }[],
) {
  const changes = rows.map((row) => ({ ...row, by: f.personId, recordedAt: now.toISOString() }));
  await tx
    .insert(api.tipAssignments)
    .values({ entryId, changes })
    .onConflictDoUpdate({ target: api.tipAssignments.entryId, set: { changes } });
}

it("counts a shared cook only during each service, but a single assignment for the whole shift", async () => {
  const start = await event("clockIn", "2026-01-05T08:00:00Z");
  await event("clockOut", "2026-01-05T20:00:00Z");
  const count = (departmentId: string, departments = ["deli", "restaurant"]) =>
    f.run(async (tx) => {
      await assign(tx, start, [{ at: 0, departments }]);
      const days = await minutesForDepartment(
        tx,
        { start: "2026-01-05", end: "2026-01-06" },
        clock,
        null,
        {
          departmentId,
          openings: new Map([
            [
              "2026-01-05",
              departmentId === "deli"
                ? [
                    { start: 240, end: 360 },
                    { start: 720, end: 840 },
                  ]
                : [{ start: 240, end: 960 }],
            ],
          ]),
        },
      );
      return days.get("2026-01-05")?.get(f.personId);
    });
  using moments = vi.spyOn(venueService, "serviceMomentAt");
  expect(await count("deli")).toBe(240);
  expect(moments.mock.calls.length).toBeLessThan(10);
  expect(await count("restaurant")).toBe(720);
  expect(await count("deli", ["deli"])).toBe(720);
  expect(await count("restaurant", ["deli"])).toBeUndefined();
});

it("uses paid minutes on the earliest breaks in the department where each break began", async () => {
  const start = await event("clockIn", "2026-01-05T08:00:00Z");
  await event("breakStart", "2026-01-05T09:00:00Z");
  await event("breakEnd", "2026-01-05T09:10:00Z");
  await event("breakStart", "2026-01-05T10:00:00Z");
  await event("breakEnd", "2026-01-05T10:20:00Z");
  await event("clockOut", "2026-01-05T16:00:00Z");
  await f.run((tx) =>
    assign(tx, start, [
      { at: 0, departments: ["deli"] },
      { at: Date.parse("2026-01-05T10:02:00Z"), departments: ["restaurant"] },
    ]),
  );
  const correction = await request(start, "2026-01-05T07:30:00Z");
  await send({ action: "approve", itemId: correction.entryIds[0]! }, f.manager);
  const count = (departmentId: string) =>
    f.run(async (tx) => {
      const days = await minutesForDepartment(
        tx,
        { start: "2026-01-05", end: "2026-01-06" },
        clock,
        { thresholdMinutes: 360, allowanceMinutes: 15, splitGapMinutes: 90 },
        {
          departmentId,
          openings: new Map(),
        },
      );
      return days.get("2026-01-05")?.get(f.personId);
    });
  expect(await count("deli")).toBe(155);
  expect(await count("restaurant")).toBe(340);
});

it("counts both occurrences of an open half hour after midnight on the clock-in trading day", async () => {
  const start = await event("clockIn", "2026-10-24T21:00:00Z", 120);
  await event("clockOut", "2026-10-25T05:00:00Z", 60);
  await f.run((tx) => assign(tx, start, [{ at: 0, departments: ["deli", "restaurant"] }]));
  const minutes = (openings: Map<string, { start: number; end: number }[]>) =>
    f.run((tx) =>
      minutesForDepartment(tx, { start: "2026-10-24", end: "2026-10-25" }, clock, null, {
        departmentId: "deli",
        openings,
      }),
    );
  const day = "2026-10-24";
  expect(
    (await minutes(new Map([[day, [{ start: 1260, end: 1290 }]]]))).get(day)?.get(f.personId),
  ).toBe(60);
  expect(await minutes(new Map([[day, []]]))).toEqual(new Map());
  expect((await minutes(new Map())).get(day)?.get(f.personId)).toBe(480);
  expect(await minutes(new Map([[day, [{ start: 0, end: 60 }]]]))).toEqual(new Map());
});

it.each(["legacy", "published", "later"])("prep and late work, rota: %s", async (when) => {
  const saved = when === "published";
  if (when !== "legacy") await shift("2026-01-04");
  if (when === "legacy") {
    await event("clockIn", "2026-01-05T22:00:00Z");
    await event("clockOut", "2026-01-06T03:00:00Z");
  }
  await listWorker();
  await f.run(async (tx) => {
    if (when === "later") {
      await f.backend.clockIn(tx, { ...f.event("2026-01-05T22:00:00Z"), clock });
      await f.backend.clockOut(tx, f.event("2026-01-06T03:00:00Z"));
    }
    await tx.insert(departments).values({ id: "bar", name: "Bar", tradingName: "Bar" });
    await api.saveTipChoice(tx, "bar", "2026-01-05", {
      method: "hours",
      from: "2026-01-05",
      personIds: [f.personId],
    });
    if (saved) {
      const at = new Date("2026-01-05T22:00:00Z");
      const rota = vi
        .spyOn(scheduleReads, "listShiftsForPerson")
        .mockRejectedValueOnce(new Error("rota unavailable"));
      expect(
        (await api.clockTipOptions(tx, f.personId, at, clock)).tipDepartments?.map((d) => d.id),
      ).toEqual(["bar", "deli"]);
      rota.mockRestore();
    }
    await tx.insert(kitchenStations).values({ id: "prep", name: "Prep" });
    await tx.insert(staffRoles).values({ id: "cook", name: "Cook" });
    const rosterVersionId = await insertRosterVersion(tx, {});
    await tx.run(
      sql`update roster_versions set status='published', published_at='2026-01-01T00:00:00Z' where id=${rosterVersionId}`,
    );
    const common = {
      rosterVersionId,
      personId: f.personId,
      staffRoleId: "cook",
      startsOffsetMinutes: 60,
      endsOffsetMinutes: 60,
    };
    await tx.insert(shifts).values([
      {
        ...common,
        departmentId: "bar",
        startsAt: "2026-01-05T23:00:00Z",
        endsAt: "2026-01-06T00:00:00Z",
      },
      {
        ...common,
        stationId: "prep",
        startsAt: "2026-01-06T00:00:00Z",
        endsAt: "2026-01-06T01:00:00Z",
      },
      {
        ...common,
        departmentId: "deli",
        startsAt: "2026-01-06T02:00:00Z",
        endsAt: "2026-01-06T02:30:00Z",
      },
    ]);
    if (saved) {
      const own = await api.readAttendanceDay(tx, { personId: f.personId, date: "2026-01-06" });
      const choices = (at: string) =>
        own.tipChoices?.find(({ start, end }) => start <= Date.parse(at) && Date.parse(at) < end);
      expect(choices("2026-01-06T00:30Z")).toBeUndefined();
      expect(choices("2026-01-06T02:30Z")?.departments.map((d) => d.id)).toEqual(["bar", "deli"]);
      await f.backend.clockIn(tx, { ...f.event("2026-01-05T22:00:00Z"), clock });
      await tx.delete(shifts).where(eq(shifts.rosterVersionId, rosterVersionId));
      await f.backend.clockOut(tx, f.event("2026-01-06T03:00:00Z"));
      await tx.insert(shifts).values({
        ...common,
        departmentId: "bar",
        startsAt: "2026-01-06T08:00:00Z",
        endsAt: "2026-01-06T09:00:00Z",
      });
      const next = await api.clockTipOptions(
        tx,
        f.personId,
        new Date("2026-01-06T03:15:00Z"),
        clock,
      );
      expect(next.tipDepartments?.map((d) => d.id)).toEqual(["bar", "deli"]);
      expect(next.lastTipDepartment).toBeUndefined();
    }
    const start = (await tx.select().from(api.timeEntries)).find(
      (e) => e.entryKind === "in" && e.eventAt.startsWith("2026-01-05"),
    )!.id;
    const count = async (departmentId: string) =>
      (
        await minutesForDepartment(tx, { start: "2026-01-05", end: "2026-01-06" }, clock, null, {
          departmentId,
          openings: new Map(),
        })
      )
        .get("2026-01-05")
        ?.get(f.personId);
    expect(await count("deli")).toBe(when === "later" ? 300 : 180);
    expect(await count("bar")).toBe(when === "later" ? 300 : 240);
    await assign(tx, start, [{ at: 0, departments: ["deli"] }]);
    expect(await count("deli")).toBe(300);
  });
});

it.each([0, 1, 2])(
  "offers both trading days for proposed starts with %i recorded shifts",
  async (count) => {
    const date = "2026-01-05";
    if (count === 2) {
      await event("clockIn", date + "T00:01:00Z");
      await event("clockOut", date + "T01:00:00Z");
    }
    await shift(count ? date : "2026-01-03");
    await listWorker();
    await f.run(async (tx) => {
      await tx.insert(departments).values({ id: "bar", name: "Bar", tradingName: "Bar" });
      await tx.insert(api.tipOpenings).values({ businessDay: "2026-01-04", departmentId: "deli" });
    });
    const day = await f.run((tx) =>
      api.readAttendanceDay(tx, { personId: f.personId, date, manager: true }),
    );
    expect(day.tipShifts).toHaveLength(count);
    expect(day.beforeCutover?.departments.map((d) => d.id)).toEqual(["deli"]);
    expect(day.tipDepartments?.map((d) => d.id)).toContain("bar");
  },
);

it("offers and accepts only departments from the saved trading day", async () => {
  const { start } = await shift();
  await listWorker();
  const date = "2026-01-05";
  await f.run(async (tx) => {
    await tx.insert(departments).values([
      { id: "bar", name: "Bar", tradingName: "Bar", active: false },
      { id: "new", name: "New", tradingName: "New" },
    ]);
    await tx
      .insert(api.tipOpenings)
      .values(["bar", "deli"].map((departmentId) => ({ businessDay: date, departmentId })));
  });
  const scope = { personId: f.personId, date };
  const day = await f.run((tx) => api.readAttendanceDay(tx, { ...scope, manager: true }));
  expect.soft(day.tipDepartments?.map((d) => d.id)).toEqual(["bar", "deli"]);
  const move = (id: string) =>
    send(
      {
        ...scope,
        action: "propose",
        changes: [],
        reason: "",
        tipEdits: [{ entryId: start, changes: [{ at: 0, departments: [id] }] }],
      },
      f.manager,
    );
  await expect(move("new")).rejects.toMatchObject({ code: "correction.invalid" });
  expect((await move("bar")).entryIds).toEqual([start]);
});

it("a manager splits departments without changing clock records or asking the worker", async () => {
  const { start } = await shift();
  await listWorker();
  await f.run((tx) =>
    tx.insert(departments).values({ id: "bar", name: "Bar", tradingName: "Bar" }),
  );
  const choice = { at: 0, departments: ["bar"], chosen: true };
  await f.run((tx) => assign(tx, start, [choice]));
  const before = await f.entries();
  const split = (at: number) => ({
    action: "propose" as const,
    date: "2026-01-05",
    personId: f.personId,
    changes: [],
    reason: "",
    tipEdits: [
      {
        entryId: start,
        changes: [
          { at: 0, departments: ["bar"] },
          { at, departments: ["bar", "deli"] },
          { at: Date.parse("2026-01-05T14:00Z"), departments: ["deli"] },
        ],
      },
    ],
  });
  const noon = Date.parse("2026-01-05T12:00Z");
  await expect(send(split(noon))).rejects.toMatchObject({ code: "correction.not_permitted" });
  for (const hour of ["09", "14", "15", "17"])
    await expect(
      send(split(Date.parse(`2026-01-05T${hour}:00Z`)), f.manager),
    ).rejects.toMatchObject({ code: "correction.invalid", params: { reason: "departments" } });
  const repeated = split(noon);
  repeated.tipEdits[0]!.changes[1]!.departments = ["bar", "bar"];
  for (const invalid of [
    repeated,
    { ...split(noon), date: "2026-01-06" },
    { ...split(noon), replaces: newId() },
  ])
    await expect(send(invalid, f.manager)).rejects.toMatchObject({
      code: "correction.invalid",
      params: { reason: "departments" },
    });
  expect((await send(split(noon), f.manager)).entryIds).toEqual([start]);
  const [assignment] = await f.run((tx) =>
    tx.select().from(api.tipAssignments).where(eq(api.tipAssignments.entryId, start)),
  );
  expect(assignment?.changes[0]).toEqual({
    ...choice,
    by: f.personId,
    recordedAt: now.toISOString(),
  });
  expect(assignment?.changes[1]?.by).toBe(f.manager);
  const scope = { personId: f.personId, date: "2026-01-05" };
  const day = await f.run((tx) => api.readAttendanceDay(tx, { ...scope, manager: true }));
  expect(day.tipShifts).toEqual([
    {
      ...split(noon).tipEdits[0],
      start: Date.parse("2026-01-05T09:00Z"),
      end: Date.parse("2026-01-05T17:00Z"),
    },
  ]);
  expect(day.tipDepartments).toEqual(
    expect.arrayContaining([
      { id: "bar", name: "Bar" },
      { id: "deli", name: "Deli" },
    ]),
  );
  const own = await f.run((tx) => api.readAttendanceDay(tx, scope));
  expect(own.tipShifts).toBeUndefined();
  expect(own.tipDepartments).toBeUndefined();
  expect(await f.entries()).toEqual(before);
  expect((await read()).pending.items).toEqual([]);
  const minutes = await f.run((tx) =>
    minutesForDepartment(tx, { start: "2026-01-05", end: "2026-01-06" }, clock, null),
  );
  expect(minutes.get("2026-01-05")?.get(f.personId)).toBe(300);
});

it.each(["approval", "adjustment", "split", "earlier", "dispute", "replacement"])(
  "keeps the department on %s",
  async (decision) => {
    await shift("2026-01-04");
    await listWorker(decision === "earlier" ? "2026-01-04" : "2026-01-05");
    await listWorker("2026-01-05", "bar", "Bar");
    const own = await f.run((tx) =>
      api.readAttendanceDay(tx, { personId: f.personId, date: "2026-01-05" }),
    );
    const bounds = businessDayBounds(await f.run(readVenueClock), "2026-01-05");
    expect(own.tipChoices).toEqual([
      {
        start: Date.parse(bounds.startAt),
        end: Date.parse(bounds.endAt),
        departments: [
          { id: "bar", name: "Bar" },
          { id: "deli", name: "Deli" },
        ],
      },
    ]);
    const forgotten = {
      action: "request" as const,
      date: "2026-01-05",
      questionId: null,
      changes: [
        { target: { missingKind: "in" as const }, at: "2026-01-05T09:00:00Z", offsetMinutes: 0 },
        { target: { missingKind: "out" as const }, at: "2026-01-05T17:00:00Z", offsetMinutes: 0 },
      ],
      reason: "I forgot both clocks",
    };
    await expect(send(forgotten)).rejects.toMatchObject({ code: "attendance.state_changed" });
    await expect(send({ ...forgotten, tipDepartment: "other" })).rejects.toMatchObject({
      code: "attendance.state_changed",
    });
    const sent = await send({ ...forgotten, tipDepartment: "bar" });
    expect((await read()).pending.items).toMatchObject([
      { id: sent.commandId, tipDepartment: "bar" },
    ]);
    expect((await f.run((tx) => api.readAttendanceManagerQueue(tx))).items).toMatchObject([
      { id: sent.commandId, tipDepartmentNames: ["Bar"] },
    ]);
    if (decision === "earlier") {
      const opening = { businessDay: "2026-01-04", departmentId: "deli" };
      await f.run((tx) => tx.insert(api.tipOpenings).values(opening));
      forgotten.changes[0]!.at = "2026-01-05T02:00:00Z";
    }
    if (decision !== "approval") {
      const proposal = await send(
        {
          action: "propose",
          personId: f.personId,
          date: forgotten.date,
          replaces: sent.commandId,
          changes: [
            forgotten.changes[0]!,
            { ...forgotten.changes[1]!, at: "2026-01-05T16:55:00Z" },
            ...(decision === "dispute"
              ? forgotten.changes.map((c, i) => ({
                  ...c,
                  at: "2026-01-05T0" + (6 + i) + ":00:00Z",
                }))
              : []),
          ],
          reason: "Left five minutes earlier",
          ...(decision === "split" && {
            tipEdits: [
              {
                entryId: Date.parse(forgotten.changes[0]!.at),
                changes: [
                  { at: 0, departments: ["bar"] },
                  { at: Date.parse("2026-01-05T12:00Z"), departments: ["deli"] },
                ],
              },
            ],
          }),
        },
        f.manager,
      );
      if (decision === "dispute") {
        await send({ action: "disagree", itemId: proposal.commandId, reason: "I stayed" });
        const queue = await f.run((tx) => api.readAttendanceManagerQueue(tx));
        const day = await f.run((tx) =>
          api.readAttendanceDay(tx, { personId: f.personId, date: forgotten.date, manager: true }),
        );
        expect(day.items.find((i) => i.id === proposal.commandId)?.proposedTips).toEqual([
          [{ at: 0, departments: ["bar"] }],
        ]);
        return expect(queue.items[0]).toMatchObject({
          proposedTips: [[{ at: 0, departments: ["bar"] }]],
        });
      }
      let itemId = proposal.commandId;
      if (decision === "replacement") {
        const day = await f.run((tx) =>
          api.readAttendanceDay(tx, { personId: f.personId, date: forgotten.date, manager: true }),
        );
        const waiting = day.items.find((i) => i.id === proposal.commandId);
        expect(waiting?.proposedTips).toEqual([[{ at: 0, departments: ["bar"] }]]);
        expect(waiting?.workerVersion?.itemId).toBe(sent.commandId);
        const next = await send(
          {
            action: "propose",
            personId: f.personId,
            date: forgotten.date,
            replaces: proposal.commandId,
            changes: [
              forgotten.changes[0]!,
              { ...forgotten.changes[1]!, at: "2026-01-05T16:50:00Z" },
            ],
            reason: "Checked again",
          },
          f.manager,
        );
        itemId = next.commandId;
      }
      const accepted = await send({ action: "accept", itemId });
      if (decision === "split") {
        const saved = await f.run((tx) => savedTipAssignments(tx, accepted.entryIds));
        expect(saved.get(accepted.entryIds[0]!)?.[0]?.by).toBe(f.personId);
      }
      if (decision === "earlier") {
        const day = await f.run((tx) =>
          api.readAttendanceDay(tx, {
            personId: f.personId,
            date: forgotten.date,
            manager: true,
          }),
        );
        expect(day.tipShifts?.[0]?.changes[0]?.departments).toEqual(["deli"]);
        return;
      }
    } else await send({ action: "approve", itemId: sent.commandId }, f.manager);
    const count = async (departmentId: string) =>
      (
        await f.run((tx) =>
          minutesForDepartment(tx, { start: "2026-01-05", end: "2026-01-06" }, clock, null, {
            departmentId,
            openings: new Map(),
          }),
        )
      )
        .get("2026-01-05")
        ?.get(f.personId) ?? 0;
    expect(await count("bar")).toBe(
      decision === "approval"
        ? 480
        : decision === "split"
          ? 180
          : decision === "replacement"
            ? 470
            : 475,
    );
    expect(await count("deli")).toBe(decision === "split" ? 295 : 0);
  },
);

it("saves departments immediately, waits for time approval and preserves later edits on retry", async () => {
  const { start, end } = await shift();
  await listWorker();
  await f.run((tx) =>
    tx.insert(departments).values({ id: "bar", name: "Bar", tradingName: "Bar" }),
  );
  const proposal = (id: string) => ({
    action: "propose" as const,
    date: "2026-01-05",
    personId: f.personId,
    tipEdits: [{ entryId: start, changes: [{ at: 0, departments: [id] }] }],
  });
  const expectedRevision = await f.run((tx) => readAttendanceRevision(tx, f.personId));
  const commandId = newId();
  const submit = (id: string) =>
    f.run((tx) =>
      api.executeAttendanceCommand(tx, {
        nodeId: f.nodeId,
        requestedByPersonId: f.manager,
        authorizedByPersonId: f.manager,
        origin: f.event("").origin,
        now,
        command: {
          ...proposal(id),
          expectedRevision,
          commandId,
          reason: "Stayed late",
          changes: [{ target: { entryId: end }, at: "2026-01-05T18:00:00Z", offsetMinutes: 0 }],
        },
      }),
    );
  const minutes = async () =>
    (
      await f.run((tx) =>
        minutesForDepartment(tx, { start: "2026-01-05", end: "2026-01-06" }, clock, null),
      )
    )
      .get("2026-01-05")
      ?.get(f.personId) ?? 0;
  expect(await minutes()).toBe(480);
  const sent = await submit("bar");
  expect(await minutes()).toBe(0);
  expect((await read()).workedMinutes).toBe(480);
  await send({ ...proposal("deli"), changes: [], reason: "" }, f.manager);
  await expect(submit("deli")).rejects.toMatchObject({ params: { reason: "command_reused" } });
  expect(await submit("bar")).toEqual({ ...sent, replayed: true });
  expect(await minutes()).toBe(480);
  await send({ action: "accept", itemId: sent.commandId });
  expect(await minutes()).toBe(540);
});

it.each([false, true])(
  "keeps the published department when the rota changes before acceptance (added again: %s)",
  async (again) => {
    await shift("2026-01-04");
    await listWorker();
    const date = "2026-01-05";
    const start = date + "T09:00:00Z";
    const end = date + "T17:00:00Z";
    await listWorker(date, "bar", "Bar");
    const rosterVersionId = await f.run(async (tx) => {
      await tx.insert(staffRoles).values({ id: "cook", name: "Cook" });
      const id = await insertRosterVersion(tx, {});
      await tx.run(
        sql`update roster_versions set status='published', published_at='2026-01-01T00:00:00Z' where id=${id}`,
      );
      await tx.insert(shifts).values({
        rosterVersionId: id,
        personId: f.personId,
        staffRoleId: "cook",
        departmentId: "bar",
        startsAt: start,
        endsAt: end,
        startsOffsetMinutes: 60,
        endsOffsetMinutes: 60,
      });
      return id;
    });
    const editor = await f.run((tx) =>
      api.readAttendanceDay(tx, { personId: f.personId, date, manager: true }),
    );
    expect(
      editor.tipDefaults?.find((d) => d.start <= Date.parse(start) && Date.parse(start) < d.end)
        ?.changes,
    ).toEqual([{ at: 0, departments: ["bar"] }]);
    const added = {
      action: "propose",
      personId: f.personId,
      date,
      reason: "Forgotten shift",
      changes: [
        { target: { missingKind: "in" }, at: start, offsetMinutes: 60 },
        { target: { missingKind: "out" }, at: end, offsetMinutes: 60 },
      ],
    } as const;
    let replaces: string | undefined;
    if (again) {
      const first = await send(
        {
          ...added,
          changes: [...added.changes],
          tipEdits: [{ entryId: Date.parse(start), changes: [{ at: 0, departments: ["deli"] }] }],
        },
        f.manager,
      );
      await send({ action: "disagree", itemId: first.commandId, reason: "Wrong time" });
      replaces = first.commandId;
    }
    const proposal = await send(
      { ...added, changes: [...added.changes], ...(replaces && { replaces }) },
      f.manager,
    );
    await f.run((tx) => tx.delete(shifts).where(eq(shifts.rosterVersionId, rosterVersionId)));
    await send({ action: "accept", itemId: proposal.commandId });
    const day = await f.run((tx) =>
      api.readAttendanceDay(tx, { personId: f.personId, date, manager: true }),
    );
    expect(day.tipShifts?.[0]?.changes).toEqual([{ at: 0, departments: ["bar"] }]);
  },
);

it.each(["accept", "disagree"] as const)(
  "counts a split in extra time only inside accepted hours (%s)",
  async (action) => {
    const { start, end } = await shift();
    await listWorker();
    await f.run((tx) =>
      tx.insert(departments).values({ id: "bar", name: "Bar", tradingName: "Bar" }),
    );
    const date = "2026-01-05";
    const proposal = await send(
      {
        action: "propose",
        personId: f.personId,
        date,
        reason: "Stayed late",
        changes: [{ target: { entryId: end }, at: "2026-01-05T19:00:00Z", offsetMinutes: 0 }],
        tipEdits: [
          {
            entryId: start,
            changes: [
              { at: 0, departments: ["bar"] },
              { at: Date.parse("2026-01-05T17:30Z"), departments: ["deli"] },
            ],
          },
        ],
      },
      f.manager,
    );
    const itemId = proposal.commandId;
    await send(
      action === "accept" ? { action, itemId } : { action, itemId, reason: "Left at five" },
    );
    const minutes = await f.run((tx) =>
      minutesForDepartment(tx, { start: date, end: "2026-01-06" }, clock, null),
    );
    expect(minutes.get(date)?.get(f.personId) ?? 0).toBe(action === "accept" ? 90 : 0);
  },
);

it("opens a shortened shift in the department active at its corrected start", async () => {
  const { start } = await shift();
  await listWorker();
  await f.run(async (tx) => {
    await tx.insert(departments).values({ id: "bar", name: "Bar", tradingName: "Bar" });
    await assign(tx, start, [
      { at: 0, departments: ["bar"] },
      { at: Date.parse("2026-01-05T12:00Z"), departments: ["deli"] },
    ]);
  });
  const date = "2026-01-05";
  const proposal = await send(
    {
      action: "propose",
      personId: f.personId,
      date,
      reason: "Started later",
      changes: [{ target: { entryId: start }, at: "2026-01-05T13:00:00Z", offsetMinutes: 0 }],
    },
    f.manager,
  );
  await send({ action: "accept", itemId: proposal.commandId });
  const day = await f.run((tx) =>
    api.readAttendanceDay(tx, { personId: f.personId, date, manager: true }),
  );
  expect(day.tipShifts?.[0]?.changes).toEqual([{ at: 0, departments: ["deli"] }]);
});

it("matches a February clock-in to January's published shift without a January no-show", async () => {
  await f.run(async (tx) => {
    const rosterVersionId = await insertRosterVersion(tx, {
      periodStart: "2026-01-26",
      periodEnd: "2026-02-01",
    });
    const night = {
      personId: f.personId,
      startsAt: "2026-01-31T22:00:00Z",
      endsAt: "2026-02-01T02:00:00Z",
      startsOffsetMinutes: 0,
      endsOffsetMinutes: 0,
    };
    await insertDraftShift(tx, { ...night, rosterVersionId });
    await tx
      .update(api.rosterVersions)
      .set({ status: "published", publishedAt: "2026-01-25T10:00:00Z" })
      .where(eq(api.rosterVersions.id, rosterVersionId));
    await insertDraftShift(tx, { ...night, startsAt: "2026-02-01T00:00:00Z" });
  });
  await event("clockIn", "2026-02-01T00:15:00Z");
  await event("clockOut", "2026-02-01T02:00:00Z");
  expect((await managerMonth("2026-02-01")).days[0]?.comparison).toMatchObject({
    plannedMinutes: 240,
    clockedMinutes: 105,
    shifts: [{ differences: [{ kind: "late", minutes: 135 }] }],
  });
  expect((await managerMonth("2026-01-31")).days.at(-1)?.comparison).toBeUndefined();
});

it("keeps approved leave on its own dates and ignores rejected leave", async () => {
  await f.run(async (tx) => {
    await insertAbsence(tx, { personId: f.personId, status: "approved", endsOn: "2026-01-06" });
    await insertAbsence(tx, { personId: f.personId, status: "rejected", startsOn: "2026-01-07" });
  });
  const result = await f.run((tx) =>
    api.readManagerHours(tx, {
      selection: { kind: "month", date: "2026-01-01" },
      clock,
      now,
      canManageLeave: true,
    }),
  );
  expect(
    result.people
      .find((p) => p.personId === f.personId)
      ?.hours.days.filter((d) => d.leave)
      .map((d) => d.date),
  ).toEqual(["2026-01-05", "2026-01-06"]);
});

async function publishShift(startsAt: string, endsAt: string) {
  return f.run(async (tx) => {
    const id = await insertDraftShift(tx, { personId: f.personId, startsAt, endsAt });
    await tx
      .update(api.rosterVersions)
      .set({ status: "published", publishedAt: "2026-01-01T10:00:00Z" });
    return id;
  });
}

it("shows a missed shift again when leave no longer covers it", async () => {
  await publishShift("2026-01-06T10:00:00Z", "2026-01-06T13:00:00Z");
  const read = async () => {
    const result = await f.run((tx) =>
      api.readManagerHours(tx, {
        selection: { kind: "month", date: "2026-01-01" },
        clock,
        now,
        canManageLeave: true,
      }),
    );
    return result.people.find((p) => p.personId === f.personId)!.hours.days[5]!;
  };
  const id = await f.run((tx) => insertAbsence(tx, { personId: f.personId, status: "approved" }));
  const before = await read();
  expect(before.leave).toEqual({ kind: "holiday", status: "approved" });
  expect(before.comparison?.shifts[0]?.differences).toEqual([]);
  await f.run((tx) =>
    tx.update(api.absences).set({ endsOn: "2026-01-05" }).where(eq(api.absences.id, id)),
  );
  const after = await read();
  expect(after.comparison?.shifts[0]?.differences).toEqual([{ kind: "no-show" }]);
  expect(after.leave).toBeUndefined();
  await f.run((tx) =>
    tx
      .update(api.absences)
      .set({ endsOn: "2026-01-08", status: "cancelled" })
      .where(eq(api.absences.id, id)),
  );
  const cancelled = await read();
  expect(cancelled.comparison?.shifts[0]?.differences).toEqual([{ kind: "no-show" }]);
  expect(cancelled.leave).toBeUndefined();
});

it("holds back a no-show when the question belongs to last month's business day", async () => {
  const id = await publishShift("2026-02-01T00:30:00Z", "2026-02-01T03:30:00Z");
  const firstDay = async () =>
    (await managerMonth("2026-02-01")).days[0]?.comparison?.shifts[0]?.differences;
  expect(await firstDay()).toEqual([{ kind: "no-show" }]);
  const day = {
    businessDay: "2026-01-31",
    startAt: "2026-01-31T04:00:00.000Z",
    endAt: "2026-02-01T04:00:00.000Z",
  };
  await f.run(async (tx) =>
    api.upsertAttendanceQuestion(
      tx,
      {
        personId: f.personId,
        day,
        shiftKey: "rota:" + id,
        kind: "missing-times",
        missingKinds: ["in", "out"],
        openEntryId: null,
        automaticEntryId: null,
        evidenceKeys: [],
      },
      now,
      await seedAttendanceDay(tx, day),
    ),
  );
  expect(await firstDay()).toEqual([]);
});

it("checks the rest of the month for a rota even with weekly pay", async () => {
  await f.run((tx) => api.setPayPeriodSettings(tx, { frequency: "weekly", anchorDate: null }));
  await publishShift("2026-01-06T09:00:00Z", "2026-01-06T17:00:00Z");
  await shift("2026-01-31");
  await shift("2026-02-01");
  const week = await managerMonth("2026-01-31");
  expect(
    week.days.find((d) => d.date === "2026-01-31")?.comparison?.shifts[0]?.differences,
  ).toEqual([{ kind: "unplanned" }]);
  expect(
    week.days.find((d) => d.date === "2026-02-01")?.comparison?.shifts[0]?.differences,
  ).toEqual([]);
});

it("matches an open clock-in at month end to tomorrow's published shift", async () => {
  await publishShift("2026-02-01T00:00:00Z", "2026-02-01T06:00:00Z");
  await event("clockIn", "2026-01-31T23:50:00Z");
  expect((await managerMonth("2026-01-31")).days.at(-1)?.comparison?.shifts).toMatchObject([
    { plannedMinutes: 360, endedAt: null, differences: [] },
  ]);
  expect((await managerMonth("2026-02-01")).days[0]?.comparison).toBeUndefined();
});

it.each([false, true])("keeps departments in clock order (remove lunch %s)", async (remove) => {
  await shift("2026-01-04");
  await listWorker();
  await listWorker("2026-01-05", "bar", "Bar");
  const date = "2026-01-05";
  const at = (hour: number) => date + "T" + hour + ":00:00Z";
  const pair = (hour: number) =>
    (["in", "out"] as const).map((missingKind, i) => ({
      target: { missingKind },
      at: at(hour + i),
      offsetMinutes: 0,
    }));
  const tip = (hour: number, id: string) => ({
    entryId: Date.parse(at(hour)),
    changes: [{ at: 0, departments: [id] }],
  });
  const base = { action: "propose" as const, personId: f.personId, date, reason: "Forgot both" };
  const first = await send(
    { ...base, changes: [...pair(18), ...pair(12)], tipEdits: [tip(18, "deli"), tip(12, "bar")] },
    f.manager,
  );
  const day = await f.run((tx) =>
    api.readAttendanceDay(tx, { personId: f.personId, date, manager: true }),
  );
  expect
    .soft(day.items[0]?.proposedTips)
    .toEqual([tip(12, "bar").changes, tip(18, "deli").changes]);
  const next = await send(
    { ...base, replaces: first.commandId, changes: remove ? pair(18) : [...pair(12), ...pair(18)] },
    f.manager,
  );
  const result = await send({ action: "accept", itemId: next.commandId });
  const saved = await f.run((tx) => savedTipAssignments(tx, result.entryIds));
  expect(saved.get(result.entryIds[0]!)?.[0]?.departments).toEqual([remove ? "deli" : "bar"]);
});

it.each(["dated", "undated", "employee"])("reads after withdrawal: %s", async (kind) => {
  const { end } = await shift();
  const proposal = {
    action: "propose" as const,
    personId: f.personId,
    date: "2026-01-05",
    reason: "Later finish",
    changes: [{ target: { entryId: end }, at: "2026-01-05T18:00:00Z", offsetMinutes: 0 }],
  };
  const first =
    kind === "employee"
      ? await send({ ...proposal, action: "request", questionId: null })
      : await send(kind === "dated" ? proposal : { ...proposal, date: undefined }, f.manager);
  const replaces = kind === "undated" ? first.entryIds[0]! : first.commandId;
  const last = await send({ ...proposal, replaces, reason: "Checked" }, f.manager);
  const latest = await shift("2026-03-02");
  const scope = { personId: f.personId, questionWindows: [], questionEntryIds: [] };
  const outstanding = () => f.run((tx) => recordReads.readOutstandingHoursEntries(tx, scope));
  expect((await outstanding()).map((e) => e.entryId)).toContain(end);
  await send(
    { ...proposal, withdraw: true, replaces: last.commandId, changes: [], reason: "" },
    f.manager,
  );
  const ids = (await outstanding()).map((e) => e.entryId);
  if (kind === "employee") expect(ids).toContain(first.entryIds[0]);
  else expect(ids).toEqual([latest.end]);
  const getHours = () => read({ kind: "month", date: "2026-03-02" });
  await expectFullHistoryResult(await getHours(), getHours);
});

it.each([
  ["16:59", false, 0],
  ["17:00", false, 460],
  ["17:00", true, 480],
] as const)(
  "counts ended shifts in the Days total at %s (paid break %s)",
  async (time, counts, expected) => {
    await f.run((tx) => api.setBreakRule(tx, { minutes: 20, overMinutes: 300, counts }));
    await publishShift("2026-01-05T09:00:00Z", "2026-01-05T17:00:00Z");
    const result = await f.run((tx) =>
      api.readManagerHours(tx, {
        selection: { kind: "month", date: "2026-01-05" },
        clock,
        now: new Date(`2026-01-05T${time}:00Z`),
      }),
    );
    expect(
      result.people.find((p) => p.personId === f.personId)!.hours.days[4]?.comparison,
    ).toMatchObject({
      plannedMinutes: expected,
      shifts: [{ plannedMinutes: 480 }],
    });
  },
);
