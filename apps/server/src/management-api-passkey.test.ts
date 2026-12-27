import { sealText } from "@waitron/credentials";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { generateSync } from "otplib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dashboardSessions, withTransaction, withFoldedPersonChanges } from "@waitron/db";
import { signInChallenges } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { persons } from "@waitron/identity";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import type { Logger } from "./logger.js";
import { mountManagementApi } from "./management-api.js";
import { createStaffApp } from "./cloud-remote.js";
import { mountMeApi } from "./me-api.js";

// Pins the route wiring around the passkey ceremonies — gating, body screening, the login cookie and
// the credential row — not the crypto, which `@waitron/identity`'s `passkey.test.ts` covers.
//
// Only the two verify calls are stubbed, so these cases pin route wiring;
// management-api.passkey-origins.test.ts runs the real verifier through these routes.
// `@simplewebauthn/server` is a devDependency here so the specifier resolves to the same module
// the identity source imports, which is what lets `vi.mock` match across the package boundary.
vi.mock("@simplewebauthn/server", async (orig) => ({
  ...(await orig<typeof import("@simplewebauthn/server")>()),
  verifyRegistrationResponse: vi.fn(),
  verifyAuthenticationResponse: vi.fn(),
}));

import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { ALL_MODULES } from "./modules.js";
import { enrolAuthenticator, TOTP_KEY_RING } from "./testing/authenticator.js";

const mockVerifyReg = vi.mocked(verifyRegistrationResponse);
const mockVerifyAuth = vi.mocked(verifyAuthenticationResponse);

/** Built in full so the mock stays honest against the library's `VerifiedRegistrationResponse`. */
function regVerified(
  id: string,
  aaguid = "00000000-0000-0000-0000-000000000000",
): Awaited<ReturnType<typeof verifyRegistrationResponse>> {
  return {
    verified: true,
    registrationInfo: {
      fmt: "none",
      aaguid,
      credential: { id, publicKey: new Uint8Array([1, 2, 3]), counter: 0 },
      credentialType: "public-key",
      attestationObject: new Uint8Array(),
      userVerified: true,
      credentialDeviceType: "singleDevice",
      credentialBackedUp: false,
      origin: "http://localhost",
    },
  };
}

/** Built in full so the mock stays honest against the library's `VerifiedAuthenticationResponse`. */
function authVerified(
  newCounter: number,
): Awaited<ReturnType<typeof verifyAuthenticationResponse>> {
  return {
    verified: true,
    authenticationInfo: {
      credentialID: "cred-abc",
      newCounter,
      userVerified: true,
      credentialDeviceType: "singleDevice",
      credentialBackedUp: false,
      origin: "http://localhost",
      rpID: "localhost",
    },
  };
}

const LOCALE = "es-ES";
const PASSWORD = "correct horse";
const MANAGER_EMAIL = "manager@x.com";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

const noopLog: Logger = () => {};

let nifCounter = 0;
function nextNif(): string {
  nifCounter += 1;
  return `${String(70_000_000 + nifCounter).padStart(8, "0")}K`;
}

