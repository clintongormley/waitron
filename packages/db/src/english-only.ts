import { readFileSync } from "node:fs";
import { mapComments } from "@waitron/shared";

const SPAIN_PACKAGES: ReadonlySet<string> = new Set([
  "fiscal-verifactu",
  "country-es",
  "workforce-es",
  "reporting",
]);

const WORD_LISTS: ReadonlySet<string> = new Set([
  "packages/db/src/english-only.ts",
  "packages/fiscal/src/no-regime-vocabulary.test.ts",
]);

/**
 * Places whose job is non-English text, never scanned: the packages written for Spain (CLAUDE.md
 * §3), translation files (anything in an `i18n` folder, or a file named `strings.ts`), the guide in every
 * language but English, a package's starter-content translations (A918), and the two files that
 * exist to list forbidden words. Takes a repo-relative path with `/` separators.
 */
export function isHome(path: string): boolean {
  const segments = path.split("/");
  const name = segments.at(-1)!;
  return (
    (segments[0] === "packages" && SPAIN_PACKAGES.has(segments[1]!)) ||
    segments.slice(0, -1).includes("i18n") ||
    name === "strings.ts" ||
    /^apps\/server\/src\/guide\/(?!en\/)[^/]+\//.test(path) ||
    /^packages\/[^/]+\/src\/starter-content\.ts$/.test(path) ||
    WORD_LISTS.has(path)
  );
}

export interface Keep {
  reason: string;
  /** How many findings the file holds today; one more, or one fewer, fails the suite. */
  findings: number;
}

const VERIFACTU_NAMES =
  "names Veri*Factu tables or columns, which packages/fiscal-verifactu's schema spells in Spanish";

const NATIVE_LANGUAGE_NAME = "uses the language picker’s own name for Spanish";
const DASHBOARD_WORDING = "checks localized dashboard wording against literal translations";
const ZONE_RECORD_NAMES = "checks Veri*Factu fields and stored names in the time zone tests";
const SPANISH_SCREEN_WORDING =
  "checks the screen's Spanish wording: sentences with values filled in, plurals, dates, colour lists, and at least one literal check of fixed wording per screen";
const ACCENTED_INPUTS =
  "accented or Spanish-ordered sample input that the test exists to sort, search or keep through cleaning";
const REAL_HOLIDAY_NAMES =
  "real Spanish holiday or place names that the holiday data and its display are checked against";

/**
 * Files outside the homes whose job needs non-English text, with why. Each is held to its number of
 * findings, not to which lines hold them.
 */
