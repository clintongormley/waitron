const record = [
  "time_entries",
  "pay_period_closures",
  "attendance_questions",
  "attendance_answers",
  "persons",
  "settings.business_day",
  "settings.venue",
  "day_cutover_changes",
] as const;

const day = [...record, "shifts", "roster_versions"] as const;
const hours = [...record, "pay_period_settings", "settings.workforce", "taxpayer"] as const;

export const QUERY_DEPENDENCIES = {
  contracts: [
    "persons",
    "employments",
    "employment_terms",
    "contract_revisions",
    "settings.workforce",
    "person_limits",
    "rule_profiles",
    "rule_profile_versions",
    "taxpayer",
    "settings.business_day",
    "settings.venue",
    "day_cutover_changes",
  ],
  "rule-profiles": [
    "rule_profiles",
    "rule_profile_versions",
    "employment_terms",
    "employments",
    "person_limits",
    "settings.workforce",
    "taxpayer",
    "settings.business_day",
    "settings.venue",
    "day_cutover_changes",
  ],
  lookups: ["persons"],
  queue: day,
  day,
  hours,
  managerHours: [...hours, "shifts", "roster_versions", "absences"],
  ownInbox: [...record, "pay_period_settings"],
  ownDay: [...record, "pay_period_settings", "shifts", "roster_versions"],
} as const;
