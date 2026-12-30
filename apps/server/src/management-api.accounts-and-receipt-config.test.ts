import { createStarterStaffRole, listStaffRoles } from "@waitron/staffing";
import { signedRegistration } from "@waitron/identity/test/passkey-signer.js";
import { mountMeApi } from "./me-api.js";
import { generateSync, verifySync } from "otplib";
import { enrolAuthenticator, enrolWithRecoveryCodes } from "./testing/authenticator.js";
import { sealText } from "@waitron/credentials";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import {
  builtInRoleForTest,
  seedPersons,
  setBuiltInRoleForTest,
} from "@waitron/identity/test/person-rows.js";
import { seedSessionDevice } from "@waitron/identity/test/fixtures.js";
import {
  ensureFixtureJobRole,
  seedVenueSettings,
  seedDepartmentReceipt,
} from "@waitron/db/testing/seed.js";
import { createStaffApp } from "./cloud-remote.js";
import { departments, readPrintedDepartmentReceipt } from "@waitron/venue-service";
/**
 * The dashboard's sign-in and staff-administration routes end to end — login, logout, the roster
 * and its gate, invitations, password reset, Google linking, degenerate bodies answering 4xx rather
 * than 500 — and receipt configuration. `management-api.test.ts` holds the venue-layout routes.
 *
 * The two concurrent cases (`lets only one concurrent invitation claim a live display name`,
 * `preserves one active admin when two admins concurrently demote themselves`) stage no race:
 * `withTransaction` serialises writers (`packages/db/src/tenancy.ts`), so they pin the application
 * pre-checks. Nothing here checks that a unique index catches writers a pre-check let through.
 */
import { createHash, randomUUID } from "node:crypto";
import { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it, vi, type Mock } from "vitest";
import {
  accountActions,
  outgoingMail,
  roles,
  withTransaction,
  type Transaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  dashboardSessions,
  issueAccountAction,
  withOutsideDashboard,
  requireFreshManagementSignIn,
  loginWithPin,
  ensureBuiltInRoles,
  defaultPermissionsFor,
  persons,
  setManagerPin,
  webauthnCredentials,
} from "@waitron/identity";
import { mediaImages, uploadImage } from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import { provisionTestVenue } from "./testing/provision-test-venue.js";
import { savePrivacyContact } from "@waitron/provisioning";
import { WorkforceBackend } from "@waitron/workforce";
import { AppError, jobOrigin, nodeId as brandNodeId } from "@waitron/shared";
import type { Logger } from "./logger.js";
import type { AccountEmail } from "./account-email.js";
import { flushAccountMail } from "./testing/account-mail.js";
import { readDuringWrite } from "./testing/read-during-write.js";
import { outsideCookie, setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import type { MailTransport } from "./mail-sender.js";
import type { TradingContext } from "./trading-context.js";
import type { exchangeGoogleCode } from "./google-oidc.js";
import { mountManagementApi, type MountedManagementApi } from "./management-api.js";
import type { ManagementApiDeps } from "./management-api-deps.js";
import {
  ACCOUNT_ACTION_GLOBAL_RATE_MAX,
  createAccountActionRateLimiter,
} from "./account-rate-limit.js";
import { createPasswordThrottle, type PasswordThrottle } from "./password-throttle.js";
type MailSink = (message: AccountEmail) => Promise<"sent" | "captured">;

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

const LOCALE = "es-ES";
const PASSWORD = "correct horse";
const MANAGER_EMAIL = "manager@x.com";
const STAFF_EMAIL = "clerk@x.com";
const TOTP_KEY = Buffer.alloc(32, 21);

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

function invitationBody(
  displayName: string,
  email: unknown,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    displayName,
    firstNames: displayName,
    lastNames: "Test",
    telephone: null,
    roleIds: [builtIns.staff],
    email,
    ...overrides,
  };
}

let builtIns: Awaited<ReturnType<typeof ensureBuiltInRoles>>;
async function removeManagerPersonAdmin(tx: Transaction): Promise<void> {
  await tx
    .update(roles)
    .set({ permissions: defaultPermissionsFor("manager").filter((p) => p !== "person.admin") })
    .where(eq(roles.builtInKey, "manager"));
}

let venueCfg: TradingContext | undefined;

