# A1831 · distinguish a full runner pool from a stalled queue

An old queued job should fail the server health check when a runner can take it. When every usable
slot is taken, the check should list the waiting runs without failing. Keep the existing five-minute
job age and current capacity read per the watcher’s 11:07 and 14:26 notes on 3 December.

## What the failed run proves

[Health run 47131684430](https://github.com/clintongormley/waitron/actions/runs/47131684430) saw 12 of
12 slots occupied during planner recovery at 14:54:59 UTC. The observation was 145,701 ms old and
would still be about 174 seconds old at the 14:55:28 alarm. The real check passes when replayed with
that timestamp and count. The failing check read the variable again without falling back, but its
log lacks the value. The separate 9 online and 8 busy reading was six minutes earlier.

GitHub job times and the controller’s recorded slot assignments put 13 jobs on the two hosts at
the alarm. The installed controller’s capacity calculation leaves at most one admissible slot if
only those jobs are counted. The next job for that host started on GitHub at 14:55:48. Counting it
as a pending admission uses the last available slot. The controller counts pending admissions when
choosing jobs but omits them when publishing capacity. The records do not show whether that job was
already pending when the check read capacity. The controller attempts publication about once per
minute on a complete pass, even when counts are unchanged.

## Next step and pass rule

- [ ] Use the real `check` in the registered worktree with a read-only `gh api` wrapper and the
      existing login. Record what the check receives and compare with the current controller slot
      status. Stop after one recreation window of ten minutes or when it captures the disagreement.
- [ ] If the live observation is still missing, seek clearance for a diagnostic-only change.
      Reuse `serverFull`’s existing capacity reporting in `scripts/ci-server-health.mjs` for `check` and
      describe it in `docs/developers/ci-and-gates.md`. First show the output check fails because the
      counts are missing, then make it pass. A diagnostic-only merge leaves A1831 open.
- [ ] Fix the demonstrated cause once the watcher clears the change. If the controller publishes
      an available slot it has already promised to a guest, fix the publication in its own code with
      clearance. If the server can take a job, preserve the alarm. Reproduce the proven false alarm
      before changing behaviour. Run the existing `scripts/ci-server-health.test.mjs` file using root
      Vitest and rerun the incident replay with a full pool and an idle pool with old waiting work.

Allow roughly 25 changed script lines and 50 lines of disposable replay in a `mktemp -d` folder.
Keep the planned Waitron PR under 150 lines. No change to scheduling, routing, cancellation or credentials.
