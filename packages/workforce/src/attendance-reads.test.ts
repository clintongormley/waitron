import { seedAttendanceDay } from "../test/fixtures.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { readSettings, BUSINESS_DAY_SETTINGS } from "@waitron/db";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { sql } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { CORE_MIGRATIONS, newId, type Transaction, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedTaxpayer } from "@waitron/db/testing/seed.js";

import { jobOrigin } from "@waitron/shared";
import { insertDraftShift, insertRosterVersion, seedFixtureVenue } from "../test/fixtures.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { WorkforceBackend } from "./clocking.js";
import { readRecordedEntries } from "./record-reads.js";
import { readAttendanceRevision } from "./attendance-responses.js";
import { upsertAttendanceQuestion, mergeAttendanceQuestions } from "./attendance-questions.js";
import { attendanceQuestions } from "./schema/attendance.js";
import * as api from "./index.js";
import { projectAttendanceInboxWork, readAttendanceInboxInputs } from "./attendance-reads.js";
import type { AttendanceCommandPayload } from "./attendance-contract.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
});
const run = <T>(body: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, body);
const backend = new WorkforceBackend();
const origin = jobOrigin("dashboard");
const now = new Date("2026-02-07T08:00:00.000Z");
let personId: string, other: string, manager: string, nodeId: string;
beforeEach(async () => {
  await seedTaxpayer(suite.db);
  await seedFixtureVenue(suite.db);
  nodeId = await seedNode(suite.db);
  const rows = await seedPersons(suite.db, [
    { displayName: "Worker", pinHash: "scrypt$00$00", role: "staff" },
    { displayName: "Other", pinHash: "scrypt$00$00", role: "staff" },
    { displayName: "Manager", pinHash: "scrypt$00$00", role: "manager" },
  ]);
  [personId, other, manager] = rows.map((r) => r.id) as [string, string, string];
});
async function shift(subject = personId, date = "2026-01-05", offsetMinutes = 0) {
  const input = { nodeId, personId: subject, offsetMinutes, origin };
  await run((tx) => backend.clockIn(tx, { ...input, at: `${date}T09:00:00Z` }));
  const start = (await readRecordedEntries(suite.db, { personId: subject })).find(
    (e) => e.entryKind === "in" && e.eventAt === `${date}T09:00:00.000Z`,
  )!.entryId;
  await run((tx) => backend.clockOut(tx, { ...input, at: `${date}T17:00:00Z` }));
  const end = (await readRecordedEntries(suite.db, { personId: subject })).find(
    (e) => e.entryKind === "out" && e.eventAt === `${date}T17:00:00.000Z`,
  )!.entryId;
  return { start, end };
}
async function send(
  payload: AttendanceCommandPayload,
  requester = personId,
  authorizer = requester,
  subject = personId,
) {
  const command = {
    ...payload,
    commandId: newId(),
    expectedRevision: await run((tx) => readAttendanceRevision(tx, subject)),
  };
  return run((tx) =>
    api.executeAttendanceCommand(tx, {
      nodeId,
      requestedByPersonId: requester,
      authorizedByPersonId: authorizer,
      origin,
      command,
      now,
    }),
  );
}
function inbox(subject = personId) {
  expect(api).toHaveProperty("readAttendanceInbox", expect.any(Function));
  return run((tx) => api.readAttendanceInbox(tx, subject));
}
function day(date = "2026-01-05", subject = personId) {
  expect(api).toHaveProperty("readAttendanceDay", expect.any(Function));
  return run((tx) => api.readAttendanceDay(tx, { personId: subject, date }));
}
function queue() {
  expect(api).toHaveProperty("readAttendanceManagerQueue", expect.any(Function));
  return run((tx) => api.readAttendanceManagerQueue(tx));
}
async function question(
  input: {
    date?: string;
    subject?: string;
    key?: string;
    automatic?: string;
    open?: string;
  } = {},
) {
  const date = input.date ?? "2026-01-05";
  const end = new Date(`${date}T04:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  const attendanceDayId = await seedAttendanceDay(suite.db, {
    businessDay: date,
    startAt: `${date}T04:00:00Z`,
    endAt: end.toISOString(),
  });
  return run((tx) =>
    upsertAttendanceQuestion(
      tx,
      {
        personId: input.subject ?? personId,
        day: {
          businessDay: date,
          startAt: `${date}T04:00:00Z`,
          endAt: end.toISOString(),
        },
        shiftKey: input.key ?? `rota:${date}`,
        kind: input.automatic ? "automatic-out" : "missing-times",
        missingKinds: input.automatic ? [] : ["in", "out"],
        automaticEntryId: input.automatic ?? null,
        openEntryId: input.open ?? null,
        evidenceKeys: [input.key ?? `rota:${date}`],
      },
      now,
      attendanceDayId,
    ),
  );
}
function request(end: string, at = "2026-01-05T18:00:00Z") {
  return send({
    action: "request",
    questionId: null,
    changes: [{ target: { entryId: end }, at, offsetMinutes: 0 }],
    reason: "Left later",
  });
}

it("returns an empty own inbox and one compatible subject revision for day and inbox", async () => {
  await question({ subject: other });
  const value = await inbox();
  expect(value).toEqual({
    personId,
    revision: await run((tx) => readAttendanceRevision(tx, personId)),
    prompts: [],
    items: [],
    timeZone: (await readSettings(suite.db, BUSINESS_DAY_SETTINGS).then(({ doc }) => [doc]))[0]!
      .timeZone,
  });
  expect(value.timeZone).toBe("Europe/Madrid");
  expect((await day()).revision).toBe(value.revision);
  expect(await queue()).toEqual({ items: [], finishedDays: [] });
});
it("keeps a corrected overnight finish with its clock-in across a month boundary", async () => {
  const request = await send({
    action: "request",
    questionId: null,
    changes: [
      { target: { missingKind: "in" }, at: "2026-01-31T21:00:00Z", offsetMinutes: 60 },
      { target: { missingKind: "out" }, at: "2026-02-01T03:00:00Z", offsetMinutes: 60 },
    ],
    reason: "Missed night shift",
  });
  expect((await day("2026-01-31")).items).toHaveLength(1);
  expect(await day("2026-02-01")).toMatchObject({ items: [], record: { entries: [] } });
  await send({ action: "approve", itemId: request.commandId }, manager, manager);
  const worked = await day("2026-01-31");
  expect(worked.record.sessions.map((s) => s.workedMinutes)).toEqual([360]);
  expect(worked.record.entries.filter((row) => row.effective)).toHaveLength(2);
  const following = await day("2026-02-01");
  expect(following.record.entries.filter((row) => row.effective)).toEqual([]);
});

it("holds the overnight shift and leaves the following shift available while a break is proposed", async () => {
  const common = { nodeId, personId, offsetMinutes: 60, origin };
  await run((tx) => backend.clockIn(tx, { ...common, at: "2026-01-05T21:00:00Z" }));
  await run((tx) => backend.clockOut(tx, { ...common, at: "2026-01-06T04:00:00Z" }));
  await shift(personId, "2026-01-06", 60);
  expect((await queue()).finishedDays).toMatchObject([
    { personId, date: "2026-01-06" },
    { personId, date: "2026-01-05" },
  ]);
  await send(
    {
      action: "propose",
      personId,
      reason: "The worker reported a break after midnight",
      changes: [
        { target: { missingKind: "break_start" }, at: "2026-01-06T00:15:00Z", offsetMinutes: 60 },
        { target: { missingKind: "break_end" }, at: "2026-01-06T00:45:00Z", offsetMinutes: 60 },
      ],
    },
    manager,
    manager,
  );
  expect((await queue()).finishedDays).toMatchObject([{ personId, date: "2026-01-06" }]);
  const following = await day("2026-01-06");
  expect((await day()).items).toMatchObject([{ status: "waiting-worker" }]);
  expect(following.items).toEqual([]);
  expect(following.record.entries).toHaveLength(2);
  expect(
    following.record.entries.filter((row) => row.effective).map((row) => row.entry.eventAt),
  ).toEqual(["2026-01-06T09:00:00.000Z", "2026-01-06T17:00:00.000Z"]);
  expect((await day()).record.entries).toContainEqual(
    expect.objectContaining({
      effective: true,
      entry: expect.objectContaining({ entryKind: "out", eventAt: "2026-01-06T04:00:00.000Z" }),
    }),
  );
  expect(following.record.sessions).toMatchObject([{ workDate: "2026-01-06" }]);
});
it("keeps a declined overnight break on the shift day", async () => {
  const common = { nodeId, personId, offsetMinutes: 60, origin };
  await run((tx) => backend.clockIn(tx, { ...common, at: "2026-01-05T21:00:00Z" }));
  await run((tx) => backend.clockOut(tx, { ...common, at: "2026-01-06T04:00:00Z" }));
  const change = await send({
    action: "request",
    questionId: null,
    reason: "Late break",
    changes: [
      { target: { missingKind: "break_start" }, at: "2026-01-06T00:15:00Z", offsetMinutes: 60 },
      { target: { missingKind: "break_end" }, at: "2026-01-06T00:45:00Z", offsetMinutes: 60 },
    ],
  });
  await send({ action: "decline", itemId: change.commandId }, manager, manager);
  expect((await day()).items).toMatchObject([{ status: "declined" }]);
  expect(await day("2026-01-06")).toMatchObject({ items: [], record: { entries: [] } });
});

it("holds a finished day while a worker requests a missing second shift", async () => {
  await shift();
  expect((await queue()).finishedDays).toMatchObject([{ personId, date: "2026-01-05" }]);
  await send({
    action: "request",
    questionId: null,
    reason: "I forgot to clock in for the second shift",
    changes: [
      { target: { missingKind: "in" }, at: "2026-01-05T18:00:00Z", offsetMinutes: 0 },
      { target: { missingKind: "out" }, at: "2026-01-05T19:00:00Z", offsetMinutes: 0 },
    ],
  });
  expect((await queue()).finishedDays).toEqual([]);
});
it("refuses the same day twice and leaves the record unchanged", async () => {
  await shift();
  const { date, digest } = (await queue()).finishedDays[0]!;
  const target = { personId, date, digest };
  const before = await readRecordedEntries(suite.db, { personId });
  await expect(
    run((tx) =>
      api.approveAttendanceDays(tx, {
        days: [target, target],
        actorPersonId: manager,
        nodeId,
        origin,
        now,
      }),
    ),
  ).rejects.toMatchObject({
    code: "attendance.invalid",
    params: { reason: "duplicate_approval_day" },
  });
  expect(await readRecordedEntries(suite.db, { personId })).toEqual(before);
});
it("gives the inbox the venue's zone and no place list", async () => {
  await suite.db.run(
    sql`update settings set doc = json_set(doc, '$.timeZone', ${"Atlantic/Canary"}) where module = 'business_day'`,
  );
  const id = await question();
  const value = await inbox();
  expect(value).toEqual({
    personId,
    revision: await run((tx) => readAttendanceRevision(tx, personId)),
    prompts: [expect.objectContaining({ id })],
    items: [],
    timeZone: "Atlantic/Canary",
  });
});
it("keeps canonical active unanswered questions oldest first without exposing another worker or retired rows", async () => {
  const newer = await question({ date: "2026-01-06" });
  const older = await question();
  const alias = await question({ key: "activity:duplicate" });
  await run((tx) => mergeAttendanceQuestions(tx, older, alias));
  const retired = await question({ date: "2026-01-04" });
  await suite.db
    .update(attendanceQuestions)
    .set({ active: false, inactiveReason: "rota_superseded" })
    .where(eq(attendanceQuestions.id, retired));
  await question({ subject: other });
  const value = await inbox();
  expect(value.prompts.map((p) => p.id)).toEqual([older, newer]);
  expect(value.prompts[0]).toEqual({
    id: older,
    questionId: older,
    itemId: null,
    personId,
    businessDay: "2026-01-05",
    day: {
      businessDay: "2026-01-05",
      startAt: "2026-01-05T04:00:00.000Z",
      endAt: "2026-01-06T04:00:00.000Z",
    },
    kind: "missing-times",
    automaticEntryId: null,
    missingKinds: ["in", "out"],
    timeZone: "Europe/Madrid",
    history: [],
  });
});
it("uses saved business bounds and retains an automatic original outside the business-day calendar date", async () => {
  await seedAttendanceDay(suite.db, {
    businessDay: "2026-01-05",
    startAt: "2026-01-05T04:00:00.000Z",
    endAt: "2026-01-06T04:00:00.000Z",
  });
  await run((tx) =>
    backend.clockIn(tx, {
      nodeId,
      personId,
      at: "2026-01-06T00:30:00Z",
      offsetMinutes: 60,
      origin,
    }),
  );
  const start = (await readRecordedEntries(suite.db, { personId }))[0]!.entryId;
  const automatic = await run((tx) =>
    backend.recordAutomaticClose(tx, {
      nodeId,
      personId,
      openEntryId: start,
      at: "2026-01-06T02:00:00Z",
      offsetMinutes: 60,
      origin,
    }),
  );
  const id = await question({ open: start, automatic });
  await (async () => {
    await seedBusinessDay(suite.db, { dayCutover: "06:00:00" });
    await suite.db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"Europe/London"}) where module = 'business_day'`,
    );
  })();
  const prompt = (await inbox()).prompts[0]!;
  expect(prompt.id).toBe(id);
  expect(prompt.day).toEqual({
    businessDay: "2026-01-05",
    startAt: "2026-01-05T04:00:00.000Z",
    endAt: "2026-01-06T04:00:00.000Z",
  });
  expect(prompt.timeZone).toBe("Europe/London");
  expect(prompt.history.map((e) => [e.entryId, e.offsetMinutes, e.recordedByPersonId])).toEqual([
    [start, 60, personId],
    [automatic, 60, null],
  ]);
  expect((await day()).record.entries).toEqual([]);
  expect((await day("2026-01-06")).record.sessions[0]!.workedMinutes).toBe(90);
  await send({ action: "confirm", questionId: id });
  expect((await inbox()).prompts).toEqual([]);
});
it.each(["2026-01-05T18:00:00Z", "2026-01-06T00:30:00Z"])(
  "asks only about the proposal for %s but keeps both missing shifts in manager counts",
  async (startsAt) => {
    const rosterVersionId = await insertRosterVersion(suite.db, {});
    const shift = await insertDraftShift(suite.db, {
      personId,
      rosterVersionId,
      startsAt,
      endsAt: "2026-01-06T01:00:00Z",
    });
    await question({ key: "rota:" + shift });
    const later = await insertDraftShift(suite.db, {
      personId,
      rosterVersionId,
      startsAt: "2026-01-07T18:00:00Z",
      endsAt: "2026-01-07T23:00:00Z",
    });
    await question({ date: "2026-01-07", key: "rota:" + later });
    await run((tx) => backend.publishRoster(tx, { versionId: rosterVersionId }));
    const proposal = await send(
      {
        action: "propose",
        personId,
        changes: [
          { target: { missingKind: "in" }, at: startsAt, offsetMinutes: 0 },
          { target: { missingKind: "out" }, at: "2026-01-06T01:00:00Z", offsetMinutes: 0 },
        ],
        reason: "Dinner service",
      },
      manager,
    );
    const period = { start: "2026-01-01", end: "2026-02-01" };
    expect.soft(await run((tx) => api.countMonthlyHoursIssues(tx, period))).toBe(2);
    expect.soft(await run((tx) => api.readMissingTimes(tx, period))).toMatchObject({ count: 2 });
    expect((await inbox()).prompts).toMatchObject([
      { kind: "proposal", itemId: proposal.commandId },
      { kind: "missing-times", businessDay: "2026-01-07", subject: { kind: "rota-shift" } },
    ]);
    await send({ action: "accept", itemId: proposal.commandId });
    expect((await inbox()).prompts.map((p) => p.businessDay)).toEqual(["2026-01-07"]);
  },
);

