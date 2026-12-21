import { ACCENTED_INPUTS, VERIFACTU_NAMES } from "./english-only-server-fixtures.js";

const BYTE_LIMIT = "a two-byte character at the UTF-8 byte limit";
const LABEL = "an accented equipment name read back from the printed label";
const INSTALLATION = "Veri*Factu installation settings with their declared field names";

export const SERVER_AM_KEEPS = {
  "apps/server/src/account-email.test.ts": {
    reason: "Spanish account email text and escaped role names",
    findings: 8,
  },
  "apps/server/src/adopt.test.ts": { reason: INSTALLATION, findings: 4 },
  "apps/server/src/archive-read-budget.test.ts": { reason: BYTE_LIMIT, findings: 1 },
  "apps/server/src/backup-archive-file.test.ts": {
    reason: "a multibyte archive entry path",
    findings: 1,
  },
  "apps/server/src/backup-verification.authority.test.ts": { reason: VERIFACTU_NAMES, findings: 2 },
  "apps/server/src/backup-verification.installed.test.ts": { reason: VERIFACTU_NAMES, findings: 2 },
  "apps/server/src/category-sales-page.test.ts": {
    reason: "Spanish category sales headings, labels and incomplete total warnings",
    findings: 17,
  },
  "apps/server/src/certificate-reminder-mail.test.ts": {
    reason: "Spanish certificate reminder subject and remaining days",
    findings: 2,
  },
  "apps/server/src/cloud-translation.test.ts": {
    reason: "a six-character input with seven UTF-8 bytes",
    findings: 1,
  },
  "apps/server/src/configuration-transfer.test.ts": {
    reason:
      "Spain workforce settings, Veri*Factu columns, official holiday names and an accented product key kept through export and import",
    findings: 22,
  },
  "apps/server/src/content-translations-api.test.ts": { reason: BYTE_LIMIT, findings: 1 },
  "apps/server/src/demo-seed.db.test.ts": { reason: VERIFACTU_NAMES, findings: 4 },
  "apps/server/src/deployment-guard.test.ts": {
    reason: "the Veri*Factu pending submission helper and its environment option",
    findings: 11,
  },
  "apps/server/src/download-archive.test.ts": { reason: ACCENTED_INPUTS, findings: 10 },
  "apps/server/src/email-sender-name.test.ts": { reason: ACCENTED_INPUTS, findings: 1 },
  "apps/server/src/equipment-label-api.test.ts": { reason: LABEL, findings: 3 },
  "apps/server/src/equipment-label.test.ts": { reason: LABEL, findings: 1 },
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
