import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { seedPersons, type PersonSeed } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  outgoingMail,
  personRoles,
  persons,
  personStaffRoles,
  roles,
  withTransaction,
} from "@waitron/db";
import { eq } from "drizzle-orm";
import { PERSON_HEADER } from "@waitron/shared";
import {
  PIN_THROTTLE_FREE_ATTEMPTS,
  createPinThrottle,
  hashPin,
  issueAccountAction,
  type PinThrottle,
} from "@waitron/identity";
import { ACCOUNT_ACTION_RATE_MAX } from "./account-rate-limit.js";
import { DEVICE_COOKIE } from "./device-session.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { mountTillApi } from "./till-api.js";
import { SESSION_COOKIE } from "./till-session.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { setupPartyVenue, type PartyVenue } from "./testing/party-venue.js";
import {
  watchDerivations,
  watchedDerivationCount,
  watchedOrder,
} from "./testing/watched-scrypt.js";
import "./errors.js";

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 120_000,
});

let v: PartyVenue;

beforeAll(async () => {
  v = await setupPartyVenue(suite.db);
});

function mountApp(pinThrottle?: PinThrottle, pinRecovery?: TillApiDeps["pinRecovery"]): Hono {
  const app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: suite.db,
      pinThrottle,
      pinRecovery,
      backend: v.backend,
      clock: v.clock,
      cfg: v.cfg,
      secureCookies: false,
      venueLocale: v.cfg.locale,
    },
    () => {},
  );
  return app;
}

async function tillCookie(formFactor: "pos" | "kds" = "pos"): Promise<string> {
  const [profile] = await seedDeviceProfiles(suite.db, {
    name: `Profile ${randomUUID()}`,
    formFactor,
    capabilities: [],
  });
  const device = await enrolDeviceForTest(suite.db, v.cfg, {
    name: `Till ${randomUUID()}`,
    profileId: profile!.id,
  });
  return `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
}

async function person(
  pin: string,
  account?: Pick<PersonSeed, "role" | "passwordHash">,
): Promise<string> {
  const [row] = await seedPersons(suite.db, {
    displayName: `Staff ${randomUUID()}`,
    pinHash: hashPin(pin),
    role: "staff",
    ...account,
  });
  return row!.id;
}

async function signIn(app: Hono, cookie: string, body: Record<string, unknown>): Promise<Response> {
  return app.request("/api/session", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
}

const keyRing = { current: { version: 1, key: Buffer.alloc(32, 21) } };
const pinRecovery = {
  keyRing,
  assertPrimary: async () => {},
  mailAvailable: async () => true,
};

function recover(app: Hono, step: string, cookie: string, body: Record<string, unknown>) {
  return app.request(`/api/session/pin-recovery/${step}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
}

it.each(["request", "check", "complete"])(
  "requires device proof for PIN recovery %s",
  async (step) => {
    const response = await recover(mountApp(undefined, pinRecovery), step, "", {
      personId: randomUUID(),
      code: "123456",
      pin: "2468",
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "device.unauthorized" } });
  },
);

it("refuses recovery from a kitchen display", async () => {
  const app = mountApp(undefined, pinRecovery);
  const cookie = await tillCookie("kds");
  const response = await recover(app, "request", cookie, { personId: randomUUID() });
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ error: { code: "device.forbidden_action" } });
});

