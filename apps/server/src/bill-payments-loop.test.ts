import { pressClose } from "./testing/exactly-paid-fixture.js";
import { collectionCancellation } from "./partial-corrective.js";
import { TORTE } from "./testing/venue-dessert.js";
import { returnedCollection } from "./testing/returned-collection.js";
import { seedNode } from "@waitron/db/testing/seed.js";
import { ALL_MODULES } from "@waitron/composition";
import { stopReturnedCollection } from "./collection-cancel.js";
import { GUEST_MAIL_SETTINGS } from "@waitron/venue-service";
import * as media from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import { putThemeInUse } from "./testing/theme-logo.js";
import { expectRepeated } from "./testing/give-back-repeat.js";
import * as reader from "./give-back-reader.js";
import { FakePaymentProvider } from "@waitron/payments/src/testing/fake-provider.js";
import { overpaidBillAlertSource } from "./overpaid-bill-alert.js";
import { chooseVenuePrinters, receiptPrinter as newPrinter } from "./testing/venue-printing.js";
import { parseSetMenuWireLines } from "./set-menu-wire-lines.js";
import { setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import {
  createOptionList,
  writeProductModifiers,
  createProduct,
  setTakeawayVatRate,
} from "@waitron/menu";
import { createStation } from "./kitchen.js";
import { addExtras } from "./testing/split-extras-venue.js";
import { offerProducts } from "./testing/zone-offers.js";
import { collectionPricing } from "./collection-pricing.js";
import { createCollectionOrder } from "./collection-order.js";
import {
  departments,
  readBusinessDayScheduleRevision,
  replaceMenuWeek,
  resolveZoneContext,
  saveMenuPeriod,
  setRoutingCell,
} from "@waitron/venue-service";
import { listCounterWaiting, markCollected } from "./working-order-counter.js";
import {
  billRevisionOf,
  closeReopening,
  lastSaleRowid,
  printReopened,
  reopenInPlace,
  salesSince,
} from "./testing/split-after-print-fixture.js";
import { getHeldOrder, listHeldOrders } from "./working-order-held-read.js";
import { requireEditableOrder } from "./working-order-edit-state.js";
import { abandonHeldOrder } from "./working-order-held-write.js";
import { runMailPass, type MailSenderDeps } from "./mail-sender.js";
import { collectionReadyMail } from "./collection-ready-mail.js";
import { collectionReleaseJob } from "./collection-release-job.js";
import { cancelGuestCollection } from "./collection-cancel-guest.js";
import { createOrderKey } from "./collection-key.js";
import { readBillEditState } from "./bill-editing.js";
import { loginWithPin } from "@waitron/identity";
import { collectionOrderView } from "./collection-view.js";
import { releaseCollection } from "./collection-release.js";
import { saveCollection } from "@waitron/orders-sales/collection.js";
import { managementPayments } from "./testing/later-sale-date-fixture.js";
import { billRefundFields } from "./testing/bill-payment-fixture.js";
import { ordersWithUnfiledPayment } from "./till-sale.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { letTheTillPrintReceipts } from "./testing/receipt-printing-till.js";
import { makeFullInvoice, setReceiptContact } from "./testing/full-invoice-give-back.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  readLiveSeriesIdTx,
  saveSettings,
  readSettings,
  readVenueClock,
  outgoingMail,
  lineServiceCancellations,
  ticketItems,
  collectionSchedule,
  refunds,
  billPayments,
  incidents,
  invoiceDeliveries,
  kitchenStations,
  parties,
  printJobs,
  products,
  sales,
  taxpayer,
  workingOrderLines,
  workingOrders,
  type SingletonRole,
  type Transaction,
} from "@waitron/db";
import { correctionTargetFor, recordReplacement, standsAtCents } from "@waitron/core";
import type { FiscalBackend } from "@waitron/fiscal";
import {
  insertCapturedPayment,
  insertFailedPayment,
  payments,
  recordRefund,
  claimAbandonedCapture,
} from "@waitron/payments";
import { createPrinter } from "@waitron/printing";
import {
  guestMenuWords,
  businessDayAt,
  decimal,
  quoteLiteral,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  workingOrderId as brandWorkingOrderId,
} from "@waitron/shared";
import { SumUpCloudProvider } from "@waitron/payments-sumup";
import { FakeSumUp } from "@waitron/payments-sumup/src/testing/fake-sumup.js";
import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import { ownsEveryPayment } from "@waitron/payments/test/seed.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import type { BillPaymentsPass } from "./bill-payments-loop.js";
import { testCardFollowUp } from "./testing/card-follow-up.js";
import { clockStopsRefund, tenderRefundIsLive } from "./tender-refund-sends.js";
import { startClockState, type StartClockState } from "./start-clock-check.js";
import { gateSeatOnStartClock, startClockGateHolds } from "./start-clock-gate.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { printSaleReceipt } from "./till-sale.js";
import { createOpenOrder, insertTabRound, priceTabRound } from "./working-order-open.js";
import { printOrderForTest } from "./testing/issue-order.js";
import type { Logger } from "./logger.js";

import {
  capturedPendingPayment,
  inTx,
  paymentRows,
  provisionBillVenue,
  refundAsManager,
  refundsSeenOn,
  seatedWith,
  fiscalRecordCount,
  send,
  statusOf,
  strandedPending,
  tabWith,
  takeContribution,
  tendersOfBill,
  torteByReaderBody,
  type BillVenue,
  withTablePayFirst,
} from "./testing/bill-venue.js";
import "./errors.js";
import {
  cancelItemHttp,
  cancelReasonId,
  GIVE_AWAY_REASON,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { descendingIds } from "./testing/descending-ids.js";

// The loop's half of a card bill payment (bill payments design §5.4, §8 tests 13 and 16): a pending
// payment nothing in this process drives is settled from its provider row, never from its age.
let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

function receiptPrinter(name: string) {
  return {
    name,
    transport: "cloud_poll" as const,
    pollId: `poll-${randomUUID()}`,
    hasCashDrawer: false,
  };
}

const settle = () =>
  settlePendingBillPayments({
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
    cfg: venue.cfg,
  });

function cardContribution(billId: string, amount: string) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "card",
    entry: "reader",
    applied: amount,
    tip: "0.00",
  });
}

function balance(billId: string) {
  return send(venue.app, venue.cookie, "GET", `/api/working-orders/${billId}/payments`);
}

/** The bill payments and refunds the database still holds pending. */
function stillPending(): number {
  const [row] = venue.db.all<{ n: number }>(
    sql`select (select count(*) from bill_payments where state = 'pending')
             + (select count(*) from refunds where state = 'pending') as n`,
  );
  return row!.n;
}

async function stateOf(billPaymentId: string): Promise<string> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ state: billPayments.state })
      .from(billPayments)
      .where(eq(billPayments.id, billPaymentId)),
  );
  return row!.state;
}

async function alertsFor(billPaymentId: string) {
  return (await incidentsOf("payment.bill_settle_failed")).filter(
    (row) => (row.params as { billPaymentId?: string }).billPaymentId === billPaymentId,
  );
}

/** Runs `fn` while the database refuses a sale of this bill, as an invoice that cannot be issued. */
async function refusingSalesOf<T>(billId: string, fn: () => Promise<T>): Promise<T> {
  // A trigger body takes no bound value, so the id is written into it.
  venue.db.run(
    sql.raw(
      `create trigger refuse_one_sale before insert on sales ` +
        `when new.working_order_id = '${billId}' begin select raise(abort, 'refused for the test'); end`,
    ),
  );
  try {
    return await fn();
  } finally {
    venue.db.run(sql`drop trigger refuse_one_sale`);
  }
}

/** The loop's alerts name the payment check, never the device that took the payment. */
async function incidentsOf(code: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ params: incidents.params })
      .from(incidents)
      .where(
        and(
          eq(incidents.code, code),
          eq(incidents.source, "payment_check"),
          isNull(incidents.deviceId),
        ),
      ),
  );
}

/** A pending card payment whose provider row captured 30.00 against the 35.00 it was for. */
async function mismatchedPending(billId: string, device?: { deviceId: string }): Promise<string> {
  const id = await strandedPending(venue, billId, 3000, 500, device);
  await inTx(venue, (tx) =>
    insertCapturedPayment(tx, {
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      workingOrderId: brandWorkingOrderId(billId),
      provider: "fake",
      paymentRef: `mismatch-${randomUUID()}`,
      amount: decimal("30.00"),
      settledAt: new Date(),
      billPaymentId: id,
    }),
  );
  return id;
}

describe("recovery after a crash (design §8 test 13)", () => {
  it.each([
    { issued: true, fault: undefined },
    { issued: false, fault: "station" },
    { issued: true, fault: "station" },
    { issued: false, fault: "allergy" },
  ])("settles a captured table round (issued=$issued, fault=$fault)", async ({ issued, fault }) => {
    const stationClosed = fault === "station";
    const { tabId, partyId } = await seatedWith(venue);
    const setDefaultStationActive = (active: boolean) =>
      inTx(venue, (tx) =>
        tx.update(kitchenStations).set({ active }).where(eq(kitchenStations.isDefault, true)),
      );
    await withTablePayFirst(venue, async () => {
      try {
        await inTx(venue, async (tx) => {
          const dishes = ["Seafood rice", "Steak"].map((name) => ({
            menuItemId: venue.offerFor(name),
            quantity: "1",
          }));
          const round = await priceTabRound(tx, venue.cfg, tabId, dishes);
          await insertTabRound(tx, venue.cfg, round, round.rows);
          if (stationClosed) {
            const [grill] = await tx
              .insert(kitchenStations)
              .values({ name: `Grill for ${tabId}` })
              .returning();
            await tx
              .update(workingOrderLines)
              .set({ makeAtStationId: grill!.id })
              .where(
                and(eq(workingOrderLines.workingOrderId, tabId), eq(workingOrderLines.lineNo, 2)),
              );
          }
        });
        if (issued)
          await printOrderForTest(
            {
              db: venue.db,
              backend: venue.backend,
              clock: venue.clock,
              admission: testTradingAdmission(),
            },
            venue.cfg,
            tabId,
            venue.operatorId,
          );
        const paymentId = await capturedPendingPayment(venue, tabId, 6000);
        if (stationClosed) await setDefaultStationActive(false);
        if (fault === "allergy")
          await inTx(venue, (tx) =>
            tx
              .update(parties)
              .set({
                allergyAnswer: null,
                allergyAnsweredBy: null,
                allergyAnsweredAt: null,
              })
              .where(eq(parties.id, partyId)),
          );
        const read = () =>
          venue.db.all(sql`
        select l.sent_at as stamp, t.id as ticket
          from working_order_lines l left join ticket_items t on t.working_order_line_id = l.id
          where l.working_order_id = ${tabId} order by l.line_no`);
        const unsent = { stamp: null, ticket: null };
        const sent = { stamp: expect.any(String), ticket: expect.any(String) };
        expect(read()).toEqual([unsent, unsent]);
        expect(await settle()).toMatchObject({ received: 1 });
        expect(await settle()).toMatchObject({ received: 0 });
        expect(await stateOf(paymentId)).toBe("received");
        expect(await statusOf(venue, tabId)).toBe("settled");
        expect(fiscalRecordCount(venue, tabId)).toBe(1);
        expect(read()).toEqual([
          fault === undefined ? sent : unsent,
          fault === "allergy" ? unsent : sent,
        ]);
        const missed = venue.db.all<{ params: string }>(sql`
        select params from incidents where code = 'route.dish_not_sent'
          and json_extract(params, '$.workingOrderId') = ${tabId}`);
        const expected = stationClosed
          ? { dishes: "Seafood rice" }
          : { dishes: "Seafood rice, Steak", allergyUnanswered: true };
        expect(missed.map(({ params }) => JSON.parse(params))).toMatchObject(
          fault === undefined ? [] : [expected],
        );
      } finally {
        if (stationClosed) await setDefaultStationActive(true);
      }
    });
  });

  it("finalises a card the provider captured, once, issuing the invoice it completes", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    venue.card.crashNextCollect("captured");

    const crashed = await cardContribution(billId, "35.00");
    const [payment] = await paymentRows(venue, billId);
    expect(await ordersWithUnfiledPayment(venue.db, [billId])).toEqual(new Set([billId]));
    const first = await settle();
    expect(await ordersWithUnfiledPayment(venue.db, [billId])).toEqual(new Set());
    const second = await settle();

    expect(crashed.status).toBe(500);
    expect(payment).toMatchObject({ state: "pending" });
    expect(first).toMatchObject({ received: 1 });
    expect(second).toMatchObject({ received: 0, failed: 0 });
    expect(await stateOf(payment!.id)).toBe("received");
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    expect(await tendersOfBill(venue, billId)).toMatchObject([
      { method: "card", amount: 3500, billPaymentId: payment!.id, saleDeviceId: venue.deviceId },
    ]);
    const [provided] = await inTx(venue, (tx) =>
      tx
        .select({ saleId: payments.saleId })
        .from(payments)
        .where(eq(payments.billPaymentId, payment!.id)),
    );
    expect(provided!.saleId).not.toBeNull();
  });

  it("two passes at once settle a captured card once, both without errors", async () => {
    venue.db.run(
      sql`update bill_payments set state = 'failed', failed_at = ${new Date().toISOString()} where state = 'pending'`,
    );
    const billId = await tabWith(venue, "Seafood rice");
    venue.card.crashNextCollect("captured");
    expect((await cardContribution(billId, "35.00")).status).toBe(500);
    const [payment] = await paymentRows(venue, billId);

    const passes = await Promise.all([settle(), settle()]);

    expect(passes.map((pass) => pass.errors)).toEqual([[], []]);
    expect(passes.reduce((sum, pass) => sum + pass.received, 0)).toBe(1);
    expect(await stateOf(payment!.id)).toBe("received");
    expect(fiscalRecordCount(venue, billId)).toBe(1);
  });

  it("files the invoice under the device that took the payment, not the loop's", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    await capturedPendingPayment(venue, billId, 3500);
    expect(venue.device2Id).not.toBe(venue.cfg.origin.deviceId);

    await settle();

    expect(
      venue.db.all(sql`select source, device_id from sales where working_order_id = ${billId}`),
    ).toEqual([{ source: "device", device_id: venue.device2Id }]);
  });

  it("leaves a card whose provider row is still attempting pending, holding the bill", async () => {
    const billId = await tabWith(venue, "Seafood rice", TORTE);
    venue.card.crashNextCollect("attempting");
    await cardContribution(billId, "20.00");
    const [payment] = await paymentRows(venue, billId);

    const pass = await settle();
    const voided = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2);

    expect(pass).toMatchObject({ received: 0, failed: 0 });
    expect(pass.pending).toBe(await stillPending());
    expect(pass.pending).toBeGreaterThanOrEqual(1);
    expect(await stateOf(payment!.id)).toBe("pending");
    expect((await balance(billId)).json).toMatchObject({ reserved: "20.00" });
    expect(voided.status).toBe(409);
    expect(voided.json).toMatchObject({ code: "order.payment_in_flight" });
    expect(fiscalRecordCount(venue, billId)).toBe(0);
  });

  it("records a recovered short capture once, reducing the tip before leaving bill money outstanding", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const id = await mismatchedPending(billId);
    expect(await settle()).toMatchObject({ received: 1 });
    expect(await settle()).toMatchObject({ received: 0 });
    expect(await stateOf(id)).toBe("received");
    expect(
      venue.db.get(sql`select remaining_after as remaining from bill_payments where id = ${id}`),
    ).toEqual({ remaining: 500 });
    expect((await balance(billId)).json).toMatchObject({
      received: "30.00",
      tips: "0.00",
      outstanding: "5.00",
      reserved: "0.00",
    });
    expect(fiscalRecordCount(venue, billId)).toBe(0);
  });

  it("records recovered actual money on two bills independently", async () => {
    venue.db.run(
      sql`update bill_payments set state = 'failed', failed_at = ${new Date().toISOString()} where state = 'pending'`,
    );
    const bills = [await tabWith(venue, "Seafood rice"), await tabWith(venue, "Seafood rice")];
    const first = await mismatchedPending(bills[0]!);
    const second = await mismatchedPending(bills[1]!, { deviceId: venue.deviceId });
    expect(await settle()).toMatchObject({ received: 2 });
    expect([await stateOf(first), await stateOf(second)]).toEqual(["received", "received"]);
    for (const bill of bills)
      expect((await balance(bill)).json).toMatchObject({
        received: "30.00",
        tips: "0.00",
        outstanding: "5.00",
      });
  });
});

