import { setBreakRule, readPaidBreakPolicy } from "@waitron/workforce";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  withTransaction,
  type Transaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { persons, registerModulePermissions } from "@waitron/identity";
import { jobOrigin, type RecordExportDocument, type RecordExportInput } from "@waitron/shared";
import {
  WORKFORCE_MIGRATIONS,
  WORKFORCE_PERMISSIONS,
  WorkforceBackend,
  approveAttendanceDay,
  readAttendanceDay,
  closePayPeriod,
  employmentTerms,
  type TimeRecord,
} from "@waitron/workforce";
import * as api from "./index.js";

registerModulePermissions(WORKFORCE_PERMISSIONS);

const prepare = (
  api as typeof api & {
    prepareTimeRecordExport: (
      tx: Transaction,
      input: RecordExportInput,
    ) => Promise<() => Promise<RecordExportDocument>>;
  }
).prepareTimeRecordExport;
const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
});
const backend = new WorkforceBackend();
afterEach(() => vi.useRealTimers());
const origin = jobOrigin("dashboard");
const period = { start: "2026-01-01", end: "2026-02-01" };
const run = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, fn);
let worker: string, other: string, manager: string, nodeId: string;
beforeEach(async () => {
  await seedVenue(suite.db, {
    name: "Deli",
    invoiceLocales: ["en"],
  });
  nodeId = await seedNode(suite.db);
  const rows = await seedPersons(suite.db, [
    {
      displayName: "María Worker",
      role: "staff",
      email: "worker-canary@example.test",
      telephone: "+34900000001",
    },
    { displayName: "Other worker", role: "staff", email: "other-canary@example.test" },
    { displayName: "José Manager", role: "manager", email: "manager-canary@example.test" },
  ]);
  [worker, other, manager] = rows.map((r) => r.id) as [string, string, string];
});
const event = (at: string, personId = worker) => ({
  nodeId,
  personId,
  at,
  offsetMinutes: 0,
  origin,
});
const input = (patch: Partial<RecordExportInput> = {}): RecordExportInput => ({
  period,
  audience: "standard",
  locale: "en",
  ...patch,
});
const doc = async (patch: Partial<RecordExportInput> = {}) => {
  const format = await run((tx) => prepare(tx, input(patch)));
  return format();
};
const cells = (d: RecordExportDocument, key: string) =>
  d.sections.find((s) => s.key === key)!.rows.map((r) => r.cells);
const rows = (d: RecordExportDocument) => d.sections.flatMap((s) => s.rows.map((r) => r.cells));
const read = () => run((tx) => backend.timeRecord(tx, { period, personId: worker }));
async function day(automatic = false, personId = worker) {
  await run((tx) => backend.clockIn(tx, event("2026-01-05T09:00:00Z", personId)));
  const entries = await run((tx) => backend.timeRecord(tx, { period, personId }));
  const openEntryId = entries.entries[0]!.entry.entryId;
  if (automatic)
    return run((tx) =>
      backend.recordAutomaticClose(tx, { ...event("2026-01-05T17:00:00Z", personId), openEntryId }),
    );
  await run((tx) => backend.clockOut(tx, event("2026-01-05T17:00:00Z", personId)));
  return (await run((tx) => backend.timeRecord(tx, { period, personId }))).entries[1]!.entry
    .entryId;
}
const close = (closingPeriod = period, now = "2026-02-01T06:00:00Z") =>
  run(async (tx) =>
    closePayPeriod(tx, {
      paidBreakPolicy: await readPaidBreakPolicy(tx),
      nodeId,
      period: closingPeriod,
      clock: { timeZone: "UTC", dayCutover: "06:00", cutoverChanges: [] },
      now,
      origin,
    }),
  );
async function request(
  target: string,
  reason = "Later finish",
  actorPersonId = worker,
  at = "2026-01-05T18:00:00Z",
) {
  return run((tx) =>
    backend.requestCorrection(tx, {
      nodeId,
      correctsEntryId: target,
      at,
      offsetMinutes: 0,
      reason,
      actorPersonId,
      origin,
    }),
  );
}

it("labels each worker's day without adding approval events to clock history", async () => {
  await day();
  await day(true, other);
  await run((tx) => backend.clockIn(tx, event("2026-01-05T18:00:00Z")));
  await run((tx) => backend.clockOut(tx, event("2026-01-05T20:00:00Z")));
  const before = await doc({ personId: worker });
  const scope = { personId: worker, date: "2026-01-05" };
  const { approval } = await run((tx) => readAttendanceDay(tx, scope));
  await run((tx) =>
    approveAttendanceDay(tx, {
      ...scope,
      actorPersonId: manager,
      nodeId,
      origin,
      digest: approval!.digest,
      now: new Date("2026-01-05T21:00:00Z"),
    }),
  );
  await close();
  const after = await doc({ personId: worker });
  const history = cells(after, "history");
  expect(history.map((row) => row.entryId)).toEqual(
    cells(before, "history").map((row) => row.entryId),
  );
  expect(cells(after, "frozen-history").map((row) => row.entryId)).toEqual(
    history.map((row) => row.entryId),
  );
  expect(before.sections.find((s) => s.key === "day-approvals")?.rows.map((r) => r.cells)).toEqual([
    {
      personId: worker,
      personName: "María Worker",
      date: "2026-01-05",
      dayApproval: "Not approved",
    },
  ]);
  expect(cells(after, "day-approvals")).toEqual([
    { personId: worker, personName: "María Worker", date: "2026-01-05", dayApproval: "Approved" },
  ]);
  const everyone = await doc({ locale: "es" });
  expect(cells(everyone, "day-approvals")).toEqual(
    expect.arrayContaining([
      { personId: worker, personName: "María Worker", date: "2026-01-05", dayApproval: "Aprobado" },
      {
        personId: other,
        personName: "Other worker",
        date: "2026-01-05",
        dayApproval: "No aprobado",
      },
    ]),
  );
  expect(cells(everyone, "totals")).toEqual([{ workedMinutes: 1080 }]);
});

