import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { settings } from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { seedZone } from "@waitron/db/testing/seed.js";
import { createZone as createTableZone } from "./testing/service-zone.js";
import type { ModuleRouteContext, TableRemoval } from "@waitron/module";
import { AppError, compareNamedLabels } from "@waitron/shared";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  floorZones,
  diningTables,
  kitchenCourses,
  kitchenStations,
  parties,
  partyTables,
  printers,
  products,
  stationPrinterPairs,
  withTransaction,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPassword, hashPin, registerModulePermissions } from "@waitron/identity";
import { createCategory, createProduct, readContentLanguages } from "@waitron/menu";
import { stationStates } from "@waitron/venue-service";
import { provisionTestVenue } from "./testing/provision-test-venue.js";
import type { VenueResult } from "@waitron/provisioning";
import {
  configureZone,
  createDepartment,
  VENUE_SERVICE_ROUTES,
  VENUE_SERVICE_PERMISSIONS,
} from "@waitron/venue-service";
import { nodeId as brandNodeId } from "@waitron/shared";
import type { Logger } from "./logger.js";
import { createTable, switchOff } from "./testing/live-table.js";

import { mountManagementApi } from "./management-api.js";
import { generateSync } from "otplib";
import { defaultLayout } from "./testing/floor-sets.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { enrolAuthenticator, TOTP_KEY_RING, wrongTotpCode } from "./testing/authenticator.js";
import { writerBesideRequest, whileSuspendingOnLockRequest } from "./testing/watched-scrypt.js";
import type { TradingContext } from "./trading-context.js";

/**
 * Floor zones, dining tables, table placement, kitchen stations and kitchen courses on the
 * `/management-api` surface, end to end over HTTP with the manager and staff sessions a real
 * sign-in mints.
 *
 * The malformed-id and malformed-`zoneId` cases pin the response only: a `text` id column matches no
 * row for a malformed id, so none of them tells its screen from its absence.
 */

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

// No real role holds `venue.configure` without `hardware.manage`, so a test can refuse that one
// permission while every other check stays real.
const printerGate = vi.hoisted(() => ({ deny: false }));
vi.mock("@waitron/identity", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/identity")>();
  const { AppError } = await import("@waitron/shared");
  return {
    ...actual,
    authorizeManager: async (...args: Parameters<typeof actual.authorizeManager>) => {
      if (printerGate.deny && args[1].permission === "hardware.manage") {
        throw new AppError("authorization.not_permitted", { permission: "hardware.manage" });
      }
      return actual.authorizeManager(...args);
    },
  };
});

registerModulePermissions(VENUE_SERVICE_PERMISSIONS);

const LOCALE = "es-ES";
const PASSWORD = "correct horse";
const MANAGER_EMAIL = "manager@x.com";
const STAFF_EMAIL = "clerk@x.com";
const SUPERVISOR_EMAIL = "supervisor@x.com";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
});

const noopLog: Logger = () => {};

let nifCounter = 0;
function nextNif(): string {
  nifCounter += 1;
  return `${String(74_000_000 + nifCounter).padStart(8, "0")}K`;
}

async function stationMinutes(id: string) {
  return (
    await suite.db
      .select({
        warmAfterMinutes: kitchenStations.warmAfterMinutes,
        overdueAfterMinutes: kitchenStations.overdueAfterMinutes,
        forgottenAfterMinutes: kitchenStations.forgottenAfterMinutes,
      })
      .from(kitchenStations)
      .where(eq(kitchenStations.id, id))
  )[0];
}

/** Names are unique and the database is not reset between tests, so every list assertion is a
 *  membership check. */
function unique(base: string): string {
  return `${base}-${randomUUID().slice(0, 8)}`;
}

async function setupVenue(): Promise<{ venue: VenueResult; managerId: string; staffId: string }> {
  const venue = await provisionTestVenue(suite.db, {
    taxId: nextNif(),
    admin: {
      pinHash: hashPin("1234"),
      passwordHash: hashPassword("dashPass123"),
    },
  });

  // Through the table definition: `persons.id` and `persons.created_at` are `$defaultFn`
  // generators, which a raw SQL insert never reaches.
  const { managerId, staffId } = await withTransaction(suite.db, async (tx) => {
    const seed = async (
      displayName: string,
      email: string,
      role: "manager" | "staff" | "supervisor",
    ) => {
      const [person] = await seedPersons(tx, {
        displayName,
        email,
        pinHash: hashPin("1234"),
        passwordHash: hashPassword(PASSWORD),
        role,
      });
      return person!.id;
    };
    await seed("The Supervisor", SUPERVISOR_EMAIL, "supervisor");
    return {
      managerId: await seed("The Manager", MANAGER_EMAIL, "manager"),
      staffId: await seed("The Clerk", STAFF_EMAIL, "staff"),
    };
  });
  return { venue, managerId, staffId };
}

function tillConfigFromVenue(venue: VenueResult): TradingContext {
  return {
    nodeId: brandNodeId(venue.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
}

/** Live tables the fake bookings removal refuses to let go of. */
const bookedTables = new Set<string>();
const fakeBookings: TableRemoval = {
  refuse: (_tx, tableIds) =>
    Promise.resolve(
      new Map(
        tableIds
          .filter((tableId) => bookedTables.has(tableId))
          .map((tableId) => [tableId, new AppError("table.booked", { tableId })]),
      ),
    ),
  release: () => Promise.resolve(),
};

function mountApp(venue: VenueResult): Hono {
  const app = new Hono();
  mountManagementApi(
    app,
    {
      db: suite.db,
      cfg: { nodeId: venue.nodeId },
      venueCfg: tillConfigFromVenue(venue),
      secureCookies: false,
      rpId: "localhost",
      origin: "http://localhost",
      credentialKeyRing: TOTP_KEY_RING,
      tableRemovals: [fakeBookings],
    },
    noopLog,
  );
  VENUE_SERVICE_ROUTES.mount(
    app,
    { db: suite.db, cfg: tillConfigFromVenue(venue), core: {} as ModuleRouteContext["core"] },
    noopLog,
  );
  return app;
}

async function login(app: Hono, email: string): Promise<string> {
  const res = await app.request("/management-api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  return res.headers.get("set-cookie")!.split(";")[0];
}

let app: Hono;
let venue: VenueResult;
let managerCookie: string;
let staffCookie: string;
let supervisorCookie: string;
let testDepartmentId: string;
const json = { "content-type": "application/json" };

beforeAll(async () => {
  const setup = await setupVenue();
  venue = setup.venue;
  testDepartmentId = (
    await withTransaction(suite.db, (tx) =>
      createDepartment(tx, {
        name: unique("Test department"),
      }),
    )
  ).id;
  app = mountApp(venue);
  managerCookie = await login(app, MANAGER_EMAIL);
  staffCookie = await login(app, STAFF_EMAIL);
  supervisorCookie = await login(app, SUPERVISOR_EMAIL);
});

async function req(path: string, init: RequestInit, cookie?: string): Promise<Response> {
  if (path === "/venue-service/zones" && init.method === "POST" && typeof init.body === "string") {
    const body: unknown = JSON.parse(init.body);
    if (body !== null && typeof body === "object" && !Array.isArray(body)) {
      init = {
        ...init,
        body: JSON.stringify({ departmentId: testDepartmentId, orderStart: "table", ...body }),
      };
    }
  }
  return app.request(`/management-api${path}`, {
    ...init,
    headers: { ...json, ...(cookie ? { cookie } : {}), ...init.headers },
  });
}

it("lets a supervisor read courses while refusing edits", async () => {
  for (const path of ["/courses"]) {
    const response = await req(path, { method: "GET" }, supervisorCookie);
    expect(response.status, path).toBe(200);
  }
  for (const [path, method, body] of [["/courses", "POST", { name: unique("Denied") }]] as const) {
    const response = await req(path, { method, body: JSON.stringify(body) }, supervisorCookie);
    expect(response.status, path).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  }
});

async function createZone(name: string): Promise<string> {
  const res = await req(
    "/venue-service/zones",
    { method: "POST", body: JSON.stringify({ name }) },
    managerCookie,
  );
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

describe("/management-api/watchers", () => {
  it("answers 404 on every retired watcher route, even to a manager", async () => {
    const id = randomUUID();
    const body = JSON.stringify({ name: "Pass", everyStation: true, everyZone: true });
    for (const [method, path] of [
      ["GET", "/watchers"],
      ["GET", "/watchers?includeDisabled=true"],
      ["POST", "/watchers"],
      ["PUT", `/watchers/${id}`],
      ["DELETE", `/watchers/${id}`],
      ["POST", `/watchers/${id}/reactivate`],
    ] as const) {
      const init = method === "GET" || method === "DELETE" ? { method } : { method, body };
      expect((await req(path, init, managerCookie)).status, `${method} ${path}`).toBe(404);
    }
  });
});

describe("/management-api/zones", () => {
  it("refuses the retired department-less zone creation route without writing a zone", async () => {
    const name = unique("No department");
    const response = await req(
      "/zones",
      { method: "POST", body: JSON.stringify({ name }) },
      managerCookie,
    );
    expect(response.status).toBe(404);
    const list = (await (await req("/zones", { method: "GET" }, managerCookie)).json()) as {
      name: string;
    }[];
    expect(list.some((z) => z.name === name)).toBe(false);
  });

  it.each([-2_147_483_649, -2_147_483_648, -1, 2_147_483_647, 2_147_483_648, 1e300, null, "1"])(
    "zone creation refuses manual position %j",
    async (displayOrder) => {
      const name = unique("Order refused");
      const response = await req(
        "/venue-service/zones",
        {
          method: "POST",
          body: JSON.stringify({ name, displayOrder }),
        },
        managerCookie,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "displayOrder" } },
      });
      const zones = (await (await req("/zones", { method: "GET" }, managerCookie)).json()) as {
        name: string;
      }[];
      expect(zones.some((zone) => zone.name === name)).toBe(false);
    },
  );

  it("lists a new zone by name even when it was created last", async () => {
    const patio = await createZone(unique("Patio"));
    const garden = await createZone(unique("Garden"));
    const list = (await (await req("/zones", { method: "GET" }, managerCookie)).json()) as {
      id: string;
    }[];
    expect(list.map((z) => z.id).filter((id) => id === garden || id === patio)).toEqual([
      garden,
      patio,
    ]);
  });

  it("POST with a duplicate name → 409 zone.name_taken", async () => {
    const name = unique("Bar");
    await req(
      "/venue-service/zones",
      { method: "POST", body: JSON.stringify({ name }) },
      managerCookie,
    );
    const dup = await req(
      "/venue-service/zones",
      { method: "POST", body: JSON.stringify({ name }) },
      managerCookie,
    );
    expect(dup.status).toBe(409);
    expect(await dup.json()).toMatchObject({ error: { code: "zone.name_taken" } });
  });

  it("POST body screens: null → field name, array → field body, non-string name, bad displayOrder", async () => {
    const nullBody = await req(
      "/venue-service/zones",
      { method: "POST", body: "null" },
      managerCookie,
    );
    expect(nullBody.status).toBe(400);
    expect(await nullBody.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "name" } },
    });

    const arrayBody = await req(
      "/venue-service/zones",
      { method: "POST", body: "[]" },
      managerCookie,
    );
    expect(arrayBody.status).toBe(400);
    expect(await arrayBody.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "body" } },
    });

    const badName = await req(
      "/venue-service/zones",
      { method: "POST", body: JSON.stringify({ name: 123 }) },
      managerCookie,
    );
    expect(badName.status).toBe(400);
    expect(await badName.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "name" } },
    });

    const badOrder = await req(
      "/venue-service/zones",
      { method: "POST", body: JSON.stringify({ name: unique("X"), displayOrder: 1.5 }) },
      managerCookie,
    );
    expect(badOrder.status).toBe(400);
    expect(await badOrder.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "displayOrder" } },
    });
  });

  it("PATCH edits name (204), then GET reflects it", async () => {
    const original = unique("Reserved");
    const id = await createZone(original);
    const newName = unique("Reserved-edited");
    const refused = await req(
      `/zones/${id}`,
      { method: "PATCH", body: JSON.stringify({ name: newName, displayOrder: 7 }) },
      managerCookie,
    );
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "displayOrder" } },
    });
    expect(
      await suite.db
        .select({ name: floorZones.name })
        .from(floorZones)
        .where(eq(floorZones.id, id)),
    ).toEqual([{ name: original }]);
    const patch = await req(
      `/zones/${id}`,
      { method: "PATCH", body: JSON.stringify({ name: newName }) },
      managerCookie,
    );
    expect(patch.status).toBe(204);
    expect(await patch.text()).toBe("");

    const list = (await (await req("/zones", { method: "GET" }, managerCookie)).json()) as {
      id: string;
      name: string;
    }[];
    expect(list.find((z) => z.id === id)).toMatchObject({ name: newName });
  });

  it("PATCH an unknown id → 404 zone.not_found; a malformed :id → 404 too (isUuid guard)", async () => {
    const unknown = await req(
      "/zones/00000000-0000-4000-8000-000000000000",
      { method: "PATCH", body: JSON.stringify({ name: unique("X") }) },
      managerCookie,
    );
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { code: "zone.not_found" } });

    const malformed = await req(
      "/zones/not-a-uuid",
      { method: "PATCH", body: JSON.stringify({ name: unique("X") }) },
      managerCookie,
    );
    expect(malformed.status).toBe(404);
    expect(await malformed.json()).toMatchObject({ error: { code: "zone.not_found" } });
  });

  it("PATCH body screens: array → body; non-string name; bad displayOrder; non-boolean active", async () => {
    const id = randomUUID();

    const arrayBody = await req(`/zones/${id}`, { method: "PATCH", body: "[]" }, managerCookie);
    expect(arrayBody.status).toBe(400);
    expect(await arrayBody.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "body" } },
    });

    const badName = await req(
      `/zones/${id}`,
      { method: "PATCH", body: JSON.stringify({ name: 123 }) },
      managerCookie,
    );
    expect(badName.status).toBe(400);
    expect(await badName.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "name" } },
    });

    const badOrder = await req(
      `/zones/${id}`,
      { method: "PATCH", body: JSON.stringify({ displayOrder: "x" }) },
      managerCookie,
    );
    expect(badOrder.status).toBe(400);
    expect(await badOrder.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "displayOrder" } },
    });

    const badActive = await req(
      `/zones/${id}`,
      { method: "PATCH", body: JSON.stringify({ active: "yes" }) },
      managerCookie,
    );
    expect(badActive.status).toBe(400);
    expect(await badActive.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "active" } },
    });
  });

  it("PATCH with a null / empty body → 204 no-op (never a 500)", async () => {
    const id = await createZone(unique("Unchanged"));
    const nullBody = await req(`/zones/${id}`, { method: "PATCH", body: "null" }, managerCookie);
    expect(nullBody.status).toBe(204);
    expect(await nullBody.text()).toBe("");
    const emptyBody = await req(`/zones/${id}`, { method: "PATCH", body: "{}" }, managerCookie);
    expect(emptyBody.status).toBe(204);
  });

  it("DELETE permanently removes a zone from choices and rejects revival", async () => {
    const name = unique("ToRetire");
    const id = await createZone(name);
    const preview = await req(`/zones/${id}/delete-impact`, { method: "GET" }, managerCookie);
    expect(preview.status).toBe(200);
    const impact = await preview.json();
    const del = await req(`/zones/${id}`, { method: "DELETE" }, managerCookie);
    expect(del.status).toBe(200);
    expect(await del.json()).toEqual(impact);
    for (const suffix of ["", "?includeInactive=true"]) {
      const list = (await (
        await req(`/zones${suffix}`, { method: "GET" }, managerCookie)
      ).json()) as { id: string }[];
      expect(list.find((z) => z.id === id)).toBeUndefined();
    }
    const active = await req(
      `/zones/${id}`,
      { method: "PATCH", body: JSON.stringify({ active: true }) },
      managerCookie,
    );
    expect(active.status).toBe(400);
    expect(await active.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "active" } },
    });
    const edit = await req(
      `/zones/${id}`,
      { method: "PATCH", body: JSON.stringify({ name: "Reborn" }) },
      managerCookie,
    );
    expect(edit.status).toBe(404);
    expect(await edit.json()).toMatchObject({ error: { code: "zone.not_found" } });
    expect(
      await suite.db
        .select({ name: floorZones.name, active: floorZones.active })
        .from(floorZones)
        .where(eq(floorZones.id, id)),
    ).toEqual([{ name, active: false }]);
  });

  it("DELETE reports the occupied table's name when a zone has an open party", async () => {
    const zoneId = await createZone(unique("Occupied"));
    const label = unique("T7");
    const table = await withTransaction(suite.db, (tx) => createTable(tx, { label, zoneId }));
    await withTransaction(suite.db, async (tx) => {
      const [party] = await tx
        .insert(parties)
        .values({ openedBy: await seedPerson(tx, { displayName: "Seating operator" }) })
        .returning({ id: parties.id });
      await tx.insert(partyTables).values({ partyId: party!.id, tableId: table.id });
    });

    const response = await req(`/zones/${zoneId}`, { method: "DELETE" }, managerCookie);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "zone.table_in_use", params: { zoneId, tableId: table.id, tableName: label } },
    });
  });

  it("DELETE an unknown id → 404 zone.not_found; a malformed :id → 404 too", async () => {
    const unknown = await req(
      "/zones/00000000-0000-4000-8000-000000000000",
      { method: "DELETE" },
      managerCookie,
    );
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { code: "zone.not_found" } });

    const malformed = await req("/zones/not-a-uuid", { method: "DELETE" }, managerCookie);
    expect(malformed.status).toBe(404);
    expect(await malformed.json()).toMatchObject({ error: { code: "zone.not_found" } });
  });

  it("a STAFF session is refused on every zone route (403 authorization.not_permitted)", async () => {
    const someId = randomUUID();
    // A staff person can log in but holds no `venue.configure`.
    const cases = [
      req("/zones", { method: "GET" }, staffCookie),
      req(
        "/venue-service/zones",
        { method: "POST", body: JSON.stringify({ name: unique("Nope") }) },
        staffCookie,
      ),
      req(
        `/zones/${someId}`,
        { method: "PATCH", body: JSON.stringify({ name: unique("Z") }) },
        staffCookie,
      ),
      req(`/zones/${someId}`, { method: "DELETE" }, staffCookie),
    ];
    for (const res of await Promise.all(cases)) {
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    }
  });

  it("no session → 401 management_session.required on every zone route", async () => {
    const someId = randomUUID();
    const cases = [
      req("/zones", { method: "GET" }, undefined),
      req(
        "/venue-service/zones",
        { method: "POST", body: JSON.stringify({ name: "Nope" }) },
        undefined,
      ),
      req(`/zones/${someId}`, { method: "PATCH", body: JSON.stringify({ name: "Z" }) }, undefined),
      req(`/zones/${someId}`, { method: "DELETE" }, undefined),
    ];
    for (const res of await Promise.all(cases)) {
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: { code: "management_session.required" } });
    }
  });
});

