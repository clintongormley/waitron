import { sealText } from "@waitron/credentials";
import { fixturePinHash, fixturePasswordHash } from "./testing/known-secret-hashes.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateSync } from "otplib";
import {
  CORE_MIGRATIONS,
  personRoles,
  roles,
  readVenueClock,
  withTransaction,
  writeNodeMembership,
  withFoldedPersonChanges,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue } from "@waitron/db/testing/seed.js";
import {
  loginManagerById,
  registerModulePermissions,
  startManagementSession,
  hashSessionToken,
  persons,
  verifyPin,
  verifyPassword,
  webauthnCredentials,
} from "@waitron/identity";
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
import { AppError, SUPPORTED_LOCALES } from "@waitron/shared";
import { IDLE_TIMEOUT_MS } from "@waitron/identity";
import type { Logger } from "./logger.js";
import { mountMeApi, type MeApiDeps } from "./me-api.js";
import { flushAccountMail } from "./testing/account-mail.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { wrongTotpCode } from "./testing/authenticator.js";
import "./errors.js";
import { watchingDerivations } from "./testing/watched-scrypt.js";

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

// The route mechanics: whoami, the happy paths, the request-shape 400s and the not-logged-in 401.
// The cross-person identity property is pinned in `me-api.cross-person.test.ts`.

const noopLog: Logger = () => {};
let staffRoleId: string;
let managerRoleId: string;
let me: string;
let colleague: string;
let manager: string;
// Carries `locale = 'es-ES'`, distinct from `VENUE_LOCALE`, so `locale` and `venueLocale` are
// pinned to their two different sources.
let localed: string;

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
  timeoutMs: 60_000,
  setup: async (db) => {
    await seedVenue(db, {
      name: "Counter",
      invoiceLocales: ["es-ES"],
    });
    const [meRow] = await seedPersons(db, {
      displayName: "Me",
      pinHash: fixturePinHash("1111"),
      role: "staff",
    });
    me = meRow!.id;
    const [colRow] = await seedPersons(db, {
      displayName: "Colleague",
      pinHash: fixturePinHash("2222"),
      role: "staff",
    });
    colleague = colRow!.id;
    const [mgrRow] = await seedPersons(db, {
      displayName: "Manager",
      pinHash: fixturePinHash("3333"),
      role: "manager",
    });
    manager = mgrRow!.id;
    const [localedRow] = await seedPersons(db, {
      displayName: "Localed",
      pinHash: fixturePinHash("4444"),
      role: "staff",
      locale: "es-ES",
    });
    localed = localedRow!.id;
    const builtIns = await db.select().from(roles);
    staffRoleId = builtIns.find((role) => role.builtInKey === "staff")!.id;
    managerRoleId = builtIns.find((role) => role.builtInKey === "manager")!.id;
  },
});

// Not the ES default, so a route echoing a hardcoded constant fails.
const VENUE_LOCALE = "en-GB";

const MODULES = ["core", "bookings"];

// As the composition root does at boot, so the manager whoami below carries `booking.manage`.
registerModulePermissions([{ permission: "booking.manage", defaultHolders: ["manager"] }]);

const PROFILE_KEY_RING = { current: { version: 1, key: Buffer.alloc(32, 6) } };

function mountApp(overrides: Partial<MeApiDeps> = {}): Hono {
  const app = new Hono();
  mountMeApi(
    app,
    {
      db: suite.db,
      venueLocale: VENUE_LOCALE,
      onboardingIntent: "prepare",
      modules: MODULES,
      credentialKeyRing: PROFILE_KEY_RING,
      ...overrides,
    },
    noopLog,
  );
  return app;
}

async function cookieFor(personId: string, fresh = true): Promise<string> {
  const session = await withTransaction(suite.db, async (tx) => {
    const session = await startManagementSession(tx, { method: "password", personId });
    if (fresh) await setFreshManagementSignIn(tx, session.token);
    return session;
  });
  return `${MANAGEMENT_COOKIE}=${session.token}`;
}

async function send(
  app: Hono,
  method: string,
  path: string,
  opts: {
    body?: unknown;
    cookie?: string | null;
    headers?: Record<string, string>;
  } = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...opts.headers };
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

