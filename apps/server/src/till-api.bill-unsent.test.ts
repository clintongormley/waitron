import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { products } from "@waitron/db";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { updateProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { holdDiscount } from "./testing/bill-discounts.js";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";
import { observedDraftCommandBody } from "./testing/draft-command-fixture.js";

let venue: BillVenue;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

async function request(method: string, path: string, body?: unknown) {
  return send(
    venue.app,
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

async function billList(partyId: string) {
  const answer = await request("GET", `/api/parties/${partyId}/bills`);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json as unknown as { workingOrderId: string; unsentAmount?: string }[];
}

function unsentOf(bills: { workingOrderId: string; unsentAmount?: string }[], billId: string) {
  return bills.find(({ workingOrderId }) => workingOrderId === billId)!.unsentAmount;
}

it("reports what a bill's saved unsent dishes add, at a table with two unpaid bills", async () => {
  const { partyId, first, second } = await table(true);
  await saveDraft(partyId, second!, ["Small beer"]);
  const bills = await billList(partyId);
  expect(unsentOf(bills, second!)).toBe("3.00");
  expect(unsentOf(bills, first)).toBeUndefined();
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
  try {
    await inTx(venue, (tx) => updateProduct(tx, tarta[0]!.id, { available: false }));
    const bills = await billList(partyId);
    expect(unsentOf(bills, first)).toBeUndefined();
    expect(unsentOf(bills, second!)).toBe("3.00");
  } finally {
    await inTx(venue, (tx) => updateProduct(tx, tarta[0]!.id, { available: true }));
  }
});
