import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { createTable } from "./testing/live-table.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import {
  finishTable,
  payInCash,
  reopenInPlace,
  revisionOf,
  serve,
} from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let venue: OrderVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, (tx) => offerProducts(tx, { zone: "tables" }));
  },
});

const placeOf = (billId: string) =>
  venue.db.get<{ party: string; number: number }>(sql`select party_id as party,
    bill_number as number from working_orders where id = ${billId}`)!;

it.each([
  ["finished", true, "party.not_open"],
  ["open", false, "bill.reopened"],
])("a bill reopened from a table still %s stays on it", async (_c, finished, code) => {
  const { partyId, tabId } = await seatedWith(venue, "Octopus");
  await serve(venue, { partyId }, tabId);
  await payInCash(venue, tabId, "20.00");
  if (finished) await finishTable(venue, { partyId });
  expect((await reopenInPlace(venue, tabId)).status).toBe(200);
  const before = placeOf(tabId);
  expect(before.party).toBe(partyId);

  const { id: tableId } = await inTx(venue, (tx) =>
    createTable(tx, { label: `Free ${code}`, zoneId: venue.zoneId }),
  );
  const answer = await send(venue.app, venue.supervisorTill, "POST", `/api/bills/${tabId}/move`, {
    partyId,
    expectedPartyRevision: revisionOf(venue, partyId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, tabId))],
    to: { tableId },
  });
  expect(answer).toMatchObject({ status: 409, json: { code } });
  expect(placeOf(tabId)).toEqual(before);
});
