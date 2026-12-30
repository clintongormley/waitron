import { insertDraftShift, seedRosterWeek } from "../test/fixtures.js";
import { expect, it } from "vitest";
import { newId } from "@waitron/db";
import { attendanceFixture } from "../test/attendance-fixture.js";
import * as api from "./index.js";
import type {
  AttendanceChange,
  AttendanceCommand,
  AttendanceCommandPayload,
} from "./attendance-contract.js";
import { upsertAttendanceQuestion } from "./attendance-questions.js";
import { projectCorrectionItems, readAttendanceRevision } from "./attendance-responses.js";
import { readRecordedEntries } from "./record-reads.js";
import type { ClockEntryKind } from "./record-types.js";
import { attendanceAnswers } from "./schema/attendance-responses.js";
import { currentItem, proposalCommand, workerDate } from "./hours-ui/hours-approval-queue.js";
import { managerDayEdits, managerDayRows } from "./hours-ui/hours-day-editor.js";

const f = attendanceFixture();
const now = new Date("2026-01-07T08:00:00.000Z");
const at = (time: string, date = "2026-01-05") => `${date}T${time}:00.000Z`;

async function command(payload: AttendanceCommandPayload): Promise<AttendanceCommand> {
  return {
    ...payload,
    commandId: newId(),
    expectedRevision: await f.run((tx) => readAttendanceRevision(tx, f.personId)),
  };
}
async function send(payload: AttendanceCommandPayload, requester = f.personId) {
  const value = await command(payload);
  return f.run((tx) =>
    api.executeAttendanceCommand(tx, {
      nodeId: f.nodeId,
      requestedByPersonId: requester,
      authorizedByPersonId: requester,
      origin: f.event("").origin,
      command: value,
      now,
    }),
  );
}
const retime = (entryId: string, time: string): AttendanceChange => ({
  target: { entryId },
  at: at(time),
  offsetMinutes: 0,
});
const missing = (kind: ClockEntryKind, time: string, date?: string): AttendanceChange => ({
  target: { missingKind: kind },
  at: at(time, date),
  offsetMinutes: 0,
});
function wholeDay(
  changes: AttendanceChange[],
  questionId: string | null = null,
  date = "2026-01-05",
): AttendanceCommandPayload {
  return { action: "request", questionId, date, reason: "Fix my hours", changes };
}
async function publishedDays(includeTuesday = false) {
  const versionId = await seedRosterWeek(f.suite.db, "2026-01-05");
  await insertDraftShift(f.suite.db, { personId: f.personId, rosterVersionId: versionId });
  if (includeTuesday) {
    await insertDraftShift(f.suite.db, {
      personId: f.personId,
      rosterVersionId: versionId,
      startsAt: at("09:00", "2026-01-06"),
      endsAt: at("17:00", "2026-01-06"),
    });
  }
  await f.run((tx) => f.backend.publishRoster(tx, { versionId }));
  return async () => {
    const result = await f.run((tx) =>
      api.readManagerHours(tx, {
        selection: { kind: "week", date: "2026-01-05" },
        clock: { timeZone: "UTC", dayCutover: "06:00", cutoverChanges: [] },
        now,
      }),
    );
    return result.people
      .find((p) => p.personId === f.personId)!
      .hours.days.slice(0, includeTuesday ? 2 : 1)
      .map((day) => ({
        workDate: day.date,
        workedMinutes: day.workedMinutes,
        noShow: day.comparison?.shifts[0]?.differences.some((d) => d.kind === "no-show"),
      }));
  };
}

it("counts a clock-in after the shift ends without inventing hours", async () => {
  const report = await publishedDays(true);
  await f.run((tx) => f.backend.clockIn(tx, f.event(at("09:00", "2026-01-06"))));
  expect(await report()).toMatchObject([
    { workDate: "2026-01-05", noShow: true },
    { workDate: "2026-01-06", noShow: false, workedMinutes: 0 },
  ]);
});

