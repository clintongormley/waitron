import { expect, it } from "vitest";
import { CALENDAR_MONTH_PLAN_READS, QUERY_DEPENDENCIES } from "./live-queries.js";

it("declares no health query: Prep stations reads no live kitchen numbers", () => {
  expect(Object.keys(QUERY_DEPENDENCIES)).not.toContain("health");
});

it("refreshes the routing grid and the operations screen on a routing cell change", () => {
  expect(QUERY_DEPENDENCIES.routing).toEqual([
    "routing_cells",
    "kitchen_stations",
    "categories",

    "products",
    "floor_zones",
    "printers",
    "devices",
    "device_profiles",
    "settings.business_day",
    "settings.venue",
    "day_cutover_changes",
    "routing_cell_periods",
    "menu_periods",
    "departments",
    "sections",
    "section_members",
    "menus",
    "seasons",
    "opening_hours",
    "special_days",
    "special_day_dates",
  ]);
  expect(QUERY_DEPENDENCIES.operations).toEqual([
    "settings.collection",
    "taxpayer",
    "settings.business_day",
    "settings.venue",
    "day_cutover_changes",
    "departments",
    "floor_zones",
    "menu_periods",
    "routing_cells",
    "menus",
    "categories",
    "kitchen_stations",
    "products",

    "sections",
    "section_members",
    "menu_items",
    "seasons",
    "opening_hours",
    "special_days",
    "special_day_dates",
  ]);
});

it("refreshes Opening hours from its periods, ranges, dates, menu names and the routing that names a period", () => {
  expect(QUERY_DEPENDENCIES["menu-period-usage"]).toContain("floor_zones");
  expect(QUERY_DEPENDENCIES["menu-period-usage"]).toContain("settings.collection");
  expect(QUERY_DEPENDENCIES["opening-hours"]).toEqual([
    "settings.collection",
    "menu_periods",
    "departments",
    "menus",
    "menu_releases",
    "settings.business_day",
    "settings.venue",
    "day_cutover_changes",
    "floor_zones",
    "routing_cell_periods",
    "kitchen_stations",
    "seasons",
    "opening_hours",
    "special_days",
    "special_day_dates",
  ]);
});

it.each(["zone-delete-impact", "department-delete-impact"] as const)(
  "%s names every floor, live-work, configuration and display source including booking changes",
  (interest) => {
    expect(QUERY_DEPENDENCIES[interest]).toEqual([
      "settings.collection",
      "floor_zones",
      "floor_zones.today",
      "bookings",
      "dining_tables",
      "dining_tables.today",
      "floor_plans",
      "floor_plan_tables",
      "floor_reset_tables",
      "table_merges",
      "parties",
      "party_tables",
      "working_orders",
      "working_order_lines",
      "ticket_items",
      "departments",
      "device_profiles",
      "devices",
      "routing_cells",
      "routing_cell_periods",
      "menu_periods",
      "opening_hours",
      "department_transfer_destinations",
      "department_transfer_requests",
      "floor_plan_sets",
      ...(interest === "department-delete-impact" ? ["staff_roles"] : []),
    ]);
  },
);

it.each(["opening-hours", "operations", "routing", "named-days"] as const)(
  "refreshes %s when a season or a season week changes",
  (interest) => {
    expect(QUERY_DEPENDENCIES[interest]).toEqual(
      expect.arrayContaining(["seasons", "opening_hours"]),
    );
  },
);

it.each(["opening-hours", "operations", "routing", "named-days"] as const)(
  "refreshes %s when a special day or one of its dates changes",
  (interest) => {
    expect(QUERY_DEPENDENCIES[interest]).toEqual(
      expect.arrayContaining(["special_days", "special_day_dates"]),
    );
  },
);

it("refreshes the table codes page when a device, its profile or its zones change", () => {
  expect(QUERY_DEPENDENCIES["table-codes"]).toEqual(
    expect.arrayContaining(["devices", "device_profiles", "device_approved_profiles"]),
  );
});

it("refreshes a station's delete impact when a table or group is named for today", () => {
  expect(QUERY_DEPENDENCIES["station-delete-impact"]).toEqual(
    expect.arrayContaining(["dining_tables", "dining_tables.today", "table_merges"]),
  );
});

it("refreshes a station's delete warning when a period's Last orders change", () => {
  expect(QUERY_DEPENDENCIES["station-delete-impact"]).toContain("menu_periods");
});

it("reads the Opening hours month again on a change to anything its plan reads", () => {
  const watched: readonly string[] = QUERY_DEPENDENCIES["opening-hours-month"];
  expect(CALENDAR_MONTH_PLAN_READS.filter((table) => !watched.includes(table))).toEqual([]);
});

it("reads a period's floor plan choices again on a set, zone or table change, not on a save that only moves or rearranges tables", () => {
  expect(QUERY_DEPENDENCIES["period-floor-plans"]).toEqual([
    "departments",
    "floor_zones",
    "floor_plan_tables",
    "floor_plan_sets",
  ]);
});

it("refreshes table types when their figures, department or table counts change", () => {
  expect(QUERY_DEPENDENCIES["table-types"]).toEqual([
    "table_types",
    "departments",
    "floor_plan_tables",
  ]);
});

it("refreshes the affected staff roles when their assignments change", () => {
  expect(QUERY_DEPENDENCIES["station-delete-impact"]).toContain("staff_roles");
});
