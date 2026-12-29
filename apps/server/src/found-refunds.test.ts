import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import {
  billPayments,
  incidents,
  refunds,
  sales,
  tenders,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  insertCapturedPayment,
  payments,
  recordedRefundRefs,
  recordRefund,
} from "@waitron/payments";
import { paymentRefunds } from "@waitron/payments/src/schema/payment-refunds.js";
import { decimal, workingOrderId as brandWorkingOrderId } from "@waitron/shared";
import { getBillBalance } from "./bill-balance.js";
import { closedBillMoney } from "./closed-bill-money.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import {
  capturedPendingPayment,
  fiscalRecordCount,
  inTx,
  send,
  statusOf,
} from "./testing/bill-venue.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import { moveTo } from "./testing/moved-deferred-invoice.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";

let advanceVenue: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
  },
});
const venue = () => advanceVenue.venue;
const { seated, cash, cardDeposit, payRest } = advanceBills(() => advanceVenue);
const steps = settledBillSteps(venue);

const CROQUETTES = "Ham croquettes";
/** The provider's own time, before the box looks. */
const MADE_AT = new Date("2026-12-20T20:14:00.000Z");
const NOW = new Date("2026-12-21T04:00:00.000Z");

type Listed = Parameters<typeof storeFoundRefunds>[3][number];
const listed = (
  amount: string,
  providerRefundRef: string = randomUUID(),
  at = MADE_AT,
): Listed => ({
  providerRefundRef,
  amount: decimal(amount),
  at,
});

beforeEach(() => {
  venue().db.update(incidents).set({ acknowledgedAt: NOW.toISOString() }).run();
  venue().card.existingRefundRefs = undefined;
});

async function card(billId: string, amount: string, tip = "0.00") {
  const paid = await cash(billId, amount, {
    method: "card",
    entry: "reader",
    tendered: undefined,
    tip,
    ...(tip === "0.00" ? {} : { addedTip: tip }),
  });
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  return (paid.json.payment as { id: string }).id;
}

async function payInCash(billId: string, amount: string) {
  const paid = await cash(billId, amount);
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}

const captureOf = (billPaymentId: string) =>
  venue().db.select().from(payments).where(eq(payments.billPaymentId, billPaymentId)).get()!;

/** The box learns that the provider lists `list` for the payment. Storing files nothing. */
async function learn(billPaymentId: string, list: readonly Listed[]) {
  return learnOf(captureOf(billPaymentId).id, list);
}

async function learnOf(paymentId: string, list: readonly Listed[]) {
  const filed = fiscalRecordCount(venue());
  try {
    return await withTransaction(venue().db, (tx) =>
      storeFoundRefunds(tx, { nodeId: venue().cfg.nodeId, now: NOW }, paymentId, list),
    );
  } finally {
    expect(fiscalRecordCount(venue())).toBe(filed);
  }
}

const storedOf = (billPaymentId: string) => {
  const { provider, paymentRef } = captureOf(billPaymentId);
  return venue()
    .db.select()
    .from(refunds)
    .where(eq(refunds.providerPaymentRef, paymentRef))
    .all()
    .filter((row) => row.provider === provider && row.source === "payment_check");
};
/** When the money went back at the provider, as kept beside each refund of the payment. */
const madeAtOf = (billPaymentId: string) =>
  venue()
    .db.select()
    .from(paymentRefunds)
    .where(eq(paymentRefunds.paymentId, captureOf(billPaymentId).id))
    .all()
    .map((row) => row.createdAt);
const amountsOf = (billPaymentId: string) =>
  storedOf(billPaymentId).map((row) => [row.providerRefundRef, row.appliedAmount, row.tipAmount]);

const flags = () =>
  venue()
    .db.select()
    .from(incidents)
    .where(eq(incidents.code, "bill.refund_found"))
    .all()
    .filter((row) => row.acknowledgedAt === null);

const closedMoney = (billId: string) =>
  inTx(venue(), async (tx) => (await closedBillMoney(tx, [billId])).get(billId));
const openMoney = async (billId: string) => {
  const { outstanding, overpaid } = await getBillBalance(venue(), billId, { now: null });
  return { outstanding, overpaid };
};

