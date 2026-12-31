import { heldBillPayments } from "./bill-payment-rows.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { ACME } from "./testing/bill-invoice-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import {
  billPayments,
  collectionSchedule,
  handoverPaymentDifferences,
  isTipUsed,
  tipUsedPrint,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createPinThrottle, loginWithPin, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { RefundAnswer } from "@waitron/payments";
import { computeDailyClose } from "@waitron/reporting";
import { AppError, decimal, deviceOrigin, jobOrigin } from "@waitron/shared";
import type { BillTenderLine } from "@waitron/orders-sales/receipt-sale-types.js";
import { refundsWithoutCorrectiveQuery } from "./accountant-export.js";
import type { ActingConfig } from "./acting-person.js";
import { readBillBalance } from "./bill-balance.js";
import { payWithTip } from "./bill-tip-use.js";
import { tipSourcesSql } from "./closed-bill-money.js";
import { collectionOrderView } from "./collection-view.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { guestHistory } from "./guest-order-money.js";
import { readPaymentsSince } from "./old-box-data-since.js";
import { mountOrdersApi } from "./orders-api.js";
import { readOrderDetail } from "./orders-detail.js";
import { printReceivedPaymentSlip } from "./payment-slip-print.js";
import { returnMoney } from "./return-money-alert.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { withTenderRefundAuthorization } from "./tender-refund-authorization.js";
import { readTenderRefundAcknowledgment } from "./tender-refund-receipt.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, partyRevisionOf, send, strandedPending } from "./testing/bill-venue.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { filedOf, pressClose, sentCounterOrder } from "./testing/exactly-paid-fixture.js";
import { closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { markServedAtTable } from "./testing/serve-line.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { counterFixtureOperator, openTillSession } from "./testing/session-device.js";
import { personHolding, sessionHolding } from "./testing/session-holding.js";
import {
  answerNotPaid,
  provisionOldBox,
  returnedTo,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { TORTE } from "./testing/venue-dessert.js";
import { offerProducts } from "./testing/zone-offers.js";
import { attestTenderRefund } from "./tender-refund-sends.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

let box: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
  setup: async (db) => {
    box = await provisionOldBox(db);
  },
});
const steps = dayCloseReopenedSteps(() => box);
const { advances, onAdvance, settled } = steps;
const { ok } = onAdvance;

const post = (path: string, body: unknown) =>
  send(box.venue.app, box.venue.cookie, "POST", path, body);

/** A table's bill of €26.90. */
const seated = () => advances.seated("House paella", ["Snack", "2"]);

const cardAnswer = (billId: string, amount: string, tip = "0.00") =>
  advances.cash(billId, amount, {
    method: "card",
    entry: "reader",
    tendered: undefined,
    tip,
    addedTip: tip,
  });

/** Takes `amount` by card reader with `tip` on top; the payment's id. */
async function card(billId: string, amount: string, tip?: string): Promise<string> {
  const { payment } = ok(await cardAnswer(billId, amount, tip)).json;
  return (payment as { id: string }).id;
}

/** `amount` of the payment was refunded in the card provider's own app, and Waitron found it. */
async function refundedInApp(
  paymentId: string,
  amount: string,
  { venue } = box,
  providerRefundRef = randomUUID(),
) {
  const now = new Date();
  const [row] = venue.db.all<{ id: string }>(
    sql`select id from payments where bill_payment_id = ${paymentId}`,
  );
  const listed = [{ providerRefundRef, amount: decimal(amount), at: now }];
  await inTx(venue, (tx) =>
    storeFoundRefunds(tx, { nodeId: venue.cfg.nodeId, now }, row!.id, listed),
  );
}

const balance = (billId: string, { venue } = box) =>
  inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() }));

const offered = async (billId: string, at = box) => {
  const { outstanding, tipToUse } = await balance(billId, at);
  return { outstanding, tipToUse };
};

describe("the tip a bill offers to use", () => {
  it("offers the smaller of debt and tip", async () => {
    const id = await seated();
    const paid = await card(id, "26.90", "2.00");
    expect(await offered(id)).toEqual({ outstanding: "0.00", tipToUse: undefined });
    await refundedInApp(paid, "1.50");
    expect(await offered(id)).toEqual({ outstanding: "1.50", tipToUse: "1.50" });
    await refundedInApp(paid, "1.00");
    expect(await offered(id)).toEqual({ outstanding: "2.50", tipToUse: "2.00" });
  });

  it("offers the whole usable tip before a refund and limits use to the debt", async () => {
    const id = await seated();
    const paid = await card(id, "23.90", "5.00");
    expect(await balance(id)).toMatchObject({
      outstanding: "3.00",
      tipAvailable: "5.00",
      tipToUse: "3.00",
    });
    await refundedInApp(paid, "1.00");
    expect(await offered(id)).toEqual({ outstanding: "4.00", tipToUse: "4.00" });
  });

  it("offers it on a reopened bill that owes more, with no refund", async () => {
    const id = await seated();
    const other = await steps.moveToNewBill(id);
    await card(id, "22.90", "2.00");
    await onAdvance.reopen(id);
    expect(await offered(id)).toEqual({ outstanding: "0.00", tipToUse: undefined });
    await steps.moveDish(other, id, 1);
    expect(await offered(id)).toEqual({ outstanding: "4.00", tipToUse: "2.00" });
  });

  it("offers nothing on a cancelled bill", async () => {
    const id = await seated();
    const paid = await card(id, "20.00", "2.00");
    await refundedInApp(paid, "1.00");
    const override = { personId: box.venue.adminId, pin: "1234" };
    ok(await cancelBillOnTill(box.venue, id, { override }));
    expect(await balance(id)).toMatchObject({
      cancelled: true,
      outstanding: "-19.00",
      tips: "2.00",
    });
    expect((await offered(id)).tipToUse).toBeUndefined();
  });

  it("offers nothing of a deposit's own tip", async () => {
    const id = await seated();
    const more = { method: "card", entry: "reader", tendered: undefined, ownReceipt: true };
    ok(await advances.cash(id, "10.00", { ...more, tip: "3.00", addedTip: "3.00" }));
    await refundedInApp(await card(id, "5.00", "2.00"), "1.00");
    expect(await balance(id)).toMatchObject({ tips: "5.00", tipToUse: "2.00" });
  });

  it("offers nothing of a card another box refunded", async () => {
    const id = await seated();
    await refundedInApp(await card(id, "26.90", "2.00"), "2.00");
    expect(await offered(id)).toEqual({ outstanding: "2.00", tipToUse: "2.00" });
    const next = await takeOverOnCopy(box);
    expect(await offered(id, next)).toEqual({ outstanding: "2.00", tipToUse: undefined });
  });

  it("offers nothing of a payment on the receipt the old box closed the bill with", async () => {
    const id = await seated();
    const paid = await card(id, "20.00", "2.00");
    await refundedInApp(paid, "1.00");
    const next = await takeOverOnCopy(box);
    await answerNotPaid(next, id);
    expect((await offered(id, next)).tipToUse).toBe("2.00");
    await card(id, "7.90");
    expect(await returnedTo(next, box)).toEqual([true]);
    expect((await offered(id, next)).tipToUse).toBeUndefined();
  });

  it("offers nothing of a card its provider shows returned in full", async () => {
    const id = await seated();
    const paid = await card(id, "10.00", "2.00");
    await refundedInApp(await card(id, "5.00", "1.00"), "1.00");
    expect((await offered(id)).tipToUse).toBe("3.00");
    box.venue.db.run(sql`insert into refunds (id, bill_payment_id, submission_id, fingerprint,
        applied_amount, reason, requested_by, authorized_by, source, device_id, node_id, method,
        provider, provider_payment_ref, state, created_at, failed_at, provider_status)
      select ${randomUUID()}, b.id, ${randomUUID()}, 'refused', 100, 'Extra', b.requested_by,
        b.requested_by, b.source, b.device_id, ${box.venue.cfg.nodeId}, 'card', p.provider,
        p.payment_ref, 'failed', b.received_at, b.received_at, 'completed'
      from bill_payments b join payments p on p.bill_payment_id = b.id where b.id = ${paid}`);
    expect((await offered(id)).tipToUse).toBe("1.00");
  });
});

interface Press {
  submissionId?: string;
  deviceId?: string;
  dashboard?: { personId: string; sessionId: string };
  sessionId?: string;
  admission?: ReturnType<typeof testTradingAdmission>;
  at?: AdvanceVenue;
}

/** Uses `amount` of the tip on a bill the person saw owe `outstanding`. */
async function press(billId: string, amount: string, outstanding: string, more: Press = {}) {
  const { venue } = more.at ?? box;
  const deviceId = more.deviceId ?? venue.deviceId;
  const signedIn = more.dashboard ?? (await counterFixtureOperator(venue.db, deviceId));
  const operator = { ...signedIn, ...(more.sessionId && { sessionId: more.sessionId }) };
  const cfg: ActingConfig = more.dashboard
    ? { ...venue.cfg, origin: jobOrigin("dashboard") }
    : { ...venue.cfg, origin: deviceOrigin(deviceId) };
  return inTx(venue, (tx) =>
    payWithTip(
      tx,
      { ...venue, admission: more.admission ?? testTradingAdmission() },
      cfg,
      billId,
      more.submissionId ?? randomUUID(),
      { amount: decimal(amount), outstanding: decimal(outstanding) },
      operator,
    ),
  );
}

