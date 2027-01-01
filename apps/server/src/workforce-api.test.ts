import { setBreakRule } from "@waitron/workforce";
import { mountManagementAttendanceApi } from "./management-attendance-api.js";
import {
  insertAbsence,
  insertDraftShift,
  seedEmployment,
  seedRosterWeek,
} from "@waitron/workforce/test/fixtures.js";
import type { RuleFigures } from "@waitron/country";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { sessionHolding } from "./testing/session-holding.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import * as workforce from "@waitron/workforce";
import { WorkforceBackend } from "@waitron/workforce";
import { jobOrigin } from "@waitron/shared";
import { eq } from "drizzle-orm";
import {
  ensureFixtureJobRole,
  seedVenueSettings,
  seedKitchenStation,
  seedNode,
} from "@waitron/db/testing/seed.js";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CORE_MIGRATIONS, readVenueClock, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { ALL_MODULES } from "./modules.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import {
  listSwapsForPerson,
  listAbsencesForPerson,
  WORKFORCE_MIGRATIONS,
  type WorkRulesData,
  attendanceDays,
  absences,
  employments,
  employmentTerms,
  ruleProfiles,
  ruleProfileVersions,
  shiftSwaps,
  shifts,
  rosterVersions,
} from "@waitron/workforce";
import type { Logger } from "./logger.js";
import { mountWorkforceApi } from "./workforce-api.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import "./errors.js";

const noopLog: Logger = () => {};
let personId: string;
let managerCookie: string;
let staffId: string;
let staffCookie: string;

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
  timeoutMs: 60_000,
  setup: async (db) => {
    const seeded = await withTransaction(db, async (tx) => {
      await seedVenue(tx, {
        name: "Main",
        timeZone: "Europe/Madrid",
        invoiceLocales: ["es-ES"],
      });
      // Through the table definitions, not raw SQL: every `id` here is a NOT NULL `$defaultFn`
      // generator a raw insert never reaches.
      const [mgr] = await seedPersons(tx, {
        displayName: "The Manager",
        pinHash: fixturePinHash("1234"),
        role: "manager",
      });
      const [stf] = await seedPersons(tx, {
        displayName: "The Clerk",
        pinHash: fixturePinHash("1234"),
        role: "staff",
      });
      const mSes = await startManagementSession(tx, { method: "password", personId: mgr!.id });
      const sSes = await startManagementSession(tx, { method: "password", personId: stf!.id });
      return {
        personId: mgr!.id,
        mSid: mSes.token,
        sSid: sSes.token,
        staffId: stf!.id,
      };
    });
    personId = seeded.personId;
    staffId = seeded.staffId;
    managerCookie = `${MANAGEMENT_COOKIE}=${seeded.mSid}`;
    staffCookie = `${MANAGEMENT_COOKIE}=${seeded.sSid}`;
  },
});

function mountApp(attendanceEnabled = false): Hono {
  const app = new Hono();
  // A placeholder nodeId: no route here appends a clock event (only roster/swap/absence), so it is
  // plumbed into cfg but never reaches the chain.
  mountWorkforceApi(
    app,
    {
      db: suite.db,
      attendanceEnabled,
      cfg: { nodeId: "00000000-0000-4000-8000-000000000000" },
    },
    noopLog,
  );
  return app;
}

const BAR = { kind: "profile", name: "Bar" };
const figuresOf = (figures: Partial<RuleFigures>): RuleFigures => ({
  ...NEUTRAL_WORK_RULES.profileStart,
  ...figures,
});
async function clearRules(): Promise<void> {
  await suite.db.delete(workforce.personLimits);
  await suite.db.delete(workforce.beforeWaitron);
  await suite.db.delete(employmentTerms);
  await suite.db.delete(employments);
  await suite.db.delete(ruleProfileVersions);
  await suite.db.delete(ruleProfiles);
}
/** The profile "Bar", every rule off but `figures`, and a 40-hour contract on it for each person. */
async function seedRules(figures: Partial<RuleFigures>, people = [personId]): Promise<void> {
  const startsOn = "2026-01-01";
  const [profile] = await suite.db
    .insert(ruleProfiles)
    .values({ name: "Bar", nameFolded: "bar" })
    .returning();
  const profileId = profile!.id;
  await suite.db
    .insert(ruleProfileVersions)
    .values({ profileId, startsOn, figures: figuresOf(figures) });
  for (const person of people) {
    const employmentId = await seedEmployment(suite.db, { personId: person });
    await suite.db.insert(employmentTerms).values({
      employmentId,
      startsOn,
      fullTime: true,
      minutesPerWeek: 2400,
      profileId,
      differences: {},
    });
  }
}

async function send(
  app: Hono,
  method: string,
  path: string,
  opts: { body?: unknown; cookie?: string | null } = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const cookie = opts.cookie === undefined ? managerCookie : opts.cookie;
  if (cookie !== null) headers["cookie"] = cookie;
  return app.request(path, {
    method,
    headers,
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  });
}

async function refusal(res: Response): Promise<[number, string, unknown]> {
  const body = (await res.json()) as { error: { code: string; params: unknown } };
  return [res.status, body.error.code, body.error.params];
}

