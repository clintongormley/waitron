import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { diningTables, floorZones, withTransaction } from "@waitron/db";
import { bookings } from "@waitron/bookings";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { eq } from "drizzle-orm";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";

import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import { nodeId } from "@waitron/shared";
import {
  createDepartment,
  createServiceZone,
  addFloorPlanSet,
  replaceMenuWeek,
  saveMenuPeriod,
} from "@waitron/venue-service";
import { createMenu } from "@waitron/menu";
import type { Logger } from "./logger.js";
import { mountManagementApi } from "./management-api.js";
import { ALL_MODULES, enabledTableRemovals } from "./modules.js";
import { TOTP_KEY_RING } from "./testing/authenticator.js";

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
      tableRemovals: enabledTableRemovals(ALL_MODULES),
      cfg: { nodeId: cfg.nodeId },
      venueCfg: cfg,
      secureCookies: false,
      rpId: "localhost",
      origin: "http://localhost",
      credentialKeyRing: TOTP_KEY_RING,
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

  it("reports a joined booking and its split, and a stale save leaves the join in place", async () => {
    vi.setSystemTime(new Date("2026-08-20T18:30:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const cookie = await login(MANAGER_EMAIL);
    const at = await setAndZone();
    const suffix = randomUUID().slice(0, 6);
    const four = `4-${suffix}`;
    const five = `5-${suffix}`;
    const group = `4 + 5-${suffix}`;
    const tables = [
      { key: "four", label: four, seats: 2, fixed: false, placement: PLACE, partKeys: [] },
      {
        key: "five",
        label: five,
        seats: 2,
        fixed: false,
        placement: { ...PLACE, x: 12 },
        partKeys: [],
      },
    ];
    const put = (body: object) => layout(at, { method: "PUT", body: JSON.stringify(body) }, cookie);
    const first = await put({ revision: 0, tables });
    expect(first.status).toBe(200);
    const ids = (await first.json()).ids as Record<string, string>;
    await withTransaction(suite.db, async (tx) => {
      const [table] = await tx
        .select({ id: diningTables.id })
        .from(diningTables)
        .where(eq(diningTables.planTableId, ids.four!));
      const [zone] = await tx
        .select({ departmentId: floorZones.departmentId })
        .from(floorZones)
        .where(eq(floorZones.id, at.zoneId));
      const menu = await createMenu(tx, { name: `Menu-${suffix}` });
      const dinner = await saveMenuPeriod(tx, zone!.departmentId, {
        name: "Dinner",
        menuId: menu.id,
        staffMenuIds: [],
      });
      await replaceMenuWeek(
        tx,
        zone!.departmentId,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          slots: [{ periodId: dinner.id, startsAt: "20:00", endsAt: "23:00" }],
        })),
        new Date(),
        1,
      );
      const createdBy = await seedPerson(tx, { displayName: "Booking clerk" });
      await tx.insert(bookings).values(
        (
          [
            {
              contactName: "Lee",
              bookingDate: "2026-08-21",
              bookingTime: "19:00:00",
              status: "booked",
            },
            {
              contactName: "Park",
              bookingDate: "2026-08-20",
              bookingTime: "20:00:00",
              status: "booked",
            },
            {
              contactName: "Garcia",
              bookingDate: "2026-08-20",
              bookingTime: "21:00:00",
              status: "booked",
            },
            {
              contactName: "Garcia",
              bookingDate: "2026-08-21",
              bookingTime: "21:00:00",
              status: "booked",
            },
            {
              contactName: "Smith",
              bookingDate: "2026-08-21",
              bookingTime: "21:00:00",
              status: "cancelled",
            },
          ] as const
        ).map((row) => ({
          ...row,
          partySize: 2,
          createdBy,
          tableId: table!.id,
        })),
      );
    });
    const originals = tables.map((table) => ({ ...table, id: ids[table.key]! }));
    const joined = [
      ...originals.map((table) => ({ ...table, placement: null })),
      {
        key: "group",
        label: group,
        shortName: "Join5",
        seats: 4,
        fixed: false,
        placement: PLACE,
        partKeys: ["four", "five"],
      },
    ];
    const joinedSave = await put({ revision: 1, tables: joined });
    expect(joinedSave.status).toBe(200);
    const answer = await joinedSave.json();
    const movesTo = (tableName: string) => [
      { guestName: "Garcia", time: "21:00", tableName },
      { guestName: "Garcia", time: "21:00", date: "2026-08-21", tableName },
    ];
    expect(answer.bookingMoves).toEqual(movesTo(group));
    const stale = await put({ revision: 1, tables: originals });
    expect(stale.status).toBe(409);
    const savedGroup = { ...joined[2]!, id: answer.ids.group, label: `Joined-${suffix}` };
    const rename = await put({ revision: 2, tables: [...joined.slice(0, 2), savedGroup] });
    expect(rename.status).toBe(200);
    expect((await rename.json()).bookingMoves).toBeUndefined();
    const unplace = await put({
      revision: 3,
      tables: [...originals, { ...savedGroup, placement: null }],
    });
    expect(unplace.status).toBe(200);
    expect((await unplace.json()).bookingMoves).toEqual(movesTo(four));
    const replace = await put({ revision: 4, tables: [...joined.slice(0, 2), savedGroup] });
    expect(replace.status).toBe(200);
    expect((await replace.json()).bookingMoves).toEqual(movesTo(savedGroup.label));
    originals[0]!.label = `Window-${suffix}`;
    const split = await put({ revision: 5, tables: originals });
    expect(split.status).toBe(200);
    expect((await split.json()).bookingMoves).toEqual(movesTo(four));
    const repeat = await put({ revision: 6, tables: originals });
    expect(repeat.status).toBe(200);
    expect((await repeat.json()).bookingMoves).toBeUndefined();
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
