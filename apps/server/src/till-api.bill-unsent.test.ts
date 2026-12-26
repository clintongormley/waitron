import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import * as partiesApi from "./parties.js";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { parties, products } from "@waitron/db";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { updateProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { holdDiscount } from "./testing/bill-discounts.js";
import type { Logger } from "./logger.js";
import { mergeBills } from "./testing/bill-action-fixture.js";
import {
  cashPayment,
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
import { partyBillEditsForTest } from "./testing/table-action-fixture.js";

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
  return (saved.json as { draft: { id: string; revision: number; lines: { id: string }[] } }).draft;
}

type ListedBill = {
  workingOrderId: string;
  status: string;
  partyId: string;
  leftUnpaid?: boolean;
  unsentAmount?: string;
};

async function billList(partyId: string, app = venue.app) {
  const answer = await request("GET", `/api/parties/${partyId}/bills`, undefined, app);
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

it("reports a bill's unsent dishes beside a bill presented for payment", async () => {
  const party = await seatedWith(venue, "Octopus");
  const presented = await placedCounterBillMovedTo(venue, counterZone, party);
  await saveDraft(party.partyId, party.tabId, ["Small beer"]);
  const bills = await billList(party.partyId);
  expect(bills.find(({ workingOrderId }) => workingOrderId === presented)?.status).toBe("placed");
  expect(unsentOf(bills, party.tabId)).toBe("3.00");
});

it("reports a bill's unsent dishes when the table's other bill was left unpaid", async () => {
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
  expect(unsentOf(bills, second!)).toBe("3.00");
  expect(unsentOf(bills, first)).toBeUndefined();
});

it("reports a bill's unsent dishes when the table's other bill is paid", async () => {
  const { partyId, first, second } = await table(true);
  await saveDraft(partyId, second!, ["Small beer"]);
  const paid = await cashPayment(venue, venue.cookie, first, "20.00");
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const bills = await billList(partyId);
  expect(bills.find(({ workingOrderId }) => workingOrderId === first)?.status).toBe("settled");
  expect(unsentOf(bills, second!)).toBe("3.00");
  expect(unsentOf(bills, first)).toBeUndefined();
});

it("reports nothing at a table with one bill only", async () => {
  const { partyId, first } = await table(false);
  await saveDraft(partyId, first, ["Small beer"]);
  expect(unsentOf(await billList(partyId), first)).toBeUndefined();
});

it("reports nothing when the table's other bill was merged into this one", async () => {
  const { partyId, first, second } = await table(true);
  const expectedPartyRevision = await revisionOf(partyId);
  await inTx(venue, (tx) =>
    mergeBills(tx, venue.cfg, first, second!, {
      partyId,
      expectedPartyRevision,
      operatorId: venue.operatorId,
    }),
  );
  await saveDraft(partyId, first, ["Small beer"]);
  const bills = await billList(partyId);
  expect(new Map(bills.map((bill) => [bill.workingOrderId, bill.status]))).toEqual(
    new Map([
      [first, "open"],
      [second, "abandoned"],
    ]),
  );
  expect(unsentOf(bills, first)).toBeUndefined();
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
  await saveDraft(partyId, first, [TORTE]);
  await saveDraft(partyId, second!, ["Small beer"]);
  const torte = await venue.db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.name, TORTE));
  const logged: Parameters<Logger>[] = [];
  const app: Hono = venue.appWith({ log: (...line) => void logged.push(line) });
  try {
    await inTx(venue, (tx) => updateProduct(tx, torte[0]!.id, { available: false }));
    const bills = await billList(partyId, app);
    expect(unsentOf(bills, first)).toBeUndefined();
    expect(unsentOf(bills, second!)).toBe("3.00");
    expect(logged).toEqual([
      ["warn", "bill.unsent_unpriced", { billId: first, errorCode: "product.unavailable" }],
    ]);
  } finally {
    await inTx(venue, (tx) => updateProduct(tx, torte[0]!.id, { available: true }));
  }
});

it("reports a joined party's bill, which the join brings to this party with its saved draft", async () => {
  const anna = await seatedWith(venue, "Octopus");
  const lewis = await seatedWith(venue, "Small beer");
  await saveDraft(lewis.partyId, lewis.tabId, ["Croquettes"]);
  const joined = await request("POST", `/api/parties/${anna.partyId}/join`, {
    tableId: lewis.tableId,
    expectedEdits: await inTx(venue, (tx) =>
      partyBillEditsForTest(tx, [anna.partyId, lewis.partyId]),
    ),
    expectedPartyRevision: await revisionOf(anna.partyId),
    otherPartyId: lewis.partyId,
    expectedOtherPartyRevision: await revisionOf(lewis.partyId),
  });
  expect(joined.status, JSON.stringify(joined.json)).toBe(200);
  const bills = await billList(anna.partyId);
  expect(bills.find(({ workingOrderId }) => workingOrderId === lewis.tabId)?.partyId).toBe(
    anna.partyId,
  );
  expect(unsentOf(bills, lewis.tabId)).toBe("10.00");
});

async function changeDuringRead(partyId: string, change: () => Promise<void>) {
  const original = partiesApi.readPartyBills;
  const spy = vi.spyOn(partiesApi, "readPartyBills").mockImplementationOnce(async (...args) => {
    const bills = await original(...args);
    await change();
    return bills;
  });
  try {
    return await billList(partyId);
  } finally {
    spy.mockRestore();
  }
}

it("prices sent and unsent dishes together when a discount lands mid-read", async () => {
  const { partyId, first } = await table(true);
  await saveDraft(partyId, first, ["Croquettes"]);
  const during = await changeDuringRead(partyId, () =>
    inTx(venue, async (tx) => {
      const [reason] = await listAdjustmentReasons(tx);
      await holdDiscount(
        tx,
        { reasonId: { complaint: reason!.id }, staffId: venue.operatorId },
        { workingOrderId: first },
      );
    }),
  );
  expect(during).toContainEqual(
    expect.objectContaining({ workingOrderId: first, outstanding: "20.00", unsentAmount: "10.00" }),
  );
  expect(await billList(partyId)).toContainEqual(
    expect.objectContaining({ workingOrderId: first, outstanding: "18.00", unsentAmount: "9.00" }),
  );
});

it("keeps the beer in Still to pay when another till sends it mid-read", async () => {
  const { partyId, first } = await table(true);
  const draft = await saveDraft(partyId, first, ["Small beer"]);
  const during = await changeDuringRead(partyId, async () => {
    const sent = await request("POST", `/api/parties/${partyId}/drafts/${draft.id}/submit`, {
      dining: "eat_in",
      submissionId: randomUUID(),
      draftRevision: draft.revision,
      expectedPartyRevision: await revisionOf(partyId),
      groups: [{ lineIds: [draft.lines[0]!.id], release: "fire" }],
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
  });
  expect(during).toContainEqual(
    expect.objectContaining({ workingOrderId: first, outstanding: "20.00", unsentAmount: "3.00" }),
  );
  const after = await billList(partyId);
  expect(after).toContainEqual(
    expect.objectContaining({ workingOrderId: first, outstanding: "23.00" }),
  );
  expect(unsentOf(after, first)).toBeUndefined();
});