async function setupVenue(): Promise<{ managerId: string; staffId: string }> {
  const venue = await provisionTestVenue(suite.db, {
    taxId: nextNif(),
    admin: {
      pinHash: fixturePinHash("1234"),
      passwordHash: fixturePasswordHash("dashPass123"),
    },
  });
  builtIns = await withTransaction(suite.db, ensureBuiltInRoles);
  venueCfg = {
    nodeId: brandNodeId(venue.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };

  // Through the table definition: `persons.id` and `persons.created_at` are `$defaultFn`
  // generators, which a raw SQL insert never reaches.
  const { managerId, staffId } = await withTransaction(suite.db, async (tx) => {
    const [manager] = await seedPersons(tx, {
      displayName: "The Manager",
      email: MANAGER_EMAIL,
      pinHash: fixturePinHash("1234"),
      passwordHash: fixturePasswordHash(PASSWORD),
      role: "manager",
    });
    const [staff] = await seedPersons(tx, {
      displayName: "The Clerk",
      email: STAFF_EMAIL,
      pinHash: fixturePinHash("1234"),
      passwordHash: fixturePasswordHash(PASSWORD),
      role: "staff",
    });
    return { managerId: manager!.id, staffId: staff!.id };
  });
  return { managerId, staffId };
}

function mountApp(
  sink?: MailSink,
  passwordThrottle?: PasswordThrottle,
  google?: {
    exchange: Mock<typeof exchangeGoogleCode>;
  },
  log: Logger = noopLog,
  accountMailMode?: ManagementApiDeps["accountMailMode"],
  assertAccountMailPrimary?: ManagementApiDeps["assertAccountMailPrimary"],
  accountActionRateLimiters?: ManagementApiDeps["accountActionRateLimiters"],
  staffingEnabled = true,
): Hono & MountedManagementApi & { flushMail(send?: MailTransport): Promise<void> } {
  const app = new Hono();
  const mounted = mountManagementApi(
    app,
    {
      db: suite.db,
      cfg: { nodeId: "00000000-0000-0000-0000-000000000000" },
      venueCfg,
      secureCookies: false,
      rpId: "localhost",
      origin: "http://localhost",
      accountMailMode: accountMailMode ?? (sink ? async () => "smtp" : undefined),
      assertAccountMailPrimary,
      accountActionRateLimiters,
      staffingEnabled,
      passwordThrottle,
      credentialKeyRing: { current: { version: 1, key: TOTP_KEY } },
      ...(google === undefined
        ? {}
        : {
            googleOidc: {
              clientId: "client.apps.googleusercontent.com",
              clientSecret: "secret",
              redirectUri: "http://localhost/management-api/google/callback",
            },
            googleCodeExchange: google.exchange,
          }),
    },
    log,
  );
  const flushMail = async (send?: MailTransport) => {
    await mounted.settle();
    await flushAccountMail(suite.db, {
      keyRing: { current: { version: 1, key: TOTP_KEY } },
      send,
      onMessage: sink,
      log,
    });
  };
  return Object.assign(app, mounted, { flushMail });
}

/** Returns only the session cookie pair; asserts the 200 so no caller carries an absent cookie. */
async function login(app: Hono, email: string, password = PASSWORD): Promise<string> {
  const res = await app.request("/management-api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie));
  return cookie;
}

async function countPersonsNamed(displayName: string): Promise<number> {
  const rows = await withTransaction(suite.db, async (tx) => {
    const r = await tx.execute<{ display_name: string }>(
      sql`select display_name from persons where display_name = ${displayName}`,
    );
    return r.rows;
  });
  return rows.length;
}

/** Holds the write lock until `release` is called; resolves once it is held. */
async function holdWriteLock(): Promise<{ release: () => Promise<void> }> {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  let holding!: () => void;
  const held = new Promise<void>((resolve) => (holding = resolve));
  const holder = withTransaction(suite.db, async () => {
    holding();
    await gate;
  });
  await held;
  return {
    release: async () => {
      open();
      await holder;
    },
  };
}

async function resetTokensFor(personId: string): Promise<number> {
  const rows = await suite.db.execute<{ id: string }>(
    sql`select id from account_actions
        where person_id = ${personId} and purpose = 'password_reset'`,
  );
  return rows.rows.length;
}

function requestReset(app: Hono, email: string | undefined): Promise<Response> {
  return Promise.resolve(
    app.request("/management-api/password-reset", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    }),
  );
}

function submitPassword(app: Hono, email: string, password: string) {
  return app.request("/management-api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

describe("Management API staff + session routes", () => {
  it("lets only one concurrent invitation claim a live display name", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const responses = await Promise.all([
      app.request("/management-api/staff", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify(invitationBody("Same till name", "first-same@example.test")),
      }),
      app.request("/management-api/staff", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify(invitationBody(" same till name ", "second-same@example.test")),
      }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const matching = await suite.db.execute<{ count: number }>(sql`
      select count(*) as count from persons
      where lower(display_name)='same till name'`);
    expect(matching.rows[0]!.count).toBe(1);
  });

  it("preserves one active admin when two admins concurrently demote themselves", async () => {
    const { managerId } = await setupVenue();
    await setBuiltInRoleForTest(suite.db, managerId, "admin");
    const app = mountApp();
    const ownerCookie = await login(app, "owner@example.test", "dashPass123");
    const managerCookie = await login(app, MANAGER_EMAIL);
    const owner = await suite.db.execute<{ id: string }>(
      sql`select id from persons where email='owner@example.test'`,
    );
    const edit = (id: string, cookie: string) =>
      app.request(`/management-api/staff/${id}`, {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          accessRoles: { roleIds: [builtIns.staff], expectedRoleIds: [builtIns.admin] },
        }),
      });
    const responses = await Promise.all([
      edit(owner.rows[0]!.id, ownerCookie),
      edit(managerId, managerCookie),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([204, 409]);
    const refused = responses.find((response) => response.status === 409)!;
    expect(await refused.json()).toMatchObject({ error: { code: "person.last_admin" } });
    const remaining = { rows: [{ count: 0 }] };
    for (const person of await suite.db
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.status, "active"))) {
      if ((await builtInRoleForTest(suite.db, person.id)) === "admin") remaining.rows[0]!.count++;
    }
    expect(remaining.rows[0]!.count).toBe(1);
  });
  it("links and then signs in with a configured Google account", async () => {
    await setupVenue();
    const exchange = vi
      .fn<typeof exchangeGoogleCode>()
      .mockResolvedValue({ subject: "google-subject-1" });
    const app = mountApp(undefined, undefined, {
      exchange,
    });
    const cookie = await login(app, MANAGER_EMAIL);
    const startLink = await app.request("/management-api/session/me/google", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(startLink.status).toBe(200);
    const linkUrl = new URL(
      ((await startLink.json()) as { authorizationUrl: string }).authorizationUrl,
    );
    const linked = await app.request(
      `/management-api/google/callback?state=${encodeURIComponent(linkUrl.searchParams.get("state")!)}&code=link-code`,
      { headers: { cookie: startLink.headers.get("set-cookie")!.split(";")[0]! } },
    );
    expect(linked.status).toBe(302);
    expect(linked.headers.get("location")).toBe("http://localhost/profile?google=linked");

    const startLogin = await app.request("/management-api/google/login", { method: "POST" });
    const loginUrl = new URL(
      ((await startLogin.json()) as { authorizationUrl: string }).authorizationUrl,
    );
    const signedIn = await app.request(
      `/management-api/google/callback?state=${encodeURIComponent(loginUrl.searchParams.get("state")!)}&code=login-code`,
      { headers: { cookie: startLogin.headers.get("set-cookie")!.split(";")[0]! } },
    );
    expect(signedIn.status).toBe(302);
    expect(signedIn.headers.get("location")).toBe("http://localhost/?login=google");
    expect(signedIn.headers.get("set-cookie")).toContain("waitron_management_session=");
    expect(exchange).toHaveBeenCalledTimes(2);
    expect(exchange.mock.calls[0]![1]).toMatchObject({
      code: "link-code",
      nonce: expect.any(String),
      verifier: expect.any(String),
    });
  });

  it("refuses a Google callback that did not start in the same browser", async () => {
    await setupVenue();
    const app = mountApp(undefined, undefined, {
      exchange: vi.fn<typeof exchangeGoogleCode>().mockResolvedValue({ subject: "google-subject" }),
    });
    const started = await app.request("/management-api/google/login", { method: "POST" });
    const url = new URL(((await started.json()) as { authorizationUrl: string }).authorizationUrl);
    const callback = await app.request(
      `/management-api/google/callback?state=${encodeURIComponent(url.searchParams.get("state")!)}&code=code`,
    );
    expect(callback.status).toBe(401);
    expect(await callback.json()).toEqual({ error: { code: "google.invalid", params: {} } });
  });

  it("backs off identically for wrong passwords and unknown emails, then clears after success", async () => {
    await setupVenue();
    let now = 0;
    const app = mountApp(
      undefined,
      createPasswordThrottle(() => now),
    );
    const attempt = (email: string, password = "wrong") =>
      app.request("/management-api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
    for (const email of [MANAGER_EMAIL, "unknown@example.com"]) {
      for (let i = 0; i < 4; i++) expect((await attempt(email)).status).toBe(401);
      const blocked = await attempt(` ${email.toUpperCase()} `);
      expect(blocked.status).toBe(429);
      expect(blocked.headers.get("set-cookie")).toBeNull();
      expect(await blocked.json()).toEqual({
        error: { code: "password.throttled", params: { retryAfterSeconds: 2 } },
      });
    }
    now = 2000;
    expect((await attempt(MANAGER_EMAIL, PASSWORD)).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await attempt(MANAGER_EMAIL)).status).toBe(401);
    expect((await attempt(MANAGER_EMAIL)).status).toBe(429);
  });

  it("does not count the expected authenticator transition as a failed password", async () => {
    await setupVenue();
    await withTransaction(suite.db, async (tx) => {
      await seedPersons(tx, {
        displayName: "Factor Manager",
        email: "factor@example.com",
        pinHash: fixturePinHash("1234"),
        passwordHash: fixturePasswordHash(PASSWORD),
        role: "manager",
        totpSecret: sealText(
          {
            current: {
              version: 1,
              key: TOTP_KEY,
            },
          },
          "totp",
          "JBSWY3DPEHPK3PXP",
        ),
      });
    });
    const finish = vi.fn();
    const app = mountApp(undefined, { begin: vi.fn(() => finish) });
    const response = await app.request("/management-api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "factor@example.com", password: PASSWORD }),
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: { code: "totp.required", params: {} } });
    expect(finish).toHaveBeenCalledWith("error");
  });

  it("login → list → create → verify persistence", async () => {
    await setupVenue();
    const app = mountApp();

    const loginRes = await app.request("/management-api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@example.test", password: "dashPass123" }),
    });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers.get("set-cookie")!.split(";")[0];
    expect(cookie).toMatch(/^waitron_management_session=/);

    const listed = await app.request("/management-api/staff", { headers: { cookie } });
    expect(listed.status).toBe(200);
    const people = (await listed.json()) as { displayName: string }[];
    expect(people.some((p) => p.displayName === "The Manager")).toBe(true);
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie));

    const created = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(invitationBody("Ada", "ada@x.com")),
    });
    expect(created.status).toBe(201);
    expect((await created.json()) as { id: string }).toHaveProperty("id");

    expect(await countPersonsNamed("Ada")).toBe(1);
  });

  it("rejects an unauthenticated staff list with 401", async () => {
    await setupVenue();
    const app = mountApp();

    const res = await app.request("/management-api/staff");
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management_session.required" },
    });
  });

  it("rejects a wrong password with 401 and sets no cookie", async () => {
    await setupVenue();
    const app = mountApp();

    const res = await app.request("/management-api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: MANAGER_EMAIL, password: "wrong password" }),
    });
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "password.invalid" },
    });
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("refuses staff-role creation with 403", async () => {
    await setupVenue();
    const app = mountApp();

    // The staff-role person CAN log in (login checks the credential, not the role)…
    const cookie = await login(app, STAFF_EMAIL);
    // …but holds no `person.manage`, so creating a person is refused before any write.
    const res = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(invitationBody("Nope", "nope@x.com")),
    });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });
    expect(await countPersonsNamed("Nope")).toBe(0);
  });

  it("logs out — ends the session, clears the cookie, and a reused cookie is refused", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);

    expect((await app.request("/management-api/staff", { headers: { cookie } })).status).toBe(200);

    const out = await app.request("/management-api/session", {
      method: "DELETE",
      headers: { cookie },
    });
    expect(out.status).toBe(204);
    expect(out.headers.get("set-cookie")).toMatch(/waitron_management_session=;/);

    const after = await app.request("/management-api/staff", { headers: { cookie } });
    expect(after.status).toBe(401);
  });

  it("logout with no cookie is idempotent (204)", async () => {
    await setupVenue();
    const app = mountApp();

    const res = await app.request("/management-api/session", { method: "DELETE" });
    expect(res.status).toBe(204);
  });

  it("serves the unauthenticated pre-login roster", async () => {
    await setupVenue();
    const app = mountApp();

    const res = await app.request("/management-api/staff-roster");
    expect(res.status).toBe(200);
    const roster = (await res.json()) as { personId: string; displayName: string }[];
    expect(roster.map((r) => r.displayName)).toEqual(
      expect.arrayContaining(["The Manager", "The Clerk"]),
    );
    for (const entry of roster) {
      expect(Object.keys(entry).sort()).toEqual(["displayName", "personId"]);
    }
  });

  it("requires an email when creating a person", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const res = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(invitationBody("No email", undefined)),
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { params: { field: string } } }).toMatchObject({
      error: { params: { field: "email" } },
    });
    expect(await countPersonsNamed("No email")).toBe(0);
  });

  it("emails a setup code after creating a person", async () => {
    const sent: Parameters<MailSink>[0][] = [];
    await setupVenue();
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const res = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(invitationBody("Invited", "invited@x.com")),
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ invitationSent: true });
    await app.flushMail();
    expect(sent).toHaveLength(1);
    expect(sent[0]).not.toHaveProperty("token");
    expect(sent[0]).toMatchObject({
      purpose: "invitation",
      email: "invited@x.com",
      displayName: "Invited",
    });
    expect(sent[0]!.actionUrl).toBe("http://localhost");
    expect(sent[0]!.code).toMatch(/^\d{6}$/);
  });

  it("sends only the invitation to a person invited with two roles", async () => {
    const sent: Parameters<MailSink>[0][] = [];
    await setupVenue();
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const res = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(
        invitationBody("Anna", "ana@x.com", { roleIds: [builtIns.staff, builtIns.supervisor] }),
      ),
    });
    expect(res.status).toBe(201);
    expect((await suite.db.select().from(outgoingMail)).map((mail) => mail.kind)).toEqual([
      "account_action",
    ]);
    await app.flushMail();
    expect(sent).toHaveLength(1);
  });

  it("requests and completes a password reset without revealing unknown emails", async () => {
    const sent: Parameters<MailSink>[0][] = [];
    const { staffId } = await setupVenue();
    const check = vi
      .fn((): void => {
        throw new AppError("account_action.rate_limited", {});
      })
      .mockImplementationOnce(() => {});
    const app = mountApp(
      async (message) => {
        sent.push(message);
        return "sent";
      },
      undefined,
      undefined,
      noopLog,
      undefined,
      undefined,
      { passwordReset: createAccountActionRateLimiter(), completion: { check } },
    );
    expect((await requestReset(app, "unknown@x.com")).status).toBe(202);
    await app.flushMail();
    expect(sent).toHaveLength(0);

    expect((await requestReset(app, STAFF_EMAIL)).status).toBe(202);
    await app.flushMail();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.purpose).toBe("password_reset");
    expect((await requestReset(app, `  ${STAFF_EMAIL.toUpperCase()}  `)).status).toBe(202);
    await app.flushMail();
    expect(sent).toHaveLength(1);
    const code = sent[0]!.code;
    expect(code).toEqual(expect.stringMatching(/^[2-9A-HJKMNP-Z]{4}(?:-[2-9A-HJKMNP-Z]{4}){2}$/));
    const checked = await submitPassword(app, STAFF_EMAIL, code!.toLowerCase().replaceAll("-", ""));
    expect(checked.status).toBe(200);
    expect(await checked.json()).toEqual({ changeRequired: "password_reset" });
    expect(checked.headers.get("set-cookie")).toBeNull();
    await login(app, STAFF_EMAIL);
    await withTransaction(suite.db, (tx) =>
      tx
        .update(persons)
        .set({
          totpSecret: sealText(
            { current: { version: 1, key: TOTP_KEY } },
            "totp",
            "JBSWY3DPEHPK3PXP",
          ),
        })
        .where(eq(persons.id, staffId)),
    );
    const completed = await app.request("/management-api/account-actions/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: STAFF_EMAIL,
        code,
        purpose: "password_reset",
        password: "a replacement password",
      }),
    });
    expect(completed.status).toBe(200);
    expect(await completed.json()).toEqual({ personId: staffId, authenticated: false });
    expect(completed.headers.get("set-cookie")).toContain("waitron_management_session=; Max-Age=0");
    const next = await submitPassword(app, STAFF_EMAIL, "a replacement password");
    expect(next.status).toBe(401);
    expect(await next.json()).toEqual({ error: { code: "totp.required", params: {} } });
    expect(next.headers.get("set-cookie")).toBeNull();
  });

  it("sets a first dashboard password by code after a manager sets the invitee's PIN", async () => {
    const { managerId } = await setupVenue();
    const sent: Parameters<MailSink>[0][] = [];
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    const email = "invitee@example.test";
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const invited = await app.request("/management-api/staff", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(invitationBody("Invitee", email)),
    });
    expect(invited.status).toBe(201);
    const { id: personId } = (await invited.json()) as { id: string };
    await app.flushMail();
    const code = sent[0]!.code;
    expect(code).toMatch(/^\d{6}$/);
    const pinHash = fixturePinHash("4321");
    await withTransaction(suite.db, (tx) =>
      setManagerPin(tx, { actorId: managerId, personId, pinHash }),
    );

    const roster = await app.request("/management-api/staff", { headers: { cookie } });
    expect(await roster.json()).toContainEqual(
      expect.objectContaining({ personId, status: "active" }),
    );
    const complete = (body: Record<string, unknown>) =>
      app.request("/management-api/account-actions/complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const oldInvitation = await complete({
      email,
      code,
      purpose: "invitation",
      password: PASSWORD,
      pin: "1234",
    });
    expect(oldInvitation.status).toBe(400);
    expect(await oldInvitation.json()).toMatchObject({ error: { code: "account_action.invalid" } });

    expect((await requestReset(app, email)).status).toBe(202);
    await app.flushMail();
    expect(sent[1]).toMatchObject({
      purpose: "password_reset",
      email,
      code: expect.stringMatching(/^[2-9A-HJKMNP-Z]{4}(?:-[2-9A-HJKMNP-Z]{4}){2}$/),
    });
    const saved = await complete({
      purpose: "password_reset",
      email,
      code: sent[1]!.code,
      password: PASSWORD,
    });
    expect(saved.status).toBe(200);
    await login(app, email);
    const [person] = await suite.db.select().from(persons).where(eq(persons.id, personId));
    expect(person?.pinHash).toBe(pinHash);
  });

  it("keeps ordinary failures when a temporary password opens New password", async () => {
    await setupVenue();
    const sent: AccountEmail[] = [];
    const app = mountApp(
      async (message) => {
        sent.push(message);
        return "sent";
      },
      createPasswordThrottle(() => 0),
    );
    await requestReset(app, STAFF_EMAIL);
    await app.flushMail();
    for (let i = 0; i < 3; i++)
      expect((await submitPassword(app, STAFF_EMAIL, "wrong")).status).toBe(401);
    expect(await (await submitPassword(app, STAFF_EMAIL, sent[0]!.code)).json()).toEqual({
      changeRequired: "password_reset",
    });
    expect((await submitPassword(app, STAFF_EMAIL, "wrong")).status).toBe(401);
    expect((await submitPassword(app, STAFF_EMAIL, "wrong")).status).toBe(429);
  });

  it("keeps the ordinary wait separate from a pending reset and its own limit", async () => {
    await setupVenue();
    const sent: AccountEmail[] = [];
    const app = mountApp(
      async (message) => {
        sent.push(message);
        return "sent";
      },
      {
        begin() {
          throw new AppError("password.throttled", { retryAfterSeconds: 2 });
        },
      },
    );
    await requestReset(app, STAFF_EMAIL);
    await app.flushMail();
    const code = sent[0]!.code;
    const wrong = code === "AAAA-BBBB-CCCC" ? "DDDD-EEEE-FFFF" : "AAAA-BBBB-CCCC";
    const refusal = async (email: string, value: string) => {
      const response = await submitPassword(app, email, value);
      expect(response.status).toBe(429);
      expect(await response.json()).toEqual({
        error: { code: "password.throttled", params: { retryAfterSeconds: 2 } },
      });
    };
    await refusal(MANAGER_EMAIL, wrong);
    await refusal("unknown@example.test", wrong);
    await refusal(STAFF_EMAIL, wrong);
    const accepted = await submitPassword(app, STAFF_EMAIL, code);
    expect(await accepted.json()).toEqual({ changeRequired: "password_reset" });
    expect(accepted.headers.get("set-cookie")).toBeNull();
    for (let i = 1; i < 5; i++) await refusal(STAFF_EMAIL, wrong);
    await refusal(STAFF_EMAIL, code);
    expect(suite.db.all(sql`select count from password_reset_attempts`)).toEqual([{ count: 5 }]);
  });

  it("does not start a reset wait when no temporary password has been issued", async () => {
    await setupVenue();
    const app = mountApp(async () => "sent");
    for (const email of [STAFF_EMAIL, "unknown@example.test"]) {
      const response = await submitPassword(app, email, "AAAA-BBBB-CCCC");
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: { code: "password.invalid", params: {} } });
    }
    expect(suite.db.all(sql`select count from password_reset_attempts`)).toEqual([]);
  });

  it("applies the ordinary wait to wrong passwords shaped like temporary passwords", async () => {
    await setupVenue();
    const app = mountApp(
      undefined,
      createPasswordThrottle(() => 0),
    );
    for (const email of [STAFF_EMAIL, "unknown@example.test"]) {
      for (let i = 0; i < 4; i++)
        expect((await submitPassword(app, email, "sunnybeach22")).status).toBe(401);
      expect((await submitPassword(app, email, "sunnybeach22")).status).toBe(429);
    }
  });

  it("commits the fifth temporary password refusal before answering and keeps ordinary login available", async () => {
    await setupVenue();
    const sent: AccountEmail[] = [];
    let now = 0;
    const app = mountApp(
      async (message) => {
        sent.push(message);
        return "sent";
      },
      createPasswordThrottle(() => now),
    );
    expect((await requestReset(app, STAFF_EMAIL)).status).toBe(202);
    await app.flushMail();
    const code = sent[0]!.code!;
    const wrong = code === "AAAA-BBBB-CCCC" ? "DDDD-EEEE-FFFF" : "AAAA-BBBB-CCCC";
    for (let attempt = 0; attempt < 5; attempt++) {
      now += 60_000;
      const response = await submitPassword(app, STAFF_EMAIL, wrong);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: { code: "password.invalid", params: {} } });
    }
    now += 60_000;
    const blocked = await submitPassword(app, ` ${STAFF_EMAIL.toUpperCase()} `, code);
    expect(blocked.status).toBe(401);
    expect(await blocked.json()).toEqual({ error: { code: "password.invalid", params: {} } });
    expect(blocked.headers.get("set-cookie")).toBeNull();
    const queued = await suite.db.select().from(outgoingMail);
    const fresh = mountApp(async () => "sent");
    const resend = await requestReset(fresh, STAFF_EMAIL);
    const unknown = await requestReset(fresh, "unknown@example.test");
    expect(resend.status).toBe(202);
    expect(unknown.status).toBe(resend.status);
    expect(await resend.text()).toBe("");
    expect(await unknown.text()).toBe("");
    expect([...resend.headers]).toEqual([...unknown.headers]);
    await fresh.settle();
    expect(await suite.db.select().from(outgoingMail)).toEqual(queued);
    now += 60_000;
    await login(app, STAFF_EMAIL);
    for (const password of ["K7MQ-4XPD-9RTW", "12345678"]) {
      await suite.db
        .update(persons)
        .set({ passwordHash: fixturePasswordHash(password) })
        .where(eq(persons.email, STAFF_EMAIL));
      await login(app, STAFF_EMAIL, password);
    }
  });

  it("refuses six digits the same way when no temporary password has been sent", async () => {
    await setupVenue();
    const app = mountApp();
    for (const email of [STAFF_EMAIL, "unknown@example.test"]) {
      const response = await submitPassword(app, email, "123456");
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: { code: "password.invalid", params: {} } });
      expect(response.headers.get("set-cookie")).toBeNull();
    }
  });

  it("uses the same recovery acknowledgement for pending and unknown accounts", async () => {
    const sent: Parameters<MailSink>[0][] = [];
    const { staffId } = await setupVenue();
    await suite.db.execute(
      sql`update persons set status = 'pending', password_hash = null, pin_hash = null where id = ${staffId}`,
    );
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    const request = (email: string) =>
      app.request("/management-api/password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
    const unknown = await request("unknown@x.com");
    const pending = await request(STAFF_EMAIL);
    expect(pending.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(await pending.text()).toBe(await unknown.text());
    expect(pending.headers.get("set-cookie")).toBeNull();
    await app.settle();
    await app.flushMail();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      purpose: "invitation",
      email: STAFF_EMAIL,
      code: expect.stringMatching(/^\d{6}$/),
    });
    const repeated = await request(` ${STAFF_EMAIL.toUpperCase()} `);
    expect(repeated.status).toBe(202);
    await app.settle();
    await app.flushMail();
    expect(sent).toHaveLength(1);
    const completion = await app.request("/management-api/account-actions/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        purpose: "invitation",
        email: STAFF_EMAIL,
        code: sent[0]!.code,
        password: PASSWORD,
        pin: "4321",
      }),
    });
    expect(completion.status).toBe(200);
    expect(await completion.json()).toEqual({ personId: staffId, authenticated: true });
    expect(completion.headers.get("set-cookie")).toMatch(/^waitron_management_session=[^;]+;/);
  });

  it("answers a known address's reset request while another transaction holds the write lock", async () => {
    const sent: Parameters<MailSink>[0][] = [];
    await setupVenue();
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    const lock = await holdWriteLock();
    try {
      const answered = await Promise.race([
        requestReset(app, STAFF_EMAIL).then((response) => response.status),
        new Promise((resolve) => setTimeout(() => resolve("still waiting"), 2_000)),
      ]);
      expect(answered).toBe(202);
      expect(sent).toEqual([]);
    } finally {
      await lock.release();
    }
    await app.flushMail();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ purpose: "password_reset", email: STAFF_EMAIL });
  });

  it("refuses a reset the box cannot email while another transaction holds the write lock", async () => {
    await setupVenue();
    const app = mountApp(undefined, undefined, undefined, noopLog, async () => "unconfigured");
    const lock = await holdWriteLock();
    try {
      const answered = await Promise.race([
        requestReset(app, STAFF_EMAIL).then((response) => response.status),
        new Promise((resolve) => setTimeout(() => resolve("still waiting"), 2_000)),
      ]);
      expect(answered).toBe(409);
    } finally {
      await lock.release();
    }
  });

  it("settles an answered reset only once its mail row is written", async () => {
    const { staffId } = await setupVenue();
    const app = mountApp(async () => "sent");
    const lock = await holdWriteLock();
    let settled = false;
    let settling: Promise<void> | undefined;
    try {
      expect((await requestReset(app, STAFF_EMAIL)).status).toBe(202);
      settling = app.settle().then(() => {
        settled = true;
      });
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
      expect(settled).toBe(false);
    } finally {
      await lock.release();
    }
    await settling;
    expect(await resetTokensFor(staffId)).toBe(0);
    expect(suite.db.all(sql`select id from outgoing_mail where person_id=${staffId}`)).toHaveLength(
      1,
    );
  });

  it("answers 202 and logs when a known address's reset cannot be written", async () => {
    const sent: Parameters<MailSink>[0][] = [];
    const log = vi.fn<Logger>();
    await setupVenue();
    await suite.db.execute(sql`
      create trigger refuse_account_action before insert on outgoing_mail
      begin select raise(abort, 'refused for the test'); end
    `);
    try {
      const app = mountApp(
        async (message) => {
          sent.push(message);
          return "sent";
        },
        undefined,
        undefined,
        log,
      );
      const response = await app.request("/management-api/password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: STAFF_EMAIL }),
      });
      expect(response.status).toBe(202);
      await vi.waitFor(() =>
        expect(log).toHaveBeenCalledWith("error", "account_action.request_failed", {
          errorCode: "unknown",
        }),
      );
      expect(sent).toEqual([]);
    } finally {
      await suite.db.execute(sql`drop trigger refuse_account_action`);
    }
  });

  it("settles, and settles again, when logging a refused reset write throws", async () => {
    await setupVenue();
    const log = vi.fn<Logger>((_level, event) => {
      if (event === "account_action.request_failed") throw new Error("log sink failed");
    });
    await suite.db.execute(sql`
      create trigger refuse_account_action before insert on outgoing_mail
      begin select raise(abort, 'refused for the test'); end
    `);
    try {
      const app = mountApp(async () => "sent", undefined, undefined, log);
      expect((await requestReset(app, STAFF_EMAIL)).status).toBe(202);
      await expect(app.settle()).resolves.toBeUndefined();
      expect(log).toHaveBeenCalledWith("error", "account_action.request_failed", {
        errorCode: "unknown",
      });
      await expect(app.settle()).resolves.toBeUndefined();
    } finally {
      await suite.db.execute(sql`drop trigger refuse_account_action`);
    }
  });

  it("leaves an invitation pending when Save receives the wrong code", async () => {
    const { staffId } = await setupVenue();
    const issued = await withTransaction(suite.db, async (tx) => {
      await tx
        .update(persons)
        .set(withFoldedPersonChanges({ status: "pending", passwordHash: null, pinHash: null }))
        .where(eq(persons.id, staffId));
      return issueAccountAction(tx, {
        personId: staffId,
        purpose: "invitation",
        keyRing: { current: { version: 1, key: TOTP_KEY } },
      });
    });
    const app = mountApp();
    const response = await app.request("/management-api/account-actions/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        purpose: "invitation",
        email: issued.email,
        code: issued.code === "000000" ? "111111" : "000000",
        password: "a replacement password",
        pin: "4321",
      }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "account_action.invalid", params: {} },
    });
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(
      suite.db.get(sql`select status, password_hash, pin_hash from persons where id = ${staffId}`),
    ).toEqual({ status: "pending", password_hash: null, pin_hash: null });
    expect(suite.db.get(sql`select used_at from account_actions where id = ${issued.id}`)).toEqual({
      used_at: null,
    });
    expect(
      suite.db.all(sql`select id from dashboard_sessions where person_id = ${staffId}`),
    ).toEqual([]);
  });

  it("completes a coded invitation and allows admin resends for pending accounts", async () => {
    const sent: Parameters<MailSink>[0][] = [];
    await setupVenue();
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const created = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(invitationBody("Pending", "pending-inspect@x.com")),
    });
    expect(created.status).toBe(201);
    await app.flushMail();
    const original = sent[0]!;
    expect(original.code).toMatch(/^\d{6}$/);

    const completed = await app.request("/management-api/account-actions/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: original.email,
        code: original.code,
        purpose: "invitation",
        password: "a replacement password",
        pin: "4321",
      }),
    });
    expect(completed.status).toBe(200);
    expect(completed.headers.get("set-cookie")).toContain("waitron_management_session=");

    const secondCreated = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(invitationBody("Pending Again", "pending-resend@x.com")),
    });
    expect(secondCreated.status).toBe(201);
    const secondId = ((await secondCreated.json()) as { id: string }).id;
    const resent = await app.request(`/management-api/staff/${secondId}/invitation`, {
      method: "POST",
      headers: { cookie },
    });
    expect(resent.status).toBe(200);
    expect(await resent.json()).toEqual({ invitationSent: true, delivery: "queued" });
    await app.flushMail();
    expect(sent).toHaveLength(3);
    expect(sent[2]!.email).toBe("pending-resend@x.com");
    expect(sent[2]!.code).toMatch(/^\d{6}$/);
  });

  it("creates a person with an email and lists it back", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, "owner@example.test", "dashPass123");

    const created = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(invitationBody("Owner", "owner@x.com", { roleIds: [builtIns.manager] })),
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    const listed = await app.request("/management-api/staff", { headers: { cookie } });
    const people = (await listed.json()) as { personId: string; email: string | null }[];
    expect(people.find((p) => p.personId === id)?.email).toBe("owner@x.com");
  });

  it("saves details and both role lists together or leaves all three alone", async () => {
    const { staffId } = await setupVenue();
    const role = await withTransaction(suite.db, (tx) => createStarterStaffRole(tx, "Host"));
    const app = mountApp();
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const headers = { "content-type": "application/json", cookie };
    const edit = (expectedStaffRoleIds: string[]) =>
      app.request(`/management-api/staff/${staffId}`, {
        method: "PUT",
        headers,
        body: JSON.stringify({
          ...invitationBody("New clerk", STAFF_EMAIL),
          accessRoles: { roleIds: [builtIns.supervisor], expectedRoleIds: [builtIns.staff] },
          staffRoles: { staffRoleIds: [role], expectedStaffRoleIds },
        }),
      });
    const check = async (displayName: string, access: string, holders: string[]) => {
      const result = await app.request("/management-api/staff", { headers });
      expect(await result.json()).toContainEqual(
        expect.objectContaining({ personId: staffId, displayName, roleIds: [access] }),
      );
      expect(await withTransaction(suite.db, listStaffRoles)).toContainEqual(
        expect.objectContaining({ id: role, holderIds: holders }),
      );
    };
    const stale = await edit([role]);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: { code: "person.job_roles_changed" } });
    await check("The Clerk", builtIns.staff, []);
    await suite.db
      .update(persons)
      .set({ email: null, emailFolded: null })
      .where(eq(persons.id, staffId));
    expect((await edit([await ensureFixtureJobRole(suite.db)])).status).toBe(204);
    await check("New clerk", builtIns.supervisor, [staffId]);
    expect(
      suite.db.all(
        sql`select id from outgoing_mail where person_id=${staffId} and kind='role_membership_changed'`,
      ),
    ).toHaveLength(2);
  });

  it.each(["email", "roles", "both"])(
    "checks my rights before my own changes take effect (%s)",
    async (change) => {
      const { managerId } = await setupVenue();
      await setBuiltInRoleForTest(suite.db, managerId, "admin");
      const role = await withTransaction(suite.db, (tx) => createStarterStaffRole(tx, "Host"));
      const app = mountApp();
      const cookie = await login(app, MANAGER_EMAIL);
      await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie));
      const email = change === "roles" ? MANAGER_EMAIL : "my-new@example.test";
      const result = await app.request(`/management-api/staff/${managerId}`, {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          ...invitationBody("Edited", email),
          ...(change === "email"
            ? {}
            : { accessRoles: { roleIds: [builtIns.staff], expectedRoleIds: [builtIns.admin] } }),
          staffRoles: {
            staffRoleIds: [role],
            expectedStaffRoleIds: [await ensureFixtureJobRole(suite.db)],
          },
        }),
      });
      expect(result.status, await result.text()).toBe(204);
      expect(await builtInRoleForTest(suite.db, managerId)).toBe(
        change === "email" ? "admin" : "staff",
      );
      expect(await withTransaction(suite.db, listStaffRoles)).toContainEqual(
        expect.objectContaining({ id: role, holderIds: [managerId] }),
      );
      expect(await suite.db.select().from(persons).where(eq(persons.id, managerId))).toMatchObject([
        { displayName: "Edited", email },
      ]);
      if (change !== "roles")
        expect((await app.request("/management-api/staff", { headers: { cookie } })).status).toBe(
          401,
        );
    },
  );

  it("assigns staff roles on invitation and leaves no account for a missing role", async () => {
    await setupVenue();
    const role = await withTransaction(suite.db, (tx) => createStarterStaffRole(tx, "Host"));
    const app = mountApp();
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const invite = (id: string) =>
      app.request("/management-api/staff", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify(invitationBody("Host", "host@example.test", { staffRoleIds: [id] })),
      });
    expect((await invite(randomUUID())).status).toBe(400);
    const created = await invite(role);
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    expect(await withTransaction(suite.db, listStaffRoles)).toContainEqual(
      expect.objectContaining({ id: role, holderIds: [id] }),
    );
  });

  it("edits staff roles alone only with schedule permission and staffing running", async () => {
    const { staffId } = await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const role = await withTransaction(suite.db, (tx) => createStarterStaffRole(tx, "Host"));
    const expectedStaffRoleIds = [await ensureFixtureJobRole(suite.db)];
    const edit = (
      server: Hono,
      session = cookie,
      staffRoles: unknown = { staffRoleIds: [role], expectedStaffRoleIds },
    ) =>
      server.request(`/management-api/staff/${staffId.toUpperCase()}`, {
        method: "PUT",
        headers: { "content-type": "application/json", cookie: session },
        body: JSON.stringify({ staffRoles }),
      });
    const disabled = mountApp(
      undefined,
      undefined,
      undefined,
      noopLog,
      undefined,
      undefined,
      undefined,
      false,
    );
    expect((await edit(disabled)).status).toBe(400);
    expect((await edit(app, "")).status).toBe(401);
    for (const bad of [
      { staffRoleIds: null, expectedStaffRoleIds: [] },
      { staffRoleIds: [], expectedStaffRoleIds: "no" },
    ])
      expect((await edit(app, cookie, bad)).status).toBe(400);
    expect((await edit(app)).status).toBe(204);
    await suite.db
      .update(roles)
      .set({
        permissions: defaultPermissionsFor("manager").filter((p) => p !== "schedule.manage"),
      })
      .where(eq(roles.builtInKey, "manager"));
    const refused = await edit(app);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "schedule.manage" } },
    });
  });

  it("PUT saves a complete administrative edit atomically", async () => {
    const { staffId } = await setupVenue();
    const app = mountApp();
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const details = {
      displayName: "Grace",
      firstNames: "Grace Brewster",
      lastNames: "Hopper",
      telephone: "+1 222 333 4444",
      email: "grace@example.com",
      status: "active",
      locale: "es-ES",
    };
    const saved = await app.request(`/management-api/staff/${staffId}`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(details),
    });
    expect(saved.status).toBe(204);
    const listed = await app.request("/management-api/staff", { headers: { cookie } });
    const people = (await listed.json()) as ({ personId: string } & typeof details)[];
    expect(people.find((person) => person.personId === staffId)).toMatchObject({
      ...details,
      roleIds: [builtIns.staff],
    });
    for (const locale of [true, 42, [], {}]) {
      const refused = await app.request(`/management-api/staff/${staffId}`, {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ ...details, locale }),
      });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "locale" } },
      });
    }
    for (const [locale, expected] of [
      [undefined, "es-ES"],
      [null, null],
    ] as const) {
      const saved = await app.request(`/management-api/staff/${staffId}`, {
        method: "PUT",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ ...details, locale }),
      });
      expect(saved.status).toBe(204);
      const reread = await app.request("/management-api/staff", { headers: { cookie } });
      const rows = (await reread.json()) as { personId: string; locale: string | null }[];
      expect(rows.find((p) => p.personId === staffId)?.locale).toBe(expected);
    }
  });

  it("create with a duplicate email → 409 person.email_taken, no row lands", async () => {
    // The seeded manager already holds MANAGER_EMAIL.
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, "owner@example.test", "dashPass123");

    const res = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(invitationBody("Dup", MANAGER_EMAIL)),
    });
    expect(res.status).toBe(409);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "person.email_taken" },
    });
    expect(await countPersonsNamed("Dup")).toBe(0);
  });

  it("create with a malformed email → 400 person.email_invalid, no row lands", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, "owner@example.test", "dashPass123");

    const res = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(invitationBody("Bad", "not-an-email")),
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "person.email_invalid" },
    });
    expect(await countPersonsNamed("Bad")).toBe(0);
  });

  it("refuses an invitation with an unknown access role before creating a person", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const unknownRoleId = randomUUID();
    const response = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(
        invitationBody("Unknown role", "unknown-role@example.test", { roleIds: [unknownRoleId] }),
      ),
    });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: { code: "role.not_found", params: { roleId: unknownRoleId } },
    });
    expect(await countPersonsNamed("Unknown role")).toBe(0);
  });

  it("create with a non-string email → 400 management.request_invalid (field email)", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);

    const badCreate = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(invitationBody("Nope", 123)),
    });
    expect(badCreate.status).toBe(400);
    expect(
      (await badCreate.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({ error: { code: "management.request_invalid", params: { field: "email" } } });
    expect(await countPersonsNamed("Nope")).toBe(0);
  });

  it("resets a PIN without allowing the administrator to choose its replacement", async () => {
    const { staffId } = await setupVenue();
    const app = mountApp();
    const cookie = await login(app, "owner@example.test", "dashPass123");

    const resetPin = await app.request(`/management-api/staff/${staffId}/reset-pin`, {
      method: "POST",
      headers: { cookie },
    });
    expect(resetPin.status).toBe(204);
    const row = await suite.db.execute<{ pin_hash: string | null }>(
      sql`select pin_hash from persons where id = ${staffId}`,
    );
    expect(row.rows[0]!.pin_hash).toBeNull();
  });

  it("reset login clears credentials, moves the user to Pending, and sends a new invitation", async () => {
    const sent: Parameters<MailSink>[0][] = [];
    const { staffId } = await setupVenue();
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const reset = await app.request(`/management-api/staff/${staffId}/reset-login`, {
      method: "POST",
      headers: { cookie },
    });
    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual({ invitationSent: true, delivery: "queued" });
    await app.flushMail();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ purpose: "invitation", email: STAFF_EMAIL });
    const row = await suite.db.execute<{
      status: string;
      pin_hash: string | null;
      password_hash: string | null;
    }>(sql`select status, pin_hash, password_hash from persons
           where id = ${staffId}`);
    expect(row.rows[0]).toEqual({ status: "pending", pin_hash: null, password_hash: null });
    const repeated = await app.request(`/management-api/staff/${staffId}/reset-login`, {
      method: "POST",
      headers: { cookie },
    });
    expect(await repeated.json()).toEqual({ invitationSent: false });
    expect(
      suite.db.all(sql`select used_at from account_actions
      where person_id=${staffId}`),
    ).toEqual([{ used_at: expect.any(String) }]);
    await app.flushMail();
    expect(sent).toHaveLength(1);
  });

  it("reset login revokes access even just after an invitation was queued", async () => {
    const { staffId } = await setupVenue();
    const app = mountApp(async () => "sent");
    const cookie = await login(app, "owner@example.test", "dashPass123");
    await login(app, STAFF_EMAIL);
    const deviceId = await seedSessionDevice(suite.db);
    await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId, personId: staffId, pin: "1234" }),
    );
    const invitation = await app.request(`/management-api/staff/${staffId}/invitation`, {
      method: "POST",
      headers: { cookie },
    });
    expect(await invitation.json()).toEqual({ invitationSent: true, delivery: "queued" });
    await suite.db.insert(accountActions).values({
      personId: staffId,
      purpose: "password_reset",
      codeHash: "a".repeat(64),
      codeExpiresAt: "2099-01-01T00:00:00.000Z",
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
    const queuedBefore = await suite.db.select().from(outgoingMail);
    expect(queuedBefore).toHaveLength(1);
    expect(
      suite.db.all(sql`select used_at from account_actions
      where person_id=${staffId}`),
    ).toEqual([{ used_at: null }]);

    const reset = await app.request(`/management-api/staff/${staffId}/reset-login`, {
      method: "POST",
      headers: { cookie },
    });
    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual({ invitationSent: false });
    expect(
      suite.db.all(sql`select status, password_hash, pin_hash from persons
      where id=${staffId}`),
    ).toEqual([{ status: "pending", password_hash: null, pin_hash: null }]);
    expect(
      suite.db.all(sql`select ended_at from till_sessions where person_id=${staffId}`),
    ).toEqual([{ ended_at: expect.any(String) }]);
    expect(suite.db.all(sql`select id from dashboard_sessions where person_id=${staffId}`)).toEqual(
      [],
    );
    expect(
      suite.db.all(sql`select used_at from account_actions
      where person_id=${staffId}`),
    ).toEqual([{ used_at: expect.any(String) }]);
    expect(await suite.db.select().from(outgoingMail)).toEqual(queuedBefore);
  });

  it("screens malformed bodies and ids on the gated write routes", async () => {
    const { staffId } = await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);

    const badCreate = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ displayName: "No role or pin" }),
    });
    expect(badCreate.status).toBe(400);
    expect((await badCreate.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });

    // The retired direct-password route remains unavailable.
    const badPw = await app.request(`/management-api/staff/${staffId}/password`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ password: null }),
    });
    expect(badPw.status).toBe(404);

    // A non-UUID id on the credential routes → person.not_found (404).
    const resetBadId = await app.request("/management-api/staff/not-a-uuid/reset-pin", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ pin: "1111" }),
    });
    expect(resetBadId.status).toBe(404);
    const pwBadId = await app.request("/management-api/staff/not-a-uuid/password", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ password: "some password" }),
    });
    expect(pwBadId.status).toBe(404);
  });

  it("refuses a login with an unknown email as password.invalid (leaking no field)", async () => {
    await setupVenue();
    const app = mountApp();

    // An unknown email gets the same `password.invalid` as a wrong password.
    const res = await app.request("/management-api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "ghost@x.com", password: PASSWORD }),
    });
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "password.invalid" },
    });
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  // A literal JSON `null` body is read as `{}` (`readJsonBody`), so each route answers its own 4xx
  // rather than a 500.

  it("login with a null JSON body → 401 password.invalid, no cookie", async () => {
    await setupVenue();
    const app = mountApp();

    const res = await app.request("/management-api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "null",
    });
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "password.invalid" },
    });
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("login with a non-string totp → 401 password.invalid (screened before loginManager)", async () => {
    await setupVenue();
    const log = vi.fn();
    const app = mountApp(undefined, undefined, undefined, log);

    // The manager is not TOTP-enrolled, so without the route's screen `loginManager` would ignore
    // `totp` and sign in.
    const res = await app.request("/management-api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: MANAGER_EMAIL, password: PASSWORD, totp: 123 }),
    });
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "password.invalid" },
    });
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(log).toHaveBeenCalledWith(
      "warn",
      "password.invalid",
      expect.objectContaining({ logReason: "malformed" }),
    );
  });

  it("create with a null JSON body → 400 management.request_invalid", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);

    const res = await app.request("/management-api/staff", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: "null",
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("reset-pin accepts no body while the retired password route remains unavailable", async () => {
    const { staffId } = await setupVenue();
    const app = mountApp();
    const cookie = await login(app, "owner@example.test", "dashPass123");

    const resetPin = await app.request(`/management-api/staff/${staffId}/reset-pin`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: "null",
    });
    expect(resetPin.status).toBe(204);

    const setPw = await app.request(`/management-api/staff/${staffId}/password`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: "null",
    });
    expect(setPw.status).toBe(404);
  });

  it("maps an unparseable request body to the route's own 4xx (guarded parse, never a 500)", async () => {
    const { staffId } = await setupVenue();
    const app = mountApp();

    // `readJsonBody` reads an unparseable body as `{}`, as it does a JSON `null`.
    const malformedHeaders = { "content-type": "application/json" };

    const loginRes = await app.request("/management-api/session", {
      method: "POST",
      headers: malformedHeaders,
      body: "{ not json",
    });
    expect(loginRes.status).toBe(401);
    expect((await loginRes.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "password.invalid" },
    });
    expect(loginRes.headers.get("set-cookie")).toBeNull();

    const cookie = await login(app, MANAGER_EMAIL);
    const create = await app.request("/management-api/staff", {
      method: "POST",
      headers: { ...malformedHeaders, cookie },
      body: "{ not json",
    });
    expect(create.status).toBe(400);
    expect((await create.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });

    // The retired partial-edit route stays unavailable.
    const patch = await app.request(`/management-api/staff/${staffId}`, {
      method: "PATCH",
      headers: { ...malformedHeaders, cookie },
      body: "{ not json",
    });
    expect(patch.status).toBe(404);
  });
});

