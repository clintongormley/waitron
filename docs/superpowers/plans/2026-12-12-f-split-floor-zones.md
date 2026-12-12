# Move the Floor’s zone calculation into its own file

Lane F · SPLIT-TILL-APP-REST · PR 47. On 24 November the owner said “after the redesign we should reach a happy state with small files, so anything left that is big should be refactored.” On 1 December the watcher relayed the owner’s “go” from waitron-4b at 14:34. The Lane F queue records the watcher’s 12 December 00:15 request to “move the Floor zone calculation, its cache and placement helper together to take `till-floor-screen.ts` under 1,000 lines.” The [table-dialog split](2026-12-12-f-split-floor-table-dialogs.md) brought the screen to 1,006 lines (`wc -l`). This self-contained move reaches the finish line with far less than the usual 1,000-line slice. [Owner’s request](../../backlog/till.md#small-files-in-the-till-after-the-device-screens-redesign-split-till-app-rest-lane-f)

Not a screen change.

1. Move `#zoneOnScreen`, `ZoneOnScreen`, the cache and `placedAt` from `apps/till/src/screens/till-floor-screen.ts` to `apps/till/src/screens/till-floor-zones.ts`.
   Use one `FloorZones` per screen with `read(options): ZoneOnScreen`. Pass live values, including the screen’s `#showAllZones`, at each call through the existing wrapper. Type the pending drops by the `places` field they supply. Keep the set reference.
   Keep the same `===` key in order: `tables`, `zones`, `activeZone`, `useFloorFooter`, `collectionStation`, `allZones`, `wideFloor`,
   `canChangeToday`, `refusedZoneId`, `viewOverride`, `viewMemory`, `layoutEdits.pendingDrops` by reference, `currentLocale()`, and
   `reminderClock(tables, drawnAt)`. Keep `drawnAt` for calculations and use the reminder key for timed invalidation. On a cache hit, return the helper’s last result object.
   The screen assigns it directly to `#zone` and compares its identity with `#footerZone` for `floor-footer-update`.
2. Keep both reads in `willUpdate`. After setting `#drawnAt`, assign the first result before `retireStale()` so layout checks see the current resolved zone.
   Retirement can replace the pending-drop set when the context ends or an answered read started after the write answer. Read those inputs again
   immediately after retirement, before booking and dialog reconciliation and render. Retirement needs the active key and render needs the full result,
   so the reads overlap. Keep the existing shared cache and let its key decide whether the second read recomputes.
3. Move the body and `placedAt` as written. Replace screen property reads with options and move cache storage into the helper. Keep the raw `visible`
   table rows for layout edits and dialogs, and the temporary placements on the map. The screen owns rendering, navigation, dialogs and layout writes.
4. Run `pnpm --filter @waitron/till exec vitest run --maxWorkers=2 --reporter=default` before and after the move. Select `src/screens/till-floor-*.test.ts`,
   `src/till-app-floor-layout.test.ts`, and `src/widgets/till-shell.device-zones.test.ts`. These cover the map and list, menus and dialogs, paging, drops,
   reminders, the room overview and the footer. Preserve the existing assertions.
5. In a disposable checkout, drop the reminder key and expect “redraws the map's look when time passes a reminder, without a new read” to draw the stale cue.
   Skip the read after retirement and expect “a drop on empty space moves the table and draws it there until the next read” to draw 12 instead of 30.
   In the map redraw case, temporarily count `floor-footer-update` while opening table details with the footer enabled. Returning a shallow copy on a cache hit
   must dispatch an extra event even though the map array is unchanged. Restore each change and recheck. Keep the first read at its existing call site and
   review the sequence directly. The existing join test asserts no late join and leaves the timing of the abort unmeasured.
   State in the PR that no saved test checks reuse of the same result object for the footer.
6. Expect about 910–925 lines in the screen and 120–145 in the new helper, with zero committed test or test-support lines. Remove the screen’s
   1,011-line entry from `scripts/product-file-size-limits.json` once it is below 1,000. Run `pnpm --filter @waitron/till typecheck` and
   `pnpm exec vitest run scripts/product-file-size.test.ts` with both product files tracked. Update `docs/backlog.md` and `docs/backlog/till.md`
   to record the delivered split and that Floor is under 1,000 lines. Report each touched product file’s before and after counts in the PR.
