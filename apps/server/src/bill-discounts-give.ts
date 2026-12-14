import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  approvePendingDiscounts,
  copyPendingDiscountsToParts,
  deletePendingDiscounts,
  insertPendingDiscount,
  policySnapshotOf,
  readPendingDiscounts,
  type AdjustmentStage,
  type PendingDiscount,
  type WorkedBill,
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
  addDecimal,
  AppError,
  centsToDecimal,
  compareDecimal,
  decimalToCents,
  MONEY_SCALE,
  thousandthsToDecimal,
  toScale,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
import { dishOf, readRows, stageOf, type Row } from "./adjustment-rows.js";
import type {
  AdjustmentArgs,
  AdjustmentAsk,
  AdjustmentPreview,
  Plan,
} from "./adjustments-apply.js";
import type { Change } from "./adjustment-reprice.js";
import { invalid, money } from "./bill-allocation.js";
import { readHeldBillDiscounts, type HeldBill } from "./bill-discounts-read.js";
import {
  askedPosition,
  linesLeft,
  linesMovedBy,
  replacedBy,
  workOutAsked,
  type AskedLine,
  type AskedTarget,
  type HeldTakes,
} from "./bill-discounts-standing.js";
import { refuseBelowAdvances } from "./bill-advances.js";
import { bumpPartyRevision, partyOfOrder } from "./parties.js";
import type { Replaced } from "./set-menu-adjustment.js";
import { withPlacedOrderOpenForDiscounts } from "./sent-order-open.js";
import { refuseAdjustedTotal, releaseDishes } from "./set-menu-dish-release.js";
import { regroupBills, takesSetMenus } from "./set-menu-regroup.js";
import {
  assertTabOpen,
  storedOrderFigures,
  storedOrderTotal,
  type StoredOrderFigures,
} from "./stored-order-lines.js";
import type { TillSaleResult } from "./till-sale.js";
import type { TradingContext } from "./trading-context.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { withWriteUndone } from "./undone-write.js";
import { splitLinesWithinOrder } from "./working-order-transfer.js";
import {
  captureOrderEdit,
  readOrderRevision,
  type OrderAttendance,
} from "./working-order-context.js";
import "./errors.js";

/** What a comp or discount held on the bill is given on: the whole bill, a set-menu row, or a
 * dish or an extra (`line`). */
export type HeldTarget =
  | Extract<AskedTarget, { kind: "bill" }>
  | (Extract<AskedTarget, { kind: "set_menu" }> & { setMenuId: string; name: string })
  | (Extract<AskedTarget, { kind: "line" }> & { name: string; extra: boolean });

/** What `ask` holds its comp or discount on; null for a cancel. A till row of portions is named by
 * its first dish or extra. */
export async function heldTargetOf(
  tx: Transaction,
  ask: Pick<AdjustmentAsk, "orderId" | "lineId" | "lineIds" | "action">,
): Promise<HeldTarget | null> {
  if (ask.lineId === null) return { kind: "bill" };
  if (ask.action === "cancel") return null;
  const [line] = await tx
    .select({
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
      parentLineId: workingOrderLines.parentLineId,
      setMenuRole: workingOrderLines.setMenuRole,
      setMenuId: workingOrderLines.setMenuId,
    })
    .from(workingOrderLines)
    .where(
      and(eq(workingOrderLines.id, ask.lineId), eq(workingOrderLines.workingOrderId, ask.orderId)),
    );
  if (line?.setMenuRole === "set_menu" && line.setMenuId !== null) {
    return { kind: "set_menu", lineId: ask.lineId, setMenuId: line.setMenuId, name: line.name };
  }
  if (line === undefined || line.setMenuRole === "set_menu") return null;
  return {
    kind: "line",
    lineId: ask.lineId,
    name: staffPresentationName(line),
    extra: line.parentLineId !== null,
  };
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
 * point 2), a placed bill with no sale, opened only when it replaces a dish's own discount, to work
 * its set menus out again.
 */
export async function discountableRevision(
  tx: Transaction,
  ask: AdjustmentAsk,
  target: HeldTarget | null,
): Promise<number> {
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
 * its lines: open with no sale or reopened, or placed with no sale (plan A1621 D23 point 2); else
 * `tab.not_open`. */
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
  if (
    order === undefined ||
    (order.status !== "open" && order.status !== "placed") ||
    (sale !== undefined && !(order.status === "open" && (await isReopenedIn(tx, null, orderId))))
  ) {
    throw new AppError("tab.not_open", { tabId: orderId });
  }
  return order.revision;
}

