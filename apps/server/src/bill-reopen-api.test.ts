import { TORTE } from "./testing/venue-dessert.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { parkOrder } from "./working-order-open.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { billReopenings, parties, sales, workingOrders } from "@waitron/db";
import { latestVersionOf } from "@waitron/core";
import { createPinThrottle } from "@waitron/identity";
import { AppError, saleId as brandSaleId } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { reopenBill } from "./bill-reopen.js";
import * as kitchenNotes from "./order-kitchen-note.js";
import * as partyBills from "./till-party-bills.js";
import { TradingAdmission } from "./trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";
import {
  capturedPendingPayment,
  fiscalRecordCount,
  inTx,
  paymentRows,
  placedCounterBillMovedTo,
  seatedWith,
  send,
  statusOf,
} from "./testing/bill-venue.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import {
  collect,
  credit,
  departed,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import {
  billRevisionOf,
  closeReopening,
  finishTable,
  payByCard,
  payInCash,
  printed,
  reopenInPlace,
  revisionOf,
  split,
} from "./testing/split-after-print-fixture.js";
import "./errors.js";

let venue: OrderVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, (tx) => offerProducts(tx, { zone: "tables" }));
    // Print the bill prints on the till's receipt printer, which the venue's till profile allows.
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const billRevision = (billId: string) => billRevisionOf(venue, billId);
const reopen = (billId: string, options?: Parameters<typeof reopenInPlace>[2]) =>
  reopenInPlace(venue, billId, options);

function reopeningsOf(billId: string) {
  return inTx(venue, (tx) =>
    tx.select().from(billReopenings).where(eq(billReopenings.workingOrderId, billId)),
  );
}

/** The bill as the till's read of its party answers it. */
async function partyReadOf(party: { partyId: string; tabId: string }) {
  const read = await send(venue.app, venue.cookie, "GET", `/api/parties/${party.partyId}/bills`);
  const bills = read.json as unknown as { workingOrderId: string }[];
  return bills.find((bill) => bill.workingOrderId === party.tabId);
}

/** What a reopen must not add to: no sale, no record. */
function filed() {
  const [row] = venue.db.all<{ sales: number }>(sql`select count(*) as sales from sales`);
  return { sales: row!.sales, records: fiscalRecordCount(venue) };
}