/** What a bill says once its tip has paid all it owed. */
const PAID_OFF = { outstanding: "0.00", tips: "0.00" };

const refused = (asked: Promise<unknown>, code: string) =>
  expect(asked).rejects.toMatchObject({ code });

/** The refunds and payments stored for tips used on the bill, in cents. */
const stored = (billId: string) => ({
  refunds: box.venue.db.all(sql`select coalesce(r.bill_payment_id, t.bill_payment_id) as paymentId,
      r.applied_amount as applied, r.tip_amount as tip, r.kept_tip_amount as kept, r.method, r.state
    from refunds r left join tenders t on t.id = r.tender_id
    join bill_payments b on b.id = coalesce(r.bill_payment_id, t.bill_payment_id)
    where b.working_order_id = ${billId} and r.fingerprint like 'tip-used:%' order by r.rowid`),
  payments: box.venue.db.all(sql`select applied, tip, tendered, method, state,
      waiter_float_id as float from bill_payments
    where working_order_id = ${billId} and fingerprint like 'tip-used:%' order by rowid`),
});
const NOTHING = { refunds: [], payments: [] };
const refundOf = (paymentId: string, tip: number, kept = 0) => ({
  paymentId,
  applied: 0,
  tip,
  kept,
  method: "cash",
  state: "completed",
});
const paidBy = (applied: number) => ({
  applied,
  tip: 0,
  tendered: applied,
  method: "cash",
  state: "received",
  float: null,
});

/** Everything a payment or a refund can print, open, count or file. */
const outside = () =>
  box.venue.db.get<{ jobs: number; drawer: number }>(sql`select
    (select count(*) from print_jobs) as jobs,
    (select count(*) from drawer_entries) as drawer,
    (select count(*) from sales) as sales,
    (select count(*) from verifactu_records) as records,
    (select count(*) from invoice_deliveries) as deliveries`)!;

/** A closed bill of €26.90 whose card gave €2.00 back and still holds a €2.00 tip. */
async function closedOwing() {
  const id = await seated();
  const paid = await card(id, "26.90", "2.00");
  await refundedInApp(paid, "2.00");
  return { id, paid };
}

/** An open bill, €20.00 of its €26.90 paid by a card that then gave €1.00 back, its tip €2.00. */
async function openOwing() {
  const id = await seated();
  const paid = await card(id, "20.00", "2.00");
  await refundedInApp(paid, "1.00");
  return { id, paid };
}

/** Uses €2.00 of the bill's tip, then gives €1.00 of that back in notes; the ids of the rows. */
async function givenBackInNotes({ id, paid }: { id: string; paid: string }, outstanding: string) {
  const used = (await press(id, "2.00", outstanding)).payments.at(-1)!.id;
  ok(await settled.refund(id, used, "1.00"));
  const { payments } = await balance(id);
  const tip = payments.flatMap((row) => row.refunds).find((row) => row.forBill)!.id;
  const notes = payments.find((row) => row.id === used)!.refunds[0]!.id;
  return { id, paid, used, tip, notes };
}

/** A person signed in to the Dashboard who holds `permission` and no more. */
async function holding(permission: string) {
  const personId = await personHolding(box.venue.db, [permission]);
  const { token } = await inTx(box.venue, (tx) =>
    startManagementSession(tx, { method: "password", personId }),
  );
  return { personId, sessionId: token };
}

/** Opens a correction of €1.00 on the closed bill's own receipt. */
async function correctionOn(billId: string) {
  const { venue } = box;
  const sale = await advances.restId(billId);
  const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
  const ask = {
    submissionId: randomUUID(),
    gross: "1.00",
    reasonId: reason!.id,
    expectedSplit: await previewedSplit(venue, sale, { gross: "1.00" }),
    override: { personId: venue.adminId, pin: "1234" },
  };
  await openedCorrection(venue, sale, ask, venue.cookie);
}

