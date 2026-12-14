import { randomUUID } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { createAdjustmentReason } from "@waitron/adjustments";
import { billPayments } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { REASONS } from "./testing/adjustment-venue.js";
import { holdTenPercent, salesOf } from "./testing/bill-discounts.js";
import { inTx, seatedWith } from "./testing/bill-venue.js";
import { printed, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { deferredCloseVenue, type DeferredCloseKit } from "./testing/deferred-close-fixture.js";
import { readPendingOff } from "./bill-discounts-off-sql.js";
import { parseBillsQuery } from "./find-bill-query.js";
import { readFindBill, readFindBills } from "./find-bill-bills.js";
import { readOrderDetail } from "./orders-detail.js";
import { listOrders } from "./orders-list.js";
import { readBillsOfParties } from "./parties.js";
import { listCounterWaiting } from "./working-order-counter.js";
import { getHeldOrder, getPlacedCounterOrder, listHeldOrders } from "./working-order-held-read.js";
import { listTablesWithState } from "./working-order-table-state.js";
import "./errors.js";

// Every case holds 10% on the whole bill: each reader's total is 90% of the bill's lines, so a
// reader that sums its lines alone answers the undiscounted figure and fails.
let t: DeferredCloseKit;
let complaint: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    t = await deferredCloseVenue(db);
    complaint = await inTx(
      t.venue,
      async (tx) => (await createAdjustmentReason(tx, REASONS.complaint)).id,
    );
  },
});

function received(billId: string, applied: number) {
  return inTx(t.venue, (tx) =>
    tx.insert(billPayments).values({
      workingOrderId: billId,
      submissionId: randomUUID(),
      fingerprint: randomUUID(),
      kind: "contribution",
      method: "cash",
      applied,
      tendered: applied,
      tip: 0,
      state: "received",
      receivedAt: new Date().toISOString(),
      requestedBy: t.venue.operatorId,
      source: "device",
      deviceId: t.venue.deviceId,
    }),
  );
}

async function partyBill(partyId: string, billId: string) {
  const bills = await inTx(t.venue, (tx) => readBillsOfParties(tx, [partyId]));
  return bills.get(partyId)!.find((bill) => bill.workingOrderId === billId)!;
}

const findQuery = (values: Record<string, string> = {}) =>
  parseBillsQuery(new URLSearchParams(values));

describe("an open bill's SQL totals take off its pending discounts", () => {
  it("party bills: the total, what is outstanding and what is overpaid", async () => {
    const part = await seatedWith(t.venue, "House salad");
    await holdTenPercent(t.venue, complaint, part.tabId);
    await received(part.tabId, 500);
    const over = await seatedWith(t.venue, "House salad");
    await holdTenPercent(t.venue, complaint, over.tabId);
    await received(over.tabId, 1100);

    expect(await partyBill(part.partyId, part.tabId)).toMatchObject({
      total: "10.80",
      outstanding: "5.80",
    });
    const overpaid = await partyBill(over.partyId, over.tabId);
    expect(overpaid).toMatchObject({ total: "10.80", outstanding: "0.00", overpaid: "0.20" });
  });

  it("a bill holding no pending discount keeps its lines' total", async () => {
    const plain = await seatedWith(t.venue, "House salad");

    expect(await partyBill(plain.partyId, plain.tabId)).toMatchObject({
      total: "12.00",
      outstanding: "12.00",
    });
  });

  it("held orders", async () => {
    const party = await seatedWith(t.venue, "House salad");
    await holdTenPercent(t.venue, complaint, party.tabId);

    const held = await listHeldOrders({ db: t.venue.db });

    expect(held.find((order) => order.id === party.tabId)).toMatchObject({ total: "10.80" });
  });

  it("the held order read back, a placed Counter order included", async () => {
    const party = await seatedWith(t.venue, "House salad");
    await holdTenPercent(t.venue, complaint, party.tabId);
    const placed = await t.counterOrder("placed");
    await holdTenPercent(t.venue, complaint, placed);

    expect(await getHeldOrder({ db: t.venue.db }, party.tabId)).toMatchObject({ total: "10.80" });
    expect(await getPlacedCounterOrder({ db: t.venue.db }, placed)).toMatchObject({
      total: "16.20",
    });
  });

  it("the held order read back holding no pending discount keeps its lines' total", async () => {
    const plain = await seatedWith(t.venue, "House salad");

    expect(await getHeldOrder({ db: t.venue.db }, plain.tabId)).toMatchObject({ total: "12.00" });
  });

  it("the floor's tab total", async () => {
    const party = await seatedWith(t.venue, "House salad", "Small beer");
    await holdTenPercent(t.venue, complaint, party.tabId);

    const tables = await inTx(t.venue, (tx) => listTablesWithState(tx));

    expect(tables.find((table) => table.party?.id === party.partyId)).toMatchObject({
      tabTotal: "13.50",
    });
  });

  it("the counter's waiting list, a placed Counter order included", async () => {
    const placed = await t.counterOrder("placed");
    await holdTenPercent(t.venue, complaint, placed);

    const waiting = await listCounterWaiting({ db: t.venue.db });

    expect(waiting.find((order) => order.id === placed)).toMatchObject({ total: "16.20" });
  });

  it("the orders list, and what it owes", async () => {
    const party = await seatedWith(t.venue, "House salad");
    await holdTenPercent(t.venue, complaint, party.tabId);
    await received(party.tabId, 500);

    const page = await inTx(t.venue, (tx) =>
      listOrders(tx, { status: "all", dates: "any", credited: false, limit: 500, scope: "all" }),
    );

    expect(page.rows.find((row) => row.id === party.tabId)).toMatchObject({
      total: "10.80",
      stillOwed: "5.80",
    });
  });

  it("Find bill, what it owes, and its place when sorted by total", async () => {
    const discounted = await seatedWith(t.venue, "Steak");
    await holdTenPercent(t.venue, complaint, discounted.tabId);
    await received(discounted.tabId, 500);
    const between = await seatedWith(t.venue, "Octopus", "Small beer");

    expect(await inTx(t.venue, (tx) => readFindBill(tx, discounted.tabId))).toMatchObject({
      total: "22.50",
      stillOwed: "17.50",
    });
    const sorted = (
      await inTx(t.venue, (tx) =>
        readFindBills(tx, findQuery({ sort: "total", direction: "ascending" })),
      )
    ).rows.map((row) => row.workingOrderId);
    // 22.50 sorts before 23.00; the lines alone, 25.00, would sort after it.
    expect(sorted.indexOf(discounted.tabId)).toBeGreaterThanOrEqual(0);
    expect(sorted.indexOf(discounted.tabId)).toBeLessThan(sorted.indexOf(between.tabId));
  });

  it("the deferred close accepts the party bill's discounted total as its expected total", async () => {
    const party = await seatedWith(t.venue, "House salad");
    await holdTenPercent(t.venue, complaint, party.tabId);
    const { total } = await partyBill(party.partyId, party.tabId);

    await t.close(await t.requestFor(party.tabId, total, party.partyId));

    expect(await salesOf(t.venue, party.tabId)).toEqual([{ total: 1080 }]);
  });
});