async function ownSale(billId: string) {
  const [sale] = await inTx(venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return sale!;
}

/** A table's bill of a Torte, served and printed, unpaid. */
async function printedTableBill() {
  return printed(venue, await seatedWith(venue, TORTE));
}

/** Answers "Has this table paid?" on the copied bill `billId`. */
async function answerCopied(billId: string, body: Record<string, unknown>) {
  const { draftId, editorVersion, draftRevision } = await inTx(venue, (tx) =>
    readBillEditState(tx, billId),
  );
  const answered = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/copied-bill-answer`,
    {
      ...body,
      expectedRevision: await billRevision(billId),
      expectedEdit: { billId, editorVersion, draftId, draftRevision },
    },
  );
  expect(answered.status, JSON.stringify(answered.json)).toBe(200);
}

async function dayAfter(billId: string) {
  return venue.appAt(await clockDayAfter(venue, billId));
}

async function expectRefused(
  billId: string,
  answer: () => Promise<{ status: number; json: Record<string, unknown> }>,
  refusal: { status: number; code: string; params?: Record<string, unknown> },
) {
  const before = { filed: filed(), status: await statusOf(venue, billId) };
  const answered = await answer();
  expect({
    status: answered.status,
    code: answered.json.code,
    ...(refusal.params === undefined ? {} : { params: answered.json.params }),
  }).toEqual(refusal);
  expect({ filed: filed(), status: await statusOf(venue, billId) }).toEqual(before);
}

describe("POST /api/working-orders/:id/reopen", () => {
  it("reopens a printed table bill of today for staff who take payments, filing nothing", async () => {
    const party = await printedTableBill();
    const before = filed();
    const { id: saleId } = await ownSale(party.tabId);

    const answer = await reopen(party.tabId);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await statusOf(venue, party.tabId)).toBe("open");
    expect(filed()).toEqual(before);
    const rows = await reopeningsOf(party.tabId);
    expect(rows).toEqual([
      expect.objectContaining({
        reopenedBy: venue.operatorId,
        authorizedBy: null,
        statusBefore: "placed",
        settledAtBefore: null,
        reopenedVersionId: await inTx(venue, (tx) => latestVersionOf(tx, brandSaleId(saleId))),
        closedAt: null,
      }),
    ]);
    expect(answer.json).toMatchObject({ workingOrderId: party.tabId, status: "open" });
    expect(answer.json).toEqual(await partyReadOf(party));
  });

  it("moves the bill's and its party's revisions on, so a till that read it closed reads it again", async () => {
    const party = await printedTableBill();
    const before = {
      bill: await billRevision(party.tabId),
      party: revisionOf(venue, party.partyId),
    };

    const answer = await reopen(party.tabId);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await billRevision(party.tabId)).toBe(before.bill + 1);
    expect(answer.json.revision).toBe(before.bill + 1);
    expect(revisionOf(venue, party.partyId)).toBe(before.party + 1);
  });

  it("gives the table chooser the payment time in the venue zone, distinct from printing", async () => {
    const party = await printedTableBill();
    const printed = await partyReadOf(party);
    expect(printed).not.toHaveProperty("settlement");
    const clock = await clockDayAfter(venue, party.tabId);
    await payInCash({ ...venue, app: venue.appAt(clock) }, party.tabId, "18.00");
    expect(await partyReadOf(party)).toMatchObject({
      settlement: { at: clock.now().instant.toISOString(), timeZone: "Europe/Madrid" },
    });
  });

  it("reopens a paid table bill, keeping its payments and its settled time on the reopening", async () => {
    const party = await printedTableBill();
    const paymentId = await payInCash(venue, party.tabId, "18.00");
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    const [bill] = await inTx(venue, (tx) =>
      tx
        .select({ settledAt: workingOrders.settledAt })
        .from(workingOrders)
        .where(eq(workingOrders.id, party.tabId)),
    );
    const before = filed();

    const answer = await reopen(party.tabId);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await statusOf(venue, party.tabId)).toBe("open");
    expect(filed()).toEqual(before);
    expect((await paymentRows(venue, party.tabId)).map((row) => row.id)).toContain(paymentId);
    expect(await reopeningsOf(party.tabId)).toEqual([
      expect.objectContaining({ statusBefore: "settled", settledAtBefore: bill!.settledAt }),
    ]);
  });

  it.each([false, true])(
    "does not ask where a Menu order goes after Pay and Reopen, issued first %s",
    async (issued) => {
      const id = randomUUID();
      await parkOrder({ db: venue.db }, venue.cfg, {
        id,
        unplaced: true,
        operatorId: venue.operatorId,
        zoneId: venue.counterZone,
        lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
      });
      if (issued)
        await issueOrderInvoice(
          {
            db: venue.db,
            backend: venue.backend,
            clock: venue.clock,
            admission: testTradingAdmission(),
          },
          venue.cfg,
          id,
          venue.operatorId,
        );
      await payInCash(venue, id, "18.00");
      expect(await statusOf(venue, id)).toBe("settled");
      const answer = await reopen(id);
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(answer.json).not.toHaveProperty("unplaced");
      const read = await send(venue.app, venue.cookie, "GET", `/api/working-orders/${id}`);
      expect(read.json).toMatchObject({ id });
      expect(read.json).not.toHaveProperty("unplaced");
    },
  );

  it("reopens a paid Counter order", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    expect((await collect(venue, id, "18.00")).status).toBe(200);
    expect(await statusOf(venue, id)).toBe("settled");

    const answer = await reopen(id);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await statusOf(venue, id)).toBe("open");
    expect(await reopeningsOf(id)).toHaveLength(1);
    expect(answer.json).toMatchObject({ id, revision: expect.any(Number) });
    const read = await send(venue.app, venue.cookie, "GET", `/api/working-orders/${id}`);
    expect(answer.json).toEqual({ ...read.json, atTable: false });
  });

  it("reopens a bill paid by card", async () => {
    const party = await printedTableBill();
    await payByCard(venue, party.tabId, "18.00");
    expect(await statusOf(venue, party.tabId)).toBe("settled");

    const answer = await reopen(party.tabId);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  });

  it("reopens a bill whose party Finish table closed, leaving it in that closed party", async () => {
    const party = await printedTableBill();
    await payInCash(venue, party.tabId, "18.00");
    await finishTable(venue, party);

    const answer = await reopen(party.tabId);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [bill] = await inTx(venue, (tx) =>
      tx
        .select({
          status: workingOrders.status,
          partyId: workingOrders.partyId,
          state: parties.state,
        })
        .from(workingOrders)
        .innerJoin(parties, eq(parties.id, workingOrders.partyId))
        .where(eq(workingOrders.id, party.tabId)),
    );
    expect(bill).toEqual({ status: "open", partyId: party.partyId, state: "closed" });
  });

  it("says a bill whose table has finished is not at a table, and nothing of one that is", async () => {
    const seated = await printedTableBill();
    expect((await reopen(seated.tabId)).json).not.toHaveProperty("atTable");

    const party = await printedTableBill();
    await payInCash(venue, party.tabId, "18.00");
    await finishTable(venue, party);
    expect((await reopen(party.tabId)).json).toMatchObject({
      workingOrderId: party.tabId,
      atTable: false,
    });
  });

  it("reopens a bill again once its first reopening has closed", async () => {
    const party = await printedTableBill();
    const first = await reopen(party.tabId);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    closeReopening(venue, party.tabId);

    const second = await reopen(party.tabId);

    expect(second.status, JSON.stringify(second.json)).toBe(200);
    expect(await reopeningsOf(party.tabId)).toHaveLength(2);
  });

  it("refuses a bill already reopened", async () => {
    const party = await printedTableBill();
    expect((await reopen(party.tabId)).status).toBe(200);
    await expectRefused(party.tabId, () => reopen(party.tabId), {
      status: 409,
      code: "bill.reopened",
    });
    expect(await reopeningsOf(party.tabId)).toHaveLength(1);
  });

  it("refuses an open bill", async () => {
    const party = await seatedWith(venue, TORTE);
    await expectRefused(party.tabId, () => reopen(party.tabId), {
      status: 409,
      code: "bill.not_closed",
    });
  });

  it("refuses a sent bill with no receipt", async () => {
    const party = await seatedWith(venue, TORTE);
    const id = await placedCounterBillMovedTo(venue, venue.counterZone, party);
    await expectRefused(id, () => reopen(id), { status: 409, code: "bill.not_closed" });
  });

  it("refuses a printed bill that was abandoned, though it holds its receipt", async () => {
    const party = await printedTableBill();
    expect((await split(venue, party.tabId, venue.cookie)).status).toBe(200);
    expect(await statusOf(venue, party.tabId)).toBe("abandoned");
    await expectRefused(party.tabId, () => reopen(party.tabId), {
      status: 409,
      code: "bill.not_closed",
    });
  });

  it("refuses a bill with a card payment under way", async () => {
    const party = await printedTableBill();
    await capturedPendingPayment(venue, party.tabId, 1800);
    await expectRefused(party.tabId, () => reopen(party.tabId), {
      status: 409,
      code: "order.payment_in_flight",
    });
  });

  it("refuses a bill left unpaid, its party closed or still open", async () => {
    const party = await departed(venue, TORTE);
    const refusal = { status: 409, code: "bill.left_unpaid" };
    const partyState = async () =>
      (
        await inTx(venue, (tx) =>
          tx.select({ state: parties.state }).from(parties).where(eq(parties.id, party.partyId)),
        )
      )[0]!.state;
    expect(await partyState()).toBe("closed");
    await expectRefused(party.tabId, () => reopen(party.tabId), refusal);
    venue.db.run(
      sql`update parties set state = 'open', closed_at = null where id = ${party.partyId}`,
    );
    expect(await partyState()).toBe("open");
    await expectRefused(party.tabId, () => reopen(party.tabId), refusal);
  });

  it("refuses a bill copied from the old box until staff answer whether its table paid there", async () => {
    const party = await printedTableBill();
    venue.db.run(sql`update working_orders set before_restore = 1 where id = ${party.tabId}`);
    await expectRefused(party.tabId, () => reopen(party.tabId), {
      status: 409,
      code: "copied_bill.unanswered",
    });
  });

  it("reopens a paid bill whose copied-bill question was answered without asking it again", async () => {
    const party = await printedTableBill();
    venue.db.run(sql`update working_orders set before_restore = 1 where id = ${party.tabId}`);
    expect(await partyReadOf(party)).toMatchObject({ fromCopy: true });
    await answerCopied(party.tabId, { answer: "normal" });
    await payInCash(venue, party.tabId, "18.00");
    expect(await statusOf(venue, party.tabId)).toBe("settled");

    const answer = await reopen(party.tabId);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({ status: "open" });
    expect(answer.json).not.toHaveProperty("fromCopy");
    expect(await partyReadOf(party)).not.toHaveProperty("fromCopy");
  });

  it("refuses a copied bill answered as paid on the old box", async () => {
    const party = await printedTableBill();
    venue.db.run(sql`update working_orders set before_restore = 1 where id = ${party.tabId}`);
    await answerCopied(party.tabId, { answer: "paid_on_old_box", oldInvoiceNumber: null });
    await expectRefused(party.tabId, () => reopen(party.tabId), {
      status: 409,
      code: "bill.not_closed",
    });
  });

  it("refuses while the box waits for its time to be confirmed, so no bill's day is judged by a wrong clock", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    const refuse = vi
      .spyOn(venue.backend, "refuseUntilRecordable")
      .mockRejectedValue(new AppError("clock.unconfirmed", {}));
    try {
      await expectRefused(id, () => reopen(id), { status: 409, code: "clock.unconfirmed" });
    } finally {
      refuse.mockRestore();
    }
    expect((await reopen(id)).status).toBe(200);
  });

  it("refuses a bill corrected to zero, and reopens one corrected only in part", async () => {
    const zero = await placedIssuedBill(venue, TORTE);
    await credit(venue, zero, "16.36", "-18.00");
    await expectRefused(zero, () => reopen(zero), { status: 409, code: "bill.closed_at_zero" });

    const part = await placedIssuedBill(venue, TORTE);
    await credit(venue, part, "2.73", "-3.00");
    const answer = await reopen(part);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const receipt = brandSaleId((await ownSale(part)).id);
    const latest = await inTx(venue, (tx) => latestVersionOf(tx, receipt));
    expect(latest).not.toBe(receipt);
    expect(await reopeningsOf(part)).toEqual([
      expect.objectContaining({ reopenedVersionId: latest }),
    ]);
  });

  it("refuses while the venue's time zone is not ready, as no trading day can be told", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    const expectedRevision = await billRevision(id);
    const operator = { personId: venue.operatorId, sessionId: randomUUID() };
    await expect(
      inTx(venue, (tx) =>
        reopenBill(
          tx,
          { backend: venue.backend, clock: venue.clock, admission: new TradingAdmission() },
          venue.cfg,
          id,
          expectedRevision,
          operator,
        ),
      ),
    ).rejects.toMatchObject({ code: "venue.time_zone_not_ready" });
    expect(await statusOf(venue, id)).toBe("placed");
  });

  it("refuses an earlier day's bill to staff with no approver, naming Issue corrective receipts", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    const app = await dayAfter(id);
    await expectRefused(id, () => reopen(id, { app }), {
      status: 403,
      code: "authorization.not_permitted",
      params: { permission: "sale.rectify" },
    });
    expect(await reopeningsOf(id)).toEqual([]);
  });

  it("reopens an earlier day's bill on a supervisor's PIN, recording who approved", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    const app = await dayAfter(id);

    const answer = await reopen(id, {
      app,
      approver: { personId: venue.supervisorId, pin: "7777" },
    });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await reopeningsOf(id)).toEqual([
      expect.objectContaining({ reopenedBy: venue.operatorId, authorizedBy: venue.supervisorId }),
    ]);
  });

  it("refuses an earlier day's bill on an approver lacking Issue corrective receipts", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    const app = await dayAfter(id);
    await expectRefused(
      id,
      () => reopen(id, { app, approver: { personId: venue.operatorId, pin: "5555" } }),
      { status: 403, code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
    );
  });

  it("reopens an earlier day's bill for a supervisor with no approver", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    const app = await dayAfter(id);

    const answer = await reopen(id, { app, cookie: venue.supervisorTill });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await reopeningsOf(id)).toEqual([
      expect.objectContaining({ reopenedBy: venue.supervisorId, authorizedBy: null }),
    ]);
  });

  it("refuses an approver that is not an object as that field, not as a wrong PIN", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    const answer = await send(
      await dayAfter(id),
      venue.cookie,
      "POST",
      `/api/working-orders/${id}/reopen`,
      { expectedRevision: await billRevision(id), approver: "7777" },
    );
    expect({ status: answer.status, json: answer.json }).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "approver" } },
    });
  });

  it("refuses an earlier day's bill on a wrong PIN", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    const app = await dayAfter(id);
    await expectRefused(
      id,
      () => reopen(id, { app, approver: { personId: venue.supervisorId, pin: "0000" } }),
      { status: 401, code: "pin.invalid" },
    );
    expect(await reopeningsOf(id)).toEqual([]);
  });

  it("after four wrong PINs refuses even the right one 429 pin.throttled, until the wait is over", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    const clockAt = { now: 1_000 };
    const app = venue.appWith({
      clock: await clockDayAfter(venue, id),
      pinThrottle: createPinThrottle({ now: () => clockAt.now }),
    });
    const approvedBy = (pin: string) =>
      reopen(id, { app, approver: { personId: venue.supervisorId, pin } });

    for (let i = 0; i < 4; i += 1)
      await expectRefused(id, () => approvedBy("0000"), { status: 401, code: "pin.invalid" });
    await expectRefused(id, () => approvedBy("7777"), {
      status: 429,
      code: "pin.throttled",
      params: { retryAfterSeconds: 2 },
    });
    expect(await reopeningsOf(id)).toEqual([]);

    clockAt.now += 2_001;
    const answer = await approvedBy("7777");
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await reopeningsOf(id)).toHaveLength(1);
  });

  it("judges the day by the bill's own receipt, not by a later corrective", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    const clock = await clockDayAfter(venue, id);
    await credit({ ...venue, clock }, id, "2.73", "-3.00");
    const app = venue.appAt(clock);
    await expectRefused(id, () => reopen(id, { app }), {
      status: 403,
      code: "authorization.not_permitted",
    });
  });

  it.each([
    ["table's", () => vi.spyOn(partyBills, "readTillPartyBills")],
    ["Counter order's", () => vi.spyOn(kitchenNotes, "readOrderKitchenNotes")],
  ] as const)(
    "leaves a %s bill closed when its answer cannot be read, so trying again reopens it",
    async (whose, spyOnAnswer) => {
      const party = whose === "table's" ? await printedTableBill() : null;
      const id = party?.tabId ?? (await placedIssuedBill(venue, TORTE));
      const stored = async () => ({
        status: await statusOf(venue, id),
        bill: await billRevision(id),
        party: party === null ? null : revisionOf(venue, party.partyId),
        reopenings: (await reopeningsOf(id)).length,
      });
      const before = await stored();
      expect(before).toMatchObject({ status: "placed", reopenings: 0 });
      const read = spyOnAnswer().mockRejectedValue(new Error("the answer's read failed"));
      try {
        expect((await reopen(id)).status).toBe(500);
        expect(read).toHaveBeenCalledOnce();
      } finally {
        read.mockRestore();
      }
      expect(await stored()).toEqual(before);

      const again = await reopen(id);
      expect(again.status, JSON.stringify(again.json)).toBe(200);
    },
  );

  it("refuses a bill the till read at another revision", async () => {
    const party = await printedTableBill();
    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/reopen`,
      {
        expectedRevision: (await billRevision(party.tabId)) + 1,
      },
    );
    expect({ status: answer.status, code: answer.json.code }).toEqual({
      status: 409,
      code: "working_order.out_of_date",
    });
    expect(await statusOf(venue, party.tabId)).toBe("placed");
  });

  it("refuses a bill that does not exist", async () => {
    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${randomUUID()}/reopen`,
      {
        expectedRevision: 0,
      },
    );
    expect({ status: answer.status, code: answer.json.code }).toEqual({
      status: 404,
      code: "working_order.not_found",
    });
  });

  it("refuses a body with no revision", async () => {
    const party = await printedTableBill();
    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/reopen`,
      {},
    );
    expect({ status: answer.status, json: answer.json }).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "expectedRevision" } },
    });
  });
});
