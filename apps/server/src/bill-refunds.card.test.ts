import { pressClose } from "./testing/exactly-paid-fixture.js";
import { guestHistory } from "./guest-order-money.js";
import { dirname } from "node:path";
import { readDrawerCloseReminders } from "./drawer-close-reminders.js";
import { computeDailyClose } from "@waitron/reporting";
import { insertRefundReservation } from "./tender-refund-reservation.js";
import { parseTransactionsQuery } from "./find-bill-query.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { billRefundFields, seedCashWithTip } from "./testing/bill-payment-fixture.js";
import { personHolding, sessionHolding } from "./testing/session-holding.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { readBillBalance } from "./bill-balance.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { expectRepeated } from "./testing/give-back-repeat.js";
import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { TradingAdmission } from "./trading-admission.js";
import { observedOrderSender } from "./testing/order-writer-fixture.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  openVenueDatabase,
  readVenueClock,
  refunds,
  sales,
  devices,
  drawerEntries,
  drawerOpens,
  incidents,
  diningTables,
  partyTables,
  printJobs,
  printers,
  roles,
  withTransaction,
  withFoldedPersonChanges,
  workingOrders,
} from "@waitron/db";
import type { TrustedClock } from "@waitron/fiscal";
import {
  hashPin,
  loginWithPin,
  persons,
  PIN_THROTTLE_FREE_ATTEMPTS,
  startManagementSession,
} from "@waitron/identity";
import { loadKeyRing } from "@waitron/credentials";
import type { PaymentProvider, RefundAnswer, RefundLookup } from "@waitron/payments";
import { findPaymentByBillPayment, payments, recordRefund } from "@waitron/payments";
import { SumUpCloudProvider } from "@waitron/payments-sumup";
import type { SumUpClient, SumUpTransaction } from "@waitron/payments-sumup";
import { AppError, businessDayAt, businessDayBounds, decimal, jobOrigin } from "@waitron/shared";
import type { RefundScript } from "@waitron/payments/src/testing/fake-provider.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { refundFingerprint, refundPayment, refundProvidersOf } from "./bill-refunds.js";
import { staffActivity } from "@waitron/workforce";
import {
  refundOutcome,
  resumeBillCardRefund,
  stopTenderRefundResolvers,
  startTenderRefundResolvers,
} from "./tender-refund-sends.js";
import type { RefundProviderFor } from "./bill-refunds.js";
import type { Logger } from "./logger.js";
import { mountOrdersApi } from "./orders-api.js";
import { mountPaymentsApi } from "./payments-api.js";
import {
  inTx,
  provisionBillVenue,
  fiscalRecordCount,
  send as rawSend,
  seatedWith,
  statusOf,
  takeContribution,
  tabWith,
  tendersOfBill,
  type Answer,
  type BillVenue,
  partyRevisionOf,
  withoutDrawerRight,
} from "./testing/bill-venue.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { clockAtIso, closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { systemClock } from "./till-backend.js";
import { printSaleReceipt } from "./till-sale.js";
import { parkOrder } from "./working-order-open.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { printedLines, withoutRules } from "./testing/decode-ticket.js";
import "./errors.js";
import {
  watchDerivationsAndLock,
  watchedDerivationCount,
  watchedOrder,
} from "./testing/watched-scrypt.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { SESSION_COOKIE } from "./till-session.js";
vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

// A card refund of a bill payment that survives an interruption (bill payments design §6b, §8 tests
// 17–23): the refund row is written before the provider is asked, the call is keyed to the row,
// and an outcome is recorded only on evidence. The provider is the test provider behind the reader
// pool, told what to answer and what to have made; every case opens its own bill.
let venue: BillVenue;
let managerCookie: string;

const quiet: Logger = () => {};
const HOUR = 60 * 60 * 1000;
const RING = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    const session = await withTransaction(db, (tx) =>
      startManagementSession(tx, { method: "password", personId: venue.adminId }),
    );
    managerCookie = `${MANAGEMENT_COOKIE}=${session.token}`;
  },
});

/** The system clock moved by `ms`. */
function clockPlus(ms: number): TrustedClock {
  const base = systemClock();
  return {
    ...base,
    now: () => {
      const at = base.now();
      return { ...at, instant: new Date(at.instant.getTime() + ms) };
    },
  };
}

function managerApp(clock: TrustedClock = systemClock()): Hono {
  const app = new Hono();
  mountPaymentsApi(
    app,
    {
      isPrimary: () => true,
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock,
      cfg: venue.cfg,
      ring: RING,
      environment: "preproduction",
      pool: venue.pool,
      providers: [],
    },
    quiet,
  );
  return app;
}

const bill = (...names: string[]) => tabWith(venue, ...names);

/** A till sign-in on the venue's device for a new person holding `permissions`. */
async function tillCookieHolding(permissions: string[], pin: string) {
  const personId = await personHolding(venue.db, permissions, { pinHash: fixturePinHash(pin) });
  const session = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: venue.deviceId, personId, pin }),
  );
  const device = venue.cookie.split("; ").find((part) => part.startsWith(`${DEVICE_COOKIE}=`));
  return `${SESSION_COOKIE}=${session.token}; ${device}`;
}

async function pay(
  billId: string,
  method: "cash" | "card" | "manual-card",
  amount: string,
  cookie = venue.cookie,
  tip = "0.00",
): Promise<{ id: string; answer: Answer }> {
  const answer = await send(venue.app, cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: method === "manual-card" ? "card" : method,
    ...(method === "cash"
      ? { tendered: amount }
      : { entry: method === "manual-card" ? "manual" : "reader" }),
    applied: amount,
    tip,
    ...(tip !== "0.00" && { addedTip: tip }),
  });
  return { id: (answer.json.payment as { id: string } | undefined)?.id ?? "", answer };
}

interface RefundAsk {
  overpaid?: true;
  submissionId?: string;
  applied: string;
  tip?: string;
  manualConfirmed?: boolean;
  cashInstead?: boolean;
  outside?: true;
  withoutPin?: boolean;
  override?: { personId: string; pin: string };
  app?: Hono;
  cookie?: string;
}

const REASON = "The customer overpaid";

/** A refund request, authorised by the administrator's PIN; answers the request and its id. */
async function refund(billId: string, paymentId: string, ask: RefundAsk) {
  const submissionId = ask.submissionId ?? randomUUID();
  const answer = await send(
    ask.app ?? venue.app,
    ask.cookie ?? venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
    {
      submissionId,
      appliedAmount: ask.applied,
      overpaid: ask.overpaid,
      tipAmount: ask.tip ?? "0.00",
      reason: REASON,
      ...(ask.withoutPin
        ? {}
        : { override: ask.override ?? { personId: venue.adminId, pin: "1234" } }),
      ...(ask.manualConfirmed === undefined ? {} : { manualConfirmed: ask.manualConfirmed }),
      ...(ask.cashInstead === undefined ? {} : { cashInstead: ask.cashInstead }),
      ...(ask.outside && { outside: true }),
    },
  );
  return {
    answer,
    submissionId,
    again: (app?: Hono) => refund(billId, paymentId, { ...ask, submissionId, app }),
  };
}

async function refundRowsOf(paymentId: string) {
  return inTx(venue, (tx) =>
    tx
      .select()
      .from(refunds)
      .where(eq(refunds.billPaymentId, paymentId))
      .orderBy(refunds.createdAt),
  );
}

async function onlyRefundOf(paymentId: string) {
  const rows = await refundRowsOf(paymentId);
  expect(rows).toHaveLength(1);
  return rows[0]!;
}

/** The provider-side refund records, through the payment's `payments` row. */
function providerRefundsOf(billPaymentId: string) {
  return venue.db
    .all<{ amount: number; provider_refund_ref: string | null }>(
      sql`select r.amount, r.provider_refund_ref from payment_refunds r
          join payments p on p.id = r.payment_id
          where p.bill_payment_id = ${billPaymentId} order by r.created_at`,
    )
    .map((row) => ({ amount: row.amount, providerRefundRef: row.provider_refund_ref }));
}

function documentJobs() {
  return inTx(venue, (tx) =>
    tx
      .select({ id: printJobs.id, payload: printJobs.payload })
      .from(printJobs)
      .where(eq(printJobs.kind, "document")),
  );
}

const callsFor = (refundId: string) =>
  venue.card.refundCalls.filter((call) => call.refundId === refundId);

/** The payment's one refund, once its send has reached the provider. */
async function heldSendOf(paymentId: string) {
  let row: Awaited<ReturnType<typeof refundRowsOf>>[number] | undefined;
  await vi.waitFor(async () => {
    [row] = await refundRowsOf(paymentId);
    expect(row === undefined ? [] : callsFor(row.id)).toHaveLength(1);
  });
  return row;
}

const runLoop = (clock: TrustedClock = systemClock()) =>
  recoverTenderRefunds({
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock,
    cfg: venue.cfg,
    refundProviderFor: (name) => venue.pool.get(name),
  });

const LOST: RefundAnswer = { kind: "uncertain", reason: "timeout" };

/**
 * A €40.00 bill (Octopus €20.00, Croquettes €10.00, Croquettes €10.00) with a €20.00 card payment, and
 * a €5.00 refund of it whose send reached nobody and was answered by a timeout: pending, sent once.
 */
async function pendingRefund(first: RefundScript = { made: false, answer: LOST }) {
  const billId = await bill("Octopus", "Croquettes", "Croquettes");
  const card = await pay(billId, "card", "20.00");
  venue.card.scriptNextRefund(first);
  const asked = await refund(billId, card.id, { applied: "5.00" });
  const row = await onlyRefundOf(card.id);
  return { billId, paymentId: card.id, refundId: row.id, asked, row };
}

async function withProvider<T>(
  opts: { window?: number | null; lookups?: RefundLookup },
  fn: () => Promise<T>,
): Promise<T> {
  const window = venue.card.refundResendWindowMs;
  if (opts.window !== undefined) venue.card.refundResendWindowMs = opts.window;
  if (opts.lookups !== undefined) venue.card.scriptLookups(opts.lookups);
  try {
    return await fn();
  } finally {
    venue.card.refundResendWindowMs = window;
    venue.card.scriptLookups(null);
  }
}

function lineIdOf(billId: string, lineNo: number): string {
  const [row] = venue.db.all<{ id: string }>(
    sql`select id from working_order_lines where working_order_id = ${billId} and line_no = ${lineNo}`,
  );
  return row!.id;
}

/** Every refusal of design §8 test 17's list while a refund on the bill is pending. */
async function lockedWrites(billId: string, paymentId: string) {
  const lines = await send(venue.app, venue.cookie, "GET", `/api/working-orders/${billId}/lines`);
  return {
    cash: (await pay(billId, "cash", "5.00")).answer,
    lineEdit: await send(venue.app, venue.cookie, "PUT", `/api/working-orders/${billId}/lines/1`, {
      portionLineNos: [],
      revision: lines.json.revision,
      quantity: "9",
    }),
    reduction: await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2),
    billSplit: await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/bills/${billId}/move-dishes`,
      await observedBillActionBody(venue.db, `/api/bills/${billId}/move-dishes`, {
        lineIds: [lineIdOf(billId, 3)],
        toBillId: null,
        expectedPartyRevision: await partyRevisionOf(venue, billId),
      }),
    ),
    abandon: await send(venue.app, venue.cookie, "DELETE", `/api/working-orders/${billId}`),
    secondRefund: (await refund(billId, paymentId, { applied: "1.00" })).answer,
  };
}

function expectRefusedInProgress(answers: Record<string, Answer>, billId: string) {
  for (const [write, answer] of Object.entries(answers)) {
    expect({ write, status: answer.status, code: answer.json.code }).toEqual({
      write,
      status: 409,
      code: "bill.refund_in_progress",
    });
    expect(answer.json.params).toEqual({ workingOrderId: billId });
  }
}

/** Makes the provider list the whole `captured` of every payment as returned, until the test ends. */
function returnedByProvider(captured: string) {
  const reads: Partial<PaymentProvider> = Object.assign(venue.card, {
    existingRefundRefs: async () => ["outside"],
    lookupCompletedRefunds: async (processorRef: string) => ({
      kind: "known" as const,
      processorRef,
      captured: decimal(captured),
      refunds: [{ providerRefundRef: "outside", amount: decimal(captured) }],
    }),
  });
  onTestFinished(() => {
    delete reads.existingRefundRefs;
    delete reads.lookupCompletedRefunds;
  });
}

const otherPhonePayments = (billId: string) =>
  inTx(
    venue,
    async (tx) =>
      (await guestHistory(tx, await readBillBalance(tx, billId, { now: null }), {})).history
        .payments,
  );

it.each<{
  earlier: string;
  way?: Partial<RefundAsk>;
  method?: string;
  left: string;
  tips: string;
}>([
  { earlier: "none", left: "2.50", tips: "0.00" },
  { earlier: "to the card", way: {}, left: "1.50", tips: "0.00" },
  { earlier: "in cash", way: { cashInstead: true }, method: "cash", left: "2.50", tips: "-1.00" },
  {
    earlier: "outside Waitron",
    way: { outside: true },
    method: "outside_waitron",
    left: "2.50",
    tips: "-1.00",
  },
])(
  "keeps the tip private when the provider already returned the whole payment (earlier €1.00 tip refund: $earlier)",
  async ({ way, method, left, tips }) => {
    // An open bill refuses part of an ordinary tip on its own.
    const billId = way
      ? (await seatedWith(venue, "Croquettes")).tabId
      : await bill("Octopus", "Croquettes");
    const card = await pay(billId, "card", "10.00", venue.cookie, "2.50");
    const tipBack = { applied: "0.00", tip: "1.00", ...way };
    if (way) expect((await refund(billId, card.id, tipBack)).answer).toMatchObject({ status: 200 });
    returnedByProvider("12.50");
    expect((await refund(billId, card.id, { applied: "4.00" })).answer).toMatchObject({
      json: { refund: { state: "failed", returned: left === "1.50" ? "11.50" : "12.50" } },
    });
    await inTx(venue, async (tx) => {
      const balance = await readBillBalance(tx, billId, { now: null });
      for (const [viewer, tip, tipAmount, total, first] of [
        ["collection", "2.50", left, tips, way ? [{ tipAmount: "1.00", method }] : []],
        [{}, "0.00", "0.00", "0.00", []],
      ] as const) {
        expect((await guestHistory(tx, balance, viewer)).history).toMatchObject({
          tips: total,
          payments: [
            {
              applied: "10.00",
              tip,
              refunds: [...first, { state: "completed", appliedAmount: "10.00", tipAmount }],
            },
          ],
        });
      }
    });
  },
);

it("says SumUp already returned an open bill's payment, on the press and on its repeat", async () => {
  const billId = await bill("Octopus", "Croquettes");
  const card = await pay(billId, "card", "20.00");
  returnedByProvider("20.00");
  const { answer, again } = await refund(billId, card.id, { applied: "4.00" });
  const said = { status: 200, json: { refund: { state: "failed", returned: "20.00" } } };
  expect(answer).toMatchObject(said);
  expect((await again()).answer).toMatchObject(said);
  expect(callsFor((await onlyRefundOf(card.id)).id)).toEqual([]);
});

it("says so in the bill's own list too, where the till finds a refund whose answers were lost", async () => {
  const billId = await bill("Octopus", "Croquettes");
  const card = await pay(billId, "card", "20.00");
  returnedByProvider("20.00");
  await refund(billId, card.id, { applied: "4.00" });
  const read = await send(venue.app, venue.cookie, "GET", `/api/working-orders/${billId}/payments`);
  expect(read.json.payments).toMatchObject([
    { id: card.id, refunds: [{ state: "failed", returned: "20.00" }] },
  ]);
});

it("refuses cash on a paid bill's payment SumUp already returned, opening no drawer", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes");
  const card = await pay(billId, "card", "10.00");
  returnedByProvider("10.00");
  expect((await refund(billId, card.id, { applied: "4.00" })).answer).toMatchObject({
    status: 200,
    json: { refund: { state: "failed", returned: "10.00" } },
  });
  const drawers = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
  const before = await drawers();
  expect(
    (await refund(billId, card.id, { applied: "4.00", cashInstead: true })).answer,
  ).toMatchObject({
    status: 409,
    json: { code: "tender.refunded_elsewhere", params: { money: "10.00" } },
  });
  expect(await drawers()).toBe(before);
});

describe("cash on a bill's payment SumUp already returned, for no receipt or for money paid on top", () => {
  const saved = async () => [
    await venue.db.$count(refunds),
    await venue.db.$count(drawerOpens),
    await venue.db.$count(printJobs, eq(printJobs.kind, "drawer")),
  ];
  const refusal = (money: string) => ({
    status: 409,
    json: { code: "tender.refunded_elsewhere", params: { money } },
  });
  /** Two cards of 10.00 on a bill still open, the first one seen returned by a card refund. */
  async function openWithOneReturned(before?: (billId: string, cardId: string) => Promise<void>) {
    const billId = await bill("Octopus", "Croquettes");
    const a = await pay(billId, "card", "10.00");
    const b = await pay(billId, "card", "10.00");
    await before?.(billId, a.id);
    returnedByProvider("10.00");
    expect((await refund(billId, a.id, { applied: "4.00" })).answer).toMatchObject({
      status: 200,
      json: { refund: { state: "failed", returned: "10.00" } },
    });
    return { billId, a: a.id, b: b.id };
  }

  it("refuses it on an open bill, saving nothing", async () => {
    const { billId, a } = await openWithOneReturned();
    const before = await saved();
    const { answer } = await refund(billId, a, { applied: "4.00", cashInstead: true });
    expect(answer).toMatchObject(refusal("10.00"));
    expect(await saved()).toEqual(before);
  });

  it.each(["open", "paid"])(
    "refuses it outside Waitron too on an %s bill, saving nothing",
    async (at) => {
      const { billId, a } = await openWithOneReturned();
      if (at === "paid") {
        await pay(billId, "cash", "10.00");
        expect(await statusOf(venue, billId)).toBe("settled");
      }
      const before = await saved();
      const { answer } = await refund(billId, a, { applied: "4.00", outside: true });
      expect(answer).toMatchObject(refusal("10.00"));
      expect(await saved()).toEqual(before);
    },
  );

  it("still asks SumUp again by card", async () => {
    const { billId, a } = await openWithOneReturned();
    expect((await refund(billId, a, { applied: "4.00" })).answer).toMatchObject({
      status: 200,
      json: { refund: { state: "failed", returned: "10.00" } },
    });
  });

  it("still pays cash for the bill's other card", async () => {
    const { billId, b } = await openWithOneReturned();
    const { answer } = await refund(billId, b, { applied: "4.00", cashInstead: true });
    expect(answer).toMatchObject({ status: 200, json: { refund: { state: "completed" } } });
    expect(await onlyRefundOf(b)).toMatchObject({ method: "cash", appliedAmount: 400 });
  });

  it("answers again a cash press paid before SumUp showed the return", async () => {
    let press!: Awaited<ReturnType<typeof refund>>;
    const { billId, a } = await openWithOneReturned(async (id, cardId) => {
      press = await refund(id, cardId, { applied: "2.00", cashInstead: true });
      expect(press.answer.status).toBe(200);
    });
    const before = await saved();
    const { answer } = await press.again();
    expect(answer.status).toBe(200);
    expect(answer.json.refund).toEqual(press.answer.json.refund);
    expect(await saved()).toEqual(before);
    const { answer: another } = await refund(billId, a, { applied: "2.00", cashInstead: true });
    expect(another).toMatchObject(refusal("10.00"));
  });

  it("refuses it on a bill closed the next day, from the till and from a Dashboard window opened before", async () => {
    const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
    const a = await pay(billId, "card", "8.00");
    await pay(billId, "card", "6.00");
    await pay(billId, "card", "5.00");
    expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).status).toBe(200);
    const { closedAt } = await closeBillOnNextDay(venue, billId);
    const clock = clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString());
    const till = { app: venue.appAt(clock), applied: "8.00", overpaid: true as const };
    returnedByProvider("8.00");
    expect((await refund(billId, a.id, till)).answer).toMatchObject({
      status: 200,
      json: { refund: { state: "failed", returned: "8.00" } },
    });
    const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
    const before = await saved();
    expect((await refund(billId, a.id, { ...till, cashInstead: true })).answer).toMatchObject(
      refusal("8.00"),
    );
    expect(
      await send(
        dashboardOrders(clock),
        managerCookie,
        "POST",
        `/management-api/orders/${billId}/payments/${a.id}/refunds`,
        {
          submissionId: randomUUID(),
          overpaid: true,
          appliedAmount: "9.00",
          tipAmount: "0.00",
          reason: REASON,
          drawer: device!.cashDrawerPrinterId!,
          balanceSeen: "9.00",
          split: true,
          cashInstead: true,
        },
      ),
    ).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed", params: { overpaid: "9.00" } },
    });
    expect(await saved()).toEqual(before);
  });
});

describe("combined cash on a bill when SumUp already returned one of its cards", () => {
  /** A bill of 10.00 closed the next day with cards of 8.00, 6.00 and 5.00, 9.00 of it paid over. */
  async function closedWithThreeCards() {
    const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
    const a = await pay(billId, "card", "8.00");
    const b = await pay(billId, "card", "6.00");
    await pay(billId, "card", "5.00");
    expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).status).toBe(200);
    const { closedAt } = await closeBillOnNextDay(venue, billId);
    const clock = clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString());
    return { billId, a: a.id, b: b.id, clock };
  }
  const drawers = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
  const offer = (
    method: "cash" | "card" | "outside_waitron",
    maximum: string,
    source: { paymentId: string } | { shares: { paymentId: string; amount: string }[] },
  ) => ({ method, ...source, maximum, available: true, reason: null });
  const offersOf = (billId: string) =>
    inTx(
      venue,
      async (tx) => (await readBillBalance(tx, billId, { now: null })).refundDestinations,
    );
  const seeReturned = async (billId: string, id: string, captured: string, ask: RefundAsk) => {
    returnedByProvider(captured);
    expect((await refund(billId, id, ask)).answer).toMatchObject({
      json: { refund: { state: "failed", returned: captured } },
    });
  };

  it("offers and pays the other card's share, then refuses the returned one", async () => {
    const { billId, a, b, clock } = await closedWithThreeCards();
    const till = { app: venue.appAt(clock), overpaid: true as const };
    const cards = [
      offer("card", "8.00", { paymentId: a }),
      offer("card", "1.00", { paymentId: b }),
    ];
    const shares = [
      { paymentId: a, amount: "8.00" },
      { paymentId: b, amount: "1.00" },
    ];
    expect(await offersOf(billId)).toEqual({
      overpaid: [
        offer("cash", "9.00", { shares }),
        ...cards,
        offer("outside_waitron", "9.00", { shares }),
      ],
      keptTip: [],
    });
    await seeReturned(billId, a, "8.00", { ...till, applied: "8.00" });
    expect(await offersOf(billId)).toEqual({
      overpaid: [
        offer("cash", "1.00", { paymentId: b }),
        ...cards,
        offer("outside_waitron", "1.00", { paymentId: b }),
      ],
      keptTip: [],
    });

    const before = await drawers();
    expect(
      (await refund(billId, b, { ...till, applied: "1.00", cashInstead: true })).answer,
    ).toMatchObject({
      status: 200,
      json: {
        refund: { state: "completed", appliedAmount: "1.00" },
        balance: { overpaid: "8.00" },
      },
    });
    expect(await drawers()).toBe(before + 1);

    expect(await offersOf(billId)).toEqual({
      overpaid: [
        offer("cash", "8.00", { paymentId: a }),
        cards[0],
        offer("outside_waitron", "8.00", { paymentId: a }),
      ],
      keptTip: [],
    });
    expect(
      (await refund(billId, a, { ...till, applied: "8.00", cashInstead: true })).answer,
    ).toMatchObject({
      status: 409,
      json: { code: "tender.refunded_elsewhere", params: { money: "8.00" } },
    });
    expect(await drawers()).toBe(before + 1);
  });

  it("offers only the first card's share when the second was returned", async () => {
    const { billId, a, b, clock } = await closedWithThreeCards();
    await seeReturned(billId, b, "6.00", {
      app: venue.appAt(clock),
      overpaid: true,
      applied: "1.00",
    });
    expect(await offersOf(billId)).toEqual({
      overpaid: [
        offer("cash", "8.00", { paymentId: a }),
        offer("card", "8.00", { paymentId: a }),
        offer("card", "1.00", { paymentId: b }),
        offer("outside_waitron", "8.00", { paymentId: a }),
      ],
      keptTip: [],
    });
  });

  it("offers the Dashboard the other card's share, which it can pay", async () => {
    const { billId, a, b, clock } = await closedWithThreeCards();
    await seeReturned(billId, a, "8.00", {
      app: venue.appAt(clock),
      overpaid: true,
      applied: "8.00",
    });
    const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
    const before = await drawers();
    const press = (paymentId: string, appliedAmount: string, balanceSeen: string) =>
      send(
        dashboardOrders(clock),
        managerCookie,
        "POST",
        `/management-api/orders/${billId}/payments/${paymentId}/refunds`,
        {
          submissionId: randomUUID(),
          overpaid: true,
          appliedAmount,
          tipAmount: "0.00",
          reason: REASON,
          drawer: device!.cashDrawerPrinterId!,
          balanceSeen,
          cashInstead: true,
        },
      );
    expect(await press(b, "1.00", "9.00")).toMatchObject({
      status: 200,
      json: { balance: { overpaid: "8.00" } },
    });
    expect(await drawers()).toBe(before + 1);
    expect(await press(a, "8.00", "8.00")).toMatchObject({
      status: 409,
      json: { code: "tender.refunded_elsewhere", params: { money: "8.00" } },
    });
    expect(await drawers()).toBe(before + 1);
  });

  it("leaves the returned card out of the cash for a kept tip", async () => {
    const { billId, a, b, clock } = await closedWithThreeCards();
    expect(
      await send(
        dashboardOrders(clock),
        managerCookie,
        "POST",
        `/management-api/orders/${billId}/overpaid/keep-as-tip`,
        { submissionId: randomUUID(), overpaid: "9.00" },
      ),
    ).toMatchObject({ status: 200 });
    const cash = async () => (await offersOf(billId))?.keptTip.filter((o) => o.method === "cash");
    expect(await cash()).toMatchObject([{ maximum: "9.00" }]);
    returnedByProvider("8.00");
    const tipOf = (paymentId: string, tipAmount: string, way: object) =>
      send(
        venue.appAt(clock),
        venue.cookie,
        "POST",
        `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
        {
          submissionId: randomUUID(),
          appliedAmount: "0.00",
          tipAmount,
          keptTip: true,
          reason: "Tip",
          override: { personId: venue.adminId, pin: "1234" },
          ...way,
        },
      );
    expect(await tipOf(a, "8.00", {})).toMatchObject({
      json: { refund: { state: "failed", returned: "8.00" } },
    });
    expect(await offersOf(billId)).toEqual({
      overpaid: [],
      keptTip: [
        offer("cash", "1.00", { paymentId: b }),
        offer("card", "8.00", { paymentId: a }),
        offer("card", "1.00", { paymentId: b }),
        offer("outside_waitron", "1.00", { paymentId: b }),
      ],
    });
    const before = await drawers();
    expect(await tipOf(b, "1.00", { cashInstead: true })).toMatchObject({
      status: 200,
      json: { refund: { state: "completed" } },
    });
    expect(await drawers()).toBe(before + 1);
  });
});