describe("mountMeApi — whoami", () => {
  it("reads the first permitted address afresh only for a phone link", async () => {
    const addresses = vi.fn(() => ["100.64.1.1", "192.168.1.2", "10.0.0.8"]);
    const app = mountApp({ boxAddresses: addresses });
    const headers = { cookie: await cookieFor(me) };
    const read = async (query = "") =>
      (await send(app, "GET", "/management-api/session/me" + query, headers)).json();
    expect(await read()).not.toHaveProperty("phoneHost");
    expect(addresses).not.toHaveBeenCalled();
    expect(await read("?phone=1")).toHaveProperty("phoneHost", "192.168.1.2");
    addresses.mockReturnValue(["100.64.1.1"]);
    expect(await read("?phone=1")).toHaveProperty("phoneHost", null);
  });

  it.each([false, true])("reports actual card simulation: %s", async (simulatedCardPayments) => {
    const res = await send(
      mountApp({ simulatedCardPayments }),
      "GET",
      "/management-api/session/me",
      {
        cookie: await cookieFor(me),
      },
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { simulatedCardPayments: boolean }).simulatedCardPayments).toBe(
      simulatedCardPayments,
    );
  });

  it("keeps a person with no access roles signed in and returns no fixed role", async () => {
    const [person] = await seedPersons(suite.db, { displayName: "No access role" });
    await suite.db.delete(personRoles).where(eq(personRoles.personId, person!.id));
    const response = await send(mountApp(), "GET", "/management-api/session/me", {
      cookie: await cookieFor(person!.id),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      personId: person!.id,
      roleIds: [],
      permissions: [],
      modules: MODULES,
    });
    expect(body).not.toHaveProperty("role");
  });
  it("GET /management-api/session/me returns identity, locale, venue and module hints for a staff session", async () => {
    const res = await send(mountApp(), "GET", "/management-api/session/me", {
      cookie: await cookieFor(me),
    });
    expect(res.status).toBe(200);
    expect(
      (await res.json()) as {
        personId: string;
        displayName: string;
        roleIds: string[];
        email: string | null;
        locale: string | null;
        venueLocale: string;
        sessionDefault: string;
        venueName: string;
        venueCountry: string;
        onboardingIntent: string;
        permissions: string[];
        modules: string[];
        sessionExpiresInSeconds: number;
        sessionIdleTimeoutSeconds: number;
      },
    ).toEqual({
      personId: me,
      displayName: "Me",
      roleIds: [staffRoleId],
      email: null,
      locale: null,
      venueLocale: VENUE_LOCALE,
      sessionDefault: VENUE_LOCALE,
      venueName: "Test SL",
      venueCountry: "ES",
      onboardingIntent: "prepare",
      simulatedCardPayments: false,
      permissions: ["payment.take"],
      modules: MODULES,
      sessionExpiresInSeconds: IDLE_TIMEOUT_MS / 1000,
      sessionIdleTimeoutSeconds: IDLE_TIMEOUT_MS / 1000,
    });
  });

  it("reports the change position from before it read anything", async () => {
    let position = "run:1";
    const readTradingAdmission = () => {
      position = "run:2";
      return { state: "ready" } as const;
    };
    const res = await send(
      mountApp({ changePosition: () => position, readTradingAdmission }),
      "GET",
      "/management-api/session/me",
      { cookie: await cookieFor(me) },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ changePosition: "run:1" });
    expect(position).toBe("run:2");
  });

  it("never reports a session lifetime above the configured idle timeout", async () => {
    const cookie = await cookieFor(me);
    const token = cookie.slice(`${MANAGEMENT_COOKIE}=`.length);
    // Outside the template: `scripts/postgres-sql-residue.test.ts` reads a `Date.now()` inside a
    // `sql` template as a call to `now()`, which it refuses.
    const tenSecondsFromNow = new Date(Date.now() + 10_000).toISOString();
    await suite.db.execute(sql`
      update dashboard_sessions
      set last_seen_at = ${tenSecondsFromNow}
      where token_hash = ${hashSessionToken(token)}`);

    const res = await send(mountApp(), "GET", "/management-api/session/me", { cookie });

    expect(res.status).toBe(200);
    expect(
      ((await res.json()) as { sessionExpiresInSeconds: number }).sessionExpiresInSeconds,
    ).toBe(IDLE_TIMEOUT_MS / 1000);
  });

  it("refuses the session row's own id as a dashboard cookie — what a copy of the database holds", async () => {
    const cookie = await cookieFor(me);
    const token = cookie.slice(`${MANAGEMENT_COOKIE}=`.length);
    const { rows } = await suite.db.execute<{ id: string }>(
      sql`select id from dashboard_sessions where token_hash = ${hashSessionToken(token)}`,
    );
    const refused = await send(mountApp(), "GET", "/management-api/session/me", {
      cookie: `${MANAGEMENT_COOKIE}=${rows[0]!.id}`,
    });
    expect(refused.status).toBe(401);
    // The other direction: the cookie's own token still signs in.
    const accepted = await send(mountApp(), "GET", "/management-api/session/me", { cookie });
    expect(accepted.status).toBe(200);
  });

  it("surfaces the SESSION person's own locale preference, distinct from the venue default", async () => {
    const res = await send(mountApp(), "GET", "/management-api/session/me", {
      cookie: await cookieFor(localed),
    });
    expect(res.status).toBe(200);
    expect(
      (await res.json()) as {
        personId: string;
        displayName: string;
        roleIds: string[];
        email: string | null;
        locale: string | null;
        venueLocale: string;
        sessionDefault: string;
        venueName: string;
        venueCountry: string;
        onboardingIntent: string;
        permissions: string[];
        modules: string[];
        sessionExpiresInSeconds: number;
        sessionIdleTimeoutSeconds: number;
      },
    ).toEqual({
      personId: localed,
      displayName: "Localed",
      roleIds: [staffRoleId],
      email: null,
      locale: "es-ES",
      venueLocale: VENUE_LOCALE,
      sessionDefault: VENUE_LOCALE,
      venueName: "Test SL",
      venueCountry: "ES",
      onboardingIntent: "prepare",
      simulatedCardPayments: false,
      permissions: ["payment.take"],
      modules: MODULES,
      sessionExpiresInSeconds: IDLE_TIMEOUT_MS / 1000,
      sessionIdleTimeoutSeconds: IDLE_TIMEOUT_MS / 1000,
    });
  });

  it("returns the person's real role, effective permission set and enabled modules for a manager session — NEVER runs authorizeManager", async () => {
    const res = await send(mountApp(), "GET", "/management-api/session/me", {
      cookie: await cookieFor(manager),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      roleIds: string[];
      permissions: string[];
      modules: string[];
    };
    expect(body.roleIds).toEqual([managerRoleId]);
    expect(body.permissions).toContain("booking.manage");
    expect(body.permissions).not.toContain("node.manage");
    expect(body.modules).toEqual(MODULES);
  });

  // The venue default is es-ES while the browser asks for en-GB, so the two sources are pinned
  // apart.
  it("matches the browser's language for a signed-in person who has never chosen one", async () => {
    const res = await send(
      mountApp({ venueLocale: "es-ES" }),
      "GET",
      "/management-api/session/me",
      {
        cookie: await cookieFor(me),
        headers: { "Accept-Language": "en-GB,en;q=0.9" },
      },
    );
    expect(res.status).toBe(200);
    expect((await res.json()) as { sessionDefault: string; venueLocale: string }).toMatchObject({
      sessionDefault: "en-GB",
      venueLocale: "es-ES",
    });
  });

  it("falls back to the venue's language when the browser asks for one we do not ship", async () => {
    const res = await send(
      mountApp({ venueLocale: "es-ES" }),
      "GET",
      "/management-api/session/me",
      {
        cookie: await cookieFor(me),
        headers: { "Accept-Language": "fr-FR" },
      },
    );
    expect(res.status).toBe(200);
    expect((await res.json()) as { sessionDefault: string }).toMatchObject({
      sessionDefault: "es-ES",
    });
  });

  it("tells every cache not to store the whoami at all", async () => {
    const res = await send(
      mountApp({ venueLocale: "es-ES" }),
      "GET",
      "/management-api/session/me",
      {
        cookie: await cookieFor(me),
        headers: { "Accept-Language": "en-GB" },
      },
    );
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("varies on the language header so a cache cannot serve one browser's match to another", async () => {
    const res = await send(
      mountApp({ venueLocale: "es-ES" }),
      "GET",
      "/management-api/session/me",
      {
        cookie: await cookieFor(me),
        headers: { "Accept-Language": "en-GB" },
      },
    );
    expect(res.headers.get("Vary")).toBe("Accept-Language");
  });

  it("401s (management_session.required) when no session cookie is sent", async () => {
    const res = await send(mountApp(), "GET", "/management-api/session/me", { cookie: null });
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management_session.required" },
    });
  });

  it("401s (management_session.required) for a well-formed cookie naming no live session", async () => {
    const res = await send(mountApp(), "GET", "/management-api/session/me", {
      cookie: `${MANAGEMENT_COOKIE}=00000000-0000-0000-0000-000000000000`,
    });
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management_session.required" },
    });
  });
});

