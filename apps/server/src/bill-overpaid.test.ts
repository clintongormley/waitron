import { returnMoney } from "./return-money-alert.js";
import { TORTE } from "./testing/venue-dessert.js";
import { Hono } from "hono";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { mountOrdersApi } from "./orders-api.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { printedLines } from "./testing/decode-ticket.js";
import { overpaidBillAlertSource } from "./alert-sources.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  correctivesOf,
  activityLog,
  billPayments,
  printJobs,
  refunds,
  sales,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createProduct } from "@waitron/menu";
import { readReceiptPayments } from "./receipt-payments.js";
import { personHolding } from "./testing/session-holding.js";
import { startManagementSession } from "@waitron/identity";
import { keepOverpaidAsTip } from "./bill-overpaid.js";
import { AppError, centsToDecimal, jobOrigin, saleId as brandSaleId } from "@waitron/shared";
import {
  findPaymentByBillPayment,
  payments,
  recordRefund,
  type RefundAnswer,
} from "@waitron/payments";
import { liftPaymentGuard } from "@waitron/payments/src/testing/lift-payment-guard.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { clockAtIso, closeBillOnNextDay, filedFor } from "./testing/later-sale-date-fixture.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { listOpenIncidents, markIncidentHandled } from "@waitron/core";
import { raiseExcessRefunds } from "./bill-refund-alerts.js";
import { excessRefunds } from "./closed-bill-money.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { parseTransactionsQuery } from "./find-bill-query.js";
import { readFindBill } from "./find-bill-bills.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState, readPartyBillIds } from "./bill-editing.js";
import { numberBill } from "./testing/bill-identities.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import { offerProducts } from "./testing/zone-offers.js";
import { zeroBillHoldingMoney } from "./testing/zero-bill-holding-money.js";
import {
  strandedPending,
  fiscalRecordCount,
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  refundAsManager,
  send,
  seatedWith,
  statusOf,
  takeCashContribution,
  takeContribution,
  tendersOfBill,
  type BillVenue,
} from "./testing/bill-venue.js";
import { advanceBills } from "./testing/advance-bills.js";
import { saleOf } from "./testing/full-invoice-give-back.js";
import { expectRepeated } from "./testing/give-back-repeat.js";
import { reissue } from "./testing/reissued-receipt.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import {
  openedAt,
  storeCash,
  changeThenPress,
  expectClosedByButton,
  pressClose,
} from "./testing/exactly-paid-fixture.js";
import "./errors.js";

let venue: BillVenue;
let coffee: string;
let water: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db, { dayCutover: "04:00" });
    ({ coffee, water } = await inTx(venue, async (tx) => {
      const [{ categoryId }] = await tx.all<{ categoryId: string }>(
        sql`select category_id as categoryId from products where name = 'Croquettes'`,
      );
      const product = async (name: string, customer: string, unitPrice: string) =>
        (
          await createProduct(tx, {
            categoryId: categoryId!,
            name,
            customerName: { es: customer },
            kitchenName: name.toUpperCase(),
            pricingUnit: "each",
            unitPrice,
          })
        ).id;
      const ids = [
        await product("Coffee", "Coffee (customer)", "3.00"),
        await product("Water", "Water (customer)", "2.00"),
      ];
      const offers = await offerProducts(tx, { zone: "tables" });
      return { coffee: offers.offerFor(ids[0]!), water: offers.offerFor(ids[1]!) };
    }));
  },
});

const LOST: RefundAnswer = { kind: "uncertain", reason: "timeout" };

function lineIdOf(billId: string, lineNo: number): string {
  const [row] = venue.db.all<{ id: string }>(
    sql`select id from working_order_lines where working_order_id = ${billId} and line_no = ${lineNo}`,
  );
  return row!.id;
}

/** Takes `amount` on the bill by `method`, a card carrying `tip`; answers the payment's id. */
async function take(
  billId: string,
  method: "cash" | "card" | "hand-keyed",
  amount: string,
  tip = "0.00",
  app = venue.app,
  tendered = amount,
) {
  if (method === "cash" && tip !== "0.00") throw new Error("Only a card part takes a tip here");
  const answer = await send(app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: method === "cash" ? "cash" : "card",
    ...(method === "cash"
      ? { tendered }
      : method === "card"
        ? { entry: "reader" }
        : { entry: "manual" }),
    applied: amount,
    tip,
    ...(tip === "0.00" ? {} : { addedTip: tip }),
  });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return (answer.json.payment as { id: string }).id;
}

/**
 * A party's 20.00 bill (two Croquettes, and a 3.00 coffee with `extra`) holding 15.00 received by
 * `method` (18.00 with the coffee), of which one Croquettes, 10.00, is then paid for in cash on a
 * bill of its own: the bill is left owing 5.00 less than it was paid.
 */
async function overpaidBill(
  method: "cash" | "card" | "hand-keyed" = "cash",
  extra = false,
  amounts = [extra ? "18.00" : "15.00"],
  tip = "0.00",
) {
  const party = await seatedWith(venue, "Croquettes", "Croquettes");
  const billId = party.tabId;
  if (extra) expect((await sendDish(party.partyId, billId, coffee)).status).toBe(200);
  const paymentIds: string[] = [];
  for (const amount of amounts) paymentIds.push(await take(billId, method, amount, tip));
  const paymentId = paymentIds[0]!;
  await payForCroquettes(party.partyId, billId);
  return { billId, partyId: party.partyId, paymentId, paymentIds };
}

async function issueBillWhileOpen(billId: string) {
  await printOrderForTest(
    {
      db: venue.db,
      backend: venue.backend,
      clock: venue.clock,
      admission: testTradingAdmission(),
    },
    venue.cfg,
    billId,
    venue.operatorId,
  );
}

/** One Croquettes of line `lineNo`, 10.00, paid for in cash on a bill of its own. */
async function payForCroquettes(partyId: string, billId: string, lineNo = 1) {
  const paid = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/item-payments`,
    {
      submissionId: randomUUID(),
      picks: [{ lineId: lineIdOf(billId, lineNo), quantity: "1" }],
      partyId,
      expectedPartyRevision: await partyRevisionOf(venue, billId),
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
      method: "cash",
      tendered: "10.00",
      applied: "10.00",
      tip: "0.00",
    },
  );
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}

/** Runs `fn` with the signed-in till's profile allowed to print receipts when `prints`. */
async function printingReceipts(prints: boolean, fn: () => Promise<void>) {
  const profileId = venue.db.all<{ id: string }>(
    sql`select device_profile_id as id from devices where id = ${venue.deviceId}`,
  )[0]!.id;
  const original = venue.db.all<{ c: string }>(
    sql`select capabilities as c from device_profiles where id = ${profileId}`,
  )[0]!.c;
  const next = prints
    ? JSON.stringify([...(JSON.parse(original) as string[]), "print-receipt"])
    : original;
  venue.db.run(sql`update device_profiles set capabilities = ${next} where id = ${profileId}`);
  try {
    await fn();
  } finally {
    venue.db.run(
      sql`update device_profiles set capabilities = ${original} where id = ${profileId}`,
    );
  }
}

/** Print the bill, anyway for the dishes not yet served. */
async function printBill(partyId: string, billId: string) {
  return send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/end-meal`, {
    billId,
    expectedPartyRevision: await partyRevisionOf(venue, billId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    submissionId: randomUUID(),
    printAnyway: true,
  });
}

async function balanceOf(billId: string) {
  const answer = await send(
    venue.app,
    venue.cookie,
    "GET",
    `/api/working-orders/${billId}/payments`,
  );
  return answer.json;
}

async function invoicesOf(billId: string): Promise<string[]> {
  const rows = await inTx(venue, (tx) =>
    tx.select({ total: sales.total }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return rows.map(({ total }) => centsToDecimal(total));
}

async function paymentOf(paymentId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ applied: billPayments.applied, tip: billPayments.tip })
      .from(billPayments)
      .where(eq(billPayments.id, paymentId)),
  );
  return { applied: centsToDecimal(row!.applied), tip: centsToDecimal(row!.tip) };
}

/** Keep as tip, as a till showing the bill paid `overpaid` over its total asks for it. */
function keepAsTip(
  billId: string,
  overpaid: string,
  submissionId: string = randomUUID(),
  app = venue.app,
) {
  return send(app, venue.cookie, "POST", `/api/working-orders/${billId}/overpaid/keep-as-tip`, {
    submissionId,
    overpaid,
  });
}

async function closeAfterDecision(billId: string, before = "open") {
  expect(await statusOf(venue, billId)).toBe(before);
  const closed = await pressClose(venue, venue.cookie, billId);
  expect(closed.status, JSON.stringify(closed.json)).toBe(200);
  expect(await statusOf(venue, billId)).toBe("settled");
}

function settledAtOf(billId: string) {
  return venue.db
    .select({ at: workingOrders.settledAt })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId))
    .get()?.at;
}

/** A give-back by the signed-in waiter, who may take payments but not give refunds, with no PIN. */
function giveBack(
  billId: string,
  paymentId: string,
  applied: string,
  submissionId = randomUUID(),
  more: {
    overpaid?: true;
    keptTip?: true;
    cashInstead?: true;
    tip?: string;
    manualConfirmed?: true;
    asManager?: true;
    at?: string;
  } = {},
) {
  return send(
    more.at === undefined ? venue.app : venue.appAt(clockAtIso(more.at)),
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
    {
      submissionId,
      appliedAmount: applied,
      tipAmount: more.tip ?? "0.00",
      overpaid: more.overpaid,
      keptTip: more.keptTip,
      cashInstead: more.cashInstead,
      reason: "Paid more than the bill",
      ...(more.asManager ? { override: { personId: venue.adminId, pin: "1234" } } : {}),
      ...(more.manualConfirmed === undefined ? {} : { manualConfirmed: true }),
    },
  );
}

async function saveDish(partyId: string, billId: string, menuItemId: string) {
  const saved = await send(venue.app, venue.cookie, "PUT", `/api/parties/${partyId}/drafts`, {
    billId,
    draftId: null,
    revision: 0,
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    lines: [{ menuItemId, quantity: "1" }],
  });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  return saved.json.draft as { id: string; revision: number; lines: { id: string }[] };
}

async function sendDish(partyId: string, billId: string, menuItemId: string) {
  return submitDish(partyId, billId, await saveDish(partyId, billId, menuItemId));
}

