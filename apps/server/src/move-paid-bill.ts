import { heldDishes } from "./day-close-held.js";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import {
  collectionSchedule,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { AppError } from "@waitron/shared";
import {
  readBillEditState,
  readPartyBillIds,
  requireRelocatableBillEditors,
} from "./bill-editing.js";
import { closedMoneyCountedOnce } from "./closed-money-counted-once.js";
import { dishKitchenItems } from "./dish-kitchen.js";
import { readLineCancellations, serviceQuantities } from "./line-service-state.js";
import {
  moveSettledBillToCounter,
  type MoveBillOptions,
  type MoveBillResult,
} from "./move-bill.js";
import { releaseHeldWorkOf } from "./order-group-release.js";
import {
  notAbandonedInFamily,
  partyFamily,
  partyRevision,
  readDeferredBillIds,
} from "./parties.js";
import { finishTable } from "./party-close.js";
import type { OriginConfig } from "./trading-context.js";
import type { OrderAttendance } from "./working-order-context.js";
import { refusePendingPartPayment, refuseRefundInProgress } from "./working-order-edit-state.js";
import "./errors.js";

/**
 * Move this bill for a paid bill with kitchen food still to come: its held dishes are sent, the bill
 * waits at the Counter, and the table finishes when no other bill is left on it. A bill paid over its
 * total stays until the extra is settled: nobody asks about a paid order's at the Counter. The
 * caller has checked the party and moved its revision on.
 */
export async function movePaidBillToCounter(
  tx: Transaction,
  cfg: OriginConfig,
  billId: string,
  partyId: string,
  { operatorId, expectedEdits, recheckDevice }: MoveBillOptions,
  attendance?: OrderAttendance,
): Promise<MoveBillResult> {
  if (recheckDevice === undefined || !(await kitchenFoodToCome(tx, billId)))
    throw new AppError("bill.paid", { workingOrderId: billId });
  const owed = (await closedMoneyCountedOnce(tx, [billId])).get(billId)?.owed ?? 0;
  if (owed < 0) throw new AppError("bill.overpaid", { workingOrderId: billId });
  const family = await partyFamily(tx, partyId);
  const [other] = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(and(notAbandonedInFamily(family), ne(workingOrders.id, billId)))
    .limit(1);
  const last = other === undefined;
  await recheckDevice(last ? partyId : null);
  await requireRelocatableBillEditors(tx, [billId], operatorId, expectedEdits);

  await releaseHeldWorkOf(tx, cfg, partyId, billId, operatorId, attendance);
  await moveSettledBillToCounter(tx, cfg, billId, { partyId }, expectedEdits[0]!, operatorId);
  if (last) {
    const edits = [];
    for (const id of await readPartyBillIds(tx, family))
      edits.push(await readBillEditState(tx, id));
    await finishTable(
      tx,
      {
        partyId,
        operatorId,
        expectedPartyRevision: await partyRevision(tx, partyId),
        expectedEdits: edits,
      },
      attendance,
    );
  }
  return { partyId: null, billId };
}

/** Whether the bill, not yet handed over, has a dish neither served nor cancelled that a station
 * makes, itself or through an extra. */
export async function kitchenFoodToCome(tx: Transaction, billId: string): Promise<boolean> {
  const dishes = await tx
    .select({
      id: workingOrderLines.id,
      quantity: workingOrderLines.quantity,
      served: workingOrderLines.servedQuantity,
    })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(
      and(
        eq(workingOrders.id, billId),
        isNull(workingOrders.collectedAt),
        isNull(sql`+${workingOrderLines.parentLineId}`),
      ),
    );
  const cancelled = await readLineCancellations(
    tx,
    dishes.map((dish) => dish.id),
  );
  const toCome = dishes.filter(
    ({ id, quantity, served }) =>
      serviceQuantities(quantity, served, cancelled.get(id) ?? 0).remaining > 0,
  );
  const made = await dishKitchenItems(
    tx,
    toCome.map((dish) => dish.id),
  );
  return made.size > 0;
}

// A settled bill can clear its Counter answer only in the same write that changes its party.
export const paidPartyChange = {
  allergyAnswer: null,
  allergyAnsweredAt: null,
  allergyAnsweredBy: null,
  allergyAnsweredByCustomer: false,
};

export async function checkPaidCounter(tx: Transaction, tabId: string) {
  await refuseRefundInProgress(tx, [tabId]);
  await refusePendingPartPayment(tx, [tabId], "any");
  const [collection] = await tx
    .select({ id: collectionSchedule.orderId })
    .from(collectionSchedule)
    .where(eq(collectionSchedule.orderId, tabId));
  if (
    collection ||
    (await readDeferredBillIds(tx, [tabId])).has(tabId) ||
    (await closedMoneyCountedOnce(tx, [tabId])).get(tabId)?.owed !== 0 ||
    !(await kitchenFoodToCome(tx, tabId)) ||
    (await heldDishes(tx, tabId)).size > 0
  )
    throw new AppError("department_transfer.tab_unavailable", { tabId });
}

export async function canTransferPaidCounter(tx: Transaction, billId: string) {
  try {
    await checkPaidCounter(tx, billId);
    return true;
  } catch (error) {
    if (
      error instanceof AppError &&
      (error.code === "department_transfer.tab_unavailable" ||
        error.code === "bill.refund_in_progress" ||
        error.code === "order.payment_in_flight")
    )
      return false;
    throw error;
  }
}
