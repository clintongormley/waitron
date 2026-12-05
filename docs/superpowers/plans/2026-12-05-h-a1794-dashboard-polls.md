# Share Dashboard refresh timers (A1794)

**Goal.** Diagnostics, Demo printer and Overview keep their current refresh behavior and use
`TickingClock` for the timers they own. This is one slice of [A1794 item 8 and A1795 measure 3](../specs/2026-12-02-one-of-each-ui-design.md).
The other polls, both print-delivery views, kitchen-board read deadlines and arrow keys follow
separately. This slice changes timer ownership only.

## Product

- `apps/dashboard/src/screens/diagnostics-screen.ts` registers `new TickingClock(this, POLL_MS,
  undefined, { onTick })`. Its tick calls `void this.#refresh(true)` while unpaused. Keep the
  immediate active read and the review-description cleanup in their existing callbacks. The
  1,500 ms timer and the existing in-flight check retain their roles.
- `apps/dashboard/src/screens/demo-printer-screen.ts` registers a 2,000 ms `TickingClock` with
  `onTick: () => void this.#load()` and keeps the initial load in `connectedCallback`. Remove its
  timer field and disconnect override. Both timed and manual reads keep the existing background
  client and in-flight check.
- `apps/dashboard/src/screens/dashboard-overview-screen.ts` registers `TickingClock` with
  `OVERDUE_REFRESH_MS`, `startOnConnect: false` and an `onTick` that calls `#loadOverdue` only when
  no overdue read is in flight. Start it after the initial load kicks off and only when
  `api.liveData === undefined`, as today. The live query already supplies the 30,000 ms refresh
  for the normal Dashboard API. Remove the local timer and disconnect override.

## Tests and finish

- [ ] Extend `scripts/shared-display-clocks.test.ts` to reject literal `setInterval(` calls in
  the three named Dashboard screens. Run `pnpm exec vitest run scripts/shared-display-clocks.test.ts`
  and confirm the new case reports all three before the move and passes afterward. Restore one
  old timer in a disposable copy to prove the check catches its return. The check reads text and
  can match comments. Its scope is those three files and literal calls.
- [ ] Run `pnpm --filter @waitron/dashboard exec vitest run src/screens/diagnostics-screen.test.ts
  src/screens/demo-printer-screen.test.ts src/screens/dashboard-overview-screen.test.ts` before
  and after. Keep Diagnostics' pause, passive client and slow-read cases, Demo printer's two-second
  cadence and detach case, and Overview's overdue-only refetch, slow read, failure and live update
  cases. Run the unedited lane fiscal and published-sale checks before finishing.
- [ ] Update the existing `TickingClock` entry in `docs/developers/shared-pieces.md` and the A1794
  line in `docs/backlog.md`. Sign off and finish one PR.

**Expected size.** About 22 production lines added and 31 removed, 17 guard lines added, and two
short documentation edits. Product tests already exercise the behavior this slice preserves.
