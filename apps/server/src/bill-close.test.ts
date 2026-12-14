import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { departmentTransferRequests, departments, parties, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { closeEmptyBill } from "./bill-close.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { saveDraft } from "./order-drafts.js";
import { TradingAdmission } from "./trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { parkOrder } from "./working-order-open.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  rowsOf,
  type AdjustmentVenue,
} from "./testing/adjustment-venue.js";
import { cashPayment, send, type BillVenue } from "./testing/bill-venue.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { reopenInPlace, written } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import { observedClosingBody } from "./testing/party-close-fixture.js";

let venue: AdjustmentVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
  },
});

type Bill = { partyId: string; billId: string };

async function partyOf(partyId: string) {
  const [party] = await venue.db.select().from(parties).where(eq(parties.id, partyId));
  return party!;
}

async function billOf(billId: string) {
  const [bill] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  return bill!;
}

/** Cancel every dish on the bill as the till's "No, not started → Remove" does. */
async function removeEveryDish(p: Bill): Promise<void> {
  for (const line of await rowsOf(venue, p.billId)) {
    const answer = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/parties/${p.partyId}/lines/${line.id}/cancel-item`,
      {
        quantity: line.quantity,
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, p.billId)),
        outcome: "remove_charge",
        expectedPartyRevision: (await partyOf(p.partyId)).revision,
        expectedBillRevision: (await billOf(p.billId)).revision,
        expectedContext: await readCancellationContext(venue.db, p.partyId, line.id),
        submissionId: randomUUID(),
        reasonId: venue.reasonId.houseVoid,
      },
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  }
  expect(await rowsOf(venue, p.billId)).toEqual([]);
}

/** A new, empty bill opened on the party beside the bills it holds; answers its id. */
async function openBill(partyId: string): Promise<string> {
  const opened = await send(
    venue.app,
    venue.cookie.staff,
    "POST",
    `/api/parties/${partyId}/bills`,
    {
      expectedPartyRevision: (await partyOf(partyId)).revision,
    },
  );
  expect(opened.status, JSON.stringify(opened.json)).toBe(200);
  return (opened.json as { billId: string }).billId;
}

/** The party's only bill, its dishes removed. */
async function onlyEmptiedBill(): Promise<Bill> {
  const p = await billWith(venue, [{ name: "Water" }]);
  await removeEveryDish(p);
  return p;
}

/** An emptied bill beside another open bill of its party. */
async function emptiedBill(): Promise<Bill> {
  const p = await onlyEmptiedBill();
  await openBill(p.partyId);
  return p;
}

async function closeBody(p: Bill) {
  return {
    expectedPartyRevision: (await partyOf(p.partyId)).revision,
    partyId: p.partyId,
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, p.billId))],
  };
}

function close(billId: string, body: unknown) {
  return send(venue.app, venue.cookie.staff, "POST", `/api/bills/${billId}/close`, body);
}

function fiscalRows() {
  const [row] = venue.db.all<{ sales: number; records: number; series: number }>(sql`
    select (select count(*) from sales) as sales,
           (select count(*) from verifactu_records) as records,
           (select count(*) from invoice_series) as series
  `);
  return row!;
}

describe("POST /api/bills/:id/close", () => {
  it("closes an emptied bill beside another, filing nothing and leaving the other bill and the party", async () => {
    const p = await billWith(venue, [{ name: "Water" }]);
    const second = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/parties/${p.partyId}/bills`,
      { expectedPartyRevision: (await partyOf(p.partyId)).revision },
    );
    expect(second.status, JSON.stringify(second.json)).toBe(200);
    await removeEveryDish(p);
    const others = (await venue.db.select().from(workingOrders))
      .filter((bill) => bill.partyId === p.partyId && bill.id !== p.billId)
      .map((bill) => bill.id);
    expect(others).toHaveLength(1);
    const otherBefore = await billOf(others[0]!);
    const filedBefore = fiscalRows();
    const revisionBefore = (await partyOf(p.partyId)).revision;
    const billRevisionBefore = (await billOf(p.billId)).revision;

    const answer = await close(p.billId, await closeBody(p));

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toEqual({ state: "bill_closed" });
    expect((await billOf(p.billId)).status).toBe("abandoned");
    expect((await billOf(p.billId)).revision).toBeGreaterThan(billRevisionBefore);
    const party = await partyOf(p.partyId);
    expect(party.state).toBe("open");
    expect(party.revision).toBeGreaterThan(revisionBefore);
    expect(await billOf(others[0]!)).toEqual(otherBefore);
    expect(fiscalRows()).toEqual(filedBefore);
  });

  it("refuses the party's only bill, leaving it open and the party seated", async () => {
    const p = await onlyEmptiedBill();
    const filedBefore = fiscalRows();
    const revisionBefore = (await partyOf(p.partyId)).revision;

    const answer = await close(p.billId, await closeBody(p));

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      code: "bill.last_bill",
      params: { workingOrderId: p.billId },
    });
    expect((await billOf(p.billId)).status).toBe("open");
    const party = await partyOf(p.partyId);
    expect(party.state).toBe("open");
    expect(party.revision).toBe(revisionBefore);
    expect(fiscalRows()).toEqual(filedBefore);
  });

  it("refuses a bill whose only other bill was closed, as the till shows it alone", async () => {
    const p = await emptiedBill();
    const other = (await venue.db.select().from(workingOrders)).find(
      (bill) => bill.partyId === p.partyId && bill.id !== p.billId,
    )!;
    const first = await close(other.id, {
      ...(await closeBody(p)),
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, other.id))],
    });
    expect(first.json).toEqual({ state: "bill_closed" });

    const answer = await close(p.billId, await closeBody(p));

    expect(answer.json).toMatchObject({
      code: "bill.last_bill",
      params: { workingOrderId: p.billId },
    });
    expect((await billOf(p.billId)).status).toBe("open");
    expect((await partyOf(p.partyId)).state).toBe("open");
  });

  it("closes an empty bill beside a paid one, leaving the party seated", async () => {
    const paid = await billWith(venue, [{ name: "Water" }]);
    const billId = await openBill(paid.partyId);
    const settled = await cashPayment(venue, venue.cookie.staff, paid.billId, "20.00");
    expect(settled.status, JSON.stringify(settled.json)).toBe(200);
    expect((await billOf(paid.billId)).status).toBe("settled");
    const p = { partyId: paid.partyId, billId };

    const answer = await close(billId, await closeBody(p));

    expect(answer.json).toEqual({ state: "bill_closed" });
    expect((await billOf(billId)).status).toBe("abandoned");
    expect((await partyOf(p.partyId)).state).toBe("open");
  });

  it("closes an empty bill beside one the guests left unpaid, leaving the party seated", async () => {
    const left = await billWith(venue, [{ name: "Water" }]);
    const billId = await openBill(left.partyId);
    // A dish on the second bill keeps the party seated when the first is left unpaid.
    await inTx(venue, (tx) =>
      placeGroups(tx, venue.cfg, left.partyId, {
        groups: [{ lines: [{ menuItemId: venue.item("Water"), quantity: "1" }], release: "fire" }],
        operatorId: venue.staffId,
        billId,
      }),
    );
    const path = `/api/parties/${left.partyId}/unpaid-departure`;
    const departed = await send(
      venue.app,
      venue.cookie.supervisor,
      "POST",
      path,
      await observedClosingBody(venue.db, path, {
        billId: left.billId,
        expectedPartyRevision: (await partyOf(left.partyId)).revision,
        reason: "Left without paying",
      }),
    );
    expect(departed.status, JSON.stringify(departed.json)).toBe(200);
    const p = { partyId: left.partyId, billId };
    await removeEveryDish(p);

    const answer = await close(billId, await closeBody(p));

    expect(answer.json).toEqual({ state: "bill_closed" });
    expect((await billOf(billId)).status).toBe("abandoned");
    expect((await partyOf(p.partyId)).state).toBe("open");
  });

  it("refuses a bill that still holds a dish", async () => {
    const p = await billWith(venue, [{ name: "Water" }]);

    const answer = await close(p.billId, await closeBody(p));

    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      code: "bill.not_empty",
      params: { workingOrderId: p.billId },
    });
    expect((await billOf(p.billId)).status).toBe("open");
  });

  it("refuses a paid bill as paid", async () => {
    const p = await billWith(venue, [{ name: "Water" }]);
    const paid = await cashPayment(venue, venue.cookie.staff, p.billId, "20.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect((await billOf(p.billId)).status).toBe("settled");
    const filedBefore = fiscalRows();

    const answer = await close(p.billId, await closeBody(p));

    expect(answer.json).toMatchObject({ code: "bill.paid" });
    expect((await billOf(p.billId)).status).toBe("settled");
    expect(fiscalRows()).toEqual(filedBefore);
  });

  it("refuses an emptied bill that took a payment", async () => {
    const p = await billWith(venue, [{ name: "Water" }]);
    const path = `/api/working-orders/${p.billId}/payments`;
    const paid = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      path,
      await observedPaymentBody(venue.db, path, {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "1.00",
        method: "cash",
        tendered: "1.00",
        applied: "1.00",
        tip: "0.00",
      }),
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    await removeEveryDish(p);

    const answer = await close(p.billId, await closeBody(p));

    expect(answer.json).toMatchObject({ code: "bill.payments_received" });
    expect((await billOf(p.billId)).status).toBe("open");
  });

  it("refuses a bill with its editor's unsent dishes", async () => {
    const p = await emptiedBill();
    await inTx(venue, async (tx) =>
      saveDraft(tx, p.partyId, venue.staffId, {
        billId: p.billId,
        expectedEdit: await readBillEditState(tx, p.billId),
        draftId: null,
        revision: 0,
        lines: [{ menuItemId: venue.item("Water"), quantity: "1" }],
      }),
    );

    const answer = await close(p.billId, await closeBody(p));

    expect(answer.json).toMatchObject({
      code: "bill.unsent_dishes",
      params: { billId: p.billId },
    });
    expect((await billOf(p.billId)).status).toBe("open");
  });

  it("refuses a stale party revision", async () => {
    const p = await emptiedBill();
    const body = await closeBody(p);

    const answer = await close(p.billId, {
      ...body,
      expectedPartyRevision: body.expectedPartyRevision - 1,
    });

    expect(answer.json).toMatchObject({ code: "party.out_of_date" });
    expect((await billOf(p.billId)).status).toBe("open");
  });

  it("refuses a bill of no party", async () => {
    const offers = await inTx(venue, (tx) => offerProducts(tx));
    const id = randomUUID();
    await parkOrder({ db: venue.db }, venue.cfg, {
      id,
      zoneId: offers.zoneId,
      lines: [{ menuItemId: offers.offerFor(venue.productId("Water")), quantity: "1" }],
    });

    const answer = await close(id, { expectedEdits: [] });

    expect(answer.json).toMatchObject({
      code: "bill.other_party",
      params: { workingOrderId: id },
    });
    expect((await billOf(id)).status).toBe("open");
  });

  it("withdraws a transfer to another department the bill was waiting on", async () => {
    const p = await emptiedBill();
    const [source, destination] = await venue.db
      .insert(departments)
      .values([
        { name: "Close source", tradingName: "Close source" },
        { name: "Close destination", tradingName: "Close destination" },
      ])
      .returning({ id: departments.id });
    const [request] = await venue.db
      .insert(departmentTransferRequests)
      .values({
        tabId: p.billId,
        sourceDepartmentId: source!.id,
        destinationDepartmentId: destination!.id,
        senderId: venue.staffId,
      })
      .returning({ id: departmentTransferRequests.id });

    const answer = await close(p.billId, await closeBody(p));

    expect(answer.json).toEqual({ state: "bill_closed" });
    const [after] = await venue.db
      .select({ status: departmentTransferRequests.status })
      .from(departmentTransferRequests)
      .where(eq(departmentTransferRequests.id, request!.id));
    expect(after!.status).toBe("withdrawn");
  });

  it("refuses a bill copied from the old box whose question nobody has answered", async () => {
    const p = await emptiedBill();
    await venue.db
      .update(workingOrders)
      .set({ beforeRestore: true })
      .where(eq(workingOrders.id, p.billId));

    const answer = await close(p.billId, await closeBody(p));

    expect(answer.json).toMatchObject({
      code: "copied_bill.unanswered",
      params: { workingOrderId: p.billId },
    });
    expect((await billOf(p.billId)).status).toBe("open");
  });

  it("refuses an edit state another till moved on since this one read it", async () => {
    const p = await emptiedBill();
    const body = await closeBody(p);
    const [edit] = body.expectedEdits;

    const answer = await close(p.billId, {
      ...body,
      expectedEdits: [{ ...edit!, editorVersion: edit!.editorVersion + 1 }],
    });

    expect(answer.json).toMatchObject({ code: "draft.out_of_date", params: { billId: p.billId } });
    expect((await billOf(p.billId)).status).toBe("open");
  });

  it("refuses while trading is not admitted", async () => {
    const p = await emptiedBill();
    const body = await closeBody(p);
    const billBefore = await billOf(p.billId);

    const refused = inTx(venue, (tx) =>
      closeEmptyBill(tx, venue.cfg, p.billId, {
        ...body,
        operatorId: venue.staffId,
        admission: new TradingAdmission(),
      }),
    );

    await expect(refused).rejects.toMatchObject({
      code: "venue.time_zone_not_ready",
      params: { reason: "unchecked" },
    });
    expect(await billOf(p.billId)).toEqual(billBefore);
    expect((await partyOf(p.partyId)).revision).toBe(body.expectedPartyRevision);
  });
});

describe("POST /api/bills/:id/close on a bill reopened in place", () => {
  it("is refused bill.reopened, writing nothing", async () => {
    const p = await billWith(venue, [{ name: "Water" }]);
    await printOrderForTest(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      p.billId,
      venue.staffId,
    );
    const reopened = await reopenInPlace(venue as unknown as BillVenue, p.billId, {
      cookie: venue.cookie.manager,
    });
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    await openBill(p.partyId);
    const body = await closeBody(p);
    const before = written(venue as unknown as BillVenue);
    const billBefore = await billOf(p.billId);

    const answer = await close(p.billId, body);

    expect({ status: answer.status, code: answer.json.code }).toEqual({
      status: 409,
      code: "bill.reopened",
    });
    expect(written(venue as unknown as BillVenue)).toEqual(before);
    expect(await billOf(p.billId)).toEqual(billBefore);
    expect((await partyOf(p.partyId)).revision).toBe(body.expectedPartyRevision);
  });
});
