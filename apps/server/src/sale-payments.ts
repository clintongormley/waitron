import { and, eq, sql } from "drizzle-orm";
import {
  correctivesOf,
  invoiceCorrectionRefunds,
  invoiceCorrections,
  refunds,
  saleReissues,
  saleSettlements,
  sales,
  type Transaction,
} from "@waitron/db";
import type { TillSaleResult } from "@waitron/orders-sales/receipt-sale-types.js";
import { saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { readReceiptPayments, type TenderRefund } from "./receipt-payments.js";
import { readTenderBlock } from "./till-sale.js";

type PaidSale = Pick<
  typeof sales.$inferSelect,
  "id" | "workingOrderId" | "counterpartyTaxId" | "correctsSaleId"
>;

/** The sale a correction opened from `saleId` is kept on: for a receipt's full invoice
 * (`sale_reissues`), the receipt, which holds the payments; otherwise `saleId` itself. */
export async function correctionSaleOf(tx: Transaction, saleId: SaleId): Promise<SaleId> {
  const [reissue] = await tx
    .select({ receiptId: saleReissues.originalSaleId })
    .from(saleReissues)
    .where(eq(saleReissues.invoiceSaleId, saleId));
  return reissue === undefined ? saleId : (reissue.receiptId as SaleId);
}

/**
 * The completed refunds of corrections of the receipt `receiptId` filed before its full invoice
 * `invoiceId`: what that invoice's total already has taken off. A correction filed later corrects
 * the full invoice and prints its own refund. "Before" is `rowid` order, as `invoice-typing.ts`
 * reads it.
 */
async function refundsBeforeReissue(
  tx: Transaction,
  receiptId: SaleId,
  invoiceId: string,
): Promise<TenderRefund[]> {
  return tx
    .select({
      tenderId: refunds.tenderId,
      appliedAmount: refunds.appliedAmount,
      tipAmount: refunds.tipAmount,
    })
    .from(refunds)
    .innerJoin(invoiceCorrectionRefunds, eq(invoiceCorrectionRefunds.tenderRefundId, refunds.id))
    .innerJoin(
      invoiceCorrections,
      eq(invoiceCorrections.id, invoiceCorrectionRefunds.invoiceCorrectionId),
    )
    .innerJoin(sales, eq(sales.id, invoiceCorrections.correctiveSaleId))
    .where(
      and(
        eq(refunds.saleId, receiptId),
        eq(refunds.state, "completed"),
        correctivesOf(sql`${sales}`, sql`${receiptId}`),
        sql`${sales}.rowid < (select invoice.rowid from sales invoice where invoice.id = ${invoiceId})`,
      ),
    )
    .orderBy(refunds.completedAt, sql`${refunds}.rowid`);
}

/**
 * The payments a sale's paper lists, and what it still owes. A full invoice a receipt was made into
 * (`sale_reissues`) moved no money: it lists the receipt's payments, settled as the receipt is,
 * less the refunds its own total already has taken off. The credit cancelling that receipt has none
 * of its own and lists nothing.
 */
export async function readSalePayments(
  tx: Transaction,
  sale: PaidSale,
  settled: boolean,
): Promise<Pick<TillSaleResult, "tender" | "payments" | "owed">> {
  const saleId = brandSaleId(sale.id);
  const receiptId =
    sale.counterpartyTaxId === null || sale.correctsSaleId !== null
      ? saleId
      : await correctionSaleOf(tx, saleId);
  if (receiptId === saleId) {
    return {
      tender: await readTenderBlock(tx, saleId, sale.workingOrderId),
      ...(await readReceiptPayments(tx, saleId, sale.workingOrderId, settled)),
    };
  }
  const [receipt] = await tx
    .select({ workingOrderId: sales.workingOrderId, settlementId: saleSettlements.id })
    .from(sales)
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .where(eq(sales.id, receiptId));
  return {
    tender: await readTenderBlock(tx, receiptId, receipt!.workingOrderId),
    ...(await readReceiptPayments(
      tx,
      receiptId,
      receipt!.workingOrderId,
      receipt!.settlementId !== null,
      await refundsBeforeReissue(tx, receiptId, sale.id),
    )),
  };
}
