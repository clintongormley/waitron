import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { newId } from "@waitron/db";
import { jobOrigin } from "@waitron/shared";
import { attendanceFixture } from "../test/attendance-fixture.js";
import { attendanceMailRows } from "../test/fixtures.js";
import { readAttendanceRevision } from "./attendance-responses.js";
import * as api from "./index.js";

const f = attendanceFixture();
beforeEach(() => seedBusinessDay(f.suite.db, { timeZone: "UTC", dayCutover: "04:00" }));

const use = f.tillUse;
const answerNotWorking = f.answerNotWorking;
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

async function send(payload: api.AttendanceCommandPayload, by = f.personId) {
  const commandId = newId();
  await f.run(async (tx) =>
    api.executeAttendanceCommand(tx, {
      nodeId: f.nodeId,
      requestedByPersonId: by,
      authorizedByPersonId: by,
      origin: jobOrigin("dashboard"),
      command: {
        ...payload,
        commandId,
        expectedRevision: await readAttendanceRevision(tx, f.personId),
      },
      now: new Date("2026-01-06T09:00:00.000Z"),
    } as Parameters<typeof api.executeAttendanceCommand>[1]),
  );
  return commandId;
}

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
  const planned = [await f.rotaShift("2026-01-05T17:00:00Z", "2026-01-05T23:30:00Z")];
  await f.process({ facts: [], planned });
  const [question] = await f.questions();
  expect(question!.shiftKey).toBe(`rota:${planned[0]!.id}`);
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
    [
      "order:staff:r2:first:2026-01-05T17:00:00.000Z",
      "order:staff:r2:latest:2026-01-05T17:00:00.000Z",
      `order:staff:r3:first:${later}`,
      `order:staff:r3:latest:${later}`,
    ],
  ]);
});

it.each([
  [
    "one till record's first and latest use",
    () => use("2026-01-05T16:52:00.000Z", "r1", "2026-01-05T18:10:00.000Z"),
    "order:staff:r1:latest:2026-01-05T18:10:00.000Z",
  ],
  [
    "two till records",
    () => [...use("2026-01-05T16:52:00.000Z"), ...use("2026-01-05T18:10:00.000Z", "r2")],
    "order:staff:r2:first:2026-01-05T18:10:00.000Z",
  ],
])(
  "answering the till use a card names leaves the gap's later till use to be asked: %s",
  async (_, read, later) => {
    const facts = read();
    await f.process({ facts });
    const [question] = await f.questions();
    expect(question!.evidenceKeys).toContain(later);
    await answerNotWorking(question!.id);
    expect((await closed(question!.id))[0]!.evidence).toEqual(
      [
        "order:staff:r1:first:2026-01-05T16:52:00.000Z",
        "order:staff:r1:latest:2026-01-05T16:52:00.000Z",
      ].filter((key) => question!.evidenceKeys.includes(key)),
    );
    await f.process({ facts });
    expect((await open()).map((q) => q.evidence.includes(later))).toEqual([true]);
    expect((await open())[0]!.evidence.some((key) => key.includes("T16:52"))).toBe(false);
  },
);

it("answering a rota card leaves a till use that was attached to it to be asked", async () => {
  const planned = [await f.rotaShift("2026-01-05T17:00:00Z", "2026-01-05T23:30:00Z")];
  const at = "2026-01-05T18:10:00.000Z";
  await f.process({ facts: use(at), planned });
  const [question] = await f.questions();
  expect(question!.shiftKey).toBe(`rota:${planned[0]!.id}`);
  expect(question!.evidenceKeys).toContain(`order:staff:r1:first:${at}`);
  await answerNotWorking(question!.id);
  await f.process({ facts: use(at), planned });
  expect(await open()).toEqual([
    {
      key: "activity:2026-01-05:after:start",
      evidence: [`order:staff:r1:first:${at}`, `order:staff:r1:latest:${at}`],
    },
  ]);
});

