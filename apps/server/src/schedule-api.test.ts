import { seedPersons } from "@waitron/identity/test/person-rows.js";
import type { Transaction } from "@waitron/db";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CORE_MIGRATIONS, readVenueClock, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import {
  WORKFORCE_MIGRATIONS,
  absences,
  shiftSwaps,
  shifts,
  rosterVersions,
  type ShiftSwapStatus,
  readManagerHours,
  setBreakRule,
} from "@waitron/workforce";
import type { Logger } from "./logger.js";
import { mountScheduleApi } from "./schedule-api.js";
import { createDiskFullState, type DiskFullState } from "./disk-full-state.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import { SESSION_COOKIE } from "./till-session.js";
import { seedSessionDevice } from "./testing/session-device.js";
import "./errors.js";

// The schedule routes: mechanics, the request-shape 400s, the not-logged-in 401, and the property
// that the requester is the SESSION's personId, never the body's.

const noopLog: Logger = () => {};
let deviceId: string;
let deviceCookie: string;
let me: string;
let colleague: string;

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
  timeoutMs: 60_000,
  setup: async (db) => {
    await seedVenue(db, {
      name: "Counter",
      invoiceLocales: ["es-ES"],
    });
    deviceId = await seedSessionDevice(db);
    deviceCookie = await deviceCookieForTest(db, deviceId);
    const [meRow] = await seedPersons(db, {
      displayName: "Me",
      email: "me@example.org",
      pinHash: hashPin("1111"),
      role: "staff",
    });
    me = meRow!.id;
    const [colRow] = await seedPersons(db, {
      displayName: "Colleague",
      email: "colleague@example.org",
      pinHash: hashPin("2222"),
      role: "staff",
    });
    colleague = colRow!.id;
  },
});

function mountApp(
  describeShifts?: (tx: Transaction, ids: readonly string[]) => Promise<Map<string, string>>,
): Hono {
  const app = new Hono();
  mountScheduleApi(app, { db: suite.db, describeShifts }, noopLog);
  return app;
}

/** Open a real shift session for `personId` through `loginWithPin` and return its cookie header. */
async function cookieFor(personId: string, pin: string): Promise<string> {
  const session = await withTransaction(suite.db, async (tx) => {
    return loginWithPin(tx, { deviceId, personId, pin });
  });
  return `${SESSION_COOKIE}=${session.token}; ${deviceCookie}`;
}

async function send(
  app: Hono,
  method: string,
  path: string,
  opts: { body?: unknown; cookie?: string | null } = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.cookie != null) headers["cookie"] = opts.cookie;
  return app.request(path, {
    method,
    headers,
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  });
}

async function insertShift(personId: string, startsAt: string, endsAt: string): Promise<string> {
  const { rows: versions } = await suite.db.execute<{ id: string }>(sql`
    select id from roster_versions where period_start='2026-01-01' and period_end='2026-12-31' and status='published'`);
  let rosterVersionId = versions[0]?.id;
  if (rosterVersionId === undefined) {
    const [version] = await suite.db
      .insert(rosterVersions)
      .values({
        periodStart: "2026-01-01",
        periodEnd: "2026-12-31",
        status: "published",
        publishedAt: "2026-01-01T00:00:00Z",
      })
      .returning({ id: rosterVersions.id });
    rosterVersionId = version!.id;
  }
  const [row] = await suite.db
    .insert(shifts)
    .values({
      personId,
      startsAt,
      startsOffsetMinutes: 0,
      endsAt,
      endsOffsetMinutes: 0,
      rosterVersionId,
    })
    .returning({ id: shifts.id });
  return row!.id;
}

async function insertSwap(params: {
  requestedBy: string;
  fromShiftId: string;
  toPerson: string;
  status?: ShiftSwapStatus;
}): Promise<string> {
  const [row] = await suite.db
    .insert(shiftSwaps)
    .values({
      requestedByPersonId: params.requestedBy,
      fromShiftId: params.fromShiftId,
      toPersonId: params.toPerson,
      status: params.status ?? "requested",
    })
    .returning({ id: shiftSwaps.id });
  return row!.id;
}

async function swapCount(): Promise<number> {
  return (await suite.db.execute<{ n: number }>(sql`select count(*) as n from shift_swaps`))
    .rows[0]!.n;
}

