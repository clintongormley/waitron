import { beforeEach, describe, expect, it } from "vitest";
import { newId } from "@waitron/db";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { attendanceFixture } from "../test/attendance-fixture.js";
import {
  attendanceDays,
  enqueueAttendanceDay,
  executeAttendanceCommand,
  listPendingAttendanceQuestions,
  type AttendanceFact,
  type PlannedAttendanceShift,
} from "./index.js";
import { readAttendanceRevision } from "./attendance-responses.js";

const f = attendanceFixture();
beforeEach(() => seedBusinessDay(f.suite.db, { timeZone: "UTC", dayCutover: "04:00" }));

it("a forgotten first clock-out uses its overrun, leaving the later planned shift its own question", async () => {
  const open = await f.open();
  await f.process({
    planned: [
      f.plan("lunch", "2026-01-05T09:00:00Z", "2026-01-05T13:00:00Z"),
      f.plan("dinner", "2026-01-05T18:00:00Z", "2026-01-05T22:00:00Z"),
    ],
    facts: [
      f.fact("2026-01-05T10:00:00Z", "lunch-first"),
      f.fact("2026-01-05T13:30:00Z", "lunch-overrun"),
      f.fact("2026-01-05T19:00:00Z", "dinner-first"),
      f.fact("2026-01-05T21:00:00Z", "dinner-last"),
    ],
  });
  expect((await f.entries()).at(-1)).toMatchObject({
    entryKind: "out",
    eventAt: "2026-01-05T13:30:00.000Z",
    authorKind: "automatic",
  });
  expect(
    (await f.questions())
      .map((q) => ({
        key: q.shiftKey,
        kind: q.kind,
        evidence: q.evidenceKeys,
      }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  ).toEqual([
    {
      key: `in:${open}`,
      kind: "automatic-out",
      evidence: ["order:lunch-first", "order:lunch-overrun"],
    },
    {
      key: "rota:dinner",
      kind: "missing-times",
      evidence: ["order:dinner-first", "order:dinner-last"],
    },
  ]);
});

it("an overnight shift keeps its later endpoint after the business day ends", async () => {
  await f.open("2026-01-06T02:00:00Z");
  await f.process({
    planned: [f.plan("night", "2026-01-06T02:00:00Z", "2026-01-06T06:00:00Z")],
    facts: [f.fact("2026-01-06T03:00:00Z", "first"), f.fact("2026-01-06T05:00:00Z", "last")],
    now: new Date("2026-01-06T06:00:00Z"),
  });
  expect((await f.entries()).at(-1)).toMatchObject({
    entryKind: "out",
    eventAt: "2026-01-06T05:00:00.000Z",
    authorKind: "automatic",
  });
});

it("an overnight clock-in waits for its planned end before asking or closing", async () => {
  await f.open("2026-01-06T02:00:00Z");
  expect(
    await f.process({
      planned: [f.plan("night", "2026-01-06T02:00:00Z", "2026-01-06T06:00:00Z")],
      facts: [f.fact("2026-01-06T03:00:00Z", "first")],
    }),
  ).toEqual({ automaticEntryIds: [], questionIds: [] });
  expect(await f.questions()).toEqual([]);
});

it("a later clock-in keeps the earlier automatic finish separate from the dinner finish", async () => {
  await f.open();
  const planned = [
    f.plan("lunch", "2026-01-05T09:00:00Z", "2026-01-05T13:00:00Z"),
    f.plan("dinner", "2026-01-05T18:00:00Z", "2026-01-05T22:00:00Z"),
  ];
  const lunch = [f.fact("2026-01-05T13:30:00Z", "lunch-overrun")];
  await f.process({ planned, facts: lunch });
  await f.open("2026-01-05T18:00:00Z");
  await f.process({ planned, facts: [...lunch, f.fact("2026-01-05T22:30:00Z", "dinner-overrun")] });
  expect((await f.entries()).filter((e) => e.entryKind === "out").map((e) => e.eventAt)).toEqual([
    "2026-01-05T13:30:00.000Z",
    "2026-01-05T22:30:00.000Z",
  ]);
  expect(
    (await f.questions())
      .filter((q) => q.kind === "automatic-out")
      .map((q) => q.evidenceKeys)
      .sort((a, b) => a.join().localeCompare(b.join())),
  ).toEqual([["order:dinner-overrun"], ["order:lunch-overrun"]]);
});

it("an overnight legal break end remains activity after the day changeover", async () => {
  await f.open("2026-01-06T02:00:00Z");
  await f.run((tx) => f.backend.breakStart(tx, f.event("2026-01-06T04:30:00Z")));
  await f.run((tx) => f.backend.breakEnd(tx, f.event("2026-01-06T05:00:00Z")));
  await f.process({
    planned: [f.plan("night", "2026-01-06T02:00:00Z", "2026-01-06T06:00:00Z")],
    facts: [f.fact("2026-01-06T03:00:00Z")],
    now: new Date("2026-01-06T06:00:00Z"),
  });
  expect((await f.entries()).at(-1)).toMatchObject({
    entryKind: "out",
    eventAt: "2026-01-06T05:00:00.000Z",
  });
});

describe("a clock-in with no clock-out belongs to one day", () => {
  const lunch = (date: string) => f.plan(`lunch ${date}`, `${date}T09:00:00Z`, `${date}T17:00:00Z`);
  const processDay = async (
    date: string,
    planned: PlannedAttendanceShift[] = [],
    facts: AttendanceFact[] = [],
  ) => {
    const startAt = new Date(`${date}T04:00:00Z`);
    const day = {
      businessDay: date,
      startAt: startAt.toISOString(),
      endAt: new Date(startAt.getTime() + 86_400_000).toISOString(),
    };
    await f.run((tx) => enqueueAttendanceDay(tx, day));
    return f.process({ day, now: new Date(day.endAt), planned, facts });
  };
  const asked = async (personId = f.personId) =>
    (await f.run((tx) => listPendingAttendanceQuestions(tx, personId))).map((q) => [
      q.day.businessDay,
      q.shiftKey,
      q.missingKinds,
    ]);

  it("one person's forgotten clock-out and missed next shift leave the next days worked through for everybody", async () => {
    const open = await f.open();
    await processDay("2026-01-05", [lunch("2026-01-05")]);
    await processDay("2026-01-06", [
      lunch("2026-01-06"),
      { ...lunch("2026-01-06"), id: "other lunch", personId: f.other },
    ]);
    await processDay("2026-01-07", [
      { ...lunch("2026-01-07"), id: "other next", personId: f.other },
    ]);
    expect(await asked()).toEqual([
      ["2026-01-05", `in:${open}`, ["out"]],
      ["2026-01-06", "rota:lunch 2026-01-06", ["in", "out"]],
    ]);
    expect(await asked(f.other)).toEqual([
      ["2026-01-06", "rota:other lunch", ["in", "out"]],
      ["2026-01-07", "rota:other next", ["in", "out"]],
    ]);
    const days = await f.suite.db.select().from(attendanceDays);
    expect(days).toHaveLength(3);
    for (const day of days) expect(day.evaluatedRevision).toBe(day.dirtyRevision);
  });

  it("a later clock-in leaves the missed shift between them its own question", async () => {
    const open = await f.open();
    await processDay("2026-01-05", [lunch("2026-01-05")]);
    await f.clockInAgain("2026-01-07T09:05:00.000Z");
    await f.run((tx) => f.backend.clockOut(tx, f.event("2026-01-07T17:00:00Z")));
    await processDay("2026-01-06", [lunch("2026-01-06")]);
    await processDay("2026-01-07", [lunch("2026-01-07")]);
    expect(await asked()).toEqual([
      ["2026-01-05", `in:${open}`, ["out"]],
      ["2026-01-06", "rota:lunch 2026-01-06", ["in", "out"]],
    ]);
  });

  it("a finish Waitron wrote at the next day's till use covers that day's shift only once answered", async () => {
    const open = await f.open();
    const use = f.tillUse("2026-01-05T10:00:00.000Z", "r1", "2026-01-06T10:00:00.000Z");
    const closed = await processDay("2026-01-05", [lunch("2026-01-05")], use);
    expect(closed.automaticEntryIds).toHaveLength(1);
    await processDay("2026-01-06", [lunch("2026-01-06")], use);
    expect(await asked()).toEqual([
      ["2026-01-05", `in:${open}`, []],
      ["2026-01-06", "rota:lunch 2026-01-06", ["in", "out"]],
    ]);
    const revision = await f.run((tx) => readAttendanceRevision(tx, f.personId));
    await f.run((tx) =>
      executeAttendanceCommand(tx, {
        nodeId: f.nodeId,
        requestedByPersonId: f.personId,
        authorizedByPersonId: f.personId,
        origin: f.event("").origin,
        command: {
          action: "confirm",
          questionId: closed.questionIds[0]!,
          commandId: newId(),
          expectedRevision: revision,
        },
        now: new Date("2026-01-07T09:00:00Z"),
      }),
    );
    await processDay("2026-01-06", [lunch("2026-01-06")], use);
    expect(await asked()).toEqual([]);
  });

  it("a clock-in after the changeover for the night before is asked about on that night's day only", async () => {
    const open = await f.open("2026-01-06T05:00:00Z");
    await f.process({
      planned: [f.plan("night", "2026-01-06T02:00:00Z", "2026-01-06T06:00:00Z")],
      facts: [],
      now: new Date("2026-01-06T06:00:00Z"),
    });
    await processDay("2026-01-06", [], [f.fact("2026-01-06T20:00:00Z", "evening")]);
    expect(await asked()).toEqual([
      ["2026-01-05", `in:${open}`, ["out"]],
      ["2026-01-06", "activity:2026-01-06:after:start", ["in", "out"]],
    ]);
  });

  it("a clock-in before the changeover covers the next day's shift once its real clock-out is there", async () => {
    await f.open("2026-01-06T03:50:00Z");
    await processDay("2026-01-05");
    await f.run((tx) => f.backend.clockOut(tx, f.event("2026-01-06T12:00:00Z")));
    await processDay("2026-01-06", [
      f.plan("early", "2026-01-06T04:30:00Z", "2026-01-06T12:00:00Z"),
    ]);
    expect((await asked()).filter(([day]) => day === "2026-01-06")).toEqual([]);
  });

  it("a real clock-out added once both days are asked about answers the next day's missed shift", async () => {
    const open = await f.open();
    await processDay("2026-01-05", [lunch("2026-01-05")]);
    await processDay("2026-01-06", [lunch("2026-01-06")]);
    expect((await asked()).map(([day]) => day)).toEqual(["2026-01-05", "2026-01-06"]);
    await f.run((tx) => f.backend.clockOut(tx, f.event("2026-01-06T12:00:00Z")));
    await processDay("2026-01-06", [lunch("2026-01-06")]);
    expect((await asked()).map(([, key]) => key)).toEqual([`in:${open}`]);
    await processDay("2026-01-05", [lunch("2026-01-05")]);
    expect(await asked()).toEqual([]);
  });
});