async function setupVenue(): Promise<{ managerId: string }> {
  await applyVenue(
    planVenue(
      {
        country: "ES",
        taxId: nextNif(),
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

  // Through the table definition: `persons.id` and `persons.created_at` are `$defaultFn`
  // generators, which a raw SQL insert never reaches.
  const { managerId } = await withTransaction(suite.db, async (tx) => {
    const [manager] = await seedPersons(tx, {
      displayName: "The Manager",
      email: MANAGER_EMAIL,
      pinHash: fixturePinHash("1234"),
      passwordHash: fixturePasswordHash(PASSWORD),
      role: "manager",
    });
    return { managerId: manager!.id };
  });
  return { managerId };
}

function mountApp(): Hono {
  const app = new Hono();
  mountManagementApi(
    app,
    {
      db: suite.db,
      cfg: { nodeId: "00000000-0000-0000-0000-000000000000" },
      secureCookies: false,
      rpId: "localhost",
      origin: "http://localhost",
      credentialKeyRing: TOTP_KEY_RING,
    },
    noopLog,
  );
  return app;
}

/** The me API beside the management API, as `boot.ts` mounts them. */
function mountAppWithMe(): Hono {
  const app = mountApp();
  mountMeApi(
    app,
    {
      db: suite.db,
      venueLocale: LOCALE,
      modules: [],
      credentialKeyRing: TOTP_KEY_RING,
    },
    noopLog,
  );
  return app;
}

async function signIn(app: Hono, email = MANAGER_EMAIL): Promise<Response> {
  return app.request("/management-api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
}

/** Returns only the session cookie pair; asserts the 200 so no caller carries an absent cookie. */
async function login(app: Hono, email: string, password = PASSWORD, fresh = true): Promise<string> {
  const res = await app.request("/management-api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie, fresh));
  return cookie;
}

function readCredentials(): Promise<{ credential_id: string; person_id: string }[]> {
  return withTransaction(suite.db, (tx) =>
    Promise.resolve(
      tx.all<{ credential_id: string; person_id: string }>(
        sql`select credential_id, person_id from webauthn_credentials`,
      ),
    ),
  );
}

async function registerPasskey(
  app: Hono,
  cookie: string,
  credentialId: string,
  extra: { aaguid?: string; name?: unknown } = {},
): Promise<void> {
  const options = await app.request("/management-api/passkey/register/options", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  expect(options.status).toBe(200);
  const { challengeHandle } = (await options.json()) as { challengeHandle: string };

  mockVerifyReg.mockResolvedValue(regVerified(credentialId, extra.aaguid));
  const verify = await app.request("/management-api/passkey/register/verify", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ challengeHandle, response: {}, name: extra.name }),
  });
  expect(verify.status).toBe(200);
}

beforeEach(() => {
  mockVerifyReg.mockReset();
  mockVerifyAuth.mockReset();
});

describe("Management API passkey routes (mocked ceremony)", () => {
  it("register/options is gated: 401 without a cookie, 200 with the manager's", async () => {
    await setupVenue();
    const app = mountApp();

    const anon = await app.request("/management-api/passkey/register/options", { method: "POST" });
    expect(anon.status).toBe(401);
    expect((await anon.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management_session.required" },
    });

    const cookie = await login(app, MANAGER_EMAIL);
    const res = await app.request("/management-api/passkey/register/options", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { challengeHandle: string; options: { challenge: string } };
    expect(body.challengeHandle).toBeTruthy();
    expect(body.options.challenge).toBeTruthy();
  });

  it("register/verify (gated) persists a credential row", async () => {
    const { managerId } = await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);

    const options = await app.request("/management-api/passkey/register/options", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(options.status).toBe(200);
    const { challengeHandle } = (await options.json()) as { challengeHandle: string };

    mockVerifyReg.mockResolvedValue(regVerified("cred-abc"));
    const verify = await app.request("/management-api/passkey/register/verify", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ challengeHandle, response: {}, name: "  Work laptop  " }),
    });
    expect(verify.status).toBe(200);
    expect((await verify.json()) as { credentialId: string }).toEqual({ credentialId: "cred-abc" });

    const creds = await readCredentials();
    expect(creds).toHaveLength(1);
    expect(creds[0]).toMatchObject({
      credential_id: "cred-abc",
      person_id: managerId,
    });
  });

  it("register/verify surfaces a duplicate credential as 409, not an opaque 500", async () => {
    const { managerId } = await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);

    await registerPasskey(app, cookie, "cred-dup");

    // The same credential id again collides on the `credential_id` unique constraint.
    const options = await app.request("/management-api/passkey/register/options", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(options.status).toBe(200);
    const { challengeHandle } = (await options.json()) as { challengeHandle: string };

    mockVerifyReg.mockResolvedValue(regVerified("cred-dup"));
    const dup = await app.request("/management-api/passkey/register/verify", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ challengeHandle, response: {} }),
    });
    expect(dup.status).toBe(409);
    expect((await dup.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "passkey.already_registered" },
    });

    const creds = await readCredentials();
    expect(creds).toHaveLength(1);
    expect(creds[0]).toMatchObject({ credential_id: "cred-dup", person_id: managerId });
  });

  it("auth/options is ungated: 200 with a challenge handle and no cookie", async () => {
    await setupVenue();
    const app = mountApp();

    const res = await app.request("/management-api/passkey/auth/options", { method: "POST" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { challengeHandle: string; options: { challenge: string } };
    expect(body.challengeHandle).toBeTruthy();
    expect(body.options.challenge).toBeTruthy();
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("auth/verify (ungated) logs the credential's owner in and sets the session cookie", async () => {
    const { managerId } = await setupVenue();
    const app = mountApp();

    const cookie = await login(app, MANAGER_EMAIL);
    await registerPasskey(app, cookie, "cred-abc");

    const options = await app.request("/management-api/passkey/auth/options", { method: "POST" });
    expect(options.status).toBe(200);
    const { challengeHandle } = (await options.json()) as { challengeHandle: string };

    mockVerifyAuth.mockResolvedValue(authVerified(1));
    const verify = await app.request("/management-api/passkey/auth/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeHandle, response: { id: "cred-abc" } }),
    });
    expect(verify.status).toBe(200);
    expect((await verify.json()) as { personId: string }).toEqual({ personId: managerId });
    const setCookie = verify.headers.get("set-cookie");
    expect(setCookie).toMatch(/^waitron_management_session=/);

    // The minted cookie is a live session: it opens the gated staff roster.
    const gated = await app.request("/management-api/staff", {
      headers: { cookie: setCookie!.split(";")[0] },
    });
    expect(gated.status).toBe(200);
  });

  it("auth/verify screens a malformed challengeHandle as 400 before passkey verification", async () => {
    await setupVenue();
    const app = mountApp();

    // Pins the 400 naming the field and the never-called verifier.
    const badUuid = await app.request("/management-api/passkey/auth/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeHandle: "not-a-uuid", response: {} }),
    });
    expect(badUuid.status).toBe(400);
    expect(
      (await badUuid.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "challengeHandle" } },
    });

    // A `null` body is read as `{}`, so the handle is undefined: the same 400, never a 500.
    const nullBody = await app.request("/management-api/passkey/auth/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "null",
    });
    expect(nullBody.status).toBe(400);
    expect((await nullBody.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });

    expect(mockVerifyAuth).not.toHaveBeenCalled();
  });

  it("register/verify screens a malformed challengeHandle as 400 (gated route, same guard)", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);

    const badUuid = await app.request("/management-api/passkey/register/verify", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ challengeHandle: "not-a-uuid", response: {} }),
    });
    expect(badUuid.status).toBe(400);
    expect(
      (await badUuid.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "challengeHandle" } },
    });

    const nullBody = await app.request("/management-api/passkey/register/verify", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: "null",
    });
    expect(nullBody.status).toBe(400);

    expect(mockVerifyReg).not.toHaveBeenCalled();
    expect(await readCredentials()).toHaveLength(0);
  });

  it("auth/verify screens a missing / non-object response as 400 before passkey verification", async () => {
    await setupVenue();
    const app = mountApp();

    const validHandle = "00000000-0000-4000-8000-000000000000";
    const missing = await app.request("/management-api/passkey/auth/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeHandle: validHandle }),
    });
    expect(missing.status).toBe(400);
    expect(
      (await missing.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "response" } },
    });

    const nonObject = await app.request("/management-api/passkey/auth/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeHandle: validHandle, response: "not-an-object" }),
    });
    expect(nonObject.status).toBe(400);
    expect((await nonObject.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });

    expect(mockVerifyAuth).not.toHaveBeenCalled();
  });

  it("register/verify screens a missing response as 400 (gated route, same guard)", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);

    const missing = await app.request("/management-api/passkey/register/verify", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ challengeHandle: "00000000-0000-4000-8000-000000000000" }),
    });
    expect(missing.status).toBe(400);
    expect(
      (await missing.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "response" } },
    });

    expect(mockVerifyReg).not.toHaveBeenCalled();
    expect(await readCredentials()).toHaveLength(0);
  });
});

