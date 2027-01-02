import { readManagerHours } from "./hours-reads.js";
import { CORE_MIGRATIONS, captureError, insertInChunks, withTransaction } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedTaxpayer } from "@waitron/db/testing/seed.js";
import { AppError, jobOrigin } from "@waitron/shared";
import { getTableColumns, sql } from "drizzle-orm";
import { SQL_VARIABLE_LIMIT } from "@waitron/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listShiftsForPerson } from "./schedule-reads.js";
import { acceptSwap, decideSwap } from "./shift-swaps.js";
import { WorkforceBackend } from "./clocking.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { shiftSwaps } from "./schema/shift-swaps.js";
import { shifts } from "./schema/shifts.js";
import {
  insertDraftShift,
  insertRosterVersion,
  insertShiftSwap,
  seedFixtureVenue,
  seedPerson,
  seedRosterWeek,
} from "../test/fixtures.js";

const backend = new WorkforceBackend();

let personId: string;

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
  setup: async (db) => {
    await seedTaxpayer(db);
    await seedFixtureVenue(db);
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

async function refusalOf(fn: () => Promise<unknown>): Promise<{ code: string; params: unknown }> {
  const error = await captureError(fn);
  if (!(error instanceof AppError)) throw new Error(`not an AppError: ${String(error)}`);
  return { code: error.code, params: error.params };
}

async function countRows(query: ReturnType<typeof sql>): Promise<number> {
  const result = await suite.db.execute<{ n: number }>(query);
  return Number(result.rows[0]!.n);
}

async function clearRoster(): Promise<void> {
  await suite.db.execute(sql`delete from shift_swaps`);
  await suite.db.execute(sql`delete from shifts`);
  await suite.db.execute(sql`delete from roster_versions`);
}

const UNKNOWN_ID = "00000000-0000-0000-0000-00000000dead";

async function attachedVersion(shiftId: string): Promise<string | null> {
  const rows = await suite.db.execute<{ roster_version_id: string | null }>(
    sql`select roster_version_id from shifts where id = ${shiftId}`,
  );
  return rows.rows[0]!.roster_version_id;
}

describe("publishRoster", () => {
  it("keeps shift planning and published own reads free of the retired free-text role", async () => {
    const versionId = await run((tx) =>
      backend.createRosterVersion(tx, {
        period: "2035-02-05",
      }),
    );
    const shiftId = await run((tx) =>
      backend.addShift(tx, {
        versionId,
        personId,
        startsAt: "2035-02-05T09:00:00Z",
        startsOffsetMinutes: 0,
        endsAt: "2035-02-05T17:00:00Z",
        endsOffsetMinutes: 0,
      }),
    );
    const draft = await run((tx) => backend.getRoster(tx, { period: "2035-02-05" }));
    expect(draft.shifts[0]!.id).toBe(shiftId);
    expect(draft.shifts[0]).not.toHaveProperty("role");
    await run((tx) => backend.updateShift(tx, { shiftId, endsAt: "2035-02-05T16:00:00Z" }));
    await run((tx) => backend.publishRoster(tx, { versionId }));
    const own = await run((tx) =>
      listShiftsForPerson(tx, {
        personId,
        from: "2035-02-05",
        to: "2035-02-12",
      }),
    );
    expect(own).toEqual([
      {
        id: shiftId,
        startsAt: "2035-02-05T09:00:00Z",
        startsOffsetMinutes: 0,
        endsAt: "2035-02-05T16:00:00Z",
        endsOffsetMinutes: 0,
        description: null,
        rosterVersionId: versionId,
      },
    ]);
  });

  it.each(["shifts", "shift_templates"])(
    "retires the free-text role column from %s",
    async (tableName) => {
      const columns =
        tableName === "shifts"
          ? await suite.db.execute<{ name: string }>(sql`pragma table_info(shifts)`)
          : await suite.db.execute<{ name: string }>(sql`pragma table_info(shift_templates)`);
      expect(columns.rows.map((column) => column.name)).not.toContain("role");
    },
  );

  it("flips a draft version to published, stamps published_at and published_by, and keeps its in-period shift", async () => {
    const versionId = await insertRosterVersion(suite.db, {});
    const shiftId = await insertDraftShift(suite.db, { personId });

    await run((tx) => backend.publishRoster(tx, { versionId, publishedByPersonId: personId }));

    const version = await suite.db.execute<{
      status: string;
      published_at: string | null;
      published_by_person_id: string | null;
    }>(sql`
      select status, published_at, published_by_person_id
      from roster_versions where id = ${versionId}`);
    expect(version.rows[0]!.status).toBe("published");
    expect(version.rows[0]!.published_at).not.toBeNull();
    expect(version.rows[0]!.published_by_person_id).toBe(personId);

    expect(await attachedVersion(shiftId)).toBe(versionId);
  });

  it("publishes only the chosen week and leaves another draft week unchanged", async () => {
    const versionId = await insertRosterVersion(suite.db, {
      periodStart: "2026-03-02",
      periodEnd: "2026-03-08",
    });

    const inPeriod = await insertDraftShift(suite.db, {
      personId,
      startsAt: "2026-03-03T09:00:00Z",
      endsAt: "2026-03-03T17:00:00Z",
    });
    const outOfPeriod = await insertDraftShift(suite.db, {
      personId,
      startsAt: "2026-04-01T09:00:00Z",
      endsAt: "2026-04-01T17:00:00Z",
    });

    await run((tx) => backend.publishRoster(tx, { versionId }));

    expect(await attachedVersion(inPeriod)).toBe(versionId);
    expect(await attachedVersion(outOfPeriod)).toBe(await seedRosterWeek(suite.db, "2026-04-01"));
  });

  it("throws roster.not_found for a version that does not exist", async () => {
    const code = await codeOfRejection(() =>
      run((tx) => backend.publishRoster(tx, { versionId: crypto.randomUUID() })),
    );
    expect(code).toBe("roster.not_found");
  });

  it("throws roster.already_published when republishing a published version", async () => {
    const versionId = await insertRosterVersion(suite.db, {});
    await run((tx) => backend.publishRoster(tx, { versionId }));

    const code = await codeOfRejection(() => run((tx) => backend.publishRoster(tx, { versionId })));
    expect(code).toBe("roster.already_published");
  });

  it("supersedes the prior published version when a newer version for the same period is published", async () => {
    const period = { periodStart: "2026-02-02", periodEnd: "2026-02-08" };
    const v1 = await insertRosterVersion(suite.db, { ...period });
    const v2 = await insertRosterVersion(suite.db, { ...period });
    await run((tx) => backend.publishRoster(tx, { versionId: v1 }));
    await run((tx) => backend.publishRoster(tx, { versionId: v2 }));

    const rows = await suite.db.execute<{ id: string; status: string }>(sql`
      select id, status from roster_versions
      where period_start = ${period.periodStart} and period_end = ${period.periodEnd}`);
    const byId = new Map(rows.rows.map((r) => [r.id, r.status]));
    expect(byId.get(v1)).toBe("superseded");
    expect(byId.get(v2)).toBe("published");
    expect(rows.rows.filter((r) => r.status === "published")).toHaveLength(1);
  });

  it("supersedes only the SAME exact period — a version for a different period stays published", async () => {
    // Periods no other test in this shared-DB suite touches.
    const p1 = { periodStart: "2026-04-13", periodEnd: "2026-04-19" };
    const p2 = { periodStart: "2026-04-20", periodEnd: "2026-04-26" };
    const v1 = await insertRosterVersion(suite.db, { ...p1 });
    const v2 = await insertRosterVersion(suite.db, { ...p2 });
    await run((tx) => backend.publishRoster(tx, { versionId: v1 }));
    await run((tx) => backend.publishRoster(tx, { versionId: v2 }));

    const rows = await suite.db.execute<{ status: string }>(
      sql`select status from roster_versions where id = ${v1}`,
    );
    expect(rows.rows[0]!.status).toBe("published");
  });
});

describe("createRosterVersion", () => {
  it("opens and reads a week's draft without being told a venue", async () => {
    const period = "2034-01-02";
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period }));
    const roster = await run((tx) => backend.getRoster(tx, { period }));
    expect(roster.version?.id).toBe(versionId);
  });

  it("inserts a draft for the week (period_start = the Monday, period_end = +6 days) and returns its id", async () => {
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period: "2026-03-02" }));
    const row = await suite.db.execute<{
      status: string;
      period_start: string;
      period_end: string;
      published_at: string | null;
    }>(sql`select status, period_start, period_end, published_at
           from roster_versions where id = ${versionId}`);
    expect(row.rows[0]!.status).toBe("draft");
    expect(row.rows[0]!.period_start).toBe("2026-03-02");
    expect(row.rows[0]!.period_end).toBe("2026-03-08");
    expect(row.rows[0]!.published_at).toBeNull();
  });

  it("refuses a second draft for the same week — roster.draft_exists", async () => {
    await run((tx) => backend.createRosterVersion(tx, { period: "2026-03-09" }));
    const code = await codeOfRejection(() =>
      run((tx) => backend.createRosterVersion(tx, { period: "2026-03-09" })),
    );
    expect(code).toBe("roster.draft_exists");
  });

  it("allows a draft for a DIFFERENT week", async () => {
    await run((tx) => backend.createRosterVersion(tx, { period: "2026-03-16" }));
    const other = await run((tx) => backend.createRosterVersion(tx, { period: "2026-03-23" }));
    expect(other).toEqual(expect.any(String));
  });

  it("normalizes a non-Monday period to that week's Monday (no mid-week rosters)", async () => {
    const versionId = await run(
      (tx) => backend.createRosterVersion(tx, { period: "2026-11-04" }), // a Wednesday
    );
    const row = await suite.db.execute<{ period_start: string; period_end: string }>(
      sql`select period_start, period_end from roster_versions where id = ${versionId}`,
    );
    expect(row.rows[0]!.period_start).toBe("2026-11-02"); // that week's Monday
    expect(row.rows[0]!.period_end).toBe("2026-11-08"); // the inclusive Sunday
  });

  it("refuses a second draft for two DIFFERENT non-Monday days in the SAME week — roster.draft_exists", async () => {
    // Without normalization the draft_exists guard keys on the exact period_start, so two mid-week
    // days would each fork a draft for one calendar week.
    await run((tx) => backend.createRosterVersion(tx, { period: "2026-11-11" })); // Wednesday
    const code = await codeOfRejection(() =>
      run((tx) => backend.createRosterVersion(tx, { period: "2026-11-12" })),
    ); // Thursday, same week
    expect(code).toBe("roster.draft_exists");
  });
});

