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
import { attendanceAnswers } from "./schema/attendance-responses.js";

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
const missing = (kind: "in" | "out", time: string, date?: string): AttendanceChange => ({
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

it("a whole-day request with one change is one item that applies on approval", async () => {
  const times = await recordedDay();
  await send(wholeDay([retime(times.clockOut, "17:30")]));
  const [item] = await queue();
  expect(await queue()).toEqual([{ id: item!.id, status: "waiting-manager", changes: 1 }]);
  await send({ action: "approve", itemId: item!.id }, f.manager);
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

it("a missing-times question is answered by a whole-day request changing another time, and a refusal reopens it", async () => {
  await f.run((tx) => f.backend.clockIn(tx, f.event("2026-01-05T09:00:00Z")));
  const openEntryId = (await f.entries())[0]!.id;
  const questionId = await question("missing-times", { missingKinds: ["out"], openEntryId });
  expect(await pendingQuestions()).toEqual([questionId]);
  await send(wholeDay([retime(openEntryId, "08:30"), missing("out", "17:00")], questionId));
  expect(await pendingQuestions()).toEqual([]);
  const [item] = await queue();
  expect(await queue()).toEqual([{ id: item!.id, status: "waiting-manager", changes: 2 }]);
  await send({ action: "decline", itemId: item!.id }, f.manager);
  expect(await pendingQuestions()).toEqual([questionId]);
});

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
  const { questionId, openEntryId } = await automaticOutQuestion();
  const before = await f.entries();
  await expect(
    send(wholeDay([retime(openEntryId, "08:30")], questionId, "2026-01-04")),
  ).rejects.toMatchObject({ code: "correction.invalid", params: { reason: "target_scope" } });
  expect(await f.entries()).toEqual(before);
  expect(await pendingQuestions()).toEqual([questionId]);
});