export const KEEPS_NON_ENGLISH: Readonly<Record<string, Keep>> = {
  "apps/dashboard/src/api/client.test.ts": { reason: ACCENTED_INPUTS, findings: 2 },
  "apps/dashboard/src/api/department-receipts.test.ts": { reason: ACCENTED_INPUTS, findings: 2 },
  "apps/dashboard/src/dashboard-app.a11y.test.ts": { reason: DASHBOARD_WORDING, findings: 1 },
  "apps/dashboard/src/dashboard-app.help.test.ts": { reason: NATIVE_LANGUAGE_NAME, findings: 2 },
  "apps/dashboard/src/dashboard-app.test.ts": {
    reason: "checks translated dashboard wording and native language names",
    findings: 27,
  },
  "apps/dashboard/src/dashboard-app.theme.test.ts": { reason: DASHBOARD_WORDING, findings: 2 },
  "apps/dashboard/src/nav-search.test.ts": { reason: ACCENTED_INPUTS, findings: 2 },
  "apps/dashboard/src/public-module-page.test.ts": { reason: DASHBOARD_WORDING, findings: 2 },
  "apps/dashboard/src/screens/alerts-screen.a11y.test.ts": {
    reason: "uses the registered fiscal rejection code",
    findings: 1,
  },
  "apps/dashboard/src/screens/alerts-screen.test.ts": {
    reason:
      "checks translated alerts and the fiscal codes, fields and tax agency messages they display",
    findings: 22,
  },
  "apps/dashboard/src/screens/approvals-screen.test.ts": { reason: DASHBOARD_WORDING, findings: 5 },
  "apps/dashboard/src/screens/attendance-corrections-screen.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 1,
  },
  "apps/dashboard/src/screens/box-status-screen.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 7,
  },
  "apps/dashboard/src/screens/business-day-start-editor.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 26,
  },
  "apps/dashboard/src/screens/cloud-services-screen.billing.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 7,
  },
  "apps/dashboard/src/screens/cloud-services-screen.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 7,
  },
  "apps/dashboard/src/screens/cloud-services-screen.tunnel.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 5,
  },
  "apps/dashboard/src/screens/content-languages-screen.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 14,
  },
  "apps/dashboard/src/screens/content-languages-screen.translate-all.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 1,
  },
  "apps/dashboard/src/screens/dashboard-overview-screen.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 11,
  },
  "apps/dashboard/src/screens/department-receipt-editor.retained.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 3,
  },
  "apps/dashboard/src/screens/device-profiles-screen.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 15,
  },
  "apps/dashboard/src/screens/devices-screen.test.ts": { reason: DASHBOARD_WORDING, findings: 21 },
  "apps/dashboard/src/screens/email-settings-panel.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 5,
  },
  "apps/dashboard/src/screens/look-card.test.ts": { reason: DASHBOARD_WORDING, findings: 1 },
  "apps/dashboard/src/screens/menus-screen.heading.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 1,
  },
  "apps/dashboard/src/screens/menus-screen.home-tab.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 1,
  },
  "apps/dashboard/src/screens/modifiers-screen.test.ts": { reason: DASHBOARD_WORDING, findings: 6 },
  "apps/dashboard/src/screens/my-schedule-screen.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 6,
  },
  "apps/dashboard/src/screens/payments-screen.bill-recovery.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 8,
  },
  "apps/dashboard/src/screens/payments-screen.delete.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 1,
  },
  "apps/dashboard/src/screens/payments-screen.held.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 11,
  },
  "apps/dashboard/src/screens/payments-screen.test.ts": { reason: DASHBOARD_WORDING, findings: 7 },
  "apps/dashboard/src/screens/planned-actual-screen.test.ts": {
    reason: "checks the registered agreement refusal code and Spanish absence wording",
    findings: 5,
  },
  "apps/dashboard/src/screens/printers-screen.test.ts": { reason: DASHBOARD_WORDING, findings: 76 },
  "apps/dashboard/src/screens/products-screen.test.ts": { reason: DASHBOARD_WORDING, findings: 15 },
  "apps/dashboard/src/screens/profile-screen.test.ts": { reason: DASHBOARD_WORDING, findings: 7 },
  "apps/dashboard/src/screens/recovery-pack-card.test.ts": {
    reason: "checks translated recovery messages and dates in the Pacific/Pago_Pago time zone",
    findings: 24,
  },
  "apps/dashboard/src/screens/servers-screen.test.ts": { reason: DASHBOARD_WORDING, findings: 11 },
  "apps/dashboard/src/screens/stream-settings-panel.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 7,
  },
  "apps/dashboard/src/screens/units-screen.test.ts": {
    reason: "checks translated unit labels and accent-insensitive product search",
    findings: 13,
  },
  "apps/dashboard/src/screens/venue-defaults-panel.test.ts": {
    reason: DASHBOARD_WORDING,
    findings: 6,
  },
  "apps/dashboard/src/screens/venue-details-form.test.ts": { reason: ACCENTED_INPUTS, findings: 1 },
  "apps/dashboard/src/screens/venue-details-panel.address-lookup.test.ts": {
    reason: "checks accent-insensitive province matching and Spanish address refusals",
    findings: 3,
  },
  "apps/dashboard/src/screens/venue-details-panel.test.ts": {
    reason: "checks translated venue details and the normalized spelling of an accented name",
    findings: 18,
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
  "apps/server/scripts/demo-seed/seed-sales.dated.test.ts": {
    reason: "Spanish operation description in the dated demo sale",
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
    reason: "Spanish table label and side selection prompt in the demo",
    findings: 2,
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
  "apps/server/src/testing/deferred-close-fixture.ts": {
    reason: VERIFACTU_NAMES,
    findings: 10,
  },
  "apps/server/src/testing/dormant-contract.ts": {
    reason: "Veri*Factu software and installation identifiers",
    findings: 4,
  },
  "apps/server/src/testing/order-venue.ts": {
    reason: "loose sale label checked by the order and transaction receipt suites",
    findings: 2,
  },
  "apps/server/src/testing/party-venue.ts": {
    reason: "beer lookup key used by party and device tests and its Spanish receipt name",
    findings: 2,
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
  "packages/bookings/src/dashboard/booking-form.validation.test.ts": {
    reason: "Spanish booking validation messages",
    findings: 3,
  },
  "packages/dashboard-kit/src/alert-messages.test.ts": {
    reason: "translated alert fallback and localised time zone names",
    findings: 3,
  },
  "packages/dashboard-kit/src/date-format.test.ts": {
    reason: "Spanish dates and Spanish and Catalan time zone names",
    findings: 3,
  },
  "packages/dashboard-kit/src/table-strings.test.ts": {
    reason: "Spanish empty table message and locale fallback",
    findings: 3,
  },
  "packages/layouts/src/theme-store.test.ts": {
    reason: "accented case folding and Unicode normalisation of layout names",
    findings: 5,
  },
  "packages/module/src/personal-data.test.ts": {
    reason: "non-ASCII export filename rejection",
    findings: 1,
  },
  "packages/ui/src/components/wt-combobox.test.ts": {
    reason: "accent-insensitive search and Spanish alphabetical order",
    findings: 14,
  },
  "apps/server/src/upgrade-sale.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 3,
  },
  "packages/country-packs/src/registry.test.ts": {
    reason: "regional names and language labels in their own languages",
    findings: 13,
  },
  "packages/country-packs/src/starter-languages.test.ts": {
    reason: "starter languages for a Galician province",
    findings: 2,
  },
  "packages/db/src/configuration-transfer.test.ts": {
    reason: "five-character table names containing a multibyte letter",
    findings: 1,
  },
  "packages/db/src/table-short-names.test.ts": {
    reason: "lowercase keys for accented table names",
    findings: 3,
  },
  "packages/identity/src/fold.test.ts": {
    reason: "case folding and canonical equivalence of accented names",
    findings: 8,
  },
  "packages/identity/src/persons.accented-case.test.ts": {
    reason: "accented names and email addresses in uniqueness checks",
    findings: 14,
  },
  "packages/media/src/dashboard/image-library.files.test.ts": {
    reason: "capitalising the accented initial of an uploaded filename",
    findings: 1,
  },
  "packages/media/src/dashboard/image-library.test.ts": {
    reason: "Spanish upload refusals and localised language names",
    findings: 4,
  },
  "packages/media/src/dashboard/image-picker.test.ts": {
    reason: "the Spanish image library navigation label",
    findings: 1,
  },
  "packages/media/src/images.test.ts": {
    reason: "accent-insensitive image search and ordering",
    findings: 3,
  },
  "packages/menu/src/configuration-transfer.test.ts": {
    reason: "size limits on multibyte configuration fields",
    findings: 2,
  },
  "packages/menu/src/content-suggestion-collect.job.test.ts": {
    reason: "suggestion job byte limits with multibyte content",
    findings: 3,
  },
  "packages/menu/src/content-translation-pages.test.ts": {
    reason: "accent-insensitive search across translation pages",
    findings: 2,
  },
  "packages/menu/src/content-translation-save.test.ts": {
    reason: "UTF-8 byte limits for saved translations and their batches",
    findings: 5,
  },
  "packages/menu/src/content-translations.test.ts": {
    reason: "multibyte translation length and whitespace boundaries",
    findings: 3,
  },
  "packages/menu/src/menu-names.test.ts": {
    reason: "accented menu name equivalence and distinct spellings",
    findings: 7,
  },
  "packages/menu/src/name-uniqueness.test.ts": {
    reason: "normalisation and accent distinctions in name keys",
    findings: 4,
  },
  "packages/menu/src/optional-editor-maps.test.ts": {
    reason: "multibyte text beyond the editor map limit",
    findings: 1,
  },
  "packages/menu/src/optional-translations.test.ts": {
    reason: "multibyte text beyond the optional translation limit",
    findings: 1,
  },
  "packages/menu/src/product-editor.test.ts": {
    reason: "multibyte text beyond the product editor limit",
    findings: 1,
  },
  "packages/menu/src/product-name-key.db.test.ts": {
    reason: "case folding of accented product names in storage",
    findings: 3,
  },
  "packages/menu/src/provisioning.test.ts": {
    reason: "Galician content selection by province name",
    findings: 1,
  },
  "packages/menu/src/units.staff-identity.test.ts": {
    reason: "multibyte staff names at and above the unit name limit",
    findings: 3,
  },
  "packages/orders-sales/src/receipt-table.test.ts": {
    reason: "accented items must occupy character widths on weighed and ten-column lines",
    findings: 6,
  },
  "packages/orders-sales/test/full-invoice-fixture.ts": {
    reason: "Spanish invoice text and QR fields pinned by server email and paper byte checks",
    findings: 14,
  },
  "packages/payments-sumup/src/dashboard/sumup-connect-form.test.ts": {
    reason: "Spanish wording for a key covering multiple merchants",
    findings: 1,
  },
  "packages/printing/src/escpos.test.ts": {
    reason: "accented glyphs in printer output at two paper widths",
    findings: 4,
  },
  "packages/printing/src/raster-text.test.ts": {
    reason: "accented glyphs in raster bands at two paper widths",
    findings: 4,
  },
  "packages/printing/src/text.test.ts": {
    reason: "printable accented letters, punctuation and combining marks",
    findings: 4,
  },
  "packages/shared/src/capitalise.test.ts": {
    reason: "uppercasing Spanish language names with accented initials",
    findings: 4,
  },
  "packages/shared/src/compare-label-sort.test.ts": {
    reason: "stable sorting of names that differ in case and accents",
    findings: 2,
  },
  "packages/shared/src/compare-labels.test.ts": {
    reason: "English and Spanish ordering of accented names and the Spanish letter after N",
    findings: 7,
  },
  "packages/shared/src/content-languages.test.ts": {
    reason: "localised language names and their capitalisation",
    findings: 6,
  },
  "packages/shared/src/email.test.ts": {
    reason: "acceptance of an email address with a non-ASCII local part",
    findings: 1,
  },
  "packages/shared/src/index.test.ts": {
    reason: "accent folding through the public search exports",
    findings: 2,
  },
  "packages/shared/src/locales.test.ts": {
    reason: "the Spanish locale's native name",
    findings: 1,
  },
  "packages/shared/src/source-comments.test.ts": {
    reason: "accented identifier characters when distinguishing division from a regular expression",
    findings: 2,
  },
  "packages/shared/src/station-names.test.ts": {
    reason: "Spanish ordering of station names with accented initials",
    findings: 2,
  },
  "packages/shared/src/table-short-name.test.ts": {
    reason: "shortening composed and decomposed accented names",
    findings: 4,
  },
  "packages/shared/src/text-search.test.ts": {
    reason: "accent folding in search terms, matches and rankings",
    findings: 18,
  },
  "packages/staffing/src/dashboard/open-slots-menu.test.ts": {
    reason: "Spanish open shift labels and projected hours",
    findings: 3,
  },
  "packages/staffing/src/dashboard/role-initials.test.ts": {
    reason: "initials from accented and decomposed letters",
    findings: 3,
  },
  "packages/staffing/src/dashboard/rota-view.test.ts": {
    reason: "the Spanish rota message about adding staff",
    findings: 1,
  },
  "packages/staffing/src/dashboard/staff-role-dialog.test.ts": {
    reason: "Spanish role dialog headings and partial save notices",
    findings: 2,
  },
  "packages/staffing/src/dashboard/staff-roles-screen.test.ts": {
    reason: "Spanish role summaries and deletion warnings",
    findings: 4,
  },
  "packages/staffing/src/dashboard/staffing-grid.test.ts": {
    reason: "the Spanish accessible name of the staffing stepper",
    findings: 1,
  },
  "packages/staffing/src/dashboard/staffing-month.test.ts": {
    reason: "Spanish dates and special day descriptions",
    findings: 4,
  },
  "packages/staffing/src/dashboard/staffing-season-painter.test.ts": {
    reason: "Spanish season staffing instructions and actions",
    findings: 7,
  },
  "packages/staffing/src/dashboard/staffing-special-day-painter.test.ts": {
    reason: "Spanish special day edits and discarded changes",
    findings: 8,
  },
  "packages/staffing/src/dashboard/strings.test.ts": {
    reason: "Spanish staffing catalogue wording and plural forms",
    findings: 9,
  },
  "packages/staffing/src/paint.test.ts": {
    reason: "accented station names must sort before later unaccented letters",
    findings: 2,
  },
  "packages/staffing/src/staff-roles.test.ts": {
    reason: "holder ordering with mixed case and accented names",
    findings: 2,
  },
  "packages/store/src/search-function.test.ts": {
    reason: "accent-insensitive database search in both directions",
    findings: 2,
  },
  "packages/ui-core/src/theme/names.test.ts": {
    reason: "a decomposed accent at the theme name length limit",
    findings: 1,
  },
  "packages/ui/src/components/wt-colour-chooser.test.ts": {
    reason: "Spanish colour names in the chooser",
    findings: 3,
  },
  "packages/ui/src/components/wt-data-table.test.ts": {
    reason: "matching an accented drink name with an unaccented search term",
    findings: 1,
  },
  "packages/ui/src/components/wt-language-chooser.a11y.test.ts": {
    reason: "native language names in the accessible picker",
    findings: 1,
  },
  "packages/ui/src/components/wt-language-chooser.test.ts": {
    reason: "native and translated names in the language picker",
    findings: 19,
  },
  "packages/ui/src/components/wt-relative-time.test.ts": {
    reason: "Galician and Spanish relative time formats",
    findings: 3,
  },
  "packages/ui/src/components/wt-segmented-control.test.ts": {
    reason: "word wrapping at fixed widths with the Spanish profile labels",
    findings: 3,
  },
  "packages/ui/src/components/wt-unsaved-changes.a11y.test.ts": {
    reason: "accessibility with English and Spanish discard prompts",
    findings: 1,
  },
  "packages/ui/src/components/wt-unsaved-changes.integration.test.ts": {
    reason: "focus and draft retention with English and Spanish discard prompts",
    findings: 1,
  },
  "packages/ui/src/nutrition-icons.a11y.test.ts": {
    reason: "English and Spanish allergen labels beside the icons",
    findings: 4,
  },
  "packages/ui/src/url-state.test.ts": {
    reason: "round-tripping non-ASCII text in URL state",
    findings: 1,
  },
  "packages/shared/src/locales.ts": {
    reason: "a language's own name in the language picker",
    findings: 1,
  },
  "packages/identity/src/passkey-providers.ts": {
    reason: "a passkey provider's own product name",
    findings: 1,
  },
  "apps/server/src/log-personal-data.ts": {
    reason: "AEAT's wire field name `idEmisorFactura`",
    findings: 2,
  },
  "apps/server/scripts/receipt-look.ts": { reason: "AEAT's QR address parameters", findings: 2 },
  "apps/server/scripts/bench/grow-fiscal.ts": {
    reason: VERIFACTU_NAMES,
    findings: 65,
  },
  "apps/server/scripts/bench/grow-fiscal.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 17,
  },
  "apps/server/scripts/bench/measure.ts": {
    reason: VERIFACTU_NAMES,
    findings: 1,
  },
  "apps/server/scripts/bench/trading-day.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 6,
  },
  "apps/server/src/attendance-email.test.ts": {
    reason: "checks Spanish clock-in and clock-out email wording",
    findings: 6,
  },
  "apps/server/src/attendance-export-api.test.ts": {
    reason: "checks the Spanish worksheet title and exported names with accents",
    findings: 8,
  },
  "apps/server/src/attendance-export-pdf.test.ts": {
    reason: "checks translated headings, pagination and accented characters in exported PDFs",
    findings: 18,
  },
  "apps/server/src/attendance-export-xlsx.test.ts": {
    reason: "checks that the workbook preserves accented names and text",
    findings: 2,
  },
  "apps/server/src/attendance-rota.test.ts": {
    reason: "imports and seeds the Spanish workforce module’s convenioConfig table",
    findings: 2,
  },
  "apps/server/src/floor-today-name.test.ts": {
    reason: "checks case folding and normalization of accented table names",
    findings: 7,
  },
  "apps/server/src/order-creation-zone.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 2,
  },
  "apps/server/src/orders-api.test.ts": {
    reason: "checks the table label prefix from the shared bill venue",
    findings: 1,
  },
  "apps/server/src/orders-list.test.ts": {
    reason: "checks the shared table label prefix and accent-insensitive name search",
    findings: 3,
  },
  "apps/server/src/party-bill-actions.test.ts": {
    reason: "checks the printed Spanish order label and reads the Veri*Factu total column",
    findings: 3,
  },
  "apps/server/src/report-api.categories.test.ts": {
    reason: "checks the Spanish heading on the printed category report",
    findings: 1,
  },
  "apps/server/src/zone-bill-payment-boundaries.test.ts": {
    reason: ZONE_RECORD_NAMES,
    findings: 16,
  },
  "apps/server/src/zone-core-capabilities.test.ts": {
    reason: ZONE_RECORD_NAMES,
    findings: 56,
  },
  "apps/server/src/zone-economic-boundaries.test.ts": {
    reason: ZONE_RECORD_NAMES,
    findings: 6,
  },
  "apps/server/src/zone-preservation.restore.test.ts": {
    reason: ZONE_RECORD_NAMES,
    findings: 35,
  },
  "apps/server/src/zone-preservation.test.ts": {
    reason: ZONE_RECORD_NAMES,
    findings: 48,
  },
  "apps/server/src/zone-script-callers.test.ts": {
    reason: ZONE_RECORD_NAMES,
    findings: 26,
  },
  "apps/server/src/bill-reopen-close-first.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 4,
  },
  "apps/server/src/first-setup-start-again-hour.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 1,
  },
  "apps/server/src/guide-box-word.test.ts": {
    reason:
      "gives a Spanish example of what the box-word check misses and matches the Spanish bucket name field",
    findings: 2,
  },
  "apps/server/src/bill-reopen-full-invoice-close.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 4,
  },
  "apps/server/src/invoice-corrections.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 4,
  },
  "apps/server/src/move-bill.dining.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 6,
  },
  "apps/server/src/reissue-corrections.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 14,
  },
  "apps/server/src/tax-office-list.kinds.e2e.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 11,
  },
  "apps/server/src/return-records.real.test.ts": {
    reason: VERIFACTU_NAMES,
    findings: 88,
  },
  "apps/server/src/testing/later-sale-date-fixture.ts": {
    reason: VERIFACTU_NAMES,
    findings: 5,
  },
  "apps/server/src/testing/stream-loop-scenario.ts": {
    reason: VERIFACTU_NAMES,
    findings: 18,
  },
  "apps/till/src/state/bill-unsent.test.ts": { reason: SPANISH_SCREEN_WORDING, findings: 1 },
  "apps/till/src/till-app-boot-and-counter.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 13,
  },
  "apps/till/src/till-app-chain-handed-over.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 9,
  },
  "apps/till/src/till-app-counter-adjustments.test.ts": {
    reason:
      "checks the Spanish, Catalan and Valencian wording when the station may have received the order",
    findings: 5,
  },
  "apps/till/src/till-app-late-send.test.ts": { reason: SPANISH_SCREEN_WORDING, findings: 2 },
  "apps/till/src/till-app-menu-timetable.test.ts": { reason: SPANISH_SCREEN_WORDING, findings: 2 },
  "apps/till/src/till-app-move-dishes.test.ts": { reason: SPANISH_SCREEN_WORDING, findings: 4 },
  "apps/till/src/till-app.a11y.test.ts": { reason: SPANISH_SCREEN_WORDING, findings: 2 },
  "apps/till/src/till-app.test.ts": { reason: SPANISH_SCREEN_WORDING, findings: 2 },
  "apps/till/src/state/printer-order.test.ts": { reason: ACCENTED_INPUTS, findings: 6 },
  "packages/venue-service/src/configuration-transfer.test.ts": {
    reason: REAL_HOLIDAY_NAMES,
    findings: 2,
  },
  "packages/venue-service/src/dashboard/add-dates-calendar.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/calendar-day-names.test.ts": {
    reason: REAL_HOLIDAY_NAMES,
    findings: 2,
  },
  "packages/venue-service/src/dashboard/clock-change-conflict.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 3,
  },
  "packages/venue-service/src/dashboard/department-settings.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/departments-list-readiness.a11y.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/floor-plan-set-delete-dialog.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/floor-plan-set-dialog.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/opening-hours-day.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 2,
  },
  "packages/venue-service/src/dashboard/opening-hours-month.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/opening-hours-screen.test.ts": {
    reason: "a time-zone name (Pacific/Pago_Pago) and a Spanish catalogue the test supplies",
    findings: 6,
  },
  "packages/venue-service/src/dashboard/opening-hours-week.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/opening-hours-year.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 3,
  },
  "packages/venue-service/src/dashboard/paint-grid.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/painter-frame.test.ts": {
    reason: "a long Spanish season name the Spanish-language bar must fit",
    findings: 1,
  },
  "packages/venue-service/src/dashboard/periods-list.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/prep-stations-screen.a11y.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 3,
  },
  "packages/venue-service/src/dashboard/prep-stations-screen.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/routing-cell-editor.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/routing-grid-model.test.ts": {
    reason: ACCENTED_INPUTS,
    findings: 20,
  },
  "packages/venue-service/src/dashboard/routing-grid.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 5,
  },
  "packages/venue-service/src/dashboard/season-painter.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 2,
  },
  "packages/venue-service/src/dashboard/service-delete-copy.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 35,
  },
  "packages/venue-service/src/dashboard/service-edit-dialog.legacy.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 5,
  },
  "packages/venue-service/src/dashboard/special-day-painter.paint.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/special-day-painter.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 2,
  },
  "packages/venue-service/src/dashboard/station-show.test.ts": {
    reason: ACCENTED_INPUTS,
    findings: 4,
  },
  "packages/venue-service/src/dashboard/station-table.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/strings.test.ts": {
    reason: "checks that Spanish calls a menu a carta, never a menú",
    findings: 2,
  },
  "packages/venue-service/src/dashboard/venue-operations-loader.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/dashboard/week-rows.test.ts": {
    reason: SPANISH_SCREEN_WORDING,
    findings: 1,
  },
  "packages/venue-service/src/department-receipts.test.ts": {
    reason: "receipt text the test stores per language (Catalan and Spanish)",
    findings: 8,
  },
  "packages/venue-service/src/holidays-routes.test.ts": { reason: REAL_HOLIDAY_NAMES, findings: 1 },
  "packages/venue-service/src/holidays.test.ts": {
    reason:
      "a real Spanish province alias (Lérida) and an accented invented city the holiday-area choice must keep apart",
    findings: 3,
  },
  "packages/venue-service/src/kitchen-screens.test.ts": { reason: ACCENTED_INPUTS, findings: 1 },
  "packages/venue-service/src/opening-hours-calendar.test.ts": {
    reason: REAL_HOLIDAY_NAMES,
    findings: 1,
  },
  "packages/venue-service/src/order-kitchen-notes.test.ts": {
    reason: ACCENTED_INPUTS,
    findings: 2,
  },
  "packages/venue-service/src/routing-store.test.ts": { reason: ACCENTED_INPUTS, findings: 2 },
  "packages/venue-service/src/station-times.test.ts": { reason: ACCENTED_INPUTS, findings: 4 },
  "packages/workforce/src/hours-ui/attendance-questions.test.ts": {
    reason: "Spanish shift wording, including singular and plural hours in filled messages",
    findings: 21,
  },
};