it("a till use answered not working is not asked again when it becomes the latest use of its record", async () => {
  const at = "2026-01-05T16:52:00.000Z";
  await f.process({ facts: [f.fact(at, `staff:r1:first:${at}`)] });
  const [question] = await f.questions();
  await answerNotWorking(question!.id);
  await f.open("2026-01-05T15:00:00Z");
  await f.run((tx) => f.backend.clockOut(tx, f.event("2026-01-05T15:30:00Z")));
  const earlier = "2026-01-05T15:10:00.000Z";
  await f.process({
    facts: [f.fact(earlier, `staff:r1:first:${earlier}`), f.fact(at, `staff:r1:latest:${at}`)],
  });
  expect(await open()).toEqual([]);
});

it("a till use answered not working never becomes the end Waitron writes for a clock-in added later", async () => {
  const at = "2026-01-05T18:10:00.000Z";
  await f.process({ facts: use(at) });
  const [question] = await f.questions();
  await answerNotWorking(question!.id);
  const request = await send({
    action: "request",
    questionId: null,
    date: "2026-01-05",
    changes: [{ target: { missingKind: "in" }, at: "2026-01-05T16:52:00Z", offsetMinutes: 0 }],
    reason: "I forgot to clock in",
  });
  await send({ action: "approve", itemId: request }, f.manager);
  const before = await f.entries();
  await f.process({ facts: use(at) });
  expect(await f.entries()).toEqual(before);
  expect(await open()).toEqual([{ key: expect.stringMatching(/^in:/), evidence: [] }]);
});

it("a rota shift published after a till use was answered not working does not take that till use", async () => {
  const at = "2026-01-05T18:10:00.000Z";
  await f.process({ facts: use(at) });
  const [question] = await f.questions();
  await answerNotWorking(question!.id);
  const planned = [f.plan("dinner", "2026-01-05T17:00:00Z", "2026-01-05T23:30:00Z")];
  await f.process({ facts: use(at), planned });
  expect(await open()).toEqual([{ key: "rota:dinner", evidence: [] }]);
});

async function recordTillUses(...times: string[]) {
  for (const at of times)
    await f.run((tx) => api.recordStaffActivity(tx, f.personId, new Date(at)));
  return f.run((tx) => api.readStaffActivityFacts(tx, f.day()));
}

it("answering the till use a card names asks at once about the gap's later till use", async () => {
  await f.process({ facts: await recordTillUses("2026-01-05T16:52:00Z", "2026-01-05T18:10:00Z") });
  const [question] = await f.questions();
  await answerNotWorking(question!.id);
  expect(await open()).toEqual([
    {
      key: expect.stringMatching(/^activity:2026-01-05:after:start:from:order:staff:/),
      evidence: [expect.stringMatching(/^order:staff:[^:]+:latest:2026-01-05T18:10:00.000Z$/)],
    },
  ]);
});

it("an answer given while the venue clock reads before the day's end leaves the day for its check", async () => {
  const facts = await recordTillUses("2026-01-05T16:52:00Z", "2026-01-05T18:10:00Z");
  await f.process({ facts });
  const [question] = await f.questions();
  const [{ dirtyRevision }] = await f.suite.db.select().from(api.attendanceDays);
  await (
    await f.notWorking(question!.id, f.personId, undefined, new Date("2026-01-06T03:00:00.000Z"))
  ).send();
  expect(await open()).toEqual([]);
  expect((await f.suite.db.select().from(api.attendanceDays))[0]!.dirtyRevision).toBe(
    dirtyRevision + 1,
  );
  await f.process({ facts });
  expect((await open()).map((q) => q.evidence)).toEqual([
    [expect.stringMatching(/:latest:2026-01-05T18:10:00.000Z$/)],
  ]);
});

