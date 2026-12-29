import { pressClose } from "./testing/exactly-paid-fixture.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import {
  billAdvances,
  billPayments,
  deviceProfiles,
  devices,
  invoiceCorrections,
  sales,
  workingOrderLines,
  withTransaction,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { tillSessions } from "@waitron/identity";
import { createProduct } from "@waitron/menu";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { SimulatorPaymentProvider, payments } from "@waitron/payments";
import { AppError, centsToDecimal, decimal, deviceId as brandDeviceId } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { failBillPayment, issueIfFullyPaid } from "./bill-payment-settlement.js";
import { closeInvoiceCorrection } from "./invoice-corrections.js";
import type { DiskFullState } from "./disk-full-state.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { discardDraft, submitDraft, type Draft } from "./order-drafts.js";
import { payForItems, type PayForItemsRequest } from "./pay-for-items.js";
import {
  cashPayment,
  startTwoShares,
  inTx,
  partyRevisionOf,
  paymentRows,
  provisionBillVenue,
  send,
  statusOf,
  torteByReaderBody,
  type BillVenue,
  withTablePayFirst,
} from "./testing/bill-venue.js";
import type { Logger } from "./logger.js";
import { lineIdOf } from "./testing/adjustment-venue.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import { expectedDraftEditForTest, saveDraftForTest } from "./testing/draft-command-fixture.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { createTable } from "./testing/live-table.js";
import { openPartyTab } from "./testing/serve-line.js";
import { offerProducts } from "./testing/zone-offers.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { mountTillApi } from "./till-api.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";

// Pay for items on the card reader (A1515 D2): the items move to a bill of their own before the
// card is asked, and go back to the table's bill when it charges nothing.
let venue: BillVenue;
let coffee: string;
let ham: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    // The end-meal route prints the bill only on a till allowed to print receipts.
    await inTx(venue, async (tx) => {
      const [device] = await tx
        .select({ profileId: devices.deviceProfileId })
        .from(devices)
        .where(eq(devices.id, venue.deviceId));
      const [profile] = await tx
        .select({ capabilities: deviceProfiles.capabilities })
        .from(deviceProfiles)
        .where(eq(deviceProfiles.id, device!.profileId!));
      await tx
        .update(deviceProfiles)
        .set({ capabilities: [...(profile!.capabilities as string[]), "print-receipt"] })
        .where(eq(deviceProfiles.id, device!.profileId!));
    });
    [coffee, ham] = await inTx(venue, async (tx) => {
      const [{ categoryId }] = await tx.all<{ categoryId: string }>(
        sql`select category_id as categoryId from products where name = ${TORTE}`,
      );
      const product = (name: string, unitPrice: string, pricingUnit: "each" | "weight") =>
        createProduct(tx, {
          categoryId: categoryId!,
          name,
          customerName: { es: `${name} (customer)` },
          kitchenName: name.toUpperCase(),
          pricingUnit,
          unitPrice,
        });
      const coffeeProduct = await product("Coffee", "3.00", "each");
      // By the kilo: 0.050 kg is 1.01.
      const hamProduct = await product("Ham", "20.20", "weight");
      const offers = await offerProducts(tx, { zone: "tables" });
      return [offers.offerFor(coffeeProduct.id), offers.offerFor(hamProduct.id)];
    });
  },
});

/** A table's bill holding a coffee (3.00) and a Torte (18.00). */
const coffeeAndTorte = (withHam = false) =>
  withTransaction(venue.db, async (tx) => {
    const table = await createTable(tx, {
      label: `M-${randomUUID().slice(0, 8)}`,
      zoneId: venue.zoneId,
    });
    const { tabId } = await openPartyTab(tx, venue.cfg, {
      tableId: table.id,
      lines: [
        { menuItemId: coffee, quantity: "1" },
        { menuItemId: venue.offerFor(TORTE), quantity: "1" },
        ...(withHam ? [{ menuItemId: ham, quantity: "0.050" }] : []),
      ],
    });
    return tabId;
  });

/** A table's bill holding a coffee (3.00) and 0.050 kg of ham (1.01). */
const coffeeAndHam = () =>
  withTransaction(venue.db, async (tx) => {
    const table = await createTable(tx, {
      label: `M-${randomUUID().slice(0, 8)}`,
      zoneId: venue.zoneId,
    });
    const { tabId } = await openPartyTab(tx, venue.cfg, {
      tableId: table.id,
      lines: [
        { menuItemId: coffee, quantity: "1" },
        { menuItemId: ham, quantity: "0.050" },
      ],
    });
    return tabId;
  });

/** Pays for 0.020 kg of the ham (0.40) by reader. */
async function someHamByReader(sourceId: string) {
  const body = await torteByReaderBody(venue, sourceId);
  return sendItemsPayment(sourceId, {
    ...body,
    picks: [{ lineId: await lineIdOf(venue, sourceId, 2), quantity: "0.020" }],
    applied: "0.40",
  });
}

/** Prints the bill through the till's end-meal route, which places it. */
async function printBill(billId: string) {
  const [bill] = await inTx(venue, (tx) =>
    tx
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return send(venue.app, venue.cookie, "POST", `/api/parties/${bill!.partyId}/end-meal`, {
    billId,
    expectedPartyRevision: await partyRevisionOf(venue, billId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    submissionId: randomUUID(),
    printAnyway: true,
  });
}

function sendItemsPayment(sourceId: string, body: unknown, app = venue.app) {
  return send(app, venue.cookie, "POST", `/api/working-orders/${sourceId}/item-payments`, body);
}

async function payTorteByReader(sourceId: string) {
  return sendItemsPayment(sourceId, await torteByReaderBody(venue, sourceId));
}

/** Starts paying for the Torte with the reader's collect held; answers the request, its release and
 * the new bill. */
async function heldTortePayment(sourceId: string) {
  const release = venue.card.holdNextCollect();
  const calls = venue.card.collectCalls.length;
  const answer = payTorteByReader(sourceId);
  await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));
  return { answer, release, newBill: await billNaming(sourceId) };
}

async function billNaming(sourceId: string): Promise<string> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ id: workingOrders.id })
      .from(workingOrders)
      .where(eq(workingOrders.itemsPaidFrom, sourceId)),
  );
  return row!.id;
}

async function lineTotals(billId: string): Promise<string[]> {
  const rows = await inTx(venue, (tx) =>
    tx
      .select({ lineTotal: workingOrderLines.lineTotal })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(asc(workingOrderLines.lineNo)),
  );
  return rows.map(({ lineTotal }) => centsToDecimal(lineTotal));
}

