import {
  insertAbsence,
  insertDraftShift,
  insertRosterVersion,
  seedAttendanceDay,
  seedEmployment,
} from "@waitron/workforce/test/fixtures.js";
import {
  removeBuiltInPermissionForTest,
  seedPersons,
  setBuiltInRoleForTest,
} from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { beforeEach, expect, it, vi } from "vitest";
import * as shares from "./tip-shares.js";
import { eq, sql } from "drizzle-orm";
import {
  departments,
  saveVenueFields,
  withTransaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  hashSessionToken,
  dashboardSessions,
  persons,
  registerModulePermissions,
  startManagementSession,
  withPassiveManagementRead,
} from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import {
  WorkforceBackend,
  balanceCorrections,
  beforeWaitron,
  closePayPeriod,
  readCountryWork,
  recordPayrollMonth,
  ruleProfiles,
  ruleProfileVersions,
  employments,
  employmentTerms,
  payrollAdditions,
  saveTipChoice,
  rosterVersions,
  readAttendanceInbox,
  setPayPeriodSettings,
  timeEntries,
  upsertAttendanceQuestion,
} from "@waitron/workforce";
import { seedBillPayment, seedOpenOrder } from "@waitron/reporting/test/fixtures.js";
import { deviceId, jobOrigin } from "@waitron/shared";
import type {
  AttendanceCommandResult,
  PersonHours,
  ManagerHours,
} from "@waitron/workforce/attendance-contract";
import type { HoursTotals } from "@waitron/workforce";
import { ALL_MODULES } from "./modules.js";
import { createClockVenue, type ClockVenue } from "./testing/clock-venue.js";
import { mountManagementAttendanceApi } from "./management-attendance-api.js";
import { sessionHolding } from "./testing/session-holding.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const backend = new WorkforceBackend();
const now = new Date("2026-10-31T23:30:00Z");
let app: Hono,
  venue: ClockVenue,
  owner: string,
  staffCookie: string,
  ownerCookie: string,
  staffSession: string,
  target: string;
