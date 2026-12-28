# A2433 · Two process timing fixes

## Reuse search

- `rg -n 'stop === "expiry"|cloud-locked.ready|75000' apps/server/src/cloud-locked-start.test.ts` located the start, readiness check and timeout at 605, 665 and 685. Reuse the child process, real timer and folder checks.
- `rg -n 'stops its own leftover|await gone' packages/stream/src/supervisor.test.ts` found both paths at 2337–2352. Reuse the existing exit promise and signal assertion.

## One test-only pull request

Neither reproduction showed a venue defect. A real copy may expire during startup and must stop. Only the test requires readiness first. Keep every assertion. Add no tests.

1. **#6048 expiry only.** Under Linux contention, expiry cancelled opening before `cloud-locked.ready`. The child exited 1 with `AbortError`. CI job 151888001960 recorded `unknown` without the exception class. Restoring CPU priority alone let opening finish in 732 ms (`receipts/a2433-expiry/{priority,normal,delayed}.log`). Move the expiry start from 10:29:57 to 10:29:50 UTC, ten seconds before expiry. Keep the signal case and 75-second limit.
2. **#4961 cooperative leftovers only.** On `3a7569fb13`, 12/40 runs failed (7 absolute, 5 relative). Five simulated seconds outran the child. `strace` showed 50 liveness checks in 1.805 ms between SIGTERM and SIGKILL for PID 830. Move the `gone` SIGTERM assertion immediately after `h.supervisor.start()`, before `h.clock.until`. Keep the running and log checks and the uncooperative case unchanged.

## Proof

Use a disposable Linux container without mounts, one run at a time under load. Set `--maxWorkers=2` if load exceeds 50. Repeat the delayed opening and require readiness, clean exit and folder release. Require 20/20 expiry passes and 20/20 per path. For #4961 use Node 26.13.1 with `taskset -c 0` and three `yes` processes.

Measure time from `startLockedCopy` to ready under the original load (CPU 0, two `yes` processes, nice 15) and with the 3.2-second opening delay. Ten seconds still bounds startup. If readiness approaches it, return to the watcher.

Use `mktemp -d` for scratch. In disposable copies only, remove `abort.abort()` inside the `armStop` timer in `cloud-locked-start.ts`. Require readiness followed by the 75-second timeout at `await exit`. In `supervisor.ts` replace the first leftover SIGTERM with SIGKILL. Both signal assertions must fail.

Run both restored test files in full. Update both incident entries with results. Preserve #6048’s retained-copy failure and logs. Note in the PR that an unrecognised leftover would now time out waiting for exit.

Land-check:
product: 0-0
tests: 2-4
files:
- apps/server/src/cloud-locked-start.test.ts
- packages/stream/src/supervisor.test.ts
- docs/backlog/ci.md
- docs/superpowers/plans/2026-12-28-a2433-process-timing.md