it("clears the PIN lockout during recovery without signing the person in", async () => {
  const app = mountApp(createPinThrottle({ now: () => 1_000_000 }), pinRecovery);
  const cookie = await tillCookie();
  const email = "till-pin-recovery@example.test";
  const [staff] = await seedPersons(suite.db, {
    displayName: `Staff ${randomUUID()}`,
    pinHash: hashPin("1234"),
    role: "staff",
    email,
  });
  const { code } = await withTransaction(suite.db, (tx) =>
    issueAccountAction(tx, { personId: staff!.id, purpose: "pin_recovery", keyRing }),
  );
  for (let attempt = 0; attempt <= PIN_THROTTLE_FREE_ATTEMPTS; attempt++) {
    expect((await signIn(app, cookie, { personId: staff!.id, pin: "4321" })).status).toBe(401);
  }
  expect((await signIn(app, cookie, { personId: staff!.id, pin: "4321" })).status).toBe(429);
  expect((await recover(app, "check", cookie, { personId: staff!.id, code })).status).toBe(204);
  const nonNumeric = await recover(app, "complete", cookie, {
    personId: staff!.id,
    code,
    pin: "abcd",
  });
  expect(nonNumeric.status).toBe(400);
  expect(await nonNumeric.json()).toMatchObject({ error: { code: "profile.invalid" } });
  watchDerivations("2468", () =>
    withTransaction(suite.db, async (tx) => {
      await tx.select({ id: outgoingMail.id }).from(outgoingMail).limit(1);
    }),
  );
  const completed = await recover(app, "complete", cookie, {
    personId: staff!.id,
    code,
    pin: "2468",
  });
  expect(await watchedOrder()).toEqual(["writer", "derived"]);
  expect(completed.status).toBe(204);
  expect(completed.headers.getSetCookie()).toEqual([]);
  expect((await app.request("/api/session", { headers: { cookie } })).status).toBe(401);
  expect((await signIn(app, cookie, { personId: staff!.id, pin: "2468" })).status).toBe(200);
});

it("saves an invited colleague’s first PIN only while the till admits them", async () => {
  const app = mountApp(undefined, pinRecovery);
  const cookie = await tillCookie();
  const [colleague] = await seedPersons(suite.db, {
    displayName: `Invitee ${randomUUID()}`,
    email: `${randomUUID()}@example.test`,
    status: "pending",
  });
  const personId = colleague!.id;
  const { code } = await withTransaction(suite.db, (tx) =>
    issueAccountAction(tx, { personId, purpose: "invitation", keyRing }),
  );
  const checked = await recover(app, "check", cookie, { personId, code });
  expect(checked.status).toBe(204);
  expect(checked.headers.getSetCookie()).toEqual([]);

  const assignments = await suite.db
    .delete(personStaffRoles)
    .where(eq(personStaffRoles.personId, personId))
    .returning();
  const save = () => recover(app, "complete", cookie, { personId, code, pin: "2468" });
  const refused = await save();
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({ error: { code: "account_action.invalid" } });
  await suite.db.insert(personStaffRoles).values(assignments);
  const saved = await save();
  expect(saved.status).toBe(204);
  expect(saved.headers.getSetCookie()).toEqual([]);
  const [activated] = await suite.db.select().from(persons).where(eq(persons.id, personId));
  expect(activated).toMatchObject({ status: "active", passwordHash: null });
  expect(activated?.emailVerifiedAt).toEqual(expect.any(String));
  expect(await (await save()).json()).toMatchObject({ error: { code: "account_action.invalid" } });
  expect((await signIn(app, cookie, { personId, pin: "2468" })).status).toBe(200);
});

it("refuses a malformed recovery code before deriving the new PIN", async () => {
  const app = mountApp(undefined, pinRecovery);
  const cookie = await tillCookie();
  watchDerivations("2468");
  const response = await recover(app, "complete", cookie, {
    personId: randomUUID(),
    code: "bad",
    pin: "2468",
  });
  await watchedOrder();
  expect(response.status).toBe(400);
  expect(watchedDerivationCount()).toBe(0);
});