describe("a rota week changed and published again", () => {
  const dinner = { startsAt: "2026-01-05T17:00:00Z", endsAt: "2026-01-05T23:30:00Z" };
  const planned = () => f.run((tx) => api.readPlannedAttendanceShifts(tx, f.day()));
  async function answeredDinner() {
    const versionId = await f.run(async (tx) => {
      const id = await f.backend.createRosterVersion(tx, { period: "2026-01-05" });
      await f.backend.addShift(tx, {
        versionId: id,
        personId: f.personId,
        ...dinner,
        startsOffsetMinutes: 0,
        endsOffsetMinutes: 0,
      });
      await f.backend.publishRoster(tx, { versionId: id });
      return id;
    });
    await f.process({ facts: [], planned: await planned() });
    const [question] = await f.questions();
    expect(question!.shiftKey).toMatch(/^rota:/);
    await answerNotWorking(question!.id);
    return versionId;
  }
  async function republish(
    versionId: string,
    patch: { startsAt?: string; endsAt?: string; personId?: string },
  ) {
    return f.run(async (tx) => {
      const copy = await f.backend.copyPublishedToDraft(tx, { versionId });
      const [shiftId] = copy.shiftIds.values();
      await f.backend.updateShift(tx, { shiftId: shiftId!, ...patch });
      await f.backend.publishRoster(tx, { versionId: copy.versionId });
      return shiftId!;
    });
  }

  it("keeps the answer for the same person's shift at the same times", async () => {
    const shiftId = await republish(await answeredDinner(), {});
    expect((await planned()).map((p) => p.id)).toEqual([shiftId]);
    await f.process({ facts: [], planned: await planned() });
    expect(await open()).toEqual([]);
  });

  it.each([
    ["start", { startsAt: "2026-01-05T18:00:00Z" }],
    ["end", { endsAt: "2026-01-05T23:00:00Z" }],
  ])("asks about the shift again when its %s moved", async (_, patch) => {
    const shiftId = await republish(await answeredDinner(), patch);
    await f.process({ facts: [], planned: await planned() });
    expect(await open()).toEqual([{ key: `rota:${shiftId}`, evidence: [] }]);
  });

  it("asks the shift's new person about it when it moved to someone else", async () => {
    const shiftId = await republish(await answeredDinner(), { personId: f.other });
    await f.process({ facts: [], planned: await planned() });
    expect(
      (await f.run((tx) => api.listPendingAttendanceQuestions(tx, f.other))).map((q) => q.shiftKey),
    ).toEqual([`rota:${shiftId}`]);
  });
});

it("a gap never asks again under a key whose question was merged into one answered not working", async () => {
  const gap = "activity:2026-01-05:after:start";
  const facts = [...use("2026-01-05T16:52:00.000Z"), ...use("2026-01-05T17:00:00.000Z", "r2")];
  await f.process({ facts: facts.slice(0, 2) });
  await answerNotWorking((await f.questions())[0]!.id);
  const r2 = [
    "order:staff:r2:first:2026-01-05T17:00:00.000Z",
    "order:staff:r2:latest:2026-01-05T17:00:00.000Z",
  ];
  const ask = (shiftKey: string, evidenceKeys: string[]) =>
    f.run((tx) =>
      api.upsertAttendanceQuestion(
        tx,
        {
          personId: f.personId,
          day: f.day(),
          shiftKey,
          kind: "missing-times",
          missingKinds: ["in", "out"],
          openEntryId: null,
          automaticEntryId: null,
          evidenceKeys,
        },
        new Date("2026-01-06T04:00:00.000Z"),
        f.dayId,
      ),
    );
  const followUp = await ask(`${gap}:from:${r2[0]}`, r2);
  const other = await ask("activity:2026-01-05:after:elsewhere", [
    "order:staff:r0:first:2026-01-05T16:00:00.000Z",
    ...r2,
  ]);
  await f.run((tx) => api.mergeAttendanceQuestions(tx, other, followUp));
  await answerNotWorking(other);
  await f.process({ facts });
  expect(await open()).toEqual([{ key: `${gap}:from:${r2[0]}:from:${r2[0]}`, evidence: r2 }]);
});

it("a rota shift published after its till use was asked is asked on its own once that till use is answered", async () => {
  const at = "2026-01-05T18:10:00.000Z";
  await f.process({ facts: use(at) });
  const planned = [await f.rotaShift("2026-01-05T17:00:00Z", "2026-01-05T23:30:00Z")];
  const rota = `rota:${planned[0]!.id}`;
  await f.process({ facts: use(at), planned });
  const [question] = await f.questions();
  expect(question!.shiftKey).toBe("activity:2026-01-05:after:start");
  await answerNotWorking(question!.id);
  expect(await open()).toEqual([{ key: rota, evidence: [] }]);
  const [asked] = await f.questions();
  expect(
    (await attendanceMailRows(f.suite.db))
      .filter((row) => row.status === "pending")
      .map((row) => row.questionId),
  ).toEqual([asked!.id]);
  await f.process({ facts: use(at), planned });
  expect(await open()).toEqual([{ key: rota, evidence: [] }]);
  const [shift] = await f.questions();
  await answerNotWorking(shift!.id);
  await f.process({ facts: use(at), planned });
  expect(await open()).toEqual([]);
});

