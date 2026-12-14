import { setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import {
  deviceProfiles,
  devices,
  persons,
  readVenueClock,
  withTransaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { tillSessions } from "@waitron/identity";
import { businessDayBounds, jobOrigin, PERSON_HEADER } from "@waitron/shared";
import {
  WorkforceBackend,
  readStaffActivityFacts,
  rosterVersions,
  shifts,
  staffActivity,
} from "@waitron/workforce";

import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { mountTillApi } from "./till-api.js";
import { type TillApiDeps } from "./till-api-deps.js";
import { recordAttendanceFact, type AttendanceRecorder } from "./attendance-capture.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { setupPartyVenue, OPERATOR, type PartyVenue } from "./testing/party-venue.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const backend = new WorkforceBackend();
let v: PartyVenue, cookie: string, profileId: string, deviceId: string;

beforeEach(async () => {
  v = await setupPartyVenue(suite.db);
  await suite.db
    .update(persons)
    .set(withFoldedPersonChanges({ displayName: "Worker", pinHash: fixturePinHash("1234") }))
    .where(eq(persons.id, OPERATOR));
  await setBuiltInRoleForTest(suite.db, OPERATOR, "admin");
  const [device] = await suite.db
    .select()
    .from(devices)
    .where(eq(devices.id, v.cfg.origin.deviceId));
  profileId = device!.deviceProfileId;
  await allowClockIn(true);
  const enrolled = await enrolDeviceForTest(suite.db, v.cfg, {
    name: "Sign-in till",
    profileId,
  });
  deviceId = enrolled.deviceId;
  cookie = `${DEVICE_COOKIE}=${deviceId}.${enrolled.token}`;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-14T12:00:00.987Z"));
});
afterEach(() => vi.useRealTimers());

async function allowClockIn(allowed: boolean) {
  const [profile] = await suite.db
    .select({ capabilities: deviceProfiles.capabilities })
    .from(deviceProfiles)
    .where(eq(deviceProfiles.id, profileId));
  const others = (profile!.capabilities as string[]).filter((flag) => flag !== "clock-in");
  await suite.db
    .update(deviceProfiles)
    .set({ capabilities: allowed ? [...others, "clock-in"] : others })
    .where(eq(deviceProfiles.id, profileId));
}

function app(recorder: AttendanceRecorder | null = recordAttendanceFact) {
  const app = new Hono();
  const deps: TillApiDeps = {
    admission: testTradingAdmission(),
    db: suite.db,
    backend: v.backend,
    clock: v.clock,
    cfg: v.cfg,
    secureCookies: false,
    venueLocale: "es",
    workforceEnabled: recorder !== null,
    attendance: recorder ?? undefined,
  };
  mountTillApi(app, deps, () => {});
  return app;
}

async function signIn(api: Hono, route = "/api/session") {
  const opened = await api.request(route, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ personId: OPERATOR, pin: "1234" }),
  });
  expect(opened.status).toBe(200);
  return `${cookie}; ${opened.headers.get("set-cookie")!.split(";")[0]!}`;
}

function tillUse(api: Hono, headers: Record<string, string>) {
  return api.request("/api/session/till-use", { method: "POST", headers });
}

type Step = "clockIn" | "clockOut" | "breakStart";
async function clock(...steps: [Step, string][]) {
  for (const [step, at] of steps) {
    await withTransaction(suite.db, (tx) =>
      backend[step](tx, {
        personId: OPERATOR,
        nodeId: v.cfg.nodeId,
        at,
        offsetMinutes: 120,
        origin: jobOrigin("dashboard"),
      }),
    );
  }
}

const activity = () =>
  suite.db
    .select({
      personId: staffActivity.personId,
      firstAt: staffActivity.firstAt,
      lastAt: staffActivity.lastAt,
    })
    .from(staffActivity);