async function getReceiptOverHttp(
  app: Hono,
  cookie: string,
): Promise<{ receipt: unknown; venueAddress: string[] }> {
  const res = await app.request(await receiptPath(), { headers: { cookie } });
  expect(res.status).toBe(200);
  return (await res.json()) as { receipt: unknown; venueAddress: string[] };
}

const RECEIPT_POLICY = { printTradingName: true } as const;
async function receiptDepartment() {
  const [department] = await suite.db.select().from(departments);
  return department!.id;
}
async function receiptPath() {
  return `/management-api/venue-service/departments/${await receiptDepartment()}/receipt`;
}
const VENUE_ADDRESS = ["Calle Mayor 1", "28013 Madrid"];

async function putReceiptOverHttp(app: Hono, cookie: string, receipt: unknown): Promise<Response> {
  return Promise.resolve(
    app.request(await receiptPath(), {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ receipt, policy: RECEIPT_POLICY }),
    }),
  );
}

/** A library image, as the media upload route stores one; `width` keeps photos distinct. */
async function libraryImage(width: number): Promise<string> {
  const image = await samplePreparedImage({ width, height: 12, format: "png" });
  const { image: stored } = await withTransaction(suite.db, (tx) =>
    uploadImage(tx, { image, names: { es: "Logo" } }),
  );
  return stored.filename;
}

async function storedReceipt(): Promise<Record<string, unknown> | undefined> {
  const [row] = await suite.db
    .select({
      receiptText: departments.receiptText,
      operationDescription: departments.operationDescription,
      receiptLogoRasters: departments.receiptLogoRasters,
      receiptUpdatedAt: departments.receiptUpdatedAt,
      logo: mediaImages.filename,
    })
    .from(departments)
    .leftJoin(mediaImages, eq(mediaImages.id, departments.receiptLogoImageId))
    .where(eq(departments.id, await receiptDepartment()));
  return row === undefined || row.receiptUpdatedAt === null
    ? undefined
    : {
        ...row.receiptText,
        ...(row.operationDescription === null
          ? {}
          : { operationDescription: row.operationDescription }),
        ...(row.logo === null ? {} : { logo: row.logo }),
        ...(row.receiptLogoRasters == null ? {} : { logoRasters: row.receiptLogoRasters }),
      };
}