describe("mountMeApi — profile credentials", () => {
  it("passes the TOTP key into a password change for an authenticator-enrolled person", async () => {
    const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    await suite.db.execute(sql`
      update persons
      set password_hash=${fixturePasswordHash("current password")},
          totp_secret=${sealText({ current: PROFILE_KEY_RING.current }, "totp", secret)}
      where id=${me}`);

    const response = await send(mountApp(), "PUT", "/management-api/session/me/password", {
      cookie: await cookieFor(me),
      body: {
        totp: generateSync({ secret }),
        password: "replacement password",
      },
    });

    expect(response.status).toBe(204);
  });

  it("keeps the old login email until the code sent to the replacement is confirmed", async () => {
    await suite.db.execute(sql`
      update persons set email='old@example.com', email_folded = 'old@example.com', pending_email=null, pending_email_folded = null,
        password_hash=${fixturePasswordHash("current password")}, totp_secret=null where id=${me}`);
    const sent: string[] = [];
    const keyRing = { current: { version: 1, key: Buffer.alloc(32, 21) } };
    const app = mountApp({
      credentialKeyRing: keyRing,
      rpId: "waitron.local",
      origin: "https://waitron.local",
      accountMailMode: async () => "smtp",
    });
    const cookie = await cookieFor(me);
    const saved = await send(app, "PUT", "/management-api/session/me/profile", {
      cookie,
      body: {
        displayName: "Me",
        firstNames: "Alex",
        lastNames: "Rivera",
        telephone: null,
        email: "new@example.com",
        locale: "en-GB",
      },
    });
    expect(await saved.json()).toEqual({ emailVerificationSent: true, delivery: "queued" });
    await flushAccountMail(suite.db, {
      keyRing,
      send: async (_, message) => {
        sent.push(String(message.text));
        return { status: "sent" };
      },
    });
    expect(sent).toHaveLength(1);
    const pending = await send(app, "GET", "/management-api/session/me/profile", { cookie });
    expect(await pending.json()).toMatchObject({
      email: "old@example.com",
      pendingEmail: "new@example.com",
      passkeySignals: {
        rpId: "waitron.local",
        userId: Buffer.from(me).toString("base64url"),
        credentialIds: [],
        name: "old@example.com",
        displayName: "Me",
      },
    });
    const confirmed = await send(app, "POST", "/management-api/session/me/profile/email/confirm", {
      cookie,
      body: { code: sent[0]!.match(/\b[0-9]{6}\b/)![0] },
    });
    expect(await confirmed.json()).toEqual({ email: "new@example.com" });
    const profile = await send(app, "GET", "/management-api/session/me/profile", { cookie });
    expect(await profile.json()).toMatchObject({
      email: "new@example.com",
      pendingEmail: null,
      passkeySignals: { name: "new@example.com", displayName: "Me" },
    });
  });
});

describe("mountMeApi — locales (public)", () => {
  it.each([
    ["en-US,en;q=0.9,es;q=0.8", "en-GB"],
    ["es-MX,es;q=0.9,en;q=0.8", "es-ES"],
    ["es;q=0.2,en;q=0.9", "en-GB"],
    ["fr-FR,de;q=0.9,en;q=0.8", "en-GB"],
    ["EN-us", "en-GB"],
    ["en;q=0,es;q=0.5", "es-ES"],
    ["en,es", "en-GB"],
    ["es,en", "es-ES"],
    ["*", "es-ES"],
    ["*;q=0.8,es;q=0", "en-GB"],
    ["en;q=bogus,es;q=0.5", "es-ES"],
    ["en;q=2,es;q=0.5", "es-ES"],
    ["en;q=-1,es;q=0.5", "es-ES"],
    ["en;q=0.1234,es;q=0.5", "es-ES"],
    ["es;q=0.2,en;q=1.000", "en-GB"],
    ["  en-US ; q=0.8 , es;q=0.2 ", "en-GB"],
    ["fr-FR", "es-ES"],
    ["", "es-ES"],
  ])("matches Accept-Language %j for the public login", async (header, expected) => {
    const res = await mountApp({ venueLocale: "es-ES" }).request("/management-api/locales", {
      headers: { "Accept-Language": header },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ loginDefault: expected, venueDefault: "es-ES" });
    expect(res.headers.get("Vary")).toBe("Accept-Language");
  });

  it("GET /management-api/locales returns the supported list, venue default and venue name without a session", async () => {
    // Unauthenticated: the dashboard shell fetches it before login.
    const res = await send(mountApp(), "GET", "/management-api/locales", { cookie: null });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      locales: SUPPORTED_LOCALES,
      venueDefault: VENUE_LOCALE,
      loginDefault: VENUE_LOCALE,
      venueName: "Test SL",
      onboardingIntent: "prepare",
    });
  });
});

describe("mountMeApi — shifts", () => {
  it("counts the walk's December without unpaid breaks, as the manager's page does", async () => {
    const [person] = await seedPersons(suite.db, { displayName: "December", role: "staff" });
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
      "/management-api/me/schedule/shifts?from=2026-12-01&to=2027-01-01",
      {
        cookie: await cookieFor(personId),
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
    const app = mountApp({
      describeShifts: async (tx, ids) => {
        expect(tx).toBeDefined();
        expect(ids).toEqual([described, fallback]);
        return new Map([[described, "Kitchen · Sous chef"]]);
      },
    });
    const res = await send(
      app,
      "GET",
      "/management-api/me/schedule/shifts?from=2026-10-05&to=2026-10-12",
      { cookie: await cookieFor(me) },
    );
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
      "/management-api/me/schedule/shifts?from=2026-10-05&to=2026-10-12",
      { cookie: await cookieFor(me) },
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
      "/management-api/me/schedule/shifts?from=2026-09-07&to=2026-09-14",
      { cookie: await cookieFor(me) },
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { id: string }[]).map((row) => row.id)).toEqual([visible]);
  });

  it("GET /management-api/me/schedule/shifts returns the session person's shifts in the window", async () => {
    const shiftId = await insertShift(me, "2026-05-04T09:00:00Z", "2026-05-04T17:00:00Z");
    // A colleague's shift in the same window must NOT appear.
    await insertShift(colleague, "2026-05-04T10:00:00Z", "2026-05-04T18:00:00Z");
    const res = await send(
      mountApp(),
      "GET",
      "/management-api/me/schedule/shifts?from=2026-05-04&to=2026-05-11",
      { cookie: await cookieFor(me) },
    );
    expect(res.status).toBe(200);
    const rows = (await res.json()) as { id: string }[];
    expect(rows.map((r) => r.id)).toEqual([shiftId]);
  });

  it("401s (management_session.required) when no session cookie is sent", async () => {
    const res = await send(
      mountApp(),
      "GET",
      "/management-api/me/schedule/shifts?from=2026-05-04&to=2026-05-11",
      { cookie: null },
    );
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management_session.required" },
    });
  });

  it("400s a malformed `from` (management.request_invalid, never a 500)", async () => {
    const res = await send(
      mountApp(),
      "GET",
      "/management-api/me/schedule/shifts?from=nope&to=2026-05-11",
      { cookie: await cookieFor(me) },
    );
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });
});