async function submitDish(
  partyId: string,
  billId: string,
  draft: Awaited<ReturnType<typeof saveDish>>,
) {
  return send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/parties/${partyId}/drafts/${draft.id}/submit`,
    {
      dining: "eat_in",
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevisionOf(venue, billId),
      draftRevision: draft.revision,
      groups: [{ lineIds: [draft.lines[0]!.id], release: "fire" }],
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    },
  );
}

describe("A1515 a bill left owing less than it was paid", () => {
  it("a bill left owing less than it was paid issues nothing", async () => {
    const { billId } = await overpaidBill();

    expect(await balanceOf(billId)).toMatchObject({
      status: "open",
      total: "10.00",
      received: "15.00",
      overpaid: "5.00",
    });
    expect(await invoicesOf(billId)).toEqual([]);
  });

  it("refuses to keep the excess using the original payment's submission ID", async () => {
    const { billId, paymentId } = await overpaidBill();
    const [payment] = await inTx(venue, (tx) =>
      tx
        .select({ submissionId: billPayments.submissionId })
        .from(billPayments)
        .where(eq(billPayments.id, paymentId)),
    );

    expect(await keepAsTip(billId, "5.00", payment!.submissionId)).toEqual({
      status: 409,
      json: { code: "submission.id_reused", params: { submissionId: payment!.submissionId } },
    });
    expect(await paymentOf(paymentId)).toEqual({ applied: "15.00", tip: "0.00" });
    expect(await invoicesOf(billId)).toEqual([]);
  });

  it.each(["charge", "refund"])(
    "waits for a card %s before holding the confirmed excess",
    async (kind) => {
      const { billId, paymentId } = await overpaidBill("card");
      const submission = randomUUID();
      const refund = () => giveBack(billId, paymentId, "2.00", submission);
      const pending = kind === "charge" ? await strandedPending(venue, billId, 200) : undefined;
      if (!pending) {
        venue.card.scriptNextRefund({ made: "completed", answer: LOST });
        expect((await refund()).json).toMatchObject({ refund: { state: "pending" } });
      }
      const close = async () => (await closeBillOnNextDay(venue, billId)).outcome.kind;
      const held = () =>
        venue.db.all(
          sql`select sum(held) as cents from bill_payments where working_order_id = ${billId}`,
        );
      await expect(close()).rejects.toMatchObject({
        code: kind === "charge" ? "order.payment_in_flight" : "bill.refund_in_progress",
      });
      expect(await invoicesOf(billId)).toEqual([]);
      expect(held()).toEqual([{ cents: 0 }]);
      if (pending) {
        await inTx(venue, (tx) =>
          tx
            .update(billPayments)
            .set({ state: "received", receivedAt: new Date().toISOString() })
            .where(eq(billPayments.id, pending)),
        );
      } else {
        expect((await refund()).json).toMatchObject({ refund: { state: "completed" } });
      }
      expect(await close()).toBe("issued");
      expect(await close()).toBe("not_due");
      expect(await invoicesOf(billId)).toEqual(["10.00"]);
      expect(held()).toEqual([{ cents: kind === "charge" ? 700 : 300 }]);
    },
  );

  it.each(["keep", "hold"])(
    "returns the full 5.00 to the 12.00 card after %s despite later cash",
    async (decision) => {
      const { tabId: billId, partyId } = await seatedWith(venue, "Croquettes", "Croquettes");
      const card = await take(billId, "card", "12.00");
      await take(billId, "cash", "3.00");
      await payForCroquettes(partyId, billId);
      if (decision === "keep") expect((await keepAsTip(billId, "5.00")).status).toBe(200);
      else expect((await closeBillOnNextDay(venue, billId)).outcome.kind).toBe("issued");
      if (decision === "keep") await closeAfterDecision(billId);
      const before = fiscalRecordCount(venue, billId);
      const result =
        decision === "keep"
          ? await giveBack(billId, card, "0.00", randomUUID(), {
              keptTip: true,
              tip: "5.00",
              asManager: true,
            })
          : await giveBack(billId, card, "5.00", randomUUID(), { overpaid: true, asManager: true });
      expect(result.json).toMatchObject({ refund: { state: "completed" } });
      expect(await balanceOf(billId)).toMatchObject({
        received: "10.00",
        outstanding: "0.00",
        overpaid: "0.00",
        tips: "0.00",
      });
      expect(await invoicesOf(billId)).toEqual(["10.00"]);
      expect(fiscalRecordCount(venue, billId)).toBe(before);
    },
  );

  it.each(["cash", "card"] as const)(
    "returns each share by %s when no payment can hold the excess alone",
    async (method) => {
      const { billId, paymentIds } = await overpaidBill("card", false, ["8.00", "6.00", "5.00"]);
      expect((await keepAsTip(billId, "9.00")).status).toBe(200);
      expect(await Promise.all(paymentIds.map(paymentOf))).toEqual([
        { applied: "0.00", tip: "8.00" },
        { applied: "5.00", tip: "1.00" },
        { applied: "5.00", tip: "0.00" },
      ]);
      const balance = await balanceOf(billId);
      expect(balance).toMatchObject({
        timeZone: "Europe/Madrid",
        keeps: [{ by: "Anna", at: expect.any(String), amount: "9.00" }],
        payments: [
          { id: paymentIds[0], by: "Anna", keptTip: "8.00" },
          { id: paymentIds[1], by: "Anna", keptTip: "1.00" },
          { id: paymentIds[2], by: "Anna" },
        ],
      });
      expect(balance.refundDestinations).toEqual({
        overpaid: [],
        keptTip: [
          {
            method: "cash",
            maximum: "9.00",
            available: true,
            reason: null,
            shares: [
              { paymentId: paymentIds[0], amount: "8.00" },
              { paymentId: paymentIds[1], amount: "1.00" },
            ],
          },
          destination(paymentIds[0]!, "card", "8.00"),
          destination(paymentIds[1]!, "card", "1.00"),
          {
            method: "outside_waitron",
            maximum: "9.00",
            available: true,
            reason: null,
            shares: [
              { paymentId: paymentIds[0], amount: "8.00" },
              { paymentId: paymentIds[1], amount: "1.00" },
            ],
          },
        ],
      });
      for (const [i, tip] of ["8.00", "1.00"].entries()) {
        const paid = await giveBack(billId, paymentIds[i]!, "0.00", randomUUID(), {
          keptTip: true,
          tip,
          ...(method === "cash" ? { cashInstead: true as const } : {}),
          asManager: true,
        });
        expect(paid.json).toMatchObject({
          refund: { state: "completed", ...(method === "cash" ? { method } : {}) },
        });
      }
      expect(await balanceOf(billId)).not.toHaveProperty("refundDestinations");
    },
  );

  it("holds all the excess on the card that can cover it", async () => {
    const { billId, paymentIds } = await overpaidBill("card", false, ["12.00", "3.00"]);
    expect((await closeBillOnNextDay(venue, billId)).outcome.kind).toBe("issued");
    expect(await balanceOf(billId)).toMatchObject({
      overpaid: "5.00",
      received: "10.00",
      payments: [
        { id: paymentIds[0], held: "5.00", refundableWithoutOwing: "5.00" },
        { id: paymentIds[1], refundableWithoutOwing: "0.00" },
      ],
    });
    expect(await balanceOf(billId)).toMatchObject({
      payments: [expect.anything(), expect.not.objectContaining({ held: expect.anything() })],
    });
    expect(
      (
        await giveBack(billId, paymentIds[0]!, "3.00", randomUUID(), {
          overpaid: true,
          asManager: true,
        })
      ).status,
    ).toBe(200);
    expect(await balanceOf(billId)).toMatchObject({
      received: "10.00",
      outstanding: "0.00",
      overpaid: "2.00",
    });
  });

  it.each([
    ["cash", "5.00"],
    ["cash", "10.00"],
    ["card", "5.00"],
    ["card", "10.00"],
  ] as const)(
    "uses the hold after an ordinary %s refund of %s and any repayment",
    async (method, amount) => {
      const { billId, paymentId } = await overpaidBill(method);
      const { closedAt } = await closeBillOnNextDay(venue, billId);
      const approver = { personId: venue.adminId, pin: "1234" };
      expect(await reopenInPlace(venue, billId, { approver })).toMatchObject({ status: 200 });
      expect(
        await giveBack(billId, paymentId, amount, randomUUID(), {
          asManager: true,
          at: closedAt.toISOString(),
        }),
      ).toMatchObject({ status: 200 });
      if (amount === "10.00") {
        expect(await balanceOf(billId)).toMatchObject({ outstanding: "5.00", overpaid: "0.00" });
        await take(billId, "cash", "5.00");
      } else await closeAfterDecision(billId);
      expect(await balanceOf(billId)).toMatchObject({
        status: "settled",
        outstanding: "0.00",
        overpaid: "0.00",
      });
      expect(
        await giveBack(billId, paymentId, "5.00", randomUUID(), {
          asManager: true,
          at: closedAt.toISOString(),
          overpaid: true,
        }),
      ).toMatchObject({ status: 409, json: { code: "bill.overpaid_changed" } });
      expect(await keepAsTip(billId, "5.00")).toMatchObject({
        status: 409,
        json: { code: "working_order.not_open" },
      });
      expect(await balanceOf(billId)).toMatchObject({ tips: "0.00" });
    },
  );

  it.each([
    ["cash", false, ["50.00"], false],
    ["card", false, ["50.00"], false],
    ["cash", false, ["40.00", "10.00"], false],
    ["card", false, ["40.00", "10.00"], false],
    ["cash", false, ["10.00"], true],
    ["card", false, ["10.00"], true],
    ["card", true, [], false],
    ["cash", true, [], false],
  ] as const)(
    "uses day-close money once after adding dishes (%s, partial %s, refunds %j)",
    async (method, partial, returns, separate) => {
      const { partyId, tabId: billId } = await seatedWith(venue, "Octopus", "Octopus", "Steak");
      // A second bill keeps the table open for orders after the first bill closes.
      const sibling = await inTx(venue, async (tx) => {
        const row = await seedWorkingOrder(tx, { source: "dashboard", partyId });
        await numberBill(tx, row.id, partyId);
        return row.id;
      });
      await saveDish(partyId, sibling, coffee);
      if (separate) await take(billId, method, "40.00");
      const paymentId = await take(billId, method, separate ? "10.00" : "50.00");
      const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 3);
      expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
      const { outcome, closedAt } = await closeBillOnNextDay(venue, billId);
      if (outcome.kind !== "issued") throw new Error(outcome.kind);
      const approver = { personId: venue.adminId, pin: "1234" };
      expect(await reopenInPlace(venue, billId, { approver })).toMatchObject({ status: 200 });
      const old = await balanceOf(billId);
      const add = async (item: string) => {
        const result = await sendDish(partyId, billId, item);
        expect(result.status, JSON.stringify(result.json)).toBe(200);
      };
      const remaining = !partial ? "0.00" : "5.00";
      const filter = parseTransactionsQuery(
        new URLSearchParams({ preset: "any", type: "overpaid" }),
      );
      const rows = async () =>
        (await inTx(venue, (tx) => readFindTransactions(tx, filter))).rows.filter(
          (row) => row.workingOrderId === billId,
        );
      if (!partial) {
        await printingReceipts(true, () =>
          changeThenPress(venue, billId, () => add(venue.offerFor("Croquettes"))),
        );
      } else {
        await add(coffee);
        await add(water);
        expect(await balanceOf(billId)).toMatchObject({
          status: "open",
          received: "50.00",
          overpaid: remaining,
        });
        expect(await rows()).toMatchObject([{ amount: remaining }]);
        expect
          .soft(await inTx(venue, (tx) => readFindBill(tx, billId)))
          .toMatchObject({ paid: "50.00" });
        const openAlerts = await inTx(venue, (tx) =>
          overpaidBillAlertSource().read({ tx, now: closedAt }),
        );
        expect(openAlerts.find((a) => a.key === "bill.overpaid")).toMatchObject({
          params: { billIds: expect.arrayContaining([billId]) },
        });
        await printingReceipts(true, () =>
          settledBillSteps(() => venue).closeReopenedByPrint(billId),
        );
      }
      expect(await balanceOf(billId)).toMatchObject({
        status: "settled",
        outstanding: "0.00",
        overpaid: remaining,
      });
      const stale = await send(
        venue.app,
        venue.cookie2,
        "POST",
        `/api/working-orders/${billId}/reopen`,
        {
          expectedRevision: old.revision,
          approver,
        },
      );
      expect(stale).toMatchObject({ status: 409, json: { code: "working_order.out_of_date" } });
      const corrections = await venue.db
        .select({ total: sales.restatedTotal, vat: sales.restatedVatBreakdown })
        .from(sales)
        .where(eq(sales.restatesSaleId, outcome.saleId));
      expect(corrections).toEqual(
        !partial
          ? [{ total: 5000, vat: [{ rate: "10.00", base: "45.45", tax: "4.55" }] }]
          : [{ total: 4500, vat: [{ rate: "10.00", base: "40.91", tax: "4.09" }] }],
      );
      const [job] = await venue.db
        .select({ payload: printJobs.payload })
        .from(printJobs)
        .innerJoin(sales, eq(sales.id, printJobs.saleId))
        .where(eq(sales.restatesSaleId, outcome.saleId));
      const lines = printedLines(job!.payload).map((line) => line.trim().replace(/\s+/g, " "));
      const labels = receiptLabelsFor("es-ES");
      expect.soft(lines.filter((line) => line.startsWith(labels.owed))).toEqual([]);
      expect.soft(await balanceOf(billId)).toMatchObject({ received: partial ? "45.00" : "50.00" });
      if (separate)
        expect
          .soft(lines)
          .toEqual(
            expect.arrayContaining([`${labels[method]} 40,00 €`, `${labels[method]} 10,00 €`]),
          );
      else if (!partial) expect.soft(lines).toContain(`${labels[method]} 50,00 €`);
      const now = new Date(closedAt.getTime() + 60_000);
      const alerts = await inTx(venue, (tx) => overpaidBillAlertSource().read({ tx, now }));
      const ids = alerts.find((a) => a.key === "bill.overpaid")?.params.billIds ?? [];
      if (partial) expect(ids).toContain(billId);
      else expect(ids).not.toContain(billId);
      expect(await rows()).toMatchObject(!partial ? [] : [{ amount: remaining }]);
      const refund = (amount: string) =>
        giveBack(billId, paymentId, amount, randomUUID(), {
          overpaid: true,
          asManager: true,
          at: now.toISOString(),
        });
      expect(await refund("10.00")).toMatchObject({ json: { code: "bill.overpaid_changed" } });
      if (partial) {
        expect((await refund("5.00")).status).toBe(200);
        expect(await rows()).toEqual([]);
        expect(await balanceOf(billId)).toMatchObject({
          received: "45.00",
          outstanding: "0.00",
          overpaid: "0.00",
        });
      }
      for (const amount of returns) {
        const answer = await giveBack(billId, paymentId, amount, randomUUID(), {
          at: now.toISOString(),
          asManager: true,
        });
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      }
      const after = await inTx(venue, async (tx) => excessRefunds(tx));
      expect(after.some((alert) => alert.paymentId === paymentId)).toBe(false);
      if (!partial)
        expect(await balanceOf(billId)).toMatchObject({
          received: separate ? "40.00" : "0.00",
          overpaid: "0.00",
          outstanding: separate ? "10.00" : "50.00",
        });
    },
  );

  it("returns all the offered cash across payments held at day close", async () => {
    const { billId, paymentIds } = await overpaidBill("cash", false, ["8.00", "6.00", "5.00"]);
    const { outcome, closedAt } = await closeBillOnNextDay(venue, billId);
    expect(outcome.kind).toBe("issued");
    const shares = [
      { paymentId: paymentIds[0]!, amount: "8.00" },
      { paymentId: paymentIds[1]!, amount: "1.00" },
    ];
    expect((await balanceOf(billId)).refundDestinations).toMatchObject({
      overpaid: [
        { method: "cash", maximum: "9.00", shares },
        { method: "outside_waitron", maximum: "9.00", shares },
      ],
    });
    for (const { paymentId, amount } of shares) {
      const answer = await giveBack(billId, paymentId, amount, randomUUID(), {
        at: closedAt.toISOString(),
        overpaid: true,
        asManager: true,
      });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    }
    expect((await balanceOf(billId)).overpaid).toBe("0.00");
  });

  it("leaves a reopened bill out of the dashboard warning after restore", async () => {
    const { billId } = await overpaidBill();
    const { outcome, closedAt } = await closeBillOnNextDay(venue, billId);
    expect(outcome.kind).toBe("issued");
    const approver = { personId: venue.adminId, pin: "1234" };
    expect(await reopenInPlace(venue, billId, { approver })).toMatchObject({ status: 200 });
    const read = () => inTx(venue, (tx) => overpaidBillAlertSource().read({ tx, now: closedAt }));
    const warning = expect.objectContaining({
      code: "bill.overpaid",
      params: expect.objectContaining({ billIds: expect.arrayContaining([billId]) }),
    });
    expect(await read()).toContainEqual(warning);
    venue.db.run(sql`update working_orders set before_restore = 1 where id = ${billId}`);
    expect(await read()).not.toContainEqual(warning);
  });

  it("keeps day-close money on a reopened bill without changing the meal tender", async () => {
    const { billId, paymentId } = await overpaidBill();
    const { outcome } = await closeBillOnNextDay(venue, billId);
    expect(outcome.kind).toBe("issued");
    const tender = await tendersOfBill(venue, billId);
    const approver = { personId: venue.adminId, pin: "1234" };
    expect(await reopenInPlace(venue, billId, { approver })).toMatchObject({ status: 200 });
    expect(await keepAsTip(billId, "5.00")).toMatchObject({ status: 200 });
    await closeAfterDecision(billId);
    expect(await paymentOf(paymentId)).toEqual({ applied: "10.00", tip: "5.00" });
    expect(await tendersOfBill(venue, billId)).toEqual(tender);
    expect(await balanceOf(billId)).toMatchObject({
      status: "settled",
      overpaid: "0.00",
      received: "10.00",
      tips: "5.00",
    });
  });

  it("keeps day-close money and the price of a cancelled dish in one decision", async () => {
    const { billId, paymentId } = await overpaidBill("card", true);
    expect((await closeBillOnNextDay(venue, billId)).outcome.kind).toBe("issued");
    const approver = { personId: venue.adminId, pin: "1234" };
    expect(await reopenInPlace(venue, billId, { approver })).toMatchObject({ status: 200 });
    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 3);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    expect(await keepAsTip(billId, "8.00")).toMatchObject({ status: 200 });
    await closeAfterDecision(billId);
    expect(await paymentOf(paymentId)).toEqual({ applied: "10.00", tip: "8.00" });
    expect(await balanceOf(billId)).toMatchObject({
      status: "settled",
      overpaid: "0.00",
      received: "10.00",
    });
  });

  it.each([
    ["cash", false, ["15.00"], true],
    ["card", true, ["15.00"], true],
    ["card", false, ["12.00", "3.00"], false],
    ["cash", true, ["12.00", "3.00"], false],
    ["card", true, ["12.00", "3.00"], true],
  ] as const)(
    "returns day-close money together with a discount (%s, printed %s, %j, together %s)",
    async (method, printed, amounts, together) => {
      const { billId, paymentIds } = await overpaidBill(method, false, [...amounts]);
      const { outcome, closedAt } = await closeBillOnNextDay(venue, billId);
      expect(outcome.kind).toBe("issued");
      const steps = settledBillSteps(() => venue);
      expect(
        await reopenInPlace(venue, billId, { approver: { personId: venue.adminId, pin: "1234" } }),
      ).toMatchObject({ status: 200 });
      expect(await steps.discountDish(billId, "Croquettes", "2.00")).toMatchObject({ status: 200 });
      if (printed) await printingReceipts(true, () => steps.closeReopenedByPrint(billId));
      const filter = parseTransactionsQuery(
        new URLSearchParams({ preset: "any", type: "overpaid" }),
      );
      const rows = async () =>
        (await inTx(venue, (tx) => readFindTransactions(tx, filter))).rows.filter(
          (row) => row.workingOrderId === billId,
        );
      expect.soft(await rows()).toMatchObject([{ amount: "7.00" }]);
      const alerts = await inTx(venue, (tx) =>
        overpaidBillAlertSource().read({ tx, now: closedAt }),
      );
      expect
        .soft(alerts.find((a) => a.key === "bill.overpaid"))
        .toMatchObject({ params: { billIds: expect.arrayContaining([billId]) } });
      const limits = amounts.length === 1 ? ["7.00"] : ["7.00", "2.00"];
      const destinations = [destination(paymentIds[0]!, "cash", "7.00")];
      if (method === "card") destinations.push(destination(paymentIds[0]!, "card", "7.00"));
      destinations.push(destination(paymentIds[0]!, "outside_waitron", "7.00"));
      if (printed && outcome.kind === "issued") {
        const receipt = await send(
          venue.app,
          venue.cookie,
          "GET",
          `/api/transactions/${outcome.saleId}/give-back`,
        );
        expect(receipt.status, JSON.stringify(receipt.json)).toBe(200);
        expect.soft(receipt.json).toMatchObject({
          extraPaid: "2.00",
          billExtra: { workingOrderId: billId, held: "5.00", overpaid: "7.00", destinations },
        });
      }
      const returns = together ? ["7.00"] : ["4.00", "3.00"];
      expect.soft(await balanceOf(billId)).toMatchObject({
        overpaid: "7.00",
        payments: limits.map((refundableWithoutOwing) => ({ refundableWithoutOwing })),
        refundDestinations: { overpaid: destinations },
      });
      for (const [index, amount] of returns.entries()) {
        const answer = await giveBack(billId, paymentIds[index]!, amount, randomUUID(), {
          at: closedAt.toISOString(),
          overpaid: true,
          asManager: true,
        });
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      }
      if (!printed) await closeAfterDecision(billId);
      expect(await balanceOf(billId)).toMatchObject({
        status: "settled",
        received: "8.00",
        overpaid: "0.00",
        outstanding: "0.00",
      });
      expect(await rows()).toEqual([]);
      expect(
        await giveBack(billId, paymentIds[0]!, "8.01", randomUUID(), { asManager: true }),
      ).toMatchObject({ json: { code: "bill.refund_exceeds_payment" } });
    },
  );

  it("keeps a discount after all day-close money was returned", async () => {
    const { billId, paymentId } = await overpaidBill("cash", false, ["19.00"]);
    const { closedAt } = await closeBillOnNextDay(venue, billId);
    expect(
      await giveBack(billId, paymentId, "9.00", randomUUID(), {
        at: closedAt.toISOString(),
        asManager: true,
        overpaid: true,
      }),
    ).toMatchObject({ status: 200 });
    expect(
      await reopenInPlace(venue, billId, { approver: { personId: venue.adminId, pin: "1234" } }),
    ).toMatchObject({ status: 200 });
    expect(
      await settledBillSteps(() => venue).discountDish(billId, "Croquettes", "2.00"),
    ).toMatchObject({ status: 200 });
    expect(await keepAsTip(billId, "2.00")).toMatchObject({ status: 200 });
    await closeAfterDecision(billId);
    expect(await balanceOf(billId)).toMatchObject({
      status: "settled",
      received: "8.00",
      overpaid: "0.00",
      tips: "2.00",
    });
  });

  it("waits for a pending return before reopening a day-close bill", async () => {
    const { billId, paymentId } = await overpaidBill("card");
    const { closedAt, outcome } = await closeBillOnNextDay(venue, billId);
    venue.card.scriptNextRefund({ made: "completed", answer: LOST });
    const key = randomUUID();
    const refund = () =>
      giveBack(billId, paymentId, "2.00", key, {
        at: new Date(closedAt.getTime() + 60_000).toISOString(),
        overpaid: true,
      });
    expect((await refund()).json).toMatchObject({ refund: { state: "pending" } });
    if (outcome.kind !== "issued") throw new Error(outcome.kind);
    const receipt = async () =>
      (await send(venue.app, venue.cookie, "GET", `/api/transactions/${outcome.saleId}/give-back`))
        .json;
    expect(await receipt()).toMatchObject({ billExtra: { pending: true, destinations: [] } });
    const reopen = () =>
      reopenInPlace(venue, billId, { approver: { personId: venue.adminId, pin: "1234" } });
    expect(await reopen()).toMatchObject({
      status: 409,
      json: { code: "bill.refund_in_progress" },
    });
    expect((await refund()).json).toMatchObject({ refund: { state: "completed" } });
    expect(await receipt()).toMatchObject({ billExtra: { pending: false } });
    expect(await reopen()).toMatchObject({ status: 200 });
    expect(await balanceOf(billId)).toMatchObject({ received: "13.00", overpaid: "3.00" });
  });

  it.each(["keep", "refund"])("finds the undecided balance until staff %s it", async (decision) => {
    const { billId, paymentId } = await overpaidBill("card");
    const { closedAt, outcome } = await closeBillOnNextDay(venue, billId);
    expect(outcome.kind).toBe("issued");
    const at = new Date(closedAt.getTime() + 60_000).toISOString();
    const filter = parseTransactionsQuery(new URLSearchParams({ preset: "any", type: "overpaid" }));
    const rows = async (q = "") =>
      (await inTx(venue, (tx) => readFindTransactions(tx, { ...filter, q }))).rows.filter(
        (row) => row.workingOrderId === billId,
      );
    const reopen = () =>
      reopenInPlace(venue, billId, { approver: { personId: venue.adminId, pin: "1234" } });
    expect(await reopen()).toMatchObject({ status: 200 });
    expect(await balanceOf(billId)).toMatchObject({
      status: "open",
      received: "15.00",
      outstanding: "-5.00",
      overpaid: "5.00",
    });
    expect(await rows("€15.00")).toMatchObject([{ type: "overpaid", amount: "5.00", staff: null }]);
    const previousDay = new Date(closedAt.getTime() - 86400000).toISOString().slice(0, 10);
    expect(await rows()).toMatchObject([{ businessDay: previousDay }]);
    const refund = (amount: string) =>
      giveBack(billId, paymentId, amount, randomUUID(), { at, overpaid: true });
    expect((await refund("2.00")).status).toBe(200);
    expect(
      venue.db.all(
        sql`select tender_id, applied_amount from refunds where bill_payment_id = ${paymentId}`,
      ),
    ).toEqual([{ tender_id: null, applied_amount: 200 }]);
    expect(await balanceOf(billId)).toMatchObject({ received: "13.00", overpaid: "3.00" });
    expect(await rows("€3.00")).toMatchObject([{ type: "overpaid", amount: "3.00" }]);
    if (decision === "keep") {
      expect(
        (await keepAsTip(billId, "3.00", randomUUID(), venue.appAt(clockAtIso(at)))).status,
      ).toBe(200);
      await closeAfterDecision(billId);
      expect(await rows()).toMatchObject([{ type: "tip", amount: "3.00" }]);
    } else {
      expect((await refund("3.00")).status).toBe(200);
      await closeAfterDecision(billId);
      expect(await rows()).toEqual([]);
    }
    expect(await reopen()).toMatchObject({ status: 200 });
    expect(await balanceOf(billId)).toMatchObject({
      received: "10.00",
      outstanding: "0.00",
      overpaid: "0.00",
    });
  });

  it("checks the dashboard amount and trading gates before competing with the till for one tip", async () => {
    const { billId, paymentId } = await overpaidBill();
    await closeBillOnNextDay(venue, billId);
    const { token } = await inTx(venue, (tx) =>
      startManagementSession(tx, { method: "password", personId: venue.adminId }),
    );
    const app = new Hono();
    const admission = testTradingAdmission();
    mountOrdersApi(
      app,
      {
        db: venue.db,
        backend: venue.backend,
        cfg: venue.cfg,
        tradingContext: venue.cfg,
        money: { admission, clock: venue.clock, invoiceEmailAvailable: async () => false },
        invoiceEmailAvailable: async () => false,
      },
      () => {},
    );
    const keep = (overpaid = "5.00") =>
      send(
        app,
        `${MANAGEMENT_COOKIE}=${token}`,
        "POST",
        `/management-api/orders/${billId}/overpaid/keep-as-tip`,
        { submissionId: randomUUID(), overpaid },
      );
    expect(await keep("4.00")).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed" },
    });
    admission.requireRestart();
    expect(await keep()).toMatchObject({
      status: 409,
      json: { code: "venue.time_zone_not_ready" },
    });
    admission.admit();
    const clock = vi
      .spyOn(venue.backend, "refuseUntilRecordable")
      .mockRejectedValueOnce(new AppError("clock.unconfirmed", {}));
    try {
      expect(await keep()).toMatchObject({ status: 409, json: { code: "clock.unconfirmed" } });
    } finally {
      clock.mockRestore();
    }
    const answers = await Promise.all([keep(), keepAsTip(billId, "5.00")]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(await keep()).toMatchObject({ status: 409, json: { code: "bill.overpaid_changed" } });
    expect(await paymentOf(paymentId)).toEqual({ applied: "10.00", tip: "5.00" });
    expect(
      venue.db.all(sql`select amount from bill_kept_tips where bill_payment_id = ${paymentId}`),
    ).toEqual([{ amount: 500 }]);
  });

  it("keeps the excess only after settlement for the signed-in dashboard user", async () => {
    const { billId, paymentId } = await overpaidBill();
    const { token } = await inTx(venue, (tx) =>
      startManagementSession(tx, { method: "password", personId: venue.adminId }),
    );
    const keep = (sessionId: string, personId = venue.adminId) =>
      inTx(venue, (tx) =>
        keepOverpaidAsTip(
          tx,
          { ...venue, admission: testTradingAdmission() },
          { ...venue.cfg, origin: jobOrigin("dashboard") },
          billId,
          randomUUID(),
          { overpaid: centsToDecimal(500) },
          { personId, sessionId },
        ),
      );
    await expect(keep(token)).rejects.toMatchObject({ code: "working_order.not_settled" });
    await closeBillOnNextDay(venue, billId);
    await expect(keep(randomUUID())).rejects.toMatchObject({ code: "management_session.required" });
    const viewer = await personHolding(venue.db, ["report.view"]);
    await expect(keep(token, viewer)).rejects.toMatchObject({
      code: "management_session.required",
    });
    const login = await inTx(venue, (tx) =>
      startManagementSession(tx, { method: "password", personId: viewer }),
    );
    await expect(keep(login.token, viewer)).rejects.toMatchObject({
      code: "authorization.not_permitted",
      params: { permission: "payment.take" },
    });
    expect(await keep(token)).toMatchObject({ overpaid: "0.00" });
    expect(await paymentOf(paymentId)).toEqual({ applied: "10.00", tip: "5.00" });
    expect(
      venue.db.all(sql`select person_id, device_id from activity_log
      where kind = 'bill.overpaid_kept_as_tip' and subject_id = ${billId}`),
    ).toEqual([{ person_id: venue.adminId, device_id: null }]);
    expect(await invoicesOf(billId)).toEqual(["10.00"]);
  });

  it("shows cash held at day close as refundable without printing it as change", async () => {
    const { billId } = await overpaidBill();
    const { outcome } = await closeBillOnNextDay(venue, billId);
    if (outcome.kind !== "issued") throw new Error(outcome.kind);
    const receipt = await inTx(venue, (tx) =>
      readReceiptPayments(tx, brandSaleId(outcome.saleId), billId, true),
    );
    expect.soft(receipt.payments).toMatchObject([{ amount: "10.00", change: "0.00" }]);
    expect(await balanceOf(billId)).toMatchObject({
      payments: [{ refundable: { applied: "15.00" }, refundableWithoutOwing: "5.00" }],
    });
  });

  it.each([false, true])(
    "keeps excess cash without issuing twice (day closed: %s)",
    async (dayClosed) => {
      const { billId, paymentId } = await overpaidBill();
      if (dayClosed) expect((await closeBillOnNextDay(venue, billId)).outcome.kind).toBe("issued");

      if (dayClosed) {
        expect(await balanceOf(billId)).toMatchObject({
          status: "settled",
          overpaid: "5.00",
          payments: [{ change: "0.00" }],
        });
      }
      const kept = await keepAsTip(billId, "5.00");

      expect(kept.status, JSON.stringify(kept.json)).toBe(200);
      if (!dayClosed) await closeAfterDecision(billId);
      expect(await paymentOf(paymentId)).toEqual({ applied: "10.00", tip: "5.00" });
      expect(await balanceOf(billId)).toMatchObject({ status: "settled", overpaid: "0.00" });
      expect(
        venue.db.all(sql`select kept_by, amount from bill_kept_tips
        where bill_payment_id = ${paymentId}`),
      ).toEqual([{ kept_by: venue.operatorId, amount: 500 }]);
      expect(await invoicesOf(billId)).toEqual(["10.00"]);
    },
  );

  it("keeping excess card money as a tip leaves the bill for Close", async () => {
    const { billId, paymentId } = await overpaidBill("hand-keyed");

    const submissionId = randomUUID();
    const keptAt = venue.clock.now().instant.toISOString();
    const kept = await keepAsTip(billId, "5.00", submissionId, venue.appAt(clockAtIso(keptAt)));

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    expect(kept.json).toMatchObject({ status: "open", overpaid: "0.00" });
    await closeAfterDecision(billId);
    const again = await keepAsTip(billId, "5.00", submissionId);
    expect(again).toEqual({
      status: 409,
      json: { code: "working_order.not_open", params: { workingOrderId: billId } },
    });
    expect(
      venue.db.all(sql`select kept_by, kept_at, amount from bill_kept_tips
      where bill_payment_id = ${paymentId}`),
    ).toEqual([{ kept_by: venue.operatorId, kept_at: keptAt, amount: 500 }]);
    expect(await paymentOf(paymentId)).toEqual({ applied: "10.00", tip: "5.00" });
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(await invoicesOf(billId)).toEqual(["10.00"]);
    const { ticket } = await filedFor(venue, billId);
    const found = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/transactions?preset=any&type=overpaid&q=${encodeURIComponent(ticket.invoiceNumber)}`,
    );
    expect(found.json).toMatchObject({
      total: 1,
      rows: [
        { type: "tip", workingOrderId: billId, invoiceNumber: ticket.invoiceNumber, billNumber: 1 },
      ],
    });
    expect(await tendersOfBill(venue, billId)).toMatchObject([
      { method: "card", amount: 1500, tip: 500, billPaymentId: paymentId },
    ]);
    const [entry] = await inTx(venue, (tx) =>
      tx
        .select()
        .from(activityLog)
        .where(
          and(eq(activityLog.kind, "bill.overpaid_kept_as_tip"), eq(activityLog.subjectId, billId)),
        ),
    );
    expect(entry).toMatchObject({
      personId: venue.operatorId,
      data: { amount: "5.00", payments: [{ billPaymentId: paymentId, amount: "5.00" }] },
    });
  });

  it.each([false, true])(
    "keeping the excess as a tip queues no receipt, whether or not the till may print receipts (may print: %s)",
    async (printsReceipts) => {
      const { billId } = await overpaidBill("card");
      const jobs = () =>
        venue.db.all<{ n: number }>(sql`select count(*) as n from print_jobs`)[0]!.n;
      const before = jobs();
      await printingReceipts(printsReceipts, async () => {
        const kept = await keepAsTip(billId, "5.00");

        expect(kept.status, JSON.stringify(kept.json)).toBe(200);
        await closeAfterDecision(billId);
        expect(await invoicesOf(billId)).toEqual(["10.00"]);
        expect(jobs()).toBe(before);
        // The receipt is its own request, which only a till that may print receipts is answered.
        const receipt = await send(
          venue.app,
          venue.cookie,
          "POST",
          `/api/sales/${billId}/receipt`,
          {},
        );
        expect(receipt.status).toBe(printsReceipts ? 200 : 403);
        expect(jobs()).toBe(printsReceipts ? before + 1 : before);
      });
    },
  );

  it("skips a newer payment that can no longer cover the tip after a refund", async () => {
    const { billId, paymentIds } = await overpaidBill("card", false, ["12.00", "3.00"]);
    const [older, newer] = paymentIds;
    expect((await giveBack(billId, newer!, "2.00")).status).toBe(200);

    const kept = await keepAsTip(billId, "3.00");

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    await closeAfterDecision(billId);
    expect(await paymentOf(newer!)).toEqual({ applied: "3.00", tip: "0.00" });
    expect(await paymentOf(older!)).toEqual({ applied: "9.00", tip: "3.00" });
    expect(await invoicesOf(billId)).toEqual(["10.00"]);
  });

  it("uses the newest payment with enough left for the whole tip", async () => {
    const { billId, paymentIds } = await overpaidBill("card", false, [
      "8.00",
      "4.00",
      "1.00",
      "2.00",
    ]);
    const [oldest, middle, newer, newest] = paymentIds;
    expect((await giveBack(billId, newest!, "2.00")).json).toMatchObject({
      refund: { state: "completed" },
    });

    const kept = await keepAsTip(billId, "3.00");

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    await closeAfterDecision(billId);
    expect(await paymentOf(oldest!)).toEqual({ applied: "8.00", tip: "0.00" });
    expect(await paymentOf(middle!)).toEqual({ applied: "1.00", tip: "3.00" });
    expect(await paymentOf(newer!)).toEqual({ applied: "1.00", tip: "0.00" });
    expect(await paymentOf(newest!)).toEqual({ applied: "2.00", tip: "0.00" });
    expect(await invoicesOf(billId)).toEqual(["10.00"]);
    const [entry] = await inTx(venue, (tx) =>
      tx
        .select({ data: activityLog.data })
        .from(activityLog)
        .where(
          and(eq(activityLog.kind, "bill.overpaid_kept_as_tip"), eq(activityLog.subjectId, billId)),
        ),
    );
    expect(entry!.data).toEqual({
      amount: "3.00",
      payments: [{ billPaymentId: middle, amount: "3.00" }],
    });
  });

  it.each([0, 3000])(
    "does not subtract an earlier ordinary tip refund from a later Keep (clock back %i ms)",
    async (offset) => {
      const { tabId: billId, partyId } = await seatedWith(venue, "Croquettes", "Croquettes");
      const paymentId = await take(billId, "card", "20.00", "2.00");
      const given = await giveBack(billId, paymentId, "0.00", randomUUID(), {
        tip: "2.00",
        at: new Date(Date.now() + offset).toISOString(),
        asManager: true,
      });
      expect(given.json).toMatchObject({ refund: { state: "completed" } });
      expect((await reopenInPlace(venue, billId)).status).toBe(200);
      expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2)).status).toBe(200);
      expect((await keepAsTip(billId, "10.00")).status).toBe(200);
      await closeAfterDecision(billId);
      const listed = await send(venue.app, venue.cookie, "GET", `/api/parties/${partyId}/bills`);
      expect(listed.json).toContainEqual(
        expect.objectContaining({ workingOrderId: billId, keptTip: "10.00" }),
      );
    },
  );

  it("keeps the excess on the newer cash payment before the card", async () => {
    const party = await seatedWith(venue, "Croquettes", "Croquettes");
    const billId = party.tabId;
    const card = await take(billId, "card", "5.00");
    const cash = await take(billId, "cash", "10.00");
    await payForCroquettes(party.partyId, billId);

    const kept = await keepAsTip(billId, "5.00");

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    expect(kept.json).toMatchObject({ status: "open", overpaid: "0.00" });
    await closeAfterDecision(billId);
    expect(await paymentOf(cash)).toEqual({ applied: "5.00", tip: "5.00" });
    expect(await paymentOf(card)).toEqual({ applied: "5.00", tip: "0.00" });
    expect(await invoicesOf(billId)).toEqual(["10.00"]);
  });

  it("keeps the whole excess on cash despite a smaller later card payment and closes once", async () => {
    const party = await seatedWith(venue, "Croquettes", "Croquettes");
    const billId = party.tabId;
    const cash = await take(billId, "cash", "12.00");
    const card = await take(billId, "card", "3.00");
    await payForCroquettes(party.partyId, billId);

    const submissionId = randomUUID();
    const kept = await keepAsTip(billId, "5.00", submissionId);
    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    expect(kept.json).toMatchObject({ status: "open", overpaid: "0.00" });
    await closeAfterDecision(billId);
    expect(await keepAsTip(billId, "5.00", submissionId)).toEqual({
      status: 409,
      json: { code: "working_order.not_open", params: { workingOrderId: billId } },
    });
    const listed = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/parties/${party.partyId}/bills`,
    );
    expect(listed.json).toContainEqual(
      expect.objectContaining({ workingOrderId: billId, keptTip: "5.00" }),
    );
    expect(await paymentOf(card)).toEqual({ applied: "3.00", tip: "0.00" });
    expect(await paymentOf(cash)).toEqual({ applied: "7.00", tip: "5.00" });
    expect(await invoicesOf(billId)).toEqual(["10.00"]);
    const [entry] = await inTx(venue, (tx) =>
      tx
        .select({ data: activityLog.data })
        .from(activityLog)
        .where(
          and(eq(activityLog.kind, "bill.overpaid_kept_as_tip"), eq(activityLog.subjectId, billId)),
        ),
    );
    expect(entry!.data).toEqual({
      amount: "5.00",
      payments: [{ billPaymentId: cash, amount: "5.00" }],
    });
  });

  it("keeps the same excess after a card refund and a dish cancellation", async () => {
    const party = await seatedWith(venue, "Croquettes", "Croquettes");
    const billId = party.tabId;
    expect((await sendDish(party.partyId, billId, coffee)).status).toBe(200);
    const card = await take(billId, "card", "4.00");
    const cash = await take(billId, "cash", "14.00");
    await payForCroquettes(party.partyId, billId);
    expect(await balanceOf(billId)).toMatchObject({ total: "13.00", overpaid: "5.00" });
    expect((await giveBack(billId, card, "3.00")).status).toBe(200);
    const lines = await send(venue.app, venue.cookie, "GET", `/api/working-orders/${billId}/lines`);
    const coffeeLine = (lines.json.lines as { lineNo: number }[]).at(-1)!.lineNo;
    expect(
      (await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, coffeeLine)).status,
    ).toBe(200);
    expect(await balanceOf(billId)).toMatchObject({ total: "10.00", overpaid: "5.00" });

    const confirmed = await keepAsTip(billId, "5.00");
    expect(confirmed.status, JSON.stringify(confirmed.json)).toBe(200);
    expect(confirmed.json).toMatchObject({ status: "open", overpaid: "0.00" });
    await closeAfterDecision(billId);
    expect(await paymentOf(card)).toEqual({ applied: "4.00", tip: "0.00" });
    expect(await paymentOf(cash)).toEqual({ applied: "9.00", tip: "5.00" });
    expect(await invoicesOf(billId)).toEqual(["10.00"]);
  });

  it("a keep as tip sent again after it kept the whole excess without issuing the bill is refused, as nothing is paid over its total", async () => {
    const { billId, partyId, paymentId } = await overpaidBill("card");
    await saveDish(partyId, billId, coffee);
    const submissionId = randomUUID();
    const kept = await keepAsTip(billId, "5.00", submissionId);
    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    expect(kept.json).toMatchObject({ status: "open", overpaid: "0.00" });

    const again = await keepAsTip(billId, "5.00", submissionId);

    expect(again).toEqual({
      status: 409,
      json: { code: "bill.not_overpaid", params: { workingOrderId: billId } },
    });
    expect(await paymentOf(paymentId)).toEqual({ applied: "10.00", tip: "5.00" });
    expect(await statusOf(venue, billId)).toBe("open");
    expect(await invoicesOf(billId)).toEqual([]);
  });

  it("keeps the tip on the later of two card payments received at the same instant", async () => {
    const party = await seatedWith(venue, "Croquettes", "Croquettes");
    const billId = party.tabId;
    const sameInstant = venue.appAt(clockAtIso(new Date().toISOString()));
    const older = await take(billId, "hand-keyed", "8.00", "0.00", sameInstant);
    const newer = await take(billId, "hand-keyed", "7.00", "0.00", sameInstant);
    await payForCroquettes(party.partyId, billId);
    const received = venue.db.all<{ at: string }>(
      sql`select received_at as at from bill_payments where id in (${older}, ${newer})`,
    );
    expect(new Set(received.map(({ at }) => at)).size).toBe(1);

    const kept = await keepAsTip(billId, "5.00");

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    expect(await paymentOf(newer)).toEqual({ applied: "2.00", tip: "5.00" });
    expect(await paymentOf(older)).toEqual({ applied: "8.00", tip: "0.00" });
  });

  it("giving back the excess in cash leaves the bill open for Close", async () => {
    const { billId, paymentId } = await overpaidBill();

    const given = await giveBack(billId, paymentId, "5.00");

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(given.json).toMatchObject({
      refund: { state: "completed" },
      balance: { status: "open" },
    });
    await expectClosedByButton(venue, venue.cookie, billId, given);
    expect(await invoicesOf(billId)).toEqual(["10.00"]);
  });

  it("giving back by connected card leaves the bill open when the refund completes", async () => {
    const { billId, paymentId } = await overpaidBill("card");
    venue.card.scriptNextRefund({ made: "completed", answer: LOST });
    const submissionId = randomUUID();

    const asked = await giveBack(billId, paymentId, "5.00", submissionId);

    expect(asked.status, JSON.stringify(asked.json)).toBe(200);
    expect(asked.json).toMatchObject({ refund: { state: "pending" } });
    expect(await statusOf(venue, billId)).toBe("open");
    expect(await invoicesOf(billId)).toEqual([]);
    expect(await keepAsTip(billId, "5.00")).toEqual({
      status: 409,
      json: { code: "bill.refund_in_progress", params: { workingOrderId: billId } },
    });
    expect(await paymentOf(paymentId)).toEqual({ applied: "15.00", tip: "0.00" });

    const again = await giveBack(billId, paymentId, "5.00", submissionId);

    expect(again.json).toMatchObject({ refund: { state: "completed" } });
    await expectClosedByButton(venue, venue.cookie, billId, again);
    expect(await invoicesOf(billId)).toEqual(["10.00"]);
  });

  it("a waiter without the refund permission gives back the excess with no approver's PIN", async () => {
    const { billId, paymentId } = await overpaidBill();

    const given = await giveBack(billId, paymentId, "5.00");

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(given.json).toMatchObject({ refund: { state: "completed" } });
  });

  it("answers a waiter's resent give-back of the excess as the first, with no refund permission", async () => {
    const { billId, paymentId } = await overpaidBill();
    const submissionId = randomUUID();
    const given = await giveBack(billId, paymentId, "5.00", submissionId);
    expect(given.status, JSON.stringify(given.json)).toBe(200);

    const again = await giveBack(billId, paymentId, "5.00", submissionId);

    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expectRepeated(again, given);
    await closeAfterDecision(billId);
    expect(await invoicesOf(billId)).toEqual(["10.00"]);
  });

  it("keeps an unsent dish on the second bill when the first closes", async () => {
    const { billId, partyId } = await overpaidBill();
    const empty = await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/bills`, {
      expectedPartyRevision: await partyRevisionOf(venue, billId),
    });
    expect(empty.status).toBe(200);
    const second = empty.json.billId as string;
    const draft = await saveDish(partyId, second, coffee);
    expect((await closeBillOnNextDay(venue, billId)).outcome.kind).toBe("issued");
    expect(await statusOf(venue, second)).toBe("open");
    expect((await submitDish(partyId, second, draft)).status).toBe(200);
  });

  it("frees the table with an empty second bill at day close", async () => {
    const { billId, partyId } = await overpaidBill();
    const empty = await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/bills`, {
      expectedPartyRevision: await partyRevisionOf(venue, billId),
    });
    expect(empty.status).toBe(200);
    const { outcome, closedAt } = await closeBillOnNextDay(venue, billId);
    expect(outcome.kind).toBe("issued");
    // One bill's close leaves its table to the day close's last step.
    expect(await newDayCloseJob(venue, { at: closedAt }).pass()).toBeNull();
    expect(await statusOf(venue, empty.json.billId as string)).toBe("abandoned");
    expect(venue.db.all(sql`select state from parties where id = ${partyId}`)).toEqual([
      { state: "closed" },
    ]);
    expect(
      venue.db.all(sql`select table_id from party_tables where party_id = ${partyId}`),
    ).toEqual([]);
  });

  it.each([
    ["cash", "6.00"],
    ["card", "6.00"],
    ["cash", "13.00"],
    ["card", "13.00"],
  ] as const)(
    "returns a tip kept before day close only once with extra %s held on a €%s meal",
    async (method, meal) => {
      async function cancelledDish() {
        const { tabId: billId, partyId } = await seatedWith(
          venue,
          "Croquettes",
          "Croquettes",
          "Croquettes",
        );
        const paymentId = await take(billId, method, "25.00");
        expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 3)).status).toBe(
          200,
        );
        return { billId, partyId, paymentId };
      }
      const { billId, partyId, paymentId } =
        meal === "13.00" ? await cancelledDish() : await overpaidBill(method, true);
      const draft = await saveDish(partyId, billId, coffee);
      expect((await keepAsTip(billId, "5.00")).status).toBe(200);
      expect((await submitDish(partyId, billId, draft)).status).toBe(200);
      if (meal === "13.00")
        expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2)).status).toBe(
          200,
        );
      else await payForCroquettes(partyId, billId, 2);
      expect((await closeBillOnNextDay(venue, billId)).outcome.kind).toBe("issued");
      expect(await balanceOf(billId)).toMatchObject({
        received: meal,
        outstanding: "0.00",
        overpaid: "7.00",
      });
      const tip = { tip: "5.00", asManager: true } as const;
      expect(
        (await giveBack(billId, paymentId, "0.00", randomUUID(), { ...tip, keptTip: true })).status,
      ).toBe(200);
      expect(await balanceOf(billId)).toMatchObject({
        keeps: [{ by: "Anna", amount: "5.00" }],
        payments: [{ refunds: [{ by: "Anna", keptTipAmount: "5.00" }] }],
      });
      expect(await giveBack(billId, paymentId, "0.00", randomUUID(), tip)).toMatchObject({
        status: 422,
        json: { code: "bill.refund_exceeds_payment", params: { tip: "0.00" } },
      });
      expect(
        (
          await giveBack(billId, paymentId, "7.00", randomUUID(), {
            overpaid: true,
            asManager: true,
          })
        ).status,
      ).toBe(200);
      expect(
        (await giveBack(billId, paymentId, meal, randomUUID(), { asManager: true })).status,
      ).toBe(200);
    },
  );

  it("discards the basket on a bill with money and no remaining dishes", async () => {
    const { tabId: billId, partyId } = await seatedWith(venue, "Croquettes");
    await take(billId, "cash", "5.00");
    expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).toMatchObject({
      status: 200,
    });
    await saveDish(partyId, billId, venue.offerFor(TORTE));
    expect((await closeBillOnNextDay(venue, billId)).outcome.kind).toBe("closed_empty");
    const filter = parseTransactionsQuery(new URLSearchParams({ preset: "any", type: "overpaid" }));
    expect(
      (await inTx(venue, (tx) => readFindTransactions(tx, filter))).rows.find(
        (row) => row.workingOrderId === billId,
      ),
    ).toMatchObject({ amount: "5.00" });
    expect(await keepAsTip(billId, "5.00")).toMatchObject({ status: 200 });
    expect(await invoicesOf(billId)).toEqual([]);
    expect(await inTx(venue, (tx) => readBillEditState(tx, billId))).toMatchObject({
      draftId: null,
      editorId: null,
    });
  });

  it("sets aside the extra and discards the morning basket at day close", async () => {
    const { partyId, billId, paymentId } = await overpaidBill();
    await saveDish(partyId, billId, venue.offerFor(TORTE));
    expect((await closeBillOnNextDay(venue, billId)).outcome.kind).toBe("issued");
    expect(await paymentOf(paymentId)).toEqual({ applied: "10.00", tip: "0.00" });
    expect(await inTx(venue, (tx) => readBillEditState(tx, billId))).toMatchObject({
      draftId: null,
      editorId: null,
    });
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(fiscalRecordCount(venue, billId)).toBe(1);
  });

  it.each([
    ["cash", true],
    ["cash", false],
    ["card", true],
    ["card", false],
  ] as const)(
    "returns the meal and the hold once (%s, meal first: %s)",
    async (method, mealFirst) => {
      const { billId, paymentId } = await overpaidBill(method);
      const { outcome, closedAt } = await closeBillOnNextDay(venue, billId);
      expect(outcome.kind).toBe("issued");
      const at = new Date(closedAt.getTime() + 60_000).toISOString();
      for (const meal of [mealFirst, !mealFirst]) {
        const answer = await giveBack(billId, paymentId, meal ? "10.00" : "5.00", randomUUID(), {
          at,
          ...(method === "cash" && { asManager: true }),
          // Once the meal is returned, the hold pays part of it, so nothing is overpaid.
          ...(!meal && !mealFirst && { overpaid: true as const }),
        });
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      }
      expect(
        venue.db.all(sql`select r.applied_amount as amount, r.bill_payment_id as direct,
      t.bill_payment_id as meal from refunds r left join tenders t on t.id = r.tender_id
      where (r.bill_payment_id = ${paymentId} or t.bill_payment_id = ${paymentId})
      and r.state = 'completed' order by r.applied_amount`),
      ).toEqual([
        mealFirst
          ? { amount: 500, direct: null, meal: paymentId }
          : { amount: 500, direct: paymentId, meal: null },
        { amount: 1000, direct: null, meal: paymentId },
      ]);
      const { money } = (await returnMoney(venue.db)) as {
        money: { lines: { orderId: string }[] };
      };
      expect(money.lines.filter((line) => line.orderId === billId)).toMatchObject([
        // A refund off the receipt comes back with the receipt, so the warning leaves it out.
        ...(mealFirst
          ? []
          : [{ cents: 500, refunded: true, orderLabel: expect.stringMatching(/^Table s/) }]),
        {
          id: paymentId,
          cents: 500,
          refunded: false,
          orderLabel: expect.stringMatching(/^Table s/),
        },
      ]);
      const alerts = await inTx(venue, async (tx) => excessRefunds(tx));
      expect(alerts.some((alert) => alert.paymentId === paymentId)).toBe(false);
      expect(fiscalRecordCount(venue, billId)).toBe(1);
    },
  );

  it.each([
    ["cash", true],
    ["cash", false],
    ["card", true],
    ["card", false],
  ] as const)(
    "returns the meal and a kept remainder separately (%s, meal first: %s)",
    async (method, mealFirst) => {
      const { billId, paymentId } = await overpaidBill(method);
      const { closedAt } = await closeBillOnNextDay(venue, billId);
      const at = new Date(closedAt.getTime() + 60_000).toISOString();
      const options = { at, asManager: true } as const;
      const partial = await giveBack(billId, paymentId, "2.00", randomUUID(), {
        ...options,
        overpaid: true,
      });
      expect(partial.status, JSON.stringify(partial.json)).toBe(200);
      const kept = await keepAsTip(billId, "3.00", randomUUID(), venue.appAt(clockAtIso(at)));
      expect
        .soft(kept.json)
        .toMatchObject({ outstanding: "0.00", payments: [{ refundable: { applied: "10.00" } }] });
      expect(kept.status, JSON.stringify(kept.json)).toBe(200);
      for (const meal of [mealFirst, !mealFirst]) {
        const result = await giveBack(billId, paymentId, meal ? "10.00" : "0.00", randomUUID(), {
          ...options,
          ...(!meal && { keptTip: true as const, tip: "3.00" }),
        });
        expect(result.status, JSON.stringify(result.json)).toBe(200);
      }
      expect(
        venue.db.all(sql`select applied_amount, kept_tip_amount from refunds
      where bill_payment_id = ${paymentId} and state = 'completed' order by applied_amount`),
      ).toEqual([
        { applied_amount: 0, kept_tip_amount: 300 },
        { applied_amount: 200, kept_tip_amount: 0 },
      ]);
      expect(await balanceOf(billId)).toMatchObject({
        tips: "0.00",
        overpaid: "0.00",
        payments: [{ refundable: { applied: "0.00", tip: "0.00" } }],
      });
    },
  );

  it("lets a waiter give back what a card paid over an issued day-close bill with no approver's PIN, never more than the card holds", async () => {
    const { billId, paymentId } = await overpaidBill("card", false, ["15.00"], "1.00");
    const { outcome, closedAt } = await closeBillOnNextDay(venue, billId);
    if (outcome.kind !== "issued") throw new Error(`Expected to issue, got ${outcome.kind}`);
    const at = new Date(closedAt.getTime() + 60_000).toISOString();
    const settled = settledAtOf(billId);
    const later = { at, overpaid: true } as const;
    for (const [applied, tip] of [
      ["15.01", "0.00"],
      ["15.00", "1.01"],
    ]) {
      await expect(
        giveBack(billId, paymentId, applied!, randomUUID(), { at, tip }),
      ).resolves.toMatchObject({ status: 422, json: { code: "bill.refund_exceeds_payment" } });
    }
    await expect(giveBack(billId, paymentId, "2.00", randomUUID(), later)).resolves.toMatchObject({
      status: 200,
      json: { balance: { status: "settled", overpaid: "3.00" } },
    });
    const submissionId = randomUUID();
    const drawers = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
    const before = await drawers();
    await printingReceipts(true, async () => {
      const done = await giveBack(billId, paymentId, "3.00", submissionId, later);
      expect(done).toMatchObject({
        status: 200,
        json: { refund: { state: "completed", completedAt: at }, balance: { status: "settled" } },
      });
      expectRepeated(await giveBack(billId, paymentId, "3.00", submissionId, later), done);
    });
    expect(await drawers()).toBe(before);
    expect(await invoicesOf(billId)).toEqual(["10.00"]);
    expect(await tendersOfBill(venue, billId)).toMatchObject([{ amount: 1100, tip: 100 }]);
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    expect(settledAtOf(billId)).toBe(settled);
    expect(await venue.db.$count(printJobs, eq(printJobs.saleId, outcome.saleId))).toBe(0);
  });

  it("refunds an issued bill’s extra while the day is still open", async () => {
    const { billId, paymentId } = await overpaidBill();
    await issueBillWhileOpen(billId);
    const before = await filedFor(venue, billId);
    const balance = await balanceOf(billId);
    expect(balance).toMatchObject({ status: "placed", overpaid: "5.00" });
    expect(balance).not.toHaveProperty("dayClosed");

    const refund = await giveBack(billId, paymentId, "5.00", randomUUID(), { asManager: true });

    expect(refund.status, JSON.stringify(refund.json)).toBe(200);
    expect(refund.json).toMatchObject({
      refund: { state: "completed" },
      balance: { status: "placed", overpaid: "0.00" },
    });
    await closeAfterDecision(billId, "placed");
    const after = await filedFor(venue, billId);
    expect(after.ticket.invoiceNumber).toBe(before.ticket.invoiceNumber);
    expect(after.record).toEqual(before.record);
    expect(fiscalRecordCount(venue, billId)).toBe(1);
  });

  it.each(["day closed", "placed", "placed with draft"])(
    "keeps excess card money as a tip on an issued bill (%s)",
    async (state) => {
      const { billId, partyId, paymentId } = await overpaidBill("hand-keyed");
      const dayClosed = state === "day closed";
      const draft = state === "placed with draft";
      if (draft) await saveDish(partyId, billId, venue.offerFor(TORTE));
      if (dayClosed) {
        const { outcome } = await closeBillOnNextDay(venue, billId);
        expect(outcome.kind).toBe("issued");
      } else await issueBillWhileOpen(billId);
      const balance = await balanceOf(billId);
      expect(balance).toMatchObject({ status: dayClosed ? "settled" : "placed", overpaid: "5.00" });
      expect(balance.dayClosed === true).toBe(dayClosed);
      const { saleId } = balance;
      if (typeof saleId !== "string") throw new Error("Expected the issued bill's sale id");
      const receipt = await filedFor(venue, billId);

      await printingReceipts(true, async () => {
        const kept = await keepAsTip(billId, "5.00");
        expect(kept.status, JSON.stringify(kept.json)).toBe(200);
        expect(kept.json).toMatchObject({
          status: dayClosed ? "settled" : "placed",
          overpaid: "0.00",
          saleId,
        });
        if (draft) {
          expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({
            status: 409,
            json: { code: "bill.unsent_dishes" },
          });
        } else if (!dayClosed) await closeAfterDecision(billId, "placed");
      });

      expect(await paymentOf(paymentId)).toEqual({ applied: "10.00", tip: "5.00" });
      if (draft) expect(await tendersOfBill(venue, billId)).toEqual([]);
      else
        expect(await tendersOfBill(venue, billId)).toMatchObject([
          {
            method: "card",
            amount: dayClosed ? 1000 : 1500,
            tip: dayClosed ? 0 : 500,
            billPaymentId: paymentId,
          },
        ]);
      expect(await invoicesOf(billId)).toEqual(["10.00"]);
      expect(fiscalRecordCount(venue, billId)).toBe(1);
      const after = await filedFor(venue, billId);
      expect(after.ticket.invoiceNumber).toBe(receipt.ticket.invoiceNumber);
      expect(after.issuedAt).toBe(receipt.issuedAt);
      expect(after.record).toEqual(receipt.record);
      expect(await venue.db.$count(printJobs, eq(printJobs.saleId, saleId))).toBe(0);
    },
  );

  it("gives money back on an issued day-close bill that still owes money, leaving it owing more and filing nothing", async () => {
    const { tabId: billId } = await seatedWith(venue, "Croquettes");
    const paymentId = await take(billId, "cash", "5.00");
    const { outcome, closedAt } = await closeBillOnNextDay(venue, billId);
    expect(outcome).toMatchObject({ kind: "issued" });
    const at = new Date(closedAt.getTime() + 60_000).toISOString();
    const owedBefore = (await inTx(venue, (tx) => readBillBalance(tx, billId, { now: null })))
      .outstanding;

    await expect(
      giveBack(billId, paymentId, "1.00", randomUUID(), { asManager: true, at }),
    ).resolves.toMatchObject({
      status: 200,
      json: {
        refund: { paymentId, state: "completed", appliedAmount: "1.00" },
        balance: { status: "placed", outstanding: (Number(owedBefore) + 1).toFixed(2) },
      },
    });
    expect(fiscalRecordCount(venue, billId)).toBe(1);
  });

  it("keeps the zero receipt settled when all the extra goes back", async () => {
    const { billId } = await zeroBillHoldingMoney(venue);
    const [payment] = await venue.db
      .select({ id: billPayments.id })
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, billId));
    const { outcome, closedAt } = await closeBillOnNextDay(venue, billId);
    expect(outcome).toMatchObject({ kind: "issued" });
    expect(await balanceOf(billId)).toMatchObject({
      received: "0.00",
      outstanding: "0.00",
      overpaid: "15.00",
    });
    const settled = settledAtOf(billId);
    const at = new Date(closedAt.getTime() + 60_000).toISOString();

    await expect(
      giveBack(billId, payment!.id, "15.00", randomUUID(), { asManager: true, at, overpaid: true }),
    ).resolves.toMatchObject({ status: 200, json: { balance: { status: "settled" } } });

    expect(fiscalRecordCount(venue, billId)).toBe(1);
    expect(await invoicesOf(billId)).toEqual(["0.00"]);
    expect(await tendersOfBill(venue, billId)).toEqual([]);
    expect(settledAtOf(billId)).toBe(settled);
  });

  it("a waiter gives back the excess of a card keyed on a separate terminal only on an approver's PIN", async () => {
    const { billId, paymentId } = await overpaidBill("hand-keyed");
    expect(
      await giveBack(billId, paymentId, "5.00", randomUUID(), { manualConfirmed: true }),
    ).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });

    const given = await giveBack(billId, paymentId, "5.00", randomUUID(), {
      manualConfirmed: true,
      asManager: true,
    });

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(given.json).toMatchObject({
      refund: { state: "completed" },
      balance: { status: "open" },
    });
    await closeAfterDecision(billId);
    expect(await invoicesOf(billId)).toEqual(["10.00"]);
    const [row] = await inTx(venue, (tx) =>
      tx
        .select({ requestedBy: refunds.requestedBy, authorizedBy: refunds.authorizedBy })
        .from(refunds)
        .where(eq(refunds.billPaymentId, paymentId)),
    );
    expect(row).toEqual({ requestedBy: venue.operatorId, authorizedBy: venue.adminId });
  });

  it("a waiter gives back a card payment's tip with its applied money to the card with no approver's PIN", async () => {
    const party = await seatedWith(venue, "Croquettes", "Croquettes");
    const billId = party.tabId;
    await take(billId, "cash", "12.00");
    const tipped = await take(billId, "card", "3.00", "2.00");
    await payForCroquettes(party.partyId, billId);

    const given = await giveBack(billId, tipped, "3.00", randomUUID(), { tip: "2.00" });

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(await balanceOf(billId)).toMatchObject({ overpaid: "2.00" });
  });

  it("a waiter gives back in cash part of a cash payment taken today, after a card's tip went back, with no approver's PIN", async () => {
    const party = await seatedWith(venue, "Croquettes", "Croquettes");
    const billId = party.tabId;
    const first = await take(billId, "cash", "13.00");
    const tipped = await take(billId, "card", "3.00", "2.00");
    await payForCroquettes(party.partyId, billId);
    const given = await giveBack(billId, tipped, "3.00", randomUUID(), { tip: "2.00" });
    expect(given.status, JSON.stringify(given.json)).toBe(200);

    const rest = await giveBack(billId, first, "1.00");

    expect(rest.status, JSON.stringify(rest.json)).toBe(200);
    expect(await balanceOf(billId)).toMatchObject({ overpaid: "2.00" });
  });

  it("adding a dish uses up the excess", async () => {
    const { billId, partyId } = await overpaidBill();

    const sent = await sendDish(partyId, billId, coffee);

    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    expect(await balanceOf(billId)).toMatchObject({ status: "open", overpaid: "2.00" });

    const drink = await sendDish(partyId, billId, water);

    expect(await balanceOf(billId)).toMatchObject({ status: "open", outstanding: "0.00" });
    await expectClosedByButton(venue, venue.cookie, billId, drink);
    expect(await invoicesOf(billId)).toEqual(["15.00"]);
  });

  it("raising a dish's count by less than the excess is accepted", async () => {
    const { billId } = await overpaidBill("cash", true);
    const lines = await send(venue.app, venue.cookie, "GET", `/api/working-orders/${billId}/lines`);
    const added = (lines.json.lines as { lineNo: number }[]).at(-1)!;

    const raised = await send(
      venue.app,
      venue.cookie,
      "PUT",
      `/api/working-orders/${billId}/lines/${added.lineNo}`,
      {
        portionLineNos: [],
        revision: lines.json.revision,
        quantity: "2",
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      },
    );

    expect(raised.status, JSON.stringify(raised.json)).toBe(200);
    expect(await balanceOf(billId)).toMatchObject({ total: "16.00", overpaid: "2.00" });
  });

  it("cancelling the remaining dish leaves all the money on the open bill and issues nothing", async () => {
    const { billId } = await overpaidBill();

    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2);

    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    expect(await balanceOf(billId)).toMatchObject({
      status: "open",
      total: "0.00",
      outstanding: "-15.00",
      overpaid: "15.00",
    });
    expect(await invoicesOf(billId)).toEqual([]);
  });

  it.each([false, true])(
    "Close settles an empty refund once, own receipt %s",
    async (ownReceipt) => {
      const { tabId: billId } = await seatedWith(venue, "Croquettes");
      const paymentId = await takeCashContribution(venue, billId, "5.00", ownReceipt);
      expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).status).toBe(200);
      const result = await refundAsManager(venue, billId, paymentId, "5.00", { overpaid: true });
      expect(result.status, JSON.stringify(result.json)).toBe(200);
      await closeAfterDecision(billId);
      await closeAfterDecision(billId, "settled");
      expect(fiscalRecordCount(venue, billId)).toBe(0);
      expect(await invoicesOf(billId)).toEqual([]);
    },
  );

  it("Finish closes a cancelled-to-empty bill after the money is given back, without an invoice", async () => {
    const { tabId: billId, partyId } = await seatedWith(venue, "Croquettes");
    const paymentId = await take(billId, "cash", "5.00");
    expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).toMatchObject({
      status: 200,
    });
    const finish = async () =>
      send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/finish`, {
        expectedPartyRevision: await partyRevisionOf(venue, billId),
        expectedEdits: [await readBillEditState(venue.db, billId)],
      });
    expect(await finish()).toMatchObject({ status: 409, json: { code: "bill.payments_received" } });
    expect(await giveBack(billId, paymentId, "5.00")).toMatchObject({
      status: 200,
      json: { balance: { status: "open", received: "0.00" } },
    });
    expect(venue.db.all(sql`select state from parties where id = ${partyId}`)).toEqual([
      { state: "open" },
    ]);
    expect(await finish()).toMatchObject({ status: 200 });
    expect(await invoicesOf(billId)).toEqual([]);
  });

  it("closes a zero-total bill only after giving back all the money it holds", async () => {
    const { billId } = await zeroBillHoldingMoney(venue);
    const paymentRows = () =>
      venue.db.all<{ id: string }>(
        sql`select id from bill_payments where working_order_id = ${billId}`,
      );
    const drawerJobs = () => venue.db.all(sql`select id from print_jobs where kind = 'drawer'`);
    const [original] = paymentRows();
    const close = async () =>
      send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
        submissionId: randomUUID(),
        kind: "contribution",
        method: "cash",
        amount: "0.00",
        applied: "0.00",
        tip: "0.00",
        tendered: "0.00",
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      });

    expect(await close()).toMatchObject({
      status: 409,
      json: { code: "bill.nothing_outstanding" },
    });
    expect(await giveBack(billId, original!.id, "15.00")).toMatchObject({
      status: 200,
      json: { refund: { state: "completed" }, balance: { status: "open", received: "0.00" } },
    });
    expect(await invoicesOf(billId)).toEqual([]);
    const drawersAfterRefund = drawerJobs();

    expect(await close()).toMatchObject({
      status: 200,
      json: { outcome: "settled", balance: { status: "settled" }, invoice: { total: "0.00" } },
    });
    expect(await invoicesOf(billId)).toEqual(["0.00"]);
    expect(paymentRows()).toEqual([original]);
    expect(await tendersOfBill(venue, billId)).toEqual([]);
    expect(drawerJobs()).toEqual(drawersAfterRefund);
  });

  it("printing a bill whose total is zero but which holds money is refused and issues nothing", async () => {
    const { partyId, billId } = await zeroBillHoldingMoney(venue);
    expect(await balanceOf(billId)).toMatchObject({ total: "0.00", overpaid: "15.00" });

    await printingReceipts(true, async () => {
      const printed = await printBill(partyId, billId);

      expect(printed.status, JSON.stringify(printed.json)).toBe(409);
      expect(printed.json).toEqual({ code: "bill.overpaid", params: { workingOrderId: billId } });
    });
    expect(await invoicesOf(billId)).toEqual([]);
    expect(await balanceOf(billId)).toMatchObject({
      status: "open",
      total: "0.00",
      received: "15.00",
      overpaid: "15.00",
    });
  });

  it("printing a bill that holds more than its total is refused as overpaid and issues nothing", async () => {
    const { billId, partyId } = await overpaidBill();

    await printingReceipts(true, async () => {
      const printed = await printBill(partyId, billId);

      expect(printed).toEqual({
        status: 409,
        json: { code: "bill.overpaid", params: { workingOrderId: billId } },
      });
    });
    expect(await invoicesOf(billId)).toEqual([]);
    expect(await balanceOf(billId)).toMatchObject({ status: "open", overpaid: "5.00" });
  });

  it("Finish table counts an overpaid bill as unpaid and an empty bill beside it as not", async () => {
    const { billId, partyId } = await overpaidBill("card");
    const empty = await inTx(venue, async (tx) => {
      const row = await seedWorkingOrder(tx, { source: "dashboard", partyId });
      await numberBill(tx, row.id, partyId);
      return row.id;
    });
    const finish = async () =>
      send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/finish`, {
        expectedPartyRevision: await partyRevisionOf(venue, billId),
        expectedEdits: await inTx(venue, async (tx) => {
          const edits = [];
          for (const id of await readPartyBillIds(tx, [partyId]))
            edits.push(await readBillEditState(tx, id));
          return edits;
        }),
      });

    expect(await finish()).toMatchObject({
      status: 409,
      json: { code: "party.bill_outstanding" },
    });
    expect((await keepAsTip(billId, "5.00")).status).toBe(200);
    await closeAfterDecision(billId);

    // The unserved Croquettes are the next thing Finish asks about, after every bill is paid.
    expect(await finish()).toMatchObject({
      status: 409,
      json: { code: "party.unserved_dishes" },
    });
    expect(await statusOf(venue, empty)).toBe("open");
  });

  it("keeps excess cash when tips are off", async () => {
    const { billId, paymentId } = await overpaidBill();
    await setTipsForTest(venue.db, false);
    try {
      const kept = await keepAsTip(billId, "5.00");

      expect(kept.status, JSON.stringify(kept.json)).toBe(200);
      await closeAfterDecision(billId);
    } finally {
      await setTipsForTest(venue.db, true);
    }
    expect(await paymentOf(paymentId)).toEqual({ applied: "10.00", tip: "5.00" });
    expect(await balanceOf(billId)).toMatchObject({ status: "settled", overpaid: "0.00" });
    expect(await invoicesOf(billId)).toEqual(["10.00"]);
  });

  it("closes an empty bill with only a kept tip and issues nothing", async () => {
    const { tabId: billId, partyId } = await seatedWith(venue, "Croquettes");
    const paymentId = await take(billId, "cash", "5.00");
    expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "amount" } },
    });
    expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).toMatchObject({
      status: 200,
    });

    expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({
      status: 409,
      json: { code: "bill.nothing_outstanding" },
    });
    expect(await keepAsTip(billId, "5.00")).toMatchObject({
      status: 200,
      json: { status: "open", overpaid: "0.00", tips: "5.00" },
    });
    expect(await invoicesOf(billId)).toEqual([]);
    const closed = await pressClose(venue, venue.cookie, billId);
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(closed.json).toMatchObject({ outcome: "settled", balance: { status: "settled" } });
    expect(closed.json).not.toHaveProperty("invoice");
    const again = await pressClose(venue, venue.cookie, billId);
    expect(again.status).toBe(200);
    expect(again.json).toEqual(closed.json);
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(await paymentOf(paymentId)).toEqual({ applied: "0.00", tip: "5.00" });
    expect(await invoicesOf(billId)).toEqual([]);
    expect(venue.db.all(sql`select state from parties where id = ${partyId}`)).toEqual([
      { state: "open" },
    ]);
  });

  it("keeps the excess and issues a zero receipt for the complimentary dish", async () => {
    const { billId, partyId } = await zeroBillHoldingMoney(venue);
    const [contribution] = venue.db.all<{ id: string }>(
      sql`select id from bill_payments where working_order_id = ${billId}`,
    );
    expect(await keepAsTip(billId, "15.00")).toMatchObject({
      status: 200,
      json: { status: "open", total: "0.00", overpaid: "0.00" },
    });
    expect(await invoicesOf(billId)).toEqual([]);
    const closed = await pressClose(venue, venue.cookie, billId);
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(await paymentOf(contribution!.id)).toEqual({ applied: "0.00", tip: "15.00" });
    expect(await invoicesOf(billId)).toEqual(["0.00"]);
    expect(venue.db.all(sql`select state from parties where id = ${partyId}`)).toEqual([
      { state: "open" },
    ]);
    const kepts = await inTx(venue, (tx) =>
      tx
        .select()
        .from(activityLog)
        .where(
          and(eq(activityLog.kind, "bill.overpaid_kept_as_tip"), eq(activityLog.subjectId, billId)),
        ),
    );
    expect(kepts).toHaveLength(1);
  });

  it("keep as tip is refused when nothing is overpaid", async () => {
    const party = await seatedWith(venue, "Croquettes", "Croquettes");
    await take(party.tabId, "cash", "15.00");

    const kept = await keepAsTip(party.tabId, "5.00");

    expect(kept).toEqual({
      status: 409,
      json: { code: "bill.not_overpaid", params: { workingOrderId: party.tabId } },
    });
  });

  it("keep as tip is refused, writing nothing, when the bill is paid over its total by more than the till showed", async () => {
    const { billId, partyId, paymentId } = await overpaidBill("card", true);
    expect(await balanceOf(billId)).toMatchObject({ total: "13.00", overpaid: "5.00" });
    await payForCroquettes(partyId, billId, 2);
    expect(await balanceOf(billId)).toMatchObject({ total: "3.00", overpaid: "15.00" });

    const stale = await keepAsTip(billId, "5.00");

    expect(stale).toEqual({
      status: 409,
      json: {
        code: "bill.overpaid_changed",
        params: { workingOrderId: billId, overpaid: "15.00" },
      },
    });
    expect(await paymentOf(paymentId)).toEqual({ applied: "18.00", tip: "0.00" });
    expect(await balanceOf(billId)).toMatchObject({ status: "open", overpaid: "15.00" });
    expect(await invoicesOf(billId)).toEqual([]);
    const kepts = await inTx(venue, (tx) =>
      tx
        .select()
        .from(activityLog)
        .where(
          and(eq(activityLog.kind, "bill.overpaid_kept_as_tip"), eq(activityLog.subjectId, billId)),
        ),
    );
    expect(kepts).toEqual([]);

    const confirmed = await keepAsTip(billId, "15.00");

    expect(confirmed.status, JSON.stringify(confirmed.json)).toBe(200);
    expect(await paymentOf(paymentId)).toEqual({ applied: "3.00", tip: "15.00" });
    await closeAfterDecision(billId);
    expect(await invoicesOf(billId)).toEqual(["3.00"]);
  });

  it("keep as tip that names no amount is refused, and writes nothing", async () => {
    const { billId, paymentId } = await overpaidBill();

    const kept = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/overpaid/keep-as-tip`,
      { submissionId: randomUUID() },
    );

    expect(kept.json).toEqual({
      code: "management.request_invalid",
      params: { field: "overpaid" },
    });
    expect(await paymentOf(paymentId)).toEqual({ applied: "15.00", tip: "0.00" });
    expect(await invoicesOf(billId)).toEqual([]);
  });

  async function cardSettledAt(id: string, settledAt: string) {
    await liftPaymentGuard(venue.db, () =>
      venue.db.update(payments).set({ settledAt }).where(eq(payments.billPaymentId, id)),
    );
  }

  it.each(["none", "keep", "cash", "card"] as const)(
    "manual Close keeps the ordinary sale date after %s",
    async (way) => {
      for (const [at, operationDate, issueDate] of [
        ["2026-03-19T11:00:00Z", "2026-03-17", "2026-03-19"],
        ["2026-03-16T23:30:00Z", null, "2026-03-17"],
      ] as const) {
        const { tabId: id } = await seatedWith(venue, "Croquettes", "Croquettes");
        openedAt(venue, id, "2026-03-16T21:00:00.000Z");
        const paid = "2026-03-16T21:30:00.000Z";
        const appAt = (time: string) => venue.appAt(clockAtIso(time));
        const method = way === "card" ? "card" : "cash";
        const payment =
          way === "none"
            ? await storeCash(venue, id, "20.00", paid)
            : await take(id, method, "15.00", "0.00", appAt(paid));
        if (way === "card") await cardSettledAt(payment, paid);
        const adjusted = "2026-03-16T22:00:00.000Z";
        if (way !== "none")
          expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, id, 1)).status).toBe(200);
        if (way === "keep")
          expect((await keepAsTip(id, "5.00", randomUUID(), appAt(adjusted))).status).toBe(200);
        if (way === "cash" || way === "card") {
          const refund = await giveBack(id, payment, "5.00", randomUUID(), {
            asManager: true,
            at: adjusted,
          });
          expect(refund.status).toBe(200);
        }
        const closed = await pressClose({ db: venue.db, app: appAt(at) }, venue.cookie, id);
        expect(closed.status, JSON.stringify(closed.json)).toBe(200);
        expect((await filedFor(venue, id)).record).toEqual({ operationDate, issueDate });
      }
    },
  );

  it("Close after card refund recovery without a trusted opening uses the issue day", async () => {
    const { billId, paymentId } = await overpaidBill("card");
    await venue.db
      .update(workingOrders)
      .set({ trustedOpenedAt: null })
      .where(eq(workingOrders.id, billId));
    await cardSettledAt(paymentId, "2026-11-24T23:03:00.000Z");
    venue.card.scriptNextRefund({ made: "completed", answer: LOST });
    const asked = await giveBack(billId, paymentId, "5.00");
    expect(asked.json).toMatchObject({ refund: { state: "pending" } });

    await recoverTenderRefunds({
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock: clockAtIso("2026-11-25T23:03:00.000Z"),
      cfg: venue.cfg,
      refundProviderFor: (name) => venue.pool.get(name),
    });

    expect(await statusOf(venue, billId)).toBe("open");
    expect(await invoicesOf(billId)).toEqual([]);
    const closing = venue.appAt(clockAtIso("2026-11-25T23:04:00.000Z"));
    const closed = await pressClose({ db: venue.db, app: closing }, venue.cookie, billId);
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(await statusOf(venue, billId)).toBe("settled");
    const { supplyDay, record } = await filedFor(venue, billId);
    expect(supplyDay).toBeNull();
    expect(record).toEqual({ operationDate: null, issueDate: "2026-11-26" });
  });
});

