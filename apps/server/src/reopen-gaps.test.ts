import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { isTipUsed } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { advanceBills } from "./testing/advance-bills.js";
import * as bills from "./testing/bill-venue.js";
import { tenderOf } from "./testing/full-invoice-give-back.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import * as orders from "./testing/order-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { closeUnchanged, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { listCounterWaiting } from "./working-order-counter.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import "./errors.js";

let venue: orders.OrderVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await orders.provisionOrderVenue(db);
  },
});

const { discountDish, refund, closeReopenedByPrint } = settledBillSteps(() => venue);
const { giveBack } = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
const ok = (answer: bills.Answer) => {
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json;
};
const post = async (path: string, body: object) =>
  ok(await bills.send(venue.app, venue.cookie, "POST", `/api/${path}`, body));
const mayReopen = async (billId: string) =>
  ok(await bills.send(venue.app, venue.cookie, "GET", `/api/working-orders/${billId}/reopening`))
    .mayReopen;
const reopen = async (billId: string) => ok(await reopenInPlace(venue, billId));
const receiptOf = (billId: string) =>
  venue.db.get<{ id: string }>(sql`select id from sales where working_order_id = ${billId}`)?.id;
/** The bill's money, the corrections of its receipt, and how many records the venue has filed. */
async function read(billId: string) {
  const { status, total, outstanding, overpaid, tips } = await bills.inTx(venue, (tx) =>
    readBillBalance(tx, billId, { now: new Date() }),
  );
  const corrections = venue.db.all<{ total: number }>(
    sql`select total from sales where corrects_sale_id = ${receiptOf(billId) ?? null}`,
  );
  const filed = bills.fiscalRecordCount(venue);
  const corrected = corrections.map((each) => each.total);
  return { status, total, outstanding, overpaid, tips, corrected, filed };
}
const paidExactly = { status: "settled", outstanding: "0.00", overpaid: "0.00" };

/** Refunds a whole €20.00 meal from its receipt. */
async function refundFromReceipt(billId: string) {
  const saleId = receiptOf(billId)!;
  await giveBack(saleId, "20.00", tenderOf(venue, saleId, "card"));
}

async function refundOnReopenedBill(billId: string, paymentId: string) {
  await reopen(billId);
  ok(await discountDish(billId, "Octopus", "20.00"));
  ok(await refund(billId, paymentId, "20.00", { overpaid: true }));
  await closeReopenedByPrint(billId);
}

it.each([
  ["from its receipt", refundFromReceipt],
  ["on the reopened bill", refundOnReopenedBill],
])(
  "reopens a bill whose whole meal was refunded %s while it holds a tip, and not once the tip has gone back, filing nothing",
  async (_, refundMeal) => {
    const { tabId } = await bills.seatedWith(venue, "Octopus");
    const how = { method: "card", tip: "3.00" } as const;
    const paymentId = await bills.takeContribution(venue, tabId, "20.00", how);
    await refundMeal(tabId, paymentId);
    const closed = await read(tabId);
    expect(closed).toMatchObject({
      ...paidExactly,
      total: "0.00",
      tips: "3.00",
      corrected: [-2000],
    });

    expect(await mayReopen(tabId)).toBe(true);
    await reopen(tabId);
    expect(await read(tabId)).toMatchObject({ outstanding: "0.00", overpaid: "0.00" });
    ok(await refund(tabId, paymentId, "0.00", { tip: "3.00" }));
    ok(await closeUnchanged(venue, tabId));

    expect(await read(tabId)).toEqual({ ...closed, tips: "0.00" });
    expect(await mayReopen(tabId)).toBe(false);
    expect((await reopenInPlace(venue, tabId)).json.code).toBe("bill.closed_at_zero");
  },
);

/** A €30.00 table whose guest paid €20.00 by card, with a €27.00 tip, on their own receipt. */
async function ownReceiptWithTip() {
  const { tabId } = await bills.seatedWith(venue, "Octopus", "Croquettes");
  const how = { method: "card", tip: "27.00", ownReceipt: true } as const;
  return { tabId, ownId: await bills.takeContribution(venue, tabId, "20.00", how) };
}