/** The plan's example: 28.90, paid 26.70 by card and 2.20 in cash, closed. */
async function example() {
  const billId = await seated(CROQUETTES, "House paella", "Bread basket");
  const cardId = await card(billId, "26.70");
  await payInCash(billId, "2.20");
  expect(await statusOf(venue(), billId)).toBe("settled");
  return { billId, cardId };
}

it("counts a refund made at the provider, names nobody and raises its alert", async () => {
  const { billId, cardId } = await example();
  const found = listed("26.70");
  expect(await closedMoney(billId)).toEqual({ kept: 2890, owed: 0 });

  const [id] = await learn(cardId, [found]);

  const tender = await steps.tenderOf(cardId);
  expect(storedOf(cardId)).toMatchObject([
    {
      id,
      saleId: tender.saleId,
      tenderId: tender.id,
      billPaymentId: null,
      source: "payment_check",
      requestedBy: null,
      authorizedBy: null,
      deviceId: null,
      method: "card",
      state: "completed",
      appliedAmount: 2670,
      tipAmount: 0,
      sendCount: 0,
      providerRefundRef: found.providerRefundRef,
      providerStatus: "completed",
      createdAt: NOW.toISOString(),
      completedAt: NOW.toISOString(),
    },
  ]);
  expect(madeAtOf(cardId)).toEqual([MADE_AT.toISOString()]);
  expect(captureOf(cardId).state).toBe("refunded");
  expect(await closedMoney(billId)).toEqual({ kept: 220, owed: 2670 });
  expect(
    (await inTx(venue(), (tx) => readRefundableTenders(tx, tender.saleId))).map((row) => [
      row.method,
      row.appliedRemaining,
    ]),
  ).toEqual([["cash", "2.20"]]);
  const [order] = await venue().db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  expect(flags()).toMatchObject([
    {
      source: "payment_check",
      saleId: tender.saleId,
      severity: "warning",
      detectedAt: NOW.toISOString(),
      params: {
        foundRefundId: id,
        provider: "fake",
        amount: "26.70",
        orderId: billId,
        orderNumber: order!.orderNumber,
        invoice: expect.stringMatching(/^A.*\/\d+$/),
        receipt: true,
      },
    },
  ]);
});

it("takes the box's time for a refund the provider dates later", async () => {
  const { cardId } = await example();
  await learn(cardId, [listed("5.00", "ahead", new Date(NOW.getTime() + 1))]);
  expect(madeAtOf(cardId)).toEqual([NOW.toISOString()]);
});

it("names a full invoice as one, by the number it was moved to, not as a receipt", async () => {
  const billId = await seated("Wine");
  await chooseFullInvoice(venue(), billId);
  const cardId = await card(billId, "10.00");
  const last = await moveTo({ venue: venue() }, (await steps.tenderOf(cardId)).saleId);
  await learn(cardId, [listed("5.00")]);
  const { invoiceNumber } = venue().db.select().from(sales).where(eq(sales.id, last)).get()!;
  const invoice = expect.stringMatching(new RegExp(`^F.*/${invoiceNumber}$`));
  expect(flags()).toMatchObject([{ params: { invoice, fullInvoice: true } }]);
  expect(flags()[0]!.params).not.toHaveProperty("receipt");
});

it("a cash refund after the provider's one leaves the flag up", async () => {
  const { billId, cardId } = await example();
  await learn(cardId, [listed("26.70")]);
  const cashTender = venue()
    .db.select()
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, billId))
    .all()
    .find((row) => row.method === "cash")!;
  const given = await steps.refund(billId, cashTender.id, "2.20");
  expect(given.status, JSON.stringify(given.json)).toBe(200);
  expect(await closedMoney(billId)).toEqual({ kept: 0, owed: 2890 });
  expect(flags()).toHaveLength(1);
});

it("lets the guest pay again what went back, and files nothing for it", async () => {
  const { billId, cardId } = await example();
  await learn(cardId, [listed("26.70")]);
  const filed = fiscalRecordCount(venue());
  await steps.pay(billId, "cash", "26.70");
  expect(await closedMoney(billId)).toEqual({ kept: 2890, owed: 0 });
  expect(fiscalRecordCount(venue())).toBe(filed);
  expect(flags()).toHaveLength(1);
});

