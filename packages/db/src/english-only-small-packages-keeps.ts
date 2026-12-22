import { VERIFACTU_NAMES } from "./english-only-server-fixtures.js";

export const PACKAGE_FIXTURE_KEEPS = {
  "packages/adjustments/src/dashboard/reasons-screen.test.ts": {
    reason: "accent-insensitive search and translated reason validation",
    findings: 5,
  },
  "packages/bookings/src/dashboard/bookings-screen.test.ts": {
    reason: "Spanish booking refusals and locale-dependent table ordering",
    findings: 7,
  },
  "packages/bookings/src/dashboard/index.test.ts": {
    reason: "Spanish and Catalan navigation labels and the Spanish table booking message",
    findings: 1,
  },
  "packages/dashboard-kit/src/codes.test.ts": {
    reason: "Spanish registered messages and translated fallbacks in Spanish, Catalan and Galician",
    findings: 5,
  },
  "packages/handover/src/envelope.test.ts": {
    reason: "exact UTF-8 bytes for envelope signing and hashing",
    findings: 3,
  },
  "packages/provisioning/README.md": {
    reason: "names the fiscal software identifier, product constant and error codes",
    findings: 5,
  },
  "packages/provisioning/src/backup-archive.test.ts": {
    reason: "two-byte characters at the archive name limit",
    findings: 3,
  },
  "packages/provisioning/src/configuration-transfer.content-languages.test.ts": {
    reason: "accented province spelling for Galician content",
    findings: 2,
  },
  "packages/provisioning/src/fingerprint-refusal.test.ts": {
    reason: "uses the record builder and fingerprint field from Veri*Factu",
    findings: 6,
  },
  "packages/provisioning/src/first-setup-empty-database.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 1,
  },
  "packages/provisioning/src/first-setup-runtime.test.ts": {
    reason: "uses the software and installation fields from Veri*Factu",
    findings: 12,
  },
  "packages/provisioning/src/fiscal-readiness-runner.test.ts": {
    reason: "checks invoice and timestamp fields on the Veri*Factu wire",
    findings: 16,
  },
  "packages/provisioning/src/module-preparation-state.test.ts": {
    reason: "two-byte characters at the module state limit",
    findings: 1,
  },
  "packages/provisioning/src/throwaway-allocation.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 4,
  },
  "packages/provisioning/src/venue-apply.e2e.test.ts": { reason: VERIFACTU_NAMES, findings: 11 },
  "packages/provisioning/src/venue-apply.test.ts": {
    reason: "checks fiscal installation columns, official place names and localized starter data",
    findings: 15,
  },
  "packages/provisioning/src/venue-operation.fiscal.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 8,
  },
  "packages/provisioning/test/allocated-venue.ts": {
    reason: "uses the software and installation fields from Veri*Factu",
    findings: 6,
  },
  "packages/recovery-pack/src/render-pack.test.ts": {
    reason: "checks translated recovery pack output and forbidden wording",
    findings: 5,
  },
};
