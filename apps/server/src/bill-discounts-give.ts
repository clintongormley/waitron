import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  deletePendingDiscounts,
  insertPendingDiscount,
  policySnapshotOf,
  readPendingDiscounts,
} from "@waitron/adjustments";
import { recordActivity, sales, workingOrders, type Transaction } from "@waitron/db";
import { AppError, centsToDecimal, decimalToCents, MONEY_SCALE, toScale } from "@waitron/shared";
import type { AdjustmentArgs, AdjustmentAsk, Plan } from "./adjustments-apply.js";
import { invalid, money } from "./bill-allocation.js";
import { readHeldBillDiscounts } from "./bill-discounts-read.js";
import { askedPosition, replacedBy, type AskedTarget } from "./bill-discounts-standing.js";
import { refuseBelowAdvances } from "./bill-advances.js";
import { bumpPartyRevision, partyOfOrder } from "./parties.js";
import { setMenuRowOf, type Replaced } from "./set-menu-adjustment.js";
import { assertTabOpen } from "./stored-order-lines.js";
import type { TillSaleResult } from "./till-sale.js";
import {
  captureOrderEdit,
  readOrderRevision,
  type OrderAttendance,
} from "./working-order-context.js";
import "./errors.js";

/** What a comp or discount held on the bill is given on: the whole bill, or a set-menu row. */
export type HeldTarget =
  | Extract<AskedTarget, { kind: "bill" }>
  | (Extract<AskedTarget, { kind: "set_menu" }> & { setMenuId: string; name: string });

/** What `ask` holds its comp or discount on; null for a cancel, and for a dish's or an extra's,
 * which are written onto their lines. */
export async function heldTargetOf(
  tx: Transaction,
  ask: Pick<AdjustmentAsk, "orderId" | "lineId" | "action">,
): Promise<HeldTarget | null> {
  if (ask.lineId === null) return { kind: "bill" };
  if (ask.action === "cancel") return null;
  const setMenu = await setMenuRowOf(tx, ask.orderId, ask.lineId);
  if (setMenu?.setMenuId == null) return null;
  return { kind: "set_menu", lineId: ask.lineId, setMenuId: setMenu.setMenuId, name: setMenu.name };
}

/** The held discount on a set menu that `ask` on `target` replaces, as a preview names it, with
 * what it takes off now; null when it replaces none, or is given on the whole bill. */
export async function heldReplacement(
  tx: Transaction,
  ask: AdjustmentAsk,
  target: HeldTarget | null,
): Promise<Replaced | null> {
  if (target?.kind !== "set_menu") return null;
  const { bill, worked } = await readHeldBillDiscounts(tx, ask.orderId);
  const held = [...(bill?.held.values() ?? [])];
  const replaced = replacedBy(held, ask.replacesDiscountId, target).named;
  if (replaced === undefined) return null;
  const ids = new Set(
    held.filter((row) => row.givenTogether === replaced.givenTogether).map(({ id }) => id),
  );
  const takes = worked.discounts
    .filter(({ id }) => ids.has(id))
    .reduce((sum, discount) => sum + discount.takes, 0);
  return {
    action: replaced.action,
    percentBp: replaced.percentBp,
    amount: money(centsToDecimal(takes)),
  };
}

/**
 * The bill's revision once it is shown to take the discount `ask` asks on `target`: an open bill;
 * or, for a held discount that replaces one (plan A1621 D22, D23 point 2), a placed bill with no
 * sale, whose lines a held discount does not write. A held discount gives no notice's discount
 * again: a held row records no `reapplies`, so the notice would stay open.
 */
export async function discountableRevision(
  tx: Transaction,
  ask: AdjustmentAsk,
  target: HeldTarget | null,
): Promise<number> {
  if (target !== null && ask.reapplies !== undefined) throw invalid("reapplies");
  if (ask.replacesDiscountId === undefined) return assertTabOpen(tx, ask.orderId);
  if (target === null) throw invalid("replacesDiscountId");
  const held = await readPendingDiscounts(tx, [ask.orderId]);
  if (replacedBy(held, ask.replacesDiscountId, target).named?.id !== ask.replacesDiscountId) {
    throw invalid("replacesDiscountId");
  }
  return heldDiscountBillRevision(tx, ask.orderId);
}

/** The revision of `orderId` while it is a bill whose held discounts may change without writing
 * its lines: open, or placed with no sale (plan A1621 D23 point 2); else `tab.not_open`. */
export async function heldDiscountBillRevision(tx: Transaction, orderId: string): Promise<number> {
  const [order] = await tx
    .select({ status: workingOrders.status, revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, orderId));
  const [sale] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, orderId))
    .limit(1);
  if (order === undefined || (order.status !== "open" && order.status !== "placed") || sale) {
    throw new AppError("tab.not_open", { tabId: orderId });
  }
  return order.revision;
}

