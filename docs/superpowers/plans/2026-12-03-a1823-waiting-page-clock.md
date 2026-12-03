# A1823 Waiting-page clock test plan

The waiting-page browser suite should reach its product assertions even when
Chromium’s clock advances between setup calls. The change is confined to the
existing `open` helper in `apps/server/src/start-clock-waiting-page.test.ts`.
Expect zero product lines and about six added test lines replacing one.

1. In a disposable copy of the suite, advance the installed clock by one
   second with `page.clock.fastForward` just before the pause. Run the existing
   “asks again once the server no longer holds the confirmation” case. Expect
   the old pause to fail with `Cannot fast-forward to the past`, as in CI
   job `144063782670`.
2. In the paused setup, read `Date.now()` from Chromium after installation,
   hold the wall clock at that reading with `setFixedTime`, and pause at the
   held reading. Then use `setSystemTime(NOON_MS)` to restore the original
   test time and let later `runFor` steps advance the wall clock. Leave the
   unpaused setup and the polling assertions as they are. [Playwright Clock API](https://playwright.dev/docs/api/class-clock)
3. Run the same delayed case with the fix, discard the probe, then run
   `pnpm --filter @waitron/server exec vitest run src/start-clock-waiting-page.test.ts`.
   The existing suite checks the confirmation, retry and trading-page behavior
   against the real waiting page. Keep the red and green outputs with the PR
   evidence. Record the CI failure in `docs/backlog/ci.md` only if the fix
   cannot land today.
