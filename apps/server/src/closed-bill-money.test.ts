import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { refunds as refundTable, sales, tenders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { closedBillMoney, refundsOfPayments } from "./closed-bill-money.js";
import { billRefundFields } from "./testing/bill-payment-fixture.js";
import { inTx, seatedWith, send, statusOf, type Answer } from "./testing/bill-venue.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { reasonIdOf } from "./testing/cancel-line.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import {
  billRevisionOf,
  dishesOf,
  payByCard,
  printed,
  reopenInPlace,
} from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let venue: OrderVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, (tx) => offerProducts(tx, { zone: "tables" }));
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

/** A table's bill of one bottle of red wine (€30), served and printed; its id. */
async function printedWine(): Promise<string> {
  return (await printed(venue, await seatedWith(venue, "Red wine bottle"))).tabId;
}

/** A card payment taken at the reader of `applied` with a tip of `tip`; its id. */
async function payByCardWithTip(billId: string, applied: string, tip: string): Promise<string> {
  const paid = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: applied,
      method: "card",
      entry: "reader",
      addedTip: tip,
      applied,
      tip,
    },
  );
  ok(paid);
  return (paid.json.payment as { id: string }).id;
}

/** A refund, completed unless `state` says otherwise, of `applied` and `tip` cents through the tender the bill's sale took for
 * `paymentId`. */
async function refundThroughTender(
  paymentId: string,
  applied: number,
  tip = 0,
  state: "completed" | "failed" = "completed",
): Promise<void> {
  await inTx(venue, async (tx) => {
    const [tender] = await tx
      .select({ id: tenders.id, saleId: tenders.saleId })
      .from(tenders)
      .where(eq(tenders.billPaymentId, paymentId));
    await tx.insert(refundTable).values({
      saleId: tender!.saleId,
      tenderId: tender!.id,
      ...billRefundFields(tx, venue.cfg.nodeId, paymentId),
      submissionId: randomUUID(),
      fingerprint: "f",
      appliedAmount: applied,
      tipAmount: tip,
      reason: "error",
      authorizedBy: venue.operatorId,
      requestedBy: venue.operatorId,
      source: venue.cfg.origin.source,
      deviceId: venue.cfg.origin.deviceId,
      state,
      ...(state === "completed"
        ? { completedAt: new Date().toISOString() }
        : { failedAt: new Date().toISOString() }),
    });
  });
}

/** Reopens the bill, takes €9.50 off its wine, and closes it again with Print the bill. */
async function lowerTo2050(billId: string): Promise<void> {
  ok(await reopenInPlace(venue, billId));
  const wine = (await dishesOf(venue, billId)).find((row) => row.name === "Red wine bottle")!;
  ok(
    await send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
      submissionId: randomUUID(),
      expectedRevision: await billRevisionOf(venue, billId),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      lineId: wine.id,
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, REASONS.house)),
      action: "discount_amount",
      amount: "9.50",
      note: null,
    }),
  );
  ok(
    await send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
      how: "print",
      expectedRevision: await billRevisionOf(venue, billId),
    }),
  );
}

const balanceOf = (billId: string) =>
  inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() }));

describe("a closed bill's money", () => {
  it("lists a refund through the tender under its payment, and the bill then owes it", async () => {
    const billId = await printedWine();
    const paymentId = await payByCard(venue, billId, "30.00");
    expect(await statusOf(venue, billId)).toBe("settled");

    await refundThroughTender(paymentId, 1000);

    expect((await inTx(venue, (tx) => closedBillMoney(tx, [billId]))).get(billId)).toEqual({
      kept: 2000,
      owed: 1000,
    });
    const listed = await inTx(venue, (tx) => refundsOfPayments(tx, [paymentId]));
    expect(listed.map((refund) => [refund.paymentId, refund.appliedAmount])).toEqual([
      [paymentId, 1000],
    ]);
    const balance = await balanceOf(billId);
    expect(balance).toMatchObject({
      status: "settled",
      total: "30.00",
      received: "20.00",
      outstanding: "10.00",
      overpaid: "0.00",
    });
    expect(balance.payments[0]!.refunds).toEqual([
      expect.objectContaining({ paymentId, appliedAmount: "10.00", state: "completed" }),
    ]);
    expect(balance.payments[0]!.refundable).toEqual({ applied: "20.00", tip: "0.00" });
  });

  it("shows a paid bill reopened and closed lower overpaid by the difference", async () => {
    const billId = await printedWine();
    const paymentId = await payByCard(venue, billId, "30.00");

    await lowerTo2050(billId);

    expect(await statusOf(venue, billId)).toBe("settled");
    expect((await inTx(venue, (tx) => closedBillMoney(tx, [billId]))).get(billId)).toEqual({
      kept: 3000,
      owed: -950,
    });
    const balance = await balanceOf(billId);
    expect(balance).toMatchObject({ total: "20.50", outstanding: "-9.50", overpaid: "9.50" });
    const [payment] = balance.payments;
    expect(payment!.id).toBe(paymentId);
    expect(payment!.refundableWithoutOwing).toBe("9.50");
  });

  it("lets a paid bill's card give back only its tip without owing", async () => {
    const billId = await printedWine();
    await payByCardWithTip(billId, "30.00", "3.00");

    const balance = await balanceOf(billId);

    expect(balance).toMatchObject({ status: "settled", outstanding: "0.00", overpaid: "0.00" });
    expect(balance.payments[0]).toMatchObject({
      refundable: { applied: "30.00", tip: "3.00" },
      refundableWithoutOwing: "3.00",
    });
  });

  it("counts a tip given back through the tender out of the bill's tips as well as the payment's", async () => {
    const billId = await printedWine();
    const paymentId = await payByCardWithTip(billId, "30.00", "3.00");
    await refundThroughTender(paymentId, 0, 300, "failed");
    await refundThroughTender(paymentId, 0, 300);

    const balance = await balanceOf(billId);

    expect(balance).toMatchObject({ status: "settled", outstanding: "0.00", tips: "0.00" });
    expect(balance.payments[0]).toMatchObject({
      refundable: { applied: "30.00", tip: "0.00" },
      refundableWithoutOwing: "0.00",
    });
  });

  it("refuses to move a payment the bill's sale took as a tender", async () => {
    const billId = await printedWine();
    await payByCard(venue, billId, "30.00");

    const [payment] = (await balanceOf(billId)).payments;

    expect(payment!.move).toEqual({ refusal: "bill.payment_settled" });
  });

  it("leaves a payment on an open bill free to move", async () => {
    const { tabId } = await seatedWith(venue, "Red wine bottle");
    await payByCard(venue, tabId, "10.00");

    const [payment] = (await balanceOf(tabId)).payments;

    expect(payment!.move).toEqual({ allowed: true });
    expect(payment!.refundable).toEqual({ applied: "10.00", tip: "0.00" });
  });

  it("answers nothing for a bill with no sale", async () => {
    const { tabId } = await seatedWith(venue, "Red wine bottle");
    const [sale] = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, tabId)),
    );
    expect(sale).toBeUndefined();

    expect((await inTx(venue, (tx) => closedBillMoney(tx, [tabId]))).has(tabId)).toBe(false);
  });
});
