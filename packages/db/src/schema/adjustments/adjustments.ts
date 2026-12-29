import { sql } from "drizzle-orm";
import { check, foreignKey, index } from "drizzle-orm/sqlite-core";
import {
  enumCheck,
  enumType,
  flag,
  id,
  json,
  label,
  money,
  newId,
  nowIso,
  quantity,
  rate,
  table,
  tsString,
} from "../columns.js";
import { persons } from "../identity/persons.js";
import { workingOrders } from "../orders.js";
import { ADJUSTMENT_ACTIONS, type AdjustmentPolicySnapshot } from "@waitron/shared";

const adjustmentAction = enumType(ADJUSTMENT_ACTIONS);

/** How far the adjusted line had got when the adjustment was made. */
export const adjustmentStage = enumType(["unsent", "held", "fired", "served"]);

export type AdjustmentStage = (typeof adjustmentStage.enumValues)[number];

/** A row an adjustment split off `from` as the new row `to`. */
export interface AdjustmentSplit {
  from: string;
  to: string;
}

/**
 * One cancellation, comp or discount taken off a bill, with the line and the reason copied as they
 * were. Declared `appendOnly()` in `../../classification.ts`. A row with no
 * `line_id` is a discount on the whole bill.
 */
export const adjustments = table(
  "adjustments",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    workingOrderId: id("working_order_id").notNull(),
    // No foreign key: a cancel deletes the line, and a key from a row nothing may change would
    // refuse that delete.
    lineId: id("line_id"),
    // Keep the split ids here because a split can leave no adjustment_lines row.
    // Cancelling a line can delete it, so these ids have no foreign key.
    splits: json<AdjustmentSplit[]>("splits").notNull(),
    lineName: label("line_name"),
    lineQuantity: quantity("line_quantity"),
    /** The line's unit price before any adjustment touched it. */
    lineListUnitPrice: money("line_list_unit_price"),
    creditedTo: id("credited_to"),
    // No foreign key: the configuration import deletes every reason; `reason_name` and
    // `policy_snapshot` keep the history. This id groups rows, and the ids in
    // `packages/adjustments/src/fixed-reasons.ts` mark the dishes Close without paying took off.
    reasonId: id("reason_id"),
    reasonName: label("reason_name"),
    policySnapshot: json<AdjustmentPolicySnapshot>("policy_snapshot"),
    action: adjustmentAction("action").notNull(),
    /** How much of the line the adjustment covered. */
    quantity: quantity("quantity"),
    percentBp: rate("percent_bp"),
    /** What the adjustment applied to, before and after it. */
    beforeAmount: money("before_amount").notNull(),
    afterAmount: money("after_amount").notNull(),
    reduction: money("reduction").notNull(),
    /** The list value of what was adjusted, which reports keep apart from the reduction. */
    nominalValue: money("nominal_value").notNull(),
    requestedBy: id("requested_by").notNull(),
    approvedBy: id("approved_by"),
    note: label("note"),
    stage: adjustmentStage("stage"),
    byGuest: flag("by_guest").notNull().default(false),
    chargeKept: flag("charge_kept").notNull().default(false),
    preparationStarted: flag("preparation_started"),
    /** The comp or discount this one gives again. */
    reappliesAdjustmentId: id("reapplies_adjustment_id"),
    /** Set on a share of another bill's whole-bill discount, as its held row named it. */
    sharedFromBillName: label("shared_from_bill_name"),
    sharedFromPercentBp: rate("shared_from_percent_bp"),
    /** As its held row named it (`bill_discounts.first_given`), or that row's id on the
     * whole-bill percentage first given, so the discount given again recognises its copies. */
    firstGiven: id("first_given"),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
  },
  (t) => [
    foreignKey({
      columns: [t.workingOrderId],
      foreignColumns: [workingOrders.id],
      name: "adjustments_working_order_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.requestedBy],
      foreignColumns: [persons.id],
      name: "adjustments_requested_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.approvedBy],
      foreignColumns: [persons.id],
      name: "adjustments_approved_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.creditedTo],
      foreignColumns: [persons.id],
      name: "adjustments_credited_to_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.reappliesAdjustmentId],
      foreignColumns: [t.id],
      name: "adjustments_reapplies_fk",
    }).onDelete("restrict"),
    index("adjustments_order_reason_idx").on(t.workingOrderId, t.reasonId),
    index("adjustments_requested_by_idx").on(t.requestedBy),
    index("adjustments_approved_by_idx").on(t.approvedBy),
    index("adjustments_reapplies_idx").on(t.reappliesAdjustmentId),
    check("adjustments_action_ck", enumCheck(t.action)),
    check("adjustments_stage_ck", enumCheck(t.stage)),
    check("adjustments_reason_name_ck", sql`length(trim(${t.reasonName})) > 0`),
    check(
      "adjustments_reason_ck",
      sql`(${t.reasonId} is null) = (${t.reasonName} is null)
          and (${t.reasonId} is null) = (${t.policySnapshot} is null)
          and (${t.reasonId} is not null or (${t.action} = 'cancel' and
            (${t.chargeKept} = 1 or (${t.preparationStarted} is 0
              and ${t.stage} is not null and ${t.stage} in ('unsent', 'held', 'fired')))))`,
    ),
    check(
      "adjustments_amounts_ck",
      sql`${t.afterAmount} >= 0 and ${t.afterAmount} <= ${t.beforeAmount}
          and ${t.reduction} = ${t.beforeAmount} - ${t.afterAmount} and ${t.nominalValue} >= 0`,
    ),
    check(
      "adjustments_percent_ck",
      sql`(${t.action} = 'discount_percent') = (${t.percentBp} is not null)
          and (${t.percentBp} is null or ${t.percentBp} between 1 and 10000)`,
    ),
    // Each term says `is not null` itself: a check whose expression is null passes.
    check(
      "adjustments_line_level_ck",
      sql`${t.lineId} is null or (${t.lineName} is not null and ${t.stage} is not null
          and ${t.lineQuantity} is not null and ${t.lineQuantity} > 0
          and ${t.lineListUnitPrice} is not null and ${t.lineListUnitPrice} >= 0
          and ${t.quantity} is not null and ${t.quantity} > 0
          and ${t.quantity} <= ${t.lineQuantity})`,
    ),
    check(
      "adjustments_shared_from_ck",
      sql`(${t.sharedFromBillName} is null and ${t.sharedFromPercentBp} is null)
        or (${t.sharedFromBillName} is not null and ${t.lineId} is not null
          and ${t.action} = 'discount_amount'
          and (${t.sharedFromPercentBp} is null
            or (typeof(${t.sharedFromPercentBp}) = 'integer'
              and ${t.sharedFromPercentBp} between 1 and 10000)))`,
    ),
    check(
      "adjustments_bill_level_ck",
      sql`${t.lineId} is not null or (${t.lineName} is null and ${t.lineQuantity} is null
          and ${t.lineListUnitPrice} is null and ${t.creditedTo} is null and ${t.quantity} is null
          and ${t.stage} is null and ${t.action} in ('discount_percent', 'discount_amount'))`,
    ),
  ],
);
