import { randomUUID } from "node:crypto";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { sql, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { openVenueDatabase, readVenueClock, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { findPaymentByBillPayment, recordRefund } from "@waitron/payments";
import { computeTopSellers, computeVatReturn } from "@waitron/reporting";
import { liftPaymentGuard } from "@waitron/payments/src/testing/lift-payment-guard.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { decimal } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { completeBillPayment } from "./bill-payment-settlement.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { closeOfDayJob, type CloseOfDayJobDeps } from "./close-of-day.js";
import { mountReportApi } from "./report-api.js";
import { seatedWithOneHeld } from "./testing/added-dish.js";
import {
  provisionBillVenue,
  seatedWith,
  send,
  takeCashContribution,
  takeContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import {
  capturedPending,
  clockAtIso,
  closeBillOnNextDay,
  filedFor,
  managementPayments,
} from "./testing/later-sale-date-fixture.js";
import { sentCounterOrder } from "./testing/exactly-paid-fixture.js";
import { createTable } from "./testing/live-table.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import {
  billRevisionOf,
  printBill,
  reopenInPlace,
  serve,
  split,
} from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
afterEach(() => vi.useRealTimers());

const DAY = "2026-12-31";
const NEXT = "2027-01-01";
const EVENING = "2026-12-31T19:00:00.000Z";
const CARD = "2026-12-31T21:00:00.000Z";
const NOON = "2027-01-01T11:00:00.000Z";

/** What the €40.00 bill of 31 December files when its card is confirmed on 1 January. */
const FILED = {
  record: { operationDate: DAY, issueDate: NEXT },
  rates: [1000, 1000, 1000],
};

interface DayPage {
  vat: { grossTotal: string };
  cash: { tenderTotal: string };
  closureSummary: { received: string; billsClosed: { count: number; total: string } };
  outsidePayments: unknown[];
  overpaid?: unknown;
}

async function report(venue: BillVenue, businessDay: string) {
  const now = new Date();
  vi.setSystemTime(new Date(NOON));
  const { token } = await withTransaction(venue.db, (tx) =>
    startManagementSession(tx, { method: "password", personId: venue.adminId }),
  );
  const app = new Hono();
  mountReportApi(
    app,
    { db: venue.db, cfg: { nodeId: venue.cfg.nodeId }, venueLocale: "en-GB" as never },
    () => {},
  );
  const get = async (query: string) => {
    const r = await app.request(`/management-api/reports/daily-close?businessDay=${query}`, {
      headers: { cookie: `${MANAGEMENT_COOKIE}=${token}` },
    });
    expect(r.status).toBe(200);
    return r;
  };
  const page = (await (await get(businessDay)).json()) as DayPage;
  // The to-do list of overpaid bills is live, so it is not part of the report.
  delete page.overpaid;
  const text = await (await get(`${businessDay}&download=true`)).text();
  const vat = await withTransaction(venue.db, (tx) =>
    computeVatReturn(tx, { year: 2026, period: { kind: "quarter", quarter: 4 } as never }),
  );
  vi.setSystemTime(now);
  return { page, text, vat };
}

const portions = (venue: BillVenue, day: string) =>
  withTransaction(venue.db, async (tx) => {
    const range = { fromBusinessDay: day, toBusinessDay: day, limit: 9 };
    const sold = await computeTopSellers(tx, { ...(await readVenueClock(tx)), ...range });
    return Object.fromEntries(sold.map(({ name, quantity }) => [name, Number(quantity)]));
  });

async function start(seat: typeof seatedWith = seatedWith) {
  vi.setSystemTime(new Date(EVENING));
  const venue = await provisionBillVenue(suite.db);
  venue.db
    .run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
    where name = 'Counter till'`);
  const { tabId: bill } = await seat(venue, "Octopus", "Croquettes", "Croquettes");
  return { venue, bill, app: venue.appAt(clockAtIso(NOON)) };
}
async function boxConfirms(venue: BillVenue, at: string, received = 1) {
  const done = await settlePendingBillPayments({
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: clockAtIso(at),
    cfg: venue.cfg,
  });
  expect(done).toMatchObject({ errors: [], received });
}
const counterOrder: typeof seatedWith = async (venue, ...names) => {
  const counter = { zone: "counter", orderStart: "counter" } as const;
  const { zoneId } = await withTransaction(venue.db, (tx) => offerProducts(tx, counter));
  return { tabId: await sentCounterOrder(venue, zoneId, names) } as never;
};
const approver = (v: BillVenue) => ({ personId: v.adminId, pin: "1234" });
const listed = async (venue: BillVenue, bill: string) =>
  (await withTransaction(venue.db, (tx) => readBillBalance(tx, bill, { now: null }))).payments.map(
    (p) => [p.method, p.receivedAt],
  );

it("a bill reopened the next day, changed and closed again", async () => {
  const { venue, bill, app } = await start();
  await takeCashContribution(venue, bill, "40.00");
  const before = await report(venue, DAY);
  expect(before.page.closureSummary.billsClosed).toEqual({ count: 1, total: "40.00" });
  const opened = await reopenInPlace(venue, bill, { app, approver: approver(venue) });
  expect(opened.status, JSON.stringify(opened.json)).toBe(200);
  expect.soft(await report(venue, DAY), "while open").toEqual(before);
  expect((await report(venue, NEXT)).page.closureSummary.billsClosed.count).toBe(0);
  expect((await cancelItemHttp(venue.db, app, venue.cookie, bill, 2)).status).toBe(200);
  const closed = await send(
    app,
    venue.cookie,
    "POST",
    `/api/working-orders/${bill}/close-reopened`,
    {
      how: "print",
      expectedRevision: await billRevisionOf(venue, bill),
    },
  );
  expect(closed.status, JSON.stringify(closed.json)).toBe(200);
  expect.soft(await report(venue, DAY), "closed again").toEqual(before);
  const next = await report(venue, NEXT);
  expect(next.page.vat.grossTotal).toBe("-10.00");
  expect(next.page.closureSummary.billsClosed.count).toBe(0);
});

it.each(["attest", "resolve", "loop"])(
  "a card payment of 31 December confirmed the next day (%s)",
  async (how) => {
    const { venue, bill } = await start();
    const { billPaymentId } = await capturedPending(venue, bill, 4000, { bill: CARD, card: CARD });
    const before = await report(venue, DAY);
    if (how === "loop") {
      await boxConfirms(venue, NOON);
    } else {
      const post = await managementPayments(venue, NOON);
      const done = await post(`/management-api/payments/bill-payments/${billPaymentId}/${how}`, {
        outcome: "received",
        note: "Seen at the provider",
        pin: "1234",
      });
      expect(done.status, JSON.stringify(done.json)).toBe(200);
    }
    expect.soft(await report(venue, DAY), "31 December").toEqual(before);
    const next = await report(venue, NEXT);
    expect.soft(next.page.closureSummary).toEqual({
      billsClosed: { count: 1, total: "40.00" },
      deferredPayments: "0.00",
      received: "40.00",
    });
    expect.soft(next.page.vat.grossTotal).toBe("40.00");
    expect.soft(await listed(venue, bill)).toEqual([["card", CARD]]);
    expect(await filedFor(venue, bill)).toMatchObject(FILED);
  },
);

it("a card payment the provider check found only the next day shows its own time on the bill", async () => {
  const { venue, bill } = await start();
  await capturedPending(venue, bill, 4000, {
    bill: CARD,
    card: CARD,
    settled: NOON,
    resolved: true,
  });
  const before = await report(venue, DAY);
  await boxConfirms(venue, NOON);
  expect(await report(venue, DAY)).toEqual(before);
  expect(await listed(venue, bill)).toEqual([["card", CARD]]);
});

async function payOutside(venue: BillVenue, bill: string, amount: string) {
  const paid = await send(venue.app, venue.cookie, "POST", `/api/working-orders/${bill}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "card",
    entry: "manual",
    applied: amount,
    tip: "0.00",
  });
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  return (paid.json.payment as { id: string }).id;
}