/** A 10.00 bill holding cards of 8.00, 6.00 and 5.00. */
async function tenPaidNineteen() {
  const billId = await seated("Wine", "Wine");
  const ids = [
    await card(billId, "8.00"),
    await card(billId, "6.00"),
    await card(billId, "5.00"),
  ] as const;
  const cancelled = await cancelItemHttp(venue().db, venue().app, venue().cookie, billId, 1);
  expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
  return { billId, ids };
}

it("leaves 3.00 of an overpaid bill's 9.00 when the 6.00 went back", async () => {
  const { billId, ids } = await tenPaidNineteen();
  expect(await openMoney(billId)).toMatchObject({ overpaid: "9.00" });

  const [id] = await learn(ids[1], [listed("6.00")]);

  expect(storedOf(ids[1])).toMatchObject([{ billPaymentId: ids[1], saleId: null, tenderId: null }]);
  expect(await openMoney(billId)).toEqual({ outstanding: "-3.00", overpaid: "3.00" });
  expect(await statusOf(venue(), billId)).toBe("open");
  const [flag] = flags();
  expect(flag).toMatchObject({
    saleId: null,
    workingOrderId: billId,
    params: { foundRefundId: id, amount: "6.00" },
  });
  expect(flag!.params).not.toHaveProperty("invoice");
});

it("asks 18.90 of a reopened bill whose 7.80 dish is off when the 26.70 went back", async () => {
  const { billId, cardId } = await example();
  expect((await reopenInPlace(venue(), billId)).status).toBe(200);
  const cancelled = await cancelItemHttp(venue().db, venue().app, venue().cookie, billId, 1);
  expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
  expect(await openMoney(billId)).toMatchObject({ overpaid: "7.80" });

  await learn(cardId, [listed("26.70")]);

  expect(await openMoney(billId)).toEqual({ outstanding: "18.90", overpaid: "0.00" });
  expect(flags()).toHaveLength(1);
});

it("a closed bill owes the deposit the provider returned", async () => {
  const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
  const depositSale = await cardDeposit(billId, "22.00", "reader");
  await payRest(billId, "49.50");
  expect(await closedMoney(billId)).toEqual({ kept: 4950, owed: 0 });
  const [tender] = await venue().db.select().from(tenders).where(eq(tenders.saleId, depositSale));

  await learn(tender!.billPaymentId!, [listed("22.00")]);

  expect(await closedMoney(billId)).toMatchObject({ owed: 2200 });
  const [deposit] = await venue().db.select().from(sales).where(eq(sales.id, depositSale));
  expect(flags()).toMatchObject([
    {
      saleId: depositSale,
      params: {
        orderId: billId,
        invoice: expect.stringMatching(new RegExp(`/${deposit!.invoiceNumber}$`)),
      },
    },
  ]);
});

it("stores one refund for two looks at once, and nothing for a later one", async () => {
  const { cardId } = await example();
  const list = [listed("8.00"), listed("8.00")];
  const looks = await Promise.all([learn(cardId, list), learn(cardId, list)]);
  expect(looks.map((ids) => ids.length).sort()).toEqual([0, 2]);
  expect(await learn(cardId, list)).toEqual([]);
  expect(storedOf(cardId)).toHaveLength(2);
  expect(flags()).toHaveLength(2);
});

it("leaves out a refund taken off before the box learned of the charge", async () => {
  const billId = await seated("Wine", "Wine", "Wine box");
  const cardId = await card(billId, "25.00");
  const { provider, paymentRef } = captureOf(cardId);
  const early = listed("5.00");
  await inTx(venue(), (tx) => recordRefund(tx, { provider, paymentRef, ...early }));

  expect(await learn(cardId, [early])).toEqual([]);
  const later = listed("5.00");
  expect(await learn(cardId, [early, later])).toHaveLength(1);
  expect(amountsOf(cardId)).toEqual([[later.providerRefundRef, 500, 0]]);
});

it("skips a payment while a card refund of ours waits for its answer", async () => {
  const { billId, cardId } = await example();
  venue().card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "timeout" } });
  expect((await steps.refund(billId, cardId, "7.80")).json).toMatchObject({
    refund: { state: "pending" },
  });
  expect(await learn(cardId, [listed("7.80"), listed("5.00")])).toEqual([]);
  expect(storedOf(cardId)).toEqual([]);
  expect(flags()).toEqual([]);
});