beforeEach(async () => {
  venue = await createClockVenue(suite.db, () => now);
  registerModulePermissions(ALL_MODULES.flatMap((m) => m.permissions ?? []));
  const [admin] = await suite.db
    .select()
    .from(persons)
    .where(eq(persons.email, "owner@example.test"));
  owner = admin!.id;
  await withTransaction(suite.db, async (tx) => {
    const staff = await startManagementSession(tx, {
      method: "password",
      personId: venue.personId,
    });
    staffCookie = `${MANAGEMENT_COOKIE}=${staff.token}`;
    staffSession = (
      await tx
        .select()
        .from(dashboardSessions)
        .where(eq(dashboardSessions.tokenHash, hashSessionToken(staff.token)))
    )[0]!.id;
    ownerCookie = `${MANAGEMENT_COOKIE}=${(await startManagementSession(tx, { method: "password", personId: owner })).token}`;
    const common = {
      ...venue.cfg,
      personId: venue.personId,
      origin: jobOrigin("dashboard"),
      offsetMinutes: 60,
    };
    await backend.clockIn(tx, { ...common, at: "2026-01-05T09:00:00Z" });
    await backend.clockOut(tx, { ...common, at: "2026-01-05T17:00:00Z" });
  });
  target = (await suite.db.select().from(timeEntries)).find((e) => e.entryKind === "out")!.id;
  app = new Hono();
  app.use("/management-api/*", (c, next) =>
    c.req.method === "GET" && c.req.header("x-waitron-live") === "1"
      ? withPassiveManagementRead(next)
      : next(),
  );
  mountManagementAttendanceApi(app, { db: suite.db, cfg: venue.cfg, now: () => now }, () => {});
});
const own = "/management-api/me/attendance/";
function path(kind = "month") {
  return `hours?kind=${kind}&date=2026-01-05`;
}
function ask(route: string, body?: unknown, cookie = staffCookie, passive = false) {
  return app.request(route, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      cookie,
      "content-type": "application/json",
      ...(passive ? { "x-waitron-live": "1" } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function revision(personId = venue.personId) {
  return (await withTransaction(suite.db, (tx) => readAttendanceInbox(tx, personId))).revision;
}
async function command() {
  return {
    commandId: crypto.randomUUID(),
    expectedRevision: await revision(),
    action: "request",
    questionId: null,
    changes: [{ target: { entryId: target }, at: "2026-01-05T18:00:00Z", offsetMinutes: 60 }],
    reason: "Stayed later",
  };
}
function snapshot() {
  return {
    entries: suite.db.all(sql`select * from time_entries order by id`),
    questions: suite.db.all(sql`select * from attendance_questions order by id`),
    mail: suite.db.all(
      sql`select * from outgoing_mail where kind = 'attendance_question' order by id`,
    ),
  };
}
function routes() {
  return [
    own + "inbox",
    own + path(),
    own + "day?date=2026-01-05",
    own + `commands/${crypto.randomUUID()}`,
    own + "commands",
    "/management-api/attendance/month-close",
    "/management-api/attendance/" + path("pay-period"),
  ];
}
it("ordinary staff read only their own record without the manager permission", async () => {
  const response = await ask(own + path());
  expect(response.status).toBe(200);
  const value = (await response.json()) as PersonHours;
  expect(value.workedMinutes).toBe(480);
  expect(value.personId).toBe(venue.personId);
  expect(value.record.entries.map((e) => e.entry.personId)).toEqual([
    venue.personId,
    venue.personId,
  ]);
  const inbox = await ask(own + "inbox");
  expect(inbox.status).toBe(200);
  expect(await inbox.json()).toMatchObject({
    personId: venue.personId,
  });
  const day = await ask(own + "day?date=2026-01-05");
  expect(day.status).toBe(200);
  expect(await day.json()).toMatchObject({ personId: venue.personId, revision: await revision() });
  await setBuiltInRoleForTest(suite.db, venue.personId, "manager");
  expect((await ask(own + path())).status).toBe(200);
});
it("manager hours refuses staff and permits a supervisor with minimal people data", async () => {
  const route = "/management-api/attendance/" + path("pay-period");
  let response = await ask(route);
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  await setBuiltInRoleForTest(suite.db, venue.personId, "supervisor");
  response = await ask(route);
  expect(response.status).toBe(200);
  const value = (await response.json()) as ManagerHours;
  expect(value.period).toEqual({ start: "2026-01-01", end: "2026-02-01" });
  expect(value.people.find((p) => p.personId === venue.personId)!.hours.workedMinutes).toBe(480);
  expect(
    value.people.every((p) => Object.keys(p).sort().join() === "displayName,hours,personId"),
  ).toBe(true);
});
it("keeps month settings separate from permission to see staff hours", async () => {
  const settings = "/management-api/attendance/month-close";
  await setBuiltInRoleForTest(suite.db, venue.personId, "supervisor");
  const denied = await ask(settings);
  expect(denied.status).toBe(403);
  expect(await denied.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  await setBuiltInRoleForTest(suite.db, venue.personId, "manager");
  await withTransaction(suite.db, (tx) =>
    removeBuiltInPermissionForTest(tx, "manager", "workforce.correct"),
  );
  expect((await ask("/management-api/attendance/" + path("pay-period"))).status).toBe(403);
  const read = () => ask(settings);
  expect(await (await read()).json()).toEqual({ graceDays: 3, holidayCoverageComplete: true });
  await withTransaction(suite.db, (tx) => saveVenueFields(tx, { province: null }, null));
  expect(await (await read()).json()).toEqual({ graceDays: 3, holidayCoverageComplete: false });
  expect((await ask(settings, { graceDays: 0 }, ownerCookie)).status).toBe(204);
  expect(await (await read()).json()).toEqual({ graceDays: 0, holidayCoverageComplete: true });
});

it("has no month setting for a weekly venue", async () => {
  await withTransaction(suite.db, (tx) =>
    setPayPeriodSettings(tx, { frequency: "weekly", anchorDate: null }),
  );
  const response = await ask("/management-api/attendance/month-close", undefined, ownerCookie);
  expect(response.status).toBe(200);
  expect(await response.json()).toBeNull();
});

it("lets only a system manager change the working days before monthly close", async () => {
  const settings = "/management-api/attendance/month-close";
  const hours = "/management-api/attendance/" + path("pay-period");
  await setBuiltInRoleForTest(suite.db, venue.personId, "supervisor");
  expect(await (await ask(hours)).json()).toMatchObject({
    monthClose: {
      graceDays: 3,
      canEdit: false,
      closedAt: null,
      scheduledCloseAt: "2026-02-05T04:00:00.000Z",
    },
  });
  expect((await ask(settings, { graceDays: 0 })).status).toBe(403);
  expect((await ask(settings, { graceDays: 1.5 }, ownerCookie)).status).toBe(400);
  expect((await ask(settings, { graceDays: 0 }, ownerCookie)).status).toBe(204);
  expect(
    (
      await suite.db.execute(
        sql`select module, doc, updated_by from settings where module = 'workforce'`,
      )
    ).rows,
  ).toEqual([
    {
      module: "workforce",
      doc: '{"closeGraceDays":0,"break":null,"socialSecurityBasisPoints":null}',
      updated_by: owner,
    },
  ]);
  expect(await (await ask(hours, undefined, ownerCookie)).json()).toMatchObject({
    monthClose: {
      graceDays: 0,
      canEdit: true,
      closedAt: null,
      scheduledCloseAt: "2026-02-01T04:00:00.000Z",
    },
  });
});

it("keeps the grace setting available before the first clock entry without promising a close", async () => {
  const route = "/management-api/attendance/hours?kind=pay-period&date=2025-03-01";
  const response = await ask(route, undefined, ownerCookie);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    monthClose: {
      graceDays: 3,
      canEdit: true,
      scheduledCloseAt: null,
      closedAt: null,
      holidayCoverageComplete: true,
    },
  });
});

it.each(["absent", "ended", "expired", "suspended"] as const)(
  "every new route refuses an %s management session",
  async (kind) => {
    const body = await command();
    if (kind === "ended")
      await suite.db
        .update(dashboardSessions)
        .set({ endedAt: new Date().toISOString() })
        .where(eq(dashboardSessions.id, staffSession));
    if (kind === "expired")
      await suite.db
        .update(dashboardSessions)
        .set({ lastSeenAt: "2020-01-01T00:00:00Z" })
        .where(eq(dashboardSessions.id, staffSession));
    if (kind === "suspended")
      await suite.db
        .update(persons)
        .set(withFoldedPersonChanges({ status: "suspended" }))
        .where(eq(persons.id, venue.personId));
    const before = snapshot();
    for (const route of routes()) {
      const response = await ask(
        route,
        route === own + "commands" ? body : undefined,
        kind === "absent" ? "" : staffCookie,
      );
      expect(response.status, route).toBe(kind === "suspended" ? 403 : 401);
      expect(await response.json()).toMatchObject({
        error: {
          code:
            kind === "suspended"
              ? "person.suspended"
              : kind === "expired"
                ? "management_session.expired"
                : "management_session.required",
        },
      });
    }
    expect(snapshot()).toEqual(before);
  },
);
it("automatic own and manager reads are passive while an explicit read extends the dashboard session", async () => {
  const old = new Date(Date.now() - 60_000).toISOString();
  await suite.db
    .update(dashboardSessions)
    .set({ lastSeenAt: old })
    .where(eq(dashboardSessions.id, staffSession));
  const before = snapshot();
  for (const route of routes().slice(0, 4))
    expect((await ask(route, undefined, staffCookie, true)).status).toBe(200);
  expect(
    (
      await suite.db.select().from(dashboardSessions).where(eq(dashboardSessions.id, staffSession))
    )[0]!.lastSeenAt,
  ).toBe(old);
  expect(snapshot()).toEqual(before);
  expect((await ask(own + path())).status).toBe(200);
  expect(
    (
      await suite.db.select().from(dashboardSessions).where(eq(dashboardSessions.id, staffSession))
    )[0]!.lastSeenAt,
  ).not.toBe(old);
});
it("an own request remains pending until approval and supports requester-only replay recovery", async () => {
  const body = await command();
  let response = await ask(own + "commands", body);
  expect(response.status).toBe(200);
  const result = (await response.json()) as AttendanceCommandResult;
  expect(result).toEqual({
    commandId: body.commandId,
    entryIds: [expect.any(String)],
    replayed: false,
  });
  const rows = await suite.db.select().from(timeEntries);
  expect(rows.find((e) => e.id === result.entryIds[0])).toMatchObject({
    personId: venue.personId,
    recordedByPersonId: venue.personId,
    capturedBySource: "dashboard",
    capturedByDeviceId: null,
    correctionStatus: "requested",
  });
  expect(((await (await ask(own + path())).json()) as PersonHours).workedMinutes).toBe(480);
  response = await ask(own + "commands", body);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ...result, replayed: true });
  expect(await (await ask(own + `commands/${body.commandId}`)).json()).toEqual({
    ...result,
    replayed: true,
  });
  expect(
    await (await ask(own + `commands/${body.commandId}`, undefined, ownerCookie)).json(),
  ).toBeNull();
  expect(await (await ask(own + `commands/${crypto.randomUUID()}`)).json()).toBeNull();
  expect(await suite.db.select().from(timeEntries)).toEqual(rows);
  response = await ask(
    "/management-api/attendance/commands",
    {
      commandId: crypto.randomUUID(),
      expectedRevision: await revision(),
      action: "approve",
      itemId: result.entryIds[0],
    },
    ownerCookie,
  );
  expect(response.status).toBe(200);
  expect(((await (await ask(own + path())).json()) as PersonHours).workedMinutes).toBe(540);
});
it.each(["accept", "disagree"] as const)(
  "workers can %s a manager proposal without impersonating its author",
  async (action) => {
    let response = await ask(
      "/management-api/attendance/commands",
      {
        ...(await command()),
        action: "propose",
        personId: venue.personId,
        date: "2026-01-05",
        questionId: undefined,
      },
      ownerCookie,
    );
    expect(response.status).toBe(200);
    const proposed = (await response.json()) as AttendanceCommandResult;
    response = await ask(own + "commands", {
      commandId: crypto.randomUUID(),
      expectedRevision: await revision(),
      action,
      itemId: proposed.commandId,
      ...(action === "disagree" ? { reason: "I left at five" } : {}),
    });
    expect(response.status).toBe(200);
    const result = (await response.json()) as AttendanceCommandResult;
    const value = (await (await ask(own + path())).json()) as PersonHours;
    expect(value.workedMinutes).toBe(action === "accept" ? 540 : 480);
    expect(
      value.record.entries.find((e) => e.entry.entryId === result.entryIds[0])!.entry
        .recordedByPersonId,
    ).toBe(venue.personId);
    expect(value.pending.items.map((i) => i.status)).toEqual(
      action === "accept" ? [] : ["disputed"],
    );
  },
);
it("own automatic acknowledgement preserves counted hours and appends worker attribution", async () => {
  let openId = "",
    endId = "",
    questionId = "";
  await withTransaction(suite.db, async (tx) => {
    const common = {
      ...venue.cfg,
      personId: venue.personId,
      origin: jobOrigin("dashboard"),
      offsetMinutes: 60,
    };
    await backend.clockIn(tx, { ...common, at: "2026-01-06T09:00:00Z" });
    openId = (await tx.select().from(timeEntries)).find(
      (e) => e.entryKind === "in" && e.eventAt === "2026-01-06T09:00:00.000Z",
    )!.id;
    endId = await backend.recordAutomaticClose(tx, {
      ...common,
      at: "2026-01-06T17:00:00Z",
      openEntryId: openId,
    });
    const attendanceDayId = await seedAttendanceDay(tx, {
      businessDay: "2026-01-06",
      startAt: "2026-01-06T04:00:00Z",
      endAt: "2026-01-07T04:00:00Z",
    });
    questionId = await upsertAttendanceQuestion(
      tx,
      {
        personId: venue.personId,
        day: {
          businessDay: "2026-01-06",
          startAt: "2026-01-06T04:00:00Z",
          endAt: "2026-01-07T04:00:00Z",
        },
        shiftKey: `open:${openId}`,
        kind: "automatic-out",
        missingKinds: [],
        openEntryId: openId,
        automaticEntryId: endId,
        evidenceKeys: ["order:last"],
      },
      now,
      attendanceDayId,
    );
  });
  const response = await ask(own + "commands", {
    commandId: crypto.randomUUID(),
    expectedRevision: await revision(),
    action: "confirm",
    questionId,
  });
  expect(response.status).toBe(200);
  const value = (await (await ask(own + path())).json()) as PersonHours;
  expect(value.workedMinutes).toBe(960);
  expect(value.pending.automaticEntryIds).toEqual([]);
  expect(value.record.entries.find((e) => e.entry.entryId === endId)).toMatchObject({
    confirmed: true,
    confirmedByWorker: true,
  });
});
it("own I wasn't working closes a till-use question and records no time", async () => {
  let questionId = "";
  await withTransaction(suite.db, async (tx) => {
    const attendanceDayId = await seedAttendanceDay(tx, {
      businessDay: "2026-01-06",
      startAt: "2026-01-06T04:00:00Z",
      endAt: "2026-01-07T04:00:00Z",
    });
    questionId = await upsertAttendanceQuestion(
      tx,
      {
        personId: venue.personId,
        day: {
          businessDay: "2026-01-06",
          startAt: "2026-01-06T04:00:00Z",
          endAt: "2026-01-07T04:00:00Z",
        },
        shiftKey: "activity:2026-01-06:after:start",
        kind: "missing-times",
        missingKinds: ["in", "out"],
        openEntryId: null,
        automaticEntryId: null,
        evidenceKeys: ["order:staff:r1:first:2026-01-06T15:52:00.000Z"],
      },
      now,
      attendanceDayId,
    );
  });
  const pending = async () =>
    ((await (await ask(own + path())).json()) as PersonHours).pending.prompts.map((p) => p.id);
  expect(await pending()).toEqual([questionId]);
  const entries = await suite.db.select().from(timeEntries);
  const response = await ask(own + "commands", {
    commandId: crypto.randomUUID(),
    expectedRevision: await revision(),
    action: "not-working",
    questionId,
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ entryIds: [], replayed: false });
  expect(await pending()).toEqual([]);
  expect(await suite.db.select().from(timeEntries)).toEqual(entries);
});
it("forbids another subject's target, manager actions, overrides and stale own revisions", async () => {
  const before = snapshot();
  for (const body of [
    {
      ...(await command()),
      action: "approve",
      itemId: target,
      questionId: undefined,
      changes: undefined,
      reason: undefined,
    },
    { ...(await command()), override: { personId: owner, pin: "1234" } },
    { ...(await command()), personId: owner },
  ]) {
    const response = await ask(own + "commands", body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "management.request_invalid" } });
  }
  let response = await ask(own + "commands", { ...(await command()), expectedRevision: "stale" });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: { code: "attendance.state_changed" } });
  const foreign = {
    ...(await command()),
    changes: [
      { target: { entryId: crypto.randomUUID() }, at: "2026-01-05T18:00:00Z", offsetMinutes: 60 },
    ],
  };
  response = await ask(own + "commands", foreign);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    error: { code: "correction.invalid", params: { reason: "target_scope" } },
  });
  expect(snapshot()).toEqual(before);
});
it("rechecks a revoked own session after authentication and before the human write", async () => {
  expect((await ask(own + path())).status).toBe(200);
  let reached!: () => void, release!: () => void;
  const entered = new Promise<void>((done) => {
    reached = done;
  });
  const proceed = new Promise<void>((done) => {
    release = done;
  });
  const raw = new Request(`http://test${own}commands`, {
    method: "POST",
    headers: { cookie: staffCookie, "content-type": "application/json" },
    body: JSON.stringify(await command()),
  });
  const text = raw.text.bind(raw);
  raw.text = async () => {
    reached();
    await proceed;
    return text();
  };
  const before = snapshot();
  const asked = app.request(raw);
  try {
    await entered;
    await suite.db
      .update(dashboardSessions)
      .set({ endedAt: new Date().toISOString() })
      .where(eq(dashboardSessions.id, staffSession));
  } finally {
    release();
  }
  const response = await asked;
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ error: { code: "management_session.required" } });
  expect(snapshot()).toEqual(before);
});

