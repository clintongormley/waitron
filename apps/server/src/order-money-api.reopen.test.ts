import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { TrustedClock } from "@waitron/fiscal";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError, decimal, jobOrigin } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { failBillPayment } from "./bill-payment-settlement.js";
import { refuseChangedSinceLastClose } from "./bill-reopen-actions.js";
import { createDiskFullState, type DiskFullState } from "./disk-full-state.js";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { mountOrdersApi } from "./orders-api.js";
import { attestTenderRefund, recoverCardRefund } from "./tender-refund-sends.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import {
  fiscalRecordCount,
  inTx,
  paymentRows,
  refundAsManager,
  send,
  statusOf,
  strandedPending,
  torteByReaderBody,
} from "./testing/bill-venue.js";
import { compWholeBill } from "./testing/cancel-line.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { tenderOf } from "./testing/full-invoice-give-back.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { sessionHolding } from "./testing/session-holding.js";
import { placedIssuedBill } from "./testing/order-venue.js";
import { billRevisionOf } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { receiptPrinter } from "./testing/venue-printing.js";
import { offerProducts } from "./testing/zone-offers.js";
import { TradingAdmission } from "./trading-admission.js";
import { handOverOrder, listCounterWaiting } from "./working-order-counter.js";

let box: AdvanceVenue;
let cashier: { cookie: string; personId: string };
let corrector: { cookie: string; personId: string };
let drawerId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
  setup: async (db) => {
    box = await provisionDayCloseVenue(db);
    cashier = await sessionHolding(db, ["payment.take"]);
    corrector = await sessionHolding(db, ["payment.take", "sale.rectify"]);
    drawerId = (await inTx(box.venue, readRefundDrawers))[0]!.id;
  },
});

const {
  advances,
  dishMovedBetweenPaidBills,
  onAdvance,
  receipts,
  settled,
  partyOf,
  printedUnpaid,
  reopeningOf,
} = dayCloseReopenedSteps(() => box);

interface Dashboard {
  clock?: TrustedClock;
  admission?: TradingAdmission;
  disk?: DiskFullState;
}

function dashboard({
  clock = box.venue.clock,
  admission = testTradingAdmission(),
  disk,
}: Dashboard = {}): Hono {
  const { db, backend, cfg } = box.venue;
  const app = new Hono();
  const invoiceEmailAvailable = async () => false;
  const money = { admission, clock, disk, invoiceEmailAvailable };
  mountOrdersApi(
    app,
    { db, backend, cfg, tradingContext: cfg, money, invoiceEmailAvailable },
    () => {},
  );
  return app;
}

interface Press {
  cookie?: string;
  app?: Hono;
}

/** Sends `body` to the Dashboard's `action` on the bill, as the cashier unless `cookie` says who. */
const press = (
  billId: string,
  action: string,
  body: unknown,
  { cookie = cashier.cookie, app = dashboard() }: Press = {},
) => send(app, cookie, "POST", `/management-api/orders/${billId}/${action}`, body);

/** Presses Reopen bill on the Dashboard at the revision the bill stands at. */
const reopen = async (billId: string, how?: Press) =>
  press(billId, "reopen", { expectedRevision: await billRevisionOf(box.venue, billId) }, how);

/** Presses Close bill on the Dashboard at the revision the bill stands at. */
const close = async (billId: string, how?: Press) =>
  press(
    billId,
    "close-reopened",
    { expectedRevision: await billRevisionOf(box.venue, billId) },
    how,
  );

/** What the Dashboard reads of the bill's money. */
async function moneyOf(billId: string, { cookie = cashier.cookie, app = dashboard() }: Press = {}) {
  const read = await send(app, cookie, "GET", `/management-api/orders/${billId}/money`);
  expect(read.status, JSON.stringify(read.json)).toBe(200);
  return read.json;
}

/** `amount` of the card payment was refunded in the provider's own app, and Waitron found it. */
async function refundedInApp(paymentId: string, amount: string) {
  const { venue } = box;
  const now = new Date();
  const payment = venue.db.get<{ id: string }>(
    sql`select id from payments where bill_payment_id = ${paymentId}`,
  )!;
  const found = [{ providerRefundRef: randomUUID(), amount: decimal(amount), at: now }];
  await inTx(venue, (tx) =>
    storeFoundRefunds(tx, { nodeId: venue.cfg.nodeId, now }, payment.id, found),
  );
}

/** A table's bill of €26.90 paid by card, closed. */
async function paidBill() {
  const id = await advances.seated("House paella", ["Snack", "2"]);
  const paymentId = await settled.pay(id, "card", "26.90");
  expect(await statusOf(box.venue, id)).toBe("settled");
  return { id, paymentId };
}

/** {@link paidBill} of three days ago, which only `report.view` still lists while it is closed. */
async function olderPaidBill() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() - 3 * 86_400_000);
  try {
    return (await paidBill()).id;
  } finally {
    vi.useRealTimers();
  }
}

/** A disk found full, until `free` is called. */
function fullDisk() {
  let bavail = 0;
  const disk = createDiskFullState({
    dir: "/unused",
    now: () => new Date(),
    log: () => {},
    statfs: async () => ({ bavail, frsize: 1 }),
  });
  disk.noteRefused();
  return { disk, free: () => void (bavail = Number.MAX_SAFE_INTEGER) };
}

const papers = () => ({
  ...box.venue.db.get<{ jobs: number }>(sql`select (select count(*) from sales) as sales,
    (select count(*) from print_jobs) as jobs,
    (select count(*) from invoice_deliveries) as deliveries`)!,
  records: fiscalRecordCount(box.venue),
});

const reopeningsOf = (billId: string) =>
  box.venue.db.all<{ reopenedBy: string; authorizedBy: string | null; closedAt: string | null }>(
    sql`select reopened_by as reopenedBy, authorized_by as authorizedBy, closed_at as closedAt
      from bill_reopenings where working_order_id = ${billId} order by rowid`,
  );

/** A paid bill, reopened on the Dashboard. */
async function reopenedBill() {
  const bill = await paidBill();
  expect((await reopen(bill.id)).status).toBe(204);
  return bill;
}

/** A €26.90 bill paid by a card with a €2.00 tip, €2.00 of which went back in the provider's own
 * app, reopened on the Dashboard: it owes €2.00. */
