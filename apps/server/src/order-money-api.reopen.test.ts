import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { TrustedClock } from "@waitron/fiscal";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError, decimal } from "@waitron/shared";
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

const { advances, onAdvance, receipts, settled, partyOf } = dayCloseReopenedSteps(() => box);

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
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() - 3 * 86_400_000);
    let id: string;
    try {
      ({ id } = await paidBill());
    } finally {
      vi.useRealTimers();
    }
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
    let bavail = 0;
    const disk = createDiskFullState({
      dir: "/unused",
      now: () => new Date(),
      log: () => {},
      statfs: async () => ({ bavail, frsize: 1 }),
    });
    disk.noteRefused();
    await expectRefused(id, reopen(id, { app: dashboard({ disk }) }), {
      status: 507,
      json: { code: "storage.disk_full" },
    });
    bavail = Number.MAX_SAFE_INTEGER;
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
