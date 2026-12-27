import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  kitchenStations,
  readVenueClock,
  refunds,
  taxpayer,
  ticketItems,
  withTransaction,
  workingOrderLines,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { businessDayAt, businessDayBounds } from "@waitron/shared";
import {
  clearRoutingCell,
  createDepartment,
  createServiceZone,
  setRoutingCell,
} from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { closeOfDayConfig, issueBillAtClose } from "./close-of-day.js";
import type { BillDraftSnapshot } from "./order-drafts.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { holdTenPercent } from "./testing/bill-discounts.js";
import { billRefundFields } from "./testing/bill-payment-fixture.js";
import {
  fiscalRecordCount,
  inTx,
  moveCounterBillTo,
  partyRevisionOf,
  provisionBillVenue,
  refundCashAsManager,
  seatedHeldWith,
  seatedWith,
  send,
  statusOf,
  strandedPending,
  tabWith,
  takeCashContribution,
  withTablePayFirst,
  type Answer,
  type BillVenue,
} from "./testing/bill-venue.js";
import {
  cancelBody,
  cancelItemHttp,
  cancelItemsRequest,
  cancelReasonId,
  COMP_BILL_REASON,
  GIVE_AWAY_REASON,
  reasonIdOf,
  seedGivenAwayLine,
} from "./testing/cancel-line.js";
import { saveCounterAddition } from "./testing/counter-addition.js";
import {
  closeRequest,
  closeRevision,
  collectedAt,
  expectStillOpen,
  filedOf,
  heldCounterOrder,
  openedAt,
  sentCounterOrder,
  storeCash,
} from "./testing/exactly-paid-fixture.js";
import { chooseFullInvoice, setReceiptContact } from "./testing/full-invoice-give-back.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { clockAtIso as clockAt, closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import {
  billRevisionOf,
  dishesOf,
  invoiceOf,
  lastSaleRowid,
  printBill,
  printed,
  reopenInPlace,
  reopeningsOf,
  revisionOf,
  salesSince,
  serve,
} from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { setMadeHere } from "./testing/made-here-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { createTable } from "./testing/live-table.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { unsentDishLines } from "./working-order-kitchen-fire.js";
import "./errors.js";

// Closing a bill that has nothing left to pay, through the payment route with 0.00.
let venue: BillVenue;
/** A Counter zone that sends an order before it is paid, and one that is paid before sending. */
let sendFirst: string;
let payFirst: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      sendFirst = (await offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }))
        .zoneId;
      const { id: departmentId } = await createDepartment(tx, { name: "Bakery" });
      payFirst = (
        await offerProducts(tx, {
          zone: { zoneId: (await createServiceZone(tx, { name: "Bakery", departmentId })).id },
          orderStart: "counter",
          paidWhen: "prepay",
        })
      ).zoneId;
    });
  },
});

function press(
  billId: string,
  fields: Record<string, unknown> = {},
  app = venue.app,
  cookie = venue.cookie,
) {
  return send(
    app,
    cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
    closeRequest({ ...closeRevision(venue, billId), ...fields }),
  );
}

const outOfDate = (billId: string) => ({
  code: "working_order.out_of_date",
  params: { workingOrderId: billId, ...closeRevision(venue, billId) },
});

/** Pay's whole payment of an order of one Torte, its basket sent with it unchanged. */
function payBasket(billId: string, workingOrderLineId: string) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    method: "cash",
    tendered: "0.00",
    dining: "eat_in",
    basket: {
      lines: [{ workingOrderLineId, menuItemId: venue.offerFor(TORTE), quantity: "1" }],
    },
  });
}

/** The save the till makes, before it closes an order, of a basket changed and put back. */
async function saveUnchanged(billId: string, sent: boolean) {
  const path = `/api/working-orders/${billId}`;
  const read = await send(venue.app, venue.cookie, "GET", sent ? `${path}/placed` : path);
  const { revision, expectedEdit, dining, lines } = read.json;
  if (sent)
    return send(venue.app, venue.cookie, "POST", `${path}/rounds`, {
      revision,
      expectedEdit,
      submissionId: randomUUID(),
      saveOnly: true,
      lines: [],
    });
  return send(venue.app, venue.cookie, "PUT", path, {
    revision,
    expectedEdit,
    dining,
    lines: (lines as { workingOrderLineId: string; menuItemId: string }[]).map((line) => ({
      workingOrderLineId: line.workingOrderLineId,
      menuItemId: line.menuItemId,
      quantity: "1",
    })),
  });
}

/** What the till asks for once it has closed a bill to print: its receipt, if still owed. */
const printOwed = (billId: string, cookie = venue.cookie) =>
  send(venue.app, cookie, "POST", `/api/sales/${billId}/receipt`, { ifOwed: true });

const papersOf = (billId: string) =>
  venue.db.all(sql`select p.receipt_copy as copy from sales s join print_jobs p on p.sale_id = s.id
    where s.working_order_id = ${billId} and p.kind = 'document'`);

const deliveriesOf = (billId: string) =>
  venue.db.all(sql`select d.medium, d.designation from sales s
    join invoice_deliveries d on d.sale_id = s.id where s.working_order_id = ${billId}`);

async function dishesInKitchen(billId: string): Promise<number> {
  const rows = await venue.db
    .select({ id: ticketItems.id })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .where(eq(workingOrderLines.workingOrderId, billId));
  return rows.length;
}

/** Refused with `refusal`, the bill as it was and nothing filed for it. */
async function expectRefused(
  billId: string,
  answer: Awaited<ReturnType<typeof press>>,
  refusal: Record<string, unknown>,
  status = "open",
) {
  expect(answer.json).toMatchObject(refusal);
  expect(answer.status).toBeGreaterThanOrEqual(400);
  expect(await statusOf(venue, billId)).toBe(status);
  expect(filedOf(venue, billId)).toEqual([]);
}

const AMOUNT = { code: "management.request_invalid", params: { field: "amount" } };