describe("paying with the tip", () => {
  it("writes the refund and the payment together, and no drawer job, receipt or filed record", async () => {
    const { id, paid } = await closedOwing();
    const before = outside();
    expect(await press(id, "2.00", "2.00")).toMatchObject({
      status: "settled",
      total: "26.90",
      outstanding: "0.00",
      overpaid: "0.00",
      tips: "0.00",
    });
    expect(stored(id)).toEqual({ refunds: [refundOf(paid, 200)], payments: [paidBy(200)] });
    expect(outside()).toEqual(before);
    expect(
      box.venue.db.all(sql`select data from activity_log
        where kind = 'bill.tip_used' and subject_id = ${id}`),
    ).toEqual([
      {
        data: JSON.stringify({
          amount: "2.00",
          payments: [{ billPaymentId: paid, amount: "2.00" }],
        }),
      },
    ]);
    // The same till's cash does reach the drawer.
    ok(await advances.cash(await seated(), "2.00"));
    expect(outside().jobs).toBeGreaterThan(before.jobs);
    expect(outside().drawer).toBeGreaterThan(before.drawer);
  });

  it("writes neither when the payment cannot be stored", async () => {
    const { id, paid } = await closedOwing();
    const { db } = box.venue;
    db.run(sql`create trigger no_tip_payment before insert on bill_payments
      when new.fingerprint like 'tip-used:%' begin select raise(abort, 'not stored'); end`);
    try {
      await expect(press(id, "2.00", "2.00")).rejects.toThrow();
    } finally {
      db.run(sql`drop trigger no_tip_payment`);
    }
    expect(stored(id)).toEqual(NOTHING);
    await press(id, "2.00", "2.00");
    expect(stored(id)).toEqual({ refunds: [refundOf(paid, 200)], payments: [paidBy(200)] });
  });

  it("on a closed bill, answers the same request again without writing", async () => {
    const { id } = await closedOwing();
    const submissionId = randomUUID();
    await press(id, "2.00", "2.00", { submissionId });
    const once = stored(id);
    expect(await press(id, "2.00", "2.00", { submissionId })).toMatchObject(PAID_OFF);
    expect(stored(id)).toEqual(once);
  });

  it("refuses a request id already used for another amount or an ordinary payment", async () => {
    const { id } = await openOwing();
    const submissionId = randomUUID();
    await press(id, "1.00", "7.90", { submissionId });
    await refused(press(id, "0.50", "6.90", { submissionId }), "submission.id_reused");
    const ordinary = randomUUID();
    ok(await advances.cash(id, "1.00", { submissionId: ordinary }));
    await refused(press(id, "1.00", "5.90", { submissionId: ordinary }), "submission.id_reused");
  });

  it("on a closed bill, tells the second device the bill has changed", async () => {
    const id = await seated();
    await refundedInApp(await card(id, "26.90", "4.00"), "4.00");
    await press(id, "2.00", "4.00");
    const once = stored(id);
    const deviceId = box.venue.device2Id;
    const second = (outstanding: string) => press(id, "2.00", outstanding, { deviceId });
    const changed = { code: "bill.changed", params: { workingOrderId: id } };
    await expect(second("4.00")).rejects.toMatchObject(changed);
    expect(stored(id)).toEqual(once);
    expect(await second("2.00")).toMatchObject(PAID_OFF);
    await expect(second("2.00")).rejects.toMatchObject(changed);
  });

  it("refuses more than the debt, and more than the tip", async () => {
    const { id: debt } = await closedOwing();
    const { id: tip } = await openOwing();
    await refused(press(debt, "2.01", "2.00"), "bill.changed");
    await refused(press(tip, "2.01", "7.90"), "bill.changed");
    for (const amount of ["0.00", "-1.00"])
      await expect(press(tip, amount, "7.90")).rejects.toMatchObject({
        code: "management.request_invalid",
        params: { field: "amount" },
      });
    expect([stored(debt), stored(tip)]).toEqual([NOTHING, NOTHING]);
  });

  it("takes less than offered, and the rest later", async () => {
    const { id, paid } = await closedOwing();
    expect(await balance(id)).not.toHaveProperty("tipsUsed");
    expect(await press(id, "0.75", "2.00")).toMatchObject({
      outstanding: "1.25",
      tips: "1.25",
      tipToUse: "1.25",
    });
    expect(await press(id, "1.25", "1.25")).toMatchObject(PAID_OFF);
    expect(stored(id)).toEqual({
      refunds: [refundOf(paid, 75), refundOf(paid, 125)],
      payments: [paidBy(75), paidBy(125)],
    });
  });

  it("uses the refunded payment's tip first, then the oldest", async () => {
    const id = await seated();
    const oldest = await card(id, "5.00", "2.00");
    const middle = await card(id, "5.00", "2.00");
    const refunded = await card(id, "16.90", "2.00");
    await refundedInApp(refunded, "5.00");
    const submissionId = randomUUID();
    await press(id, "5.00", "5.00", { submissionId });
    expect(stored(id)).toEqual({
      refunds: [refundOf(refunded, 200), refundOf(oldest, 200), refundOf(middle, 100)],
      payments: [paidBy(500)],
    });
    expect(await press(id, "5.00", "5.00", { submissionId })).toMatchObject({ tips: "1.00" });
  });

  it("refuses while a card refund or a card payment is under way", async () => {
    const { id, paid } = await closedOwing();
    const lost: RefundAnswer = { kind: "uncertain", reason: "timeout" };
    box.venue.card.scriptNextRefund({ made: false, answer: lost });
    ok(await settled.refund(id, paid, "1.00"));
    await refused(press(id, "2.00", "2.00"), "bill.refund_in_progress");
    const { id: open } = await openOwing();
    await strandedPending(box.venue, open, 100);
    await refused(press(open, "2.00", "6.90"), "order.payment_in_flight");
    expect([stored(id), stored(open)]).toEqual([NOTHING, NOTHING]);
    const offers = [await offered(id), await offered(open)];
    expect(offers.map(({ tipToUse }) => tipToUse)).toEqual([undefined, undefined]);
  });

  it("neither offers nor takes it while an invoice correction is open", async () => {
    const { id } = await closedOwing();
    await correctionOn(id);
    await refused(press(id, "2.00", "2.00"), "invoice_correction.already_open");
    expect((await offered(id)).tipToUse).toBeUndefined();
  });

  it("uses a tip that came from Keep as tip, with the one the guest gave", async () => {
    const id = await seated();
    const paid = await card(id, "20.00", "1.00");
    await steps.moveToNewBill(id, 2);
    await steps.moveToNewBill(id, 3);
    expect(await balance(id)).toMatchObject({ outstanding: "-1.10" });
    await closeBillOnNextDay(box.venue, id);
    const keep = `/api/working-orders/${id}/overpaid/keep-as-tip`;
    ok(await post(keep, { submissionId: randomUUID(), overpaid: "1.10" }));
    await refundedInApp(paid, "2.00");
    expect(await offered(id)).toEqual({ outstanding: "2.00", tipToUse: "2.00" });
    await press(id, "0.50", "2.00");
    expect(await press(id, "1.50", "1.50")).toMatchObject({ outstanding: "0.00", tips: "0.10" });
    expect(stored(id)).toEqual({
      refunds: [refundOf(paid, 50, 50), refundOf(paid, 60, 60), refundOf(paid, 90)],
      payments: [paidBy(50), paidBy(150)],
    });
  });

  it.each(["open", "printed", "reopened"])(
    "closes the %s bill on the final till payment",
    async (kind) => {
      const id = await seated();
      if (kind === "printed") await onAdvance.print(id);
      const paid = await card(id, "20.00", "6.90");
      if (kind === "reopened") {
        await card(id, "6.90");
        await onAdvance.reopen(id);
        await refundedInApp(paid, "6.90");
      } else {
        await refundedInApp(paid, "1.00");
        ok(await advances.cash(id, "1.00"));
      }
      const { status } = await balance(id);
      const before = outside();
      const { json } = ok(await ask("till", id, "6.90", "6.90"));
      expect(json).toMatchObject({
        outcome: "received",
        balance: { status: "settled", ...PAID_OFF },
      });
      expect(status).toBe(kind === "printed" ? "placed" : "open");
      expect(outside().drawer).toBe(before.drawer);
    },
  );

  it("lets the Dashboard use it on a closed bill only, with the right to take payments", async () => {
    const dashboard = await holding("payment.take");
    const { id: open } = await openOwing();
    await refused(press(open, "2.00", "7.90", { dashboard }), "working_order.not_settled");
    const shown = (id: string) =>
      inTx(box.venue, (tx) => readBillBalance(tx, id, { now: new Date(), dashboard: true }));
    expect((await shown(open)).tipToUse).toBeUndefined();
    const { id } = await closedOwing();
    expect((await shown(id)).tipToUse).toBe("2.00");
    const refunder = await holding("sale.refund");
    await refused(
      press(id, "2.00", "2.00", { dashboard: refunder }),
      "authorization.not_permitted",
    );
    expect(await press(id, "2.00", "2.00", { dashboard })).toMatchObject({ outstanding: "0.00" });
  });

  it("lets a deposit's refund be declined after the Dashboard used the tip", async () => {
    const id = await seated();
    const deposit = await advances.cardDeposit(id, "10.00", "reader");
    await refundedInApp(await card(id, "16.90", "2.00"), "2.00");
    await press(id, "2.00", "2.00", { dashboard: await holding("payment.take") });
    await onAdvance.reopen(id);
    await onAdvance.discount(id, "House paella", "5.00");
    box.venue.card.scriptNextRefund({ made: "failed", answer: "made" });
    const { json } = ok(await onAdvance.refundAdvance(id, deposit, "5.00"));
    expect(json.refund).toMatchObject({ state: "failed" });
    expect(await advances.correctionsOf(deposit)).toMatchObject([{ state: "discarded" }]);
    expect(await balance(id)).toMatchObject({ overpaid: "5.00", tips: "0.00" });
  });

  it("refuses a person no longer signed in on the till", async () => {
    const { id } = await closedOwing();
    await refused(press(id, "2.00", "2.00", { sessionId: randomUUID() }), "session.required");
    expect(stored(id)).toEqual(NOTHING);
  });

  it("refuses while the box may not trade or its time waits to be confirmed", async () => {
    const { id } = await closedOwing();
    const admission = testTradingAdmission();
    admission.requireRestart();
    await refused(press(id, "2.00", "2.00", { admission }), "venue.time_zone_not_ready");
    const unconfirmed = vi
      .spyOn(box.venue.backend, "refuseUntilRecordable")
      .mockRejectedValueOnce(new AppError("clock.unconfirmed", {}));
    try {
      await refused(press(id, "2.00", "2.00"), "clock.unconfirmed");
    } finally {
      unconfirmed.mockRestore();
    }
    expect(stored(id)).toEqual(NOTHING);
    const submissionId = randomUUID();
    await press(id, "2.00", "2.00", { submissionId });
    await refused(
      press(id, "2.00", "2.00", { submissionId, admission }),
      "venue.time_zone_not_ready",
    );
  });

  it("refuses a bill copied from another box until staff answer for it", async () => {
    const { id } = await openOwing();
    const at = await takeOverOnCopy(box);
    await refused(press(id, "2.00", "7.90", { at }), "copied_bill.unanswered");
    expect((await offered(id, at)).tipToUse).toBeUndefined();
  });
});

/** Who asks: a person on the till or the Dashboard, holding `permission` and no more. */
type From = "till" | "Dashboard";
async function signedIn(from: From, permission = "payment.take"): Promise<string> {
  const { cookie, db, deviceId } = box.venue;
  if (from === "Dashboard") return (await sessionHolding(db, [permission])).cookie;
  const personId = await personHolding(db, [permission], { pinHash: fixturePinHash("5555") });
  const asked = { deviceId, personId, pin: "5555" };
  const { token } = await inTx(box.venue, (tx) => loginWithPin(tx, asked));
  return cookie.replace(/=[^;]+/, `=${token}`);
}

const admission = testTradingAdmission();
/** Asks to use a tip as the screens do, for `amount` of the `outstanding` they showed. */
async function ask(
  from: From,
  billId: string,
  amount: unknown,
  outstanding: unknown,
  more: { cookie?: string; submissionId?: unknown; at?: AdvanceVenue } = {},
) {
  const { venue } = more.at ?? box;
  const { db, backend, cfg, clock } = venue;
  const { submissionId = randomUUID() } = more;
  const body = { submissionId, amount, outstanding };
  const cookie = more.cookie ?? (await signedIn(from));
  if (from === "till") {
    const expectedEdit = await inTx(venue, (tx) => readBillEditState(tx, billId));
    return send(venue.app, cookie, "POST", `/api/working-orders/${billId}/use-tip`, {
      ...body,
      expectedEdit,
      shownInvoice: null,
    });
  }
  const app = new Hono();
  const invoiceEmailAvailable = async () => false;
  const refundProviderFor = (name: string) => venue.pool.get(name);
  const money = { admission, clock, invoiceEmailAvailable, refundProviderFor };
  const deps = { db, backend, cfg, tradingContext: cfg, money, invoiceEmailAvailable };
  mountOrdersApi(app, deps, () => {});
  return send(app, cookie, "POST", `/management-api/orders/${billId}/use-tip`, body);
}

const refusal = (status: number, code: string, params?: Record<string, unknown>) => ({
  status,
  json: { code, ...(params && { params }) },
});

