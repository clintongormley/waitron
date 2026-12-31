import { HOURS_BALANCE_READS } from "@waitron/workforce/dashboard/live-queries";
import {
  CALENDAR_MONTH_PLAN_READS,
  QUERY_DEPENDENCIES as venueReads,
} from "@waitron/venue-service/dashboard/live-queries";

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
  "rota-cost": [
    "shifts",
    "roster_versions",
    "employments",
    "employment_terms",
    "rule_profiles",
    "rule_profile_versions",
    "settings.workforce",
    "departments",
    "kitchen_stations",
    ...CALENDAR_MONTH_PLAN_READS,
  ],
  "rota-warnings": [
    "shifts",
    "roster_versions",
    "persons",
    "employments",
    "employment_terms",
    "rule_profiles",
    "rule_profile_versions",
    "person_limits",
    "taxpayer",
    "settings.workforce",
    "settings.business_day",
    "settings.venue",
    "day_cutover_changes",
  ],
  rota: [
    ...HOURS_BALANCE_READS,
    "shift_swaps",
    "staffing_days",
    "staffing_blocks",
    "staff_roles",
    "person_staff_roles",
    "person_limits",
    ...venueReads["last-order-choices"],
  ],
} as const;