async function reopenedOwing() {
  const id = await advances.seated("House paella", ["Snack", "2"]);
  const withTip = { method: "card", entry: "reader", tendered: undefined, tip: "2.00" };
  const paid = await advances.cash(id, "26.90", { ...withTip, addedTip: "2.00" });
  const { payment } = onAdvance.ok(paid).json as { payment: { id: string } };
  await refundedInApp(payment.id, "2.00");
  expect((await reopen(id)).status).toBe(204);
  return { id };
}

/** What Pay with From tip sends for `amount` of the €2.00 owed, unless `more` says otherwise. */
const tipRequest = async (billId: string, amount: string, more: object = {}) => ({
  submissionId: randomUUID(),
  amount,
  outstanding: "2.00",
  expectedEdit: await inTx(box.venue, (tx) => readBillEditState(tx, billId)),
  ...more,
});

/** Presses Pay with From tip on the Dashboard. */
const useTip = async (billId: string, amount: string, how?: Press) =>
  press(billId, "use-tip", await tipRequest(billId, amount), how);

/** The payments a used tip made on the bill, and the tip it gave up, in cents. */
const tipsUsed = (billId: string) => ({
  payments: box.venue.db.all(sql`select applied, tip, source, device_id as device,
      requested_by as by from bill_payments
    where working_order_id = ${billId} and fingerprint like 'tip-used:%' order by rowid`),
  ...box.venue.db.get<object>(sql`select coalesce(sum(r.tip_amount), 0) as givenUp
    from refunds r left join tenders t on t.id = r.tender_id
    join bill_payments b on b.id = coalesce(r.bill_payment_id, t.bill_payment_id)
    where b.working_order_id = ${billId} and r.fingerprint like 'tip-used:%'`),
});
const tipUsedBy = (applied: number) => ({
  applied,
  tip: 0,
  source: "dashboard",
  device: null,
  by: cashier.personId,
});

/** A €30.00 table bill left unpaid, €5.00 of it and a €2.00 tip paid by card, reopened on the
 * Dashboard. Closing it puts it back as it was, still owing. */
async function reopenedLeftUnpaid() {
  const { tabId: id, partyId } = await printedUnpaid();
  const withTip = { method: "card", entry: "reader", tendered: undefined, tip: "2.00" };
  onAdvance.ok(await advances.cash(id, "5.00", { ...withTip, addedTip: "2.00" }));
  onAdvance.ok(await settled.leaveUnpaid(partyId, id));
  expect((await reopen(id)).status).toBe(204);
  return { id };
}

/** All a close could write of the bill, its reopenings aside, and what the venue filed and sent. */
const written = (billId: string) => ({
  ...papers(),
  ...box.venue.db.get<{ entries: number }>(sql`select status, revision,
    (select count(*) from bill_payments) as payments,
    (select count(*) from refunds) as refunds,
    (select count(*) from drawer_entries) as entries,
    (select count(*) from incidents) as incidents
    from working_orders where id = ${billId}`),
  dishes: box.venue.db.all(
    sql`select * from working_order_lines where working_order_id = ${billId} order by line_no`,
  ),
});

/** Expects `answer` to refuse with `refusal`, writing nothing and leaving the bill reopened. */
async function expectStillReopened(
  billId: string,
  answer: () => Promise<{ status: number; json: Record<string, unknown> }>,
  refusal: { status: number; json: Record<string, unknown> },
) {
  const before = written(billId);
  expect(await answer()).toMatchObject(refusal);
  expect(written(billId)).toEqual(before);
  expect(before).toMatchObject({ status: "open" });
  expect(reopeningsOf(billId)).toMatchObject([{ closedAt: null }]);
}

/** Expects `answer` to refuse with `refusal`, and the bill to be as closed as it was. */
async function expectRefused(
  billId: string,
  answer: Promise<{ status: number; json: Record<string, unknown> }>,
  refusal: { status: number; json: Record<string, unknown> },
) {
  expect(await answer).toMatchObject(refusal);
  expect(await statusOf(box.venue, billId)).toBe("settled");
  expect(reopeningsOf(billId)).toEqual([]);
}

