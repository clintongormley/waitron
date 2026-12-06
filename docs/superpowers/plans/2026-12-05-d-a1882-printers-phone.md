# A1882 · Printers at phone width

After #5298 landed on 6 December, the Queue kept its pinned menu for **View printout** and
**Reprint** and its separate **Print on another printer** action. The watcher’s 13:02 clearance
keeps those controls. Below 440 px, 4 px horizontal cell padding and a 168 px minimum for Status
keep the leading text clear of the menu. Dates remain to the right in the same scroll region.

The Lane D queue records the owner’s answer on 5 December while reviewing #5260, “Land it, and fix the phone layout next (Recommended)”. The watcher’s 18:40 and 18:45 notes assign this next, using the layout landed in #5158 (`619e6ddfc9`). The [Printers design](../specs/2026-12-01-printers-page-design.md) decisions 4 and 12 and the Page head frames cover the title, Add and the leading Printer columns.

## What staff will be able to use

At 390 px in English, Spanish, Catalan and Valencian, staff can read the Agents list and the Queue’s Printout, Printer and Status without scrolling sideways. Later Queue columns and actions remain in the shared table’s sideways scroll region. That is this plan’s layout choice for Queue. Decision 12 already allows sideways scrolling after Name and Status on Printers. Saved column choices, Filters, preview and Reprint stay available.

The 390 px Chromium demo check on `8ebe2dd15f` used populated rows from the existing screen fixtures. In all four languages the shell and each table frame fit, with 8 px side gutters and at least 62 px between Add and the selected tab’s top. Keep the shell’s gutters, `pageTitleStyles`, and `wt-tabs` on its own row, with a short Spanish label for the third tab. Printer Name and Status already share the opening view with the pinned row menu. The re-add hint computes to 13 px, matching the design’s Status second line. Retain the hint’s size and wrap checks.

## Build and check

- [ ] In `apps/dashboard/src/screens/printers-screen.test.ts`, add “the Print queue tab at phone width” using the existing failed and completed jobs and shared `loadPhoneFont()`. At 390 px in all four languages, check that the failed row’s Status column ends inside the frame before any sideways scroll. With the fixture in its default column order that covers Printout and Printer too. Reach View and Reprint on the completed row inside the scroll region. Extend “the Agents tab at phone width” to all four languages. Assert that the existing two populated rows fit the frame and keep the hit checks on each pinned menu. Pass `false` for the shared helper’s optional overflow assertion and rename the case for the new fit. Run the new cases before changing the screen and record their failing assertions.
- [ ] Use the shared `wrap-to-fit` on Agents and on Queue when the screen is less than 440 px wide. Keep the Agents box tag whole. Give Queue Status at least 184 px and keep the later dates and controls on one line within each cell. Stack the two Queue action buttons on phones so both full labels can fit inside the scroll area. Use «Impressores» as the page title in Catalan and Valencian and «Agentes» as the Spanish tab label. The watcher cleared the scope change on 6 December at 06:36 after the Claude and Lane P reviews. The Chromium trial at 390 px found the Catalan actions reached left of the visible frame when placed side by side, and that 184 px put Status inside the frame in all four languages.
- [ ] Run `pnpm --filter @waitron/dashboard exec vitest run src/screens/printers-screen.test.ts -t 'tab at phone width' --reporter=default` and confirm the new cases ran along with the existing Printers cases. Run the affected printer accessibility and search files and Dashboard typecheck. Compare all three populated tabs at 390 px and desktop width in all four languages and both themes. Include the unchanged Add placement and 13 px hint and show how the Queue scroll region reaches the later columns. Submit the comparison for the design’s Impeccable finish review through lane P and then the owner under the queue’s picture rule.

One PR. The two tables, localized headings, matching guide wording and focused browser checks are in scope. The watcher’s 06:52 note also clears one Spanish tab label across desktop and search and a small adjustment so the Spanish and Catalan desktop Queue actions fit at 1440 px. The rest of the A1776 design stays in its backlog entry. A1882 is tracked in the lane queue.

The watcher cleared the original plan at 00:53 on 6 December with three changes. Keep `phoneAgents`, with
its long kitchen name and host, in the fit check. Let the name and host wrap in the Agents table
if the shared setting alone is insufficient. Keep the Queue layout changes below 440 px. Include a 390 px Queue picture with a long Spanish or Catalan Status for the visual review.
