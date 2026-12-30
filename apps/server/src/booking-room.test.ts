import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { expect, it } from "vitest";
import { moduleCoreServices } from "./parties.js";
import { inTx, setupPartyVenue } from "./testing/party-venue.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("uses the venue day, skips the missing hour and takes the first repeated minute", async () => {
  const venue = await setupPartyVenue(suite.db);
  await seedBusinessDay(suite.db, { timeZone: "Europe/Madrid", dayCutover: "05:00:00" });
  const { bookingRoom } = moduleCoreServices(venue.cfg, [], () => new Date());
  const arrival = (date: string, time: string) =>
    inTx(venue, (tx) => bookingRoom.arrival(tx, { date, time }));
  expect(await arrival("2026-03-29", "00:15")).toEqual({
    instant: new Date("2026-03-28T23:15:00Z"),
    businessDay: "2026-03-28",
  });
  expect(await arrival("2026-03-29", "02:30")).toBeNull();
  expect(await arrival("2026-10-25", "02:30:00")).toEqual({
    instant: new Date("2026-10-25T00:30:00Z"),
    businessDay: "2026-10-24",
  });
  expect((await arrival("2026-10-25", "02:30:45"))?.instant).toEqual(
    new Date("2026-10-25T00:30:45Z"),
  );
  expect((await arrival("2026-10-25", "05:00"))?.businessDay).toBe("2026-10-25");
});