it("holds back a no-show for requested and approved leave", async () => {
  const report = await publishedDays(true);
  expect(await report()).toMatchObject([{ noShow: true }, { noShow: true }]);
  const absenceId = await f.run((tx) =>
    api.createAbsence(tx, {
      personId: f.personId,
      kind: "sick_leave",
      startsOn: "2026-01-06",
      endsOn: "2026-01-06",
      note: null,
    }),
  );
  expect(await report()).toMatchObject([{ noShow: true }, { noShow: false }]);
  const [request] = await f.run(api.listPendingAbsences);
  await f.run((tx) =>
    api.setAbsenceStatus(tx, {
      absenceId,
      status: "approved",
      decidedByPersonId: f.manager,
      preview: request!.preview,
    }),
  );
  expect(await report()).toMatchObject([
    { workDate: "2026-01-05", noShow: true },
    { workDate: "2026-01-06", noShow: false, workedMinutes: 0 },
  ]);
});

it("does not call a worker absent while their missing times await approval", async () => {
  const report = await publishedDays();
  expect(await report()).toMatchObject([{ noShow: true }]);
  const next = "2026-01-06";
  await send(wholeDay([missing("in", "09:00", next), missing("out", "17:00", next)], null, next));
  expect(await report()).toMatchObject([{ noShow: true }]);
  const [other] = await queue();
  await send({ action: "decline", itemId: other!.id }, f.manager);
  const original = wholeDay([missing("in", "09:00"), missing("out", "17:00")]);
  await send(original);
  const [declined] = await queue();
  await send({ action: "decline", itemId: declined!.id }, f.manager);
  expect(await report()).toMatchObject([{ noShow: true }]);
  await send(wholeDay([missing("in", "09:00"), missing("out", "17:00")]));
  expect(await report()).toMatchObject([{ noShow: false, workedMinutes: 0 }]);
  const [request] = await queue();
  const proposal = await send(
    {
      action: "propose",
      personId: f.personId,
      date: "2026-01-05",
      replaces: request!.id,
      reason: "Different finish",
      changes: [missing("in", "09:00"), missing("out", "16:00")],
    },
    f.manager,
  );
  await send({ action: "disagree", itemId: proposal.commandId, reason: "I stayed until five" });
  expect(await report()).toMatchObject([{ noShow: false, workedMinutes: 0 }]);
});

async function recordedDay() {
  await f.run((tx) => f.backend.clockIn(tx, f.event("2026-01-05T09:00:00Z")));
  await f.run((tx) => f.backend.breakStart(tx, f.event("2026-01-05T12:00:00Z")));
  await f.run((tx) => f.backend.breakEnd(tx, f.event("2026-01-05T12:30:00Z")));
  await f.run((tx) => f.backend.clockOut(tx, f.event("2026-01-05T17:00:00Z")));
  const [clockIn, breakStart, , clockOut] = (await f.entries()).map((e) => e.id);
  return { clockIn: clockIn!, breakStart: breakStart!, clockOut: clockOut! };
}
async function sessions() {
  const record = await f.run((tx) =>
    f.backend.timeRecord(tx, {
      personId: f.personId,
      period: { start: "2026-01-01", end: "2026-02-01" },
    }),
  );
  return record.sessions.map(({ startedAt, endedAt, breakMinutes }) => ({
    startedAt,
    endedAt,
    breakMinutes,
  }));
}
const queue = async () =>
  (await f.run((tx) => api.readAttendanceManagerQueue(tx))).items.map((item) => ({
    id: item.id,
    status: item.status,
    changes: item.changes.length,
  }));
const items = async () =>
  projectCorrectionItems(
    await readRecordedEntries(f.suite.db, { personId: f.personId }),
    await f.suite.db.select().from(attendanceAnswers),
  ).map((item) => ({ id: item.id, status: item.status, changes: item.changes.length }));
const pendingQuestions = async () => (await f.questions()).map((q) => q.id);
async function question(
  kind: "automatic-out" | "missing-times",
  patch: { missingKinds?: ("in" | "out")[]; openEntryId?: string; automaticEntryId?: string },
) {
  return f.run((tx) =>
    upsertAttendanceQuestion(
      tx,
      {
        personId: f.personId,
        day: f.day(),
        shiftKey: `test:${kind}`,
        kind,
        missingKinds: patch.missingKinds ?? [],
        openEntryId: patch.openEntryId ?? null,
        automaticEntryId: patch.automaticEntryId ?? null,
        evidenceKeys: ["order:last"],
      },
      now,
      f.dayId,
    ),
  );
}
async function automaticOutQuestion() {
  await f.run((tx) => f.backend.clockIn(tx, f.event("2026-01-05T09:00:00Z")));
  const openEntryId = (await f.entries())[0]!.id;
  const automaticEntryId = await f.run((tx) =>
    f.backend.recordAutomaticClose(tx, { ...f.event("2026-01-05T17:00:00Z"), openEntryId }),
  );
  const questionId = await question("automatic-out", { openEntryId, automaticEntryId });
  return { questionId, openEntryId };
}
const unchanged = [{ startedAt: at("09:00"), endedAt: at("17:00"), breakMinutes: 30 }] as const;

