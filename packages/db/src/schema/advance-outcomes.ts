import { sql } from "drizzle-orm";
import { check, foreignKey, index, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import { enumCheck, enumType, id, money, newId, nowIso, table, tsString } from "./columns.js";
import { persons } from "./identity/persons.js";
import { refunds } from "./refunds.js";
import { sales } from "./sales.js";

export const advanceOutcome = enumType(["kept", "given_back", "vat_given_back"]);

/**
 * What became of a booking's advance payment: the venue kept it, gave back all or part of it (one
 * row for each refund corrected on its own receipt, also after a bill took it off), or gave back the
 * VAT it had charged. `kept` and `given_back` name the corrective sale that credited the advance;
 * `vat_given_back` files nothing and names none.
 */
export const advanceOutcomes = table(
  "advance_outcomes",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    advanceSaleId: id("advance_sale_id").notNull(),
    correctiveSaleId: id("corrective_sale_id"),
    refundId: id("refund_id"),
    outcome: advanceOutcome("outcome").notNull(),
    amount: money("amount").notNull(),
    recordedBy: id("recorded_by").notNull(),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
  },
  (t) => [
    foreignKey({
      columns: [t.advanceSaleId],
      foreignColumns: [sales.id],
      name: "advance_outcomes_advance_sale_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.correctiveSaleId],
      foreignColumns: [sales.id],
      name: "advance_outcomes_corrective_sale_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.recordedBy],
      foreignColumns: [persons.id],
      name: "advance_outcomes_recorded_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.refundId],
      foreignColumns: [refunds.id],
      name: "advance_outcomes_refund_fk",
    }).onDelete("restrict"),
    unique("advance_outcomes_refund_key").on(t.refundId),
    unique("advance_outcomes_corrective_sale_key").on(t.correctiveSaleId),
    uniqueIndex("advance_outcomes_vat_given_back_key")
      .on(t.advanceSaleId)
      .where(sql`${t.outcome} = 'vat_given_back'`),
    index("advance_outcomes_advance_sale_idx").on(t.advanceSaleId),
    check("advance_outcomes_outcome_ck", enumCheck(t.outcome)),
    check("advance_outcomes_amount_ck", sql`${t.amount} > 0`),
    check(
      "advance_outcomes_corrective_ck",
      sql`(${t.correctiveSaleId} is null) = (${t.outcome} = 'vat_given_back')`,
    ),
  ],
);
