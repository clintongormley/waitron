import { TORTE } from "./testing/venue-dessert.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { BILL_CANCELLED_REASON } from "@waitron/adjustments";
import {
  billPayments,
  orderAmendments,
  refunds,
  saleSettlements,
  sales,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { TrustedClock } from "@waitron/fiscal";
import { filedInvoiceOf, filedRecordsOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { findPaymentByBillPayment } from "@waitron/payments";
import { getBillBalance } from "./bill-balance.js";
import { answerCopiedBill } from "./copied-bill-answer.js";
import { readBillEditState } from "./bill-editing.js";
import { issueAdvanceIfOwed, issueIfFullyPaid } from "./bill-payment-settlement.js";
import { readOrderInvoice } from "./cancel-credit.js";
import { isCancelled } from "./cancelled-bill.js";
import { readBillsOfParties, readPartyBills } from "./parties.js";
import { printerLookup } from "./receipt-print.js";
import { storedDeviceOrigin } from "./request-config.js";
import { cancelBillRequest, closeWithoutPayingPath } from "./testing/cancel-bill.js";
import {
  fiscalRecordCount,
  inTx,
  paymentRows,
  provisionBillVenue,
  seatedWith,
  send,
  statusOf,
  torteByReaderBody,
  type Answer,
  type BillVenue,
} from "./testing/bill-venue.js";
import { mergeBills, moveDishes } from "./testing/bill-action-fixture.js";
import { deferredCloseKit, refusal as refusalOf } from "./testing/deferred-close-fixture.js";
import { clockDayAfter, closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { insertContextlessLines } from "./testing/working-order.test-support.js";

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

/** A Torte (18.00) and Croquettes (10.00) sent, neither served. */
const nothingServed = () => seatedWith(venue, TORTE, "Croquettes");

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

const printing = async ({ partyId, tabId }: Bill) =>
  send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/end-meal`, {
    billId: tabId,
    expectedPartyRevision: await partyRevision(partyId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, tabId))],
    submissionId: randomUUID(),
    printAnyway: true,
  });

/** Prints the bill, answering its receipt. */
async function print(bill: Bill) {
  await ok(printing(bill));
  return (await inTx(venue, (tx) => readOrderInvoice(tx, bill.tabId)))!.id;
}

const closePath = (bill: Bill) => closeWithoutPayingPath(bill.tabId);
const admin = () => ({ personId: venue.adminId, pin: "1234" });

const cancelRequest = (bill: Bill, shown: unknown) =>
  cancelBillRequest(venue.db, bill.tabId, shown, admin());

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

const partyBills = ({ partyId }: Bill) => inTx(venue, (tx) => readPartyBills(tx, partyId));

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
  it("files one corrective to zero at the press, and ends with the last refund on a later day, filing nothing more", async () => {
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
    const clock = await clockDayAfter(venue, bill.tabId);
    await giveBack(bill, card, { applied: "3.00", overpaid: true, manualConfirmed: true, clock });
    await expectEnded(bill, saleId);
    expect(await partyRevision(bill.partyId)).toBeGreaterThan(revision);
    expect(recordCount()).toBe(before + 1);
    const [returned] = await venue.db.select().from(refunds).where(eq(refunds.billPaymentId, card));
    expect(returned!.completedAt).toBe(clock.now().instant.toISOString());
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

  it("says it is cancelled in its balance while it waits, and an ordinary printed bill does not", async () => {
    const printed = await nothingServed();
    await pay(printed, { amount: "5.00" });
    await print(printed);

    const { bill } = await waiting({ amount: "5.00" });
    expect(await getBillBalance(venue, bill.tabId, { now: new Date() })).toMatchObject({
      status: "placed",
      cancelled: true,
    });
    const ordinary = await getBillBalance(venue, printed.tabId, { now: new Date() });
    expect(ordinary.status).toBe("placed");
    expect(ordinary).not.toHaveProperty("cancelled");
  });
});

/** A bill holding these payments, cancelled with no receipt: it stays open, holding them. */
async function unprinted(...payments: Pay[]) {
  const bill = await nothingServed();
  const ids: string[] = [];
  for (const payment of payments) ids.push(await pay(bill, payment));
  const [{ productId }] = await venue.db
    .select({ productId: workingOrderLines.productId })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, bill.tabId))
    .limit(1);
  const before = recordCount();
  await cancel(bill);
  await expectUnprintedWaiting(bill);
  return { bill, ids, before, productId: productId! };
}

async function expectUnprintedWaiting(bill: Bill) {
  expect(await statusOf(venue, bill.tabId)).toBe("open");
  expect(await inTx(venue, (tx) => isCancelled(tx, bill.tabId))).toBe(true);
  expect((await familyBills(bill)).map((row) => row.workingOrderId)).toEqual([bill.tabId]);
}

/** The bill ended with no receipt, nothing filed since `before`, and its table has a new empty bill. */
async function expectEndedUnsold(bill: Bill, before: number) {
  expect(await statusOf(venue, bill.tabId)).toBe("abandoned");
  expect(await inTx(venue, (tx) => readOrderInvoice(tx, bill.tabId))).toBeUndefined();
  expect(recordCount()).toBe(before);
  const others = (await familyBills(bill)).filter((row) => row.workingOrderId !== bill.tabId);
  expect(others).toMatchObject([{ status: "open", lines: 0, total: "0.00" }]);
}

describe("a bill with no receipt cancelled while its guests' money is held", () => {
  it("waits for each payment back, cash and card, then ends with no receipt", async () => {
    const { bill, ids, before } = await unprinted(
      { amount: "5.00" },
      { amount: "3.00", method: "reader" },
    );
    await giveBack(bill, ids[0]!, { applied: "5.00", overpaid: true });
    await expectUnprintedWaiting(bill);
    await giveBack(bill, ids[1]!, { applied: "3.00", overpaid: true });
    await expectEndedUnsold(bill, before);
  });

  it("says it is cancelled in its balance while it waits, not once it has ended", async () => {
    const { bill, ids } = await unprinted({ amount: "5.00" });
    const balance = () => getBillBalance(venue, bill.tabId, { now: new Date() });
    expect(await balance()).toMatchObject({ status: "open", cancelled: true });
    await giveBack(bill, ids[0]!, { applied: "5.00", overpaid: true });
    const ended = await balance();
    expect(ended.status).toBe("abandoned");
    expect(ended).not.toHaveProperty("cancelled");
  });

  it("names the waiting bill cancelled in its party's bills, and not an ordinary bill holding money", async () => {
    const { bill, ids } = await unprinted({ amount: "5.00" });
    expect(await partyBills(bill)).toMatchObject([{ status: "open", cancelled: true }]);
    const { bill: printed } = await waiting({ amount: "5.00" });
    expect(await partyBills(printed)).toMatchObject([{ status: "placed", cancelled: true }]);

    const ordinary = await nothingServed();
    await pay(ordinary, { amount: "5.00" });
    expect((await partyBills(ordinary))[0]).not.toHaveProperty("cancelled");
    await giveBack(bill, ids[0]!, { applied: "5.00", overpaid: true });
    const ended = await partyBills(bill);
    expect(ended).toContainEqual(
      expect.objectContaining({ workingOrderId: bill.tabId, status: "abandoned" }),
    );
    for (const row of ended) expect(row).not.toHaveProperty("cancelled");
  });

  it("waits for a card's tip left behind, then ends when it goes back alone", async () => {
    const tipped = { amount: "5.00", tip: "1.00", method: "manual" } as const;
    const { bill, ids, before } = await unprinted(tipped);
    await giveBack(bill, ids[0]!, { applied: "5.00", overpaid: true, manualConfirmed: true });
    await expectUnprintedWaiting(bill);
    await giveBack(bill, ids[0]!, { tip: "1.00", manualConfirmed: true });
    await expectEndedUnsold(bill, before);
  });

  // Every route refuses to put a dish on a cancelled bill, so it is inserted.
  it("issues nothing at a refund that leaves a dish on it exactly paid", async () => {
    const { bill, ids, before, productId } = await unprinted(
      { amount: "5.00" },
      { amount: "1.50" },
    );
    await inTx(venue, (tx) => insertContextlessLines(tx, bill.tabId, [productId]));
    await giveBack(bill, ids[0]!, { applied: "5.00", overpaid: true });
    await expectUnprintedWaiting(bill);
    expect(await inTx(venue, (tx) => readOrderInvoice(tx, bill.tabId))).toBeUndefined();
    expect(recordCount()).toBe(before);
  });

  it("issues no advance for a payment asking for its own receipt", async () => {
    const { bill, ids, before, productId } = await unprinted({ amount: "0.50" });
    await inTx(venue, async (tx) => {
      await insertContextlessLines(tx, bill.tabId, [productId]);
      const [payment] = await tx.select().from(billPayments).where(eq(billPayments.id, ids[0]!));
      const origin = storedDeviceOrigin(payment!);
      const deps = { ...venue, admission: testTradingAdmission() };
      const printers = printerLookup(tx, origin);
      // The database refuses the choice on a stored payment, so only the row handed in carries it.
      const asked = { ...payment!, ownReceipt: true, invoiceType: "F2" as const };
      await issueAdvanceIfOwed(tx, deps, { ...venue.cfg, origin }, asked, printers, undefined);
    });
    expect(recordCount()).toBe(before);
  });

  it("is refused while a card paying for some of its dishes is at the reader", async () => {
    const bill = await nothingServed();
    venue.card.stallNextCollect();
    const itemsPath = `/api/working-orders/${bill.tabId}/item-payments`;
    const items = await torteByReaderBody(venue, bill.tabId, "10.00");
    expect((await send(venue.app, venue.cookie, "POST", itemsPath, items)).json).toMatchObject({
      payment: { outcome: "timeout" },
    });
    const { shown } = await ok(send(venue.app, venue.cookie, "GET", closePath(bill)));
    const request = await cancelRequest(bill, shown);
    expect(await send(venue.app, venue.cookie, "POST", closePath(bill), request)).toMatchObject({
      status: 409,
      json: { code: "order.payment_in_flight" },
    });
    expect(await inTx(venue, (tx) => isCancelled(tx, bill.tabId))).toBe(false);
  });
});

it("keeps a cancelled bill waiting for the part of its tip not yet given back", async () => {
  const { bill, ids, saleId } = await waiting({ amount: "5.00", tip: "1.00", method: "manual" });
  await giveBack(bill, ids[0]!, { applied: "5.00", tip: "0.40", manualConfirmed: true });
  await expectWaiting(bill, saleId);
  await giveBack(bill, ids[0]!, { tip: "0.60", manualConfirmed: true });
  await expectEnded(bill, saleId);
});

describe("a cancelled bill waiting for its refunds takes nothing new", () => {
  const cancelled = (bill: Bill) => ({
    code: "bill.nothing_outstanding",
    params: { workingOrderId: bill.tabId },
  });
  const closed = (bill: Bill) => ({ code: "tab.not_open", params: { tabId: bill.tabId } });
  const linesOf = (billId: string) =>
    venue.db
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(workingOrderLines.lineNo);

  it.each<[string, Pay]>([
    ["no tip", { amount: "5.00" }],
    ["a tip", { amount: "5.00", tip: "1.00", method: "manual" }],
  ])("printed cancellation refuses reopen while it holds %s", async (_, payment) => {
    const { bill, saleId } = await waiting(payment);
    expect(await reopenInPlace(venue, bill.tabId)).toMatchObject({
      status: 409,
      json: { code: "bill.closed_at_zero" },
    });
    await expectWaiting(bill, saleId);
  });

  it("no round sent to it", async () => {
    const { bill, before } = await unprinted({ amount: "5.00" });
    const sending = send(venue.app, venue.cookie, "POST", `/api/parties/${bill.partyId}/groups`, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, bill.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevision(bill.partyId),
      groups: [{ lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }], release: "fire" }],
    });
    expect(await sending).toEqual({ status: 409, json: closed(bill) });
    expect(await linesOf(bill.tabId)).toEqual([]);
    expect(recordCount()).toBe(before);
  });

  const torte = () => [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }];
  const editOf = (bill: Bill) => inTx(venue, (tx) => readBillEditState(tx, bill.tabId));
  const saves = {
    basket: async (bill: Bill) => {
      const [held] = await venue.db
        .select({ revision: workingOrders.revision, dining: workingOrders.dining })
        .from(workingOrders)
        .where(eq(workingOrders.id, bill.tabId));
      return send(venue.app, venue.cookie, "PUT", `/api/working-orders/${bill.tabId}`, {
        ...held,
        expectedEdit: await editOf(bill),
        lines: torte(),
      });
    },
    draft: async (bill: Bill) =>
      send(venue.app, venue.cookie, "PUT", `/api/parties/${bill.partyId}/drafts`, {
        billId: bill.tabId,
        draftId: null,
        revision: 0,
        expectedEdit: await editOf(bill),
        lines: torte(),
      }),
  };

  it.each(["basket", "draft"] as const)(
    "no %s saved to it, so its last refund ends it",
    async (kind) => {
      const { bill, ids, before } = await unprinted({ amount: "5.00" });
      expect(await saves[kind](bill)).toEqual({ status: 409, json: closed(bill) });
      await giveBack(bill, ids[0]!, { applied: "5.00", overpaid: true });
      await expectEndedUnsold(bill, before);
    },
  );

  it("no dishes merged or moved onto it, so nothing is filed", async () => {
    const bill = await nothingServed();
    const command = async () => ({
      operatorId: venue.operatorId,
      expectedPartyRevision: await partyRevision(bill.partyId),
    });
    const [, croquettes] = await linesOf(bill.tabId);
    const split = await command();
    const { billId: other } = await inTx(venue, (tx) =>
      moveDishes(tx, venue.cfg, bill.tabId, null, [croquettes!.id], split),
    );
    await pay(bill, { amount: "5.00" });
    const before = recordCount();
    await cancel(bill);

    const moved = (await linesOf(other)).map(({ id }) => id);
    const asked = await command();
    await expect(
      inTx(venue, (tx) => moveDishes(tx, venue.cfg, other, bill.tabId, moved, asked)),
    ).rejects.toMatchObject(closed(bill));
    await expect(
      inTx(venue, (tx) => mergeBills(tx, venue.cfg, bill.tabId, other, asked)),
    ).rejects.toMatchObject(closed(bill));
    expect(await linesOf(bill.tabId)).toEqual([]);
    expect(recordCount()).toBe(before);
  });

  it("no payment, even with a dish on it owing more than it holds", async () => {
    const { bill, before, productId } = await unprinted({ amount: "0.50" });
    await inTx(venue, (tx) => insertContextlessLines(tx, bill.tabId, [productId]));
    const paying = send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${bill.tabId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "0.50",
        method: "cash",
        tendered: "0.50",
        applied: "0.50",
        tip: "0.00",
      },
    );
    expect(await paying).toEqual({ status: 409, json: cancelled(bill) });
    expect(recordCount()).toBe(before);
  });

  /** An unprinted cancelled bill holding 0.50, with a sent dish of 1.50 put straight onto it. */
  async function withSentDish() {
    const held = await unprinted({ amount: "0.50" });
    await inTx(venue, async (tx) => {
      await insertContextlessLines(tx, held.bill.tabId, [held.productId]);
      await tx
        .update(workingOrderLines)
        .set({ sentAt: new Date().toISOString() })
        .where(eq(workingOrderLines.workingOrderId, held.bill.tabId));
    });
    return held;
  }

  it("no receipt from the day close, even with a dish on it owing more than it holds", async () => {
    const { bill, before } = await withSentDish();
    expect((await closeBillOnNextDay(venue, bill.tabId)).outcome).toEqual({ kind: "not_due" });
    expect(await inTx(venue, (tx) => readOrderInvoice(tx, bill.tabId))).toBeUndefined();
    expect(recordCount()).toBe(before);
  });

  it.each([
    ["with a dish on it owing more than it holds", "1.50", withSentDish],
    [
      "once printed",
      "0.00",
      async () => ({ ...(await waiting({ amount: "5.00" })), before: recordCount() }),
    ],
  ] as const)("no Pay later and no Print the bill, %s", async (_, owed, cancelledBill) => {
    const { bill, before } = await cancelledBill();
    const kit = deferredCloseKit(venue, "");
    const payLater = kit.close(await kit.requestFor(bill.tabId, owed, bill.partyId));
    expect(await refusalOf(payLater)).toMatchObject({
      code: "deferred_close.ineligible",
      params: { workingOrderId: bill.tabId, reason: "void" },
    });
    expect(await printing(bill)).toEqual({ status: 409, json: closed(bill) });
    expect(recordCount()).toBe(before);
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
});

describe("a bill whose money went back before it was cancelled", () => {
  it("ends at the press, and a refund completing later ends nothing", async () => {
    const bill = await nothingServed();
    const cash = await pay(bill, { amount: "5.00" });
    await giveBack(bill, cash, { applied: "5.00" });
    const saleId = await print(bill);
    await cancel(bill);
    expect(await inTx(venue, (tx) => isCancelled(tx, bill.tabId))).toBe(true);
    expect(await statusOf(venue, bill.tabId)).toBe("abandoned");
    expect(await settlementsOf(saleId)).toHaveLength(1);

    const before = { records: recordCount(), bills: await familyBills(bill) };
    const deps = { ...venue, admission: testTradingAdmission() };
    const refundCompletedAt = new Date().toISOString();
    expect(
      await inTx(venue, (tx) =>
        issueIfFullyPaid(tx, deps, venue.cfg, bill.tabId, venue.operatorId, {
          refundCompletedAt,
        }),
      ),
    ).toBeNull();
    expect({ records: recordCount(), bills: await familyBills(bill) }).toEqual(before);
  });
});

describe("a reader card's refund that completes later", () => {
  it("checks cancellation permission before refusing a card refund in progress", async () => {
    const bill = await nothingServed();
    const card = await pay(bill, { amount: "5.00", method: "reader" });
    await print(bill);
    const path = closePath(bill);
    const { shown } = await ok(send(venue.app, venue.cookie, "GET", path));
    const request = await cancelRequest(bill, shown);
    const before = recordCount();
    const calls = venue.card.refundCalls.length;
    const release = venue.card.holdNextRefund();
    const givingBack = giveBack(bill, card, { applied: "1.00" });
    try {
      await expect.poll(() => venue.card.refundCalls.length).toBe(calls + 1);
      const denied = await send(venue.app, venue.cookie, "POST", path, {
        ...request,
        override: undefined,
      });
      expect(denied).toMatchObject({
        status: 403,
        json: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
      });
      const approved = await send(venue.app, venue.cookie, "POST", path, request);
      expect(approved).toMatchObject({ status: 409, json: { code: "bill.refund_in_progress" } });
      expect(recordCount()).toBe(before);
      expect(await inTx(venue, (tx) => isCancelled(tx, bill.tabId))).toBe(false);
    } finally {
      release();
      await givingBack;
    }
  });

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

  it.each(["completed", "failed"] as const)("%s, on a bill with no receipt", async (outcome) => {
    const { bill, ids, before } = await unprinted({ amount: "5.00", method: "reader" });
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "timeout" } });
    const resend = vi.spyOn(venue.card, "refundResendWindowMs", "get").mockReturnValue(null);
    try {
      await giveBack(bill, ids[0]!, { applied: "5.00", overpaid: true });
      await expectUnprintedWaiting(bill);
      await complete(outcome);
    } finally {
      resend.mockRestore();
    }
    if (outcome === "failed") await expectUnprintedWaiting(bill);
    else await expectEndedUnsold(bill, before);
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
