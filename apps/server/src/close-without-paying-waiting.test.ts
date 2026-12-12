import { randomUUID } from "node:crypto";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { BILL_CANCELLED_REASON, computeAdjustmentReport } from "@waitron/adjustments";
import {
  orderAmendments,
  readVenueClock,
  refunds,
  saleSettlements,
  sales,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { TrustedClock } from "@waitron/fiscal";
import { filedInvoiceOf, filedRecordsOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { findPaymentByBillPayment } from "@waitron/payments";
import { businessDayAt, decimalToCents, type Decimal } from "@waitron/shared";
import { getBillBalance } from "./bill-balance.js";
import { answerCopiedBill } from "./copied-bill-answer.js";
import { readBillEditState } from "./bill-editing.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { readOrderInvoice } from "./cancel-credit.js";
import { isCancelled } from "./cancelled-bill.js";
import { readBillsOfParties } from "./parties.js";
import {
  fiscalRecordCount,
  inTx,
  paymentRows,
  provisionBillVenue,
  seatedWith,
  send,
  statusOf,
  withTablePayFirst,
  type Answer,
  type BillVenue,
} from "./testing/bill-venue.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { observedMoveBillBody } from "./testing/move-bill-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { closingEditsForTest } from "./testing/party-close-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { insertTabRound, priceTabRound } from "./working-order-open.js";

// A printed table bill with nothing served, cancelled while its guests' money is still held: it is
// credited to zero at once, and waits until the last of the money has been given back.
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

type Bill = { partyId: string; tabId: string };
type Pay = { amount: string; tip?: string; method?: "cash" | "manual" | "reader" };

/** A Tarta (18.00) and Croquettes (10.00) sent, neither served. */
const nothingServed = () => seatedWith(venue, "Tarta", "Croquettes");

async function ok(answer: Promise<Answer>) {
  const { status, json } = await answer;
  expect(status, JSON.stringify(json)).toBe(200);
  return json;
}

async function pay({ tabId }: Bill, { amount, tip = "0.00", method = "cash" }: Pay) {
  const json = await ok(
    send(venue.app, venue.cookie, "POST", `/api/working-orders/${tabId}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      method: method === "cash" ? "cash" : "card",
      ...(method === "cash" ? { tendered: amount } : { entry: method }),
      ...(method === "manual" ? { addedTip: tip } : {}),
      applied: amount,
      tip,
    }),
  );
  return (json.payment as { id: string }).id;
}

async function partyRevision(partyId: string) {
  const [row] = venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  return row!.revision;
}

/** Prints the bill, answering its receipt. */
async function print({ partyId, tabId }: Bill) {
  await ok(
    send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/end-meal`, {
      billId: tabId,
      expectedPartyRevision: await partyRevision(partyId),
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, tabId))],
      submissionId: randomUUID(),
      printAnyway: true,
    }),
  );
  return (await inTx(venue, (tx) => readOrderInvoice(tx, tabId)))!.id;
}

const closePath = (bill: Bill) => `/api/bills/${bill.tabId}/close-without-paying`;
const admin = () => ({ personId: venue.adminId, pin: "1234" });

async function cancelRequest(bill: Bill, shown: unknown) {
  return {
    submissionId: randomUUID(),
    ending: "cancel",
    shown,
    expectedPartyRevision: await partyRevision(bill.partyId),
    expectedEdits: await inTx(venue, (tx) => closingEditsForTest(tx, bill.partyId)),
    override: admin(),
  };
}

/** Cancels the bill, answering how to send the same request again. */
async function cancel(bill: Bill) {
  const { shown } = await ok(send(venue.app, venue.cookie, "GET", closePath(bill)));
  const request = await cancelRequest(bill, shown);
  const again = () => send(venue.app, venue.cookie, "POST", closePath(bill), request);
  expect(await ok(again())).toEqual({ state: "open", departures: [] });
  return { again, shown };
}

interface GiveBack {
  applied?: string;
  tip?: string;
  overpaid?: true;
  manualConfirmed?: true;
  clock?: TrustedClock;
  submissionId?: string;
}

