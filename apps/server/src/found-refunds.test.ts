import { bookedParty } from "./testing/booked-party.js";
import { randomUUID } from "node:crypto";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { eq, sql } from "drizzle-orm";
import { deferredCloseKit } from "./testing/deferred-close-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import * as filing from "./invoice-correction-alerts.js";
import { beforeEach, expect, it, vi } from "vitest";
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
import {
  adminTillCookie,
  ask,
  chooseFullInvoice,
  giveBackBody,
} from "./testing/full-invoice-give-back.js";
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
    db.run(
      sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt') where name = 'Counter till'`,
    );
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

async function refundWindow(saleId: string) {
  const v = venue();
  const cookie = await inTx(v, (tx) => adminTillCookie(tx, v));
  const reason = await inTx(v, async (tx) => (await listAdjustmentReasons(tx))[0]!.id);
  return { cookie, reason, url: `/api/transactions/${saleId}/give-back` };
}

function correctedTotals(saleId: string) {
  return venue()
    .db.select({ total: sales.total })
    .from(sales)
    .where(eq(sales.correctsSaleId, saleId))
    .all();
}

it.each([
  { purpose: "dishes", amount: "5.00", returned: "5.00", sent: [], corrected: -500 },
  { purpose: "goodwill", amount: "7.00", returned: "5.00", sent: ["2.00"], corrected: -700 },
  { purpose: "goodwill", amount: "10.00", returned: "5.00", sent: ["5.00"], corrected: -1000 },
  { purpose: "goodwill", amount: "20.00", returned: "20.00", sent: [], corrected: -2000 },
] as const)(
  "corrects $amount for $purpose and sends only the excess after a $returned return",
  async ({ purpose, amount, returned, sent, corrected }) => {
    const v = venue();
    const billId = await seated("Small plate", "Wine", "Wine");
    const cardId = await card(billId, "25.00", purpose === "dishes" ? "2.00" : "0.00");
    const { saleId, id: way } = await steps.tenderOf(cardId);
    await learn(cardId, [listed(returned)]);
    const owed = returned === "5.00" ? 500 : 2000;
    expect(await closedMoney(billId)).toEqual({ kept: 2500 - owed, owed });

    const { cookie, reason, url } = await refundWindow(saleId);
    const view = await send(v.app, cookie, "GET", url);
    expect(view.status).toBe(200);
    expect(view.json.returned).toBe(returned);
    const lines = view.json.lines as { id: string; gross: string }[];
    const plate = lines.find((line) => line.gross === "5.00")!;
    const request = ask(purpose, amount, {
      way,
      ...(purpose === "dishes" ? { lineIds: [plate.id] } : {}),
    });
    expect((await send(v.app, cookie, "POST", url + "/preview", request)).json).toMatchObject({
      returned,
      leftUnderWay: "0.00",
    });
    const body = await giveBackBody(v, cookie, saleId, request, reason);
    const before = v.card.refundCalls.length;
    const result = await send(v.app, cookie, "POST", url, body);
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect(result.json.parts).toMatchObject([
      { state: "completed", returned, amount: sent[0] ?? "0.00" },
    ]);
    expect((await send(v.app, cookie, "POST", url, body)).json).toMatchObject({
      replayed: true,
      parts: result.json.parts,
    });
    expect(v.card.refundCalls.slice(before).map((call) => call.amount)).toEqual(sent);
    expect(correctedTotals(saleId)).toEqual([{ total: corrected }]);
    expect(await closedMoney(billId)).toEqual({ kept: 2500 + corrected, owed: 0 });
    if (purpose === "dishes") {
      const next = ask("dishes", "5.00", {
        way,
        lineIds: [lines.find((line) => line.gross === "10.00")!.id],
      });
      const second = await giveBackBody(v, cookie, saleId, next, reason);
      expect((await send(v.app, cookie, "POST", url, second)).status).toBe(200);
      expect(v.card.refundCalls.slice(before).map((c) => c.amount)).toEqual(["5.00"]);
      expect(await closedMoney(billId)).toEqual({ kept: 1500, owed: 0 });
    }
  },
);

