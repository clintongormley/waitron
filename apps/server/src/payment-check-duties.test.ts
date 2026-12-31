import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { decimal } from "@waitron/shared";
import { SumUpCloudProvider } from "@waitron/payments-sumup";
import { FakeSumUp } from "@waitron/payments-sumup/src/testing/fake-sumup.js";
import { paymentRefunds } from "@waitron/payments/src/schema/payment-refunds.js";
import { ask, adminTillCookie, giveBackBody } from "./testing/full-invoice-give-back.js";
import { attestTenderRefund } from "./tender-refund-sends.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { closedBillMoney } from "./closed-bill-money.js";
import type { GiveBackLine } from "./give-back-read.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import { loadKeyRing, putCredential } from "@waitron/credentials";
import { incidents, invoiceCorrections, refunds } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  payments,
  reconciliationRuns,
  type CardProviderContribution,
  type RefundEvidence,
} from "@waitron/payments";
import { DEFAULT_DUTY_TIMINGS } from "./config.js";
import { paymentCheckPass } from "./payment-check-duties.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { fiscalRecordCount, inTx, send } from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
let advanceVenue: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    await inTx(advanceVenue.venue, (tx) =>
      putCredential(tx, ring, {
        personId: null,
        purpose: "payments.sumup",
        value: { apiKey: "synthetic", merchantCode: "MC" },
      }),
    );
  },
});
const venue = () => advanceVenue.venue;
const { seated, cash } = advanceBills(() => advanceVenue);
const steps = settledBillSteps(venue);

type Parent = RefundEvidence["parents"][number];
/** What the provider answers the next check, and what is wrong with this box, if anything. */
let answer: Parent[] = [];
let admission = testTradingAdmission();
const box = { primary: true, mirror: false, clockWaits: false };
let logged: [string, Record<string, unknown> | undefined][] = [];
let onLog = () => {};

beforeEach(() => {
  venue().db.delete(reconciliationRuns).run();
  answer = [];
  admission = testTradingAdmission();
  Object.assign(box, { primary: true, mirror: false, clockWaits: false });
  logged = [];
  onLog = () => {};
});

/** Four in the morning UTC, `day` days into 2027: the check of the day before is due. */
const at = (day: number) => new Date(Date.UTC(2027, 0, day, 4));

/** The daily check on that morning, by a box started then. It files nothing. */
async function check(day: number, signal?: AbortSignal) {
  const filed = fiscalRecordCount(venue());
  const provider = {
    providerId: "fake",
    credentialPurpose: "payments.sumup",
    createReconciler: () => ({
      provider: "fake",
      reconcile: async (period, now) => ({
        period,
        checked: 0,
        unsettled: [],
        lostSettlement: [],
        orphan: [],
        missingLocal: [],
        drift: [],
        incidentsRaised: 0,
        remediated: 0,
        remediationFailures: [],
        refundEvidence: { complete: true, checkedAt: now.toISOString(), parents: answer },
      }),
    }),
  } as Partial<CardProviderContribution> as CardProviderContribution;
  const result = await paymentCheckPass({
    db: venue().db,
    ring,
    environment: "preproduction",
    backend: venue().backend,
    admission,
    cfg: venue().cfg,
    clock: clockAt(at(day).getTime()),
    clockUnconfirmed: () => box.clockWaits,
    isPrimary: () => box.primary,
    isReadOnly: () => box.mirror,
    stripe: { provider: "stripe", reconcile: () => Promise.reject(new Error("not connected")) },
    providers: [provider],
    paymentsInstalled: true,
    timings: DEFAULT_DUTY_TIMINGS,
    log: (_level, event, fields) => {
      logged.push([event, fields]);
      onLog();
    },
  })(at(day), signal);
  expect(fiscalRecordCount(venue())).toBe(filed);
  return result;
}

/** A closed 10.00 bill paid by a card the provider knows by the returned `ref`. */
async function paidByCard() {
  const billId = await seated("Wine");
  const paid = await cash(billId, "10.00", {
    method: "card",
    entry: "reader",
    tendered: undefined,
  });
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const cardId = (paid.json.payment as { id: string }).id;
  const ref = `charge-${randomUUID()}`;
  venue()
    .db.update(payments)
    .set({ externalRef: ref })
    .where(eq(payments.billPaymentId, cardId))
    .run();
  return { billId, cardId, ref };
}

const listed = (ref: string, ...amounts: string[]): Parent => ({
  processorRef: ref,
  events: amounts.map((amount, n) => ({
    id: `${ref}-${n}`,
    amount,
    at: "2026-12-31T20:14:00.000Z",
  })),
});