it("a separate terminal's payment on a bill paid off the next day names no invoice that day", async () => {
  const { venue, bill, app } = await start();
  await payOutside(venue, bill, "10.00");
  const before = (await report(venue, DAY)).page.outsidePayments;
  expect(before).toMatchObject([{ saleId: null, invoiceNumber: null }]);
  vi.setSystemTime(new Date(NOON));
  await takeCashContribution({ ...venue, app }, bill, "30.00");
  expect((await filedFor(venue, bill)).record.issueDate).toBe(NEXT);
  expect((await report(venue, DAY)).page.outsidePayments).toEqual(before);
});

it("a separate terminal's payment names the invoice the day close files after its day", async () => {
  const { venue, bill } = await start();
  await payOutside(venue, bill, "10.00");
  const { outcome } = await closeBillOnNextDay(venue, bill);
  const { saleId } = outcome as { saleId: string };
  const day = await report(venue, DAY);
  expect(day.page.vat.grossTotal).toBe("40.00");
  expect(day.page.outsidePayments).toMatchObject([{ saleId, invoiceNumber: "A/1" }]);
});

it.each([
  ["whole", "40.00"],
  ["part", "10.00"],
])("a payment on a separate card terminal given back the next day: %s", async (_name, amount) => {
  const { venue, bill, app } = await start();
  const payment = await payOutside(venue, bill, "40.00");
  const before = await report(venue, DAY);
  expect(before.page.outsidePayments).toMatchObject([{ state: "captured", refunded: "0.00" }]);
  const back = await send(
    app,
    venue.cookie,
    "POST",
    `/api/working-orders/${bill}/payments/${payment}/refunds`,
    {
      submissionId: randomUUID(),
      appliedAmount: amount,
      tipAmount: "0.00",
      reason: "Cold",
      manualConfirmed: true,
      override: approver(venue),
    },
  );
  expect.soft(back.status).toBe(200);
  const after = await report(venue, DAY);
  expect.soft(after).toEqual(before);
  const next = await report(venue, NEXT);
  expect.soft(next.page.cash.tenderTotal).toBe(`-${amount}`);
});