describe("the profile's passkey list", () => {
  it("says which password manager holds each passkey and when it last signed someone in", async () => {
    await setupVenue();
    const app = mountAppWithMe();
    const cookie = await login(app, MANAGER_EMAIL);
    await registerPasskey(app, cookie, "cred-abc", {
      aaguid: "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4",
    });
    await registerPasskey(app, cookie, "cred-spare", {
      aaguid: "12345678-1234-1234-1234-123456789abc",
      name: "x".repeat(81),
    });

    const options = await app.request("/management-api/passkey/auth/options", { method: "POST" });
    const { challengeHandle } = (await options.json()) as { challengeHandle: string };
    mockVerifyAuth.mockResolvedValue(authVerified(0));
    const before = new Date().toISOString();
    const signedIn = await app.request("/management-api/passkey/auth/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeHandle, response: { id: "cred-abc" } }),
    });
    expect(signedIn.status).toBe(200);

    const res = await app.request("/management-api/session/me/profile", { headers: { cookie } });
    expect(res.status).toBe(200);
    const { passkeys } = (await res.json()) as {
      passkeys: { lastUsedAt: string | null; provider: string | null }[];
    };
    const byProvider = new Map(passkeys.map((p) => [p.provider, p]));
    expect(byProvider.get("Google Password Manager")).toMatchObject({
      provider: "Google Password Manager",
    });
    expect(byProvider.get("Google Password Manager")!.lastUsedAt! >= before).toBe(true);
    expect(byProvider.get(null)).toMatchObject({ provider: null, lastUsedAt: null });
  });
});

