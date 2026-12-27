import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { builtInRoleForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { withTransaction } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession, webauthnCredentials } from "@waitron/identity";
import { shifts, rosterVersions } from "@waitron/workforce";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import type { VenueResult } from "@waitron/provisioning";
import type { Logger } from "./logger.js";
import { mountMeApi } from "./me-api.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { ALL_MODULES } from "./modules.js";
import "./errors.js";
import { TOTP_KEY_RING } from "./testing/authenticator.js";

/**
 * The cross-person identity property on the me routes: a person may only read or change their own
 * record. The requester is the session's person, never a body field, and the person the body names
 * is left untouched. `me-api.test.ts` pins the same property for the locale route.
 */
const LOCALE = "es-ES";
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const noopLog: Logger = () => {};

describe("your profile", () => {
  it("lets a staff session edit only itself", async () => {
    await seedPersons(suite.db, {
      displayName: "Usable Admin",
      role: "admin",
      passwordHash: "admin-password",
    });
    const personId = await seedPerson("Profile owner");
    const colleagueId = await seedPerson("Colleague");
    await suite.db.execute(
      sql`update persons set email='profile@example.com', email_folded = 'profile@example.com', password_hash=${fixturePasswordHash("current password")} where id=${personId}`,
    );
    const cookie = await cookieFor(personId);
    const app = mountApp();
    const get = await app.request("/management-api/session/me/profile", { headers: { cookie } });
    expect(get.status).toBe(200);
    expect(await get.json()).toEqual({
      displayName: "Profile owner",
      firstNames: null,
      lastNames: null,
      telephone: null,
      email: "profile@example.com",
      pendingEmail: null,
      locale: null,
      hasPin: true,
      hasPassword: true,
      hasTotp: false,
      hasGoogle: false,
      passkeys: [],
      passkeySignals: {
        rpId: "localhost",
        userId: Buffer.from(personId).toString("base64url"),
        credentialIds: [],
        name: "profile@example.com",
        displayName: "Profile owner",
      },
    });
    const saved = await app.request("/management-api/session/me/profile", {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        personId: colleagueId,
        role: "admin",
        displayName: "Updated name",
        firstNames: "Updated",
        lastNames: "Owner",
        telephone: "+34 600 000 000",
        email: "profile@example.com",
      }),
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ emailVerificationSent: false });
    const people = await suite.db.execute<{
      id: string;
      display_name: string;
      role: string | null;
    }>(sql`select id,display_name from persons where id in (${personId},${colleagueId})`);
    for (const person of people.rows) person.role = await builtInRoleForTest(suite.db, person.id);
    expect(people.rows).toEqual(
      expect.arrayContaining([
        { id: personId, display_name: "Updated name", role: "staff" },
        { id: colleagueId, display_name: "Colleague", role: "staff" },
      ]),
    );
    expect((await app.request("/management-api/session/me/profile")).status).toBe(401);
    const changed = await app.request("/management-api/session/me/password", {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        password: "replacement password",
      }),
    });
    expect(changed.status).toBe(204);
    // Through the table definition, for `seedPerson`'s reason.
    const keys = await suite.db
      .insert(webauthnCredentials)
      .values([
        { personId, credentialId: "profile-own", publicKey: "public" },
        { personId: colleagueId, credentialId: "profile-other", publicKey: "public" },
      ])
      .returning({ id: webauthnCredentials.id, personId: webauthnCredentials.personId });
    const profile = await app.request("/management-api/session/me/profile", {
      headers: { cookie },
    });
    expect((await profile.json()).passkeySignals).toEqual({
      rpId: "localhost",
      userId: Buffer.from(personId).toString("base64url"),
      credentialIds: ["profile-own"],
      name: "profile@example.com",
      displayName: "Updated name",
    });
    const ownKey = keys.find((key) => key.personId === personId)!.id;
    const otherKey = keys.find((key) => key.personId === colleagueId)!.id;
    const remove = (id: string) =>
      app.request(`/management-api/session/me/passkeys/${id}`, {
        method: "DELETE",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({}),
      });
    expect((await remove(otherKey)).status).toBe(404);
    expect((await remove(ownKey)).status).toBe(204);
    const remaining = await suite.db.execute<{ id: string }>(
      sql`select id from webauthn_credentials `,
    );
    expect(remaining.rows).toEqual([{ id: otherKey }]);
  });
});