const figures = ({ page }: Awaited<ReturnType<typeof report>>) => ({
  sales: page.vat.grossTotal,
  received: page.closureSummary.received,
  bills: page.closureSummary.billsClosed.count,
});
const NOTHING = { sales: "0.00", received: "0.00", bills: 0 };
const WHOLE = { sales: "40.00", received: "40.00", bills: 1 };

// The business day ends at 05:00 in Madrid, 04:00 UTC in winter.
it.each([
  ["04:50, 05:10", "03:50:00", "04:10:00", NEXT],
  ["04:59:50, 05:00:10", "03:59:50", "04:00:10", NEXT],
  ["04:59:50, 04:59:58", "03:59:50", "03:59:58", DAY],
])("a card charged and confirmed around the day's end: %s", async (_name, charged, at, day) => {
  const { venue, bill } = await start();
  const card = `2027-01-01T${charged}.000Z`;
  await capturedPending(venue, bill, 4000, { bill: card, card });
  await boxConfirms(venue, `2027-01-01T${at}.000Z`);
  expect.soft(figures(await report(venue, DAY))).toEqual(day === DAY ? WHOLE : NOTHING);
  expect.soft(figures(await report(venue, NEXT))).toEqual(day === NEXT ? WHOLE : NOTHING);
  expect(await listed(venue, bill)).toEqual([["card", card]]);
  expect(await filedFor(venue, bill)).toMatchObject({
    ...FILED,
    record: { operationDate: null, issueDate: NEXT },
  });
});

it("two late cards that settle the bill together both count on the day they are confirmed", async () => {
  const { venue, bill } = await start();
  for (const cents of [1000, 3000])
    await capturedPending(venue, bill, cents, { bill: CARD, card: CARD });
  const before = await report(venue, DAY);
  await boxConfirms(venue, NOON, 2);
  expect.soft(await report(venue, DAY)).toEqual(before);
  expect.soft(figures(await report(venue, NEXT))).toEqual(WHOLE);
  expect(await filedFor(venue, bill)).toMatchObject(FILED);
});

it.each([
  ["€10.00 at 04:50", [1000], "2027-01-01T03:50:00.000Z", "2027-01-01T04:10:00.000Z", 0],
  ["€45.00 at 04:50", [4500], "2027-01-01T03:50:00.000Z", "2027-01-01T04:10:00.000Z", 1],
  ["€10.00 at 22:00", [1000], CARD, NOON, 0],
  ["€45.00 at 22:00 on a Counter order", [4500], CARD, NOON, 1],
  ["€10.00 and €10.00 at 22:00", [1000, 1000], CARD, NOON, 0],
  ["€10.00 and €35.00 at 22:00", [1000, 3500], CARD, NOON, 1],
  ["€10.00 and €35.00 at 22:00 on a Counter order", [1000, 3500], CARD, NOON, 1],
  ["€40.00 and €5.00 at 22:00", [4000, 500], CARD, NOON, 1],
  ["€40.00 and €5.00 at 22:00 on a Counter order", [4000, 500], CARD, NOON, 1],
])(
  "a late card on a bill the day close then closes stays with that bill's sale: %s",
  async (name, cards, card, confirmed, bills) => {
    const counter = name.endsWith("Counter order");
    const { venue, bill } = await start(counter ? counterOrder : seatedWith);
    for (const cents of cards) await capturedPending(venue, bill, cents, { bill: card, card });
    await boxConfirms(venue, confirmed, cards.length);
    const { outcome } = await closeBillOnNextDay(
      venue,
      bill,
      new Date(Date.parse(confirmed) + 60_000),
    );
    expect(outcome.kind).toBe("issued");
    expect.soft(figures(await report(venue, DAY))).toEqual({
      sales: "40.00",
      received: `${cards.reduce((sum, cents) => sum + cents) / 100}.00`,
      bills,
    });
    expect.soft(figures(await report(venue, NEXT))).toEqual(NOTHING);
    expect(await filedFor(venue, bill)).toMatchObject({
      ...FILED,
      record: { operationDate: null, issueDate: NEXT },
    });
  },
);

const setProviderRow = (venue: BillVenue, paymentId: string, set: SQL) =>
  liftPaymentGuard(venue.db, () =>
    venue.db.run(sql`update payments set ${set} where id = ${paymentId}`),
  );

it("a late card that replaces one with no answer counts on the day it is confirmed", async () => {
  const { venue, bill } = await start();
  const dated = { bill: CARD, card: CARD };
  const replaced = await capturedPending(venue, bill, 4000, dated);
  await setProviderRow(venue, replaced.paymentId, sql`state = 'attempting', settled_at = null`);
  venue.db.run(sql`update bill_payments set reader_choice = 'replace'
    where id = ${replaced.billPaymentId}`);
  await capturedPending(venue, bill, 4000, dated);
  const before = await report(venue, DAY);
  await boxConfirms(venue, NOON);
  expect.soft(await report(venue, DAY)).toEqual(before);
  expect.soft(figures(await report(venue, NEXT))).toEqual(WHOLE);
  expect(await filedFor(venue, bill)).toMatchObject(FILED);
});

