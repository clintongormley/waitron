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
 * Whether a restatement whose rows `change`, counted with the rows of every version before it
 * (`earlier`), takes off each invoice line no more than its own price (its gross less any divided
 * set menu's share it carries) and no more than that share, and no less than nothing off either:
 * the corrected bill a restatement prints (`readRestatedInvoice`, apps/server) shows a line's
 * discount only between nothing and that price. A deduction line (a gross below zero) is taken
 * nothing or exactly all, reversed whole. False when `change` takes a line past one; earlier
 * versions already past a limit are refused with `sale.correction_history_unusable`. A row's gross
 * taken off a share is its `setMenuPart`; a row naming a line not on the invoice is left to
 * `sale.correction_line_not_on_invoice`.
 */
export function restatesWithinLines(
  invoice: { rows: readonly (Row & { id: string })[]; vatBreakdown: StoredSplit },
  earlier: readonly SaleRows[],
  change: SaleRows,
): boolean {
  const invoiceGrosses = receiptGrosses(invoice.rows, invoice.vatBreakdown);
  const taken = new Map<string, { sold: number; part: number }>();
  const count = (version: SaleRows) => {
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
  };
  const pastALimit = () =>
    invoice.rows.some((line) => {
      const { sold, part } = taken.get(line.id) ?? { sold: 0, part: 0 };
      const gross = decimalToCents(invoiceGrosses.get(line.id)!);
      if (gross < 0) return sold !== 0 && sold !== gross;
      const share = Math.max(line.setMenuPart ?? 0, 0);
      const price = Math.max(gross - share, 0);
      return sold < 0 || sold > price || part < 0 || part > share;
    });
  for (const version of earlier) count(version);
  if (pastALimit()) throw new AppError("sale.correction_history_unusable", {});
  count(change);
  return !pastALimit();
}