describe("PIN sign-in as till use", () => {
  it("records nothing for a person clocked out with no clock-in today on a till that offers clocking in", async () => {
    await signIn(app());
    expect(await activity()).toEqual([]);
  });

  it("records the sign-in for the same person on a till whose profile does not offer clocking in", async () => {
    await allowClockIn(false);
    await signIn(app());
    expect(await activity()).toEqual([
      {
        personId: OPERATOR,
        firstAt: "2026-10-14T12:00:00.000Z",
        lastAt: "2026-10-14T12:00:00.000Z",
      },
    ]);
  });

  it.each<[string, [Step, string][]]>([
    [
      "clocked out after an earlier clock-in today",
      [
        ["clockIn", "2026-10-14T08:00:00.000Z"],
        ["clockOut", "2026-10-14T10:00:00.000Z"],
      ],
    ],
    ["working", [["clockIn", "2026-10-14T08:00:00.000Z"]]],
    [
      "on a break",
      [
        ["clockIn", "2026-10-14T08:00:00.000Z"],
        ["breakStart", "2026-10-14T11:00:00.000Z"],
      ],
    ],
  ])("records the sign-in for a person %s", async (_, steps) => {
    await clock(...steps);
    await signIn(app());
    expect((await activity()).map((row) => [row.personId, row.lastAt])).toEqual([
      [OPERATOR, "2026-10-14T12:00:00.000Z"],
    ]);
  });
});

describe("the PIN login reply's tillUseDeferred", () => {
  async function reply(api: Hono, route = "/api/session") {
    const opened = await api.request(route, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ personId: OPERATOR, pin: "1234" }),
    });
    expect(opened.status).toBe(200);
    return ((await opened.json()) as { tillUseDeferred?: unknown }).tillUseDeferred;
  }

  it("is true when the login held the till-use record back", async () => {
    expect(await reply(app())).toBe(true);
    expect(await activity()).toEqual([]);
  });

  it("is absent when the login recorded the sign-in", async () => {
    await clock(["clockIn", "2026-10-14T08:00:00.000Z"]);
    expect(await reply(app())).toBeUndefined();
    expect(await activity()).toHaveLength(1);
  });

  it("is absent for a login half a second before the business day ends after a completed shift that day, and true just after it", async () => {
    const day = await withTransaction(suite.db, async (tx) =>
      businessDayBounds(await readVenueClock(tx), "2026-10-14"),
    );
    const start = Date.parse(day.startAt);
    const end = Date.parse(day.endAt);
    await clock(
      ["clockIn", new Date(start + 3_600_000).toISOString()],
      ["clockOut", new Date(start + 7_200_000).toISOString()],
    );
    vi.setSystemTime(new Date(end - 500));
    expect(await reply(app())).toBeUndefined();
    expect(await activity()).toHaveLength(1);
    vi.setSystemTime(new Date(end + 500));
    expect(await reply(app())).toBe(true);
    expect(await activity()).toHaveLength(1);
  });

  it("is absent on a till whose profile does not offer clocking in", async () => {
    await allowClockIn(false);
    expect(await reply(app())).toBeUndefined();
  });

  it("is absent for a visit and with workforce off", async () => {
    expect(await reply(app(), "/api/session/visit")).toBeUndefined();
    expect(await reply(app(null))).toBeUndefined();
  });
});

