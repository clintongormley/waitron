import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { beforeEach, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { CORE_MIGRATIONS, saveVenueFields, withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedTaxpayer } from "@waitron/db/testing/seed.js";

import { jobOrigin } from "@waitron/shared";
import { seedFixtureVenue, seedEmployment } from "../test/fixtures.js";
import * as api from "./index.js";
import { computeClosureHash } from "./pay-period-chain.js";
import { recordInPeriod } from "./record-period.js";
import { projectTimeRecord } from "./record-projection.js";
import { readRecordedEntries } from "./record-reads.js";
const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, api.WORKFORCE_MIGRATIONS],
});
const run = <T>(body: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, body);
const backend = new api.WorkforceBackend();
const origin = jobOrigin("dashboard");
const period = { start: "2026-10-01", end: "2026-11-01" };
const clock = { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] };
let employmentId: string, nodeId: string, worker: string, manager: string, other: string;
beforeEach(async () => {
  await seedTaxpayer(suite.db);
  await seedFixtureVenue(suite.db);
  nodeId = await seedNode(suite.db);
  const rows = await seedPersons(suite.db, [
    { displayName: "Worker", pinHash: "scrypt$00$00", role: "staff" },
    { displayName: "Manager", pinHash: "scrypt$00$00", role: "manager" },
    { displayName: "Other", pinHash: "scrypt$00$00", role: "staff" },
  ]);
  [worker, manager, other] = rows.map((r) => r.id) as [string, string, string];
  employmentId = await seedEmployment(suite.db, { personId: worker });
  await suite.db
    .insert(api.employmentTerms)
    .values({ employmentId, startsOn: "2026-01-01", fullTime: true, minutesPerWeek: 2400 });
});
const event = (at: string, personId = worker) => ({
  nodeId,
  personId,
  at,
  offsetMinutes: 0,
  origin,
});
const close = (patch: Partial<Parameters<typeof api.closePayPeriod>[1]> = {}) =>
  run((tx) =>
    api.closePayPeriod(tx, {
      paidBreakPolicy: null,
      nodeId,
      period,
      clock,
      now: "2026-11-01T05:00:00Z",
      origin,
      ...patch,
    }),
  );
