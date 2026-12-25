import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  billAdvances,
  billPayments,
  devices,
  drawerEntries,
  parties,
  readVenueClock,
  refunds,
  saleLines,
  sales,
  taxpayer,
  tenders,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { createCategory, createProduct } from "@waitron/menu";
import { receiptLabelsFor } from "@waitron/country-packs";
import { adjustments, createAdjustmentReason, listAdjustmentReasons } from "@waitron/adjustments";
import { addDecimal, decimal, saleId as brandSaleId, type Dining } from "@waitron/shared";
import {
  filedInvoicesOf,
  type FiledInvoice,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { readBillAdvances } from "./bill-advances.js";
import { readBillEditState } from "./bill-editing.js";
import type { BillPaymentRequest } from "./bill-payment-types.js";
import { closeOfDayConfig, issueBillAtClose } from "./close-of-day.js";
import { readDeferredCloseOffer } from "./deferred-close.js";
import { endMeal } from "./meal-end.js";
import { readOrderDetail } from "./orders-detail.js";
import { outstandingBills } from "./overpaid-bills.js";
import { owesOriginal } from "./owed-receipts.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import { readOrderRevision } from "./working-order-context.js";
import { priceForIssuance } from "./working-order-invoice.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { createTable } from "./testing/live-table.js";
import {
  openedCorrection,
  previewCorrection,
  previewedSplit,
} from "./testing/invoice-correction.js";
import { fireAll, openPartyTab } from "./testing/serve-line.js";
import { offerProducts } from "./testing/zone-offers.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import {
  deferredCloseKit,
  RECIPIENT,
  refusal,
  type DeferredCloseKit,
} from "./testing/deferred-close-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import {
  inTx,
  paymentRows,
  provisionBillVenue,
  send,
  type Answer,
  type BillVenue,
} from "./testing/bill-venue.js";
import { expectClosedByButton } from "./testing/exactly-paid-fixture.js";
import "./errors.js";

// The rest's invoice of a bill on which an advance was taken, on every path that issues it,
// against a venue that files real Veri*Factu records. Each case's bill is at a table of its own.
let venue: BillVenue;
let kit: DeferredCloseKit;
let offerFor: (name: string) => string;

/** Dishes taken away at 10% and 21%, each priced so one line is one of the plan's worked
 * examples. */
const DISHES: {
  name: string;
  price: string;
  takeawayVatRate: string;
}[] = [
  { name: "Tasting menu", price: "120.00", takeawayVatRate: "10.00" },
  { name: "Bread roll", price: "1.05", takeawayVatRate: "10.00" },
  { name: "Salad bowl", price: "20.00", takeawayVatRate: "10.00" },
  { name: "Seafood platter", price: "30.05", takeawayVatRate: "10.00" },
  { name: "Wine case", price: "80.00", takeawayVatRate: "21.00" },
  { name: "Cava bottle", price: "30.00", takeawayVatRate: "21.00" },
  { name: "Reserva bottle", price: "50.00", takeawayVatRate: "21.00" },
];

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
    );
    const ids = new Map<string, string>();
    const offers = await inTx(venue, async (tx) => {
      const category = await createCategory(tx, { name: "Advance dishes" });
      for (const dish of DISHES) {
        const product = await createProduct(tx, {
          categoryId: category.id,
          name: dish.name,
          customerName: { es: `${dish.name} (customer)` },
          kitchenName: dish.name.toUpperCase(),
          pricingUnit: "each",
          unitPrice: dish.price,
          takeawayVatRate: dish.takeawayVatRate,
        });
        ids.set(dish.name, product.id);
      }
      return offerProducts(tx, { zone: { zoneId: venue.zoneId }, orderStart: "table" });
    });
    offerFor = (name) => offers.offerFor(ids.get(name)!);
    kit = deferredCloseKit(venue, venue.zoneId);
  },
});

/** A party at a fresh table whose bill carries one line per named dish, in order, its dishes sent. */
function seated(...names: string[]): Promise<{ billId: string; partyId: string }> {
  return seatedFor("eat_in", names);
}

/** {@link seated}, the bill taken away: each dish files at its product's takeaway rate. */
function seatedTakeaway(...names: string[]): Promise<{ billId: string; partyId: string }> {
  return seatedFor("takeaway", names);
}

async function seatedFor(
  dining: Dining,
  names: string[],
): Promise<{ billId: string; partyId: string }> {
  return withTransaction(venue.db, async (tx) => {
    const table = await createTable(tx, {
      label: `A-${randomUUID().slice(0, 8)}`,
      zoneId: venue.zoneId,
    });
    const { tabId, partyId } = await openPartyTab(tx, venue.cfg, {
      tableId: table.id,
      lines: names.map((name) => ({ menuItemId: offerFor(name), quantity: "1" })),
    });
    if (dining !== "eat_in") {
      await tx.update(workingOrders).set({ dining }).where(eq(workingOrders.id, tabId));
    }
    await fireAll(tx, venue.cfg, tabId);
    return { billId: tabId, partyId };
  });
}

function cashBody(amount: string, extra: Record<string, unknown> = {}): BillPaymentRequest {
  return {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "cash",
    tendered: amount,
    applied: amount,
    tip: "0.00",
    ...extra,
  } as BillPaymentRequest;
}

function cash(
  billId: string,
  amount: string,
  extra: Record<string, unknown> = {},
): Promise<Answer> {
  return send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
    cashBody(amount, extra),
  );
}

