# A1984 · Keep the course title together on the Till

## Reuse search

`rg -n 'course-toggle|course-heading|data-group-drag|sentStateWords' apps/till/src packages/ui/src` found the shared `wt-course-heading`, the Till’s `sent-orders.ts` title and press target, and `sentStateWords` with `till-fired-ago` for elapsed time. Keep those pieces and extend the existing title layout. `rg -n '▾|▸' packages/ui/src/components` found the same filled glyph in `wt-disclosure`; reuse the course heading’s existing glyph and size it there. Done uses the disclosure with its own heading and sits outside this cut.

## Current design and pieces used

[DESIGN.md](../../../DESIGN.md#current-drawings) names b1 frames 1–3 and b6 frame 13 and the [order spec](../specs/2026-12-09-phone-order-screen-quieter-design.md) §§2 and 10, approved by the owner on 9 December. The older `till/d`, `g`, `af` 1 and the order columns of `m` and `s` are set aside. Course headings use the existing `packages/ui/src/components/wt-course-heading.ts` toggle and `end` slot, the Till’s `sentHeldActions` with `wt-row-actions` and `wt-button`, the existing folded count in `sent-orders.ts`, and `till-fired-ago` for the fired title. Follow the leading triangle and Spanish Fire spacing in DESIGN.md.

## One pull request

Staff can read a long held title as one phrase on the phone and wide Till. Keep the 44 px heading drag target and the existing action group. Include a picture where More, Fire and Serve all drop below the title. No approved frame draws that case, so leave button placement to the current shared layout and send the pictures to the watcher for a decision. Per-course Forgotten styling remains in A1984 PR 5.

- In `apps/till/src/widgets/sent-orders.test.ts`, use the existing long held fixture and browser range checks. At the panel width that reproduces the 1180 px screenshot, assert that the separator follows the course name’s last line and that any following wrapped title text starts from the title’s left edge. Watch the original layout fail. In `sent-orders.ts`, put the already-formatted name, dot and state in one inline wrapper inside the held title’s existing drag target. Keep the selectors, pointer handlers and tap height in `sent-orders-styles.ts`. Run `sent-orders.test.ts`, `sent-orders.reorder.test.ts` and the existing Till heading and grip tests.
- In `packages/ui/src/components/wt-course-heading.test.ts`, check that the existing glyph grows while it stays beside the first line. Watch it fail at the current size. Size the glyph in `wt-course-heading.ts` with an existing type token and compare its ink with b1 and b6. Rerun the shared heading suite and its accessibility cases. Update the course-heading entries in `docs/developers/shared-pieces.md` and `docs/developers/design-system.md`.
- Capture open and folded held headings and the fired heading at 390 and 1180 in English and Spanish, light and dark. Compare the Spanish 390 px fired title with b1 frame 3. Check whether it can fit beside Serve all with the existing text, age format and button dimensions. Include the result in the gallery so Lane P can judge the line break. The finished branch needs the normal reviews, Lane P’s verdict and green current-head CI before landing.

Expected size is about 10 production lines, 35 test lines and one phrase in each shared-piece description. The other A1984 work stays in the Till backlog.
