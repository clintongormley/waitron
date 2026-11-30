import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { billAdvances, invoiceCorrections, sales, workingOrders } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { completeBillPayment } from "./bill-payment-settlement.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { answerCopiedBill } from "./copied-bill-answer.js";
import { closeInvoiceCorrection } from "./invoice-corrections.js";
import { endMeal } from "./meal-end.js";
import {
  cashPayment,
  inTx,
  send,
  seatedWith,
  statusOf,
  strandedPending,
  tartaByReaderBody,
  type BillVenue,
} from "./testing/bill-venue.js";
import {
  deferredCloseVenue,
  refusal,
  type DeferredCloseKit,
} from "./testing/deferred-close-fixture.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { serve, split } from "./testing/split-after-print-fixture.js";
import { tableSnapshot } from "./testing/table-snapshot.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

let t: DeferredCloseKit;
let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    t = await deferredCloseVenue(db);
    venue = t.venue;
  },
});

async function mark(billId: string) {
  await inTx(venue, (tx) =>
    tx.update(workingOrders).set({ beforeRestore: true }).where(eq(workingOrders.id, billId)),
  );
}

async function partyOf(billId: string): Promise<{ partyId: string }> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return { partyId: row!.partyId! };
}

function partyRevision(partyId: string): number {
  const [row] = venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  return row!.revision;
}

/** A party bill of Seafood rice (35.00) and Tarta (18.00), sent to the kitchen, marked as a switch leaves it unless
 * `marked` is false. */
async function tab(marked = true): Promise<string> {
  const { tabId: billId } = await seatedWith(venue, "Seafood rice", "Tarta");
  if (marked) await mark(billId);
  return billId;
}

function deps() {
  return {
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
  };
}

/** The bill, printed while unmarked, then marked as a switch leaves a printed bill. */
async function printedTab(): Promise<string> {
  const billId = await tab(false);
  const served = await serve(venue, await partyOf(billId), billId);
  expect(served.status, JSON.stringify(served.json)).toBe(200);
  await printOrderForTest(deps(), venue.cfg, billId, venue.operatorId);
  await mark(billId);
  return billId;
}

/** A call made without a route: a refusal answers its code and params with no status. */
type Outcome = { status?: number; json: Record<string, unknown> };

async function direct(run: () => Promise<unknown>): Promise<Outcome> {
  try {
    await run();
    return { status: 200, json: {} };
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return { json: { code: error.code, params: error.params } };
  }
}

async function answerNormal(billId: string) {
  await inTx(venue, async (tx) => {
    const [row] = await tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    await answerCopiedBill(
      tx,
      deps(),
      venue.cfg,
      billId,
      {
        expectedRevision: row!.revision,
        expectedEdit: await readBillEditState(tx, billId),
        answer: "normal",
      },
      venue.operatorId,
    );
  });
}

function salesOf(billId: string) {
  return inTx(venue, (tx) => tx.select().from(sales).where(eq(sales.workingOrderId, billId)));
}

async function refusedWithNothingWritten(billId: string, run: () => Promise<Outcome>) {
  const before = await tableSnapshot(venue.db);
  const answered = await run();
  if (answered.status !== undefined)
    expect(answered.status, JSON.stringify(answered.json)).toBe(409);
  expect(answered.json).toEqual({
    code: "copied_bill.unanswered",
    params: { workingOrderId: billId },
  });
  expect(await tableSnapshot(venue.db)).toEqual(before);
}

function partPayment(billId: string) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount: "5.00",
    method: "cash",
    tendered: "5.00",
    applied: "5.00",
    tip: "0.00",
  });
}

function paymentPreview(billId: string) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments/preview`, {
    kind: "share",
    shareOf: 1,
    method: "cash",
    tendered: "60.00",
    applied: "53.00",
    tip: "0.00",
  });
}

async function itemsBody(billId: string) {
  return {
    ...(await tartaByReaderBody(venue, billId)),
    entry: undefined,
    method: "cash",
    tendered: "18.00",
  };
}

async function payForItems(billId: string) {
  return send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/item-payments`,
    await itemsBody(billId),
  );
}