it("another worker's actual target, question and proposal confer no own authority", async () => {
  const [other] = await seedPersons(suite.db, {
    displayName: "Other worker",
    pinHash: "scrypt$00$00",
    role: "staff",
  });
  let targetId = "",
    questionId = "",
    proposalId = "";
  await withTransaction(suite.db, async (tx) => {
    const common = {
      ...venue.cfg,
      personId: other!.id,
      origin: jobOrigin("dashboard"),
      offsetMinutes: 60,
    };
    await backend.clockIn(tx, { ...common, at: "2026-01-05T09:00:00Z" });
    await backend.clockOut(tx, { ...common, at: "2026-01-05T17:00:00Z" });
    targetId = (await tx.select().from(timeEntries)).find(
      (e) => e.personId === other!.id && e.entryKind === "out",
    )!.id;
    proposalId = await backend.proposeCorrection(tx, {
      nodeId: venue.cfg.nodeId,
      correctsEntryId: targetId,
      at: "2026-01-05T18:00:00Z",
      offsetMinutes: 60,
      reason: "Check departure",
      actorPersonId: owner,
      origin: jobOrigin("dashboard"),
    });
    const attendanceDayId = await seedAttendanceDay(tx, {
      businessDay: "2026-01-06",
      startAt: "2026-01-06T04:00:00Z",
      endAt: "2026-01-07T04:00:00Z",
    });
    questionId = await upsertAttendanceQuestion(
      tx,
      {
        personId: other!.id,
        day: {
          businessDay: "2026-01-06",
          startAt: "2026-01-06T04:00:00Z",
          endAt: "2026-01-07T04:00:00Z",
        },
        shiftKey: "rota:other",
        kind: "missing-times",
        missingKinds: ["in", "out"],
        automaticEntryId: null,
        openEntryId: null,
        evidenceKeys: ["rota:other"],
      },
      now,
      attendanceDayId,
    );
  });
  const before = snapshot();
  for (const [body, status, code] of [
    [
      {
        ...(await command()),
        changes: [{ target: { entryId: targetId }, at: "2026-01-05T18:00:00Z", offsetMinutes: 60 }],
      },
      400,
      "correction.invalid",
    ],
    [
      {
        commandId: crypto.randomUUID(),
        expectedRevision: await revision(),
        action: "confirm",
        questionId,
      },
      403,
      "correction.not_permitted",
    ],
    [
      {
        commandId: crypto.randomUUID(),
        expectedRevision: await revision(),
        action: "not-working",
        questionId,
      },
      403,
      "correction.not_permitted",
    ],
    [
      {
        commandId: crypto.randomUUID(),
        expectedRevision: await revision(),
        action: "accept",
        itemId: proposalId,
      },
      403,
      "correction.not_permitted",
    ],
  ] as const) {
    const response = await ask(own + "commands", body);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: { code } });
  }
  expect(snapshot()).toEqual(before);
  const value = (await (await ask(own + path())).json()) as PersonHours;
  expect(value.pending.items).toEqual([]);
  expect(value.record.entries.every((e) => e.entry.personId === venue.personId)).toBe(true);
});