describe("closing a bill that has nothing left to pay", () => {
  it("files a table bill's receipt once, however often it is pressed", async () => {
    const { tabId } = await seatedWith(venue, TORTE, "Croquettes");
    await takeCashContribution(venue, tabId, "18.00");
    await seedGivenAwayLine(venue, tabId, 2);
    expect(await statusOf(venue, tabId)).toBe("open");
    expect(filedOf(venue, tabId)).toEqual([]);
    const request = { submissionId: randomUUID() };

    const first = await press(tabId, request);

    expect(first).toMatchObject({
      status: 200,
      json: {
        outcome: "settled",
        balance: { status: "settled", total: "18.00", outstanding: "0.00" },
        invoice: { total: "18.00" },
      },
    });
    const [record, ...more] = filedOf(venue, tabId);
    expect(more).toEqual([]);
    expect(record).toMatchObject({ total: 1800, tendered: 1800, operationDate: null });
    expect((first.json.invoice as { invoiceNumber: string }).invoiceNumber).toBe(record!.number);
    for (const again of [request, {}]) {
      const answer = await press(tabId, again);
      expect(answer).toMatchObject({
        status: 200,
        json: { invoice: { invoiceNumber: record!.number, total: "18.00" } },
      });
    }
    expect(filedOf(venue, tabId)).toEqual([record]);
    expect(await statusOf(venue, tabId)).toBe("settled");
  });

  it("files one receipt when two tills press at once", async () => {
    const id = await sentCounterOrder(venue, sendFirst, [TORTE]);
    await storeCash(venue, id, "18.00");
    const before = fiscalRecordCount(venue);

    const answers = await Promise.all([press(id), press(id, {}, venue.app, venue.cookie2)]);

    const [record, ...more] = filedOf(venue, id);
    expect(more).toEqual([]);
    expect(record).toMatchObject({ total: 1800, tendered: 1800, operationDate: null });
    expect(fiscalRecordCount(venue)).toBe(before + 1);
    for (const answer of answers)
      expect(answer).toMatchObject({
        status: 200,
        json: { invoice: { invoiceNumber: record!.number, total: "18.00" } },
      });
  });

  it("puts one original on paper when two tills press print at once", async () => {
    const id = await sentCounterOrder(venue, sendFirst, [TORTE]);
    await storeCash(venue, id, "18.00");

    const asked = await Promise.all(
      [venue.cookie, venue.cookie2].map(async (cookie) => {
        expect((await press(id, {}, venue.app, cookie)).status).toBe(200);
        return printOwed(id, cookie);
      }),
    );

    for (const { status, json } of asked) expect(status, JSON.stringify(json)).toBe(200);
    expect(filedOf(venue, id)).toHaveLength(1);
    expect(papersOf(id)).toEqual([{ copy: 0 }]);
  });

  it.each(["17.00", "19.00"])("refuses an 18.00 bill holding %s", async (held) => {
    const { tabId } = await seatedWith(venue, TORTE);
    await storeCash(venue, tabId, held);
    await expectRefused(tabId, await press(tabId), AMOUNT);
    const counter = await sentCounterOrder(venue, sendFirst, [TORTE]);
    await storeCash(venue, counter, held);
    await expectRefused(counter, await press(counter), AMOUNT, "placed");
  });

  it.each([
    ["the rest of the bill", "8.00", 1000],
    ["more than is left", "18.00", 500],
  ])("names the card under way for %s", async (_, held, pending) => {
    const { tabId } = await seatedWith(venue, TORTE);
    await storeCash(venue, tabId, held);
    await strandedPending(venue, tabId, pending);
    await expectRefused(tabId, await press(tabId), {
      code: "order.payment_in_flight",
      params: { workingOrderId: tabId },
    });
  });

  it("names the card its provider has not answered for on a sent order", async () => {
    const id = await sentCounterOrder(venue, sendFirst, [TORTE]);
    await storeCash(venue, id, "18.00");
    await inTx(venue, (tx) =>
      tx.insert(payments).values({
        workingOrderId: id,
        source: "device",
        deviceId: venue.deviceId,
        provider: "stripe",
        paymentRef: randomUUID(),
        amount: 1800,
        state: "attempting",
      }),
    );
    await expectRefused(
      id,
      await press(id),
      { code: "order.payment_in_flight", params: { workingOrderId: id } },
      "placed",
    );
  });

  it("refuses a tip", async () => {
    const { tabId } = await seatedWith(venue, TORTE);
    await storeCash(venue, tabId, "18.00");
    await expectRefused(tabId, await press(tabId, { tip: "2.00" }), {
      code: "bill.tip_not_allowed",
      params: { workingOrderId: tabId },
    });
  });

  it("names the refund under way", async () => {
    const { tabId } = await seatedWith(venue, TORTE);
    const payment = await storeCash(venue, tabId, "23.00");
    await inTx(venue, (tx) =>
      tx.insert(refunds).values({
        billPaymentId: payment,
        ...billRefundFields(tx, venue.cfg.nodeId, payment),
        submissionId: randomUUID(),
        fingerprint: randomUUID(),
        appliedAmount: 500,
        reason: "error",
        authorizedBy: venue.operatorId,
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
        state: "pending",
      }),
    );
    await expectRefused(tabId, await press(tabId), {
      code: "bill.refund_in_progress",
      params: { workingOrderId: tabId },
    });
  });

  it("refuses while the box's time is unconfirmed, and closes once it is confirmed", async () => {
    const { tabId } = await seatedWith(venue, TORTE);
    await storeCash(venue, tabId, "18.00");
    let waiting = true;
    const holds = () => waiting;
    const app = venue.appWith({
      backend: gateSeatOnStartClock(venue.backend, holds),
      clockUnconfirmed: holds,
    });
    await expectRefused(tabId, await press(tabId, {}, app), { code: "clock.unconfirmed" });
    waiting = false;
    expect((await press(tabId, {}, app)).status).toBe(200);
    expect(filedOf(venue, tabId)).toMatchObject([{ total: 1800, tendered: 1800 }]);
  });

  it("refuses a table screen that has not seen the latest change", async () => {
    const { tabId } = await seatedWith(venue, TORTE);
    await storeCash(venue, tabId, "18.00");
    const seen = await inTx(venue, (tx) => readBillEditState(tx, tabId));
    const stale = { ...seen, editorVersion: seen.editorVersion + 1 };
    await expectRefused(tabId, await press(tabId, { expectedEdit: stale }), {
      code: "draft.out_of_date",
    });
  });

  it("refuses a Counter screen that has not seen a dish given away since, then closes from a fresh one", async () => {
    const id = await heldCounterOrder(venue, payFirst, [TORTE]);
    const seen = closeRevision(venue, id);
    await seedGivenAwayLine(venue, id, 1);
    expect(closeRevision(venue, id)).not.toEqual(seen);

    expect(await statusOf(venue, id)).toBe("open");
    const stale = await press(id, seen, venue.app, venue.cookie2);

    await expectRefused(id, stale, outOfDate(id));
    expect(stale.status).toBe(409);
    expect(await press(id, {}, venue.app, venue.cookie2)).toMatchObject({
      status: 200,
      json: { invoice: { total: "0.00" } },
    });
    expect(filedOf(venue, id)).toMatchObject([{ total: 0, tendered: 0 }]);
  });

  it("answers a Counter screen left open on a closed order with its receipt", async () => {
    const id = await heldCounterOrder(venue, payFirst, [TORTE]);
    const seen = closeRevision(venue, id);
    await seedGivenAwayLine(venue, id, 1);
    expect((await press(id)).status).toBe(200);
    expect(closeRevision(venue, id)).not.toEqual(seen);
    const [record] = filedOf(venue, id);
    const before = fiscalRecordCount(venue);

    for (const fields of [seen, { revision: undefined }])
      expect(await press(id, fields, venue.app, venue.cookie2)).toMatchObject({
        status: 200,
        json: { outcome: "settled", invoice: { invoiceNumber: record!.number, total: "0.00" } },
      });

    expect(fiscalRecordCount(venue)).toBe(before);
  });

  it.each([
    ["no revision", undefined],
    ["null", null],
    ["a revision that is not a number", "1"],
  ])("refuses a Counter close naming %s", async (_, revision) => {
    const id = await sentCounterOrder(venue, sendFirst, [TORTE], { givenAway: [1] });
    const answer = await press(id, { revision });
    await expectRefused(
      id,
      answer,
      { code: "management.request_invalid", params: { field: "revision" } },
      "placed",
    );
    expect(answer.status).toBe(400);
  });

  it("closes a table bill that names no revision of its own", async () => {
    const { tabId } = await seatedWith(venue, TORTE);
    await storeCash(venue, tabId, "18.00");
    expect((await press(tabId, { revision: undefined })).status).toBe(200);
    expect(filedOf(venue, tabId)).toMatchObject([{ total: 1800, tendered: 1800 }]);
  });

  it.each(["its basket", "0.00"])(
    "closes a reopened Counter order of 0.00 from Pay sending %s",
    async (sent) => {
      const id = await sentCounterOrder(venue, sendFirst, [TORTE]);
      const { db, backend, clock } = venue;
      const deps = { db, backend, clock, admission: testTradingAdmission() };
      await issueOrderInvoice(deps, venue.cfg, id, venue.operatorId);
      expect((await reopenInPlace(venue, id)).status).toBe(200);
      await seedGivenAwayLine(venue, id, 1);
      const receipt = await invoiceOf(venue, id);
      const lastSale = lastSaleRowid(venue);

      const answer =
        sent === "0.00" ? await press(id) : await payBasket(id, (await dishesOf(venue, id))[0]!.id);

      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(salesSince(venue, lastSale)).toEqual([[null, receipt.id, -1800]]);
      expect(await statusOf(venue, id)).toBe("settled");
    },
  );

  it("closes a pay-first order of free dishes and sends them to the kitchen", async () => {
    const id = await heldCounterOrder(venue, payFirst, [TORTE]);
    await seedGivenAwayLine(venue, id, 1);
    expect(await dishesInKitchen(id)).toBe(0);
    expect((await press(id)).status).toBe(200);
    expect(filedOf(venue, id)).toMatchObject([{ total: 0, tendered: 0 }]);
    expect(await dishesInKitchen(id)).toBe(1);
  });

  it.each(["not sent", "sent"])(
    "files the full invoice chosen for a Counter order of 0.00 (%s)",
    async (stage) => {
      const id = await (stage === "sent"
        ? sentCounterOrder(venue, sendFirst, [TORTE], { givenAway: [1] })
        : heldCounterOrder(venue, payFirst, [TORTE]));
      if (stage !== "sent") await seedGivenAwayLine(venue, id, 1);
      await chooseFullInvoice(venue, id);
      expect(await press(id)).toMatchObject({
        status: 200,
        json: { invoice: { invoiceType: "F1", total: "0.00" } },
      });
    },
  );

  it("closes a bill of 0.00 whose money was all given back", async () => {
    const { tabId } = await seatedWith(venue, TORTE);
    const payment = await takeCashContribution(venue, tabId, "5.00");
    await refundCashAsManager(venue, tabId, payment, "5.00");
    await seedGivenAwayLine(venue, tabId, 1);
    expect(await press(tabId)).toMatchObject({ status: 200, json: { invoice: { total: "0.00" } } });
    expect(filedOf(venue, tabId)).toMatchObject([{ total: 0, tendered: 0 }]);
  });

  it("closes a sent Counter order of 0.00 that took no payment", async () => {
    const id = await sentCounterOrder(venue, sendFirst, [TORTE], { givenAway: [1] });
    expect(await press(id)).toMatchObject({ status: 200, json: { invoice: { total: "0.00" } } });
    expect(filedOf(venue, id)).toMatchObject([{ total: 0, tendered: 0, operationDate: null }]);
  });

  it("closes a bill its advance covers alone, taking the advance off", async () => {
    const { tabId } = await seatedWith(venue, TORTE, "Croquettes");
    await takeCashContribution(venue, tabId, "18.00", true);
    await seedGivenAwayLine(venue, tabId, 2);
    const before = fiscalRecordCount(venue);
    expect(await press(tabId)).toMatchObject({ status: 200, json: { outcome: "settled" } });
    expect(filedOf(venue, tabId)).toMatchObject([{ total: 0, tendered: 0 }]);
    expect((await press(tabId)).status).toBe(200);
    expect(fiscalRecordCount(venue)).toBe(before + 1);
  });

  it("sends a pay-first table's waiting dish to the kitchen", () =>
    withTablePayFirst(venue, async () => {
      const billId = await tabWith(venue, TORTE);
      await storeCash(venue, billId, "18.00");
      expect(await dishesInKitchen(billId)).toBe(0);
      expect((await press(billId)).status).toBe(200);
      expect(filedOf(venue, billId)).toMatchObject([{ total: 1800, tendered: 1800 }]);
      expect(await dishesInKitchen(billId)).toBe(1);
    }));

  it("sends a pay-first Counter order's waiting dish to the kitchen", async () => {
    const id = await heldCounterOrder(venue, payFirst, [TORTE]);
    await storeCash(venue, id, "18.00");
    expect(await dishesInKitchen(id)).toBe(0);
    expect((await press(id)).status).toBe(200);
    expect(filedOf(venue, id)).toMatchObject([{ total: 1800, tendered: 1800 }]);
    expect(await dishesInKitchen(id)).toBe(1);
  });

  it.each([
    ["not sent", "print"],
    ["not sent", "email"],
    ["sent", "print"],
    ["sent", "email"],
  ])(
    "files one receipt at the press, not at the save before it (order %s), sent once by %s",
    async (stage, way) => {
      const sent = stage === "sent";
      const id = await (sent
        ? sentCounterOrder(venue, sendFirst, [TORTE])
        : heldCounterOrder(venue, payFirst, [TORTE]));
      await storeCash(venue, id, "18.00");
      const before = fiscalRecordCount(venue);

      const saved = await saveUnchanged(id, sent);

      await expectStillOpen(venue, id, saved, sent ? "placed" : "open");
      expect(fiscalRecordCount(venue)).toBe(before);

      for (let presses = 0; presses < 2; presses++) {
        const pressed = await press(id, { revision: saved.json.revision });
        const [record] = filedOf(venue, id);
        expect(pressed).toMatchObject({
          status: 200,
          json: { invoice: { invoiceNumber: record!.number, total: "18.00" } },
        });
        expect(papersOf(id)).toEqual([]);
        expect(deliveriesOf(id)).toEqual([]);
      }
      await inTx(venue, (tx) => setReceiptContact(tx, "venue@example.test"));
      const app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
      const email = { medium: "email", recipient: "ana@example.test", requestKey: randomUUID() };
      for (let asks = 0; asks < 2; asks++) {
        const asked = await (way === "print"
          ? printOwed(id)
          : send(app, venue.cookie, "POST", `/api/sales/${id}/deliveries`, email));
        expect(asked.status, JSON.stringify(asked.json)).toBeLessThan(300);
      }

      expect(filedOf(venue, id)).toHaveLength(1);
      expect(fiscalRecordCount(venue)).toBe(before + 1);
      expect(papersOf(id)).toEqual(way === "print" ? [{ copy: 0 }] : []);
      expect(deliveriesOf(id)).toEqual(
        way === "email" ? [{ medium: "email", designation: "original" }] : [],
      );
    },
  );

  it.each([
    ["not sent", "print"],
    ["not sent", "email"],
    ["sent", "print"],
    ["sent", "email"],
  ])(
    "delivers the full invoice of an order saved before the press (order %s), due the other way, by %s",
    async (stage, way) => {
      const sent = stage === "sent";
      const id = await (sent
        ? sentCounterOrder(venue, sendFirst, [TORTE])
        : heldCounterOrder(venue, payFirst, [TORTE]));
      await inTx(venue, (tx) => setReceiptContact(tx, "venue@example.test"));
      const recipient = "ana@example.test";
      const app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
      await chooseFullInvoice(
        { ...venue, app },
        id,
        way === "print" ? { medium: "email", recipient } : { medium: "receipt" },
      );
      if (way === "print") await chooseFullInvoice(venue, id, { medium: "receipt" });
      await storeCash(venue, id, "18.00");
      const saved = await saveUnchanged(id, sent);
      await expectStillOpen(venue, id, saved, sent ? "placed" : "open");

      const { revision } = saved.json;
      const pressed = await press(id, { revision });
      expect(pressed).toMatchObject({
        status: 200,
        json: { invoice: { invoiceType: "F1", total: "18.00" } },
      });
      expect(papersOf(id)).toEqual([]);
      const asked = await (way === "print"
        ? printOwed(id)
        : send(app, venue.cookie, "POST", `/api/sales/${id}/deliveries`, {
            medium: "email",
            recipient,
            requestKey: randomUUID(),
          }));

      expect(asked.status, JSON.stringify(asked.json)).toBeLessThan(300);
      expect(filedOf(venue, id)).toHaveLength(1);
      expect(papersOf(id)).toEqual(way === "print" ? [{ copy: 0 }] : []);
      expect(deliveriesOf(id)).toEqual([
        { medium: way === "print" ? "receipt" : "email", designation: "original" },
      ]);
    },
  );

  it("refuses a sent Counter order holding a new dish not sent", async () => {
    const id = await sentCounterOrder(venue, sendFirst, [TORTE]);
    await inTx(venue, (tx) =>
      saveCounterAddition(tx, venue, venue.operatorId, id, venue.offerFor(TORTE)),
    );
    await storeCash(venue, id, "36.00");
    await expectRefused(
      id,
      await press(id),
      { code: "bill.unsent_dishes", params: { billId: id } },
      "placed",
    );
  });

  it("closes a reopened bill that owes nothing, filing and sending nothing", async () => {
    const party = await printed(venue, await seatedWith(venue, TORTE));
    await takeCashContribution(venue, party.tabId, "18.00");
    expect((await reopenInPlace(venue, party.tabId)).status).toBe(200);
    const [record] = filedOf(venue, party.tabId);
    const before = fiscalRecordCount(venue);
    const sent = documentsSent();

    const answer = await press(party.tabId);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    expect(reopeningsOf(venue, party.tabId)).toEqual(["unchanged"]);
    expect(filedOf(venue, party.tabId)).toEqual([record]);
    expect(fiscalRecordCount(venue)).toBe(before);
    expect(documentsSent()).toEqual(sent);
  });
});