describe("who may refund a bill payment (one refund window §2.6)", () => {
  /** A cash payment taken `minutes` from the start of the venue's current trading day. */
  async function cashReceivedAtDayStartPlus(billId: string, minutes: number) {
    const start = await withTransaction(venue.db, async (tx) => {
      const clock = await readVenueClock(tx);
      return businessDayBounds(clock, businessDayAt(clock, new Date())).startAt;
    });
    const at = new Date(Date.parse(start) + minutes * 60_000).toISOString();
    const answer = await send(
      venue.appAt(clockAtIso(at)),
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "cash",
        tendered: "10.00",
        applied: "10.00",
        tip: "0.00",
      },
    );
    expect(answer.status).toBe(200);
    const payment = answer.json.payment as { id: string; receivedAt: string };
    expect(payment.receivedAt).toBe(at);
    return payment.id;
  }

  it("lets a person who takes payments refund a whole card payment to the card, with no PIN", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const card = await pay(billId, "card", "30.00");
    expect(card.answer.status).toBe(200);

    const { answer } = await refund(billId, card.id, { applied: "30.00", withoutPin: true });

    expect(answer.json).toMatchObject({ refund: { state: "completed", appliedAmount: "30.00" } });
    expect(await onlyRefundOf(card.id)).toMatchObject({
      requestedBy: venue.operatorId,
      authorizedBy: venue.operatorId,
    });
  });

  it("refuses a cash refund of a cash payment received before today's changeover without the cash permission", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const cash = { id: await cashReceivedAtDayStartPlus(billId, -1) };

    const { answer } = await refund(billId, cash.id, { applied: "10.00", withoutPin: true });

    expect(answer).toMatchObject({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expect(await refundRowsOf(cash.id)).toEqual([]);
  });

  it("lets a person who takes payments refund in cash a cash payment received at today's changeover", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const cash = { id: await cashReceivedAtDayStartPlus(billId, 0) };

    const { answer } = await refund(billId, cash.id, { applied: "10.00", withoutPin: true });

    expect(answer.json).toMatchObject({ refund: { state: "completed" } });
    expect(await onlyRefundOf(cash.id)).toMatchObject({ authorizedBy: venue.operatorId });
  });

  it("checks the tip and meal separately on the same cash payment today", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const id = await seedCashWithTip(venue.db, billId, venue.operatorId);
    const tip = { applied: "8.00", tip: "1.00" };
    const refused = await refund(billId, id, { ...tip, applied: "10.00", withoutPin: true });
    expect(refused.answer).toMatchObject({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expect(await refundRowsOf(id)).toEqual([]);
    const meal = await refund(billId, id, { applied: "2.00", withoutPin: true });
    expect(meal.answer.json).toMatchObject({
      refund: { state: "completed" },
      balance: {
        payments: [{ refundNeeds: { inCash: "payment.take", tipInCash: "sale.refund" } }],
      },
    });
    const approved = await refund(billId, id, tip);
    expect(approved.answer.json).toMatchObject({
      refund: { state: "completed", tipAmount: "1.00" },
    });
    expect(
      (await refund(billId, id, { ...tip, submissionId: approved.submissionId, withoutPin: true }))
        .answer.status,
    ).toBe(200);
    expect(await refundRowsOf(id)).toHaveLength(2);
  });

  it("judges a cash payment's trading day on the box's trusted clock, not the computer's", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const cash = await pay(billId, "cash", "10.00");
    expect(cash.answer.status).toBe(200);
    const nextDay = await withTransaction(venue.db, async (tx) => {
      const clock = await readVenueClock(tx);
      return businessDayBounds(clock, businessDayAt(clock, new Date())).endAt;
    });
    const app = venue.appAt(clockAtIso(new Date(Date.parse(nextDay) + 60_000).toISOString()));

    const { answer } = await refund(billId, cash.id, { applied: "10.00", withoutPin: true, app });

    expect(answer).toMatchObject({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expect(await refundRowsOf(cash.id)).toEqual([]);
  });

  it("answers a repeat of a same-day cash refund after the trading day changes, as of the first request", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const cash = await pay(billId, "cash", "10.00");
    expect(cash.answer.status).toBe(200);
    const nextDay = await withTransaction(venue.db, async (tx) => {
      const clock = await readVenueClock(tx);
      return businessDayBounds(clock, businessDayAt(clock, new Date())).endAt;
    });
    const first = await refund(billId, cash.id, { applied: "10.00", withoutPin: true });
    expect(first.answer).toMatchObject({ status: 200, json: { refund: { state: "completed" } } });

    const app = venue.appAt(clockAtIso(new Date(Date.parse(nextDay) + 60_000).toISOString()));
    // The balance beside it is read again, on the clock of the repeat.
    expect((await first.again(app)).answer).toMatchObject({
      status: 200,
      json: { refund: first.answer.json.refund },
    });
    const other = await tillCookieHolding(["payment.take"], "8642");
    expect(
      (
        await refund(billId, cash.id, {
          applied: "10.00",
          submissionId: first.submissionId,
          withoutPin: true,
          app,
          cookie: other,
        })
      ).answer,
    ).toMatchObject({ status: 200, json: { refund: first.answer.json.refund } });
    expect(await refundRowsOf(cash.id)).toHaveLength(1);
  });

  it("asks a person who holds neither right for a holder's PIN again when they repeat a refund made on one", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const cash = await pay(billId, "cash", "10.00");
    expect(cash.answer.status).toBe(200);
    const cookie = await tillCookieHolding([], "9753");
    const first = await refund(billId, cash.id, { applied: "10.00", cookie });
    expect(first.answer).toMatchObject({ status: 200, json: { refund: { state: "completed" } } });
    const again = { applied: "10.00", submissionId: first.submissionId, cookie };

    expect((await refund(billId, cash.id, { ...again, withoutPin: true })).answer).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
    });
    expect((await refund(billId, cash.id, again)).answer).toMatchObject({
      status: 200,
      json: { refund: first.answer.json.refund },
    });
    expect(await refundRowsOf(cash.id)).toHaveLength(1);
  });

  it("answers a refund with the same refund advice as the balance, both on the box's trusted clock", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const cash = await pay(billId, "cash", "10.00");
    expect(cash.answer.status).toBe(200);
    const app = venue.appAt(clockPlus(48 * HOUR));
    const needsIn = (balance: unknown) =>
      (balance as { payments: { id: string; refundNeeds?: unknown }[] }).payments.find(
        (payment) => payment.id === cash.id,
      )!.refundNeeds;
    const read = await send(app, venue.cookie, "GET", `/api/working-orders/${billId}/payments`);
    expect(needsIn(read.json)).toEqual({ inCash: "sale.refund" });
    const paid = await send(app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "2.00",
      method: "cash",
      tendered: "2.00",
      applied: "2.00",
      tip: "0.00",
    });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(needsIn(paid.json.balance)).toEqual({ inCash: "sale.refund" });

    const { answer } = await refund(billId, cash.id, { applied: "5.00", app });

    expect(answer).toMatchObject({ status: 200, json: { refund: { state: "completed" } } });
    expect(needsIn(answer.json.balance)).toEqual({ inCash: "sale.refund" });
  });

  it("derives no key for an approver's PIN sent with a card refund the person may make themselves", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const card = await pay(billId, "card", "30.00");
    expect(card.answer.status).toBe(200);
    watchDerivationsAndLock(venue.db, "1234");
    onTestFinished(async () => void (await watchedOrder()));

    const { answer } = await refund(billId, card.id, { applied: "30.00" });

    expect(answer.json).toMatchObject({ refund: { state: "completed" } });
    expect(watchedDerivationCount()).toBe(0);
    expect(await onlyRefundOf(card.id)).toMatchObject({ authorizedBy: venue.operatorId });
  });

  it("checks an approver's PIN ahead of the write lock for a person holding sale.refund but not payment.take", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const card = await pay(billId, "card", "30.00");
    expect(card.answer.status).toBe(200);
    const personId = await personHolding(venue.db, ["sale.refund"], {
      pinHash: fixturePinHash("8642"),
    });
    const session = await inTx(venue, (tx) =>
      loginWithPin(tx, { deviceId: venue.deviceId, personId, pin: "8642" }),
    );
    const device = venue.cookie.split("; ").find((part) => part.startsWith(`${DEVICE_COOKIE}=`));
    const cookie = `${SESSION_COOKIE}=${session.token}; ${device}`;
    watchDerivationsAndLock(venue.db, "1234", () =>
      withTransaction(venue.db, (tx) => tx.execute(sql`select 1`)),
    );
    onTestFinished(async () => void (await watchedOrder()));

    const { answer } = await refund(billId, card.id, { applied: "30.00", cookie });

    expect(answer.json).toMatchObject({ refund: { state: "completed" } });
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    expect(await onlyRefundOf(card.id)).toMatchObject({
      requestedBy: personId,
      authorizedBy: venue.adminId,
    });
  });

  it("refunds in cash an earlier day's cash payment on a holder's PIN, naming the holder", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const cash = { id: await cashReceivedAtDayStartPlus(billId, -1) };

    const { answer } = await refund(billId, cash.id, { applied: "10.00" });

    expect(answer.json).toMatchObject({ refund: { state: "completed" } });
    expect(await onlyRefundOf(cash.id)).toMatchObject({
      requestedBy: venue.operatorId,
      authorizedBy: venue.adminId,
    });
  });
});

it("refuses cash back for a card payment, with no PIN, to a person without the cash permission, opening no drawer", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const card = await pay(billId, "card", "15.00");
  expect(card.answer.status).toBe(200);
  expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).toMatchObject({
    status: 200,
  });
  const drawers = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
  const before = await drawers();
  const { answer } = await refund(billId, card.id, {
    applied: "5.00",
    cashInstead: true,
    withoutPin: true,
  });
  expect(answer.json).toMatchObject({
    code: "authorization.not_permitted",
    params: { permission: "sale.refund" },
  });
  expect(await refundRowsOf(card.id)).toEqual([]);
  expect(await drawers()).toBe(before);
});

it("gives cash back for a card payment to a holder of the cash permission with no PIN, and not on a non-holder's own PIN", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const card = await pay(billId, "card", "15.00");
  expect(card.answer.status).toBe(200);
  expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).toMatchObject({
    status: 200,
  });
  const override = { personId: venue.operatorId, pin: "5555" };
  const cash = { cashInstead: true, applied: "5.00" };
  const denied = {
    status: 403,
    json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
  };
  expect((await refund(billId, card.id, { ...cash, override })).answer).toMatchObject(denied);
  expect(await refundRowsOf(card.id)).toEqual([]);

  const [staff] = await venue.db.select().from(roles).where(eq(roles.builtInKey, "staff"));
  await venue.db
    .update(roles)
    .set({ permissions: [...staff!.permissions, "sale.refund"] })
    .where(eq(roles.id, staff!.id));
  try {
    const { answer } = await refund(billId, card.id, { ...cash, withoutPin: true });
    expect(answer).toMatchObject({
      status: 200,
      json: { refund: { method: "cash", state: "completed" } },
    });
    expect(await onlyRefundOf(card.id)).toMatchObject({
      requestedBy: venue.operatorId,
      authorizedBy: venue.operatorId,
    });
  } finally {
    await venue.db
      .update(roles)
      .set({ permissions: staff!.permissions })
      .where(eq(roles.id, staff!.id));
  }
});

it("answers a repeat of cash back for a card to the sale.refund holder who gave it, opening no second drawer, and refuses it to anyone who could not have given it", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const card = await pay(billId, "card", "15.00");
  expect(card.answer.status).toBe(200);
  expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).toMatchObject({
    status: 200,
  });
  const device = venue.cookie.split("; ").find((part) => part.startsWith(`${DEVICE_COOKIE}=`));
  const tillCookie = async (permissions: string[], pin: string) => {
    const personId = await personHolding(venue.db, permissions, { pinHash: fixturePinHash(pin) });
    const session = await inTx(venue, (tx) =>
      loginWithPin(tx, { deviceId: venue.deviceId, personId, pin }),
    );
    return `${SESSION_COOKIE}=${session.token}; ${device}`;
  };
  const drawers = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
  const ask = { applied: "5.00", cashInstead: true, withoutPin: true };
  const first = await refund(billId, card.id, {
    ...ask,
    cookie: await tillCookie(["sale.refund"], "8642"),
  });
  expect(first.answer).toMatchObject({
    status: 200,
    json: { refund: { method: "cash", state: "completed" } },
  });
  const opened = await drawers();

  expectRepeated((await first.again()).answer, first.answer);
  expect(await drawers()).toBe(opened);
  const denied = {
    status: 403,
    json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
  };
  for (const cookie of [venue.cookie, await tillCookie([], "9753")])
    expect(
      (await refund(billId, card.id, { ...ask, submissionId: first.submissionId, cookie })).answer,
    ).toEqual(denied);
  expect(await refundRowsOf(card.id)).toHaveLength(1);
  expect(await drawers()).toBe(opened);
});

it.each(["cash", "manual-card"] as const)(
  "refuses an incompatible cash payout request for %s",
  async (method) => {
    const billId = await bill("Octopus");
    const payment = await pay(billId, method, "10.00");
    expect(payment.answer.status).toBe(200);
    const cash = { cashInstead: true, applied: "5.00" };
    const { answer } = await refund(billId, payment.id, {
      ...cash,
      manualConfirmed: method === "manual-card",
    });
    expect(answer).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "cashInstead" } },
    });
    expect(await refundRowsOf(payment.id)).toEqual([]);
    if (method === "manual-card") {
      expect((await refund(billId, payment.id, cash)).answer).toMatchObject({ status: 200 });
      expect(await onlyRefundOf(payment.id)).toMatchObject({ method: "cash", manual: false });
      expect(providerRefundsOf(payment.id)).toEqual([]);
    }
  },
);

it("reduces the balance of a paid receipt for a provider refund after cash went back on the bill", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const card = await pay(billId, "card", "15.00");
  expect(card.answer.status).toBe(200);
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).status).toBe(200);
  expect(
    (await refund(billId, card.id, { applied: "5.00", cashInstead: true })).answer,
  ).toMatchObject({
    status: 200,
    json: { balance: { status: "open" } },
  });
  expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({ status: 200 });
  const [sale] = await venue.db
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, billId));
  const capture = await findPaymentByBillPayment(venue.db, card.id);
  await inTx(venue, (tx) =>
    recordRefund(tx, {
      provider: capture!.provider,
      paymentRef: capture!.paymentRef,
      amount: decimal("3.00"),
      providerRefundRef: randomUUID(),
    }),
  );
  expect(await inTx(venue, (tx) => readRefundableTenders(tx, sale!.id))).toMatchObject([
    { method: "card", appliedRemaining: "7.00" },
  ]);
});

it("prints the original card charge and the cash payout on a receipt copy", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const card = await pay(billId, "card", "15.00");
  expect(card.answer.status).toBe(200);
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).status).toBe(200);
  expect(
    (await refund(billId, card.id, { applied: "5.00", cashInstead: true })).answer.status,
  ).toBe(200);
  expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({ status: 200 });

  await printSaleReceipt({ db: venue.db, backend: venue.backend }, venue.cfg, billId, "duplicate");
  const lines = printedLines((await documentJobs()).at(-1)!.payload).map((line) =>
    line.trim().replace(/\s+/g, " "),
  );
  expect(lines).toContain("Tarjeta 15,00 €");
  expect(lines).toContain("Devuelto en efectivo -5,00 €");
});

it("rolls back the cash payout if the till has no assigned drawer", async () => {
  const billId = await bill("Octopus");
  const card = await pay(billId, "card", "10.00");
  expect(card.answer.status).toBe(200);
  const device = eq(devices.id, venue.deviceId);
  const [row] = await venue.db.select().from(devices).where(device);
  expect(row!.cashDrawerPrinterId).not.toBeNull();
  await venue.db.update(devices).set({ cashDrawerPrinterId: null }).where(device);
  try {
    const drawers = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
    const before = await drawers();
    const { answer } = await refund(billId, card.id, { applied: "5.00", cashInstead: true });
    expect(answer).toMatchObject({ status: 409, json: { code: "drawer.assignment_changed" } });
    expect(await refundRowsOf(card.id)).toEqual([]);
    expect(await drawers()).toBe(before);
  } finally {
    await venue.db
      .update(devices)
      .set({ cashDrawerPrinterId: row!.cashDrawerPrinterId })
      .where(device);
  }
});

