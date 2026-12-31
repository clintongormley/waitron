import { DatabaseSync } from "node:sqlite";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  fiscalRecordCount,
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  seatedWith,
  send,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import { deferredCloseKit } from "./testing/deferred-close-fixture.js";
import { createTable } from "./testing/live-table.js";
import { splitPartyBill } from "./testing/serve-line.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { joinTables } from "./testing/table-action-fixture.js";
import { listTablesWithState } from "./working-order-table-state.js";
import "./errors.js";

let venue: BillVenue;
const database = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
beforeEach(async () => {
  venue = await provisionBillVenue(database.db);
});

const { pay, refund, settledCardBill, leaveUnpaid } = settledBillSteps(() => venue);

async function floor(tableId: string) {
  const tables = await inTx(venue, (tx) => listTablesWithState(tx));
  const { outstanding, openingBillId } = tables.find((table) => table.id === tableId)!.party!;
  return { outstanding, openingBillId };
}

async function listed(partyId: string, billId: string) {
  const { json } = await send(venue.app, venue.cookie, "GET", `/api/parties/${partyId}/bills`);
  const bills = json as unknown as { workingOrderId: string; outstanding: string }[];
  return bills.find((bill) => bill.workingOrderId === billId);
}

const splitOff = async (billId: string, lineNo: number) =>
  (await inTx(venue, (tx) => splitPartyBill(tx, venue.cfg, billId, [{ lineNo }]))).billId;

/** A €20.00 bill closed and owing €5.00 after its card refund, beside an open €10.00 one. */
async function closedBesideOpen() {
  const party = await seatedWith(venue, "Octopus", "Croquettes");
  const other = await splitOff(party.tabId, 2);
  await refund(party.tabId, await pay(party.tabId, "card", "20.00"), "5.00");
  return { ...party, other };
}

it("counts a closed bill's €5.00 once its card refund arrives, until it is paid", async () => {
  const { tableId, partyId, tabId, cardId } = await settledCardBill();
  const filed = fiscalRecordCount(venue);
  const arrive = venue.card.holdNextRefund();
  const answer = refund(tabId, cardId, "5.00");
  await vi.waitFor(() => expect(venue.card.refundCalls).toHaveLength(1));
  expect((await floor(tableId)).outstanding).toBe("0.00");

  arrive();
  expect((await answer).json).toMatchObject({ refund: { state: "completed" } });
  expect((await listed(partyId, tabId))?.outstanding).toBe("5.00");
  expect((await floor(tableId)).outstanding).toBe("5.00");

  await pay(tabId, "cash", "5.00");
  expect((await floor(tableId)).outstanding).toBe("0.00");
  expect(fiscalRecordCount(venue)).toBe(filed);
});

it("adds the closed bill to the open one at both joined tables, and opens on it once the other is paid", async () => {
  const { tableId, partyId, tabId, other } = await closedBesideOpen();
  const revision = await partyRevisionOf(venue, tabId);
  const ask = { expectedPartyRevision: revision, otherPartyId: null, operatorId: venue.operatorId };
  const joined = await inTx(venue, async (tx) => {
    const table = await createTable(tx, { label: "Joined", zoneId: venue.zoneId });
    await joinTables(tx, venue.cfg, partyId, table.id, ask);
    return table.id;
  });

  for (const table of [tableId, joined])
    expect(await floor(table)).toEqual({ outstanding: "15.00", openingBillId: other });

  await pay(other, "cash", "10.00");
  expect(await statusOf(venue, other)).toBe("settled");
  expect(await floor(tableId)).toEqual({ outstanding: "5.00", openingBillId: tabId });

  await pay(tabId, "cash", "5.00");
  expect(await floor(tableId)).toEqual({ outstanding: "0.00", openingBillId: other });
});

it("leaves out a closed bill left unpaid", async () => {
  const { tableId, partyId, tabId, other } = await closedBesideOpen();
  expect((await leaveUnpaid(partyId, tabId)).status).toBe(200);

  expect(await floor(tableId)).toEqual({ outstanding: "10.00", openingBillId: other });
});

it("leaves out a bill closed as a deferred payment", async () => {
  const { tableId, partyId, tabId } = await seatedWith(venue, "Octopus", "Croquettes");
  const cardId = await pay(tabId, "card", "20.00");
  const kit = deferredCloseKit(venue, venue.zoneId);
  await kit.close({ ...(await kit.requestFor(tabId, "30.00", partyId)), partyFinish: null });
  expect(await refund(tabId, cardId, "5.00")).toMatchObject({ status: 200 });
  expect(await listed(partyId, tabId)).toMatchObject({ outstanding: "5.00", deferred: true });

  expect((await floor(tableId)).outstanding).toBe("0.00");
});

it("asks no more of the database for three closed bills than for one", async () => {
  const dishes = ["Octopus", "Croquettes", "Steak", "House salad"] as const;
  const { tableId, tabId } = await seatedWith(venue, ...dishes);
  const second = await splitOff(tabId, 2);
  const third = await splitOff(tabId, 3);
  const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
  onTestFinished(() => prepare.mockRestore());
  const queries = async () => {
    prepare.mockClear();
    await floor(tableId);
    return prepare.mock.calls.length;
  };
  await pay(second, "cash", "10.00");
  const one = await queries();
  await pay(third, "cash", "25.00");
  await splitOff(tabId, 4).then((fourth) => pay(fourth, "cash", "12.00"));

  expect(one).toBeGreaterThan(0);
  expect(await queries()).toBe(one);
});