/** Deletes the discounts among `held`, those held on the bill, that one given on `target`
 * replaces ({@link replacedBy}), answering the id of the one it names and the position the new
 * discount takes. {@link discountableRevision} has refused a `replaces` naming none it may. */
async function deleteReplaced(
  tx: Transaction,
  held: readonly PendingDiscount[],
  replaces: string | undefined,
  target: HeldTarget,
): Promise<{ replaced: string | null; position: number; onDish: boolean }> {
  const { named, rows: gone } = replacedBy(held, replaces, target);
  await deletePendingDiscounts(
    tx,
    gone.map((row) => row.id),
  );
  return {
    replaced: named?.id ?? null,
    position: askedPosition(held, gone),
    onDish: gone.some(({ lineId }) => lineId !== null),
  };
}

/** What {@link giveHeldDiscount} reads of the plan it gives. */
export type GivingPlan = Pick<
  Plan,
  | "reason"
  | "reasonName"
  | "maxBillComp"
  | "asked"
  | "released"
  | "portions"
  | "line"
  | "carve"
  | "rowSplits"
  | "stage"
>;

/** The lines a discount on a dish is held on, first written out of their set menus at their a la
 * carte prices where `plan` releases them: the dish, the portions `plan` takes of a till row, or
 * the part `plan` covers, split off with its extras; `carvedTo` names each line split off by the
 * line it came from, and `carvedFrom` the line of the dish its part came from: the one split, or
 * the row's portion that `plan.rowSplits` joins to the first taken. */
