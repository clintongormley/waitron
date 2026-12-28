# A2433 · Prove the offline sale reaches Cloud before shutdown

## Reuse search

`rg` found `saleInGeneration` in `apps/server/src/testing/stream-loop-scenario.ts:341`. It derives a key for a different scenario. In `runCloudRestart`, extract lines 886–893 into one local lookup for both checks, reusing `common`, `generation` and `saleId`. As at 346–378, restore into a fresh directory each time, close the database in `finally` and leave directory cleanup to `stream-loop.e2e.test.ts:206–208`. Reuse `holdBucketUploads` from `apps/server/src/testing/hold-bucket-uploads.ts` for the disposable control.

## One test-only pull request

A restaurant could see an outdated backup reported as current. PR #7709 changes supervisor confirmation for writers with `prepareShutdownSync`. Restore list dates remain separate (`restore-storage.ts:91`). Leave the upgrade check, other scenarios and time limits alone. No tooling changes or tooling tests. Neither run ID (52330429632, 52350472047) matched `docs/backlog/ci.md`. Leave it unchanged.

At `37172b0e1f`, level 2 repacked old data and triggered the test’s only clock jump before the sale uploaded. Line 939 twice saw the old time (`receipts/a2433-stream/level2.log`, `1798481910000` and `1798481941000`). Level 1 let the test pass with the sale missing before shutdown (`snapshot.log:320`). CI’s exact order is unknown. See lane K’s `questions.md`, 28 December, 19:32 and 19:51.

## “resumes Cloud and restores the sale with immediate stop offline”

- [ ] Keep the denied access, unchanged offline status and unchanged whole-generation time. Before starting the resumed writer, restore once and require the sale to be absent. Keep the same-generation check.
- [ ] At 932 use one 20-second `waitUntil` from `apps/server/src/testing/scenario-stages.ts` with `POLL_MS`. Require `newestUpload` with `level: 0` to be strictly newer than the whole-generation `original`. This also proves the whole generation advanced (`bucket-times.ts`), without another listing. Then require a restore containing this sale ID while the writer runs. Return `undefined` for a missing upload or sale so the probe retries. The deadline is checked between probes. Fail on listing or restore errors. The former wait retried listing errors.
- [ ] Only then advance `elapsed` once by `10 * TICK_MS`. Still require `lastConfirmedUploadAt > original` before stopping. After stopping, restore again and keep both the integrity and exact sale assertions.

## Proof

Use a disposable copy under `mktemp -d` in a Linux container under load with pinned Litestream and versitygw. Run one test command at a time.

`WAITRON_REQUIRE_TEST_TOOLS=1 pnpm --filter @waitron/server exec vitest run src/stream-loop.e2e.test.ts --maxWorkers=2 -t 'immediate stop offline'`

First reproduce line 939 by letting the first writer reach level 1 before stopping and level 2 repack on resume. Require two passes with the fix, logging level 2 repacking before the sale upload in each, then remove the forced timing. Require 20/20 first-attempt passes, one executed case each. In the disposable copy, use the same proxy endpoint throughout. Before resume, hold PUTs to `/${generation}/0000/`. Require `sawUpload()` and a level-1 repack of the old transaction. Release in `finally` immediately before `writer.stop()`. Require the old case to pass and the revised one to time out before the jump. Without evidence of the repack, the control is inconclusive. Remove the control and run all of `apps/server/src/stream-loop.e2e.test.ts`.

## Review decision, 28 December 21:15

The watcher cleared one change to the time limits above. Give the offline case 300 seconds overall. Its seven waits and three restore allowances can total 230 seconds before other work. Keep every inner limit and the other cases at 120 seconds overall. Keep this writer’s existing setting. PR #7709 tests the production setting in `supervisor.test.ts`, “keeps an offline sale waiting after restart when only older transactions are repacked”.

Land-check:
product: 0-0
tests: 20-50
files:
- apps/server/src/stream-loop.e2e.test.ts
- apps/server/src/testing/stream-loop-scenario.ts
- docs/superpowers/plans/2026-12-28-k-a2433-offline-restart.md
