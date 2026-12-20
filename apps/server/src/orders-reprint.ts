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
import { AppError, type SaleId } from "@waitron/shared";
import { deliverOwedEarlier, owedEarlierDocumentsOf } from "./owed-earlier-documents.js";
import { enqueueReceiptCopy } from "./receipt-print.js";
import type { TradingContext } from "./trading-context.js";
import { readReceiptCopies } from "./receipt-version.js";
import type { TillSaleResult } from "./till-sale.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

/** A copy of each document {@link readReceiptCopies} reads, then of each earlier one still owed
 * ({@link owedEarlierDocumentsOf}); the first's job. A receipt copy files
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
  const owed = await owedEarlierDocumentsOf(tx, billId, sale.id);
  const copy = async (saleId: SaleId, ticket: TillSaleResult) => {
    const made = await enqueueReceiptCopy(
      tx,
      deps.tradingContext,
      ticket,
      saleId,
      printer,
      undefined,
      personId,
    );
    if (made === undefined) throw new Error("Cannot build a receipt without the taxpayer");
    await tx.insert(receiptReprints).values({ saleId, printJobId: made.jobId, personId });
    return made.jobId;
  };
  const jobIds = [];
  for (const { saleId, ticket } of await readReceiptCopies(
    deps.backend,
    tx,
    deps.tradingContext,
    billId,
    sale.id,
  ))
    jobIds.push(await copy(saleId, ticket));
  await deliverOwedEarlier(tx, owed, personId, async (saleId) =>
    copy(saleId, await readTransactionReceipt(deps.backend, tx, deps.tradingContext, saleId)),
  );
  return { jobId: jobIds[0]! };
}