/** A card refund of 5.00 of ours, whose id the provider's list never shows, sent when the provider
 * held `before`; when it was sent. */
async function ownRefund(billId: string, cardId: string, before?: string[]) {
  if (before) venue().card.existingRefundRefs = async () => before;
  const given = await steps.refund(billId, cardId, "5.00");
  expect(given.json).toMatchObject({ refund: { state: "completed" } });
  const { paymentRef } = captureOf(cardId);
  const own = venue()
    .db.select()
    .from(refunds)
    .where(eq(refunds.providerPaymentRef, paymentRef))
    .get()!;
  expect(own.refsBeforeSend).toEqual(before ?? null);
  return Date.parse(own.sentAt!);
}

it.each([
  { name: "ours alone", before: ["app"], list: { ours: 1000 }, stored: [] },
  {
    name: "one that was there before ours went out, whatever its time",
    before: ["app"],
    list: { ours: 1000, app: 2000 },
    stored: ["app"],
  },
  {
    name: "one that was there before ours, which the list does not show yet",
    before: ["app"],
    list: { app: -300_000 },
    stored: ["app"],
  },
  {
    name: "one made before ours was sent, with nothing read at the send",
    list: { app: -300_000, ours: 1000 },
    stored: ["app"],
  },
  {
    name: "a later one, with nothing read at the send",
    list: { app: 60_000, ours: 1000 },
    stored: ["app"],
  },
  { name: "ours alone, by a slower clock", list: { ours: -1000 }, stored: [] },
] as { name: string; before?: string[]; list: Record<string, number>; stored: string[] }[])(
  "tells our own 5.00 from an equal one: $name",
  async ({ before, list, stored }) => {
    const { billId, cardId } = await example();
    const sentAt = await ownRefund(billId, cardId, before);
    await learn(
      cardId,
      Object.entries(list).map(([ref, after]) => listed("5.00", ref, new Date(sentAt + after))),
    );
    expect(amountsOf(cardId)).toEqual(stored.map((ref) => [ref, 500, 0]));
  },
);

it("leaves out one refund for each of ours of the same amount", async () => {
  const { billId, cardId } = await example();
  await ownRefund(billId, cardId);
  const sentAt = await ownRefund(billId, cardId);
  const at = (after: number) => new Date(sentAt + after);
  await learn(cardId, [
    listed("5.00", "one", at(1000)),
    listed("5.00", "two", at(2000)),
    listed("5.00", "app", at(90_000)),
    listed("4.00", "other", at(1500)),
  ]);
  expect(amountsOf(cardId)).toEqual([
    ["app", 500, 0],
    ["other", 400, 0],
  ]);
});

it("leaves out our own by its id and stores an equal one beside it", async () => {
  const { billId, cardId } = await example();
  const sentAt = await ownRefund(billId, cardId);
  const [own] = await inTx(venue(), (tx) => recordedRefundRefs(tx, cardId));
  await learn(cardId, [
    listed("5.00", own, new Date(sentAt)),
    listed("5.00", "app", new Date(sentAt + 1000)),
  ]);
  expect(amountsOf(cardId)).toEqual([["app", 500, 0]]);
});

it("knows a refund of ours that failed by its id alone", async () => {
  const { billId, cardId } = await tipped();
  venue().card.scriptNextRefund({ made: "failed", answer: "made" });
  expect((await steps.refund(billId, cardId, "5.00")).json).toMatchObject({
    refund: { state: "failed" },
  });
  const { paymentRef } = captureOf(cardId);
  const failed = venue()
    .db.select()
    .from(refunds)
    .where(eq(refunds.providerPaymentRef, paymentRef))
    .get()!;
  expect(await learn(cardId, [listed("5.00", failed.providerRefundRef!)])).toEqual([]);

  const after = new Date(Date.parse(failed.sentAt!) + 1000);
  await learn(cardId, [listed("5.00", "app", after), listed("21.00", "rest", after)]);
  expect(amountsOf(cardId)).toEqual([
    ["app", 500, 0],
    ["rest", 2000, 100],
  ]);
});