describe.each<From>(["till", "Dashboard"])("the request that uses a tip, from the %s", (from) => {
  it("returns the remaining tip in the till balance only", async () => {
    const { id } = await closedOwing();
    const { json } = ok(await ask(from, id, "1.00", "2.00"));
    if (from === "till")
      expect(json.balance).toMatchObject({ tipAvailable: "1.00", tipToUse: "1.00" });
    else {
      expect(json.tipToUse).toBe("1.00");
      expect(json).not.toHaveProperty("tipAvailable");
    }
  });

  it("needs no refund right of a person who may take payments, and answers a resend", async () => {
    const { id } = await closedOwing();
    const more = { cookie: await signedIn(from), submissionId: randomUUID() };
    const paid = { workingOrderId: id, ...PAID_OFF };
    const answer = {
      status: 200,
      json:
        from === "till" ? { outcome: "received", balance: paid, invoice: expect.anything() } : paid,
    };
    expect(await ask(from, id, "2.00", "2.00", more)).toMatchObject(answer);
    const once = stored(id);
    expect(once.payments).toEqual([paidBy(200)]);
    expect((await balance(id)).tipsUsed).toMatchObject([{ id: more.submissionId, amount: "2.00" }]);
    expect(await ask(from, id, "2.00", "2.00", more)).toMatchObject(answer);
    expect(stored(id)).toEqual(once);
    expect(await ask(from, id, "1.00", "2.00", more)).toMatchObject(
      refusal(409, "submission.id_reused"),
    );
  });

  it("refuses a request that is not whole", async () => {
    const { id } = await closedOwing();
    const invalid = (field: string) => refusal(400, "management.request_invalid", { field });
    for (const amount of [undefined, "0.00", "-1.00", "two", 2])
      expect(await ask(from, id, amount, "2.00")).toMatchObject(invalid("amount"));
    for (const outstanding of [undefined, "two"])
      expect(await ask(from, id, "2.00", outstanding)).toMatchObject(invalid("outstanding"));
    expect(await ask(from, id, "2.00", "2.00", { submissionId: "" })).toMatchObject(
      invalid("submissionId"),
    );
    expect(stored(id)).toEqual(NOTHING);
  });

  it("refuses a bill that changed, owes nothing or is not there", async () => {
    const { id } = await closedOwing();
    const changed = refusal(409, "bill.changed", { workingOrderId: id });
    expect(await ask(from, id, "1.00", "1.00")).toMatchObject(changed);
    expect(await ask(from, id, "2.01", "2.00")).toMatchObject(changed);
    ok(await ask(from, id, "2.00", "2.00"));
    expect(await ask(from, id, "2.00", "0.00")).toMatchObject(
      refusal(409, "working_order.not_open"),
    );
    expect(await ask(from, randomUUID(), "2.00", "2.00")).toMatchObject(
      refusal(404, "working_order.not_found"),
    );
  });

  it("refuses while a card refund is under way or an invoice correction is open", async () => {
    const { id, paid } = await closedOwing();
    box.venue.card.scriptNextRefund({
      made: false,
      answer: { kind: "uncertain", reason: "timeout" },
    });
    ok(await settled.refund(id, paid, "1.00"));
    expect(await ask(from, id, "2.00", "2.00")).toMatchObject(
      refusal(409, "bill.refund_in_progress"),
    );
    const { id: correcting } = await closedOwing();
    await correctionOn(correcting);
    expect(await ask(from, correcting, "2.00", "2.00")).toMatchObject(
      refusal(409, "invoice_correction.already_open"),
    );
  });

  /** A closed bill owing €2.00, a €1.00 tip refund of its card unanswered and marked as failed. */
  async function markedFailed(made: "completed" | false) {
    const { id, paid } = await closedOwing();
    const { venue } = box;
    const answer = { kind: "uncertain", reason: "timeout" } as const;
    venue.card.scriptNextRefund({ made, answer });
    const { json } = ok(await settled.refund(id, paid, "0.00", { tip: "1.00" }));
    const refund = json.refund as { id: string; state: string };
    expect(refund.state).toBe("pending");
    await attestTenderRefund(
      { ...venue, admission, refundProviderFor: async () => venue.card },
      refund.id,
      "failed",
      { attestedBy: venue.adminId, note: "Not listed" },
    );
    expect(await offered(id)).toEqual({ outstanding: "2.00", tipToUse: "2.00" });
    return id;
  }

  it("asks the card company about a tip refund marked failed, and refuses once it went through", async () => {
    const id = await markedFailed("completed");
    expect(await ask(from, id, "2.00", "2.00")).toMatchObject(
      refusal(409, "bill.refund_confirmed", { provider: "fake", money: "1.00" }),
    );
    expect(stored(id)).toEqual(NOTHING);
    ok(await ask(from, id, "1.00", "2.00"));
  });

  it("answers a resend without asking the card company again", async () => {
    const id = await markedFailed(false);
    const more = { submissionId: randomUUID() };
    ok(await ask(from, id, "2.00", "2.00", more));
    const once = stored(id);
    box.venue.card.scriptLookups({
      kind: "match",
      outcome: "completed",
      providerRefundRef: randomUUID(),
      providerStatus: "completed",
    });
    try {
      ok(await ask(from, id, "2.00", "2.00", more));
    } finally {
      box.venue.card.scriptLookups(null);
    }
    expect(stored(id)).toEqual(once);
  });

  it("refuses while the time waits to be confirmed", async () => {
    const { id } = await closedOwing();
    const unconfirmed = vi
      .spyOn(box.venue.backend, "refuseUntilRecordable")
      .mockRejectedValueOnce(new AppError("clock.unconfirmed", {}));
    try {
      expect(await ask(from, id, "2.00", "2.00")).toMatchObject(refusal(409, "clock.unconfirmed"));
    } finally {
      unconfirmed.mockRestore();
    }
  });

  it("refuses a person who may refund but not take payments, before asking the card company", async () => {
    const id = await markedFailed("completed");
    const { lookupCalls } = box.venue.card;
    lookupCalls.length = 0;
    const cookie = await signedIn(from, "sale.refund");
    expect(await ask(from, id, "2.00", "2.00", { cookie })).toMatchObject(
      refusal(403, "authorization.not_permitted", { permission: "payment.take" }),
    );
    expect(lookupCalls).toEqual([]);
    expect(await offered(id)).toEqual({ outstanding: "2.00", tipToUse: "2.00" });
  });
});

describe("the request that uses a tip on an open bill", () => {
  it("leaves a tip untouched while a table has an unsent draft", async () => {
    const { id } = await openOwing();
    const { venue } = box;
    await inTx(venue, (tx) =>
      saveDraftForTest(tx, steps.partyOf(id), venue.operatorId, {
        billId: id,
        draftId: null,
        revision: 0,
        lines: [
          {
            menuItemId: venue.offerFor(TORTE),
            quantity: "1",
            options: [],
            extras: [],
            note: null,
            courseId: null,
            makeAt: null,
          },
        ],
      }),
    );
    expect(await ask("till", id, "2.00", "7.90", { cookie: venue.cookie })).toMatchObject(
      refusal(409, "bill.unsent_dishes"),
    );
    expect(stored(id)).toEqual(NOTHING);
  });

  it("checks the edit and the chosen customer before issuing a full invoice", async () => {
    const id = await seated();
    const { app, cookie, db } = box.venue;
    const edit = () => inTx(box.venue, (tx) => readBillEditState(tx, id));
    const { revision } = db.get<{ revision: number }>(
      sql`select revision from working_orders where id=${id}`,
    )!;
    ok(
      await send(app, cookie, "PUT", `/api/working-orders/${id}/invoice-choice`, {
        revision,
        expectedEdit: await edit(),
        invoiceType: "F1",
        recipient: ACME,
        delivery: { medium: "receipt" },
      }),
    );
    await card(id, "21.90", "5.00");
    const expectedEdit = await edit();
    const body = {
      submissionId: randomUUID(),
      amount: "5.00",
      outstanding: "5.00",
      expectedEdit,
      shownInvoice: ACME,
      receiptLanguage: "es",
      noReceiptRequest: true,
    };
    const pay = (change: object) =>
      post(`/api/working-orders/${id}/use-tip`, { ...body, ...change });
    expect((await pay({ shownInvoice: null })).json).toMatchObject({
      code: "invoice.choice_changed",
    });
    expect(
      (
        await pay({
          expectedEdit: { ...expectedEdit, editorVersion: expectedEdit.editorVersion + 1 },
        })
      ).json,
    ).toMatchObject({ code: "draft.out_of_date" });
    expect(stored(id)).toEqual(NOTHING);
    expect(ok(await pay({})).json).toMatchObject({
      balance: { status: "settled" },
      invoice: expect.anything(),
    });
    expect(
      db.get(sql`select counterparty_tax_id as taxId from sales where working_order_id=${id}`),
    ).toEqual({ taxId: ACME.taxId });
  });

  it("is taken from the till and refused from the Dashboard", async () => {
    const { id } = await openOwing();
    expect(await ask("Dashboard", id, "2.00", "7.90")).toMatchObject(
      refusal(409, "working_order.not_settled"),
    );
    const submissionId = randomUUID();
    const { json } = ok(await ask("till", id, "2.00", "7.90", { submissionId }));
    expect(json).toMatchObject({
      outcome: "received",
      balance: { status: "open", outstanding: "5.90", tips: "0.00" },
    });
    expect(await ask("Dashboard", id, "2.00", "7.90", { submissionId })).toMatchObject(
      refusal(409, "working_order.not_settled"),
    );
  });

  it("is refused while a card payment is under way, or once the bill is cancelled", async () => {
    const { id } = await openOwing();
    await strandedPending(box.venue, id, 100);
    expect(await ask("till", id, "2.00", "6.90")).toMatchObject(
      refusal(409, "order.payment_in_flight"),
    );
    const cancelled = await seated();
    await refundedInApp(await card(cancelled, "5.00", "2.00"), "5.00");
    const override = { personId: box.venue.adminId, pin: "1234" };
    ok(await cancelBillOnTill(box.venue, cancelled, { override }));
    expect(await ask("till", cancelled, "2.00", "0.00")).toMatchObject(
      refusal(409, "bill.nothing_outstanding"),
    );
  });

  it("is refused on a bill copied from another box until staff answer for it", async () => {
    const { id } = await openOwing();
    const cookie = await signedIn("till");
    const at = await takeOverOnCopy(box);
    expect(await ask("till", id, "2.00", "7.90", { cookie, at })).toMatchObject(
      refusal(409, "copied_bill.unanswered"),
    );
  });
});

