# A2433 · Try again during emergency restore

## Reuse search

Searching server tests for `restartTitle` and `recovery-api/retry` found the
visible heading wait in `start-failure-page.browser.test.ts:319–322` and one
retry URL wait in `recovery-restore.test.ts:523`. Use the heading to tell when
the new document is ready. The address alone cannot do that.

## One browser test

In a Linux Chromium replay of “keeps the start identifier when Try again
restarts an emergency restore” at ffd62c0619, letting the restart page render
before checking its address reproduced the 30 second timeout from #8102.
The POST returned 200, the callback received pressed and the start identifier
matched. The page had already replaced the retry address with / to avoid
resubmission on refresh (`start-failure-page.ts:557–561`). The CI log has no
navigation trace. This reproduction showed no hang for a person.

- [ ] In `apps/server/src/recovery-restore.test.ts`, observe the retry URL
  from before the click with Playwright's waitForURL at commit alongside
  the click in Promise.all. Wait for the exact English restart heading before
  reading the page. Keep all callback and identifier assertions. Leave the
  page, fixture and time limits alone.
- [ ] Repeat the late observation in a disposable copy. Run the case 20 times
  under Linux load and the whole file once. Change only the restart response's
  identifier in the copy and require the equality check to fail. Commit only
  the test and this plan.

Land-check:
product: 0-0
tests: 5-10
files:
- apps/server/src/recovery-restore.test.ts
- docs/superpowers/plans/2026-12-31-k-a2433-restore-retry.md
