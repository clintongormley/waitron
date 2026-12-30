import { readPersonHours } from "./hours-reads.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { CORE_MIGRATIONS, type Transaction, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedTaxpayer } from "@waitron/db/testing/seed.js";

import { jobOrigin } from "@waitron/shared";
import { seedFixtureVenue, seedEmployment } from "../test/fixtures.js";
import { WorkforceBackend } from "./clocking.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { timeEntries } from "./schema/time-entries.js";
import { payPeriodClosures } from "./schema/pay-period-closures.js";
import { computeClosureHash } from "./pay-period-chain.js";
import type { PayPeriodClosure, PayPeriodSnapshot, TimeRecord } from "./record-types.js";
import { readRecordedEntries, readTimeRecord } from "./record-reads.js";
import { readClosures } from "./pay-period-reads.js";
import { projectTimeRecord } from "./record-projection.js";
import { recordInPeriod } from "./record-period.js";
const backend = new WorkforceBackend(),
  origin = jobOrigin("dashboard");
const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
});
const run = <T>(body: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, body);
let personId: string, manager: string, other: string, nodeId: string;
const january = { start: "2026-01-01", end: "2026-02-01" };
const rules = {
  workingDaysPerWeek: 5,
  overtimeModel: "daily-accrual" as const,
  dailyTargetMinutes: null,
};
const event = (at: string, subject = personId) => ({
  nodeId,
  personId: subject,
  at,
  offsetMinutes: 0,
  origin,
});
const query = () => run((tx) => backend.timeRecord(tx, { period: january, personId }));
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
  await seedEmployment(suite.db, { personId });
});
afterEach(() => vi.useRealTimers());
async function day() {
  await run((tx) => backend.clockIn(tx, event("2026-01-05T09:00:00Z")));
  await run((tx) => backend.clockOut(tx, event("2026-01-05T17:00:00Z")));
  return (await suite.db.select().from(timeEntries).where(eq(timeEntries.entryKind, "out")))[0]!.id;
}
async function correct(target: string, at: string) {
  const request = await run((tx) =>
    backend.requestCorrection(tx, {
      nodeId,
      correctsEntryId: target,
      at,
      offsetMinutes: 0,
      reason: "Correct departure",
      actorPersonId: personId,
      origin,
    }),
  );
  const answer = await run((tx) =>
    backend.approveCorrection(tx, { nodeId, correctionId: request, approverPersonId: manager }),
  );
  return { request, answer };
}
async function freezeJanuary() {
  const record = await run((tx) => backend.timeRecord(tx, { period: january }));
  const row: Omit<PayPeriodClosure, "closureHash"> = {
    id: "018ee400-0000-7000-8000-000000000001",
    nodeId,
    period: january,
    clock: { timeZone: "UTC", dayCutover: "06:00", cutoverChanges: [] },
    scheduledCloseAt: "2026-02-01T06:00:00.000Z",
    closedAt: "2026-02-01T06:00:00.000Z",
    sequenceNo: 1,
    prevClosureHash: null,
    snapshot: {
      sessions: record.sessions,
      entries: record.entries,
      summaries: [
        { personId, summary: null },
        { personId: other, summary: null },
      ],
      markedAutomaticEntryIds: [],
    },
  };
  await suite.db.insert(payPeriodClosures).values({
    ...row,
    periodStart: january.start,
    periodEnd: january.end,
    closureHash: computeClosureHash(row),
  });
  return row.id;
}
it("returns a worker-scoped frozen snapshot without the other worker's entries or summaries", async () => {
  await day();
  await run((tx) => backend.clockIn(tx, event("2026-01-05T09:00:00Z", other)));
  await run((tx) => backend.clockOut(tx, event("2026-01-05T17:00:00Z", other)));
  const closureId = await freezeJanuary();
  const record = await query();
  expect(record.closures).toHaveLength(1);
  expect(record.closures[0]!.closureId).toBe(closureId);
  const snapshot = record.closures[0]!.snapshot;
  expect(snapshot.sessions.map((s) => s.personId)).toEqual([personId]);
  expect(snapshot.entries.map((e) => e.entry.personId)).toEqual([personId, personId]);
  expect(snapshot.summaries).toEqual([{ personId, summary: null }]);
  expect(snapshot.markedAutomaticEntryIds).toEqual([]);
  expect(record.closedPeriodImpacts).toEqual([]);
  const stored = (await suite.db.select().from(payPeriodClosures))[0]!.snapshot;
  expect(stored.sessions.map((s) => s.personId).sort()).toEqual([personId, other].sort());
});
it("reads the frozen snapshot and scoped impact after a correction recorded later", async () => {
  const target = await day();
  const closureId = await freezeJanuary();
  await correct(target, "2026-01-05T18:00:00Z");
  const record = await query();
  expect(record.closures[0]!.snapshot.sessions[0]!.workedMinutes).toBe(480);
  expect(record.closedPeriodImpacts).toEqual([
    {
      closureId,
      personId,
      beforeWorkedMinutes: 480,
      afterWorkedMinutes: 540,
      deltaWorkedMinutes: 60,
    },
  ]);
  const unrelated = await run((tx) =>
    backend.timeRecord(tx, { period: { start: "2026-03-01", end: "2026-04-01" }, personId }),
  );
  expect(unrelated.closures).toEqual([]);
  expect(unrelated.closedPeriodImpacts).toEqual([]);
});
it("reads a January target answered in March with the actual recorder metadata", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-05T20:00:00Z"));
  const target = await day();
  vi.setSystemTime(new Date("2026-03-10T12:00:00Z"));
  const ids = await correct(target, "2026-01-05T18:00:00Z");
  const record = await query();
  expect(record.sessions[0]!.workedMinutes).toBe(540);
  expect(record.entries.map((e) => e.entry.entryId)).toContain(ids.answer);
  expect(record.entries.find((e) => e.entry.entryId === ids.answer)).toMatchObject({
    author: { kind: "manager", personId: manager },
    entry: {
      eventAt: "2026-01-05T18:00:00.000Z",
      recordedAt: "2026-03-10T12:00:00.000Z",
    },
  });
});
it("does not lose a correction that moves an end outside the requested window", async () => {
  const target = await day();
  const ids = await correct(target, "2026-02-02T18:00:00Z");
  const summary = await run((tx) => backend.workSummary(tx, { personId, period: january }, rules));
  expect(summary.workedMinutes).toBe(40860);
  const actual = await run((tx) =>
    readPersonHours(tx, {
      personId,
      selection: { kind: "month", date: january.start },
      clock: { timeZone: "UTC", dayCutover: "06:00", cutoverChanges: [] },
      now: new Date("2026-12-31T12:00Z"),
    }),
  );
  expect(actual.workedMinutes).toBe(40860);
  const record = await query();
  expect(record.sessions[0]!.workedMinutes).toBe(40860);
  expect(record.entries.map((e) => e.entry.entryId)).toContain(ids.answer);
});
it("follows both versions when a whole session moves into the next month", async () => {
  const target = await day();
  await correct(target, "2026-02-05T17:00:00Z");
  const start = (
    await suite.db.select().from(timeEntries).where(eq(timeEntries.entryKind, "in"))
  )[0]!.id;
  await correct(start, "2026-02-05T09:00:00Z");
  const record = await query();
  expect(record.sessions).toEqual([]);
  expect(record.entries).toHaveLength(6);
  expect(
    (
      await run((tx) =>
        backend.timeRecord(tx, { period: { start: "2026-02-01", end: "2026-03-01" }, personId }),
      )
    ).sessions[0]!.workedMinutes,
  ).toBe(480);
  expect(
    (await run((tx) => backend.workSummary(tx, { personId, period: january }, rules)))
      .workedMinutes,
  ).toBe(0);
});
it("keeps another node's proposal and answer attached to the original worker day", async () => {
  const target = await day();
  const second = await seedNode(suite.db);
  const request = await run((tx) =>
    backend.proposeCorrection(tx, {
      nodeId: second,
      correctsEntryId: target,
      at: "2026-01-05T18:00:00Z",
      offsetMinutes: 0,
      reason: "Later departure",
      actorPersonId: manager,
      origin,
    }),
  );
  await run((tx) =>
    backend.acceptCorrection(tx, {
      nodeId,
      correctionId: request,
      actorPersonId: personId,
      origin,
    }),
  );
  const record = await query();
  expect(record.sessions[0]!.workedMinutes).toBe(540);
  expect(record.entries.find((e) => e.entry.entryId === request)!.entry.nodeId).toBe(second);
});
it("keeps split shifts scoped without another worker's entries", async () => {
  await day();
  await run((tx) => backend.clockIn(tx, event("2026-01-05T18:00:00Z")));
  await run((tx) => backend.clockOut(tx, event("2026-01-05T20:00:00Z")));
  await run((tx) => backend.clockIn(tx, event("2026-01-05T09:00:00Z", other)));
  await run((tx) => backend.clockOut(tx, event("2026-01-05T17:00:00Z", other)));
  const record = await query();
  expect(record.sessions.map((s) => s.workedMinutes)).toEqual([480, 120]);
  expect(record.entries.every((e) => e.entry.personId === personId)).toBe(true);
});
it("reads the venue's record when no person is named", async () => {
  await day();
  await run((tx) => backend.clockIn(tx, event("2026-01-05T09:00:00Z", other)));
  await run((tx) => backend.clockOut(tx, event("2026-01-05T17:00:00Z", other)));
  const record = await run((tx) => backend.timeRecord(tx, { period: january }));
  expect(record.sessions.map((s) => s.personId).sort()).toEqual([personId, other].sort());
  expect(record.entries).toHaveLength(4);
});
it("includes the end of a session starting in the period and ending in the next month", async () => {
  await run((tx) => backend.clockIn(tx, event("2026-01-31T23:00:00Z")));
  await run((tx) => backend.clockOut(tx, event("2026-02-01T02:00:00Z")));
  const record = await query();
  expect(record.sessions.map((s) => s.workedMinutes)).toEqual([180]);
  expect(record.entries.map((e) => e.entry.entryKind)).toEqual(["in", "out"]);
});
async function expectFullJanuaryRecord() {
  const full = await readRecordedEntries(suite.db, { personId });
  const record = await query();
  expect(record).toEqual(recordInPeriod(projectTimeRecord(full), january));
  return record;
}