describe("a bill whose tip was used", () => {
  /** A closed bill of three cards, €6.00 of the last given back and paid by all three tips. */
  async function threeTipsUsed() {
    const id = await seated();
    const cards = [
      await card(id, "5.00", "2.00"),
      await card(id, "5.00", "2.00"),
      await card(id, "16.90", "2.00"),
    ];
    await refundedInApp(cards[2]!, "6.00");
    const submissionId = `register:order_${"%".repeat(185)}`;
    await press(id, "6.00", "6.00", { submissionId });
    return { id, cards, submissionId };
  }

  it("shows one press as one row, and marks its payment and refunds", async () => {
    const { id, submissionId } = await threeTipsUsed();
    const bill = await balance(id);
    const [used] = bill.payments.filter((payment) => payment.fromTip);
    const by = bill.tipsUsed![0]!.by;
    expect(bill.tipsUsed).toEqual([
      { id: submissionId, at: used!.receivedAt, by: used!.by, amount: "6.00" },
    ]);
    expect(by).toBeTruthy();
    expect(used).not.toHaveProperty("uncountedCash");
    expect(bill.payments.map((payment) => payment.fromTip)).toEqual([
      undefined,
      undefined,
      undefined,
      true,
    ]);
    expect(
      bill.payments.map(({ refunds }) => refunds.map((refund) => refund.forBill ?? false)),
    ).toEqual([[true], [true], [false, true], []]);

    // Money really given back from that payment is an ordinary refund, and the bill owes it.
    ok(await settled.refund(id, used!.id, "1.00"));
    const after = await balance(id);
    expect(after).toMatchObject({ outstanding: "1.00", tipsUsed: bill.tipsUsed });
    const [back] = after.payments.at(-1)!.refunds;
    expect(back).toMatchObject({ appliedAmount: "1.00" });
    expect(back).not.toHaveProperty("forBill");
  });

  it("refunds a later €2.00 to the card", async () => {
    const { id, paid } = await closedOwing();
    await press(id, "2.00", "2.00");
    await onAdvance.reopen(id);
    await onAdvance.discount(id, "House paella", "2.00");
    const { overpaid, refundDestinations } = await balance(id);
    expect(overpaid).toBe("2.00");
    expect(refundDestinations!.overpaid).toContainEqual(
      expect.objectContaining({ method: "card", paymentId: paid, maximum: "2.00" }),
    );
  });

  it("refunds a later €4.00 to the €3.00 left on the card first", async () => {
    const id = await advances.seated(["Snack", "2"]);
    const paid = await card(id, "8.00", "5.00");
    await refundedInApp(paid, "5.00");
    const used = (await press(id, "5.00", "5.00")).payments.at(-1)!.id;
    await onAdvance.reopen(id);
    await onAdvance.discount(id, "Snack", "4.00");
    const [cash, toCard] = (await balance(id)).refundDestinations!.overpaid;
    expect(toCard).toMatchObject({ method: "card", paymentId: paid, maximum: "3.00" });
    expect(cash!.shares).toContainEqual({ paymentId: used, amount: "1.00" });
  });

  it("requires refund permission for cash back from a tip used after the bill closed", async () => {
    const { id } = await closedOwing();
    await press(id, "2.00", "2.00");
    const sale = await advances.restId(id);
    const preview = await advances.previewGiveBack(sale, {
      purpose: "goodwill",
      amount: "1.00",
      way: "cash",
    });
    expect(preview.json.needs).toEqual(["sale.refund", "sale.rectify"]);
  });

  it("needs the right to refund before it is paid out in cash, as the card's tip does", async () => {
    const { id } = await openOwing();
    const withoutPin = true;
    const needsRefund = {
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    };
    const used = (await press(id, "2.00", "7.90")).payments.at(-1)!;
    expect(used.refundNeeds).toEqual({ inCash: "sale.refund" });
    expect(await settled.refund(id, used.id, "1.00", { withoutPin })).toMatchObject(needsRefund);
    ok(await advances.cash(id, "5.90"));
    const sale = await advances.restId(id);
    const tenders = await inTx(box.venue, (tx) => readRefundableTenders(tx, sale));
    const [cash, tip] = tenders.filter(({ method }) => method === "cash");
    const needs = async (amount: string) =>
      (await advances.previewGiveBack(sale, { purpose: "goodwill", amount })).json.needs;
    const { venue } = box;
    const { deviceId } = venue;
    const personId = await personHolding(venue.db, ["payment.take"]);
    const sessionId = await openTillSession(venue.db, { deviceId, personId });
    const attempts = { throttle: createPinThrottle(), slot: "counter" };
    const mayRefund = ({ tenderId }: { tenderId: string }) =>
      withTenderRefundAuthorization(
        venue.db,
        venue.clock,
        { ...venue.cfg, origin: deviceOrigin(deviceId) },
        sale,
        {
          submissionId: randomUUID(),
          tenderId,
          appliedAmount: decimal("1.00"),
          tipAmount: decimal("0.00"),
          reason: "Extra",
        },
        { personId, sessionId, attempts },
        (_tx, authorize) => authorize(),
      );
    // Money a guest paid in cash today needs no more than the right to take payments.
    const paid = (await balance(id)).payments.at(-1)!;
    expect(paid.refundNeeds).toEqual({ inCash: "payment.take" });
    expect(await needs("5.90")).toEqual(["sale.rectify"]);
    expect(await needs("6.00")).toEqual(["sale.refund", "sale.rectify"]);
    await expect(mayRefund(tip!)).rejects.toMatchObject(needsRefund.json);
    expect(await mayRefund(cash!)).toMatchObject({ viaOverride: false });
  });

  it("refunds what no one payment holds to the cards before the tip used", async () => {
    const { id, cards } = await threeTipsUsed();
    await onAdvance.reopen(id);
    await onAdvance.discount(id, "House paella", "14.00");
    const { refundDestinations } = await balance(id);
    const toCards = refundDestinations!.overpaid.filter(({ method }) => method === "card");
    expect(toCards.map(({ maximum }) => maximum).sort()).toEqual(["10.90", "3.10"]);
    expect(cards).toEqual(expect.arrayContaining(toCards.map(({ paymentId }) => paymentId)));
  });

  it("corrects an invoice by €2.00 to the card", async () => {
    const id = await seated();
    await refundedInApp(await card(id, "5.00", "2.00"), "5.00");
    await press(id, "2.00", "26.90");
    const last = await card(id, "24.90");
    const sale = box.venue.db.get<{ id: string }>(
      sql`select id from sales where working_order_id = ${id}`,
    )!.id;
    const left = await inTx(box.venue, (tx) => readRefundableTenders(tx, sale));
    expect(left.map(({ method, appliedRemaining }) => [method, appliedRemaining])).toEqual([
      ["card", "24.90"],
      ["cash", "2.00"],
    ]);
    ok(await advances.giveBack(sale, "2.00", left[0]!.tenderId));
    const { payments } = await balance(id);
    expect(payments.find((payment) => payment.id === last)!.refunds).toMatchObject([
      { appliedAmount: "2.00", state: "completed" },
    ]);
    expect(payments.find((payment) => payment.fromTip)!.refunds).toEqual([]);
    expect(await advances.correctionsOf(sale)).toHaveLength(1);
  });
});

type Method = { method: string; last4: string | null };
/** How Find a bill says the bill was paid. */
async function methodsOf(billId: string, more = "", field: "method" | "last4" = "method") {
  const { app, cookie } = box.venue;
  const { json } = ok(await send(app, cookie, "GET", `/api/transactions?preset=any${more}`));
  const rows = json.rows as { workingOrderId: string; type: string; methods: Method[] }[];
  const own = rows.find((row) => row.workingOrderId === billId && row.type !== "refund")!;
  return own.methods.map((method) => method[field]);
}
type Line = [method: string, amount: string, tip: string, refunds: string[][]];
/** What the bill's receipt lists as paid, and what it says is owed. */
async function printed(billId: string, at = box) {
  const [sale] = box.venue.db.all<{ id: string }>(
    sql`select id from sales where working_order_id = ${billId}`,
  );
  const { payments, owed } = await inTx(at.venue, (tx) =>
    readTransactionReceipt(at.venue.backend, tx, at.venue.cfg, sale!.id),
  );
  return { payments: listed(payments), owed };
}
const listed = (payments: BillTenderLine[] | undefined) =>
  payments!.map(({ method, amount, tip, refunds }): Line => {
    const back = refunds.map((refund) => [refund.method, refund.amount, refund.tip]);
    return [method, amount, tip, back];
  });