/** Deletes the discounts held on `orderId` that one given on `target` replaces
 * ({@link replacedBy}), answering the id of the one it names and the position the new discount
 * takes. {@link discountableRevision} has refused a `replaces` naming none it may. */
async function deleteReplaced(
  tx: Transaction,
  orderId: string,
  replaces: string | undefined,
  target: HeldTarget,
): Promise<{ replaced: string | null; position: number }> {
  const held = await readPendingDiscounts(tx, [orderId]);
  const { named, rows: gone } = replacedBy(held, replaces, target);
  await deletePendingDiscounts(
    tx,
    gone.map((row) => row.id),
  );
  return {
    replaced: named?.id ?? null,
    position: askedPosition(held, gone),
  };
}

/**
 * Holds the comp or discount `plan` judged on `target`, the whole bill or a set menu, as a row of
 * its own, the lines left at their prices, first deleting what it replaces in the same
 * transaction. The plan has already refused an amount its target cannot take
 * (`refuseExceedingAmount`); one that takes nothing is refused `adjustment.no_reduction`. Moves
 * the bill's and its party's revisions on and records `discount.given`.
 */
export async function giveHeldDiscount(
  tx: Transaction,
  args: AdjustmentArgs,
  plan: Plan,
  target: HeldTarget,
  approvedBy: string | null,
  attendance: OrderAttendance | undefined,
  complete: (() => Promise<TillSaleResult | null>) | undefined,
): Promise<{ adjustmentIds: string[]; revision: number; invoice?: TillSaleResult }> {
  const { orderId } = args;
  const action = args.action as Exclude<AdjustmentArgs["action"], "cancel">;
  const { replaced, position } = await deleteReplaced(tx, orderId, args.replacesDiscountId, target);
  const at = attendance?.clock.now().instant;
  const amount = args.action === "discount_amount" ? toScale(args.amount!, MONEY_SCALE) : undefined;
  const reason = {
    reasonId: plan.reason.id,
    reasonName: plan.reasonName,
    policySnapshot: policySnapshotOf(plan.reason, { maxBillComp: plan.maxBillComp }),
  };
  const discountId = await insertPendingDiscount(tx, {
    workingOrderId: orderId,
    ...(target.kind === "set_menu"
      ? { setMenuLineId: target.lineId, setMenuId: target.setMenuId, setMenuName: target.name }
      : {}),
    action,
    percentBp: args.action === "discount_percent" ? args.percentBp! : null,
    amount: amount === undefined ? null : decimalToCents(amount),
    origin: "given",
    givenTogether: randomUUID(),
    position,
    ...reason,
    requestedBy: args.operatorId,
    approvedBy,
    note: args.note,
    givenAt: (at ?? new Date()).toISOString(),
  });
  const worked = (await readHeldBillDiscounts(tx, orderId)).worked.discounts.find(
    ({ id }) => id === discountId,
  )!;
  if (worked.takes === 0)
    throw new AppError("adjustment.no_reduction", { workingOrderId: orderId });
  await refuseBelowAdvances(tx, orderId, async () => plan.asked!.after);
  await tx
    .update(workingOrders)
    .set({ revision: sql`${workingOrders.revision} + 1` })
    .where(and(eq(workingOrders.id, orderId), inArray(workingOrders.status, ["open", "placed"])));
  const partyId = await partyOfOrder(tx, orderId);
  if (partyId !== null) await bumpPartyRevision(tx, partyId);
  await recordActivity(tx, {
    ...(at === undefined ? {} : { at }),
    kind: "discount.given",
    subjectId: orderId,
    personId: args.operatorId,
    data: {
      discountId,
      on:
        target.kind === "set_menu"
          ? { kind: "set_menu", targetName: target.name }
          : { kind: "bill", targetName: null },
      action,
      percentBp: args.action === "discount_percent" ? args.percentBp! : null,
      amount: amount === undefined ? null : money(amount),
      takes: centsToDecimal(worked.takes),
      reasonId: reason.reasonId,
      reasonName: reason.reasonName,
      requestedBy: args.operatorId,
      approvedBy,
      replaces: replaced,
    },
  });
  const revision = await readOrderRevision(tx, orderId);
  if (attendance !== undefined) {
    await captureOrderEdit(
      tx,
      attendance,
      orderId,
      args.operatorId,
      revision,
      "adjustment",
      at?.toISOString(),
    );
  }
  const invoice = await complete?.();
  return { adjustmentIds: [], revision, ...(invoice == null ? {} : { invoice }) };
}