it("withholds a leave request and the no-show from a supervisor without schedule.manage", async () => {
  await withTransaction(suite.db, async (tx) => {
    const personId = venue.personId;
    const rosterVersionId = await insertRosterVersion(tx, {});
    await insertDraftShift(tx, {
      personId,
      rosterVersionId,
      startsAt: "2026-01-06T09:00:00Z",
      endsAt: "2026-01-06T17:00:00Z",
    });
    await tx
      .update(rosterVersions)
      .set({ status: "published", publishedAt: "2026-01-04T10:00:00Z" })
      .where(eq(rosterVersions.id, rosterVersionId));
    await insertAbsence(tx, { personId, kind: "sick_leave", note: "private note" });
  });
  await setBuiltInRoleForTest(suite.db, venue.personId, "supervisor");
  async function day(cookie: string) {
    const response = await ask(
      "/management-api/attendance/" + path("pay-period"),
      undefined,
      cookie,
    );
    expect(response.status).toBe(200);
    const value = (await response.json()) as ManagerHours;
    expect(JSON.stringify(value)).not.toContain("private note");
    return value.people.find((p) => p.personId === venue.personId)!.hours.days[5]!;
  }
  expect((await day(ownerCookie)).leave).toEqual({ kind: "sick_leave", status: "requested" });
  const hidden = await day(staffCookie);
  expect(hidden).not.toHaveProperty("leave");
  expect(hidden.comparison?.shifts).toMatchObject([{ plannedMinutes: 480, differences: [] }]);
});

