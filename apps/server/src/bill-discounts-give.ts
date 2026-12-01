import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  deletePendingDiscounts,
  insertPendingDiscount,
  policySnapshotOf,
  readPendingDiscounts,
} from "@waitron/adjustments";
import {
  recordActivity,
  sales,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { staffPresentationName } from "@waitron/menu";
import {
  AppError,
  centsToDecimal,
  decimalToCents,
  MONEY_SCALE,
  thousandthsToDecimal,
  toScale,
  type Decimal,
} from "@waitron/shared";
import type { AdjustmentArgs, AdjustmentAsk, Plan } from "./adjustments-apply.js";
import { invalid, money } from "./bill-allocation.js";
import { readHeldBillDiscounts } from "./bill-discounts-read.js";
import {
  askedPosition,
  replacedBy,
  workOutAsked,
  type AskedTarget,
} from "./bill-discounts-standing.js";
import { refuseBelowAdvances } from "./bill-advances.js";
import { bumpPartyRevision, partyOfOrder } from "./parties.js";
import { setMenuRowOf, type Replaced } from "./set-menu-adjustment.js";
import { refuseAdjustedTotal, releaseDishes } from "./set-menu-dish-release.js";
import { regroupBills, takesSetMenus } from "./set-menu-regroup.js";
import { assertTabOpen, storedOrderTotal } from "./stored-order-lines.js";
import type { TillSaleResult } from "./till-sale.js";
import type { TradingContext } from "./trading-context.js";
import { withWriteUndone } from "./undone-write.js";
import { splitLinesWithinOrder } from "./working-order-transfer.js";
import {
  captureOrderEdit,
  readOrderRevision,
  type OrderAttendance,
} from "./working-order-context.js";
import "./errors.js";

/** What a comp or discount held on the bill is given on: the whole bill, a set-menu row, or a
 * dish (`line`). */
export type HeldTarget =
  | Extract<AskedTarget, { kind: "bill" }>
  | (Extract<AskedTarget, { kind: "set_menu" }> & { setMenuId: string; name: string })
  | (Extract<AskedTarget, { kind: "line" }> & { name: string });

/** What `ask` holds its comp or discount on; null for a cancel, and for Free on a dish, anything
 * on an extra, a till row of portions or one giving an ended discount again, which are written
 * onto their lines. */
export async function heldTargetOf(
  tx: Transaction,
  ask: Pick<AdjustmentAsk, "orderId" | "lineId" | "lineIds" | "action" | "reapplies">,
): Promise<HeldTarget | null> {
  if (ask.lineId === null) return { kind: "bill" };
  if (ask.action === "cancel") return null;
  const setMenu = await setMenuRowOf(tx, ask.orderId, ask.lineId);
  if (setMenu?.setMenuId != null) {
    return {
      kind: "set_menu",
      lineId: ask.lineId,
      setMenuId: setMenu.setMenuId,
      name: setMenu.name,
    };
  }
  if (ask.action === "comp" || ask.lineIds !== undefined || ask.reapplies !== undefined) {
    return null;
  }
  const [dish] = await tx
    .select({
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
      parentLineId: workingOrderLines.parentLineId,
      setMenuRole: workingOrderLines.setMenuRole,
    })
    .from(workingOrderLines)
    .where(
      and(eq(workingOrderLines.id, ask.lineId), eq(workingOrderLines.workingOrderId, ask.orderId)),
    );
  if (dish === undefined || dish.parentLineId !== null || dish.setMenuRole === "set_menu") {
    return null;
  }
  return { kind: "line", lineId: ask.lineId, name: staffPresentationName(dish) };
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
 * or, for a held discount on the whole bill or a set menu that replaces one (plan A1621 D22, D23
 * point 2), a placed bill with no sale, whose lines it does not write. A held discount gives no notice's discount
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
  // Held on a dish, it may release the dish or split it, and it works the set menus out again.
  if (target.kind === "line") return assertTabOpen(tx, ask.orderId);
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

/** The line a discount on a dish is held on: the dish, first written out of its set menu at its a
 * la carte price where `plan` releases it, or the part `plan` covers, split off with its extras. */
async function heldDishLine(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
  plan: Plan,
): Promise<string> {
  await releaseDishes(tx, plan.released);
  const dishId = plan.line!.id;
  if (plan.carve === null) return dishId;
  const carved = await splitLinesWithinOrder(
    tx,
    cfg,
    orderId,
    [{ lineNo: plan.carve.lineNo, quantity: thousandthsToDecimal(plan.carve.quantity) }],
    { splitExtras: true },
  );
  return carved.get(dishId)!.id;
}

/** Refuses `adjustment.exceeds_amount` an amount on a dish that the held discounts worked out
 * before it leave too little of the dish and its extras to take whole (`cutDown`), naming what it
 * could take. */
function refuseCutDown(ask: AdjustmentAsk, cutDown: boolean, takes: Decimal): void {
  if (!cutDown) return;
  throw new AppError("adjustment.exceeds_amount", {
    requested: money(ask.amount!),
    available: money(takes),
  });
}

/**
 * The bill's shown total now and once the discount on a dish `plan` judged is held, for the comp
 * window. Worked out without writing where the dish keeps its set menu and its line whole; null,
 * for its lines alone to give it, where neither held discounts nor set menus can tell the part
 * split off from the rest; else given, read and undone.
 */
export async function heldDishTotal(
  tx: Transaction,
  cfg: TradingContext,
  ask: AdjustmentAsk,
  plan: Plan,
): Promise<{ before: Decimal; after: Decimal } | null> {
  const target = plan.held!;
  if (plan.carve === null && plan.released.length === 0) {
    const asked = await workOutAsked(tx, ask, { kind: "line", lineId: plan.line!.id });
    refuseCutDown(ask, asked.cutDown, asked.takes);
    return { before: asked.now, after: asked.after };
  }
  if (
    (await readPendingDiscounts(tx, [ask.orderId])).length === 0 &&
    !plan.rows.some(({ setMenuRole }) => setMenuRole !== null) &&
    !(await takesSetMenus(tx, ask.orderId))
  ) {
    return null;
  }
  const before = await storedOrderTotal(tx, ask.orderId);
  const after = await withWriteUndone(tx, async () => {
    const args = { ...ask, submissionId: randomUUID() };
    await giveHeldDiscount(tx, cfg, args, plan, target, null, null, undefined, undefined);
    return storedOrderTotal(tx, ask.orderId);
  });
  return { before, after };
}

/**
 * Holds the comp or discount `plan` judged on `target`, the whole bill, a set menu or a dish, as a
 * row of its own, the lines left at their prices, first deleting what it replaces in the same
 * transaction. A dish is first released from its set menu or has its part split off, as
 * {@link heldDishLine} says, and the bill's set menus are worked out again around it; `before` is
 * the bill's total before, for the simplified-invoice limit a released dish can raise it past. The
 * plan has already refused an amount its target cannot take (`refuseExceedingAmount`, or the
 * spread over a dish); one the held discounts before it leave a dish too little of is refused
 * here, and one that takes nothing `adjustment.no_reduction`. Moves the bill's and its party's
 * revisions on and records `discount.given`.
 */
export async function giveHeldDiscount(
  tx: Transaction,
  cfg: TradingContext,
  args: AdjustmentArgs,
  plan: Plan,
  target: HeldTarget,
  before: Decimal | null,
  approvedBy: string | null,
  attendance: OrderAttendance | undefined,
  complete: (() => Promise<TillSaleResult | null>) | undefined,
): Promise<{ adjustmentIds: string[]; revision: number; invoice?: TillSaleResult }> {
  const { orderId } = args;
  const action = args.action as Exclude<AdjustmentArgs["action"], "cancel">;
  const { replaced, position } = await deleteReplaced(tx, orderId, args.replacesDiscountId, target);
  const lineId = target.kind === "line" ? await heldDishLine(tx, cfg, orderId, plan) : null;
  const at = attendance?.clock.now().instant;
  const amount = args.action === "discount_amount" ? toScale(args.amount!, MONEY_SCALE) : undefined;
  const reason = {
    reasonId: plan.reason.id,
    reasonName: plan.reasonName,
    policySnapshot: policySnapshotOf(plan.reason, { maxBillComp: plan.maxBillComp }),
  };
  const discountId = await insertPendingDiscount(tx, {
    ...(lineId === null ? { workingOrderId: orderId } : { lineId }),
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
  if (lineId !== null) await regroupBills(tx, [orderId]);
  const worked = (await readHeldBillDiscounts(tx, orderId)).worked.discounts.find(
    ({ id }) => id === discountId,
  )!;
  if (worked.takes === 0)
    throw new AppError("adjustment.no_reduction", { workingOrderId: orderId });
  if (plan.asked === null) {
    refuseCutDown(args, worked.holds === "cut_down", centsToDecimal(worked.takes));
    await refuseAdjustedTotal(tx, cfg, orderId, before);
  } else {
    await refuseBelowAdvances(tx, orderId, async () => plan.asked!.after);
  }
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
        target.kind === "bill"
          ? { kind: "bill", targetName: null }
          : { kind: target.kind === "line" ? "dish" : "set_menu", targetName: target.name },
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