it("counts a next-month local-day automatic end only when that next month closes", async () => {
  await run((tx) => backend.clockIn(tx, { ...event("2026-10-31T23:30:00Z"), offsetMinutes: 60 }));
  const openEntryId = (await suite.db.select().from(api.timeEntries))[0]!.id;
  const entryId = await run((tx) =>
    backend.recordAutomaticClose(tx, {
      ...event("2026-11-01T04:00:00Z"),
      offsetMinutes: 60,
      openEntryId,
    }),
  );
  const entries = await suite.db.select().from(api.timeEntries);
  const chain = await api.readChain(suite.db, { nodeId });
  const october = await close();
  expect(october.snapshot.markedAutomaticEntryIds).toEqual([]);
  expect(october.snapshot.sessions).toEqual([]);
  expect(
    (await suite.db.select().from(api.timeEntries)).filter((e) => e.entryKind === "confirmation"),
  ).toEqual([]);
  const november = await close({
    period: { start: "2026-11-01", end: "2026-12-01" },
    now: "2026-12-01T05:00:00Z",
  });
  expect(november.snapshot.markedAutomaticEntryIds).toEqual([entryId]);
  expect(november.snapshot.sessions.map((s) => [s.workDate, s.workedMinutes])).toEqual([
    ["2026-11-01", 270],
  ]);
  expect(await suite.db.select().from(api.timeEntries)).toEqual(entries);
  expect(await api.readChain(suite.db, { nodeId })).toEqual(chain);
});
async function open(personId = worker) {
  await run((tx) => backend.clockIn(tx, event("2026-10-05T09:00:00Z", personId)));
  return (
    await suite.db.select().from(api.timeEntries).where(eq(api.timeEntries.personId, personId))
  ).at(-1)!.id;
}
async function automatic(personId = worker) {
  const openEntryId = await open(personId);
  return run((tx) =>
    backend.recordAutomaticClose(tx, { ...event("2026-10-05T17:00:00Z", personId), openEntryId }),
  );
}
it("refuses one second before Madrid cutover and writes at the exact boundary", async () => {
  await expect(close({ now: "2026-11-01T04:59:59Z" })).rejects.toMatchObject({
    code: "pay_period.not_due",
    params: { closeAt: "2026-11-01T05:00:00.000Z" },
  });
  expect(await suite.db.select().from(api.payPeriodClosures)).toEqual([]);
  expect((await close()).scheduledCloseAt).toBe("2026-11-01T05:00:00.000Z");
});
it("resolves a boundary on the DST change day", async () => {
  const dstClock = { ...clock, timeZone: "America/Havana" };
  await expect(close({ clock: dstClock, now: "2026-11-01T10:59:59Z" })).rejects.toMatchObject({
    code: "pay_period.not_due",
    params: { closeAt: "2026-11-01T11:00:00.000Z" },
  });
  expect((await close({ clock: dstClock, now: "2026-11-01T11:00:00Z" })).scheduledCloseAt).toBe(
    "2026-11-01T11:00:00.000Z",
  );
});
it("uses a dated cutover change stored with the frozen closure", async () => {
  const changed = {
    ...clock,
    cutoverChanges: [{ effectiveBusinessDay: "2026-11-01", dayCutover: "07:00" }],
  };
  await expect(close({ clock: changed })).rejects.toMatchObject({
    code: "pay_period.not_due",
    params: { closeAt: "2026-11-01T06:00:00.000Z" },
  });
  const result = await close({ clock: changed, now: "2026-11-01T06:00:00Z" });
  expect(result.clock).toEqual(changed);
});
it("freezes an already counted automatic end without a worker response or changed author", async () => {
  const entryId = await automatic();
  expect(
    (await run((tx) => backend.timeRecord(tx, { period, personId: worker }))).sessions.map(
      (s) => s.workedMinutes,
    ),
  ).toEqual([480]);
  const frozen = await close();
  expect(frozen.snapshot.sessions[0]!.workedMinutes).toBe(480);
  expect(frozen.snapshot.markedAutomaticEntryIds).toEqual([entryId]);
  expect(frozen.snapshot.entries.find((e) => e.entry.entryId === entryId)).toMatchObject({
    author: { kind: "automatic", personId: null },
    confirmed: true,
    confirmedByWorker: false,
    effective: true,
  });
  expect(frozen.snapshot.summaries[0]!.net).toMatchObject({ workedMinutes: 480 });
  const record = await run((tx) => backend.timeRecord(tx, { period, personId: worker }));
  expect(record.sessions[0]!.workedMinutes).toBe(480);
  expect(record.closedPeriodImpacts).toEqual([]);
  expect(record.entries.find((e) => e.entry.entryId === entryId)).toMatchObject({
    confirmed: true,
    confirmedByWorker: false,
    author: { kind: "automatic", personId: null },
  });
  expect(
    (
      await run((tx) =>
        api.readPersonHours(tx, {
          personId: worker,
          selection: { kind: "month", date: period.start },
          clock: { timeZone: "UTC", dayCutover: "06:00", cutoverChanges: [] },
          now: new Date("2026-12-31T12:00Z"),
        }),
      )
    ).workedMinutes,
  ).toBe(480);
  expect(api.verifyChain(await api.readChain(suite.db, { nodeId }))).toEqual({
    ok: true,
  });
  expect(api.verifyPayPeriodClosures([frozen])).toEqual({ ok: true });
});
it("freezes the same boundary-crossing history as the full period read", async () => {
  await run(async (tx) => {
    await backend.clockIn(tx, event("2026-09-28T09:00:00Z"));
    await backend.clockOut(tx, event("2026-09-28T17:00:00Z"));
    await backend.clockIn(tx, event("2026-09-30T20:00:00Z"));
    await backend.clockOut(tx, event("2026-09-30T23:30:00Z"));
  });
  const target = (
    await suite.db
      .select()
      .from(api.timeEntries)
      .where(eq(api.timeEntries.eventAt, "2026-09-30T23:30:00.000Z"))
  )[0]!.id;
  const decision = await run(async (tx) => {
    const request = await backend.requestCorrection(tx, {
      nodeId,
      correctsEntryId: target,
      at: "2026-10-01T16:30:00Z",
      offsetMinutes: 0,
      reason: "Worked into October",
      actorPersonId: worker,
      origin,
    });
    return backend.approveCorrection(tx, {
      nodeId,
      correctionId: request,
      approverPersonId: manager,
    });
  });
  await run((tx) => backend.clockIn(tx, event("2026-10-31T22:00:00Z")));
  const openEntryId = (
    await suite.db
      .select()
      .from(api.timeEntries)
      .where(eq(api.timeEntries.eventAt, "2026-10-31T22:00:00.000Z"))
  )[0]!.id;
  const edge = await run(async (tx) => {
    const entryId = await backend.recordAutomaticClose(tx, {
      ...event("2026-11-01T02:00:00Z"),
      openEntryId,
    });
    await backend.clockIn(tx, event("2026-11-02T09:00:00Z"));
    await backend.clockOut(tx, event("2026-11-02T17:00:00Z"));
    return entryId;
  });

  const full = recordInPeriod(projectTimeRecord(await readRecordedEntries(suite.db, {})), period);
  expect(full.sessions.map((session) => session.workedMinutes)).toEqual([240]);
  expect(full.entries.map((row) => row.entry.entryId)).toEqual(
    expect.arrayContaining([target, decision, openEntryId, edge]),
  );
  const snapshot = {
    sessions: full.sessions,
    entries: full.entries,
    summaries: [
      {
        personId: worker,
        summary: null,
        net: {
          workedMinutes: 240,
          contractedMinutes: 10629,
          extraMinutes: 0,
          parts: [
            {
              employmentId,
              from: period.start,
              before: period.end,
              minutesPerWeek: 2400,
              workedMinutes: 240,
              contractedMinutes: 10629,
              extraMinutes: 0,
              publicHolidayDays: 0,
              leaveDays: 0,
            },
          ],
        },
      },
    ],
    missingHolidayYear: true as const,
    markedAutomaticEntryIds: [edge],
  };
  const closure = await close();
  expect(closure.snapshot).toEqual(snapshot);
  expect(closure.snapshot.markedAutomaticEntryIds).toEqual([edge]);
  expect(closure.closureHash).toBe(computeClosureHash({ ...closure, snapshot }));
});
it("keeps open no-activity shifts uncounted and visible", async () => {
  const entryId = await open();
  const frozen = await close();
  expect(frozen.snapshot.sessions).toEqual([]);
  expect(frozen.snapshot.entries.map((e) => e.entry.entryId)).toEqual([entryId]);
  expect(frozen.snapshot.markedAutomaticEntryIds).toEqual([]);
});
it("retains actual time without an employment and uses a null summary", async () => {
  await automatic(other);
  const frozen = await close();
  expect(frozen.snapshot.sessions[0]!.workedMinutes).toBe(480);
  expect(frozen.snapshot.summaries).toContainEqual({ personId: other, summary: null, net: null });
  expect(
    (await run((tx) => backend.timeRecord(tx, { personId: other, period }))).sessions.map(
      (row) => row.workedMinutes,
    ),
  ).toEqual([480]);
});
it("does not append another marker for an already confirmed automatic end", async () => {
  const entryId = await automatic();
  await run((tx) =>
    backend.confirmAutomaticEntry(tx, { nodeId, entryId, workerPersonId: worker, origin }),
  );
  const frozen = await close();
  expect(frozen.snapshot.sessions[0]!.workedMinutes).toBe(480);
  expect(frozen.snapshot.markedAutomaticEntryIds).toEqual([]);
  expect(
    (await suite.db.select().from(api.timeEntries)).filter((e) => e.entryKind === "confirmation"),
  ).toHaveLength(1);
});
it("replays the original snapshot after clock and pay period settings change without appending", async () => {
  await automatic();
  const frozen = await close();
  const rows = await suite.db.select().from(api.timeEntries);
  await run((tx) => api.setPayPeriodSettings(tx, { frequency: "weekly", anchorDate: null }));
  expect(
    await close({
      clock: { ...clock, dayCutover: "08:00" },
    }),
  ).toEqual(frozen);
  expect(await suite.db.select().from(api.timeEntries)).toEqual(rows);
});
it("serialises simultaneous closes into one closure without changing the clock record", async () => {
  await automatic();
  const entries = await suite.db.select().from(api.timeEntries);
  const [first, second] = await Promise.all([close(), close()]);
  expect(second).toEqual(first);
  expect(await suite.db.select().from(api.payPeriodClosures)).toHaveLength(1);
  expect(await suite.db.select().from(api.timeEntries)).toEqual(entries);
});
it("closes a period once for the venue", async () => {
  const first = await close();
  const secondNode = await seedNode(suite.db);
  const again = await close({ nodeId: secondNode });
  expect(again.id).toBe(first.id);
  expect(await api.readPayPeriodClosures(suite.db, { period })).toHaveLength(1);
  const february = await close({
    period: { start: "2026-11-01", end: "2026-12-01" },
    now: "2026-12-01T05:00:00Z",
  });
  expect(february.sequenceNo).toBe(2);
});
it("allows a close to retry after the frozen snapshot is refused", async () => {
  await automatic();
  const entries = await suite.db.select().from(api.timeEntries);
  await suite.db.execute(sql`CREATE TRIGGER test_refuse_closure BEFORE INSERT ON pay_period_closures
    BEGIN SELECT RAISE(ABORT, 'test closure failure'); END`);
  try {
    await expect(close()).rejects.toThrow(/test closure failure/);
  } finally {
    await suite.db.execute(sql`DROP TRIGGER test_refuse_closure`);
  }
  expect(await suite.db.select().from(api.payPeriodClosures)).toEqual([]);
  expect((await close()).snapshot.sessions[0]!.workedMinutes).toBe(480);
  expect(await suite.db.select().from(api.timeEntries)).toEqual(entries);
});
it("records a late automatic end as a change to the frozen totals", async () => {
  const openEntryId = await open();
  const frozen = await close();
  const entryId = await run((tx) =>
    backend.recordAutomaticClose(tx, { ...event("2026-10-05T17:00:00Z"), openEntryId }),
  );
  const rows = await suite.db.select().from(api.timeEntries);
  expect(rows.map(({ id, entryKind }) => [id, entryKind])).toEqual([
    [openEntryId, "in"],
    [entryId, "out"],
  ]);
  const record = await run((tx) => backend.timeRecord(tx, { period, personId: worker }));
  expect(record.sessions[0]!.workedMinutes).toBe(480);
  expect(record.closedPeriodImpacts).toEqual([
    {
      closureId: frozen.id,
      personId: worker,
      beforeWorkedMinutes: 0,
      afterWorkedMinutes: 480,
      deltaWorkedMinutes: 480,
    },
  ]);
  await expect(
    run((tx) =>
      backend.recordAutomaticClose(tx, { ...event("2026-10-05T17:00:00Z"), openEntryId }),
    ),
  ).rejects.toMatchObject({ code: "attendance.not_pending" });
  expect(await suite.db.select().from(api.timeEntries)).toEqual(rows);
  expect(await close()).toEqual(frozen);
});
it("keeps frozen totals and permits a retry when a late automatic end is refused", async () => {
  const openEntryId = await open();
  const frozen = await close();
  const entries = await suite.db.select().from(api.timeEntries);
  await suite.db.execute(
    sql`CREATE TRIGGER test_refuse_late_end BEFORE INSERT ON time_entries WHEN NEW.entry_kind='out' BEGIN SELECT RAISE(ABORT,'test late end failure'); END`,
  );
  try {
    await expect(
      run((tx) =>
        backend.recordAutomaticClose(tx, { ...event("2026-10-05T17:00:00Z"), openEntryId }),
      ),
    ).rejects.toThrow(/test late end failure/);
  } finally {
    await suite.db.execute(sql`DROP TRIGGER test_refuse_late_end`);
  }
  expect(await suite.db.select().from(api.timeEntries)).toEqual(entries);
  const id = await run((tx) =>
    backend.recordAutomaticClose(tx, { ...event("2026-10-05T17:00:00Z"), openEntryId }),
  );
  expect((await suite.db.select().from(api.timeEntries)).at(-1)?.id).toBe(id);
  expect(await close()).toEqual(frozen);
});
it("keeps a closed 480 frozen after a later accepted 540 and worker confirmation", async () => {
  const entryId = await automatic();
  const frozen = await close();
  const request = await run((tx) =>
    backend.proposeCorrection(tx, {
      nodeId,
      correctsEntryId: entryId,
      at: "2026-10-05T18:00:00Z",
      offsetMinutes: 0,
      reason: "Later departure",
      actorPersonId: manager,
      origin,
    }),
  );
  await run((tx) =>
    backend.acceptCorrection(tx, { nodeId, correctionId: request, actorPersonId: worker, origin }),
  );
  await run((tx) =>
    backend.confirmAutomaticEntry(tx, { nodeId, entryId, workerPersonId: worker, origin }),
  );
  const record = await run((tx) => backend.timeRecord(tx, { period, personId: worker }));
  expect(record.sessions[0]!.workedMinutes).toBe(540);
  expect(record.closures[0]!.snapshot.sessions[0]!.workedMinutes).toBe(480);
  expect(record.closedPeriodImpacts).toEqual([
    {
      closureId: frozen.id,
      personId: worker,
      beforeWorkedMinutes: 480,
      afterWorkedMinutes: 540,
      deltaWorkedMinutes: 60,
    },
  ]);
  expect(await close()).toEqual(frozen);
});
it("carries a closed month's increase once and rolls back the carried minutes after reversal", async () => {
  const target = await automatic();
  const october = await close();
  const correct = async (correctsEntryId: string, at: string) => {
    const proposal = await run((tx) =>
      backend.proposeCorrection(tx, {
        nodeId,
        correctsEntryId,
        at,
        offsetMinutes: 0,
        reason: "Corrected finish",
        actorPersonId: manager,
        origin,
      }),
    );
    return run((tx) =>
      backend.acceptCorrection(tx, {
        nodeId,
        correctionId: proposal,
        actorPersonId: worker,
        origin,
      }),
    );
  };
  const later = await correct(target, "2026-10-05T18:00:00Z");
  const november = { start: "2026-11-01", end: "2026-12-01" };
  const novemberClose = await close({ period: november, now: "2026-12-01T05:00:00Z" });
  expect(novemberClose.snapshot.sessions).toEqual([]);
  expect(novemberClose.snapshot.adjustments).toEqual([
    { personId: worker, sourcePeriodStart: "2026-10-01", workedMinutes: 60 },
  ]);
  expect(await api.readPayPeriodClosures(suite.db, { period: november })).toEqual([novemberClose]);

  const december = await close({
    period: { start: "2026-12-01", end: "2027-01-01" },
    now: "2027-01-01T05:00:00Z",
  });
  expect(december.snapshot).not.toHaveProperty("adjustments");

  await correct(later, "2026-10-05T17:00:00Z");
  const january = await close({
    period: { start: "2027-01-01", end: "2027-02-01" },
    now: "2027-02-01T05:00:00Z",
  });
  expect(january.snapshot.adjustments).toEqual([
    { personId: worker, sourcePeriodStart: "2026-10-01", workedMinutes: -60 },
  ]);
  const february = await close({
    period: { start: "2027-02-01", end: "2027-03-01" },
    now: "2027-03-01T05:00:00Z",
  });
  expect(february.snapshot).not.toHaveProperty("adjustments");
  expect(await close()).toEqual(october);
  expect(await close({ period: november, now: "2027-02-01T05:00:00Z" })).toEqual(novemberClose);
});
it.each([
  { start: "2026-10-02", end: "2026-11-01" },
  { start: "2026-10-01", end: "2026-10-15" },
  { start: "bad", end: "2026-11-01" },
  null,
])("refuses a non-cadence or malformed period %j", async (bad) => {
  await expect(close({ period: bad as typeof period })).rejects.toMatchObject({
    code: "pay_period.invalid",
  });
  expect(await suite.db.select().from(api.payPeriodClosures)).toEqual([]);
});
it("refuses a newly configured period overlapping an already closed month", async () => {
  await close();
  await run((tx) => api.setPayPeriodSettings(tx, { frequency: "weekly", anchorDate: null }));
  await expect(close({ period: { start: "2026-10-05", end: "2026-10-12" } })).rejects.toMatchObject(
    { code: "pay_period.invalid" },
  );
});
it("freezes missing-entry requests and competing disputes without inventing a session", async () => {
  const missing = await run((tx) =>
    backend.requestCorrection(tx, {
      nodeId,
      personId: worker,
      missingEntryKind: "in",
      at: "2026-10-05T09:00:00Z",
      offsetMinutes: 0,
      reason: "Forgot to clock in",
      actorPersonId: worker,
      origin,
    }),
  );
  const proposal = await run((tx) =>
    backend.proposeCorrection(tx, {
      nodeId,
      personId: other,
      missingEntryKind: "in",
      at: "2026-10-05T10:00:00Z",
      offsetMinutes: 0,
      reason: "Worked that morning",
      actorPersonId: manager,
      origin,
    }),
  );
  const dispute = await run((tx) =>
    backend.disagreeCorrection(tx, {
      nodeId,
      correctionId: proposal,
      actorPersonId: other,
      origin,
      reason: "I did not work then",
    }),
  );
  const frozen = await close();
  expect(frozen.snapshot.sessions).toEqual([]);
  expect(frozen.snapshot.entries.map((e) => e.entry.entryId)).toEqual([missing, proposal, dispute]);
  expect(frozen.snapshot.entries.find((e) => e.entry.entryId === missing)).toMatchObject({
    effective: false,
    entry: { correctionStatus: "requested", extension: { missingEntryKind: "in" } },
  });
  expect(frozen.snapshot.entries.find((e) => e.entry.entryId === dispute)).toMatchObject({
    effective: false,
    disputed: true,
    entry: { correctionReason: "I did not work then" },
  });
});
it("freezes accepted missing clock-in and clock-out entries with their requests", async () => {
  for (const [missingEntryKind, at] of [
    ["in", "2026-10-05T09:00:00Z"],
    ["out", "2026-10-05T17:00:00Z"],
  ] as const) {
    const request = await run((tx) =>
      backend.requestCorrection(tx, {
        nodeId,
        personId: worker,
        missingEntryKind,
        at,
        offsetMinutes: 0,
        reason: "Forgot",
        actorPersonId: worker,
        origin,
      }),
    );
    await run((tx) =>
      backend.approveCorrection(tx, { nodeId, correctionId: request, approverPersonId: manager }),
    );
  }
  const frozen = await close();
  expect(frozen.snapshot.sessions.map((s) => s.workedMinutes)).toEqual([480]);
  expect(frozen.snapshot.entries).toHaveLength(4);
  expect(frozen.snapshot.markedAutomaticEntryIds).toEqual([]);
});
it("reads overlapping closures and verifies successive months on the same chain", async () => {
  const first = await close();
  const nextPeriod = { start: "2026-11-01", end: "2026-12-01" };
  const second = await close({ period: nextPeriod, now: "2026-12-01T05:00:00Z" });
  expect(second.sequenceNo).toBe(2);
  expect(second.prevClosureHash).toBe(first.closureHash);
  expect(api.verifyPayPeriodClosures([second, first])).toEqual({ ok: true });
  expect(
    await api.readPayPeriodClosures(suite.db, {
      period: { start: "2026-10-15", end: "2026-11-15" },
    }),
  ).toEqual([first, second]);
  expect(await api.readPayPeriodClosures(suite.db, { period: nextPeriod })).toEqual([second]);
  expect(
    await api.readPayPeriodClosures(suite.db, {
      period: { start: "2026-12-01", end: "2027-01-01" },
    }),
  ).toEqual([]);
});
it("reads and replays every person's frozen history when the caller's object also names a person", async () => {
  await automatic();
  await automatic(other);
  const first = await close();
  expect(first.snapshot.summaries.map((s) => s.personId).sort()).toEqual([other, worker].sort());
  const withPerson = { period, personId: worker };
  expect(await api.readPayPeriodClosures(suite.db, withPerson)).toEqual([first]);
  expect(
    await close({ personId: worker } as Partial<Parameters<typeof api.closePayPeriod>[1]>),
  ).toEqual(first);
});
it("filters counted automatic ids and frozen histories to the queried worker", async () => {
  const own = await automatic();
  const foreign = await automatic(other);
  await close();
  const record = await run((tx) => backend.timeRecord(tx, { period, personId: worker }));
  expect(record.closures[0]!.snapshot.markedAutomaticEntryIds).toEqual([own]);
  expect(record.closures[0]!.snapshot.entries.some((e) => e.entry.entryId === foreign)).toBe(false);
  expect(record.closures[0]!.snapshot.summaries.map((s) => s.personId)).toEqual([worker]);
  expect(record.closedPeriodImpacts).toEqual([]);
});
it.each([
  null,
  { source: "device", deviceId: null },
  { source: "dashboard", deviceId: "a" },
  { source: "invalid", deviceId: null },
])("refuses a non-job closure origin %j", async (bad) => {
  await expect(close({ origin: bad as typeof origin })).rejects.toMatchObject({
    code: "pay_period.invalid",
  });
});
it.each([null, "bad"])("refuses a malformed closure instant %j", async (bad) => {
  await expect(close({ now: bad as string })).rejects.toMatchObject({ code: "pay_period.invalid" });
});

