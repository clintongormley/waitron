import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { TrustedClock } from "@waitron/fiscal";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError, decimal, jobOrigin } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { refuseChangedSinceLastClose } from "./bill-reopen-actions.js";
import { createDiskFullState, type DiskFullState } from "./disk-full-state.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { mountOrdersApi } from "./orders-api.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { fiscalRecordCount, inTx, send, statusOf } from "./testing/bill-venue.js";
import { compWholeBill } from "./testing/cancel-line.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { sessionHolding } from "./testing/session-holding.js";
import { billRevisionOf } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { TradingAdmission } from "./trading-admission.js";

let box: AdvanceVenue;
let cashier: { cookie: string; personId: string };
let corrector: { cookie: string; personId: string };

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
  setup: async (db) => {
    box = await provisionDayCloseVenue(db);
    cashier = await sessionHolding(db, ["payment.take"]);
    corrector = await sessionHolding(db, ["payment.take", "sale.rectify"]);
  },
});

const { advances, onAdvance, receipts, settled, partyOf, reopeningOf } = dayCloseReopenedSteps(
  () => box,
);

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
  ...box.venue.db.get<object>(sql`select (select count(*) from sales) as sales,
    (select count(*) from print_jobs) as jobs,
    (select count(*) from invoice_deliveries) as deliveries`),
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

/** What Pay with Tip sends for `amount` of the €2.00 owed, unless `more` says otherwise. */
const tipRequest = async (billId: string, amount: string, more: object = {}) => ({
  submissionId: randomUUID(),
  amount,
  outstanding: "2.00",
  expectedEdit: await inTx(box.venue, (tx) => readBillEditState(tx, billId)),
  ...more,
});

/** Presses Pay with Tip on the Dashboard. */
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

  it("refuses while the box waits for its time, may not trade, or has a full disk", async () => {
    const { id } = await reopenedBill();
    const clock = vi
      .spyOn(box.venue.backend, "refuseUntilRecordable")
      .mockRejectedValue(new AppError("clock.unconfirmed", {}));
    try {
      await expectStillReopened(id, () => close(id), {
        status: 409,
        json: { code: "clock.unconfirmed" },
      });
    } finally {
      clock.mockRestore();
    }
    const noTrading = dashboard({ admission: new TradingAdmission() });
    await expectStillReopened(id, () => close(id, { app: noTrading }), {
      status: 409,
      json: { code: "venue.time_zone_not_ready" },
    });
    await expectStillReopened(id, () => close(id, { app: dashboard({ disk: fullDisk().disk }) }), {
      status: 507,
      json: { code: "storage.disk_full" },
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
      [id, "working_order.not_settled"],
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

  it("refuses while the box waits for its time, may not trade, or has a full disk", async () => {
    const { id } = await reopenedOwing();
    const clock = vi
      .spyOn(box.venue.backend, "refuseUntilRecordable")
      .mockRejectedValue(new AppError("clock.unconfirmed", {}));
    try {
      await expectStillReopened(id, () => useTip(id, "2.00"), {
        status: 409,
        json: { code: "clock.unconfirmed" },
      });
    } finally {
      clock.mockRestore();
    }
    const noTrading = dashboard({ admission: new TradingAdmission() });
    await expectStillReopened(id, () => useTip(id, "2.00", { app: noTrading }), {
      status: 409,
      json: { code: "venue.time_zone_not_ready" },
    });
    const full = dashboard({ disk: fullDisk().disk });
    await expectStillReopened(id, () => useTip(id, "2.00", { app: full }), {
      status: 507,
      json: { code: "storage.disk_full" },
    });
  });
});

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

  it("does not offer a bill still open at its table", async () => {
    expect(await moneyOf(await advances.seated("Snack"))).toMatchObject({ mayReopen: false });
  });
});