describe("mountWorkforceApi — roster read/create", () => {
  it("shows only the time off and its dates to a rota manager", async () => {
    const app = mountApp();
    const url = "/management-api/roster/time-off?week=2026-12-28";
    registerModulePermissions(ALL_MODULES.flatMap((m) => m.permissions ?? []));
    const viewer = await sessionHolding(suite.db, ["venue.view"]);
    expect((await send(app, "GET", url, { cookie: viewer.cookie })).status).toBe(403);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
      const { cookie, personId } = await sessionHolding(suite.db, ["schedule.manage"]);
      const startsOn = "2026-12-01";
      const [job] = await suite.db
        .insert(workforce.employments)
        .values({ personId, startDate: startsOn })
        .returning();
      const employmentId = job!.id;
      await suite.db.insert(workforce.employmentTerms).values({
        employmentId,
        startsOn,
        fullTime: true,
        minutesPerWeek: 2400,
      });
      const by = "2027-01-15";
      await suite.db.insert(workforce.beforeWaitron).values({
        employmentId,
        countFrom: startsOn,
        owedMinutes: 240,
        owedBy: by,
      });
      const res = await send(app, "GET", url, { cookie });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual([
        { personId, totalMinutes: 240, owed: [{ minutes: 240, by }] },
      ]);
      const [request] = await suite.db
        .insert(absences)
        .values({
          personId,
          kind: "holiday",
          startsOn: "2026-12-31",
          endsOn: "2026-12-31",
        })
        .returning();
      const requests = await send(app, "GET", "/management-api/absences", { cookie });
      await withTransaction(suite.db, (tx) =>
        workforce.setAbsenceStatus(tx, {
          absenceId: request!.id,
          status: "rejected",
          decidedByPersonId: personId,
        }),
      );
      expect(await requests.json()).toMatchObject([
        { personId, holidayBalances: [{ year: 2026, left: 2 }] },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("GET /management-api/roster returns { version: null, shifts: [] } for an empty week", async () => {
    const res = await send(mountApp(), "GET", `/management-api/roster?period=2026-03-02`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ version: null, shifts: [] });
  });

  it("POST /management-api/roster creates a draft and returns { versionId } (201)", async () => {
    const res = await send(mountApp(), "POST", "/management-api/roster", {
      body: { period: "2026-03-09" },
    });
    expect(res.status).toBe(201);
    expect((await res.json()) as { versionId: string }).toMatchObject({
      versionId: expect.any(String),
    });
  });

  it("400s a malformed period on POST (management.request_invalid)", async () => {
    const res = await send(mountApp(), "POST", "/management-api/roster", {
      body: { period: "not-a-date" },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s a POST /roster with a MALFORMED body (never a 500)", async () => {
    // `readJsonBody` coerces the malformed body to `{}`, so `requirePeriod` rejects the missing
    // period. Sent raw, since `send` would JSON.stringify a valid body.
    const res = await mountApp().request("/management-api/roster", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: managerCookie },
      body: "{ not json",
    });
    expect(res.status).toBe(400);
  });

  it("400s a shaped-but-invalid calendar date on POST (2026-02-30 → request_invalid, never a 500)", async () => {
    // Shape passes the YYYY-MM-DD regex but Feb 30 is not a real day.
    const res = await send(mountApp(), "POST", "/management-api/roster", {
      body: { period: "2026-02-30" },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s a shaped-but-invalid calendar date on GET (2026-13-01 → request_invalid, never a 500)", async () => {
    const res = await send(mountApp(), "GET", `/management-api/roster?period=2026-13-01`);
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("401s an unauthenticated request", async () => {
    const res = await send(mountApp(), "GET", "/management-api/roster?period=2026-03-02", {
      cookie: null,
    });
    expect(res.status).toBe(401);
  });

  it("403s a staff-role session (no schedule.manage)", async () => {
    const res = await send(mountApp(), "POST", "/management-api/roster", {
      body: { period: "2026-03-09" },
      cookie: staffCookie,
    });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });
  });
});

describe("mountWorkforceApi — shift routes", () => {
  async function draftVersion(period: string): Promise<string> {
    const res = await send(mountApp(), "POST", "/management-api/roster", {
      body: { period },
    });
    return ((await res.json()) as { versionId: string }).versionId;
  }
  const shiftBody = (day: string) => ({
    personId,
    startsAt: `${day}T09:00:00Z`,
    startsOffsetMinutes: 0,
    endsAt: `${day}T17:00:00Z`,
    endsOffsetMinutes: 0,
  });

  it("POST …/roster/:versionId/shifts adds a shift (201) and GET roster shows it", async () => {
    const app = mountApp();
    const versionId = await draftVersion("2026-04-06");
    const res = await send(app, "POST", `/management-api/roster/${versionId}/shifts`, {
      body: shiftBody("2026-04-06"),
    });
    expect(res.status).toBe(201);
    const { shiftId } = (await res.json()) as { shiftId: string };
    const roster = await send(app, "GET", `/management-api/roster?period=2026-04-06`);
    expect(
      ((await roster.json()) as { shifts: { id: string }[] }).shifts.map((s) => s.id),
    ).toContain(shiftId);
  });

  it("accepts and stores an overnight shift across the summer-time change", async () => {
    const app = mountApp();
    const versionId = await draftVersion("2026-03-23");
    const shift = {
      personId,
      startsAt: "2026-03-28T21:00:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-03-29T02:00:00Z",
      endsOffsetMinutes: 120,
    };
    const added = await send(app, "POST", `/management-api/roster/${versionId}/shifts`, {
      body: shift,
    });
    expect(added.status).toBe(201);
    const { shiftId } = (await added.json()) as { shiftId: string };
    const roster = await send(app, "GET", `/management-api/roster?period=2026-03-23`);
    expect(roster.status).toBe(200);
    expect(((await roster.json()) as { shifts: unknown[] }).shifts).toContainEqual({
      id: shiftId,
      rosterVersionId: versionId,
      ...shift,
    });
  });

  it("PATCH …/roster/shifts/:shiftId edits a shift (204)", async () => {
    const app = mountApp();
    const versionId = await draftVersion("2026-04-13");
    const add = await send(app, "POST", `/management-api/roster/${versionId}/shifts`, {
      body: shiftBody("2026-04-13"),
    });
    const { shiftId } = (await add.json()) as { shiftId: string };
    const res = await send(app, "PATCH", `/management-api/roster/shifts/${shiftId}`, {
      body: { endsAt: "2026-04-13T16:00:00Z" },
    });
    expect(res.status).toBe(204);
  });

  it("PATCH …/roster/shifts/:shiftId moves the person and times it names and retains the other fields", async () => {
    const app = mountApp();
    const versionId = await draftVersion("2026-06-01");
    const add = await send(app, "POST", `/management-api/roster/${versionId}/shifts`, {
      body: shiftBody("2026-06-01"),
    });
    const { shiftId } = (await add.json()) as { shiftId: string };
    const [other] = await seedPersons(suite.db, {
      displayName: "The Cover",
      pinHash: fixturePinHash("1234"),
      role: "staff",
    });
    const res = await send(app, "PATCH", `/management-api/roster/shifts/${shiftId}`, {
      body: {
        personId: other!.id,
        startsAt: "2026-06-01T10:00:00Z",
        startsOffsetMinutes: 120,
        endsAt: "2026-06-01T18:00:00Z",
        endsOffsetMinutes: 60,
      },
    });
    expect(res.status).toBe(204);
    const roster = await send(app, "GET", `/management-api/roster?period=2026-06-01`);
    const shift = ((await roster.json()) as { shifts: Record<string, unknown>[] }).shifts.find(
      (s) => s.id === shiftId,
    );
    expect(shift).toMatchObject({
      personId: other!.id,
      startsAt: "2026-06-01T10:00:00Z",
      startsOffsetMinutes: 120,
      endsAt: "2026-06-01T18:00:00Z",
      endsOffsetMinutes: 60,
    });
  });

  it.each([
    ["personId", "2026-06-08", { personId: "not-a-uuid" }],
    ["endsAt", "2026-06-15", { endsAt: "nope" }],
    ["endsOffsetMinutes", "2026-06-22", { endsOffsetMinutes: 900 }],
    ["startsOffsetMinutes", "2026-06-29", { startsOffsetMinutes: 900 }],
  ])("PATCH …/roster/shifts/:shiftId refuses a malformed %s", async (field, week, body) => {
    const app = mountApp();
    const versionId = await draftVersion(week);
    const add = await send(app, "POST", `/management-api/roster/${versionId}/shifts`, {
      body: shiftBody(week),
    });
    expect(add.status).toBe(201);
    const { shiftId } = (await add.json()) as { shiftId: string };
    const res = await send(app, "PATCH", `/management-api/roster/shifts/${shiftId}`, { body });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field } },
    });
  });

  it("DELETE …/roster/shifts/:shiftId removes a shift (204)", async () => {
    const app = mountApp();
    const versionId = await draftVersion("2026-04-20");
    const add = await send(app, "POST", `/management-api/roster/${versionId}/shifts`, {
      body: shiftBody("2026-04-20"),
    });
    const { shiftId } = (await add.json()) as { shiftId: string };
    const res = await send(app, "DELETE", `/management-api/roster/shifts/${shiftId}`);
    expect(res.status).toBe(204);
  });

  it("404s a shift route with an unknown shift id (shift.not_found)", async () => {
    const res = await send(
      mountApp(),
      "DELETE",
      "/management-api/roster/shifts/00000000-0000-0000-0000-000000000000",
    );
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "shift.not_found" },
    });
  });

  it("400s a non-UUID :shiftId (shared.invalid_id, never a 500)", async () => {
    const res = await send(mountApp(), "DELETE", "/management-api/roster/shifts/not-a-uuid");
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "shared.invalid_id" },
    });
  });

  it("400s a non-parseable startsAt on add (management.request_invalid, never a 500)", async () => {
    const app = mountApp();
    const versionId = await draftVersion("2026-04-27");
    const res = await send(app, "POST", `/management-api/roster/${versionId}/shifts`, {
      body: { ...shiftBody("2026-04-27"), startsAt: "nope" },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it.each([["personId"]])(
    "400s an add whose %s names no row (management.request_invalid, never a 500)",
    async (field) => {
      const app = mountApp();
      const versionId = await draftVersion(field === "personId" ? "2026-12-14" : "2026-12-21");
      const res = await send(app, "POST", `/management-api/roster/${versionId}/shifts`, {
        body: { ...shiftBody("2026-12-14"), [field]: crypto.randomUUID() },
      });
      expect(await refusal(res)).toEqual([400, "management.request_invalid", { field }]);
    },
  );

  it("400s a PATCH whose personId names no person (management.request_invalid, never a 500)", async () => {
    const app = mountApp();
    const versionId = await draftVersion("2026-12-28");
    const add = await send(app, "POST", `/management-api/roster/${versionId}/shifts`, {
      body: shiftBody("2026-12-28"),
    });
    const { shiftId } = (await add.json()) as { shiftId: string };
    const res = await send(app, "PATCH", `/management-api/roster/shifts/${shiftId}`, {
      body: { personId: crypto.randomUUID() },
    });
    expect(await refusal(res)).toEqual([400, "management.request_invalid", { field: "personId" }]);
  });

  it("400s an out-of-range startsOffsetMinutes on add (management.request_invalid, never a 500)", async () => {
    // 900 is an integer, so requireBodyInt passes it; the route's range check refuses it.
    const app = mountApp();
    const versionId = await draftVersion("2026-05-25");
    const res = await send(app, "POST", `/management-api/roster/${versionId}/shifts`, {
      body: { ...shiftBody("2026-05-25"), startsOffsetMinutes: 900 },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });
});

async function planned(
  startsAt: string,
  endsAt: string,
  rosterVersionId: string | null = null,
  offset = 0,
  worker = personId,
) {
  const [row] = await suite.db
    .insert(shifts)
    .values({
      personId: worker,
      startsAt,
      endsAt,
      startsOffsetMinutes: offset,
      endsOffsetMinutes: offset,
      rosterVersionId:
        rosterVersionId ??
        (await seedRosterWeek(
          suite.db,
          new Date(Date.parse(startsAt) + offset * 60000).toISOString().slice(0, 10),
        )),
    })
    .returning();
  return row!.id;
}

describe("mountWorkforceApi — publish", () => {
  afterEach(clearRules);

  it("keeps a worker's pay out of the roster, its warnings and publication", async () => {
    const [worker] = await seedPersons(suite.db, {
      displayName: "Marta",
      pinHash: fixturePinHash("4321"),
      role: "staff",
    });
    await seedRules({ maxDayMinutes: 540 }, [worker!.id]);
    await suite.db.update(employmentTerms).set({
      payUnit: "month",
      payAmount: 158743,
      paymentsPerYear: 14,
      payToCheck: true,
    });
    const app = mountApp();
    const root = "/management-api/roster";
    const period = "2026-07-06";
    const create = await send(app, "POST", root, { body: { period } });
    const { versionId } = (await create.json()) as { versionId: string };
    const shift = await send(app, "POST", root + "/" + versionId + "/shifts", {
      body: {
        personId: worker!.id,
        startsAt: period + "T09:00:00Z",
        startsOffsetMinutes: 0,
        endsAt: period + "T14:00:00Z",
        endsOffsetMinutes: 0,
      },
    });
    expect(shift.ok).toBe(true);
    for (const response of [
      await send(app, "GET", root + "?period=" + period),
      await send(app, "GET", root + "/breaches?period=" + period),
      await send(app, "POST", root + "/" + versionId + "/publish"),
    ]) {
      expect(response.status).toBe(200);
      expect(await response.text()).not.toMatch(
        /"pay|extra_hour_pay|social_security_rate|socialSecurityBasisPoints|158743/i,
      );
    }
  });

  it("publishes a draft and returns { breaches } (a clean roster → empty array)", async () => {
    await seedRules({ maxDayMinutes: 540 });
    const app = mountApp();
    const create = await send(app, "POST", "/management-api/roster", {
      body: { period: "2026-05-04" },
    });
    const { versionId } = (await create.json()) as { versionId: string };
    await send(app, "POST", `/management-api/roster/${versionId}/shifts`, {
      body: {
        personId,
        startsAt: "2026-05-04T09:00:00Z",
        startsOffsetMinutes: 0,
        endsAt: "2026-05-04T14:00:00Z",
        endsOffsetMinutes: 0,
      },
    });
    const res = await send(app, "POST", `/management-api/roster/${versionId}/publish`);
    expect(res.status).toBe(200);
    expect((await res.json()) as { breaches: unknown[] }).toEqual({ breaches: [] });
  });

  it("returns the advisory breaches but still publishes a breaching roster (owner decision 2026-08-02)", async () => {
    await seedRules({ maxDayMinutes: 540, minRestMinutes: 720 });
    const app = mountApp();
    const create = await send(app, "POST", "/management-api/roster", {
      body: { period: "2026-05-11" },
    });
    const { versionId } = (await create.json()) as { versionId: string };
    // The published week before ends at 22:00 on Sunday.
    await planned("2026-05-10T16:00:00Z", "2026-05-10T20:00:00Z");
    await send(app, "POST", `/management-api/roster/${versionId}/shifts`, {
      body: {
        personId,
        startsAt: "2026-05-11T06:00:00Z",
        startsOffsetMinutes: 0,
        endsAt: "2026-05-11T18:00:00Z",
        endsOffsetMinutes: 0,
      },
    });
    const res = await send(app, "POST", `/management-api/roster/${versionId}/publish`);
    expect(res.status).toBe(200);
    const monday = { personId, businessDay: "2026-05-11", source: BAR };
    expect(await res.json()).toEqual({
      breaches: [
        {
          ...monday,
          kind: "rest_too_short",
          previousShiftId: expect.any(String),
          shiftId: expect.any(String),
          startsAt: "2026-05-11T06:00:00Z",
          startsOffsetMinutes: 0,
          restMinutes: 600,
          requiredMinutes: 720,
        },
        { ...monday, kind: "exceeds_daily_max", plannedMinutes: 705, maxMinutes: 540 },
      ],
    });
    // Still published:
    const roster = await send(app, "GET", `/management-api/roster?period=2026-05-11`);
    expect(((await roster.json()) as { version: { status: string } }).version.status).toBe(
      "published",
    );
  });

  it("publishes without labour warnings when the venue has no profile and no contract", async () => {
    const app = mountApp();
    const create = await send(app, "POST", "/management-api/roster", {
      body: { period: "2026-05-18" },
    });
    const { versionId } = (await create.json()) as { versionId: string };
    await planned("2026-05-18T06:00:00Z", "2026-05-18T20:00:00Z", versionId);
    const res = await send(app, "POST", `/management-api/roster/${versionId}/publish`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ breaches: [] });
    const roster = await send(app, "GET", `/management-api/roster?period=2026-05-18`);
    expect(await roster.json()).toMatchObject({
      version: { id: versionId, status: "published" },
    });
  });

  it("leaves the roster draft when reading its labour rules fails unexpectedly", async () => {
    const app = mountApp();
    const create = await send(app, "POST", "/management-api/roster", {
      body: { period: "2026-08-17" },
    });
    const { versionId } = (await create.json()) as { versionId: string };
    const spy = vi
      .spyOn(workforce, "readWorkRules")
      .mockRejectedValueOnce(new Error("rules probe"));
    try {
      const response = await send(app, "POST", `/management-api/roster/${versionId}/publish`);
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: { code: "server.internal" } });
      const read = await send(app, "GET", `/management-api/roster?period=2026-08-17`);
      expect(await read.json()).toMatchObject({ version: { id: versionId, status: "draft" } });
    } finally {
      spy.mockRestore();
    }
  });

  it("404s publish of an unknown version (roster.not_found)", async () => {
    const res = await send(
      mountApp(),
      "POST",
      "/management-api/roster/00000000-0000-0000-0000-000000000000/publish",
    );
    expect(res.status).toBe(404);
  });
});

describe("mountWorkforceApi — swap + absence approvals", () => {
  async function seedAcceptedSwap(
    paused = false,
    day = "2054-03-16",
    partner = personId,
  ): Promise<string> {
    return withTransaction(suite.db, async (tx) => {
      const versionId = await seedRosterWeek(tx, day);
      const [shift] = await tx
        .insert(shifts)
        .values({
          rosterVersionId: versionId,
          personId,
          startsAt: `${day}T09:00:00Z`,
          startsOffsetMinutes: 0,
          endsAt: `${day}T13:00:00Z`,
          endsOffsetMinutes: 0,
        })
        .returning({ id: shifts.id });
      const [swap] = await tx
        .insert(shiftSwaps)
        .values({
          requestedByPersonId: personId,
          fromShiftId: shift!.id,
          toPersonId: partner,
          status: "accepted",
        })
        .returning({ id: shiftSwaps.id });
      if (!paused) await new WorkforceBackend().publishRoster(tx, { versionId });
      return swap!.id;
    });
  }
  async function seedRequestedAbsence(): Promise<string> {
    return withTransaction(suite.db, async (tx) => {
      const [r] = await tx
        .insert(absences)
        .values({
          personId,
          kind: "holiday",
          startsOn: "2026-03-02",
          endsOn: "2026-03-04",
        })
        .returning({ id: absences.id });
      return r!.id;
    });
  }

  it("shows a manager's decline to both swap partners and only the employee on leave", async () => {
    const app = mountApp();
    const swap = await seedAcceptedSwap(false, "2054-04-06", staffId);
    const absence = await seedRequestedAbsence();
    for (const [kind, id, reason] of [
      ["swaps", swap, "Cover needed"],
      ["absences", absence, "Fully booked"],
    ]) {
      const url = `/management-api/${kind}/${id}/decide`;
      const response = await send(app, "POST", url, {
        body: { decision: "rejected", reason: `  ${reason}  ` },
      });
      expect(response.status).toBe(204);
    }
    await withTransaction(suite.db, async (tx) => {
      for (const viewer of [personId, staffId]) {
        const rows = await listSwapsForPerson(tx, { personId: viewer });
        expect(rows.find((r) => r.id === swap)).toMatchObject({
          status: "rejected",
          declineReason: "Cover needed",
          otherPersonName: viewer === personId ? "The Clerk" : "The Manager",
          direction: viewer === personId ? "requested_by_me" : "offered_to_me",
        });
      }
      const own = await listAbsencesForPerson(tx, { personId });
      expect(own.find((r) => r.id === absence)).toMatchObject({
        status: "rejected",
        declineReason: "Fully booked",
        note: null,
      });
      const others = await listAbsencesForPerson(tx, { personId: staffId });
      expect(others.some((r) => r.id === absence)).toBe(false);
    });
  });

  it("adds five finished days to six requests only for viewers who can decide both", async () => {
    registerModulePermissions(ALL_MODULES.flatMap((m) => m.permissions ?? []));
    const hours = await sessionHolding(suite.db, ["workforce.correct"]);
    const other = await sessionHolding(suite.db, ["workforce.correct"]);
    const both = await sessionHolding(suite.db, ["workforce.correct", "schedule.manage"]);
    const schedule = await sessionHolding(suite.db, ["schedule.manage"]);
    const nodeId = await seedNode(suite.db);
    const backend = new WorkforceBackend();
    await withTransaction(suite.db, async (tx) => {
      for (const day of ["01", "02", "03", "04", "05"]) {
        const common = {
          nodeId,
          personId: hours.personId,
          origin: jobOrigin("dashboard"),
          offsetMinutes: 0,
        };
        await backend.clockIn(tx, { ...common, at: `2026-01-${day}T08:00:00Z` });
        await backend.clockOut(tx, { ...common, at: `2026-01-${day}T16:00:00Z` });
      }
    });
    for (let i = 0; i < 6; i++) await seedRequestedAbsence();
    const app = mountApp(true);
    const read = (cookie: string, enabled = true) =>
      send(enabled ? app : mountApp(), "GET", "/management-api/approvals/count", {
        cookie,
      });
    using scans = vi.spyOn(workforce, "readAttendanceManagerQueue");
    const write = vi.spyOn(suite.db, "withWriteLock");
    const combined = await read(both.cookie);
    const writes = write.mock.calls.length;
    write.mockRestore();
    expect(writes).toBe(0);
    expect(combined.status).toBe(200);
    expect(await combined.json()).toEqual({ count: 11 });
    expect(await (await read(schedule.cookie)).json()).toEqual({ count: 6 });
    expect(await (await read(both.cookie, false)).json()).toEqual({ count: 6 });
    expect(await (await read(other.cookie)).json()).toEqual({ count: 5 });
    expect(await (await read(hours.cookie)).json()).toEqual({ count: 0 });
    expect((await read(hours.cookie, false)).status).toBe(403);
    expect(scans).toHaveBeenCalledTimes(1);

    const shift = {
      nodeId,
      personId: hours.personId,
      origin: jobOrigin("dashboard"),
      offsetMinutes: 0,
    };
    await withTransaction(suite.db, async (tx) => {
      await backend.clockIn(tx, { ...shift, at: "2026-01-06T08:00:00Z" });
      await backend.clockOut(tx, { ...shift, at: "2026-01-06T16:00:00Z" });
    });
    scans.mockRejectedValueOnce(new Error("hours unavailable"));
    expect((await read(other.cookie)).status).toBe(500);
    expect(await (await read(other.cookie)).json()).toEqual({ count: 6 });
  });

  it("names both swap partners and a suspended absence requester with schedule.manage alone", async () => {
    const { cookie, personId: cover } = await sessionHolding(suite.db, ["schedule.manage"], {
      displayName: "The Cover Manager",
    });
    const [worker] = await seedPersons(suite.db, {
      displayName: "Former Cook",
      status: "suspended",
    });
    const absence = await insertAbsence(suite.db, { personId: worker!.id });
    const swap = await seedAcceptedSwap(false, "2054-04-06", cover);
    const app = mountApp();
    const swaps = await send(app, "GET", "/management-api/swaps", { cookie });
    const absencesList = await send(app, "GET", "/management-api/absences", { cookie });
    expect.soft(await swaps.json()).toContainEqual(
      expect.objectContaining({
        id: swap,
        requester: "The Manager",
        offeredTo: "The Cover Manager",
      }),
    );
    expect(await absencesList.json()).toContainEqual(
      expect.objectContaining({ id: absence, displayName: "Former Cook" }),
    );
  });

  it("counts my accepted swap and absence but skips a paused swap and drops a shift when it starts", async () => {
    const app = mountApp(true);
    const url = "/management-api/approvals/count";
    const count = async (cookie = managerCookie) => {
      const result = await send(app, "GET", url, { cookie });
      expect(result.status).toBe(200);
      return ((await result.json()) as { count: number }).count;
    };
    const before = await count();
    await seedAcceptedSwap(false, "2056-03-06");
    await seedAcceptedSwap(true, "2056-03-13");

    const id = await seedRequestedAbsence();
    expect(await (await send(app, "GET", url)).json()).toEqual({ count: before + 2 });
    const decided = await send(app, "POST", `/management-api/absences/${id}/decide`, {
      body: { decision: "rejected" },
    });
    expect(decided.status).toBe(204);
    expect(await count()).toBe(before + 1);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2056-03-06T08:59:00Z"));
      registerModulePermissions(ALL_MODULES.flatMap((m) => m.permissions ?? []));
      const { cookie } = await sessionHolding(suite.db, ["schedule.manage", "workforce.correct"]);
      using scans = vi.spyOn(workforce, "readAttendanceManagerQueue");
      const waiting = await count(cookie);
      vi.setSystemTime(new Date("2056-03-06T09:00:00Z"));
      expect(await count(cookie)).toBe(waiting - 1);
      expect(scans).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses the total without approval rights", async () => {
    const result = await send(mountApp(), "GET", "/management-api/approvals/count", {
      cookie: staffCookie,
    });
    expect(result.status).toBe(403);
  });

  it("GET /management-api/swaps lists the taxpayer's accepted swaps", async () => {
    const swapId = await seedAcceptedSwap();
    const res = await send(mountApp(), "GET", "/management-api/swaps");
    expect(res.status).toBe(200);
    const rows = (await res.json()) as { id: string; status: string }[];
    expect(rows.map((r) => r.id)).toContain(swapId);
    expect(rows.every((r) => r.status === "accepted")).toBe(true);
  });

  it("explains why a swap into approved leave conflicts", async () => {
    const date = "2054-03-23";
    const id = await seedAcceptedSwap(false, date);
    await insertAbsence(suite.db, { personId, startsOn: date, endsOn: date, status: "approved" });
    const res = await send(mountApp(), "POST", `/management-api/swaps/${id}/decide`, {
      body: { decision: "approved" },
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "swap.on_leave" } });
  });

  it("refuses approval after the shift starts but still allows rejection", async () => {
    const id = await seedAcceptedSwap(false, "2026-03-16");
    const decide = (decision: string) =>
      send(mountApp(), "POST", `/management-api/swaps/${id}/decide`, { body: { decision } });
    const res = await decide("approved");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "swap.started" } });
    expect((await decide("rejected")).status).toBe(204);
  });

  it("POST /management-api/swaps/:id/decide approves an accepted swap (204)", async () => {
    const swapId = await seedAcceptedSwap();
    const res = await send(mountApp(), "POST", `/management-api/swaps/${swapId}/decide`, {
      body: { decision: "approved" },
    });
    expect(res.status).toBe(204);
    // No longer pending.
    const list = await send(mountApp(), "GET", "/management-api/swaps");
    expect(((await list.json()) as { id: string }[]).map((r) => r.id)).not.toContain(swapId);
  });

  it("returns a paused row and maps its decision refusal to 409", async () => {
    const swapId = await seedAcceptedSwap(true);
    const app = mountApp();
    const res = await send(app, "POST", `/management-api/swaps/${swapId}/decide`, {
      body: { decision: "approved" },
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "swap.shift_unavailable" } });
    const list = await send(app, "GET", "/management-api/swaps");
    expect(await list.json()).toContainEqual(
      expect.objectContaining({ id: swapId, status: "accepted", paused: true }),
    );
  });

  it("404s a decide on an unknown swap (swap.not_found)", async () => {
    const res = await send(
      mountApp(),
      "POST",
      "/management-api/swaps/00000000-0000-0000-0000-000000000000/decide",
      { body: { decision: "approved" } },
    );
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "swap.not_found" },
    });
  });

  it("409s a decide on a non-accepted swap (swap.not_decidable)", async () => {
    const swapId = await seedAcceptedSwap();
    await send(mountApp(), "POST", `/management-api/swaps/${swapId}/decide`, {
      body: { decision: "approved" },
    });
    const again = await send(mountApp(), "POST", `/management-api/swaps/${swapId}/decide`, {
      body: { decision: "rejected" },
    });
    expect(again.status).toBe(409);
    expect((await again.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "swap.not_decidable" },
    });
  });

  it("400s a bad decision body (management.request_invalid, never an enum 500)", async () => {
    const swapId = await seedAcceptedSwap();
    const res = await send(mountApp(), "POST", `/management-api/swaps/${swapId}/decide`, {
      body: { decision: "maybe" },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("GET /management-api/absences lists the taxpayer's requested absences", async () => {
    const absenceId = await seedRequestedAbsence();
    const res = await send(mountApp(), "GET", "/management-api/absences");
    expect(res.status).toBe(200);
    const rows = (await res.json()) as { id: string; status: string }[];
    expect(rows.map((r) => r.id)).toContain(absenceId);
    expect(rows.every((r) => r.status === "requested")).toBe(true);
  });

  it("refuses unseen shifts and a second decision in either direction", async () => {
    const app = mountApp();
    const date = "2099-03-03";
    const id = await insertAbsence(suite.db, { personId, startsOn: date, endsOn: date });
    const decide = (decision: string, preview?: unknown) =>
      send(app, "POST", `/management-api/absences/${id}/decide`, { body: { decision, preview } });
    const read = async () => {
      const res = await send(app, "GET", "/management-api/absences");
      return ((await res.json()) as { id: string; preview: unknown }[]).find((r) => r.id === id)!
        .preview;
    };
    const before = await read();
    await insertDraftShift(suite.db, {
      personId,
      startsAt: "2099-03-03T11:00:00Z",
      endsAt: "2099-03-03T17:00:00Z",
    });
    const stale = await decide("approved", before);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: { code: "absence.shifts_changed" } });
    expect((await decide("approved", await read())).status).toBe(204);
    const days = await suite.db.select().from(attendanceDays);
    expect(days.some((day) => day.businessDay === date)).toBe(true);
    expect((await decide("rejected")).status).toBe(404);
    const rejected = await seedRequestedAbsence();
    const url = `/management-api/absences/${rejected}/decide`;
    expect((await send(app, "POST", url, { body: { decision: "rejected" } })).status).toBe(204);
    expect((await send(app, "POST", url, { body: { decision: "approved" } })).status).toBe(404);
  });

  it("POST /management-api/absences/:id/decide approves a requested absence (204)", async () => {
    const absenceId = await seedRequestedAbsence();
    const res = await send(mountApp(), "POST", `/management-api/absences/${absenceId}/decide`, {
      body: { decision: "approved" },
    });
    expect(res.status).toBe(204);
    const list = await send(mountApp(), "GET", "/management-api/absences");
    expect(((await list.json()) as { id: string }[]).map((r) => r.id)).not.toContain(absenceId);
  });

  it("404s a decide on an unknown absence (absence.not_found)", async () => {
    const res = await send(
      mountApp(),
      "POST",
      "/management-api/absences/00000000-0000-0000-0000-000000000000/decide",
      { body: { decision: "rejected" } },
    );
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "absence.not_found" },
    });
  });

  it("403s the swap routes to a staff-role session (no schedule.manage)", async () => {
    const res = await send(mountApp(), "GET", "/management-api/swaps", { cookie: staffCookie });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });
  });

  it("403s the absence routes to a staff-role session (no schedule.manage)", async () => {
    const res = await send(mountApp(), "GET", "/management-api/absences", { cookie: staffCookie });
    expect(res.status).toBe(403);
  });
});

