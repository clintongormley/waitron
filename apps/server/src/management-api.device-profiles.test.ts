import { testTradingAdmission } from "./testing/trading-admission.js";
import type { TradingAdmission } from "./trading-admission.js";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { cardReaders } from "@waitron/payments";
import { roles, staffRoles } from "@waitron/db";
import { removeBuiltInPermissionForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { deviceProfiles, floorZones, devices, printers, withTransaction } from "@waitron/db";
import { createMenu } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  readPrinterHoldsForTest,
  holdPrinterForTest,
  seedDevice,
  seedDeviceProfiles,
  seedZone,
} from "@waitron/db/testing/seed.js";
import { hashPassword, hashPin } from "@waitron/identity";
import { provisionTestVenue } from "./testing/provision-test-venue.js";
import { createDepartment, createServiceZone } from "@waitron/venue-service";
import type { Logger } from "./logger.js";
import { mountManagementApi } from "./management-api.js";
import { VENUE_SERVICE } from "./modules.js";
import { TOTP_KEY_RING } from "./testing/authenticator.js";
import { createStation } from "./kitchen.js";
import { deletePagePrinter } from "./page-printers.js";
import { deletePrinter } from "./printer-delete.js";

import { nodeId as brandNodeId } from "@waitron/shared";
import type { TradingContext } from "./trading-context.js";

/**
 * The device-profile CRUD routes end to end, over HTTP, with the manager and staff sessions a real
 * sign-in mints.
 */
const LOCALE = "es-ES";
const PASSWORD = "correct horse";
const MANAGER_EMAIL = "manager@x.com";
const STAFF_EMAIL = "clerk@x.com";

async function visibleJobs(): Promise<string[]> {
  return suite.db
    .all<{ id: string }>(sql`select id from staff_roles where hidden_at is null order by name`)
    .map((row) => row.id);
}

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
});

const noopLog: Logger = () => {};

let nifCounter = 0;
function nextNif(): string {
  nifCounter += 1;
  return `${String(75_000_000 + nifCounter).padStart(8, "0")}K`;
}

/** Profile names are unique and the database is not reset between tests. */
function uniqueName(base: string): string {
  return `${base}-${randomUUID().slice(0, 8)}`;
}

/** The venue the station and watcher list routes are scoped to, as boot threads it. */
let venueCfg: TradingContext;

/** The provisioned counter's department and zone: a profile that is not a kitchen display must
 * name a department to be saved. */
let ordering: { departmentId: string; startingZoneId: string };

