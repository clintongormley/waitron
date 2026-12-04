# Share the Till and Setup display clocks (A1794)

**Goal.** Card waiting, the Till's last-contact strip and Setup's spare explanation keep their
one-second displays. Their redraw timers use the existing `@waitron/ui` `TickingClock`.
[Spec, A1794 item 8 and A1795 measure 3](../specs/2026-12-02-one-of-each-ui-design.md).
The password-reset countdown, server polls (including both print-delivery views) and arrow keys
take separate slices. This slice changes the redraws while preserving time sources, copy and layout.

**Product files.**
- `packages/ui/src/ticking-clock.ts` keeps the public `now` sample and automatic mode for existing
  callers. Add an optional fourth argument `{ startOnConnect?: boolean }` and `start()` and `stop()`.
  Start is idempotent and the first tick is one interval later. Disconnect always stops the timer.
  Automatic reconnect replaces the interval. A manual clock waits for its screen to start it.
- `apps/till/src/widgets/card-waiting.ts` uses an automatic 1,000 ms clock. Keep the render's
  `Date.now()` calculation so an unrelated redraw uses the current time.
- `apps/till/src/widgets/main-server-strip.ts` starts the manual 1,000 ms clock while connected
  with `silentSince` set and stops it when silence clears. Keep the last-answer fallback.
- `apps/setup/src/screens/handover-screen.ts` starts a manual 1,000 ms clock after the main check
  returns silent and the duration is known. Stop on leaving the explanation, starting a switch,
  or `pagehide`. Keep the initial duration from the spare plus elapsed `performance.now()` time.

**Tests and finish.** Start by running `scripts/shared-display-clocks.test.ts` against the three
named sources and watch it list all three raw intervals. It checks direct written
`setInterval`/`clearInterval` calls in those files only. Put manual start, no duplicate ticks and
stop on disconnect in `packages/ui/src/ticking-clock.test.ts`, failing first. Keep the existing
Till `main-server-strip.test.ts` and Setup `handover-screen.emergency.test.ts` assertions, and
add an idle → silent → cleared case in the strip test. Add `apps/till/src/widgets/card-waiting.test.ts`
for the elapsed label after one tick and the absence of a tick after removal. Run the existing
`bill-pay-dialog.test.ts` and `presented-pay-dialog.test.ts` for the two callers. Restore each old
interval in a disposable copy to prove the guard. Compare rendered screens in Chromium at 390
and till/desktop widths, in both languages and themes, at fixed times. Run the unedited lane fiscal
and published-sale gates. Update the TickingClock line in `docs/developers/shared-pieces.md` and the
remaining A1794 scope in `docs/backlog.md`.

**Expected size.** About 30 production lines added and 40 removed, 85 test and guard lines added,
and two short doc edits. One PR with two run-it reviews for the shared package contract.
