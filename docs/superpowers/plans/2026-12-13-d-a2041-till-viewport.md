# A2041 · Till actions fit the visible screen

## Reuse search

- `rg -n 'visualViewport|100dvh|wt-keyboard-(top|inset)|measureFloorControls' apps/till packages/ui packages/ui-core` found `watchKeyboardInsets`, started by `main.ts`. `wt-dialog` and `wt-step-sheet` already use its insets. The page and keypad use `dvh`. The floor bar's observer already recomputes its menu anchor when the shell resizes. Use these paths for the handset diagnosis and reuse the existing viewport listener if a fix needs one.
- `rg -n 'quiet-pay-controls|data-pay-way|wt-foot-padding-bottom' apps/till/src/widgets packages/ui/src/components` found the Pay layout and its existing sideways spacing overrides. Use the same components and spacing controls for a short upright panel.

## Current design and pieces

- Pay follows `ah` 2, approved 26 Nov, till redesign §§7.2 and 14.5 and `DESIGN.md` › Button row and pinned footer. The older `q` layouts give way to the column in `ah` 2. Seat follows `u` and §9.7 (26 Nov). The floor and sheets use `DESIGN.md`’s phone floor and `m2b`, `m2e`, `m3a`–`m3f` (26 Nov and 10 Dec). Sign-in uses its current screen, the shared keys and dots (11–12 Dec), and error frame `e1b` (13 Dec).
- Reuse `wt-dialog.ts`, `wt-full-screen-panel.ts`, `wt-top-bar.ts` and `wt-foot-button-bar.ts` for the frame and actions, `wt-step-sheet.ts` and `wt-row-actions.ts` for sheets, `wt-amount-block.ts`, `wt-choice-tile.ts` and `pay-invoice-line.ts` for Pay, and `numeric-pad.ts`, `pin-dots.ts` and `wt-button` for sign-in. Keep the 56 px Pay choices and 52 px action buttons.

## Pay first

In `apps/till/src/widgets/quiet-pay.ts`, use a CSS size query on the actual upright phone Pay panel to tighten the amount and controls padding, tile gaps and footer bottom padding. Keep the approved order and words. In `bill-pay-dialog.invoice.test.ts`, shrink the ordinary table Pay screen from 390 × 844 to 390 × 620 after opening. At 620 px the existing body has 401 px of content in 365 px, with the invoice ending at y445 and the footer starting at y421. That reproduces the reported clipping at a controlled height. The preview has 16 px between the link and the footer. Assert the four choices and invoice link fit without scroll and the payment actions remain visible, then verify the tall and sideways layouts. Allow the shared body to scroll above the pinned actions when there is more content or less space. Test and capture English and Spanish, both themes, and give Lane P the preview before the build and actual captures before landing. Expected change is 20–35 product lines and 25–50 test lines.

## Diagnose the toolbar before changing the page

Collect Chrome's version and `innerHeight`, `visualViewport.height`, `offsetTop`, `scale`, measured `100dvh`, `safe-area-inset-bottom` and the existing insets on the affected Android phone before the bar appears, while it covers the button, and after reload. Capture Sign in and Seat if both reproduce. The desktop Chromium probe held the layout at 844 and reported 620 visible. Sign in ended at y760, the floor bar at y836, and the Seat button already fit at y596. Resizing the actual viewport brought the floor bar back without reload. These two cases establish the app's responses. The handset’s state is still unknown.

Use those readings to decide what signal the till can act on before choosing a change. Check the observed failure first in Chromium, or on the handset if only the handset can produce it. Keep keyboard scrolling and pinch zoom working, and use the joined More sheet and Seat to check the shared layout. The watcher clears the toolbar change after the device reading.
