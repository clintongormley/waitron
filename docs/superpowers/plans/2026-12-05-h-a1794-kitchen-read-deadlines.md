# Share the Till kitchen-board read deadlines (A1794)

**Goal.** Pass and Station use the Till’s existing request deadline for bounded refreshes. A slow
board still gets new work, hung reads on those paths give up after 25 seconds, and leaving the
board cancels them. Read deadlines are Lane H’s extension of the owner’s “consolidate into a single
version” request in the [one-of-each spec](../specs/2026-12-02-one-of-each-ui-design.md). The lane added
them to the backlog in #5191, and the watcher named the slice in `questions.md` on 5 December at 07:57.

**Product.** In `apps/till/src/screens/till-pass-screen.ts` and
`apps/till/src/screens/till-station-screen.ts`, replace the refresh timeout and pending-controller
set with `limited(READ_LIMIT_MS, this.#refreshLifetime.signal)` from the existing
`apps/till/src/state/draft-request.ts`. Import `limited` directly in both boards. Give each
attachment its own `AbortController` in `connectedCallback` before starting refresh work. In
`disconnectedCallback`, stop the live-event subscription and abort that attachment’s controller.
Give each refresh its own deadline and call `limit.done()` in `finally`. Inline Pass’s `#bounded`
wrapper into `#refresh`, its only caller. Keep the 25-second constants local to avoid a new
shared kitchen module. Station also uses its constant for the Move dialog’s options.

Keep the 15-second ticks, overlapping timed reads, queued live-event reads, reply ordering,
stale indicators and `device.unauthorized` handling. Pass forwards the bounded signal through
its existing choice and board reads. Station forwards it to its device board or to the choice,
list and current queue. When the current station disappears, `#restoreStation()` selects another
station using the existing separate read. Initial and user-action reads, other polls and arrow keys
stay outside this slice. There is no copy or layout change.

**Tests and finish.**

- [ ] Extend the existing direct-timeout check in `scripts/shared-display-clocks.test.ts` to cover
  both board files as well as `till-document-delivery.ts`. Refuse literal `setTimeout(` and
  `AbortSignal.timeout(` in those files and point board failures to `limited`. The check reads
  text and misses aliases and other files. Before the move it must name both board paths.
  Reinsert one timer in a disposable copy to prove the check catches a returned copy.
- [ ] In `apps/till/src/screens/till-pass-screen.test.ts`, start a pending refresh against a seeded
  board at 15 seconds. Remove the board and assert the signal aborts immediately. Reattach and
  advance to its next tick. Assert the new signal is live and a distinct board appears. In
  `apps/till/src/screens/till-station-screen.test.ts`, extend the existing reattachment case to
  check the next tick’s signal and keep its new-queue assertion. Make both read doubles reject
  cancelled signals. In disposable copies, remove Pass’s detach abort, then move controller
  creation to the field initializer in both without replacing it on attach. The detach and fresh
  signal assertions must fail in their respective runs.
- [ ] Run those suites, keeping Station’s 24,999/25,000 ms and Pass’s 39,999/40,000 ms checks and the
  existing overlap and ordering cases. Run Till typecheck and the unchanged lane fiscal, Server
  published-sale and Till menu-refresh suites. Remove kitchen-board deadlines from A1794’s work in
  `docs/backlog.md`. Sign off and finish with one run-it review, as the watcher cleared on 5 December at 11:17. The
  existing tests cover overlap and reply ordering.

**Expected size.** About 20 production lines added and 25 removed, about 40 test and guard lines
added, and one backlog line changed.
