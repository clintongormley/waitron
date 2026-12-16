# A2008 · Merged kitchen stations after #6122

## Reuse search

- `rg -n 'mergedBody|stationToday|thousandthsToMake|overviewRows' apps/till/src` found one sorted queue and a control per available station. Extend their presentation. Keep `kitchenCards` grouping by station and sent group (bill if ungrouped), and Overview’s one row per kitchen name (`widgets/station-queue.test.ts:4450`).
- Reuse `apps/server/src/{device-station-reads,station-today-api}.ts` unchanged for colours, today’s state and permissions. `packages/venue-service/src/station-times.ts:126` refuses to close the default.
- `docs/developers/shared-pieces.md` and `packages/ui/src/components/choice-chip.ts` point to `choiceChipStyles`. Reuse the styles with the shared action menu. `choiceChip` selects a radio option. `wt-lozenge` has status tones only.

## Current design

In Merged you can see which station makes each dish and close or reopen one station without leaving the board. [Current drawings](../../../DESIGN.md#current-drawings) and [spec](../specs/2026-12-11-a2008-kitchen-boards-design.md) §§3.4, 3.7, 3.13 and 4.6–8, 11 Dec 2026. The owner asked that “each station should be marked” and accepted k5 (“Yes, write it up”, §1 answers 7–8). Answer 11 left k13–14’s menus intact and rejected Stacked. Keep the 13 Dec ☰ and #6122’s Stations choices.

## Pieces used

- Under `apps/till/src/`, keep `widgets/kitchen-device-header.ts`, Columns and warnings. Follow `widgets/station-tabs.ts` for `thousandthsToMake(kitchenCards(station.queue))` and `widgets/dish-format.ts` for `quantityText` and `stationWorkLabel`.
- Use `widgets/kitchen-station-settings.ts`’s `stationColourDotStyles` with `data-station-colour` and `--station-fill` from `packages/venue-service/src/dashboard/station-colour-styles.ts`. Use `packages/ui/src/components/wt-{row-actions,menu-row,icon}.ts` for the popup, action and chevron.

## Build and verify

1. **Chips.** In `screens/till-station-board.ts` and `screens/till-station-screen-styles.ts`, replace Merged’s stacked controls with one sideways-scrolling row under the header. Key by station ID. Give `widgets/station-today.ts` an optional chip view. Show each available Control station’s dot, bold name and work count (including zero) or muted “· closed”. Keep switched-off work and warnings. Default gets a static chip. Watch and Off get none.
2. **Menu.** A 48 px chip with ⌄ opens a 300 px popup below it, fitting the viewport. Give the open chip a 2 px text-colour border. Show dot and name (19 px extra bold), status (16 px muted, Open with work label or Closed for today), divider and one 52 px action. Reuse Close for today and translate the verb Open in `i18n/strings.ts` and `i18n/strings/kitchen.ts` across five languages. Both call `#act`. Keep `widgets/{station-today-dialog,supervisor-override-dialog}.ts` for destination and unfinished dishes on Close and a `venue.configure` PIN for either action. Keep refusals visible after dismissal and reload on success. The box checks `prepare-orders` and station access.
3. **Tags and dots.** In `mergedBody` pass colours by drawn station ID alongside `stationNames`. Keep watched colours separate. In `widgets/station-queue.ts` and `widgets/station-queue-styles.ts`, replace repeated dish labels with one 30 px tinted dot-and-name pill from the first order’s station ID. Give `widgets/kitchen-card.ts` an optional tag first in `.ticket-meta`. In `state/{kitchen-cards,kitchen-overview}.ts` carry distinct contributing station IDs through the existing totals. In both column and phone views use `overviewList` in `widgets/kitchen-board-parts.ts` to prefix the dish with each station’s dot and accessible name. Leave Tabs, single stations and Pass unchanged.
4. **Fail first**, then rerun changed suites with `pnpm --filter @waitron/till exec vitest run <files>` and typecheck Till. In `screens/till-station-screen.test.ts` test “Only controlled stations get chips”, live counts and targeting the second station. In its `.a11y.test.ts` check keyboard focus and the open menu in both themes. In `widgets/station-today.test.ts` exercise chips in “device %s requires a manager before its first write” and check the static default. In `widgets/station-queue{,.allergy}.test.ts` follow dishes to their card tags and preserve allergy assertions. Extend “Sirloin 2” with two matching dots. In `state/kitchen-overview.test.ts` check repeated and held portions add each station once.

**Split and size.** One PR, about 11 production files (+230/−45), six test files (+160/−15), six docs (+45/−5), none generated. Include this plan, `docs/backlog.md`, `docs/developers/{shared-pieces,design-system}.md` and `apps/server/src/guide/{en,es}/kitchen-service.md`. Record the PR’s `Design rule change:` and get Lane P’s pass on light and dark comparisons beside k5, k13 and k14 at 1512, 1024 and 390 px before landing. Later PRs cover §3.8 sizing, notices, actions and Undo, held allergies, text size, profile switching and Dashboard wording.