it("a worker's whole-day request with three changes is one item and approving applies all three", async () => {
  const times = await recordedDay();
  const result = await send(
    wholeDay([
      retime(times.clockIn, "08:30"),
      retime(times.breakStart, "12:15"),
      retime(times.clockOut, "17:30"),
    ]),
  );
  expect(result.entryIds).toHaveLength(3);
  const [item] = await queue();
  expect(await queue()).toEqual([{ id: item!.id, status: "waiting-manager", changes: 3 }]);
  expect(await sessions()).toEqual(unchanged);
  await send({ action: "approve", itemId: item!.id }, f.manager);
  expect(await queue()).toEqual([]);
  expect(await items()).toEqual([{ id: item!.id, status: "approved", changes: 3 }]);
  expect(await sessions()).toEqual([
    { startedAt: at("08:30"), endedAt: at("17:30"), breakMinutes: 15 },
  ]);
});

it("refusing a worker's whole-day request refuses every change in it", async () => {
  const times = await recordedDay();
  await send(
    wholeDay([
      retime(times.clockIn, "08:30"),
      retime(times.breakStart, "12:15"),
      retime(times.clockOut, "17:30"),
    ]),
  );
  const [item] = await queue();
  await send({ action: "decline", itemId: item!.id }, f.manager);
  expect(await queue()).toEqual([]);
  expect(await items()).toEqual([{ id: item!.id, status: "declined", changes: 3 }]);
  const statuses = (await f.entries())
    .filter((e) => e.entryKind === "correction")
    .map((e) => e.correctionStatus);
  expect(statuses.filter((s) => s === "declined")).toHaveLength(3);
  expect(await sessions()).toEqual(unchanged);
});

it("a whole-day request with one change is one item under the request's own id that applies on approval", async () => {
  const times = await recordedDay();
  const { commandId } = await send(wholeDay([retime(times.clockOut, "17:30")]));
  expect(await queue()).toEqual([{ id: commandId, status: "waiting-manager", changes: 1 }]);
  await send({ action: "approve", itemId: commandId }, f.manager);
  expect(await sessions()).toEqual([
    { startedAt: at("09:00"), endedAt: at("17:30"), breakMinutes: 30 },
  ]);
});

it("an automatic-out question is answered by a whole-day request changing only the clock-in, and a refusal reopens it", async () => {
  const { questionId, openEntryId } = await automaticOutQuestion();
  expect(await pendingQuestions()).toEqual([questionId]);
  await send(wholeDay([retime(openEntryId, "08:30")], questionId));
  expect(await pendingQuestions()).toEqual([]);
  const [item] = await queue();
  expect(await queue()).toEqual([{ id: item!.id, status: "waiting-manager", changes: 1 }]);
  await send({ action: "decline", itemId: item!.id }, f.manager);
  expect(await pendingQuestions()).toEqual([questionId]);
});

it("an automatic-out question stays answered once its whole-day request is approved", async () => {
  const { questionId, openEntryId } = await automaticOutQuestion();
  await send(wholeDay([retime(openEntryId, "08:30")], questionId));
  const [item] = await queue();
  await send({ action: "approve", itemId: item!.id }, f.manager);
  expect(await pendingQuestions()).toEqual([]);
  expect((await sessions())[0]).toMatchObject({ startedAt: at("08:30") });
});