it("uses the employment that overlaps the period instead of a newer one", async () => {
  await automatic();
  await suite.db.insert(api.employments).values({
    personId: worker,
    startDate: "2026-11-01",
  });
  const { snapshot } = await close();
  expect(snapshot.summaries).toMatchObject([
    { personId: worker, summary: null, net: { contractedMinutes: 10629, workedMinutes: 480 } },
  ]);
});

it.each(["ends", "changes"])(
  "freezes worked hours without whole-month overtime when a contract %s mid-month",
  async (caseName) => {
    await automatic();
    await suite.db
      .update(api.employments)
      .set({ endDate: "2026-10-29" })
      .where(eq(api.employments.personId, worker));
    if (caseName === "changes") {
      const [next] = await suite.db
        .insert(api.employments)
        .values({
          personId: worker,
          startDate: "2026-10-30",
        })
        .returning();
      await suite.db.insert(api.employmentTerms).values({
        employmentId: next!.id,
        startsOn: next!.startDate,
        fullTime: false,
        minutesPerWeek: 300,
      });
    }
    const { snapshot } = await close();
    expect(snapshot.sessions).toMatchObject([{ personId: worker, workedMinutes: 480 }]);
    expect(snapshot.summaries).toMatchObject([
      {
        personId: worker,
        summary: null,
        net: {
          workedMinutes: 480,
          contractedMinutes: caseName === "changes" ? 10029 : 9943,
          extraMinutes: 0,
        },
      },
    ]);
  },
);