it("records the cash against the assigned drawer while its printer is off", async () => {
  const billId = await bill("Octopus");
  const card = await pay(billId, "card", "10.00");
  expect(card.answer.status).toBe(200);
  const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
  const printerId = device!.cashDrawerPrinterId!;
  await venue.db.update(printers).set({ active: false }).where(eq(printers.id, printerId));
  try {
    const drawers = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
    const before = await drawers();
    const { answer } = await refund(billId, card.id, { applied: "5.00", cashInstead: true });
    expect(answer).toMatchObject({ status: 200, json: { refund: { method: "cash" } } });
    const row = await onlyRefundOf(card.id);
    expect(
      await venue.db.select().from(drawerEntries).where(eq(drawerEntries.refundId, row.id)),
    ).toMatchObject([{ kind: "cash_refund", amount: -500, printerId }]);
    expect(await drawers()).toBe(before);
  } finally {
    await venue.db.update(printers).set({ active: true }).where(eq(printers.id, printerId));
  }
});

it("pays the day-close excess in cash once, without affecting the card or issuing again", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const card = await pay(billId, "card", "15.00");
  expect(card.answer.status).toBe(200);
  expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).toMatchObject({
    status: 200,
  });
  expect(
    await inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() })),
  ).not.toHaveProperty("dayClosed");
  const { outcome, closedAt } = await closeBillOnNextDay(venue, billId);
  expect(await inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() }))).toMatchObject(
    {
      dayClosed: true,
      status: "settled",
      overpaid: "5.00",
    },
  );
  expect(outcome).toMatchObject({ kind: "issued" });
  const drawers = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
  const before = await drawers();
  const app = venue.appAt(clockAtIso(new Date(closedAt.getTime() + 60_000).toISOString()));
  const { answer, submissionId } = await refund(billId, card.id, {
    applied: "5.00",
    overpaid: true,
    cashInstead: true,
    app,
  });
  expect(answer).toMatchObject({
    status: 200,
    json: { refund: { method: "cash", state: "completed" }, balance: { status: "settled" } },
  });
  const replay = await refund(billId, card.id, {
    applied: "5.00",
    overpaid: true,
    submissionId,
    cashInstead: true,
    withoutPin: true,
    app,
  });
  expect(replay.answer.json.refund).toEqual(answer.json.refund);
  expect(
    (await refund(billId, card.id, { applied: "5.00", overpaid: true, submissionId, app })).answer
      .json,
  ).toMatchObject({ code: "submission.id_reused" });
  const row = await onlyRefundOf(card.id);
  expect(row).toMatchObject({ method: "cash", manual: false, authorizedBy: venue.adminId });
  expect(providerRefundsOf(card.id)).toEqual([]);
  expect(callsFor(row.id)).toEqual([]);
  expect(await drawers()).toBe(before + 1);
  expect(
    await venue.db.select().from(drawerOpens).where(eq(drawerOpens.billPaymentId, card.id)),
  ).toMatchObject([
    {
      reason: "bill_refund",
      personId: venue.operatorId,
    },
  ]);
  expect(fiscalRecordCount(venue, billId)).toBe(1);
});

it.each([true, false])(
  "shares the card's remaining balance for a cash choice of %s",
  async (cashInstead) => {
    const billId = await bill("Octopus", "Octopus", "Octopus", "Octopus", "Octopus", "Octopus");
    const card = await pay(billId, "card", "100.00");
    expect(card.answer.status).toBe(200);
    expect(
      (await refund(billId, card.id, { applied: "20.00", cashInstead: true })).answer.json,
    ).toMatchObject({ refund: { method: "cash", state: "completed" } });
    const capture = await findPaymentByBillPayment(venue.db, card.id);
    await inTx(venue, (tx) =>
      recordRefund(tx, {
        provider: capture!.provider,
        paymentRef: capture!.paymentRef,
        amount: decimal("10.00"),
        providerRefundRef: randomUUID(),
      }),
    );
    expect(
      (await refund(billId, card.id, { applied: "80.00", cashInstead })).answer.json,
    ).toMatchObject({ code: "bill.refund_exceeds_payment", params: { applied: "70.00" } });
    expect(await refundRowsOf(card.id)).toHaveLength(1);
    expect(
      (await refund(billId, card.id, { applied: "70.00", cashInstead })).answer.json,
    ).toMatchObject({ refund: { appliedAmount: "70.00", state: "completed" } });
  },
);

it.each([true, false])(
  "counts earlier provider returns once on a retained capture with a cash choice of %s",
  async (cashInstead) => {
    const billId = await bill("Octopus", "Octopus", "Octopus", "Octopus", "Octopus", "Octopus");
    const card = await pay(billId, "card", "100.00");
    expect(card.answer.status).toBe(200);
    const capture = await findPaymentByBillPayment(venue.db, card.id);
    await inTx(venue, async (tx) => {
      await tx.update(payments).set({ amount: 11000 }).where(eq(payments.id, capture!.id));
      await recordRefund(tx, {
        provider: capture!.provider,
        paymentRef: capture!.paymentRef,
        amount: decimal("10.00"),
        providerRefundRef: randomUUID(),
      });
    });
    expect(await refund(billId, card.id, { applied: "100.00", cashInstead })).toMatchObject({
      answer: { status: 200, json: { refund: { appliedAmount: "100.00", state: "completed" } } },
    });
  },
);

async function dayCloseExcess(method: "cash" | "card" | "manual-card" = "card", tip = "0.00") {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const card = await pay(billId, method, "15.00", venue.cookie, tip);
  expect(card.answer.status).toBe(200);
  expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).toMatchObject({
    status: 200,
  });
  const { outcome, closedAt } = await closeBillOnNextDay(venue, billId);
  expect(outcome).toMatchObject({ kind: "issued" });
  return { billId, card, closedAt };
}

/** 10.00 owed, with 8.00 paid in cash and 6.00 and 5.00 by card: 9.00 of it paid over. */
async function dayCloseSplitExcess() {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const card = await pay(billId, "cash", "8.00");
  await pay(billId, "card", "6.00");
  await pay(billId, "card", "5.00");
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).status).toBe(200);
  const { closedAt } = await closeBillOnNextDay(venue, billId);
  return { billId, card, closedAt };
}

function dashboardOrders(
  clock: ReturnType<typeof clockAtIso>,
  admission = testTradingAdmission(),
  db = venue.db,
) {
  const app = new Hono();
  mountOrdersApi(
    app,
    {
      db,
      backend: venue.backend,
      cfg: venue.cfg,
      tradingContext: venue.cfg,
      money: {
        admission,
        clock,
        refundProviderFor: (name) => venue.pool.get(name),
        invoiceEmailAvailable: async () => false,
      },
      invoiceEmailAvailable: async () => false,
    },
    quiet,
  );
  return app;
}

it("pays a Dashboard refund from the drawer without reducing the waiter's float", async () => {
  const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
  const printerId = device!.cashDrawerPrinterId!;
  const float = "/api/waiter-float";
  const till = (url: string, body: Record<string, unknown>) =>
    send(venue.app, venue.cookie, "POST", url, { printerId, ...body });
  const taken = await till(float + "/take", {
    submissionId: randomUUID(),
    floatId: null,
    amount: "20.00",
  });
  expect(taken.status).toBe(200);
  const floatId = taken.json.floatId;
  onTestFinished(async () => {
    expect((await till(float + "/start", { floatId, submissionId: randomUUID() })).status).toBe(
      200,
    );
    expect((await till(float + "/count", { floatId, counted: "35.00" })).status).toBe(200);
    expect((await till(float + "/finish", { floatId })).status).toBe(200);
  });
  const { billId, card, closedAt } = await dayCloseExcess("cash");
  const orders = dashboardOrders(clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString()));
  const submit = (drawer: string) =>
    send(
      orders,
      managerCookie,
      "POST",
      `/management-api/orders/${billId}/payments/${card.id}/refunds`,
      {
        submissionId: randomUUID(),
        overpaid: true,
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: REASON,
        balanceSeen: "5.00",
        drawer,
      },
    );
  expect(await submit("none")).toMatchObject({
    status: 409,
    json: { code: "waiter_float.refund_at_till" },
  });
  const close = "/api/drawer/close";
  const start = await send(venue.app, venue.cookie, "GET", close);
  const counted = await till(close + "/count", {
    startSequence: start.json.startSequence,
    counted: "0.00",
  });
  expect(counted.status).toBe(200);
  const id = (counted.json.first as { id: string }).id;
  const dashboardCash = (at: Date) =>
    inTx(venue, async (tx) => {
      const clock = await readVenueClock(tx);
      const report = await computeDailyClose(tx, {
        ...clock,
        nodeIds: [venue.cfg.nodeId],
        businessDay: businessDayAt(clock, at),
      });
      return Number(
        report.cash.byOrigin.find((row) => row.source === "dashboard")?.cashTakings ?? 0,
      );
    });
  const meal = new Date(closedAt.getTime() - HOUR);
  const mealCash = await dashboardCash(meal);
  const refundCash = await dashboardCash(closedAt);
  expect(await submit(printerId)).toMatchObject({ status: 200 });
  expect(await dashboardCash(meal)).toBe(mealCash);
  expect(await dashboardCash(closedAt)).toBe(refundCash - 5);
  expect(await send(venue.app, venue.cookie, "GET", float)).toMatchObject({
    json: { float: { floatId, expected: "35.00", guestCash: "15.00" } },
  });
  expect(
    await till(`${close}/${id}/finish`, {
      counted: "0.00",
      expected: (counted.json.first as { expected: string }).expected,
      confirmSequence: counted.json.confirmSequence,
      amountLeft: "0.00",
    }),
  ).toMatchObject({
    status: 409,
    json: { code: "drawer.close_changed" },
  });
  const changed = await send(venue.app, venue.cookie, "GET", close);
  expect(changed).toMatchObject({ json: { available: "-5.00" } });
  const recount = await till(close + "/count", {
    startSequence: changed.json.confirmSequence,
    counted: "0.00",
  });
  expect(
    (
      await till(`${close}/${id}/finish`, {
        counted: "0.00",
        expected: (recount.json.recount as { expected: string }).expected,
        confirmSequence: recount.json.confirmSequence,
        amountLeft: "0.00",
      })
    ).status,
  ).toBe(200);
});

it.each(["cash", "card"] as const)(
  "checks the dashboard cash source and opens once for %s",
  async (method) => {
    const { billId, card, closedAt } = await dayCloseExcess(method);
    const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
    const printerId = device!.cashDrawerPrinterId!;
    const submissionId = randomUUID();
    const submit = (drawer: string, id = submissionId) =>
      send(
        dashboardOrders(clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString())),
        managerCookie,
        "POST",
        `/management-api/orders/${billId}/payments/${card.id}/refunds`,
        {
          submissionId: id,
          overpaid: true,
          appliedAmount: "5.00",
          tipAmount: "0.00",
          reason: REASON,
          cashInstead: method === "card",
          balanceSeen: "5.00",
          drawer,
        },
      );
    const counts = async () => [
      await venue.db.$count(drawerEntries),
      await venue.db.$count(drawerOpens),
      await venue.db.$count(printJobs, eq(printJobs.kind, "drawer")),
    ];
    const before = await counts();
    expect(await submit(randomUUID())).toMatchObject({
      status: 409,
      json: { code: "drawer.assignment_changed" },
    });
    expect(await counts()).toEqual(before);
    const named = method === "cash";
    const choice = named ? printerId : "none";
    for (const result of await Promise.all([submit(choice), submit(choice)]))
      expect(result).toMatchObject({ status: 200, json: { balance: { overpaid: "0.00" } } });
    expect(await submit(named ? "none" : printerId)).toMatchObject({
      json: { code: "submission.id_reused" },
    });
    expect(await submit(choice, randomUUID())).toMatchObject({
      json: { code: "bill.overpaid_changed" },
    });
    expect(await counts()).toEqual(before.map((n) => n + Number(named)));
    const [row] = await venue.db
      .select()
      .from(refunds)
      .where(eq(refunds.submissionId, submissionId));
    expect(row).toMatchObject({
      source: "dashboard",
      deviceId: null,
      method: "cash",
      state: "completed",
    });
    if (named) {
      expect(
        await venue.db.select().from(drawerEntries).where(eq(drawerEntries.refundId, row!.id)),
      ).toMatchObject([{ printerId, amount: -500, deviceId: null }]);
      expect(
        await venue.db.select().from(printJobs).where(eq(printJobs.id, row!.id)),
      ).toMatchObject([{ printerId, kind: "drawer" }]);
    } else expect(providerRefundsOf(card.id)).toHaveLength(0);
  },
);

it("refuses a dashboard cash payment refund without a drawer choice and requires sale.refund for a separate terminal", async () => {
  const cash = await dayCloseExcess("cash");
  const terminal = await dayCloseExcess("manual-card");
  const app = dashboardOrders(
    clockAtIso(new Date(terminal.closedAt.getTime() + HOUR).toISOString()),
  );
  const submit = (cookie: string, { billId, card }: typeof cash, manualConfirmed: boolean) =>
    send(app, cookie, "POST", `/management-api/orders/${billId}/payments/${card.id}/refunds`, {
      submissionId: randomUUID(),
      overpaid: true,
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: REASON,
      manualConfirmed,
    });
  expect(await submit(managerCookie, cash, false)).toMatchObject({
    status: 422,
    json: { code: "bill.refund_unsupported" },
  });
  expect(await refundRowsOf(cash.card.id)).toEqual([]);
  const cashier = await sessionHolding(venue.db, ["report.view", "payment.take"]);
  expect(await submit(cashier.cookie, terminal, true)).toMatchObject({
    status: 403,
    json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
  });
  expect(await refundRowsOf(terminal.card.id)).toEqual([]);
  expect(await submit(managerCookie, terminal, true)).toMatchObject({
    status: 200,
    json: { balance: { overpaid: "0.00" } },
  });
  expect(await onlyRefundOf(terminal.card.id)).toMatchObject({
    manual: true,
    source: "dashboard",
    state: "completed",
  });
  expect(fiscalRecordCount(venue, terminal.billId)).toBe(1);
});

it.each([false, true])(
  "returns only the excess offered on each dashboard card (split %s)",
  async (split) => {
    const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
    const a = await pay(billId, "card", split ? "8.00" : "9.00");
    const b = await pay(billId, "card", "6.00");
    const c = split ? await pay(billId, "card", "5.00") : undefined;
    expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).status).toBe(200);
    const { closedAt } = await closeBillOnNextDay(venue, billId);
    const app = dashboardOrders(clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString()));
    const submit = (id: string, appliedAmount: string) =>
      send(app, managerCookie, "POST", `/management-api/orders/${billId}/payments/${id}/refunds`, {
        submissionId: randomUUID(),
        overpaid: true,
        appliedAmount,
        tipAmount: "0.00",
        reason: REASON,
      });
    const wrong = c ?? a;
    expect(await submit(wrong.id, "5.00")).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed" },
    });
    expect(providerRefundsOf(wrong.id)).toEqual([]);
    if (split) {
      expect(await submit(b.id, "2.00")).toMatchObject({
        status: 409,
        json: { code: "bill.overpaid_changed" },
      });
      expect(await submit(a.id, "8.00")).toMatchObject({
        status: 200,
        json: { balance: { overpaid: "1.00", outstanding: "0.00" } },
      });
      expect(providerRefundsOf(a.id)).toMatchObject([{ amount: 800 }]);
    }
    expect(await submit(b.id, split ? "1.00" : "5.00")).toMatchObject({
      status: 200,
      json: { balance: { overpaid: "0.00", outstanding: "0.00" } },
    });
    expect(providerRefundsOf(b.id)).toMatchObject([{ amount: split ? 100 : 500 }]);
    expect(fiscalRecordCount(venue, billId)).toBe(1);
  },
);

it("pays only one partial cash refund from the balance two dashboards saw", async () => {
  const { billId, card, closedAt } = await dayCloseExcess("cash");
  const app = dashboardOrders(clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString()));
  const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
  const other = await sessionHolding(venue.db, ["report.view", "payment.take", "sale.refund"]);
  const submit = (cookie: string, balanceSeen?: string) =>
    send(app, cookie, "POST", `/management-api/orders/${billId}/payments/${card.id}/refunds`, {
      submissionId: randomUUID(),
      appliedAmount: "2.00",
      tipAmount: "0.00",
      overpaid: true,
      reason: REASON,
      drawer: device!.cashDrawerPrinterId!,
      balanceSeen,
    });
  const jobs = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
  const before = await jobs();
  const opens = await venue.db.$count(drawerOpens);
  const viewer = await sessionHolding(venue.db, ["report.view"]);
  expect
    .soft(await submit(viewer.cookie, "6.00"))
    .toMatchObject({ status: 403, json: { code: "authorization.not_permitted" } });
  const results = await Promise.all([submit(managerCookie, "5.00"), submit(other.cookie, "5.00")]);
  expect(results).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ status: 200 }),
      expect.objectContaining({
        status: 409,
        json: expect.objectContaining({ code: "bill.overpaid_changed" }),
      }),
    ]),
  );
  expect(await jobs()).toBe(before + 1);
  expect(await venue.db.$count(drawerOpens)).toBe(opens + 1);
  expect(await submit(managerCookie)).toMatchObject({ status: 400 });
  expect(await submit(managerCookie, "3")).toMatchObject({
    status: 200,
    json: { balance: { overpaid: "1.00" } },
  });
});

it("refunds from the Dashboard the cash beside an advance that a closed bill is below", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  await takeContribution(venue, billId, "12.00", { ownReceipt: true });
  const cash = await takeContribution(venue, billId, "8.00");
  expect(await reopenInPlace(venue, billId)).toMatchObject({ status: 200 });
  await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1);
  const at = new Date(Date.now() + 24 * HOUR);
  expect(await newDayCloseJob(venue, { at }).pass()).toBeNull();
  const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
  const app = dashboardOrders(clockAtIso(at.toISOString()));
  const path = `/management-api/orders/${billId}/payments/${cash}/refunds`;
  const body = { appliedAmount: "8.00", tipAmount: "0.00", overpaid: true, balanceSeen: "10.00" };
  const drawer = device!.cashDrawerPrinterId!;
  const asked = { submissionId: randomUUID(), reason: REASON, drawer, split: true, ...body };
  for (const late of [{ balanceSeen: "8.00" }, { appliedAmount: "10.01" }])
    expect(await send(app, managerCookie, "POST", path, { ...asked, ...late })).toMatchObject({
      json: { code: "bill.overpaid_changed", params: { overpaid: "10.00" } },
    });
  expect(await send(app, managerCookie, "POST", path, asked)).toMatchObject({
    status: 200,
    json: { balance: { overpaid: "2.00", overpaidInAdvances: "2.00" } },
  });
});