describe("where a used tip is shown", () => {
  it("prints card €26.90 and no cash, and card €24.90 after €2.00 in notes is given back", async () => {
    const { id } = await closedOwing();
    const used = (await press(id, "2.00", "2.00")).payments.at(-1)!;
    const inApp = ["card", "2.00", "0.00"];
    expect(await printed(id)).toEqual({ payments: [["card", "26.90", "0.00", [inApp]]] });
    ok(await settled.refund(id, used.id, "2.00"));
    const notes = ["cash", "2.00", "0.00"];
    expect(await printed(id)).toEqual({
      payments: [["card", "24.90", "0.00", [inApp, notes]]],
      owed: "2.00",
    });
  });

  it("prints it on its cards when the bill closes, and again", async () => {
    const { id } = await openOwing();
    await card(id, "5.90");
    const closed = ok(await ask("till", id, "2.00", "2.00"));
    const invoice = closed.json.invoice as { payments: BillTenderLine[] };
    const payments = [
      ["card", "21.00", "0.00", [["card", "1.00", "0.00"]]],
      ["card", "5.90", "0.00", []],
    ];
    expect(listed(invoice.payments)).toEqual(payments);
    expect(await printed(id)).toEqual({ payments });
  });

  it("prints it once on the receipt of a bill reopened and closed again", async () => {
    const { id, paid } = await closedOwing();
    await press(id, "2.00", "2.00");
    await onAdvance.reopen(id);
    await onAdvance.discount(id, "House paella", "1.00");
    ok(await settled.refund(id, paid, "1.00", { overpaid: true }));
    const closed = ok(await pressClose(box.venue, box.venue.cookie, id));
    const backs = [
      ["card", "2.00", "0.00"],
      ["card", "1.00", "0.00"],
    ];
    const payments = [["card", "25.90", "0.00", backs]];
    expect(listed((closed.json.invoice as { payments: BillTenderLine[] }).payments)).toEqual(
      payments,
    );
    expect(await printed(id)).toEqual({ payments });
  });

  it("prints it on a card that holds nothing else", async () => {
    const id = await seated();
    await refundedInApp(await card(id, "5.00", "2.00"), "5.00");
    await press(id, "2.00", "26.90");
    const answer = ok(await cardAnswer(id, "24.90"));
    const { payments } = answer.json.invoice as { payments: BillTenderLine[] };
    const lines = [
      ["card", "24.90", "0.00", []],
      ["card", "2.00", "0.00", [["card", "5.00", "0.00"]]],
    ];
    expect(listed(payments)).toEqual(lines);
    expect((await printed(id)).payments).toEqual(expect.arrayContaining(lines));
  });

  it("shows the guest tip 0.00 and neither row", async () => {
    const { id } = await closedOwing();
    const used = (await press(id, "2.00", "2.00")).payments.at(-1)!;
    const seen = async (viewer: Parameters<typeof guestHistory>[2]) => {
      const bill = await balance(id);
      const { history } = await inTx(box.venue, (tx) => guestHistory(tx, bill, viewer));
      return {
        tips: history.tips,
        payments: history.payments.map(({ applied, tip, refunds }) => [
          applied,
          tip,
          refunds.map((refund) => [refund.method ?? "card", refund.appliedAmount]),
        ]),
      };
    };
    for (const viewer of [{}, "collection"] as const)
      expect(await seen(viewer)).toEqual({
        tips: "0.00",
        payments: [["28.90", "0.00", [["card", "2.00"]]]],
      });
    ok(await settled.refund(id, used.id, "2.00"));
    const back = [
      ["card", "2.00"],
      ["cash", "2.00"],
    ];
    expect((await seen({})).payments).toEqual([["28.90", "0.00", back]]);
  });

  it("counts it neither as paid nor as given back in cash on the online order's page", async () => {
    const { id } = await closedOwing();
    const used = (await press(id, "2.00", "2.00")).payments.at(-1)!.id;
    const at = new Date().toISOString();
    const times = { wantedAt: at, countedAt: at, prepareAt: at, cancelledAt: at };
    const guest = { name: "Guest", email: "guest@example.test", language: "en" };
    await box.venue.db.insert(collectionSchedule).values({ orderId: id, ...times, ...guest });
    const view = () =>
      inTx(box.venue, (tx) =>
        collectionOrderView(tx, id, { now: new Date(), payment: null, language: undefined }),
      );
    expect(await view()).toMatchObject({ paid: "26.90", refundedCash: null });
    ok(await settled.refund(id, used, "1.00"));
    expect(await view()).toMatchObject({ paid: "26.90", refundedCash: "1.00" });
  });

  it("leaves it out of the refunds in Transactions, but not money given back from it", async () => {
    const { id } = await closedOwing();
    const used = (await press(id, "2.00", "2.00")).payments.at(-1)!;
    const sale = await advances.restId(id);
    const refunds = async () => {
      const { json } = await send(
        box.venue.app,
        box.venue.cookie,
        "GET",
        "/api/transactions?preset=any",
      );
      return (json.rows as { saleId: string; type: string; amount: string; methods: Method[] }[])
        .filter((row) => row.saleId === sale && row.type === "refund")
        .map(({ amount, methods }) => [methods[0]!.method, amount]);
    };
    expect(await refunds()).toEqual([["card", "-2.00"]]);
    ok(await settled.refund(id, used.id, "1.00"));
    expect(await refunds()).toEqual([
      ["cash", "-1.00"],
      ["card", "-2.00"],
    ]);
  });

  it("spreads held money across the cards that supplied the tip", async () => {
    const id = await seated();
    await refundedInApp(await card(id, "5.00", "0.50"), "5.00");
    await refundedInApp(await card(id, "5.00", "26.40"), "5.00");
    await press(id, "26.90", "26.90");
    await onAdvance.discount(id, "House paella", "1.00");
    await closeBillOnNextDay(box.venue, id);
    expect((await printed(id)).payments).toEqual([
      ["card", "25.90", "0.00", [["card", "5.00", "0.00"]]],
    ]);
  });

  it("shows a tip kept on it later as the tip of the card it came from", async () => {
    const id = await seated();
    await refundedInApp(await card(id, "5.00", "26.90"), "5.00");
    await press(id, "26.90", "26.90");
    await onAdvance.discount(id, "House paella", "1.00");
    await closeBillOnNextDay(box.venue, id);
    expect((await printed(id)).payments).toEqual([
      ["card", "25.90", "0.00", [["card", "5.00", "0.00"]]],
    ]);
    const keep = `/api/working-orders/${id}/overpaid/keep-as-tip`;
    ok(await post(keep, { submissionId: randomUUID(), overpaid: "1.00" }));
    const bill = await balance(id);
    expect(bill.payments.at(-1)).toMatchObject({ fromTip: true, tip: "1.00" });
    const { history } = await inTx(box.venue, (tx) => guestHistory(tx, bill, "collection"));
    expect(history).toMatchObject({ tips: "1.00", payments: [{ applied: "30.90", tip: "1.00" }] });
    const inApp = ["card", "5.00", "0.00"];
    expect((await printed(id)).payments).toEqual([["card", "26.90", "1.00", [inApp]]]);
    expect(await methodsOf(id, "&type=overpaid")).toEqual(["card"]);
    // The tip kept on it pays for what is then given back in notes.
    ok(await settled.refund(id, bill.payments.at(-1)!.id, "1.00"));
    await press(id, "1.00", "1.00");
    const notes = ["cash", "1.00", "0.00"];
    expect(await printed(id)).toEqual({ payments: [["card", "25.90", "0.00", [inApp, notes]]] });
    const after = await balance(id);
    const seen = await inTx(box.venue, (tx) => guestHistory(tx, after, "collection"));
    const refunds = [
      { appliedAmount: "5.00", tipAmount: "0.00" },
      { method: "cash", appliedAmount: "1.00", tipAmount: "0.00" },
    ];
    expect(seen.history).toMatchObject({ tips: "0.00", payments: [{ applied: "31.90", refunds }] });
  });

  it("prints no more on a corrected bill's first receipt once its kept tip is used", async () => {
    const id = await seated();
    const paid = await card(id, "26.90");
    await onAdvance.reopen(id);
    await onAdvance.discount(id, "House paella", "3.00");
    const keep = `/api/working-orders/${id}/overpaid/keep-as-tip`;
    ok(await post(keep, { submissionId: randomUUID(), overpaid: "3.00" }));
    ok(await pressClose(box.venue, box.venue.cookie, id));
    await refundedInApp(paid, "2.00");
    // Card 26.90 on paper, and its refund of 2.00 below it.
    const payments = [["card", "24.90", "0.00", [["card", "2.00", "0.00"]]]];
    expect((await printed(id)).payments).toEqual(payments);
    await press(id, "2.00", "2.00");
    expect((await printed(id)).payments).toEqual(payments);
  });

  it("names the card it came from in Find a bill and Close without paying", async () => {
    const id = await seated();
    await refundedInApp(await card(id, "5.00", "26.90"), "5.00");
    ok(await ask("till", id, "26.90", "26.90"));
    const plain = await seated();
    await card(plain, "26.90");
    expect(await methodsOf(id)).toEqual(["card"]);
    expect(await methodsOf(id, "", "last4")).toEqual(await methodsOf(plain, "", "last4"));
    const { id: open } = await openOwing();
    await press(open, "2.00", "7.90");
    const { app, cookie } = box.venue;
    const { json } = ok(await send(app, cookie, "GET", `/api/bills/${open}/close-without-paying`));
    expect(json.payments).toEqual([
      { method: "card", amount: "19.00" },
      { method: "card", amount: "2.00" },
    ]);
  });

  it("prints a card with nothing left on it when notes were given back from its tip", async () => {
    const id = await seated();
    await refundedInApp(await card(id, "5.00", "26.90"), "5.00");
    ok(await ask("till", id, "26.90", "26.90"));
    const used = (await balance(id)).payments.at(-1)!;
    ok(await settled.refund(id, used.id, "26.90"));
    const inApp = ["card", "5.00", "0.00"];
    const payments = [["card", "0.00", "0.00", [inApp, ["cash", "26.90", "0.00"]]]];
    expect(await printed(id)).toEqual({ payments, owed: "26.90" });
  });

  it("prints notes given back once and whole, also where the first card holds less", async () => {
    const id = await seated();
    await refundedInApp(await card(id, "5.00", "2.00"), "5.00");
    await card(id, "21.90", "3.00");
    const used = (await press(id, "5.00", "5.00")).payments.at(-1)!;
    ok(await settled.refund(id, used.id, "5.00"));
    await card(id, "5.00");
    const { payments } = await printed(id);
    expect(payments).toHaveLength(3);
    const inApp = ["card", "5.00", "0.00"];
    expect(payments).toContainEqual(["card", "-3.00", "0.00", [inApp, ["cash", "5.00", "0.00"]]]);
    expect(payments).toContainEqual(["card", "24.90", "0.00", []]);
  });

  it("counts it on each card it came from, one of which gives back what is refunded", async () => {
    const id = await seated();
    await card(id, "10.00", "2.00");
    await refundedInApp(await card(id, "16.90", "2.00"), "4.00");
    const used = (await press(id, "4.00", "4.00")).payments.at(-1)!;
    ok(await settled.refund(id, used.id, "3.00"));
    const [inApp, notes] = [
      ["card", "4.00", "0.00"],
      ["cash", "3.00", "0.00"],
    ];
    expect(await printed(id)).toEqual({
      payments: [
        ["card", "12.00", "0.00", []],
        ["card", "11.90", "0.00", [inApp, notes]],
      ],
      owed: "3.00",
    });
  });

  it("shows one row on the Dashboard's order, with money given back from it", async () => {
    const order = async (id: string) => {
      const { payments, tenders } = await inTx(box.venue, (tx) =>
        readOrderDetail(tx, id, "all", false),
      );
      const back = (rows: (typeof payments)[number]["refunds"] = []) =>
        rows.map(({ method, applied, tip }) => [method, applied, tip]);
      return {
        payments: payments.map((row) => [row.method, row.applied, row.tip, back(row.refunds)]),
        tenderRefunds: tenders.flatMap((row) => back(row.refunds)),
      };
    };
    const inApp = (amount: string) => ["card", amount, "0.00"];
    const { id } = await givenBackInNotes(await closedOwing(), "2.00");
    expect(await order(id)).toEqual({
      payments: [["card", "28.90", "0.00", [["cash", "1.00", "0.00"]]]],
      tenderRefunds: [inApp("2.00")],
    });
    const open = await openOwing();
    const used = (await press(open.id, "2.00", "7.90")).payments.at(-1)!;
    await card(open.id, "5.90");
    ok(await settled.refund(open.id, used.id, "1.00"));
    expect(await order(open.id)).toEqual({
      payments: [
        ["card", "22.00", "0.00", [inApp("1.00"), ["cash", "1.00", "0.00"]]],
        ["card", "5.90", "0.00", []],
      ],
      tenderRefunds: [],
    });
  });

  it("leaves it out of Bills' payments, the accountant's refunds and Since the last copy", async () => {
    const { paid, used, tip, notes } = await givenBackInNotes(await closedOwing(), "2.00");
    const { app, cookie, db } = box.venue;
    const source = sql`select id from bill_payments where id in ${tipSourcesSql(sql`${used}`)}`;
    expect(db.all(source)).toEqual([{ id: paid }]);
    const { json } = await send(app, cookie, "GET", "/api/transactions?type=payments&preset=any");
    const bills = (json.rows as { transactionId: string }[]).map((row) => row.transactionId);
    expect(bills.filter((id) => [paid, used].includes(id.slice(8)))).toEqual([`payment:${paid}`]);
    const refunds = await inTx(box.venue, (tx) => refundsWithoutCorrectiveQuery(tx, () => sql`1`));
    expect(refunds.map((row) => row.id)).not.toContain(tip);
    const since = (await readPaymentsSince(db, { kind: "all" })).map((row) => row.id);
    expect(since.filter((id) => [paid, used, tip, notes].includes(id))).toEqual([paid, notes]);
  });

  it("prints no slip for either row, but one for money given back from it", async () => {
    const { id, used, tip, notes } = await givenBackInNotes(await closedOwing(), "2.00");
    const { cfg, backend, deviceId } = box.venue;
    const at = { ...cfg, origin: deviceOrigin(deviceId) };
    const slip = (refund: string) =>
      inTx(box.venue, (tx) => readTenderRefundAcknowledgment(backend, tx, refund, async () => {}));
    const payment = inTx(box.venue, (tx) => printReceivedPaymentSlip(tx, at, id, used));
    await refused(payment, "bill.payment_not_found");
    await refused(slip(tip), "tender.refund_not_found");
    expect((await slip(notes)).acknowledgment.refund.id).toBe(notes);
  });

  it("tells managers of no missing cash for it, but of what was given back from it", async () => {
    const { id, paid, notes } = await givenBackInNotes(await openOwing(), "7.90");
    const { money } = await inTx(box.venue, returnMoney);
    const lines = (money as { lines: { id: string; orderId: string }[] }).lines;
    const own = lines.filter((line) => line.orderId === id).map((line) => line.id);
    expect(own).toEqual(expect.arrayContaining([paid, notes]));
    expect(own).toHaveLength(3);
  });

  it("prints the same twice when all of it was given back before the bill closed", async () => {
    const id = await seated();
    await refundedInApp(await card(id, "5.00", "2.00"), "5.00");
    const used = (await press(id, "2.00", "26.90")).payments.at(-1)!;
    ok(await settled.refund(id, used.id, "2.00"));
    const { json } = ok(await cardAnswer(id, "26.90"));
    const payments = [["card", "26.90", "0.00", []]];
    expect(listed((json.invoice as { payments: BillTenderLine[] }).payments)).toEqual(payments);
    expect(await printed(id)).toEqual({ payments });
  });

  it("prints the same twice when a third card paid what two cards' used tips did not", async () => {
    const id = await seated();
    await refundedInApp(await card(id, "5.00", "2.00"), "5.00");
    await refundedInApp(await card(id, "4.00", "3.00"), "4.00");
    const used = (await press(id, "5.00", "26.90")).payments.at(-1)!;
    ok(await settled.refund(id, used.id, "5.00"));
    const { json } = ok(await cardAnswer(id, "26.90"));
    const payments = [["card", "26.90", "0.00", []]];
    expect(listed((json.invoice as { payments: BillTenderLine[] }).payments)).toEqual(payments);
    expect(await printed(id)).toEqual({ payments });
  });

  it("still prints a receipt where the tip's refund is missing", async () => {
    const { id, paid } = await closedOwing();
    const { db } = box.venue;
    const [row] = await db.select().from(billPayments).where(eq(billPayments.id, paid));
    const cash = { method: "cash" as const, applied: 200, tendered: 200, tip: 0 };
    const marks = { id: randomUUID(), submissionId: randomUUID(), fingerprint: tipUsedPrint() };
    await db.insert(billPayments).values({ ...row!, ...cash, ...marks });
    expect((await printed(id)).payments[1]).toEqual(["cash", "2.00", "0.00", []]);
  });
});

