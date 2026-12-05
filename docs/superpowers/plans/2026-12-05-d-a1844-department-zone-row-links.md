# A1844 · Department and zone row links

Open a department or zone alongside its list from any part of the row that opens it today. A new
tab shows the same editor over the list. An ordinary click opens in place, and Back closes it.
[Owner’s answers](../specs/2026-12-04-items-open-as-links-design.md) §§1–2 and 4.1–4.3.
The [owner’s note on #5094](https://github.com/clintongormley/waitron/pull/5094#issuecomment-7407542884)
records the new-tab decision. The watcher’s 5 December 16:22 note quotes the owner’s agreement to
the six points.

- Share the click activator and pinned opener in `wt-data-table.ts` and `row-activate.ts`. A tree
  row with `rowActivation: "click"` uses `rowHref` in its first eligible cell and in clickable pinned
  space. Keep branch toggles, button fallback and child controls. Pass `rowLinkDraggable` to both
  link surfaces, including pinned space on flat tables that already turn off row link drag. Factor
  out the two copies of the click button to stay under the 3,500-line cap (3,494 lines at the base).
- In `packages/venue-service/src/dashboard/departments-list.ts`, replace the two inner name links
  with text and use the existing `/venue-operations/department/:id` and
  `/venue-operations/department/:id/view/zones/zone/:id` addresses with `encodePathSegment`. Keep
  name wrapping, Edit in the row menu and the zone handle’s pointer, touch and keyboard controls.
  Set `rowLinkDraggable` to false and leave the browser’s link menu available outside the handle.
- Move `DialogEntryHistory` and its tests to `@waitron/ui`, keeping the existing Dashboard import
  as a re-export. In `venue-departments-shell.ts`, use the helper to record the entry from the list
  and any department tab steps pushed after it. Use the existing guarded writes and preserve Back
  between tabs. Close from an editor opened on the list goes back over its owned steps to that list.
  Close from a directly loaded address clears `department`, `view` and `zone` in place. Focus the
  named link after a row open and the menu trigger after a menu open, on accepted Back or Close.
  Pass the row origin through the existing open events and clear it after returning focus. Refresh
  after Save once the list route is accepted, as with the existing address write.
- Resolve targets against the loaded venue model. If the same active zone moved to another active
  department, replace the stale address with its current address. If the item is gone or inactive,
  clear its address and keep a list notice until the next valid open or Add. Reuse
  `venue.department_not_found` and add a zone string in `strings.ts`. Keep the existing dismissal
  and focus path when a live refresh removes an open editor and show the same notice there.
- Run the new Chromium cases before implementation. In UI’s `wt-data-table.head-and-cells.test.ts`,
  check the named child link, pinned address, slight mouse movement on both surfaces and branch
  toggles. In `dialog-entry-history.test.ts`, check Close over owned steps and the direct-entry case.
  In Venue Service, run `departments-list{,.a11y,-readiness.a11y}.test.ts`,
  `departments-zones-{shell,drag}.test.ts`, `venue-departments-shell{,.actions,.unsaved}.test.ts`
  and `venue-navigation.test.ts`. Check row and menu opens followed by Back or Close, a direct
  close, and Close after a tab change. Replace the old assertions that retain missing or stale
  addresses with notice and redirect checks. Update name selectors and keep the drag and draft
  assertions. Run UI’s tree keyboard suite and the existing Dashboard history consumers’ checks.
- Check a real new tab in the Lane D demo. Confirm the zone handle still
  reorders with mouse and touch input. Show the list in English and Spanish, light and dark, at
  1440 and 390. Update `docs/developers/design-system.md`, `docs/backlog.md` and the Departments and
  zones instructions in `apps/server/src/guide/{en,es}/table-service.md`.

About 145–200 new production lines, 95–145 new test lines, and 15 documentation lines beyond this
plan, plus the move of the 58-line history helper and its tests. Periods and the other tree tables
follow separately. The screen still uses `venue.configure` and the existing venue model. Run both
Claude branch reviews for the shared change, then use the normal finish-branch and landing checks.