it("corrects a guest advance on the first Keep and waits for Close", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const paymentId = await takeContribution(venue, billId, "10.00", { ownReceipt: true });
  venue.db.run(sql`update working_order_lines set unit_price_gross = 300, line_total = 300
    where working_order_id = ${billId}`);

  const kept = await keepAsTip(billId, "4.00");
  expect(kept.status, JSON.stringify(kept.json)).toBe(200);
  await closeAfterDecision(billId);
  expect(await statusOf(venue, billId)).toBe("settled");
  expect(await paymentOf(paymentId)).toEqual({ applied: "6.00", tip: "4.00" });
  expect(await balanceOf(billId)).toMatchObject({
    tips: "4.00",
    overpaid: "0.00",
    keeps: [{ amount: "4.00" }],
  });
  expect(await invoicesOf(billId)).toEqual(["0.00"]);
  expect(
    venue.db.all(sql`select s.total from sales s
    join bill_advances a on ${correctivesOf(sql`s`, sql`a.advance_sale_id`)}
    where a.bill_payment_id = ${paymentId}`),
  ).toEqual([{ total: -400 }]);
});

describe("a closed bill whose advance holds more than it took off", () => {
  /** €10.00 paid with its own receipt, and `cash` beside it, on a €20.00 bill then made €6.00 in the
   * database, which the day close issues at 0.00. */
  async function closedBelowAdvance(cash?: string) {
    const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
    await takeContribution(venue, billId, "10.00", { ownReceipt: true });
    const paymentId = cash === undefined ? undefined : await take(billId, "cash", cash, "0.00");
    venue.db.run(sql`update working_order_lines set unit_price_gross = 300, line_total = 300
      where working_order_id = ${billId}`);
    expect((await closeBillOnNextDay(venue, billId)).outcome.kind).toBe("issued");
    expect(await statusOf(venue, billId)).toBe("settled");
    return { billId, paymentId };
  }

  it("keeps the guest advance’s extra without issuing another meal receipt", async () => {
    const { billId } = await closedBelowAdvance();
    const before = await invoicesOf(billId);
    expect(await keepAsTip(billId, "4.00")).toMatchObject({ status: 200 });
    expect(await balanceOf(billId)).toMatchObject({ tips: "4.00", overpaid: "0.00" });
    expect(await invoicesOf(billId)).toEqual(before);
  });

  it("refuses a stale sum before keeping both the cash and the advance’s extra", async () => {
    const { billId, paymentId } = await closedBelowAdvance("5.00");
    expect(await keepAsTip(billId, "9.01")).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed", params: { workingOrderId: billId, overpaid: "9.00" } },
    });
    expect(await paymentOf(paymentId!)).toEqual({ applied: "0.00", tip: "0.00" });
    expect(await keepAsTip(billId, "9.00")).toMatchObject({ status: 200 });
    expect(await paymentOf(paymentId!)).toEqual({ applied: "0.00", tip: "5.00" });
    expect(await balanceOf(billId)).toMatchObject({ tips: "9.00", overpaid: "0.00" });
  });
});