/** Replaces a library image's bytes with some that will not decode. */
async function spoilImageBytes(filename: string): Promise<void> {
  await suite.db.execute(sql`drop trigger media_blobs_no_update`);

  try {
    await suite.db.execute(
      sql`update media_blobs set bytes = ${Buffer.from([1, 2, 3])}
        where hash = (select original_hash from media_images where filename = ${filename})`,
    );
  } finally {
    await suite.db.execute(
      sql`create trigger media_blobs_no_update before update on media_blobs begin select raise(abort, 'media_blobs rows are never changed'); end`,
    );
  }
}

/** Starts `first`, waits until it is queued behind the held lock, then queues `second`. */
async function queuedInOrder<T>(first: () => Promise<T>, second: () => Promise<unknown>) {
  const lock = await holdWriteLock();
  const firstDone = first();
  await new Promise((resolve) => setTimeout(resolve, 50));
  const secondDone = second();
  await lock.release();
  const result = await firstDone;
  await secondDone;
  return result;
}

describe("Management API — receipt routes (Task 7)", () => {
  it("refuses both routes unauthenticated with 401 management_session.required", async () => {
    await setupVenue();
    const app = mountApp();
    const json = { "content-type": "application/json" };

    const cases = [
      app.request(await receiptPath()),
      app.request(await receiptPath(), {
        method: "PUT",
        headers: json,
        body: JSON.stringify({
          receipt: { footerMessage: { "es-ES": "Gracias" } },
          policy: RECEIPT_POLICY,
        }),
      }),
    ];
    for (const res of await Promise.all(cases)) {
      expect(res.status).toBe(401);
      expect((await res.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "management_session.required" },
      });
    }
  });

  it("refuses both routes for a STAFF-role session with 403 (the authorizeManager gate — differential)", async () => {
    await setupVenue();
    const app = mountApp();
    // A staff person can log in but holds no `venue.configure`.
    const cookie = await login(app, STAFF_EMAIL);
    const json = { "content-type": "application/json" };

    const cases = [
      app.request(await receiptPath(), { headers: { cookie } }),
      app.request(await receiptPath(), {
        method: "PUT",
        headers: { ...json, cookie },
        body: JSON.stringify({
          receipt: { footerMessage: { "es-ES": "Gracias" } },
          policy: RECEIPT_POLICY,
        }),
      }),
    ];
    for (const res of await Promise.all(cases)) {
      expect(res.status).toBe(403);
      expect((await res.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });
    }
  });

  it("GET returns an empty department receipt before it has been authored", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);

    const body = await getReceiptOverHttp(app, cookie);
    expect(body).toEqual({
      receipt: {},
      venueAddress: VENUE_ADDRESS,
      policy: RECEIPT_POLICY,
      receiptLanguage: LOCALE,
      languages: [LOCALE],
      warningLanguages: [],
      receiptPrinter: { id: null, choices: [], venue: null },
      operationDescriptionRequired: false,
    });
  });

  it("a department receipt round trips through manager PUT and GET", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const receipt = { footerMessage: { "es-ES": "Gracias por su visita" } };

    const put = await app.request(await receiptPath(), {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ receipt, policy: RECEIPT_POLICY }),
    });
    expect(put.status).toBe(204);
    expect(await put.text()).toBe("");

    expect(await getReceiptOverHttp(app, cookie)).toEqual({
      receipt,
      venueAddress: VENUE_ADDRESS,
      policy: RECEIPT_POLICY,
      receiptLanguage: LOCALE,
      languages: [LOCALE],
      warningLanguages: [],
      receiptPrinter: { id: null, choices: [], venue: null },
      operationDescriptionRequired: false,
    });
  });

  it("GET returns the venue's address lines even when the receipt does not print them", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    expect((await putReceiptOverHttp(app, cookie, { printAddress: false })).status).toBe(204);
    expect(await getReceiptOverHttp(app, cookie)).toEqual({
      receipt: { printAddress: false },
      venueAddress: VENUE_ADDRESS,
      policy: RECEIPT_POLICY,
      receiptLanguage: LOCALE,
      languages: [LOCALE],
      warningLanguages: [],
      receiptPrinter: { id: null, choices: [], venue: null },
      operationDescriptionRequired: false,
    });
  });

  it("PUT with a library logo stores a printable picture for each paper, and GET does not return it", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const logo = await libraryImage(40);

    expect((await putReceiptOverHttp(app, cookie, { logo, phone: "+34 910 000 000" })).status).toBe(
      204,
    );
    expect(await getReceiptOverHttp(app, cookie)).toEqual({
      receipt: { logo, phone: "+34 910 000 000" },
      venueAddress: VENUE_ADDRESS,
      policy: RECEIPT_POLICY,
      receiptLanguage: LOCALE,
      languages: [LOCALE],
      warningLanguages: [],
      receiptPrinter: { id: null, choices: [], venue: null },
      operationDescriptionRequired: false,
    });
    const printable = await withTransaction(suite.db, async (tx) => [
      (
        await readPrintedDepartmentReceipt(
          tx,
          { ...venueCfg!, receiptLanguages: [LOCALE] },
          await receiptDepartment(),
          "58mm",
        )
      ).logo,
      (
        await readPrintedDepartmentReceipt(
          tx,
          { ...venueCfg!, receiptLanguages: [LOCALE] },
          await receiptDepartment(),
          "80mm",
        )
      ).logo,
    ]);
    // 40 × 12 fitted inside 360 × 160 and 504 × 160.
    expect(printable.map((r) => [r?.widthDots, r?.heightDots])).toEqual([
      [360, 108],
      [504, 151],
    ]);

    expect((await putReceiptOverHttp(app, cookie, {})).status).toBe(204);
    expect(await storedReceipt()).toEqual({});
  });

  it("PUT naming no library image is refused under the logo field, and saves nothing", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const res = await putReceiptOverHttp(app, cookie, { logo: `${"c".repeat(64)}.png` });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "receipt.invalid", params: { reason: "image_not_found", field: "logo" } },
    });
    expect(await storedReceipt()).toBeUndefined();
  });

  it("PUT with a library image that will not decode is refused image.invalid_file, and saves nothing", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const logo = await libraryImage(41);
    await spoilImageBytes(logo);
    const res = await putReceiptOverHttp(app, cookie, { logo });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: { code: "image.invalid_file", params: {} } });
    expect(await storedReceipt()).toBeUndefined();
  });

  it("PUT keeping the saved logo keeps its pictures without decoding the image again", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const logo = await libraryImage(42);
    expect((await putReceiptOverHttp(app, cookie, { logo })).status).toBe(204);
    const before = (await storedReceipt())!.logoRasters;
    // A decode would now fail, so a 204 shows none ran.
    await spoilImageBytes(logo);

    expect(
      (await putReceiptOverHttp(app, cookie, { logo, footerMessage: { "es-ES": "Gracias" } }))
        .status,
    ).toBe(204);
    expect(await storedReceipt()).toEqual({
      logo,
      footerMessage: { "es-ES": "Gracias" },
      logoRasters: before,
    });
  });

  it("PUT keeping the saved logo draws it again when a saved picture cannot be printed", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const logo = await libraryImage(43);
    expect((await putReceiptOverHttp(app, cookie, { logo })).status).toBe(204);
    const drawn = (await storedReceipt())!.logoRasters as Record<string, unknown>;
    await suite.db
      .update(departments)
      .set({
        receiptLogoRasters: {
          ...drawn,
          "80mm": { widthDots: 8, heightDots: 1, data: "" },
        } as typeof departments.$inferInsert.receiptLogoRasters,
      })
      .where(eq(departments.id, await receiptDepartment()));

    expect((await putReceiptOverHttp(app, cookie, { logo })).status).toBe(204);
    expect(await storedReceipt()).toEqual({ logo, logoRasters: drawn });
  });

  it("PUT keeping the saved logo still saves it with its pictures when another save drops the logo first", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const logo = await libraryImage(44);
    expect((await putReceiptOverHttp(app, cookie, { logo })).status).toBe(204);
    const drawn = (await storedReceipt())!.logoRasters;
    // Had this save read the row after the other one, it would have had to decode, and failed.
    await spoilImageBytes(logo);

    const res = await queuedInOrder(
      () => putReceiptOverHttp(app, cookie, { logo, footerMessage: { "es-ES": "Gracias" } }),
      () =>
        withTransaction(suite.db, async (tx) => {
          await tx
            .update(departments)
            .set({ receiptText: { footerMessage: { "es-ES": "Otra" } }, receiptLogoRasters: null })
            .where(eq(departments.id, await receiptDepartment()));
        }),
    );
    expect(res.status).toBe(204);
    expect(await storedReceipt()).toEqual({
      logo,
      footerMessage: { "es-ES": "Gracias" },
      logoRasters: drawn,
    });
  });

  it("PUT is refused image_not_found when the image is deleted while its pictures are drawn", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const logo = await libraryImage(45);

    const res = await queuedInOrder(
      () => putReceiptOverHttp(app, cookie, { logo }),
      () =>
        withTransaction(suite.db, async (tx) => {
          await tx.delete(mediaImages).where(eq(mediaImages.filename, logo));
        }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "receipt.invalid", params: { reason: "image_not_found", field: "logo" } },
    });
    expect(await storedReceipt()).toBeUndefined();
  });

  it("a department receipt with an unknown field is refused receipt.invalid", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);

    const res = await app.request(await receiptPath(), {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ receipt: { bogus: "x" }, policy: RECEIPT_POLICY }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "receipt.invalid" },
    });
  });

  it("PUT with a body that is not an object / omits the required key → 400 management.request_invalid", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const json = { "content-type": "application/json" };

    // An object without the `receipt` key, and a JSON `null` read as `{}`.
    const receiptEmpty = await app.request(await receiptPath(), {
      method: "PUT",
      headers: { ...json, cookie },
      body: JSON.stringify({}),
    });
    expect(receiptEmpty.status).toBe(400);
    expect(
      (await receiptEmpty.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "receipt" } },
    });

    const receiptNull = await app.request(await receiptPath(), {
      method: "PUT",
      headers: { ...json, cookie },
      body: "null",
    });
    expect(receiptNull.status).toBe(400);
    expect((await receiptNull.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });
});

