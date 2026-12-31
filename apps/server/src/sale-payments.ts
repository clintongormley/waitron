import { and, eq, inArray, isNotNull, isNull, ne, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  billReopenings,
  documentCancelledBy,
  firstOfRepeatsSql,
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
import { stoppedTakingOff } from "./advance-taken-off.js";
import {
  listed,
  mealOf,
  readBillTenderLines,
  refundsListedAgain,
  readReceiptPayments,
  type TenderRefund,
} from "./receipt-payments.js";
import { readTenderBlock } from "./till-sale.js";

type PaidSale = Pick<
  typeof sales.$inferSelect,
  "id" | "workingOrderId" | "counterpartyTaxId" | "correctsSaleId" | "total" | "restatedTotal"
>;

/** For a full invoice a link made (`sale_reissues`: a receipt made a full invoice, or Change
 * customer's new invoice), the link's original, which holds the payments; otherwise `saleId`
 * itself. A correction opened from `saleId` is kept on this sale. */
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

/** The documents the bill of the full invoice `invoiceId` was made or moved from: each the one a
 * link's credit cancelled, back to the bill's first sale. None for any other sale, a replacement
 * included. */
export async function documentsBefore(tx: Transaction, invoiceId: SaleId): Promise<SaleId[]> {
  const rows = await tx.all<{ id: string }>(sql`
    with recursive earlier(id) as (
      select ${documentCancelledBy(sql`link.credit_sale_id`)}
        from sale_reissues link where link.invoice_sale_id = ${invoiceId}
      union select ${documentCancelledBy(sql`link.credit_sale_id`)}
        from earlier join sale_reissues link on link.invoice_sale_id = earlier.id)
    select id from earlier`);
  return rows.map(({ id }) => brandSaleId(id));
}

/** Whether this box, or one it took over from, corrected a document of {@link documentsBefore} before
 * `invoiceId`, made from it by an earlier box, came back: the invoice holds none of those
 * corrections. Once a box has the invoice it corrects that instead (`correctionTargetFor`). */
export function correctedBeforeInvoiceCame(tx: Transaction, invoiceId: SaleId): boolean {
  const step = sql`select ${documentCancelledBy(sql`link.credit_sale_id`)},
    (select credit.node_id from sales credit where credit.id = link.credit_sale_id)`;
  const missed = tx.get(sql`
    with recursive earlier(id, maker) as (
      ${step} from sale_reissues link where link.invoice_sale_id = ${invoiceId}
      union ${step} from earlier join sale_reissues link on link.invoice_sale_id = earlier.id),
    later(id, node) as (
      select earlier.id, taken.destination_node_id from earlier
        join handover_activations taken on taken.source_node_id = earlier.maker
      union select later.id, taken.destination_node_id from later
        join handover_activations taken on taken.source_node_id = later.node)
    select 1 from later cross join sales c on +c.node_id = later.node
      and ${ownCorrectivesOf(sql`c`, sql`later.id`)}
      where not exists (select 1 from sale_reissues own where own.credit_sale_id = c.id) limit 1`);
  return missed !== undefined;
}

/** A condition true when the `sales` row is one of `documents`' own correctives
 * ({@link ownCorrectivesOf}), each link's credit included; false when there are none. */
export function ownCorrectivesOfAny(documents: readonly SaleId[]) {
  return or(...documents.map((id) => ownCorrectivesOf(sql`${sales}`, sql`${id}`))) ?? sql`false`;
}

/**
 * The completed refunds of corrections that a full invoice made from `documents`
 * ({@link documentsBefore}) lists, from the payments of `receiptId`, the bill's first sale, or an
 * advance's it took off: those of each document's corrections and its replacement's
 * (`ownCorrectivesOf`), and those of every filed correction of each of `advanceIds`, the advances
 * those documents backed out, its full invoice's included. Once a document is invoiced again,
 * every correction of it that gives money back is filed against the new invoice or its replacement
 * (`correctionTargetFor`) and prints its own refund, whatever order this box holds the rows in.
 */
async function refundsListedOnReissue(
  tx: Transaction,
  receiptId: SaleId,
  documents: readonly SaleId[],
  advanceIds: readonly SaleId[],
): Promise<TenderRefund[]> {
  return tx
    .select({
      refundId: refunds.id,
      tenderId: refunds.tenderId,
      method: refunds.method,
      appliedAmount: refunds.appliedAmount,
      tipAmount: refunds.tipAmount,
      keptTipAmount: refunds.keptTipAmount,
      fingerprint: refunds.fingerprint,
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
        // A correction opens only on the settled sale itself. The unary `+` keeps the planner off
        // `refunds_recovery_idx`, through which it reads every completed refund.
        inArray(invoiceCorrections.originalSaleId, [receiptId, ...advanceIds]),
        sql`+${refunds.state} = 'completed'`,
        or(ne(invoiceCorrections.originalSaleId, receiptId), ownCorrectivesOfAny(documents)),
      ),
    )
    .orderBy(refunds.completedAt, sql`${refunds}.rowid`);
}

/** The advances `documents` ({@link documentsBefore}) took off whose deduction line a filed
 * corrective of one of them, or of its replacement, reversed without deducting the same advance
 * again, but for one whose money stayed its own ({@link stoppedTakingOff}). A link's credit is left
 * out, as `correctivesOf` leaves it out: the link's new invoice takes the advance off again. */
async function advancesBackedOut(tx: Transaction, documents: readonly SaleId[]): Promise<SaleId[]> {
  const retained = alias(saleLines, "retained");
  const rows = await tx
    .selectDistinct({ advanceId: saleLines.deductsSaleId })
    .from(sales)
    .innerJoin(saleLines, eq(saleLines.saleId, sales.id))
    .where(
      and(
        ownCorrectivesOfAny(documents),
        isNotNull(saleLines.deductsSaleId),
        isNotNull(saleLines.correctsLineId),
        notExists(
          tx
            .select({ id: retained.id })
            .from(retained)
            .where(
              and(
                eq(retained.saleId, sales.id),
                eq(retained.deductsSaleId, saleLines.deductsSaleId),
                isNull(retained.correctsLineId),
              ),
            ),
        ),
        notExists(
          tx
            .select({ id: saleReissues.id })
            .from(saleReissues)
            .where(eq(saleReissues.creditSaleId, sales.id)),
        ),
      ),
    );
  const backedOut: SaleId[] = [];
  for (const { advanceId } of rows)
    if (!(await stoppedTakingOff(tx, advanceId!))) backedOut.push(brandSaleId(advanceId!));
  return backedOut;
}

/**
 * The payments a sale's paper lists, and what it still owes. A full invoice a link made
 * (`sale_reissues`: a receipt made a full invoice, or Change customer's new invoice) moved no money:
 * it lists its original's payments, settled as the original is, then the payments of each advance
 * that a correction of an earlier document other than a link's credit backed out, each less the
 * refunds its own total already has taken off and those of every filed correction of the advance. The
 * link's credit has none of its own and lists nothing.
 */
export async function readSalePayments(
  tx: Transaction,
  sale: PaidSale,
  settled: boolean,
  { justSettled = false }: { justSettled?: boolean } = {},
): Promise<Pick<TillSaleResult, "tender" | "payments" | "owed">> {
  const saleId = brandSaleId(sale.id);
  const printed = { id: sale.id, total: sale.restatedTotal ?? sale.total };
  const bill = sale.correctsSaleId === null ? undefined : await reopenedBillFiling(tx, saleId);
  if (bill !== undefined) {
    const { workingOrderId } = bill;
    return {
      tender: await readTenderBlock(tx, bill.saleId, workingOrderId),
      ...(await readReceiptPayments(tx, bill.saleId, workingOrderId, bill.settled, { printed })),
    };
  }
  const receiptId =
    sale.counterpartyTaxId === null || sale.correctsSaleId !== null
      ? saleId
      : await correctionSaleOf(tx, saleId);
  if (receiptId === saleId) {
    return {
      tender: await readTenderBlock(tx, saleId, sale.workingOrderId),
      ...(await readReceiptPayments(tx, saleId, sale.workingOrderId, settled, {
        justSettled,
        printed,
      })),
    };
  }
  const [receipt] = await tx
    .select({ workingOrderId: sales.workingOrderId, settlementId: saleSettlements.id })
    .from(sales)
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .where(eq(sales.id, receiptId));
  const documents = await documentsBefore(tx, saleId);
  const backedOut = await advancesBackedOut(tx, documents);
  const given = await refundsListedOnReissue(tx, receiptId, documents, backedOut);
  const advanceLines =
    backedOut.length === 0
      ? []
      : await readBillTenderLines(tx, backedOut, await refundsListedAgain(tx, backedOut, given));
  const own = await readReceiptPayments(
    tx,
    receiptId,
    receipt!.workingOrderId,
    receipt!.settlementId !== null,
    {
      settledRefunds: given,
      printed: { ...printed, total: printed.total - mealOf(advanceLines) },
    },
  );
  return {
    tender: await readTenderBlock(tx, receiptId, receipt!.workingOrderId),
    ...own,
    ...listed([...(own.payments ?? []), ...advanceLines]),
  };
}

/** For a correction a reopened bill's close filed, or a repeat of one, that bill and its own sale,
 * which hold the bill's payments, and whether that sale is settled. */
async function reopenedBillFiling(
  tx: Transaction,
  correctionId: SaleId,
): Promise<{ workingOrderId: string; saleId: SaleId; settled: boolean } | undefined> {
  const [bill] = await tx
    .select({
      workingOrderId: billReopenings.workingOrderId,
      saleId: sales.id,
      settlementId: saleSettlements.id,
    })
    .from(billReopenings)
    .innerJoin(sales, eq(sales.workingOrderId, billReopenings.workingOrderId))
    .leftJoin(saleSettlements, eq(saleSettlements.saleId, sales.id))
    .where(eq(billReopenings.correctiveSaleId, firstOfRepeatsSql(sql`${correctionId}`)));
  return bill === undefined
    ? undefined
    : {
        workingOrderId: bill.workingOrderId,
        saleId: brandSaleId(bill.saleId),
        settled: bill.settlementId !== null,
      };
}