describe("mountMeApi — swaps", () => {
  beforeEach(() => {
    vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
    return () => {
      vi.useRealTimers();
    };
  });

  it("shows both areas on a colleague's offer and lets the asker accept and withdraw it", async () => {
    const fromShiftId = await insertShift(me, "2026-05-10T09:00:00Z", "2026-05-10T17:00:00Z");
    const toShiftId = await insertShift(colleague, "2026-05-11T09:00:00Z", "2026-05-11T17:00:00Z");
    const app = mountApp({
      describeShifts: async (_, ids) =>
        new Map(ids.map((id) => [id, id === fromShiftId ? "Bar" : "Kitchen"])),
    });
    const url = "/management-api/me/schedule/swaps";
    const cookie = await cookieFor(me);
    const ask = await send(app, "POST", url, {
      cookie,
      body: { fromShiftId, toPersonId: null, toShiftId: null },
    });
    expect(ask.status).toBe(201);
    const { swapId } = (await ask.json()) as { swapId: string };
    const offer = await send(app, "POST", `${url}/${swapId}/offer`, {
      cookie: await cookieFor(colleague),
      body: { personId: me, toShiftId },
    });
    expect(offer.status).toBe(201);
    const { swapId: reply } = (await offer.json()) as { swapId: string };
    const list = await send(app, "GET", url, { cookie });
    expect(await list.json()).toContainEqual(
      expect.objectContaining({
        id: swapId,
        fromShift: expect.objectContaining({ description: "Bar" }),
        offers: [
          expect.objectContaining({
            id: reply,
            toPersonId: colleague,
            toShift: expect.objectContaining({ description: "Kitchen" }),
          }),
        ],
      }),
    );
    expect((await send(app, "POST", `${url}/${reply}/accept`, { cookie })).status).toBe(204);
    expect((await send(app, "POST", `${url}/${reply}/withdraw`, { cookie })).status).toBe(204);
  });

  it("refuses a swap at the offered shift's start", async () => {
    const start = "2026-05-07T09:00:00Z";
    vi.setSystemTime(new Date(start));
    const fromShiftId = await insertShift(me, start, "2026-05-07T17:00:00Z");
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/swaps", {
      cookie: await cookieFor(me),
      body: { fromShiftId, toPersonId: colleague, toShiftId: null },
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "swap.started" } });
  });

  it("GET /management-api/me/schedule/swaps returns swaps the person is party to, tagged by direction", async () => {
    const myShift = await insertShift(me, "2026-05-05T09:00:00Z", "2026-05-05T17:00:00Z");
    const theirShift = await insertShift(colleague, "2026-05-06T09:00:00Z", "2026-05-06T17:00:00Z");
    const mine = await insertSwap({ requestedBy: me, fromShiftId: myShift, toPerson: colleague });
    const toMe = await insertSwap({
      requestedBy: colleague,
      fromShiftId: theirShift,
      toPerson: me,
    });
    const res = await send(mountApp(), "GET", "/management-api/me/schedule/swaps", {
      cookie: await cookieFor(me),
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

  it("POST /management-api/me/schedule/swaps files a give-away as the SESSION's person (201 { swapId })", async () => {
    const myShift = await insertShift(me, "2026-05-07T09:00:00Z", "2026-05-07T17:00:00Z");
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/swaps", {
      cookie: await cookieFor(me),
      // A hostile `requestedByPersonId` in the body is ignored; identity comes from the session.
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

  it("POST accepts a two-sided offer with a return shift the colleague owns (201)", async () => {
    const myShift = await insertShift(me, "2026-05-20T09:00:00Z", "2026-05-20T17:00:00Z");
    const theirShift = await insertShift(colleague, "2026-05-21T09:00:00Z", "2026-05-21T17:00:00Z");
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/swaps", {
      cookie: await cookieFor(me),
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
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/swaps", {
      cookie: await cookieFor(me),
      body: null,
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s a POST /swaps with a MALFORMED body (management.request_invalid, never a 500)", async () => {
    // Sent raw, since `send` would JSON.stringify a valid body.
    const res = await mountApp().request("/management-api/me/schedule/swaps", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: await cookieFor(me) },
      body: "{ not json",
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s a give-away to a toPersonId that names no person (management.request_invalid, never a 500)", async () => {
    const myShift = await insertShift(me, "2026-12-07T09:00:00Z", "2026-12-07T17:00:00Z");
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/swaps", {
      cookie: await cookieFor(me),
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
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/swaps", {
      cookie: await cookieFor(me),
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
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/swaps", {
      cookie: await cookieFor(me),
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
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/swaps", {
      cookie: await cookieFor(me),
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
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/swaps", {
      cookie: await cookieFor(me),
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
    const theirShift = await insertShift(colleague, "2026-05-08T09:00:00Z", "2026-05-08T17:00:00Z");
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/swaps", {
      cookie: await cookieFor(me),
      body: { fromShiftId: theirShift, toPersonId: colleague, toShiftId: null },
    });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "swap.not_permitted" },
    });
  });

  it("POST /swaps/:swapId/accept accepts a swap offered to me (204)", async () => {
    const theirShift = await insertShift(colleague, "2026-05-09T09:00:00Z", "2026-05-09T17:00:00Z");
    const swapId = await insertSwap({
      requestedBy: colleague,
      fromShiftId: theirShift,
      toPerson: me,
    });
    const res = await send(
      mountApp(),
      "POST",
      `/management-api/me/schedule/swaps/${swapId}/accept`,
      { cookie: await cookieFor(me) },
    );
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
    const res = await send(
      mountApp(),
      "POST",
      `/management-api/me/schedule/swaps/${swapId}/accept`,
      {
        cookie: await cookieFor(me),
      },
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "swap.shift_unavailable" } });
  });

  it("403s (swap.not_permitted) accepting a swap offered to SOMEONE ELSE", async () => {
    const myShift = await insertShift(me, "2026-05-10T09:00:00Z", "2026-05-10T17:00:00Z");
    const swapId = await insertSwap({ requestedBy: me, fromShiftId: myShift, toPerson: colleague });
    const res = await send(
      mountApp(),
      "POST",
      `/management-api/me/schedule/swaps/${swapId}/accept`,
      { cookie: await cookieFor(me) },
    );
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
    const res = await send(
      mountApp(),
      "POST",
      `/management-api/me/schedule/swaps/${swapId}/accept`,
      { cookie: await cookieFor(me) },
    );
    expect(res.status).toBe(409);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "swap.not_acceptable" },
    });
  });

  it("404s (swap.not_found) accepting a swap that does not exist", async () => {
    const res = await send(
      mountApp(),
      "POST",
      "/management-api/me/schedule/swaps/00000000-0000-0000-0000-000000000000/accept",
      { cookie: await cookieFor(me) },
    );
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "swap.not_found" },
    });
  });

  it("400s a non-UUID :swapId on accept (shared.invalid_id, never a 500)", async () => {
    const res = await send(
      mountApp(),
      "POST",
      "/management-api/me/schedule/swaps/not-a-uuid/accept",
      { cookie: await cookieFor(me) },
    );
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "shared.invalid_id" },
    });
  });
});

