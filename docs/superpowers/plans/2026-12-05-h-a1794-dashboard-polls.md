# Share Dashboard refresh timers (A1794)

**Goal.** Diagnostics and Demo printer use the shared `TickingClock`. Overview uses the shared
live query already supplied by `DashboardApi`. Prep stations keeps its routing and coverage
refreshes in that same live data service. Staff keep the refresh behavior they use today.
[A1794 item 8 and A1795 measure 3](../specs/2026-12-02-one-of-each-ui-design.md). Both delivery
views, the other polls, kitchen-board read deadlines and arrow keys follow separately. The next
Dashboard refresh slice is `packages/venue-service/src/dashboard/model-watch.ts`.

## Product

- `apps/dashboard/src/screens/diagnostics-screen.ts` registers `new TickingClock(this, POLL_MS,
  undefined, { onTick })`. Its tick calls `void this.#refresh(true)` while unpaused. Delete
  the timer field, setup and cleanup. Keep the 1,500 ms cadence, immediate active read,
  review-description abort and existing in-flight check.
- `apps/dashboard/src/screens/demo-printer-screen.ts` registers a 2,000 ms `TickingClock` with
  `onTick: () => void this.#load()` and keeps the initial load in `connectedCallback`. Delete
  the local timer and disconnect override. Both timed and manual reads retain the existing
  background client and in-flight check.
- `apps/dashboard/src/screens/dashboard-overview-screen.ts` drops its fallback timer and the
  busy flag used by that timer. The screen's sole product host passes `DashboardApi`, which
  creates `LiveData`. Keep both `DashboardQueries` reads and their error fields. LiveData owns
  their intervals (30 seconds for overdue orders and 60 for sales), in-flight reads and teardown.
- `packages/venue-service/src/dashboard/prep-stations-screen.ts` drops its local timer.
  Dashboard supplies LiveData through the venue-service module context. Keep the existing
  routing and pass-coverage observers and their one-minute refresh settings.

## Tests and finish

- [ ] Extend `scripts/shared-display-clocks.test.ts` to match exact literal `setInterval(` counts
  across production TypeScript in `apps/dashboard/src/` and `packages/*/src/dashboard/`. Expect one
  each in the app's `api/pairing-hold.ts`, `dashboard-app.ts`, `screens/servers-screen.ts` and
  `widgets/order-detail-dialog.ts`, plus four in `screens/printers-screen.ts`. Expect one each in
  the modules' `conflict-recovery.ts`, `sumup-add-reader.ts` and `model-watch.ts`. The text check can
  match comments and misses aliases and recurring timeouts. Run `pnpm exec vitest run scripts/shared-display-clocks.test.ts` and expect the four
  converted screens to fail before the move. Afterward, restore one raw interval in a throwaway
  worktree under `mktemp -d` and verify that the check rejects it.
- [ ] Keep the Diagnostics and Demo printer browser assertions. In `live-queries.test.ts`, pin
  the two Overview refresh periods. Use the existing LiveData tests for the scheduling and
  in-flight rule. Mount the Overview error and detach cases with LiveData. Move the Prep stations
  timer cases onto LiveData for the closure notes, passive routing refresh, detach and pass
  coverage. Run the four screen files, the live-query test and the root check. Run the unedited
  lane fiscal and published-sale checks before finishing.
- [ ] Name Diagnostics and Demo printer in the existing `TickingClock` catalogue entry in
  `docs/developers/shared-pieces.md`. Update the A1794 line in `docs/backlog.md`. Sign off and finish
  one PR.

**Expected size.** About 16 production lines added and 43 removed. Including the Prep stations
test changes, about 80 test and guard lines added and 110 removed. Claude reviewed the plan. The watcher
cleared it with the Prep stations and test changes on 2026-12-05 at 05:42 in Lane H's questions.
