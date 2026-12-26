import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillAdvances } from "./bill-advances.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";

let current: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    current = await provisionAdvanceVenue(db);
  },
});

it("reads two advances of one instant and one number, in two series, by their receipts' ids", async () => {
  const { venue, offerFor } = current;
  const reading = venue.clock.now();
  const clock = { ...venue.clock, now: () => reading };
  const { billId, advanceSaleId: booking } = await bookedParty(
    { venue: { ...venue, clock }, offerFor: () => offerFor("Salad bowl") },
    "Set dinner",
    { quantity: "4", amount: "20.00" },
  );
  // Issued second, so its id sorts after the booking's; left to itself the database reads a bill's
  // payments by submission id, where the booking's sorts last.
  const advance = await advanceBills(() => current).advance(billId, "20.00", venue.appAt(clock));
  const taken = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/booking-payments`,
    { submissionId: "ffffffff-ffff-4fff-bfff-ffffffffffff", advanceSaleId: booking },
  );
  expect(taken.status, JSON.stringify(taken.json)).toBe(200);
  const issuedAt = reading.instant.toISOString();
  expect(
    venue.db.all(sql`select s.id, s.issued_at as issuedAt, s.invoice_number as number
      from sales s join bill_advances b on b.advance_sale_id = s.id order by b.rowid`),
  ).toEqual([advance, booking].map((id) => ({ id, issuedAt, number: 1 })));

  const { credits } = await inTx(venue, (tx) => readBillAdvances(tx, [billId]));

  expect(credits.get(billId)!.map(({ saleId }) => saleId)).toEqual([booking, advance]);
});