describe("Management API — Google sign-in edges, credential checks and staff lifecycle", () => {
  const GOOGLE_OIDC = {
    clientId: "client.apps.googleusercontent.com",
    clientSecret: "secret",
    redirectUri: "http://localhost/management-api/google/callback",
  };

  function mountWith(extra: Partial<ManagementApiDeps>, log: Logger = noopLog): Hono {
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
        ...extra,
      },
      log,
    );
    return app;
  }

  const json = { "content-type": "application/json" };

  it("reports whether Google sign-in is configured, with the privacy notice address", async () => {
    await setupVenue();
    const off = await mountWith({}).request("/management-api/google/config");
    expect(await off.json()).toEqual({ configured: false });
    await withTransaction(suite.db, (tx) =>
      savePrivacyContact(tx, { privacyNoticeUrl: "https://example.test/privacy" }, null),
    );
    const on = await mountWith({ googleOidc: GOOGLE_OIDC }).request(
      "/management-api/google/config",
    );
    expect(await on.json()).toEqual({
      configured: true,
      privacyNoticeUrl: "https://example.test/privacy",
    });
  });

  it("answers the venue's saved privacy page on each request, and never its privacy email", async () => {
    const app = mountWith({ googleOidc: GOOGLE_OIDC });
    const config = async (): Promise<unknown> => {
      const res = await app.request("/management-api/google/config");
      expect(res.status).toBe(200);
      return res.json();
    };
    const store = (privacyNoticeUrl: string | null, privacyEmail?: string) =>
      withTransaction(suite.db, (tx) =>
        savePrivacyContact(tx, { privacyNoticeUrl, privacyEmail }, null),
      );

    expect(await config()).toEqual({ configured: true });
    await setupVenue();
    expect(await config()).toEqual({ configured: true });
    await store("https://example.com/privacy", "privacy@example.com");
    expect(await config()).toEqual({
      configured: true,
      privacyNoticeUrl: "https://example.com/privacy",
    });
    await store("https://example.com/other");
    expect(await config()).toEqual({
      configured: true,
      privacyNoticeUrl: "https://example.com/other",
    });
    await store(null);
    expect(await config()).toEqual({ configured: true });
  });

  it("refuses every Google route with google.invalid when Google is not configured", async () => {
    await setupVenue();
    const exchange = vi.fn<typeof exchangeGoogleCode>();
    const app = mountWith({ googleCodeExchange: exchange });
    const cookie = await login(app, MANAGER_EMAIL);
    // A live ceremony left over from when Google was configured: the callback must not spend it.
    const state = "state-from-an-earlier-configuration";
    const stateHash = createHash("sha256").update(state, "utf8").digest("hex");
    const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
    await suite.db.execute(sql`
      insert into sign_in_challenges (id, person_id, kind, state_hash, nonce, verifier, created_at, expires_at)
      values (${randomUUID()}, null, 'google_login', ${stateHash}, 'nonce', 'verifier', ${new Date().toISOString()}, ${expiresAt})`);
    const responses = [
      await app.request("/management-api/google/login", { method: "POST" }),
      await app.request("/management-api/session/me/google", {
        method: "POST",
        headers: { ...json, cookie },
        body: JSON.stringify({}),
      }),
      await app.request(`/management-api/google/callback?state=${state}&code=c`, {
        headers: { cookie: `waitron_google_flow=${state}` },
      }),
    ];
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: { code: "google.invalid", params: {} } });
    }
    expect(exchange).not.toHaveBeenCalled();
    const states = await suite.db.execute<{ state_hash: string }>(
      sql`select state_hash from sign_in_challenges`,
    );
    expect(states.rows).toEqual([{ state_hash: stateHash }]);
  });

  it("refuses a Google callback missing its state or its code without spending the ceremony", async () => {
    await setupVenue();
    const exchange = vi
      .fn<typeof exchangeGoogleCode>()
      .mockResolvedValue({ subject: "google-subject-unlinked" });
    const app = mountApp(undefined, undefined, { exchange });
    const started = await app.request("/management-api/google/login", { method: "POST" });
    const flowCookie = started.headers.get("set-cookie")!.split(";")[0]!;
    const state = encodeURIComponent(
      new URL(
        ((await started.json()) as { authorizationUrl: string }).authorizationUrl,
      ).searchParams.get("state")!,
    );
    for (const query of ["code=c", `state=${state}`, "state=&code=c", `state=${state}&code=`]) {
      const res = await app.request(`/management-api/google/callback?${query}`, {
        headers: { cookie: flowCookie },
      });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: { code: "google.invalid", params: {} } });
    }
    expect(exchange).not.toHaveBeenCalled();
    // The state was never claimed, so the same ceremony still reaches the code exchange.
    await app.request(`/management-api/google/callback?state=${state}&code=c`, {
      headers: { cookie: flowCookie },
    });
    expect(exchange).toHaveBeenCalledTimes(1);
  });

  it("refuses a Google callback whose code exchange fails, and signs nobody in", async () => {
    await setupVenue();
    const exchange = vi
      .fn<typeof exchangeGoogleCode>()
      .mockRejectedValue(new Error("token endpoint unreachable"));
    const app = mountApp(undefined, undefined, { exchange });
    const started = await app.request("/management-api/google/login", { method: "POST" });
    const url = new URL(((await started.json()) as { authorizationUrl: string }).authorizationUrl);
    const callback = await app.request(
      `/management-api/google/callback?state=${encodeURIComponent(url.searchParams.get("state")!)}&code=code`,
      { headers: { cookie: started.headers.get("set-cookie")!.split(";")[0]! } },
    );
    expect(callback.status).toBe(401);
    expect(await callback.json()).toEqual({ error: { code: "google.invalid", params: {} } });
    expect(callback.headers.get("set-cookie") ?? "").not.toContain("waitron_management_session=");
    expect(exchange).toHaveBeenCalledTimes(1);
  });

  it("refuses a link ceremony whose stored state names no person, linking nobody", async () => {
    await setupVenue();
    const exchange = vi
      .fn<typeof exchangeGoogleCode>()
      .mockResolvedValue({ subject: "google-subject-orphan" });
    const app = mountApp(undefined, undefined, { exchange });
    const cookie = await login(app, MANAGER_EMAIL);
    const startLink = await app.request("/management-api/session/me/google", {
      method: "POST",
      headers: { cookie, ...json },
      body: JSON.stringify({ totp: "000000" }),
    });
    expect(startLink.status).toBe(200);
    await suite.db.execute(sql`pragma ignore_check_constraints = on`);
    try {
      await suite.db.execute(
        sql`update sign_in_challenges set person_id = null where kind = 'google_link'`,
      );
    } finally {
      await suite.db.execute(sql`pragma ignore_check_constraints = off`);
    }
    const url = new URL(
      ((await startLink.json()) as { authorizationUrl: string }).authorizationUrl,
    );
    const callback = await app.request(
      `/management-api/google/callback?state=${encodeURIComponent(url.searchParams.get("state")!)}&code=link-code`,
      { headers: { cookie: startLink.headers.get("set-cookie")!.split(";")[0]! } },
    );
    expect(callback.status).toBe(401);
    expect(await callback.json()).toEqual({ error: { code: "google.invalid", params: {} } });
    const linked = await suite.db.execute<{ count: number }>(
      sql`select count(*) as count from persons where google_subject is not null`,
    );
    expect(linked.rows[0]!.count).toBe(0);
  });

  it("requires confirmation before starting a Google link and queues no ceremony", async () => {
    await setupVenue();
    const app = mountApp(undefined, undefined, { exchange: vi.fn<typeof exchangeGoogleCode>() });
    const cookie = await login(app, MANAGER_EMAIL);
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie, false));
    const res = await app.request("/management-api/session/me/google", {
      method: "POST",
      headers: { cookie, ...json },
      body: "{}",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "management_session.proof_required", params: {} },
    });
    expect(suite.db.all(sql`select id from sign_in_challenges`)).toEqual([]);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("does not count a credential change that failed for another reason towards the throttle", async () => {
    await setupVenue();
    const app = mountApp(undefined, undefined, { exchange: vi.fn<typeof exchangeGoogleCode>() });
    const cookie = await login(app, MANAGER_EMAIL);
    const startLink = () =>
      app.request("/management-api/session/me/google", {
        method: "POST",
        headers: { cookie, ...json },
        body: JSON.stringify({}),
      });
    await suite.db.execute(sql`alter table sign_in_challenges rename to sign_in_challenges_away`);
    try {
      for (let i = 0; i < 5; i++) expect((await startLink()).status).toBe(500);
    } finally {
      await suite.db.execute(sql`alter table sign_in_challenges_away rename to sign_in_challenges`);
    }
    expect((await startLink()).status).toBe(200);
  });

  it("refuses a login whose recovery code is not a string as password.invalid, with no cookie", async () => {
    await setupVenue();
    const app = mountApp();
    const res = await app.request("/management-api/session", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ email: MANAGER_EMAIL, password: PASSWORD, recoveryCode: 12345678 }),
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: "password.invalid", params: {} } });
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("acknowledges a password reset with no usable email and sends nothing", async () => {
    await setupVenue();
    const sent: Parameters<MailSink>[0][] = [];
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    for (const body of [{}, { email: 42 }]) {
      const res = await app.request("/management-api/password-reset", {
        method: "POST",
        headers: json,
        body: JSON.stringify(body),
      });
      expect(res.status).toBe(202);
    }
    await app.flushMail();
    expect(sent).toEqual([]);
  });

  it("refuses an invitation whose telephone is neither text nor null, creating nobody", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const res = await app.request("/management-api/staff", {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify(invitationBody("Phoneless", "phoneless@x.com", { telephone: 600 })),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: {
        code: "management.request_invalid",
        params: { field: "displayName|firstNames|lastNames|roleIds|telephone" },
      },
    });
    expect(await countPersonsNamed("Phoneless")).toBe(0);
  });

  it("queues an invitation and logs the sender failure without undoing its person", async () => {
    await setupVenue();
    const log = vi.fn<Logger>();
    const app = mountApp(
      async () => {
        throw new Error("smtp://user:secret@mail.example refused");
      },
      undefined,
      undefined,
      log,
    );
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const res = await app.request("/management-api/staff", {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify(invitationBody("Unmailed", "unmailed@x.com")),
    });
    expect(res.status).toBe(201);
    const created = (await res.json()) as { id: string; invitationSent: boolean };
    expect(created.invitationSent).toBe(true);
    expect(await countPersonsNamed("Unmailed")).toBe(1);
    await app.flushMail();
    const row = suite.db.get<{ id: string; status: string }>(
      sql`select id,status from outgoing_mail where person_id=${created.id} and kind='account_action'`,
    )!;
    expect(row.status).toBe("unknown");
    expect(log).toHaveBeenCalledWith("error", "mail.send_failed", {
      kind: "account_action",
      mailId: row.id,
      errorCode: "email.test_refused",
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret");
  });

  it("does not resend an invitation twice within the cooldown", async () => {
    await setupVenue();
    const sent: Parameters<MailSink>[0][] = [];
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const created = await app.request("/management-api/staff", {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify(invitationBody("Resent", "resent@x.com")),
    });
    const { id } = (await created.json()) as { id: string };
    const resend = () =>
      app.request(`/management-api/staff/${id}/invitation`, {
        method: "POST",
        headers: { cookie },
      });
    expect(await (await resend()).json()).toEqual({ invitationSent: true, delivery: "queued" });
    expect(await (await resend()).json()).toEqual({ invitationSent: false });
    await app.flushMail();
    expect(sent).toHaveLength(2);
  });

  it("refuses an administrative edit with a non-text field or telephone, changing nothing", async () => {
    const { staffId } = await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const details = {
      displayName: "Grace",
      firstNames: "Grace Brewster",
      lastNames: "Hopper",
      telephone: null,
      email: "grace@example.com",
      status: "active",
    };
    for (const [override, field] of [
      [{ lastNames: 7 }, "lastNames"],
      [{ email: null }, "email"],
      [{ telephone: 600 }, "telephone"],
    ] as const) {
      const res = await app.request(`/management-api/staff/${staffId}`, {
        method: "PUT",
        headers: { ...json, cookie },
        body: JSON.stringify({ ...details, ...override }),
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "management.request_invalid", params: { field } },
      });
    }
    expect(await countPersonsNamed("Grace")).toBe(0);
    expect(await countPersonsNamed("The Clerk")).toBe(1);
  });

  it("deactivates a person, then reactivates them as pending with one fresh invitation", async () => {
    const { staffId } = await setupVenue();
    const sent: Parameters<MailSink>[0][] = [];
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const status = async () =>
      (
        await suite.db.execute<{ status: string }>(
          sql`select status from persons where id = ${staffId}`,
        )
      ).rows[0]!.status;

    const deactivated = await app.request(`/management-api/staff/${staffId}/deactivate`, {
      method: "POST",
      headers: { cookie },
    });
    expect(deactivated.status).toBe(204);
    expect(await status()).toBe("suspended");

    const reactivate = () =>
      app.request(`/management-api/staff/${staffId}/reactivate`, {
        method: "POST",
        headers: { cookie },
      });
    const first = await reactivate();
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ invitationSent: true, delivery: "queued" });
    expect(await status()).toBe("pending");
    await app.flushMail();
    expect(sent.map((m) => [m.purpose, m.email])).toEqual([["invitation", STAFF_EMAIL]]);

    const repeated = await reactivate();
    expect(await repeated.json()).toEqual({ invitationSent: false });
    await app.flushMail();
    expect(sent).toHaveLength(1);
  });

  it("refuses to re-enable a person with no email address, changing nothing, until one is added", async () => {
    const { staffId } = await setupVenue();
    const sent: Parameters<MailSink>[0][] = [];
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    const cookie = await login(app, "owner@example.test", "dashPass123");
    await suite.db.run(
      sql`update persons set status = 'suspended', email = null, email_folded = null
          where id = ${staffId}`,
    );
    const row = () => suite.db.all(sql`select status, email from persons where id = ${staffId}`)[0];
    const mail = () => suite.db.all(sql`select id from outgoing_mail where person_id = ${staffId}`);
    const reactivate = () =>
      app.request(`/management-api/staff/${staffId}/reactivate`, {
        method: "POST",
        headers: { cookie },
      });

    const refused = await reactivate();
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: "person.email_missing", params: { personId: staffId } },
    });
    expect(row()).toEqual({ status: "suspended", email: null });
    expect(mail()).toEqual([]);

    const edited = await app.request(`/management-api/staff/${staffId}`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        displayName: "The Clerk",
        firstNames: "The",
        lastNames: "Clerk",
        telephone: null,
        email: STAFF_EMAIL,
        status: "suspended",
      }),
    });
    expect(edited.status).toBe(204);
    const enabled = await reactivate();
    expect(await enabled.json()).toEqual({ invitationSent: true, delivery: "queued" });
    expect(row()).toEqual({ status: "pending", email: STAFF_EMAIL });
    await app.flushMail();
    expect(sent.map((m) => [m.purpose, m.email])).toEqual([["invitation", STAFF_EMAIL]]);
  });

  it("refuses to reset the login of a person with no email address, changing nothing", async () => {
    const { staffId } = await setupVenue();
    const app = mountApp(async () => "sent");
    const cookie = await login(app, "owner@example.test", "dashPass123");
    await suite.db.run(
      sql`update persons set email = null, email_folded = null where id = ${staffId}`,
    );

    const refused = await app.request(`/management-api/staff/${staffId}/reset-login`, {
      method: "POST",
      headers: { cookie },
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: "person.email_missing", params: { personId: staffId } },
    });
    expect(
      suite.db.all(
        sql`select status, pin_hash is not null as pin from persons where id = ${staffId}`,
      ),
    ).toEqual([{ status: "active", pin: 1 }]);
    expect(suite.db.all(sql`select id from outgoing_mail where person_id = ${staffId}`)).toEqual(
      [],
    );
  });

  it("refuses a disabled person's login reset as disabled before asking for an email address", async () => {
    const { staffId } = await setupVenue();
    const app = mountApp(async () => "sent");
    const cookie = await login(app, "owner@example.test", "dashPass123");
    await suite.db.run(
      sql`update persons set status = 'suspended', email = null, email_folded = null
          where id = ${staffId}`,
    );

    const refused = await app.request(`/management-api/staff/${staffId}/reset-login`, {
      method: "POST",
      headers: { cookie },
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: "person.transition_invalid", params: {} },
    });
    expect(suite.db.all(sql`select status from persons where id = ${staffId}`)).toEqual([
      { status: "suspended" },
    ]);
  });

  it("refuses to re-enable a person whose name another account uses before asking for an email address", async () => {
    const { staffId } = await setupVenue();
    const app = mountApp(async () => "sent");
    const cookie = await login(app, "owner@example.test", "dashPass123");
    await suite.db.run(
      sql`update persons set status = 'suspended', email = null, email_folded = null
          where id = ${staffId}`,
    );
    await withTransaction(suite.db, (tx) =>
      seedPersons(tx, { displayName: "The Clerk", email: "again@x.com", role: "staff" }),
    );

    const refused = await app.request(`/management-api/staff/${staffId}/reactivate`, {
      method: "POST",
      headers: { cookie },
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: "person.display_name_taken", params: { displayName: "The Clerk" } },
    });
    expect(suite.db.all(sql`select status from persons where id = ${staffId}`)).toEqual([
      { status: "suspended" },
    ]);
  });

  it("deletes a deactivated person's PIN and passkey, and leaves their working-time entries as they were", async () => {
    const { staffId } = await setupVenue();
    await withTransaction(suite.db, async (tx) => {
      await tx.insert(webauthnCredentials).values({
        personId: staffId,
        credentialId: "clerk-credential",
        publicKey: "clerk-public-key",
      });
      const event = {
        nodeId: venueCfg!.nodeId,
        personId: staffId,
        offsetMinutes: 120,
        origin: jobOrigin("dashboard"),
      };
      const workforce = new WorkforceBackend();
      await workforce.clockIn(tx, { ...event, at: "2026-10-01T10:00:00Z" });
      await workforce.clockOut(tx, { ...event, at: "2026-10-01T11:00:00Z" });
    });
    const timeEntries = async () =>
      (
        await suite.db.execute<Record<string, unknown>>(
          sql`select * from time_entries where person_id = ${staffId} order by event_at, id`,
        )
      ).rows;
    const entriesBefore = await timeEntries();
    expect(entriesBefore).toHaveLength(2);
    const app = mountApp();
    const cookie = await login(app, "owner@example.test", "dashPass123");

    const deactivated = await app.request(`/management-api/staff/${staffId}/deactivate`, {
      method: "POST",
      headers: { cookie },
    });

    expect(deactivated.status).toBe(204);
    const person = await suite.db.execute<{ status: string; pin_hash: string | null }>(
      sql`select status, pin_hash from persons where id = ${staffId}`,
    );
    expect(person.rows[0]).toEqual({ status: "suspended", pin_hash: null });
    const passkeys = await suite.db.execute<{ id: string }>(
      sql`select id from webauthn_credentials where person_id = ${staffId}`,
    );
    expect(passkeys.rows).toEqual([]);
    expect(await timeEntries()).toEqual(entriesBefore);
  });

  it("refuses deactivation and reactivation to a staff session and for a malformed id", async () => {
    const { managerId } = await setupVenue();
    const app = mountApp();
    const staffCookie = await login(app, STAFF_EMAIL);
    const managerCookie = await login(app, MANAGER_EMAIL);
    for (const action of ["deactivate", "reactivate"]) {
      const forbidden = await app.request(`/management-api/staff/${managerId}/${action}`, {
        method: "POST",
        headers: { cookie: staffCookie },
      });
      expect(forbidden.status).toBe(403);
      expect(await forbidden.json()).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });
      const malformed = await app.request(`/management-api/staff/not-a-uuid/${action}`, {
        method: "POST",
        headers: { cookie: managerCookie },
      });
      expect(malformed.status).toBe(404);
      expect(await malformed.json()).toMatchObject({ error: { code: "person.not_found" } });
    }
  });
});

describe("Management API — fresh sign-in for people changes", () => {
  it.each([
    "invite",
    "invitation",
    "reset-login",
    "deactivate",
    "reactivate",
    "role",
    "status",
    "email",
    "own-email",
  ])(
    "%s refuses before changing people or queuing mail, then accepts fresh proof",
    async (action) => {
      const { staffId: clerkId } = await setupVenue();
      await withTransaction(suite.db, removeManagerPersonAdmin);
      const [owner] = await suite.db
        .select()
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      const staffId = action === "own-email" ? owner!.id : clerkId;
      if (action === "invitation" || action === "reactivate")
        await suite.db
          .update(persons)
          .set(
            withFoldedPersonChanges({ status: action === "invitation" ? "pending" : "suspended" }),
          )
          .where(eq(persons.id, staffId));
      let primary = true;
      const app = mountApp(
        async () => "sent",
        undefined,
        undefined,
        noopLog,
        undefined,
        async () => {
          if (!primary) throw new AppError("node.read_only", {});
        },
      );
      const cookie = await login(app, "owner@example.test", "dashPass123");
      const managerCookie = await login(app, MANAGER_EMAIL);
      const edit = ["role", "status", "email", "own-email"].includes(action);
      const body =
        action === "invite"
          ? invitationBody("Invited", "invited@example.test")
          : action === "role"
            ? { accessRoles: { roleIds: [builtIns.supervisor], expectedRoleIds: [builtIns.staff] } }
            : {
                displayName: action === "own-email" ? "Administrator" : "The Clerk",
                firstNames: "Clerk",
                lastNames: "Test",
                telephone: null,
                email: action.endsWith("email") ? "changed@example.test" : STAFF_EMAIL,
                status: action === "status" ? "suspended" : "active",
              };
      const request = (session: string) =>
        app.request(
          action === "invite"
            ? "/management-api/staff"
            : `/management-api/staff/${staffId}${edit ? "" : `/${action}`}`,
          {
            method: edit ? "PUT" : "POST",
            headers: { "content-type": "application/json", cookie: session },
            body: JSON.stringify(body),
          },
        );
      const snapshot = async () => ({
        people: await suite.db.select().from(persons),
        memberships: (await suite.db.execute(sql`select * from person_roles`)).rows,
        actions: (await suite.db.execute(sql`select * from account_actions`)).rows,
        mail: (await suite.db.execute(sql`select * from outgoing_mail`)).rows,
      });
      await withTransaction(suite.db, async (tx) => {
        await setFreshManagementSignIn(tx, cookie, false);
        await setFreshManagementSignIn(tx, managerCookie, false);
      });
      const before = await snapshot();
      const forbidden = await request(managerCookie);
      expect(forbidden.status).toBe(403);
      expect(await forbidden.json()).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });
      if (["invite", "invitation", "reset-login", "reactivate"].includes(action)) {
        primary = false;
        const readOnly = await request(cookie);
        expect(readOnly.status).toBe(403);
        expect(await readOnly.json()).toEqual({ error: { code: "node.read_only", params: {} } });
        primary = true;
      }
      const refused = await request(cookie);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({
        error: { code: "management_session.proof_required", params: {} },
      });
      expect(await snapshot()).toEqual(before);
      await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie));
      const accepted = await request(cookie);
      expect(accepted.status).toBe(
        action === "invite" ? 201 : edit || action === "deactivate" ? 204 : 200,
      );
      const [person] = await suite.db.select().from(persons).where(eq(persons.id, staffId));
      if (action.endsWith("email")) expect(person!.email).toBe("changed@example.test");
      if (action === "role") expect(await builtInRoleForTest(suite.db, staffId)).toBe("supervisor");
      if (action === "status" || action === "deactivate") expect(person!.status).toBe("suspended");
      if (action === "reactivate" || action === "reset-login")
        expect(person!.status).toBe("pending");
      if (
        action === "invite" ||
        action === "invitation" ||
        action === "reset-login" ||
        action === "reactivate"
      )
        expect(
          (await suite.db.execute(sql`select * from outgoing_mail where kind='account_action'`))
            .rows,
        ).toHaveLength(1);
    },
  );

  it("keeps names, telephone, unchanged normalized email and PIN reset outside the window", async () => {
    const { staffId } = await setupVenue();
    const app = mountApp();
    const cookie = await login(app, "owner@example.test", "dashPass123");
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie, false));
    const saved = await app.request(`/management-api/staff/${staffId}`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        displayName: "Updated",
        firstNames: "Updated",
        lastNames: "Person",
        telephone: "+44 20 1234",
        email: "  CLERK@X.COM  ",
        status: "active",
      }),
    });
    expect(saved.status).toBe(204);
    const [person] = await suite.db.select().from(persons).where(eq(persons.id, staffId));
    expect(person).toMatchObject({
      displayName: "Updated",
      telephone: "+44 20 1234",
      email: STAFF_EMAIL,
    });
    const reset = await app.request(`/management-api/staff/${staffId}/reset-pin`, {
      method: "POST",
      headers: { cookie },
    });
    expect(reset.status).toBe(204);
    expect(
      (await suite.db.select().from(persons).where(eq(persons.id, staffId)))[0]!.pinHash,
    ).toBeNull();
  });
});

const departmentReceiptPath = (id: string) =>
  `/management-api/venue-service/departments/${id}/receipt`;
async function departmentFixture(active = true): Promise<string> {
  await seedVenueSettings(suite.db, { contentLanguages: ["es", "ca", "gl", "eu"] });
  const [row] = await suite.db
    .insert(departments)
    .values({
      name: `Receipt ${randomUUID()}`,
      tradingName: "Receipt",
      active,
      ...RECEIPT_POLICY,
    })
    .returning();
  return row!.id;
}
async function putTrim(app: Hono, cookie: string, path: string, body: unknown): Promise<Response> {
  return app.request(path, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(
      typeof body === "object" &&
        body !== null &&
        !Array.isArray(body) &&
        "receipt" in body &&
        !("policy" in body)
        ? { ...body, policy: RECEIPT_POLICY }
        : body,
    ),
  });
}

