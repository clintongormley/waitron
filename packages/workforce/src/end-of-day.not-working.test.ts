import { beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { newId } from "@waitron/db";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { jobOrigin } from "@waitron/shared";
import { attendanceFixture } from "../test/attendance-fixture.js";
import * as api from "./index.js";
import { readAttendanceRevision } from "./attendance-responses.js";

const f = attendanceFixture();
beforeEach(() => seedBusinessDay(f.suite.db, { timeZone: "UTC", dayCutover: "04:00" }));

const use = (at: string, row = "r1", latest = at) => [
  f.fact(at, `staff:${row}:first:${at}`),
  f.fact(latest, `staff:${row}:latest:${latest}`),
];
async function answerNotWorking(questionId: string) {
  const expectedRevision = await f.run((tx) => readAttendanceRevision(tx, f.personId));
  await f.run((tx) =>
    api.executeAttendanceCommand(tx, {
      nodeId: f.nodeId,
      requestedByPersonId: f.personId,
      authorizedByPersonId: f.personId,
      origin: jobOrigin("dashboard"),
      command: { action: "not-working", questionId, commandId: newId(), expectedRevision },
      now: new Date("2026-01-06T09:00:00.000Z"),
    }),
  );
}
async function closed(questionId: string) {
  return f.suite.db
    .select({
      active: api.attendanceQuestions.active,
      reason: api.attendanceQuestions.inactiveReason,
      evidence: api.attendanceQuestions.evidenceKeys,
    })
    .from(api.attendanceQuestions)
    .where(eq(api.attendanceQuestions.id, questionId));
}
const open = async () =>
  (await f.questions()).map((q) => ({ key: q.shiftKey, evidence: q.evidenceKeys }));

it("a till use answered not working is not asked again when an earlier shift moves its gap", async () => {
  const facts = use("2026-01-05T16:52:00.000Z");
  await f.process({ facts });
  const [question] = await f.questions();
  await answerNotWorking(question!.id);
  await f.open("2026-01-05T09:00:00Z");
  await f.run((tx) => f.backend.clockOut(tx, f.event("2026-01-05T13:00:00Z")));
  expect(await f.process({ facts })).toEqual({ automaticEntryIds: [], questionIds: [] });
  expect(await open()).toEqual([]);
});

it("a later till use in the same gap is asked about on its own", async () => {
  const first = use("2026-01-05T16:52:00.000Z");
  await f.process({ facts: first });
  const [question] = await f.questions();
  await answerNotWorking(question!.id);
  const before = await closed(question!.id);
  const later = "2026-01-05T18:10:00.000Z";
  await f.process({ facts: [...first, ...use(later, "r2")] });
  expect(await open()).toEqual([
    {
      key: "activity:2026-01-05:after:start:from:order:staff:r2:first:2026-01-05T18:10:00.000Z",
      evidence: [`order:staff:r2:first:${later}`, `order:staff:r2:latest:${later}`],
    },
  ]);
  expect(await closed(question!.id)).toEqual(before);
});

it("a later use on the answered till row is one question that follows that row's last use", async () => {
  const at = "2026-01-05T16:52:00.000Z";
  await f.process({ facts: use(at) });
  const [question] = await f.questions();
  await answerNotWorking(question!.id);
  const key = "activity:2026-01-05:after:start:from:order:staff:r1:latest:2026-01-05T18:10:00.000Z";
  await f.process({ facts: use(at, "r1", "2026-01-05T18:10:00.000Z") });
  expect(await open()).toEqual([
    { key, evidence: ["order:staff:r1:latest:2026-01-05T18:10:00.000Z"] },
  ]);
  await f.process({ facts: use(at, "r1", "2026-01-05T19:30:00.000Z") });
  expect(await open()).toEqual([
    { key, evidence: ["order:staff:r1:latest:2026-01-05T19:30:00.000Z"] },
  ]);
});

it("a rota shift answered not working stays closed, and a till use in it is asked about", async () => {
  const planned = [f.plan("dinner", "2026-01-05T17:00:00Z", "2026-01-05T23:30:00Z")];
  await f.process({ facts: [], planned });
  const [question] = await f.questions();
  expect(question!.shiftKey).toBe("rota:dinner");
  await answerNotWorking(question!.id);
  const before = await closed(question!.id);
  expect(await f.process({ facts: [], planned })).toEqual({
    automaticEntryIds: [],
    questionIds: [],
  });
  expect(await closed(question!.id)).toEqual(before);

  const at = "2026-01-05T18:10:00.000Z";
  await f.process({ facts: use(at), planned });
  expect(await closed(question!.id)).toEqual(before);
  expect(await open()).toEqual([
    {
      key: "activity:2026-01-05:after:start",
      evidence: [`order:staff:r1:first:${at}`, `order:staff:r1:latest:${at}`],
    },
  ]);
});

it("a till use is asked about when its gap's own question was merged into one answered not working", async () => {
  const first = use("2026-01-05T16:52:00.000Z");
  await f.process({ facts: first });
  await f.open("2026-01-05T09:00:00Z");
  await f.run((tx) => f.backend.clockOut(tx, f.event("2026-01-05T13:00:00Z")));
  const second = use("2026-01-05T17:00:00.000Z", "r2");
  await f.process({ facts: [...first, ...second] });
  const [question] = await f.questions();
  expect(question!.shiftKey).toBe("activity:2026-01-05:after:start");
  await answerNotWorking(question!.id);
  const later = "2026-01-05T18:00:00.000Z";
  await f.process({ facts: [...first, ...second, ...use(later, "r3")] });
  expect((await open()).map((q) => q.evidence)).toEqual([
    [`order:staff:r3:first:${later}`, `order:staff:r3:latest:${later}`],
  ]);
});