it("keeps automatic ends counted and worker acknowledgment separate", async () => {
  const target = await day(true);
  const before = await doc();
  expect(cells(before, "sessions")[0]).toMatchObject({
    personId: worker,
    personName: "María Worker",
    date: "2026-01-05",
    startedAtLocal: "2026-01-05T09:00:00+00:00",
    endedAtLocal: "2026-01-05T17:00:00+00:00",
    workedMinutes: 480,
    breakMinutes: 0,
    startOffsetMinutes: 0,
    endOffsetMinutes: 0,
  });
  expect(cells(before, "history").find((r) => r.entryId === target)).toMatchObject({
    automatic: "Yes",
    unconfirmed: "No",
    confirmedByWorker: "No",
    authorKind: "Automatic",
    authorPersonId: "",
    effective: "Yes",
  });
  await run((tx) =>
    backend.confirmAutomaticEntry(tx, { nodeId, entryId: target, workerPersonId: worker, origin }),
  );
  expect(cells(await doc(), "history").find((r) => r.entryId === target)).toMatchObject({
    automatic: "Yes",
    unconfirmed: "No",
    confirmedByWorker: "Yes",
  });
});
it("keeps originals, requests, approvals, reasons and stored self approval", async () => {
  const target = await day();
  await setBuiltInRoleForTest(suite.db, worker, "admin");
  const change = await request(target, '= later, "reason"\nnew line');
  const answer = await run((tx) =>
    backend.approveCorrection(tx, { nodeId, correctionId: change, approverPersonId: worker }),
  );
  await setBuiltInRoleForTest(suite.db, worker, "staff");
  const exported = await doc();
  expect(cells(exported, "sessions")[0]!.workedMinutes).toBe(540);
  expect(cells(exported, "history").map((r) => r.entryId)).toEqual(
    expect.arrayContaining([target, change, answer]),
  );
  expect(cells(exported, "history").find((r) => r.entryId === answer)).toMatchObject({
    selfApproved: "Yes",
    corrected: "Yes",
    respondsToEntryId: change,
    correctsEntryId: target,
    authorPersonId: worker,
    authorName: "María Worker",
    reason: '= later, "reason"\nnew line',
  });
});
it("retains disputed manager changes without counting the proposed time", async () => {
  const target = await day();
  const change = await request(target, "Manager proposal", manager);
  const answer = await run((tx) =>
    backend.disagreeCorrection(tx, {
      nodeId,
      correctionId: change,
      actorPersonId: worker,
      reason: "Worker disagrees",
      origin,
    }),
  );
  const exported = await doc();
  expect(cells(exported, "sessions")[0]!.workedMinutes).toBe(480);
  expect(cells(exported, "day-approvals")).toEqual([
    { personId: worker, personName: "María Worker", date: "2026-01-05", dayApproval: "Disputed" },
  ]);
  const representatives = await doc({ locale: "es", audience: "representatives" });
  expect(cells(representatives, "day-approvals")[0]?.dayApproval).toBe("En desacuerdo");
  expect(JSON.stringify(representatives)).not.toContain("Worker disagrees");
  expect(cells(exported, "history").find((r) => r.entryId === change)).toMatchObject({
    authorKind: "Manager",
    authorName: "José Manager",
    disputed: "Yes",
  });
  expect(cells(exported, "history").find((r) => r.entryId === answer)).toMatchObject({
    correctionStatus: "Disputed",
    respondsToEntryId: change,
    authorName: "María Worker",
  });
});
it("preserves frozen 480, late current 540 and person isolation", async () => {
  const target = await day();
  await day(false, other);
  await close();
  const before = (await read()).closures[0]!;
  const change = await request(target);
  await run((tx) =>
    backend.approveCorrection(tx, { nodeId, correctionId: change, approverPersonId: manager }),
  );
  const own = await doc({ personId: worker });
  expect(cells(own, "sessions").map((r) => r.workedMinutes)).toEqual([540]);
  expect(cells(own, "frozen-sessions").map((r) => r.workedMinutes)).toEqual([480]);
  expect(cells(own, "impacts")[0]).toMatchObject({
    personId: worker,
    beforeWorkedMinutes: 480,
    afterWorkedMinutes: 540,
    deltaWorkedMinutes: 60,
  });
  expect(cells(own, "closures")[0]).toMatchObject({
    closureId: before.closureId,
    closureHash: before.closureHash,
    periodStart: "2026-01-01",
    periodEnd: "2026-01-31",
  });
  expect(
    rows(own)
      .filter((r) => r.personId !== undefined)
      .every((r) => r.personId === worker),
  ).toBe(true);
  expect(
    cells(await doc(), "frozen-sessions")
      .map((r) => r.personId)
      .sort(),
  ).toEqual([worker, other].sort());
});
it("exports signed adjustments with names even when the workers did no work in the export month", async () => {
  const ownTarget = await day();
  const otherTarget = await day(false, other);
  await close();
  for (const [target, person, at] of [
    [ownTarget, worker, "2026-01-05T18:00:00Z"],
    [otherTarget, other, "2026-01-05T16:30:00Z"],
  ] as const) {
    const correctionId = await request(target, "Corrected finish", person, at);
    await run((tx) =>
      backend.approveCorrection(tx, { nodeId, correctionId, approverPersonId: manager }),
    );
  }
  await suite.db.update(persons).set({ status: "suspended" }).where(eq(persons.id, other));
  const february = { start: "2026-02-01", end: "2026-03-01" };
  await close(february, "2026-03-01T06:00:00Z");
  const all = await doc({ period: february });
  expect(cells(all, "sessions")).toEqual([]);
  const adjustments = all.sections.find((section) => section.key === "adjustments");
  expect.soft(adjustments?.rows).toHaveLength(2);
  expect.soft(adjustments?.rows.map((row) => row.cells)).toEqual(
    expect.arrayContaining([
      {
        personId: worker,
        personName: "María Worker",
        sourceMonth: "2026-01",
        carriedInMonth: "2026-02",
        adjustmentMinutes: 60,
      },
      {
        personId: other,
        personName: "Other worker",
        sourceMonth: "2026-01",
        carriedInMonth: "2026-02",
        adjustmentMinutes: -30,
      },
    ]),
  );
  const own = await doc({ period: february, personId: worker, locale: "es" });
  expect.soft(cells(own, "adjustments")).toEqual([
    {
      personId: worker,
      personName: "María Worker",
      sourceMonth: "2026-01",
      carriedInMonth: "2026-02",
      adjustmentMinutes: 60,
    },
  ]);
  expect(JSON.stringify(own)).not.toContain("Other worker");
  const both = await doc({ period: { start: "2026-01-15", end: "2026-03-01" } });
  const slice = await doc({ period: { start: "2026-02-10", end: "2026-02-11" } });
  expect.soft(both.sections.find((section) => section.key === "adjustments")).toBeUndefined();
  expect.soft(slice.sections.find((section) => section.key === "adjustments")).toBeUndefined();
});
it("minimizes representatives live and frozen reasons and preserves authors", async () => {
  const target = await day();
  const change = await request(target, "ID-NUMBER-CANARY worker-canary@example.test");
  await run((tx) =>
    backend.approveCorrection(tx, { nodeId, correctionId: change, approverPersonId: manager }),
  );
  await close();
  const standard = await doc();
  const reps = await doc({ audience: "representatives", locale: "es" });
  expect(JSON.stringify(standard)).toContain("ID-NUMBER-CANARY");
  const text = JSON.stringify(reps);
  for (const forbidden of [
    "ID-NUMBER-CANARY",
    "worker-canary@example.test",
    "manager-canary@example.test",
    "+34900000001",
  ]) {
    expect(text).not.toContain(forbidden);
  }
  expect(text).toContain("María Worker");
  expect(text).toContain("José Manager");
  for (const section of reps.sections) {
    expect(section.columns.some((c) => c.key === "reason")).toBe(false);
    for (const r of section.rows) expect(Object.keys(r.cells)).not.toContain("reason");
  }
});
it("keeps the captured record, names and input after later writes", async () => {
  await day();
  const sent = input();
  const format = await run((tx) => prepare(tx, sent));
  sent.audience = "representatives";
  sent.period = { start: "2030-01-01", end: "2030-02-01" };
  await suite.db
    .update(persons)
    .set(withFoldedPersonChanges({ displayName: "Changed name" }))
    .where(eq(persons.id, worker));
  const target = (await read()).entries.find((r) => r.entry.entryKind === "out")!.entry.entryId;
  const change = await request(target);
  await run((tx) =>
    backend.approveCorrection(tx, { nodeId, correctionId: change, approverPersonId: manager }),
  );
  const captured = await format();
  expect(captured.audience).toBe("standard");
  expect(captured.period).toEqual(period);
  expect(cells(captured, "sessions")[0]).toMatchObject({
    personName: "María Worker",
    workedMinutes: 480,
  });
  expect(cells(await doc(), "sessions")[0]).toMatchObject({
    personName: "Changed name",
    workedMinutes: 540,
  });
});
it("exports a shift begun on one node and ended on another as one session", async () => {
  const otherNode = await seedNode(suite.db);
  await run((tx) => backend.clockIn(tx, event("2026-01-05T09:00:00Z")));
  await run((tx) => backend.clockOut(tx, { ...event("2026-01-05T17:00:00Z"), nodeId: otherNode }));
  await close();
  const exported = await doc({ personId: worker });
  for (const key of ["sessions", "frozen-sessions"])
    expect(cells(exported, key).map((r) => r.workedMinutes)).toEqual([480]);
});

