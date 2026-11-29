import { eq } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { sales, type Transaction } from "@waitron/db";

/** The receipt header a sale recorded when it was issued. */
export interface SaleLetterhead {
  departmentId: string | null;
  tradingName: string;
  printTradingName: boolean;
}

/** The columns of a sale row that {@link readSaleLetterhead} reads. */
export type SaleLetterheadRow = Pick<
  typeof sales.$inferSelect,
  "correctsSaleId" | "receiptDepartmentId" | "receiptTradingName" | "receiptPrintsTradingName"
>;

const corrected = alias(sales, "corrected");
const replaced = alias(sales, "replaced");

/** The invoice at the start of `saleId`'s correction links, read in one lookup. */
async function readFirstInvoice(
  tx: Transaction,
  saleId: string,
): Promise<SaleLetterheadRow | undefined> {
  // Flat: with a nested object per alias of `sales`, drizzle answered the joined row as null.
  const [row] = await tx
    .select({
      correctsSaleId: sales.correctsSaleId,
      receiptDepartmentId: sales.receiptDepartmentId,
      receiptTradingName: sales.receiptTradingName,
      receiptPrintsTradingName: sales.receiptPrintsTradingName,
      correctedCorrectsSaleId: corrected.correctsSaleId,
      correctedDepartmentId: corrected.receiptDepartmentId,
      correctedTradingName: corrected.receiptTradingName,
      correctedPrintsTradingName: corrected.receiptPrintsTradingName,
      replacedDepartmentId: replaced.receiptDepartmentId,
      replacedTradingName: replaced.receiptTradingName,
      replacedPrintsTradingName: replaced.receiptPrintsTradingName,
    })
    .from(sales)
    .leftJoin(corrected, eq(corrected.id, sales.correctsSaleId))
    .leftJoin(replaced, eq(replaced.id, corrected.correctsSaleId))
    .where(eq(sales.id, saleId));
  if (row === undefined) return undefined;
  // Two links at most: a corrective of a replacement, which replaced an invoice that corrects
  // nothing (record-replacement.ts refuses to replace a corrective; correction-eligibility.ts
  // refuses to correct one).
  if (row.correctsSaleId === null) return row;
  if (row.correctedCorrectsSaleId === null)
    return {
      correctsSaleId: null,
      receiptDepartmentId: row.correctedDepartmentId,
      receiptTradingName: row.correctedTradingName,
      receiptPrintsTradingName: row.correctedPrintsTradingName,
    };
  return {
    correctsSaleId: null,
    receiptDepartmentId: row.replacedDepartmentId,
    receiptTradingName: row.replacedTradingName,
    receiptPrintsTradingName: row.replacedPrintsTradingName,
  };
}

/**
 * The letterhead `sale`'s documents carry: the receipt header it recorded, or, for a corrective
 * or a replacement, which record none, the header of the invoice it corrects or replaces, past a
 * replacement to the invoice that replacement replaced. Null when that invoice recorded no
 * header. Given the sale's row, an invoice that corrects nothing needs no lookup.
 */
export async function readSaleLetterhead(
  tx: Transaction,
  sale: string | SaleLetterheadRow,
): Promise<SaleLetterhead | null> {
  const first =
    typeof sale === "string"
      ? await readFirstInvoice(tx, sale)
      : sale.correctsSaleId === null
        ? sale
        : await readFirstInvoice(tx, sale.correctsSaleId);
  if (first?.receiptTradingName == null) return null;
  return {
    departmentId: first.receiptDepartmentId,
    tradingName: first.receiptTradingName,
    // sales_receipt_header_ck records both or neither.
    printTradingName: first.receiptPrintsTradingName!,
  };
}