const totals = "/management-api/attendance/totals?month=2026-01";
it.each(["workforce.correct", "schedule.manage"])(
  "shows January totals with %s alone and omits tips",
  async (permission) => {
    const { cookie } = await sessionHolding(suite.db, [permission]);
    const response = await ask(totals, undefined, cookie);
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).not.toContain('"tips"');
    expect(JSON.parse(body)).toMatchObject({
      today: "2026-10-31",
      monthClose: { canEdit: false, scheduledCloseAt: "2026-02-05T04:00:00.000Z" },
      people: [
        {
          personId: venue.personId,
          name: "Anna",
          workedMinutes: 480,
          hasContract: false,
          differenceMinutes: null,
        },
      ],
    });
  },
);
it("omits tips with report export alone alongside Hours access", async () => {
  const { cookie } = await sessionHolding(suite.db, ["workforce.correct", "report.export"]);
  const response = await ask(totals, undefined, cookie);
  expect(response.status).toBe(200);
  expect(await response.text()).not.toContain('"tips"');
});
it("requires a workforce right even for someone who can see tips", async () => {
  for (const rights of [["report.view"], ["report.view", "report.export"]]) {
    const { cookie } = await sessionHolding(suite.db, rights);
    expect((await ask(totals, undefined, cookie)).status).toBe(403);
  }
  const response = await ask(totals, undefined, ownerCookie);
  expect(await response.json()).toMatchObject({
    monthClose: { canEdit: true },
    people: [{ personId: venue.personId, tips: 0 }],
  });
});
function totalsAt(at: string) {
  const server = new Hono();
  mountManagementAttendanceApi(
    server,
    {
      db: suite.db,
      cfg: venue.cfg,
      now: () => new Date(at),
    },
    () => {},
  );
  return (suffix: string) =>
    server.request("/management-api/attendance/totals" + suffix, {
      headers: { cookie: ownerCookie },
    });
}

