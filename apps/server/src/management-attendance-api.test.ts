import { setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { convenioConfig, WORKFORCE_ES_RECORD_EXPORT } from "@waitron/workforce-es";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { beforeEach, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { departments, withTransaction, withFoldedPersonChanges } from "@waitron/db";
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
  executeAttendanceCommand,
  readAttendanceInbox,
  timeEntries,
  WorkforceBackend,
} from "@waitron/workforce";
import { jobOrigin } from "@waitron/shared";
import type {
  AttendanceCommandResult,
  AttendanceInbox,
} from "@waitron/workforce/attendance-contract";
import { ALL_MODULES } from "./modules.js";
import { createClockVenue, type ClockVenue } from "./testing/clock-venue.js";
import { mountManagementAttendanceApi } from "./management-attendance-api.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let app: Hono;
let venue: ClockVenue;
let managerId: string;
let managerCookie: string;
let staffCookie: string;
let managementId: string;
let targetId: string;
beforeEach(async () => {
  venue = await createClockVenue(suite.db, () => new Date("2026-01-06T09:00:00Z"));
  registerModulePermissions(ALL_MODULES.flatMap((m) => m.permissions ?? []));
  const backend = new WorkforceBackend();
  await withTransaction(suite.db, async (tx) => {
    const [manager] = await tx
      .select()
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    managerId = manager!.id;
    const session = await startManagementSession(tx, { method: "password", personId: managerId });
    managementId = (
      await tx
        .select()
        .from(dashboardSessions)
        .where(eq(dashboardSessions.tokenHash, hashSessionToken(session.token)))
    )[0]!.id;
    managerCookie = `${MANAGEMENT_COOKIE}=${session.token}`;
    staffCookie = `${MANAGEMENT_COOKIE}=${(await startManagementSession(tx, { method: "password", personId: venue.personId })).token}`;
    const common = {
      ...venue.cfg,
      personId: venue.personId,
      origin: jobOrigin("dashboard"),
      offsetMinutes: 60,
    };
    await backend.clockIn(tx, { ...common, at: "2026-01-05T09:00:00Z" });
    await backend.clockOut(tx, { ...common, at: "2026-01-05T17:00:00Z" });
  });
  targetId = (await suite.db.select().from(timeEntries)).find((e) => e.entryKind === "out")!.id;
  app = new Hono();
  app.use("/management-api/*", (c, next) =>
    c.req.method === "GET" && c.req.header("x-waitron-live") === "1"
      ? withPassiveManagementRead(next)
      : next(),
  );
  mountManagementAttendanceApi(
    app,
    { db: suite.db, cfg: venue.cfg, now: () => new Date("2026-01-06T09:00:00Z") },
    () => {},
  );
});
function request(path: string, body?: unknown, cookie = managerCookie, passive = false) {
  return app.request(`/management-api/attendance/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      cookie,
      "content-type": "application/json",
      ...(passive ? { "x-waitron-live": "1" } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function inbox(): Promise<AttendanceInbox> {
  return withTransaction(suite.db, (tx) => readAttendanceInbox(tx, venue.personId));
}
async function proposal() {
  return {
    commandId: randomUUID(),
    expectedRevision: (await inbox()).revision,
    action: "propose",
    personId: venue.personId,
    date: "2026-01-05",
    changes: [{ target: { entryId: targetId }, at: "2026-01-05T18:00:00Z", offsetMinutes: 60 }],
    reason: "Check the finish",
  };
}
const paths = ["lookups", "queue", "day", "commands/id", "commands", "approve-days"];
function route(path: string) {
  if (path === "day") return `day?personId=${venue.personId}&date=2026-01-05`;
  return path.replace("/id", `/${randomUUID()}`);
}
function routeBody(path: string, command: Awaited<ReturnType<typeof proposal>>) {
  if (path === "commands") return command;
  if (path === "approve-days") return { days: [] };
  return undefined;
}
it.each(paths)("requires management permission for %s", async (path) => {
  for (const cookie of ["", staffCookie]) {
    const response = await request(route(path), routeBody(path, await proposal()), cookie);
    expect(response.status).toBe(cookie ? 403 : 401);
    expect(await response.json()).toMatchObject({
      error: { code: cookie ? "authorization.not_permitted" : "management_session.required" },
    });
  }
});
it("refuses an entire batch if a displayed day has since changed", async () => {
  const readDay = async (date: string) => {
    const response = await request(`day?personId=${venue.personId}&date=${date}`);
    const { approval } = await response.json();
    return { personId: venue.personId, date, digest: approval.digest as string };
  };
  const addShift = (start: string, end: string) =>
    withTransaction(suite.db, async (tx) => {
      const backend = new WorkforceBackend();
      const common = {
        ...venue.cfg,
        personId: venue.personId,
        origin: jobOrigin("dashboard"),
        offsetMinutes: 60,
      };
      await backend.clockIn(tx, { ...common, at: start });
      await backend.clockOut(tx, { ...common, at: end });
    });
  await addShift("2026-01-06T06:00:00Z", "2026-01-06T07:00:00Z");
  const first = await readDay("2026-01-05");
  const second = await readDay("2026-01-06");
  await addShift("2026-01-06T07:30:00Z", "2026-01-06T08:00:00Z");
  const before = await suite.db.select().from(timeEntries);
  const refused = await request("approve-days", { days: [first, second] });
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ error: { code: "attendance.state_changed" } });
  expect(await suite.db.select().from(timeEntries)).toEqual(before);

  const days = [first, await readDay("2026-01-06")];
  expect((await request("approve-days", { days })).status).toBe(204);
  const approved = await suite.db.select().from(timeEntries);
  expect(approved.filter((entry) => entry.entryKind === "day_approval")).toMatchObject(
    days.map(({ personId, digest }) => ({
      personId,
      approvalDigest: digest,
      recordedByPersonId: managerId,
    })),
  );
  expect((await request("approve-days", { days })).status).toBe(204);
  expect(await suite.db.select().from(timeEntries)).toEqual(approved);
});

it("refuses a duplicate day with a different UUID spelling", async () => {
  const { approval } = await (await request(route("day"))).json();
  const day = { personId: venue.personId, date: "2026-01-05", digest: approval.digest as string };
  const response = await request("approve-days", {
    days: [day, { ...day, personId: day.personId.toUpperCase() }],
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    error: { code: "attendance.invalid", params: { reason: "duplicate_approval_day" } },
  });
  expect(
    await suite.db.select().from(timeEntries).where(eq(timeEntries.entryKind, "day_approval")),
  ).toEqual([]);
});
it("returns each finished day's worked and break totals, as the till's queue does", async () => {
  expect((await (await request("queue")).json()).finishedDays).toMatchObject([
    { personId: venue.personId, date: "2026-01-05", workedMinutes: 480, breakMinutes: 0 },
  ]);
});

it("removes a day from bulk approval when the manager sends the worker a proposal", async () => {
  const before = await (await request("queue")).json();
  expect(before.finishedDays).toMatchObject([
    {
      personId: venue.personId,
      date: "2026-01-05",
      digest: expect.stringMatching(/^[0-9A-F]{64}$/),
      times: [
        { kind: "in", at: "2026-01-05T09:00:00.000Z", offsetMinutes: 60 },
        { kind: "out", at: "2026-01-05T17:00:00.000Z", offsetMinutes: 60 },
      ],
    },
  ]);
  const { personId, date, digest } = before.finishedDays[0];
  expect((await request("commands", await proposal())).status).toBe(200);
  expect(await (await request("queue")).json()).toMatchObject({
    items: [{ personId, status: "waiting-worker" }],
    finishedDays: [],
  });
  const refused = await request("approve-days", { days: [{ personId, date, digest }] });
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ error: { code: "attendance.state_changed" } });
  expect(
    await suite.db.select().from(timeEntries).where(eq(timeEntries.entryKind, "day_approval")),
  ).toEqual([]);
});

it("provides minimal lookups, own viewer eligibility, a finished day in the queue and a day from the same subject revision", async () => {
  const lookups = await request("lookups");
  expect(lookups.status).toBe(200);
  expect(await lookups.json()).toEqual({
    viewer: { personId: managerId, canSelfApprove: true },
    people: expect.arrayContaining([
      { personId: managerId, displayName: "Owner" },
      { personId: venue.personId, displayName: "Anna" },
    ]),
  });
  await setBuiltInRoleForTest(suite.db, managerId, "supervisor");
  expect(await (await request("lookups")).json()).toMatchObject({
    viewer: { personId: managerId, canSelfApprove: false },
  });
  expect(await (await request(route("queue"))).json()).toEqual({
    items: [],
    finishedDays: [expect.objectContaining({ personId: venue.personId, date: "2026-01-05" })],
  });
  expect(await (await request(route("day"))).json()).toMatchObject({
    personId: venue.personId,
    date: "2026-01-05",
    revision: (await inbox()).revision,
  });
});
it("reopens a manager's department edit without a time proposal", async () => {
  await suite.db.insert(departments).values([
    { id: "bar", name: "Bar", tradingName: "Bar" },
    { id: "deli", name: "Deli", tradingName: "Deli" },
  ]);
  const entryId = (await suite.db.select().from(timeEntries)).find((e) => e.entryKind === "in")!.id;
  const tipEdits = [{ entryId, changes: [{ at: 0, departments: ["bar"] }] }];
  const body = { ...(await proposal()), changes: [], reason: "", tipEdits };
  expect((await request("commands", body, staffCookie)).status).toBe(403);
  expect((await request("commands", body)).status).toBe(200);
  const day = await (await request(route("day"))).json();
  expect(day.tipShifts).toMatchObject(tipEdits);
  expect(day.items).toEqual([]);
});

it("proposes with the authenticated manager, then the worker accepts with original history and replay retained", async () => {
  const body = await proposal();
  const response = await request("commands", body);
  expect(response.status).toBe(200);
  const result = (await response.json()) as AttendanceCommandResult;
  expect(result).toEqual({
    commandId: body.commandId,
    entryIds: [expect.any(String)],
    replayed: false,
  });
  const before = await suite.db.select().from(timeEntries);
  expect(before.find((e) => e.id === result.entryIds[0])).toMatchObject({
    recordedByPersonId: managerId,
    personId: venue.personId,
    capturedBySource: "dashboard",
    capturedByDeviceId: null,
  });
  expect(await (await request("commands", body)).json()).toEqual({ ...result, replayed: true });
  expect(await suite.db.select().from(timeEntries)).toEqual(before);
  expect(await (await request(`commands/${body.commandId}`)).json()).toEqual({
    ...result,
    replayed: true,
  });
  const worker = await inbox();
  expect(worker.prompts).toMatchObject([{ kind: "proposal", personId: venue.personId }]);
  await withTransaction(suite.db, (tx) =>
    executeAttendanceCommand(tx, {
      nodeId: venue.cfg.nodeId,
      requestedByPersonId: venue.personId,
      authorizedByPersonId: venue.personId,
      origin: jobOrigin("dashboard"),
      now: new Date("2026-01-06T10:00:00Z"),
      command: {
        commandId: randomUUID(),
        expectedRevision: worker.revision,
        action: "accept",
        itemId: body.commandId,
      },
    }),
  );
  expect((await inbox()).items).toMatchObject([
    {
      status: "approved",
      history: expect.arrayContaining([
        expect.objectContaining({ entryId: targetId }),
        expect.objectContaining({ entryId: result.entryIds[0] }),
      ]),
    },
  ]);
  expect(await (await request(route("queue"))).json()).toEqual({
    items: [],
    finishedDays: [],
  });
});
it("keeps passive reads from extending a management session, but explicit reads do", async () => {
  const old = new Date(Date.now() - 60_000).toISOString();
  await suite.db
    .update(dashboardSessions)
    .set({ lastSeenAt: old })
    .where(eq(dashboardSessions.id, managementId));
  expect((await request("lookups", undefined, managerCookie, true)).status).toBe(200);
  expect(
    (
      await suite.db.select().from(dashboardSessions).where(eq(dashboardSessions.id, managementId))
    )[0]!.lastSeenAt,
  ).toBe(old);
  expect((await request("lookups")).status).toBe(200);
  expect(
    (
      await suite.db.select().from(dashboardSessions).where(eq(dashboardSessions.id, managementId))
    )[0]!.lastSeenAt,
  ).not.toBe(old);
});
it("rejects forged actors, extra scope, worker actions, malformed JSON and suspended managers", async () => {
  const before = await suite.db.select().from(timeEntries);
  for (const extra of [
    { authorizedByPersonId: managerId },
    { override: { personId: managerId, pin: "1234" } },
    { now: "2026-01-06T09:00:00Z" },
    { nodeId: randomUUID() },
  ]) {
    const response = await request("commands", { ...(await proposal()), ...extra });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "management.request_invalid" } });
  }
  for (const path of [
    "lookups?personId=x",
    `${route("queue")}?extra=${"10000000-0000-4000-8000-000000000001"}`,
    `${route("day")}&date=2026-01-06`,
    "commands/not-an-id",
  ]) {
    const response = await request(path);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "management.request_invalid" } });
  }
  const malformed = await app.request("/management-api/attendance/commands", {
    method: "POST",
    headers: { cookie: managerCookie, "content-type": "application/json" },
    body: "{",
  });
  expect(malformed.status).toBe(400);
  await suite.db
    .update(persons)
    .set(withFoldedPersonChanges({ status: "suspended" }))
    .where(eq(persons.id, managerId));
  for (const path of paths) {
    const response = await request(route(path), routeBody(path, await proposal()));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "person.suspended" } });
  }
  expect(await suite.db.select().from(timeEntries)).toEqual(before);
});

it.each(["ended", "expired"] as const)(
  "refuses an %s management session on every attendance route",
  async (kind) => {
    const body = await proposal();
    await suite.db
      .update(dashboardSessions)
      .set(
        kind === "ended"
          ? { endedAt: new Date().toISOString() }
          : { lastSeenAt: "2020-01-01T00:00:00Z" },
      )
      .where(eq(dashboardSessions.id, managementId));
    const before = await suite.db.select().from(timeEntries);
    for (const path of paths) {
      const response = await request(route(path), routeBody(path, body));
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({
        error: {
          code: kind === "ended" ? "management_session.required" : "management_session.expired",
        },
      });
    }
    expect(await suite.db.select().from(timeEntries)).toEqual(before);
  },
);

it("refuses a manager demoted after authentication but before the command write", async () => {
  let reached!: () => void, release!: () => void;
  const read = new Promise<void>((done) => {
    reached = done;
  });
  const proceed = new Promise<void>((done) => {
    release = done;
  });
  const raw = new Request("http://test/management-api/attendance/commands", {
    method: "POST",
    headers: { cookie: managerCookie, "content-type": "application/json" },
    body: JSON.stringify(await proposal()),
  });
  const text = raw.text.bind(raw);
  raw.text = async () => {
    reached();
    await proceed;
    return text();
  };
  const before = await suite.db.select().from(timeEntries);
  const asked = app.request(raw);
  await read;
  try {
    await setBuiltInRoleForTest(suite.db, managerId, "staff");
  } finally {
    release();
  }
  const response = await asked;
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  expect(await suite.db.select().from(timeEntries)).toEqual(before);
});

it("a different permitted manager cannot recover another requester's command receipt", async () => {
  const body = await proposal();
  expect((await request("commands", body)).status).toBe(200);
  await setBuiltInRoleForTest(suite.db, venue.personId, "supervisor");
  const response = await request(`commands/${body.commandId}`, undefined, staffCookie);
  expect(response.status).toBe(200);
  expect(await response.json()).toBeNull();
});

it("delivers paid totals through every attendance read route", async () => {
  await suite.db.insert(convenioConfig).values({
    breakThresholdMinutes: 300,
    splitMinSegmentMinutes: 180,
    splitMaxSegmentMinutes: 300,
    splitMinGapMinutes: 90,
    continuousPaidBreakMinutes: 20,
  });
  const backend = new WorkforceBackend();
  for (const [kind, at] of [
    ["clockIn", "09:00"],
    ["breakStart", "12:00"],
    ["breakEnd", "12:20"],
    ["clockOut", "15:40"],
  ] as const)
    await withTransaction(suite.db, (tx) =>
      backend[kind](tx, {
        nodeId: venue.cfg.nodeId,
        personId: venue.personId,
        at: `2026-01-06T${at}:00Z`,
        offsetMinutes: 0,
        origin: jobOrigin("dashboard"),
      }),
    );
  const paid = new Hono();
  mountManagementAttendanceApi(
    paid,
    {
      db: suite.db,
      cfg: venue.cfg,
      now: () => new Date("2026-01-07T09:00:00Z"),
      exporter: WORKFORCE_ES_RECORD_EXPORT,
    },
    () => {},
  );
  for (const [path, cookie] of [
    [`/management-api/me/attendance/day?date=2026-01-06`, staffCookie],
    [`/management-api/attendance/day?personId=${venue.personId}&date=2026-01-06`, managerCookie],
  ] as const) {
    const response = await paid.request(path, { headers: { cookie } });
    expect(response.status).toBe(200);
    expect((await response.json()).record.sessions[0]).toMatchObject({
      workedMinutes: 400,
      breakMinutes: 20,
    });
  }
  for (const [path, cookie] of [
    ["/management-api/me/attendance/hours?kind=month&date=2026-01-06", staffCookie],
    ["/management-api/attendance/hours?kind=pay-period&date=2026-01-06", managerCookie],
  ] as const) {
    const response = await paid.request(path, { headers: { cookie } });
    expect(response.status).toBe(200);
    const value = await response.json();
    const hours = value.people
      ? value.people.find((p: { personId: string }) => p.personId === venue.personId).hours
      : value;
    expect(hours.days.find((d: { date: string }) => d.date === "2026-01-06").workedMinutes).toBe(
      400,
    );
  }
});

it("offers self-approval to a Manager holding workforce.self_approve", async () => {
  await setBuiltInRoleForTest(suite.db, managerId, "manager");
  suite.db.run(
    sql`update roles set permissions = json_insert(permissions, '$[#]', 'workforce.self_approve') where built_in_key = 'manager'`,
  );
  const response = await request("lookups");
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    viewer: { personId: managerId, canSelfApprove: true },
  });
});

it("refuses a manager's own day until their role grants self-approval", async () => {
  await setBuiltInRoleForTest(suite.db, managerId, "manager");
  await withTransaction(suite.db, async (tx) => {
    const backend = new WorkforceBackend();
    const common = {
      ...venue.cfg,
      personId: managerId,
      offsetMinutes: 60,
      origin: jobOrigin("dashboard"),
    };
    await backend.clockIn(tx, { ...common, at: "2026-01-05T10:00:00Z" });
    await backend.clockOut(tx, { ...common, at: "2026-01-05T15:00:00Z" });
  });
  const { approval } = await (await request(`day?personId=${managerId}&date=2026-01-05`)).json();
  const days = [{ personId: managerId, date: "2026-01-05", digest: approval.digest as string }];
  const refused = await request("approve-days", { days });
  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({ error: { code: "attendance.not_permitted" } });
  expect(
    await suite.db.select().from(timeEntries).where(eq(timeEntries.entryKind, "day_approval")),
  ).toEqual([]);

  suite.db.run(
    sql`update roles set permissions = json_insert(permissions, '$[#]', 'workforce.self_approve') where built_in_key = 'manager'`,
  );
  expect((await request("approve-days", { days })).status).toBe(204);
  expect(
    await suite.db.select().from(timeEntries).where(eq(timeEntries.entryKind, "day_approval")),
  ).toMatchObject([{ personId: managerId, recordedByPersonId: managerId, selfApproved: true }]);
});