async function payForItemsPreview(billId: string) {
  const { picks, method, tendered, applied, tip } = await itemsBody(billId);
  return send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/item-payments/preview`,
    { picks, method, tendered, applied, tip },
  );
}

async function leftUnpaid(billId: string) {
  const { partyId } = await partyOf(billId);
  return send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/unpaid-departure`, {
    billId,
    expectedPartyRevision: partyRevision(partyId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    reason: "Guests left without paying",
    override: { personId: venue.adminId, pin: "1234" },
  });
}

async function print(billId: string) {
  const { partyId } = await partyOf(billId);
  const edit = await inTx(venue, (tx) => readBillEditState(tx, billId));
  return direct(() =>
    inTx(venue, (tx) =>
      endMeal(
        tx,
        deps(),
        venue.cfg,
        partyId,
        {
          billId,
          expectedPartyRevision: partyRevision(partyId),
          expectedEdits: [
            {
              billId,
              editorVersion: edit.editorVersion,
              draftId: edit.draftId,
              draftRevision: edit.draftRevision,
            },
          ],
          submissionId: randomUUID(),
          printAnyway: true,
        },
        venue.operatorId,
        null,
      ),
    ),
  );
}

function reopen(billId: string) {
  return split(venue, billId, venue.cookie, venue.app);
}

const actions: [string, (billId: string) => Promise<Outcome>, () => Promise<string>][] = [
  ["a whole payment", (id) => cashPayment(venue, venue.cookie, id, "60.00"), () => tab()],
  ["a part payment", partPayment, () => tab()],
  ["the payment preview", paymentPreview, () => tab()],
  ["Pay for items", payForItems, () => tab()],
  ["Pay for items' preview", payForItemsPreview, () => tab()],
  ["Pay for items on a printed bill", payForItems, printedTab],
  ["Print bill", print, () => tab()],
  ["Left unpaid", leftUnpaid, printedTab],
  ["Reopen bill", reopen, printedTab],
];

