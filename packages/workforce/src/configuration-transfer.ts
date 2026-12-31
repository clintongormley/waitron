import { readVenueClock, type Transaction } from "@waitron/db";
import { AppError, businessDayAt, foldForUniqueness, isCalendarDate } from "@waitron/shared";
import { notInArray } from "drizzle-orm";
import { refuseOverlaps, type ContractDates } from "./contract-overlaps.js";
import { parsePay } from "./contract-pay.js";
import "./errors.js";
import { parseLimit } from "./person-limits.js";
import { employments } from "./schema/employments.js";
import { beforeWaitron } from "./schema/hours-owed.js";
import { tipMembers, tipRules } from "./schema/tip-sharing.js";
import { employmentTerms } from "./schema/work-rules.js";
import { parseRuleDifferences, parseRuleFigures } from "./work-rules.js";

type Row = Readonly<Record<string, unknown>>;

function refuse(field: string): never {
  throw new AppError("setup.request_invalid", { field });
}

/** A file carries a JSON column as its stored text. */
function checkRules(
  table: string,
  column: string,
  value: unknown,
  parse: (value: unknown) => unknown,
) {
  try {
    if (typeof value !== "string") refuse(`${table}.${column}`);
    parse(JSON.parse(value));
  } catch (error) {
    if (error instanceof SyntaxError) refuse(`${table}.${column}`);
    if (error instanceof AppError && error.code === "work_rules.invalid")
      refuse(`${table}.${error.params.field}`);
    if (error instanceof AppError && error.code === "person_limit.invalid")
      refuse(
        `${table}.${error.params.field.replace(/[A-Z]/g, (at: string) => `_${at.toLowerCase()}`)}`,
      );
    throw error;
  }
}

function checkDay(table: string, value: unknown, column = "starts_on"): asserts value is string {
  if (typeof value !== "string" || !isCalendarDate(value)) refuse(`${table}.${column}`);
}

/** Refuses two rows alike in every one of `columns`, naming the last. */
function refuseRepeated(table: string, rows: readonly Row[], columns: readonly string[]): void {
  const seen = new Set<string>();
  for (const row of rows) {
    const key = JSON.stringify(columns.map((column) => row[column]));
    if (seen.has(key)) refuse(`${table}.${columns.at(-1)}`);
    seen.add(key);
  }
}

function isWholeNumber(value: unknown, from: number, to: number): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= from && value <= to;
}

function checkPay(term: Row): void {
  const pay = {
    unit: term.pay_unit,
    amountCents: term.pay_amount,
    paymentsPerYear: term.payments_per_year,
    extraHourCents: term.extra_hour_pay,
    socialSecurityBasisPoints: term.social_security_rate,
  };
  if (Object.values(pay).some((value) => value !== null)) {
    try {
      parsePay(pay);
    } catch (error) {
      if (error instanceof AppError && error.code === "contract.invalid")
        refuse("employment_terms.pay");
      throw error;
    }
  }
  if (
    term.pay_to_check !== 0 &&
    !(term.pay_to_check === 1 && (pay.unit === "month" || pay.unit === "year"))
  )
    refuse("employment_terms.pay_to_check");
}