describe("getRoster / getRosterVersion", () => {
  it("returns the draft version and its attached shifts for the week", async () => {
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period: "2026-04-06" }));
    const shiftId = await insertDraftShift(suite.db, {
      personId,
      startsAt: "2026-04-06T09:00:00Z",
      endsAt: "2026-04-06T17:00:00Z",
      rosterVersionId: versionId,
    });
    const snapshot = await run((tx) => backend.getRoster(tx, { period: "2026-04-06" }));
    expect(snapshot.version?.id).toBe(versionId);
    expect(snapshot.version?.status).toBe("draft");
    expect(snapshot.shifts.map((s) => s.id)).toEqual([shiftId]);
    expect(snapshot.shifts[0]!.startsAt).toBe("2026-04-06T09:00:00Z");
  });

  it("getRoster with a non-Monday day returns the same week's roster (normalized)", async () => {
    const versionId = await run(
      (tx) => backend.createRosterVersion(tx, { period: "2026-11-16" }), // Monday
    );
    const snapshot = await run(
      (tx) => backend.getRoster(tx, { period: "2026-11-18" }), // Wednesday, same week
    );
    expect(snapshot.version?.id).toBe(versionId);
  });

  it("returns { version: null, shifts: [] } for a week with no roster", async () => {
    const snapshot = await run((tx) => backend.getRoster(tx, { period: "2026-05-04" }));
    expect(snapshot).toEqual({ version: null, shifts: [] });
  });

  it("falls back to the PUBLISHED version when there is no draft", async () => {
    const versionId = await insertRosterVersion(suite.db, {
      periodStart: "2026-06-01",
      periodEnd: "2026-06-07",
    });
    await run((tx) => backend.publishRoster(tx, { versionId }));
    const snapshot = await run((tx) => backend.getRoster(tx, { period: "2026-06-01" }));
    expect(snapshot.version?.id).toBe(versionId);
    expect(snapshot.version?.status).toBe("published");
  });

  it("getRosterVersion returns the row, or throws roster.not_found for an unknown id", async () => {
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period: "2026-07-06" }));
    const row = await run((tx) => backend.getRosterVersion(tx, { versionId }));
    expect(row.id).toBe(versionId);
    const code = await codeOfRejection(() =>
      run((tx) =>
        backend.getRosterVersion(tx, {
          versionId: "00000000-0000-0000-0000-000000000000",
        }),
      ),
    );
    expect(code).toBe("roster.not_found");
  });
});

