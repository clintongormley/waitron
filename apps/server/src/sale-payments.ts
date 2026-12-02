import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  invoiceCorrectionRefunds,
  invoiceCorrections,
  ownCorrectivesOf,
  refunds,
  saleReissues,
  saleSettlements,
  sales,
  tenders,
  type Transaction,
} from "@waitron/db";
import type { BillTenderLine, TillSaleResult } from "@waitron/orders-sales/receipt-sale-types.js";
import { centsToDecimal, saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { readReceiptPayments, receiptRefundOf, type TenderRefund } from "./receipt-payments.js";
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
      method: refunds.method,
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

async function directCardLines(
  tx: Transaction,
  saleId: SaleId,
  workingOrderId: string | null,
  givenBack: readonly TenderRefund[],
): Promise<BillTenderLine[]> {
  const cashReturns = givenBack.flatMap((refund) =>
    refund.method === "cash" && refund.tenderId !== null ? [refund.tenderId] : [],
  );
  if (cashReturns.length === 0) return [];
  const rows = await tx
    .select({ id: tenders.id, amount: tenders.amount, tip: tenders.tipAmount })
    .from(tenders)
    .where(
      and(
        eq(tenders.saleId, saleId),
        eq(tenders.method, "card"),
        isNull(tenders.billPaymentId),
        inArray(tenders.id, cashReturns),
      ),
    )
    .orderBy(tenders.settledAt, sql`${tenders}.rowid`);
  const lines: BillTenderLine[] = [];
  for (const row of rows) {
    const own = givenBack.filter((refund) => refund.tenderId === row.id);
    const amount =
      row.amount - own.reduce((sum, refund) => sum + refund.appliedAmount + refund.tipAmount, 0);
    if (amount <= 0) continue;
    const tender = await readTenderBlock(tx, saleId, workingOrderId, row.id);
    if (tender.method !== "card") continue;
    const { charged: _charged, ...card } = tender;
    lines.push({
      ...card,
      amount: centsToDecimal(amount),
      tip: centsToDecimal(row.tip - own.reduce((sum, refund) => sum + refund.tipAmount, 0)),
      refunds: own.map(receiptRefundOf),
    });
  }
  return lines;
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
  const tender = await readTenderBlock(tx, receiptId, receipt!.workingOrderId);
  const givenBack = await refundsBeforeReissue(tx, receiptId);
  const bill = await readReceiptPayments(
    tx,
    receiptId,
    receipt!.workingOrderId,
    receipt!.settlementId !== null,
    givenBack,
  );
  const direct = await directCardLines(tx, receiptId, receipt!.workingOrderId, givenBack);
  return {
    tender,
    ...bill,
    ...(direct.length === 0 ? {} : { payments: [...(bill.payments ?? []), ...direct] }),
  };
}
