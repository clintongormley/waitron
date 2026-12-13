# A2041 · Till actions fit the visible screen

## Reuse search

- `rg -n 'visualViewport|100dvh|wt-keyboard-(top|inset)|measureFloorControls' apps/till packages/ui packages/ui-core` found `watchKeyboardInsets`, started by `main.ts`. `wt-dialog` and `wt-step-sheet` already use its insets. The page and keypad use `dvh`. The floor bar's observer already recomputes its menu anchor when the shell resizes. Use these paths for the handset diagnosis and reuse the existing viewport listener if a fix needs one.
- `rg -n 'quiet-pay-controls|data-pay-way|wt-foot-padding-bottom' apps/till/src/widgets packages/ui/src/components` found the Pay layout and its existing sideways spacing overrides. Reuse its spacing controls and `chooser-styles.ts`’s `PHONE_WIDTH`. Its `LANDSCAPE_PHONE` already styles sideways and `SHORT_WINDOW` measures the window, which can differ from the Pay panel.

## Current design and pieces

- Pay follows `ah` 2, approved 26 Nov, till redesign §§7.2 and 14.5 and `DESIGN.md` › Button row and pinned footer. The older `q` layouts give way to the column in `ah` 2. Seat follows `u` and §9.7 (26 Nov). The floor and sheets use `DESIGN.md`’s phone floor and `m2b`, `m2e`, `m3a`–`m3f` (26 Nov and 10 Dec). Sign-in uses its current screen, the shared keys and dots (11–12 Dec), and error frame `e1b` (13 Dec).
- Reuse `wt-dialog.ts`, `wt-full-screen-panel.ts`, `wt-top-bar.ts` and `wt-foot-button-bar.ts` for the frame and actions, `wt-step-sheet.ts` and `wt-row-actions.ts` for sheets, `wt-amount-block.ts`, `wt-choice-tile.ts` and `pay-invoice-line.ts` for Pay, and `numeric-pad.ts`, `pin-dots.ts` and `wt-button` for sign-in. Keep the 56 px Pay choices and 52 px action buttons.

## Pay first

In `apps/till/src/widgets/quiet-pay.ts`, make `wt-full-screen-panel[data-quiet-pay]` a size-query container on upright phones using `PHONE_WIDTH`. Its existing `block-size: 100%` fills the dialog. Apply the tighter amount and controls padding, tile gaps and footer bottom padding at panel heights up to 655 px. The panel height still changes if the layout viewport stays tall. Tablets, sideways phones and wide tills keep their existing rules.

In `bill-pay-dialog.invoice.test.ts`, shrink the ordinary table Pay screen from 390 × 844 to 390 × 620 after opening. Use a reader, tips available with none added, Other card machine and Full invoice instead. At 620 px the existing body has 401 px of content in 365 px. The invoice ends at y445 and the footer starts at y421. The preview has 16 px between the link and footer. Assert the four choices and invoice link fit without scroll and the payment actions stay visible. Keep the shared body scroll for extra content or less space. Test the tall and sideways controls and capture English and Spanish in both themes for Lane P. 620 px is the measured Chromium reproduction height. Ask the watcher for the original screenshot with scale and the handset viewport reading, then verify the target at that height. Expected change is 20–35 product lines and 25–50 test lines.

## Diagnose the toolbar before changing the page

Have the watcher arrange a `chrome://inspect` capture from the affected Android phone. Record Chrome's version and the screen and button geometry, viewport values, safe-area and till insets, and timestamped window and visual viewport resize events. Try the toolbar setting with the Till tab open and compare before the bar, during the clipping and after reload. Repeat on the phone without the bar if available. The capture steps are in Lane D’s `receipts/a2041/handset-reading.md`.

Test the hypothesis that Chrome reports no smaller viewport or resize until reload. In desktop Chromium, holding layout at 844 and reporting 620 visible left Sign in at y760 and the floor bar at y836, while the existing Seat dialog already fit at y596. Resizing the actual viewport brought the floor bar back without reload. A browser-only preview drew the More sheet 224 px above its bar when the inset was counted twice. Subtracting the duplicate inset closed that gap. These probes establish the app's responses. The handset’s state is still unknown.

Use the handset evidence to identify a signal the till can act on. Record an inconclusive run if it cannot be reproduced. Put the measured failure in a Chromium regression test when it can be reproduced there. If only the handset exposes it, take the live test and the before/after 390 px captures for sign-in, Seat and sheets to the watcher for clearance. Preserve keyboard scrolling, pinch zoom and the joined More sheet in any fix.