it("exports empty and open history without inventing a completed session", async () => {
  const empty = await doc();
  expect(cells(empty, "sessions")).toEqual([]);
  expect(cells(empty, "totals")[0]!.workedMinutes).toBe(0);
  await run((tx) => backend.clockIn(tx, event("2026-01-05T09:00:00Z")));
  await run((tx) => backend.breakStart(tx, event("2026-01-05T12:00:00Z")));
  const open = await doc();
  expect(cells(open, "sessions")).toEqual([]);
  expect(cells(open, "history").map((r) => r.entryKind)).toEqual(["Clock in", "Break start"]);
  expect(cells(open, "totals")[0]!.workedMinutes).toBe(0);
});

it("follows a retimed shift out of January into February without duplicate totals", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-31T17:01:00Z"));
  await run((tx) => backend.clockIn(tx, event("2026-01-31T09:00:00Z")));
  await run((tx) => backend.clockOut(tx, event("2026-01-31T17:00:00Z")));
  const original = await read();
  const first = original.entries.find((r) => r.entry.entryKind === "in")!.entry.entryId;
  const last = original.entries.find((r) => r.entry.entryKind === "out")!.entry.entryId;
  vi.setSystemTime(new Date("2026-03-05T12:00:00Z"));
  for (const [target, at] of [
    [last, "2026-02-01T17:00:00Z"],
    [first, "2026-02-01T09:00:00Z"],
  ]) {
    const change = await request(target!, "Boundary correction", worker, at!);
    await run((tx) =>
      backend.approveCorrection(tx, { nodeId, correctionId: change, approverPersonId: manager }),
    );
  }
  const january = await doc();
  const february = await doc({ period: { start: "2026-02-01", end: "2026-03-01" } });
  expect(cells(january, "totals")[0]!.workedMinutes).toBe(0);
  expect(cells(february, "totals")[0]!.workedMinutes).toBe(480);
  expect(cells(february, "sessions").map((r) => r.date)).toEqual(["2026-02-01"]);
  const decisions = cells(february, "history").filter((r) => r.entryKind === "Correction");
  expect(decisions).toHaveLength(4);
  expect(decisions.map((r) => r.recordedAt)).toEqual(Array(4).fill("2026-03-05T12:00:00.000Z"));
  expect(decisions.map((r) => r.nodeId)).toEqual(Array(4).fill(nodeId));
  for (const exported of [january, february])
    expect(cells(exported, "history").map((r) => r.entryId)).toEqual(
      expect.arrayContaining([first, last]),
    );
});
it("keeps recorded DST offsets and elapsed minutes after subtracting a break", async () => {
  await run((tx) => backend.clockIn(tx, { ...event("2026-10-25T00:30:00Z"), offsetMinutes: 120 }));
  await run((tx) =>
    backend.breakStart(tx, { ...event("2026-10-25T01:00:00Z"), offsetMinutes: 60 }),
  );
  await run((tx) => backend.breakEnd(tx, { ...event("2026-10-25T01:30:00Z"), offsetMinutes: 60 }));
  await run((tx) => backend.clockOut(tx, { ...event("2026-10-25T02:30:00Z"), offsetMinutes: 60 }));
  const exported = await doc({ period: { start: "2026-10-01", end: "2026-11-01" } });
  expect(cells(exported, "sessions")[0]).toMatchObject({
    date: "2026-10-25",
    startedAtLocal: "2026-10-25T02:30:00+02:00",
    endedAtLocal: "2026-10-25T03:30:00+01:00",
    startOffsetMinutes: 120,
    endOffsetMinutes: 60,
    breakMinutes: 30,
    workedMinutes: 90,
  });
});
it("adds frozen totals without changing the live working-time export", async () => {
  await day(true);
  const before = await doc();
  expect(cells(before, "totals")).toEqual([{ workedMinutes: 480 }]);
  expect(cells(before, "history")).toHaveLength(2);

  const frozen = await close();
  const after = await doc();
  for (const key of ["totals", "sessions", "history"]) {
    expect(cells(after, key), key).toEqual(cells(before, key));
  }
  expect(cells(after, "closures")).toMatchObject([{ closureId: frozen.id }]);
  expect(cells(after, "frozen-sessions")).toMatchObject([{ workedMinutes: 480 }]);
});