it("follows an earlier automatic end and its answer when retimed into January", async () => {
  await run((tx) => backend.clockIn(tx, event("2025-12-28T09:00:00Z")));
  const [start] = await suite.db.select().from(timeEntries).where(eq(timeEntries.entryKind, "in"));
  const { target, answer } = await run(async (tx) => {
    const target = await backend.recordAutomaticClose(tx, {
      ...event("2025-12-28T17:00:00Z"),
      openEntryId: start!.id,
    });
    const answer = await backend.confirmAutomaticEntry(tx, {
      nodeId,
      entryId: target,
      workerPersonId: personId,
      origin,
    });
    return { target, answer };
  });
  const { request, answer: approval } = await correct(target, "2026-01-01T01:00:00Z");
  const record = await expectFullJanuaryRecord();
  expect(record.sessions).toEqual([]);
  expect(record.entries.map((row) => row.entry.entryId)).toEqual([
    target,
    answer,
    request,
    approval,
  ]);
  expect(record.entries.every((row) => row.confirmedByWorker)).toBe(true);
});

it("includes a pending retime before January when its target is in January", async () => {
  await day();
  const [start] = await suite.db.select().from(timeEntries).where(eq(timeEntries.entryKind, "in"));
  const request = await run((tx) =>
    backend.requestCorrection(tx, {
      nodeId,
      correctsEntryId: start!.id,
      at: "2025-12-29T09:00:00Z",
      offsetMinutes: 0,
      reason: "Correct arrival",
      actorPersonId: personId,
      origin,
    }),
  );
  const record = await expectFullJanuaryRecord();
  expect(record.sessions.map((session) => session.workedMinutes)).toEqual([480]);
  expect(record.entries.map((row) => row.entry.entryId)).toContain(request);
});