describe("a bill reopened in place and left owing less than it was paid", () => {
  /** A 20.00 bill of two Croquettes paid by card, reopened, and one Croquettes cancelled. */
  async function reopenedOverpaid() {
    const party = await seatedWith(venue, "Croquettes", "Croquettes");
    const paymentId = await take(party.tabId, "card", "20.00");
    const reopened = await reopenInPlace(venue, party.tabId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, party.tabId, 2);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    return { billId: party.tabId, paymentId };
  }

  it("keeps the excess after reopening without changing the original tender", async () => {
    const { billId, paymentId } = await reopenedOverpaid();
    const before = await tendersOfBill(venue, billId);
    const records = fiscalRecordCount(venue);

    const kept = await keepAsTip(billId, "10.00");

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    expect(kept.json).toMatchObject({ status: "open", outstanding: "0.00", overpaid: "0.00" });
    await closeAfterDecision(billId);
    expect(await paymentOf(paymentId)).toEqual({ applied: "10.00", tip: "10.00" });
    expect(await tendersOfBill(venue, billId)).toEqual(before);
    expect(fiscalRecordCount(venue)).toBe(records + 1);
  });

  it("shows settled keeps only and deducts a successful refund once across both keeps", async () => {
    const { tabId } = await seatedWith(venue, "Croquettes", "Croquettes", "Croquettes");
    const payment = await take(tabId, "card", "30.00");
    const filter = parseTransactionsQuery(new URLSearchParams({ preset: "any", type: "overpaid" }));
    const history = async () =>
      (await inTx(venue, (tx) => readFindTransactions(tx, filter))).rows.find(
        (row) => row.workingOrderId === tabId,
      )?.keptTips;
    for (const index of [3, 2]) {
      expect((await reopenInPlace(venue, tabId)).status).toBe(200);
      expect(await history()).toBeUndefined();
      expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, index)).status).toBe(
        200,
      );
      expect((await keepAsTip(tabId, "10.00")).status).toBe(200);
      await closeAfterDecision(tabId);
    }
    const before = await history();
    expect(before).toHaveLength(2);
    const refund = () =>
      giveBack(tabId, payment, "0.00", randomUUID(), {
        tip: "4.00",
        asManager: true,
      });
    venue.card.scriptNextRefund({ made: "failed", answer: "made" });
    expect((await refund()).json).toMatchObject({ refund: { state: "failed" } });
    expect(await history()).toEqual(before);
    expect((await refund()).json).toMatchObject({ refund: { state: "completed" } });
    const after = (await history())!;
    expect(after.map((s) => s.amount)).toEqual(["10.00", "10.00"]);
    expect(after.reduce((sum, s) => sum + Number(s.refundable), 0)).toBe(16);
    expect(after.flatMap((s) => s.refunds)).toMatchObject([{ amount: "4.00" }]);
    for (const q of ["€20.00", "€16.00"]) {
      expect(
        (await inTx(venue, (tx) => readFindTransactions(tx, { ...filter, q }))).rows.map(
          (r) => r.workingOrderId,
        ),
      ).toContain(tabId);
    }
  });

  it("keeps only the money left after a refund through the newer tender", async () => {
    const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
    const older = await take(billId, "card", "15.00");
    const newer = await take(billId, "card", "5.00");
    expect((await reopenInPlace(venue, billId)).status).toBe(200);
    expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2)).status).toBe(200);
    const refund = await giveBack(billId, newer, "4.00", randomUUID(), { asManager: true });
    expect(refund.json).toMatchObject({
      refund: { state: "completed" },
      balance: { overpaid: "6.00" },
    });

    const kept = await keepAsTip(billId, "6.00");

    expect(kept.json).toMatchObject({ status: "open", outstanding: "0.00", overpaid: "0.00" });
    await closeAfterDecision(billId);
    expect(await paymentOf(newer)).toEqual({ applied: "5.00", tip: "0.00" });
    expect(await paymentOf(older)).toEqual({ applied: "9.00", tip: "6.00" });
  });

  it("gives the excess back to the card through its tender, then Close files its correction", async () => {
    const { billId, paymentId } = await reopenedOverpaid();
    const records = fiscalRecordCount(venue);
    const [tender] = await tendersOfBill(venue, billId);

    const given = await giveBack(billId, paymentId, "10.00", randomUUID(), { asManager: true });

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(given.json).toMatchObject({
      refund: { paymentId, state: "completed", appliedAmount: "10.00" },
      balance: { status: "open", total: "10.00", outstanding: "0.00", overpaid: "0.00" },
    });
    expect(fiscalRecordCount(venue)).toBe(records);
    expect((await pressClose(venue, venue.cookie, billId)).status).toBe(200);
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(
      venue.db.all(sql`select r.applied_amount as applied, r.bill_payment_id as billPaymentId,
        t.bill_payment_id as tenderOf from refunds r join tenders t on t.id = r.tender_id
        join sales s on s.id = r.sale_id where s.working_order_id = ${billId}`),
    ).toEqual([{ applied: 1000, billPaymentId: null, tenderOf: tender!.billPaymentId }]);
    expect(fiscalRecordCount(venue)).toBe(records + 1);
  });
});