it("replays one cash payout of an invoiced kept tip across two payments", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const cash = await pay(billId, "cash", "8.00");
  await pay(billId, "card", "6.00");
  await pay(billId, "card", "5.00");
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).status).toBe(200);
  expect(
    await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/overpaid/keep-as-tip`,
      {
        submissionId: randomUUID(),
        overpaid: "9.00",
      },
    ),
  ).toMatchObject({ status: 200 });
  expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({ status: 200 });
  const app = dashboardOrders(clockAtIso(new Date().toISOString()));
  const submissionId = randomUUID();
  const submit = (balanceSeen: string) =>
    send(
      app,
      managerCookie,
      "POST",
      `/management-api/orders/${billId}/payments/${cash.id}/refunds`,
      {
        submissionId,
        appliedAmount: "0.00",
        tipAmount: "9.00",
        keptTip: true,
        reason: "Tip",
        drawer: "none",
        split: true,
        balanceSeen,
      },
    );
  expect(await submit("10.00")).toMatchObject({
    status: 409,
    json: { code: "bill.overpaid_changed" },
  });
  const count = await venue.db.$count(refunds);
  for (let i = 0; i < 2; i++)
    expect(await submit("9.00")).toMatchObject({
      status: 200,
      json: { replayed: i === 1, balance: { tips: "0.00", saleId: expect.any(String) } },
    });
  expect(await venue.db.$count(refunds)).toBe(count + 2);
});

it("pays a mixed kept tip once when two Dashboard sessions claim it together", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const cash = await pay(billId, "cash", "8.00");
  const card = await pay(billId, "card", "6.00");
  await pay(billId, "card", "5.00");
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).status).toBe(200);
  const { closedAt } = await closeBillOnNextDay(venue, billId);
  const app = dashboardOrders(clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString()));
  const base = `/management-api/orders/${billId}`;
  expect(
    await send(app, managerCookie, "POST", `${base}/overpaid/keep-as-tip`, {
      submissionId: randomUUID(),
      overpaid: "9.00",
    }),
  ).toMatchObject({ status: 200, json: { tips: "9.00" } });
  const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
  const other = await sessionHolding(venue.db, ["report.view", "payment.take", "sale.refund"]);
  const submit = (cookie: string) =>
    send(app, cookie, "POST", `${base}/payments/${cash.id}/refunds`, {
      submissionId: randomUUID(),
      appliedAmount: "0.00",
      tipAmount: "9.00",
      keptTip: true,
      reason: "Tip",
      drawer: device!.cashDrawerPrinterId!,
      balanceSeen: "9.00",
      split: true,
    });
  const printerId = device!.cashDrawerPrinterId!;
  const close = "/api/drawer/close";
  const countAndFinish = async (counted: string) => {
    const start = await send(venue.app, venue.cookie, "GET", close);
    const count = await send(venue.app, venue.cookie, "POST", close + "/count", {
      printerId,
      startSequence: start.json.startSequence,
      counted,
    });
    expect(count).toMatchObject({ status: 200 });
    const first = count.json.first as { id: string; expected: string };
    expect(
      await send(venue.app, venue.cookie, "POST", `${close}/${first.id}/finish`, {
        printerId,
        counted,
        expected: first.expected,
        confirmSequence: count.json.confirmSequence,
        amountLeft: "0.00",
      }),
    ).toMatchObject({ status: 200 });
    return first.expected;
  };
  await countAndFinish("8.00");
  const needsClose = () =>
    inTx(venue, async (tx) =>
      (
        await readDrawerCloseReminders(
          tx,
          await readVenueClock(tx),
          new Date(closedAt.getTime() + 72 * HOUR),
        )
      ).some((row) => row.id === printerId),
    );
  expect(await needsClose()).toBe(false);
  const openings = await venue.db.$count(drawerOpens);
  const jobs = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
  const before = await jobs();
  const answers = await Promise.all([submit(managerCookie), submit(other.cookie)]);
  expect(answers.sort((a, b) => a.status - b.status)).toMatchObject([
    { status: 200, json: { balance: { tips: "0.00" } } },
    { status: 409, json: { code: "bill.overpaid_changed" } },
  ]);
  expect(await needsClose()).toBe(true);
  expect(await countAndFinish("0.00")).toBe("-9.00");
  expect(await venue.db.$count(drawerOpens)).toBe(openings + 1);
  expect(await jobs()).toBe(before + 1);
  expect(providerRefundsOf(card.id)).toEqual([]);
});

it("rolls back a refused split Dashboard cash refund and opens once across retries", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const a = await pay(billId, "card", "8.00");
  const b = await pay(billId, "card", "6.00");
  await pay(billId, "card", "5.00");
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).status).toBe(200);
  const { closedAt } = await closeBillOnNextDay(venue, billId);
  const app = dashboardOrders(clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString()));
  const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
  const submissionId = randomUUID();
  const submit = (appliedAmount = "9.00", orders = app) =>
    send(
      orders,
      managerCookie,
      "POST",
      `/management-api/orders/${billId}/payments/${a.id}/refunds`,
      {
        submissionId,
        overpaid: true,
        appliedAmount,
        tipAmount: "0.00",
        reason: REASON,
        drawer: device!.cashDrawerPrinterId!,
        balanceSeen: "9.00",
        split: true,
        cashInstead: true,
      },
    );
  const counts = async () => [
    await venue.db.$count(refunds),
    await venue.db.$count(drawerEntries),
    await venue.db.$count(drawerOpens),
    await venue.db.$count(printJobs, eq(printJobs.kind, "drawer")),
  ];
  const before = await counts();
  venue.db.run(sql`create trigger withdraw_drawer after insert on drawer_opens
    begin update devices set cash_drawer_printer_id = null; end`);
  try {
    expect(await submit()).toMatchObject({
      status: 409,
      json: { code: "drawer.assignment_changed" },
    });
    expect(await counts()).toEqual(before);
  } finally {
    venue.db.run(sql`drop trigger withdraw_drawer`);
  }
  for (const result of await Promise.all([submit(), submit()]))
    expect(result).toMatchObject({ status: 200, json: { balance: { overpaid: "0.00" } } });
  const file = venue.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file;
  const reopened = await openVenueDatabase(dirname(file));
  try {
    const fresh = dashboardOrders(
      clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString()),
      testTradingAdmission(),
      reopened.venue,
    );
    expect(await submit("9.00", fresh)).toMatchObject({
      status: 200,
      json: { balance: { overpaid: "0.00" } },
    });
  } finally {
    await reopened.close();
  }
  expect(await submit("8.50")).toMatchObject({ json: { code: "submission.id_reused" } });
  expect(await counts()).toEqual(before.map((n, i) => n + (i < 2 ? 2 : 1)));
  expect(providerRefundsOf(a.id)).toEqual([]);
  expect(providerRefundsOf(b.id)).toEqual([]);
});

it("checks a lost card answer only for the matching bill and a permitted cashier", async () => {
  const other = await dayCloseExcess();
  const { id, billId, clock, check, card } = await dashboardReservation();
  venue.card.scriptNextRefund({ made: "completed", answer: LOST });
  expect((await check("retry")).refund.state).toBe("pending");
  const admission = testTradingAdmission();
  const app = dashboardOrders(clock, admission);
  const resolve = (cookie: string, order = billId) =>
    send(app, cookie, "POST", `/management-api/orders/${order}/refunds/${id}/resolve`, {});
  const viewer = await sessionHolding(venue.db, ["report.view"]);
  expect(
    await send(app, viewer.cookie, "GET", `/management-api/orders/${billId}/money`),
  ).toMatchObject({
    status: 200,
    json: {
      billNumber: 1,
      payments: expect.arrayContaining([
        expect.objectContaining({ refunds: [expect.objectContaining({ id, dashboard: true })] }),
      ]),
    },
  });
  expect(await resolve(viewer.cookie)).toMatchObject({
    status: 403,
    json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
  });
  const cashier = await sessionHolding(venue.db, ["report.view", "payment.take"]);
  expect(await resolve(cashier.cookie, other.billId)).toMatchObject({
    status: 404,
    json: { code: "bill.refund_not_found" },
  });
  expect((await onlyRefundOf(card.id)).state).toBe("pending");
  admission.requireRestart();
  expect(await resolve(cashier.cookie)).toMatchObject({
    status: 409,
    json: { code: "venue.time_zone_not_ready" },
  });
  admission.admit();
  const gate = vi
    .spyOn(venue.backend, "refuseUntilRecordable")
    .mockRejectedValueOnce(new AppError("clock.unconfirmed", {}));
  try {
    expect(await resolve(cashier.cookie)).toMatchObject({
      status: 409,
      json: { code: "clock.unconfirmed" },
    });
  } finally {
    gate.mockRestore();
  }
  expect((await onlyRefundOf(card.id)).state).toBe("pending");
  for (let press = 0; press < 2; press++)
    expect(await resolve(cashier.cookie)).toMatchObject({
      status: 200,
      json: { outcome: "completed" },
    });
  expect(providerRefundsOf(card.id)).toMatchObject([{ amount: 500 }]);
});

it("tracks the drawer for a kept cash tip across a lost reply and reassignment", async () => {
  const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const card = await pay(billId, "cash", "15.00");
  expect(card.answer.status).toBe(200);
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).status).toBe(200);
  const orders = () => dashboardOrders(clockAtIso(new Date().toISOString()));
  const base = `/management-api/orders/${billId}`;
  expect(
    await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/overpaid/keep-as-tip`,
      {
        submissionId: randomUUID(),
        overpaid: "5.00",
      },
    ),
  ).toMatchObject({ status: 200 });
  expect(await pressClose(venue, venue.cookie, billId)).toMatchObject({ status: 200 });
  const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
  const drawer = device!.cashDrawerPrinterId!;
  const atDrawer = eq(printers.id, drawer);
  const [printer] = await venue.db.select().from(printers).where(atDrawer);
  const submissionId = randomUUID();
  const submit = (choice = drawer) =>
    send(orders(), managerCookie, "POST", `${base}/payments/${card.id}/refunds`, {
      submissionId,
      appliedAmount: "0.00",
      tipAmount: "5.00",
      keptTip: true,
      reason: "Tip",
      balanceSeen: "5.00",
      drawer: choice,
    });
  await venue.db.update(printers).set({ active: false }).where(atDrawer);
  try {
    expect(await submit()).toMatchObject({ status: 200, json: { balance: { tips: "0.00" } } });
    await venue.db.update(printers).set({ hasCashDrawer: false }).where(atDrawer);
    expect(await submit()).toMatchObject({ status: 200 });
    expect(await submit("none")).toMatchObject({ json: { code: "submission.id_reused" } });
    const [row] = await venue.db
      .select()
      .from(refunds)
      .where(eq(refunds.submissionId, submissionId));
    expect(row!.tenderId).not.toBeNull();
    expect(await venue.db.$count(drawerOpens, eq(drawerOpens.tenderRefundId, row!.id))).toBe(1);
    const job = eq(printJobs.id, row!.id);
    expect(await venue.db.select().from(printJobs).where(job)).toMatchObject([
      { kind: "drawer", status: "queued", printerId: drawer },
    ]);
    vi.useFakeTimers({ toFake: ["Date"] });
    const now = Date.now();
    const read = async (opening: string) => {
      expect(await send(orders(), managerCookie, "GET", `${base}/money`)).toMatchObject({
        status: 200,
        json: {
          payments: [{ refunds: [{ id: row!.id, drawer: { name: printer!.name, opening } }] }],
        },
      });
    };
    await read("waiting");
    await venue.db
      .update(printJobs)
      .set({ createdAt: new Date(now - 30_000).toISOString() })
      .where(job);
    await read("failed");
    await venue.db
      .update(printJobs)
      .set({ status: "printing", claimedAt: new Date(now).toISOString() })
      .where(job);
    await read("waiting");
    await venue.db
      .update(printJobs)
      .set({ claimedAt: new Date(now - 60_000).toISOString() })
      .where(job);
    await read("unknown");
    await venue.db
      .update(printJobs)
      .set({ status: "failed", lastError: "print_job.drawer_outcome_unknown" })
      .where(job);
    await read("unknown");
    for (const lastError of [
      "print_job.drawer_expired",
      "print_job.connection_refused",
      "print_job.delivery_failed",
    ]) {
      await venue.db.update(printJobs).set({ lastError }).where(job);
      await read("failed");
    }
    await venue.db.update(printJobs).set({ status: "done", lastError: null }).where(job);
    await read("done");
  } finally {
    vi.useRealTimers();
    await venue.db
      .update(printers)
      .set({ active: printer!.active, hasCashDrawer: printer!.hasCashDrawer })
      .where(atDrawer);
  }
});

it.each(["cash", "card", "manual-card", "cash and card", "kept tip"] as const)(
  "stores Outside Waitron from Orders for %s as cash is, but from no drawer",
  async (paid) => {
    const split = paid === "cash and card" || paid === "kept tip";
    const tip = paid === "kept tip";
    const amount = split ? "9.00" : "5.00";
    const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
    const cashier = await sessionHolding(venue.db, ["report.view", "payment.take"]);
    const counts = async () => [
      await venue.db.$count(drawerEntries),
      await venue.db.$count(drawerOpens),
      await venue.db.$count(printJobs, eq(printJobs.kind, "drawer")),
      await venue.db.$count(printJobs),
      await venue.db.$count(refunds),
      venue.db.get<{ n: number }>(sql`select count(*) as n from payment_refunds`)!.n,
    ];
    const giveBack = async (
      way: object,
      refused: readonly (readonly [string, object, object])[],
    ) => {
      const { billId, card, closedAt } = split
        ? await dayCloseSplitExcess()
        : await dayCloseExcess(paid);
      const app = dashboardOrders(clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString()));
      const base = `/management-api/orders/${billId}`;
      if (tip)
        expect(
          await send(app, managerCookie, "POST", `${base}/overpaid/keep-as-tip`, {
            submissionId: randomUUID(),
            overpaid: amount,
          }),
        ).toMatchObject({ status: 200 });
      const submissionId = randomUUID();
      const submit = (cookie: string, more: object = {}) =>
        send(app, cookie, "POST", `${base}/payments/${card.id}/refunds`, {
          submissionId,
          ...(tip ? { keptTip: true } : { overpaid: true }),
          appliedAmount: tip ? "0.00" : amount,
          tipAmount: tip ? amount : "0.00",
          reason: REASON,
          balanceSeen: amount,
          ...(split && { split: true }),
          ...way,
          ...more,
        });
      const before = await counts();
      for (const [cookie, more, answer] of refused)
        expect(await submit(cookie, more), JSON.stringify(more)).toMatchObject(answer);
      expect(await counts()).toEqual(before);
      const answer = await submit(managerCookie);
      expect(answer, JSON.stringify(answer.json)).toMatchObject({ status: 200 });
      const { total, overpaid, tips, outstanding } = answer.json.balance as Record<string, string>;
      const written = (await counts()).map((n, i) => n - before[i]!);
      expect(await submit(managerCookie)).toMatchObject({ status: 200, json: { replayed: true } });
      expect((await counts()).map((n, i) => n - before[i]!)).toEqual(written);
      return {
        written,
        rows: venue.db.all<{ method: string }>(sql`select method, state, source, manual, provider,
          applied_amount, tip_amount from refunds order by rowid limit -1 offset ${before[4]}`),
        same: {
          balance: { total, overpaid, tips, outstanding },
          documents: venue.db.all(sql`select s.total, l.vat_rate, l.line_total, l.line_gross,
            (select count(*) from verifactu_records r where r.sale_id = s.id) as filed
            from sales s join sale_lines l on l.sale_id = s.id
            where s.working_order_id = ${billId} order by l.rowid`),
        },
      };
    };
    const drawer = device!.cashDrawerPrinterId!;
    const cardOnly = paid === "card" || paid === "manual-card";
    const cash = await giveBack({ drawer, ...(cardOnly && { cashInstead: true }) }, []);
    const changed = { status: 409, json: { code: "bill.overpaid_changed" } };
    const outside = await giveBack({ outside: true }, [
      [cashier.cookie, {}, { status: 403, json: { params: { permission: "sale.refund" } } }],
      [managerCookie, { balanceSeen: undefined }, { status: 400 }],
      [managerCookie, { balanceSeen: "9.50" }, changed],
      [managerCookie, { drawer }, { status: 422, json: { code: "bill.refund_unsupported" } }],
      [managerCookie, { manualConfirmed: true }, { status: 400 }],
    ]);
    const parts = split ? 2 : 1;
    expect(cash.written).toEqual([parts, 1, 1, 1, parts, 0]);
    expect(outside.written).toEqual([0, 0, 0, 0, parts, 0]);
    expect(outside.same).toEqual(cash.same);
    expect(outside.same.documents).toMatchObject([{ total: 1000, filed: 1 }]);
    expect(outside.rows).toEqual(cash.rows.map((row) => ({ ...row, method: "outside_waitron" })));
  },
);

it("returns only the kept part of a card tip from Orders, even after a retry", async () => {
  const { billId, card, closedAt } = await dayCloseExcess("card", "6.00");
  const app = dashboardOrders(clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString()));
  const base = `/management-api/orders/${billId}`;
  expect(
    await send(app, managerCookie, "POST", `${base}/overpaid/keep-as-tip`, {
      submissionId: randomUUID(),
      overpaid: "5.00",
    }),
  ).toMatchObject({ status: 200, json: { tips: "11.00" } });
  const refund = (tipAmount: string, submissionId = randomUUID(), options = {}) =>
    send(app, managerCookie, "POST", `${base}/payments/${card.id}/refunds`, {
      submissionId,
      appliedAmount: "0.00",
      tipAmount,
      keptTip: true,
      reason: "Tip",
      ...options,
    });
  for (const options of [{ cashInstead: true }, { keptTip: undefined }, { appliedAmount: "1.00" }])
    expect(await refund("3.00", randomUUID(), options)).toMatchObject({
      status: 422,
      json: { code: "bill.refund_unsupported" },
    });
  const first = randomUUID();
  for (let press = 0; press < 2; press++)
    expect(await refund("3.00", first)).toMatchObject({
      status: 200,
      json: { refund: { state: "completed" }, balance: { tips: "8.00" } },
    });
  expect(await refund("3.00")).toMatchObject({
    json: { code: "bill.refund_exceeds_payment", params: { tip: "2.00" } },
  });
  expect(await refund("2.00")).toMatchObject({
    status: 200,
    json: { balance: { tips: "6.00", outstanding: "0.00" } },
  });
  expect(await otherPhonePayments(billId)).toMatchObject([
    { applied: "10.00", tip: "0.00", refunds: [] },
  ]);
  expect(providerRefundsOf(card.id)).toMatchObject([{ amount: 300 }, { amount: 200 }]);
});

it("keeps cash and clock refusals on the dashboard refund route and replays one card return", async () => {
  const { billId, card, closedAt } = await dayCloseExcess();
  const admission = testTradingAdmission();
  const app = dashboardOrders(
    clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString()),
    admission,
  );
  const submissionId = randomUUID();
  const submit = (options = {}) =>
    send(
      app,
      managerCookie,
      "POST",
      `/management-api/orders/${billId}/payments/${card.id}/refunds`,
      {
        submissionId,
        overpaid: true,
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: REASON,
        ...options,
      },
    );
  for (const options of [{ cashInstead: true }, { overpaid: undefined }, { keptTip: true }]) {
    expect(await submit(options)).toMatchObject({
      status: 422,
      json: { code: "bill.refund_unsupported" },
    });
  }
  admission.requireRestart();
  expect(await submit()).toMatchObject({
    status: 409,
    json: { code: "venue.time_zone_not_ready" },
  });
  admission.admit();
  const clock = vi
    .spyOn(venue.backend, "refuseUntilRecordable")
    .mockRejectedValueOnce(new AppError("clock.unconfirmed", {}));
  try {
    expect(await submit()).toMatchObject({ status: 409, json: { code: "clock.unconfirmed" } });
  } finally {
    clock.mockRestore();
  }
  expect(providerRefundsOf(card.id)).toHaveLength(0);
  const attendance = () =>
    venue.db.select().from(staffActivity).where(eq(staffActivity.personId, venue.adminId));
  const before = await attendance();
  const release = venue.card.holdNextRefund();
  const sending = submit();
  try {
    await heldSendOf(card.id);
    expect(await submit({ submissionId: randomUUID() })).toMatchObject({
      status: 409,
      json: { code: "bill.refund_in_progress" },
    });
  } finally {
    release();
  }
  const first = await sending;
  expect(first).toMatchObject({ status: 200, json: { refund: { state: "completed" } } });
  expect(await submit()).toMatchObject({ status: 200, json: { refund: first.json.refund } });
  expect(providerRefundsOf(card.id)).toMatchObject([{ amount: 500 }]);
  expect(await attendance()).toEqual(before);
});

it("pays only once when the till and dashboard both return the same excess", async () => {
  const { billId, card, closedAt } = await dayCloseExcess();
  const app = dashboardOrders(clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString()));
  const [office, till] = await Promise.all([
    send(
      app,
      managerCookie,
      "POST",
      `/management-api/orders/${billId}/payments/${card.id}/refunds`,
      {
        submissionId: randomUUID(),
        overpaid: true,
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: REASON,
      },
    ),
    refund(billId, card.id, { applied: "5.00", overpaid: true }),
  ]);
  expect([office.status, till.answer.status].sort()).toEqual([200, 409]);
  expect(providerRefundsOf(card.id)).toMatchObject([{ amount: 500 }]);
});

it("requires the dashboard user's own permission and returns the excess to the card once", async () => {
  const { billId, card, closedAt } = await dayCloseExcess();
  const cfg = { ...venue.cfg, origin: jobOrigin("dashboard") };
  const submissionId = randomUUID();
  const submit = async (permissions: string[]) => {
    const personId = await personHolding(venue.db, permissions);
    const { token } = await inTx(venue, (tx) =>
      startManagementSession(tx, { method: "password", personId }),
    );
    const run = () =>
      refundPayment(
        {
          db: venue.db,
          backend: venue.backend,
          admission: testTradingAdmission(),
          clock: clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString()),
          cfg,
          refundProviderFor: (name) => venue.pool.get(name),
        },
        cfg,
        billId,
        card.id,
        { submissionId, overpaid: true, appliedAmount: "5.00", tipAmount: "0.00", reason: REASON },
        { personId, sessionId: token },
      );
    return { personId, run };
  };
  const viewer = await submit(["report.view"]);
  await expect(viewer.run()).rejects.toMatchObject({
    code: "authorization.not_permitted",
    params: { permission: "payment.take" },
  });
  const cashier = await submit(["payment.take"]);
  const first = await cashier.run();
  expect(first).toMatchObject({ refund: { state: "completed" }, balance: { overpaid: "0.00" } });
  expect((await cashier.run()).refund).toEqual(first.refund);
  expect(
    await venue.db.select().from(refunds).where(eq(refunds.submissionId, submissionId)),
  ).toMatchObject([
    {
      source: "dashboard",
      deviceId: null,
      requestedBy: cashier.personId,
      authorizedBy: cashier.personId,
    },
  ]);
  expect(providerRefundsOf(card.id)).toMatchObject([{ amount: 500 }]);
  expect(fiscalRecordCount(venue, billId)).toBe(1);
});

async function dashboardReservation() {
  const { billId, card, closedAt } = await dayCloseExcess();
  const capture = await findPaymentByBillPayment(venue.db, card.id);
  const clock = clockAtIso(new Date(closedAt.getTime() + HOUR).toISOString());
  const { id } = await inTx(venue, (tx) =>
    insertRefundReservation(
      tx,
      { ...venue.cfg, origin: jobOrigin("dashboard") },
      {
        billPaymentId: card.id,
        submissionId: randomUUID(),
        fingerprint: randomUUID(),
        method: "card",
        appliedAmount: 500,
        reason: REASON,
        authorizedBy: venue.adminId,
        requestedBy: venue.adminId,
        createdAt: clock.now().instant.toISOString(),
        provider: capture!.provider,
        providerPaymentRef: capture!.paymentRef,
      },
    ),
  );
  const check = (mode: "manager" | "retry") =>
    resumeBillCardRefund(
      {
        db: venue.db,
        admission: testTradingAdmission(),
        backend: venue.backend,
        cfg: venue.cfg,
        clock,
        refundProviderFor: (name) => venue.pool.get(name),
      },
      id,
      mode,
    );
  return { id, billId, card, clock, check };
}

it("recovers a dashboard refund when the resolver stops before the provider answers", async () => {
  const { id, billId, card, clock, check } = await dashboardReservation();
  const release = venue.card.holdNextRefund();
  try {
    const sending = check("retry");
    await heldSendOf(card.id);
    expect(await stopTenderRefundResolvers(venue.db)).toEqual([id]);
    expect((await sending).refund.state).toBe("pending");
  } finally {
    release();
    startTenderRefundResolvers(venue.db);
  }
  await runLoop(clock);
  expect(await onlyRefundOf(card.id)).toMatchObject({ id, state: "completed" });
  expect(callsFor(id)).toHaveLength(1);
  expect(providerRefundsOf(card.id)).toMatchObject([{ amount: 500 }]);
  expect(fiscalRecordCount(venue, billId)).toBe(1);
});

