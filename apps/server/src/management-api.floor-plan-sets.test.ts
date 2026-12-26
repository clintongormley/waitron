import { setPhonePaymentForTest, setTipsForTest } from "./testing/payment-settings.js";
import { readPaymentsSettings } from "@waitron/payments";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { removeBuiltInPermissionForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { bookings } from "@waitron/bookings";
import { resetZone } from "./floor-today-store.js";
import {
  diningTables,
  parties,
  partyTables,
  personRoles,
  printers,
  printJobs,
  roles,
  withTransaction,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { seedPerson, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";

import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import { nodeId } from "@waitron/shared";
import { createDepartment, createServiceZone, addFloorPlanSet } from "@waitron/venue-service";
import type { SavedLayout, ZonePlanSave } from "./floor-plan.js";
import type { Logger } from "./logger.js";
import { mountManagementApi } from "./management-api.js";
import { TABLE_LABEL_NOTE } from "./i18n/table-label.js";
import { drawTableLabels } from "./table-label.js";
import { opensDrawer } from "./testing/decode-ticket.js";
import { ALL_MODULES, enabledTableRemovals } from "./modules.js";
import { TOTP_KEY_RING } from "./testing/authenticator.js";
import { setsDepartment } from "./testing/floor-today-venue.js";

import type { TradingContext } from "./trading-context.js";

const PASSWORD = "correct horse";
const MANAGER_EMAIL = "manager@x.com";
const STAFF_EMAIL = "clerk@x.com";
const PLACE = { x: 0, y: 0, width: 8, height: 8, shape: "rect" as const, rotation: 0 };

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
});

const invoiceEmailAvailable = vi.fn(async () => true);
const isPrimary = vi.fn(() => true);
const customerMenuStatus =
  vi.fn<() => Promise<import("./cloud-customer-menu.js").CustomerMenuCloudStatus>>();
const noopLog: Logger = () => {};

async function provisionVenue(): Promise<TradingContext> {
  const venue = await applyVenue(
    planVenue(
      {
        country: "ES",
        taxId: "75000001K",
        legalName: "Deli Test SL",
        name: "Main room",
        fiscalTerritory: "ES-common",
        invoiceLocales: ["es-ES"],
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
  await withTransaction(suite.db, async (tx) => {
    for (const [displayName, email, role] of [
      ["The Manager", MANAGER_EMAIL, "manager"],
      ["The Clerk", STAFF_EMAIL, "staff"],
    ] as const) {
      await seedPersons(tx, {
        displayName,
        email,
        pinHash: fixturePinHash("1234"),
        passwordHash: fixturePasswordHash(PASSWORD),
        role,
      });
    }
    await removeBuiltInPermissionForTest(tx, "manager", "menu.manage");
  });
  return {
    nodeId: nodeId(venue.nodeId),
    locale: "es-ES",
    simplifiedInvoiceLimit: null,
  };
}

/** A department with one zone and one set. */
async function setAndZone(orderStart?: "counter"): Promise<{ setId: string; zoneId: string }> {
  return withTransaction(suite.db, async (tx) => {
    const dept = await createDepartment(tx, {
      name: `Dept-${randomUUID().slice(0, 6)}`,
      orderStart: "table",
    });
    const zone = await createServiceZone(tx, {
      name: `Inside-${randomUUID().slice(0, 6)}`,
      departmentId: dept.id,
      orderStart,
    });

    const set = { id: await addFloorPlanSet(tx, { departmentId: dept.id, name: "Dinner" }) };
    return { setId: set!.id, zoneId: zone.id };
  });
}

let app: Hono;
let cfg: TradingContext;
let managerCookie: string;
let staffCookie: string;

async function login(email: string): Promise<string> {
  const res = await app.request("/management-api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

beforeAll(async () => {
  cfg = await provisionVenue();
  app = new Hono();
  mountManagementApi(
    app,
    {
      db: suite.db,
      cfg: { nodeId: cfg.nodeId },
      venueCfg: cfg,
      invoiceEmailAvailable,
      tableCodeCloud: { isPrimary, status: customerMenuStatus },
      secureCookies: false,
      rpId: "localhost",
      origin: "http://localhost",
      credentialKeyRing: TOTP_KEY_RING,
      tableRemovals: enabledTableRemovals(ALL_MODULES),
    },
    noopLog,
  );
  managerCookie = await login(MANAGER_EMAIL);
  staffCookie = await login(STAFF_EMAIL);
});

function layout(at: { setId: string; zoneId: string }, init: RequestInit, cookie: string) {
  return app.request(`/management-api/floor-plan-sets/${at.setId}/zones/${at.zoneId}/floor-plan`, {
    ...init,
    headers: { "content-type": "application/json", cookie },
  });
}

async function saveTables(
  at: { setId: string; zoneId: string },
  revision: number,
  labels: string[],
  ids: Record<string, string> = {},
) {
  const tables = labels.map((label, x) => ({
    key: label,
    id: ids[label],
    label,
    shortName: label.slice(0, 2),
    seats: 4,
    fixed: false,
    partKeys: [],
    placement: { ...PLACE, x: x * 12 },
  }));
  const response = await layout(
    at,
    { method: "PUT", body: JSON.stringify({ revision, tables }) },
    managerCookie,
  );
  const result = (await response.json()) as SavedLayout;
  expect(response.status, JSON.stringify(result)).toBe(200);
  return result;
}

describe("/management-api/floor-plan-sets/:setId/zones/:zoneId/floor-plan", () => {
  it("saves a set's layout and reads it back", async () => {
    const at = await setAndZone();
    const label = `T-${randomUUID().slice(0, 6)}`;
    const body = {
      revision: 0,
      tables: [{ key: "a", label, seats: 4, fixed: false, placement: PLACE, partKeys: [] }],
    };

    const put = await layout(at, { method: "PUT", body: JSON.stringify(body) }, managerCookie);
    expect(put.status).toBe(200);
    const { revision, ids } = (await put.json()) as {
      revision: number;
      ids: Record<string, string>;
    };
    expect(revision).toBe(1);

    const got = await layout(at, { method: "GET" }, managerCookie);
    expect(got.status).toBe(200);
    expect(await got.json()).toMatchObject({
      setId: at.setId,
      setName: "Dinner",
      zoneId: at.zoneId,
      revision: 1,
      tables: [{ id: ids.a, label, placement: PLACE }],
    });
  });

  it("warns for the services changed by a save and keeps every booking assignment", async () => {
    vi.setSystemTime(new Date("2026-08-21T11:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const cookie = await login(MANAGER_EMAIL);
    const { standard, dinner, zoneId } = await setsDepartment(
      { db: suite.db },
      new Date("2026-08-20T10:00:00Z"),
    );
    const save = async (setId: string, tables: ZonePlanSave["tables"]) => {
      const at = { setId, zoneId };
      const { revision } = (await (await layout(at, { method: "GET" }, cookie)).json()) as {
        revision: number;
      };
      const request = { method: "PUT", body: JSON.stringify({ revision, tables }) };
      const response = await layout(at, request, cookie);
      const result = (await response.json()) as SavedLayout;
      expect(response.status, JSON.stringify(result)).toBe(200);
      return result;
    };
    const tables = ["4", "6", "8", "Group"].map((key, index) => ({
      key,
      label: key,
      shortName: key,
      seats: 4,
      fixed: false,
      partKeys: [],
      placement: { ...PLACE, x: index * 12 },
    }));
    const { ids } = await save(standard, tables);
    const saved = tables.map((table) => ({ ...table, id: ids[table.key] }));
    const evening = saved.map((table) =>
      table.key === "Group" ? { ...table, placement: null } : table,
    );
    await save(dinner, evening);

    const before = await withTransaction(suite.db, async (tx) => {
      const live = await tx
        .select()
        .from(diningTables)
        .where(inArray(diningTables.planTableId, Object.values(ids)));
      const createdBy = await seedPerson(tx, { displayName: "Booking clerk" });
      return tx
        .insert(bookings)
        .values(
          (
            [
              ["4", "Already seated", "12:50", "seated"],
              ["4", "Garcia", "13:30", "booked"],
              ["6", "Lee", "13:45", "booked"],
              ["Group", "Sanchez", "14:00", "booked"],
              ["6", "Cancelled", "14:15", "cancelled"],
              ["8", "Unaffected table", "14:30", "booked"],
              ["4", "Between services", "17:30", "booked"],
              ["4", "Dinner guest", "21:30", "booked"],
            ] as const
          ).map(([key, contactName, time, status]) => ({
            createdBy,
            contactName,
            status,
            partySize: 4,
            bookingDate: "2026-08-21",
            bookingTime: `${time}:00`,
            tableId: live.find((table) => table.planTableId === ids[key])!.id,
          })),
        )
        .returning();
    });

    const moved = evening.map((table) =>
      table.key === "4" ? { ...table, placement: { ...PLACE, y: 12 } } : table,
    );
    expect((await save(dinner, moved)).bookingWarnings).toEqual([
      { guestName: "Dinner guest", tableLabel: "4", time: "21:30", joined: false },
    ]);

    const joined = saved.map((table) => ({
      ...table,
      ...(table.key === "Group"
        ? { label: "4+6", seats: 8, placement: PLACE, partKeys: ["4", "6"] }
        : { placement: table.key === "8" ? table.placement : null }),
    }));
    expect((await save(standard, joined)).bookingWarnings).toEqual([
      { guestName: "Garcia", tableLabel: "4", time: "13:30", joined: false },
      { guestName: "Lee", tableLabel: "6", time: "13:45", joined: false },
      { guestName: "Sanchez", tableLabel: "4+6", time: "14:00", joined: true },
    ]);

    const renamed = joined.map((table) =>
      table.key === "4" ? { ...table, label: "Window table" } : table,
    );
    expect((await save(standard, renamed)).bookingWarnings).toEqual([
      { guestName: "Garcia", tableLabel: "Window table", time: "13:30", joined: false },
      { guestName: "Dinner guest", tableLabel: "Window table", time: "21:30", joined: false },
    ]);
    const after = await suite.db
      .select()
      .from(bookings)
      .where(
        inArray(
          bookings.id,
          before.map(({ id }) => id),
        ),
      )
      .orderBy(asc(bookings.bookingTime));
    expect(after).toEqual(before);
  });

  it("refuses to read or save a counter zone's layout", async () => {
    const at = await setAndZone("counter");
    const get = await layout(at, { method: "GET" }, managerCookie);
    const put = await layout(
      at,
      { method: "PUT", body: JSON.stringify({ revision: 0, tables: [] }) },
      managerCookie,
    );
    for (const response of [get, put]) {
      expect({ status: response.status, body: await response.json() }).toEqual({
        status: 400,
        body: { error: { code: "floor_plan_set.invalid", params: { field: "zoneId" } } },
      });
    }
  });

  it("refuses a set id that is not a UUID as an unknown set", async () => {
    const at = await setAndZone();
    const res = await layout({ ...at, setId: "not-a-uuid" }, { method: "GET" }, managerCookie);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: "floor_plan_set.not_found", params: { setId: "not-a-uuid" } },
    });
  });

  it("refuses a table id only the body names with 400, and an unknown zone in the path with 404", async () => {
    const at = await setAndZone();
    const ghost = randomUUID();
    const body = JSON.stringify({
      revision: 0,
      tables: [
        {
          id: ghost,
          key: "a",
          label: `T-${randomUUID().slice(0, 6)}`,
          seats: 4,
          fixed: false,
          placement: PLACE,
          partKeys: [],
        },
      ],
    });
    const refused = await layout(at, { method: "PUT", body }, managerCookie);
    expect({ status: refused.status, body: await refused.json() }).toEqual({
      status: 400,
      body: { error: { code: "table.not_found", params: { tableId: ghost } } },
    });
    const zoneId = randomUUID();
    const unknownZone = await layout({ ...at, zoneId }, { method: "PUT", body }, managerCookie);
    expect({ status: unknownZone.status, body: await unknownZone.json() }).toEqual({
      status: 404,
      body: { error: { code: "zone.not_found", params: { zoneId } } },
    });
  });

  it("no longer serves the zone-only floor plan routes", async () => {
    const at = await setAndZone();
    const res = await app.request(`/management-api/zones/${at.zoneId}/floor-plan`, {
      method: "GET",
      headers: { cookie: managerCookie },
    });
    expect(res.status).toBe(404);
  });

  it("refuses a person without venue.configure on both routes", async () => {
    const at = await setAndZone();
    const body = JSON.stringify({ revision: 0, tables: [] });

    const get = await layout(at, { method: "GET" }, staffCookie);
    const put = await layout(at, { method: "PUT", body }, staffCookie);

    const refused = {
      error: { code: "authorization.not_permitted", params: { permission: "venue.configure" } },
    };
    expect(get.status).toBe(403);
    expect(await get.json()).toEqual(refused);
    expect(put.status).toBe(403);
    expect(await put.json()).toEqual(refused);
  });
});

it("reports table address readiness without sharing the hostname or requiring menu access", async () => {
  const read = (cookie = managerCookie) =>
    app.request("/management-api/table-codes/address", { headers: { cookie } });
  const denied = await read(staffCookie);
  expect(denied.status).toBe(403);
  expect(await denied.json()).toMatchObject({
    error: { code: "authorization.not_permitted", params: { permission: "venue.configure" } },
  });
  customerMenuStatus.mockResolvedValueOnce({ status: "disconnected" });
  expect(await (await read()).json()).toEqual({ status: "disconnected" });
  customerMenuStatus.mockResolvedValueOnce({ status: "remote_off" });
  expect(await (await read()).json()).toEqual({ status: "not_ready" });
  customerMenuStatus.mockResolvedValue({ status: "ready", origin: "https://garden.example" });
  expect(await (await read()).json()).toEqual({ status: "ready" });
  isPrimary.mockReturnValueOnce(true).mockReturnValueOnce(false);
  expect(await (await read()).json()).toEqual({ status: "not_ready" });
  customerMenuStatus.mockClear();
});

it("prints one area's table codes and replaces only the chosen tables' codes with venue.configure", async () => {
  const inside = await setAndZone();
  const outside = await setAndZone();
  await withTransaction(suite.db, (tx) =>
    seedVenueSettings(tx, { contentLanguages: ["es", "gl"], defaultContentLanguage: "gl" }),
  );
  const { ids, revision } = await saveTables(inside, 0, ["Window", "Door"]);
  await saveTables(outside, 0, ["Garden"]);
  const post = (part: string, cookie = managerCookie, body?: string) =>
    app.request("/management-api/" + part, { method: "POST", headers: { cookie }, body });
  const area = (id: string) => "zones/" + id + "/table-codes";
  const replace = "table-codes/replace";
  const chosen = (...tables: unknown[]) => JSON.stringify({ tables });
  customerMenuStatus.mockResolvedValue({ status: "ready", origin: "https://garden.example" });
  const sheet = async (id: string) => {
    const response = await post(area(id));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const body = (await response.json()) as {
      origin: string;
      tables: { id: string; label: string; code: string }[];
    };
    expect(body.origin).toBe("https://garden.example");
    expect(body).toMatchObject({ venueName: "Main room", language: "gl" });
    return body.tables;
  };
  expect(await (await post(area(randomUUID()))).json()).toMatchObject({
    error: { code: "zone.not_found" },
  });
  isPrimary.mockReturnValueOnce(false);
  expect(await (await post(area(inside.zoneId))).json()).toEqual({ origin: null, tables: [] });
  expect(customerMenuStatus).not.toHaveBeenCalled();
  isPrimary.mockReturnValueOnce(true).mockReturnValueOnce(false);
  expect(await (await post(area(inside.zoneId))).json()).toEqual({ origin: null, tables: [] });
  const first = await sheet(inside.zoneId);
  expect(first.map((row) => row.label)).toEqual(["Door", "Window"]);
  const second = await sheet(outside.zoneId);
  expect(second.map((row) => row.label)).toEqual(["Garden"]);
  expect((await post(area(inside.zoneId), staffCookie)).status).toBe(403);
  expect((await post(replace, staffCookie)).status).toBe(403);
  customerMenuStatus.mockResolvedValueOnce({ status: "waiting" });
  expect(await (await post(area(inside.zoneId))).json()).toEqual({ origin: null, tables: [] });
  expect(await sheet(inside.zoneId)).toEqual(first);
  const [doorId, bayId, gardenId] = [...first, ...second].map((row) => row.id);
  const refusal = async (body?: string) => {
    const response = await post(replace, managerCookie, body);
    return [response.status, await response.json()];
  };
  const invalid = { code: "management.request_invalid", params: { field: "tables" } };
  for (const bad of [undefined, "{", "7", "{}", '{"tables":"door"}', chosen(), chosen(doorId, 7)])
    expect(await refusal(bad), bad).toEqual([400, { error: invalid }]);
  const unknown = { code: "table.not_found", params: { tableId: randomUUID() } };
  const withUnknown = chosen(doorId, unknown.params.tableId);
  expect(await refusal(withUnknown)).toEqual([400, { error: unknown }]);
  const sheets = async () => [...(await sheet(inside.zoneId)), ...(await sheet(outside.zoneId))];
  expect(await sheets()).toEqual([...first, ...second]);
  expect((await post(replace, managerCookie, chosen(doorId))).status).toBe(204);
  const one = await sheets();
  expect(one).toEqual([{ ...first[0], code: expect.any(String) }, first[1], ...second]);
  const all = chosen(doorId, bayId, gardenId);
  expect((await post(replace, managerCookie, all)).status).toBe(204);
  const old = [...one, first[0]!].map((row) => row.code);
  const fresh = await sheets();
  expect(new Set([...old, ...fresh.map((row) => row.code)]).size).toBe(7);
  await withTransaction(suite.db, async (tx) => {
    const [door] = await tx
      .select()
      .from(diningTables)
      .where(eq(diningTables.planTableId, ids.Door!));
    const [party] = await tx
      .insert(parties)
      .values({
        openedBy: await seedPerson(tx, { displayName: "Host" }),
        state: "closed",
        closedAt: new Date().toISOString(),
      })
      .returning();
    await tx
      .insert(partyTables)
      .values({ partyId: party!.id, tableId: door!.id, leftAt: new Date().toISOString() });
  });
  await saveTables(inside, revision, ["Bay", "Patio"], { Bay: ids.Window! });
  expect(await sheet(inside.zoneId)).toEqual(fresh.slice(0, 2));
  await withTransaction(suite.db, (tx) =>
    resetZone(tx, enabledTableRemovals(ALL_MODULES), inside.zoneId, new Date(), {
      setId: inside.setId,
      occurrence: null,
    }),
  );
  expect(await sheet(inside.zoneId)).toEqual([
    { id: bayId, label: "Bay", code: fresh[1]!.code },
    { id: expect.any(String), label: "Patio", code: expect.any(String) },
  ]);
});

it("lets only venue managers change table approval limits and protects newer edits", async () => {
  const url = "/management-api/table-codes/approval";
  const get = (cookie = managerCookie) => app.request(url, { headers: { cookie } });
  const put = (body: unknown, cookie = managerCookie) =>
    app.request(url, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const edit = { dishes: 18, cents: 12550, revision: 0 };
  expect((await get(staffCookie)).status).toBe(403);
  expect((await put(edit, staffCookie)).status).toBe(403);
  const initial = await get();
  expect(initial.headers.get("cache-control")).toBe("no-store");
  expect(await initial.json()).toEqual({ dishes: 40, cents: 40000, revision: 0 });
  for (const invalid of [
    null,
    { ...edit, revision: -1 },
    { ...edit, dishes: 0 },
    { ...edit, cents: 1.5 },
    { ...edit, extra: true },
  ]) {
    expect((await put(invalid)).status).toBe(400);
  }
  const saved = await put(edit);
  expect(saved.status).toBe(200);
  expect(await saved.json()).toEqual({ ...edit, revision: 1 });
  const stale = await put({ ...edit, dishes: 50 });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ error: { code: "settings.out_of_date" } });
  expect(await (await get()).json()).toEqual({ ...edit, revision: 1 });
});

it("requires venue configuration, a connected card account and receipt email to enable phone payment", async () => {
  const url = "/management-api/table-codes/payment";
  const get = (cookie = managerCookie) => app.request(url, { headers: { cookie } });
  const put = (phonePayment: unknown, revision: number, cookie = managerCookie) =>
    app.request(url, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ phonePayment, revision }),
    });
  expect((await get(staffCookie)).status).toBe(403);
  const initial = await get();
  expect(initial.status).toBe(200);
  const state = (await initial.json()) as { revision: number };
  expect(state).toMatchObject({ phonePayment: false, card: false, email: true });
  expect((await put(true, state.revision)).status).toBe(409);
  await setPhonePaymentForTest(suite.db, false, TOTP_KEY_RING);
  await setTipsForTest(suite.db, true);
  const { revision } = await readPaymentsSettings(suite.db);
  expect((await put(true, revision, staffCookie)).status).toBe(403);
  expect((await put("false", revision)).status).toBe(400);
  expect((await put(true, -1)).status).toBe(400);
  invoiceEmailAvailable.mockResolvedValue(false);
  expect((await put(true, revision)).status).toBe(409);
  invoiceEmailAvailable.mockResolvedValue(true);
  const saved = await put(true, revision);
  expect(saved.status).toBe(200);
  expect(await saved.json()).toMatchObject({
    phonePayment: true,
    revision: revision + 1,
    card: true,
    email: true,
  });
  expect((await readPaymentsSettings(suite.db)).doc.tipsEnabled).toBe(true);
  const stale = await put(false, revision);
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ error: { code: "settings.out_of_date" } });
  invoiceEmailAvailable.mockResolvedValue(false);
  expect(await (await get()).json()).toMatchObject({ phonePayment: true, email: false });
  invoiceEmailAvailable.mockRejectedValue(new Error("Missing mail key"));
  expect(await (await get()).json()).toMatchObject({ phonePayment: true, email: false });
  expect((await put(false, revision + 1)).status).toBe(200);
  invoiceEmailAvailable.mockResolvedValue(true);
  expect(await (await get()).json()).toMatchObject({ phonePayment: false, email: true });
});