it("a whole-day request of only a break before the recorded one answers an automatic-out question and cuts the worked time when approved", async () => {
  await f.run((tx) => f.backend.clockIn(tx, f.event("2026-01-05T09:00:00Z")));
  await f.run((tx) => f.backend.breakStart(tx, f.event("2026-01-05T12:00:00Z")));
  await f.run((tx) => f.backend.breakEnd(tx, f.event("2026-01-05T12:30:00Z")));
  const openEntryId = (await f.entries())[0]!.id;
  const automaticEntryId = await f.run((tx) =>
    f.backend.recordAutomaticClose(tx, { ...f.event("2026-01-05T17:00:00Z"), openEntryId }),
  );
  const questionId = await question("automatic-out", { openEntryId, automaticEntryId });
  const { commandId } = await send(
    wholeDay([missing("break_start", "10:00"), missing("break_end", "10:20")], questionId),
  );
  expect(await queue()).toEqual([{ id: commandId, status: "waiting-manager", changes: 2 }]);
  await send({ action: "approve", itemId: commandId }, f.manager);
  expect(await pendingQuestions()).toEqual([]);
  expect(await sessions()).toEqual([
    { startedAt: at("09:00"), endedAt: at("17:00"), breakMinutes: 50 },
  ]);
});

it("a whole-day request of only the end of a break Waitron's clock-out ended answers its question and shortens the break when approved", async () => {
  await f.run((tx) => f.backend.clockIn(tx, f.event("2026-01-05T09:00:00Z")));
  await f.run((tx) => f.backend.breakStart(tx, f.event("2026-01-05T12:00:00Z")));
  const openEntryId = (await f.entries())[0]!.id;
  const automaticEntryId = await f.run((tx) =>
    f.backend.recordAutomaticClose(tx, { ...f.event("2026-01-05T17:00:00Z"), openEntryId }),
  );
  const questionId = await question("automatic-out", { openEntryId, automaticEntryId });
  const worked = { startedAt: at("09:00"), endedAt: at("17:00") };
  expect(await sessions()).toEqual([{ ...worked, breakMinutes: 300 }]);
  const { commandId } = await send(wholeDay([missing("break_end", "12:30")], questionId));
  expect(await queue()).toEqual([{ id: commandId, status: "waiting-manager", changes: 1 }]);
  expect(await pendingQuestions()).toEqual([]);
  await send({ action: "approve", itemId: commandId }, f.manager);
  expect(await pendingQuestions()).toEqual([]);
  expect(await sessions()).toEqual([{ ...worked, breakMinutes: 30 }]);
});

it("a missing-times question is answered by a whole-day request that fills its missing clock-out and adds a break, and a refusal reopens it", async () => {
  await f.run((tx) => f.backend.clockIn(tx, f.event("2026-01-05T09:00:00Z")));
  const openEntryId = (await f.entries())[0]!.id;
  const questionId = await question("missing-times", { missingKinds: ["out"], openEntryId });
  expect(await pendingQuestions()).toEqual([questionId]);
  await send(
    wholeDay(
      [missing("break_start", "12:00"), missing("break_end", "12:30"), missing("out", "17:00")],
      questionId,
    ),
  );
  expect(await pendingQuestions()).toEqual([]);
  const [item] = await queue();
  expect(await queue()).toEqual([{ id: item!.id, status: "waiting-manager", changes: 3 }]);
  await send({ action: "decline", itemId: item!.id }, f.manager);
  expect(await pendingQuestions()).toEqual([questionId]);
});

it.each<[string, Record<number, string>, boolean]>([
  ["the earlier clock-out, beside another time", { 0: "08:50", 3: "19:10" }, false],
  ["both times", { 3: "16:00", 4: "16:00" }, true],
])(
  "two shifts made to touch by moving %s are approved only when both moved",
  async (_, moves, approved) => {
    await recordedDay();
    await f.run((tx) => f.backend.clockIn(tx, f.event(at("19:10"))));
    await f.run((tx) => f.backend.clockOut(tx, f.event(at("21:20"))));
    const entries = await f.entries();
    const { commandId } = await send(
      wholeDay(
        Object.entries(moves).map(([index, time]) => retime(entries[Number(index)]!.id, time)),
      ),
    );
    const approval = send({ action: "approve", itemId: commandId }, f.manager);
    if (approved) await approval;
    else await expect(approval).rejects.toMatchObject({ params: { reason: "invalid_group" } });
  },
);

