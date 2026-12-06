# Share the Setup Done polling timer (A1794)

Setup Done should check a restarting or joining box on the same schedule through the shared
`TickingClock`. [A1794 item 8](../specs/2026-12-02-one-of-each-ui-design.md#a1794--consolidations-with-no-look-to-decide)
asks for shared refresh timers. The backlog named Setup Done when this slice began. Keep its three
waits (800 ms first, 1,500 ms between regular checks and 5,000 ms when a joining box stops
answering), measured from the same points as today. Keep its separate request deadlines, route choices, words and layout.

1. In `scripts/shared-display-clocks.test.ts`, count literal `setTimeout(` calls in `done-screen.ts`.
   Run the root check before editing the screen and expect four calls where the check allows one,
   the join turn's deadline. This counts source text and misses aliases and other timer APIs.
2. In `packages/ui/src/ticking-clock.test.ts`, add cases for one callback at a supplied delay
   and cancellation or replacement of a pending callback. Cover scheduling again inside the
   callback and cancellation on disconnect. Run the tests to see the missing method.
   Add `schedule(run: () => void, delayMs = this.#intervalMs): void` to `ticking-clock.ts`. While
   connected it replaces any pending timer with an interval stopped at its first tick, before `run`.
   This uses the same interval and cancellation calls as the existing handover wrapper and keeps its
   partial fake clocks meaningful. `start()` still uses the constructor interval and skips a start
   when a timer is pending. A clock configured to start on connection resumes its repeating ticks
   on reconnect. Use manual clocks for the migrated timers.
3. In `apps/setup/src/screens/done-screen.ts`, use one manual clock. Schedule the initial mode in
   `firstUpdated` and the next check only after the current turn settles. Pass the current delay
   property at every call. Keep the existing disconnect abort and restore key cleanup, and leave
   `#askJoin` and `#pollOnce` as they are. In `handover-screen.ts`, replace `#retryClock`'s local
   wrapper with a manual `TickingClock`. Keep its two clocks and existing `schedule` and `stop`
   calls. In `till-document-delivery.ts`, replace the saved reread callback and its one-tick
   wrapper with `schedule`, keeping the ticket checks and explicit cancellation. Connect stays as it is.
4. In `done-screen.test.ts`, use distinct fake delays to pin both modes' first wait. Hold a regular
   read open with a promise controlled by the test. After it settles, check for no new read at
   `pollIntervalMs - 1` and one new read at `pollIntervalMs`. Pin the longer joining wait after
   losing contact. In a disposable checkout, show that using the regular wait first, measuring the
   next wait from the request and ignoring the lost wait each fail their case. Show that sharing one
   handover clock still fails the existing two-pending-timers assertion.
   The clock tests own one run, replacement, cancellation, disconnect and scheduling from the
   callback. Done tests own its three waits and their timing from the answer. Handover adds no test.
5. Run the three `done-screen*.test.ts` files and the five handover/Connect files in the handover
   retry plan. Run `ticking-clock.test.ts`, Setup and UI typechecks and the root source check. Run
   the existing Till delivery reread cases and the unchanged `write-path.e2e.test.ts`, `inmutabilidad.test.ts`, `till-api.sell-published.test.ts`
   and `till-app-menu-refresh.test.ts`. Document `schedule` and its users in
   `docs/developers/shared-pieces.md` and take Done out of `docs/backlog.md`. Keep the
   documented model-watch fallback outside this slice. Sign off and run two Claude branch reviews
   for the shared clock contract and polling lifecycle. Push through the usual hook and land after CI passes.

Estimate 30 product lines added and 45 removed, 95 test lines added including the source check
and clock cases, and two short documentation edits. Budget three hours of active work to open the PR.
