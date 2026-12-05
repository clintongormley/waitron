# A1844 · Open Periods rows as links

Staff can open a saved period from any available part of its desktop row or phone card, including
in a new tab. The tab opens the current Periods editor, and Back after an ordinary open returns
to the list. This covers Periods from §5 of the [owner’s design](../specs/2026-12-04-items-open-as-links-design.md).
The 5 December 01:12 watcher note applies to these rows, which have no reorder gesture.

## Build and check

- [ ] In `packages/venue-service/src/dashboard/periods-list.test.ts`, extend the existing row and
      phone cases. Check that the enabled desktop row and the phone card each have one named link to
      `/periods/period/p1`, including the phone card’s non-control area. Keep the department headings,
      viewer, pinned Edit/Delete menu, Open in and Set hours checks. Use a real pointer with slight
      movement on a row. Check one push and Back returning to the list and the row link. Add missing
      and view-only notice assertions to the existing direct address cases in
      `periods-list.editing.test.ts`. Run the cases before changing the screen and record their failures.
- [ ] In `periods-list.ts`, set the desktop table’s `rowHref` to `periodPath(row.id)` for editable
      period rows and turn off native link dragging. Reuse the UI row activator for the phone card so
      blank space has the same destination. Remove the phone card’s click delegation, keep the name as
      text and keep its menu, Set hours and Open in controls above the link in `periods-list.styles.ts`.
      The existing `edit` and guarded URL write still open the page. Return focus to the visible row
      link after Back if that row opened the editor. Keep the existing Cancel/Save address replacement
      and draft checks. Add unavailable and view-only list notices to `strings.ts` and show them when the
      existing direct-address resolution clears a saved period address. Preserve the query on that write.
- [ ] Re-run the changed tests and `periods-list.{unsaved,a11y,delete}.test.ts` in `@waitron/venue-service`.
      Run Dashboard’s Periods search and direct-entry cases and both packages’ scoped typechecks.
      Use the shared UI tests for the underlying link semantics. In Chromium, compare English and
      Spanish in both themes at 1440 and 390. Exercise an ordinary open, Back, modified and middle
      clicks, the browser link menu and the independent hours links. Add Periods to the A1844 backlog
      progress and the design system’s row link examples. Show pictures in the PR.

About 60–95 product lines and 50–85 test lines. Use the existing editor address, read, and write
permission. The other A1844 lists will have their own slices.
