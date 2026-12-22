import { and, eq, isNotNull } from "drizzle-orm";
import { saleReissues, sales, type Transaction } from "@waitron/db";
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
 * The credit Make a full invoice filed beside full invoice `invoiceSaleId`, while its original has
 * not gone out and none is on its way; empty for any other sale. The corrective Change customer
 * files is no such credit: it is a full invoice, sent by itself.
 */
async function owedCreditOf(tx: Transaction, invoiceSaleId: string): Promise<SaleId[]> {
  const [credit] = await tx
    .select({ id: sales.id })
    .from(saleReissues)
    .innerJoin(sales, eq(sales.id, saleReissues.creditSaleId))
    .where(
      and(
        eq(saleReissues.invoiceSaleId, invoiceSaleId),
        isNotNull(sales.creditsSaleId),
        noCompletedPrint(tx),
      ),
    );
  if (credit === undefined) return [];
  // `actions.email` is null while an attempt is active, which would refuse another.
  const status = await readReceiptEmailDeliveries(tx, credit.id, { emailAvailable: true });
  return status.originalCompleted || status.actions.email === null ? [] : [brandSaleId(credit.id)];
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
