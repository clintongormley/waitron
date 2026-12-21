import { VERIFACTU_NAMES } from "./english-only-server-fixtures.js";

export const SERVER_MISC_KEEPS = {
  "apps/server/src/clock-behind-stop.bills.test.ts": { reason: VERIFACTU_NAMES, findings: 8 },
  "apps/server/src/clock-behind-stop.charged.test.ts": { reason: VERIFACTU_NAMES, findings: 8 },
  "apps/server/src/clock-behind-stop.pay.test.ts": { reason: VERIFACTU_NAMES, findings: 8 },
  "apps/server/src/clock-behind-stop.records.test.ts": { reason: VERIFACTU_NAMES, findings: 8 },
  "apps/server/src/clock-set.route.test.ts": { reason: VERIFACTU_NAMES, findings: 8 },
  "apps/server/src/fingerprint-refusal.implicit.test.ts": {
    reason: "uses the Veri*Factu record builder and fingerprint field",
    findings: 11,
  },
  "apps/server/src/fingerprint-refusal.recovery.test.ts": {
    reason: "uses the Veri*Factu record builder and fingerprint field",
    findings: 6,
  },
  "apps/server/src/fingerprint-refusal.sale.test.ts": {
    reason: "uses the Veri*Factu record builder and fingerprint field",
    findings: 6,
  },
  "apps/server/src/first-setup-resolution.boot.test.ts": {
    reason: "checks the Spanish start refusal",
    findings: 1,
  },
  "apps/server/src/first-setup-unused-pdf.test.ts": { reason: VERIFACTU_NAMES, findings: 1 },
  "apps/server/src/guide-pages.test.ts": {
    reason: "checks Spanish guide content, navigation and errors",
    findings: 9,
  },
  "apps/server/src/hour-promotion.test.ts": {
    reason: "uses Veri*Factu installation and record fields",
    findings: 10,
  },
  "apps/server/src/hour-recovery-placement-1.test.ts": {
    reason: "uses Veri*Factu installation and record fields",
    findings: 24,
  },
  "apps/server/src/hour-restore-retired-inputs.test.ts": {
    reason: "uses Veri*Factu installation and record fields",
    findings: 7,
  },
  "apps/server/src/move-merge.filing.test.ts": {
    reason: "checks Veri*Factu recipient and invoice fields",
    findings: 24,
  },
  "apps/server/src/move-merge.test.ts": {
    reason: "checks the Spanish order heading on kitchen slips",
    findings: 24,
  },
  "apps/server/src/pass-coverage.test.ts": {
    reason: "distinguishes binary ordering from alphabetical ordering with an accented name",
    findings: 1,
  },
  "apps/server/src/payments-api.clock-behind.test.ts": { reason: VERIFACTU_NAMES, findings: 8 },
  "apps/server/src/printer-test-page.test.ts": {
    reason: "checks translated test prints and the tax QR caption",
    findings: 10,
  },
  "apps/server/src/provision-allocation-input.test.ts": {
    reason: "reads the Veri*Factu installation field",
    findings: 2,
  },
  "apps/server/src/provision-throwaway.test.ts": { reason: VERIFACTU_NAMES, findings: 4 },
  "apps/server/src/setup-api.recovery-input.test.ts": {
    reason: "uses a multibyte character for oversized recovery input",
    findings: 1,
  },
  "apps/server/src/setup-api.throwaway.test.ts": {
    reason: "checks the installation column and the Catalan recovery pack title",
    findings: 7,
  },
};
