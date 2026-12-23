import { asc, eq } from "drizzle-orm";
import { expect } from "vitest";
import { sales, withTransaction, type Database } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { centsToDecimal, decimal, decimalToCents } from "@waitron/shared";
import { buildReceiptDocument } from "../receipt-document.js";
import { readTransactionReceipt } from "../transaction-receipt.js";
import { FULL_INVOICE_DOCUMENT_FIXTURE } from "./full-invoice-fixture.js";
import type { TillSaleResult } from "../till-sale.js";
import type { TradingContext } from "../trading-context.js";

type Venue = { db: Database; backend: FiscalBackend; cfg: TradingContext };

/** {@link expectCorrectionsAddUp} of the bill `billId`'s receipt. */
export async function expectCorrectedRowsAddUp(venue: Venue, billId: string): Promise<number> {
  const [receipt] = await venue.db
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, billId));
  return expectCorrectionsAddUp(venue, receipt!.id);
}

/**
 * That each correction of the receipt or full invoice `saleId` prints rows, discounts included, whose
 * amounts add up to the total it prints, as its lines read and as its paper draws them in Spanish
 * (`buildReceiptDocument`): a receipt's between the two rules before the TOTAL row, a row printing a
 * rate letter alone counting 0.00; a full invoice's table, before VAT, to its taxable bases, each of
 * which is the one the correction's stored record filed for that VAT rate. Answers how many
 * corrections there were.
 */
export async function expectCorrectionsAddUp(venue: Venue, saleId: string): Promise<number> {
  const corrections = await venue.db
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.correctsSaleId, saleId))
    .orderBy(asc(sales.id));
  for (const { id } of corrections) {
    const ticket = await withTransaction(venue.db, (tx) =>
      readTransactionReceipt(venue.backend, tx, venue.cfg, id),
    );
    const { rows, drawn, against, bases } = paperOf(ticket);
    expect({ correction: id, rows, drawn }).toEqual({
      correction: id,
      rows: ticket.total,
      drawn: against,
    });
    if (bases !== null) {
      const filed = filedInvoiceOf(venue.db, id).breakdown.map(({ rate, base }) => [
        Number(rate),
        decimalToCents(decimal(base)),
      ]);
      expect({ correction: id, bases: byRate(bases) }).toEqual({
        correction: id,
        bases: byRate(filed),
      });
    }
  }
  return corrections.length;
}

/** What `ticket`'s rows add up to as its lines read, less any reductions, and as its paper draws
 * them in Spanish, beside the figure drawn that they must come to, as {@link expectCorrectionsAddUp}
 * describes; and the `[rate, cents]` of each taxable base a full invoice draws, null for a
 * receipt. */
export function paperOf(ticket: TillSaleResult): {
  rows: string;
  drawn: string;
  against: string;
  bases: number[][] | null;
} {
  const { elements } = buildReceiptDocument({
    ...FULL_INVOICE_DOCUMENT_FIXTURE,
    invoiceLocale: "es-ES",
    namesLocale: "es-ES",
    result: ticket,
  });
  const total = elements.findIndex((e) => e.kind === "amount" && e.caption === "TOTAL");
  const rules = elements.flatMap((e, at) => (e.kind === "rule" && at < total ? [at] : []));
  const table = elements.find((e) => e.kind === "table");
  const drawn =
    table === undefined ? elements.slice(rules.at(-2)! + 1, rules.at(-1)) : table.table.rows;
  const against = elements.filter((e, at) =>
    table === undefined
      ? at === total
      : e.kind === "amount" && e.caption.startsWith("Base imponible"),
  );
  expect(against, "the paper draws the figures its rows add up to").not.toEqual([]);
  const grossOf = (lines: readonly { gross: string }[]) =>
    lines.reduce((sum, { gross }) => sum + decimalToCents(decimal(gross)), 0);
  return {
    rows: centsToDecimal(grossOf(ticket.lines) - grossOf(ticket.reductions ?? [])),
    drawn: sumDrawn(drawn),
    against: sumDrawn(against),
    bases:
      table === undefined
        ? null
        : against.flatMap((e) =>
            e.kind === "amount" ? [[rateDrawn(e.caption), centsDrawn(e.amount)]] : [],
          ),
  };
}

/** The VAT rate a drawn caption ends with, written as Spanish writes it. */
function rateDrawn(caption: string): number {
  return Number(/([\d,]+)\s*%$/u.exec(caption)?.[1]?.replace(",", "."));
}

/** The `[rate, cents]` pairs, lowest rate first. */
function byRate(pairs: number[][]): number[][] {
  return [...pairs].sort(([a], [b]) => a! - b!);
}

/** What the drawn `rows` add up to, one holding no amount counting 0.00. */
function sumDrawn(rows: readonly object[]): string {
  return centsToDecimal(
    rows.reduce((sum, row) => sum + ("amount" in row ? centsDrawn(String(row.amount)) : 0), 0),
  );
}

/** In cents, the amount a drawn row starts with, written as Spanish writes it, a supplement's with
 * its "+"; 0 for none. */
function centsDrawn(amount: string): number {
  const [figure] = amount.trim().replace(/^\+/u, "").split(/\s/u);
  if (!/^-?[\d.]+,\d{2}$/.test(figure!)) return 0;
  return decimalToCents(decimal(figure!.replaceAll(".", "").replace(",", ".")));
}