/** A cash advance of `amount` on the bill, its payer wanting their own receipt; its sale's id. */
async function advance(billId: string, amount: string): Promise<string> {
  const paid = await cash(billId, amount, { ownReceipt: true });
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const rows = await inTx(venue, (tx) =>
    tx.select().from(billAdvances).where(eq(billAdvances.workingOrderId, billId)),
  );
  return rows.at(-1)!.advanceSaleId;
}

async function restOf(billId: string) {
  const [sale] = await inTx(venue, (tx) =>
    tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return sale;
}

function deductionLinesOf(saleId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({
        deductsSaleId: saleLines.deductsSaleId,
        lineTotal: saleLines.lineTotal,
        lineGross: saleLines.lineGross,
        vatRate: saleLines.vatRate,
      })
      .from(saleLines)
      .where(and(eq(saleLines.saleId, saleId), eq(saleLines.advanceRole, "deduction")))
      .orderBy(saleLines.lineNo),
  );
}

function tendersOf(saleId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({
        method: tenders.method,
        amount: tenders.amount,
        billPaymentId: tenders.billPaymentId,
      })
      .from(tenders)
      .where(eq(tenders.saleId, saleId)),
  );
}

/** The sale's record as filed, with no errors from the local Veri*Factu validator. */
function filedRecord(saleId: string): FiledInvoice {
  const records = filedInvoicesOf(venue.db, saleId, new Date());
  expect(records).toHaveLength(1);
  expect(records[0]!.errors).toEqual([]);
  return records[0]!;
}

async function partyRevision(partyId: string): Promise<number> {
  const [row] = await inTx(venue, (tx) =>
    tx.select({ revision: parties.revision }).from(parties).where(eq(parties.id, partyId)),
  );
  return row!.revision;
}

