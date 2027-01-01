import { recheckAttendanceDay } from "./end-of-day.js";
import { insertDraftShift, seedAttendanceDay, seedRosterWeek } from "../test/fixtures.js";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { attendanceMailRows, setAttendanceMail } from "../test/fixtures.js";
import { beforeEach, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  settings as businessDaySettingsTable,
  dayCutoverChanges,
  newId,
  openVenueDatabase,
  type Transaction,
  withTransaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedNode, seedTaxpayer } from "@waitron/db/testing/seed.js";
import { persons } from "@waitron/identity";
import { deviceOrigin, jobOrigin, type Origin } from "@waitron/shared";
import { seedFixtureVenue } from "../test/fixtures.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { WorkforceBackend } from "./clocking.js";
import * as responses from "./attendance-responses.js";
import { upsertAttendanceQuestion } from "./attendance-questions.js";
import { attendanceQuestions } from "./schema/attendance.js";
import { projectCorrectionItems } from "./attendance-responses.js";
import { readRecordedEntries } from "./record-reads.js";
import {
  mergeAttendanceQuestions,
  listPendingAttendanceQuestions,
} from "./attendance-questions.js";
import * as api from "./index.js";
import type {
  AttendanceChange,
  AttendanceCommand,
  AttendanceCommandPayload,
} from "./attendance-contract.js";
import { attendanceAnswers } from "./schema/attendance-responses.js";
import { timeEntries } from "./schema/time-entries.js";
import { readChain } from "./chain.js";
import { verifyChain } from "./chain-hash.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
});
const run = <T>(body: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, body);
const backend = new WorkforceBackend();
const origin = jobOrigin("dashboard");
const now = new Date("2026-01-07T08:00:00.000Z");
let personId: string, manager: string, other: string, nodeId: string;
let attendanceDayId: string;
beforeEach(async () => {
  await seedTaxpayer(suite.db);
  await seedFixtureVenue(suite.db);
  nodeId = await seedNode(suite.db);
  const rows = await seedPersons(suite.db, [
    { displayName: "Worker", pinHash: "scrypt$00$00", role: "staff" },
    { displayName: "Manager", pinHash: "scrypt$00$00", role: "manager" },
    { displayName: "Other", pinHash: "scrypt$00$00", role: "staff" },
  ]);
  [personId, manager, other] = rows.map((r) => r.id) as [string, string, string];
});
async function revision(subject = personId) {
  expect(responses).toHaveProperty("readAttendanceRevision", expect.any(Function));
  return run((tx) => responses.readAttendanceRevision(tx, subject));
}
function clock(at: string, subject = personId, node = nodeId) {
  return run((tx) =>
    backend.clockIn(tx, {
      nodeId: node,
      personId: subject,
      at,
      offsetMinutes: 0,
      origin,
    }),
  );
}
function question(subject = personId, key = "rota:first") {
  return run((tx) =>
    upsertAttendanceQuestion(
      tx,
      {
        personId: subject,
        day: {
          businessDay: "2026-01-05",
          startAt: "2026-01-05T04:00:00.000Z",
          endAt: "2026-01-06T04:00:00.000Z",
        },
        shiftKey: key,
        kind: "missing-times",
        missingKinds: ["in", "out"],
        openEntryId: null,
        automaticEntryId: null,
        evidenceKeys: [key],
      },
      now,
      attendanceDayId,
    ),
  );
}

it("revision changes for an older event appended on a different node", async () => {
  await clock("2026-01-06T09:00:00Z");
  await run((tx) =>
    backend.clockOut(tx, {
      nodeId,
      personId,
      at: "2026-01-06T17:00:00Z",
      offsetMinutes: 0,
      origin,
    }),
  );
  const target = (await readRecordedEntries(suite.db, { personId })).find(
    (e) => e.entryKind === "out",
  )!.entryId;
  const before = await revision();
  expect(await revision()).toBe(before);
  const earlierNode = await seedNode(suite.db);
  await run((tx) =>
    backend.requestCorrection(tx, {
      nodeId: earlierNode,
      correctsEntryId: target,
      actorPersonId: personId,
      at: "2026-01-06T16:00:00Z",
      offsetMinutes: 0,
      reason: "Missed the end",
      origin,
    }),
  );
  expect(await revision()).not.toBe(before);
});
it("revision ignores another worker's entries and questions", async () => {
  const before = await revision();
  await clock("2026-01-05T09:00:00Z", other);
  await question(other);
  expect(await revision()).toBe(before);
});
it("revision covers an entry written on another node", async () => {
  const before = await revision();
  const otherNode = await seedNode(suite.db);
  await clock("2026-01-05T09:00:00Z", personId, otherNode);
  expect(await revision()).not.toBe(before);
});
it("revision covers question retirement with no legal append", async () => {
  const id = await question();
  const before = await revision();
  await suite.db
    .update(attendanceQuestions)
    .set({ active: false, inactiveReason: "rota_superseded" })
    .where(eq(attendanceQuestions.id, id));
  expect(await revision()).not.toBe(before);
});
it.each(["zone", "cutover", "dated-cutover", "settings-revision"] as const)(
  "revision covers %s changes without a legal append",
  async (kind) => {
    const before = await revision();
    if (kind === "zone")
      await suite.db.run(
        sql`update settings set doc = json_set(doc, '$.timeZone', ${"UTC"}) where module = 'business_day'`,
      );
    if (kind === "cutover") await seedBusinessDay(suite.db, { dayCutover: "05:00:00" });
    if (kind === "dated-cutover")
      await suite.db
        .insert(dayCutoverChanges)
        .values({ effectiveBusinessDay: "2026-01-05", dayCutover: "05:00:00" });
    if (kind === "settings-revision")
      await suite.db
        .update(businessDaySettingsTable)
        .set({ revision: 2 })
        .where(eq(businessDaySettingsTable.module, "business_day"));
    expect(await revision()).not.toBe(before);
  },
);

async function command(
  payload: AttendanceCommandPayload,
  subject = personId,
): Promise<AttendanceCommand> {
  return { ...payload, commandId: newId(), expectedRevision: await revision(subject) };
}
function send(
  value: AttendanceCommand,
  requester = personId,
  authorizer = requester,
  capture: Origin = origin,
  node = nodeId,
) {
  expect(api).toHaveProperty("executeAttendanceCommand", expect.any(Function));
  return run((tx) =>
    api.executeAttendanceCommand(tx, {
      nodeId: node,
      requestedByPersonId: requester,
      authorizedByPersonId: authorizer,
      origin: capture,
      command: value,
      now,
    }),
  );
}
function pair(): AttendanceCommandPayload {
  return {
    action: "request",
    questionId: null,
    reason: "Forgot both times",
    changes: [
      { target: { missingKind: "in" }, at: "2026-01-05T09:00:00Z", offsetMinutes: 0 },
      { target: { missingKind: "out" }, at: "2026-01-05T17:00:00Z", offsetMinutes: 0 },
    ],
  };
}
async function snapshot() {
  return {
    entries: await suite.db.select().from(timeEntries).orderBy(timeEntries.id),
    receipts: await suite.db.select().from(attendanceAnswers).orderBy(attendanceAnswers.id),
  };
}
async function refused(action: () => unknown, code: string) {
  const before = await snapshot();
  await expect(action()).rejects.toMatchObject({ code });
  expect(await snapshot()).toEqual(before);
}
async function intact() {
  expect(verifyChain(await readChain(suite.db, { nodeId }))).toEqual({ ok: true });
}
async function automaticQuestion() {
  await clock("2026-01-05T09:00:00Z");
  const openEntryId = (await readRecordedEntries(suite.db, { personId }))[0]!.entryId;
  const automaticEntryId = await run((tx) =>
    backend.recordAutomaticClose(tx, {
      nodeId,
      personId,
      openEntryId,
      at: "2026-01-05T17:00:00Z",
      offsetMinutes: 0,
      origin,
    }),
  );
  const id = await run((tx) =>
    upsertAttendanceQuestion(
      tx,
      {
        personId,
        day: {
          businessDay: "2026-01-05",
          startAt: "2026-01-05T04:00:00.000Z",
          endAt: "2026-01-06T04:00:00.000Z",
        },
        shiftKey: `open:${openEntryId}`,
        kind: "automatic-out",
        missingKinds: [],
        openEntryId,
        automaticEntryId,
        evidenceKeys: ["order:last"],
      },
      now,
      attendanceDayId,
    ),
  );
  return { questionId: id, automaticEntryId };
}

it("confirmation appends once and exact replay beats the now stale revision", async () => {
  const { questionId, automaticEntryId } = await automaticQuestion();
  const value = await command({ action: "confirm", questionId });
  const result = await send(value);
  expect(result).toEqual({
    commandId: value.commandId,
    entryIds: [expect.any(String)],
    replayed: false,
  });
  const saved = await snapshot();
  expect(await send(value)).toEqual({ ...result, replayed: true });
  expect(await snapshot()).toEqual(saved);
  expect(
    saved.entries
      .filter((e) => e.entryKind === "confirmation")
      .map((e) => [e.id, e.respondsToEntryId, e.recordedByPersonId, e.authorKind]),
  ).toEqual([[result.entryIds[0], automaticEntryId, personId, "worker"]]);
  expect(saved.receipts).toEqual([
    {
      id: value.commandId,
      requestedByPersonId: personId,
      authorizedByPersonId: personId,
      personId,
      questionId,
      action: "confirm",
      input: { action: "confirm", questionId },
      entryIds: result.entryIds,
      createdAt: now.toISOString(),
    },
  ]);
  expect((await suite.db.select().from(attendanceQuestions))[0]!.resolvedByEntryId).toBe(
    result.entryIds[0],
  );
  await intact();
});
it("requester-scoped command recovery returns null for another requester and absence", async () => {
  const value = await command(pair());
  const result = await send(value);
  expect(api).toHaveProperty("readAttendanceCommand", expect.any(Function));
  expect(
    await run((tx) =>
      api.readAttendanceCommand(tx, { commandId: value.commandId, requestedByPersonId: personId }),
    ),
  ).toEqual({ ...result, replayed: true });
  expect(
    await run((tx) =>
      api.readAttendanceCommand(tx, { commandId: value.commandId, requestedByPersonId: other }),
    ),
  ).toBeNull();
  expect(
    await run((tx) =>
      api.readAttendanceCommand(tx, { commandId: newId(), requestedByPersonId: personId }),
    ),
  ).toBeNull();
});
it("missing pair is one receipt and normalized timestamp and reason replay append nothing", async () => {
  const value = await command(pair());
  const result = await send(value);
  expect(result.entryIds).toHaveLength(2);
  expect(new Set(result.entryIds).size).toBe(2);
  if (value.action !== "request") throw new Error("fixture requires request");
  const equivalent = {
    ...value,
    expectedRevision: "old",
    reason: "  Forgot both times  ",
    changes: value.changes.map((c) => ({ ...c, at: c.at.replace("Z", ".000Z") })),
  };
  expect(await send(equivalent)).toEqual({ ...result, replayed: true });
  expect(
    (await snapshot()).entries
      .sort((a, b) => a.sequenceNo - b.sequenceNo)
      .map((e) => [e.id, e.correctionStatus, e.recordedByPersonId]),
  ).toEqual(result.entryIds.map((id) => [id, "requested", personId]));
  await intact();
});
it.each(["payload", "requester", "authorizer"] as const)(
  "reused command with different %s refuses without an append",
  async (difference) => {
    const value = await command(pair());
    await send(value);
    const changed = difference === "payload" ? { ...value, reason: "Something else" } : value;
    await refused(
      () =>
        send(
          changed,
          difference === "requester" ? other : personId,
          difference === "authorizer" ? manager : difference === "requester" ? other : personId,
        ),
      "correction.invalid",
    );
  },
);
it("two device commands using one revision append only the first answer", async () => {
  const value = await command(pair());
  await send(value);
  await refused(() => send({ ...value, commandId: newId() }), "attendance.state_changed");
});
it("receipt failure rolls back both requests and the chain head", async () => {
  await suite.db.execute(
    sql`create trigger refuse_response before insert on attendance_answers begin select raise(abort, 'response fault'); end`,
  );
  try {
    const value = await command(pair());
    const before = await snapshot();
    await expect(send(value)).rejects.toMatchObject({ message: "response fault", errcode: 1811 });
    expect(await snapshot()).toEqual(before);
  } finally {
    await suite.db.execute(sql`drop trigger refuse_response`);
  }
});
it("approval changes 480 to 540 only after the manager decides", async () => {
  const { questionId, automaticEntryId } = await automaticQuestion();
  const value = await command({
    action: "request",
    questionId,
    reason: "Worked later",
    changes: [
      { target: { entryId: automaticEntryId }, at: "2026-01-05T18:00:00Z", offsetMinutes: 0 },
    ],
  });
  const result = await send(value);
  const total = async () =>
    (
      await run((tx) =>
        backend.timeRecord(tx, { personId, period: { start: "2026-01-01", end: "2026-02-01" } }),
      )
    ).sessions.map((s) => s.workedMinutes);
  expect(await total()).toEqual([480]);
  const decision = await command({ action: "approve", itemId: result.entryIds[0]! });
  const approved = await send(decision, personId, manager);
  expect(await total()).toEqual([540]);
  expect((await snapshot()).entries.find((e) => e.id === approved.entryIds[0])).toMatchObject({
    respondsToEntryId: result.entryIds[0],
    recordedByPersonId: manager,
    capturedBySource: "dashboard",
    correctionStatus: "approved",
  });
  await intact();
});
it("a demoted proposal authorizer cannot replay a saved correction", async () => {
  const payload = pair();
  if (payload.action !== "request") throw new Error("fixture requires request");
  const value = await command({
    action: "propose",
    personId,
    changes: payload.changes,
    reason: "Please check these times",
  });
  await send(value, manager);
  await setBuiltInRoleForTest(suite.db, manager, "staff");
  await refused(() => send(value, manager), "correction.not_permitted");
});