describe("addShift", () => {
  function shiftInput(
    versionId: string,
    overrides: Partial<import("./clocking.js").AddShiftInput> = {},
  ) {
    return {
      versionId,
      personId,
      startsAt: "2026-08-03T09:00:00Z",
      startsOffsetMinutes: 0,
      endsAt: "2026-08-03T17:00:00Z",
      endsOffsetMinutes: 0,
      ...overrides,
    };
  }

  it("checks setup and cleanup together against the edited shift", async () => {
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period: "2030-01-07" }));
    const shiftId = await run((tx) =>
      backend.addShift(
        tx,
        shiftInput(versionId, {
          startsAt: "2030-01-07T09:00:00Z",
          endsAt: "2030-01-07T17:00:00Z",
          setupMinutes: 30,
          cleanupMinutes: 60,
          setupNote: "Open",
          cleanupNote: "Close",
        }),
      ),
    );
    expect((await suite.db.select().from(shifts)).find((row) => row.id === shiftId)).toMatchObject({
      setupNote: "Open",
      cleanupNote: "Close",
      setupMinutes: 30,
      cleanupMinutes: 60,
    });
    for (const patch of [
      { endsAt: "2030-01-07T10:15:00Z" },
      { cleanupMinutes: 465 },
      { setupMinutes: -15 },
      { cleanupMinutes: 17 },
    ]) {
      await expect(
        run((tx) => backend.updateShift(tx, { shiftId, ...patch })),
      ).rejects.toMatchObject({ code: "shift.invalid" });
    }
    await run((tx) => backend.updateShift(tx, { shiftId, endsAt: "2030-01-07T10:30:00Z" }));
    await expect(
      run((tx) => backend.addShift(tx, shiftInput(versionId, { setupMinutes: 495 }))),
    ).rejects.toMatchObject({ code: "shift.invalid" });
  });

  it("inserts a shift attached to the draft version and returns its id", async () => {
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period: "2026-08-03" }));
    const shiftId = await run((tx) => backend.addShift(tx, shiftInput(versionId)));
    const row = await suite.db.execute<{ roster_version_id: string; person_id: string }>(
      sql`select roster_version_id, person_id from shifts where id = ${shiftId}`,
    );
    expect(row.rows[0]!.roster_version_id).toBe(versionId);
    expect(row.rows[0]!.person_id).toBe(personId);
  });

  it("rejects a version that does not exist — roster.not_found", async () => {
    const code = await codeOfRejection(() =>
      run((tx) => backend.addShift(tx, shiftInput("00000000-0000-0000-0000-000000000000"))),
    );
    expect(code).toBe("roster.not_found");
  });

  it("rejects a PUBLISHED version — roster.not_draft", async () => {
    const versionId = await insertRosterVersion(suite.db, {
      periodStart: "2026-08-10",
      periodEnd: "2026-08-16",
    });
    await run((tx) => backend.publishRoster(tx, { versionId }));
    const code = await codeOfRejection(() =>
      run((tx) => backend.addShift(tx, shiftInput(versionId))),
    );
    expect(code).toBe("roster.not_draft");
  });

  it("rejects a non-positive interval (starts >= ends) — shift.invalid", async () => {
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period: "2026-08-17" }));
    const code = await codeOfRejection(() =>
      run((tx) =>
        backend.addShift(
          tx,
          shiftInput(versionId, {
            startsAt: "2026-08-17T17:00:00Z",
            endsAt: "2026-08-17T09:00:00Z",
          }),
        ),
      ),
    );
    expect(code).toBe("shift.invalid");
  });

  it("rejects an UNPARSEABLE startsAt/endsAt — shift.invalid", async () => {
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period: "2026-10-05" }));
    expect(
      await codeOfRejection(() =>
        run((tx) => backend.addShift(tx, shiftInput(versionId, { startsAt: "not-a-timestamp" }))),
      ),
    ).toBe("shift.invalid");
    expect(
      await codeOfRejection(() =>
        run((tx) => backend.addShift(tx, shiftInput(versionId, { endsAt: "not-a-timestamp" }))),
      ),
    ).toBe("shift.invalid");
  });

  it("refuses a personId that names no person — management.request_invalid, no row written", async () => {
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period: "2026-12-14" }));
    const refusal = await refusalOf(() =>
      run((tx) => backend.addShift(tx, shiftInput(versionId, { personId: UNKNOWN_ID }))),
    );
    expect(refusal).toEqual({
      code: "management.request_invalid",
      params: { field: "personId" },
    });
    expect(
      await countRows(sql`select count(*) as n from shifts where roster_version_id = ${versionId}`),
    ).toBe(0);
  });

  it("answers roster.not_found, not the person check, when the version is unknown too", async () => {
    const code = await codeOfRejection(() =>
      run((tx) =>
        backend.addShift(
          tx,
          shiftInput("00000000-0000-0000-0000-000000000000", { personId: UNKNOWN_ID }),
        ),
      ),
    );
    expect(code).toBe("roster.not_found");
  });
});

