import { readPersonHours } from "./hours-reads.js";
import { CORE_MIGRATIONS, captureError, withTransaction } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedNode, seedTaxpayer } from "@waitron/db/testing/seed.js";
import { AppError, deviceOrigin, jobOrigin } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { WorkforceBackend, type ClockEventInput } from "./clocking.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { seedFixtureVenue, seedPerson } from "../test/fixtures.js";

const backend = new WorkforceBackend();

let nodeId: string;

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
  setup: async (db) => {
    await seedTaxpayer(db);
    await seedFixtureVenue(db);
    nodeId = await seedNode(db);
  },
});

async function freshPerson(name: string): Promise<string> {
  return seedPerson(suite.db, name);
}

function event(personId: string, at: string): ClockEventInput {
  return { nodeId, personId, at, offsetMinutes: 0, origin: jobOrigin("dashboard") };
}

function run<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(suite.db, fn);
}

async function codeOfRejection(fn: () => Promise<unknown>): Promise<string | undefined> {
  const error = await captureError(fn);
  return error instanceof AppError ? error.code : `not an AppError: ${String(error)}`;
}

describe("clock state machine", () => {
  it("records an in event when the worker is clocked out", async () => {
    const p = await freshPerson("in-1");
    await run((tx) => backend.clockIn(tx, event(p, "2026-01-05T09:00:00Z")));
    const rows = await suite.db.execute<{ entry_kind: string }>(
      sql`select entry_kind from time_entries where person_id = ${p}`,
    );
    expect(rows.rows).toEqual([{ entry_kind: "in" }]);
  });

  it("rejects a second clock-in while already clocked in", async () => {
    const p = await freshPerson("in-2");
    await run((tx) => backend.clockIn(tx, event(p, "2026-01-05T09:00:00Z")));
    const code = await codeOfRejection(() =>
      run((tx) => backend.clockIn(tx, event(p, "2026-01-05T10:00:00Z"))),
    );
    expect(code).toBe("attendance.already_open");
  });

  it("records an out event that closes an open shift", async () => {
    const p = await freshPerson("out-1");
    await run((tx) => backend.clockIn(tx, event(p, "2026-01-05T09:00:00Z")));
    await run((tx) => backend.clockOut(tx, event(p, "2026-01-05T17:00:00Z")));
    const rows = await suite.db.execute<{ entry_kind: string }>(
      sql`select entry_kind from time_entries where person_id = ${p} order by recorded_at, sequence_no`,
    );
    expect(rows.rows.map((r) => r.entry_kind)).toEqual(["in", "out"]);
  });

  it("rejects a clock-out with no open shift", async () => {
    const p = await freshPerson("out-2");
    const code = await codeOfRejection(() =>
      run((tx) => backend.clockOut(tx, event(p, "2026-01-05T17:00:00Z"))),
    );
    expect(code).toBe("attendance.no_open_entry");
  });

  it("records a break_start and break_end within an open shift", async () => {
    const p = await freshPerson("break-1");
    await run((tx) => backend.clockIn(tx, event(p, "2026-01-05T09:00:00Z")));
    await run((tx) => backend.breakStart(tx, event(p, "2026-01-05T13:00:00Z")));
    await run((tx) => backend.breakEnd(tx, event(p, "2026-01-05T13:30:00Z")));
    const rows = await suite.db.execute<{ entry_kind: string }>(
      sql`select entry_kind from time_entries where person_id = ${p} order by recorded_at, sequence_no`,
    );
    expect(rows.rows.map((r) => r.entry_kind)).toEqual(["in", "break_start", "break_end"]);
  });

  it("rejects a break_start when clocked out", async () => {
    const p = await freshPerson("break-2");
    const code = await codeOfRejection(() =>
      run((tx) => backend.breakStart(tx, event(p, "2026-01-05T13:00:00Z"))),
    );
    expect(code).toBe("attendance.no_open_entry");
  });

  it("rejects a second break_start while already on break", async () => {
    const p = await freshPerson("break-3");
    await run((tx) => backend.clockIn(tx, event(p, "2026-01-05T09:00:00Z")));
    await run((tx) => backend.breakStart(tx, event(p, "2026-01-05T13:00:00Z")));
    const code = await codeOfRejection(() =>
      run((tx) => backend.breakStart(tx, event(p, "2026-01-05T13:15:00Z"))),
    );
    expect(code).toBe("attendance.already_open");
  });

  it("rejects a break_end with no open break", async () => {
    const p = await freshPerson("break-4");
    await run((tx) => backend.clockIn(tx, event(p, "2026-01-05T09:00:00Z")));
    const code = await codeOfRejection(() =>
      run((tx) => backend.breakEnd(tx, event(p, "2026-01-05T13:00:00Z"))),
    );
    expect(code).toBe("attendance.no_open_entry");
  });

  it("records the device and the recorder when supplied", async () => {
    const p = await freshPerson("attribution");
    const supervisor = await freshPerson("supervisor");
    const { deviceId } = await seedDevice(suite.db, {});
    await run((tx) =>
      backend.clockIn(tx, {
        nodeId,
        personId: p,
        at: "2026-01-05T09:00:00Z",
        offsetMinutes: 0,
        origin: deviceOrigin(deviceId),
        recordedByPersonId: supervisor,
      }),
    );
    const rows = await suite.db.execute<{
      recorded_by_person_id: string;
      captured_by_source: string;
      captured_by_device_id: string | null;
    }>(
      sql`select recorded_by_person_id, captured_by_source, captured_by_device_id
          from time_entries where person_id = ${p}`,
    );
    expect(rows.rows[0]).toEqual({
      recorded_by_person_id: supervisor,
      captured_by_source: "device",
      captured_by_device_id: deviceId,
    });
  });
});

it("records each nine-hour shift without an employment", async () => {
  const personId = await freshPerson("five shifts");
  const dates = ["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09"];
  for (const date of dates) {
    await run((tx) => backend.clockIn(tx, event(personId, `${date}T08:00:00Z`)));
    await run((tx) => backend.clockOut(tx, event(personId, `${date}T17:00:00Z`)));
  }
  const record = await run((tx) =>
    backend.timeRecord(tx, { personId, period: { start: "2026-01-05", end: "2026-01-12" } }),
  );
  expect(record.sessions).toMatchObject(
    dates.map((workDate) => ({ workDate, workedMinutes: 540 })),
  );
});

it("uses paid breaks in Hours totals", async () => {
  const personId = await freshPerson("Paid break worker");
  for (const [kind, at] of [
    ["clockIn", "09:00"],
    ["breakStart", "12:00"],
    ["breakEnd", "12:20"],
    ["clockOut", "15:40"],
  ] as const)
    await run((tx) => backend[kind](tx, event(personId, `2026-01-05T${at}:00Z`)));
  const hours = await run((tx) =>
    readPersonHours(
      tx,
      {
        personId,
        selection: { kind: "month", date: "2026-01-05" },
        clock: { timeZone: "UTC", dayCutover: "06:00", cutoverChanges: [] },
        now: new Date("2026-12-31T12:00Z"),
      },
      { thresholdMinutes: 300, allowanceMinutes: 20, splitGapMinutes: 90 },
    ),
  );
  expect(hours.workedMinutes).toBe(400);
});