it.each([
  ["cash", "5.00"],
  ["card", "5.00"],
  ["cash", "12.00"],
  ["card", "12.00"],
])("refuses a stale zero payout on %s after %s returned", async (method, returned) => {
  const v = venue();
  const bill = await seated("Wine box");
  const paid = await card(bill, "25.00");
  const { saleId, id } = await steps.tenderOf(paid);
  await learn(paid, [listed(returned)]);
  const { cookie, reason, url } = await refundWindow(saleId);
  const request = ask(
    "goodwill",
    "5.00",
    method === "cash" ? { way: "cash", cashInstead: true } : { way: id },
  );
  const preview = () => giveBackBody(v, cookie, saleId, request, reason);
  const first = await preview();
  const second = await preview();
  const before = v.card.refundCalls.length;
  expect((await send(v.app, cookie, "POST", url, first)).status).toBe(200);
  const reread = (await send(v.app, cookie, "GET", url)).json;
  expect(reread.unpaidIds).toEqual([expect.any(String)]);
  expect(await send(v.app, cookie, "POST", url, second)).toMatchObject({
    status: 409,
    json: { code: "give_back.changed" },
  });
  expect(v.card.refundCalls).toHaveLength(before);
  expect(correctedTotals(saleId)).toEqual([{ total: -500 }]);
  expect(await closedMoney(bill)).toEqual({
    kept: returned === "5.00" ? 2000 : 1300,
    owed: returned === "5.00" ? 0 : 700,
  });
});

const brokenRecords = {
  ok: false,
  checked: 1,
  issues: [{ code: "predecessor-hash-mismatch", params: {} }],
} as Awaited<ReturnType<typeof advanceVenue.venue.backend.checkIntegrity>>;

it.each(["cash", "difference", "declined", "plain"] as const)(
  "keeps the earlier return separate for %s",
  async (mode) => {
    const v = venue();
    const bill = await seated("Side", "Bottle of wine", "Side");
    const paid = await card(bill, "25.00");
    await payInCash(bill, "9.00");
    const { saleId, id } = await steps.tenderOf(paid);
    await learn(paid, [listed("5.00")]);
    const { cookie, reason, url } = await refundWindow(saleId);
    const drawer = () => v.db.all(sql`select id from print_jobs where kind = 'drawer'`);
    const before = drawer();
    const calls = v.card.refundCalls.length;
    using integrity = vi.spyOn(v.backend, "checkIntegrity");
    if (mode === "plain") integrity.mockResolvedValue(brokenRecords);
    if (mode === "declined") v.card.scriptNextRefund({ made: "failed", answer: "made" });
    const request = ask(
      "goodwill",
      mode === "declined" || mode === "difference" ? "7.00" : mode === "plain" ? "18.50" : "5.00",
      {
        ...(mode === "cash" || mode === "difference"
          ? { way: "cash", cashInstead: true as const }
          : { way: id }),
      },
    );
    const body = await giveBackBody(v, cookie, saleId, request, reason);
    const result = await send(v.app, cookie, "POST", url, body);
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect(result.json.underWay).toBeNull();
    if (mode === "cash" || mode === "difference")
      expect((await send(v.app, cookie, "POST", url, body)).json).toMatchObject({ replayed: true });
    if (mode === "difference") {
      expect(result.json.parts).toMatchObject([{ state: "completed", cashGiven: "2.00" }]);
      expect(await closedMoney(bill)).toEqual({ kept: 2700, owed: 0 });
      return;
    }
    expect(drawer()).toEqual(before);
    expect(v.card.refundCalls.slice(calls).map((c) => c.amount)).toEqual(
      mode === "cash" ? [] : [mode === "plain" ? "18.50" : "2.00"],
    );
    expect(correctedTotals(saleId)).toEqual(mode === "cash" ? [{ total: -500 }] : []);
    if (mode === "plain") {
      integrity.mockRestore();
      const lines = (await send(v.app, cookie, "GET", url)).json.lines as {
        id: string;
        gross: string;
      }[];
      const line = lines.find((l) => l.gross === "6.00")!;
      const dish = ask("dishes", "6.00", { way: id, lineIds: [line.id] });
      const next = await giveBackBody(v, cookie, saleId, dish, reason);
      expect((await send(v.app, cookie, "POST", url, next)).status).toBe(200);
      expect(v.card.refundCalls.slice(calls).map((c) => c.amount)).toEqual(["18.50", "1.00"]);
      expect(correctedTotals(saleId)).toEqual([{ total: -600 }]);
      expect(await closedMoney(bill)).toMatchObject({ owed: 1850 });
    }
  },
);

it("returns the tip alone and still files the covered correction", async () => {
  const v = venue();
  const { cardId } = await tipped();
  const { saleId, id: way } = await steps.tenderOf(cardId);
  await learn(cardId, [listed("5.00")]);
  const { cookie, reason } = await refundWindow(saleId);
  const request = ask("goodwill", "5.00", { way, extra: "2.00" });
  const body = await giveBackBody(v, cookie, saleId, request, reason);
  const before = v.card.refundCalls.length;
  const result = await send(v.app, cookie, "POST", `/api/transactions/${saleId}/give-back`, body);
  expect(v.card.refundCalls.slice(before).map((c) => c.amount)).toEqual(["2.00"]);
  expect(result.json.underWay).toBeNull();
  expect(correctedTotals(saleId)).toEqual([{ total: -500 }]);
});

