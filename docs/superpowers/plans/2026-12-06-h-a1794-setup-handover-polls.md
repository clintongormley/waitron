# Share the Setup handover and Connect retry timers (A1794)

When a box is switching over or waiting to join, Setup keeps checking every two seconds after the
previous answer. Move the six retries in `handover-screen.ts` and the one in `connect-screen.ts`
onto `TickingClock`. Keep immediate first reads, routes, sign-in, words, and the separate deadlines
for checking the main box, offering the held copy and renewing passkey autofill. This is part of
[A1794 item 8](../specs/2026-12-02-one-of-each-ui-design.md#a1794--consolidations-with-no-look-to-decide).

- In `scripts/shared-display-clocks.test.ts`, report the seven direct `setTimeout(() => void
  this.#…)` calls by reading the two screen files. Watch the check fail before changing the
  timers. It misses renamed methods, aliases, indirect callbacks and copies in other files.
- On unchanged product code, show the emergency screen with a preview and sign-in open, start a
  followed-copy restart, press Sign in again and count pending timers with `vi.getTimerCount()`.
  If two retries can be pending, give `poll` and `waitForPlaced` one clock and give `takeFollowed`,
  `waitForHeld` and `readHeldCopy` another. Keep the existing test that continues the placed-copy
  poll while a person chooses a backup.
- Follow `stopDeliveryReread()` in `apps/till/src/screens/till-document-delivery.ts`. Stop the
  clock before each fresh delay and stop it and clear its callback before running the retry.
  Restart polling and leaving the page clear both handover retries. Connect keeps its generation
  checks and stops its clock at the start of each read and whenever it stops reading.
- Run Setup's `handover-screen.test.ts`, `handover-screen.activate.test.ts`,
  `handover-screen.emergency.test.ts`, `main.handover.test.ts` and `connect-screen.test.ts`.
  Keep their counts of clock, passkey and retry requests. “Continue first brings the copy up to
  date” and “a followed copy placed earlier” exercise `waitForPlaced` on real time. “Keeps the
  completed status when a lost activation answer settles after polling clears its clock entry”
  exercises `poll`. The `startVenue` wait in “stops activation when the post-restart comparison
  finds a changed copy” failed once on the plan-only base and passed alone there. Compare any
  recurrence against the base. Advance time from the first take's answer, check for no request at
  1,999 ms, then the second take at 2,000 ms. Dispatch `pagehide` while a take is scheduled, advance
  time and check that it sent nothing. Remove the explicit stop in a disposable checkout to show
  the check fails.
- Name Done in the A1794 backlog entry. Its first wait and recurring interval differ, and each read
  has its own deadline. Run the Setup typecheck, source check and the unchanged queue gates
  `write-path.e2e.test.ts`, `inmutabilidad.test.ts`, `till-api.sell-published.test.ts` and
  `till-app-menu-refresh.test.ts`. Finish with two parallel Claude run-it reads for retry timing
  and cancellation. Land after the current head passes CI.

Allow about 40 added and 15 removed product lines and 60 added and 15 removed test lines. The
watcher cleared the plan with these changes at 05:56 on 2026-12-06 after Claude's plan review.
Budget three hours to open a pull request.