it("opens December at 03:00 on New Year's Day before the business day changes", async () => {
  const read = totalsAt("2026-01-01T02:00:00Z");
  const result = await read("");
  expect(result.status).toBe(200);
  const december = await result.json();
  expect(december).toMatchObject({ today: "2025-12-31" });
  expect(december).toEqual(await (await read("?month=2025-12")).json());
  expect(await (await read("?month=2026-01")).json()).not.toEqual(december);
  for (const suffix of ["?month=", "?other=1"]) expect((await read(suffix)).status).toBe(400);
});

it("refuses an invalid month or a second month", async () => {
  for (const suffix of ["3", "&month=2026-02"]) {
    expect((await ask(totals + suffix, undefined, ownerCookie)).status).toBe(400);
  }
});

it("deducts public holidays and each kind of approved leave from the contract hours shown", async () => {
  const personId = venue.personId;
  const employmentId = await seedEmployment(suite.db, { personId });
  await suite.db.insert(employmentTerms).values({
    employmentId,
    startsOn: "2026-01-01",
    fullTime: false,
    minutesPerWeek: 1680,
  });
  for (const [kind, day] of [
    ["holiday", "2026-01-12"],
    ["sick_leave", "2026-01-13"],
  ] as const) {
    await insertAbsence(suite.db, {
      personId,
      kind,
      startsOn: day,
      endsOn: day,
      status: "approved",
    });
  }
  const response = await ask(totals, undefined, ownerCookie);
  expect(await response.json()).toMatchObject({
    people: [{ personId, workedMinutes: 480, contractMinutes: 5720, differenceMinutes: -5240 }],
  });
  await withTransaction(suite.db, (tx) =>
    closePayPeriod(tx, {
      nodeId: venue.cfg.nodeId,
      origin: jobOrigin("dashboard"),
      paidBreakPolicy: null,
      period: { start: "2026-01-01", end: "2026-02-01" },
      clock: { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
      now: "2026-02-05T09:00:00.000Z",
      afterClose: recordPayrollMonth,
    }),
  );
  const february = await totalsAt("2026-02-06T12:00:00Z")("");
  expect(await february.json()).toMatchObject({
    people: [
      {
        personId,
        balance: {
          pastLimit: true,
          totalMinutes: -5240,
          makeUp: [{ minutes: 5240, month: "2026-01", by: "2027-01-31" }],
        },
      },
    ],
  });
});

it("shows published, holiday and night minutes alongside the carried balance", async () => {
  const { personId, cfg } = venue;
  const employmentId = await seedEmployment(suite.db, { personId });
  await suite.db.insert(employmentTerms).values({
    employmentId,
    startsOn: "2026-01-01",
    fullTime: false,
    minutesPerWeek: 1680,
  });
  await suite.db.insert(beforeWaitron).values({
    employmentId,
    countFrom: "2026-01-01",
    owedMinutes: 120,
    owedBy: "2026-12-31",
    createdAt: "2026-01-01T10:00:00.000Z",
  });
  await withTransaction(suite.db, async (tx) => {
    const common = { ...cfg, personId, origin: jobOrigin("dashboard"), offsetMinutes: 60 };
    await backend.clockIn(tx, { ...common, at: "2026-01-06T20:00:00Z" });
    await backend.clockOut(tx, { ...common, at: "2026-01-06T23:00:00Z" });
    const rosterVersionId = await insertRosterVersion(tx, {});
    await insertDraftShift(tx, {
      personId,
      rosterVersionId,
      startsAt: "2026-01-08T19:00:00Z",
      endsAt: "2026-01-08T23:00:00Z",
    });
    await tx
      .update(rosterVersions)
      .set({ status: "published", publishedAt: "2026-01-04T10:00:00Z" })
      .where(eq(rosterVersions.id, rosterVersionId));
  });
  const result = await totalsAt("2026-01-07T12:00:00Z")("");
  expect(await result.json()).toMatchObject({
    people: [
      {
        personId,
        rotaMinutes: 240,
        nightWorkedMinutes: 120,
        publicHolidayWorkedMinutes: 180,
        balance: {
          yearMinutes: -5300,
          pastLimit: false,
          totalMinutes: 120,
          owed: [{ minutes: 120, by: "2026-12-31" }],
        },
      },
    ],
  });
  const nextYear = await totalsAt("2027-01-10T12:00:00Z")("");
  expect(await nextYear.json()).toMatchObject({
    people: [{ personId, balance: { holidays: { earlier: [], unknown: 2026 } } }],
  });
  await suite.db.insert(balanceCorrections).values({
    employmentId,
    side: "holidays",
    fromAmount: 30,
    toAmount: 3,
    holidayYear: 2026,
    reason: "Agreed remaining days",
    createdAt: "2027-01-11T12:00:00.000Z",
  });
  const corrected = await totalsAt("2027-01-12T12:00:00Z")("");
  expect(await corrected.json()).toMatchObject({
    people: [
      { personId, balance: { holidays: { earlier: [{ year: 2026, days: 3 }], unknown: null } } },
    ],
  });
});

it("returns the selected month's payroll and public holiday columns", async () => {
  const employmentId = await seedEmployment(suite.db, { personId: venue.personId });
  const row = { employmentId, month: "2026-01-01", createdAt: "2026-01-20T12:00:00.000Z" };
  await suite.db.insert(payrollAdditions).values([
    { ...row, kind: "holidays", days: 2, holidayYear: 2026 },
    { ...row, kind: "hours", minutes: 90 },
  ]);
  const response = await ask(totals, undefined, ownerCookie);
  const body = (await response.json()) as HoursTotals;
  expect(body.people[0]?.balance?.holidays).toEqual({
    year: 2026,
    by: "2026-12-31",
    earlier: [],
    left: -2,
    unknown: null,
  });
  expect(body).toMatchObject({
    people: [
      {
        personId: venue.personId,
        hasContract: true,
        nightWorkedMinutes: 0,
        publicHolidayWorkedMinutes: 0,
        balance: { payrollHolidayDays: 2, payrollExtraMinutes: 90 },
      },
    ],
  });
});

it("My hours reads the signed-in worker alone and refuses a person selector", async () => {
  const balance = own + "totals?month=2026-01";
  using daily = vi.spyOn(shares, "readDailyTips");
  const figures = await (await ask(balance)).json();
  expect(daily).not.toHaveBeenCalled();
  expect(figures).not.toHaveProperty("tips");
  expect(figures).toMatchObject({ personId: venue.personId, month: { workedMinutes: 480 } });
  for (const suffix of ["&tips=0", "&tips=1&tips=1", "&personId=" + owner]) {
    expect((await ask(balance + suffix)).status).toBe(400);
  }
  const route = balance + "&tips=1";
  const response = await ask(route);
  expect(response.status).toBe(200);
  expect(daily).toHaveBeenCalledOnce();
  const body = await response.text();
  expect(JSON.parse(body)).toMatchObject({
    today: "2026-10-31",
    personId: venue.personId,
    month: { month: "2026-01", workedMinutes: 480 },
    tips: 0,
  });
  expect(body).not.toContain(owner);
  expect((await ask(route + "&personId=" + owner)).status).toBe(400);
  expect((await ask(route, undefined, "")).status).toBe(401);
});

it("requires a totals permission even when a worker knows the person's id", async () => {
  const route = "/management-api/attendance/totals/" + venue.personId + "?month=2026-01";
  expect((await ask(route)).status).toBe(403);
  const response = await ask(route, undefined, ownerCookie);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    personId: venue.personId,
    month: { workedMinutes: 480 },
    tips: 0,
  });
});