/** There is deliberately no list of forgiven words: if a column's name needs one, rename the column. */

/**
 * The guard's BASE list: generic Spanish a generic package might reach for, owned by no module.
 * Every domain term lives on its module's `vocabulary` seat instead (`FISCAL_VOCABULARY` in
 * packages/fiscal-verifactu, `WORKFORCE_ES_VOCABULARY` in packages/workforce-es); the root suite
 * assembles the forbidden set with `@waitron/module`'s `forbiddenVocabulary` and asserts this list
 * and the module declarations are DISJOINT — a word has one declaring home, so a fiscal term added
 * here is a failing test, not a second copy. Add a term here only if no module owns it.
 * `estado`/`estados` and `tipo`/`tipos` stay here although fiscal columns spell them: they are
 * generic Spanish for *state* and *kind* that any package might reach for; a fiscal column of the
 * same spelling is coincidence, not ownership.
 *
 * Singular and plural are listed separately and nothing is stemmed — stemming `series` to `serie`
 * would fire on `invoice_series`, which is in the naming contract. Words identical in both
 * languages are deliberately absent: total, base, local/locale, error, real, id. All appear in the
 * naming contract, and a guard that fires on `sales.total` on day one is a guard that gets deleted
 * on day two. `nif` is absent for the same reason — an acronym for a legal
 * identifier, not vocabulary.
 */
