import { and, eq, isNotNull, type SQL } from "drizzle-orm";
import { cancelMail, invoiceDeliveries, saleReissues, sales, type Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { enqueuePrintJob, type EscSetting } from "@waitron/printing";
import { AppError, saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { reserveInvoiceDelivery } from "./invoice-delivery.js";
import { readReceiptEmailDeliveries } from "./invoice-delivery-status.js";
import { deliverOwedEarlier } from "./owed-earlier-documents.js";
import { noCompletedPrint } from "./owed-receipts.js";
import { requireReceiptBytes } from "./receipt-print.js";
import type { TradingContext } from "./trading-context.js";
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

/** {@link creditOf}, while its original has not gone out and none is on its way. */
async function owedCreditOf(tx: Transaction, invoiceSaleId: string): Promise<SaleId[]> {
  const credit = await creditOf(tx, invoiceSaleId, noCompletedPrint(tx));
  if (credit === undefined) return [];
  // `actions.email` is null while an attempt is active, which would refuse another.
  const status = await readReceiptEmailDeliveries(tx, credit, { emailAvailable: true });
  return status.originalCompleted || status.actions.email === null ? [] : [credit];
}

/** Ends, as `switched`, the email nothing has claimed of the credit filed beside `invoiceSaleId`. */
export async function endWaitingCreditEmail(tx: Transaction, invoiceSaleId: string): Promise<void> {
  const credit = await creditOf(tx, invoiceSaleId);
  if (credit === undefined) return;
  const [ended] = await tx
    .update(invoiceDeliveries)
    .set({ status: "failed", failureCode: "switched" })
    .where(
      and(
        eq(invoiceDeliveries.saleId, credit),
        eq(invoiceDeliveries.medium, "email"),
        eq(invoiceDeliveries.status, "queued"),
      ),
    )
    .returning({ id: invoiceDeliveries.id });
  if (ended !== undefined) await cancelMail(tx, `invoice:${ended.id}`);
}

/** Emails the credit owed with full invoice `invoiceSaleId` to the address that invoice goes to. One
 * that cannot be sent stays, or is recorded as, not delivered. */
export async function emailOwedCredit(
  tx: Transaction,
  invoiceSaleId: string,
  request: { requestKey: string; personId: string; recipient: string },
): Promise<void> {
  const owed = await owedCreditOf(tx, invoiceSaleId);
  await deliverOwedEarlier(tx, owed, request.personId, (creditId) =>
    reserveInvoiceDelivery(tx, creditId, { ...request, medium: "email" }),
  );
}

/** {@link emailOwedCredit}, printing its original on receipt printer `printer`. */
export async function printOwedCredit(
  tx: Transaction,
  deps: { backend: FiscalBackend; cfg: TradingContext },
  invoiceSaleId: string,
  personId: string,
  printer: ({ id: string } & EscSetting) | undefined,
): Promise<void> {
  const owed = await owedCreditOf(tx, invoiceSaleId);
  await deliverOwedEarlier(tx, owed, personId, async (creditId) => {
    if (printer === undefined) throw new AppError("receipt.no_printer", {});
    const ticket = await readTransactionReceipt(deps.backend, tx, deps.cfg, creditId);
    const bytes = await requireReceiptBytes(tx, deps.cfg, ticket, creditId, false, printer, null);
    await enqueuePrintJob(tx, printer.id, bytes, null, { saleId: creditId, receiptCopy: false });
  });
}