it.each([true, false])(
  "joins equal weekly minutes only within one contract (separate: %s)",
  async (separate) => {
    await day();
    await close();
    const record = await read();
    const first = {
      employmentId: "first",
      from: period.start,
      before: "2026-01-08",
      minutesPerWeek: 420,
      workedMinutes: 480,
      contractedMinutes: 420,
      extraMinutes: separate ? 60 : 0,
      leaveDays: 0,
      publicHolidayDays: 0,
    };
    const second = {
      ...first,
      employmentId: separate ? "second" : "first",
      from: first.before,
      before: "2026-01-15",
      workedMinutes: 0,
      extraMinutes: 0,
    };
    record.closures[0]!.snapshot.summaries = [
      {
        personId: worker,
        summary: null,
        net: {
          workedMinutes: 480,
          contractedMinutes: 840,
          extraMinutes: first.extraMinutes,
          parts: [first, second],
        },
      },
    ];
    const { formatTimeRecordExport } = await import("./record-export.js");
    const exported = formatTimeRecordExport(
      record,
      input({ locale: "en" }),
      new Map([[worker, "Worker"]]),
      "Deli",
      [],
    );
    const rows = cells(exported, "frozen-summaries").slice(1);
    expect(rows).toMatchObject(
      separate
        ? [
            { periodEnd: "2026-01-07", overtimeMinutes: 60 },
            { periodStart: "2026-01-08", overtimeMinutes: 0 },
          ]
        : [
            {
              periodStart: period.start,
              periodEnd: "2026-01-14",
              workedMinutes: 480,
              contractedMinutes: 840,
              overtimeMinutes: 0,
            },
          ],
    );
  },
);