describe("mountMeApi — absences", () => {
  it("GET /management-api/me/schedule/absences returns the person's absences (all statuses)", async () => {
    const absenceId = await insertAbsence(me, "2026-06-01", "2026-06-03");
    await insertAbsence(colleague, "2026-06-01", "2026-06-02"); // not mine
    const res = await send(mountApp(), "GET", "/management-api/me/schedule/absences", {
      cookie: await cookieFor(me),
    });
    expect(res.status).toBe(200);
    const rows = (await res.json()) as { id: string }[];
    expect(rows.map((r) => r.id)).toContain(absenceId);
    expect(rows.every((r) => r.id !== undefined)).toBe(true);
  });

  it("POST /management-api/me/schedule/absences files an absence as the SESSION's person (201)", async () => {
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/absences", {
      cookie: await cookieFor(me),
      body: {
        kind: "holiday",
        startsOn: "2026-07-01",
        endsOn: "2026-07-05",
        note: "Time off",
        personId: colleague,
      },
    });
    expect(res.status).toBe(201);
    const { absenceId } = (await res.json()) as { absenceId: string };
    const row = await suite.db.execute<{ person_id: string; status: string; note: string | null }>(
      sql`select person_id, status, note from absences where id = ${absenceId}`,
    );
    expect(row.rows[0]).toEqual({ person_id: me, status: "requested", note: "Time off" });
  });

  it("409s (absence.overlaps) an absence overlapping an existing one for the same person", async () => {
    await insertAbsence(me, "2026-08-10", "2026-08-15");
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/absences", {
      cookie: await cookieFor(me),
      body: { kind: "leave", startsOn: "2026-08-12", endsOn: "2026-08-18", note: null },
    });
    expect(res.status).toBe(409);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "absence.overlaps" },
    });
  });

  it("400s a POST /absences with a literal null JSON body (management.request_invalid, never a 500)", async () => {
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/absences", {
      cookie: await cookieFor(me),
      body: null,
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s an unknown absence kind (management.request_invalid, never an enum 500)", async () => {
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/absences", {
      cookie: await cookieFor(me),
      body: { kind: "sabbatical", startsOn: "2026-09-01", endsOn: "2026-09-02", note: null },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s a non-string note (management.request_invalid — nullable, but not a number)", async () => {
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/absences", {
      cookie: await cookieFor(me),
      body: { kind: "holiday", startsOn: "2026-10-01", endsOn: "2026-10-02", note: 42 },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s a malformed startsOn (management.request_invalid, never a 22008 500)", async () => {
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/absences", {
      cookie: await cookieFor(me),
      body: { kind: "holiday", startsOn: "2026-02-30", endsOn: "2026-03-02", note: null },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("400s an INVERTED date range (absence.invalid), not the range check's 500", async () => {
    const res = await send(mountApp(), "POST", "/management-api/me/schedule/absences", {
      cookie: await cookieFor(me),
      body: { kind: "holiday", startsOn: "2026-05-10", endsOn: "2026-05-01", note: null },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "absence.invalid" },
    });
  });
});

describe("mountMeApi — set your own locale", () => {
  // A fresh person per mutating test, so no sibling whoami assertion (which pins `me`'s locale to
  // null) is disturbed.
  async function freshPerson(pin: string): Promise<string> {
    const [row] = await seedPersons(suite.db, {
      displayName: "Locale User",
      pinHash: fixturePinHash(pin),
      role: "staff",
    });
    return row!.id;
  }
  async function cleanup(personId: string): Promise<void> {
    await suite.db.execute(
      sql`delete from activity_log where person_id=${personId} or (subject_kind='person' and subject_id=${personId})`,
    );
    await suite.db.execute(sql`delete from dashboard_sessions where person_id = ${personId}`);
    await suite.db.execute(sql`delete from persons where id = ${personId}`);
  }

  it.each(["ca-ES", "ca-ES-valencia"])("keeps %s after reloading the session", async (locale) => {
    const personId = await freshPerson("4001");
    try {
      const cookie = await cookieFor(personId);
      const saved = await send(mountApp(), "PUT", "/management-api/session/me/locale", {
        cookie,
        body: { locale },
      });
      expect(saved.status).toBe(204);
      const loaded = await send(mountApp(), "GET", "/management-api/session/me", {
        cookie,
        headers: { "Accept-Language": "es-ES" },
      });
      expect(loaded.status).toBe(200);
      expect(await loaded.json()).toMatchObject({ personId, locale });
    } finally {
      await cleanup(personId);
    }
  });

  it("PUT /management-api/session/me/locale 204s and writes the SESSION person's locale", async () => {
    const personId = await freshPerson("4001");
    try {
      const res = await send(mountApp(), "PUT", "/management-api/session/me/locale", {
        cookie: await cookieFor(personId),
        body: { locale: "en-GB" },
      });
      expect(res.status).toBe(204);
      const row = await suite.db.execute<{ locale: string | null }>(
        sql`select locale from persons where id = ${personId}`,
      );
      expect(row.rows[0]!.locale).toBe("en-GB");
    } finally {
      await cleanup(personId);
    }
  });

  it("IGNORES a body personId naming ANOTHER person — only the session's own row changes", async () => {
    // Identity is the session's person, never a body field: only that person's row may change.
    const sessionPerson = await freshPerson("4002");
    try {
      const before = await suite.db.execute<{ locale: string | null }>(
        sql`select locale from persons where id = ${colleague}`,
      );
      const res = await send(mountApp(), "PUT", "/management-api/session/me/locale", {
        cookie: await cookieFor(sessionPerson),
        body: { locale: "en-GB", personId: colleague },
      });
      expect(res.status).toBe(204);
      const mine = await suite.db.execute<{ locale: string | null }>(
        sql`select locale from persons where id = ${sessionPerson}`,
      );
      expect(mine.rows[0]!.locale).toBe("en-GB");
      const theirs = await suite.db.execute<{ locale: string | null }>(
        sql`select locale from persons where id = ${colleague}`,
      );
      expect(theirs.rows[0]!.locale).toBe(before.rows[0]!.locale ?? null);
    } finally {
      await cleanup(sessionPerson);
    }
  });

  it("400s (locale.unsupported) an unsupported value", async () => {
    // `me` carries no preference and this rejects before any write, so the shared row is not mutated.
    const res = await send(mountApp(), "PUT", "/management-api/session/me/locale", {
      cookie: await cookieFor(me),
      body: { locale: "eu-ES" },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "locale.unsupported" },
    });
  });

  it("400s (locale.unsupported) a missing/null body — coerced to '' → the ONE rejection path", async () => {
    const res = await send(mountApp(), "PUT", "/management-api/session/me/locale", {
      cookie: await cookieFor(me),
      body: null,
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "locale.unsupported" },
    });
  });

  it("400s (locale.unsupported) an EMPTY or MALFORMED body, never a 500", async () => {
    const app = mountApp();
    const cookie = await cookieFor(me);

    // `send` would omit an undefined body and its content-type, so send a real empty body directly.
    const empty = await app.request("/management-api/session/me/locale", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: "",
    });
    expect(empty.status).toBe(400);
    expect((await empty.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "locale.unsupported" },
    });

    // Sent raw, since `send` would JSON.stringify it into valid JSON.
    const malformed = await app.request("/management-api/session/me/locale", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: "not json",
    });
    expect(malformed.status).toBe(400);
    expect((await malformed.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "locale.unsupported" },
    });
  });
});

