# A1794 shared file downloads implementation plan

Use `superpowers:executing-plans` and test-driven development for this slice.

Staff can save the same files from the same actions, with their existing names and contents. Move
the Dashboard helper to `@waitron/ui` and share the code that starts a one-off download. This is
item 5 of the [design](../specs/2026-12-02-one-of-each-ui-design.md#a1794--consolidations-with-no-look-to-decide).
Keep file generation, refusal and retry behaviour in the caller. Leave image previews, rendered
links to retained files and the layout of the problem-report screens as they are.

- [ ] Add `no-restricted-syntax` in `eslint.config.js` for A1795 measure 3. Flag non-computed
  `.download =` assignments in production TypeScript under `apps/` and `packages/`, with the shared
  helper as the sole product exception. Observe ESLint naming the existing copies. After the move,
  pipe a one-line copy and the `view.download ===` comparison from
  `apps/server/src/restricted-page.ts` through ESLint with
  `--stdin --stdin-filename apps/dashboard/src/x.ts`. Expect the copy to fail and the comparison
  to pass. The rule misses computed names, object copies, attribute calls, markup and scripts inside strings.
- [ ] In `packages/ui/src/save-file.test.ts`, check that saving a Blob clicks once under the given
  name and revokes its exact URL. If the click throws, assert that the same error reaches the caller
  and the URL is revoked. For a supplied URL, assert `href`, the filename and no revocation. Check
  that an attached link is removed after the click and the default link remains detached.
  This file owns the single click, filename, temporary link cleanup, error propagation and page
  attachment checks. Keep callers' existing download assertions. Run the test and expect a
  missing shared module before moving `apps/dashboard/src/save-file.ts`.
- [ ] Export `saveFile(blob: Blob, name: string, parent?: HTMLElement): void` and
  `saveFileUrl(url: string, name: string, parent?: HTMLElement): void` from `packages/ui/src/save-file.ts`
  and `index.ts`. Share the anchor click and pass `document.body` only where the old path attached
  its link. Dashboard has a document click handler that can cancel a click (`tree-drag.ts:278–284`).
  Use the Blob form for synchronous cleanup and the URL form when the caller owns the URL lifetime.
- [ ] Move existing Dashboard helper imports in `product-takeaway-vat-actions.ts`, `product-editor-vat.ts`
  and `profile-screen.ts`. Use the Blob form in Dashboard's `backup-screen.ts`, `staff-screen.ts`,
  `servers-screen.ts`, `dashboard-sales-screen.ts`, `vat-return-screen.ts`, `order-detail-dialog.ts`
  and `invoice-customer-dialog.ts`, VeriFactu's `dashboard/fiscal-filing-screen.ts`, and the three
  apps' `problem-report.ts` files (with `document.body`). Use it in Dashboard's
  `attendance-export-dialog.ts` too and remove its URL field and synchronous cleanup. Keep the
  click inside each caller's current error handling.
- [ ] Use the URL form in Dashboard's `tax-office-screen.ts` blocked tab fallback and
  `tax-office-download.ts` (empty filename), UI's `wt-master-key-box.ts` (with
  `document.body`), and VeriFactu's `setup/first-fiscal-screen.ts` and `custodian/offline-app.ts`.
  Keep the existing URL cleanup with these callers and use the offline app's existing deep import style.
- [ ] Run the shared test and the existing download cases for the named callers, including
  `order-detail-dialog.delivery.test.ts`, the three problem-report suites and both VeriFactu browser
  suites. Run the unchanged huella, inmutabilidad, published-sale and till menu-refresh lane gates
  before the branch review.
- [ ] Add both exports to `scripts/shared-ui-users.test.ts` and `docs/developers/shared-pieces.md`.
  Remove the download clause from A1794 in `docs/backlog.md`. Take one signed branch through
  finish-branch, with two Claude run-it reads for the shared package contract, and current-head CI.

Estimate about 75 added and 130 removed product lines, 65 added test and guard lines, and 5 catalogue
and backlog lines. One pull request.