export const SPANISH_WORDS: ReadonlySet<string> = new Set([
  // POS vocabulary a generic package might reach for
  "venta",
  "ventas",
  "pedido",
  "pedidos",
  "linea",
  "lineas",
  "cantidad",
  "precio",
  "precios",
  "pago",
  "pagos",
  "cobro",
  "cobros",
  "mesa",
  "mesas",
  "caja",
  "cajas",
  "estado",
  "estados",
  "tipo",
  "tipos",
  "descripcion",
  "descripciones",
]);

export interface Violation {
  line: number;
  word: string;
  text: string;
}

/** The file's text, or `undefined` when it holds a NUL byte and so is binary. */
export function readText(file: string): string | undefined {
  const bytes = readFileSync(file);
  return bytes.includes(0) ? undefined : bytes.toString("utf8");
}

/**
 * Blanks `«…»` guillemet quotes with equal-width whitespace, preserving newlines and line numbers.
 * A verbatim regulatory quote is the source's own words (CLAUDE.md §1) and is left out of the scan.
 * Run on the WHOLE source so a quote that wraps across lines — a citation split over a block comment
 * or successive `//` lines, e.g. `core/record-correction.ts` — is blanked as one span.
 */
function blankGuillemets(source: string): string {
  return source.replace(/«[^»]*»/g, (match) => match.replace(/[^\n]/g, " "));
}

