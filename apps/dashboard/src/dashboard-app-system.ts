import type { NavGroup } from "./dashboard-app.js";

export const systemNav: NavGroup = {
  id: "configuration",
  headerKey: "nav.group.configuration",
  icon: "section-system",
  items: [
    {
      screen: "box-status",
      labelKey: "nav.box_status",
      order: 10,
      requiresPermission: "system.manage",
    },
    { screen: "backup", labelKey: "nav.backup", order: 20, requiresPermission: "system.manage" },
    { screen: "servers", labelKey: "nav.servers", order: 30, requiresPermission: "node.manage" },
    { screen: "cloud", labelKey: "nav.cloud", order: 40, requiresPermission: "system.manage" },
    { screen: "email", labelKey: "nav.email", order: 50, requiresPermission: "person.manage" },
    {
      screen: "modules",
      labelKey: "nav.modules",
      order: 60,
      requiresPermission: "hardware.manage",
    },
    {
      screen: "activity-log",
      labelKey: "nav.activity_log",
      order: 65,
      requiresPermission: "person.admin",
    },
    {
      screen: "diagnostics",
      labelKey: "nav.diagnostics",
      order: 70,
      requiresPermission: "system.manage",
    },
    {
      screen: "handover-intervals",
      labelKey: "nav.handover_intervals",
      order: 80,
      requiresPermission: "report.view",
    },
  ],
};