it("keeps the full frozen period and empty and populated summary values", async () => {
  const { seedEmployment } = await import("@waitron/workforce/test/fixtures.js");
  const employmentId = await seedEmployment(suite.db, { personId: worker });
  await suite.db.insert(employmentTerms).values([
    { employmentId, startsOn: period.start, fullTime: false, minutesPerWeek: 420 },
    { employmentId, startsOn: "2026-01-07", fullTime: false, minutesPerWeek: 1200 },
  ]);
  const automaticId = await day(true);
  await day(false, other);
  await run((tx) => backend.clockIn(tx, event("2026-01-07T09:00:00Z")));
  await run((tx) => backend.clockOut(tx, event("2026-01-07T17:00:00Z")));
  await close();
  await run((tx) =>
    backend.confirmAutomaticEntry(tx, {
      nodeId,
      entryId: automaticId,
      workerPersonId: worker,
      origin,
    }),
  );
  const exported = await doc({ period: { start: "2026-01-05", end: "2026-01-06" } });
  expect(cells(exported, "closures")[0]).toMatchObject({
    periodStart: "2026-01-01",
    periodEnd: "2026-01-31",
  });
  expect(cells(exported, "frozen-summaries").find((r) => r.personId === worker)).toMatchObject({
    summaryAvailable: "Yes",
    workedMinutes: 960,
    contractedMinutes: 4646,
    periodStart: period.start,
    periodEnd: "2026-01-31",
    overtimeMinutes: 120,
  });
  expect(cells(exported, "frozen-summaries").filter((r) => r.personId === worker)).toMatchObject([
    { periodStart: period.start, periodEnd: "2026-01-31", workedMinutes: 960 },
    {
      periodStart: "2026-01-01",
      periodEnd: "2026-01-06",
      minutesPerWeek: 420,
      workedMinutes: 480,
      contractedMinutes: 360,
      overtimeMinutes: 120,
    },
    {
      periodStart: "2026-01-07",
      periodEnd: "2026-01-31",
      workedMinutes: 480,
      contractedMinutes: 4286,
      overtimeMinutes: 0,
    },
  ]);
  expect(cells(exported, "frozen-summaries").find((r) => r.personId === other)).toMatchObject({
    summaryAvailable: "No",
    workedMinutes: "",
    contractedMinutes: "",
  });
  expect(exported.sections.some((s) => s.key === "frozen-days")).toBe(false);
  const keys = exported.sections
    .find((s) => s.key === "frozen-summaries")!
    .columns.map((c) => c.key);
  expect(keys).not.toContain("dailyAccrualOvertimeMinutes");
  expect(keys).not.toContain("periodNetOvertimeMinutes");
  expect(cells(exported, "automatic-marks")).toHaveLength(1);
  expect(cells(exported, "automatic-marks")[0]!.entryId).toBe(automaticId);
  expect(cells(exported, "frozen-history").find((r) => r.entryId === automaticId)).toMatchObject({
    automatic: "Yes",
    unconfirmed: "No",
    confirmedByWorker: "No",
  });
  expect(cells(exported, "history").find((r) => r.entryId === automaticId)).toMatchObject({
    automatic: "Yes",
    unconfirmed: "No",
    confirmedByWorker: "Yes",
  });
  expect(
    cells(exported, "frozen-sessions")
      .filter((r) => r.personId === worker)
      .map((r) => r.date),
  ).toEqual(["2026-01-05", "2026-01-07"]);
  expect(
    cells(exported, "sessions")
      .filter((r) => r.personId === worker)
      .map((r) => r.date),
  ).toEqual(["2026-01-05"]);
});
it("selects only declared scalar keys even when live and frozen objects gain data", async () => {
  await day();
  await close();
  const captured: TimeRecord = structuredClone(await read());
  const extra = {
    email: "EXTRA-EMAIL-CANARY",
    nationalId: "EXTRA-ID-CANARY",
    profile: { telephone: "EXTRA-PHONE-CANARY" },
  };
  for (const value of [captured, ...captured.closures.map((c) => c.snapshot)]) {
    Object.assign(value, extra);
    for (const row of value.entries) {
      Object.assign(row, extra);
      Object.assign(row.entry, extra);
      Object.assign(row.author, extra);
    }
  }
  const { formatTimeRecordExport } = await import("./record-export.js");
  const exported = formatTimeRecordExport(
    captured,
    input({ audience: "representatives" }),
    new Map([[worker, "María Worker"]]),
    "Deli",
    [],
  );
  const text = JSON.stringify(exported);
  for (const value of ["EXTRA-EMAIL-CANARY", "EXTRA-ID-CANARY", "EXTRA-PHONE-CANARY"])
    expect(text).not.toContain(value);
  for (const section of exported.sections) {
    for (const row of section.rows)
      expect(Object.keys(row.cells).sort()).toEqual(section.columns.map((c) => c.key).sort());
    expect(new Set(section.rows.map((r) => r.key)).size).toBe(section.rows.length);
  }
  expect(cells(exported, "history")[0]).toMatchObject({
    personName: "María Worker",
    entryKind: "Clock in",
    eventAtLocal: "2026-01-05T09:00:00+00:00",
  });
});
it("retains unknown actor references instead of dropping their decisions", async () => {
  const target = await day();
  const change = await request(target);
  await run((tx) =>
    backend.approveCorrection(tx, { nodeId, correctionId: change, approverPersonId: manager }),
  );
  const { formatTimeRecordExport } = await import("./record-export.js");
  const exported = formatTimeRecordExport(
    await read(),
    input({ locale: "es" }),
    new Map([[worker, "María Worker"]]),
    "Deli",
    [],
  );
  expect(cells(exported, "history").find((r) => r.authorPersonId === manager)).toMatchObject({
    authorName: "Persona desconocida",
    correctsEntryId: target,
  });
});