it("keeps a worker request as history while a manager proposal is a prompt with its original and exact offset", async () => {
  const { end } = await shift();
  const requested = await request(end);
  expect((await inbox()).prompts).toEqual([]);
  const proposal = await send(
    {
      action: "propose",
      personId,
      changes: [{ target: { entryId: end }, at: "2026-01-05T16:00:00Z", offsetMinutes: 60 }],
      reason: "Check departure",
    },
    manager,
    manager,
  );
  const value = await inbox();
  expect(value.items.map((i) => i.status)).toEqual(["waiting-manager", "waiting-worker"]);
  const managed = await run((tx) =>
    api.readAttendanceDay(tx, { personId, date: "2026-01-05", manager: true }),
  );
  expect(
    managed.items.find((i) => i.status === "waiting-worker")?.comparison?.requested.minutes,
  ).toEqual([420]);
  expect(
    (await day()).items.find((i) => i.status === "waiting-worker")?.comparison,
  ).toBeUndefined();
  expect(value.prompts).toHaveLength(1);
  const prompt = value.prompts[0]!;
  expect(prompt).toMatchObject({
    id: proposal.entryIds[0],
    questionId: null,
    itemId: proposal.entryIds[0],
    personId,
    kind: "proposal",
    businessDay: null,
    day: null,
    timeZone: "Europe/Madrid",
  });
  expect(prompt.history.map((e) => e.entryId)).toEqual([
    end,
    requested.entryIds[0],
    proposal.entryIds[0],
  ]);
  expect(prompt.history.at(-1)).toMatchObject({
    eventAt: "2026-01-05T16:00:00.000Z",
    offsetMinutes: 60,
    recordedByPersonId: manager,
  });
  expect((await queue()).items.map((i) => i.id)).toEqual([
    requested.entryIds[0],
    proposal.entryIds[0],
  ]);
});
it("keeps overnight history on the start day and in the calendar period used for download", async () => {
  const { end } = await shift(personId, "2026-01-31");
  const response = await request(end, "2026-02-01T00:30:00Z");
  await send({ action: "approve", itemId: response.entryIds[0]! }, manager, manager);
  const jan = await day("2026-01-31");
  const feb = await day("2026-02-01");
  const managerDay = await run((tx) =>
    api.readAttendanceDay(tx, { personId, date: "2026-01-31", manager: true }),
  );
  expect(feb.items).toEqual([]);
  expect(feb.record.entries).toEqual([]);
  const { record } = await run((tx) =>
    api.readTimeRecordWithDayStatuses(
      tx,
      { personId, period: { start: "2026-02-01", end: "2026-03-01" } },
      null,
    ),
  );
  expect(record.sessions).toEqual([]);
  expect(record.entries.map((row) => row.entry.entryKind)).toEqual([
    "out",
    "correction",
    "correction",
  ]);
  for (const value of [jan, managerDay]) {
    expect(value.items).toHaveLength(1);
    expect(value.items[0]).toMatchObject({ status: "approved", personId });
    expect(value.items[0]!.history.map((e) => e.entryKind)).toEqual([
      "out",
      "correction",
      "correction",
    ]);
    expect(value.record.entries.map((e) => e.entry.entryId)).not.toHaveLength(0);
  }
  expect(jan.record.sessions[0]!.workedMinutes).toBe(930);
  expect(feb.record.sessions).toEqual([]);
  expect((await queue()).items).toEqual([]);
});
it("manager queue spans old dates and people and lists only outstanding or disputed items", async () => {
  const { end } = await shift();
  const worker = await request(end);
  const second = await shift(other, "2026-01-06");
  const disputed = await send(
    {
      action: "propose",
      personId: other,
      changes: [{ target: { entryId: second.end }, at: "2026-01-06T18:00:00Z", offsetMinutes: 0 }],
      reason: "Later end",
    },
    manager,
    manager,
    other,
  );
  await send(
    { action: "disagree", itemId: disputed.entryIds[0]!, reason: "I left at five" },
    other,
    other,
    other,
  );
  const value = await queue();
  expect(value.items.map((i) => [i.id, i.personId, i.status])).toEqual([
    [worker.entryIds[0], personId, "waiting-manager"],
    [disputed.entryIds[0], other, "disputed"],
  ]);
  expect(value.items[1]!.history.at(-1)).toMatchObject({
    correctionStatus: "disputed",
    correctionReason: "I left at five",
    recordedByPersonId: other,
  });
  expect(value.items.every((i) => i.history.every((e) => e.personId === i.personId))).toBe(true);
});
it("selected days keep relevant pending missing pairs and omit unrelated days", async () => {
  const value = await send({
    action: "request",
    questionId: null,
    changes: [
      { target: { missingKind: "in" }, at: "2026-01-05T09:00:00Z", offsetMinutes: 0 },
      { target: { missingKind: "out" }, at: "2026-01-05T17:00:00Z", offsetMinutes: 0 },
    ],
    reason: "Forgot the shift",
  });
  const selected = await day();
  expect(selected.items.map((i) => i.id)).toEqual([value.commandId]);
  expect(selected.record.sessions).toEqual([]);
  expect((await day("2026-01-06")).items).toEqual([]);
  expect((await inbox()).timeZone).toBe("Europe/Madrid");
});
it.each(["", "2026-02-30", "2026-1-5", "9999-12-31"])(
  "refuses invalid or unrepresentable selected date %s",
  async (date) => {
    await expect(day(date)).rejects.toMatchObject({ code: "attendance.invalid" });
  },
);