it("a whole-day request refuses a change dated outside its day", async () => {
  await recordedDay();
  const before = await f.entries();
  await expect(send(wholeDay([missing("in", "10:00", "2026-01-07")]))).rejects.toMatchObject({
    code: "correction.invalid",
    params: { reason: "target_scope" },
  });
  expect(await f.entries()).toEqual(before);
});

it("a whole-day request sent with a question refuses a date that is not the question's day", async () => {
  const { questionId } = await automaticOutQuestion();
  const before = await f.entries();
  await expect(
    send(
      wholeDay(
        [missing("in", "10:00", "2026-01-04"), missing("out", "14:00", "2026-01-04")],
        questionId,
        "2026-01-04",
      ),
    ),
  ).rejects.toMatchObject({ code: "correction.invalid", params: { reason: "target_scope" } });
  expect(await f.entries()).toEqual(before);
  expect(await pendingQuestions()).toEqual([questionId]);
});

it.each([
  [
    "three changes",
    ["08:30", "12:15", "17:30"],
    { startedAt: "08:30", endedAt: "17:30", breakMinutes: 15 },
  ],
  [
    "two changes that only move times",
    ["08:30", undefined, "17:30"],
    { startedAt: "08:30", endedAt: "17:30", breakMinutes: 30 },
  ],
] as const)(
  "settling a dispute on a worker's whole-day request (%s) applies the worker's times",
  async (_, [clockIn, breakStart, clockOut], expected) => {
    const times = await recordedDay();
    const workerChanges = [
      retime(times.clockIn, clockIn),
      ...(breakStart ? [retime(times.breakStart, breakStart)] : []),
      retime(times.clockOut, clockOut),
    ];
    await send(wholeDay(workerChanges));
    const [request] = await queue();
    const edit = await send(
      {
        action: "propose",
        personId: f.personId,
        date: "2026-01-05",
        replaces: request!.id,
        reason: "Rota says otherwise",
        changes: [
          retime(times.clockIn, "08:45"),
          retime(times.breakStart, "12:20"),
          retime(times.clockOut, "17:15"),
        ],
      },
      f.manager,
    );
    await send({ action: "disagree", itemId: edit.commandId, reason: "My times were right" });
    const disputed = (await f.run((tx) => api.readAttendanceManagerQueue(tx))).items;
    expect(disputed.map((item) => [item.id, item.status])).toEqual([[edit.commandId, "disputed"]]);
    expect(disputed[0]!.workerVersion).toEqual({ itemId: request!.id, changes: workerChanges });
    await send({ action: "approve", itemId: edit.commandId }, f.manager);
    expect(await queue()).toEqual([]);
    expect(await sessions()).toEqual([
      {
        startedAt: at(expected.startedAt),
        endedAt: at(expected.endedAt),
        breakMinutes: expected.breakMinutes,
      },
    ]);
  },
);

it("an automatic-out question stays answered by its whole-day request through a manager's edit, the worker's dispute and approval of the worker's times", async () => {
  const { questionId, openEntryId } = await automaticOutQuestion();
  const [automaticOut] = (await f.entries()).filter((e) => e.id !== openEntryId);
  const workerChanges = [retime(openEntryId, "08:30"), retime(automaticOut!.id, "16:30")];
  await send(wholeDay(workerChanges, questionId));
  const [request] = await f.run((tx) => api.readAttendanceManagerQueue(tx)).then((q) => q.items);
  const answeredBy = async () =>
    (await f.suite.db.select().from(api.attendanceQuestions)).map((q) => q.resolvedByEntryId);
  expect(await answeredBy()).toEqual([request!.requestEntryIds[0]]);
  const edit = await send(
    {
      action: "propose",
      personId: f.personId,
      date: "2026-01-05",
      replaces: request!.id,
      reason: "Rota says otherwise",
      changes: [retime(openEntryId, "08:45"), retime(automaticOut!.id, "17:15")],
    },
    f.manager,
  );
  expect(await answeredBy()).toEqual([request!.requestEntryIds[0]]);
  await send({ action: "disagree", itemId: edit.commandId, reason: "My times were right" });
  expect(await pendingQuestions()).toEqual([]);
  await send({ action: "approve", itemId: edit.commandId }, f.manager);
  expect(await answeredBy()).toEqual([request!.requestEntryIds[0]]);
  expect(await sessions()).toEqual([
    { startedAt: at("08:30"), endedAt: at("16:30"), breakMinutes: 0 },
  ]);
});

