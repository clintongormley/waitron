# A1984 · Keep the held course’s fold mark beside its title

## Reuse search

`rg -n 'wt-course-heading|section-title|data-group-drag' apps/till/src packages/ui/src` found the shared course toggle in `wt-course-heading.ts` and the Till’s drag target in `sent-orders-styles.ts`. Adjust the shared toggle’s layout. Keep the existing drag target, its tap height and the separate More, Fire and Serve all controls.

## Current design and pieces used

The owner approved order boards b1 and b6 and sections 2 and 10 of the [order spec](../specs/2026-12-09-phone-order-screen-quieter-design.md) on 9 December. [Expand and collapse](../../../DESIGN.md#expand-and-collapse) keeps the triangle at the left of the course title. `wt-course-heading` draws both the title toggle and the existing action group. The Till supplies More through `wt-row-actions` and Fire and Serve all through `wt-button` and the existing styles.

## Smallest usable result

Staff see the fold mark beside the first line of the course name, even when a long title wraps. The same 390 px Till check failed before #6061 on the Mac and passes in #6061’s Linux CI. On current main, the held title’s inline drag area takes 167.81 px of a 170.23 px title column. The triangle and its margin take another 14.25 px, so the title drops to the next line. A browser probe that gave the existing toggle a flex row with aligned text baselines kept the triangle and first title line together and passed the ten English heading checks.

- In `packages/ui/src/components/wt-course-heading.ts`, place the triangle and the title on a flex row. Keep the existing rule that moves the whole action group below the title when the heading is too narrow.
- In `wt-course-heading.test.ts`, use a wrapping title that consumes the left column and check that its first line and the triangle stay together. Watch it fail before the CSS change. Rerun the shared heading tests and the existing `sent-orders.test.ts` checks in English and Spanish, including the 309 px stacked case and drag. Leave the existing checks intact.
- Check the held heading in Chromium at 390 px and at till width in both themes and languages. Update the course-heading descriptions in `shared-pieces.md` and `design-system.md` to name where the triangle sits. The remaining order-screen work in the Till backlog stays open.

Expected size is two or three CSS lines, about 20 test lines and one sentence in each shared-piece description.