it("keeps every event at the next start when it shares the last session's end time", async () => {
  await run(async (tx) => {
    await backend.clockIn(tx, event("2026-01-31T20:00:00Z"));
    await backend.clockOut(tx, event("2026-02-01T16:00:00Z"));
    await backend.clockIn(tx, event("2026-02-01T16:00:00Z"));
    await backend.clockOut(tx, event("2026-02-01T16:00:00Z"));
  });
  const record = await expectFullJanuaryRecord();
  expect(record.sessions.map((session) => session.workedMinutes)).toEqual([1200]);
  expect(record.entries.map((row) => row.entry.entryKind)).toEqual(["in", "out", "in", "out"]);
});

it("pairs a January start past a later clock-in retimed after its end", async () => {
  await run(async (tx) => {
    await backend.clockIn(tx, event("2026-01-31T20:00:00Z"));
    await backend.clockOut(tx, event("2026-02-02T16:00:00Z"));
    await backend.clockIn(tx, event("2026-02-01T16:00:00Z"));
    await backend.clockOut(tx, event("2026-02-04T16:00:00Z"));
  });
  const [start] = await suite.db
    .select()
    .from(timeEntries)
    .where(eq(timeEntries.eventAt, "2026-02-01T16:00:00.000Z"));
  await correct(start!.id, "2026-02-03T09:00:00Z");
  const record = await expectFullJanuaryRecord();
  expect(record.sessions.map((session) => session.workedMinutes)).toEqual([2640]);
});

