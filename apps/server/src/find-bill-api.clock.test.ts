import { expect, it } from "vitest";
import type { TrustedClock } from "@waitron/fiscal";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { provisionBillVenue, seatedWith, send, type BillVenue } from "./testing/bill-venue.js";
import { systemClock } from "./till-backend.js";
import "./errors.js";

let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

function clockAt(instant: Date): TrustedClock {
  const base = systemClock();
  const reading = { ...base.now(), instant };
  return { ...base, now: () => reading };
}

const DAY = 24 * 60 * 60 * 1000;

it("Find a bill marks a bill opened today as an earlier day's by the box's clock, not the system's", async () => {
  const { tabId } = await seatedWith(venue, "Octopus");
  const later = venue.appAt(clockAt(new Date(Date.now() + 3 * DAY)));
  const now = venue.appAt(clockAt(new Date()));

  const one = await send(later, venue.cookie, "GET", `/api/bills/${tabId}`);
  const list = await send(later, venue.cookie, "GET", "/api/bills");
  const today = await send(now, venue.cookie, "GET", `/api/bills/${tabId}`);

  expect(one.status, JSON.stringify(one.json)).toBe(200);
  expect(one.json).toMatchObject({ earlierDay: true });
  expect(list.status, JSON.stringify(list.json)).toBe(200);
  expect(
    (list.json.rows as { workingOrderId: string }[]).find((row) => row.workingOrderId === tabId),
  ).toMatchObject({
    earlierDay: true,
  });
  expect(today.json).toMatchObject({ earlierDay: false });
});