it("attributes conflicting provider evidence to the dashboard and keeps the refund pending", async () => {
  const { id, check, card } = await dashboardReservation();
  venue.card.scriptNextRefund({ made: false, answer: LOST });
  expect((await check("retry")).refund.state).toBe("pending");
  await inTx(venue, (tx) =>
    tx.update(refunds).set({ providerRefundRef: "first-event" }).where(eq(refunds.id, id)),
  );
  const answer = await withProvider(
    {
      lookups: {
        kind: "match",
        outcome: "completed",
        providerRefundRef: "other-event",
        providerStatus: "succeeded",
      },
    },
    () => check("manager"),
  );
  expect(answer.refund.state).toBe("pending");
  expect(providerRefundsOf(card.id)).toEqual([]);
  const raised = await inTx(venue, (tx) =>
    tx.select().from(incidents).where(eq(incidents.code, "payment.refund_outcome_conflict")),
  );
  expect(raised).toContainEqual(
    expect.objectContaining({
      source: "dashboard",
      deviceId: null,
      params: expect.objectContaining({ refundId: id, providerRefundRef: "other-event" }),
    }),
  );
});

it.each(["immediate", "manager", "loop"] as const)(
  "records a dashboard excess refund once without another receipt on %s confirmation",
  async (resolver) => {
    const { id, billId, card, clock, check } = await dashboardReservation();
    if (resolver !== "immediate") venue.card.scriptNextRefund({ made: "completed", answer: LOST });
    expect((await check("retry")).refund.state).toBe(
      resolver === "immediate" ? "completed" : "pending",
    );
    if (resolver === "loop") await runLoop(clock);
    if (resolver === "manager") expect((await check("manager")).refund.state).toBe("completed");
    expect(await check("retry")).toMatchObject({ claimed: false, refund: { state: "completed" } });
    expect(providerRefundsOf(card.id)).toMatchObject([{ amount: 500 }]);
    expect(callsFor(id)).toHaveLength(1);
    expect(fiscalRecordCount(venue, billId)).toBe(1);
  },
);

it("keeps the day-close settlement and shows the extra until the card refund completes", async () => {
  const { billId, card, closedAt } = await dayCloseExcess();
  const drawers = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
  const before = await drawers();
  venue.card.scriptNextRefund({ made: "completed", answer: LOST });

  const askedAt = new Date(closedAt.getTime() + 60_000).toISOString();
  const asked = await refund(billId, card.id, {
    applied: "5.00",
    overpaid: true,
    app: venue.appAt(clockAtIso(askedAt)),
  });
  expect(asked.answer).toMatchObject({
    status: 200,
    json: { refund: { state: "pending" }, balance: { status: "settled" } },
  });
  expect(await tendersOfBill(venue, billId)).toMatchObject([{ method: "card", amount: 1000 }]);
  const balance = await inTx(venue, (tx) =>
    readBillBalance(tx, billId, { now: new Date(askedAt) }),
  );
  const pending = balance.payments
    .flatMap((payment) => payment.refunds)
    .find((row) => row.state === "pending");
  expect(pending).toBeDefined();
  expect(pending).not.toHaveProperty("dashboard");
  const settledAt = venue.db
    .select({ at: workingOrders.settledAt })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId))
    .get()!.at;
  expect(settledAt).not.toBeNull();
  const outstanding = async () =>
    (
      await inTx(venue, (tx) =>
        readFindTransactions(
          tx,
          parseTransactionsQuery(new URLSearchParams({ preset: "any", type: "overpaid" })),
        ),
      )
    ).rows.filter((row) => row.workingOrderId === billId);
  expect(await outstanding()).toMatchObject([{ amount: "5.00" }]);
  const recoveredAt = new Date(closedAt.getTime() + HOUR).toISOString();
  await runLoop(clockAtIso(recoveredAt));

  expect(await onlyRefundOf(card.id)).toMatchObject({
    state: "completed",
    completedAt: recoveredAt,
  });
  expect(
    venue.db
      .select({ status: workingOrders.status, settledAt: workingOrders.settledAt })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId))
      .get(),
  ).toEqual({ status: "settled", settledAt });
  expect(await outstanding()).toEqual([]);
  expect(await tendersOfBill(venue, billId)).toMatchObject([{ method: "card", amount: 1000 }]);
  expect(fiscalRecordCount(venue, billId)).toBe(1);
  expect(await drawers()).toBe(before);
});

describe("the evidence table (design §6b)", () => {
  const outcome = (kind: "completed" | "failed" | "pending"): RefundAnswer => ({
    kind: "outcome",
    outcome: kind,
    providerRefundRef: "re_1",
    providerStatus: kind,
  });

  it.each([
    ["no sent_at", { kind: "never_sent" }, "failed"],
    [
      "the refund's own record, completed",
      { kind: "answer", answer: outcome("completed"), sendCount: 2 },
      "completed",
    ],
    [
      "the refund's own record, failed, on a later send",
      { kind: "answer", answer: outcome("failed"), sendCount: 2 },
      "failed",
    ],
    [
      "the refund's own record, pending",
      { kind: "answer", answer: outcome("pending"), sendCount: 1 },
      "pending",
    ],
    [
      "a documented refusal of the only send",
      {
        kind: "answer",
        answer: { kind: "refused", httpStatus: 400, documented: true },
        sendCount: 1,
      },
      "failed",
    ],
    [
      "a documented refusal of a later send",
      {
        kind: "answer",
        answer: { kind: "refused", httpStatus: 401, documented: true },
        sendCount: 2,
      },
      "pending",
    ],
    [
      "an undocumented refusal of the only send",
      {
        kind: "answer",
        answer: { kind: "refused", httpStatus: 409, documented: false },
        sendCount: 1,
      },
      "pending",
    ],
    [
      "accepted with nothing to read",
      { kind: "answer", answer: { kind: "accepted" }, sendCount: 1 },
      "pending",
    ],
    [
      "a timeout",
      { kind: "answer", answer: { kind: "uncertain", reason: "timeout" }, sendCount: 1 },
      "pending",
    ],
    [
      "a server error",
      {
        kind: "answer",
        answer: { kind: "uncertain", reason: "server_error", httpStatus: 503 },
        sendCount: 1,
      },
      "pending",
    ],
    [
      "a lookup match, completed",
      {
        kind: "lookup",
        lookup: {
          kind: "match",
          providerRefundRef: "1",
          outcome: "completed",
          providerStatus: "REFUNDED",
        },
      },
      "completed",
    ],
    [
      "a lookup match, failed",
      {
        kind: "lookup",
        lookup: {
          kind: "match",
          providerRefundRef: "1",
          outcome: "failed",
          providerStatus: "FAILED",
        },
      },
      "failed",
    ],
    [
      "a lookup match, pending",
      {
        kind: "lookup",
        lookup: {
          kind: "match",
          providerRefundRef: "1",
          outcome: "pending",
          providerStatus: "PENDING",
        },
      },
      "pending",
    ],
    ["no match", { kind: "lookup", lookup: { kind: "none" } }, "pending"],
    ["two candidates", { kind: "lookup", lookup: { kind: "ambiguous", candidates: 2 } }, "pending"],
    ["the provider unreachable", { kind: "lookup", lookup: { kind: "unreachable" } }, "pending"],
  ] as const)("%s → %s", (_name, evidence, expected) => {
    expect(refundOutcome(evidence)).toBe(expected);
  });
});

describe("a card refund, sent once (design §6b R1–R3)", () => {
  it("records a refund the provider completed, with its reference, on both records", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const card = await pay(billId, "card", "20.00");

    const { answer } = await refund(billId, card.id, { applied: "5.00" });

    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      refund: { state: "completed", appliedAmount: "5.00", tipAmount: "0.00" },
      balance: { received: "15.00", outstanding: "25.00" },
    });
    const row = await onlyRefundOf(card.id);
    const [call] = callsFor(row.id);
    expect(call).toEqual({
      processorRef: expect.any(String) as unknown as string,
      amount: "5.00",
      idempotencyKey: `tr_${row.id}`,
      refundId: row.id,
    });
    expect(row).toMatchObject({
      state: "completed",
      sendCount: 1,
      source: "device",
      deviceId: venue.deviceId,
    });
    expect(row.sentAt).not.toBeNull();
    expect(row.providerRefundRef).toMatch(/^fake-re-/);
    expect(await providerRefundsOf(card.id)).toEqual([
      { amount: 500, providerRefundRef: row.providerRefundRef },
    ]);
  });

  it("asks for the payment's whole remainder, its tip included, when the payer wants it all back", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "20.00",
        method: "card",
        entry: "reader",
        addedTip: "2.00",
        applied: "20.00",
        tip: "2.00",
      },
    );
    const paymentId = (answer.json.payment as { id: string }).id;

    const back = await refund(billId, paymentId, { applied: "20.00", tip: "2.00" });

    expect(back.answer.json).toMatchObject({
      refund: { state: "completed", appliedAmount: "20.00", tipAmount: "2.00" },
    });
    const row = await onlyRefundOf(paymentId);
    expect(callsFor(row.id).map((call) => call.amount)).toEqual(["22.00"]);
    expect((await providerRefundsOf(paymentId)).map((r) => r.amount)).toEqual([2200]);
  });

  it("refuses a card taken on a terminal Waitron does not drive, writing nothing", async () => {
    const billId = await bill("Octopus");
    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "card",
        entry: "manual",
        applied: "10.00",
        tip: "0.00",
      },
    );
    const paymentId = (answer.json.payment as { id: string }).id;
    const calls = venue.card.refundCalls.length;

    const refused = await refund(billId, paymentId, { applied: "5.00" });

    expect(refused.answer.status).toBe(422);
    expect(refused.answer.json).toEqual({ code: "bill.refund_unsupported", params: { paymentId } });
    expect(await refundRowsOf(paymentId)).toEqual([]);
    expect(venue.card.refundCalls).toHaveLength(calls);
  });

  it("refuses a refund the provider's own record no longer allows, before asking it", async () => {
    const billId = await bill("Octopus", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    venue.db.run(sql`update payments set state = 'voided' where bill_payment_id = ${card.id}`);
    const calls = venue.card.refundCalls.length;

    const refused = await refund(billId, card.id, { applied: "5.00" });

    expect(refused.answer.status).toBe(409);
    expect(refused.answer.json).toMatchObject({
      code: "payment.not_refundable",
      params: { state: "voided" },
    });
    expect(await refundRowsOf(card.id)).toEqual([]);
    expect(venue.card.refundCalls).toHaveLength(calls);
  });

  it("refuses with 409 a refund larger than the provider's record of the capture, before asking it", async () => {
    const billId = await bill("Octopus", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    venue.db.run(sql`update payments set amount = 300 where bill_payment_id = ${card.id}`);
    const calls = venue.card.refundCalls.length;

    const refused = await refund(billId, card.id, { applied: "5.00" });

    expect(refused.answer.status).toBe(409);
    expect(refused.answer.json).toMatchObject({ code: "payment.refund_exceeds_capture" });
    expect(await refundRowsOf(card.id)).toEqual([]);
    expect(venue.card.refundCalls).toHaveLength(calls);
  });
});

describe("design §8 test 17: the provider refunded and the answer was lost", () => {
  it("keeps the bill locked until a retry of the same id finds the refund and completes it, sending nothing more", async () => {
    const { billId, paymentId, refundId, asked, row } = await pendingRefund({
      made: "completed",
      answer: "throw",
    });

    expect(asked.answer.json).toMatchObject({ refund: { state: "pending" } });
    expect(row).toMatchObject({ state: "pending", sendCount: 1 });
    expect(row.sentAt).not.toBeNull();
    expect(await providerRefundsOf(paymentId)).toEqual([]);
    expectRefusedInProgress(await lockedWrites(billId, paymentId), billId);
    expect(await statusOf(venue, billId)).toBe("open");
    expect(fiscalRecordCount(venue, billId)).toBe(0);

    const retried = await asked.again();

    expect(retried.answer.status).toBe(200);
    expect(retried.answer.json).toMatchObject({
      replayed: false,
      refund: { id: refundId, state: "completed" },
    });
    expect(callsFor(refundId)).toHaveLength(1);
    const done = await onlyRefundOf(paymentId);
    expect(done).toMatchObject({ state: "completed", sendCount: 1 });
    expect(await providerRefundsOf(paymentId)).toEqual([
      { amount: 500, providerRefundRef: done.providerRefundRef },
    ]);
    expect(done.providerRefundRef).toMatch(/^fake-re-/);
    const cash = await pay(billId, "cash", "5.00");
    expect(cash.answer.status).toBe(200);
  });
});

