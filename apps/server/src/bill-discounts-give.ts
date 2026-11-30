import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  deletePendingDiscounts,
  insertPendingDiscount,
  policySnapshotOf,
  readPendingDiscounts,
} from "@waitron/adjustments";
import { recordActivity, sales, workingOrders, type Transaction } from "@waitron/db";
import {
  AppError,
  centsToDecimal,
  compareDecimal,
  decimalToCents,
  MONEY_SCALE,
  toScale,
} from "@waitron/shared";
import type { AdjustmentArgs, AdjustmentAsk, Plan } from "./adjustments-apply.js";
import { invalid, money } from "./bill-allocation.js";
import { readHeldBillDiscounts } from "./bill-discounts-read.js";
import { assertBillInvariant } from "./bill-payment-rows.js";
import { bumpPartyRevision, partyOfOrder } from "./parties.js";
import { assertTabOpen, storedOrderTotal } from "./stored-order-lines.js";
import type { TillSaleResult } from "./till-sale.js";
import {
  captureOrderEdit,
  readOrderRevision,
  type OrderAttendance,
} from "./working-order-context.js";
import "./errors.js";

/**
 * The bill's revision once it is shown to take the discount `ask` asks: an open bill; or, for a
 * whole-bill discount that replaces one (plan A1621 D22, D23 point 2), a placed bill with no sale,
 * whose lines a held discount does not write.
 */
export async function discountableRevision(tx: Transaction, ask: AdjustmentAsk): Promise<number> {
  if (ask.replacesDiscountId === undefined) return assertTabOpen(tx, ask.orderId);
  // Until a dish's or a set menu's discount is held too (7b-7d), only one on the bill replaces.
  if (ask.lineId !== null) throw invalid("replacesDiscountId");
  const [order] = await tx
    .select({ status: workingOrders.status, revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, ask.orderId));
  const [sale] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, ask.orderId))
    .limit(1);
  if (order === undefined || (order.status !== "open" && order.status !== "placed") || sale) {
    throw new AppError("tab.not_open", { tabId: ask.orderId });
  }
  return order.revision;
}

/** Deletes the discount `id` held on `orderId` and every row given together with it; else
 * refuses the request as naming none. */
async function deleteReplaced(tx: Transaction, orderId: string, id: string): Promise<void> {
  const held = await readPendingDiscounts(tx, [orderId]);
  const replaced = held.find((row) => row.id === id);
  if (replaced === undefined) throw invalid("replacesDiscountId");
  await deletePendingDiscounts(
    tx,
    held.filter((row) => row.givenTogether === replaced.givenTogether).map((row) => row.id),
  );
}

/**
 * Holds the whole-bill discount `plan` judged on the bill as a row of its own (plan A1621 PR 7a),
 * its lines left at their prices, first deleting the one it replaces in the same transaction. An
 * amount above the bill's shown total, or one the bill could not take in full with it held, is
 * refused `adjustment.exceeds_amount`; one that takes nothing, `adjustment.no_reduction`. Moves the
 * bill's and its party's revisions on and records `discount.given`.
 */
export async function giveBillDiscount(
  tx: Transaction,
  args: AdjustmentArgs,
  plan: Plan,
  approvedBy: string | null,
  attendance: OrderAttendance | undefined,
  complete: (() => Promise<TillSaleResult | null>) | undefined,
): Promise<{ adjustmentIds: string[]; revision: number; invoice?: TillSaleResult }> {
  const { orderId } = args;
  if (args.replacesDiscountId !== undefined) {
    await deleteReplaced(tx, orderId, args.replacesDiscountId);
  }
  const amount = args.action === "discount_amount" ? toScale(args.amount!, MONEY_SCALE) : undefined;
  const shown = await storedOrderTotal(tx, orderId);
  const refuseExceeding = () =>
    new AppError("adjustment.exceeds_amount", {
      requested: money(amount!),
      available: money(shown),
    });
  if (amount !== undefined && compareDecimal(amount, shown) > 0) throw refuseExceeding();
  const before = await readPendingDiscounts(tx, [orderId]);
  const reason = {
    reasonId: plan.reason.id,
    reasonName: plan.reasonName,
    policySnapshot: policySnapshotOf(plan.reason, { maxBillComp: plan.maxBillComp }),
  };
  const discountId = await insertPendingDiscount(tx, {
    workingOrderId: orderId,
    action: args.action as "discount_percent" | "discount_amount",
    percentBp: args.action === "discount_percent" ? args.percentBp! : null,
    amount: amount === undefined ? null : decimalToCents(amount),
    origin: "given",
    givenTogether: randomUUID(),
    position: Math.max(0, ...before.map(({ position }) => position)) + 1,
    ...reason,
    requestedBy: args.operatorId,
    approvedBy,
    note: args.note,
    givenAt: new Date().toISOString(),
  });
  const worked = (await readHeldBillDiscounts(tx, orderId)).worked.discounts.find(
    ({ id }) => id === discountId,
  )!;
  if (worked.holds === "cut_down") throw refuseExceeding();
  if (worked.takes === 0)
    throw new AppError("adjustment.no_reduction", { workingOrderId: orderId });
  await assertBillInvariant(tx, [orderId]);
  await tx
    .update(workingOrders)
    .set({ revision: sql`${workingOrders.revision} + 1` })
    .where(and(eq(workingOrders.id, orderId), inArray(workingOrders.status, ["open", "placed"])));
  const partyId = await partyOfOrder(tx, orderId);
  if (partyId !== null) await bumpPartyRevision(tx, partyId);
  const at = attendance?.clock.now().instant.toISOString();
  await recordActivity(tx, {
    kind: "discount.given",
    subjectId: orderId,
    personId: args.operatorId,
    data: {
      discountId,
      on: { kind: "bill", targetName: null },
      action: args.action as "discount_percent" | "discount_amount",
      percentBp: args.action === "discount_percent" ? args.percentBp! : null,
      amount: amount === undefined ? null : money(amount),
      takes: centsToDecimal(worked.takes),
      reasonId: reason.reasonId,
      reasonName: reason.reasonName,
      requestedBy: args.operatorId,
      approvedBy,
      replaces: args.replacesDiscountId ?? null,
    },
  });
  const revision = await readOrderRevision(tx, orderId);
  if (attendance !== undefined) {
    await captureOrderEdit(tx, attendance, orderId, args.operatorId, revision, "adjustment", at);
  }
  const invoice = await complete?.();
  return { adjustmentIds: [], revision, ...(invoice == null ? {} : { invoice }) };
}
