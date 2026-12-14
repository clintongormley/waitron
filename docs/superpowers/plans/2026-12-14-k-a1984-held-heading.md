# A1984 · Keep the held course’s fold mark beside its title

## Reuse search

`rg -n 'wt-course-heading|section-title|data-group-drag' apps/till/src packages/ui/src packages/ui/demo` found the shared toggle in `wt-course-heading.ts` and the Till’s drag target in `sent-orders-styles.ts`. The demo headings are plain headings. Adjust the existing toggle and keep its tap height, the drag target and the separate More, Fire and Serve all controls.

## Current design and pieces used

The owner approved order boards b1 and b6 and sections 2 and 10 of the [order spec](../specs/2026-12-09-phone-order-screen-quieter-design.md) on 9 December. [Expand and collapse](../../../DESIGN.md#expand-and-collapse) keeps the triangle at the left of the course title. `wt-course-heading` draws both the title toggle and the existing action group. The Till supplies More through `wt-row-actions` and Fire and Serve all through `wt-button` and the existing styles.

## Smallest usable result

Staff see the fold mark beside the first line of the course name, even when a long title wraps. The same 390 px Till check failed before #6061 on the Mac and passes in #6061’s Linux CI. On current main, the held title’s inline drag area takes 167.81 px of a 170.23 px title column. The triangle and its margin take another 14.25 px, so the title drops to the next line. A browser probe that gave the existing toggle a flex row with aligned text baselines kept the triangle and first title line together and passed the ten English heading checks.

- In `packages/ui/src/components/wt-course-heading.ts`, place the triangle and the title on a flex row with aligned first text baselines. Keep the separate action group’s current wrap and the toggle’s tap area.
- In `wt-course-heading.test.ts`, give a boxed title the full title-column width so it cannot fit after an inline triangle in any font. Check that the triangle stays by the first line. Observe failure with the old CSS on the Mac and in Linux Chromium before checking the repair. Rerun the shared heading suite and the Till’s `sent-orders.test.ts` in English and Spanish, including the 309 px stacked layout and drag. Keep the existing assertions.
- Check the gap from the triangle to the title against b1 and b6 and inspect the heading at 390 px and till width, in both languages and themes. Update the two existing course-heading descriptions in `shared-pieces.md` and `design-system.md` as the shared-piece rule requires. The remaining order-screen work stays in the Till backlog.
- Record the cause and exact-head comparison in Lane K’s `questions.md`. Complete finish-branch and the lane’s picture check, then land on green current-head CI and record the main run.

Expected size is two or three CSS lines, about 20 test lines and a phrase in each shared-piece description.
