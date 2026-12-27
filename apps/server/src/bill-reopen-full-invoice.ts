import { and, eq, isNull } from "drizzle-orm";
import { correctionTargetNamesACustomer } from "@waitron/core";
import { billReopenings, workingOrders, type Transaction } from "@waitron/db";
import type { SaleId } from "@waitron/shared";
import { readReopenedChoices } from "./reopened-choices.js";
import { INVOICE_CHOICE_SELECT } from "./working-order-invoice.js";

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
 * Gives `toBillId`, a bill Move dishes just made from `fromBillId`, the customer the reopened
 * `fromBillId` now names ({@link readReopenedChoices}): the moved dishes issue as a new full invoice
 * to that customer, which staff may still change before it issues. Nothing for a bill not reopened,
 * or one whose invoice is a receipt.
 */
export async function carryReopenedInvoiceCustomer(
  tx: Transaction,
  fromBillId: string,
  toBillId: string,
): Promise<void> {
  const open = await tx
    .select({ id: workingOrders.id, ...INVOICE_CHOICE_SELECT })
    .from(billReopenings)
    .innerJoin(workingOrders, eq(workingOrders.id, billReopenings.workingOrderId))
    .where(and(eq(billReopenings.workingOrderId, fromBillId), isNull(billReopenings.closedAt)));
  const choice = (await readReopenedChoices(tx, open)).get(fromBillId);
  if (choice?.invoiceType !== "F1") return;
  await tx.update(workingOrders).set(choice).where(eq(workingOrders.id, toBillId));
}