async function setupVenue(): Promise<void> {
  const venue = await provisionTestVenue(suite.db, {
    taxId: nextNif(),
    admin: {
      pinHash: hashPin("1234"),
      passwordHash: hashPassword("dashPass123"),
    },
  });
  venueCfg = {
    nodeId: brandNodeId(venue.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
  const [counter] = await suite.db
    .select({ departmentId: floorZones.departmentId, zoneId: floorZones.id })
    .from(floorZones);
  ordering = { departmentId: counter!.departmentId, startingZoneId: counter!.zoneId };

  // Through the table definition: `persons.id` and `persons.created_at` are `$defaultFn`
  // generators, which a raw SQL insert never reaches.
  await withTransaction(suite.db, async (tx) => {
    for (const [displayName, email, role] of [
      ["The Manager", MANAGER_EMAIL, "manager"],
      ["The Clerk", STAFF_EMAIL, "staff"],
    ] as const) {
      await seedPersons(tx, {
        displayName,
        email,
        pinHash: hashPin("1234"),
        passwordHash: hashPassword(PASSWORD),
        role,
      });
    }
  });
}

let taxpayer: Promise<void> | undefined;

/** Each describe that needs the venue waits for the one setup, so it also runs on its own. */
function setupVenueOnce(): Promise<void> {
  return (taxpayer ??= setupVenue());
}

function mountApp(admission?: TradingAdmission): Hono {
  const app = new Hono();
  mountManagementApi(
    app,
    {
      db: suite.db,
      cfg: { nodeId: venueCfg.nodeId },
      admission,
      venueCfg,
      secureCookies: false,
      rpId: "localhost",
      origin: "http://localhost",
      credentialKeyRing: TOTP_KEY_RING,
    },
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

const JSON_HEADERS = { "content-type": "application/json" };

type ProfileRow = {
  id: string;
  name: string;
  formFactor: string;
  capabilities: string[];
  inactivityTimeoutSeconds: number | null;
  receiptPrinterIds: string[];
  paymentSlipPrinterIds: string[];
  cashDrawerPrinterIds: string[];
  receiptPrinterDefaultId: string | null;
  paymentSlipPrinterDefaultId: string | null;
  cashDrawerPrinterDefaultId: string | null;
  invoicePrinterIds: string[];
  invoicePrinterDefaultId: string | null;
};

describe("Management API — device-profile CRUD (Task 4)", () => {
  let managerCookie: string;

  beforeAll(async () => {
    await setupVenueOnce();
    managerCookie = await login(mountApp(), MANAGER_EMAIL);
  });

  it.each([
    ["rename", "PUT", 200],
    ["Duplicate", "POST", 201],
  ] as const)("%s provisioned Waiter", async (action, method, expected) => {
    const app = mountApp();
    const base = "/management-api/device-profiles";
    const headers = { ...JSON_HEADERS, cookie: managerCookie };
    const [waiter] = await suite.db
      .select({ id: deviceProfiles.id })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.starter, "waiter"));
    const url = `${base}/${waiter!.id}`;
    const original = await app.request(url, { headers });
    expect(original.status).toBe(200);
    const { id, ...settings } = (await original.json()) as ProfileRow;
    const name = uniqueName(action);
    const saved = await app.request(method === "PUT" ? url : base, {
      method,
      headers,
      body: JSON.stringify({ ...settings, name }),
    });
    expect(saved.status, await saved.clone().text()).toBe(expected);
    const result = (await saved.json()) as ProfileRow;
    if (method === "PUT") expect(result.id).toBe(id);
    else expect(result.id).not.toBe(id);
    const read = await app.request(`${base}/${result.id}`, { headers });
    expect(await read.json()).toMatchObject({ ...settings, name, ...ordering });
  });

  it("round-trips create → list → get → update → delete", async () => {
    const app = mountApp();
    const name = uniqueName("Front counter");

    // CREATE → 201, the stored row.
    const created = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name,
        formFactor: "pos",
        ...ordering,

        capabilities: ["integrated-card-payment", "open-cash-drawer"],
      }),
    });
    expect(created.status).toBe(201);
    const row = (await created.json()) as ProfileRow;
    expect(typeof row.id).toBe("string");
    expect(row).toEqual({
      id: row.id,
      name,
      formFactor: "pos",

      capabilities: ["integrated-card-payment", "open-cash-drawer"],
      inactivityTimeoutSeconds: null,
      receiptPrinterIds: [],
      paymentSlipPrinterIds: [],
      cashDrawerPrinterIds: [],
      receiptPrinterDefaultId: null,
      paymentSlipPrinterDefaultId: null,
      cashDrawerPrinterDefaultId: null,
      invoicePrinterIds: [],
      invoicePrinterDefaultId: null,
      startingScreen: null,
      departmentId: ordering.departmentId,
      allowedZoneIds: null,
      startingZoneId: ordering.startingZoneId,
      admittedStaffRoleIds: await visibleJobs(),
    });
    const { id } = row;

    // GET by id → the stored row.
    const got = await app.request(`/management-api/device-profiles/${id}`, {
      headers: { cookie: managerCookie },
    });
    expect(got.status).toBe(200);
    expect(await got.json()).toEqual({
      id,
      name,
      formFactor: "pos",

      capabilities: ["integrated-card-payment", "open-cash-drawer"],
      inactivityTimeoutSeconds: null,
      receiptPrinterIds: [],
      paymentSlipPrinterIds: [],
      cashDrawerPrinterIds: [],
      receiptPrinterDefaultId: null,
      paymentSlipPrinterDefaultId: null,
      cashDrawerPrinterDefaultId: null,
      invoicePrinterIds: [],
      invoicePrinterDefaultId: null,
      startingScreen: null,
      departmentId: ordering.departmentId,
      allowedZoneIds: null,
      startingZoneId: ordering.startingZoneId,
      admittedStaffRoleIds: await visibleJobs(),
    });

    // LIST includes it.
    const listed = await app.request("/management-api/device-profiles", {
      headers: { cookie: managerCookie },
    });
    expect(listed.status).toBe(200);
    const { deviceProfiles } = (await listed.json()) as { deviceProfiles: ProfileRow[] };
    expect(deviceProfiles.some((p) => p.id === id && p.name === name)).toBe(true);

    // UPDATE → 200, the new row (renamed, capabilities replaced).
    const renamed = uniqueName("Renamed");
    const updated = await app.request(`/management-api/device-profiles/${id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name: renamed,
        formFactor: "pos",

        capabilities: ["take-orders"],
      }),
    });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toEqual({
      id,
      name: renamed,
      formFactor: "pos",

      capabilities: ["take-orders"],
      inactivityTimeoutSeconds: null,
      receiptPrinterIds: [],
      paymentSlipPrinterIds: [],
      cashDrawerPrinterIds: [],
      receiptPrinterDefaultId: null,
      paymentSlipPrinterDefaultId: null,
      cashDrawerPrinterDefaultId: null,
      invoicePrinterIds: [],
      invoicePrinterDefaultId: null,
      startingScreen: null,
      departmentId: ordering.departmentId,
      allowedZoneIds: null,
      startingZoneId: ordering.startingZoneId,
      admittedStaffRoleIds: await visibleJobs(),
    });

    // DELETE → 204, then GET → 404 device_profile.not_found.
    const removed = await app.request(`/management-api/device-profiles/${id}`, {
      method: "DELETE",
      headers: { cookie: managerCookie },
    });
    expect(removed.status).toBe(204);
    expect(await removed.text()).toBe("");
    const afterDelete = await app.request(`/management-api/device-profiles/${id}`, {
      headers: { cookie: managerCookie },
    });
    expect(afterDelete.status).toBe(404);
    expect((await afterDelete.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "device_profile.not_found" },
    });
  });

  it("saves the three screen switches and reads them back", async () => {
    const app = mountApp();
    const created = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name: uniqueName("Screens"),
        formFactor: "pos",
        ...ordering,

        capabilities: ["show-station", "show-expo", "show-schedule"],
      }),
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as ProfileRow;
    const got = await app.request(`/management-api/device-profiles/${id}`, {
      headers: { cookie: managerCookie },
    });
    expect(got.status).toBe(200);
    expect(((await got.json()) as ProfileRow).capabilities).toEqual([
      "show-station",
      "show-expo",
      "show-schedule",
    ]);
  });

  it("keeps the timeout on a partial edit and clears it only on explicit null", async () => {
    const app = mountApp();
    const created = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name: uniqueName("Handheld"),
        formFactor: "pos",
        ...ordering,

        capabilities: [],
        inactivityTimeoutSeconds: 300,
      }),
    });
    expect(created.status).toBe(201);
    const row = (await created.json()) as ProfileRow;
    expect(row.inactivityTimeoutSeconds).toBe(300);
    const { id } = row;

    // GET reads it back from the row.
    const got = await app.request(`/management-api/device-profiles/${id}`, {
      headers: { cookie: managerCookie },
    });
    expect(((await got.json()) as ProfileRow).inactivityTimeoutSeconds).toBe(300);

    // PUT with a NEW value replaces it.
    const updated = await app.request(`/management-api/device-profiles/${id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name: uniqueName("Handheld2"),
        formFactor: "pos",

        capabilities: [],
        inactivityTimeoutSeconds: 120,
      }),
    });
    expect(updated.status).toBe(200);
    expect(((await updated.json()) as ProfileRow).inactivityTimeoutSeconds).toBe(120);

    const edited = await app.request(`/management-api/device-profiles/${id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ capabilities: ["take-orders"] }),
    });
    expect(edited.status).toBe(200);
    expect(await edited.json()).toMatchObject({
      capabilities: ["take-orders"],
      inactivityTimeoutSeconds: 120,
    });

    const wiped = await app.request(`/management-api/device-profiles/${id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ inactivityTimeoutSeconds: null }),
    });
    expect(wiped.status).toBe(200);
    expect(((await wiped.json()) as ProfileRow).inactivityTimeoutSeconds).toBeNull();
  });

  it("POST with a non-positive inactivityTimeoutSeconds → 400 device_profile.invalid (the store's domain rule)", async () => {
    const app = mountApp();
    // 0 and -5 pass the route's shape screen and are refused by the store's domain rule.
    for (const bad of [0, -5]) {
      const res = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({
          name: uniqueName("BadTimeout"),
          formFactor: "pos",

          capabilities: [],
          inactivityTimeoutSeconds: bad,
        }),
      });
      expect(res.status).toBe(400);
      expect(
        (await res.json()) as { error: { code: string; params: { reason: string } } },
      ).toMatchObject({
        error: { code: "device_profile.invalid", params: { reason: "bad_inactivity_timeout" } },
      });
    }
  });

  it("POST with a non-integer-typed inactivityTimeoutSeconds → 400 management.request_invalid (the server shape screen)", async () => {
    const app = mountApp();
    // A string and a fraction are refused by the route's shape screen, naming the field.
    for (const bad of ["300", 12.5]) {
      const res = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({
          name: uniqueName("BadTimeoutType"),
          formFactor: "pos",

          capabilities: [],
          inactivityTimeoutSeconds: bad,
        }),
      });
      expect(res.status).toBe(400);
      expect(
        (await res.json()) as { error: { code: string; params: { field: string } } },
      ).toMatchObject({
        error: {
          code: "management.request_invalid",
          params: { field: "inactivityTimeoutSeconds" },
        },
      });
    }
  });

  it("refuses an auto-logout wait on a kitchen profile, on create and on update, and stores none", async () => {
    const app = mountApp();
    const kitchenBody = (inactivityTimeoutSeconds: number | null) => ({
      name: uniqueName("Kitchen"),
      formFactor: "kds",
      capabilities: ["prepare-orders"],
      inactivityTimeoutSeconds,
    });
    const refused = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify(kitchenBody(1_800)),
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "device_profile.invalid", params: { reason: "shared_display_timeout" } },
    });

    const created = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify(kitchenBody(null)),
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as ProfileRow;
    const createdRead = await app.request(`/management-api/device-profiles/${id}`, {
      headers: { cookie: managerCookie },
    });
    expect(((await createdRead.json()) as ProfileRow).inactivityTimeoutSeconds).toBeNull();

    const updated = await app.request(`/management-api/device-profiles/${id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify(kitchenBody(300)),
    });
    expect(updated.status).toBe(400);
    expect(await updated.json()).toMatchObject({
      error: { code: "device_profile.invalid", params: { reason: "shared_display_timeout" } },
    });
    const read = await app.request(`/management-api/device-profiles/${id}`, {
      headers: { cookie: managerCookie },
    });
    expect(read.status).toBe(200);
    expect(((await read.json()) as ProfileRow).inactivityTimeoutSeconds).toBeNull();
  });

  it("GET by an unknown (well-formed) id → 404 device_profile.not_found", async () => {
    const app = mountApp();
    const res = await app.request(`/management-api/device-profiles/${randomUUID()}`, {
      headers: { cookie: managerCookie },
    });
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "device_profile.not_found" },
    });
  });

  it("GET by a MALFORMED id → 404 device_profile.not_found (the requireDeviceProfileId screen)", async () => {
    const app = mountApp();
    const res = await app.request("/management-api/device-profiles/not-a-uuid", {
      headers: { cookie: managerCookie },
    });
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "device_profile.not_found" },
    });
  });

  it("PUT to an unknown (well-formed) id → 404 device_profile.not_found (no silent no-op)", async () => {
    const app = mountApp();
    const res = await app.request(`/management-api/device-profiles/${randomUUID()}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name: uniqueName("Ghost"),
        formFactor: "pos",

        capabilities: [],
      }),
    });
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "device_profile.not_found" },
    });
  });

  it("DELETE an unknown (well-formed) id → 404 device_profile.not_found (no silent no-op)", async () => {
    const app = mountApp();
    const res = await app.request(`/management-api/device-profiles/${randomUUID()}`, {
      method: "DELETE",
      headers: { cookie: managerCookie },
    });
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "device_profile.not_found" },
    });
  });

  it("POST with an unknown capability → 400 device_profile.invalid (bad_capabilities)", async () => {
    const app = mountApp();
    const res = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name: uniqueName("BadCap"),
        formFactor: "pos",

        capabilities: ["fly"],
      }),
    });
    expect(res.status).toBe(400);
    expect(
      (await res.json()) as { error: { code: string; params: { reason: string } } },
    ).toMatchObject({
      error: { code: "device_profile.invalid", params: { reason: "bad_capabilities" } },
    });
  });

  it("DELETE a profile an active device holds → 409 device_profile.in_use, profile survives", async () => {
    const app = mountApp();
    const created = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name: uniqueName("Referenced"),
        formFactor: "pos",
        ...ordering,

        capabilities: [],
      }),
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as ProfileRow;

    await seedDevice(suite.db, { profileId: id, label: uniqueName("Bound device") });

    const res = await app.request(`/management-api/device-profiles/${id}`, {
      method: "DELETE",
      headers: { cookie: managerCookie },
    });
    expect(res.status).toBe(409);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "device_profile.in_use" },
    });
    const got = await app.request(`/management-api/device-profiles/${id}`, {
      headers: { cookie: managerCookie },
    });
    expect(got.status).toBe(200);
  });

  it("POST a duplicate name → 409 device_profile.name_taken", async () => {
    const app = mountApp();
    const name = uniqueName("Twin");
    const first = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name,
        formFactor: "pos",

        capabilities: [],
        ...ordering,
      }),
    });
    expect(first.status).toBe(201);
    const second = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name,
        formFactor: "pos",

        capabilities: [],
        ...ordering,
      }),
    });
    expect(second.status).toBe(409);
    expect((await second.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "device_profile.name_taken" },
    });
  });

  it("POST with a malformed body → 400 management.request_invalid naming the field", async () => {
    const app = mountApp();

    // A bare JSON array (not an object) → the body-shape screen.
    const arrayBody = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify([1, 2, 3]),
    });
    expect(arrayBody.status).toBe(400);
    expect(
      (await arrayBody.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({ error: { code: "management.request_invalid", params: { field: "body" } } });

    // Missing name.
    const noName = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ capabilities: [] }),
    });
    expect(noName.status).toBe(400);
    expect(
      (await noName.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({ error: { code: "management.request_invalid", params: { field: "name" } } });

    // Missing capabilities.
    const noCaps = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ name: uniqueName("NoCaps") }),
    });
    expect(noCaps.status).toBe(400);
    expect(
      (await noCaps.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "capabilities" } },
    });

    // A missing OR out-of-set formFactor → the closed-set screen (`requireEnum` over FORM_FACTORS).
    for (const formFactor of [undefined, "watch"]) {
      const res = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({
          name: uniqueName("BadFF"),
          ...(formFactor === undefined ? {} : { formFactor }),

          capabilities: [],
        }),
      });
      expect(res.status).toBe(400);
      expect(
        (await res.json()) as { error: { code: string; params: { field: string } } },
      ).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "formFactor" } },
      });
    }
  });

  it.each(["till", "phone-portrait", "tablet-landscape"])(
    "refuses to create a device profile for the retired %s form factor",
    async (formFactor) => {
      const res = await mountApp().request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({
          name: uniqueName("RetiredKind"),
          formFactor,
          ...ordering,
          capabilities: [],
        }),
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "formFactor" } },
      });
    },
  );

  it("refuses a malformed PUT body, a null name and null capabilities", async () => {
    const app = mountApp();
    // A real profile to target, so the body screen — not a not-found — is what fires.
    const created = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name: uniqueName("Editable"),
        formFactor: "pos",
        ...ordering,

        capabilities: [],
      }),
    });
    const { id } = (await created.json()) as ProfileRow;

    // A bare JSON array (not an object) → the body-shape screen.
    const arrayBody = await app.request(`/management-api/device-profiles/${id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify([1, 2, 3]),
    });
    expect(arrayBody.status).toBe(400);
    expect(
      (await arrayBody.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({ error: { code: "management.request_invalid", params: { field: "body" } } });

    const badName = await app.request(`/management-api/device-profiles/${id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ name: null }),
    });
    expect(badName.status).toBe(400);
    expect(await badName.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "name" } },
    });

    const badCaps = await app.request(`/management-api/device-profiles/${id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ capabilities: null }),
    });
    expect(badCaps.status).toBe(400);
    expect(await badCaps.json()).toMatchObject({
      error: { code: "device_profile.invalid", params: { reason: "bad_capabilities" } },
    });
  });
  it("refuses every device-profile route for a STAFF-role session with 403 (the authorizeManager gate)", async () => {
    const app = mountApp();
    const staffCookie = await login(app, STAFF_EMAIL);
    const created = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name: uniqueName("Target"),
        formFactor: "pos",
        ...ordering,

        capabilities: [],
      }),
    });
    const { id } = (await created.json()) as ProfileRow;

    const cases = [
      app.request("/management-api/device-profiles", { headers: { cookie: staffCookie } }),
      app.request(`/management-api/device-profiles/${id}`, { headers: { cookie: staffCookie } }),
      app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: staffCookie },
        body: JSON.stringify({
          name: uniqueName("Nope"),
          formFactor: "pos",

          capabilities: [],
        }),
      }),
      app.request(`/management-api/device-profiles/${id}`, {
        method: "PUT",
        headers: { ...JSON_HEADERS, cookie: staffCookie },
        body: JSON.stringify({
          name: uniqueName("Nope"),
          formFactor: "kds",
          capabilities: ["prepare-orders"],
        }),
      }),
      app.request(`/management-api/device-profiles/${id}/copy`, {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: staffCookie },
        body: JSON.stringify({
          name: uniqueName("Nope"),
          formFactor: "kds",
          capabilities: ["prepare-orders"],
        }),
      }),
      app.request(`/management-api/device-profiles/${id}`, {
        method: "DELETE",
        headers: { cookie: staffCookie },
      }),
    ];
    for (const res of await Promise.all(cases)) {
      expect(res.status).toBe(403);
      expect((await res.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });
    }
  });

  async function seedPrinter(name: string): Promise<string> {
    const [row] = await suite.db
      .insert(printers)
      .values({
        name,
        transport: "network_tcp",
        host: "10.0.0.9",
      })
      .returning({ id: printers.id });
    return row!.id;
  }

  it("stores a profile's receipt and payment slip printer lists and reads them back", async () => {
    const app = mountApp();
    const p1 = await seedPrinter(uniqueName("Bar"));
    const created = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name: uniqueName("Listed"),
        formFactor: "pos",
        ...ordering,

        capabilities: [],
        receiptPrinterIds: [p1],
        paymentSlipPrinterIds: [],
      }),
    });
    expect(created.status).toBe(201);
    const row = (await created.json()) as ProfileRow;
    expect(row.receiptPrinterIds).toEqual([p1]);
    expect(row.paymentSlipPrinterIds).toEqual([]);
    const got = await app.request(`/management-api/device-profiles/${row.id}`, {
      headers: { cookie: managerCookie },
    });
    expect(await got.json()).toEqual(row);
    const listed = await app.request("/management-api/device-profiles", {
      headers: { cookie: managerCookie },
    });
    const { deviceProfiles } = (await listed.json()) as { deviceProfiles: ProfileRow[] };
    expect(deviceProfiles.find((p) => p.id === row.id)).toEqual(row);
  });

  it("PUT without the lists keeps them; PUT with an empty receipt list empties it and moves the profile's devices to no receipt printer", async () => {
    const app = mountApp();
    const p1 = await seedPrinter(uniqueName("Counter"));
    const p2 = await seedPrinter(uniqueName("Portable"));
    const name = uniqueName("Kept");
    const created = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name,
        formFactor: "pos",
        ...ordering,

        capabilities: [],
        receiptPrinterIds: [p1],
        paymentSlipPrinterIds: [p2],
      }),
    });
    const { id } = (await created.json()) as ProfileRow;
    const device = {
      id: (await seedDevice(suite.db, { profileId: id, label: uniqueName("Listed device") }))
        .deviceId,
    };
    await suite.db
      .update(devices)
      .set({ receiptPrinterId: p1, paymentSlipPrinterId: p2 })
      .where(eq(devices.id, device.id));

    const kept = await app.request(`/management-api/device-profiles/${id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ name, formFactor: "pos", capabilities: [] }),
    });
    expect(kept.status).toBe(200);
    const keptRow = (await kept.json()) as ProfileRow;
    expect(keptRow.receiptPrinterIds).toEqual([p1]);
    expect(keptRow.paymentSlipPrinterIds).toEqual([p2]);

    const emptied = await app.request(`/management-api/device-profiles/${id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        name,
        formFactor: "pos",

        capabilities: [],
        receiptPrinterIds: [],
      }),
    });
    expect(emptied.status).toBe(200);
    const emptiedRow = (await emptied.json()) as ProfileRow;
    expect(emptiedRow.receiptPrinterIds).toEqual([]);
    expect(emptiedRow.paymentSlipPrinterIds).toEqual([p2]);
    const [stored] = await suite.db
      .select({
        receiptPrinterId: devices.receiptPrinterId,
        paymentSlipPrinterId: devices.paymentSlipPrinterId,
      })
      .from(devices)
      .where(eq(devices.id, device!.id));
    expect(stored).toEqual({ receiptPrinterId: null, paymentSlipPrinterId: p2 });
  });

  it("stores a drawer list and each role's default, keeps a default a PUT omits, and refuses one not listed", async () => {
    const app = mountApp();
    const counter = await seedPrinter(uniqueName("Counter"));
    const [drawer] = await suite.db
      .insert(printers)
      .values({
        name: uniqueName("Drawer"),
        transport: "network_tcp",
        host: "10.0.0.9",
        hasCashDrawer: true,
      })
      .returning({ id: printers.id });
    const name = uniqueName("Defaults");
    const base = { name, formFactor: "pos", ...ordering, capabilities: [] };
    const created = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        ...base,
        receiptPrinterIds: [counter],
        receiptPrinterDefaultId: counter,
        cashDrawerPrinterIds: [drawer!.id],
        cashDrawerPrinterDefaultId: drawer!.id,
      }),
    });
    expect(created.status).toBe(201);
    const row = (await created.json()) as ProfileRow & Record<string, unknown>;
    expect(row).toMatchObject({
      receiptPrinterIds: [counter],
      receiptPrinterDefaultId: counter,
      paymentSlipPrinterDefaultId: null,
      cashDrawerPrinterIds: [drawer!.id],
      cashDrawerPrinterDefaultId: drawer!.id,
    });

    const kept = await app.request(`/management-api/device-profiles/${row.id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ ...base, receiptPrinterDefaultId: null }),
    });
    expect(kept.status).toBe(200);
    expect(await kept.json()).toMatchObject({
      receiptPrinterIds: [counter],
      receiptPrinterDefaultId: null,
      cashDrawerPrinterDefaultId: drawer!.id,
    });

    const refused = await app.request(`/management-api/device-profiles/${row.id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ ...base, paymentSlipPrinterDefaultId: counter }),
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: {
        code: "device_profile.invalid",
        params: { reason: "default_not_listed", field: "paymentSlipPrinterDefaultId" },
      },
    });
    const noDrawer = await app.request(`/management-api/device-profiles/${row.id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ ...base, cashDrawerPrinterIds: [drawer!.id, counter] }),
    });
    expect(noDrawer.status).toBe(400);
    expect(await noDrawer.json()).toMatchObject({
      error: { code: "device_profile.invalid", params: { reason: "no_cash_drawer" } },
    });
    const malformed = await app.request(`/management-api/device-profiles/${row.id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ ...base, cashDrawerPrinterDefaultId: "nope" }),
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({
      error: {
        code: "management.request_invalid",
        params: { field: "cashDrawerPrinterDefaultId" },
      },
    });
  });

  it("refuses a printer list that is not an array of ids, and a printer that does not exist", async () => {
    const app = mountApp();
    const base = { formFactor: "pos", capabilities: [], ...ordering };
    const DUPLICATE = randomUUID();
    for (const [field, value] of [
      ["receiptPrinterIds", "x"],
      ["paymentSlipPrinterIds", ["not-a-uuid"]],
      ["receiptPrinterIds", null],
      ["receiptPrinterIds", [DUPLICATE, DUPLICATE]],
    ] as const) {
      const res = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({ ...base, name: uniqueName("Bad list"), [field]: value }),
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
    }

    const ghost = randomUUID();
    const name = uniqueName("Ghost printer");
    const res = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ ...base, name, paymentSlipPrinterIds: [ghost] }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "printer.not_found", params: { id: ghost } },
    });
    const listed = await app.request("/management-api/device-profiles", {
      headers: { cookie: managerCookie },
    });
    const { deviceProfiles } = (await listed.json()) as { deviceProfiles: ProfileRow[] };
    expect(deviceProfiles.some((p) => p.name === name)).toBe(false);

    const existing = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ ...base, name: uniqueName("Ghost on update") }),
    });
    const { id, name: existingName } = (await existing.json()) as ProfileRow;
    const update = await app.request(`/management-api/device-profiles/${id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ ...base, name: existingName, receiptPrinterIds: [ghost] }),
    });
    expect(update.status).toBe(400);
    expect(await update.json()).toMatchObject({
      error: { code: "printer.not_found", params: { id: ghost } },
    });
  });

  it("refuses an office printer's id on every printer list and default, creating or changing nothing", async () => {
    const app = mountApp();
    const officeId = await insertA4Printer(suite.db, {
      name: uniqueName("Office"),
      host: `office-${randomUUID()}.local`,
      resolutionDpi: 600,
    });
    const base = { formFactor: "pos", capabilities: [], ...ordering };
    const existing = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ ...base, name: uniqueName("Office on update") }),
    });
    const { id, name: existingName } = (await existing.json()) as ProfileRow;
    const naming = (role: "receipt" | "paymentSlip" | "cashDrawer") => [
      { [`${role}PrinterIds`]: [officeId] },
      { [`${role}PrinterIds`]: [officeId], [`${role}PrinterDefaultId`]: officeId },
    ];
    for (const lists of [...naming("receipt"), ...naming("paymentSlip"), ...naming("cashDrawer")]) {
      const name = uniqueName("Office printer");
      const created = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({ ...base, name, ...lists }),
      });
      expect(created.status, JSON.stringify(lists)).toBe(400);
      expect(await created.json()).toEqual({
        error: { code: "printer.not_found", params: { id: officeId } },
      });
      const updated = await app.request(`/management-api/device-profiles/${id}`, {
        method: "PUT",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({ ...base, name: existingName, ...lists }),
      });
      expect(updated.status, JSON.stringify(lists)).toBe(400);
      expect(await updated.json()).toEqual({
        error: { code: "printer.not_found", params: { id: officeId } },
      });
      const stored = await suite.db
        .select({ id: deviceProfiles.id })
        .from(deviceProfiles)
        .where(eq(deviceProfiles.name, name));
      expect(stored).toEqual([]);
    }
  });

  async function seedOfficePrinter(name: string): Promise<string> {
    const officeId = await insertA4Printer(suite.db, {
      name,
      host: `office-${randomUUID()}.local`,
      resolutionDpi: 600,
    });
    return officeId;
  }

  it("stores an invoice list naming an office printer and a receipt printer on POST and PUT, and keeps it when a PUT omits it", async () => {
    const app = mountApp();
    const office = await seedOfficePrinter(uniqueName("Office"));
    const receipt = await seedPrinter(uniqueName("Bar"));
    const base = { formFactor: "pos", capabilities: [], ...ordering };
    const name = uniqueName("Invoices");
    const created = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        ...base,
        name,
        invoicePrinterIds: [office, receipt],
        invoicePrinterDefaultId: office,
      }),
    });
    expect(created.status).toBe(201);
    const row = (await created.json()) as ProfileRow;
    expect(row.invoicePrinterIds).toEqual([office, receipt]);
    expect(row.invoicePrinterDefaultId).toBe(office);
    const got = await app.request(`/management-api/device-profiles/${row.id}`, {
      headers: { cookie: managerCookie },
    });
    expect(await got.json()).toEqual(row);

    const put = await app.request(`/management-api/device-profiles/${row.id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({
        ...base,
        name,
        invoicePrinterIds: [receipt, office],
        invoicePrinterDefaultId: receipt,
      }),
    });
    expect(put.status).toBe(200);
    const putRow = (await put.json()) as ProfileRow;
    expect(putRow.invoicePrinterIds).toEqual([receipt, office]);
    expect(putRow.invoicePrinterDefaultId).toBe(receipt);

    const kept = await app.request(`/management-api/device-profiles/${row.id}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie: managerCookie },
      body: JSON.stringify({ ...base, name, receiptPrinterIds: [receipt] }),
    });
    expect(kept.status).toBe(200);
    const keptRow = (await kept.json()) as ProfileRow;
    expect(keptRow.invoicePrinterIds).toEqual([receipt, office]);
    expect(keptRow.invoicePrinterDefaultId).toBe(receipt);
  });

  it("refuses a malformed invoice list and default, and an invoice id that names no printer of either kind", async () => {
    const app = mountApp();
    const base = { formFactor: "pos", capabilities: [], ...ordering };
    for (const [field, value] of [
      ["invoicePrinterIds", "x"],
      ["invoicePrinterIds", ["not-a-uuid"]],
      ["invoicePrinterDefaultId", "not-a-uuid"],
    ] as const) {
      const res = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({ ...base, name: uniqueName("Bad invoice list"), [field]: value }),
      });
      expect(res.status, field).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
    }
    const ghost = randomUUID();
    for (const lists of [
      { invoicePrinterIds: [ghost] },
      { invoicePrinterIds: [], invoicePrinterDefaultId: ghost },
    ]) {
      const name = uniqueName("Ghost invoice printer");
      const res = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({ ...base, name, ...lists }),
      });
      expect(res.status, JSON.stringify(lists)).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "printer.not_found", params: { id: ghost } },
      });
      const stored = await suite.db
        .select({ id: deviceProfiles.id })
        .from(deviceProfiles)
        .where(eq(deviceProfiles.name, name));
      expect(stored).toEqual([]);
    }
  });

  it("answers a staff session 403 before looking at the printers it names", async () => {
    const app = mountApp();
    const staffCookie = await login(app, STAFF_EMAIL);
    const res = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie: staffCookie },
      body: JSON.stringify({
        name: uniqueName("Staff"),
        formFactor: "pos",

        capabilities: [],
        receiptPrinterIds: [randomUUID()],
      }),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  });

  describe("a deleted printer on a stale profile form", () => {
    type Lists = Pick<
      ProfileRow,
      | "receiptPrinterIds"
      | "paymentSlipPrinterIds"
      | "cashDrawerPrinterIds"
      | "receiptPrinterDefaultId"
      | "paymentSlipPrinterDefaultId"
      | "cashDrawerPrinterDefaultId"
    >;

    async function seedDrawerPrinter(name: string): Promise<string> {
      const id = await seedPrinter(name);
      await suite.db.update(printers).set({ hasCashDrawer: true }).where(eq(printers.id, id));
      return id;
    }

    const removePrinter = (id: string) => withTransaction(suite.db, (tx) => deletePrinter(tx, id));

    const ROLES = [
      ["receiptPrinterIds", "receiptPrinterDefaultId"],
      ["paymentSlipPrinterIds", "paymentSlipPrinterDefaultId"],
      ["cashDrawerPrinterIds", "cashDrawerPrinterDefaultId"],
    ] as const;

    /** A form naming P on one role's list, and as that role's default with `asDefault`. */
    function formNaming(
      p: string,
      q: string,
      [list, defaultField]: (typeof ROLES)[number],
      asDefault: boolean,
    ): Lists {
      return {
        receiptPrinterIds: [q],
        paymentSlipPrinterIds: [q],
        cashDrawerPrinterIds: [q],
        receiptPrinterDefaultId: q,
        paymentSlipPrinterDefaultId: q,
        cashDrawerPrinterDefaultId: q,
        [list]: [q, p],
        ...(asDefault ? { [defaultField]: p } : {}),
      };
    }

    async function stored(app: Hono, id: string) {
      const res = await app.request(`/management-api/device-profiles/${id}`, {
        headers: { cookie: managerCookie },
      });
      expect(res.status).toBe(200);
      return res.json();
    }

    it("renames a profile after its receipt printer was deleted without restoring it", async () => {
      const app = mountApp();
      const printer = await seedPrinter(uniqueName("Gone"));
      const headers = { ...JSON_HEADERS, cookie: managerCookie };
      const created = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: uniqueName("Counter"),
          formFactor: "pos",
          ...ordering,
          capabilities: ["take-orders"],
          receiptPrinterIds: [printer],
          receiptPrinterDefaultId: printer,
        }),
      });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as ProfileRow;
      await removePrinter(printer);
      const name = uniqueName("Front counter");
      const renamed = await app.request(`/management-api/device-profiles/${id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ name }),
      });
      expect(renamed.status).toBe(200);
      expect(await stored(app, id)).toMatchObject({
        name,
        formFactor: "pos",
        capabilities: ["take-orders"],
        receiptPrinterIds: [],
        receiptPrinterDefaultId: null,
      });
    });

    const cases = ROLES.flatMap((role) => [
      [role[0], role, false] as const,
      [role[1], role, true] as const,
    ]);

    it("refuses a deleted office printer on create, copy and edit", async () => {
      const app = mountApp();
      const office = await insertA4Printer(suite.db, { host: `office-${randomUUID()}.local` });
      await withTransaction(suite.db, (tx) => deletePagePrinter(tx, office));
      const base = { formFactor: "kds", capabilities: ["prepare-orders"] };
      const url = "/management-api/device-profiles";
      const post = (suffix: string, method: string, body: object) =>
        app.request(url + suffix, {
          method,
          headers: { ...JSON_HEADERS, cookie: managerCookie },
          body: JSON.stringify({ ...base, ...body }),
        });
      const source = await post("", "POST", { name: uniqueName("Source") });
      expect(source.status).toBe(201);
      const { id } = (await source.json()) as ProfileRow;
      const before = await stored(app, id);
      for (const [suffix, method] of [
        ["", "POST"],
        [`/${id}/copy`, "POST"],
        [`/${id}`, "PUT"],
      ] as const) {
        const name = uniqueName("Stale office");
        const response = await post(suffix, method, { name, invoicePrinterDefaultId: office });
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
          error: { code: "printer.not_found", params: { id: office } },
        });
        expect(
          await suite.db.select().from(deviceProfiles).where(eq(deviceProfiles.name, name)),
        ).toEqual([]);
      }
      expect(await stored(app, id)).toEqual(before);
    });

    it("reports a taken profile name before a deleted printer", async () => {
      const app = mountApp();
      const p = await seedDrawerPrinter(uniqueName("Gone"));
      await removePrinter(p);
      const name = uniqueName("Taken");
      const create = (receiptPrinterIds: string[]) =>
        app.request("/management-api/device-profiles", {
          method: "POST",
          headers: { ...JSON_HEADERS, cookie: managerCookie },
          body: JSON.stringify({
            name,
            formFactor: "pos",
            capabilities: [],
            ...ordering,
            receiptPrinterIds,
          }),
        });
      expect((await create([])).status).toBe(201);
      const refused = await create([p]);
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({ error: { code: "device_profile.name_taken" } });
    });

    it.each(cases)(
      "refuses creating a profile naming it on %s with 400 printer.not_found, storing nothing",
      async (_field, role, asDefault) => {
        const app = mountApp();
        const p = await seedDrawerPrinter(uniqueName("Gone"));
        const q = await seedDrawerPrinter(uniqueName("Kept"));
        await removePrinter(p);
        const name = uniqueName("Stale create");

        const res = await app.request("/management-api/device-profiles", {
          method: "POST",
          headers: { ...JSON_HEADERS, cookie: managerCookie },
          body: JSON.stringify({
            name,
            formFactor: "pos",
            ...ordering,

            capabilities: [],
            ...formNaming(p, q, role, asDefault),
          }),
        });

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({
          error: { code: "printer.not_found", params: { id: p } },
        });
        const listed = await app.request("/management-api/device-profiles", {
          headers: { cookie: managerCookie },
        });
        const { deviceProfiles } = (await listed.json()) as { deviceProfiles: ProfileRow[] };
        expect(deviceProfiles.some((row) => row.name === name)).toBe(false);
      },
    );

    it.each(cases)(
      "refuses a stale save still naming it on %s with 400 printer.not_found, changing nothing",
      async (_field, role, asDefault) => {
        const app = mountApp();
        const p = await seedDrawerPrinter(uniqueName("Gone"));
        const q = await seedDrawerPrinter(uniqueName("Kept"));
        const r = await seedPrinter(uniqueName("Other"));
        const name = uniqueName("Stale save");
        const form = formNaming(p, q, role, asDefault);
        const created = await app.request("/management-api/device-profiles", {
          method: "POST",
          headers: { ...JSON_HEADERS, cookie: managerCookie },
          body: JSON.stringify({
            name,
            formFactor: "pos",
            ...ordering,

            capabilities: [],
            ...form,
          }),
        });
        expect(created.status).toBe(201);
        const { id } = (await created.json()) as ProfileRow;
        const device = {
          id: (await seedDevice(suite.db, { profileId: id, label: uniqueName("On stale profile") }))
            .deviceId,
        };
        await suite.db
          .update(devices)
          .set({ receiptPrinterId: q, paymentSlipPrinterId: q, cashDrawerPrinterId: q })
          .where(eq(devices.id, device.id));
        // The device holds R, which it does not use: a save that reached device settling would
        // release it.
        await suite.db.update(printers).set({ portable: true }).where(eq(printers.id, r));
        await holdPrinterForTest(suite.db, r, device!.id);
        await removePrinter(p);
        const before = await stored(app, id);
        const choicesOf = async () =>
          (
            await suite.db
              .select({
                receipt: devices.receiptPrinterId,
                slip: devices.paymentSlipPrinterId,
                drawer: devices.cashDrawerPrinterId,
              })
              .from(devices)
              .where(eq(devices.id, device!.id))
          )[0];
        const choicesBefore = await choicesOf();
        const holdersBefore = await readPrinterHoldsForTest(suite.db);

        const res = await app.request(`/management-api/device-profiles/${id}`, {
          method: "PUT",
          headers: { ...JSON_HEADERS, cookie: managerCookie },
          body: JSON.stringify({
            name: uniqueName("Renamed"),
            formFactor: "pos",
            ...ordering,

            capabilities: [],
            ...form,
            // A new printer beside the stale one, so a partial save would show.
            [role[0]]: [r, ...form[role[0]]],
          }),
        });

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({
          error: { code: "printer.not_found", params: { id: p } },
        });
        expect(await stored(app, id)).toEqual(before);
        expect(await choicesOf()).toEqual(choicesBefore);
        expect(await readPrinterHoldsForTest(suite.db)).toEqual(holdersBefore);
      },
    );

    it("refuses a save naming it only as a default, with 400 printer.not_found", async () => {
      const app = mountApp();
      const p = await seedDrawerPrinter(uniqueName("Gone"));
      const q = await seedDrawerPrinter(uniqueName("Kept"));
      const name = uniqueName("Default only");
      const created = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({
          name,
          formFactor: "pos",
          ...ordering,

          capabilities: [],
          receiptPrinterIds: [q, p],
          receiptPrinterDefaultId: p,
        }),
      });
      const { id } = (await created.json()) as ProfileRow;
      await removePrinter(p);
      const before = await stored(app, id);

      const res = await app.request(`/management-api/device-profiles/${id}`, {
        method: "PUT",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({
          name,
          formFactor: "pos",
          ...ordering,

          capabilities: [],
          receiptPrinterDefaultId: p,
        }),
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "printer.not_found", params: { id: p } },
      });
      expect(await stored(app, id)).toEqual(before);
    });

    it("saves the same form once the deleted printer is taken off it, and lists a switched-off one", async () => {
      const app = mountApp();
      const p = await seedDrawerPrinter(uniqueName("Gone"));
      const q = await seedDrawerPrinter(uniqueName("Kept"));
      const off = await seedDrawerPrinter(uniqueName("Switched off"));
      await suite.db.update(printers).set({ active: false }).where(eq(printers.id, off));
      await removePrinter(p);

      const res = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({
          name: uniqueName("Clean"),
          formFactor: "pos",
          ...ordering,

          capabilities: [],
          receiptPrinterIds: [q, off],
          paymentSlipPrinterIds: [q],
          cashDrawerPrinterIds: [off],
          receiptPrinterDefaultId: off,
          cashDrawerPrinterDefaultId: null,
        }),
      });

      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({
        receiptPrinterIds: [q, off],
        paymentSlipPrinterIds: [q],
        cashDrawerPrinterIds: [off],
        receiptPrinterDefaultId: off,
        cashDrawerPrinterDefaultId: null,
      });
    });
  });

  describe("a kitchen display profile's kitchen screens", () => {
    async function kitchenChoices() {
      return withTransaction(suite.db, async (tx) => ({
        grill: (await createStation(tx, { name: uniqueName("Grill") })).id,
        cold: (await createStation(tx, { name: uniqueName("Cold") })).id,
      }));
    }

    async function screensOf(app: Hono, profileId: string): Promise<unknown> {
      const res = await app.request("/management-api/device-profile-kitchen-screens", {
        headers: { cookie: managerCookie },
      });
      expect(res.status).toBe(200);
      return (
        (await res.json()) as { profiles: { profileId: string; screens: unknown }[] }
      ).profiles.find((entry) => entry.profileId === profileId)?.screens;
    }

    const kitchen = (name: string, extra: Record<string, unknown> = {}) => ({
      name,
      formFactor: "kds",

      capabilities: ["prepare-orders"],
      ...extra,
    });

    it("keeps the saved stations and zones when an edit sends only the pass display choice", async () => {
      const app = mountApp();
      const { grill } = await kitchenChoices();
      const name = uniqueName("Pass");
      const headers = { ...JSON_HEADERS, cookie: managerCookie };
      const created = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers,
        body: JSON.stringify(
          kitchen(name, {
            kitchenScreens: { pass: { stationIds: [grill], zoneIds: [ordering.startingZoneId] } },
          }),
        ),
      });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as ProfileRow;
      const edited = await app.request(`/management-api/device-profiles/${id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(
          kitchen(name, { kitchenScreens: { pass: { showNonPassStations: false } } }),
        ),
      });
      expect(edited.status).toBe(200);
      expect(await screensOf(app, id)).toEqual({
        pass: {
          stationIds: [grill],
          zoneIds: [ordering.startingZoneId],
          showNonPassStations: false,
        },
      });
    });

    it("saving a smaller profile scope immediately changes its devices without a narrowing notice", async () => {
      const app = mountApp();
      const { grill, cold } = await kitchenChoices();
      const name = uniqueName("Kitchen");
      const created = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(
          kitchen(name, {
            kitchenScreens: { station: { stationIds: [grill, cold], zoneIds: null } },
          }),
        ),
      });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as ProfileRow;
      const deviceName = uniqueName("Grill screen");
      const deviceId = await withTransaction(suite.db, async (tx) => {
        const { deviceId } = await seedDevice(tx, { profileId: id, label: deviceName });
        return deviceId;
      });
      const renamed = uniqueName("Renamed");

      const res = await app.request(`/management-api/device-profiles/${id}`, {
        method: "PUT",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(
          kitchen(renamed, { kitchenScreens: { station: { stationIds: [cold], zoneIds: null } } }),
        ),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as ProfileRow & { narrowedDevices: unknown };
      expect(body.name).toBe(renamed);
      const grillName = await withTransaction(suite.db, async (tx) =>
        (await VENUE_SERVICE.readDeviceKitchenScreens(tx, deviceId))[0]!.stations.find(
          (slot) => slot.id === grill,
        ),
      );
      expect(grillName).toBeUndefined();
      expect(body).not.toHaveProperty("narrowedDevices");
      expect(await screensOf(app, id)).toEqual({ station: { stationIds: [cold], zoneIds: null } });
    });

    it("lists every live profile's kitchen screens, replaces them on a PUT naming them and keeps them on one without", async () => {
      const app = mountApp();
      const { cold } = await kitchenChoices();
      const name = uniqueName("Kitchen");
      const offered = {
        pass: { stationIds: null, zoneIds: null },
      };
      const created = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(kitchen(name, { kitchenScreens: offered })),
      });
      expect(created.status).toBe(201);
      const createdBody = (await created.json()) as ProfileRow;
      expect(createdBody).not.toHaveProperty("narrowedDevices");
      const { id } = createdBody;
      const bare = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(kitchen(uniqueName("Bare"))),
      });
      const bareId = ((await bare.json()) as ProfileRow).id;
      expect(await screensOf(app, id)).toEqual({
        ...offered,
        pass: { ...offered.pass, showNonPassStations: true },
      });
      expect(await screensOf(app, bareId)).toEqual({});

      const kept = await app.request(`/management-api/device-profiles/${id}`, {
        method: "PUT",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(kitchen(name)),
      });
      expect(kept.status).toBe(200);
      expect(await kept.json()).not.toHaveProperty("narrowedDevices");
      expect(await screensOf(app, id)).toEqual({
        ...offered,
        pass: { ...offered.pass, showNonPassStations: true },
      });

      const replaced = await app.request(`/management-api/device-profiles/${id}`, {
        method: "PUT",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(
          kitchen(name, { kitchenScreens: { station: { stationIds: [cold], zoneIds: null } } }),
        ),
      });
      expect(replaced.status).toBe(200);
      expect(await screensOf(app, id)).toEqual({ station: { stationIds: [cold], zoneIds: null } });
    });

    it("stores a pass monitor on a till profile", async () => {
      const app = mountApp();
      const created = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({
          name: uniqueName("Till"),
          formFactor: "pos",
          ...ordering,

          capabilities: [],
        }),
      });
      expect(created.status).toBe(201);
      const { id, name } = (await created.json()) as ProfileRow;
      const res = await app.request(`/management-api/device-profiles/${id}`, {
        method: "PUT",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({
          name,
          formFactor: "pos",

          capabilities: [],
          kitchenScreens: { pass_monitor: { stationIds: null, zoneIds: null } },
        }),
      });
      expect(res.status).toBe(200);
      expect(await screensOf(app, id)).toEqual({
        pass_monitor: { stationIds: null, zoneIds: null, showNonPassStations: true },
      });
    });

    it("keeps a kitchen profile and its pass monitor when a PUT attempts to change kind", async () => {
      const app = mountApp();
      const name = uniqueName("Monitor");
      const monitor = { pass_monitor: { stationIds: null, zoneIds: null } };
      const created = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(kitchen(name, { kitchenScreens: monitor })),
      });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as ProfileRow;
      const asTill = (extra: Record<string, unknown> = {}) => ({
        name,
        formFactor: "pos",
        ...ordering,

        capabilities: [],
        ...extra,
      });

      const moved = await app.request(`/management-api/device-profiles/${id}`, {
        method: "PUT",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(asTill()),
      });
      expect(moved.status).toBe(400);
      expect(await moved.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "formFactor" } },
      });
      const stored = await app.request(`/management-api/device-profiles/${id}`, {
        headers: { cookie: managerCookie },
      });
      expect(((await stored.json()) as { formFactor: string }).formFactor).toBe("kds");
      expect(await screensOf(app, id)).toEqual({
        pass_monitor: { ...monitor.pass_monitor, showNonPassStations: true },
      });
    });

    it("refuses a kitchenScreens that is not a map of screens to lists", async () => {
      const app = mountApp();
      for (const kitchenScreens of [
        "station",
        null,
        [],
        { nope: { stationIds: null, zoneIds: null } },
        { station: null },
        { station: { stationIds: ["bad"], zoneIds: null } },
        { pass: { stationIds: null, zoneIds: "bad" } },
      ]) {
        const res = await app.request("/management-api/device-profiles", {
          method: "POST",
          headers: { ...JSON_HEADERS, cookie: managerCookie },
          body: JSON.stringify(kitchen(uniqueName("Bad screens"), { kitchenScreens })),
        });
        expect({ kitchenScreens, status: res.status, body: await res.json() }).toEqual({
          kitchenScreens,
          status: 400,
          body: {
            error: { code: "management.request_invalid", params: { field: "kitchenScreens" } },
          },
        });
      }
    });

    it("refuses a new till profile whose station or pass screen list is empty, and makes no profile", async () => {
      const app = mountApp();
      for (const [kitchenScreens, field] of [
        [{ station: { stationIds: [], zoneIds: null } }, "stationScreenStations"],
        [{ pass: { stationIds: null, zoneIds: [] } }, "passScreenZones"],
      ] as const) {
        const name = uniqueName("Emptied copy");
        const res = await app.request("/management-api/device-profiles", {
          method: "POST",
          headers: { ...JSON_HEADERS, cookie: managerCookie },
          body: JSON.stringify({
            name,
            formFactor: "pos",
            ...ordering,

            capabilities: ["show-station", "show-expo"],
            kitchenScreens,
          }),
        });
        expect({ status: res.status, body: await res.json() }).toEqual({
          status: 400,
          body: {
            error: { code: "device_profile.access_invalid", params: { field, reason: "empty" } },
          },
        });
        const listed = await app.request("/management-api/device-profiles", {
          headers: { cookie: managerCookie },
        });
        const { deviceProfiles } = (await listed.json()) as { deviceProfiles: ProfileRow[] };
        expect(deviceProfiles.map((row) => row.name)).not.toContain(name);
      }
    });

    it("a stale previously stored deleted zone id is refused on profile save", async () => {
      const app = mountApp();
      const { grill } = await kitchenChoices();
      const zone = await seedZone(suite.db, { name: uniqueName("Deleted profile zone") });
      const name = uniqueName("Stale pass");
      const kitchenScreens = { pass: { stationIds: [grill], zoneIds: [zone!.id] } };
      const created = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(kitchen(name, { kitchenScreens })),
      });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as ProfileRow;
      await suite.db.update(floorZones).set({ active: false }).where(eq(floorZones.id, zone!.id));
      const res = await app.request(`/management-api/device-profiles/${id}`, {
        method: "PUT",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(kitchen(uniqueName("Must not save"), { kitchenScreens })),
      });
      expect({ status: res.status, body: await res.json() }).toEqual({
        status: 400,
        body: {
          error: {
            code: "device_profile.access_invalid",
            params: { field: "passScreenZones", reason: "not_found" },
          },
        },
      });
      expect(
        (
          await suite.db
            .select({ name: deviceProfiles.name })
            .from(deviceProfiles)
            .where(eq(deviceProfiles.id, id))
        )[0]?.name,
      ).toBe(name);
      expect(await screensOf(app, id)).toEqual({
        pass: { stationIds: [grill], zoneIds: [], showNonPassStations: true },
      });
    });

    it("retained empty zone bound survives unrelated save and profile copy without widening", async () => {
      const app = mountApp();
      const { grill } = await kitchenChoices();
      const zone = await seedZone(suite.db, { name: uniqueName("Emptied zone") });
      const name = uniqueName("Empty pass");
      const created = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(
          kitchen(name, { kitchenScreens: { pass: { stationIds: [grill], zoneIds: [zone!.id] } } }),
        ),
      });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as ProfileRow;
      await suite.db
        .update(deviceProfiles)
        .set({
          kitchenViews: { pass: { stationIds: [grill], zoneIds: [], showNonPassStations: true } },
        })
        .where(eq(deviceProfiles.id, id));
      await suite.db.update(floorZones).set({ active: false }).where(eq(floorZones.id, zone!.id));
      const kitchenScreens = { pass: { stationIds: [grill], zoneIds: [] } };
      const saved = await app.request(`/management-api/device-profiles/${id}`, {
        method: "PUT",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(kitchen(name, { kitchenScreens })),
      });
      expect(saved.status).toBe(200);
      expect(await screensOf(app, id)).toEqual({
        pass: { ...kitchenScreens.pass, showNonPassStations: true },
      });
      const renamed = await app.request(`/management-api/device-profiles/${id}`, {
        method: "PUT",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(kitchen(uniqueName("Renamed empty pass"))),
      });
      expect(renamed.status).toBe(200);
      expect(await screensOf(app, id)).toEqual({
        pass: { ...kitchenScreens.pass, showNonPassStations: true },
      });
      const copied = await app.request(`/management-api/device-profiles/${id}/copy`, {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(kitchen(uniqueName("Copy"), { kitchenScreens })),
      });
      expect(copied.status).toBe(201);
      const copy = (await copied.json()) as ProfileRow;
      expect(await screensOf(app, copy.id)).toEqual({
        pass: { ...kitchenScreens.pass, showNonPassStations: true },
      });
      const [parent] = await suite.db
        .select({ views: deviceProfiles.kitchenViews })
        .from(deviceProfiles)
        .where(eq(deviceProfiles.id, copy.id));
      expect(parent!.views).toEqual({
        pass: { stationIds: [grill], zoneIds: [], showNonPassStations: true },
      });
    });

    it("profile copy refuses a printer only its body names with 400, and a missing source with 404", async () => {
      const app = mountApp();
      const base = { formFactor: "pos", capabilities: [], ...ordering };
      const created = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({ ...base, name: uniqueName("Copy printer source") }),
      });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as ProfileRow;
      const ghost = randomUUID();
      const name = uniqueName("Copy naming ghost");
      const refused = await app.request(`/management-api/device-profiles/${id}/copy`, {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({ ...base, name, receiptPrinterIds: [ghost] }),
      });
      expect({ status: refused.status, body: await refused.json() }).toEqual({
        status: 400,
        body: { error: { code: "printer.not_found", params: { id: ghost } } },
      });
      const stored = await suite.db
        .select({ id: deviceProfiles.id })
        .from(deviceProfiles)
        .where(eq(deviceProfiles.name, name));
      expect(stored).toEqual([]);
      const unknown = await app.request(`/management-api/device-profiles/${randomUUID()}/copy`, {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify({ ...base, name, receiptPrinterIds: [ghost] }),
      });
      expect({ status: unknown.status, body: await unknown.json() }).toEqual({
        status: 404,
        body: { error: { code: "device_profile.not_found", params: {} } },
      });
    });

    it("profile copy validates the live source and keeps nonempty zone and station bounds", async () => {
      const app = mountApp();
      const { grill } = await kitchenChoices();
      const screens = {
        pass: { stationIds: [grill], zoneIds: [ordering.startingZoneId] },
      };
      const created = await app.request("/management-api/device-profiles", {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(kitchen(uniqueName("Copy source"), { kitchenScreens: screens })),
      });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as ProfileRow;
      const copyName = uniqueName("Copied bounds");
      const copied = await app.request(`/management-api/device-profiles/${id}/copy`, {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: managerCookie },
        body: JSON.stringify(kitchen(copyName)),
      });
      expect(copied.status).toBe(201);
      const copy = (await copied.json()) as ProfileRow;
      expect(await screensOf(app, copy.id)).toEqual({
        ...screens,
        pass: { ...screens.pass, showNonPassStations: true },
      });
      const before = await suite.db.select({ id: deviceProfiles.id }).from(deviceProfiles);
      await suite.db
        .update(deviceProfiles)
        .set({ retiredAt: new Date().toISOString() })
        .where(eq(deviceProfiles.id, id));
      for (const sourceId of [id, randomUUID(), "bad-id"]) {
        const refused = await app.request(`/management-api/device-profiles/${sourceId}/copy`, {
          method: "POST",
          headers: { ...JSON_HEADERS, cookie: managerCookie },
          body: JSON.stringify(kitchen(uniqueName("Invalid source"))),
        });
        expect({ status: refused.status, body: await refused.json() }).toEqual({
          status: 404,
          body: { error: { code: "device_profile.not_found", params: {} } },
        });
      }
      expect(await suite.db.select({ id: deviceProfiles.id }).from(deviceProfiles)).toEqual(before);
      const staffCookie = await login(app, STAFF_EMAIL);
      const forbidden = await app.request(`/management-api/device-profiles/${copy.id}/copy`, {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie: staffCookie },
        body: JSON.stringify(kitchen(uniqueName("Forbidden copy"))),
      });
      expect(forbidden.status).toBe(403);
      expect(await suite.db.select({ id: deviceProfiles.id }).from(deviceProfiles)).toEqual(before);
    });

    it("refuses the kitchen screens to a staff session", async () => {
      const app = mountApp();
      const staffCookie = await login(app, STAFF_EMAIL);
      const res = await app.request("/management-api/device-profile-kitchen-screens", {
        headers: { cookie: staffCookie },
      });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    });

    describe("A773 pass display policy", () => {
      const every = { stationIds: null, zoneIds: null };

      it.each(["station", "pass", "pass_monitor"] as const)(
        "stores %s display policy on POST and PUT",
        async (kind) => {
          const app = mountApp();
          const name = uniqueName("Display");
          const screens = (show: boolean) => ({
            [kind]: kind === "station" ? every : { ...every, showNonPassStations: show },
          });
          const created = await app.request("/management-api/device-profiles", {
            method: "POST",
            headers: { ...JSON_HEADERS, cookie: managerCookie },
            body: JSON.stringify(kitchen(name, { kitchenScreens: screens(false) })),
          });
          expect(created.status).toBe(201);
          const { id } = (await created.json()) as ProfileRow;
          expect(await screensOf(app, id)).toEqual(screens(false));
          const updated = await app.request(`/management-api/device-profiles/${id}`, {
            method: "PUT",
            headers: { ...JSON_HEADERS, cookie: managerCookie },
            body: JSON.stringify(kitchen(name, { kitchenScreens: screens(true) })),
          });
          expect(updated.status).toBe(200);
          expect(await screensOf(app, id)).toEqual(screens(true));
        },
      );

      it("refuses showNonPassStations on a station entry, as a string or as null, writing nothing", async () => {
        const app = mountApp();
        const name = uniqueName("Display kept");
        const stored = { pass: { ...every, showNonPassStations: false } };
        const created = await app.request("/management-api/device-profiles", {
          method: "POST",
          headers: { ...JSON_HEADERS, cookie: managerCookie },
          body: JSON.stringify(kitchen(name, { kitchenScreens: stored })),
        });
        expect(created.status).toBe(201);
        const { id } = (await created.json()) as ProfileRow;
        const refusal = {
          status: 400,
          body: {
            error: { code: "management.request_invalid", params: { field: "kitchenScreens" } },
          },
        };
        for (const kitchenScreens of [
          { station: { ...every, showNonPassStations: true } },
          { station: { ...every, showNonPassStations: false } },
          { pass: { ...every, showNonPassStations: "false" } },
          { pass: { ...every, showNonPassStations: null } },
          { pass_monitor: { ...every, showNonPassStations: 0 } },
        ]) {
          const refusedName = uniqueName("Refused display");
          const posted = await app.request("/management-api/device-profiles", {
            method: "POST",
            headers: { ...JSON_HEADERS, cookie: managerCookie },
            body: JSON.stringify(kitchen(refusedName, { kitchenScreens })),
          });
          expect({ kitchenScreens, status: posted.status, body: await posted.json() }).toEqual({
            kitchenScreens,
            ...refusal,
          });
          const put = await app.request(`/management-api/device-profiles/${id}`, {
            method: "PUT",
            headers: { ...JSON_HEADERS, cookie: managerCookie },
            body: JSON.stringify(kitchen(refusedName, { kitchenScreens })),
          });
          expect({ kitchenScreens, status: put.status, body: await put.json() }).toEqual({
            kitchenScreens,
            ...refusal,
          });
          expect(
            await suite.db
              .select({ id: deviceProfiles.id })
              .from(deviceProfiles)
              .where(eq(deviceProfiles.name, refusedName)),
          ).toEqual([]);
        }
        expect(
          (
            await suite.db
              .select({ name: deviceProfiles.name })
              .from(deviceProfiles)
              .where(eq(deviceProfiles.id, id))
          )[0]?.name,
        ).toBe(name);
        expect(await screensOf(app, id)).toEqual(stored);
      });

      it("refuses a staff session's change of the value 403, leaving it", async () => {
        const app = mountApp();
        const name = uniqueName("Display staff");
        const stored = { pass: { ...every, showNonPassStations: false } };
        const created = await app.request("/management-api/device-profiles", {
          method: "POST",
          headers: { ...JSON_HEADERS, cookie: managerCookie },
          body: JSON.stringify(kitchen(name, { kitchenScreens: stored })),
        });
        const { id } = (await created.json()) as ProfileRow;
        const staffCookie = await login(app, STAFF_EMAIL);
        const res = await app.request(`/management-api/device-profiles/${id}`, {
          method: "PUT",
          headers: { ...JSON_HEADERS, cookie: staffCookie },
          body: JSON.stringify(
            kitchen(name, { kitchenScreens: { pass: { ...every, showNonPassStations: true } } }),
          ),
        });
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({
          error: { code: "authorization.not_permitted" },
        });
        expect(await screensOf(app, id)).toEqual(stored);
      });
    });

    it("no longer serves the station and watcher lists", async () => {
      const app = mountApp();
      const res = await app.request("/management-api/device-profile-kitchen-lists", {
        headers: { cookie: managerCookie },
      });
      expect(res.status).toBe(404);
    });
  });

  it("refuses the device-profile routes unauthenticated with 401", async () => {
    const app = mountApp();
    const res = await app.request("/management-api/device-profiles");
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management_session.required" },
    });
  });
});

