# Share the Setup handover retry timer (A1794)

When a box is switching over, Setup keeps checking the pending operation or copy that the
person chose. Move the six two-second retries in `apps/setup/src/screens/handover-screen.ts`
onto the `TickingClock` Setup already imports. An immediate first check still runs immediately.
When an answer calls for a retry, wait another two seconds after that answer. Keep the existing
routes, sign-in, screen copy, and separate deadlines for checking the main box, offering the held
copy and renewing passkey autofill. This is the Setup retry part of
[A1794 item 8](../specs/2026-12-02-one-of-each-ui-design.md#a1794--consolidations-with-no-look-to-decide).

- [ ] Start with the source check in `scripts/shared-display-clocks.test.ts`. Add a Setup case
  for the direct `setTimeout(() => void this.#…` retry calls to `poll`, `takeFollowed`,
  `waitForHeld`, `readHeldCopy` and `waitForPlaced` in `handover-screen.ts`. Run
  `pnpm exec vitest run scripts/shared-display-clocks.test.ts` and see the six current calls
  reported. This check is weaker than its name. It reads these callback shapes in this file
  and misses aliases, renamed methods and indirect calls.
- [ ] Replace `#timer` with a manually started two-second `TickingClock` and a pending callback,
  following `stopDeliveryReread()` in `apps/till/src/screens/till-document-delivery.ts`. A private
  `#schedulePollRetry(run: () => void): void` replaces the pending tick and starts a fresh delay.
  The tick takes the callback and clears the pending tick before running it. Restart polling
  and leave-page cleanup clear both the clock and pending callback. Keep the existing abort
  controllers and the checks that precede scheduling at all six call sites. Do not change the
  shared clock API.
- [ ] Run Setup's `handover-screen.test.ts`, `handover-screen.activate.test.ts`,
  `handover-screen.emergency.test.ts` and `main.handover.test.ts`. Extend the existing emergency
  fake timers to cover intervals where the tests advance a retry. Preserve their request counts,
  especially the catch-up and held-copy cases, the status read after a lost activation answer,
  and the page leave and re-entry cases. Tighten the existing catch-up case to check no second
  take at 1,999 ms and exactly one at 2,000 ms. Retain the check that choosing the held copy stops
  the repeat. Re-run the source check and Setup typecheck.
- [ ] Keep A1794 in `docs/backlog.md` for the other polls. Run the unchanged queue gates
  `write-path.e2e.test.ts`, `inmutabilidad.test.ts`, `till-api.sell-published.test.ts` and
  `till-app-menu-refresh.test.ts`. Sign off and finish the branch with the two parallel Claude
  run-it reads for retry timing and cancellation. Land after the current head passes CI.

Allow about 25 added and 10 removed product lines and 30 added and 10 removed test lines,
including the source check and fake-clock adjustments. Budget three hours to an open PR.
