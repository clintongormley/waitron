# A2279 · Lane G · Keep report expiry out of the recovery pack queue check

## Reuse search

`rg` for `boot.backup-recovery-pack` in docs led to A1187’s real-server test. Keep its two assertions.
Searching `apps/server/src` for `createTurns` and `inSpareFollow` found the test’s spare exclusion. Extend it to the report store.
Use `boot.mirror.test.ts`’s route wrapper pattern only for the temporary control. The real requests already exercise both routes.

## One test-only pull request, separate from #6897

The watcher requested this in `~/waitron-campaign-g/questions.md:801` on 23 December at 04:50.
Lane G’s trace showed both requests on queue 1. Report expiry (`housekeeping.ts:190` → `problem-report-store.ts:80`) added queue 3.

- [ ] Run `pnpm --filter @waitron/server exec vitest run src/boot.backup-recovery-pack.test.ts --maxWorkers=2` one run at a time.
- [ ] In “makes a pack over the real TLS listener”, temporarily wait 1,400 ms after rotation. Confirm line 235 sees `[1, 3]` instead of `[1]`.
- [ ] In the test, bypass recording only while the real `createProblemReportStore` constructs its queue. Restore recording in `finally`, as for `startSpareFollow`. Repeat with the delay and confirm expiry runs and the check passes.
- [ ] For the deletion control, temporarily replace the shared `turns` passed to `mountBackupRecoveryPackMakeApi` with a fresh `createTurns()` in a test wrapper. Require one make turn and a different rotation queue at the equality assertion.
- [ ] Remove the wrapper, delay and diagnostics. Rerun the file and verify both tests pass. Keep no test of the recorder. Leave `docs/backlog.md` unchanged unless stale.

Land-check:
product: 0-0
tests: 12-22
files:
- apps/server/src/boot.backup-recovery-pack.test.ts
- docs/superpowers/plans/2026-12-23-g-a2279-recovery-queue.md