/** How many documents the box has printed or delivered. */
const documentsSent = () =>
  venue.db.get(sql`select (select count(*) from print_jobs) as prints,
    (select count(*) from invoice_deliveries) as deliveries`);

/** A table's bill, sent dishes first: a Torte at 18.00 and Croquettes at 10.00. */
type Changed = { tabId: string; partyId: string };

const lineIdsOn = (billId: string) =>
  venue.db
    .all<{ id: string }>(
      sql`select id from working_order_lines where working_order_id = ${billId} order by line_no`,
    )
    .map(({ id }) => id);

const editOf = (billId: string) => inTx(venue, (tx) => readBillEditState(tx, billId));

async function billAction(
  { partyId }: Changed,
  billId: string,
  action: "merge" | "move-dishes",
  fields: Record<string, unknown>,
) {
  const path = `/api/bills/${billId}/${action}`;
  const body = await observedBillActionBody(venue.db, path, {
    ...fields,
    expectedPartyRevision: revisionOf(venue, partyId),
    submissionId: randomUUID(),
  });
  return send(venue.app, venue.cookie, "POST", path, body);
}

/** The Croquettes moved to a new bill of the party, whose id it answers. */
async function croquettesApart(bill: Changed): Promise<string> {
  const moved = await billAction(bill, bill.tabId, "move-dishes", {
    lineIds: lineIdsOn(bill.tabId).slice(1),
    toBillId: null,
  });
  expect(moved.status, JSON.stringify(moved.json)).toBe(200);
  return moved.json.billId as string;
}

/** Saves the party's unsent order on the bill, replacing `draft`. */
async function saveUnsent(bill: Changed, names: string[], draft?: BillDraftSnapshot["draft"]) {
  return send(venue.app, venue.cookie, "PUT", `/api/parties/${bill.partyId}/drafts`, {
    billId: bill.tabId,
    draftId: draft?.id ?? null,
    revision: draft?.revision ?? 0,
    expectedEdit: await editOf(bill.tabId),
    lines: names.map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
  });
}

async function unsent(bill: Changed, name: string) {
  const saved = await saveUnsent(bill, [name]);
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  return (saved.json as unknown as BillDraftSnapshot).draft!;
}

async function onDraft(
  bill: Changed,
  action: string,
  draft: NonNullable<BillDraftSnapshot["draft"]>,
  fields: Record<string, unknown>,
) {
  const path = `/api/parties/${bill.partyId}/drafts/${draft.id}/${action}`;
  return send(venue.app, venue.cookie, "POST", path, {
    submissionId: randomUUID(),
    expectedPartyRevision: revisionOf(venue, bill.partyId),
    expectedEdit: await editOf(bill.tabId),
    ...fields,
  });
}