it.each([
  ["was charged €25.00", sql`amount = 2500`, 2, "35.00"],
  [
    "was not charged",
    sql`state = 'failed', settled_at = null, resolution_outcome = 'failed',
      resolution_cancelled_at_provider = 0, resolved_at = ${NOON}`,
    1,
    "10.00",
  ],
  [
    "was never asked for",
    sql`bill_payment_id = null, state = 'failed', settled_at = null, resolution_outcome = 'failed',
      resolution_cancelled_at_provider = 0, resolved_at = ${NOON}`,
    1,
    "10.00",
  ],
])(
  "a late €10.00 card stays with the sale the day close files when the €30.00 one %s",
  async (_name, set, confirmed, received) => {
    const { venue, bill } = await start();
    const dated = { bill: CARD, card: CARD };
    await capturedPending(venue, bill, 1000, dated);
    const { paymentId } = await capturedPending(venue, bill, 3000, dated);
    await setProviderRow(venue, paymentId, set);
    await boxConfirms(venue, NOON, confirmed);
    const { outcome } = await closeBillOnNextDay(venue, bill, new Date(Date.parse(NOON) + 60_000));
    expect(outcome.kind).toBe("issued");
    expect.soft(figures(await report(venue, DAY))).toEqual({ sales: "40.00", received, bills: 0 });
    expect(figures(await report(venue, NEXT))).toEqual(NOTHING);
  },
);

const DAY_AFTER = "2027-01-02";
const NOON_AFTER = "2027-01-02T11:00:00.000Z";
const NEVER_CHARGED = sql`state = 'failed', settled_at = null, resolution_outcome = 'failed',
  resolution_cancelled_at_provider = 0, resolved_at = ${NOON}`;
const minuteAfter = (iso: string) => new Date(Date.parse(iso) + 60_000);

/** Sales and money received on 31 December, 1 January and 2 January. */
async function threeDays(venue: BillVenue) {
  const days = [];
  for (const day of [DAY, NEXT, DAY_AFTER]) {
    const { sales, received } = figures(await report(venue, day));
    days.push(`${sales} / ${received}`);
  }
  return days;
}
const unanswered = async (venue: BillVenue, bill: string, cents: number) => {
  const card = await capturedPending(venue, bill, cents, { bill: CARD, card: CARD });
  await setProviderRow(venue, card.paymentId, sql`state = 'attempting', settled_at = null`);
  return { cents, ...card };
};
const charged = sql`state = 'captured', settled_at = ${CARD}`;

const ORDERS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];
it.each(ORDERS.flatMap((order) => [null, 0, 1, 2].map((refused) => ({ order, refused }))))(
  "three late cards answered in the order $order, never charged: $refused",
  async ({ order, refused }) => {
    const { venue, bill } = await start();
    const cards = [];
    for (const cents of [1000, 1000, 2000]) cards.push(await unanswered(venue, bill, cents));
    const before = await report(venue, DAY);
    for (const i of order) {
      await setProviderRow(venue, cards[i]!.paymentId, i === refused ? NEVER_CHARGED : charged);
      await boxConfirms(venue, NOON, i === refused ? 0 : 1);
      expect.soft(await report(venue, DAY)).toEqual(before);
    }
    if (refused === null) {
      expect(await threeDays(venue)).toEqual(["0.00 / 0.00", "40.00 / 40.00", "0.00 / 0.00"]);
      expect(await filedFor(venue, bill)).toMatchObject(FILED);
      return;
    }
    await closeBillOnNextDay(venue, bill, minuteAfter(NOON));
    const received = `${(4000 - cards[refused]!.cents) / 100}.00`;
    expect(await threeDays(venue)).toEqual([`40.00 / ${received}`, "0.00 / 0.00", "0.00 / 0.00"]);
    expect((await filedFor(venue, bill)).record).toEqual({ operationDate: null, issueDate: NEXT });
  },
);

it("a late card moves off a finished day when the box closes its bill a day later", async () => {
  const { venue, bill } = await start();
  await capturedPending(venue, bill, 1000, { bill: CARD, card: CARD });
  const { paymentId } = await unanswered(venue, bill, 3000);
  await boxConfirms(venue, NOON);
  expect(await threeDays(venue)).toEqual(["0.00 / 0.00", "0.00 / 10.00", "0.00 / 0.00"]);
  await setProviderRow(venue, paymentId, NEVER_CHARGED);
  await boxConfirms(venue, NOON_AFTER, 0);
  await closeBillOnNextDay(venue, bill, minuteAfter(NOON_AFTER));
  expect(await threeDays(venue)).toEqual(["40.00 / 10.00", "0.00 / 0.00", "0.00 / 0.00"]);
  expect((await filedFor(venue, bill)).record).toEqual({
    operationDate: NEXT,
    issueDate: DAY_AFTER,
  });
});

