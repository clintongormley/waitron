# Share the Till and Setup display clocks (A1794)

**Goal.** Card waiting, the Till's last-contact strip and Setup's spare explanation keep their
one-second displays. Their redraw timers use the existing `@waitron/ui` `TickingClock`.
[Spec, A1794 item 8 and A1795 measure 3](../specs/2026-12-02-one-of-each-ui-design.md).
The password-reset countdown, server polls (including both print-delivery views) and arrow keys
take separate slices. This slice keeps the displays' time sources, copy and layout.

**Product files.**
- `packages/ui/src/ticking-clock.ts` keeps `now` and the existing constructor arguments. An
  optional fourth argument `{ startOnConnect?: boolean }` defaults to automatic start. `start()`
  starts one interval on a connected host, with its first tick one interval later, and is
  idempotent. `stop()` clears it in either mode. Disconnect stops both modes. Reconnect starts a
  fresh interval in automatic mode and waits for an explicit start in manual mode.
- `apps/till/src/widgets/card-waiting.ts` uses an automatic 1,000 ms clock. Keep the render's
  `Date.now()` calculation so an unrelated redraw uses the current time.
- `apps/till/src/widgets/main-server-strip.ts` uses an automatic 1,000 ms clock gated by
  `silentSince !== null`. The two callers remove the strip when silence clears. See
  `main-server-notice.ts:16-23`, `till-app.ts:21865` and `till-lock-screen.ts:571`.
- `apps/setup/src/screens/handover-screen.ts` starts its clock manually after the main check returns
  silent and the duration is known. Pass `#explaining` as the redraw condition and stop in
  `updated()` when it is false, including after Start switching. Stop on `pagehide` because it
  leaves the element attached. Keep the spare's duration plus elapsed `performance.now()` time.

**Tests and finish.** Start by running `scripts/shared-display-clocks.test.ts` against all browser
source in `apps/` and `packages/`. It must find the three old interval callbacks that call
`this.requestUpdate()` directly or first after an optional simple `if`. Document the missed
indirect callbacks and timeout loops. Restore each old timer under `mktemp -d` to prove the check.
Add failing tests to `packages/ui/src/ticking-clock.test.ts` for starting only while attached,
one tick despite repeated start, stopping, and the redraw condition. In the existing Setup screen
suite, check that connecting before the silence duration arrives starts no timer. Keep all existing
tests in `main-server-strip.test.ts`, `handover-screen.emergency.test.ts`, `bill-pay-dialog.test.ts` and
`presented-pay-dialog.test.ts`. The last two already cover the card clock's advance and teardown.
Run the unedited lane fiscal and published-sale checks. Use the existing Chromium tests to
verify the displayed counts and check the diff for unchanged templates and styles. Update the
TickingClock catalogue line and the remaining A1794 scope in `docs/backlog.md`.

**Expected size.** About 30 production lines added and 40 removed, about 60 test and guard lines
added, and two short doc edits. One PR with two run-it reviews for the shared package contract.
