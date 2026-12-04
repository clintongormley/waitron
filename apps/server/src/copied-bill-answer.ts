import { eq, sql } from "drizzle-orm";
import { copiedBillAnswers, nowIso, sales, workingOrders, type Transaction } from "@waitron/db";
import { AppError, OLD_INVOICE_NUMBER_MAX } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { requireOrderBillEditor } from "./bill-editing.js";
import { refuseBillHoldingMoney } from "./bill-payment-rows.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import type { BillEditExpected } from "./order-drafts.js";
import { bumpPartyRevision } from "./parties.js";
import { endCopiedBillAsPaid } from "./copied-bill-mark.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { refuseBillPaymentInFlight } from "./till-sale.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import type { TillSaleDeps } from "./working-order-context.js";
import "./errors.js";

export type CopiedBillAnswer = {
  expectedRevision: number;
  expectedEdit: BillEditExpected | null;
} & ({ answer: "normal" } | { answer: "paid_on_old_box"; oldInvoiceNumber: string | null });

function oldInvoiceNumber(value: string | null): string | null {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") return null;
  if (trimmed.length > OLD_INVOICE_NUMBER_MAX) throw invalid("oldInvoiceNumber");
  return trimmed;
}

/** Records a copied bill's answer to "Has this table paid?": `normal` clears its mark and issues
 * the bill if it is already paid, and `paid_on_old_box` ends it, keeping any receipt it holds. */
export async function answerCopiedBill(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  billId: string,
  request: CopiedBillAnswer,
  personId: string,
): Promise<{ revision: number }> {
  const [order] = await tx
    .select({
      status: workingOrders.status,
      revision: workingOrders.revision,
      beforeRestore: workingOrders.beforeRestore,
      partyId: workingOrders.partyId,
    })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (order === undefined)
    throw new AppError("working_order.not_found", { workingOrderId: billId });
  if (order.revision !== request.expectedRevision)
    throw new AppError("working_order.out_of_date", {
      workingOrderId: billId,
      revision: order.revision,
    });
  if ((order.status !== "open" && order.status !== "placed") || !order.beforeRestore)
    throw new AppError("copied_bill.not_marked", { workingOrderId: billId });
  await requireOrderBillEditor(tx, billId, {
    operatorId: personId,
    expectedEdit: request.expectedEdit,
  });
  // A copied card payment with no reader row stays pending only while its bill is marked.
  await refuseBillPaymentInFlight(tx, billId, order.status);
  const answeredAt = nowIso();

  if (request.answer === "normal") {
    await tx.insert(copiedBillAnswers).values({
      workingOrderId: billId,
      billRevision: order.revision,
      answer: "normal",
      personId,
      answeredAt,
    });
    // Two updates: the trigger lets a placed bill drop its mark only with every other column unchanged.
    await tx
      .update(workingOrders)
      .set({ beforeRestore: false })
      .where(eq(workingOrders.id, billId));
    await bumpBillRevision(tx, billId);
    if (order.partyId !== null) await bumpPartyRevision(tx, order.partyId);
    await issueIfFullyPaid(tx, deps, cfg, billId, personId);
    return { revision: await billRevision(tx, billId) };
  }

  await refuseBillHoldingMoney(tx, [billId]);
  await assertBillHasNoUnsent(tx, billId);
  const number = oldInvoiceNumber(request.oldInvoiceNumber);
  const [sale] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, billId))
    .limit(1);
  await tx.insert(copiedBillAnswers).values({
    workingOrderId: billId,
    billRevision: order.revision,
    answer: "paid_on_old_box",
    oldInvoiceNumber: number,
    saleId: sale?.id ?? null,
    personId,
    answeredAt,
  });
  return { revision: await endCopiedBillAsPaid(tx, cfg, billId, order.partyId) };
}

/** Records that the old box sold the copied bill `billId` as `saleId`, with nobody answering. */
export async function recordSoldOnOldBox(
  tx: Transaction,
  billId: string,
  billRevision: number,
  saleId: string,
): Promise<void> {
  await tx.insert(copiedBillAnswers).values({
    workingOrderId: billId,
    billRevision,
    answer: "sold_on_old_box",
    personId: null,
    saleId,
    oldInvoiceNumber: null,
    answeredAt: nowIso(),
  });
}

async function bumpBillRevision(tx: Transaction, billId: string): Promise<void> {
  await tx
    .update(workingOrders)
    .set({ revision: sql`${workingOrders.revision} + 1` })
    .where(eq(workingOrders.id, billId));
}

async function billRevision(tx: Transaction, billId: string): Promise<number> {
  const [row] = await tx
    .select({ revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  return row!.revision;
}
