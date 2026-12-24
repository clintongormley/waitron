const SETUP_WORDING = "checks localized setup wording against literal translations";

export const SETUP_KEEPS = {
  "apps/setup/src/mode-pill.test.ts": { reason: SETUP_WORDING, findings: 2 },
  "apps/setup/src/screens/admin-screen.test.ts": { reason: SETUP_WORDING, findings: 6 },
  "apps/setup/src/screens/cert-screen.test.ts": { reason: SETUP_WORDING, findings: 2 },
  "apps/setup/src/screens/cloud-restore-screen.test.ts": { reason: SETUP_WORDING, findings: 2 },
  "apps/setup/src/screens/configuration-preview-screen.test.ts": {
    reason: SETUP_WORDING,
    findings: 5,
  },
  "apps/setup/src/screens/connection-screen.test.ts": { reason: SETUP_WORDING, findings: 4 },
  "apps/setup/src/screens/done-screen.test.ts": { reason: SETUP_WORDING, findings: 8 },
  "apps/setup/src/screens/email-screen.test.ts": { reason: SETUP_WORDING, findings: 3 },
  "apps/setup/src/screens/live-source-screen.test.ts": { reason: SETUP_WORDING, findings: 6 },
  "apps/setup/src/screens/old-box-question.test.ts": { reason: SETUP_WORDING, findings: 7 },
  "apps/setup/src/screens/provisioning-screen.test.ts": { reason: SETUP_WORDING, findings: 4 },
  "apps/setup/src/screens/reset-screen.test.ts": { reason: SETUP_WORDING, findings: 2 },
  "apps/setup/src/screens/restore-bucket-screen.test.ts": { reason: SETUP_WORDING, findings: 3 },
  "apps/setup/src/screens/restore-preview.test.ts": { reason: SETUP_WORDING, findings: 2 },
  "apps/setup/src/screens/restore-screen.test.ts": { reason: SETUP_WORDING, findings: 7 },
  "apps/setup/src/screens/review-screen.test.ts": { reason: SETUP_WORDING, findings: 13 },
  "apps/setup/src/screens/role-screen.test.ts": { reason: SETUP_WORDING, findings: 2 },
  "apps/setup/src/screens/venue-screen.address-lookup.test.ts": {
    reason: "checks local street prefixes that must not trigger a lookup and the Spanish refusal",
    findings: 3,
  },
  "apps/setup/src/screens/venue-screen.test.ts": {
    reason: "checks translated setup labels and official province names",
    findings: 34,
  },
  "apps/setup/src/server-fields.test.ts": { reason: SETUP_WORDING, findings: 3 },
  "apps/setup/src/setup-app-first-fiscal.a11y.test.ts": { reason: SETUP_WORDING, findings: 1 },
  "apps/setup/src/setup-app-first-fiscal.test.ts": { reason: SETUP_WORDING, findings: 2 },
  "apps/setup/src/setup-app-resolution.test.ts": { reason: SETUP_WORDING, findings: 40 },
  "apps/setup/src/setup-app.test.ts": {
    reason:
      "checks translated refusals, plural forms, the Spanish language name and restore countdowns",
    findings: 8,
  },
  "apps/setup/src/setup-app.theme.test.ts": { reason: SETUP_WORDING, findings: 1 },
};