/** The amounts found on that payment, in cents, with the time each was stored. */
const foundOn = (cardId: string) => {
  const { paymentRef } = venue()
    .db.select()
    .from(payments)
    .where(eq(payments.billPaymentId, cardId))
    .get()!;
  return venue()
    .db.select()
    .from(refunds)
    .where(eq(refunds.providerPaymentRef, paymentRef))
    .all()
    .filter((row) => row.source === "payment_check");
};
const amounts = (cardId: string) => foundOn(cardId).map((row) => row.appliedAmount);
const flagsOf = (refundId: string) =>
  venue()
    .db.select()
    .from(incidents)
    .where(eq(incidents.code, "bill.refund_found"))
    .all()
    .filter((row) => (row.params as { foundRefundId: string }).foundRefundId === refundId);

it("stores a refund once over two daily checks that both list it", async () => {
  const { cardId, ref } = await paidByCard();
  answer = [listed(ref, "4.00")];
  await check(2);
  expect(foundOn(cardId)).toMatchObject([
    { appliedAmount: 400, completedAt: at(2).toISOString(), nodeId: venue().cfg.nodeId },
  ]);
  await check(3);
  expect(amounts(cardId)).toEqual([400]);
  expect(flagsOf(foundOn(cardId)[0]!.id)).toHaveLength(1);
});

it.each([
  ["its time was not confirmed", { clockWaits: true }],
  ["it was not the primary", { primary: false }],
  ["it was a mirror", { mirror: true }],
])("stores a day's refund at the next day's check when %s", async (_name, wrong) => {
  const { cardId, ref } = await paidByCard();
  answer = [listed(ref, "4.00")];
  Object.assign(box, wrong);
  await check(2);
  expect(foundOn(cardId)).toEqual([]);
  expect(logged).toEqual([]);

  Object.assign(box, { primary: true, mirror: false, clockWaits: false });
  answer = [];
  await check(3);
  expect(foundOn(cardId)).toMatchObject([{ appliedAmount: 400, completedAt: at(3).toISOString() }]);
  await check(4);
  expect(amounts(cardId)).toEqual([400]);
});

it("reads the answers of the last 30 days, and none before them", async () => {
  const [inside, before] = [await paidByCard(), await paidByCard()];
  box.clockWaits = true;
  answer = [listed(before.ref, "4.00")];
  await check(2);
  answer = [listed(inside.ref, "4.00")];
  await check(3);
  box.clockWaits = false;
  answer = [];
  await check(32);
  expect(amounts(inside.cardId)).toEqual([400]);
  expect(amounts(before.cardId)).toEqual([]);
});

it("looks only when a check has run", async () => {
  const { cardId, ref } = await paidByCard();
  answer = [listed(ref, "4.00")];
  box.clockWaits = true;
  await check(2);
  box.clockWaits = false;
  expect((await check(2)).ran).toEqual([]);
  expect(foundOn(cardId)).toEqual([]);
});

it("finds a refund that a waiting refund of ours hid, once ours has failed", async () => {
  const { billId, cardId, ref } = await paidByCard();
  const card = venue().card;
  card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "timeout" } });
  const submissionId = randomUUID();
  const refund = () => steps.refund(billId, cardId, "3.00", { submissionId });
  expect((await refund()).json).toMatchObject({ refund: { state: "pending" } });
  answer = [listed(ref, "4.00")];
  await check(2);
  expect(foundOn(cardId)).toEqual([]);

  card.scriptNextRefund({ made: "failed", answer: "made" });
  expect((await refund()).json).toMatchObject({ refund: { state: "failed" } });
  await check(3);
  expect(amounts(cardId)).toEqual([400]);
});

it("goes by the newest answer about a payment that could be read", async () => {
  const { cardId, ref } = await paidByCard();
  box.clockWaits = true;
  answer = [listed(ref, "1.00")];
  await check(2);
  answer = [listed(ref, "1.00", "2.00")];
  await check(3);
  answer = [{ processorRef: ref, events: [], issue: "read_failed" }];
  await check(4);
  box.clockWaits = false;
  answer = [];
  await check(5);
  expect(amounts(cardId)).toEqual([100, 200]);
});

it("stores the others' refunds when one payment's cannot be stored", async () => {
  const [first, broken, last] = [await paidByCard(), await paidByCard(), await paidByCard()];
  answer = [
    listed(first.ref, "1.00"),
    listed(broken.ref, "10.01"),
    listed("charge-of-no-bill", "5.00"),
    listed(last.ref, "2.00"),
  ];
  const { ran } = await check(2);
  expect(ran).toMatchObject([{ outcome: "succeeded" }]);
  expect([first, broken, last].map((bill) => amounts(bill.cardId))).toEqual([[100], [], [200]]);
  expect(logged).toEqual([
    [
      "payment.found_refund_not_stored",
      { provider: "fake", processorRef: broken.ref, errorCode: "payment.refund_exceeds_capture" },
    ],
  ]);
});