describe("design §8 test 18: a new id while a refund is pending", () => {
  it.each([true, false])(
    "refuses a second refund with a cash choice of %s while the first is pending",
    async (cashInstead) => {
      const { billId, paymentId } = await pendingRefund();
      const calls = venue.card.refundCalls.length;

      const second = await refund(billId, paymentId, { applied: "2.00", cashInstead });

      expect(second.answer.status).toBe(409);
      expect(second.answer.json).toEqual({
        code: "bill.refund_in_progress",
        params: { workingOrderId: billId },
      });
      expect(venue.card.refundCalls).toHaveLength(calls);
      expect(await refundRowsOf(paymentId)).toHaveLength(1);
    },
  );

  it("refuses a refund of another payment of the same bill too", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const cash = await pay(billId, "cash", "5.00");
    const card = await pay(billId, "card", "20.00");
    venue.card.scriptNextRefund({ made: false, answer: LOST });
    await refund(billId, card.id, { applied: "5.00" });

    const other = await refund(billId, cash.id, { applied: "5.00" });

    expect(other.answer.status).toBe(409);
    expect(other.answer.json).toEqual({
      code: "bill.refund_in_progress",
      params: { workingOrderId: billId },
    });
    expect(await refundRowsOf(cash.id)).toEqual([]);
  });

  it("leaves another bill of the same party alone", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes", "Small beer");
    const split = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/bills/${billId}/move-dishes`,
      await observedBillActionBody(venue.db, `/api/bills/${billId}/move-dishes`, {
        lineIds: [lineIdOf(billId, 4)],
        toBillId: null,
        expectedPartyRevision: await partyRevisionOf(venue, billId),
      }),
    );
    const otherBill = split.json.billId as string;
    const card = await pay(billId, "card", "20.00");
    venue.card.scriptNextRefund({ made: false, answer: LOST });
    await refund(billId, card.id, { applied: "5.00" });

    const cash = await pay(otherBill, "cash", "3.00");

    expect(cash.answer.status).toBe(200);
    expect(cash.answer.json).toMatchObject({ outcome: "received" });
  });
});

describe("design §8 test 19: each outcome, through each resolver", () => {
  const match = (
    outcome: "completed" | "failed" | "pending",
    providerStatus: string,
  ): RefundLookup => ({
    kind: "match",
    providerRefundRef: `ref-${randomUUID()}`,
    outcome,
    providerStatus,
  });
  const CASES = [
    ["Stripe succeeded", match("completed", "succeeded"), "completed"],
    ["Stripe failed", match("failed", "failed"), "failed"],
    ["Stripe canceled", match("failed", "canceled"), "failed"],
    ["Stripe pending", match("pending", "pending"), "pending"],
    ["Stripe requires_action", match("pending", "requires_action"), "pending"],
    ["SumUp REFUNDED", match("completed", "REFUNDED"), "completed"],
    ["SumUp SUCCESSFUL", match("completed", "SUCCESSFUL"), "completed"],
    ["SumUp FAILED", match("failed", "FAILED"), "failed"],
    ["SumUp PENDING", match("pending", "PENDING"), "pending"],
    ["no match", { kind: "none" }, "pending"],
    ["two candidate events", { kind: "ambiguous", candidates: 2 }, "pending"],
  ] as const;
  const RESOLVERS = ["a retry of the same id", "the loop", "the manager's resolve"] as const;

  async function resolveBy(
    resolver: (typeof RESOLVERS)[number],
    pending: Awaited<ReturnType<typeof pendingRefund>>,
  ) {
    switch (resolver) {
      case "a retry of the same id":
        return (await pending.asked.again()).answer;
      case "the loop":
        await runLoop();
        return null;
      case "the manager's resolve":
        return send(
          managerApp(),
          managerCookie,
          "POST",
          `/management-api/payments/bill-refunds/${pending.refundId}/resolve`,
        );
    }
  }

  // The resend window is closed for these cases, so none sends; test 21 is where a retry resends.
  it.each(
    CASES.flatMap(([name, lookup, expected]) =>
      RESOLVERS.map((r) => [name, r, lookup, expected] as const),
    ),
  )("%s, by %s", async (_name, resolver, lookup, expected) => {
    const pending = await pendingRefund();
    const calls = venue.card.refundCalls.length;

    const answer = await withProvider({ window: null, lookups: lookup }, () =>
      resolveBy(resolver, pending),
    );

    const row = await onlyRefundOf(pending.paymentId);
    expect(row.state).toBe(expected);
    expect(venue.card.refundCalls).toHaveLength(calls);
    if (expected === "completed") {
      expect(row.providerRefundRef).toBe(
        (lookup as { providerRefundRef: string }).providerRefundRef,
      );
      expect(await providerRefundsOf(pending.paymentId)).toEqual([
        { amount: 500, providerRefundRef: row.providerRefundRef },
      ]);
    } else {
      expect(await providerRefundsOf(pending.paymentId)).toEqual([]);
    }
    const cash = await pay(pending.billId, "cash", "1.00");
    if (expected === "pending") {
      expect(cash.answer.json.code).toBe("bill.refund_in_progress");
    } else {
      expect(cash.answer.status).toBe(200);
    }
    if (resolver === "the manager's resolve") {
      if (expected === "pending") {
        expect(answer!.status).toBe(409);
        expect(answer!.json.code).toBe("bill.refund_outcome_unconfirmed");
      } else {
        expect(answer!.status).toBe(200);
        expect(answer!.json).toEqual({ outcome: expected });
      }
    }
    if (resolver === "a retry of the same id") {
      expect(answer!.status).toBe(200);
      expect(answer!.json).toMatchObject({ refund: { state: expected } });
    }
  });
});

describe("design §8 test 20: the call's own answer, and which answers settle what", () => {
  it.each([
    ["new", true, true],
    ["never sent", true, true],
    ["new", false, false],
    ["resend", true, false],
    ["generic", true, false],
    ["clock refusal", true, false],
  ] as const)(
    "temporary balance explanation: %s, documented %s",
    async (entry, documented, notice) => {
      const billId = await bill("Octopus", "Croquettes", "Croquettes");
      const card = await pay(billId, "card", "20.00");
      const submissionId = randomUUID();
      if (entry === "never sent")
        await inTx(venue, (tx) =>
          tx.insert(refunds).values({
            billPaymentId: card.id,
            ...billRefundFields(tx, venue.cfg.nodeId, card.id),
            submissionId,
            fingerprint: refundFingerprint(card.id, "5.00", "0.00", REASON),
            appliedAmount: 500,
            reason: REASON,
            authorizedBy: venue.adminId,
            requestedBy: venue.operatorId,
            source: "device",
            deviceId: venue.deviceId,
            state: "pending",
          }),
        );
      if (entry === "resend") {
        venue.card.scriptNextRefund({ made: false, answer: LOST });
        await refund(billId, card.id, { applied: "5.00", submissionId });
      }
      venue.card.scriptNextRefund({
        made: false,
        answer: {
          kind: "refused",
          httpStatus: 409,
          documented,
          ...(entry === "generic" ? {} : { reason: "provider_balance_unavailable" as const }),
        },
      });
      const sent = venue.card.sendRefund.bind(venue.card);
      const sendSpy =
        entry !== "clock refusal"
          ? null
          : vi.spyOn(venue.card, "sendRefund").mockImplementation(async (request) => {
              const answer = await sent(request);
              vi.spyOn(venue.backend, "assertRecordableAt").mockImplementation((reading) => {
                throw new AppError("clock.unusable", {
                  clockAt: reading.instant.toISOString(),
                  offsetMinutes: reading.offsetMinutes,
                });
              });
              return answer;
            });
      let asked: Awaited<ReturnType<typeof refund>>;
      try {
        asked = await refund(billId, card.id, { applied: "5.00", submissionId });
      } finally {
        if (sendSpy !== null) {
          sendSpy.mockRestore();
          vi.mocked(venue.backend.assertRecordableAt).mockRestore();
        }
      }
      const view = asked.answer.json.refund as Record<string, unknown>;
      expect(view.state).toBe(
        documented && entry !== "resend" && entry !== "clock refusal" ? "failed" : "pending",
      );
      expect(view.refusalReason).toBe(notice ? "provider_balance_unavailable" : undefined);
      expect(await onlyRefundOf(card.id)).toMatchObject({
        appliedAmount: 500,
        tipAmount: 0,
        reason: REASON,
        sendCount: entry === "resend" ? 2 : 1,
      });
      expect(await providerRefundsOf(card.id)).toEqual([]);
      if (notice) {
        const replay = await asked.again();
        expect(replay.answer.json.refund).not.toHaveProperty("refusalReason");
        expect(callsFor(view.id as string)).toHaveLength(1);
      }
    },
  );

  it("fails the refund on a documented refusal of its first and only send, releasing the lock", async () => {
    const { billId, paymentId, row, asked } = await pendingRefund({
      made: false,
      answer: { kind: "refused", httpStatus: 400, documented: true },
    });

    expect(asked.answer.json).toMatchObject({ refund: { state: "failed" } });
    expect(row).toMatchObject({ state: "failed", sendCount: 1 });
    expect(await providerRefundsOf(paymentId)).toEqual([]);
    expect((await pay(billId, "cash", "5.00")).answer.status).toBe(200);
  });

  it("fails it on a refund record the provider answers failed, on the first send and on a resend", async () => {
    const first = await pendingRefund({
      made: "failed",
      answer: "made",
    });
    const second = await pendingRefund();
    venue.card.scriptNextRefund({ made: "failed", answer: "made" });
    await second.asked.again();

    expect(first.row).toMatchObject({ state: "failed", sendCount: 1 });
    expect(await onlyRefundOf(second.paymentId)).toMatchObject({ state: "failed", sendCount: 2 });
  });

  it.each([
    ["a 401", { kind: "refused", httpStatus: 401, documented: true }],
    ["a 400", { kind: "refused", httpStatus: 400, documented: true }],
    ["a 404", { kind: "refused", httpStatus: 404, documented: true }],
  ] as const)(
    "keeps it pending when %s answers a resend after a lost first send: it answers only that send",
    async (_name, answer) => {
      const { billId, paymentId, refundId, asked } = await pendingRefund();
      venue.card.scriptNextRefund({ made: false, answer });

      const retried = await asked.again();

      expect(retried.answer.json).toMatchObject({ refund: { state: "pending" } });
      expect(await onlyRefundOf(paymentId)).toMatchObject({ state: "pending", sendCount: 2 });
      expect(new Set(callsFor(refundId).map((call) => call.idempotencyKey))).toEqual(
        new Set([`tr_${refundId}`]),
      );
      expect((await pay(billId, "cash", "1.00")).answer.json.code).toBe("bill.refund_in_progress");
    },
  );

  it.each([
    ["a 500", { kind: "uncertain", reason: "server_error", httpStatus: 500 }],
    ["a 503", { kind: "uncertain", reason: "server_error", httpStatus: 503 }],
    ["a 409", { kind: "refused", httpStatus: 409, documented: false }],
    ["a timeout", { kind: "uncertain", reason: "timeout" }],
  ] as const)(
    "keeps it pending when %s answers the first send or a resend",
    async (_name, answer) => {
      const { paymentId, asked, row } = await pendingRefund({ made: false, answer });
      venue.card.scriptNextRefund({ made: false, answer });
      await asked.again();

      expect(row).toMatchObject({ state: "pending", sendCount: 1 });
      expect(await onlyRefundOf(paymentId)).toMatchObject({ state: "pending", sendCount: 2 });
    },
  );

  it("looks a refund up at once when the provider accepts it without saying what it made", async () => {
    const { paymentId, row, refundId } = await pendingRefund({
      made: "completed",
      answer: { kind: "accepted" },
    });

    expect(row).toMatchObject({ state: "completed", sendCount: 1 });
    expect(venue.card.lookupCalls.filter((q) => q.refundId === refundId)).toHaveLength(1);
    expect(await providerRefundsOf(paymentId)).toHaveLength(1);
  });
});

describe("the provider refunds another refund of the payment already accounts for", () => {
  it("keeps a failed refund's provider reference, so the payment's next refund is not settled by that failure", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    // SumUp's own lookup over a transaction whose one refund event is the first refund's failure,
    // stamped when first read, so after that refund's send.
    let event: NonNullable<SumUpTransaction["refundEvents"]>[number] | undefined;
    const sumup = new SumUpCloudProvider({
      captureAlerts,
      db: venue.db,
      incidents: () => Promise.resolve(true),
      client: {
        findTransaction: () => {
          event ??= {
            id: "sumup-failed-1",
            status: "FAILED",
            amount: decimal("4.00"),
            timestamp: new Date().toISOString(),
          };
          return Promise.resolve({
            id: "t",
            status: "SUCCESSFUL",
            amount: decimal("20.00"),
            refundEvents: [event],
          });
        },
      } as unknown as SumUpClient,
    });
    const lookups = vi
      .spyOn(venue.card, "lookupRefund")
      .mockImplementation((query) => sumup.lookupRefund(query));
    venue.card.scriptNextRefund({ made: false, answer: { kind: "accepted" } });
    venue.card.scriptNextRefund({ made: false, answer: LOST });
    try {
      await refund(billId, card.id, { applied: "4.00" });
      await refund(billId, card.id, { applied: "4.00" });
      const [, second] = await refundRowsOf(card.id);
      const resumed = await resumeBillCardRefund(
        {
          db: venue.db,
          backend: venue.backend,
          admission: testTradingAdmission(),
          cfg: venue.cfg,
          clock: systemClock(),
          refundProviderFor: () => Promise.resolve(venue.card),
        },
        second!.id,
        "loop",
        jobOrigin("payment_check"),
      );

      expect(
        (await refundRowsOf(card.id)).map((row) => [row.state, row.providerRefundRef]),
      ).toEqual([
        ["failed", "sumup-failed-1"],
        ["pending", null],
      ]);
      expect(resumed).toMatchObject({ lookup: { kind: "none" } });
      expect(lookups.mock.calls.map(([query]) => query.excludeRefs)).toEqual([
        [],
        ["sumup-failed-1"],
      ]);
    } finally {
      lookups.mockRestore();
    }
  });

  it("excludes the references of the payment's completed and failed refunds, not its own or another payment's", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    const other = await pay(billId, "card", "10.00");
    venue.card.scriptNextRefund({ made: "completed", answer: "made" });
    await refund(billId, card.id, { applied: "1.00" });
    venue.card.scriptNextRefund({ made: "failed", answer: "made" });
    await refund(billId, card.id, { applied: "1.00" });
    venue.card.scriptNextRefund({ made: "completed", answer: "made" });
    await refund(billId, other.id, { applied: "1.00" });
    venue.card.scriptNextRefund({ made: "completed", answer: LOST });
    await refund(billId, card.id, { applied: "1.00" });
    const [completed, failed, pending] = await refundRowsOf(card.id);
    // The provider's id may arrive on a refund still pending; it is this refund's own.
    venue.db.run(sql`update refunds set provider_refund_ref = 'own-ref' where id = ${pending!.id}`);
    venue.db.run(sql`insert into payment_refunds
      (id, payment_id, amount, state, provider_refund_ref, created_at)
      select ${randomUUID()}, id, 100, 'failed', 'own-ref', ${new Date().toISOString()}
      from payments where bill_payment_id = ${card.id}`);

    await withProvider({ lookups: { kind: "none" } }, () =>
      resumeBillCardRefund(
        {
          db: venue.db,
          backend: venue.backend,
          admission: testTradingAdmission(),
          cfg: venue.cfg,
          clock: systemClock(),
          refundProviderFor: () => Promise.resolve(venue.card),
        },
        pending!.id,
        "loop",
        jobOrigin("payment_check"),
      ),
    );

    expect([completed!.state, failed!.state, pending!.state]).toEqual([
      "completed",
      "failed",
      "pending",
    ]);
    expect(new Set(venue.card.lookupCalls.at(-1)!.excludeRefs)).toEqual(
      new Set([completed!.providerRefundRef, failed!.providerRefundRef]),
    );
    expect(failed!.providerRefundRef).toMatch(/^fake-re-/);
  });
});

describe("the provider's refunds read before the first send", () => {
  /** SumUp's own reading and lookup over a transaction whose refund events the test writes. */
  function sumupOver(events: NonNullable<SumUpTransaction["refundEvents"]>) {
    const sumup = new SumUpCloudProvider({
      captureAlerts,
      db: venue.db,
      incidents: () => Promise.resolve(true),
      client: {
        findTransaction: () =>
          Promise.resolve({
            id: "t",
            status: "SUCCESSFUL",
            amount: decimal("20.00"),
            refundEvents: [...events],
          }),
      } as unknown as SumUpClient,
    });
    const reads = vi.fn((processorRef: string) => sumup.existingRefundRefs(processorRef));
    venue.card.existingRefundRefs = reads;
    const lookups = vi
      .spyOn(venue.card, "lookupRefund")
      .mockImplementation((query) => sumup.lookupRefund(query));
    return {
      reads,
      lookups,
      restore: () => {
        lookups.mockRestore();
        delete venue.card.existingRefundRefs;
      },
    };
  }
  const refunded = (id: string, msBeforeNow: number) => ({
    id,
    status: "REFUNDED",
    amount: decimal("4.00"),
    timestamp: new Date(Date.now() - msBeforeNow).toISOString(),
  });

  it("keeps the reading, and settles a later lookup by it: an earlier refund is never this one, a skewed stamp still is", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    const events = [refunded("made-a-minute-before", 60_000)];
    const sumup = sumupOver(events);
    venue.card.scriptNextRefund({ made: false, answer: LOST });
    try {
      await refund(billId, card.id, { applied: "4.00" });
      const [row] = await refundRowsOf(card.id);
      const unseen = await resumeBillCardRefund(
        {
          db: venue.db,
          backend: venue.backend,
          admission: testTradingAdmission(),
          cfg: venue.cfg,
          clock: systemClock(),
          refundProviderFor: () => Promise.resolve(venue.card),
        },
        row!.id,
        "loop",
        jobOrigin("payment_check"),
      );
      // SumUp stamps the refund our send made 30 s before our own clock's `sent_at`.
      events.push(refunded("ours", Date.now() - Date.parse(row!.sentAt!) + 30_000));
      const seen = await resumeBillCardRefund(
        {
          db: venue.db,
          backend: venue.backend,
          admission: testTradingAdmission(),
          cfg: venue.cfg,
          clock: systemClock(),
          refundProviderFor: () => Promise.resolve(venue.card),
        },
        row!.id,
        "loop",
        jobOrigin("payment_check"),
      );

      expect(row).toMatchObject({ state: "pending", refsBeforeSend: ["made-a-minute-before"] });
      expect(unseen).toMatchObject({ lookup: { kind: "none" }, refund: { state: "pending" } });
      expect(seen).toMatchObject({
        lookup: { kind: "match", providerRefundRef: "ours" },
        refund: { state: "completed", providerRefundRef: "ours" },
      });
      expect(sumup.lookups.mock.calls.map(([query]) => query.refsBeforeSend)).toEqual([
        ["made-a-minute-before"],
        ["made-a-minute-before"],
      ]);
      expect(sumup.reads).toHaveBeenCalledTimes(1);
    } finally {
      sumup.restore();
    }
  });

  it("reads once, before the first send, and not again before a resend", async () => {
    const { paymentId, refundId, asked } = await pendingRefund();
    const sumup = sumupOver([]);
    try {
      await asked.again();
      expect(sumup.reads).not.toHaveBeenCalled();
      expect(await onlyRefundOf(paymentId)).toMatchObject({ sendCount: 2, refsBeforeSend: null });
      expect(callsFor(refundId)).toHaveLength(2);
    } finally {
      sumup.restore();
    }
  });

  it("closes an open bill's refund unsent when the provider cannot say which refunds exist, and sends the next one", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    const sumup = sumupOver([refunded("made-a-minute-before", 60_000)]);
    sumup.reads.mockRejectedValueOnce(new Error("sumup unreachable"));
    try {
      await refund(billId, card.id, { applied: "4.00" });
      const [unsent] = await refundRowsOf(card.id);
      expect(unsent).toMatchObject({ state: "failed", sendCount: 0, sentAt: null });
      expect(callsFor(unsent!.id)).toEqual([]);

      const { answer } = await refund(billId, card.id, { applied: "4.00" });
      expect(answer).toMatchObject({ status: 200, json: { refund: { state: "completed" } } });
      const [, sent] = await refundRowsOf(card.id);
      expect(sent).toMatchObject({ sendCount: 1, refsBeforeSend: ["made-a-minute-before"] });
      expect(callsFor(sent!.id)).toHaveLength(1);
    } finally {
      sumup.restore();
    }
  });
});

describe("design §8 test 21: never sent, sent but not found, and the key window", () => {
  it("fails a refund a crash left with no sent_at, asking the provider nothing", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    const [stranded] = await inTx(venue, (tx) =>
      tx
        .insert(refunds)
        .values({
          billPaymentId: card.id,
          ...billRefundFields(tx, venue.cfg.nodeId, card.id),
          submissionId: randomUUID(),
          fingerprint: "stranded",
          appliedAmount: 500,
          reason: "stranded",
          authorizedBy: venue.adminId,
          requestedBy: venue.operatorId,
          source: "device",
          deviceId: venue.deviceId,
          state: "pending",
        })
        .returning(),
    );
    expect((await pay(billId, "cash", "1.00")).answer.json.code).toBe("bill.refund_in_progress");

    await runLoop();

    expect(await onlyRefundOf(card.id)).toMatchObject({
      id: stranded!.id,
      state: "failed",
      sendCount: 0,
    });
    expect(callsFor(stranded!.id)).toEqual([]);
    expect(venue.card.lookupCalls.filter((q) => q.refundId === stranded!.id)).toEqual([]);
    expect((await pay(billId, "cash", "1.00")).answer.status).toBe(200);
  });

  it("sends nothing on a retry 25 hours after the first send, nor on the manager's resolve", async () => {
    const { billId, paymentId, refundId, asked } = await pendingRefund();
    const later = clockPlus(25 * HOUR);

    const retried = await asked.again(venue.appAt(later));
    const resolved = await send(
      managerApp(later),
      managerCookie,
      "POST",
      `/management-api/payments/bill-refunds/${refundId}/resolve`,
    );

    expect(retried.answer.json).toMatchObject({ refund: { state: "pending" } });
    expect(resolved.status).toBe(409);
    expect(resolved.json).toEqual({
      code: "bill.refund_outcome_unconfirmed",
      params: { refundId, reason: "not_found" },
    });
    expect(callsFor(refundId)).toHaveLength(1);
    expect(await onlyRefundOf(paymentId)).toMatchObject({ state: "pending", sendCount: 1 });
    expect((await pay(billId, "cash", "1.00")).answer.json.code).toBe("bill.refund_in_progress");
  });

  it("resends on the manager's resolve inside the window", async () => {
    const { paymentId, refundId } = await pendingRefund();

    const resolved = await send(
      managerApp(clockPlus(HOUR)),
      managerCookie,
      "POST",
      `/management-api/payments/bill-refunds/${refundId}/resolve`,
    );

    expect(resolved.json).toEqual({ outcome: "completed" });
    expect(callsFor(refundId)).toHaveLength(2);
    expect(await onlyRefundOf(paymentId)).toMatchObject({ state: "completed", sendCount: 2 });
  });

  it("sends a refund a crash left unsent when its own request is retried", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    const submissionId = randomUUID();
    const [stranded] = await inTx(venue, (tx) =>
      tx
        .insert(refunds)
        .values({
          billPaymentId: card.id,
          ...billRefundFields(tx, venue.cfg.nodeId, card.id),
          submissionId,
          fingerprint: refundFingerprint(card.id, "5.00", "0.00", REASON),
          appliedAmount: 500,
          reason: REASON,
          authorizedBy: venue.adminId,
          requestedBy: venue.operatorId,
          source: "device",
          deviceId: venue.deviceId,
          state: "pending",
        })
        .returning(),
    );

    const retried = await refund(billId, card.id, { applied: "5.00", submissionId });

    expect(retried.answer.status).toBe(200);
    expect(retried.answer.json).toMatchObject({ refund: { id: stranded!.id, state: "completed" } });
    expect(callsFor(stranded!.id)).toHaveLength(1);
    expect(await onlyRefundOf(card.id)).toMatchObject({ state: "completed", sendCount: 1 });
  });
});

describe("one resolver at a time", () => {
  it("answers a retry, the manager and the loop 'in progress' while the send is still running", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    const release = venue.card.holdNextRefund();
    const submissionId = randomUUID();
    const first = refund(billId, card.id, { applied: "5.00", submissionId });
    const row = await heldSendOf(card.id);
    const calls = venue.card.refundCalls.length;

    const retried = await refund(billId, card.id, { applied: "5.00", submissionId });
    const managed = await send(
      managerApp(),
      managerCookie,
      "POST",
      `/management-api/payments/bill-refunds/${row!.id}/resolve`,
    );
    const listed = await send(
      managerApp(),
      managerCookie,
      "GET",
      "/management-api/payments/bill-refunds",
    );
    const attested = await send(
      managerApp(),
      managerCookie,
      "POST",
      `/management-api/payments/bill-refunds/${row!.id}/attest`,
      { outcome: "failed", note: "The dashboard shows nothing", pin: "1234" },
    );
    await runLoop();
    release();
    await first;

    expect(retried.answer.json).toMatchObject({ refund: { id: row!.id, state: "pending" } });
    expect(managed.status).toBe(409);
    expect(managed.json).toEqual({ code: "bill.refund_not_stuck", params: { refundId: row!.id } });
    expect(attested.status).toBe(409);
    expect(attested.json).toEqual({ code: "bill.refund_not_stuck", params: { refundId: row!.id } });
    expect((listed.json as unknown as { refundId: string }[]).map((r) => r.refundId)).not.toContain(
      row!.id,
    );
    expect(venue.card.refundCalls).toHaveLength(calls);
    expect(venue.card.lookupCalls.filter((q) => q.refundId === row!.id)).toEqual([]);
    expect(await onlyRefundOf(card.id)).toMatchObject({ state: "completed", sendCount: 1 });
  });

  it("records nothing, and raises an alert, when a refund made at the provider finds its row already failed", async () => {
    venue.db.run(sql`delete from incidents where code = 'payment.refund_outcome_conflict'`);
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    const release = venue.card.holdNextRefund();
    const asked = refund(billId, card.id, { applied: "5.00" });
    const row = await heldSendOf(card.id);
    venue.db.run(
      sql`update refunds set state = 'failed', failed_at = ${new Date().toISOString()} where id = ${row!.id}`,
    );
    release();
    await asked;

    expect(await onlyRefundOf(card.id)).toMatchObject({ state: "failed", providerRefundRef: null });
    expect(await providerRefundsOf(card.id)).toEqual([]);
    const raised = await inTx(venue, (tx) =>
      tx
        .select({
          code: incidents.code,
          params: incidents.params,
          source: incidents.source,
          deviceId: incidents.deviceId,
        })
        .from(incidents)
        .where(eq(incidents.code, "payment.refund_outcome_conflict")),
    );
    expect(raised.map((r) => r.params)).toContainEqual(
      expect.objectContaining({
        refundId: row!.id,
        billPaymentId: card.id,
        workingOrderId: billId,
      }),
    );
    // Raised inside the till's own refund request: the alert names the device that asked.
    const mine = raised.find((r) => (r.params as { refundId?: string }).refundId === row!.id);
    expect(mine).toMatchObject({ source: "device", deviceId: venue.deviceId });
  });
});

describe("design §8 test 22: the manager needs a confirmed outcome", () => {
  const NOTE = "The SumUp dashboard shows refund 11233372107 as REFUNDED";
  const attest = (refundId: string, body: Record<string, unknown>, clock?: TrustedClock) =>
    send(
      managerApp(clock),
      managerCookie,
      "POST",
      `/management-api/payments/bill-refunds/${refundId}/attest`,
      body,
    );

  async function countedOnTill() {
    const { billId, refundId, row } = await pendingRefund();
    const at = (ms: number) => clockAtIso(new Date(Date.parse(row.sentAt!) + ms).toISOString());
    const counted = await withProvider({ window: null, lookups: { kind: "none" } }, () =>
      send(
        venue.appAt(at(60000)),
        venue.cookie,
        "POST",
        `/api/working-orders/${billId}/refunds/${refundId}/count`,
        { override: { personId: venue.adminId, pin: "1234" } },
      ),
    );
    const countedAt = at(60000).now().instant.toISOString();
    expect(counted.json).toMatchObject({ payments: [{ refunds: [{ countedAt }] }] });
    return { refundId, at, countedAt };
  }

  it.each(["completed", "failed"])(
    "records a manager's %s decision after Count only once",
    async (outcome) => {
      const { refundId, at } = await countedOnTill();
      const record = (age: number) =>
        attest(refundId, { outcome, note: NOTE, pin: "1234" }, at(age));
      expect((await record(168 * HOUR)).json.code).toBe("bill.refund_not_stuck");
      expect((await record(HOUR)).json).toEqual({ outcome });
      expect((await record(HOUR)).json.code).toBe("bill.refund_not_stuck");
      const list = await send(
        managerApp(at(HOUR)),
        managerCookie,
        "GET",
        "/management-api/payments/bill-refunds",
      );
      expect(list.status).toBe(200);
      expect(list.json).not.toContainEqual(expect.objectContaining({ refundId }));
    },
  );

  it("lists a till count for one week from sending the refund", async () => {
    const { refundId, at, countedAt } = await countedOnTill();
    const managed = await pendingRefund();
    expect(
      (await attest(managed.refundId, { outcome: "failed", note: NOTE, pin: "1234" }, at(HOUR)))
        .json,
    ).toEqual({ outcome: "failed" });
    const list = async (age: number) => {
      const result = await send(
        managerApp(at(age)),
        managerCookie,
        "GET",
        "/management-api/payments/bill-refunds",
      );
      expect(result.status).toBe(200);
      return result.json as unknown as unknown[];
    };
    const before = await list(168 * HOUR - 1);
    expect(before).not.toContainEqual(expect.objectContaining({ refundId: managed.refundId }));
    expect(before).toContainEqual(
      expect.objectContaining({ refundId, countedBy: "Administrator", countedAt }),
    );
    expect(await list(168 * HOUR)).not.toContainEqual(expect.objectContaining({ refundId }));
  });

  it("keeps the device a refund was asked on through the manager's resolve and attestation", async () => {
    const resolvedRefund = await pendingRefund();
    const attestedRefund = await pendingRefund();

    const resolved = await send(
      managerApp(clockPlus(HOUR)),
      managerCookie,
      "POST",
      `/management-api/payments/bill-refunds/${resolvedRefund.refundId}/resolve`,
    );
    const attested = await attest(attestedRefund.refundId, {
      outcome: "completed",
      note: NOTE,
      pin: "1234",
    });

    expect(resolved.json).toEqual({ outcome: "completed" });
    expect(attested.json).toEqual({ outcome: "completed" });
    const stored = venue.db.all(
      sql`select source, device_id from refunds
          where id in (${resolvedRefund.refundId}, ${attestedRefund.refundId})`,
    );
    expect(stored).toEqual([
      { source: "device", device_id: venue.deviceId },
      { source: "device", device_id: venue.deviceId },
    ]);
  });

  it("refuses to record failed from an empty lookup, and records a confirmed failure with the note and PIN", async () => {
    const { billId, paymentId, refundId } = await pendingRefund();

    const resolved = await withProvider({ window: null }, () =>
      send(
        managerApp(),
        managerCookie,
        "POST",
        `/management-api/payments/bill-refunds/${refundId}/resolve`,
      ),
    );
    const attested = await attest(refundId, { outcome: "failed", note: NOTE, pin: "1234" });

    expect(resolved.status).toBe(409);
    expect(resolved.json).toEqual({
      code: "bill.refund_outcome_unconfirmed",
      params: { refundId, reason: "not_found" },
    });
    expect(attested.status).toBe(200);
    expect(attested.json).toEqual({ outcome: "failed" });
    expect(await onlyRefundOf(paymentId)).toMatchObject({
      state: "failed",
      attestedBy: venue.adminId,
      attestationNote: NOTE,
    });
    expect(await providerRefundsOf(paymentId)).toEqual([]);
    expect((await pay(billId, "cash", "1.00")).answer.status).toBe(200);
  });

  it("records a confirmed refund with the note and PIN on both records", async () => {
    const { paymentId, refundId } = await pendingRefund();

    const attested = await attest(refundId, { outcome: "completed", note: NOTE, pin: "1234" });

    expect(attested.json).toEqual({ outcome: "completed" });
    expect(await onlyRefundOf(paymentId)).toMatchObject({
      state: "completed",
      attestedBy: venue.adminId,
      attestationNote: NOTE,
      providerRefundRef: null,
    });
    expect(await providerRefundsOf(paymentId)).toEqual([{ amount: 500, providerRefundRef: null }]);
  });

  it.each([
    ["a wrong PIN", { outcome: "failed", note: NOTE, pin: "9999" }, 401, "pin.invalid", {}],
    ["no PIN", { outcome: "failed", note: NOTE }, 401, "pin.invalid", {}],
    [
      "a blank note",
      { outcome: "failed", note: "  ", pin: "1234" },
      400,
      "management.request_invalid",
      { field: "note" },
    ],
    [
      "no note",
      { outcome: "failed", pin: "1234" },
      400,
      "management.request_invalid",
      { field: "note" },
    ],
    [
      "another outcome",
      { outcome: "pending", note: NOTE, pin: "1234" },
      400,
      "management.request_invalid",
      { field: "outcome" },
    ],
  ] as const)("refuses %s and changes nothing", async (_name, body, status, code, params) => {
    const { paymentId, refundId } = await pendingRefund();

    const refused = await attest(refundId, body);

    expect(refused.status).toBe(status);
    expect(refused.json).toEqual({ code, params });
    expect(await onlyRefundOf(paymentId)).toMatchObject({ state: "pending", attestedBy: null });
  });

  it("refuses the right PIN once too many wrong ones were entered, and changes nothing", async () => {
    const { paymentId, refundId } = await pendingRefund();
    const app = managerApp();
    const path = `/management-api/payments/bill-refunds/${refundId}/attest`;
    for (let i = 0; i <= PIN_THROTTLE_FREE_ATTEMPTS; i += 1) {
      const wrong = await send(app, managerCookie, "POST", path, {
        outcome: "failed",
        note: NOTE,
        pin: "9999",
      });
      expect(wrong.json).toEqual({ code: "pin.invalid", params: {} });
    }

    const refused = await send(app, managerCookie, "POST", path, {
      outcome: "failed",
      note: NOTE,
      pin: "1234",
    });

    expect(refused.status).toBe(429);
    expect(refused.json).toEqual({
      code: "pin.throttled",
      params: { retryAfterSeconds: expect.any(Number) },
    });
    expect(await onlyRefundOf(paymentId)).toMatchObject({ state: "pending", attestedBy: null });
  });

  it("starts the wrong-PIN count again after the right PIN", async () => {
    const { refundId } = await pendingRefund();
    const app = managerApp();
    const path = `/management-api/payments/bill-refunds/${refundId}/attest`;
    const wrong = { outcome: "failed", note: NOTE, pin: "9999" };
    for (let i = 0; i < PIN_THROTTLE_FREE_ATTEMPTS; i += 1) {
      await send(app, managerCookie, "POST", path, wrong);
    }
    const accepted = await send(app, managerCookie, "POST", path, { ...wrong, pin: "1234" });

    const again = await send(app, managerCookie, "POST", path, wrong);
    const right = await send(app, managerCookie, "POST", path, { ...wrong, pin: "1234" });

    expect(accepted.json).toEqual({ outcome: "failed" });
    expect(again.json).toEqual({ code: "pin.invalid", params: {} });
    expect(right.json).toEqual({ code: "bill.refund_not_stuck", params: { refundId } });
  });

  it("refuses to record completed for a refund that never left Waitron, and records its failure", async () => {
    const billId = await bill("Octopus", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    const [stranded] = await inTx(venue, (tx) =>
      tx
        .insert(refunds)
        .values({
          billPaymentId: card.id,
          ...billRefundFields(tx, venue.cfg.nodeId, card.id),
          submissionId: randomUUID(),
          fingerprint: "stranded",
          appliedAmount: 500,
          reason: "stranded",
          authorizedBy: venue.adminId,
          requestedBy: venue.operatorId,
          source: "device",
          deviceId: venue.deviceId,
          state: "pending",
        })
        .returning(),
    );

    const completed = await attest(stranded!.id, { outcome: "completed", note: NOTE, pin: "1234" });
    const failed = await attest(stranded!.id, { outcome: "failed", note: NOTE, pin: "1234" });

    expect(completed.status).toBe(409);
    expect(completed.json).toEqual({
      code: "bill.attestation_contradicted",
      params: { id: stranded!.id, evidence: "never_sent" },
    });
    expect(failed.json).toEqual({ outcome: "failed" });
  });

  it("refuses a refund that is no longer pending, and one it does not know", async () => {
    const { refundId } = await pendingRefund();
    await attest(refundId, { outcome: "failed", note: NOTE, pin: "1234" });
    const unknown = randomUUID();

    const again = await attest(refundId, { outcome: "completed", note: NOTE, pin: "1234" });
    const missing = await attest(unknown, { outcome: "completed", note: NOTE, pin: "1234" });

    expect(again.status).toBe(409);
    expect(again.json).toEqual({ code: "bill.refund_not_stuck", params: { refundId } });
    expect(missing.status).toBe(404);
    expect(missing.json).toEqual({ code: "bill.refund_not_found", params: { refundId: unknown } });
  });

  it("attributes a recovered bill refund conflict to the payment check", async () => {
    const { refundId } = await pendingRefund();
    await inTx(venue, (tx) =>
      tx.update(refunds).set({ providerRefundRef: "first-event" }).where(eq(refunds.id, refundId)),
    );
    await withProvider(
      {
        lookups: {
          kind: "match",
          outcome: "completed",
          providerRefundRef: "other-event",
          providerStatus: "succeeded",
        },
      },
      () => runLoop(),
    );
    const raised = await inTx(venue, (tx) =>
      tx.select().from(incidents).where(eq(incidents.code, "payment.refund_outcome_conflict")),
    );
    expect(raised).toContainEqual(
      expect.objectContaining({
        source: "payment_check",
        deviceId: null,
        params: expect.objectContaining({ refundId, providerRefundRef: "other-event" }),
      }),
    );
  });

  it("raises the alert for a refund pending over an hour, and not for one under it", async () => {
    const billId = await bill("Octopus", "Croquettes");
    const card = await pay(billId, "card", "20.00", venue.cookie2);
    venue.card.scriptNextRefund({ made: false, answer: LOST });
    await refund(billId, card.id, { applied: "5.00", cookie: venue.cookie2 });
    const refundId = (await onlyRefundOf(card.id)).id;
    // The payment check's open alert of this code stands for every pending refund, so an earlier
    // case's alert, or its still-pending refund, would absorb this one's.
    venue.db.run(sql`delete from incidents where code = 'payment.refund_unresolved'`);
    venue.db.run(
      sql`update refunds set state = 'failed', failed_at = ${new Date().toISOString()}
          where state = 'pending' and id <> ${refundId}`,
    );
    const alerts = () =>
      inTx(venue, (tx) =>
        tx
          .select({ params: incidents.params })
          .from(incidents)
          .where(
            and(
              eq(incidents.code, "payment.refund_unresolved"),
              eq(incidents.source, "payment_check"),
            ),
          ),
      );

    await runLoop(clockPlus(HOUR - 60_000));
    const underAlerts = await alerts();
    await runLoop(clockPlus(HOUR + 60_000));
    const overAlerts = await alerts();

    expect(underAlerts).toEqual([]);
    expect(overAlerts).toEqual([
      {
        params: expect.objectContaining({
          refundId,
          billPaymentId: card.id,
          workingOrderId: billId,
        }) as unknown,
      },
    ]);
  });

  it("raises the alert for a refund pending over an hour whose answer cannot be recorded", async () => {
    const { billId, paymentId, refundId, row } = await pendingRefund();
    venue.db.run(sql`delete from incidents where code = 'payment.refund_unresolved'`);
    venue.db.run(
      sql`update refunds set state = 'failed', failed_at = ${new Date().toISOString()}
          where state = 'pending' and id <> ${refundId}`,
    );
    const log = vi.fn();
    const pass = async (ms: number) => {
      venue.db.run(sql`create trigger fail_recovered_bill_refund before update of state on refunds
        when new.state = 'completed' begin select raise(abort, 'refund storage unavailable'); end`);
      try {
        return await withProvider(
          {
            lookups: {
              kind: "match",
              providerRefundRef: randomUUID(),
              outcome: "completed",
              providerStatus: "SUCCESSFUL",
            },
          },
          () =>
            recoverTenderRefunds({
              admission: testTradingAdmission(),
              db: venue.db,
              backend: venue.backend,
              clock: clockPlus(ms),
              cfg: venue.cfg,
              refundProviderFor: (name) => venue.pool.get(name),
              log,
            }),
        );
      } finally {
        venue.db.run(sql`drop trigger fail_recovered_bill_refund`);
      }
    };
    const alerts = () =>
      inTx(venue, (tx) =>
        tx.select().from(incidents).where(eq(incidents.code, "payment.refund_unresolved")),
      );

    await expect(pass(HOUR + 60_000)).resolves.toMatchObject({ pending: 1 });
    const raised = await alerts();
    expect(raised).toMatchObject([
      {
        source: "payment_check",
        severity: "warning",
        params: {
          refundId,
          billPaymentId: paymentId,
          workingOrderId: billId,
          amount: "5.00",
          pendingSince: row.createdAt,
        },
      },
    ]);
    await expect(pass(HOUR + 31 * 60_000)).resolves.toMatchObject({ pending: 1 });
    expect(log.mock.calls).toEqual([
      ["error", "tender_refund.recovery_failed", { refundId, errorCode: "unknown" }],
      ["error", "tender_refund.recovery_failed", { refundId, errorCode: "unknown" }],
    ]);
    expect(await alerts()).toHaveLength(1);
    expect(await onlyRefundOf(paymentId)).toMatchObject({ state: "pending" });
  });

  it("leaves a refund under an hour old alone between lookups, even once trading is refused", async () => {
    const { refundId } = await pendingRefund();
    venue.db.run(
      sql`update refunds set state = 'failed', failed_at = ${new Date().toISOString()}
          where state = 'pending' and id <> ${refundId}`,
    );
    const admission = new TradingAdmission();
    admission.admit();
    const pass = (ms: number) =>
      recoverTenderRefunds({
        admission,
        db: venue.db,
        backend: venue.backend,
        clock: clockPlus(ms),
        cfg: venue.cfg,
        refundProviderFor: (name) => venue.pool.get(name),
      });
    await pass(20 * 60_000);
    const lookups = venue.card.lookupCalls.filter((query) => query.refundId === refundId).length;
    const original = venue.backend.assertRecordableAt.bind(venue.backend);
    const closing = vi.spyOn(venue.backend, "assertRecordableAt").mockImplementation((reading) => {
      admission.requireRestart();
      original(reading);
    });
    let refused: Awaited<ReturnType<typeof pass>>;
    try {
      refused = await pass(21 * 60_000);
    } finally {
      closing.mockRestore();
    }

    expect(admission.snapshot()).toEqual({ state: "restart_required" });
    expect(venue.card.lookupCalls.filter((query) => query.refundId === refundId)).toHaveLength(
      lookups,
    );
    expect(refused.pending).toBeGreaterThanOrEqual(1);
  });

  it("lists the pending refunds nothing is driving, with their payment, bill and send", async () => {
    const { billId, paymentId, refundId } = await pendingRefund();
    const tableId = await inTx(venue, async (tx) => {
      const [seat] = await tx
        .select({ tableId: partyTables.tableId })
        .from(partyTables)
        .innerJoin(workingOrders, eq(workingOrders.partyId, partyTables.partyId))
        .where(eq(workingOrders.id, billId));
      const tableId = seat!.tableId;
      await tx.update(diningTables).set({ label: "Terrace 8" }).where(eq(diningTables.id, tableId));
      await tx
        .update(workingOrders)
        .set({ label: "Recorded table", billName: "Riley" })
        .where(eq(workingOrders.id, billId));
      return tableId;
    });

    const app = managerApp();
    const list = () => send(app, managerCookie, "GET", "/management-api/payments/bill-refunds");
    const listed = await list();

    expect(listed.status).toBe(200);
    expect(listed.json as unknown as unknown[]).toContainEqual(
      expect.objectContaining({
        refundId,
        billPaymentId: paymentId,
        workingOrderId: billId,
        label: "Terrace 8 · Riley",
        provider: "fake",
        appliedAmount: "5.00",
        tipAmount: "0.00",
        sendCount: 1,
      }),
    );

    await inTx(venue, (tx) =>
      tx
        .update(partyTables)
        .set({ leftAt: new Date().toISOString() })
        .where(eq(partyTables.tableId, tableId)),
    );
    const afterLeaving = await list();
    expect(afterLeaving.status).toBe(200);
    expect(afterLeaving.json as unknown as unknown[]).toContainEqual(
      expect.objectContaining({ refundId, label: "Recorded table · Riley" }),
    );
  });
});

describe("the single-payment routes on a bill whose only card payment was refunded in full (design §7)", () => {
  it("refuses a fresh basket payment and links the refunded card when payment completes the bill", async () => {
    const billId = await bill("Octopus", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    const back = await refund(billId, card.id, { applied: "20.00" });
    expect(back.answer.json).toMatchObject({ refund: { state: "completed" } });

    const sold = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        dining: "eat_in",
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "30.00",
        basket: { lines: [] },
      },
    );
    expect(sold.status).toBe(409);
    expect(sold.json).toMatchObject({
      code: "bill.payments_received",
      params: { workingOrderId: billId },
    });
    expect(fiscalRecordCount(venue, billId)).toBe(0);

    const rest = await pay(billId, "cash", "30.00");
    expect(rest.answer.json).toMatchObject({ invoice: { total: "30.00" } });
    const linked = venue.db.all<{ state: string; linked: number }>(
      sql`select p.state, p.sale_id = s.id as linked from payments p
          join sales s on s.working_order_id = p.working_order_id
          where p.bill_payment_id = ${card.id}`,
    );
    expect(linked).toEqual([{ state: "refunded", linked: 1 }]);
  });

  it("refuses placing the bill", async () => {
    const billId = await bill("Octopus", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    await refund(billId, card.id, { applied: "20.00" });

    const placed = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/place`,
    );

    expect(placed.status).toBe(409);
    expect(placed.json).toMatchObject({ code: "bill.payments_received" });
    expect(await statusOf(venue, billId)).toBe("open");
  });

  it("links a fully refunded card to the invoice when cash pays the placed order", async () => {
    const id = randomUUID();
    const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
    await parkOrder(deps, venue.cfg, {
      id,
      lines: [{ menuItemId: venue.offerFor("Octopus"), quantity: "1" }],
      zoneId: venue.zoneId,
      operatorId: venue.operatorId,
    });
    await placeOrder(
      { ...deps, admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );

    const card = await pay(id, "card", "5.00");
    expect(card.answer.status, JSON.stringify(card.answer)).toBe(200);
    const back = await refund(id, card.id, { applied: "5.00" });
    expect(back.answer.json).toMatchObject({ refund: { state: "completed" } });
    expect(await statusOf(venue, id)).toBe("placed");
    expect(fiscalRecordCount(venue, id)).toBe(0);

    const rest = await pay(id, "cash", "20.00");
    expect(rest.answer.status, JSON.stringify(rest.answer)).toBe(200);
    expect(rest.answer.json).toMatchObject({ invoice: { total: "20.00" } });
    const linked = venue.db.all<{ state: string; linked: number }>(
      sql`select p.state, p.sale_id = s.id as linked from payments p
          join sales s on s.working_order_id = p.working_order_id
          where p.bill_payment_id = ${card.id}`,
    );
    expect(linked).toEqual([{ state: "refunded", linked: 1 }]);
    expect(fiscalRecordCount(venue, id)).toBe(1);
    expect(await statusOf(venue, id)).toBe("settled");
  });
});