describe("Management API — a device profile's home layouts", () => {
  it("no longer serves a profile's home layout routes", async () => {
    const app = mountApp();
    const cookie = await login(app, MANAGER_EMAIL);
    const created = await app.request("/management-api/device-profiles", {
      method: "POST",
      headers: { ...JSON_HEADERS, cookie },
      body: JSON.stringify({
        name: uniqueName("Handheld"),
        formFactor: "pos",
        ...ordering,

        capabilities: [],
      }),
    });
    expect(created.status).toBe(201);
    const profile = ((await created.json()) as ProfileRow).id;
    const menuId = await withTransaction(
      suite.db,
      async (tx) => (await createMenu(tx, { name: uniqueName("Menu") })).id,
    );
    const path = `/management-api/device-profiles/${profile}/home-layouts`;
    const listed = await app.request(path, { headers: { cookie } });
    expect(listed.status).toBe(404);
    const saved = await app.request(`${path}/${menuId}`, {
      method: "PUT",
      headers: { ...JSON_HEADERS, cookie },
      body: JSON.stringify({ layoutId: null }),
    });
    expect(saved.status).toBe(404);
  });
});

describe("Management API — who and where a device profile serves (W97)", () => {
  type Detail = ProfileRow & {
    startingScreen: string | null;
    departmentId: string | null;
    allowedZoneIds: string[] | null;
    startingZoneId: string | null;
    admittedStaffRoleIds: string[];
  };
  let EVERY_ROLE: string[];
  let waiter: string;
  let chef: string;
  let supervisorJob: string;
  let managerJob: string;

  let cookie: string;
  /** A second zone of the counter's department, and a department of its own with one zone. */
  let place: { terrace: string; deli: string; deliCounter: string };

  beforeAll(async () => {
    await setupVenueOnce();
    cookie = await login(mountApp(), MANAGER_EMAIL);
    place = await withTransaction(suite.db, async (tx) => {
      const terrace = await createServiceZone(tx, {
        name: uniqueName("Terrace"),
        departmentId: ordering.departmentId,
      });
      const deli = await createDepartment(tx, {
        name: uniqueName("Deli"),
      });
      const deliCounter = await createServiceZone(tx, {
        name: uniqueName("Deli counter"),
        departmentId: deli.id,
      });
      return { terrace: terrace.id, deli: deli.id, deliCounter: deliCounter.id };
    });
    const jobs = await suite.db
      .insert(staffRoles)
      .values([
        { name: "Waiter" },
        { name: "Chef" },
        { name: "Service lead" },
        { name: "Manager on duty" },
      ])
      .returning();
    [waiter, chef, supervisorJob, managerJob] = jobs.map((role) => role.id) as [
      string,
      string,
      string,
      string,
    ];
    EVERY_ROLE = await visibleJobs();
  });

  async function send(
    method: "POST" | "PUT",
    body: Record<string, unknown>,
    id?: string,
    admission: TradingAdmission | null = testTradingAdmission(),
  ): Promise<{ status: number; body: unknown }> {
    const res = await mountApp(admission ?? undefined).request(
      id === undefined
        ? "/management-api/device-profiles"
        : `/management-api/device-profiles/${id}`,
      { method, headers: { ...JSON_HEADERS, cookie }, body: JSON.stringify(body) },
    );
    return { status: res.status, body: await res.json() };
  }

  async function read(id: string): Promise<Detail> {
    const res = await mountApp().request(`/management-api/device-profiles/${id}`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    return (await res.json()) as Detail;
  }

  it("the copy route keeps source job ticks when the body omits them", async () => {
    for (const selected of [[], [waiter]]) {
      const source = await send(
        "POST",
        handheld(uniqueName("Copy source"), { ...ordering, admittedStaffRoleIds: selected }),
      );
      expect(source.status).toBe(201);
      const res = await mountApp().request(
        `/management-api/device-profiles/${(source.body as Detail).id}/copy`,
        {
          method: "POST",
          headers: { ...JSON_HEADERS, cookie },
          body: JSON.stringify(handheld(uniqueName("Copy"), ordering)),
        },
      );
      expect(res.status).toBe(201);
      expect(((await res.json()) as Detail).admittedStaffRoleIds).toEqual(selected);
    }
  });

  it("saves an empty job selection and refuses duplicate job ids", async () => {
    const created = await send(
      "POST",
      handheld(uniqueName("Job profile"), { ...ordering, admittedStaffRoleIds: [] }),
    );
    expect(created.status).toBe(201);
    expect((await read((created.body as Detail).id)).admittedStaffRoleIds).toEqual([]);
    const id = randomUUID();
    expect(
      await send(
        "POST",
        handheld(uniqueName("Duplicate jobs"), { ...ordering, admittedStaffRoleIds: [id, id] }),
      ),
    ).toEqual({
      status: 400,
      body: {
        error: { code: "management.request_invalid", params: { field: "admittedStaffRoleIds" } },
      },
    });
  });

  async function listed(id: string): Promise<Detail | undefined> {
    const res = await mountApp().request("/management-api/device-profiles", {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const { deviceProfiles } = (await res.json()) as { deviceProfiles: Detail[] };
    return deviceProfiles.find((profile) => profile.id === id);
  }

  const handheld = (name: string, extra: Record<string, unknown> = {}) => ({
    name,
    formFactor: "pos",

    capabilities: ["take-orders", "take-cash", "show-schedule"],
    ...extra,
  });

  describe("profile readers", () => {
    const clear = { readerIds: [], defaultReaderId: null };

    it("stores readers on create, rolls back a rename with a bad default and clears both together", async () => {
      const [bar, patio] = await suite.db
        .insert(cardReaders)
        .values(
          ["Bar", "Patio"].map((name) => ({
            name: uniqueName(name),
            provider: "stripe",
            providerRef: randomUUID(),
          })),
        )
        .returning({ id: cardReaders.id });
      const name = uniqueName("Bar profile");
      const ids = [patio!.id, bar!.id];
      const created = await send(
        "POST",
        handheld(name, { ...ordering, readerIds: ids, defaultReaderId: bar!.id }),
      );
      expect(created.status).toBe(201);
      const { id } = created.body as Detail;
      const stored = async () =>
        (
          await suite.db
            .select({ name: deviceProfiles.name, readers: deviceProfiles.cardReaders })
            .from(deviceProfiles)
            .where(eq(deviceProfiles.id, id))
        )[0];
      const original = { name, readers: { ids, defaultId: bar!.id } };
      expect(await stored()).toEqual(original);
      const rename = uniqueName("Garden");
      expect(
        await send("PUT", { name: rename, readerIds: [patio!.id], defaultReaderId: bar!.id }, id),
      ).toEqual({
        status: 400,
        body: {
          error: {
            code: "device_profile.invalid",
            params: { reason: "default_not_listed", field: "defaultReaderId" },
          },
        },
      });
      expect(await stored()).toEqual(original);
      expect((await send("PUT", { name: rename }, id)).status).toBe(200);
      expect(await stored()).toEqual({ ...original, name: rename });
      expect((await send("PUT", clear, id)).status).toBe(200);
      expect(await stored()).toEqual({ name: rename, readers: { ids: [], defaultId: null } });
    });

    const missing = randomUUID();
    it("refuses a deleted reader on edit and keeps the saved list and name", async () => {
      const [kept, deleted] = await suite.db
        .insert(cardReaders)
        .values(
          [null, new Date().toISOString()].map((deletedAt) => ({
            name: uniqueName("Reader"),
            provider: "stripe",
            providerRef: randomUUID(),
            deletedAt,
          })),
        )
        .returning({ id: cardReaders.id });
      const name = uniqueName("Counter");
      const created = await send(
        "POST",
        handheld(name, {
          ...ordering,
          readerIds: [kept!.id],
          defaultReaderId: kept!.id,
        }),
      );
      expect(created.status).toBe(201);
      const { id } = created.body as Detail;
      for (const bad of [deleted!.id, missing]) {
        expect(
          await send(
            "PUT",
            {
              name: uniqueName("Patio"),
              readerIds: [kept!.id, bad],
              defaultReaderId: kept!.id,
            },
            id,
          ),
        ).toEqual({
          status: 400,
          body: { error: { code: "reader.not_found", params: { id: bad } } },
        });
      }
      expect(
        await suite.db
          .select({ name: deviceProfiles.name, readers: deviceProfiles.cardReaders })
          .from(deviceProfiles)
          .where(eq(deviceProfiles.id, id)),
      ).toEqual([{ name, readers: { ids: [kept!.id], defaultId: kept!.id } }]);
      expect(await send("PUT", { ...clear, readerIds: [missing] }, randomUUID())).toMatchObject({
        status: 404,
        body: { error: { code: "device_profile.not_found" } },
      });
    });

    it.each([
      [{ readerIds: [] }, "management.request_invalid", { field: "defaultReaderId" }],
      [{ defaultReaderId: null }, "management.request_invalid", { field: "readerIds" }],
      [
        { ...clear, readerIds: [missing, missing] },
        "management.request_invalid",
        { field: "readerIds" },
      ],
      [{ ...clear, readerIds: [missing] }, "reader.not_found", { id: missing }],
      [
        { ...clear, defaultReaderId: missing },
        "device_profile.invalid",
        { field: "defaultReaderId", reason: "default_not_listed" },
      ],
    ] as const)("refuses %j without creating the profile", async (fields, code, params) => {
      const name = uniqueName("Invalid reader");
      expect(await send("POST", handheld(name, { ...ordering, ...fields }))).toMatchObject({
        status: 400,
        body: { error: { code, params } },
      });
      expect(
        await suite.db.select().from(deviceProfiles).where(eq(deviceProfiles.name, name)),
      ).toEqual([]);
    });

    it.each(["blocked trading", "missing permission"])(
      "checks %s even on a clear, but allows a rename",
      async (reason) => {
        const name = uniqueName("Till");
        const created = await send("POST", handheld(name, ordering));
        expect(created.status).toBe(201);
        const { id } = created.body as Detail;
        const [role] = await suite.db.select().from(roles).where(eq(roles.builtInKey, "manager"));
        const blocked = reason === "blocked trading";
        const admission = blocked ? null : testTradingAdmission();
        try {
          if (!blocked)
            await withTransaction(suite.db, (tx) =>
              removeBuiltInPermissionForTest(tx, "manager", "hardware.manage"),
            );
          const rename = uniqueName("Side");
          const refusal = blocked
            ? { status: 409, body: { error: { code: "venue.time_zone_not_ready" } } }
            : { status: 403, body: { error: { code: "authorization.not_permitted" } } };
          expect(
            await send("POST", handheld(rename, { ...ordering, ...clear }), undefined, admission),
          ).toMatchObject(refusal);
          expect(await send("PUT", { name: rename, ...clear }, id, admission)).toMatchObject(
            refusal,
          );
          expect((await read(id)).name).toBe(name);
          expect((await send("PUT", { name: rename }, id, admission)).status).toBe(200);
          expect((await read(id)).name).toBe(rename);
        } finally {
          if (!blocked)
            await suite.db
              .update(roles)
              .set({ permissions: role!.permissions })
              .where(eq(roles.id, role!.id));
        }
      },
    );
  });

  it("stores and reads back where an ordering profile serves, who signs in, its actions, screens and starting screen", async () => {
    const name = uniqueName("Terrace handheld");
    const created = await send(
      "POST",
      handheld(name, {
        departmentId: ordering.departmentId,
        allowedZoneIds: [place.terrace],
        startingZoneId: place.terrace,
        admittedStaffRoleIds: [waiter, chef],
        startingScreen: "show-schedule",
      }),
    );
    expect(created.status).toBe(201);
    const id = (created.body as Detail).id;
    const expected: Detail = {
      id,
      name,
      formFactor: "pos",

      capabilities: ["take-orders", "take-cash", "show-schedule"],
      inactivityTimeoutSeconds: null,
      startingScreen: "show-schedule",
      receiptPrinterIds: [],
      paymentSlipPrinterIds: [],
      cashDrawerPrinterIds: [],
      receiptPrinterDefaultId: null,
      paymentSlipPrinterDefaultId: null,
      cashDrawerPrinterDefaultId: null,
      invoicePrinterIds: [],
      invoicePrinterDefaultId: null,
      departmentId: ordering.departmentId,
      allowedZoneIds: [place.terrace],
      startingZoneId: place.terrace,
      admittedStaffRoleIds: [chef, waiter],
    };
    expect(created.body).toEqual(expected);
    expect(await read(id)).toEqual(expected);
    expect(await listed(id)).toEqual(expected);
  });

  it("replaces them with a PUT, and a PUT that names none of them keeps them", async () => {
    const name = uniqueName("Replaced");
    const created = await send(
      "POST",
      handheld(name, {
        ...ordering,
        admittedStaffRoleIds: [waiter],
        startingScreen: "show-schedule",
      }),
    );
    const id = (created.body as Detail).id;
    const replaced = await send(
      "PUT",
      handheld(name, {
        capabilities: ["take-orders", "show-expo"],
        departmentId: place.deli,
        startingZoneId: place.deliCounter,
        admittedStaffRoleIds: [supervisorJob, managerJob],
        startingScreen: "show-expo",
      }),
      id,
    );
    expect(replaced.status).toBe(200);
    const after = {
      capabilities: ["take-orders", "show-expo"],
      startingScreen: "show-expo",
      departmentId: place.deli,
      allowedZoneIds: null,
      startingZoneId: place.deliCounter,
      admittedStaffRoleIds: [managerJob, supervisorJob],
    };
    expect(await read(id)).toMatchObject(after);

    const kept = await send(
      "PUT",
      handheld(name, { capabilities: ["take-orders", "show-expo"] }),
      id,
    );
    expect(kept.status).toBe(200);
    expect(await read(id)).toMatchObject(after);
  });

  it("takes an omitted zone list, job selection and starting screen as every zone, every current job and none, and an explicit null the same", async () => {
    for (const extra of [{}, { allowedZoneIds: null, startingScreen: null }]) {
      const created = await send(
        "POST",
        handheld(uniqueName("Defaults"), { ...ordering, ...extra }),
      );
      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({
        departmentId: ordering.departmentId,
        allowedZoneIds: null,
        startingZoneId: ordering.startingZoneId,
        admittedStaffRoleIds: EVERY_ROLE,
        startingScreen: null,
      });
    }
  });

  it("keeps each scope field a PUT omits, and widens to every zone only on an explicit null", async () => {
    const name = uniqueName("Terrace only");
    const created = await send(
      "POST",
      handheld(name, {
        departmentId: ordering.departmentId,
        allowedZoneIds: [place.terrace],
        startingZoneId: place.terrace,
      }),
    );
    const id = (created.body as Detail).id;
    const narrowed = {
      departmentId: ordering.departmentId,
      allowedZoneIds: [place.terrace],
      startingZoneId: place.terrace,
    };
    for (const partial of [
      { departmentId: ordering.departmentId, startingZoneId: place.terrace },
      { startingZoneId: place.terrace },
      { departmentId: ordering.departmentId },
    ]) {
      const res = await send("PUT", handheld(name, partial), id);
      expect({ partial, status: res.status }).toEqual({ partial, status: 200 });
      expect(await read(id)).toMatchObject(narrowed);
    }
    await send("PUT", handheld(name, { allowedZoneIds: null }), id);
    expect(await read(id)).toMatchObject({ ...narrowed, allowedZoneIds: null });
  });

  it("refuses a PUT that moves a narrowed profile to another department without naming its zones, and keeps what was stored", async () => {
    const name = uniqueName("Moved department");
    const created = await send(
      "POST",
      handheld(name, {
        departmentId: ordering.departmentId,
        allowedZoneIds: [place.terrace],
        startingZoneId: place.terrace,
      }),
    );
    const id = (created.body as Detail).id;
    const before = await read(id);

    const res = await send(
      "PUT",
      handheld(name, { departmentId: place.deli, startingZoneId: place.deliCounter }),
      id,
    );

    expect(res).toEqual({
      status: 400,
      body: {
        error: {
          code: "device_profile.access_invalid",
          params: expect.objectContaining({ field: "allowedZoneIds" }),
        },
      },
    });
    expect(await read(id)).toEqual(before);
  });

  it("keeps a starting screen a PUT omits, and clears it on an explicit null", async () => {
    const name = uniqueName("Start screen");
    const created = await send(
      "POST",
      handheld(name, { ...ordering, startingScreen: "show-schedule" }),
    );
    const id = (created.body as Detail).id;
    await send("PUT", handheld(name), id);
    expect((await read(id)).startingScreen).toBe("show-schedule");
    await send("PUT", handheld(name, { startingScreen: null }), id);
    expect((await read(id)).startingScreen).toBeNull();
  });

  it("refuses a profile that takes orders without a department, omitted or null, naming the field", async () => {
    for (const extra of [
      {},
      { departmentId: null },
      { departmentId: null, startingZoneId: null },
    ]) {
      const name = uniqueName("No department");
      expect(await send("POST", handheld(name, extra))).toEqual({
        status: 400,
        body: {
          error: {
            code: "device_profile.access_invalid",
            params: { field: "departmentId", reason: "required" },
          },
        },
      });
      const res = await mountApp().request("/management-api/device-profiles", {
        headers: { cookie },
      });
      const { deviceProfiles } = (await res.json()) as { deviceProfiles: Detail[] };
      expect(deviceProfiles.some((profile) => profile.name === name)).toBe(false);
    }
    const created = await send("POST", handheld(uniqueName("Had one"), ordering));
    const id = (created.body as Detail).id;
    expect(await send("PUT", handheld(uniqueName("Lost it"), { departmentId: null }), id)).toEqual({
      status: 400,
      body: {
        error: {
          code: "device_profile.access_invalid",
          params: { field: "departmentId", reason: "required" },
        },
      },
    });
    expect((await read(id)).departmentId).toBe(ordering.departmentId);
  });

  it("refuses an unknown department, a zone of another department and an unknown job role, naming the field, and leaves the stored profile as it was", async () => {
    const name = uniqueName("Kept policy");
    const created = await send(
      "POST",
      handheld(name, {
        ...ordering,
        admittedStaffRoleIds: [waiter],
      }),
    );
    const id = (created.body as Detail).id;
    const before = await read(id);
    const refusals = [
      [
        { departmentId: randomUUID(), startingZoneId: place.terrace },
        "device_profile.access_invalid",
        { field: "departmentId", reason: "not_found" },
      ],
      [
        { ...ordering, allowedZoneIds: [ordering.startingZoneId, place.deliCounter] },
        "device_profile.access_invalid",
        { field: "allowedZoneIds", reason: "outside_department" },
      ],
      [
        { departmentId: ordering.departmentId, startingZoneId: place.deliCounter },
        "device_profile.access_invalid",
        { field: "startingZoneId", reason: "outside_department" },
      ],
      [
        {
          departmentId: place.deli,
          startingZoneId: place.deliCounter,
          admittedStaffRoleIds: [randomUUID()],
        },
        "device_profile.admission_invalid",
        { field: "admittedStaffRoleIds", reason: "not_found" },
      ],
    ] as const;
    for (const [extra, code, params] of refusals) {
      const res = await send(
        "PUT",
        handheld(uniqueName("Refused"), { capabilities: ["take-orders"], ...extra }),
        id,
      );
      expect({ extra, ...res }).toEqual({
        extra,
        status: 400,
        body: { error: { code, params: expect.objectContaining(params) } },
      });
      expect(await read(id)).toEqual(before);
    }
  });

  it("refuses a malformed scope, job selection or starting screen, naming the field", async () => {
    const twice = randomUUID();
    const cases = [
      ["departmentId", { departmentId: "not-a-uuid", startingZoneId: ordering.startingZoneId }],
      ["departmentId", { departmentId: 7, startingZoneId: ordering.startingZoneId }],
      ["allowedZoneIds", { ...ordering, allowedZoneIds: "every" }],
      ["allowedZoneIds", { ...ordering, allowedZoneIds: [twice, twice] }],
      ["startingZoneId", { departmentId: ordering.departmentId, startingZoneId: ["x"] }],
      ["admittedStaffRoleIds", { ...ordering, admittedStaffRoleIds: "staff" }],
      ["admittedStaffRoleIds", { ...ordering, admittedStaffRoleIds: ["chef"] }],
      ["admittedStaffRoleIds", { ...ordering, admittedStaffRoleIds: [twice, twice] }],
      ["admittedStaffRoleIds", { ...ordering, admittedStaffRoleIds: null }],
    ] as const;
    for (const [field, extra] of cases) {
      expect({ field, ...(await send("POST", handheld(uniqueName("Bad"), extra))) }).toEqual({
        field,
        status: 400,
        body: { error: { code: "management.request_invalid", params: { field } } },
      });
    }
    expect(
      await send(
        "POST",
        handheld(uniqueName("Bad start"), { ...ordering, startingScreen: "show-expo" }),
      ),
    ).toEqual({
      status: 400,
      body: {
        error: { code: "device_profile.invalid", params: { reason: "bad_starting_screen" } },
      },
    });
  });

  it("refuses a kitchen display payment and drawer actions and a department, and stores none", async () => {
    for (const action of [
      "take-cash",
      "integrated-card-payment",
      "hand-keyed-card-payment",
      "open-cash-drawer",
    ]) {
      expect({
        action,
        ...(await send("POST", {
          name: uniqueName("Kitchen"),
          formFactor: "kds",

          capabilities: [action],
        })),
      }).toEqual({
        action,
        status: 400,
        body: {
          error: { code: "device_profile.invalid", params: { reason: "shared_display_action" } },
        },
      });
    }
    const taking = await send("POST", {
      name: uniqueName("Kitchen pass"),
      formFactor: "kds",

      capabilities: ["take-orders", "hand-over-orders"],
    });
    expect(taking.status).toBe(201);
    expect(taking.body).toMatchObject({
      capabilities: ["take-orders", "hand-over-orders"],
    });
    const kitchen = {
      formFactor: "kds",

      capabilities: ["prepare-orders"],
    };
    expect(await send("POST", { ...kitchen, name: uniqueName("Kitchen"), ...ordering })).toEqual({
      status: 400,
      body: {
        error: {
          code: "device_profile.access_invalid",
          params: { field: "departmentId", reason: "shared_display" },
        },
      },
    });
    const created = await send("POST", { ...kitchen, name: uniqueName("Kitchen") });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      departmentId: null,
      allowedZoneIds: null,
      startingZoneId: null,
    });
  });

  it("keeps a till's kind and service scope when a PUT tries to make it a kitchen display", async () => {
    const name = uniqueName("Till stays a till");
    const created = await send("POST", handheld(name, ordering));
    const id = (created.body as Detail).id;
    const before = await read(id);
    const res = await send(
      "PUT",
      { name, formFactor: "kds", capabilities: ["prepare-orders"] },
      id,
    );
    expect(res).toEqual({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field: "formFactor" } } },
    });
    expect(await read(id)).toEqual(before);
    const renamed = await send("PUT", handheld(`${name} renamed`, ordering), id);
    expect(renamed.status).toBe(200);
    expect(await read(id)).toMatchObject({ name: `${name} renamed`, formFactor: "pos" });
  });

  it("refuses job roles on kitchen creation and copy", async () => {
    const kitchen = { formFactor: "kds", capabilities: ["prepare-orders"] };
    const refusedName = uniqueName("Kitchen jobs");
    expect(
      await send("POST", { ...kitchen, name: refusedName, admittedStaffRoleIds: [waiter] }),
    ).toEqual({
      status: 400,
      body: {
        error: {
          code: "device_profile.admission_invalid",
          params: { field: "admittedStaffRoleIds", reason: "shared_display" },
        },
      },
    });
    const all = await mountApp().request("/management-api/device-profiles", {
      headers: { cookie },
    });
    const { deviceProfiles: profiles } = (await all.json()) as { deviceProfiles: Detail[] };
    expect(profiles.map((profile) => profile.name)).not.toContain(refusedName);

    for (const extra of [{ admittedStaffRoleIds: [] }, {}]) {
      const created = await send("POST", { ...kitchen, name: uniqueName("Kitchen"), ...extra });
      expect(created.status).toBe(201);
      expect((await read((created.body as Detail).id)).admittedStaffRoleIds).toEqual([]);
    }

    const source = await send("POST", { ...kitchen, name: uniqueName("Kitchen source") });
    const copyUrl = `/management-api/device-profiles/${(source.body as Detail).id}/copy`;
    const copy = (body: object) =>
      mountApp().request(copyUrl, {
        method: "POST",
        headers: { ...JSON_HEADERS, cookie },
        body: JSON.stringify(body),
      });
    const refused = await copy({
      ...kitchen,
      name: uniqueName("Kitchen copy"),
      admittedStaffRoleIds: [waiter],
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: {
        code: "device_profile.admission_invalid",
        params: { field: "admittedStaffRoleIds", reason: "shared_display" },
      },
    });
    const copied = await copy({ ...kitchen, name: uniqueName("Kitchen copy") });
    expect(copied.status).toBe(201);
    expect(await read(((await copied.json()) as Detail).id)).toMatchObject({
      formFactor: "kds",
      admittedStaffRoleIds: [],
    });

    const [stored] = await seedDeviceProfiles(suite.db, {
      name: uniqueName("Stored kitchen"),
      formFactor: "kds",
      capabilities: ["prepare-orders"],
      admitted: [waiter],
    });
    expect((await read(stored!.id)).admittedStaffRoleIds).toEqual([]);
    expect((await listed(stored!.id))!.admittedStaffRoleIds).toEqual([]);
  });

  it.each(["pos", "kds"] as const)(
    "refuses to copy a %s profile into a different kind",
    async (kind) => {
      const name = uniqueName("Different kind copy");
      const kitchen = { name, formFactor: "kds" as const, capabilities: ["prepare-orders"] };
      const till = handheld(name, ordering);
      const source = await send("POST", {
        ...(kind === "kds" ? kitchen : till),
        name: uniqueName("Copy source"),
      });
      expect(source.status).toBe(201);
      const copied = await mountApp().request(
        `/management-api/device-profiles/${(source.body as Detail).id}/copy`,
        {
          method: "POST",
          headers: { ...JSON_HEADERS, cookie },
          body: JSON.stringify(kind === "kds" ? till : kitchen),
        },
      );
      expect(copied.status).toBe(400);
      expect(await copied.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "formFactor" } },
      });
      expect(
        await suite.db.select().from(deviceProfiles).where(eq(deviceProfiles.name, name)),
      ).toEqual([]);
    },
  );

  it("reads back a zone switched off since it was chosen, so the manager sees what is stored", async () => {
    const spare = await withTransaction(suite.db, (tx) =>
      createServiceZone(tx, {
        name: uniqueName("Spare"),
        departmentId: ordering.departmentId,
      }),
    );
    const created = await send(
      "POST",
      handheld(uniqueName("Spare zone"), {
        ...ordering,
        allowedZoneIds: [ordering.startingZoneId, spare.id],
      }),
    );
    const id = (created.body as Detail).id;
    await withTransaction(suite.db, async (tx) =>
      tx.execute(sql`update floor_zones set active = false where id = ${spare.id}`),
    );
    expect((await read(id)).allowedZoneIds).toEqual(
      expect.arrayContaining([ordering.startingZoneId, spare.id]),
    );
  });
});
