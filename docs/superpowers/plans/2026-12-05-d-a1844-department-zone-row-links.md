# A1844 · Department and zone row links

Open a department or zone alongside its list from any part of the row that opens it today. A new
tab shows the same editor over the list. An ordinary click opens in place, and Back closes it.
[Owner’s answers](../specs/2026-12-04-items-open-as-links-design.md) §§1–2 and 4.1–4.3.
The [owner’s note on #5094](https://github.com/clintongormley/waitron/pull/5094#issuecomment-7407542884)
records the new-tab decision. The watcher’s 5 December 16:22 note quotes the owner’s agreement to
the six points.

- Share click markup in `row-activate.ts` so `wt-data-table.ts` stays within its 3,500-line cap
  (3,494 lines at the base). A tree row with `rowActivation: "click"` uses `rowHref` in its first
  eligible cell and clickable pinned space. Preserve branch toggles, child controls, click bubbling
  on fallback buttons and the existing pinned link’s mouse-down behavior.
- In `packages/venue-service/src/dashboard/departments-list.ts`, replace the two inner name links
  with text and use the existing `/venue-operations/department/:id` and
  `/venue-operations/department/:id/view/zones/zone/:id` addresses with `encodePathSegment`. Keep
  name wrapping, Edit in the row menu and the zone handle’s pointer, touch and keyboard controls.
  Drop the link colour from the name and remove the unused `leftToBrowser` import. Set
  `rowLinkDraggable` to false and leave the browser’s link menu available outside the handle.
- Move `DialogEntryHistory` and its tests to `@waitron/ui`. Update the six Dashboard imports and
  keep their single-step behavior. Add `writeStep(id, changes, { start, replace })` for the venue
  shell. It writes the extra address words, including when `department` stays the same. An accepted
  open from the list starts the owned range. Accepted department tab and in-editor zone steps
  carry it forward. Close traverses that range back to the list. When there is no owned list step,
  Close clears `department`, `view` and `zone` in place, including after a tab change on a direct link.
  `venue-departments-shell.ts` uses the accepted-route callback for focus and the post-Save refresh.
  The row event identifies the row opener. Menu and Edit description keep the menu trigger.
- Resolve targets against the loaded venue model. Clear an unavailable address and keep its list
  notice until the next valid open or Add. Reuse `venue.department_not_found` and add one zone
  notice in `strings.ts` that also fits a zone no longer in the addressed department. When a live
  refresh removes the open editor, use the same Close history traversal and keep the notice on the
  list so Back does not reopen a deleted item. Keep the existing loading and read refusals.
- Run the new Chromium cases before implementation. In UI’s `wt-data-table.head-and-cells.test.ts`,
  check the named child link, pinned address, slight mouse movement on both surfaces and branch
  toggles. In `dialog-entry-history.test.ts`, use a local path fixture and check Close over owned
  steps, a refused write and the direct-entry case.
  In Venue Service, run `departments-list{,.a11y,-readiness.a11y}.test.ts`,
  `departments-zones-{shell,drag}.test.ts`, `venue-departments-shell{,.actions,.unsaved}.test.ts`
  and `venue-navigation.test.ts`. Check only this screen’s choices: list → department → tab →
  zone → Close, focus after opening from a row or menu, the list notice, and draft decisions.
  The helper covers Close after a tab change on a direct link. Replace the old assertions that
  retain missing addresses with list notice checks. Update name selectors and keep the drag and
  draft assertions. Run UI’s tree keyboard suite and the existing Dashboard history consumers’ checks.
- Check a real new tab in the Lane D demo. Confirm the zone handle still
  reorders with mouse and touch input. Show the list in English and Spanish, light and dark, at
  1440 and 390. Update `docs/developers/design-system.md`, `docs/backlog.md` and the Departments and
  zones instructions in `apps/server/src/guide/{en,es}/table-service.md`.

About 170–230 new production lines, 110–160 new test lines, and 15 documentation lines beyond this
plan, plus the move of the 58-line history helper and its tests. Periods and the other tree tables
follow separately. The screen still uses `venue.configure` and the existing venue model. Run both
Claude branch reviews for the shared change, then use the normal finish-branch and landing checks.