/**
 * Sign-in answers the passkey offer on the management API and the me API records it as resolved, so
 * the round-trip test mounts both.
 */
describe("the sign-in passkey offer", () => {
  it("tells a first-time signer-in to offer a passkey", async () => {
    await setupVenue();
    const response = await signIn(mountApp());
    expect(response.status).toBe(200);
    expect((await response.json()) as { offerPasskey: boolean }).toMatchObject({
      offerPasskey: true,
    });
  });

  it("does not offer a passkey to someone who already holds one", async () => {
    await setupVenue();
    const app = mountApp();
    await registerPasskey(app, await login(app, MANAGER_EMAIL), "cred-already-held");
    expect(await readCredentials()).toHaveLength(1);

    const response = await signIn(app);
    expect(response.status).toBe(200);
    expect((await response.json()) as { offerPasskey: boolean }).toMatchObject({
      offerPasskey: false,
    });
  });

  it("does not offer again once the offer was resolved", async () => {
    await setupVenue();
    const app = mountAppWithMe();
    const cookie = await login(app, MANAGER_EMAIL);

    const resolved = await app.request("/management-api/session/me/passkey-offer", {
      method: "POST",
      headers: { cookie },
    });
    expect(resolved.status).toBe(204);

    const again = await signIn(app);
    expect(again.status).toBe(200);
    expect((await again.json()) as { offerPasskey: boolean }).toMatchObject({
      offerPasskey: false,
    });
  });
});

