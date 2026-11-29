import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import { takeawayVatDay, takeawayVatToday } from "./takeaway-vat-day.js";

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS],
  setup: async (db) => {
    await seedVenue(db, { name: "Main", timeZone: "Europe/Madrid" });
  },
});

describe("takeawayVatDay", () => {
  it("is the venue's calendar day: a Madrid venue at 23:30 UTC on the 31st is on the 1st", async () => {
    const clock = clockAtIso("2026-12-31T23:30:00.000Z");
    const day = await withTransaction(suite.db, (tx) =>
      takeawayVatDay(tx, { clock, clockUnconfirmed: () => false }, clock.now().instant),
    );
    expect(day).toBe("2027-01-01");
  });

  it("reads the clock it is given, whatever Date says", async () => {
    const clock = clockAtIso("2031-06-15T10:00:00.000Z");
    const day = await withTransaction(suite.db, (tx) =>
      takeawayVatDay(tx, { clock, clockUnconfirmed: () => false }, clock.now().instant),
    );
    expect(day).toBe("2031-06-15");
  });

  it("refuses clock.unconfirmed while the start waits for its time", async () => {
    const clock = clockAtIso("2031-06-15T10:00:00.000Z");
    await expect(
      withTransaction(suite.db, (tx) =>
        takeawayVatDay(tx, { clock, clockUnconfirmed: () => true }, clock.now().instant),
      ),
    ).rejects.toMatchObject({ code: "clock.unconfirmed" });
  });
});

describe("takeawayVatToday", () => {
  it("answers the day without asking whether the time is confirmed", async () => {
    const day = await withTransaction(suite.db, (tx) =>
      takeawayVatToday(tx, clockAtIso("2026-12-31T23:30:00.000Z")),
    );
    expect(day).toBe("2027-01-01");
  });
});