describe("mountMeApi — own credentials and second factor", () => {
  const PASSWORD = "current password";
  let personCount = 0;

  async function personWithPassword(
    extra: Partial<typeof persons.$inferInsert> = {},
  ): Promise<string> {
    personCount += 1;
    const [row] = await seedPersons(suite.db, {
      displayName: `Credential User ${personCount}`,
      pinHash: fixturePinHash("5555"),
      role: "staff",
      passwordHash: fixturePasswordHash(PASSWORD),
      ...extra,
    });
    return row!.id;
  }

  async function personRow(personId: string) {
    const [row] = await suite.db.select().from(persons).where(eq(persons.id, personId));
    return row!;
  }

  it("asks again before changing sign-in details after a password login, then accepts the answer", async () => {
    const personId = await personWithPassword();
    const app = mountApp();
    const { token } = await withTransaction(suite.db, (tx) =>
      loginManagerById(tx, { personId, password: PASSWORD, totpKeyRing: PROFILE_KEY_RING }),
    );
    const cookie = `${MANAGEMENT_COOKIE}=${token}`;
    const begin = () =>
      send(app, "POST", "/management-api/session/me/totp/begin", { cookie, body: {} });
    const refused = await begin();
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: { code: "management_session.proof_required", params: {} },
    });
    const confirmed = await send(app, "POST", "/management-api/session/me/fresh-sign-in", {
      cookie,
      body: { method: "password", password: PASSWORD },
    });
    expect(confirmed.status).toBe(204);
    expect((await begin()).status).toBe(200);
  });

  it.each([
    ["PUT", "password", { password: "replacement password" }],
    ["PUT", "pin", { pin: "8642" }],
    [
      "PUT",
      "profile",
      {
        displayName: "Window",
        firstNames: "Alex",
        lastNames: "Rivera",
        telephone: null,
        email: "new@example.test",
        locale: "en-GB",
      },
    ],
    ["POST", "totp/begin", {}],
    ["POST", "recovery-codes", {}],
    ["DELETE", "totp", {}],
    ["DELETE", "google", {}],
    ["DELETE", "passkeys/key", {}],
  ] as const)(
    "requires the shared confirmation before %s %s without changing account data",
    async (method, path, body) => {
      const personId = await personWithPassword({
        email: `window-${personCount + 1}@example.test`,
        googleSubject: `window-${personCount}`,
      });
      const cookie = await cookieFor(personId, false);
      const keyId = crypto.randomUUID();
      await suite.db
        .insert(webauthnCredentials)
        .values({ id: keyId, personId, credentialId: keyId, publicKey: "public" });
      const before = await personRow(personId);
      const res = await send(
        mountApp(),
        method,
        `/management-api/session/me/${path.replace("passkeys/key", `passkeys/${keyId}`)}`,
        { cookie, body: { ...body, currentPassword: PASSWORD } },
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "management_session.proof_required", params: {} },
      });
      expect(await personRow(personId)).toEqual(before);
      expect(suite.db.all(sql`select id from webauthn_credentials where id=${keyId}`)).toEqual([
        { id: keyId },
      ]);
      expect(
        suite.db.all(
          sql`select id from sign_in_challenges where kind='totp_enrolment' and person_id=${personId}`,
        ),
      ).toEqual([]);
      expect(suite.db.all(sql`select id from recovery_codes where person_id=${personId}`)).toEqual(
        [],
      );
      expect(suite.db.all(sql`select id from outgoing_mail where person_id=${personId}`)).toEqual(
        [],
      );
    },
  );

  it("reuses one confirmation for a passwordless person's PIN and password changes", async () => {
    const personId = await personWithPassword({
      passwordHash: null,
      email: "passwordless-window@example.test",
    });
    const cookie = await cookieFor(personId);
    const app = mountApp();
    const pin = await send(app, "PUT", "/management-api/session/me/pin", {
      cookie,
      body: { pin: "8642" },
    });
    expect(pin.status).toBe(204);
    expect(await verifyPin("8642", (await personRow(personId)).pinHash!)).toBe(true);
    const password = await send(app, "PUT", "/management-api/session/me/password", {
      cookie,
      body: { password: "replacement password" },
    });
    expect(password.status).toBe(204);
    expect(
      await verifyPassword("replacement password", (await personRow(personId)).passwordHash!),
    ).toBe(true);
  });

  it("refuses an email change on a spare but still saves other profile details", async () => {
    const email = `spare-profile-${personCount + 1}@example.test`;
    const personId = await personWithPassword({ email });
    const app = mountApp({
      accountMailMode: async () => "smtp",
      assertAccountMailPrimary: async () => {
        throw new AppError("node.read_only", {});
      },
    });
    const cookie = await cookieFor(personId);
    const body = {
      displayName: `Credential User ${personCount}`,
      firstNames: "Alex",
      lastNames: "Rivera",
      telephone: null,
      email: `changed-${email}`,
      locale: "en-GB",
    };
    const refused = await send(app, "PUT", "/management-api/session/me/profile", { cookie, body });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: { code: "node.read_only", params: {} },
    });
    expect((await personRow(personId)).pendingEmail).toBeNull();
    expect(suite.db.all(sql`select id from outgoing_mail where person_id=${personId}`)).toEqual([]);
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie, false));
    const saved = await send(app, "PUT", "/management-api/session/me/profile", {
      cookie,
      body: { ...body, email },
    });
    expect(saved.status).toBe(200);
    expect((await personRow(personId)).firstNames).toBe("Alex");
  });

  it.each(["smtp", "cloud", "local_capture", "unconfigured"] as const)(
    "queues a changed profile email according to %s delivery availability",
    async (mode) => {
      const personId = await personWithPassword({
        email: `before-${personCount + 1}@example.test`,
      });
      const email = `after-${personCount}@example.test`;
      const app = mountApp({ accountMailMode: async () => mode });
      const response = await send(app, "PUT", "/management-api/session/me/profile", {
        cookie: await cookieFor(personId),
        body: {
          displayName: `Credential User ${personCount}`,
          firstNames: "Alex",
          lastNames: "Rivera",
          telephone: null,
          email,
          locale: "en-GB",
        },
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(
        mode === "unconfigured"
          ? { emailVerificationSent: false, problem: "email.unconfigured", uncertain: false }
          : {
              emailVerificationSent: true,
              delivery: mode === "local_capture" ? "captured" : "queued",
            },
      );
      expect((await personRow(personId)).pendingEmail).toBe(email);
      expect(
        suite.db.all(sql`select params, status from outgoing_mail where person_id=${personId}`),
      ).toEqual(
        mode === "unconfigured"
          ? []
          : [{ params: JSON.stringify({ purpose: "email_change" }), status: "pending" }],
      );
      expect(suite.db.all(sql`select id from account_actions where person_id=${personId}`)).toEqual(
        [],
      );
      await suite.db.run(sql`delete from outgoing_mail where person_id=${personId}`);
    },
  );

  it("changes the person's own PIN inside the confirmation window", async () => {
    const personId = await personWithPassword();
    const res = await send(mountApp(), "PUT", "/management-api/session/me/pin", {
      cookie: await cookieFor(personId),
      body: { pin: "8642" },
    });
    expect(res.status).toBe(204);
    const row = await personRow(personId);
    expect(await verifyPin("8642", row.pinHash!)).toBe(true);
    expect(await verifyPin("5555", row.pinHash!)).toBe(false);
  });

  it("does not count a refusal that is not a wrong credential towards the slow-down", async () => {
    const personId = await personWithPassword();
    const app = mountApp();
    const cookie = await cookieFor(personId);
    for (let attempt = 0; attempt < 5; attempt++) {
      const res = await send(app, "PUT", "/management-api/session/me/pin", {
        cookie,
        body: { pin: "1" },
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("pin.too_short");
    }
  });

  it("400s (management.request_invalid) a field that is not a string, naming the field", async () => {
    const personId = await personWithPassword();
    const res = await send(mountApp(), "PUT", "/management-api/session/me/pin", {
      cookie: await cookieFor(personId),
      body: { pin: 8642 },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "pin" } },
    });
  });

  it("enrols an authenticator, regenerates recovery codes and switches the authenticator off again", async () => {
    const personId = await personWithPassword();
    const app = mountApp();
    const cookie = await cookieFor(personId);

    const begun = await send(app, "POST", "/management-api/session/me/totp/begin", {
      cookie,
      body: {},
    });
    expect(begun.status).toBe(200);
    const enrollment = (await begun.json()) as {
      enrollmentId: string;
      secret: string;
      uri: string;
      expiresAt: string;
    };
    expect(enrollment.uri).toContain(enrollment.secret);
    expect((await personRow(personId)).totpSecret).toBeNull();

    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie, false));
    const finished = await send(app, "POST", "/management-api/session/me/totp/finish", {
      cookie,
      body: {
        enrollmentId: enrollment.enrollmentId,
        code: generateSync({ secret: enrollment.secret }),
      },
    });
    expect(finished.status).toBe(200);
    const firstCodes = ((await finished.json()) as { codes: string[] }).codes;
    expect(firstCodes.length).toBeGreaterThan(0);
    expect((await personRow(personId)).totpSecret).not.toBeNull();

    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie));
    const regenerated = await send(app, "POST", "/management-api/session/me/recovery-codes", {
      cookie,
      body: { totp: generateSync({ secret: enrollment.secret }) },
    });
    expect(regenerated.status).toBe(200);
    const secondCodes = ((await regenerated.json()) as { codes: string[] }).codes;
    expect(secondCodes).toHaveLength(firstCodes.length);
    expect(secondCodes).not.toEqual(firstCodes);

    const disabled = await send(app, "DELETE", "/management-api/session/me/totp", {
      cookie,
      body: { totp: generateSync({ secret: enrollment.secret }) },
    });
    expect(disabled.status).toBe(204);
    expect((await personRow(personId)).totpSecret).toBeNull();
  });

  it("401s (totp.invalid) finishing an enrolment with a wrong code, leaving no authenticator", async () => {
    const personId = await personWithPassword();
    const app = mountApp();
    const cookie = await cookieFor(personId);
    const begun = await send(app, "POST", "/management-api/session/me/totp/begin", {
      cookie,
      body: {},
    });
    const { enrollmentId, secret } = (await begun.json()) as {
      enrollmentId: string;
      secret: string;
    };
    const wrong = wrongTotpCode(secret);

    const res = await send(app, "POST", "/management-api/session/me/totp/finish", {
      cookie,
      body: { enrollmentId, code: wrong },
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: "totp.invalid", params: {} } });
    expect((await personRow(personId)).totpSecret).toBeNull();
  });

  it("400s (totp.setup_expired) finishing an enrolment whose time has passed, even with a right code", async () => {
    const personId = await personWithPassword();
    const app = mountApp();
    const cookie = await cookieFor(personId);
    const begun = await send(app, "POST", "/management-api/session/me/totp/begin", {
      cookie,
      body: {},
    });
    const { enrollmentId, secret } = (await begun.json()) as {
      enrollmentId: string;
      secret: string;
    };
    const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    const [createdAt, expiresAt] = [minutesAgo(16), minutesAgo(1)];
    await suite.db.execute(
      sql`update sign_in_challenges set created_at = ${createdAt}, expires_at = ${expiresAt} where id = ${enrollmentId}`,
    );

    const res = await send(app, "POST", "/management-api/session/me/totp/finish", {
      cookie,
      body: { enrollmentId, code: generateSync({ secret }) },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "totp.setup_expired", params: {} } });
    expect((await personRow(personId)).totpSecret).toBeNull();
  });

  it("unlinks the person's Google sign-in inside the confirmation window", async () => {
    await seedPersons(suite.db, {
      displayName: "Usable Admin",
      role: "admin",
      passwordHash: "admin-password",
    });
    const personId = await personWithPassword({ googleSubject: "google-subject-unlink" });
    const res = await send(mountApp(), "DELETE", "/management-api/session/me/google", {
      cookie: await cookieFor(personId),
      body: {},
    });
    expect(res.status).toBe(204);
    expect((await personRow(personId)).googleSubject).toBeNull();
  });

  it("400s (account_action.invalid) an email confirmation code that matches no pending change", async () => {
    const personId = await personWithPassword();
    const res = await send(mountApp(), "POST", "/management-api/session/me/profile/email/confirm", {
      cookie: await cookieFor(personId),
      body: { code: "123456" },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "account_action.invalid", params: {} } });
  });

  it("404s (passkey.not_registered) removing a passkey id the person does not hold", async () => {
    const personId = await personWithPassword();
    const res = await send(
      mountApp(),
      "DELETE",
      `/management-api/session/me/passkeys/${crypto.randomUUID()}`,
      { cookie: await cookieFor(personId), body: {} },
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "passkey.not_registered", params: {} } });
  });
});

