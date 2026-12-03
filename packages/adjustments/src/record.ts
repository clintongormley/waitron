import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, notExists, or, sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import {
  centsToDecimal,
  decimalToCents,
  rawCentsToDecimal,
  rawThousandthsToDecimal,
  stringToThousandths,
  type Decimal,
} from "@waitron/shared";
import { isFullComp } from "./full-comp.js";
import type { AdjustmentAction, AdjustmentPolicySnapshot } from "@waitron/shared";
import {
  adjustmentEndingLines,
  adjustmentLines,
  adjustments,
  workingOrderLines,
  type AdjustmentSplit,
  type AdjustmentStage,
} from "@waitron/db";

/** An adjustment to record. `line` is null for a discount on the whole bill. */
export interface NewAdjustment {
  workingOrderId: string;
  line: {
    id: string;
    name: string;
    /** The line's quantity when it was adjusted. */
    quantity: string;
    /** The unit price before any adjustment touched the line. */
    listUnitPriceGross: Decimal;
    creditedTo: string | null;
    stage: AdjustmentStage;
  } | null;
  /** The rows this adjustment split off, each with the row it came from. */
  splits?: readonly AdjustmentSplit[];
  /** How much of the line the adjustment covered; null exactly when `line` is. */
  quantity: string | null;
  reason: { id: string; name: string; policy: AdjustmentPolicySnapshot };
  action: AdjustmentAction;
  percentBp: number | null;
  beforeAmount: Decimal;
  afterAmount: Decimal;
  /** `beforeAmount` less `afterAmount`: what was actually taken off. */
  reduction: Decimal;
  nominalValue: Decimal;
  requestedBy: string;
  approvedBy: string | null;
  note: string | null;
  byGuest?: boolean;
  chargeKept?: boolean;
  preparationStarted?: boolean | null;
  refundHandoff?: boolean;
  refundValue?: Decimal | null;
  /** The comp or discount this one gives again. */
  reappliesAdjustmentId?: string | null;
  /** On a share of another bill's whole-bill discount: that bill's name and its percentage. */
  sharedFrom?: { billName: string; percentBp: number | null } | null;
}

/** Writes one adjustment row and returns its id. */
export async function recordAdjustment(tx: Transaction, row: NewAdjustment): Promise<string> {
  const { line } = row;
  const [written] = await tx
    .insert(adjustments)
    .values({
      workingOrderId: row.workingOrderId,
      lineId: line?.id ?? null,
      splits: [...(row.splits ?? [])],
      lineName: line?.name ?? null,
      lineQuantity: line === null ? null : stringToThousandths(line.quantity),
      lineListUnitPrice: line === null ? null : decimalToCents(line.listUnitPriceGross),
      creditedTo: line?.creditedTo ?? null,
      reasonId: row.reason.id,
      reasonName: row.reason.name,
      policySnapshot: row.reason.policy,
      action: row.action,
      quantity: row.quantity === null ? null : stringToThousandths(row.quantity),
      percentBp: row.percentBp,
      beforeAmount: decimalToCents(row.beforeAmount),
      afterAmount: decimalToCents(row.afterAmount),
      reduction: decimalToCents(row.reduction),
      nominalValue: decimalToCents(row.nominalValue),
      requestedBy: row.requestedBy,
      approvedBy: row.approvedBy,
      note: row.note,
      stage: line?.stage ?? null,
      byGuest: row.byGuest ?? false,
      chargeKept: row.chargeKept ?? false,
      preparationStarted: row.preparationStarted ?? null,
      refundHandoff: row.refundHandoff ?? false,
      refundValue: row.refundValue == null ? null : decimalToCents(row.refundValue),
      reappliesAdjustmentId: row.reappliesAdjustmentId ?? null,
      sharedFromBillName: row.sharedFrom?.billName ?? null,
      sharedFromPercentBp: row.sharedFrom?.percentBp ?? null,
    })
    .returning({ id: adjustments.id });
  return written!.id;
}

/** What one of a reason's comps or discounts took off a line, the line's quantity then, and its
 * quantity now. */
export interface ReasonStandingRow {
  reduction: Decimal;
  quantityThen: Decimal;
  quantityNow: Decimal;
}

/** What the reason's comps and discounts, recorded on any bill, took off each line now on this bill
 * and have not given back, leaving out `ended` as well. Only comps and discounts write rows today; a
 * cancel's would be left out all the same, since a reason changed from Void to Comp keeps its id. */
