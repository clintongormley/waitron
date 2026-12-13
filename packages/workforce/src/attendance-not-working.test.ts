import { beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { newId } from "@waitron/db";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { attendanceFixture } from "../test/attendance-fixture.js";
import { attendanceMailRows } from "../test/fixtures.js";
import * as api from "./index.js";
import { readAttendanceRevision } from "./attendance-responses.js";

const f = attendanceFixture();
beforeEach(() => seedBusinessDay(f.suite.db, { timeZone: "UTC", dayCutover: "04:00" }));

const use = (at: string) => f.tillUse(at);
const notWorking = f.notWorking;
async function onlyQuestion() {
  const [question] = await f.questions();
  return question!;
}

it("a till use answered not working closes its question and records no time", async () => {
  await f.process({ facts: use("2026-01-05T16:52:00.000Z") });
  const question = await onlyQuestion();
  expect(question.shiftKey).toBe("activity:2026-01-05:after:start");
  const revision = await f.run((tx) => readAttendanceRevision(tx, f.personId));
  const { value, send } = await notWorking(question.id);
  expect(await send()).toEqual({ commandId: value.commandId, entryIds: [], replayed: false });
  expect(
    await f.suite.db
      .select({
        active: api.attendanceQuestions.active,
        reason: api.attendanceQuestions.inactiveReason,
      })
      .from(api.attendanceQuestions)
      .where(eq(api.attendanceQuestions.id, question.id)),
  ).toEqual([{ active: false, reason: "not_working" }]);
  expect(await f.entries()).toEqual([]);
  expect(
    await f.suite.db
      .select({
        id: api.attendanceAnswers.id,
        questionId: api.attendanceAnswers.questionId,
        action: api.attendanceAnswers.action,
        entryIds: api.attendanceAnswers.entryIds,
      })
      .from(api.attendanceAnswers),
  ).toEqual([
    { id: value.commandId, questionId: question.id, action: "not-working", entryIds: [] },
  ]);
  expect(await f.run((tx) => readAttendanceRevision(tx, f.personId))).not.toBe(revision);
  const inbox = await f.run((tx) => api.readAttendanceInbox(tx, f.personId));
  expect(inbox.prompts).toEqual([]);
  expect(inbox.items).toEqual([]);
  expect((await f.run((tx) => api.readAttendanceManagerQueue(tx))).items).toEqual([]);
  expect((await attendanceMailRows(f.suite.db)).map((row) => row.status)).not.toContain("pending");
  expect(
    await f.run((tx) =>
      api.readAttendanceCommand(tx, {
        commandId: value.commandId,
        requestedByPersonId: f.personId,
      }),
    ),
  ).toEqual({ commandId: value.commandId, entryIds: [], replayed: true });

  const before = await f.state();
  expect(await send()).toEqual({ commandId: value.commandId, entryIds: [], replayed: true });
  expect(await f.state()).toEqual(before);
  await expect(send({ ...value, commandId: newId() })).rejects.toMatchObject({
    code: "attendance.state_changed",
  });
  await expect((await notWorking(question.id)).send()).rejects.toMatchObject({
    code: "attendance.not_pending",
    params: { entryId: question.id },
  });
  await expect((await notWorking(question.id, f.other)).send()).rejects.toMatchObject({
    code: "correction.not_permitted",
  });
  expect(await f.state()).toEqual(before);
});

it("a rota shift with no clocking can be answered not working", async () => {
  const dinner = await f.rotaShift("2026-01-05T17:00:00Z", "2026-01-05T23:30:00Z");
  await f.process({ facts: [], planned: [dinner] });
  const question = await onlyQuestion();
  expect(question.shiftKey).toBe(`rota:${dinner.id}`);
  const [prompt] = (await f.run((tx) => api.readAttendanceInbox(tx, f.personId))).prompts;
  expect(prompt!.subject).toMatchObject({ kind: "rota-shift" });
  const { send } = await notWorking(question.id);
  await expect(send()).resolves.toMatchObject({ entryIds: [], replayed: false });
  expect(await f.questions()).toEqual([]);
});

it.each([
  ["Waitron's clock-out", true],
  ["a clock-in with no clock-out", false],
])("refuses not working on a question about %s", async (_, closes) => {
  await f.open();
  await f.process({ facts: closes ? [f.fact("2026-01-05T16:40:00.000Z")] : [] });
  const question = await onlyQuestion();
  expect(question.kind).toBe(closes ? "automatic-out" : "missing-times");
  const before = await f.state();
  await expect((await notWorking(question.id)).send()).rejects.toMatchObject({
    code: "correction.invalid",
    params: { reason: "not_till_use_or_rota" },
  });
  expect(await f.state()).toEqual(before);
});

it("refuses not working on a rota shift the person later clocked into", async () => {
  const planned = [f.plan("dinner", "2026-01-05T17:00:00Z", "2026-01-05T23:30:00Z")];
  await f.process({ facts: [], planned });
  const clockIn = await f.open("2026-01-05T17:05:00Z");
  await f.process({ facts: [], planned });
  const question = await onlyQuestion();
  expect(question).toMatchObject({
    shiftKey: "rota:dinner",
    kind: "missing-times",
    openEntryId: clockIn,
  });
  const before = await f.state();
  await expect((await notWorking(question.id)).send()).rejects.toMatchObject({
    code: "correction.invalid",
    params: { reason: "not_till_use_or_rota" },
  });
  expect(await f.state()).toEqual(before);
});

it.each([
  [
    "a till use with no time to name",
    () => ({ facts: [f.fact()] }),
    "activity:2026-01-05:after:start",
  ],
  [
    "a rota shift that is not on the rota",
    () => ({
      facts: [],
      planned: [f.plan("gone", "2026-01-05T17:00:00Z", "2026-01-05T23:30:00Z")],
    }),
    "rota:gone",
  ],
])("refuses not working on %s, as its card offers no such answer", async (_, day, key) => {
  await f.process(day());
  const question = await onlyQuestion();
  expect(question.shiftKey).toBe(key);
  const [prompt] = (await f.run((tx) => api.readAttendanceInbox(tx, f.personId))).prompts;
  expect(prompt).toMatchObject({ questionId: question.id });
  expect(prompt).not.toHaveProperty("subject");
  const before = await f.state();
  await expect((await notWorking(question.id)).send()).rejects.toMatchObject({
    code: "correction.invalid",
    params: { reason: "not_till_use_or_rota" },
  });
  expect(await f.state()).toEqual(before);
});