it.each(["workforce.correct", "schedule.manage"])(
  "can read another person without %s but cannot see tips without reports",
  async (removed) => {
    await setBuiltInRoleForTest(suite.db, venue.personId, "manager");
    await withTransaction(suite.db, async (tx) => {
      await removeBuiltInPermissionForTest(tx, "manager", removed);
      await removeBuiltInPermissionForTest(tx, "manager", "report.view");
    });
    const response = await ask("/management-api/attendance/totals/" + owner + "?month=2026-01");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ personId: owner, month: { workedMinutes: 0 } });
    expect(body.canOpenContract).toBe(removed !== "schedule.manage");
    expect(body).not.toHaveProperty("tips");
  },
);

it("omits another person's tips with report viewing alone", async () => {
  const { cookie } = await sessionHolding(suite.db, ["schedule.manage", "report.view"]);
  const route = "/management-api/attendance/totals/" + owner + "?month=2026-01";
  const response = await ask(route, undefined, cookie);
  expect(response.status).toBe(200);
  expect(await response.json()).not.toHaveProperty("tips");
});

it("rejects unknown people and malformed or repeated months", async () => {
  const route = "/management-api/attendance/totals/" + crypto.randomUUID() + "?month=2026-01";
  expect((await ask(route, undefined, ownerCookie)).status).toBe(404);
  for (const query of ["", "?month=2026-13", "?month=2026-01&month=2026-02"]) {
    expect((await ask(own + "totals" + query)).status).toBe(400);
  }
});

it("shows only the worker's share in the selected month and leaves internal payroll maps off the wire", async () => {
  const { db } = suite;
  await seedEmployment(db, venue);
  await withTransaction(db, async (tx) => {
    const shift = {
      ...venue.cfg,
      personId: owner,
      origin: jobOrigin("dashboard"),
      offsetMinutes: 60,
    };
    await backend.clockIn(tx, { ...shift, at: "2026-01-05T09:00:00Z" });
    await backend.clockOut(tx, { ...shift, at: "2026-01-05T13:00:00Z" });
  });
  const [department] = await db.select().from(departments).where(eq(departments.active, true));
  const day = "2026-01-05";
  await withTransaction(db, (tx) =>
    saveTipChoice(tx, department!.id, day, {
      method: "equal",
      from: day,
      personIds: [venue.personId, owner],
    }),
  );
  const device = deviceId(venue.deviceId);
  const { orderId } = await seedOpenOrder(db, { deviceId: device, nodeId: venue.cfg.nodeId }, 1);
  await seedBillPayment(
    db,
    { workingOrderId: orderId, deviceId: device },
    {
      method: "card",
      applied: "10.00",
      tip: "6.00",
      state: "received",
      at: day + "T12:00:00Z",
    },
  );
  const january = await (await ask(own + "totals?month=2026-01&tips=1")).json();
  expect(january).toMatchObject({ tips: 300, runs: [{ owed: { totalMinutes: 0 } }] });
  expect(january).not.toHaveProperty("runs.0.payroll");
  expect(january).not.toHaveProperty("runs.0.owed.paid");
  expect(january).not.toHaveProperty("runs.0.owed.extraByMonth");
  expect(january).not.toHaveProperty("runs.0.owed.givenByPayroll");
  expect(await (await ask(own + "totals?month=2026-02&tips=1")).json()).toMatchObject({ tips: 0 });
});