describe("a bill reopened in place and paid for an added dish by a card no tender names", () => {
  it("keeps what the card paid over the bill as its tip, until Close", async () => {
    const party = await seatedWith(venue, "Croquettes", "Croquettes");
    const billId = party.tabId;
    await take(billId, "cash", "20.00");
    expect(await statusOf(venue, billId)).toBe("settled");
    const reopened = await reopenInPlace(venue, billId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    expect((await sendDish(party.partyId, billId, coffee)).status).toBe(200);
    const cardId = await take(billId, "card", "3.00");
    expect((await reopenInPlace(venue, billId)).status).toBe(200);
    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 3);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    const records = fiscalRecordCount(venue);

    const kept = await keepAsTip(billId, "3.00");

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    expect(kept.json).toMatchObject({ status: "open", outstanding: "0.00", overpaid: "0.00" });
    expect(fiscalRecordCount(venue)).toBe(records);
    expect((await pressClose(venue, venue.cookie, billId)).status).toBe(200);
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(venue.db.all(sql`select applied, tip from bill_payments where id = ${cardId}`)).toEqual([
      { applied: 0, tip: 300 },
    ]);
    expect(
      venue.db.all(sql`select count(*) as n from tenders where bill_payment_id = ${cardId}`),
    ).toEqual([{ n: 0 }]);
    expect(fiscalRecordCount(venue)).toBe(records + 1);
  });
});

