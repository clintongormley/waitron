import { describe, expect, it } from "vitest";
import { QUERY_DEPENDENCIES } from "./live-queries.js";

describe("QUERY_DEPENDENCIES", () => {
  it("reads the labour warnings again when a shift, a contract, a rule, a limit, a person or the venue's day changes", () => {
    expect(QUERY_DEPENDENCIES["rota-warnings"]).toEqual([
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
    ]);
    expect(QUERY_DEPENDENCIES.rota).toEqual(
      expect.arrayContaining([...QUERY_DEPENDENCIES["rota-warnings"]]),
    );
    expect(QUERY_DEPENDENCIES.rota).not.toContain("work_time_rules");
  });
  it("refreshes inherited shift lengths when service or kitchen routing changes", () => {
    expect(QUERY_DEPENDENCIES.rota).toEqual(
      expect.arrayContaining([
        "opening_hours",
        "menu_periods",
        "routing_cells",
        "routing_cell_periods",
        "categories",
        "products",
        "floor_zones",
        "sections",
        "section_members",
      ]),
    );
  });
  it("refreshes the rota when contract terms or their profile change", () => {
    expect(QUERY_DEPENDENCIES.rota).toEqual(
      expect.arrayContaining([
        "employments",
        "employment_terms",
        "rule_profiles",
        "rule_profile_versions",
        "taxpayer",
        "settings.workforce",
      ]),
    );
  });
  it("reads the staff roles again when a role, a holder, a person or a place changes", () => {
    expect(QUERY_DEPENDENCIES["staff-roles"]).toEqual([
      "staff_roles",
      "person_staff_roles",
      "persons",
      "departments",
      "kitchen_stations",
    ]);
  });

  it("reads the painters' staff roles again when a role or a holder changes, not a person", () => {
    expect(QUERY_DEPENDENCIES["painter-staff-roles"]).toEqual([
      "staff_roles",
      "person_staff_roles",
    ]);
  });

  it("reads the month again when its paint, a staff role, an area, a season, a special day, a holiday area, the venue or the day's changeover changes", () => {
    expect(QUERY_DEPENDENCIES["staffing-month"]).toEqual([
      "shifts",
      "roster_versions",
      "staffing_days",
      "staffing_blocks",
      "staff_roles",
      "departments",
      "kitchen_stations",
      "taxpayer",
      "settings.business_day",
      "settings.venue",
      "day_cutover_changes",
      "seasons",
      "special_days",
      "special_day_dates",
      "opening_hours",
    ]);
    expect(Object.keys(QUERY_DEPENDENCIES)).toEqual([
      "staff-roles",
      "painter-staff-roles",
      "staffing-year",
      "staffing-month",
      "rota-cost",
      "rota-warnings",
      "rota",
    ]);
  });
});

it("refreshes costs for rota edits, pay, rules, contributions and Calendar changes", () => {
  expect(QUERY_DEPENDENCIES["rota-cost"]).toEqual(
    expect.arrayContaining([
      "shifts",
      "roster_versions",
      "employment_terms",
      "employments",
      "rule_profile_versions",
      "settings.workforce",
      "taxpayer",
      "settings.business_day",
      "day_cutover_changes",
      "settings.venue",
    ]),
  );
});

it("refreshes rota balances after corrections, clock-ins and payroll changes", () => {
  expect(QUERY_DEPENDENCIES.rota).toEqual(
    expect.arrayContaining([
      "balance_corrections",
      "before_waitron",
      "time_entries",
      "payroll_additions",
      "payroll_months",
      "time_off_choices",
      "pay_period_closures",
    ]),
  );
});