async function heldDishLines(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
  plan: GivingPlan,
): Promise<{ lineIds: string[]; carvedTo: Map<string, string>; carvedFrom?: string }> {
  await releaseDishes(tx, plan.released);
  if (plan.portions !== null) {
    const lineIds = plan.portions.map(({ id }) => id);
    const split = plan.rowSplits.find(
      ({ from, to }) => to === lineIds[0] && !lineIds.includes(from),
    );
    return { lineIds, carvedTo: new Map(), carvedFrom: split?.from };
  }
  const dishId = plan.line!.id;
  if (plan.carve === null) return { lineIds: [dishId], carvedTo: new Map() };
  const carved = await splitLinesWithinOrder(
    tx,
    cfg,
    orderId,
    [{ lineNo: plan.carve.lineNo, quantity: thousandthsToDecimal(plan.carve.quantity) }],
    { splitExtras: true },
  );
  const carvedTo = new Map([...carved].map(([from, { id }]) => [from, id]));
  return { lineIds: [carvedTo.get(dishId)!], carvedTo, carvedFrom: dishId };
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

/** A comp or discount {@link holdDiscount} held: its row, the one it replaced, every row it holds
 * (one per portion), what they take in cents, the bill worked out with them, and each line split
 * off for it by the line it came from. */
export interface Held {
  discountId: string;
  replaced: string | null;
  ids: ReadonlySet<string>;
  takes: number;
  bill: HeldBill;
  worked: WorkedBill;
  carvedTo: ReadonlyMap<string, string>;
  /** The bill's figures as read once it was held, where they were asked for. */
  figures?: StoredOrderFigures;
}

/** The amount and reason a discount given by `args` under `plan` records. */
function givenTerms(args: AdjustmentAsk, plan: GivingPlan) {
  return {
    action: args.action as Exclude<AdjustmentAsk["action"], "cancel">,
    amount: args.action === "discount_amount" ? toScale(args.amount!, MONEY_SCALE) : undefined,
    reason: {
      reasonId: plan.reason.id,
      reasonName: plan.reasonName,
      policySnapshot: policySnapshotOf(plan.reason, { maxBillComp: plan.maxBillComp }),
    },
  };
}

/** How far the dish of `lineId`, the line a dish's discount is held on, had got when given: the
 * plan's, unless a part was split off for it, whose own stage it is. That part is what the
 * discount covers, so its stage is kept even where the written path records the line before the
 * split (#4972's decision 1). */
async function givenStage(
  tx: Transaction,
  orderId: string,
  plan: GivingPlan,
  lineId: string,
): Promise<AdjustmentStage> {
  if (plan.carve === null || plan.portions !== null) return plan.stage!;
  const rows = await readRows(tx, orderId);
  return stageOf(
    dishOf(
      rows.find(({ id }) => id === lineId)!,
      rows,
    ),
  );
}

/** Holds the discount {@link giveHeldDiscount} gives, with its refusals, and nothing else: `held`
 * is what the bill holds before it. With `figures`, it reads the bill's figures and answers them;
 * without, it reads its held discounts, and its total only where a refusal needs it. */
async function holdDiscount(
  tx: Transaction,
  cfg: TradingContext,
  args: AdjustmentAsk,
  plan: GivingPlan,
  target: HeldTarget,
  opts: {
    before: Decimal | null;
    approvedBy: string | null;
    held: readonly PendingDiscount[];
    at: Date | undefined;
    figures: boolean;
  },
): Promise<Held> {
  const { orderId } = args;
  const { action, amount, reason } = givenTerms(args, plan);
  const { replaced, position, onDish } = await deleteReplaced(
    tx,
    opts.held,
    args.replacesDiscountId,
    target,
  );
  const {
    lineIds: [lineId = null, ...portions],
    carvedTo,
    carvedFrom,
  } = target.kind === "line"
    ? await heldDishLines(tx, cfg, orderId, plan)
    : { lineIds: [], carvedTo: new Map<string, string>() };
  const discountId = await insertPendingDiscount(tx, {
    ...(lineId === null ? { workingOrderId: orderId } : { lineId, carvedFrom }),
    ...(target.kind === "set_menu"
      ? { setMenuLineId: target.lineId, setMenuId: target.setMenuId, setMenuName: target.name }
      : {}),
    action,
    percentBp: args.action === "discount_percent" ? args.percentBp! : null,
    amount: amount === undefined ? null : decimalToCents(amount),
    origin: "given",
    givenStage: lineId === null ? null : await givenStage(tx, orderId, plan, lineId),
    givenTogether: randomUUID(),
    position,
    ...reason,
    requestedBy: args.operatorId,
    approvedBy: opts.approvedBy,
    note: args.note,
    givenAt: (opts.at ?? new Date()).toISOString(),
  });
  // One row per portion, an amount shared over them as a split line's is (plan A1621 D10).
  const copies = await copyPendingDiscountsToParts(
    tx,
    portions.map((to) => ({ from: lineId!, to })),
    new Set([discountId]),
  );
  // A dish whose own discount was replaced can rejoin a set menu; a placed bill is opened for it
  // while it holds the new discount.
  if (lineId !== null || onDish) {
    await withPlacedOrderOpenForDiscounts(tx, orderId, () => regroupBills(tx, [orderId]));
  }
  const ids = new Set([discountId, ...copies.map(({ id }) => id)]);
  const figures = opts.figures ? await storedOrderFigures(tx, orderId) : undefined;
  const { bill, worked } = figures?.discounts ?? (await readHeldBillDiscounts(tx, orderId));
  let takes = 0;
  let cutDown = false;
  for (const discount of worked.discounts) {
    if (!ids.has(discount.id)) continue;
    takes += discount.takes;
    cutDown ||= discount.holds === "cut_down";
  }
  if (takes === 0) throw new AppError("adjustment.no_reduction", { workingOrderId: orderId });
  if (plan.asked === null) {
    refuseCutDown(args, cutDown, centsToDecimal(takes));
    await refuseAdjustedTotal(tx, cfg, orderId, opts.before, figures?.total);
  } else {
    // The total the plan worked out came before any dish rejoined a set menu.
    await refuseBelowAdvances(
      tx,
      orderId,
      async () => figures?.total ?? (await storedOrderTotal(tx, orderId)),
    );
  }
  return {
    discountId,
    replaced,
    ids,
    takes,
    bill: bill!,
    worked,
    carvedTo,
    ...(figures === undefined ? {} : { figures }),
  };
}

/** What the save of a dish's discount holds it with: the bill's total before the save, for the
 * simplified-invoice limit, and when it is given. */
export interface Giving {
  before: Decimal | null;
  at: Date | undefined;
  /** The bill's figures, read since anything last wrote its lines or held discounts. */
  figures?: StoredOrderFigures;
}

/** Holds a dish's discount for real and answers its figures, `given` what it held. */
export type HoldingDish = () => Promise<HeldDishFigures & { given: Held }>;

/**
 * What the discount on a dish that `plan` judged takes once held, for the comp window and its
 * limits: the bill's shown total now and after, what it takes off each line the window names, and
 * the rows the held discounts leave each line at with it among them (`rowsLeft`, each of the
 * plan's rows found on the line `partOf` names). Worked out without writing where the dish keeps
 * its set menu and its line whole; else given, read and undone, with the save's refusals, or, with
 * `giving`, answered as a {@link HoldingDish} that gives it and keeps it. Null where the bill holds
 * no discount and no set menu and the dish is no till row, so its own lines show what it takes;
 * "untried" where it must be given and there is no `cfg` to write with.
 */
export async function heldDishFigures(
  tx: Transaction,
  cfg: TradingContext | null,
  ask: AdjustmentAsk,
  plan: GivingPlan & Pick<Plan, "changes" | "rows">,
  target: Extract<HeldTarget, { kind: "line" }>,
  giving?: Giving,
): Promise<HeldDishFigures | HoldingDish | "untried" | null> {
  const rowOf = new Map(plan.rows.map((row) => [row.id, row]));
  const row = plan.portions !== null;
  if (!row && plan.carve === null && plan.released.length === 0) {
    const asked = await workOutAsked(
      tx,
      ask,
      { kind: "line", lineId: target.lineId },
      giving?.figures,
    );
    refuseCutDown(ask, asked.cutDown, asked.takes);
    return {
      before: asked.now,
      after: asked.after,
      takes: asked.takes,
      lines: previewLines(plan.changes, asked.lines, (id) => rowOf.get(id)!),
      rowsLeft: asked.rowsLeft,
      partOf: (id) => id,
    };
  }
  const held = await readPendingDiscounts(tx, [ask.orderId]);
  if (
    !row &&
    held.length === 0 &&
    !plan.rows.some(({ setMenuRole }) => setMenuRole !== null) &&
    !(await takesSetMenus(tx, ask.orderId))
  ) {
    return null;
  }
  if (cfg === null) return "untried";
  const before = giving?.figures?.total ?? (await storedOrderTotal(tx, ask.orderId));
  const hold: HoldingDish = async () => {
    const given = await holdDiscount(tx, cfg, ask, plan, target, {
      before:
        giving === undefined
          ? cfg.simplifiedInvoiceLimit === null
            ? null
            : before
          : giving.before,
      approvedBy: null,
      held,
      at: giving?.at,
      figures: true,
    });
    const from = new Map([...given.carvedTo].map(([was, now]) => [now, was]));
    const moved = given.worked.discounts
      .filter(({ id }) => given.ids.has(id))
      .flatMap((one) => linesMovedBy(given.bill, given.worked, one));
    return {
      before,
      after: given.figures!.total,
      takes: centsToDecimal(given.takes),
      lines: previewLines(plan.changes, moved, (id) => rowOf.get(from.get(id) ?? id)!),
      ...linesLeft(given.bill, given.worked),
      partOf: (id) => given.carvedTo.get(id) ?? id,
      given,
    };
  };
  if (giving !== undefined) return hold;
  return withWriteUndone(tx, async () => {
    const figures: HeldDishFigures = await hold();
    delete figures.given;
    return figures;
  });
}

/** {@link heldDishFigures}' figures. */
export interface HeldDishFigures {
  before: Decimal;
  after: Decimal;
  takes: Decimal;
  lines: AdjustmentPreview["lines"];
  rowsLeft: HeldTakes["rowsLeft"];
  partOf: (rowId: string) => string;
  /** What the save held for it, where it was held for real ({@link HoldingDish}). */
  given?: Held;
}

/** Which of a dish's discount's lines `row` is: the dish, or one of its extras by product. */
function previewKey(row: Row): string {
  return row.parentLineId === null
    ? "dish"
    : JSON.stringify([row.productId, row.name, row.variantName, row.extraListId]);
}

/**
 * What the dish's discount takes off each line, as `moved` (the working-out's lines, `rowOf`
 * naming the row each is or was split from) gives it, named as `changes` names them: one line, or
 * a till row's first portion and each of its extras for all the row's portions together.
 */
function previewLines(
  changes: readonly Change[],
  moved: readonly AskedLine[],
  rowOf: (lineId: string) => Row,
): AdjustmentPreview["lines"] {
  const byKey = new Map<string, AskedLine[]>();
  for (const line of moved) {
    const key = previewKey(rowOf(line.lineId));
    byKey.set(key, [...(byKey.get(key) ?? []), line]);
  }
  return changes.map(({ row }) => {
    const mine = byKey.get(previewKey(row)) ?? [];
    const priced: { quantity: Decimal; unitGross: Decimal }[] = [];
    for (const one of mine.flatMap(({ rows: after }) => after)) {
      const same = priced.find(({ unitGross }) => compareDecimal(unitGross, one.unitGross) === 0);
      if (same === undefined) priced.push({ ...one });
      else same.quantity = addDecimal(same.quantity, one.quantity);
    }
    return {
      lineId: row.id,
      lineNo: row.lineNo,
      reduction: money(sumDecimals(mine.map(({ reduction }) => reduction))),
      rows: priced.map(({ quantity, unitGross }) => ({ quantity, unitGross: money(unitGross) })),
    };
  });
}

/**
 * For the comp window, the bill's shown total now and once the discount on the whole bill or a set
 * menu `plan` judged is held, and what it takes, where it replaces a dish's own discount: that
 * dish may rejoin a set menu, which only giving it shows, so it is given, read and undone. Null
 * for any other discount.
 */
export async function replacingDishTotal(
  tx: Transaction,
  cfg: TradingContext,
  ask: AdjustmentAsk,
  plan: GivingPlan & Pick<Plan, "held">,
): Promise<{ before: Decimal; after: Decimal; takes: Decimal } | null> {
  const target = plan.held;
  if (target == null || target.kind === "line" || ask.replacesDiscountId === undefined) return null;
  const held = await readPendingDiscounts(tx, [ask.orderId]);
  const { rows } = replacedBy(held, ask.replacesDiscountId, target);
  if (!rows.some(({ lineId }) => lineId !== null)) return null;
  const before = await storedOrderTotal(tx, ask.orderId);
  return withWriteUndone(tx, async () => {
    const given = await holdDiscount(tx, cfg, ask, plan, target, {
      before: null,
      approvedBy: null,
      held,
      at: undefined,
      figures: true,
    });
    return {
      before,
      after: given.figures!.total,
      takes: centsToDecimal(given.takes),
    };
  });
}

/**
 * Holds the comp or discount `plan` judged on `target`, the whole bill, a set menu, or a dish or an
 * extra, as a row of its own, the lines left at their prices, first deleting what it replaces in the
 * same transaction. A dish is first released from its set menu or has its part split off, as
 * {@link heldDishLines} says, and the bill's set menus are worked out again around it; `before` is
 * the bill's total before, for the simplified-invoice limit a released dish can raise it past. The
 * plan has already refused an amount its target cannot take (`refuseExceedingAmount`, or the
 * spread over a dish); one the held discounts before it leave a dish too little of is refused as
 * it is held, and one that takes nothing `adjustment.no_reduction`. With `given`, what the plan
 * already held for it ({@link HoldingDish}), it holds nothing more and records `approvedBy` on
 * those rows. Moves the bill's and its party's revisions on and records `discount.given`.
 */
export async function giveHeldDiscount(
  tx: Transaction,
  cfg: TradingContext,
  args: AdjustmentArgs,
  plan: GivingPlan,
  target: HeldTarget,
  opts: {
    before: Decimal | null;
    approvedBy: string | null;
    attendance?: OrderAttendance;
    complete?: () => Promise<TillSaleResult | null>;
    given?: Held;
    at: Date | undefined;
    /** Whether the caller hands the bill's figures to a next dish, so holding the discount here
     * reads them. */
    handOn?: boolean;
  },
): Promise<{
  adjustmentIds: string[];
  revision: number;
  invoice?: TillSaleResult;
  figures?: StoredOrderFigures;
}> {
  const { orderId } = args;
  const { attendance, approvedBy, at } = opts;
  const given =
    opts.given ??
    (await holdDiscount(tx, cfg, args, plan, target, {
      before: opts.before,
      approvedBy,
      held: await readPendingDiscounts(tx, [orderId]),
      at,
      figures: opts.handOn === true,
    }));
  const approved = opts.given !== undefined && approvedBy !== null;
  if (approved) await approvePendingDiscounts(tx, [...given.ids], approvedBy);
  const { action, amount, reason } = givenTerms(args, plan);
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
      discountId: given.discountId,
      on:
        target.kind === "bill"
          ? { kind: "bill", targetName: null }
          : {
              kind: target.kind === "set_menu" ? "set_menu" : target.extra ? "extra" : "dish",
              targetName: target.name,
            },
      action,
      percentBp: args.action === "discount_percent" ? args.percentBp! : null,
      amount: amount === undefined ? null : money(amount),
      takes: centsToDecimal(given.takes),
      reasonId: reason.reasonId,
      reasonName: reason.reasonName,
      requestedBy: args.operatorId,
      approvedBy,
      replaces: given.replaced,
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
  const invoice = await opts.complete?.();
  // Issuing writes the held discounts onto the lines, moving the revision on again.
  if (invoice != null) {
    return { adjustmentIds: [], revision: await readOrderRevision(tx, orderId), invoice };
  }
  // Approving writes the held rows after they were read, so their figures are not handed on.
  return approved || given.figures === undefined
    ? { adjustmentIds: [], revision }
    : { adjustmentIds: [], revision, figures: given.figures };
}