it("manager pair stays pending until the worker accepts the entire item", async () => {
  const payload = pair();
  if (payload.action !== "request") throw new Error("fixture requires request");
  const value = await command({
    action: "propose",
    personId,
    changes: payload.changes,
    reason: "Please check these times",
  });
  const result = await send(value, manager);
  const decision = await command({ action: "accept", itemId: value.commandId });
  const accepted = await send(decision);
  expect(accepted.entryIds).toHaveLength(2);
  expect(
    (await snapshot()).entries
      .filter((e) => accepted.entryIds.includes(e.id))
      .sort((a, b) => a.sequenceNo - b.sequenceNo)
      .map((e) => [e.respondsToEntryId, e.recordedByPersonId, e.authorKind, e.correctionStatus]),
  ).toEqual(result.entryIds.map((id) => [id, personId, "worker", "approved"]));
  await intact();
});

it.each(["manager", "supervisor"] as const)("%s cannot approve their own request", async (role) => {
  await setBuiltInRoleForTest(suite.db, personId, role);
  const value = await command(pair());
  await send(value);
  const decision = await command({ action: "approve", itemId: value.commandId });
  await refused(() => send(decision), "correction.not_permitted");
});
it("current admin self-approval is stored and demotion refuses even exact replay", async () => {
  await setBuiltInRoleForTest(suite.db, personId, "admin");
  const value = await command(pair());
  await send(value);
  const decision = await command({ action: "approve", itemId: value.commandId });
  const result = await send(decision);
  expect(
    (await snapshot()).entries
      .filter((e) => result.entryIds.includes(e.id))
      .map((e) => [e.selfApproved, e.recordedByPersonId]),
  ).toEqual([
    [true, personId],
    [true, personId],
  ]);
  await setBuiltInRoleForTest(suite.db, personId, "manager");
  await refused(() => send(decision), "correction.not_permitted");
  await intact();
});
it("suspended selected authorizer cannot replay a successful decision", async () => {
  const value = await command(pair());
  await send(value);
  const decision = await command({ action: "approve", itemId: value.commandId });
  await send(decision, personId, manager);
  await suite.db
    .update(persons)
    .set(withFoldedPersonChanges({ status: "suspended" }))
    .where(eq(persons.id, manager));
  await refused(() => send(decision, personId, manager), "correction.not_permitted");
});
it("a foreign question cannot be confirmed by another worker", async () => {
  const { questionId } = await automaticQuestion();
  const value = await command({ action: "confirm", questionId }, other);
  await refused(() => send(value, other), "correction.not_permitted");
});
it("another worker's target cannot enter an own request", async () => {
  await clock("2026-01-05T09:00:00Z", other);
  const target = (await readRecordedEntries(suite.db, { personId: other }))[0]!.entryId;
  const value = await command({
    action: "request",
    questionId: null,
    reason: "Wrong worker",
    changes: [{ target: { entryId: target }, at: "2026-01-05T10:00:00Z", offsetMinutes: 0 }],
  });
  await refused(() => send(value), "correction.invalid");
});
it("a manager PIN does not let an unrelated worker answer someone else's item", async () => {
  const value = await command(pair());
  await send(value);
  const decision = await command({ action: "approve", itemId: value.commandId });
  await refused(() => send(decision, other, manager), "correction.not_permitted");
});
it("a different time-zone revision refuses a new human append", async () => {
  const value = await command(pair());
  await suite.db.run(
    sql`update settings set doc = json_set(doc, '$.timeZone', ${"UTC"}) where module = 'business_day'`,
  );
  await refused(() => send(value), "attendance.state_changed");
});
it("second-member append failure rolls back the first request and receipt", async () => {
  await suite.db.execute(
    sql`create trigger refuse_second_response before insert on time_entries when new.missing_entry_kind = 'out' begin select raise(abort, 'second answer fault'); end`,
  );
  try {
    const value = await command(pair());
    const before = await snapshot();
    await expect(send(value)).rejects.toMatchObject({
      message: "second answer fault",
      errcode: 1811,
    });
    expect(await snapshot()).toEqual(before);
  } finally {
    await suite.db.execute(sql`drop trigger refuse_second_response`);
  }
});
it.each(["pending", "rejected", "sending", "sent", "unknown", "cancelled"] as const)(
  "an answered question preserves attempted mail and cancels only unclaimed %s",
  async (status) => {
    const questionId = await question();
    const [mail] = await attendanceMailRows(suite.db);
    await setAttendanceMail(suite.db, mail!.questionId, {
      status,
      claimToken: "retained-token",
      claimedAt: now.toISOString(),
      recipient: "worker@example.test",
      outcome: status === "sent" || status === "unknown" ? status : null,
    });
    const value = pair();
    if (value.action !== "request") throw new Error("fixture requires request");
    await send(await command({ ...value, questionId }));
    expect(await attendanceMailRows(suite.db)).toEqual([
      {
        ...mail!,
        status: status === "pending" || status === "rejected" ? "cancelled" : status,
        claimToken: "retained-token",
        claimedAt: now.toISOString(),
        recipient: "worker@example.test",
        outcome: status === "sent" || status === "unknown" ? status : null,
      },
    ]);
  },
);

it.each(["approve", "decline"] as const)(
  "a second manager sees who decided first after a stale reply (%s)",
  async (action) => {
    await setBuiltInRoleForTest(suite.db, other, "manager");
    const request = await command(pair());
    await send(request);
    const itemId = request.commandId;
    const second = await command({ action: "approve", itemId });
    await send(await command({ action, itemId }), personId, manager);
    await refused(() => send(second, other), "attendance.state_changed");
    const day = await managerDay();
    expect(day.items.find((item) => item.id === itemId)).toMatchObject({
      status: action === "approve" ? "approved" : "declined",
      decidedBy: "Manager",
    });
    expect((await workDay()).items.find((item) => item.id === itemId)).not.toHaveProperty(
      "decidedBy",
    );
  },
);

it("keeps the employee's request and the manager's decline reason separate on the day", async () => {
  const request = await command(pair());
  await send(request);
  await send(
    await command({ action: "decline", itemId: request.commandId, reason: "  Closed  " }),
    manager,
  );
  expect((await workDay()).items).toContainEqual(
    expect.objectContaining({
      status: "declined",
      reason: "Forgot both times",
      declineReason: "Closed",
    }),
  );
  await intact();
});

it("declining a paired answer reopens its missing times without rearming email", async () => {
  const questionId = await question();
  const payload = pair();
  if (payload.action !== "request") throw new Error("fixture requires request");
  const value = await command({ ...payload, questionId });
  await send(value);
  expect(await run((tx) => listPendingAttendanceQuestions(tx, personId))).toEqual([]);
  await send(await command({ action: "decline", itemId: value.commandId }), manager);
  expect(
    (await run((tx) => listPendingAttendanceQuestions(tx, personId))).map((q) => [
      q.id,
      q.missingKinds,
    ]),
  ).toEqual([[questionId, ["in", "out"]]]);
  expect((await attendanceMailRows(suite.db))[0]!.status).toBe("cancelled");
});
it("a legacy partial pair decision reopens only the declined kind", async () => {
  const questionId = await question();
  const payload = pair();
  if (payload.action !== "request") throw new Error("fixture requires request");
  const value = await command({ ...payload, questionId });
  const result = await send(value);
  await run((tx) =>
    backend.approveCorrection(tx, {
      nodeId,
      correctionId: result.entryIds[0]!,
      approverPersonId: manager,
    }),
  );
  await run((tx) =>
    backend.declineCorrection(tx, {
      nodeId,
      correctionId: result.entryIds[1]!,
      actorPersonId: manager,
      origin,
    }),
  );
  expect(api).toHaveProperty("reconcileAttendanceResponses", expect.any(Function));
  await run((tx) => api.reconcileAttendanceResponses(tx, personId));
  expect(
    (await run((tx) => listPendingAttendanceQuestions(tx, personId))).map((q) => [
      q.id,
      q.missingKinds,
    ]),
  ).toEqual([[questionId, ["out"]]]);
  await intact();
});
it("a retired rota question stays retired after its answer is declined", async () => {
  const questionId = await question();
  const payload = pair();
  if (payload.action !== "request") throw new Error("fixture requires request");
  const value = await command({ ...payload, questionId });
  await send(value);
  await suite.db
    .update(attendanceQuestions)
    .set({ active: false, inactiveReason: "rota_superseded" })
    .where(eq(attendanceQuestions.id, questionId));
  await send(await command({ action: "decline", itemId: value.commandId }), manager);
  expect(await run((tx) => listPendingAttendanceQuestions(tx, personId))).toEqual([]);
  expect((await suite.db.select().from(attendanceQuestions))[0]).toMatchObject({
    active: false,
    inactiveReason: "rota_superseded",
  });
});
it("merged alias answers the canonical question once and replays with either spelling", async () => {
  const questionId = await question();
  const alias = await question(personId, "activity:alias");
  await run((tx) => mergeAttendanceQuestions(tx, questionId, alias));
  const payload = pair();
  if (payload.action !== "request") throw new Error("fixture requires request");
  const value = await command({ ...payload, questionId: alias });
  const result = await send(value);
  expect((await snapshot()).receipts[0]).toMatchObject({
    questionId,
    input: {
      ...payload,
      questionId,
      changes: payload.changes.map((c) => ({ ...c, at: c.at.replace("Z", ".000Z") })),
    },
  });
  if (value.action !== "request") throw new Error("fixture requires request");
  expect(await send({ ...value, questionId })).toEqual({ ...result, replayed: true });
  expect(await run((tx) => listPendingAttendanceQuestions(tx, personId))).toEqual([]);
});
it("a declined automatic-time change asks again while the original 480 still counts", async () => {
  const { questionId, automaticEntryId } = await automaticQuestion();
  const value = await command({
    action: "request",
    questionId,
    reason: "Worked later",
    changes: [
      { target: { entryId: automaticEntryId }, at: "2026-01-05T18:00:00Z", offsetMinutes: 0 },
    ],
  });
  const result = await send(value);
  await send(await command({ action: "decline", itemId: result.entryIds[0]! }), manager);
  expect(
    (await run((tx) => listPendingAttendanceQuestions(tx, personId))).map((q) => q.id),
  ).toEqual([questionId]);
  const record = await run((tx) =>
    backend.timeRecord(tx, { personId, period: { start: "2026-01-01", end: "2026-02-01" } }),
  );
  expect(record.sessions.map((s) => s.workedMinutes)).toEqual([480]);
});
it("a legal acknowledgment outside the response adapter resolves the automatic question", async () => {
  const { questionId, automaticEntryId } = await automaticQuestion();
  const id = await run((tx) =>
    backend.confirmAutomaticEntry(tx, {
      nodeId,
      entryId: automaticEntryId,
      workerPersonId: personId,
      origin,
    }),
  );
  expect(api).toHaveProperty("reconcileAttendanceResponses", expect.any(Function));
  await run((tx) => api.reconcileAttendanceResponses(tx, personId));
  expect(await run((tx) => listPendingAttendanceQuestions(tx, personId))).toEqual([]);
  expect(
    (await suite.db.select().from(attendanceQuestions)).find((q) => q.id === questionId)!
      .resolvedByEntryId,
  ).toBe(id);
});
it("question-anchor failure rolls back human rows, receipt and reminder cancellation", async () => {
  const questionId = await question();
  const payload = pair();
  if (payload.action !== "request") throw new Error("fixture requires request");
  const value = await command({ ...payload, questionId });
  const savedQuestion = await suite.db.select().from(attendanceQuestions);
  const savedMail = await attendanceMailRows(suite.db);
  const before = await snapshot();
  await suite.db.execute(
    sql`create trigger refuse_question_answer before update on attendance_questions when new.resolved_by_entry_id is not null begin select raise(abort, 'question answer fault'); end`,
  );
  try {
    await expect(send(value)).rejects.toMatchObject({
      message: "question answer fault",
      errcode: 1811,
    });
    expect(await snapshot()).toEqual(before);
    expect(await suite.db.select().from(attendanceQuestions)).toEqual(savedQuestion);
    expect(await attendanceMailRows(suite.db)).toEqual(savedMail);
  } finally {
    await suite.db.execute(sql`drop trigger refuse_question_answer`);
  }
});

