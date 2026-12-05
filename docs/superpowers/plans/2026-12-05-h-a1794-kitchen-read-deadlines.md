# Share the Till kitchen-board read deadlines (A1794)

**Goal.** Pass and Station use the Till’s existing request deadline. A slow kitchen board still
shows new work, a hung refresh gives up after 25 seconds, and leaving the board cancels its reads.
[A1794 item 8 and A1795 measure 3](../specs/2026-12-02-one-of-each-ui-design.md).

**Product.** In `apps/till/src/screens/till-pass-screen.ts` and
`apps/till/src/screens/till-station-screen.ts`, replace the refresh timeout and the set of pending
controllers with the existing Till `limited(READ_LIMIT_MS, this.#refreshLifetime.signal)` from
`apps/till/src/state/draft-request.ts`. Give each attachment its own `AbortController` in
`connectedCallback`, before starting refresh work. In `disconnectedCallback`, stop the live-event
subscription and abort that attachment’s controller. Each refresh creates its own deadline, passes
that one signal through the existing load path and calls `limit.done()` in `finally`. Inline Pass’s
private `#bounded` wrapper into `#refresh`, its only caller. The shared helper already combines
cancellation with `AbortSignal.any` and clears the deadline as soon as the read settles.

The 15-second ticks may still overlap and `queuedLiveRefresh` still orders live-event reads.
Keep the current reply ordering, stale indicators and `device.unauthorized` handling. Initial
reads, user actions, the Station move-options limit, other polls and arrow keys stay outside this
slice. There is no copy or layout change.

**Tests and finish.**

- [ ] In `scripts/shared-display-clocks.test.ts`, check that the two board source files contain
  zero literal `setTimeout(` calls. Report paths and point failures to the Till `limited` helper.
  The check can match comments and misses aliases and calls outside these two files. Run it before
  changing the screens and expect both paths to fail. Reinsert one call in a disposable copy to
  check that one new copy is refused.
- [ ] In `apps/till/src/screens/till-pass-screen.test.ts`, start a pending refresh against a seeded
  device board at 15 seconds. Remove the board and assert the read signal aborts immediately.
  Reattach it, advance to its next tick and have the next read adopt a distinct board. Assert the
  next signal is live and the distinct card appears. Remove attachment cancellation in a disposable
  copy and verify that the immediate abort assertion fails.
- [ ] Run those suites and `apps/till/src/screens/till-station-screen.test.ts`. Keep the existing
  24,999/25,000 ms checks, the overlap and reply-order cases and the Station detach/reattach cases.
  Run the Till typecheck and the unchanged lane fiscal, Server published-sale and Till menu-refresh
  suites. In `docs/backlog.md`, remove kitchen-board deadlines from A1794’s remaining work and link
  the existing Till deadline in `docs/developers/shared-pieces.md`. Sign off the branch and finish
  with two run-it reviews because the change affects overlapping reads.

**Expected size.** About 20 production lines added and 31 removed, about 30 test and guard lines
added, and a few catalogue and backlog lines.
