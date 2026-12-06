# A1882 · Printers at phone width

After #5298 landed on 6 December, the Queue kept its pinned menu for **View printout** and
**Reprint** and its separate **Print on another printer** action. The watcher’s 13:02 clearance
keeps those controls. Below 440 px, 4 px horizontal cell padding and a 168 px minimum for Status
keep the leading text clear of the menu. Dates remain to the right in the same scroll region.

The Lane D queue records the owner’s answer on 5 December while reviewing #5260, “Land it, and fix the phone layout next (Recommended)”. The watcher’s 18:40 and 18:45 notes assign this next, using the layout landed in #5158 (`619e6ddfc9`). The [Printers design](../specs/2026-12-01-printers-page-design.md) decisions 4 and 12 and the Page head frames cover the title, Add and the leading Printer columns.

## What staff will be able to use

At 390 px in English, Spanish, Catalan and Valencian, staff can read the Agents list and the Queue’s Printout, Printer and Status without scrolling sideways. Scroll across the Queue for later columns, including dates and Print on another printer. The View printout and Reprint menu stays pinned. Decision 12 already allows sideways scrolling after Name and Status on Printers. Saved column choices and Filters stay available.

The 390 px Chromium demo check on `8ebe2dd15f` used populated rows from the existing screen fixtures. In all four languages the shell and each table frame fit, with 8 px side gutters and at least 62 px between Add and the selected tab’s top. Keep the shell’s gutters, `pageTitleStyles`, and `wt-tabs` on its own row, with a short Spanish label for the third tab. Printer Name and Status already share the opening view with the pinned row menu. The re-add hint computes to 13 px, matching the design’s Status second line. Retain the hint’s size and wrap checks.

## Build and check

- [ ] In `apps/dashboard/src/screens/printers-screen.test.ts`, use the existing failed and completed jobs and shared `loadPhoneFont()`. At 390 px in all four languages, check that the failed job’s Status text fits before the pinned menu without scrolling. With the fixture in its default column order that covers Printout and Printer too. Reach the move action after scrolling and View printout and Reprint from the pinned menu. Extend the Agents cases to all four languages and check that the populated rows fit and their menus can be tapped. Run the cases before changing the screen and record their failing assertions.
- [ ] Use the shared `wrap-to-fit` on Agents and on Queue below 440 px. Keep the Agents box tag whole and later Queue dates on one line. The watcher’s 06:36 clearance covered the phone Queue layout. The 13:02 clearance sets 4 px horizontal padding and a 168 px Status minimum beside the menu added by #5298. Use «Impressores» as the page title in Catalan and Valencian and «Agentes» as the Spanish tab label.
- [ ] Run `pnpm --filter @waitron/dashboard exec vitest run src/screens/printers-screen.test.ts -t 'tab at phone width' --reporter=default` and confirm the new cases ran along with the existing Printers cases. Run the affected printer accessibility and search files and Dashboard typecheck. Compare all three populated tabs at 390 px and desktop width in all four languages and both themes. Include the unchanged Add placement and 13 px hint and show how the Queue scroll region reaches the later columns. Submit the comparison for the design’s Impeccable finish review through lane P and then the owner under the queue’s picture rule.

One PR. The two tables, localized headings, matching guide wording and focused browser checks are in scope. The watcher’s 06:52 note also clears one Spanish tab label across desktop and search and a small adjustment so the Spanish and Catalan desktop Queue actions fit at 1440 px. The rest of the A1776 design stays in its backlog entry. A1882 is tracked in the lane queue.

The watcher cleared the original plan at 00:53 on 6 December with three changes. Keep `phoneAgents`, with
its long kitchen name and host, in the fit check. Let the name and host wrap in the Agents table
if the shared setting alone is insufficient. Keep the Queue layout changes below 440 px. Include a 390 px Queue picture with a long Spanish or Catalan Status for the visual review.