it("a raw-library decline reopens a stored-resolved question with only its unanswered kind", async () => {
  const questionId = await question();
  const requested = await send({
    action: "request",
    questionId,
    changes: [
      { target: { missingKind: "in" }, at: "2026-01-05T09:00:00Z", offsetMinutes: 0 },
      { target: { missingKind: "out" }, at: "2026-01-05T17:00:00Z", offsetMinutes: 0 },
    ],
    reason: "Missing shift",
  });
  expect((await inbox()).prompts).toEqual([]);
  await run((tx) =>
    backend.declineCorrection(tx, {
      nodeId,
      correctionId: requested.entryIds[0]!,
      actorPersonId: manager,
      origin,
    }),
  );
  const value = await inbox();
  expect(value.prompts.map((p) => [p.questionId, p.missingKinds])).toEqual([[questionId, ["in"]]]);
  expect(value.prompts[0]!.history.map((e) => e.entryId)).toEqual(
    expect.arrayContaining(requested.entryIds),
  );
  expect(value.items.map((i) => i.status)).toEqual(["declined", "waiting-manager"]);
});
it("an overtaken proposal stays visible in day history but is absent from prompts and manager queue", async () => {
  const { end } = await shift();
  const proposal = await send(
    {
      action: "propose",
      personId,
      changes: [{ target: { entryId: end }, at: "2026-01-05T16:00:00Z", offsetMinutes: 0 }],
      reason: "Earlier end",
    },
    manager,
    manager,
  );
  const requested = await request(end);
  await send({ action: "approve", itemId: requested.entryIds[0]! }, manager, manager);
  expect((await inbox()).prompts).toEqual([]);
  expect((await queue()).items).toEqual([]);
  expect((await day()).items.find((i) => i.id === proposal.entryIds[0])).toMatchObject({
    status: "overtaken",
    readyToApply: false,
  });
});
it("keeps a blocked proposal available to disagree while checking competing later work", async () => {
  const { end } = await shift();
  const proposal = await send(
    {
      action: "propose",
      personId,
      changes: [{ target: { entryId: end }, at: "2026-01-05T19:00:00Z", offsetMinutes: 0 }],
      reason: "Check end",
    },
    manager,
    manager,
  );
  await run((tx) =>
    backend.clockIn(tx, {
      nodeId,
      personId,
      at: "2026-01-05T18:00:00Z",
      offsetMinutes: 0,
      origin,
    }),
  );
  expect((await queue()).items[0]).toMatchObject({ id: proposal.entryIds[0], readyToApply: false });
  expect((await day()).items[0]).toMatchObject({ readyToApply: false });
  expect((await inbox()).prompts.map((p) => p.itemId)).toEqual([proposal.entryIds[0]]);
  await send({
    action: "disagree",
    itemId: proposal.entryIds[0]!,
    reason: "Already at other site",
  });
  expect((await inbox()).prompts).toEqual([]);
  expect((await queue()).items[0]).toMatchObject({ status: "disputed", readyToApply: false });
});
it("keeps a retime blocked when it ties the next shift's clock-in", async () => {
  const { end } = await shift();
  const input = { nodeId, personId, offsetMinutes: 0, origin };
  await run((tx) => backend.clockIn(tx, { ...input, at: "2026-01-05T18:00:00Z" }));
  await run((tx) => backend.clockOut(tx, { ...input, at: "2026-01-05T22:00:00Z" }));

  const proposal = await send(
    {
      action: "propose",
      personId,
      changes: [{ target: { entryId: end }, at: "2026-01-05T18:00:00Z", offsetMinutes: 0 }],
      reason: "Later end",
    },
    manager,
    manager,
  );

  expect((await queue()).items).toMatchObject([{ id: proposal.entryIds[0], readyToApply: false }]);
});