describe("Reopen bill on the Dashboard", () => {
  it("reopens a bill closed today for whoever may take payments, filing and printing nothing", async () => {
    const { id, paymentId } = await paidBill();
    await refundedInApp(paymentId, "2.00");
    const before = papers();

    const answer = await reopen(id);

    expect(answer.status, JSON.stringify(answer.json)).toBe(204);
    expect(await statusOf(box.venue, id)).toBe("open");
    expect(papers()).toEqual(before);
    expect(reopeningsOf(id)).toEqual([
      { reopenedBy: cashier.personId, authorizedBy: null, closedAt: null },
    ]);
    expect(await moneyOf(id)).toMatchObject({ outstanding: "2.00" });
  });

  it("reopens an earlier day's bill for a person who may issue corrective receipts", async () => {
    const { id } = await paidBill();
    const app = dashboard({ clock: await clockDayAfter(box.venue, id) });

    const answer = await reopen(id, { app, cookie: corrector.cookie });

    expect(answer.status, JSON.stringify(answer.json)).toBe(204);
    expect(reopeningsOf(id)).toEqual([
      { reopenedBy: corrector.personId, authorizedBy: null, closedAt: null },
    ]);
  });

  it("refuses an earlier day's bill to a person who may not, naming that right", async () => {
    const { id } = await paidBill();
    const app = dashboard({ clock: await clockDayAfter(box.venue, id) });
    await expectRefused(id, reopen(id, { app }), {
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
    });
  });

  it("refuses a person who may not take payments, whatever else they may do", async () => {
    const { id } = await paidBill();
    const { cookie } = await sessionHolding(box.venue.db, ["report.view", "sale.rectify"]);
    await expectRefused(id, reopen(id, { cookie }), {
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
    });
  });

  it("refuses a bill that is not on the person's Orders list as not found", async () => {
    const id = await olderPaidBill();
    await expectRefused(id, reopen(id, { cookie: corrector.cookie }), {
      status: 404,
      json: { code: "working_order.not_found", params: { workingOrderId: id } },
    });
    const { cookie } = await sessionHolding(box.venue.db, [
      "payment.take",
      "sale.rectify",
      "report.view",
    ]);
    expect((await reopen(id, { cookie })).status).toBe(204);
  });

  it("refuses a bill that changed since the page read it", async () => {
    const { id } = await paidBill();
    const revision = await billRevisionOf(box.venue, id);
    await expectRefused(id, press(id, "reopen", { expectedRevision: revision + 1 }), {
      status: 409,
      json: { code: "working_order.out_of_date", params: { workingOrderId: id, revision } },
    });
  });

  it("refuses a request that names no revision", async () => {
    const { id } = await paidBill();
    await expectRefused(id, press(id, "reopen", {}), {
      status: 400,
      json: { code: "management.request_invalid", params: { field: "expectedRevision" } },
    });
  });

  it("refuses while the box waits for its time, may not trade, or has a full disk", async () => {
    const { id } = await paidBill();
    const clock = vi
      .spyOn(box.venue.backend, "refuseUntilRecordable")
      .mockRejectedValue(new AppError("clock.unconfirmed", {}));
    try {
      await expectRefused(id, reopen(id), { status: 409, json: { code: "clock.unconfirmed" } });
    } finally {
      clock.mockRestore();
    }
    await expectRefused(id, reopen(id, { app: dashboard({ admission: new TradingAdmission() }) }), {
      status: 409,
      json: { code: "venue.time_zone_not_ready" },
    });
    const { disk, free } = fullDisk();
    await expectRefused(id, reopen(id, { app: dashboard({ disk }) }), {
      status: 507,
      json: { code: "storage.disk_full" },
    });
    free();
    expect((await reopen(id, { app: dashboard({ disk }) })).status).toBe(204);
  });

  it("reopens a Counter order not handed over, which Close bill puts back on the Counter's list", async () => {
    const { venue } = box;
    const counter = {
      zone: "counter",
      orderStart: "counter",
      paidWhen: "ticket_then_pay",
    } as const;
    const { zoneId: counterZone } = await inTx(venue, (tx) => offerProducts(tx, counter));
    const id = await placedIssuedBill({ ...venue, counterZone }, "Torte");
    const waiting = async () =>
      (await listCounterWaiting({ db: venue.db }))
        .filter((order) => order.id === id)
        .map(({ status, canHandOver, total }) => ({ status, canHandOver, total }));
    const reopenAndClose = async () => {
      const before = [papers(), await waiting()];
      expect(before[1]).toHaveLength(1);
      expect((await reopen(id)).status).toBe(204);
      expect(await waiting()).toEqual([]);
      expect(await reopen(id)).toMatchObject({ status: 409, json: { code: "bill.reopened" } });
      expect((await close(id)).status).toBe(204);
      expect([papers(), await waiting()]).toEqual(before);
    };

    expect(await moneyOf(id)).toMatchObject({ mayReopen: false });
    await reopenAndClose();

    await settled.pay(id, "cash", "18.00");
    expect(await moneyOf(id)).toMatchObject({ mayReopen: true });
    await reopenAndClose();
    expect(await waiting()).toEqual([{ status: "settled", canHandOver: true, total: "18.00" }]);
    await inTx(venue, (tx) => handOverOrder(tx, venue.cfg, id));
    expect(await waiting()).toEqual([]);
  });

  it("keeps the receipt's 10% off when the bill is finished at a till with a dish added", async () => {
    const id = await advances.seated("House paella", ["Snack", "2"]);
    await compWholeBill(box.venue, id, 1000);
    await refundedInApp(await settled.pay(id, "card", "24.21"), "2.00");
    expect(await statusOf(box.venue, id)).toBe("settled");
    expect((await reopen(id)).status).toBe(204);

    await receipts.sendDish(partyOf(id), id, box.offerFor("Snack"));

    expect(await onAdvance.balance(id)).toMatchObject({ total: "27.81", outstanding: "5.60" });
    await settled.pay(id, "cash", "5.60");
    expect(await statusOf(box.venue, id)).toBe("settled");
    const sale = await receipts.ownSale(id);
    expect(box.venue.db.all(sql`select total from sales where corrects_sale_id = ${sale}`)).toEqual(
      [{ total: 360 }],
    );
  });
});

