# A1693 Calendar season-chip tests

Restore the dashboard browser checks for opening Calendar from season links and search, and for protecting an unsaved season draft. The existing suite should pass with every assertion preserved.

- Reproduce with `pnpm --filter @waitron/dashboard exec vitest run src/dashboard-app.search-modules.test.ts`. The existing checks expect `Spring` and receive `undefined` when they look in the Year view’s shadow root.
- In `apps/dashboard/src/dashboard-app.search-modules.test.ts`, have `calendarChips` query the children of the existing `opening-hours-year` element. The Calendar screen places the shared header there. Keeping the Year lookup means the tests still fail if search opens Month or Week. Estimate one changed test line and zero product lines.
- Run `pnpm --filter @waitron/dashboard exec vitest run src/dashboard-app.search-modules.test.ts src/navigation.test.ts src/nav-destinations.test.ts src/nav-search.test.ts` and `pnpm --filter @waitron/dashboard exec vitest run src/dashboard-app.test.ts -t '[Cc]alendar|Opening hours'`. In the disposable branch review, verify that redirecting the seasons search to Month still fails the viewport test’s existing Spring assertion.