it("keeps a retime ready when the same clock-out is already unmatched", async () => {
  const input = { nodeId, personId, offsetMinutes: 0, origin };
  await run((tx) => backend.clockIn(tx, { ...input, at: "2026-01-05T21:00:00Z" }));
  await run((tx) => backend.clockOut(tx, { ...input, at: "2026-01-05T20:30:00Z" }));
  const entries = await readRecordedEntries(suite.db, { personId });
  const out = entries.find((e) => e.entryKind === "out")!;
  const proposal = await send(
    {
      action: "propose",
      personId,
      changes: [{ target: { entryId: out.entryId }, at: "2026-01-05T20:00:00Z", offsetMinutes: 0 }],
      reason: "Earlier end",
    },
    manager,
    manager,
  );

  expect((await queue()).items).toMatchObject([{ id: proposal.entryIds[0], readyToApply: true }]);
});

it("both split shifts remain visible after a delayed missing-shift approval", async () => {
  await shift(personId, "2026-01-06");
  const pair = await send({
    action: "request",
    questionId: null,
    changes: [
      { target: { missingKind: "in" }, at: "2026-01-05T09:00:00Z", offsetMinutes: 0 },
      { target: { missingKind: "out" }, at: "2026-01-05T13:00:00Z", offsetMinutes: 0 },
    ],
    reason: "Morning shift missing",
  });
  await send({ action: "approve", itemId: pair.commandId }, manager, manager);
  const evening = await send({
    action: "request",
    questionId: null,
    changes: [
      { target: { missingKind: "in" }, at: "2026-01-05T18:00:00Z", offsetMinutes: 0 },
      { target: { missingKind: "out" }, at: "2026-01-05T22:00:00Z", offsetMinutes: 0 },
    ],
    reason: "Evening shift missing",
  });
  await send({ action: "approve", itemId: evening.commandId }, manager, manager);
  expect(
    (await day()).record.sessions.map((s) => [s.startedAt, s.endedAt, s.workedMinutes]),
  ).toEqual([
    ["2026-01-05T09:00:00.000Z", "2026-01-05T13:00:00.000Z", 240],
    ["2026-01-05T18:00:00.000Z", "2026-01-05T22:00:00.000Z", 240],
  ]);
  expect((await day()).items.map((i) => [i.id, i.status])).toEqual([
    [pair.commandId, "approved"],
    [evening.commandId, "approved"],
  ]);
  expect((await day("2026-01-06")).record.sessions.map((s) => s.workedMinutes)).toEqual([480]);
});
it("an approved missing out permits the next clock-in without closing a later actual in", async () => {
  await run((tx) =>
    backend.clockIn(tx, {
      nodeId,
      personId,
      at: "2026-01-05T09:00:00Z",
      offsetMinutes: 0,
      origin,
    }),
  );
  const value = await send({
    action: "request",
    questionId: null,
    changes: [{ target: { missingKind: "out" }, at: "2026-01-05T17:00:00Z", offsetMinutes: 0 }],
    reason: "Forgot to finish",
  });
  await send({ action: "approve", itemId: value.entryIds[0]! }, manager, manager);
  await run((tx) =>
    backend.clockIn(tx, {
      nodeId,
      personId,
      at: "2026-01-06T09:00:00Z",
      offsetMinutes: 0,
      origin,
    }),
  );
  expect((await day()).record.sessions.map((s) => s.workedMinutes)).toEqual([480]);
  await expect(
    run((tx) =>
      backend.clockIn(tx, {
        nodeId,
        personId,
        at: "2026-01-06T10:00:00Z",
        offsetMinutes: 0,
        origin,
      }),
    ),
  ).rejects.toMatchObject({ code: "attendance.already_open" });
  await run((tx) =>
    backend.clockOut(tx, {
      nodeId,
      personId,
      at: "2026-01-06T17:00:00Z",
      offsetMinutes: 0,
      origin,
    }),
  );
  expect((await day("2026-01-06")).record.sessions.map((s) => s.workedMinutes)).toEqual([480]);
});
it("refuses empty reader scopes rather than reading the venue", async () => {
  await expect(inbox("")).rejects.toMatchObject({ code: "attendance.invalid" });
  await expect(day("2026-01-05", "")).rejects.toMatchObject({
    code: "attendance.invalid",
  });
});