async function insertAbsence(personId: string, startsOn: string, endsOn: string): Promise<string> {
  const [row] = await suite.db
    .insert(absences)
    .values({ personId, kind: "holiday", startsOn, endsOn })
    .returning({ id: absences.id });
  return row!.id;
}

describe("mountScheduleApi — shifts", () => {
  it("counts the walk's December without unpaid breaks, as the manager's page does", async () => {
    const [person] = await seedPersons(suite.db, {
      displayName: "December",
      pinHash: hashPin("3333"),
      role: "staff",
    });
    const personId = person!.id;
    for (let day = 1; day <= 21; day++) {
      const date = `2026-12-${String(day).padStart(2, "0")}`;
      await insertShift(
        personId,
        `${date}T09:00:00Z`,
        `${date}T${day === 21 ? "09:39" : "17:15"}:00Z`,
      );
    }
    await withTransaction(suite.db, (tx) =>
      setBreakRule(tx, { minutes: 15, overMinutes: 360, counts: false }),
    );
    const res = await send(
      mountApp(),
      "GET",
      "/api/schedule/shifts?from=2026-12-01&to=2027-01-01",
      {
        cookie: await cookieFor(personId, "3333"),
      },
    );
    expect(res.status).toBe(200);
    const rows = (await res.json()) as { plannedMinutes: number }[];
    expect(rows.map((row) => row.plannedMinutes)).toEqual([...Array<number>(20).fill(480), 39]);
    const { people } = await withTransaction(suite.db, async (tx) =>
      readManagerHours(tx, {
        selection: { kind: "month", date: "2026-12-01" },
        clock: await readVenueClock(tx),
        now: new Date("2027-01-02T12:00:00Z"),
      }),
    );
    const { days } = people.find((row) => row.personId === personId)!.hours;
    const sum = (minutes: number[]) => minutes.reduce((total, n) => total + n, 0);
    expect(sum(rows.map((row) => row.plannedMinutes))).toBe(160 * 60 + 39);
    expect(sum(days.map((day) => day.comparison?.plannedMinutes ?? 0))).toBe(160 * 60 + 39);
  });

  it("returns a module's description for an owned shift and null for an undescribed one", async () => {
    const described = await insertShift(me, "2026-10-05T09:00:00Z", "2026-10-05T17:00:00Z");
    const fallback = await insertShift(me, "2026-10-06T09:00:00Z", "2026-10-06T17:00:00Z");
    await insertShift(colleague, "2026-10-05T09:00:00Z", "2026-10-05T17:00:00Z");
    const app = mountApp(async (tx, ids) => {
      expect(tx).toBeDefined();
      expect(ids).toEqual([described, fallback]);
      return new Map([[described, "Kitchen · Sous chef"]]);
    });
    const res = await send(app, "GET", "/api/schedule/shifts?from=2026-10-05&to=2026-10-12", {
      cookie: await cookieFor(me, "1111"),
    });
    expect(res.status).toBe(200);
    expect(
      ((await res.json()) as { id: string; description: string | null }[]).map((row) => ({
        id: row.id,
        description: row.description,
      })),
    ).toEqual([
      { id: described, description: "Kitchen · Sous chef" },
      { id: fallback, description: null },
    ]);
    const noModule = await send(
      mountApp(),
      "GET",
      "/api/schedule/shifts?from=2026-10-05&to=2026-10-12",
      { cookie: await cookieFor(me, "1111") },
    );
    expect(
      ((await noModule.json()) as { description: string }[]).map((row) => row.description),
    ).toEqual([null, null]);
  });

  it("keeps draft and superseded shifts out of the person's schedule", async () => {
    const visible = await insertShift(me, "2026-09-07T09:00:00Z", "2026-09-07T17:00:00Z");
    for (const status of ["draft", "superseded"] as const) {
      const [version] = await suite.db
        .insert(rosterVersions)
        .values({
          periodStart: "2026-09-07",
          periodEnd: "2026-09-13",
          status,
          publishedAt: status === "draft" ? null : "2026-09-01T00:00:00Z",
        })
        .returning({ id: rosterVersions.id });
      const rosterVersionId = version!.id;
      await suite.db.insert(shifts).values({
        personId: me,
        rosterVersionId,
        startsAt: "2026-09-07T10:00:00Z",
        endsAt: "2026-09-07T18:00:00Z",
        startsOffsetMinutes: 0,
        endsOffsetMinutes: 0,
      });
    }
    const res = await send(
      mountApp(),
      "GET",
      "/api/schedule/shifts?from=2026-09-07&to=2026-09-14",
      { cookie: await cookieFor(me, "1111") },
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { id: string }[]).map((row) => row.id)).toEqual([visible]);
  });

  it("GET /api/schedule/shifts returns the logged-in person's shifts in the window", async () => {
    const shiftId = await insertShift(me, "2026-05-04T09:00:00Z", "2026-05-04T17:00:00Z");
    // A colleague's shift in the same window must NOT appear.
    await insertShift(colleague, "2026-05-04T10:00:00Z", "2026-05-04T18:00:00Z");
    const res = await send(
      mountApp(),
      "GET",
      "/api/schedule/shifts?from=2026-05-04&to=2026-05-11",
      {
        cookie: await cookieFor(me, "1111"),
      },
    );
    expect(res.status).toBe(200);
    const rows = (await res.json()) as { id: string }[];
    expect(rows.map((r) => r.id)).toEqual([shiftId]);
  });

  it("401s (session.required) when no session cookie is sent", async () => {
    const res = await send(
      mountApp(),
      "GET",
      "/api/schedule/shifts?from=2026-05-04&to=2026-05-11",
      {
        cookie: null,
      },
    );
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "session.required" },
    });
  });

  it("400s a malformed `from` (management.request_invalid, never a 500)", async () => {
    const res = await send(mountApp(), "GET", "/api/schedule/shifts?from=nope&to=2026-05-11", {
      cookie: await cookieFor(me, "1111"),
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });
});