it("no longer serves the separate comparison report", async () => {
  const res = await send(
    mountApp(),
    "GET",
    "/management-api/planned-vs-actual?from=2026-03-02&to=2026-03-09",
  );
  expect(res.status).toBe(404);
});

describe("roster warnings while planning", () => {
  // The suite shares one database and one venue: each case starts with no roster and no rules.
  beforeEach(async () => {
    await suite.db.delete(shiftSwaps);
    await suite.db.delete(shifts);
    await suite.db.delete(rosterVersions);
    await suite.db.delete(absences);
    await clearRules();
  });
  afterEach(clearRules);
  async function version(periodStart: string, status: "published" | "draft" | "superseded") {
    const end = new Date(Date.parse(periodStart) + 6 * 86400000).toISOString().slice(0, 10);
    const [row] = await suite.db
      .insert(rosterVersions)
      .values({
        periodStart,
        periodEnd: end,
        status,
        publishedAt: status === "draft" ? null : "2026-01-01T00:00:00Z",
      })
      .returning();
    return row!.id;
  }
  const read = (period = "2026-03-02", cookie = managerCookie) =>
    send(mountApp(), "GET", `/management-api/roster/breaches?period=${period}`, { cookie });

  const cost = (cookie: string, area = "") =>
    send(mountApp(), "GET", "/management-api/roster/cost?period=2026-03-04" + area, { cookie });

  it.each(["schedule.manage", "staff_pay.manage", "venue.view"] as const)(
    "refuses the weekly cost with only %s without returning figures",
    async (permission) => {
      registerModulePermissions(ALL_MODULES.flatMap((m) => m.permissions ?? []));
      const { cookie } = await sessionHolding(suite.db, [permission]);
      const response = await cost(cookie, "&area=unknown");
      expect(response.status).toBe(403);
      expect(await response.text()).not.toMatch(/totalCents|lines|people|[0-9]/);
    },
  );

  it("prices the published week then its draft with the current venue contribution", async () => {
    registerModulePermissions(ALL_MODULES.flatMap((m) => m.permissions ?? []));
    const { cookie } = await sessionHolding(suite.db, ["schedule.manage", "staff_pay.manage"]);
    await seedRules({});
    await suite.db.update(employmentTerms).set({ payUnit: "hour", payAmount: 1200 });
    const rate = (points: number | null) =>
      withTransaction(suite.db, (tx) => setBreakRule(tx, null, personId, points));
    const total = async () => {
      const response = await cost(cookie);
      expect(response.status).toBe(200);
      const result = (await response.json()) as { week: workforce.Cost };
      expect(Object.keys(result).sort()).toEqual(["days", "people", "week"]);
      return result.week.totalCents;
    };
    await planned(
      "2026-03-03T09:00:00Z",
      "2026-03-03T10:00:00Z",
      await version("2026-03-02", "published"),
    );
    await rate(0);
    try {
      // With no annual leave, the paid holiday factor is (365 / 7) ÷ (365 / 7 − 14 / 6).
      expect(await total()).toBe(1256);
      const draft = await planned(
        "2026-03-03T09:00:00Z",
        "2026-03-03T11:00:00Z",
        await version("2026-03-02", "draft"),
      );
      expect(await total()).toBe(2512);
      const labelled = await suite.db
        .update(shifts)
        .set({ setupMinutes: 15, cleanupMinutes: 30 })
        .where(eq(shifts.id, draft))
        .returning({ setup: shifts.setupMinutes, cleanup: shifts.cleanupMinutes });
      expect(labelled).toEqual([{ setup: 15, cleanup: 30 }]);
      expect(await total()).toBe(2512);
      await rate(2500);
      expect(await total()).toBe(3141);
      const station = await seedKitchenStation(suite.db, { name: "Grill", isDefault: false });
      const filtered = await cost(cookie, "&area=station:" + station);
      expect(filtered.status).toBe(200);
      expect(await filtered.json()).toMatchObject({
        week: { totalCents: 0 },
        people: { [personId]: { totalCents: 3141 } },
      });
      expect((await cost(cookie, "&area=unknown")).status).toBe(400);
    } finally {
      await rate(null);
    }
  });

  it("prices a holiday night in one area after a shift with an unpaid break elsewhere", async () => {
    registerModulePermissions(ALL_MODULES.flatMap((m) => m.permissions ?? []));
    const { cookie } = await sessionHolding(suite.db, ["schedule.manage", "staff_pay.manage"]);
    await seedRules({
      night: { startMinute: 1320, endMinute: 360, warn: false, extraBasisPoints: 2500 },
      holidayExtraBasisPoints: 7500,
    });
    await suite.db.update(employmentTerms).set({
      fullTime: false,
      minutesPerWeek: 480,
      payUnit: "hour",
      payAmount: 1200,
      extraHourPay: 1500,
    });
    const draft = await version("2026-03-30", "draft");
    await planned("2026-04-01T07:00:00Z", "2026-04-01T15:15:00Z", draft, 120);
    const friday = await planned("2026-04-03T18:00:00Z", "2026-04-03T22:00:00Z", draft, 120);
    const stationId = await seedKitchenStation(suite.db, { name: "Oven", isDefault: false });
    await suite.db
      .update(shifts)
      .set({ stationId, staffRoleId: await ensureFixtureJobRole(suite.db) })
      .where(eq(shifts.id, friday));
    await seedVenueSettings(suite.db, { city: "Madrid", province: "Madrid" });
    try {
      await withTransaction(suite.db, (tx) =>
        setBreakRule(tx, { minutes: 15, overMinutes: 360, counts: false }, personId, 0),
      );
      const response = await send(
        mountApp(),
        "GET",
        "/management-api/roster/cost?period=2026-03-30&area=station:" + stationId,
        { cookie },
      );
      expect(response.status).toBe(200);
      const result = (await response.json()) as {
        week: workforce.Cost;
        people: Record<string, workforce.Cost>;
      };
      expect(result.week.totalCents).toBe(10200);
      expect(result.week.lines).toMatchObject([
        { kind: "extra_paid", minutes: 240, cents: 6000 },
        { kind: "night", minutes: 120, cents: 600 },
        { kind: "public_holiday", minutes: 240, cents: 3600 },
      ]);
      expect(result.people[personId]!.lines[0]).toMatchObject({
        kind: "normal",
        minutes: 480,
        cents: 9600,
      });
      expect(
        result.people[personId]!.lines.find((line) => line.kind === "extra_paid")?.minutes,
      ).toBe(240);
    } finally {
      await withTransaction(suite.db, (tx) => setBreakRule(tx, null, personId, null));
      await seedVenueSettings(suite.db, { city: null, province: null });
    }
  });

  it.each([
    ["2026-10-05", "2026-10-11"],
    ["2026-10-19", "2026-10-19"],
    ["2027-10-18", "2027-10-18"],
  ])(
    "prices the actual holiday when the Rota shows a shift at the edge of %s",
    async (start, shown) => {
      registerModulePermissions(ALL_MODULES.flatMap((m) => m.permissions ?? []));
      const { cookie } = await sessionHolding(suite.db, ["schedule.manage", "staff_pay.manage"]);
      await seedRules({ holidayExtraBasisPoints: 7500 });
      await suite.db.update(employmentTerms).set({ payUnit: "hour", payAmount: 1200 });
      await planned(
        "2026-10-12T08:00:00Z",
        "2026-10-12T10:00:00Z",
        await version(start, "draft"),
        120,
      );
      await seedVenueSettings(suite.db, { city: "Madrid", province: "Madrid" });
      try {
        const response = await send(
          mountApp(),
          "GET",
          "/management-api/roster/cost?period=" + start,
          { cookie },
        );
        expect(response.status).toBe(200);
        const { week, days } = (await response.json()) as {
          week: workforce.Cost;
          days: Record<string, workforce.Cost>;
        };
        expect
          .soft(week.lines)
          .toContainEqual(expect.objectContaining({ kind: "public_holiday", cents: 1800 }));
        expect(days).toEqual({ [shown]: week });
      } finally {
        await seedVenueSettings(suite.db, { city: null, province: null });
      }
    },
  );

  type Body = {
    around: { shiftId: string }[];
    rules: WorkRulesData;
    breaches: Array<Record<string, unknown>>;
  };
  async function answer(period?: string): Promise<Body> {
    const response = await read(period);
    expect(response.status).toBe(200);
    return (await response.json()) as Body;
  }

  it("warns about a stored limit without a contract only in the requested week and shares the venue clock", async () => {
    const [row] = await suite.db
      .insert(workforce.personLimits)
      .values({ personId, kind: "cannot", weekdays: [2] })
      .returning();
    const shiftId = await planned("2026-03-03T11:00:00Z", "2026-03-03T13:00:00Z");
    await planned("2026-03-10T11:00:00Z", "2026-03-10T13:00:00Z");
    const result = await answer();
    expect(result.breaches).toEqual([
      {
        kind: "limit",
        source: { kind: "limit" },
        personId,
        shiftId,
        businessDay: "2026-03-03",
        preference: false,
        limits: [expect.objectContaining({ id: row!.id })],
      },
    ]);
    expect(result).toHaveProperty(
      "clock",
      await withTransaction(suite.db, (tx) => readVenueClock(tx)),
    );
  });

  it("uses the shift announcement even after the week has passed and returns the venue day", async () => {
    await seedRules({ noticeDays: 5 });
    const id = await version("2026-03-02", "published");
    const shiftId = await planned("2026-03-05T09:00:00Z", "2026-03-05T11:00:00Z", id);
    await suite.db.update(shifts).set({ announcedAt: "2026-03-02T12:00:00Z" });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-03-12T12:00:00Z"));
      const session = await withTransaction(suite.db, (tx) =>
        startManagementSession(tx, { method: "password", personId }),
      );
      const response = await read("2026-03-02", `${MANAGEMENT_COOKIE}=${session.token}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        today: "2026-03-12",
        breaches: [{ kind: "short_notice", shiftId, days: 3, published: true }],
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps split warnings in the selected week and leaves adjacent weeks out", async () => {
    const { split } = figuresOf({});
    await seedRules({
      split: { ...split, minPartMinutes: 180, maxPartMinutes: 300, minGapMinutes: 90 },
    });
    let first = "",
      later = "";
    for (const date of ["2026-03-01", "2026-03-03", "2026-03-09"]) {
      const a = await planned(`${date}T09:00:00Z`, `${date}T11:59:00Z`);
      const b = await planned(`${date}T13:28:00Z`, `${date}T18:29:00Z`);
      if (date === "2026-03-03") {
        first = a;
        later = b;
      }
    }
    const { breaches } = await answer();
    const day = { personId, businessDay: "2026-03-03", source: BAR };
    expect(breaches).toEqual([
      {
        ...day,
        kind: "split_gap_too_short",
        shiftId: later,
        gapMinutes: 89,
        requiredMinutes: 90,
      },
      {
        ...day,
        kind: "split_segment_too_short",
        shiftId: first,
        plannedMinutes: 179,
        limitMinutes: 180,
      },
      {
        ...day,
        kind: "split_segment_too_long",
        shiftId: later,
        plannedMinutes: 301,
        limitMinutes: 300,
      },
    ]);
  });

  it("returns both weeks on each side for previews, preferring drafts", async () => {
    const ids = [];
    for (const day of ["2026-02-16", "2026-02-23", "2026-03-09", "2026-03-16"]) {
      await planned(day + "T09:00:00Z", day + "T10:00:00Z", await version(day, "published"));
      ids.push(await planned(day + "T11:00:00Z", day + "T12:00:00Z", await version(day, "draft")));
    }
    expect((await answer()).around.map((s) => s.shiftId)).toEqual(ids);
  });
  it("uses preferred drafts and adjacent weeks, keeps boundary rest warnings and returns the rules it used", async () => {
    await seedRules({ minRestMinutes: 720, maxDayMinutes: 600 });
    const previous = await version("2026-02-23", "published");
    const published = await version("2026-03-02", "published");
    const draft = await version("2026-03-02", "draft");
    const superseded = await version("2026-03-02", "superseded");
    const next = await version("2026-03-09", "published");
    const sundayBefore = await planned("2026-03-01T19:00:00Z", "2026-03-01T23:00:00Z", previous);
    const monday = await planned("2026-03-02T06:00:00Z", "2026-03-02T10:00:00Z", draft);
    const ignoredPublished = await planned(
      "2026-03-02T07:00:00Z",
      "2026-03-02T11:00:00Z",
      published,
    );
    // Twenty-four hours: past the longest day if it were read.
    const ignoredHistory = await planned(
      "2026-03-04T08:00:00Z",
      "2026-03-05T08:00:00Z",
      superseded,
    );
    await planned("2026-03-03T09:00:00Z", "2026-03-03T13:00:00Z");
    const sunday = await planned("2026-03-08T22:00:00Z", "2026-03-09T00:00:00Z", draft);
    const nextMonday = await planned("2026-03-09T05:00:00Z", "2026-03-09T09:00:00Z", next);
    const { breaches, rules, around } = await answer("2026-03-04");
    expect(around.map((s) => s.shiftId)).toEqual([sundayBefore, nextMonday]);
    expect(around[0]).toMatchObject({
      personId,
      businessDay: "2026-03-01",
      endsAt: "2026-03-01T23:00:00Z",
    });
    expect(rules).toEqual(await withTransaction(suite.db, (tx) => workforce.readWorkRules(tx)));
    expect(rules.profiles).toMatchObject([
      {
        name: "Bar",
        versions: [{ figures: figuresOf({ minRestMinutes: 720, maxDayMinutes: 600 }) }],
      },
    ]);
    expect(rules.contracts.map((contract) => contract.personId)).toEqual([personId]);
    const rest = { kind: "rest_too_short", personId, requiredMinutes: 720, source: BAR };
    expect(breaches).toEqual([
      {
        ...rest,
        previousShiftId: sundayBefore,
        shiftId: monday,
        businessDay: "2026-03-02",
        startsAt: "2026-03-02T06:00:00Z",
        startsOffsetMinutes: 0,
        restMinutes: 420,
      },
      {
        ...rest,
        previousShiftId: sunday,
        shiftId: nextMonday,
        businessDay: "2026-03-09",
        startsAt: "2026-03-09T05:00:00Z",
        startsOffsetMinutes: 0,
        restMinutes: 300,
      },
    ]);
    expect(breaches).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ shiftId: ignoredPublished })]),
    );
    expect(breaches).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ shiftId: ignoredHistory })]),
    );
  });

  it("counts a shift after midnight in the week of its business day", async () => {
    await seedRules({ maxDayMinutes: 400 });
    // Half past one on the two Mondays in Madrid; the venue's day changes at six.
    await planned("2026-03-02T00:30:00Z", "2026-03-02T08:30:00Z", null, 60);
    await planned("2026-03-09T00:30:00Z", "2026-03-09T08:30:00Z", null, 60);
    const { breaches } = await answer();
    expect(breaches).toEqual([
      {
        kind: "exceeds_daily_max",
        personId,
        businessDay: "2026-03-08",
        plannedMinutes: 465,
        maxMinutes: 400,
        source: BAR,
      },
    ]);
  });

  it("takes Friday evening and the hours after midnight as one day, without a short rest", async () => {
    await seedRules({ maxDayMinutes: 400, minRestMinutes: 720 });
    await planned("2026-03-06T17:00:00Z", "2026-03-06T22:30:00Z", null, 60);
    await planned("2026-03-06T23:30:00Z", "2026-03-07T01:00:00Z", null, 60);
    const { breaches } = await answer();
    expect(breaches).toMatchObject([
      {
        kind: "exceeds_daily_max",
        businessDay: "2026-03-06",
        plannedMinutes: 420,
        source: BAR,
      },
    ]);
  });

  async function busy(monday: string, kind: "published" | "draft", first = monday) {
    const id = await version(monday, kind);
    for (let day = 0; day < 5; day++) {
      const date = new Date(Date.parse(first) + day * 86400000).toISOString().slice(0, 10);
      await planned(date + "T08:00:00Z", date + "T13:00:00Z", id);
      await planned(date + "T14:00:00Z", date + (day ? "T18:00:00Z" : "T19:00:00Z"), id);
    }
  }

  it("counts a busy and a quiet week together whichever March week is open", async () => {
    await seedRules({
      maxExtraWeekMinutes: 0,
      fullTimeYearMinutes: 1800 * 60,
      yearToleranceBasisPoints: 20,
      maxPaidYearMinutes: 60,
      extraHours: { kind: "paid", months: 4, backMinutesPerHour: 60 },
    });
    await suite.db.update(employmentTerms).set({ differences: { allowanceEnabled: true } });
    await busy("2026-03-02", "draft");
    for (const first of [9, 23]) {
      const id = await version(first === 9 ? "2026-03-09" : "2026-03-23", "draft");
      for (let day = first; day < first + 5; day++) {
        const date = "2026-03-" + String(day).padStart(2, "0");
        await planned(date + "T08:00:00Z", date + "T13:00:00Z", id);
        const end = first === 23 ? "17" : day === first ? "15" : "16";
        await planned(date + "T14:00:00Z", date + "T" + end + ":00:00Z", id);
      }
    }
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
      const session = await withTransaction(suite.db, (tx) =>
        startManagementSession(tx, { method: "password", personId }),
      );
      for (const day of ["02", "09", "23"]) {
        const response = await read("2026-03-" + day, `${MANAGEMENT_COOKIE}=${session.token}`);
        expect(response.status).toBe(200);
        const { rules, breaches } = (await response.json()) as Body;
        expect.soft(rules.yearExtra?.[personId]?.usedMinutes, day).toBe(0);
        expect.soft(breaches, day).toEqual([]);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["2026-02-09", "2026-02-23"])(
    "does not charge February's plan again for %s",
    async (week) => {
      await seedRules({
        maxExtraWeekMinutes: 0,
        fullTimeYearMinutes: 1800 * 60,
        yearToleranceBasisPoints: 20,
        maxPaidYearMinutes: 60,
        extraHours: { kind: "paid", months: 4, backMinutesPerHour: 60 },
      });
      await suite.db.update(employmentTerms).set({ differences: { allowanceEnabled: true } });
      await busy(week, "published");
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date("2026-03-05T12:00:00Z"));
        const session = await withTransaction(suite.db, (tx) =>
          startManagementSession(tx, { method: "password", personId }),
        );
        const response = await read(week, `${MANAGEMENT_COOKIE}=${session.token}`);
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
          rules: { yearExtra: { [personId]: { usedMinutes: 0 } } },
          breaches: [],
        });
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each([
    ["2026-03-30", "2026-04-01", 34],
    ["2026-04-06", "2026-04-06", 720],
  ])(
    "uses April’s contract days despite a quiet March for the week of %s",
    async (week, first, left) => {
      await seedRules({
        maxExtraWeekMinutes: 0,
        fullTimeYearMinutes: 1800 * 60,
        yearToleranceBasisPoints: 100,
        extraHours: { kind: "time_off", months: 4, backMinutesPerHour: 60 },
      });
      const quiet = await version("2026-03-23", "draft");
      for (const day of ["23", "24", "25", "26", "27"]) {
        await planned("2026-03-" + day + "T08:00:00Z", "2026-03-" + day + "T13:00:00Z", quiet);
        await planned(
          "2026-03-" + day + "T14:00:00Z",
          "2026-03-" + day + (day === "23" ? "T15:00:00Z" : "T16:00:00Z"),
          quiet,
        );
      }
      await busy(week, "draft", first);
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
        const session = await withTransaction(suite.db, (tx) =>
          startManagementSession(tx, { method: "password", personId }),
        );
        const response = await read("2026-04-20", `${MANAGEMENT_COOKIE}=${session.token}`);
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
          rules: { weekAllowanceMinutes: { "2026-04-20": { [personId]: left } } },
        });
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each([
    ["paid_year", 0, 720, 600, "2026-03-09"],
    ["paid_year", 50, 180, 120, "2026-03-09"],
    ["part_time_year", 0, 1920, 1620, "2026-03-09"],
    ["part_time_year", 0, 1920, 1620, "2026-03-16"],
  ] as const)(
    "checks %s after two busy weeks with allowance %i (%i of %i on %s)",
    async (kind, allowance, extraMinutes, maxMinutes, weekStart) => {
      await seedRules({
        fullTimeYearMinutes: 1800 * 60,
        maxAdditionalYearBasisPoints: 200,
        maxPaidYearMinutes: maxMinutes,
        yearToleranceBasisPoints: allowance || null,
        extraHours: { kind: "paid", months: 4, backMinutesPerHour: 60 },
      });
      if (allowance)
        await suite.db.update(employmentTerms).set({ differences: { allowanceEnabled: true } });
      if (kind === "part_time_year")
        await suite.db.update(employmentTerms).set({ fullTime: false, minutesPerWeek: 1800 });
      await busy("2026-03-02", "published");
      await busy("2026-03-02", "draft");
      await busy("2026-03-09", "draft");
      if (weekStart === "2026-03-16") {
        const draft = await version(weekStart, "draft");
        for (let day = 16; day <= 20; day++) {
          const date = "2026-03-" + day;
          await planned(date + "T08:00:00Z", date + "T14:00:00Z", draft);
        }
      }
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
        const session = await withTransaction(suite.db, (tx) =>
          startManagementSession(tx, { method: "password", personId }),
        );
        const response = await read(weekStart, `${MANAGEMENT_COOKIE}=${session.token}`);
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
          breaches: [
            {
              kind,
              personId,
              weekStart,
              extraMinutes,
              maxMinutes,
              source: BAR,
            },
          ],
        });
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("warns about a full month on a part-time contract using each draft week once", async () => {
    await seedRules({});
    await suite.db.update(employmentTerms).set({ fullTime: false, minutesPerWeek: 1800 });
    await busy("2026-03-02", "published");
    for (const day of ["02", "09", "16", "23"]) await busy("2026-03-" + day, "draft");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
      const session = await withTransaction(suite.db, (tx) =>
        startManagementSession(tx, { method: "password", personId }),
      );
      const response = await read("2026-03-23", `${MANAGEMENT_COOKIE}=${session.token}`);
      expect(response.status).toBe(200);
      const { breaches } = (await response.json()) as Body;
      expect(breaches).toContainEqual({
        kind: "full_time_month",
        personId,
        weekStart: "2026-03-23",
        month: "2026-03",
        minutes: 11040,
        fullTimeMinutes: 10629,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves six of eighteen hours for the picker after two 46-hour weeks, using the draft once", async () => {
    await seedRules({
      maxExtraWeekMinutes: 0,
      fullTimeYearMinutes: 1800 * 60,
      yearToleranceBasisPoints: 100,
      extraHours: { kind: "time_off", months: 4, backMinutesPerHour: 60 },
    });
    await busy("2026-03-02", "published");
    await busy("2026-03-02", "draft");
    await busy("2026-03-09", "published");
    await busy("2026-03-23", "draft");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
      const session = await withTransaction(suite.db, (tx) =>
        startManagementSession(tx, { method: "password", personId }),
      );
      const blank = await read("2026-03-16", MANAGEMENT_COOKIE + "=" + session.token);
      expect(blank.status).toBe(200);
      expect(await blank.json()).toMatchObject({
        rules: { yearExtra: { [personId]: { usedMinutes: 1080 } } },
      });
      const response = await read("2026-03-23", `${MANAGEMENT_COOKIE}=${session.token}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        breaches: [],
        rules: { weekAllowanceMinutes: { "2026-03-23": { [personId]: 360 } } },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("previews only weekly excess for drafts and published weeks without spending saved time off", async () => {
    await seedRules({
      extraHours: { kind: "time_off", months: 4, backMinutesPerHour: 60 },
    });
    await busy("2026-03-23", "published");
    await busy("2026-03-02", "draft");
    const [job] = await suite.db
      .select()
      .from(employments)
      .where(eq(employments.personId, personId));
    const prior = { minutes: 44 * 60, by: "2026-05-31" };
    await suite.db.insert(workforce.beforeWaitron).values({
      employmentId: job!.id,
      countFrom: "2026-01-01",
      owedMinutes: prior.minutes,
      owedBy: prior.by,
    });
    await planned(
      "2026-03-09T08:00:00Z",
      "2026-03-09T13:00:00Z",
      await version("2026-03-09", "draft"),
    );
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
      const session = await withTransaction(suite.db, (tx) =>
        startManagementSession(tx, { method: "password", personId }),
      );
      const preview = async (week: string) => {
        const res = await read(week, MANAGEMENT_COOKIE + "=" + session.token);
        expect(res.status).toBe(200);
        return ((await res.json()) as { rules: { draftTimeOff?: Record<string, unknown> } }).rules
          .draftTimeOff?.[personId];
      };
      expect
        .soft(await preview("2026-03-09"))
        .toEqual({ totalMinutes: prior.minutes, owed: [prior] });
      const expected = {
        totalMinutes: 50 * 60,
        owed: [prior, { minutes: 360, by: "2026-07-31" }],
      };
      expect(await preview("2026-03-23")).toEqual(expected);
      await busy("2026-03-23", "draft");
      expect(await preview("2026-03-23")).toEqual(expected);
      const saved = await send(
        mountApp(),
        "GET",
        "/management-api/roster/time-off?week=2026-03-23",
        {
          cookie: MANAGEMENT_COOKIE + "=" + session.token,
        },
      );
      expect(await saved.json()).toContainEqual({
        personId,
        totalMinutes: prior.minutes,
        owed: [prior],
      });
      await busy("2026-03-30", "draft", "2026-04-01");
      vi.setSystemTime(new Date("2026-04-01T06:00:00Z"));
      const april = await withTransaction(suite.db, (tx) =>
        startManagementSession(tx, { method: "password", personId }),
      );
      const split = await read("2026-03-30", MANAGEMENT_COOKIE + "=" + april.token);
      expect(split.status).toBe(200);
      expect(await split.json()).toMatchObject({
        rules: { draftTimeOff: { [personId]: { totalMinutes: 50 * 60 } } },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps day/week warnings in the requested week", async () => {
    await seedRules({ maxDayMinutes: 60, maxWeekMinutes: 120 });
    for (const day of ["2026-02-24", "2026-03-03", "2026-03-10"])
      await planned(`${day}T09:00:00Z`, `${day}T13:00:00Z`);
    const { breaches } = await answer();
    expect(breaches).toEqual([
      {
        kind: "exceeds_daily_max",
        personId,
        businessDay: "2026-03-03",
        plannedMinutes: 240,
        maxMinutes: 60,
        source: BAR,
      },
      {
        kind: "exceeds_weekly_max",
        personId,
        weekStart: "2026-03-02",
        plannedMinutes: 240,
        maxMinutes: 120,
        source: BAR,
      },
    ]);
  });

  it("sends the contracts of everybody active and of a disabled person with a shift, and nobody else's", async () => {
    const [disabled, gone] = await seedPersons(suite.db, [
      { displayName: "Disabled", status: "suspended" },
      { displayName: "Gone", status: "suspended" },
    ]);
    await seedRules({ maxDayMinutes: 60 }, [personId, staffId, disabled!.id, gone!.id]);
    await planned("2026-03-03T09:00:00Z", "2026-03-03T13:00:00Z", null, 0, disabled!.id);
    const { breaches, rules } = await answer();
    expect(new Set(rules.contracts.map((contract) => contract.personId))).toEqual(
      new Set([personId, staffId, disabled!.id]),
    );
    expect(breaches).toMatchObject([
      { kind: "exceeds_daily_max", personId: disabled!.id, source: BAR },
    ]);
  });

  it("answers without a breach for a venue with no profile and no contract", async () => {
    await planned("2026-03-03T06:00:00Z", "2026-03-03T22:00:00Z");
    expect(await answer()).toMatchObject({ breaches: [], rules: { profiles: [], contracts: [] } });
  });
  it("refuses staff and unauthenticated reads", async () => {
    const denied = await read("2026-03-02", staffCookie);
    expect(denied.status).toBe(403);
    expect(await denied.clone().json()).not.toHaveProperty("around");
    expect(await refusal(denied)).toEqual([
      403,
      "authorization.not_permitted",
      { permission: "schedule.manage" },
    ]);
    const response = await send(
      mountApp(),
      "GET",
      "/management-api/roster/breaches?period=2026-03-02",
      { cookie: null },
    );
    expect(response.status).toBe(401);
  });
  it.each(["", "2026-02-30", "not-a-date"])("refuses the invalid period %s", async (period) => {
    expect((await read(period)).status).toBe(400);
  });
});

it("uses the venue break for paid time in Hours", async () => {
  const nodeId = await seedNode(suite.db);
  await withTransaction(suite.db, (tx) =>
    setBreakRule(tx, { minutes: 20, overMinutes: 300, counts: true }),
  );
  const backend = new WorkforceBackend();
  for (const [kind, at] of [
    ["clockIn", "09:00"],
    ["breakStart", "12:00"],
    ["breakEnd", "12:20"],
    ["clockOut", "15:40"],
  ] as const)
    await withTransaction(suite.db, (tx) =>
      backend[kind](tx, {
        nodeId,
        personId,
        at: `2026-08-05T${at}:00Z`,
        offsetMinutes: 0,
        origin: jobOrigin("dashboard"),
      }),
    );
  const app = new Hono();
  mountManagementAttendanceApi(
    app,
    {
      db: suite.db,
      now: () => new Date("2026-08-06T09:00Z"),
      cfg: { nodeId },
    },
    noopLog,
  );
  const response = await send(
    app,
    "GET",
    "/management-api/attendance/hours?kind=pay-period&date=2026-08-05",
  );
  expect(response.status).toBe(200);
  expect((await response.json()).people).toContainEqual(
    expect.objectContaining({ personId, hours: expect.objectContaining({ workedMinutes: 400 }) }),
  );
});

it("shows no warnings without a rule profile", async () => {
  const app = mountApp();
  const response = await send(app, "GET", "/management-api/roster/breaches?period=2026-12-07");
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ breaches: [] });
  const create = await send(app, "POST", "/management-api/roster", {
    body: { period: "2026-12-07" },
  });
  expect(create.status).toBe(201);
  const { versionId } = await create.json();
  await send(app, "POST", `/management-api/roster/${versionId}/shifts`, {
    body: {
      personId,
      startsAt: "2026-12-07T08:00:00Z",
      startsOffsetMinutes: 0,
      endsAt: "2026-12-07T20:00:00Z",
      endsOffsetMinutes: 0,
    },
  });
  const published = await send(app, "POST", `/management-api/roster/${versionId}/publish`);
  expect(published.status).toBe(200);
  expect(await published.json()).toEqual({ breaches: [] });
});