describe("POST /management-api/session (email login)", () => {
  it("logs in with email + password and sets the cookie", async () => {
    const res = await app.request("/management-api/session", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ email: MANAGER_EMAIL, password: PASSWORD }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(/management/i);
  });

  it("unknown email returns 401 password.invalid, no cookie", async () => {
    // An unknown email gets the same `password.invalid` as a wrong password.
    const res = await app.request("/management-api/session", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ email: "ghost@x.com", password: PASSWORD }),
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "password.invalid" } });
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("answers every refused sign-in identically, whatever the cause, and sets no cookie", async () => {
    const seedManager = (email: string, status: "active" | "suspended") =>
      withTransaction(suite.db, async (tx) => {
        const [person] = await seedPersons(tx, {
          displayName: unique("Manager"),
          email,
          pinHash: hashPin("1234"),
          passwordHash: hashPassword(PASSWORD),
          role: "manager",
          status,
        });
        return person!.id;
      });
    const suspendedEmail = `${unique("suspended")}@x.com`;
    await seedManager(suspendedEmail, "suspended");
    const twoStepEmail = `${unique("two-step")}@x.com`;
    const twoStepId = await seedManager(twoStepEmail, "active");
    const secret = await enrolAuthenticator(suite.db, twoStepId, TOTP_KEY_RING);

    const causes: Record<string, Record<string, unknown>> = {
      unknown: { email: `${unique("ghost")}@x.com`, password: PASSWORD },
      // The suspended manager's own password, so only the suspension can be the cause.
      suspended: { email: suspendedEmail, password: PASSWORD },
      wrongPassword: { email: twoStepEmail, password: "wrong", totp: generateSync({ secret }) },
      wrongCode: { email: twoStepEmail, password: PASSWORD, totp: wrongTotpCode(secret) },
    };
    const answers: Record<string, unknown> = {};
    for (const [cause, body] of Object.entries(causes)) {
      const res = await app.request("/management-api/session", {
        method: "POST",
        headers: json,
        body: JSON.stringify(body),
      });
      answers[cause] = {
        status: res.status,
        body: await res.json(),
        cookie: res.headers.get("set-cookie"),
      };
    }
    const refused = {
      status: 401,
      body: { error: { code: "password.invalid", params: {} } },
      cookie: null,
    };
    expect(answers).toEqual({
      unknown: refused,
      suspended: refused,
      wrongPassword: refused,
      wrongCode: refused,
    });
  });

  it("lets another writer commit while it derives the key", async () => {
    const { result, order } = await writerBesideRequest(suite.db, async () =>
      app.request("/management-api/session", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ email: MANAGER_EMAIL, password: PASSWORD }),
      }),
    );

    expect(result.status).toBe(200);
    expect(order.slice(0, 2)).toEqual(["writer", "request's transaction"]);
  });

  it("refuses a manager suspended while the key was being derived, as any refusal", async () => {
    const email = `${unique("suspended-mid-sign-in")}@x.com`;
    const personId = await withTransaction(suite.db, async (tx) => {
      const [person] = await seedPersons(tx, {
        displayName: unique("Manager"),
        email,
        pinHash: hashPin("1234"),
        passwordHash: hashPassword(PASSWORD),
        role: "manager",
      });
      return person!.id;
    });

    const res = await whileSuspendingOnLockRequest(suite.db, personId, async () =>
      app.request("/management-api/session", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ email, password: PASSWORD }),
      }),
    );

    expect({
      status: res.status,
      body: await res.json(),
      cookie: res.headers.get("set-cookie"),
    }).toEqual({
      status: 401,
      body: { error: { code: "password.invalid", params: {} } },
      cookie: null,
    });
  });
});

