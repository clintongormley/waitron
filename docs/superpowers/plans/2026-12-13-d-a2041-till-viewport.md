# A2041 · Till actions fit the visible screen

## Reuse search

- `rg -n 'visualViewport|100dvh|wt-keyboard-(top|inset)|measureFloorControls' apps/till packages/ui packages/ui-core` found `watchKeyboardInsets`, started by `main.ts`. `wt-dialog` and `wt-step-sheet` already use its insets. The page and keypad use `dvh`. The floor bar's observer already recomputes its menu anchor when the shell resizes. Use these paths for the handset diagnosis and reuse the existing viewport listener if a fix needs one.
- `rg -n 'PanelKeysFit|data-crowded|quiet-pay-controls|wt-foot-padding-bottom' apps/till/src/widgets packages/ui/src/components` found the Pay layout, the spacing controls and `PanelKeysFit` in `compact-keys.ts`. Cash and the guest's share already use its crowded step. Reuse that step and `chooser-styles.ts`’s `PHONE_WIDTH`.

## Build note, 13 December 2026

The watcher retired the bookmark at 17:51 and cleared Sign in and Seat from the Chromium reproduction at 17:55. The till reuses the visible-area inset to size the phone page and shell. The Table Menu sheet already sits inside the shortened shell, so only the remaining inset applies there. The Counter Menu sheet uses the full viewport inset.

The owner approved the tip-enabled Pay preview in the watcher's 18:18 note. These measurements supersede the earlier 620 px test and 604 px estimate under Pay first. In the checked 390 px-wide example all Pay choices fit from 632 px. At 620 px the content still scrolls 12 px. The regression test shrinks the visible area from 844 to 650 px. The owner's Android handset remains unverified.

## Current design and pieces

- Pay follows `ah` 2, approved 26 Nov, till redesign §§7.2 and 14.5 and `DESIGN.md` › Button row and pinned footer. The older `q` layouts give way to the column in `ah` 2. Seat follows `u` and §9.7 (26 Nov). The floor and sheets use `DESIGN.md`’s phone floor and `m2b`, `m2e`, `m3a`–`m3f` (26 Nov and 10 Dec). Sign-in uses its current screen, the shared keys and dots (11–12 Dec), and error frame `e1b` (13 Dec).
- Reuse `wt-dialog.ts`, `wt-full-screen-panel.ts`, `wt-top-bar.ts` and `wt-foot-button-bar.ts` for the frame and actions, `wt-step-sheet.ts` and `wt-row-actions.ts` for sheets, `wt-amount-block.ts`, `wt-choice-tile.ts` and `pay-invoice-line.ts` for Pay, and `numeric-pad.ts`, `pin-dots.ts` and `wt-button` for sign-in. Keep the 56 px Pay choices and 52 px action buttons.

## Pay first

In `bill-pay-dialog.ts` and `presented-pay-dialog.ts`, reuse `PanelKeysFit` on the existing Pay panel and make the phone width match skip its keypad-only step. In `quiet-pay.ts`, draw its `data-crowded` state on the panel and tighten the amount and controls padding, tile gaps and footer bottom padding on upright phones. Keep the existing rules sideways and at wide widths.

Test first in `bill-pay-dialog.invoice.test.ts`: open a table Pay screen with the reader, tips available with none added, Other card machine and Full invoice instead. Shrink the available panel height from 844 to 620 at 390 px wide. The existing invoice ends at y445 and the footer starts at y421. Assert the four choices and invoice link fit without scroll and the payment actions stay visible. Check it as the viewport grows again and use the presented Pay tests for its host. The 620 px preview has 16 px between the link and footer, about 604 px for the link to fit with these contents. The shared body scrolls when the available height is less than the contents need. Lane P reviews the 390 px previews before building and the built version before landing. Expected change is 20–35 product lines and 25–50 test lines.

**Design rule change.** On an upright phone, Pay tightens the spaces when the choices do not fit above the buttons. The choices stay 56 px and the main buttons stay 52 px.

## Diagnose the toolbar before changing the page

The watcher retired the bookmark and handset capture steps at 17:51 on 13 December. The owner's covered Sign in is recorded in Lane D's `receipts/a2041/owner-phone/135-sign-in-covered-1747.png`.

In desktop Chromium, holding layout at 844 and reporting 620 visible left Sign in at y760 and the floor bar at y836, while the existing Seat dialog already fit at y596. Resizing the actual viewport brought the floor bar back without reload. A browser-only preview drew the More sheet 224 px above its bar when the inset was counted twice. Subtracting the duplicate inset closed that gap. The owner's handset response to the change remains unverified.