async function invoiceCount(billId: string): Promise<number> {
  const rows = await inTx(venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return rows.length;
}

/** A cash contribution of `amount` to the bill, as the till sends it; with `ownReceipt`, a payment
 * on account with a receipt of its own (an advance). */
async function contribute(billId: string, amount: string, ownReceipt = false) {
  const path = `/api/working-orders/${billId}/payments`;
  const answer = await send(
    venue.app,
    venue.cookie,
    "POST",
    path,
    await observedPaymentBody(venue.db, path, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
      ...(ownReceipt ? { ownReceipt: true } : {}),
    }),
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

/** A 3.00 advance on the bill: its sale's id. */
async function advanceOn(billId: string): Promise<string> {
  await contribute(billId, "3.00", true);
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ saleId: billAdvances.advanceSaleId })
      .from(billAdvances)
      .where(eq(billAdvances.workingOrderId, billId)),
  );
  return row!.saleId;
}

/** An open correction of the whole of the sale, written as Correct invoice writes one. */
async function openCorrectionOf(saleId: string): Promise<string> {
  const id = randomUUID();
  await inTx(venue, (tx) =>
    tx.insert(invoiceCorrections).values({
      id,
      originalSaleId: saleId,
      submissionId: randomUUID(),
      fingerprint: "test",
      gross: 300,
      reason: "Paid too much",
      requestedBy: venue.operatorId,
      authorizedBy: venue.adminId,
      viaOverride: false,
      source: "device",
      deviceId: venue.deviceId,
      nodeId: venue.cfg.nodeId,
      state: "open",
    }),
  );
  return id;
}

/** The administrator closes the correction, as the correction route's close does. */
function closeCorrection(correctionId: string) {
  return inTx(venue, (tx) =>
    closeInvoiceCorrection(
      tx,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      correctionId,
      { personId: venue.adminId },
    ),
  );
}

function balance(billId: string) {
  return send(venue.app, venue.cookie, "GET", `/api/working-orders/${billId}/payments`);
}

const settle = (cfg = venue.cfg) =>
  settlePendingBillPayments({
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
    cfg,
  });

/** A card left pending by a reader that stopped answering, whose provider then said, unasked by a
 * person, that it charged nothing. */
async function stuckThenFailed(sourceId: string): Promise<{ newBill: string; paymentId: string }> {
  venue.card.stallNextCollect();
  const answer = await payTorteByReader(sourceId);
  expect(answer.json).toMatchObject({ payment: { outcome: "timeout" } });
  const newBill = await billNaming(sourceId);
  const [payment] = await paymentRows(venue, newBill);
  await inTx(venue, (tx) =>
    tx
      .update(payments)
      .set({
        state: "failed",
        resolvedBy: null,
        resolutionOutcome: "failed",
        resolutionCancelledAtProvider: true,
        resolutionProviderStatus: "canceled",
        resolvedAt: venue.clock.now().instant.toISOString(),
      })
      .where(eq(payments.billPaymentId, payment!.id)),
  );
  return { newBill, paymentId: payment!.id };
}

/**
 * A 1.00 cash payment in `state`, written on the bill after its items payment. The till's routes
 * refuse a second payment while that card is pending (`order.payment_in_flight`), so it is written
 * directly.
 */
async function laterPayment(billId: string, state: "received" | "failed") {
  await inTx(venue, (tx) =>
    tx.insert(billPayments).values({
      workingOrderId: billId,
      submissionId: randomUUID(),
      fingerprint: "fixture",
      kind: "contribution",
      method: "cash",
      applied: 100,
      tendered: 100,
      state,
      requestedBy: venue.operatorId,
      source: "device",
      deviceId: venue.deviceId,
      ...(state === "received"
        ? { receivedAt: venue.clock.now().instant.toISOString() }
        : { failedAt: venue.clock.now().instant.toISOString() }),
    }),
  );
}

