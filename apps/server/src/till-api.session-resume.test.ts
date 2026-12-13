import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { devices, staffRoles, withTransaction } from "@waitron/db";
import { eq } from "drizzle-orm";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, setProfileAdmission } from "@waitron/identity";
import { PERSON_HEADER } from "@waitron/shared";
import { DEVICE_COOKIE } from "./device-session.js";
import { deleteDevice } from "./device-delete.js";
import { mountTillApi } from "./till-api.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { setupPartyVenue, type PartyVenue } from "./testing/party-venue.js";
import { leaveSessionAlone } from "./testing/tab-person.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 120_000,
});

let v: PartyVenue;
let app: Hono;

function mount(): Hono {
  const mounted = new Hono();
  mountTillApi(
    mounted,
    {
      admission: testTradingAdmission(),
      db: suite.db,
      backend: v.backend,
      clock: v.clock,
      cfg: v.cfg,
      devMode: false,
      secureCookies: false,
      venueLocale: v.cfg.locale,
    },
    () => {},
  );
  return mounted;
}

beforeAll(async () => {
  v = await setupPartyVenue(suite.db);
  app = mount();
});

interface Till {
  deviceId: string;
  profileId: string;
  deviceCookie: string;
}

async function till(): Promise<Till> {
  const [profile] = await seedDeviceProfiles(suite.db, {
    name: `Profile ${randomUUID()}`,
    formFactor: "pos",
    capabilities: [],
  });
  const device = await enrolDeviceForTest(suite.db, v.cfg, {
    name: `Till ${randomUUID()}`,
    profileId: profile!.id,
  });
  return {
    deviceId: device.deviceId,
    profileId: profile!.id,
    deviceCookie: `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`,
  };
}

async function person(contact?: {
  email: string;
  telephone: string;
  passwordHash?: string;
}): Promise<{ personId: string; displayName: string }> {
  const displayName = `Staff ${randomUUID()}`;
  const [row] = await seedPersons(suite.db, {
    displayName,
    pinHash: hashPin("4321"),
    role: "manager",
    locale: "es",
    ...contact,
  });
  return { personId: row!.id, displayName };
}

interface SignedIn {
  sessionCookie: string;
  token: string;
  answer: { personId: string; permissions: string[]; locale: string | null };
}

async function signIn(
  on: Hono,
  headers: Record<string, string>,
  personId: string,
  visit = false,
): Promise<SignedIn> {
  const res = await on.request(visit ? "/api/session/visit" : "/api/session", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ personId, pin: "4321" }),
  });
  expect(res.status).toBe(200);
  const sessionCookie = res.headers.get("set-cookie")!.split(";")[0]!;
  return {
    sessionCookie,
    token: sessionCookie.slice(sessionCookie.indexOf("=") + 1),
    answer: (await res.json()) as SignedIn["answer"],
  };
}

async function resume(on: Hono, headers: Record<string, string>): Promise<Response> {
  return on.request("/api/session", { headers });
}

async function expectRefused(res: Response, status: number, code: string): Promise<void> {
  expect(res.status).toBe(status);
  expect(((await res.json()) as { error: { code: string } }).error.code).toBe(code);
}