describe("POST /api/session/till-use", () => {
  it("records the session's stored opening time, and a second call changes nothing", async () => {
    const api = app();
    const headers = { cookie: await signIn(api), [PERSON_HEADER]: OPERATOR };
    const [stored] = await suite.db
      .select({ openedAt: tillSessions.openedAt })
      .from(tillSessions)
      .where(eq(tillSessions.deviceId, deviceId));
    expect(await activity()).toEqual([]);
    vi.setSystemTime(new Date("2026-10-14T12:30:00.000Z"));
    expect((await tillUse(api, headers)).status).toBe(204);
    const recorded = await activity();
    expect(recorded).toEqual([
      {
        personId: OPERATOR,
        firstAt: "2026-10-14T12:00:00.000Z",
        lastAt: "2026-10-14T12:00:00.000Z",
      },
    ]);
    expect(stored!.openedAt).toBe("2026-10-14T12:00:00.987Z");
    vi.setSystemTime(new Date("2026-10-14T12:45:00.000Z"));
    expect((await tillUse(api, headers)).status).toBe(204);
    expect(await suite.db.select().from(staffActivity)).toHaveLength(1);
    expect(await activity()).toEqual(recorded);
  });

  it("records a sign-in once when a rota published between two calls puts its time in a shift", async () => {
    const api = app();
    const headers = { cookie: await signIn(api), [PERSON_HEADER]: OPERATOR };
    expect((await tillUse(api, headers)).status).toBe(204);
    const recorded = await activity();
    const [week] = await suite.db
      .insert(rosterVersions)
      .values({
        periodStart: "2026-10-12",
        periodEnd: "2026-10-18",
        status: "published",
        publishedAt: "2026-10-14T12:10:00.000Z",
      })
      .returning({ id: rosterVersions.id });
    await suite.db.insert(shifts).values({
      personId: OPERATOR,
      startsAt: "2026-10-14T11:00:00Z",
      startsOffsetMinutes: 120,
      endsAt: "2026-10-14T15:00:00Z",
      endsOffsetMinutes: 120,
      rosterVersionId: week!.id,
    });
    expect((await tillUse(api, headers)).status).toBe(204);
    expect(await suite.db.select().from(staffActivity)).toHaveLength(1);
    expect(await activity()).toEqual(recorded);
    const evidence = await withTransaction(suite.db, async (tx) => {
      const bounds = businessDayBounds(await readVenueClock(tx), "2026-10-14");
      return readStaffActivityFacts(tx, { businessDay: "2026-10-14", ...bounds });
    });
    expect(evidence.map((fact) => [fact.personId, fact.at])).toEqual([
      [OPERATOR, "2026-10-14T12:00:00.000Z"],
    ]);
  });

  it.each([
    ["the day before", "2026-10-13", 1],
    ["three days before", "2026-10-11", 2],
  ])(
    "a recorded span filed under %s (%s) that covers the sign-in leaves %i row(s)",
    async (_, businessDay, rows) => {
      const api = app();
      const headers = { cookie: await signIn(api), [PERSON_HEADER]: OPERATOR };
      await suite.db.insert(staffActivity).values({
        personId: OPERATOR,
        businessDay,
        shiftKey: `rota:covering:${businessDay}`,
        firstAt: "2026-10-13T20:00:00.000Z",
        lastAt: "2026-10-14T13:00:00.000Z",
      });
      expect((await tillUse(api, headers)).status).toBe(204);
      expect(await suite.db.select().from(staffActivity)).toHaveLength(rows);
    },
  );

  it("refuses a visit session as POST /api/session/visit/activity refuses a till session", async () => {
    const api = app();
    const headers = { cookie: await signIn(api, "/api/session/visit"), [PERSON_HEADER]: OPERATOR };
    const used = await tillUse(api, headers);
    expect([used.status, ((await used.json()) as { error: { code: string } }).error.code]).toEqual([
      401,
      "session.required",
    ]);
    expect(await activity()).toEqual([]);
  });

  it("records nothing with workforce off", async () => {
    const api = app(null);
    const headers = { cookie: await signIn(api), [PERSON_HEADER]: OPERATOR };
    expect((await tillUse(api, headers)).status).toBe(204);
    expect(await activity()).toEqual([]);
  });

  it("refuses an unauthenticated call, an ended session and a mismatched person as PUT /api/session/phone does", async () => {
    const api = app();
    const sessionCookie = await signIn(api);
    const refusal = async (headers: Record<string, string>) => {
      const used = await tillUse(api, headers);
      const phone = await api.request("/api/session/phone", {
        method: "PUT",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ telephone: null }),
      });
      const { error } = (await used.json()) as { error: { code: string } };
      expect([used.status, error.code]).toEqual([
        phone.status,
        ((await phone.json()) as { error: { code: string } }).error.code,
      ]);
      return [used.status, error.code];
    };
    expect(await refusal({ cookie })).toEqual([401, "session.required"]);
    expect(await refusal({ cookie: sessionCookie, [PERSON_HEADER]: crypto.randomUUID() })).toEqual([
      409,
      "session.person_not_signed_in",
    ]);
    await suite.db
      .update(tillSessions)
      .set({ endedAt: "2026-10-14T12:10:00.000Z" })
      .where(eq(tillSessions.deviceId, deviceId));
    expect(await refusal({ cookie: sessionCookie, [PERSON_HEADER]: OPERATOR })).toEqual([
      401,
      "session.required",
    ]);
    expect(await activity()).toEqual([]);
  });
});
