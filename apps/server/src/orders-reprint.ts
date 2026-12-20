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
import { deliverOwedEarlier } from "./owed-earlier-documents.js";
import { enqueueReceiptCopy } from "./receipt-print.js";
import type { TradingContext } from "./trading-context.js";
import { billCopiesOf, type ReceiptCopy } from "./receipt-version.js";

/** A copy of each document {@link billCopiesOf} names, own documents first; the first's job. A
 * receipt copy files nothing and uses a document job, which cannot open the drawer. */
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
  const { documents, owedEarlier } = await billCopiesOf(
    deps.backend,
    tx,
    deps.tradingContext,
    billId,
    sale.id,
  );
  const copy = async ({ saleId, readTicket }: ReceiptCopy) => {
    const made = await enqueueReceiptCopy(
      tx,
      deps.tradingContext,
      await readTicket(),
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
  for (const document of documents) jobIds.push(await copy(document));
  await deliverOwedEarlier(tx, owedEarlier, personId, copy);
  return { jobId: jobIds[0]! };
}
