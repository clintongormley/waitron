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

- [ ] Extend `scripts/shared-display-clocks.test.ts` to match exact literal `setInterval(` counts
  across production TypeScript in `apps/dashboard/src/` and `packages/*/src/dashboard/`. Expect one
  each in the app's `api/pairing-hold.ts`, `dashboard-app.ts`, `screens/servers-screen.ts` and
  `widgets/order-detail-dialog.ts`, plus four in `screens/printers-screen.ts`. Expect one each in
  the modules' `conflict-recovery.ts`, `sumup-add-reader.ts`, `model-watch.ts` and
  `prep-stations-screen.ts`. The text check can match comments and misses aliases and recurring
  timeouts. Run `pnpm exec vitest run scripts/shared-display-clocks.test.ts` and expect the three
  converted screens to fail before the move. Afterward, restore one raw interval in a throwaway
  worktree under `mktemp -d` and verify that the check rejects it.
- [ ] Keep the assertions in `diagnostics-screen.test.ts` and `demo-printer-screen.test.ts`.
  In `apps/dashboard/src/screens/dashboard-overview-screen.test.ts`, mount the four timer cases
  with `LiveData`. At 30 seconds only overdue reads recur. At 60 seconds both queries tick
  independently. Detach and confirm both stop. In the slow-read case, the second overdue read
  stays in flight through a tick. The count stays at two until it resolves, then reaches three
  at once and four on the next 30-second tick. Preserve the two error-field assertions and
  recovery. Run all three Chromium files and the root check after the move. Run the unedited
  lane fiscal and published-sale checks before finishing.
- [ ] Name Diagnostics and Demo printer in the existing `TickingClock` catalogue entry in
  `docs/developers/shared-pieces.md`. Update the A1794 line in `docs/backlog.md`. Sign off and finish
  one PR.

**Expected size.** About 15 production lines added and 42 removed, about 55 test and guard lines
added and 25 replaced or removed, and two short documentation edits.
