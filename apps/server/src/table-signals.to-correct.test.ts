import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { billReopenings, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { reopenForAdvance } from "./bill-reopen.js";
import { BY_DAY_CLOSE } from "./by-day-close.js";
import { splitBill } from "./testing/bill-action-fixture.js";
import { inTx, seatedWith } from "./testing/bill-venue.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { createTable } from "./testing/live-table.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { floorRow } from "./testing/party-venue.js";
import {
  payInCash,
  printed,
  printReopened,
  reopenInPlace,
  revisionOf,
} from "./testing/split-after-print-fixture.js";
import { joinTables } from "./testing/table-action-fixture.js";
import { TORTE } from "./testing/venue-dessert.js";
import { offerProducts } from "./testing/zone-offers.js";

let venue: OrderVenue;
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, async (tx) => {
      await offerProducts(tx, { zone: "tables" });
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
      adminCookie = await fixture.adminTillCookie(tx, venue);
    });
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

type Seated = Awaited<ReturnType<typeof seatedWith>>;

/** Prints the party's bill of one Torte (18.00) and pays it. */
async function paid(party: Seated): Promise<Seated> {
  await printed(venue, party);
  await payInCash(venue, party.tabId, "18.00");
  return party;
}

async function reopened(party: Seated): Promise<Seated> {
  const answer = await reopenInPlace(venue, party.tabId);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return party;
}

async function marksOn(tableId: string) {
  return (await floorRow(venue, tableId)).signals.filter((signal) => signal.kind === "to_correct");
}

function markOf(billId: string, document: "receipt" | "invoice") {
  const [row] = venue.db
    .select({ reopenedAt: billReopenings.reopenedAt })
    .from(billReopenings)
    .where(eq(billReopenings.workingOrderId, billId))
    .all();
  return {
    kind: "to_correct",
    billId,
    document,
    reopenedBy: venue.operatorId,
    reopenedAt: row!.reopenedAt,
  };
}

describe("a table's receipt to correct", () => {
  it("names the reopened bill, who reopened it and when, until the bill is closed again", async () => {
    const party = await paid(await seatedWith(venue, TORTE));
    const { tabId, tableId } = party;
    expect(await marksOn(tableId)).toEqual([]);

    await reopened(party);
    expect(await marksOn(tableId)).toEqual([markOf(tabId, "receipt")]);

    const closed = await printReopened(venue, tabId);
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(await marksOn(tableId)).toEqual([]);
  });

  it("names nobody for a bill the day close reopened", async () => {
    const { tabId, tableId } = await paid(await seatedWith(venue, TORTE));
    await inTx(venue, (tx) => reopenForAdvance(tx, venue, tabId, BY_DAY_CLOSE));
    expect(await marksOn(tableId)).toEqual([{ ...markOf(tabId, "receipt"), reopenedBy: null }]);
  });

  it("says invoice for a bill issued as a full invoice", async () => {
    const party = await seatedWith(venue, TORTE);
    await fixture.chooseFullInvoice(venue, party.tabId);
    const { tabId, tableId } = await reopened(await paid(party));
    expect(await marksOn(tableId)).toEqual([markOf(tabId, "invoice")]);
  });

  it("says invoice for a bill whose receipt was made a full invoice", async () => {
    const party = await paid(await seatedWith(venue, TORTE));
    await fixture.makeFullInvoice(venue.app, adminCookie, await fixture.saleOf(venue, party.tabId));
    const { tabId, tableId } = await reopened(party);
    expect(await marksOn(tableId)).toEqual([markOf(tabId, "invoice")]);
  });

  it("lists a table's reopened bills oldest reopening first", async () => {
    const first = await seatedWith(venue, TORTE, "Steak");
    const { billId: secondId } = await inTx(venue, (tx) =>
      splitBill(tx, venue.cfg, first.tabId, [{ lineNo: 2 }], {
        expectedPartyRevision: revisionOf(venue, first.partyId),
        operatorId: venue.operatorId,
      }),
    );
    const second = { ...first, tabId: secondId };
    await paid(first);
    await printed(venue, second);
    await payInCash(venue, secondId, "25.00");
    await reopened(second);
    await reopened(first);
    expect(await marksOn(first.tableId)).toEqual([
      markOf(secondId, "receipt"),
      markOf(first.tabId, "receipt"),
    ]);
  });

  it("shows on every table the party has joined", async () => {
    const party = await seatedWith(venue, TORTE);
    const { id: joinedId } = await inTx(venue, (tx) =>
      createTable(tx, { label: "Joined table", zoneId: venue.zoneId }),
    );
    await inTx(venue, (tx) =>
      joinTables(tx, venue.cfg, party.partyId, joinedId, {
        expectedPartyRevision: revisionOf(venue, party.partyId),
        operatorId: venue.operatorId,
      }),
    );
    await reopened(await paid(party));

    const mark = markOf(party.tabId, "receipt");
    expect(await marksOn(party.tableId)).toEqual([mark]);
    expect(await marksOn(joinedId)).toEqual([mark]);
  });
});
