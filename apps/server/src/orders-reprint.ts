import "./errors.js";
import { and, eq } from "drizzle-orm";
import {
  receiptRollColumns,
  isReceiptPrinter,
  printers,
  receiptReprints,
  sales,
  type Transaction,
} from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import { enqueueReceiptCopy } from "./receipt-print.js";
import type { TradingContext } from "./trading-context.js";
import { readReceiptCopies } from "./receipt-version.js";

/** A copy of each document {@link readReceiptCopies} reads; the first's job. A receipt copy files
 * nothing and uses a document job, which cannot open the drawer. */
export async function reprintOrderReceipt(
  tx: Transaction,
  deps: { backend: FiscalBackend; tradingContext: TradingContext },
  billId: string,
  printerId: string,
  personId: string,
): Promise<{ jobId: string }> {
  const [sale] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, billId));
  if (sale === undefined) throw new AppError("working_order.not_found", { workingOrderId: billId });
  const [printer] = await tx
    .select({ id: printers.id, ...receiptRollColumns })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.id, printerId), eq(printers.active, true)));
  if (printer === undefined) throw new AppError("printer.not_found", { id: printerId });
  const jobIds = [];
  for (const { saleId, ticket } of await readReceiptCopies(
    deps.backend,
    tx,
    deps.tradingContext,
    billId,
    sale.id,
  )) {
    const copy = await enqueueReceiptCopy(
      tx,
      deps.tradingContext,
      ticket,
      saleId,
      printer,
      undefined,
      personId,
    );
    if (copy === undefined) throw new Error("Cannot build a receipt without the taxpayer");
    await tx.insert(receiptReprints).values({ saleId, printJobId: copy.jobId, personId });
    jobIds.push(copy.jobId);
  }
  return { jobId: jobIds[0]! };
}