async function setupVenue(): Promise<VenueResult> {
  return applyVenue(
    planVenue(
      {
        country: "ES",
        taxId: "74000001K",
        legalName: "Deli Test SL",
        name: "Main room",
        fiscalTerritory: "ES-common",
        invoiceLocales: [LOCALE],
        addressLine1: "Calle Mayor 1",
        addressLine2: null,
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        seriesCode: "A",
        correctiveSeriesCode: "R",
        admin: {
          displayName: "Administrator",
          pinHash: fixturePinHash("1234"),
          passwordHash: fixturePasswordHash("dashPass123"),
          email: "owner@example.test",
        },
      },
      ALL_MODULES,
    ),
    { db: suite.db, modules: ALL_MODULES },
  );
}

/** Through the table definition: `$defaultFn` generators are never reached by a raw insert. */
async function seedPerson(name: string): Promise<string> {
  return withTransaction(suite.db, async (tx) => {
    const [row] = await seedPersons(tx, {
      displayName: name,
      pinHash: fixturePinHash("0000"),
      role: "staff",
    });
    tx.run(sql`update roles set permissions = '["payment.take"]' where built_in_key = 'staff'`);
    return row!.id;
  });
}

async function cookieFor(personId: string): Promise<string> {
  const session = await withTransaction(suite.db, async (tx) => {
    const session = await startManagementSession(tx, { method: "password", personId });
    await setFreshManagementSignIn(tx, session.token);
    return session;
  });
  return `${MANAGEMENT_COOKIE}=${session.token}`;
}

/** Through the table definition, for `seedPerson`'s reason. */
async function seedShift(personId: string, startsAt: string, endsAt: string): Promise<string> {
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
      rosterVersionId,
      startsAt,
      startsOffsetMinutes: 0,
      endsAt,
      endsOffsetMinutes: 0,
    })
    .returning({ id: shifts.id });
  return row!.id;
}

function mountApp(): Hono {
  const app = new Hono();
  mountMeApi(
    app,
    {
      db: suite.db,
      venueLocale: "es-ES",
      modules: [],
      credentialKeyRing: TOTP_KEY_RING,
    },
    noopLog,
  );
  return app;
}

