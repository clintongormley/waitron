# A2069 — Run nightly mutation shards on free CI servers

## Reuse search

`rg -n 'CAPACITY_READ_TOKEN|runs-on|max-parallel|mutationCallers' .github/workflows scripts` found a fixed `ubuntu-latest` in `mutation-sharded.yml:36`. [Run 49468351177](https://github.com/clintongormley/waitron/actions/runs/49468351177) requested GitHub for all 109 shards. None reached CI routing. Reuse `ci.yml:63`’s free-slot rule and `scripts/ci-server-health.mjs`’s bounded read. Ordinary batch balancing can intentionally queue work. Searching Cloud `82d80a57a` for `workflowPath|jobInventory|memoryCapacity` found the admission, paging and guest limits below.

[Cloud #1669](https://github.com/waitron-io/waitron-cloud/pull/1669) shipped the 256-job read first. [Probe 49486676680](https://github.com/clintongormley/waitron/actions/runs/49486676680) passed on the first attempt while the nightly was queued.

## 1. Prove the job names and GitHub limits

Use separate registered worktrees and PRs. Start with a failing Waitron `scripts/ci-workflow.test.mjs` route guard. Dispatch the nested matrix on a branch with the chooser forced to GitHub in that branch only, `-f packages=ui-core,db`. Capture exact names, called paths, commits and release times before coding Cloud’s allowlist. Stop before Cloud admission if db takes over 165 minutes, 10% above today’s roughly 150 minutes. This trial cannot test ui. The single ui-core group does not exercise ui’s seven groups. Report the trial to the watcher.

## 2. Cloud PR and installation

- Extend `scripts/disposable-tests/{ci-canary,ci-identity,control}.mjs` and `deploy/disposable-tests/session.py` for same-repository `mutation.yml` schedules and manual runs. Check workflow ID, event, both local reusable files at the source commit, attempt, full name and exact `self-hosted` and `dt-REPO-RUN-ATTEMPT-KEY` labels through pickup, worker admission and cleanup. Admit `mutation-ui-1…75`, `mutation-db-1…28` and `mutation-ui-core-1…6`. Keep `mutation-shared-1…7` on `ci.yml`. Keep the projected 224 jobs within the 256-job limit, retaining paging, completeness, uniqueness and run limits.
- Long jobs delay PRs. Pick ordinary work first. In `control.mjs` and `leases.mjs`, set the server share with one number, default 0.5. Apply it atomically across runs to the healthy memory-fitting pool, rounding down and counting promises and guests once. Publish the remaining allowance less queued shards. Exclude those shards from ordinary `serverWaiting`. Keep 16 GiB guests. Use the existing 65-minute maximum for 50-minute UI jobs.
- Test first in `ci-auto.test.mjs`, `ci-leases.test.mjs` and `ci-session.test.py` for pickup past 100, wrong identity refusal at both ends, two simultaneous requests for the last place and PR pickup. Update controller README and Cloud backlog. Estimate 240 product and 165 test lines.
- Land Cloud. Follow the README’s hosted window, drain, publish hosts and controller, qualify guest-tools, local-runtime and cancellation, restore the saved mode on success and confirm real PR pickup before enabling nightly routing.

## 3. Waitron PR and live check

- Each `mutation-sharded.yml` matrix member calls `mutation-shard.yml` with its number and full total. A two-minute hosted chooser reads capacity on release. Pass the existing read secret by name through both calls from `mutation.yml` to that step alone. Use the workflow commit’s `ci-server-health.mjs`, contents read only. Require server mode, matching head selection, first attempt, live data aged 0 to under five minutes, nobody waiting, a free slot and positive allowance. Otherwise use GitHub, including failed reads and reused outputs.
- Release up to 11/3/2 calls for ui/db/ui-core in the 16-slot pool. Raise these limits when the second server arrives under D592. Count choosers and GitHub shards together in 7/2/1 groups by run, package and shard number modulo the cap, computed before the chooser. Use unique groups for server shards. Follow `publish-ui.yml`’s `queue: max` without cancellation. Keep hosted-only caches, Chromium installation, timeouts, reports, scoring after failure, the 90 floor and unsharded jobs.
- Use `recover` in `scripts/ci-server-health.mjs` for a server shard still unassigned after five minutes. Suppress the alarm and recovery while it waits solely for mutation’s share. Once no sibling shard is running, cancel the stalled run and rerun failed jobs on GitHub as second attempts. Test those choices in `ci-server-health` and `ci-hosted-route`. Pin ui 1–75, db 1–28 and ui-core 1–6 in `scripts/ci-workflow.test.mjs:464–477` so a count change fails locally until Cloud is updated. Guard labels, caches and late choices. Follow moved steps in timeout and `mutation-break-thresholds` checks. Also run `ci-server-first`, `mutation-workflow`, `mutation-shard` and `mutation-aggregate` tests. Update `docs/developers/ci-and-gates.md` and CI backlog. Estimate 240 workflow/helper lines including 100 moved and 160 test lines.

Remove the branch override after PR pickup. Before merging Waitron, dispatch the branch with `-f packages=db,ui-core` with at least ten overlapping PR jobs. Require late reads after earlier completions, actual server and GitHub pickups matching free and busy choices, both caps and PR start waits at the 90th percentile within seven comparable prior runs. Record jobs, times, labels and runners. Use the first nightly after merging to verify ui and all 109 reports reaching three scores.

| Source | Words | Use |
| --- | --- | --- |
| [GitHub concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency) | “Up to 100 jobs or workflow runs” | Queue overflow within each group. |
