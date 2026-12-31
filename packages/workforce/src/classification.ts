import { appendOnly, classify, type ClassifiedTable } from "@waitron/sync-enrolment";
import type { ChangeSource } from "@waitron/shared";

const LEDGER = "what happened, keyed by the writing node";
const STATE = "manager configuration / live service; copied to a standby, never drained back";

export const WORKFORCE_OWN_CLASSIFICATION: readonly ClassifiedTable[] = [
  appendOnly("time_entries", "ledger", LEDGER),
  appendOnly("pay_period_closures", "ledger", LEDGER),
  appendOnly("attendance_answers", "ledger", "recorded attendance answers"),
  classify("pay_period_settings", "state", STATE),
  classify("employments", "state", STATE),
  classify("rule_profiles", "state", STATE),
  classify("rule_profile_versions", "state", STATE),
  classify("employment_terms", "state", STATE),
  classify("contract_revisions", "state", STATE),
  classify("before_waitron", "state", STATE),
  classify("payroll_additions", "state", STATE),
  classify("time_off_choices", "state", STATE),
  classify("balance_corrections", "state", STATE),
  classify("payroll_months", "state", STATE),
  classify("shifts", "state", STATE),
  classify("shift_templates", "state", STATE),
  classify("shift_swaps", "state", STATE),
  classify("absences", "state", STATE),
  classify("person_limits", "state", STATE),
  classify("tip_rules", "state", STATE),
  classify("tip_members", "state", STATE),
  classify("tip_assignments", "state", STATE),
  classify("tip_openings", "state", STATE),
  classify("roster_versions", "state", STATE),
  ...["attendance_days", "staff_activity", "attendance_questions"].map((name) =>
    classify(
      name,
      "state",
      "attendance processing, questions and delivery state; copied with the venue",
    ),
  ),
];

/** Every table in workforce's set: workforce's own and staffing's, which lives in it. */
export const WORKFORCE_CLASSIFICATION: readonly ClassifiedTable[] = [
  ...WORKFORCE_OWN_CLASSIFICATION,
  classify("staffing_days", "state", "an area's painted staffing day"),
  classify("staffing_blocks", "state", "one painted staffing need"),
];

export const WORKFORCE_CHANGE_SOURCES: readonly ChangeSource[] = WORKFORCE_OWN_CLASSIFICATION.map(
  ({ table }) => ({ table, type: table }),
);