/** Takes the bill's line `name` off it before its preparation starts, as the till's cancel does. */
async function removeDish(bill: { billId: string; partyId: string }, name: string) {
  const [line] = await inTx(venue, (tx) =>
    tx
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(
        and(eq(workingOrderLines.workingOrderId, bill.billId), eq(workingOrderLines.name, name)),
      ),
  );
  const ask = await inTx(venue, async (tx) => {
    const [order] = await tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, bill.billId));
    return {
      expectedEdit: await readBillEditState(tx, bill.billId),
      expectedPartyRevision: (
        await tx.select().from(parties).where(eq(parties.id, bill.partyId))
      )[0]!.revision,
      expectedBillRevision: order!.revision,
      expectedContext: await readCancellationContext(tx, bill.partyId, line!.id),
      submissionId: randomUUID(),
    };
  });
  return send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/parties/${bill.partyId}/lines/${line!.id}/cancel-item`,
    { ...ask, quantity: "1", outcome: "remove_charge", closeConfirmed: true },
  );
}

/** Print the bill, as the till's end of meal does, without waiting for the dishes to be served. */
async function printTheBill(bill: { billId: string; partyId: string }, cfg = venue.cfg) {
  const expectedEdits = await inTx(venue, async (tx) => {
    const { billId, editorVersion, draftId, draftRevision } = await readBillEditState(
      tx,
      bill.billId,
    );
    return [{ billId, editorVersion, draftId, draftRevision }];
  });
  const expectedPartyRevision = await partyRevision(bill.partyId);
  return inTx(venue, (tx) =>
    endMeal(
      tx,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      cfg,
      bill.partyId,
      {
        billId: bill.billId,
        expectedPartyRevision,
        expectedEdits,
        submissionId: randomUUID(),
        printAnyway: true,
      },
      venue.operatorId,
      null,
    ),
  );
}

const english = receiptLabelsFor("en-GB");

describe("the rest's invoice takes the advances off", () => {
  it("returns each payer's own ticket even when the first payment is retried after settlement", async () => {
    const { billId } = await seated("Tasting menu");
    const submissionId = randomUUID();
    const first = await cash(billId, "30.00", { ownReceipt: true, submissionId });
    const secondSubmissionId = randomUUID();
    const second = await cash(billId, "20.00", {
      ownReceipt: true,
      submissionId: secondSubmissionId,
    });
    const last = await cash(billId, "70.00");
    const replay = await cash(billId, "30.00", { ownReceipt: true, submissionId });

    const rows = await paymentRows(venue, billId);
    const one = rows.find((row) => row.submissionId === submissionId);
    const two = rows.find((row) => row.submissionId === secondSubmissionId);
    const receipts = await inTx(venue, (tx) =>
      tx.select().from(billAdvances).where(eq(billAdvances.workingOrderId, billId)),
    );
    const firstId = receipts.find((row) => row.billPaymentId === one!.id)!.advanceSaleId;
    const secondId = receipts.find((row) => row.billPaymentId === two!.id)!.advanceSaleId;
    expect(secondId).not.toBe(firstId);
    expect(first.json.payment).toMatchObject({ saleId: firstId });
    expect(second.json.payment).toMatchObject({ saleId: secondId });
    expect(last.json.invoice).toBeDefined();
    expect(last.json.payment).not.toHaveProperty("saleId");
    expect(replay.json.payment).toMatchObject({ saleId: firstId });
  });

  it("example 1 by the last payment: the rest files 81.82 and 8.18, names A/12 on its deduction line, and lists only the €90", async () => {
    const bill = await seated("Tasting menu");
    const advanceId = await advance(bill.billId, "30.00");

    const paid = await cash(bill.billId, "90.00");

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(paid.json.invoice).toBeDefined();
    const rest = await restOf(bill.billId);
    expect(rest).toMatchObject({
      total: 9000,
      vatBreakdown: [{ rate: "10.00", base: "81.82", tax: "8.18" }],
    });
    expect(await deductionLinesOf(rest!.id)).toEqual([
      { deductsSaleId: advanceId, lineTotal: -2727, lineGross: -3000, vatRate: 1000 },
    ]);
    const [, last] = await paymentRows(venue, bill.billId);
    expect(await tendersOf(rest!.id)).toEqual([
      { method: "cash", amount: 9000, billPaymentId: last!.id },
    ]);
    const record = filedRecord(rest!.id);
    expect(record).toMatchObject({ total: "90.00", vatTotal: "8.18", kind: "F2" });
    expect(record.breakdown).toEqual([["10.00", "81.82", "8.18"]]);
    expect(await inTx(venue, (tx) => owesOriginal(tx, rest!.id))).toBe(true);
    const [line] = await inTx(venue, (tx) =>
      tx
        .select({ name: saleLines.name, descriptions: saleLines.descriptions })
        .from(saleLines)
        .where(and(eq(saleLines.saleId, rest!.id), eq(saleLines.advanceRole, "deduction"))),
    );
    expect(line).toEqual({
      name: english.paymentOnAccount,
      descriptions: { "es-ES": receiptLabelsFor("es-ES").paymentOnAccount },
    });
  });

  it("example 1 by Print the bill, then paid: the printed bill files the rest, and the €90 settles it", async () => {
    const bill = await seated("Tasting menu");
    const advanceId = await advance(bill.billId, "30.00");

    const printed = await printTheBill(bill);

    expect(printed).toMatchObject({ total: "90.00" });
    const rest = await restOf(bill.billId);
    expect(rest).toMatchObject({
      total: 9000,
      vatBreakdown: [{ rate: "10.00", base: "81.82", tax: "8.18" }],
    });
    expect(await deductionLinesOf(rest!.id)).toEqual([
      { deductsSaleId: advanceId, lineTotal: -2727, lineGross: -3000, vatRate: 1000 },
    ]);
    expect(filedRecord(rest!.id).breakdown).toEqual([["10.00", "81.82", "8.18"]]);

    const paid = await cash(bill.billId, "90.00");

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const [, last] = await paymentRows(venue, bill.billId);
    expect(await tendersOf(rest!.id)).toEqual([
      { method: "cash", amount: 9000, billPaymentId: last!.id },
    ]);
    const [order] = await inTx(venue, (tx) =>
      tx
        .select({ status: workingOrders.status })
        .from(workingOrders)
        .where(eq(workingOrders.id, bill.billId)),
    );
    expect(order!.status).toBe("settled");
  });

  it("example 1 by Print the bill: the rest's ticket owes the €90 and lists no payment, the advance's €30 being on its own ticket", async () => {
    const bill = await seated("Tasting menu");
    await advance(bill.billId, "30.00");

    const printed = await printTheBill(bill);
    const rest = await restOf(bill.billId);
    const ticket = await inTx(venue, (tx) =>
      readTransactionReceipt(venue.backend, tx, venue.cfg, rest!.id),
    );

    expect(printed).toMatchObject({ total: "90.00", owed: "90.00" });
    expect(ticket).toMatchObject({ total: "90.00", owed: "90.00" });
    expect(ticket).not.toHaveProperty("payments");
  });

  it("example 1 by Print the bill, then €20 of the advance back by Refund a payment: refused `advance.taken_off_final_invoice` with `reopenBill`; the bill still owes €90 and the advance still counts €30 with nothing given back", async () => {
    const bill = await seated("Tasting menu");
    const advanceId = await advance(bill.billId, "30.00");
    await printTheBill(bill);
    const rest = await restOf(bill.billId);
    const payments = async () => {
      const read = await send(
        venue.app,
        venue.cookie,
        "GET",
        `/api/working-orders/${bill.billId}/payments`,
      );
      expect(read.status, JSON.stringify(read.json)).toBe(200);
      return read.json as { payments: Record<string, unknown>[] };
    };
    expect(await payments()).toMatchObject({ received: "30.00", outstanding: "90.00" });
    const [tender] = await inTx(venue, (tx) =>
      tx.select({ id: tenders.id }).from(tenders).where(eq(tenders.saleId, advanceId)),
    );

    const given = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/transactions/${advanceId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: tender!.id,
        appliedAmount: "20.00",
        tipAmount: "0.00",
        reason: "Paid too much",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );

    expect(given.status, JSON.stringify(given.json)).toBe(409);
    expect(given.json).toEqual({
      code: "advance.taken_off_final_invoice",
      params: {
        saleId: advanceId,
        finalSaleId: rest!.id,
        invoiceNumber: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(rest!.id))),
        finalMoneyLeft: "0.00",
        reopenBill: true,
      },
    });
    const after = await payments();
    expect(after).toMatchObject({ received: "30.00", outstanding: "90.00" });
    expect(after.payments[0]).toMatchObject({ left: "30.00", givenBack: "0.00" });
    expect(
      await inTx(venue, (tx) => tx.select().from(refunds).where(eq(refunds.saleId, advanceId))),
    ).toEqual([]);
  });

  it("example 1 by Print the bill, €50 paid on it: Refund a payment of the advance is refused `advance.taken_off_final_invoice` with `reopenBill`, and once it is fully paid, refused as on any paid receipt", async () => {
    const bill = await seated("Tasting menu");
    const advanceId = await advance(bill.billId, "30.00");
    await printTheBill(bill);
    expect((await cash(bill.billId, "50.00")).status).toBe(200);
    const rest = await restOf(bill.billId);
    const [tender] = await inTx(venue, (tx) =>
      tx.select({ id: tenders.id }).from(tenders).where(eq(tenders.saleId, advanceId)),
    );
    const refundAdvance = () =>
      send(venue.app, venue.cookie, "POST", `/api/transactions/${advanceId}/refunds`, {
        submissionId: randomUUID(),
        tenderId: tender!.id,
        appliedAmount: "30.00",
        tipAmount: "0.00",
        reason: "Paid too much",
        override: { personId: venue.adminId, pin: "1234" },
      });
    const params = {
      saleId: advanceId,
      finalSaleId: rest!.id,
      invoiceNumber: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(rest!.id))),
    };

    const unpaid = await refundAdvance();
    const correction = await previewCorrection(venue, rest!.id, { gross: "30.00" });

    expect(unpaid.status, JSON.stringify(unpaid.json)).toBe(409);
    expect(unpaid.json).toEqual({
      code: "advance.taken_off_final_invoice",
      params: { ...params, finalMoneyLeft: "50.00", reopenBill: true },
    });
    expect(correction.json).toEqual({
      code: "invoice_correction.not_settled",
      params: { saleId: rest!.id },
    });
    expect((await cash(bill.billId, "40.00")).status).toBe(200);
    const paid = await refundAdvance();
    expect(paid.status, JSON.stringify(paid.json)).toBe(409);
    expect(paid.json).toEqual({
      code: "advance.taken_off_final_invoice",
      params: { ...params, finalMoneyLeft: "90.00" },
    });
    expect(
      await inTx(venue, (tx) => tx.select().from(refunds).where(eq(refunds.saleId, advanceId))),
    ).toEqual([]);
  });

  it("the €30 advance back in cash by Correct invoice on it before the table's bill is printed: the drawer records the €30 leaving it", async () => {
    const bill = await seated("Tasting menu");
    const advanceId = await advance(bill.billId, "30.00");
    const override = { personId: venue.adminId, pin: "1234" };
    const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    const correctAdvance = await openedCorrection(
      venue,
      advanceId,
      {
        submissionId: randomUUID(),
        gross: "30.00",
        reasonId: reason!.id,
        note: "Paid too much",
        expectedSplit: await previewedSplit(venue, advanceId, { gross: "30.00" }),
        override,
      },
      venue.cookie,
    );

    expect(
      await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/invoice-corrections/${correctAdvance}/cash`,
        {
          submissionId: randomUUID(),
          amount: "30.00",
          override,
        },
      ),
    ).toMatchObject({ status: 200, json: { correction: { state: "filed" } } });

    const [refund] = await inTx(venue, (tx) =>
      tx.select().from(refunds).where(eq(refunds.saleId, advanceId)),
    );
    expect(refund).toMatchObject({ method: "cash", state: "completed", appliedAmount: 3000 });
    const [device] = await inTx(venue, (tx) =>
      tx.select().from(devices).where(eq(devices.id, venue.deviceId)),
    );
    expect(
      await inTx(venue, (tx) =>
        tx.select().from(drawerEntries).where(eq(drawerEntries.refundId, refund!.id)),
      ),
    ).toMatchObject([
      {
        kind: "cash_refund",
        amount: -3000,
        printerId: device!.cashDrawerPrinterId,
        deviceId: venue.deviceId,
      },
    ]);
  });

  it("a €10 advance and a plain €5, then Print the bill: the ticket takes the advance off, lists the €5 and owes €105", async () => {
    const bill = await seated("Tasting menu");
    const advanceId = await advance(bill.billId, "10.00");
    const plain = await cash(bill.billId, "5.00");
    expect(plain.status, JSON.stringify(plain.json)).toBe(200);

    await printTheBill(bill);
    const rest = await restOf(bill.billId);
    const ticket = await inTx(venue, (tx) =>
      readTransactionReceipt(venue.backend, tx, venue.cfg, rest!.id),
    );

    expect(await deductionLinesOf(rest!.id)).toEqual([
      expect.objectContaining({ deductsSaleId: advanceId, lineGross: -1000 }),
    ]);
    const detail = await inTx(venue, (tx) => readOrderDetail(tx, bill.billId, "all", false));
    expect(detail.row.stillOwed).toBe("105.00");
    expect(ticket).toMatchObject({ total: "110.00", owed: "105.00" });
    expect(ticket.payments).toEqual([expect.objectContaining({ method: "cash", amount: "5.00" })]);
  });

  it("example 8 by the last payment: seven €1.05 dishes less a €3.00 advance file 3.92 and 0.43, and the two records' bases add up to the meal's 6.65", async () => {
    const bill = await seated(...Array<string>(7).fill("Bread roll"));
    const advanceId = await advance(bill.billId, "3.00");

    const paid = await cash(bill.billId, "4.35");

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const rest = await restOf(bill.billId);
    expect(rest).toMatchObject({
      total: 435,
      vatBreakdown: [{ rate: "10.00", base: "3.92", tax: "0.43" }],
    });
    expect(await deductionLinesOf(rest!.id)).toEqual([
      { deductsSaleId: advanceId, lineTotal: -273, lineGross: -300, vatRate: 1000 },
    ]);
    const restRecord = filedRecord(rest!.id);
    expect(restRecord).toMatchObject({ total: "4.35", vatTotal: "0.43" });
    const advanceRecord = filedRecord(advanceId);
    expect(advanceRecord.breakdown).toEqual([["10.00", "2.73", "0.27"]]);
    const bases = [restRecord, advanceRecord].map((record) => decimal(record.breakdown[0]![1]));
    expect(addDecimal(bases[0]!, bases[1]!)).toBe("6.65");
  });

  it("example 4: a bill left without paying after an advance files the rest's €90, and €90 is owed", async () => {
    const bill = await seated("Tasting menu");
    await advance(bill.billId, "30.00");

    const departed = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${bill.partyId}/unpaid-departure`,
      {
        billId: bill.billId,
        expectedPartyRevision: await partyRevision(bill.partyId),
        reason: "Left without paying",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );

    expect(departed.status, JSON.stringify(departed.json)).toBe(200);
    const rest = await restOf(bill.billId);
    expect(rest).toMatchObject({
      total: 9000,
      vatBreakdown: [{ rate: "10.00", base: "81.82", tax: "8.18" }],
    });
    expect(filedRecord(rest!.id)).toMatchObject({ total: "90.00", vatTotal: "8.18" });
    expect(departed.json).toMatchObject({ departures: [{ amount: "90.00" }] });
    const [party] = await venue.db.select().from(parties).where(eq(parties.id, bill.partyId));
    expect(party?.quietSettledAt).toBeNull();
  });

  it("advances equal to the meal issue and print a €0.00 rest's invoice, at one rate", async () => {
    const bill = await seated("Tasting menu", "Salad bowl");
    const advanceId = await advance(bill.billId, "120.00");

    const removed = await removeDish(bill, "Salad bowl");

    const closed = await expectClosedByButton(venue, venue.cookie, bill.billId, removed);
    const rest = await restOf(bill.billId);
    expect(rest).toMatchObject({
      total: 0,
      vatBreakdown: [{ rate: "10.00", base: "0.00", tax: "0.00" }],
    });
    expect(await deductionLinesOf(rest!.id)).toEqual([
      { deductsSaleId: advanceId, lineTotal: -10909, lineGross: -12000, vatRate: 1000 },
    ]);
    expect(await tendersOf(rest!.id)).toEqual([]);
    expect(filedRecord(rest!.id)).toMatchObject({ total: "0.00", vatTotal: "0.00" });
    expect(closed.json).toMatchObject({ invoice: { total: "0.00" } });
    expect(await inTx(venue, (tx) => owesOriginal(tx, rest!.id))).toBe(true);
    const [party] = await inTx(venue, (tx) =>
      tx
        .select({ settledAt: parties.quietSettledAt })
        .from(parties)
        .where(eq(parties.id, bill.partyId)),
    );
    expect(party?.settledAt).toEqual(expect.any(String));
  });

  it("advances equal to the meal issue and print a €0.00 rest's invoice: example 2 with €50 of the wine removed", async () => {
    const bill = await seatedTakeaway("Salad bowl", "Cava bottle", "Reserva bottle");
    await advance(bill.billId, "50.00");

    const removed = await removeDish(bill, "Reserva bottle");

    const closed = await expectClosedByButton(venue, venue.cookie, bill.billId, removed);
    const rest = await restOf(bill.billId);
    expect(rest).toMatchObject({ total: 0 });
    const record = filedRecord(rest!.id);
    expect(record).toMatchObject({ total: "0.00" });
    expect(record.breakdown.sort()).toEqual([
      ["10.00", "-27.27", "-2.73"],
      ["21.00", "24.79", "5.21"],
    ]);
    expect(closed.json).toMatchObject({ invoice: { total: "0.00" } });
    expect(await inTx(venue, (tx) => owesOriginal(tx, rest!.id))).toBe(true);
  });

  it("example 2 through the route: a €50 advance at 10% on a bill mostly at 21% leaves 10% negative", async () => {
    const bill = await seatedTakeaway("Salad bowl", "Wine case");
    const advanceId = await advance(bill.billId, "50.00");

    const paid = await cash(bill.billId, "50.00");

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const rest = await restOf(bill.billId);
    expect(rest).toMatchObject({ total: 5000 });
    const record = filedRecord(rest!.id);
    expect(record).toMatchObject({ total: "50.00", vatTotal: "11.15" });
    expect(record.breakdown.sort()).toEqual([
      ["10.00", "-27.27", "-2.73"],
      ["21.00", "66.12", "13.88"],
    ]);
    expect(await deductionLinesOf(rest!.id)).toEqual([
      { deductsSaleId: advanceId, lineTotal: -4545, lineGross: -5000, vatRate: 1000 },
    ]);
  });

  it("a bill set for a full invoice takes off an advance ticket", async () => {
    const bill = await seated("Tasting menu");
    const advanceId = await advance(bill.billId, "30.00");
    await setOrderInvoiceChoice(venue.db, venue.backend, venue.cfg, bill.billId, {
      revision: await inTx(venue, (tx) => readOrderRevision(tx, bill.billId)),
      invoiceType: "F1",
      recipient: RECIPIENT,
    });

    const paid = await cash(bill.billId, "90.00");

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const rest = await restOf(bill.billId);
    expect(rest).toMatchObject({ total: 9000, counterpartyTaxId: RECIPIENT.taxId });
    expect(filedRecord(rest!.id)).toMatchObject({ kind: "F1", total: "90.00" });
    expect(filedRecord(advanceId)).toMatchObject({ kind: "F2", total: "30.00" });
    expect(await deductionLinesOf(rest!.id)).toEqual([
      { deductsSaleId: advanceId, lineTotal: -2727, lineGross: -3000, vatRate: 1000 },
    ]);
  });

  it("the ticket limit checks the meal, not what is left", async () => {
    const bill = await seated("Tasting menu");
    await advance(bill.billId, "30.00");

    const refused = printTheBill(bill, {
      ...venue.cfg,
      simplifiedInvoiceLimit: decimal("100.00"),
    });

    await expect(refused).rejects.toMatchObject({
      code: "sale.total_exceeds_simplified_limit",
      params: { total: "120.00", limit: "100.00" },
    });
    expect(await restOf(bill.billId)).toBeUndefined();
  });

  it("example 6: what is left has no VAT, so the rest files 0.05 and 0.00 and its deduction line's base is −27.27", async () => {
    const bill = await seated("Seafood platter");
    const advanceId = await advance(bill.billId, "30.00");

    const paid = await cash(bill.billId, "0.05");

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const rest = await restOf(bill.billId);
    expect(rest).toMatchObject({
      total: 5,
      vatBreakdown: [{ rate: "10.00", base: "0.05", tax: "0.00" }],
    });
    expect(await deductionLinesOf(rest!.id)).toEqual([
      { deductsSaleId: advanceId, lineTotal: -2727, lineGross: -3000, vatRate: 1000 },
    ]);
    expect(filedRecord(rest!.id)).toMatchObject({ total: "0.05", vatTotal: "0.00" });
  });

  it("deferred close takes off a till advance: its record carries 81.82 and 8.18 and €90 is owed", async () => {
    const bill = await seated("Tasting menu");
    const advanceId = await advance(bill.billId, "30.00");
    const offer = await inTx(venue, (tx) => readDeferredCloseOffer(tx, bill.billId));
    expect(offer?.total).toBe("120.00");
    const request = await kit.requestFor(bill.billId, offer!.total, bill.partyId, {
      partyFinish: null,
    });

    await kit.close(request);

    const rest = await restOf(bill.billId);
    expect(rest).toMatchObject({
      total: 9000,
      vatBreakdown: [{ rate: "10.00", base: "81.82", tax: "8.18" }],
    });
    expect(filedRecord(rest!.id).breakdown).toEqual([["10.00", "81.82", "8.18"]]);
    expect(await deductionLinesOf(rest!.id)).toEqual([
      { deductsSaleId: advanceId, lineTotal: -2727, lineGross: -3000, vatRate: 1000 },
    ]);
    expect(await tendersOf(rest!.id)).toEqual([
      { method: "deferred", amount: 9000, billPaymentId: null },
    ]);
  });

  it("the close of the business day takes off a till advance: the rest files 81.82 and 8.18, and its ticket owes the €90", async () => {
    const bill = await seated("Tasting menu");
    const advanceId = await advance(bill.billId, "30.00");
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ trustedOpenedAt: new Date(Date.now() - 60_000).toISOString() })
        .where(eq(workingOrders.id, bill.billId)),
    );

    const outcome = await withTransaction(venue.db, async (tx) =>
      issueBillAtClose(
        tx,
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
        },
        closeOfDayConfig(venue.cfg),
        bill.billId,
        { dayStartedAt: new Date(Date.now() + 60_000), venueClock: await readVenueClock(tx) },
      ),
    );

    expect(outcome).toMatchObject({ kind: "issued" });
    const rest = await restOf(bill.billId);
    expect(rest).toMatchObject({
      total: 9000,
      vatBreakdown: [{ rate: "10.00", base: "81.82", tax: "8.18" }],
    });
    expect(filedRecord(rest!.id).breakdown).toEqual([["10.00", "81.82", "8.18"]]);
    expect(await deductionLinesOf(rest!.id)).toEqual([
      { deductsSaleId: advanceId, lineTotal: -2727, lineGross: -3000, vatRate: 1000 },
    ]);
    const ticket = await inTx(venue, (tx) =>
      readTransactionReceipt(venue.backend, tx, venue.cfg, rest!.id),
    );
    expect(ticket).toMatchObject({ total: "90.00", owed: "90.00" });
    expect(ticket).not.toHaveProperty("payments");
  });
});

describe("a bill whose advance has a correction still open", () => {
  const supervisor = () => ({ personId: venue.adminId, pin: "1234" });
  const WHOLE = [{ rate: "10.00", base: "27.27", tax: "2.73" }];

  /** A bill of €120 with a €30 advance with a correction open for the whole €30. */
  async function correcting() {
    const bill = await seated("Tasting menu");
    const advanceId = await advance(bill.billId, "30.00");
    const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    const correctionId = await openedCorrection(
      venue,
      advanceId,
      {
        submissionId: randomUUID(),
        gross: "30.00",
        reasonId: reason!.id,
        note: "Sent back",
        expectedSplit: WHOLE,
        override: supervisor(),
      },
      venue.cookie,
    );
    const refused = {
      code: "advance.correction_open",
      params: {
        workingOrderId: bill.billId,
        saleId: advanceId,
        invoiceNumber: await inTx(venue, (tx) => readInvoiceNumber(tx, brandSaleId(advanceId))),
      },
    };
    const corrections = (path: string, body: Record<string, unknown>) =>
      send(venue.app, venue.cookie, "POST", `/api/invoice-corrections/${correctionId}/${path}`, {
        ...body,
        override: supervisor(),
      });
    return { bill, advanceId, refused, corrections };
  }

  function correctivesOfAdvance(advanceId: string) {
    return inTx(venue, (tx) => tx.select().from(sales).where(eq(sales.correctsSaleId, advanceId)));
  }

  it("refuses the payment that pays the bill off once €10 went back in cash, then the filed €10 leaves €20 to take off", async () => {
    const { bill, advanceId, refused, corrections } = await correcting();
    const gaveBack = await corrections("cash", { submissionId: randomUUID(), amount: "10.00" });
    expect(gaveBack.status, JSON.stringify(gaveBack.json)).toBe(200);

    const paid = await cash(bill.billId, "90.00");

    expect(paid.status, JSON.stringify(paid.json)).toBe(409);
    expect(paid.json).toEqual(refused);
    expect(await restOf(bill.billId)).toBeUndefined();
    expect(await correctivesOfAdvance(advanceId)).toEqual([]);

    const filed = await corrections("file", {
      expectedSplit: [{ rate: "10.00", base: "9.09", tax: "0.91" }],
    });
    expect(filed.status, JSON.stringify(filed.json)).toBe(200);
    const rest = await cash(bill.billId, "100.00");

    expect(rest.status, JSON.stringify(rest.json)).toBe(200);
    const sale = await restOf(bill.billId);
    expect(await deductionLinesOf(sale!.id)).toEqual([
      { deductsSaleId: advanceId, lineTotal: -1818, lineGross: -2000, vatRate: 1000 },
    ]);
    expect(filedRecord(sale!.id).breakdown).toEqual([["10.00", "90.91", "9.09"]]);
  });

  it("refuses the payment while nothing went back, and once the correction is closed takes the whole €30 off", async () => {
    const { bill, advanceId, refused, corrections } = await correcting();

    const paid = await cash(bill.billId, "90.00");

    expect(paid.status, JSON.stringify(paid.json)).toBe(409);
    expect(paid.json).toEqual(refused);
    expect(await restOf(bill.billId)).toBeUndefined();
    const closed = await corrections("close", {});
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    const rest = await cash(bill.billId, "90.00");
    expect(rest.status, JSON.stringify(rest.json)).toBe(200);
    expect(await deductionLinesOf((await restOf(bill.billId))!.id)).toEqual([
      { deductsSaleId: advanceId, lineTotal: -2727, lineGross: -3000, vatRate: 1000 },
    ]);
  });

  it("refuses Print the bill, the unpaid departure and deferred close the same way, issuing nothing", async () => {
    const { bill, refused } = await correcting();

    const printed = await refusal(printTheBill(bill));
    const departed = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${bill.partyId}/unpaid-departure`,
      {
        billId: bill.billId,
        expectedPartyRevision: await partyRevision(bill.partyId),
        reason: "Left without paying",
        override: supervisor(),
      },
    );
    const deferred = await refusal(
      kit.close(await kit.requestFor(bill.billId, "90.00", bill.partyId, { partyFinish: null })),
    );

    expect({ code: printed.code, params: printed.params }).toEqual(refused);
    expect(departed.status, JSON.stringify(departed.json)).toBe(409);
    expect(departed.json).toEqual(refused);
    expect({ code: deferred.code, params: deferred.params }).toEqual(refused);
    expect(await restOf(bill.billId)).toBeUndefined();
  });

  it("is left for later by the close of the business day, which issues it once the correction is closed", async () => {
    const { bill, advanceId, corrections } = await correcting();
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ trustedOpenedAt: new Date(Date.now() - 60_000).toISOString() })
        .where(eq(workingOrders.id, bill.billId)),
    );
    const closeTheDay = () =>
      withTransaction(venue.db, async (tx) =>
        issueBillAtClose(
          tx,
          {
            admission: testTradingAdmission(),
            db: venue.db,
            backend: venue.backend,
            clock: venue.clock,
          },
          closeOfDayConfig(venue.cfg),
          bill.billId,
          { dayStartedAt: new Date(Date.now() + 60_000), venueClock: await readVenueClock(tx) },
        ),
      );

    await expect(closeTheDay()).rejects.toMatchObject({ code: "advance.correction_open" });
    expect(await restOf(bill.billId)).toBeUndefined();
    expect((await corrections("close", {})).status).toBe(200);

    expect(await closeTheDay()).toMatchObject({ kind: "issued" });
    expect(await deductionLinesOf((await restOf(bill.billId))!.id)).toEqual([
      { deductsSaleId: advanceId, lineTotal: -2727, lineGross: -3000, vatRate: 1000 },
    ]);
  });

  it("is left for later by the close of the business day even once the rest's money is in", async () => {
    const { bill } = await correcting();
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ trustedOpenedAt: new Date(Date.now() - 60_000).toISOString() })
        .where(eq(workingOrders.id, bill.billId)),
    );
    // Received without issuing: the payment route refuses to take it while the correction is open.
    await inTx(venue, (tx) =>
      tx.insert(billPayments).values({
        workingOrderId: bill.billId,
        submissionId: randomUUID(),
        fingerprint: randomUUID(),
        kind: "contribution",
        method: "cash",
        applied: 9000,
        tendered: 9000,
        tip: 0,
        state: "received",
        receivedAt: new Date().toISOString(),
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
      }),
    );

    const closed = withTransaction(venue.db, async (tx) =>
      issueBillAtClose(
        tx,
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
        },
        closeOfDayConfig(venue.cfg),
        bill.billId,
        { dayStartedAt: new Date(Date.now() + 60_000), venueClock: await readVenueClock(tx) },
      ),
    );

    await expect(closed).rejects.toMatchObject({ code: "advance.correction_open" });
    expect(await restOf(bill.billId)).toBeUndefined();
  });

  it("leaves a held discount held when the close of the business day leaves the bill for later", async () => {
    const { bill, corrections } = await correcting();
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ trustedOpenedAt: new Date(Date.now() - 60_000).toISOString() })
        .where(eq(workingOrders.id, bill.billId)),
    );
    const complaint = await inTx(
      venue,
      async (tx) => (await createAdjustmentReason(tx, REASONS.complaint)).id,
    );
    const heldId = await inTx(venue, (tx) =>
      holdDiscount(
        tx,
        {
          reasonId: { complaint } as Record<keyof typeof REASONS, string>,
          staffId: venue.operatorId,
        },
        { workingOrderId: bill.billId },
      ),
    );
    const linesOf = () =>
      venue.db.all<{ id: string; lineTotal: number }>(
        sql`select id, line_total as lineTotal from working_order_lines
            where working_order_id = ${bill.billId} order by line_no`,
      );
    const heldOf = () =>
      venue.db.all<{ id: string }>(
        sql`select id from bill_discounts where working_order_id = ${bill.billId}`,
      );
    const adjustmentsOf = () =>
      inTx(venue, (tx) =>
        tx.select().from(adjustments).where(eq(adjustments.workingOrderId, bill.billId)),
      );
    const closeTheDay = () =>
      withTransaction(venue.db, async (tx) =>
        issueBillAtClose(
          tx,
          {
            admission: testTradingAdmission(),
            db: venue.db,
            backend: venue.backend,
            clock: venue.clock,
          },
          closeOfDayConfig(venue.cfg),
          bill.billId,
          { dayStartedAt: new Date(Date.now() + 60_000), venueClock: await readVenueClock(tx) },
        ),
      );
    const lines = linesOf();

    await expect(closeTheDay()).rejects.toMatchObject({ code: "advance.correction_open" });

    expect(heldOf()).toEqual([{ id: heldId }]);
    expect(await adjustmentsOf()).toEqual([]);
    expect(linesOf()).toEqual(lines);
    // Pricing itself refuses before it writes anything, for a caller that commits past the refusal.
    const refused = await withTransaction(venue.db, (tx) =>
      priceForIssuance(tx, venue.clock, venue.backend, venue.cfg, bill.billId, {
        asked: false,
      }).then(
        () => undefined,
        (error: unknown) => error,
      ),
    );
    expect(refused).toMatchObject({ code: "advance.correction_open" });
    // And so does it for a caller that hands over the advances it read.
    const handedOver = await withTransaction(venue.db, async (tx) =>
      priceForIssuance(tx, venue.clock, venue.backend, venue.cfg, bill.billId, {
        asked: false,
        advances: await readBillAdvances(tx, [bill.billId]),
      }).then(
        () => undefined,
        (error: unknown) => error,
      ),
    );
    expect(handedOver).toMatchObject({ code: "advance.correction_open" });
    expect(heldOf()).toEqual([{ id: heldId }]);
    expect(await adjustmentsOf()).toEqual([]);
    expect(linesOf()).toEqual(lines);
    expect(await restOf(bill.billId)).toBeUndefined();
    expect((await corrections("close", {})).status).toBe(200);
    expect(await closeTheDay()).toMatchObject({ kind: "issued" });
    expect(heldOf()).toEqual([]);
    expect((await adjustmentsOf()).map((row) => row.reduction)).toEqual([1200]);
    expect(await restOf(bill.billId)).toMatchObject({ total: 7800 });
  });
});