describe("independent department receipt routes", () => {
  it("the department read reports the saved receipt language rather than the first offered choice", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const id = await departmentFixture();
    await seedVenueSettings(suite.db, { invoiceLocales: ["ca-ES", "es-ES"] });
    const response = await app.request(departmentReceiptPath(id), { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.receiptLanguage).toBe("ca-ES");
    expect(body.languages[0]).toBe("ca-ES");
  });
  it("reads missing department receipt without copying global defaults or contact", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const id = await departmentFixture();
    await putReceiptOverHttp(app, cookie, {
      headerSubtitle: { "es-ES": "Venue" },
      footerMessage: { "es-ES": "Thanks" },
      phone: "+34 910 000 000",
      printAddress: false,
    });
    const response = await app.request(departmentReceiptPath(id), { headers: { cookie } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      receipt: {},
      receiptLanguage: "es-ES",
      policy: RECEIPT_POLICY,
      languages: ["es-ES", "ca-ES", "gl-ES", "eu-ES"],
      warningLanguages: [],
      receiptPrinter: { id: null, choices: [], venue: null },
      operationDescriptionRequired: false,
      venueAddress: VENUE_ADDRESS,
    });
  });

  it.each([false, true])(
    "department saves preserve one another (department first %s)",
    async (first) => {
      await setupVenue();
      const app = mountApp();
      const cookie = await login(app, MANAGER_EMAIL);
      const id = await departmentFixture();
      await putReceiptOverHttp(app, cookie, {
        email: "legacy@venue.test",
        phone: "+34 910 000 000",
      });
      const receipt = {
        headerSubtitle: { "es-ES": "Sala", "ca-ES": "Sala catalana" },
        email: "department@venue.test",
      };
      const department = () => putTrim(app, cookie, departmentReceiptPath(id), { receipt });
      const global = async () =>
        putTrim(app, cookie, await receiptPath(), {
          receipt: {
            footerMessage: { "es-ES": "Global" },
            printAddress: false,
            email: "legacy@venue.test",
            phone: "+34 910 000 000",
          },
        });
      expect((await (first ? department() : global())).status).toBe(204);
      expect((await (first ? global() : department())).status).toBe(204);
      const response = await app.request(departmentReceiptPath(id), { headers: { cookie } });
      expect(await response.json()).toEqual({
        receipt,
        receiptLanguage: "es-ES",
        policy: RECEIPT_POLICY,
        languages: ["es-ES", "ca-ES", "gl-ES", "eu-ES"],
        warningLanguages: ["gl-ES", "eu-ES"],
        receiptPrinter: { id: null, choices: [], venue: null },
        operationDescriptionRequired: false,
        venueAddress: VENUE_ADDRESS,
      });
      expect((await getReceiptOverHttp(app, cookie)).receipt).toEqual({
        email: "legacy@venue.test",
        phone: "+34 910 000 000",
        footerMessage: { "es-ES": "Global" },
        printAddress: false,
      });
    },
  );

  it.each([
    [
      { headerSubtitle: { "es-ES": 12 } },
      { reason: "not_string", field: "headerSubtitle", language: "es-ES" },
    ],
    [
      { headerSubtitle: { unknown: "Text" } },
      { reason: "invalid_language", field: "headerSubtitle" },
    ],
    [{ printAddress: "false" }, { reason: "not_boolean", field: "printAddress" }],
    [{ phone: "512 345 678" }, { reason: "invalid_phone", field: "phone" }],
    [null, { reason: "not_object" }],
  ])("refuses a department invalid value without writes (%j)", async (receipt, params) => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const id = await departmentFixture();
    const res = await putTrim(app, cookie, departmentReceiptPath(id), { receipt });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "receipt.invalid", params } });
    expect(
      await suite.db
        .select()
        .from(departments)
        .where(and(eq(departments.id, id), sql`${departments.receiptUpdatedAt} is not null`)),
    ).toEqual([]);
  });

  it("saves receipt text while retaining an unchanged old phone", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const id = await departmentFixture();
    const phone = "512 345 678";
    await seedDepartmentReceipt(suite.db, id, { phone: phone + " " });
    const receipt = { phone, email: "bar@example.com" };
    expect((await putTrim(app, cookie, departmentReceiptPath(id), { receipt })).status).toBe(204);
    const saved = await app.request(departmentReceiptPath(id), { headers: { cookie } });
    expect(await saved.json()).toMatchObject({ receipt: { ...receipt, phone: phone + " " } });
  });

  it.each([false, true])(
    "round trips department address %s and its authored description",
    async (printAddress) => {
      await setupVenue();
      const app = mountApp();
      const cookie = await login(app, MANAGER_EMAIL);
      const id = await departmentFixture();
      const receipt = { printAddress, operationDescription: "Dining service" };
      expect((await putTrim(app, cookie, departmentReceiptPath(id), { receipt })).status).toBe(204);
      const response = await app.request(departmentReceiptPath(id), { headers: { cookie } });
      expect(response.status).toBe(200);
      expect((await response.json()).receipt).toEqual(receipt);
      const [stored] = await suite.db.select().from(departments).where(eq(departments.id, id));
      expect({
        ...stored!.receiptText,
        operationDescription: stored!.operationDescription,
      }).toEqual(receipt);
    },
  );

  it("refuses missing department on GET and PUT", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const id = randomUUID();
    for (const res of [
      await app.request(departmentReceiptPath(id), { headers: { cookie } }),
      await putTrim(app, cookie, departmentReceiptPath(id), { receipt: {} }),
    ]) {
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({
        error: { code: "department.not_found", params: { departmentId: id } },
      });
    }
  });

  it.each(["department", "primary department"])(
    "requires venue permission for %s GET and PUT",
    async (kind) => {
      await setupVenue();
      const app = mountApp();
      const cookie = await login(app, STAFF_EMAIL);
      const id = await departmentFixture();
      const path = kind === "department" ? departmentReceiptPath(id) : await receiptPath();
      for (const res of [
        await app.request(path, { headers: { cookie } }),
        await putTrim(app, cookie, path, kind === "department" ? { receipt: {} } : { receipt: {} }),
      ]) {
        expect(res.status).toBe(403);
        expect((await res.json()) as unknown).toMatchObject({
          error: { code: "authorization.not_permitted" },
        });
      }
    },
  );

  it.each([
    {},
    { settings: null },
    { settings: { printAddress: null } },
    { settings: { phone: "+34 910 000 000" } },
  ])(
    "the retired defaults endpoint refuses every old envelope without writing (%j)",
    async (body) => {
      await setupVenue();
      const app = mountApp();
      const cookie = await login(app, MANAGER_EMAIL);

      expect((await putTrim(app, cookie, "/management-api/receipt-settings", body)).status).toBe(
        404,
      );
    },
  );
  it("omitting the department address switch clears it without inventing defaults", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    expect(
      (
        await putReceiptOverHttp(app, cookie, {
          printAddress: false,
          headerSubtitle: { "es-ES": "Retained subtitle" },
        })
      ).status,
    ).toBe(204);
    expect((await getReceiptOverHttp(app, cookie)).receipt).toEqual({
      printAddress: false,
      headerSubtitle: { "es-ES": "Retained subtitle" },
    });
    expect((await putReceiptOverHttp(app, cookie, {})).status).toBe(204);
    expect((await getReceiptOverHttp(app, cookie)).receipt).toEqual({});
  });
});

describe("department logo ownership and route failure boundaries", () => {
  it("reuses only the department's pair and clearing either department keeps the other", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const id = await departmentFixture();
    const logo = await libraryImage(51);
    expect((await putReceiptOverHttp(app, cookie, { logo })).status).toBe(204);
    expect(
      (await putTrim(app, cookie, departmentReceiptPath(id), { receipt: { logo } })).status,
    ).toBe(204);
    const [before] = await suite.db.select().from(departments).where(eq(departments.id, id));
    await spoilImageBytes(logo);
    expect(
      (
        await putTrim(app, cookie, departmentReceiptPath(id), {
          receipt: { logo, footerMessage: { "es-ES": "Gracias" } },
        })
      ).status,
    ).toBe(204);
    expect(
      (await suite.db.select().from(departments).where(eq(departments.id, id)))[0]!
        .receiptLogoRasters,
    ).toEqual(before!.receiptLogoRasters);
    expect(
      (
        await putTrim(app, cookie, await receiptPath(), {
          receipt: { logo, headerSubtitle: { "es-ES": "Venue" } },
        })
      ).status,
    ).toBe(204);
    expect((await storedReceipt())!.logoRasters).toBeDefined();
    expect((await putTrim(app, cookie, departmentReceiptPath(id), { receipt: {} })).status).toBe(
      204,
    );
    expect(
      (await suite.db.select().from(departments).where(eq(departments.id, id)))[0]!
        .receiptLogoRasters,
    ).toBeNull();
    expect((await storedReceipt())!.logoRasters).toBeDefined();
    await suite.db
      .update(departments)
      .set({
        receiptLogoImageId: before!.receiptLogoImageId,
        receiptLogoRasters: before!.receiptLogoRasters,
      })
      .where(eq(departments.id, id));
    expect((await putTrim(app, cookie, await receiptPath(), { receipt: {} })).status).toBe(204);
    expect((await storedReceipt())!.logoRasters).toBeUndefined();
    expect(
      (await suite.db.select().from(departments).where(eq(departments.id, id)))[0]!
        .receiptLogoRasters,
    ).toEqual(before!.receiptLogoRasters);
  });

  it("does not borrow another department pair with the same filename", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const id = await departmentFixture();
    const logo = await libraryImage(52);
    expect((await putReceiptOverHttp(app, cookie, { logo })).status).toBe(204);
    await spoilImageBytes(logo);
    const res = await putTrim(app, cookie, departmentReceiptPath(id), { receipt: { logo } });
    expect(res.status).toBe(422);
    expect((await res.json()) as unknown).toMatchObject({ error: { code: "image.invalid_file" } });
    expect(
      await suite.db
        .select()
        .from(departments)
        .where(and(eq(departments.id, id), sql`${departments.receiptUpdatedAt} is not null`)),
    ).toEqual([]);
  });

  it.each(["department", "primary department"])(
    "refuses an unknown logo for %s without saving",
    async (kind) => {
      await setupVenue();
      const app = mountApp();
      const cookie = await login(app, MANAGER_EMAIL);
      const id = await departmentFixture();
      const logo = `${"c".repeat(64)}.png`;
      const res = await putTrim(
        app,
        cookie,
        kind === "department" ? departmentReceiptPath(id) : await receiptPath(),
        kind === "department" ? { receipt: { logo } } : { receipt: { logo } },
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "receipt.invalid", params: { field: "logo", reason: "image_not_found" } },
      });
      expect(
        await suite.db
          .select()
          .from(departments)
          .where(and(eq(departments.id, id), sql`${departments.receiptUpdatedAt} is not null`)),
      ).toEqual([]);
      expect(await storedReceipt()).toBeUndefined();
    },
  );

  it("redraws a corrupt explicit pair", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const id = await departmentFixture();
    const logo = await libraryImage(53);
    expect(
      (await putTrim(app, cookie, departmentReceiptPath(id), { receipt: { logo } })).status,
    ).toBe(204);
    const [before] = await suite.db.select().from(departments).where(eq(departments.id, id));
    await suite.db.update(departments).set({
      receiptLogoRasters: {
        ...before!.receiptLogoRasters!,
        "80mm": { widthDots: 8, heightDots: 1, data: "" },
      },
    });
    expect(
      (await putTrim(app, cookie, departmentReceiptPath(id), { receipt: { logo } })).status,
    ).toBe(204);
    expect(
      (await suite.db.select().from(departments).where(eq(departments.id, id)))[0]!
        .receiptLogoRasters,
    ).toEqual(before!.receiptLogoRasters);
  });

  it.each(["department", "primary department"])(
    "rechecks image presence before %s writes",
    async (kind) => {
      await setupVenue();
      const app = mountApp();
      const cookie = await login(app, MANAGER_EMAIL);
      const id = await departmentFixture();
      const logo = await libraryImage(54);
      const res = await queuedInOrder(
        async () =>
          putTrim(
            app,
            cookie,
            kind === "department" ? departmentReceiptPath(id) : await receiptPath(),
            kind === "department" ? { receipt: { logo } } : { receipt: { logo } },
          ),
        () =>
          withTransaction(suite.db, async (tx) => {
            await tx.delete(mediaImages).where(eq(mediaImages.filename, logo));
          }),
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "receipt.invalid", params: { field: "logo", reason: "image_not_found" } },
      });
      expect(
        await suite.db
          .select()
          .from(departments)
          .where(and(eq(departments.id, id), sql`${departments.receiptUpdatedAt} is not null`)),
      ).toEqual([]);
      expect(await storedReceipt()).toBeUndefined();
    },
  );

  it("refuses malformed and absent department bodies", async () => {
    await setupVenue();
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const id = await departmentFixture();
    for (const body of [null, [], {}]) {
      const res = await putTrim(app, cookie, departmentReceiptPath(id), body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "receipt" } },
      });
    }
  });

  it.each(["department", "primary department"])("requires a session for %s", async (kind) => {
    await setupVenue();
    const app = mountApp();
    const id = await departmentFixture();
    const path = kind === "department" ? departmentReceiptPath(id) : await receiptPath();
    for (const res of [
      await app.request(path),
      await putTrim(app, "", path, kind === "department" ? { receipt: {} } : { receipt: {} }),
    ]) {
      expect(res.status).toBe(401);
      expect((await res.json()) as unknown).toMatchObject({
        error: { code: "management_session.required" },
      });
    }
  });
});

describe("optional receipt source failures within one transaction", () => {
  it.each([[false, true]])(
    "department refusal retains the transaction",
    async (_failGlobal, failDepartment) => {
      await setupVenue();
      const id = await departmentFixture();

      await seedDepartmentReceipt(suite.db, id, { headerSubtitle: { "es-ES": "Sala" } });
      const { VENUE_SERVICE } = await import("./modules.js");
      const events: unknown[] = [];
      const select = vi.spyOn(suite.db, "select");
      try {
        await withTransaction(suite.db, async (tx) => {
          if (failDepartment)
            select.mockImplementationOnce(() => {
              throw new Error("department SELECT");
            });
          const department = await VENUE_SERVICE.readPrintedDepartmentReceipt(
            tx,
            {
              ...venueCfg!,
              receiptLanguages: ["es-ES"],
              receiptDiagnostic: (event) => events.push(event),
            },
            id,
            "80mm",
          );
          expect(department).toEqual({
            receipt: failDepartment ? {} : { headerSubtitle: { "es-ES": "Sala" } },
            logo: null,
            ...(failDepartment ? { unreadable: true } : {}),
          });
          await tx
            .update(departments)
            .set({ receiptUpdatedAt: "2026-10-10T02:00:00Z" })
            .where(eq(departments.id, id));
        });
        expect(events).toEqual([
          ...(failDepartment
            ? [
                {
                  operation: "readPrintedDepartmentReceipt",
                  departmentId: id,
                  code: "receipt.read_failed",
                },
              ]
            : []),
        ]);
        const [committed] = await suite.db
          .select({ updatedAt: departments.receiptUpdatedAt })
          .from(departments)
          .where(eq(departments.id, id));
        expect(committed!.updatedAt).toBe("2026-10-10T02:00:00Z");
      } finally {
        select.mockRestore();
      }
    },
  );
});

describe("A998 admin account authority", () => {
  it("blocks the manager email-change and password-reset takeover of an admin", async () => {
    await setupVenue();
    const [admin] = (
      await suite.db.execute<{ id: string }>(
        sql`select id from persons where email = 'owner@example.test'`,
      )
    ).rows;
    const sent: Parameters<MailSink>[0][] = [];
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    const managerCookie = await login(app, MANAGER_EMAIL);
    const changed = await app.request(`/management-api/staff/${admin!.id}`, {
      method: "PUT",
      headers: { cookie: managerCookie, "content-type": "application/json" },
      body: JSON.stringify({
        displayName: "Owner",
        firstNames: "Venue",
        lastNames: "Owner",
        telephone: null,
        email: "manager-controlled@example.test",
        status: "active",
      }),
    });
    const requested = await app.request("/management-api/password-reset", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "manager-controlled@example.test" }),
    });
    await app.settle();
    await app.flushMail();
    let completionStatus: number | null = null;
    if (sent.length > 0) {
      const completed = await app.request("/management-api/account-actions/complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: sent[0]!.email,
          code: sent[0]!.code,
          purpose: "password_reset",
          password: "manager chosen password",
        }),
      });
      completionStatus = completed.status;
    }
    const signedIn = await app.request("/management-api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "manager-controlled@example.test",
        password: "manager chosen password",
      }),
    });
    expect({
      edit: changed.status,
      reset: requested.status,
      delivered: sent.length,
      completion: completionStatus,
      signIn: signedIn.status,
    }).toEqual({ edit: 403, reset: 202, delivered: 0, completion: null, signIn: 401 });
    expect(await changed.json()).toMatchObject({
      error: { code: "person.holds_more", params: { personId: admin!.id } },
    });
    expect(await signedIn.json()).toMatchObject({ error: { code: "password.invalid" } });
    expect(
      (
        await suite.db.execute<{ email: string }>(
          sql`select email from persons where id = ${admin!.id}`,
        )
      ).rows,
    ).toEqual([{ email: "owner@example.test" }]);
  });
});

describe("A998 staff route authority", () => {
  it.each(
    [
      { action: "reset-pin", status: "active" },
      { action: "reset-login", status: "active" },
      { action: "reactivate", status: "suspended" },
      { action: "invitation", status: "pending" },
      { action: "deactivate", status: "active" },
    ].flatMap((entry) => ["admin", "staff"].map((role) => ({ ...entry, role }))),
  )(
    "refuses a manager's $action on a $role before any change or email",
    async ({ action, status, role }) => {
      const { staffId } = await setupVenue();
      if (role === "staff") await withTransaction(suite.db, removeManagerPersonAdmin);
      await setBuiltInRoleForTest(suite.db, staffId, role as "admin" | "staff");
      await suite.db
        .update(persons)
        .set(withFoldedPersonChanges({ status: status as "active" | "pending" | "suspended" }))
        .where(eq(persons.id, staffId));
      const before = await suite.db.select().from(persons).where(eq(persons.id, staffId));
      const sent: Parameters<MailSink>[0][] = [];
      const app = mountApp(async (message) => {
        sent.push(message);
        return "sent";
      });
      const cookie = await login(app, MANAGER_EMAIL);
      const response = await app.request(`/management-api/staff/${staffId}/${action}`, {
        method: "POST",
        headers: { cookie },
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        error:
          role === "admin"
            ? { code: "person.holds_more", params: { personId: staffId } }
            : { code: "authorization.not_permitted", params: { permission: "person.admin" } },
      });
      await app.flushMail();
      expect(sent).toEqual([]);
      expect(await suite.db.select().from(persons).where(eq(persons.id, staffId))).toEqual(before);
    },
  );
  it("refuses a manager's invitation creating an admin", async () => {
    await setupVenue();
    const sent: Parameters<MailSink>[0][] = [];
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    const cookie = await login(app, MANAGER_EMAIL);
    const response = await app.request("/management-api/staff", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(
        invitationBody("New Admin", "new-admin@example.test", { roleIds: [builtIns.admin] }),
      ),
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: "role.not_permitted", params: { roleId: builtIns.admin } },
    });
    expect(await countPersonsNamed("New Admin")).toBe(0);
    await app.flushMail();
    expect(sent).toEqual([]);
  });
});

