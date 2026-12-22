import { and, eq, isNotNull, ne, not, type SQL } from "drizzle-orm";
import {
  invoiceDeliveries,
  isReceiptPrinter,
  printers,
  printJobs,
  receiptRollColumns,
  saleReissues,
  sales,
  type Transaction,
} from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { enqueuePrintJob, type EscSetting } from "@waitron/printing";
import { AppError, saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { readInvoicePrinterChoices } from "./document-printer-offers.js";
import {
  endQueuedEmails,
  reserveInvoiceDelivery,
  type InvoiceDelivery,
} from "./invoice-delivery.js";
import { readReceiptEmailDeliveries, type PrinterOffer } from "./invoice-delivery-status.js";
import { optionalDocument } from "./optional-document.js";
import { deliverOwedEarlier } from "./owed-earlier-documents.js";
import { noCompletedPrint, noOriginalDelivery, printMayStillCome } from "./owed-receipts.js";
import { requireReceiptBytes, resolveInvoicePrinter } from "./receipt-print.js";
import type { OriginConfig, TradingContext } from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import "./errors.js";

/**
 * The credit Make a full invoice filed beside full invoice `invoiceSaleId`, if `only` keeps it;
 * undefined for any other sale. The corrective Change customer files is no such credit: it is a full
 * invoice, sent by itself.
 */
async function creditOf(
  tx: Transaction,
  invoiceSaleId: string,
  only?: SQL,
): Promise<SaleId | undefined> {
  const [credit] = await tx
    .select({ id: sales.id })
    .from(saleReissues)
    .innerJoin(sales, eq(sales.id, saleReissues.creditSaleId))
    .where(
      and(eq(saleReissues.invoiceSaleId, invoiceSaleId), isNotNull(sales.creditsSaleId), only),
    );
  return credit && brandSaleId(credit.id);
}

/** Whether `saleId` is a full invoice made from a receipt whose original has not gone out. */
export async function owesInvoiceMadeFromReceipt(
  tx: Transaction,
  saleId: string,
): Promise<boolean> {
  if ((await creditOf(tx, saleId)) === undefined) return false;
  const status = await readReceiptEmailDeliveries(tx, saleId, { emailAvailable: false });
  return !status.originalCompleted;
}

/**
 * The printer `cfg`'s device prints full invoices on; when it has none, its receipt printer for a
 * full invoice made from a receipt, while that invoice's original has not gone out.
 */
export function invoicePrinterOffer(
  tx: Transaction,
  cfg: Pick<OriginConfig, "origin">,
): PrinterOffer {
  return async ({ id }) => {
    const printer = await resolveInvoicePrinter(tx, cfg.origin);
    if (printer !== undefined) return [printer];
    if (!(await owesInvoiceMadeFromReceipt(tx, id))) return [];
    return (await readInvoicePrinterChoices(tx, cfg.origin))
      .filter(({ own }) => own === "receipt")
      .map(({ id, name, kind }) => ({ id, name, kind }));
  };
}

/**
 * {@link creditOf}, while no receipt printer has printed it, no print of it may still come out
 * ({@link printMayStillCome}) and no email of it waits, is going or was sent. Unlike
 * `noDeliveryDoneOrUnderway`, one whose email may have arrived is owed while an email of the
 * invoice may have too, so sending the invoice again knowingly repeats both.
 */
async function owedCreditOf(tx: Transaction, invoiceSaleId: string): Promise<SaleId[]> {
  const [uncertain] = await tx
    .select({ id: invoiceDeliveries.id })
    .from(invoiceDeliveries)
    .where(
      and(
        eq(invoiceDeliveries.saleId, invoiceSaleId),
        eq(invoiceDeliveries.medium, "email"),
        eq(invoiceDeliveries.designation, "original"),
        eq(invoiceDeliveries.status, "unknown"),
      ),
    )
    .limit(1);
  const credit = await creditOf(
    tx,
    invoiceSaleId,
    and(
      noCompletedPrint(tx),
      not(printMayStillCome(tx, sales.id)),
      noOriginalDelivery(tx, sales.id, [
        "queued",
        "sending",
        "sent",
        ...(uncertain === undefined ? (["unknown"] as const) : []),
      ]),
    ),
  );
  return credit === undefined ? [] : [credit];
}

/**
 * Ends the original email, waiting for any address but `keepTo`, of the credit filed beside
 * `invoiceSaleId`, and answers that credit unless a receipt printer has printed it: it is then owed
 * whatever {@link owedCreditOf} says.
 */
export async function endWaitingCreditEmail(
  tx: Transaction,
  invoiceSaleId: string,
  keepTo?: string,
): Promise<SaleId[]> {
  const credit = await creditOf(tx, invoiceSaleId);
  if (credit === undefined) return [];
  const ended = await optionalDocument(tx, "deliverReissueCredit", credit, () =>
    endQueuedEmails(
      tx,
      and(
        eq(invoiceDeliveries.saleId, credit),
        eq(invoiceDeliveries.designation, "original"),
        keepTo === undefined ? undefined : ne(invoiceDeliveries.recipient, keepTo),
      )!,
    ),
  );
  if (!ended?.length) return [];
  return (await creditOf(tx, invoiceSaleId, noCompletedPrint(tx))) === undefined ? [] : [credit];
}

/** Whether an original of full invoice `invoiceSaleId` was emailed to `recipient` and sent. */
async function originalEmailedTo(
  tx: Transaction,
  invoiceSaleId: string,
  recipient: string,
): Promise<boolean> {
  const [sent] = await tx
    .select({ id: invoiceDeliveries.id })
    .from(invoiceDeliveries)
    .where(
      and(
        eq(invoiceDeliveries.saleId, invoiceSaleId),
        eq(invoiceDeliveries.medium, "email"),
        eq(invoiceDeliveries.designation, "original"),
        eq(invoiceDeliveries.status, "sent"),
        eq(invoiceDeliveries.recipient, recipient),
      ),
    )
    .limit(1);
  return sent !== undefined;
}

/**
 * Emails the credit owed with full invoice `invoiceSaleId` to the address that invoice goes to. With
 * the invoice's original, that replaces any other address its email still waits for. A duplicate may
 * go to somebody other than the customer, so it takes the credit only to an address an original was
 * emailed to. A credit that cannot be sent stays, or is recorded as, not delivered.
 */
export async function emailOwedCredit(
  tx: Transaction,
  invoiceSaleId: string,
  designation: InvoiceDelivery["designation"],
  request: { requestKey: string; personId: string; recipient: string },
): Promise<void> {
  const original = designation === "original";
  if (!original && !(await originalEmailedTo(tx, invoiceSaleId, request.recipient))) return;
  const moved = original ? await endWaitingCreditEmail(tx, invoiceSaleId, request.recipient) : [];
  const owed = moved.length > 0 ? moved : await owedCreditOf(tx, invoiceSaleId);
  await deliverOwedEarlier(tx, owed, request.personId, (creditId) =>
    reserveInvoiceDelivery(tx, creditId, { ...request, medium: "email" }),
  );
}

/** Prints the original of the credit owed with full invoice `invoiceSaleId` on receipt printer
 * `printer`; `moved` is the credit {@link endWaitingCreditEmail} answered, if the caller ended one.
 * One that cannot be printed stays, or is recorded as, not delivered. */
export async function printOwedCredit(
  tx: Transaction,
  deps: { backend: FiscalBackend; cfg: TradingContext },
  invoiceSaleId: string,
  personId: string,
  printer: ({ id: string } & EscSetting) | undefined,
  moved: SaleId[] = [],
): Promise<void> {
  const owed = moved.length > 0 ? moved : await owedCreditOf(tx, invoiceSaleId);
  await deliverOwedEarlier(tx, owed, personId, async (creditId) => {
    if (printer === undefined) throw new AppError("receipt.no_printer", {});
    const ticket = await readTransactionReceipt(deps.backend, tx, deps.cfg, creditId);
    const bytes = await requireReceiptBytes(tx, deps.cfg, ticket, creditId, false, printer, null);
    await enqueuePrintJob(tx, printer.id, bytes, null, { saleId: creditId, receiptCopy: false });
  });
}

/** The receipt printer of print job `jobId`. */
export async function printerOfJob(
  tx: Transaction,
  jobId: string,
): Promise<({ id: string } & EscSetting) | undefined> {
  const [printer] = await tx
    .select({ id: printers.id, ...receiptRollColumns })
    .from(printJobs)
    .innerJoin(printers, and(isReceiptPrinter(), eq(printers.id, printJobs.printerId)))
    .where(eq(printJobs.id, jobId));
  return printer;
}
