# A1794 shared file downloads implementation plan

Use `superpowers:executing-plans` and test-driven development for this slice.

Staff can save the same files from the same actions, with their existing names and contents. Move
the Dashboard helper to `@waitron/ui` and share the code that starts a one-off download. This is
item 5 of the [design](../specs/2026-12-02-one-of-each-ui-design.md#a1794--consolidations-with-no-look-to-decide).
Keep file generation, refusal and retry behaviour in the caller. Leave image previews, rendered
links to retained files and the layout of the problem-report screens as they are.

- [ ] Add `scripts/shared-file-download.test.ts` for A1795 measure 3. Use the production TypeScript
  file selection in `scripts/shared-password-visibility.test.ts`. Flag direct `.download =`
  assignments outside `packages/ui/src/save-file.ts`. The guard reads text, so computed names,
  attribute calls and template markup are outside its scope. Observe the guard naming the current
  Dashboard copies, and prove a new direct copy fails in a disposable checkout after the move.
- [ ] In `packages/ui/src/save-file.test.ts`, check that saving a Blob clicks once under the given
  name and revokes its exact URL, including if the click throws. Check that the supplied-URL path
  preserves `href` and `download`, revokes nothing and removes a temporarily attached link.
  Run the test and expect a missing shared module before moving `apps/dashboard/src/save-file.ts`.
- [ ] Export `saveFile(blob: Blob, name: string, parent?: HTMLElement): void` and
  `saveFileUrl(url: string, name: string, parent?: HTMLElement): void` from `packages/ui/src/save-file.ts`
  and `index.ts`. Share the anchor click. Use `parent` only where the old path attached its anchor.
  Use the Blob form for synchronous cleanup and the URL form when the caller owns the URL lifetime.
- [ ] Move existing Dashboard helper imports in `product-takeaway-vat-actions.ts`, `product-editor-vat.ts`
  and `profile-screen.ts`. Use the Blob form in Dashboard's `backup-screen.ts`, `staff-screen.ts`,
  `servers-screen.ts`, `dashboard-sales-screen.ts`, `vat-return-screen.ts`, `order-detail-dialog.ts`
  and `invoice-customer-dialog.ts`, VeriFactu's `dashboard/fiscal-filing-screen.ts`, and the three
  apps' `problem-report.ts` files (with `document.body`). Keep the click inside their current error handling.
- [ ] Use the URL form in Dashboard's `attendance-export-dialog.ts`, `tax-office-screen.ts`'s blocked
  tab fallback and `tax-office-download.ts` (empty filename), UI's `wt-master-key-box.ts` (with
  `document.body`), and VeriFactu's `setup/first-fiscal-screen.ts` and `custodian/offline-app.ts`.
  Keep the existing URL cleanup with these callers and use the offline app's existing deep import style.
- [ ] Run the shared test and the existing download cases for the named callers, including
  `order-detail-dialog.delivery.test.ts`, the three problem-report suites and both VeriFactu browser
  suites. In a real Chromium download, check the suggested filename and bytes for a Blob with a
  non-ASCII filename and for an already prepared URL. Run the unchanged huella, inmutabilidad,
  published-sale and till menu-refresh lane gates before the branch review.
- [ ] Add both exports to `scripts/shared-ui-users.test.ts` and `docs/developers/shared-pieces.md`.
  Remove the download clause from A1794 in `docs/backlog.md`. Take one signed branch through
  finish-branch, with two Claude run-it reads for the shared package contract, and current-head CI.

Estimate about 75 added and 120 removed product lines, 95 added test and guard lines, and 5 catalogue
and backlog lines. One pull request.