it("keeps recorded history scoped to the inbox subject even at a shared venue", async () => {
  const own = await shift();
  const ownRequest = await request(own.end);
  const foreign = await shift(other);
  await send(
    {
      action: "request",
      questionId: null,
      changes: [{ target: { entryId: foreign.end }, at: "2026-01-05T18:00:00Z", offsetMinutes: 0 }],
      reason: "Other worker's end",
    },
    other,
    other,
    other,
  );
  const value = await inbox();
  expect(value.items.map((i) => i.id)).toEqual([ownRequest.entryIds[0]]);
  expect(value.items.every((i) => i.history.every((e) => e.personId === personId))).toBe(true);
});
it("selects calendar work dates from stored offsets after the venue's zone changes", async () => {
  await run((tx) =>
    backend.clockIn(tx, {
      nodeId,
      personId,
      at: "2026-01-05T23:30:00Z",
      offsetMinutes: 120,
      origin,
    }),
  );
  await run((tx) =>
    backend.clockOut(tx, {
      nodeId,
      personId,
      at: "2026-01-06T01:00:00Z",
      offsetMinutes: 120,
      origin,
    }),
  );
  await suite.db.run(
    sql`update settings set doc = json_set(doc, '$.timeZone', ${"America/New_York"}) where module = 'business_day'`,
  );
  expect((await day()).record.entries).toEqual([]);
  const recorded = await day("2026-01-06");
  expect(recorded.timeZone).toBe("America/New_York");
  expect(
    recorded.record.sessions.map((s) => [s.workDate, s.workedMinutes, s.startOffsetMinutes]),
  ).toEqual([["2026-01-06", 90, 120]]);
  expect(recorded.record.entries.map((e) => e.entry.offsetMinutes)).toEqual([120, 120]);
});

it("reads a person's day at the venue without being told a venue", async () => {
  await shift();
  await suite.db.run(
    sql`update settings set doc = json_set(doc, '$.timeZone', ${"Atlantic/Canary"}) where module = 'business_day'`,
  );
  const value = await run((tx) => api.readAttendanceDay(tx, { personId, date: "2026-01-05" }));
  expect(value).toMatchObject({
    personId,
    date: "2026-01-05",
    timeZone: "Atlantic/Canary",
  });
  expect(value.record.sessions.map((s) => s.workedMinutes)).toEqual([480]);
});

it("reads the day's rota shifts, leaving out another day's, and has none on a day without", async () => {
  const roster = await insertRosterVersion(suite.db, {});
  await suite.db.run(
    sql`update roster_versions set status = 'published', published_at = '2026-01-01T00:00:00Z' where id = ${roster}`,
  );
  for (const [startsAt, endsAt] of [
    ["2026-01-05T16:00:00Z", "2026-01-05T22:30:00Z"],
    ["2026-01-06T16:00:00Z", "2026-01-06T22:30:00Z"],
  ] as const)
    await insertDraftShift(suite.db, {
      personId,
      startsAt,
      endsAt,
      startsOffsetMinutes: 60,
      endsOffsetMinutes: 60,
      rosterVersionId: roster,
    });
  expect((await day("2026-01-05")).rotaShifts).toEqual([
    {
      startsAt: "2026-01-05T16:00:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-01-05T22:30:00Z",
      endsOffsetMinutes: 60,
    },
  ]);
  await shift(personId, "2026-01-04");
  const { end } = await shift();
  expect((await queue()).finishedDays[0]?.plannedMinutes).toBe(390);
  await request(end);
  expect((await queue()).items[0]?.comparison?.clocked.minutes).toEqual([480]);
  expect((await queue()).items[0]?.comparison?.rota).toEqual((await day()).rotaShifts);
  expect(await day("2026-01-07")).not.toHaveProperty("rotaShifts");
});

it("approves an older missing out behind a newer actual in without closing the current shift", async () => {
  await run((tx) =>
    backend.clockIn(tx, {
      nodeId,
      personId,
      at: "2026-01-06T09:00:00Z",
      offsetMinutes: 0,
      origin,
    }),
  );
  const historical = await send({
    action: "request",
    questionId: null,
    changes: [
      { target: { missingKind: "in" }, at: "2026-01-05T09:00:00Z", offsetMinutes: 0 },
      { target: { missingKind: "out" }, at: "2026-01-05T17:00:00Z", offsetMinutes: 0 },
    ],
    reason: "Yesterday's missing times",
  });
  await send({ action: "approve", itemId: historical.commandId }, manager, manager);
  expect((await day()).record.sessions.map((s) => s.workedMinutes)).toEqual([480]);
  await expect(
    run((tx) =>
      backend.clockIn(tx, {
        nodeId,
        personId,
        at: "2026-01-06T10:00:00Z",
        offsetMinutes: 0,
        origin,
      }),
    ),
  ).rejects.toMatchObject({ code: "attendance.already_open" });
  await run((tx) =>
    backend.clockOut(tx, {
      nodeId,
      personId,
      at: "2026-01-06T17:00:00Z",
      offsetMinutes: 0,
      origin,
    }),
  );
  expect((await day("2026-01-06")).record.sessions.map((s) => s.workedMinutes)).toEqual([480]);
});

it("supplies overnight break entries for Clock out on the open shift's start date", async () => {
  const input = { nodeId, personId, offsetMinutes: 60, origin };
  await run((tx) => backend.clockIn(tx, { ...input, at: "2026-01-05T20:00:00Z" }));
  await run((tx) => backend.breakStart(tx, { ...input, at: "2026-01-05T23:15:00Z" }));
  await run((tx) => backend.breakEnd(tx, { ...input, at: "2026-01-05T23:35:00Z" }));

  const view = await day();
  expect(view.record.entries.map(({ entry }) => entry.entryKind)).toEqual(["in"]);
  expect(view).toMatchObject({
    clockOutPreviewEntries: [{ entryKind: "break_start" }, { entryKind: "break_end" }],
  });
  expect((await day("2026-01-06")).record.entries).toEqual([]);
  expect((await day("2026-01-06")).record.sessions).toEqual([]);
  expect(await day("2026-01-04")).not.toHaveProperty("clockOutPreviewEntries");
});

it("names the clock-in of the next shift that starts after the day's own shifts", async () => {
  const input = { nodeId, personId, offsetMinutes: 60, origin };
  for (const [kind, at] of [
    ["clockIn", "2026-01-05T19:00:00Z"],
    ["clockOut", "2026-01-05T22:40:00Z"],
    ["clockIn", "2026-01-06T03:30:00Z"],
    ["clockOut", "2026-01-06T05:00:00Z"],
  ] as const)
    await run((tx) => backend[kind](tx, { ...input, at }));

  expect((await day()).nextClockIn).toEqual({ at: "2026-01-06T03:30:00.000Z", offsetMinutes: 60 });
  expect(await day("2026-01-06")).not.toHaveProperty("nextClockIn");
});

async function shiftWithBreak() {
  for (const [kind, at] of [
    ["clockIn", "09:00"],
    ["breakStart", "12:00"],
    ["breakEnd", "12:20"],
    ["clockOut", "15:40"],
  ] as const)
    await run((tx) =>
      backend[kind](tx, { nodeId, personId, at: `2026-01-05T${at}:00Z`, offsetMinutes: 0, origin }),
    );
}
const paid = { thresholdMinutes: 300, allowanceMinutes: 20, splitGapMinutes: 90 };

