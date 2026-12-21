import { ACCENTED_INPUTS, VERIFACTU_NAMES } from "./english-only-server-fixtures.js";

const BYTE_LIMIT = "a two-byte character at the UTF-8 byte limit";
const LABEL = "an accented equipment name read back from the printed label";
const INSTALLATION = "Veri*Factu installation settings with their declared field names";

export const SERVER_AM_KEEPS = {
  "apps/server/src/account-email.test.ts": {
    reason: "Spanish account email text and escaped role names",
    findings: 8,
  },
  "apps/server/src/adjustments-bill-payments.test.ts": {
    reason: "Spanish tax headings and refund amount on the printed slip",
    findings: 3,
  },
  "apps/server/src/adopt.test.ts": { reason: INSTALLATION, findings: 4 },
  "apps/server/src/aeat.preprod.test.ts": { reason: "AEAT query fields", findings: 5 },
  "apps/server/src/archive-read-budget.test.ts": { reason: BYTE_LIMIT, findings: 1 },
  "apps/server/src/awaiting-fiscal-cert.test.ts": {
    reason: "Veri*Factu submission fields, fixture names and record columns",
    findings: 24,
  },
  "apps/server/src/backup-archive-file.test.ts": {
    reason: "a multibyte archive entry path",
    findings: 1,
  },
  "apps/server/src/backup-verification.authority.test.ts": { reason: VERIFACTU_NAMES, findings: 2 },
  "apps/server/src/backup-verification.installed.test.ts": { reason: VERIFACTU_NAMES, findings: 2 },
  "apps/server/src/bill-refunds.card.test.ts": {
    reason: "Spanish tax headings and refund amount on the printed slip",
    findings: 3,
  },
  "apps/server/src/boot.fiscal-retry.test.ts": {
    reason: "Veri*Factu submission fixture and record column",
    findings: 3,
  },
  "apps/server/src/boot.invoice-delivery.test.ts": {
    reason: "Spanish invoice email and saved Spanish product description",
    findings: 4,
  },
  "apps/server/src/boot.producer-change.test.ts": {
    reason: "Veri*Factu record fixture and producer identity fields",
    findings: 9,
  },
  "apps/server/src/category-sales-page.test.ts": {
    reason: "Spanish category sales headings, labels and incomplete total warnings",
    findings: 17,
  },
  "apps/server/src/certificate-reminder-mail.test.ts": {
    reason: "Spanish certificate reminder subject and remaining days",
    findings: 2,
  },
  "apps/server/src/chain-height.test.ts": {
    reason: "Veri*Factu record fixture and installation fields",
    findings: 9,
  },
  "apps/server/src/clock-behind-stop.refunds.test.ts": { reason: VERIFACTU_NAMES, findings: 8 },
  "apps/server/src/cloud-translation.test.ts": {
    reason: "a six-character input with seven UTF-8 bytes",
    findings: 1,
  },
  "apps/server/src/configuration-transfer.test.ts": {
    reason:
      "Spain workforce settings, Veri*Factu columns, official holiday names and an accented product key kept through export and import",
    findings: 22,
  },
  "apps/server/src/conflict-issuance.test.ts": {
    reason: "Veri*Factu record columns and conflict code",
    findings: 3,
  },
  "apps/server/src/conflict-payment-recovery.test.ts": {
    reason: "Veri*Factu conflict fields, record columns and cause code",
    findings: 14,
  },
  "apps/server/src/connection-bootstrap-page.test.ts": {
    reason: "Spanish certificate instructions, language link and connection errors",
    findings: 7,
  },
  "apps/server/src/content-translations-api.test.ts": { reason: BYTE_LIMIT, findings: 1 },
  "apps/server/src/demo-seed.db.test.ts": { reason: VERIFACTU_NAMES, findings: 4 },
  "apps/server/src/department-receipt-preview-api.test.ts": {
    reason: "Catalan footer selected for the receipt preview",
    findings: 2,
  },
  "apps/server/src/deployment-guard.test.ts": {
    reason: "the Veri*Factu pending submission helper and its environment option",
    findings: 11,
  },
  "apps/server/src/device-api.test.ts": { reason: ACCENTED_INPUTS, findings: 2 },
  "apps/server/src/download-archive.test.ts": { reason: ACCENTED_INPUTS, findings: 10 },
  "apps/server/src/email-sender-name.test.ts": { reason: ACCENTED_INPUTS, findings: 1 },
  "apps/server/src/equipment-label-api.test.ts": { reason: LABEL, findings: 3 },
  "apps/server/src/equipment-label.test.ts": { reason: LABEL, findings: 1 },
  "apps/server/src/first-fiscal-hour-configured.test.ts": {
    reason: INSTALLATION + " and " + VERIFACTU_NAMES,
    findings: 2,
  },
  "apps/server/src/first-fiscal-hour-readiness.test.ts": { reason: VERIFACTU_NAMES, findings: 2 },
  "apps/server/src/fiscal-certificate-diagnosis-api.verifactu.test.ts": {
    reason: "AEAT query and filing registration XML element names",
    findings: 5,
  },
  "apps/server/src/fiscal-certificate-diagnosis-bundle.test.ts": {
    reason: "AEAT query, period and filing registration XML element names",
    findings: 6,
  },
  "apps/server/src/fiscal-certificate-diagnosis-runner.test.ts": {
    reason: "two-byte characters at diagnostic frame boundaries for the byte count",
    findings: 3,
  },
  "apps/server/src/fiscal-drain-wake.test.ts": {
    reason: "Veri*Factu pending submission fixture, columns and acceptance state",
    findings: 10,
  },
  "apps/server/src/fiscal-readiness-allocation.test.ts": { reason: VERIFACTU_NAMES, findings: 5 },
  "apps/server/src/fiscal-readiness-first-setup.test.ts": { reason: VERIFACTU_NAMES, findings: 10 },
  "apps/server/src/fiscal-remedy.staff-refund.test.ts": {
    reason: "Veri*Factu record fields, submission states, case codes and AEAT replies",
    findings: 110,
  },
  "apps/server/src/logger.test.ts": {
    reason: "the issuer key on the fiscal wire and accented names and addresses to mask",
    findings: 8,
  },
  "apps/server/src/management-attendance-api.test.ts": {
    reason: "the Spain workforce agreement schema export",
    findings: 2,
  },
  "apps/server/src/menu-api.test.ts": { reason: BYTE_LIMIT, findings: 1 },
  "apps/server/src/mirror-bundle-fetch.test.ts": { reason: INSTALLATION, findings: 4 },
};