/** A 25.00 bill paid by a card that also left a 2.00 tip. */
async function tipped() {
  const billId = await seated("Wine box");
  return { billId, cardId: await card(billId, "25.00", "2.00") };
}

it("counts what came back for the receipt first and the rest for the tip", async () => {
  const { billId, cardId } = await tipped();
  await learn(cardId, [listed("5.00", "part")]);
  expect(amountsOf(cardId)).toEqual([["part", 500, 0]]);
  expect(await closedMoney(billId)).toMatchObject({ owed: 500 });
  await learn(cardId, [listed("5.00", "part"), listed("21.00", "rest"), listed("1.00", "tip")]);
  expect(amountsOf(cardId).slice(1)).toEqual([
    ["rest", 2000, 100],
    ["tip", 0, 100],
  ]);
  expect(await closedMoney(billId)).toMatchObject({ owed: 2500 });
});

it("counts for the receipt again what cash had already given back", async () => {
  const { billId, cardId } = await tipped();
  const given = await steps.refund(billId, cardId, "5.00", { cashInstead: true });
  expect(given.status, JSON.stringify(given.json)).toBe(200);
  await learn(cardId, [listed("27.00", "whole")]);
  expect(amountsOf(cardId)).toEqual([["whole", 2500, 200]]);
  expect(await closedMoney(billId)).toMatchObject({ owed: 3000 });
});

it("names the part of a tip that Keep as tip made", async () => {
  const billId = await seated("Wine", "Wine");
  const cardId = await card(billId, "15.00");
  expect((await cancelItemHttp(venue().db, venue().app, venue().cookie, billId, 1)).status).toBe(
    200,
  );
  const kept = await send(
    venue().app,
    venue().cookie,
    "POST",
    `/api/working-orders/${billId}/overpaid/keep-as-tip`,
    { submissionId: randomUUID(), overpaid: "5.00" },
  );
  expect(kept.status, JSON.stringify(kept.json)).toBe(200);
  await learn(cardId, [listed("12.00")]);
  expect(storedOf(cardId)).toMatchObject([
    { appliedAmount: 1000, tipAmount: 200, keptTipAmount: 200 },
  ]);
});

it("stores nothing when more came back than was paid", async () => {
  const { cardId } = await example();
  await expect(learn(cardId, [listed("20.00"), listed("6.71")])).rejects.toMatchObject({
    code: "payment.refund_exceeds_capture",
  });
  expect(storedOf(cardId)).toEqual([]);
  expect(flags()).toEqual([]);
  expect(captureOf(cardId).state).toBe("captured");
});

it.each([
  ["no id", [listed("5.00", "")]],
  ["one id twice", [listed("5.00", "same"), listed("6.00", "same")]],
  ["an amount of nothing", [listed("0.00")]],
])("stores nothing from a list with %s", async (_name, list) => {
  const { cardId } = await example();
  await expect(learn(cardId, [listed("1.00"), ...list])).rejects.toMatchObject({
    code: "payment.outcome_unknown",
    params: { reason: "ambiguous" },
  });
  expect(storedOf(cardId)).toEqual([]);
});

it("stores nothing for a payment that no bill has received", async () => {
  const billId = await seated("Wine");
  const pending = await capturedPendingPayment(venue(), billId, 500);
  expect(await learn(pending, [listed("5.00")])).toEqual([]);

  const paymentRef = randomUUID();
  await inTx(venue(), (tx) =>
    insertCapturedPayment(tx, {
      origin: venue().cfg.origin,
      nodeId: venue().cfg.nodeId,
      workingOrderId: brandWorkingOrderId(billId),
      provider: "fake",
      paymentRef,
      amount: decimal("5.00"),
      settledAt: MADE_AT,
    }),
  );
  const alone = venue()
    .db.select()
    .from(payments)
    .where(eq(payments.paymentRef, paymentRef))
    .get()!;
  expect(await learnOf(alone.id, [listed("5.00")])).toEqual([]);
  expect(flags()).toEqual([]);
  expect(
    venue().db.select().from(paymentRefunds).where(eq(paymentRefunds.paymentId, alone.id)).all(),
  ).toEqual([]);
});
