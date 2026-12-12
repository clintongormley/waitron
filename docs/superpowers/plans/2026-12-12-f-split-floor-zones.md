# Move the Floor’s zone calculation into its own file

Lane F · SPLIT-TILL-APP-REST · PR 47. On 24 November the owner said “after the redesign we should reach a happy state with small files, so anything left that is big should be refactored.” On 1 December the watcher relayed the owner’s “go” from waitron-4b at 14:34. The Lane F queue records the watcher’s 12 December 00:15 request to “move the Floor zone calculation, its cache and placement helper together to take `till-floor-screen.ts` under 1,000 lines.” The [table-dialog split](2026-12-12-f-split-floor-table-dialogs.md) brought the screen to 1,006 lines (`wc -l`). This self-contained move reaches the finish line with far less than the usual 1,000-line slice. [Owner’s request](../../backlog/till.md#small-files-in-the-till-after-the-device-screens-redesign-split-till-app-rest-lane-f)

**Current design.** The [current drawings](../../../DESIGN.md#current-drawings) give phone frames `t` A, `z` 1, `aa`, `ag`, `ak` and `floor-plan.html#phone`, `key.html`, `join-seats.html#phone`, `split.html`, `table-sheet.html` (26 November and 1 December). Wide uses `ai`, `floor-plan.html#wide` and `#overview`, `join-seats.html#wide`, and opening frame `cf` panel 1 (26 November, `ai` reaffirmed 6 December, opening approved 7 December). The two-layer Floor menu and zone sheet (`floor-menu-two-layers.html` frames `#top-busy`, `#top-quiet`, `#bills`, `#phone`, `#zone`, `#zones2`, `#wide`) were approved 1 December. Use the [Till redesign](../specs/2026-11-26-till-handheld-redesign-design.md) §9 and §14, the [Floor plan spec](../specs/2026-12-01-till-floor-plan-fit-swipe-design.md) with its 9 December Key note in §9, and the [Floor menu spec](../specs/2026-12-01-till-floor-menu-two-layers-design.md). Counter `c4` and the [Counter spec](../specs/2026-12-09-counter-on-the-new-order-column-design.md#7-counters-in-the-zone-list-and-on-all-zones) §7 govern the zone list and All zones counter cards (9 December).

**Pieces used.** The map and tray use `till-floor-map-panel.ts` and `wt-floor-map.ts`. Keep the overview and Counter cards in `floor-overview.ts` and `floor-counter-cards.ts`, the Key in `widgets/floor-key.ts`, the chooser and alert dot in `widgets/floor-bar.ts` and `widgets/floor-zone-dot.ts`, and paging, cards and jobs in `floor-zone-paging.ts`, `floor-list-cards.ts` and `floor-job-list.ts`.

1. Move `#zoneOnScreen`, `ZoneOnScreen`, the cache and `placedAt` from `apps/till/src/screens/till-floor-screen.ts` to `apps/till/src/screens/till-floor-zones.ts`.
   Use one `FloorZones` per screen with `read(options): ZoneOnScreen`. Pass live values, including the screen’s `#showAllZones`, at each call through the existing wrapper. The helper needs only `places` from each pending drop. Keep the set reference.
   Keep the same `===` key in order: `tables`, `zones`, `activeZone`, `useFloorFooter`, `collectionStation`, `allZones`, `wideFloor`,
   `canChangeToday`, `refusedZoneId`, `viewOverride`, `viewMemory`, `layoutEdits.pendingDrops` by reference, `currentLocale()`, and
   `reminderClock(tables, drawnAt)`. Keep `drawnAt` for calculations and use the reminder key for timed invalidation. One cache hit returns
   the identical result and arrays. The screen publishes that result as `#zone` and compares its identity with `#footerZone` for `floor-footer-update`.
2. Keep both reads in `willUpdate`. After setting `#drawnAt`, assign the first result before `retireStale()` so layout checks see the current resolved zone.
   Retirement can replace the pending-drop set when the context ends or an answered read started after the write answer. Read those inputs again
   immediately after retirement, before booking and dialog reconciliation and render. Retirement needs the active key and render needs the full result,
   so the reads overlap. Keep the existing shared cache and let its key decide whether the second read recomputes.
3. Keep `visible` as the active zone’s raw server tables for layout edits and dialogs. Derive `planned` and job marks from server rows. With the footer,
   keep `roomTables` to seating zones. Use those rows for collection and the All zones list, and `visible` for a single-zone list. Keep the wide All zones
   overview on `floorOverviewRooms(tabs, roomKeys, tables, drawnAt)` with the raw server snapshot.
   Apply pending `drop.places` in order, with the last placement per table winning, only for the active map.
   `placedAt` keeps the original row if there is no placement override or no `today` row. Derive `unplaced` from the list minus the drawn map IDs.
   Keep the view order: All zones list, wide single-zone map, session override, device memory, then Map if anything is drawn or List otherwise.
   Reuse `buildZoneTabs`, `resolveActiveTabKey`, `seatsGuests`, `floorZoneMarks`, `listedTables`, `mapTables`, `floorOverviewRooms`, and
   `floorCollectionJobs`. The scope is calculation and wiring. The screen owns rendering, navigation, dialogs and layout writes.
4. Run existing browser suites before and after with `pnpm --filter @waitron/till exec vitest run --maxWorkers=2 --reporter=default`.
   Under `src/screens/`, select `till-floor-screen.test.ts` and the `till-floor-screen.*.test.ts` files for `map`, `map-look`, `today`, `today-joins`,
   `view-memory`, `device-zones`, `all-zones-cycle`, `zone-cues`, `job-list` and `key`. Include `src/till-app-floor-layout.test.ts` for page wiring.
   Keep “a tap this session wins over the memory” and “puts busy and quiet counters after the room cards and opens the tapped counter” as checks
   on view choice and wide All zones. Keep the cross-room collection and cue assertions.
5. In a disposable checkout, bypass the cache hit. “a redraw that changes neither the tables nor the language hands the map what it had”
   must lose array identity. Drop the reminder key and “redraws the map's look when time passes a reminder, without a new read” must keep the stale cue.
   Skip the read after retirement and “a drop on empty space moves the table and draws it there until the next read” must draw 12 instead of 30.
   Keep “keeps two drops drawn while their room saves them in order” as the control for a read started before the answer. In “switching the active zone
   while the drop's reads are pending sends no join”, temporarily check the pending read’s abort signal before answering it. Skipping the first zone read
   must leave that signal live. Restore each change and recheck the assertions, including the original test that sends no join.
6. Expect about 910–925 lines in the screen and 120–145 in the new helper, with zero committed test or test-support lines. Remove the screen’s
   1,011-line entry from `scripts/product-file-size-limits.json` once it is below 1,000. Run `pnpm --filter @waitron/till typecheck` and
   `pnpm exec vitest run scripts/product-file-size.test.ts` with both product files tracked. Update `docs/backlog.md` and `docs/backlog/till.md`
   to record the delivered split and that Floor is under 1,000 lines. Report each touched product file’s before and after counts in the PR.
