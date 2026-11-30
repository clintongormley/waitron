import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import { expect, it } from "vitest";
import { parties, products } from "@waitron/db";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { updateProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { holdDiscount } from "./testing/bill-discounts.js";
import type { Logger } from "./logger.js";
import {
  inTx,
  placedCounterBillMovedTo,
  provisionBillVenue,
  seatedWith,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";
import { observedDraftCommandBody } from "./testing/draft-command-fixture.js";
import { closingEditsForTest } from "./testing/party-close-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";

let venue: BillVenue;
let counterZone: string;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    counterZone = (
      await inTx(venue, (tx) => offerProducts(tx, { zone: "counter", orderStart: "counter" }))
    ).zoneId;
  },
});

async function request(method: string, path: string, body?: unknown, app = venue.app) {
  return send(
    app,
    venue.cookie,
    method,
    path,
    await observedDraftCommandBody(venue.db, method, path, body),
  );
}

/** A party whose opening bill holds a sent Octopus, with a second bill when `twoBills`. */
async function table(twoBills: boolean) {
  const seated = await seatedWith(venue, "Octopus");
  if (!twoBills) return { partyId: seated.partyId, first: seated.tabId, second: undefined };
  const created = await request("POST", `/api/parties/${seated.partyId}/bills`, {
    expectedPartyRevision: seated.revision,
  });
  expect(created.status, JSON.stringify(created.json)).toBe(200);
  const bills = await billList(seated.partyId);
  const second = bills.find(({ workingOrderId }) => workingOrderId !== seated.tabId)!;
  return { partyId: seated.partyId, first: seated.tabId, second: second.workingOrderId };
}

async function saveDraft(partyId: string, billId: string, names: string[]) {
  const saved = await request("PUT", `/api/parties/${partyId}/drafts`, {
    billId,
    draftId: null,
    revision: 0,
    lines: names.map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
  });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
}

type ListedBill = {
  workingOrderId: string;
  status: string;
  leftUnpaid?: boolean;
  unsentAmount?: string;
};

async function billList(partyId: string, query = "", app = venue.app) {
  const answer = await request("GET", `/api/parties/${partyId}/bills${query}`, undefined, app);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json as unknown as ListedBill[];
}

function unsentOf(bills: ListedBill[], billId: string) {
  return bills.find(({ workingOrderId }) => workingOrderId === billId)!.unsentAmount;
}

async function revisionOf(partyId: string) {
  const [row] = await venue.db
    .select({ revision: parties.revision })
    .from(parties)
    .where(eq(parties.id, partyId));
  return row!.revision;
}

it("reports what a bill's saved unsent dishes add, at a table with two unpaid bills", async () => {
  const { partyId, first, second } = await table(true);
  await saveDraft(partyId, second!, ["Small beer"]);
  const bills = await billList(partyId);
  expect(unsentOf(bills, second!)).toBe("3.00");
  expect(unsentOf(bills, first)).toBeUndefined();
});

it("counts a bill presented for payment towards two unpaid bills", async () => {
  const party = await seatedWith(venue, "Octopus");
  const presented = await placedCounterBillMovedTo(venue, counterZone, party);
  await saveDraft(party.partyId, party.tabId, ["Small beer"]);
  const bills = await billList(party.partyId);
  expect(bills.find(({ workingOrderId }) => workingOrderId === presented)?.status).toBe("placed");
  expect(unsentOf(bills, party.tabId)).toBe("3.00");
});

it("does not count a bill left unpaid towards two unpaid bills", async () => {
  const { partyId, first, second } = await table(true);
  await saveDraft(partyId, second!, ["Small beer"]);
  const departed = await request("POST", `/api/parties/${partyId}/unpaid-departure`, {
    billId: first,
    expectedPartyRevision: await revisionOf(partyId),
    expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, partyId)),
    reason: "Guests left without paying",
    override: { personId: venue.adminId, pin: "1234" },
  });
  expect(departed.status, JSON.stringify(departed.json)).toBe(200);
  const bills = await billList(partyId);
  expect(bills.find(({ workingOrderId }) => workingOrderId === first)?.leftUnpaid).toBe(true);
  expect(unsentOf(bills, second!)).toBeUndefined();
});

it("leaves unpriced the bill the asking till has on screen", async () => {
  const { partyId, first, second } = await table(true);
  await saveDraft(partyId, first, ["Croquettes"]);
  await saveDraft(partyId, second!, ["Small beer"]);
  const bills = await billList(partyId, `?shownBillId=${second!}`);
  expect(unsentOf(bills, second!)).toBeUndefined();
  expect(unsentOf(bills, first)).toBe("10.00");
});

it("refuses a bill on screen that is not an id", async () => {
  const { partyId } = await table(true);
  const answer = await request("GET", `/api/parties/${partyId}/bills?shownBillId=nope`);
  expect(answer).toEqual({
    status: 400,
    json: { code: "shared.invalid_id", params: { kind: "WorkingOrderId", value: "nope" } },
  });
});

it("reports nothing at a table with one unpaid bill", async () => {
  const { partyId, first } = await table(false);
  await saveDraft(partyId, first, ["Small beer"]);
  expect(unsentOf(await billList(partyId), first)).toBeUndefined();
});

it("reports nothing for a saved draft that holds no dishes", async () => {
  const { partyId, second } = await table(true);
  await saveDraft(partyId, second!, []);
  expect(unsentOf(await billList(partyId), second!)).toBeUndefined();
});

it("reports the rise of the box's quote where a pending discount takes its share", async () => {
  const { partyId, first, second } = await table(true);
  await inTx(venue, async (tx) => {
    const [reason] = await listAdjustmentReasons(tx);
    await holdDiscount(
      tx,
      { reasonId: { complaint: reason!.id }, staffId: venue.operatorId },
      { workingOrderId: first },
    );
  });
  await saveDraft(partyId, first, ["Croquettes"]);
  await saveDraft(partyId, second!, ["Small beer"]);
  const bills = await billList(partyId);
  // 10% off Octopus 20.00 and Croquettes 10.00: 27.00 against the saved 18.00.
  expect(unsentOf(bills, first)).toBe("9.00");
  expect(unsentOf(bills, second!)).toBe("3.00");
});

it("still answers when a bill's saved dish can no longer be sold, leaving that bill unpriced", async () => {
  const { partyId, first, second } = await table(true);
  await saveDraft(partyId, first, ["Tarta"]);
  await saveDraft(partyId, second!, ["Small beer"]);
  const tarta = await venue.db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.name, "Tarta"));
  const logged: Parameters<Logger>[] = [];
  const app: Hono = venue.appWith({ log: (...line) => void logged.push(line) });
  try {
    await inTx(venue, (tx) => updateProduct(tx, tarta[0]!.id, { available: false }));
    const bills = await billList(partyId, "", app);
    expect(unsentOf(bills, first)).toBeUndefined();
    expect(unsentOf(bills, second!)).toBe("3.00");
    expect(logged).toEqual([
      ["warn", "bill_list.unsent_unpriced", { billId: first, errorCode: "product.unavailable" }],
    ]);
  } finally {
    await inTx(venue, (tx) => updateProduct(tx, tarta[0]!.id, { available: true }));
  }
});
