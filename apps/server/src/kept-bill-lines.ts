import type { Transaction } from "@waitron/db";
import { productKey } from "./added-rows.js";
import type { ReopenedBillChange } from "./bill-reopen-change.js";
import { pricedReceiptLines } from "./receipt-adjustments.js";
import type { TillSaleResult } from "./till-sale.js";
import type { PricedInvoice } from "./working-order-invoice.js";

type PrintedBillLines = Pick<TillSaleResult, "lines" | "billAdjustments">;

/**
 * The goods lines of a reopened bill as its close priced it, kept beside the correction it filed
 * (`bill_reopenings.printed_lines`), the invoice's advances left out: as a simplified receipt prints
 * them and as a full invoice does, since a receipt can be made a full invoice later. A change that
 * makes stored lines unreadable needs a new version.
 */
export interface KeptBillLines {
  version: 1;
  /** The {@link productKey} of each line of either form, in their order. */
  products: string[];
  receipt: PrintedBillLines;
  invoice: PrintedBillLines;
  /** What the lines came to at each rate, before any advance, for the reader to check. */
  vatBreakdown: PricedInvoice["meal"]["vatBreakdown"];
}

/** The lines of the reopened bill as `change` priced it. */
export async function billLinesToKeep(
  tx: Transaction,
  { invoice }: Pick<ReopenedBillChange, "invoice">,
): Promise<KeptBillLines> {
  return {
    version: 1,
    products: invoice.priced.lines.map(productKey),
    receipt: await pricedReceiptLines(tx, invoice, false),
    invoice: await pricedReceiptLines(tx, invoice, true),
    vatBreakdown: invoice.meal.vatBreakdown,
  };
}