it("returns the kept part of an empty bill's card tip, and never more than the whole tip", async () => {
  const { tabId } = await seatedWith(venue, "Croquettes");
  const id = await take(tabId, "card", "3.00", "2.00");
  expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 1)).toMatchObject({
    status: 200,
  });
  expect(await keepAsTip(tabId, "3.00")).toMatchObject({ status: 200 });
  const refuses = async (tip: string) =>
    expect((await giveBack(tabId, id, "0.00", randomUUID(), { tip })).json).toMatchObject({
      code: "bill.refund_exceeds_payment",
    });
  await refuses("5.01");
  const result = await giveBack(tabId, id, "0.00", randomUUID(), { tip: "3.00" });
  expect(result.json).toMatchObject({ refund: { state: "completed" }, balance: { tips: "2.00" } });
  await refuses("2.01");
  expect(fiscalRecordCount(venue, tabId)).toBe(0);
});

it.each([
  [true, 0],
  [undefined, 0],
  [true, -3000],
  [undefined, -3000],
] as const)(
  "refuses a second kept refund without using the ordinary tip (cash instead %s, offset %i)",
  async (cashInstead, offset) => {
    const { billId, paymentId } = await overpaidBill("card", false, ["15.00"], "6.00");
    expect((await keepAsTip(billId, "5.00")).status).toBe(200);
    const ask = (submissionId = randomUUID()) =>
      giveBack(billId, paymentId, "0.00", submissionId, {
        keptTip: true,
        at: new Date(Date.now() + offset).toISOString(),
        cashInstead,
        tip: "5.00",
        asManager: true,
      });
    const ids = [randomUUID(), randomUUID()] as const;
    const answers = cashInstead
      ? await Promise.all(ids.map((id) => ask(id)))
      : [await ask(ids[0]), await ask(ids[1])];
    const winner = answers.findIndex((answer) => answer.status === 200);
    expect(answers[winner]?.json).toMatchObject({ refund: { state: "completed" } });
    expect((await ask(ids[winner]!)).status).toBe(200);
    expect(answers[1 - winner]?.json).toMatchObject({
      code: "bill.refund_exceeds_payment",
      params: { tip: "0.00" },
    });
    expect(await balanceOf(billId)).toMatchObject({ tips: "6.00" });
  },
);

