import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { sales, workingOrders } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { answerCopiedBill } from "./copied-bill-answer.js";
import { endMeal } from "./meal-end.js";
import {
  cashPayment,
  inTx,
  send,
  seatedWith,
  tartaByReaderBody,
  type BillVenue,
} from "./testing/bill-venue.js";
import {
  deferredCloseVenue,
  refusal,
  type DeferredCloseKit,
} from "./testing/deferred-close-fixture.js";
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
});