describe("Close bill on the Dashboard", () => {
  it("closes a bill paid in full, filing, printing and emailing nothing", async () => {
    const { id } = await reopenedBill();
    const before = papers();

    const answer = await close(id);

    expect(answer.status, JSON.stringify(answer.json)).toBe(204);
    expect(await statusOf(box.venue, id)).toBe("settled");
    expect(papers()).toEqual(before);
    expect(reopeningOf(id)).toMatchObject({
      how: "unchanged",
      closedBy: cashier.personId,
      filed: null,
    });
  });

  it("closes a bill corrected to 0.00 that holds a tip, which it keeps, filing nothing", async () => {
    const id = await advances.seated("Snack");
    const withTip = { method: "card", entry: "reader", tendered: undefined, tip: "3.00" };
    onAdvance.ok(await advances.cash(id, "4.00", { ...withTip, addedTip: "3.00" }));
    const sale = await receipts.ownSale(id);
    await advances.giveBack(sale, "4.00", tenderOf(box.venue, sale, "card"));
    const closed = { total: "0.00", outstanding: "0.00", overpaid: "0.00", tips: "3.00" };
    expect(await moneyOf(id)).toMatchObject({ ...closed, mayReopen: true });
    const before = papers();

    expect((await reopen(id)).status).toBe(204);
    const answer = await close(id);

    expect(answer.status, JSON.stringify(answer.json)).toBe(204);
    expect(await statusOf(box.venue, id)).toBe("settled");
    expect(papers()).toEqual(before);
    expect(await moneyOf(id)).toMatchObject({ ...closed, mayReopen: true });
  });

  it("closes a bill that owes, which goes on owing and may be reopened", async () => {
    const { id, paymentId } = await reopenedBill();
    await refundedInApp(paymentId, "2.00");
    const before = papers();

    const answer = await close(id);

    expect(answer.status, JSON.stringify(answer.json)).toBe(204);
    expect(papers()).toEqual(before);
    expect(await moneyOf(id)).toMatchObject({ outstanding: "2.00", mayReopen: true });
    expect((await reopen(id)).status).toBe(204);
  });

  it("refuses a bill with a dish added at a till since it was last closed, writing nothing", async () => {
    const { id } = await reopenedBill();
    await receipts.sendDish(partyOf(id), id, box.offerFor("Snack"));
    await expectStillReopened(id, () => close(id), {
      status: 409,
      json: { code: "bill.changed_since_last_close", params: { workingOrderId: id } },
    });
  });

  it("refuses a bill whose booking payment was partly given back at a till, writing nothing", async () => {
    const id = await advances.seated("House paella", ["Snack", "2"]);
    const advanceId = await advances.advance(id, "20.00");
    await settled.pay(id, "cash", "6.90");
    expect((await reopen(id)).status).toBe(204);
    await onAdvance.cancel(id, "Snack");
    onAdvance.ok(await onAdvance.refundAdvance(id, advanceId, "1.00"));
    await expectStillReopened(id, () => close(id), {
      status: 409,
      json: { code: "bill.changed_since_last_close" },
    });
  });

  it("refuses as changed a bill whose discount no longer fits, and one holding another reopened bill's dish", async () => {
    const { id: discounted } = await reopenedBill();
    onAdvance.ok(await settled.billDiscount(discounted, "15.00"));
    await onAdvance.cancel(discounted, "House paella");
    const { to } = await dishMovedBetweenPaidBills();
    for (const id of [discounted, to])
      await expectStillReopened(id, () => close(id), {
        status: 409,
        json: { code: "bill.changed_since_last_close", params: { workingOrderId: id } },
      });
  });

  it("checks a bill with a discount for changes without touching the discount", async () => {
    const { venue } = box;
    const id = await advances.seated("House paella", ["Snack", "2"]);
    await compWholeBill(venue, id, 1000);
    await settled.pay(id, "card", "24.21");
    expect((await reopen(id)).status).toBe(204);
    const discounts = () =>
      venue.db.all(sql`select * from bill_discounts where working_order_id = ${id}`);
    const before = discounts();
    expect(before).toHaveLength(1);

    const cfg = { ...venue.cfg, origin: jobOrigin("dashboard") };
    await inTx(venue, (tx) => refuseChangedSinceLastClose(tx, venue, cfg, id));

    expect(discounts()).toEqual(before);
  });

  it("refuses while a waiter is editing the bill at a till", async () => {
    const { id } = await reopenedBill();
    await receipts.draft(partyOf(id), id, box.offerFor("Snack"));
    await expectStillReopened(id, () => close(id), {
      status: 409,
      json: { code: "draft.taken_over" },
    });
  });

  it("refuses a second press, and a bill never closed, as not reopened", async () => {
    const { id } = await reopenedBill();
    expect((await close(id)).status).toBe(204);
    const closed = written(id);
    const neverClosed = await advances.seated("Snack");
    for (const billId of [id, neverClosed])
      expect(await close(billId)).toMatchObject({
        status: 409,
        json: { code: "bill.not_reopened", params: { workingOrderId: billId } },
      });
    expect(written(id)).toEqual(closed);
  });

  it("refuses a person who may not take payments, whatever else they may do", async () => {
    const { id } = await reopenedBill();
    const { cookie } = await sessionHolding(box.venue.db, ["report.view", "sale.rectify"]);
    await expectStillReopened(id, () => close(id, { cookie }), {
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
    });
  });

  it("refuses a bill that is not on the person's Orders list as not found", async () => {
    const id = await olderPaidBill();
    const { cookie } = await sessionHolding(box.venue.db, [
      "payment.take",
      "sale.rectify",
      "report.view",
    ]);
    await expectRefused(id, close(id), {
      status: 404,
      json: { code: "working_order.not_found", params: { workingOrderId: id } },
    });
    await expectRefused(id, close(id, { cookie }), {
      status: 409,
      json: { code: "bill.not_reopened" },
    });
    expect((await reopen(id, { cookie })).status).toBe(204);
    expect((await close(id)).status).toBe(204);
  });

  it("refuses a bill that changed since the page read it, and a request naming no revision", async () => {
    const { id } = await reopenedBill();
    const revision = await billRevisionOf(box.venue, id);
    await expectStillReopened(
      id,
      () => press(id, "close-reopened", { expectedRevision: revision + 1 }),
      {
        status: 409,
        json: { code: "working_order.out_of_date", params: { workingOrderId: id, revision } },
      },
    );
    await expectStillReopened(id, () => press(id, "close-reopened", {}), {
      status: 400,
      json: { code: "management.request_invalid", params: { field: "expectedRevision" } },
    });
  });
});

describe("Pay with Tip on the Dashboard", () => {
  it("closes the bill by itself, filing, printing and emailing nothing and opening no drawer", async () => {
    const { id } = await reopenedOwing();
    const before = papers();
    const { entries } = written(id);

    const answer = await useTip(id, "2.00");

    expect(answer, JSON.stringify(answer.json)).toMatchObject({
      status: 200,
      json: { outcome: "received", balance: { status: "settled", outstanding: "0.00" } },
    });
    expect(tipsUsed(id)).toEqual({ payments: [tipUsedBy(200)], givenUp: 200 });
    expect(papers()).toEqual(before);
    expect(written(id)).toMatchObject({ entries });
    expect(reopeningOf(id)).toMatchObject({
      how: "unchanged",
      closedBy: cashier.personId,
      filed: null,
    });
  });

  it("takes a part of what is owed, leaving the bill reopened for the rest", async () => {
    const { id } = await reopenedOwing();

    expect(await useTip(id, "0.50")).toMatchObject({
      status: 200,
      json: { balance: { status: "open", outstanding: "1.50" } },
    });
    expect(reopeningsOf(id)).toMatchObject([{ closedAt: null }]);

    const rest = await tipRequest(id, "1.50", { outstanding: "1.50" });
    expect((await press(id, "use-tip", rest)).status).toBe(200);
    expect(tipsUsed(id)).toEqual({ payments: [tipUsedBy(50), tipUsedBy(150)], givenUp: 200 });
    expect(await statusOf(box.venue, id)).toBe("settled");
  });

  it("refuses when what the page showed as owed is not what is owed", async () => {
    const { id } = await reopenedOwing();
    const asked = await tipRequest(id, "1.00", { outstanding: "1.00" });
    await expectStillReopened(id, () => press(id, "use-tip", asked), {
      status: 409,
      json: { code: "bill.changed", params: { workingOrderId: id } },
    });
  });

  it("refuses a bill with a dish added at a till since it was last closed, writing nothing", async () => {
    const { id } = await reopenedOwing();
    await receipts.sendDish(partyOf(id), id, box.offerFor("Snack"));
    const { outstanding } = await moneyOf(id);
    const asked = await tipRequest(id, "2.00", { outstanding });
    await expectStillReopened(id, () => press(id, "use-tip", asked), {
      status: 409,
      json: { code: "bill.changed_since_last_close", params: { workingOrderId: id } },
    });
  });

  it("refuses a bill never closed, and a closed one not reopened", async () => {
    const id = await advances.seated("House paella", ["Snack", "2"]);
    const withTip = { method: "card", entry: "reader", tendered: undefined, tip: "2.00" };
    onAdvance.ok(await advances.cash(id, "24.90", { ...withTip, addedTip: "2.00" }));
    const { id: closed, paymentId } = await paidBill();
    await refundedInApp(paymentId, "2.00");
    for (const [billId, code] of [
      [id, "bill.not_reopened"],
      [closed, "bill.not_reopened"],
    ] as const) {
      const before = written(billId);
      expect(await useTip(billId, "2.00")).toMatchObject({
        status: 409,
        json: { code, params: { workingOrderId: billId } },
      });
      expect(written(billId)).toEqual(before);
    }
  });

  it("answers the same request again after it closed the bill, writing no second entry", async () => {
    const { id } = await reopenedOwing();
    const asked = await tipRequest(id, "2.00");
    const first = await press(id, "use-tip", asked);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const closed = written(id);

    const again = await press(id, "use-tip", asked);

    expect(again).toMatchObject({
      status: 200,
      json: { payment: { id: (first.json.payment as { id: string }).id } },
    });
    expect(written(id)).toEqual(closed);
    expect(tipsUsed(id)).toEqual({ payments: [tipUsedBy(200)], givenUp: 200 });
  });

  it("refuses a person who may not take payments, whatever else they may do", async () => {
    const { id } = await reopenedOwing();
    const { cookie } = await sessionHolding(box.venue.db, ["report.view", "sale.rectify"]);
    await expectStillReopened(id, () => useTip(id, "2.00", { cookie }), {
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
    });
  });

  it("refuses a bill that is not on the person's Orders list as not found", async () => {
    const id = await olderPaidBill();
    await expectRefused(id, useTip(id, "2.00"), {
      status: 404,
      json: { code: "working_order.not_found", params: { workingOrderId: id } },
    });
  });

  it("refuses while a waiter is editing the bill, and a request that does not say who was", async () => {
    const { id } = await reopenedOwing();
    const unsaid = await tipRequest(id, "2.00", { expectedEdit: undefined });
    await expectStillReopened(id, () => press(id, "use-tip", unsaid), {
      status: 400,
      json: { code: "management.request_invalid", params: { field: "expectedEdit" } },
    });
    await receipts.draft(partyOf(id), id, box.offerFor("Snack"));
    await expectStillReopened(id, () => useTip(id, "2.00"), {
      status: 409,
      json: { code: "draft.taken_over" },
    });
  });
});