describe("a marked bill refuses money and invoices until it is answered", () => {
  for (const [name, run, bill] of actions)
    it(`${name} is refused copied_bill.unanswered with nothing written, and served after a normal answer`, async () => {
      const billId = await bill();

      await refusedWithNothingWritten(billId, () => run(billId));

      await answerNormal(billId);
      const served = await run(billId);
      expect(served.status, JSON.stringify(served.json)).toBe(200);
    });

  it("Close as paid later, on a bill this box opened, is refused copied_bill.unanswered with nothing written, and served after a normal answer", async () => {
    const billId = await t.counterOrder("placed");
    await mark(billId);
    const before = await tableSnapshot(venue.db);

    const error = await refusal(t.close(await t.requestFor(billId, "18.00", null)));

    expect(error.code).toBe("copied_bill.unanswered");
    expect(error.params).toEqual({ workingOrderId: billId });
    expect(await tableSnapshot(venue.db)).toEqual(before);
    await answerNormal(billId);
    expect(await t.close(await t.requestFor(billId, "18.00", null))).toMatchObject({
      workingOrderId: billId,
      total: "18.00",
    });
  });

  it("a refund on a marked bill is accepted", async () => {
    const billId = await tab(false);
    const paid = await partPayment(billId);
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    await mark(billId);

    const refunded = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments/${(paid.json.payment as { id: string }).id}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: "Returned",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );

    expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
    expect(await salesOf(billId)).toEqual([]);
  });

  it("a placed Counter order's cancel is refused copied_bill.unanswered with nothing written, and served after a normal answer", async () => {
    const billId = await t.counterOrder("placed", true);
    await mark(billId);
    const cancel = () =>
      send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/cancel`, {
        reason: "Wrong order",
        override: { personId: venue.adminId, pin: "1234" },
      });

    await refusedWithNothingWritten(billId, cancel);

    await answerNormal(billId);
    const served = await cancel();
    expect(served.status, JSON.stringify(served.json)).toBe(200);
    expect(await statusOf(venue, billId)).toBe("abandoned");
  });

  it("does not refuse a settled bill that still carries the mark", async () => {
    const billId = await tab();
    const paymentId = await strandedPending(venue, billId, 5300);
    await inTx(venue, (tx) =>
      completeBillPayment(tx, deps(), venue.cfg, paymentId, new Date(), {
        attestation: { attestedBy: venue.adminId, note: "Charged" },
      }),
    );
    expect(await statusOf(venue, billId)).toBe("settled");

    await expect(inTx(venue, (tx) => refuseUnansweredCopiedBill(tx, billId))).resolves.toBe(
      undefined,
    );
  });
});

describe("a marked bill paid off by an edit holds its invoice until it is answered", () => {
  async function take(billId: string, amount: string): Promise<string> {
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount,
        method: "cash",
        tendered: amount,
        applied: amount,
        tip: "0.00",
      },
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    return (paid.json.payment as { id: string }).id;
  }

  /** The 53.00 bill paid 40.00, then its Tarta paid for on a bill of its own: 35.00 owed, 40.00
   * paid; then marked. */
  async function overpaidMarked() {
    const billId = await tab(false);
    const paymentId = await take(billId, "40.00");
    const items = await payForItems(billId);
    expect(items.status, JSON.stringify(items.json)).toBe(200);
    await mark(billId);
    return { billId, paymentId };
  }

  async function expectHeldThenIssued(billId: string) {
    expect(await salesOf(billId)).toEqual([]);
    expect(await statusOf(venue, billId)).toBe("open");
    await answerNormal(billId);
    expect(await salesOf(billId)).toHaveLength(1);
    expect(await statusOf(venue, billId)).toBe("settled");
  }

  it("cancelling a line", async () => {
    const billId = await tab(false);
    await take(billId, "18.00");
    await mark(billId);

    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1);

    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    await expectHeldThenIssued(billId);
  });

  it("Keep overpaid as tip", async () => {
    const { billId } = await overpaidMarked();

    const kept = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/overpaid/keep-as-tip`,
      { submissionId: randomUUID(), overpaid: "5.00" },
    );

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    await expectHeldThenIssued(billId);
  });

  it("a refund that leaves the bill exactly paid is served, its invoice held", async () => {
    const { billId, paymentId } = await overpaidMarked();

    const refunded = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: "Returned",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );

    expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
    await expectHeldThenIssued(billId);
  });

  it("closing an advance's correction with nothing given back", async () => {
    const billId = await tab(false);
    const own = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "20.00",
        method: "cash",
        tendered: "20.00",
        applied: "20.00",
        tip: "0.00",
        ownReceipt: true,
      },
    );
    expect(own.status, JSON.stringify(own.json)).toBe(200);
    await take(billId, "15.00");
    await mark(billId);
    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    const [advance] = await inTx(venue, (tx) =>
      tx
        .select({ saleId: billAdvances.advanceSaleId })
        .from(billAdvances)
        .where(eq(billAdvances.workingOrderId, billId)),
    );
    const correctionId = randomUUID();
    await inTx(venue, (tx) =>
      tx.insert(invoiceCorrections).values({
        id: correctionId,
        originalSaleId: advance!.saleId,
        submissionId: randomUUID(),
        fingerprint: "test",
        gross: 2000,
        reason: "Paid too much",
        requestedBy: venue.operatorId,
        authorizedBy: venue.adminId,
        viaOverride: false,
        source: "device",
        deviceId: venue.deviceId,
        nodeId: venue.cfg.nodeId,
        state: "open",
      }),
    );

    await inTx(venue, (tx) =>
      closeInvoiceCorrection(tx, deps(), venue.cfg, correctionId, { personId: venue.adminId }),
    );

    const [after] = await inTx(venue, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(after!.beforeRestore).toBe(true);
    await expectHeldThenIssued(billId);
  });

  it("a card payment already under way still settles the marked bill", async () => {
    const billId = await tab();
    const paymentId = await strandedPending(venue, billId, 5300);

    await inTx(venue, (tx) =>
      completeBillPayment(tx, deps(), venue.cfg, paymentId, new Date(), {
        attestation: { attestedBy: venue.adminId, note: "Charged" },
      }),
    );

    expect(await salesOf(billId)).toHaveLength(1);
    expect(await statusOf(venue, billId)).toBe("settled");
  });
});