describe("updateShift / removeShift", () => {
  async function draftShift(period: string): Promise<{ versionId: string; shiftId: string }> {
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period }));
    const shiftId = await run((tx) =>
      backend.addShift(tx, {
        versionId,
        personId,
        startsAt: `${period}T09:00:00Z`,
        startsOffsetMinutes: 0,
        endsAt: `${period}T17:00:00Z`,
        endsOffsetMinutes: 0,
      }),
    );
    return { versionId, shiftId };
  }

  it("edits a shift's end time and retains its start", async () => {
    const { shiftId } = await draftShift("2026-09-07");
    await run((tx) =>
      backend.updateShift(tx, {
        shiftId,
        endsAt: "2026-09-07T15:00:00Z",
      }),
    );
    const row = await suite.db.execute<{ ends_at: string; starts_at: string }>(sql`
      select ends_at, starts_at
      from shifts where id = ${shiftId}`);
    expect(row.rows[0]!.ends_at).toBe("2026-09-07T15:00:00Z");
    expect(row.rows[0]!.starts_at).toBe("2026-09-07T09:00:00Z");
  });

  it("rejects an UNPARSEABLE startsAt/endsAt patch — shift.invalid (whichever field is present)", async () => {
    // Only the patched field is NaN; the effective interval mixes it with the stored value.
    const { shiftId } = await draftShift("2026-10-12");
    expect(
      await codeOfRejection(() =>
        run((tx) => backend.updateShift(tx, { shiftId, startsAt: "not-a-timestamp" })),
      ),
    ).toBe("shift.invalid");
    expect(
      await codeOfRejection(() =>
        run((tx) => backend.updateShift(tx, { shiftId, endsAt: "bogus" })),
      ),
    ).toBe("shift.invalid");
  });

  it("removes a shift", async () => {
    const { shiftId } = await draftShift("2026-09-14");
    await run((tx) => backend.removeShift(tx, { shiftId }));
    const row = await suite.db.execute(sql`select id from shifts where id = ${shiftId}`);
    expect(row.rows).toEqual([]);
  });

  it("rejects an unknown shift — shift.not_found (both verbs)", async () => {
    const missing = "00000000-0000-0000-0000-000000000000";
    expect(
      await codeOfRejection(() =>
        run((tx) => backend.updateShift(tx, { shiftId: missing, endsOffsetMinutes: 120 })),
      ),
    ).toBe("shift.not_found");
    expect(
      await codeOfRejection(() => run((tx) => backend.removeShift(tx, { shiftId: missing }))),
    ).toBe("shift.not_found");
  });

  it("refuses a personId patch that names no person — management.request_invalid, person unchanged", async () => {
    const { shiftId } = await draftShift("2026-12-28");
    const refusal = await refusalOf(() =>
      run((tx) => backend.updateShift(tx, { shiftId, personId: UNKNOWN_ID })),
    );
    expect(refusal).toEqual({
      code: "management.request_invalid",
      params: { field: "personId" },
    });
    const row = await suite.db.execute<{ person_id: string }>(
      sql`select person_id from shifts where id = ${shiftId}`,
    );
    expect(row.rows[0]!.person_id).toBe(personId);
  });

  it("answers shift.not_found, not the person check, when the shift is unknown too", async () => {
    const code = await codeOfRejection(() =>
      run((tx) =>
        backend.updateShift(tx, {
          shiftId: "00000000-0000-0000-0000-000000000000",
          personId: UNKNOWN_ID,
        }),
      ),
    );
    expect(code).toBe("shift.not_found");
  });

  it("rejects editing/removing a shift whose version is PUBLISHED — roster.not_draft", async () => {
    const versionId = await insertRosterVersion(suite.db, {
      periodStart: "2026-09-21",
      periodEnd: "2026-09-27",
    });
    const shiftId = await insertDraftShift(suite.db, {
      personId,
      startsAt: "2026-09-21T09:00:00Z",
      endsAt: "2026-09-21T17:00:00Z",
      rosterVersionId: versionId,
    });
    await run((tx) => backend.publishRoster(tx, { versionId }));
    expect(
      await codeOfRejection(() =>
        run((tx) => backend.updateShift(tx, { shiftId, endsOffsetMinutes: 120 })),
      ),
    ).toBe("roster.not_draft");
    expect(await codeOfRejection(() => run((tx) => backend.removeShift(tx, { shiftId })))).toBe(
      "roster.not_draft",
    );
  });
});