describe("/management-api/table-codes, on receipt printers", () => {
  const ROLL = { paperWidth: "58mm", resolution: "203dpi" } as const;
  let at: { setId: string; zoneId: string };
  let bar: string;
  let kitchen: string;
  let off: string;
  let office: string;
  /** The live tables' ids by label. */
  let tables: Record<string, string>;
  let sheet: { note: string; tables: { id: string; label: string; code: string }[] };

  beforeAll(async () => {
    customerMenuStatus.mockResolvedValue({ status: "ready", origin: "https://garden.example" });
    at = await setAndZone();
    await saveTables(at, 0, ["Nook", "Arch", "Hall"]);
    await withTransaction(suite.db, async (tx) => {
      await seedVenueSettings(tx, { contentLanguages: ["es", "gl"], defaultContentLanguage: "gl" });
      const usb = async (name: string, state: Partial<typeof printers.$inferInsert> = {}) => {
        const [row] = await tx
          .insert(printers)
          .values({ name, transport: "usb", localKey: randomUUID(), ...ROLL, ...state })
          .returning({ id: printers.id });
        return row!.id;
      };
      kitchen = await usb("Kitchen", { paperWidth: "80mm" });
      bar = await usb("Bar", { hasCashDrawer: true });
      off = await usb("Cellar", { active: false });
      await usb("Attic", { active: false, deletedAt: new Date().toISOString() });
      office = randomUUID();
      await insertA4Printer(tx, { id: office, name: "Office", host: office });
    });
    sheet = await readSheet();
    tables = Object.fromEntries(sheet.tables.map(({ id, label }) => [label, id]));
  });

  async function readSheet() {
    const response = await app.request(`/management-api/zones/${at.zoneId}/table-codes`, {
      method: "POST",
      headers: { cookie: managerCookie },
    });
    return (await response.json()) as typeof sheet;
  }
  const print = async (body: unknown, cookie = managerCookie) => {
    const response = await app.request("/management-api/table-codes/print", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });
    return [response.status, await response.json()];
  };
  const jobs = () =>
    suite.db
      .select()
      .from(printJobs)
      .orderBy(sql`rowid`);

  it("queues one label per table, in the order asked, and no drawer job", async () => {
    onTestFinished(async () => {
      await suite.db.delete(printJobs);
    });
    expect(sheet.note).toBe(TABLE_LABEL_NOTE["gl-ES"]);
    const asked = ["Nook", "Arch", "Hall"];
    expect(await print({ printerId: bar, tables: asked.map((label) => tables[label]) })).toEqual([
      202,
      { queued: 3 },
    ]);
    const queued = await jobs();
    const drawn = await drawTableLabels(ROLL, {
      heading: "Main room",
      note: sheet.note,
      tables: asked.map((label) => ({
        label,
        url: `https://garden.example/_order/t/${sheet.tables.find((row) => row.label === label)!.code}`,
      })),
    });
    expect(queued.map(({ payload }) => Buffer.from(payload!).toString("hex"))).toEqual(
      drawn.map((bytes) => Buffer.from(bytes).toString("hex")),
    );
    for (const job of queued) {
      expect(job).toMatchObject({
        printerId: bar,
        kind: "document",
        printoutKind: "equipment_label",
      });
      expect(opensDrawer(job.payload)).toBe(false);
    }
  });

  it("gives the A4 sheet English words when the menu's main language is one Waitron lacks", async () => {
    await withTransaction(suite.db, (tx) =>
      seedVenueSettings(tx, { contentLanguages: ["fr"], defaultContentLanguage: "fr" }),
    );
    expect((await readSheet()).note).toBe("Order from your phone");
  });

  it("queues nothing for an unknown table, a switched-off or office printer, or no address", async () => {
    const { Nook, Arch } = tables;
    const ghost = randomUUID();
    const noPrinter = (id: string) => ({ error: { code: "printer.not_found", params: { id } } });
    expect(await print({ printerId: bar, tables: [Nook, ghost] })).toEqual([
      400,
      { error: { code: "table.not_found", params: { tableId: ghost } } },
    ]);
    for (const id of [off, office])
      expect(await print({ printerId: id, tables: [Nook] })).toEqual([400, noPrinter(id)]);
    for (const bad of [undefined, "Nook", [], [Nook, 7], [Nook, Arch, Nook]])
      expect(await print({ printerId: bar, tables: bad }), JSON.stringify(bad)).toEqual([
        400,
        { error: { code: "management.request_invalid", params: { field: "tables" } } },
      ]);
    customerMenuStatus.mockResolvedValueOnce({ status: "waiting" });
    expect(await print({ printerId: bar, tables: [Nook] })).toEqual([200, { queued: 0 }]);
    customerMenuStatus.mockImplementationOnce(async () => {
      await suite.db.update(printers).set({ active: false }).where(eq(printers.id, kitchen));
      return { status: "ready", origin: "https://garden.example" };
    });
    expect(await print({ printerId: kitchen, tables: [Nook, Arch] })).toEqual([
      400,
      noPrinter(kitchen),
    ]);
    await suite.db.update(printers).set({ active: true }).where(eq(printers.id, kitchen));
    expect(await jobs()).toEqual([]);
  });

  it("lists active receipt printers to a venue manager without printer rights, and refuses staff", async () => {
    const email = "floor@x.com";
    await withTransaction(suite.db, async (tx) => {
      const [person] = await seedPersons(tx, {
        displayName: "Floor manager",
        email,
        pinHash: fixturePinHash("1234"),
        passwordHash: fixturePasswordHash(PASSWORD),
        role: "staff",
      });
      const [role] = await tx
        .insert(roles)
        .values({ name: "Floor", nameFolded: "floor", permissions: ["venue.configure"] })
        .returning({ id: roles.id });
      await tx.delete(personRoles).where(eq(personRoles.personId, person!.id));
      await tx.insert(personRoles).values({ personId: person!.id, roleId: role!.id });
    });
    const list = (cookie: string) =>
      app.request("/management-api/table-codes/printers", { headers: { cookie } });
    const response = await list(await login(email));
    expect([response.status, await response.json()]).toEqual([
      200,
      [
        { id: bar, name: "Bar", paperWidth: "58mm" },
        { id: kitchen, name: "Kitchen", paperWidth: "80mm" },
      ],
    ]);
    expect((await list(staffCookie)).status).toBe(403);
    expect((await print({ printerId: bar, tables: [tables.Nook] }, staffCookie))[0]).toBe(403);
    expect(await jobs()).toEqual([]);
  });
});