describe("mountScheduleApi — swaps", () => {
  beforeEach(() => {
    vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
    return () => {
      vi.useRealTimers();
    };
  });

  it("takes an explicit Anybody request and lets only the signed-in colleague withdraw their offer", async () => {
    const app = mountApp(async (_, ids) => new Map(ids.map((id) => [id, "Terrace"])));
    const url = "/api/schedule/swaps";
    const fromShiftId = await insertShift(me, "2026-05-10T09:00:00Z", "2026-05-10T17:00:00Z");
    const cookie = await cookieFor(me, "1111");
    const body = { fromShiftId, toShiftId: null };
    expect((await send(app, "POST", url, { cookie, body })).status).toBe(400);
    const ask = await send(app, "POST", url, { cookie, body: { ...body, toPersonId: null } });
    expect(ask.status).toBe(201);
    const { swapId } = (await ask.json()) as { swapId: string };
    const other = await cookieFor(colleague, "2222");
    const offer = await send(app, "POST", `${url}/${swapId}/offer`, {
      cookie: other,
      body: { personId: me, toShiftId: null },
    });
    expect(offer.status).toBe(201);
    const { swapId: reply } = (await offer.json()) as { swapId: string };
    expect(
      await suite.db.all(
        sql`select subject_id, person_id, not_after from outgoing_mail where kind='shift_swap' and subject_id in (${swapId}, ${reply}) order by seq`,
      ),
    ).toEqual([
      { subject_id: swapId, person_id: colleague, not_after: "2026-01-08T10:00:00.000Z" },
      { subject_id: reply, person_id: me, not_after: "2026-01-08T10:00:00.000Z" },
    ]);
    const mine = await send(app, "GET", url, { cookie: other });
    expect(await mine.json()).toContainEqual(
      expect.objectContaining({
        id: swapId,
        myOffer: expect.objectContaining({
          id: reply,
          fromShift: expect.objectContaining({ description: "Terrace" }),
        }),
      }),
    );
    const withdraw = `${url}/${reply}/withdraw`;
    expect(
      (await send(app, "POST", withdraw, { cookie: await cookieFor(me, "1111") })).status,
    ).toBe(403);
    expect(
      (await send(app, "POST", withdraw, { cookie: await cookieFor(colleague, "2222") })).status,
    ).toBe(204);
    const list = await send(app, "GET", url, { cookie: await cookieFor(me, "1111") });
    expect(await list.json()).toContainEqual(expect.objectContaining({ id: swapId, offers: [] }));
  });

  it("refuses a swap at the offered shift's start", async () => {
    const start = "2026-05-07T09:00:00Z";
    vi.setSystemTime(new Date(start));
    const fromShiftId = await insertShift(colleague, start, "2026-05-07T17:00:00Z");
    const swapId = await insertSwap({ requestedBy: colleague, fromShiftId, toPerson: me });
    const res = await send(mountApp(), "POST", `/api/schedule/swaps/${swapId}/accept`, {
      cookie: await cookieFor(me, "1111"),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "swap.started" } });
  });

  it("GET /api/schedule/swaps returns swaps the person is party to, tagged by direction", async () => {
    const myShift = await insertShift(me, "2026-05-05T09:00:00Z", "2026-05-05T17:00:00Z");
    const theirShift = await insertShift(colleague, "2026-05-06T09:00:00Z", "2026-05-06T17:00:00Z");
    const mine = await insertSwap({ requestedBy: me, fromShiftId: myShift, toPerson: colleague });
    const toMe = await insertSwap({
      requestedBy: colleague,
      fromShiftId: theirShift,
      toPerson: me,
    });
    const res = await send(mountApp(), "GET", "/api/schedule/swaps", {
      cookie: await cookieFor(me, "1111"),
    });
    expect(res.status).toBe(200);
    const rows = (await res.json()) as { id: string; direction: string }[];
    const byId = new Map(rows.map((r) => [r.id, r.direction]));
    expect(byId.get(mine)).toBe("requested_by_me");
    expect(byId.get(toMe)).toBe("offered_to_me");
    expect(rows.find((row) => row.id === toMe)).toMatchObject({
      fromShift: { startsAt: "2026-05-06T09:00:00Z" },
      toShift: null,
    });
  });

  it("POST /api/schedule/swaps files a give-away as the SESSION's person (201 { swapId })", async () => {
    const myShift = await insertShift(me, "2026-05-07T09:00:00Z", "2026-05-07T17:00:00Z");
    const res = await send(mountApp(), "POST", "/api/schedule/swaps", {
      cookie: await cookieFor(me, "1111"),
      // A hostile `requestedByPersonId` in the body is IGNORED — identity comes from the session only.
      body: {
        fromShiftId: myShift,
        toPersonId: colleague,
        toShiftId: null,
        requestedByPersonId: colleague,
      },
    });
    expect(res.status).toBe(201);
    const { swapId } = (await res.json()) as { swapId: string };
    const row = await suite.db.execute<{ requested_by_person_id: string; status: string }>(
      sql`select requested_by_person_id, status from shift_swaps where id = ${swapId}`,
    );
    expect(row.rows[0]).toEqual({ requested_by_person_id: me, status: "requested" });
  });

  it("POST /api/schedule/swaps accepts a two-sided offer with a return shift the colleague owns (201)", async () => {
    // The route also handles a non-null `toShiftId` (the two-sided case the UI defers) — the return leg
    // must be owned by the offered person, so seed a shift for the COLLEAGUE and offer it as the return.
    const myShift = await insertShift(me, "2026-05-20T09:00:00Z", "2026-05-20T17:00:00Z");
    const theirShift = await insertShift(colleague, "2026-05-21T09:00:00Z", "2026-05-21T17:00:00Z");
    const res = await send(mountApp(), "POST", "/api/schedule/swaps", {
      cookie: await cookieFor(me, "1111"),
      body: { fromShiftId: myShift, toPersonId: colleague, toShiftId: theirShift },
    });
    expect(res.status).toBe(201);
    const { swapId } = (await res.json()) as { swapId: string };
    const row = await suite.db.execute<{ to_shift_id: string | null }>(
      sql`select to_shift_id from shift_swaps where id = ${swapId}`,
    );
    expect(row.rows[0]!.to_shift_id).toBe(theirShift);
  });

  it("400s a POST /swaps with a literal null JSON body (management.request_invalid, never a 500)", async () => {
    // A null-parsing body degrades to `{}` (via `readJsonBody`) rather than dereferencing null;
    // the required `fromShiftId` is then absent → a clean 400, never a TypeError 500.
    const res = await send(mountApp(), "POST", "/api/schedule/swaps", {
      cookie: await cookieFor(me, "1111"),
      body: null,
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s a POST /swaps with a MALFORMED body (management.request_invalid, never a 500)", async () => {
    // `readJsonBody` coerces a malformed body to `{}` → the same field-screen 400 as the null-body
    // test above. Sent raw, since `send` would JSON.stringify a valid body.
    const res = await mountApp().request("/api/schedule/swaps", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: await cookieFor(me, "1111") },
      body: "{ not json",
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s a give-away to a toPersonId that names no person (management.request_invalid, never a 500)", async () => {
    const myShift = await insertShift(me, "2026-12-07T09:00:00Z", "2026-12-07T17:00:00Z");
    const res = await send(mountApp(), "POST", "/api/schedule/swaps", {
      cookie: await cookieFor(me, "1111"),
      body: { fromShiftId: myShift, toPersonId: crypto.randomUUID(), toShiftId: null },
    });
    const body = (await res.json()) as { error: { code: string; params: unknown } };
    expect([res.status, body.error.code, body.error.params]).toEqual([
      400,
      "management.request_invalid",
      { field: "toPersonId" },
    ]);
  });

  it("400s a non-UUID fromShiftId (management.request_invalid)", async () => {
    const res = await send(mountApp(), "POST", "/api/schedule/swaps", {
      cookie: await cookieFor(me, "1111"),
      body: { fromShiftId: "not-a-uuid", toPersonId: colleague, toShiftId: null },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s (shift.not_found) a fromShiftId that names no shift, and writes no swap", async () => {
    const unknown = crypto.randomUUID();
    const before = await swapCount();
    const res = await send(mountApp(), "POST", "/api/schedule/swaps", {
      cookie: await cookieFor(me, "1111"),
      body: { fromShiftId: unknown, toPersonId: colleague, toShiftId: null },
    });
    const body = (await res.json()) as { error: { code: string; params: unknown } };
    expect([res.status, body.error.code, body.error.params]).toEqual([
      400,
      "shift.not_found",
      { shiftId: unknown },
    ]);
    expect(await swapCount()).toBe(before);
  });

  it("400s (shift.not_found) an own shift offered for a toShiftId that names no shift, and writes no swap", async () => {
    const myShift = await insertShift(me, "2026-12-08T09:00:00Z", "2026-12-08T17:00:00Z");
    const unknown = crypto.randomUUID();
    const before = await swapCount();
    const res = await send(mountApp(), "POST", "/api/schedule/swaps", {
      cookie: await cookieFor(me, "1111"),
      body: { fromShiftId: myShift, toPersonId: colleague, toShiftId: unknown },
    });
    const body = (await res.json()) as { error: { code: string; params: unknown } };
    expect([res.status, body.error.code, body.error.params]).toEqual([
      400,
      "shift.not_found",
      { shiftId: unknown },
    ]);
    expect(await swapCount()).toBe(before);
  });

  it("400s (swap.return_shift_not_owned) a return shift the offered person does not own", async () => {
    const mine = await insertShift(me, "2026-05-08T09:00:00Z", "2026-05-08T17:00:00Z");
    const alsoMine = await insertShift(me, "2026-05-10T09:00:00Z", "2026-05-10T17:00:00Z");
    const before = await swapCount();
    const res = await send(mountApp(), "POST", "/api/schedule/swaps", {
      cookie: await cookieFor(me, "1111"),
      body: { fromShiftId: mine, toPersonId: colleague, toShiftId: alsoMine },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: {
        code: "swap.return_shift_not_owned",
        params: { shiftId: alsoMine, personId: colleague },
      },
    });
    expect(await swapCount()).toBe(before);
  });

  it("403s (swap.not_permitted) offering a from_shift the requester does not own", async () => {
    // A shift owned by the COLLEAGUE, offered by ME — requestSwap refuses it.
    const theirShift = await insertShift(colleague, "2026-05-08T09:00:00Z", "2026-05-08T17:00:00Z");
    const res = await send(mountApp(), "POST", "/api/schedule/swaps", {
      cookie: await cookieFor(me, "1111"),
      body: { fromShiftId: theirShift, toPersonId: colleague, toShiftId: null },
    });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "swap.not_permitted" },
    });
  });

  it("POST /api/schedule/swaps/:swapId/accept accepts a swap offered to me (204)", async () => {
    const theirShift = await insertShift(colleague, "2026-05-09T09:00:00Z", "2026-05-09T17:00:00Z");
    const swapId = await insertSwap({
      requestedBy: colleague,
      fromShiftId: theirShift,
      toPerson: me,
    });
    const res = await send(mountApp(), "POST", `/api/schedule/swaps/${swapId}/accept`, {
      cookie: await cookieFor(me, "1111"),
    });
    expect(res.status).toBe(204);
    const row = await suite.db.execute<{ status: string }>(
      sql`select status from shift_swaps where id = ${swapId}`,
    );
    expect(row.rows[0]!.status).toBe("accepted");
  });

  it("409s when accepting an offer from a week being changed", async () => {
    const fromShiftId = await insertShift(
      colleague,
      "2026-05-09T09:00:00Z",
      "2026-05-09T17:00:00Z",
    );
    const swapId = await insertSwap({ requestedBy: colleague, fromShiftId, toPerson: me });
    await suite.db.insert(rosterVersions).values({
      periodStart: "2026-01-01",
      periodEnd: "2026-12-31",
    });
    const app = mountApp(async () => new Map([[fromShiftId, "Draft kitchen"]]));
    const cookie = await cookieFor(me, "1111");
    const rows = await send(app, "GET", "/api/schedule/swaps", { cookie });
    expect(await rows.json()).toContainEqual(
      expect.objectContaining({
        id: swapId,
        paused: true,
        fromShift: expect.not.objectContaining({ description: "Draft kitchen" }),
      }),
    );
    const res = await send(app, "POST", `/api/schedule/swaps/${swapId}/accept`, { cookie });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "swap.shift_unavailable" } });
  });

  it("403s (swap.not_permitted) accepting a swap offered to SOMEONE ELSE", async () => {
    const myShift = await insertShift(me, "2026-05-10T09:00:00Z", "2026-05-10T17:00:00Z");
    // Offered to the colleague, not me — I may not accept it.
    const swapId = await insertSwap({ requestedBy: me, fromShiftId: myShift, toPerson: colleague });
    const res = await send(mountApp(), "POST", `/api/schedule/swaps/${swapId}/accept`, {
      cookie: await cookieFor(me, "1111"),
    });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "swap.not_permitted" },
    });
  });

  it("409s (swap.not_acceptable) accepting a swap that is no longer requested", async () => {
    const theirShift = await insertShift(colleague, "2026-05-11T09:00:00Z", "2026-05-11T17:00:00Z");
    const swapId = await insertSwap({
      requestedBy: colleague,
      fromShiftId: theirShift,
      toPerson: me,
      status: "accepted",
    });
    const res = await send(mountApp(), "POST", `/api/schedule/swaps/${swapId}/accept`, {
      cookie: await cookieFor(me, "1111"),
    });
    expect(res.status).toBe(409);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "swap.not_acceptable" },
    });
  });

  it("404s (swap.not_found) accepting a swap that does not exist", async () => {
    const res = await send(
      mountApp(),
      "POST",
      "/api/schedule/swaps/00000000-0000-0000-0000-000000000000/accept",
      { cookie: await cookieFor(me, "1111") },
    );
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "swap.not_found" },
    });
  });

  it("400s a non-UUID :swapId on accept (shared.invalid_id, never a 500)", async () => {
    const res = await send(mountApp(), "POST", "/api/schedule/swaps/not-a-uuid/accept", {
      cookie: await cookieFor(me, "1111"),
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "shared.invalid_id" },
    });
  });
});