describe("passkey registration's own-credential check", () => {
  const TOTP_KEY = Buffer.alloc(32, 5);
  const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

  function mountWithKeyRing(): Hono {
    const app = new Hono();
    mountManagementApi(
      app,
      {
        db: suite.db,
        cfg: { nodeId: "00000000-0000-0000-0000-000000000000" },
        secureCookies: false,
        rpId: "localhost",
        origin: "http://localhost",
        credentialKeyRing: { current: { version: 1, key: TOTP_KEY } },
      },
      noopLog,
    );
    return app;
  }

  it("requires the shared confirmation before issuing registration options", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL, PASSWORD, false);
    const res = await app.request("/management-api/passkey/register/options", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "management_session.proof_required", params: {} },
    });
    expect(suite.db.all(sql`select id from sign_in_challenges`)).toEqual([]);
  });

  it("passes the authenticator code through for a person with two-factor sign-in", async () => {
    const { managerId } = await setupVenue();
    const app = mountWithKeyRing();
    const cookie = await login(app, MANAGER_EMAIL);
    await suite.db
      .update(persons)
      .set(
        withFoldedPersonChanges({
          totpSecret: sealText({ current: { version: 1, key: TOTP_KEY } }, "totp", SECRET),
        }),
      )
      .where(eq(persons.id, managerId));
    const options = (body: Record<string, unknown>) =>
      app.request("/management-api/passkey/register/options", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const withoutCode = await options({});
    expect(withoutCode.status).toBe(401);
    expect(await withoutCode.json()).toEqual({ error: { code: "totp.invalid", params: {} } });
    const withCode = await options({
      totp: generateSync({ secret: SECRET }),
    });
    expect(withCode.status).toBe(200);
    expect(((await withCode.json()) as { challengeHandle: string }).challengeHandle).toBeTruthy();
  });
});

describe("what the browser's password manager is told", () => {
  it("hands a signed-in person the relying party, their user handle, their accepted passkeys and their names", async () => {
    const { managerId } = await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    await registerPasskey(app, cookie, "cred-one");
    await registerPasskey(app, cookie, "cred-two");

    const res = await app.request("/management-api/passkey/signals", { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { credentialIds: string[] };
    expect({ ...body, credentialIds: [...body.credentialIds].sort() }).toEqual({
      rpId: "localhost",
      userId: Buffer.from(managerId).toString("base64url"),
      credentialIds: ["cred-one", "cred-two"],
      name: MANAGER_EMAIL,
      displayName: expect.any(String),
    });
  });

  it("hands nothing to a request without a session", async () => {
    await setupVenue();
    const app = mountApp();
    const res = await app.request("/management-api/passkey/signals");
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "management_session.required" } });
  });

  it("answers a sign-in with a passkey nobody holds as not registered, and opens no session", async () => {
    await setupVenue();
    const app = mountApp();
    const options = await app.request("/management-api/passkey/auth/options", { method: "POST" });
    const { challengeHandle } = (await options.json()) as { challengeHandle: string };

    const verify = await app.request("/management-api/passkey/auth/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeHandle, response: { id: "cred-removed" } }),
    });
    expect(verify.status).toBe(401);
    expect(await verify.json()).toEqual({ error: { code: "passkey.not_registered", params: {} } });
    expect(verify.headers.get("set-cookie")).toBeNull();
    expect(mockVerifyAuth).not.toHaveBeenCalled();
  });

  it("answers a suspended person's own passkey with the generic refusal, not as unknown", async () => {
    const { managerId } = await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    await registerPasskey(app, cookie, "cred-abc");
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "suspended" }))
      .where(eq(persons.id, managerId));
    mockVerifyAuth.mockResolvedValue(authVerified(1));

    const options = await app.request("/management-api/passkey/auth/options", { method: "POST" });
    const { challengeHandle } = (await options.json()) as { challengeHandle: string };
    const verify = await app.request("/management-api/passkey/auth/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeHandle, response: { id: "cred-abc" } }),
    });
    expect(verify.status).toBe(401);
    expect(await verify.json()).toEqual({
      error: { code: "passkey.verification_failed", params: {} },
    });
  });
});

