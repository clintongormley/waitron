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
  reported with their method names. It checks those direct callback shapes in one file and
  misses aliases, renamed methods, indirect calls and copies elsewhere.
- [ ] Replace `#timer` with a manually started two-second `TickingClock` and a pending callback,
  following `stopDeliveryReread()` in `apps/till/src/screens/till-document-delivery.ts`. A private
  `#schedulePollRetry(run: () => void): void` stops the previous tick before storing the callback
  and starting a fresh delay. The tick stops and clears its callback before running it. Restart
  polling and leaving the page clear both. Keep the shared clock API and existing abort checks.
  This requires at most one pending retry. On the baseline trace the controls on both restart
  screens, including a refusal that reopens sign-in on an existing preview, and check whether
  they can start a second retry. Keep the existing case that lets the placed-copy poll run while
  the person chooses a backup. If two retry callbacks can be scheduled, bring that case to the
  watcher for a narrower cut before replacing the timer. Do not add a sign-in restriction.
- [ ] Run Setup's `handover-screen.test.ts`, `handover-screen.activate.test.ts`,
  `handover-screen.emergency.test.ts` and `main.handover.test.ts`. Extend the existing emergency
  fake timers to cover intervals only where they advance a retry. Preserve the request counts
  on catch-up, held and placed copies, and the status read after a lost activation answer. The
  two interval-driven clock-step cases in each activation suite also advance the status retry.
  Keep their counts of clock requests and the display clock and autofill assertions. Extend the
  catch-up case using `takeGate` and the scheduling point as time zero. Assert the second take
  comes 2,000 ms after the first answer and there is no read at 1,999 ms. In a separate case,
  dispatch `pagehide` after the retry is scheduled and advance past the deadline with no new
  take. Prove that assertion fails once with the explicit page-hide stop removed in a disposable
  checkout. Re-run the source check and Setup typecheck.
- [ ] Name Connect and Done as remaining polls in the existing A1794 backlog line. Run the
  unchanged queue gates
  `write-path.e2e.test.ts`, `inmutabilidad.test.ts`, `till-api.sell-published.test.ts` and
  `till-app-menu-refresh.test.ts`. Sign off and finish the branch with the two parallel Claude
  run-it reads for retry timing and cancellation. Land after the current head passes CI.

Allow about 25 added and 10 removed product lines and 50 added and 10 removed test lines,
including the source check and fake-clock adjustments. Budget three hours to an open PR.