it("a declined raw-library automatic-time request reopens a previously reconciled question", async () => {
  const { questionId, automaticEntryId } = await automaticQuestion();
  const request = await run((tx) =>
    backend.requestCorrection(tx, {
      nodeId,
      correctsEntryId: automaticEntryId,
      actorPersonId: personId,
      at: "2026-01-05T18:00:00Z",
      offsetMinutes: 0,
      reason: "Worked later",
      origin,
    }),
  );
  await run((tx) => api.reconcileAttendanceResponses(tx, personId));
  expect(await run((tx) => listPendingAttendanceQuestions(tx, personId))).toEqual([]);
  await run((tx) =>
    backend.declineCorrection(tx, {
      nodeId,
      correctionId: request,
      actorPersonId: manager,
      origin,
    }),
  );
  await run((tx) => api.reconcileAttendanceResponses(tx, personId));
  expect(
    (await run((tx) => listPendingAttendanceQuestions(tx, personId))).map((q) => q.id),
  ).toEqual([questionId]);
});
it("a request for one shift never resolves another question on the same day", async () => {
  const first = await question();
  const second = await question(personId, "rota:second");
  const payload = pair();
  if (payload.action !== "request") throw new Error("fixture requires request");
  await send(await command({ ...payload, questionId: first }));
  expect(
    (await run((tx) => listPendingAttendanceQuestions(tx, personId))).map((q) => [
      q.id,
      q.missingKinds,
    ]),
  ).toEqual([[second, ["in", "out"]]]);
});
it("a pending partial answer cannot submit the already supplied kind twice", async () => {
  const questionId = await question();
  const payload = pair();
  if (payload.action !== "request") throw new Error("fixture requires request");
  const value = await command({ ...payload, questionId, changes: [payload.changes[0]!] });
  await send(value);
  expect(
    (await run((tx) => listPendingAttendanceQuestions(tx, personId))).map((q) => q.missingKinds),
  ).toEqual([["out"]]);
  await refused(
    () => send({ ...value, commandId: newId(), expectedRevision: "old" }),
    "attendance.state_changed",
  );
  await refused(
    () => send({ ...value, commandId: newId(), expectedRevision: "" }),
    "attendance.state_changed",
  );
  const duplicate = { ...value, commandId: newId(), expectedRevision: await revision() };
  await refused(() => send(duplicate), "correction.invalid");
});