describe("the loop's own edges", () => {
  it.each([
    [true, false],
    [false, false],
    [true, true],
    [false, true],
  ])(
    "releases a confirmed noncharge only with automatic audit = %s (counted = %s)",
    async (automatic, counted) => {
      const billId = await tabWith(venue, "Seafood rice");
      const id = await strandedPending(venue, billId, 2000);
      if (counted) {
        await venue.db
          .update(billPayments)
          .set({
            readerChoice: "count-paid",
            readerChosenBy: venue.operatorId,
            readerChosenAt: new Date().toISOString(),
          })
          .where(eq(billPayments.id, id));
        expect((await balance(billId)).json).toMatchObject({ outstanding: "15.00" });
      }
      const paymentRef = randomUUID();
      await inTx(venue, async (tx) => {
        await insertFailedPayment(tx, {
          origin: venue.cfg.origin,
          nodeId: venue.cfg.nodeId,
          workingOrderId: brandWorkingOrderId(billId),
          provider: "stripe",
          paymentRef,
          amount: decimal("20.00"),
          billPaymentId: id,
        });
        const [provided] = await tx
          .select({ id: payments.id })
          .from(payments)
          .where(eq(payments.paymentRef, paymentRef));
        await tx
          .update(payments)
          .set({
            resolvedBy: automatic ? null : venue.adminId,
            resolutionOutcome: "failed",
            resolutionCancelledAtProvider: true,
            resolutionProviderStatus: "canceled",
            resolvedAt: venue.clock.now().instant.toISOString(),
          })
          .where(eq(payments.id, provided!.id));
      });
      await settle();
      expect(await stateOf(id)).toBe(automatic ? "failed" : "pending");
      expect((await balance(billId)).json).toMatchObject({
        reserved: automatic ? "0.00" : "20.00",
        outstanding: automatic ? "35.00" : "15.00",
      });
      expect(fiscalRecordCount(venue, billId)).toBe(0);
    },
  );

  it("dates a capture whose provider row carries no time at the pass", async () => {
    const billId = await tabWith(venue, "Seafood rice", TORTE);
    const id = await strandedPending(venue, billId, 1000);
    const paymentRef = `untimed-${randomUUID()}`;
    await inTx(venue, (tx) =>
      insertCapturedPayment(tx, {
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        workingOrderId: brandWorkingOrderId(billId),
        provider: "fake",
        paymentRef,
        amount: decimal("10.00"),
        settledAt: new Date(),
        billPaymentId: id,
      }),
    );
    venue.db.run(sql`update payments set settled_at = null where payment_ref = ${paymentRef}`);
    const before = Date.now();

    const pass = await settle();

    expect(pass).toMatchObject({ received: 1 });
    const [row] = await inTx(venue, (tx) =>
      tx
        .select({ receivedAt: billPayments.receivedAt })
        .from(billPayments)
        .where(eq(billPayments.id, id)),
    );
    expect(Date.parse(row!.receivedAt!)).toBeGreaterThanOrEqual(before - 1000);
  });

  it("reports a payment it could not settle and carries on with the next", async () => {
    const stuckBill = await tabWith(venue, "Seafood rice");
    const stuck = await strandedPending(venue, stuckBill, 1000);
    const freeBill = await tabWith(venue, "Seafood rice");
    const free = await strandedPending(venue, freeBill, 1000);
    // A trigger body takes no bound value, so the id is written into it.
    venue.db.run(
      sql.raw(
        `create trigger refuse_one_bill_payment before update on bill_payments ` +
          `when old.id = '${stuck}' begin select raise(abort, 'refused for the test'); end`,
      ),
    );
    let pass;
    try {
      pass = await settle();
    } finally {
      venue.db.run(sql`drop trigger refuse_one_bill_payment`);
    }

    expect(pass.errors).toEqual([
      { billPaymentId: stuck, error: expect.stringContaining("refused for the test") },
    ]);
    expect(await stateOf(stuck)).toBe("pending");
    expect(await stateOf(free)).toBe("failed");
    await settle();
  });

  it("raises one alert for a captured card whose invoice cannot be issued, leaving it pending", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const id = await capturedPendingPayment(venue, billId, 3500);
    let first, second;
    await refusingSalesOf(billId, async () => {
      first = await settle();
      second = await settle();
    });

    expect(first!.errors).toEqual([
      { billPaymentId: id, error: expect.stringContaining("refused for the test") },
    ]);
    expect(second!.errors).toHaveLength(1);
    expect(await stateOf(id)).toBe("pending");
    expect(fiscalRecordCount(venue, billId)).toBe(0);
    const raised = await incidentsOf("payment.bill_settle_failed");
    expect(raised).toEqual([
      {
        params: {
          billPaymentId: id,
          workingOrderId: billId,
          amount: "35.00",
          errorCode: "unknown",
        },
      },
    ]);
    await settle();
    expect(await stateOf(id)).toBe("received");
  });

  it("raises no such alert for a payment no card was charged for", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const id = await strandedPending(venue, billId, 1000);
    const before = await incidentsOf("payment.bill_settle_failed");
    venue.db.run(
      sql.raw(
        `create trigger refuse_one_bill_payment before update on bill_payments ` +
          `when old.id = '${id}' begin select raise(abort, 'refused for the test'); end`,
      ),
    );
    try {
      await settle();
    } finally {
      venue.db.run(sql`drop trigger refuse_one_bill_payment`);
    }

    expect(await incidentsOf("payment.bill_settle_failed")).toEqual(before);
    await settle();
  });

  it("reports an alert it could not record beside the failure, and carries on with the next", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const id = await capturedPendingPayment(venue, billId, 3500);
    const freeBill = await tabWith(venue, "Seafood rice");
    const free = await strandedPending(venue, freeBill, 1000);
    venue.db.run(
      sql.raw(
        `create trigger refuse_incidents before insert on incidents ` +
          `when new.code = 'payment.bill_settle_failed' ` +
          `begin select raise(abort, 'no alert for the test'); end`,
      ),
    );
    let pass;
    try {
      pass = await refusingSalesOf(billId, settle);
    } finally {
      venue.db.run(sql`drop trigger refuse_incidents`);
    }

    expect(pass.errors).toEqual([
      { billPaymentId: id, error: expect.stringContaining("refused for the test") },
      { billPaymentId: id, error: expect.stringContaining("no alert for the test") },
    ]);
    expect(await stateOf(free)).toBe("failed");
    await settle();
  });
});

describe("the invoice a finished card payment issues", () => {
  it("leaves both completed cards without automatic receipts", async () => {
    const [r1, r2] = await inTx(venue, async (tx) => [
      await createPrinter(tx, receiptPrinter("R1")),
      await createPrinter(tx, receiptPrinter("R2")),
    ]);
    const a = { deviceId: venue.deviceId };
    const b = { deviceId: venue.device2Id };
    const held = venue.db.all<{ id: string; receipt_printer_id: string | null }>(
      sql`select id, receipt_printer_id from devices where id in (${a.deviceId}, ${b.deviceId})`,
    );
    venue.db.run(sql`update devices set receipt_printer_id = ${r1!.id} where id = ${a.deviceId}`);
    venue.db.run(sql`update devices set receipt_printer_id = ${r2!.id} where id = ${b.deviceId}`);
    try {
      const onA = await tabWith(venue, "Seafood rice");
      const onB = await tabWith(venue, "Seafood rice");
      await capturedPendingPayment(venue, onA, 3500, a);
      await capturedPendingPayment(venue, onB, 3500, b);

      expect(await settle()).toMatchObject({ received: 2 });

      const printed = venue.db.all<{ printer_id: string; kind: string; bill_id: string }>(
        sql`select print_jobs.printer_id, print_jobs.kind, sales.working_order_id as bill_id
            from print_jobs join sales on sales.id = print_jobs.sale_id
            where sales.working_order_id in (${onA}, ${onB})`,
      );
      expect(printed).toEqual([]);
    } finally {
      for (const row of held) {
        venue.db.run(
          sql`update devices set receipt_printer_id = ${row.receipt_printer_id} where id = ${row.id}`,
        );
      }
    }
  });
});

describe("the guests a finished card payment's receipt prints", () => {
  async function countGuests(billId: string, guestCount: number): Promise<void> {
    const [party] = venue.db.all<{ id: string; revision: number }>(
      sql`select parties.id, parties.revision from parties
          join working_orders on working_orders.party_id = parties.id
          where working_orders.id = ${billId}`,
    );
    const counted = await send(venue.app, venue.cookie, "PUT", `/api/parties/${party!.id}/guests`, {
      expectedPartyRevision: party!.revision,
      guestCount,
    });
    expect(counted.status).toBe(200);
  }

  it("stores the party's count when the loop files it, and a Reprint after a change prints that count", async () => {
    const r = await inTx(venue, (tx) => createPrinter(tx, receiptPrinter("Guests")));
    const held = venue.db.all<{ id: string; receipt_printer_id: string | null }>(
      sql`select id, receipt_printer_id from devices where id = ${venue.cfg.origin.deviceId}`,
    );
    venue.db.run(
      sql`update devices set receipt_printer_id = ${r.id} where id = ${venue.cfg.origin.deviceId}`,
    );
    try {
      const billId = await tabWith(venue, "Seafood rice");
      await countGuests(billId, 4);
      await capturedPendingPayment(venue, billId, 3500, { deviceId: venue.cfg.origin.deviceId });

      expect(await settle()).toMatchObject({ received: 1 });
      const stored = await inTx(venue, (tx) =>
        tx
          .select({ saleId: sales.id, guests: sales.receiptGuestCount })
          .from(sales)
          .where(eq(sales.workingOrderId, billId)),
      );
      expect(stored).toEqual([{ saleId: expect.any(String), guests: 4 }]);

      await printSaleReceipt(
        { db: venue.db, backend: venue.backend },
        venue.cfg,
        billId,
        "original",
      );
      await countGuests(billId, 6);
      await printSaleReceipt(
        { db: venue.db, backend: venue.backend },
        venue.cfg,
        billId,
        "duplicate",
      );
      const copies = await inTx(venue, (tx) =>
        tx
          .select({ payload: printJobs.payload })
          .from(printJobs)
          .where(eq(printJobs.saleId, stored[0]!.saleId))
          .orderBy(sql`rowid`),
      );
      expect(copies).toHaveLength(2);
      expect(decodeTicket(copies.at(-1)!.payload)).toContain("4 comensales");
    } finally {
      for (const row of held) {
        venue.db.run(
          sql`update devices set receipt_printer_id = ${row.receipt_printer_id} where id = ${row.id}`,
        );
      }
    }
  });
});

describe("a pending card with no provider row (design §8 test 16)", () => {
  it("is failed by the loop, releasing its reservation", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const id = await strandedPending(venue, billId, 2000);

    const pass = await settle();

    expect(pass).toMatchObject({ failed: 1 });
    expect(await stateOf(id)).toBe("failed");
    expect((await balance(billId)).json).toMatchObject({ reserved: "0.00", outstanding: "35.00" });
  });

  it("stays pending on a bill from a copy: the reader's row may not have reached it", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const id = await strandedPending(venue, billId, 2000);
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ beforeRestore: true }).where(eq(workingOrders.id, billId)),
    );
    const [before] = await inTx(venue, (tx) =>
      tx.select().from(billPayments).where(eq(billPayments.id, id)),
    );
    const pendingBefore = venue.db.all<{ n: number }>(
      sql`select count(*) as n from bill_payments where state = 'pending'`,
    )[0]!.n;

    const pass = await settle();

    expect(pass).toMatchObject({ failed: 0, pending: pendingBefore });
    const [after] = await inTx(venue, (tx) =>
      tx.select().from(billPayments).where(eq(billPayments.id, id)),
    );
    expect(after).toEqual(before);
    expect((await balance(billId)).json).toMatchObject({ reserved: "20.00" });
  });

  it("stays pending when its provider row says failed: that word is not trusted", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const id = await strandedPending(venue, billId, 2000);
    await inTx(venue, (tx) =>
      insertFailedPayment(tx, {
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        workingOrderId: brandWorkingOrderId(billId),
        provider: "fake",
        paymentRef: `failed-${randomUUID()}`,
        amount: decimal("20.00"),
        billPaymentId: id,
      }),
    );

    const pass = await settle();

    expect(pass).toMatchObject({ received: 0, failed: 0 });
    expect(await stateOf(id)).toBe("pending");
  });

  it("is left alone while its card is at a reader in this process", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const release = venue.card.holdNextCollect();
    const calls = venue.card.collectCalls.length;
    const paying = cardContribution(billId, "20.00");
    await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));
    const [payment] = await paymentRows(venue, billId);

    const pass = await settle();
    const during = await stateOf(payment!.id);
    release();
    const paid = await paying;

    expect(pass).toMatchObject({ failed: 0 });
    expect(during).toBe("pending");
    expect(paid.json).toMatchObject({ outcome: "received" });
  });
});

