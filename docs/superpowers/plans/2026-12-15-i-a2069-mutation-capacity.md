# A2069 — Run nightly mutation shards on free CI servers

## Reuse search

`rg -n 'CAPACITY_READ_TOKEN|runs-on|max-parallel|mutationCallers' .github/workflows scripts` found a fixed `ubuntu-latest` in `mutation-sharded.yml:36`. [Run 49468351177](https://github.com/clintongormley/waitron/actions/runs/49468351177) requested GitHub for all 109 shards. None reached CI routing. Reuse `ci.yml:63`’s free-slot rule and `scripts/ci-server-health.mjs`’s bounded read. Leave ordinary batch balancing alone because it can intentionally queue work. Searching Cloud `82d80a57a` for `workflowPath|jobInventory|memoryCapacity` found the admission, paging and guest limits below.

## 1. Check names before releasing Cloud

In separate registered worktrees, start with a failing Waitron `scripts/ci-workflow.test.mjs` route guard. Dispatch the proposed nested matrix on a branch forced to GitHub. Capture exact chooser and shard names, called paths, commits and release times before coding Cloud’s allowlist. Keep server routing off for this trial.

## 2. Cloud PR and installation

- Extend `scripts/disposable-tests/{ci-canary,ci-identity,control}.mjs` and `deploy/disposable-tests/session.py` for same-repository `mutation.yml` schedules and manual runs. Check workflow ID, event, both local reusable files at the source commit, attempt, full displayed name and exact `self-hosted` and `dt-REPO-RUN-ATTEMPT-KEY` labels through pickup, worker admission and cleanup. Admit only `mutation-ui-1…75`, `mutation-db-1…28` and `mutation-ui-core-1…6`. Keep `mutation-shared-1…7` on `ci.yml`. Allow 256 jobs for the projected 224 in all affected reads including capacity. Retain 30-row pages, completeness, uniqueness and run limits.
- Long jobs delay PRs. Pick ordinary work first. In `control.mjs` and `leases.mjs`, cap nightly reservations across runs at half the healthy memory-fitting pool rounded down. Count pending starts and occupied slots once. Publish the remaining allowance, accounting for waiting shards there so they never inflate ordinary `serverWaiting`. Retain 16 GiB guests and 55-minute leases. Verify setup and cleanup fit around the 50-minute UI limit.
- Test first in `ci-auto.test.mjs`, `ci-leases.test.mjs` and `ci-session.test.py` for pickup past 100, wrong identity refusal at both ends, competing starts and PR priority. Update controller README and Cloud backlog. Estimate 240 product and 165 test lines.
- Land Cloud. Follow the README’s hosted window, drain, publish hosts and controller, qualify guest-tools, local-runtime and cancellation, restore the saved mode on success and confirm real PR pickup before enabling Waitron routing.

## 3. Waitron PR and live check

- Each `mutation-sharded.yml` matrix member calls `mutation-shard.yml` with its number and full total. A two-minute hosted chooser reads capacity on release. Pass the existing read secret by name through both calls from `mutation.yml` to that step alone. Use the workflow commit’s `ci-server-health.mjs`, contents read only. Require server mode, matching head selection, first attempt without a hosted marker, live data aged 0 to under five minutes, nobody waiting, a free slot and positive allowance. Otherwise use GitHub, including failed reads and reused outputs.
- Propose 11/3/2 concurrent calls for ui/db/ui-core. Limit GitHub shards to 7/2/1 by run, package and shard number modulo that cap, default group zero on missing output. Use unique groups for server shards. Follow `publish-ui.yml`’s `queue: max` without cancellation. Keep hosted-only caches, Chromium installation, timeouts, reports, scoring after failure, the 90 floor and unsharded jobs.
- Guard these limits, labels, cache conditions and late choices in `ci-workflow` and `ci-hosted-route`. Follow moved steps in timeout and `mutation-break-thresholds` checks. Run those and `ci-server-first`, `ci-server-health`, `mutation-workflow`, `mutation-shard` and `mutation-aggregate` tests. Update `docs/developers/ci-and-gates.md` and CI backlog. Estimate 205 workflow/helper lines including 100 moved and 135 test lines.

Pass when late choices follow earlier completions, free and busy observations produce actual server and GitHub pickups, both limits hold, all 109 reports reach three scores and overlapping PRs’ 90th-percentile job start wait stays within seven comparable prior runs under the healthy GitHub rule. Record jobs, times, labels and runners. After five minutes unassigned, check controller and queue, stop the pilot if stranded and rerun hosted on the same commit once the cause is understood. No automatic cancellation of sibling jobs.

| Source | Words | Use |
| --- | --- | --- |
| [GitHub concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency) | “Up to 100 jobs or workflow runs” | Queue overflow within each group. |
