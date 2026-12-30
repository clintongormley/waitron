import { readVenueClock, type Transaction } from "@waitron/db";
import { AppError, businessDayAt, foldForUniqueness, isCalendarDate } from "@waitron/shared";
import { notInArray } from "drizzle-orm";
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

function checkDay(table: string, value: unknown): void {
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

function validateWorkRules(tables: Readonly<Record<string, readonly Row[]>>): void {
  const profiles = tables.rule_profiles ?? [];
  for (const { name, name_folded: folded } of profiles)
    if (typeof name !== "string" || folded !== foldForUniqueness(name))
      refuse("rule_profiles.name_folded");
  refuseRepeated("rule_profiles", profiles, ["name_folded"]);

  const versions = tables.rule_profile_versions ?? [];
  for (const { starts_on: startsOn, figures } of versions) {
    checkDay("rule_profile_versions", startsOn);
    checkRules("rule_profile_versions", "figures", figures, parseRuleFigures);
  }
  refuseRepeated("rule_profile_versions", versions, ["profile_id", "starts_on"]);

  const contracts = new Set((tables.employments ?? []).map(({ id }) => id));
  const terms = tables.employment_terms ?? [];
  for (const { employment_id: contract, differences, ...term } of terms) {
    // `afterImport` deletes terms without a contract, so the foreign key would not notice.
    if (!contracts.has(contract)) refuse("employment_terms.employment_id");
    checkDay("employment_terms", term.starts_on);
    if (!Number.isInteger(term.minutes_per_week)) refuse("employment_terms.minutes_per_week");
    checkRules("employment_terms", "differences", differences, parseRuleDifferences);
  }
  refuseRepeated("employment_terms", terms, ["employment_id", "starts_on"]);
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
    { name: "employment_terms", omit: ["created_by_person_id"] },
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
