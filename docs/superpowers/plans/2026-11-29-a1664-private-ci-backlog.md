# Give the private CI pool work when GitHub is backed up (A1664)

A new CI batch should give the private pool enough eligible jobs to keep it working when GitHub
already has a queue. On 29 November, [one planner][f] saw 7 of 12 busy private slots, no published
private queue, and 20 GitHub jobs running with 15 waiting. Its live list saw 50 private jobs and
its equal-jobs-per-slot calculation (`serverRoute` in `scripts/ci-server-health.mjs`) assigned
only 7 of 57 jobs privately. [Another planner][k] assigned 23 of 36 on the same snapshot. Both
ran their private jobs by 11:46 CET while hosted siblings still waited. Later planners [46253677724][o]
and [46254951334][p] sent everything to GitHub because a repeated workflow list was short or its
count changed. At 12:00 the controller showed 11 admissible slots and CI showed 90 hosted jobs
waiting. GitHub routes a queued job by its workflow label and provides no job relabel operation.
A rerun restarts work in these sampled runs, where jobs have already begun.

1. Use the existing capacity and family list in `serverRoute`. When a current observation reports
   private headroom with no published private wait, and GitHub reports at least 20 running plus
   waiting work, offer the full enabled first batch to the private pool. The private controller
   still limits admission. Keep proportional placement for the other complete-inventory cases.
2. If the workflow-run list still ends short or changes count on reread, use only the free slots
   in a valid, current published observation for a first batch. Read the returned jobs for stalls
   and log the incomplete list and the bounded choice. An observed stall, other inventory failures,
   or an expired, future or absent capacity observation keep the existing hosted fallback in this
   path. Leave job-list validation, recovery and reruns as they are. Keep the same runner families,
   trust checks, controller and watchdog. This changes future placements and adds no cancellation.
3. In `scripts/ci-hosted-route.test.mjs`, first prove the 7-of-57 case fails the new full-batch
   expectation. Reproduce the two workflow list failures and assert a current 12-slot/1-busy
   snapshot selects 11 jobs, with controls for age, an observed stall and a bad job list. Run
   `pnpm exec vitest run scripts/ci-hosted-route.test.mjs scripts/ci-server-health.test.mjs scripts/ci-server-first.test.mjs scripts/ci-workflow.test.mjs`.
   Update `docs/developers/ci-and-gates.md`, `docs/backlog.md` and the CI backlog bundle. Check an
   ordinary current-head PR's planner output and actual runner labels. Record what the live run
   exercises and which failures remain covered by fixtures. Roughly 45 production and 85 test lines.

[f]: https://github.com/clintongormley/waitron/actions/runs/46252793356/job/141314601841
[k]: https://github.com/clintongormley/waitron/actions/runs/46252219847/job/141312795533
[o]: https://github.com/clintongormley/waitron/actions/runs/46253677724/job/141317384400
[p]: https://github.com/clintongormley/waitron/actions/runs/46254951334/job/141321384391
