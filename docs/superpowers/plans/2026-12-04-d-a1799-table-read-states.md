# A1799 PR 2 implementation plan

The shared table shows grey rows while a read is pending and the shared waiting notice if it takes longer. On **System → Servers**, staff can choose **Try again** after a failed list read without leaving the page or repeating a box action. This is PR 2 of the [A1799 plan](2026-12-02-a1799-load-empty-error.md), within the owner's choices in [Round 2](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799).

Build on `70dfb5c016` from PR #5102 to reuse its timer, notice, shapes and empty text. The merge preview against `26a7322e63` succeeded. Review and open this slice against #5102 while it is open. After its squash merge, replay only this slice on main and retain the intervening Servers file-download change. Landing this slice requires the owner's screenshot decisions for both PRs and #5102 on main.

## Shared table

In `packages/ui/src/components/wt-data-table.ts`, drive the view from `loading` with `watchFirstRead`, `listReadShapes` and `firstReadNotice`. Cancel on settle or disconnect and restart if reconnected still loading. Keep `loadingMessage` as visually hidden `role="status"` text until the waiting notice takes over. Reuse the page language subscription and `readStateCopy(document.documentElement.lang)` for **Still waiting for the box…** and **Try again**. Use one frame around the shapes with the same corner token as the existing empty frame. The dashboard uses the 300 ms and 5 s stages. The 15 s recovery offer belongs to the till.

Add a `readError` property that takes `{ message: string; retry: () => void }`. Render it in the shared notice, above existing rows or in place of the empty message. Keep the retry button outside the alert text. When both error inputs are set, `errorMessage` keeps priority for callers' validation and action errors. Keep server-paged search, open filters and paging mounted. Outside server paging, close filters on a read error as for an existing error. Preserve each caller's decision about when to set `loading`, including on a later page read.

Start with a failing Chromium check in `wt-data-table.server-paging.test.ts`. With filters open, the read error should leave the controls, query and current rows in place and the button should call the supplied retry once. In `wt-data-table.test.ts`, check that loading uses the shared stages and clears when data arrives. Keep the plain-error and empty assertions. Add the read error with a retry to `wt-data-table.a11y.test.ts` in both themes. The shared timer and notice suites own the full timing, paint and accessibility checks.

## Servers

In `apps/dashboard/src/screens/servers-screen.ts`, pass the table a read error with list-failure wording from `apps/dashboard/src/i18n/strings.ts` and the existing reason from `codeMessage` when available. Wrap `#reread()` in a loading check and `try/finally` so retry reads once while pending. This uses the existing manual list read and apply order without replacing the live observation or re-running a box action. Servers supplies no rows to the table while its read has failed so staff cannot act on outdated box status. Keep the heading, intro, join area and separate dialog refusals.

Start with a failing case in `servers-screen.test.ts` where the first list read rejects, **Try again** reads the list once, and the recovered row appears. Keep the cases for read failure after a successful remove or clear. Run the `wt-data-table*.test.ts` suites, Servers suites, the affected screen suites, the existing read-retry guard and UI and Dashboard type checks. Loading callers are Access roles, Alerts, Device profiles, Handover intervals, Orders, Printers, Servers, Tax office, Units, Adjustment report and Staff roles.

## Evidence and scope

Update `docs/developers/design-system.md`, `docs/developers/shared-pieces.md`, both `apps/server/src/guide/{en,es}/servers.md` guides and the A1799 backlog line. Run the guide checks. Compare with Round 2's pictures at 390 and 1280 px in English and Spanish, light and dark. Show Servers loading, waiting, failure and empty. Show Handover intervals with a pending Returned invoices page turn and Alerts with its separate tables. Identify which other callers each layout represents. Post the comparison for the watcher and owner. Other screens' read errors stay in their planned adoption slices. Allow about 105 added and 25 removed product lines and 100 added and 20 removed test lines. Use two branch reviews for the new property between packages.