describe("the provider a card refund goes back through", () => {
  it("is the practice simulator by its name, else the pooled provider, else none", async () => {
    const simulator = { provider: "simulator" } as PaymentProvider;
    const both = refundProvidersOf({ simulator, pool: venue.pool });
    const poolOnly = refundProvidersOf({ pool: venue.pool });
    const neither = refundProvidersOf({});

    expect(await both("simulator")).toBe(simulator);
    expect(await both("fake")).toBe(venue.card);
    expect(await both("manual")).toBeUndefined();
    expect(await poolOnly("simulator")).toBeUndefined();
    expect(await neither("fake")).toBeUndefined();
  });

  it("is none for a provider no contribution declares, and any other failure to build one surfaces", async () => {
    const failing = (error: unknown) =>
      refundProvidersOf({
        pool: { get: () => Promise.reject(error), evict: () => {} },
      });
    const broken = new Error("credential unreadable");

    expect(
      await failing(new AppError("payment.provider_unknown", { providerId: "redsys" }))("redsys"),
    ).toBeUndefined();
    await expect(failing(broken)("sumup")).rejects.toBe(broken);
  });
});

describe("a refund the provider here cannot answer for", () => {
  const resume = (refundId: string, refundProviderFor?: RefundProviderFor) =>
    resumeBillCardRefund(
      {
        db: venue.db,
        backend: venue.backend,
        admission: testTradingAdmission(),
        cfg: venue.cfg,
        clock: systemClock(),
        ...(refundProviderFor === undefined ? {} : { refundProviderFor }),
      },
      refundId,
      "manager",
      "stored",
    );

  /** The test provider with only the parts named, so a missing method is missing. */
  function partial(parts: Partial<PaymentProvider>): RefundProviderFor {
    const provider = {
      provider: "fake",
      refundResendWindowMs: venue.card.refundResendWindowMs,
      ...parts,
    } as PaymentProvider;
    return () => Promise.resolve(provider);
  }

  it("answers an unknown refund as not found", async () => {
    const unknown = randomUUID();
    await expect(resume(unknown)).rejects.toMatchObject({
      code: "bill.refund_not_found",
      params: { refundId: unknown },
    });
  });

  it("does nothing to a cash refund, which has no provider to ask", async () => {
    const billId = await bill("Octopus", "Croquettes");
    const { id: paymentId } = await pay(billId, "cash", "20.00");
    expect((await refund(billId, paymentId, { applied: "5.00" })).answer.status).toBe(200);
    const { id: refundId } = await onlyRefundOf(paymentId);

    const resumed = await resume(refundId, (name) => venue.pool.get(name));

    expect(resumed).toMatchObject({ claimed: false, refund: { id: refundId, state: "completed" } });
  });

  const providers: [string, () => RefundProviderFor | undefined][] = [
    ["no provider is served here", () => undefined],
    ["the provider cannot look refunds up", () => partial({ sendRefund: () => Promise.reject() })],
    [
      "the provider's lookup fails",
      () =>
        partial({
          sendRefund: () => Promise.reject(),
          lookupRefund: () => Promise.reject(new Error("unreachable")),
        }),
    ],
  ];
  it.each(providers)(
    "keeps a sent refund pending and sends nothing when %s",
    async (_name, providerFor) => {
      const { billId, paymentId, refundId } = await pendingRefund();
      const sends = callsFor(refundId).length;

      const resumed = await resume(refundId, providerFor());

      expect(resumed).toMatchObject({
        claimed: true,
        lookup: { kind: "unreachable" },
        resent: false,
        refund: { state: "pending", sendCount: 1 },
      });
      expect(callsFor(refundId)).toHaveLength(sends);
      expect(await onlyRefundOf(paymentId)).toMatchObject({ state: "pending", sendCount: 1 });
      expect((await pay(billId, "cash", "1.00")).answer.json.code).toBe("bill.refund_in_progress");
    },
  );

  it("records the loop's failure to reach a provider against the refund, and carries on", async () => {
    const { paymentId, refundId } = await pendingRefund();

    const log = vi.fn();
    await expect(
      recoverTenderRefunds({
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: systemClock(),
        cfg: venue.cfg,
        refundProviderFor: () => Promise.reject(new Error("pool down")),
        log,
      }),
    ).resolves.toMatchObject({ nextDueAt: expect.any(Date) });
    expect(log).toHaveBeenCalledWith("error", "tender_refund.recovery_failed", {
      refundId,
      errorCode: "unknown",
    });

    expect(await onlyRefundOf(paymentId)).toMatchObject({
      id: refundId,
      state: "pending",
      sendCount: 1,
    });
    await runLoop(clockPlus(60_000));
  });

  it("leaves a refund that never left pending when a retry finds no way to send it", async () => {
    const billId = await bill("Octopus", "Croquettes", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    const [stranded] = await inTx(venue, (tx) =>
      tx
        .insert(refunds)
        .values({
          billPaymentId: card.id,
          ...billRefundFields(tx, venue.cfg.nodeId, card.id),
          submissionId: randomUUID(),
          fingerprint: "stranded",
          appliedAmount: 500,
          reason: "stranded",
          authorizedBy: venue.adminId,
          requestedBy: venue.operatorId,
          source: "device",
          deviceId: venue.deviceId,
          state: "pending",
        })
        .returning(),
    );

    const resumed = await resumeBillCardRefund(
      {
        db: venue.db,
        backend: venue.backend,
        admission: testTradingAdmission(),
        cfg: venue.cfg,
        clock: systemClock(),
        refundProviderFor: partial({}),
      },
      stranded!.id,
      "retry",
      venue.cfg.origin,
    );

    expect(resumed).toMatchObject({
      claimed: true,
      lookup: null,
      resent: false,
      refund: { state: "pending", sendCount: 0, sentAt: null },
    });
    expect(await onlyRefundOf(card.id)).toMatchObject({ state: "pending", sendCount: 0 });
  });
});

describe("a paid bill", () => {
  it("refunds its card payment to the card through the tender it became, writing no refund row on the payment", async () => {
    const billId = await bill("Octopus");
    const card = await pay(billId, "card", "20.00");
    expect(card.answer.status).toBe(200);

    const { answer } = await refund(billId, card.id, { applied: "10.00" });

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      refund: { paymentId: card.id, state: "completed", appliedAmount: "10.00" },
      balance: { status: "settled", outstanding: "10.00" },
    });
    expect(await refundRowsOf(card.id)).toEqual([]);
    expect(
      venue.db.all(sql`select r.applied_amount as applied from refunds r
        join tenders t on t.id = r.tender_id where t.bill_payment_id = ${card.id}`),
    ).toEqual([{ applied: 1000 }]);
  });
});