it("acknowledges missing and ineligible people and limits sends for a person across tills", async () => {
  const app = mountApp(undefined, pinRecovery);
  const cookie = await tillCookie();
  const missingId = randomUUID();
  const [active, suspended, withoutPin] = await seedPersons(suite.db, [
    {
      displayName: "Active colleague",
      // Match the missing person's substitute address to exercise the person-ID filter.
      email: `${missingId}@pin-recovery.invalid`,
      pinHash: hashPin("1234"),
      role: "staff",
    },
    {
      displayName: "Suspended colleague",
      email: "suspended-recovery@example.test",
      pinHash: hashPin("1234"),
      role: "staff",
      status: "suspended",
    },
    {
      displayName: "Colleague without PIN",
      email: "without-pin-recovery@example.test",
      role: "staff",
    },
  ]);
  const { code } = await withTransaction(suite.db, (tx) =>
    issueAccountAction(tx, { personId: active!.id, purpose: "pin_recovery", keyRing }),
  );
  expect((await recover(app, "check", cookie, { personId: missingId, code })).status).toBe(400);
  const before = await suite.db.select({ id: outgoingMail.id }).from(outgoingMail);
  for (const personId of [missingId, suspended!.id, withoutPin!.id, active!.id]) {
    const started = performance.now();
    const response = await recover(app, "request", cookie, { personId });
    expect(performance.now() - started).toBeGreaterThanOrEqual(15);
    expect(response.status).toBe(202);
    expect(await response.text()).toBe("");
  }
  expect((await recover(app, "request", await tillCookie(), { personId: active!.id })).status).toBe(
    202,
  );
  const after = await suite.db
    .select({ id: outgoingMail.id, personId: outgoingMail.personId })
    .from(outgoingMail);
  expect(
    after.filter(({ id }) => !before.some((row) => row.id === id)).map(({ personId }) => personId),
  ).toEqual([active!.id]);
});

it("limits recovery calls across steps on one till without blocking another till", async () => {
  const app = mountApp(undefined, pinRecovery);
  const cookie = await tillCookie();
  for (let attempt = 0; attempt < ACCOUNT_ACTION_RATE_MAX; attempt++) {
    expect((await recover(app, "check", cookie, { personId: "" })).status).toBe(400);
  }
  const blocked = await recover(app, "request", cookie, { personId: "" });
  expect(blocked.status).toBe(429);
  expect(await blocked.json()).toMatchObject({ error: { code: "account_action.rate_limited" } });
  expect((await recover(app, "request", await tillCookie(), { personId: "" })).status).toBe(400);
});

const THROTTLED = { error: { code: "pin.throttled", params: { retryAfterSeconds: 2 } } };

async function signedHeaders(app: Hono, personId: string, pin: string) {
  const cookie = await tillCookie();
  const response = await signIn(app, cookie, { personId, pin });
  expect(response.status).toBe(200);
  const session = response.headers
    .getSetCookie()
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  return {
    cookie: `${cookie}; ${session!.split(";")[0]}`,
    [PERSON_HEADER]: personId,
    "content-type": "application/json",
  };
}

it("lets the signed-in manager set the first PIN for a pending colleague", async () => {
  const app = mountApp();
  const [manager, administrator, pending, colleague] = await seedPersons(suite.db, [
    { displayName: `Manager ${randomUUID()}`, role: "manager", pinHash: hashPin("1234") },
    { displayName: `Owner ${randomUUID()}`, role: "admin", pinHash: hashPin("1234") },
    { displayName: `Pending ${randomUUID()}`, role: "staff", status: "pending" },
    { displayName: `Colleague ${randomUUID()}`, role: "staff" },
  ]);
  const headers = await signedHeaders(app, manager!.id, "1234");
  const response = await app.request("/api/session/manager-pin", { headers });
  expect(response.status).toBe(200);
  const rows = await response.json();
  expect(rows).toContainEqual({
    personId: colleague!.id,
    displayName: colleague!.displayName,
    firstNames: colleague!.firstNames,
    hasPin: false,
  });
  expect(rows.map((row: { personId: string }) => row.personId)).not.toContain(administrator!.id);
  expect(rows).toContainEqual({
    personId: pending!.id,
    displayName: pending!.displayName,
    firstNames: pending!.firstNames,
    hasPin: false,
  });
  const refusal = await app.request("/api/session/manager-pin", {
    method: "PUT",
    headers,
    body: JSON.stringify({ personId: administrator!.id, pin: "2468" }),
  });
  expect(await refusal.json()).toMatchObject({ error: { code: "person.holds_more" } });
  const saved = await app.request("/api/session/manager-pin", {
    method: "PUT",
    headers,
    body: JSON.stringify({ personId: pending!.id, pin: "2468" }),
  });
  expect(saved.status).toBe(204);
  await signedHeaders(app, pending!.id, "2468");
});

