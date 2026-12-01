import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { parties, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { saveDraft } from "./order-drafts.js";
import { offerProducts } from "./testing/zone-offers.js";
import { parkOrder } from "./working-order-open.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  rowsOf,
  type AdjustmentVenue,
} from "./testing/adjustment-venue.js";
import { cashPayment, send } from "./testing/bill-venue.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";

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

async function emptiedBill(): Promise<Bill> {
  const p = await billWith(venue, [{ name: "Water" }]);
  await removeEveryDish(p);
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

    const answer = await close(p.billId, await closeBody(p));

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toEqual({ state: "bill_closed" });
    expect((await billOf(p.billId)).status).toBe("abandoned");
    const party = await partyOf(p.partyId);
    expect(party.state).toBe("open");
    expect(party.revision).toBeGreaterThan(revisionBefore);
    expect(await billOf(others[0]!)).toEqual(otherBefore);
    expect(fiscalRows()).toEqual(filedBefore);
  });

  it("closes the party's only bill without finishing the table", async () => {
    const p = await emptiedBill();
    const filedBefore = fiscalRows();

    const answer = await close(p.billId, await closeBody(p));

    expect(answer.json).toEqual({ state: "bill_closed" });
    expect((await billOf(p.billId)).status).toBe("abandoned");
    expect((await partyOf(p.partyId)).state).toBe("open");
    expect(fiscalRows()).toEqual(filedBefore);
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
});
