import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { printJobs, readVenueClock, refunds, withTransaction } from "@waitron/db";
import { AppError, businessDayAt, businessDayBounds } from "@waitron/shared";
import type { ProviderCapabilities } from "@waitron/payments";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { asBillRefundRefusal } from "./settled-bill-payable.js";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  statusOf,
  tabWith,
  takeContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { expectRepeated } from "./testing/give-back-repeat.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { billRevisionOf, reopenInPlace } from "./testing/split-after-print-fixture.js";
import "./errors.js";

// What a refund of a settled bill's payment is held to (plan Task 4a.2): the payment's own amount,
// the overpaid amount, the provider's abilities, the bill's status and money still moving on it.
let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

const { pay, refund, settledCardBill, settledTwoCardBill, owingTen, tenderOf, tenderRefundsOf } =
  settledBillSteps(() => venue);

/** A €30.00 card bill settled, reopened, a €10.00 dish cancelled and closed again, so it is
 * overpaid €10.00. */
async function overpaidTen() {
  const bill = await settledCardBill();
  const receiptPrinting = (on: boolean) => {
    venue.db.run(
      sql`update device_profiles set capabilities = ${
        on
          ? sql`json_insert(capabilities, '$[#]', 'print-receipt')`
          : sql`(select json_group_array(value) from json_each(capabilities) where value <> 'print-receipt')`
      } where name = 'Counter till'`,
    );
  };
  receiptPrinting(true);
  onTestFinished(() => receiptPrinting(false));
  expect((await reopenInPlace(venue, bill.tabId)).status).toBe(200);
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, bill.tabId, 2)).status).toBe(200);
  const closed = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${bill.tabId}/close-reopened`,
    { how: "print", expectedRevision: await billRevisionOf(venue, bill.tabId) },
  );
  expect(closed.status, JSON.stringify(closed.json)).toBe(200);
  expect(await inTx(venue, (tx) => readBillBalance(tx, bill.tabId, { now: null }))).toMatchObject({
    status: "settled",
    total: "20.00",
    overpaid: "10.00",
  });
  return bill;
}

describe("the limits on a refund of a settled bill's payment", () => {
  it("refuses more than the card's €30, in money or in tip, and gives back exactly €30, leaving it owing €30", async () => {
    const { tabId, cardId } = await settledCardBill();

    for (const [applied, tip] of [
      ["30.01", "0.00"],
      ["30.00", "0.01"],
    ]) {
      expect(await refund(tabId, cardId, applied!, { tip })).toEqual({
        status: 422,
        json: {
          code: "bill.refund_exceeds_payment",
          params: { paymentId: cardId, applied: "30.00", tip: "0.00" },
        },
      });
    }
    expect(tenderRefundsOf(tabId)).toEqual([]);
    expect(await refund(tabId, cardId, "30.00")).toMatchObject({
      status: 200,
      json: { balance: { status: "settled", outstanding: "30.00" } },
    });
  });

  it("gives back as overpaid exactly what a bill closed lower was overpaid, and refuses a cent more", async () => {
    const { tabId, cardId } = await overpaidTen();

    expect(await refund(tabId, cardId, "10.01", { overpaid: true })).toEqual({
      status: 409,
      json: {
        code: "bill.overpaid_changed",
        params: { workingOrderId: tabId, overpaid: "10.00" },
      },
    });
    expect(tenderRefundsOf(tabId)).toEqual([]);
    expect(await refund(tabId, cardId, "10.00", { overpaid: true })).toMatchObject({
      status: 200,
      json: {
        refund: { state: "completed", appliedAmount: "10.00" },
        balance: { status: "settled", outstanding: "0.00", overpaid: "0.00" },
      },
    });
  });

  it("answers an overpaid refund sent again after the box's language changed with the first", async () => {
    const { tabId, cardId } = await overpaidTen();
    const submissionId = randomUUID();
    const first = await refund(tabId, cardId, "10.00", { overpaid: true, submissionId });
    expect(first).toMatchObject({ status: 200, json: { refund: { state: "completed" } } });

    const again = await refund(tabId, cardId, "10.00", {
      overpaid: true,
      submissionId,
      app: venue.appWith({ locale: "en-GB" }),
    });

    expectRepeated(again, first);
    expect(tenderRefundsOf(tabId)).toHaveLength(1);
  });

  it("refuses a part refund to a card whose provider cannot take one, writing nothing", async () => {
    const { tabId, cardId } = await settledCardBill();
    const card = venue.card as { capabilities: ProviderCapabilities };
    const capabilities = card.capabilities;
    card.capabilities = { partialRefund: false };
    onTestFinished(() => {
      card.capabilities = capabilities;
    });
    const calls = venue.card.refundCalls.length;

    const answer = await refund(tabId, cardId, "10.00");

    expect(answer).toEqual({
      status: 400,
      json: {
        code: "tender.refund_unavailable",
        params: { tenderId: (await tenderOf(cardId)).id },
      },
    });
    expect(tenderRefundsOf(tabId)).toEqual([]);
    expect(venue.card.refundCalls).toHaveLength(calls);
  });

  it("refuses a refund on an abandoned bill", async () => {
    const tabId = await tabWith(venue, "Croquettes");
    const cashId = await pay(tabId, "cash", "5.00");
    expect((await refund(tabId, cashId, "5.00")).status).toBe(200);
    const abandoned = await send(
      venue.app,
      venue.cookie,
      "DELETE",
      `/api/working-orders/${tabId}`,
      {
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
      },
    );
    expect(abandoned.status, JSON.stringify(abandoned.json)).toBe(200);
    expect(await statusOf(venue, tabId)).toBe("abandoned");
    const refundsBefore = await venue.db.$count(refunds);

    expect(await refund(tabId, cashId, "1.00")).toEqual({
      status: 409,
      json: { code: "working_order.not_open", params: { workingOrderId: tabId } },
    });
    expect(await venue.db.$count(refunds)).toBe(refundsBefore);
  });
});

describe("a refund of a settled bill while money on it is moving", () => {
  it("answers a refund its tender finds pending as the bill's refund in progress", () => {
    const bill = { workingOrderId: randomUUID(), paymentId: randomUUID() };
    const refused = asBillRefundRefusal(
      new AppError("tender.refund_in_progress", { tenderId: randomUUID() }),
      bill,
    );

    expect(refused).toBeInstanceOf(AppError);
    expect(refused).toMatchObject({
      code: "bill.refund_in_progress",
      params: { workingOrderId: bill.workingOrderId },
    });
    const unavailable = new AppError("tender.refund_unavailable", { tenderId: randomUUID() });
    expect(asBillRefundRefusal(unavailable, bill)).toBe(unavailable);
  });

  it("refuses a second refund of a card whose first is still pending", async () => {
    const { tabId, cardId } = await settledCardBill();
    venue.card.scriptNextRefund({ made: "pending", answer: "made" });
    expect(await refund(tabId, cardId, "5.00")).toMatchObject({
      status: 200,
      json: { refund: { state: "pending" } },
    });

    expect(await refund(tabId, cardId, "5.00")).toEqual({
      status: 409,
      json: { code: "bill.refund_in_progress", params: { workingOrderId: tabId } },
    });
    expect(tenderRefundsOf(tabId)).toHaveLength(1);
  });

  it("refuses refunding card B while card A's refund is still pending", async () => {
    const { tabId, cardA, cardB } = await settledTwoCardBill();
    venue.card.scriptNextRefund({ made: "pending", answer: "made" });
    expect(await refund(tabId, cardA, "5.00")).toMatchObject({
      status: 200,
      json: { refund: { state: "pending" } },
    });

    expect(await refund(tabId, cardB, "5.00")).toEqual({
      status: 409,
      json: { code: "bill.refund_in_progress", params: { workingOrderId: tabId } },
    });
    expect(tenderRefundsOf(tabId)).toHaveLength(1);
  });

  it("refuses a refund while a card taking what it owes, once reopened, is pending", async () => {
    const { tabId, cardId } = await owingTen();
    expect((await reopenInPlace(venue, tabId)).status).toBe(200);
    venue.card.stallNextCollect();
    expect(
      (
        await send(venue.app, venue.cookie, "POST", `/api/working-orders/${tabId}/payments`, {
          submissionId: randomUUID(),
          kind: "contribution",
          amount: "10.00",
          method: "card",
          entry: "reader",
          applied: "10.00",
          tip: "0.00",
        })
      ).json,
    ).toMatchObject({ outcome: "timeout" });
    const refusal = { code: "order.payment_in_flight", params: { workingOrderId: tabId } };

    expect(await refund(tabId, cardId, "5.00")).toEqual({ status: 409, json: refusal });
    expect(tenderRefundsOf(tabId)).toHaveLength(1);
  });
});

describe("money on a closed bill a refund left owing €10", () => {
  const post = (tabId: string, path: string, body: object) =>
    send(venue.app, venue.cookie, "POST", `/api/working-orders/${tabId}/${path}`, body);
  const paymentsOf = (tabId: string) =>
    venue.db.all(sql`select * from bill_payments where working_order_id = ${tabId} order by id`);

  it("refuses cash, a card, their previews and Tip, taking nothing", async () => {
    const { tabId } = await seatedWith(venue, "Octopus", "Croquettes");
    const cardId = await takeContribution(venue, tabId, "30.00", { method: "card", tip: "10.00" });
    expect(await refund(tabId, cardId, "10.00")).toMatchObject({
      status: 200,
      json: { balance: { status: "settled", outstanding: "10.00" } },
    });
    const before = [paymentsOf(tabId), tenderRefundsOf(tabId), venue.card.collectCalls.length];
    const refusal = {
      status: 409,
      json: { code: "working_order.not_open", params: { workingOrderId: tabId } },
    };
    const asked = { kind: "contribution", amount: "10.00" };

    for (const how of [
      { method: "cash", tendered: "10.00" },
      { method: "card", entry: "reader" },
      { method: "card", entry: "manual" },
    ]) {
      const ask = { ...asked, ...how };
      expect(await post(tabId, "payments/preview", ask)).toEqual(refusal);
      const sent = { ...ask, submissionId: randomUUID(), applied: "10.00", tip: "0.00" };
      expect(await post(tabId, "payments", sent)).toEqual(refusal);
    }
    const tip = { submissionId: randomUUID(), amount: "10.00", outstanding: "10.00" };
    const expectedEdit = await inTx(venue, (tx) => readBillEditState(tx, tabId));
    expect(await post(tabId, "use-tip", { ...tip, expectedEdit, shownInvoice: null })).toEqual(
      refusal,
    );

    expect([paymentsOf(tabId), tenderRefundsOf(tabId), venue.card.collectCalls.length]).toEqual(
      before,
    );
  });

  it("answers the payment that closed it, sent again, with that payment, taking nothing", async () => {
    const { tabId } = await seatedWith(venue, "Octopus", "Croquettes");
    const sent = {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "30.00",
      method: "card",
      entry: "reader",
      applied: "30.00",
      tip: "0.00",
    };
    const first = await post(tabId, "payments", sent);
    expect(first).toMatchObject({ status: 200, json: { balance: { status: "settled" } } });
    expect(first.json).toHaveProperty("invoice");
    const { id } = first.json.payment as { id: string };
    expect((await refund(tabId, id, "10.00")).status).toBe(200);
    const before = [paymentsOf(tabId), venue.card.collectCalls.length];

    const again = await post(tabId, "payments", sent);
    expect(again).toMatchObject({
      status: 200,
      json: {
        outcome: "received",
        payment: { id },
        balance: { status: "settled", outstanding: "10.00" },
      },
    });
    expect(again.json).not.toHaveProperty("invoice");

    expect([paymentsOf(tabId), venue.card.collectCalls.length]).toEqual(before);
  });
});

describe("Pay on a reopened bill a refund left owing €10", () => {
  it("refuses €10.01 and takes exactly €10.00", async () => {
    const { tabId } = await owingTen();
    expect((await reopenInPlace(venue, tabId)).status).toBe(200);
    const paymentsBefore = venue.db.all(
      sql`select id from bill_payments where working_order_id = ${tabId}`,
    );
    const take = (amount: string) =>
      send(venue.app, venue.cookie, "POST", `/api/working-orders/${tabId}/payments`, {
        submissionId: randomUUID(),
        kind: "contribution",
        amount,
        method: "cash",
        tendered: amount,
        applied: amount,
        tip: "0.00",
      });

    expect(await take("10.01")).toMatchObject({
      status: 409,
      json: {
        code: "bill.allocation_changed",
        params: { workingOrderId: tabId, preview: { applied: "10.00", change: "0.01" } },
      },
    });
    expect(
      venue.db.all(sql`select id from bill_payments where working_order_id = ${tabId}`),
    ).toEqual(paymentsBefore);
    expect(await take("10.00")).toMatchObject({
      status: 200,
      json: { balance: { status: "settled", outstanding: "0.00", overpaid: "0.00" } },
    });
  });
});

describe("a cash refund of a settled cash bill", () => {
  async function settledCashBill() {
    const party = await seatedWith(venue, "Octopus", "Croquettes");
    const cashId = await pay(party.tabId, "cash", "30.00");
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    return { ...party, cashId };
  }

  it("answers the same request sent twice with the first refund, opening one drawer", async () => {
    const { tabId, cashId } = await settledCashBill();
    const drawers = () => venue.db.$count(printJobs, eq(printJobs.kind, "drawer"));
    const before = await drawers();
    const submissionId = randomUUID();

    const first = await refund(tabId, cashId, "5.00", { submissionId });
    const second = await refund(tabId, cashId, "5.00", { submissionId });

    expect(first).toMatchObject({ status: 200, json: { refund: { state: "completed" } } });
    expectRepeated(second, first);
    expect(tenderRefundsOf(tabId)).toEqual([expect.objectContaining({ applied_amount: 500 })]);
    expect(await drawers()).toBe(before + 1);
  });

  it("gives back a cash payment taken on an earlier trading day only on a holder's PIN", async () => {
    const { tabId, cashId } = await settledCashBill();
    const nextDay = await withTransaction(venue.db, async (tx) => {
      const clock = await readVenueClock(tx);
      return businessDayBounds(clock, businessDayAt(clock, new Date())).endAt;
    });
    const app = venue.appAt(clockAtIso(new Date(Date.parse(nextDay) + 60_000).toISOString()));

    expect(await refund(tabId, cashId, "5.00", { withoutPin: true, app })).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expect(tenderRefundsOf(tabId)).toEqual([]);
    expect(await refund(tabId, cashId, "5.00", { app })).toMatchObject({
      status: 200,
      json: { refund: { state: "completed", appliedAmount: "5.00" } },
    });
    expect(
      venue.db.all(sql`select authorized_by as authorizedBy from refunds r
        join tenders t on t.id = r.tender_id where t.bill_payment_id = ${cashId}`),
    ).toEqual([{ authorizedBy: venue.adminId }]);
  });
});
