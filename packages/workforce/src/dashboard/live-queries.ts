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
  lookups: ["persons"],
  queue: day,
  day,
  hours,
  managerHours: [...hours, "shifts", "roster_versions", "absences"],
  ownInbox: [...record, "pay_period_settings"],
  ownDay: [...record, "pay_period_settings", "shifts", "roster_versions"],
} as const;