describe("/management-api/tables", () => {
  it("answers the management table list without the old columns, with planTableId", async () => {
    const { id } = await withTransaction(suite.db, async (tx) =>
      createTable(tx, {
        label: unique("shape"),
        zoneId: (await createTableZone(tx, { name: unique("Shape zone") })).id,
      }),
    );
    const response = await req("/tables", { method: "GET" }, managerCookie);
    expect(response.status).toBe(200);
    const row = ((await response.json()) as Record<string, unknown>[]).find((t) => t.id === id)!;
    expect(row).toMatchObject({ id, planTableId: null });
    for (const key of ["capacity", "active", "posX", "posY", "shape", "rotation"])
      expect(row).not.toHaveProperty(key);
  });

  it("marks the tables a party sits at now, and no longer once it leaves", async () => {
    const [taken, free] = await withTransaction(suite.db, async (tx) => {
      const { id: zoneId } = await createTableZone(tx, { name: unique("Use zone") });
      return [
        await createTable(tx, { label: unique("taken"), zoneId }),
        await createTable(tx, { label: unique("free"), zoneId }),
      ];
    });
    const party = await withTransaction(suite.db, async (tx) => {
      const [row] = await tx
        .insert(parties)
        .values({ openedBy: await seedPerson(tx, { displayName: "Table opener" }) })
        .returning({ id: parties.id });
      await tx.insert(partyTables).values({ partyId: row!.id, tableId: taken!.id });
      return row!.id;
    });
    const read = async () => {
      const response = await req("/tables", { method: "GET" }, managerCookie);
      const rows = (await response.json()) as { id: string; inUse?: true }[];
      return [taken, free].map((table) => rows.find(({ id }) => id === table!.id)!.inUse);
    };
    expect(await read()).toEqual([true, undefined]);
    await withTransaction(suite.db, (tx) =>
      tx
        .update(partyTables)
        .set({ leftAt: new Date().toISOString() })
        .where(eq(partyTables.partyId, party)),
    );
    expect(await read()).toEqual([undefined, undefined]);
  });

  describe("disabled tables: the includeDisabled list", () => {
    async function newTable(): Promise<string> {
      const { id } = await withTransaction(suite.db, async (tx) =>
        createTable(tx, {
          label: unique("en"),
          zoneId: (await createTableZone(tx, { name: unique("Tables") })).id,
        }),
      );
      return id;
    }
    async function listInService(): Promise<{ id: string; zoneId: string }[]> {
      const res = await req("/tables", { method: "GET" }, managerCookie);
      expect(res.status).toBe(200);
      return (await res.json()) as { id: string; zoneId: string }[];
    }

    async function listAll(): Promise<{ id: string; label: string; active: boolean }[]> {
      const res = await req("/tables?includeDisabled=true", { method: "GET" }, managerCookie);
      expect(res.status).toBe(200);
      return (await res.json()) as { id: string; label: string; active: boolean }[];
    }

    it("GET ?includeDisabled=true lists a table missing from today; the plain GET still drops it", async () => {
      const id = await newTable();
      await switchOff(suite, id);
      expect((await listAll()).find((t) => t.id === id)).toMatchObject({ id });
      const plain = (await (await req("/tables", { method: "GET" }, managerCookie)).json()) as {
        id: string;
      }[];
      expect(plain.find((t) => t.id === id)).toBeUndefined();
    });

    async function tableInServiceZone(): Promise<{
      departmentId: string;
      zoneId: string;
      tableId: string;
    }> {
      const zoneId = await createZone(unique("Served"));
      const departmentId = await withTransaction(suite.db, async (tx) => {
        const department = await createDepartment(tx, {
          name: unique("Dept"),
        });
        await configureZone(tx, { zoneId, departmentId: department.id });
        return department.id;
      });
      const { id: tableId } = await withTransaction(suite.db, (tx) =>
        createTable(tx, { label: unique("zt"), zoneId }),
      );
      return { departmentId, zoneId, tableId };
    }

    it("refuses active PATCH on a zone whose department is deleted", async () => {
      const { departmentId, zoneId } = await tableInServiceZone();
      await withTransaction(suite.db, (tx) =>
        (async () => {
          await tx.execute(
            sql`update floor_zones set active = false where id in (select id as zone_id from floor_zones where department_id = ${departmentId})`,
          );
          await tx.execute(sql`update departments set active = false where id = ${departmentId}`);
        })(),
      );
      const response = await req(
        `/zones/${zoneId}`,
        { method: "PATCH", body: JSON.stringify({ active: true }) },
        managerCookie,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "active" } },
      });
      const list = (await (
        await req("/zones?includeInactive=true", { method: "GET" }, managerCookie)
      ).json()) as { id: string; active: boolean }[];
      expect(list.find((z) => z.id === zoneId)).toBeUndefined();
    });

    it("refuses active PATCH on a deleted zone without a department", async () => {
      const [zone] = await withTransaction(suite.db, (tx) =>
        seedZone(tx, {
          name: unique("Unassigned disabled"),
          active: false,
        }).then((zone) => [zone]),
      );
      const response = await req(
        `/zones/${zone!.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ active: true }),
        },
        managerCookie,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "active" } },
      });
      const [stored] = await suite.db
        .select({ active: floorZones.active })
        .from(floorZones)
        .where(eq(floorZones.id, zone!.id));
      expect(stored).toEqual({ active: false });
    });

    it.each(["active", "deleted"])(
      "rejects a move into a deleted department for an %s zone",
      async (state) => {
        const source = await tableInServiceZone();
        const destination = await tableInServiceZone();
        await withTransaction(suite.db, (tx) =>
          (async () => {
            await tx.execute(
              sql`update floor_zones set active = false where id in (select id as zone_id from floor_zones where department_id = ${destination.departmentId})`,
            );
            await tx.execute(
              sql`update departments set active = false where id = ${destination.departmentId}`,
            );
          })(),
        );
        if (state === "deleted")
          expect(
            (await req(`/zones/${source.zoneId}`, { method: "DELETE" }, managerCookie)).status,
          ).toBe(200);
        const response = await req(
          `/venue-service/zones/${source.zoneId}`,
          {
            method: "PUT",
            body: JSON.stringify({ departmentId: destination.departmentId }),
          },
          managerCookie,
        );
        expect(response.status).toBe(state === "active" ? 400 : 404);
        expect(await response.json()).toMatchObject({
          error:
            state === "active"
              ? { code: "department.not_found", params: { departmentId: destination.departmentId } }
              : { code: "service_zone.not_found", params: { zoneId: source.zoneId } },
        });
        const stored = await suite.db.execute<{ department_id: string; active: number }>(
          sql`select z.department_id, z.active from floor_zones z where z.id = ${source.zoneId}`,
        );
        expect(stored.rows).toEqual([
          { department_id: source.departmentId, active: state === "active" ? 1 : 0 },
        ]);
        const table = (await listInService()).find((table) => table.id === source.tableId);
        if (state === "active") expect(table).toMatchObject({ zoneId: source.zoneId });
        else expect(table).toBeUndefined();
      },
    );

    it("allows moving an active zone to an active department", async () => {
      const source = await tableInServiceZone();
      const destination = await tableInServiceZone();
      const response = await req(
        `/venue-service/zones/${source.zoneId}`,
        {
          method: "PUT",
          body: JSON.stringify({ departmentId: destination.departmentId }),
        },
        managerCookie,
      );
      expect(response.status).toBe(204);
      const stored = await suite.db.execute<{ department_id: string }>(
        sql`select department_id from floor_zones where id = ${source.zoneId}`,
      );
      expect(stored.rows).toEqual([{ department_id: destination.departmentId }]);
      expect((await listInService()).find((table) => table.id === source.tableId)).toMatchObject({
        zoneId: source.zoneId,
      });
    });

    it("a deleted zone cannot restore its removed tables through active PATCH", async () => {
      const { zoneId, tableId } = await tableInServiceZone();
      expect((await req(`/zones/${zoneId}`, { method: "DELETE" }, managerCookie)).status).toBe(200);
      const response = await req(
        `/zones/${zoneId}`,
        { method: "PATCH", body: JSON.stringify({ active: true }) },
        managerCookie,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "active" } },
      });
      const list = (await (await req("/zones", { method: "GET" }, managerCookie)).json()) as {
        id: string;
      }[];
      expect(list.find((z) => z.id === zoneId)).toBeUndefined();
      expect((await listInService()).find((t) => t.id === tableId)).toBeUndefined();
      expect(
        await suite.db.select().from(diningTables).where(eq(diningTables.id, tableId)),
      ).toEqual([]);
    });

    it("a STAFF session is refused the includeDisabled list (403)", async () => {
      for (const res of [
        await req("/tables?includeDisabled=true", { method: "GET" }, staffCookie),
      ]) {
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
      }
    });
  });

  it("a STAFF session is refused the tables read (403 authorization.not_permitted)", async () => {
    const cases = [req("/tables", { method: "GET" }, staffCookie)];
    for (const res of await Promise.all(cases)) {
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    }
  });

  it("no session → 401 management_session.required on the tables read", async () => {
    const cases = [req("/tables", { method: "GET" }, undefined)];
    for (const res of await Promise.all(cases)) {
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: { code: "management_session.required" } });
    }
  });
});

describe("/management-api/stations (KDS-1 config)", () => {
  async function createStation(
    name: string,
    extra: { colour?: string; waitsForPass?: boolean } = {},
  ): Promise<string> {
    const res = await req(
      "/stations",
      { method: "POST", body: JSON.stringify({ name, ...extra }) },
      managerCookie,
    );
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: string }).id;
  }

  async function listStations(): Promise<
    {
      id: string;
      name: string;
      isDefault: boolean;
      active: boolean;
      showsRestOfOrder: boolean;
      printMovedSlips: boolean;
      colour: string;
      ticketGrouping: string;
      printHeldWork: boolean;
      waitsForPass: boolean;
      readyWarningAfterMinutes: number;
    }[]
  > {
    return (await (await req("/stations", { method: "GET" }, managerCookie)).json()) as {
      id: string;
      name: string;
      isDefault: boolean;
      active: boolean;
      showsRestOfOrder: boolean;
      printMovedSlips: boolean;
      colour: string;
      ticketGrouping: string;
      printHeldWork: boolean;
      waitsForPass: boolean;
      readyWarningAfterMinutes: number;
    }[];
  }

  it("serves no station health read", async () => {
    const health = await req("/stations/health", { method: "GET" }, managerCookie);
    expect(health.status).toBe(404);
  });
  async function addWithoutUpdate(body: object): Promise<Response> {
    suite.db
      .run(sql`create temp trigger refuse_second_station_write before update on kitchen_stations
      begin select raise(abort, 'Add must insert the complete station'); end`);
    try {
      return await req("/stations", { method: "POST", body: JSON.stringify(body) }, managerCookie);
    } finally {
      suite.db.run(sql`drop trigger refuse_second_station_write`);
    }
  }

  it("creates a station with the advanced settings chosen on Add", async () => {
    const destination = await createStation(unique("Add destination"));
    const settings = {
      showsRestOfOrder: true,
      printMovedSlips: false,
      ticketGrouping: "separate",
      printHeldWork: true,
      waitsForPass: true,
      bumpMode: "ticket",
      changesAfterSending: "never",
      whenClosedSendsTo: destination,
    };
    const name = unique("Add station settings");
    const response = await addWithoutUpdate({ name, ...settings });
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    expect((await listStations()).find((station) => station.id === id)).toMatchObject(settings);
  });
  it("rolls back Add when the closed-station destination is refused", async () => {
    const name = unique("Refused station");
    const whenClosedSendsTo = "00000000-0000-4000-8000-000000000001";
    const response = await req(
      "/stations",
      { method: "POST", body: JSON.stringify({ name, whenClosedSendsTo }) },
      managerCookie,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: {
        code: "station.destination_invalid",
        params: { sendsToStationId: whenClosedSendsTo },
      },
    });
    expect((await listStations()).some((station) => station.name === name)).toBe(false);
  });
  it("lets supervisors load station metadata without granting station writes", async () => {
    const name = unique("Supervisor view");
    const id = await createStation(name);
    const response = await req(
      "/stations?includeDisabled=true",
      { method: "GET" },
      supervisorCookie,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toContainEqual(
      expect.objectContaining({
        id,
        name,
        active: true,
        isDefault: false,
        changesAfterSending: "held-or-waiting",
      }),
    );
    const write = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ name: "Denied" }) },
      supervisorCookie,
    );
    expect(write.status).toBe(403);
    expect(await write.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    const policyWrite = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ changesAfterSending: "never" }) },
      supervisorCookie,
    );
    expect(policyWrite.status).toBe(403);
    expect(await policyWrite.json()).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      name,
      changesAfterSending: "held-or-waiting",
    });
    expect((await req("/stations", { method: "GET" })).status).toBe(401);
  });
  it("ignores obsolete includeDisabled and hides deleted station metadata", async () => {
    const id = await createStation(unique("Retained metadata"));
    await req(`/stations/${id}`, { method: "DELETE" }, managerCookie);
    expect((await listStations()).some((station) => station.id === id)).toBe(false);
    const response = await req("/stations?includeDisabled=true", { method: "GET" }, managerCookie);
    expect(response.status).toBe(200);
    expect(await response.json()).not.toContainEqual(expect.objectContaining({ id }));
  });

  it("A725 the retired reorder endpoint returns 404 and changes no station row", async () => {
    const before = await suite.db.select().from(kitchenStations);
    for (const cookie of [managerCookie, supervisorCookie, staffCookie, undefined]) {
      for (const body of [
        null,
        [],
        {},
        { ids: [] },
        { ids: before.map(({ id }) => id).reverse() },
      ]) {
        const response = await req(
          "/stations/order",
          { method: "PUT", body: JSON.stringify(body) },
          cookie,
        );
        expect(response.status).toBe(404);
        expect(await suite.db.select().from(kitchenStations)).toEqual(before);
      }
    }
    expect(await suite.db.select().from(kitchenStations)).toEqual(before);
  });
  it.each([0, 2, null, "2", [], {}])(
    "A725 refuses retired station displayOrder %j without writes",
    async (displayOrder) => {
      const id = await createStation(unique("Retired field"));
      const before = await suite.db.select().from(kitchenStations);
      for (const method of ["POST", "PATCH"] as const) {
        const response = await req(
          method === "POST" ? "/stations" : `/stations/${id}`,
          {
            method,
            body: JSON.stringify({ name: unique("Must not save"), displayOrder }),
          },
          managerCookie,
        );
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
          error: { code: "management.request_invalid", params: { field: "displayOrder" } },
        });
        expect(await suite.db.select().from(kitchenStations)).toEqual(before);
      }
    },
  );
  it("POST creates (201 { id }) + GET lists it active (manager)", async () => {
    const name = unique("Kitchen");
    const id = await createStation(name);
    const found = (await listStations()).find((s) => s.id === id);
    expect(found).toMatchObject({ name, isDefault: false, active: true });
  });

  it("lists a new station with the rest of the order switch off", async () => {
    const id = await createStation(unique("Rest default"));
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      showsRestOfOrder: false,
    });
  });

  it("creates a station with its colour and lists it", async () => {
    const id = await createStation(unique("Teal"), { colour: "teal" });
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      colour: "teal",
    });
  });

  it("A725 a station created with no colour takes the first unused colour", async () => {
    const original = await suite.db
      .select({ id: kitchenStations.id, colour: kitchenStations.colour })
      .from(kitchenStations)
      .where(sql`true`);
    onTestFinished(() =>
      withTransaction(suite.db, async (tx) => {
        for (const row of original)
          await tx
            .update(kitchenStations)
            .set({ colour: row.colour })
            .where(eq(kitchenStations.id, row.id));
      }),
    );
    await withTransaction(suite.db, (tx) =>
      tx
        .update(kitchenStations)
        .set({ colour: "red" })
        .where(sql`true`),
    );
    const id = await createStation(unique("No colour"));
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      colour: "orange",
    });
  });

  it("PATCH changes only the colour", async () => {
    const id = await createStation(unique("Recolour"));
    const timed = await req(
      `/stations/${id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ warmAfterMinutes: 4, overdueAfterMinutes: 9 }),
      },
      managerCookie,
    );
    expect(timed.status).toBe(204);
    const before = (await listStations()).find((station) => station.id === id)!;
    const response = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ colour: "indigo" }) },
      managerCookie,
    );
    expect(response.status).toBe(204);
    expect((await listStations()).find((station) => station.id === id)).toEqual({
      ...before,
      colour: "indigo",
    });
    const magenta = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ colour: "magenta" }) },
      managerCookie,
    );
    expect(magenta.status).toBe(204);
    expect((await listStations()).find((station) => station.id === id)).toEqual({
      ...before,
      colour: "magenta",
    });
  });

  it("refuses a colour outside the shared palette on create and on edit, naming colour, and writes nothing", async () => {
    const id = await createStation(unique("Kept colour"), { colour: "cyan" });
    for (const colour of ["invalid-colour", "Teal", 7, null]) {
      const countBefore = (await listStations()).length;
      const created = await req(
        "/stations",
        { method: "POST", body: JSON.stringify({ name: unique("Bad colour"), colour }) },
        managerCookie,
      );
      expect(created.status).toBe(400);
      expect(await created.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "colour" } },
      });
      expect((await listStations()).length).toBe(countBefore);
      const edited = await req(
        `/stations/${id}`,
        { method: "PATCH", body: JSON.stringify({ name: unique("Renamed"), colour }) },
        managerCookie,
      );
      expect(edited.status).toBe(400);
      expect(await edited.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "colour" } },
      });
      expect((await listStations()).find((station) => station.id === id)).toMatchObject({
        name: expect.stringContaining("Kept colour"),
        colour: "cyan",
      });
    }
  });

  it("POST stores the station's minutes on its row and refuses an unordered set without a row", async () => {
    const name = unique("Atomic");
    const created = await req(
      "/stations",
      {
        method: "POST",
        body: JSON.stringify({
          name,
          warmAfterMinutes: 3,
          overdueAfterMinutes: 8,
          forgottenAfterMinutes: 12,
        }),
      },
      managerCookie,
    );
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const row = await suite.db.execute<{
      warm_after_minutes: number;
      overdue_after_minutes: number;
      forgotten_after_minutes: number;
    }>(
      sql`select warm_after_minutes, overdue_after_minutes, forgotten_after_minutes
        from kitchen_stations where id = ${id}`,
    );
    expect(row.rows[0]).toMatchObject({
      warm_after_minutes: 3,
      overdue_after_minutes: 8,
      forgotten_after_minutes: 12,
    });
    for (const thresholds of [
      { warmAfterMinutes: 10 },
      { warmAfterMinutes: 9, overdueAfterMinutes: 8, forgottenAfterMinutes: 12 },
    ]) {
      const rejectedName = unique("Rejected");
      const rejected = await req(
        "/stations",
        { method: "POST", body: JSON.stringify({ name: rejectedName, ...thresholds }) },
        managerCookie,
      );
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toMatchObject({
        error: {
          code: "station.thresholds_invalid",
          params: { field: "overdueAfterMinutes", name: rejectedName },
        },
      });
      expect((await listStations()).some((station) => station.name === rejectedName)).toBe(false);
    }
  });

  it("POST stores an omitted minute at its default and refuses null naming the field", async () => {
    const created = await req(
      "/stations",
      { method: "POST", body: JSON.stringify({ name: unique("Partial"), warmAfterMinutes: 2 }) },
      managerCookie,
    );
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    expect(await stationMinutes(id)).toEqual({
      warmAfterMinutes: 2,
      overdueAfterMinutes: 10,
      forgottenAfterMinutes: 15,
    });
    const refusedName = unique("Null minutes");
    const refused = await req(
      "/stations",
      {
        method: "POST",
        body: JSON.stringify({
          name: refusedName,
          warmAfterMinutes: null,
          overdueAfterMinutes: 8,
        }),
      },
      managerCookie,
    );
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "warmAfterMinutes" } },
    });
    expect((await listStations()).some((station) => station.name === refusedName)).toBe(false);
  });

  it("PATCH refuses null for each minutes field and changes nothing", async () => {
    const id = await createStation(unique("Null patch"));
    const patch = (body: unknown) =>
      req(`/stations/${id}`, { method: "PATCH", body: JSON.stringify(body) }, managerCookie);
    expect(
      (await patch({ warmAfterMinutes: 2, overdueAfterMinutes: 8, forgottenAfterMinutes: 12 }))
        .status,
    ).toBe(204);
    for (const field of ["warmAfterMinutes", "overdueAfterMinutes", "forgottenAfterMinutes"]) {
      const response = await patch({ [field]: null });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
      expect(await stationMinutes(id)).toEqual({
        warmAfterMinutes: 2,
        overdueAfterMinutes: 8,
        forgottenAfterMinutes: 12,
      });
    }
  });

  it.each(["warmAfterMinutes", "overdueAfterMinutes", "forgottenAfterMinutes"])(
    "PATCH refuses invalid %s types and ranges without changing any station fields",
    async (field) => {
      const name = unique("Bad override");
      const id = await createStation(name);
      for (const value of [null, "3", [3], {}, true, 0, -1, 1.5, 2147483648]) {
        const response = await req(
          `/stations/${id}`,
          { method: "PATCH", body: JSON.stringify({ name: "Should not save", [field]: value }) },
          managerCookie,
        );
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
          error: { code: "management.request_invalid", params: { field } },
        });
        expect((await listStations()).find((station) => station.id === id)).toMatchObject({ name });
        expect(await stationMinutes(id)).toEqual({
          warmAfterMinutes: 5,
          overdueAfterMinutes: 10,
          forgottenAfterMinutes: 15,
        });
      }
    },
  );

  it("POST and PATCH store a station's ready warning and GET lists it", async () => {
    const created = await req(
      "/stations",
      {
        method: "POST",
        body: JSON.stringify({ name: unique("Ready warning"), readyWarningAfterMinutes: 6 }),
      },
      managerCookie,
    );
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      readyWarningAfterMinutes: 6,
    });
    const patched = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ readyWarningAfterMinutes: 20 }) },
      managerCookie,
    );
    expect(patched.status).toBe(204);
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      forgottenAfterMinutes: 15,
      readyWarningAfterMinutes: 20,
    });
  });

  it.each([0, 1.5, "3", null, 2_147_483_648])(
    "PATCH refuses a ready warning of %j and leaves the station as it was",
    async (value) => {
      const name = unique("Bad ready warning");
      const id = await createStation(name);
      const response = await req(
        `/stations/${id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ name: "Should not save", readyWarningAfterMinutes: value }),
        },
        managerCookie,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: {
          code: "management.request_invalid",
          params: { field: "readyWarningAfterMinutes" },
        },
      });
      expect((await listStations()).find((station) => station.id === id)).toMatchObject({
        name,
        readyWarningAfterMinutes: 3,
      });
      const refusedName = unique("Bad ready warning post");
      const refused = await req(
        "/stations",
        {
          method: "POST",
          body: JSON.stringify({ name: refusedName, readyWarningAfterMinutes: value }),
        },
        managerCookie,
      );
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: {
          code: "management.request_invalid",
          params: { field: "readyWarningAfterMinutes" },
        },
      });
      expect((await listStations()).some((station) => station.name === refusedName)).toBe(false);
    },
  );

  it("PATCH refuses an order inversion against the stored minutes before saving name or minutes, and unknown ids affect no station", async () => {
    const name = unique("Effective order");
    const id = await createStation(name);
    expect(
      (
        await req(
          `/stations/${id}`,
          {
            method: "PATCH",
            body: JSON.stringify({ warmAfterMinutes: 2, overdueAfterMinutes: 4 }),
          },
          managerCookie,
        )
      ).status,
    ).toBe(204);
    const before = await stationMinutes(id);
    const refused = await req(
      `/stations/${id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ name: "Should not save", warmAfterMinutes: 5 }),
      },
      managerCookie,
    );
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: {
        code: "station.thresholds_invalid",
        params: { field: "overdueAfterMinutes", stationId: id, name },
      },
    });
    const missing = randomUUID();
    const unknown = await req(
      `/stations/${missing}`,
      { method: "PATCH", body: JSON.stringify({ overdueAfterMinutes: 7 }) },
      managerCookie,
    );
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({
      error: { code: "station.not_found", params: { stationId: missing } },
    });
    expect(before).toEqual({
      warmAfterMinutes: 2,
      overdueAfterMinutes: 4,
      forgottenAfterMinutes: 15,
    });
    expect(await stationMinutes(id)).toEqual(before);
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({ name });
  });

  it("POST with a duplicate name → 409 station.name_taken", async () => {
    const name = unique("dup");
    await createStation(name);
    const dup = await req(
      "/stations",
      { method: "POST", body: JSON.stringify({ name }) },
      managerCookie,
    );
    expect(dup.status).toBe(409);
    expect(await dup.json()).toMatchObject({ error: { code: "station.name_taken" } });
  });

  it("POST body-shape faults → 400 management.request_invalid (non-object, missing name)", async () => {
    const nullBody = await req("/stations", { method: "POST", body: "null" }, managerCookie);
    expect(nullBody.status).toBe(400);
    expect(await nullBody.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "name" } },
    });
    const arrayBody = await req("/stations", { method: "POST", body: "[]" }, managerCookie);
    expect(arrayBody.status).toBe(400);
    expect(await arrayBody.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "body" } },
    });
  });

  it.each([true, false, "yes"])(
    "refuses isDefault %s without creating a station",
    async (isDefault) => {
      const before = await listStations();
      const response = await req(
        "/stations",
        { method: "POST", body: JSON.stringify({ name: unique("Rejected"), isDefault }) },
        managerCookie,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "isDefault" } },
      });
      expect(await listStations()).toEqual(before);
    },
  );

  async function makeDefault(id: string) {
    const swap = await req(`/stations/${id}/default`, { method: "POST" }, managerCookie);
    expect(swap.status).toBe(204);
    expect(await swap.text()).toBe("");
  }

  it("POST /:id/default switches the default between stations", async () => {
    const first = await createStation(unique("Def1"));
    const second = await createStation(unique("Def2"));
    await makeDefault(second);
    let list = await listStations();
    expect(list.find((s) => s.id === first)!.isDefault).toBe(false);
    expect(list.find((s) => s.id === second)!.isDefault).toBe(true);

    // set-default route flips it back to `first`.
    const setDefault = await req(`/stations/${first}/default`, { method: "POST" }, managerCookie);
    expect(setDefault.status).toBe(204);
    list = await listStations();
    expect(list.find((s) => s.id === first)!.isDefault).toBe(true);
    expect(list.find((s) => s.id === second)!.isDefault).toBe(false);
  });

  it("keeps a station open through default changes until it is deleted", async () => {
    const first = await createStation(unique("Swap default"));
    await makeDefault(first);
    const second = await createStation(unique("Swap closed"));
    // Tuesday 6 October 2026, 12:00 in Madrid.
    const at = new Date("2026-10-06T10:00:00Z");
    const state = async () =>
      (await withTransaction(suite.db, (tx) => stationStates(tx, at))).get(second);
    expect(await state()).toMatchObject({ open: true, isDefault: false, active: true });

    expect(
      (await req(`/stations/${second}/default`, { method: "POST" }, managerCookie)).status,
    ).toBe(204);
    expect(await state()).toMatchObject({ open: true, isDefault: true, active: true });
    expect(
      (await req(`/stations/${first}/default`, { method: "POST" }, managerCookie)).status,
    ).toBe(204);
    expect(await state()).toMatchObject({ open: true, isDefault: false, active: true });
    expect((await req(`/stations/${second}`, { method: "DELETE" }, managerCookie)).status).toBe(
      200,
    );
    expect(await state()).toBeUndefined();
  });

  it.each(["existing", "new"] as const)(
    "replaces the default using the %s-station action while preserving special days",
    async (choice) => {
      const kitchen = await createStation(unique("Resume kitchen"));
      await makeDefault(kitchen);
      const barName = unique("Resume bar");
      const bar = await createStation(barName);
      // Dates far enough ahead to stay current whenever the suite runs.
      const dayPath = (id = "") => `/venue-service/special-days${id === "" ? "" : `/${id}`}`;
      const barDay = (date: string, name = unique("Resume date")) =>
        JSON.stringify({
          name,
          repeatsYearly: false,
          dates: [{ date, closedAllDay: false }],
          paint: [],
          expectedClockRevision: 1,
        });
      const create = async (date: string) => {
        const response = await req(
          dayPath(),
          { method: "POST", body: barDay(date) },
          managerCookie,
        );
        expect(response.status).toBe(201);
        return (await response.json()) as { id: string; name: string };
      };
      const readDay = async (id: string) => {
        const response = await req(dayPath(id), {}, managerCookie);
        expect(response.status).toBe(200);
        return response.json();
      };
      const earlier = await create("2096-06-09");
      const later = await create("2096-06-12");
      expect(
        (await req(`/stations/${bar}/default`, { method: "POST" }, managerCookie)).status,
      ).toBe(204);
      expect(
        (
          await req(
            dayPath(later.id),
            { method: "PUT", body: barDay("2096-06-10", later.name) },
            managerCookie,
          )
        ).status,
      ).toBe(200);

      let removed = false;
      const removeDate = async () => {
        if (removed) return [];
        const statuses: number[] = [];
        for (const id of [later.id, earlier.id])
          statuses.push(
            (
              await req(
                dayPath(id),
                { method: "DELETE", body: JSON.stringify({ expectedClockRevision: 1 }) },
                managerCookie,
              )
            ).status,
          );
        removed = true;
        return statuses;
      };
      onTestFinished(async () => {
        await removeDate();
      });
      const before = await listStations();
      const keptDate = await readDay(later.id);
      const newName = unique("Resume new default");
      const next = choice === "existing" ? kitchen : await createStation(newName);
      expect(next).toEqual(expect.any(String));
      await makeDefault(next);
      const list = await listStations();
      expect(list.filter((s) => s.isDefault).map((s) => s.id)).toEqual([next]);
      expect(list.find((s) => s.id === bar)).toEqual({
        ...before.find((s) => s.id === bar)!,
        isDefault: false,
      });
      expect(list.find((s) => s.id === kitchen)!.isDefault).toBe(choice === "existing");
      expect(list.some((s) => s.name === newName)).toBe(choice === "new");
      expect(list).toHaveLength(before.length + (choice === "new" ? 1 : 0));
      expect(await readDay(later.id)).toEqual(keptDate);
      expect(await removeDate()).toEqual([204, 204]);
      expect(
        (await req(`/stations/${kitchen}/default`, { method: "POST" }, managerCookie)).status,
      ).toBe(204);
      const restored = await listStations();
      expect(restored.find((s) => s.id === kitchen)!.isDefault).toBe(true);
      expect(restored.find((s) => s.name === barName)!.isDefault).toBe(false);
    },
  );

  it("POST /:id/default on an unknown or malformed id → 404 station.not_found", async () => {
    const unknown = await req(
      `/stations/${randomUUID()}/default`,
      { method: "POST" },
      managerCookie,
    );
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { code: "station.not_found" } });
    const malformed = await req("/stations/not-a-uuid/default", { method: "POST" }, managerCookie);
    expect(malformed.status).toBe(404);
    expect(await malformed.json()).toMatchObject({ error: { code: "station.not_found" } });
  });

  it("PATCH edits name; a rename collision → 409; empty patch → 204 no-op; unknown/malformed :id → 404", async () => {
    const id = await createStation(unique("Edit"));
    const renamed = unique("Renamed station");
    const patch = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ name: renamed }) },
      managerCookie,
    );
    expect(patch.status).toBe(204);
    // Through the table definition: a raw `select active` returns the stored integer, not a boolean.
    const [row] = await suite.db
      .select({ name: kitchenStations.name, active: kitchenStations.active })
      .from(kitchenStations)
      .where(eq(kitchenStations.id, id));
    expect(row).toMatchObject({ name: renamed, active: true });

    const taken = unique("Taken");
    await createStation(taken);
    const active = await createStation(unique("Active"));
    const collide = await req(
      `/stations/${active}`,
      { method: "PATCH", body: JSON.stringify({ name: taken }) },
      managerCookie,
    );
    expect(collide.status).toBe(409);
    expect(await collide.json()).toMatchObject({ error: { code: "station.name_taken" } });

    const empty = await req(`/stations/${active}`, { method: "PATCH", body: "{}" }, managerCookie);
    expect(empty.status).toBe(204);

    const unknown = await req(
      `/stations/${randomUUID()}`,
      { method: "PATCH", body: JSON.stringify({ name: unique("Y") }) },
      managerCookie,
    );
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { code: "station.not_found" } });
    const malformed = await req(
      "/stations/not-a-uuid",
      { method: "PATCH", body: JSON.stringify({ name: unique("Z") }) },
      managerCookie,
    );
    expect(malformed.status).toBe(404);
    expect(await malformed.json()).toMatchObject({ error: { code: "station.not_found" } });
  });

  it("PATCH with only the rest of the order switch saves it and GET lists it", async () => {
    const id = await createStation(unique("Rest enabled"));
    const response = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ showsRestOfOrder: true }) },
      managerCookie,
    );
    expect(response.status).toBe(204);
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      showsRestOfOrder: true,
    });
  });

  it("PATCH refuses a non-boolean rest of the order switch", async () => {
    const id = await createStation(unique("Rest invalid"));
    const response = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ showsRestOfOrder: "yes" }) },
      managerCookie,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: {
        code: "management.request_invalid",
        params: { field: "showsRestOfOrder" },
      },
    });
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      showsRestOfOrder: false,
    });
  });

  it("lists a new station printing MOVED slips, grouping identical dishes, printing no held work in advance", async () => {
    const id = await createStation(unique("Moved default"));
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      printMovedSlips: true,
      ticketGrouping: "combined",
      printHeldWork: false,
    });
  });

  it("PATCH saves a station's MOVED slips choice as print or don't print", async () => {
    const id = await createStation(unique("Moved choice"));
    for (const printMovedSlips of [false, true]) {
      const response = await req(
        `/stations/${id}`,
        { method: "PATCH", body: JSON.stringify({ printMovedSlips }) },
        managerCookie,
      );
      expect(response.status).toBe(204);
      expect((await listStations()).find((station) => station.id === id)).toMatchObject({
        printMovedSlips,
      });
    }
  });

  it("PATCH refuses a MOVED slips choice that is not true or false", async () => {
    const id = await createStation(unique("Moved invalid"));
    await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ printMovedSlips: false }) },
      managerCookie,
    );
    for (const printMovedSlips of ["yes", 1, null]) {
      const response = await req(
        `/stations/${id}`,
        { method: "PATCH", body: JSON.stringify({ printMovedSlips }) },
        managerCookie,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: {
          code: "management.request_invalid",
          params: { field: "printMovedSlips" },
        },
      });
      expect((await listStations()).find((station) => station.id === id)).toMatchObject({
        printMovedSlips: false,
      });
    }
  });

  it("PATCH saves a station's ticket grouping and refuses any other value", async () => {
    const id = await createStation(unique("Grouping"));
    const saved = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ ticketGrouping: "separate" }) },
      managerCookie,
    );
    expect(saved.status).toBe(204);
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      ticketGrouping: "separate",
    });
    for (const ticketGrouping of ["Separate", null, 1]) {
      const response = await req(
        `/stations/${id}`,
        { method: "PATCH", body: JSON.stringify({ ticketGrouping }) },
        managerCookie,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: {
          code: "management.request_invalid",
          params: { field: "ticketGrouping" },
        },
      });
      expect((await listStations()).find((station) => station.id === id)).toMatchObject({
        ticketGrouping: "separate",
      });
    }
  });

  it("PATCH saves a station's bump mode and refuses any other value", async () => {
    const name = unique("Bump mode");
    const id = await createStation(name);
    const saved = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ bumpMode: "ticket" }) },
      managerCookie,
    );
    expect(saved.status).toBe(204);
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      bumpMode: "ticket",
    });
    for (const bumpMode of ["Ticket", null, 1, true]) {
      const response = await req(
        `/stations/${id}`,
        { method: "PATCH", body: JSON.stringify({ bumpMode }) },
        managerCookie,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: {
          code: "management.request_invalid",
          params: { field: "bumpMode" },
        },
      });
      expect((await listStations()).find((station) => station.id === id)).toMatchObject({
        bumpMode: "ticket",
      });
    }
    const refused = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ name: "Renamed", bumpMode: "bogus" }) },
      managerCookie,
    );
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "bumpMode" } },
    });
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      name,
      bumpMode: "ticket",
    });
  });

  it("PATCH saves a station's changes after sending and refuses any other value", async () => {
    const name = unique("Changes after sending");
    const id = await createStation(name);
    const saved = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ changesAfterSending: "held" }) },
      managerCookie,
    );
    expect(saved.status).toBe(204);
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      changesAfterSending: "held",
    });
    for (const changesAfterSending of ["Held", null, 1, true, "while-held"]) {
      const response = await req(
        `/stations/${id}`,
        { method: "PATCH", body: JSON.stringify({ changesAfterSending }) },
        managerCookie,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: {
          code: "management.request_invalid",
          params: { field: "changesAfterSending" },
        },
      });
      expect((await listStations()).find((station) => station.id === id)).toMatchObject({
        changesAfterSending: "held",
      });
    }
    const refused = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ name: "Renamed", changesAfterSending: "bogus" }) },
      managerCookie,
    );
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "changesAfterSending" } },
    });
    expect((await listStations()).find((station) => station.id === id)).toMatchObject({
      name,
      changesAfterSending: "held",
    });
  });

  it("PATCH saves a station's held printing and refuses a non-boolean", async () => {
    const id = await createStation(unique("Held printing"));
    for (const printHeldWork of [true, false, true]) {
      const response = await req(
        `/stations/${id}`,
        { method: "PATCH", body: JSON.stringify({ printHeldWork }) },
        managerCookie,
      );
      expect(response.status).toBe(204);
      expect((await listStations()).find((station) => station.id === id)).toMatchObject({
        printHeldWork,
      });
    }
    for (const printHeldWork of ["yes", null, 1]) {
      const response = await req(
        `/stations/${id}`,
        { method: "PATCH", body: JSON.stringify({ printHeldWork }) },
        managerCookie,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: {
          code: "management.request_invalid",
          params: { field: "printHeldWork" },
        },
      });
      expect((await listStations()).find((station) => station.id === id)).toMatchObject({
        printHeldWork: true,
      });
    }
  });

  it("A773 station policy: the station routes carry waitsForPass", async () => {
    const stationRow = async (id: string) =>
      (await listStations()).find((station) => station.id === id);
    const notWaiting = await createStation(unique("Not waiting"));
    expect(await stationRow(notWaiting)).toMatchObject({ waitsForPass: false });
    const id = await createStation(unique("Waiting"), { waitsForPass: true });
    expect(await stationRow(id)).toMatchObject({ waitsForPass: true });
    const renamed = unique("Renamed");
    const rename = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ name: renamed }) },
      managerCookie,
    );
    expect(rename.status).toBe(204);
    expect(await stationRow(id)).toMatchObject({ name: renamed, waitsForPass: true });
    const off = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ waitsForPass: false }) },
      managerCookie,
    );
    expect(off.status).toBe(204);
    expect(await stationRow(id)).toMatchObject({ waitsForPass: false });
    const before = await stationRow(id);
    for (const waitsForPass of [null, "true", 1]) {
      const response = await req(
        `/stations/${id}`,
        { method: "PATCH", body: JSON.stringify({ waitsForPass }) },
        managerCookie,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "waitsForPass" } },
      });
      expect(await stationRow(id)).toEqual(before);
    }
    const name = unique("Null waiting");
    const refused = await req(
      "/stations",
      { method: "POST", body: JSON.stringify({ name, waitsForPass: null }) },
      managerCookie,
    );
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "waitsForPass" } },
    });
    expect((await listStations()).some((station) => station.name === name)).toBe(false);
  });

  it("A1510 the station save sets, keeps and clears where a closed station's dishes go", async () => {
    const stationRow = async (id: string) =>
      (await listStations()).find((station) => station.id === id);
    const id = await createStation(unique("Grill"));
    const other = await createStation(unique("Fryer"));
    expect(await stationRow(id)).toMatchObject({ whenClosedSendsTo: null });
    const set = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ whenClosedSendsTo: other.toUpperCase() }) },
      managerCookie,
    );
    expect(set.status).toBe(204);
    expect(await stationRow(id)).toMatchObject({ whenClosedSendsTo: other });
    const rename = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ name: unique("Grill two") }) },
      managerCookie,
    );
    expect(rename.status).toBe(204);
    expect(await stationRow(id)).toMatchObject({ whenClosedSendsTo: other });
    const before = await stationRow(id);
    for (const whenClosedSendsTo of ["grill", 1, true, ""]) {
      const response = await req(
        `/stations/${id}`,
        { method: "PATCH", body: JSON.stringify({ whenClosedSendsTo }) },
        managerCookie,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "whenClosedSendsTo" } },
      });
      expect(await stationRow(id)).toEqual(before);
    }
    const self = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ whenClosedSendsTo: id }) },
      managerCookie,
    );
    expect(self.status).toBe(400);
    expect(await self.json()).toMatchObject({
      error: {
        code: "station.destination_invalid",
        params: { stationId: id, sendsToStationId: id, reason: "self" },
      },
    });
    expect(await stationRow(id)).toEqual(before);
    const cleared = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ whenClosedSendsTo: null }) },
      managerCookie,
    );
    expect(cleared.status).toBe(204);
    expect(await stationRow(id)).toMatchObject({ whenClosedSendsTo: null });
  });

  it("A773 station policy: a manager reads the pass coverage", async () => {
    const stationName = unique("Grill");
    const grill = await createStation(stationName);
    await withTransaction(suite.db, (tx) => setStationsWaitForPass(tx, true, [grill]));
    onTestFinished(() =>
      withTransaction(suite.db, (tx) => setStationsWaitForPass(tx, false, [grill])),
    );
    for (const name of ["Pass coverage 10", "Pass coverage 2"]) {
      const ownZone = await createZone(name);
      onTestFinished(async () => {
        const removed = await req(`/zones/${ownZone}`, { method: "DELETE" }, managerCookie);
        expect(removed.status).toBe(200);
      });
    }
    const zones = await suite.db
      .select({ id: floorZones.id, name: floorZones.name })
      .from(floorZones)
      .where(eq(floorZones.active, true))
      .then((rows) => rows.sort(compareNamedLabels));
    expect(zones.length).toBeGreaterThan(1);
    expect(
      zones.filter((zone) => zone.name.startsWith("Pass coverage ")).map((zone) => zone.name),
    ).toEqual(["Pass coverage 2", "Pass coverage 10"]);
    const res = await req("/stations/pass-coverage", { method: "GET" }, managerCookie);
    expect(res.status).toBe(200);
    const gaps = (await res.json()) as { stationId: string }[];
    expect(gaps.filter((gap) => gap.stationId === grill)).toEqual(
      zones.map((zone) => ({
        stationId: grill,
        stationName,
        zoneId: zone.id,
        zoneName: zone.name,
      })),
    );
  });

  it("A773 station policy: pass coverage is refused without venue.configure", async () => {
    for (const cookie of [supervisorCookie, staffCookie]) {
      const res = await req("/stations/pass-coverage", { method: "GET" }, cookie);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    }
    const res = await req("/stations/pass-coverage", { method: "GET" }, undefined);
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "management_session.required" } });
  });

  it("PATCH body screens: array → body; non-string name; non-boolean active — the station is left as it was", async () => {
    const name = unique("Screened");
    const id = await createStation(name);
    for (const [body, field] of [
      ["[]", "body"],
      [JSON.stringify({ name: 5 }), "name"],
      [JSON.stringify({ active: "no" }), "active"],
    ] as const) {
      const res = await req(`/stations/${id}`, { method: "PATCH", body }, managerCookie);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
    }
    expect((await listStations()).find((s) => s.id === id)).toMatchObject({
      name,
      active: true,
    });
  });

  it("PATCH saves independent thresholds, rejects non-positive values and names an invalid effective order", async () => {
    const id = await createStation(unique("Thresh"));
    const ok = await req(
      `/stations/${id}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          warmAfterMinutes: 3,
          overdueAfterMinutes: 8,
          forgottenAfterMinutes: 12,
        }),
      },
      managerCookie,
    );
    expect(ok.status).toBe(204);
    const row = await suite.db.execute<{
      warm_after_minutes: number;
      overdue_after_minutes: number;
      forgotten_after_minutes: number;
    }>(
      sql`select warm_after_minutes, overdue_after_minutes, forgotten_after_minutes
        from kitchen_stations where id = ${id}`,
    );
    expect(row.rows[0]).toMatchObject({
      warm_after_minutes: 3,
      overdue_after_minutes: 8,
      forgotten_after_minutes: 12,
    });

    // A non-positive or non-integer value is refused on its own field, before the trio is checked.
    const nonPositive = await req(
      `/stations/${id}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          warmAfterMinutes: 0,
          overdueAfterMinutes: 8,
          forgottenAfterMinutes: 12,
        }),
      },
      managerCookie,
    );
    expect(nonPositive.status).toBe(400);
    expect(await nonPositive.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "warmAfterMinutes" } },
    });

    const outOfOrder = await req(
      `/stations/${id}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          warmAfterMinutes: 10,
          overdueAfterMinutes: 8,
          forgottenAfterMinutes: 12,
        }),
      },
      managerCookie,
    );
    expect(outOfOrder.status).toBe(400);
    expect(await outOfOrder.json()).toMatchObject({
      error: {
        code: "station.thresholds_invalid",
        params: { field: "overdueAfterMinutes", stationId: id },
      },
    });

    // Omitted fields retain their saved overrides.
    const partial = await req(
      `/stations/${id}`,
      { method: "PATCH", body: JSON.stringify({ warmAfterMinutes: 3 }) },
      managerCookie,
    );
    expect(partial.status).toBe(204);
    expect(await partial.text()).toBe("");

    const after = await suite.db.execute<{
      warm_after_minutes: number;
      overdue_after_minutes: number;
      forgotten_after_minutes: number;
    }>(
      sql`select warm_after_minutes, overdue_after_minutes, forgotten_after_minutes
        from kitchen_stations where id = ${id}`,
    );
    expect(after.rows[0]).toMatchObject({
      warm_after_minutes: 3,
      overdue_after_minutes: 8,
      forgotten_after_minutes: 12,
    });
  });

  it("DELETE permanently deletes a station (drops off the active list); unknown/malformed :id → 404", async () => {
    const id = await createStation(unique("Del"));
    expect((await listStations()).find((s) => s.id === id)).toBeDefined();
    const del = await req(`/stations/${id}`, { method: "DELETE" }, managerCookie);
    expect(del.status).toBe(200);
    expect((await listStations()).find((s) => s.id === id)).toBeUndefined();

    const unknown = await req(`/stations/${randomUUID()}`, { method: "DELETE" }, managerCookie);
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { code: "station.not_found" } });
    const malformed = await req("/stations/not-a-uuid", { method: "DELETE" }, managerCookie);
    expect(malformed.status).toBe(404);
  });

  it("the retired venue bump mode routes answer 404 and change no venue row", async () => {
    const before = await suite.db.select().from(settings).orderBy(settings.module);
    const read = await req("/bump-mode", { method: "GET" }, managerCookie);
    expect(read.status).toBe(404);
    const write = await req(
      "/bump-mode",
      { method: "PUT", body: JSON.stringify({ mode: "ticket" }) },
      managerCookie,
    );
    expect(write.status).toBe(404);
    expect(await suite.db.select().from(settings).orderBy(settings.module)).toEqual(before);
  });

  it("a STAFF session is refused on every station/routing route (403 authorization.not_permitted)", async () => {
    const someId = randomUUID();
    // A staff person can log in but holds no `venue.configure`.
    const cases = [
      req("/stations", { method: "GET" }, staffCookie),
      req(
        "/stations",
        { method: "POST", body: JSON.stringify({ name: unique("N") }) },
        staffCookie,
      ),
      req(
        `/stations/${someId}`,
        { method: "PATCH", body: JSON.stringify({ name: unique("Z") }) },
        staffCookie,
      ),
      req(`/stations/${someId}`, { method: "DELETE" }, staffCookie),
      req(`/stations/${someId}/default`, { method: "POST" }, staffCookie),
    ];
    for (const res of await Promise.all(cases)) {
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    }
  });

  it("no session → 401 management_session.required on every station/routing route", async () => {
    const someId = randomUUID();
    const cases = [
      req("/stations", { method: "GET" }, undefined),
      req("/stations", { method: "POST", body: JSON.stringify({ name: "N" }) }, undefined),
      req(
        `/stations/${someId}`,
        { method: "PATCH", body: JSON.stringify({ name: "Z" }) },
        undefined,
      ),
      req(`/stations/${someId}`, { method: "DELETE" }, undefined),
      req(`/stations/${someId}/default`, { method: "POST" }, undefined),
    ];
    for (const res of await Promise.all(cases)) {
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: { code: "management_session.required" } });
    }
  });

  describe("a station's printers save with the station", () => {
    async function addPrinter(active = true): Promise<string> {
      const [row] = await suite.db
        .insert(printers)
        .values({
          name: unique("Ticket printer"),
          transport: "network_tcp",
          host: "10.0.0.20",
          active,
        })
        .returning({ id: printers.id });
      return row!.id;
    }

    async function printersOf(stationId: string): Promise<string[]> {
      const rows = await suite.db
        .select({ printerId: stationPrinterPairs.printerId })
        .from(stationPrinterPairs)
        .where(eq(stationPrinterPairs.stationId, stationId));
      return rows.map((row) => row.printerId).sort();
    }

    async function stationName(id: string): Promise<string | undefined> {
      const [row] = await suite.db
        .select({ name: kitchenStations.name })
        .from(kitchenStations)
        .where(eq(kitchenStations.id, id));
      return row?.name;
    }

    function patch(id: string, body: unknown): Promise<Response> {
      return req(`/stations/${id}`, { method: "PATCH", body: JSON.stringify(body) }, managerCookie);
    }

    it("a PATCH stores a new name and two printers together", async () => {
      const id = await createStation(unique("Grill"));
      const [a, b] = [await addPrinter(), await addPrinter()];
      const name = unique("Grill renamed");
      const res = await patch(id, { name, printerIds: [a, b] });
      expect(res.status).toBe(204);
      expect(await stationName(id)).toBe(name);
      expect(await printersOf(id)).toEqual([a, b].sort());
    });

    it("PATCH writes name, timings and printers together or not at all", async () => {
      const original = unique("Atomic");
      const id = await createStation(original);
      const timing = () => stationMinutes(id);
      const missing = randomUUID();
      const refused = await patch(id, {
        name: unique("Atomic refused"),
        warmAfterMinutes: 3,
        overdueAfterMinutes: 8,
        printerIds: [missing],
      });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: { code: "printer.not_found", params: { id: missing } },
      });
      expect(await stationName(id)).toBe(original);
      expect(await timing()).toEqual({
        warmAfterMinutes: 5,
        overdueAfterMinutes: 10,
        forgottenAfterMinutes: 15,
      });
      expect(await printersOf(id)).toEqual([]);

      const printer = await addPrinter();
      const renamed = unique("Atomic saved");
      const saved = await patch(id, {
        name: renamed,
        warmAfterMinutes: 3,
        overdueAfterMinutes: 8,
        printerIds: [printer],
      });
      expect(saved.status).toBe(204);
      expect(await stationName(id)).toBe(renamed);
      expect(await timing()).toEqual({
        warmAfterMinutes: 3,
        overdueAfterMinutes: 8,
        forgottenAfterMinutes: 15,
      });
      expect(await printersOf(id)).toEqual([printer]);
    });

    it("a PATCH carrying only printerIds is a change: it replaces the station's printers", async () => {
      const id = await createStation(unique("Fryer"));
      const [a, b] = [await addPrinter(), await addPrinter()];
      expect((await patch(id, { printerIds: [a] })).status).toBe(204);
      expect(await printersOf(id)).toEqual([a]);
      expect((await patch(id, { printerIds: [b] })).status).toBe(204);
      expect(await printersOf(id)).toEqual([b]);
      expect((await patch(id, { printerIds: [] })).status).toBe(204);
      expect(await printersOf(id)).toEqual([]);
    });

    it("without hardware.manage, a PATCH with printers is refused and writes nothing, while a name alone saves", async () => {
      const original = unique("Pastry");
      const id = await createStation(original);
      const kept = await addPrinter();
      expect((await patch(id, { printerIds: [kept] })).status).toBe(204);
      const other = await addPrinter();
      printerGate.deny = true;
      try {
        const refused = await patch(id, { name: unique("Pastry refused"), printerIds: [other] });
        expect(refused.status).toBe(403);
        expect(await refused.json()).toMatchObject({
          error: { code: "authorization.not_permitted", params: { permission: "hardware.manage" } },
        });
        expect(await stationName(id)).toBe(original);
        expect(await printersOf(id)).toEqual([kept]);

        const renamed = unique("Pastry renamed");
        expect((await patch(id, { name: renamed })).status).toBe(204);
        expect(await stationName(id)).toBe(renamed);
        expect(await printersOf(id)).toEqual([kept]);
      } finally {
        printerGate.deny = false;
      }
    });

    it("refuses an office printer in the station's printer list", async () => {
      const id = await createStation(unique("Grill"));
      const printerId = await withTransaction(suite.db, insertA4Printer);
      const res = await patch(id, { printerIds: [printerId] });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "printer.not_found", params: { id: printerId } },
      });
      expect(await printersOf(id)).toEqual([]);
    });

    it("a switched-off printer is refused printer.not_found and the old name is kept", async () => {
      const original = unique("Cold");
      const id = await createStation(original);
      const off = await addPrinter(false);
      const res = await patch(id, { name: unique("Cold refused"), printerIds: [off] });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "printer.not_found", params: { id: off } },
      });
      expect(await stationName(id)).toBe(original);
      expect(await printersOf(id)).toEqual([]);
    });

    it("a PATCH containing active refuses both values without changing printer memberships", async () => {
      const id = await createStation(unique("Switched"));
      const [a, b] = [await addPrinter(), await addPrinter()];
      expect((await patch(id, { printerIds: [a] })).status).toBe(204);
      for (const active of [false, true]) {
        const refused = await patch(id, { active, printerIds: [b] });
        expect(refused.status).toBe(400);
        expect(await refused.json()).toMatchObject({
          error: { code: "management.request_invalid", params: { field: "active" } },
        });
        expect(await printersOf(id)).toEqual([a]);
      }
    });

    it("a deleted station cannot be edited when no printers are sent", async () => {
      const original = unique("Retired");
      const id = await createStation(original);
      expect((await req(`/stations/${id}`, { method: "DELETE" }, managerCookie)).status).toBe(200);
      const refused = await patch(id, { name: unique("Retired renamed") });
      expect(refused.status).toBe(404);
      expect(await refused.json()).toMatchObject({
        error: { code: "station.not_found", params: { stationId: id } },
      });
      expect(await stationName(id)).toBe(original);
    });

    it("station deletion removes printers with venue.configure alone", async () => {
      const id = await createStation(unique("Delete printers"));
      const a = await addPrinter();
      expect((await patch(id, { printerIds: [a] })).status).toBe(204);
      printerGate.deny = true;
      try {
        const answer = await req(`/stations/${id}`, { method: "DELETE" }, managerCookie);
        expect(answer.status).toBe(200);
        const [printer] = await suite.db.select().from(printers).where(eq(printers.id, a));
        expect(await answer.json()).toEqual({
          target: { id, name: await stationName(id) },
          refusals: [],
          ends: [],
          removes: [
            { key: "station_printers", count: 1, targets: [{ id: a, name: printer!.name }] },
          ],
        });
        expect(await printersOf(id)).toEqual([]);
      } finally {
        printerGate.deny = false;
      }
    });

    it("refuses a malformed printerIds before any write", async () => {
      const original = unique("Wok");
      const id = await createStation(original);
      const a = await addPrinter();
      for (const printerIds of [null, "x", [1], [a, a]]) {
        const res = await patch(id, { name: unique("Wok refused"), printerIds });
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({
          error: { code: "management.request_invalid", params: { field: "printerIds" } },
        });
      }
      const res = await patch(id, { name: unique("Wok refused"), printerIds: ["not-a-uuid"] });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: "shared.invalid_id" } });
      expect(await stationName(id)).toBe(original);
      expect(await printersOf(id)).toEqual([]);
    });

    it("a POST with printers creates the station with them", async () => {
      const [a, b] = [await addPrinter(), await addPrinter()];
      const res = await addWithoutUpdate({
        name: unique("New"),
        printerIds: [a, b],
        printHeldWork: true,
      });
      expect(res.status).toBe(201);
      const { id } = (await res.json()) as { id: string };
      expect(await printersOf(id)).toEqual([a, b].sort());
    });

    it("a POST with printers is refused without hardware.manage, or with a switched-off printer, and creates no station", async () => {
      const a = await addPrinter();
      const name = unique("Never");
      printerGate.deny = true;
      try {
        const refused = await req(
          "/stations",
          { method: "POST", body: JSON.stringify({ name, printerIds: [a] }) },
          managerCookie,
        );
        expect(refused.status).toBe(403);
        expect(await refused.json()).toMatchObject({
          error: { code: "authorization.not_permitted", params: { permission: "hardware.manage" } },
        });
      } finally {
        printerGate.deny = false;
      }
      const off = await addPrinter(false);
      const notFound = await req(
        "/stations",
        { method: "POST", body: JSON.stringify({ name, printerIds: [a, off] }) },
        managerCookie,
      );
      expect(notFound.status).toBe(400);
      expect(await notFound.json()).toMatchObject({
        error: { code: "printer.not_found", params: { id: off } },
      });
      expect(
        await suite.db
          .select({ id: kitchenStations.id })
          .from(kitchenStations)
          .where(eq(kitchenStations.name, name)),
      ).toEqual([]);
      expect(
        await suite.db
          .select({ id: stationPrinterPairs.stationId })
          .from(stationPrinterPairs)
          .where(eq(stationPrinterPairs.printerId, a)),
      ).toEqual([]);
    });

    it("a POST naming a missing printer is refused printer.not_found and creates no station", async () => {
      const a = await addPrinter();
      const missing = randomUUID();
      const name = unique("Missing");
      const res = await req(
        "/stations",
        { method: "POST", body: JSON.stringify({ name, printerIds: [a, missing] }) },
        managerCookie,
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "printer.not_found", params: { id: missing } },
      });
      expect(
        await suite.db
          .select({ id: kitchenStations.id })
          .from(kitchenStations)
          .where(eq(kitchenStations.name, name)),
      ).toEqual([]);
      expect(
        await suite.db
          .select({ id: stationPrinterPairs.stationId })
          .from(stationPrinterPairs)
          .where(eq(stationPrinterPairs.printerId, a)),
      ).toEqual([]);
    });
  });
});

describe("/management-api/courses + product course + fire-control (KDS-2 config)", () => {
  it("A773 waiter authority: fire-control is retired without changing stored settings", async () => {
    const before = await suite.db.select().from(settings).orderBy(settings.module);
    for (const cookie of [managerCookie, supervisorCookie, staffCookie, undefined]) {
      const read = await req("/fire-control", { method: "GET" }, cookie);
      expect(read.status).toBe(404);
      for (const mode of ["waiter", "kitchen", "expo", "banana", null]) {
        const write = await req(
          "/fire-control",
          { method: "PUT", body: JSON.stringify({ mode }) },
          cookie,
        );
        expect(write.status).toBe(404);
        expect(await suite.db.select().from(settings).orderBy(settings.module)).toEqual(before);
      }
    }
  });

  async function createCourse(
    name: string,
    extra: { displayOrder?: number } = {},
  ): Promise<string> {
    const res = await req(
      "/courses",
      { method: "POST", body: JSON.stringify({ name, ...extra }) },
      managerCookie,
    );
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: string }).id;
  }

  async function listCourses(): Promise<
    { id: string; name: string; displayOrder: number; active: boolean }[]
  > {
    return (await (await req("/courses", { method: "GET" }, managerCookie)).json()) as {
      id: string;
      name: string;
      displayOrder: number;
      active: boolean;
    }[];
  }

  it("POST creates (201 { id }) + GET lists it, active, at its display order (manager)", async () => {
    const name = unique("Starters");
    const id = await createCourse(name, { displayOrder: 3 });
    const found = (await listCourses()).find((c) => c.id === id);
    expect(found).toMatchObject({
      name,
      displayOrder: 3,
      active: true,
      heldUntilFired: false,
      fireAnyTime: true,
      warnMinutes: 10,
      productCount: 0,
    });
  });

  it("saves Hold with no warning and retains the delay when only Fire now is selected", async () => {
    const name = unique("Mains");
    const created = await req(
      "/courses",
      { method: "POST", body: JSON.stringify({ name, heldUntilFired: true, warnMinutes: null }) },
      managerCookie,
    );
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const course = async () => (await listCourses()).find((row) => row.id === id);
    expect(await course()).toMatchObject({ heldUntilFired: true, warnMinutes: null });

    for (const patch of [{ warnMinutes: 17 }, { heldUntilFired: false }]) {
      const response = await req(
        `/courses/${id}`,
        { method: "PATCH", body: JSON.stringify(patch) },
        managerCookie,
      );
      expect(response.status).toBe(204);
    }
    expect(await course()).toMatchObject({ heldUntilFired: false, warnMinutes: 17 });
  });

  it("refuses conflicting timing flags on create and on a partial edit", async () => {
    const id = await createCourse(unique("Any time"));
    const before = await listCourses();
    for (const [url, method, timing] of [
      ["/courses", "POST", { name: unique("Invalid"), heldUntilFired: true, fireAnyTime: true }],
      [`/courses/${id}`, "PATCH", { heldUntilFired: true }],
    ] as const) {
      const response = await req(url, { method, body: JSON.stringify(timing) }, managerCookie);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "fireAnyTime" } },
      });
    }
    expect(await listCourses()).toEqual(before);
  });

  it("refuses non-boolean timing flags and invalid warning minutes on create and edit", async () => {
    const id = await createCourse(unique("Course"));
    const before = await listCourses();
    for (const [field, value] of [
      ["heldUntilFired", null],
      ["fireAnyTime", null],
      ["warnMinutes", "10"],
      ["warnMinutes", -1],
      ["warnMinutes", 1.5],
      ["warnMinutes", 121],
    ]) {
      const body = JSON.stringify({ name: unique("Invalid"), [field as string]: value });
      for (const [url, method] of [
        ["/courses", "POST"],
        [`/courses/${id}`, "PATCH"],
      ] as const) {
        const response = await req(url, { method, body }, managerCookie);
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
          error: { code: "management.request_invalid", params: { field } },
        });
      }
    }
    expect(await listCourses()).toEqual(before);
  });

  it.each([null, [], { en: 3 }, { "not-a-language": "Name" }].map((value) => ({ value })))(
    "rejects malformed customer names $value on a course",
    async ({ value: customerNames }) => {
      const id = await createCourse(unique("Customer course"));
      const answer = await req(
        `/courses/${id}`,
        { method: "PATCH", body: JSON.stringify({ customerNames }) },
        managerCookie,
      );
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "customerNames" } },
      });
    },
  );

  it("refuses a new customer name in a disabled content language", async () => {
    const config = await withTransaction(suite.db, (tx) => readContentLanguages(tx, LOCALE));
    expect(config.languages).not.toContain("fr");
    const id = await createCourse(unique("Customer course"));
    const answer = await req(
      `/courses/${id}`,
      { method: "PATCH", body: JSON.stringify({ customerNames: { fr: "New name" } }) },
      managerCookie,
    );
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({
      error: { code: "content.translation_invalid" },
    });
  });

  it("POST with a duplicate name → 409 course.name_taken", async () => {
    const name = unique("dupcourse");
    await createCourse(name);
    const dup = await req(
      "/courses",
      { method: "POST", body: JSON.stringify({ name }) },
      managerCookie,
    );
    expect(dup.status).toBe(409);
    expect(await dup.json()).toMatchObject({ error: { code: "course.name_taken" } });
  });

  it("POST body-shape faults → 400 management.request_invalid (non-object, missing name)", async () => {
    const nullBody = await req("/courses", { method: "POST", body: "null" }, managerCookie);
    expect(nullBody.status).toBe(400);
    expect(await nullBody.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "name" } },
    });
    const arrayBody = await req("/courses", { method: "POST", body: "[]" }, managerCookie);
    expect(arrayBody.status).toBe(400);
    expect(await arrayBody.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "body" } },
    });
  });

  it("PATCH edits name/displayOrder; a rename collision → 409; empty patch → 204 no-op; unknown/malformed :id → 404", async () => {
    const id = await createCourse(unique("Edit"));
    const patch = await req(
      `/courses/${id}`,
      { method: "PATCH", body: JSON.stringify({ displayOrder: 9 }) },
      managerCookie,
    );
    expect(patch.status).toBe(204);
    // Through the table definition, as in the station twin above.
    const [row] = await suite.db
      .select({ displayOrder: kitchenCourses.displayOrder, active: kitchenCourses.active })
      .from(kitchenCourses)
      .where(eq(kitchenCourses.id, id));
    expect(row).toMatchObject({ displayOrder: 9, active: true });

    const taken = unique("Taken");
    await createCourse(taken);
    const active = await createCourse(unique("Active"));
    const collide = await req(
      `/courses/${active}`,
      { method: "PATCH", body: JSON.stringify({ name: taken }) },
      managerCookie,
    );
    expect(collide.status).toBe(409);
    expect(await collide.json()).toMatchObject({ error: { code: "course.name_taken" } });

    const empty = await req(`/courses/${active}`, { method: "PATCH", body: "{}" }, managerCookie);
    expect(empty.status).toBe(204);

    const arrayBody = await req(
      `/courses/${active}`,
      { method: "PATCH", body: "[]" },
      managerCookie,
    );
    expect(arrayBody.status).toBe(400);
    expect(await arrayBody.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "body" } },
    });

    const unknown = await req(
      `/courses/${randomUUID()}`,
      { method: "PATCH", body: JSON.stringify({ name: unique("Y") }) },
      managerCookie,
    );
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { code: "course.not_found" } });
    const malformed = await req(
      "/courses/not-a-uuid",
      { method: "PATCH", body: JSON.stringify({ name: unique("Z") }) },
      managerCookie,
    );
    expect(malformed.status).toBe(404);
    expect(await malformed.json()).toMatchObject({ error: { code: "course.not_found" } });
  });

  it("PATCH refuses a non-string name or a non-boolean active, leaving the course as it was", async () => {
    const name = unique("Screened");
    const id = await createCourse(name);
    for (const [body, field] of [
      [{ name: 5 }, "name"],
      [{ active: "no" }, "active"],
    ] as const) {
      const res = await req(
        `/courses/${id}`,
        { method: "PATCH", body: JSON.stringify(body) },
        managerCookie,
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
    }
    const [row] = await suite.db
      .select({ name: kitchenCourses.name, active: kitchenCourses.active })
      .from(kitchenCourses)
      .where(eq(kitchenCourses.id, id));
    expect(row).toEqual({ name, active: true });
  });

  it("DELETE deletes a course nothing refers to; unknown/malformed :id → 404", async () => {
    const id = await createCourse(unique("Del"));
    expect((await listCourses()).find((c) => c.id === id)).toBeDefined();
    const del = await req(`/courses/${id}`, { method: "DELETE" }, managerCookie);
    expect(del.status).toBe(200);
    expect((await listCourses()).find((c) => c.id === id)).toBeUndefined();
    expect(await suite.db.select().from(kitchenCourses).where(eq(kitchenCourses.id, id))).toEqual(
      [],
    );

    const unknown = await req(`/courses/${randomUUID()}`, { method: "DELETE" }, managerCookie);
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { code: "course.not_found" } });
    const malformed = await req("/courses/not-a-uuid", { method: "DELETE" }, managerCookie);
    expect(malformed.status).toBe(404);
  });

  it("DELETE clears product defaults, hides the retained course and refuses repeats or reactivation", async () => {
    const used = await createCourse(unique("Used"));
    const unused = await createCourse(unique("Unused"));
    const productId = await withTransaction(suite.db, async (tx) => {
      const category = await createCategory(tx, { name: unique("Cat") });
      const product = await createProduct(tx, {
        categoryId: category.id,
        name: unique("Prod"),
        pricingUnit: "each",
        unitPrice: "1.50",
      });
      return product.id;
    });
    const put = await req(
      `/products/${productId}/course`,
      { method: "PUT", body: JSON.stringify({ courseId: used }) },
      managerCookie,
    );
    expect(put.status).toBe(204);
    expect((await listCourses()).every((c) => !("inUse" in c))).toBe(true);
    const listed = (await (
      await req("/courses?includeDisabled=true", { method: "GET" }, managerCookie)
    ).json()) as {
      id: string;
      inUse: boolean;
    }[];
    expect(listed.find((c) => c.id === used)).toMatchObject({ active: true, productCount: 1 });
    expect(listed.find((c) => c.id === unused)).toMatchObject({ active: true, productCount: 0 });
    expect(listed.every((c) => !("inUse" in c))).toBe(true);

    const deleted = await req(`/courses/${used}`, { method: "DELETE" }, managerCookie);
    expect(deleted.status).toBe(200);
    const [recorded] = await suite.db
      .select()
      .from(kitchenCourses)
      .where(eq(kitchenCourses.id, used));
    expect(await deleted.json()).toEqual({
      target: { id: used, name: recorded!.name },
      refusals: [],
      ends: [],
      removes: [{ key: "course_products", count: 1, targets: [] }],
    });
    expect(recorded!.active).toBe(false);
    expect(
      (await suite.db.select().from(products).where(eq(products.id, productId)))[0]!.courseId,
    ).toBeNull();
    expect((await listCourses()).find((c) => c.id === used)).toBeUndefined();
    const all = (await (
      await req("/courses?includeDisabled=true", { method: "GET" }, managerCookie)
    ).json()) as { id: string; active: boolean; inUse: boolean }[];
    expect(all.find((c) => c.id === used)).toBeUndefined();
    expect(all.find((c) => c.id === unused)).toMatchObject({ active: true });
    const repeat = await req(`/courses/${used}`, { method: "DELETE" }, managerCookie);
    expect(repeat.status).toBe(404);
    expect(await repeat.json()).toMatchObject({
      error: { code: "course.not_found", params: { courseId: used } },
    });

    const enable = await req(
      `/courses/${used}`,
      { method: "PATCH", body: JSON.stringify({ active: true }) },
      managerCookie,
    );
    expect(enable.status).toBe(400);
    expect(await enable.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "active" } },
    });
    expect((await listCourses()).find((c) => c.id === used)).toBeUndefined();
  });

  it("DELETE rejects legacy disable query presence, changing nothing", async () => {
    const id = await createCourse(unique("Kept"));
    const row = () =>
      suite.db
        .select({ active: kitchenCourses.active })
        .from(kitchenCourses)
        .where(eq(kitchenCourses.id, id));
    const refused = await req(`/courses/${id}?disable=1`, { method: "DELETE" }, managerCookie);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "disable" } },
    });
    expect(await row()).toEqual([{ active: true }]);
    const res = await req(`/courses/${id}?disable=true`, { method: "DELETE" }, managerCookie);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "disable" } },
    });
    expect(await row()).toEqual([{ active: true }]);
  });

  it("PUT /courses/:id/position moves a course and answers the venue's active courses renumbered", async () => {
    const id = await createCourse(unique("Moved"), { displayOrder: 1_000_000 });
    const res = await req(
      `/courses/${id}/position`,
      { method: "PUT", body: JSON.stringify({ to: 0 }) },
      managerCookie,
    );
    expect(res.status).toBe(200);
    const moved = (await res.json()) as { id: string; displayOrder: number }[];
    expect(moved[0]!.id).toBe(id);
    expect(moved.map((c) => c.displayOrder)).toEqual(moved.map((_, index) => index));
    const withDisabled = (await (
      await req("/courses?includeDisabled=true", { method: "GET" }, managerCookie)
    ).json()) as { active: boolean; inUse: boolean }[];
    expect(moved).toEqual(withDisabled.filter((c) => c.active));
    expect(moved.every((c) => !("inUse" in c))).toBe(true);
  });

  it("PUT /courses/:id/position refuses a `to` that is not a non-negative integer, or a non-object body, leaving the order as it was", async () => {
    const id = await createCourse(unique("Unmoved"));
    const before = await listCourses();
    for (const [body, field] of [
      [JSON.stringify({ to: -1 }), "to"],
      [JSON.stringify({ to: 1.5 }), "to"],
      [JSON.stringify({ to: "1" }), "to"],
      [JSON.stringify({}), "to"],
      ["null", "to"],
      ["[]", "body"],
      ["5", "body"],
    ] as const) {
      const res = await req(`/courses/${id}/position`, { method: "PUT", body }, managerCookie);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
    }
    expect(await listCourses()).toEqual(before);
  });

  it("PUT /courses/:id/position on an unknown, retired or malformed :id → 404 course.not_found", async () => {
    const retired = await createCourse(unique("Retired"));
    await req(`/courses/${retired}`, { method: "DELETE" }, managerCookie);
    for (const id of [randomUUID(), retired, "not-a-uuid"]) {
      const res = await req(
        `/courses/${id}/position`,
        { method: "PUT", body: JSON.stringify({ to: 0 }) },
        managerCookie,
      );
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({
        error: { code: "course.not_found", params: { courseId: id } },
      });
    }
  });

  it("PUT /products/:id/course sets + clears the product's default course; bad body → 400; a bad/retired course → 400; a malformed product → 404 product.not_found", async () => {
    const courseId = await createCourse(unique("Course"));
    const { productId } = await withTransaction(suite.db, async (tx) => {
      const category = await createCategory(tx, {
        name: unique("Cat"),
      });
      const product = await createProduct(tx, {
        categoryId: category.id,
        name: unique("Prod"),
        pricingUnit: "each",
        unitPrice: "1.50",
      });
      return { productId: product.id };
    });

    const courseOf = async (id: string): Promise<string | null> => {
      const r = await suite.db.execute<{ course_id: string | null }>(
        sql`select course_id from products where id = ${id}`,
      );
      return r.rows[0]!.course_id;
    };
    const put = (body: unknown, id = productId) =>
      req(`/products/${id}/course`, { method: "PUT", body: JSON.stringify(body) }, managerCookie);

    expect((await put({ courseId })).status).toBe(204);
    expect(await courseOf(productId)).toBe(courseId);
    expect((await put({ courseId: null })).status).toBe(204);
    expect(await courseOf(productId)).toBeNull();
    const badType = await put({ courseId: 5 });
    expect(badType.status).toBe(400);
    expect(await badType.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "courseId" } },
    });
    const badCourse = await put({ courseId: "not-a-uuid" });
    expect(badCourse.status).toBe(400);
    expect(await badCourse.json()).toMatchObject({
      error: { code: "course.not_found", params: { courseId: "not-a-uuid" } },
    });
    const missingId = randomUUID();
    const missingCourse = await put({ courseId: missingId });
    expect(missingCourse.status).toBe(400);
    expect(await missingCourse.json()).toMatchObject({
      error: { code: "course.not_found", params: { courseId: missingId } },
    });
    const retiredId = await createCourse(unique("Retired"));
    await suite.db
      .update(kitchenCourses)
      .set({ active: false })
      .where(eq(kitchenCourses.id, retiredId));
    const retiredCourse = await put({ courseId: retiredId });
    expect(retiredCourse.status).toBe(400);
    expect(await retiredCourse.json()).toMatchObject({
      error: { code: "course.not_found", params: { courseId: retiredId } },
    });
    const malformed = await put({ courseId }, "not-a-uuid");
    expect(malformed.status).toBe(404);
    expect(await malformed.json()).toMatchObject({
      error: { code: "product.not_found", params: { productId: "not-a-uuid" } },
    });
  });

  it("PUT /products/:id/course on an unknown or a variant's :id → 404 product.not_found", async () => {
    const courseId = await createCourse(unique("Course"));
    const { variantId } = await withTransaction(suite.db, async (tx) => {
      const product = await createProduct(tx, {
        categoryId: null,
        name: unique("Prod"),
        pricingUnit: "each",
        unitPrice: "1.50",
      });
      const [variant] = await tx
        .insert(products)
        .values({ parentId: product.id, name: unique("Variant") })
        .returning({ id: products.id });
      return { variantId: variant!.id };
    });
    const put = (id: string, body: unknown) =>
      req(`/products/${id}/course`, { method: "PUT", body: JSON.stringify(body) }, managerCookie);
    for (const id of [randomUUID(), variantId]) {
      const res = await put(id, { courseId });
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({
        error: { code: "product.not_found", params: { productId: id } },
      });
    }
  });

  it("PUT /products/:id/course refuses an archived product with 409 product.deleted and retains its course", async () => {
    const courseId = await createCourse(unique("Archive course"));
    const productId = await withTransaction(suite.db, async (tx) => {
      const product = await createProduct(tx, {
        categoryId: null,
        name: unique("Archived dish"),
        pricingUnit: "each",
        unitPrice: "1.50",
      });
      await tx.update(products).set({ active: false, courseId }).where(eq(products.id, product.id));
      return product.id;
    });
    for (const next of [null, randomUUID()]) {
      const response = await req(
        `/products/${productId}/course`,
        {
          method: "PUT",
          body: JSON.stringify({ courseId: next }),
        },
        managerCookie,
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: { code: "product.deleted", params: { productId } },
      });
      expect(
        await suite.db
          .select({ courseId: products.courseId })
          .from(products)
          .where(eq(products.id, productId)),
      ).toEqual([{ courseId }]);
    }
  });

  it("PUT /products/:id/course names the product before the course", async () => {
    const unknown = randomUUID();
    for (const [id, courseId] of [
      ["not-a-uuid", "not-a-uuid"],
      [unknown, randomUUID()],
    ] as const) {
      const res = await req(
        `/products/${id}/course`,
        { method: "PUT", body: JSON.stringify({ courseId }) },
        managerCookie,
      );
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({
        error: { code: "product.not_found", params: { productId: id } },
      });
    }
  });

  it("a STAFF session is refused on every retained course/product-course route (403 authorization.not_permitted)", async () => {
    const someId = randomUUID();
    // A staff person can log in but holds no `venue.configure`.
    const cases = [
      req("/courses", { method: "GET" }, staffCookie),
      req("/courses", { method: "POST", body: JSON.stringify({ name: unique("N") }) }, staffCookie),
      req(
        `/courses/${someId}`,
        { method: "PATCH", body: JSON.stringify({ name: unique("Z") }) },
        staffCookie,
      ),
      req(`/courses/${someId}`, { method: "DELETE" }, staffCookie),
      req(
        `/courses/${someId}/position`,
        { method: "PUT", body: JSON.stringify({ to: 0 }) },
        staffCookie,
      ),
      req(
        `/products/${someId}/course`,
        { method: "PUT", body: JSON.stringify({ courseId: null }) },
        staffCookie,
      ),
    ];
    for (const res of await Promise.all(cases)) {
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    }
  });

  it("no session → 401 management_session.required on every retained course/product-course route", async () => {
    const someId = randomUUID();
    const cases = [
      req("/courses", { method: "GET" }, undefined),
      req("/courses", { method: "POST", body: JSON.stringify({ name: "N" }) }, undefined),
      req(
        `/courses/${someId}`,
        { method: "PATCH", body: JSON.stringify({ name: "Z" }) },
        undefined,
      ),
      req(`/courses/${someId}`, { method: "DELETE" }, undefined),
      req(
        `/courses/${someId}/position`,
        { method: "PUT", body: JSON.stringify({ to: 0 }) },
        undefined,
      ),
      req(
        `/products/${someId}/course`,
        { method: "PUT", body: JSON.stringify({ courseId: null }) },
        undefined,
      ),
    ];
    for (const res of await Promise.all(cases)) {
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: { code: "management_session.required" } });
    }
  });
});

describe("no longer serves the venue's late flags", () => {
  it("answers 404 to a manager's read and write of /kitchen-timing-defaults", async () => {
    const body = { warmAfterMinutes: 3, overdueAfterMinutes: 8, forgottenAfterMinutes: 12 };
    const read = await req("/kitchen-timing-defaults", { method: "GET" }, managerCookie);
    expect(read.status).toBe(404);
    const write = await req(
      "/kitchen-timing-defaults",
      { method: "PUT", body: JSON.stringify(body) },
      managerCookie,
    );
    expect(write.status).toBe(404);
  });
});

it("a zone rename reuses a deleted name and retains the deleted row", async () => {
  const name = unique("Deleted terrace");
  const target = (await (
    await req(
      "/venue-service/zones",
      { method: "POST", body: JSON.stringify({ name }) },
      managerCookie,
    )
  ).json()) as { id: string };
  const source = (await (
    await req(
      "/venue-service/zones",
      { method: "POST", body: JSON.stringify({ name: unique("Dining") }) },
      managerCookie,
    )
  ).json()) as { id: string };
  expect((await req(`/zones/${target.id}`, { method: "DELETE" }, managerCookie)).status).toBe(200);
  expect(
    (
      await req(
        `/zones/${source.id}`,
        { method: "PATCH", body: JSON.stringify({ name }) },
        managerCookie,
      )
    ).status,
  ).toBe(204);
  expect(source.id).not.toBe(target.id);
  const rows = (await (
    await req("/zones?includeInactive=true", { method: "GET" }, managerCookie)
  ).json()) as { id: string; name: string; active: boolean }[];
  expect(rows).toContainEqual(expect.objectContaining({ id: source.id, name, active: true }));
  expect(rows).not.toContainEqual(expect.objectContaining({ id: target.id }));
  expect(
    await suite.db
      .select({ name: floorZones.name, active: floorZones.active })
      .from(floorZones)
      .where(eq(floorZones.id, target.id)),
  ).toEqual([{ name, active: false }]);
});

it("refuses a deleted zone rename and retains its original name", async () => {
  const original = unique("Deleted garden");
  const created = await req(
    "/venue-service/zones",
    { method: "POST", body: JSON.stringify({ name: original }) },
    managerCookie,
  );
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await req(`/zones/${id}`, { method: "DELETE" }, managerCookie)).status).toBe(200);
  const response = await req(
    `/zones/${id}`,
    { method: "PATCH", body: JSON.stringify({ name: "Changed" }) },
    managerCookie,
  );
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({
    error: { code: "zone.not_found", params: { zoneId: id } },
  });
  const rows = (await (
    await req("/zones?includeInactive=true", { method: "GET" }, managerCookie)
  ).json()) as { id: string }[];
  expect(rows.find((row) => row.id === id)).toBeUndefined();
  expect(
    await suite.db
      .select({ name: floorZones.name, active: floorZones.active })
      .from(floorZones)
      .where(eq(floorZones.id, id)),
  ).toEqual([{ name: original, active: false }]);
});

describe("floor plans", () => {
  let types: { id: string }[] = [];
  beforeAll(async () => {
    types = (await (
      await req(`/departments/${testDepartmentId}/table-types`, { method: "GET" }, managerCookie)
    ).json()) as { id: string }[];
  });
  const PLACE = { x: 0, y: 0, width: 8, height: 8, shape: "rect", rotation: 0 };
  const entry = (key: string, label: string) => ({
    key,
    label,
    typeId: types[1]?.id,
    fixed: false,
    placement: PLACE,
    partKeys: [] as string[],
  });
  const layoutAt = (zoneId: string) => withTransaction(suite.db, (tx) => defaultLayout(tx, zoneId));
  const planPath = async (zoneId: string) =>
    `/floor-plan-sets/${(await layoutAt(zoneId)).setId}/zones/${zoneId}/floor-plan`;
  const put = async (zoneId: string, body: unknown, cookie: string | undefined = managerCookie) =>
    req(await planPath(zoneId), { method: "PUT", body: JSON.stringify(body) }, cookie);
  const get = async (zoneId: string, cookie: string | undefined = managerCookie) =>
    req(await planPath(zoneId), { method: "GET" }, cookie);

  it("accepts a save whose master entry carries another table's liveTableId, and ignores it", async () => {
    const zoneId = await createZone(unique("IgnoreLiveId"));
    const label = unique("Master");
    const first = await put(zoneId, { revision: 0, tables: [entry("a", label)] });
    const { ids } = (await first.json()) as { ids: Record<string, string> };
    const { id: otherId } = await withTransaction(suite.db, (tx) =>
      createTable(tx, { label: unique("Unrelated"), zoneId }),
    );
    const read = (await (await get(zoneId)).json()) as { tables: { liveTableId: string }[] };
    const response = await put(zoneId, {
      revision: 1,
      tables: [{ ...entry("a", label), id: ids.a, liveTableId: otherId }],
    });
    expect(response.status).toBe(200);
    const after = (await (await get(zoneId)).json()) as {
      tables: { id: string; liveTableId: string }[];
    };
    expect(after.tables).toEqual([
      expect.objectContaining({ id: ids.a, liveTableId: read.tables[0]!.liveTableId }),
    ]);
    const malformed = await put(zoneId, {
      revision: 2,
      tables: [{ ...entry("a", label), id: ids.a, liveTableId: 7 }],
    });
    expect(malformed.status).toBe(200);
  });

  it("reads a zone with no plan as an empty first draft", async () => {
    const zoneId = await createZone(unique("PlanFirst"));
    const res = await get(zoneId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      zoneId,
      setId: (await layoutAt(zoneId)).setId,
      setName: "Standard",
      departmentId: testDepartmentId,
      tableTypes: types.map(({ id }) => expect.objectContaining({ id })),
      revision: 0,
      savedAt: null,
      tables: [],
    });
  });

  it("the zones list leaves out an inactive zone and says nothing about placed tables", async () => {
    const placed = await createZone(unique("HasPlacedOn"));
    const inactive = await createZone(unique("HasPlacedGone"));
    expect(
      (
        await put(placed, {
          revision: 0,
          tables: [{ ...entry("a", unique("O")), placement: null }, entry("b", unique("P"))],
        })
      ).status,
    ).toBe(200);
    expect((await put(inactive, { revision: 0, tables: [entry("a", unique("G"))] })).status).toBe(
      200,
    );
    await suite.db.update(floorZones).set({ active: false }).where(eq(floorZones.id, inactive));

    const response = await req("/zones", { method: "GET" }, managerCookie);
    expect(response.status).toBe(200);
    const zones = (await response.json()) as Record<string, unknown>[];
    expect(zones.find((zone) => zone.id === placed)).not.toHaveProperty("hasPlacedTables");
    expect(zones.find((zone) => zone.id === inactive)).toBeUndefined();
  });

  it("saves a plan and reads it back; a save from an older copy is refused", async () => {
    const zoneId = await createZone(unique("PlanSave"));
    const label = unique("P");
    const saved = await put(zoneId, { revision: 0, tables: [entry("a", label)] });
    expect(saved.status).toBe(200);
    const { revision, ids } = (await saved.json()) as {
      revision: number;
      ids: Record<string, string>;
    };
    expect(revision).toBe(1);
    const read = (await (await get(zoneId)).json()) as {
      revision: number;
      tables: { id: string; label: string; seats: number; placement: unknown }[];
    };
    expect(read.revision).toBe(1);
    expect(read.tables).toEqual([
      expect.objectContaining({ id: ids.a, label, seats: 4, fixed: false, placement: PLACE }),
    ]);

    const stale = await put(zoneId, { revision: 0, tables: [] });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      error: { code: "floor_plan.out_of_date", params: { zoneId, revision: 1 } },
    });
  });

  it("reads a table's kept size over HTTP", async () => {
    const zoneId = await createZone(unique("PlanKept"));
    const label = unique("K");
    const placed = { ...entry("a", label), placement: { ...PLACE, width: 2, height: 3 } };
    const first = await put(zoneId, { revision: 0, tables: [placed] });
    const { ids } = (await first.json()) as { ids: Record<string, string> };
    const off = await put(zoneId, {
      revision: 1,
      tables: [{ ...placed, id: ids.a, placement: null }],
    });
    expect(off.status).toBe(200);
    const read = (await (await get(zoneId)).json()) as { tables: unknown[] };
    expect(read.tables).toEqual([
      expect.objectContaining({ id: ids.a, placement: null, keptSize: { width: 2, height: 3 } }),
    ]);
  });

  it("accepts back a plan exactly as read, each table given a key", async () => {
    const zoneId = await createZone(unique("PlanRoundTrip"));
    expect((await put(zoneId, { revision: 0, tables: [entry("a", unique("R"))] })).status).toBe(
      200,
    );
    const read = (await (await get(zoneId)).json()) as {
      revision: number;
      tables: { id: string | null; liveTableId: string | null }[];
    };
    expect(read.tables.map((t) => [t.id === null, t.liveTableId !== null])).toEqual([
      [false, true],
    ]);
    const body = {
      ...read,
      tables: read.tables.map((t, i) => ({ ...t, key: `k${i}`, partKeys: [] })),
    };
    const res = await put(zoneId, body);
    expect(res.status).toBe(200);
    const after = (await (await get(zoneId)).json()) as {
      tables: { id: string | null; liveTableId: string | null; label: string }[];
    };
    expect(after.tables.every((t) => t.id !== null)).toBe(true);
  });

  it("a save that still sends joins is accepted and saves none", async () => {
    const zoneId = await createZone(unique("OldTab"));
    const res = await put(zoneId, {
      revision: 0,
      tables: [entry("a", unique("Old")), entry("b", unique("Tab"))],
      joins: [{ seats: 6, tableKeys: ["a", "b"] }],
    });
    expect(res.status).toBe(200);
    const read = (await (await get(zoneId)).json()) as Record<string, unknown>;
    expect(Object.keys(read).sort()).toEqual([
      "departmentId",
      "revision",
      "savedAt",
      "setId",
      "setName",
      "tableTypes",
      "tables",
      "zoneId",
    ]);
  });

  it("refuses a rotation off the 15-degree steps", async () => {
    const zoneId = await createZone(unique("PlanRotate"));
    const res = await put(zoneId, {
      revision: 0,
      tables: [{ ...entry("a", unique("T")), placement: { ...PLACE, rotation: 10 } }],
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "floor_plan.invalid", params: { field: "tables.0.placement.rotation" } },
    });
  });

  it.each([
    ["body", []],
    ["revision", { revision: "1", tables: [] }],
    ["tables", { revision: 0, tables: {} }],
    ["tables.0", { revision: 0, tables: [null] }],
    ["tables.0.key", { revision: 0, tables: [{ ...entry("a", "L"), key: 1 }] }],
    ["tables.0.label", { revision: 0, tables: [{ ...entry("a", "L"), label: 1 }] }],
    ["tables.0.fixed", { revision: 0, tables: [{ ...entry("a", "L"), fixed: "no" }] }],
    ["tables.0.id", { revision: 0, tables: [{ ...entry("a", "L"), id: 7 }] }],
    ["tables.0.placement", { revision: 0, tables: [{ ...entry("a", "L"), placement: undefined }] }],
    ["tables.0.shortName", { revision: 0, tables: [{ ...entry("a", "L"), shortName: 5 }] }],
  ])("refuses a malformed %s as management.request_invalid", async (field, body) => {
    const zoneId = await createZone(unique("PlanShape"));
    const res = await put(zoneId, body);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field } },
    });
  });

  it("saves the short name a table entry carries, and keeps it when a later save sends null", async () => {
    const zoneId = await createZone(unique("PlanShort"));
    const shortName = `S${randomUUID().slice(0, 4)}`;
    const label = unique("Window");
    const first = await put(zoneId, {
      revision: 0,
      tables: [{ ...entry("a", label), shortName }],
    });
    expect(first.status).toBe(200);
    const readShort = async () =>
      ((await (await get(zoneId)).json()) as { tables: { id: string; shortName: string | null }[] })
        .tables;
    const [saved] = await readShort();
    expect(saved!.shortName).toBe(shortName);

    const second = await put(zoneId, {
      revision: 1,
      tables: [{ ...entry("a", label), id: saved!.id, shortName: null }],
    });
    expect(second.status).toBe(200);
    expect((await readShort()).map((t) => t.shortName)).toEqual([shortName]);
  });

  it("saves and reads Long table's parts over HTTP", async () => {
    const zoneId = await createZone(unique("PlanJoined"));
    const part = (key: string, label: string, seats: number) => ({
      ...entry(key, unique(label)),
      typeId: types[seats / 2 - 1]!.id,
      placement: null,
      partKeys: [],
    });
    const res = await put(zoneId, {
      revision: 0,
      tables: [
        part("c3", "Counter 3", 2),
        part("c4", "Counter 4", 6),
        part("c5", "Counter 5", 4),
        {
          ...entry("long", unique("Long table")),
          typeId: undefined,
          seats: 10,
          partKeys: ["c3", "c4", "c5"],
        },
      ],
    });
    expect(res.status).toBe(200);
    const { ids } = (await res.json()) as { ids: Record<string, string> };
    const read = (await (await get(zoneId)).json()) as {
      tables: { id: string; partIds: string[] }[];
    };
    const partIds = Object.fromEntries(read.tables.map((t) => [t.id, t.partIds]));
    expect(partIds).toEqual({
      [ids.c3!]: [],
      [ids.c4!]: [],
      [ids.c5!]: [],
      [ids.long!]: [ids.c3, ids.c4, ids.c5],
    });
  });

  it.each([
    ["a name", "c3"],
    ["a number in the list", [3]],
    ["null", null],
  ])("refuses partKeys that is %s", async (_, partKeys) => {
    const zoneId = await createZone(unique("PlanParts"));
    const res = await put(zoneId, {
      revision: 0,
      tables: [{ ...entry("a", unique("L")), partKeys }],
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "tables.0.partKeys" } },
    });
  });

  it("refuses a save without partKeys, and saves nothing", async () => {
    const zoneId = await createZone(unique("PlanNoParts"));
    const withoutParts = { key: "a", label: unique("L"), seats: 4, fixed: false, placement: PLACE };
    const res = await put(zoneId, { revision: 0, tables: [withoutParts] });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "tables.0.partKeys" } },
    });
    expect(await (await get(zoneId)).json()).toEqual({
      zoneId,
      setId: (await layoutAt(zoneId)).setId,
      setName: "Standard",
      departmentId: testDepartmentId,
      tableTypes: types.map(({ id }) => expect.objectContaining({ id })),
      revision: 0,
      savedAt: null,
      tables: [],
    });
  });

  it("refuses to remove a table a module still needs, and saves nothing", async () => {
    const zoneId = await createZone(unique("PlanBooked"));
    await put(zoneId, { revision: 0, tables: [entry("a", unique("B"))] });
    const read = (await (await get(zoneId)).json()) as {
      tables: { liveTableId: string }[];
    };
    const liveId = read.tables[0]!.liveTableId;
    bookedTables.add(liveId);
    try {
      const res = await put(zoneId, { revision: 1, tables: [] });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({
        error: { code: "table.booked", params: { tableId: liveId } },
      });
    } finally {
      bookedTables.delete(liveId);
    }
    expect(((await (await get(zoneId)).json()) as { revision: number }).revision).toBe(1);
  });

  it("refuses staff (403) and no session (401), on read and save", async () => {
    const zoneId = await createZone(unique("PlanAuth"));
    const body = { revision: 0, tables: [] };
    for (const [cookie, status] of [
      [staffCookie, 403],
      ["", 401],
    ] as const) {
      expect((await get(zoneId, cookie)).status).toBe(status);
      expect((await put(zoneId, body, cookie)).status).toBe(status);
    }
    expect(((await (await get(zoneId)).json()) as { revision: number }).revision).toBe(0);
  });

  it.each([randomUUID(), "not-a-uuid"])("answers an unknown zone %s with 404", async (zoneId) => {
    const { setId } = await layoutAt(await createZone(unique("PlanKnown")));
    const path = `/floor-plan-sets/${setId}/zones/${zoneId}/floor-plan`;
    const body = JSON.stringify({ revision: 0, tables: [] });
    for (const res of [
      await req(path, { method: "GET" }, managerCookie),
      await req(path, { method: "PUT", body }, managerCookie),
    ]) {
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: { code: "zone.not_found" } });
    }
  });
});

describe("retired table writes", () => {
  it.each([
    ["POST", "/tables"],
    ["PATCH", "/tables/:id"],
    ["DELETE", "/tables/:id"],
    ["PUT", "/tables/:id/placement"],
    ["DELETE", "/tables/:id/placement"],
  ])("answers %s %s 404 for a manager and leaves tables unchanged", async (method, path) => {
    const zoneId = await createZone(unique("Retired"));
    const label = unique("Retired table");
    const { id } = await withTransaction(suite.db, (tx) => createTable(tx, { label, zoneId }));
    const rows = () =>
      suite.db.all(sql`
      select * from dining_tables order by id`);
    const before = rows();
    const response = await req(
      path.replace(":id", id),
      {
        method,
        body: JSON.stringify({
          label: `${label} changed`,
          zoneId,
          capacity: 9,
          posX: 500,
          posY: 250,
          shape: "square",
          rotation: 15,
        }),
      },
      managerCookie,
    );
    expect(response.status).toBe(404);
    expect(rows()).toEqual(before);
  });
});
