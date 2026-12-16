# A1844 · Open a card reader’s Details in another tab from ⋮

## Reuse search

- `rg -n 'itemEditLink|readerDetails|/payments/reader'` in `apps/dashboard/src` and
  `packages/ui/src` found the [equipment Edit link](2026-12-16-h-a1844-equipment-actions.md)
  beside the Details button in `widgets/reader-list-columns.ts:182–195`. Reuse
  `item-edit-link.ts` unchanged. Dashboard paths below start in `apps/dashboard/src/`.
- Extend the reader lookup and guarded history in `screens/payments-screen.ts:241–303`.
  `screens/printers-screen.ts:2888–2917` uses `DialogEntryHistory.writeStep` for another
  window on the same item. Reuse it with `UrlStateController`. Leave `screens/units-address.ts`
  to Units, where `view` identifies an item. Payments uses `view` for the list.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · [A1854 parts 1–2](../specs/2026-12-04-a1854-card-readers-design.md),
  approved 4 Dec 2026. Keep lists `r1`/`r2`, Details `r4` and menu `r5` with the
  [7 Dec phone rows](../../../DESIGN.md#list-rows) and 13 Dec correction (#5947).
  Keep Delete… last. Omit Pair again and Unpair.
- [A1844 §§2, 4, 6](../specs/2026-12-04-items-open-as-links-design.md), approved in words
  on 4 Dec, governs this [rollout](2026-12-04-d-a1844-dashboard-item-links.md).

## Pieces used

- Keep `wt-data-table.ts` for search, filters, loading, empty state and pinned actions,
  `wt-data-table-phone-row.ts` for phone rows and `wt-row-actions.ts` for ⋮ and `rowActionTail`
  (`packages/ui/src/components/`). Keep native link drag and long press on these non-reordering rows.
- Keep `widgets/reader-details-dialog.ts` with `wt-dialog.ts`, `widgets/status-dot.ts`,
  `reader-status.ts`, `date-utils.ts`’s `formatRecentMinute`, `i18n/equipment.ts`’s `holderText`
  and UI Core’s `wt-form-actions.ts` and `wt-button.ts` for Close and Check again.

## Build and checks

After Claude plan review and watcher clearance, start each step with failing checks in
`screens/payments-screen.search.test.ts` using `mountReaderApp`. Run
`pnpm --filter @waitron/dashboard exec vitest run <src/… files>`, see the missing link or
wrong window, then make the smallest change and rerun to green.

1. **“A copied link opens only Details and closes to the same view.”** Mount at
   `/payments/view/readers/reader/r%2F%2B/editor/details` with reader `r/+`. Check the name,
   remount and no Edit. For Close and Escape await `reader-details-close`, replacement with
   `/payments/view/readers` and heading focus. Add `editor: "editor"` after `reader`
   in `navigation.ts`’s `dashboardPath.children.payments` so `dashboard-app.ts` keeps it
   on rewrite. In `screens/payments-screen.ts` restore by id **and** window only on the
   readers surface. Use `#openDetails` for `"details"` and keep `reader-details-check` on `#checkDetails`.
   Reuse the editor key as Printers does for calibration. The row, Edit and `reader-setting-search.ts` keep the unsuffixed Edit address.
2. **“The Details link opens Details.”** Open ⋮ with `userEvent`. Click or press Enter on
   `a[data-test=details-r1]`. Check the translated label, `/payments/reader/r1/editor/details`,
   and Back restoring focus to ⋮. In
   `widgets/reader-list-columns.ts` slot `itemEditLink` directly with `payments.details`,
   `menu-details`, `disabled: context.busy` and the same test id. Pass the anchor through
   `onDetails` to `rowMenuTrigger`. Extend `#readerHref` via `ReaderListContext`, keeping
   `encodePathSegment` for view and id. Generalise `#editFromList` and `#requestedEdit` to
   both windows. Use `#readerHistory.writeStep(id, { editor }, { start: true })`
   with `"details"` or `null`. In `#clearReaderAddress` use `close(id, ["editor"])`
   once for either window, including removal and missing readers. Back and disconnect
   only tear down. Keep standalone opens outside `/payments`.
3. **“Forward waits for retry, then the displayed row opens Edit.”** Extend the failed-read
   case with Forward to Details while the list read is failing. In `#editFromList` skip
   the write only for the same id and window. Choosing Details opens it without a push.
   Choosing the row instead replaces the pending Details entry with Edit
   (`writeStep` with `replace: true`). Check the address and that Close returns to the list.
   Keep the existing Edit draft’s Back, Keep and Discard checks.
   Direct links wait for successful `listReaders`. Extend missing and live removal cases
   to check both address words clear and the list shows `payments.linked_reader_missing`
   via `list-refusal-actions.ts` or `reader.not_found` from `#readerGone`, respectively.
   In `screens/payments-screen.test.ts` extend “does nothing while a save is still finishing”
   for `aria-disabled`, blocked Details and recovery.

Rerun both files, `screens/payment-readers.unsaved.test.ts`, `screens/payments-screen.{delete,a11y}.test.ts`,
`dashboard-app.search-reader-settings.test.ts`, `widgets/reader-details-dialog{,.a11y}.test.ts`
and UI’s `item-edit-link.test.ts`, `wt-row-actions.test.ts` and `dialog-entry-history.test.ts`. Run
`scripts/product-file-size.test.ts` and the unchanged files required by Lane H’s queue under “The fiscal gates” and “Gate pointer”, `write-path.e2e.test.ts`,
`inmutabilidad.test.ts`, `till-api.sell-published.test.ts` (Review Focus 1/2) and
`till-app-menu-refresh.test.ts`. The shared item link and row action tests own disabled and modified clicks. Dialog entry history tests own Back, Forward and replacement. Payments checks the window, address, disabled state and focus. Show ⋮ and Details over the list
at 390 and 1024 px, English and Spanish, light and dark, in the PR and to Lane P. Keep images out of Git.

Update `apps/server/src/guide/{en,es}/card-readers.md` and remove only the Details gap from
`docs/backlog.md` A1844. Expect 55–85 added production lines and 95–145 test lines. Payments
starts at 2,537/2,750 (`wc -l`, `scripts/product-file-size-limits.json`). Leave the
`hardware.manage` gate, provider redirect, payment checks, APIs, other actions and Lane D’s screens alone.