async function adjust(bill: Changed, fields: Record<string, unknown>, lineNo = 2) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${bill.tabId}/adjustments`, {
    ...(await cancelBody(venue.db, bill.tabId, lineNo)),
    ...fields,
  });
}

/** Saves the open bill's whole order as its first `names.length` dishes, one of each. */
async function saveOrder(billId: string, names: string[], fields: Record<string, unknown> = {}) {
  const ids = lineIdsOn(billId);
  return send(venue.app, venue.cookie, "PUT", `/api/working-orders/${billId}`, {
    revision: await billRevisionOf(venue, billId),
    expectedEdit: await editOf(billId),
    dining: "eat_in",
    lines: names.map((name, index) => ({
      workingOrderLineId: ids[index],
      menuItemId: venue.offerFor(name),
      quantity: "1",
    })),
    ...fields,
  });
}

/** What staff do to a bill of 28.00, holding `held`, that leaves nothing to pay. A reopened bill is
 * asked about first when a cancel would close it, so there it answers `closeConfirmed`. */
const CHANGES: Record<
  string,
  {
    held: string;
    before?: (bill: Changed) => Promise<unknown>;
    change: (bill: Changed, before: never, confirmed: object) => ReturnType<typeof send>;
  }
> = {
  "cancelling a dish": {
    held: "18.00",
    change: async ({ tabId }, _, confirmed) =>
      cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 2, undefined, {
        reasonId: await inTx(venue, cancelReasonId),
        ...confirmed,
      }),
  },
  "cancelling several dishes at once": {
    held: "18.00",
    change: async ({ tabId }, _, confirmed) => {
      const { path, body } = await cancelItemsRequest(venue.db, tabId, lineIdsOn(tabId).slice(1), {
        reasonId: await inTx(venue, cancelReasonId),
        ...confirmed,
      });
      return send(venue.app, venue.cookie, "POST", path, body);
    },
  },
  "making a dish free": {
    held: "18.00",
    change: async (bill) =>
      adjust(bill, {
        action: "comp",
        reasonId: await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON)),
      }),
  },
  "removing a discount": {
    held: "28.00",
    before: async ({ tabId }) =>
      holdTenPercent(venue, await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON)), tabId),
    change: async ({ tabId }, discountId: string) =>
      send(
        venue.app,
        venue.cookie,
        "DELETE",
        `/api/working-orders/${tabId}/discounts/${discountId}`,
        {
          submissionId: randomUUID(),
          expectedRevision: await billRevisionOf(venue, tabId),
          expectedEdit: await editOf(tabId),
        },
      ),
  },
  "discarding an unsent order": {
    held: "28.00",
    before: (bill) => unsent(bill, "Octopus"),
    change: async (bill, draft: NonNullable<BillDraftSnapshot["draft"]>) =>
      onDraft(bill, "discard", draft, {
        revision: draft.revision,
        expectedRevision: await billRevisionOf(venue, bill.tabId),
      }),
  },
  "saving an unsent order emptied": {
    held: "28.00",
    before: (bill) => unsent(bill, "Octopus"),
    change: (bill, draft: NonNullable<BillDraftSnapshot["draft"]>) => saveUnsent(bill, [], draft),
  },
  "splitting an unsent order off": {
    held: "28.00",
    before: (bill) => unsent(bill, "Octopus"),
    change: (bill, draft: NonNullable<BillDraftSnapshot["draft"]>) =>
      onDraft(bill, "split", draft, { lineIds: draft.lines.map(({ id }) => id) }),
  },
  "sending an unsent order": {
    held: "28.00",
    before: async (bill) => {
      await seedGivenAwayLine(venue, bill.tabId, 2);
      return unsent(bill, "Croquettes");
    },
    change: (bill, draft: NonNullable<BillDraftSnapshot["draft"]>) =>
      onDraft(bill, "submit", draft, {
        draftRevision: draft.revision,
        dining: "eat_in",
        groups: [{ release: "fire", lineIds: draft.lines.map(({ id }) => id) }],
      }),
  },
  "editing a sent dish": {
    held: "28.00",
    change: async ({ tabId }) =>
      send(venue.app, venue.cookie, "PUT", `/api/working-orders/${tabId}/lines/2`, {
        revision: await billRevisionOf(venue, tabId),
        expectedEdit: await editOf(tabId),
        portionLineNos: [],
        note: "No salt",
      }),
  },
  "saving the whole order": {
    held: "28.00",
    change: ({ tabId }) => saveOrder(tabId, [TORTE, "Croquettes"]),
  },
  "moving a dish off it": {
    held: "18.00",
    change: (bill) =>
      billAction(bill, bill.tabId, "move-dishes", {
        lineIds: lineIdsOn(bill.tabId).slice(1),
        toBillId: null,
      }),
  },
  "moving a dish onto it": {
    held: "28.00",
    before: croquettesApart,
    change: (bill, other: string) =>
      billAction(bill, other, "move-dishes", {
        lineIds: lineIdsOn(other),
        toBillId: bill.tabId,
      }),
  },
  "joining another bill to it": {
    held: "28.00",
    before: croquettesApart,
    change: (bill, other: string) => billAction(bill, bill.tabId, "merge", { fromBillId: other }),
  },
};

describe("a change by staff that leaves a table's bill with nothing to pay", () => {
  it.each(Object.keys(CHANGES))(
    "leaves a bill with no receipt open after %s, for the button to close once",
    async (name) => {
      const { held, before, change } = CHANGES[name]!;
      const bill = await seatedWith(venue, TORTE, "Croquettes");
      const prepared = await before?.(bill);
      await storeCash(venue, bill.tabId, held);
      const records = fiscalRecordCount(venue);

      const answer = await change(bill, prepared as never, {});

      await expectStillOpen(venue, bill.tabId, answer);
      expect(fiscalRecordCount(venue)).toBe(records);

      for (let time = 0; time < 2; time++) {
        const closed = await press(bill.tabId);
        expect(closed).toMatchObject({ status: 200, json: { invoice: { total: held } } });
      }
      expect(await statusOf(venue, bill.tabId)).toBe("settled");
      expect(filedOf(venue, bill.tabId)).toMatchObject([{ tendered: Number(held) * 100 }]);
      expect(fiscalRecordCount(venue)).toBe(records + 1);
    },
  );

  // Joining a reopened bill to another is always refused.
  const reopenedChanges = Object.keys(CHANGES).filter((name) => !name.startsWith("joining"));
  it.each(reopenedChanges)("still closes a reopened bill after %s", async (name) => {
    const { held, before, change } = CHANGES[name]!;
    const bill = await seatedWith(venue, TORTE, "Croquettes");
    expect((await printBill(venue, bill, bill.tabId, true)).status).toBe(200);
    await takeCashContribution(venue, bill.tabId, held);
    expect((await reopenInPlace(venue, bill.tabId)).status).toBe(200);
    const prepared = await before?.(bill);
    expect(reopeningsOf(venue, bill.tabId)).toEqual([null]);
    if (name.startsWith("cancelling")) {
      const records = fiscalRecordCount(venue);
      const lines = lineIdsOn(bill.tabId);
      expect(await change(bill, prepared as never, {})).toEqual({
        status: 409,
        json: {
          code: "bill.cancel_would_close",
          params: { workingOrderId: bill.tabId, billTotal: { before: "28.00", after: "18.00" } },
        },
      });
      expect(lineIdsOn(bill.tabId)).toEqual(lines);
      expect(fiscalRecordCount(venue)).toBe(records);
      expect(reopeningsOf(venue, bill.tabId)).toEqual([null]);
    }

    const answer = await change(bill, prepared as never, { closeConfirmed: true });

    expect(answer.status, JSON.stringify(answer.json)).toBeLessThan(300);
    expect(JSON.stringify(answer.json) ?? "").not.toMatch(/invoice":/i);
    expect(await statusOf(venue, bill.tabId)).toBe("settled");
    expect(reopeningsOf(venue, bill.tabId)).not.toContain(null);
  });

  it("refuses the automatic save that would close a reopened bill, saving nothing", async () => {
    const bill = await seatedWith(venue, TORTE, "Croquettes");
    expect((await printBill(venue, bill, bill.tabId, true)).status).toBe(200);
    await takeCashContribution(venue, bill.tabId, "28.00");
    expect((await reopenInPlace(venue, bill.tabId)).status).toBe(200);
    const revision = await billRevisionOf(venue, bill.tabId);
    const lines = lineIdsOn(bill.tabId);
    const records = fiscalRecordCount(venue);

    const names = [TORTE, "Croquettes"];
    expect(await saveOrder(bill.tabId, names, { automatic: true })).toMatchObject({
      status: 409,
      json: { code: "working_order.automatic_settlement" },
    });

    expect(await billRevisionOf(venue, bill.tabId)).toBe(revision);
    expect(lineIdsOn(bill.tabId)).toEqual(lines);
    expect(reopeningsOf(venue, bill.tabId)).toEqual([null]);
    expect(fiscalRecordCount(venue)).toBe(records);
  });
});

/** A table's bill whose Torte at 18.00 and Croquettes at 10.00 were saved by Pay and send, not paid. */
async function savedByPayAndSend(...names: string[]) {
  const bill = await seatedWith(venue);
  for (const name of names) expect((await payAndSend(bill, name)).status).toBe(200);
  return bill;
}

async function payAndSend(bill: Changed, name: string) {
  const draft = await unsent(bill, name);
  return onDraft(bill, "submit", draft, {
    draftRevision: draft.revision,
    dining: "eat_in",
    intent: "pay-and-send",
    groups: [{ release: "fire", lineIds: draft.lines.map(({ id }) => id) }],
  });
}

const ticketsOf = (billId: string) =>
  venue.db.all(sql`select t.id from ticket_items t join working_order_lines l
    on l.id = t.working_order_line_id where l.working_order_id = ${billId} order by t.id`);

/** The bill's dishes still kept from the kitchen. */
const waitingOn = (billId: string) =>
  inTx(venue, async (tx) => (await unsentDishLines(tx, billId)).map(({ name }) => name));

const free = async (bill: Changed, lineNo = 2) =>
  adjust(
    bill,
    {
      action: "comp",
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON)),
    },
    lineNo,
  );

/** Pays by itself, with Pay for items, for the bill's dish at 18.00 on `lineNo`. */
async function payForTorte(bill: Changed, method: "cash" | "card", lineNo = 1): Promise<string> {
  const path = `/api/working-orders/${bill.tabId}/item-payments`;
  const paid = await send(venue.app, venue.cookie, "POST", path, {
    submissionId: randomUUID(),
    picks: [{ lineId: lineIdsOn(bill.tabId)[lineNo - 1] }],
    partyId: bill.partyId,
    expectedPartyRevision: revisionOf(venue, bill.partyId),
    expectedEdits: [await editOf(bill.tabId)],
    method,
    ...(method === "cash" ? { tendered: "18.00" } : { entry: "reader" }),
    applied: "18.00",
    tip: "0.00",
  });
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const billId = paid.json.billId as string;
  expect(await statusOf(venue, billId)).toBe("settled");
  expect(ticketsOf(billId)).toHaveLength(1);
  return billId;
}

describe("a change by staff that leaves nothing to pay on a bill saved by Pay and send", () => {
  // Pay and send saves an unsent order here, so sending one has its own case below.
  const changes = Object.keys(CHANGES).filter((name) => name !== "sending an unsent order");
  it.each(changes)("sends its dishes once and leaves the bill open after %s", (name) =>
    withTablePayFirst(venue, async () => {
      const { held, before, change } = CHANGES[name]!;
      const bill = await savedByPayAndSend(TORTE, "Croquettes");
      const prepared = await before?.(bill);
      await storeCash(venue, bill.tabId, held);
      expect(await dishesInKitchen(bill.tabId)).toBe(0);

      const answer = await change(bill, prepared as never, {});

      await expectStillOpen(venue, bill.tabId, answer);
      expect(await waitingOn(bill.tabId)).toEqual([]);
      const tickets = ticketsOf(bill.tabId);
      expect(tickets.length).toBeGreaterThan(0);
      expect((await press(bill.tabId)).json).toMatchObject({ invoice: { total: held } });
      expect(await statusOf(venue, bill.tabId)).toBe("settled");
      expect(ticketsOf(bill.tabId)).toEqual(tickets);
    }),
  );

  it.each(changes)("sends nothing while 1.00 is still owed after %s", (name) =>
    withTablePayFirst(venue, async () => {
      const { held, before, change } = CHANGES[name]!;
      const bill = await savedByPayAndSend(TORTE, "Croquettes");
      const prepared = await before?.(bill);
      await storeCash(venue, bill.tabId, `${Number(held) - 1}.00`);

      const answer = await change(bill, prepared as never, {});

      await expectStillOpen(venue, bill.tabId, answer);
      expect(await waitingOn(bill.tabId)).not.toEqual([]);
      expect(ticketsOf(bill.tabId)).toEqual([]);
    }),
  );

  it("sends a dish made free with no payment on the bill", () =>
    withTablePayFirst(venue, async () => {
      const bill = await savedByPayAndSend("Croquettes");
      expect(await dishesInKitchen(bill.tabId)).toBe(0);

      const answer = await free(bill, 1);

      await expectStillOpen(venue, bill.tabId, answer);
      expect(await dishesInKitchen(bill.tabId)).toBe(1);
      expect((await press(bill.tabId)).status).toBe(200);
      expect(filedOf(venue, bill.tabId)).toMatchObject([{ total: 0 }]);
      expect(await dishesInKitchen(bill.tabId)).toBe(1);
    }));

  it("sends a dish made free while a new order is still being taken, and not that order", () =>
    withTablePayFirst(venue, async () => {
      const bill = await savedByPayAndSend("Croquettes");
      await unsent(bill, TORTE);

      await expectStillOpen(venue, bill.tabId, await free(bill, 1));

      expect(ticketsOf(bill.tabId)).toHaveLength(1);
      expect(lineIdsOn(bill.tabId)).toHaveLength(1);
    }));

  it("sends a new dish at once when Pay and send finds nothing to pay", () =>
    withTablePayFirst(venue, async () => {
      const bill = await seatedWith(venue);
      await storeCash(venue, bill.tabId, "18.00");

      const answer = await payAndSend(bill, TORTE);

      await expectStillOpen(venue, bill.tabId, answer);
      expect(await dishesInKitchen(bill.tabId)).toBe(1);
    }));

  it("sends the dishes of a bill left holding more than its total", () =>
    withTablePayFirst(venue, async () => {
      const bill = await savedByPayAndSend(TORTE, "Croquettes");
      await storeCash(venue, bill.tabId, "20.00");

      await expectStillOpen(venue, bill.tabId, await free(bill));

      expect(await waitingOn(bill.tabId)).toEqual([]);
    }));

  it("sends nothing while the card that would pay the bill is unanswered", () =>
    withTablePayFirst(venue, async () => {
      const bill = await savedByPayAndSend(TORTE, "Croquettes");
      await strandedPending(venue, bill.tabId, 2800);

      // The one change here the box takes while a card is unanswered.
      const answer = await CHANGES["editing a sent dish"]!.change(bill, undefined as never, {});

      await expectStillOpen(venue, bill.tabId, answer);
      expect(ticketsOf(bill.tabId)).toEqual([]);
    }));

  it("sends the dishes of a reopened bill before the change closes it", () =>
    withTablePayFirst(venue, async () => {
      const bill = await seatedWith(venue);
      expect((await payAndSend(bill, TORTE)).status).toBe(200);
      await takeCashContribution(venue, bill.tabId, "18.00");
      expect(await dishesInKitchen(bill.tabId)).toBe(1);
      expect((await reopenInPlace(venue, bill.tabId)).status).toBe(200);
      expect((await payAndSend(bill, "Croquettes")).status).toBe(200);
      expect(await dishesInKitchen(bill.tabId)).toBe(1);

      // Notes, as the bill's reopening closes, how many of its dishes the kitchen has.
      venue.db.run(sql`create table dishes_at_close (n integer)`);
      venue.db
        .run(sql`create trigger note_dishes_at_close after update of closed_at on bill_reopenings
        begin insert into dishes_at_close select count(*) from ticket_items t
          join working_order_lines l on l.id = t.working_order_line_id
          where l.working_order_id = new.working_order_id; end`);
      let answer: Answer;
      let atClose: unknown[];
      try {
        answer = await free(bill);
        atClose = venue.db.all(sql`select n from dishes_at_close`);
      } finally {
        venue.db.run(sql`drop trigger note_dishes_at_close`);
        venue.db.run(sql`drop table dishes_at_close`);
      }

      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(await statusOf(venue, bill.tabId)).toBe("settled");
      expect(atClose).toEqual([{ n: 2 }]);
      expect(await dishesInKitchen(bill.tabId)).toBe(2);
    }));

  describe("on the bill Pay for items leaves behind", () => {
    const methods = ["cash", "card"] as const;

    it.each(methods)("sends its free dish once when the rest is paid by %s", (method) =>
      withTablePayFirst(venue, async () => {
        const bill = await savedByPayAndSend(TORTE, "Croquettes");
        expect((await free(bill)).status).toBe(200);
        expect(await waitingOn(bill.tabId)).toEqual(["Torte", "Croquettes"]);

        await payForTorte(bill, method);

        expect(await statusOf(venue, bill.tabId)).toBe("open");
        expect(filedOf(venue, bill.tabId)).toEqual([]);
        const tickets = ticketsOf(bill.tabId);
        expect(tickets).toHaveLength(1);
        expect((await press(bill.tabId)).status).toBe(200);
        expect(await statusOf(venue, bill.tabId)).toBe("settled");
        expect(ticketsOf(bill.tabId)).toEqual(tickets);
      }),
    );

    it.each(methods)("sends nothing while it still owes, the rest paid by %s", (method) =>
      withTablePayFirst(venue, async () => {
        const bill = await savedByPayAndSend(TORTE, "Croquettes");

        await payForTorte(bill, method);

        expect(await waitingOn(bill.tabId)).toEqual(["Croquettes"]);
      }),
    );

    it.each(methods)(
      "sends its dish once when it gets its invoice, the rest paid by %s",
      (method) =>
        withTablePayFirst(venue, async () => {
          const bill = await savedByPayAndSend(TORTE, "Croquettes");
          await storeCash(venue, bill.tabId, "10.00");

          await payForTorte(bill, method);

          expect(await statusOf(venue, bill.tabId)).toBe("settled");
          expect(filedOf(venue, bill.tabId)).toMatchObject([{ total: 1000 }]);
          expect(ticketsOf(bill.tabId)).toHaveLength(1);
        }),
    );

    it.each(methods)("leaves its held course held, the rest paid by %s", async (method) => {
      const bill = await seatedHeldWith(venue, "Croquettes");
      await withTablePayFirst(venue, async () => {
        for (const name of ["Croquettes", TORTE])
          expect((await payAndSend(bill, name)).status).toBe(200);
        for (const lineNo of [1, 2]) expect((await free(bill, lineNo)).status).toBe(200);
        const kitchen = () =>
          venue.db.all(sql`select l.line_no as line, t.fired_at is not null as fired
            from ticket_items t join working_order_lines l on l.id = t.working_order_line_id
            where l.working_order_id = ${bill.tabId} order by l.line_no`);
        expect(kitchen()).toEqual([{ line: 1, fired: 0 }]);

        await payForTorte(bill, method, 3);

        expect(kitchen()).toEqual([
          { line: 1, fired: 0 },
          { line: 2, fired: 1 },
        ]);
      });
    });
  });

  it("sends nothing from a copied bill until staff answer for it, then at the press", () =>
    withTablePayFirst(venue, async () => {
      const bill = await savedByPayAndSend("Croquettes");
      venue.db.run(sql`update working_orders set before_restore = 1 where id = ${bill.tabId}`);

      await expectStillOpen(venue, bill.tabId, await free(bill, 1));

      expect(ticketsOf(bill.tabId)).toEqual([]);
      expect((await press(bill.tabId)).json).toMatchObject({ code: "copied_bill.unanswered" });
      const path = `/api/working-orders/${bill.tabId}/copied-bill-answer`;
      const answered = await send(venue.app, venue.cookie, "POST", path, {
        expectedRevision: await billRevisionOf(venue, bill.tabId),
        expectedEdit: await editOf(bill.tabId),
        answer: "normal",
      });
      expect(answered.status, JSON.stringify(answered.json)).toBe(200);
      expect((await press(bill.tabId)).status).toBe(200);
      expect(ticketsOf(bill.tabId)).toHaveLength(1);
    }));

  /** Free Croquettes and a Torte at 18.00, saved at two joined tables; the dish on `lineNo` then
   * leaves with the second table. */
  async function splitOff(lineNo: 1 | 2): Promise<{ bill: Changed; newBillId: string }> {
    const bill = await seatedWith(venue);
    const { id: tableId } = await inTx(venue, (tx) =>
      createTable(tx, { label: `Split ${randomUUID().slice(0, 8)}`, zoneId: venue.zoneId }),
    );
    const onParty = async (action: string, body: object) => {
      const path = `/api/parties/${bill.partyId}/${action}`;
      const answer = await send(venue.app, venue.cookie, "POST", path, {
        tableId,
        expectedPartyRevision: revisionOf(venue, bill.partyId),
        expectedEdits: [await editOf(bill.tabId)],
        ...body,
      });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      return answer.json;
    };
    await onParty("join", {});
    for (const name of ["Croquettes", TORTE])
      expect((await payAndSend(bill, name)).status).toBe(200);
    expect((await free(bill, 1)).status).toBe(200);
    expect(await dishesInKitchen(bill.tabId)).toBe(0);
    const lineIds = [lineIdsOn(bill.tabId)[lineNo - 1]!];
    const split = await onParty("split-table", {
      selection: { wholeBillIds: [], loose: [{ billId: bill.tabId, lineIds }] },
    });
    expect(split.billIds).toHaveLength(1);
    return { bill, newBillId: (split.billIds as string[])[0]! };
  }

  it("sends the dishes staying when a table is split and nothing is owed for them", () =>
    withTablePayFirst(venue, async () => {
      const { bill, newBillId } = await splitOff(2);

      expect(await statusOf(venue, bill.tabId)).toBe("open");
      expect(await dishesInKitchen(bill.tabId)).toBe(1);
      expect(await waitingOn(newBillId)).toEqual(["Torte"]);
      expect(ticketsOf(newBillId)).toEqual([]);
    }));

  it("sends the dishes leaving when a table is split and nothing is owed for them, once", () =>
    withTablePayFirst(venue, async () => {
      const { bill, newBillId } = await splitOff(1);

      expect(await statusOf(venue, newBillId)).toBe("open");
      expect(filedOf(venue, newBillId)).toEqual([]);
      expect(await waitingOn(newBillId)).toEqual([]);
      const tickets = ticketsOf(newBillId);
      expect(tickets).toHaveLength(1);
      expect(await waitingOn(bill.tabId)).toEqual(["Torte"]);
      expect(ticketsOf(bill.tabId)).toEqual([]);

      expect((await press(newBillId)).status).toBe(200);
      expect(await statusOf(venue, newBillId)).toBe("settled");
      expect(ticketsOf(newBillId)).toEqual(tickets);
    }));

  describe("dishes the device makes itself", () => {
    const makingHere = (run: () => Promise<void>) =>
      withTablePayFirst(venue, async () => {
        const [station] = venue.db.all<{ id: string }>(
          sql`select id from kitchen_stations where is_default = 1`,
        );
        await inTx(venue, (tx) => setMadeHere(tx, venue.deviceId, [station!.id]));
        try {
          await run();
        } finally {
          await inTx(venue, (tx) => setMadeHere(tx, venue.deviceId, []));
        }
      });

    it.each(["cancelling a dish", "moving a dish onto it", "joining another bill to it"])(
      "are told to it by the change and not again by the press: %s",
      (name) =>
        makingHere(async () => {
          const { held, before, change } = CHANGES[name]!;
          const bill = await savedByPayAndSend(TORTE, "Croquettes");
          const prepared = await before?.(bill);
          await storeCash(venue, bill.tabId, held);

          const answer = await change(bill, prepared as never, {});

          expect(answer.status).toBe(200);
          expect((answer.json.madeHere as { name: string }[]).map((dish) => dish.name)).toEqual(
            held === "18.00" ? ["Torte"] : ["Torte", "Croquettes"],
          );
          const closed = await press(bill.tabId);
          expect(closed.status).toBe(200);
          expect(closed.json).not.toHaveProperty("madeHere");
        }),
    );

    it("are told again when making a dish free is asked twice", () =>
      makingHere(async () => {
        const bill = await savedByPayAndSend("Croquettes");
        const path = `/api/working-orders/${bill.tabId}/adjustments`;
        const body = {
          ...(await cancelBody(venue.db, bill.tabId, 1)),
          action: "comp",
          reasonId: await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON)),
        };
        const first = await send(venue.app, venue.cookie, "POST", path, body);
        expect(first).toMatchObject({ status: 200, json: { madeHere: [{ name: "Croquettes" }] } });
        expect(await send(venue.app, venue.cookie, "POST", path, body)).toEqual(first);
      }));
  });

  it.each([
    ["", false],
    [" that needs no preparation", true],
  ])("leaves a held course%s held, through the change and the press", async (_, noPreparation) => {
    const [torte] = venue.db.all<{ id: string }>(
      sql`select id from products where name = ${TORTE}`,
    );
    const cell = { row: { kind: "product" as const, productId: torte!.id }, zoneId: null };
    if (noPreparation)
      await inTx(venue, (tx) => setRoutingCell(tx, cell, { kind: "no_preparation" }));
    try {
      const bill = await seatedHeldWith(venue, TORTE);
      await withTablePayFirst(venue, async () => {
        expect((await payAndSend(bill, "Croquettes")).status).toBe(200);
        await storeCash(venue, bill.tabId, "18.00");
        const heldTorte = () =>
          venue.db.all(sql`select l.sent_at as sentAt, t.id as ticket, t.fired_at as firedAt
            from working_order_lines l left join ticket_items t on t.working_order_line_id = l.id
            where l.working_order_id = ${bill.tabId} and l.line_no = 1`);
        const held = heldTorte();
        expect(held).toEqual([
          { sentAt: null, ticket: noPreparation ? null : expect.any(String), firedAt: null },
        ]);

        await expectStillOpen(venue, bill.tabId, await free(bill));

        expect(ticketsOf(bill.tabId)).toHaveLength(noPreparation ? 1 : 2);
        expect(heldTorte()).toEqual(held);
        expect((await press(bill.tabId)).status).toBe(200);
        expect(heldTorte()).toEqual(held);
      });
    } finally {
      if (noPreparation) await inTx(venue, (tx) => clearRoutingCell(tx, cell));
    }
  });

  it("sends nothing at a table that does not pay first", async () => {
    let bill!: Changed;
    await withTablePayFirst(venue, async () => {
      bill = await savedByPayAndSend("Croquettes");
    });

    await expectStillOpen(venue, bill.tabId, await free(bill, 1));

    expect(await dishesInKitchen(bill.tabId)).toBe(0);
  });

  it("alerts that a dish no station takes was not sent, and sends it at the press once one can", () =>
    withTablePayFirst(venue, async () => {
      const bill = await savedByPayAndSend("Croquettes");
      const stationActive = (active: boolean) =>
        inTx(venue, (tx) =>
          tx.update(kitchenStations).set({ active }).where(eq(kitchenStations.isDefault, true)),
        );
      const alerts = () =>
        venue.db.all(sql`select sale_id as saleId, json_extract(params, '$.dishes') as dishes
          from incidents where code = 'route.dish_not_sent'
          and json_extract(params, '$.workingOrderId') = ${bill.tabId}`);
      await stationActive(false);
      try {
        await expectStillOpen(venue, bill.tabId, await free(bill, 1));
        expect(await dishesInKitchen(bill.tabId)).toBe(0);
        expect(alerts()).toEqual([{ saleId: null, dishes: "Croquettes" }]);
      } finally {
        await stationActive(true);
      }
      expect((await press(bill.tabId)).status).toBe(200);
      expect(await dishesInKitchen(bill.tabId)).toBe(1);
      expect(alerts()).toHaveLength(1);
    }));

  it("alerts that a free dish waits for the answer about allergies, refuses the press until it is given, then sends it once", () =>
    withTablePayFirst(venue, async () => {
      const bill = await savedByPayAndSend("Croquettes");
      venue.db.run(sql`update parties set allergy_answer = null, allergy_answered_by = null,
        allergy_answered_at = null where id = ${bill.partyId}`);
      // An alert still open from this till would keep this bill's out.
      venue.db.run(sql`update incidents set acknowledged_at = detected_at
        where code = 'route.dish_not_sent' and acknowledged_at is null`);
      const records = fiscalRecordCount(venue);

      await expectStillOpen(venue, bill.tabId, await free(bill, 1));

      expect(await dishesInKitchen(bill.tabId)).toBe(0);
      expect(
        venue.db.all(sql`select code, json_extract(params, '$.allergyUnanswered') as unanswered
          from incidents where json_extract(params, '$.workingOrderId') = ${bill.tabId}`),
      ).toEqual([{ code: "route.dish_not_sent", unanswered: 1 }]);
      const asked = {
        submissionId: randomUUID(),
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, bill.tabId)),
      };
      expect(await press(bill.tabId, asked)).toMatchObject({
        status: 409,
        json: { code: "allergy.unanswered", params: { partyId: bill.partyId } },
      });
      expect(await statusOf(venue, bill.tabId)).toBe("open");
      expect(fiscalRecordCount(venue)).toBe(records);

      const path = `/api/parties/${bill.partyId}/allergy`;
      const answer = await send(venue.app, venue.cookie, "PUT", path, {
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevisionOf(venue, bill.tabId),
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
        paymentOrderId: bill.tabId,
      });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect((await press(bill.tabId, asked)).status).toBe(200);
      expect(await dishesInKitchen(bill.tabId)).toBe(1);
      expect(filedOf(venue, bill.tabId)).toMatchObject([{ total: 0 }]);
      expect(fiscalRecordCount(venue)).toBe(records + 1);
    }));
});

async function sentWithUnsentCroquettes(): Promise<string> {
  const id = await sentCounterOrder(venue, sendFirst, [TORTE]);
  await inTx(venue, (tx) =>
    saveCounterAddition(tx, venue, venue.operatorId, id, venue.offerFor("Croquettes")),
  );
  return id;
}

/** What staff do to a Counter order that leaves it exactly paid at `total`. */
const COUNTER_CHANGES: Record<
  string,
  { status: string; total: string; change: () => Promise<{ id: string; answer: Answer }> }
> = {
  "saving it": {
    status: "open",
    total: "18.00",
    change: async () => {
      const id = await heldCounterOrder(venue, payFirst, [TORTE, "Croquettes"]);
      await storeCash(venue, id, "18.00");
      return { id, answer: await saveOrder(id, [TORTE]) };
    },
  },
  "its automatic save": {
    status: "open",
    total: "18.00",
    change: async () => {
      const id = await heldCounterOrder(venue, payFirst, [TORTE, "Croquettes"]);
      await storeCash(venue, id, "18.00");
      return { id, answer: await saveOrder(id, [TORTE], { automatic: true }) };
    },
  },
  "sending its new dish": {
    status: "placed",
    total: "28.00",
    change: async () => {
      const id = await sentWithUnsentCroquettes();
      await storeCash(venue, id, "28.00");
      const path = `/api/working-orders/${id}/rounds`;
      const answer = await send(venue.app, venue.cookie, "POST", path, {
        submissionId: randomUUID(),
        revision: await billRevisionOf(venue, id),
        expectedEdit: await editOf(id),
        saveOnly: false,
        lines: [
          {
            workingOrderLineId: lineIdsOn(id)[1],
            menuItemId: venue.offerFor("Croquettes"),
            quantity: "1",
          },
        ],
      });
      expect(await dishesInKitchen(id)).toBe(2);
      return { id, answer };
    },
  },
  "saving it without its unsent dish": {
    status: "placed",
    total: "18.00",
    change: async () => {
      const id = await sentWithUnsentCroquettes();
      await storeCash(venue, id, "18.00");
      const answer = await saveUnchanged(id, true);
      expect(lineIdsOn(id)).toHaveLength(1);
      return { id, answer };
    },
  },
};

const handOver = (id: string) =>
  send(venue.app, venue.cookie, "POST", `/api/orders/${id}/collect`, {});

describe("a change by staff that leaves a Counter order with nothing to pay", () => {
  it.each(Object.keys(COUNTER_CHANGES))(
    "leaves it open after %s, for the button to close once and only then be handed over",
    async (name) => {
      const { status, total, change } = COUNTER_CHANGES[name]!;
      const records = fiscalRecordCount(venue);

      const { id, answer } = await change();

      await expectStillOpen(venue, id, answer, status);
      expect(answer.json.revision).toBe(await billRevisionOf(venue, id));
      expect(await handOver(id)).toMatchObject({
        status: 409,
        json: { code: "working_order.not_settled" },
      });
      expect(collectedAt(venue, id)).toBeNull();
      expect(fiscalRecordCount(venue)).toBe(records);

      for (let time = 0; time < 2; time++)
        expect(await press(id)).toMatchObject({ status: 200, json: { invoice: { total } } });
      expect(filedOf(venue, id)).toMatchObject([{ tendered: Number(total) * 100 }]);
      expect(fiscalRecordCount(venue)).toBe(records + 1);
      const handed = await handOver(id);
      expect(handed.status, JSON.stringify(handed.json)).toBeLessThan(300);
      expect(collectedAt(venue, id)).not.toBeNull();
    },
  );
});

async function closeTheDay(id: string) {
  const venueClock = await inTx(venue, (tx) => readVenueClock(tx));
  const { endAt } = businessDayBounds(venueClock, businessDayAt(venueClock, new Date()));
  const deps = {
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: clockAt(new Date(Date.parse(endAt) + 60_000).toISOString()),
  };
  const rule = { dayStartedAt: new Date(endAt), venueClock };
  return withTransaction(venue.db, (tx) =>
    issueBillAtClose(tx, deps, closeOfDayConfig(venue.cfg), id, rule),
  );
}

describe("a sent Counter order that owes nothing, moved to a table", () => {
  const nothingOwed = [["free"], ["exactly paid"]] as const;

  async function movedToTable(owing: "free" | "exactly paid") {
    const id = await sentCounterOrder(venue, sendFirst, [TORTE], {
      givenAway: owing === "free" ? [1] : [],
    });
    if (owing === "exactly paid") await storeCash(venue, id, "18.00");
    const party = await seatedWith(venue);
    await moveCounterBillTo(venue, id, party);
    expect(await statusOf(venue, id)).toBe("placed");
    expect(filedOf(venue, id)).toEqual([]);
    return { ...party, id };
  }

  it.each(nothingOwed)(
    "%s, is closed once by the button and lets its table finish",
    async (owing) => {
      const { id, partyId } = await movedToTable(owing);
      const finish = () =>
        send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/finish`, {
          expectedPartyRevision: revisionOf(venue, partyId),
        });
      const before = fiscalRecordCount(venue);
      expect((await serve(venue, { partyId }, id)).status).toBe(200);
      expect(await finish()).toMatchObject({
        status: 409,
        json: { code: "party.bill_outstanding" },
      });

      expect(await press(id)).toMatchObject({ status: 200, json: { outcome: "settled" } });
      expect((await press(id)).status).toBe(200);
      expect(fiscalRecordCount(venue)).toBe(before + 1);
      expect(await statusOf(venue, id)).toBe("settled");
      expect((await finish()).status).toBe(200);
      expect(fiscalRecordCount(venue)).toBe(before + 1);
    },
  );

  it.each(nothingOwed)("%s, is closed once by the day close", async (owing) => {
    const { id, partyId } = await movedToTable(owing);
    expect((await serve(venue, { partyId }, id)).status).toBe(200);
    const before = fiscalRecordCount(venue);
    expect(await closeTheDay(id)).toMatchObject({ kind: "issued" });
    expect(await closeTheDay(id)).toEqual({ kind: "not_due" });
    expect(fiscalRecordCount(venue)).toBe(before + 1);
    expect(await statusOf(venue, id)).toBe("settled");
  });
});

