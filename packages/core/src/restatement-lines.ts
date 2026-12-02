import "./errors.js";
import type { saleLines } from "@waitron/db";
import { AppError, decimalToCents } from "@waitron/shared";
import { receiptGrosses } from "./filed-grosses.js";
import type { StoredSplit } from "./restatement-figures.js";

type Row = Pick<
  typeof saleLines.$inferSelect,
  "lineTotal" | "lineGross" | "vatRate" | "correctsLineId"
> & { setMenuPart?: number | null };

/** A sale's stored rows and its stored VAT split, which gives a row stating no gross its own. */
export interface SaleRows {
  rows: readonly Row[];
  vatBreakdown: StoredSplit;
}

/**
 * Refuses with `sale.correction_amount_invalid` a restatement whose rows, counted with every
 * version before it, take off an invoice line more than its own price (its gross less any divided
 * set menu's share it carries) or than that share, or less than nothing off either: the corrected
 * bill a restatement prints (`readRestatedInvoice`, apps/server) shows a line's discount only
 * between nothing and that price. A row's gross taken off a share is its `setMenuPart`; a row
 * naming a line not on the invoice is left to `sale.correction_line_not_on_invoice`.
 */
export function refuseRestatementPastLines(
  invoice: SaleRows & { rows: readonly (Row & { id: string })[] },
  versions: readonly SaleRows[],
): void {
  const invoiceGrosses = receiptGrosses(invoice.rows, invoice.vatBreakdown);
  const taken = new Map<string, { sold: number; part: number }>();
  for (const version of versions) {
    const rows = version.rows.map((row, index) => ({ ...row, id: String(index) }));
    const grosses = receiptGrosses(rows, version.vatBreakdown);
    for (const row of rows) {
      if (row.correctsLineId === null || !invoiceGrosses.has(row.correctsLineId)) continue;
      const part = -(row.setMenuPart ?? 0);
      const was = taken.get(row.correctsLineId) ?? { sold: 0, part: 0 };
      taken.set(row.correctsLineId, {
        sold: was.sold - decimalToCents(grosses.get(row.id)!) - part,
        part: was.part + part,
      });
    }
  }
  for (const line of invoice.rows) {
    const { sold, part } = taken.get(line.id) ?? { sold: 0, part: 0 };
    const share = Math.max(line.setMenuPart ?? 0, 0);
    const price = Math.max(decimalToCents(invoiceGrosses.get(line.id)!) - share, 0);
    if (sold < 0 || sold > price || part < 0 || part > share) {
      throw new AppError("sale.correction_amount_invalid", {});
    }
  }
}