function validateWorkRules(tables: Readonly<Record<string, readonly Row[]>>): void {
  const profiles = tables.rule_profiles ?? [];
  for (const { name, name_folded: folded, revision } of profiles) {
    if (typeof name !== "string" || name === "" || name !== name.trim())
      refuse("rule_profiles.name");
    if (folded !== foldForUniqueness(name)) refuse("rule_profiles.name_folded");
    if (!isWholeNumber(revision, 1, Infinity)) refuse("rule_profiles.revision");
  }
  refuseRepeated("rule_profiles", profiles, ["name_folded"]);
  const profileIds = new Set(profiles.map(({ id }) => id));

  const versions = tables.rule_profile_versions ?? [];
  for (const { profile_id: profile, starts_on: startsOn, figures } of versions) {
    if (!profileIds.has(profile)) refuse("rule_profile_versions.profile_id");
    checkDay("rule_profile_versions", startsOn);
    checkRules("rule_profile_versions", "figures", figures, parseRuleFigures);
  }
  refuseRepeated("rule_profile_versions", versions, ["profile_id", "starts_on"]);
  if (new Set(versions.map((version) => version.profile_id)).size < profileIds.size)
    refuse("rule_profile_versions.profile_id");

  const contractStarts = new Map<unknown, string>();
  const byPerson = new Map<unknown, ContractDates[]>();
  for (const { id, person_id, start_date, end_date } of tables.employments ?? []) {
    if (typeof start_date !== "string" || !isCalendarDate(start_date))
      refuse("employments.start_date");
    if (
      end_date !== null &&
      (typeof end_date !== "string" || !isCalendarDate(end_date) || end_date < start_date)
    )
      refuse("employments.end_date");
    contractStarts.set(id, start_date);
    const contracts = byPerson.get(person_id) ?? [];
    contracts.push({ id: null, startDate: start_date, endDate: end_date });
    byPerson.set(person_id, contracts);
  }
  for (const contracts of byPerson.values()) refuseOverlaps([], contracts);
  const firstTerms = new Map<unknown, string>();
  const terms = tables.employment_terms ?? [];
  for (const { employment_id: contract, starts_on: startsOn, ...term } of terms) {
    // `afterImport` deletes terms, and Before Waitron rows, without a contract, so the foreign key
    // would not notice.
    if (!contractStarts.has(contract)) refuse("employment_terms.employment_id");
    checkDay("employment_terms", startsOn);
    if (term.full_time !== 0 && term.full_time !== 1) refuse("employment_terms.full_time");
    if (!isWholeNumber(term.minutes_per_week, 0, 10080))
      refuse("employment_terms.minutes_per_week");
    if (term.profile_id !== null && !profileIds.has(term.profile_id))
      refuse("employment_terms.profile_id");
    checkRules("employment_terms", "differences", term.differences, parseRuleDifferences);
    checkPay(term);
    const first = firstTerms.get(contract);
    if (first === undefined || startsOn < first) firstTerms.set(contract, startsOn);
  }
  refuseRepeated("employment_terms", terms, ["employment_id", "starts_on"]);
  for (const [contract, start] of contractStarts)
    if (firstTerms.get(contract) !== start) refuse("employment_terms.starts_on");

  for (const before of tables.before_waitron ?? []) {
    if (!contractStarts.has(before.employment_id)) refuse("before_waitron.employment_id");
    for (const column of ["worked_minutes", "holiday_days", "owed_minutes"])
      if (before[column] !== null && !isWholeNumber(before[column], 0, Infinity))
        refuse(`before_waitron.${column}`);
    for (const column of ["count_from", "owed_by"])
      if (before[column] !== null) checkDay("before_waitron", before[column], column);
    if (Number(before.owed_minutes) > 0 !== (before.owed_by !== null))
      refuse("before_waitron.owed_by");
  }
}

function validateLimits(rows: readonly Row[]): void {
  for (const { weekdays: stored, ...row } of rows)
    checkRules("person_limits", "weekdays", stored, (weekdays) => {
      const limit = parseLimit(
        {
          kind: row.kind,
          weekdays,
          startsAt: row.starts_at,
          endsAt: row.ends_at,
          fromDate: row.from_date,
          untilDate: row.until_date,
        },
        null,
      );
      if (JSON.stringify(limit.weekdays) !== stored) refuse("person_limits.weekdays");
    });
}

export const WORKFORCE_CONFIGURATION_TRANSFER = {
  kind: "tables",
  tables: [
    {
      name: "tip_rules",
      onlyWhere:
        "(department_id, starts_on) in (select department_id, max(starts_on) from tip_rules group by department_id)",
    },
    { name: "tip_members", onlyWhere: "ends_before is null" },
    { name: "employments" },
    { name: "rule_profiles" },
    { name: "rule_profile_versions", omit: ["created_by_person_id"] },
    {
      name: "employment_terms",
      omit: ["created_by_person_id"],
      restricted: {
        permission: "staff_pay.manage",
        values: {
          pay_unit: null,
          pay_amount: null,
          payments_per_year: null,
          extra_hour_pay: null,
          social_security_rate: null,
          pay_to_check: 0,
        },
      },
    },
    { name: "before_waitron", omit: ["created_by_person_id"] },
    { name: "person_limits", omit: ["created_by_person_id"] },
    { name: "pay_period_settings" },
    { name: "shift_templates" },
  ],
  validate(tables: Readonly<Record<string, readonly Row[]>>) {
    validateWorkRules(tables);
    validateLimits(tables.person_limits ?? []);
  },
  async afterImport(tx: Transaction, now: Date) {
    // The import leaves out the exporting person's own contracts.
    const contracts = tx.select({ id: employments.id }).from(employments);
    for (const table of [employmentTerms, beforeWaitron])
      await tx.delete(table).where(notInArray(table.employmentId, contracts));
    const from = businessDayAt(await readVenueClock(tx), now);
    await tx.update(tipRules).set({ from });
    await tx.update(tipMembers).set({ from });
  },
} as const;
