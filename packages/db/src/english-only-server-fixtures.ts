export const VERIFACTU_NAMES =
  "names Veri*Factu tables or columns, which packages/fiscal-verifactu's schema spells in Spanish";
export const ACCENTED_INPUTS =
  "accented or Spanish-ordered sample input that the test exists to sort, search or keep through cleaning";

export const SERVER_FIXTURE_KEEPS = {
  "apps/server/README.md": {
    reason: "Veri*Factu identifiers and regional place and wine names in the demo instructions",
    findings: 5,
  },
  "apps/server/scripts/cloud-translation-vectors.ts": {
    reason: "Catalan and Spanish house style in the shared Cloud translation examples",
    findings: 1,
  },
  "apps/server/scripts/demo-seed/allocation.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 4,
  },
  "apps/server/scripts/demo-seed/data-set.test.ts": {
    reason: "translated demo menu, department and counter names",
    findings: 8,
  },
  "apps/server/scripts/demo-seed/seed-floor.test.ts": {
    reason: "seeded Spanish floor style and department name",
    findings: 2,
  },
  "apps/server/scripts/demo-seed/seed-menus.test.ts": {
    reason: "Spanish menu descriptions and serving labels from the demo",
    findings: 2,
  },
  "apps/server/scripts/demo-seed/seed-names.test.ts": {
    reason: "regional product and province names in the demo",
    findings: 4,
  },
  "apps/server/scripts/demo-seed/seed-option-lists.test.ts": {
    reason: "Spanish customer prompt in the option list",
    findings: 1,
  },
  "apps/server/scripts/demo-seed/seed-sales.golden.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 51,
  },
  "apps/server/scripts/demo-seed/seed-sales.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 5,
  },
  "apps/server/scripts/demo-seed/seed.integration.test.ts": {
    reason: "Spanish side selection prompt in the demo",
    findings: 1,
  },
  "apps/server/scripts/demo-seed/seed.regional.test.ts": {
    reason: "regional dish name in the seeded menu",
    findings: 2,
  },
  "apps/server/scripts/demo-seed/seed.test.ts": {
    reason: "official holiday and province names",
    findings: 2,
  },
  "apps/server/scripts/demo-seed/testing/madrid-semantics.ts": {
    reason: VERIFACTU_NAMES,
    findings: 2,
  },
  "apps/server/scripts/demo-seed/testing/spanish-practice-sales.golden.json": {
    reason: "Spanish practice sale records compared against the fixed Madrid reference",
    findings: 1953,
  },
  "apps/server/scripts/dev-setup.test.ts": {
    reason: "Veri*Factu issuer column and regional demo dish",
    findings: 5,
  },
  "apps/server/scripts/fingerprint-refusal.test.ts": {
    reason: "Veri*Factu record builder, fingerprint and date fields",
    findings: 9,
  },
  "apps/server/scripts/receipt-look.test.ts": {
    reason: "printed Spanish invoice heading",
    findings: 1,
  },
  "apps/server/scripts/restore-allocation.test.ts": {
    reason: "Veri*Factu registration and installation fields",
    findings: 4,
  },
  "apps/server/scripts/throwaway-venue.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 4,
  },
  "apps/server/src/chain-height.ts": {
    reason: VERIFACTU_NAMES,
    findings: 4,
  },
  "apps/server/src/guide/en/content-and-images.md": {
    reason: "accented menu name demonstrating accent-insensitive search",
    findings: 1,
  },
  "apps/server/src/guide/en/data-protection.md": {
    reason: "official Spanish name of the data protection authority’s online office",
    findings: 1,
  },
  "apps/server/src/guide/en/opening-hours.md": {
    reason: "Spanish holiday and area labels shown beside their English equivalents",
    findings: 2,
  },
  "apps/server/src/guide/en/products.md": {
    reason: "accented search example and names of regional demo dishes and wine",
    findings: 2,
  },
  "apps/server/src/guide/en/table-service.md": {
    reason: "accented culinary term for individually priced dishes outside set menus",
    findings: 2,
  },
  "apps/server/src/testing/adjustment-venue.ts": {
    reason: "Spanish translation of the void reason for the Spanish venue",
    findings: 2,
  },
  "apps/server/src/testing/bill-venue.ts": {
    reason:
      "Until A976, Spanish receipt names and the table prefix read by orders-list, orders-api and deferred-close",
    findings: 3,
  },
  "apps/server/src/testing/deferred-close-fixture.ts": {
    reason: VERIFACTU_NAMES,
    findings: 10,
  },
  "apps/server/src/testing/dormant-contract.ts": {
    reason: "Veri*Factu software and installation identifiers",
    findings: 4,
  },
  "apps/server/src/testing/fiscal-fixtures.ts": {
    reason: "Veri*Factu schema fields and the corresponding fixture API used by filing tests",
    findings: 165,
  },
  "apps/server/src/testing/order-venue.ts": {
    reason: "Until A976, Spanish sale description read back by the transaction receipt API suite",
    findings: 2,
  },
  "apps/server/src/testing/party-venue.ts": {
    reason:
      "Until A976, Spanish beer selector used by till-api.profile-actions.test.ts and its customer-facing name",
    findings: 2,
  },
  "apps/server/src/testing/signed-in-till.ts": {
    reason: "Spanish operation description for the venue’s department receipts",
    findings: 1,
  },
  "apps/server/src/testing/synthetic-invoice.ts": {
    reason: "Spanish invoice line description under es-ES",
    findings: 1,
  },
  "apps/server/src/testing/venue-fixtures.ts": {
    reason: "Spanish default operation description used by the venue fixtures",
    findings: 1,
  },
  "apps/server/src/testing/zone-process-child.ts": {
    reason: "Veri*Factu row decoding, record fields and fingerprint check",
    findings: 18,
  },
  "apps/server/test/account-email-output.ts": {
    reason: "exact Spanish account email subjects, plain text and HTML",
    findings: 9,
  },
  "apps/server/test/attendance-export-fixture.ts": {
    reason: "Spanish attendance report text and multibyte names in exported documents",
    findings: 12,
  },
  "apps/server/test/cloud-translation-vector.json": {
    reason: "signed translation examples shared with Cloud",
    findings: 4,
  },
  "apps/server/test/hour-recovery-host.ts": {
    reason: "Veri*Factu records, submission states and fingerprints after recovery",
    findings: 16,
  },
};