it("returns the only tip on a reopened bill while the card still pays for coffee", async () => {
  const { tabId: billId, partyId } = await seatedWith(venue, "Croquettes", "Croquettes");
  await take(billId, "cash", "20.00");
  expect((await reopenInPlace(venue, billId)).status).toBe(200);
  for (const dish of [coffee, water])
    expect((await sendDish(partyId, billId, dish)).status).toBe(200);
  const card = await take(billId, "card", "5.00");
  expect((await reopenInPlace(venue, billId)).status).toBe(200);
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 4)).status).toBe(200);
  expect((await keepAsTip(billId, "2.00")).status).toBe(200);
  const result = await giveBack(billId, card, "0.00", randomUUID(), {
    keptTip: true,
    tip: "2.00",
    asManager: true,
  });
  expect(result.json).toMatchObject({
    refund: { state: "completed" },
    balance: { tips: "0.00", outstanding: "0.00" },
  });
});

it("records the returned kept tip on the reopened bill's original card tender", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const payment = await take(billId, "card", "20.00");
  expect((await reopenInPlace(venue, billId)).status).toBe(200);
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2)).status).toBe(200);
  expect((await keepAsTip(billId, "10.00")).status).toBe(200);
  const result = await giveBack(billId, payment, "0.00", randomUUID(), {
    keptTip: true,
    tip: "10.00",
    asManager: true,
  });
  expect(result.json).toMatchObject({ refund: { state: "completed" } });
  expect(
    venue.db.all(
      sql`select t.tip_amount, r.kept_tip_amount from refunds r join tenders t on r.tender_id=t.id where t.bill_payment_id=${payment}`,
    ),
  ).toEqual([{ tip_amount: 0, kept_tip_amount: 1000 }]);
});

const RECEIPT = receiptLabelsFor("es-ES");

/** The payment rows of the bill's newest receipt, or the one at `index`, printed again from the
 * till. */
async function paymentsPrintedAgain(billId: string, total = "10,00", index = -1) {
  const issued = venue.db.all<{ id: string }>(sql`select s.id from sales s
    left join sales o on o.id = s.corrects_sale_id
    where coalesce(o.working_order_id, s.working_order_id) = ${billId} order by s.rowid`);
  return paymentsOnPaper(issued.at(index)!.id, total);
}

async function paymentsOnPaper(saleId: string, total: string) {
  await printingReceipts(true, async () => {
    const path = `/api/transactions/${saleId}/reprint`;
    const answer = await send(venue.app, venue.cookie, "POST", path, {});
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  });
  const [job] = venue.db.all<{ payload: Uint8Array }>(
    sql`select payload from print_jobs where sale_id = ${saleId} order by rowid desc`,
  );
  const lines = printedLines(job!.payload).map((line) => line.trim().replace(/\s+/g, " "));
  expect(lines).toContain(`TOTAL ${total} €`);
  const words = [RECEIPT.cash, RECEIPT.card, RECEIPT.change, RECEIPT.tip, RECEIPT.refund];
  return lines.filter((line) => words.some((word) => line.startsWith(`${word} `)));
}

/** The printed payments less their change, tips and refunds, in cents. */
const paidFor = (rows: string[]) =>
  rows.reduce((sum, row) => {
    const cents = Number(row.replace(/[^\d-]/g, ""));
    return sum + (row.startsWith(RECEIPT.tip) || row.startsWith(RECEIPT.change) ? -cents : cents);
  }, 0);

it.each([
  { kind: "reopened", method: "cash", amounts: ["20.00"], left: ["10,00", "8,00", null] },
  { kind: "reopened", method: "cash", amounts: ["14.00", "6.00"], left: ["10,00", "8,00", null] },
  { kind: "reopened", method: "card", amounts: ["20.00"], left: ["13,00", "11,00", "3,00"] },
  { kind: "left open", method: "cash", amounts: ["15.00"], left: ["5,00", "3,00", null] },
  { kind: "left open", method: "card", amounts: ["15.00"], left: ["8,00", "6,00", "3,00"] },
  { kind: "day-closed", method: "cash", amounts: ["15.00"], left: ["5,00", "3,00", null] },
  { kind: "day-closed", method: "card", amounts: ["15.00"], left: ["8,00", "6,00", "3,00"] },
] as const)(
  "prints a kept tip and what went back of it once, adding up to the total ($kind, $method $amounts)",
  async ({ kind, method, amounts, left }) => {
    const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
    const [payment, second] = [
      await take(
        billId,
        method,
        amounts[0],
        method === "card" ? "3.00" : "0.00",
        venue.app,
        "50.00",
      ),
      amounts[1] === undefined ? undefined : await take(billId, method, amounts[1]),
    ];
    if (kind === "reopened") expect((await reopenInPlace(venue, billId)).status).toBe(200);
    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    if (kind === "day-closed") await closeBillOnNextDay(venue, billId);
    const kept = kind === "reopened" ? 10 : 5;
    expect((await keepAsTip(billId, `${kept}.00`)).status).toBe(200);
    if (kind !== "day-closed") await closeAfterDecision(billId);
    const charged = {
      cash: [`${RECEIPT.cash} 50,00 €`, `${RECEIPT.change} ${50 - Number(amounts[0])},00 €`],
      card: [`${RECEIPT.card} ${Number(amounts[0]) + 3},00 €`],
    }[method];
    const refunds: string[] = [];
    for (const [index, back] of [0, 2, kept - 2].entries()) {
      if (back > 0) {
        const more = { keptTip: true, tip: `${back}.00`, asManager: true } as const;
        const given = await giveBack(billId, payment, "0.00", randomUUID(), more);
        expect(given.json).toMatchObject({ refund: { state: "completed" } });
        refunds.push(`${RECEIPT.refund} -${back},00 €`);
      }
      const rows = await paymentsPrintedAgain(billId);
      expect(rows).toEqual([
        ...charged,
        ...(left[index] === null ? [] : [`${RECEIPT.tip} ${left[index]} €`]),
        ...refunds,
        ...(second === undefined ? [] : [`${RECEIPT.cash} 6,00 €`]),
      ]);
      expect(paidFor(rows)).toBe(1000);
      if (kind === "reopened") {
        const replaced = await paymentsPrintedAgain(billId, "20,00", 0);
        expect(replaced).toEqual([
          ...charged,
          ...(method === "card" ? [`${RECEIPT.tip} 3,00 €`] : []),
          ...(second === undefined ? [] : [`${RECEIPT.cash} 6,00 €`]),
        ]);
        expect(paidFor(replaced)).toBe(2000);
      }
    }
  },
);

/** A bill of two 10.00 dishes, and any `extra` first, paid with one card and a 3.00 guest tip. */
async function cardPaidWithTip(amount = "20.00", ...extra: string[]) {
  const party = await seatedWith(venue, ...extra, "Croquettes", "Croquettes");
  const billId = party.tabId;
  return { ...party, billId, card: await take(billId, "card", amount, "3.00") };
}

/** That bill holding 15.00, one dish cancelled, issued by the day close at 10.00. */
async function dayClosedOverpaid() {
  const paid = await cardPaidWithTip("15.00");
  const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, paid.billId, 2);
  expect(cancelled.status).toBe(200);
  await closeBillOnNextDay(venue, paid.billId);
  return paid;
}

const receiptTimeOf = (billId: string) =>
  venue.db.all<{ at: string }>(
    sql`select issued_at as at from sales where working_order_id = ${billId}`,
  )[0]!.at;

const keepAt = (billId: string, amount: string, at: number) =>
  keepAsTip(billId, amount, randomUUID(), venue.appAt(clockAtIso(new Date(at).toISOString())));

async function reopenWithout(billId: string, lineNo: number) {
  expect((await reopenInPlace(venue, billId)).status).toBe(200);
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, lineNo)).status).toBe(
    200,
  );
}

async function returnTip(billId: string, card: string, tip: string, keptTip?: true) {
  const more = { keptTip, tip, asManager: true } as const;
  const given = await giveBack(billId, card, "0.00", randomUUID(), more);
  expect(given.json).toMatchObject({ refund: { state: "completed" } });
}

const closeByPrint = (billId: string) =>
  printingReceipts(true, () => settledBillSteps(() => venue).closeReopenedByPrint(billId));

/** Expects each of the bill's receipts, oldest first from the one at `from`, to print the first
 * card's `charge`, then `rows`. */
async function expectReceipts(
  billId: string,
  charge: string,
  receipts: [string, ...string[]][],
  from = 0,
) {
  for (const [index, [total, ...rows]] of receipts.entries()) {
    const printed = await paymentsPrintedAgain(billId, total, from + index);
    expect(printed).toEqual([`${RECEIPT.card} ${charge} €`, ...rows.map((row) => `${row} €`)]);
    expect(paidFor(printed)).toBe(Number(total.replace(",", "")));
  }
}

it.each([0, -1000])(
  "leaves a later kept tip off the first receipt when the clock reads %i ms from its time",
  async (offset) => {
    const { billId } = await cardPaidWithTip();
    await reopenWithout(billId, 2);
    const at = Date.parse(receiptTimeOf(billId)) + offset;
    expect((await keepAt(billId, "10.00", at)).status).toBe(200);
    await closeAfterDecision(billId);
    await expectReceipts(billId, "23,00", [
      ["20,00", `${RECEIPT.tip} 3,00`],
      ["10,00", `${RECEIPT.tip} 13,00`],
    ]);
    const first = await send(venue.app, venue.cookie, "GET", `/api/sales/${billId}`);
    expect(first.json).toMatchObject({ total: "20.00", payments: [{ tip: "3.00" }] });
  },
);

it("prints on each receipt the tips kept by then, and what went back of them", async () => {
  const { billId, card } = await cardPaidWithTip("40.00", "Octopus");
  const at = Date.parse(receiptTimeOf(billId));
  const { tip, refund } = RECEIPT;
  for (const [lineNo, amount, offset] of [
    [1, "20.00", 0],
    [3, "10.00", -1000],
  ] as const) {
    await reopenWithout(billId, lineNo);
    expect((await keepAt(billId, amount, at + offset)).status).toBe(200);
    await closeAfterDecision(billId);
  }
  const original: [string, string] = ["40,00", `${tip} 3,00`];
  await expectReceipts(billId, "43,00", [
    original,
    ["20,00", `${tip} 23,00`],
    ["10,00", `${tip} 33,00`],
  ]);
  await returnTip(billId, card, "15.00", true);
  await expectReceipts(billId, "43,00", [
    original,
    ["20,00", `${tip} 8,00`, `${refund} -15,00`],
    ["10,00", `${tip} 18,00`, `${refund} -15,00`],
  ]);
  await returnTip(billId, card, "15.00", true);
  await expectReceipts(billId, "43,00", [
    original,
    ["20,00", `${tip} 3,00`, `${refund} -15,00`, `${refund} -5,00`],
    ["10,00", `${tip} 3,00`, `${refund} -15,00`, `${refund} -15,00`],
  ]);
});

it("still prints a kept tip while the bill owes for dishes added since, is paid, then is overpaid", async () => {
  const { billId, partyId } = await cardPaidWithTip();
  await reopenWithout(billId, 2);
  expect((await keepAsTip(billId, "10.00")).status).toBe(200);
  await closeAfterDecision(billId);
  expect((await reopenInPlace(venue, billId)).status).toBe(200);
  for (const dish of [coffee, coffee, coffee, coffee])
    expect((await sendDish(partyId, billId, dish)).status).toBe(200);
  await closeByPrint(billId);
  const first = [`${RECEIPT.card} 23,00 €`, `${RECEIPT.tip} 13,00 €`];
  expect(await paymentsPrintedAgain(billId, "22,00")).toEqual(first);
  expect((await reopenInPlace(venue, billId)).status).toBe(200);
  await take(billId, "card", "12.00");
  const both = await paymentsPrintedAgain(billId, "22,00");
  expect(both).toEqual([...first, `${RECEIPT.card} 12,00 €`]);
  expect(paidFor(both)).toBe(2200);
  await reopenWithout(billId, 1);
  await closeByPrint(billId);
  expect(await paymentsPrintedAgain(billId, "22,00", 2)).toEqual(both);
});

it("prints the guest's part of a refund that also returns a tip kept later", async () => {
  const { billId, card } = await cardPaidWithTip();
  await reopenWithout(billId, 2);
  expect((await keepAsTip(billId, "10.00")).status).toBe(200);
  await closeAfterDecision(billId);
  await returnTip(billId, card, "13.00");
  await expectReceipts(billId, "23,00", [
    ["20,00", `${RECEIPT.refund} -3,00`],
    ["10,00", `${RECEIPT.refund} -13,00`],
  ]);
});

it("prints a tip kept after the bill closed again on the newest receipt only", async () => {
  const { billId, card } = await cardPaidWithTip();
  await reopenWithout(billId, 2);
  await closeByPrint(billId);
  expect((await keepAsTip(billId, "10.00")).status).toBe(200);
  const original: [string, string] = ["20,00", `${RECEIPT.tip} 3,00`];
  await expectReceipts(billId, "23,00", [original, ["10,00", `${RECEIPT.tip} 13,00`]]);
  await returnTip(billId, card, "4.00", true);
  await expectReceipts(billId, "23,00", [
    original,
    ["10,00", `${RECEIPT.tip} 9,00`, `${RECEIPT.refund} -4,00`],
  ]);
});

async function reopenAndDiscount(billId: string, amount: string) {
  expect((await reopenInPlace(venue, billId)).status).toBe(200);
  const { discountDish } = settledBillSteps(() => venue);
  expect((await discountDish(billId, "Croquettes", amount)).status).toBe(200);
}

it("prints on a day-close receipt the part of a later kept tip its card already overpaid", async () => {
  const { billId } = await dayClosedOverpaid();
  await reopenAndDiscount(billId, "2.00");
  expect((await keepAsTip(billId, "7.00")).status).toBe(200);
  await closeAfterDecision(billId);
  await expectReceipts(billId, "18,00", [
    ["10,00", `${RECEIPT.tip} 8,00`],
    ["8,00", `${RECEIPT.tip} 10,00`],
  ]);
});

it("adds up on the receipt a tip was kept on after a later refund for the meal", async () => {
  const { billId, card } = await cardPaidWithTip("30.00", "Croquettes");
  await reopenWithout(billId, 3);
  expect((await keepAsTip(billId, "10.00")).status).toBe(200);
  await closeAfterDecision(billId);
  await reopenAndDiscount(billId, "5.00");
  const given = await giveBack(billId, card, "5.00", randomUUID(), { asManager: true });
  expect(given.json).toMatchObject({ refund: { state: "completed" } });
  await closeAfterDecision(billId);
  const back = `${RECEIPT.refund} -5,00`;
  const receipts: [string, ...string[]][] = [
    ["20,00", `${RECEIPT.tip} 8,00`, back],
    ["15,00", `${RECEIPT.tip} 13,00`, back],
  ];
  await expectReceipts(billId, "33,00", receipts, 1);
});

