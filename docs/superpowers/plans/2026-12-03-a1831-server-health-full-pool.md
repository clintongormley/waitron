# A1831 · distinguish a full runner pool from a stalled queue

An old queued job should fail the server health check when a runner can take it. When every usable
slot is taken, the check should list the waiting runs without failing. Keep the existing five-minute
job age and the direct capacity read agreed for A1825 and A1829.

## Evidence to distinguish the cases

[Health run 47131684430](https://github.com/clintongormley/waitron/actions/runs/47131684430) saw 12 of
12 slots occupied during planner recovery at 14:54:59 UTC. The separate queue check reported a
fresh variable read before raising the alarm at 14:55:28, but logged neither its value nor age.
There were 13 running self-hosted jobs at the alarm across runs 47128238752 and 47128142271.
That count cannot establish the number of usable slots. Replaying the known 12/12 observation
passes the real check. A constructed 12/13 observation raises the alarm even with 13 assigned
jobs. A genuinely free or idle pool also raises it. The constructed read is not the lost live value.

## Build and verification

- [ ] Capture the actual decision input on a read-only replay of `check` against the live queue.
      Record read time, publication time, observation age, occupied and usable slots and waiting run
      IDs. Compare with the controller's existing slot status. Use a naturally old queued job.
- [ ] If the live replay cannot identify the cause, report the queue check's actual counts and age
      through `serverFull` in `scripts/ci-server-health.mjs`, as planner recovery already does. First run
      a disposable check that fails because the stall decision omits the counts, then make it pass.
      Ask the watcher before publishing diagnostics on their own or changing the capacity publisher.
- [ ] Reproduce the identified false alarm before changing the decision. Reuse the current capacity
      read and full-pool predicate where they are correct. Verify a truly full pool lists waits and exits
      successfully, and a genuinely idle pool with a five-minute wait still fails. Run the existing
      `scripts/ci-server-health.test.mjs` file with root Vitest and check the matching passage in
      `docs/developers/ci-and-gates.md`. Keep the incident replay disposable.

Allow roughly 25 changed script lines and 50 lines of disposable replay. Keep the one PR under
150 lines. The release gate is an explained incident shape and a checked fix. A subsequent green
scheduled run alone does not qualify it. No change to scheduling, routing, cancellation or credentials.
