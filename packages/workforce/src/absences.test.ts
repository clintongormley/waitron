import { CORE_MIGRATIONS, captureError, withTransaction } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  changeApprovedLeave,
  createAbsence,
  listPendingAbsences,
  setAbsenceStatus,
  saveLeaveChange,
} from "./absences.js";
import { listAbsencesForPerson } from "./schedule-reads.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import {
  insertAbsence,
  insertDraftShift,
  insertRosterVersion,
  insertShiftSwap,
  seedPerson,
} from "../test/fixtures.js";

let personId: string;

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
  setup: async (db) => {
    personId = await seedPerson(db);
  },
});

function run<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(suite.db, fn);
}

async function codeOfRejection(fn: () => Promise<unknown>): Promise<string | undefined> {
  const error = await captureError(fn);
  return error instanceof AppError ? error.code : `not an AppError: ${String(error)}`;
}

describe("createAbsence", () => {
  // A fresh person per test: the suite shares one database and the overlap guard is per person.
  it("inserts a requested absence with no note by default", async () => {
    const p = await seedPerson(suite.db, `abs-${crypto.randomUUID()}`);
    const id = await run((tx) =>
      createAbsence(tx, {
        personId: p,
        kind: "holiday",
        startsOn: "2026-02-10",
        endsOn: "2026-02-15",
        note: null,
      }),
    );
    const rows = await suite.db.execute<{ status: string; note: string | null; kind: string }>(sql`
      select status, note, absence_kind as kind from absences where id = ${id}`);
    expect(rows.rows[0]).toEqual({ status: "requested", note: null, kind: "holiday" });
  });

  it("stores a supplied note", async () => {
    const p = await seedPerson(suite.db, `abs-${crypto.randomUUID()}`);
    const id = await run((tx) =>
      createAbsence(tx, {
        personId: p,
        kind: "sick_leave",
        startsOn: "2026-05-01",
        endsOn: "2026-05-03",
        note: "flu",
      }),
    );
    const rows = await suite.db.execute<{ note: string | null }>(
      sql`select note from absences where id = ${id}`,
    );
    expect(rows.rows[0]!.note).toBe("flu");
  });

  it("rejects an absence overlapping an existing one for the same person", async () => {
    const p = await seedPerson(suite.db, `abs-${crypto.randomUUID()}`);
    await insertAbsence(suite.db, {
      personId: p,
      startsOn: "2026-02-10",
      endsOn: "2026-02-15",
    });
    const code = await codeOfRejection(() =>
      run((tx) =>
        createAbsence(tx, {
          personId: p,
          kind: "leave",
          startsOn: "2026-02-12",
          endsOn: "2026-02-18",
          note: null,
        }),
      ),
    );
    expect(code).toBe("absence.overlaps");
  });

  it("lets a person rebook the entire cancelled range", async () => {
    const p = await seedPerson(suite.db, crypto.randomUUID());
    const dates = { startsOn: "2026-02-10", endsOn: "2026-02-15" };
    const id = await insertAbsence(suite.db, { personId: p, ...dates, status: "approved" });
    await run((tx) =>
      saveLeaveChange(tx, id, {
        ...dates,
        lastDay: null,
        changeId: crypto.randomUUID(),
        changedByPersonId: personId,
      }),
    );
    const replacement = await run((tx) =>
      createAbsence(tx, { ...dates, personId: p, kind: "holiday", note: null }),
    );
    const rows = await suite.db.execute(
      sql`select id, status from absences where person_id = ${p} order by status`,
    );
    expect(rows.rows).toEqual([
      { id, status: "cancelled" },
      { id: replacement, status: "requested" },
    ]);
  });

  it("shows staff the end before the latest shortening without exposing editor history", async () => {
    const p = await seedPerson(suite.db, crypto.randomUUID());
    const startsOn = "2026-02-01";
    const id = await insertAbsence(suite.db, {
      personId: p,
      startsOn,
      endsOn: "2026-02-10",
      status: "approved",
    });
    for (const [endsOn, lastDay] of [
      ["2026-02-10", "2026-02-08"],
      ["2026-02-08", "2026-02-05"],
    ] as const)
      await run((tx) =>
        saveLeaveChange(tx, id, {
          startsOn,
          endsOn,
          lastDay,
          changeId: crypto.randomUUID(),
          changedByPersonId: personId,
        }),
      );
    const [row] = await run((tx) => listAbsencesForPerson(tx, { personId: p }));
    expect(row).toMatchObject({
      startsOn,
      endsOn: "2026-02-05",
      previousEndsOn: "2026-02-08",
      status: "approved",
    });
    expect(row).not.toHaveProperty("changes");
  });

  it("allows an absence that is merely ADJACENT to an existing one (starts the day after it ends)", async () => {
    // Adjacent, not overlapping: a guard that dropped the date predicate would wrongly reject this.
    const p = await seedPerson(suite.db, `abs-${crypto.randomUUID()}`);
    await insertAbsence(suite.db, {
      personId: p,
      startsOn: "2026-02-10",
      endsOn: "2026-02-15",
    });
    const id = await run((tx) =>
      createAbsence(tx, {
        personId: p,
        kind: "leave",
        startsOn: "2026-02-16",
        endsOn: "2026-02-20",
        note: null,
      }),
    );
    const rows = await suite.db.execute<{ n: number }>(
      sql`select count(*) as n from absences where id = ${id}`,
    );
    expect(rows.rows[0]!.n).toBe(1);
  });

  it("rejects an INVERTED date range (ends_on < starts_on) — absence.invalid", async () => {
    // Each day is valid alone, so only createAbsence's own ordering guard turns this into
    // `absence.invalid` rather than a raw `absences_range_ck` refusal.
    const p = await seedPerson(suite.db, `abs-${crypto.randomUUID()}`);
    const code = await codeOfRejection(() =>
      run((tx) =>
        createAbsence(tx, {
          personId: p,
          kind: "holiday",
          startsOn: "2026-05-10",
          endsOn: "2026-05-01",
          note: null,
        }),
      ),
    );
    expect(code).toBe("absence.invalid");
  });

  it("allows a single-day absence (ends_on == starts_on) — the range is inclusive", async () => {
    // A one-day absence is starts_on = ends_on, which the ordering guard must accept.
    const p = await seedPerson(suite.db, `abs-${crypto.randomUUID()}`);
    const id = await run((tx) =>
      createAbsence(tx, {
        personId: p,
        kind: "leave",
        startsOn: "2026-04-20",
        endsOn: "2026-04-20",
        note: null,
      }),
    );
    const rows = await suite.db.execute<{ n: number }>(
      sql`select count(*) as n from absences where id = ${id}`,
    );
    expect(rows.rows[0]!.n).toBe(1);
  });

  it("does not treat another person's overlapping absence as a conflict", async () => {
    const p = await seedPerson(suite.db, `abs-${crypto.randomUUID()}`);
    const other = await seedPerson(suite.db, `abs-${crypto.randomUUID()}`);
    await insertAbsence(suite.db, {
      personId: other,
      startsOn: "2026-02-10",
      endsOn: "2026-02-15",
    });
    const id = await run((tx) =>
      createAbsence(tx, {
        personId: p,
        kind: "holiday",
        startsOn: "2026-02-11",
        endsOn: "2026-02-14",
        note: null,
      }),
    );
    const rows = await suite.db.execute<{ n: number }>(
      sql`select count(*) as n from absences where id = ${id}`,
    );
    expect(rows.rows[0]!.n).toBe(1);
  });
});

