import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { listTableTypes } from "./table-types.js";
import { outsideManagement } from "./cloud-remote-management.js";
import { setPhonePaymentForTest } from "./testing/payment-settings.js";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { removeBuiltInPermissionForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { bookings, bookingTables } from "@waitron/bookings";
import { resetZone } from "./floor-today-store.js";
import {
  diningTables,
  parties,
  partyTables,
  printers,
  printJobs,
  withTransaction,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { seedPerson, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";

import { provisionTestVenue } from "./testing/provision-test-venue.js";
import { nodeId } from "@waitron/shared";
import { createDepartment, createServiceZone, addFloorPlanSet } from "@waitron/venue-service";
import type { SavedLayout, ZonePlanSave } from "./floor-plan.js";
import type { Logger } from "./logger.js";
import { mountManagementApi } from "./management-api.js";
import { TABLE_LABEL_NOTE } from "./i18n/table-label.js";
import { drawTableLabels } from "./table-label.js";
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
  const venue = await provisionTestVenue(suite.db, {
    taxId: "75000001K",
    admin: {
      pinHash: fixturePinHash("1234"),
      passwordHash: fixturePasswordHash("dashPass123"),
    },
  });
  await withTransaction(suite.db, async (tx) => {
    for (const [displayName, email, role] of [
      ["The Manager", MANAGER_EMAIL, "manager"],
      ["The Clerk", STAFF_EMAIL, "staff"],
      ["The Supervisor", "supervisor@x.com", "supervisor"],
    ] as const) {
      await seedPersons(tx, {
        displayName,
        email,
        pinHash: fixturePinHash("1234"),
        passwordHash: fixturePasswordHash(PASSWORD),
        role,
      });
    }
    for (const right of ["menu.manage", "hardware.manage"])
      await removeBuiltInPermissionForTest(tx, "manager", right);
  });
  return {
    nodeId: nodeId(venue.nodeId),
    locale: "es-ES",
    simplifiedInvoiceLimit: null,
  };
}

/** A department with one zone and one set. */
async function setAndZone(
  orderStart?: "counter",
): Promise<{ setId: string; zoneId: string; typeId: string; departmentId: string }> {
  return withTransaction(suite.db, async (tx) => {
    const dept = await createDepartment(tx, {
      name: `Dept-${randomUUID().slice(0, 6)}`,
    });
    const zone = await createServiceZone(tx, {
      name: `Inside-${randomUUID().slice(0, 6)}`,
      departmentId: dept.id,
      orderStart,
    });

    const set = { id: await addFloorPlanSet(tx, { departmentId: dept.id, name: "Dinner" }) };
    return {
      departmentId: dept.id,
      setId: set!.id,
      zoneId: zone.id,
      typeId: (await listTableTypes(tx, dept.id))[1]!.id,
    };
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

describe("/management-api/floor-plan-sets/:setId/zones/:zoneId/floor-plan", () => {
  it("saves a set's layout and reads it back", async () => {
    const at = await setAndZone();
    const label = `T-${randomUUID().slice(0, 6)}`;
    const body = {
      revision: 0,
      tables: [
        { key: "a", label, typeId: at.typeId, fixed: false, placement: PLACE, partKeys: [] },
      ],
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
      departmentId: at.departmentId,
      tableTypes: expect.arrayContaining([expect.objectContaining({ id: at.typeId, seats: 4 })]),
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
    let cookie = await login(MANAGER_EMAIL);
    const { standard, dinner, zoneId, departmentId } = await setsDepartment(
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
    const types = await withTransaction(suite.db, (tx) => listTableTypes(tx, departmentId));
    const tables = ["4", "6", "8", "Group"].map((key, index) => ({
      key,
      label: key,
      shortName: key,
      typeId: types[1]!.id,
      seats: null,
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
      const bookingIds = [];
      for (const [key, contactName, time, status] of [
        ["4", "Already seated", "12:50", "seated"],
        ["4", "Garcia", "13:30", "booked"],
        ["6", "Lee", "13:45", "booked"],
        ["Group", "Sanchez", "14:00", "booked"],
        ["6", "Cancelled", "14:15", "cancelled"],
        ["8", "Unaffected table", "14:30", "booked"],
        ["4", "Between services", "17:30", "booked"],
        ["4", "Dinner guest", "21:30", "booked"],
      ] as const) {
        bookingIds.push(
          await seedBooking(tx, {
            createdBy,
            contactName,
            status,
            partySize: 4,
            ...(await bookingSlot(tx, "2026-08-21", `${time}:00`)),
            tableId: live.find((table) => table.planTableId === ids[key])!.id,
          }),
        );
      }
      return tx
        .select()
        .from(bookings)
        .leftJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
        .where(inArray(bookings.id, bookingIds))
        .orderBy(asc(bookings.bookingTime));
    });

    const moved = evening.map((table) =>
      table.key === "4" ? { ...table, placement: { ...PLACE, y: 12 } } : table,
    );
    expect((await save(dinner, moved)).bookingWarnings).toEqual([
      { guestName: "Dinner guest", tableLabel: "4", time: "21:30", joined: false },
    ]);

    // Garcia is late by now, but expected on the Lunch floor, not in the layout saved for Dinner.
    vi.setSystemTime(new Date("2026-08-21T11:40:00Z"));
    cookie = await login(MANAGER_EMAIL);
    const movedAgain = moved.map((table) =>
      table.key === "4" ? { ...table, placement: { ...PLACE, y: 24 } } : table,
    );
    expect((await save(dinner, movedAgain)).bookingWarnings).toEqual([
      { guestName: "Dinner guest", tableLabel: "4", time: "21:30", joined: false },
    ]);

    const joined = saved.map((table) => ({
      ...table,
      ...(table.key === "Group"
        ? { typeId: undefined, label: "4+6", seats: 8, placement: PLACE, partKeys: ["4", "6"] }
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
      .leftJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
      .where(
        inArray(
          bookings.id,
          before.map(({ bookings }) => bookings.id),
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
          typeId: at.typeId,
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
  const publicAddressUrl = "https://cloud.example/account/remote-access/garden#public-address";
  customerMenuStatus.mockResolvedValueOnce({
    status: "ready",
    origin: "https://garden.example",
    publicAddressUrl,
  });
  expect(await (await read()).json()).toEqual({ status: "ready", publicAddressUrl });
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
  const save = async (
    at: typeof inside,
    revision: number,
    labels: string[],
    ids: Record<string, string> = {},
  ) => {
    const tables = labels.map((label, x) => ({
      key: label,
      id: ids[label],
      label,
      shortName: label.slice(0, 2),
      typeId: at.typeId,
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
  };
  const { ids, revision } = await save(inside, 0, ["Window", "Door"]);
  await save(outside, 0, ["Garden"]);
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
    expect(body).toMatchObject({ venueName: "Main room", note: TABLE_LABEL_NOTE["gl-ES"] });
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
  await save(inside, revision, ["Bay", "Patio"], { Bay: ids.Window! });
  const planned = await sheet(inside.zoneId);
  expect(planned).toEqual([
    fresh[0],
    { id: expect.any(String), label: "Patio", code: expect.any(String) },
    fresh[1],
  ]);
  await withTransaction(suite.db, (tx) =>
    resetZone(tx, enabledTableRemovals(ALL_MODULES), inside.zoneId, new Date(), {
      setId: inside.setId,
      occurrence: null,
    }),
  );
  expect(await sheet(inside.zoneId)).toEqual([
    { id: bayId, label: "Bay", code: fresh[1]!.code },
    planned[1],
  ]);
});

it.each(["approval", "payment"])("has no venue-wide table %s setting", async (setting) => {
  const url = "/management-api/table-codes/" + setting;
  const headers = { cookie: managerCookie, "content-type": "application/json" };
  expect.soft((await app.request(url, { headers })).status).toBe(404);
  const choice = setting === "approval" ? { dishes: 18, cents: 12550 } : { phonePayment: false };
  const body = JSON.stringify({ ...choice, revision: 0 });
  expect((await app.request(url, { method: "PUT", headers, body })).status).toBe(404);
});

it("shows only venue managers whether card payment and receipt email are available", async () => {
  const get = (cookie = managerCookie) =>
    app.request("/management-api/table-codes/availability", { headers: { cookie } });
  expect((await get(staffCookie)).status).toBe(403);
  const initial = await get();
  expect(initial.headers.get("cache-control")).toBe("no-store");
  expect(await initial.json()).toEqual({ card: false, email: true });
  await setPhonePaymentForTest(suite.db, false, TOTP_KEY_RING);
  expect(await (await get()).json()).toEqual({ card: true, email: true });
  invoiceEmailAvailable.mockResolvedValueOnce(false);
  expect(await (await get()).json()).toEqual({ card: true, email: false });
  invoiceEmailAvailable.mockRejectedValueOnce(new Error("Missing mail key"));
  expect(await (await get()).json()).toEqual({ card: true, email: false });
  expect(await (await get()).json()).toEqual({ card: true, email: true });
});

describe("/management-api/table-codes, on receipt printers", () => {
  const ROLL = { paperWidth: "58mm", resolution: "203dpi" } as const;
  const [bar, kitchen, off, office] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  let zoneId: string;
  let sheet: { note: string; tables: { id: string; label: string; code: string }[] };

  const send = (path: string, body?: unknown, cookie = managerCookie) =>
    app.request("/management-api/" + path, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });
  const readSheet = async () =>
    (await (await send(`zones/${zoneId}/table-codes`)).json()) as typeof sheet;
  const print = async (body: unknown, cookie?: string) => {
    const response = await send("table-codes/print", body, cookie);
    return [response.status, await response.json()];
  };
  const jobs = () =>
    suite.db
      .select()
      .from(printJobs)
      .orderBy(sql`rowid`);

  beforeAll(async () => {
    customerMenuStatus.mockResolvedValue({ status: "ready", origin: "https://garden.example" });
    ({ zoneId } = await setAndZone());
    await withTransaction(suite.db, async (tx) => {
      await seedVenueSettings(tx, { contentLanguages: ["es", "gl"], defaultContentLanguage: "gl" });
      await tx
        .insert(diningTables)
        .values(["Nook", "Arch", "Hall"].map((label) => ({ label, zoneId, onFloor: true })));
      const usb = { transport: "usb", ...ROLL } as const;
      await tx.insert(printers).values([
        { ...usb, id: kitchen, name: "Kitchen", localKey: kitchen, paperWidth: "80mm" },
        { ...usb, id: bar, name: "Bar", localKey: bar, hasCashDrawer: true },
        { ...usb, id: off, name: "Cellar", localKey: off, active: false },
      ]);
      await insertA4Printer(tx, { id: office, name: "Office", host: office });
    });
    sheet = await readSheet();
  });

  it("queues one label per table, in the order asked, and no drawer job", async () => {
    onTestFinished(async () => {
      await suite.db.delete(printJobs);
    });
    const [arch, hall, nook] = sheet.tables;
    const asked = [nook!, arch!, hall!];
    expect(await print({ printerId: bar, tables: asked.map(({ id }) => id) })).toEqual([
      202,
      { queued: 3 },
    ]);
    const words = { venueName: "Main room", note: sheet.note, tables: asked };
    const drawn = await drawTableLabels(ROLL, words, "https://garden.example");
    const hex = (bytes: Uint8Array | null) => Buffer.from(bytes!).toString("hex");
    expect((await jobs()).map((job) => ({ ...job, payload: hex(job.payload) }))).toMatchObject(
      drawn.map((bytes) => ({
        printerId: bar,
        kind: "document",
        printoutKind: "equipment_label",
        payload: hex(bytes),
      })),
    );
  });

  it("gives the A4 sheet English words when the menu's main language is one Waitron lacks", async () => {
    await withTransaction(suite.db, (tx) =>
      seedVenueSettings(tx, { contentLanguages: ["fr"], defaultContentLanguage: "fr" }),
    );
    expect((await readSheet()).note).toBe("Order from your phone");
  });

  it("queues nothing for an unknown table, a switched-off or office printer, or no address", async () => {
    const [one, two] = sheet.tables.map(({ id }) => id);
    const ghost = randomUUID();
    const refused = (code: string, params: object) => [400, { error: { code, params } }];
    expect(await print({ printerId: bar, tables: [one, ghost] })).toEqual(
      refused("table.not_found", { tableId: ghost }),
    );
    for (const id of [off, office])
      expect(await print({ printerId: id, tables: [one] })).toEqual(
        refused("printer.not_found", { id }),
      );
    for (const bad of [undefined, "Nook", [], [one, 7], [one, two, one]])
      expect(await print({ printerId: bar, tables: bad }), JSON.stringify(bad)).toEqual(
        refused("management.request_invalid", { field: "tables" }),
      );
    customerMenuStatus.mockResolvedValueOnce({ status: "waiting" });
    expect(await print({ printerId: bar, tables: [one] })).toEqual([200, { queued: 0 }]);
    customerMenuStatus.mockImplementationOnce(async () => {
      await suite.db.update(printers).set({ active: false }).where(eq(printers.id, kitchen));
      return { status: "ready", origin: "https://garden.example" };
    });
    expect(await print({ printerId: kitchen, tables: [one, two] })).toEqual(
      refused("printer.not_found", { id: kitchen }),
    );
    await suite.db.update(printers).set({ active: true }).where(eq(printers.id, kitchen));
    expect(await jobs()).toEqual([]);
  });

  it("lists active receipt printers to a venue manager without printer rights, and refuses staff", async () => {
    const list = (cookie: string) =>
      app.request("/management-api/table-codes/printers", { headers: { cookie } });
    expect(await (await list(managerCookie)).json()).toEqual([
      { id: bar, name: "Bar", paperWidth: "58mm" },
      { id: kitchen, name: "Kitchen", paperWidth: "80mm" },
    ]);
    expect((await list(staffCookie)).status).toBe(403);
    const body = { printerId: bar, tables: [sheet.tables[0]!.id] };
    expect((await print(body, staffCookie))[0]).toBe(403);
    expect(await jobs()).toEqual([]);
  });
});

describe("table types", () => {
  const figures = { name: "Window", seats: 5, lostPerSide: 2 };
  function request(url: string, method: string, body?: unknown, cookie = managerCookie) {
    return app.request("/management-api/" + url, {
      method,
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });
  }
  async function department() {
    const { id } = await withTransaction(suite.db, (tx) =>
      createDepartment(tx, { name: randomUUID() }),
    );
    return "departments/" + id + "/table-types";
  }

  it("lists types by seats then name, keeps names local and deletes unused types", async () => {
    const url = await department();
    const other = await department();
    const created = await request(url, "POST", figures);
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    expect((await request(other, "POST", figures)).status).toBe(201);
    expect((await request(url, "POST", { ...figures, name: "  Alcove " })).status).toBe(201);
    const list = async () => await (await request(url, "GET")).json();
    expect(await list()).toMatchObject([
      { seats: 2, lostPerSide: 0, tables: 0 },
      { seats: 4, lostPerSide: 1, tables: 0 },
      { ...figures, name: "Alcove", tables: 0 },
      { ...figures, id, tables: 0 },
      { seats: 6, lostPerSide: 1, tables: 0 },
    ]);
    const item = "table-types/" + id;
    const duplicate = await request(item, "PATCH", { ...figures, name: "Alcove" });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ error: { code: "table_type.name_taken" } });
    expect(
      (await request(item, "PATCH", { name: "Corner", seats: 999, lostPerSide: 99 })).status,
    ).toBe(204);
    expect(await list()).toContainEqual({
      id,
      name: "Corner",
      seats: 999,
      lostPerSide: 99,
      tables: 0,
    });
    expect((await request(item, "DELETE")).status).toBe(204);
    expect(await list()).toHaveLength(4);
    for (const method of ["DELETE", "PATCH"]) {
      const missing = await request(item, method, method === "PATCH" ? figures : undefined);
      expect(missing.status).toBe(404);
      expect(await missing.json()).toMatchObject({ error: { code: "table_type.not_found" } });
    }
  });

  it("lets a supervisor read types and reserves changes for venue.configure", async () => {
    const supervisor = await login("supervisor@x.com");
    const url = await department();
    const response = await request(url, "GET", undefined, supervisor);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject([{ seats: 2 }, { seats: 4 }, { seats: 6 }]);
    expect((await request(url, "POST", figures, supervisor)).status).toBe(403);
  });

  it("refuses staff without floor plan access on every route", async () => {
    const url = await department();
    const item = "table-types/" + randomUUID();
    for (const [method, target] of [
      ["GET", url],
      ["POST", url],
      ["PATCH", item],
      ["DELETE", item],
    ] as const) {
      const response = await request(
        target,
        method,
        method === "PATCH" || method === "POST" ? figures : undefined,
        staffCookie,
      );
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: {
          code: "authorization.not_permitted",
          params: { permission: method === "GET" ? "venue.view" : "venue.configure" },
        },
      });
    }
  });

  it("refuses a blank name and figures outside the whole-number ranges", async () => {
    const url = await department();
    for (const [field, value] of [
      ["name", " "],
      ["name", 1],
      ["seats", 0],
      ["seats", 1000],
      ["seats", 2.5],
      ["lostPerSide", -1],
      ["lostPerSide", 100],
      ["lostPerSide", "1"],
    ] as const) {
      const refused = await request(url, "POST", { ...figures, [field]: value });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({
        error: { code: "table_type.invalid", params: { field } },
      });
    }
  });

  it("requires a type and refuses one deleted before the layout was saved", async () => {
    const {
      standard: setId,
      zoneId,
      departmentId,
    } = await setsDepartment({ db: suite.db }, new Date());
    const created = await request("departments/" + departmentId + "/table-types", "POST", figures);
    const { id: typeId } = (await created.json()) as { id: string };
    expect((await request("table-types/" + typeId, "DELETE")).status).toBe(204);
    const save = async (typeId?: string) => {
      const tables = [
        { key: "t", label: "Window", typeId, fixed: false, placement: PLACE, partKeys: [] },
      ];
      const body = JSON.stringify({ revision: 0, tables });
      const response = await layout({ setId, zoneId }, { method: "PUT", body }, managerCookie);
      expect(response.status).toBe(400);
      return response.json();
    };
    expect(await save()).toEqual({
      error: { code: "floor_plan.table_type_required", params: { field: "tables.0.typeId" } },
    });
    expect(await save(typeId)).toEqual({
      error: { code: "table_type.not_found", params: { typeId } },
    });
  });

  it("keeps a type on a label edit, and revises other plans for a same-size type change", async () => {
    const { standard, dinner, zoneId, departmentId } = await setsDepartment(
      { db: suite.db },
      new Date(),
    );
    const url = "departments/" + departmentId + "/table-types";
    const create = async (name: string) => {
      const response = await request(url, "POST", { ...figures, name });
      expect(response.status).toBe(201);
      return ((await response.json()) as { id: string }).id;
    };
    const first = await create("First");
    const second = await create("Second");
    const save = async (revision: number, table: Partial<ZonePlanSave["tables"][number]>) => {
      const body = {
        revision,
        tables: [
          {
            key: "t",
            label: "Bench",
            seats: 5,
            fixed: false,
            placement: PLACE,
            partKeys: [],
            ...table,
          },
        ],
      };
      const response = await layout(
        { setId: standard, zoneId },
        { method: "PUT", body: JSON.stringify(body) },
        managerCookie,
      );
      expect(response.status).toBe(200);
      return ((await response.json()) as SavedLayout).ids.t!;
    };
    const other = async () =>
      await (await layout({ setId: dinner, zoneId }, { method: "GET" }, managerCookie)).json();
    const id = await save(0, { typeId: first });
    await save(1, { id, label: "Bench A", typeId: first });
    expect(await other()).toMatchObject({
      revision: 2,
      tables: [{ typeId: first, label: "Bench A" }],
    });
    await save(2, { id, label: "Bench A", typeId: second });
    expect(await other()).toMatchObject({ revision: 3, tables: [{ typeId: second, seats: 5 }] });
    expect((await request("table-types/" + second, "PATCH", figures)).status).toBe(204);
    expect(await other()).toMatchObject({ revision: 3 });
  });

  it("counts ten tables once across plans, updates both revisions and keeps the booking through reset", async () => {
    const now = new Date("2026-08-21T11:00:00Z");
    vi.setSystemTime(now);
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const cookie = await login(MANAGER_EMAIL);
    const { standard, dinner, zoneId, departmentId } = await setsDepartment({ db: suite.db }, now);
    const url = "departments/" + departmentId + "/table-types";
    const list = async () => {
      const response = await request(url, "GET", undefined, cookie);
      expect(response.status).toBe(200);
      return (await response.json()) as { id: string; name: string; tables: number }[];
    };
    const { id: typeId, name } = (await list())[1]!;
    const tables = Array.from({ length: 10 }, (_, i) => ({
      key: String(i),
      label: "Window " + i,
      typeId,
      seats: 8,
      fixed: false,
      placement: { ...PLACE, x: i * 10 },
      partKeys: [],
    }));
    const saved = await layout(
      { setId: standard, zoneId },
      { method: "PUT", body: JSON.stringify({ revision: 0, tables }) },
      cookie,
    );
    expect(saved.status).toBe(200);
    const read = async (setId: string) =>
      (await (
        await layout({ setId, zoneId }, { method: "GET" }, cookie)
      ).json()) as import("./floor-plan.js").ZonePlan;
    const first = await read(standard);
    expect(first.tables[0]).toMatchObject({ typeId, seats: 4 });
    const tableId = first.tables[0]!.liveTableId!;
    const booking = await withTransaction(suite.db, async (tx) => {
      const id = await seedBooking(tx, {
        tableId,
        ...(await bookingSlot(tx, "2026-08-22", "13:00:00")),
        partySize: 4,
        contactName: "Lee",
        status: "booked",
        createdBy: await seedPerson(tx, { displayName: "Window clerk" }),
      });
      return tx
        .select()
        .from(bookings)
        .leftJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
        .where(eq(bookings.id, id))
        .get();
    });
    expect((await list())[1]!.tables).toBe(10);
    const item = "table-types/" + typeId;
    const refused = await request(item, "DELETE", undefined, cookie);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: "table_type.in_use", params: { name, tables: 10 } },
    });
    expect((await request(item, "PATCH", { name, seats: 1, lostPerSide: 0 }, cookie)).status).toBe(
      204,
    );
    for (const setId of [standard, dinner]) {
      const plan = await read(setId);
      expect(plan.revision).toBe(2);
      expect(plan.tables.map((t) => t.seats)).toEqual(Array(10).fill(1));
    }
    const live = async () =>
      (await suite.db.select().from(diningTables).where(eq(diningTables.id, tableId)))[0]!
        .todaySeats;
    expect(await live()).toBe(4);
    await withTransaction(suite.db, (tx) => resetZone(tx, [], zoneId, now, "due"));
    expect(await live()).toBe(1);
    expect(
      await suite.db
        .select()
        .from(bookings)
        .leftJoin(bookingTables, eq(bookingTables.bookingId, bookings.id))
        .where(eq(bookings.id, booking!.bookings.id)),
    ).toEqual([booking]);
  });
});

it("allows outside access only for the four table type operations", () => {
  const list = "/management-api/departments/" + randomUUID() + "/table-types";
  const item = "/management-api/table-types/" + randomUUID();
  expect(outsideManagement("GET", list)).toBe(true);
  expect(outsideManagement("POST", list)).toBe(true);
  expect(outsideManagement("PATCH", item)).toBe(true);
  expect(outsideManagement("DELETE", item)).toBe(true);
  expect(outsideManagement("DELETE", list)).toBe(false);
  expect(outsideManagement("GET", item)).toBe(false);
});