/** What Pay with Cash sends for `amount` into the venue's drawer, unless `more` says otherwise. */
const cashRequest = async (billId: string, amount: string, more: object = {}) => ({
  submissionId: randomUUID(),
  amount,
  drawer: drawerId,
  expectedEdit: await inTx(box.venue, (tx) => readBillEditState(tx, billId)),
  ...more,
});

/** Presses Pay with Cash on the Dashboard. */
const payCash = async (billId: string, amount: string, more?: object, how?: Press) =>
  press(billId, "payments", await cashRequest(billId, amount, more), how);

const paymentIdOf = (answer: { json: Record<string, unknown> }) =>
  (answer.json.payment as { id: string }).id;

/** What the Dashboard's cash on the bill wrote: its payments, where the money went, the openings
 * recorded against the bill's receipt, and each payment's own drawer job. */
const cashTaken = (billId: string) => ({
  payments: box.venue.db.all(sql`select applied, tip, tendered, device_id as device,
      requested_by as by, waiter_float_id as float from bill_payments
    where working_order_id = ${billId} and method = 'cash' and source = 'dashboard' order by rowid`),
  entries: box.venue.db.all(sql`select d.printer_id as drawer, d.kind, d.amount,
      d.device_id as device, d.person_id as by from drawer_entries d
    join bill_payments b on b.id = d.bill_payment_id
    where b.working_order_id = ${billId} and b.source = 'dashboard' order by d.sequence`),
  opens: box.venue.db.all(sql`select o.reason, o.printer_id as drawer, o.device_id as device,
      o.person_id as by from drawer_opens o join sales s on s.id = o.sale_id
    where s.working_order_id = ${billId} order by o.rowid`),
  jobs: box.venue.db.all(sql`select j.kind, j.printer_id as drawer from print_jobs j
    join bill_payments b on b.id = j.id where b.working_order_id = ${billId} order by j.rowid`),
});
/** {@link cashTaken} for payments of `amounts`, in cents, all into the venue's drawer. */
const takenInto = (...amounts: number[]) => {
  const by = cashier.personId;
  const [drawer, device] = [drawerId, null];
  return {
    payments: amounts.map((cents) => ({
      applied: cents,
      tip: 0,
      tendered: cents,
      device,
      by,
      float: null,
    })),
    entries: amounts.map((amount) => ({ drawer, kind: "cash_payment", amount, device, by })),
    opens: amounts.map(() => ({ reason: "cash_sale", drawer, device, by })),
    jobs: amounts.map(() => ({ kind: "drawer", drawer })),
  };
};

const drawerName = () =>
  box.venue.db.get<{ name: string }>(sql`select name from printers where id = ${drawerId}`)!.name;

/** What the Dashboard shows of the drawer for each payment of the bill that names one, by the
 * payment's id. */
const drawersShown = async (billId: string) => {
  const { payments } = (await moneyOf(billId)) as { payments: { id: string; drawer?: unknown }[] };
  return Object.fromEntries(
    payments.flatMap(({ id, drawer }) => (drawer === undefined ? [] : [[id, drawer]])),
  );
};