it("replay survives closing and reopening a persisted venue copy", async () => {
  const value = await command(pair());
  const result = await send(value);
  const folder = await mkdtemp(join(tmpdir(), "attendance-replay-"));
  try {
    await suite.db.archiveTo(join(folder, "venue.db"));
    const first = await openVenueDatabase(folder);
    try {
      expect(
        await withTransaction(first.venue, (tx) =>
          api.readAttendanceCommand(tx, {
            commandId: value.commandId,
            requestedByPersonId: personId,
          }),
        ),
      ).toEqual({ ...result, replayed: true });
    } finally {
      await first.close();
    }
    const reopened = await openVenueDatabase(folder);
    try {
      const before = reopened.venue.execute(sql`select * from time_entries order by id`).rows;
      expect(
        await withTransaction(reopened.venue, (tx) =>
          api.executeAttendanceCommand(tx, {
            nodeId,
            requestedByPersonId: personId,
            authorizedByPersonId: personId,
            origin,
            command: value,
            now,
          }),
        ),
      ).toEqual({ ...result, replayed: true });
      expect(reopened.venue.execute(sql`select * from time_entries order by id`).rows).toEqual(
        before,
      );
      expect(verifyChain(await readChain(reopened.venue, { nodeId }))).toEqual({
        ok: true,
      });
    } finally {
      await reopened.close();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
it("a till decision on another node keeps the selected manager and device origin", async () => {
  const { deviceId } = await seedDevice(suite.db, {});
  const capture = deviceOrigin(deviceId);
  const value = await command(pair());
  const requested = await send(value, personId, personId, capture);
  const earlierNode = nodeId;
  const decisionNode = await seedNode(suite.db);
  const result = await send(
    await command({ action: "approve", itemId: value.commandId }),
    personId,
    manager,
    capture,
    decisionNode,
  );
  const rows = (await snapshot()).entries
    .filter((e) => result.entryIds.includes(e.id))
    .sort((a, b) => a.sequenceNo - b.sequenceNo);
  expect(
    rows.map((e) => [
      e.nodeId,
      e.respondsToEntryId,
      e.recordedByPersonId,
      e.capturedBySource,
      e.capturedByDeviceId,
    ]),
  ).toEqual(requested.entryIds.map((id) => [decisionNode, id, manager, "device", deviceId]));
  expect(verifyChain(await readChain(suite.db, { nodeId: earlierNode }))).toEqual({
    ok: true,
  });
  expect(verifyChain(await readChain(suite.db, { nodeId: decisionNode }))).toEqual({
    ok: true,
  });
});
it("a decision whose second append fails leaves the whole pair pending", async () => {
  const value = await command(pair());
  await send(value);
  const decision = await command({ action: "approve", itemId: value.commandId });
  await suite.db.execute(
    sql`create trigger refuse_second_approval before insert on time_entries when new.missing_entry_kind = 'out' and new.correction_status = 'approved' begin select raise(abort, 'second approval fault'); end`,
  );
  try {
    const before = await snapshot();
    await expect(send(decision, personId, manager)).rejects.toMatchObject({
      message: "second approval fault",
      errcode: 1811,
    });
    expect(await snapshot()).toEqual(before);
  } finally {
    await suite.db.execute(sql`drop trigger refuse_second_approval`);
  }
  await intact();
});
it("a partially answered legacy pair refuses the old group but retains the remaining singleton", async () => {
  const value = await command(pair());
  const requested = await send(value);
  await run((tx) =>
    backend.declineCorrection(tx, {
      nodeId,
      correctionId: requested.entryIds[1]!,
      actorPersonId: manager,
      origin,
    }),
  );
  const obsolete = await command({ action: "approve", itemId: value.commandId });
  await refused(() => send(obsolete, personId, manager), "correction.not_pending");
  const remaining = await command({ action: "decline", itemId: requested.entryIds[0]! });
  const result = await send(remaining, personId, manager);
  expect(result.entryIds).toHaveLength(1);
  expect((await snapshot()).entries.find((e) => e.id === result.entryIds[0])).toMatchObject({
    respondsToEntryId: requested.entryIds[0],
    correctionStatus: "declined",
  });
  const saved = await snapshot();
  expect(await send(remaining, personId, manager)).toEqual({ ...result, replayed: true });
  expect(await snapshot()).toEqual(saved);
});
it("a worker dispute retains 480 minutes and both original and proposed times", async () => {
  const { automaticEntryId } = await automaticQuestion();
  const value = await command({
    action: "propose",
    personId,
    reason: "Manager's proposed end",
    changes: [
      { target: { entryId: automaticEntryId }, at: "2026-01-05T18:00:00Z", offsetMinutes: 0 },
    ],
  });
  const requested = await send(value, manager);
  const result = await send(
    await command({
      action: "disagree",
      itemId: requested.entryIds[0]!,
      reason: "I left at the recorded time",
    }),
  );
  const record = await run((tx) =>
    backend.timeRecord(tx, { personId, period: { start: "2026-01-01", end: "2026-02-01" } }),
  );
  expect(record.sessions.map((s) => s.workedMinutes)).toEqual([480]);
  expect(record.entries.find((e) => e.entry.entryId === automaticEntryId)).toMatchObject({
    entry: { eventAt: "2026-01-05T17:00:00.000Z" },
    effective: true,
  });
  expect(record.entries.find((e) => e.entry.entryId === result.entryIds[0])).toMatchObject({
    entry: { eventAt: "2026-01-05T18:00:00.000Z", correctionReason: "I left at the recorded time" },
    disputed: true,
  });
  await intact();
});

function clockEnd(at: string) {
  return run((tx) => backend.clockOut(tx, { nodeId, personId, at, offsetMinutes: 0, origin }));
}
function retime(entryId: string, at: string): AttendanceChange {
  return { target: { entryId }, at, offsetMinutes: 0 };
}
function managerDay() {
  return run((tx) => api.readAttendanceDay(tx, { personId, date: "2026-01-05", manager: true }));
}
function workDay(date = "2026-01-05") {
  return run((tx) => api.readAttendanceDay(tx, { personId, date }));
}
function dayEdit(
  changes: AttendanceChange[],
  reason: string,
  scope: { date?: string; replaces?: string } = {},
) {
  return command({ action: "propose", personId, date: "2026-01-05", ...scope, reason, changes });
}

it("exports an overnight dispute on the shift's work date until it is settled", async () => {
  const date = "2026-01-05";
  const end = "2026-01-06";
  const statuses = (period = { start: date, end }) =>
    run(
      async (tx) =>
        (await api.readTimeRecordWithDayStatuses(tx, { personId, period }, null)).dayStatuses,
    );
  await clock("2026-01-05T22:00:00Z");
  await clockEnd("2026-01-06T02:00:00Z");
  const out = (await readRecordedEntries(suite.db, { personId })).find(
    (entry) => entry.entryKind === "out",
  )!;
  expect(await statuses()).toEqual([{ personId, date, status: "pending" }]);
  const { approval } = await workDay(date);
  await run((tx) =>
    api.approveAttendanceDay(tx, {
      personId,
      date,
      digest: approval!.digest,
      actorPersonId: manager,
      nodeId,
      now,
      origin,
    }),
  );
  expect(await statuses()).toEqual([{ personId, date, status: "approved" }]);
  const proposal = await dayEdit(
    [
      retime(out.entryId, "2026-01-06T03:00:00Z"),
      { target: { missingKind: "break_start" }, at: "2026-01-06T02:15:00Z", offsetMinutes: 0 },
      { target: { missingKind: "break_end" }, at: "2026-01-06T02:30:00Z", offsetMinutes: 0 },
    ],
    "Stayed another hour",
  );
  await send(proposal, manager);
  await send(
    await command({
      action: "disagree",
      itemId: proposal.commandId,
      reason: "Clocked out correctly",
    }),
  );
  expect(await statuses()).toEqual([{ personId, date, status: "disputed" }]);
  const disputedDay = await workDay(date);
  expect(disputedDay.approval?.status).toBe("approved");
  expect(disputedDay.items).toContainEqual(expect.objectContaining({ status: "disputed" }));
  expect(await statuses({ start: end, end: "2026-01-07" })).toEqual([]);
  await send(await command({ action: "approve", itemId: proposal.commandId }), manager);
  expect(await statuses()).toEqual([{ personId, date, status: "approved" }]);
});

it("lists a dispute without a completed shift in worker order with completed days", async () => {
  const [disputedPerson, completedPerson] = [personId, other].sort() as [string, string];
  const date = "2026-01-05";
  await clock("2026-01-05T09:00:00Z", disputedPerson);
  await clock("2026-01-05T09:00:00Z", completedPerson);
  await run((tx) =>
    backend.clockOut(tx, {
      nodeId,
      personId: completedPerson,
      at: "2026-01-05T17:00:00Z",
      offsetMinutes: 0,
      origin,
    }),
  );
  const proposal = await command(
    {
      action: "propose",
      personId: disputedPerson,
      date,
      reason: "Forgot to clock out",
      changes: [{ target: { missingKind: "out" }, at: "2026-01-05T17:00:00Z", offsetMinutes: 0 }],
    },
    disputedPerson,
  );
  await send(proposal, manager);
  await send(
    await command(
      { action: "disagree", itemId: proposal.commandId, reason: "Still working" },
      disputedPerson,
    ),
    disputedPerson,
  );
  const { record, dayStatuses } = await run((tx) =>
    api.readTimeRecordWithDayStatuses(
      tx,
      {
        period: { start: date, end: "2026-01-06" },
      },
      null,
    ),
  );
  expect(record.sessions.map((shift) => shift.personId)).toEqual([completedPerson]);
  expect(dayStatuses).toEqual([
    { personId: disputedPerson, date, status: "disputed" },
    { personId: completedPerson, date, status: "pending" },
  ]);
});

it("lists a worker's disputed missing day before a later completed day", async () => {
  await clock("2026-01-06T09:00:00Z");
  await clockEnd("2026-01-06T17:00:00Z");
  const proposal = await command({
    action: "propose",
    personId,
    date: "2026-01-05",
    reason: "Worked the Monday too",
    changes: [
      { target: { missingKind: "in" }, at: "2026-01-05T09:00:00Z", offsetMinutes: 0 },
      { target: { missingKind: "out" }, at: "2026-01-05T17:00:00Z", offsetMinutes: 0 },
    ],
  });
  await send(proposal, manager);
  await send(await command({ action: "disagree", itemId: proposal.commandId, reason: "Day off" }));
  const { dayStatuses } = await run((tx) =>
    api.readTimeRecordWithDayStatuses(
      tx,
      { personId, period: { start: "2026-01-05", end: "2026-01-07" } },
      null,
    ),
  );
  expect(dayStatuses).toEqual([
    { personId, date: "2026-01-05", status: "disputed" },
    { personId, date: "2026-01-06", status: "pending" },
  ]);
});

it("marks a day disputed when the worker disagrees with a retimed finish outside the Hours answers", async () => {
  await clock("2026-01-05T09:00:00Z");
  await clockEnd("2026-01-05T17:00:00Z");
  const out = (await readRecordedEntries(suite.db, { personId })).find(
    (entry) => entry.entryKind === "out",
  )!;
  const correctionId = await run((tx) =>
    backend.proposeCorrection(tx, {
      nodeId,
      correctsEntryId: out.entryId,
      at: "2026-01-05T16:00:00Z",
      offsetMinutes: 0,
      reason: "Left an hour early",
      actorPersonId: manager,
      origin,
    }),
  );
  await run((tx) =>
    backend.disagreeCorrection(tx, {
      nodeId,
      correctionId,
      actorPersonId: personId,
      origin,
      reason: "I stayed until five",
    }),
  );
  const { dayStatuses } = await run((tx) =>
    api.readTimeRecordWithDayStatuses(
      tx,
      { personId, period: { start: "2026-01-05", end: "2026-01-06" } },
      null,
    ),
  );
  expect(dayStatuses).toEqual([{ personId, date: "2026-01-05", status: "disputed" }]);
});

it("does not label the morning of an overnight dispute as a second disputed day", async () => {
  await clock("2026-01-05T06:00:00Z");
  await clockEnd("2026-01-06T02:00:00Z");
  const out = (await readRecordedEntries(suite.db, { personId })).find(
    (entry) => entry.entryKind === "out",
  )!;
  const proposal = await command({
    action: "propose",
    personId,
    reason: "Stayed until three",
    changes: [retime(out.entryId, "2026-01-06T03:00:00Z")],
  });
  const { entryIds } = await send(proposal, manager);
  await send(await command({ action: "disagree", itemId: entryIds[0]!, reason: "Left at two" }));
  const statuses = (start: string, end: string) =>
    run(
      async (tx) =>
        (await api.readTimeRecordWithDayStatuses(tx, { personId, period: { start, end } }, null))
          .dayStatuses,
    );
  expect(await statuses("2026-01-05", "2026-01-06")).toEqual([
    { personId, date: "2026-01-05", status: "disputed" },
  ]);
  expect(await statuses("2026-01-06", "2026-01-07")).toEqual([]);
});

it.each([false, true])(
  "accepting one full-day edit uses the day the manager saw (later shift: %s)",
  async (laterShift) => {
    const { automaticEntryId } = await automaticQuestion();
    const start = (await readRecordedEntries(suite.db, { personId })).find(
      (entry) => entry.entryKind === "in",
    )!;
    const edit = await dayEdit(
      [
        retime(start.entryId, "2026-01-05T08:00:00Z"),
        retime(automaticEntryId, "2026-01-05T18:00:00Z"),
      ],
      "Correct both clocked times",
    );
    await send(edit, manager);
    const inbox = await run((tx) => api.readAttendanceInbox(tx, personId));
    expect(
      inbox.prompts.filter((prompt) => prompt.kind === "proposal").map((prompt) => prompt.itemId),
    ).toEqual([edit.commandId]);
    if (laterShift) {
      await clock("2026-01-05T19:00:00Z");
      await clockEnd("2026-01-05T20:00:00Z");
    }
    await send(await command({ action: "accept", itemId: edit.commandId }));
    const day = await workDay();
    expect(day.record.sessions.map((session) => session.workedMinutes)).toEqual(
      laterShift ? [600, 60] : [600],
    );
    expect(day.approval?.status).toBe(laterShift ? "pending" : "approved");
    await intact();
  },
);
it("asks once when the same manager corrects a waiting finish and keeps both reasons", async () => {
  await clock("2026-01-05T09:00:00Z");
  await clockEnd("2026-01-05T17:00:00Z");
  const end = (await readRecordedEntries(suite.db, { personId })).find(
    (entry) => entry.entryKind === "out",
  )!;
  const first = await dayEdit([retime(end.entryId, "2026-01-05T17:30:00Z")], "Stock count");
  await send(first, manager);
  const second = await dayEdit([retime(end.entryId, "2026-01-05T18:00:00Z")], "Checked finish", {
    replaces: first.commandId,
  });
  const answer = await command({ action: "accept", itemId: first.commandId });
  const result = await send(second, manager);
  await refused(() => send(answer), "correction.not_pending");
  expect(await send(second, manager)).toEqual({ ...result, replayed: true });
  const inbox = await run((tx) => api.readAttendanceInbox(tx, personId));
  expect(inbox.prompts.map((prompt) => prompt.itemId)).toEqual([second.commandId]);
  const day = await workDay();
  expect(day.items.find((item) => item.id === first.commandId)).toMatchObject({
    status: "overtaken",
    replaced: true,
    reason: "Stock count",
  });
  expect(day.items.find((item) => item.id === second.commandId)).toMatchObject({
    status: "waiting-worker",
    reason: "Checked finish",
  });
  await send(await command({ action: "accept", itemId: second.commandId }));
  expect((await workDay()).record.sessions.map((session) => session.workedMinutes)).toEqual([540]);
  await intact();
});

it.each(["accept", "disagree"] as const)("keeps the worker’s earlier %s answer", async (action) => {
  const { automaticEntryId } = await automaticQuestion();
  const first = await dayEdit([retime(automaticEntryId, "2026-01-05T17:30:00Z")], "Stock count");
  await send(first, manager);
  const second = await dayEdit([retime(automaticEntryId, "2026-01-05T18:00:00Z")], "Checked", {
    replaces: first.commandId,
  });
  const itemId = first.commandId;
  const response =
    action === "accept" ? { action, itemId } : { action, itemId, reason: "Left earlier" };
  await send(await command(response));
  await refused(() => send(second, manager), "attendance.state_changed");
});

it("replacing a request and then a dispute keeps both histories and can settle on the worker's request", async () => {
  const { questionId, automaticEntryId } = await automaticQuestion();
  const request = await send(
    await command({
      action: "request",
      questionId,
      reason: "I left at six",
      changes: [retime(automaticEntryId, "2026-01-05T18:00:00Z")],
    }),
  );
  await setBuiltInRoleForTest(suite.db, other, "manager");
  let replaces = request.entryIds[0]!;
  for (const [time, reason] of [
    ["18:30", "First edit"],
    ["19:00", "Second edit"],
  ]) {
    const changes = [retime(automaticEntryId, `2026-01-05T${time}:00Z`)];
    const edit = await dayEdit(changes, reason!, { replaces });
    await send(edit, manager);
    const inbox = await run((tx) => api.readAttendanceInbox(tx, personId));
    expect(inbox.prompts.map((prompt) => prompt.itemId)).toEqual([edit.commandId]);
    const approve = await command({ action: "approve", itemId: edit.commandId });
    await refused(() => send(approve, manager), "correction.not_pending");
    await refused(
      async () => send(await command({ action: "approve", itemId: replaces }), manager),
      "correction.not_pending",
    );
    await refused(
      async () => send(await dayEdit(changes, reason!, { replaces: edit.commandId }), other),
      "correction.not_pending",
    );
    const disagree = await command({
      action: "disagree",
      itemId: edit.commandId,
      reason: "Six was right",
    });
    await send(disagree);
    replaces = edit.commandId;
    const queue = await run((tx) => api.readAttendanceManagerQueue(tx));
    expect(queue.items.map(({ id, status }) => [id, status])).toEqual([[replaces, "disputed"]]);
  }
  const settle = await command({ action: "approve", itemId: replaces });
  const result = await send(settle, manager);
  expect(await send(settle, manager)).toEqual({ ...result, replayed: true });
  const day = await workDay();
  expect(day.record.sessions.map((session) => session.endedAt)).toEqual([
    "2026-01-05T18:00:00.000Z",
  ]);
  expect(
    day.record.entries
      .filter(({ entry }) => entry.correctionStatus === "disputed")
      .map(({ entry }) => entry.correctionReason),
  ).toEqual(["Six was right", "Six was right"]);
  expect(day.approval?.status).toBe("approved");
  expect(await run((tx) => api.readAttendanceManagerQueue(tx))).toEqual({
    items: [],
    finishedDays: [],
  });
  await intact();
});

it.each([false, true])(
  "taking the worker's clocked or last accepted time settles a dispute (earlier accepted edit: %s)",
  async (earlierEdit) => {
    await clock("2026-01-05T09:00:00Z");
    await clockEnd("2026-01-05T17:00:00Z");
    const end = (await readRecordedEntries(suite.db, { personId })).find(
      (entry) => entry.entryKind === "out",
    )!;
    let target = end.entryId;
    if (earlierEdit) {
      const first = await dayEdit([retime(target, "2026-01-05T17:30:00Z")], "Earlier edit");
      await send(first, manager);
      const accepted = await send(await command({ action: "accept", itemId: first.commandId }));
      target = accepted.entryIds[0]!;
    }
    const edit = await dayEdit(
      [retime(target, "2026-01-05T18:00:00Z")],
      "Thought the worker stayed",
    );
    await send(edit, manager);
    await send(
      await command({
        action: "disagree",
        itemId: edit.commandId,
        reason: "I clocked out correctly",
      }),
    );
    const decision = await command({ action: "approve", itemId: edit.commandId });
    await send(decision, manager);
    const day = await workDay();
    expect(day.record.entries.find(({ entry }) => entry.entryId === end.entryId)).toMatchObject({
      entry: { eventAt: "2026-01-05T17:00:00.000Z" },
      effective: !earlierEdit,
    });
    expect(day.record.sessions.map((session) => session.endedAt)).toEqual([
      earlierEdit ? "2026-01-05T17:30:00.000Z" : "2026-01-05T17:00:00.000Z",
    ]);
    expect(day.approval?.status).toBe("approved");
    expect(await run((tx) => api.readAttendanceManagerQueue(tx))).toEqual({
      items: [],
      finishedDays: [],
    });
    await intact();
  },
);

it.each(["worker request", "manager edit"] as const)(
  "applying a %s after a frozen period updates the day without changing the closure",
  async (kind) => {
    const { questionId, automaticEntryId } = await automaticQuestion();
    const frozen = await run((tx) =>
      api.closePayPeriod(tx, {
        paidBreakPolicy: null,
        nodeId,
        period: { start: "2026-01-01", end: "2026-02-01" },
        clock: { timeZone: "UTC", dayCutover: "04:00", cutoverChanges: [] },
        now: "2026-02-01T04:00:00Z",
        origin,
      }),
    );
    const stored = await suite.db.select().from(api.payPeriodClosures);
    expect(frozen.snapshot.sessions.map((s) => s.workedMinutes)).toEqual([480]);
    expect(
      (await run((tx) => listPendingAttendanceQuestions(tx, personId))).map((q) => q.id),
    ).toEqual([questionId]);
    const changes = [retime(automaticEntryId, "2026-01-05T18:00:00Z")];
    if (kind === "worker request") {
      const request = await send(
        await command({ action: "request", questionId, reason: "Worked another hour", changes }),
      );
      await send(
        await command({ action: "approve", itemId: request.entryIds[0]! }),
        personId,
        manager,
      );
    } else {
      const edit = await dayEdit(changes, "Worked another hour");
      await send(edit, manager);
      await send(await command({ action: "accept", itemId: edit.commandId }));
    }
    const record = await run((tx) =>
      backend.timeRecord(tx, { personId, period: { start: "2026-01-01", end: "2026-02-01" } }),
    );
    expect(record.sessions.map((s) => s.workedMinutes)).toEqual([540]);
    expect(record.closedPeriodImpacts).toEqual([
      {
        closureId: frozen.id,
        personId,
        beforeWorkedMinutes: 480,
        afterWorkedMinutes: 540,
        deltaWorkedMinutes: 60,
      },
    ]);
    expect(await suite.db.select().from(api.payPeriodClosures)).toEqual(stored);
    expect((await workDay()).approval?.status).toBe("approved");
    await intact();
  },
);

it("self-approval follows workforce.self_approve, not the Admin name", async () => {
  await setBuiltInRoleForTest(suite.db, personId, "manager");
  const value = await command(pair());
  await send(value);
  const decision = await command({ action: "approve", itemId: value.commandId });
  await refused(() => send(decision), "correction.not_permitted");
  suite.db.run(
    sql`update roles set permissions = '["workforce.correct","workforce.self_approve"]' where built_in_key = 'manager'`,
  );
  suite.db.run(
    sql`update roles set permissions = '["workforce.self_approve"]' where built_in_key = 'manager'`,
  );
  try {
    await refused(() => send(decision), "correction.not_permitted");
  } finally {
    suite.db.run(
      sql`update roles set permissions = '["workforce.correct","workforce.self_approve"]' where built_in_key = 'manager'`,
    );
  }
  try {
    const result = await send(decision);
    expect(
      (await snapshot()).entries
        .filter((e) => result.entryIds.includes(e.id))
        .map((e) => [e.selfApproved, e.recordedByPersonId]),
    ).toEqual([
      [true, personId],
      [true, personId],
    ]);
    await intact();
  } finally {
    suite.db.run(
      sql`update roles set permissions = '["workforce.correct"]' where built_in_key = 'manager'`,
    );
  }
});

beforeEach(async () => {
  attendanceDayId = await seedAttendanceDay(suite.db, {
    businessDay: "2026-01-05",
    startAt: "2026-01-05T04:00:00.000Z",
    endAt: "2026-01-06T04:00:00.000Z",
  });
});

it("an edit cannot replace a worker request without answering its requested time", async () => {
  const { questionId, automaticEntryId } = await automaticQuestion();
  const request = await send(
    await command({
      action: "request",
      questionId,
      reason: "I left at six",
      changes: [retime(automaticEntryId, "2026-01-05T18:00:00Z")],
    }),
  );
  const start = (await readRecordedEntries(suite.db, { personId })).find(
    (entry) => entry.entryKind === "in",
  )!;
  const edit = await dayEdit([retime(start.entryId, "2026-01-05T09:30:00Z")], "A different start", {
    replaces: request.entryIds[0]!,
  });
  await refused(() => send(edit, manager), "correction.invalid");
  const reply = await dayEdit([retime(automaticEntryId, "2026-01-05T17:30:00Z")], "Checked", {
    replaces: request.entryIds[0]!,
  });
  await send(reply, manager);
  await refused(
    async () =>
      send(
        await dayEdit([retime(start.entryId, "2026-01-05T09:30:00Z")], "Moved start", {
          replaces: reply.commandId,
        }),
        manager,
      ),
    "correction.invalid",
  );
});

it.each([false, true])(
  "a worker can keep their day when disputing an added break (approved request: %s)",
  async (approvedRequest) => {
    if (approvedRequest) {
      const request = await command(pair());
      await send(request);
      await send(await command({ action: "approve", itemId: request.commandId }), manager);
    } else await automaticQuestion();
    const edit = await dayEdit(
      [
        { target: { missingKind: "break_start" }, at: "2026-01-05T12:00:00Z", offsetMinutes: 0 },
        { target: { missingKind: "break_end" }, at: "2026-01-05T13:00:00Z", offsetMinutes: 0 },
      ],
      "Thought there was a break",
    );
    await send(edit, manager);
    await send(
      await command({ action: "disagree", itemId: edit.commandId, reason: "I worked through" }),
    );
    await send(await command({ action: "approve", itemId: edit.commandId }), manager);
    const day = await workDay();
    expect(day.record.sessions.map((shift) => shift.workedMinutes)).toEqual([480]);
    expect(day.approval?.status).toBe("approved");
    expect(day.items.find((item) => item.id === edit.commandId)?.status).toBe("settled");
    const settled = (await managerDay()).items.find((item) => item.id === edit.commandId);
    expect(settled?.decidedBy).toBe("Manager");
    expect(settled?.decidedTimes?.map(({ kind, at }) => [kind, Date.parse(at)])).toEqual([
      ["in", Date.parse("2026-01-05T09:00:00Z")],
      ["out", Date.parse("2026-01-05T17:00:00Z")],
    ]);
  },
);

it.each(["new shift on another date", "clock-out two days later"] as const)(
  "refuses a day edit with %s",
  async (kind) => {
    const { automaticEntryId } = await automaticQuestion();
    const changes =
      kind === "new shift on another date"
        ? [
            {
              target: { missingKind: "in" as const },
              at: "2026-01-09T09:00:00Z",
              offsetMinutes: 0,
            },
            {
              target: { missingKind: "out" as const },
              at: "2026-01-09T17:00:00Z",
              offsetMinutes: 0,
            },
          ]
        : [retime(automaticEntryId, "2026-01-07T02:00:00Z")];
    const edit = await dayEdit(changes, "Change another date");
    await refused(() => send(edit, manager), "correction.invalid");
  },
);

it.each(["target", "replaced dispute"] as const)(
  "keeps the %s inside the selected day",
  async (kind) => {
    const { automaticEntryId } = await automaticQuestion();
    const earlier = await dayEdit(
      [retime(automaticEntryId, "2026-01-05T18:00:00Z")],
      "Worked to six",
    );
    await send(earlier, manager);
    await send(
      await command({
        action: "disagree",
        itemId: earlier.commandId,
        reason: "Use the clocked time",
      }),
    );
    await clock("2026-01-06T09:00:00Z");
    await clockEnd("2026-01-06T17:00:00Z");
    const later = (await readRecordedEntries(suite.db, { personId })).find(
      (entry) => entry.eventAt === "2026-01-06T17:00:00.000Z",
    )!;
    const change =
      kind === "target"
        ? retime(automaticEntryId, "2026-01-05T18:30:00Z")
        : retime(later.entryId, "2026-01-06T18:30:00Z");
    const edit = await dayEdit([change], "Change only this day", {
      date: "2026-01-06",
      ...(kind === "replaced dispute" && { replaces: earlier.commandId }),
    });
    await refused(
      () => send(edit, manager),
      kind === "target" ? "correction.invalid" : "correction.not_pending",
    );
  },
);

it.each([false, true])(
  "keeps the shift’s start date when an overnight end is corrected (missing: %s)",
  async (missing) => {
    await clock("2026-01-05T22:00:00Z");
    if (!missing) await clockEnd("2026-01-06T02:00:00Z");
    const end = (await readRecordedEntries(suite.db, { personId })).find(
      (entry) => entry.entryKind === "out",
    );
    const request = await send(
      await command({
        action: "request",
        questionId: null,
        reason: "Stayed an hour",
        changes: [
          {
            target: end ? { entryId: end.entryId } : { missingKind: "out" },
            at: "2026-01-06T03:00:00Z",
            offsetMinutes: 0,
          },
        ],
      }),
    );
    const queue = await run((tx) => api.readAttendanceManagerQueue(tx));
    expect(queue.items[0]?.date).toBe("2026-01-05");
    await send(await command({ action: "approve", itemId: request.entryIds[0]! }), manager);
    const day = await workDay();
    expect(day.items[0]?.date).toBe("2026-01-05");
    expect(day.approval?.status).toBe("approved");
  },
);

it("applying an overnight start-time request does not approve a different work date", async () => {
  await clock("2026-01-05T22:00:00Z");
  await clockEnd("2026-01-06T02:00:00Z");
  await clock("2026-01-06T09:00:00Z");
  await clockEnd("2026-01-06T17:00:00Z");
  const first = (await readRecordedEntries(suite.db, { personId })).find(
    (entry) => entry.eventAt === "2026-01-05T22:00:00.000Z",
  )!;
  const result = await send(
    await command({
      action: "request",
      questionId: null,
      reason: "Started at midnight",
      changes: [retime(first.entryId, "2026-01-06T00:00:00Z")],
    }),
  );
  await send(await command({ action: "approve", itemId: result.entryIds[0]! }), manager);
  const day = await workDay("2026-01-06");
  expect(day.record.sessions.map((shift) => shift.workedMinutes)).toEqual([120, 480]);
  expect(day.approval?.status).toBe("pending");
});

it.each([
  ["a request whose reason is over 500 characters", "reason"],
  ["a disagreement with a blank reason", "reason"],
  ["a day edit for a date that does not exist", "date"],
  ["a replacement edit that names no date", "date"],
  ["a confirmation of an unknown question", "question_missing"],
] as const)("refuses %s as invalid", async (kind, reason) => {
  const changes = (pair() as Extract<AttendanceCommandPayload, { action: "request" }>).changes;
  const payload: AttendanceCommandPayload =
    kind === "a request whose reason is over 500 characters"
      ? { action: "request", questionId: null, reason: "x".repeat(501), changes }
      : kind === "a disagreement with a blank reason"
        ? { action: "disagree", itemId: newId(), reason: "   " }
        : kind === "a day edit for a date that does not exist"
          ? { action: "propose", personId, date: "2026-02-30", reason: "Check", changes }
          : kind === "a replacement edit that names no date"
            ? { action: "propose", personId, replaces: newId(), reason: "Check", changes }
            : { action: "confirm", questionId: newId() };
  const requester = payload.action === "propose" ? manager : personId;
  const before = await snapshot();
  await expect(send(await command(payload), requester)).rejects.toMatchObject({
    code: "correction.invalid",
    params: { reason },
  });
  expect(await snapshot()).toEqual(before);
});
it("refuses a decision on an item that does not exist", async () => {
  await send(await command(pair()));
  const missing = newId();
  const before = await snapshot();
  await expect(
    send(await command({ action: "approve", itemId: missing }), personId, manager),
  ).rejects.toMatchObject({ code: "correction.target_not_found", params: { entryId: missing } });
  expect(await snapshot()).toEqual(before);
});
it("refuses a proposal whose requester is not the authorizing manager", async () => {
  const payload = { ...pair(), action: "propose", personId } as AttendanceCommandPayload;
  await refused(
    async () => send(await command(payload), other, manager),
    "correction.not_permitted",
  );
});
it("refuses a manager proposal approved on the worker's request or without a worker version", async () => {
  const payload = { ...pair(), action: "propose", personId } as AttendanceCommandPayload;
  const proposal = await command(payload);
  await send(proposal, manager);
  const approve = await command({ action: "approve", itemId: proposal.commandId });
  await refused(() => send(approve, personId, manager), "correction.not_permitted");
  await refused(() => send(approve, manager), "correction.not_pending");
});
it("refuses a worker accepting their own request before checking the revision", async () => {
  const value = await command(pair());
  await send(value);
  const accept = await command({ action: "accept", itemId: value.commandId });
  await clock("2026-01-06T09:00:00Z");
  await refused(() => send(accept), "correction.not_permitted");
});
it("refuses an answer to a retired question", async () => {
  const questionId = await question();
  await suite.db
    .update(attendanceQuestions)
    .set({ active: false, inactiveReason: "rota_superseded" })
    .where(eq(attendanceQuestions.id, questionId));
  const payload = { ...pair(), questionId } as AttendanceCommandPayload;
  const before = await snapshot();
  await expect(send(await command(payload))).rejects.toMatchObject({
    code: "attendance.not_pending",
    params: { entryId: questionId },
  });
  expect(await snapshot()).toEqual(before);
});
it("refuses to confirm a missing-times question", async () => {
  const questionId = await question();
  const before = await snapshot();
  await expect(send(await command({ action: "confirm", questionId }))).rejects.toMatchObject({
    code: "correction.invalid",
    params: { reason: "not_automatic" },
  });
  expect(await snapshot()).toEqual(before);
});
it("refuses an answer to an automatic question that changes a different time", async () => {
  const { questionId } = await automaticQuestion();
  const start = (await readRecordedEntries(suite.db, { personId })).find(
    (entry) => entry.entryKind === "in",
  )!;
  const value = await command({
    action: "request",
    questionId,
    reason: "Started earlier",
    changes: [retime(start.entryId, "2026-01-05T08:00:00Z")],
  });
  const before = await snapshot();
  await expect(send(value)).rejects.toMatchObject({
    code: "correction.invalid",
    params: { reason: "question_target" },
  });
  expect(await snapshot()).toEqual(before);
});

const tillUseAt = "2026-01-05T16:52:00.000Z";
async function tillUseDay() {
  await clock("2026-01-05T17:30:00Z");
  await clockEnd("2026-01-05T21:00:00Z");
  const [clockIn] = await readRecordedEntries(suite.db, { personId });
  const key = "activity:2026-01-05:after:start";
  const questionId = await run((tx) =>
    upsertAttendanceQuestion(
      tx,
      {
        personId,
        day: {
          businessDay: "2026-01-05",
          startAt: "2026-01-05T04:00:00.000Z",
          endAt: "2026-01-06T04:00:00.000Z",
        },
        shiftKey: key,
        kind: "missing-times",
        missingKinds: ["in", "out"],
        openEntryId: null,
        automaticEntryId: null,
        evidenceKeys: [`order:staff:r1:first:${tillUseAt}`, `order:staff:r1:latest:${tillUseAt}`],
      },
      now,
      attendanceDayId,
    ),
  );
  return { questionId, clockIn: clockIn!.entryId };
}
const wholeDayRequest = (questionId: string, changes: AttendanceChange[]) =>
  command({ action: "request", questionId, date: "2026-01-05", reason: "Forgot", changes });
const resolvedBy = async (questionId: string) =>
  (
    await suite.db.select().from(attendanceQuestions).where(eq(attendanceQuestions.id, questionId))
  )[0]!.resolvedByEntryId;

it("a whole-day request from a till-use question may change the day's clock-in and answers it while it waits", async () => {
  const { questionId, clockIn } = await tillUseDay();
  const result = await send(
    await wholeDayRequest(questionId, [retime(clockIn, "2026-01-05T16:45:00Z")]),
  );
  expect(await resolvedBy(questionId)).toBe(result.entryIds[0]);
  expect(await run((tx) => listPendingAttendanceQuestions(tx, personId))).toEqual([]);
});
it("a till-use question answered by a whole-day request is open again when the manager declines it", async () => {
  const { questionId, clockIn } = await tillUseDay();
  const value = await wholeDayRequest(questionId, [retime(clockIn, "2026-01-05T16:45:00Z")]);
  await send(value);
  await send(await command({ action: "decline", itemId: value.commandId }), manager);
  expect(await resolvedBy(questionId)).toBeNull();
  expect(
    (await run((tx) => listPendingAttendanceQuestions(tx, personId))).map((q) => q.id),
  ).toEqual([questionId]);
});
it("a till-use question stays answered once its whole-day request is approved, even when the new times miss the till use", async () => {
  const { questionId, clockIn } = await tillUseDay();
  const value = await wholeDayRequest(questionId, [retime(clockIn, "2026-01-05T17:00:00Z")]);
  const result = await send(value);
  await send(await command({ action: "approve", itemId: value.commandId }), manager);
  expect(await resolvedBy(questionId)).toBe(result.entryIds[0]);
  expect(await run((tx) => listPendingAttendanceQuestions(tx, personId))).toEqual([]);
});
it("a whole-day request adding a separate shift answers a till-use question", async () => {
  const { questionId } = await tillUseDay();
  const result = await send(
    await wholeDayRequest(questionId, [
      { target: { missingKind: "in" }, at: "2026-01-05T16:30:00Z", offsetMinutes: 0 },
      { target: { missingKind: "out" }, at: "2026-01-05T17:00:00Z", offsetMinutes: 0 },
    ]),
  );
  expect(result.entryIds).toHaveLength(2);
  expect(await resolvedBy(questionId)).not.toBeNull();
});
it("a whole-day request from a till-use question still cannot change another day's time", async () => {
  const { questionId } = await tillUseDay();
  await clock("2026-01-06T09:00:00Z");
  const later = (await readRecordedEntries(suite.db, { personId })).at(-1)!;
  const before = await snapshot();
  await expect(
    send(await wholeDayRequest(questionId, [retime(later.entryId, "2026-01-06T08:00:00Z")])),
  ).rejects.toMatchObject({ code: "correction.invalid", params: { reason: "target_scope" } });
  expect(await snapshot()).toEqual(before);
});
it("a whole-day request with the shift's clock-in and clock-out answers a rota question, which is open again when the manager declines it", async () => {
  const questionId = await question();
  const value = await wholeDayRequest(questionId, [
    { target: { missingKind: "in" }, at: "2026-01-05T17:00:00Z", offsetMinutes: 0 },
    { target: { missingKind: "out" }, at: "2026-01-05T23:30:00Z", offsetMinutes: 0 },
  ]);
  const result = await send(value);
  expect(result.entryIds).toHaveLength(2);
  expect(await resolvedBy(questionId)).toBe(result.entryIds[0]);
  expect(await run((tx) => listPendingAttendanceQuestions(tx, personId))).toEqual([]);
  await send(await command({ action: "decline", itemId: value.commandId }), manager);
  expect(await resolvedBy(questionId)).toBeNull();
  expect(
    (await run((tx) => listPendingAttendanceQuestions(tx, personId))).map((q) => q.id),
  ).toEqual([questionId]);
});
it("keeps a till-use card on its own date even with a night shift pair", async () => {
  const { questionId } = await tillUseDay();
  const value = await wholeDayRequest(questionId, [
    { target: { missingKind: "in" }, at: "2026-01-04T22:50:00Z", offsetMinutes: 60 },
    { target: { missingKind: "out" }, at: "2026-01-05T02:00:00Z", offsetMinutes: 60 },
  ]);
  await expect(send(value)).rejects.toMatchObject({
    code: "correction.invalid",
    params: { reason: "target_scope" },
  });
});

it.each([
  ["2026-01-05T22:50:00.000Z", false, 190],
  ["2026-01-05T22:50:00.000Z", true, 190],
  ["2026-01-05T04:00:00.000Z", false, 1320],
  ["2026-01-05T22:50:00.000Z", false, "change"],
] as const)(
  "keeps the previous evening arrival %s on its own day (finish pending %s, result %s)",
  async (at, pending, minutes) => {
    const startsAt = "2026-01-05T23:30:00.000Z";
    const endsAt = "2026-01-06T02:00:00.000Z";
    const shift = await insertDraftShift(suite.db, {
      personId,
      startsAt,
      endsAt,
      startsOffsetMinutes: 60,
      endsOffsetMinutes: 60,
    });
    const questionId = await question(personId, `rota:${shift}`);
    const finish = { target: { missingKind: "out" as const }, at: endsAt, offsetMinutes: 60 };
    const request = (arrival: string) =>
      command({
        action: "request",
        questionId,
        date: "2026-01-06",
        reason: "Started early",
        changes: [
          { target: { missingKind: "in" }, at: arrival, offsetMinutes: 60 },
          ...(pending ? [] : [finish]),
        ],
      });
    const prior = pending
      ? await send(
          await command({ action: "request", questionId, reason: "Forgot", changes: [finish] }),
        )
      : undefined;
    await expect(send(await request("2026-01-05T03:59:00Z"))).rejects.toMatchObject({
      code: "correction.invalid",
      params: { reason: "target_scope" },
    });
    const value = await request(at);
    await send(value);
    if (minutes === "change") {
      const scope = { date: "2026-01-06", replaces: value.commandId };
      const propose = (arrival: string) =>
        dayEdit(
          [
            { target: { missingKind: "in" }, at: arrival, offsetMinutes: 60 },
            { ...finish, at: "2026-01-06T02:30:00.000Z" },
          ],
          "Later finish",
          scope,
        );
      await expect(send(await propose("2026-01-05T22:49:00.000Z"), manager)).rejects.toMatchObject({
        code: "correction.invalid",
        params: { reason: "target_scope" },
      });
      const edit = await propose(at.replace(".000Z", "Z"));
      expect((await send(edit, manager)).entryIds).toHaveLength(2);
      await send(await command({ action: "accept", itemId: edit.commandId }));
      const day = await workDay();
      expect(day.record.sessions.map((s) => s.workedMinutes)).toEqual([220]);
      expect(day.approval?.status).toBe("pending");
      return;
    }
    const requests = await readRecordedEntries(suite.db, { personId });
    expect(requests).toHaveLength(2);
    await send(await command({ action: "approve", itemId: value.commandId }), manager);
    expect(
      (await suite.db.select().from(timeEntries)).filter((e) => e.entryKind === "day_approval"),
    ).toEqual([]);
    if (prior)
      await send(await command({ action: "approve", itemId: prior.entryIds[0]! }), manager);
    const day = await workDay();
    expect(day.record.sessions.map((s) => s.workedMinutes)).toEqual([minutes]);
    expect(day.record.entries.filter((row) => row.effective)).toHaveLength(2);
    expect(day.items.map((item) => item.id)).toContain(value.commandId);
    expect(await workDay("2026-01-06")).toMatchObject({ items: [], record: { entries: [] } });
    expect(day.approval?.status).toBe(pending ? "approved" : "pending");
    const history = await readRecordedEntries(suite.db, { personId });
    expect(history).toEqual(expect.arrayContaining(requests));
  },
);

it("accepts the rota shift's local start date for the whole day and approves both night times", async () => {
  const startsAt = "2026-01-05T23:30:00.000Z";
  const endsAt = "2026-01-06T02:00:00.000Z";
  const shift = await insertDraftShift(suite.db, {
    personId,
    startsAt,
    endsAt,
    startsOffsetMinutes: 60,
    endsOffsetMinutes: 60,
  });
  const questionId = await question(personId, `rota:${shift}`);
  const changes = [
    { target: { missingKind: "in" as const }, at: startsAt, offsetMinutes: 60 },
    { target: { missingKind: "out" as const }, at: endsAt, offsetMinutes: 60 },
  ];
  const request = (date: string, times = changes) =>
    command({ action: "request", questionId, date, reason: "Worked overnight", changes: times });
  await expect(
    send(
      await request("2026-01-04", [
        { target: { missingKind: "in" }, at: "2026-01-04T08:00:00Z", offsetMinutes: 60 },
        { target: { missingKind: "out" }, at: "2026-01-04T12:00:00Z", offsetMinutes: 60 },
      ]),
    ),
  ).rejects.toMatchObject({
    code: "correction.invalid",
    params: { reason: "target_scope" },
  });
  await expect(
    send(
      await request("2026-01-06", [
        { ...changes[0]!, at: "2026-01-05T22:50:00Z" },
        changes[1]!,
        { ...changes[0]!, at: "2026-01-06T11:00:00Z" },
        { ...changes[1]!, at: "2026-01-06T14:00:00Z" },
      ]),
    ),
  ).rejects.toMatchObject({ code: "correction.invalid", params: { reason: "target_scope" } });
  const value = await request("2026-01-06");
  const result = await send(value);
  expect(await resolvedBy(questionId)).toBe(result.entryIds[0]);
  await send(await command({ action: "approve", itemId: value.commandId }), manager);
  const day = await workDay("2026-01-06");
  expect(day.record.sessions.map((s) => s.workedMinutes)).toEqual([150]);
});

it.each([true, false])(
  "approves the missing dinner clock-out with the start pending (also correct lunch %s)",
  async (editLunch) => {
    await clock("2026-01-05T12:00:00Z");
    await clockEnd("2026-01-05T15:00:00Z");
    const [lunch] = await readRecordedEntries(suite.db, { personId });
    const questionId = await question();
    const start = await send(
      await command({
        action: "request",
        questionId,
        reason: "Forgot",
        changes: [{ target: { missingKind: "in" }, at: "2026-01-05T17:00:00Z", offsetMinutes: 0 }],
      }),
    );
    const value = await wholeDayRequest(questionId, [
      ...(editLunch ? [retime(lunch!.entryId, "2026-01-05T12:05:00Z")] : []),
      { target: { missingKind: "out" }, at: "2026-01-05T23:30:00Z", offsetMinutes: 0 },
    ]);
    await send(value);
    const entries = await suite.db.select().from(timeEntries);
    expect(entries.flatMap((e) => e.missingEntryKind ?? []).sort()).toEqual(["in", "out"]);
    expect(await run((tx) => listPendingAttendanceQuestions(tx, personId))).toEqual([]);
    await send(await command({ action: "approve", itemId: start.entryIds[0]! }), manager);
    await send(await command({ action: "approve", itemId: value.commandId }), manager);
    const day = await workDay();
    expect(day.record.sessions.map((s) => s.workedMinutes)).toEqual([editLunch ? 175 : 180, 390]);
  },
);

it("the clock-out alone answers a rota question whose clock-in request already waits, leaving one clock-in request", async () => {
  const questionId = await question();
  const ask = (missingKind: "in" | "out", at: string) =>
    command({
      action: "request",
      questionId,
      reason: "Forgot",
      changes: [{ target: { missingKind }, at, offsetMinutes: 0 }],
    });
  await send(await ask("in", "2026-01-05T17:00:00Z"));
  expect(
    (await run((tx) => listPendingAttendanceQuestions(tx, personId))).map((q) => q.missingKinds),
  ).toEqual([["out"]]);
  await send(await ask("out", "2026-01-05T23:30:00Z"));
  expect(await run((tx) => listPendingAttendanceQuestions(tx, personId))).toEqual([]);
  const entries = await suite.db.select().from(timeEntries);
  expect(entries.map(({ missingEntryKind }) => missingEntryKind).sort()).toEqual(["in", "out"]);
});

it("keeps the clocked finish instead of either proposal and exports the disagreement", async () => {
  const { questionId, automaticEntryId } = await automaticQuestion();
  const request = await send(
    await command({
      action: "request",
      questionId,
      reason: "I left at six",
      changes: [retime(automaticEntryId, "2026-01-05T18:00:00Z")],
    }),
  );
  const edit = await dayEdit(
    [retime(automaticEntryId, "2026-01-05T19:00:00Z")],
    "Till closed at seven",
    {
      replaces: request.entryIds[0]!,
    },
  );
  await send(edit, manager);
  const itemId = edit.commandId;
  const refusal = await send(
    await command({ action: "disagree", itemId, reason: "Six was right" }),
  );
  const keep = await command({ action: "approve", itemId, keepAsClocked: true });
  const result = await send(keep, manager);
  const day = await workDay();
  expect(day.record.sessions.map((session) => session.endedAt)).toEqual([
    "2026-01-05T17:00:00.000Z",
  ]);
  expect(day.approval?.status).toBe("approved");
  expect(day.items.find((item) => item.id === itemId)).toMatchObject({
    status: "kept",
    keptByPersonId: manager,
    keptByName: "Manager",
  });
  expect(result.entryIds).toEqual(refusal.entryIds);
  expect(await send(keep, manager)).toEqual({ ...result, replayed: true });
  expect(await run((tx) => api.readAttendanceManagerQueue(tx))).toEqual({
    items: [],
    finishedDays: [],
  });
  const period = { start: "2026-01-05", end: "2026-01-06" };
  const record = await run((tx) =>
    api.readTimeRecordWithDayStatuses(tx, { personId, period }, null),
  );
  expect(record.dayStatuses).toEqual([{ personId, date: period.start, status: "disputed" }]);
  await intact();
});

it("keeps a worker's own clocked hours without exporting a disagreement", async () => {
  await clock("2026-01-05T09:00:00Z");
  await clockEnd("2026-01-05T17:00:00Z");
  const out = (await readRecordedEntries(suite.db, { personId })).find(
    (entry) => entry.entryKind === "out",
  )!;
  const edit = await dayEdit([retime(out.entryId, "2026-01-05T18:00:00Z")], "Stayed later");
  await send(edit, manager);
  const itemId = edit.commandId;
  const keep = () => command({ action: "approve", itemId, keepAsClocked: true });
  await refused(async () => send(await keep(), manager), "correction.not_pending");
  await send(await command({ action: "disagree", itemId, reason: "I left at five" }));
  await refused(async () => send(await keep(), personId, manager), "correction.not_permitted");
  await send(await keep(), manager);
  const period = { start: "2026-01-05", end: "2026-01-06" };
  const record = await run((tx) =>
    api.readTimeRecordWithDayStatuses(tx, { personId, period }, null),
  );
  expect(record.dayStatuses).toEqual([{ personId, date: period.start, status: "approved" }]);
});

it("refuses to keep an unfinished shift even when the proposal supplies a finish", async () => {
  await clock("2026-01-05T09:00:00Z");
  const edit = await dayEdit(
    [{ target: { missingKind: "out" }, at: "2026-01-05T18:00:00Z", offsetMinutes: 0 }],
    "Closed at six",
  );
  await send(edit, manager);
  const itemId = edit.commandId;
  await send(await command({ action: "disagree", itemId, reason: "Still working" }));
  const keep = await command({ action: "approve", itemId, keepAsClocked: true });
  await refused(() => send(keep, manager), "correction.not_pending");
});

it("keeping an automatic finish closes only the question about that finish", async () => {
  const { questionId, automaticEntryId } = await automaticQuestion();
  const unrelated = await question();
  const edit = await dayEdit([retime(automaticEntryId, "2026-01-05T18:00:00Z")], "Stayed later");
  await send(edit, manager);
  const itemId = edit.commandId;
  await send(await command({ action: "disagree", itemId, reason: "I left earlier" }));
  await send(await command({ action: "approve", itemId, keepAsClocked: true }), manager);
  const questions = await suite.db.select().from(attendanceQuestions);
  expect(questions.find((row) => row.id === questionId)).toMatchObject({
    active: false,
    inactiveReason: "manager_decided",
  });
  expect(questions.find((row) => row.id === unrelated)?.active).toBe(true);
  const mail = await attendanceMailRows(suite.db);
  expect(mail.find((row) => row.questionId === questionId)).toBeUndefined();
  expect(mail.find((row) => row.questionId === unrelated)?.status).toBe("pending");
  const inbox = await run((tx) => api.readAttendanceInbox(tx, personId));
  expect(inbox.prompts.map((prompt) => prompt.questionId)).toEqual([unrelated]);
});

it.each([
  ["the only shift", false, "09", 0, false],
  ["only the second shift overlaps", true, "17", 1, false],
  ["only the second shift overlaps a proposal with a break", true, "17", 1, true],
  ["both shifts overlap", true, "10", -1, false],
] as const)(
  "Count no hours closes only an identifiable question: %s",
  async (_, split, start, closed, withBreak) => {
    const ask = async (from: string, to: string) => {
      const shift = await insertDraftShift(suite.db, {
        personId,
        startsAt: `2026-01-05T${from}:00:00Z`,
        endsAt: `2026-01-05T${to}:00:00Z`,
        startsOffsetMinutes: 0,
        endsOffsetMinutes: 0,
      });
      return question(personId, `rota:${shift}`);
    };
    const ids = [await ask("09", "13")];
    if (split) ids.push(await ask("16", "22"));
    const versionId = await seedRosterWeek(suite.db, "2026-01-05");
    await run((tx) => backend.publishRoster(tx, { versionId }));
    const edit = await dayEdit(
      [
        { target: { missingKind: "in" }, at: `2026-01-05T${start}:00:00Z`, offsetMinutes: 0 },
        ...(withBreak
          ? [
              {
                target: { missingKind: "break_start" as const },
                at: "2026-01-05T18:00:00Z",
                offsetMinutes: 0,
              },
              {
                target: { missingKind: "break_end" as const },
                at: "2026-01-05T18:30:00Z",
                offsetMinutes: 0,
              },
            ]
          : []),
        { target: { missingKind: "out" }, at: "2026-01-05T20:00:00Z", offsetMinutes: 0 },
      ],
      "Covered the shift",
    );
    await send(edit, manager);
    const itemId = edit.commandId;
    await send(await command({ action: "disagree", itemId, reason: "I was off" }));
    await send(await command({ action: "approve", itemId, keepAsClocked: true }), manager);
    const mail = await attendanceMailRows(suite.db);
    const prompts = async () =>
      (await run((tx) => api.readAttendanceInbox(tx, personId))).prompts.map((p) => p.questionId);
    const open = ids.filter((_, index) => index !== closed);
    expect((await prompts()).sort()).toEqual(open.sort());
    for (const [index, id] of ids.entries())
      expect(mail.find((row) => row.questionId === id)?.status).toBe(
        index === closed ? "cancelled" : "pending",
      );
    for (const questionId of open) await send(await command({ action: "not-working", questionId }));
    expect(await prompts()).toEqual([]);
    await run(async (tx) => {
      const copy = await backend.copyPublishedToDraft(tx, { versionId });
      await backend.publishRoster(tx, { versionId: copy.versionId });
      await recheckAttendanceDay(tx, { nodeId, personId, attendanceDayId, now });
    });
    expect((await attendanceMailRows(suite.db)).filter((row) => row.status === "pending")).toEqual(
      [],
    );
    expect(await prompts()).toEqual([]);
  },
);

function eveningProposal() {
  return dayEdit(
    [
      { target: { missingKind: "in" }, at: "2026-01-05T16:00:00Z", offsetMinutes: 0 },
      { target: { missingKind: "out" }, at: "2026-01-05T20:00:00Z", offsetMinutes: 0 },
    ],
    "Evening shift",
  );
}

async function keepMissingShift() {
  const proposal = await eveningProposal();
  await send(proposal, manager);
  const itemId = proposal.commandId;
  await send(await command({ action: "disagree", itemId, reason: "I was off" }));
  await send(await command({ action: "approve", itemId, keepAsClocked: true }), manager);
  return itemId;
}

it.each(["request", "proposal"])(
  "only a later agreed %s clears a kept disagreement",
  async (route) => {
    const kept = await keepMissingShift();
    const later = await eveningProposal();
    await send(later, manager);
    await send(await withdraw(later.commandId), manager);
    const restored = await workDay();
    expect(restored.items.find((item) => item.id === kept)?.status).toBe("kept");
    expect(restored.items.find((item) => item.id === later.commandId)?.status).toBe("withdrawn");
    const period = { start: "2026-01-05", end: "2026-01-06" };
    const statuses = async () =>
      (
        await run((tx) => api.readTimeRecordWithDayStatuses(tx, { personId, period }, null))
      ).dayStatuses.map((row) => row.status);
    const declined = await command(pair());
    await send(declined);
    await send(await command({ action: "decline", itemId: declined.commandId }), manager);
    expect(await statuses()).toEqual(["disputed"]);
    const request = pair();
    if (request.action !== "request") throw new Error("expected request");
    const change =
      route === "request"
        ? await command(request)
        : await dayEdit(request.changes, "Worked earlier");
    await send(change, route === "request" ? personId : manager);
    expect(await statuses()).toEqual(["disputed"]);
    if (route === "request")
      await send(await command({ action: "approve", itemId: change.commandId }), manager);
    else await send(await command({ action: "accept", itemId: change.commandId }));
    expect(await statuses()).toEqual(["approved"]);
    const day = await workDay();
    expect(day.items.find((item) => item.id === kept)).toMatchObject({
      status: "overtaken",
      keptByName: "Manager",
    });
    const out = day.record.entries.find(
      (e) => e.effective && e.entry.extension?.missingEntryKind === "out",
    )!;
    const next = await dayEdit([retime(out.entry.entryId, "2026-01-05T18:00:00Z")], "Stayed later");
    await send(next, manager);
    await send(await command({ action: "disagree", itemId: next.commandId, reason: "No" }));
    expect(await statuses()).toEqual(["disputed"]);
  },
);

it.each([false, true])(
  "keeps a missing evening decided through day end (morning clocked: %s)",
  async (morning) => {
    if (morning) {
      await clock("2026-01-05T09:00:00Z");
      await clockEnd("2026-01-05T13:00:00Z");
      await insertDraftShift(suite.db, {
        personId,
        startsAt: "2026-01-05T16:00:00Z",
        endsAt: "2026-01-05T20:00:00Z",
        startsOffsetMinutes: 0,
        endsOffsetMinutes: 0,
      });
      const versionId = await seedRosterWeek(suite.db, "2026-01-05");
      await run((tx) => backend.publishRoster(tx, { versionId }));
    }
    await run((tx) => api.recordStaffActivity(tx, personId, new Date(tillUseAt)));
    const recheck = () =>
      run((tx) => recheckAttendanceDay(tx, { nodeId, personId, attendanceDayId, now }));
    await recheck();
    const open = () => run((tx) => listPendingAttendanceQuestions(tx, personId));
    expect(await open()).toHaveLength(1);
    await keepMissingShift();
    expect(await open()).toEqual([]);
    await recheck();
    expect(await open()).toEqual([]);
    expect((await attendanceMailRows(suite.db)).filter((row) => row.status === "pending")).toEqual(
      [],
    );
  },
);

it.each([true, false])(
  "uses decision order when two requests cross (keep last: %s)",
  async (keepLast) => {
    const morning = () =>
      command({
        action: "request",
        questionId: null,
        reason: "Morning",
        changes: [
          { target: { missingKind: "in" }, at: "2026-01-05T09:00:00Z", offsetMinutes: 0 },
          { target: { missingKind: "out" }, at: "2026-01-05T12:00:00Z", offsetMinutes: 0 },
        ],
      });
    const first = await (keepLast ? eveningProposal() : morning());
    await send(first, keepLast ? manager : personId);
    const second = await (keepLast ? morning() : eveningProposal());
    await send(second, keepLast ? personId : manager);
    const [request, proposal] = keepLast ? [second, first] : [first, second];
    const agree = async () =>
      send(await command({ action: "approve", itemId: request!.commandId }), manager);
    if (keepLast) await agree();
    const itemId = proposal!.commandId;
    await send(await command({ action: "disagree", itemId, reason: "I was off" }));
    await send(await command({ action: "approve", itemId, keepAsClocked: true }), manager);
    if (!keepLast) await agree();
    expect((await workDay()).items.find((i) => i.id === itemId)?.status).toBe(
      keepLast ? "kept" : "overtaken",
    );
  },
);

it.each([true, false])(
  "leaves an unrelated morning open when keeping the evening (till use: %s)",
  async (till) => {
    if (!till) {
      await clock("2026-01-05T12:00:00Z");
      await clockEnd("2026-01-05T14:00:00Z");
    }
    const shift = await insertDraftShift(suite.db, {
      personId,
      startsAt: "2026-01-05T08:00:00Z",
      endsAt: "2026-01-05T11:00:00Z",
      startsOffsetMinutes: 0,
      endsOffsetMinutes: 0,
    });
    const id = await question(personId, `rota:${shift}`);
    const versionId = await seedRosterWeek(suite.db, "2026-01-05");
    await run((tx) => backend.publishRoster(tx, { versionId }));
    if (till) {
      await run((tx) => api.recordStaffActivity(tx, personId, new Date(tillUseAt)));
      await run((tx) => recheckAttendanceDay(tx, { nodeId, personId, attendanceDayId, now }));
    }
    const prompts = async () =>
      (await run((tx) => listPendingAttendanceQuestions(tx, personId))).map((q) => q.id);
    expect(await prompts()).toHaveLength(till ? 2 : 1);
    await keepMissingShift();
    expect(await prompts()).toEqual([id]);
  },
);

function withdraw(replaces: string) {
  return command({
    action: "propose",
    personId,
    date: "2026-01-05",
    replaces,
    withdraw: true,
    changes: [],
    reason: "",
  });
}

it("only the sender can withdraw a missing finish, with no change to the clock or late answer", async () => {
  await clock("2026-01-05T09:00:00Z");
  const edit = await dayEdit(
    [{ target: { missingKind: "out" }, at: "2026-01-05T18:00:00Z", offsetMinutes: 0 }],
    "Stock count",
  );
  await send(edit, manager);
  await setBuiltInRoleForTest(suite.db, other, "manager");
  const undo = await withdraw(edit.commandId);
  await refused(() => send(undo, other), "correction.not_pending");
  if (undo.action !== "propose" || edit.action !== "propose") throw new Error("Expected proposals");
  await refused(() => send({ ...undo, date: "2026-01-06" }, manager), "correction.not_pending");
  await refused(() => send({ ...undo, changes: edit.changes }, manager), "correction.invalid");
  const result = await send(undo, manager);
  const receipts = await suite.db.select().from(attendanceAnswers);
  const withdrawal = receipts.find((r) => r.id === undo.commandId)!;
  const unordered = [withdrawal, ...receipts.filter((r) => r !== withdrawal)];
  expect(
    projectCorrectionItems(await readRecordedEntries(suite.db, { personId }), unordered).map(
      (i) => i.id,
    ),
  ).toEqual([edit.commandId]);
  expect(await send(undo, manager)).toEqual({ ...result, replayed: true });
  const day = await workDay();
  expect(day.items[0]).toMatchObject({
    requestedByName: "Manager",
    withdrawnAt: withdrawal.createdAt,
  });
  expect(day.items.map((i) => [i.status, i.reason, i.readyToApply])).toEqual([
    ["withdrawn", "Stock count", false],
  ]);
  expect(day.record.entries.filter(({ entry }) => entry.entryKind === "out")).toHaveLength(0);
  expect(
    (await run((tx) => api.readAttendanceInbox(tx, personId))).prompts.filter(
      (p) => p.kind === "proposal",
    ),
  ).toEqual([]);
  await refused(
    async () => send(await command({ action: "accept", itemId: edit.commandId })),
    "correction.not_pending",
  );
  await intact();
});

it.each(["accept", "disagree"] as const)("an earlier %s beats withdrawal", async (action) => {
  const { automaticEntryId } = await automaticQuestion();
  const edit = await dayEdit([retime(automaticEntryId, "2026-01-05T18:00:00Z")], "Finish");
  await send(edit, manager);
  const undo = await withdraw(edit.commandId);
  const itemId = edit.commandId;
  await send(
    await command(action === "accept" ? { action, itemId } : { action, itemId, reason: "Earlier" }),
  );
  await refused(() => send(undo, manager), "attendance.state_changed");
  await refused(async () => send(await withdraw(itemId), manager), "correction.not_pending");
});

it.each(["waiting-manager", "disputed"] as const)(
  "restores the %s decision through two manager edits",
  async (status) => {
    const { automaticEntryId, questionId } = await automaticQuestion();
    const changes = [retime(automaticEntryId, "2026-01-05T18:00:00Z")];
    let original: string;
    if (status === "waiting-manager") {
      original = (
        await send(await command({ action: "request", questionId, changes, reason: "My finish" }))
      ).entryIds[0]!;
    } else {
      original = (await send(await dayEdit(changes, "First"), manager)).commandId;
      await send(await command({ action: "disagree", itemId: original, reason: "Earlier" }));
    }
    const first = await dayEdit(changes, "Reply", { replaces: original });
    await send(first, manager);
    const second = await dayEdit(changes, "Revision", { replaces: first.commandId });
    await send(second, manager);
    await send(await withdraw(second.commandId), manager);
    expect(
      (await run((tx) => api.readAttendanceManagerQueue(tx))).items.map((i) => [i.id, i.status]),
    ).toEqual([[original, status]]);
    expect((await workDay()).items.find((i) => i.id === first.commandId)?.status).toBe("overtaken");
    const again = await dayEdit(changes, "New reply", { replaces: original });
    await send(again, manager);
    expect(
      (await run((tx) => api.readAttendanceManagerQueue(tx))).items.map((i) => [i.id, i.status]),
    ).toEqual([[again.commandId, "waiting-worker"]]);
  },
);