describe("mountMeApi — account request refusal ordering", () => {
  const PASSWORD = "current password";
  let count = 0;

  async function personWithPassword(): Promise<string> {
    count += 1;
    const [row] = await seedPersons(suite.db, {
      displayName: `Lock User ${count}`,
      email: `lock-user-${count}@example.com`,
      pinHash: fixturePinHash("5555"),
      role: "staff",
      passwordHash: fixturePasswordHash(PASSWORD),
      googleSubject: `google-lock-user-${count}`,
    });
    return row!.id;
  }

  it("refuses a malformed profile before requesting confirmation", async () => {
    const personId = await personWithPassword();
    const cookie = await cookieFor(personId, false);

    const res = await send(mountApp(), "PUT", "/management-api/session/me/profile", {
      cookie,
      body: {
        displayName: " ",
        firstNames: "Alex",
        lastNames: "Rivera",
        telephone: null,
        email: `changed-${personId}@example.com`,
        locale: "en-GB",
      },
    });

    expect({ status: res.status, body: await res.json() }).toEqual({
      status: 400,
      body: { error: { code: "profile.invalid", params: { field: "displayName" } } },
    });
  });

  it.each([
    ["POST", "/management-api/session/me/totp/begin"],
    ["POST", "/management-api/session/me/recovery-codes"],
    ["DELETE", "/management-api/session/me/totp"],
    ["DELETE", "/management-api/session/me/google"],
  ])(
    "answers %s %s from a signed-out browser with a malformed authenticator code as signed out, as before",
    async (method, path) => {
      const res = await send(mountApp(), method, path, {
        cookie: `${MANAGEMENT_COOKIE}=${crypto.randomUUID()}`,
        body: { totp: 1234 },
      });

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({
        error: { code: "management_session.required", params: {} },
      });
    },
  );

  it("answers a suspended person's change as before, deriving no key", async () => {
    const personId = await personWithPassword();
    const app = mountApp();
    const cookie = await cookieFor(personId);
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "suspended" }))
      .where(eq(persons.id, personId));

    const { result, order, outside } = await watchingDerivations(() =>
      send(app, "PUT", "/management-api/session/me/pin", {
        cookie,
        body: { pin: "8642" },
      }),
    );

    expect(result.status).toBe(403);
    expect(await result.json()).toEqual({
      error: { code: "person.suspended", params: { personId } },
    });
    expect({ order, outside }).toEqual({ order: [], outside: 0 });
  });

  it("answers a profile save's first refusal as before when its new email is malformed too", async () => {
    const personId = await personWithPassword();
    const res = await send(mountApp(), "PUT", "/management-api/session/me/profile", {
      cookie: await cookieFor(personId),
      body: {
        displayName: " ",
        firstNames: "Alex",
        lastNames: "Rivera",
        telephone: null,
        email: "not an email",
        locale: "en-GB",
      },
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "profile.invalid", params: { field: "displayName" } },
    });
  });

  it("derives no key for a profile save that keeps the email", async () => {
    const personId = await personWithPassword();
    const app = mountApp();
    const cookie = await cookieFor(personId);

    const { result, order, outside } = await watchingDerivations(() =>
      send(app, "PUT", "/management-api/session/me/profile", {
        cookie,
        body: {
          displayName: `Lock User renamed ${personId}`,
          firstNames: "Alex",
          lastNames: "Rivera",
          telephone: null,
          email: `lock-user-${count}@example.com`,
          locale: "en-GB",
        },
      }),
    );

    expect(result.status).toBe(200);
    expect({ order, outside }).toEqual({ order: [], outside: 0 });
  });
});

