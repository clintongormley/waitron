import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { withTransaction } from "@waitron/db";
import {
  provisionBillVenue,
  seatedWith,
  send,
  type Answer,
  type BillVenue,
} from "./testing/bill-venue.js";
import "./errors.js";
import { createTable } from "./testing/live-table.js";
import { oneBill, observedTableActionBody } from "./testing/table-action-fixture.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { observedMoveBillBody } from "./testing/move-bill-fixture.js";

let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    const live = await provisionBillVenue(db);
    const clock = clockAtIso(live.clock.now().instant.toISOString());
    venue = { ...live, clock, app: live.appAt(clock) };
  },
});

async function post(path: string, body: unknown): Promise<Answer> {
  return send(
    venue.app,
    venue.cookie,
    "POST",
    path,
    await observedTableActionBody(
      venue.db,
      path,
      await observedMoveBillBody(
        venue.db,
        path,
        await observedBillActionBody(venue.db, path, body),
      ),
    ),
  );
}

function get(path: string): Promise<Answer> {
  return send(venue.app, venue.cookie, "GET", path);
}

function revisionOf(partyId: string): number {
  const [row] = venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  return row!.revision;
}

function partyOfBill(billId: string): string {
  const [row] = venue.db.all<{ party_id: string }>(
    sql`select party_id from working_orders where id = ${billId}`,
  );
  return row!.party_id;
}

function lineIdsOf(billId: string): string[] {
  return venue.db
    .all<{ id: string }>(
      sql`select id from working_order_lines where working_order_id = ${billId} order by line_no`,
    )
    .map((row) => row.id);
}

async function freeTable(): Promise<string> {
  const { id } = await withTransaction(venue.db, (tx) =>
    createTable(tx, { label: `Table ${randomUUID().slice(0, 8)}`, zoneId: venue.zoneId }),
  );
  return id;
}