it("follows the only earlier clock-in when its approved time moves into January", async () => {
  await run(async (tx) => {
    await backend.clockIn(tx, event("2025-12-29T09:00:00Z"));
    await backend.clockOut(tx, event("2026-01-01T08:00:00Z"));
  });
  const [start] = await suite.db.select().from(timeEntries).where(eq(timeEntries.entryKind, "in"));
  await correct(start!.id, "2026-01-01T01:00:00Z");
  const record = await expectFullJanuaryRecord();
  expect(record.sessions.map((session) => session.workedMinutes)).toEqual([420]);
  expect(record.entries.map((row) => row.entry.entryId)).toContain(start!.id);
});

it("compares the full frozen month when reading one of its weeks", async () => {
  await day();
  await run(async (tx) => {
    await backend.clockIn(tx, event("2026-01-20T09:00:00Z"));
    await backend.clockOut(tx, event("2026-01-20T17:00:00Z"));
  });
  await freezeJanuary();
  const record = await run((tx) =>
    backend.timeRecord(tx, {
      period: { start: "2026-01-05", end: "2026-01-12" },
      personId,
    }),
  );
  expect(record.sessions.map((session) => session.workedMinutes)).toEqual([480]);
  expect(record.closures[0]!.snapshot.sessions.map((session) => session.workedMinutes)).toEqual([
    480, 480,
  ]);
  expect(record.closedPeriodImpacts).toEqual([]);
});

