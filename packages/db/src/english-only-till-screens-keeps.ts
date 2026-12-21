const wording = "checks translated till screen wording";

export const TILL_SCREEN_KEEPS = {
  "apps/till/src/screens/service-periods.a11y.test.ts": { reason: wording, findings: 3 },
  "apps/till/src/screens/till-enrol-screen.test.ts": {
    reason: "the theme chooser's Spanish label",
    findings: 1,
  },
  "apps/till/src/screens/till-find-bill-screen.test.ts": {
    reason: "Spanish and Galician find-a-bill wording",
    findings: 33,
  },
  "apps/till/src/screens/till-floor-screen.a11y.test.ts": { reason: wording, findings: 3 },
  "apps/till/src/screens/till-floor-screen.layout.test.ts": { reason: wording, findings: 2 },
  "apps/till/src/screens/till-floor-screen.needs-moving.test.ts": { reason: wording, findings: 11 },
  "apps/till/src/screens/till-floor-screen.parties.test.ts": { reason: wording, findings: 8 },
  "apps/till/src/screens/till-floor-screen.rename.test.ts": { reason: wording, findings: 2 },
  "apps/till/src/screens/till-floor-screen.test.ts": {
    reason: "Spanish, Catalan, Valencian and Galician floor messages",
    findings: 6,
  },
  "apps/till/src/screens/till-floor-screen.today.test.ts": { reason: wording, findings: 5 },
  "apps/till/src/screens/till-lock-screen.test.ts": { reason: wording, findings: 7 },
  "apps/till/src/screens/till-pass-screen.fire.test.ts": { reason: wording, findings: 1 },
  "apps/till/src/screens/till-pass-screen.levers.test.ts": { reason: wording, findings: 6 },
  "apps/till/src/screens/till-pass-screen.test.ts": {
    reason: "Spanish pass messages and wrapping of demo station names",
    findings: 8,
  },
  "apps/till/src/screens/till-refund-acknowledgment.test.ts": {
    reason: "Spanish and Galician refund messages",
    findings: 4,
  },
  "apps/till/src/screens/till-schedule-screen.test.ts": { reason: wording, findings: 3 },
  "apps/till/src/screens/till-station-screen.test.ts": { reason: wording, findings: 7 },
  "apps/till/src/screens/till-table-order-screen.others.test.ts": { reason: wording, findings: 1 },
  "apps/till/src/screens/till-table-order-screen.parties.test.ts": { reason: wording, findings: 2 },
  "apps/till/src/screens/till-table-order-screen.sent-actions.a11y.test.ts": {
    reason: wording,
    findings: 1,
  },
  "apps/till/src/screens/till-ticket-view.a11y.test.ts": {
    reason: "Spanish invoice labels, receipt examples and delivery wording",
    findings: 11,
  },
  "apps/till/src/screens/till-ticket-view.test.ts": {
    reason: "Spanish invoice labels, receipt examples and delivery wording",
    findings: 65,
  },
  "apps/till/src/state/floor-today.test.ts": { reason: wording, findings: 2 },
  "apps/till/src/till-app-split-table.reads.test.ts": { reason: wording, findings: 4 },
  "apps/till/src/till-app-table-service.test.ts": {
    reason: "Spanish order messages and fiscal QR query fields",
    findings: 15,
  },
};