describe("a reopened bill's SQL totals take off a discount given while it is reopened", () => {
  /** A printed bill of a House salad (12.00), reopened, then given 10% off. */
  async function reopenedWithTenPercent() {
    t.venue.db
      .run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till' and not exists (select 1 from json_each(capabilities) where value = 'print-receipt')`);
    const party = await printed(t.venue, await seatedWith(t.venue, "House salad"));
    const reopened = await reopenInPlace(t.venue, party.tabId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    await holdTenPercent(t.venue, complaint, party.tabId);
    return party;
  }

  it("party bills, the held orders, the floor's tab total, Find bill and the order's discounts", async () => {
    const party = await reopenedWithTenPercent();

    expect(await partyBill(party.partyId, party.tabId)).toMatchObject({
      total: "10.80",
      outstanding: "10.80",
    });
    const held = await listHeldOrders({ db: t.venue.db });
    expect(held.find((order) => order.id === party.tabId)).toMatchObject({ total: "10.80" });
    expect(await getHeldOrder({ db: t.venue.db }, party.tabId)).toMatchObject({ total: "10.80" });
    const tables = await inTx(t.venue, (tx) => listTablesWithState(tx));
    expect(tables.find((table) => table.party?.id === party.partyId)).toMatchObject({
      tabTotal: "10.80",
    });
    expect(await inTx(t.venue, (tx) => readFindBill(tx, party.tabId))).toMatchObject({
      total: "10.80",
    });
    const detail = await inTx(t.venue, (tx) => readOrderDetail(tx, party.tabId, "all", false));
    expect(detail.discounts).toHaveLength(1);
  });

  it("finds whether a bill is reopened through its open reopening's index", async () => {
    const plan = await inTx(t.venue, async (tx) => {
      const execute = vi.spyOn(tx, "execute");
      await readPendingOff(tx);
      const statement = execute.mock.calls[0]![0] as SQL;
      execute.mockRestore();
      return (await tx.execute<{ detail: string }>(sql`explain query plan ${statement}`)).rows;
    });
    const details = plan.map(({ detail }) => detail);

    expect(details).toContain(
      "SEARCH r USING INDEX bill_reopenings_open_bill_key (working_order_id=?)",
    );
    expect(details.filter((detail) => /^SCAN (wo|s|r)\b/.test(detail))).toEqual([]);
  });
});