async function partyOf(billId: string): Promise<string> {
  const [bill] = await inTx(venue, (tx) =>
    tx
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return bill!.partyId!;
}

/** The administrator's coffee (3.00), saved on the bill and not yet sent. Pay for items refuses
 * a bill another person is editing (`draft.taken_over`), so a test opens this while its card is
 * collected. */
async function colleagueDraft(billId: string): Promise<Draft> {
  const partyId = await partyOf(billId);
  return inTx(venue, (tx) =>
    saveDraftForTest(tx, partyId, venue.adminId, {
      billId,
      draftId: null,
      revision: 0,
      lines: [{ menuItemId: coffee, quantity: "1" }],
    }),
  );
}

/** Issues the bill if its payments cover it, as the till's send and discard routes do after. */
const completeAfter = (tx: Transaction) => (billId: string) =>
  issueIfFullyPaid(
    tx,
    {
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock: venue.clock,
    },
    venue.cfg,
    billId,
    venue.adminId,
  );

/** The administrator sends their draft, as the till's send route does. */
async function sendColleagueDraft(billId: string, draft: Draft) {
  const partyId = await partyOf(billId);
  const expectedPartyRevision = await partyRevisionOf(venue, billId);
  return inTx(venue, async (tx) =>
    submitDraft(
      tx,
      venue.cfg,
      partyId,
      draft.id,
      {
        operatorId: venue.adminId,
        submissionId: randomUUID(),
        expectedEdit: await expectedDraftEditForTest(tx, draft),
        draftRevision: draft.revision,
        expectedPartyRevision,
        groups: [{ lineIds: draft.lines.map((line) => line.id), release: "fire" }],
      },
      undefined,
      completeAfter(tx),
    ),
  );
}

/** The administrator discards their draft, as the till's discard route does. */
async function discardColleagueDraft(billId: string, draft: Draft) {
  const partyId = await partyOf(billId);
  return inTx(venue, async (tx) =>
    discardDraft(
      tx,
      venue.cfg,
      partyId,
      draft.id,
      venue.adminId,
      {
        submissionId: randomUUID(),
        revision: draft.revision,
        expectedRevision: await readOrderRevision(tx, billId),
        expectedEdit: await expectedDraftEditForTest(tx, draft),
        admission: testTradingAdmission(),
      },
      undefined,
      completeAfter(tx),
    ),
  );
}

describe("A1515 pay for items on the card reader", () => {
  it("releases only the paid dish from a pay-first table bill after the card is captured", async () => {
    const sourceId = await coffeeAndTorte();
    const stamps = (id: string) =>
      inTx(venue, (tx) =>
        tx
          .select({ sentAt: workingOrderLines.sentAt })
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, id)),
      );
    await withTablePayFirst(venue, async () => {
      const { answer, release, newBill } = await heldTortePayment(sourceId);
      try {
        expect(await stamps(newBill)).toEqual([{ sentAt: null }]);
      } finally {
        release();
      }
      expect(await answer).toMatchObject({
        status: 200,
        json: { payment: { outcome: "received" } },
      });
      expect(await stamps(newBill)).toEqual([{ sentAt: expect.any(String) }]);
      expect(await stamps(sourceId)).toEqual([{ sentAt: null }]);
    });
  });

  it("a captured card issues the new bill's ticket", async () => {
    const sourceId = await coffeeAndTorte();
    await startTwoShares(venue, sourceId);

    const paid = await payTorteByReader(sourceId);

    expect(paid.json.sourceBalance).toMatchObject({ split: { left: 2, shares: ["1.50", "1.50"] } });
    expect(paid.status).toBe(200);
    const newBill = paid.json.billId as string;
    expect(paid.json.payment).toMatchObject({
      outcome: "received",
      invoice: { total: "18.00" },
      balance: { workingOrderId: newBill, status: "settled" },
    });
    expect(await lineTotals(sourceId)).toEqual(["3.00"]);
    expect(await statusOf(venue, sourceId)).toBe("open");
    expect(await invoiceCount(newBill)).toBe(1);
  });

  it("answers a reversed two-dish resend with the original bill and charge", async () => {
    const sourceId = await coffeeAndTorte(true);
    const body = {
      ...(await torteByReaderBody(venue, sourceId)),
      picks: [
        { lineId: await lineIdOf(venue, sourceId, 1) },
        { lineId: await lineIdOf(venue, sourceId, 2) },
      ],
      applied: "21.00",
    };
    const calls = venue.card.collectCalls.length;

    const first = await sendItemsPayment(sourceId, body);
    const again = await sendItemsPayment(sourceId, { ...body, picks: [...body.picks].reverse() });

    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json.payment).toMatchObject({ outcome: "received", invoice: { total: "21.00" } });
    expect(again).toEqual(withoutRefundNeeds(first));
    expect(await lineTotals(sourceId)).toEqual(["1.01"]);
    expect(venue.card.collectCalls.length).toBe(calls + 1);
    expect(await invoiceCount(first.json.billId as string)).toBe(1);
  });

  it("reports the captured charge when the clock prevents a resend from issuing", async () => {
    const sourceId = await coffeeAndTorte();
    const body = await torteByReaderBody(venue, sourceId);
    const calls = venue.card.collectCalls.length;
    venue.card.crashNextCollect("captured");
    expect((await sendItemsPayment(sourceId, body)).status).toBe(500);
    const newBill = await billNaming(sourceId);
    const gated = venue.appWith({ backend: gateSeatOnStartClock(venue.backend, () => true) });

    const again = await sendItemsPayment(sourceId, body, gated);

    expect(again).toEqual({
      status: 507,
      json: {
        code: "sale.charged_not_recorded",
        params: { workingOrderId: newBill, reason: "clock_unconfirmed" },
      },
    });
    expect(await invoiceCount(newBill)).toBe(0);
    expect(await paymentRows(venue, newBill)).toMatchObject([{ state: "pending" }]);
    expect(venue.card.collectCalls.length).toBe(calls + 1);
    expect((await sendItemsPayment(sourceId, body)).json.payment).toMatchObject({
      outcome: "received",
    });
    expect(await invoiceCount(newBill)).toBe(1);
    expect(venue.card.collectCalls.length).toBe(calls + 1);
  });

  it("reports a partially refunded reader charge without issuing or putting the items back", async () => {
    const sourceId = await coffeeAndTorte();
    const collect = venue.card.collect.bind(venue.card);
    const reader = vi.spyOn(venue.card, "collect").mockImplementationOnce(async (request) => {
      const result = await collect(request);
      return venue.card.partialRefund(result.paymentRef, decimal("5.00"));
    });

    const paid = await payTorteByReader(sourceId).finally(() => reader.mockRestore());
    const newBill = await billNaming(sourceId);

    expect(paid).toEqual({
      status: 507,
      json: {
        code: "sale.charged_not_recorded",
        params: { workingOrderId: newBill, reason: "partial_refund" },
      },
    });
    expect(await paymentRows(venue, newBill)).toMatchObject([{ state: "pending" }]);
    expect(await invoiceCount(newBill)).toBe(0);
    expect(await lineTotals(sourceId)).toEqual(["3.00"]);
    expect(await lineTotals(newBill)).toEqual(["18.00"]);
  });

  it("a declined card puts the items back", async () => {
    const sourceId = await coffeeAndTorte();
    const { answer, release, newBill } = await heldTortePayment(sourceId);
    const partyDuring = await partyRevisionOf(venue, sourceId);
    venue.card.failNextCollect();
    release();

    const paid = await answer;

    expect(paid.status).toBe(200);
    expect(paid.json.billId).toBe(newBill);
    expect(paid.json.payment).toMatchObject({
      outcome: "declined",
      payment: { state: "failed" },
    });
    expect(await lineTotals(sourceId)).toEqual(["3.00", "18.00"]);
    expect((await balance(sourceId)).json).toMatchObject({ total: "21.00", outstanding: "21.00" });
    expect(await statusOf(venue, newBill)).toBe("abandoned");
    expect(await lineTotals(newBill)).toEqual([]);
    expect(await invoiceCount(newBill)).toBe(0);
    expect(await partyRevisionOf(venue, sourceId)).toBeGreaterThan(partyDuring);
  });

  it("a put-back after a declined card preserves the source's remaining advance", async () => {
    const sourceId = await coffeeAndTorte();
    await contribute(sourceId, "3.00", true);
    venue.card.failNextCollect();

    const paid = await payTorteByReader(sourceId);

    expect(paid.status).toBe(200);
    expect(paid.json.payment).toMatchObject({ outcome: "declined" });
    expect(paid.json.sourceBalance).toMatchObject({
      workingOrderId: sourceId,
      status: "open",
      total: "21.00",
      received: "3.00",
      reserved: "0.00",
      outstanding: "18.00",
    });
  });

  it("a declined card leaves a source the move left paid open, with no invoice", async () => {
    const sourceId = await coffeeAndTorte();
    await contribute(sourceId, "3.00");
    venue.card.failNextCollect();

    const paid = await payTorteByReader(sourceId);

    expect(paid.json.payment).toMatchObject({ outcome: "declined" });
    expect(await invoiceCount(sourceId)).toBe(0);
    expect(await statusOf(venue, sourceId)).toBe("open");
    expect(await lineTotals(sourceId)).toEqual(["3.00", "18.00"]);
    expect((await balance(sourceId)).json).toMatchObject({ total: "21.00", outstanding: "18.00" });
    expect(await statusOf(venue, paid.json.billId as string)).toBe("abandoned");
  });

  it("a captured card issues a source the move left paid, and the new bill, once each", async () => {
    const sourceId = await coffeeAndTorte();
    await contribute(sourceId, "3.00");

    const paid = await payTorteByReader(sourceId);

    expect(paid.json.payment).toMatchObject({ outcome: "received" });
    expect(await invoiceCount(sourceId)).toBe(1);
    expect(await invoiceCount(paid.json.billId as string)).toBe(1);
    expect(await statusOf(venue, sourceId)).toBe("settled");
  });

  it("a stuck card settled later as charged issues a source the move left paid", async () => {
    const sourceId = await coffeeAndTorte();
    await contribute(sourceId, "3.00");
    venue.card.stallNextCollect();
    const answer = await payTorteByReader(sourceId);
    expect(answer.json).toMatchObject({ payment: { outcome: "timeout" } });
    expect(await invoiceCount(sourceId)).toBe(0);
    const newBill = await billNaming(sourceId);
    const [payment] = await paymentRows(venue, newBill);
    await inTx(venue, (tx) =>
      tx
        .update(payments)
        .set({ state: "captured", settledAt: venue.clock.now().instant.toISOString() })
        .where(eq(payments.billPaymentId, payment!.id)),
    );

    await settle();

    expect(await invoiceCount(newBill)).toBe(1);
    expect(await invoiceCount(sourceId)).toBe(1);
    expect(await statusOf(venue, sourceId)).toBe("settled");
  });

  it("an open correction on an advance of a source the move would leave paid is refused before the reader is asked", async () => {
    const sourceId = await coffeeAndTorte();
    const advanceId = await advanceOn(sourceId);
    await openCorrectionOf(advanceId);
    const calls = venue.card.collectCalls.length;

    const paid = await payTorteByReader(sourceId);

    expect(paid.status, JSON.stringify(paid.json)).toBe(409);
    expect(paid.json).toMatchObject({
      code: "advance.correction_open",
      params: { workingOrderId: sourceId, saleId: advanceId },
    });
    expect(venue.card.collectCalls.length).toBe(calls);
    expect(await lineTotals(sourceId)).toEqual(["3.00", "18.00"]);
    const named = await inTx(venue, (tx) =>
      tx
        .select({ id: workingOrders.id })
        .from(workingOrders)
        .where(eq(workingOrders.itemsPaidFrom, sourceId)),
    );
    expect(named).toEqual([]);
  });

  it.each([
    ["cash", { method: "cash", tendered: "18.00" }],
    ["a reader card", { method: "card", entry: "reader" }],
  ])(
    "the preview of paying for the Torte by %s refuses, as the payment does, an open correction on an advance of a source the move would leave paid",
    async (_, pay) => {
      const sourceId = await coffeeAndTorte();
      const advanceId = await advanceOn(sourceId);
      await openCorrectionOf(advanceId);
      const { picks, ...body } = await torteByReaderBody(venue, sourceId);
      const { entry, ...handed } = body;
      void entry;
      const refused = {
        code: "advance.correction_open",
        params: { workingOrderId: sourceId, saleId: advanceId },
      };

      const previewed = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${sourceId}/item-payments/preview`,
        { picks, ...pay },
      );
      const paid = await sendItemsPayment(sourceId, { ...handed, picks, ...pay });

      expect(previewed.status, JSON.stringify(previewed.json)).toBe(409);
      expect(previewed.json).toMatchObject(refused);
      expect(paid.status, JSON.stringify(paid.json)).toBe(409);
      expect(paid.json).toMatchObject(refused);
    },
  );

  it("on a source the move would leave holding more than it keeps, an open correction of its advance stops the reader but not cash, in the preview as in the payment", async () => {
    const sourceId = await coffeeAndTorte();
    const advanceId = await advanceOn(sourceId);
    await contribute(sourceId, "5.00");
    await openCorrectionOf(advanceId);
    const { picks, entry, ...handed } = await torteByReaderBody(venue, sourceId);
    const reader = { method: "card", entry };
    const cash = { method: "cash", tendered: "18.00" };
    const preview = (pay: object) =>
      send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${sourceId}/item-payments/preview`,
        { picks, ...pay },
      );

    const previewed = await preview(reader);
    expect(previewed).toMatchObject({
      status: 409,
      json: {
        code: "advance.correction_open",
        params: { workingOrderId: sourceId, saleId: advanceId },
      },
    });
    expect(await sendItemsPayment(sourceId, { ...handed, picks, ...reader })).toEqual(previewed);
    expect(await preview(cash)).toEqual({
      status: 200,
      json: {
        total: "18.00",
        applied: "18.00",
        tip: "0.00",
        change: "0.00",
        bill: expect.any(Object),
      },
    });
    const paid = await sendItemsPayment(sourceId, {
      ...handed,
      submissionId: randomUUID(),
      picks,
      ...cash,
    });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(paid.json).toMatchObject({ payment: { outcome: "received" } });
    expect((await balance(sourceId)).json).toMatchObject({ overpaid: "5.00" });
  });

  it("while a reader payment on the source is at the reader, the preview refuses as the payment does", async () => {
    const sourceId = await coffeeAndTorte();
    const path = `/api/working-orders/${sourceId}/payments`;
    const contribution = await observedPaymentBody(venue.db, path, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "10.00",
      method: "card",
      entry: "reader",
      applied: "10.00",
      tip: "0.00",
    });
    const release = venue.card.holdNextCollect();
    const calls = venue.card.collectCalls.length;
    const answer = send(venue.app, venue.cookie, "POST", path, contribution);
    await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));
    try {
      const picks = [{ lineId: await lineIdOf(venue, sourceId, 1) }];
      const cash = { method: "cash", tendered: "3.00" };
      const previewed = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${sourceId}/item-payments/preview`,
        { picks, ...cash },
      );
      const paid = await sendItemsPayment(sourceId, {
        submissionId: randomUUID(),
        picks,
        ...cash,
        applied: "3.00",
        tip: "0.00",
        partyId: await partyOf(sourceId),
        expectedPartyRevision: await partyRevisionOf(venue, sourceId),
        expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, sourceId))],
      });

      expect(paid).toMatchObject({
        status: 409,
        json: { code: "order.payment_in_flight", params: { workingOrderId: sourceId } },
      });
      expect(previewed).toEqual(paid);
    } finally {
      release();
      await answer;
    }
  });

  it("an open correction on an advance of a source the move leaves owing does not stop the card", async () => {
    const sourceId = await coffeeAndTorte();
    await openCorrectionOf(await advanceOn(sourceId));

    const paid = await sendItemsPayment(sourceId, {
      ...(await torteByReaderBody(venue, sourceId)),
      picks: [{ lineId: await lineIdOf(venue, sourceId, 1) }],
      applied: "3.00",
    });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(paid.json.payment).toMatchObject({ outcome: "received" });
    expect(await lineTotals(sourceId)).toEqual(["18.00"]);
    expect(await statusOf(venue, sourceId)).toBe("open");
  });

  it("a correction opened on the source's advance while the card is collected makes the source's invoice wait, and closing it issues it once", async () => {
    const sourceId = await coffeeAndTorte();
    const advanceId = await advanceOn(sourceId);
    const { answer, release, newBill } = await heldTortePayment(sourceId);
    const correctionId = await openCorrectionOf(advanceId);
    release();

    const paid = await answer;

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(paid.json.payment).toMatchObject({
      outcome: "received",
      payment: { state: "received" },
    });
    expect(await invoiceCount(newBill)).toBe(1);
    expect(await invoiceCount(sourceId)).toBe(0);
    expect(await statusOf(venue, sourceId)).toBe("open");

    await closeCorrection(correctionId);

    expect(await invoiceCount(sourceId)).toBe(1);
    expect(await statusOf(venue, sourceId)).toBe("settled");
  });

  it("waits for the advance correction to close before sending the reader give-back", async () => {
    const sourceId = await coffeeAndTorte();
    const advanceId = await advanceOn(sourceId);
    const path = `/api/working-orders/${sourceId}/payments`;
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      path,
      await observedPaymentBody(venue.db, path, {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "5.00",
        method: "card",
        entry: "reader",
        applied: "5.00",
        tip: "0.00",
      }),
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const paymentId = (paid.json.payment as { id: string }).id;
    const moved = await payTorteByReader(sourceId);
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    expect((await balance(sourceId)).json).toMatchObject({ overpaid: "5.00" });
    const correctionId = await openCorrectionOf(advanceId);
    const refundPath = `${path}/${paymentId}/refunds`;
    const request = {
      submissionId: randomUUID(),
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Paid more than the bill",
    };

    const held = await send(venue.app, venue.cookie, "POST", refundPath, request);
    expect(held.status).toBe(409);
    expect(held.json).toMatchObject({ code: "advance.correction_open" });
    expect(venue.card.refundCalls).toHaveLength(0);
    expect(await invoiceCount(sourceId)).toBe(0);
    await closeCorrection(correctionId);
    const given = await send(venue.app, venue.cookie, "POST", refundPath, request);

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(given.json).toMatchObject({ refund: { state: "completed", appliedAmount: "5.00" } });
    expect(await invoiceCount(sourceId)).toBe(0);
    expect((await pressClose(venue, venue.cookie, sourceId)).status).toBe(200);
    expect(await invoiceCount(sourceId)).toBe(1);
    const again = await send(venue.app, venue.cookie, "POST", refundPath, request);
    expect(again.json).toMatchObject({ refund: { state: "completed" } });
    expect(await invoiceCount(sourceId)).toBe(1);
    expect(
      venue.card.refundCalls.filter(
        (call) => call.refundId === (given.json.refund as { id: string }).id,
      ),
    ).toHaveLength(1);
  });

  it("closing a correction of the source's advance leaves the source open while a colleague's order is unsent on it, and discarding the order issues it once", async () => {
    const sourceId = await coffeeAndTorte();
    const advanceId = await advanceOn(sourceId);
    const { answer, release } = await heldTortePayment(sourceId);
    const draft = await colleagueDraft(sourceId);
    const correctionId = await openCorrectionOf(advanceId);
    release();
    expect((await answer).json.payment).toMatchObject({ outcome: "received" });
    await expect(discardColleagueDraft(sourceId, draft)).rejects.toMatchObject({
      code: "advance.correction_open",
    });

    await closeCorrection(correctionId);

    expect(await statusOf(venue, sourceId)).toBe("open");
    expect(await invoiceCount(sourceId)).toBe(0);
    await discardColleagueDraft(sourceId, draft);
    expect(await invoiceCount(sourceId)).toBe(1);
    expect(await statusOf(venue, sourceId)).toBe("settled");
  });

  it("closing a correction of the source's advance leaves a colleague's unsent order on the source able to be sent", async () => {
    const sourceId = await coffeeAndTorte();
    const advanceId = await advanceOn(sourceId);
    const { answer, release } = await heldTortePayment(sourceId);
    const draft = await colleagueDraft(sourceId);
    const correctionId = await openCorrectionOf(advanceId);
    release();
    expect((await answer).json.payment).toMatchObject({ outcome: "received" });

    await closeCorrection(correctionId);

    const sent = await sendColleagueDraft(sourceId, draft);
    expect(sent.draft).toBeNull();
    expect(await invoiceCount(sourceId)).toBe(0);
    await contribute(sourceId, "3.00");
    expect(await invoiceCount(sourceId)).toBe(1);
    expect(await statusOf(venue, sourceId)).toBe("settled");
  });

  it("a captured card for part of a weighed line charges the part and leaves the source the rest", async () => {
    const sourceId = await coffeeAndHam();

    const paid = await someHamByReader(sourceId);

    expect(paid.json.payment).toMatchObject({ outcome: "received", invoice: { total: "0.40" } });
    expect(await lineTotals(sourceId)).toEqual(["3.00", "0.61"]);
    expect((await balance(sourceId)).json).toMatchObject({ total: "3.61", outstanding: "3.61" });
  });

  it("a declined card for part of a weighed line leaves the source costing what it did", async () => {
    const sourceId = await coffeeAndHam();
    venue.card.failNextCollect();

    const paid = await someHamByReader(sourceId);

    expect(paid.json.payment).toMatchObject({ outcome: "declined" });
    expect(await lineTotals(sourceId)).toEqual(["3.00", "0.61", "0.40"]);
    expect((await balance(sourceId)).json).toMatchObject({ total: "4.01", outstanding: "4.01" });
  });

  it("part of a weighed line whose part and rest would cost more than it is refused", async () => {
    const sourceId = await coffeeAndHam();
    const body = await torteByReaderBody(venue, sourceId);
    const calls = venue.card.collectCalls.length;

    const paid = await sendItemsPayment(sourceId, {
      ...body,
      picks: [{ lineId: await lineIdOf(venue, sourceId, 2), quantity: "0.025" }],
      applied: "0.51",
    });

    expect(paid.status).toBe(400);
    expect(paid.json).toMatchObject({ code: "tab.transfer_quantity_invalid" });
    expect(venue.card.collectCalls.length).toBe(calls);
    expect((await balance(sourceId)).json).toMatchObject({ total: "4.01" });
  });

  it("a declined card is logged as a failed collection", async () => {
    const log = vi.fn<Logger>();
    const sourceId = await coffeeAndTorte();
    venue.card.failNextCollect();

    await sendItemsPayment(
      sourceId,
      await torteByReaderBody(venue, sourceId),
      venue.appWith({ log }),
    );

    expect(log).toHaveBeenCalledWith(
      "warn",
      "payment.collection_failed",
      expect.objectContaining({ orderId: sourceId, outcome: "declined" }),
    );
  });

  it("while the card is awaited the items are on the new bill", async () => {
    const sourceId = await coffeeAndTorte();
    const { answer, release, newBill } = await heldTortePayment(sourceId);

    const during = await balance(sourceId);
    const [numbered] = await inTx(venue, (tx) =>
      tx
        .select({ billNumber: workingOrders.billNumber })
        .from(workingOrders)
        .where(eq(workingOrders.id, newBill)),
    );
    const write = inTx(venue, (tx) =>
      addTabRound(tx, venue.cfg, newBill, [{ menuItemId: coffee, quantity: "1" }]),
    );
    await expect(write).rejects.toMatchObject({ code: "order.payment_in_flight" });
    release();
    await answer;

    expect(during.json).toMatchObject({
      total: "3.00",
      beingPaidOn: { billId: newBill, billNumber: numbered!.billNumber },
    });
    expect((await balance(sourceId)).json).not.toHaveProperty("beingPaidOn");
  });

  it("a stuck card settled later as failed puts the items back", async () => {
    const sourceId = await coffeeAndTorte();
    const { newBill, paymentId } = await stuckThenFailed(sourceId);

    await settle();

    expect((await paymentRows(venue, newBill)).find((row) => row.id === paymentId)).toMatchObject({
      state: "failed",
    });
    expect(await lineTotals(sourceId)).toEqual(["3.00", "18.00"]);
    expect(await statusOf(venue, newBill)).toBe("abandoned");
    expect(await invoiceCount(newBill)).toBe(0);
  });

  it.each([
    [
      "printed",
      async (sourceId: string) => {
        const printed = await printBill(sourceId);
        expect(printed.status).toBe(200);
        return "placed";
      },
    ],
    [
      "paid",
      async (sourceId: string) => {
        expect((await cashPayment(venue, venue.cookie, sourceId, "3.00")).status).toBe(200);
        return "settled";
      },
    ],
  ])(
    "a source %s while the card is awaited keeps the items on their own bill",
    async (_, close) => {
      const sourceId = await coffeeAndTorte();
      const { answer, release, newBill } = await heldTortePayment(sourceId);
      venue.card.failNextCollect();
      const closed = await close(sourceId);
      release();
      const paid = await answer;

      expect(paid.json.payment).toMatchObject({ outcome: "declined" });
      expect(await statusOf(venue, sourceId)).toBe(closed);
      expect(await lineTotals(sourceId)).toEqual(["3.00"]);
      expect(await paymentRows(venue, newBill)).toMatchObject([{ state: "failed" }]);
      expect(await statusOf(venue, newBill)).toBe("open");
      expect(await lineTotals(newBill)).toEqual(["18.00"]);
    },
  );

  it("the same request sent again after an accepted card answers the same bill, charged once", async () => {
    const sourceId = await coffeeAndTorte();
    const body = await torteByReaderBody(venue, sourceId);
    const calls = venue.card.collectCalls.length;

    const first = await sendItemsPayment(sourceId, body);
    const again = await sendItemsPayment(sourceId, body);

    expect(first.json.payment).toMatchObject({ outcome: "received" });
    expect(again.status).toBe(200);
    expect(again.json.billId).toBe(first.json.billId);
    expect(again.json.payment).toMatchObject({ outcome: "received", invoice: { total: "18.00" } });
    expect(venue.card.collectCalls.length).toBe(calls + 1);
    expect(await invoiceCount(first.json.billId as string)).toBe(1);
    expect(await lineTotals(sourceId)).toEqual(["3.00"]);
  });

  it("the same request sent again after a declined card answers the same bill, charged once", async () => {
    const sourceId = await coffeeAndTorte();
    const body = await torteByReaderBody(venue, sourceId);
    const calls = venue.card.collectCalls.length;
    venue.card.failNextCollect();

    const first = await sendItemsPayment(sourceId, body);
    const again = await sendItemsPayment(sourceId, body);

    expect(first.json.payment).toMatchObject({ outcome: "declined" });
    expect(again.status).toBe(200);
    expect(again.json.billId).toBe(first.json.billId);
    expect(again.json.payment).toMatchObject({
      outcome: "declined",
      payment: { state: "failed" },
    });
    expect(venue.card.collectCalls.length).toBe(calls + 1);
    expect(await lineTotals(sourceId)).toEqual(["3.00", "18.00"]);
    const named = await inTx(venue, (tx) =>
      tx
        .select({ id: workingOrders.id })
        .from(workingOrders)
        .where(eq(workingOrders.itemsPaidFrom, sourceId)),
    );
    expect(named).toHaveLength(1);
  });

  it("a refused put-back still fails the payment", async () => {
    const sourceId = await coffeeAndTorte();
    const { newBill, paymentId } = await stuckThenFailed(sourceId);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let warned: unknown[][] = [];
    await settle({ ...venue.cfg, simplifiedInvoiceLimit: decimal("20.00") }).finally(() => {
      warned = [...warn.mock.calls];
      warn.mockRestore();
    });

    expect(warned).toContainEqual([
      "payment.items_put_back_refused",
      {
        billPaymentId: paymentId,
        workingOrderId: newBill,
        itemsPaidFrom: sourceId,
        code: "sale.total_exceeds_simplified_limit",
      },
    ]);

    expect((await paymentRows(venue, newBill)).find((row) => row.id === paymentId)).toMatchObject({
      state: "failed",
    });
    expect(await statusOf(venue, newBill)).toBe("open");
    expect(await lineTotals(newBill)).toEqual(["18.00"]);
    expect(await lineTotals(sourceId)).toEqual(["3.00"]);
  });

  it("a refused put-back issues a source its own payments already cover", async () => {
    const sourceId = await coffeeAndTorte();
    await contribute(sourceId, "3.00");
    const { newBill } = await stuckThenFailed(sourceId);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await settle({ ...venue.cfg, simplifiedInvoiceLimit: decimal("20.00") }).finally(() =>
      warn.mockRestore(),
    );

    expect(await lineTotals(newBill)).toEqual(["18.00"]);
    expect(await statusOf(venue, sourceId)).toBe("settled");
    expect(await invoiceCount(sourceId)).toBe(1);
    expect(await invoiceCount(newBill)).toBe(0);
  });

  it("a refused put-back leaves a copied source unissued, as no money moved", async () => {
    const sourceId = await coffeeAndTorte();
    await contribute(sourceId, "3.00");
    const { newBill } = await stuckThenFailed(sourceId);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ beforeRestore: true })
        .where(inArray(workingOrders.id, [sourceId, newBill])),
    );

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await settle({ ...venue.cfg, simplifiedInvoiceLimit: decimal("20.00") }).finally(() =>
      warn.mockRestore(),
    );

    expect(await paymentRows(venue, newBill)).toMatchObject([{ state: "failed" }]);
    expect(await lineTotals(newBill)).toEqual(["18.00"]);
    expect(await invoiceCount(sourceId)).toBe(0);
    expect(await statusOf(venue, sourceId)).toBe("open");
  });

  it("a later payment on the items' own bill that fails moves nothing back", async () => {
    const sourceId = await coffeeAndTorte();
    const { newBill } = await stuckThenFailed(sourceId);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await settle({ ...venue.cfg, simplifiedInvoiceLimit: decimal("20.00") }).finally(() =>
      warn.mockRestore(),
    );
    expect(await lineTotals(newBill)).toEqual(["18.00"]);
    await inTx(venue, (tx) =>
      addTabRound(tx, venue.cfg, newBill, [{ menuItemId: coffee, quantity: "1" }]),
    );
    const path = `/api/working-orders/${newBill}/payments`;
    venue.card.failNextCollect();

    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      path,
      await observedPaymentBody(venue.db, path, {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "card",
        entry: "reader",
        applied: "21.00",
        tip: "0.00",
      }),
    );

    expect(paid.json).toMatchObject({ outcome: "declined" });
    expect(await statusOf(venue, newBill)).toBe("open");
    expect(await lineTotals(newBill)).toEqual(["18.00", "3.00"]);
    expect(await lineTotals(sourceId)).toEqual(["3.00"]);
  });

  it("a full disk during the put-back escapes, never absorbed as a refusal", async () => {
    const sourceId = await coffeeAndTorte();
    const { newBill, paymentId } = await stuckThenFailed(sourceId);

    const failing = inTx(venue, (tx) => {
      let inSavepoint = false;
      const full = new Proxy(tx, {
        get(target, prop) {
          if (prop === "transaction")
            return (...args: Parameters<Transaction["transaction"]>) => {
              inSavepoint = true;
              return target.transaction(...args);
            };
          if (prop === "update" && inSavepoint)
            return () => {
              throw new AppError("storage.disk_full", {});
            };
          const value: unknown = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      return failBillPayment(
        full,
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
        },
        venue.cfg,
        paymentId,
        venue.clock.now().instant,
      );
    });

    await expect(failing).rejects.toMatchObject({ code: "storage.disk_full" });
    expect((await paymentRows(venue, newBill)).find((row) => row.id === paymentId)).toMatchObject({
      state: "pending",
    });
    expect(await lineTotals(newBill)).toEqual(["18.00"]);
  });

  it("a card taken after a later payment was written on the items' bill still issues the source", async () => {
    const sourceId = await coffeeAndTorte();
    await contribute(sourceId, "3.00");
    const { answer, release, newBill } = await heldTortePayment(sourceId);
    await laterPayment(newBill, "failed");
    release();

    const paid = await answer;

    expect(paid.json.payment).toMatchObject({ outcome: "received" });
    expect(await invoiceCount(sourceId)).toBe(1);
    expect(await statusOf(venue, sourceId)).toBe("settled");
  });

  it("a declined card with other money on the items' bill keeps the items there and issues the source", async () => {
    const sourceId = await coffeeAndTorte();
    await contribute(sourceId, "3.00");
    const { answer, release, newBill } = await heldTortePayment(sourceId);
    await laterPayment(newBill, "received");
    venue.card.failNextCollect();
    release();

    const paid = await answer;

    expect(paid.json.payment).toMatchObject({ outcome: "declined" });
    expect(await lineTotals(newBill)).toEqual(["18.00"]);
    expect(await statusOf(venue, newBill)).toBe("open");
    expect(await lineTotals(sourceId)).toEqual(["3.00"]);
    expect(await invoiceCount(sourceId)).toBe(1);
    expect(await statusOf(venue, sourceId)).toBe("settled");
  });

  it("a card taken while a colleague's order is unsent on the table's bill leaves that bill open, and discarding the order issues it once", async () => {
    const sourceId = await coffeeAndTorte();
    await contribute(sourceId, "3.00");
    const { answer, release } = await heldTortePayment(sourceId);
    const draft = await colleagueDraft(sourceId);
    release();

    const paid = await answer;

    expect(paid.json.payment).toMatchObject({ outcome: "received" });
    expect(await statusOf(venue, sourceId)).toBe("open");
    expect(await invoiceCount(sourceId)).toBe(0);
    const discarded = await discardColleagueDraft(sourceId, draft);
    expect(discarded.invoice).toMatchObject({ total: "3.00" });
    expect(await invoiceCount(sourceId)).toBe(1);
    expect(await statusOf(venue, sourceId)).toBe("settled");
  });

  it("a card taken while a colleague's order is unsent on the table's bill leaves that order able to be sent", async () => {
    const sourceId = await coffeeAndTorte();
    await contribute(sourceId, "3.00");
    const { answer, release } = await heldTortePayment(sourceId);
    const draft = await colleagueDraft(sourceId);
    release();
    expect((await answer).json.payment).toMatchObject({ outcome: "received" });

    const sent = await sendColleagueDraft(sourceId, draft);
    expect(sent.draft).toBeNull();
    expect(await lineTotals(sourceId)).toEqual(["3.00", "3.00"]);
    expect(await invoiceCount(sourceId)).toBe(0);
    await contribute(sourceId, "3.00");
    expect(await invoiceCount(sourceId)).toBe(1);
    expect(await statusOf(venue, sourceId)).toBe("settled");
  });

  it("a declined card that leaves the items on their own bill leaves the table's bill open while a colleague's order is unsent on it", async () => {
    const sourceId = await coffeeAndTorte();
    await contribute(sourceId, "3.00");
    const { answer, release, newBill } = await heldTortePayment(sourceId);
    const draft = await colleagueDraft(sourceId);
    await laterPayment(newBill, "received");
    venue.card.failNextCollect();
    release();

    const paid = await answer;

    expect(paid.json.payment).toMatchObject({ outcome: "declined" });
    expect(await lineTotals(newBill)).toEqual(["18.00"]);
    expect(await statusOf(venue, sourceId)).toBe("open");
    expect(await invoiceCount(sourceId)).toBe(0);
    await discardColleagueDraft(sourceId, draft);
    expect(await invoiceCount(sourceId)).toBe(1);
    expect(await statusOf(venue, sourceId)).toBe("settled");
  });

  it("a full disk noted before the card is asked issues a source its own payments cover, once", async () => {
    const sourceId = await coffeeAndTorte();
    await contribute(sourceId, "3.00");
    const body = (await torteByReaderBody(venue, sourceId)) as PayForItemsRequest;
    const [session] = await inTx(venue, (tx) =>
      tx
        .select({ id: tillSessions.id })
        .from(tillSessions)
        .where(
          and(
            eq(tillSessions.deviceId, venue.deviceId),
            eq(tillSessions.personId, venue.operatorId),
            isNull(tillSessions.endedAt),
          ),
        ),
    );
    // Noted once the payment is written, as a refusal elsewhere would note it before `collect`.
    let full = false;
    const disk: DiskFullState = {
      noteRefused: () => {},
      noted: () => full,
      full: () => Promise.resolve(full),
      since: () => null,
    };
    const calls = venue.card.collectCalls.length;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    // Putting the Torte back would take the table's bill past 20.00, so it stays where it is.
    const paid = payForItems(
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        provider: venue.card,
        disk,
        attendance: () => {
          full = true;
          return Promise.resolve();
        },
      },
      {
        ...venue.cfg,
        origin: { ...venue.cfg.origin, deviceId: brandDeviceId(venue.deviceId) },
        simplifiedInvoiceLimit: decimal("20.00"),
      },
      sourceId,
      body,
      { personId: venue.operatorId, sessionId: session!.id },
      null,
    ).finally(() => warn.mockRestore());

    await expect(paid).rejects.toMatchObject({ code: "storage.disk_full" });
    expect(venue.card.collectCalls.length).toBe(calls);
    const newBill = await billNaming(sourceId);
    expect(await paymentRows(venue, newBill)).toMatchObject([{ state: "failed" }]);
    expect(await lineTotals(newBill)).toEqual(["18.00"]);
    expect(await invoiceCount(sourceId)).toBe(1);
    expect(await statusOf(venue, sourceId)).toBe("settled");
  });

  it("charges the reader the request names when it names one", async () => {
    const sourceId = await coffeeAndTorte();
    const [other] = venue.db.all<{ id: string }>(
      sql`select id from card_readers where provider_ref = 'reader-2'`,
    );
    // The paying till holds the reader it names; the second till gets it back afterwards.
    const holdOther = (deviceId: string) =>
      venue.db.run(
        sql`update card_readers set held_by_device_id = ${deviceId} where id = ${other!.id}`,
      );
    holdOther(venue.deviceId);
    try {
      const paid = await sendItemsPayment(sourceId, {
        ...(await torteByReaderBody(venue, sourceId)),
        readerId: other!.id,
      });

      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(venue.card.collectCalls.at(-1)).toMatchObject({ readerRef: "reader-2" });
    } finally {
      holdOther(venue.device2Id);
    }
  });

  it.each([
    ["captured", "received", ["3.00"]],
    ["declined", "declined", ["3.00", "18.00"]],
  ] as const)(
    "answers a practice %s card as the simulator was told",
    async (simulationOutcome, outcome, left) => {
      const sourceId = await coffeeAndTorte();
      const app = new Hono();
      mountTillApi(
        app,
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
          cfg: venue.cfg,
          secureCookies: false,
          venueLocale: "es-ES",
          cardProvider: new SimulatorPaymentProvider(venue.db),
        },
        () => {},
      );

      const paid = await sendItemsPayment(
        sourceId,
        { ...(await torteByReaderBody(venue, sourceId)), simulationOutcome },
        app,
      );

      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(paid.json.payment).toMatchObject({ outcome });
      expect(await lineTotals(sourceId)).toEqual(left);
    },
  );

  it("refuses a practice outcome outside practice mode", async () => {
    const sourceId = await coffeeAndTorte();
    const calls = venue.card.collectCalls.length;

    const paid = await sendItemsPayment(sourceId, {
      ...(await torteByReaderBody(venue, sourceId)),
      simulationOutcome: "captured",
    });

    expect(paid.status).toBe(400);
    expect(paid.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "simulationOutcome" },
    });
    expect(venue.card.collectCalls.length).toBe(calls);
    expect(await lineTotals(sourceId)).toEqual(["3.00", "18.00"]);
  });

  it.each([
    [
      "a reader named on a hand-keyed card",
      { entry: undefined, readerId: randomUUID() },
      "readerId",
    ],
    [
      "a practice outcome on a hand-keyed card",
      { entry: undefined, simulationOutcome: "captured" },
      "simulationOutcome",
    ],
    ["a reader id that is not an id", { readerId: "nope" }, "readerId"],
    ["an unknown practice outcome", { simulationOutcome: "maybe" }, "simulationOutcome"],
  ] as const)("refuses %s, naming the field", async (_name, change, field) => {
    const sourceId = await coffeeAndTorte();

    const paid = await sendItemsPayment(sourceId, {
      ...(await torteByReaderBody(venue, sourceId)),
      ...change,
    });

    expect(paid.status).toBe(400);
    expect(paid.json).toMatchObject({ code: "management.request_invalid", params: { field } });
    expect(await lineTotals(sourceId)).toEqual(["3.00", "18.00"]);
  });
});