export async function readReasonStanding(
  tx: Transaction,
  query: { workingOrderId: string; reasonId: string; ended?: readonly string[] },
): Promise<ReasonStandingRow[]> {
  const { workingOrderId, reasonId, ended = [] } = query;
  const rows = await tx.execute<{
    reduction: string;
    quantityThen: string;
    quantityNow: string;
  }>(sql`
    select cast(taken.reduction as text) as "reduction",
      cast(taken.quantity as text) as "quantityThen",
      cast(line.quantity as text) as "quantityNow"
    from adjustment_lines taken
    join adjustments record on record.id = taken.adjustment_id
    join working_order_lines line on line.id = taken.line_id
    left join adjustment_ending_lines given on given.adjustment_line_id = taken.id
    where record.reason_id = ${reasonId} and record.action <> 'cancel'
      and line.working_order_id = ${workingOrderId} and given.id is null
      and taken.adjustment_id not in (select value from json_each(${JSON.stringify(ended)}))`);
  return rows.rows.map((row) => ({
    reduction: rawCentsToDecimal(row.reduction),
    quantityThen: rawThousandthsToDecimal(row.quantityThen),
    quantityNow: rawThousandthsToDecimal(row.quantityNow),
  }));
}

/** A comp or discount still standing on a bill. `lineId` is null for one on the whole bill. */
export interface BillAdjustment {
  lineId: string | null;
  splits: AdjustmentSplit[];
  /** It covered less than the whole quantity of its line. */
  partOfLine: boolean;
  action: Exclude<AdjustmentAction, "cancel">;
  /**
   * What this step took off the price before it: a percentage's own, or for an amount that is not
   * `full` its share of that price, half up to a basis point and kept within 1..9999 so it never
   * reads 0% or 100%. Null for Free and a full amount.
   */
  percentBp: number | null;
  reduction: Decimal;
  /**
   * Free, or an amount that left its item, or the bill for a bill-wide amount, at zero: it prints
   * as 100%.
   */
  full: boolean;
}

/**
 * The comps and discounts this bill's receipt reads (it prints only those that took something off),
 * oldest first: each that still takes something off a row now on this bill, wherever it was given,
 * and each given on this bill that never took anything off a row now elsewhere and has given nothing
 * back. A record stays on the bill it was
 * given on while its rows move (a set menu moved whole keeps its discount), so the rows decide.
 * Cancellations are not read.
 */
export async function readBillAdjustments(
  tx: Transaction,
  workingOrderId: string,
): Promise<BillAdjustment[]> {
  const rows = await tx
    .select({
      lineId: adjustments.lineId,
      splits: adjustments.splits,
      quantity: adjustments.quantity,
      lineQuantity: adjustments.lineQuantity,
      action: adjustments.action,
      percentBp: adjustments.percentBp,
      reduction: adjustments.reduction,
      beforeAmount: adjustments.beforeAmount,
      afterAmount: adjustments.afterAmount,
    })
    .from(adjustments)
    .where(
      and(
        ne(adjustments.action, "cancel"),
        or(
          inArray(
            adjustments.id,
            tx
              .select({ id: adjustmentLines.adjustmentId })
              .from(workingOrderLines)
              .innerJoin(adjustmentLines, eq(adjustmentLines.lineId, workingOrderLines.id))
              .leftJoin(
                adjustmentEndingLines,
                eq(adjustmentEndingLines.adjustmentLineId, adjustmentLines.id),
              )
              .where(
                and(
                  eq(workingOrderLines.workingOrderId, workingOrderId),
                  gt(adjustmentLines.reduction, 0),
                  isNull(adjustmentEndingLines.id),
                ),
              ),
          ),
          and(
            eq(adjustments.workingOrderId, workingOrderId),
            notExists(
              tx
                .select({ id: adjustmentLines.id })
                .from(adjustmentLines)
                .leftJoin(workingOrderLines, eq(workingOrderLines.id, adjustmentLines.lineId))
                .leftJoin(
                  adjustmentEndingLines,
                  eq(adjustmentEndingLines.adjustmentLineId, adjustmentLines.id),
                )
                .where(
                  and(
                    eq(adjustmentLines.adjustmentId, adjustments.id),
                    or(
                      isNotNull(adjustmentEndingLines.id),
                      and(
                        gt(adjustmentLines.reduction, 0),
                        ne(workingOrderLines.workingOrderId, workingOrderId),
                      ),
                    ),
                  ),
                ),
            ),
          ),
        ),
      ),
    )
    // Records written in one transaction can share a millisecond: a tie falls back to `rowid`, the
    // order they were written in, which the receipt prints them in.
    .orderBy(asc(adjustments.createdAt), sql`${adjustments}.rowid`);
  return rows.map(
    ({ quantity, lineQuantity, reduction, action, beforeAmount, afterAmount, ...row }) => {
      const full = isFullComp({ action, afterAmount: centsToDecimal(afterAmount) });
      return {
        ...row,
        // The query leaves cancellations out.
        action: action as BillAdjustment["action"],
        percentBp:
          action === "discount_amount" && !full ? shareBp(reduction, beforeAmount) : row.percentBp,
        // A line row holds both counts (`adjustments_line_level_ck`).
        partOfLine: row.lineId !== null && quantity! < lineQuantity!,
        reduction: centsToDecimal(reduction),
        full,
      };
    },
  );
}

/** `part` of `whole`, both whole cents, in basis points half up, within 1..9999. */
function shareBp(part: number, whole: number): number {
  return Math.min(9999, Math.max(1, Math.floor((part * 20000 + whole) / (2 * whole))));
}