it("gives back the tip alone of a guest's own receipt, before the bill is paid and once it is reopened, filing nothing", async () => {
  const open = await ownReceiptWithTip();
  const owing = await read(open.tabId);
  ok(await refund(open.tabId, open.ownId, "0.00", { tip: "27.00" }));
  expect(await read(open.tabId)).toEqual({ ...owing, tips: "0.00" });

  const { tabId, ownId } = await ownReceiptWithTip();
  await bills.takeContribution(venue, tabId, "10.00");
  const closed = await read(tabId);
  expect(closed).toMatchObject({ ...paidExactly, total: "30.00", tips: "27.00", corrected: [] });
  await reopen(tabId);
  const reopened = await read(tabId);
  for (const [applied, tip, code] of [
    ["5.00", "0.00", "advance.taken_off_final_invoice"],
    ["20.00", "27.00", "advance.taken_off_final_invoice"],
    ["0.00", "27.01", "bill.refund_exceeds_payment"],
  ] as const)
    expect((await refund(tabId, ownId, applied, { tip })).json.code).toBe(code);
  expect(await read(tabId)).toEqual(reopened);

  ok(await refund(tabId, ownId, "0.00", { tip: "27.00" }));
  ok(await closeUnchanged(venue, tabId));
  expect(await read(tabId)).toEqual({ ...closed, tips: "0.00" });
});

it("gives back 24.00 of a 27.00 tip on a guest's own receipt, keeping 3.00, then no more than what is left", async () => {
  const { tabId, ownId } = await ownReceiptWithTip();
  await bills.takeContribution(venue, tabId, "10.00");
  const closed = await read(tabId);
  await reopen(tabId);
  const submissionId = randomUUID();
  const back = () => refund(tabId, ownId, "0.00", { tip: "24.00", submissionId });
  const given = ok(await back()).refund;
  expect(ok(await back()).refund).toEqual(given);
  expect((await refund(tabId, ownId, "0.00", { tip: "3.01" })).json).toMatchObject({
    code: "bill.refund_exceeds_payment",
    params: { tip: "3.00" },
  });
  ok(await closeUnchanged(venue, tabId));
  expect(await read(tabId)).toEqual({ ...closed, tips: "3.00" });

  await reopen(tabId);
  ok(await refund(tabId, ownId, "0.00", { tip: "1.00" }));
  ok(await closeUnchanged(venue, tabId));
  expect(await read(tabId)).toEqual({ ...closed, tips: "2.00" });
});

it("takes 5.00 off a Counter order paid and not handed over, which then waits at the Counter again and is handed over", async () => {
  const billId = await orders.placedIssuedBill(venue, "Octopus");
  ok(await orders.collect(venue, billId, "20.00"));
  const waiting = async () =>
    (await listCounterWaiting(venue))
      .filter(({ id }) => id === billId)
      .map(({ status, canHandOver, total }) => ({ status, canHandOver, total }));
  expect(await waiting()).toEqual([{ status: "settled", canHandOver: true, total: "20.00" }]);
  const { filed } = await read(billId);

  expect(await mayReopen(billId)).toBe(true);
  await reopen(billId);
  ok(await discountDish(billId, "Octopus", "5.00"));
  const { id } = venue.db.get<{ id: string }>(
    sql`select id from bill_payments where working_order_id = ${billId}`,
  )!;
  ok(await refund(billId, id, "5.00", { overpaid: true }));
  await closeReopenedByPrint(billId);

  expect(await read(billId)).toEqual({
    ...paidExactly,
    total: "15.00",
    tips: "0.00",
    corrected: [-500],
    filed: filed + 1,
  });
  expect(await waiting()).toEqual([{ status: "settled", canHandOver: true, total: "15.00" }]);
  await post(`orders/${billId}/collect`, { submissionId: randomUUID() });
  expect(await waiting()).toEqual([]);
});

