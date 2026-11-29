import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { sql } from "drizzle-orm";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer, seedVenue } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { TrustedClock } from "@waitron/fiscal";
import type { Logger } from "./logger.js";
import { mountMenuApi } from "./menu-api.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import { seedLegacySellingUnits } from "./testing/seed-units.js";
import "./errors.js";

// A dated dine-in list, so the rate answered depends on which day it is read for.
vi.mock("@waitron/menu", async (original) => {
  const actual = await original<typeof import("@waitron/menu")>();
  return {
    ...actual,
    readVenueVatRates: async (...args: Parameters<typeof actual.readVenueVatRates>) => ({
      ...(await actual.readVenueVatRates(...args)),
      dineIn: [
        { from: null, rate: "10.00" },
        { from: "2030-01-01", rate: "4.00" },
        { from: "2032-01-01", rate: "21.00" },
      ],
    }),
  };
});

let managerId: string;

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS],
  timeoutMs: 60_000,
  setup: async (db) => {
    await seedTaxpayer(db);
    await seedLegacySellingUnits(db);
    await seedVenue(db, { name: "Main", invoiceLocales: ["es-ES"], timeZone: "Europe/Madrid" });
    const [manager] = await seedPersons(db, { displayName: "Anna Manager", role: "manager" });
    managerId = manager!.id;
  },
});

const noopLog: Logger = () => {};

afterEach(() => {
  vi.useRealTimers();
});

describe("the menu settings answer", () => {
  it("reads the dine-in rate's day and takeawayVatToday from the menu API's clock, not the process's Date", async () => {
    const app = new Hono();
    mountMenuApi(
      app,
      {
        db: suite.db,
        clock: clockAtIso("2031-06-15T10:00:00.000Z"),
        clockUnconfirmed: () => false,
        venueLocale: "es-ES",
      },
      noopLog,
    );
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2025-06-15T10:00:00.000Z"));
    // Started under the faked Date, since a sign-in read across a backward clock step has ended.
    const session = await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { method: "password", personId: managerId }),
    );
    const cookie = `${MANAGEMENT_COOKIE}=${session.token}`;

    const loaded = await app.request("/management-api/menu-settings", { headers: { cookie } });

    expect(loaded.status).toBe(200);
    expect(await loaded.json()).toMatchObject({
      dineInVatRate: "4.00",
      takeawayVatToday: "2031-06-15",
    });
  });

  it("pairs the dine-in rate with takeawayVatToday from one reading, when the clock passes the venue's midnight between reads", async () => {
    // Madrid's midnight on 1 January 2032 is 23:00 UTC; the dine-in rate changes that day.
    const readings = [
      clockAtIso("2031-12-31T22:59:59.999Z"),
      clockAtIso("2031-12-31T23:00:00.000Z"),
    ];
    let reads = 0;
    const clock: TrustedClock = {
      now: () => readings[Math.min(reads++, 1)]!.now(),
      anchor: (trusted) => readings[0]!.anchor(trusted),
      currentAnchor: () => readings[0]!.currentAnchor(),
    };
    const app = new Hono();
    mountMenuApi(
      app,
      { db: suite.db, clock, clockUnconfirmed: () => false, venueLocale: "es-ES" },
      noopLog,
    );
    const session = await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { method: "password", personId: managerId }),
    );

    const loaded = await app.request("/management-api/menu-settings", {
      headers: { cookie: `${MANAGEMENT_COOKIE}=${session.token}` },
    });

    expect(loaded.status).toBe(200);
    expect(await loaded.json()).toMatchObject({
      dineInVatRate: "4.00",
      takeawayVatToday: "2031-12-31",
    });
  });

  it("refuses a dated dine-in rate while the saved zone is broken, naming the fault", async () => {
    const app = new Hono();
    mountMenuApi(
      app,
      {
        db: suite.db,
        clock: clockAtIso("2031-06-15T10:00:00.000Z"),
        clockUnconfirmed: () => false,
        venueLocale: "es-ES",
      },
      noopLog,
    );
    const session = await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { method: "password", personId: managerId }),
    );
    const zone = (value: string) =>
      suite.db.run(
        sql`update settings set doc = json_set(doc, '$.timeZone', ${value}) where module = 'business_day'`,
      );
    await zone("Invalid/Zone");
    try {
      const loaded = await app.request("/management-api/menu-settings", {
        headers: { cookie: `${MANAGEMENT_COOKIE}=${session.token}` },
      });
      expect(await loaded.json()).toMatchObject({
        error: { code: "venue.time_zone_invalid", params: { reason: "invalid" } },
      });
    } finally {
      await zone("Europe/Madrid");
    }
  });
});
