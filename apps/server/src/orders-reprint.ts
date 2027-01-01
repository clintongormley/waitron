import "./errors.js";
import { and, eq } from "drizzle-orm";
import {
  receiptRollColumns,
  isReceiptPrinter,
  printers,
  receiptReprints,
  type Transaction,
} from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import { deliverOwedEarlier } from "./owed-earlier-documents.js";
import { enqueueReceiptAgain } from "./receipt-again.js";
import type { TradingContext } from "./trading-context.js";
import { saleOfOrder } from "./orders-sale.js";
import { billCopiesOf, type ReceiptCopy } from "./receipt-version.js";

/** Prints again each document {@link billCopiesOf} names for the sale {@link saleOfOrder} finds, own
 * documents first; the first's job and invoice number. It files nothing and uses document jobs,
 * which cannot open the drawer. */
export async function reprintOrderReceipt(
  tx: Transaction,
  deps: { backend: FiscalBackend; tradingContext: TradingContext },
  orderId: string,
  printerId: string,
  personId: string,
): Promise<{ jobId: string; invoiceNumber: string }> {
  const sale = await saleOfOrder(tx, orderId);
  const [printer] = await tx
    .select({ id: printers.id, ...receiptRollColumns })
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.id, printerId), eq(printers.active, true)));
  if (printer === undefined) throw new AppError("printer.not_found", { id: printerId });
  const { documents, owedEarlier } = await billCopiesOf(
    deps.backend,
    tx,
    deps.tradingContext,
    sale.workingOrderId,
    sale.saleId,
  );
  const copy = async ({ saleId, readTicket }: ReceiptCopy) => {
    const ticket = await readTicket();
    const made = await enqueueReceiptAgain(
      tx,
      deps.tradingContext,
      ticket,
      saleId,
      printer,
      undefined,
      personId,
    );
    if (made === undefined) throw new Error("Cannot build a receipt without the taxpayer");
    if (made.receiptCopy)
      await tx.insert(receiptReprints).values({ saleId, printJobId: made.jobId, personId });
    return { jobId: made.jobId, invoiceNumber: ticket.invoiceNumber };
  };
  const copies = [];
  for (const document of documents) copies.push(await copy(document));
  await deliverOwedEarlier(tx, owedEarlier, personId, copy);
  return copies[0]!;
}
