import { CALENDAR_MONTH_PLAN_READS } from "@waitron/venue-service/dashboard/live-queries";

export const QUERY_DEPENDENCIES = {
  "staff-roles": [
    "staff_roles",
    "person_staff_roles",
    "persons",
    "departments",
    "kitchen_stations",
  ],
  /** The painters show no holder names, so a person's change does not concern them. */
  "painter-staff-roles": ["staff_roles", "person_staff_roles"],
  "staffing-month": [
    "shifts",
    "roster_versions",
    "staffing_days",
    "staffing_blocks",
    "staff_roles",
    "departments",
    "kitchen_stations",
    ...CALENDAR_MONTH_PLAN_READS,
  ],
  "rota-warnings": ["shifts", "roster_versions", "work_time_rules"],
  rota: [
    "work_time_rules",
    "shift_swaps",
    "shifts",
    "roster_versions",
    "staffing_days",
    "staffing_blocks",
    "staff_roles",
    "person_staff_roles",
    "persons",
    "employments",
    "employment_terms",
    "rule_profiles",
    "rule_profile_versions",
    "settings.workforce",
    "absences",
    "departments",
    "kitchen_stations",
    ...CALENDAR_MONTH_PLAN_READS,
  ],
} as const;
