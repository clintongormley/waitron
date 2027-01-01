import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { DatabaseSync } from "node:sqlite";
import { expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readBillBalance } from "./bill-balance.js";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import { splitPartyBill } from "./testing/serve-line.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { printBill, reopenInPlace, revisionOf } from "./testing/split-after-print-fixture.js";
import "./errors.js";

// A party's "bill requested" mark, and its settled stamp, wait for its open and printed bills, and
// not for a closed bill that a refund left owing.
let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const { pay, refund, discountDish, closeReopenedByPrint, expectHeldOverpaid } = settledBillSteps(
  () => venue,
);

const requestOf = (partyId: string) =>
  venue.db.all<{ requested: string | null; settled: string | null }>(
    sql`select bill_requested_at as requested, quiet_settled_at as settled
      from parties where id = ${partyId}`,
  )[0]!;

async function requestTheBill(partyId: string) {
  const asked = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/parties/${partyId}/bill-request`,
    {
      requested: true,
      expectedPartyRevision: revisionOf(venue, partyId),
      submissionId: randomUUID(),
    },
  );
  expect(asked.status, JSON.stringify(asked.json)).toBe(200);
}

/** A party whose €20 bill A was paid by card and closed, then €5 of it given back, so A owes €5;
 * its €10 bill B then paid in cash; the bill asked for before any of it. */
async function aOwesAfterBSettles() {
  const { partyId, tabId: billA } = await seatedWith(venue, "Octopus", "Croquettes");
  const { billId: billB } = await inTx(venue, (tx) =>
    splitPartyBill(tx, venue.cfg, billA, [{ lineNo: 2 }]),
  );
  await requestTheBill(partyId);
  const cardId = await pay(billA, "card", "20.00");
  expect(await statusOf(venue, billA)).toBe("settled");
  expect((await refund(billA, cardId, "5.00")).status).toBe(200);
  await pay(billB, "cash", "10.00");
  expect(await statusOf(venue, billB)).toBe("settled");
  return { partyId, billA };
}

it("clears once the other bill is paid, though closed bill A owes €5", async () => {
  const { partyId, billA } = await aOwesAfterBSettles();

  expect(requestOf(partyId)).toEqual({ requested: null, settled: expect.any(String) });
  expect(await inTx(venue, (tx) => readBillBalance(tx, billA, { now: null }))).toMatchObject({
    status: "settled",
    outstanding: "5.00",
  });
});

it("stands while a printed bill is unpaid beside a closed bill that owes €5", async () => {
  const { partyId, tabId: billA } = await seatedWith(venue, "Octopus", "Croquettes");
  const { billId: billB } = await inTx(venue, (tx) =>
    splitPartyBill(tx, venue.cfg, billA, [{ lineNo: 2 }]),
  );
  await requestTheBill(partyId);
  const printed = await printBill(venue, { partyId }, billB, true);
  expect(printed.status, JSON.stringify(printed.json)).toBe(200);
  const cardId = await pay(billA, "card", "20.00");
  expect((await refund(billA, cardId, "5.00")).status).toBe(200);
  expect(requestOf(partyId)).toEqual({ requested: expect.any(String), settled: null });

  await pay(billB, "cash", "10.00");

  expect(requestOf(partyId)).toEqual({ requested: null, settled: expect.any(String) });
});

it("clears once the other bill is paid, though bill A closed again paid over by €5", async () => {
  const { partyId, tabId: billA } = await seatedWith(venue, "Octopus", "Croquettes");
  const { billId: billB } = await inTx(venue, (tx) =>
    splitPartyBill(tx, venue.cfg, billA, [{ lineNo: 2 }]),
  );
  await pay(billA, "card", "20.00");
  expect((await reopenInPlace(venue, billA)).status).toBe(200);
  expect((await discountDish(billA, "Octopus", "5.00")).status).toBe(200);
  await closeReopenedByPrint(billA);
  await requestTheBill(partyId);

  await pay(billB, "cash", "10.00");

  expect(requestOf(partyId)).toEqual({ requested: null, settled: expect.any(String) });
  await expectHeldOverpaid(billA, "5.00");
});

it("a bill paid in full, its bill asked for, reads no closed bill's money as it settles", async () => {
  const { partyId, tabId } = await seatedWith(venue, "Octopus", "Croquettes");
  await requestTheBill(partyId);
  const texts: string[] = [];
  const prepare = DatabaseSync.prototype.prepare;
  const spy = vi.spyOn(DatabaseSync.prototype, "prepare").mockImplementation(function (
    this: DatabaseSync,
    text,
  ) {
    texts.push(text);
    return prepare.call(this, text);
  });
  try {
    await pay(tabId, "cash", "30.00");
  } finally {
    spy.mockRestore();
  }

  expect(requestOf(partyId)).toEqual({ requested: null, settled: expect.any(String) });
  // One: the payment's answer reads the settled bill's balance.
  expect(texts.filter((text) => text.includes(" as owed"))).toHaveLength(1);
});

it("paying a party's bills one by one never reads the other settled bills' money", async () => {
  const { partyId, tabId: billA } = await seatedWith(
    venue,
    "Octopus",
    "Croquettes",
    "Steak",
    "House salad",
  );
  const split = async (lineNo: number) =>
    (await inTx(venue, (tx) => splitPartyBill(tx, venue.cfg, billA, [{ lineNo }]))).billId;
  const bills: [string, string][] = [
    [billA, "20.00"],
    [await split(2), "10.00"],
    [await split(3), "25.00"],
    [await split(4), "12.00"],
  ];
  await requestTheBill(partyId);
  const closedReads: number[] = [];
  const prepare = DatabaseSync.prototype.prepare;
  for (const [billId, amount] of bills) {
    let reads = 0;
    const spy = vi.spyOn(DatabaseSync.prototype, "prepare").mockImplementation(function (
      this: DatabaseSync,
      text,
    ) {
      if (text.includes(" as owed")) reads += 1;
      return prepare.call(this, text);
    });
    try {
      await pay(billId, "cash", amount);
    } finally {
      spy.mockRestore();
    }
    expect(await statusOf(venue, billId)).toBe("settled");
    closedReads.push(reads);
  }

  expect(requestOf(partyId)).toEqual({ requested: null, settled: expect.any(String) });
  // One each: the payment's answer reads its own settled bill's balance.
  expect(closedReads).toEqual([1, 1, 1, 1]);
});
