import type { Transaction } from "@waitron/db";
import { AppError, subtractDecimal } from "@waitron/shared";
import type { Approval } from "@waitron/adjustments";
import {
  giveDiscount,
  planAdjustment,
  type AdjustmentArgs,
  type AdjustmentAsk,
  type ApproverPin,
  type CheckedApprover,
} from "./adjustments-apply.js";
import {
  readRows,
  standInRow,
  wireApproval,
  type Row,
  type WireApproval,
} from "./adjustment-rows.js";
import { money } from "./bill-allocation.js";
import { giveHeldDiscount } from "./bill-discounts-give.js";
import type { BillEditExpected } from "./order-drafts.js";
import { checkPartyRevision, partyRevision, runServiceCommand } from "./parties.js";
import { refuseOtherPartysBill, requireReopenedBillParty } from "./reopened-party-guard.js";
import { fingerprintDishes, type DishLines, type SeveralDishesAnswer } from "./several-dishes.js";
import {
  assertTabOpen,
  storedOrderFigures,
  type StoredOrderFigures,
} from "./stored-order-lines.js";
import type { TillSaleResult } from "./till-sale.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import type { TradingContext } from "./trading-context.js";
import { withWriteUndone } from "./undone-write.js";
import { readOrderRevision, type OrderAttendance } from "./working-order-context.js";
import "./errors.js";

export interface DiscountItemsAsk {
  submissionId: string;
  /** The bill every dish is on. */
  expectedEdit: BillEditExpected;
  expectedPartyRevision: number;
  expectedBillRevision: number;
  reasonId: string;
  action: "comp" | "discount_percent";
  percentBp?: number;
  note?: string;
  approver?: ApproverPin;
  dishes: DishLines[];
}

/** What a preview is asked: the save's terms, without its replay key or approver. */
export type DiscountItemsTerms = Omit<DiscountItemsAsk, "submissionId" | "approver">;

export type DiscountItemsCommand = Omit<DiscountItemsAsk, "approver"> & {
  admission: TradingAdmission;
  approver?: CheckedApprover;
};

export interface DiscountItemsPreview {
  /** What the request takes off the bill. */
  reduction: string;
  billTotal: { before: string; after: string };
  /** The first approval a dish needs, in line order, or null when none does. */
  needsApproval: WireApproval | null;
}

/** Refuses, as `management.request_invalid` on `lineIds`, portions that are not one till row. */
async function requireOneRow(
  tx: Transaction,
  billId: string,
  { lineId, lineIds }: Required<DishLines>,
  rows?: readonly Row[],
): Promise<void> {
  await standInRow(
    tx,
    billId,
    { lineId, lineIds, action: "comp" },
    rows ?? (await readRows(tx, billId)),
  );
}

/** Every dish `ask` names, in line order and each row's portions too, once the bill is this
 * party's or one merged into it, open, at both revisions, and each dish a dish line of it that is
 * not a whole set menu and is still one till row where it names one. Reads only. */
async function requireDiscountable(
  tx: Transaction,
  partyId: string,
  ask: DiscountItemsTerms,
): Promise<DishLines[]> {
  const { billId } = ask.expectedEdit;
  await refuseOtherPartysBill(tx, partyId, billId);
  const billRevision = await assertTabOpen(tx, billId);
  await checkPartyRevision(tx, partyId, ask.expectedPartyRevision, "any");
  if (billRevision !== ask.expectedBillRevision)
    throw new AppError("working_order.out_of_date", {
      workingOrderId: billId,
      revision: billRevision,
    });
  const rows = await readRows(tx, billId);
  const rowOf = new Map(rows.map((row) => [row.id, row]));
  const lineNo = (id: string) => rowOf.get(id)!.lineNo;
  const dishes: DishLines[] = [];
  for (const { lineId, lineIds } of ask.dishes) {
    for (const id of lineIds ?? [lineId]) {
      const row = rowOf.get(id);
      if (row === undefined || row.parentLineId !== null)
        throw new AppError("tab.line_not_found", { tabId: billId, lineId: id });
      if (row.setMenuRole === "set_menu") throw new AppError("set_menu.worked_out_by_bill", {});
    }
    if (lineIds === undefined) {
      dishes.push({ lineId });
      continue;
    }
    await requireOneRow(tx, billId, { lineId, lineIds }, rows);
    // A row goes by its first portion, whichever one the request named.
    const portions = [...lineIds].sort((a, b) => lineNo(a) - lineNo(b));
    dishes.push({ lineId: portions[0]!, lineIds: portions });
  }
  return dishes.sort((a, b) => lineNo(a.lineId) - lineNo(b.lineId));
}

/** Whether the row's portions still make one till row: discounting an earlier dish can move one of
 * them into a set menu. */
async function stillOneRow(
  tx: Transaction,
  billId: string,
  dish: Required<DishLines>,
): Promise<boolean> {
  try {
    await requireOneRow(tx, billId, dish);
    return true;
  } catch (error) {
    if (
      !(error instanceof AppError) ||
      error.code !== "management.request_invalid" ||
      (error.params as { field?: string }).field !== "lineIds"
    )
      throw error;
    return false;
  }
}

/** Runs `first` and then `give` on every dish `ask` names, in line order, once
 * {@link requireDiscountable} admits them; a row an earlier dish broke up is given portion by
 * portion. */
