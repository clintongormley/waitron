import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { bookings } from "@waitron/bookings";
import { diningTables, withTransaction } from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";

import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import { nodeId } from "@waitron/shared";
import { createDepartment, createServiceZone, addFloorPlanSet } from "@waitron/venue-service";
import type { Logger } from "./logger.js";
import { mountManagementApi } from "./management-api.js";
import { ALL_MODULES, enabledTableRemovals } from "./modules.js";
import { TOTP_KEY_RING } from "./testing/authenticator.js";
import { setsDepartment } from "./testing/floor-today-venue.js";

import type { TradingContext } from "./trading-context.js";

const PASSWORD = "correct horse";
const MANAGER_EMAIL = "manager@x.com";
const STAFF_EMAIL = "clerk@x.com";
const PLACE = { x: 0, y: 0, width: 8, height: 8, shape: "rect", rotation: 0 };

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
});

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

  it("names the separately booked tables when joining them and leaves the booking rows alone", async () => {
    vi.setSystemTime(new Date("2026-08-21T11:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const cookie = await login(MANAGER_EMAIL);
    const at = await setAndZone();
    const suffix = "a12345";
    const tables = [
      ["four", "F4"],
      ["six", "S6"],
      ["eight", "E8"],
      ["group", "J46"],
    ].map(([key, shortName], i) => ({
      key: key!,
      shortName,
      label: `${key}-${suffix}`,
      seats: 4,
      fixed: false,
      placement: { ...PLACE, x: i * 12 },
      partKeys: [],
    }));
    const put = (body: object) => layout(at, { method: "PUT", body: JSON.stringify(body) }, cookie);
    const first = await put({ revision: 0, tables });
    expect(first.status).toBe(200);
    const { ids } = (await first.json()) as { ids: Record<string, string> };
    const before = await withTransaction(suite.db, async (tx) => {
      const live = await tx
        .select({ id: diningTables.id, planTableId: diningTables.planTableId })
        .from(diningTables)
        .where(inArray(diningTables.planTableId, Object.values(ids)));
      const createdBy = await seedPerson(tx, { displayName: "Booking clerk" });
      return tx
        .insert(bookings)
        .values(
          [
            {
              key: "four",
              contactName: "Already seated",
              bookingTime: "12:50:00",
              status: "seated" as const,
            },
            {
              key: "six",
              contactName: "Cancelled",
              bookingTime: "14:15:00",
              status: "cancelled" as const,
            },
            { key: "eight", contactName: "Unaffected table", bookingTime: "14:30:00" },
            { key: "four", contactName: "Garcia", bookingTime: "15:30:00" },
            { key: "six", contactName: "Lee", bookingTime: "15:45:00" },
            { key: "group", contactName: "Sanchez", bookingTime: "16:00:00" },
            { key: "four", contactName: "Later service", bookingTime: "17:30:00" },
          ].map(({ key, ...slot }) => ({
            ...slot,
            bookingDate: "2026-08-21",
            partySize: 4,
            tableId: live.find(({ planTableId }) => planTableId === ids[key])!.id,
            createdBy,
          })),
        )
        .returning();
    });
    const joined = tables.map((table) => ({
      ...table,
      id: ids[table.key],
      ...(table.key === "group"
        ? { label: `4+6-${suffix}`, seats: 8, placement: PLACE, partKeys: ["four", "six"] }
        : { placement: table.key === "eight" ? table.placement : null }),
    }));
    const response = await put({ revision: 1, tables: joined });
    expect(response.status).toBe(200);
    expect((await response.json()).bookingWarnings).toEqual([
      { guestName: "Garcia", tableLabel: `four-${suffix}`, time: "15:30", joined: false },
      { guestName: "Lee", tableLabel: `six-${suffix}`, time: "15:45", joined: false },
      { guestName: "Sanchez", tableLabel: `4+6-${suffix}`, time: "16:00", joined: true },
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

    const renamed = await put({
      revision: 2,
      tables: joined.map((table) =>
        table.key === "four" ? { ...table, label: "Window table" } : table,
      ),
    });
    expect(renamed.status).toBe(200);
    expect((await renamed.json()).bookingWarnings).toEqual([
      { guestName: "Garcia", tableLabel: "Window table", time: "15:30", joined: false },
    ]);
  });

  it("warns about Dinner when its layout changes during Lunch", async () => {
    const now = new Date("2026-08-21T11:00:00Z");
    vi.setSystemTime(now);
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const cookie = await login(MANAGER_EMAIL);
    const {
      standard,
      dinner: dinnerId,
      zoneId,
    } = await setsDepartment({ db: suite.db }, new Date("2026-08-20T10:00:00Z"));
    const lunch = { zoneId, setId: standard };
    const dinner = { zoneId, setId: dinnerId };
    const table = {
      key: "a",
      label: "Late seating",
      shortName: "LS",
      seats: 4,
      fixed: false,
      placement: PLACE,
      partKeys: [],
    };
    const put = (at: typeof dinner, body: object) =>
      layout(at, { method: "PUT", body: JSON.stringify(body) }, cookie);
    const saved = await put(lunch, { revision: 0, tables: [table] });
    expect(saved.status).toBe(200);
    const { ids } = (await saved.json()) as { ids: { a: string } };
    const dinnerSaved = await put(dinner, { revision: 1, tables: [{ ...table, id: ids.a }] });
    expect(dinnerSaved.status).toBe(200);

    await withTransaction(suite.db, async (tx) => {
      const [live] = await tx
        .select()
        .from(diningTables)
        .where(eq(diningTables.planTableId, ids.a));
      const createdBy = await seedPerson(tx, { displayName: "Evening booking clerk" });
      await tx.insert(bookings).values([
        {
          bookingDate: "2026-08-21",
          bookingTime: "13:30:00",
          contactName: "Lunch guest",
          partySize: 2,
          tableId: live!.id,
          createdBy,
        },
        {
          bookingDate: "2026-08-21",
          bookingTime: "21:30:00",
          contactName: "Dinner guest",
          partySize: 2,
          tableId: live!.id,
          createdBy,
        },
      ]);
    });

    const answer = await put(dinner, {
      revision: 2,
      tables: [{ ...table, id: ids.a, placement: { ...PLACE, x: 12 } }],
    });
    expect(answer.status).toBe(200);
    expect((await answer.json()).bookingWarnings).toEqual([
      { guestName: "Dinner guest", tableLabel: "Late seating", time: "21:30", joined: false },
    ]);

    const lunchLayout = await layout(lunch, { method: "GET" }, cookie);
    expect(lunchLayout.status).toBe(200);
    const { revision } = (await lunchLayout.json()) as { revision: number };
    const renamed = await put(lunch, {
      revision,
      tables: [{ ...table, id: ids.a, label: "Window seat" }],
    });
    expect(renamed.status).toBe(200);
    expect((await renamed.json()).bookingWarnings).toEqual([
      { guestName: "Lunch guest", tableLabel: "Window seat", time: "13:30", joined: false },
      { guestName: "Dinner guest", tableLabel: "Window seat", time: "21:30", joined: false },
    ]);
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