describe("design §8 test 23: the invoice waits for the refund", () => {
  it("refuses the reduction that would issue it while the refund is pending, then issues one invoice once it completes", async () => {
    const billId = await bill("Red wine bottle", "Octopus", "Croquettes");
    const card = await pay(billId, "card", "30.00");
    await pay(billId, "cash", "20.00");
    venue.card.scriptNextRefund({ made: "completed", answer: LOST });
    await refund(billId, card.id, { applied: "10.00" });

    const reduction = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 3);

    expect(reduction.status).toBe(409);
    expect(reduction.json).toEqual({
      code: "bill.refund_in_progress",
      params: { workingOrderId: billId },
    });
    expect(fiscalRecordCount(venue, billId)).toBe(0);

    await runLoop();
    const balance = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/working-orders/${billId}/payments`,
    );
    expect(balance.json).toMatchObject({ total: "60.00", received: "40.00", outstanding: "20.00" });
    const jobsBefore = new Set((await documentJobs()).map((job) => job.id));
    const last = await pay(billId, "cash", "20.00");

    expect(last.answer.status).toBe(200);
    expect(last.answer.json).toMatchObject({ invoice: { total: "60.00" } });
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    const tenders = await tendersOfBill(venue, billId);
    expect(tenders.map((t) => [t.method, t.amount]).sort()).toEqual(
      [
        ["card", 2000],
        ["cash", 2000],
        ["cash", 2000],
      ].sort(),
    );
    await printSaleReceipt({ db: venue.db, backend: venue.backend }, venue.cfg, billId, "original");
    const tickets = (await documentJobs())
      .filter((job) => !jobsBefore.has(job.id))
      .map((job) => printedLines(job.payload).map((line) => line.trim().replace(/\s+/g, " ")))
      .filter((printed) => printed.some((line) => line.startsWith("TOTAL")));
    expect(tickets).toHaveLength(1);
    const printed = tickets[0]!;
    const start = printed.findIndex((line) => line.startsWith("TOTAL"));
    expect(withoutRules(printed.slice(start))).toEqual([
      "TOTAL 60,00 €",
      "Tipo Base IVA Total",
      "10 % 54,54 5,46 60,00",
      "Tarjeta 30,00 €",
      "Devolución -10,00 €",
      "Efectivo 20,00 €",
      "Efectivo 20,00 €",
    ]);
  });

  it("does not issue the invoice of a bill a pending refund would leave short, whoever asks", async () => {
    const billId = await bill("Octopus", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    venue.card.scriptNextRefund({ made: false, answer: LOST });
    await refund(billId, card.id, { applied: "10.00" });
    // A write that bypasses every writer's lock: only issuance's own check is left to hold.
    venue.db.run(
      sql`delete from working_order_lines where working_order_id = ${billId} and line_no = 2`,
    );
    const { issueIfFullyPaid } = await import("./bill-payment-settlement.js");

    const issued = await inTx(venue, (tx) =>
      issueIfFullyPaid(
        tx,
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
        },
        venue.cfg,
        billId,
      ),
    );

    expect(issued).toBeNull();
    expect(fiscalRecordCount(venue, billId)).toBe(0);
  });
});

describe("manual confirmation on a connected card", () => {
  it("still asks the connected reader's provider when manual confirmation is supplied", async () => {
    const billId = await bill("Octopus", "Croquettes");
    const card = await pay(billId, "card", "20.00");
    const submissionId = randomUUID();

    const { answer } = await refund(billId, card.id, {
      applied: "5.00",
      manualConfirmed: true,
      submissionId,
    });

    expect(answer.status).toBe(200);
    const retry = await refund(billId, card.id, { applied: "5.00", submissionId });
    expect(retry.answer.status).toBe(200);
    const row = await onlyRefundOf(card.id);
    expect(row).toMatchObject({ state: "completed", sendCount: 1 });
    expect(callsFor(row.id)).toHaveLength(1);
    expect(await providerRefundsOf(card.id)).toEqual([
      { amount: 500, providerRefundRef: row.providerRefundRef },
    ]);
  });
});

describe("the refund attestation checks the manager's PIN before the write lock is taken", () => {
  const NOTE = "The SumUp dashboard shows refund 11233372107 as REFUNDED";

  afterEach(async () => {
    await watchedOrder();
  });

  const anotherWriter = () => withTransaction(venue.db, (tx) => tx.execute(sql`select 1`));
  const attest = (refundId: string, pin: string) =>
    send(
      managerApp(),
      managerCookie,
      "POST",
      `/management-api/payments/bill-refunds/${refundId}/attest`,
      {
        outcome: "failed",
        note: NOTE,
        pin,
      },
    );
  const setAdminPin = (pin: string) =>
    withTransaction(venue.db, (tx) =>
      tx
        .update(persons)
        .set(withFoldedPersonChanges({ pinHash: hashPin(pin) }))
        .where(eq(persons.id, venue.adminId)),
    );

  it("records the outcome while another writer commits during the PIN check", async () => {
    const { paymentId, refundId } = await pendingRefund();
    watchDerivationsAndLock(venue.db, "1234", anotherWriter, anotherWriter, anotherWriter);

    const attested = await attest(refundId, "1234");

    expect(attested.status).toBe(200);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    expect(await onlyRefundOf(paymentId)).toMatchObject({
      state: "failed",
      attestedBy: venue.adminId,
    });
  });

  it("refuses the outcome when the manager's PIN changes while its key is being derived", async () => {
    const { paymentId, refundId } = await pendingRefund();
    watchDerivationsAndLock(venue.db, "1234", () => setAdminPin("4321"));

    try {
      const attested = await attest(refundId, "1234");

      // The row changed after the early check, so the transaction derives the key again.
      expect(await watchedOrder()).toEqual([
        "writer",
        "derived",
        "derived under the request's lock",
      ]);
      expect(attested.status).toBe(401);
      expect(attested.json).toEqual({ code: "pin.invalid", params: {} });
      expect(await onlyRefundOf(paymentId)).toMatchObject({ state: "pending", attestedBy: null });
    } finally {
      await setAdminPin("1234");
    }
  });
});

const send = observedOrderSender(() => venue.db, rawSend);

describe("a stuck refund's outcome is a Give cash refunds decision", () => {
  const NOTE = "The SumUp dashboard shows the refund as REFUNDED";
  const holding = (permissions: string[]) =>
    sessionHolding(venue.db, permissions, { pinHash: fixturePinHash("4321") });

  it("refuses a person holding Manage devices and printers without Give cash refunds, and still lists the refund for them", async () => {
    const { paymentId, refundId } = await pendingRefund();
    const { cookie } = await holding(["hardware.manage"]);
    const before = await onlyRefundOf(paymentId);

    const resolved = await send(
      managerApp(clockPlus(HOUR)),
      cookie,
      "POST",
      `/management-api/payments/bill-refunds/${refundId}/resolve`,
    );
    const attested = await send(
      managerApp(),
      cookie,
      "POST",
      `/management-api/payments/bill-refunds/${refundId}/attest`,
      { outcome: "completed", note: NOTE, pin: "4321" },
    );
    const listed = await send(managerApp(), cookie, "GET", "/management-api/payments/bill-refunds");

    const refused = { code: "authorization.not_permitted", params: { permission: "sale.refund" } };
    expect(resolved.status).toBe(403);
    expect(resolved.json).toEqual(refused);
    expect(attested.status).toBe(403);
    expect(attested.json).toEqual(refused);
    expect(await onlyRefundOf(paymentId)).toEqual(before);
    expect(listed.status).toBe(200);
    expect((listed.json as unknown as { refundId: string }[]).map((r) => r.refundId)).toContain(
      refundId,
    );
  });

  it("lets a person holding Give cash refunds but not Manage devices and printers resolve and record one", async () => {
    const resolvedRefund = await pendingRefund();
    const attestedRefund = await pendingRefund();
    const { cookie, personId } = await holding(["sale.refund"]);

    const resolved = await send(
      managerApp(clockPlus(HOUR)),
      cookie,
      "POST",
      `/management-api/payments/bill-refunds/${resolvedRefund.refundId}/resolve`,
    );
    const attested = await send(
      managerApp(),
      cookie,
      "POST",
      `/management-api/payments/bill-refunds/${attestedRefund.refundId}/attest`,
      { outcome: "completed", note: NOTE, pin: "4321" },
    );

    expect(resolved.json).toEqual({ outcome: "completed" });
    expect(attested.json).toEqual({ outcome: "completed" });
    expect(await onlyRefundOf(attestedRefund.paymentId)).toMatchObject({
      state: "completed",
      attestedBy: personId,
      attestationNote: NOTE,
    });
  });

  it("lists the stuck refunds to a person holding Give cash refunds alone, but not the stuck payments", async () => {
    const { refundId } = await pendingRefund();
    const { cookie } = await holding(["sale.refund"]);
    const get = (path: string) =>
      send(managerApp(), cookie, "GET", `/management-api/payments/${path}`);

    const bills = await get("bill-refunds");
    const tenders = await get("tender-refunds");
    const abandoned = await get("abandoned-refunds");
    const payments = await get("bill-payments");

    expect(bills.status).toBe(200);
    expect((bills.json as unknown as { refundId: string }[]).map((r) => r.refundId)).toContain(
      refundId,
    );
    expect(tenders.status).toBe(200);
    expect(tenders.json).toEqual([]);
    expect(abandoned.status).toBe(200);
    expect(abandoned.json).toEqual([]);
    expect(payments.status).toBe(403);
    expect(payments.json).toEqual({
      code: "authorization.not_permitted",
      params: { permission: "hardware.manage" },
    });
  });

  it("refuses the stuck refund lists to a person holding neither, naming Manage devices and printers", async () => {
    const { cookie } = await holding(["venue.view"]);
    for (const path of ["bill-refunds", "tender-refunds", "abandoned-refunds"]) {
      const listed = await send(managerApp(), cookie, "GET", `/management-api/payments/${path}`);
      expect(listed.status, path).toBe(403);
      expect(listed.json, path).toEqual({
        code: "authorization.not_permitted",
        params: { permission: "hardware.manage" },
      });
    }
  });

  it.each([[["hardware.manage"]], [["sale.refund"]], [["hardware.manage", "sale.refund"]]])(
    "stamps the session's last-seen time once per stuck refund list read by a person holding %j",
    async (permissions) => {
      const { cookie } = await holding(permissions);
      venue.db.run(sql`create table session_touches (at text)`);
      venue.db.run(
        sql.raw(
          "create trigger count_session_touches after update of last_seen_at on dashboard_sessions " +
            "begin insert into session_touches values (new.last_seen_at); end",
        ),
      );
      try {
        for (const path of ["bill-refunds", "tender-refunds", "abandoned-refunds"]) {
          const listed = await send(
            managerApp(),
            cookie,
            "GET",
            `/management-api/payments/${path}`,
          );
          expect(listed.status, path).toBe(200);
        }
        const touches = await venue.db.execute<{ n: number }>(
          sql`select count(*) as n from session_touches`,
        );
        expect(touches.rows[0]!.n).toBe(3);
      } finally {
        venue.db.run(sql`drop trigger count_session_touches`);
        venue.db.run(sql`drop table session_touches`);
      }
    },
  );
});

it("reserves a kept card tip until retry confirms the payout in Find a bill", async () => {
  const { tabId } = await seatedWith(venue, "Croquettes");
  const card = await pay(tabId, "card", "2.00");
  expect(card.answer.status).toBe(200);
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 1)).status).toBe(200);
  const kept = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${tabId}/overpaid/keep-as-tip`,
    {
      submissionId: randomUUID(),
      overpaid: "2.00",
    },
  );
  expect(kept.status).toBe(200);
  expect(await pressClose(venue, venue.cookie, tabId)).toMatchObject({ status: 200 });
  expect(await otherPhonePayments(tabId)).toEqual([]);
  const filter = parseTransactionsQuery(new URLSearchParams({ preset: "any", type: "overpaid" }));
  const history = async () =>
    (await inTx(venue, (tx) => readFindTransactions(tx, filter))).rows.find(
      (row) => row.workingOrderId === tabId,
    )?.keptTips;
  const ask = { applied: "0.00", tip: "2.00", withoutPin: true };
  const tooMuch = await refund(tabId, card.id, { ...ask, tip: "2.01" });
  expect(tooMuch.answer.json).toMatchObject({
    code: "bill.refund_exceeds_payment",
    params: { tip: "2.00" },
  });
  expect(await refundRowsOf(card.id)).toEqual([]);
  venue.card.scriptNextRefund({ made: "completed", answer: "throw" });
  const first = await refund(tabId, card.id, ask);
  expect(first.answer.json).toMatchObject({ refund: { state: "pending" } });
  expect
    .soft(await history())
    .toMatchObject([{ paymentId: card.id, refundable: "0.00", pending: "2.00", refunds: [] }]);
  expect(
    (await inTx(venue, (tx) => readFindTransactions(tx, { ...filter, q: "€0.00" }))).rows.map(
      (row) => row.workingOrderId,
    ),
  ).toContain(tabId);
  const retry = await first.again();
  expect(retry.answer.json).toMatchObject({ refund: { state: "completed" } });
  expect(await history()).toMatchObject([
    { refundable: "0.00", pending: "0.00", refunds: [{ method: "card", amount: "2.00" }] },
  ]);
  expect(callsFor((await onlyRefundOf(card.id)).id)).toHaveLength(1);
  expect(fiscalRecordCount(venue, tabId)).toBe(0);
});

it.each(["named", "none", "off"])(
  "pays a split till overpayment once from %s after reassignment",
  async (choice) => {
    const { tabId: billId } = await seatedWith(venue, "Croquettes", "Croquettes");
    const a = await pay(billId, "card", "8.00");
    const b = await pay(billId, "card", "6.00");
    await pay(billId, "card", "5.00");
    expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1)).status).toBe(200);
    const device = eq(devices.id, venue.deviceId);
    const [row] = await venue.db.select().from(devices).where(device);
    const printerId = row!.cashDrawerPrinterId!;
    const submissionId = randomUUID();
    const submit = (drawer: string) =>
      send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${billId}/payments/${a.id}/refunds`,
        {
          submissionId,
          overpaid: true,
          appliedAmount: "9.00",
          tipAmount: "0.00",
          reason: REASON,
          drawer,
          split: true,
          cashInstead: true,
          override: { personId: venue.adminId, pin: "1234" },
        },
      );
    const selected = choice === "none" ? choice : printerId;
    const opens = await venue.db.$count(drawerOpens);
    const jobs = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
    const before = await jobs();
    expect(await submit(selected)).toMatchObject({ json: { code: "drawer.assignment_changed" } });
    await venue.db.update(devices).set({ cashDrawerPrinterId: null }).where(device);
    try {
      if (choice === "off")
        await venue.db.update(printers).set({ active: false }).where(eq(printers.id, printerId));
      expect(await submit(randomUUID())).toMatchObject({
        json: { code: "drawer.assignment_changed" },
      });
      expect(await submit(selected)).toMatchObject({
        status: 200,
        json: { balance: { overpaid: "0.00" } },
      });
    } finally {
      if (choice === "off")
        await venue.db.update(printers).set({ active: true }).where(eq(printers.id, printerId));
      await venue.db.update(devices).set({ cashDrawerPrinterId: printerId }).where(device);
    }
    expect(await submit(selected)).toMatchObject({ status: 200, json: { replayed: true } });
    await withoutDrawerRight(venue, row!.deviceProfileId!, async () => {
      expect(await submit(selected)).toMatchObject({ status: 200, json: { replayed: true } });
    });
    expect(await submit(choice === "none" ? printerId : "none")).toMatchObject({
      json: { code: "submission.id_reused" },
    });
    for (const [payment, amount] of [
      [a, -800],
      [b, -100],
    ] as const) {
      const paid = await onlyRefundOf(payment.id);
      expect(paid).toMatchObject({ method: "cash", deviceId: venue.deviceId });
      expect(
        await venue.db.select().from(drawerEntries).where(eq(drawerEntries.refundId, paid.id)),
      ).toMatchObject(choice === "none" ? [] : [{ printerId, amount }]);
      expect(providerRefundsOf(payment.id)).toEqual([]);
    }
    expect(await venue.db.$count(drawerOpens)).toBe(opens + Number(choice !== "none"));
    expect(await jobs()).toBe(before + Number(choice !== "none"));
  },
);

it("requires a source for an unassigned till's cash payment refund", async () => {
  const billId = await bill("Octopus");
  const cash = await pay(billId, "cash", "10.00");
  const device = eq(devices.id, venue.deviceId);
  const [row] = await venue.db.select().from(devices).where(device);
  await venue.db.update(devices).set({ cashDrawerPrinterId: null }).where(device);
  try {
    const { answer } = await refund(billId, cash.id, { applied: "5.00" });
    expect(answer).toMatchObject({ json: { code: "drawer.assignment_changed" } });
    expect(await refundRowsOf(cash.id)).toEqual([]);
  } finally {
    await venue.db
      .update(devices)
      .set({ cashDrawerPrinterId: row!.cashDrawerPrinterId })
      .where(device);
  }
});

it("returns a mixed kept tip from a chosen till drawer, leaving the waiter's float intact", async () => {
  const device = eq(devices.id, venue.deviceId);
  const [row] = await venue.db.select().from(devices).where(device);
  const printerId = row!.cashDrawerPrinterId!;
  const float = "/api/waiter-float";
  const till = (url: string, body: object) => send(venue.app, venue.cookie, "POST", url, body);
  const taken = await till(float + "/take", {
    printerId,
    submissionId: randomUUID(),
    floatId: null,
    amount: "20.00",
  });
  expect(taken.status).toBe(200);
  const floatId = taken.json.floatId;
  onTestFinished(async () => {
    await venue.db.update(devices).set({ cashDrawerPrinterId: printerId }).where(device);
    expect(
      (await till(float + "/start", { printerId, floatId, submissionId: randomUUID() })).status,
    ).toBe(200);
    expect((await till(float + "/count", { printerId, floatId, counted: "28.00" })).status).toBe(
      200,
    );
    expect((await till(float + "/finish", { printerId, floatId })).status).toBe(200);
  });
  const { tabId: id } = await seatedWith(venue, "Croquettes", "Croquettes");
  const cash = await pay(id, "cash", "8.00");
  await pay(id, "card", "6.00");
  await pay(id, "card", "5.00");
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, id, 1)).status).toBe(200);
  const billUrl = `/api/working-orders/${id}`;
  expect(
    (
      await till(billUrl + "/overpaid/keep-as-tip", {
        submissionId: randomUUID(),
        overpaid: "9.00",
      })
    ).status,
  ).toBe(200);
  await venue.db.update(devices).set({ cashDrawerPrinterId: null }).where(device);
  const submissionId = randomUUID();
  const submit = (drawer: string) =>
    till(billUrl + `/payments/${cash.id}/refunds`, {
      submissionId,
      appliedAmount: "0.00",
      tipAmount: "9.00",
      keptTip: true,
      reason: "Tip",
      drawer,
      split: true,
      override: { personId: venue.adminId, pin: "1234" },
    });
  const before = await venue.db.$count(refunds);
  const opens = await venue.db.$count(drawerOpens);
  expect(await submit("none")).toMatchObject({
    status: 409,
    json: { code: "waiter_float.refund_at_till" },
  });
  expect(await venue.db.$count(refunds)).toBe(before);
  for (const replayed of [false, true])
    expect(await submit(printerId)).toMatchObject({
      status: 200,
      json: { replayed, balance: { tips: "0.00" } },
    });
  expect(await venue.db.$count(refunds)).toBe(before + 2);
  expect(await venue.db.$count(drawerOpens)).toBe(opens + 1);
  expect(await send(venue.app, venue.cookie, "GET", float)).toMatchObject({
    json: { float: { floatId, expected: "28.00", guestCash: "8.00" } },
  });
});

it("checks the supervisor PIN before locking a cash-first split with a card share", async () => {
  const { tabId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const cash = await pay(tabId, "cash", "8.00");
  const card = await pay(tabId, "card", "6.00");
  await pay(tabId, "card", "5.00");
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 1)).status).toBe(200);
  const cookie = await tillCookieHolding(["payment.take"], "8642");
  const device = eq(devices.id, venue.deviceId);
  const [row] = await venue.db.select().from(devices).where(device);
  await venue.db.update(devices).set({ cashDrawerPrinterId: null }).where(device);
  try {
    watchDerivationsAndLock(venue.db, "1234");
    onTestFinished(async () => void (await watchedOrder()));
    const answer = await send(
      venue.app,
      cookie,
      "POST",
      `/api/working-orders/${tabId}/payments/${cash.id}/refunds`,
      {
        submissionId: randomUUID(),
        overpaid: true,
        appliedAmount: "9.00",
        tipAmount: "0.00",
        reason: REASON,
        drawer: "none",
        split: true,
        override: { personId: venue.adminId, pin: "1234" },
      },
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect((await onlyRefundOf(card.id)).authorizedBy).toBe(venue.adminId);
    expect(watchedDerivationCount()).toBe(1);
    expect(await watchedOrder()).toEqual([]);
  } finally {
    await venue.db
      .update(devices)
      .set({ cashDrawerPrinterId: row!.cashDrawerPrinterId })
      .where(device);
  }
});
