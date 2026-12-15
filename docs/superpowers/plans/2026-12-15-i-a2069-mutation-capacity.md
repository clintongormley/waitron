# A2069 — Run nightly mutation shards on free CI servers

## Reuse search

`rg -n 'CAPACITY_READ_TOKEN|runs-on|max-parallel|mutationCallers' .github/workflows scripts` found a fixed `ubuntu-latest` in `mutation-sharded.yml:36`. [Run 49468351177](https://github.com/clintongormley/waitron/actions/runs/49468351177) requested GitHub for all 109 shards. None reached CI routing. Reuse `ci.yml:63`’s free-slot rule and `scripts/ci-server-health.mjs`’s bounded live read. Leave ordinary batch balancing alone because it can intentionally queue work. In Cloud at `82d80a57a`, searching `workflowPath|jobInventory|memoryCapacity` found the existing admission, paged reads and guest limits below.

## 1. Let Cloud accept the work and keep room for pull requests

- In `scripts/disposable-tests/{ci-canary,ci-identity,control}.mjs` and `deploy/disposable-tests/session.py`, extend ordinary pickup, worker checks and cleanup for same-repository `mutation.yml` schedules and manual runs. Check workflow ID, event, source commit, both local reusable files at that commit, run, attempt, exact displayed job name and matching `self-hosted` and `dt-REPO-RUN-ATTEMPT-KEY` labels. Only admit numbered keys `mutation-ui-1…75`, `mutation-db-1…28` and `mutation-ui-core-1…6` there. Keep `mutation-shared-1…7` on `ci.yml`. Allow 256 jobs for the projected 224 in all affected job reads including capacity. Keep 30-row pages and reject short, changing or duplicate lists.
- Long jobs can delay PRs. Pick ordinary work first. In `control.mjs` and `leases.mjs`, limit nightly work across runs to half the healthy pool that fits in memory, rounded down. Count pending starts and occupied slots once, enforce at reservation and publish remaining mutation slots in the existing capacity value. Racing choices may wait for a slot. Keep 16 GiB guests.
- Start with failing `ci-auto.test.mjs`, `ci-leases.test.mjs` and `ci-session.test.py` cases for pickup past job 100, wrong identity refusal at both ends, competing runs and PR pickup at the cap. Update the controller README and Cloud backlog. Estimate 220 product and 150 test lines.

## 2. Install before switching Waitron

Land Cloud first. Follow `deploy/disposable-tests/README.md`’s hosted window. Save and verify the mode change, drain existing jobs, publish matching hosts and controller, run guest-tools, local-runtime and cancellation checks, then restore and verify the saved mode on success. Confirm a real PR job starts on the server before enabling nightly routing. Use separate registered worktrees and PRs.

## 3. Choose again as each shard is released

- Keep `mutation.yml`’s package selection and `mutation-sharded.yml`’s capped matrix. Each member calls `mutation-shard.yml` with its number and full total. A two-minute hosted job inside that call reads capacity for its dependent shard. Pass only the existing read secret by name to the chooser. Extend `ci-server-health.mjs` at the workflow commit. Require server mode, matching head selection, first attempt without a hosted marker, live data aged 0 to under five minutes, nobody waiting, a free slot and positive mutation allowance. Otherwise use GitHub, including failed reads and reused outputs. Keep 7/2/1 simultaneous calls for ui/db/ui-core, timeouts, reports, scoring after failure, the 90 floor and unsharded jobs.
- First fail `scripts/ci-workflow.test.mjs` on the missing route and `ci-hosted-route.test.mjs` on free versus busy, stale and failed reads. Follow the moved steps in the timeout and `mutation-break-thresholds.test.mjs` guards. Run those and `ci-server-first`, `ci-server-health`, `mutation-shard` and `mutation-aggregate` tests. Update `docs/developers/ci-and-gates.md` and the CI backlog bundle. Estimate 150 workflow/helper lines including 100 moved and 105 test lines.

Before switching, confirm displayed names and late chooser timing by hosted dispatch. Compare overlapping PR job start waits with seven comparable PR runs under the campaign’s healthy GitHub rule. Pass when the 90th percentile stays within that baseline, a later ui-core read follows its predecessor’s finish, free and busy readings produce actual server and hosted assignments, both caps hold and all 109 reports reach three scores. Record attempt, jobs, times, labels and runners. Keep the route off if the pilot fails.
