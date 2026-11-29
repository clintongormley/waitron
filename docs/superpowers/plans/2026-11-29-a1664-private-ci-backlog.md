# Keep an incomplete GitHub read from wasting CI slots (A1664)

Give a new CI batch another chance to reach the private pool when GitHub's workflow list is moving
under the planner. A single placement cannot move a job that already carries a GitHub runner label.
The sampled runs had work running or complete by the recheck, so none could move through the
[workflow jobs API][api] without cancelling or restarting work. Lane I left them in flight after
reading `ci-run-story.sh 46252793356` and `ci-run-story.sh 46252219847`. Both stories show completed
private shards alongside waiting GitHub shards.

At 11:33 CET, the [F planner][f] placed 7 of 57 jobs privately. The `serverLoad` calculation in
`scripts/ci-server-health.mjs:410` used 50 visible private jobs against the snapshot's 7 busy slots
and no waiting jobs. The [K planner][k] and [D planner][d] created 23 and 25 runnable private jobs
at 11:33:38 and 11:33:39, after the 11:32:52 capacity observation and before F's 11:33:48 decision.
Job records show all 48 ran privately; D's last one finished at 11:50:22. Ignoring the visible count
would have discarded real work. The ratio balances the jobs visible at placement time. Once the
server finished those jobs, the remaining GitHub-labelled jobs could only wait on GitHub.

The [O planner][o] and [later K planner][p] each placed zero private jobs. O's queued workflow
list changed its count on reread (7 to 6 with 6 rows). Later K's in-progress list ended short twice
(1 of 2 rows followed by an empty page). `serverHealth` records these errors and `serverRoute`
returns hosted at line 370 before using capacity. The existing ten-second delayed retry applies to
job-list count drift. A read of the controller at 12:03 found 12 admissible slots and no busy slots.
A separate `ci-state.sh` read at the same minute found 112 hosted jobs waiting. The [next planner][n]
read complete inventories 25 seconds after O's refusal and placed all four jobs privately. A
[health run][h] read a complete in-progress list after later K, six minutes later. These show the
failure clears between requests. The incident logs leave recovery after ten seconds unverified.

1. Reuse the planner's single ten-second delayed reread budget in `scripts/ci-server-health.mjs`.
   On a first batch, after the existing immediate reread, allow it also for a changed workflow-run
   total or an empty page before the advertised total in either CI workflow list. Reread from
   page one and require a complete, consistent result. Keep read two's exception for agreeing
   short queued rows ahead of the delayed retry. Keep job-list drift behavior and hosted fallback
   for unresolved or invalid reads. If both workflow lists fail, only one gets the delayed read.
   No change to routing policy, capacity arithmetic, recovery, runner trust or already queued jobs.
2. In `scripts/ci-hosted-route.test.mjs`, reproduce the O and later K failure shapes first. Supply a
   complete third read and assert the emitted private assignments for current capacity. Keep the
   hosted outcome for a third read that is still short, and prove the two lists share one delayed
   reread with the existing job retry. Run the route, health, server-first and CI workflow suites.
3. Update `docs/developers/ci-and-gates.md`, `docs/backlog.md` and `docs/backlog/ci.md`. Read a
   current-head PR's planner and job labels. Live qualification needs a logged delayed read followed
   by actual private placements. If it does not occur, keep that qualification open. About 25
   product and 65 test lines. Later capacity changes and the full-day balance stay open.

The Lane I watcher cleared this plan at 12:14 CET on 29 November. Keep the qualification open until a live planner logs the delayed reread and its selected jobs run privately.

[f]: https://github.com/clintongormley/waitron/actions/runs/46252793356/job/141314601841
[k]: https://github.com/clintongormley/waitron/actions/runs/46252219847/job/141312795533
[d]: https://github.com/clintongormley/waitron/actions/runs/46252842272/job/141314757451
[o]: https://github.com/clintongormley/waitron/actions/runs/46253677724/job/141317384400
[p]: https://github.com/clintongormley/waitron/actions/runs/46254951334/job/141321384391
[n]: https://github.com/clintongormley/waitron/actions/runs/46253823436/job/141317843795
[h]: https://github.com/clintongormley/waitron/actions/runs/46255493781/job/141323032799
[api]: https://docs.github.com/en/rest/actions/workflow-jobs