describe("setAbsenceStatus", () => {
  it("moves a requested absence to approved and stamps the decider + decided_at", async () => {
    const id = await insertAbsence(suite.db, { personId });
    const decider = await seedPerson(suite.db, `mgr-${crypto.randomUUID()}`);
    await run((tx) =>
      setAbsenceStatus(tx, {
        absenceId: id,
        status: "approved",
        decidedByPersonId: decider,
      }),
    );
    const rows = await suite.db.execute<{
      status: string;
      decided_by_person_id: string | null;
      decided_at: string | null;
    }>(sql`select status, decided_by_person_id, decided_at from absences where id = ${id}`);
    expect(rows.rows[0]!.status).toBe("approved");
    expect(rows.rows[0]!.decided_by_person_id).toBe(decider);
    expect(rows.rows[0]!.decided_at).not.toBeNull();
  });

  it("throws absence.not_found for an absence that does not exist", async () => {
    const code = await codeOfRejection(() =>
      run((tx) =>
        setAbsenceStatus(tx, {
          absenceId: crypto.randomUUID(),
          status: "rejected",
          decidedByPersonId: null,
        }),
      ),
    );
    expect(code).toBe("absence.not_found");
  });
});

describe("listPendingAbsences", () => {
  it("returns only requested absences, ordered by created_at", async () => {
    // The queue reads every absence in the shared database, so clear the earlier tests' rows.
    await suite.db.execute(sql`delete from absences`);
    const p = await seedPerson(suite.db, `la-${crypto.randomUUID()}`);
    // Inserted out of created_at order, so `order by created_at` is what puts sick_leave first.
    const requestedLate = await insertAbsence(suite.db, {
      personId: p,
      kind: "holiday",
      startsOn: "2026-06-10",
      endsOn: "2026-06-12",
      status: "requested",
      note: null,
      createdAt: "2026-03-02T10:00:00Z",
    });
    const requestedEarly = await insertAbsence(suite.db, {
      personId: p,
      kind: "sick_leave",
      startsOn: "2026-06-01",
      endsOn: "2026-06-03",
      status: "requested",
      note: "flu",
      createdAt: "2026-03-01T10:00:00Z",
    });
    await insertAbsence(suite.db, {
      personId: p,
      startsOn: "2026-07-01",
      endsOn: "2026-07-02",
      status: "approved",
    });
    const rows = await withTransaction(suite.db, (tx) => listPendingAbsences(tx));
    expect(rows.map((r) => r.id)).toEqual([requestedEarly, requestedLate]);
    expect(rows.map((r) => r.createdAt)).toEqual(["2026-03-01T10:00:00Z", "2026-03-02T10:00:00Z"]);
    expect(rows.map((r) => r.status)).toEqual(["requested", "requested"]);
    // Every mapped column, so a snake_case→camelCase mis-wire cannot pass unasserted.
    expect(rows[0]!.personId).toBe(p);
    expect(rows[0]!.kind).toBe("sick_leave");
    expect(rows[0]!.startsOn).toBe("2026-06-01");
    expect(rows[0]!.endsOn).toBe("2026-06-03");
    expect(rows[0]!.note).toBe("flu");
  });
});