it("keeps the whole month's work but only the new contract's balance after a gap", async () => {
  const personId = venue.personId;
  const [first, next] = await suite.db
    .insert(employments)
    .values([
      { personId, startDate: "2026-01-01", endDate: "2026-01-10" },
      { personId, startDate: "2026-01-20" },
    ])
    .returning();
  const row = { month: "2026-01-01", kind: "holidays", holidayYear: 2026 } as const;
  await suite.db.insert(payrollAdditions).values([
    { ...row, employmentId: first!.id, days: 4 },
    { ...row, employmentId: next!.id, days: 2 },
  ]);
  const response = await ask(totals, undefined, ownerCookie);
  expect(await response.json()).toMatchObject({
    people: [{ personId, workedMinutes: 480, balance: { payrollHolidayDays: 2 } }],
  });
});

it("keeps January work without showing a settled job from last year", async () => {
  const personId = venue.personId;
  await suite.db
    .insert(employments)
    .values({ personId, startDate: "2025-01-01", endDate: "2025-02-28" });
  const read = async () => (await ask(own + "totals?month=2026-01")).json();
  expect.soft(await read()).toMatchObject({ hasContract: false, yearWorkedMinutes: 480, runs: [] });
  await suite.db.insert(employments).values({ personId, startDate: "2026-01-01" });
  expect
    .soft(await read())
    .toMatchObject({ hasContract: true, runs: [{ startsOn: "2026-01-01" }] });
  const earlier = await ask(own + "totals?month=2025-12");
  expect(await earlier.json()).toMatchObject({
    hasContract: false,
    runs: [{ startsOn: "2026-01-01" }],
  });
});

it("keeps November payroll at four hours after a late half-hour correction", async () => {
  const { personId, cfg } = venue;
  const origin = jobOrigin("dashboard");
  const day = "2026-11-30";
  const { profileStart } = await readCountryWork(suite.db);
  const [profile] = await suite.db
    .insert(ruleProfiles)
    .values({ name: "Paid", nameFolded: "paid" })
    .returning();
  const profileId = profile!.id;
  await suite.db.insert(ruleProfileVersions).values({
    profileId,
    startsOn: day,
    figures: { ...profileStart, extraHours: { ...profileStart.extraHours, kind: "paid" } },
  });
  const [contract] = await suite.db
    .insert(employments)
    .values({ personId, startDate: day })
    .returning();
  await suite.db.insert(employmentTerms).values({
    employmentId: contract!.id,
    startsOn: day,
    profileId,
    fullTime: false,
    minutesPerWeek: 1680,
  });
  await withTransaction(suite.db, async (tx) => {
    const common = { ...cfg, personId, origin, offsetMinutes: 60 };
    await backend.clockIn(tx, { ...common, at: "2026-11-30T09:00:00Z" });
    await backend.clockOut(tx, { ...common, at: "2026-11-30T17:00:00Z" });
    await closePayPeriod(tx, {
      nodeId: cfg.nodeId,
      origin,
      paidBreakPolicy: null,
      period: { start: "2026-11-01", end: "2026-12-01" },
      clock: { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
      now: "2026-12-04T09:00:00.000Z",
      afterClose: recordPayrollMonth,
    });
    const [out] = await tx
      .select()
      .from(timeEntries)
      .where(eq(timeEntries.eventAt, "2026-11-30T17:00:00.000Z"));
    const correctionId = await backend.requestCorrection(tx, {
      nodeId: cfg.nodeId,
      origin,
      correctsEntryId: out!.id,
      actorPersonId: personId,
      at: "2026-11-30T17:30:00.000Z",
      offsetMinutes: 60,
      reason: "Left later",
    });
    await backend.approveCorrection(tx, {
      nodeId: cfg.nodeId,
      correctionId,
      approverPersonId: owner,
    });
  });
  const december = new Hono();
  mountManagementAttendanceApi(
    december,
    { db: suite.db, cfg, now: () => new Date("2026-12-09T12:00:00Z") },
    () => {},
  );
  const response = await december.request("/management-api/attendance/totals?month=2026-11", {
    headers: { cookie: ownerCookie },
  });
  expect(await response.json()).toMatchObject({
    people: [{ personId, workedMinutes: 480, balance: { payrollExtraMinutes: 240 } }],
  });
  const next = await december.request("/management-api/attendance/totals?month=2026-12", {
    headers: { cookie: ownerCookie },
  });
  expect(await next.json()).toMatchObject({
    people: [{ personId, payrollChanges: [{ month: "2026-11", minutes: 30 }] }],
  });
});
