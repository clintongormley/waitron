import { and, eq, inArray, sql } from "drizzle-orm";
import {
  invoiceCorrectionRefunds,
  invoiceCorrections,
  invoiceSeries,
  ownCorrectivesOf,
  refunds,
  saleReissues,
  saleSettlements,
  sales,
  type Transaction,
} from "@waitron/db";
import type { TillSaleResult } from "@waitron/orders-sales/receipt-sale-types.js";
import { SQL_VARIABLE_LIMIT } from "@waitron/store";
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

/** The full invoice a receipt was made into (`sale_reissues`), as its own paper names it. */
export type ReissuedAs = Pick<
  typeof sales.$inferSelect,
  "issuedAt" | "issuedOffsetMinutes" | "total" | "vatBreakdown"
> & {
  saleId: string;
  code: (typeof invoiceSeries.$inferSelect)["code"];
  number: (typeof sales.$inferSelect)["invoiceNumber"];
};

/** Of the receipts `receiptIds`, those made a full invoice, by receipt id: the full invoice each
 * was made into. One read per {@link SQL_VARIABLE_LIMIT} ids. */
export async function fullInvoicesOf(
  tx: Transaction,
  receiptIds: readonly string[],
): Promise<Map<string, ReissuedAs>> {
  const found = new Map<string, ReissuedAs>();
  for (let start = 0; start < receiptIds.length; start += SQL_VARIABLE_LIMIT) {
    const rows = await tx
      .select({
        receiptId: saleReissues.originalSaleId,
        saleId: sales.id,
        code: invoiceSeries.code,
        number: sales.invoiceNumber,
        issuedAt: sales.issuedAt,
        issuedOffsetMinutes: sales.issuedOffsetMinutes,
        total: sales.total,
        vatBreakdown: sales.vatBreakdown,
      })
      .from(saleReissues)
      .innerJoin(sales, eq(sales.id, saleReissues.invoiceSaleId))
      .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
      .where(
        inArray(saleReissues.originalSaleId, receiptIds.slice(start, start + SQL_VARIABLE_LIMIT)),
      );
    for (const { receiptId, ...invoice } of rows) found.set(receiptId, invoice);
  }
  return found;
}

/**
 * The completed refunds of corrections of the receipt `receiptId` and of its replacement: what its
 * full invoice's total already has taken off. Once the receipt is made a full invoice, every
 * correction that gives money back is filed against that invoice or its replacement
 * (`correctionTargetFor`) and prints its own refund, so these are the ones filed before it, whatever
 * order this box holds the rows in.
 */
async function refundsBeforeReissue(tx: Transaction, receiptId: SaleId): Promise<TenderRefund[]> {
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
        ownCorrectivesOf(sql`${sales}`, sql`${receiptId}`),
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
      await refundsBeforeReissue(tx, receiptId),
    )),
  };
}
