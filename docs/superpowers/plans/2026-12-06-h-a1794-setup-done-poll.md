# Share the Setup Done polling timer (A1794)

Setup Done should check a restarting or joining box on the same schedule through the shared
`TickingClock`. [A1794 item 8](../specs/2026-12-02-one-of-each-ui-design.md#a1794--consolidations-with-no-look-to-decide)
asks for shared refresh timers, and the backlog names Setup Done. Keep its three waits (800 ms
first, 1,500 ms between regular checks and 5,000 ms when a joining box stops answering), measured
from the same points as today. Keep its separate request deadlines, route choices, words and layout.

1. In `scripts/shared-display-clocks.test.ts`, count literal `setTimeout(` calls in `done-screen.ts`.
   Run the root check before editing the screen and expect four calls where the check allows one,
   the join turn's deadline. This counts source text and misses aliases and other timer APIs.
2. In `packages/ui/src/ticking-clock.test.ts`, add cases for a one-time callback at a supplied delay
   and replacement or cancellation of a pending callback, including on disconnect. Run them to
   see the missing method. Add `schedule(run: () => void, delayMs = this.#intervalMs): void` to
   `ticking-clock.ts`. While connected it replaces any pending timer with one cancellable timeout.
   Clear the active timer before calling `run` so it can schedule the next turn. Reuse `stop()`
   and the host lifecycle. `start()` still uses the constructor interval and existing tick callback.
3. In `apps/setup/src/screens/done-screen.ts`, use one manually controlled clock. Schedule the
   initial mode in `firstUpdated` and the next check only after the current turn settles. Pass the
   current delay property at each call. Keep the existing disconnect abort and restore key cleanup,
   and leave `#askJoin` and `#pollOnce` as they are. In `handover-screen.ts`, replace `#retryClock`'s
   local wrapper with a manual `TickingClock`. Keep the two separate clocks and their existing
   `schedule` and `stop` calls. Connect and Till delivery can adopt the method separately.
4. In `done-screen.test.ts`, pin the first wait. Use a promise controlled by the test to hold a
   regular read open beyond a poll interval. Settle it and pin the next interval from its answer.
   Pin the slower joining retry after losing contact and keep the existing join, detach, deadline,
   restore-clock and removal cases. In a disposable checkout, show that using the regular interval
   for the first wait, starting recurrent reads before an answer, and ignoring the lost interval each
   fail their corresponding case. Run the three `done-screen*.test.ts` files and the five existing
   handover/Connect files named in the handover retry plan, then `ticking-clock.test.ts`, Setup and
   UI typechecks and the root source check. Run the unchanged `write-path.e2e.test.ts`,
   `inmutabilidad.test.ts`, `till-api.sell-published.test.ts` and `till-app-menu-refresh.test.ts`.
5. Document `schedule` in `docs/developers/shared-pieces.md`. Update `docs/backlog.md` to name the
   remaining Connect and Till delivery wrapper adoption. Keep the documented model-watch fallback
   outside this slice. Sign off the changes. Run two Claude branch reviews for the shared clock
   contract and the polling lifecycle, then push through the usual hook and land after CI passes.

Estimate 30 product lines added and 30 removed, 80 test lines added including the source check and
clock cases, and two short documentation edits. Budget three hours of active work to open the PR.