describe("GET /api/session", () => {
  it("answers the signed-in person's own details along with their name, permissions and locale", async () => {
    const t = await till();
    const p = await person({
      email: "worker@example.test",
      telephone: "+34600111222",
      passwordHash: "dashboard-password",
    });
    const signedIn = await signIn(app, { cookie: t.deviceCookie }, p.personId);

    const res = await resume(app, {
      cookie: `${t.deviceCookie}; ${signedIn.sessionCookie}`,
      [PERSON_HEADER]: p.personId,
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      personId: p.personId,
      displayName: p.displayName,
      permissions: signedIn.answer.permissions,
      locale: "es",
      email: "worker@example.test",
      telephone: "+34600111222",
      dashboardEnrolled: true,
    });
    expect(signedIn.answer.permissions.length).toBeGreaterThan(0);
  });

  it("keeps email and Dashboard enrollment out of a You-only visit", async () => {
    const t = await till();
    const p = await person({
      email: "visitor@example.test",
      telephone: "+34600333444",
      passwordHash: "dashboard-password",
    });
    const signedIn = await signIn(app, { cookie: t.deviceCookie }, p.personId, true);
    expect(signedIn.answer).not.toHaveProperty("dashboardEnrolled");

    const res = await resume(app, {
      cookie: `${t.deviceCookie}; ${signedIn.sessionCookie}`,
      [PERSON_HEADER]: p.personId,
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      personId: p.personId,
      displayName: p.displayName,
      permissions: [],
      locale: "es",
      visit: true,
      telephone: "+34600333444",
    });
  });

  it("returns no Dashboard enrollment for a PIN-only manager", async () => {
    const t = await till();
    const p = await person();
    const signedIn = await signIn(app, { cookie: t.deviceCookie }, p.personId);
    const res = await resume(app, {
      cookie: `${t.deviceCookie}; ${signedIn.sessionCookie}`,
      [PERSON_HEADER]: p.personId,
    });

    expect(res.status).toBe(200);
    expect(await res.json()).not.toHaveProperty("dashboardEnrolled");
  });

  it("records no device sighting, even when one is due", async () => {
    const t = await till();
    const p = await person();
    const signedIn = await signIn(app, { cookie: t.deviceCookie }, p.personId);
    const longAgo = "2020-01-01T00:00:00.000Z";
    await suite.db.update(devices).set({ lastSeenAt: longAgo }).where(eq(devices.id, t.deviceId));

    const res = await resume(app, {
      cookie: `${t.deviceCookie}; ${signedIn.sessionCookie}`,
      [PERSON_HEADER]: p.personId,
    });

    expect(res.status).toBe(200);
    const [row] = await suite.db
      .select({ lastSeenAt: devices.lastSeenAt })
      .from(devices)
      .where(eq(devices.id, t.deviceId));
    expect(row!.lastSeenAt).toBe(longAgo);
  });

  it("refuses a request with no session cookie", async () => {
    const t = await till();
    const p = await person();

    const res = await resume(app, { cookie: t.deviceCookie, [PERSON_HEADER]: p.personId });

    await expectRefused(res, 401, "session.required");
  });

  it("refuses the session after it was signed out", async () => {
    const t = await till();
    const p = await person();
    const signedIn = await signIn(app, { cookie: t.deviceCookie }, p.personId);
    const headers = {
      cookie: `${t.deviceCookie}; ${signedIn.sessionCookie}`,
      [PERSON_HEADER]: p.personId,
    };
    const out = await app.request("/api/session", { method: "DELETE", headers });
    expect(out.status).toBe(200);

    await expectRefused(await resume(app, headers), 401, "session.required");
  });

  it("refuses a request whose person header names someone else", async () => {
    const t = await till();
    const p = await person();
    const other = await person();
    const signedIn = await signIn(app, { cookie: t.deviceCookie }, p.personId);

    const res = await resume(app, {
      cookie: `${t.deviceCookie}; ${signedIn.sessionCookie}`,
      [PERSON_HEADER]: other.personId,
    });

    await expectRefused(res, 409, "session.person_not_signed_in");
  });

  it("refuses a request with no person header", async () => {
    const t = await till();
    const p = await person();
    const signedIn = await signIn(app, { cookie: t.deviceCookie }, p.personId);
    leaveSessionAlone(signedIn.token);

    const res = await resume(app, { cookie: `${t.deviceCookie}; ${signedIn.sessionCookie}` });

    await expectRefused(res, 409, "session.person_not_signed_in");
  });

  it("refuses a request without the device cookie", async () => {
    const t = await till();
    const p = await person();
    const signedIn = await signIn(app, { cookie: t.deviceCookie }, p.personId);

    const res = await resume(app, { cookie: signedIn.sessionCookie, [PERSON_HEADER]: p.personId });

    await expectRefused(res, 401, "device.unauthorized");
  });

  it("refuses the session of a removed device", async () => {
    const t = await till();
    const p = await person();
    const signedIn = await signIn(app, { cookie: t.deviceCookie }, p.personId);
    await withTransaction(suite.db, (tx) => deleteDevice(tx, v.cfg, t.deviceId));

    const res = await resume(app, {
      cookie: `${t.deviceCookie}; ${signedIn.sessionCookie}`,
      [PERSON_HEADER]: p.personId,
    });

    await expectRefused(res, 401, "session.required");
  });

  it("refuses when the person's role was taken off the profile's sign-in list", async () => {
    const t = await till();
    const p = await person();
    const signedIn = await signIn(app, { cookie: t.deviceCookie }, p.personId);
    const [otherRole] = await suite.db
      .insert(staffRoles)
      .values({ name: `Role ${randomUUID()}` })
      .returning({ id: staffRoles.id });
    await withTransaction(suite.db, (tx) =>
      setProfileAdmission(tx, t.profileId, { admittedStaffRoleIds: [otherRole!.id] }),
    );

    const res = await resume(app, {
      cookie: `${t.deviceCookie}; ${signedIn.sessionCookie}`,
      [PERSON_HEADER]: p.personId,
    });

    await expectRefused(res, 401, "session.required");
  });
});