it.each(["before", "during", "split", "cash", "final card", "plain after credit", "booking"])(
  "credits the deposit and final receipt (%s)",
  async (when) => {
    const v = venue();
    const options = { amount: "10.00", dishes: ["Wine box", "Wine"] };
    const party = when === "booking" && (await bookedParty(advanceVenue, "Set dinner", options));
    const bill = party ? party.billId : await seated("Wine box");
    if (party) {
      const body = { submissionId: randomUUID(), advanceSaleId: party.advanceSaleId };
      const route = `/api/working-orders/${bill}/booking-payments`;
      expect((await send(v.app, v.cookie, "POST", route, body)).status).toBe(200);
    }
    const deposit = await cardDeposit(bill, "10.00", "reader");
    const finalCard = await card(bill, "15.00");
    const { saleId, id: way } = await steps.tenderOf(finalCard);
    const [first] = await v.db.select().from(tenders).where(eq(tenders.saleId, deposit));
    const discover = () => learn(first!.billPaymentId!, [listed("5.00")]);
    const { cookie, reason, url } = await refundWindow(saleId);
    const destination = when === "cash" ? { way: "cash", cashInstead: true as const } : { way };
    const preview = (amount: string) =>
      send(v.app, cookie, "POST", url + "/preview", ask("goodwill", amount, { way }));
    const press = async (amount: string) => {
      const request = ask("goodwill", amount, destination);
      const body = await giveBackBody(v, cookie, saleId, request, reason);
      const result = await send(v.app, cookie, "POST", url, body);
      expect(result.status, JSON.stringify(result.json)).toBe(200);
      return result.json;
    };
    const start = v.card.refundCalls.length;
    if (party) {
      await discover();
      expect((await preview("20.00")).status).toBe(400);
      expect((await preview("15.00")).status).toBe(200);
      return;
    }
    if (when === "plain after credit") {
      await discover();
      await press("16.00");
      using check = vi.spyOn(v.backend, "checkIntegrity");
      check.mockResolvedValue(brokenRecords);
      await press("4.00");
      check.mockRestore();
      const request = ask("goodwill", "4.00", { way: "cash", cashInstead: true });
      const next = await send(v.app, cookie, "POST", url + "/preview", request);
      expect(next.status).toBe(200);
      expect(next.json.returned).toBeUndefined();
      return;
    }
    if (when === "final card") {
      expect((await press("5.00")).underWay).toBeNull();
      await learn(finalCard, [listed("7.00")]);
      expect((await press("4.00")).underWay).toBeNull();
      expect(correctedTotals(deposit)).toEqual([]);
      expect(correctedTotals(saleId)).toEqual([{ total: -500 }, { total: -400 }]);
      return;
    }
    if (when === "during") {
      expect((await press("20.00")).underWay).toMatchObject({ left: "5.00", moneyBack: "15.00" });
      await discover();
      await filing.sweepInvoiceCorrections(
        { ...v, admission: testTradingAdmission() },
        v.clock.now().instant,
      );
    } else {
      await discover();
      for (const amount of ["5.00", "18.00"]) expect((await preview(amount)).status).toBe(200);
      if (when === "split") {
        expect((await press("15.00")).underWay).toBeNull();
        expect((await press("5.00")).underWay).toBeNull();
      } else {
        expect((await press("20.00")).parts).toMatchObject([
          { state: "completed", returned: "5.00", amount: "15.00" },
        ]);
      }
    }
    expect(v.card.refundCalls.slice(start).map((c) => c.amount)).toEqual(
      when === "cash" ? [] : when === "split" ? ["10.00", "5.00"] : ["15.00"],
    );
    expect((await send(v.app, cookie, "GET", url)).json.underWay).toBeNull();
    const corrections = (id: string) =>
      v.db.select().from(sales).where(eq(sales.correctsSaleId, id)).all();
    const credit = { total: -1000, vatBreakdown: [{ base: "-9.09", tax: "-0.91" }] };
    expect(corrections(deposit)).toMatchObject([credit]);
    expect(corrections(saleId)).toMatchObject(
      when === "split"
        ? [
            { total: -1500, vatBreakdown: [{ base: "-13.64", tax: "-1.36" }] },
            { total: 500, vatBreakdown: [{ base: "4.55", tax: "0.45" }] },
          ]
        : [credit],
    );
    expect(await closedMoney(bill)).toMatchObject({ owed: 0 });
  },
);

