import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { RefundAnswer } from "@waitron/payments";
import { computeDailyClose } from "@waitron/reporting";
import { AppError, decimal, deviceOrigin, jobOrigin } from "@waitron/shared";
import { saveTipChoice } from "@waitron/workforce";
import { attendanceEntry } from "@waitron/workforce/test/attendance-questions.js";
import { appendChainEntries } from "@waitron/workforce/test/fixtures.js";
import type { ActingConfig } from "./acting-person.js";
import { readBillBalance } from "./bill-balance.js";
import { payWithTip } from "./bill-tip-use.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, partyRevisionOf, send, strandedPending } from "./testing/bill-venue.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { filedOf, pressClose, sentCounterOrder } from "./testing/exactly-paid-fixture.js";
import { closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { markServedAtTable } from "./testing/serve-line.js";
import { counterFixtureOperator } from "./testing/session-device.js";
import { personHolding } from "./testing/session-holding.js";
import { provisionOldBox, returnedTo, takeOverOnCopy } from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { TORTE } from "./testing/venue-dessert.js";
import { offerProducts } from "./testing/zone-offers.js";
import { namedTipShares } from "./tip-shares.js";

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

/** Takes `amount` by card reader with `tip` on top; the payment's id. */
async function card(billId: string, amount: string, tip = "0.00"): Promise<string> {
  const entry = { method: "card", entry: "reader", tendered: undefined, tip, addedTip: tip };
  const { payment } = ok(await advances.cash(billId, amount, entry)).json;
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

  it("offers nothing on an open bill without a refund", async () => {
    const id = await seated();
    const paid = await card(id, "20.00", "2.00");
    expect(await offered(id)).toEqual({ outstanding: "6.90", tipToUse: undefined });
    await refundedInApp(paid, "1.00");
    expect(await offered(id)).toEqual({ outstanding: "7.90", tipToUse: "2.00" });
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
    expect(await press(id, "2.00", "2.00", { submissionId })).toMatchObject({
      outstanding: "0.00",
      tips: "0.00",
    });
    expect(stored(id)).toEqual(once);
  });

  it("refuses a request id already used for another amount or an ordinary payment", async () => {
    const { id } = await openOwing();
    const submissionId = randomUUID();
    await press(id, "1.00", "7.90", { submissionId });
    const reused = { code: "submission.id_reused" };
    await expect(press(id, "0.50", "6.90", { submissionId })).rejects.toMatchObject(reused);
    const ordinary = randomUUID();
    ok(await advances.cash(id, "1.00", { submissionId: ordinary }));
    await expect(press(id, "1.00", "5.90", { submissionId: ordinary })).rejects.toMatchObject(
      reused,
    );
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
    expect(await second("2.00")).toMatchObject({ outstanding: "0.00", tips: "0.00" });
    await expect(second("2.00")).rejects.toMatchObject(changed);
  });

  it("refuses more than the debt, and more than the tip", async () => {
    const { id: debt } = await closedOwing();
    const { id: tip } = await openOwing();
    const changed = { code: "bill.changed" };
    await expect(press(debt, "2.01", "2.00")).rejects.toMatchObject(changed);
    await expect(press(tip, "2.01", "7.90")).rejects.toMatchObject(changed);
    for (const amount of ["0.00", "-1.00"])
      await expect(press(tip, amount, "7.90")).rejects.toMatchObject({
        code: "management.request_invalid",
        params: { field: "amount" },
      });
    expect([stored(debt), stored(tip)]).toEqual([NOTHING, NOTHING]);
  });

  it("takes less than offered, and the rest later", async () => {
    const { id, paid } = await closedOwing();
    expect(await press(id, "0.75", "2.00")).toMatchObject({
      outstanding: "1.25",
      tips: "1.25",
      tipToUse: "1.25",
    });
    expect(await press(id, "1.25", "1.25")).toMatchObject({ outstanding: "0.00", tips: "0.00" });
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
    await expect(press(id, "2.00", "2.00")).rejects.toMatchObject({
      code: "bill.refund_in_progress",
    });
    const { id: open } = await openOwing();
    await strandedPending(box.venue, open, 100);
    await expect(press(open, "2.00", "6.90")).rejects.toMatchObject({
      code: "order.payment_in_flight",
    });
    expect([stored(id), stored(open)]).toEqual([NOTHING, NOTHING]);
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
    expect(await press(id, "2.00", "2.00")).toMatchObject({ outstanding: "0.00", tips: "0.10" });
    expect(stored(id)).toEqual({
      refunds: [refundOf(paid, 110, 110), refundOf(paid, 90)],
      payments: [paidBy(200)],
    });
  });

  it.each(["open", "printed", "reopened"])("leaves the %s bill it pays off open", async (kind) => {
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
    expect(await press(id, "6.90", "6.90")).toMatchObject({
      status,
      outstanding: "0.00",
      tips: "0.00",
    });
    expect(status).toBe(kind === "printed" ? "placed" : "open");
    expect(outside()).toEqual(before);
  });

  it("lets the Dashboard use it on a closed bill only, with the right to take payments", async () => {
    const holding = async (permission: string) => {
      const personId = await personHolding(box.venue.db, [permission]);
      const { token } = await inTx(box.venue, (tx) =>
        startManagementSession(tx, { method: "password", personId }),
      );
      return { personId, sessionId: token };
    };
    const dashboard = await holding("payment.take");
    const { id: open } = await openOwing();
    await expect(press(open, "2.00", "7.90", { dashboard })).rejects.toMatchObject({
      code: "working_order.not_settled",
    });
    const { id } = await closedOwing();
    const refunder = await holding("sale.refund");
    await expect(press(id, "2.00", "2.00", { dashboard: refunder })).rejects.toMatchObject({
      code: "authorization.not_permitted",
    });
    expect(await press(id, "2.00", "2.00", { dashboard })).toMatchObject({ outstanding: "0.00" });
  });

  it("refuses a person no longer signed in on the till", async () => {
    const { id } = await closedOwing();
    await expect(press(id, "2.00", "2.00", { sessionId: randomUUID() })).rejects.toMatchObject({
      code: "session.required",
    });
    expect(stored(id)).toEqual(NOTHING);
  });

  it("refuses while the box may not trade or its time waits to be confirmed", async () => {
    const { id } = await closedOwing();
    const admission = testTradingAdmission();
    admission.requireRestart();
    await expect(press(id, "2.00", "2.00", { admission })).rejects.toMatchObject({
      code: "venue.time_zone_not_ready",
    });
    const unconfirmed = vi
      .spyOn(box.venue.backend, "refuseUntilRecordable")
      .mockRejectedValueOnce(new AppError("clock.unconfirmed", {}));
    try {
      await expect(press(id, "2.00", "2.00")).rejects.toMatchObject({ code: "clock.unconfirmed" });
    } finally {
      unconfirmed.mockRestore();
    }
    expect(stored(id)).toEqual(NOTHING);
    const submissionId = randomUUID();
    await press(id, "2.00", "2.00", { submissionId });
    await expect(press(id, "2.00", "2.00", { submissionId, admission })).rejects.toMatchObject({
      code: "venue.time_zone_not_ready",
    });
  });

  it("refuses a bill copied from another box until staff answer for it", async () => {
    const { id } = await openOwing();
    const at = await takeOverOnCopy(box);
    await expect(press(id, "2.00", "7.90", { at })).rejects.toMatchObject({
      code: "copied_bill.unanswered",
    });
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
    const submissionId = randomUUID();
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

  it("shows no tip used where none was", async () => {
    const id = await seated();
    ok(await advances.cash(id, "1.00"));
    const bill = await balance(id);
    expect(bill).not.toHaveProperty("tipsUsed");
    expect(bill.payments[0]).not.toHaveProperty("fromTip");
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
    expect(await press(id, "2.00", "2.00", { at: next })).toMatchObject({
      outstanding: "0.00",
      tips: "0.00",
    });
  });

  it("counts it once when both boxes used it", async () => {
    const { id, use, next } = await copied();
    await use(box);
    await use(next);
    await allBack(next);
    expect(await balance(id, next)).toMatchObject({ outstanding: "0.00", tips: "0.00" });
  });

  it("matches a tip used before the last copy", async () => {
    const { id } = await closedOwing();
    await press(id, "2.00", "2.00");
    const next = await takeOverOnCopy(box);
    await allBack(next);
    expect(await balance(id, next)).toMatchObject({ outstanding: "0.00", tips: "0.00" });
  });
});

describe("the days a used tip counts on", () => {
  afterEach(() => void vi.useRealTimers());
  const at = (iso: string) => vi.setSystemTime(new Date(iso));
  const input = (businessDay: string) => ({
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    cutoverChanges: [],
    businessDay,
  });

  /** A Counter order of €18.00. */
  async function counterOrder() {
    const { zoneId } = await inTx(box.venue, (tx) =>
      offerProducts(tx, { zone: "counter", orderStart: "counter" }),
    );
    return sentCounterOrder(box.venue, zoneId, [TORTE]);
  }

  it.each([
    ["hours", "2027-01-11", "2027-01-12", 150, 50],
    ["equal", "2027-01-13", "2027-01-14", 100, 100],
    ["own", "2027-01-15", "2027-01-16", 141, 59],
  ] as const)(
    "takes the tip off on the day it was used, shared by %s",
    async (method, paidOn, usedOn, first, second) => {
      const { db, cfg } = box.venue;
      const ana = await seedPerson(db, { displayName: `Ana ${method}` });
      const marc = await seedPerson(db, { displayName: `Marc ${method}` });
      for (const [personId, entryKind, hour] of [
        [ana, "in", "17"],
        [marc, "in", "19"],
        [ana, "out", "20"],
        [marc, "out", "20"],
      ] as const)
        await appendChainEntries(db, cfg.nodeId, [
          {
            origin: jobOrigin("dashboard"),
            recordedByPersonId: personId,
            eventOffsetMinutes: 60,
            extension: { ...attendanceEntry().extension!, authorKind: "worker" },
            personId,
            entryKind,
            eventAt: `${paidOn}T${hour}:00:00.000Z`,
          },
        ]);
      at(`${paidOn}T19:00:00.000Z`);
      const choice = { method, from: paidOn, personIds: [ana, marc] };
      for (const { id } of db.all<{ id: string }>(sql`select id from departments where active = 1`))
        await inTx(box.venue, (tx) => saveTipChoice(tx, id, paidOn, choice));
      const id = await seated();
      db.run(sql`update working_order_lines set credited_to =
        case when line_total = 1890 then ${ana} else ${marc} end where working_order_id = ${id}`);
      const paid = await card(id, "26.90", "2.00");
      at(`${usedOn}T11:00:00.000Z`);
      await refundedInApp(paid, "2.00");
      await press(id, "2.00", "2.00");
      at("2027-02-01T11:00:00.000Z");
      const shared = async (day: string) => {
        const shares = await inTx(box.venue, (tx) => namedTipShares(tx, input(day), undefined));
        if (!shares || shares === "running") return shares;
        return Object.fromEntries(shares.rows.map(({ personId, cents }) => [personId, cents]));
      };
      expect(await shared(paidOn)).toEqual({ [ana]: first, [marc]: second });
      expect(await shared(usedOn)).toEqual({ [ana]: -first, [marc]: -second });
      const { cash } = await inTx(box.venue, (tx) => computeDailyClose(tx, input(usedOn)));
      expect(cash.byOrigin.flatMap(({ byMethod }) => byMethod)).toEqual([
        { method: "card", amount: "0.00", tip: "-2.00" },
        { method: "card", amount: "-2.00", tip: "0.00" },
      ]);
    },
  );

  it("stays open at 0.00 until staff close it", async () => {
    const { id } = await openOwing();
    await card(id, "5.90");
    expect(await press(id, "2.00", "2.00")).toMatchObject({ status: "open", outstanding: "0.00" });
    expect(filedOf(box.venue, id)).toEqual([]);
    ok(await pressClose(box.venue, box.venue.cookie, id));
    expect((await balance(id)).status).toBe("settled");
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

  it("lets the day close take a Counter order", async () => {
    const id = await counterOrder();
    await refundedInApp(await card(id, "17.00", "2.00"), "1.00");
    await press(id, "2.00", "2.00");
    const { outcome } = await closeBillOnNextDay(box.venue, id);
    expect(outcome).toMatchObject({ kind: "issued" });
    expect(await balance(id)).toMatchObject({ status: "settled", outstanding: "0.00" });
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
      await press(id, tip, tip);
      at("2027-04-01T10:00:00.000Z");
      ok(await pressClose(box.venue, box.venue.cookie, id));
      expect(filedOf(box.venue, id)).toMatchObject([
        { total: 1800, operationDate: "2027-03-31", issueDate: "2027-04-01" },
      ]);
    },
  );
});