const refund = (
  { tabId }: Bill,
  paymentId: string,
  { applied = "0.00", tip = "0.00", clock, submissionId = randomUUID(), ...more }: GiveBack,
) =>
  send(
    clock === undefined ? venue.app : venue.appAt(clock),
    venue.cookie,
    "POST",
    `/api/working-orders/${tabId}/payments/${paymentId}/refunds`,
    {
      submissionId,
      appliedAmount: applied,
      tipAmount: tip,
      reason: "Extra",
      override: admin(),
      ...more,
    },
  );

const giveBack = (bill: Bill, paymentId: string, ask: GiveBack) => ok(refund(bill, paymentId, ask));

const recordCount = () => fiscalRecordCount(venue);

const settlementsOf = (saleId: string) =>
  venue.db.select().from(saleSettlements).where(eq(saleSettlements.saleId, saleId));

const familyBills = async ({ partyId }: Bill) =>
  (await inTx(venue, (tx) => readBillsOfParties(tx, [partyId]))).get(partyId)!;

async function expectWaiting(bill: Bill, saleId: string) {
  expect(await statusOf(venue, bill.tabId)).toBe("placed");
  expect(await settlementsOf(saleId)).toEqual([]);
  expect((await familyBills(bill)).map((row) => row.workingOrderId)).toEqual([bill.tabId]);
}

/** The bill is cancelled, its receipt settled with no money, and its table has one new empty bill. */
async function expectEnded(bill: Bill, saleId: string) {
  expect(await statusOf(venue, bill.tabId)).toBe("abandoned");
  expect(await settlementsOf(saleId)).toHaveLength(1);
  const others = (await familyBills(bill)).filter((row) => row.workingOrderId !== bill.tabId);
  expect(others).toMatchObject([{ status: "open", lines: 0, total: "0.00" }]);
}

