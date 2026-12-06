# Share the Setup Done polling timer (A1794)

Setup Done should check a restarting or joining box on the same schedule through the shared
`TickingClock`. [A1794 item 8](../specs/2026-12-02-one-of-each-ui-design.md#a1794--consolidations-with-no-look-to-decide)
asks for shared refresh timers, and the backlog names Setup Done. Keep its three waits (800 ms
first, 1,500 ms between regular checks and 5,000 ms when a joining box stops answering), measured
from the same points as today. Keep its separate request deadlines, route choices, words and layout.

1. In `scripts/shared-display-clocks.test.ts`, check `done-screen.ts` for direct `setTimeout`
   calls to `tick`, `#tick` and `#joinTick`. Run the root check before editing the screen and expect
   all three copy sites. The check reads these literal callbacks and misses renamed methods,
   indirect calls and copies elsewhere. The deadline callback in `#askJoin` stays outside it.
2. In `packages/ui/src/ticking-clock.test.ts`, check that a manually started clock can tick at a
   supplied delay and uses its constructor interval again after stop and a plain start. Watch the
   new case fail before adding `start(intervalMs = this.#intervalMs)` in `ticking-clock.ts`.
   Reuse the current start guard and stop behavior. An already running clock keeps its due time.
3. In `apps/setup/src/screens/done-screen.ts`, use one manual clock. Save the pending callback,
   stop the clock and clear the callback before running it, like Till's document-delivery reread.
   Schedule the initial mode in `firstUpdated` and the next check only after the current turn settles.
   Clear the pending callback on disconnect, keeping the join request abort and restore key cleanup.
   The mode selected for the first check stays with the loop. Leave `#askJoin` and `#pollOnce` as they
   are, including the shared deadline across the role and copy reads in a join turn.
4. In `done-screen.test.ts`, use fake timers to hold the first regular read open beyond a poll
   interval, then settle it and check the next read takes a full interval from that answer. Pin the
   first wait too. Check the joining path uses the longer delay after losing contact and stops when
   it joins. Keep the existing hanging-request, detach, restore-clock and removal cases. Run the
   three `done-screen*.test.ts` files and `ticking-clock.test.ts` in Chromium, then Setup and UI
   typechecks and the root source check. Run the unchanged `write-path.e2e.test.ts`,
   `inmutabilidad.test.ts`, `till-api.sell-published.test.ts` and `till-app-menu-refresh.test.ts`.
5. Update `docs/backlog.md` to record Done's progress and keep the remaining server poll work there.
   Sign off the changes. Run two Claude branch reviews for the shared clock contract and the polling
   lifecycle, then push through the usual hook and land after the current head passes CI.

Estimate 25 product lines added and 12 removed, with about 65 test lines added. Budget three hours
of active work to open the PR.
