# A2008 · Tabs on the kitchen display

## Reuse search

- `rg -n 'wt-tabs|wt-segmented' docs/developers/shared-pieces.md packages/ui/src/components` found the shared tab strip and pick-one control. Use the segmented control in the Stations sheet. Extend `wt-tabs` with an optional leading slot, muted detail and accessible name. Its `marked` flag draws an invalid-setting triangle.
- `rg -n 'lateCards|thousandthsToMake|passItemBand|TickingClock|stationColourDot' apps/till/src packages/ui/src` found the card counters, Station card timing, clock and station dot. Use the same card timing for the tab warning.
- `rg -n 'rememberedMerged|kitchenDeviceStorageKey|stationScreenSlots|queries\("watch"\)' apps/{till,server}/src` found the saved choice and profile-scoped batch for related dishes. Reuse the read and its wire fields.

## Finish line and current design

At ☰ → **Stations**, cooks who control at least two stations can choose **Tabs** or **Merged**. The device remembers the layout and last tab. Each tab shows a controlled station, its work count or closed state, and its status dot. Select a tab to work that station and see related dishes from other controlled or watched stations. Use [Current drawings](../../../DESIGN.md#current-drawings), `k15` and `k17`–`k18` (11 Dec, answers 14, 16 and 20), and [the approved spec](../specs/2026-12-11-a2008-kitchen-boards-design.md) §§3.1, 3.6–3.7, 3.13 and 4.6–7. Keep the 13 Dec ☰ header. Use `stationColourDot` inside a fixed 22 px slot on the 60 px strip. Late gets a larger danger dot. Forgotten gets a flashing halo, still with reduced motion.

## Pieces used

- `wt-tabs` for stations and `wt-segmented-control` for layout, under `packages/ui/src/components/`.
- `stationColourDot` from `packages/venue-service/src/dashboard/station-colour-styles.ts`. Reuse the `ageAccentClasses` and forgotten flash from `widgets/kitchen-board-parts.ts` and `widgets/kitchen-card.ts` with the existing danger pulse tokens.
- `widgets/kitchen-device-header.ts`, `widgets/station-today.ts` and `widgets/also-on-this-order.ts` for the board controls and related dishes. Use `TickingClock` from `packages/ui/src/ticking-clock.ts` for live warnings.

## Build and verify

1. In `state/station-screen-settings.ts`, `screens/till-station-screen.ts` and `widgets/kitchen-station-settings.ts`, move the choice to the sheet. Use `kitchenDeviceStorageKey` for the selected station. Preserve saved Merged and default to Tabs when no choice is saved. If selection leaves Control, show the first eligible station. Remove `renderMergeToggle`, `#toggleMerged` and their status plumbing. Move `help.kitchen.merge` into the sheet and update its copy. Replace Stacked with Tabs and translate the layout, named close and warning labels in all five Till catalogues.
2. In `screens/till-station-board.ts`, mount one queue in the selected `wt-tabs` panel. Keep `widgets/kitchen-device-header.ts` above it and target Columns and Close/Open at the selected station, using `widgets/station-today.ts`. `drawnDeviceStationBoards` reports only that board in Tabs. Reuse Merged's station-labelled printer warnings and notice list for all controlled stations, keeping acknowledgement and unavailable-station notices visible. Keep all-Watch using Pass display.
3. Reuse `state/kitchen-cards.ts` for cooking count and late cards. Use the Station card’s `classifyBand` on `card.since` in a helper beside `lateCards`. Refresh inactive tabs with `TickingClock`. In `packages/ui/src/components/wt-tabs.ts`, use a shared CSS property for the selected and reserved label weight, letting the kitchen use extra bold without a width jump. Include count, closed, late or forgotten in the tab's accessible name as applicable. Document the extended tab options in the shared-piece list and design system.
4. In `till-station-screen.ts`, pass controlled and watched IDs to the existing `watch` field while Tabs is active, and refresh after switching layouts. `stationScreenSlots` uses that field to turn on the related-dish batch for the permitted stations. Keep `control` for the device's actual Control choices. In `till-station-board.ts`, filter the related list to other controlled and watched stations in Tabs and watched stations in Merged. Update both `apps/server/src/guide/*/kitchen-service.md` guides and `docs/backlog.md`.
5. Run failing tests first. In `till-station-screen.test.ts`, cover a saved tab, a selected station leaving Control, the existing controls following selection, inactive-station warnings and acknowledgement, and **Also on this order** with two Control stations and zero Watch plus a mixed-role case. Check an inactive tab ages from late to forgotten and has a spoken warning. Test the timing helper once in `kitchen-cards.test.ts` and check the reduced-motion halo stays still in Chromium. Adapt old stacked assertions in the screen's `.help.test.ts`, `.help.a11y.test.ts` and `.a11y.test.ts` to the sheet and tabs. In `wt-tabs.test.ts`, verify the label, width and selection with the optional tab content. Run the changed suites and Till/UI typechecks. Compare `k15` and the sheet in both themes and languages at 1512, 1024 and 390 px for Lane P.

The watcher cleared this plan with these amendments on 14 Dec at 15:53. The PR names the tab dot slot, extra-bold selection and warning-dot treatments as design rule changes.

**Split and size.** About 400–520 production lines and 250–340 test lines. Later cuts cover Merged chips and station tags, column bars, the orders-changed notice design, board actions and Undo, held allergies, profile switching, text size and Dashboard wording.