it("starts closing in the effective month of a retimed first clock-in", async () => {
  await run((tx) => backend.clockIn(tx, event("2026-11-01T00:30:00Z")));
  await run((tx) => backend.clockOut(tx, event("2026-11-01T07:00:00Z")));
  const [entry] = await suite.db
    .select()
    .from(api.timeEntries)
    .where(eq(api.timeEntries.entryKind, "in"));
  const change = await run((tx) =>
    backend.proposeCorrection(tx, {
      nodeId,
      correctsEntryId: entry!.id,
      at: "2026-10-31T22:00:00Z",
      offsetMinutes: 0,
      reason: "Shift started the previous evening",
      actorPersonId: manager,
      origin,
    }),
  );
  await run((tx) =>
    backend.acceptCorrection(tx, { nodeId, correctionId: change, actorPersonId: worker, origin }),
  );
  expect(await run(api.readNextMonthlyPayPeriod)).toEqual(period);
});

it("offers the month after the latest closed one, and nothing to close for a weekly cadence", async () => {
  await run((tx) => backend.clockIn(tx, event("2026-10-05T08:00:00Z")));
  await run((tx) => backend.clockOut(tx, event("2026-10-05T16:00:00Z")));
  expect(await run(api.readNextMonthlyPayPeriod)).toEqual(period);
  await run((tx) => api.setPayPeriodSettings(tx, { frequency: "weekly", anchorDate: null }));
  expect(await run(api.readNextMonthlyPayPeriod)).toBeNull();
  await run((tx) => api.setPayPeriodSettings(tx, { frequency: "monthly", anchorDate: null }));
  await close();
  expect(await run(api.readNextMonthlyPayPeriod)).toEqual({
    start: "2026-11-01",
    end: "2026-12-01",
  });
});

