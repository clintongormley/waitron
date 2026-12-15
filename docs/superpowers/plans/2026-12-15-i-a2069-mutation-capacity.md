# A2069 — Run nightly mutation shards on free CI servers

## Reuse search

`rg -n 'CAPACITY_READ_TOKEN|runs-on|max-parallel|mutationCallers' .github/workflows scripts` found a fixed `ubuntu-latest` in `mutation-sharded.yml:36`. [Run 49468351177](https://github.com/clintongormley/waitron/actions/runs/49468351177) requested GitHub for all 109 shards. None reached CI routing. Reuse `ci.yml:63`’s free-slot rule and `scripts/ci-server-health.mjs`’s bounded read. Ordinary batch balancing can intentionally queue work. Searching Cloud `82d80a57a` for `workflowPath|jobInventory|memoryCapacity` found the admission, paging and guest limits below.

## 1. Prove the job names and GitHub limits first

Use separate registered worktrees and PRs. Start with a failing Waitron `scripts/ci-workflow.test.mjs` route guard. Dispatch the nested matrix on a branch with the chooser forced to GitHub in that branch only, `-f packages=ui-core,db`. Capture exact names, called paths, commits and release times before coding Cloud’s allowlist. Check occupancy each minute. Stop before Cloud if grouping leaves a hosted slot idle for a full minute with work waiting. Report the trial to the watcher.

## 2. Cloud PR and installation

- Extend `scripts/disposable-tests/{ci-canary,ci-identity,control}.mjs` and `deploy/disposable-tests/session.py` for same-repository `mutation.yml` schedules and manual runs. Check workflow ID, event, both local reusable files at the source commit, attempt, full name and exact `self-hosted` and `dt-REPO-RUN-ATTEMPT-KEY` labels through pickup, worker admission and cleanup. Admit `mutation-ui-1…75`, `mutation-db-1…28` and `mutation-ui-core-1…6`. Keep `mutation-shared-1…7` on `ci.yml`. Allow 256 jobs for the projected 224 in all affected reads including capacity. Retain paging, completeness, uniqueness and run limits.
- Long jobs delay PRs. Pick ordinary work first. In `control.mjs` and `leases.mjs`, atomically limit nightly starts across runs to half the healthy memory-fitting pool rounded down, counting promises and guests once. Publish the remaining allowance less queued shards. Exclude those shards from ordinary `serverWaiting`. Keep 16 GiB guests. Use the existing 65-minute maximum for 50-minute UI jobs.
- Test first in `ci-auto.test.mjs`, `ci-leases.test.mjs` and `ci-session.test.py` for pickup past 100, wrong identity refusal at both ends, two simultaneous requests for the last place and PR pickup. Update controller README and Cloud backlog. Estimate 240 product and 165 test lines.
- Land Cloud. Follow the README’s hosted window, drain, publish hosts and controller, qualify guest-tools, local-runtime and cancellation, restore the saved mode on success and confirm real PR pickup before enabling nightly routing.

## 3. Waitron PR and live check

- Each `mutation-sharded.yml` matrix member calls `mutation-shard.yml` with its number and full total. A two-minute hosted chooser reads capacity on release. Pass the existing read secret by name through both calls from `mutation.yml` to that step alone. Use the workflow commit’s `ci-server-health.mjs`, contents read only. Require server mode, matching head selection, first attempt, live data aged 0 to under five minutes, nobody waiting, a free slot and positive allowance. Otherwise use GitHub, including failed reads and reused outputs.
- Propose 11/3/2 calls for ui/db/ui-core. Count choosers and GitHub shards together in 7/2/1 groups by run, package and shard number modulo the cap, computed before the chooser. Use unique groups for server shards. Follow `publish-ui.yml`’s `queue: max` without cancellation. Keep hosted-only caches, Chromium installation, timeouts, reports, scoring after failure, the 90 floor and unsharded jobs.
- Extend Server health’s existing check to report server shards unassigned five minutes after choice. Operators check the cause and rerun hosted. Never cancel siblings automatically. Guard limits, labels, caches, late choices and alerts in `ci-workflow`, `ci-hosted-route` and `ci-server-health`. Follow moved steps in timeout and `mutation-break-thresholds` checks. Also run `ci-server-first`, `mutation-workflow`, `mutation-shard` and `mutation-aggregate` tests. Update `docs/developers/ci-and-gates.md` and CI backlog. Estimate 240 workflow/helper lines including 100 moved and 160 test lines.

Remove the branch override after PR pickup. Before merging Waitron, verify a branch dispatch under the healthy GitHub rule with at least ten overlapping PR jobs. Require late reads after earlier completions, actual server and GitHub pickups matching free and busy choices, both caps, 109 reports reaching three scores and PR start waits at the 90th percentile within seven comparable prior runs. Record jobs, times, labels and runners.

| Source | Words | Use |
| --- | --- | --- |
| [GitHub concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency) | “Up to 100 jobs or workflow runs” | Queue overflow within each group. |