it("rechecks person.admin authority lost after the invitation preflight", async () => {
  const { staffId } = await setupVenue();
  await suite.db
    .update(persons)
    .set(withFoldedPersonChanges({ status: "pending" }))
    .where(eq(persons.id, staffId));
  const sent: Parameters<MailSink>[0][] = [];
  const app = mountApp(async (message) => {
    sent.push(message);
    return "sent";
  });
  const cookie = await login(app, "owner@example.test", "dashPass123");
  const original = suite.db.withWriteLock.bind(suite.db);
  let requests = 0;
  let changing = false;
  const spy = vi.spyOn(suite.db, "withWriteLock").mockImplementation((body) => {
    if (!changing && ++requests === 2) {
      changing = true;
      return withTransaction(suite.db, async (tx) => {
        await setBuiltInRoleForTest(
          tx,
          (
            await tx
              .select({ id: persons.id })
              .from(persons)
              .where(eq(persons.email, "owner@example.test"))
          )[0]!.id,
          "manager",
        );
        await removeManagerPersonAdmin(tx);
      }).then(() => original(body));
    }
    return original(body);
  });
  try {
    const response = await app.request(`/management-api/staff/${staffId}/invitation`, {
      method: "POST",
      headers: { cookie },
    });
    expect(changing).toBe(true);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "person.admin" } },
    });
    await app.flushMail();
    expect(sent).toEqual([]);
    expect(
      (await suite.db.execute(sql`select id from account_actions where person_id = ${staffId}`))
        .rows,
    ).toEqual([]);
  } finally {
    spy.mockRestore();
  }
});

it("refuses a manager suspending an admin through details with the same email", async () => {
  const { staffId } = await setupVenue();
  await setBuiltInRoleForTest(suite.db, staffId, "admin");
  const before = await suite.db.select().from(persons).where(eq(persons.id, staffId));
  const app = mountApp();
  const cookie = await login(app, MANAGER_EMAIL);
  const response = await app.request(`/management-api/staff/${staffId}`, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(invitationBody("Existing Admin", STAFF_EMAIL, { status: "suspended" })),
  });
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({
    error: { code: "person.holds_more", params: { personId: staffId } },
  });
  expect(await suite.db.select().from(persons).where(eq(persons.id, staffId))).toEqual(before);
});

it("keeps the original invitation usable after promotion to Supervisor and Admin", async () => {
  await setupVenue();
  const sent: Parameters<MailSink>[0][] = [];
  const app = mountApp(async (message) => {
    sent.push(message);
    return "sent";
  });
  const managerCookie = await login(app, "owner@example.test", "dashPass123");
  const adminCookie = await login(app, "owner@example.test", "dashPass123");
  const body = invitationBody("Future Admin", "manager-alias@example.test");
  const invited = await app.request("/management-api/staff", {
    method: "POST",
    headers: { cookie: managerCookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(invited.status).toBe(201);
  const { id } = (await invited.json()) as { id: string };
  await app.flushMail();
  expect(sent).toHaveLength(1);
  const originalCode = sent[0]!.code;
  const supervised = await app.request(`/management-api/staff/${id}`, {
    method: "PUT",
    headers: { cookie: adminCookie, "content-type": "application/json" },
    body: JSON.stringify({
      accessRoles: { roleIds: [builtIns.supervisor], expectedRoleIds: [builtIns.staff] },
    }),
  });
  expect(supervised.status).toBe(204);
  expect(await builtInRoleForTest(suite.db, id)).toBe("supervisor");
  const promoted = await app.request(`/management-api/staff/${id}`, {
    method: "PUT",
    headers: { cookie: adminCookie, "content-type": "application/json" },
    body: JSON.stringify({
      accessRoles: { roleIds: [builtIns.admin], expectedRoleIds: [builtIns.supervisor] },
    }),
  });
  expect(promoted.status).toBe(204);
  expect(await builtInRoleForTest(suite.db, id)).toBe("admin");
  const complete = (code: string | undefined) =>
    app.request("/management-api/account-actions/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "manager-alias@example.test",
        code,
        purpose: "invitation",
        password: "new owner password",
        pin: "4321",
      }),
    });
  const completed = await complete(originalCode);
  expect(sent).toHaveLength(1);
  expect(completed.status).toBe(200);
  expect(await completed.json()).toEqual({ personId: id, authenticated: true });
  expect(completed.headers.get("set-cookie")).toContain("waitron_management_session=");
});

describe("A1000 non-admin account authority", () => {
  it("blocks the manager email-change and password-reset takeover of a non-admin", async () => {
    await setupVenue();
    const [admin] = (
      await suite.db.execute<{ id: string }>(
        sql`select id from persons where display_name = 'The Clerk'`,
      )
    ).rows;
    const sent: Parameters<MailSink>[0][] = [];
    const app = mountApp(async (message) => {
      sent.push(message);
      return "sent";
    });
    const managerCookie = await login(app, MANAGER_EMAIL);
    const changed = await app.request(`/management-api/staff/${admin!.id}`, {
      method: "PUT",
      headers: { cookie: managerCookie, "content-type": "application/json" },
      body: JSON.stringify({
        displayName: "Owner",
        firstNames: "Venue",
        lastNames: "Owner",
        telephone: null,
        email: "manager-controlled@example.test",
        status: "active",
      }),
    });
    const requested = await app.request("/management-api/password-reset", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "manager-controlled@example.test" }),
    });
    await app.settle();
    await app.flushMail();
    let completionStatus: number | null = null;
    if (sent.length > 0) {
      const completed = await app.request("/management-api/account-actions/complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: sent[0]!.email,
          code: sent[0]!.code,
          purpose: "password_reset",
          password: "manager chosen password",
        }),
      });
      completionStatus = completed.status;
    }
    const signedIn = await app.request("/management-api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "manager-controlled@example.test",
        password: "manager chosen password",
      }),
    });
    expect({
      edit: changed.status,
      reset: requested.status,
      delivered: sent.length,
      completion: completionStatus,
      signIn: signedIn.status,
    }).toEqual({ edit: 403, reset: 202, delivered: 0, completion: null, signIn: 401 });
    expect(await changed.json()).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "person.email" } },
    });
    expect(await signedIn.json()).toMatchObject({ error: { code: "password.invalid" } });
    expect(
      (
        await suite.db.execute<{ email: string }>(
          sql`select email from persons where id = ${admin!.id}`,
        )
      ).rows,
    ).toEqual([{ email: STAFF_EMAIL }]);
  });
});

it("preserves a manager changing their own email through staff details", async () => {
  const { managerId } = await setupVenue();
  const sent: Parameters<MailSink>[0][] = [];
  const app = mountApp(async (message) => {
    sent.push(message);
    return "sent";
  });
  const cookie = await login(app, MANAGER_EMAIL);
  const saved = await app.request(`/management-api/staff/${managerId.toUpperCase()}`, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(
      invitationBody("The Manager", "own-replacement@example.test", {
        status: "active",
      }),
    ),
  });
  expect(saved.status).toBe(204);
  expect(
    await suite.db
      .select({ email: persons.email, status: persons.status })
      .from(persons)
      .where(eq(persons.id, managerId))
      .then(async (rows) => {
        const role = await builtInRoleForTest(suite.db, managerId);
        return rows.map((row) => ({ ...row, role }));
      }),
  ).toEqual([{ email: "own-replacement@example.test", role: "manager", status: "active" }]);
  await app.flushMail();
  expect(sent).toEqual([]);
  const expired = await app.request("/management-api/staff", { headers: { cookie } });
  expect(expired.status).toBe(401);
  expect(await expired.json()).toMatchObject({ error: { code: "management_session.required" } });
});

it("requires a second proof outside and leaves local passwords available", async () => {
  const { managerId } = await setupVenue();
  const log = vi.fn<Logger>();
  const local = mountApp(undefined, undefined, undefined, log);
  const staff = createStaffApp(local, async () => "https://staff.example.test");
  const attempt = (password: string, totp?: string) =>
    staff.request("https://staff.example.test/management-api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: MANAGER_EMAIL, password, totp }),
    });
  const refused = await attempt(PASSWORD);
  expect(refused.status).toBe(401);
  expect(refused.headers.has("set-cookie")).toBe(false);
  expect(await refused.json()).toEqual({ error: { code: "password.invalid", params: {} } });
  await login(local, MANAGER_EMAIL);
  const secret = await enrolAuthenticator(suite.db, managerId, {
    current: { version: 1, key: TOTP_KEY },
  });
  const failures = Array.from({ length: 4 }, () => attempt("wrong"));
  const accepted = await attempt(PASSWORD, generateSync({ secret }));
  expect(accepted.status).toBe(200);
  expect(accepted.headers.get("set-cookie")).toContain("waitron_management_session=");
  expect(accepted.headers.get("set-cookie")).toContain("; Secure");
  for (const failed of failures) expect((await failed).status).toBe(401);
  expect(log).toHaveBeenCalledWith(
    "warn",
    "password.invalid",
    expect.objectContaining({ logReason: "wrong_password" }),
  );
  expect(log).toHaveBeenCalledWith(
    "warn",
    "password.invalid",
    expect.objectContaining({ logReason: "not_enrolled" }),
  );
}, 20000);

it("requires a real session for the staff roster through the remote entrance", async () => {
  const { managerId } = await setupVenue();
  const local = mountApp(),
    staff = createStaffApp(local, async () => "https://staff.example.test");
  const url = "https://staff.example.test/management-api/staff-roster";
  expect((await local.request("/management-api/staff-roster")).status).toBe(200);
  const anonymous = await staff.request(url);
  expect(anonymous.status).toBe(401);
  expect(await anonymous.json()).toEqual({
    error: { code: "management_session.required", params: {} },
  });
  const localCookie = await login(local, MANAGER_EMAIL);
  expect((await staff.request(url, { headers: { cookie: localCookie } })).status).toBe(401);
  const cookie = await outsideCookie(suite.db, managerId);
  const signed = await staff.request(url, { headers: { cookie } });
  expect(signed.status).toBe(200);
  expect(await signed.json()).toEqual(
    expect.arrayContaining([{ personId: expect.any(String), displayName: "The Manager" }]),
  );
});

it("answers the signed-in remote roster while a venue write is open without touching the session", async () => {
  const { managerId, staffId } = await setupVenue();
  const local = mountApp();
  const staff = createStaffApp(local, async () => "https://staff.example.test");
  const cookie = await outsideCookie(suite.db, managerId);
  const session = eq(dashboardSessions.personId, managerId);
  const lastSeenAt = new Date(Date.now() - 60_000).toISOString();
  await suite.db.update(dashboardSessions).set({ lastSeenAt }).where(session);
  const response = await readDuringWrite(
    suite.db,
    (tx) =>
      tx
        .update(persons)
        .set(withFoldedPersonChanges({ displayName: "Renamed" }))
        .where(eq(persons.id, staffId)),
    () =>
      staff.request("https://staff.example.test/management-api/staff-roster", {
        headers: { cookie },
      }),
  );
  expect(response.status).toBe(200);
  expect(
    await suite.db
      .select({ lastSeenAt: dashboardSessions.lastSeenAt })
      .from(dashboardSessions)
      .where(session),
  ).toEqual([{ lastSeenAt }]);
});

it("hides Google and refuses login, linking and callback on the staff listener", async () => {
  await setupVenue();
  const exchange = vi.fn<typeof exchangeGoogleCode>();
  const local = mountApp(undefined, undefined, { exchange });
  const origin = "https://staff.example.test";
  const staff = createStaffApp(local, async () => origin);
  const base = origin + "/management-api/";
  const config = base + "google/config";
  expect(await (await local.request(config)).json()).toMatchObject({ configured: true });
  expect(await (await staff.request(config)).json()).toMatchObject({
    configured: false,
    outside: true,
  });
  for (const route of ["google/login", "session/me/google", "google/callback"]) {
    const method = route === "google/callback" ? "GET" : "POST";
    const response = await staff.request(base + route, { method });
    expect(response.status).toBe(404);
    expect(response.headers.has("set-cookie")).toBe(false);
  }
  expect(exchange).not.toHaveBeenCalled();
});

it("keeps local reset requests available when the outside allowance runs out", async () => {
  await setupVenue();
  const sent: AccountEmail[] = [];
  const local = mountApp(async (message) => {
    sent.push(message);
    return "sent";
  });
  const origin = "https://staff.example.test";
  const staff = createStaffApp(local, async () => origin);
  for (let i = 0; i <= 30; i++) {
    const reply = await staff.request(origin + "/management-api/password-reset", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: STAFF_EMAIL }),
    });
    expect.soft(reply.status).toBe(202);
  }
  await local.settle();
  await local.flushMail();
  expect(sent).toHaveLength(1);
  expect((await requestReset(local, STAFF_EMAIL)).status).toBe(202);
  await local.settle();
  await local.flushMail();
  expect(sent).toHaveLength(2);
});

it.each(["password-reset", "session"])(
  "does mail work without leaving mail for an outside %s refusal",
  async (route) => {
    await setupVenue();
    const local = mountApp(async () => "sent");
    const origin = "https://staff.example.test";
    const staff = createStaffApp(local, async () => origin);
    await suite.db.execute(sql`create temp table mail_writes (id text)`);
    try {
      await suite.db.execute(sql`create temp trigger track_mail after insert on main.outgoing_mail
      begin insert into mail_writes values (new.id); end`);
      const body =
        route === "session"
          ? { email: MANAGER_EMAIL, password: "wrong", codeRequest: "login" }
          : { email: "unknown@example.test" };
      const reply = await staff.request(origin + "/management-api/" + route, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(reply.status).toBe(202);
      await local.settle();
      expect(suite.db.all(sql`select id from mail_writes`)).toHaveLength(1);
      expect(await suite.db.select().from(outgoingMail)).toHaveLength(0);
    } finally {
      await suite.db.execute(sql`drop trigger if exists temp.track_mail`);
      await suite.db.execute(sql`drop table temp.mail_writes`);
    }
  },
);

it("keeps the outside reset allowance for accounts and answers every address alike", async () => {
  await setupVenue();
  const local = mountApp(async () => "sent");
  const origin = "https://staff.example.test";
  const staff = createStaffApp(local, async () => origin);
  const request = async (email: string) => {
    const reply = await staff.request(origin + "/management-api/password-reset", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
    return { status: reply.status, body: await reply.text(), headers: [...reply.headers] };
  };
  const unknown = await request("unknown@example.test");
  expect(unknown).toMatchObject({ status: 202, body: "" });
  for (let i = 1; i < ACCOUNT_ACTION_GLOBAL_RATE_MAX; i++) {
    expect(await request("unknown" + i + "@example.test")).toEqual(unknown);
    if (i % 25 === 0) await local.settle();
  }
  expect(await request(STAFF_EMAIL)).toEqual(unknown);
  await local.settle();
  expect(await suite.db.select().from(outgoingMail)).toHaveLength(1);
});

it("sends a password-reset code for a request on the remote staff site", async () => {
  await setupVenue();
  const sent: Parameters<MailSink>[0][] = [];
  const local = mountApp(async (message) => {
    sent.push(message);
    return "sent";
  });
  const staff = createStaffApp(local, async () => "https://staff.example.test");
  expect(
    (
      await staff.request("https://staff.example.test/management-api/password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: STAFF_EMAIL }),
      })
    ).status,
  ).toBe(202);
  await local.settle();
  await local.flushMail();
  expect(sent).toHaveLength(1);
  expect(sent[0]!.code).toEqual(
    expect.stringMatching(/^[2-9A-HJKMNP-Z]{4}(?:-[2-9A-HJKMNP-Z]{4}){2}$/),
  );
  expect(sent[0]!.actionUrl).toBe("https://staff.example.test");
});

describe("queued invitation answers", () => {
  for (const action of ["create", "invitation", "reset-login", "reactivate"] as const) {
    it.each(["smtp", "cloud", "local_capture", "unconfigured"] as const)(
      `${action} queues according to %s delivery availability`,
      async (mode) => {
        const { staffId } = await setupVenue();
        if (action === "invitation" || action === "reactivate")
          await suite.db
            .update(persons)
            .set(
              withFoldedPersonChanges({
                status: action === "invitation" ? "pending" : "suspended",
              }),
            )
            .where(eq(persons.id, staffId));
        const app = mountApp(undefined, undefined, undefined, noopLog, async () => mode);
        const cookie = await login(app, "owner@example.test", "dashPass123");
        const res = await app.request(
          action === "create"
            ? "/management-api/staff"
            : `/management-api/staff/${staffId}/${action}`,
          {
            method: "POST",
            headers: { "content-type": "application/json", cookie },
            ...(action === "create"
              ? {
                  body: JSON.stringify(
                    invitationBody("Delivery Recipient", "delivery@example.test"),
                  ),
                }
              : {}),
          },
        );
        expect(res.status).toBe(action === "create" ? 201 : 200);
        const body = (await res.json()) as { id?: string };
        expect(body).toEqual({
          ...(action === "create" ? { id: expect.any(String) } : {}),
          ...(mode === "unconfigured"
            ? { invitationSent: false, problem: "email.unconfigured", uncertain: false }
            : { invitationSent: true, delivery: mode === "local_capture" ? "captured" : "queued" }),
        });
        const id = body.id ?? staffId;
        expect((await suite.db.select().from(persons).where(eq(persons.id, id)))[0]?.status).toBe(
          "pending",
        );
        expect(suite.db.all(sql`select id from account_actions where person_id=${id}`)).toEqual([]);
        const managerId = suite.db.get<{ id: string }>(
          sql`select id from persons where email='owner@example.test'`,
        )!.id;
        expect(
          suite.db.all(
            sql`select status, requested_by, params from outgoing_mail where person_id=${id} and kind='account_action'`,
          ),
        ).toEqual(
          mode === "unconfigured"
            ? []
            : [
                {
                  status: "pending",
                  requested_by: managerId,
                  params: JSON.stringify({ purpose: "invitation", origin: "http://localhost" }),
                },
              ],
        );
      },
    );
  }

  it("keeps public reset empty and immediate while sanitising the eventual delivery failure", async () => {
    const { staffId } = await setupVenue();
    const log = vi.fn<Logger>();
    let sends = 0;
    const app = mountApp(
      async () => {
        sends++;
        throw Object.assign(new Error("PASSWORD-SENTINEL https://action.invalid/SECRET"), {
          code: "PROVIDER-CODE-SENTINEL",
        });
      },
      undefined,
      undefined,
      log,
    );
    const response = await requestReset(app, STAFF_EMAIL);
    expect([response.status, await response.text()]).toEqual([202, ""]);
    await app.flushMail();
    const row = suite.db.get<{ id: string; status: string }>(
      sql`select id,status from outgoing_mail where person_id=${staffId}`,
    )!;
    expect(row.status).toBe("unknown");
    expect(log.mock.calls.filter((call) => call[1] === "mail.send_failed")).toEqual([
      [
        "error",
        "mail.send_failed",
        { kind: "account_action", mailId: row.id, errorCode: "email.test_refused" },
      ],
    ]);
    expect(sends).toBe(1);
    for (const secret of [
      "PASSWORD-SENTINEL",
      "https://action.invalid/SECRET",
      "PROVIDER-CODE-SENTINEL",
    ])
      expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
  });

  it("resets credentials again during cooldown without queueing another invitation", async () => {
    const { staffId } = await setupVenue();
    let code: string | undefined;
    const app = mountApp(async (message) => {
      code = message.code;
      throw new Error("relay down");
    });
    const cookie = await login(app, "owner@example.test", "dashPass123");
    const request = (action: string) =>
      app.request(`/management-api/staff/${staffId}/${action}`, {
        method: "POST",
        headers: { cookie },
      });
    const first = await request("reset-login");
    expect(await first.json()).toEqual({ invitationSent: true, delivery: "queued" });
    await app.flushMail();
    expect(suite.db.get(sql`select status from outgoing_mail where person_id=${staffId}`)).toEqual({
      status: "unknown",
    });
    const completed = await app.request("/management-api/account-actions/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: STAFF_EMAIL,
        code,
        purpose: "invitation",
        password: PASSWORD,
        pin: "2468",
      }),
    });
    expect(completed.status).toBe(200);
    const before = await suite.db
      .select({ password: persons.passwordHash, pin: persons.pinHash, status: persons.status })
      .from(persons)
      .where(eq(persons.id, staffId));
    expect(before[0]?.password).not.toBeNull();
    const retry = await request("reset-login");
    expect(await retry.json()).toEqual({ invitationSent: false });
    expect(
      await suite.db
        .select({ password: persons.passwordHash, pin: persons.pinHash, status: persons.status })
        .from(persons)
        .where(eq(persons.id, staffId)),
    ).toEqual([{ password: null, pin: null, status: "pending" }]);
  });
});

