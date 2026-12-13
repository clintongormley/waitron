# A2041 · Till actions fit the visible screen

## Reuse search

- `rg -n 'visualViewport|100dvh|wt-keyboard-(top|inset)|measureFloorControls' apps/till packages/ui packages/ui-core` found the till's `watchKeyboardInsets`, started by `main.ts`. Reuse its live insets and zoom handling. `wt-dialog` and `wt-step-sheet` already use them. The page and the keypad still use `dvh` alone. `TillShell` already observes its size and calls `measureFloorControls` for the joined menu.
- `rg -n 'quiet-pay-controls|data-pay-way|wt-foot-padding-bottom' apps/till/src/widgets packages/ui/src/components` found the Pay layout and its existing sideways spacing overrides. Use the same components and their spacing controls for a short upright panel.

## Current design and pieces

- Pay follows `ah` 2, approved 26 Nov, till redesign §§7.2 and 14.5 and `DESIGN.md` › Button row and pinned footer. The older `q` layouts give way to the column in `ah` 2. Seat follows `u` and §9.7 (26 Nov). The floor and sheets use `DESIGN.md`’s phone floor and `m2b`, `m2e`, `m3a`–`m3f` (26 Nov and 10 Dec). Sign-in uses its current screen, the shared keys and dots (11–12 Dec), and error frame `e1b` (13 Dec).
- Keep `wt-dialog.ts`, `wt-full-screen-panel.ts`, `wt-top-bar.ts` and `wt-foot-button-bar.ts` for the frame and actions, `wt-step-sheet.ts` and `wt-row-actions.ts` for sheets, `wt-amount-block.ts`, `wt-choice-tile.ts` and `pay-invoice-line.ts` for Pay, and `numeric-pad.ts`, `pin-dots.ts` and `wt-button` for sign-in. Keep the 56 px Pay choices and 52 px action buttons.

## Finish line

When Chrome reports that the visible height has changed, staff can still reach the bottom actions without reloading. The ordinary table Pay screen at the reproduced short phone size shows its four choices, invoice link and payment actions together. Larger content such as a bill's dish list can scroll above its actions.

- **Evidence.** In Chromium at 390 px, changing only the reported visible height from 844 to 664 left the sign-in action ending at 760 and the floor bar at 836, although the watcher wrote a 180 px inset. Changing the layout height too brought the floor bar in without reloading. That explains the symptom when the layout catches up. The original handset’s readings are unverified. At 390 × 620, Pay's invoice choice ended at 445 below its body edge of 421. A spacing preview brought its body and content to the same 381 px height in English and Spanish, light and dark. Captures and the failing probe are in Lane D's `receipts/a2041/`.
- **Visible height.** In `apps/till/index.html` give the page the visible height using the existing inset values. In `packages/ui-core/src/tokens/structure.css` have the keypad row token read the same height with its existing 62–88 px limits and a `dvh` fallback. In `apps/till/src/widgets/floor-bar.ts` use the existing measurement and account for the inset already applied by the sheet so it stays joined. Keep the existing keyboard scroll and pinch-zoom behavior.
- **Pay.** In `apps/till/src/widgets/quiet-pay.ts`, use the panel's actual height to tighten the amount and controls padding, tile gaps and footer bottom padding on short upright phones. Keep the approved order, words and tap sizes. The 390 × 620 fixture sets the fit target. Lane P gets the preview before the build and actual browser captures before landing.
- **Build test first.** Use the app fixture and the `VisualViewport` getter technique in `main.keyboard-inset.test.ts` to shrink after render, then restore. Check Sign in, the floor bar and the open More sheet’s edge, and use Seat as the shared-dialog check. Extend `bill-pay-dialog.invoice.test.ts` to shrink from 844 to 620, assert that the invoice link fits above the footer without body overflow and the actions stay visible. Check keyboard opening and dismissal with existing inset tests. Capture 390 px in English and Spanish, both themes, and check a wide and sideways control. Run focused Till and shared UI tests, then the normal push and current-head CI.

Expected size is 25–50 product lines and 60–110 test lines.
