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

## Fix and pass rule

Claude reviewed the plan. At 16:27 the watcher cleared two pull requests with three hours total to
open them and made the live capture optional.

- In Waitron Cloud, pass the controller’s existing pending admissions to `publishCapacity` in
  `scripts/disposable-tests/{control,ci-canary}.mjs`. Count a promised job as busy without counting
  it in the queue until the controller clears the promise. Keep zero capacity on a health or quota
  hold. `ci-auto.test.mjs` checks a 13-of-14 pool with a promise for the last slot, then the same
  pool after the promise clears. About 15 product and 30 test lines.
- In Waitron, reuse the existing capacity report when `scripts/ci-server-health.mjs check` makes
  its decision. Keep the source, add the occupied and usable counts and observation age, and
  explain the read in `docs/developers/ci-and-gates.md`. `ci-server-health.test.mjs` checks the
  counts and age in the existing full and free cases, which already pin both alarm outcomes.
  About 10 product and 10 test lines.

Run the changed suites and the original full-pool and free-pool replay. The planned fix changes
published capacity and the explanation of a health decision. An observed wrong count on a new
live alert needs its own evidence.