it.each([true, false])(
  "keeps the closed break in approvals and edits (paid %s)",
  async (wasPaid) => {
    await shiftWithBreak();
    await run((tx) =>
      api.closePayPeriod(tx, {
        nodeId,
        origin,
        now: now.toISOString(),
        period: { start: "2026-01-01", end: "2026-02-01" },
        clock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
        paidBreakPolicy: wasPaid ? paid : null,
      }),
    );
    const paidBreakPolicy = wasPaid ? null : paid;
    const approvals = () => run((tx) => api.readAttendanceManagerQueue(tx, { paidBreakPolicy }));
    const read = () =>
      run((tx) =>
        api.readAttendanceDay(tx, { personId, date: "2026-01-05", manager: true }, paidBreakPolicy),
      );
    const view = await read();
    const minutes = wasPaid ? 400 : 380;
    const { previewDayMinutes, dayEditorRows } = await import("./attendance-day-edit.js");
    expect.soft((await approvals()).finishedDays[0]?.workedMinutes).toBe(minutes);
    expect.soft(previewDayMinutes(view, dayEditorRows(view, []))).toBe(minutes);
    await request(
      view.record.entries.find(({ entry }) => entry.entryKind === "out")!.entry.entryId,
    );
    expect.soft((await approvals()).items[0]?.comparison?.clocked.minutes).toEqual([minutes]);
    expect((await read()).items[0]?.comparison?.clocked.minutes).toEqual([minutes]);
  },
);

it("shows paid time and the actual pause in the attendance day", async () => {
  await shiftWithBreak();
  const view = await run((tx) => api.readAttendanceDay(tx, { personId, date: "2026-01-05" }, paid));
  expect(view.record.sessions[0]).toMatchObject({ workedMinutes: 400, breakMinutes: 20 });
});

it("requires individual review for zero minutes even without a rota", async () => {
  const input = { nodeId, personId, origin, offsetMinutes: 0 };
  await run((tx) => backend.clockIn(tx, { ...input, at: "2026-01-05T09:00:00Z" }));
  await run((tx) => backend.clockOut(tx, { ...input, at: "2026-01-05T09:00:20Z" }));
  const [target] = (await queue()).finishedDays;
  expect(target?.reviewDifferenceMinutes).toBe(0);
  await expect(approve([target!])).rejects.toMatchObject({ code: "attendance.state_changed" });
});

it.each([
  ["16:01", undefined],
  ["16:00", 60],
  ["17:59", undefined],
  ["18:00", -60],
] as const)(
  "checks the published finish at %s before approving a batch",
  async (finish, difference) => {
    await shift(other, "2026-01-04");
    await shift();
    const [target, ordinary] = (await queue()).finishedDays;
    expect(target!.personId).toBe(personId);
    expect(target).not.toHaveProperty("reviewDifferenceMinutes");
    const rosterVersionId = await insertRosterVersion(suite.db, {});
    await insertDraftShift(suite.db, {
      personId,
      rosterVersionId,
      startsAt: "2026-01-05T09:00:00Z",
      endsAt: "2026-01-05T" + finish + ":00Z",
      startsOffsetMinutes: 0,
      endsOffsetMinutes: 0,
    });
    await suite.db.run(
      sql`update roster_versions set status = 'published', published_at = '2026-01-01T00:00:00Z' where id = ${rosterVersionId}`,
    );
    const refreshed = (await queue()).finishedDays[0]!;
    expect.soft(refreshed.reviewDifferenceMinutes).toBe(difference);
    if (difference !== undefined)
      expect(refreshed.reviewShifts?.[0]?.differences ?? []).toContainEqual(
        difference > 0 ? { kind: "longer", minutes: 60 } : { kind: "early", minutes: 60 },
      );
    if (difference === undefined) {
      await approve([target!, ordinary!]);
    } else {
      await expect(approve([target!])).rejects.toMatchObject({
        code: "attendance.state_changed",
        params: { reason: "individual_review" },
      });
      const opened = { ...target!, openedDay: true as const };
      await expect(approve([ordinary!, opened])).rejects.toMatchObject({
        code: "attendance.state_changed",
      });
      expect((await queue()).finishedDays).toHaveLength(2);
      await approve([opened]);
      await approve([ordinary!]);
    }
    expect((await queue()).finishedDays).toEqual([]);
  },
);

function approve(days: { personId: string; date: string; digest: string }[], actor = manager) {
  return run((tx) =>
    api.approveAttendanceDays(tx, { days, actorPersonId: actor, nodeId, origin, now }),
  );
}
it("approves a finished day, which then leaves the queue", async () => {
  await shift();
  const { date, digest } = (await queue()).finishedDays[0]!;
  await approve([{ personId, date, digest }]);
  expect((await day()).approval?.status).toBe("approved");
  expect((await queue()).finishedDays).toEqual([]);
});
it("refuses a day whose times changed since the manager read it", async () => {
  await shift();
  const { date, digest } = (await queue()).finishedDays[0]!;
  const input = { nodeId, personId, offsetMinutes: 0, origin };
  await run((tx) => backend.clockIn(tx, { ...input, at: "2026-01-05T18:00:00Z" }));
  await run((tx) => backend.clockOut(tx, { ...input, at: "2026-01-05T19:00:00Z" }));
  const changed = (await queue()).finishedDays;
  expect(changed.map((d) => [d.personId, d.date])).toEqual([[personId, date]]);
  expect(changed[0]!.digest).not.toBe(digest);
  const before = await readRecordedEntries(suite.db, { personId });
  await expect(approve([{ personId, date, digest }])).rejects.toMatchObject({
    code: "attendance.state_changed",
  });
  expect(await readRecordedEntries(suite.db, { personId })).toEqual(before);
  expect((await day()).approval?.status).toBe("pending");
});
it.each(["a worker without workforce.correct", "a manager approving their own day"] as const)(
  "refuses day approval by %s",
  async (kind) => {
    const subject = kind === "a manager approving their own day" ? manager : personId;
    const actor = kind === "a manager approving their own day" ? manager : other;
    await shift(subject);
    const { date, digest } = (await queue()).finishedDays[0]!;
    await expect(approve([{ personId: subject, date, digest }], actor)).rejects.toMatchObject({
      code: "attendance.not_permitted",
      params: { personId: actor },
    });
    expect((await day(date, subject)).approval?.status).toBe("pending");
  },
);
it("adds each finished day's worked and break minutes when totals are asked for", async () => {
  for (const [kind, at] of [
    ["clockIn", "09:00"],
    ["breakStart", "12:00"],
    ["breakEnd", "12:20"],
    ["clockOut", "17:00"],
    ["clockIn", "18:00"],
    ["breakStart", "18:30"],
    ["breakEnd", "18:45"],
    ["clockOut", "19:00"],
  ] as const)
    await run((tx) =>
      backend[kind](tx, { nodeId, personId, at: `2026-01-05T${at}:00Z`, offsetMinutes: 0, origin }),
    );
  await shift(other);
  const value = await run((tx) => api.readAttendanceManagerQueue(tx, { paidBreakPolicy: null }));
  expect(
    value.finishedDays.map((d) => [d.personId, d.date, d.workedMinutes, d.breakMinutes]),
  ).toEqual(
    [
      [personId, "2026-01-05", 505, 35],
      [other, "2026-01-05", 480, 0],
    ].sort((a, b) => (a[0] as string).localeCompare(b[0] as string)),
  );
  expect((await queue()).finishedDays[0]).not.toHaveProperty("workedMinutes");
});