it("a late card counts with the sale when the guest pays the rest before the box closes the bill", async () => {
  const { venue, bill, app } = await start();
  await capturedPending(venue, bill, 1000, { bill: CARD, card: CARD });
  const before = await report(venue, DAY);
  await boxConfirms(venue, NOON);
  vi.setSystemTime(new Date(NOON));
  await takeCashContribution({ ...venue, app }, bill, "30.00");
  expect.soft(await report(venue, DAY)).toEqual(before);
  expect(await threeDays(venue)).toEqual(["0.00 / 0.00", "40.00 / 40.00", "0.00 / 0.00"]);
});

it("a late card with its own receipt stays on the day of that receipt when the box closes the bill", async () => {
  const { venue, bill } = await start();
  await capturedPending(venue, bill, 1000, { bill: CARD, card: CARD, ownReceipt: true });
  await boxConfirms(venue, NOON);
  await closeBillOnNextDay(venue, bill, minuteAfter(NOON));
  expect(await threeDays(venue)).toEqual(["30.00 / 0.00", "10.00 / 10.00", "0.00 / 0.00"]);
});

it("a payment asked for after the box closed the bill keeps its own day", async () => {
  const { venue, bill } = await start();
  await closeBillOnNextDay(venue, bill);
  const evening = "2027-01-01T20:00:00.000Z";
  await capturedPending(venue, bill, 4000, { bill: evening, card: evening });
  await boxConfirms(venue, NOON_AFTER);
  expect(await threeDays(venue)).toEqual(["40.00 / 0.00", "0.00 / 0.00", "0.00 / 40.00"]);
});

it.each(["the €10.00", "the refunded one"])(
  "a late €10.00 card and a €30.00 one with €5.00 given back, %s confirmed first",
  async (first) => {
    const { venue, bill } = await start();
    const ten = await capturedPending(venue, bill, 1000, { bill: CARD, card: CARD });
    const refunded = await capturedPending(venue, bill, 3000, { bill: CARD, card: CARD });
    const complete = (id: string, applied?: string) =>
      withTransaction(venue.db, (tx) =>
        completeBillPayment(
          tx,
          {
            db: venue.db,
            backend: venue.backend,
            clock: clockAtIso(NOON),
            admission: testTradingAdmission(),
          },
          venue.cfg,
          id,
          new Date(CARD),
          {
            datedByLatestAcceptance: true,
            ...(applied !== undefined && {
              confirmedNet: { applied: decimal(applied), tip: decimal("0.00") },
            }),
          },
        ),
      );
    await withTransaction(venue.db, async (tx) => {
      const { provider, paymentRef } = (await findPaymentByBillPayment(
        tx,
        refunded.billPaymentId,
      ))!;
      await recordRefund(tx, {
        provider,
        paymentRef,
        amount: decimal("5.00"),
        at: new Date(CARD),
      });
    });
    if (first === "the €10.00") await complete(ten.billPaymentId);
    await complete(refunded.billPaymentId, "25.00");
    if (first !== "the €10.00") await complete(ten.billPaymentId);
    await closeBillOnNextDay(venue, bill, minuteAfter(NOON));
    expect(await threeDays(venue)).toEqual(["40.00 / 35.00", "0.00 / 0.00", "0.00 / 0.00"]);
  },
);

/** The venue on a copy of its database folder taken while it is open, as a crash leaves it; after
 * a restart, that copy closed and opened again. */
async function openedAgain(venue: BillVenue, how: string): Promise<BillVenue> {
  const [main] = venue.db.all<{ file: string }>(sql`pragma database_list`);
  const folder = await mkdtemp(join(tmpdir(), "waitron-report-restart-"));
  await cp(dirname(main!.file), folder, { recursive: true });
  let store = await openVenueDatabase(folder);
  if (how === "restart") {
    await store.close();
    store = await openVenueDatabase(folder);
  }
  onTestFinished(async () => {
    await store.close();
    await rm(folder, { recursive: true });
  });
  return { ...venue, db: store.venue };
}

it.each(["restart", "crash"])("a %s between a late card and the day close", async (how) => {
  const { venue: first, bill } = await start();
  await capturedPending(first, bill, 1000, { bill: CARD, card: CARD });
  await boxConfirms(first, NOON);
  const venue = await openedAgain(first, how);
  await boxConfirms(venue, NOON, 0);
  expect(await threeDays(venue)).toEqual(["0.00 / 0.00", "0.00 / 10.00", "0.00 / 0.00"]);
  const now = minuteAfter(NOON);
  await closeOfDayJob({
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: clockAtIso(now.toISOString()),
    cfg: venue.cfg,
    log: () => {},
    selling: { mode: () => "primary", role: () => "primary", fenced: () => false },
    clockUnconfirmed: () => false,
    clockHoldsBegun: () => 0,
    clockReleasedAt: () => null,
    stuckBills: { current: [] },
  }).pass({ now, signal: new AbortController().signal });
  expect(await threeDays(venue)).toEqual(["40.00 / 10.00", "0.00 / 0.00", "0.00 / 0.00"]);
  expect((await filedFor(venue, bill)).record).toEqual({ operationDate: null, issueDate: NEXT });
});