describe("Pay with Cash on the Dashboard", () => {
  it("takes a part and then the rest, opening the drawer for each, and closes the bill by itself", async () => {
    const { id } = await reopenedOwing();
    const before = papers();

    const part = await payCash(id, "0.50");

    expect(part, JSON.stringify(part.json)).toMatchObject({
      status: 200,
      json: { outcome: "received", balance: { status: "open", outstanding: "1.50" } },
    });
    expect(reopeningsOf(id)).toMatchObject([{ closedAt: null }]);
    expect(cashTaken(id)).toEqual(takenInto(50));

    const rest = await payCash(id, "1.50");

    expect(rest, JSON.stringify(rest.json)).toMatchObject({
      status: 200,
      json: { outcome: "received", balance: { status: "settled", outstanding: "0.00" } },
    });
    expect(cashTaken(id)).toEqual(takenInto(50, 150));
    expect(papers()).toEqual({ ...before, jobs: before.jobs + 2 });
    expect(reopeningOf(id)).toMatchObject({
      how: "unchanged",
      closedBy: cashier.personId,
      filed: null,
    });
  });

  it("answers the same request again after it closed the bill, with no second entry or opening", async () => {
    const { id } = await reopenedOwing();
    const asked = await cashRequest(id, "2.00");
    const first = await press(id, "payments", asked);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const closed = written(id);

    const again = await press(id, "payments", asked);

    expect(again).toMatchObject({ status: 200, json: { payment: { id: paymentIdOf(first) } } });
    expect(written(id)).toEqual(closed);
    expect(cashTaken(id)).toEqual(takenInto(200));
  });

  it("refuses the same request id with another drawer", async () => {
    const { id } = await reopenedOwing();
    const asked = await cashRequest(id, "0.50");
    expect((await press(id, "payments", asked)).status).toBe(200);
    const { id: other } = await receiptPrinter(box.venue, true);
    await expectStillReopened(id, () => press(id, "payments", { ...asked, drawer: other }), {
      status: 409,
      json: { code: "submission.id_reused" },
    });
  });

  it("puts the cash in the named drawer though the person holds a float", async () => {
    const { db } = box.venue;
    const { id } = await reopenedOwing();
    const floatId = randomUUID();
    db.run(sql`insert into waiter_floats (id, person_id, opened_at)
      values (${floatId}, ${cashier.personId}, '2026-09-27T12:00:00.000Z')`);
    try {
      const paid = await payCash(id, "2.00");
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    } finally {
      db.run(sql`update waiter_floats set settled_at = '2026-09-27T12:01:00.000Z',
        settlement_drawer_id = ${drawerId}, first_count = 0, expected_at_settlement = 0
        where id = ${floatId}`);
    }
    expect(cashTaken(id)).toEqual(takenInto(200));
  });

  it("refuses no drawer, and one no till uses, where a till uses a drawer", async () => {
    const { id } = await reopenedOwing();
    const { id: unused } = await receiptPrinter(box.venue, true);
    for (const drawer of [undefined, "none", unused, randomUUID()])
      await expectStillReopened(id, () => payCash(id, "2.00", { drawer }), {
        status: 409,
        json: { code: "drawer.assignment_changed" },
      });
  });

  it("takes cash with no drawer where no till uses one, and then refuses a named one", async () => {
    const { db } = box.venue;
    const { id } = await reopenedOwing();
    const before = papers();
    const { entries } = written(id);
    db.run(sql`update printers set has_cash_drawer = 0 where id = ${drawerId}`);
    try {
      expect(await moneyOf(id)).toMatchObject({ drawers: [] });
      await expectStillReopened(id, () => payCash(id, "2.00"), {
        status: 409,
        json: { code: "drawer.assignment_changed" },
      });
      expect(await payCash(id, "2.00", { drawer: undefined })).toMatchObject({
        status: 200,
        json: { balance: { status: "settled", outstanding: "0.00" } },
      });
    } finally {
      db.run(sql`update printers set has_cash_drawer = 1 where id = ${drawerId}`);
    }
    expect(cashTaken(id)).toEqual({
      payments: takenInto(200).payments,
      entries: [],
      opens: [],
      jobs: [],
    });
    expect(papers()).toEqual(before);
    expect(written(id)).toMatchObject({ entries });
    expect(await drawersShown(id)).toEqual({});
  });

  it("shows each of two payments on a bill its own drawer and what became of opening it", async () => {
    const { db } = box.venue;
    const { id } = await reopenedOwing();
    const bar = await receiptPrinter(box.venue, true);
    const { deviceId } = await seedDevice(db, { capabilities: ["open-cash-drawer"] });
    const assign = (drawer: string | null) =>
      db.run(sql`update devices set cash_drawer_printer_id = ${drawer} where id = ${deviceId}`);
    assign(bar.id);
    try {
      const first = paymentIdOf(await payCash(id, "0.50"));
      const second = paymentIdOf(await payCash(id, "1.50", { drawer: bar.id }));
      const name = drawerName();
      const waiting = { opening: "waiting" };
      expect(await drawersShown(id)).toEqual({
        [first]: { name, ...waiting },
        [second]: { name: bar.name, ...waiting },
      });
      db.run(sql`update print_jobs set status = 'done' where id = ${first}`);
      db.run(sql`update print_jobs set status = 'failed',
        last_error = 'print_job.connection_refused' where id = ${second}`);
      expect(await drawersShown(id)).toEqual({
        [first]: { name, opening: "done" },
        [second]: { name: bar.name, opening: "failed" },
      });
    } finally {
      assign(null);
    }
  });

  it("shows the drawer of cash taken at a till, with nothing about opening it, and none for a typed card", async () => {
    const id = await advances.seated("House paella", ["Snack", "2"]);
    const cash = paymentIdOf(onAdvance.ok(await advances.cash(id, "20.00")));
    const typed = { method: "card", entry: "manual", tendered: undefined };
    const card = paymentIdOf(onAdvance.ok(await advances.cash(id, "6.90", typed)));
    expect(
      box.venue.db.all(sql`select kind, printer_id as drawer from drawer_entries
        where bill_payment_id in (${cash}, ${card}) order by sequence`),
    ).toEqual([
      { kind: "cash_payment", drawer: drawerId },
      { kind: "card_payment", drawer: drawerId },
    ]);
    expect(await drawersShown(id)).toEqual({ [cash]: { name: drawerName() } });
  });

  it("refuses more than is owed, nothing at all, any other way of paying, and a drawer that is no id", async () => {
    const { id } = await reopenedOwing();
    await expectStillReopened(id, () => payCash(id, "2.01"), {
      status: 409,
      json: { code: "bill.allocation_changed" },
    });
    for (const [field, value] of [
      ["amount", "0.00"],
      ["method", "card"],
      ["drawer", 1],
      ["drawer", null],
    ] as const)
      await expectStillReopened(id, () => payCash(id, "2.00", { [field]: value }), {
        status: 400,
        json: { code: "management.request_invalid", params: { field } },
      });
  });

  it("carries on when a card for some of its dishes then fails at a till and they stay apart", async () => {
    const { venue } = box;
    const { id } = await reopenedOwing();
    expect((await payCash(id, "0.50")).status).toBe(200);
    venue.card.stallNextCollect();
    const asked = await torteByReaderBody(venue, id, "4.00");
    const path = `/api/working-orders/${id}/item-payments`;
    const { json } = await send(venue.app, venue.cookie, "POST", path, asked);
    expect(json).toMatchObject({ payment: { outcome: "timeout" } });
    const dishes = json.billId as string;
    const [card] = await paymentRows(venue, dishes);

    // Putting the dishes back is refused, over this limit, so the bill they came from is looked at.
    const cfg = { ...venue.cfg, simplifiedInvoiceLimit: decimal("20.00") };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const deps = { ...venue, admission: testTradingAdmission() };
      await inTx(venue, (tx) => failBillPayment(tx, deps, cfg, card!.id, new Date()));
      expect(warn).toHaveBeenCalledWith("payment.items_put_back_refused", expect.anything());
    } finally {
      warn.mockRestore();
    }

    expect(await paymentRows(venue, dishes)).toMatchObject([{ state: "failed" }]);
    expect(await statusOf(venue, dishes)).toBe("open");
    expect(await moneyOf(id)).toMatchObject({ status: "open", overpaid: "2.50" });
  });

  it("prints the correction at the till whose card for some dishes fails once the rest is paid", async () => {
    const { venue } = box;
    const { id, paymentId } = await paidBill();
    await refundedInApp(paymentId, "4.50");
    expect((await reopen(id)).status).toBe(204);
    expect((await payCash(id, "0.50")).status).toBe(200);
    venue.card.stallNextCollect();
    const asked = await torteByReaderBody(venue, id, "4.00");
    const path = `/api/working-orders/${id}/item-payments`;
    const { json } = await send(venue.app, venue.cookie, "POST", path, asked);
    expect(json).toMatchObject({ payment: { outcome: "timeout" } });
    const [card] = await paymentRows(venue, json.billId as string);

    const cfg = { ...venue.cfg, simplifiedInvoiceLimit: decimal("20.00") };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const deps = { ...venue, admission: testTradingAdmission() };
      await inTx(venue, (tx) => failBillPayment(tx, deps, cfg, card!.id, new Date()));
      expect(warn).toHaveBeenCalledWith("payment.items_put_back_refused", expect.anything());
    } finally {
      warn.mockRestore();
    }

    expect(await paymentRows(venue, json.billId as string)).toMatchObject([{ state: "failed" }]);
    expect(await statusOf(venue, id)).toBe("settled");
    expect(
      venue.db.all(sql`select s.total,
          (select count(*) from invoice_deliveries where sale_id = s.id) as deliveries,
          (select json_group_array(json_object('status', status, 'till', printer_id in
            (select receipt_printer_id from devices where id = ${venue.deviceId})))
            from print_jobs where sale_id = s.id) as jobs
        from sales s where corrects_sale_id = ${await receipts.ownSale(id)}`),
    ).toEqual([{ total: -400, deliveries: 0, jobs: '[{"status":"queued","till":1}]' }]);
  });

  it("refuses a bill with a dish added at a till since it was last closed, writing and opening nothing", async () => {
    const { id } = await reopenedOwing();
    await receipts.sendDish(partyOf(id), id, box.offerFor("Snack"));
    const opens = () => box.venue.db.get(sql`select count(*) as n from drawer_opens`);
    const before = opens();
    await expectStillReopened(id, () => payCash(id, "2.00"), {
      status: 409,
      json: { code: "bill.changed_since_last_close", params: { workingOrderId: id } },
    });
    expect(opens()).toEqual(before);
  });

  it("refuses a bill never closed, and a closed one not reopened", async () => {
    const open = await advances.seated("House paella", ["Snack", "2"]);
    const { id: closed, paymentId } = await paidBill();
    await refundedInApp(paymentId, "2.00");
    for (const billId of [open, closed]) {
      const before = written(billId);
      expect(await payCash(billId, "2.00")).toMatchObject({
        status: 409,
        json: { code: "bill.not_reopened" },
      });
      expect(written(billId)).toEqual(before);
    }
  });

  it("refuses a person who may not take payments, and a bill not on the person's Orders list", async () => {
    const { id } = await reopenedOwing();
    const { cookie } = await sessionHolding(box.venue.db, ["report.view", "sale.rectify"]);
    await expectStillReopened(id, () => payCash(id, "2.00", {}, { cookie }), {
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
    });
    const older = await olderPaidBill();
    await expectRefused(older, payCash(older, "2.00"), {
      status: 404,
      json: { code: "working_order.not_found", params: { workingOrderId: older } },
    });
  });

  it("refuses while a waiter is editing the bill", async () => {
    const { id } = await reopenedOwing();
    await receipts.draft(partyOf(id), id, box.offerFor("Snack"));
    await expectStillReopened(id, () => payCash(id, "2.00"), {
      status: 409,
      json: { code: "draft.taken_over" },
    });
  });
});