describe("queued account requests", () => {
  it("answers 202 and queues only a known reset when the box can send email", async () => {
    const { managerId } = await setupVenue();
    const app = mountApp(undefined, undefined, undefined, noopLog, async () => "smtp");
    for (const email of [MANAGER_EMAIL, "unknown-queued@example.test"]) {
      expect((await requestReset(app, email)).status).toBe(202);
      await app.settle();
    }
    expect(suite.db.all(sql`select person_id, params from outgoing_mail`)).toEqual([
      {
        person_id: managerId,
        params: JSON.stringify({ purpose: "password_reset", origin: "http://localhost" }),
      },
    ]);
    expect(suite.db.all(sql`select id from account_actions`)).toEqual([]);
  });

  it.each([
    ["is unconfigured", async () => "unconfigured" as const],
    ["is not provided", undefined],
  ])("refuses every reset alike when the mail mode %s", async (_case, mode) => {
    await setupVenue();
    const app = mountApp(undefined, undefined, undefined, noopLog, mode);
    for (const email of [MANAGER_EMAIL, "unknown-queued@example.test", undefined]) {
      const response = await requestReset(app, email);
      expect(response.status).toBe(409);
      expect(await response.text()).toBe(
        '{"error":{"code":"account_action.delivery_unavailable","params":{}}}',
      );
      await app.settle();
    }
    expect(suite.db.all(sql`select id from outgoing_mail`)).toEqual([]);
    expect(suite.db.all(sql`select id from account_actions`)).toEqual([]);
  });

  it("fails every reset alike, and queues nothing, when the mail mode cannot be read", async () => {
    await setupVenue();
    const app = mountApp(undefined, undefined, undefined, noopLog, async () => {
      throw new Error("the mail settings could not be read");
    });
    for (const email of [MANAGER_EMAIL, "unknown-queued@example.test"]) {
      const response = await requestReset(app, email);
      expect(response.status).toBe(500);
      expect(await response.text()).toBe('{"error":{"code":"server.internal"}}');
      await app.settle();
    }
    expect(suite.db.all(sql`select id from outgoing_mail`)).toEqual([]);
  });

  it("queues nothing when the box stops being able to send after the reset was accepted", async () => {
    await setupVenue();
    const log = vi.fn<Logger>();
    const mode = vi
      .fn<NonNullable<ManagementApiDeps["accountMailMode"]>>()
      .mockResolvedValueOnce("smtp")
      .mockResolvedValueOnce("unconfigured");
    const app = mountApp(undefined, undefined, undefined, log, mode);
    expect((await requestReset(app, MANAGER_EMAIL)).status).toBe(202);
    await app.settle();
    expect(suite.db.all(sql`select id from outgoing_mail`)).toEqual([]);
    expect(log).toHaveBeenCalledWith("warn", "account_mail.unconfigured", {});
  });
});

it("skips outside password checks and reset work on a closed connection", async () => {
  const socket = { destroyed: true };
  const { login, preview, save, recoveryCode } = await outsideReset(socket);
  expect((await login({ password: PASSWORD, recoveryCode })).status).toBe(401);
  expect((await login({ recoveryCode })).status).toBe(401);
  socket.destroyed = false;
  const cookie = await preview({ recoveryCode });
  socket.destroyed = true;
  expect((await save(cookie)).status).toBe(401);
  socket.destroyed = false;
  expect((await save(cookie)).status).toBe(200);
});

async function outsideReset(socket?: { destroyed: boolean }) {
  const { managerId } = await setupVenue();
  const { secret, codes } = await enrolWithRecoveryCodes(suite.db, managerId, {
    current: { version: 1, key: TOTP_KEY },
  });
  const sent: AccountEmail[] = [];
  const local = mountApp(
    async (message) => {
      sent.push(message);
      return "sent";
    },
    undefined,
    undefined,
    noopLog,
    undefined,
    undefined,
    {
      passwordReset: createAccountActionRateLimiter(),
      completion: {
        check: () => {
          throw new AppError("account_action.rate_limited", {});
        },
      },
    },
  );
  mountMeApi(
    local,
    {
      db: suite.db,
      venueLocale: LOCALE,
      modules: [],
      credentialKeyRing: { current: { version: 1, key: TOTP_KEY } },
    },
    noopLog,
  );
  const origin = "https://staff.example.test";
  const staff = createStaffApp(local, async () => origin);
  const post = (route: string, body: object, cookie = "") =>
    staff.request(
      origin + "/management-api/" + route,
      {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ email: MANAGER_EMAIL, ...body }),
      },
      { incoming: { socket } },
    );
  expect((await post("password-reset", {})).status).toBe(202);
  await local.settle();
  await local.flushMail();
  const code = sent[0]!.code!;
  const login = (proof: object) => post("session", { password: code, ...proof });
  const preview = async (proof: object) => {
    const response = await login(proof);
    expect(await response.json()).toEqual({ changeRequired: "password_reset" });
    const header = response.headers.get("set-cookie");
    expect(header).toMatch(/^__Host-.*Secure.*HttpOnly|^__Host-.*HttpOnly.*Secure/);
    return header!.split(";")[0]!;
  };
  const save = (cookie = "", proof: object = {}) =>
    post(
      "account-actions/complete",
      {
        purpose: "password_reset",
        password: PASSWORD,
        code,
        ...proof,
      },
      cookie,
    );
  const roster = (cookie: string) =>
    staff.request(origin + "/management-api/staff-roster", { headers: { cookie } });
  return { preview, login, save, secret, managerId, recoveryCode: codes[0]!, roster, post };
}

it.each(["skip", "add", "expire"])(
  "limits the repeated outside passkey offer to the reset session until %s",
  async (end) => {
    const { preview, save, recoveryCode, managerId, post, login, secret } = await outsideReset();
    const outsideAddress = "staff.example.test";
    if (end !== "add") {
      await suite.db
        .update(persons)
        .set({ outsidePasskeyOffers: [outsideAddress] })
        .where(eq(persons.id, managerId));
    } else {
      await suite.db.insert(webauthnCredentials).values({
        personId: managerId,
        outsideAddress,
        credentialId: "previous",
        publicKey: "previous-key",
      });
    }
    const saved = await save(await preview({ recoveryCode }));
    expect(saved.status).toBe(200);
    const session = saved.headers.get("set-cookie")!.split(";")[0]!;
    const options = (cookie = session) => post("passkey/register/options", {}, cookie);
    const refused = { error: { code: "management_session.proof_required" } };
    const begin = async () => {
      const result = await options();
      const body = (await result.json()) as {
        challengeHandle: string;
        options: { challenge: string };
      };
      expect(body).toMatchObject({ options: { rp: { id: outsideAddress } } });
      return {
        challengeHandle: body.challengeHandle,
        response: signedRegistration(
          outsideAddress,
          body.options.challenge,
          "https://" + outsideAddress,
        ),
      };
    };
    const register = await begin();
    const verify = (cookie = session) => post("passkey/register/verify", register, cookie);
    if (end === "skip") {
      const other = await login({ password: PASSWORD, totp: generateSync({ secret }) });
      expect(other.status).toBe(200);
      const cookie = other.headers.get("set-cookie")!.split(";")[0]!;
      expect(await (await options(cookie)).json()).toMatchObject(refused);
      expect(await (await verify(cookie)).json()).toMatchObject({
        error: { code: "passkey.verification_failed" },
      });
      expect((await post("session/me/passkey-offer", {}, session)).status).toBe(204);
    } else if (end === "add") {
      const another = await begin();
      expect((await post("passkey/register/verify", another, session)).status).toBe(200);
    } else {
      const [row] = await suite.db
        .select()
        .from(dashboardSessions)
        .where(eq(dashboardSessions.personId, managerId));
      await expect(
        withOutsideDashboard(outsideAddress, () =>
          withTransaction(suite.db, (tx) =>
            requireFreshManagementSignIn(tx, session.split("=")[1]!),
          ),
        ),
      ).rejects.toMatchObject({ code: "management_session.proof_required" });
      await suite.db
        .update(dashboardSessions)
        .set({ createdAt: new Date(Date.now() - 15 * 60_000).toISOString() })
        .where(eq(dashboardSessions.id, row!.id));
    }
    expect(await (await options()).json()).toMatchObject(refused);
    expect(await (await verify()).json()).toMatchObject({
      error: { code: "passkey.verification_failed" },
    });
  },
);

it("refuses outside reset with a missing or wrong second code", async () => {
  const { login } = await outsideReset();
  for (const proof of [{}, { recoveryCode: "incorrect" }]) {
    const response = await login(proof);
    expect(response.status).toBe(401);
    expect(response.headers.has("set-cookie")).toBe(false);
  }
}, 10000);

it("binds outside reset to the browser and spends the recovery code at login", async () => {
  const { preview, login, save, recoveryCode, roster, managerId } = await outsideReset();

  const cookie = await preview({ recoveryCode });
  expect((await login({ recoveryCode })).status).toBe(401);
  for (const other of ["", cookie.slice(0, -1) + (cookie.endsWith("x") ? "y" : "x")]) {
    const refused = await save(other);
    expect(await refused.json()).toMatchObject({ error: { code: "password.invalid" } });
    expect(refused.headers.has("set-cookie")).toBe(false);
  }
  expect((await roster(cookie)).status).toBe(401);
  const saved = await save(cookie);
  expect(saved.status).toBe(200);
  expect(await saved.json()).toEqual({
    personId: managerId,
    authenticated: true,
    offerPasskey: true,
  });
  const session = saved.headers.get("set-cookie")!;
  expect(session).toContain("; Secure");
  expect((await roster(session.split(";")[0]!)).status).toBe(200);
  expect((await save(cookie)).status).toBe(401);
}, 10000);

it("accepts outside reset after the authenticator changes only in the same browser", async () => {
  const { preview, save, secret, login, managerId } = await outsideReset();
  await suite.db
    .update(persons)
    .set({ outsidePasskeyOffers: ["staff.example.test"] })
    .where(eq(persons.id, managerId));
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const totp = generateSync({ secret });
    const cookie = await preview({ totp });
    expect((await login({ totp })).status).toBe(401);
    do {
      vi.setSystemTime(Date.now() + 60_000);
    } while (verifySync({ secret, token: totp, epochTolerance: 30 }).valid);
    expect((await save("", { totp: generateSync({ secret }) })).status).toBe(401);
    const saved = await save(cookie);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ authenticated: true, offerPasskey: true });
  } finally {
    vi.useRealTimers();
  }
}, 10000);

it.each(["expired", "blocked", "suspended", "unenrolled"])("outside reset: %s", async (reason) => {
  const { preview, save, recoveryCode, managerId } = await outsideReset();
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(Date.now() + 5 * 60_000);
    const cookie = await preview({ recoveryCode });
    if (reason === "expired") vi.setSystemTime(Date.now() + 5 * 60_000);
    else
      await suite.db
        .update(persons)
        .set(
          reason === "blocked"
            ? { outsideFailures: { until: Date.now() + 900_000 } }
            : reason === "suspended"
              ? { status: "suspended" }
              : { totpSecret: null },
        )
        .where(eq(persons.id, managerId));
    expect((await save(cookie)).status).toBe(401);
  } finally {
    vi.useRealTimers();
  }
});

it("shares the outside refusal queue across addresses and closes only the overflow reply", async () => {
  await setupVenue();
  const sent: AccountEmail[] = [];
  const local = mountApp(async (message) => {
    sent.push(message);
    return "sent";
  });
  const origin = "https://staff.example.test";
  const staff = createStaffApp(local, async () => origin);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const attempt = (i: number) =>
      staff.request(origin + "/management-api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "person" + i + "@example.test", password: "wrong" }),
      });
    const waiting = Array.from({ length: 16 }, (_, i) => attempt(i));
    const overflow = await attempt(16);
    expect(overflow.status).toBe(401);
    expect(overflow.headers.get("connection")).toBe("close");
    expect(await overflow.json()).toEqual({ error: { code: "password.invalid", params: {} } });
    const login = await staff.request(origin + "/management-api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: MANAGER_EMAIL, password: PASSWORD, codeRequest: "login" }),
    });
    expect(login.status).toBe(202);
    expect(login.headers.get("connection")).toBe("close");
    await local.settle();
    await local.flushMail();
    expect(sent).toMatchObject([{ purpose: "sign_in" }]);
    const options = await staff.request(origin + "/management-api/passkey/auth/options", {
      method: "POST",
    });
    const { challengeHandle } = (await options.json()) as { challengeHandle: string };
    const passkey = await staff.request(origin + "/management-api/passkey/auth/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeHandle, response: { id: "removed" } }),
    });
    expect(await passkey.json()).toEqual({ error: { code: "passkey.not_registered", params: {} } });
    expect(passkey.headers.get("connection")).toBe("close");
    await vi.advanceTimersByTimeAsync(32000);
    for (const response of await Promise.all(waiting)) {
      expect(response.status).toBe(401);
      expect(response.headers.get("connection")).toBeNull();
    }
  } finally {
    vi.useRealTimers();
  }
}, 15000);

it("times outside code requests from login and resend even when mail leaves later", async () => {
  const { managerId } = await setupVenue();
  const sent: AccountEmail[] = [];
  const local = mountApp(async (message) => {
    sent.push(message);
    return "sent";
  });
  const origin = "https://staff.example.test";
  const staff = createStaffApp(local, async () => origin);
  const post = (body: object) =>
    staff.request(origin + "/management-api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: MANAGER_EMAIL, password: PASSWORD, ...body }),
    });
  const start = Date.now();
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    async function request(seconds: number, codeRequest = "login", password = PASSWORD) {
      vi.setSystemTime(start + seconds * 1000);
      const response = await post({ codeRequest, password });
      expect(response.status).toBe(202);
      expect(response.headers.has("set-cookie")).toBe(false);
      expect(await response.json()).toEqual({ codeRequired: true, emailAvailable: true });
      await local.settle();
    }
    await request(0, "login", "wrong");
    await local.flushMail();
    expect(sent).toHaveLength(0);
    await request(1);
    await request(20);
    await local.flushMail();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ purpose: "sign_in", actionUrl: origin });
    await request(60, "resend");
    await local.flushMail();
    expect(sent).toHaveLength(1);
    await request(61, "resend");
    vi.setSystemTime(start + 90_000);
    await local.flushMail();
    expect(sent).toHaveLength(2);
    await request(360);
    await local.flushMail();
    expect(sent).toHaveLength(2);
    await request(361);
    await local.flushMail();
    expect(sent).toHaveLength(3);
    const opened = await post({ totp: sent[2]!.code });
    expect(opened.headers.get("set-cookie")).toContain("waitron_management_session=");
    await request(362);
    await request(422, "resend");
    const queued = await suite.db.select().from(outgoingMail);
    expect(queued.filter((mail) => mail.status === "pending")).toHaveLength(1);
    expect(queued.filter((mail) => mail.status === "cancelled")).toHaveLength(1);
    await local.flushMail();
    expect(sent).toHaveLength(4);
    await enrolAuthenticator(suite.db, managerId, { current: { version: 1, key: TOTP_KEY } });
    await request(800);
    await local.flushMail();
    expect(sent).toHaveLength(4);
  } finally {
    vi.useRealTimers();
  }
}, 35000);

it("reports unavailable sign-in mail equally for known and unknown addresses", async () => {
  await setupVenue();
  const local = mountApp(undefined, undefined, undefined, noopLog, async (_tx, purpose) =>
    purpose === "sign_in" ? "unconfigured" : "cloud",
  );
  const origin = "https://staff.example.test";
  const staff = createStaffApp(local, async () => origin);
  for (const email of [MANAGER_EMAIL, "unknown@example.test"]) {
    const response = await staff.request(origin + "/management-api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: PASSWORD, codeRequest: "login" }),
    });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ codeRequired: true, emailAvailable: false });
  }
  await local.settle();
  expect(
    await suite.db.select().from(outgoingMail).where(eq(outgoingMail.kind, "account_action")),
  ).toEqual([]);
}, 10000);
