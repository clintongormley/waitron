# A1027. Run the Till browser tests in nine CI groups

## Goal

CI runs all Till browser tests in nine groups and combines all nine coverage reports. Close A1027 once the full run shows the new groups have room before 300 seconds. The owner chose “9-group split, close (Recommended)” in Lane H’s 4 December 13:02 watcher note.

## Change

1. Update the existing pins in `scripts/ci-workflow.test.mjs` for routing, the matrix, the Vitest shard argument and both coverage-download attempts. Run that guard on the seven-group workflow and observe the count mismatch. Bring `.github/workflows/ci.yml` up to nine in those four places. Update the Till counts in `scripts/ci-hosted-route.test.mjs` and keep its existing capacity scenarios.
2. Reuse the current duration sequencer and the coverage-on estimates shipped in A1870 (#5236). Compare the seven- and nine-group allocations for `pnpm exec vitest list --filesOnly --json` from `apps/till`. Every discovered file must occur in exactly one nonempty group, including files with estimated weights. Retain the current weights where no newer qualified measurement exists. If such a log adds timings for new files, use `scripts/test-durations.mjs` to add those measurements to `apps/till/test-durations.json`. Leave the packing algorithm, timeouts, worker limits, coverage thresholds and all tracing alone.
3. Run `pnpm exec vitest run scripts/ci-workflow.test.mjs scripts/ci-hosted-route.test.mjs`. Run the lane’s unedited fiscal and published-sale checks. Update the current shard count in `docs/developers/ci-and-gates.md`, keeping earlier figures dated. Remove the A1027 entry and its row in `docs/backlog/ci.md`, preserve the old run receipts in the CI guide, and point the guide’s tracing explanation there. The change closes the investigation under the owner’s decision. A new stall can still be diagnosed from the existing trace.

## Finish line

One reviewed PR with current-head PR CI and a manual `ci.yml` run on that same head. Verify the nine Till jobs and coverage merge passed and report the duration of each “Run the till shard” step separately from runner setup and upload. Use 280 seconds as the proposed maximum per test step, giving at least 20 seconds of room before 300. Check GitHub incident history, checkout times and download logs before accepting the measurement. Record the run and its timings in the PR and Lane H progress log before landing. If the run misses the target, keep A1027 open and bring the observed slow step to the watcher.

Allow roughly 15 changed workflow lines, 20 guard lines, up to 50 timing rows if measured, and the documentation changes needed to retire the backlog entry. This changes neither the Till product nor its tests. One Claude run-it review covers the CI branch.