it("freezes completed hours when no work-time rules are configured", async () => {
  await automatic();
  const { snapshot } = await close();
  expect(snapshot.sessions).toMatchObject([{ personId: worker, workedMinutes: 480 }]);
  expect(snapshot.summaries).toMatchObject([
    { personId: worker, summary: null, net: { workedMinutes: 480, contractedMinutes: 10629 } },
  ]);
});

it("freezes explicit paid-break totals and replays the saved closure unchanged", async () => {
  for (const [kind, at] of [
    ["clockIn", "09:00"],
    ["breakStart", "12:00"],
    ["breakEnd", "12:20"],
    ["clockOut", "15:40"],
  ] as const)
    await run((tx) => backend[kind](tx, event(`2026-10-05T${at}:00Z`)));
  const saved = await close({
    paidBreakPolicy: { thresholdMinutes: 300, allowanceMinutes: 20, splitGapMinutes: 90 },
  });
  expect(saved.snapshot.sessions[0]).toMatchObject({ workedMinutes: 400, breakMinutes: 20 });
  expect(saved.snapshot.summaries.find((row) => row.personId === worker)!.net!.workedMinutes).toBe(
    400,
  );
  const record = await run((tx) => backend.timeRecord(tx, { period, personId: worker }, null));
  expect(record.sessions[0]).toMatchObject({ workedMinutes: 400, breakMinutes: 20 });
  expect(record.closedPeriodImpacts).toEqual([]);
  expect(await close({ paidBreakPolicy: null })).toEqual(saved);
  const november = await close({
    period: { start: "2026-11-01", end: "2026-12-01" },
    now: "2026-12-01T05:00:00Z",
    paidBreakPolicy: null,
  });
  expect(november.snapshot).not.toHaveProperty("adjustments");
});

