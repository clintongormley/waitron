# A1027. Run the Till browser tests in nine CI groups

## Goal

CI runs all Till browser tests in nine groups and combines all nine coverage reports. The owner chose “9-group split, close (Recommended)” in Lane H’s 4 December 13:02 watcher note. The watcher cleared the plan on 5 December at 14:42 CET. Close A1027 after the full run measures jobs 2–9 at or below 270 seconds. Group 1 will probably miss: it holds `src/till-app.test.ts` (200.9 seconds median, 271.4 seconds in one passing job). On run `47488081094` its test step took 266 seconds and the job took 296. The sequencer keeps each file whole. The watcher will carry the group 1 target to Lane F’s A1870 step 3 through its queue. A1870’s current written plan uses the existing deadline as its split trigger. The watcher owns the follow-up on the separate timing target (Claude finding 2).

## Runner release

Cloud D700 changed the key limits in `scripts/disposable-tests/ci-identity.mjs:4` and `deploy/disposable-tests/session.py:79`, and updated the refusal case in `scripts/ci-leases.test.mjs:237`. [Cloud #1610](https://github.com/waitron-io/waitron-cloud/pull/1610) landed as `6faba06bda1465c55d899bd4fcdb801ae1fe9f66`. On 5 December at 15:10–15:11 CET, Lanes I and J confirmed that generation `d700-c3777d016e74` on the controller and both hosts accepted groups 8 and 9 and refused 10. Keep the existing routing. Two more groups cost two more runner setups per Till run (Claude finding 8). That is the cost of the owner’s split, with the shared pool still deciding which jobs it can run.

## Change

1. Update the two existing Till count pins in `scripts/ci-workflow.test.mjs` and observe both fail against the seven-group workflow. In `.github/workflows/ci.yml`, set the routing count, matrix, shard denominator and both coverage downloads to nine. Keep tracing, deadlines and worker settings. Update the guide pointer and the wide-file tracing comment.
2. Reuse A1870’s recent coverage-on duration table. The sequencer repacks the current inventory when the shard count changes. Refresh `apps/till/test-durations.json` only if a newer qualified run supplies useful measurements. `pnpm exec vitest run scripts/ci-workflow.test.mjs scripts/ci-server-first.test.mjs scripts/vitest-duration-sequencer.test.mjs` checks routing, both coverage downloads and that each discovered project/file pair is assigned once. Run the lane’s unedited fiscal and published-sale checks.
3. Update current counts and the tracing decision in `docs/developers/ci-and-gates.md`. Include the A1027 entry and recurrence-row removal from `docs/backlog/ci.md` in the candidate so the full run tests the exact head that would land. Update the nearby archiver reference. Require qualification before merging the candidate. Keep links to the old run receipts in the guide, where the tracing instructions are already kept (Claude finding 7). The watcher’s 4 December note says to reopen the investigation on recurrence.

## Finish line

One reviewed PR with current-head PR CI and one manual full `ci.yml` run on the same head. Record each Till job’s elapsed and test-step times, the passing nine-report merge, and the merged test and file counts. Check GitHub incident history, checkouts and downloads before using the timing evidence. If any of groups 2–9 misses, keep A1027 open and bring the observed slow step to the watcher.

Expected diff apart from this plan: about 8 workflow lines added and 8 removed, 2 guard lines added and 2 removed, and about 20 documentation lines added and 75 removed, including the backlog’s section and row. No Till product code or tests change. Two Claude run-it reviews cover the contract between the workflow and runner release.