it("the gap's next question follows its earliest till use, whatever order the uses arrive in", async () => {
  const first = use("2026-01-05T16:52:00.000Z");
  await f.process({ facts: first });
  const [question] = await f.questions();
  await answerNotWorking(question!.id);
  const earlier = "2026-01-05T17:30:00.000Z";
  await f.process({
    facts: [...use("2026-01-05T18:10:00.000Z", "r3"), ...first, ...use(earlier, "r2")],
  });
  expect((await open()).map((q) => q.key)).toEqual([
    `activity:2026-01-05:after:start:from:order:staff:r2:first:${earlier}`,
  ]);
});

describe("a rota shift that joined a till use's card and then left the rota", () => {
  const at = "2026-01-05T18:10:00.000Z";
  const planned = () => f.run((tx) => api.readPlannedAttendanceShifts(tx, f.day()));
  async function joinedCard() {
    await f.process({ facts: use(at) });
    const versionId = await f.run(async (tx) => {
      const id = await f.backend.createRosterVersion(tx, { period: "2026-01-05" });
      await f.backend.addShift(tx, {
        versionId: id,
        personId: f.personId,
        startsAt: "2026-01-05T17:00:00Z",
        endsAt: "2026-01-05T23:30:00Z",
        startsOffsetMinutes: 0,
        endsOffsetMinutes: 0,
      });
      await f.backend.publishRoster(tx, { versionId: id });
      return id;
    });
    await f.process({ facts: use(at), planned: await planned() });
    return versionId;
  }
  async function answerCard() {
    const [question] = await f.questions();
    expect(question!.shiftKey).toBe("activity:2026-01-05:after:start");
    await answerNotWorking(question!.id);
  }
  const pendingMail = async () =>
    (await attendanceMailRows(f.suite.db))
      .filter((row) => row.status === "pending")
      .map((row) => row.questionId);

  it("is asked once, under its current id, when the week was published again at the same times", async () => {
    const versionId = await joinedCard();
    const shiftId = await f.run(async (tx) => {
      const copy = await f.backend.copyPublishedToDraft(tx, { versionId });
      await f.backend.publishRoster(tx, { versionId: copy.versionId });
      return [...copy.shiftIds.values()][0]!;
    });
    await f.process({ facts: use(at), planned: await planned() });
    await answerCard();
    expect(await open()).toEqual([{ key: `rota:${shiftId}`, evidence: [] }]);
    const [asked] = await f.questions();
    expect(await pendingMail()).toEqual([asked!.id]);
  });

  it.each([
    ["not working", answerCard],
    [
      "by a request",
      async () => {
        const [question] = await f.questions();
        await send({
          action: "request",
          questionId: question!.id,
          date: "2026-01-05",
          reason: "Forgot",
          changes: [
            { target: { missingKind: "in" }, at: "2026-01-05T09:00:00Z", offsetMinutes: 0 },
            { target: { missingKind: "out" }, at: "2026-01-05T10:00:00Z", offsetMinutes: 0 },
          ],
        });
      },
    ],
  ])(
    "is not asked when the week was published again without it and the card is answered %s",
    async (_, answer) => {
      const versionId = await joinedCard();
      await f.run(async (tx) => {
        const copy = await f.backend.copyPublishedToDraft(tx, { versionId });
        const [shiftId] = copy.shiftIds.values();
        await f.backend.removeShift(tx, { shiftId: shiftId! });
        await f.backend.publishRoster(tx, { versionId: copy.versionId });
      });
      await f.process({ facts: use(at), planned: await planned() });
      await answer();
      expect(await open()).toEqual([]);
      expect(await pendingMail()).toEqual([]);
    },
  );
});