describe("mountScheduleApi — absences", () => {
  it("GET /api/schedule/absences returns the person's absences (all statuses)", async () => {
    const absenceId = await insertAbsence(me, "2026-06-01", "2026-06-03");
    await insertAbsence(colleague, "2026-06-01", "2026-06-02"); // not mine
    const res = await send(mountApp(), "GET", "/api/schedule/absences", {
      cookie: await cookieFor(me, "1111"),
    });
    expect(res.status).toBe(200);
    const rows = (await res.json()) as { id: string }[];
    expect(rows.map((r) => r.id)).toContain(absenceId);
    expect(rows.every((r) => r.id !== undefined)).toBe(true);
  });

  it("POST /api/schedule/absences files an absence as the SESSION's person (201 { absenceId })", async () => {
    const res = await send(mountApp(), "POST", "/api/schedule/absences", {
      cookie: await cookieFor(me, "1111"),
      body: {
        kind: "holiday",
        startsOn: "2026-07-01",
        endsOn: "2026-07-05",
        note: "Holiday",
        personId: colleague,
      },
    });
    expect(res.status).toBe(201);
    const { absenceId } = (await res.json()) as { absenceId: string };
    const row = await suite.db.execute<{ person_id: string; status: string; note: string | null }>(
      sql`select person_id, status, note from absences where id = ${absenceId}`,
    );
    expect(row.rows[0]).toEqual({ person_id: me, status: "requested", note: "Holiday" });
  });

  it("409s (absence.overlaps) an absence overlapping an existing one for the same person", async () => {
    await insertAbsence(me, "2026-08-10", "2026-08-15");
    const res = await send(mountApp(), "POST", "/api/schedule/absences", {
      cookie: await cookieFor(me, "1111"),
      body: { kind: "leave", startsOn: "2026-08-12", endsOn: "2026-08-18", note: null },
    });
    expect(res.status).toBe(409);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "absence.overlaps" },
    });
  });

  it("400s a POST /absences with a literal null JSON body (management.request_invalid, never a 500)", async () => {
    // Same `?? {}` degrade-to-empty guard as POST /swaps: the required `kind` is then absent → 400.
    const res = await send(mountApp(), "POST", "/api/schedule/absences", {
      cookie: await cookieFor(me, "1111"),
      body: null,
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s an unknown absence kind (management.request_invalid, never an enum 500)", async () => {
    const res = await send(mountApp(), "POST", "/api/schedule/absences", {
      cookie: await cookieFor(me, "1111"),
      body: { kind: "sabbatical", startsOn: "2026-09-01", endsOn: "2026-09-02", note: null },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s a non-string note (management.request_invalid — nullable, but not a number)", async () => {
    // `note` is a nullable STRING; a number is neither, so requireNullableString refuses it before the
    // insert. (null and a string are both accepted; this pins the reject branch.)
    const res = await send(mountApp(), "POST", "/api/schedule/absences", {
      cookie: await cookieFor(me, "1111"),
      body: { kind: "holiday", startsOn: "2026-10-01", endsOn: "2026-10-02", note: 42 },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s a malformed startsOn (management.request_invalid, never a 22008 500)", async () => {
    const res = await send(mountApp(), "POST", "/api/schedule/absences", {
      cookie: await cookieFor(me, "1111"),
      body: { kind: "holiday", startsOn: "2026-02-30", endsOn: "2026-03-02", note: null },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s an INVERTED date range (absence.invalid), not the range check's 500", async () => {
    // The CROSS-field case the impossible-day test above does not reach: startsOn (10 May) and endsOn
    // (1 May) are each a real calendar day, so requirePeriod passes BOTH in isolation — only the PAIR
    // is malformed. createAbsence's ordering guard turns this into a structured 400 `absence.invalid`
    // rather than a check-constraint failure.
    const res = await send(mountApp(), "POST", "/api/schedule/absences", {
      cookie: await cookieFor(me, "1111"),
      body: { kind: "holiday", startsOn: "2026-05-10", endsOn: "2026-05-01", note: null },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "absence.invalid" },
    });
  });
});

describe("while a save refused for a full disk stands", () => {
  const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

  function diskState(): DiskFullState {
    return createDiskFullState({
      dir: "/unused",
      now: () => new Date(),
      log: noopLog,
      statfs: () => Promise.resolve({ bavail: 0, frsize: 1 }),
    });
  }

  function notedState(): DiskFullState {
    const disk = diskState();
    disk.noteRefused();
    return disk;
  }

  /** Each `/api/` write route sent with no cookie and `{}`, with what it answered. */
  async function sweep(
    disk: DiskFullState,
  ): Promise<{ key: string; status: number; code: string }[]> {
    const app = new Hono();
    mountScheduleApi(app, { db: suite.db, disk }, noopLog);
    const keys = new Map<string, { method: string; path: string }>();
    for (const { method, path } of app.routes) {
      if (WRITE_METHODS.has(method) && path.startsWith("/api/"))
        keys.set(`${method} ${path}`, { method, path });
    }
    const fixed = "00000000-0000-4000-8000-000000000001";
    const answers: { key: string; status: number; code: string }[] = [];
    for (const [key, { method, path }] of keys) {
      const res = await send(app, method, path.replace(/:[^/]+/g, fixed), { body: {} });
      const json = (await res.json()) as { error?: { code: string } };
      answers.push({ key, status: res.status, code: json.error?.code ?? "" });
    }
    return answers;
  }

  it("refuses every schedule request", async () => {
    const answers = await sweep(notedState());
    expect(answers.length).toBeGreaterThan(0);
    expect(answers.filter((a) => a.status !== 507 || a.code !== "storage.disk_full")).toEqual([]);
  });

  it("refuses none of them while nothing is noted", async () => {
    const answers = await sweep(diskState());
    expect(answers.filter((a) => a.status === 507)).toEqual([]);
    expect(answers.every((a) => a.code === "session.required")).toBe(true);
  });
});