it.each([
  ["gl-ES", "Por riba do contratado (minutos)"],
  ["ca-ES", "Per sobre del contracte (minuts)"],
  ["ca-ES-valencia", "Per sobre del contracte (minuts)"],
] as const)("labels the monthly excess in %s", async (locale, label) => {
  const exported = await doc({ locale });
  const summary = exported.sections.find((s) => s.key === "frozen-summaries")!;
  expect(summary.columns.find((c) => c.key === "overtimeMinutes")!.label).toBe(label);
});
it.each([
  {
    locale: "gl-ES",
    holders: ["Persoa traballadora", "Representantes legais", "Inspección de Traballo"],
  },
  { locale: "en", holders: ["Worker", "Legal representatives", "Labour inspectorate"] },
  {
    locale: "es",
    holders: ["Persona trabajadora", "Representantes legales", "Inspección de Trabajo"],
  },
  {
    locale: "ca-ES",
    holders: ["Persona treballadora", "Representants legals", "Inspecció de Treball"],
  },
  {
    locale: "ca-ES-valencia",
    holders: ["Persona treballadora", "Representants legals", "Inspecció de Treball"],
  },
] as const)("exports access-holder labels for $locale", async ({ locale, holders }) => {
  const exported = await doc({ locale });
  expect(cells(exported, "metadata").map((row) => row.accessHolder)).toEqual(holders);
});
it.each([
  {
    locale: "en",
    audience: "Standard",
    entryKinds: ["Clock in", "Clock out", "Correction", "Correction"],
    worker: "Worker",
    manager: "Manager",
    requested: "Requested",
    approved: "Approved",
    yes: "Yes",
    no: "No",
  },
  {
    locale: "es",
    audience: "Estándar",
    entryKinds: ["Entrada", "Salida", "Corrección", "Corrección"],
    worker: "Persona trabajadora",
    manager: "Responsable",
    requested: "Solicitado",
    approved: "Aprobado",
    yes: "Sí",
    no: "No",
  },
  {
    locale: "gl-ES",
    audience: "Estándar",
    entryKinds: ["Entrada", "Saída", "Corrección", "Corrección"],
    worker: "Persoa traballadora",
    manager: "Responsable",
    requested: "Solicitado",
    approved: "Aprobado",
    yes: "Si",
    no: "Non",
  },
  {
    locale: "ca-ES",
    audience: "Estàndard",
    entryKinds: ["Entrada", "Sortida", "Correcció", "Correcció"],
    worker: "Persona treballadora",
    manager: "Responsable",
    requested: "Sol·licitat",
    approved: "Aprovat",
    yes: "Sí",
    no: "No",
  },
  {
    locale: "ca-ES-valencia",
    audience: "Estàndard",
    entryKinds: ["Entrada", "Eixida", "Correcció", "Correcció"],
    worker: "Persona treballadora",
    manager: "Responsable",
    requested: "Sol·licitat",
    approved: "Aprovat",
    yes: "Sí",
    no: "No",
  },
] as const)("writes every coded value in words for $locale", async (words) => {
  const target = await day();
  const change = await request(target);
  const answer = await run((tx) =>
    backend.approveCorrection(tx, { nodeId, correctionId: change, approverPersonId: manager }),
  );
  const exported = await doc({ locale: words.locale });
  expect(cells(exported, "metadata")[0]!.audience).toBe(words.audience);
  const history = cells(exported, "history");
  expect(history.map((r) => r.entryKind)).toEqual(words.entryKinds);
  const byId = (id: string) => history.find((r) => r.entryId === id)!;
  expect(byId(target)).toMatchObject({
    authorKind: words.worker,
    correctionDirection: "",
    effective: words.no,
    automatic: words.no,
  });
  expect(byId(change)).toMatchObject({
    correctionDirection: words.worker,
    correctionStatus: words.requested,
    missingEntryKind: "",
  });
  expect(byId(answer)).toMatchObject({
    authorKind: words.manager,
    correctionStatus: words.approved,
    corrected: words.yes,
  });
  const values = rows(exported).flatMap((r) => Object.values(r));
  for (const code of [true, false, null, "standard", "worker", "manager", "in", "out"])
    expect(values).not.toContain(code);
});
it.each([
  { locale: "gl-ES", worker: "Persoa traballadora", requested: "Solicitado" },
  { locale: "en", worker: "Worker", requested: "Requested" },
  { locale: "es", worker: "Persona trabajadora", requested: "Solicitado" },
  { locale: "ca-ES", worker: "Persona treballadora", requested: "Sol·licitat" },
  { locale: "ca-ES-valencia", worker: "Persona treballadora", requested: "Sol·licitat" },
] as const)("leaves code-shaped free text as written for $locale", async (words) => {
  await suite.db
    .update(persons)
    .set(withFoldedPersonChanges({ displayName: "worker" }))
    .where(eq(persons.id, worker));
  const change = await request(await day(), "approved");
  const exported = await doc({ locale: words.locale });
  expect(cells(exported, "history").find((r) => r.entryId === change)).toMatchObject({
    reason: "approved",
    personName: "worker",
    authorName: "worker",
    authorKind: words.worker,
    correctionStatus: words.requested,
  });
});
it.each([
  {
    locale: "ca-ES",
    automatic:
      "Les sortides automàtiques compten immediatament. La confirmació de la persona es mostra per separat.",
    representatives:
      "Aquesta versió omet els motius en text lliure i les dades de contacte. Conserva els noms i les referències dels registres.",
    correctsEntry: "Corregeix el fitxatge",
  },
  {
    locale: "ca-ES-valencia",
    automatic:
      "Les eixides automàtiques compten immediatament. La confirmació de la persona es mostra per separat.",
    representatives:
      "Esta versió omet els motius en text lliure i les dades de contacte. Conserva els noms i les referències dels registres.",
    correctsEntry: "Corregix el fitxatge",
  },
] as const)("titles the representatives' record and its sections in $locale", async (words) => {
  await request(await day());
  const exported = await doc({ locale: words.locale, audience: "representatives" });
  expect(exported.locale).toBe(words.locale);
  expect(exported.title).toBe("Registre de jornada");
  expect(exported.notes).toEqual([
    "Els totals pagats poden incloure descansos; les pauses registrades continuen visibles.",
    "S’inclouen la data inicial i la final. Els noms són els actuals.",
    words.automatic,
    words.representatives,
  ]);
  expect(cells(exported, "metadata")[0]!.audience).toBe("Representants");
  expect(exported.sections.map((section) => section.title)).toEqual([
    "Dades del registre",
    "Total completat",
    "Aprovació de la jornada",
    "Treball completat",
    "Historial de fitxatges i decisions",
    "Períodes tancats",
    "Fitxatges vinculats a tancaments",
    "Treball registrat al tancament",
    "Historial registrat al tancament",
    "Resums registrats al tancament",
    "Fitxatges automàtics al tancament",
    "Canvis posteriors al tancament",
  ]);
  expect(
    exported.sections.find((section) => section.key === "history")!.columns.map((c) => c.label),
  ).toContain(words.correctsEntry);
});
it("names the venue once and gives entries and closures no workplace column", async () => {
  await day();
  await close();
  const english = await doc({ locale: "en" });
  const metadata = english.sections.find((s) => s.key === "metadata")!;
  expect(metadata.columns.map((c) => c.key)).toEqual([
    "venueName",
    "periodStart",
    "periodEnd",
    "audience",
    "retainUntil",
    "accessHolder",
  ]);
  expect(metadata.columns.slice(0, 3).map((c) => c.label)).toEqual(["Workplace", "From", "To"]);
  expect(cells(english, "metadata")[0]!.periodEnd).toBe("2026-01-31");
  expect(cells(english, "metadata")[0]!.venueName).toBe("Deli");
  for (const key of ["history", "frozen-history", "closures"])
    expect(english.sections.find((s) => s.key === key)!.columns.map((c) => c.key)).not.toContain(
      "extra",
    );
  expect(english.notes.filter((note) => note.includes("Chain position"))).toEqual([]);
  const spanish = await doc({ locale: "es" });
  expect(spanish.sections.find((s) => s.key === "metadata")!.columns[0]!.label).toBe(
    "Centro de trabajo",
  );
});