const partyOf = (venue: BillVenue, bill: string) =>
  venue.db.get<{ partyId: string }>(
    sql`select party_id as partyId from working_orders where id = ${bill}`,
  )!;

it("a late card keeps its day when the bill the box closed is reopened as a copy, and closed again", async () => {
  const { venue, bill } = await start();
  expect((await serve(venue, partyOf(venue, bill), bill)).status).toBe(200);
  await capturedPending(venue, bill, 1000, { bill: CARD, card: CARD });
  await boxConfirms(venue, NOON);
  await closeBillOnNextDay(venue, bill, minuteAfter(NOON));
  const finished = async () => (await threeDays(venue)).slice(0, 2);
  expect(await finished()).toEqual(["40.00 / 10.00", "0.00 / 0.00"]);
  vi.setSystemTime(new Date(NOON_AFTER));
  const reopened = await split(venue, bill, venue.cookie, venue.appAt(clockAtIso(NOON_AFTER)));
  expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
  const copy = reopened.json.billId as string;
  expect(venue.db.all(sql`select working_order_id as bill from bill_payments`)).toEqual([
    { bill: copy },
  ]);
  expect.soft(await finished(), "while open").toEqual(["40.00 / 10.00", "0.00 / 0.00"]);
  await closeBillOnNextDay(venue, copy);
  expect(await finished()).toEqual(["40.00 / 10.00", "0.00 / 0.00"]);
});

it("a late card stays beside the sale of a copy opened after it was asked for", async () => {
  const { venue, bill } = await start();
  const party = partyOf(venue, bill);
  expect((await serve(venue, party, bill)).status).toBe(200);
  const ticket = await printBill(venue, party, bill, true);
  expect(ticket.status, JSON.stringify(ticket.json)).toBe(200);
  await capturedPending(venue, bill, 1000, { bill: CARD, card: CARD });
  await boxConfirms(venue, NOON);
  vi.setSystemTime(new Date(NOON));
  const reopened = await split(venue, bill, venue.cookie, venue.appAt(clockAtIso(NOON)));
  expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
  const received = async () => (await threeDays(venue)).map((day) => day.split(" / ")[1]);
  expect(await received()).toEqual(["0.00", "10.00", "0.00"]);
  const { outcome } = await closeBillOnNextDay(venue, reopened.json.billId as string);
  expect(outcome.kind).toBe("issued");
  expect(await received()).toEqual(["0.00", "10.00", "0.00"]);
});

it("a Counter order its late card paid is closed on the day of its sale when another card was never charged", async () => {
  const { venue, bill } = await start(counterOrder);
  await capturedPending(venue, bill, 4000, { bill: CARD, card: CARD });
  const { paymentId } = await unanswered(venue, bill, 500);
  await boxConfirms(venue, NOON);
  await setProviderRow(venue, paymentId, NEVER_CHARGED);
  await boxConfirms(venue, NOON, 0);
  const { outcome } = await closeBillOnNextDay(venue, bill, minuteAfter(NOON));
  expect(outcome.kind).toBe("issued");
  expect.soft(figures(await report(venue, DAY))).toEqual(WHOLE);
  expect(figures(await report(venue, NEXT))).toEqual(NOTHING);
});

async function lookAt(venue: BillVenue, at: string, deps: Partial<CloseOfDayJobDeps> = {}) {
  await closeOfDayJob({
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: clockAtIso(at),
    cfg: venue.cfg,
    log: () => {},
    selling: { mode: () => "primary", role: () => "primary", fenced: () => false },
    clockUnconfirmed: () => false,
    clockHoldsBegun: () => 0,
    clockReleasedAt: () => null,
    stuckBills: { current: [] },
    ...deps,
  }).pass({ now: new Date(at), signal: new AbortController().signal });
}
const [AT_0501, AT_0540, AT_0601] = ["04:01", "04:40", "05:01"].map((t) => `${NEXT}T${t}:00.000Z`);
const [NEXT_0501, NEXT_0601] = ["04:01", "05:01"].map((t) => `${DAY_AFTER}T${t}:00.000Z`);
const isClosed = (venue: BillVenue, bill: string) =>
  venue.db.all(sql`select 1 from sales where working_order_id = ${bill}`).length === 1;

