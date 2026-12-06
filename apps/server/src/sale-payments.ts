import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  invoiceCorrectionRefunds,
  invoiceCorrections,
  ownCorrectivesOf,
  refunds,
  saleLines,
  saleReissues,
  saleSettlements,
  sales,
  type Transaction,
} from "@waitron/db";
import type { TillSaleResult } from "@waitron/orders-sales/receipt-sale-types.js";
import { saleId as brandSaleId, type SaleId } from "@waitron/shared";
import {
  listed,
  readBillTenderLines,
  readReceiptPayments,
  type TenderRefund,
} from "./receipt-payments.js";
import { readTenderBlock } from "./till-sale.js";

type PaidSale = Pick<
  typeof sales.$inferSelect,
  "id" | "workingOrderId" | "counterpartyTaxId" | "correctsSaleId"
>;

/** For a receipt's full invoice (`sale_reissues`), the receipt it was made from, which holds the
 * payments; otherwise `saleId` itself. A correction opened from `saleId` is kept on this sale. */
export async function correctionSaleOf(tx: Transaction, saleId: SaleId): Promise<SaleId> {
  const [reissue] = await tx
    .select({ receiptId: saleReissues.originalSaleId })
    .from(saleReissues)
    .where(eq(saleReissues.invoiceSaleId, saleId));
  return reissue === undefined ? saleId : (reissue.receiptId as SaleId);
}

/** The sale holding `saleId`'s payments: for a replacement, the one holding the replaced invoice's
 * ({@link correctionSaleOf}), since a replacement moves no money; otherwise
 * `correctionSaleOf(saleId)`. */
export async function paymentSaleOf(tx: Transaction, saleId: SaleId): Promise<SaleId> {
  const [sale] = await tx
    .select({ replaced: sales.correctsSaleId, replaces: sales.replacesOriginal })
    .from(sales)
    .where(eq(sales.id, saleId));
  return correctionSaleOf(
    tx,
    sale?.replaces === true && sale.replaced !== null ? brandSaleId(sale.replaced) : saleId,
  );
}

/**
 * The completed refunds of the corrections of each sale in `saleIds` and of its replacement
 * (`ownCorrectivesOf`), from its payments or an advance's it took off. For a receipt made a full
 * invoice, these are what that invoice's total already has taken off: once it is made one, every
 * correction that gives money back is filed against that invoice or its replacement
 * (`correctionTargetFor`) and prints its own refund, whatever order this box holds the rows in.
 */
async function refundsBeforeReissue(
  tx: Transaction,
  saleIds: readonly SaleId[],
): Promise<TenderRefund[]> {
  return tx
    .select({
      tenderId: refunds.tenderId,
      method: refunds.method,
      appliedAmount: refunds.appliedAmount,
      tipAmount: refunds.tipAmount,
    })
    .from(invoiceCorrections)
    .innerJoin(
      invoiceCorrectionRefunds,
      eq(invoiceCorrectionRefunds.invoiceCorrectionId, invoiceCorrections.id),
    )
    .innerJoin(refunds, eq(refunds.id, invoiceCorrectionRefunds.tenderRefundId))
    .innerJoin(sales, eq(sales.id, invoiceCorrections.correctiveSaleId))
    .where(
      and(
        // A correction opens only on the settled receipt (see `findBillsRelation`). The unary `+`
        // keeps the planner off `refunds_recovery_idx`, through which it reads every completed
        // refund.
        inArray(invoiceCorrections.originalSaleId, saleIds),
        sql`+${refunds.state} = 'completed'`,
        ownCorrectivesOf(sql`${sales}`, sql`${invoiceCorrections.originalSaleId}`),
      ),
    )
    .orderBy(refunds.completedAt, sql`${refunds}.rowid`);
}

/** The advances the receipt `receiptId` took off whose deduction line a filed corrective of it, or
 * of its replacement, reversed: the receipt no longer takes them off. */
async function advancesBackedOut(tx: Transaction, receiptId: SaleId): Promise<SaleId[]> {
  const rows = await tx
    .selectDistinct({ advanceId: saleLines.deductsSaleId })
    .from(sales)
    .innerJoin(saleLines, eq(saleLines.saleId, sales.id))
    .where(
      and(
        ownCorrectivesOf(sql`${sales}`, sql`${receiptId}`),
        isNotNull(saleLines.deductsSaleId),
        isNotNull(saleLines.correctsLineId),
      ),
    );
  return rows.map((row) => brandSaleId(row.advanceId!));
}

/**
 * The payments a sale's paper lists, and what it still owes. A full invoice a receipt was made into
 * (`sale_reissues`) moved no money: it lists the receipt's payments, settled as the receipt is,
 * then the payments of each advance a correction of the receipt backed out, each less the refunds
 * its own total already has taken off and those of the advance's own corrections. The credit
 * cancelling that receipt has none of its own and lists nothing.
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
  const backedOut = await advancesBackedOut(tx, receiptId);
  const given = await refundsBeforeReissue(tx, [receiptId, ...backedOut]);
  const own = await readReceiptPayments(
    tx,
    receiptId,
    receipt!.workingOrderId,
    receipt!.settlementId !== null,
    given,
  );
  const advanceLines =
    backedOut.length === 0 ? [] : await readBillTenderLines(tx, backedOut, given);
  return {
    tender: await readTenderBlock(tx, receiptId, receipt!.workingOrderId),
    ...own,
    ...listed([...(own.payments ?? []), ...advanceLines]),
  };
}