async function missingClockOutQuestion() {
  await f.run((tx) => f.backend.clockIn(tx, f.event("2026-01-05T17:10:00Z")));
  const openEntryId = (await f.entries())[0]!.id;
  await f.process({ facts: [] });
  const [asked] = await f.questions();
  expect(asked).toMatchObject({ kind: "missing-times", missingKinds: ["out"], openEntryId });
  return { questionId: asked!.id, openEntryId };
}

it("a whole-day request from a missing clock-out question that does not fill the clock-out is refused", async () => {
  const { questionId, openEntryId } = await missingClockOutQuestion();
  const before = await f.entries();
  await expect(send(wholeDay([retime(openEntryId, "17:00")], questionId))).rejects.toMatchObject({
    code: "correction.invalid",
    params: { reason: "question_kind" },
  });
  expect(await f.entries()).toEqual(before);
  expect(await pendingQuestions()).toEqual([questionId]);
});

it("a whole-day request filling a missing clock-out and moving the clock-in answers the question, and a refusal reopens it", async () => {
  const { questionId, openEntryId } = await missingClockOutQuestion();
  await send(wholeDay([retime(openEntryId, "17:00"), missing("out", "23:00")], questionId));
  expect(await pendingQuestions()).toEqual([]);
  const [item] = await queue();
  expect(await queue()).toEqual([{ id: item!.id, status: "waiting-manager", changes: 2 }]);
  await send({ action: "decline", itemId: item!.id }, f.manager);
  expect(await pendingQuestions()).toEqual([questionId]);
});

it("end-of-day does not ask again once a whole-day request filling the missing clock-out is approved", async () => {
  const { questionId, openEntryId } = await missingClockOutQuestion();
  await send(wholeDay([retime(openEntryId, "17:00"), missing("out", "23:00")], questionId));
  const [item] = await queue();
  await send({ action: "approve", itemId: item!.id }, f.manager);
  expect(await sessions()).toEqual([
    { startedAt: at("17:00"), endedAt: at("23:00"), breakMinutes: 0 },
  ]);
  await f.process({ facts: [] });
  expect(await pendingQuestions()).toEqual([]);
});

it("a whole-day request moves an open overnight shift's after-midnight break, which the day read supplies, and fills its clock-out", async () => {
  await f.run((tx) => f.backend.clockIn(tx, f.event("2026-01-05T20:00:00Z")));
  await f.run((tx) => f.backend.breakStart(tx, f.event("2026-01-06T00:30:00Z")));
  await f.run((tx) => f.backend.breakEnd(tx, f.event("2026-01-06T01:00:00Z")));
  const view = await f.run((tx) =>
    api.readAttendanceDay(tx, { personId: f.personId, date: "2026-01-05" }),
  );
  const breakStart = view.clockOutPreviewEntries!.find((e) => e.entryKind === "break_start")!;
  const { commandId } = await send(
    wholeDay([
      { target: { entryId: breakStart.entryId }, at: at("00:40", "2026-01-06"), offsetMinutes: 0 },
      missing("out", "02:00", "2026-01-06"),
    ]),
  );
  await send({ action: "approve", itemId: commandId }, f.manager);
  expect(await sessions()).toEqual([
    { startedAt: at("20:00"), endedAt: at("02:00", "2026-01-06"), breakMinutes: 20 },
  ]);
});

async function openOvernightShiftWithBreak() {
  await f.run((tx) => f.backend.clockIn(tx, f.event("2026-01-05T20:00:00Z")));
  await f.run((tx) => f.backend.breakStart(tx, f.event("2026-01-06T00:30:00Z")));
  await f.run((tx) => f.backend.breakEnd(tx, f.event("2026-01-06T01:00:00Z")));
  const [clockIn, breakStart] = (await f.entries()).map((e) => e.id);
  return { clockIn: clockIn!, breakStart: breakStart! };
}
const managerDay = async (date = "2026-01-05") => {
  const [item] = (await f.run((tx) => api.readAttendanceManagerQueue(tx))).items;
  const view = await f.run((tx) =>
    api.readAttendanceDay(tx, { personId: f.personId, date: workerDate(item!) }),
  );
  expect(view.date).toBe(date);
  return { view, item: currentItem(view, item!), name: "Worker" };
};

