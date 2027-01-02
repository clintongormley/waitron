import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { QUERY_DEPENDENCIES as dashboard } from "../apps/dashboard/src/api/live-queries.js";
import { QUERY_DEPENDENCIES as service } from "../packages/venue-service/src/dashboard/live-queries.js";
import { QUERY_DEPENDENCIES as bookings } from "../packages/bookings/src/dashboard/live-queries.js";
import { TILL_LIVE_TYPES as till } from "../apps/till/src/api/live-connection.js";

const todayReaders = [
  "dashboard:getZoneDeleteImpact",
  "dashboard:getDepartmentDeleteImpact",
  "dashboard:getSalesOverview",
  "dashboard:getOverdueOrders",
  "venue-service:zone-delete-impact",
  "venue-service:department-delete-impact",
  "venue-service:station-delete-impact",
  "bookings:tables",
  "bookings:bookingsByTable",
  "till:station",
  "till:pass",
  "till:floor",
];
const baseOnlyReaders = [
  "venue-service:collection", // Collection settings list counter zones.
  "venue-service:table-codes", // The page lists each zone's ordering choice.
  "venue-service:menu-period-usage", // The deletion preview names saved zones.
  "dashboard:listOrdersPage", // Order rows show saved table and zone names.
  "dashboard:getOrder", // Order detail resolves table names.
  "dashboard:getProfileScopeChoices", // Profiles offer department zones.
  "dashboard:listProfileKitchenScreens", // Kitchen screen scopes name zones.
  "dashboard:listDevices", // Device access follows its zone scope.
  "dashboard:listZones", // The room list reads zone settings.
  "dashboard:getFloorPlan", // Saved plans name their live tables.
  "venue-service:floor-plan-sets", // Sets list their zone layouts.
  "venue-service:period-floor-plans", // Period choices include zone layouts.
  "venue-service:pass-coverage", // Pass coverage follows zones.
  "venue-service:routing", // Routing shows zones and station assignments.
  "venue-service:last-order-choices", // The station choices follow the department's zones.
  "venue-service:opening-hours-month", // The month includes zone opening times.
  "venue-service:opening-hours", // The editor includes zone settings.
  "venue-service:operations", // Operations shows each department and zone.
  "till:billDraft", // Bills resolve table names and room state.
  "till:menu", // Available offers depend on the zone.
  "till:transfers", // Transfers show destination table names.
  "till:allergy", // Allergy context includes party tables.
  "bookings:bookings", // Booking rows name their tables.
  "bookings:requests", // Waiting requests name the tables held for guests.
];
it("retains every base table and zone dependency", () => {
  const actual = Object.entries({ dashboard, "venue-service": service, bookings, till }).flatMap(
    ([group, queries]) =>
      Object.entries(queries)
        .filter(([, types]) =>
          types.some((type) => type === "dining_tables" || type === "floor_zones"),
        )
        .map(([name]) => `${group}:${name}`),
  );
  expect(actual.sort()).toEqual([...todayReaders, ...baseOnlyReaders].sort());
});

it("routes quiet events to exactly the retained readers across all modules", async () => {
  const root = join(import.meta.dirname, "..");
  const groups: Record<string, Record<string, readonly string[]>> = { dashboard, till };
  for (const name of readdirSync(join(root, "packages"))) {
    const file = join(root, "packages", name, "src/dashboard/live-queries.ts");
    if (existsSync(file))
      groups[name] = (await import(pathToFileURL(file).href)).QUERY_DEPENDENCIES;
  }
  for (const [type, expected] of [
    ["dining_tables.today", todayReaders],
    [
      "floor_zones.today",
      [
        "dashboard:getZoneDeleteImpact",
        "dashboard:getDepartmentDeleteImpact",
        "venue-service:zone-delete-impact",
        "venue-service:department-delete-impact",
        "bookings:bookingsByTable",
        "till:floor",
      ],
    ],
    ["devices.seen", ["dashboard:listDevices"]],
  ] as const) {
    const actual = Object.entries(groups).flatMap(([group, queries]) =>
      Object.entries(queries)
        .filter(([, types]) => types.includes(type))
        .map(([name]) => `${group}:${name}`),
    );
    expect(actual.sort(), type).toEqual([...expected].sort());
  }
});