describe("a shift's times are stored in one spelling", () => {
  async function addOn(period: string, startsAt: string, endsAt: string) {
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period }));
    const shiftId = await run((tx) =>
      backend.addShift(tx, {
        versionId,
        personId,
        startsAt,
        startsOffsetMinutes: 0,
        endsAt,
        endsOffsetMinutes: 0,
      }),
    );
    return { versionId, shiftId };
  }

  async function storedTimes(shiftId: string) {
    const row = await suite.db.execute<{ starts_at: string; ends_at: string }>(
      sql`select starts_at, ends_at from shifts where id = ${shiftId}`,
    );
    return row.rows[0];
  }

  it("stores another offset, and fractional seconds, as the UTC whole second", async () => {
    const { shiftId } = await addOn(
      "2027-01-04",
      "2027-01-04T10:00:00+02:00",
      "2027-01-04T17:00:00.900Z",
    );
    expect(await storedTimes(shiftId)).toEqual({
      starts_at: "2027-01-04T08:00:00Z",
      ends_at: "2027-01-04T17:00:00Z",
    });
  });

  it("accepts a valid shift whose two spellings sort the wrong way as text", async () => {
    // As text "…T10:00:00+02:00" sorts after "…T09:00:00Z", though it is the earlier instant.
    const { shiftId } = await addOn(
      "2027-01-11",
      "2027-01-11T10:00:00+02:00",
      "2027-01-11T09:00:00Z",
    );
    expect(await storedTimes(shiftId)).toEqual({
      starts_at: "2027-01-11T08:00:00Z",
      ends_at: "2027-01-11T09:00:00Z",
    });
  });

  it("refuses an interval inside one second — shift.invalid, not a raw CHECK error", async () => {
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period: "2027-01-18" }));
    const rejection = await captureError(() =>
      run((tx) =>
        backend.addShift(tx, {
          versionId,
          personId,
          startsAt: "2027-01-18T09:00:00Z",
          startsOffsetMinutes: 0,
          endsAt: "2027-01-18T09:00:00.500Z",
          endsOffsetMinutes: 0,
        }),
      ),
    );
    expect(rejection).toMatchObject({
      code: "shift.invalid",
      params: { reason: "ends_not_after_starts" },
    });
  });

  it("refuses a year outside 0000–9999, whose ISO spelling has another width", async () => {
    const versionId = await run((tx) => backend.createRosterVersion(tx, { period: "2027-01-25" }));
    const rejection = await captureError(() =>
      run((tx) =>
        backend.addShift(tx, {
          versionId,
          personId,
          startsAt: "2027-01-25T09:00:00Z",
          startsOffsetMinutes: 0,
          endsAt: "+010000-01-01T00:00:00Z",
          endsOffsetMinutes: 0,
        }),
      ),
    );
    expect(rejection).toMatchObject({
      code: "shift.invalid",
      params: { reason: "year_out_of_range" },
    });
  });

  it("lists a week's shifts in time order, whatever spelling each was added in", async () => {
    const { versionId } = await addOn("2027-02-01", "2027-02-01T09:00:00Z", "2027-02-01T12:00:00Z");
    await run((tx) =>
      backend.addShift(tx, {
        versionId,
        personId,
        startsAt: "2027-02-01T10:00:00+02:00",
        startsOffsetMinutes: 0,
        endsAt: "2027-02-01T09:30:00Z",
        endsOffsetMinutes: 0,
      }),
    );
    const snapshot = await run((tx) => backend.getRoster(tx, { period: "2027-02-01" }));
    expect(snapshot.shifts.map((shift) => shift.startsAt)).toEqual([
      "2027-02-01T08:00:00Z",
      "2027-02-01T09:00:00Z",
    ]);
  });

  it("stores an edited time in the same spelling", async () => {
    const { shiftId } = await addOn("2027-02-08", "2027-02-08T09:00:00Z", "2027-02-08T17:00:00Z");
    await run((tx) =>
      backend.updateShift(tx, {
        shiftId,
        startsAt: "2027-02-08T12:30:00.250+02:00",
        endsAt: "2027-02-08T16:00:00+01:00",
      }),
    );
    expect(await storedTimes(shiftId)).toEqual({
      starts_at: "2027-02-08T10:30:00Z",
      ends_at: "2027-02-08T15:00:00Z",
    });
  });
});

describe("Hours against the published rota", () => {
  // One venue across the suite: each case starts with no roster.
  beforeEach(clearRoster);
  async function comparison(date = "2026-03-02") {
    const result = await run((tx) =>
      readManagerHours(tx, {
        selection: { kind: "week", date },
        clock: { timeZone: "UTC", dayCutover: "06:00", cutoverChanges: [] },
        now: new Date("2026-12-31T12:00Z"),
      }),
    );
    return result.people.flatMap(({ personId, hours }) =>
      hours.days.flatMap((day) =>
        day.comparison
          ? [
              {
                personId,
                workDate: day.date,
                workedMinutes: day.workedMinutes,
                plannedMinutes: day.comparison.plannedMinutes,
                shifts: day.comparison.shifts,
              },
            ]
          : [],
      ),
    );
  }
  async function seedSession(person: string, inAt: string, outAt: string): Promise<void> {
    const node = await seedNode(suite.db);
    const event = {
      nodeId: node,
      personId: person,
      offsetMinutes: 0,
      origin: jobOrigin("dashboard"),
    };
    await run(async (tx) => {
      await backend.clockIn(tx, { ...event, at: inAt });
      await backend.clockOut(tx, { ...event, at: outAt });
    });
  }
  async function publishWeek(): Promise<void> {
    const versionId = await seedRosterWeek(suite.db, "2026-03-02");
    await run((tx) => backend.publishRoster(tx, { versionId }));
  }

  it("matches a PUBLISHED planned shift to its worked session, and reports late minutes", async () => {
    const p = await seedPerson(suite.db, `pva-${crypto.randomUUID()}`);
    await insertDraftShift(suite.db, {
      personId: p,
      startsAt: "2026-03-02T09:00:00Z",
      endsAt: "2026-03-02T13:00:00Z",
    });
    await publishWeek(); // the shift is now on a published version
    await seedSession(p, "2026-03-02T09:15:00Z", "2026-03-02T13:00:00Z");
    const rows = await comparison();
    const row = rows.find((r) => r.personId === p && r.workDate === "2026-03-02")!;
    expect(row.plannedMinutes).toBe(240);
    expect(row.workedMinutes).toBe(225);
    expect(row.shifts).toMatchObject([{ differences: [{ kind: "late", minutes: 15 }] }]);
    expect(row.shifts[0]?.rota).toBeTruthy();
  });

  it("flags a no-show (published shift, not worked) and an unplanned day (worked, not planned)", async () => {
    const worker = await seedPerson(suite.db, `ns-${crypto.randomUUID()}`);
    await insertDraftShift(suite.db, {
      personId: worker,
      startsAt: "2026-03-03T09:00:00Z",
      endsAt: "2026-03-03T17:00:00Z",
    });
    await publishWeek();
    await seedSession(worker, "2026-03-04T09:00:00Z", "2026-03-04T12:00:00Z");
    const offRota = await seedPerson(suite.db, `off-rota-${crypto.randomUUID()}`);
    await seedSession(offRota, "2026-03-04T09:00:00Z", "2026-03-04T12:00:00Z");
    const rows = await comparison();
    expect(rows.find((r) => r.personId === offRota && r.workDate === "2026-03-04")).toMatchObject({
      workedMinutes: 180,
      shifts: [{ differences: [] }],
    });
    const noShow = rows.find((r) => r.personId === worker && r.workDate === "2026-03-03")!;
    expect(noShow.shifts).toMatchObject([{ differences: [{ kind: "no-show" }] }]);
    expect(noShow.workedMinutes).toBe(0);
    const unplanned = rows.find((r) => r.personId === worker && r.workDate === "2026-03-04")!;
    expect(unplanned.shifts).toMatchObject([{ differences: [{ kind: "unplanned" }] }]);
    expect(unplanned.plannedMinutes).toBe(0);
  });

  it("counts only the PUBLISHED version's shifts — excludes drafts and superseded versions", async () => {
    // "Planned" is the currently-published roster (owner decision), so a draft and a superseded
    // version must not manufacture phantom no-shows.
    const p = await seedPerson(suite.db, `pub-${crypto.randomUUID()}`);
    await insertDraftShift(suite.db, {
      personId: p,
      startsAt: "2026-03-02T09:00:00Z",
      endsAt: "2026-03-02T13:00:00Z",
    });
    await publishWeek();
    // Publishing B leaves the earlier shift on superseded A.
    await insertDraftShift(suite.db, {
      personId: p,
      startsAt: "2026-03-03T09:00:00Z",
      endsAt: "2026-03-03T17:00:00Z",
    });
    await publishWeek();
    // Inserted after the last publish, so it stays a draft.
    await insertDraftShift(suite.db, {
      personId: p,
      startsAt: "2026-03-04T09:00:00Z",
      endsAt: "2026-03-04T17:00:00Z",
    });
    const rows = await comparison();
    const plannedDays = rows
      .filter((r) => r.personId === p && r.plannedMinutes > 0)
      .map((r) => r.workDate);
    expect(plannedDays).toEqual(["2026-03-03"]);
  });

  it("excludes a session whose local day is OUTSIDE the window, includes one inside", async () => {
    const p = await seedPerson(suite.db, `bound-${crypto.randomUUID()}`);
    // The widened fetch grabs the days either side of the window; the filter must drop them.
    await seedSession(p, "2026-03-01T09:00:00Z", "2026-03-01T12:00:00Z");
    await seedSession(p, "2026-03-08T09:00:00Z", "2026-03-08T12:00:00Z");
    await seedSession(p, "2026-03-09T09:00:00Z", "2026-03-09T12:00:00Z");
    const rows = await comparison();
    const days = rows.filter((r) => r.personId === p).map((r) => r.workDate);
    expect(days).toEqual(["2026-03-08"]);
  });

  it("returns [] for a window with no shifts and no sessions", async () => {
    const rows = await comparison("2026-12-07");
    expect(rows).toEqual([]);
  });
});