describe("a SumUp card with no answer at first, then no charge", () => {
  /** The venue's card payments go to SumUp's own code over its test double until the test ends. */
  function sumUpAtTheReader() {
    const client = new FakeSumUp();
    const provider = new SumUpCloudProvider({
      captureAlerts,
      client,
      db: venue.db,
      incidents: () => Promise.resolve(true),
      poll: { maxAttempts: 1, intervalMs: 0, sleep: () => Promise.resolve() },
    });
    const collect = provider.collect.bind(provider);
    vi.spyOn(provider, "collect").mockImplementation((params) =>
      collect({ ...params, readerRef: "rdr_test" }),
    );
    const pool = vi.spyOn(venue.pool, "get").mockResolvedValue(provider);
    onTestFinished(() => pool.mockRestore());
    return {
      client,
      async answerLate(billPaymentId: string, status: "FAILED" | "CANCELLED") {
        const [row] = await venue.db
          .select({ ref: payments.externalRef })
          .from(payments)
          .where(eq(payments.billPaymentId, billPaymentId));
        client.setStatus(row!.ref!, status);
      },
      async minuteJob(cfg = venue.cfg) {
        const owners = await ownsEveryPayment(venue.db);
        await testCardFollowUp({
          sweepProviders: async () => [provider],
          owners: () => owners,
          settle: () =>
            settlePendingBillPayments({
              admission: testTradingAdmission(),
              db: venue.db,
              backend: venue.backend,
              clock: venue.clock,
              cfg,
            }),
        }).pass({ now: new Date(), signal: new AbortController().signal });
      },
    };
  }

  const salesOf = (billId: string) =>
    venue.db
      .select({ total: sales.total, correctsSaleId: sales.correctsSaleId })
      .from(sales)
      .where(eq(sales.workingOrderId, billId));

  it.each(["FAILED", "CANCELLED"] as const)(
    "the minute job alone makes the amount owed again and a new card closes the bill: %s",
    async (status) => {
      const sumup = sumUpAtTheReader();
      const billId = await tabWith(venue, "Seafood rice");
      sumup.client.stallNext();
      expect((await cardContribution(billId, "35.00")).json).toMatchObject({ outcome: "timeout" });
      const [silent] = await paymentRows(venue, billId);
      await sumup.minuteJob();
      expect((await balance(billId)).json).toMatchObject({
        reserved: "35.00",
        outstanding: "0.00",
      });

      await sumup.answerLate(silent!.id, status);
      await sumup.minuteJob();

      expect((await balance(billId)).json).toMatchObject({
        reserved: "0.00",
        outstanding: "35.00",
      });
      expect(await stateOf(silent!.id)).toBe("failed");
      expect(await statusOf(venue, billId)).toBe("open");
      expect(fiscalRecordCount(venue, billId)).toBe(0);

      expect((await cardContribution(billId, "35.00")).json).toMatchObject({ outcome: "received" });
      expect(await statusOf(venue, billId)).toBe("settled");
      expect(await salesOf(billId)).toEqual([{ total: 3500, correctsSaleId: null }]);
      expect(fiscalRecordCount(venue, billId)).toBe(1);
    },
  );

  it.each([
    { dish: "goes back", limit: undefined, billStatus: "open", filed: [] },
    {
      dish: "cannot go back",
      limit: "20.00",
      billStatus: "settled",
      filed: [{ total: 300, correctsSaleId: null }],
    },
  ])(
    "after Pay for items the minute job files the table bill's receipt only when the dish $dish",
    async ({ limit, billStatus, filed }) => {
      const sumup = sumUpAtTheReader();
      const billId = await tabWith(venue, "Small beer", TORTE);
      await takeContribution(venue, billId, "3.00");
      sumup.client.stallNext();
      const answer = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${billId}/item-payments`,
        await torteByReaderBody(venue, billId),
      );
      expect(answer.json).toMatchObject({ payment: { outcome: "timeout" } });
      const itemsBill = answer.json.billId as string;
      const [silent] = await paymentRows(venue, itemsBill);
      await sumup.minuteJob();
      expect(await stateOf(silent!.id)).toBe("pending");
      const before = fiscalRecordCount(venue);

      await sumup.answerLate(silent!.id, "FAILED");
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      await sumup
        .minuteJob(
          limit === undefined
            ? venue.cfg
            : { ...venue.cfg, simplifiedInvoiceLimit: decimal(limit) },
        )
        .finally(() => warn.mockRestore());

      expect(await stateOf(silent!.id)).toBe("failed");
      expect(await statusOf(venue, billId)).toBe(billStatus);
      expect(await salesOf(billId)).toEqual(filed);
      expect(await salesOf(itemsBill)).toEqual([]);
      expect(fiscalRecordCount(venue) - before).toBe(filed.length);
      const owing = limit === undefined ? billId : itemsBill;
      expect((await balance(owing)).json).toMatchObject({
        reserved: "0.00",
        outstanding: "18.00",
      });
    },
  );
});

describe("rows written within one millisecond", () => {
  const COUNT = 6;

  /** Runs one pass while the database refuses every change to `ids` in `table`, so each of them
   * lands in the pass's errors, in the order the pass reached it. */
  async function passRefusing(table: string, ids: readonly string[]) {
    // A trigger body takes no bound value, so the ids are written into it.
    venue.db.run(
      sql`create trigger refuse_these before update on ${sql.identifier(table)}
        when old.id in (${sql.raw(ids.map(quoteLiteral).join(", "))})
        begin select raise(abort, 'refused for the test'); end`,
    );
    try {
      return await settle();
    } finally {
      venue.db.run(sql`drop trigger refuse_these`);
    }
  }

  /** A bill payment on each of `bills`, written in that order, all in one millisecond. */
  async function writeBillPayments(bills: readonly string[], state: "pending" | "received") {
    const at = new Date().toISOString();
    const id = descendingIds();
    const written: string[] = [];
    for (const workingOrderId of bills) {
      const [row] = await inTx(venue, (tx) =>
        tx
          .insert(billPayments)
          .values({
            id: id(),
            workingOrderId,
            submissionId: randomUUID(),
            fingerprint: "stranded",
            kind: "contribution",
            method: "card",
            applied: 1000,
            state,
            receivedAt: state === "received" ? at : null,
            requestedBy: venue.operatorId,
            source: "device",
            deviceId: venue.device2Id,
            createdAt: at,
          })
          .returning({ id: billPayments.id }),
      );
      if (state === "received") {
        await inTx(venue, (tx) =>
          insertCapturedPayment(tx, {
            origin: venue.cfg.origin,
            nodeId: venue.cfg.nodeId,
            workingOrderId: brandWorkingOrderId(workingOrderId),
            provider: "fake",
            paymentRef: randomUUID(),
            amount: decimal("10.00"),
            settledAt: new Date(at),
            billPaymentId: row!.id,
          }),
        );
      }
      written.push(row!.id);
    }
    return written;
  }

  async function bills(): Promise<string[]> {
    const opened: string[] = [];
    for (let made = 0; made < COUNT; made++) opened.push(await tabWith(venue, "Seafood rice"));
    return opened;
  }

  it("settles the pending card payments in the order they were taken", async () => {
    const taken = await writeBillPayments(await bills(), "pending");

    const pass = await passRefusing("bill_payments", taken);

    expect(pass.errors).toEqual(
      taken.map((billPaymentId) => ({
        billPaymentId,
        error: expect.stringContaining("refused for the test") as unknown,
      })),
    );
    await settle();
  });

  it("settles the pending card refunds in the order they were asked for", async () => {
    // The payments are written the other way round from their refunds.
    const paid = (await writeBillPayments((await bills()).reverse(), "received")).reverse();
    const at = new Date().toISOString();
    const id = descendingIds();
    const asked: string[] = [];
    for (const billPaymentId of paid) {
      const [row] = await inTx(venue, (tx) =>
        tx
          .insert(refunds)
          .values({
            id: id(),
            billPaymentId,
            ...billRefundFields(tx, venue.cfg.nodeId, billPaymentId),
            submissionId: randomUUID(),
            fingerprint: "f",
            appliedAmount: 100,
            reason: "error",
            authorizedBy: venue.operatorId,
            requestedBy: venue.operatorId,
            source: "device",
            deviceId: venue.device2Id,
            state: "pending",
            createdAt: at,
          })
          .returning({ id: refunds.id }),
      );
      asked.push(row!.id);
    }

    const recover = () =>
      recoverTenderRefunds({
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        cfg: venue.cfg,
        admission: testTradingAdmission(),
      });
    venue.db.run(
      sql`create trigger refuse_refund_update before update on refunds
        when old.id in (${sql.raw(asked.map(quoteLiteral).join(", "))})
        begin select raise(abort, 'refused for the test: ' || old.id); end`,
    );
    try {
      await expect(recover()).rejects.toMatchObject({
        errors: asked.map((refundId) =>
          expect.objectContaining({ message: `refused for the test: ${refundId}` }),
        ),
      });
    } finally {
      venue.db.run(sql`drop trigger refuse_refund_update`);
    }
    await recover();
  });
});

describe("bill settlement in card follow-up", () => {
  const now = new Date("2026-09-27T12:00:00Z");
  const ctx = { now, signal: new AbortController().signal };
  const passOf = (counts: Partial<BillPaymentsPass>): BillPaymentsPass => ({
    received: 0,
    failed: 0,
    pending: 0,
    errors: [],
    ...counts,
  });

  it("schedules another check in five seconds while a guest checkout waits", async () => {
    const job = testCardFollowUp({ settle });
    const previous = await job.pass(ctx);
    const { paymentId } = await customerOrder("initiated");
    expect((await job.pass(ctx)).nextDueAt).toEqual(new Date("2026-09-27T12:00:05Z"));
    await venue.db
      .update(payments)
      .set({
        state: "captured",
        externalRef: randomUUID(),
        settledAt: venue.clock.now().instant.toISOString(),
      })
      .where(eq(payments.billPaymentId, paymentId));
    expect(await job.pass(ctx)).toEqual(previous);
    expect(await stateOf(paymentId)).toBe("received");
  });

  it("settles only on the primary, reading the role each pass", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const id = await strandedPending(venue, billId, 2000);
    let role: SingletonRole = "secondary";
    const job = testCardFollowUp({ settle }, { getRole: () => role });
    await job.pass(ctx);
    expect(await stateOf(id)).toBe("pending");
    role = "primary";
    await job.pass(ctx);
    expect(await stateOf(id)).toBe("failed");
  });

  it.each([
    [null, 0, null],
    [null, 1, "2026-09-27T12:01:00.000Z"],
    ["2026-09-27T13:00:00.000Z", 0, "2026-09-27T13:00:00.000Z"],
    ["2026-09-27T13:00:00.000Z", 1, "2026-09-27T12:01:00.000Z"],
    ["2026-09-27T12:00:10.000Z", 1, "2026-09-27T12:00:10.000Z"],
  ])(
    "a previous due time of %s with %s pending comes back at %s",
    async (previous, pending, expected) => {
      const log = vi.fn<Logger>();
      const job = testCardFollowUp(
        {
          settle: async () => passOf({ pending }),
          recoverRefunds: async () => ({
            pending: 0,
            nextDueAt: previous ? new Date(previous) : null,
          }),
        },
        { log },
      );
      const report = await job.pass(ctx);
      expect(report.nextDueAt?.toISOString() ?? null).toBe(expected);
      expect(log).not.toHaveBeenCalled();
    },
  );

  it("writes no invoice and dates no card when the stepdown arrives before the first card is tried", async () => {
    venue.db.run(
      sql`update bill_payments set state = 'failed', failed_at = ${new Date().toISOString()} where state = 'pending'`,
    );
    const firstBill = await tabWith(venue, "Seafood rice");
    const first = await capturedPendingPayment(venue, firstBill, 3500);
    const secondBill = await tabWith(venue, "Seafood rice");
    const second = await capturedPendingPayment(venue, secondBill, 3500);
    const stop = new AbortController();
    const log = vi.fn<Logger>();
    let clockReads = 0;
    const deps = {
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock: {
        ...venue.clock,
        now: () => {
          clockReads += 1;
          return venue.clock.now();
        },
      },
      cfg: venue.cfg,
      clockUnconfirmed: () => {
        stop.abort();
        return false;
      },
      log,
    };
    const job = testCardFollowUp(
      { settle: (stopSignal) => settlePendingBillPayments(deps, stopSignal) },
      { log },
    );

    await job.pass({ now, signal: stop.signal });

    expect(await stateOf(first)).toBe("pending");
    expect(await stateOf(second)).toBe("pending");
    expect(fiscalRecordCount(venue, firstBill)).toBe(0);
    expect(fiscalRecordCount(venue, secondBill)).toBe(0);
    expect(clockReads).toBe(0);
    expect(log.mock.calls.filter(([, event]) => event === "bill_payment.settle_failed")).toEqual(
      [],
    );
    expect(await alertsFor(first)).toEqual([]);
    expect(await alertsFor(second)).toEqual([]);

    await settle();

    expect(await stateOf(first)).toBe("received");
    expect(await stateOf(second)).toBe("received");
    expect(fiscalRecordCount(venue, firstBill)).toBe(1);
    expect(fiscalRecordCount(venue, secondBill)).toBe(1);
  });

  it("writes no invoice when the stepdown arrives after the card was dated, before its transaction", async () => {
    venue.db.run(
      sql`update bill_payments set state = 'failed', failed_at = ${new Date().toISOString()} where state = 'pending'`,
    );
    const billId = await tabWith(venue, "Seafood rice");
    const id = await capturedPendingPayment(venue, billId, 3500);
    const stop = new AbortController();
    const log = vi.fn<Logger>();
    const deps = {
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock: {
        ...venue.clock,
        now: () => {
          stop.abort();
          return venue.clock.now();
        },
      },
      cfg: venue.cfg,
      log,
    };
    const job = testCardFollowUp(
      { settle: (stopSignal) => settlePendingBillPayments(deps, stopSignal) },
      { log },
    );

    await job.pass({ now, signal: stop.signal });

    expect(await stateOf(id)).toBe("pending");
    expect(fiscalRecordCount(venue, billId)).toBe(0);
    expect(log.mock.calls.filter(([, event]) => event === "bill_payment.settle_failed")).toEqual(
      [],
    );
    expect(await alertsFor(id)).toEqual([]);

    await settle();

    expect(await stateOf(id)).toBe("received");
    expect(fiscalRecordCount(venue, billId)).toBe(1);
  });

  it("reports a thrown settlement and contains a refusal for a single payment", async () => {
    const log = vi.fn<Logger>();
    const boom = new Error("boom");
    const settle = vi
      .fn<() => Promise<BillPaymentsPass>>()
      .mockRejectedValueOnce(boom)
      .mockResolvedValueOnce(
        passOf({
          received: 1,
          failed: 2,
          errors: [{ billPaymentId: "bp-1", error: "Error: nope" }],
        }),
      );
    const job = testCardFollowUp({ settle }, { log });

    await expect(job.pass(ctx)).rejects.toMatchObject({ errors: [boom] });
    await expect(job.pass(ctx)).resolves.toEqual({ nextDueAt: null });
    expect(log.mock.calls).toEqual([
      ["warn", "bill_payment.settle_failed", { error: "Error: boom" }],
      ["info", "bill_payment.settled", { received: 1, failed: 2 }],
      ["warn", "bill_payment.settle_failed", { billPaymentId: "bp-1", error: "Error: nope" }],
    ]);
  });
});

describe("a pass while the start's time is unconfirmed", () => {
  /** A pass on the seat behind the start clock gate, wired as boot wires it. */
  function gatedPass(state: StartClockState) {
    const holds = startClockGateHolds(
      state,
      () => true,
      () => false,
    );
    return settlePendingBillPayments({
      admission: testTradingAdmission(),
      db: venue.db,
      backend: gateSeatOnStartClock(venue.backend, holds),
      clock: venue.clock,
      cfg: venue.cfg,
      clockUnconfirmed: holds,
    });
  }
  it("leaves a card charged before the start pending with no alert while waiting, and records it once confirmed", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const id = await capturedPendingPayment(venue, billId, 3500);
    const state = startClockState();

    const paused = await gatedPass(state);

    expect(await alertsFor(id)).toEqual([]);
    expect(paused.errors).toEqual([]);
    expect(await stateOf(id)).toBe("pending");
    expect(fiscalRecordCount(venue, billId)).toBe(0);

    state.confirm("by_devices", {});
    await gatedPass(state);

    expect(await stateOf(id)).toBe("received");
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    expect(await alertsFor(id)).toEqual([]);
  });

  it("leaves cards pending with no alert when a clock set begins after the pass listed them, and tries no further card", async () => {
    const firstBill = await tabWith(venue, "Seafood rice");
    const first = await capturedPendingPayment(venue, firstBill, 3500);
    const secondBill = await tabWith(venue, "Seafood rice");
    const second = await capturedPendingPayment(venue, secondBill, 3500);
    const state = startClockState();
    state.confirm("by_devices", {});
    let setting = false;
    const holds = startClockGateHolds(
      state,
      () => true,
      () => setting,
    );
    let seatAsks = 0;
    // The set begins as the first card reaches the seat, after the pass asked the gate.
    const seatHolds = () => {
      seatAsks += 1;
      setting = true;
      return holds();
    };

    const pass = await settlePendingBillPayments({
      admission: testTradingAdmission(),
      db: venue.db,
      backend: gateSeatOnStartClock(venue.backend, seatHolds),
      clock: venue.clock,
      cfg: venue.cfg,
      clockUnconfirmed: holds,
    });

    expect(await alertsFor(first)).toEqual([]);
    expect(await alertsFor(second)).toEqual([]);
    expect(seatAsks).toBe(1);
    expect(
      pass.errors.filter((e) => "billPaymentId" in e && [first, second].includes(e.billPaymentId)),
    ).toEqual([]);
    expect(await stateOf(first)).toBe("pending");
    expect(await stateOf(second)).toBe("pending");
    expect(fiscalRecordCount(venue, firstBill) + fiscalRecordCount(venue, secondBill)).toBe(0);

    setting = false;
    await gatedPass(state);

    expect(await stateOf(first)).toBe("received");
    expect(await stateOf(second)).toBe("received");
    expect(fiscalRecordCount(venue, firstBill)).toBe(1);
    expect(fiscalRecordCount(venue, secondBill)).toBe(1);
    expect(await alertsFor(first)).toEqual([]);
    expect(await alertsFor(second)).toEqual([]);
  });

  it("records the card it reached before a clock set began, and takes no further card to the seat", async () => {
    const firstBill = await tabWith(venue, "Seafood rice");
    const first = await capturedPendingPayment(venue, firstBill, 3500);
    const secondBill = await tabWith(venue, "Seafood rice");
    const second = await capturedPendingPayment(venue, secondBill, 3500);
    const state = startClockState();
    state.confirm("by_devices", {});
    let setting = false;
    const holds = startClockGateHolds(
      state,
      () => true,
      () => setting,
    );
    // The set begins as soon as a sale is recorded, between this card and the next.
    const recordingThenSetting = new Proxy(venue.backend, {
      get(target, property, receiver) {
        const value: unknown = Reflect.get(target, property, receiver);
        if (property !== "recordSale" || typeof value !== "function") return value;
        return async (...args: unknown[]) => {
          const recorded: unknown = await (value as (...a: unknown[]) => unknown).apply(
            receiver,
            args,
          );
          setting = true;
          return recorded;
        };
      },
    });
    let seatAsksWhileSetting = 0;
    const seatHolds = () => {
      if (setting) seatAsksWhileSetting += 1;
      return holds();
    };

    await settlePendingBillPayments({
      admission: testTradingAdmission(),
      db: venue.db,
      backend: gateSeatOnStartClock(recordingThenSetting, seatHolds),
      clock: venue.clock,
      cfg: venue.cfg,
      clockUnconfirmed: holds,
    });

    expect(await stateOf(first)).toBe("received");
    expect(await stateOf(second)).toBe("pending");
    expect(seatAsksWhileSetting).toBe(0);
    expect(await alertsFor(second)).toEqual([]);

    setting = false;
    await gatedPass(state);

    expect(await stateOf(second)).toBe("received");
    expect(fiscalRecordCount(venue, secondBill)).toBe(1);
  });

  it("leaves a refund pending when the start's time is unconfirmed as its send or outcome is dated", async () => {
    const backend = { assertRecordableAt: vi.fn() };
    const stops = (unconfirmed: boolean) =>
      clockStopsRefund(
        {} as Transaction,
        { backend: backend as unknown as FiscalBackend, clockUnconfirmed: () => unconfirmed },
        null,
        venue.clock.now(),
      );

    await expect(stops(true)).resolves.toBe(true);
    expect(backend.assertRecordableAt).not.toHaveBeenCalled();
    await expect(stops(false)).resolves.toBe(false);
  });

  it("records a card charged before the start at once, with no alert, when the internet confirmed the start", async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const id = await capturedPendingPayment(venue, billId, 3500);
    const state = startClockState();
    state.confirm("by_internet", {});

    await gatedPass(state);

    expect(await stateOf(id)).toBe("received");
    expect(await alertsFor(id)).toEqual([]);
  });
});

async function customerOrder(
  state: "captured" | "failed" | "initiated",
  amount = 2500,
  beer = false,
  tip = 0,
  rice = false,
) {
  const id = randomUUID();
  const origin = { source: "customer", deviceId: null } as const;
  await inTx(venue, async (tx) => {
    await createOpenOrder(
      tx,
      { ...venue.cfg, origin },
      id,
      [beer ? "Small beer" : "Steak", ...(rice ? ["Seafood rice"] : [])].map((name) => ({
        menuItemId: venue.offerFor(name),
        quantity: "1",
      })),
      null,
    );
  });
  return customerPayment(id, state, amount + tip, beer ? 300 : rice ? 6000 : 2500, tip);
}

async function customerPayment(
  id: string,
  state: "captured" | "failed" | "initiated",
  amount: number,
  applied: number,
  tip = 0,
) {
  const origin = { source: "customer", deviceId: null } as const;
  const recipient = "customer@example.org";
  const paymentId = await inTx(venue, async (tx) => {
    const [payment] = await tx
      .insert(billPayments)
      .values({
        ...origin,
        workingOrderId: id,
        submissionId: randomUUID(),
        fingerprint: "order",
        kind: "contribution",
        method: "card",
        applied,
        tip,
        state: "pending",
        receiptEmail: recipient,
      })
      .returning();
    await tx.insert(payments).values({
      ...origin,
      workingOrderId: id,
      nodeId: venue.cfg.nodeId,
      billPaymentId: payment!.id,
      provider: "sumup",
      paymentRef: randomUUID(),
      checkoutId: randomUUID(),
      externalRef: state === "initiated" ? null : randomUUID(),
      amount,
      state,
      settledAt: state === "captured" ? venue.clock.now().instant.toISOString() : null,
      ...(state === "failed" && {
        resolutionOutcome: "failed" as const,
        resolutionCancelledAtProvider: true,
        resolutionProviderStatus: "EXPIRED",
        resolvedAt: venue.clock.now().instant.toISOString(),
      }),
    });
    return payment!.id;
  });
  return { id, paymentId, recipient };
}

it("keeps an unissued customer order off tills even when staff know its id", async () => {
  const { id } = await customerOrder("captured");
  const deps = { db: venue.db };
  expect((await listHeldOrders(deps)).map((order) => order.id)).not.toContain(id);
  await expect(getHeldOrder(deps, id)).rejects.toMatchObject({ code: "working_order.not_found" });
  await expect(inTx(venue, (tx) => requireEditableOrder(tx, id, 0))).rejects.toMatchObject({
    code: "working_order.not_open",
  });

  expect(await settle()).toMatchObject({ received: 1, errors: [] });
  const result = await reopenInPlace(venue, id);
  expect(result.status, JSON.stringify(result.json)).toBe(200);
  expect((await listHeldOrders(deps)).map((order) => order.id)).not.toContain(id);
  expect(await getHeldOrder(deps, id)).toMatchObject({ id });
});

it("clears the customer address when a confirmed noncharge releases the payment", async () => {
  const { id, paymentId } = await customerOrder("failed");
  expect(await settle()).toMatchObject({ failed: 1, errors: [] });
  await expect(
    abandonHeldOrder({ db: venue.db }, venue.cfg, id, {
      operatorId: venue.operatorId,
      expectedEdit: null,
    }),
  ).rejects.toMatchObject({ code: "working_order.not_open" });
  expect(
    venue.db.all(sql`select state, receipt_email from bill_payments where id = ${paymentId}`),
  ).toEqual([{ state: "failed", receipt_email: null }]);
  expect(fiscalRecordCount(venue, id)).toBe(0);
});

it("recovers a captured customer payment once after refused issuance and queues the original email", async () => {
  const { id, paymentId, recipient } = await customerOrder("captured");
  const delivery = () =>
    venue.db.all(sql`
    select s.source, d.medium, d.designation, d.recipient, b.receipt_email, m.recipient as mail_recipient
    from sales s join payments p on p.sale_id = s.id
    join bill_payments b on b.id = p.bill_payment_id
    join invoice_deliveries d on d.sale_id = s.id
    join outgoing_mail m on m.subject_id = d.id and m.kind = 'invoice' and m.status = 'pending'
    where b.id = ${paymentId}`);
  expect((await refusingSalesOf(id, settle)).errors).toEqual([
    { billPaymentId: paymentId, error: expect.stringContaining("refused for the test") },
  ]);
  const manager = await managementPayments(venue, venue.clock.now().instant.toISOString());
  const waiting = async () =>
    (await manager("/management-api/payments/bill-payments", undefined, "GET")).json;
  expect(await waiting()).toContainEqual(
    expect.objectContaining({
      billPaymentId: paymentId,
      providerState: "captured",
      source: "customer",
      applied: "25.00",
    }),
  );
  expect(await stateOf(paymentId)).toBe("pending");
  expect(delivery()).toEqual([]);
  expect(await settle()).toMatchObject({ received: 1, errors: [] });
  expect(await settle()).toMatchObject({ received: 0, errors: [] });
  expect(await waiting()).not.toContainEqual(expect.objectContaining({ billPaymentId: paymentId }));
  expect(fiscalRecordCount(venue, id)).toBe(1);
  expect(delivery()).toEqual([
    {
      source: "customer",
      medium: "email",
      designation: "original",
      recipient,
      receipt_email: null,
      mail_recipient: null,
    },
  ]);
  expect(
    venue.db.all(
      sql`select t.id from ticket_items t join working_order_lines l on t.working_order_line_id = l.id where l.working_order_id = ${id}`,
    ),
  ).toHaveLength(1);
});

async function scheduledPayment(lastOrdersAt: Date, beer = false, tip = 0, rice = false) {
  const wantedAt = new Date(+lastOrdersAt + 600_000);
  const { id, recipient, paymentId } = await customerOrder(
    "captured",
    beer ? 300 : rice ? 6000 : 2500,
    beer,
    tip,
    rice,
  );
  await inTx(venue, (tx) =>
    saveCollection(
      tx,
      id,
      { wantedAt, lastOrdersAt, countedAt: wantedAt.toISOString() },
      { name: "Sam", email: recipient, language: "en" },
    ),
  );
  const tickets = () =>
    venue.db.all(sql`select t.queued_at from ticket_items t
    join working_order_lines l on l.id=t.working_order_line_id where l.working_order_id=${id}`);
  return { id, recipient, tickets, paymentId };
}

async function readyCollection() {
  const due = new Date(Date.now() + 600_000);
  const id = randomUUID();
  await inTx(venue, (tx) =>
    createOpenOrder(
      tx,
      { ...venue.cfg, origin: { source: "customer", deviceId: null } },
      id,
      ["Steak", "Seafood rice"].map((name) => ({
        menuItemId: venue.offerFor(name),
        quantity: "1",
      })),
      null,
    ),
  );
  const { recipient } = await customerPayment(id, "captured", 6000, 6000);
  const wantedAt = new Date(+due + 600000);
  await inTx(venue, (tx) =>
    saveCollection(
      tx,
      id,
      { wantedAt, lastOrdersAt: due, countedAt: wantedAt.toISOString() },
      { name: "Sam", email: recipient, language: "en" },
    ),
  );
  expect(await settle()).toMatchObject({ received: 1, errors: [] });
  const signal = new AbortController().signal;
  const job = () =>
    collectionReleaseJob({
      db: venue.db,
      cfg: venue.cfg,
      now: () => due,
      isPrimary: () => true,
    }).pass({ now: due, signal });
  const rows = () => venue.db.select().from(outgoingMail).where(eq(outgoingMail.subjectId, id));
  await job();
  const lines = await venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, id));
  expect(lines).toHaveLength(2);
  const kitchen = (ready: boolean) =>
    inTx(venue, (tx) =>
      tx
        .update(ticketItems)
        .set({ state: ready ? "ready" : "preparing", readyAt: ready ? due.toISOString() : null })
        .where(eq(ticketItems.workingOrderLineId, lines[0]!.id)),
    );
  await kitchen(true);
  await job();
  expect(await rows()).toEqual([]);
  await inTx(venue, (tx) =>
    tx.insert(lineServiceCancellations).values({
      lineId: lines[1]!.id,
      quantity: 1000,
      wasStarted: true,
      cancelledAt: due.toISOString(),
      actorId: venue.operatorId,
    }),
  );
  await job();
  await job();
  expect(await rows()).toMatchObject([
    {
      kind: "collection_ready",
      dedupeKey: "collection_ready:" + id,
      recipient: null,
      nextAttemptAt: new Date(+due + 30000).toISOString(),
      notAfter: new Date(+due + 3600000).toISOString(),
    },
  ]);
  return { id, recipient, rows, kitchen, due, signal, job };
}

async function collectionSender(log = vi.fn()) {
  const order = await readyCollection();
  const send = vi.fn<NonNullable<MailSenderDeps["send"]>>().mockResolvedValue({ status: "sent" });
  const pass = (elapsed: number, extra: Partial<MailSenderDeps> = {}) =>
    runMailPass({
      db: venue.db,
      owners: [collectionReadyMail(log)],
      signal: order.signal,
      isPrimary: () => true,
      now: () => new Date(+order.due + elapsed),
      log: () => {},
      resolveDelivery: async () => ({
        mode: "smtp",
        smtp: { url: "smtp://mail.test", from: "venue@example.org" },
      }),
      send,
      ...extra,
    });
  return { ...order, send, pass };
}

it("sends one Ready email after Undo and redo, even after restarting the job", async () => {
  const { pass, send, job, kitchen, rows, recipient, id } = await collectionSender();
  await pass(29999);
  expect(send).not.toHaveBeenCalled();
  await kitchen(false);
  await pass(30000);
  expect(await rows()).toMatchObject([{ status: "pending", attempts: 0 }]);
  await kitchen(true);
  await pass(60000);
  await job();
  await pass(120000);
  const [order] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, id));
  expect(send).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    expect.objectContaining({
      to: recipient,
      text: expect.stringContaining("Your order " + order!.orderNumber + " is ready"),
      html: expect.stringContaining("Your order is ready"),
    }),
  );
  expect(await rows()).toMatchObject([{ status: "sent" }]);
});

it.each([
  ["ca-ES-valencia", "Valencian"],
  ["ca-ES", "Catalan"],
  ["fr", "French"],
])("uses the guest's %s wording in Ready", async (language, label) => {
  const { pass, send, id } = await collectionSender();
  await inTx(venue, async (tx) => {
    await tx.update(collectionSchedule).set({ language }).where(eq(collectionSchedule.orderId, id));
    await saveSettings(tx, GUEST_MAIL_SETTINGS, {
      personId: null,
      expectedRevision: (await readSettings(tx, GUEST_MAIL_SETTINGS)).revision,
      doc: {
        ready: {
          "ca-ES-valencia": "Valencian & {number}",
          ca: "Catalan & {number}",
          fr: "French & {number}",
        },
        receipt: {},
      },
    });
  });
  const [order] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, id));
  await pass(30000);
  const subject = label + " & " + order!.orderNumber;
  const message = send.mock.calls[0]![1];
  expect(message.subject).toBe(subject);
  expect(String(message.text).split("\n")[0]).toBe(subject);
  expect(message.html).toContain('<html lang="' + language + '">');
  expect(message.html).toContain(label + " &amp; " + order!.orderNumber);
});

it("keeps Valencian in Ready on the box and through Cloud", async () => {
  const { rows, pass } = await collectionSender();
  await pass(30000);
  const message = await collectionReadyMail().compose(
    {
      orderNumber: 42,
      language: "ca-ES-valencia",
      displayName: "Sea & Sky",
      timeZone: "Europe/Madrid",
      logo: null,
    },
    (await rows())[0]!,
  );
  expect(message.html).toContain('<html lang="ca-ES-valencia">');
  expect(message.staffNotice).toMatchObject({
    locale: "ca-ES-valencia",
    facts: { orderNumber: 42 },
  });
});

it("shows the Ready number and venue without an order link in Galician", async () => {
  const { rows, pass } = await collectionSender();
  await pass(30000);
  const message = await collectionReadyMail().compose(
    {
      orderNumber: 42,
      language: "gl",
      displayName: "Sea & Sky",
      timeZone: "Europe/Madrid",
      logo: null,
    },
    (await rows())[0]!,
  );
  const words = guestMenuWords("gl", "en").text;
  expect(message.html).toContain(words.orderReady!);
  expect(message.html).toContain(words.yourNumber!);
  expect(message.html).toContain("Sea &amp; Sky");
  expect(message.html).toContain(">42</strong>");
  expect(message.html).not.toContain("href=");
  expect(message.html).not.toContain("cid:");
  expect(message.text).toBe(words.collectionReady!.replace("{number}", "42") + "\nSea & Sky");
});

it.each([false, true])("sends Ready even when reading the theme logo fails: %s", async (fails) => {
  const log = vi.fn();
  const { pass, send } = await collectionSender(log);
  const source = await samplePreparedImage({ width: 100, height: 40 });
  const { image } = await inTx(venue, (tx) =>
    media.uploadImage(tx, { image: source, names: { es: "Logo", en: "Logo" } }),
  );
  await putThemeInUse(venue.db, { light: image.filename });
  const failure =
    fails && vi.spyOn(media, "readCurrentImage").mockRejectedValueOnce(new Error("unavailable"));
  try {
    await pass(30000);
    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0]![1];
    if (fails) {
      expect(message.html).not.toContain("cid:");
      expect(log).toHaveBeenCalledWith("warn", "collection.logo_unavailable");
    } else {
      expect(message.html).toContain("cid:logo@waitron");
      expect(message.attachments).toMatchObject([{ cid: "logo@waitron" }]);
    }
  } finally {
    if (failure) failure.mockRestore();
  }
});

it.each(["cancel", "hand over"])("withdraws Ready before sending when staff %s", async (action) => {
  const { pass, send, id, rows, due } = await collectionSender();
  if (action === "hand over") await markCollected({ db: venue.db }, venue.cfg, id);
  else
    await inTx(venue, (tx) =>
      tx
        .update(collectionSchedule)
        .set({ cancelledAt: due.toISOString() })
        .where(eq(collectionSchedule.orderId, id)),
    );
  await pass(30000);
  expect(await rows()).toMatchObject([{ status: "cancelled" }]);
  expect(send).not.toHaveBeenCalled();
});

it("waits for a reopened collection bill to settle again before sending Ready", async () => {
  const { pass, send, id, rows } = await collectionSender();
  expect((await reopenInPlace(venue, id)).status).toBe(200);
  await pass(30000);
  expect(await rows()).toMatchObject([{ status: "pending", attempts: 0 }]);
  closeReopening(venue, id);
  await pass(60000);
  expect(send).toHaveBeenCalledTimes(1);
});

it("keeps a queued Ready email across the business day boundary", async ({ onTestFinished }) => {
  vi.setSystemTime(new Date("2026-12-24T03:49:50Z"));
  onTestFinished(() => void vi.useRealTimers());
  const { pass, send, due } = await collectionSender();
  const clock = await readVenueClock(venue.db);
  expect(businessDayAt(clock, due)).not.toBe(businessDayAt(clock, new Date(+due + 30000)));
  await pass(30000);
  expect(send).toHaveBeenCalledTimes(1);
});

it("retries a clear refusal but never an uncertain Ready send", async () => {
  const { pass, send, rows, job } = await collectionSender();
  send
    .mockResolvedValueOnce({
      status: "rejected",
      reason: "email.test_refused",
      serverRefused: true,
    })
    .mockResolvedValueOnce({ status: "unknown", reason: "email.test_timeout" });
  await pass(30000);
  await pass(90000);
  await job();
  await pass(300000);
  expect(send).toHaveBeenCalledTimes(2);
  expect(await rows()).toMatchObject([{ status: "unknown", attempts: 2 }]);
});

it("retries Ready when the connection failed before handing over the message", async () => {
  const { pass, send, rows } = await collectionSender();
  send.mockResolvedValueOnce({
    status: "rejected",
    reason: "email.test_timeout",
    serverRefused: false,
  });
  await pass(30000);
  await pass(90000);
  expect(send).toHaveBeenCalledTimes(2);
  expect(await rows()).toMatchObject([
    { status: "sent", attempts: 2, finishedAt: expect.any(String) },
  ]);
});

it.each(["gl", "ca-ES-valencia"])("sends Ready to Cloud in %s", async (language) => {
  const { pass, recipient, id, due } = await collectionSender();
  await inTx(venue, (tx) =>
    tx.update(collectionSchedule).set({ language }).where(eq(collectionSchedule.orderId, id)),
  );
  const sendCloudEmail = vi
    .fn<NonNullable<MailSenderDeps["sendCloudEmail"]>>()
    .mockResolvedValue({ status: "sent" });
  const grant = {
    id: randomUUID(),
    revision: 1,
    expiresAt: new Date(+due + 3600000).toISOString(),
    enabled: true,
    paid: true,
  };
  await pass(30000, {
    resolveDelivery: async () => ({ mode: "unconfigured" }),
    paidRelayAllowed: async () => true,
    resolveAccountRelay: async () => grant,
    sendCloudEmail,
  });
  expect(sendCloudEmail).toHaveBeenCalledExactlyOnceWith(
    grant,
    expect.any(String),
    expect.objectContaining({
      recipient,
      class: "collection_ready",
      locale: language,
      facts: { orderNumber: expect.any(Number) },
    }),
    expect.anything(),
  );
});

it("keeps a released drinks-only collection ready until handover without a kitchen ticket", async () => {
  const due = new Date(Date.now() + 600_000);
  const { id, tickets } = await scheduledPayment(due, true);
  const [line] = venue.db.all<{ product_id: string }>(
    sql`select product_id from working_order_lines where working_order_id=${id}`,
  );
  await inTx(venue, (tx) =>
    setRoutingCell(
      tx,
      { row: { kind: "product", productId: line!.product_id }, zoneId: null },
      { kind: "no_preparation" },
    ),
  );
  expect(await settle()).toMatchObject({ received: 1, errors: [] });
  const waiting = async () =>
    (await listCounterWaiting({ db: venue.db })).find((order) => order.id === id);
  const collect = () => markCollected({ db: venue.db }, venue.cfg, id);
  expect(await waiting()).toMatchObject({
    canHandOver: false,
    label: "Sam",
    collection: {
      wantedAt: new Date(+due + 600_000).toISOString(),
      prepareAt: due.toISOString(),
      releasedAt: null,
    },
  });
  await expect(collect()).rejects.toMatchObject({ code: "ticket.not_fired" });
  const available = (value: number) =>
    inTx(venue, async (tx) => {
      await tx.execute(sql`update products set available=${value} where id=${line!.product_id}`);
    });
  await available(0);
  try {
    expect((await waiting())?.collection?.soldOut).toEqual(["Small beer"]);
  } finally {
    await available(1);
  }
  expect((await waiting())?.collection?.soldOut).toBeUndefined();
  await inTx(venue, (tx) => releaseCollection(tx, venue.cfg, id, due));
  expect(tickets()).toEqual([]);
  const readyMail = async (now: Date) => {
    await collectionReleaseJob({
      db: venue.db,
      cfg: venue.cfg,
      now: () => now,
      isPrimary: () => true,
    }).pass({ now, signal: new AbortController().signal });
    return venue.db.select().from(outgoingMail).where(eq(outgoingMail.subjectId, id));
  };
  expect(await readyMail(due)).toEqual([]);
  expect(await readyMail(new Date(+due + 600_000))).toMatchObject([{ kind: "collection_ready" }]);
  expect(await waiting()).toMatchObject({
    canHandOver: true,
    readyAt: due.toISOString(),
    collection: { releasedAt: due.toISOString() },
    counts: { ready: 1, unsent: 0 },
  });
  await collect();
  expect(await waiting()).toBeUndefined();
  await expect(collect()).rejects.toMatchObject({ code: "working_order.already_collected" });
});

it.each(["shared", "conflicting", "missing"])(
  "queues a bag only for one distinct counter printer (%s)",
  async (choice) => {
    const due = new Date(Date.now() + 600_000);
    const { id } = await scheduledPayment(due, true);
    expect(await settle()).toMatchObject({ received: 1, errors: [] });
    const printer = await newPrinter(venue);
    const held = venue.db.all<{ id: string; receipt_printer_id: string | null }>(
      sql`select id, receipt_printer_id from devices`,
    );
    try {
      venue.db.run(
        sql`update devices set receipt_printer_id = ${choice === "missing" ? null : printer.id}`,
      );
      if (choice === "conflicting") {
        const second = await newPrinter(venue);
        venue.db.run(
          sql`update devices set receipt_printer_id = ${second.id} where id = ${venue.device2Id}`,
        );
      }
      await inTx(venue, (tx) => releaseCollection(tx, venue.cfg, id, due));
      expect(venue.db.all(sql`select printer_id from print_jobs where id = ${id}`)).toEqual(
        choice === "shared" ? [{ printer_id: printer.id }] : [],
      );
      const order = (await listCounterWaiting({ db: venue.db })).find((row) => row.id === id);
      expect(order!.collection!.slipMissing ?? false).toBe(choice !== "shared");
      if (choice === "missing") {
        const active = venue.db.all<{ id: string }>(
          sql`update printers set active = 0 where kind = 'receipt' and active = 1 returning id`,
        );
        try {
          const rows = await listCounterWaiting({ db: venue.db });
          expect(rows.find((row) => row.id === id)!.collection!.slipMissing).toBeUndefined();
        } finally {
          for (const row of active)
            venue.db.run(sql`update printers set active = 1 where id = ${row.id}`);
        }
      }
    } finally {
      for (const row of held)
        venue.db.run(
          sql`update devices set receipt_printer_id = ${row.receipt_printer_id} where id = ${row.id}`,
        );
    }
  },
);

it("prints one bag slip on the inherited receipt printer only at release", async () => {
  const printer = await newPrinter(venue, true);
  await chooseVenuePrinters(venue, { receiptPrinterId: printer.id, invoicePrinterId: null });
  try {
    const due = new Date("2030-07-01T10:20:00Z");
    const { id } = await scheduledPayment(due, true);
    const jobs = () => venue.db.select().from(printJobs).where(eq(printJobs.printerId, printer.id));
    expect(await settle()).toMatchObject({ received: 1, errors: [] });
    expect(await jobs()).toEqual([]);
    for (let i = 0; i < 2; i++)
      await inTx(venue, (tx) => releaseCollection(tx, venue.cfg, id, due));
    const slips = await jobs();
    expect(slips).toHaveLength(1);
    expect(slips[0]).toMatchObject({
      printoutKind: "collection_ticket",
      saleId: null,
      kind: "document",
    });
    const text = decodeTicket(slips[0]!.payload);
    expect(text).toContain("Sam");
    expect(text).toContain("12:30");
    expect(text.split("\n")).toContain("Glass of lager × 1");
    expect(text).not.toContain("Small beer");
  } finally {
    await chooseVenuePrinters(venue, { receiptPrinterId: null, invoicePrinterId: null });
  }
});

it.each([
  { unit: "kg", hardwareUnit: "kg" as const, quantity: 200, printed: "Glass of lager 200 g" },
  { unit: "tray", hardwareUnit: null, quantity: 500, printed: "Glass of lager 0,5 tray" },
])("prints a dish sold by the $unit with its unit on the bag slip", async (sold) => {
  const printer = await newPrinter(venue, true);
  await chooseVenuePrinters(venue, { receiptPrinterId: printer.id, invoicePrinterId: null });
  onTestFinished(() =>
    chooseVenuePrinters(venue, { receiptPrinterId: null, invoicePrinterId: null }),
  );
  const due = new Date("2030-07-01T10:20:00Z");
  const { id } = await scheduledPayment(due, true);
  await venue.db
    .update(workingOrderLines)
    .set({
      quantity: sold.quantity,
      unitName: { en: sold.unit },
      hardwareUnit: sold.hardwareUnit,
      soldInEach: false,
      unitPriceGross: (300 * 1000) / sold.quantity,
    })
    .where(eq(workingOrderLines.workingOrderId, id));
  expect(await settle()).toMatchObject({ received: 1, errors: [] });
  await inTx(venue, (tx) => releaseCollection(tx, venue.cfg, id, due));
  const [slip] = await venue.db.select().from(printJobs).where(eq(printJobs.printerId, printer.id));
  expect(decodeTicket(slip!.payload).split("\n")).toContain(sold.printed);
});

it("catches up paid collections after restart only on a primary with confirmed time", async () => {
  const due = new Date(Date.now() + 600_000);
  const { tickets } = await scheduledPayment(due);
  expect(await settle()).toMatchObject({ received: 1, errors: [] });
  let primary = true;
  let waiting = false;
  let now = new Date(+due - 1);
  const pass = (signal = new AbortController().signal) =>
    collectionReleaseJob({
      db: venue.db,
      cfg: { ...venue.cfg, clockUnconfirmed: () => waiting },
      isPrimary: () => primary,
      now: () => now,
    }).pass({ now, signal });
  await pass();
  expect(tickets()).toEqual([]);
  now = new Date(+due + 1000);
  primary = false;
  await pass();
  expect(tickets()).toEqual([]);
  primary = true;
  await pass(AbortSignal.abort());
  expect(tickets()).toEqual([]);
  waiting = true;
  await pass();
  expect(tickets()).toEqual([]);
  waiting = false;
  await pass();
  await pass();
  expect(tickets()).toEqual([{ queued_at: now.toISOString() }]);
});

it("rolls back a failed send, sends the next collection and retries only the first", async () => {
  const now = new Date(Date.now() + 600_000);
  const first = await scheduledPayment(new Date(+now - 1000));
  const second = await scheduledPayment(now);
  expect(await settle()).toMatchObject({ received: 2, errors: [] });
  const job = collectionReleaseJob({
    db: venue.db,
    cfg: venue.cfg,
    isPrimary: () => true,
    now: () => now,
  });
  const pass = () => job.pass({ now, signal: new AbortController().signal });
  venue.db.run(
    sql.raw(`create temporary trigger reject_release before update of released_at
    on collection_schedule when old.order_id = '${first.id}' begin select raise(abort, 'release'); end`),
  );
  try {
    await expect(pass()).rejects.toThrow("release");
    expect(job.backoff.maxMs).toBeLessThanOrEqual(job.maxSleepMs);
    expect(first.tickets()).toEqual([]);
    expect(second.tickets()).toHaveLength(1);
  } finally {
    venue.db.run(sql`drop trigger reject_release`);
  }
  await pass();
  expect(first.tickets()).toHaveLength(1);
  expect(second.tickets()).toHaveLength(1);
});

it.each([-172_800_000, 600_000])(
  "only staff can start a missed or future collection (%i) with confirmed time",
  async (offset) => {
    const now = new Date();
    const { id, tickets } = await scheduledPayment(new Date(+now + offset));
    expect(await settle()).toMatchObject({ received: 1, errors: [] });
    const start = (waiting: boolean) =>
      inTx(venue, (tx) =>
        releaseCollection(tx, { ...venue.cfg, clockUnconfirmed: () => waiting }, id, now, "manual"),
      );
    await expect(start(true)).rejects.toMatchObject({ code: "clock.unconfirmed" });
    expect(tickets()).toEqual([]);
    await start(false);
    expect(tickets()).toEqual([{ queued_at: now.toISOString() }]);
  },
);

it("starts a paid collection early once across a till retry and the due job", async () => {
  const due = new Date(Date.now() + 600_000);
  const { id, tickets } = await scheduledPayment(due);
  expect(await settle()).toMatchObject({ received: 1, errors: [] });
  expect(tickets()).toEqual([]);
  const start = (app = venue.app) =>
    send(app, venue.cookie, "POST", `/api/orders/${id}/start-now`, {});
  expect(await start(venue.appWith({ clockUnconfirmed: () => true }))).toMatchObject({
    status: 409,
    json: { code: "clock.unconfirmed" },
  });
  expect(tickets()).toEqual([]);
  expect(await start()).toMatchObject({ status: 200 });
  expect(tickets()).toHaveLength(1);
  expect(await start()).toMatchObject({ status: 200 });
  const job = collectionReleaseJob({
    db: venue.db,
    cfg: venue.cfg,
    isPrimary: () => true,
    now: () => due,
  });
  await job.pass({ now: due, signal: new AbortController().signal });
  expect(tickets()).toHaveLength(1);
});

it("ignores a late Start now retry after staff handed over an unsent dish", async () => {
  const due = new Date(Date.now() + 600_000);
  const { id, tickets } = await scheduledPayment(due);
  expect(await settle()).toMatchObject({ received: 1, errors: [] });
  const [line] = venue.db.all<{ lineId: string }>(
    sql`select id as lineId from working_order_lines where working_order_id=${id} and parent_line_id is null`,
  );
  const lineId = line!.lineId;
  const submissionId = randomUUID();
  const confirm = (confirmedUnsent: unknown) =>
    send(venue.app, venue.cookie, "POST", `/api/orders/${id}/collect`, {
      submissionId,
      confirmedUnsent,
    });
  const refused = { status: 409, json: { code: "ticket.not_fired" } };
  expect(await confirm([])).toMatchObject(refused);
  expect(await confirm([lineId])).toMatchObject(refused);
  venue.db.run(
    sql`update collection_schedule set released_at=${due.toISOString()} where order_id=${id}`,
  );
  const waiting = async () =>
    (await listCounterWaiting({ db: venue.db })).find((order) => order.id === id);
  expect(await waiting()).toMatchObject({ unsentLineIds: [lineId], canHandOver: false });
  expect(await confirm([randomUUID()])).toMatchObject(refused);
  expect(await confirm([lineId, lineId])).toMatchObject(refused);
  expect(await confirm(lineId)).toMatchObject(refused);
  expect(await confirm([lineId])).toMatchObject({ status: 200 });
  expect(await confirm([lineId])).toMatchObject({ status: 200 });
  expect(await confirm([randomUUID()])).toMatchObject({
    status: 409,
    json: { code: "submission.id_reused" },
  });
  expect(await waiting()).toBeUndefined();
  await inTx(venue, (tx) => releaseCollection(tx, venue.cfg, id, new Date(+due + 1000), "manual"));
  expect(tickets()).toEqual([]);
});

it("alerts staff once when a paid collection has no kitchen station at release", async () => {
  const now = new Date(Date.now() + 600_000);
  const { id, tickets } = await scheduledPayment(now);
  expect(await settle()).toMatchObject({ received: 1, errors: [] });
  const printer = await newPrinter(venue);
  await chooseVenuePrinters(venue, { receiptPrinterId: printer.id, invoicePrinterId: null });
  try {
    const closed = await inTx(venue, (tx) =>
      tx
        .update(kitchenStations)
        .set({ active: false })
        .where(eq(kitchenStations.active, true))
        .returning({ id: kitchenStations.id }),
    );
    try {
      const job = collectionReleaseJob({
        db: venue.db,
        cfg: venue.cfg,
        isPrimary: () => true,
        now: () => now,
      });
      const pass = () => job.pass({ now, signal: new AbortController().signal });
      await pass();
      await pass();
      const retry = () => send(venue.app, venue.cookie, "POST", `/api/orders/${id}/start-now`, {});
      const missed = {
        status: 409,
        json: { code: "station.no_default", params: { dishes: "Steak" } },
      };
      expect(await retry()).toMatchObject(missed);
      expect(await retry()).toMatchObject(missed);
      expect(tickets()).toEqual([]);
      expect(
        venue.db.all(sql`select json_extract(params,'$.dishes') as dishes from incidents
      where code = 'route.dish_not_sent' and json_extract(params,'$.workingOrderId') = ${id}`),
      ).toEqual([{ dishes: "Steak" }]);
      expect
        .soft((await listCounterWaiting({ db: venue.db })).find((order) => order.id === id))
        .toMatchObject({
          canHandOver: false,
          readyAt: null,
          counts: { unsent: 1 },
        });
      await expect(markCollected({ db: venue.db }, venue.cfg, id)).rejects.toMatchObject({
        code: "ticket.not_fired",
      });
    } finally {
      for (const station of closed)
        await inTx(venue, (tx) =>
          tx
            .update(kitchenStations)
            .set({ active: true })
            .where(eq(kitchenStations.id, station.id)),
        );
    }
    const later = new Date(+now + 60_000);
    await inTx(venue, (tx) => releaseCollection(tx, venue.cfg, id, later));
    expect(tickets()).toEqual([]);
    for (let i = 0; i < 2; i++)
      await inTx(venue, (tx) => releaseCollection(tx, venue.cfg, id, later, "manual"));
    expect(tickets()).toEqual([{ queued_at: later.toISOString() }]);
    expect(
      venue.db.all(sql`select released_at from collection_schedule where order_id=${id}`),
    ).toEqual([{ released_at: now.toISOString() }]);
    expect(
      await venue.db.select().from(printJobs).where(eq(printJobs.printerId, printer.id)),
    ).toHaveLength(1);
  } finally {
    await chooseVenuePrinters(venue, { receiptPrinterId: null, invoicePrinterId: null });
  }
});

it.each(["unpaid", "cancelled", "clock", "retry"])(
  "guards a scheduled send: %s",
  async (reason) => {
    const due = new Date(Date.now() + 600_000);
    const { id, tickets } = await scheduledPayment(due);
    if (reason !== "unpaid") expect(await settle()).toMatchObject({ received: 1, errors: [] });
    if (reason === "cancelled")
      venue.db.run(
        sql`update collection_schedule set cancelled_at=${new Date().toISOString()} where order_id=${id}`,
      );
    if (reason === "cancelled")
      expect((await listCounterWaiting({ db: venue.db })).some((row) => row.id === id)).toBe(false);
    const release = (at: Date, waiting = false) =>
      inTx(venue, (tx) =>
        releaseCollection(tx, { ...venue.cfg, clockUnconfirmed: () => waiting }, id, at),
      );
    await release(due, reason === "clock");
    if (reason === "unpaid") expect(await settle()).toMatchObject({ received: 1, errors: [] });
    if (reason !== "retry") expect(tickets()).toEqual([]);
    if (reason === "clock" || reason === "retry") {
      const later = new Date(+due + 1000);
      await release(later);
      const queued_at = (reason === "retry" ? due : later).toISOString();
      expect(tickets()).toEqual([{ queued_at }]);
      expect(
        venue.db.all(sql`select released_at from collection_schedule where order_id=${id}`),
      ).toEqual([{ released_at: queued_at }]);
    }
  },
);

async function claimLatePayment(id: string, now: Date) {
  const late = await customerPayment(id, "failed", 2500, 2500);
  await settle();
  expect(await stateOf(late.paymentId)).toBe("failed");
  const [charge] = await venue.db
    .select()
    .from(payments)
    .where(eq(payments.billPaymentId, late.paymentId));
  expect(
    await inTx(venue, (tx) =>
      claimAbandonedCapture(tx, {
        provider: "sumup",
        paymentRef: charge!.paymentRef,
        checkoutId: charge!.checkoutId!,
        externalRef: charge!.externalRef!,
        amount: decimal("25.00"),
        at: now,
        settledAt: now,
      }),
    ),
  ).toMatchObject({ workingOrderId: id });
}

async function letTheKitchenPrint() {
  const stations = await venue.db.select().from(kitchenStations);
  const printer = await newPrinter(venue);
  await venue.db.update(kitchenStations).set({ printerIds: [printer.id] });
  onTestFinished(async () => {
    for (const { id, printerIds } of stations)
      await venue.db.update(kitchenStations).set({ printerIds }).where(eq(kitchenStations.id, id));
  });
}

async function recoverRefunds(provider: FakePaymentProvider) {
  await recoverTenderRefunds({
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
    cfg: venue.cfg,
    admission: testTradingAdmission(),
    refundProviderFor: () => Promise.resolve(provider),
    invoiceEmailAvailable: () => Promise.resolve(true),
  });
}

it.each([
  "late refund",
  "now",
  "lost reply",
  "declined",
  "collected",
  "handover",
  "refunded",
  "sent twice",
  "two tills",
])(
  "requires the whole card payment including the tip to cancel a collection (%s)",
  async (scenario) => {
    await letTheTillPrintReceipts(venue);
    await inTx(venue, (tx) =>
      setReceiptContact(tx, scenario === "now" ? undefined : "venue@example.test"),
    );
    onTestFinished(() => inTx(venue, (tx) => setReceiptContact(tx)));
    await letTheKitchenPrint();
    const late = scenario === "late refund";
    const lost = scenario === "lost reply";
    const sumup = Object.assign(new FakePaymentProvider(venue.db), { provider: "sumup" });
    using provider = vi.spyOn(venue.pool, "get").mockResolvedValue(sumup);
    void provider;
    const due = new Date(Date.now() + (lost ? 600_000 : 0));
    const { id, tickets, recipient } = await scheduledPayment(due, false, 300);
    await settle();
    const [sale] = venue.db.all<{ saleId: string; way: string }>(
      sql`select t.sale_id as saleId, t.id as way from tenders t
        join sales s on s.id=t.sale_id where s.working_order_id=${id}`,
    );
    expect(await send(venue.app, venue.cookie, "GET", `/api/bills/${id}`)).toMatchObject({
      status: 200,
      json: { saleId: sale!.saleId },
    });
    const url = `/api/transactions/${sale!.saleId}/give-back`;
    const request = {
      purpose: "goodwill",
      amount: "25.00",
      extra: "3.00",
      way: sale!.way,
      cancelCollectionId: id,
    };
    const preview = (changes: Record<string, unknown> = {}) =>
      send(venue.app, venue.cookie, "POST", `${url}/preview`, { ...request, ...changes });
    const first = await preview();
    expect(first).toMatchObject({
      status: 200,
      json: {
        parts: [
          { kind: "extra", amount: "3.00" },
          { kind: "correction", amount: "25.00" },
        ],
      },
    });
    const refused = {
      status: 400,
      json: { code: "management.request_invalid", params: { field: "cancelCollectionId" } },
    };
    expect(await preview({ cancelCollectionId: undefined, extra: "0.00" })).toMatchObject({
      status: 200,
    });
    expect(await preview({ cancelCollectionId: randomUUID() })).toMatchObject(refused);
    expect(await preview({ amount: "24.99" })).toMatchObject(refused);
    expect(await preview({ cashInstead: true })).toMatchObject(refused);
    expect(await preview({ extra: "0.00" })).toMatchObject(refused);
    const blocked = (reason: string) => ({
      ...refused,
      json: { ...refused.json, params: { ...refused.json.params, reason } },
    });
    if (late) {
      await claimLatePayment(id, new Date());
      expect(await preview()).toMatchObject(blocked("pending"));
    }
    const [reason] = venue.db.all<{ id: string }>(sql`select id from adjustment_reasons limit 1`);
    const body = {
      ...request,
      expected: first.json.parts,
      refundsSeen: await refundsSeenOn(venue.app, venue.cookie, sale!.saleId),
      override: { personId: venue.adminId, pin: "1234" },
      reasonId: reason!.id,
      note: "Cancelled",
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
    };
    const invoiceEmailAvailable = () => Promise.resolve(true);
    const app = venue.appWith({ invoiceEmailAvailable });
    const submit = () => send(app, venue.cookie, "POST", url, body);
    const submitElsewhere = () =>
      send(app, venue.cookie, "POST", url, {
        ...body,
        submissionIds: {
          refund: randomUUID(),
          extra: randomUUID(),
          correction: randomUUID(),
          leg: randomUUID(),
        },
      });
    if (scenario === "collected" || scenario === "handover") {
      const collect = () => markCollected({ db: venue.db }, venue.cfg, id);
      const reserve = reader.giveBackOnReader;
      using atWrite = vi.spyOn(reader, "giveBackOnReader").mockImplementation(async (...args) => {
        await collect();
        return reserve(...args);
      });
      if (scenario === "collected") await collect();
      expect(await submit()).toMatchObject(blocked("collected"));
      expect(atWrite).toHaveBeenCalledTimes(scenario === "collected" ? 0 : 1);
      expect(sumup.refundCalls).toEqual([]);
      return;
    }
    if (scenario === "sent twice" || scenario === "two tills") {
      let finished: Awaited<ReturnType<typeof submit>> | undefined;
      const reserve = reader.giveBackOnReader;
      using atWrite = vi
        .spyOn(reader, "giveBackOnReader")
        .mockImplementationOnce(async (...args) => {
          finished = await submit();
          return reserve(...args);
        });
      const answer = await (scenario === "sent twice" ? submit() : submitElsewhere());
      expect(atWrite).toHaveBeenCalledTimes(2);
      expect(finished).toMatchObject({
        status: 200,
        json: { parts: [{ state: "completed" }, { state: "completed" }], refusal: null },
      });
      if (scenario === "sent twice") expectRepeated(answer, finished!);
      else expect(answer).toMatchObject(blocked("cancelled"));
      expect(sumup.refundCalls).toMatchObject([{ amount: "28.00" }]);
      return;
    }
    if (scenario === "refunded") {
      const part = { cancelCollectionId: undefined, amount: "2.00", extra: "0.00" };
      const expected = (await preview(part)).json.parts;
      const paid = await send(app, venue.cookie, "POST", url, { ...body, ...part, expected });
      expect(paid.status).toBe(200);
      expect(await preview({ amount: "23.00" })).toMatchObject({ status: 200 });
      expect(await submitElsewhere()).toMatchObject(blocked("refunded"));
      expect(sumup.refundCalls).toMatchObject([{ amount: "2.00" }]);
      return;
    }
    if (!late) {
      expect(
        await send(app, venue.cookie, "POST", url, { ...body, override: undefined }),
      ).toMatchObject({
        status: 403,
        json: { code: "authorization.not_permitted" },
      });
      expect(await preview()).toMatchObject({ status: 200 });
      expect(tickets()).toHaveLength(lost ? 0 : 1);
    }
    const slips = () =>
      venue.db.all(sql`select correction_slip from kitchen_print_jobs
      where working_order_id=${id} order by correction_slip`);
    const sent = lost ? [] : [{ correction_slip: 0 }];
    expect(slips()).toEqual(sent);
    if (scenario === "declined") sumup.scriptNextRefund({ made: "failed", answer: "made" });
    if (lost) sumup.scriptNextRefund({ made: "completed", answer: "throw" });
    let result = await submit();
    const returned = venue.db.all(
      sql`select applied_amount, tip_amount from refunds where tender_id=${sale!.way}`,
    );
    if (late) {
      expect(result).toMatchObject(blocked("pending"));
      expect(returned).toEqual([]);
      return;
    }
    expect(result.status).toBe(200);
    const correction = () =>
      venue.db.all<{
        state: string;
      }>(sql`select c.state, s.total, d.recipient, m.status as mail from invoice_corrections c
      left join sales s on s.id=c.corrective_sale_id
      left join invoice_deliveries d on d.sale_id=s.id and d.medium='email'
      left join outgoing_mail m on m.subject_id=d.id and m.kind='invoice'
      where c.original_sale_id=${sale!.saleId}`);
    expect(tickets()).toEqual([]);
    const guestView = () =>
      inTx(venue, (tx) =>
        collectionOrderView(tx, id, { now: new Date(), payment: null, language: undefined }),
      );
    if (lost || scenario === "declined")
      expect(await guestView()).toMatchObject({
        state: "cancelled",
        number: expect.any(Number),
        refunded: null,
        refundDeclined: lost ? null : expect.objectContaining({ phone: null }),
      });
    if (lost) {
      expect(result.json).toMatchObject({ parts: [{ state: "pending" }, { state: "pending" }] });
      expect(correction()).toEqual([{ state: "open", total: null, recipient: null, mail: null }]);
      for (const mode of ["manual", "automatic"] as const)
        expect(
          await inTx(venue, (tx) => releaseCollection(tx, venue.cfg, id, due, mode)),
        ).toBeNull();
      expect(tickets()).toEqual([]);
      await recoverRefunds(sumup);
      result = await submit();
    }
    expectRepeated(await submit(), result);
    expect(sumup.refundCalls).toMatchObject([{ amount: "28.00" }]);
    if (scenario !== "declined")
      expect(await guestView()).toMatchObject({ state: "cancelled", refunded: "28.00" });
    expect(slips()).toEqual(lost ? [] : [...sent, { correction_slip: 1 }]);
    if (scenario === "declined") {
      expect(result.json).toMatchObject({ parts: [{ state: "failed" }, { state: "failed" }] });
      expect(await preview()).toMatchObject(blocked("cancelled"));
      expect(await reopenInPlace(venue, id)).toMatchObject({
        status: 409,
        json: { code: "bill.collection_cancelled" },
      });
      const balance = async () =>
        (await inTx(venue, (tx) => overpaidBillAlertSource().read({ tx, now: new Date() }))).filter(
          (row) => row.code === "bill.collection_refund_owed" && row.params?.orderId === id,
        );
      expect(await balance()).toMatchObject([{ params: { amount: "28.00" } }]);
      const retry = await preview({ cancelCollectionId: undefined });
      expect(retry.status, JSON.stringify(retry.json)).toBe(200);
      const paid = await send(app, venue.cookie, "POST", url, {
        ...body,
        cancelCollectionId: undefined,
        expected: retry.json.parts,
        refundsSeen: await refundsSeenOn(venue.app, venue.cookie, sale!.saleId),
        submissionIds: {
          refund: randomUUID(),
          extra: randomUUID(),
          correction: randomUUID(),
          leg: randomUUID(),
        },
      });
      expect(paid).toMatchObject({
        status: 200,
        json: { parts: [{ state: "completed" }, { state: "completed" }] },
      });
      expect(await balance()).toEqual([]);
      expect(await guestView()).toMatchObject({ refundDeclined: null, refunded: "28.00" });
      expect(correction().filter((row) => row.state === "filed")).toEqual([
        { state: "filed", total: -2500, recipient, mail: "pending" },
      ]);
      expect(slips()).toEqual([...sent, { correction_slip: 1 }]);
      return;
    }
    expect(await submitElsewhere()).toMatchObject(blocked("cancelled"));
    expectRepeated(await submit(), result);
    expect(sumup.refundCalls).toHaveLength(1);
    expect(correction()).toEqual([{ state: "filed", total: -2500, recipient, mail: "pending" }]);
    expect(
      venue.db.all(
        sql`select requested_by, authorized_by from refunds where tender_id=${sale!.way}`,
      ),
    ).toEqual([{ requested_by: venue.operatorId, authorized_by: venue.operatorId }]);
    expect(
      venue.db.all(sql`select requested_by, authorized_by from invoice_corrections
      where original_sale_id=${sale!.saleId}`),
    ).toEqual([{ requested_by: venue.operatorId, authorized_by: venue.adminId }]);
    expect(result.json).toMatchObject({
      parts: [
        { kind: "extra", amount: "3.00", state: "completed" },
        { kind: "correction", amount: "25.00", state: "completed", cancellation: true },
      ],
      rest: null,
    });
    expect(returned).toEqual([{ applied_amount: 2500, tip_amount: 300 }]);
    expect(
      venue.db.all(
        sql`select order_id from collection_schedule where order_id=${id} and cancelled_at is not null`,
      ),
    ).toEqual([{ order_id: id }]);
  },
);

/** A paid collection, in the kitchen unless `due` is still to come, whose card a simulated SumUp refunds. */
async function refundableCollection({ tip = 0, rice = false, due = new Date() } = {}) {
  await letTheTillPrintReceipts(venue);
  await letTheKitchenPrint();
  const sumup = Object.assign(new FakePaymentProvider(venue.db), { provider: "sumup" });
  const provider = vi.spyOn(venue.pool, "get").mockResolvedValue(sumup);
  onTestFinished(() => provider.mockRestore());
  const { id, tickets, paymentId } = await scheduledPayment(due, false, tip, rice);
  await settle();
  const [paid] = venue.db.all<{ saleId: string; way: string }>(
    sql`select t.sale_id as saleId, t.id as way from tenders t
      join sales s on s.id=t.sale_id where s.working_order_id=${id}`,
  );
  const { saleId, way } = paid!;
  const [reason] = venue.db.all<{ id: string }>(sql`select id from adjustment_reasons limit 1`);
  const url = `/api/transactions/${saleId}/give-back`;
  const post = (path: string, body: unknown) => send(venue.app, venue.cookie, "POST", path, body);
  let last: unknown;
  const press = async (changes: Record<string, unknown>) => {
    const request = { purpose: "goodwill", extra: "0.00", way, ...changes };
    const plan = await post(`${url}/preview`, request);
    if (plan.status !== 200) return plan;
    last = {
      ...request,
      expected: plan.json.parts,
      refundsSeen: await refundsSeenOn(venue.app, venue.cookie, saleId),
      override: { personId: venue.adminId, pin: "1234" },
      reasonId: reason!.id,
      note: "Refund",
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
    };
    return post(url, last);
  };
  const giveBack = async (amount: string, changes = {}) => {
    const answer = await press({ amount, ...changes });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  };
  const rowid = lastSaleRowid(venue);
  return {
    id,
    saleId,
    way,
    paymentId,
    sumup,
    tickets,
    giveBack,
    cancel: (amount: string, extra = "0.00") => press({ amount, extra, cancelCollectionId: id }),
    pressAgain: () => post(url, last),
    cancelRefunded: () => post(`/api/orders/${id}/cancel-refunded`, {}),
    sent: () => sumup.refundCalls.map((call) => call.amount),
    corrections: () => salesSince(venue, rowid).flatMap(([, of, total]) => (of ? [total] : [])),
    standsAt: () =>
      inTx(venue, async (tx) =>
        standsAtCents(tx, await correctionTargetFor(tx, brandSaleId(saleId))),
      ),
    correctionSlips: () =>
      venue.db.all(sql`select id from kitchen_print_jobs
        where working_order_id=${id} and correction_slip=1`).length,
    guest: () =>
      inTx(venue, (tx) =>
        collectionOrderView(tx, id, { now: new Date(), payment: null, language: undefined }),
      ),
    waiting: async () =>
      (await listCounterWaiting({ db: venue.db })).find((order) => order.id === id),
    refundInSumUp: async (amount: string) => {
      const [charge] = await venue.db
        .select()
        .from(payments)
        .where(eq(payments.billPaymentId, paymentId));
      await inTx(venue, (tx) =>
        recordRefund(tx, {
          provider: charge!.provider,
          paymentRef: charge!.paymentRef,
          amount: decimal(amount),
          providerRefundRef: randomUUID(),
        }),
      );
    },
    /** Lets the money go back but not the receipt's correction. */
    withCorrectionsFailing: async (run: () => Promise<unknown>) => {
      venue.db.run(
        sql.raw(`create trigger refuse_correction before insert on sales
          when new.corrects_sale_id = '${saleId}' begin select raise(abort, 'refused'); end`),
      );
      try {
        await run();
      } finally {
        venue.db.run(sql`drop trigger refuse_correction`);
      }
    },
  };
}

type RefundableCollection = Awaited<ReturnType<typeof refundableCollection>>;

function cannotCancel(reason?: string) {
  const field = "cancelCollectionId";
  return {
    status: 400,
    json: {
      code: "management.request_invalid",
      params: reason === undefined ? { field } : { field, reason },
    },
  };
}

const takeDishOff = async (
  { id, paymentId }: RefundableCollection,
  how: { outside?: true } = {},
) => {
  expect((await reopenInPlace(venue, id)).status).toBe(200);
  const why = {
    reasonId: await inTx(venue, cancelReasonId),
    approver: { personId: venue.adminId, pin: "1234" },
  };
  expect(
    await cancelItemHttp(venue.db, venue.app, venue.cookie, id, 1, undefined, why),
  ).toMatchObject({ status: 200 });
  expect(
    await refundAsManager(venue, id, paymentId, "25.00", { overpaid: true, ...how }),
  ).toMatchObject({ status: 200 });
  expect(await pressClose(venue, venue.cookie, id)).toMatchObject({ status: 200 });
};

it.each<{
  before: string;
  paid?: { tip?: number; rice?: boolean };
  first: (order: RefundableCollection) => Promise<unknown>;
  left: [amount: string, extra?: string];
  short: string;
  sent: string[];
  corrections: number[];
  guest: object;
}>([
  {
    before: "€2.00 went back to the card",
    paid: { tip: 300 },
    first: (order) => order.giveBack("2.00"),
    left: ["23.00", "3.00"],
    short: "22.99",
    sent: ["2.00", "26.00"],
    corrections: [-200, -2300],
    guest: { refunded: "28.00", refundedCash: null },
  },
  {
    before: "€2.00 went back in cash",
    first: (order) => order.giveBack("2.00", { cashInstead: true }),
    left: ["23.00"],
    short: "22.99",
    sent: ["23.00"],
    corrections: [-200, -2300],
    guest: { refunded: "23.00", refundedCash: "2.00" },
  },
  {
    before: "the receipt became a full invoice and €2.00 went back",
    first: async (order) => {
      await venue.db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
      await makeFullInvoice(venue.app, venue.cookie, order.saleId);
      await order.giveBack("2.00");
    },
    left: ["23.00"],
    short: "22.99",
    sent: ["2.00", "23.00"],
    corrections: [-200, -2300],
    guest: { refunded: "25.00", refundedCash: null },
  },
  {
    before: "the bill was reopened to take a dish off",
    paid: { rice: true },
    first: takeDishOff,
    left: ["35.00"],
    short: "34.99",
    sent: ["25.00", "35.00"],
    corrections: [-2500, -3500],
    guest: { refunded: "60.00", refundedCash: null },
  },
  {
    before: "a dish taken off went back outside Waitron",
    paid: { rice: true },
    first: (order) => takeDishOff(order, { outside: true }),
    left: ["35.00"],
    short: "34.99",
    sent: ["35.00"],
    corrections: [-2500, -3500],
    guest: { refunded: "35.00", refundedCash: "25.00" },
  },
])(
  "cancels a collection giving back what is left after $before",
  async ({ paid, first, left, short, sent, corrections, guest }) => {
    const order = await refundableCollection(paid);
    expect(order.tickets()).toHaveLength(paid?.rice ? 2 : 1);
    await first(order);
    const [amount, extra] = left;
    expect(await order.cancel(short, extra)).toMatchObject(cannotCancel("refunded"));
    expect(await order.cancel(paid?.rice ? "60.00" : "25.00", extra)).toMatchObject(
      cannotCancel("refunded"),
    );
    const slips = order.correctionSlips();

    const cancelled = await order.cancel(amount, extra);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    expect(cancelled.json).toMatchObject({
      parts: expect.arrayContaining([
        expect.objectContaining({ kind: "correction", state: "completed", cancellation: true }),
      ]),
    });
    expectRepeated(await order.pressAgain(), cancelled);

    expect(order.sent()).toEqual(sent);
    expect(order.corrections()).toEqual(corrections);
    expect(await order.standsAt()).toBe(0);
    expect(order.tickets()).toEqual([]);
    expect(order.correctionSlips()).toBe(slips + 1);
    expect(await order.guest()).toMatchObject({ state: "cancelled", ...guest });
  },
);

it("refuses a cancellation when another refund completes after its preview", async () => {
  const order = await refundableCollection({ tip: 300 });
  await order.giveBack("2.00");
  const write = reader.giveBackOnReader;
  using atWrite = vi.spyOn(reader, "giveBackOnReader").mockImplementationOnce(async (...args) => {
    await order.giveBack("1.00");
    return write(...args);
  });
  expect(await order.cancel("23.00", "3.00")).toMatchObject(cannotCancel("refunded"));
  expect(atWrite).toHaveBeenCalledTimes(2);
  expect(order.sent()).toEqual(["2.00", "1.00"]);
  expect(order.tickets()).toHaveLength(1);

  expect(await order.cancel("22.00", "3.00")).toMatchObject({ status: 200 });
  expect(order.sent()).toEqual(["2.00", "1.00", "25.00"]);
  expect(order.corrections()).toEqual([-200, -100, -2200]);
  expect(await order.standsAt()).toBe(0);
});

it("sends the rest once when the reply to a cancellation after an earlier refund is lost", async () => {
  const order = await refundableCollection({ tip: 300 });
  await order.giveBack("2.00");
  order.sumup.scriptNextRefund({ made: "completed", answer: "throw" });
  expect(await order.cancel("23.00", "3.00")).toMatchObject({
    status: 200,
    json: { parts: [{ state: "pending" }, { state: "pending" }] },
  });
  expect(order.corrections()).toEqual([-200]);

  await recoverRefunds(order.sumup);
  expect(await order.pressAgain()).toMatchObject({
    status: 200,
    json: { parts: [{ state: "completed" }, { state: "completed" }] },
  });
  expect(order.sent()).toEqual(["2.00", "26.00"]);
  expect(order.corrections()).toEqual([-200, -2300]);
  expect(await order.standsAt()).toBe(0);
});

const later = () => new Date(Date.now() + 600_000);

/** The guest's own phone, holding the order's key and pressing Cancel order. */
async function guestPhone({ id, saleId, sumup }: RefundableCollection) {
  const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
  const key = await inTx(venue, (tx) => createOrderKey(tx, ring, id));
  const deps = {
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
    cfg: venue.cfg,
    admission: testTradingAdmission(),
    refundProviderFor: () => Promise.resolve(sumup),
    invoiceEmailAvailable: () => Promise.resolve(true),
  };
  return async (submissionId: string = randomUUID()) => {
    const answer = await cancelGuestCollection(deps, ring, key, submissionId);
    await vi.waitFor(async () => {
      const rows = await venue.db.select().from(refunds).where(eq(refunds.saleId, saleId));
      expect(rows.some((row) => tenderRefundIsLive(venue.db, row.id))).toBe(false);
    });
    return answer;
  };
}

const offered = async (order: RefundableCollection) => (await order.guest()).cancelUntil !== null;

const guestRefused = (state: string) => ({
  status: 409,
  error: { code: "order.cannot_cancel", params: { state } },
});

/** The receipt and its corrections added up, in cents: the total, then the base and tax by rate. */
function receiptSums(saleId: string) {
  const [{ total } = { total: null }] = venue.db.all<{ total: number }>(
    sql`select sum(total) as total from sales where id=${saleId} or corrects_sale_id=${saleId}`,
  );
  const rates = venue.db.all(sql`select x.value ->> 'rate' as rate,
      sum(round((x.value ->> 'base') * 100)) as base, sum(round((x.value ->> 'tax') * 100)) as tax
    from sales s, json_each(s.vat_breakdown) x
    where s.id=${saleId} or s.corrects_sale_id=${saleId} group by rate order by rate`);
  return { total, rates };
}

it.each<{
  before: string;
  rice?: boolean;
  first: (order: RefundableCollection) => Promise<unknown>;
  sent: string[];
  corrections: number[];
  guest: object;
}>([
  {
    before: "€2.00 went back to the card",
    first: (order) => order.giveBack("2.00"),
    sent: ["2.00", "23.00"],
    corrections: [-200, -2300],
    guest: { refunded: "25.00", refundedCash: null },
  },
  {
    before: "€2.00 went back in cash",
    first: (order) => order.giveBack("2.00", { cashInstead: true }),
    sent: ["23.00"],
    corrections: [-200, -2300],
    guest: { refunded: "23.00", refundedCash: "2.00" },
  },
  {
    before: "a refund of €2.00 lost its answer and was then settled",
    first: async (order) => {
      order.sumup.scriptNextRefund({ made: "completed", answer: "throw" });
      await order.giveBack("2.00");
      await recoverRefunds(order.sumup);
    },
    sent: ["2.00", "23.00"],
    corrections: [-200, -2300],
    guest: { refunded: "25.00", refundedCash: null },
  },
  {
    before: "a dish was taken off and refunded",
    rice: true,
    first: takeDishOff,
    sent: ["25.00", "35.00"],
    corrections: [-2500, -3500],
    guest: { refunded: "60.00", refundedCash: null },
  },
])(
  "lets a guest cancel once and get the rest back after $before",
  async ({ rice, first, sent, corrections, guest }) => {
    const order = await refundableCollection({ rice, due: later() });
    const press = await guestPhone(order);
    await first(order);
    expect(await offered(order)).toBe(true);

    const submissionId = randomUUID();
    const cancelled = await press(submissionId);
    expect(cancelled).toMatchObject({ order: { state: "cancelled" } });
    await recoverRefunds(order.sumup);
    expect(await press(submissionId)).toEqual(cancelled);
    await recoverRefunds(order.sumup);

    expect(order.sent()).toEqual(sent);
    expect(order.corrections()).toEqual(corrections);
    expect(await order.standsAt()).toBe(0);
    expect(await order.guest()).toMatchObject({ state: "cancelled", cancelUntil: null, ...guest });
    const emails = await venue.db
      .select({
        total: sales.total,
        medium: invoiceDeliveries.medium,
        to: invoiceDeliveries.recipient,
      })
      .from(invoiceDeliveries)
      .innerJoin(sales, eq(sales.id, invoiceDeliveries.saleId))
      .where(eq(sales.correctsSaleId, order.saleId));
    expect(emails).toContainEqual({
      total: corrections[1],
      medium: "email",
      to: "customer@example.org",
    });
  },
);

it("brings a receipt at two VAT rates to zero at each when a guest cancels after a refund", async () => {
  const [rice] = await venue.db.select().from(products).where(eq(products.name, "Seafood rice"));
  await inTx(venue, (tx) => setTakeawayVatRate(tx, rice!.id, "21.00"));
  const [{ dining }] = await venue.db.select().from(departments);
  await venue.db.update(departments).set({ dining: "takeaway" });
  onTestFinished(async () => {
    await inTx(venue, (tx) => setTakeawayVatRate(tx, rice!.id, "10.00"));
    await venue.db.update(departments).set({ dining });
  });
  const order = await refundableCollection({ rice: true, due: later() });
  expect(receiptSums(order.saleId).rates).toMatchObject([{ rate: "10.00" }, { rate: "21.00" }]);
  const press = await guestPhone(order);
  await order.giveBack("2.00");
  expect(await press()).toMatchObject({ order: { state: "cancelled" } });
  await recoverRefunds(order.sumup);
  expect(order.sent()).toEqual(["2.00", "58.00"]);
  expect(receiptSums(order.saleId)).toEqual({
    total: 0,
    rates: [
      { rate: "10.00", base: 0, tax: 0 },
      { rate: "21.00", base: 0, tax: 0 },
    ],
  });
});

it("lets a guest cancel an order whose money all went back, moving and filing nothing more", async () => {
  const order = await refundableCollection({ due: later() });
  const press = await guestPhone(order);
  await order.giveBack("25.00");
  expect(await offered(order)).toBe(true);
  const refundsBefore = await venue.db.select().from(refunds);
  expect(await press()).toMatchObject({
    order: { state: "cancelled", refunded: "25.00", refundDeclined: null },
  });
  expect(await press()).toMatchObject(guestRefused("cancelled"));
  await recoverRefunds(order.sumup);
  expect(await venue.db.select().from(refunds)).toEqual(refundsBefore);
  expect(order.sent()).toEqual(["25.00"]);
  expect(order.corrections()).toEqual([-2500]);
  expect(
    venue.db.all(sql`select id from invoice_corrections where original_sale_id=${order.saleId}`),
  ).toHaveLength(1);
});

it.each<{
  after: string;
  then: (order: RefundableCollection) => Promise<unknown>;
}>([
  {
    after: "its receipt was replaced",
    then: (order) =>
      inTx(venue, async (tx) => {
        await refusedByAeat(tx, brandSaleId(order.saleId));
        const session = await loginWithPin(tx, {
          deviceId: venue.deviceId,
          personId: venue.adminId,
          pin: "1234",
        });
        await recordReplacement(tx, venue.backend, {
          operationDescription: "Restaurante",
          origin: venue.cfg.origin,
          nodeId: venue.cfg.nodeId,
          seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "corrective")),
          correctsSaleId: brandSaleId(order.saleId),
          authz: { sessionId: session.id },
          clock: venue.clock,
        });
      }),
  },
  {
    after: "SumUp's own app returned €2.00 and staff took €2.00 off the bill",
    then: async (order) => {
      await order.refundInSumUp("2.00");
      await takeTwoOff(order);
      expect(order.corrections()).toEqual([-200]);
    },
  },
  {
    after: "€2.00 went back and a late second payment started going back",
    then: async (order) => {
      await order.giveBack("2.00");
      await claimLatePayment(order.id, new Date());
    },
  },
  {
    after: "a dish was added and paid for in cash",
    then: async ({ id }) => {
      expect((await reopenInPlace(venue, id)).status).toBe(200);
      const [steak] = await venue.db
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id));
      const saved = await send(venue.app, venue.cookie, "PUT", `/api/working-orders/${id}`, {
        dining: "eat_in",
        lines: [
          { workingOrderLineId: steak!.id, menuItemId: steak!.menuItemId, quantity: "1" },
          { menuItemId: venue.offerFor("Small beer"), quantity: "1" },
        ],
        expectedEdit: await readBillEditState(venue.db, id),
        revision: await billRevisionOf(venue, id),
      });
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
      await takeContribution(venue, id, "3.00");
    },
  },
])("does not let a guest cancel after $after", async ({ then }) => {
  const order = await refundableCollection({ due: later() });
  const press = await guestPhone(order);
  await then(order);
  const [sent, corrections] = [order.sent(), order.corrections()];
  expect(await offered(order)).toBe(false);
  expect(await press()).toMatchObject(guestRefused("received"));
  expect(order.sent()).toEqual(sent);
  expect(order.corrections()).toEqual(corrections);
});

/** Takes €2.00 off the dish on the reopened bill, then closes the bill. */
async function takeTwoOff({ id }: RefundableCollection) {
  expect((await reopenInPlace(venue, id)).status).toBe(200);
  const [line] = await venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, id));
  const reasonId = await inTx(venue, (tx) =>
    reasonIdOf(tx, { ...GIVE_AWAY_REASON, name: "Money off", actions: ["discount_amount"] }),
  );
  const answer = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${id}/adjustments`,
    {
      expectedEdit: await readBillEditState(venue.db, id),
      submissionId: randomUUID(),
      expectedRevision: await billRevisionOf(venue, id),
      lineId: line!.id,
      reasonId,
      note: null,
      action: "discount_amount",
      amount: "2.00",
    },
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect((await printReopened(venue, id)).status).toBe(200);
}

it.each(["guest", "staff"])(
  "says no amount while the rest is on its way after the %s cancels, then sends and corrects once",
  async (who) => {
    const order = await refundableCollection({ due: later() });
    const press = await guestPhone(order);
    await order.giveBack("2.00");
    order.sumup.scriptNextRefund({ made: "completed", answer: "throw" });
    if (who === "guest") expect(await press()).toMatchObject({ order: { state: "cancelled" } });
    else expect(await order.cancel("23.00")).toMatchObject({ status: 200 });
    expect(await order.guest()).toMatchObject({
      state: "cancelled",
      refunded: null,
      refundedCash: null,
      refundDeclined: null,
    });
    expect(order.corrections()).toEqual([-200]);

    for (let pass = 0; pass < 2; pass++) await recoverRefunds(order.sumup);
    expect(order.sent()).toEqual(["2.00", "23.00"]);
    expect(order.corrections()).toEqual([-200, -2300]);
    expect(await order.standsAt()).toBe(0);
    expect(await order.guest()).toMatchObject({ refunded: "25.00", refundDeclined: null });
  },
);

it("keeps saying what went back while staff repay the rest a guest's cancellation was declined", async () => {
  const order = await refundableCollection({ due: later() });
  const press = await guestPhone(order);
  await order.giveBack("2.00");
  order.sumup.scriptNextRefund({ made: "failed", answer: "made" });
  expect(await press()).toMatchObject({ order: { state: "cancelled" } });
  const declined = { refunded: "2.00", refundedCash: null, refundDeclined: expect.any(Object) };
  expect(await order.guest()).toMatchObject(declined);

  const [request] = venue.db.all<{ id: string }>(
    sql`select id from invoice_corrections where original_sale_id=${order.saleId} and state='open'`,
  );
  order.sumup.scriptNextRefund({ made: "completed", answer: "throw" });
  const repaid = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/transactions/${order.saleId}/refunds`,
    {
      submissionId: randomUUID(),
      tenderId: order.way,
      appliedAmount: "23.00",
      tipAmount: "0.00",
      reason: "Cancelled",
      invoiceCorrectionId: request!.id,
      override: { personId: venue.adminId, pin: "1234" },
    },
  );
  expect(repaid).toMatchObject({ status: 200, json: { state: "pending" } });
  expect(await order.guest()).toMatchObject(declined);

  await recoverRefunds(order.sumup);
  expect(await order.standsAt()).toBe(0);
  expect(await order.guest()).toMatchObject({ refunded: "25.00", refundDeclined: null });
});

it("sends the rest once when a guest cancels while staff are cancelling after a refund", async () => {
  const order = await refundableCollection({ due: later() });
  const press = await guestPhone(order);
  await order.giveBack("2.00");
  let guest: unknown;
  const write = reader.giveBackOnReader;
  using atWrite = vi.spyOn(reader, "giveBackOnReader").mockImplementationOnce(async (...args) => {
    guest = await press();
    return write(...args);
  });
  expect(await order.cancel("23.00")).toMatchObject(cannotCancel("cancelled"));
  expect(atWrite).toHaveBeenCalled();
  expect(guest).toMatchObject({ order: { state: "cancelled" } });
  await recoverRefunds(order.sumup);
  expect(order.sent()).toEqual(["2.00", "23.00"]);
  expect(order.corrections()).toEqual([-200, -2300]);
  expect(await order.standsAt()).toBe(0);
});

it.each(["first attempt", "retry after a decline"])(
  "explains the staff cancellation when the card is repaid on the %s",
  async (when) => {
    const retry = when === "retry after a decline";
    const order = await refundableCollection({ tip: retry ? 0 : 300 });
    if (retry) order.sumup.scriptNextRefund({ made: "failed", answer: "made" });
    expect(await order.cancel("25.00", retry ? "0.00" : "3.00")).toMatchObject({ status: 200 });
    if (retry) {
      expect(order.corrections()).toEqual([]);
      await order.giveBack("25.00");
    }
    expect(order.corrections()).toEqual([-2500]);
    const [sale] = await venue.db
      .select()
      .from(sales)
      .where(eq(sales.correctsSaleId, order.saleId));
    expect(
      await inTx(venue, (tx) => collectionCancellation(tx, sale!.id, "customer@example.org")),
    ).toEqual({ number: (await order.guest()).number, amount: retry ? "25.00" : "28.00" });
  },
);

it("keeps the first correction plain when staff repay the balance before its email goes out", async () => {
  const order = await refundableCollection();
  order.sumup.scriptNextRefund({ made: "failed", answer: "made" });
  expect(await order.cancel("25.00")).toMatchObject({ status: 200 });
  await order.giveBack("10.00");
  await order.giveBack("15.00");
  expect(order.corrections()).toEqual([-1000, -1500]);
  const rows = await venue.db.select().from(sales).where(eq(sales.correctsSaleId, order.saleId));
  const read = (total: number) =>
    inTx(venue, (tx) =>
      collectionCancellation(tx, rows.find((r) => r.total === total)!.id, "customer@example.org"),
    );
  expect(await read(-1000)).toBeUndefined();
  expect(await read(-1500)).toEqual({ number: (await order.guest()).number, amount: "15.00" });
});

it("keeps only the rest owed when a cancellation after an earlier refund is declined", async () => {
  const order = await refundableCollection({ tip: 300 });
  await order.giveBack("2.00");
  order.sumup.scriptNextRefund({ made: "failed", answer: "made" });
  expect(await order.cancel("23.00", "3.00")).toMatchObject({
    json: { parts: [{ state: "failed" }, { state: "failed" }] },
  });
  const alerts = await inTx(venue, (tx) => overpaidBillAlertSource().read({ tx, now: new Date() }));
  expect(alerts.filter((row) => row.params?.orderId === order.id)).toMatchObject([
    { code: "bill.collection_refund_owed", params: { amount: "26.00" } },
  ]);
});

it("refuses to cancel while an earlier refund is missing from the receipt", async () => {
  const outside = await refundableCollection();
  await outside.refundInSumUp("2.00");
  for (const amount of ["23.00", "25.00"])
    expect(await outside.cancel(amount)).toMatchObject(cannotCancel("refunded"));

  const unfiled = await refundableCollection();
  await unfiled.withCorrectionsFailing(() => unfiled.giveBack("2.00"));
  expect(await unfiled.cancel("23.00")).toMatchObject(cannotCancel("pending"));
});

it("cancels a wholly refunded collection once, moving no money and filing nothing", async () => {
  const order = await refundableCollection();
  expect(await order.cancelRefunded()).toMatchObject(cannotCancel());
  await order.giveBack("2.00");
  expect(await order.cancelRefunded()).toMatchObject(cannotCancel());
  await order.giveBack("23.00");
  expect(await order.waiting()).toMatchObject({ total: "0.00" });
  expect(order.tickets()).toHaveLength(1);

  for (let press = 0; press < 2; press++) {
    expect(await order.cancelRefunded()).toMatchObject({ status: 200 });
    expect(order.tickets()).toEqual([]);
    expect(order.correctionSlips()).toBe(1);
  }

  expect(await order.waiting()).toBeUndefined();
  const earlier = await venue.db.select().from(sales).where(eq(sales.correctsSaleId, order.saleId));
  expect(earlier).toHaveLength(2);
  for (const sale of earlier)
    expect(
      await inTx(venue, (tx) => collectionCancellation(tx, sale.id, "customer@example.org")),
    ).toBeUndefined();
  expect(order.sent()).toEqual(["2.00", "23.00"]);
  expect(order.corrections()).toEqual([-200, -2300]);
  expect(await order.guest()).toMatchObject({ state: "cancelled", refunded: "25.00" });
});

it.each<{
  after: string;
  tip?: number;
  then: (order: RefundableCollection) => Promise<unknown>;
  refused: object;
}>([
  {
    after: "it was handed over",
    then: async ({ id, giveBack }) => {
      await giveBack("25.00");
      await markCollected({ db: venue.db }, venue.cfg, id);
    },
    refused: { status: 409, json: { code: "working_order.already_collected" } },
  },
  {
    after: "the money went back on a reopened bill",
    then: async ({ id, paymentId }) => {
      expect((await reopenInPlace(venue, id)).status).toBe(200);
      expect((await refundAsManager(venue, id, paymentId, "25.00")).status).toBe(200);
    },
    refused: cannotCancel(),
  },
  {
    after: "a late second payment started going back",
    then: async ({ id, giveBack }) => {
      await giveBack("25.00");
      await claimLatePayment(id, new Date());
    },
    refused: cannotCancel("pending"),
  },
  {
    after: "its correction failed to file",
    then: (order) => order.withCorrectionsFailing(() => order.giveBack("25.00")),
    refused: cannotCancel("pending"),
  },
  {
    after: "the refund of its tip got no reply",
    tip: 300,
    then: async ({ giveBack, sumup }) => {
      await giveBack("25.00");
      sumup.scriptNextRefund({ made: "completed", answer: "throw" });
      await giveBack("3.00", { purpose: "extra" });
    },
    refused: cannotCancel("pending"),
  },
  {
    after: "only its tip is left",
    tip: 300,
    then: (order) => order.giveBack("25.00"),
    refused: cannotCancel(),
  },
  {
    after: "the money went back only in SumUp's own app",
    then: (order) => order.refundInSumUp("25.00"),
    refused: cannotCancel(),
  },
])("refuses to cancel a wholly refunded collection once $after", async ({ tip, then, refused }) => {
  const order = await refundableCollection({ tip });
  await then(order);
  expect(await order.cancelRefunded()).toMatchObject(refused);
  expect(
    venue.db.all(sql`select cancelled_at from collection_schedule where order_id=${order.id}`),
  ).toEqual([{ cancelled_at: null }]);
});

it("keeps a staff cancellation and reports the partial return again on replay", async () => {
  const order = await refundableCollection();
  Object.assign(order.sumup, {
    existingRefundRefs: async () => ["outside"],
    lookupCompletedRefunds: async (processorRef: string) => ({
      kind: "known",
      processorRef,
      captured: decimal("25.00"),
      refunds: [{ providerRefundRef: "outside", amount: decimal("5.00") }],
    }),
  });
  const result = {
    status: 200,
    json: { refusal: { code: "tender.refunded_elsewhere", params: { money: "5.00" } } },
  };
  expect(await order.cancel("25.00")).toMatchObject(result);
  expect(await order.pressAgain()).toMatchObject(result);
  expect(order.sent()).toEqual([]);
  expect(
    await inTx(venue, (tx) =>
      collectionOrderView(tx, order.id, { now: new Date(), payment: null, language: undefined }),
    ),
  ).toMatchObject({ state: "cancelled", refunded: "5.00" });
});

it("says the whole payment, tip included, is back when SumUp returned it before staff cancelled", async () => {
  await letTheTillPrintReceipts(venue);
  await inTx(venue, (tx) => setReceiptContact(tx, "venue@example.test"));
  onTestFinished(() => inTx(venue, (tx) => setReceiptContact(tx)));
  const { id } = await scheduledPayment(new Date(), false, 300);
  await settle();
  const [sale] = venue.db.all<{ saleId: string; way: string }>(
    sql`select t.sale_id as saleId, t.id as way from tenders t
      join sales s on s.id=t.sale_id where s.working_order_id=${id}`,
  );
  const sumup = Object.assign(new FakePaymentProvider(venue.db), {
    provider: "sumup",
    existingRefundRefs: async () => ["meal", "tip"],
    lookupCompletedRefunds: async (processorRef: string) => ({
      kind: "known" as const,
      processorRef,
      captured: decimal("28.00"),
      refunds: [
        { providerRefundRef: "meal", amount: decimal("25.00") },
        { providerRefundRef: "tip", amount: decimal("3.00") },
      ],
    }),
  });
  using provider = vi.spyOn(venue.pool, "get").mockResolvedValue(sumup);
  void provider;
  const url = `/api/transactions/${sale!.saleId}/give-back`;
  const request = {
    purpose: "goodwill",
    amount: "25.00",
    extra: "3.00",
    way: sale!.way,
    cancelCollectionId: id,
  };
  const preview = await send(venue.app, venue.cookie, "POST", `${url}/preview`, request);
  const [reason] = venue.db.all<{ id: string }>(sql`select id from adjustment_reasons limit 1`);
  const app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
  expect(
    await send(app, venue.cookie, "POST", url, {
      ...request,
      refundsSeen: await refundsSeenOn(venue.app, venue.cookie, sale!.saleId),
      expected: preview.json.parts,
      override: { personId: venue.adminId, pin: "1234" },
      reasonId: reason!.id,
      note: "Cancelled",
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
    }),
  ).toMatchObject({
    status: 200,
    json: {
      parts: [{ state: "failed" }, { state: "failed" }],
      refusal: { code: "tender.refunded_elsewhere", params: { money: "28.00" } },
    },
  });
  expect(sumup.refundCalls).toEqual([]);
  const alerts = await inTx(venue, (tx) => overpaidBillAlertSource().read({ tx, now: new Date() }));
  expect(alerts.filter((row) => row.params?.orderId === id)).toEqual([]);
  expect(
    await venue.db.select().from(incidents).where(eq(incidents.saleId, sale!.saleId)),
  ).toMatchObject([
    { code: "bill.collection_refunded_elsewhere", params: { orderId: id, amount: "28.00" } },
  ]);
  expect(
    await inTx(venue, (tx) =>
      collectionOrderView(tx, id, { now: new Date(), payment: null, language: undefined }),
    ),
  ).toMatchObject({ state: "cancelled", refunded: "28.00", refundDeclined: null });
});

it("keeps a cancelled collection in the bell from decline until the balance is repaid", async () => {
  const { id } = await scheduledPayment(new Date());
  await settle();
  const [sale] = venue.db.all<{ saleId: string; tenderId: string; orderNumber: number }>(
    sql`select t.sale_id as saleId,t.id as tenderId,o.order_number as orderNumber
        from working_orders o join sales s on s.working_order_id=o.id
        join tenders t on t.sale_id=s.id where o.id=${id}`,
  );
  const now = new Date();
  const at = now.toISOString();
  await claimLatePayment(id, now);
  venue.db.run(sql`update collection_schedule set cancelled_at=${at} where order_id=${id}`);
  const read = async () =>
    (await inTx(venue, (tx) => overpaidBillAlertSource().read({ tx, now }))).filter(
      (row) => row.code === "bill.collection_refund_owed" && row.params?.orderId === id,
    );
  const refund = {
    saleId: sale!.saleId,
    tenderId: sale!.tenderId,
    nodeId: venue.cfg.nodeId,
    requestedBy: venue.operatorId,
    authorizedBy: venue.adminId,
    source: "device",
    deviceId: venue.device2Id,
    fingerprint: "collection",
    reason: "error",
    method: "card",
  } as const;
  const card = { ...refund, provider: "sumup", providerPaymentRef: randomUUID() } as const;
  await venue.db.insert(refunds).values({
    ...card,
    submissionId: randomUUID(),
    appliedAmount: 200,
    state: "failed",
    failedAt: new Date(now.getTime() - 60000).toISOString(),
    createdAt: new Date(now.getTime() - 61000).toISOString(),
  });
  const [pending] = await venue.db
    .insert(refunds)
    .values({
      ...card,
      createdAt: at,
      submissionId: randomUUID(),
      appliedAmount: 2500,
      state: "pending",
    })
    .returning();
  expect(await read()).toEqual([]);
  const since = new Date(now.getTime() - 40000).toISOString();
  await venue.db
    .update(refunds)
    .set({ state: "failed", failedAt: since })
    .where(eq(refunds.id, pending!.id));
  expect(await read()).toMatchObject([
    { screen: "orders", since, params: { orderNumber: sale!.orderNumber, amount: "25.00" } },
  ]);
  const repay = (appliedAmount: number) =>
    venue.db.insert(refunds).values({
      ...refund,
      submissionId: randomUUID(),
      appliedAmount,
      state: "completed",
      manual: true,
      completedAt: at,
    });
  await repay(500);
  expect(await read()).toMatchObject([{ params: { amount: "20.00" } }]);
  await repay(2000);
  expect(await read()).toEqual([]);
});

it("removes a cancelled collection with a kitchen ticket and refuses a stale handover", async () => {
  const { id } = await scheduledPayment(new Date());
  expect(await settle()).toMatchObject({ received: 1, errors: [] });
  const waiting = async () =>
    (await listCounterWaiting({ db: venue.db })).find((order) => order.id === id);
  expect(await waiting()).toMatchObject({ canHandOver: true });
  venue.db.run(
    sql`update collection_schedule set cancelled_at=${new Date().toISOString()} where order_id=${id}`,
  );
  expect.soft(await waiting()).toBeUndefined();
  await expect(markCollected({ db: venue.db }, venue.cfg, id)).rejects.toMatchObject({
    code: "working_order.not_settled",
  });
});

it("sends Now at payment and stamps the send time, not the pickup time", async () => {
  const { id, tickets } = await scheduledPayment(new Date());
  expect(await settle()).toMatchObject({ received: 1, errors: [] });
  const [stamp] = venue.db.all<{ released_at: string }>(
    sql`select released_at from collection_schedule where order_id=${id}`,
  );
  expect(stamp!.released_at).toBeTypeOf("string");
  expect(stamp!.released_at <= new Date().toISOString()).toBe(true);
  expect(tickets()).toEqual([{ queued_at: stamp!.released_at }]);
});

it("keeps a capture from a previous business day out of the kitchen", async () => {
  const { tickets } = await scheduledPayment(new Date(Date.now() - 172_800_000));
  expect(await settle()).toMatchObject({ received: 1, errors: [] });
  expect(tickets()).toEqual([]);
});

const collectionReturn = ALL_MODULES.find((m) => m.name === "venue-service")!.handover
  ?.returnRecords;
it.each(["guest", "staff"])(
  "returns an explicit %s cancellation, never a refund alone",
  async (who) => {
    const due = new Date(Date.now() + 600000);
    const order = await refundableCollection({ due });
    const read = async () =>
      (await inTx(venue, (tx) => collectionReturn!.read(tx, venue.cfg.nodeId)))
        .flatMap((batch) => (Array.isArray(batch) ? batch : []))
        .filter((row) => row.orderId === order.id);
    if (who === "staff") {
      await order.giveBack("25.00");
      expect(await read()).toEqual([]);
      expect(await order.cancelRefunded()).toMatchObject({ status: 200 });
    } else await (await guestPhone(order))();
    expect(await read()).toEqual([
      { orderId: order.id, saleId: order.saleId, cancelledAt: expect.any(String) },
    ]);
  },
);

it.each(["waiting", "started", "reopened"])(
  "stops a returned collection once, %s",
  async (state) => {
    const started = state !== "waiting";
    const due = new Date(Date.now() + 600000);
    const order = await refundableCollection({ due });
    if (state !== "reopened") await order.giveBack("25.00");
    const pass = () =>
      collectionReleaseJob({
        db: venue.db,
        cfg: venue.cfg,
        isPrimary: () => true,
        now: () => due,
      }).pass({ now: due, signal: new AbortController().signal });
    const row = { orderId: order.id, saleId: order.saleId, cancelledAt: new Date().toISOString() };
    const receive = (saleId = order.saleId) =>
      inTx(venue, (tx) =>
        collectionReturn!.receive(tx, venue.cfg.nodeId, [{ ...row, saleId }], due, {
          own: { stopCollection: (entry) => stopReturnedCollection(tx, venue.cfg, entry) },
        }),
      );
    const counts = () =>
      venue.db.all(
        sql`select (select count(*) from refunds) as refunds,(select count(*) from sales) as sales,(select count(*) from verifactu_records) as records`,
      );
    const before = counts();
    await receive(randomUUID());
    expect(await order.waiting()).toBeDefined();
    if (started) {
      await pass();
      expect(order.tickets()).toHaveLength(1);
      await inTx(venue, (tx) =>
        tx
          .update(ticketItems)
          .set({ state: "preparing" })
          .where(
            sql`working_order_line_id in (select id from working_order_lines where working_order_id=${order.id})`,
          ),
      );
      if (state === "reopened") expect((await reopenInPlace(venue, order.id)).status).toBe(200);
      venue.db.run(
        sql.raw(
          `create trigger fail_stop before delete on ticket_items when old.working_order_line_id in (select id from working_order_lines where working_order_id='${order.id}') begin select raise(abort,'stop failed'); end`,
        ),
      );
      await expect(receive()).rejects.toThrow();
      venue.db.run(sql`drop trigger fail_stop`);
      if (state !== "reopened") expect(await order.waiting()).toBeDefined();
      expect(order.correctionSlips()).toBe(0);
    }
    expect(await receive()).toBe(true);
    const original = row.cancelledAt;
    row.cancelledAt = due.toISOString();
    expect(await receive()).toBe(true);
    expect(
      venue.db.get(sql`select cancelled_at from collection_schedule where order_id=${order.id}`),
    ).toEqual({ cancelled_at: original });
    await pass();
    expect(
      await inTx(venue, (tx) => releaseCollection(tx, venue.cfg, order.id, due, "manual")),
    ).toBeNull();
    expect(order.tickets()).toEqual([]);
    expect(order.correctionSlips()).toBe(started ? 1 : 0);
    expect(
      venue.db.all(
        sql`select was_started from kitchen_notices where kind='void' and working_order_id=${order.id}`,
      ),
    ).toEqual(started ? [{ was_started: 1 }] : []);
    expect(await order.waiting()).toBeUndefined();
    await expect(markCollected({ db: venue.db }, venue.cfg, order.id)).rejects.toMatchObject({
      code: "working_order.not_settled",
    });
    expect(counts()).toEqual(before);
  },
);

it("leaves a collected order alone and refuses invalid or third-box stops", async () => {
  const order = await refundableCollection();
  const row = { orderId: order.id, saleId: order.saleId, cancelledAt: new Date().toISOString() };
  const receive = (entry = row, others = false) =>
    inTx(venue, (tx) =>
      collectionReturn!.receive(
        tx,
        venue.cfg.nodeId,
        [entry],
        new Date(),
        others
          ? { others: { destinationNodeId: venue.cfg.nodeId } }
          : { own: { stopCollection: (value) => stopReturnedCollection(tx, venue.cfg, value) } },
      ),
    );
  await expect(receive(row, true)).rejects.toMatchObject({ code: "handover.return_refused" });
  for (const key of ["orderId", "saleId", "cancelledAt"])
    await expect(receive({ ...row, [key]: "invalid" })).rejects.toMatchObject({
      code: "handover.return_refused",
    });
  await markCollected({ db: venue.db }, venue.cfg, order.id);
  expect(await receive()).toBe(true);
  expect(
    venue.db.get(sql`select cancelled_at from collection_schedule where order_id=${order.id}`),
  ).toEqual({ cancelled_at: null });
});

it("emails a Later order at payment without sending dishes or printing early", async () => {
  const { id, recipient, tickets } = await scheduledPayment(new Date(Date.now() + 600_000));
  const jobs = () => venue.db.all(sql`select id from print_jobs order by id`);
  const before = jobs();
  expect(await settle()).toMatchObject({ received: 1, errors: [] });
  expect(
    venue.db.all(sql`select d.recipient from invoice_deliveries d
    join outgoing_mail m on m.subject_id = d.id and m.kind = 'invoice' join sales s on s.id=d.sale_id where s.working_order_id=${id}`),
  ).toEqual([{ recipient }]);
  expect(tickets()).toEqual([]);
  expect(jobs()).toEqual(before);
});

it("prints a staff copy of the customer's emailed receipt", async () => {
  const { id } = await customerOrder("captured");
  await settle();
  const printer = await inTx(venue, (tx) => createPrinter(tx, receiptPrinter("Counter copies")));
  const device = venue.cfg.origin.deviceId;
  const [previous] = venue.db.all<{ receipt_printer_id: string | null }>(
    sql`select receipt_printer_id from devices where id = ${device}`,
  );
  venue.db.run(sql`update devices set receipt_printer_id = ${printer.id} where id = ${device}`);
  try {
    await printSaleReceipt({ db: venue.db, backend: venue.backend }, venue.cfg, id, "duplicate", {
      personId: venue.operatorId,
    });
    expect(
      venue.db.all(sql`select j.receipt_copy from print_jobs j join sales s on s.id = j.sale_id
      where s.working_order_id = ${id} and j.printer_id = ${printer.id}`),
    ).toEqual([{ receipt_copy: 1 }]);
  } finally {
    venue.db.run(
      sql`update devices set receipt_printer_id = ${previous!.receipt_printer_id} where id = ${device}`,
    );
  }
});

it("keeps a short customer capture visible to managers with its receipt address intact", async () => {
  await venue.db
    .update(incidents)
    .set({ acknowledgedAt: venue.clock.now().instant.toISOString(), acknowledgedBy: venue.adminId })
    .where(and(eq(incidents.code, "payment.bill_settle_failed"), isNull(incidents.acknowledgedAt)));
  const { id, paymentId, recipient } = await customerOrder("captured", 2000);
  await settle();
  expect(
    venue.db.all(sql`select state, receipt_email from bill_payments where id = ${paymentId}`),
  ).toEqual([{ state: "pending", receipt_email: recipient }]);
  const manager = await managementPayments(venue, venue.clock.now().instant.toISOString());
  const waiting = await manager("/management-api/payments/bill-payments", undefined, "GET");
  expect(waiting.json).toContainEqual(
    expect.objectContaining({ billPaymentId: paymentId, providerState: "captured" }),
  );
  expect(await alertsFor(paymentId)).toMatchObject([{ params: { amount: "20.00" } }]);
  expect(fiscalRecordCount(venue, id)).toBe(0);
});

it("leaves customer payment resolution to the box even after a partial refund", async () => {
  const { paymentId } = await customerOrder("captured");
  const manager = await managementPayments(venue, venue.clock.now().instant.toISOString(), {
    providerId: "sumup",
    partialRefundRelease: true,
  });
  const base = "/management-api/payments";
  const [charge] = await venue.db
    .select()
    .from(payments)
    .where(eq(payments.billPaymentId, paymentId));
  await inTx(venue, (tx) =>
    recordRefund(tx, {
      provider: charge!.provider,
      paymentRef: charge!.paymentRef,
      amount: decimal("1.00"),
      providerRefundRef: randomUUID(),
    }),
  );
  const waiting = await manager(base + "/bill-payments", undefined, "GET");
  const row = (waiting.json as unknown as { billPaymentId: string }[]).find(
    (entry) => entry.billPaymentId === paymentId,
  );
  expect(row).toMatchObject({ providerState: "partially_refunded" });
  expect.soft(row).not.toHaveProperty("partialRefund");
  const partial = base + "/partial-refunds/" + charge!.id;
  expect
    .soft(
      (
        await manager(partial + "/retain", {
          remaining: "24.00",
          applied: "24.00",
          tip: "0.00",
        })
      ).json.code,
    )
    .toBe("payment.not_stuck");
  expect.soft((await manager(partial + "/release", {})).json.code).toBe("payment.not_stuck");
  expect((await manager(base + "/bill-payments/" + paymentId + "/resolve", {})).json.code).toBe(
    "bill.payment_not_stuck",
  );
  expect(await stateOf(paymentId)).toBe("pending");
});

it("keeps a guest still paying out of the manager's list", async () => {
  const { paymentId } = await customerOrder("initiated");
  const manager = await managementPayments(venue, venue.clock.now().instant.toISOString());
  const waiting = await manager("/management-api/payments/bill-payments", undefined, "GET");
  expect(waiting.json).toEqual(expect.any(Array));
  expect(waiting.json).not.toContainEqual(expect.objectContaining({ billPaymentId: paymentId }));
});

it.each([
  ["midnight", "2027-03-27T23:01:00Z", true],
  ["the Madrid spring clock change", "2027-03-28T01:01:00Z", true],
  ["the 05:00 business day boundary", "2027-03-28T03:00:00Z", false],
] as const)("checks late payment and restart across %s", async (_, instant, send) => {
  const due = new Date("2027-03-27T22:59:00Z");
  const now = new Date(instant);
  vi.useFakeTimers({ toFake: ["Date"], now: +due - 60_000 });
  try {
    const restart = await scheduledPayment(due);
    await settle();
    expect(await stateOf(restart.paymentId)).toBe("received");
    expect(restart.tickets()).toEqual([]);
    const late = await scheduledPayment(due);
    vi.setSystemTime(now);
    await settle();
    expect(await stateOf(late.paymentId)).toBe("received");
    const expected = send ? [{ queued_at: now.toISOString() }] : [];
    expect(late.tickets()).toEqual(expected);
    const writes = vi.spyOn(venue.db, "withWriteLock");
    try {
      await collectionReleaseJob({
        db: venue.db,
        cfg: venue.cfg,
        isPrimary: () => true,
        now: () => now,
      }).pass({ now, signal: new AbortController().signal });
      if (!send) expect(writes).not.toHaveBeenCalled();
    } finally {
      writes.mockRestore();
    }
    expect(restart.tickets()).toEqual(expected);
    expect(late.tickets()).toEqual(expected);
  } finally {
    vi.useRealTimers();
  }
});

it.each([true, false])(
  "repays the returned collection once (already returned %s)",
  async (already) => {
    const order = await refundableCollection({ tip: 300, due: later() });
    order.sumup.scriptNextRefund({ made: "failed", answer: "made" });
    expect(await order.cancel("25.00", "3.00")).toMatchObject({
      json: { parts: [{ state: "failed" }, { state: "failed" }] },
    });
    const batches = await inTx(venue, (tx) => collectionReturn!.read(tx, venue.cfg.nodeId));
    const rows = batches.flatMap((batch) => (Array.isArray(batch) ? batch : []));
    expect(rows.find((row) => row.orderId === order.id)).toMatchObject({
      refunds: [{ appliedAmount: 2500, tipAmount: 300, state: "failed" }],
    });
    const destinationNodeId = await seedNode(venue.db);
    const { finish } = await returnedCollection(
      venue.db,
      venue.cfg.nodeId,
      destinationNodeId,
      venue.adminId,
    );
    await finish();
    Object.assign(order.sumup, {
      existingRefundRefs: async () => (already ? ["paid"] : []),
      lookupCompletedRefunds: async (processorRef: string) => ({
        kind: "known",
        processorRef,
        captured: decimal("28.00"),
        refunds: [{ providerRefundRef: "paid", amount: decimal("28.00") }],
      }),
    });
    await recoverRefunds(order.sumup);
    expect(order.sent()).toEqual(["28.00"]);
    const { json } = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/transactions/${order.saleId}/give-back`,
    );
    expect(json).toHaveProperty("ways.0");
    expect(json).not.toHaveProperty("ways.0.cashInstead");
    expect(json).toMatchObject({ refundDestinations: { goodwill: [{ way: order.way }] } });
    await order.giveBack("25.00", { extra: "3.00" });
    expect(order.sent()).toEqual(already ? ["28.00"] : ["28.00", "3.00", "25.00"]);
    const alerts = await inTx(venue, (tx) =>
      overpaidBillAlertSource().read({ tx, now: new Date() }),
    );
    expect(alerts.filter((a) => a.params?.orderId === order.id)).toEqual([]);
  },
);

it("routes the dish and extra by pickup period but stamps both at release", async () => {
  const id = randomUUID();
  const wantedAt = new Date("2026-12-22T13:05:00Z");
  const now = new Date("2026-12-22T12:55:00Z");
  const stations = await inTx(venue, async (tx) => {
    const dish = await createProduct(tx, {
      name: "Burger",
      customerName: { es: "Beef burger with caramelised onions and mustard" },
      kitchenName: "BURG",
      categoryId: null,
      pricingUnit: "each",
      unitPrice: "10.00",
    });
    const {
      listId,
      productIds: [chips, cheese],
    } = await addExtras(tx, venue.cfg, dish.id, [
      { name: "Chips", customerName: "Hand-cut fries", kitchenName: "FRIES" },
      { name: "Cheese", customerName: "Mature cheddar", kitchenName: "CHED" },
    ]);
    await tx.execute(sql`update products set unit_id=(select id from units where seed_key='kg'),
      unit_price=0 where id=${cheese!}`);
    await tx.execute(sql`update extra_list_items set portion=50 where product_id=${cheese!}`);
    const prep = await createOptionList(
      tx,
      {
        name: "Cook",
        customerName: { es: "Preparation" },
        kitchenName: "TEMP",
        defaultLabelId: null,
        active: true,
        labels: [
          { name: "Pink", customerName: { es: "Medium" }, kitchenName: "MED", available: true },
          { name: "Done", customerName: { es: "Well done" }, kitchenName: "WELL", available: true },
        ],
      },
      venue.cfg.locale,
    );
    await writeProductModifiers(tx, dish.id, [
      { kind: "extras", id: listId },
      { kind: "options", id: prep.id },
    ]);
    const { zoneId, menuId, offerFor } = await offerProducts(tx);
    const rice = tx.all<{ id: string }>(sql`select id from products where name='Seafood rice'`)[0]!;
    const set = await setMenuOnFullMenu(tx, menuId, rice.id);
    await setRoutingCell(
      tx,
      { zoneId, row: { kind: "product", productId: rice.id } },
      { kind: "no_preparation" },
    );
    const { departmentId } = await resolveZoneContext(tx, zoneId);
    const grill = (await createStation(tx, { name: "Afternoon grill" })).id;
    const period = await saveMenuPeriod(tx, departmentId, {
      name: "Afternoon",
      lastOrders: [{ kind: "station", stationId: grill, minutes: -30 }],
      menuId,
      staffMenuIds: [],
    });
    await replaceMenuWeek(
      tx,
      departmentId,
      Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        slots: [{ periodId: period.id, startsAt: "14:00", endsAt: "14:30" }],
      })),
      wantedAt,
      await readBusinessDayScheduleRevision(tx),
    );
    const route = async (productId: string, name: string) => {
      const stationId = productId === dish.id ? grill : (await createStation(tx, { name })).id;
      await setRoutingCell(
        tx,
        { zoneId, row: { kind: "product", productId } },
        { kind: "no_preparation" },
        [{ periodId: period.id, target: { kind: "station", stationId } }],
      );
      return stationId;
    };
    await route(dish.id, "Afternoon grill");
    const fryer = await route(chips!, "Afternoon fryer");
    await setRoutingCell(
      tx,
      { zoneId, row: { kind: "product", productId: cheese! } },
      { kind: "no_preparation" },
    );
    const pricing = await collectionPricing(
      tx,
      zoneId,
      { wantedAt, preparationMinutes: 10, now: false },
      new Date("2026-12-22T12:00:00Z"),
    );
    await createCollectionOrder(
      tx,
      venue.cfg,
      id,
      zoneId,
      [
        {
          menuItemId: offerFor(dish.id),
          quantity: "2",
          options: [{ listId: prep.id, labelId: prep.labels[0]!.id }],
          extras: [
            {
              listId,
              picks: [
                { productId: chips!, quantity: 1 },
                { productId: cheese!, quantity: 1 },
              ],
            },
          ],
        },
        ...parseSetMenuWireLines([
          {
            menuItemId: set.menuItemId,
            menuVersionId: set.versionId,
            setMenuId: set.menuId,
            quantity: "1",
          },
        ]),
      ],
      { ...pricing!, countedAt: wantedAt.toISOString() },
      { name: "Sam", email: "customer@example.org", language: "en" },
    );
    return [grill, grill, fryer, fryer];
  });
  const printer = await newPrinter(venue);
  await chooseVenuePrinters(venue, { receiptPrinterId: printer.id, invoicePrinterId: null });
  try {
    const { paymentId } = await customerPayment(id, "captured", 3500, 3500);
    await settle();
    expect(await stateOf(paymentId)).toBe("received");
    await inTx(venue, (tx) => releaseCollection(tx, venue.cfg, id, now));
    expect(
      venue.db.all(sql`select t.station_id, t.queued_at, t.fired_at from ticket_items t
    join working_order_lines l on l.id=t.working_order_line_id where l.working_order_id=${id}
    order by l.parent_line_id is not null`),
    ).toEqual(
      stations.map((station_id) => ({
        station_id,
        queued_at: now.toISOString(),
        fired_at: now.toISOString(),
      })),
    );
    const [job] = await venue.db
      .select()
      .from(printJobs)
      .where(eq(printJobs.printerId, printer.id));
    expect(decodeTicket(job!.payload).split("\n").slice(-7)).toEqual([
      "Beef burger with caramelised onions and",
      "    mustard × 2",
      "  + Preparation: Medium",
      "  + Hand-cut fries",
      "  + Mature cheddar 50 g",
      "Valencian rice × 1",
      "",
    ]);
  } finally {
    await chooseVenuePrinters(venue, { receiptPrinterId: null, invoicePrinterId: null });
  }
});