it("moves the last tip kept back to its own card's meal money on the receipt before it", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes", "Croquettes");
  for (const amount of ["20.00", "10.00"]) await take(billId, "card", amount);
  for (const lineNo of [3, 2]) {
    await reopenWithout(billId, lineNo);
    expect((await keepAsTip(billId, "10.00")).status).toBe(200);
    await closeAfterDecision(billId);
  }
  const [newer, tip] = [`${RECEIPT.card} 10,00`, `${RECEIPT.tip} 10,00`];
  await expectReceipts(billId, "20,00", [
    ["30,00", newer],
    ["20,00", newer, tip],
    ["10,00", tip, newer, tip],
  ]);
});

it.each([
  { kind: "day-closed", kept: "5.00", charge: "18,00", tip: "4,00" },
  { kind: "reopened", kept: "10.00", charge: "23,00", tip: "9,00" },
])(
  "adds up to its total on a full invoice of a $kind receipt whose later kept tip partly went back",
  async ({ kind, kept, charge, tip }) => {
    const { billId, card } = await (kind === "reopened" ? cardPaidWithTip() : dayClosedOverpaid());
    if (kind === "reopened") await reopenWithout(billId, 2);
    expect((await keepAsTip(billId, kept)).status).toBe(200);
    if (kind === "reopened") await closeAfterDecision(billId);
    await returnTip(billId, card, "4.00", true);
    const receiptId = brandSaleId(await saleOf(venue, billId));
    const rows = await paymentsOnPaper((await reissue(venue, receiptId)).invoiceSaleId, "10,00");
    expect(rows).toEqual([
      `${RECEIPT.card} ${charge} €`,
      `${RECEIPT.tip} ${tip} €`,
      `${RECEIPT.refund} -4,00 €`,
    ]);
    expect(paidFor(rows)).toBe(1000);
  },
);

/** A 43.00 bill paid with a 28.00 advance and a card, 10.00 of the card kept as tip for a cancelled
 * dish, whose advance Give money back then took off its receipt. */
async function advanceBackedOutAfterKeptTip() {
  const party = await seatedWith(venue, "Octopus", "Croquettes", "Croquettes");
  const billId = party.tabId;
  expect((await sendDish(party.partyId, billId, coffee)).status).toBe(200);
  const {
    advance,
    tenderOf,
    giveBack: giveMoneyBack,
  } = advanceBills(() => ({
    venue,
    offerFor: venue.offerFor,
  }));
  await advance(billId, "28.00");
  await take(billId, "hand-keyed", "15.00");
  await reopenWithout(billId, 2);
  expect((await keepAsTip(billId, "10.00")).status).toBe(200);
  await closeAfterDecision(billId);
  const receipt = await saleOf(venue, billId);
  await giveMoneyBack(receipt, "5.00", await tenderOf(receipt));
  await giveMoneyBack(receipt, "3.00");
  return { ...party, billId };
}

async function closeWithCoffee(partyId: string, billId: string) {
  expect((await reopenInPlace(venue, billId)).status).toBe(200);
  expect((await sendDish(partyId, billId, coffee)).status).toBe(200);
  await take(billId, "cash", "3.00");
}

it("prints a kept tip on the newest full invoice, and the one before, once an advance went back", async () => {
  const { partyId, billId } = await advanceBackedOutAfterKeptTip();
  const receiptId = brandSaleId(await saleOf(venue, billId));
  const { invoiceSaleId } = await reissue(venue, receiptId);
  await closeWithCoffee(partyId, billId);
  const [newest] = venue.db.all<{ id: string }>(
    sql`select id from sales where restates_sale_id = ${invoiceSaleId}`,
  );
  const card = [`${RECEIPT.card} 15,00 €`, `${RECEIPT.tip} 10,00 €`];
  const coffeePaid = `${RECEIPT.cash} 3,00 €`;
  expect(await paymentsOnPaper(newest!.id, "28,00")).toEqual([...card, coffeePaid]);
  const invoice = await paymentsOnPaper(invoiceSaleId, "25,00");
  expect(invoice.slice(0, 2)).toEqual(card);
});

async function emergencyRefund(payment: string, kept: boolean) {
  const source = await seedNode(venue.db);
  await venue.db.execute(sql`insert into handover_activations
    (operation_id, scenario, source_node_id, destination_node_id, evidence, person_id, activated_at)
    values (${randomUUID()}, 'emergency', ${source}, ${venue.cfg.nodeId}, '{}', ${venue.adminId}, ${new Date().toISOString()})`);
  await returnedRefund(payment, source, kept ? 0 : 100, kept ? 100 : 0);
}

async function returnedRefund(payment: string, source: string, applied: number, tip = 0) {
  const at = new Date().toISOString();
  await venue.db.execute(sql`insert into refunds
    (id, sale_id, tender_id, submission_id, fingerprint, applied_amount, tip_amount, kept_tip_amount, reason,
     authorized_by, requested_by, source, device_id, node_id, method, state, created_at, completed_at)
    select ${randomUUID()}, sale_id, id, ${randomUUID()}, 'return', ${applied}, ${tip}, ${tip}, 'Return',
      ${venue.adminId}, ${venue.adminId}, 'device', ${venue.deviceId}, ${source}, 'cash', 'completed', ${at}, ${at}
    from tenders where bill_payment_id = ${payment}`);
}

it("can keep the excess after an emergency switch even when a payout is blocked", async () => {
  const { tabId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const payment = await take(tabId, "cash", "20.00");
  await emergencyRefund(payment, false);
  expect((await reopenInPlace(venue, tabId)).status).toBe(200);
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 2)).status).toBe(200);
  const kept = await keepAsTip(tabId, "9.00");
  expect(kept.status, JSON.stringify(kept.json)).toBe(200);
  expect(kept.json).toMatchObject({ status: "open", overpaid: "0.00" });
  await closeAfterDecision(tabId);
});

it("shows no refundable money on a payment partly refunded by the emergency source", async () => {
  const { tabId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const payment = await take(tabId, "card", "20.00");
  expect((await reopenInPlace(venue, tabId)).status).toBe(200);
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 2)).status).toBe(200);
  expect((await keepAsTip(tabId, "10.00")).status).toBe(200);
  await closeAfterDecision(tabId);
  await emergencyRefund(payment, true);
  const answer = await giveBack(tabId, payment, "1.00", randomUUID(), { asManager: true });
  expect(answer).toMatchObject({ status: 409, json: { code: "tender.refunded_on_another_box" } });
  expect(await balanceOf(tabId)).toMatchObject({
    payments: [{ refundable: { applied: "0.00", tip: "0.00" } }],
  });
  const filter = parseTransactionsQuery(new URLSearchParams({ preset: "any", type: "overpaid" }));
  const page = await inTx(venue, (tx) => readFindTransactions(tx, filter));
  expect(page.rows.find((row) => row.workingOrderId === tabId)?.keptTips).toMatchObject([
    { amount: "10.00", remaining: "9.00", refundable: "0.00", refunds: [{ amount: "1.00" }] },
  ]);
});

it("alerts once for only the excess across refunds before and after settlement", async () => {
  const { tabId } = await seatedWith(venue, "Red wine bottle");
  const payment = await take(tabId, "cash", "20.00");
  expect(await giveBack(tabId, payment, "5.00", randomUUID(), { asManager: true })).toMatchObject({
    status: 200,
  });
  const second = await take(tabId, "cash", "15.00");
  const source = await seedNode(venue.db);
  const shown = async () =>
    (await inTx(venue, listOpenIncidents)).filter((a) => a.params.orderId === tabId);
  const alerts = async () => {
    for (const at of [new Date(), new Date()]) await raiseExcessRefunds(venue.db, at);
    return shown();
  };
  const handle = async (amount: string) => {
    const open = await alerts();
    expect(open.map((a) => a.params.amount)).toEqual([amount]);
    const mark = { id: open[0]!.id, personId: venue.adminId, handledAt: new Date() };
    await inTx(venue, (tx) => markIncidentHandled(tx, mark));
  };
  await returnedRefund(payment, source, 1500);
  expect(await alerts()).toEqual([]);
  await returnedRefund(payment, source, 1000);
  expect(await alerts()).toMatchObject([
    {
      code: "bill.excess_refund",
      params: { orderId: tabId, receipt: true, invoice: expect.any(String), amount: "10.00" },
    },
  ]);
  await handle("10.00");
  expect(await alerts()).toEqual([]);
  await returnedRefund(payment, source, 200);
  expect(await alerts()).toHaveLength(1);
  await returnedRefund(payment, source, 300);
  venue.db.run(sql`create trigger refuse before insert on incidents
    when new.code = 'bill.excess_refund' begin select raise(abort, 'refused'); end`);
  await expect(alerts().finally(() => venue.db.run(sql`drop trigger refuse`))).rejects.toThrow();
  expect((await shown()).map((a) => a.params.amount)).toEqual(["12.00"]);
  await returnedRefund(second, source, 1600);
  await handle("15.00");
  await handle("1.00");
  expect(await alerts()).toEqual([]);
});

it("finds each box's refunds of a payment by its sale, not by reading every completed refund", async () => {
  const plan = await inTx(venue, async (tx) => {
    const explain = { all: (query: SQL) => tx.all(sql`explain query plan ${query}`) };
    return excessRefunds(explain as unknown as Transaction) as unknown as { detail: string }[];
  });
  const steps = plan.map((step) => step.detail).filter((detail) => /^\w+ o\b/.test(detail));
  expect([...new Set(steps)]).toEqual([
    "SEARCH o USING INDEX refunds_sale_submission_key (sale_id=?)",
  ]);
});

it.each(["overpaid", "keptTip"] as const)(
  "says a cash refund of %s sent again was already paid, and a new one was not",
  async (what) => {
    const { billId, paymentId } = await overpaidBill();
    if (what === "keptTip") expect((await keepAsTip(billId, "5.00")).status).toBe(200);
    const drawers = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
    const refund = (amount: string, submissionId = randomUUID()) =>
      what === "keptTip"
        ? giveBack(billId, paymentId, "0.00", submissionId, {
            keptTip: true,
            tip: amount,
            asManager: true,
          })
        : giveBack(billId, paymentId, amount, submissionId, { overpaid: true });
    const before = await drawers();
    const refundsBefore = await venue.db.$count(refunds);
    const submissionId = randomUUID();

    const first = await refund("3.00", submissionId);
    expect(first.json).toMatchObject({ replayed: false, refund: { state: "completed" } });
    expectRepeated(await refund("3.00", submissionId), first);
    expect(await venue.db.$count(refunds)).toBe(refundsBefore + 1);
    expect(await drawers()).toBe(before + 1);

    expect((await refund("2.00")).json).toMatchObject({
      replayed: false,
      refund: { state: "completed" },
    });
    expect(await drawers()).toBe(before + 2);
  },
);

it("returns part of a Keep and refuses a stale second request without spending ordinary tips", async () => {
  const { billId, paymentId } = await overpaidBill("card", false, ["15.00"], "6.00");
  expect((await keepAsTip(billId, "5.00")).status).toBe(200);
  const refund = (tip: string, submissionId = randomUUID()) =>
    giveBack(billId, paymentId, "0.00", submissionId, { keptTip: true, tip, asManager: true });
  const first = randomUUID();
  expect((await refund("3.00", first)).json).toMatchObject({
    refund: { state: "completed" },
    balance: { tips: "8.00" },
  });
  expect((await refund("3.00", first)).status).toBe(200);
  expect((await refund("3.00")).json).toMatchObject({
    code: "bill.refund_exceeds_payment",
    params: { tip: "2.00" },
  });
  expect((await refund("2.00")).json).toMatchObject({
    refund: { state: "completed" },
    balance: { tips: "6.00", outstanding: "0.00" },
  });
});

function destination(
  paymentId: string,
  method: "cash" | "card" | "outside_waitron",
  maximum: string,
) {
  return {
    method,
    paymentId,
    maximum,
    available: true,
    reason: null,
  };
}

it("offers the kept 5.00 in cash or on the newer of two 12.00 cards", async () => {
  const { tabId: billId, partyId } = await seatedWith(venue, "Croquettes", "Croquettes");
  for (let i = 0; i < 3; i++) expect((await sendDish(partyId, billId, coffee)).status).toBe(200);
  await take(billId, "card", "12.00");
  const second = await take(billId, "card", "12.00");
  await payForCroquettes(partyId, billId);
  expect((await keepAsTip(billId, "5.00")).status).toBe(200);
  expect((await balanceOf(billId)).refundDestinations).toEqual({
    overpaid: [],
    keptTip: [
      destination(second, "cash", "5.00"),
      destination(second, "card", "5.00"),
      destination(second, "outside_waitron", "5.00"),
    ],
  });
  expect(
    (
      await giveBack(billId, second, "0.00", randomUUID(), {
        keptTip: true,
        tip: "5.00",
        asManager: true,
      })
    ).status,
  ).toBe(200);
  expect(await balanceOf(billId)).not.toHaveProperty("refundDestinations");
});

it("offers the card holding the excess before and after day close", async () => {
  const { billId, paymentIds } = await overpaidBill("card", false, ["12.00", "3.00"]);
  const [large, small] = paymentIds;
  expect((await balanceOf(billId)).refundDestinations).toEqual({
    keptTip: [],
    overpaid: [
      destination(large!, "cash", "5.00"),
      destination(large!, "card", "5.00"),
      destination(large!, "outside_waitron", "5.00"),
    ],
  });
  expect((await giveBack(billId, small!, "2.00")).status).toBe(200);
  expect((await closeBillOnNextDay(venue, billId)).outcome.kind).toBe("issued");
  expect((await balanceOf(billId)).refundDestinations).toEqual({
    keptTip: [],
    overpaid: [
      destination(large!, "cash", "3.00"),
      destination(large!, "card", "3.00"),
      destination(large!, "outside_waitron", "3.00"),
    ],
  });
});

it.each(["cash", "card"] as const)(
  "accepts the offered %s maximum after reopening and cancelling a dish",
  async (method) => {
    const { tabId } = await seatedWith(venue, "Croquettes", "Croquettes");
    const older = await take(tabId, "card", "12.00");
    const newer = await take(tabId, "card", "8.00");
    expect((await reopenInPlace(venue, tabId)).status).toBe(200);
    expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 2)).status).toBe(200);
    const balance = await balanceOf(tabId);
    expect(older).not.toBe(newer);
    expect(balance.refundDestinations).toEqual({
      overpaid: [
        destination(older, "cash", "10.00"),
        destination(older, "card", "10.00"),
        destination(older, "outside_waitron", "10.00"),
      ],
      keptTip: [],
    });
    const result = await giveBack(tabId, older, "10.00", randomUUID(), {
      overpaid: true,
      asManager: true,
      ...(method === "cash" ? { cashInstead: true as const } : {}),
    });
    expect(result.json).toMatchObject({
      refund: { state: "completed" },
      balance: { status: "open", overpaid: "0.00" },
    });
    await closeAfterDecision(tabId);
  },
);

it("limits the offered refund to what the provider has left on the card", async () => {
  const { billId, paymentId } = await overpaidBill("card");
  const capture = await findPaymentByBillPayment(venue.db, paymentId);
  await inTx(venue, (tx) =>
    recordRefund(tx, {
      provider: capture!.provider,
      paymentRef: capture!.paymentRef,
      amount: centsToDecimal(1200),
      providerRefundRef: randomUUID(),
    }),
  );
  expect((await balanceOf(billId)).refundDestinations).toEqual({
    overpaid: [
      destination(paymentId, "cash", "3.00"),
      destination(paymentId, "card", "3.00"),
      destination(paymentId, "outside_waitron", "3.00"),
    ],
    keptTip: [],
  });
  const result = await giveBack(billId, paymentId, "3.00", randomUUID(), {
    overpaid: true,
    asManager: true,
  });
  expect(result.json).toMatchObject({ refund: { state: "completed" } });
});

it.each(["cash", "outside_waitron"] as const)(
  "lists a tip kept after day close and given back by %s in the switch warning",
  async (method) => {
    const { billId, paymentId } = await overpaidBill("cash");
    const { closedAt } = await closeBillOnNextDay(venue, billId);
    const app = venue.appAt(clockAtIso(new Date(closedAt.getTime() + 60_000).toISOString()));
    expect((await keepAsTip(billId, "5.00", randomUUID(), app)).status).toBe(200);
    const outside = method === "outside_waitron" && { outside: true as const };
    const refund = { keptTip: true, tip: "5.00", ...outside } as const;
    const answer = await refundAsManager({ ...venue, app }, billId, paymentId, "0.00", refund);
    expect(answer.status).toBe(200);
    const { money } = (await returnMoney(venue.db)) as { money: { lines: { orderId: string }[] } };
    expect(money.lines.filter((line) => line.orderId === billId)).toMatchObject([
      { cents: 500, tipCents: 500, method, refunded: true },
    ]);
  },
);