async function serveAll({ partyId, tabId }: Bill) {
  const lines = await venue.db
    .select({ lineId: workingOrderLines.id })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, tabId));
  await ok(
    send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/served`, {
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevision(partyId),
      items: lines.map(({ lineId }) => ({ lineId, quantity: "1" })),
    }),
  );
}

/** A bill holding these payments, printed, then cancelled. */
async function waiting(...payments: Pay[]) {
  const bill = await nothingServed();
  const ids: string[] = [];
  for (const payment of payments) ids.push(await pay(bill, payment));
  const saleId = await print(bill);
  return { bill, ids, saleId, ...(await cancel(bill)) };
}

const refusal = (code: string, params: object, status = 409) => ({
  status,
  json: { code, params },
});

describe("a printed bill cancelled while its guests' money is held", () => {
  it("files one corrective to zero at the press, and ends with the last refund, filing nothing more", async () => {
    const bill = await nothingServed();
    const cash = await pay(bill, { amount: "5.00" });
    const card = await pay(bill, { amount: "3.00", method: "manual" });
    const saleId = await print(bill);
    const before = recordCount();

    await cancel(bill);

    expect(recordCount()).toBe(before + 1);
    const [corrective] = await venue.db
      .select()
      .from(sales)
      .where(eq(sales.correctsSaleId, saleId));
    const receipt = filedInvoiceOf(venue.db, saleId);
    expect(filedInvoiceOf(venue.db, corrective!.id)).toMatchObject({
      kind: "R5",
      correctionKind: "I",
      total: "-28.00",
      vatTotal: `-${receipt.vatTotal}`,
      corrects: [{ number: receipt.number, issuedOn: receipt.issuedOn }],
    });
    expect(await filedRecordsOf(venue.db, saleId)).toMatchObject([{ kind: "invoice" }]);
    const entries = await venue.db
      .select()
      .from(orderAmendments)
      .where(eq(orderAmendments.workingOrderId, bill.tabId))
      .orderBy(orderAmendments.sequenceNo);
    expect(entries.at(-1)).toMatchObject({
      kind: "order_cancelled",
      actorId: venue.operatorId,
      reason: BILL_CANCELLED_REASON.names.es,
    });
    await expectWaiting(bill, saleId);

    await giveBack(bill, cash, { applied: "5.00", overpaid: true });
    await expectWaiting(bill, saleId);

    const revision = await partyRevision(bill.partyId);
    await giveBack(bill, card, { applied: "3.00", overpaid: true, manualConfirmed: true });
    await expectEnded(bill, saleId);
    expect(await partyRevision(bill.partyId)).toBeGreaterThan(revision);
    expect(recordCount()).toBe(before + 1);
  });

  it("owes nothing while it waits, keeps its table, and is not cancelled twice", async () => {
    const { bill, saleId, again, shown } = await waiting({ amount: "5.00" }, { amount: "3.00" });
    const before = recordCount();

    expect(await familyBills(bill)).toMatchObject([
      { total: "0.00", outstanding: "0.00", overpaid: "8.00", holdsMoney: true },
    ]);
    expect(await getBillBalance(venue, bill.tabId, { now: new Date() })).toMatchObject({
      total: "0.00",
      overpaid: "8.00",
    });
    expect(
      await send(venue.app, venue.cookie, "POST", `/api/parties/${bill.partyId}/finish`, {
        expectedPartyRevision: await partyRevision(bill.partyId),
      }),
    ).toMatchObject({ status: 409, json: { code: "party.bill_outstanding" } });

    const nothingLeft = refusal("bill.nothing_outstanding", { workingOrderId: bill.tabId });
    expect(await send(venue.app, venue.cookie, "GET", closePath(bill))).toEqual(nothingLeft);
    const second = await cancelRequest(bill, shown);
    for (const ending of ["cancel", "unpaid"])
      expect(
        await send(venue.app, venue.cookie, "POST", closePath(bill), { ...second, ending }),
      ).toEqual(nothingLeft);
    expect(await ok(again())).toEqual({ state: "open", departures: [] });

    expect(recordCount()).toBe(before);
    await expectWaiting(bill, saleId);
  });

  it("files nothing more when the money goes back on a later day", async () => {
    const { bill, ids, saleId } = await waiting({ amount: "5.00" });
    const before = recordCount();
    const clock = await clockDayAfter(venue, bill.tabId);

    await giveBack(bill, ids[0]!, { applied: "5.00", overpaid: true, clock });

    await expectEnded(bill, saleId);
    expect(recordCount()).toBe(before);
    const [returned] = await venue.db
      .select()
      .from(refunds)
      .where(eq(refunds.billPaymentId, ids[0]!));
    expect(returned!.completedAt).toBe(clock.now().instant.toISOString());
  });

  it("counts each dish once on the Cancellations report, waiting and ended", async () => {
    const report = () =>
      inTx(venue, async (tx) => {
        const clock = await readVenueClock(tx);
        const day = businessDayAt(clock, new Date());
        const { overall } = await computeAdjustmentReport(tx, {
          ...clock,
          fromBusinessDay: day,
          toBusinessDay: day,
        });
        return [
          overall.count,
          ...[overall.reduction, overall.sales].map((amount: Decimal) => decimalToCents(amount)),
        ] as const;
      });
    const [count, reduction, sold] = await report();
    const { bill, ids, saleId } = await waiting({ amount: "5.00" });
    const once = [count + 2, reduction + 2800, sold + 2800];
    expect(await report()).toEqual(once);

    await giveBack(bill, ids[0]!, { applied: "5.00", overpaid: true });
    await expectEnded(bill, saleId);
    expect(await report()).toEqual(once);
  });

  it("sends no dish to the kitchen at a pay-first table", async () => {
    await withTablePayFirst(venue, async () => {
      const bill = await seatedWith(venue);
      await inTx(venue, async (tx) => {
        const dish = { menuItemId: venue.offerFor("Croquettes"), quantity: "1" };
        const round = await priceTabRound(tx, venue.cfg, bill.tabId, [dish]);
        await insertTabRound(tx, venue.cfg, round, round.rows);
      });
      const sent = async () =>
        venue.db
          .select({ id: ticketItems.id, firedAt: ticketItems.firedAt, state: ticketItems.state })
          .from(ticketItems)
          .where(
            inArray(
              ticketItems.workingOrderLineId,
              venue.db
                .select({ id: workingOrderLines.id })
                .from(workingOrderLines)
                .where(eq(workingOrderLines.workingOrderId, bill.tabId)),
            ),
          )
          .orderBy(asc(ticketItems.id));
      const cash = await pay(bill, { amount: "5.00" });
      const saleId = await print(bill);
      await cancel(bill);
      const before = await sent();
      expect(before.filter(({ firedAt }) => firedAt !== null)).toEqual([]);

      await giveBack(bill, cash, { applied: "5.00", overpaid: true });

      await expectEnded(bill, saleId);
      expect(await sent()).toEqual(before);
    });
  });
});

describe("a waiting bill that", () => {
  it("was copied to another box ends once staff answer for it, its money already back", async () => {
    const { bill, ids, saleId } = await waiting({ amount: "5.00" });
    venue.db.run(sql`update working_orders set before_restore = 1 where id = ${bill.tabId}`);
    await giveBack(bill, ids[0]!, { applied: "5.00", overpaid: true });
    await expectWaiting(bill, saleId);

    const deps = { ...venue, admission: testTradingAdmission() };
    await inTx(venue, async (tx) => {
      const [{ revision }] = await tx
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, bill.tabId));
      const expectedEdit = await readBillEditState(tx, bill.tabId);
      const answer = { answer: "normal", expectedRevision: revision, expectedEdit } as const;
      await answerCopiedBill(tx, deps, venue.cfg, bill.tabId, answer, venue.operatorId);
    });
    await expectEnded(bill, saleId);
  });

  it("was moved to the counter ends there", async () => {
    const { bill, ids, saleId } = await waiting({ amount: "5.00" });
    const { zoneId } = await inTx(venue, (tx) => offerProducts(tx, { zone: "counter" }));
    const path = `/api/bills/${bill.tabId}/move`;
    const move = {
      to: { counter: { zoneId } },
      partyId: bill.partyId,
      expectedPartyRevision: await partyRevision(bill.partyId),
    };
    await ok(
      send(venue.app, venue.cookie, "POST", path, await observedMoveBillBody(venue.db, path, move)),
    );
    await giveBack(bill, ids[0]!, { applied: "5.00", overpaid: true });
    expect(await statusOf(venue, bill.tabId)).toBe("abandoned");
    expect(await settlementsOf(saleId)).toHaveLength(1);
  });
});

describe("a bill cancelled another way", () => {
  it.each([
    ["Nothing was served", "cancel", { reason: "Opened in error" }],
    ["Reopen bill", "split-after-print", {}],
  ])("%s: a refund completing later ends nothing", async (_, route, body) => {
    const bill = await nothingServed();
    const cash = await pay(bill, { amount: "5.00" });
    await giveBack(bill, cash, { applied: "5.00" });
    const saleId = await print(bill);
    if (route === "split-after-print") await serveAll(bill);
    const path = `/api/working-orders/${bill.tabId}/${route}`;
    const json = await ok(
      send(venue.app, venue.cookie, "POST", path, { ...body, override: admin() }),
    );
    expect(await inTx(venue, (tx) => isCancelled(tx, bill.tabId))).toBe(true);
    expect(await statusOf(venue, bill.tabId)).toBe("abandoned");
    expect(await settlementsOf(saleId)).toHaveLength(1);

    const before = { records: recordCount(), bills: await familyBills(bill) };
    const deps = { ...venue, admission: testTradingAdmission() };
    const refundCompletedAt = new Date().toISOString();
    expect(
      await inTx(venue, (tx) =>
        issueIfFullyPaid(tx, deps, venue.cfg, bill.tabId, venue.operatorId, { refundCompletedAt }),
      ),
    ).toBeNull();
    expect({ records: recordCount(), bills: await familyBills(bill) }).toEqual(before);

    if (route === "split-after-print")
      expect(await inTx(venue, (tx) => isCancelled(tx, json.billId as string))).toBe(false);
  });
});

describe("a reader card's refund that completes later", () => {
  const complete = (outcome: "completed" | "failed") => {
    venue.card.scriptLookups({
      kind: "match",
      providerRefundRef: `ref-${randomUUID()}`,
      outcome,
      providerStatus: outcome,
    });
    return recoverTenderRefunds({
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock: venue.clock,
      cfg: venue.cfg,
      refundProviderFor: (name) => venue.pool.get(name),
    }).finally(() => venue.card.scriptLookups(null));
  };

  it.each(["completed", "failed"] as const)("%s", async (outcome) => {
    // Paid after the receipt, so only the ending can link the card to it.
    const bill = await nothingServed();
    const saleId = await print(bill);
    const card = await pay(bill, { amount: "5.00", method: "reader" });
    await cancel(bill);
    const before = recordCount();
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "timeout" } });
    const resend = vi.spyOn(venue.card, "refundResendWindowMs", "get").mockReturnValue(null);
    try {
      expect(await giveBack(bill, card, { applied: "5.00", overpaid: true })).toMatchObject({
        refund: { state: "pending" },
      });
      await expectWaiting(bill, saleId);
      await complete(outcome);
    } finally {
      resend.mockRestore();
    }

    if (outcome === "failed") await expectWaiting(bill, saleId);
    else {
      await expectEnded(bill, saleId);
      expect(await inTx(venue, (tx) => findPaymentByBillPayment(tx, card))).toMatchObject({
        saleId,
      });
    }
    expect(recordCount()).toBe(before);
  });
});

describe("a card's tip on a waiting bill", () => {
  const tipped = { amount: "5.00", tip: "1.00", method: "manual" } as const;
  const confirmed = { overpaid: true, manualConfirmed: true } as const;

  it("goes back with its payment, which ends the bill, once however often it is sent", async () => {
    const { bill, ids, saleId } = await waiting(tipped);
    const ask = { applied: "5.00", tip: "1.00", submissionId: randomUUID(), ...confirmed };
    const { refund: returned } = await giveBack(bill, ids[0]!, ask);
    expect(returned).toMatchObject({ appliedAmount: "5.00", tipAmount: "1.00" });
    await expectEnded(bill, saleId);
    expect(await giveBack(bill, ids[0]!, ask)).toMatchObject({ refund: returned });
    expect(await refund(bill, ids[0]!, { tip: "1.00", ...confirmed })).toEqual(
      refusal("working_order.not_open", { workingOrderId: bill.tabId }),
    );
  });

  it("left behind keeps the bill waiting, and then goes back alone", async () => {
    const { bill, ids, saleId } = await waiting(tipped);
    await giveBack(bill, ids[0]!, { applied: "5.00", ...confirmed });
    await expectWaiting(bill, saleId);
    expect(await familyBills(bill)).toMatchObject([{ outstanding: "0.00", holdsMoney: true }]);
    expect(await refund(bill, ids[0]!, { tip: "1.01", ...confirmed })).toEqual(
      refusal(
        "bill.refund_exceeds_payment",
        { paymentId: ids[0], applied: "0.00", tip: "1.00" },
        422,
      ),
    );
    const left = {
      billId: bill.tabId,
      expectedPartyRevision: await partyRevision(bill.partyId),
      reason: "Left",
      override: admin(),
    };
    expect(
      await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/parties/${bill.partyId}/unpaid-departure`,
        left,
      ),
    ).toEqual(refusal("unpaid_departure.nothing_outstanding", { partyId: bill.partyId }));
    await expectWaiting(bill, saleId);
    await giveBack(bill, ids[0]!, { tip: "1.00", ...confirmed });
    await expectEnded(bill, saleId);
  });

  it("stays refused on any other overpaid bill", async () => {
    const bill = await nothingServed();
    const card = await pay(bill, { amount: "20.00", tip: "1.00", method: "manual" });
    expect(
      await cancelItemHttp(venue.db, venue.app, venue.cookie, bill.tabId, 1, "1"),
    ).toMatchObject({ status: 200 });
    expect(await familyBills(bill)).toMatchObject([{ total: "10.00", overpaid: "10.00" }]);
    expect(await refund(bill, card, { applied: "10.00", tip: "1.00", ...confirmed })).toEqual(
      refusal("management.request_invalid", { field: "overpaid" }, 400),
    );
    expect((await paymentRows(venue, bill.tabId)).map(({ state }) => state)).toEqual(["received"]);
  });
});
