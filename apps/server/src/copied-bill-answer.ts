import { completePaidGuestOrder } from "./guest-pay-first-settlement.js";
import { unfiredDishes } from "./working-order-serving.js";
import { raiseDishesNotSent } from "./dish-not-sent-alert.js";
import type { Logger } from "./logger.js";
import { eq, sql } from "drizzle-orm";
import { copiedBillAnswers, nowIso, sales, workingOrders, type Transaction } from "@waitron/db";
import { AppError, OLD_INVOICE_NUMBER_MAX } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { copiedCollection } from "./copied-bill-mark.js";
import { requireOrderBillEditor } from "./bill-editing.js";
import { heldBillPayments, readHeld, settlingPayments } from "./bill-payment-rows.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import type { BillEditExpected } from "./order-drafts.js";
import { bumpPartyRevision, ensureFamilyBill } from "./parties.js";
import { isCancelled } from "./cancelled-bill.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { isReopenedIn, refuseReopenedBills } from "./reopened-party-guard.js";
import { refuseBillPaymentInFlight } from "./till-sale.js";
import type { DeviceRequestConfig, OriginConfig } from "./trading-context.js";
import type { TillSaleDeps, WorkingOrderStatus } from "./working-order-context.js";
import { VENUE_SERVICE } from "./modules.js";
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
      trustedOpenedAt: workingOrders.trustedOpenedAt,
      copiedCollection: copiedCollection(sql`${workingOrders.id}`),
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
  const reopened = order.status === "open" && (await isReopenedIn(tx, null, billId));
  if (reopened && request.answer !== "normal")
    throw new AppError("bill.reopened", { workingOrderId: billId });
  if ((order.status !== "open" && order.status !== "placed") || !order.beforeRestore)
    throw new AppError("copied_bill.not_marked", { workingOrderId: billId });
  if (!order.copiedCollection)
    await requireOrderBillEditor(tx, billId, {
      operatorId: personId,
      expectedEdit: request.expectedEdit,
    });
  const answeredAt = nowIso();

  if (request.answer === "normal") {
    const startWindow = order.copiedCollection && order.trustedOpenedAt === null;
    if (startWindow && cfg.clockUnconfirmed?.()) throw new AppError("clock.unconfirmed", {});
    // A copied card payment with no reader row stays pending only while its bill is marked.
    await refuseBillPaymentInFlight(tx, billId, order.status);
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
      .set({ beforeRestore: false, trustedOpenedAt: startWindow ? answeredAt : undefined })
      .where(eq(workingOrders.id, billId));
    await bumpBillRevision(tx, billId);
    if (order.partyId !== null) await bumpPartyRevision(tx, order.partyId);
    if (!reopened) {
      const { waitsForClose } = await heldBillPayments(tx, billId);
      if ((await isCancelled(tx, billId)) || !(await waitsForClose()))
        await issueIfFullyPaid(tx, deps, cfg, billId, personId);
    }
    return { revision: await billRevision(tx, billId) };
  }

  await refuseEndingCopiedBill(tx, billId, order.status);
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
  return {
    revision: await endCopiedBillAsPaid(
      tx,
      cfg,
      billId,
      order.partyId,
      sale?.id ?? oldPayments(tx, billId)[0]?.saleId ?? null,
      deps.log,
    ),
  };
}

/** Refuses ending a copied bill as paid on the old box while it is reopened, a card payment on it, or a refund of
 * one of its part payments, is under way, it holds money unmatched on the old receipt, or a dish on it is unsent. A pending
 * refund of one of its sales is not seen here. */
export async function refuseEndingCopiedBill(
  tx: Transaction,
  billId: string,
  status: WorkingOrderStatus,
): Promise<void> {
  await refuseReopenedBills(tx, [billId]);
  // A copied card payment with no reader row stays pending only while its bill is marked.
  await refuseBillPaymentInFlight(tx, billId, status);
  const filed = oldPayments(tx, billId);
  const money = await readHeld(tx, [billId]);
  if (
    filed.some((p) => !p.matches) ||
    money.held.some((p) => p.row.state === "pending") ||
    settlingPayments(money).some((p) => !filed.some((f) => f.id === p.row.id && f.matches))
  )
    throw new AppError("bill.payments_received", { workingOrderId: billId });
  await assertBillHasNoUnsent(tx, billId);
}

/** Ends a copied bill as paid on the old box, keeping any receipt it holds: a party left with no
 * bill gets a fresh one. Returns the bill's new revision. */
export async function endCopiedBillAsPaid(
  tx: Transaction,
  cfg: OriginConfig,
  billId: string,
  partyId: string | null,
  saleId: string | null = null,
  log?: Logger,
): Promise<number> {
  const [ended] = await tx
    .update(workingOrders)
    .set({ status: "abandoned", revision: sql`${workingOrders.revision} + 1` })
    .where(eq(workingOrders.id, billId))
    .returning({ revision: workingOrders.revision });
  if (partyId !== null) {
    await ensureFamilyBill(tx, cfg, partyId);
    await bumpPartyRevision(tx, partyId);
  }
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [billId]);
  await completePaidGuestOrder(tx, billId, null);
  const dishes = await unfiredDishes(tx, [billId]);
  if (dishes.length)
    await raiseDishesNotSent(
      tx,
      cfg,
      saleId,
      billId,
      { dishes, paidOnOldBox: true },
      new Date(),
      log,
    );
  return ended!.revision;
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

export function oldPayments(
  tx: Transaction,
  billId?: string,
  state: "received" | "pending" = "received",
) {
  const scope =
    billId === undefined
      ? sql`not exists (select 1 from handover_payment_differences d
        where d.sale_id=s.id and d.operation_id=a.operation_id and d.difference_key='payment')`
      : sql`w.id=${billId}`;
  return tx.all<{
    billId: string;
    id: string;
    saleId: string;
    matches: number;
    operationId: string;
  }>(sql`
  select w.id as billId,bp.id,t.sale_id as saleId,a.operation_id as operationId,
    (t.amount=bp.applied+bp.tip and t.tip_amount=bp.tip) as matches
  from working_orders w cross join bill_payments bp on bp.working_order_id=w.id
  cross join tenders t on t.bill_payment_id=bp.id
  cross join sales s on s.id=t.sale_id join handover_activations a on a.source_node_id=s.node_id
  where ${scope} and bp.state=${state}
    and w.copied_fingerprint is not null and w.status in ('open','placed')
    and not exists (select 1 from bill_reopenings br where br.working_order_id=w.id and br.closed_at is null)
    and (s.working_order_id=w.id or exists (select 1 from returned_sale_bills r
      where r.sale_id=s.id and r.working_order_id=w.id))
    and s.corrects_sale_id is null and s.credits_sale_id is null
    and exists (select 1 from sale_settlements st where st.sale_id=s.id)`);
}
