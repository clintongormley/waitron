import { changeThenPress, pressClose } from "./testing/exactly-paid-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  invoiceSeries,
  nextInvoiceNumberOf,
  readVenueClock,
  refunds,
  sales,
  tenders,
  unpaidDepartures,
  withTransaction,
} from "@waitron/db";
import { computeDailyClose } from "@waitron/reporting";
import { businessDayAt, saleId as brandSaleId } from "@waitron/shared";
import { findPaymentByBillPayment } from "@waitron/payments";
import { type BillBalance, readBillBalance } from "./bill-balance.js";
import { readReceiptPayments } from "./receipt-payments.js";
import {
  fiscalRecordCount,
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  seatedWith,
  send,
  statusOf,
  tendersOfBill,
  type BillVenue,
} from "./testing/bill-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { reopenInPlace, revisionOf, serve } from "./testing/split-after-print-fixture.js";
import "./errors.js";

// One refund window (plan Task 4a.2): the bill's refund route gives money back from a payment on a
// settled bill through the tender it became, and may leave the bill owing (O14); frame 8's Pay and
// Record unpaid departure then take or record what it owes, filing nothing.
let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

const {
  ADMIN_PIN,
  pay,
  refund,
  settledCardBill,
  settledTwoCardBill,
  settledSixtyTwoCards,
  reopenedWithDiscount,
  closeReopenedByPrint,
  expectHeldOverpaid,
  owingTen,
  leaveUnpaid,
  departuresOf,
  tenderOf,
  tenderRefundsOf,
} = settledBillSteps(() => venue);

/** Serves the bill's dishes, then asks to finish its table. */
async function servedThenFinish(partyId: string, billId: string) {
  expect((await serve(venue, { partyId }, billId)).status).toBe(200);
  return finish(partyId);
}

