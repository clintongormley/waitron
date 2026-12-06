# A1882 · Printers at phone width

The Lane D queue records the owner’s answer on 5 December while reviewing #5260, “Land it, and fix the phone layout next (Recommended)”. The watcher’s 18:40 and 18:45 notes assign this next, using the layout landed in #5158 (`619e6ddfc9`). The [Printers design](../specs/2026-12-01-printers-page-design.md) decisions 4 and 12 and the Page head frames cover the title, Add and the leading Printer columns.

## What staff will be able to use

At 390 px in English, Spanish, Catalan and Valencian, staff can read the Agents list and the Queue’s Printout, Printer and Status without scrolling sideways. Later Queue columns and actions remain in the shared table’s sideways scroll region. That is this plan’s layout choice for Queue. Decision 12 already allows sideways scrolling after Name and Status on Printers. Saved column choices, Filters, preview and Reprint stay available.

The 390 px Chromium demo check on `8ebe2dd15f` used populated rows from the existing screen fixtures. In all four languages the shell and each table frame fit, with 8 px side gutters and at least 62 px between Add and the selected tab’s top. Keep the shell’s gutters, `pageTitleStyles`, and `wt-tabs` on its own row, including its built-in scroll for Spanish. Printer Name and Status already share the opening view with the pinned row menu. The re-add hint computes to 13 px, matching the design’s Status second line. Retain the hint’s size and wrap checks.

## Build and check

- [ ] In `apps/dashboard/src/screens/printers-screen.test.ts`, add “the Print queue tab at phone width” using the existing failed and completed jobs and shared `loadPhoneFont()`. At 390 px in all four languages, check that the failed row’s Status column ends inside the frame before any sideways scroll. With the fixture in its default column order that covers Printout and Printer too. Reach View and Reprint on the completed row inside the scroll region. Extend “the Agents tab at phone width” to all four languages. Assert that the existing two populated rows fit the frame and keep the hit checks on each pinned menu. Pass `false` for the shared helper’s optional overflow assertion and rename the case for the new fit. Run the new cases before changing the screen and record their failing assertions.
- [ ] In `apps/dashboard/src/screens/printers-screen.ts`, add `wrap-to-fit` to Queue and Agents. In `printer-list-presentation.ts`, scope Queue’s smaller cell padding (`--wt-space-1`) and wrapping `job-actions` group to the existing below-440-px container query. This measures the screen for Queue. The Chromium trial put Queue’s Status right edge at x=196–242 after wrapping and compact padding, down from x=473–591, inside the frame’s x=382 edge in all four languages. A separate Status width cap did not change those numbers. Its later columns still scroll. Agents fit the 372 px frame in the trial with `wrap-to-fit` alone. Leave the rendering and action handlers in place.
- [ ] Run `pnpm --filter @waitron/dashboard exec vitest run src/screens/printers-screen.test.ts -t 'tab at phone width' --reporter=default` and confirm the new cases ran along with the existing Printers cases. Run the affected printer accessibility and search files and Dashboard typecheck. Compare all three populated tabs at 390 px and desktop width in all four languages and both themes. Include the unchanged Add placement and 13 px hint and show how the Queue scroll region reaches the later columns. Submit the comparison for the design’s Impeccable finish review through lane P and then the owner under the queue’s picture rule.

One PR. About 2–6 product lines in `printers-screen.ts` (5,716 of 5,750 allowed), 8–16 in `printer-list-presentation.ts`, and 45–75 test lines. Scope is the two table layouts and their browser checks. The rest of the A1776 design stays in its backlog entry. A1882 is tracked in the lane queue.

The watcher cleared this plan at 00:53 on 6 December with three changes. Keep `phoneAgents`, with
its long kitchen name and host, in the fit check. Let the name and host wrap in the Agents table
if the shared setting alone is insufficient. Put `[data-test=jobs-table]` and its `job-actions`
part in their own below-440-px rule in `printer-list-presentation.ts`, which measures the screen.
Include a 390 px Queue picture with a long Spanish or Catalan Status for the visual review.
