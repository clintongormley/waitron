import { sql, type AnyColumn } from "drizzle-orm";
import { check, index, primaryKey, uniqueIndex } from "drizzle-orm/sqlite-core";
import {
  count,
  day,
  enumCheck,
  enumType,
  flag,
  id,
  json,
  label,
  newId,
  table,
  tsString,
} from "@waitron/db";
import { persons } from "@waitron/identity";
import { employments } from "./employments.js";
import { payPeriodClosures } from "./pay-period-closures.js";
import { createdAt, createdByPersonId } from "./work-rules.js";

// `employment_id` is the contract a choice was made for, and stands for its run of contracts without
// a gap: after a gap a person has choices of their own on each side. In `payroll_months` it is the
// contract the hours were worked under.
// Code must not change or delete a saved row, except that removing a payroll addition fills its two
// `removed_` columns, and an import drops the rows of a contract it leaves out. No trigger enforces
// this.

const employmentId = () =>
  id("employment_id")
    .notNull()
    .references(() => employments.id, { onDelete: "restrict" });

/** `is`, not `=`: a day that does not exist gives null, which a check would let through. */
const firstOfMonth = (month: AnyColumn) => sql`${month} is strftime('%Y-%m-01', ${month})`;

const emptyOrCount = (column: AnyColumn) =>
  sql`${column} is null or (typeof(${column}) = 'integer' and ${column} >= 0)`;

/** What a person brought from before Waitron. The latest row counts; an empty figure is one nobody
 * typed. */
export const beforeWaitron = table(
  "before_waitron",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    employmentId: employmentId(),
    countFrom: day("count_from"),
    workedMinutes: count("worked_minutes"),
    holidayDays: count("holiday_days"),
    owedMinutes: count("owed_minutes"),
    owedBy: day("owed_by"),
    createdByPersonId: createdByPersonId(),
    createdAt: createdAt(),
  },
  (t) => [
    index("before_waitron_employment_idx").on(t.employmentId),
    check("before_waitron_worked_ck", emptyOrCount(t.workedMinutes)),
    check("before_waitron_holidays_ck", emptyOrCount(t.holidayDays)),
    check("before_waitron_owed_ck", emptyOrCount(t.owedMinutes)),
    check(
      "before_waitron_owed_by_ck",
      sql`(coalesce(${t.owedMinutes}, 0) > 0) = (${t.owedBy} is not null)`,
    ),
  ],
);

const additionKind = enumType(["hours", "holidays"]);

export const payrollAdditions = table(
  "payroll_additions",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    employmentId: employmentId(),
    month: day("month").notNull(),
    kind: additionKind("kind").notNull(),
    minutes: count("minutes"),
    days: count("days"),
    holidayYear: count("holiday_year"),
    answersQuestion: flag("answers_question").notNull().default(false),
    removedAt: tsString("removed_at"),
    removedByPersonId: id("removed_by_person_id").references(() => persons.id, {
      onDelete: "restrict",
    }),
    createdByPersonId: createdByPersonId(),
    createdAt: createdAt(),
  },
  (t) => [
    index("payroll_additions_employment_idx").on(t.employmentId),
    check("payroll_additions_month_ck", firstOfMonth(t.month)),
    check("payroll_additions_kind_ck", enumCheck(t.kind)),
    check(
      "payroll_additions_amount_ck",
      sql`(${t.kind} = 'hours' and typeof(${t.minutes}) = 'integer' and ${t.minutes} > 0
    and ${t.days} is null and ${t.holidayYear} is null)
  or (${t.kind} = 'holidays' and typeof(${t.days}) = 'integer' and ${t.days} > 0
    and typeof(${t.holidayYear}) = 'integer' and ${t.minutes} is null)`,
    ),
    check("payroll_additions_answer_ck", sql`${t.kind} = 'hours' or ${t.answersQuestion} = 0`),
    check(
      "payroll_additions_removed_ck",
      sql`(${t.removedAt} is null) = (${t.removedByPersonId} is null)`,
    ),
  ],
);

/** The months whose extra hours a manager chose to give back as time off. */
export const timeOffChoices = table(
  "time_off_choices",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    employmentId: employmentId(),
    month: day("month").notNull(),
    createdByPersonId: createdByPersonId(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("time_off_choices_month_uq").on(t.employmentId, t.month),
    check("time_off_choices_month_ck", firstOfMonth(t.month)),
  ],
);

const balanceSide = enumType(["time_off", "make_up", "holidays"]);

/** Amounts are minutes, or days for holidays. The change is `to_amount - from_amount`. */
export const balanceCorrections = table(
  "balance_corrections",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    employmentId: employmentId(),
    side: balanceSide("side").notNull(),
    fromAmount: count("from_amount").notNull(),
    toAmount: count("to_amount").notNull(),
    holidayYear: count("holiday_year"),
    takeBy: day("take_by"),
    reason: label("reason").notNull(),
    createdByPersonId: createdByPersonId(),
    createdAt: createdAt(),
  },
  (t) => [
    index("balance_corrections_employment_idx").on(t.employmentId),
    check("balance_corrections_side_ck", enumCheck(t.side)),
    check(
      "balance_corrections_amounts_ck",
      sql`typeof(${t.fromAmount}) = 'integer' and typeof(${t.toAmount}) = 'integer'
  and (${t.side} = 'holidays' or (${t.fromAmount} >= 0 and ${t.toAmount} >= 0))`,
    ),
    check(
      "balance_corrections_year_ck",
      sql`(${t.side} = 'holidays' and typeof(${t.holidayYear}) = 'integer')
  or (${t.side} <> 'holidays' and ${t.holidayYear} is null)`,
    ),
    check(
      "balance_corrections_take_by_ck",
      sql`${t.takeBy} is null or (${t.side} = 'time_off' and ${t.toAmount} > ${t.fromAmount})`,
    ),
    check("balance_corrections_reason_ck", sql`trim(${t.reason}) <> ''`),
  ],
);

/** What the closing of a month gave payroll, under the contract the hours were worked under. */
export const payrollMonths = table(
  "payroll_months",
  {
    employmentId: employmentId(),
    month: day("month").notNull(),
    closureId: id("closure_id")
      .notNull()
      .references(() => payPeriodClosures.id, { onDelete: "restrict" }),
    allowanceByDate: json<Record<string, number>>("allowance_by_date").notNull(),
    extraPartTimeMinutes: count("extra_part_time_minutes").notNull(),
    extraFullTimeMinutes: count("extra_full_time_minutes").notNull(),
    changesPartTimeMinutes: count("changes_part_time_minutes").notNull(),
    changesFullTimeMinutes: count("changes_full_time_minutes").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.employmentId, t.month], name: "payroll_months_pk" }),
    index("payroll_months_closure_idx").on(t.closureId),
    check("payroll_months_month_ck", firstOfMonth(t.month)),
    check(
      "payroll_months_minutes_ck",
      sql`typeof(${t.extraPartTimeMinutes}) = 'integer' and typeof(${t.extraFullTimeMinutes}) = 'integer'
  and typeof(${t.changesPartTimeMinutes}) = 'integer' and typeof(${t.changesFullTimeMinutes}) = 'integer'`,
    ),
  ],
);