/** A bill of three €5.00 plates paid €15.00, €10.00 of it a card deposit with its own receipt and
 * €5.00 by a card with a €5.00 tip, as the till last closed it. */
async function billWithDeposit() {
  const id = await advances.seated("Small plate", "Small plate", "Small plate");
  const deposit = await advances.cardDeposit(id, "10.00", "reader");
  const withTip = { method: "card", entry: "reader", tendered: undefined, tip: "5.00" };
  onAdvance.ok(await advances.cash(id, "5.00", { ...withTip, addedTip: "5.00" }));
  expect(await statusOf(box.venue, id)).toBe("settled");
  const { id: paymentId } = (await onAdvance.balance(id)).payments.find(
    ({ saleId }) => saleId === deposit,
  )!;
  return { id, deposit, paymentId };
}

/** Each way €5.00 of a deposit comes back on a closed bill with no correction naming it. */
const WAITING_REFUNDS = {
  /** A plate is taken off and its €5.00 asked back to the card, which staff record as not refunded
   * and give in cash instead; the card refund goes through once the till has closed the bill. */
  "late card refund": async () => {
    const { venue } = box;
    const { db, backend, clock, cfg, card } = venue;
    const bill = await billWithDeposit();
    onAdvance.ok(await onAdvance.reopen(bill.id));
    await onAdvance.cancel(bill.id, "Small plate");
    const give = (more: object) =>
      refundAsManager(venue, bill.id, bill.paymentId, "5.00", { overpaid: true, ...more });
    card.scriptNextRefund({
      made: "completed",
      answer: { kind: "uncertain", reason: "timeout" },
    });
    onAdvance.ok(await give({}));
    const { id: asked } = db.get<{ id: string }>(
      sql`select id from refunds where sale_id = ${bill.deposit} and state = 'pending'`,
    )!;
    const admission = testTradingAdmission();
    const deps = { admission, db, backend, clock, cfg, refundProviderFor: async () => card };
    try {
      card.scriptLookups({ kind: "none" });
      await attestTenderRefund(deps, asked, "failed", { attestedBy: venue.adminId, note: "No" });
      onAdvance.ok(await give({ cashInstead: true }));
      onAdvance.ok(await pressClose(venue, venue.cookie, bill.id));
      card.scriptLookups(null);
      await recoverCardRefund(deps, asked);
    } finally {
      card.scriptLookups(null);
    }
    expect(
      db.all(sql`select applied_amount as applied from refunds where late_refund_of = ${asked}`),
    ).toEqual([{ applied: 500 }]);
    return bill;
  },
  "refund made in the provider's own app": async () => {
    const bill = await billWithDeposit();
    await refundedInApp(bill.paymentId, "5.00");
    return bill;
  },
};

