import { and, eq, inArray, isNull } from "drizzle-orm";
import { canRestateCorrection, type RestatementRequest } from "@waitron/core";
import {
  billReopenings,
  readLiveSeriesIdTx,
  sales,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { seriesId as brandSeriesId, saleId as brandSaleId, type SeriesId } from "@waitron/shared";
import { dishLinesOfRows } from "./copied-row-dishes.js";
import { invoicedCustomer } from "./split-after-print.js";

/**
 * What a reopened bill's correction of `request.correctsSaleId` adds when that invoice is a full
 * invoice; nothing for a receipt. A whole credit says `other` (an R4 to zero). A change that only
 * takes off rows whose dishes all moved to other bills says `other` (an R4 by substitution) when
 * core would file it as a restatement, and every other change `article_80` (an R1), so core never
 * meets `other` on a correction it would file by differences.
 */
export async function fullInvoiceCorrectionFields(
  tx: Transaction,
  nodeId: string,
  billId: string,
  request: RestatementRequest,
): Promise<{
  fullInvoice: true;
  seriesId: SeriesId;
  reason: "article_80" | "other";
} | null> {
  if ((await invoicedCustomer(tx, request.correctsSaleId)).recipient === null) return null;
  const seriesId = brandSeriesId(await readLiveSeriesIdTx(tx, nodeId, "full_corrective"));
  const other =
    request.wholeInvoice === true ||
    ((await onlyMovedOff(tx, billId, request)) && (await canRestateCorrection(tx, request)));
  return { fullInvoice: true, seriesId, reason: other ? "other" : "article_80" };
}

/** Whether every line of `request` takes from a row whose dish lines (`dishLinesOfRows`) are all on
 * bills other than `billId` now. */
async function onlyMovedOff(
  tx: Transaction,
  billId: string,
  request: Pick<RestatementRequest, "lines">,
): Promise<boolean> {
  const named = request.lines.map((line) => line.correctsLineId ?? null);
  if (named.length === 0 || named.includes(null)) return false;
  const [own] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, billId));
  const dishesOf = await dishLinesOfRows(tx, brandSaleId(own!.id), named as string[]);
  const onBill = await tx
    .select({ id: workingOrderLines.id, billId: workingOrderLines.workingOrderId })
    .from(workingOrderLines)
    .where(inArray(workingOrderLines.id, [...dishesOf.values()].flat()));
  const billOf = new Map(onBill.map((line) => [line.id, line.billId]));
  return [...dishesOf.values()].every(
    (dishes) => dishes.length > 0 && dishes.every((dish) => billOf.get(dish) !== billId),
  );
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