it("stops between payments when the box steps down", async () => {
  const [broken, next] = [await paidByCard(), await paidByCard()];
  answer = [listed(broken.ref, "10.01"), listed(next.ref, "4.00")];
  const stepdown = new AbortController();
  onLog = () => stepdown.abort();
  await check(2, stepdown.signal);
  expect(logged).toHaveLength(1);
  expect(amounts(next.cardId)).toEqual([]);
});

it("still reports the check when the look fails", async () => {
  admission.requireRestart();
  expect((await check(2)).ran).toMatchObject([{ outcome: "succeeded" }]);
  expect(logged).toEqual([
    ["payment.found_refunds_look_failed", { errorCode: "venue.time_zone_not_ready" }],
  ]);
});

it("raises the alert a found refund came back without, and not one already handled", async () => {
  const [lost, handled, ours] = [await paidByCard(), await paidByCard(), await paidByCard()];
  const { json } = await steps.refund(ours.billId, ours.cardId, "3.00");
  answer = [listed(lost.ref, "1.00"), listed(handled.ref, "2.00")];
  await check(2);
  const [lostId, handledId] = [foundOn(lost.cardId)[0]!.id, foundOn(handled.cardId)[0]!.id];
  venue()
    .db.delete(incidents)
    .where(eq(incidents.id, flagsOf(lostId)[0]!.id))
    .run();
  venue()
    .db.update(incidents)
    .set({ acknowledgedAt: at(2).toISOString() })
    .where(eq(incidents.id, flagsOf(handledId)[0]!.id))
    .run();
  answer = [];

  box.mirror = true;
  await check(3);
  expect(flagsOf(lostId)).toEqual([]);
  box.mirror = false;
  await check(4);
  expect(flagsOf(lostId)).toMatchObject([
    {
      acknowledgedAt: null,
      detectedAt: at(4).toISOString(),
      params: { orderId: lost.billId, amount: "1.00" },
    },
  ]);
  expect(flagsOf(handledId)).toMatchObject([{ acknowledgedAt: at(2).toISOString() }]);
  expect(flagsOf((json.refund as { id: string }).id)).toEqual([]);
});