it("shows local starts once and removes future work from the draft and published week without losing history", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-01-04T23:30:00Z"));
    const db = suite.db;
    const worker = await seedPerson(db, "worker");
    const colleague = await seedPerson(db, "colleague");
    const absenceId = await insertAbsence(db, { personId: worker, endsOn: "2026-01-05" });
    const rosterVersionId = await insertRosterVersion(db, {});
    const shift = { personId: worker, rosterVersionId };
    const started = await insertDraftShift(db, {
      ...shift,
      startsAt: "2026-01-04T23:30:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-01-05T05:00:00Z",
    });
    const future = await insertDraftShift(db, shift);
    const late = await insertDraftShift(db, {
      ...shift,
      startsAt: "2026-01-05T18:00:00Z",
      endsAt: "2026-01-05T21:00:00Z",
    });
    const other = await insertDraftShift(db, { personId: colleague, rosterVersionId });
    const offer = { requestedByPersonId: worker, fromShiftId: future, toPersonId: colleague };
    await insertShiftSwap(db, offer);
    const history = await insertShiftSwap(db, { ...offer, status: "rejected" });
    await db.execute(
      sql`update roster_versions set status='published', published_by_person_id=${colleague}, published_at='2026-01-01T00:00:00Z' where id=${rosterVersionId}`,
    );
    const draft = await insertRosterVersion(db, {});
    await insertDraftShift(db, { ...shift, rosterVersionId: draft });
    const unpublished = await insertDraftShift(db, {
      personId: worker,
      rosterVersionId: draft,
      startsAt: "2026-01-04T23:10:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-01-05T04:30:00Z",
    });
    const read = async () => (await run(listPendingAbsences)).find((r) => r.id === absenceId)!;
    const { preview } = await read();
    expect.soft(preview).toMatchObject({
      remove: [{ startsAt: "2026-01-05T09:00:00Z" }, { startsAt: "2026-01-05T18:00:00Z" }],
      keep: [{ startsAt: "2026-01-04T23:30:00Z" }],
    });
    const decision = {
      absenceId,
      status: "approved",
      decidedByPersonId: colleague,
      preview,
    } as const;
    await run((tx) => setAbsenceStatus(tx, decision));
    const ids = async (version: string) =>
      (await db.execute(sql`select id from shifts where roster_version_id=${version}`)).rows;
    expect(await ids(draft)).toEqual([{ id: unpublished }]);
    expect(await ids(rosterVersionId)).toEqual(
      expect.arrayContaining([{ id: started }, { id: other }]),
    );
    const archived = await db.execute(sql`
      select distinct r.id,status,published_at,published_by_person_id from roster_versions r join shifts s on s.roster_version_id=r.id where s.id in (${future},${late})`);
    expect(archived.rows).toEqual([
      {
        id: expect.any(String),
        status: "superseded",
        published_at: "2026-01-01T00:00:00Z",
        published_by_person_id: null,
      },
    ]);
    const swaps = await db.execute(sql`select id from shift_swaps where from_shift_id=${future}`);
    expect(swaps.rows).toEqual([{ id: history }]);
    const published = await ids(rosterVersionId);
    await run((tx) =>
      saveLeaveChange(tx, absenceId, {
        startsOn: "2026-01-05",
        endsOn: "2026-01-05",
        lastDay: null,
        changeId: crypto.randomUUID(),
        changedByPersonId: colleague,
      }),
    );
    expect(await ids(rosterVersionId)).toEqual(published);
    expect(await ids(draft)).toEqual([{ id: unpublished }]);
  } finally {
    vi.useRealTimers();
  }
});