async function pay(billId: string, method: "cash" | "card", amount: string): Promise<Answer> {
  return post(`/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method,
    ...(method === "cash" ? { tendered: amount } : { entry: "reader" }),
    applied: amount,
    tip: "0.00",
  });
}

/** A €20.00 card payment of the bill and a €5.00 refund of it whose send timed out: pending. */
async function pendingRefundOn(billId: string) {
  const card = await pay(billId, "card", "20.00");
  expect(card.status).toBe(200);
  const paymentId = (card.json.payment as { id: string }).id;
  venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "timeout" } });
  const body = {
    submissionId: randomUUID(),
    appliedAmount: "5.00",
    tipAmount: "0.00",
    reason: "Customer overpaid",
    override: { personId: venue.adminId, pin: "1234" },
  };
  const path = `/api/working-orders/${billId}/payments/${paymentId}/refunds`;
  const asked = await post(path, body);
  expect(asked.json).toMatchObject({ refund: { state: "pending" } });
  return {
    /** The same refund asked again; its resend reaches the provider, which refunds it. */
    retry: () => {
      venue.card.scriptNextRefund({ made: "completed", answer: "made" });
      return post(path, body);
    },
  };
}

/**
 * What the bill charges, read through the till's routes. Left out: the bill's `revision`,
 * `partyId` and `billNumber`, which a bill moving to another party changes by design. Each line is
 * read for its identity, quantity and price only; its kitchen fields, such as its group, are not
 * what the bill charges.
 */
async function charges(billId: string) {
  const bills = await get(`/api/parties/${partyOfBill(billId)}/bills`);
  expect(bills.status).toBe(200);
  const entry = (bills.json as unknown as Record<string, unknown>[]).find(
    (bill) => bill.workingOrderId === billId,
  );
  expect(entry).toBeDefined();
  const bill = { ...entry };
  delete bill.revision;
  delete bill.partyId;
  delete bill.billNumber;
  const payments = await get(`/api/working-orders/${billId}/payments`);
  expect(payments.status).toBe(200);
  const balance = { ...(payments.json as Record<string, unknown>) };
  delete balance.revision;
  const lines = await get(`/api/working-orders/${billId}/lines`);
  expect(lines.status).toBe(200);
  return {
    bill,
    payments: balance,
    lines: (lines.json.lines as Record<string, unknown>[]).map((line) => ({
      id: line.id,
      lineNo: line.lineNo,
      parentLineNo: line.parentLineNo,
      productId: line.productId,
      name: line.name,
      optionSnapshots: line.optionSnapshots,
      quantity: line.quantity,
      priceQuantity: line.priceQuantity,
      unitPriceGross: line.unitPriceGross,
    })),
  };
}

/** The pending refund still locks the bill: a cash payment on it is refused. */
async function expectLocked(billId: string) {
  const cash = await pay(billId, "cash", "5.00");
  expect({ status: cash.status, json: cash.json }).toEqual({
    status: 409,
    json: { code: "bill.refund_in_progress", params: { workingOrderId: billId } },
  });
}

/** The €40.00 bill with its €20.00 card payment and pending €5.00 refund, as the routes answer it. */
function expectPendingFigures(read: Awaited<ReturnType<typeof charges>>) {
  expect(read.bill).toMatchObject({ status: "open", total: "40.00", outstanding: "20.00" });
  expect(read.payments).toMatchObject({ total: "40.00", received: "20.00", outstanding: "20.00" });
  const [payment] = (read.payments as { payments: { refunds: { state: string }[] }[] }).payments;
  expect(payment!.refunds.map((refund) => refund.state)).toEqual(["pending"]);
}

/** A party at one table with the €40.00 bill, its card payment and its pending refund. */
async function refundParty() {
  const party = await seatedWith(venue, "Octopus", "Croquettes", "Croquettes");
  const refund = await pendingRefundOn(party.tabId);
  return { ...party, refund };
}

/** What a join of another party's table asks of the two bills. */
const asking = [
  ["asking to merge the bills", "merge"],
  ["keeping the bills separate", "separate"],
] as const;

describe("a pending card refund and the table actions", () => {
  it("moves its guests to a free table while the refund stays pending", async () => {
    const anna = await refundParty();
    const before = await charges(anna.tabId);
    const tableId = await freeTable();

    const moved = await post(`/api/parties/${anna.partyId}/move`, {
      toTableId: tableId,
      expectedPartyRevision: revisionOf(anna.partyId),
    });

    expect(moved.status).toBe(200);
    expect(moved.json).toEqual({ partyId: anna.partyId, billIds: [anna.tabId] });
    expect(partyOfBill(anna.tabId)).toBe(anna.partyId);
    expect(
      venue.db.all(sql`select table_id from party_tables
        where party_id = ${anna.partyId} and left_at is null`),
    ).toEqual([{ table_id: tableId }]);
    const after = await charges(anna.tabId);
    expect(after).toEqual(before);
    expectPendingFigures(after);
    await expectLocked(anna.tabId);
  });

  it("moves its whole bill to a free table while the refund stays pending", async () => {
    const anna = await refundParty();
    const before = await charges(anna.tabId);
    const tableId = await freeTable();

    const moved = await post(`/api/bills/${anna.tabId}/move`, {
      to: { tableId },
      expectedPartyRevision: revisionOf(anna.partyId),
    });

    expect(moved.status).toBe(200);
    expect(moved.json).toEqual({ partyId: expect.any(String), billId: anna.tabId });
    const partyId = moved.json.partyId as string;
    expect(partyId).not.toBe(anna.partyId);
    expect(partyOfBill(anna.tabId)).toBe(partyId);
    expect(
      venue.db.all(sql`select table_id from party_tables
        where party_id = ${partyId} and left_at is null`),
    ).toEqual([{ table_id: tableId }]);
    const after = await charges(anna.tabId);
    expect(after).toEqual(before);
    expectPendingFigures(after);
    await expectLocked(anna.tabId);
  });

  it("joins a free table: the bill charges the same and stays locked", async () => {
    const anna = await refundParty();
    const before = await charges(anna.tabId);

    const joined = await post(`/api/parties/${anna.partyId}/join`, {
      tableId: await freeTable(),
      expectedPartyRevision: revisionOf(anna.partyId),
    });

    expect(joined.status).toBe(200);
    expect(joined.json).toEqual({ partyId: anna.partyId, billIds: [anna.tabId] });
    const after = await charges(anna.tabId);
    expect(after).toEqual(before);
    expectPendingFigures(after);
    await expectLocked(anna.tabId);
  });

  it.each(asking)(
    "joins another party's table %s: neither bill changes, and they stay apart",
    async (_asking, bills) => {
      const anna = await refundParty();
      const lewis = await seatedWith(venue, "Small beer");
      const before = await charges(anna.tabId);
      const lewisBefore = await charges(lewis.tabId);

      const joined = await post(`/api/parties/${anna.partyId}/join`, {
        tableId: lewis.tableId,
        bills,
        expectedPartyRevision: revisionOf(anna.partyId),
        otherPartyId: lewis.partyId,
        expectedOtherPartyRevision: revisionOf(lewis.partyId),
      });

      expect(joined.status).toBe(200);
      expect(joined.json).toEqual({ partyId: anna.partyId, billIds: [anna.tabId, lewis.tabId] });
      const after = await charges(anna.tabId);
      expect(after).toEqual(before);
      expectPendingFigures(after);
      expect(partyOfBill(lewis.tabId)).toBe(anna.partyId);
      const lewisAfter = await charges(lewis.tabId);
      expect(lewisAfter).toEqual(lewisBefore);
      expect(lewisAfter.bill).toMatchObject({ status: "open", total: "3.00", outstanding: "3.00" });
      await expectLocked(anna.tabId);
    },
  );

  it.each(asking)(
    "has its table joined by another party %s: the bill moves across whole and stays locked",
    async (_asking, bills) => {
      const anna = await refundParty();
      const lewis = await seatedWith(venue, "Small beer");
      const before = await charges(anna.tabId);

      const joined = await post(`/api/parties/${lewis.partyId}/join`, {
        tableId: anna.tableId,
        bills,
        expectedPartyRevision: revisionOf(lewis.partyId),
        otherPartyId: anna.partyId,
        expectedOtherPartyRevision: revisionOf(anna.partyId),
      });

      expect(joined.status).toBe(200);
      expect(joined.json).toEqual({ partyId: lewis.partyId, billIds: [lewis.tabId, anna.tabId] });
      expect(partyOfBill(anna.tabId)).toBe(lewis.partyId);
      const after = await charges(anna.tabId);
      expect(after).toEqual(before);
      expectPendingFigures(after);
      await expectLocked(anna.tabId);
    },
  );

  it("has its table joined while another bill holds the refund: every bill stays its own, the refund's bill does not change", async () => {
    const anna = await seatedWith(venue, "Small beer", "Octopus", "Croquettes", "Croquettes");
    const splitBill = await post(`/api/bills/${anna.tabId}/move-dishes`, {
      lineIds: lineIdsOf(anna.tabId).slice(1),
      toBillId: null,
      expectedPartyRevision: revisionOf(anna.partyId),
    });
    expect(splitBill.status).toBe(200);
    const billId = splitBill.json.billId as string;
    await pendingRefundOn(billId);
    const lewis = await seatedWith(venue, "Small beer");
    const before = await charges(billId);
    expectPendingFigures(before);

    const joined = await post(`/api/parties/${lewis.partyId}/join`, {
      tableId: anna.tableId,
      expectedPartyRevision: revisionOf(lewis.partyId),
      otherPartyId: anna.partyId,
      expectedOtherPartyRevision: revisionOf(anna.partyId),
    });

    expect(joined.status).toBe(200);
    expect(joined.json).toEqual({
      partyId: lewis.partyId,
      billIds: [lewis.tabId, anna.tabId, billId],
    });
    for (const kept of [lewis.tabId, anna.tabId]) {
      expect((await charges(kept)).bill).toMatchObject({
        status: "open",
        total: "3.00",
        outstanding: "3.00",
      });
      expect(partyOfBill(kept)).toBe(lewis.partyId);
    }
    expect(partyOfBill(billId)).toBe(lewis.partyId);
    expect(await charges(billId)).toEqual(before);
    await expectLocked(billId);
  });

  it("unjoins a table taking no bill: the bill charges the same and stays locked", async () => {
    const anna = await seatedWith(venue, "Octopus", "Croquettes", "Croquettes");
    const second = await freeTable();
    const joined = await post(`/api/parties/${anna.partyId}/join`, {
      tableId: second,
      expectedPartyRevision: revisionOf(anna.partyId),
    });
    expect(joined.status).toBe(200);
    await pendingRefundOn(anna.tabId);
    const before = await charges(anna.tabId);

    const split = await post(`/api/parties/${anna.partyId}/split-table`, {
      tableId: second,
      selection: oneBill(null),
      expectedPartyRevision: revisionOf(anna.partyId),
    });

    expect(split.status).toBe(200);
    expect(partyOfBill(anna.tabId)).toBe(anna.partyId);
    const after = await charges(anna.tabId);
    expect(after).toEqual(before);
    expectPendingFigures(after);
    await expectLocked(anna.tabId);
  });

  it("unjoins a table taking the bill: it moves to the new party whole and stays locked", async () => {
    const anna = await seatedWith(venue, "Small beer", "Octopus", "Croquettes", "Croquettes");
    const second = await freeTable();
    const joined = await post(`/api/parties/${anna.partyId}/join`, {
      tableId: second,
      expectedPartyRevision: revisionOf(anna.partyId),
    });
    expect(joined.status).toBe(200);
    const splitBill = await post(`/api/bills/${anna.tabId}/move-dishes`, {
      lineIds: lineIdsOf(anna.tabId).slice(1),
      toBillId: null,
      expectedPartyRevision: revisionOf(anna.partyId),
    });
    expect(splitBill.status).toBe(200);
    const billId = splitBill.json.billId as string;
    await pendingRefundOn(billId);
    const before = await charges(billId);
    expectPendingFigures(before);

    const split = await post(`/api/parties/${anna.partyId}/split-table`, {
      tableId: second,
      selection: oneBill(billId),
      expectedPartyRevision: revisionOf(anna.partyId),
    });

    expect(split.status).toBe(200);
    expect(split.json).toEqual({ partyId: expect.any(String), billIds: [billId] });
    expect(partyOfBill(billId)).toBe(split.json.partyId);
    const after = await charges(billId);
    expect(after).toEqual(before);
    await expectLocked(billId);
  });

  it("completes the refund after a join and an unjoin to the same balance as a bill never joined", async () => {
    const anna = await refundParty();
    const control = await refundParty();
    const second = await freeTable();
    const joined = await post(`/api/parties/${anna.partyId}/join`, {
      tableId: second,
      expectedPartyRevision: revisionOf(anna.partyId),
    });
    expect(joined.status).toBe(200);
    const split = await post(`/api/parties/${anna.partyId}/split-table`, {
      tableId: second,
      selection: oneBill(null),
      expectedPartyRevision: revisionOf(anna.partyId),
    });
    expect(split.status).toBe(200);

    const retried = await anna.refund.retry();
    const controlRetried = await control.refund.retry();

    expect(retried.json).toMatchObject({ refund: { state: "completed" } });
    expect(controlRetried.json).toMatchObject({ refund: { state: "completed" } });
    const figures = (read: Awaited<ReturnType<typeof charges>>) => ({
      bill: { total: read.bill.total, outstanding: read.bill.outstanding },
      payments: {
        total: (read.payments as { total: string }).total,
        received: (read.payments as { received: string }).received,
        outstanding: (read.payments as { outstanding: string }).outstanding,
      },
    });
    const after = figures(await charges(anna.tabId));
    expect(after).toEqual({
      bill: { total: "40.00", outstanding: "25.00" },
      payments: { total: "40.00", received: "15.00", outstanding: "25.00" },
    });
    expect(after).toEqual(figures(await charges(control.tabId)));
    const cash = await pay(anna.tabId, "cash", "5.00");
    expect(cash.status).toBe(200);
  });
});