it.each([
  { period: null },
  { period: { start: "bad", end: "2026-02-01" } },
  { period: { start: "2026-02-31", end: "2026-04-01" } },
  { period: { start: "2026-02-01", end: "2026-02-01" } },
  { personId: null },
  { personId: [] },
])("refuses a malformed explicit record query %j", async (patch) => {
  await expect(
    run((tx) =>
      backend.timeRecord(tx, { period: january, personId, ...patch } as Parameters<
        WorkforceBackend["timeRecord"]
      >[1]),
    ),
  ).rejects.toMatchObject({ code: "attendance.invalid" });
});
it("does not automatically close a live in already closed by an approved missing out", async () => {
  await run((tx) => backend.clockIn(tx, event("2026-01-05T09:00:00Z")));
  const openEntryId = (await suite.db.select().from(timeEntries))[0]!.id;
  const request = await run((tx) =>
    backend.requestCorrection(tx, {
      nodeId,
      personId,
      missingEntryKind: "out",
      at: "2026-01-05T17:00:00Z",
      offsetMinutes: 0,
      reason: "Forgot",
      actorPersonId: personId,
      origin,
    }),
  );
  await run((tx) =>
    backend.approveCorrection(tx, { nodeId, correctionId: request, approverPersonId: manager }),
  );
  await expect(
    run((tx) =>
      backend.recordAutomaticClose(tx, {
        nodeId,
        personId,
        openEntryId,
        at: "2026-01-05T18:00:00Z",
        offsetMinutes: 0,
        origin,
      }),
    ),
  ).rejects.toMatchObject({ code: "attendance.not_pending" });
});
it("lets an approved missing end close the prior live shift and permits the next real in", async () => {
  await run((tx) => backend.clockIn(tx, event("2026-01-05T09:00:00Z")));
  const request = await run((tx) =>
    backend.requestCorrection(tx, {
      nodeId,
      personId,
      missingEntryKind: "out",
      at: "2026-01-05T17:00:00Z",
      offsetMinutes: 0,
      reason: "Forgot",
      actorPersonId: personId,
      origin,
    }),
  );
  await expect(
    run((tx) => backend.clockIn(tx, event("2026-01-06T09:00:00Z"))),
  ).rejects.toMatchObject({ code: "attendance.already_open" });
  await run((tx) =>
    backend.approveCorrection(tx, { nodeId, correctionId: request, approverPersonId: manager }),
  );
  await run((tx) => backend.clockIn(tx, event("2026-01-06T09:00:00Z")));
  await expect(
    run((tx) => backend.clockIn(tx, event("2026-01-06T10:00:00Z"))),
  ).rejects.toMatchObject({ code: "attendance.already_open" });
  expect((await query()).sessions[0]!.workedMinutes).toBe(480);
});

