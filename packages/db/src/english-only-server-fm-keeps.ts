import { ACCENTED_INPUTS, VERIFACTU_NAMES } from "./english-only-server-fixtures.js";

export const SERVER_FM_KEEPS = {
  "apps/server/src/find-bill-bills.test.ts": { reason: ACCENTED_INPUTS, findings: 3 },
  "apps/server/src/find-bill-transactions.test.ts": { reason: ACCENTED_INPUTS, findings: 3 },
  "apps/server/src/first-fiscal-document-download.e2e.test.ts": {
    reason: "Spanish refusal for a PDF that is not a recovery pack",
    findings: 1,
  },
  "apps/server/src/first-fiscal-hour-configured.test.ts": { reason: VERIFACTU_NAMES, findings: 2 },
  "apps/server/src/first-fiscal-hour-readiness.test.ts": { reason: VERIFACTU_NAMES, findings: 2 },
  "apps/server/src/fiscal-certificate-diagnosis-api.verifactu.test.ts": {
    reason: "AEAT query and registration XML names",
    findings: 5,
  },
  "apps/server/src/fiscal-certificate-diagnosis-bundle.test.ts": {
    reason: "AEAT query, period and registration XML names",
    findings: 6,
  },
  "apps/server/src/fiscal-certificate-diagnosis-runner.test.ts": {
    reason: "two-byte characters at diagnosis frame boundaries",
    findings: 3,
  },
  "apps/server/src/fiscal-drain-wake.test.ts": {
    reason: "Veri*Factu submission columns and pending submission fixture",
    findings: 10,
  },
  "apps/server/src/fiscal-readiness-allocation.test.ts": { reason: VERIFACTU_NAMES, findings: 5 },
  "apps/server/src/fiscal-readiness-first-setup.test.ts": { reason: VERIFACTU_NAMES, findings: 10 },
  "apps/server/src/fiscal-readiness-runner.verifactu.test.ts": {
    reason: "AEAT record and response fields and Veri*Factu date columns",
    findings: 30,
  },
  "apps/server/src/full-comp.fiscal-identity.test.ts": {
    reason: "pinned Veri*Factu record, fingerprint and XML fields",
    findings: 81,
  },
  "apps/server/src/invoice-delivery.test.ts": {
    reason: "Spanish duplicate invoice email body",
    findings: 2,
  },
  "apps/server/src/invoice-document.test.ts": {
    reason: "Spanish invoice captions and localized header, option and bread names",
    findings: 9,
  },
  "apps/server/src/invoice-email.test.ts": {
    reason: "translated subjects, bodies, privacy notices and shared issuer name",
    findings: 31,
  },
  "apps/server/src/invoice-language.test.ts": {
    reason: "localized dish names and glyphs on the rendered invoice",
    findings: 5,
  },
  "apps/server/src/invoice-lookup-api.test.ts": { reason: ACCENTED_INPUTS, findings: 1 },
  "apps/server/src/invoice-recipient-builder.test.ts": {
    reason: "Veri*Factu recipient fields and record types",
    findings: 25,
  },
  "apps/server/src/issuance-pass.fiscal-identity.test.ts": { reason: VERIFACTU_NAMES, findings: 9 },
  "apps/server/src/live-conflict-recovery.test.ts": { reason: VERIFACTU_NAMES, findings: 11 },
};
