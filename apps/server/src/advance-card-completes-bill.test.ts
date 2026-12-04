import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { billAdvances, invoiceSeries, sales, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedKindsBySale } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ItemsInvoiceChoice } from "./pay-for-items-invoice.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { ACME } from "./testing/bill-invoice-fixture.js";
import { inTx, paymentRows, send, tabWith } from "./testing/bill-venue.js";
import { fireAll } from "./testing/serve-line.js";
import "./errors.js";

// A reader card whose payer asked for their own receipt, still at the reader while another till
// takes the rest of the bill: the card completes last, so it is the payment that pays the bill off.

let advanceVenue: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
  },
});

const venue = () => advanceVenue.venue;
const { recordBreakdown } = advanceBills(() => advanceVenue);

/** A €70 bill (wine €30, steak €25, salad €12, beer €3), its dishes sent. */
async function bill70(): Promise<string> {
  const billId = await tabWith(venue(), "Red wine bottle", "Steak", "House salad", "Small beer");
  await withTransaction(venue().db, (tx) => fireAll(tx, venue().cfg, billId));
  return billId;
}

function pay(billId: string, cookie: string, body: Record<string, unknown>) {
  return send(venue().app, cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    tip: "0.00",
    ...body,
  });
}

/** A €30 reader card on the first till whose collect waits: its answer, and its release. */
async function heldCard(
  billId: string,
  own: { ownReceipt: true; invoice?: ItemsInvoiceChoice } | Record<string, never>,
) {
  const release = venue().card.holdNextCollect();
  const calls = venue().card.collectCalls.length;
  const answer = pay(billId, venue().cookie, {
    amount: "30.00",
    method: "card",
    entry: "reader",
    applied: "30.00",
    ...own,
  });
  await vi.waitFor(() => expect(venue().card.collectCalls.length).toBe(calls + 1));
  return { answer, release };
}

/** Cash of `amount` taken on the second till. */
function cashOnOtherTill(billId: string, amount: string) {
  return pay(billId, venue().cookie2, {
    amount,
    method: "cash",
    tendered: amount,
    applied: amount,
  });
}

function saleCount(): number {
  return venue().db.all<{ n: number }>(sql`select count(*) as n from sales`)[0]!.n;
}

function advancesOf(billId: string) {
  return inTx(venue(), (tx) =>
    tx.select().from(billAdvances).where(eq(billAdvances.workingOrderId, billId)),
  );
}

async function billSales(billId: string) {
  return inTx(venue(), (tx) =>
    tx
      .select({ id: sales.id, total: sales.total, customer: sales.counterpartyTaxId })
      .from(sales)
      .where(eq(sales.workingOrderId, billId)),
  );
}

async function saleWithSeries(saleId: string) {
  const [row] = await inTx(venue(), (tx) =>
    tx
      .select({
        total: sales.total,
        customer: sales.counterpartyTaxId,
        customerName: sales.counterpartyLegalName,
        purpose: invoiceSeries.purpose,
        workingOrderId: sales.workingOrderId,
      })
      .from(sales)
      .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
      .where(eq(sales.id, saleId)),
  );
  return row!;
}

async function filedKind(saleId: string) {
  return (await filedKindsBySale(venue().db, [saleId])).get(saleId);
}

/** The card held at the reader, the rest taken in cash on the other till, then the card released. */
async function cardCompletesAfterCash(billId: string, own: Parameters<typeof heldCard>[1]) {
  const card = await heldCard(billId, own);
  const cash = await cashOnOtherTill(billId, "40.00");
  expect(cash.status, JSON.stringify(cash.json)).toBe(200);
  expect(cash.json.invoice).toBeUndefined();
  card.release();
  const captured = await card.answer;
  expect(captured.status, JSON.stringify(captured.json)).toBe(200);
  return captured;
}

describe("a reader card with its own receipt that completes after another till took the rest", () => {
  it("a €30 full invoice to Acme is its own F1 advance, and the bill's own invoice is the €40 rest", async () => {
    const billId = await bill70();
    const before = saleCount();

    const captured = await cardCompletesAfterCash(billId, {
      ownReceipt: true,
      invoice: { invoiceType: "F1", recipient: ACME },
    });

    const advances = await advancesOf(billId);
    expect(advances).toHaveLength(1);
    const advanceId = advances[0]!.advanceSaleId;
    expect(await saleWithSeries(advanceId)).toEqual({
      total: 3000,
      customer: "12345678Z",
      customerName: "Acme Travel SL",
      purpose: "full",
      workingOrderId: null,
    });
    expect(await filedKind(advanceId)).toBe("F1");
    expect(recordBreakdown(advanceId)).toEqual([["10.00", "27.27", "2.73"]]);

    const [rest, ...others] = await billSales(billId);
    expect(others).toEqual([]);
    expect(rest).toMatchObject({ total: 4000, customer: null });
    expect(await filedKind(rest!.id)).toBe("F2");
    expect(recordBreakdown(rest!.id)).toEqual([["10.00", "36.37", "3.63"]]);
    expect(captured.json.invoice).toMatchObject({ total: "40.00" });
    expect((captured.json.invoice as { lines: unknown[] }).lines.at(-1)).toMatchObject({
      gross: "-30.00",
    });
    expect(saleCount() - before).toBe(2);
  });

  it("a €30 ticket is its own F2 advance, and the bill's own invoice is the €40 rest", async () => {
    const billId = await bill70();
    const before = saleCount();

    await cardCompletesAfterCash(billId, { ownReceipt: true });

    const advances = await advancesOf(billId);
    expect(advances).toHaveLength(1);
    const advanceId = advances[0]!.advanceSaleId;
    expect(await saleWithSeries(advanceId)).toMatchObject({
      total: 3000,
      customer: null,
      purpose: "standard",
      workingOrderId: null,
    });
    expect(await filedKind(advanceId)).toBe("F2");
    expect(await billSales(billId)).toEqual([expect.objectContaining({ total: 4000 })]);
    expect(saleCount() - before).toBe(2);
  });

  it("without an own receipt, the bill gets one invoice for the whole €70", async () => {
    const billId = await bill70();
    const before = saleCount();

    const captured = await cardCompletesAfterCash(billId, {});

    expect(await advancesOf(billId)).toEqual([]);
    expect(await billSales(billId)).toEqual([expect.objectContaining({ total: 7000 })]);
    expect(captured.json.invoice).toMatchObject({ total: "70.00" });
    expect(saleCount() - before).toBe(1);
  });

  it("that already paid the bill off when it was taken is part of the bill's one €70 invoice", async () => {
    const billId = await bill70();
    const before = saleCount();
    const cash = await cashOnOtherTill(billId, "40.00");
    expect(cash.status, JSON.stringify(cash.json)).toBe(200);

    const card = await heldCard(billId, { ownReceipt: true });
    card.release();
    const captured = await card.answer;

    expect(captured.status, JSON.stringify(captured.json)).toBe(200);
    expect((await paymentRows(venue(), billId)).map((row) => row.ownReceipt)).toEqual([
      false,
      true,
    ]);
    expect(await advancesOf(billId)).toEqual([]);
    expect(await billSales(billId)).toEqual([expect.objectContaining({ total: 7000 })]);
    expect(saleCount() - before).toBe(1);
  });
});
