# A1799 PR 2 implementation plan

The shared table shows grey rows while its first read is pending and the shared waiting notice if it takes longer. On **System → Servers**, staff can choose **Try again** after a failed list read without leaving the page or repeating a box action. This is PR 2 of the [A1799 plan](2026-12-02-a1799-load-empty-error.md), within the owner's choices in [Round 2](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799).

Build on `70dfb5c016` from PR #5102 to reuse its timer, notice, shapes and empty text. The merge preview against `5e4a65cd61` succeeded. When #5102 lands, rebase only this slice onto main, retaining the intervening Servers file-download change. Target #5102's branch if opening this PR before then.

## Shared table

In `packages/ui/src/components/wt-data-table.ts`, drive the loading view from `loading` with `watchFirstRead`, `listReadShapes` and `firstReadNotice`. Cancel on settle or disconnect and restart if reconnected still loading. Preserve `loadingMessage` as an accessible label until the waiting notice takes over. Reuse the page language subscription and `readStateCopy(document.documentElement.lang)` for **Still waiting for the box…** and **Try again**. Add a `readError` property that takes `{ message: string; retry: () => void }`. Render it in the shared inline notice and keep its button outside the alert text. Keep the existing `errorMessage` for callers such as Orders that can use it for validation. Keep server-paged search, open filters and paging mounted through all states, and use the existing empty frame. The dashboard uses the 300 ms and 5 s stages. The 15 s recovery offer belongs to the till.

Start with a failing Chromium check in `wt-data-table.server-paging.test.ts`. With filters open, the read error should leave the controls and query in place and the button should call the supplied retry once. In `wt-data-table.test.ts`, adapt the loading test to prove the table plugs into the shared stages and clears its loading view when data arrives. Keep the existing plain-error and empty assertions. The shared timer and notice suites own the full timing, paint and accessibility checks.

## Servers

In `apps/dashboard/src/screens/servers-screen.ts`, give the table a read error with localized list-failure wording and the existing reason from `codeMessage` when available. Put the new wording in `apps/dashboard/src/i18n/strings.ts`. Retry the list through `#reread()` so it uses the same apply order as other Servers reads. Use the existing loading state to prevent a second click while retry is pending. Keep the heading, intro, join area and current dialog behavior. The failed list continues to hide its row actions until a successful read. Keep write refusals in their own dialogs.

Start with a failing case in `servers-screen.test.ts` where the first list read rejects, **Try again** reads the list once, and the recovered row appears. Keep the existing cases for read failure after a successful remove or clear. Run the changed UI and Dashboard test files, the Servers accessibility and join suites, the existing read-retry guard and the UI and Dashboard type checks.

## Evidence and scope

Update the shared behavior in `docs/developers/design-system.md`, the **Servers** guides in `apps/server/src/guide/{en,es}/servers.md` and the A1799 backlog line. Run the guide checks. Compare loading, waiting, failure and empty states with Round 2's pictures at 390 and 1280 px in English and Spanish, light and dark. Show Servers and the shared table, including an existing paged caller with its filters. Post the comparison for the watcher and owner. Other screens' read errors stay in their planned adoption slices. Allow about 90 added and 25 removed product lines and 90 added and 20 removed test lines. Use two branch reviews for the new property between packages.