describe("changeApprovedLeave", () => {
  const holiday = {
    status: "approved",
    startsOn: "2027-02-25",
    endsOn: "2027-03-04",
    changes: [],
  } as const;
  const edit = {
    startsOn: holiday.startsOn,
    endsOn: holiday.endsOn,
    lastDay: "2027-02-28",
    changeId: "first",
    changedByPersonId: "manager",
  };
  const at = "2026-12-31T12:00:00.000Z";
  const first = { ...edit, changedAt: at };
  const next = "2026-12-31T12:15:00.000Z";
  const shorter = { ...holiday, endsOn: edit.lastDay, changes: [first] };
  const cancel = {
    ...edit,
    endsOn: shorter.endsOn,
    changeId: "second",
    changedByPersonId: "other",
    lastDay: null,
  };

  it("keeps the dates and editor for each shortening and cancellation", () => {
    expect(changeApprovedLeave(holiday, edit, at)).toEqual(shorter);
    expect(changeApprovedLeave(shorter, cancel, next)).toEqual({
      ...shorter,
      status: "cancelled",
      changes: [first, { ...cancel, changedAt: next }],
    });
  });

  it("recognises only the original manager's identical retry even after cancellation", () => {
    const later = "2027-01-01T10:00:00.000Z";
    const cancelled = {
      ...shorter,
      status: "cancelled",
      changes: [first, { ...cancel, changedAt: next }],
    } as const;
    expect(changeApprovedLeave(cancelled, edit, later)).toBe("retry");
    expect(changeApprovedLeave(cancelled, cancel, later)).toBe("retry");
    expect(changeApprovedLeave(shorter, { ...cancel, changeId: edit.changeId }, later)).toBe(
      "conflict",
    );
    expect(changeApprovedLeave(shorter, { ...edit, changedByPersonId: "other" }, later)).toBe(
      "conflict",
    );
    expect(changeApprovedLeave(shorter, { ...edit, lastDay: null }, later)).toBe("conflict");
  });

  it("requires approval and both dates the manager saw", () => {
    for (const row of [
      { ...holiday, status: "requested" },
      { ...holiday, status: "cancelled" },
      { ...holiday, startsOn: "2027-02-24" },
      { ...holiday, endsOn: "2027-03-03" },
    ]) {
      expect(changeApprovedLeave(row, edit, at)).toBe("conflict");
    }
  });

  it("allows one day but refuses an impossible date, no change or an extension", () => {
    expect(changeApprovedLeave(holiday, { ...edit, lastDay: holiday.startsOn }, at)).toMatchObject({
      endsOn: holiday.startsOn,
    });
    for (const lastDay of ["2027-02-24", "2027-02-29", holiday.endsOn, "2027-03-05"]) {
      expect(() => changeApprovedLeave(holiday, { ...edit, lastDay }, at)).toThrowError(
        expect.objectContaining({ code: "absence.invalid" }),
      );
    }
  });
});
