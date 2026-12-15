# A1984 · Keep the course title together on the Till

## Reuse search

`rg -n 'course-toggle|course-heading|data-group-drag|sentStateWords' apps/till/src packages/ui/src` found `wt-course-heading`, the Till’s press target in `sent-orders.ts`, and `sentStateWords` with `till-fired-ago` for elapsed time. Keep these pieces and extend the title layout. `rg -n '▾|▸|leading-marker' apps packages` found the same filled glyph in `wt-disclosure`, whose only product caller of `leading-marker` is Till Order’s Done section. Share the fold mark between those two headings.

## Current design and pieces used

[DESIGN.md](../../../DESIGN.md#current-drawings) names b1 frames 1–3 and b6 frame 13 and the [order spec](../specs/2026-12-09-phone-order-screen-quieter-design.md) §§2 and 10, approved by the owner on 9 December. The older `till/d`, `g`, `af` 1 and the order columns of `m` and `s` are set aside. Course headings use the existing `packages/ui/src/components/wt-course-heading.ts` toggle and `end` slot, the Till’s `sentHeldActions` with `wt-row-actions` and `wt-button`, the existing folded count in `sent-orders.ts`, and `till-fired-ago` for the fired title. Done keeps `wt-disclosure`. Follow the leading triangle and Spanish Fire spacing in DESIGN.md.

## One pull request

Staff can read a long held title as one phrase on the phone and wide Till. Keep the 44 px heading drag target and the existing action group. Include a picture where More, Fire and Serve all drop below the title. No approved frame draws that case, so leave the current shared placement and send the pictures to the watcher for a decision. Per-course Forgotten styling remains in A1984 PR 5.

- In `apps/till/src/widgets/sent-orders.test.ts`, use `longHeld()` with one released and one held dish so More, Fire and Serve all appear. At the wide example’s 420 px order column and the 390 px phone, use text ranges to check that the dot follows the course name’s last line and any wrapped title line starts from the title’s left edge. Watch the original layout fail on the wide case. In `sent-orders.ts`, put the formatted name, dot and state in one wrapper inside the held title’s existing drag target. Keep the selectors, pointer handlers and tap height in `sent-orders-styles.ts`. Run `sent-orders.test.ts`, `sent-orders.reorder.test.ts` and the existing Till heading and grip tests.
- Share the fixed 10 × 6 px fold mark in `packages/ui/src/fold-marker.ts`, as the boards draw it (`order.html`, `.ch.fold` and `.ch.open`). Use spacing tokens, as in `wt-table-token.ts`. Test its size and direction once in `fold-marker.test.ts` and watch the old glyph fail. The course heading and disclosure tests check that it sits beside each title. Compare heading height and first-line placement at both widths. Update the two shared-piece guides and record the proposed triangle size for DESIGN.md in the PR’s design-rule line. Claude read the plan on 15 December, and the watcher cleared it with these amendments at 00:35.
- Capture open and folded held headings and the fired heading at 390 and 1180 in English and Spanish, light and dark. Use the same screens to show Done and the three actions alongside or below the long title. At 390 px in Spanish, measure the short fired title beside Serve all. Fix an avoidable break here if the whole phrase fits with the existing text, age format and button dimensions. If space requires the break, keep the age phrase together and show the result to Lane P. Keep pictures in Lane K receipts. The branch needs the normal reviews, Lane P’s verdict and green current-head CI before landing.

Expected size is about 25 production lines, 45 test lines and a phrase about the shared mark in each guide. The other A1984 work stays in the Till backlog.