const byCard = (entry: "reader" | "manual") => async () => {
  const { tabId } = await bills.seatedWith(venue, "Octopus");
  const { payment } = await post(`working-orders/${tabId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    method: "card",
    entry,
    amount: "20.00",
    applied: "20.00",
    tip: "30.00",
    addedTip: "30.00",
  });
  return [tabId, (payment as { id: string }).id] as const;
};

/** A closed €20.00 meal whose payment holds a €30.00 tip. */
const closedWithTip = {
  reader: byCard("reader"),
  terminal: byCard("manual"),
  /** €50.00 in cash, €30.00 of it kept as a tip once the bill came to €20.00. */
  async cash() {
    const { tabId } = await bills.seatedWith(venue, "Octopus", "Red wine bottle");
    const paymentId = await bills.takeContribution(venue, tabId, "50.00");
    await reopen(tabId);
    ok(await discountDish(tabId, "Red wine bottle", "30.00"));
    await post(`working-orders/${tabId}/overpaid/keep-as-tip`, {
      submissionId: randomUUID(),
      overpaid: "30.00",
    });
    await closeReopenedByPrint(tabId);
    return [tabId, paymentId] as const;
  },
};

/** The refunds that gave money back, leaving out a tip used to pay the bill. */
const refundsOf = (billId: string) =>
  venue.db
    .all<{ method: string; applied: number; tip: number; fingerprint: string }>(
      sql`select method, applied_amount as applied, tip_amount as tip, fingerprint from refunds
        where sale_id in (select id from sales where working_order_id = ${billId})`,
    )
    .filter((row) => !isTipUsed(row))
    .map(({ method, applied, tip }) => ({ method, applied, tip }));

it.each(["reader", "terminal", "cash"] as const)(
  "gives back 27.00 of a 20.00 meal with a 30.00 tip the next day, by %s, and keeps 3.00 as the tip once the bill is paid again",
  async (how) => {
    const [tabId, paymentId] = await closedWithTip[how]();
    const closed = await read(tabId);
    expect(closed).toMatchObject({ ...paidExactly, total: "20.00", tips: "30.00" });
    const app = venue.appAt(clockAtIso(new Date(Date.now() + 86_400_000).toISOString()));
    const approver = { personId: venue.adminId, pin: "1234" };
    ok(await reopenInPlace(venue, tabId, { app, approver }));
    const more = { app, ...(how === "terminal" && { manualConfirmed: true }) };
    const back = (applied: string, tip: string, submissionId = randomUUID()) =>
      refund(tabId, paymentId, applied, { ...more, tip, submissionId });

    const sent = randomUUID();
    const given = ok(await back("20.00", "7.00", sent)).refund;
    expect(ok(await back("20.00", "7.00", sent)).refund).toEqual(given);
    const method = how === "cash" ? "cash" : "card";
    expect(refundsOf(tabId)).toEqual([{ method, applied: 2000, tip: 700 }]);
    const owing = { status: "open", outstanding: "20.00", overpaid: "0.00", tips: "23.00" };
    expect(await read(tabId)).toMatchObject(owing);
    expect(await back("0.00", "23.01")).toMatchObject({
      status: 422,
      json: { code: "bill.refund_exceeds_payment", params: { applied: "0.00", tip: "23.00" } },
    });

    ok(
      await bills.send(app, venue.cookie, "POST", `/api/working-orders/${tabId}/use-tip`, {
        submissionId: randomUUID(),
        amount: "20.00",
        outstanding: "20.00",
        expectedEdit: await bills.inTx(venue, (tx) => readBillEditState(tx, tabId)),
        shownInvoice: null,
      }),
    );
    expect(await read(tabId)).toEqual({ ...closed, tips: "3.00" });
    const { id: paper } = venue.db.get<{ id: string }>(
      sql`select id from sales where ${receiptOf(tabId)!} in (id, corrects_sale_id) order by rowid desc`,
    )!;
    const { payments } = await bills.inTx(venue, (tx) =>
      readTransactionReceipt(venue.backend, tx, venue.cfg, saleId(paper)),
    );
    const refunds = [{ method, amount: "20.00", tip: "7.00" }];
    expect(payments).toEqual([
      expect.objectContaining({ method, amount: "23.00", tip: "3.00", refunds }),
    ]);
    expect(refundsOf(tabId)).toHaveLength(1);
  },
);