it("records a missing holiday year on the closing and verifies that marker", async () => {
  await run((tx) => saveVenueFields(tx, { province: "Madrid" }, null));
  expect((await close()).snapshot).not.toHaveProperty("missingHolidayYear");
  const future = { start: "2099-01-01", end: "2099-02-01" };
  const closed = await close({ period: future, now: "2099-02-02T00:00:00Z" });
  const [stored] = await api.readPayPeriodClosures(suite.db, { period: future });
  expect(stored!.snapshot.missingHolidayYear).toBe(true);
  delete stored!.snapshot.missingHolidayYear;
  expect(computeClosureHash(stored!)).not.toBe(closed.closureHash);
});

const january = { start: "2026-01-01", end: "2026-02-01" };
async function work(firstDay: number, minutes: number[]) {
  await run(async (tx) => {
    for (const [index, duration] of minutes.entries()) {
      const start = Date.UTC(2026, 0, firstDay + index, 8);
      await backend.clockIn(tx, event(new Date(start).toISOString()));
      await backend.clockOut(tx, event(new Date(start + duration * 60000).toISOString()));
    }
  });
}

it.each([false, true])(
  "keeps the same weekly hours together (profile added mid-month: %s)",
  async (change) => {
    if (change) {
      const [profile] = await suite.db
        .insert(api.ruleProfiles)
        .values({ name: "Winter", nameFolded: "winter" })
        .returning();
      await suite.db.insert(api.employmentTerms).values({
        employmentId,
        startsOn: "2026-01-15",
        fullTime: true,
        minutesPerWeek: 2400,
        profileId: profile!.id,
      });
    }
    await work(10, Array<number>(18).fill(480));
    const { snapshot } = await close({ period: january });
    const net = snapshot.summaries[0]!.net!;
    expect(net).toMatchObject({ workedMinutes: 8640, contractedMinutes: 10629, extraMinutes: 0 });
    expect(net.parts.map((part) => part.extraMinutes)).toEqual(change ? [0, 0] : [0]);
  },
);