it("counts the deferred balance as paid when refunding a dish", async () => {
  const v = venue();
  const bill = await seated("Small plate", "Wine", "Wine");
  const paid = await card(bill, "15.00");
  const kit = deferredCloseKit(v, v.zoneId);
  const party = v.db.select().from(workingOrders).where(eq(workingOrders.id, bill)).get()!.partyId;
  await kit.close(await kit.requestFor(bill, "25.00", party, { partyFinish: null }));
  const { saleId, id: way } = await steps.tenderOf(paid);
  const { cookie, url } = await refundWindow(saleId);
  const view = await send(v.app, cookie, "GET", url);
  const plate = (view.json.lines as { id: string; gross: string }[]).find(
    (line) => line.gross === "5.00",
  )!;
  const request = ask("dishes", "5.00", { way, lineIds: [plate.id] });
  expect(await send(v.app, cookie, "POST", url + "/preview", request)).toMatchObject({
    status: 200,
    json: { leftUnderWay: "0.00" },
  });
});

it.each([
  ["24.00", "19.00"],
  ["25.00", "20.00"],
])("replays the cash paid for a %s correction", async (amount, cashGiven) => {
  const v = venue();
  const paid = await card(await seated("Wine box"), "25.00");
  const { saleId } = await steps.tenderOf(paid);
  await learn(paid, [listed("5.00")]);
  const { cookie, reason } = await refundWindow(saleId);
  const request = ask("goodwill", amount, { cashInstead: true, cashAmount: "20.00" });
  const body = await giveBackBody(v, cookie, saleId, request, reason);
  const press = () => send(v.app, cookie, "POST", `/api/transactions/${saleId}/give-back`, body);
  const first = await press();
  expect(first.json.parts).toMatchObject([{ cashGiven }]);
  expect((await press()).json).toMatchObject({ replayed: true, parts: first.json.parts });
});

it.each([
  ["7.00", "2.00", -700, "0.00"],
  ["5.00", "0.00", -500, "0.00"],
  ["5.00", "0.00", -500, "2.00"],
] as const)(
  "recovers a %s correction with %s back (total %i, extra %s) after filing was interrupted",
  async (amount, moneyBack, total, extra) => {
    const v = venue();
    const paid =
      extra === "0.00" ? await card(await seated("Wine box"), "25.00") : (await tipped()).cardId;
    const { saleId, id: way } = await steps.tenderOf(paid);
    await learn(paid, [listed("5.00")]);
    const { cookie, reason, url } = await refundWindow(saleId);
    const request = ask("goodwill", amount, { way, extra });
    const body = await giveBackBody(v, cookie, saleId, request, reason);
    using interrupted = vi
      .spyOn(filing, "fileCorrectionAutomatically")
      .mockRejectedValueOnce(new Error("interrupted"));
    const result = await send(v.app, cookie, "POST", url, body);
    expect(result.status).toBe(200);
    if (extra !== "0.00")
      expect(result.json.parts).toContainEqual(
        expect.objectContaining({ kind: "extra", amount: extra, state: "completed" }),
      );
    expect(result.json.underWay).toMatchObject({ moneyBack, left: "0.00", covered: "5.00" });
    interrupted.mockRestore();
    const deps = { ...v, admission: testTradingAdmission() };
    await filing.sweepInvoiceCorrections(deps, v.clock.now().instant);
    expect(correctedTotals(saleId)).toEqual([{ total }]);
    const route = `/api/invoice-corrections/${(result.json.underWay as { id: string }).id}`;
    const filed = await send(v.app, cookie, "GET", route);
    expect(filed.json).toMatchObject({ state: "filed", covered: "5.00" });
  },
);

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

it("lets the guest pay again what went back once reopened, and files nothing for it", async () => {
  const { billId, cardId } = await example();
  await learn(cardId, [listed("26.70")]);
  const filed = fiscalRecordCount(venue());
  expect((await reopenInPlace(venue(), billId)).status).toBe(200);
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

it.each(["overpayment", "tip"])("gives back the remaining %s in cash", async (kind) => {
  const v = venue();
  const bill = await seated("Wine box");
  const paid = await card(bill, "25.00", kind === "tip" ? "2.00" : "0.00");
  const { saleId } = await steps.tenderOf(paid);
  if (kind === "tip") {
    await learn(paid, [listed("25.00")]);
  } else {
    expect((await reopenInPlace(v, bill)).status).toBe(200);
    expect((await steps.billDiscount(bill, "15.00")).status).toBe(200);
    await steps.closeReopenedByPrint(bill);
  }
  const { cookie, reason } = await refundWindow(saleId);
  const amount = kind === "tip" ? "2.00" : "15.00";
  const request = ask("extra", amount, { cashInstead: true });
  const body = await giveBackBody(v, cookie, saleId, request, reason);
  const result = await send(v.app, cookie, "POST", `/api/transactions/${saleId}/give-back`, body);
  expect(result.status, JSON.stringify(result.json)).toBe(200);
  expect(result.json.parts).toMatchObject([{ kind: "extra", state: "completed", amount }]);
  const after = await send(v.app, cookie, "GET", `/api/transactions/${saleId}/give-back`);
  expect(after.json.extraPaid).toBe("0.00");
});
