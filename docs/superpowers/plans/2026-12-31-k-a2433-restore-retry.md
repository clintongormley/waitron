# A2433 · Try again during emergency restore

## Reuse search

Searching server tests for `restartTitle` and `recovery-api/retry` found the
heading wait in `start-failure-page.browser.test.ts:319–322`. Use the English
version from `recovery-safe-mode.test.ts:256–257`. The existing pressed
callback assertion checks the retry route (`recovery-surface.ts:779–782`).

## One browser test

I checked two of the three reported failures. Jobs 164018257271 and
164023805493 timed out after 30 seconds at the retry URL wait. Neither log
shows the browser's navigation order. At ffd62c0619 in Linux Chromium,
the page replaced that address with / to prevent another submission on
refresh (`start-failure-page.ts:557–561`). Waiting for the restart status
element to attach before looking for the URL reproduced the timeout.
The POST returned 200, the callback received pressed, the identifier matched
and the page kept polling. This shows a test race. The simulated retry
does not exercise a complete restore. The ordinary failed start case in
`start-failure-page.browser.test.ts:316–349` covers moving on after a retry.

- [ ] In “keeps the start identifier when Try again restarts an emergency
  restore” in `apps/server/src/recovery-restore.test.ts:523`, replace the URL
  wait with a wait for the visible heading “The box is restarting”. Keep the
  click, callback and both identifier checks. Leave product and limits alone.
- [ ] In a disposable copy under `mktemp -d`, require the same late observation
  to pass with the heading wait. Without the forced ordering the original
  wait passed 20/20 on two CPUs with two busy processes and navigation logging.
  Require 20/20 again there and run the whole file once. Without load, change
  only the restart response's identifier in the copy and require the equality
  check to fail before the first poll. Commit no probe.
- [ ] No second A2433 fix is ready. Confirm batching with the watcher before push.

Land-check:
product: 0-0
tests: 1-3
files:
- apps/server/src/recovery-restore.test.ts
- docs/superpowers/plans/2026-12-31-k-a2433-restore-retry.md
