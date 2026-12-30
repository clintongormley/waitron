import type { AccessRule } from "./access-rule.js";
import { contributedScreens } from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";

export const CORE_SCREENS = [
  "login",
  "my-schedule",
  "my-hours",
  "overview",
  "sales",
  "vat-return",
  "handover-intervals",
  "invoices",
  "orders",
  "find",
  "staff",
  "access-roles",
  "products",
  "extras",
  "options",
  "menus",
  "set-menus",
  "courses",
  "units",
  "appearance",
  "translations",
  "venue-settings",
  "approvals",
  "planned-actual",
  "purchases",
  "devices",
  "printers",
  "floor-plan",
  "device-profiles",
  "box-status",
  "diagnostics",
  "backup",
  "servers",
  "cloud",
  "email",
  "demo-printer",
  "payments",
  "check-card-payments",
  "modules",
  "alerts",
  "go-live",
] as const;
type CoreScreen = (typeof CORE_SCREENS)[number];
export const REPORT_SCREENS = new Set([
  ...CORE_SCREENS,
  "zone-repair",
  ...DASHBOARD_MODULES.flatMap((contribution) =>
    contributedScreens(contribution).map(({ screen }) => screen.id),
  ),
]);

/** The `& {}` keeps the `CoreScreen` literal autocomplete while admitting any module id. */
export type ScreenId = CoreScreen | (string & {});

// Landing without a page in the address depends on permissions, independent of sidebar order.
export const DEFAULT_CORE_SCREENS: readonly ScreenId[] = [
  "overview",
  "check-card-payments",
  "vat-return",
  "handover-intervals",
  "invoices",
  "menus",
  "access-roles",
  "email",
  "box-status",
  "servers",
];

/** Core screens with no sidebar entry whose access rule #permittedScreen reads from here. */
export const UNLISTED_SCREENS: (AccessRule & { screen: ScreenId })[] = [
  { screen: "my-schedule" },
  { screen: "demo-printer", requiresPermission: "hardware.manage" },
  { screen: "floor-plan", requiresPermission: "venue.configure" },
];
