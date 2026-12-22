/**
 * Files that held non-English text on 2026-11-10 and that nobody has yet cleaned or judged to need
 * it. Delete a path when its file is clean: `scripts/english-only.test.ts` fails until you do, and
 * until `STILL_TO_CLEAN_COUNT` there is lowered to match. Never add one; clean the file instead. The
 * count stops the list growing, not a swap of one entry for another. A renamed or moved file's entry
 * follows it. A translation file is cleaned by moving it into an `i18n` folder. A file judged to need its text moves to `KEEPS_NON_ENGLISH` in
 * `packages/db/src/english-only.ts`, or the area file it spreads in, with its reason and its number of findings.
 */
export const STILL_TO_CLEAN: readonly string[] = [
  "apps/server/src/receipt-document.test.ts",
  "apps/server/src/receipt-language.test.ts",
  "apps/server/src/receipt-ticket.test.ts",
  "apps/server/src/restore-fiscal-e2e.test.ts",
  "apps/server/src/till-api.fiscal-sale-paths.test.ts",
  "apps/server/src/till-api.receipt.test.ts",
  "apps/setup/src/first-setup-session.test.ts",
  "apps/setup/src/screens/done-screen.test.ts",
  "apps/setup/src/screens/initial-owner-strings.ts",
  "apps/setup/src/screens/initial-setup-strings.ts",
  "apps/setup/src/screens/recovery-allocation.test.ts",
  "apps/setup/src/screens/recovery-copy-identity.a11y.test.ts",
  "apps/setup/src/screens/recovery-handover.test.ts",
  "apps/setup/src/screens/recovery-hour.test.ts",
  "apps/setup/src/screens/recovery-key-fields.test.ts",
  "apps/setup/src/setup-app-first-fiscal.a11y.test.ts",
  "apps/setup/src/setup-app-first-fiscal.test.ts",
  "apps/setup/src/setup-app.test.ts",
  "apps/till/src/api/client.test.ts",
  "apps/till/src/screens/till-counter-screen.test.ts",
  "apps/till/src/screens/till-table-order-screen.table-menu.test.ts",
  "apps/till/src/till-app-adjustments.test.ts",
  "apps/till/src/till-app-bill-payments.test.ts",
  "apps/till/src/till-app-open-table.test.ts",
  "apps/till/src/till-app-parties.test.ts",
  "apps/till/src/till-app.pass-screen.test.ts",
  "apps/till/src/widgets/bill-pay-dialog.a11y.test.ts",
  "apps/till/src/widgets/bill-pay-dialog.test.ts",
  "apps/till/src/widgets/equipment-dialog.test.ts",
  "packages/provisioning/README.md",
  "packages/provisioning/src/cli.test.ts",
  "packages/provisioning/src/venue-apply.test.ts",
];