it.each([
  {
    locale: "en",
    daily: "Above daily target (minutes)",
    period: "Above period target (minutes)",
    reference: "Above contract (minutes)",
  },
  {
    locale: "es",
    daily: "Sobre el objetivo diario (minutos)",
    period: "Sobre el objetivo del período (minutos)",
    reference: "Por encima de lo contratado (minutos)",
  },
] as const)(
  "describes a part-time worker's excess without classifying it as overtime in $locale",
  async ({ locale, daily, period, reference }) => {
    await day();
    await close();
    const before = (await read()).closures[0]!;
    const record = await read();
    record.closures[0]!.snapshot.summaries = [
      {
        personId: worker,
        summary: {
          workedMinutes: 480,
          contractedMinutes: 5314,
          dailyAccrualOvertimeMinutes: 240,
          periodNetOvertimeMinutes: 0,
          overtimeMinutes: 240,
          days: [
            {
              workDate: "2026-01-05",
              workedMinutes: 480,
              contractedTargetMinutes: 240,
              overtimeMinutes: 240,
            },
          ],
        },
      },
    ];
    const february = { start: before.period.end, end: "2026-03-01" };
    const { seedEmployment } = await import("@waitron/workforce/test/fixtures.js");
    const employmentId = await seedEmployment(suite.db, { personId: worker });
    await suite.db
      .insert(employmentTerms)
      .values({ employmentId, startsOn: february.start, fullTime: false, minutesPerWeek: 1200 });
    await close(february, "2026-03-01T06:00:00Z");
    const next = await run((tx) => backend.timeRecord(tx, { period: february, personId: worker }));
    record.closures.push(...next.closures);
    const { formatTimeRecordExport } = await import("./record-export.js");
    const exported = formatTimeRecordExport(
      record,
      input({
        personId: worker,
        locale,
        period: { start: before.period.start, end: february.end },
      }),
      new Map([[worker, "María Worker"]]),
      "Deli",
      [],
    );
    expect(cells(exported, "frozen-summaries")).toHaveLength(2);
    expect(cells(exported, "frozen-summaries")[1]).toMatchObject({
      minutesPerWeek: 1200,
      periodStart: february.start,
      periodEnd: "2026-02-28",
      contractedMinutes: 4800,
      overtimeMinutes: 0,
    });
    const summary = exported.sections.find((s) => s.key === "frozen-summaries")!;
    expect(summary.columns.find((c) => c.key === "dailyAccrualOvertimeMinutes")!.label).toBe(daily);
    expect(summary.columns.find((c) => c.key === "periodNetOvertimeMinutes")!.label).toBe(period);
    expect(summary.columns.find((c) => c.key === "overtimeMinutes")!.label).toBe(reference);
    const dailySection = exported.sections.find((s) => s.key === "frozen-days")!;
    expect(dailySection.columns.find((c) => c.key === "contractedTargetMinutes")!.label).toBe(
      locale === "es" ? "Objetivo diario (minutos)" : "Daily target minutes",
    );
    expect(dailySection.columns.find((c) => c.key === "overtimeMinutes")!.label).toBe(daily);
    expect(summary.rows[0]!.cells).toMatchObject({
      workedMinutes: 480,
      contractedMinutes: 5314,
      dailyAccrualOvertimeMinutes: 240,
      periodNetOvertimeMinutes: 0,
      overtimeMinutes: 240,
    });
    expect(dailySection.rows[0]!.cells).toMatchObject({
      workedMinutes: 480,
      contractedTargetMinutes: 240,
      overtimeMinutes: 240,
    });
    expect(cells(exported, "closures")[0]!.closureHash).toBe(before.closureHash);
    expect((await read()).closures[0]).toEqual(before);
  },
);

