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

type Own = { ownReceipt: true; invoice?: ItemsInvoiceChoice } | Record<string, never>;

/** A €30 reader card on the first till whose collect waits: its answer, and its release. */
function heldCard(billId: string, own: Own) {
  return heldCardOn(billId, venue().cookie, "30.00", own);
}

/** A reader card of `amount` on the till `cookie` signs in, whose collect waits. */
async function heldCardOn(billId: string, cookie: string, amount: string, own: Own) {
  const release = venue().card.holdNextCollect();
  const calls = venue().card.collectCalls.length;
  const answer = pay(billId, cookie, {
    amount,
    method: "card",
    entry: "reader",
    applied: amount,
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
async function cardCompletesAfterCash(billId: string, own: Own) {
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

const ACME_OWN = { ownReceipt: true, invoice: { invoiceType: "F1", recipient: ACME } } as const;

/** The bill's €30 F1 advance to Acme and its own invoice for the €40 rest, which `completing`
 * answered, and no other sale since `before`. */
async function expectAcmeAdvanceAndRest(
  billId: string,
  completing: Awaited<ReturnType<typeof pay>>,
  before: number,
) {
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
  const [rest, ...others] = await billSales(billId);
  expect(others).toEqual([]);
  expect(rest).toMatchObject({ total: 4000, customer: null });
  expect(await filedKind(rest!.id)).toBe("F2");
  expect(completing.json.invoice).toMatchObject({ total: "40.00" });
  expect((completing.json.invoice as { lines: unknown[] }).lines.at(-1)).toMatchObject({
    gross: "-30.00",
  });
  expect(saleCount() - before).toBe(2);
}

async function released(card: Awaited<ReturnType<typeof heldCardOn>>) {
  card.release();
  const answer = await card.answer;
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer;
}

describe("a reader card with its own receipt while another till's reader card is under way", () => {
  it("started after the other card and released after it is its own €30 F1 advance, and the bill's invoice is the €40 rest", async () => {
    const billId = await bill70();
    const before = saleCount();
    const other = await heldCardOn(billId, venue().cookie2, "40.00", {});
    const own = await heldCard(billId, ACME_OWN);

    expect((await released(other)).json.invoice).toBeUndefined();
    const captured = await released(own);

    await expectAcmeAdvanceAndRest(billId, captured, before);
  });

  it("started after the other card and released before it is its own €30 F1 advance, and the bill's invoice is the €40 rest", async () => {
    const billId = await bill70();
    const before = saleCount();
    const other = await heldCardOn(billId, venue().cookie2, "40.00", {});
    const own = await heldCard(billId, ACME_OWN);

    expect((await released(own)).json.invoice).toBeUndefined();
    const captured = await released(other);

    await expectAcmeAdvanceAndRest(billId, captured, before);
  });

  it("started before another card with its own receipt and released before it, each is its own advance and the bill's invoice is €0", async () => {
    const billId = await bill70();
    const before = saleCount();
    const own = await heldCard(billId, ACME_OWN);
    const other = await heldCardOn(billId, venue().cookie2, "40.00", { ownReceipt: true });

    await released(own);
    await released(other);

    const advances = await inTx(venue(), (tx) =>
      tx
        .select({ total: sales.total, customer: sales.counterpartyTaxId })
        .from(billAdvances)
        .innerJoin(sales, eq(sales.id, billAdvances.advanceSaleId))
        .where(eq(billAdvances.workingOrderId, billId)),
    );
    expect(advances).toEqual(
      expect.arrayContaining([
        { total: 3000, customer: "12345678Z" },
        { total: 4000, customer: null },
      ]),
    );
    expect(advances).toHaveLength(2);
    expect(await billSales(billId)).toEqual([expect.objectContaining({ total: 0 })]);
    expect(saleCount() - before).toBe(3);
  });
});

it("records the last payment on this bill when the reader replies, even if another bill took cash", async () => {
  const billId = await bill70();
  const other = await bill70();
  const card = await heldCard(billId, {});
  const cash = await cashOnOtherTill(other, "10.00");
  await released(card);
  expect(cash.status, JSON.stringify(cash.json)).toBe(200);
  expect(
    venue().db.all(sql`select received_after_row = rowid as own from bill_payments
    where working_order_id = ${billId}`),
  ).toEqual([{ own: 1 }]);
});

describe("a reader card with its own receipt started after another till's reader card was received", () => {
  it("that paid the bill off when it was taken is part of the bill's one €70 invoice", async () => {
    const billId = await bill70();
    const before = saleCount();
    await released(await heldCardOn(billId, venue().cookie2, "40.00", {}));

    await released(await heldCard(billId, { ownReceipt: true }));

    expect(await advancesOf(billId)).toEqual([]);
    expect(await billSales(billId)).toEqual([expect.objectContaining({ total: 7000 })]);
    expect(saleCount() - before).toBe(1);
  });
});

describe("a reader card with its own receipt, when the box's clock is set back while it waits", () => {
  it("is its own advance when the rest is taken in cash after it, at an earlier time", async () => {
    const billId = await bill70();
    const before = saleCount();
    const own = await heldCard(billId, ACME_OWN);
    try {
      vi.setSystemTime(Date.now() - 5_000);
      const cash = await cashOnOtherTill(billId, "40.00");
      expect(cash.status, JSON.stringify(cash.json)).toBe(200);
      const captured = await released(own);

      await expectAcmeAdvanceAndRest(billId, captured, before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is part of the bill's one €70 invoice when cash taken before it, at a later time, paid the rest", async () => {
    const billId = await bill70();
    const before = saleCount();
    const cash = await cashOnOtherTill(billId, "40.00");
    expect(cash.status, JSON.stringify(cash.json)).toBe(200);
    try {
      vi.setSystemTime(Date.now() - 5_000);
      await released(await heldCard(billId, { ownReceipt: true }));

      expect(await advancesOf(billId)).toEqual([]);
      expect(await billSales(billId)).toEqual([expect.objectContaining({ total: 7000 })]);
      expect(saleCount() - before).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a reader card with its own receipt and another till's reader card, whatever the clock reads", () => {
  it("is its own advance when the other card started before it is received after the clock is set back", async () => {
    const billId = await bill70();
    const before = saleCount();
    const now = Date.now();
    vi.setSystemTime(now);
    try {
      const other = await heldCardOn(billId, venue().cookie2, "40.00", {});
      const own = await heldCard(billId, ACME_OWN);
      vi.setSystemTime(now - 5_000);
      expect((await released(other)).json.invoice).toBeUndefined();
      const captured = await released(own);

      await expectAcmeAdvanceAndRest(billId, captured, before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is part of the bill's one €70 invoice when the other card was received before it started and the clock is then set back", async () => {
    const billId = await bill70();
    const before = saleCount();
    const now = Date.now();
    vi.setSystemTime(now);
    try {
      await released(await heldCardOn(billId, venue().cookie2, "40.00", {}));
      vi.setSystemTime(now - 5_000);
      const captured = await released(await heldCard(billId, ACME_OWN));

      expect(await advancesOf(billId)).toEqual([]);
      expect(await billSales(billId)).toEqual([expect.objectContaining({ total: 7000 })]);
      expect(captured.json.invoice).toMatchObject({ total: "70.00" });
      expect(saleCount() - before).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is its own advance when both cards are started and received within the same millisecond", async () => {
    const billId = await bill70();
    const before = saleCount();
    vi.setSystemTime(Date.now());
    try {
      const other = await heldCardOn(billId, venue().cookie2, "40.00", {});
      const own = await heldCard(billId, ACME_OWN);
      expect((await released(other)).json.invoice).toBeUndefined();
      const captured = await released(own);

      await expectAcmeAdvanceAndRest(billId, captured, before);
    } finally {
      vi.useRealTimers();
    }
  });
});