describe("a till use answered by a worker's whole-day request", () => {
  const tillUse = "2026-01-05T16:52:00.000Z";
  const facts = () => use(tillUse);
  const time = (target: api.AttendanceChange["target"], at: string): api.AttendanceChange => ({
    target,
    at: `2026-01-05T${at}:00.000Z`,
    offsetMinutes: 0,
  });
  const addShift = (from: string, to: string) => [
    time({ missingKind: "in" }, from),
    time({ missingKind: "out" }, to),
  ];
  async function answer(changes: api.AttendanceChange[], dayFacts = facts()) {
    await f.process({ facts: dayFacts });
    const [question] = await f.questions();
    expect(question!.shiftKey.startsWith("activity:")).toBe(true);
    return send({
      action: "request",
      questionId: question!.id,
      date: "2026-01-05",
      reason: "Forgot",
      changes,
    });
  }
  const approve = (itemId: string) => send({ action: "approve", itemId }, f.manager);
  const shift = async (from: string, to: string) => {
    await f.open(`2026-01-05T${from}:00Z`);
    await f.run((tx) => f.backend.clockOut(tx, f.event(`2026-01-05T${to}:00Z`)));
    return (await f.entries()).map((e) => e.id) as [string, string];
  };

  it("is not asked again after an approved separate shift that misses it moves its gap", async () => {
    await shift("09:00", "13:00");
    await approve(await answer(addShift("14:00", "15:00")));
    expect(await f.process({ facts: facts() })).toEqual({ automaticEntryIds: [], questionIds: [] });
    expect(await open()).toEqual([]);
  });

  it("is not asked again after an approved added shift that misses it", async () => {
    await approve(await answer(addShift("12:00", "14:00")));
    expect(await f.process({ facts: facts() })).toEqual({ automaticEntryIds: [], questionIds: [] });
    expect(await open()).toEqual([]);
  });

  it("is not asked again after an approved clock-in change that misses it", async () => {
    const [clockIn] = await shift("17:30", "21:00");
    await approve(await answer([time({ entryId: clockIn }, "17:00")]));
    expect(await f.process({ facts: facts() })).toEqual({ automaticEntryIds: [], questionIds: [] });
    expect(await open()).toEqual([]);
  });

  it("is not asked again when a manager's edit moves its gap while the request waits", async () => {
    const [, clockOut] = await shift("09:00", "13:00");
    await answer([time({ entryId: clockOut }, "17:00")]);
    const proposal = await send(
      {
        action: "propose",
        personId: f.personId,
        date: "2026-01-05",
        reason: "Second shift",
        changes: addShift("14:00", "15:00"),
      },
      f.manager,
    );
    await send({ action: "accept", itemId: proposal });
    expect(await f.process({ facts: facts() })).toEqual({ automaticEntryIds: [], questionIds: [] });
    expect(await open()).toEqual([]);
  });

  it.each([
    ["with no request", false],
    ["while the worker's request answering it waits", true],
  ])("still ends a clock-in added later at that till use, %s", async (_, requested) => {
    if (requested) await answer(addShift("09:00", "10:00"));
    const proposal = await send(
      {
        action: "propose",
        personId: f.personId,
        date: "2026-01-05",
        reason: "Started at four",
        changes: [time({ missingKind: "in" }, "16:00")],
      },
      f.manager,
    );
    await send({ action: "accept", itemId: proposal });
    const { automaticEntryIds } = await f.process({ facts: facts() });
    expect(automaticEntryIds).toHaveLength(1);
    expect((await f.entries()).find((e) => e.id === automaticEntryIds[0])).toMatchObject({
      entryKind: "out",
      eventAt: tillUse,
      authorKind: "automatic",
    });
  });

  it("leaves a later, different till use in the same gap to be asked", async () => {
    await approve(await answer(addShift("12:00", "14:00")));
    const later = "2026-01-05T18:10:00.000Z";
    await f.process({ facts: [...facts(), ...use(later, "r2")] });
    expect((await open()).map((q) => q.evidence)).toEqual([
      [`order:staff:r2:first:${later}`, `order:staff:r2:latest:${later}`],
    ]);
  });

  it("answers only the till use its card names, so the card's later till use is asked on its own", async () => {
    const later = "2026-01-05T18:10:00.000Z";
    const both = [...facts(), ...use(later, "r2")];
    await f.process({ facts: both });
    const [card] = await f.questions();
    expect(card!.evidenceKeys).toContain(`order:staff:r2:first:${later}`);
    await approve(await answer(addShift("16:45", "17:30"), both));
    await f.process({ facts: both });
    const asked = await f.questions();
    expect(asked.map((q) => q.evidenceKeys)).toEqual([
      [`order:staff:r2:first:${later}`, `order:staff:r2:latest:${later}`],
    ]);
    expect(asked[0]!.id).not.toBe(card!.id);
  });

  it("asks about a rota shift merged into the answered card on its own", async () => {
    await f.process({ facts: facts() });
    const planned = [await f.rotaShift("2026-01-05T16:00:00Z", "2026-01-05T23:30:00Z")];
    const rota = `rota:${planned[0]!.id}`;
    await f.process({ facts: facts(), planned });
    const [card] = await f.questions();
    expect(card!.shiftKey).toBe("activity:2026-01-05:after:start");
    const request = await answer(addShift("09:00", "10:00"));
    expect(await open()).toEqual([{ key: rota, evidence: [] }]);
    const [asked] = await f.questions();
    expect(
      (await attendanceMailRows(f.suite.db))
        .filter((row) => row.status === "pending")
        .map((row) => row.questionId),
    ).toEqual([asked!.id]);
    await approve(request);
    await f.process({ facts: facts(), planned });
    expect(await open()).toEqual([{ key: rota, evidence: [] }]);
    const later = "2026-01-05T20:00:00.000Z";
    await f.process({ facts: [...facts(), ...use(later, "r2")], planned });
    expect(await open()).toEqual([
      { key: rota, evidence: [`order:staff:r2:first:${later}`, `order:staff:r2:latest:${later}`] },
    ]);
  });

  describe("a request naming no date", () => {
    async function requestPair(questionId: string) {
      return send({
        action: "request",
        questionId,
        reason: "Forgot",
        changes: addShift("09:00", "10:00"),
      });
    }

    it("leaves a rota shift merged into the card in it", async () => {
      await f.process({ facts: facts() });
      const planned = [await f.rotaShift("2026-01-05T16:00:00Z", "2026-01-05T23:30:00Z")];
      await f.process({ facts: facts(), planned });
      const [card] = await f.questions();
      expect(card!.shiftKey).toBe("activity:2026-01-05:after:start");
      const request = await requestPair(card!.id);
      expect(await open()).toEqual([]);
      expect(
        (await attendanceMailRows(f.suite.db)).filter((row) => row.status === "pending"),
      ).toEqual([]);
      await approve(request);
      await f.process({ facts: facts(), planned });
      expect(await open()).toEqual([]);
    });

    it("leaves the till use to be asked again once the approved times move its gap", async () => {
      await f.process({ facts: facts() });
      const [card] = await f.questions();
      await approve(await requestPair(card!.id));
      await f.process({ facts: facts() });
      expect((await open()).map((q) => q.evidence)).toEqual([
        [`order:staff:r1:first:${tillUse}`, `order:staff:r1:latest:${tillUse}`],
      ]);
    });
  });

  it("asks again about a till use a shift covered once a break splits that shift around it", async () => {
    await f.process({ facts: facts() });
    const [card] = await f.questions();
    const [, clockOut] = await shift("16:00", "17:30");
    expect(await f.process({ facts: facts() })).toEqual({ automaticEntryIds: [], questionIds: [] });
    const [resolved] = await f.suite.db
      .select()
      .from(api.attendanceQuestions)
      .where(eq(api.attendanceQuestions.id, card!.id));
    expect(resolved!.resolvedByEntryId).toBe(clockOut);
    const proposal = await send(
      {
        action: "propose",
        personId: f.personId,
        date: "2026-01-05",
        reason: "Off the clock",
        changes: [time({ missingKind: "out" }, "16:30"), time({ missingKind: "in" }, "17:00")],
      },
      f.manager,
    );
    await send({ action: "accept", itemId: proposal });
    await f.process({ facts: facts() });
    const asked = await f.questions();
    expect(asked.map((q) => q.evidenceKeys)).toEqual([
      [`order:staff:r1:first:${tillUse}`, `order:staff:r1:latest:${tillUse}`],
    ]);
    expect(asked[0]!.id).not.toBe(card!.id);
  });
});
