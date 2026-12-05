# A1844 · Open Periods rows as links

Staff can open a saved period from its desktop row in the same or a new tab, as they can from its
phone name link today. The address shows the existing Periods editor. Back, Cancel and Save
return to the list after an ordinary open. After a copied address, Cancel or Save returns to the
list in that tab. This covers Periods from §5 of the [owner’s design](../specs/2026-12-04-items-open-as-links-design.md)
and uses the watcher’s 5 December 01:12 native link-drag rule.

## Build and check

- [ ] In `packages/venue-service/src/dashboard/periods-list.test.ts`, extend the existing row case
      to expect one `a.row-activate` with `/periods/period/p1` and no heading or viewer row link.
      Keep assertions for Edit/Delete and the independent hours links. In `periods-list.editing.test.ts`,
      extend the direct-entry refusals to check the list status, including a change to view-only during
      an edit. Replace the Save/Cancel history assertion with a check that a locally opened editor
      returns to the preceding list entry and a direct address clears in place. Check that Back,
      Save and Cancel return focus to the visible link when its row opened the editor. Run the new
      address, history and notice cases first and record why they fail.
- [ ] In `periods-list.ts`, set the shared table’s `rowHref` to `periodPath(row.id)` for editable
      period rows and turn off native link dragging. Keep the existing phone card and its name link.
      Use `DialogEntryHistory` with the `period` key for saved edits, whether opened by desktop row,
      phone or menu. Reuse guarded URL writes and the existing draft checks. Leave Add’s path in
      place. Show a `role="status"` list notice using `strings.ts` when a saved address is missing or
      view-only. A missing live item uses the same close path. Clear the notice on the next Add or
      successful edit, and keep an invalid Add address silent.
- [ ] Run the changed tests and `periods-list.{unsaved,a11y,delete}.test.ts` in `@waitron/venue-service`.
      Update the old button selectors in the Periods test files and
      `apps/dashboard/src/dashboard-app.search-modules.test.ts` while keeping the behavioral assertions.
      Run that Dashboard file’s `Periods|period link` selection and both scoped typechecks. In a
      Chromium row test, press, move a few pixels and release, and check the editor opens. Prove the
      case fails in a disposable copy with native drag enabled on the new link. Compare English and
      Spanish in both themes at 1440 and 390. Try Back, new-tab gestures, the browser link menu and the
      independent hours links. Add Periods to the A1844 backlog progress and the design system’s row
      link examples. Show pictures in the PR.

About 55–90 product lines and 60–95 test lines. Use the existing editor address, read, and write
permission. The other A1844 lists will have their own slices.