/**
 * Blanks `` `…` `` backtick citations with equal-width whitespace. Applied ONLY to comment text: a
 * backticked term cites a specific identifier, wire-protocol field or owned term (a quotation of a
 * name), so it is exempt. It is NEVER applied to code — there a backtick opens a TEMPLATE LITERAL,
 * such as `` sql`… estado` ``, which the guard exists to catch.
 */
function blankBackticks(comment: string): string {
  return comment.replace(/`[^`]*`/g, (match) => match.replace(/[^\n]/g, " "));
}

/**
 * Splits a line into lowercase, unaccented word tokens.
 *
 * Whole tokens, never substrings: `series` must not match `serie`, `imported`
 * must not match `importe`, `delta` must not match `alta`. Accents are removed
 * via NFD so `anulación` and `anulacion` are the same token — and `ñ`
 * decomposes to `n`, so `año` reads as `ano`.
 *
 * camelCase and PascalCase are split, including the acronym boundary in
 * `IDFactura`, so `ultimaHuella` and `ultima_huella` tokenise identically.
 */
function tokenise(line: string): string[] {
  return line
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

/**
 * Every token of `words` in `source`, in order, with its line. Comments are found by `mapComments`,
 * whose wrong guesses about a `/` can hide a word in code on a later line, or report a cited word in
 * a comment. `words` is REQUIRED with no default,
 * so no caller can silently narrow to the base list: the root suite passes the assembled set
 * (`forbiddenVocabulary`), a package-local caller passes whatever it can legitimately know.
 */
export function findSpanish(source: string, words: ReadonlySet<string>): Violation[] {
  const violations: Violation[] = [];
  const originalLines = source.split("\n");
  prepareLines(source).forEach((line, index) => {
    for (const token of tokenise(line)) {
      if (words.has(token)) {
        violations.push({ line: index + 1, word: token, text: originalLines[index]!.trim() });
      }
    }
  });
  return violations;
}

/** The source split into lines, with quotes and comment citations blanked to equal width. */
function prepareLines(source: string): string[] {
  return mapComments(blankGuillemets(source), blankBackticks).split("\n");
}

const ACCENTED = /[áéíóúñÁÉÍÓÚÑ¿¡àèòçÀÈÒÇüÜ]/;

/**
 * Every line of `source` holding one of the accented letters or inverted marks Spanish and Catalan
 * use, outside the same quotes and comment citations `findSpanish` skips; `word` is the first one.
 */
export function findAccented(source: string): Violation[] {
  const originalLines = source.split("\n");
  return prepareLines(source).flatMap((line, index) => {
    const letter = ACCENTED.exec(line.normalize("NFC"))?.[0];
    return letter === undefined
      ? []
      : [{ line: index + 1, word: letter, text: originalLines[index]!.trim() }];
  });
}

export function englishFindings(source: string, words: ReadonlySet<string>): Violation[] {
  return [...findSpanish(source, words), ...findAccented(source)];
}

export function englishFileProblems(
  path: string,
  source: string,
  words: ReadonlySet<string>,
  stillToClean: boolean,
): string[] {
  const findings = englishFindings(source, words);
  const keep = KEEPS_NON_ENGLISH[path];
  if (keep !== undefined && findings.length === keep.findings) return [];

  if (keep === undefined && stillToClean) {
    return findings.length > 0
      ? []
      : [
          `${path}: remove the clean file from scripts/english-only-still-to-clean.ts and lower STILL_TO_CLEAN_COUNT in scripts/english-only.test.ts.`,
        ];
  }

  const details = findings.map(({ line, word, text }) => `${path}:${line}: ${word} — ${text}`);
  if (keep !== undefined) {
    return [
      ...details,
      `${path}: expected ${keep.findings} finding(s), found ${findings.length}. Clean new text or update the keep in packages/db/src/english-only.ts. Remove the keep when no findings remain.`,
    ];
  }

  return details.length === 0
    ? []
    : [
        ...details,
        `${path}: Use English in this file or move translated text to its translation home. For required non-English text, see KEEPS_NON_ENGLISH in packages/db/src/english-only.ts.`,
      ];
}
