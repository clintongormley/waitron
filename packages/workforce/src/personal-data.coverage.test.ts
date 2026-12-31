// Weaker than its name: it finds a person's table only through declared foreign keys, so a person
// id held without one, or inside a JSON column (`attendance_answers.input`,
// `pay_period_closures.snapshot`, `attendance_questions.evidence_keys`), is not seen. The columns
// of `time_entries`, exported whole as the working-time record, are not checked at all; and it
// proves a column was classified, not that WORKFORCE_PERSONAL_DATA honours the
// classification (personal-data.test.ts's exact-files cases do that).
import { is } from "drizzle-orm";
import { SQLiteTable, getTableConfig } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import * as schema from "./schema/index.js";
import { WORKFORCE_OWN_CLASSIFICATION } from "./classification.js";

type Classification =
  { readonly in: readonly string[]; readonly out: readonly string[] } | "working-time record";

// The publisher and other decision-maker columns also reach the server’s workforce-decisions.json.
const CLASSIFIED: Record<string, Classification> = {
  // The server exports memberships and assignment times with department names in tips.json.
  tip_assignments: { in: [], out: ["entry_id", "changes"] },
  tip_members: { in: [], out: ["department_id", "person_id", "starts_on", "ends_before"] },
  employments: {
    in: ["start_date", "end_date", "created_at"],
    out: ["id", "person_id"],
  },
  employment_terms: {
    in: [
      "starts_on",
      "full_time",
      "minutes_per_week",
      "profile_id",
      "differences",
      "created_by_person_id",
      "created_at",
      "pay_unit",
      "pay_amount",
      "payments_per_year",
      "extra_hour_pay",
      "social_security_rate",
    ],
    out: ["id", "employment_id", "pay_to_check"],
  },
  // Only the copy of whoever recorded a version lists it, in the server’s workforce-decisions.json.
  rule_profile_versions: {
    in: [],
    out: ["id", "profile_id", "starts_on", "figures", "created_by_person_id", "created_at"],
  },
  contract_revisions: { in: [], out: ["person_id", "revision"] },
  // A row of the tables for hours owed that somebody typed or removed for another person is not yet
  // in the own copy of whoever did it.
  before_waitron: {
    in: [
      "count_from",
      "worked_minutes",
      "holiday_days",
      "owed_minutes",
      "owed_by",
      "created_by_person_id",
      "created_at",
    ],
    out: ["id", "employment_id"],
  },
  payroll_additions: {
    in: [
      "month",
      "kind",
      "minutes",
      "days",
      "holiday_year",
      "answers_question",
      "removed_at",
      "removed_by_person_id",
      "created_by_person_id",
      "created_at",
    ],
    out: ["id", "employment_id"],
  },
  // It names only a month, with no hours of its own.
  time_off_choices: {
    in: [],
    out: ["id", "employment_id", "month", "created_by_person_id", "created_at"],
  },
  balance_corrections: {
    in: [
      "side",
      "from_amount",
      "to_amount",
      "holiday_year",
      "take_by",
      "reason",
      "created_by_person_id",
      "created_at",
    ],
    out: ["id", "employment_id"],
  },
  // Sums a closing works out from the clock-ins, contracts and choices already saved.
  payroll_months: {
    in: [],
    out: [
      "employment_id",
      "month",
      "closure_id",
      "extra_part_time_minutes",
      "extra_full_time_minutes",
      "changes_part_time_minutes",
      "changes_full_time_minutes",
      "created_at",
    ],
  },
  absences: {
    in: [
      "absence_kind",
      "starts_on",
      "ends_on",
      "status",
      "note",
      "decline_reason",
      "decided_by_person_id",
      "decided_at",
      "created_at",
    ],
    out: ["id", "person_id"],
  },
  person_limits: {
    in: [
      "kind",
      "weekdays",
      "starts_at",
      "ends_at",
      "from_date",
      "until_date",
      "created_by_person_id",
      "created_at",
    ],
    out: ["id", "person_id"],
  },
  shifts: {
    in: [
      "starts_at",
      "starts_offset_minutes",
      "ends_at",
      "ends_offset_minutes",
      "setup_minutes",
      "setup_note",
      "cleanup_minutes",
      "cleanup_note",
      "roster_version_id",
      "announced_at",
      "created_at",
    ],
    out: ["id", "person_id", "staff_role_id", "department_id", "station_id"],
  },
  roster_versions: {
    in: ["status"],
    out: [
      "id",
      "period_start",
      "period_end",
      "published_at",
      "created_at",
      "published_by_person_id",
    ],
  },
  shift_swaps: {
    in: [
      "requested_by_person_id",
      "to_person_id",
      "status",
      "decline_reason",
      "decided_by_person_id",
      "decided_at",
      "created_at",
    ],
    out: ["id", "from_shift_id", "to_shift_id"],
  },
  attendance_questions: {
    in: ["kind", "missing_kinds", "created_at", "active", "inactive_reason"],
    out: [
      "id",
      "attendance_day_id",
      "person_id",
      "canonical_question_id",
      "shift_key",
      "evidence_keys",
      "open_entry_id",
      "automatic_entry_id",
      "resolved_by_entry_id",
    ],
  },
  attendance_answers: {
    in: ["action", "requested_by_person_id", "authorized_by_person_id", "input", "created_at"],
    out: ["id", "person_id", "question_id", "entry_ids"],
  },
  staff_activity: {
    in: ["business_day", "shift_start_at", "shift_end_at", "first_at", "last_at"],
    out: ["id", "person_id", "shift_key"],
  },
  time_entries: "working-time record",
};

/** Workforce's own tables; staffing's, which its schema also exports, are classified by staffing's test. */
const OWN = new Set(WORKFORCE_OWN_CLASSIFICATION.map(({ table }) => table));
const tables = Object.values(schema as Record<string, unknown>).flatMap((value) =>
  is(value, SQLiteTable) && OWN.has(getTableConfig(value).name) ? [value] : [],
);

/** Whether a foreign key leads from `table` to `persons`, directly or through other tables. */
function reachesPersons(table: SQLiteTable, visited = new Set<SQLiteTable>()): boolean {
  if (visited.has(table)) return false;
  visited.add(table);
  return getTableConfig(table).foreignKeys.some((key) => {
    const target = key.reference().foreignTable;
    return getTableConfig(target).name === "persons" || reachesPersons(target, visited);
  });
}

const personTables = tables.filter((table) => reachesPersons(table)).map(getTableConfig);

describe("workforce personal-data classification", () => {
  it("covers every workforce table that reaches a person by foreign key, and no other", () => {
    expect(personTables.map((config) => config.name).sort()).toEqual(
      Object.keys(CLASSIFIED).sort(),
    );
  });

  it.each(personTables.map((config) => [config.name, config] as const))(
    "classifies every column of %s exactly once",
    (name, config) => {
      expect(Object.keys(CLASSIFIED)).toContain(name);
      const classification = CLASSIFIED[name]!;
      if (classification === "working-time record") return;
      const { in: included, out: excluded } = classification;
      expect(included.filter((column) => excluded.includes(column))).toEqual([]);
      expect(config.columns.map((c) => c.name).sort()).toEqual([...included, ...excluded].sort());
    },
  );
});
