import { and, eq } from "drizzle-orm";
import { removedLine, workingOrderLines, type Transaction } from "@waitron/db";
import {
  decimal,
  isZeroDecimal,
  subtractDecimal,
  thousandthsToDecimal,
  type Decimal,
} from "@waitron/shared";
import type { ReopenedBillChange } from "./bill-reopen-change.js";
import { pricedReceiptLines } from "./receipt-adjustments.js";
import type { TillSaleResult } from "./till-sale.js";
import type { PricedInvoice } from "./working-order-invoice.js";

type PrintedBillLines = Pick<TillSaleResult, "lines" | "billAdjustments">;

/**
 * The goods lines of a reopened bill as its close priced it, kept beside the correction it filed
 * (`bill_reopenings.printed_lines`), the invoice's advances left out: as a simplified receipt prints
 * them and as a full invoice does, since a receipt can be made a full invoice later. A dish taken
 * off the bill (`removedLine`) is left out, though the bill holds it at no charge. A change that
 * makes stored lines unreadable needs a new version.
 */
export interface KeptBillLines {
  version: 1;
  receipt: PrintedBillLines;
  invoice: PrintedBillLines;
  /** What the lines came to at each rate, before any advance, for the reader to check. */
  vatBreakdown: PricedInvoice["meal"]["vatBreakdown"];
}

type PrintedInvoice = Parameters<typeof pricedReceiptLines>[1];

/** The lines of the reopened bill as `change` priced it. */
export async function billLinesToKeep(
  tx: Transaction,
  { invoice }: Pick<ReopenedBillChange, "invoice">,
): Promise<KeptBillLines> {
  const printed = await withoutRemoved(tx, invoice);
  return {
    version: 1,
    receipt: await pricedReceiptLines(tx, printed, false),
    invoice: await pricedReceiptLines(tx, printed, true),
    vatBreakdown: invoice.meal.vatBreakdown,
  };
}

/** `invoice` as if what was taken off the bill had been deleted from it, as an unprinted bill's is. */
async function withoutRemoved(tx: Transaction, invoice: PrintedInvoice): Promise<PrintedInvoice> {
  const removed = new Map(
    (
      await tx
        .select({ id: workingOrderLines.id, quantity: workingOrderLines.quantity })
        .from(workingOrderLines)
        .where(
          and(eq(workingOrderLines.workingOrderId, invoice.id), removedLine(workingOrderLines.id)),
        )
    ).map(({ id, quantity }) => [id, thousandthsToDecimal(quantity)]),
  );
  if (removed.size === 0) return invoice;
  // One row can stand for a removed portion and one still on the bill, both free by the menu.
  const left = invoice.priced.lines.map(({ quantity }, i) => {
    const { id, lineIds = [id] } = invoice.identities[i]!;
    return lineIds.reduce<Decimal>(
      (rest, lineId) => subtractDecimal(rest, removed.get(lineId) ?? decimal("0")),
      decimal(quantity),
    );
  });
  const kept = left.flatMap((quantity, i) => (isZeroDecimal(quantity) ? [] : [i]));
  // A line's number and its parent's are positions in the list.
  const placeOf = new Map(kept.map((i, at) => [i + 1, at + 1]));
  return {
    ...invoice,
    priced: {
      ...invoice.priced,
      lines: kept.map((i, at) => {
        const line = invoice.priced.lines[i]!;
        const parentLineNo = placeOf.get(line.parentLineNo ?? 0) ?? null;
        return { ...line, lineNo: at + 1, parentLineNo, quantity: left[i]! };
      }),
    },
    gross: { ...invoice.gross, lines: kept.map((i) => invoice.gross.lines[i]!) },
    identities: kept.map((i) => invoice.identities[i]!),
  };
}