describe("a bill Pay for items reopened and left open, its card declined", () => {
  /** An 18.00 and a 10.00 dish printed, `held` stored, then the card for the first declined. */
  async function reopenedByPayForItems(held?: string) {
    const party = await printed(venue, await seatedWith(venue, TORTE, "Croquettes"));
    const id = party.tabId;
    if (held !== undefined) await takeCashContribution(venue, id, held);
    const [dish] = await dishesOf(venue, id);
    venue.card.failNextCollect();
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${id}/item-payments`,
      {
        submissionId: randomUUID(),
        picks: [{ lineId: dish!.id }],
        partyId: party.partyId,
        expectedPartyRevision: revisionOf(venue, party.partyId),
        expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, id))],
        method: "card",
        entry: "reader",
        applied: "18.00",
        tip: "0.00",
      },
    );
    expect(paid.json).toMatchObject({ payment: { outcome: "declined" } });
    expect(reopeningsOf(venue, id)).toEqual([null]);
    return id;
  }

  it.each([
    ["owes all of it", undefined, undefined],
    ["owes part of it", "10.00", undefined],
    ["holds too much", "10.00", "20.00"],
  ])("is left open by 0.00 and by the day close when it %s", async (_, held, stored) => {
    const id = await reopenedByPayForItems(held);
    if (stored !== undefined) await storeCash(venue, id, stored);
    const filed = filedOf(venue, id);
    const before = fiscalRecordCount(venue);

    const answer = await press(id);
    const atClose = await closeTheDay(id);

    expect(answer).toMatchObject({ status: 400, json: AMOUNT });
    expect(atClose).toEqual({ kind: "not_due" });
    expect(await statusOf(venue, id)).toBe("open");
    expect(reopeningsOf(venue, id)).toEqual([null]);
    expect(filedOf(venue, id)).toEqual(filed);
    expect(fiscalRecordCount(venue)).toBe(before);
  });

  it("is closed by 0.00 when it owes nothing, filing and sending nothing, and not by the day close", async () => {
    const id = await reopenedByPayForItems("10.00");
    await storeCash(venue, id, "18.00");
    const filed = filedOf(venue, id);
    const before = fiscalRecordCount(venue);
    const sent = documentsSent();

    expect(await closeTheDay(id)).toEqual({ kind: "not_due" });
    expect(await statusOf(venue, id)).toBe("open");
    expect(reopeningsOf(venue, id)).toEqual([null]);
    const answer = await press(id);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await statusOf(venue, id)).toBe("settled");
    expect(reopeningsOf(venue, id)).toEqual(["unchanged"]);
    expect(filedOf(venue, id)).toMatchObject(filed.map(({ number, total }) => ({ number, total })));
    expect(fiscalRecordCount(venue)).toBe(before);
    expect(documentsSent()).toEqual(sent);
  });

  it("is closed by 0.00 when it comes to 0.00, its receipt corrected, and not by the day close", async () => {
    const id = await reopenedByPayForItems();
    for (const { lineNo } of await dishesOf(venue, id)) await seedGivenAwayLine(venue, id, lineNo);
    const receipt = await invoiceOf(venue, id);
    const lastSale = lastSaleRowid(venue);
    const before = fiscalRecordCount(venue);

    expect(await closeTheDay(id)).toEqual({ kind: "not_due" });
    expect(fiscalRecordCount(venue)).toBe(before);
    const answer = await press(id);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(fiscalRecordCount(venue)).toBe(before + 1);
    expect(salesSince(venue, lastSale)).toEqual([[null, receipt.id, -2800]]);
    expect(reopeningsOf(venue, id)).toEqual(["printed"]);
    expect(await statusOf(venue, id)).toBe("settled");
  });
});

// Europe/Madrid, its business day turning over at 05:00. 16 March 2026 is a Monday.
const MON_2200 = "2026-03-16T21:00:00.000Z";
const MON_2230 = "2026-03-16T21:30:00.000Z";
const TUE_1200 = "2026-03-17T11:00:00.000Z";
const THU_1200 = "2026-03-19T11:00:00.000Z";

describe("the dates of a receipt closed after its payment", () => {
  it("are a Counter order's latest payment and the press, days later", async () => {
    const id = await sentCounterOrder(venue, sendFirst, [TORTE], { opened: MON_2200 });
    await storeCash(venue, id, "8.00", MON_2200);
    await storeCash(venue, id, "10.00", MON_2230);
    const answer = await press(id, {}, venue.appAt(clockAt(THU_1200)));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(filedOf(venue, id)).toMatchObject([
      { total: 1800, tendered: 1800, operationDate: "2026-03-16", issueDate: "2026-03-19" },
    ]);
  });

  it.each([
    [
      "the press alone",
      "before its business day ends",
      "2026-03-17T01:00:00.000Z",
      null,
      "2026-03-17",
    ],
    ["the day's end and the press", "days later", THU_1200, "2026-03-17", "2026-03-19"],
  ])(
    "are %s for a free Counter order pressed %s",
    async (_, _when, at, operationDate, issueDate) => {
      const id = await sentCounterOrder(venue, sendFirst, [TORTE], {
        opened: MON_2200,
        givenAway: [1],
      });
      const answer = await press(id, {}, venue.appAt(clockAt(at)));
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      expect(filedOf(venue, id)).toMatchObject([{ total: 0, operationDate, issueDate }]);
    },
  );

  it("are the same when Counter Pay saves its basket and finds the order paid", async () => {
    const id = await heldCounterOrder(venue, payFirst, [TORTE], MON_2200);
    await storeCash(venue, id, "18.00", MON_2230);
    const app = venue.appAt(clockAt(THU_1200));
    const saved = await send(app, venue.cookie, "GET", `/api/working-orders/${id}`);
    const [line] = saved.json.lines as { workingOrderLineId: string }[];
    const answer = await send(app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "18.00",
      dining: "eat_in",
      basket: {
        revision: saved.json.revision,
        lines: [
          {
            workingOrderLineId: line!.workingOrderLineId,
            menuItemId: venue.offerFor(TORTE),
            quantity: "1",
          },
        ],
      },
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(filedOf(venue, id)).toMatchObject([
      { total: 1800, tendered: 1800, operationDate: "2026-03-16", issueDate: "2026-03-19" },
    ]);
  });

  it("keep the quarter the latest payment was accepted in", async () => {
    const id = await sentCounterOrder(venue, sendFirst, [TORTE], {
      opened: "2026-03-31T19:00:00.000Z",
    });
    await storeCash(venue, id, "18.00", "2026-03-31T20:00:00.000Z");
    await inTx(venue, (tx) =>
      issueIfFullyPaid(
        tx,
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: clockAt("2026-04-02T10:00:00.000Z"),
        },
        venue.cfg,
        id,
        venue.operatorId,
        { datedByLatestAcceptance: true },
      ),
    );
    expect(filedOf(venue, id)).toMatchObject([
      { total: 1800, tendered: 1800, operationDate: "2026-03-31", issueDate: "2026-04-02" },
    ]);
  });

  it("are the day's end and the press for a table bill, as when a payment closes it", async () => {
    const { tabId } = await seatedWith(venue, TORTE);
    openedAt(venue, tabId, MON_2200);
    await storeCash(venue, tabId, "18.00", MON_2230);
    const answer = await press(tabId, {}, venue.appAt(clockAt(THU_1200)));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(filedOf(venue, tabId)).toMatchObject([
      { total: 1800, tendered: 1800, operationDate: "2026-03-17", issueDate: "2026-03-19" },
    ]);
  });

  it("are the same as the day close gives a sent Counter order the card check left open", async () => {
    const id = await sentCounterOrder(venue, sendFirst, [TORTE], { opened: MON_2200 });
    await storeCash(venue, id, "18.00", MON_2230);
    const pass = await settlePendingBillPayments({
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock: clockAt(TUE_1200),
      cfg: venue.cfg,
    });
    expect(pass.errors).toEqual([]);
    expect(await statusOf(venue, id)).toBe("placed");
    expect(filedOf(venue, id)).toEqual([]);

    await closeBillOnNextDay(venue, id, new Date(TUE_1200));
    expect(filedOf(venue, id)).toMatchObject([
      { total: 1800, tendered: 1800, operationDate: "2026-03-16", issueDate: "2026-03-17" },
    ]);
  });
});
