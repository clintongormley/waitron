export const DASHBOARD_WORDING = "checks localized dashboard wording against literal translations";

export const DASHBOARD_KEEPS = {
  "apps/dashboard/src/screens/backup-screen.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 12,
  },
  "apps/dashboard/src/screens/dashboard-sales-screen.categories.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 23,
  },
  "apps/dashboard/src/screens/floor-plan-add-joined-table.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 4,
  },
  "apps/dashboard/src/screens/floor-plan-editor.refusals.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 1,
  },
  "apps/dashboard/src/screens/floor-plan-editor.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 12,
  },
  "apps/dashboard/src/screens/floor-plan-table-panel.test.ts": {
    reason: "checks Spanish labels and a short name with decomposed accents",
    findings: 3,
  },
  "apps/dashboard/src/screens/floor-plan-tables-panel.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 3,
  },
  "apps/dashboard/src/screens/menus-screen.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 17,
  },
  "apps/dashboard/src/screens/printers-screen.assignments.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 8,
  },
  "apps/dashboard/src/screens/printers-screen.bluetooth.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 11,
  },
  "apps/dashboard/src/screens/printers-screen.calibration.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 4,
  },
  "apps/dashboard/src/screens/printers-screen.details.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 7,
  },
  "apps/dashboard/src/screens/printers-screen.office.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 14,
  },
  "apps/dashboard/src/screens/printers-screen.queue.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 20,
  },
  "apps/dashboard/src/screens/printers-screen.tables.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 7,
  },
  "apps/dashboard/src/screens/printers-screen.test.ts": { reason: DASHBOARD_WORDING, findings: 5 },
  "apps/dashboard/src/screens/staff-screen.test.ts": {
    reason: "checks translated dashboard wording and a language's own name",
    findings: 18,
  },
};