async function twoPeopleClosedJanuary() {
  for (const [subject, at, clock] of [
    [personId, "2026-01-05T09:00:00Z", "in"],
    [other, "2026-01-05T09:30:00Z", "in"],
    [personId, "2026-01-05T17:00:00Z", "out"],
    [other, "2026-01-05T17:30:00Z", "out"],
    [personId, "2026-01-06T08:00:00Z", "in"],
    [other, "2026-01-06T08:15:00Z", "in"],
    [personId, "2026-01-06T16:00:00Z", "out"],
    [other, "2026-01-06T16:15:00Z", "out"],
  ] as const)
    await run((tx) =>
      clock === "in"
        ? backend.clockIn(tx, event(at, subject))
        : backend.clockOut(tx, event(at, subject)),
    );
  const outs = await suite.db.select().from(timeEntries).where(eq(timeEntries.entryKind, "out"));
  const outOf = (subject: string) => outs.filter((e) => e.personId === subject)[0]!.id;
  const record = await run((tx) => backend.timeRecord(tx, { period: january }));
  const row: Omit<PayPeriodClosure, "closureHash"> = {
    id: "018ee400-0000-7000-8000-000000000002",
    nodeId,
    period: january,
    clock: { timeZone: "UTC", dayCutover: "06:00", cutoverChanges: [] },
    scheduledCloseAt: "2026-02-01T06:00:00.000Z",
    closedAt: "2026-02-01T06:00:00.000Z",
    sequenceNo: 1,
    prevClosureHash: null,
    snapshot: {
      sessions: record.sessions,
      entries: record.entries,
      summaries: [
        { personId: other, summary: null },
        { personId, summary: null },
      ],
      markedAutomaticEntryIds: [outOf(other), outOf(personId)],
    },
  };
  await suite.db.insert(payPeriodClosures).values({
    ...row,
    periodStart: january.start,
    periodEnd: january.end,
    closureHash: computeClosureHash(row),
  });
  await correct(outOf(personId), "2026-01-05T18:00:00Z");
  const request = await run((tx) =>
    backend.requestCorrection(tx, {
      nodeId,
      correctsEntryId: outOf(other),
      at: "2026-01-05T18:30:00Z",
      offsetMinutes: 0,
      reason: "Correct departure",
      actorPersonId: other,
      origin,
    }),
  );
  await run((tx) =>
    backend.approveCorrection(tx, { nodeId, correctionId: request, approverPersonId: manager }),
  );
  return { closureId: row.id, ownMarked: outOf(personId) };
}
/** The cut written out here, independently of `readTimeRecord`, to compare against. */
function referenceCut(snapshot: PayPeriodSnapshot, personId: string): PayPeriodSnapshot {
  const ownEntries = snapshot.entries.filter((e) => e.entry.personId === personId);
  const ownIds = new Set(ownEntries.map((e) => e.entry.entryId));
  return {
    sessions: snapshot.sessions.filter((s) => s.personId === personId),
    entries: ownEntries,
    summaries: snapshot.summaries.filter((s) => s.personId === personId),
    markedAutomaticEntryIds: snapshot.markedAutomaticEntryIds.filter((id) => ownIds.has(id)),
  };
}
it("gives one person exactly the full closure read cut to her in JavaScript", async () => {
  const { closureId, ownMarked } = await twoPeopleClosedJanuary();
  const { narrowed, reference } = await run(async (tx) => {
    const narrowed = await readTimeRecord(tx, { period: january, personId });
    const entries = await readRecordedEntries(tx, { personId });
    const closures = await readClosures(tx, { period: january });
    const record: TimeRecord = recordInPeriod(projectTimeRecord(entries, closures), january);
    record.sessions = record.sessions.filter((s) => s.personId === personId);
    record.entries = record.entries.filter((e) => e.entry.personId === personId);
    record.closedPeriodImpacts = record.closedPeriodImpacts.filter((i) => i.personId === personId);
    record.closures = record.closures.map((closure) => ({
      ...closure,
      snapshot: referenceCut(closure.snapshot, personId),
    }));
    return { narrowed, reference: record };
  });
  expect(reference.closures.map((c) => c.closureId)).toEqual([closureId]);
  expect(reference.closures[0]!.snapshot.sessions).toHaveLength(2);
  expect(reference.closures[0]!.snapshot.entries).toHaveLength(4);
  expect(reference.closures[0]!.snapshot.markedAutomaticEntryIds).toEqual([ownMarked]);
  expect(reference.closedPeriodImpacts).toHaveLength(1);
  expect(reference.entries.some((e) => e.closedPeriodIds.includes(closureId))).toBe(true);
  expect(narrowed).toEqual(reference);
});
it("gives one person each closure's snapshot cut to her", async () => {
  const { closureId } = await twoPeopleClosedJanuary();
  const { full, own } = await run(async (tx) => ({
    full: await readClosures(tx, { period: january }),
    own: await readTimeRecord(tx, { period: january, personId }),
  }));
  const snapshot = full[0]!.snapshot;
  expect(own.closures).toEqual([
    {
      closureId,
      period: january,
      closedAt: full[0]!.closedAt,
      closureHash: full[0]!.closureHash,
      snapshot: referenceCut(snapshot, personId),
    },
  ]);
  expect(snapshot.sessions.map((s) => s.personId)).toContain(other);
});

it("carries the paid policy through direct and backend record reads", async () => {
  for (const [kind, at] of [
    ["clockIn", "09:00"],
    ["breakStart", "12:00"],
    ["breakEnd", "12:20"],
    ["clockOut", "15:40"],
  ] as const)
    await run((tx) => backend[kind](tx, event(`2026-01-05T${at}:00Z`)));
  const policy = { thresholdMinutes: 300, allowanceMinutes: 20, splitGapMinutes: 90 };
  for (const read of [readTimeRecord, backend.timeRecord.bind(backend)]) {
    const record = await run((tx) => read(tx, { personId, period: january }, policy));
    expect(record.sessions[0]).toMatchObject({ workedMinutes: 400, breakMinutes: 20 });
  }
  expect((await query()).sessions[0]!.workedMinutes).toBe(380);
});
