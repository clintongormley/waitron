import { readVenueClock, type Transaction } from "@waitron/db";
import { AppError, businessDayAt, foldForUniqueness, isCalendarDate } from "@waitron/shared";
import { notInArray } from "drizzle-orm";
import { refuseOverlaps, type ContractDates } from "./contract-overlaps.js";
import "./errors.js";
import { employments } from "./schema/employments.js";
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
    throw error;
  }
}

function checkDay(table: string, value: unknown): asserts value is string {
  if (typeof value !== "string" || !isCalendarDate(value)) refuse(`${table}.starts_on`);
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
    // `afterImport` deletes terms without a contract, so the foreign key would not notice.
    if (!contractStarts.has(contract)) refuse("employment_terms.employment_id");
    checkDay("employment_terms", startsOn);
    if (term.full_time !== 0 && term.full_time !== 1) refuse("employment_terms.full_time");
    if (!isWholeNumber(term.minutes_per_week, 0, 10080))
      refuse("employment_terms.minutes_per_week");
    if (term.profile_id !== null && !profileIds.has(term.profile_id))
      refuse("employment_terms.profile_id");
    checkRules("employment_terms", "differences", term.differences, parseRuleDifferences);
    const first = firstTerms.get(contract);
    if (first === undefined || startsOn < first) firstTerms.set(contract, startsOn);
  }
  refuseRepeated("employment_terms", terms, ["employment_id", "starts_on"]);
  for (const [contract, start] of contractStarts)
    if (firstTerms.get(contract) !== start) refuse("employment_terms.starts_on");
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
      omit: [
        "created_by_person_id",
        "pay_unit",
        "pay_amount",
        "payments_per_year",
        "extra_hour_pay",
        "social_security_rate",
        "pay_to_check",
      ],
    },
    { name: "availability" },
    { name: "pay_period_settings" },
    { name: "shift_templates" },
  ],
  validate: validateWorkRules,
  async afterImport(tx: Transaction, now: Date) {
    // The import leaves out the exporting person's own contracts.
    await tx
      .delete(employmentTerms)
      .where(
        notInArray(
          employmentTerms.employmentId,
          tx.select({ id: employments.id }).from(employments),
        ),
      );
    const from = businessDayAt(await readVenueClock(tx), now);
    await tx.update(tipRules).set({ from });
    await tx.update(tipMembers).set({ from });
  },
} as const;
