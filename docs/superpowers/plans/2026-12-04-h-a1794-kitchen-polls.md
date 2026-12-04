# Share the Till kitchen-screen timers (A1794)

**Goal.** Staff can keep Pass, Station or the kitchen-screen notice open and see changes on the
same 15-second schedule. One shared clock runs the three timers.
[Spec, A1794 item 8 and A1795 measure 3](../specs/2026-12-02-one-of-each-ui-design.md).
This slice covers the three kitchen views. The other server polls, both print-delivery views and
arrow keys follow separately. Copy, layout, API calls and connection interests stay as they are.

**Product.** Add an optional `onTick?: () => void` callback to the existing fourth-argument options
of `packages/ui/src/ticking-clock.ts`. When supplied, it takes the place of the default redraw.
Keep the existing clock API and its display behaviour. In `apps/till/src/screens/till-pass-screen.ts`,
`screens/till-station-screen.ts` and `kitchen-screen-notice.ts`, register `new TickingClock(this,
REFRESH_MS, undefined, { onTick: () => void this.#refresh() })` (the notice calls `#check`). Remove
those views' interval fields and manual start and clear. The clock calls back after 15 seconds,
then every 15 seconds while attached. Keep each initial read or seeded board on its existing path.
Keep the Pass and Station live-event queue separate, timed reads free to overlap, and each read's
25-second limit, disconnect cancellation and reply ordering. Notice reads keep their current
ordering and event rules. Keep the Pass display clock separate from its server refresh.

**Tests and finish.**

- [ ] Add `scripts/shared-till-refresh-timers.test.ts`. Use `sourceFilesIn` to check direct
  `setInterval(` calls in Till production TypeScript. Allow one existing call each in `till-app.ts`,
  `api/battery-report.ts`, `screens/till-enrol-screen.ts` and `state/live-gate.ts`. Before the change
  the failure must identify exactly the three kitchen files. The check reads text and misses
  aliased calls, recurring timeouts and code outside the Till.
- [ ] Add one `packages/ui/src/ticking-clock.test.ts` case. Advance to just before the first tick,
  then cross it, disconnect, advance another interval and reconnect. Expect zero, one, one, then
  two callback calls and zero redraws throughout. Observe the missing callback fail before building.
- [ ] Run the shared clock, source check and existing `till-pass-screen.test.ts`,
  `till-station-screen.test.ts` and `kitchen-screen-notice.test.ts` after the move. Keep their existing
  lifecycle, slow-read, stale and re-boot assertions. Restore one old call in a disposable copy to
  prove the source check rejects it. Run the unedited lane fiscal and published-sale checks.
- [ ] Update `docs/developers/shared-pieces.md` and the remaining A1794 scope in `docs/backlog.md`.
  Sign off the changes and finish one PR with two run-it reviews for the UI-to-Till contract.

**Expected size.** About 15 production lines added and 24 removed, 40 test and guard lines
added, plus one catalogue line and one backlog line. No generated files.