it.each([false, true])(
  "keeps the first part's surplus after a short second part (new contract: %s)",
  async (separate) => {
    let id = employmentId;
    if (separate) {
      await suite.db.update(api.employments).set({ endDate: "2026-01-14" });
      const [next] = await suite.db
        .insert(api.employments)
        .values({ personId: worker, startDate: "2026-01-15" })
        .returning();
      id = next!.id;
    }
    await suite.db.insert(api.employmentTerms).values({
      employmentId: id,
      startsOn: "2026-01-15",
      fullTime: true,
      minutesPerWeek: 2400,
      differences: { noticeDays: 7 },
    });
    await work(3, Array<number>(23).fill(480));
    const { snapshot } = await close({ period: january });
    expect(snapshot.summaries[0]!.net).toMatchObject({
      extraMinutes: separate ? 960 : 411,
      parts: [
        { workedMinutes: 5760, contractedMinutes: 4800, extraMinutes: separate ? 960 : 411 },
        { workedMinutes: 5280, contractedMinutes: 5829, extraMinutes: 0 },
      ],
    });
  },
);

it("marks a closed month when the province has no calendar", async () => {
  await run((tx) => saveVenueFields(tx, { province: "Madird" }, null));
  expect((await close()).snapshot.missingHolidayYear).toBe(true);
});

it("keeps January's extra hours when shorter weeks after a terms change fall short", async () => {
  await suite.db.insert(api.employmentTerms).values({
    employmentId,
    startsOn: "2026-01-15",
    fullTime: false,
    minutesPerWeek: 1200,
  });
  await work(5, Array<number>(10).fill(510));
  await work(15, Array<number>(7).fill(400));
  const { snapshot } = await close({ period: january });
  expect(snapshot.summaries).toEqual([
    {
      personId: worker,
      summary: null,
      net: {
        workedMinutes: 7900,
        contractedMinutes: 7714,
        extraMinutes: 300,
        parts: [
          {
            employmentId,
            from: january.start,
            before: "2026-01-15",
            minutesPerWeek: 2400,
            workedMinutes: 5100,
            contractedMinutes: 4800,
            extraMinutes: 300,
            publicHolidayDays: 0,
            leaveDays: 0,
          },
          {
            employmentId,
            from: "2026-01-15",
            before: january.end,
            minutesPerWeek: 1200,
            workedMinutes: 2800,
            contractedMinutes: 2914,
            extraMinutes: 0,
            publicHolidayDays: 0,
            leaveDays: 0,
          },
        ],
      },
    },
  ]);
});

it("keeps work before the contract in the record but out of extra hours", async () => {
  await suite.db.update(api.employments).set({ startDate: "2026-01-20" });
  await suite.db
    .update(api.employmentTerms)
    .set({ startsOn: "2026-01-20", fullTime: false, minutesPerWeek: 1200 });
  await work(19, [600, 600, 600, 600, 557]);
  const { snapshot } = await close({ period: january });
  expect(snapshot.summaries[0]!.net).toMatchObject({
    workedMinutes: 2957,
    contractedMinutes: 2057,
    extraMinutes: 300,
    parts: [{ from: "2026-01-20", workedMinutes: 2357, extraMinutes: 300 }],
  });
});