describe("a tip used on a box another took over from", () => {
  // After the day close an earlier case ran, or its record would come back from the future.
  beforeEach(() => void vi.setSystemTime(new Date("2026-12-28T12:00:00.000Z")));
  afterEach(() => void vi.useRealTimers());

  /** A closed bill of €26.90 whose card holds a €2.00 tip, and the box that took over on a copy made
   * now. `use` finds, on either box, €2.00 refunded in the provider's app, and uses the tip. */
  async function copied() {
    const id = await seated();
    const paid = await card(id, "26.90", "2.00");
    const ref = randomUUID();
    const find = (at: AdvanceVenue) => refundedInApp(paid, "2.00", at, ref);
    const use = async (at: AdvanceVenue) => {
      await find(at);
      return press(id, "2.00", "2.00", { at });
    };
    return { id, find, use, next: await takeOverOnCopy(box) };
  }
  const allBack = async (next: AdvanceVenue) =>
    expect(new Set(await returnedTo(next, box))).toEqual(new Set([true]));

  it("leaves the tip usable when only the old box used it", async () => {
    const { id, find, use, next } = await copied();
    await use(box);
    await find(next);
    await allBack(next);
    expect(await offered(id, next)).toEqual({ outstanding: "2.00", tipToUse: "2.00" });
    expect(await press(id, "2.00", "2.00", { at: next })).toMatchObject(PAID_OFF);
  });

  it("counts it once when both boxes used it", async () => {
    const { id, use, next } = await copied();
    await use(box);
    await use(next);
    await allBack(next);
    expect(await balance(id, next)).toMatchObject(PAID_OFF);
  });

  it("matches a tip used before the last copy", async () => {
    const { id } = await closedOwing();
    await press(id, "2.00", "2.00");
    const next = await takeOverOnCopy(box);
    await allBack(next);
    expect(await balance(id, next)).toMatchObject(PAID_OFF);
    // The two copies of its refund are still compared.
    await returnedTo(next, box, ({ refunds }) => {
      refunds.find((row) => isTipUsed({ fingerprint: String(row.fingerprint) }))!.reason =
        "Changed";
    });
    expect(await next.venue.db.$count(handoverPaymentDifferences)).toBe(1);
  });

  it("prints it on its card where only the tip's refund came back from the old box", async () => {
    const id = await seated();
    const paid = await card(id, "20.00", "2.00");
    const next = await takeOverOnCopy(box);
    await card(id, "6.90");
    await refundedInApp(paid, "2.00");
    await press(id, "2.00", "2.00");
    await allBack(next);
    expect((await printed(id, next)).payments).toEqual([
      ["card", "20.00", "0.00", [["card", "2.00", "0.00"]]],
    ]);
  });

  it.each([
    ["it never had", "2027-01-04"],
    ["still open on its copy", "2027-01-05"],
  ])("takes the used tip off for a bill %s, once", async (kind, businessDay) => {
    vi.setSystemTime(new Date(`${businessDay}T12:00:00.000Z`));
    let next = await takeOverOnCopy(box);
    const id = await seated();
    const paid = await card(id, "20.00", "2.00");
    if (kind === "still open on its copy") next = await takeOverOnCopy(box);
    await card(id, "6.90");
    await refundedInApp(paid, "2.00");
    await press(id, "2.00", "2.00");
    const day = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [], businessDay };
    for (let arrival = 0; arrival < 2; arrival++) {
      await allBack(next);
      const { cash } = await inTx(next.venue, (tx) => computeDailyClose(tx, day));
      expect(cash).toMatchObject({ tenderTotal: "26.90", tipTotal: "0.00" });
    }
  });
});