describe("a bill whose advances exceed its meal", () => {
  it("is refused Print, and issued once at 0.00 by the close of the business day, which lists the rest", async () => {
    const bill = await seated("Tasting menu");
    const advanceId = await advance(bill.billId, "30.00");
    // A write that bypasses every writer's checks: only issuance's own refusal is left to hold.
    venue.db.run(
      sql`update working_order_lines set line_total = 2000, unit_price_gross = 2000
          where working_order_id = ${bill.billId}`,
    );
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ trustedOpenedAt: new Date(Date.now() - 60_000).toISOString() })
        .where(eq(workingOrders.id, bill.billId)),
    );
    const everySale = () =>
      venue.db.all<{ id: string; total: number }>(sql`select id, total from sales order by rowid`);
    const listed = () =>
      inTx(venue, async (tx) =>
        (await outstandingBills(tx, await readVenueClock(tx), new Date())).filter(
          (row) => row.bill === bill.billId,
        ),
      );
    const closeTheDay = () =>
      withTransaction(venue.db, async (tx) =>
        issueBillAtClose(
          tx,
          {
            admission: testTradingAdmission(),
            db: venue.db,
            backend: venue.backend,
            clock: venue.clock,
          },
          closeOfDayConfig(venue.cfg),
          bill.billId,
          { dayStartedAt: new Date(Date.now() + 60_000), venueClock: await readVenueClock(tx) },
        ),
      );
    const before = everySale();

    // A person's press still refuses, and issues nothing.
    await expect(printTheBill(bill)).rejects.toMatchObject({ code: "advance.exceeds_bill" });
    expect(await restOf(bill.billId)).toBeUndefined();
    expect(everySale()).toEqual(before);

    const closed = await closeTheDay();
    const rest = (await restOf(bill.billId))!;
    expect(closed).toEqual({ kind: "issued", saleId: rest.id });
    expect(rest).toMatchObject({
      total: 0,
      vatBreakdown: [{ rate: "10.00", base: "0.00", tax: "0.00" }],
    });
    expect(everySale()).toEqual([...before, { id: rest.id, total: 0 }]);
    // Takes off 20.00 of the 30.00: 18.18 and 1.82.
    expect(
      venue.db.all(sql`select deducts_sale_id as advanceId, vat_rate as rate, line_total as base,
          line_gross as gross from sale_lines
        where sale_id = ${rest.id} and advance_role = 'deduction'`),
    ).toEqual([{ advanceId, rate: 1000, base: -1818, gross: -2000 }]);
    expect(filedInvoicesOf(venue.db, rest.id, new Date())).toMatchObject([
      { kind: "F2", total: "0.00", breakdown: [["10.00", "0.00", "0.00"]], errors: [] },
    ]);
    // The advance's own receipt keeps its 30.00, uncorrected, and the other 10.00 is listed.
    expect(before.find((sale) => sale.id === advanceId)).toEqual({ id: advanceId, total: 3000 });
    expect(await listed()).toMatchObject([{ bill: bill.billId, cents: 1000 }]);
    expect(venue.db.get(sql`select status from working_orders where id = ${bill.billId}`)).toEqual({
      status: "settled",
    });

    expect(await closeTheDay()).toEqual({ kind: "not_due" });
    expect(everySale()).toHaveLength(before.length + 1);
  });
});
