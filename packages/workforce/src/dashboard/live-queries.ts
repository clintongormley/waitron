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

export const QUERY_DEPENDENCIES = {
  lookups: ["persons"],
  queue: [...record, "shifts", "roster_versions"],
  day: [...record, "shifts", "roster_versions"],
  hours: [...record, "pay_period_settings", "settings.workforce", "taxpayer"],
  ownInbox: [...record, "pay_period_settings"],
  ownDay: [...record, "pay_period_settings", "shifts", "roster_versions"],
} as const;