describe("the days a used tip counts on", () => {
  afterEach(() => void vi.useRealTimers());
  const at = (iso: string) => vi.setSystemTime(new Date(iso));

  /** A Counter order of €18.00. */
  async function counterOrder() {
    const { zoneId } = await inTx(box.venue, (tx) =>
      offerProducts(tx, { zone: "counter", orderStart: "counter" }),
    );
    return sentCounterOrder(box.venue, zoneId, [TORTE]);
  }

  it("replays both parts without a second payment or delivery", async () => {
    const id = await seated();
    const lastCard = await card(id, "21.90", "5.00");
    const pay = async (amount: string, outstanding: string) => {
      const more = { submissionId: randomUUID(), cookie: await signedIn("till") };
      const { json } = ok(await ask("till", id, amount, outstanding, more));
      const once = stored(id);
      const effects = outside();
      const replay = ok(await ask("till", id, amount, outstanding, more)).json;
      expect(replay).toMatchObject({
        outcome: "received",
        payment: { id: (json.payment as { id: string }).id },
        balance: { outstanding: amount === outstanding ? "0.00" : "3.00" },
      });
      expect(replay.invoice).toEqual(json.invoice);
      expect(
        box.venue.db.all(
          sql`select data from activity_log where kind='bill.tip_used' and subject_id=${id}`,
        ),
      ).toHaveLength(once.payments.length);
      expect(stored(id)).toEqual(once);
      expect(outside()).toEqual(effects);
      return json;
    };
    expect(await pay("2.00", "5.00")).toMatchObject({
      outcome: "received",
      balance: { status: "open", outstanding: "3.00", tipAvailable: "3.00" },
    });
    const { completing } = await inTx(box.venue, (tx) => heldBillPayments(tx, id));
    expect(completing?.id).toBe(lastCard);
    expect(filedOf(box.venue, id)).toEqual([]);
    expect(await pay("3.00", "3.00")).toMatchObject({
      outcome: "received",
      balance: { status: "settled", outstanding: "0.00" },
      invoice: expect.anything(),
    });
    expect(filedOf(box.venue, id)).toMatchObject([{ total: 2690 }]);
  });

  it("lets Finish table take the bill", async () => {
    const { id } = await closedOwing();
    markServedAtTable(box.venue, id);
    const finish = async () =>
      post(`/api/parties/${steps.partyOf(id)}/finish`, {
        expectedPartyRevision: await partyRevisionOf(box.venue, id),
      });
    expect((await finish()).json).toMatchObject({ code: "party.bill_outstanding" });
    await press(id, "2.00", "2.00");
    ok(await finish());
  });

  it("offers the whole usable tip at the Counter and closes with the smaller debt", async () => {
    const id = await counterOrder();
    await card(id, "15.00", "5.00");
    expect(await balance(id)).toMatchObject({ tipAvailable: "5.00", tipToUse: "3.00" });
    ok(await ask("till", id, "3.00", "3.00"));
    expect(await balance(id)).toMatchObject({
      status: "settled",
      outstanding: "0.00",
      tips: "2.00",
    });
    expect((await balance(id)).tipAvailable).toBeUndefined();
  });

  it("records the staff payment once when the till retries a tip", async () => {
    const { venue } = box;
    const { id } = await openOwing();
    const attendance = vi.fn(async () => {});
    const req = {
      submissionId: randomUUID(),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, id)),
      shownInvoice: null,
      amount: decimal("2.00"),
      outstanding: decimal("7.90"),
    };
    const app = venue.appWith({ attendance });
    const pay = () => send(app, venue.cookie, "POST", `/api/working-orders/${id}/use-tip`, req);
    const first = ok(await pay()).json;
    ok(await pay());
    expect(attendance).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({
        source: "bill-payment",
        key: (first.payment as { id: string }).id,
        personId: venue.operatorId,
        kind: "payment",
      }),
    );
  });

  it("dates a Counter bill closed by Tip after midnight by the card payment", async () => {
    at("2027-03-31T21:30:00.000Z");
    const id = await counterOrder();
    await card(id, "16.00", "2.00");
    at("2027-03-31T22:10:00.000Z");
    ok(await ask("till", id, "2.00", "2.00"));
    expect(filedOf(box.venue, id)).toMatchObject([
      { total: 1800, operationDate: "2027-03-31", issueDate: "2027-04-01" },
    ]);
  });

  it("keeps the card day when Tip pays for another Counter dish sent after midnight", async () => {
    at("2027-03-31T21:50:00.000Z");
    const id = await counterOrder();
    await card(id, "16.00", "20.00");
    at("2027-03-31T22:20:00.000Z");
    const { venue } = box;
    const placed = ok(
      await send(venue.app, venue.cookie, "GET", `/api/working-orders/${id}/placed`),
    );
    ok(
      await post(`/api/working-orders/${id}/rounds`, {
        revision: placed.json.revision,
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, id)),
        submissionId: randomUUID(),
        lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
      }),
    );
    ok(await ask("till", id, "20.00", "20.00"));
    expect(filedOf(venue, id)).toMatchObject([
      { total: 3600, operationDate: "2027-03-31", issueDate: "2027-04-01" },
    ]);
  });

  it("dates two bills whose tips were used under one request id each by its own card", async () => {
    const submissionId = randomUUID();
    const used = async (day: string) => {
      at(`${day}T10:00:00.000Z`);
      const id = await counterOrder();
      await refundedInApp(await card(id, "17.00", "2.00"), "1.00");
      at("2027-04-03T10:00:00.000Z");
      ok(await ask("till", id, "2.00", "2.00", { submissionId }));
      return id;
    };
    const bills = [await used("2027-03-31"), await used("2027-04-02")];
    const days = bills.map((id) => filedOf(box.venue, id)[0]!.operationDate);
    expect(days).toEqual(["2027-03-31", "2027-04-02"]);
  });

  it("dates a bill paid by the tips of two cards by the later card", async () => {
    at("2027-03-31T10:00:00.000Z");
    const id = await counterOrder();
    const older = await card(id, "5.00", "12.00");
    at("2027-04-01T10:00:00.000Z");
    await refundedInApp(await card(id, "3.00", "6.00"), "3.00");
    await refundedInApp(older, "5.00");
    at("2027-04-02T10:00:00.000Z");
    await refundedInApp(await card(id, "1.00"), "1.00");
    ok(await ask("till", id, "18.00", "18.00"));
    expect(filedOf(box.venue, id)).toMatchObject([{ operationDate: "2027-04-01" }]);
  });

  it.each([
    ["holds the rest", "17.00", "2.00", "1.00"],
    ["gave all its meal money back", "5.00", "18.00", "5.00"],
  ])(
    "dates a Counter order 31 March when its tip is used at 00:10 on 1 April and its card %s",
    async (_case, meal, tip, refunded) => {
      at("2027-03-31T21:30:00.000Z");
      const id = await counterOrder();
      await refundedInApp(await card(id, meal, tip), refunded);
      at("2027-03-31T22:10:00.000Z");
      ok(await ask("till", id, tip, tip));
      expect(filedOf(box.venue, id)).toMatchObject([
        { total: 1800, operationDate: "2027-03-31", issueDate: "2027-04-01" },
      ]);
    },
  );
});