async function eachDish(
  tx: Transaction,
  partyId: string,
  ask: DiscountItemsTerms,
  give: (dish: DishLines) => Promise<void>,
  first?: () => Promise<void>,
): Promise<void> {
  const { billId } = ask.expectedEdit;
  const dishes = await requireDiscountable(tx, partyId, ask);
  await first?.();
  for (const { lineId, lineIds } of dishes) {
    if (lineIds === undefined || (await stillOneRow(tx, billId, { lineId, lineIds }))) {
      await give({ lineId, ...(lineIds === undefined ? {} : { lineIds }) });
      continue;
    }
    for (const id of lineIds) await give({ lineId: id });
  }
}

/** The adjustment one dish of `ask` is given, the save and the preview alike. */
async function dishAdjustment(
  tx: Transaction,
  ask: DiscountItemsTerms,
  operatorId: string,
  { lineId, lineIds }: DishLines,
): Promise<AdjustmentAsk> {
  const { billId } = ask.expectedEdit;
  return {
    orderId: billId,
    expectedEdit: ask.expectedEdit,
    expectedRevision: await readOrderRevision(tx, billId),
    lineId,
    ...(lineIds === undefined ? {} : { lineIds }),
    reasonId: ask.reasonId,
    action: ask.action,
    ...(ask.percentBp === undefined ? {} : { percentBp: ask.percentBp }),
    note: ask.note ?? null,
    operatorId,
  };
}

/** Gives every dish `ask` names the same Free or percentage discount, each judged with the ones
 * before it already held; a refusal undoes them all with the caller's transaction. `complete` runs
 * once, after the last dish. */
export async function discountItems(
  tx: Transaction,
  cfg: TradingContext,
  partyId: string,
  ask: DiscountItemsCommand,
  operatorId: string,
  attendance: OrderAttendance | undefined,
  policy: {
    fallbackLocale: string;
    complete: (billId: string) => Promise<TillSaleResult | null>;
  },
): Promise<SeveralDishesAnswer> {
  const { billId } = ask.expectedEdit;
  return runServiceCommand(
    tx,
    { kind: "party", partyId },
    ask.submissionId,
    "adjustment.discount-items",
    {
      partyId,
      dishes: fingerprintDishes(ask.dishes),
      action: ask.action,
      percentBp: ask.percentBp,
      expectedEdit: ask.expectedEdit,
      operatorId,
      reasonId: ask.reasonId,
      note: ask.note,
      approverId: ask.approver?.personId,
    },
    async () => {
      let figures: StoredOrderFigures | undefined;
      // A request the bill or its dishes refuse answers that refusal, not the trading one.
      const first = async () => {
        await requireEconomicWrite(tx, cfg, ask.admission);
        figures = await storedOrderFigures(tx, billId);
      };
      const give = async (dish: DishLines) => {
        const args: AdjustmentArgs = {
          ...(await dishAdjustment(tx, ask, operatorId, dish)),
          submissionId: "",
          ...(ask.approver === undefined ? {} : { approver: ask.approver }),
        };
        ({ figures } = await giveDiscount(tx, cfg, args, policy.fallbackLocale, {
          attendance,
          ...(figures === undefined ? {} : { figures }),
        }));
      };
      await eachDish(tx, partyId, ask, give, first);
      const invoice = await policy.complete(billId);
      return {
        revision: await partyRevision(tx, partyId),
        billRevision: await readOrderRevision(tx, billId),
        ...(invoice === null ? {} : { invoice }),
      };
    },
    cfg.madeHereSink,
    (inner, id) => requireReopenedBillParty(inner, id, billId),
  );
}

/** What {@link discountItems} would do to the bill, each dish given and its approval collected
 * rather than checked, all of it then undone. */
export async function previewDiscountItems(
  tx: Transaction,
  cfg: TradingContext,
  partyId: string,
  ask: DiscountItemsTerms,
  operatorId: string,
  fallbackLocale: string,
): Promise<DiscountItemsPreview> {
  const { billId } = ask.expectedEdit;
  await requireReopenedBillParty(tx, partyId, billId);
  return withWriteUndone(tx, async () => {
    // Each dish hands the next the bill's figures as it read them after holding its discount.
    let figures = await storedOrderFigures(tx, billId);
    const totalBefore = figures.total;
    let approval: Approval | null = null;
    await eachDish(tx, partyId, ask, async (dish) => {
      const args: AdjustmentArgs = {
        ...(await dishAdjustment(tx, ask, operatorId, dish)),
        submissionId: "",
      };
      // As `applyAdjustment` gives a comp or discount, its approval left unchecked.
      const before = cfg.simplifiedInvoiceLimit === null ? null : figures.total;
      const plan = await planAdjustment(tx, cfg, args, fallbackLocale, {
        before,
        at: undefined,
        figures,
      });
      approval ??= plan.approval;
      const given = await giveHeldDiscount(tx, cfg, args, plan, plan.held!, {
        before,
        approvedBy: null,
        given: plan.dish?.given,
        at: undefined,
      });
      // Approving nothing and issuing nothing, it always hands its figures back.
      figures = given.figures!;
    });
    const totalAfter = figures.total;
    return {
      reduction: money(subtractDecimal(totalBefore, totalAfter)),
      billTotal: { before: money(totalBefore), after: money(totalAfter) },
      needsApproval: approval === null ? null : wireApproval(approval),
    };
  });
}
