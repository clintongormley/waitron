# A1809 PR 1a — The colour list for staff roles, stations, periods and seasons

Staff can pick any of the 16 named colours, read who already uses each one, and choose a colour
on a phone without the list covering the dialog's buttons. Use the existing
[Round 9](../specs/2026-12-02-one-of-each-ui-design.md#round-9--colour-pickers-a1809)
A1 desktop and phone frames. Menu colours and the brand and page field follow in 1b and 2.

1. In `packages/ui/src/components/wt-colour-chooser.ts`, replace the tile grid with two columns
   in palette order down the first column and then the second. Give each borderless row a square,
   its name, usage names aligned at the end and a tick and tint when selected. Keep full usage
   names in the accessible label. Keep the existing radio navigation, controlled value, focus
   return and forced-colour focus and selection cues. On a phone, use one scrolling column, fit
   it within the dialog body and fade the last visible row while more rows are below. Reuse
   `popup-helpers.ts` and the scrolling-box lookup used by `wt-combobox`.
2. Drop the square-button option when `packages/venue-service/src/dashboard/period-dialog.ts`
   moves onto the full field. Remove the enlarged swatch in `seasons-window.ts`. Roles and
   stations already use the full field. Keep each caller's saved values, usage names and
   translations. Move the literal palette token map and the pure choice builder from
   `period-colour-styles.ts` and `calendar-colours.ts` into `@waitron/ui` for their existing
   callers. Keep locale caching in venue-service and preserve the callers' fill overrides.
3. Start with a failing desktop and 390 px modal layout test in `wt-colour-chooser.test.ts`.
   Confirm row order, the selected mark, the complete accessible name of a truncated usage
   list and that the last choice scrolls into view above the buttons. Keep existing focus and
   keyboard checks and update the chooser axe and forced-colour cases. Run the existing
   `period-dialog.test.ts` and `seasons-window.test.ts` for full fields, save and inline errors,
   and `station-editor.test.ts` and `staff-role-dialog.test.ts` for wiring. Run the four Lane H
   queue suites covering unchanged fiscal behavior, published sales and menu refresh.
4. Update the design system, shared catalogue, and affected EN and ES guides. Compare each
   changed dialog closed and open at 390 px and desktop in both languages and both themes, and
   send Lane P the comparison. Two Claude run-it reviews cover the shared component contract.

About 180 product lines and 125 test lines added or materially rewritten, plus short guide edits.
The first PR changes the shared chooser and its existing users together. The menu slice will add
the inherited and No colour choices with its first users, change writers, published values and
painters together, rebuild the core baseline, and cover the frozen Madrid fixture through its
existing test adapter. The settings and exports that still carry menu hex values move there too.
