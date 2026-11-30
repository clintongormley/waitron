# A1693 Calendar season-chip tests

Restore the dashboard browser checks for opening Calendar from season links and search, and for protecting an unsaved season draft. The existing suite should pass with every assertion preserved.

- Reproduce the failure with `pnpm --filter @waitron/dashboard exec vitest run src/dashboard-app.search-modules.test.ts`. The existing checks expect `Spring` and receive `undefined` when they look inside the Year view.
- In `apps/dashboard/src/dashboard-app.search-modules.test.ts`, have `calendarChips` query `season-chips` in the shadow root returned by the existing `calendar(el)` helper. The Calendar screen renders the chips in its shared header. Keep the change to that helper. Estimate one added and four removed test lines. Zero product lines.
- Rerun the whole search suite plus the Calendar cases in `dashboard-app.test.ts` and `navigation.test.ts`. Run the Venue Service dashboard’s `src/dashboard/opening-hours` and `src/dashboard/season-chips.test.ts` tests for the shared header and chip actions. A missing Spring chip must still fail the search suite.