it("replaces the PIN with no mail transport and ends the colleague's old till session", async () => {
  const app = mountApp();
  const [manager, colleague] = await seedPersons(suite.db, [
    { displayName: `Manager ${randomUUID()}`, role: "manager", pinHash: hashPin("1234") },
    {
      displayName: `Colleague ${randomUUID()}`,
      email: `colleague-${randomUUID()}@example.test`,
      role: "staff",
      pinHash: hashPin("4321"),
    },
  ]);
  const headers = await signedHeaders(app, manager!.id, "1234");
  const old = await signedHeaders(app, colleague!.id, "4321");
  const update = await app.request("/api/session/manager-pin", {
    method: "PUT",
    headers,
    body: JSON.stringify({ personId: colleague!.id, pin: "2468" }),
  });
  expect(update.status).toBe(204);
  expect((await app.request("/api/session", { headers: old })).status).toBe(401);
  await signedHeaders(app, colleague!.id, "2468");
  const notices = await suite.db
    .select()
    .from(outgoingMail)
    .where(eq(outgoingMail.personId, colleague!.id));
  expect(notices).toMatchObject([
    {
      kind: "security_change",
      status: "pending",
      params: { change: "pin_changed_by_manager", editorName: manager!.displayName },
    },
  ]);
});

it("keeps the manager's own PIN outside the handover", async () => {
  const app = mountApp();
  const [manager] = await seedPersons(suite.db, {
    displayName: `Manager ${randomUUID()}`,
    role: "manager",
    pinHash: hashPin("1234"),
  });
  const headers = await signedHeaders(app, manager!.id, "1234");
  const offered = await app.request("/api/session/manager-pin", { headers });
  expect(offered.status).toBe(200);
  expect
    .soft(await offered.json())
    .not.toContainEqual(expect.objectContaining({ personId: manager!.id }));
  const save = await app.request("/api/session/manager-pin", {
    method: "PUT",
    headers,
    body: JSON.stringify({ personId: manager!.id, pin: "2468" }),
  });
  expect.soft(save.status).toBe(403);
});

