import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { receivedOnEarlierDay } from "./trading-day.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  timeoutMs: 60_000,
  setup: (db) => seedVenue(db, { timeZone: "Europe/Madrid", dayCutover: "06:00" }),
});

describe("receivedOnEarlierDay", () => {
  it("reads the venue's changeover to place a payment on its trading day", async () => {
    const now = new Date("2026-12-08T09:00:00.000Z");
    await withTransaction(suite.db, async (tx) => {
      expect(await receivedOnEarlierDay(tx, "2026-12-08T04:59:00.000Z", now)).toBe(true);
      expect(await receivedOnEarlierDay(tx, "2026-12-08T05:00:00.000Z", now)).toBe(false);
    });
  });
});