it("lists questions by when their event happened and says what each till use or rota shift was", async () => {
  const attendanceDayId = await seedAttendanceDay(suite.db, {
    businessDay: "2026-01-05",
    startAt: "2026-01-05T04:00:00Z",
    endAt: "2026-01-06T04:00:00Z",
  });
  const roster = await insertRosterVersion(suite.db, {});
  await suite.db.run(
    sql`update roster_versions set status = 'published', published_at = '2026-01-01T00:00:00Z' where id = ${roster}`,
  );
  const rotaShift = await insertDraftShift(suite.db, {
    personId,
    startsAt: "2026-01-05T12:00:00Z",
    endsAt: "2026-01-05T15:00:00Z",
    startsOffsetMinutes: 60,
    endsOffsetMinutes: 60,
    rosterVersionId: roster,
  });
  const input = { nodeId, personId, offsetMinutes: 60, origin };
  await run((tx) => backend.clockIn(tx, { ...input, at: "2026-01-05T17:00:00Z" }));
  const openEntryId = (await readRecordedEntries(suite.db, { personId }))[0]!.entryId;
  const automaticEntryId = await run((tx) =>
    backend.recordAutomaticClose(tx, { ...input, openEntryId, at: "2026-01-05T20:20:00Z" }),
  );
  const ids = {
    automatic: "00000000-0000-7000-8000-000000000001",
    gone: "00000000-0000-7000-8000-000000000002",
    rota: "00000000-0000-7000-8000-000000000003",
    till: "00000000-0000-7000-8000-000000000004",
    unknown: "00000000-0000-7000-8000-000000000005",
  };
  // Half a second after the rota shift starts: written later in time, but earlier as text.
  const use = "2026-01-05T12:00:00.500Z";
  const row = (id: string, shiftKey: string, evidenceKeys: string[]) => ({
    id,
    personId,
    attendanceDayId,
    shiftKey,
    kind: "missing-times" as const,
    missingKinds: ["in" as const, "out" as const],
    openEntryId: null,
    automaticEntryId: null,
    evidenceKeys,
    createdAt: now.toISOString(),
  });
  await suite.db.insert(attendanceQuestions).values([
    {
      ...row(ids.automatic, `in:${openEntryId}`, [
        "order:staff:r0:latest:2026-01-05T20:20:00.000Z",
      ]),
      kind: "automatic-out",
      missingKinds: [],
      openEntryId,
      automaticEntryId,
    },
    row(ids.gone, "rota:no-such-shift", []),
    row(ids.unknown, "activity:2026-01-05:after:other", ["order:last"]),
    row(ids.rota, `rota:${rotaShift}`, []),
    row(ids.till, "activity:2026-01-05:after:start", [
      `order:staff:r1:first:${use}`,
      "order:staff:r1:latest:2026-01-05T18:30:00.000Z",
    ]),
  ]);
  const { prompts } = await inbox();
  expect(prompts.map((p) => p.id)).toEqual([
    ids.gone,
    ids.unknown,
    ids.rota,
    ids.till,
    ids.automatic,
  ]);
  expect(prompts.map((p) => p.subject)).toEqual([
    undefined,
    undefined,
    {
      kind: "rota-shift",
      startsAt: "2026-01-05T12:00:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-01-05T15:00:00Z",
      endsOffsetMinutes: 60,
    },
    { kind: "till-use", at: use, offsetMinutes: 60 },
    undefined,
  ]);
  expect(prompts[0]).not.toHaveProperty("subject");
});

it("lists a manager's proposal by the time of its earliest entry, not that time's spelling", async () => {
  const attendanceDayId = await seedAttendanceDay(suite.db, {
    businessDay: "2026-01-05",
    startAt: "2026-01-05T04:00:00Z",
    endAt: "2026-01-06T04:00:00Z",
  });
  const { end } = await shift();
  const proposed = await send(
    {
      action: "propose",
      personId,
      changes: [{ target: { entryId: end }, at: "2026-01-05T17:00:00.500Z", offsetMinutes: 0 }],
      reason: "Check finish",
    },
    manager,
  );
  const [question] = await suite.db
    .insert(attendanceQuestions)
    .values({
      personId,
      attendanceDayId,
      shiftKey: "activity:2026-01-05:after:start",
      kind: "missing-times",
      missingKinds: ["in", "out"],
      evidenceKeys: ["order:staff:r1:first:2026-01-05T17:00:00.200Z"],
      createdAt: now.toISOString(),
    })
    .returning({ id: attendanceQuestions.id });
  const inputs = await run((tx) => readAttendanceInboxInputs(tx, personId));
  // The proposal's earliest entry, the 17:00 finish, spelled without milliseconds sorts as text
  // after its correction's 17:00:00.500Z and the till use's 17:00:00.200Z.
  const spelled: Record<string, string> = {
    [end]: "2026-01-05T17:00:00Z",
    [proposed.entryIds[0]!]: "2026-01-05T17:00:00.500Z",
  };
  const recorded = (await readRecordedEntries(suite.db, { personId })).map((e) => ({
    ...e,
    eventAt: spelled[e.entryId] ?? e.eventAt,
  }));
  const { prompts } = projectAttendanceInboxWork(personId, recorded, inputs);
  expect(prompts.map((p) => p.id)).toEqual([proposed.entryIds[0], question!.id]);
});

it("compares a break-only request across split shifts with a paid break and overnight finish", async () => {
  for (const [kind, at] of [
    ["clockIn", "05T09:00"],
    ["clockOut", "05T12:00"],
    ["clockIn", "05T18:00"],
    ["breakStart", "05T21:00"],
    ["breakEnd", "05T21:30"],
    ["clockOut", "06T01:00"],
  ] as const)
    await run((tx) =>
      backend[kind](tx, {
        nodeId,
        personId,
        at: `2026-01-${at}:00Z`,
        offsetMinutes: 0,
        origin,
      }),
    );
  const end = (await readRecordedEntries(suite.db, { personId })).find(
    (e) => e.entryKind === "break_end",
  )!;
  await request(end.entryId, "2026-01-05T21:20:00Z");
  const { items } = await run((tx) =>
    api.readAttendanceManagerQueue(tx, {
      paidBreakPolicy: { thresholdMinutes: 360, allowanceMinutes: 15, splitGapMinutes: 60 },
    }),
  );
  expect(items[0]?.comparison).toMatchObject({
    clocked: { minutes: [180, 405] },
    requested: { minutes: [180, 415] },
    rota: [],
  });
  const facts = items[0]!.comparison!;
  expect(facts.requested.times.map((t) => t.at.slice(8, 16))).toEqual([
    "05T09:00",
    "05T12:00",
    "05T18:00",
    "05T21:00",
    "05T21:20",
    "06T01:00",
  ]);
  expect(facts.clocked.times[4]?.at).toContain("21:30");
});

