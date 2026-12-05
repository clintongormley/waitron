# A1027. Run the Till browser tests in nine CI groups

## Goal

CI runs all Till browser tests in nine groups and combines all nine coverage reports. Close A1027 once the full run shows every Till job meets the agreed margin below 300 seconds. The owner chose “9-group split, close (Recommended)” in Lane H’s 4 December 13:02 watcher note.

## Before building

Waitron Cloud main at `f3120b7b81953f92d6abdd52a28c6e48b00683b9` allows `test-till-7` and refuses `test-till-8` and `test-till-9` in both the controller and host checks. The workflow can send those jobs to the disposable runners. Obtain the watcher’s clearance and evidence of published controller and host support for both keys before changing the workflow, as the CI guide requires. Agree the job-time target with the watcher before the coverage run.

## Change

1. Update the two existing Till count pins in `scripts/ci-workflow.test.mjs` and observe both fail against the seven-group workflow. In `.github/workflows/ci.yml`, set the routing count, matrix, shard denominator and both coverage downloads to nine. The existing generic checks tie the matrix and downloads to the shard count. Leave the tracing, limits and worker settings in place.
2. Use the existing duration sequencer and A1870’s current coverage-on weights. They spread the 806 discovered files across nine groups with about 524 estimated file-seconds each. These sums are estimates of work. Group 1 still includes `src/till-app.test.ts`, which took 271.4 seconds in a passing hosted coverage job. Update `apps/till/test-durations.json` only if a newer qualified run supplies useful measurements. `pnpm exec vitest run scripts/ci-workflow.test.mjs scripts/ci-server-first.test.mjs scripts/vitest-duration-sequencer.test.mjs` checks the routing and that each discovered project/file pair is assigned once. Run the lane’s unedited fiscal and published-sale checks.
3. Update current counts in `docs/developers/ci-and-gates.md` and the workflow’s link to the guide. Keep historical figures dated. Remove the A1027 backlog section and table row once qualified, update the nearby A1870 reference, and keep the old run receipts and the owner’s decision to retain tracing in the guide.

## Finish line

One reviewed PR with current-head PR CI and one manual full `ci.yml` run on the same head. Record all nine jobs’ elapsed and test-step times, the passing nine-report merge, and the merged test and file counts. Check GitHub incident history, checkouts and downloads before using the timing evidence. If a job misses the agreed target, keep A1027 open and bring the observed slow step to the watcher.

Expect five workflow count edits and their guide pointer, two guard edits, measured timing rows if available, and documentation. No Till product files or tests change. Two Claude run-it reviews cover the contract between the workflow and runner release.