it.each([false, true])(
  "denies PIN writes with person.manage=%s and no person.admin",
  async (manage) => {
    const app = mountApp();
    const actorId = await person("1234");
    const colleagueId = await person("4321");
    if (manage) {
      const name = `Staff manager ${randomUUID()}`;
      const [role] = await suite.db
        .insert(roles)
        .values({
          name,
          nameFolded: name.toLowerCase(),
          permissions: ["person.manage"],
        })
        .returning({ id: roles.id });
      await suite.db.insert(personRoles).values({ personId: actorId, roleId: role!.id });
    }
    const headers = await signedHeaders(app, actorId, "1234");
    const route = "/api/session/manager-pin";
    const list = await app.request(route, { headers });
    expect(list.status).toBe(manage ? 200 : 403);
    if (manage) expect(await list.json()).toEqual([]);
    const save = await app.request(route, {
      method: "PUT",
      headers,
      body: JSON.stringify({ personId: colleagueId, pin: "2468" }),
    });
    expect(save.status).toBe(403);
    expect(await save.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  },
);

it("gives an active colleague their first PIN without queuing a replacement notice", async () => {
  const app = mountApp();
  const [manager, colleague] = await seedPersons(suite.db, [
    { displayName: `Manager ${randomUUID()}`, role: "manager", pinHash: hashPin("1234") },
    {
      displayName: `Colleague ${randomUUID()}`,
      email: `colleague-${randomUUID()}@example.test`,
      role: "staff",
    },
  ]);
  const headers = await signedHeaders(app, manager!.id, "1234");
  const update = await app.request("/api/session/manager-pin", {
    method: "PUT",
    headers,
    body: JSON.stringify({ personId: colleague!.id, pin: "2468" }),
  });
  expect(update.status).toBe(204);
  await signedHeaders(app, colleague!.id, "2468");
  expect(
    await suite.db.select().from(outgoingMail).where(eq(outgoingMail.personId, colleague!.id)),
  ).toEqual([]);
});

describe("POST /api/session PIN checks", () => {
  afterEach(async () => {
    await watchedOrder();
  });

  it.each([
    ["a number", { pin: 5555 }],
    ["null", { pin: null }],
    ["missing", {}],
    ["an object", { pin: { pin: "5555" } }],
    ["an array", { pin: ["5555"] }],
  ])("refuses a PIN that is %s as pin.invalid and counts it as a wrong PIN", async (_, extra) => {
    const app = mountApp(createPinThrottle({ now: () => 1_000_000 }));
    const cookie = await tillCookie();
    const personId = await person("5555");

    for (let attempt = 0; attempt <= PIN_THROTTLE_FREE_ATTEMPTS; attempt++) {
      const res = await signIn(app, cookie, { personId, ...extra });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: { code: "pin.invalid", params: {} } });
    }

    const correct = await signIn(app, cookie, { personId, pin: "5555" });
    expect(correct.status).toBe(429);
    expect(await correct.json()).toEqual(THROTTLED);
  });

  it("answers a correct PIN already deriving its key before non-text PINs sent meanwhile", async () => {
    const app = mountApp(createPinThrottle({ now: () => 1_000_000 }));
    const cookie = await tillCookie();
    const personId = await person("4321");
    let malformed: Promise<Response>[] = [];
    // The non-text attempts wait for this derivation's turn, so the watcher's one-second fallback ends it.
    watchDerivations("4321", () => {
      malformed = [{ pin: 5555 }, { pin: null }, {}, { pin: ["4321"] }, { pin: {} }].map((extra) =>
        signIn(app, cookie, { personId, ...extra }),
      );
      return Promise.all(malformed);
    });

    const correct = await signIn(app, cookie, { personId, pin: "4321" });
    const refused = await Promise.all(malformed);

    expect(correct.status).toBe(200);
    const bodies = await Promise.all(refused.map(async (res) => [res.status, await res.json()]));
    expect(bodies.sort(([a], [b]) => Number(a) - Number(b))).toEqual([
      ...Array.from({ length: PIN_THROTTLE_FREE_ATTEMPTS + 1 }, () => [
        401,
        { error: { code: "pin.invalid", params: {} } },
      ]),
      [429, THROTTLED],
    ]);
    expect(watchedDerivationCount()).toBe(1);
  });

  it("derives a key only for the attempts the slow-down lets through when eight arrive at once", async () => {
    const app = mountApp(createPinThrottle({ now: () => 1_000_000 }));
    const cookie = await tillCookie();
    const personId = await person("5555");
    watchDerivations("9999");

    const responses = await Promise.all(
      Array.from({ length: 8 }, () => signIn(app, cookie, { personId, pin: "9999" })),
    );

    const statuses = responses.map((res) => res.status);
    const allowed = PIN_THROTTLE_FREE_ATTEMPTS + 1;
    expect(statuses.filter((status) => status === 401)).toHaveLength(allowed);
    expect(statuses.filter((status) => status === 429)).toHaveLength(8 - allowed);
    for (const res of responses.filter((res) => res.status === 429)) {
      expect(await res.json()).toEqual(THROTTLED);
    }
    expect(watchedDerivationCount()).toBe(allowed);
  });

  it("signs in with one correct PIN, deriving its key once", async () => {
    const app = mountApp();
    const cookie = await tillCookie();
    const personId = await person("4321");
    watchDerivations("4321");

    const res = await signIn(app, cookie, { personId, pin: "4321" });

    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(/waitron_till_session=/);
    expect(watchedDerivationCount()).toBe(1);
  });

  it("signs in two different people at once on the same till", async () => {
    const app = mountApp();
    const cookie = await tillCookie();
    const first = await person("1357", { passwordHash: "dashboard-password" });
    const second = await person("2468", { role: "manager" });

    const [a, b] = await Promise.all([
      signIn(app, cookie, { personId: first, pin: "1357" }),
      signIn(app, cookie, { personId: second, pin: "2468" }),
    ]);

    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await a.json()).toMatchObject({ personId: first, dashboardEnrolled: true });
    const pinOnly = await b.json();
    expect(pinOnly).toMatchObject({ personId: second });
    expect(pinOnly).not.toHaveProperty("dashboardEnrolled");
  });
});