it.each([
  { counts: true, workedMinutes: 400 },
  { counts: false, workedMinutes: 380 },
])(
  "keeps January at $workedMinutes minutes on screen and in the export after a break change",
  async ({ counts, workedMinutes }) => {
    await withTransaction(suite.db, (tx) =>
      setBreakRule(tx, { minutes: 20, overMinutes: 300, counts }),
    );
    for (const [kind, at] of [
      ["clockIn", "09:00"],
      ["breakStart", "12:00"],
      ["breakEnd", "12:20"],
      ["clockOut", "15:40"],
    ] as const)
      await run((tx) => backend[kind](tx, event(`2026-01-05T${at}:00Z`)));
    const value = await doc();
    expect(cells(value, "sessions")[0]).toMatchObject({ workedMinutes, breakMinutes: 20 });
    const screen = () =>
      run(async (tx) =>
        readAttendanceDay(
          tx,
          { personId: worker, date: "2026-01-05" },
          await readPaidBreakPolicy(tx),
        ),
      );
    expect((await screen()).record.sessions[0]).toMatchObject({ workedMinutes, breakMinutes: 20 });
    await close();
    await run((tx) => setBreakRule(tx, { minutes: 20, overMinutes: 300, counts: !counts }));
    expect
      .soft((await screen()).record.sessions[0])
      .toMatchObject({ workedMinutes, breakMinutes: 20 });
    expect(cells(await doc(), "sessions")[0]).toMatchObject({ workedMinutes, breakMinutes: 20 });
  },
);
it.each([
  ["en", "Paid totals may include breaks; recorded pauses stay visible."],
  ["es", "Los totales pagados pueden incluir descansos; las pausas registradas siguen visibles."],
] as const)("explains paid and recorded breaks in the %s export", async (locale, note) => {
  expect((await doc({ locale })).notes).toContain(note);
});
