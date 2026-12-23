# A2279 · Lane G · Keep report expiry out of the recovery pack queue check

## Reuse search

`rg` for `boot.backup-recovery-pack` in docs led to A1187’s real-server test. Keep its two assertions.
Searching `apps/server/src` for `createTurns` and `inSpareFollow` found the test’s spare exclusion. Extend it to the report store.
Use `boot.mirror.test.ts`’s route wrapper pattern only for the temporary control. The real requests already exercise both routes.

## One test-only pull request, separate from #6897

The watcher wrote in `~/waitron-campaign-g/questions.md:801` on 23 December at 04:50, “yes, exclude the report store's queue in that test, as it already excludes the spare's; you do it, alone, in its own small pull request, with the proof that a second backup queue still fails it”.
Lane G’s trace showed both requests on queue 1. Report expiry (`housekeeping.ts:190` → `problem-report-store.ts:80`) added queue 3.

- [ ] Run `pnpm --filter @waitron/server exec vitest run src/boot.backup-recovery-pack.test.ts --maxWorkers=2` one run at a time.
- [ ] In “makes a pack over the real TLS listener”, temporarily wait 1,400 ms after rotation. Confirm line 235 sees `[1, 3]` instead of `[1]`.
- [ ] In the test, bypass recording only while the real `createProblemReportStore` constructs its queue. Restore recording in `finally`, as for `startSpareFollow`. Rename the flag to `unrecorded` and name both exclusions in the comment. Repeat with the delay and a temporary counter on `expire` to confirm expiry runs in the observation window and the check passes.
- [ ] Keep both exclusions for the control. In the mock factory import the recorded `createTurns` with `await import("./backup-turns.js")`. Temporarily replace the shared `turns` passed to `mountBackupRecoveryPackMakeApi` with a fresh `createTurns()` in a test wrapper. Require one make turn and a different rotation queue at the equality assertion.
- [ ] Remove the wrapper, delay and diagnostics. Rerun the file and verify both tests pass. Keep no test of the recorder. Leave `docs/backlog.md` unchanged unless stale.
- [ ] Once the fix lands, rerun only the affected shard of #6897 if still failing, or include this same edit if pushing #6897 again anyway.

Land-check:
product: 0-0
tests: 12-22
files:
- apps/server/src/boot.backup-recovery-pack.test.ts
- docs/superpowers/plans/2026-12-23-g-a2279-recovery-queue.md
