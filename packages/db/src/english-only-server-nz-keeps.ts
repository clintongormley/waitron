import { ACCENTED_INPUTS, VERIFACTU_NAMES } from "./english-only-server-fixtures.js";

const IDENTITY = "Veri*Factu system identity and installation field names";

export const SERVER_NZ_KEEPS = {
  "apps/server/src/node-entry.test.ts": {
    reason: "Spanish restore wording on the start page",
    findings: 1,
  },
  "apps/server/src/page-test-page.test.ts": {
    reason: "Spanish caption for the tax QR code",
    findings: 1,
  },
  "apps/server/src/party-move-bill.test.ts": {
    reason: "Spanish order label on printed move slips",
    findings: 3,
  },
  "apps/server/src/payment-slip.test.ts": {
    reason: "Spanish and Catalan payment slip labels and invoice wording",
    findings: 15,
  },
  "apps/server/src/print-api.test.ts": {
    reason: "translated print marks, accented printer text and a non-ASCII media type",
    findings: 12,
  },
  "apps/server/src/print-job-preview.test.ts": {
    reason: "accented text decoded from the printer byte stream",
    findings: 6,
  },
  "apps/server/src/promote.test.ts": { reason: IDENTITY, findings: 8 },
  "apps/server/src/provision-seed-order.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 12,
  },
  "apps/server/src/qr-link-range.test.ts": {
    reason: "AEAT record fields and Veri*Factu record builder names",
    findings: 53,
  },
  "apps/server/src/qr-matrix.test.ts": {
    reason: "AEAT invoice fields used to build the QR payload",
    findings: 11,
  },
  "apps/server/src/reserved-identity.test.ts": { reason: IDENTITY, findings: 6 },
  "apps/server/src/reset-request.test.ts": { reason: IDENTITY, findings: 4 },
  "apps/server/src/rest-of-order.test.ts": { reason: ACCENTED_INPUTS, findings: 2 },
  "apps/server/src/restart-reset.test.ts": { reason: VERIFACTU_NAMES, findings: 9 },
  "apps/server/src/restricted-page.test.ts": {
    reason: "Spanish handover and sign-in messages",
    findings: 48,
  },
  "apps/server/src/sale-operation-description.integration.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 3,
  },
  "apps/server/src/start-again-ring-copy.test.ts": { reason: IDENTITY, findings: 4 },
  "apps/server/src/start-full-disk.e2e.test.ts": { reason: VERIFACTU_NAMES, findings: 1 },
  "apps/server/src/tabs.filing.test.ts": {
    reason: "Veri*Factu record hash and system identity fields",
    findings: 5,
  },
  "apps/server/src/test-page.test.ts": {
    reason: "Spanish ruler question on the test page",
    findings: 3,
  },
  "apps/server/src/testing-fixtures.test.ts": {
    reason: "Veri*Factu seed functions and record fields",
    findings: 29,
  },
  "apps/server/src/text-order.test.ts": { reason: ACCENTED_INPUTS, findings: 1 },
  "apps/server/src/today-names.test.ts": {
    reason: "accented group name on screens, kitchen slips and receipts",
    findings: 1,
  },
  "apps/server/src/translation-cloud-fixture.test.ts": {
    reason: "Catalan and French house translations in the Cloud examples",
    findings: 2,
  },
  "apps/server/src/units-api.test.ts": {
    reason: "invalid unit fields containing 2049 accented characters",
    findings: 1,
  },
  "apps/server/src/venue-details.test.ts": {
    reason: "accent normalization, Spanish addresses and the Veri*Factu installation table",
    findings: 13,
  },
  "apps/server/src/venue-settings-api.test.ts": { reason: VERIFACTU_NAMES, findings: 3 },
  "apps/server/src/waiting-page.test.ts": {
    reason: "Spanish waiting page headings and message",
    findings: 5,
  },
  "apps/server/src/till-api.test.ts": {
    reason: "AEAT invoice number field in a filing refusal",
    findings: 2,
  },
  "apps/server/src/workforce-api.test.ts": {
    reason: "workforce-es agreement table and missing agreement error code",
    findings: 16,
  },
  "apps/server/src/working-order.pay-and-dispatch.test.ts": {
    reason: "Spanish tax QR caption on the sale and its replay",
    findings: 2,
  },
  "apps/server/src/clock-behind-stop.open.test.ts": { reason: VERIFACTU_NAMES, findings: 8 },
  "apps/server/src/deferred-close.test.ts": {
    reason: "invoice type column and Spanish table label at issue",
    findings: 9,
  },
  "apps/server/src/operation-authentication.fiscal.test.ts": { reason: IDENTITY, findings: 4 },
  "apps/server/src/orders-invoice-deliveries.test.ts": {
    reason: "Spanish invoice heading on printed deliveries",
    findings: 1,
  },
  "apps/server/src/orders-invoice-pdf.test.ts": {
    reason: "non-ASCII character in the unsafe PDF filename input",
    findings: 1,
  },
  "apps/server/src/promote-endpoint-e2e.test.ts": {
    reason: "Veri*Factu submission columns and pending state",
    findings: 11,
  },
  "apps/server/src/receipt-device-evidence.test.ts": {
    reason: "AEAT verification date query parameter",
    findings: 1,
  },
  "apps/server/src/receipt-issuer.test.ts": {
    reason: "AEAT verification date parameter and Spanish corrective invoice heading",
    findings: 7,
  },
  "apps/server/src/receipt-preview-drafts.test.ts": {
    reason: "Spanish and Catalan receipt header and footer translations",
    findings: 5,
  },
  "apps/server/src/receipt-styles.test.ts": {
    reason: "accented text wrapped on a double-width receipt line",
    findings: 2,
  },
  "apps/server/src/recovery-module-operation.fiscal.test.ts": { reason: IDENTITY, findings: 4 },
  "apps/server/src/recovery-operation.fiscal.test.ts": { reason: IDENTITY, findings: 2 },
  "apps/server/src/recovery-paper-source.fiscal.test.ts": { reason: IDENTITY, findings: 2 },
  "apps/server/src/retired-fiscal-operation-entry.test.ts": { reason: IDENTITY, findings: 4 },
  "apps/server/src/setup-first-fiscal.route.test.ts": {
    reason: "multibyte input at and above the setup field size limit",
    findings: 3,
  },
  "apps/server/src/tender-refund-receipt-api.test.ts": {
    reason: "Spanish refund slip title and original invoice wording",
    findings: 3,
  },
  "apps/server/src/transactional-series.test.ts": { reason: VERIFACTU_NAMES, findings: 7 },
  "apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts": {
    reason: "Madrid demo translations, workforce and Veri*Factu schema names",
    findings: 56,
  },
  "apps/server/src/bill-payments-api.test.ts": {
    reason: "Veri*Factu invoice type, Spanish refund lines and accented length inputs",
    findings: 16,
  },
  "apps/server/src/bill-payments.test.ts": {
    reason: "Spanish invoice and QR captions, accented search and length inputs",
    findings: 5,
  },
  "apps/server/src/cancel-invoiced-order.test.ts": { reason: VERIFACTU_NAMES, findings: 8 },
  "apps/server/src/receipt-preview-api.test.ts": {
    reason: "Spanish, Galician and Catalan receipt previews",
    findings: 9,
  },
  "apps/server/src/receipt-print.test.ts": {
    reason: "Spanish receipt labels and Veri*Factu record columns",
    findings: 30,
  },
  "apps/server/src/restore-fiscal-receipt.test.ts": {
    reason: "Veri*Factu record fields and values",
    findings: 49,
  },
  "apps/server/src/sale-till-source.receipt.test.ts": { reason: VERIFACTU_NAMES, findings: 34 },
  "apps/server/src/sample-receipt.test.ts": {
    reason: "Spanish sample receipt labels and accented text checks",
    findings: 7,
  },
  "apps/server/src/served-at-fiscal-hash.test.ts": {
    reason: "Veri*Factu identity, sequence and hash terms",
    findings: 56,
  },
  "apps/server/src/split-table.fiscal.test.ts": { reason: VERIFACTU_NAMES, findings: 18 },
  "apps/server/src/taxpayer-rename.filing.test.ts": {
    reason: "Veri*Factu filing fields and record types",
    findings: 42,
  },
  "apps/server/src/till-api.profile-actions.test.ts": {
    reason: "Until A976, shared till beer name used to select the menu item",
    findings: 17,
  },
  "apps/server/src/till-api.profile-zones.test.ts": {
    reason: "Until A976, shared till beer name used to select the menu item",
    findings: 1,
  },
  "apps/server/src/transaction-receipt-api.test.ts": {
    reason: "Spanish receipt labels and, until A976, shared bill and order descriptions",
    findings: 9,
  },
  "apps/server/src/unpaid-departure.test.ts": { reason: VERIFACTU_NAMES, findings: 8 },
  "apps/server/src/receipt-document.test.ts": {
    reason: "Spanish receipt labels, shared invoice examples and locale-specific dish names",
    findings: 102,
  },
  "apps/server/src/receipt-language.test.ts": {
    reason: "Receipt language selection, translated units and tax labels",
    findings: 61,
  },
  "apps/server/src/receipt-ticket.test.ts": {
    reason: "Exact receipt text, wrapping, translated examples and filing fields",
    findings: 256,
  },
  "apps/server/src/restore-fiscal-e2e.test.ts": {
    reason: "Veri*Factu restore record fields and operation description",
    findings: 76,
  },
  "apps/server/src/till-api.fiscal-sale-paths.test.ts": {
    reason: "Veri*Factu fields, operation description and accented dish names on receipts",
    findings: 171,
  },
  "apps/server/src/till-api.receipt.test.ts": {
    reason: "Spanish payment and receipt wording, address and operation description",
    findings: 12,
  },
  "apps/till/src/till-app-bill-payments.test.ts": {
    reason: "Spanish receipt language choices shown before and after a change",
    findings: 3,
  },
  "apps/till/src/till-app-parties.test.ts": {
    reason: "Spanish invoice recipient wording for moving and merging bills",
    findings: 15,
  },
  "apps/till/src/widgets/bill-pay-dialog.test.ts": {
    reason: "Exact payment and invoice wording across receipt locales",
    findings: 16,
  },
};