const finish = (partyId: string) =>
  send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/finish`, {
    expectedPartyRevision: revisionOf(venue, partyId),
  });

const partyStateOf = (partyId: string) =>
  venue.db.all<{ state: string }>(sql`select state from parties where id = ${partyId}`)[0]?.state;

const salesCount = () => venue.db.$count(sales);

/** The sales and fiscal records so far, and each series' next invoice number. */
const issuedSoFar = async () => ({
  sales: await salesCount(),
  records: fiscalRecordCount(venue),
  nextNumbers: await inTx(venue, (tx) =>
    tx
      .select({ id: invoiceSeries.id, next: nextInvoiceNumberOf(invoiceSeries.id) })
      .from(invoiceSeries),
  ),
});

/** Today's cash-up: the cash this venue's device took, net of what it gave back, in euros. */
async function cashTakenToday(): Promise<string | undefined> {
  return withTransaction(venue.db, async (tx) => {
    const clock = await readVenueClock(tx);
    const close = await computeDailyClose(tx, {
      cutoverChanges: [],
      nodeIds: [venue.cfg.nodeId],
      businessDay: businessDayAt(clock, new Date()),
      timeZone: clock.timeZone,
      dayCutover: clock.dayCutover,
    });
    return close.cash.byOrigin
      .flatMap((origin) => origin.byMethod)
      .find((line) => line.method === "cash")?.amount;
  });
}

describe("a refund of a payment on a settled bill", () => {
  it("gives €10 of a €30 card back to the card through its tender, and the bill then owes €10", async () => {
    const { tabId, cardId } = await settledCardBill();
    const [tender] = await inTx(venue, (tx) =>
      tx.select().from(tenders).where(eq(tenders.billPaymentId, cardId)),
    );
    const capture = await inTx(venue, (tx) => findPaymentByBillPayment(tx, cardId));
    const filed = fiscalRecordCount(venue);

    const answer = await refund(tabId, cardId, "10.00");

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      refund: { paymentId: cardId, state: "completed", appliedAmount: "10.00" },
      balance: { status: "settled", outstanding: "10.00", overpaid: "0.00" },
    });
    const rows = tenderRefundsOf(tabId);
    expect(rows).toEqual([
      {
        id: expect.any(String),
        tender_id: tender!.id,
        bill_payment_id: null,
        applied_amount: 1000,
      },
    ]);
    expect(venue.card.refundCalls.filter((call) => call.refundId === rows[0]!.id)).toEqual([
      expect.objectContaining({ processorRef: capture!.paymentRef, amount: "10.00" }),
    ]);
    expect(fiscalRecordCount(venue)).toBe(filed);
  });

  it("answers the same request sent twice with one refund", async () => {
    const { tabId, cardId } = await settledCardBill();
    const submissionId = randomUUID();

    const first = await refund(tabId, cardId, "10.00", { submissionId });
    const second = await refund(tabId, cardId, "10.00", { submissionId });

    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(second.status, JSON.stringify(second.json)).toBe(200);
    expect((second.json.refund as { id: string }).id).toBe(
      (first.json.refund as { id: string }).id,
    );
    const rows = tenderRefundsOf(tabId);
    expect(rows).toHaveLength(1);
    expect(venue.card.refundCalls.filter((call) => call.refundId === rows[0]!.id)).toHaveLength(1);
  });

  it("a card refund the provider fails leaves the whole €30 still to refund", async () => {
    const { tabId, cardId } = await settledCardBill();
    venue.card.scriptNextRefund({ made: "failed", answer: "made" });

    const answer = await refund(tabId, cardId, "10.00");

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      refund: { paymentId: cardId, state: "failed" },
      balance: { status: "settled", outstanding: "0.00" },
    });
    const card = (answer.json.balance as BillBalance).payments.find(
      (payment) => payment.id === cardId,
    );
    expect(card).toMatchObject({
      refunds: [expect.objectContaining({ state: "failed" })],
      refundable: { applied: "30.00", tip: "0.00" },
    });
  });

  it("gives €10 back to the card through its tender on a reopened bill, filing nothing", async () => {
    const { tabId, cardId } = await settledCardBill();
    expect((await reopenInPlace(venue, tabId)).status).toBe(200);
    const filed = fiscalRecordCount(venue);

    const answer = await refund(tabId, cardId, "10.00");

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      refund: { paymentId: cardId, state: "completed", appliedAmount: "10.00" },
      balance: { status: "open", outstanding: "10.00", overpaid: "0.00" },
    });
    expect(tenderRefundsOf(tabId)).toEqual([
      expect.objectContaining({
        tender_id: (await tenderOf(cardId)).id,
        bill_payment_id: null,
        applied_amount: 1000,
      }),
    ]);
    expect(fiscalRecordCount(venue)).toBe(filed);
  });
});

describe("a refund of what a reopened bill was overpaid", () => {
  it("gives the €9.50 a €30 card bill reopened with a €9.50 discount was overpaid back to the card", async () => {
    const { tabId, cardId } = await settledCardBill();
    await reopenedWithDiscount(tabId);
    const capture = await inTx(venue, (tx) => findPaymentByBillPayment(tx, cardId));

    const answer = await changeThenPress(venue, tabId, () =>
      refund(tabId, cardId, "9.50", { overpaid: true }),
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      refund: { paymentId: cardId, state: "completed", appliedAmount: "9.50" },
      balance: { status: "open", total: "20.50", outstanding: "0.00", overpaid: "0.00" },
    });
    const rows = tenderRefundsOf(tabId);
    expect(rows).toEqual([
      expect.objectContaining({ tender_id: (await tenderOf(cardId)).id, applied_amount: 950 }),
    ]);
    expect(venue.card.refundCalls.filter((call) => call.refundId === rows[0]!.id)).toEqual([
      expect.objectContaining({ processorRef: capture!.paymentRef, amount: "9.50" }),
    ]);
  });

  it("refuses the same €9.50 to card B while card A's is pending, then as changed once A's completes", async () => {
    const { tabId, cardA, cardB } = await settledSixtyTwoCards();
    await reopenedWithDiscount(tabId);
    const submissionId = randomUUID();
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "timeout" } });
    expect(await refund(tabId, cardA, "9.50", { overpaid: true, submissionId })).toMatchObject({
      status: 200,
      json: { refund: { state: "pending" } },
    });

    expect(await refund(tabId, cardB, "9.50", { overpaid: true })).toEqual({
      status: 409,
      json: { code: "bill.refund_in_progress", params: { workingOrderId: tabId } },
    });

    venue.card.scriptNextRefund({ made: "completed", answer: "made" });
    expect(await refund(tabId, cardA, "9.50", { overpaid: true, submissionId })).toMatchObject({
      status: 200,
      json: { refund: { state: "completed" } },
    });
    expect(await refund(tabId, cardB, "9.50", { overpaid: true })).toEqual({
      status: 409,
      json: {
        code: "bill.overpaid_changed",
        params: { workingOrderId: tabId, overpaid: "0.00" },
      },
    });
    expect(tenderRefundsOf(tabId)).toEqual([
      expect.objectContaining({ tender_id: (await tenderOf(cardA)).id, applied_amount: 950 }),
    ]);
  });
});

describe("a cash refund through a tender on a reopened bill", () => {
  it("gives back the €9.50 a discount left a reopened cash bill overpaid, then Close files one substitution", async () => {
    const party = await seatedWith(venue, "Octopus", "Croquettes");
    const cashId = await pay(party.tabId, "cash", "30.00");
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    await reopenedWithDiscount(party.tabId);
    const filed = fiscalRecordCount(venue);

    const answer = await refund(party.tabId, cashId, "9.50", { overpaid: true });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({ refund: { state: "completed" } });
    expect(tenderRefundsOf(party.tabId)).toEqual([
      expect.objectContaining({
        tender_id: (await tenderOf(cashId)).id,
        bill_payment_id: null,
        applied_amount: 950,
      }),
    ]);
    expect(fiscalRecordCount(venue)).toBe(filed);
    expect(await pressClose(venue, venue.cookie, party.tabId)).toMatchObject({ status: 200 });
    expect(fiscalRecordCount(venue)).toBe(filed + 1);
    expect(
      venue.db.all(
        sql`select closed_how as how from bill_reopenings where working_order_id = ${party.tabId}`,
      ),
    ).toEqual([{ how: "printed" }]);
    expect(await statusOf(venue, party.tabId)).toBe("settled");
  });
});

describe("a settled bill a refund left owing", () => {
  it("takes €10 cash as a received payment with no tender, and then reads paid", async () => {
    const { tabId, cardId } = await settledCardBill();
    expect((await refund(tabId, cardId, "10.00")).status).toBe(200);
    const tendersBefore = await tendersOfBill(venue, tabId);
    const filed = fiscalRecordCount(venue);
    const cashBefore = Number((await cashTakenToday()) ?? "0");

    const cashId = await pay(tabId, "cash", "10.00");

    const [cash] = venue.db.all<{ state: string }>(
      sql`select state from bill_payments where id = ${cashId}`,
    );
    expect(cash).toEqual({ state: "received" });
    expect(await tendersOfBill(venue, tabId)).toEqual(tendersBefore);
    expect(
      await inTx(venue, (tx) => tx.select().from(tenders).where(eq(tenders.billPaymentId, cashId))),
    ).toEqual([]);
    expect(await inTx(venue, (tx) => readBillBalance(tx, tabId, { now: null }))).toMatchObject({
      status: "settled",
      outstanding: "0.00",
      overpaid: "0.00",
    });
    expect(fiscalRecordCount(venue)).toBe(filed);
    expect(Number(await cashTakenToday())).toBe(cashBefore + 10);
  });

  it("after €10 cash its receipt owes nothing, and €4 of that cash given back leaves it owing €4", async () => {
    const { tabId, cardId } = await settledCardBill();
    expect((await refund(tabId, cardId, "10.00")).status).toBe(200);
    const [sale] = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, tabId)),
    );
    const receiptOwed = async () =>
      (await inTx(venue, (tx) => readReceiptPayments(tx, brandSaleId(sale!.id), tabId, true))).owed;
    expect(await receiptOwed()).toBe("10.00");

    const cashId = await pay(tabId, "cash", "10.00");
    expect(await receiptOwed()).toBeUndefined();

    const back = await refund(tabId, cashId, "4.00");
    expect(back.status, JSON.stringify(back.json)).toBe(200);
    expect(back.json).toMatchObject({
      refund: { paymentId: cashId, state: "completed", appliedAmount: "4.00" },
      balance: { status: "settled", outstanding: "4.00", overpaid: "0.00" },
    });
    expect(await receiptOwed()).toBe("4.00");
  });

  it("records an unpaid departure for the €10 it owes, filing nothing", async () => {
    const { tabId, partyId, cardId } = await settledCardBill();
    expect((await refund(tabId, cardId, "10.00")).status).toBe(200);
    const filed = fiscalRecordCount(venue);
    const issued = await salesCount();
    const refundsBefore = await venue.db.$count(refunds);

    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${partyId}/unpaid-departure`,
      {
        billId: tabId,
        expectedPartyRevision: await partyRevisionOf(venue, tabId),
        expectedEdits: [],
        reason: "Guest left without paying",
        override: ADMIN_PIN(),
      },
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json.departures).toEqual([
      expect.objectContaining({ workingOrderId: tabId, amount: "10.00" }),
    ]);
    const recorded = await inTx(venue, (tx) =>
      tx.select().from(unpaidDepartures).where(eq(unpaidDepartures.workingOrderId, tabId)),
    );
    expect(recorded).toMatchObject([{ amount: 1000 }]);
    expect(fiscalRecordCount(venue)).toBe(filed);
    expect(await salesCount()).toBe(issued);
    expect(await venue.db.$count(refunds)).toBe(refundsBefore);
    expect(await statusOf(venue, tabId)).toBe("settled");
  });
});

