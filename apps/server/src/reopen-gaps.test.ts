import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { readBillBalance } from "./bill-balance.js";
import * as bills from "./testing/bill-venue.js";
import { ask, giveBackBody, tenderOf } from "./testing/full-invoice-give-back.js";
import * as orders from "./testing/order-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { billRevisionOf, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { listCounterWaiting } from "./working-order-counter.js";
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
const closeUnchanged = async (billId: string) =>
  post(`working-orders/${billId}/close-reopened`, {
    how: "unchanged",
    expectedRevision: await billRevisionOf(venue, billId),
  });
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
  const [reason] = await bills.inTx(venue, (tx) => listAdjustmentReasons(tx));
  const asked = ask("goodwill", "20.00", { way: tenderOf(venue, saleId, "card") });
  await post(`transactions/${saleId}/give-back`, {
    ...(await giveBackBody(venue, venue.cookie, saleId, asked, reason!.id)),
    override: { personId: venue.adminId, pin: "1234" },
  });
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
    await closeUnchanged(tabId);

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
  await closeUnchanged(tabId);
  expect(await read(tabId)).toEqual({ ...closed, tips: "0.00" });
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