it.each(["start", "end"])(
  "keeps the disputed day after a later change to its %s",
  async (which) => {
    const { start, end } = await shift();
    const proposal = await send(
      {
        action: "propose",
        personId,
        changes: [{ target: { entryId: end }, at: "2026-01-05T16:00:00Z", offsetMinutes: 0 }],
        reason: "Left early",
      },
      manager,
      manager,
    );
    await send({ action: "disagree", itemId: proposal.entryIds[0]!, reason: "I closed" });
    const later =
      which === "end"
        ? await request(end, "2026-01-05T17:30:00Z")
        : await request(start, "2026-01-05T08:30:00Z");
    await send({ action: "approve", itemId: later.entryIds[0]! }, manager, manager);
    expect((await queue()).items[0]?.comparison).toMatchObject({
      clocked: { minutes: [510] },
      requested: { minutes: [420] },
    });
  },
);

it("marks only the automatic time, not the approved replacement", async () => {
  const input = { nodeId, personId, offsetMinutes: 0, origin };
  await run((tx) => backend.clockIn(tx, { ...input, at: "2026-01-05T09:00:00Z" }));
  const openEntryId = (await readRecordedEntries(suite.db, { personId }))[0]!.entryId;
  const out = await run((tx) =>
    backend.recordAutomaticClose(tx, { ...input, openEntryId, at: "2026-01-05T23:48:00Z" }),
  );
  const earlier = await request(out, "2026-01-05T17:00:00Z");
  expect((await queue()).items[0]?.comparison?.clocked.times[1]?.automatic).toBe(true);
  await send({ action: "approve", itemId: earlier.entryIds[0]! }, manager, manager);
  await request(openEntryId, "2026-01-05T08:30:00Z");
  expect((await queue()).items[0]?.comparison?.clocked.times[1]?.automatic).toBe(false);
});

it.each([true, false])(
  "keeps proposed missing times after approval (whole shift: %s)",
  async (whole) => {
    if (!whole)
      await run((tx) =>
        backend.clockIn(tx, {
          personId,
          nodeId,
          origin,
          offsetMinutes: 0,
          at: "2026-01-05T09:00:00Z",
        }),
      );
    const changes = (hour: number) => [
      ...(whole
        ? [{ target: { missingKind: "in" as const }, at: "2026-01-05T09:00:00Z", offsetMinutes: 0 }]
        : []),
      {
        target: { missingKind: "out" as const },
        at: `2026-01-05T${hour}:00:00Z`,
        offsetMinutes: 0,
      },
    ];
    const proposal = await send(
      { action: "propose", personId, changes: changes(19), reason: "Dinner service" },
      manager,
      manager,
    );
    await send({
      action: "disagree",
      itemId: whole ? proposal.commandId : proposal.entryIds[0]!,
      reason: "I left early",
    });
    const later = await send({
      action: "request",
      questionId: null,
      changes: changes(18),
      reason: "Left at six",
    });
    await send(
      { action: "approve", itemId: whole ? later.commandId : later.entryIds[0]! },
      manager,
      manager,
    );
    const comparison = (await queue()).items[0]?.comparison;
    expect(comparison?.clocked.minutes).toEqual([540]);
    expect(comparison?.requested.minutes).toEqual([600]);
    expect(comparison?.requested.times.map((t) => t.at.slice(11, 16))).toEqual(["09:00", "19:00"]);
  },
);

it.each([false, true])(
  "includes later clocking in the disputed proposal (split shift: %s)",
  async (split) => {
    const input = { nodeId, personId, offsetMinutes: 0, origin };
    await run((tx) => backend.clockIn(tx, { ...input, at: "2026-01-05T12:00:00Z" }));
    if (split) await run((tx) => backend.clockOut(tx, { ...input, at: "2026-01-05T16:30:00Z" }));
    const entryId = (await readRecordedEntries(suite.db, { personId })).find(
      (entry) => entry.entryKind === (split ? "out" : "in"),
    )!.entryId;
    const proposal = await send(
      {
        action: "propose",
        personId,
        reason: "Changed by half an hour",
        changes: [
          {
            target: { entryId },
            at: split ? "2026-01-05T16:00:00Z" : "2026-01-05T11:30:00Z",
            offsetMinutes: 0,
          },
        ],
      },
      manager,
      manager,
    );
    if (split) await run((tx) => backend.clockIn(tx, { ...input, at: "2026-01-05T20:00:00Z" }));
    await run((tx) =>
      backend.clockOut(tx, {
        ...input,
        at: split ? "2026-01-05T23:30:00Z" : "2026-01-05T16:30:00Z",
      }),
    );
    await send({
      action: "disagree",
      itemId: proposal.entryIds[0]!,
      reason: "My times were right",
    });
    const comparison = (await queue()).items[0]?.comparison;
    expect(comparison?.clocked.minutes).toEqual(split ? [270, 210] : [270]);
    expect(comparison?.requested.minutes).toEqual(split ? [240, 210] : [300]);
  },
);

it.each([
  [
    "zero",
    "05T09:00:00",
    "05T17:00:00",
    ["05T09:00:00", "05T09:00:20", "05T16:59:50", "05T17:00:00"],
    -480,
  ],
  ["open", "05T18:00:00", "06T02:00:00", ["05T18:00:00", "05T23:30:00", "06T00:10:00"], undefined],
  ["away", "05T18:00:00", "05T22:00:00", ["05T09:00:00", "05T10:00:00"], -180],
  ["early", "06T00:00:00", "06T08:00:00", ["05T23:50:00", "06T03:00:00"], -290],
  ["late", "05T21:00:00", "06T03:00:00", ["06T00:10:00", "06T03:00:00"], -190],
  [
    "split",
    "05T18:00:00",
    "06T02:00:00",
    ["05T18:00:00", "05T23:30:00", "06T00:10:00", "06T02:00:00"],
    undefined,
  ],
] as const)(
  "checks each approval date against the whole shift (%s)",
  async (label, start, end, times, expected) => {
    const at = (s: string) => "2026-01-" + s + "Z";
    for (const [i, t] of times.entries())
      await run((tx) =>
        backend[i % 2 ? "clockOut" : "clockIn"](tx, {
          nodeId,
          personId,
          at: at(t),
          offsetMinutes: 0,
          origin,
        }),
      );
    const rosterVersionId = await insertRosterVersion(suite.db, {});
    await insertDraftShift(suite.db, {
      personId,
      rosterVersionId,
      startsAt: at(start),
      endsAt: at(end),
      startsOffsetMinutes: 0,
      endsOffsetMinutes: 0,
    });
    await suite.db.run(
      sql`update roster_versions set status = 'published', published_at = '2026-01-01T00:00:00Z' where id = ${rosterVersionId}`,
    );
    using clock = vi.spyOn(Date, "now");
    if (label === "open") clock.mockReturnValue(Date.parse(at("06T01:30:00")));
    const days = (await run((tx) => api.readAttendanceManagerQueue(tx, { paidBreakPolicy: null })))
      .finishedDays;
    if (label === "away")
      expect(days[0]?.reviewShifts?.flatMap((s) => s.differences)).not.toContainEqual({
        kind: "no-show",
      });
    expect(days).toHaveLength(label === "split" ? 2 : 1);
    for (const d of days) expect(d.reviewDifferenceMinutes).toBe(expected);
    if (expected === undefined) await approve(days);
    else await expect(approve(days)).rejects.toMatchObject({ code: "attendance.state_changed" });
  },
);
