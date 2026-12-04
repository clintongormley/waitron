# Share the Till kitchen-screen timers (A1794)

**Goal.** Pass, Station and the kitchen-screen notice use one shared clock for their existing
15-second refresh. Staff see the same screens and updates.
[Spec, A1794 item 8 and A1795 measure 3](../specs/2026-12-02-one-of-each-ui-design.md).
Other server polls, both print-delivery views and arrow keys follow separately. Copy, layout,
API calls and connection interests stay as they are.

**Product.** Add an optional `onTick?: () => void` to the fourth-argument options of
`packages/ui/src/ticking-clock.ts`. Each tick still updates `now`. With `onTick` supplied, call
it regardless of `shouldUpdate` and skip the clock's redraw. Keep the existing redraw path by
default. In `apps/till/src/screens/till-pass-screen.ts`, `screens/till-station-screen.ts` and
`kitchen-screen-notice.ts`, register `new TickingClock(this, REFRESH_MS, undefined,
{ onTick: () => void this.#refresh() })` (the notice calls `#check`). Remove their interval fields
and manual start and clear. The first timed read is after 15 seconds. Keep each initial read or
seeded board on its existing path and the Pass display clock separate from its server refresh.
Keep the existing live-event queue for Pass and Station. `liveGate` runs its event reads without
queuing. `queuedLiveRefresh` runs one event read at a time and queues one follow-up, while timed
reads can overlap. Keep the 25-second read limit, disconnect cancellation and reply ordering
with the two screens. The notice keeps its existing read ordering and events.

**Tests and finish.**

- [ ] Extend `scripts/shared-display-clocks.test.ts`. With `sourceFilesIn`, count direct `setInterval(`
  calls in Till `.ts` files, excluding tests, declarations and `testing/`. Allow at most one
  current call each in `till-app.ts`, `api/battery-report.ts`, `screens/till-enrol-screen.ts` and
  `state/live-gate.ts`. The list shrinks when an exception goes away. The before-change failure
  must name exactly the three kitchen files. Point the failure to `TickingClock` and `liveGate`.
  Reuse the root source-check pattern and keep lint configuration out of this slice. The check
  reads text, can match comments and misses aliases, recurring timeouts and code outside the Till.
- [ ] In `packages/ui/src/ticking-clock.test.ts`, give the clock an `onTick` callback and a redraw
  condition that returns false. Connect, advance to just before the first tick, cross it, then
  disconnect. Advance another interval, set the redraw condition to true, reconnect and advance
  another full interval. Expect zero calls before the first tick, one at the first tick and while
  detached, and two only after the first reconnected tick. Expect zero redraws throughout. Watch
  the missing callback assertion fail before building.
- [ ] Run the shared clock, source check and existing `till-pass-screen.test.ts`,
  `till-station-screen.test.ts` and `kitchen-screen-notice.test.ts` after the move. Keep their
  lifecycle, slow-read, stale and re-boot assertions. Restore one old call in a disposable copy to
  prove the source check rejects it. Run the unedited lane fiscal and published-sale checks.
- [ ] Update `docs/developers/shared-pieces.md` with `onTick` for a standalone timer, `liveGate`
  for a timer with live events and `queuedLiveRefresh` for ordered events. Update `docs/backlog.md`
  with the remaining polls, including the shared read-limit work beyond this slice. Sign off and
  finish one PR with two run-it reviews for the UI-to-Till contract.

**Expected size.** About 15 production lines added and 24 removed, 45 test and guard lines
added, plus the catalogue and backlog lines. No generated files.