it("offers staff-host passkey registration and authentication separately from the LAN hostname", async () => {
  const { managerId } = await setupVenue();
  const secret = await enrolAuthenticator(suite.db, managerId, TOTP_KEY_RING);
  const local = mountAppWithMe(),
    staff = createStaffApp(local, async () => "https://staff.example.test");
  const signed = await staff.request("https://staff.example.test/management-api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: MANAGER_EMAIL,
      password: PASSWORD,
      totp: generateSync({ secret }),
    }),
  });
  expect(signed.status).toBe(200);
  const cookie = signed.headers.get("set-cookie")!.split(";")[0]!;
  const register = () =>
    staff.request("https://staff.example.test/management-api/passkey/register/options", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
  const options = await register();
  expect(options.status).toBe(200);
  const registered = (await options.json()) as { options: { rp: { id: string } } };
  expect(registered.options.rp.id).toBe("staff.example.test");
  const createdAt = new Date(Date.now() - 15 * 60_000).toISOString();
  await suite.db
    .update(dashboardSessions)
    .set({ createdAt })
    .where(eq(dashboardSessions.outsideAddress, "staff.example.test"));
  expect(await (await register()).json()).toMatchObject({
    error: { code: "management_session.proof_required" },
  });
  await suite.db
    .update(dashboardSessions)
    .set({ createdAt: new Date().toISOString() })
    .where(eq(dashboardSessions.outsideAddress, "staff.example.test"));
  expect((await register()).status).toBe(200);
  const skipped = await staff.request(
    "https://staff.example.test/management-api/session/me/passkey-offer",
    {
      method: "POST",
      headers: { cookie },
    },
  );
  expect(skipped.status).toBe(204);
  expect(await (await register()).json()).toMatchObject({
    error: { code: "management_session.proof_required" },
  });
  const profile = await staff.request(
    "https://staff.example.test/management-api/session/me/profile",
    { headers: { cookie } },
  );
  expect(profile.status).toBe(200);
  expect((await profile.json()).passkeySignals.rpId).toBe("staff.example.test");
  const remoteOptions = (await (
    await staff.request("https://staff.example.test/management-api/passkey/auth/options", {
      method: "POST",
    })
  ).json()) as { options: { rpId: string } };
  expect(remoteOptions.options.rpId).toBe("staff.example.test");
  const localOptions = (await (
    await local.request("/management-api/passkey/auth/options", { method: "POST" })
  ).json()) as { options: { rpId: string } };
  expect(localOptions.options.rpId).toBe("localhost");
});

it("replaces only the oldest login from the busiest connection when the box holds 3,000", async () => {
  await setupVenue();
  const local = mountAppWithMe();
  const origin = "https://staff.example.test";
  const staff = createStaffApp(local, async () => origin);
  const url = origin + "/management-api/passkey/auth/options";
  const ask = async (app: Hono, socket = {}) => {
    const response = await app.request(
      url,
      {
        method: "POST",
        headers: { origin, "x-forwarded-host": "staff.example.test" },
      },
      { incoming: { socket } },
    );
    expect(response.status).toBe(200);
    return (await response.json()).challengeHandle as string;
  };
  const localId = await ask(local);
  const first = await ask(staff);
  const rows = Array.from({ length: 2_996 }, () => ({
    id: crypto.randomUUID(),
    kind: "passkey_login" as const,
    outsideAddress: "staff.example.test",
    challenge: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }));
  await suite.db.insert(signInChallenges).values(rows);
  const outside = [first, ...rows.map(({ id }) => id)];
  const busy = {};
  const displaced = await ask(staff, busy);
  for (let i = 0; i < 3; i++) outside.push(await ask(staff, busy));
  expect(outside).not.toContain(displaced);
  expect(
    suite.db.all(sql`select id, outside_address from sign_in_challenges
    where kind = 'passkey_login' order by rowid`),
  ).toEqual([
    { id: localId, outside_address: null },
    ...outside.map((id) => ({ id, outside_address: "staff.example.test" })),
  ]);
});

it("replaces only this connection's oldest unfinished outside passkey login", async () => {
  await setupVenue();
  const origin = "https://staff.example.test";
  const staff = createStaffApp(mountAppWithMe(), async () => origin);
  const ask = async (socket: object) => {
    const response = await staff.request(
      origin + "/management-api/passkey/auth/options",
      { method: "POST", headers: { origin } },
      { incoming: { socket } },
    );
    expect(response.status).toBe(200);
    return (await response.json()).challengeHandle as string;
  };
  const other = await ask({});
  const socket = {};
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(await ask(socket));
  expect(
    suite.db.all(
      sql`select id from sign_in_challenges where kind = 'passkey_login' order by rowid`,
    ),
  ).toEqual([other, ...ids.slice(1)].map((id) => ({ id })));
});