it.each([
  ["at 05:40, before the report", AT_0540!, ["40.00 / 10.00", "0.00 / 0.00", "0.00 / 0.00"]],
  ["at noon", NOON, ["0.00 / 10.00", "40.00 / 0.00", "0.00 / 0.00"]],
  ["a day later", NEXT_0501!, ["0.00 / 10.00", "0.00 / 0.00", "40.00 / 0.00"]],
])("a bill a card with no answer held open, closed by the box %s", async (_name, at, days) => {
  const { venue, bill } = await start();
  await payOutside(venue, bill, "10.00");
  const { paymentId } = await unanswered(venue, bill, 3000);
  const before = await report(venue, DAY);
  await lookAt(venue, AT_0501!);
  if (at !== AT_0540) await lookAt(venue, AT_0601!);
  expect(isClosed(venue, bill)).toBe(false);
  await setProviderRow(venue, paymentId, NEVER_CHARGED);
  await boxConfirms(venue, at, 0);
  await lookAt(venue, at);
  expect(isClosed(venue, bill)).toBe(true);
  expect.soft(await threeDays(venue)).toEqual(days);
  if (at !== AT_0540) expect.soft(await report(venue, DAY)).toEqual(before);
});

it("a bill the box closes at its first look, two days later, counts on its own day", async () => {
  const { venue, bill } = await start();
  await takeCashContribution(venue, bill, "10.00");
  await lookAt(venue, NOON_AFTER);
  expect(await threeDays(venue)).toEqual(["40.00 / 10.00", "0.00 / 0.00", "0.00 / 0.00"]);
});

it("a late card stays on the day it was confirmed when the box closes its bill a day later", async () => {
  const { venue, bill } = await start();
  await capturedPending(venue, bill, 1000, { bill: CARD, card: CARD });
  const { paymentId } = await unanswered(venue, bill, 3000);
  await lookAt(venue, AT_0601!);
  await boxConfirms(venue, NOON);
  await setProviderRow(venue, paymentId, NEVER_CHARGED);
  await boxConfirms(venue, NEXT_0501!, 0);
  await lookAt(venue, NEXT_0501!);
  expect(await threeDays(venue)).toEqual(["0.00 / 0.00", "0.00 / 10.00", "40.00 / 0.00"]);
  expect((await filedFor(venue, bill)).record).toEqual({
    operationDate: NEXT,
    issueDate: DAY_AFTER,
  });
});

it.each([
  ["a table", seatedWith],
  ["a Counter order", counterOrder],
])(
  "%s paid 45.00 and closed by the box after its report counts as closed that day",
  async (_n, seat) => {
    const { venue, bill } = await start(seat);
    await capturedPending(venue, bill, 4500, { bill: CARD, card: CARD });
    await boxConfirms(venue, "2026-12-31T21:01:00.000Z");
    const { paymentId } = await unanswered(venue, bill, 100);
    const before = await report(venue, DAY);
    await lookAt(venue, AT_0601!);
    await setProviderRow(venue, paymentId, NEVER_CHARGED);
    await boxConfirms(venue, NOON, 0);
    await lookAt(venue, NOON);
    expect.soft(await report(venue, DAY)).toEqual(before);
    expect(figures(await report(venue, NEXT))).toEqual({
      sales: "40.00",
      received: "0.00",
      bills: 1,
    });
  },
);

it.each([
  ["at 05:01", NEXT_0501!, ["40.00", "-10.00", "0.00"], "cancelled"],
  ["at noon, after the report", NOON_AFTER, ["40.00", "0.00", "-10.00"], "cancelled"],
  ["at noon, a dish given free", NOON_AFTER, ["40.00", "0.00", "-10.00"], "free"],
])(
  "a bill reopened on 1 January that the box closes on 2 January %s",
  async (_n, at, sales, how) => {
    const { venue, bill, app } = await start();
    await takeCashContribution(venue, bill, "40.00");
    const opened = await reopenInPlace(venue, bill, { app, approver: approver(venue) });
    expect(opened.status, JSON.stringify(opened.json)).toBe(200);
    const change =
      how === "free"
        ? await settledBillSteps(() => venue).discountDish(bill, "Croquettes", "10.00", app)
        : await cancelItemHttp(venue.db, app, venue.cookie, bill, 2);
    expect(change.status, JSON.stringify(change.json)).toBe(200);
    const { paymentId } = await unanswered(venue, bill, 100);
    const before = await report(venue, NEXT);
    if (at === NOON_AFTER) await lookAt(venue, NEXT_0601!);
    await setProviderRow(venue, paymentId, NEVER_CHARGED);
    await boxConfirms(venue, at, 0);
    await lookAt(venue, at);
    expect(venue.db.all(sql`select closed_how as how from bill_reopenings`)).toEqual([
      { how: "day_close" },
    ]);
    expect((await threeDays(venue)).map((d) => d.split(" / ")[0])).toEqual(sales);
    if (at !== NOON_AFTER) return;
    expect(await report(venue, NEXT)).toEqual(before);
    expect(await portions(venue, DAY_AFTER)).toEqual({ Croquettes: how === "free" ? 0 : -1 });
  },
);

it("money taken before the receipt keeps its department", async () => {
  const { venue, bill, app } = await start();
  await takeCashContribution(venue, bill, "10.00");
  const before = await report(venue, DAY);
  expect(before.page).toMatchObject({ departmentTakings: [{ departmentName: "Main room" }] });
  vi.setSystemTime(new Date(NOON));
  await takeCashContribution({ ...venue, app }, bill, "30.00");
  expect(await report(venue, DAY)).toEqual(before);
});