it("keeps worked minutes but owes no extra hours at zero hours a week", async () => {
  await suite.db.update(api.employmentTerms).set({ minutesPerWeek: 0 });
  await automatic();
  expect((await close()).snapshot.summaries[0]!.net).toMatchObject({
    workedMinutes: 480,
    contractedMinutes: 0,
    extraMinutes: 0,
    parts: [{ extraMinutes: 0 }],
  });
});

it("counts approved leave once across New Year and deducts only the other public holiday", async () => {
  await run((tx) => saveVenueFields(tx, { province: "Madrid" }, null));
  await suite.db.insert(api.absences).values([
    {
      personId: other,
      kind: "holiday",
      status: "approved",
      startsOn: "2026-01-15",
      endsOn: "2026-01-17",
    },
    {
      personId: worker,
      kind: "sick_leave",
      status: "approved",
      startsOn: "2025-12-29",
      endsOn: "2026-01-03",
    },
    {
      personId: worker,
      kind: "holiday",
      status: "requested",
      startsOn: "2026-01-09",
      endsOn: "2026-01-11",
    },
  ]);
  const { snapshot } = await close({ period: january });
  expect(snapshot.summaries).toMatchObject([
    {
      personId: worker,
      net: {
        workedMinutes: 0,
        contractedMinutes: 9200,
        parts: [{ publicHolidayDays: 1, leaveDays: 3 }],
      },
    },
  ]);
});

it("deducts two weeks of leave before comparing two 50-hour weeks with the contract", async () => {
  await suite.db.insert(api.absences).values({
    personId: worker,
    kind: "holiday",
    status: "approved",
    startsOn: january.start,
    endsOn: "2026-01-14",
  });
  await work(15, Array<number>(10).fill(600));
  expect((await close({ period: january })).snapshot.summaries[0]!.net).toMatchObject({
    workedMinutes: 6000,
    contractedMinutes: 5829,
    extraMinutes: 171,
    parts: [{ leaveDays: 14 }],
  });
});

it("asks for no hours during a whole month of leave including three public holidays", async () => {
  await run((tx) => saveVenueFields(tx, { province: "Madrid" }, null));
  const december = { start: "2026-12-01", end: "2027-01-01" };
  await suite.db.insert(api.absences).values({
    personId: worker,
    kind: "sick_leave",
    status: "approved",
    startsOn: december.start,
    endsOn: "2027-01-08",
  });
  const { snapshot } = await close({ period: december, now: "2027-01-02T00:00:00Z" });
  expect(snapshot.summaries[0]!.net).toMatchObject({
    contractedMinutes: 0,
    extraMinutes: 0,
    parts: [{ leaveDays: 31, publicHolidayDays: 0 }],
  });
});

it("asks for no hours when the only contract day is a public holiday", async () => {
  await run((tx) => saveVenueFields(tx, { province: "Madrid" }, null));
  await suite.db.update(api.employments).set({ endDate: january.start });
  expect((await close({ period: january })).snapshot.summaries[0]!.net).toMatchObject({
    contractedMinutes: 0,
    extraMinutes: 0,
    parts: [{ publicHolidayDays: 1 }],
  });
});

it("does not turn four long days a week into daily overtime", async () => {
  for (const firstDay of [1, 8, 15, 22]) await work(firstDay, [600, 600, 600, 600]);
  expect((await close({ period: january })).snapshot.summaries[0]!.net).toMatchObject({
    workedMinutes: 9600,
    contractedMinutes: 10629,
    extraMinutes: 0,
  });
});

it("works out carried minutes again when an entry was added after they were prepared, and shows them to that worker only", async () => {
  const target = await automatic();
  await close();
  const moveEnd = (correctsEntryId: string, at: string) =>
    run(async (tx) => {
      const change = { nodeId, correctsEntryId, at, offsetMinutes: 0, reason: "Late", origin };
      const request = { ...change, actorPersonId: manager };
      const correctionId = await backend.proposeCorrection(tx, request);
      return backend.acceptCorrection(tx, { nodeId, correctionId, actorPersonId: worker, origin });
    });
  const moved = await moveEnd(target, "2026-10-05T18:00:00Z");
  const november = { start: "2026-11-01", end: "2026-12-01" };
  const carried = { personId: worker, sourcePeriodStart: "2026-10-01" };
  const preparedAdjustments = await api.preparePayPeriodAdjustments(suite.db, november);
  expect(preparedAdjustments.rows).toEqual([{ ...carried, workedMinutes: 60 }]);
  await moveEnd(moved, "2026-10-05T19:00:00Z");
  const now = "2026-12-01T05:00:00Z";
  const { snapshot } = await close({ period: november, now, preparedAdjustments });
  expect(snapshot.adjustments).toEqual([{ ...carried, workedMinutes: 120 }]);
  const shownTo = async (personId: string) =>
    (await run((tx) => backend.timeRecord(tx, { period: november, personId }))).closures[0]!
      .snapshot.adjustments;
  expect(await shownTo(worker)).toEqual(snapshot.adjustments);
  expect(await shownTo(other)).toEqual([]);
});