it.each([
  ["Close bill", reopenedBill, close],
  ["Tip", reopenedOwing, (id: string, how?: Press) => useTip(id, "2.00", how)],
  ["Cash", reopenedOwing, (id: string, how?: Press) => payCash(id, "2.00", {}, how)],
] as const)(
  "refuses %s while the box waits for its time, may not trade, or has a full disk",
  async (_, arrange, act) => {
    const { id } = await arrange();
    const clock = vi
      .spyOn(box.venue.backend, "refuseUntilRecordable")
      .mockRejectedValue(new AppError("clock.unconfirmed", {}));
    try {
      await expectStillReopened(id, () => act(id), {
        status: 409,
        json: { code: "clock.unconfirmed" },
      });
    } finally {
      clock.mockRestore();
    }
    const noTrading = dashboard({ admission: new TradingAdmission() });
    await expectStillReopened(id, () => act(id, { app: noTrading }), {
      status: 409,
      json: { code: "venue.time_zone_not_ready" },
    });
    const full = dashboard({ disk: fullDisk().disk });
    await expectStillReopened(id, () => act(id, { app: full }), {
      status: 507,
      json: { code: "storage.disk_full" },
    });
  },
);

it.each([
  ["cash", "payments", (id: string) => cashRequest(id, "1.00")],
  ["Tip", "use-tip", (id: string) => tipRequest(id, "1.00", { outstanding: "25.00" })],
] as const)(
  "answers the same %s payment again after Close bill left the bill owing, writing nothing more",
  async (_, action, asking) => {
    const { id } = await reopenedLeftUnpaid();
    const asked = await asking(id);
    const first = await press(id, action, asked);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect((await close(id)).status).toBe(204);
    expect(await statusOf(box.venue, id)).toBe("placed");
    const closed = written(id);

    const again = await press(id, action, asked);

    expect(again).toMatchObject({ status: 200, json: { payment: { id: paymentIdOf(first) } } });
    expect(written(id)).toEqual(closed);
  },
);

describe.each(Object.entries(WAITING_REFUNDS))(
  "a bill reopened on the Dashboard while a deposit's %s waits for its correction",
  (_, arrange) => {
    it.each([
      ["Close bill", (id: string) => close(id)],
      [
        "Tip",
        async (id: string) =>
          press(id, "use-tip", await tipRequest(id, "5.00", { outstanding: "5.00" })),
      ],
      ["Cash", (id: string) => payCash(id, "5.00")],
    ])(
      "is refused %s, writing nothing, and the till closes it and prints the correction",
      async (_, pay) => {
        const { id, deposit } = await arrange();
        expect((await reopen(id)).status).toBe(204);
        expect(await onAdvance.balance(id)).toMatchObject({
          outstanding: "5.00",
          tipToUse: "5.00",
        });
        const before = [written(id), reopeningsOf(id)];
        const answer = await pay(id);
        expect.soft([written(id), reopeningsOf(id)]).toEqual(before);
        expect(answer).toMatchObject({
          status: 409,
          json: { code: "bill.changed_since_last_close", params: { workingOrderId: id } },
        });

        const corrections = () =>
          box.venue.db.all<{ total: number; prints: number }>(sql`select total,
          (select count(*) from print_jobs p where p.sale_id = s.id) as prints
          from sales s where corrects_sale_id = ${deposit} order by s.rowid`);
        const filed = corrections();
        onAdvance.ok(await onAdvance.close(id, "print"));
        expect(await statusOf(box.venue, id)).toBe("settled");
        expect(corrections()).toEqual([...filed, { total: -500, prints: 1 }]);
      },
    );
  },
);

describe("what the Dashboard reads of a bill it may reopen", () => {
  it("says whether the bill may be reopened, and who is editing it", async () => {
    const { id } = await paidBill();
    const edit = {
      billId: id,
      editorId: null,
      editorName: null,
      editorVersion: expect.any(Number),
      draftId: null,
      draftRevision: null,
    };
    expect(await moneyOf(id)).toMatchObject({ mayReopen: true, edit });

    expect((await reopen(id)).status).toBe(204);
    expect(await moneyOf(id)).toMatchObject({ mayReopen: false, edit });

    const draft = await receipts.draft(partyOf(id), id, box.offerFor("Snack"));
    expect(await moneyOf(id)).toMatchObject({
      edit: {
        editorId: box.venue.operatorId,
        draftId: draft.id,
        draftRevision: draft.revision,
      },
    });
  });

  it("offers the tip up to what a reopened bill owes, and none before it is reopened", async () => {
    const { id } = await reopenedOwing();
    expect(await moneyOf(id)).toMatchObject({ tipToUse: "2.00", tipAvailable: "2.00" });

    expect((await useTip(id, "0.50")).status).toBe(200);
    expect(await moneyOf(id)).toMatchObject({
      outstanding: "1.50",
      tipToUse: "1.50",
      tipAvailable: "1.50",
    });

    expect((await close(id)).status).toBe(204);
    const closed = await moneyOf(id);
    expect(closed).toMatchObject({ outstanding: "1.50", tips: "1.50" });
    expect(closed).not.toHaveProperty("tipToUse");
    expect(closed).not.toHaveProperty("tipAvailable");
  });

  it("offers no tip while a card payment waits, when the box would refuse it", async () => {
    const { id } = await reopenedOwing();
    await strandedPending(box.venue, id, 100);

    const waiting = await moneyOf(id);

    expect(waiting).toMatchObject({ outstanding: "1.00", tips: "2.00" });
    expect(waiting).not.toHaveProperty("tipToUse");
    const asked = await tipRequest(id, "1.00", { outstanding: "1.00" });
    expect(await press(id, "use-tip", asked)).toMatchObject({
      status: 409,
      json: { code: "order.payment_in_flight" },
    });
  });

  it("does not offer a bill still open at its table", async () => {
    expect(await moneyOf(await advances.seated("Snack"))).toMatchObject({ mayReopen: false });
  });
});