describe("Finish table on a settled bill a refund left owing", () => {
  it("closes the table beside a closed bill that owes €10, recording nothing unpaid", async () => {
    const { tabId, partyId } = await owingTen();

    expect((await servedThenFinish(partyId, tabId)).status).toBe(200);

    expect(partyStateOf(partyId)).toBe("closed");
    expect(await departuresOf(tabId)).toEqual([]);
    expect(await inTx(venue, (tx) => readBillBalance(tx, tabId, { now: null }))).toMatchObject({
      status: "settled",
      outstanding: "10.00",
    });
  });

  it("refuses beside a closed bill paid €9.50 over its total", async () => {
    const { tabId, partyId } = await settledCardBill();
    expect((await serve(venue, { partyId }, tabId)).status).toBe(200);
    await reopenedWithDiscount(tabId);
    await closeReopenedByPrint(tabId);

    await expectHeldOverpaid(tabId, "9.50");
    expect(partyStateOf(partyId)).toBe("open");
  });

  it("then reopens, and €10 cash closes the bill with nothing filed or numbered", async () => {
    const { tabId, partyId } = await owingTen();
    const before = await issuedSoFar();
    expect((await servedThenFinish(partyId, tabId)).status).toBe(200);
    expect(await issuedSoFar()).toEqual(before);

    const reopened = await reopenInPlace(venue, tabId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    expect(await statusOf(venue, tabId)).toBe("open");
    await pay(tabId, "cash", "10.00");

    expect(await inTx(venue, (tx) => readBillBalance(tx, tabId, { now: null }))).toMatchObject({
      status: "settled",
      outstanding: "0.00",
      overpaid: "0.00",
    });
    expect(
      venue.db.all(sql`select 1 from bill_reopenings
        where working_order_id = ${tabId} and closed_at is null`),
    ).toEqual([]);
    expect(await issuedSoFar()).toEqual(before);
  });

  it("still finishes after what it owes is recorded unpaid", async () => {
    const { tabId, partyId } = await owingTen();
    expect((await serve(venue, { partyId }, tabId)).status).toBe(200);

    expect((await leaveUnpaid(partyId, tabId)).status).toBe(200);
    expect((await finish(partyId)).status).toBe(200);
    expect(partyStateOf(partyId)).toBe("closed");
  });
});

describe("a refund of one of a settled bill's two card payments", () => {
  it("sends card B's refund to B's capture, not A's", async () => {
    const { tabId, cardA, cardB } = await settledTwoCardBill();
    const captureOf = (id: string) => inTx(venue, (tx) => findPaymentByBillPayment(tx, id));
    const [a, b] = [await captureOf(cardA), await captureOf(cardB)];
    expect(a!.paymentRef).not.toBe(b!.paymentRef);

    const answer = await refund(tabId, cardB, "5.00");

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [row] = tenderRefundsOf(tabId);
    expect(row!.tender_id).toBe((await tenderOf(cardB)).id);
    expect(venue.card.refundCalls.filter((call) => call.refundId === row!.id)).toEqual([
      expect.objectContaining({ processorRef: b!.paymentRef, amount: "5.00" }),
    ]);
  });

  it("refuses a request id already used for card A's refund when it names card B, writing nothing", async () => {
    const { tabId, cardA, cardB } = await settledTwoCardBill();
    const submissionId = randomUUID();
    expect((await refund(tabId, cardA, "5.00", { submissionId })).status).toBe(200);

    const reused = await refund(tabId, cardB, "5.00", { submissionId });

    expect(reused).toEqual({
      status: 409,
      json: { code: "submission.id_reused", params: { submissionId } },
    });
    expect(tenderRefundsOf(tabId)).toEqual([
      expect.objectContaining({ tender_id: (await tenderOf(cardA)).id, applied_amount: 500 }),
    ]);
  });
});

describe("a refund prepared on an open bill that another device's payment settles first", () => {
  it("leaves the settled bill owing what it gave back, which the party read says and Finish table does not wait for", async () => {
    const { tabId, partyId } = await seatedWith(venue, "Octopus", "Croquettes");
    const cardId = await pay(tabId, "card", "20.00");
    expect(await statusOf(venue, tabId)).toBe("open");
    const prepared = { submissionId: randomUUID() };

    await pay(tabId, "cash", "10.00");
    expect(await statusOf(venue, tabId)).toBe("settled");
    const answer = await refund(tabId, cardId, "20.00", prepared);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);

    expect(await partyBillOf(partyId, tabId)).toMatchObject({
      status: "settled",
      outstanding: "20.00",
    });
    expect((await servedThenFinish(partyId, tabId)).status).toBe(200);
    expect(partyStateOf(partyId)).toBe("closed");
    expect(await departuresOf(tabId)).toEqual([]);
  });

  it("reads a settled bill whose debt is recorded unpaid as owing nothing, as Finish table does", async () => {
    const { tabId, partyId } = await owingTen();
    expect((await partyBillOf(partyId, tabId)).outstanding).toBe("10.00");

    expect((await leaveUnpaid(partyId, tabId)).status).toBe(200);

    expect(await partyBillOf(partyId, tabId)).toMatchObject({
      leftUnpaid: true,
      outstanding: "0.00",
    });
  });
});

/** The bill as the till's party read answers it. */
async function partyBillOf(partyId: string, billId: string) {
  const read = await send(venue.app, venue.cookie, "GET", `/api/parties/${partyId}/bills`);
  expect(read.status).toBe(200);
  return (read.json as unknown as Record<string, unknown>[]).find(
    (bill) => bill.workingOrderId === billId,
  )!;
}
