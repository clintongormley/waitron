# A1844 · Department and zone row links

Open a department or zone alongside its list from any part of the row that opens it today. A new
tab shows the same editor over the list. An ordinary click opens in place, and Back closes it.
[Owner’s answers](../specs/2026-12-04-items-open-as-links-design.md) §§1–2 and 4.1–4.3.

- Share the existing link rendering between flat and tree rows in `wt-data-table.ts` and
  `row-activate.ts`. A tree row with `rowActivation: "click"` uses its `rowHref` in the first eligible
  cell and in clickable pinned space. Preserve branch toggles, button fallback and child controls.
  Reuse `rowLinkDraggable` for both link surfaces. Move the common markup out of the 3,500-line
  component as needed to keep it at or below its cap (3,494 lines at the base).
- In `packages/venue-service/src/dashboard/departments-list.ts`, replace the two inner name links
  with text and use the existing `/venue-operations/department/:id` and
  `/venue-operations/department/:id/view/zones/zone/:id` addresses with `encodePathSegment`. Keep
  Edit in the row menu. Keep the gripper’s pointer, touch and keyboard controls and let the rest of
  the row offer the browser’s link menu. Keep the existing in-place event handlers for plain clicks.
- In `venue-departments-shell.ts`, keep the existing guarded address writes. Return focus to the
  recreated row link after Back or Close from a row open, and to the menu trigger from a menu open.
  Keep the editor’s existing Close-to-list write, including for a tab opened from the address.
  After the venue model loads, a missing or inactive department or a zone no longer under that
  department returns to the list with a localized notice in `strings.ts`. Clear the item words by
  replacing the address. Preserve the existing read-failure display while the model is unavailable.
- Run the new Chromium cases before implementation. In UI’s `wt-data-table.head-and-cells.test.ts`,
  check one named link for a child row, the same address under the pinned cell and a working branch
  toggle. In Venue Service’s `departments-list.test.ts`, check department and zone targets and the
  existing gripper and independent actions. In `departments-zones-shell.test.ts`, check plain click
  then Back with focus, direct entry and close, a missing department and a zone moved to another
  department. Keep the assertions in `venue-departments-shell.actions.test.ts` for drafts, removal
  and menu focus. Run those files, the two list accessibility suites and UI’s tree keyboard suite.
- Check a real new tab and slight mouse movement in the Lane D demo. Confirm the zone grip still
  reorders with mouse and touch input. Show the list in English and Spanish, light and dark, at
  1440 and 390. Update `docs/developers/design-system.md`, `docs/backlog.md` and the Departments and
  zones instructions in `apps/server/src/guide/{en,es}/table-service.md`.

About 100–145 production lines added, 80–115 test lines added and 15 documentation lines beyond this
plan. Periods and the other tree tables follow as separate slices. No server routes or permissions
change. Run the normal finish-branch and landing checks after the watcher clears the plan.