it("a manager edits a worker's whole-day request that moves an open overnight shift's after-midnight break, keeping the worker's break time", async () => {
  const { clockIn, breakStart } = await openOvernightShiftWithBreak();
  const breakChange = {
    target: { entryId: breakStart },
    at: at("00:40", "2026-01-06"),
    offsetMinutes: 0,
  };
  await send(
    wholeDay([retime(clockIn, "19:50"), breakChange, missing("out", "02:00", "2026-01-06")]),
  );
  const day = await managerDay();
  const rows = managerDayRows(day).map(({ change }) => change);
  expect(rows).toContainEqual(breakChange);
  const changes = rows.map((change) =>
    "missingKind" in change.target ? { ...change, at: at("02:10", "2026-01-06") } : change,
  );
  const proposal = proposalCommand(day.view, day.item, {
    changes: managerDayEdits(day, changes),
    reason: "Left at ten past two",
  });
  await f.run((tx) =>
    api.executeAttendanceCommand(tx, {
      nodeId: f.nodeId,
      requestedByPersonId: f.manager,
      authorizedByPersonId: f.manager,
      origin: f.event("").origin,
      command: proposal,
      now,
    }),
  );
  await send({ action: "accept", itemId: proposal.commandId });
  expect(await sessions()).toEqual([
    { startedAt: at("19:50"), endedAt: at("02:10", "2026-01-06"), breakMinutes: 20 },
  ]);
});

it("a whole-day request moving only an open overnight shift's after-midnight break is listed on the manager's day", async () => {
  const { breakStart } = await openOvernightShiftWithBreak();
  const { commandId } = await send(
    wholeDay([
      { target: { entryId: breakStart }, at: at("00:40", "2026-01-06"), offsetMinutes: 0 },
    ]),
  );
  expect((await managerDay()).item?.id).toBe(commandId);
});

it("a whole-day request filling only an open overnight shift's after-midnight clock-out is listed on the manager's day", async () => {
  await openOvernightShiftWithBreak();
  const { commandId } = await send(wholeDay([missing("out", "02:00", "2026-01-06")]));
  expect((await managerDay()).item?.id).toBe(commandId);
});

it("a manager's Edit ends a break Waitron's clock-out ended, and the worker's acceptance shortens the break", async () => {
  await f.run((tx) => f.backend.clockIn(tx, f.event("2026-01-05T09:00:00Z")));
  await f.run((tx) => f.backend.breakStart(tx, f.event("2026-01-05T12:00:00Z")));
  const openEntryId = (await f.entries())[0]!.id;
  await f.run((tx) =>
    f.backend.recordAutomaticClose(tx, { ...f.event("2026-01-05T17:00:00Z"), openEntryId }),
  );
  const day = {
    view: await f.run((tx) =>
      api.readAttendanceDay(tx, { personId: f.personId, date: "2026-01-05" }),
    ),
    name: "Worker",
  };
  const rows = managerDayRows(day);
  expect(rows.map(({ kind, optional }) => [kind, !!optional])).toEqual([
    ["in", false],
    ["break_start", false],
    ["break_end", true],
    ["out", false],
  ]);
  const changes = rows.map(({ change }) =>
    "missingKind" in change.target ? missing("break_end", "12:30") : change,
  );
  const proposal = proposalCommand(day.view, undefined, {
    changes: managerDayEdits(day, changes),
    reason: "Back from the break at half past",
  });
  expect(proposal).toMatchObject({ changes: [missing("break_end", "12:30")] });
  await f.run((tx) =>
    api.executeAttendanceCommand(tx, {
      nodeId: f.nodeId,
      requestedByPersonId: f.manager,
      authorizedByPersonId: f.manager,
      origin: f.event("").origin,
      command: proposal,
      now,
    }),
  );
  await send({ action: "accept", itemId: proposal.commandId });
  expect(await sessions()).toEqual([
    { startedAt: at("09:00"), endedAt: at("17:00"), breakMinutes: 30 },
  ]);
});