it.each(["before", "after", "unknown"])(
  "checks SumUp before refunding a dish with refund visibility %s",
  async (timing) => {
    const v = venue();
    const bill = await seated("Small plate", "Wine", "Wine");
    const paid = (
      (await cash(bill, "25.00", { method: "card", entry: "reader", tendered: undefined })).json
        .payment as { id: string }
    ).id;
    const tender = await steps.tenderOf(paid);
    const client = new FakeSumUp();
    const key = client.hold({
      foreignTransactionId: paid,
      amount: decimal("25.00"),
      status: timing === "unknown" ? "PENDING" : "SUCCESSFUL",
      refundEvents: [],
    });
    const read = () => client.findTransaction({ clientTransactionId: key });
    const id = (await read())!.id;
    v.db.update(payments).set({ externalRef: id }).where(eq(payments.billPaymentId, paid)).run();
    const event = {
      id: randomUUID(),
      status: "REFUNDED",
      amount: decimal("5.00"),
      timestamp: new Date(Date.now() - 60000).toISOString(),
    };
    if (timing !== "unknown") client.addRefundEvent(id, event);
    const provider = new SumUpCloudProvider({
      client,
      db: v.db,
      incidents: async () => true,
      captureAlerts,
    });
    const find = client.findTransaction.bind(client);
    const reads = vi.spyOn(client, "findTransaction").mockImplementation(async (q) => {
      const t = await find(q);
      if (t && timing === "after" && !client.sendRefundCalls.length) t.refundEvents = [];
      return t;
    });
    Object.assign(provider, { provider: "fake" });
    using pool = vi.spyOn(v.pool, "get").mockResolvedValue(provider);
    void pool;
    const cookie = await inTx(v, (tx) => adminTillCookie(tx, v));
    const reason = await inTx(v, async (tx) => (await listAdjustmentReasons(tx))[0]!.id);
    const url = "/api/transactions/" + tender.saleId + "/give-back";
    const get = await send(v.app, cookie, "GET", url);
    const line = (get.json.lines as GiveBackLine[]).find((l) => l.gross === "5.00")!;
    const request = ask("dishes", "5.00", { way: tender.id, lineIds: [line.id] });
    const body = await giveBackBody(v, cookie, tender.saleId, request, reason);
    const press = () => send(v.app, cookie, "POST", url, body);
    const filed = fiscalRecordCount(v);
    const reply = await press();
    if (timing === "unknown") {
      expect(reply.json.parts).toMatchObject([{ state: "failed" }]);
      expect(client.sendRefundCalls).toEqual([]);
      return;
    }
    if (timing === "before") {
      expect(reply).toMatchObject({ status: 409, json: { code: "give_back.changed" } });
      expect(client.sendRefundCalls).toEqual([]);
      expect(reads).toHaveBeenCalledTimes(1);
      expect(fiscalRecordCount(v)).toBe(filed);
      expect(
        await v.db
          .select()
          .from(invoiceCorrections)
          .where(eq(invoiceCorrections.originalSaleId, tender.saleId)),
      ).toMatchObject([{ state: "discarded" }]);
      const ref = eq(paymentRefunds.providerRefundRef, event.id);
      expect(v.db.select().from(paymentRefunds).where(ref).get()?.createdAt).toBe(event.timestamp);
      expect(amounts(paid)).toEqual([500]);
      const leg = eq(refunds.submissionId, body.submissionIds.leg);
      const failed = v.db.select().from(refunds).where(leg).get()!;
      expect(await send(v.app, cookie, "GET", "/api/tender-refunds/" + failed.id)).toMatchObject({
        json: { state: "failed", returned: "5.00" },
      });
      expect(await press()).toMatchObject({
        json: { refusal: { code: "tender.refunded_elsewhere", params: { money: "5.00" } } },
      });
      expect(client.sendRefundCalls).toEqual([]);
      return;
    }
    expect(reply.json.parts).toMatchObject([{ state: "pending" }]);
    const after = await read();
    answer = [
      {
        processorRef: id,
        events: after!.refundEvents!.map((e) => ({ id: e.id, amount: e.amount, at: e.timestamp })),
      },
    ];
    const deps = { ...v, admission, refundProviderFor: async () => provider };
    const pending = v.db.select().from(refunds).where(eq(refunds.state, "pending")).get()!;
    await check(2);
    expect(amounts(paid)).toEqual([]);
    const hourLater = clockAt(Date.parse(pending.createdAt) + 3600001);
    expect(await recoverTenderRefunds({ ...deps, clock: hourLater })).toMatchObject({ pending: 1 });
    const unresolved = eq(incidents.code, "payment.tender_refund_unresolved");
    expect(v.db.select().from(incidents).where(unresolved).all()).toContainEqual(
      expect.objectContaining({ params: expect.objectContaining({ refundId: pending.id }) }),
    );
    await attestTenderRefund(deps, pending.id, "completed", {
      attestedBy: v.adminId,
      note: "Both refunds confirmed",
    });
    await recoverTenderRefunds(deps);
    answer = [];
    await check(3);
    expect(fiscalRecordCount(v)).toBe(filed + 1);
    expect(
      await inTx(v, async (tx) => (await closedBillMoney(tx, [bill])).get(bill)),
    ).toMatchObject({ kept: 1500, owed: 500 });
    expect(amounts(paid)).toEqual([500]);
    expect(flagsOf(foundOn(paid)[0]!.id)).toHaveLength(1);
    expect(client.sendRefundCalls).toHaveLength(1);
  },
);

it("names the meal's bill for a refund of a booking paid on the reader, with or without its first alert", async () => {
  const { billId, advanceSaleId } = await bookedParty(advanceVenue, "Set dinner", {
    dishes: ["Side"],
    amount: "10.00",
    invoice: "ticket",
    reader: true,
  });
  const applied = await send(
    venue().app,
    venue().cookie,
    "POST",
    `/api/working-orders/${billId}/booking-payments`,
    { submissionId: randomUUID(), advanceSaleId },
  );
  expect(applied.status, JSON.stringify(applied.json)).toBe(200);
  const ref = `charge-${randomUUID()}`;
  const [charge] = await venue()
    .db.update(payments)
    .set({ externalRef: ref })
    .where(eq(payments.saleId, advanceSaleId))
    .returning();
  answer = [listed(ref, "4.00")];
  await check(2);
  const { id } = foundOn(charge!.billPaymentId!)[0]!;
  const onMeal = [{ params: { orderId: billId, amount: "4.00" } }];
  expect(flagsOf(id)).toMatchObject(onMeal);
  await venue()
    .db.delete(incidents)
    .where(eq(incidents.id, flagsOf(id)[0]!.id));
  answer = [];
  await check(3);
  expect(flagsOf(id)).toMatchObject(onMeal);
});
