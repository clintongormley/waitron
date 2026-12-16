# A2008 · Merged kitchen stations after #6122

## Reuse search

- `rg -n 'mergedBody|stationToday|thousandthsToMake|overviewRows' apps/till/src` found one sorted queue and a control per available station. Extend their presentation. Keep `kitchenCards` grouping by station and sent group (bill if ungrouped), and Overview’s one row per kitchen name (`widgets/station-queue.test.ts:4450`).
- Reuse `apps/server/src/{device-station-reads,station-today-api}.ts` unchanged for colours, today’s state and permissions. `packages/venue-service/src/station-times.ts:126` refuses to close the default.
- `docs/developers/shared-pieces.md` and `packages/ui/src/components/choice-chip.ts` point to `choiceChipStyles`. Reuse the styles with the shared action menu. `choiceChip` selects a radio option. `wt-lozenge` has status tones only.
- Reuse `station_today.open_action` (“Open for today”) in `apps/till/src/i18n/strings.ts` alongside “Close for today”.

## Current design

In Merged you can see which station makes each dish and close or reopen one station without leaving the board. [Current drawings](../../../DESIGN.md#current-drawings) and [spec](../specs/2026-12-11-a2008-kitchen-boards-design.md) §§3.4, 3.7, 3.13 and 4.6–8, 11 Dec 2026. The owner asked that “each station should be marked” and accepted k5 (“Yes, write it up”, §1 answers 7–8). Answer 11 left k13–14’s menus intact and rejected Stacked. Keep the 13 Dec ☰ and #6122’s Stations choices.

## Pieces used

- Under `apps/till/src/`, keep `widgets/kitchen-device-header.ts`, Columns and warnings. Share the count, `station_today.picker_closed` and spoken work label between chips and tabs through one helper in `widgets/station-tabs.ts`. Use `thousandthsToMake(kitchenCards(station.queue))` and `widgets/dish-format.ts` for `quantityText` and `stationWorkLabel`.
- Use `widgets/kitchen-station-settings.ts`’s `stationColourDotStyles` with `data-station-colour` and `--station-fill` from `packages/venue-service/src/dashboard/station-colour-styles.ts`. Use `packages/ui/src/components/wt-{row-actions,menu-row,icon}.ts` for the popup, action and chevron.

## Build and verify

The watcher cleared this split on 16 Dec at 12:54. For each PR, fail first, then rerun changed suites with `pnpm --filter @waitron/till exec vitest run <files>` and typecheck Till.

### PR (a) · Display only · about 100 production and 75 test lines

**Tags and dots.** In `mergedBody` pass colours by drawn station ID alongside `stationNames`. Keep watched colours separate. Drop repeated dish labels and their styles from `widgets/station-queue{,-styles}.ts`. In `widgets/kitchen-card.ts` draw one optional 30 px tinted dot-and-name pill first in `.ticket-meta` from the first order’s station ID. Keep switched-off work tagged without a control. In `state/{kitchen-cards,kitchen-overview}.ts` carry distinct contributing station IDs through the existing totals. In both column and phone views use `overviewList` in `widgets/kitchen-board-parts.ts` to prefix the dish with each station’s dot and accessible name. Use the palette’s mixed tint where supplied and `--wt-color-badge-neutral-tint` with a muted dot for a missing colour. Leave Tabs, single stations and Pass unchanged.

In `widgets/station-queue{,.allergy}.test.ts` follow dishes to their card tags and preserve allergy assertions. Extend “Sirloin 2” with two matching dots. Check missing and mixed colours in both themes. In `state/kitchen-overview.test.ts` check repeated and held portions add each station once. Document the tag in `docs/developers/{shared-pieces,design-system}.md`. Show Lane P the tagged switched-off work and multiple dots per dish beside k5.

### PR (b) · Station controls · about 160 production and 115 test lines

**Chips.** In `screens/till-station-board.ts` and `screens/till-station-screen-styles.ts`, replace Merged’s stacked controls with one sideways-scrolling row under the header. Key by station ID. Give `widgets/station-today.ts` an optional chip view. Show each available Control station’s dot, bold name and work count (including zero) or muted “· closed”. Keep switched-off work and warnings. Default gets a static chip. Watch and Off get none.

**Menu.** A 48 px chip with ⌄ opens a 300 px popup below it, fitting the viewport. Give the open chip a 2 px text-colour border. Show dot and name (19 px extra bold), status (16 px muted, Open with work label or Closed for today), divider and one 52 px action. Reuse Close for today and Open for today. Dismiss the menu if a reload removes its station. Both call `#act`. Keep `widgets/{station-today-dialog,supervisor-override-dialog}.ts` for destination and unfinished dishes on Close and a `venue.configure` PIN for either action. Keep dialogs outside the popup and show refusals on a status line below the scrolling row after dismissal. Reload on success. As drawn, Closed for today replaces the destination line. The box checks `prepare-orders` and station access.

In `screens/till-station-screen.test.ts` test “Only controlled stations get chips”, live counts (header includes closed and switched-off queues with work), targeting the second station, a refusal after dismissal and an open dialog across a live refresh. In its `.a11y.test.ts` check keyboard focus and the open menu in both themes. In `widgets/station-today.test.ts` exercise chips in “device %s requires a manager before its first write” and check the static default. Check a reload with the menu open. Show Lane P the static default and the menus beside k5, k13 and k14.

Each PR updates `docs/backlog.md` and `apps/server/src/guide/{en,es}/kitchen-service.md`, names its choices under `Design rule change:` and gets Lane P’s pass on light and dark comparisons at 1512, 1024 and 390 px before landing. Later PRs cover §3.8 sizing, notices, actions and Undo, held allergies, text size, profile switching and Dashboard wording.