describe("session proof routes", () => {
  it("checks the current password and records only this browser's proof", async () => {
    const cookie = await cookieFor(manager);
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ passwordHash: fixturePasswordHash("fresh password") }))
      .where(eq(persons.id, manager));
    const app = mountApp();
    const path = "/management-api/session/me/fresh-sign-in";
    const invalid = await send(app, "POST", path, {
      cookie,
      body: { method: "password", password: "wrong" },
    });
    expect(invalid.status).toBe(401);
    expect(await invalid.json()).toMatchObject({ error: { code: "password.invalid" } });
    const response = await send(app, "POST", path, {
      cookie,
      body: { method: "password", password: "fresh password" },
    });
    expect(response.status).toBe(204);
    const [row] = (
      await suite.db.execute<{ proved_at: string | null }>(
        sql`select proved_at from dashboard_sessions where token_hash = ${hashSessionToken(cookie.split("=")[1]!)}`,
      )
    ).rows;
    expect(row!.proved_at).toEqual(expect.any(String));
  });
  it("checks a password without reading the server chart, which only a passkey needs", async () => {
    const cookie = await cookieFor(manager);
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ passwordHash: fixturePasswordHash("fresh password") }))
      .where(eq(persons.id, manager));
    // A chart with no body: listing its servers throws, as any failed chart read would.
    await writeNodeMembership(suite.db, { body: null } as never);
    try {
      const app = mountApp({ rpId: "waitron.local", origin: "https://waitron.local" });
      const response = await send(app, "POST", "/management-api/session/me/fresh-sign-in", {
        cookie,
        body: { method: "password", password: "fresh password" },
      });
      expect(response.status).toBe(204);
    } finally {
      await suite.db.execute(sql`delete from node_membership`);
    }
  });
  it("requires a live session for password and passkey confirmation", async () => {
    for (const suffix of ["", "/passkey-options"]) {
      const response = await send(
        mountApp(),
        "POST",
        `/management-api/session/me/fresh-sign-in${suffix}`,
        { body: {} },
      );
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({
        error: { code: "management_session.required" },
      });
    }
  });
  it("answers 409 when the signed-in person asks for passkey options with none registered", async () => {
    const [row] = await seedPersons(suite.db, {
      displayName: "No Passkey",
      pinHash: fixturePinHash("6666"),
      role: "staff",
    });
    const response = await send(
      mountApp(),
      "POST",
      "/management-api/session/me/fresh-sign-in/passkey-options",
      { cookie: await cookieFor(row!.id), body: {} },
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "passkey.not_registered" } });
  });
});