async function send(
  app: Hono,
  method: string,
  path: string,
  cookie: string | null,
  body?: unknown,
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers["cookie"] = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return app.request(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe("Me API — the identity property: the session's person, never the body's", () => {
  it("files a swap as the SESSION's person, never the body's — even when the body names someone else", async ({
    onTestFinished,
  }) => {
    vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    // P is signed in; the body names Q as `requestedByPersonId`. A route that read the body would
    // file as Q, and `requestSwap`'s ownership guard would refuse, since the offered shift is P's.
    await setupVenue();
    const p = await seedPerson("P");
    const q = await seedPerson("Q");
    const pShift = await seedShift(p, "2026-05-04T09:00:00Z", "2026-05-04T17:00:00Z");
    const app = mountApp();
    const cookieP = await cookieFor(p);

    const res = await send(app, "POST", "/management-api/me/schedule/swaps", cookieP, {
      fromShiftId: pShift,
      toPersonId: q,
      toShiftId: null,
      // Hostile: this must be IGNORED — identity comes from the session, not the body.
      requestedByPersonId: q,
    });
    expect(res.status).toBe(201);
    const { swapId } = (await res.json()) as { swapId: string };

    const row = await suite.db.execute<{ requested_by_person_id: string }>(
      sql`select requested_by_person_id from shift_swaps where id = ${swapId}`,
    );
    expect(row.rows[0]!.requested_by_person_id).toBe(p); // the session's person, not the body's Q
  });

  it("records the passkey offer against the SESSION's person, never the body's", async () => {
    // P is signed in; the body names Q. A stamp on Q would silently cancel an offer Q has not seen.
    const p = await seedPerson("P");
    const q = await seedPerson("Q");
    const app = mountApp();

    const anonymous = await send(app, "POST", "/management-api/session/me/passkey-offer", null);
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toMatchObject({
      error: { code: "management_session.required" },
    });

    const res = await send(
      app,
      "POST",
      "/management-api/session/me/passkey-offer",
      await cookieFor(p),
      // Hostile: this must be IGNORED — identity comes from the session, not the body.
      { personId: q },
    );
    expect(res.status).toBe(204);

    // A raw-SQL `is not null` projection comes back as 1/0, so it is mapped here.
    const rows = await suite.db.execute<{ id: string; stamped: number }>(
      sql`select id, (passkey_offered_at is not null) as stamped from persons where id in (${p},${q})`,
    );
    expect(rows.rows.map((row) => ({ id: row.id, stamped: row.stamped === 1 }))).toEqual(
      expect.arrayContaining([
        { id: p, stamped: true }, // the session's person
        { id: q, stamped: false }, // the body's person, untouched
      ]),
    );
  });

  it("whoami and the reads scope to the session's person — P sees only P's shifts, never Q's", async () => {
    await setupVenue();
    const p = await seedPerson("P");
    const q = await seedPerson("Q");
    const pShift = await seedShift(p, "2026-06-01T09:00:00Z", "2026-06-01T17:00:00Z");
    await seedShift(q, "2026-06-01T10:00:00Z", "2026-06-01T18:00:00Z");
    const app = mountApp();
    const cookieP = await cookieFor(p);

    const who = await send(app, "GET", "/management-api/session/me", cookieP);
    expect(who.status).toBe(200);
    expect(
      (await who.json()) as {
        personId: string;
        roleIds: string[];
        displayName: string;
        email: string | null;
        locale: string | null;
        venueLocale: string;
        sessionDefault: string;
        venueName: string;
        venueCountry: string;
        sessionExpiresInSeconds: number;
        sessionIdleTimeoutSeconds: number;
        permissions: string[];
        modules: string[];
        simulatedCardPayments: boolean;
      },
    ).toEqual({
      personId: p,
      displayName: "P",
      roleIds: [
        (
          await suite.db.execute<{ id: string }>(
            sql`select id from roles where built_in_key = 'staff'`,
          )
        ).rows[0]!.id,
      ],
      email: null,
      sessionExpiresInSeconds: 1800,
      sessionIdleTimeoutSeconds: 1800,
      locale: null,
      venueLocale: "es-ES",
      // No Accept-Language on this request, so the browser match lands on the venue default.
      sessionDefault: "es-ES",
      venueName: "Deli Test SL",
      venueCountry: "ES",
      // A staff person holds only the payment permission; this fixture injects no enabled modules.
      permissions: ["payment.take"],
      modules: [],
      simulatedCardPayments: false,
    });

    const res = await send(
      app,
      "GET",
      "/management-api/me/schedule/shifts?from=2026-06-01&to=2026-06-08",
      cookieP,
    );
    expect(res.status).toBe(200);
    const ids = ((await res.json()) as { id: string }[]).map((r) => r.id);
    expect(ids).toEqual([pShift]); // only P's, Q's excluded
  });
});

it.each(["passkey", "google"])(
  "refuses losing the last usable Admin through the own %s route with 409",
  async (method) => {
    const [admin] = await seedPersons(suite.db, {
      displayName: "Admin",
      role: "admin",
      googleSubject: method === "google" ? "google-subject" : null,
    });
    await seedPersons(suite.db, { displayName: "PIN-only Admin", role: "admin", pinHash: "pin" });
    const [key] = await suite.db
      .insert(webauthnCredentials)
      .values({ personId: admin!.id, credentialId: "own-key", publicKey: "key" })
      .returning();
    if (method === "google") await suite.db.execute(sql`delete from webauthn_credentials`);
    const path = method === "google" ? "google" : `passkeys/${key!.id}`;
    const response = await send(
      mountApp(),
      "DELETE",
      `/management-api/session/me/${path}`,
      await cookieFor(admin!.id),
      {},
    );
    expect(await response.json()).toEqual({ error: { code: "person.last_admin", params: {} } });
    expect(response.status).toBe(409);
    if (method === "passkey")
      expect(await suite.db.select().from(webauthnCredentials)).toHaveLength(1);
    else
      expect(
        (await suite.db.execute(sql`select google_subject from persons where id=${admin!.id}`))
          .rows,
      ).toEqual([{ google_subject: "google-subject" }]);
  },
);
