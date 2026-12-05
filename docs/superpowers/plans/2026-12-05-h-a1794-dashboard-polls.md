# Share Dashboard refresh timers (A1794)

**Goal.** Diagnostics and Demo printer use the shared `TickingClock`. Overview uses the shared
live query already supplied by `DashboardApi`. Staff keep the refresh behavior they use today.
[A1794 item 8 and A1795 measure 3](../specs/2026-12-02-one-of-each-ui-design.md). Both delivery
views, the other polls, kitchen-board read deadlines and arrow keys follow separately.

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

## Tests and finish

- [ ] Extend `scripts/shared-display-clocks.test.ts` to count literal `setInterval(` calls
  across Dashboard production TypeScript as it does for Till. Allow one each in `api/pairing-hold.ts`,
  `dashboard-app.ts`, `screens/servers-screen.ts` and `widgets/order-detail-dialog.ts`, and four
  in `screens/printers-screen.ts`. The source check can match comments and misses aliases and
  recurring timeouts. First run it with root Vitest and expect the three converted screens to fail.
  After the move, inject one old interval in a throwaway worktree and verify that the check rejects it.
- [ ] Run the existing Diagnostics and Demo printer Chromium files and keep their assertions.
  In `apps/dashboard/src/screens/dashboard-overview-screen.test.ts`, mount the four timer cases
  with `LiveData`. Confirm at 30 seconds that only overdue reads recur. At 60 seconds both queries
  tick independently. Detach and confirm both stop. Keep the no-overlap assertion and verify the
  missed tick runs once when the slow read settles. Preserve the two error-field assertions and
  recovery. Run all three screen files and the root source check after the move. Run the unedited
  lane fiscal and published-sale checks before finishing.
- [ ] Name Diagnostics and Demo printer in the existing `TickingClock` catalogue entry in
  `docs/developers/shared-pieces.md`. Update the A1794 line in `docs/backlog.md`. Sign off and finish
  one PR.

**Expected size.** About 15 production lines added and 42 removed, about 55 test and guard lines
added and 25 replaced or removed, and two short documentation edits.