it("a printed bill the box closes after the report counts as closed that day", async () => {
  const { venue, bill, app } = await start();
  const party = partyOf(venue, bill);
  const ticket = await printBill(venue, party, bill, true);
  expect(ticket.status, JSON.stringify(ticket.json)).toBe(200);
  await takeCashContribution(venue, bill, "20.00");
  const opened = await reopenInPlace(venue, bill, { app, approver: approver(venue) });
  expect(opened.status, JSON.stringify(opened.json)).toBe(200);
  const less = await cancelItemHttp(venue.db, app, venue.cookie, bill, 2);
  expect(less.status, JSON.stringify(less.json)).toBe(200);
  const { paymentId } = await unanswered(venue, bill, 100);
  await capturedPending(venue, bill, 1000, { bill: CARD, card: CARD });
  await boxConfirms(venue, "2027-01-01T21:01:00.000Z");
  const before = await report(venue, NEXT);
  await lookAt(venue, NEXT_0601!);
  await setProviderRow(venue, paymentId, NEVER_CHARGED);
  await boxConfirms(venue, NOON_AFTER, 0);
  await lookAt(venue, NOON_AFTER);
  expect(venue.db.all(sql`select closed_how as how from bill_reopenings`)).toEqual([
    { how: "day_close" },
  ]);
  expect.soft(await report(venue, NEXT)).toEqual(before);
  expect(figures(await report(venue, DAY_AFTER))).toEqual({
    sales: "-10.00",
    received: "0.00",
    bills: 1,
  });
});

it("money taken before its bill was reopened at another table keeps its department", async () => {
  const { venue, bill, app } = await start();
  expect((await serve(venue, partyOf(venue, bill), bill)).status).toBe(200);
  expect((await printBill(venue, partyOf(venue, bill), bill, true)).status).toBe(200);
  await takeCashContribution(venue, bill, "10.00");
  await lookAt(venue, AT_0501!);
  const before = await report(venue, DAY);
  vi.setSystemTime(new Date(NOON));
  const { id: tableId } = await withTransaction(venue.db, (tx) =>
    createTable(tx, { label: "Elsewhere", zoneId: venue.zoneId }),
  );
  const place = { to: { tableId }, otherPartyId: null, expectedEdits: [] };
  const opened = await split(venue, bill, venue.cookie, app, place);
  expect(opened.status, JSON.stringify(opened.json)).toBe(200);
  expect(await report(venue, DAY)).toEqual(before);
});

it.each([
  ["paid", "30.00"],
  ["printed", "5.00"],
])(
  "a dish never sent comes off a %s bill after the report, once a refund is answered",
  async (how, amount) => {
    const { venue, bill } = await start(
      (v) => seatedWithOneHeld(v, ["Octopus"], "Croquettes") as never,
    );
    if (how === "printed")
      expect((await printBill(venue, partyOf(venue, bill), bill, true)).status).toBe(200);
    const payment = await takeContribution(venue, bill, amount, { method: "card" });
    venue.db.run(sql`insert into refunds (id, submission_id, bill_payment_id, node_id, fingerprint,
      applied_amount, reason, authorized_by, requested_by, source, device_id, method, manual, state, created_at)
    select ${randomUUID()}, ${randomUUID()}, id, ${venue.cfg.nodeId}, 'under way', 500, 'error',
      requested_by, requested_by, source, device_id, method, 1, 'pending', created_at
    from bill_payments where id = ${payment}`);
    await lookAt(venue, AT_0601!);
    const before = await report(venue, DAY);
    expect(before.page.vat.grossTotal).toBe("30.00");
    venue.db.run(sql`update refunds set state = 'failed', failed_at = created_at`);
    await lookAt(venue, NOON);
    expect.soft(await report(venue, DAY)).toEqual(before);
    expect((await threeDays(venue)).map((d) => d.split(" / ")[0])).toEqual([
      "30.00",
      "-10.00",
      "0.00",
    ]);
    expect(await portions(venue, DAY)).toEqual({ Octopus: 1, Croquettes: 1 });
    expect(await portions(venue, NEXT)).toEqual({ Croquettes: -1 });
  },
);

it.each<[string, () => Partial<CloseOfDayJobDeps>]>([
  [
    "its time is no longer trusted",
    () => {
      let begun = 0;
      return { clockHoldsBegun: () => begun++ };
    },
  ],
  [
    "another box took over",
    () => ({
      selling: { mode: () => "mirror", role: () => "mirror", fenced: () => false },
    }),
  ],
])("a day's report is not marked written when %s", async (_name, deps) => {
  const { venue } = await start();
  const written = () =>
    venue.db.all(sql`select end_at as at, written_at as written from day_reports`);
  const at = "2026-12-31T04:01:00.000Z";
  await lookAt(venue, at, deps());
  expect(written()).toEqual([]);
  await lookAt(venue, at);
  expect(written()).toEqual([{ at: "2026-12-31T04:00:00.000Z", written: at }]);
});
