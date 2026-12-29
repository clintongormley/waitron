import { and, eq, isNotNull, ne } from "drizzle-orm";
import { printJobs, saleReissues, sales, type Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { enqueuePrintJob, originalPrintDoneOrTrying, type EscSetting } from "@waitron/printing";
import { AppError, saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { readInvoicePrinterChoices } from "./document-printer-offers.js";
import { reserveInvoiceDelivery } from "./invoice-delivery.js";
import { readReceiptEmailDeliveries, type PrinterOffer } from "./invoice-delivery-status.js";
import { deliverOwedEarlier, endPrintsForEmail, owedEarlierOf } from "./owed-earlier-documents.js";
import { requireReceiptBytes, resolveInvoicePrinter } from "./receipt-print.js";
import type { OriginConfig, TradingContext } from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

/**
 * The credit Make a full invoice filed beside full invoice `invoiceSaleId`; undefined for any other
 * sale. The corrective Change customer files is no such credit: it is a full invoice, sent by itself.
 */
async function creditOf(tx: Transaction, invoiceSaleId: string): Promise<SaleId | undefined> {
  const [credit] = await tx
    .select({ id: sales.id })
    .from(saleReissues)
    .innerJoin(sales, eq(sales.id, saleReissues.creditSaleId))
    .where(and(eq(saleReissues.invoiceSaleId, invoiceSaleId), isNotNull(sales.creditsSaleId)));
  return credit && brandSaleId(credit.id);
}

/** Whether `saleId` is the full invoice Make a full invoice or Change customer filed. */
export async function isReissue(tx: Transaction, saleId: string): Promise<boolean> {
  const [reissue] = await tx
    .select({ id: saleReissues.id })
    .from(saleReissues)
    .where(eq(saleReissues.invoiceSaleId, saleId));
  return reissue !== undefined;
}

/** Whether `saleId` is a full invoice made from a receipt whose original has not gone out. */
export async function owesInvoiceMadeFromReceipt(
  tx: Transaction,
  saleId: string,
): Promise<boolean> {
  return (await creditOf(tx, saleId)) !== undefined && (await originalOwed(tx, saleId));
}

async function originalOwed(tx: Transaction, saleId: string): Promise<boolean> {
  const status = await readReceiptEmailDeliveries(tx, saleId, { emailAvailable: false });
  return !status.originalCompleted;
}

/**
 * The printer `cfg`'s device prints full invoices on; when it has none, its receipt printer for a
 * full invoice {@link isReissue} names, while that invoice's original has not gone out.
 */
export function invoicePrinterOffer(
  tx: Transaction,
  cfg: Pick<OriginConfig, "origin">,
): PrinterOffer {
  return async ({ id }) => {
    const printer = await resolveInvoicePrinter(tx, cfg.origin);
    if (printer !== undefined) return [printer];
    if (!(await isReissue(tx, id)) || !(await originalOwed(tx, id))) return [];
    return (await readInvoicePrinterChoices(tx, cfg.origin))
      .filter(({ own }) => own === "receipt")
      .map(({ id, name, kind }) => ({ id, name, kind }));
  };
}

/** {@link creditOf}, while {@link owedEarlierOf} finds it still owed to the guest. */
async function owedCreditOf(tx: Transaction, invoiceSaleId: string): Promise<SaleId[]> {
  const credit = await creditOf(tx, invoiceSaleId);
  if (credit === undefined) return [];
  return owedEarlierOf(tx, [credit], brandSaleId(invoiceSaleId));
}

/** Emails the credit owed with full invoice `invoiceSaleId`, whose original goes to the same
 * address, ending a print of the credit that waits. Once a print of either was ended
 * (`printEnded`: the invoice's), a credit that cannot go too refuses the request. */
export async function emailOwedCredit(
  tx: Transaction,
  invoiceSaleId: string,
  request: { requestKey: string; personId: string; recipient: string },
  printEnded = false,
): Promise<void> {
  const credit = await creditOf(tx, invoiceSaleId);
  if (credit === undefined) return;
  const email = (creditId: SaleId) =>
    reserveInvoiceDelivery(tx, creditId, { ...request, medium: "email" });
  const creditEnded = await endPrintsForEmail(tx, credit);
  const owed = creditEnded ? [credit] : await owedCreditOf(tx, invoiceSaleId);
  if (!creditEnded && !printEnded) return deliverOwedEarlier(tx, owed, request.personId, email);
  for (const creditId of owed) await email(creditId);
  const [printing] = await tx
    .select({ id: printJobs.id })
    .from(printJobs)
    .where(and(originalPrintDoneOrTrying(credit), ne(printJobs.status, "done")));
  if (printing !== undefined) throw new AppError("invoice_delivery.active", {});
}

/** Prints the original of the credit owed with full invoice `invoiceSaleId`, whose original prints,
 * on receipt printer `printer`; with none, does nothing. */
export async function printOwedCredit(
  tx: Transaction,
  deps: { backend: FiscalBackend; cfg: TradingContext },
  invoiceSaleId: string,
  personId: string,
  printer: ({ id: string } & EscSetting) | undefined,
): Promise<void> {
  if (printer === undefined) return;
  const owed = await owedCreditOf(tx, invoiceSaleId);
  await deliverOwedEarlier(tx, owed, personId, async (creditId) => {
    const ticket = await readTransactionReceipt(deps.backend, tx, deps.cfg, creditId);
    const bytes = await requireReceiptBytes(tx, deps.cfg, ticket, creditId, false, printer, null);
    await enqueuePrintJob(tx, printer.id, bytes, null, { saleId: creditId, receiptCopy: false });
  });
}
