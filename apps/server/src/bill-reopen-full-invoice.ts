import { and, eq, isNull } from "drizzle-orm";
import { correctionTargetNamesACustomer } from "@waitron/core";
import { billReopenings, workingOrders, type Transaction } from "@waitron/db";
import { saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { invoicedCustomer } from "./split-after-print.js";

/**
 * What a reopened bill's correction of `request.correctsSaleId` adds when that invoice is a full
 * invoice; nothing for a receipt. A whole credit says `other` (an R4 to zero). A change that only
 * takes off rows whose dishes all moved to other bills (`onlyMovedOff`, as
 * `ReopenedBillChange` reads it) says `other_if_restated`, so core files an R4 by substitution when
 * it restates and an R1 by differences otherwise; every other change says `article_80` (an R1).
 */
export async function fullInvoiceCorrectionFields(
  tx: Transaction,
  request: { correctsSaleId: SaleId; wholeInvoice?: boolean },
  onlyMovedOff: boolean,
): Promise<{
  fullInvoice: true;
  reason: "article_80" | "other" | "other_if_restated";
} | null> {
  if (!(await correctionTargetNamesACustomer(tx, request.correctsSaleId))) return null;
  const reason =
    request.wholeInvoice === true ? "other" : onlyMovedOff ? "other_if_restated" : "article_80";
  return { fullInvoice: true, reason };
}

/**
 * Gives `toBillId`, a bill Move dishes just made from `fromBillId`, the customer of the full
 * invoice `fromBillId`'s open reopening started from, as its latest version names them: the moved
 * dishes issue as a new full invoice to that customer, which staff may still change before it
 * issues. The bill's delivery goes with it only while the bill names that same customer. Nothing
 * for a bill not reopened, or reopened from a receipt.
 */
export async function carryReopenedInvoiceCustomer(
  tx: Transaction,
  fromBillId: string,
  toBillId: string,
): Promise<void> {
  const [open] = await tx
    .select({
      versionId: billReopenings.reopenedVersionId,
      taxId: workingOrders.recipientTaxId,
      invoiceDelivery: workingOrders.invoiceDelivery,
    })
    .from(billReopenings)
    .innerJoin(workingOrders, eq(workingOrders.id, billReopenings.workingOrderId))
    .where(and(eq(billReopenings.workingOrderId, fromBillId), isNull(billReopenings.closedAt)));
  if (open === undefined) return;
  const { recipient } = await invoicedCustomer(tx, brandSaleId(open.versionId));
  if (recipient === null) return;
  await tx
    .update(workingOrders)
    .set({
      invoiceType: "F1",
      ...recipient,
      ...(open.taxId === recipient.recipientTaxId ? { invoiceDelivery: open.invoiceDelivery } : {}),
    })
    .where(eq(workingOrders.id, toBillId));
}
