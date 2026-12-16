# A2043 PR 3 — All zones on a phone gets Map and List

Backlog `docs/backlog/till.md` A2043, Zones. Drawings: `~/waitron-campaign-shared/mockups/2026-12-14-all-zones-phone-map/`
(`z1`–`z4`, `compare/01-all-zones-map.png`). Code read on `origin/main` ea9eeafb8e (14 Dec). Design approved by the owner on 15 December 2026 (answers below).

**16 December 2026, the owner, to the pictures of a phone held sideways (one block to a row):** "we can fit in 2-3 blocks in each row". Built: sideways, blocks share a row, as many as fit and three at most. Recorded by the watcher in lane B's `questions.md`, "WATCHER 2026-12-16 09:50". A block can now be narrower than a map, so the maps' width is no longer read from the first card's name button (Build, point 3) but from the page's column. Sideways, the name's height is one line, not the first room's name (Sizes).

## Reuse search

| Search (on `origin/main`) | Found | Decision |
| --- | --- | --- |
| `git grep -i -E 'overview\|all-zones\|allZones\|ALL_ZONES' -- apps/till/src` | `floorOverview` / `floorOverviewRooms` (`screens/floor-overview.ts`): the till's All zones cards, each room's name + dot + an inert `wt-floor-map` with `fit-round-captions`; a tap anywhere on the card opens the room. `till-floor-zones.ts:115` builds the rooms only when `wideFloor` | **Extended**: the same cards and map on a phone, one per row, counter cards after the maps (as `floorOverview` already orders them, `${cards}` after the rooms); no look-alike |
| `floor-counter-cards.ts` | `floorCounterCards`: the counter's card, with its late-order dot (#5793) | **Used as is** |
| Map/List on a room's page: `floor-bar.ts:610-619`, `till-floor-screen.ts:507-512, 568` | The bar's `data-view-toggle` button, words `floor.view_map` / `floor.view_list`; hidden on All zones by `!this.#showAllZones`; the choice kept per zone by `viewOverride` + `viewMemory` (`state/floor-view-memory.ts`); `till-floor-zones.ts:108` forces All zones to `"list"` | **Extended**: offer the same button on a phone's All zones, remembered under `ALL_ZONES_KEY` |
| The alert dot: `widgets/floor-zone-dot.ts`, `floorZoneMarks` (`floor-bar.ts:642`), `topTabKind` / `TAB_KINDS` (`state/floor-look.ts:522-529`), `floorZoneMarkStyles` (`floor-bar-styles.ts:9-38`) | One "most urgent" choice per zone and its colour, already on the zone list and the till's All zones cards | **Used as is** for the dot; **extended** for the tile: its fill is the same `--floor-mark-color`, and `--floor-mark-text` is added for the kinds that lack it (`waiting`, `not-sent`, `delivery`) |
| Fit: `wt-floor-map.ts` `#fitTo` (`:951`), `MAX_FIT_SCALE` (`:152`); `cropToTables` and `CROP_MARGIN = 2` (`floor-plan-geometry.ts:9,237`); `showsName`/`showsCue` (`NAME_MIN_PX` 28, `CUE_MIN_PX` 36); `floor-map-caption.ts` `renderCaption`; spec `2026-12-01-till-floor-plan-fit-swipe-design.md` §2 | The fit crops to the tables plus 2 grid squares each side, has a top cap (120 px for a new table) and no lower limit. Run in Chromium over the real map (drawings' NOTES, "The measure" and "Captions"): names from 28 px, ticks and marks from 36 px, Late and its minutes from 48 px (English) | **Used**: the tile rule's measure is 44 px, the till's smallest tap size (`--floor-map-tap-size` is `--wt-tap-min`, `floor-map-styles.ts:73`; on the map it only widens the tap area of stools drawn smaller, `wt-floor-map.ts:1022`); the helper takes the scale from `cropToTables` + `fitScale` (`:263`), exactly as the map does |
| The Key: `floor-overview.ts:47,132-137`; DESIGN.md "The floor map's Key" | `till-floor-key` in its own row above the All zones cards | **Used as is**, on Map only (a list has none) |
| Paging: `floor-zone-paging.ts` (`zoneCycle`, `ALL_ZONES_KEY`, `touch-action: pan-y` on All zones), `renderPageArrows` | Dots and arrows; the loop has included counters since #6038 (14 Dec) | **Used as is** |
| Today's phone All zones: `till-floor-screen.ts:632-778` | `floorJobList` under the counter cards (`floorOverview` with `rooms === undefined`) | **Used as is** for List |
| Words: `apps/till/src/i18n/strings.ts` | `floor.all_zones`, `floor.view_map`/`floor.view_list`, `floor.key`, `floor.counter_card_ready`, `counter.floor_preparing`, `counter.floor_parked_heading`, `floor.zone_previous`/`floor.zone_next` | **Used as is**; no new words |
| Waiting transfers: `transferJobs` (`till-floor-screen.ts:647,742`) | Drawn in the list, or above a room's map when there is no list | **Used as is**, above the Key on Map |
| The offline and refusal notices on the floor (`till-floor-screen.ts:665-666,718,743,779`) | Drawn while `view` is `"list"` | **Used as is**: `view` stays `"list"` for All zones |
| Swipes: `PAN_STARTS_ELSEWHERE` (`floor-zone-paging.ts:216`) | A swipe that starts on a button or card does not page | **Used as is** |

## Current design

- `mockups/2026-12-09-one-alert-per-table/` `a2b` (All zones, phone list and till cards), `a2` (the phone map), `a7` (the dot): approved 9–12 Dec.
- `mockups/2026-12-01-floor-menu/floor-plan.html` `#overview`, `#phone`, `key.html`: approved 26 Nov and 1 Dec ("Floor, wide" and "Floor, phone").
- `mockups/2026-12-09-counter/` `c4` (counter cards on All zones, the loop): approved 9 Dec; counters in the loop, owner 13 Dec (#6038).
- DESIGN.md Patterns "Lateness on the till's floor" (the dot; 9 Dec) and "The floor map's Key" (the All zones row, as built).
- **Set aside:** fit-swipe spec §4's "Narrower than that, All zones stays as today", and `a2b`'s caption "No Map button, because there is no map to open" (both replaced by the owner's 13 Dec words in A2043). `#overview`'s status words on a card were already replaced by the dot (#5762).

## Pieces used

| Thing on the screen | Piece |
| --- | --- |
| Bar: zone button, Map/List, ☰ | `floorZoneControls` (`widgets/floor-bar.ts`) |
| Dots and arrows | `pagingDots()` / `floorZoneDots`, `renderPageArrows` (`packages/ui/src/components/floor-map-paging.ts`) |
| Key | `till-floor-key` (`widgets/floor-key.ts`) |
| Counter card and its dot | `floorCounterCards` (`screens/floor-counter-cards.ts`), `counterZoneAlertDot` |
| Area card, its name, its dot, its small map | `.overview-room` in `floorOverview`, `floorZoneDot`, `wt-floor-map` (inert) |
| Area tile | the same `.overview-room` card without its map, filled with `floorZoneMarkStyles`' colour (no new piece) |
| List | `floorJobList` (`screens/floor-job-list.ts`) |

## What the person sees

- **Map and List.** On a phone, All zones' bar gets the Map / List button a room has. Map shows first; List is today's page. The device remembers the last choice for All zones, as it does for each room.
- **Map.** The Key's row, then each seating area in the zone order: its card with its name, its dot, and its small map under it, one under another; then the counter cards, last, as on the wide till. Waiting transfers show above the Key, as on a room's map. The page scrolls up and down from anywhere; a swipe across from the space around the cards pages zones, from a card it does nothing, as on the wide till; the arrows and dots are unchanged. No table help bubble (its advice is false here).
- **Sizes.** Each map is the card's width and no taller than it is wide; the plan is fitted inside it exactly as the map fits any plan (the tables plus 2 grid squares each side).
  _16 December 2026: a map is also no taller than the till's page can show with the first room's name above it, so on a phone held sideways (667 x 375 and 780 x 360) the demo's Dining room and Terrace are blocks. While the box can't be reached, a block's fill fades and its name does not. Both answer the design reviewer's reading of the built pictures; neither is an owner decision._
- **What a table says.** Whatever today's map writes at that size: in the drawings at 390, D6 and T4 say Late and their minutes; Forgotten, Food on its way and Check the table do not fit, so those tables show their names; tables with nothing needed show their tick. No caption rule changes.
- **When an area becomes a tile.** When, fitted that way, its smallest table (the longer side of the box it is drawn in) would be under **44 px**. The tile is the area's card without its map, at least 56 px tall (a long name or larger text wraps), filled in its dot's colour (red Forgotten, amber Late or needs you, green collect, purple wants to pay, blue not sent, grey food on its way, a dashed amber edge for clearing or moving, plain when quiet). Its words stay for a screen reader. The drawings' sizes (48.4, 55.3 and 78.6 px at 390) are the 12 December test tables, not the demo venue. Worked out from the seeded demo: the Dining room 44.3 px at 390, 44.0 at 388 and 42.3 at 375, so it is a block on phones narrower than 388 px; the Terrace 53.8, 51.4 and 49.0 at 390, 375 and 360, always a map; the bar seats 30, always a block, because the map never draws a grid square over 15 px.
- **Taps.** A map card or a tile opens that area; the counter card opens its list. Tables on these maps do not open on their own (as on the till).
- **Wide till: unchanged.** Maps beside the jobs column, no Map/List button, no tiles.

## The owner's answers (15 December 2026, 10:57)

Verbatim: "Yes except sure the maps first instead of the list" (five recommendations put to him as `z1`–`z4`;
recorded by the watcher in lane B's `questions.md`, "WATCHER 2026-12-15 10:57").

1. All zones on a phone opens on **Map** the first time (his change; the drawings recommended List). The device then remembers the last choice.
2. A tap on a small map opens that area, as on the till.
3. A cramped area's block is filled with its colour.
4. Small maps where they fit; a block only where they do not.
5. An area becomes a block when its smallest table would be drawn under 44 px (at exactly 44 it is a map).

Following a room page's own rule (a page offers Map only when it has one): when no seating area the device can use has a
placed table, All zones on a phone stays today's list with no Map button. One area without tables among others is the
plain card with its name, as the wide till draws it. The counter cards go after the maps, as on the wide till.

## Build (corrected after the plan read of 15 December, `a2043-3-plan-read.md`)

1. **The measure** (`packages/ui/src/floor-plan-geometry.ts`, `wt-floor-map.ts`). Move `MAX_FIT_SCALE` into the geometry
   file, used by both. A helper beside `fitScale` takes the placements and the card's inner width. Height = the smallest of the
   width, width x crop height / crop width and `MAX_FIT_SCALE` x crop height; scale = the smaller of `MAX_FIT_SCALE` and `fitScale`; smallest = the least
   longer side of `rotatedRect` x scale, table by table, joined or not. It returns the height and whether it is a map
   (`>= 44 - EPSILON`, the file's own rounding allowance). Exact-value tests (the ui mutation floor is 90), 2-square stools at
   the cap among them.
2. **The choice** (`till-floor-zones.ts`, `till-floor-screen.ts`). `view` stays `"list"` for All zones. A separate
   `overviewView` is `map`, `list` or unset (wide till, or no seating area has a placed table, whatever is remembered); it is
   Map until the device remembers otherwise. The bar's button and `#toggleView` (`:507`) use it on All zones and save under
   `ALL_ZONES_KEY`; today `#toggleView` saves under the active room. The wide till neither reads nor writes it, so turning the
   phone past 800 px and back keeps the choice.
3. **The page** (`floor-overview.ts`, a small new file for measuring the width, `floor-bar-styles.ts`). Transfers, the Key's
   row, one card an area, the counter cards last. One `ResizeObserver` on the first card's name button (exactly as wide as its
   map, in a map card and in a block) gives the width for every card; until it is known draw neither map nor colour. The
   helper's height is the map's `block-size`, with `aspect-ratio` and `max-block-size` off. Cards, blocks and counter cards sit
   16 px from the screen's edge (358 wide at 390, 328 at 360), pinned by a whole-till test. Keep this layout out of
   `.overview-maps`, whose "two areas or fewer" rules stretch maps on a wide till. The name button stays the same element when a
   card changes between map and block, so keyboard focus stays.
4. **Block colours.** Fill `--floor-mark-color`; text: `waiting` `--wt-color-surface`, `not-sent` and `delivery`
   `--wt-color-on-table-seated`, the rest as `floorZoneMarkStyles` has them. Keep the amber outline for a collect that has waited
   too long (`data-mark-warning`). Check contrast in both themes.
5. **Tests.** Existing: the plan read's list (point 9) names each case that changes and why; the transfer case
   (`till-floor-screen.job-list.test.ts:135`) must pass on Map as well as List. New: first view Map, List when nothing is placed
   even if Map is remembered, the remembered choice, crossing 800 px, All zones' choice leaving a room's alone, the offline and
   refusal notices on Map, card and block open the area, a table moved live changing map to block and back, drawn sizes within
   0.05 px of the helper at 390 and 360.
6. **Docs.** `guide/en/table-service.md` 1319, 1352, 1363-1366, 1410, 1416 and `guide/es` 1397, 1435, 1446, 1496, 1503 (staff sent to To
   collect or Jobs on All zones choose **List** first on a phone); a floor overview entry in `design-system.md`;
   `shared-pieces.md`; a dated pointer at the fit-swipe spec's line 104; delete the finished bullet in
   `docs/backlog/till.md` (A2043, Zones) and correct its line 2299. `Design rule change:` lines from lane P's read 2
   (`receipts/a2043-3/impeccable-drawing-review-2.md`), with Map as the first view.
7. **Pictures for lane P and the owner:** 390 and 360, both languages and themes, from the real till on the seeded demo; also
   a phone held sideways (667x375) and an upright small tablet (768x1024), where maps come out very tall (561 and 675 px) and
   which the owner has not seen.

Line caps on 15 December: `wt-floor-map.ts` 1,228 of 1,250, `till-floor-screen.ts` 909 of 1,000. Line numbers are main 5afabdb666's.

Tasks for implementers: (1) point 1; (2) points 2 to 5; (3) point 6; then pictures.