describe("copyPublishedToDraft", () => {
  beforeEach(clearRoster);
  async function publishedWeek() {
    const versionId = await insertRosterVersion(suite.db, {});
    const shiftId = await insertDraftShift(suite.db, {
      personId,
      rosterVersionId: versionId,
      startsAt: "2026-01-05T23:30:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-01-06T03:30:00Z",
      endsOffsetMinutes: 120,
    });
    await run((tx) => backend.publishRoster(tx, { versionId, publishedByPersonId: personId }));
    return { versionId, shiftId };
  }

  it("copies an empty published period without inventing shifts or swaps", async () => {
    const versionId = await insertRosterVersion(suite.db, {
      periodStart: "2026-05-01",
      periodEnd: "2026-05-10",
    });
    await run((tx) => backend.publishRoster(tx, { versionId }));
    const result = await run((tx) => backend.copyPublishedToDraft(tx, { versionId }));
    expect(result.shiftIds).toEqual(new Map());
    expect(result.openSwaps).toEqual([]);
    expect(
      await run((tx) => backend.getRosterVersion(tx, { versionId: result.versionId })),
    ).toMatchObject({
      periodStart: "2026-05-01",
      periodEnd: "2026-05-10",
      status: "draft",
    });
    expect(await countRows(sql`select count(*) as n from shifts `)).toBe(0);
  });

  it("serializes two simultaneous copies so only one draft is created", async () => {
    const { versionId } = await publishedWeek();
    const results = await Promise.allSettled([
      run((tx) => backend.copyPublishedToDraft(tx, { versionId })),
      run((tx) => backend.copyPublishedToDraft(tx, { versionId })),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const failure = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(failure.reason).toMatchObject({ code: "roster.draft_exists", params: {} });
    expect(
      await countRows(sql`select count(*) as n from roster_versions where status='draft'`),
    ).toBe(1);
  });

  it("copies every shift field, keeps the published rows, and switches staff visibility only on publication", async () => {
    const { versionId, shiftId } = await publishedWeek();
    const original = await suite.db.execute(sql`select * from shifts where id=${shiftId}`);
    const versionBefore = await suite.db.execute(
      sql`select * from roster_versions where id=${versionId}`,
    );
    const result = await run((tx) => backend.copyPublishedToDraft(tx, { versionId }));
    expect(result.versionId).not.toBe(versionId);
    expect(result.openSwaps).toEqual([]);
    expect([...result.shiftIds.keys()]).toEqual([shiftId]);
    const copyId = result.shiftIds.get(shiftId)!;
    expect(copyId).not.toBe(shiftId);
    expect((await suite.db.execute(sql`select * from shifts where id=${copyId}`)).rows).toEqual([
      { ...original.rows[0], id: copyId, roster_version_id: result.versionId },
    ]);
    expect((await suite.db.execute(sql`select * from shifts where id=${shiftId}`)).rows).toEqual(
      original.rows,
    );
    expect(
      (await suite.db.execute(sql`select * from roster_versions where id=${versionId}`)).rows,
    ).toEqual(versionBefore.rows);
    const draft = await run((tx) => backend.getRosterVersion(tx, { versionId: result.versionId }));
    expect(draft).toMatchObject({
      periodStart: "2026-01-05",
      periodEnd: "2026-01-11",
      status: "draft",
      publishedAt: null,
      publishedByPersonId: null,
    });
    const own = () =>
      run((tx) => listShiftsForPerson(tx, { personId, from: "2026-01-05", to: "2026-01-12" }));
    expect((await own()).map((row) => row.id)).toEqual([shiftId]);
    await run((tx) => backend.publishRoster(tx, { versionId: result.versionId }));
    expect((await own()).map((row) => row.id)).toEqual([copyId]);
    expect((await run((tx) => backend.getRosterVersion(tx, { versionId }))).status).toBe(
      "superseded",
    );
  });

  it.each(["draft", "superseded"] as const)(
    "refuses a %s source without creating a version",
    async (status) => {
      const { versionId } = await publishedWeek();
      await suite.db.execute(
        sql`update roster_versions set status=${status}, published_at=${status === "draft" ? null : "2026-01-01T00:00:00Z"} where id=${versionId}`,
      );
      expect(
        await refusalOf(() => run((tx) => backend.copyPublishedToDraft(tx, { versionId }))),
      ).toEqual({ code: "roster.not_published", params: { rosterVersionId: versionId } });
      expect(await countRows(sql`select count(*) as n from roster_versions `)).toBe(1);
    },
  );

  it("refuses an unknown version", async () => {
    expect(
      await refusalOf(() =>
        run((tx) => backend.copyPublishedToDraft(tx, { versionId: UNKNOWN_ID })),
      ),
    ).toEqual({ code: "roster.not_found", params: { rosterVersionId: UNKNOWN_ID } });
  });

  it("refuses a second draft for the same period", async () => {
    const { versionId } = await publishedWeek();
    await insertRosterVersion(suite.db, {});
    expect(
      await refusalOf(() => run((tx) => backend.copyPublishedToDraft(tx, { versionId }))),
    ).toEqual({ code: "roster.draft_exists", params: {} });
    expect(await countRows(sql`select count(*) as n from roster_versions `)).toBe(2);
  });

  it("moves all replies but counts a request to anybody once", async () => {
    const { versionId, shiftId } = await publishedWeek();
    const other = await seedPerson(suite.db, "Possible cover");
    const [request] = await suite.db
      .insert(shiftSwaps)
      .values({ requestedByPersonId: personId, fromShiftId: shiftId, toPersonId: null })
      .returning();
    const [reply] = await suite.db
      .insert(shiftSwaps)
      .values({
        requestedByPersonId: personId,
        fromShiftId: shiftId,
        toPersonId: other,
        requestId: request!.id,
      })
      .returning();
    const copy = await run((tx) => backend.copyPublishedToDraft(tx, { versionId }));
    const fromShiftId = copy.shiftIds.get(shiftId);
    expect(copy.openSwaps).toEqual([{ swapId: request!.id, fromShiftId }]);
    expect(
      (await suite.db.execute(sql`select from_shift_id from shift_swaps where id = ${reply!.id}`))
        .rows,
    ).toEqual([{ from_shift_id: fromShiftId }]);
  });

  it("moves both ends of requested and accepted swaps, pauses acceptance until publication, and preserves manager decisions", async ({
    onTestFinished,
  }) => {
    vi.setSystemTime(new Date("2025-12-01T10:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { versionId, shiftId } = await publishedWeek();
    const other = await seedPerson(suite.db, "Return shift worker");
    const otherShift = await insertDraftShift(suite.db, {
      personId: other,
      rosterVersionId: versionId,
    });
    const swaps = new Map<string, string>();
    for (const status of ["requested", "accepted", "approved", "rejected"] as const) {
      swaps.set(
        status,
        await insertShiftSwap(suite.db, {
          requestedByPersonId: personId,
          fromShiftId: shiftId,
          toPersonId: other,
          toShiftId: otherShift,
          status,
        }),
      );
    }
    const copied = await run((tx) => backend.copyPublishedToDraft(tx, { versionId }));
    const copyId = copied.shiftIds.get(shiftId)!;
    expect(copied.openSwaps).toEqual(
      expect.arrayContaining(
        ["requested", "accepted"].map((status) => ({
          swapId: swaps.get(status)!,
          fromShiftId: copyId,
        })),
      ),
    );
    expect(copied.openSwaps).toHaveLength(2);
    for (const [status, swapId] of swaps) {
      const open = status === "requested" || status === "accepted";
      const { rows } = await suite.db.execute(
        sql`select from_shift_id, to_shift_id, status from shift_swaps where id=${swapId}`,
      );
      expect(rows).toEqual([
        {
          from_shift_id: open ? copyId : shiftId,
          to_shift_id: open ? copied.shiftIds.get(otherShift) : otherShift,
          status,
        },
      ]);
    }
    await expect(
      run((tx) => acceptSwap(tx, { swapId: swaps.get("requested")!, acceptingPersonId: other })),
    ).rejects.toMatchObject({ code: "swap.shift_unavailable" });
    const reject = () =>
      run((tx) =>
        decideSwap(tx, {
          swapId: swaps.get("accepted")!,
          decision: "rejected",
          decidedByPersonId: personId,
        }),
      );
    await expect(reject()).rejects.toMatchObject({ code: "swap.shift_unavailable" });
    await run((tx) => backend.publishRoster(tx, { versionId: copied.versionId }));
    await reject();
    await run(async (tx) => {
      await acceptSwap(tx, { swapId: swaps.get("requested")!, acceptingPersonId: other });
      await decideSwap(tx, {
        swapId: swaps.get("requested")!,
        decision: "approved",
        decidedByPersonId: personId,
      });
    });
    expect(
      (
        await suite.db.execute(
          sql`select status from shift_swaps where id=${swaps.get("requested")}`,
        )
      ).rows,
    ).toEqual([{ status: "approved" }]);
  });

  it("keeps an approved exchange when both draft copies of its shifts are deleted", async ({
    onTestFinished,
  }) => {
    vi.setSystemTime(new Date("2025-12-01T10:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { versionId, shiftId } = await publishedWeek();
    const other = await seedPerson(suite.db, "Approved exchange worker");
    const returnShiftId = await insertDraftShift(suite.db, {
      personId: other,
      rosterVersionId: versionId,
    });
    const swapId = await insertShiftSwap(suite.db, {
      requestedByPersonId: personId,
      fromShiftId: shiftId,
      toPersonId: other,
      toShiftId: returnShiftId,
      status: "accepted",
    });
    await run(async (tx) => {
      await decideSwap(tx, { swapId, decision: "approved", decidedByPersonId: personId });
      const draft = await backend.copyPublishedToDraft(tx, { versionId });
      await backend.removeShift(tx, { shiftId: draft.shiftIds.get(returnShiftId)! });
      await backend.removeShift(tx, { shiftId: draft.shiftIds.get(shiftId)! });
    });
    const { rows } = await suite.db.execute(
      sql`select status, from_shift_id, to_shift_id from shift_swaps where id=${swapId}`,
    );
    expect(rows).toEqual([
      { status: "approved", from_shift_id: shiftId, to_shift_id: returnShiftId },
    ]);
  });

  it("retargets a return shift from this week even when the offered shift belongs to another week", async () => {
    const { versionId, shiftId } = await publishedWeek();
    const other = await seedPerson(suite.db, "Other week worker");
    const outside = await insertDraftShift(suite.db, {
      personId: other,
      startsAt: "2026-01-12T09:00:00Z",
      endsAt: "2026-01-12T17:00:00Z",
    });
    const swapId = await insertShiftSwap(suite.db, {
      requestedByPersonId: other,
      fromShiftId: outside,
      toPersonId: personId,
      toShiftId: shiftId,
    });
    const copied = await run((tx) => backend.copyPublishedToDraft(tx, { versionId }));
    expect(
      (
        await suite.db.execute(
          sql`select from_shift_id, to_shift_id from shift_swaps where id=${swapId}`,
        )
      ).rows,
    ).toEqual([{ from_shift_id: outside, to_shift_id: copied.shiftIds.get(shiftId) }]);
    expect(copied.openSwaps).toEqual([{ swapId, fromShiftId: outside }]);
  });

  it("copies a week whose shifts and open swaps each fill more than one statement", async () => {
    const beyondOneStatement = (table: Parameters<typeof getTableColumns>[0]) =>
      Math.floor(SQL_VARIABLE_LIMIT / Object.keys(getTableColumns(table)).length) + 1;
    const versionId = await insertRosterVersion(suite.db, {});
    const other = await seedPerson(suite.db, "Bulk swap recipient");
    const originals = Array.from({ length: beyondOneStatement(shifts) }, (_, i) => ({
      id: `shift-${String(i).padStart(5, "0")}`,
      personId,
      startsAt: "2026-01-05T09:00:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-01-05T17:00:00Z",
      endsOffsetMinutes: 60,
      rosterVersionId: versionId,
    }));
    const swaps = originals.slice(0, beyondOneStatement(shiftSwaps)).map((shift, i) => ({
      id: `swap-${String(i).padStart(5, "0")}`,
      requestedByPersonId: personId,
      fromShiftId: shift.id,
      toPersonId: other,
    }));
    await run(async (tx) => {
      await insertInChunks(tx, shifts, originals);
      await insertInChunks(tx, shiftSwaps, swaps);
      await backend.publishRoster(tx, { versionId });
    });
    const copied = await run((tx) => backend.copyPublishedToDraft(tx, { versionId }));
    expect([...copied.shiftIds.keys()].sort()).toEqual(originals.map((shift) => shift.id));
    expect(
      await countRows(
        sql`select count(*) as n from shifts where roster_version_id = ${copied.versionId}`,
      ),
    ).toBe(originals.length);
    expect(copied.openSwaps).toEqual(
      swaps.map((swap) => ({
        swapId: swap.id,
        fromShiftId: copied.shiftIds.get(swap.fromShiftId),
      })),
    );
    const { rows } = await suite.db.execute<{ id: string; from_shift_id: string }>(
      sql`select id, from_shift_id from shift_swaps order by id`,
    );
    expect(rows).toEqual(
      swaps.map((swap) => ({ id: swap.id, from_shift_id: copied.shiftIds.get(swap.fromShiftId) })),
    );
  });

  it("rolls back the copy and pending swap move when its caller's transaction fails", async () => {
    const { versionId, shiftId } = await publishedWeek();
    const other = await seedPerson(suite.db, "Swap recipient");
    const swapId = await insertShiftSwap(suite.db, {
      requestedByPersonId: personId,
      fromShiftId: shiftId,
      toPersonId: other,
    });
    await expect(
      run(async (tx) => {
        await backend.copyPublishedToDraft(tx, { versionId });
        throw new Error("after copy");
      }),
    ).rejects.toThrow("after copy");
    expect(await countRows(sql`select count(*) as n from roster_versions `)).toBe(1);
    expect(await countRows(sql`select count(*) as n from shifts `)).toBe(1);
    expect(
      (await suite.db.execute(sql`select from_shift_id from shift_swaps where id=${swapId}`)).rows,
    ).toEqual([{ from_shift_id: shiftId }]);
  });
});

describe("a shift's rota week", () => {
  it("refuses a shift with no rota week", async () => {
    await expect(
      run(async (tx) =>
        tx.execute(sql`
      insert into shifts (id, person_id, starts_at, starts_offset_minutes,
        ends_at, ends_offset_minutes, roster_version_id, created_at)
      values ('weekless', ${personId}, '2026-01-05T09:00:00.000Z', 0,
        '2026-01-05T17:00:00.000Z', 0, null, '2026-01-05T08:00:00.000Z')`),
      ),
    ).rejects.toThrow("NOT NULL constraint failed: shifts.roster_version_id");
  });

  it("deleting a draft week deletes its shifts", async () => {
    const versionId = await insertRosterVersion(suite.db, {
      periodStart: "2040-01-02",
      periodEnd: "2040-01-08",
    });
    const shiftId = await insertDraftShift(suite.db, { personId, rosterVersionId: versionId });
    await run(async (tx) => tx.execute(sql`delete from roster_versions where id=${versionId}`));
    expect((await suite.db.execute(sql`select id from shifts where id=${shiftId}`)).rows).toEqual(
      [],
    );
  });
});
