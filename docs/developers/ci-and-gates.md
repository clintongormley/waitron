# CI and gates

## Scoped tests and full verification

On 24 December 2026, GitHub step times for 744 jobs across 20 PR runs (51467862845–51492401417) put checkout, setup, builds and uploads at 26,748 of 136,619 assigned seconds.
Preparation took longer than testing in only 37 of 600 successful timed test jobs. The watcher ruled out fewer server groups and combining lint with typechecking (24 December, A2340). Every run had a slow checkout of over ten seconds, so avoid using these figures as a baseline for savings.

Pull requests run selected packages without collecting package-wide coverage. Ordinary main
pushes run the change classifier, lint, root guards and their coverage, and code-selected typechecks
and bundle builds/smoke. The two typecheck jobs cover the whole workspace when selected. Main pushes start
no package tests or shared mutation in `ci.yml`. The separate UI registry publication retains its
package checks, and deploy-selected image smoke still runs (owner, 2026-11-08, A1452).

By default, a pull request tests the changed packages themselves and skips their dependents
(owner, 2026-11-08, A1461): a change to `packages/db` runs db's tests, not the server's. Within the
UI job, only whichever of `@waitron/ui` and `@waitron/ui-core` changed runs: each has its own gate,
`ui` and `ui_core`, and ui-core's package check reads `ui_core` too. The trade-off: the
typecheck jobs still check the whole workspace on every code change, so a renamed or changed
export fails the pull request, but a behaviour break in a dependent shows up only at the next
nightly or manual full run. To catch it before merging, run the affected dependents' tests
locally.

On a pull request, `test-guides` runs the server’s `src/guide-` suites, `src/setup-certificate.test.ts`,
`src/boot.mirror-surface.test.ts` and `src/boot.test.ts` for Markdown under `apps/server/src/guide/` and tests matching
`apps/server/src/guide-*.test.ts` directly under `src`. The classifier uses the remaining paths
to select the usual jobs. When those jobs include the server suite, it covers the guides
without a separate guide job. Guides alone count as documentation. Lint and root guards still run,
and a changed guide test gets a server typecheck when workspace typechecks skip. A setup edit
alongside guides keeps setup tests, both typechecks and the bundle. A till edit alongside guides keeps both focused jobs unless another path selects
the server suite. The final `ci` check requires a successful guide job when selected.
The pre-push hook and full runs use the ordinary classifier.

On 17 November 2026, #3612's shared table-padding change broke venue-service's
part-local station-heading spacing. Its unchanged dependent was outside that PR's selected
package tests; Lane E's run `44010882278`, venue-service shard 2, caught the Spanish 390 px
heading crossing Actions. The original test and a primitive part-local spacing case reproduce
it; retain the geometry assertions when checking a shared styling change.

The signing contract runs in `test-light-a`. When selected, it also runs an independent
Node consumer against its workspace and locally prepared tarballs. Changes to the shared
`scripts/release/prepare-ui.mjs` or the shared `packages/ui-core/test/package-consumer.test.mjs`
select both UI and contract consumers. UI retains its browser
checks; contract has no peer dependencies. Registry publication is separate from these checks.

Check the event and `changes` outputs before treating a green run as evidence about the workspace.
On ordinary main pushes, `code`, `scope` and `packages` still describe changed code, but every named
package gate is false. PRs keep their package gates and mutation floors. When a PR has packages scope and selects the till without the
server, `test-till-readers` runs four server suites. Handover-controlled loads the router,
order-group-submission and order-groups.fire-now-course load the shared placement function
through the till’s draft-place export, and till-reroute-e2e
reads the node-probe fixture. The final `ci` check requires this job to succeed when selected.
An independent server selection keeps the full server tests, including the stream job.

If you add a server test that reads the till, add its path to that job.
`scripts/server-till-readers.test.mjs` compares the list with literal references in server
src, test and scripts, except the A1308 and A1761 measurement scripts. It checks common
relative paths, package names and join or resolve calls. It can miss computed paths,
external helpers and reads through aliases. Keep reads directly in the tests that need them.

Brand PNG, SVG and ICO files under `packages/ui/brand/`, and its `README.md`, select
exactly UI, dashboard, setup and till tests. Paths already classified as documentation may
accompany them. Any other path keeps the ordinary selection. The hook and CI disable rename
detection when listing changed paths, so a move contributes both its old and new locations. CI retains root guards and
bundle-smoke; the hook typechecks those four readers without expanding to their dependents.
The UI job omits ui-core's suite and package check for this scope. Full runs still select all.
The readers include UI's lockup decoding tests, dashboard's direct SVG imports, setup's
imported lockup, and till's powered-by image check; the three app builds also copy brand/public.
The reader list is explicit: a new consumer needs that list updated. The selection tests exercise
the classifier, real workflow gate shell and hook; they do not discover new asset consumers.

The full CI run starts nightly at 02:00 UTC, on manual dispatch other than a `server_probe` one, and on `v*` releases. It tests all
packages, runs ESLint and Prettier with no saved results, collects coverage and requires the existing merged `98/98/98/95` thresholds. Scoped
runs skip coverage transfers and merge jobs. When selected on a PR, Dashboard uses six jobs instead of seven and db uses one instead of three. Shards check
that their test script exists before running, including when result uploads are skipped.

When CI selects the dashboard, till or `ui-core` tests, `test-webkit-startup` runs in WebKit the
eight theme start-up cases for each app, the dashboard colour field's tests and `wt-form-actions`'s
held-row tests. Changes scoped to `packages/ui` alone reach these on the next full run. The job reports to `ci` and runs on GitHub-hosted Ubuntu
for its sudo and APT installation. Vitest's driver uses the existing Chromium cache in restore-only
mode, with a headless-shell install on a miss. The same browser directory holds WebKit, but
the WebKit cache archives only `webkit-*` under a key for the OS, architecture, Ubuntu release
and Playwright version. Before a matching default-branch cache exists, each selected pull request
can save its own copy. The job's WebKit library packages are cached separately (see
[Every apt wait is bounded](#every-apt-wait-is-bounded)); only full runs on `main` save them. See [GitHub's cache access rules](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#restrictions-for-accessing-a-cache)

After full verification on main, the run publishes its pinned SHA images and asks the existing
`main-tag-guard.sh` before moving `:main`. Ordinary main pushes and pushes to `maintenance/*` publish no container image.
A manual full run on another branch verifies without publishing. The private UI-package workflow
`publish-ui.yml` retains its separate publication policy. `image-nightly.yml` remains available
for manual smoke checks; its former nightly schedule is replaced by full CI.

Each non-PR run has a unique concurrency group. Only a newer PR run cancels its predecessor.
Equal-tree PR reuse has been removed. Main selects changes since the newest completed successful
push, scheduled or manual main ancestor among the latest 100 runs. Queued, running, failed and
cancelled runs do not become baselines. Missing history or an unreadable API selects global change
scope; failed, partial, unsafe or oversized path output does the same. Main uses that scope for quick
checks, not package tests. A successful docs run cannot hide a failed quick check on earlier code:
that code is included in its range before the docs run can succeed. Apart from what the fourth
landing check in [workflow-guide.md](workflow-guide.md#commits-pull-requests-and-merging) catches,
failures caused only by combining branches wait for the next full package run; the owner accepted
this delay on 8 November 2026.

For immediate full verification, run `gh workflow run ci.yml --ref main`, record the selected SHA
and run ID, then read the final result. A failed nightly needs a fix followed by this manual run;
a passing retry alone is not a repair. On main this command also publishes after verification.

The local guards execute classification, aggregate and watchdog shells with controlled external
commands. Their workflow-expression checks establish wiring, not hosted scheduling or publication.
The watcher stopped the file-level prototype for cost on 7 November. Keep package-level selection;
the measurement is retained in [CI decisions](../backlog/ci.md#decisions-and-deliberate-limits).


This file holds the evidence behind Waitron's test gates: the mechanisms, the measurements, the
exact commands, and the incident that paid for each rule. The one-line versions of these rules
live in the repo root `CLAUDE.md` or its `.claude/rules/` files, which point here. Read this file
before touching CI, the pre-push hook, or the test gates, or when you need to check a claim
against its receipt.

The rules below fall into four rough groups: the gate commands themselves (the shallow check and
the pre-push hook), the CI job layout and scheduling, the pnpm filter traps, and the concurrency /
machine-resource rules, plus a migration-upgrade group: its coverage, how its stall report works, and
why it keeps its database in memory.

## Product file size

Keep each product TypeScript file within 1,000 physical lines, including comments and blank
lines. CI reports the path, line count and limit. When a file reaches its limit, move code into a
new file. Add or raise a cap in `scripts/product-file-size-limits.json` only with the watcher's or
owner's approval.

The first caps round the counts on main up to a multiple of 250. When a listed file sits more
than 250 lines below its cap, lower the cap to the nearest multiple of 250 at or above its current
count. Remove the entry if the new cap would be 1,000, the file drops below 1,000 lines, or the
file leaves the scan.

`pnpm exec vitest run scripts/product-file-size.test.ts` reads regular working-tree files listed
by Git under `apps/*/src/` and `packages/*/src/` with the `.ts` extension. The scan excludes
`testing/` directories, files named `test-helpers.ts`, and the suffixes `.test.ts`,
`.test-helpers.ts`, `.test-support.ts`, `.test-fixture.ts` and `.fixtures.ts`. It also excludes
`strings.ts`, `i18n/strings/`, dashboard and till `i18n/codes.ts`, dashboard
`i18n/alert-messages.ts`, country packs' `src/demo/` data and the generated
`packages/reporting/src/dr303-layout.ts`.

The guard uses the caps as entered. In review, check that caps are whole numbers, each path
appears only once, and each added or raised cap has approval. Look for product code renamed
or moved into any excluded path. For example, the two excluded `codes.ts` catalogues already
contain resolver code. Untracked files, other extensions and files outside the named source
directories lie outside the scan. Two pull requests can each pass against their own heads while
together growing a file past its cap or shrinking it enough to need a lower cap. The root guard
on main evaluates the combined result.

## The image's release metadata comes from its source

Before building either image, CI writes the pinned commit's full SHA and committer time with
`git show -s --format='%H:%ct' "$GITHUB_SHA"` into `build/source-metadata`. The Dockerfile passes
that input to the release generator with networking disabled for that step. A missing input, a
different SHA or an invalid time fails the build. Development builds still write a null stamp.

For a branch install, `waitron.sh` takes the SHA and committer date from its existing commit API
request and passes `WAITRON_SOURCE_METADATA` to both builds. It uses `jq` to read that response,
installing it through the bounded apt wrapper when absent; on a host without apt, install `jq`
yourself. This build argument takes precedence over the metadata file. The release stamp's field
shape stays the same, including the digest of the generator used to produce it. No runtime clock
or install time supplies the release floor.

The Git-less shell cases in `scripts/image-hour-release.test.mjs` execute the Dockerfile's release
command with every Git call refused. They also execute both CI preparation steps against a fixture
whose author and committer times differ. Image smoke exercises the real Docker build; the shell
cases do not establish Docker's network isolation. The original network stall's cause remains
unverified; the image no longer invokes the generator's optional source-fetch mode.

## Automatic private package releases

`publish-ui.yml` runs on main pushes changing either `packages/ui-core/**` or
`packages/contract/**`. It checks types, lint and coverage for both packages, prepares
numbered tarballs from the event’s full SHA and runs independent browser/Node
consumers before publishing. Only the
publish step receives `UI_PACKAGES_WRITE_TOKEN`. A failed upload fails the run;
the next qualifying merge attempts a new `0.2.<run number>` version.

The publisher uses a fixed UI/contract matrix, with UI-only Chromium setup and independent
failures (`fail-fast: false`). Each row runs the same source/preparation/installed-consumer
checks; contract runs in Node with no peers. Both upload with restricted access.
The first private contract release, `0.2.9`, passed the real publication and independent
download/driver-token consumer checks on 10 November 2026; the [receipt](shared-ui-preparation.md)
records its source and integrity. Cloud’s own-token installation remains separate; local
package checks do not establish registry access.

The publisher uses its own concurrency group with `queue: max` and no cancellation
of a running publication. This serializes uploads separately from `ci.yml`, whose
main runs still have distinct groups. GitHub documents a maximum of 100 pending
runs and ordering by when they begin waiting, so this is not an unlimited queue or
a guarantee that release numbers execute in increasing order. If a lower-numbered
run reaches npm after a newer release, npm can refuse its default `latest` tag
before upload. Keep that run red and read the error; the next qualifying merge
gets a new number. The local npm 11.20.0 probe accepted `0.2.742` above `0.2.0`
and refused it above `0.2.743`, sending no upload in the refused case.

Before running checks, the workflow verifies that the selected package declares
all four required scripts with the existing `runnable` guard. Chromium setup
matches the ordinary CI job without `--with-deps`; coverage uses its diagnostic
deadline wrapper and file-progress reporter.

The workflow tests read trigger, queue, credential and check wiring as text. They
execute the source-check, consumer and publish shells with controlled package-manager
boundaries, and the real selection/deadline helpers. Missing scripts and failed
checks must stop execution. Existing preparation and independent-consumer checks cover the tarball.
These local checks do not establish hosted Actions behavior or registry authority.
The [first hosted publication](https://github.com/clintongormley/waitron/actions/runs/42376444927)
succeeded on 7 November 2026, publishing `@waitron-io/ui-core@0.2.1` from
`47dda656b641794051c64d3752937ea7f2929f51`. The downloaded registry tarball's SHA-512
matches its registry integrity value, its manifest records that source commit, and
its `dist/LICENSE` and `dist/LICENSE-GRANTS.md` match the source files. The package
API reports private visibility and association with `waitron-io/waitron-cloud`.
Cloud's authenticated installation and portal/image qualification remain separate.

External provenance, read 2026-11-06:

| Claim | Source's words | Application here |
| --- | --- | --- |
| Uploads can queue without replacing the one pending run | [Actions concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency): “Up to 100 jobs or workflow runs” | `queue: max` permits multiple pending publications in one group. |
| Packages start private | [GitHub npm registry](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry): “default visibility is private” | The existing private package keeps its Cloud repository association; publication requests restricted access. |

## Disposable server-test runners

Set `DISPOSABLE_TESTS_MODE=server` to route CI jobs to Lane I's disposable Linux
runners. Same-repository pull requests, main pushes, tags, schedules, manual runs and
ordinary reruns can use the server. Fork pull requests stay on GitHub. The `server-queue-watchdog`, final `ci` summary, `publish` and `release` jobs stay on
GitHub. Keeping both the required result and the independent Server health workflow on GitHub
lets them run when server assignment stops (#2604). Image smoke always uses `ubuntu-latest` until a
disposable guest is qualified (watcher, 2026-11-09 08:20). CI still passes
`server_route` into the reusable image workflow, but that input does not choose its runner.

PR planning (`changes`) uses a server guest only on the first attempt of a same-repository
PR, with server mode and the existing selected-head and hosted-attempt gates. The published
snapshot must show a non-negative running count and positive capacity. The planner uses the
server if a slot is free and no server jobs are waiting, or if more than 20 jobs are waiting
on GitHub (`hostedWaiting`). The automatic retry skips the planner while a capacity reading
less than five minutes old shows all usable server slots occupied. The capacity variable
and the hosted-attempt variable must contain valid JSON. This placement uses the snapshot available before
the planner starts. Later planner attempts, forks, pushes, schedules and manual runs use GitHub.
Concurrent placements reserve no slots.

A server planning job installs a missing `gh` with three bounded apt attempts; each update
and install has a 20-second outer timeout and 10-second HTTP/HTTPS limits. The setup step
has its own three-minute limit inside the unchanged five-minute job limit. Hosted planning
uses the provided tool. Exhausted setup attempts do not fail planning: without `gh`,
the existing routing step selects GitHub. Checkout still fetches full history.

The workflow no longer uses `DISPOSABLE_TESTS_*_JOBS` family caps. The controller's
measured global pool limits simultaneous guests. Removing a workflow cap does not add
memory or runner slots. Publish matching controller and host job-key support before
adding a server-routed job or shard. Compare the release's job names and keys with the
admitted list in `scripts/ci-workflow.test.mjs`. Update the list with the route and run
both `scripts/ci-workflow.test.mjs` and `scripts/ci-server-first.test.mjs`.

These source links are pinned to Cloud `a8ca7fed`.
[Controller job names](https://github.com/waitron-io/waitron-cloud/blob/a8ca7feddd9a1338eac9fc18f311662db52a1b60/scripts/disposable-tests/ci-canary.mjs),
[controller keys](https://github.com/waitron-io/waitron-cloud/blob/a8ca7feddd9a1338eac9fc18f311662db52a1b60/scripts/disposable-tests/ci-identity.mjs),
[host keys](https://github.com/waitron-io/waitron-cloud/blob/a8ca7feddd9a1338eac9fc18f311662db52a1b60/deploy/disposable-tests/session.py).

Set `DISPOSABLE_TESTS_HEAD` to one full source SHA to select that commit, or unset it
for ordinary traffic. The watchdog uses the same selection. The selection reads the PR
head for a pull request and `github.sha` for the other events.

`DISPOSABLE_TESTS_HOSTED_ATTEMPTS` is a JSON object mapping run IDs to the exact next
attempt selected for hosted fallback. An unmarked user rerun remains eligible for the server, subject to the health check below. The
controller writes and reads back a marker before cancelling its owned attempt; a later
attempt does not inherit an earlier attempt's marker. Verify this on an actual rerun:
local expression checks do not establish when GitHub reads a changed repository variable.

`DISPOSABLE_TESTS_LABEL_PREFIX` defaults to `dt`. A server job requests `self-hosted`
and `dt-REPOSITORY_ID-RUN_ID-ATTEMPT-JOB-N`, with its existing shard number or 1 for a
single job. GitHub reports the hosted image job as `image / smoke`.
`scripts/ci-server-first.test.mjs` checks its literal hosted route and the other routing
expressions locally; these checks do not run a hosted image build. Existing check names, test commands, coverage merges,
setup retries and execution limits remain unchanged.

When configured, routing, planner recovery and the stalled-queue check read
`DISPOSABLE_TESTS_CAPACITY` using the repository secret `DISPOSABLE_CAPACITY_READ_TOKEN`.
Only the bounded variable read uses this credential. Queue and health inventories use the workflow token. A missing or empty secret, a failed read or an invalid
capacity value retains the workflow snapshot. The console and summary distinguish `fresh`,
`snapshot (no read token)` and `snapshot (fresh read failed)`. Fresh describes the variable read.
The observation it returns has its own age. When the Server health check sees old waiting jobs,
it logs the source, occupied and usable slot counts, and observation age. An unreadable count
or timestamp is logged as unavailable.
Create the repository-only token with Variables read access and renew it every 90 days;
trusted same-repository workflow code can access this credential.
If the source says `snapshot (fresh read failed)`, inspect the job log and stored capacity value;
renew an expired token.

| Source | Source words | Use here |
| --- | --- | --- |
| [Variable API](https://docs.github.com/en/rest/actions/variables#get-a-repository-variable) | “Variables” repository permissions (read) | Grant the capacity credential this read permission. |

The controller publishes `DISPOSABLE_TESTS_CAPACITY`: observed time, the slots it offers to new work (`slots`),
occupied slots and waiting jobs, plus hosted counts; a controller with A1910's change also publishes its usable slots as `serverSlots`. Preparation and manual work occupy capacity.
A controller with the [A1831 publisher change](../superpowers/plans/2026-12-03-a1831-server-health-full-pool.md)
counts each promised or admitted job once. If a promise clears before the worker takes the slot,
the next reading can show that slot as free. Earlier controllers count the job from the time its
worker records the admission. Quarantined slots and retained runners are excluded.
A failed free-slot health check publishes zero slots; a full pool uses its recorded capacity.

After licence and sign-off pass, the first attempt fills free server slots, then places enough of
the initial batch on the server to balance the total running and waiting jobs per slot on both
sides, including the new jobs. When a current capacity observation shows all 20 GitHub slots
occupied, the planner can give the server one more job per free slot, up to the number already
waiting on GitHub. It makes this choice before the first batch enters either queue. The planner uses
the balanced split when GitHub has no queue. The balanced server share rounds up. The
planner uses the larger of the published total and the total visible in its existing CI health
read for each pool. Adding those observations could count an admitted job twice while its runner
is being prepared. Manual work and newly visible CI jobs can also occupy different slots, so the
larger total can miss their combined load. The ordered family list puts typecheck, root guards and
lint first, followed by ascending server shards, the stream job, and the other enabled families
in their listed order. A family row's optional `server` field caps how many of its jobs the planner
places on the server; the rest of the server share passes to
the families after it. The existing repository, head
and hosted-mode checks still apply. A failed planner leaves lint and root guards on GitHub.

Queue balancing requires a readable inventory, positive server capacity, both hosted counts and
a snapshot less than five minutes old and dated no later than now. A reported stall, missing
hosted counts or a snapshot outside the age window sends placement back to the published free-slot
calculation. Unreadable server inputs send the batch to GitHub, as does a stall paired with a
snapshot outside the age window. Dependent merges and the mutation aggregate use GitHub on the first attempt.

A rerun that runs the planner again keeps the whole-route decision. Idle positive server capacity
wins without a hosted count. Otherwise CI reads this repository's queued and running workflows,
including fork PRs, and their current-attempt jobs. Jobs with a nonempty label list that excludes
`self-hosted` count as hosted. CI compares `(running + waiting) / slots` for each side,
using the stipulated 20 hosted slots. Ties select the server and zero server slots select GitHub.
A partial rerun reusing an earlier planner's outputs uses GitHub. The initial `changes` placement
still uses the run-creation snapshot. The watcher cleared these choices on 18 November at 10:36 CET.

Read the planner's `CI server job candidates`, capacity source, snapshot age and number of jobs
beyond free slots alongside the actual job labels. Even a fresh read contains the publisher's last
observation. Earlier placements can affect later planners once their jobs appear in the inventory.
Simultaneous planners can select from the same counts. Compare actual placement and pickup times
in an ordinary run with jobs placed beyond free slots. Record how long `server-queue-watchdog`
occupies a GitHub slot and whether the controller moves an untouched run back to GitHub. Once a
first attempt has waited a minute, the controller can move it if the server pool is full, fewer
than 20 hosted jobs are running, `serverWaiting / slots > hostedWaiting / 20` and no job in the
run blocks recovery. The controller ignores a successful `changes` job and the watchdog when
checking for work already started. Rounding the planner’s share up can cross the queue threshold.
[Controller overflow check](https://github.com/waitron-io/waitron-cloud/blob/b938005f99ce868486d5920203ca4b60c4ae582e/scripts/disposable-tests/ci-canary.mjs#L171-L262)

On 25 November, the first ordinary PR run with the #4323 routing script read a 167-second-old
observation with 10 of 12 server slots busy and no server jobs waiting. GitHub showed 20 running
and 146 waiting. The inventory showed one server job and 147 hosted jobs. Planner job
139170115400 (runner 39341) assigned all 45 eligible jobs to the servers, 43 beyond the two
free slots it calculated. Fifteen got a disposable runner on attempt 1 while all three fixed
GitHub jobs from the same batch were still unassigned. Two examples are `test-light-b`
(job 139171598726, runner 39345) and `test-heavy (1)` (job 139171599081, runner 39344), both of
which passed. This qualifies pickup beyond free slots. The observed checkout steps took up to
43 seconds in the first wave, so this run supplies placement evidence only.
[Run 45603920474, attempt 1](https://github.com/clintongormley/waitron/actions/runs/45603920474/attempts/1).

Under the former whole-run rule, [44036225100](https://github.com/clintongormley/waitron/actions/runs/44036225100) and [44036195836](https://github.com/clintongormley/waitron/actions/runs/44036195836) chose hosted on 17 November from snapshots about 51 seconds old (server 2/13, hosted 0/20), then the server emptied while those placements persisted; the watcher kept the policy at 08:28 CET.

Check the jobs' runner labels as well as the routing log. The server shards and their
coverage merge also require `DISPOSABLE_TESTS_MODE=server`. The 17 November nightly
ran during the hosted-mode window for a controller repair, from 01:28:41 to 02:55:16 UTC.
At 02:19:46 UTC its planner printed `CI route: server` from the idle-capacity read.
All 24 server shards, the server coverage merge and the final check passed on GitHub
runners. [Nightly attempt 1](https://github.com/clintongormley/waitron/actions/runs/44001983801/attempts/1)

`scripts/ci-hosted-route.test.mjs` exercises these decisions with controlled API replies,
including pagination and incomplete inventories; it does not measure live capacity.
Routing limits its queued-run lists to runs created in the last 24 hours, using
GitHub's `created` filter before checking list completeness. This omits older runs
from both queue pressure and the advertised total, including old runs with jobs
(watcher, 2026-11-14 10:24). This also omits queued retries of runs originally
created before the cutoff; in-progress retries remain visible. A missing recent
run makes the list unreadable unless the queued CI-workflow exception below applies.
Running-run lists and standalone commands keep their full history windows. Planner
discovery and the queued list in standalone `check` have the exceptions below; other standalone reads retain count completeness.
The query omits old records without enumerating or logging their individual ids.
Each strict list read restarts once from page 1 after an empty page before completion or a
changed valid total. During routing, its queued CI-workflow list is accepted when both reads
end on empty pages with identical row values, ignoring row order. The first read's empty
page may change its count. It uses the second read and logs
`Stale queued CI inventory count` with run IDs, row count, both starting counts and the date cutoff
(watcher, 2026-11-15 15:10). The run records below include natural acceptance of this queued-list exception.
Outside the discovery exceptions below, other lists discard earlier rows and require a complete
count. For a first-attempt batch, if the immediate reread of either CI workflow list still changes
count or ends short, the planner logs the discrepancy, waits 10 seconds and reads that list again
from page 1. If the queued list ends on an empty page twice with agreeing rows and a stable
count within the second read, the planner uses those rows without waiting. A job list whose
count changes on the reread can use the same wait. The planner waits at most once per routing
decision and requires a complete, consistent result on the third read. Unresolved reads use GitHub.
Duplicate or excess rows take precedence even when totals change. Malformed replies also refuse
the read.
Separate lists can each restart, increasing API reads within the existing two-minute
route-step limit; recovery still requires complete evidence before cancellation.

External provenance, read 2026-11-09:

| Claim | Source's words | Application here |
| --- | --- | --- |
| PR workflow identity can be reconstructed from a local reusable call | [Reuse workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows#calling-a-reusable-workflow), read 15 November: “the called workflow is from the same commit as the caller workflow” | Match `referenced_workflows[].sha` to the inspected `./.github/workflows/image-smoke.yml` call; retain the source head separately. |
| The routing script uses its workflow commit | [GitHub contexts](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#github-context): “The commit SHA for the workflow file.” | Read the routing module at `GITHUB_WORKFLOW_SHA`, so an older candidate checkout cannot supply a different input contract. |
| The repository run list uses the existing read permission | [GitHub workflow runs](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-repository): “Anyone with read access to the repository can use this endpoint” | Routing reads this repository without another credential. |
| Routing omits queued runs created over 24 hours ago | [GitHub Actions limits](https://docs.github.com/en/actions/reference/limits), read 2026-11-14: self-hosted job queue time is “24 hours” | This routing cutoff uses run creation time; it is not evidence that GitHub cancelled an old record. Recovery keeps its full run-history window. |
| The workflow selects a job's runner | [Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idruns-on), read 2026-11-29: “Use `jobs.<job_id>.runs-on` to define the type of machine to run the job on.” | The planner selects runner labels for the new batch. The [workflow job API](https://docs.github.com/en/rest/actions/workflow-jobs) offers reads, logs and a rerun with debugging, so the planner cannot replace a queued job's label through it. |
| Only the server planning step installs gh | [GitHub runner context](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#runner-context): “self-hosted for self-hosted runners configured by the repository owner” | Test `runner.environment` so hosted jobs keep their existing tools. |

The routing health check reads CI's queued and running workflows, bounding its queued
list to the same 24-hour run-created window. Standalone commands keep the full run-history
window; planner discovery may end short, while its cancellation reads require complete jobs. A job's wait is dated from its own
`started_at`, or its own `created_at` when no start is reported; neither available means its age is unknown.
If a server job has waited five minutes and no server job is
assigned or running, and no assigned job in those runs started or finished within five
minutes, the summary records the stall. GitHub takes the batch unless it is the first-attempt split
and the planner can use the remaining slots as described above. An unverifiable
server-health inventory makes routing continue checking the other readable runs, then choose GitHub
(owner, 2026-11-10, A1470). The watcher's 2026-11-15 15:55 clarification treats the
queued CI-workflow list's two agreeing row sets as readable; both reads could miss the
same run. Degraded reads can leave the server idle. The summary
names the uncertainty rather than presenting partial hosted counts as complete. A timed-out routing step leaves an empty result, which
every routed job treats as hosted. This does not change the human routing switch.
When the retry record and previous attempt can be read, an unassigned server job cancelled
after that wait keeps the retry hosted even after the old queue has disappeared. An unreadable
retry record or previous attempt is uncertainty: routing still checks other readable runs for stalls.
The watcher's `watch-stalls.sh` queue alarm also checks jobs still waiting in a run whose other
jobs have started.

The hosted queue watchdog reads its configured families in pages of 30, allowing ten
seconds for each complete read. It waits up to five minutes, with at most ten ordinary polls.
After ordinary polling ends, an invalid final inventory gets one complete reread, sharing the existing
200-call cap and outer deadline. Failed page reads report their poll, page, endpoint and
exit status, with the captured error or exhausted deadline. Structural failures name their reason.
Reads require complete family membership, unique job IDs and matching run, metadata attempt and head.
On the first attempt, the watchdog checks the selected shard numbers against the server labels and
accepts families selected wholly for GitHub. A later attempt may carry forward a completed hosted
family. A completed job may retain an exact routing label from an earlier attempt of the same run;
queued and running jobs require the current attempt's label.

After validating the inventory, the watchdog ends the wait early if a queued server job
without a runner has already waited at least five minutes. It measures from `started_at`,
falling back to `created_at` when the start is null or missing. A job without a usable
timestamp follows ordinary polling. Dispatching sooner can request a health check
for a job that would have found a runner during the remaining polls.
After the wait the watchdog dispatches
`server-health.yml` on `main`. A valid waiting inventory and accepted dispatch pass this
watchdog; incomplete inventories and refused dispatches fail it. The shell retains its
1,260-second outer deadline inside a 22-minute job. Timeout selection prefers
`gnutimeout`, then `gtimeout`, then `timeout`.

Hosted non-PR planning can still leave the server idle; the existing idle probe checks
server pickup when no recent server traffic is observed.

The independent Server health workflow runs on GitHub every five minutes, or by manual
dispatch, on trusted `main` only. Its `recover-planners` command can cancel and retry an
untouched, current-head PR's first attempt when its server `changes` job has waited five
minutes without assignment. It skips runs already marked for hosted recovery and a server
whose capacity snapshot under five minutes old shows one or more usable slots, all occupied,
counting `serverSlots` as the usable slots when the snapshot carries it, else `slots`.
The recovery step reads the current capacity variable with its dedicated read credential.
If the credential is absent or the read fails, it uses the workflow snapshot. The log names
the source and reports the observation's age and slot counts when available.
Missing or stale capacity permits rescue; other server progress does not hide a waiting planner.
It checks complete job inventories and the PR head again before cancellation and retry.
The planner candidate scan accepts collected workflow rows when an empty page arrives
before the advertised count after the existing single immediate reread. It logs
`Planner discovery count shortfall` with path, page, read, totals and numeric IDs
(watcher, 16 November 2026 13:31). Omitted candidates may wait. Malformed, duplicate,
excess-row and count-drift checks remain; all job lists, `recover`, `probe` and routing
retain their existing rules. Standalone `check` has the queued-list exception below. The full-server skip still applies.
The current run, open owned PR head and complete current-attempt jobs are checked before
cancellation and again before retry. A short discovery list does not establish a complete queue.

To find why a planning job remains queued, read `Planner rescue skipped: run=…
attempt=… job=…; reason.` in the health log. The scan names missing or changed PR
identity, incorrect planning labels, unknown job age, waits under five minutes,
hosted recovery markers, retries and work assigned or completed before cancellation.
A full server is reported before diagnostic reads; every old unassigned planning job
seen there gets only `server full`, including marked runs and retries. Failed diagnostic
reads on these skipped paths are reported without enabling recovery or failing the pass.
Excluded-run diagnostic reads follow the eligible rescue loop, using the same run inventory.
If a check after cancellation refuses a retry that still needs intervention, its skip line gives
the `post-cancel verification` reason alongside the original run, attempt and planner job IDs.

An absent line does not establish that a job could be recovered. Only owned PR runs in
the queued/running CI inventory and queued unassigned self-hosted `changes` jobs are
examined; fork and non-PR planning stays hosted. Unreadable inventories, an earlier
error, the step deadline or a pass that never starts can leave a job unseen or unreached.
A failure in the rescue loop also leaves later excluded-run diagnostics unreported.
On 16 November, [Server health 43858443488](https://github.com/clintongormley/waitron/actions/runs/43858443488)
reported an in-progress workflow list with `starting_total=2; reply_total=2; rows=1` and an empty
second page. A separate read-only capture of run 43863317324 saw one row/count one, then no
rows/count one, then no rows/count zero around its completion. This observes disagreement,
not GitHub's internal cause or the earlier missing row. Re-reading all nine health passes during
#3470's 47 minute 19 second unassigned wait found five full-server skips, one planner inventory
refusal, two no-stall reports and one different PR rescued. Inventory refusal does not explain
the entire wait. Fixture recovery from the short-list shape is not evidence of repaired live recovery;
that qualification remains in the [routing bundle](../backlog/ci.md#bundle-qualify-cis-server-routing-and-action-setup).

The pass attempts eligible planners in order; its five-minute step limit can end a busy pass
before every planner is reached. Later passes reconsider work that is still queued.
After cancellation, an interrupted retry is reported for intervention; later passes do not
resume cancelled runs from history alone. Age, nominal schedule and cancellation polling add
about twelve minutes; GitHub's own queue can add more. Qualify server placement with an owned guest tool/history/API check and an
owned unavailable-label PR drill; rerunning an unrelated failing job is not that proof.

The `recover-stranded` step checks first attempts of owned CI runs. A server job other than `changes` must have
waited over 30 minutes without a runner, and a server job in a later-created run must have
started after that wait began. It looks at queued and running CI runs and, when needed,
the jobs of up to ten newer owned runs among the last 100 completed runs. This limit applies
across the pass. Runs without server jobs count, so it can miss a pickup. It rereads the run
and its jobs before cancelling. An assigned
or running job stops recovery, including one on GitHub. Another job could start after the read.
For pull requests it checks before cancellation and again before retry that at least one linked
pull request is open in this repository at the same commit, with its branch here too.
After cancellation it asks GitHub to retry failed jobs for one run per pass. Check earlier
failures in the first attempt even if the retry passes. The step lists failures and assigned
jobs that timed out or were cancelled. If cancellation ends with another result or GitHub
refuses the retry, the step reports the run number for manual intervention. If the pass
stops after cancellation, check the run manually. Later passes skip completed runs.

The following `check` command reads the queue without changing runs. A server job waiting five
minutes without a runner raises `SERVER STUCK` unless a capacity observation less than five minutes
old establishes a full pool, the same run started a server job within the last five minutes, or
recent starts across the pool cover the free slots.
When a live capacity read shows room, GitHub can establish a full pool if it shows a distinct busy
runner for every reported slot and enough of those runners picked up work after the controller's
count to fill the gap. The check counts jobs that started before the scan's first second and still
appear in progress. This limits the effect of lost runners whose jobs still appear active in GitHub.
When live capacity is unavailable, the workflow uses only the snapshot's occupied count and slot
total to decide whether the pool is full.
The check reports which waiting runs had recent starts of their own and which still have work
waiting while the queue is moving.
When a capacity observation less than five minutes old shows free slots, the check reports a
moving queue if at least that many server jobs got runners and started in the five minutes before
the scan. Those jobs are counted from the queued and running CI runs the scan read, and from
those of the first 100 completed CI runs GitHub lists that were updated in the last five minutes.
GitHub lists completed runs newest-created first, so a re-run of a run created before those 100 is
not read. The check requires a readable completed run list to confirm the queue is moving. The
check counts the starts it read even when the queued workflow list is short or a job list is
unreadable. It reads completed runs only when a current observation shows free
slots and some waiting run has no recent pickup of its own. An individual run can stay out of the alarm indefinitely while recent
starts cover the free slots. Once fewer starts remain in the five-minute window than slots are
free, the next check raises the alarm for waiting runs without a recent pickup of their own.
When `check` finds a waiting job old enough to raise the alarm, it reads the current capacity
variable with the same dedicated read credential as planner recovery. It falls back to the
workflow snapshot if that read is unavailable. On an alarm, the job log and step summary include the
controller's occupied and promised counts and the UTC time it read them, when the chosen observation carries
`serverOccupied`, `serverPromised` and `serverOccupancyObservedAt` (Unix milliseconds). With an older
publisher, the alert says the breakdown is unavailable. The observed total and age still appear
in the capacity line. During a GitHub API quota hold the controller offers zero slots to new
work. When the snapshot carries `serverSlots`, the controller's usable slots, the check and
planner rescue judge the pool by it. A snapshot with zero slots and no `serverSlots` cannot establish that the pool is
full. The machine-local stall watcher reports failed health workflows for intervention.
`check` accepts a short queued workflow list after its existing reread and
logs `Queued workflow discovery count shortfall` with counts and IDs. Running lists and job
lists stay strict. A partial no-stall answer stays green, says that unread runs may hold
waiting work and makes no whole-queue health claim; omitted queued runs may contain assigned
work. The other short inventories are reported without changing work. The general `recover` helper remains manual. [Nightly mutation](#mutation-testing-runs-nightly-at-0023-utc) has its own recovery step.

The health reader requests job inventories in pages of 30 and run inventories in pages of 100.
Each GET attempt has a 15-second limit. A GET is treated as a temporary GitHub fault when it fails
with HTTP 5xx, reaches that limit, or `gh` itself reports `unexpected end of JSON input` without
naming an HTTP 4xx status. Standalone health commands retry such a workflow or job inventory page
up to twice, one second apart, so a page that keeps timing out takes about 47 seconds before it is
given up. If the inventory is still unreadable, the log and step summary report
`GitHub unreadable` with the page and the cause: the HTTP status (for example `HTTP 502`),
`timed out` or `unexpected end of JSON input`. The queue check
and planner recovery treat an unreadable job list as unknown and continue with readable runs.
The queue check names unreadable runs in its alarm and checks for recent pickups in readable runs.
An unreadable workflow list ends the scan, and the idle probe requires readable inventory.
A read failure during post-cancellation verification still reports that a person must intervene.
Routing and other GETs retry once on those same failures, so a read that keeps timing out takes
about 31 seconds.
Writes and every other failure are never retried, including HTTP 4xx and an answer that `gh`
returned successfully but this script cannot read as JSON, and the final error remains visible.
The router's explicit blind decisions and a failed routing-module fetch log
`CI_ROUTE_BLIND run=ID attempt=N` once. Use those lines to count reported blind choices after deployment. The workflow-module
fetch also retries once after one second. A routing step that crashes or reaches its existing
two-minute limit before reporting leaves an empty route and uses hosted runners without a
BLIND line; those counts exclude these choices. Read failed routing-step logs separately.
On 9 November, the attempt-job endpoints for runs `42580703144` (84 jobs) and `42584158356`
(87 jobs) returned HTTP 502 with 100-record pages and returned 30 records with 30-record pages.
The reader keeps its complete-count, unique-ID and run/attempt/head checks across those pages.
Routing stops before the hosted-capacity scan if its health scan was already uncertain.
The completed-history filter assumes GitHub updates a completed run no earlier than its
last job finishes. A 2026-11-08 read of 15 completed CI runs and all 855 of their jobs found
no job completion later than its run's `updated_at`. This observation is not an API
guarantee; the owner accepted that limit to avoid up to 100 old job-inventory reads per pass.
GitHub scheduling and hosted runner availability can delay the health check; five minutes
is the observed queue threshold, not a guaranteed alarm delivery time.

Every fifteen minutes, Server health also checks for idle server capacity when the human
switch is `server`. It suppresses its probe while server work is queued or assigned, or
when current active runs or the latest 100 completed runs contain assigned server work completed
within five minutes. This lets a short idle probe run again at the next fifteen-minute
check. An unassigned cancellation or a hosted retry is not server traffic. Otherwise it dispatches CI with `server_probe=true`: only a tiny
Node job and the final aggregate run. Its first attempt requests a server; later attempts
use GitHub. A stuck first attempt raises the health alarm for intervention.
A successful hosted retry proves recovery only; it does not establish server health.
You can dispatch this explicit probe while the human switch is hosted. The controller
must recognise `server-probe-1` before the first attempt can be picked up.

Automatic controller pickup can move an untouched first-attempt PR run from a full pool
to GitHub. Refused sources and failed automatic workers do not move their runs. Qualify
published behavior with actual run, attempt, source and runner identities; local tests
do not establish scheduling, queue-time improvement or workflow-token permission.

On 13 November, the installed controller at Cloud `ff3b0fce1055cdfe8eb5cf50b10a7752d0ce6e3e`
moved [owned drill run 43390920001](https://github.com/clintongormley/waitron/actions/runs/43390920001)
on unchanged head `f855208c36b9b79828a899d1f09c14f3cd264544`. Its log records the marker/cancel
at 08:10:22 UTC and the hosted rerun at 08:12:00 UTC. The first target was cancelled without
a runner; all three no-op fixture jobs passed on GitHub in attempt 2. Ordinary work supplied
the full pool: the prepared filler was never dispatched, pushes continued, and the driver
wrote no movement marker or cancellation/rerun request. Recovery logged one POST 409 before
a later pass reran it. This qualifies one untouched-run forward move. Stuck cancellation,
reverse movement, free-room recovery, product checks and speed gains remain outside this drill.

The watch-list evaluator withholds the four job-status functions from step environment
expressions. Its “evaluates watch-list environment expressions without job-status functions”
case guards that boundary; it does not validate every GitHub expression rule. A1429's original
watch list passed the older local model but failed actionlint 1.7.12. The unchanged base and
corrected workflow both passed that validator.


Use the checked runs below before repeating a qualification drill. The 15 November audit
reused the existing tool, planner-rescue and overflow records without dispatching work.
All listed job logs report runner `2.338.2`. Source heads and workflow commits are distinct:
for PRs, the latter is reconstructed from the run API's referenced image workflow and the
local call in `ci.yml`, rather than substituting the checked-out PR head.

| Evidence | Run / attempt and source head | Workflow commit; job / runner | What it establishes |
| --- | --- | --- | --- |
| Guest tools, full history and authenticated API | [43183718354/1](https://github.com/clintongormley/waitron/actions/runs/43183718354), `51217fde718fcc93baf1eedf17e0624efbb37d80` | Same commit; `131065668299` / `8987` | gh 2.46.0, Node 26.13.0, pnpm 9.15.0, timeout, merge-base and API checks passed. |
| PR planner pickup | [43190152811/1](https://github.com/clintongormley/waitron/actions/runs/43190152811), `08481a352ead01ae6060d50c178082f909fff29b` | `453dd7b7542246f7ff552fb55906550863385481`; `131087112395` / `9030` | Server planner and all five selected jobs passed; no package-wide coverage or speed claim. |
| Scheduled unavailable-label rescue | [43185958559/1](https://github.com/clintongormley/waitron/actions/runs/43185958559), `7b1fd5394317f74a2e5ab9cdea6b3615bb3e7cf0` | Same commit; hosted health | Rescued [43184702181](https://github.com/clintongormley/waitron/actions/runs/43184702181): unassigned first-attempt planner `131068875477` cancelled; attempt 2 planner `131073681469` passed on hosted runner `1000323354`, unchanged head `c86d47f74e81d34930cceb01ed2c33a0b33f5113`. Its later aggregate did not pass. |
| Natural unreadable-inventory fallback | [43715014403/1](https://github.com/clintongormley/waitron/actions/runs/43715014403), `0c10fb8cd2e6c2926c971418f7fe9c0e379f03d7` | Same commit; `132814545360` / `1000346848` | Empty page after 2 of 3 entries logged a blind hosted choice; aggregate `132815831908` passed. Predates the agreeing-row exception. |
| Fresh capacity, hosted choice | [43740649924/1](https://github.com/clintongormley/waitron/actions/runs/43740649924), `90668e930077704686aa83944a1e828e0926385a` | `96fc128aa6277932d52b3ee0c24aabcb6d69205d`; `132892837492` / `21409` | Server 1+0/12 versus hosted 0+0/20 chose hosted, age 56011 ms; all 46 selected jobs passed. |
| Fresh capacity, server choice | [43742448917/1](https://github.com/clintongormley/waitron/actions/runs/43742448917), `ce594453da69dec8bd272db17aea7365a49ad611` | `b36d5ec7e2cd21f8968e4debe179193cb451b01d`; `132898361561` / `21452` | Server 1+0/12 versus hosted 4+0/20 chose server, age 59316 ms. Till shard 2 (`132898828059`, runner `21487`) passed 2519 tests; the run was cancelled. |
| Natural server choice and completed PR | [43762363482/1](https://github.com/clintongormley/waitron/actions/runs/43762363482), `dae0624175bb2b25b029f5011fcd7c2b8a62cb7c` | `409ba29a3530164811315c2090a41c4ad05bab86`; planner `132959766471` / `22063` | At 21:13:37 UTC, fresh server 1+0/12 versus hosted 2+0/20 selected server. All 13 selected server jobs and the hosted aggregate passed. |
| Natural idle server choice | [43763090634/1](https://github.com/clintongormley/waitron/actions/runs/43763090634), `a06769381334fd3f9609c6012269f0bebbdf5e87` | Same commit; planner `132962043266` / `1000350116` | At 21:20:33 UTC, fresh server 0+0/12 selected server without hosted counts, age 19172 ms. Four server jobs and the aggregate passed. |
| Natural busy server, hosted choice | [43762851651/1](https://github.com/clintongormley/waitron/actions/runs/43762851651), `6e38f045569187a9e3028865e8714669fc6ff007` | `95fbb76b1e0762c5e09191e612372ccaaf5b87f8`; planner `132961296135` / `22076` | At 21:18:32 UTC, fresh server 7+0/12 versus hosted 1+0/20 selected hosted, age 129872 ms. The server planner and 77 hosted jobs passed. |
| Natural agreeing-row inventory exception | [43948927220/1](https://github.com/clintongormley/waitron/actions/runs/43948927220), `16f327ed8a3c80b800e454665c47e166627a7eac` | `d7aff3a1b35bacf68a0dcf82f6030b945d56e777`; planner `133585902765` / `25670` | On 16 November at 20:22:33 UTC, empty agreeing queued-run rows with starting counts 1,1 were accepted; the subsequent hosted choice and all 38 selected jobs, including aggregate `133590760703`, passed. |
| Scheduled idle pickup | [44159930128/1](https://github.com/clintongormley/waitron/actions/runs/44159930128) and [44160033077/1](https://github.com/clintongormley/waitron/actions/runs/44160033077), `b042abc1899e7c763f7404b9bb147290ecfc6df9` | Same commit for both workflows and the health module. Health `134310681452` / `1000362367`, probe `134311058616` / `27722`, aggregate `134312119693` / `1000362371` | On 17 November at 19:34:31 UTC, scheduled health logged that it dispatched a probe after observing no recent server traffic. The probe ran on the disposable server on its first attempt. Both selected jobs, the probe and the hosted aggregate, passed. |
| Short repository running list | [44179139053/1](https://github.com/clintongormley/waitron/actions/runs/44179139053), `c99c16f6a9c20ce963e6059f22c483b246a9553f` | `dfb7f1ea74c872ab9bfe8392bbe8be28b8ad836a`, planner `134378447960` / `27854`, aggregate `134385184335` / `1000362876` | At 21:23:42 UTC on 17 November, the repository-wide `in_progress` list ended after three of six advertised rows on its second read. The fresh capacity read succeeded and the strict inventory check selected the documented hosted fallback. The server planner and all 41 selected hosted jobs passed. |
| Fresh capacity before a hosted queue formed | [44190102408/1](https://github.com/clintongormley/waitron/actions/runs/44190102408), `bbf0e321c1b39efff5416d2c6376a3d54703c6e2` | `9c7b7682cfc7c017bda8122c1b332388adc3a9db`, planner `134416897891` / `27958`, aggregate `134425140009` / `1000363086` | At 22:28:36 UTC on 17 November, server 2+0/13 versus hosted 0+0/20 selected GitHub. The server planner and all 45 selected hosted jobs passed. |
| Concurrent hosted choice | [44190187920/1](https://github.com/clintongormley/waitron/actions/runs/44190187920), `3268891727d08838ad0574199f271e2bbc564717` | `f428964d2eb07b054122398de5ed5ddc65808fb9`, planner `134417201882` / `27957`, aggregate `134422947121` / `1000363049` | The same counts at 22:28:36 UTC selected GitHub. The server planner and all 37 selected hosted jobs passed. |
| Fresh capacity after those hosted jobs entered the queue | [44190991851/1](https://github.com/clintongormley/waitron/actions/runs/44190991851), `16edf5ea94d3cf016158673b5fdc5848b24d7d7e` | `ca786d1af4771a975dfaabcb74fe30b72480b19a`, planner `134420020222` / `27959`, aggregate `134429100925` / `1000363117` | At 22:33:28 UTC, server 1+0/12 versus hosted 20+35/20 selected the server. The planner, 42 downstream disposable jobs and the hosted watchdog and aggregate passed. |
| Fresh capacity before a later idle alarm | [44195162897/1](https://github.com/clintongormley/waitron/actions/runs/44195162897), `65fd278381e837901d323fd8856075a861cf7d8c` | `90e77acb28eea03682a4084474dd05fa249d5470`, planner `134434569359` / `28010`, aggregate `134440102545` / `1000363213` | At 23:00:20 UTC, server 2+0/12 versus hosted 0+0/20 selected GitHub. The server snapshot was 52,552 ms old. The server planner and all 57 selected hosted jobs passed. |

API runner names for the disposable jobs above are `dt-1314919489-RUN-1-JOB`;
labels are `self-hosted` plus the job-family label, not that runner name. The health
revision's checked-out recovery module matches the tool and planner revisions byte for byte. The earlier
43740649924 and 43742448917 routing revisions have identical workflow and module bytes; neither choosing log
exercises stale-count acceptance. The contributor-approval API returned
`all_external_contributors` on 15 November. These receipts do not establish VM isolation.

When a later status check shows an idle server, read the choosing job's route and reason.
Run 44179139053 had already selected the hosted fallback before the 21:27:46 UTC idle
snapshot. The two 22:28 choices preceded the creation of their hosted jobs. By the 22:33
choice, those two batches accounted for the 20 running and 35 waiting hosted jobs in the
router's log, using job creation, start and end times. Run 44195162897's first hosted job
started at 23:00:30 UTC, before the 23:05 idle alarm. The choosing job logs how old the server
snapshot is when it reads it. The later alarm checks whether hosted jobs are waiting while
the server is idle. The eight runs created from 21:06 through 21:25 UTC on
15 November had 22 successful server assignments across four CI runs; three of the eight
were hosted Server health runs. The routing logs above distinguish an idle-server choice
from a busy-server choice. To inspect assignments, read
`gh api --paginate "repos/clintongormley/waitron/actions/runs/RUN_ID/jobs?per_page=100"`
and check each job's `labels`, `runner_id` and `runner_name`; the watcher's
`gh run view --json jobs` inspection omitted those assignment details.

Browser workload and failure diagnostics were qualified across two natural runs on
disposable runners. Both used runner `2.338.2` and Playwright `1.65.0`. The venue-service
job definitions were byte-identical. The runs tested different product heads. Whether
they used the same disposable guest image build remains unverified.

- PR #3720 passed all 24 server shards, six dashboard shards, seven till shards, four
  venue-service shards and the hosted aggregate (job `134515230935`, runner `1000363776`).
  The browser logs show the Playwright cache restore, Chromium installation and the
  deadline wrapper. The venue-service logs show the process sampler starting with
  `TMPDIR=/dev/shm`. Source `463135199de67104307957e2092042d1090a77f9`, workflow
  `aec7cb1890a02a018db42358cd98282a67c41e0e`. [Passing attempt and browser jobs](https://github.com/clintongormley/waitron/actions/runs/44216844211/attempts/1)
- Two failed venue-service shards uploaded process and `/dev/shm` samples and 80 lines
  of kernel output each. Shards 1 and 4 ran as jobs `133124850544` and `133124850417`
  on runners `23676` and `23673`. The workflow captures and uploads these diagnostics
  on failure or cancellation. Source `3590f601a1f973031cba323bf5bd2d66ec0bbb47`,
  workflow `c372682257905b58c74e16e97e7d87a7041743c4`. [Failure attempt and artifacts](https://github.com/clintongormley/waitron/actions/runs/43814730492/attempts/1)

An earlier stream job passed all 13 files after setting loopback MTU to 1500 and
`TMPDIR=/dev/shm`. [Stream job 128812851413](https://github.com/clintongormley/waitron/actions/runs/42506794616/job/128812851413)

On 18 November, a full run dispatched on main selected the server route. All 24 server
shards and all seven coverage merges passed on disposable runners. The server merge
enforced its coverage thresholds on runner `29092` (version `2.338.2`). The final CI
check passed on GitHub runner `1000364914`, and image smoke passed on GitHub runner
`1000364858`. The source and workflow commit was
`34be41f995bc67b6d963e47d56d48391970af6ee`.
[Full run 44254371098/1](https://github.com/clintongormley/waitron/actions/runs/44254371098/attempts/1),
[server coverage merge](https://github.com/clintongormley/waitron/actions/runs/44254371098/job/134641626520),
[final CI check](https://github.com/clintongormley/waitron/actions/runs/44254371098/job/134642443589),
[image smoke](https://github.com/clintongormley/waitron/actions/runs/44254371098/job/134632612875).

**18 November, CI-only split.** A dispatch of the ordinary full CI workflow on #3755's head
`8dfcc941398364e1abcf5552104f3134e175e708` passed all 87 selected jobs. The attempt names that
workflow commit, and the planner loads its routing module from the same commit. Planner job `134716256770` on GitHub runner
`1000365222` logged 12 server slots, five running and none waiting, from an observation 30,988 ms
old. Its seven selections matched the actual disposable job labels. In order, typecheck, root
guards, lint and server shards 1–4 ran on runners `29249`, `29248`, `29246`, `29252`, `29251`,
`29250` and `29247`. The other 80 jobs used GitHub, including all seven coverage merges, the
mutation aggregate and the final check. The installed controller's `control.mjs` and
`ci-canary.mjs` matched Cloud commit `bd4b2ee130b1e2a75cd3e9711cfa2b8c743fc25d`. This run
qualifies first-attempt placement and the hosted merges. Rerun placement, simultaneous planners
and all-day queue times were outside this run.
[Full run 44279533864/1](https://github.com/clintongormley/waitron/actions/runs/44279533864/attempts/1),
[planner](https://github.com/clintongormley/waitron/actions/runs/44279533864/job/134716256770),
[server coverage merge](https://github.com/clintongormley/waitron/actions/runs/44279533864/job/134722858283),
[final CI check](https://github.com/clintongormley/waitron/actions/runs/44279533864/job/134723669741).

Successful nightly
[43545365252](https://github.com/clintongormley/waitron/actions/runs/43545365252) ran its seven
coverage merges and aggregate on GitHub. Three executed idle checks in six scheduled health
runs `43743762173` through `43747449175` reported recent server traffic and dispatched no
probe. The scheduled dispatch on 17 November closes the idle-pickup requirement.
The [remaining qualification runs](../backlog/ci.md#bundle-qualify-cis-server-routing-and-action-setup)
name what is still needed; no queue-time improvement is claimed.

**16 November, post-#3514 observation.** Attempt-specific job records and logs for
14 completed CI attempts and six health passes, created from 12:55 through 13:38 UTC,
did not show planner shortfall rescue, routing's agreeing-row exception, scheduled idle
dispatch or a controller-attributed per-job move. That sample left all four proofs open. The two
executed idle checks reported server traffic. A strict standalone check in
[43872977759/1](https://github.com/clintongormley/waitron/actions/runs/43872977759)
still refused an in-progress list with count one and no rows.
[43877649460/1](https://github.com/clintongormley/waitron/actions/runs/43877649460),
source/workflow `ad3fd6f1a0c492d27f6a68197fcf0c340e7069c7`, logged a blind hosted choice
for a different short repository list; its selected checks and aggregate passed.
These are observations of the repaired module, not new capacity or speed qualification.
Raw attempt records, source identities and logs are retained in Lane I's
`receipts/ci-routing-post-3514-20261116/`. Use creation-to-start intervals only as a proxy;
the retry's retained jobs include inconsistent timestamps, so no wait is inferred for them.

**17 November, natural stale-count reconciliation.** The last row above closes only
routing's agreeing-row inventory proof from the earlier observation. The planner logged empty
run IDs, `rows=0`, `counts=1,1` and cutoff `2026-11-15T20:22:32.234Z`, then selected hosted
from fresh capacity at 20:22:43 UTC: server 1+0/12 versus hosted 0+0/20, snapshot age 68865 ms.
Its runner was `dt-1314919489-43948927220-1-133585902765`, version `2.338.2`;
the remaining selected jobs ran on GitHub. Attempt-specific jobs and the planner log,
rechecked against the exact workflow/module source, are retained in Lane I's
`receipts/ci-stale-count-20261117/` and `receipts/ci-idle-20261116-2123/`.
The workflow identity comes from the referenced local reusable workflow; `ci.yml` fetches the
routing module at `GITHUB_WORKFLOW_SHA`. That reconciliation left planner shortfall recovery and
the other requirements open. See the [current qualification gaps](../backlog/ci.md#bundle-qualify-cis-server-routing-and-action-setup).

The public repository still exposes the runner VM, host and reachable network to code that
obtains admission. Labels are routing information, not isolation. Lane I owns disposable VMs
and keeps durable credentials on its Mac controller. Follow the linked hardening guidance
before enabling a slot.

| Source, checked 7 November 2026 | Source's words | Application |
| --- | --- | --- |
| [GitHub contexts](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts) | “If you attempt to dereference a nonexistent property, it will evaluate to an empty string.” | The unset selection uses the gate's empty-string arm. |
| [Context availability](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability), checked 8 November 2026 | `jobs.<job_id>.steps.env`: “hashFiles”; `jobs.<job_id>.if`: “always, cancelled, success, failure” | Keep status functions in job conditions; use ordinary booleans in the watch-list environment. |
| [GitHub runner hardening](https://docs.github.com/en/enterprise-cloud@latest/actions/reference/security/secure-use#hardening-for-self-hosted-runners) | “can be persistently compromised by untrusted code in a workflow” | Disposable VMs and contributor approval reduce exposure without establishing isolation. |
| [Self-hosted routing](https://docs.github.com/en/actions/reference/runners/self-hosted-runners#routing-precedence-for-self-hosted-runners) | “the job will remain queued until a runner comes online” | Execution limits alone do not stop an unavailable-label queue; the watchdog needs hosted availability. |
| [REST rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) | “1,000 requests per hour per repository” | The watchdog uses bounded polling and a 200-call cap; this is not a reservation of the repository's shared allowance. |
| [Cancellation API](https://docs.github.com/en/rest/actions/workflow-runs#cancel-a-workflow-run) | “Cancels a workflow run using its id.” | The request names the whole run rather than individual queued jobs. |

## The optional whole-workspace check

Run focused behavior tests during implementation. Use this broader local command when investigating
a failure or shared behavior, not as an automatic requirement for finishing a branch:

```bash
pnpm lint && pnpm typecheck && pnpm format:check && pnpm test
```

That is the shallow, whole-workspace check. Root `test` / `test:coverage` cap package concurrency
at two and enforce a 20-minute process deadline
(`scripts/run-with-deadline.mjs`). CI test jobs and shard legs have a 10-minute job limit, and merge jobs 5; each light bin also
caps package concurrency at two. Direct package commands retain their Vitest timers.

## The pre-push hook

The pre-push hook (`.husky/pre-push`) checks sign-offs, runs
`pnpm install --frozen-lockfile`, formatting, lint and English on changed files, then
`typecheck` over changed packages and their dependents. `scripts/changed-packages.mjs` resolves
the scope for both the hook and CI. Before anything else the hook refreshes `origin/main` from
`origin`, giving up after 20 seconds plus the deadline runner's 5-second grace
(`WAITRON_PRE_PUSH_FETCH_SECONDS` sets the 20, so a test can shorten it). When that works, the sign-off check leaves out commits already on `origin/main`. When
it fails (no remote, no network, no `main` there, or the limit), the hook says so and does not leave
main's commits out of the sign-off range. A new branch's range still starts at its merge base with the local
`origin/main`, so for a new branch a failed refresh leaves open the hole the next section describes. For a ref the remote already has, [After a rebase](#after-a-rebase-onto-a-freshly-fetched-main-the-hook-checks-only-the-branchs-own-changes) says which files are checked. Tests and coverage, including root guards, run in CI. CI also runs mutation testing and `bundle-smoke`.

After formatting, the hook runs `scripts/claude-md-pointers.test.ts` once if the changed
paths include the root `CLAUDE.md`, a Markdown file directly in `.claude/rules/` or any file
directly in `docs/developers/`. This includes documentation-only pushes. The directory
match lets the check add topics without a second list in the hook.

The check reads your working tree. An untracked file can hide a missing target, and pushing
a different commit can check the wrong content. Changes outside those paths alone, even
deleting a link target, and unknown push ranges skip this step.

For package, machinery and documentation scopes, formatting and lint receive only changed files
that still exist as regular files, excluding symlinks. Each tool keeps a content cache under
`node_modules/.cache/waitron-pre-push/`; its own ignores and file support still apply. Empty
file lists skip the tool. Global or unknown scopes retain uncached whole-repository
`pnpm format:check` and `pnpm lint`. The existing scope classifier decides this fallback.

The English check uses the same per-file rules as CI. It reads changed regular files in
`apps/` and `packages/` outside translation homes, including when a known range has global scope.
If the hook cannot determine the range, it tells you that CI will check English. CI checks the
tracked text under those directories and verifies both exception lists.

**Run `prettier --check` after `prettier --write`.** With Prettier 3.9.10 and 3.10.1, one `--write`
sometimes left a long call chain (most often a `vi.fn().mockResolvedValue(…)` chain) in a shape the
hook's check then refused; a second `--write` settled it. Lanes hit this repeatedly from 11 to 21
November 2026, each time paying for a whole hook run to find out.

### Root workers start from available headroom

Several root suites can exhaust processor time while the machine still has plenty of memory.
Locally, the root configuration now reads the host at startup through
`scripts/root-test-budget.mjs`. Its worker limit is the smaller of one quarter of estimated unused
processor capacity and one worker per GiB from Node's `freemem()`, rounded down, with one worker
as the minimum. The processor estimate is `availableParallelism() - loadavg()[0]`, using the
operating system's one-minute load average. An 18-processor host at load 10 with 16 GiB free gets
two workers; the same host at load zero gets four. With 2.5 GiB free on an otherwise idle
64-processor host, the limit is two.

The clean paired reproduction used 34 Vitest workers. Snapshots captured 72 runnable processes
and a peak sum of resident sizes of 10,218 MiB, at different times. The quarter-capacity allowance is a conservative scheduling choice: workers share the
remaining capacity with their children and newly starting work. It is an estimate, not a
reservation; other processes can consume the same headroom later.
Node's `freemem()` is also more conservative than macOS's `memory_pressure` reading when the
latter counts reclaimable memory. The review measured 12.35 GiB from Node while
`memory_pressure` reported 66% free on this 64 GiB Mac.

Use the normal `pnpm vitest run --coverage`; the root configuration supplies the local limit.
With the `CI` flag set, it leaves Vitest's existing worker default in place. Package configurations
are unchanged, and an explicit Vitest worker option or `VITEST_MAX_WORKERS` still overrides the
root configuration. Existing timeouts and coverage thresholds remain unchanged.

A994 measurements on 2026-10-22, Node v26.11.1 and Vitest 4.1.11, from separate installed
worktrees with separate coverage directories:

| Concurrent root coverage commands | Workers per command | Result |
| --- | ---: | --- |
| Two, unchanged configuration, no tracing preload | 17 | 17 failed cases each, including bundle-parent and source-scan deadlines; 353.57/353.81 s |
| Two, explicit worker control | 4 | All 7,956 cases and coverage thresholds passed in each; 167.82/168.16 s |
| Three normal commands, final implementation | 1 | All 7,967 cases and coverage thresholds passed in each; 368.37/373.65/372.39 s |

Explicit worker-override probes also timed out. One forced four workers per root while its
start snapshot already showed load 55.37 on 18 processors, which would select one worker under
the normal configuration. Those probes bypassed the estimator and do not verify its normal
behaviour or establish what an idle host can handle.

The unchanged colour-guard files took 228.55/225.49 seconds in the first row. An isolated scan
spent 1.74 seconds in tests without coverage and 5.74 seconds with coverage. The isolated coverage
command failed the global bar because other root scripts were unexercised; it is a timing probe,
not a passing coverage gate. The clean paired reproduction excludes an earlier tracing preload,
which itself broke the `comments-only` fixture with a deliberately invalid package file.
Commands, JSON reports, CPU profiles and process snapshots are retained in lane G's
`receipts/a994-20261022-022554/`.

A concurrent control also exposed a separate fixture problem: the installer's 700 ms timeout
diagnostic could expire during self refresh, before its intended hanging Docker call. The fixture
now passes the existing `WAITRON_SH_REFRESHED=1` flag, as the suite's already-refreshed case does.
A cold focused run failed the original `/docker/` assertion with only `mktemp` and `cp` recorded;
with that flag it passed all existing assertions. Its 700 ms deadline is unchanged. Self-refresh
checks remain in their own cases. The timeout-budget scanner generates an additional case for
the new budget test file, which accounts for one extra case beyond the new file's ten cases.

The plain-bundle fixtures used to invoke the CLI from the repository's `scripts/` directory.
That CLI derives its source root from its own location, so changing its working directory to a
small fixture still built the complete backup-qualification model on every call. Child tracing
identified that 60-second child inside a 20-second parent. The plain fixtures now copy the same
four CLI modules that the release-stamp fixture copies into its own Git-less folder. Their sharp,
CommonJS and licence assertions remain, and the loaded first fixture now also asserts null build
identity. That new assertion failed with the original repository CLI and passed with the isolated
CLI. The dedicated real-source tests in `scripts/backup-verification-runtime.test.mjs` still run the
repository CLI and assert its runtime and hour-release identity; those checks are unchanged.

The helper returns the copied CLI's canonical path. On this Mac, passing the temporary path
through its `/var/folders` spelling returned success without producing a bundle, because the CLI's
entry predicate compares the argument URL with the module's resolved URL. Using the matching
`/private/var/folders` spelling executed it. A994 canonicalizes its test path and leaves the
production predicate unchanged. (2026-11-11, A1489: the predicate now resolves both paths through
`scripts/is-main-script.mjs`, and these fixtures copy that helper too.)

### Mac root-guard concurrency check, 16 November 2026

The A751 follow-up named three files that had missed their time limits before A994 added the
worker estimator. The deciding follow-up used macOS 26.6.2, Node 26.13.0 and Vitest 4.1.12,
with the source at `aa26211117` plus the documentation-only measurement plan. Three separate
installed trees ran concurrently: two `pnpm exec vitest run` commands and one with `--coverage`.
JSON and file-progress reporters retained results, and an outside process sampled owned process
trees every two seconds. Each command used the existing 45-minute diagnostic wrapper.

All three resolved to three workers, with `CI` and `VITEST_MAX_WORKERS` unset. The startup
one-minute load was 4.88 on 18 processors, the five-minute load was 6.72, and `memory_pressure`
reported 62% free. The eight proposed busy loops were scaled to zero: after the larger of those
two load estimates, nine root workers and two processors of spare headroom, less than one whole
processor remained. No worker override or additional busy loop was used. Sampled one-minute
host load ranged from 4.88 to 19.29; this was not a repeat of the historical load near 60.

Each complete run passed 205 files and 22,165 tests, with one Linux-only boot-identity test
skipped (`scripts/box/network-change.test.mjs`). The two plain runs took 296.56 and 296.71 seconds;
the coverage run took 329.14 seconds. Root coverage passed its configured thresholds:
statements 98.10%, lines 98.63%, functions 98.83%, branches 96.69%.

The JSON results give these spans from the first case's start to the last case's end:

| File | Cases passed per run | Plain A (s) | Plain B (s) | Coverage (s) | Slowest case across the three (s) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `guarded-teardowns.test.ts` | 23 | 0.845 | 0.765 | 3.954 | 3.925 |
| `mutation-shard.test.mjs` | 62 | 6.076 | 6.084 | 5.698 | 3.125 |
| `pre-push.test.mjs` | 28 | 48.811 | 48.751 | 48.469 | 6.843 |

The slowest cases were the teardown tree scan, the UI CLI shard inventory and the pre-push
fetch-deadline fallback, respectively. Their case limits remained 30, 30 and 25 seconds; the hook's
own 15-second limit also stayed unchanged. No assertion, test, production script or limit changed.
These are passing observations at the stated load, not a reproduced failure or a measured repair.

The watcher cleared this Mac-only method on 16 November at 17:02, including deletion of each
passing file's backlog work. All three passed, so that investigation is closed under that clearance;
this does not establish a worst case or a guarantee at higher load. The plan is
[Root guards under load](https://github.com/clintongormley/waitron/blob/28f9998ef84db3fb671b1e59a7a5916b0d317da4/docs/superpowers/plans/2026-11-16-root-guards-under-load.md).
Commands, resolved configuration, logs, JSON results, coverage summary and process snapshots
are retained in Lane I's `receipts/root-guards-under-load-20261116/`.

### Why the sign-off check leaves out main's commits, and why only a refreshed main

An existing remote ref makes the hook use its remote tip as the sign-off range's base. After a rebase onto
newer main, that range holds main's commits as well as the branch's, and some of main's commits
carry no sign-off (A376's squash `6797bc03a` among them), so before A392 (#1421) such a push was refused for a commit that was not its own.
Measured 2026-10-08 for A231p part 1, candidate
`dccc28a1575993028aba265d5932eeb7e3f6a116`: `scripts/check-signoff.sh` passed the 34 commits
from main `dd8510d005843474daedcd61b95625b7ad4cf7dd` to that candidate. It failed the 67-commit
push range from old remote tip `8adba929fde4faa3256412bf2d7d0c5269aab419`, naming only
main's A376 squash `6797bc03a8c5770718a6fdc1efca7fdd397c6092`. `git show -s --format=%B`
for that squash contained no `Signed-off-by` trailer. The normal push stopped before installation,
formatting, lint, root coverage or types.

The hook used to trust the checkout's own `origin/main`. In #1421's review, an unsigned commit put
by hand on a local `origin/main` that the remote lacked passed the hook. A successful refresh (A411)
closes that; a failed one does not for a new branch. `scripts/pre-push.test.mjs` holds the
already-pushed case.

The sign-off step of `ci.yml`'s `changes` job checks every pull request's commits, and every push
to `main` too, from the push's previous tip to its new one. Scheduled runs, manual runs and release
tags skip it: they name no range. That run is the one that sees a direct push to
`main` (documentation goes that way) made with the hook skipped, and the squash commit GitHub
writes when a pull request merges, which no hook ever sees: `6797bc03a` reached `main` unsigned
that way. A push that creates `main` (its previous tip is all zeros), and one whose previous tip
the checkout does not have, name no range the job can list, and each fails rather than passing
unchecked; `scripts/check-signoff.test.mjs` runs the step against both. The LICENSE step's hash
and both steps' place after `gates` are held by “the licence and sign-off checks” in
`scripts/ci-workflow.test.mjs`, weaker than its name: it reads text and runs neither step.
Because they come last, `changes` can fail with every scope output set, so the two jobs that would
otherwise act on that scope after a failure check `needs.changes.result` as well: the queue watchdog
then watches only `lint` and `root-guards`, and `mutation-shared-aggregate` does not run. Two cases in the same file hold this,
weaker than the rule: they evaluate each job's condition against a hand-written model of GitHub's
implicit `success()`, not a real run.

### Built applications in `bundle-smoke`

A source test cannot catch a shipped bundle that builds but fails when opened.
The code-gated `bundle-smoke` job builds the credentials command from identity,
server, print-agent and provisioning with their existing Node build scripts, plus dashboard, setup, till and
customer menu with their Vite build scripts. This includes code pull requests that change
no image input.

The job opens the built setup page in headless Chromium and presses Continue to
setup. It expects the setup choices to appear and refuses browser exceptions or
HTTP error responses observed before that transition completes. The three setup reads use fixed browser-intercepted answers;
this checks the built page and its event handlers, not the server's setup routes.
The server's customer-menu smoke step opens the Vite output through the customer-menu
handler at a language-specific address with an embedded published menu. It waits for the menu and a dish to appear while
a photo request is held, then releases the photo and checks that it decodes. It
allows only requests for the document, the built assets and the fixture photo.
The dashboard and till builds have no browser step in this job.

PR jobs check out the PR head, which can predate a workflow change on main. If
that head has no `apps/setup/test/bundle-smoke.mjs`, the browser step prints a
notice and skips that check; the application builds and other smoke checks
still run. When the script exists, its failure fails the job. The root guard
executes the workflow's shell against absent, passing and failing scripts using
real pnpm and Node in a temporary workspace. It also requires the script in the
current source tree, so deleting it from a branch with that guard fails there.

You can run the page check after building setup:

```bash
pnpm --filter @waitron/setup build
pnpm --filter @waitron/setup exec node test/bundle-smoke.mjs
```

A successful check prints `Built setup bundle rendered and advanced to the setup choices.`
Chromium must be installed for the setup package's Playwright version.

A machinery-only push (`scripts/`, `.husky/`, `.github/`) is `scope=root` and stops after lint — unless it changes a file `ROOT_SCOPE_CONSUMERS` (`scripts/changed-scope.mjs`)
names, or a file `GLOBAL_ROOT_FILES` there names (the test-progress reporter every CI test command
loads). A `ROOT_SCOPE_CONSUMERS` file selects the members listed against it (those that read it, or
whose CI test job runs it): the hook typechecks them with their dependents, and CI tests them
without. A `GLOBAL_ROOT_FILES` file typechecks the whole workspace here and runs every package in CI. A documentation-only push stops after formatting and any applicable pointer check.
Deleting only refs runs no checks. Unknown ranges keep workspace formatting, lint and typechecking.

The hook no longer runs `pnpm reap`, and what is left to run it by hand FOR has narrowed to one of
its two halves. `pnpm reap` (`scripts/reap-testcontainers.mjs`) removes stale containers and, as a
separate pass, kills orphaned vitest workers and parentless test binaries a checkout keeps in a
`.bin` — Litestream and the S3 test server (`isTestBinaryProcess`). **The container half no longer has a subject in any
package suite.** It matches the `com.waitron.reapable` label alone, and
`grep -rn com.waitron.reapable` over the repository on 2026-09-23 finds exactly one stamp outside
that script and its own suite — the `.withLabels({...})` call in `startStore` in
`bench/sqlite-failover/src/store.ts` — in a bench that declares no `test` script at all, so
no suite under `packages/` or `apps/` can leave a container for it to find. **The worker half's vitest
case has nothing to do with the storage engine:** an interrupted vitest run still reparents
its workers to ppid 1, where they spin at ~100% CPU until killed. So the occasion to run it is after
an interrupted run of ANY suite, not before a database one.

**Historical receipt; the executable PGlite comparison was retired on 2026-10-28 (A1154).** `docs/research/2026-07-20-pglite-throughput-source.ts.txt:331` started a real
`postgres:18-alpine` through `PostgreSqlContainer` and chained no `.withLabels` at all, so an
interrupted run of that rig left a container the reaper's label filter can never match. Clear it by
hand — `docker ps -a --filter ancestor=postgres:18-alpine`, then `docker rm -f` what that names,
after `docker volume inspect` on anything attached. Measured on this machine on 2026-09-23: that
filter named leaked `postgres:18-alpine` containers, and `docker inspect --format
'{{json .Config.Labels}}'` on each printed `{}` — no `com.waitron.reapable`, so the reaper would
indeed have walked past them. The retained `bench/sqlite-failover` workspace member has no test script. The retired comparison's source and results remain historical evidence, not a current command to run.

Run the normal hook once through the push, then verify CI scope and required checks on the current
head. A green hook proves only its own checks; it is not evidence of package tests or coverage.
Owner decision 2026-09-12: stop duplicating mandatory package coverage locally before waiting for CI.
The shell regressions in `scripts/pre-push.test.mjs` exercise scope and failure behavior.

**Claude never pushes with `--no-verify`**; the owner may, in an emergency (owner decision
2026-10-03), and the failure still has to be fixed because CI runs the same checks. The hook's
failure message says so beside its skip hint, pinned by `scripts/pre-push.test.mjs`. A hook failure
the PR does not reproduce still needs investigation. package scoping may skip that
check; a green scoped run does not overrule the hook's failure.

## Coverage thresholds: one bar for every package

**Every package, and the root project, holds `statements 98 / lines 98 / functions 98 / branches
95`** (owner decision 2026-09-23). That retired the split of 2026-09-05, which reserved the high bar
for the fiscal core and the data-layer foundations on the grounds of consequence, and put every
other package, browser packages included, at a `90/90/85/85` floor. The owner chose the whole bar
over two narrower answers to the questions task T3 left open — raising only the floor's functions
minimum, to 95 or to 90. Each package under it was brought up in a pull request of its own (listed
below), and on 2026-09-24, once none was left on it, the floor was removed from the guard and
retired as policy: live prose mentions it only as retired, and dated history still records it. A new
package holds the bar from its first commit.

First promotion PR #498 (21 packages); then one pull request each: `printing` (#500), `bookings`
(#503), `tunnel` (#506), `print-agent-app` (#508), `provisioning` (#510), `payments-sumup` (#512),
`payments-stripe` (#514), `server-kit` (#515), `sync-enrolment` (#518), `dashboard-kit` (#521),
`fiscal-none` (#522), `setup` (#523), `print-agent` (#525), `identity` (#526), `menu` (#530),
`apps/server` (#534), `apps/till` (#536), `apps/dashboard` (#538), `venue-service` (#546) and
`media` (#547).

The bar is negotiable only where the rest of a package's gap could be closed solely by tests that
assert nothing useful (owner, 2026-09-23: "we never want to add junk tests just to meet a coverage
bar. the tests added must actually test something useful."). The promotions also worked under a
rule of their own, which stands: a gap is never closed by hiding code a test could reach — adding an
exclude or an ignore comment over it, or moving it under `src/testing/`.

`scripts/coverage-thresholds.test.ts` pins it from the root project, because a package's own config
decides whether its tests run at all. It is weaker than its name in four ways. It reads each
config's `thresholds` literal as TEXT rather than importing the config. It never reads a config's
`coverage.exclude` or any ignore comment, so a newly added exclude passes it. It checks the members
`pnpm ls` lists minus `PACKAGES_WITHOUT_TESTS` (`scripts/changed-scope.mjs`), so a member named
there is outside it. And its check that `pnpm ls` returned the workspace is only that the names in
`EXPECTED_MEMBERS` (one per workspace folder holding tested members) are listed and that the list
meets `MIN_TESTED_MEMBERS`, a loose minimum well under today's count — which stops an empty list
from passing having read nothing, but lets a listing that drops a few other members pass.

The root project keeps the high bar. Its `coverage.include` names `scripts/**/*.mjs` plus
`packages/db/src/english-only*.ts`, so its table is the root's own non-test `.mjs` scripts — among
them the two classifiers that decide what CI and the hook run — and the English vocabulary and exception files.
Vitest leaves guard suites out of its own table. The other TypeScript files under `scripts/`,
including `scripts/check-english-only.ts`, `scripts/dev-server-proxy.ts`
and `scripts/personal-log-scan.ts`, are outside the include
list. The T3 subsection below records the cost of leaving the dev server proxy where it is.

### The first promotion — measured 2026-09-23

**2026-11-10:** A1308 slice 4a-i removes the recipes package. The list below records the earlier measurement.

`pnpm -r --no-bail --workspace-concurrency=4 test:coverage` on `9cd2fda58`: green in all 46 members
that run coverage, 1,066 test files and 13,811 tests. Every member's
`coverage/coverage-summary.json` was read, and none holds a path outside its own package directory
(the sibling-prefix leak described below). **21 packages cleared `98/98/98/95` on all four metrics
and were promoted together**, joining the five already there: `composition`, `country`,
`country-es`, `country-gb`, `country-packs`, `credentials`, `dashboard-modules`, `diagnostics`,
`fiscal`, `layouts`, `membership`, `migrations`, `module`, `purchasing`, `recipes`, `reporting`,
`scheduler`, `shared`, `ui`, `workforce` and `workforce-es` — as measured that day. The nearest to its new bar is
`scheduler`, 1.22 points over on statements; eighteen of the 21 are at 100% on all four.

The 20 still under it, with the metric furthest below its bar — `printing` (functions, 1.23 short),
`menu` (statements, 1.64), `bookings` (branches, 1.99), `tunnel` (functions, 2.48),
`apps/server` (branches, 2.95), `apps/till` (branches, 3.10), `apps/print-agent` (branches, 3.65),
`provisioning` (functions, 3.77), `payments-sumup` (functions, 3.89), `payments-stripe`
(functions, 4.67), `server-kit` (branches, 5.00), `sync-enrolment` (functions, 5.15),
`apps/dashboard` (branches, 6.16), `dashboard-kit` (branches, 6.34), `fiscal-none` (functions,
6.34), `apps/setup` (functions, 6.42), `print-agent` (functions, 6.54), `identity` (branches, 7.38),
`media` (branches, 7.80) and `venue-service` (branches, 8.07). These are one day's figures, not a
standing list: the package's own `test:coverage` table is the receipt for any of them.

### What the storage switch did to the bars — measured 2026-09-23 (task T3)

Recorded before the owner's 2026-09-23 decision: which package holds which bar below is as it
stood then, before the first promotion above.

**No bar moved, and the reason is that the workspace did not shrink.** Both whole-tree runs were
taken on `c33a4bc11`, T2's backlog pointer: `pnpm -r test:coverage` green in all 46 members that run
coverage (1,065 test files, 13,784 tests, no threshold failure), and `pnpm vitest run --coverage`
green at the root (54 test files, 3,255 tests, over a coverage table of eight files). #493 landed 14
more packages' worth of change while this was being written, so those 14 were re-measured on top of
it and not one per-package figure below moved. The root project reads 3,256 there rather than 3,255,
and the extra test is not a mystery: `scripts/module-seams.test.ts` runs one `it.each` case per
non-test source file under `packages/*/src` and `apps/*/src`, and #493 added
`packages/store/src/connections.ts`.

The tree is the same size either side of the flip. Summing the blob sizes of every `.ts` file under
`packages/*/src` and `apps/*/src` whose name does not end `.test.ts`: 8,323 KB over 1,013 files at
`320f1dc08`, the commit before the flip, and 8,359 KB over 987 files on the tree this branch merges
into — the deletions and the new code very nearly cancel. (`c33a4bc11` reads 8,339 over 986; #493
added one file between them, which is how a sloppier version of this paragraph came to quote a figure
from one tree and a commit name from another.) Re-run it with

```
git ls-tree -r -l <ref> | awk -F'\t' '$2 ~ "^(packages|apps)/[^/]+/src/" && $2 ~ "[.]ts$" && $2 !~ "[.]test[.]ts$" { split($1, f, " "); n += f[4]; c++ } END { printf "%.0f KB over %d files\n", n/1024, c }'
```

and per package by grouping on the first two path segments. Four packages shrank by more than a
tenth: `packages/provisioning` by 32% (195,783 to 132,840 bytes), `packages/recipes` by 21%,
`packages/purchasing` by 14% and `packages/workforce-es` by 14%. Provisioning is the large one, and
it lost `waitron-provision instance`; it still clears the floor by 7.7 points on statements, and
the other three are at 100% on all four metrics. One package is new, `packages/store`, at 100% on
all four against the high bar.

**The high bar is the one doing the work, and which metric binds differs by package** — worth saying
because it is easy to assume branches always binds, and it does not. Taking each package's smallest
margin over its own bar: `fiscal-verifactu` 0.85 on STATEMENTS, `db` 0.86 on branches, `payments`
1.43 on statements, `core` 1.48 on LINES, `venue-service` 1.93 on branches, `store` 2.00 on
statements, and the root project 1.07 on branches. Five of the six PACKAGES in that list are the five
high-bar packages themselves; the sixth is `venue-service`, and at the floor it is the only package
within two points of any bar it holds. The root project's 1.07 sits outside that ranking — it is a
project, not a package, and it holds the high bar over a table of eight files.

**Two traps were checked rather than assumed**, both of them the shape where a passing report is
measuring the wrong files:

- **The `coverage.include` sibling leak** — Vitest 4 calls a file external only when its absolute
  path does not `startsWith` the package directory, with no trailing slash, so
  `packages/sync-enrolment`'s files once landed in `packages/sync`'s report. Every one of the 46
  `coverage-summary.json` files was read and none holds a path outside its own package directory;
  four package names prefix a sibling's today — `country`, `fiscal`, `payments` and `workforce`,
  eight pairs between them — and none of them leaked.
- **Harness-move inflation** — nine configs exclude `src/testing/**` (eight packages and
  `apps/server`), so code moved there stops being measured while the percentage rises. Across the
  same range, `src/testing/` shrank in eight of those nine: the switch deleted harness rather than
  adding it, which is the safe direction. The ninth, `packages/venue-service`, has no `src/testing/`
  at either ref — its exclude is pre-emptive. One package's `src/testing/` DID grow,
  `packages/fiscal` by about a kilobyte, and it is not one of the nine, so nothing was hidden there
  either.

**One source file is measured by no coverage table, and it now says so in the one place that could
mislead.** `scripts/dev-server-proxy.ts` is real source — the three front-ends' `vite.config.ts`
import it — and the root project's `coverage.include` names `scripts/**/*.mjs`, not `*.ts`. The
config's comment justified that by claiming every `.ts` under `scripts/` is a guard suite, which is
false by that one file. Widening the include to `scripts/**/*.ts` was tried and measured: the root
project reads 99.71/95.18/100/100 with it — still green, but 0.18 over its branch bar instead of
1.07. Both branches it adds are easy to EXECUTE and hard to ASSERT, in different ways.

- **`resolve(configured)` makes no observable difference**, because `existsSync` already resolves a
  relative path against the working directory. Measured 2026-09-23. A case was added to
  `scripts/dev-proxy-config.test.ts` pointing `WAITRON_STATE_DIR` at the suite's own state directory
  spelled relative to the repository root, which vitest runs from:

  ```ts
  // `relative` has to be added to the file's `node:path` import; it has only `join` today.
  process.env.WAITRON_STATE_DIR = relative(REPO_ROOT, stateDir);
  expect(devServerProxy()).toEqual({ target: "https://127.0.0.1:8080", secure: false });
  ```

  Then the control: replacing `isAbsolute(configured) ? configured : resolve(configured)` with plain
  `configured` left that case green, and the suite's two existing cases with it. The case was never
  committed — a test whose control does not bite is a false receipt (CLAUDE.md §1). It does execute
  the ternary's second arm, so it would move the branch count; what it cannot do is fail when the
  behaviour it names is removed.
- **The `WAITRON_STATE_DIR` fallback** to `apps/server/src/state` runs whenever the variable is
  unset, so a test reaches it by doing nothing. Asserting on it is the awkward part: its answer
  cannot be told apart from any other leafless directory unless a TLS leaf exists at that path,
  which is the box's real state directory in a developer's checkout. The run-it reviewer showed the
  third way — copy the module into a temporary directory, give THAT copy's default path a leaf, and
  the assertion discriminates, because `DEFAULT_STATE_DIR` is derived from
  `import.meta.url`. That proves the logic; it does not exercise the shipped file's own default.

So the include is unchanged. What naming the file would COST is 0.89 of the root project's branch
margin — 1.07 down to 0.18 — in exchange for one test that asserts nothing (`resolve`) and one that
must either write into the box's state directory or exercise a copy of the module. The config
comment now points to that reason instead of the claim it used to make. The obvious
alternative nobody has taken: `isAbsolute(configured) ? configured : resolve(configured)` has no
observable effect at all, so deleting it would remove the unassertable branch outright — a change to
dev tooling rather than to a coverage bar, which is why T3 did not make it. The alternative worth
considering, and not taken here because it is a refactor rather than a bar decision, is to move the
file into a package where its coverage would count.

## Mutation floors, and where each one actually bites

A mutation run makes one small change to a source file at a time and reruns the tests; a change
nothing notices is behaviour no test is checking. `thresholds.break` turns that score into a gate.
Four packages carry `"thresholds": { "high": 95, "low": 90, "break": 90 }` —
`packages/shared` since July 2026, `packages/fiscal` under the owner's 2026-09-19 decision that
the target is 90 everywhere, and `packages/node-db` and `packages/handover` from their first commits. `packages/db`, `packages/ui` and `packages/ui-core` carry no `break` in
their own configs, deliberately: CI splits each run into shards, each passed its own `--mutate` list, so a `thresholds.break` there would gate one slice
rather than the package. Their bars live in the `aggregate` job of `.github/workflows/mutation-sharded.yml`,
called once per package by `mutation.yml`. It merges that package's shard reports and scores them once. ui held its bar in its own config from 2026-09-19 until A539 moved it to the
merged score, when one job stopped fitting its 185-minute limit; ui-core held its own from its
extraction (#519, 2026-09-23) until A841 slice 1 added the theme derivation's mutants.

Where each failure arrives differs, which is the part a session gets wrong:

| package | what runs it | when a drop below 90 is seen |
| --- | --- | --- |
| `shared` | seven `mutation-shared` shards and `mutation-shared-aggregate` in `.github/workflows/ci.yml` | a pull request whose resolved scope contains the package, or a full run; ordinary main pushes skip shared mutation |
| `ui-core` | `mutation-ui-core` in `.github/workflows/mutation.yml` calls the shared `mutation` matrix and `aggregate` jobs in `mutation-sharded.yml` | the nightly run, or a run started by hand that includes it, on the merged score of all its shards — a branch that thins a UI test goes green and reddens the next night, and a LOCAL `pnpm --filter @waitron/ui-core mutation` prints a score and gates nothing |
| `ui` | `mutation-ui` in `.github/workflows/mutation.yml` calls the shared `mutation` matrix and `aggregate` jobs in `mutation-sharded.yml` | the nightly run, or a run started by hand that includes it, on the merged score of all UI shards. The 90-point floor applies to that combined score. A local `pnpm --filter @waitron/ui mutation` prints a score without gating it. |
| `fiscal` | nothing in CI | only a local `pnpm --filter @waitron/fiscal mutation` |
| `db` | `mutation-db` in `.github/workflows/mutation.yml` calls the shared `mutation` matrix and `aggregate` jobs in `mutation-sharded.yml` | the nightly run, or a run started by hand that includes it, on the merged score of the 28 shards. A local `pnpm --filter @waitron/db mutation` prints a score without gating it. |
| `node-db` | the unsharded `mutation-node-db` job in `.github/workflows/mutation.yml` | the nightly run, or a run started by hand that includes it; a LOCAL `pnpm --filter @waitron/node-db mutation` fails below 90 too, because the bar is in its own config |
| `handover` | the unsharded `mutation-handover` job in `.github/workflows/mutation.yml` | the nightly run, or a run started by hand that includes it; a LOCAL `pnpm --filter @waitron/handover mutation` fails below 90 too, because the bar is in its own config |

Five hedges worth carrying. `packages/node-db`'s score is taken over the mutants its config's
`ignoreStatic` keeps: a local `pnpm --filter @waitron/node-db exec stryker run --force` on
2026-11-01 instrumented 153 mutants, and its report marked 50 of them `Ignored` as static and 103
`Killed`, a score of 100.00. `packages/fiscal`'s `mutate` list names only some of its source files, so its floor
is not a package-wide one. The db mutation run leaves out `src/english-only*.ts` because
`scripts/english-only.test.ts` runs in the root Vitest project. See the `mutate` list in
`packages/db/stryker.config.json`.
`scripts/mutation-shard.mjs` reads each sharded package's `mutate` list from that config rather than
keeping its own copy, and `scripts/mutation-shard.test.mjs` checks that db leaves out exactly the
non-test files matching `src/english-only*.ts`. UI, UI Core and Shared use line ranges. A mutant spanning a `HEAVY_FILES` boundary belongs to no shard.
The 2026-10-12 comparison counted 26 such ui mutants and two db mutants. Since 13 November,
db mutates whole files, including `sales.ts`, instead of ranges. And `scripts/mutation-break-thresholds.test.mjs`, which pins which
package holds which bar, is weaker than its name: it reads the local reusable workflow as TEXT for its literal floor and upload path,
and the callers' block-style inputs through `scripts/mutation-workflow.mjs`. Other command
wrappers, YAML forms and expressions remain outside this check. Shared's combined CI floor is checked from
`ci.yml` by `scripts/ci-workflow.test.mjs`; the mutation-floor guard checks its local floor and
imports its shard configuration. Neither guard runs Stryker to see a report written.

`packages/shared`'s score is taken without `src/conventions.test.ts`: its `vitest.config.ts`
excludes that file whenever `STRYKER_MUTATOR_WORKER` is set, which Stryker 10 sets on the worker
processes it starts (`child-process-proxy.js` in `@stryker-mutator/core`). Stryker's vitest runner
runs only the suites vitest finds related to the mutated files (`vitest.related`, default true in
`@stryker-mutator/vitest-runner` 10.0.0), and in its sandbox each `src` file is the instrumented
copy, so a suite that reads the package's source as text reads Stryker's code once it imports a
`src` file.
Measured 2026-09-27: main's `conventions.test.ts` with one added `import "./sql-literal.js"` failed
Stryker's first test run on `expected '\nfunction stryNS_9fa48() {…' not to match /[-+*/%]/`;
unchanged, it was not run at all (that run counted 396 tests, the package's 449 less that file's
53), and neither was a probe suite whose only input was `?raw` source. Any mutation-tested package
with a suite that imports a mutated file and reads its package's `src` as text could read Stryker's
instrumented copies the same way — `packages/fiscal/src/no-hardcoded-margin.test.ts` imports `./clock.js`, which fiscal's
`mutate` list names, and reads `./*.ts` as raw text. `packages/ui-core` leaves out
`src/theme/sources.test.ts` the same way, and `src/theme/*.sweep.test.ts` so a theme mutant does
not rerun the sweeps. Only `packages/shared` was checked.

Keep a mutation-tested package's setup file from importing source it does not need. Vitest 5 follows
a setup file's imports when it picks the tests related to a mutated file; Vitest 4 did not. Measured
on 25 December 2026 on lines 226 to 242 of ui-core's `contrast-rules.ts` with two workers, Vitest 5
took 113 s and ran 67 test files, and 13 s and 15 files once the setup file stopped importing the
theme code. Vitest 4 took 27 s.

### A browser command left by a run Stryker stopped fails instead of acting in the next run

Stryker stops a mutant's test run at its first failing test: `packages/ui/stryker.config.json`
leaves `disableBail` unset, so Stryker's default of stopping at the first failure applies. A
browser test cut off there can leave a Playwright click still waiting for its element, and
`@vitest/browser-playwright@4.1.12` found the test page by `[data-vitest="true"]` each time it
retried, a marker every run's page carries. The leftover click could then land in the next
mutant's run and fail a test that mutant had nothing to do with. Some ui mutants were killed on one
night and survived the next (nightlies 44241780388, 44462750256, 44678716690 and 44869195665, 18 to
21 November); the reproduction below shows this mechanism, and those runs were not checked for it.
The outer page can resize before Playwright knows the new test frame's name.
`patches/@vitest__browser@5.1.2.patch` gives `__vitest_viewport` just the page for that reason.
For other commands, Vitest copies the command context when the command starts.
`patches/@vitest__browser-playwright@5.1.2.patch` reads `page.frame("vitest-iframe")` during that
copy and throws if the frame is missing. A click keeps the frame it started in. A command
already running that acts on the whole page, such as keyboard or mouse moves, is not bound. Measured 2026-11-21 with two test
files run in one browser, the first starting a click on a button that does not exist yet and
failing, the second drawing that button and counting clicks: unpatched, the second file saw the
click in 2 of 4 runs; with the committed patch, in none of 6. The command, from `packages/ui`,
with the two files copied in from a scratch reproduction (not committed), was
`pnpm exec vitest run src/zz-stale --project chromium --no-file-parallelism`.
On 2026-12-20 with 5.1.2, an unpatched run reproduced the stray click, and ten patched runs in
which the clicking file ran first had none.
Guard: `scripts/browser-playwright-frame.test.mjs`, weaker than its name: a fake
page, not Chromium, and it reads the getter directly rather than through `@vitest/browser`'s
per-command copy (`Object.assign` in `triggerCommand`), which reads it for commands other than the resize.

### Shared mutation shards

A slow runner can use the whole ten-minute job budget while still making progress. On
27 October 2026, run `40520210328` instrumented 2,090 mutants and passed its initial 827 tests
in 37 seconds. Its progress advanced from 661 to 1,042 tested mutants over the final recorded
140 seconds. A passing run of the same 2,090 mutants completed its initial tests in seven seconds.
This supports a slow-execution diagnosis for that occurrence; it does not explain every timeout.

On 1 November, A1272 read 240 recent CI runs and retained 100 jobs whose mutation command
started. Of those, 98 succeeded in 147–262 seconds, with a median of 233 seconds. One was
cancelled after 104 seconds; one exceeded six minutes (1% of the sample). Three job-list requests
returned HTTP 502 and are absent from this observed sample. The long job, `124772914501` in
run `41280853700`, completed installation 30 seconds after the job began, then remained in
Stryker until cancellation. Its log request returned HTTP 404, so its internal wait remains unknown.
Its job timestamps span 900 seconds even though its configured limit was ten minutes.

`mutation-shared` uses `scripts/mutation-shard.mjs` to partition the package's `mutate` list.
The first three jobs each take one range of `set-menu-grouping.ts`. The other four pack the remaining
source files whole using [Shared's recorded file weights](#dbs-mutation-shards-are-packed-by-estimated-cost).
A mutation spanning a grouping boundary is absent from the shard reports. On 25 November the
Stryker 10.1.1 instrumenter emitted 947 mutations for the whole grouping file, 944 across the old
two ranges and 946 across the new three. The three ranges preserved all 944 and recovered two.
The remaining omission replaces the entire body of `groupSetMenus` and spans both new boundaries.
In PR #4224,
run `45394392127` instrumented 1,929 mutants in the old first job and reached 1,237 before the job
limit. Each job still has ten minutes. The package leaves `*.fixtures.ts` out of mutation because
those files construct inputs for tests. Local `pnpm --filter @waitron/shared mutation` mutates the
whole grouping file under the package's 90% floor. CI disables incremental results so each shard
reports only its own selection.

Each CI shard writes one JSON report and has no separate score floor. The five-minute
`mutation-shared-aggregate` job requires seven report directories and enforces 90% on their combined
score. Both jobs report to `ci`; the aggregate uses the same shared-package conditions
as the shards and runs only when `changes` succeeded, but still runs after a failed shard to refuse
incomplete reports. The final `ci`
verdict refuses a skipped mutation aggregate when shared was selected. Its executable jq cases cover that refusal and the unselected,
documentation paths. The workflow guard also requires the aggregate's condition
to be `always() && needs.changes.result == 'success' && ` followed by the shards' condition. Downloads and
uploads use the existing bounded two-attempt patterns. The download action keeps each artifact
in its own directory because the aggregate counts those directories. No new Actions cache is added.

A local cold comparison of the original whole-file layout used two Stryker workers for the full
run and for each shard on the development Mac. The full run took 131 seconds; the four shard commands took 42.12, 24.92, 25.76
and 45.19 seconds including command startup. Their reports contain 738, 436, 470 and 503 mutants.
The union contains exactly the full run's 2,147 mutant identities, once each, with identical statuses.
Both scores are 94.83% (2,036 detected). Actual-report controls remove one shard or mark every
mutant Survived; the aggregate refuses each. These local times do not measure a slow hosted runner.
An earlier probe retained the full report through incremental mode and was discarded as evidence
for independent shard reports before repeating this comparison with incremental mode off.

`ROOT_SCOPE_CONSUMERS` names shared for both mutation helpers, so a future helper edit selects
the package's CI work. The source-reader guard also recognises the literal mutation command,
`FILES=$(node scripts/mutation-shard.mjs ...)`, and the aggregate's literal `--package` argument;
computed names and other wrappers remain outside that text scan. A real-workspace scope probe
selected `@waitron/shared` for each helper independently.

The workflow case in `scripts/ci-workflow.test.mjs` reads text, not a hosted workflow. The real-tree
case in `scripts/mutation-shard.test.mjs` requires seven nonempty shards, with three contiguous
grouping ranges and every other source file once except the named fixtures. `scripts/mutation-break-thresholds.test.mjs` imports the CI configuration and
checks that it preserves the local mutation list and floor while disabling incremental reuse.

### Mutation testing runs nightly at 00:23 UTC

[A2258](../superpowers/plans/2026-12-22-a2258-ci-load.md) moves the start earlier to free machines for morning pull requests.
Lane J records the first scheduled run after this change lands and the full CI finish time in its campaign log.
Use the [timing checks](#inspect-duration-warnings-before-refreshing-the-table) to compare performance.
The rollback thresholds apply even when a comparison is unreliable.
For that first night, restore 05:00 UTC if mutation is still running at 08:00 Madrid
or full CI finishes after 05:00 UTC. The schedule requests cancellation of a manual run still active on main
with the packages input empty because they share a concurrency group.

Nightly rather than Mondays only (owner, 2026-10-12). The ui, db and ui-core callers in
`mutation.yml` reuse one shard/aggregate pair in `mutation-sharded.yml`. Each caller supplies its
package, shard list, browser flag, job limit and GitHub group settings; the aggregate derives its report count
from the same list and retains the literal floor of 90. Node-db and handover run unsharded, after
a short `select` job that decides which packages run (see
rerunning by hand, below). The figures in this paragraph and the next were measured on 6–12 October, when a run was 43 jobs: ui's 30 shards, db's 10, ui-core as one job, and two aggregates. The account never ran more than 20 jobs at once from 6 to 12
October except for one instant that read 21 (every job that held a runner, from
`gh api 'repos/clintongormley/waitron/actions/runs?created=<day>&per_page=100' --paginate` and
`gh api repos/clintongormley/waitron/actions/runs/<id>/jobs?per_page=100&filter=all --paginate`, a
re-run attempt's repeated copies dropped). On dispatch run `38256003987`
(2026-10-12, 13:29 to 14:09 UTC) 18 of its jobs ran at once, and the 58 jobs other workflows created
during it waited a median of 330 s to start (90th percentile 737 s, longest 777 s, in pull-request
run `38257189737`). With no mutation run going, the 69 jobs created from 14:10 to 14:50 waited a
median of 3 s (longest 188 s), and the 33 from 12:20 to 13:00 a median of 3 s (longest 131 s).

That was why we chose 05:00 UTC in October. Over 6 to 11 October the account sat at 20 running jobs for 2.2% of
the 05:00 UTC hour, the least of any hour, against 24.2% at 11:00 and 23.6% at 19:00; its jobs
started a median of 3 s after creation (90th percentile 77 s). 03:00 was about as quiet
(2.5%) but then held image-nightly. Full CI now owns the nightly smoke test. Stripe sandbox
runs at 04:00 UTC and CodeQL at 01:37 UTC. The 2026-10-12
scheduled run was created at 05:11.

**Each shard checks for space when its turn arrives.** For a 16-slot pool,
`mutation-sharded.yml` releases up to 11 ui, 3 db and 2 ui-core calls at once.
Each call starts a short GitHub job in `mutation-shard.yml`. On the first attempt,
in server mode with an empty or matching selected head, that job reads the current
capacity variable. It chooses the server only with a reading less than five minutes old,
a free slot, no ordinary server work waiting and a positive `mutationFree`. A failed read,
a future timestamp or a retry sends the shard to GitHub. Look for `Mutation route` in
the choice log and compare it with the shard's assigned runner.

Two choices can see the same space. The [controller](https://github.com/waitron-io/waitron-cloud/blob/de15d694d4ec2845ce8402a8168ae78644c8dce4/scripts/disposable-tests/leases.mjs)
limits new mutation starts across runs to half the usable pool, rounded down (owner, 15 December 2026).
That leaves room for pull requests. A shard already sent to the server
may wait for its share. On GitHub, overflow shards use 7 groups for ui,
2 for db and 1 for ui-core per run (A2049). The shard number modulo the caller's
`max_parallel` selects the group. Each run has two separate groups for short routing
decisions. One serves ui and the other serves db and ui-core. Each handles one
choice at a time, so up to two extra GitHub runners can be busy while all ten
overflow groups are full.
Sharing a group with a long shard delayed [db 14's choice](https://github.com/clintongormley/waitron/pull/6142#issuecomment-7735675954)
by 283 seconds while the server reported free slots. Each server shard gets its own group. Selection, the two unsharded
jobs and scoring run separately on GitHub.

Server health checks scheduled and manually started mutation runs separately from PRs.
It includes pending runs because GitHub can mark the run pending while a server shard is queued.
If a first-attempt server shard has waited five minutes without a runner, `recover-mutation`
checks the run and its jobs again. It waits while a job is running or assigned a runner,
or a current reading says mutation has reached its share. A queued GitHub job without a
runner, a recent completion or a missing, unreadable or stale reading does not prevent cancellation.
A job can start between the last read and cancellation. Once cancellation is confirmed,
the check asks GitHub to rerun failed jobs. That request includes earlier failures too.
Check the first attempt for those failures even if the retry passes.

Before the cap the
run took nearly every slot for over two hours, and a pull-request job that overflowed to GitHub
waited up to 91 minutes to start (watcher, 2026-12-14 07:45). Four scheduled runs before the
cap, each job from start to finish (`gh api repos/clintongormley/waitron/actions/runs/<id>/jobs`,
latest attempt):

| Run (scheduled) | Wall | Job-minutes | ui (58 shards) | db (28) | ui-core (6) | Most jobs at once |
| --- | --- | --- | --- | --- | --- | --- |
| 48233459096, 9 Dec | 128 min | 1,837 | 1,466, longest 48 | 307 | 56 | 20 |
| 48477070043, 10 Dec | 141 min | 1,890 | 1,549, longest 46 | 277 | 56 | 20 |
| 48934396241, 12 Dec | 165 min | 1,931 | 1,560, 2 hit 50 | 304 | 60 | 19 |
| 49069922051, 13 Dec | 129 min | 2,046 | 1,674, 8 hit 50 | 301 | 64 | 20 |

Node-db took about 2 minutes, handover about 6, and `select` and the aggregates under one each.
The [GitHub-only trial](https://github.com/clintongormley/waitron/actions/runs/49488246564)
took 164 minutes and 31 seconds from dispatch to the db score. It checked db and ui-core.
The matrix passes its full job count to each shard as `TOTAL`, independent of the release limit.
The routing cases in `scripts/ci-workflow.test.mjs` evaluate the groups and labels for each
shard number. Update the controller and host admission lists before changing those ranges.

To rerun by hand, `gh workflow run mutation.yml --ref main` runs every package, as the nightly run
does. Add `-f packages=db`, or `-f packages="ui,ui-core"`, to run only those (names are ui-core, ui,
db, node-db and handover, separated by commas or spaces). A name it does not know fails the `select`
job at once, and nothing else runs. The packages left out show as skipped: that run does not check
their floors. A run started by hand cancels a mutation run already going on the same branch only
when both were given the same `packages` text, so a hand-started run on `main` with no `packages`
cancels a nightly run still going. The caps apply to
hand-started runs too. Guard: the "mutation.yml's package choice" cases in `scripts/ci-workflow.test.mjs`,
weaker than their name: they run the `select` step's script, but read the jobs' `needs`/`if` lines
and the concurrency group as text.

### Reading `packages/db`'s score by hand

The shard reports are artifacts of the run, so the number can be read without waiting for the
job:

```
gh run download <run-id> -D /tmp/db-mut -p "mutation-report-db-shard-*"
node scripts/mutation-aggregate.mjs /tmp/db-mut --package db --shards 20 --break 90
```

Two things that script does deliberately, each because the obvious version was wrong. It keys a
mutant by its mutator, its replacement and BOTH ends of its span: `a && b` yields two
ConditionalExpression mutants that replace with `true` from the same start column, and keyed on
the start alone they merged — 21 of them on run 35504169506, 7 of those pairing a detected mutant
with an undetected one, so the score moved with the order the artifacts were listed in. And it
counts shard DIRECTORIES holding a recognisable report, not `*.json` files: a reviewer showed with
a constructed case that one stray json beside nine real reports made the count ten and hid a shard
whose job had failed.

A file with no counted mutants — every mutant in a status the score leaves out, or none at all —
has no score, so the table lists it as `not measured — <count per status>` whatever the `--break`
bar. On run 35528428168 (commit `3ad257b11`) the three such files, `src/change-feed.ts`,
`src/classification.ts` and `src/testing/venue-db.ts`, were every mutant `Ignored` as static
mutants, the deliberate kind from `"ignoreStatic": true` in `packages/db/stryker.config.json`. When
two shard reports give one mutant two statuses outside the score, a compile or run error is kept
over the others, so a broken measurement is not listed as a deliberate skip.

A test that loads a module with `import()` inside a case makes Stryker count that case as covering
the module's load-time code, so under `"ignoreStatic": true` the module's static mutants run against
that one case instead of being left out (the hybrid rule in `@stryker-mutator/core` 10.0.0,
`dist/src/mutants/mutant-test-planner.js`). Measured 2026-10-12 (A539): on main `6838acb1c`,
where `packages/db/src/schema/columns.test.ts` loaded `../index.js` that way, `pnpm exec stryker run
--mutate src/classification.ts,src/trigger-refusals.ts,src/venue-holder-identity.ts --force` in
`packages/db` left 229 and 15 mutants of the first two files `Survived`; with the import at the top
of the file, the same command (run by that day's Codex review) left them `Ignored`. db's merged
score read 85.47%, 85.23% and 86.00% on scheduled runs `36380351019`, `37267389722` and
`38206876422`, and 92.40% on run `38256003987`. `describeSchemaConformance`'s `reload` option
(`packages/db/src/testing/schema-conformance.ts`) loads a module inside a case on purpose, after
`vi.resetModules()`, so the cases that read the schema's declarations cover them.

Receipt for the `ui` floor (2026-09-20): before the tests that branch added, the package read
78.62% — 1658 of 2109 valid mutants — and the run exited 1 against the new threshold, which is the
gate proving itself rather than a floor set under a number. After them, four whole-package runs read
between 96.73% and 96.83% (2043 to 2045 of 2112) and all exited 0. Quote the range, not one figure:
the spread is mutants that TIME OUT, which Stryker counts as detected, and how many do moves with
whatever else the machine is running — 8 to 13 across those four runs.

## Moving harness code out of a `.test.ts` changes what gates it

Test files are not measured for coverage and are not mutated. Ordinary source files under `src/`
are measured for coverage where the package's `coverage.include` names them and its
`coverage.exclude` does not (several configs, `apps/server` among them, exclude `src/testing/**`),
and mutated where the package's Stryker `mutate` list reaches them. So moving a block of
test-support code out of a `.test.ts` and into a `src/testing/` module — a perfectly sensible thing
to do when several packages need it — can quietly hand that code to as many as two gates it was
never under. Neither shows up in the diff.

The first half of that is a measurement, not an assumption: the `coverage-summary.json` a
`pnpm --filter @waitron/db test:coverage` run writes under that package's `coverage/` directory
listed 69 files when it was read on 2026-09-23, and not one of them was a `.test.ts`. (It is not
backticked as a path here on purpose — `coverage/` is generated and gitignored, and
`scripts/claude-md-pointers.test.ts` would fail on a backticked path that is missing from a fresh
checkout.) The second half is config: `packages/db/stryker.config.json` takes `src/**/*.ts` and
subtracts `*.test.ts`, among other exclusions.

**The coverage half.** `packages/db`'s `vitest.config.ts` deliberately does NOT exclude
`src/testing/**`, and says why at that line: it was once excluded wholesale as "harness code, not
product code", and that hid three helpers in it that no test executed at all. It is held to the same
thresholds as the rest of `src/`, the same bar every package holds — statements 98, lines 98,
functions 98, branches 95.

Measured on branch `feat/module-schema-conformance-guard`, 2026-09-23, with
`pnpm --filter @waitron/db test:coverage`. The suite machinery moved out of
`packages/db/src/schema/schema-conformance.test.ts` — which went from 505 lines to a call site of a
few dozen — and into `packages/db/src/testing/schema-conformance.ts`, with nothing else changed:

| `packages/db` | statements | branches | functions | lines |
| --- | --- | --- | --- | --- |
| before the move | 99.62 | 97.2 | 100 | 99.78 |
| after the move, no other change | 98.41 | 93.03 | 98.73 | 99.32 |

The second row exits 1: branches at 93.03 against a bar of 95.

**Where the package ended up.** Getting back above the bar took a unit suite written against the
moved code from inside `packages/db`. Measured 2026-09-23 on the finished branch with the same
command, exit 0:

| `packages/db`, finished | statements | branches | functions | lines |
| --- | --- | --- | --- | --- |
| 2026-09-23 | 99.13 | 95.86 | 99.16 | 99.83 |

Branches are the figure to carry, because branches are what the move cost: **95.86 against the hard
bar of 95, which is 232 of 242 covered — 0.86 of a percentage point of room.** Work the arithmetic
rather than trusting the adjective: three more uncovered branches added to that report (232 of 245)
reads 94.69 and fails, two (232 of 244) reads 95.08 and passes. So this package has roughly two
uncovered branches of slack, and a change that adds a few unreached `??` or `?.` to `src/` here can
redden the job on its own.

**The mutation half, which is invisible until the nightly run.** `packages/db/stryker.config.json` mutates
`src/**/*.ts` minus `*.test.ts` and minus `src/english-only*.ts`, so the moved code enters the
mutation subject set too. On that branch `packages/db/src/testing/schema-conformance.ts` became the
largest mutation-eligible file in the package, about half as long again as
`packages/db/src/schema/sales.ts`. Recompute rather than trusting a figure written here:

```bash
find packages/db/src -name '*.ts' ! -name '*.test.ts' -exec wc -lc {} + | sort -k2 -nr | head
```

**Historical layout, superseded 2026-11-13:** `sales.ts` was db's single entry in `scripts/mutation-shard.mjs`'s `HEAVY_FILES`
— the list of files split into line ranges so one file's cost spreads across several parallel jobs
instead of dominating one — and the reason recorded beside it is that it "alone ran 186min while
every other N=10 shard finished <=90min". Each range of a split file runs in a shard of its own,
and the packer spreads the other files over the remaining shards by their estimated seconds (see
"db's mutation shards are packed by estimated cost" below).

`schema-conformance.ts` ran in db shard 4 on 2026-10-12 (`node scripts/mutation-shard.mjs db 4 10`
listed it),
which took 558 s on run `38241392066`, not the longest db shard (shard 10, 732 s), so it has no
`HEAVY_FILES` entry.

To see where the mutation half applies: `ls packages/*/stryker.config.json`, then read its `mutate`
list.

## db's mutation shards are packed by estimated cost

`scripts/mutation-shard.mjs` packs every file selected for db mutation testing into 28 nightly shards by `packages/db/mutation-costs.json`, a table of
estimated mutation seconds per file. A file the table does not name is weighed by its bytes at the
table's own seconds per byte. `shared`, `ui-core` and `ui` use their own recorded-duration tables below.

**ui-core, 16 November 2026.** Run [43808061319](https://github.com/clintongormley/waitron/actions/runs/43808061319)
packed `derive.ts` and `colour.ts` together by bytes; that shard reached its 25-minute limit.
The first `packages/ui-core/mutation-costs.json` used the four completed reports from
[43559793352](https://github.com/clintongormley/waitron/actions/runs/43559793352), with four test runners.
Use the browser refresh recipe
below for its table.

**Shared, 25 November 2026.** Byte packing put set-menu placement and search in job 3. The
[first hosted job](https://github.com/clintongormley/waitron/actions/runs/45492938933/job/138796586068)
finished mutation testing in 9m27s and uploaded its report before cancellation at 10m02s.
The [next job](https://github.com/clintongormley/waitron/actions/runs/45502466146/job/138830289600)
was cut off during mutation testing, and its retry also reached the deadline.
The first version of `packages/shared/mutation-costs.json` used jobs 3 and 4 of self-hosted
[run 45489322541](https://github.com/clintongormley/waitron/actions/runs/45489322541).
Eight slow mutations marked `Timeout` accounted for about 520 of the two jobs' 969.5 recorded
seconds before rounding and the 0.1 minimum. Forty cases covered all eight, including the two
16-diner cases and a 21-diner case. One
mutation took 65.6 seconds to reach Stryker's execution-count limit. That first table
placed placement in job 3 and search in job 4, with 486.6 weight seconds each, compared with
847.2 and 126.0 by bytes. The weights rank work. Job time includes setup and concurrent tests.

Later on 25 November, the [fourth shard on runner 1000401397](https://github.com/clintongormley/waitron/actions/runs/45624546172/job/139241719163)
completed 2,101 of its 2,102 mutations before the deadline. Its initial 1,152 tests took 38 seconds.
Earlier jobs also instrumented 2,102 mutations and ran 1,152 initial tests in 21 and 24 seconds.
The timeout log shows slower test execution on runner 1000401397 with the same workload counts.
[First run](https://github.com/clintongormley/waitron/actions/runs/45605912501),
[second run](https://github.com/clintongormley/waitron/actions/runs/45618464015).

Runner 1000401482 ran those initial tests in 22 seconds and completed the same shard.
[Retry log](https://github.com/clintongormley/waitron/actions/runs/45624546172/job/139252242561).

The refreshed table uses six completed whole-file jobs, jobs 3 and 4 from the three runs above,
including the retry's shard 4 report. The `Killed` and `Survived` durations are test times. To estimate
the rest of the work, subtract the reported test and timeout durations divided by four from the
elapsed time between the initial tests passing and mutation testing finishing. The logs show four
test runners for each job. Divide the difference by the number of report entries. The six jobs
gave 0.063 to 0.097 seconds per entry, with a median of 0.071. At four workers that is 0.284 weight
seconds, rounded to 0.3. This charge uses every report entry because the comparison counted them all.

With that charge, the seven-job draft packed using test durations alone weighed 393, 786, 844 and
757 seconds across its four whole-file jobs. Repacking with the charge gave each about 695 weight
seconds. Use the job logs to check elapsed time on GitHub-hosted runners.

**Shared, 22 December 2026.** For jobs 4–7, the median weights from runs
[51148241106](https://github.com/clintongormley/waitron/actions/runs/51148241106) and
[51151920061](https://github.com/clintongormley/waitron/actions/runs/51151920061) gave the assignments
at `2cc8d7f44a` totals of 799.9, 910.4, 841.5 and 1,475.9 weight seconds. Running
`node scripts/mutation-shard.mjs shared <job> 7` with the refreshed table gave 1,006.9, 1,006.9,
1,006.9 and 1,007.0. Both selections covered the same 135 whole files once each. These estimates
include the charge per mutation described above.

To refresh `packages/shared/mutation-costs.json`, download `mutation-report-shared-shard-*` from
completed runs. Use the whole-file jobs, currently 4 through 7, and prefer jobs with the `ubuntu-latest`
runner label. The reports expire after one day. List files from `config.mutate`, leaving the separately
sharded grouping file out. In each run, sum `duration ?? 0` for `Killed`, `Survived` and `Timeout`
per file, then add 300 milliseconds for each mutation in that file's report, regardless of status.
Use the median across runs, round to tenths of a second and use a minimum weight of 0.1,
including for a file absent from the reports. Remove or rename a key when its listed source file goes
away or moves. `scripts/mutation-shard.test.mjs` checks the table's file names against the mutation
selection. Shared uses recorded durations plus a per-mutation charge. Its Stryker 10.1.1 reports
include time spent on timeouts, including mutations stopped by the execution-count limit. Reserve
`scripts/mutation-costs.mjs` for db, where the generator adds a fixed 82.2 seconds per timeout.

**ui, 17 November 2026.** Scheduled run [44021607120](https://github.com/clintongormley/waitron/actions/runs/44021607120)
cancelled `mutation-ui` shards 23 and 30 at their 50-minute limit. Packed by bytes, those two shards
held about 8,600 and 7,200 recorded seconds against about 1,100 to 4,300 for the other six whole-file
shards; `src/components/wt-floor-plan-canvas.ts` alone records about 5,500 s a night. The canvas is
now a `HEAVY_FILES` entry in two line ranges (about 2,900 and 2,600 s). The first cost table used
reports from runs [43559793352](https://github.com/clintongormley/waitron/actions/runs/43559793352),
[43679554218](https://github.com/clintongormley/waitron/actions/runs/43679554218),
[43712380973](https://github.com/clintongormley/waitron/actions/runs/43712380973),
[43808061319](https://github.com/clintongormley/waitron/actions/runs/43808061319) and 44021607120.
Each UI job has a 50-minute limit.

**4 December 2026.** The three cost tables used the available reports from the
[3 December](https://github.com/clintongormley/waitron/actions/runs/47040256286) and
[4 December](https://github.com/clintongormley/waitron/actions/runs/47271291162) nightlies.

**5 December 2026 (A1843).** The db table uses the 18 reports from the
[5 December nightly](https://github.com/clintongormley/waitron/actions/runs/47481990867). UI Core
keeps its six shards and its [3 December](https://github.com/clintongormley/waitron/actions/runs/47040256286)
and [4 December](https://github.com/clintongormley/waitron/actions/runs/47271291162) samples.
The UI table refresh uses the 43 available [UI-only reports](https://github.com/clintongormley/waitron/actions/runs/47495216635)
after the timer fix in #5238, keeping prior weights or byte estimates for files without a report.
Shard 34 reached 50m17s without a report. Its last progress line showed seven mutations left. The
repack used that elapsed time as a lower bound and multiplied the 12 files' former weights by 2.004,
using completed shard 43's 2,936 seconds at 8,444.5 refreshed weight. The new layout spreads those
12 files across jobs and gives `popup-helpers.ts` its own job. The 42m02s combobox range becomes two
jobs at the boundary before `filteredOptions`. The [plan's estimates](../superpowers/plans/2026-12-05-e-a1843-mutation-repack.md)
start with one observed rate per package and show how slower rates affect db and mixed UI jobs.
The 6 December nightly checked that layout.

**6 December 2026 (A1843).** The nightly lost UI job 46 at its 50-minute limit with 13 mutations
left. Its UI Core jobs passed within 13m45s. Database passed, with a slowest job of 23m57s.
The new database table uses all 20 reports from that night. At the slowest observed
rate, the heaviest mixed job in the 28-job replay projects at 19m17s. Sales and orders
each get a job. In the nightly, orders took 11m29s alone and the job holding sales with
five other files took 19m21s. [Nightly run](https://github.com/clintongormley/waitron/actions/runs/47611336218).

The UI table uses the 45 completed reports. Twelve files from cancelled job 46 get scaled
weights based on the time the job ran. The earlier `wt-menu-row.ts` weight already reflects a
timeout. The 53-job matrix gives 20 jobs to whole files and five to the icon file, with new
boundaries at `menu-pair` and `registerIcons`. The timing check for this layout is in the
[A1843 follow-up plan](../superpowers/plans/2026-12-06-e-a1843-ui-mutation-headroom.md).

In the [manual follow-up](https://github.com/clintongormley/waitron/actions/runs/47648379934), UI
jobs 44 and 12 took 44m03s and 40m07s. The next layout uses job 44's measured weights of 5,120.1
seconds for `navigation-guard.ts` and 1,671.2 for `page-language.ts` to put them on separate jobs.
The data-table range in job 12 splits before `willUpdate`. The report recorded 3,303.7 and 3,646.8
worker-seconds on either side of that boundary. The 54-job matrix has 34 ranges and 20 whole-file
jobs. In this layout, table ranges run in jobs 12 and 13, navigation runs alone in job 38, and page
language runs in job 49. Restoring the previous weights of 915.2 and 1,862.3 put both files in job 45.

**7 December 2026 (A1843).** In the [nightly](https://github.com/clintongormley/waitron/actions/runs/47753871612),
UI jobs 35 and 50 took 46m18s and 41m23s. Two other jobs took 39m57s and 39m10s. The 58-job matrix
gives floor map, row actions and popup helpers two jobs each, at their named source boundaries.
Only the eight files from old job 50 get refreshed weights from that night's reports. In the replay,
they spread across six jobs, with at most two together. The heaviest mixed job weighs 4,017.6
worker-seconds. When refreshing the weights, use `node scripts/mutation-shard.mjs ui <job> 58`
across the matrix and check that `navigation-guard.ts` stays alone and runs apart from
`page-language.ts` (jobs 41 and 53 in this replay). The next scheduled run checks elapsed times.

**14 December 2026 (A2050).** The nightly lost UI jobs at the 50-minute limit on 12, 13 and 14
December: 2, 8 and 8 jobs in runs [48934396241](https://github.com/clintongormley/waitron/actions/runs/48934396241),
[49069922051](https://github.com/clintongormley/waitron/actions/runs/49069922051) and
[49217077609](https://github.com/clintongormley/waitron/actions/runs/49217077609). On 14 December
the aggregate found 50 of the 58 reports and printed no score. The lost jobs were the first and
last icon ranges (32 and 36) and six whole-file jobs (43, 44, 45, 48, 51 and 52).

Speed: in the 12 whole-file jobs that finished on 14 December, the recorded seconds per second of
mutation (from "Initial test run succeeded" to "MutationTestExecutor Done" in each job's log)
ran from 2.105 (job 42) to 3.489 (job 41), with a median of 3.004. The layout uses 2.105, so 30 minutes of mutation is about 3,790 recorded seconds.

The table uses the recipe below over the reports of four nightlies: 10 December
([48477070043](https://github.com/clintongormley/waitron/actions/runs/48477070043), 58 reports),
12 December (56), 13 December (50) and 14 December (50). Eight files from the lost jobs have no
report on any of those nights. For each lost job, the need is its elapsed mutation time plus the
remaining time on its last Stryker progress line, converted at the median 3.004. Those eight files'
earlier weights, from the table or from their bytes where it named none, are scaled by their job's
need. `interactive.ts`, with no report and not in a lost job, keeps its earlier weight. Scaling every file of the lost jobs from 14 December alone was tried
and rejected. It gave `floor-plan-geometry.ts` 10,428 seconds, where 10 and 12 December measured
3,058 and 3,356. Across the 62 files that recorded over 200 seconds on 10 December and also on
14 December, the 14 December figure was a median 1.06 times the 10 December one.

With those weights, three files each weighed more than 30 minutes at the slowest speed:
`wt-step-sheet.ts` (4,840 seconds), `icon-button.ts` (4,462) and `floor-map-caption.ts` (4,363).
Each now has two ranges, cut at a declaration so that no mutation spans the cut: the step sheet
before `#takeOver`, the caption before `NameBeside` and the icon button before `forget`. Stryker
10.1.1's instrumenter, run locally on each file, places all of its mutations in its two ranges
(776, 641 and 59). Shares were estimated by splitting each file's weight in proportion to its
mutations' recorded durations from the latest night that measured it. The heaviest share is the
icon button's first range, at about 3,790 seconds, on the line: its cost sits in
`trackIconTooltip`, and a cut inside that function drops a mutation.

The icon file's one `registerIcons({...})` call is now two, and each of its seven ranges starts at
a named source line: the start of the file, the `MENU_ICONS` entries `menu-translations`,
`menu-remove`, `menu-cancel-publication` and `menu-clock-in`, and each `registerIcons` call. A cut
marker may span lines, so `registerIcons({` with its first entry names one call; the sharder stops
on a marker that matches no line or more than one. Stryker 10.1.1's instrumenter, run locally on
the whole file and on each range as the sharder prints it, finds 90 mutations, and the ranges hold
13, 12, 12, 12, 12, 14 and 14. Each call's object lies whole in its range. The one mutation in no
range is the `MENU_ICONS` record's own, as in the earlier layout. On 14 December the icon jobs took
101 to 117 seconds per mutation (jobs 33 and 34 measured, 32 and 36 by elapsed plus remaining time;
job 35's two took 163 each), so 14 mutations is about 24 to 27 minutes, and about 38 at job 35's rate.

The 14 December layout had 75 jobs, with 50 ranges and 25 whole-file jobs. Twenty-five is the fewest whole-file
jobs at which every one except `navigation-guard.ts`'s weighs at most 4,200 seconds: the heaviest
weighs 4,199, and 24 jobs would give 4,381. In run 49284598011 the whole-file jobs that held 3,971
to 4,503 recorded seconds took 29.5 to 36.1 minutes from start to finish.
`navigation-guard.ts` (6,127) ran alone in job 51 and `page-language.ts` ran in job 63. Data-table
lines 1001 to 1250 took 43.9 minutes as job 11 on 14 December, close to the manual run's 45-minute
pass line, so the data table now has 16 ranges, with that one cut before `#refreshPhoneRows`. That
night's report put 3,854 of the range's 7,819 recorded seconds before the cut and 3,965 after, and
instrumented locally the two new ranges hold all 399 of the old range's mutations. No other range
job took 40 minutes or more that night except the icon jobs above. At seven jobs at once, the
UI part should take about 4.6 hours or more: 1,538 job-minutes of mutation at the median speed, plus
5.5 minutes a job for setup and the coverage pass (the median across the 14 December logs from a
job's first line to "Initial test run succeeded"), spread evenly across seven runners; jobs start in
matrix order and can wait for a runner, which adds to that. This is an estimate. Manual UI-only run
[49270729226](https://github.com/clintongormley/waitron/actions/runs/49270729226), on 2cecc9eb,
before the icon file's split into two calls, checks the elapsed times of every job except the seven
icon ranges (jobs 33 to 39).

**16 December 2026 (A2061).** [UI job 41](https://github.com/clintongormley/waitron/actions/runs/49721403576/job/153272885486)
last reported 329 of 334 mutations before it timed out. Jobs 41 and 42 now divide
`wt-row-actions.ts` before `onToggle` (lines 1–351 and 352–511). Job 43 keeps lines 512–824.
In [the earlier report](https://github.com/clintongormley/waitron/actions/runs/49662863198/artifacts/16949953279),
125 mutations fell before the cut and 209 after it. None crossed it. Recorded durations totalled
4,353 and 4,280 seconds across workers. Two runtime errors had no duration.
[The unsplit job](https://github.com/clintongormley/waitron/actions/runs/49662863198/job/153033325594)
took 45 minutes 49 seconds on a branch without #6145’s tests. The 76 jobs include 51 ranges and the same 25 whole-file
groups, with `navigation-guard.ts` in job 52 and `page-language.ts` in job 64.

Manual UI-only run [49284598011](https://github.com/clintongormley/waitron/actions/runs/49284598011),
on the then 73-job layout, finished all 73 jobs, but two kinds of job ran too long. Combobox lines
1117 to 1325 took 49.3 minutes, over the 45-minute line, so that range is now two, cut before
`renderRows`: that run's report put 3,569 of its 7,670 recorded seconds before the cut and 4,100
after. Three whole-file jobs took 35 to 43 minutes because five files cost far more than the table
said: `menu-panel-placement.ts` (903 seconds in the table, 3,298 measured), `menu-sheet-last-line.ts`
(602, 2,861), `wt-data-table-heading.ts` (1,555, 2,906), `menu-sheet-styles.ts` (1,579, 2,626) and
`i18n/read-state-strings.ts` (953, 1,667). Every file that run measured now weighs the higher of its
table weight and its seconds in that run, because the table's older nights predate these files'
growth. That run printed ui's score as 89.31%, below 90; that is A2061's score gap, not this
layout's.

**UI Core, 27 December 2026 (D780).** The selection bar (`wt-selecting-header.ts`) moved to
`packages/ui-core`. A local run of the bar and `action-choice-styles.ts` with two workers took 39
minutes, for 4,391 recorded seconds. In
[the nightly before the move](https://github.com/clintongormley/waitron/actions/runs/52033209443), UI
Core's two longer `wt-dialog.ts` jobs took about 0.35 seconds for each recorded second, so the bar
whole could pass the 25-minute limit. It has two ranges, cut before `#keepFocus`: 2,359 and 1,909 of the local
run's recorded seconds, with no mutant crossing the cut. UI Core has 13 jobs: five ranges and eight
groups of whole files. The first nightly checks the elapsed times.

**UI and UI Core, 26 December 2026 (D780).** The confirm window and the files it uses moved to
`packages/ui-core`. Their weights come from a local UI Core run with two workers, because fewer tests
reach them there: `tabbable.ts` recorded 50 seconds, against 3,591 in `packages/ui`. That run took
22m32s for `wt-dialog.ts`, which now has three ranges. UI Core has 11 jobs: those three and eight
groups of whole files. UI has 68 jobs: 45 ranges and the same 23 groups. How many jobs run at once
is unchanged. The first nightly checks the elapsed times.
`packages/ui-core/test/stryker-dry-run-settle.ts` is the same hold as UI's, described below, and
`packages/ui-core/stryker.config.json` sets the same 15-minute `dryRunTimeoutMinutes`.

**UI and UI Core, 24 December 2026 (D772).** UI Core checks the whole icon button file once. UI has 51 ranges and 23 groups of whole files. The five moved files use initial estimates from a local UI Core run with four runners. Both packages keep a floor of 90 on the merged score.

**UI, 23 December 2026 (A2316).** [Run 51210773704](https://github.com/clintongormley/waitron/actions/runs/51210773704)
lost jobs 52 and 69 twice at 50 minutes. At the time, the 76 jobs divided into 53 ranges and 23 groups of
whole files. Cutting navigation before `private read(` gave jobs 50 and 51 the same 246 mutations
as the whole file in Stryker 10.1.1 (60 and 186). The [22 December reports](https://github.com/clintongormley/waitron/actions/runs/50977667985)
gave those ranges 3,634 and 2,984 seconds of recorded work.

The whole files use 22 December timings, with 23 December samples for files that changed between
runs. Job 69 had no report. Only `i18n/search.ts` changed in that group (#6780). A focused run
marked 26 of its 36 mutations static. Its weight of 6,618.2 borrows the old navigation weight
from 22 December to put search alone in job 54 until it has a new measurement. The other groups
weighed up to about 5,100 seconds in a local replay, including estimates for unmeasured files.
Those sums measure work across workers, not elapsed time.

**Refreshing the browser tables.** Download available reports from several runs into separate
folders. Set `pkg` to `ui` or `ui-core` in the recipe you run from the repository root. Download
with `gh run download <run id> -p "mutation-report-$pkg-shard-*" -D <scratch>/<run id>`.
Sum each file's tested mutation durations within each run, then take the median of those sums
across runs. These weights rank files for packing. A file with no sample keeps its weight from the
table, and a file the table does not name uses the byte fallback. Files that run in dedicated
ranges are packed separately. Use the db-calibrated `scripts/mutation-costs.mjs` only for db. For ui,
then replay the layout with `node scripts/mutation-shard.mjs ui <job> <total>` for every job, where
`<total>` is the length of the `mutation-ui` caller's `shards` list in
`.github/workflows/mutation.yml`, and check that the two ranges of `navigation-guard.ts`
each run alone. Keep the 6,618.2 weight for `i18n/search.ts` until you have a complete
report from after #6780. Check its time before packing other files with it.

```js
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { HEAVY_FILES, packageSelection } from "./scripts/mutation-shard.mjs";
const pkg = "ui";
const selected = new Set(packageSelection(pkg).paths);
const skip = ["NoCoverage", "Ignored", "CompileError", "RuntimeError"];
const samples = {};
for (const run of readdirSync("<scratch>")) {
  const seconds = {};
  for (const shard of readdirSync(`<scratch>/${run}`)) {
    const file = `<scratch>/${run}/${shard}/mutation.json`;
    if (!shard.startsWith(`mutation-report-${pkg}-shard-`) || !existsSync(file)) continue;
    for (const [path, f] of Object.entries(JSON.parse(readFileSync(file)).files)) {
      if (!selected.has(path) || Object.hasOwn(HEAVY_FILES[pkg], path)) continue;
      const tested = f.mutants.filter((m) => !skip.includes(m.status));
      seconds[path] = (seconds[path] ?? 0) + tested.reduce((sum, m) => sum + m.duration, 0) / 1000;
    }
  }
  for (const [path, s] of Object.entries(seconds)) (samples[path] ??= []).push(s);
}
const median = (values) => {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
const table = `packages/${pkg}/mutation-costs.json`;
const previous = existsSync(table) ? JSON.parse(readFileSync(table, "utf8")) : {};
const kept = Object.entries(previous).filter(([path]) =>
  selected.has(path) && !Object.hasOwn(HEAVY_FILES[pkg], path) && !Object.hasOwn(samples, path));
const measured = Object.keys(samples)
  .map((path) => [path, Math.max(0.1, Math.round(median(samples[path]) * 10) / 10)]);
const costs = Object.fromEntries([...measured, ...kept].sort(([a], [b]) => (a < b ? -1 : 1)));
writeFileSync(table, JSON.stringify(costs, null, 2) + "\n");
```

The cost-table guards check each table's existence, positive weights and current mutation paths,
not freshness or the weight formula.

**ui, 19 November 2026.** Scheduled run [44462750256](https://github.com/clintongormley/waitron/actions/runs/44462750256)
cancelled `mutation-ui` shard 26 at its 50-minute limit with 974 of its 985 mutants tested, and
uploaded no report for it. Its log carries Stryker's warning that 86 static mutants (9% of the
total) would take an estimated 90% of the time; the same shard, which held `src/tabbable.ts` each
night, warned of 38 (71%) on 17 November and 84 (92%) on 18 November. Stryker marks a mutant static
when its code runs while no test is current, and does not narrow a static mutant's run to the tests
that reached it; a frame or timer callback a browser test leaves behind can run in that gap.
`src/tabbable.ts` had 0 of its 61 mutants static in hand-started run
[44039833658](https://github.com/clintongormley/waitron/actions/runs/44039833658) of 17 November
and 37 in scheduled run [44241780388](https://github.com/clintongormley/waitron/actions/runs/44241780388)
of 18 November. `packages/ui/test/stryker-dry-run-settle.ts` holds each test open until its own
next frame and task have run, during Stryker's coverage run only: in a local probe of 40 tests that
each leave such callbacks, 22 of `src/tabbable.ts`'s mutants were static without it and none with
it. Mutants in code that runs only when a module loads stay static. The cost: a callback that runs
by the test's next frame and task is now credited to the test that left it, so a mutant whose
effect only a LATER test checks is no longer run against that later test (a two-test probe turned
two killed mutants into survivors). The hold made the coverage run of shard 30 in hand-started run
[44492844528](https://github.com/clintongormley/waitron/actions/runs/44492844528) exceed Stryker's
5-minute default for that run (`Initial test run timed out!`), so `packages/ui/stryker.config.json`
sets `dryRunTimeoutMinutes` to 15, as `packages/db` sets 20; the 50-minute job limit is unchanged.

**ui, 24 November 2026.** Scheduled run [45330866483](https://github.com/clintongormley/waitron/actions/runs/45330866483)
cancelled `mutation-ui` shard 30 at its 50-minute limit. The shard held `src/components/wt-icon.ts`,
to which #4135 and #4173 added 53 icon drawings, registered when the module loads; the shard's log
reported 75 static mutants, and its survivors rose from 26 to 51 before it was cancelled. Only five
of the icons were named by any ui test: with the other 48 drawings blanked, the whole ui suite still
passed. `src/components/wt-icon.test.ts` now draws every icon in `MENU_ICONS` by name, as
`src/floor-chips.test.ts` does for the floor cues, and pins the record's names, so an icon added to
`MENU_ICONS` without a case fails it. The `menu-retry` blank-drawing mutant stays static: in a
focused Stryker run during the branch's review, it was killed after 54 of 81 tests with the new file
and survived all 28 without it. Whether shard 30 now
finishes inside its 50-minute limit was not measured before landing.

**ui, 24 November 2026, later.** Hand-started run [45345330126](https://github.com/clintongormley/waitron/actions/runs/45345330126)
(head 8ce59dc1ce, with the new icon tests) still cancelled `mutation-ui` shard 30 at its 50-minute
limit; its log reported 72 static mutants, and `wt-icon.ts`'s 53 drawings and the record holding them
account for about 54. So `wt-icon.ts` is now a `HEAVY_FILES` entry
in two line ranges, cut between two drawings, and that layout used 32 shards so the whole files kept six.
The record itself spans both ranges, so its one mutant is in neither. Whether the new shards finish
inside the limit has not yet been measured.

**ui, 27 November 2026 (A1618).** Jobs 27 and 31 reached the 50-minute limit in
[run 45962184332](https://github.com/clintongormley/waitron/actions/runs/45962184332). Refreshing
the table from its 30 reports and the complete reports from
[45943691418](https://github.com/clintongormley/waitron/actions/runs/45943691418) and
[45786406477](https://github.com/clintongormley/waitron/actions/runs/45786406477) let 11 whole-file
jobs replace six. On the same source tree, scoring the old job assignments with the refreshed
weights gives a peak of 8,231 summed seconds. Repacking with the refreshed weights gives a peak
of 6,181 across six jobs and 3,535 across 11 jobs. Eleven is the fewest whole-file jobs at which
the floor map sets the peak on its own. These sums rank work. The manual workflow run measures
elapsed time.

The 39 jobs include 14 data-table ranges, up from 12. The Stryker 10.1.1 instrumenter on the
3,500-line source emits 3,080 mutations for the whole file, 3,057 across 12 ranges and 3,063
across 14. The new boundaries recover 20 and drop 14. Replaying matched report durations put the
heaviest of the new ranges at 5,478–6,154 summed seconds across the three runs, compared with
7,062–8,313 in their old jobs. The workflow still allows 50 minutes per shard and requires a
combined score of at least 90%.

**ui, 2 December 2026 (A1790).** Both attempts of [run 46830815643](https://github.com/clintongormley/waitron/actions/runs/46830815643)
reached the 50-minute limit on the last combobox range. The workflow splits that range before
`triggerLabelledBy`, keeping the previous three ranges. The two icon jobs took 45.7 and 47.9 minutes
on the first attempt, so the workflow gives the icon file three ranges. Stryker 10.1.1 emitted 211
and 140 mutations in the new combobox jobs, and 23, 27 and 24 in the new icon jobs. Comparing their
locations, mutators and replacements accounted for all 351 combobox and 74 icon mutations from the
old jobs. The matrix grows from 39 to 41 jobs. The other 36 jobs keep their targets and those after
a split are renumbered.

**ui, 3 December 2026 (A1824).** Shard 32 in [run 47040256286](https://github.com/clintongormley/waitron/actions/runs/47040256286)
reached the job limit with 1,461 of 1,476 mutations tested. The cost table now uses the reports from
that run's 40 completed jobs and the complete reports from runs `46814756189` and `46888748669`.
It adds 25 weights and updates 86. Two weights are provisional. The `wt-row-actions.ts` weight
of 5,149 scales its larger recorded total of 4,407.8 seconds by 674/577 for the new mutation count.
The `menu-panel-placement.ts` weight of 1,734 applies the same cost per mutation to its 227
mutations. Replace those estimates with reports that cover the new versions when available.
The repack separates row actions and menu placement across 41 jobs with the same 30 line ranges.
The failed run's other reports and the 228 survivors logged by shard 32 bound its possible score
at 89.79%. The aggregate still requires 90%.

**Why (A1309).** The nightly run 41392057587 (2026-11-02) failed: `mutation-db (10)` was cancelled
by its 25-minute job limit at 390 of 391 mutants. Two things lay behind it.

- **Bytes do not predict cost, and the byte split reshuffles every night.** The files of every
  shard outside the three `sales.ts` ranges changed between each of the three nightly runs of 2026-10-31 to 2026-11-02 (41171151689, 41275572381,
  41392057587), because the split follows the files' sizes, which changed between the nights' trees. The shard holding
  `src/backup-evidence.ts` (13 KB, about 530 mutants) spent 1,042, 1,159 and 1,258 s mutating on
  those nights, a 20- to 24-minute job.
- **Mutants that change nothing, covered by the whole suite.** `useVenueDb`'s per-test reset in
  `src/testing/venue-db.ts` was guarded by `resetPerTest && db !== undefined && resetPlan !==
  undefined`, and the plan is only ever set when the other two hold, so most mutants of that
  condition change nothing. Each one runs every test that reaches it (1,265 or 652 in the reports)
  and on CI's runners some ran to Stryker's per-mutant timeout: the three timeouts in that file on
  2026-10-31 and 2026-11-01 were all on that line. A947 slice 3a (#2371) added the same condition
  for `node.db`. Locally (`pnpm exec stryker run --mutate "src/testing/venue-db.ts:213-216"
  --concurrency 6 --force` on `main` at cbbec7ff2b), the two lines made 18 mutants: 8 killed,
  7 survived and 3 timed out, the ten that survived or timed out all of the no-effect kind. The
  failed shard had six timeouts by its 64th mutant. Its report was never written, so which six is
  not known.

**The fix.** The reset now keeps each file's handle and plan together and checks only that, so
every mutant of the check changes what a test sees. The same local run over the two new lines
(`--mutate "src/testing/venue-db.ts:219-220"`) made 6 mutants, all killed, each after 18 to 276
tests; its mutation phase took 24 s, against 3 min 27 s for the old lines.

**The cost model.** Each tested mutant in a Stryker report CI writes carries `duration`, which the
report schema (`mutation-testing-report-schema` 3.8.4) describes as "The net time it took to test
this mutant in milliseconds … without overhead from the mutation testing framework" (the key list
of run 42356693258's shard 6 report: `id, mutatorName, replacement, statusReason, status, static,
coveredBy, location, testsCompleted, duration, killedBy`). `scripts/mutation-costs.mjs` charges
every mutant but a `NoCoverage`, `Ignored`, `CompileError` or `RuntimeError` one 0.3585 times its
`duration` in seconds plus 0.1222 s, and a timed-out mutant 82.2 s more. Those two charges are a
least-squares fit, over all 26 db shards of `main`'s nightly run 42356693258 and PR-head run
42351739804 (the same `packages/db` tree), of each shard's mutation phase (from "Initial test run
succeeded" to "MutationTestExecutor Done" in the job log, less 82.2 s per timeout) against its
mutants' summed durations and count: root-mean-square error 42.6 s, worst shard 132 s. A timed-out
mutant's `duration` is short (751 to 27,834 ms in those reports), not the wait it cost, so the
timeout charge stays the 82.2 s of A1309's fit over the nights of 2026-10-31 to 2026-11-02; only
three mutants timed out, the same three in each run, too few to refit it.

The model this replaced charged a fixed amount per mutant and per covering test file, on the false
premise that a report records no time per mutant. It estimated every one of run 42356693258's ten
whole-file shards at about 746 s while they spent 448 to 1,240 s mutating (shard 6's job took
23.1 min of its 25), and rebuilding its table from both runs gave a byte-identical table: mutant
outcomes did not change between runs, so it had nothing to learn from.

Same-file mutation time varies a lot from run to run (shard 4: 448 s and 768 s; shard 8: 1,170 and
824), which is why the table takes each file's median over the reports given. Summing the table then
built from both runs over each of those whole-file shards' files, the mutation phase measured in
either run was 0.70 to 1.24 times the estimate, at most about 211 s off. The original table was built from nightly runs 43159064593 and 42963449689.
Before the 13 November whole-file change it packed ten whole-file shards at about 980 estimated
seconds each, alongside the three dedicated sales ranges. At seven whole-file shards
(ten in all), dispatched run 42344158863 had whole-file shards 4, 8, 9 and 10 cancelled at the
25-minute limit.

**13 November whole-file packing.** The three dedicated `sales.ts` ranges are removed.
Its cost entry is 397.2 seconds: each original table run's three range costs were summed, then
the median of the two totals was rounded to one decimal. The six inputs are 70.2800, 160.6283
and 101.4127 seconds in run 43159064593, and 58.9374, 218.9710 and 184.2398 in run 42963449689.
These older range reports omit boundary-spanning mutants; their sum is a model input, not a
measurement of a whole-file run. At that point, every other cost-table entry remained unchanged.

**15 November refresh.** Scheduled run `43679554218` cancelled db shard 9 at its
25-minute job limit, after 839 of 848 mutants. That refresh's weights used the medians
from run `43679554218`'s twelve completed reports and all thirteen reports of successful run
`43559793352`; both runs follow the whole-file change. The failed shard supplied
no cost samples, so its files used the preceding run's samples only;
`src/schema/menu/index.ts` had no sample under its current name and used the
byte fallback. The failed shard's phase had already run 1,350.217 seconds against
816.708 newly estimated seconds (at least 1.653 times). That repacking spread those
files over ten shards but did not explain that slowdown; roughly 716 estimated
seconds per shard is not a measured finishing time.

**21 November refresh.** Scheduled run `44869195665` cancelled db shard 11 at its 25-minute
job limit, after 1,044 of 1,053 mutants; its shards 3 and 10 took 23 min 56 s and 24 min 34 s
of job time and shard 2 took 7 min 38 s. Thirteen selected files had no entry in the table and
were weighed by bytes. The table now takes each file's median over the twelve completed reports
of that run and all thirteen reports of each of scheduled runs `44678716690` and
`44462750256`, and names every selected file. Replaying run `44869195665`'s own modelled file
seconds over the new packing gives about 828 seconds for its slowest shard (new shard 2),
against 1,210 for the old packing's shard 10, the slowest with a report in that run (cancelled
shard 11 left none); the replay counts only files with a report in that run. 828 modelled
seconds is not a measured finishing time: the old shard 10's 1,210 took 24 min 34 s.
Dispatched run `44875671062`, on this table over main at `3682c7536b`, finished all 13 db
shards; the slowest, shard 6, took 21 min 03 s of job time, and the fastest, shard 1, 9 min 33 s.

**21 November, the reset's own limit and sixteen shards.** The mutant that empties the timer-turn wait at the end of `useVenueDb`'s `afterEach`
(`src/testing/venue-db.ts`) is killed only by that hook's time limit. On 21 November, on a Mac,
`pnpm exec stryker run --mutate "src/testing/venue-db.ts:223-223" --force --concurrency 4` in
`packages/db` reported it Killed after 120,011 ms under the package's `hookTimeout`; with the hook
given its own 30-second limit, the same command on line 226 (where the wait had moved) reported it
Killed after 30,005 ms. The mutation phase took about 122 s, then about 32 s.
On 21 November db moved from 13 to 16 shards, its 25-minute limit unchanged: over the same files,
the slowest shard took 21 min 03 s of job time in run `44875671062` and 25 min 03 s in run
`44878081202` (shard 10, cancelled after uploading its complete report). Between those two runs
each shard's job time changed by between −21% (shard 2, 15 min 13 s to 11 min 59 s) and +72%
(shard 1, 9 min 33 s to 16 min 25 s), and the 13 shards averaged 15.1 and 16.5 minutes (job
start to finish, from the Actions API's job times).

**Refreshing the table.** Use reports only from runs after the 13 November whole-file change. Earlier runs
split `sales.ts` into three reports, and `costTable` no longer excludes it: feeding those reports
would take the median of partial costs and understate the file's cost. The builder refuses a
line-range report for a currently selected whole file, naming it and directing you to post-change
reports; current UI ranges remain accepted. When a db shard drifts towards its limit, after
`packages/db` gains files
(a file the table does not name is weighed by its bytes), or after a change like A1309's that removes timed-out
mutants:

```bash
gh run download <nightly run> -p 'mutation-report-db-shard-*' -D <scratch dir>
node scripts/mutation-costs.mjs db packages/db/mutation-costs.json <scratch dir>/*/mutation.json
```

Several runs can be given at once; download each into a separate scratch directory
and pass all their report paths to the builder. Each file takes its median. A report made locally can be given
too, cut as below, but its durations and timeouts were measured on that machine, not CI's runners,
and each timeout weighs 82.2 s. Before using one from a run
that followed another in the same checkout, keep only the files its own `config.mutate` names:
Stryker's incremental file carries the earlier run's files into the later report.

A1309's job logs, reports, fit and replay are in `/Users/clintongormley/waitron-campaign-b/a1309/`,
and the two runs' reports, job-log timings and fit in
`/Users/clintongormley/waitron-campaign/a760-p3f/`, both outside the repository.

**Limits.** The model is a fit over two runs of one tree, not a measurement of any one file; its
timeout charge comes from three older nights; and a shard's mutation time on the same files differed
by up to about 1.8 times between the two runs. The guard in
`scripts/mutation-shard.test.mjs` checks only that db's table exists, holds positive seconds for
unsplit `src/` files and names only files db's Stryker config still mutates, never that it is fresh. Nothing guards against another condition, in code
that every test runs, that its own guard already implies.

## Fiscal coverage uses four file shards

Fiscal-verifactu runs its Node and Chromium projects in four file shards, followed by
`test-fiscal-verifactu-merge`. Each shard builds the self-contained custody tool, collects
coverage without enforcing partial thresholds and uploads a required blob. The merge uses
`scripts/vitest-shard-coverage-merge.mjs` and enforces the package's unchanged thresholds.
The aggregate `ci` check refuses a skipped merge when fiscal coverage was selected.

To reproduce the split locally, first run
`pnpm --filter @waitron/fiscal-verifactu test:build-custodian`, then run
`pnpm --filter @waitron/fiscal-verifactu test:shard --shard=1/4 --outputFile=.vitest-reports/blob-1.json`
for shard numbers 1 through 4. Finish with `pnpm --filter @waitron/fiscal-verifactu test:merge`.
Do not overlap coverage runs in the same checkout; they share report files.

A1041's baseline was main run
[40026899167](https://github.com/clintongormley/waitron/actions/runs/40026899167/job/120665480624):
396 seconds for the job, 321 seconds for its test step, with 196 files and 4,197 tests passing.
The 29 browser files accounted for 92.790 file-seconds and the slowest Node file for 61.449.
File-seconds include overlapping execution and do not sum to wall time.
Main run [40022785909](https://github.com/clintongormley/waitron/actions/runs/40022785909/job/120651571663)
reached the 420-second command deadline. The split retains the four-worker outer
cap, sequential browser files, project ordering and 420-second command deadline.
The four-minute target concerns the whole job.

The workflow guards in `scripts/ci-workflow.test.mjs` read workflow and manifest text;
they do not establish runtime or coverage completeness. Use the shard and merge results
on the actual CI head to check those.

## CI job layout and scheduling

### Full verification measures coverage

For nightly, manual and release full verification, check the selected head’s coverage results.
PR runs use the scoped mode described above; ordinary main pushes run quick checks without package tests. Run `pnpm --filter <pkg> test:coverage`
locally when investigating a failure. There is no single `test`
job: `.github/workflows/ci.yml` runs `test-heavy` (`packages/db`) and `test-server`
(`apps/server`) as three-way (one job on pull requests) and twenty-four-way file shards, each with a full-run `-merge` job that enforces the thresholds on
the merged blob (#216) — the files that need either downloaded binary (the stream loop and pause tests, the S3 rehearsal
scenarios, the rehearsal's send gate and interrupt suites, the S3 test server's suite, the spare's
store suite, the two-box joining test and the practice spare's takeover) run in `test-server-stream` instead, whose
blob joins the same merge. `test-dashboard`, `test-venue-service` and `test-till` use seven-way (six on pull requests), four-way and
twelve-way file shards in the same pattern, each with its own `-merge` job, so those three packages'
coverage bars are enforced in the merge job, not in a shard. Dashboard’s seventh shard runs on
GitHub’s runners. The workflow caps server assignments at six with `"server":6` in the
Dashboard row and `matrix.shard <= 6` in the runner selection. Once you verify that Waitron
Cloud accepts the seventh job name, remove both limits together and update the admitted
names and routing checks in `scripts/ci-workflow.test.mjs`.

Then the
dedicated mixed database/browser jobs (`test-bookings`, `test-media`, `test-payments-stripe`,
`test-payments-sumup`, `test-adjustments`, `test-staffing`), the dedicated Node coverage jobs
(`test-identity`, `test-workforce`), the unsharded browser jobs (`test-ui`, `test-setup`) and
`test-light-a` / `test-light-b` for everything else (bins in `scripts/changed-scope.mjs`). Server, dashboard and till use measured-duration packing (see
[Package duration tables](#package-duration-tables)); packing cannot divide a slow file, and `N` must never exceed a
package's test-file count (guard: "run no more shards than the package has test files" in
`scripts/ci-workflow.test.mjs`, weaker than its name — it counts files named `*.test.ts`, not what
the Vitest config includes).

The three browser packages were sharded because no CI test job should run past about four minutes
(owner, 2026-10-09); on main they took 510 s (dashboard), 469 s (venue service) and 294 s (till) on
average. A merge job installs no browser: `--merge-reports` runs no test. Measured 2026-10-09 on
apps/till, locally: `pnpm --filter "@waitron/till" test:shard --shard=1/2
--outputFile=.vitest-reports/blob-1.json` (112 files) and `--shard=2/2 …blob-2.json` (111 files)
read 81.54% and 86.63% statements alone; `PLAYWRIGHT_BROWSERS_PATH=<empty folder> pnpm --filter
"@waitron/till" test:merge` exited 0 with 223 files, 6,328 tests and 98.03 / 95.46 / 98.97 / 99.38
(statements / branches / functions / lines), the same as an unsharded `test:coverage`. The control,
one till test file run under the same empty folder, failed with "Executable doesn't exist".
(See [the Till’s twelve CI groups](#till-ci-group-count) below.)

The three browser packages' `test:merge` names a coverage provider of its own,
`scripts/vitest-shard-coverage-merge.mjs`: v8's, with only the merge changed. On Vitest 4.1.11 a
shard adds each `coverage.include` file it never loaded as an untested copy built by the server-side
transform, and for some functions that copy's end position differs from the browser-loaded one, so
a plain merge keeps both and the untested one is never hit. The error only ever LOWERS coverage.
The wrapper drops a file's untested copies wherever a shard loaded it, and keeps one, at zero, where
none did. Measured 2026-10-09 on `packages/venue-service`, four `test:shard` blobs: `pnpm test:merge`
exited 0 at 98.38 / 95.16 / 99.32 / 99.2, every count equal to an unsharded `pnpm test:coverage`;
`pnpm exec vitest --merge-reports .vitest-reports --coverage` exited 1 at 98.09 / 95.16 / 97.44 /
99.2 (functions 2,635 of 2,704 against 2,635 of 2,653). A throwaway source file no test loaded
appeared in the wrapper's json report with every count zero. On `apps/till`'s two blobs (2026-10-09,
before A929 made them seven) the plain merge and the wrapper printed the same counts. On a Vitest upgrade, run a plain merge over a
browser package's blobs: if it gives the unsharded totals, delete the wrapper.

On Vitest 5.1.2 (2026-12-20), the second four-shard comparison on `packages/venue-service`
matched the unsharded JSON summary for every file with the wrapper. A plain merge of those same
blobs counted 16,995 statements instead of 16,994 and 13,596 branches instead of 13,594.
The extra counts came from `venue-operations-loader.ts`. The untested copy ended a statement
one line earlier and gave different end columns for a conditional. The first wrapped comparison
differed from the unsharded report in three files for reasons we did not establish.

### Shared's set-menu time limits are checked only without coverage

`checkOrdinaryTiming` in `packages/shared/src/set-menu-fit.fixtures.ts` skips the check it is given
when the Vitest worker's settings have coverage on. `set-menu-fit.bound.test.ts` and one case in
`set-menu-grouping.test.ts` pass it only their time checks, so their result checks run either way.
The limits are 500 ms of elapsed time in `set-menu-fit.bound.test.ts`, 1,000 ms for one of its cases,
and 500 ms of processor time in `set-menu-grouping.test.ts`. The nightly and other full runs record
coverage, so they do not check these limits. A pull request that selects shared does, because CI
runs it with `--coverage.enabled=false`. Nothing guards this.

On the nightly of 25 November 2026, `test-light-a` in run 45532039292 failed on the
`set-menu-grouping.test.ts` case with "expected 679526 to be less than 500000", in microseconds of
processor time; #4295 added the helper. On the nightly of 17 December 2026, `test-light-a` in run
49957775801 failed on `set-menu-fit.bound.test.ts` with "fit seed 7: expected 520.1955130000001 to be
less than 500". On a Mac on 26 December 2026, the ten cases that each fit and refit a table took
59–85 ms without coverage and 248–326 ms with it in one run, and 66–106 ms and 244–405 ms in another.

The 25-diner D16 case in `set-menu-grouping.test.ts` has a separate timeout. It gets 60 seconds
when Vitest records coverage or runs in a Stryker worker, including the initial run. Otherwise it
gets 15 seconds, as does the other row in both modes. The price, saved menu IDs and limit of 350
solves for 25 diners are checked in every mode.

On 27 December 2026, shared shard 4 in run 52171340169 (attempt 1) timed out on that case
at 15 seconds. With the 34 files from `node scripts/mutation-shard.mjs shared 4 7` at
`dd5f1bba2e`, Stryker's initial run on `cb74083025` timed out at 15 seconds before the change
and passed 1,412 tests with it (`--dryRunOnly --concurrency 2`).

### One package's failure does not hide the others' results

A CI step that runs several packages' tests in one `pnpm` command passes `--no-bail`: the UI shard
and both light shards. Without it pnpm stops at the first package that fails. On 23 and 25 December
2026, `payments` fell under its coverage bar in `test-light-a` (runs 51226283076 and 51707955542).
Shared was part-way through its files, store had only just been started and stream had not started,
so neither log has a final result for any of the three.

Measured on 26 December 2026 with pnpm 9.15.0, in a scratch workspace of three packages whose first
one fails, with the light shards' `--no-sort --workspace-concurrency=2`. Without `--no-bail`, the
other two started and neither finished; with it, both finished. The command exited 1 each time,
directly and through `scripts/run-with-deadline.mjs`. With all three passing, `--no-bail` exited 0.

The time limits are unchanged: after a failure the step still runs the packages a passing run would.
Guard: "runs every selected package's tests after one package fails" in
`scripts/ci-workflow.test.mjs`, weaker than its name: it reads the workflow's text and sees only
commands with `"$@"` and the script name on one line. It accepts `--no-bail` before or after
`"$@"`, but not after the script name, where pnpm passes it to the script.

### A file-only Vitest list does not apply shard selection

Measured on Vitest 4.1.11, 2026-10-20: `pnpm --filter @waitron/server exec vitest list
--filesOnly --shard=1/11 --json=<output>` with CI's server exclusions returned all 852 files.
Every index through 11 returned that same full inventory. Its successful exit is not evidence
that a file belongs to that shard.

For the A679 split check, the installed `BaseSequencer.shard` ran over that actual inventory,
using the package root and CI's 11-shard count. Its outputs covered every file once, with 77 or
78 files per shard. Removing the three added files put the original recovery-host file in shard
9, matching CI run `39344124324`. Repeating with the CI checkout root kept the new assignment.
That selector experiment establishes file placement, not test success or runtime in CI.
(Since A938, 2026-10-21, the server no longer uses `BaseSequencer.shard`: see "The server's shards:
sixteen, packed by measured duration" below.)

### Every package test job prints which file is running

Every `Run the … shard` step, and the stream tests' step, adds the reporter
`scripts/vitest-file-progress.mjs`. It prints a `[file-progress] start` line when a test file is
handed to a worker, an `end` line with its result and how long it took, and every 60 seconds a
`still running:` line for each file not yet finished. Vitest's default reporter, off a terminal,
names a file only when it finishes, so a job that hangs says nothing about where: on 2026-10-09
`test-dashboard` in PR #1474's run 37932573955 printed its last finished file at 13:01:18 and then
nothing until the job was cancelled at 13:04:44, about 13m47s after it started. Its cause was not
established. In browser mode a file's `start` line means it was handed
to a browser worker, which happens in batches, so it can come before the file is loaded. A
`test:coverage` command passes `--reporter=default` beside it, because a lone `--reporter` replaces
the default one; `test:shard` already names `default` and `blob`. Guard: the file-progress case in
`scripts/ci-workflow.test.mjs`, weaker than its name — it reads `ci.yml` as text, and finds a test
command only in a `Run the … shard` step or the stream step.

In a browser project the same reporter also attaches Chrome's debugger to each test page it finds when a file starts, and leaves it attached; see "A browser file silent past its time limits gets a stack sample" below.

A file whose `end` line comes more than 90 seconds after its `start` line also gets a GitHub
warning annotation (`::warning title=Slow test file::`), because one file that long holds up its
shard (see "Every CI test job should finish in about 4 minutes" below). In browser mode that time can
include waiting to be loaded (above). It warns and never fails the job.

### Trace selected cases and browser calls when a file list cannot locate a stall

Set `WAITRON_TEST_TRACE_FILES` to comma-separated paths relative to the package,
matching the reporter's file names exactly. Selected files emit `[file-progress]
detail` JSON lines at collection completion, case start/end and hook start/end.
Each detail line includes the file, phase and monotonic timestamp. The file label
includes the project when it has a name. Case lines name the test; hook lines name
their test or suite when one is available, so a whole-file hook may have no name.
Names are JSON-escaped so an embedded newline cannot masquerade as another
file-progress line. An unset or empty selector emits no detail lines. Existing file
start/end lines still feed the outer deadline's unfinished-file report.

The dashboard shard selects A1230's three unfinished files and sets `DEBUG=pw:api`
for Playwright's API log. The Till job traces all `till-app-parties*` files, line detail, wide order screen
and the unsaved refund dialog and enables the same browser-call log. The GitHub-hosted group
containing the wide order-screen file also logs Vitest viewport requests and replies. The
watcher kept tracing on when relaying the owner’s nine-group choice on 4 December 2026.
If a stall recurs, retain
the failed step log and the unfinished-file and process reports. The earlier cases and run links
are in the [A1027 investigation record](https://github.com/clintongormley/waitron/blob/21c18907856acbd8f153f3d6050198b5e42578c0/docs/backlog/ci.md#the-till-shards-blocked-operation-is-unknown-a1027).
Read the last event for each file alongside the last browser call before
assigning a cause. A hook that
throws can emit `hook-start` without `hook-end`. Check later events before treating
that unmatched start as a stall: in the native Vitest fixture used for the
31 October 2026 retrospective review, the throwing `beforeEach` was followed by
`afterEach` and a failed `case-end`. A1230's historical CI wait remains unknown;
see the [open investigation](../backlog/ci.md#a1230-dashboard-shard-1s-blocked-operation-is-unknown).

Run `pnpm exec vitest run scripts/vitest-file-progress.test.mjs` for selector,
collection, case and hook output checks. Existing reporter checks retain the
ordinary file lines, timer behavior and slow-file annotations.

On 30 October 2026, the dashboard's shard-1 coverage command passed 130 files and
3,327 cases locally before these diagnostics (104.55 seconds) and with them
(72.80 seconds). The detailed log was 3.24 MB and contained 138 case starts,
138 case completions and matching hook starts/ends for the three selected files.
This sequential pair does not isolate diagnostic overhead. A separate real Vitest
fixture blocked in beforeEach; its log named that hook and case before the
five-second outer deadline returned 124. Disposable-copy controls removing
collection output, hook-start output and selector enforcement failed two, five
and five reporter checks respectively; the restored reporter passed all 27.

### A browser file silent past its time limits gets a stack sample

This runs whether or not `WAITRON_TEST_TRACE_FILES` is set. In a browser project,
`scripts/vitest-file-progress.mjs` attaches Chrome's debugger (a Playwright CDP
session) to each test page as files start, and leaves it attached for the rest of
the run. It records, for every file, when the file last reported anything: its start,
its collection, a case starting or ending, or a hook starting or ending. Every 5
seconds it looks for files that have been silent for longer than 60 seconds plus, for the
running case that allows longest, its own `timeout` (or, with none, the project's
`testTimeout`) and the project's `hookTimeout`, once for each try its `retry` and `repeats`
allow; with no case running, the project's `testTimeout` and `hookTimeout`. A timeout
missing from the configuration adds nothing to that sum. The sum does not count a timeout
argument given to a hook or to an `onTestFinished` or `onTestFailed` callback (Vitest 4.1.12
hands the reporter's `onHookStart` only the hook's name and entity, and the callbacks report
nothing), a second such callback (they run one after another with no event between them),
several hooks of one kind registered in one suite (Vitest reports one start and one end for
them all), an `aroundEach` or `aroundAll` hook (no report at all), or a retry's delay; only the
60-second margin covers those. A running case's timeout, the project's `hookTimeout`, or, while
no case is running, the project's `testTimeout`, of 0 or less or `Infinity` (a case's `Infinity`
arrives from a browser project as `null`), means Vitest's timer sets no limit, so the file is not
paused while that holds; the first time it is skipped for this reason it gets one `stack:` line saying
`what is running may have no time limit (0 or less, or Infinity), so its page is not paused now`.
How long a file
has run overall is not the trigger: a healthy file can run for minutes.
For each such file, it pauses every page with a frame whose address contains the file's path
and prints `[file-progress] stack:` lines. A file no page shows yet gets one line
saying so and is looked for again at each later check; once a page shows it, it is
sampled, and never again. Each sampled page gives one of these:

- `its page was running JavaScript:` followed by up to 30
  `at <function> <url>:<line>:<column>` lines: where the page's JavaScript was when
  it paused. That is not necessarily the code holding the test up (see the timer
  experiment below). The positions are in the code the browser was served, after
  Vite's transform, so they can differ from the source file's lines.
- `no JavaScript paused within 3s and the page answers`: no pause arrived within 3
  seconds, and the page answered `Debugger.disable`, `Debugger.enable` and a one-line
  evaluation (`Runtime.evaluate` of `0`), all within 2 seconds.
- `no JavaScript paused within 3s and the page did not answer in 2s`: neither came
  back.
- `the pause request was refused (<message>); the page answers`, or the same ending
  `the page did not answer in 2s`: the debugger refused the pause, so the line says
  nothing about what JavaScript was doing.

A file in a project with no browser gets no `stack:` line. A failure to attach, or
an error while sampling, is printed as a `stack:` line rather than thrown.

Every pause is resumed, including one that arrives after the sample stopped
waiting. When no pause arrives within 3 seconds, the reporter also sends
`Debugger.disable` then `Debugger.enable` to that page before the one-line
evaluation, so a pause still waiting cannot stop a later test's script. The protocol describes `Debugger.pause` as "Stops on the next JavaScript
statement." (`js_protocol.json` in the ChromeDevTools devtools-protocol repository,
and playwright-core 1.64.1's `types/protocol.d.ts`). On 1 November 2026, a Node
script drove headless Chromium through Playwright against a page with no scripts
of its own: it sent `Debugger.pause`, waited 3 seconds, then ran `page.evaluate` returning 42. With
nothing resuming pauses, no pause event came during the 3 seconds, one came when the
evaluation ran, and the evaluation had not answered 5 seconds later. With a listener
resuming every pause, the same steps returned 42. With no pause sent, they returned
42 and no pause event came.

Experiments, 1 November 2026, in headless Chromium:

- A Node script called the reporter's `samplePage` through Playwright on a page
  with no scripts of its own. A function spinning for 6.5 seconds printed a stack
  naming `spinForever`. A page that had set a 30 ms interval and created a promise that
  never settles printed a stack in the interval's callback (`incidentalTimer`). A
  page spinning with `Debugger.setSkipAllPauses` on printed
  `no JavaScript paused within 3s and the page did not answer in 2s`, although
  JavaScript was running.
- In `apps/dashboard`, with `stackAfterMs` and `stackCheckMs` lowered in a scratch
  copy of the reporter: a click handler spinning forever printed a stack naming
  `spinForever`; a test awaiting a promise that never settles printed that version's `no JavaScript was running and the page answers` line, which it printed both when no pause arrived within 3 seconds and when the pause request was refused, and that file's next case still
  passed; and `device-profiles-screen.clock.test.ts`, paused mid-run, still passed.
  Those runs used the reporter before the refused-pause line existed.
- A scratch reporter subclass constructed with `{ stackAfterMs: 1500, stackCheckMs: 20 }`,
  run as `pnpm --dir apps/dashboard exec vitest run
  src/screens/device-profiles-screen.clock.test.ts --reporter=default
  --reporter=<subclass path>`, printed one sample at 1.5 seconds
  (`its page was running JavaScript:` and one frame, `raf`); the file's 3 tests
  passed.

These ran the reporter as it was before A1307, which timed a sample from the file's start.

Cost: whole-shard cost was not measured. A local script ran that same Vitest command
(default thresholds, so no page was paused) six times, interleaved, three with the
debugger attached and three with a subclass skipping the attach. The means of the whole command's wall-clock time, start-up included, were
10.08 seconds attached and 9.34 seconds not, and every run passed. That is a small, noisy local sample of one short file,
not a shard measurement.

Run `pnpm exec vitest run scripts/vitest-file-progress.test.mjs` for the stack
checks too. With a fake page and a fake debugger connection, they check one attach
per page, the printed frames, each no-pause and refused-pause line, the 3- and
2-second bounds, that every pause is resumed, that a file no page shows yet is
sampled at a later check and named once, that a project with no browser prints
nothing, that a file reporting cases and hooks is never paused, the silence bound
from each timeout (including a timeout of 0 or less, `Infinity`, and a case's `null`), that concurrent cases
each keep their own timeout until their own result, that retries and repeats multiply a case's
timeout and the hook timeout, that a file skipped for an unlimited case is paused later once a
bounded case goes silent past its limit, and the disable-and-enable after an unanswered pause. No real browser runs in them.

Why the trigger is silence (A1307): on main CI run `41372526118`, `test-dashboard (2)`,
the case "A461 visual Menus Structure 390 'en-GB' 'dark'" in
`apps/dashboard/src/screens/menus-screen.test.ts` failed with "Hook timed out in
30000ms": its `onTestFinished(() => page.viewport(1280, 844))` hook hung from the same
instant the reporter, then pausing any file that had run 60 seconds, printed a stack
for that file at 112.5 seconds. The file was healthy. On 2 November 2026, locally in `apps/dashboard`, a scratch test calling `page.viewport` 300
times while a scratch reporter sent `Debugger.pause` every 25 ms and resumed every
pause at once hung a call for over 5 seconds in 3 of 3 runs (at rounds 42, 35 and
10); without the pausing reporter, 3 runs of 300 calls never hung. Which step of
Vitest's handshake is lost was not isolated. A probe on an idle page found that a
`Debugger.pause` stays waiting and pauses the page's next script (one pause event
when the page next ran a script), and that `Debugger.disable` sent before that script
cancels it (no pause event after disable then enable).

Two real-Chromium runs in `apps/dashboard` on 2 November 2026, with the reporter
told to sample after 1 second instead of 60 (its limit then came to 46 seconds: 1
plus the project's 15-second `testTimeout` and 30-second `hookTimeout`): over
`menus-screen.test.ts` (607 cases, all passed), the longest gap between two reports
from the file was 3.8 seconds and no `stack:` line was printed, while `main`'s
reporter with the same setting paused the page 1.4 seconds in. A scratch case that
looped forever was sampled at 46.1 seconds, its stack naming the looping function.


<a id="a-browser-shard-reports-before-its-job-limit"></a>

### A test shard reports before its job limit

A job killed at its outer limit can lose its log. On 23 October 2026, main run
`39898823017`, till shard 2, left no downloadable log (`BlobNotFound`). Its blocked
operation remains unknown. The six other till test steps took 72–179 seconds.
In the following successful run `39898884552`, till steps took 87–167 seconds and
all browser test steps took 26–237 seconds, read from the jobs API's step timestamps.

Browser package test commands run through
`node scripts/run-with-deadline.mjs 360 --diagnostics -- pnpm …`; fiscal-verifactu
uses 420 seconds, workforce 421 (from the table below) and the Till 450 ([why](#till-ci-group-count)). A1041 retains that fiscal diagnostic limit while splitting its
work across four runners; see [Fiscal coverage uses four file shards](#fiscal-coverage-uses-four-file-shards).

These limits leave room under the ten-minute job limit for a two-second process
snapshot, the five-second termination grace and artifact uploads on those measured
runs; the Till's 450 seconds keeps less than the upload reserve the table below uses
([why](#till-ci-group-count)). Setup still consumes the same job budget; the wrapper does not bound a hung install.

The remaining package Vitest steps use the limits below. The source is the scheduled
full-main run [43545365252](https://github.com/clintongormley/waitron/actions/runs/43545365252)
on 14 November 2026, head `58d3c38bddfc9dae66fbc5bf60c7b11f16121724`.
The jobs API's `started_at` and `completed_at` values give these seconds:

| Job family | Successful test step | Largest setup before tests | Diagnostic limit |
| --- | ---: | ---: | ---: |
| `test-server` | 116–212 | 39 | 404 |
| `test-server-stream` | 118 | 28 | 415 |
| `test-heavy` (db) | 24–28 | 29 | 414 |
| `test-provisioning` | 45–90 | 34 | 409 |
| `test-identity` | 126 | 25 | 418 |
| `test-workforce` | 113 | 22 | 421 |
| `test-light-a` | 215 | 29 | 414 |
| `test-light-b` | 205 | 19 | 424 |

Each limit is `600 − setup − 2 − 5 − 120 − 30`: two seconds for the snapshot,
five for termination, both one-minute upload attempts and a thirty-second margin.
The upload reserve also remains available in jobs without a blob upload.
The source run passed; its slowest checkout was eleven seconds, accepted as
"about ten" by the watcher on 16 November at 22:19. The retained
[GitHub incident history](https://www.githubstatus.com/api/v2/incidents.json) lists
no Actions, Git Operations, API Requests or Webhooks incident overlapping that run;
the downloaded logs contain no download HTTP 5xx failure. The 15 and 16 November
nightlies (`43667121845`, `43791398545`) had fifteen- and fourteen-second checkout
maxima and were left out of the timing source. Their extra checkout time fits the
margin; this does not bound every setup delay. One excluded provisioning job spent
101 seconds before testing, beyond the setup allowance plus margin above.

The deadline starts only at the test invocation. Root guards remain unwrapped;
setup stalls and runner loss can still reach the job limit without this report.
Exit 124 means the command exceeded its limit; a slow run still making progress
also fails, so read the file progress before treating it as a hang.
This branch's scoped PR does not select the light groups: their workflow wiring
and real pnpm-line parser cases are checked, but their first runtime check of these
limits belongs to a scheduled or manual full-main run.

The wrapper forwards stdout and stderr and tracks the existing `[file-progress]`
start/end lines, including pnpm's package and script prefix in the light groups.
That prefix keeps two packages' identical relative filenames separate.
At expiry it lists files assigned to workers without an end line,
then runs `ps` with a two-second limit to show process ids, parents, states, elapsed
time, CPU, memory and command lines. Assignment does not mean a worker or browser has loaded
the file. An empty file list may indicate a startup or teardown wait. A failed
snapshot is reported, and the command still fails with exit 124. The existing
stop signals only the launched POSIX process group. After the command exits, cleanup
preserves its exit code even if a worker holds a diagnostic pipe open. Pipe draining
is bounded by the same grace period when a process outside the group retains it.

Run `pnpm exec vitest run scripts/run-with-deadline.test.mjs
scripts/ci-workflow.test.mjs scripts/root-scope-consumers.test.mjs`. The diagnostic
CLI control starts `stuck.test.ts [browser]`, finishes a separate file, then blocks
the child and ignores SIGTERM. With a one-second test limit it exits 124, names only
the unfinished file and includes the still-running child in its process snapshot.
Healthy exit codes and both output streams are also asserted. These controls do
not reproduce the unknown CI hang.

A disposable server test also entered a synchronous block under the real server
`test:shard` command and file-progress reporter on macOS, Node 26.13.0 and Vitest 4.1.12.
With a ten-second diagnostic limit it printed an entered marker, named
`src/deadline-diagnostic-probe.test.ts` as unfinished, included that worker's pid
in the live process snapshot and exited 124. The temporary test and blob were removed.
This proves the server diagnostic path, not the cause of either server incident.

The A1027 review reproduced a pipe-lifetime regression: a command exited 0 or 7
while a worker kept its captured output pipes open, so cleanup placed on `close`
waited until the deadline and returned 124. New cases observed both failures before
cleanup moved to `exit`. A separate-group pipe holder then kept the promise pending
beyond a three-second control; bounding the pipe drain made that case return 7
without signalling the separate group. The fixture stops its own recorded worker.

On macOS, Node v26.11.1 and Vitest 4.1.12, the same till shard command
(`pnpm --filter @waitron/till test:shard --shard=2/7`, with the file-progress
reporter and separate report paths) passed 74 files and 2,673 cases in each run:
256.85 seconds without the wrapper, then 249.24 seconds with it. This pair showed
no slowdown; it does not measure a worst-case overhead. A standalone control using
the real file-progress reporter and a blocked Node child exited 124 after 6.09
seconds with a one-second deadline and the normal five-second grace. A separate
witness process remained alive after that command ended.

The browser-deadline case in `scripts/ci-workflow.test.mjs` is weaker than its name:
it reads workflow text, never executes a deadline or checks GitHub log retention.
The runner's explicit package consumers are in `ROOT_SCOPE_CONSUMERS`; its guard
recognises the wrapped UI pair and reporters while retaining the earlier checks.
The additional deadline table in `scripts/ci-workflow.test.mjs` also reads text;
it checks the eight invocations and limits, not hosted timeout behaviour or log retention.
Light groups use computed filters, so the literal-consumer guard does not attribute
their packages to the wrapper. A wrapper-only change does not select those groups.

### The `ci` check passes only when every needed job succeeded or was skipped

The `ci` job has two steps, and each fails unless every needed job ended `success` or `skipped`;
any other value fails, including one nobody listed. The first reads `toJSON(needs)`. The second,
added by A276, reads the same jobs from GitHub's jobs API for this run attempt
(`repos/<repo>/actions/runs/<run_id>/attempts/<run_attempt>/jobs`, every page), and runs even when
the first has failed, so both print what they saw. GitHub's REST reference for "List jobs for a
workflow run attempt" (https://docs.github.com/en/rest/actions/workflow-jobs) says _"Anyone with
read access to the repository can use this endpoint."_ A workflow's `GITHUB_TOKEN` is, in
GitHub's words, _"a GitHub App installation access token"_
(https://docs.github.com/en/actions/concepts/security/github_token), and "Permissions required for
GitHub Apps" (https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps),
under 'Repository permissions for "Actions"', has the row
`` | `GET /repos/{owner}/{repo}/actions/runs/{run_id}/attempts/{attempt_number}/jobs` | read | UAT, IAT | ✗ | ``,
where IAT is that page's "installation access token". So the `ci` job holds `actions: read` and
nothing else, the permission GitHub lists for that endpoint; a run without it was not tried. In
`ci.yml`, `changes` and every coverage merge job also hold `actions: read`, each beside
`contents: read`.

The first step makes one exception to "skipped passes" (A452): when `changes` reports
`code == "true"` and a coverage merge job's own gate `"true"`, that merge job ending `skipped`
fails, with a message such as
`@waitron/db was selected but its coverage merge job test-heavy-merge was skipped`. A skipped merge
job for a selected package means that package's coverage bar was never checked. The step holds a
table naming every `-merge` job in ci.yml, each with the gate and package its own job reads. When some job also failed or was cancelled, the step stops on that failure's message first.
With no `changes` outputs to read, nothing counts as selected and this check does not fire; a
`changes` job that failed is already caught as a failure. The second step does not make this
check.

Why two. Until A274 the first step fired only on `failure` or `cancelled`, and that let a
cancellation through: in run 37368759185 attempt 1 (2026-10-05, PR head `4123486d0`),
`test-dashboard` was cancelled with "The job was not acquired by Runner of type hosted even after
multiple attempts" and `ci` finished green with its step skipped; run 37371194302 attempt 1 did the
same with twelve such jobs. Every superseded run's cancellations that evening did fire the old step,
and one of their logs printed `"result": "cancelled"`. GitHub's documentation (github/docs,
`content/actions/reference/workflows-and-actions/contexts.md`) says of `needs.<job_id>.result`:
_"Possible values are `success`, `failure`, `cancelled`, or `skipped`."_ The old step did not fire,
so a never-acquired job reached `ci` as neither `failure` nor `cancelled`: either `success` or
`skipped`, which the first step's allowlist passes as well, or a value outside those four. For that
same job the jobs API answered `"conclusion": "cancelled"` with `runner_id` 0, which the second step
fails: on 2026-10-06,
`gh api repos/clintongormley/waitron/actions/runs/37368759185/attempts/1/jobs?per_page=100` listed
`test-dashboard` with conclusion `cancelled` and `runner_id` 0, and `ci` with conclusion `success`.

How the second step reads the API. While no needed job sets a `name:`, a needed job's entries are
named by its id (`lint`), by its id and a matrix value (`test-heavy (1)`), or, for a job that calls
a reusable workflow, by its id and the inner job (`image / smoke`; plain `image` when it was
skipped); GitHub names a job by its `name:` when one is set (on 2026-10-06,
`gh api "repos/clintongormley/waitron/actions/runs/37435810196/attempts/1/jobs?per_page=100"`, a
`licence.yml` run, listed its two jobs as `Every commit is signed off` and
`LICENSE is unmodified Elastic License 2.0`), so the guard below fails if a needed job sets one.
A completed entry with any other conclusion fails at once. It tries again at thirty-second
intervals, twenty-one tries in all, when the API call fails, the number of jobs read differs from
its `total_count`, a needed job not saved as `skipped` has no entry, or an entry
is not yet completed and lacks the combined evidence below, and fails when the
tries run out, so an API it cannot read fails the check rather than passing it. The step has a
twelve-minute limit (`timeout-minutes: 12`) inside a fifteen-minute job, so a call that hangs fails
the check when the step limit is reached. The step carries its own limit because GitHub's runner marks a timed-out step
failed: `actions/runner`'s `src/Runner.Worker/StepsRunner.cs` (branch `main`, fetched 2026-10-06)
reads, at lines 328 and 329,
`` step.ExecutionContext.Error($"The action '{step.DisplayName}' has timed out after {timeoutMinutes} minutes."); ``
and `step.ExecutionContext.Result = TaskResult.Failed;`. A job-level timeout instead ended
`cancelled` in the jobs API: `changes` in run 37425317943 and in run 37435424791 (attempt 1 of
each) has conclusion `cancelled` and the annotation "The job has exceeded the maximum execution
time of 1m0s". A step reaching its limit on GitHub was not run; its `failed` result is read from
the runner's source only. `gh api --paginate` prints each page as its own JSON object (measured 2026-10-06 with
gh 2.97.0: `per_page=10` on the 30 jobs of run 37432123633 printed three objects, each giving
`total_count` 30), and the step reads them all. A "re-run failed jobs" attempt lists every job of
the run under the new attempt, the ones not re-run carrying their earlier result, so such a
re-run's `ci` reads those results rather than missing them. Measured 2026-10-06:
`gh api --paginate "repos/clintongormley/waitron/actions/runs/37361632949/attempts/2/jobs?per_page=100"`
listed all 30 jobs with `total_count` 30; `lint` appeared with attempt 1's `started_at`
(2026-10-05T19:12:20Z) and runner, conclusion `success`, while `test-server-merge`, cancelled with
`runner_id` 0 in attempt 1, had been re-run (started 2026-10-05T21:40:45Z, conclusion `success`).
Run 37368759185 attempt 2 showed the same shape with 26 jobs.

**Delayed job records (A1019, 2026-10-22).** A job still marked `in_progress` can pass the
second step only when its own `needs` result is `success` and its API record supplies all of:

- This run id, this attempt number and this run's head commit. Pull requests use their head
  commit, matching the jobs API, rather than the temporary merge commit checked out by default.
- A positive job id and runner id, an explicit null conclusion, and at least two completed steps.
- A successful `Set up job` first and exactly one successful `Complete job` last. Every step has
  a nonblank name, an increasing positive integer number, and a `success` or `skipped` conclusion.

An absent needed job passes on the first complete inventory only when its saved `needs` result
is exactly `skipped`. A present record still receives every ordinary API check. On a requested
manual probe, the first gate step still requires `server-probe` to succeed.
Run `43229439512` exhausted 21 polls on 12 November 2026 because GitHub omitted the skipped
probe; main run `43273070512` later omitted six other skipped jobs. The watcher cleared the
general exception on 12 November at 19:33 with this limit: "If GitHub ever both saves a never-acquired job as skipped and leaves it out of the API, the gate will pass".
The executable shell cases in `scripts/ci-workflow.test.mjs` cover omitted skipped jobs,
missing success or failure, present failure and an incomplete inventory.

The check still reads every API page and every matching physical job, including each matrix shard
and reusable-workflow child. Any other missing job, incomplete page count or unfinished evidence waits
within the existing limit, then fails. Duplicate matching job names or ids wait for an unambiguous answer within the same limit, then fail. Final API failures and
unknown conclusions fail even if `needs` says success. Failed, cancelled or unknown `needs`
results also fail. An unfinished record from an older attempt cannot use this substitute; a
completed record carried into a partial rerun keeps its ordinary completed-result check.
The workflow guard refuses job-level `continue-on-error` on needed jobs and their local reusable
workflows so it cannot mask the final result used by this substitute. This guard reads workflow
text; it does not inspect remote reusable workflows or evaluate GitHub expressions.

Steps alone do not establish success. The runner completes the job context before draining its
upload queue and publishing the job result. The job-completion call can fail. The substitute
therefore requires the workflow's final `needs` result as well as the individual step records.
It prints the physical job name, run, attempt and head whenever it uses that combination.

| Source | Source wording | Use |
| --- | --- | --- |
| [GitHub runner, JobRunner.cs at 4c989f2](https://github.com/actions/runner/blob/4c989f2f108bb6798e07ea5935bc8bc4aab7de2f/src/Runner.Worker/JobRunner.cs#L290), read 2026-10-22 | `TaskResult result = jobContext.Complete(taskResult);` then `await ShutdownQueue(throwOnFailure: false)`, then `await runServer.CompleteJobAsync` | The published step list precedes job-result publication; it is insufficient on its own. |

Run 39836334373's `ci` job 120030677650 passed its `needs` step, then rejected
`test-dashboard (4)` through all 21 reads from 19:10:55 to 19:21:25 UTC on 22 October.
A later `gh api repos/clintongormley/waitron/actions/runs/39836334373/attempts/1/jobs?per_page=100`
read reports that shard successful, with its last step at 19:10:08 UTC. That establishes a
status mismatch during the recorded polls, not the service-side cause. The A850 incident's
21 October run 39618481608 similarly exhausted the wait; its later successful records did not
change its failed required check. Old failed runs remain failed. Qualify a new branch head
through the normal hook and CI after the repair; do not call an unchanged rerun a repair.

`scripts/ci-workflow.test.mjs` runs each step's script: the first on sample `needs` results, the
second against a stand-in `gh` that serves sample pages and failures. Default-window cases use
twenty-one tries and a thirty-second delay through a stand-in `sleep` that records each wait.
They accept success on the last poll and reject a job still pending then, or an API that always
fails. The guard also fails if a needed job sets a `name:`. It runs the first step with each merge job skipped while its package is
selected, and compares the step's merge table with ci.yml's `-merge` jobs, reading both as text. GitHub alone evaluates `toJSON(needs)` and answers the API. That guard is
weaker than its name: it reads ci.yml as text, extracts each step by its `name:` and checks the
first step has no `if:` key, the second has `if: always()` and `timeout-minutes: 12`, the job has
`timeout-minutes: 15`, and each keeps its `env:` lines; an `if:` reaching a step another way — a job-level change, or YAML spelled
differently — is not seen, and neither what `toJSON(needs)` produces nor the API's real answers are
tested there.

**A674, 2026-10-16: allow a late API status to settle.** The current combined-evidence rule
above supplements this earlier wait-only policy. Its measurements follow unchanged. Main run
[`38573258715`, attempt 1](https://github.com/clintongormley/waitron/actions/runs/38573258715/attempts/1)
failed after six polls. Its `ci` job `115887527392` logged `not completed:
test-payments-stripe` from 13:44:52Z through 13:45:50Z on 2026-10-14. On 2026-10-16,
`gh api repos/clintongormley/waitron/actions/runs/38573258715/attempts/1/jobs` returned that
Stripe job (`115883881130`) as successful, with `completed_at` 13:39:39Z; all its steps had
ended by 13:39:36Z. The original `ci` log, retrieved through
`gh api --allow-escape-sequences repos/clintongormley/waitron/actions/jobs/115887527392/logs`,
still reported it pending 6 minutes 11 seconds after that recorded completion time. This does not
measure when the API finally caught up.

Twenty-one polls thirty seconds apart give ten minutes of waits from the first poll to the last.
That exceeds the observed lag and uses fewer calls than polling every ten seconds. The twelve-minute
step allows another two minutes for calls and processing; slow calls can still exhaust that step
before all polls run. The enclosing job's fifteen-minute limit leaves room for its first step and
setup. These are chosen margins, not a measured upper bound on GitHub's lag. You still get a failed
check if the API never settles, or as soon as a completed job has an unsuccessful conclusion.
The local tests run the workflow's shell and jq with controlled API answers and recorded waits;
they do not reproduce GitHub's lag or exercise a real twelve-minute step timeout.

On GitHub, A274 through throwaway pull request #1282: run 37424069355, every test job skipped →
`ci` passed; 37424588800, `changes` failed → `ci` failed; 37425317943, `changes` cancelled by its
own `timeout-minutes` → `ci` failed; 37425907838, the run cancelled by hand while `changes` ran →
`ci` failed. A276 through throwaway pull request #1284: run 37434757498, every test job skipped →
both steps passed, the second printing each needed job from the API; 37435424791, `lint` failed and
`changes` timed out → both steps failed, the second with `not succeeded or skipped: changes, lint`;
37435810561, `lint` asked for a runner label no runner has (`runs-on: a276-no-such-runner`) — the
API showed it `queued` with `runner_id` 0 for seven minutes, GitHub neither failing nor cancelling
it, and when the run was cancelled by hand it ended `cancelled` with `runner_id` 0 and both steps
failed. In that run `needs` also said `cancelled`, so it does not show the second step catching what
the first missed. GitHub's own "not acquired" cancellation, the 2026-10-05 case, could not be
produced on demand, so the second step has not been seen failing a run that `needs` passed.

### Cancelled workflows do not start lint or root guards

Both jobs keep `always()` so an ordinary classification failure still gets those checks, and require `!cancelled()` so workflow cancellation does not start them. The aggregate keeps its existing `always()` and refuses cancelled results.

On 16 November 2026, the controller's normal overflow cancellations in runs `43897916387`, `43908700691` and `43911407648` left their planners unassigned but started new hosted lint/root jobs before the retry. The bot annotations and the installed controller's overflow/cancellation logs identify those moves. No controller or routing change is part of this repair.

In [owned hosted run 43924100221](https://github.com/clintongormley/waitron/actions/runs/43924100221), source `beeba1b9b1593f6dd049400d997b7f07289d56a5`, cancellation was requested while planner `133498861965` was queued. Lint `133498887874` and root-guards `133498888273` were labelled **cancelled**, with no runner and no steps. They were not labelled skipped. The unchanged aggregate `133498888458` received a hosted runner. Its first check failed because the cancelled planner supplied no coverage mode; its second check refused the cancelled job results. The workflow finished cancelled. One dispatch was used.

Locally, both new cancellation cases failed on the original conditions; adding the guards passed those cases and the retained failed-classification control. All 751 workflow cases passed. These local expression checks and the hosted no-execution records establish different parts of the behaviour; the hosted record does not measure a time saving.

| Source, checked 16 November 2026 | Source words | Use here |
| --- | --- | --- |
| [GitHub `always()`](https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#always) | “returns `true`, even when canceled” | Retain failure checks while adding the cancellation condition. |
| [GitHub `cancelled()`](https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#cancelled) | “Returns `true` if the workflow was canceled.” | Suppress new lint/root work on workflow cancellation. |

### A shard can exit 1 with every one of its tests passing — RETIRED from CLAUDE.md

Taken out of `CLAUDE.md` §2 on 2026-09-25: on Vitest 4.1.11 this call has no timeout, measured
below. Kept as the receipt, not as a rule. Seen once, on Vitest 3.2.7: PR #414's first run
(run 35355113501, job 105632564989, `test-server (3)`) printed `Test Files 87 passed (87)` and
`Tests 1313 passed (1313)`, then `Errors 1 error`:

```
Error: [vitest-worker]: Timeout calling "onTaskUpdate"
 ❯ Object.onTimeoutError  node_modules/.../vitest/dist/chunks/rpc.-pEldfrD.js
 ❯ Timeout._onTimeout     node_modules/.../vitest/dist/chunks/index.B521nVV-.js
```

and exited 1, which failed the aggregate `ci` job. `onTaskUpdate` is not a test: it is the call a
test worker makes to tell the main process a test finished, and on 3.2.7 that call failed the run if
it went unanswered for sixty seconds (birpc's `DEFAULT_TIMEOUT = 6e4`, which 3.2.7's fork pool never
overrides). Vitest 4.1.11 passes `timeout: -1` for that channel (`dist/chunks/rpc.MzXet3jl.js:117`),
and its bundled birpc starts a timer only for a timeout of zero or more
(`dist/chunks/index.Chj8NDwU.js:63`).

**The probe.** A one-test suite in a scratch directory outside the repository, with a reporter whose
`onTaskUpdate` withholds its answer for 75 seconds once a passing result arrives, run as
`node node_modules/vitest/vitest.mjs run` on Node v26.7.0 under the default fork pool. The failing
case prints `Errors 1 error` and a timeout on `onTaskUpdate` after about sixty seconds, and exits 1.

- The repository's installed Vitest 4.1.11 (linked into the scratch directory): `Tests 1 passed (1)`,
  `Duration 75.10s`, no error, exit 0. The run waited for the answer.
- Control, the same 4.1.11 installed from npm with that one `timeout: -1` edited to `timeout: 6e4`:
  `Error: [birpc] timeout on calling "onTaskUpdate"`, `Errors 1 error`, `Duration 60.17s`, exit 1.
- Control, Vitest 3.2.7 unedited: `Error: [vitest-worker]: Timeout calling "onTaskUpdate"`,
  `Errors 1 error`, `Duration 60.14s`, exit 1.

No Vitest config in the tree sets `pool`, so every project without browser mode runs this fork
pool, including the node projects of packages that also run a browser project. Browser mode's
channel was read, not run: `@vitest/browser` 4.1.11 also passes `timeout: -1`
(`dist/client.js:420`, `dist/index.js:3316`).

**What this does not settle:** why that one call went unanswered. The main process did not stall:
through the minute before the error it kept printing pass marks, for completed test files and for
slow tests listed under them, never more than 5.2 seconds apart, and the largest output gap
anywhere in the job was 21.9 seconds, during startup. The error is printed only in the end-of-run
unhandled-error block, after the last file completed, so the log does not show when the timeout
fired. Nobody found the cause, and the probe does not model it: it shows a late answer being waited
for, not one that never comes. A single-file variant whose reporter never answers printed the
file's `✓`, no `Test Files` or `Tests` summary, and was still waiting when an outer `gtimeout 180`
killed it (exit 124). So if the stall recurs on 4.1.11 and never clears, expect no summary and the
job cancelled by its `timeout-minutes` (`.github/workflows/ci.yml`); whether a shard's other
files still finish meanwhile was not shown. This is not the silent-shard case in
[testing-guide.md](testing-guide.md): there, tests were still unfinished; here they all finished.
Keep the job log before re-running.

### CI does not run every check on every push

When you change a Markdown file under `deploy/`, CI still checks the image.
Only the deploy and bench documents named in `INERT_FILES` in
`scripts/changed-scope.mjs` leave package selection alone. UI Core reads
`deploy/third-party/nutrition-icons/README.md` when it builds, so that file
still selects all packages. A new Markdown file under `deploy/`, or under
`bench/` outside a package, also selects all packages until you check its readers and list it.

The `changes` job skips the expensive `code`-gated jobs when every changed path is inert —
documentation, or root config no `code`-gated job reads (`.claude/rules/`, `.codex/`, `.vscode/`, `.impeccable/`,
the root `.gitignore`, the root `.editorconfig`) — or is the repository's own machinery (`scope=root`:
`scripts/`, `.husky/`, `.github/`), and on a pull request narrows the shards and mutation jobs to
the changed packages themselves. A root file a member depends on is the exception — a
root file `ROOT_SCOPE_CONSUMERS` in `scripts/changed-scope.mjs` lists, because a member file reads
it or the ci.yml job that tests the member runs it first: that map selects those members, so its
change is `code=true`. A root file a ci.yml test command loads as a Vitest reporter
(`scripts/vitest-file-progress.mjs`) is in `GLOBAL_ROOT_FILES` instead, and its change runs
everything (`scope=global`): every tested member loads it, and a hand-kept list of them had to
gain every new package (A452). `scripts/root-scope-consumers.test.mjs` fails when a member file
starts reading an unlisted file, when a ci.yml job starts running an unlisted one before a member's
tests, or when a listed entry is neither; and when a reporter in a ci.yml test command is missing
from `GLOBAL_ROOT_FILES`, a file there is no such reporter, or one is also in
`ROOT_SCOPE_CONSUMERS`. That guard is weaker than its name: it reads
text, so in a member file only a relative `../scripts/…` spelling counts, a path built from parts
is invisible to it, and a comment spelling the path counts as a reference; in ci.yml, and no other
workflow, only a line starting `node scripts/…` counts, in a job that tests a member through one
quoted `pnpm --filter "<name>" test:shard`, `test:coverage` or `test:merge`, or, for a wrapped
command taking `"$@"`, through each double-quoted literal positive `--filter` on any `set --` line in the job,
whichever branch sets it — so a script fed from a pipe does
not count, and a step an `if:` switches off does; a reporter counts only in a `--reporter=` flag
on a `pnpm … test:shard` or `test:coverage` line, never one set in a package's own config; and only
root `scripts/` is scanned.

`lint` (eslint and `format:check`) and both root guard jobs run on workflows that have not been
cancelled, except a `server_probe` dispatch. `root-guards` writes the root coverage report and
can run on the server. `root-process-guards` runs the seven suites in `ROOT_PROCESS_TESTS` on
GitHub. The coverage job excludes that list, and `ci` waits for both jobs.

Before moving another suite to the hosted job, run unfiltered root coverage and compare the
per-file covered and total counts with that suite excluded. The initial split matched all 457
coverage metrics from two unfiltered controls on the source at `e8df6f7699`.

On a pull request or ordinary `main` push, `lint` restores results an earlier `main` run kept for the same Node version and inputs, if there are any
(see "The lint job reuses earlier results except on a full run").

Main uses the newest completed successful main ancestor to scope quick checks. A later docs
push includes earlier failed or unfinished changes in that range, but starts no package tests
in `ci.yml`. Use a manual full run or the next nightly run to test the combined packages.
Read the event and the `changes` job's `code`, `scope`, `packages` and named package gates
before treating a green run as evidence about the workspace.

### Main can reuse an identical pull-request tree

> Historical, retired by A1427 on 7 November 2026. The helper and its consumers were removed.
> Use [scoped tests and full verification](#scoped-tests-and-full-verification) for current behavior.
> The [retired source](https://github.com/clintongormley/waitron/blob/dca99e25b4b16e9c0dcb5b85a1f29ca35c8d97d5/scripts/ci-reuse.mjs) records the implementation described below.

When you squash an up-to-date PR, its commit can have the same Git tree as the PR head.
A tree identifies the complete tracked file contents and modes. A different commit id alone
does not require another test run; additional main changes do.

On a push to `refs/heads/main`, the former reuse helper reads GitHub's API before allowing reuse.
Every checkout defined directly in `ci.yml` explicitly selects the PR head on PR events and the
pushed commit otherwise. The called image-smoke workflow keeps its existing checkout policy;
main runs that smoke for its own pushed commit before publishing. This avoids claiming that a
temporary merge tree tested by PR CI was the head tree. The PR trigger selects main as its base branch. A source run with an identical
tree includes these same workflow rules; this does not depend on the run API retaining its
optional PR association list after a merge.
It requires one associated closed, merged PR whose merge commit is this push, targeting this
repository's main branch with its head in the same repository. Both commit responses must name
the requested commits and have the same valid tree id. The latest exact-head PR run must belong
to this repository and the current CI workflow id and path, and be completed with success.

The verifier reads that run's exact attempt. Its jobs must form a complete API listing,
cover every current workflow job, have distinct names and the expected run, attempt and head,
and all be completed with success or an intentional skip. Changes, lint, root-guards and ci
must each have one successful entry. It re-reads the source run afterwards; a changed attempt
or unsuccessful result refuses reuse. Missing evidence, API errors, more than one page of runs,
direct pushes, release tags, manual dispatches and different trees retain normal CI.
The pushed commit must have exactly one parent, whose latest main push run must also be
complete and successful. The verifier checks that parent's commit, repository, workflow,
branch, tree and exact attempt. Every current job must be present with distinct names, and
every job must have succeeded; skipped package jobs, including those from earlier reuse,
refuse this proof of a full run. It re-reads the main run after its jobs to reject a changed
attempt. A docs-only parent run or an older green run behind a newer red one is insufficient.
This conservative rule can repeat the suite after a reused or docs-only run. It prevents a
scoped PR result from concealing an unfinished or failed main test of unrelated code.

Job listings use 30 records per page. The reuse verifier reads the admitted PR attempt and
parent main attempt page by page, checking that each page retains the first page's total count.
An empty page before that total is reached refuses reuse; the combined listing still has to
pass every identity, completeness, unique-name and result check above. Other API listings
retain their single-page policy.

Each API command has at most fifteen seconds, capped by the remainder of a 150-second
monotonic lookup budget. Exhaustion returns the normal-CI fallback before starting another
read. The workflow step retains its three-minute limit. An unexpected process failure fails
changes rather than creating permission to skip checks.

The changes summary links the source PR run and the earlier full main run, with the PR attempt,
head and tree. Its separate reuse outputs skip lint, root guards, repeated builds and tests,
and the in-workflow shared mutation job. The image job keeps its normal condition, so a
code-gated main push still runs image smoke before publishing, including under reuse. Lint and
root guards still run if changes fails, even after it emitted reuse outputs, so a classifier failure retains those diagnostics. The existing
classification still decides whether publishing
is needed. The ci aggregate still checks its current dependencies through needs and the jobs
API; its coverage-merge exception requires a reuse decision with a source run id and head SHA.
Publish remains downstream of ci, builds the current commit and asks main-tag-guard before
moving `:main`. Every main push keeps its own run. Other workflow files are unchanged.

You reuse the PR's scoped result after verifying earlier main's full result. Unrelated
package suites do not run again in that reused main run. An unequal
tree takes the existing main selection, which runs all packages when code is in scope.
Check `reuse`, `reuse_run`, `reuse_sha` and the linked source run before interpreting a skipped
main job. A missing source or a failed source must never be explained as reuse.

Local qualification runs the real aggregate jq and a Git fixture that performs both an
up-to-date squash and a squash after an independent main commit. Run:
`pnpm exec vitest run scripts/ci-reuse.test.mjs scripts/ci-workflow.test.mjs`.
The behavioural verifier tests supply API responses; they do not run GitHub's scheduler.
Real equal-tree and unequal-tree main push qualification is required by A1242 before it closes.

Publishing after intentionally skipped checks needs an explicit status function as well as a
successful aggregate. The publish condition's explicit status functions override implicit
`success()`. It refuses cancellation observed during condition evaluation and still requires a
push, `code=true` and `needs.ci.result == 'success'`.
The publication truth table in `scripts/ci-workflow.test.mjs` evaluates that extracted condition;
it is weaker than a scheduler test because it models GitHub's implicit status rule locally.
Its red case depends on that default-success model. Its substitutions support the functions and
context fields this condition uses, not the full GitHub expression language.

The first real reuse, [main run 41180442132](https://github.com/clintongormley/waitron/actions/runs/41180442132)
at `fa6a8eb0bdceccbd86bec266613bfd12b4d3ca79`, reused PR run `41177810227` after full main
run `41175259965`. Its image smoke and aggregate succeeded, but publishing was skipped.
The same commit range produces `code=true` through `scripts/changed-packages.mjs scope --stdin`.
The publish condition lacked a status function, so the intentional ancestor skips suppressed it.
Keep that result distinct from a run proving publication after this correction.

| Source | Source wording | Use here |
| --- | --- | --- |
| [GitHub workflow runs API](https://docs.github.com/en/rest/actions/workflow-runs) | `workflow_id`, `run_attempt`, `head_sha`, `conclusion` | Match workflow, attempt, commit and successful completion; read them again after jobs. |
| [GitHub workflow jobs API](https://docs.github.com/en/rest/actions/workflow-jobs#list-jobs-for-a-workflow-run-attempt) | “List jobs for a workflow run attempt” | Fetch jobs from the admitted attempt rather than combining attempts. |
| [GitHub commits API](https://docs.github.com/en/rest/commits/commits#list-pull-requests-associated-with-a-commit) | “List pull requests associated with a commit” | Find the associated PR, then check its repository, merge and head rather than trusting association alone. |
| [GitHub job dependencies](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-jobs) | “a failure or skip applies to all jobs in the dependency chain” | Override implicit status evaluation after intentional skips while retaining the explicit successful aggregate requirement. |

### Smaller job-list pages after HTTP 502 responses (A1340)

> 7 November 2026, A1427: the reuse verifier and its test were retired. This section keeps their
> historical measurements. Run `pnpm exec vitest run scripts/ci-workflow.test.mjs` for the remaining
> aggregate and watchdog API guards; the old two-file command below is no longer a current command.

On 5 November 2026, [main run 42051923779](https://github.com/clintongormley/waitron/actions/runs/42051923779),
attempt 2, reached its twelve-minute summary limit while the jobs API returned HTTP 502.
The retained paired driver requests show `per_page=100` returning `Server Error (HTTP 502)`
and `per_page=30` returning 30 records with `total_count=84`; pagination then recovered 84 jobs.
A later listing included the skipped publish job as an 85th record. The GitHub-side cause is
unknown. A 1 November campaign receipt for run `41320048947`, attempt 2, records the same
100-record failure and recovery using 10-record pages.

The aggregate now asks for 30-record pages through `gh api --paginate`. It retains its existing
21 tries, thirty-second delay, twelve-minute step and fifteen-minute job limits. Its jq verdict
retains the existing checks and also retries if the pages disagree about their total count.
An incomplete combined listing still retries and ultimately fails. The reuse verifier uses
the same smaller page size for both source attempts; an API failure falls back to normal CI.
This handles the reproduced page-size sensitivity without claiming recovery from every 502.

Run `pnpm exec vitest run scripts/ci-reuse.test.mjs scripts/ci-workflow.test.mjs` for the
controlled qualification. The API stub refuses 100-record job requests. Complete smaller-page
answers succeed; partial listings, later failed jobs and invalid reuse evidence are refused.
Slow successful lookups exhaust the reuse budget and return the normal-CI fallback; the
command runner receives a shorter timeout as that budget runs out. The live qualification uses the current-head PR run
before landing and its fresh main run afterwards, including the aggregate while its own job
is still running. Do not rerun the historical failed attempt for this check.
These checks exercise the local consumers, not GitHub's service-side failure mechanism.

### Two pushes to `main` must never share a concurrency group

A run that is still WAITING for its group is not protected by `cancel-in-progress: false`. GitHub's
own words, on its Actions concurrency page (read 2026-09-16,
<https://docs.github.com/en/actions/concepts/workflows-and-actions/concurrency>): _"When you limit
concurrency, by default only one run can be pending in a concurrency group—any additional pending
runs cancel the previous one."_ The newer arrival evicts the one already in line, and
`cancel-in-progress` never comes into it — that setting governs a run that has already started.

Cost, on 2026-09-16, in timestamps that are GitHub's own. PR #381 merged at 13:46:01 and its run
took eight minutes. PR #380 merged at 13:49:35 and, sharing the group, went pending behind it. The
`docs(backlog)` commit that follows every merge was pushed at 13:50:31, and at 13:50:33 the pending
run was cancelled. Evidence it never started:

```
$ gh api repos/:owner/:repo/actions/runs/35104425392/attempts/1/jobs --jq .total_count
0
```

The attempt is part of that command: the run was later re-run by hand, so the unqualified
`…/runs/35104425392/jobs` now answers for attempt 2 and shows a full job list. The other half of the
evidence is that the backlog commit's own jobs started at 13:54:09, three seconds after #381's run
ended at 13:54:06 — the group was serialising them.

The backlog commit's run then completed green, but it is documentation, so `changes.code` was false
and both `image` and `publish` were skipped. `:main` stayed on `sha-d0e0923`, the #381 merge, and
the printer work in #380 was in no image at all. The §2 unfiltered main suite for #380 never ran
either.

It had been happening for a long time, mostly hidden because the next code merge republished
`:main` soon after. This lists CANCELLED runs on `main`, which is a SUPERSET — a run somebody
cancelled by hand looks the same — and it cannot show the run described above any more, because
re-running that one by hand made its conclusion `success`:

```
gh run list --workflow CI --branch main --limit 300 \
  --json conclusion,displayTitle,headSha,createdAt \
  -q '.[] | select(.conclusion=="cancelled")'
```

On 2026-09-16 that returned 38 runs, the oldest at `2026-09-07T11:45:17Z` — and the oldest run in
the window at all was `2026-09-07T08:59:53Z`, so the `--limit` is what bounds that answer, not the
data. At `--limit 60` the same query returns 7 and reaches back two days, which is why the number
here is a reading of a window rather than a count of the thing.

The fix is separation, not a cancellation policy: on a push the group carries `github.run_id`, so a
push is never grouped with anything, and a pull request keeps the ref so a force-push still
supersedes the run it made stale. Guard: `scripts/ci-workflow.test.mjs`, which reads ci.yml's block
as text for ci.yml's own cases and parses every workflow as YAML for the all-workflows case — it
pins how the expression is written, not what GitHub evaluates it to.

Cost: a code merge that got NO run at all — no image published, no unfiltered main suite, and
nothing red anywhere, so check after a merge that its own run exists.

**What the guard does not see.** The all-workflows case checks the parsed top-level `concurrency`
of every workflow whose `on` names `push`, not what GitHub evaluates it to. `publish-ui.yml` is
allowed its fixed group by name, and only while it keeps `queue: max` and
`cancel-in-progress: false`. Every other push workflow must either have no top-level group or use
ci.yml's per-push expression exactly, spacing inside `${{ }}` aside, so another group that is also
safe, such as `${{ github.run_id }}` alone, is refused. Of the job-level groups only ci.yml's
`publish` job's is read, by the separate "the publish job's concurrency group" cases. A workflow
started through `workflow_call` or `workflow_run` is not checked. Whether the `yaml` package reads
every file the way GitHub does is unmeasured.

### Recover a main commit whose CI run was never created

On 2026-10-22, PR #1989 merged at `e7ce92a7c45e9b79a91e3737a07bf1b66b9eed3b`.
`gh api 'repos/clintongormley/waitron/actions/runs?head_sha=e7ce92a7c45e9b79a91e3737a07bf1b66b9eed3b'`
returned `total_count: 0`. The following docs commit `5ca72a619` had CI run `39832519623`,
which skipped the server suite and image. Why GitHub created no run is unverified. This differs
from the cancellation above: there is no run to rerun.

Main pushes compare against the newest completed successful main ancestor among the latest 100
push, schedule and dispatch runs. The range includes failed or unfinished changes, so a later docs
push still selects their quick checks, not package tests. No eligible ancestor, unavailable
API/history, or unsafe, oversized or partial diff output selects global change scope. Main's
package gates remain false. PRs retain merge-base scope. A missed code commit gets full package
verification through the manual run below or the next nightly run.

Use `gh workflow run ci.yml --ref main` for an immediate full run. Record its SHA and run ID and
read its result; the run verifies the selected tree and publishes its images after success.
Every main push still needs its own run. See [current modes](#scoped-tests-and-full-verification).

`scripts/ci-main-recovery.test.mjs` exercises the extracted classification shell with real Git
history and the package classifier, replacing only the runs API. Its mode and publication checks
read workflow expressions; they do not execute Actions.

### Separated pushes overlap, so publishing asks before it takes `:main`

> 7 November 2026: publication now follows full scheduled/manual main runs and release verification.
> Ordinary main pushes no longer publish. The guard and its race limits below remain.

Two `main` runs now build at the same time, and the one that finishes LAST is not always the one
carrying the newest commit. A registry tag is last-write-wins, so the older run's publish would
retag `:main` and pull every box following that tag back onto an older image — a race the old
shared group hid, because a queue publishes in arrival order.

So the publish job asks `scripts/main-tag-guard.sh` before adding `:main`. It reads
`WAITRON_BUILD_ID` out of the image the tag currently points at, asks GitHub's compare endpoint
where that commit sits relative to this one, and answers `move` or `hold`. A `hold` still publishes
this commit's immutable `sha-` tag; it declines only to move `:main`.

**What that does and does not buy.** It is a question asked before the build, not a compare-and-swap
at the registry, so it covers the case this repository hits — a newer run that has ALREADY published
— and not two publishes in flight at the same instant, which remain last-write-wins.

The reads it makes were checked against the real registry on 2026-09-16, anonymously:

```
$ docker buildx imagetools inspect ghcr.io/clintongormley/waitron:main \
    --format '{{range .Image.Config.Env}}{{println .}}{{end}}'
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
…
WAITRON_BUILD_ID=1c57940203777e2a408258d34e363718c3d89181
…
$ docker buildx imagetools inspect ghcr.io/clintongormley/waitron:no-such-tag-xyz …
ERROR: ghcr.io/clintongormley/waitron:no-such-tag-xyz: not found
```

The build id above is what `:main` held at that moment, and a later merge has moved it since —
which is the tag doing its job. What the receipt is for is the two SHAPES: the template reads
the environment of a published image, and a missing tag says so in those words.

Three things that came out of those commands and are easy to get wrong:

- The template works on the published image even though it is an index carrying a provenance
  attestation, so no per-platform key is needed.
- The missing-tag match is that exact wording and nothing wider. `not found` on its own also appears
  in a missing credential helper, a proxy's 404 page and a missing `docker` binary, and reading any
  of those as "no tag yet" publishes the backwards tag the guard exists to prevent. A package that
  does not exist at all answers `403 Forbidden` instead, so the FIRST publish into a fresh package
  stops there and needs a person.
- **The print-agent image carries no `WAITRON_BUILD_ID`** — `deploy/Dockerfile` declares the build
  arg only in the app stage — so the guard reads the app image and the print-agent tag rides along
  on that decision.

The script fails rather than guessing. A transient registry error is repaired by the next full run on `main` (the nightly or a manual
run), but
two states are NOT self-repairing: a `:main` carrying no build id, and one built from a commit
GitHub's comparison cannot place against the commit being published. Both wedge every later publish
until `:main` is deleted or retagged by hand. While the guard fails, nothing is published, the
commit's `sha-` tag included: the guard runs inside the step "Work out the tags to publish", and the
steps after it carry no `if:`. That last part was read from `.github/workflows/ci.yml`, not run.

What a rewritten history does depends on what GitHub's comparison answers. Three probes, run on
7 November 2026 (the first two first checked on 6 November):

- `gh api repos/clintongormley/waitron/compare/main...f8b36a6086 --jq .status` printed `diverged`,
  which the guard answers with `move`. `f8b36a6086` is #2442's head before its rebase: no branch
  holds it, but it shares history with `main`.
- `gh api repos/clintongormley/ha-fado/compare/v0.0.2...main --jq .status` answered HTTP 404, "No
  common ancestor between v0.0.2 and main." The guard fails on that.
- `gh api repos/clintongormley/waitron/compare/0123456789abcdef0123456789abcdef01234567...main --jq .status`,
  with a commit GitHub does not hold in the published (first) place, as an old `:main` would be,
  answered HTTP 404, "Not Found". The script, run on 7 November with a stand-in `docker` reporting
  that commit as `:main`'s build id and the real `gh`, printed "cannot place … against the published
  0123456789abcdef0123456789abcdef01234567" and exited 1.

So any comparison GitHub refuses stops publishing, including one against an old `:main` commit
GitHub no longer holds after a rewrite.

Its suite, `scripts/main-tag-guard.test.mjs`, runs the real script against a stubbed `docker` and `gh`.

### The publish job requires, guards and checks the producer's settings

The app image carries `WAITRON_PRODUCER_NAME`, `WAITRON_PRODUCER_TAX_ID` and
`WAITRON_PRODUCER_ADDRESS` from three repository secrets of those names, passed as build arguments
to the app build only. In order, the publish job:

1. fails when any of the three secrets is empty, printing each one's length and never its value;
2. reads `:main`'s environment off the registry once, under `timeout 120`, through
   `scripts/published-image-env.sh` (which owns the exact "not found" match), and writes it to the
   file `MAIN_TAG_GUARD_ENV_OUT` names. The job publishes only on the nightly schedule, a manual run
   on `main`, or a `v*` tag; on `main` the read happens inside `main-tag-guard.sh`, which also
   decides `move` or `hold`, and on a tag the tags step calls the read directly, with no decision.
   A read error or timeout fails the job;
3. fails when that environment's `WAITRON_PRODUCER_TAX_ID` differs from the secret, both trimmed as
   a box trims them, unless the repository variable `WAITRON_PRODUCER_CHANGE_ALLOWED`, trimmed the
   same way and not blank, holds the new tax number itself. A `:main`
   carrying no tax number, or no `:main` at all, is no difference. A variable left set lets through
   only a change to that same number, later ones included;
4. builds the app image with `load: true` (one platform; a second needs this rechecked);
5. compares each of the three inside that image (`docker run … printenv`) with its secret in the
   shell, printing lengths only;
6. runs `node /app/server.js check-producer` in that image, under `timeout 120` and with no network: each
   fiscal module's `refuseSettings` seat checks the image's own environment as a production start
   does (for Veri\*Factu, the shared `software_producer.invalid` checks and its own
   `sif.producer_invalid` ones), and a refusal prints its code, setting and reason, never a value; a fiscal module with no such seat is skipped, and with none at all the step logs that and passes;
7. pushes the print-agent image, which takes none of the three, then builds the app image again with
   `push: true` from the builder's cache, with the tags step's tags. The app image goes last because
   a release tag's check that the version is not yet published reads the app image alone: a version
   whose app image is published is then a whole publication, and a run after either push failed
   pushes both.

On a `v*` tag it checks whether the annotated commit is on `main` or a protected
`maintenance/*` branch cut from an older release tag of the same major. The commit cannot
contain another release tag for the same or a higher version. The publish and root-guard checkouts fetch full history with blobs
fetched on demand so those jobs can compare Git ancestry. The declaration guard requires
a file at HEAD for each release tag in its history and compares any tagged declaration present. The tags step accepts `vX.Y.Z` and
`vX.Y.Z-{alpha,beta,rc}.N`. Before step 7 it runs `check-release <version>` in the loaded image
and refuses a version the registry already holds. Runs for one tag publish one at a time.
The `release` job uses the suffix's prerelease flag when publishing the GitHub Release and
signing the release file. Prereleases and maintenance releases leave GitHub's Latest slot alone.
[Release runbook](../operations/release.md)

The pushed image is rebuilt from cache rather than `docker push`ed from the loaded one, so it is
built from the same arguments but is not byte-for-byte the compared image. Guards:
`scripts/ci-workflow.test.mjs` (runs the four producer step scripts, and the tags step on a
release tag, against fixtures and a stand-in `docker`; for step 6 the stand-in only answers a
status and runs nothing; it reads the rest as text), `apps/server/src/bin.commands.test.ts` (runs
that command in the built program on the test runner, not in an image),
`scripts/deploy-image-env.test.ts` (reads the Dockerfile and `compose.yml` as text) and
`scripts/main-tag-guard.test.mjs` (the hand-back and `published-image-env.sh`, against a stubbed
`docker`). None runs the job.

### Compare database files as bytes

For a database-file preservation check, use `Buffer.equals` on the two `readFile` results.
It checks the complete bytes and length without asking the test framework to compare every
Buffer entry as an object property. Keep the read-only connection and the before/after file
reads; the assertion still has to detect writes to the inspected file.

A1228 (2026-10-30) profiled `first-setup-empty-database.test.ts` after main CI run
`41016184133`, job `123933113351`, spent 231.9 seconds in its 16 cases. Shard 1 took
359.21 seconds in Vitest and 391 seconds overall; the other five jobs took 84–154 seconds.
A local Node CPU profile attributed 44.16 seconds to Vitest's `iterableEquality`, compared
with 0.65 seconds in `archiveTo`. The unchanged focused command passed all 16 cases in
61.19 seconds; with the file comparison changed to `Buffer.equals`, the same command passed
all 16 in 3.53 seconds. The latter run had no profiler, so these local wall times do not
measure a controlled speed ratio. CI timing on the changed head is the shard-budget receipt.
No migration, database reset, test case, expected admission result, shard count or coverage
threshold changes with this assertion.

### Every CI test job should finish in about 4 minutes

Owner decision (2026-10-09, restated 2026-10-11 in the watcher session: "if something regularly
takes 10 minutes it is not good, we want tests to max out at around 4 minutes" — "Each test group
≤ 4 min"): each CI test job, one shard of one package, should take about 4 minutes at most on
the slower of GitHub's two runner speeds, where about four jobs in five run (owner, 2026-10-24: a
job is judged where it usually runs; see "Runners come in two speeds" below). The whole run's wall time is not the target. The fix for a job over it is at its
cause: a shard holding one slow file (split the file or find why it is slow), too few shards for the
package, or slow setup. Never cut what a test checks to save time, and never move coverage or
mutation out of CI.

**Root guards, 2026-11-24.** The slower GitHub baseline was 372 s (335 s in the test step).
The split coverage job took 254 s on GitHub, a gain of 118 s and 14 s above the four-minute
target. Its 440 s of summed Vitest file time was close to the 444 s those same suites took in
the slower baseline. The seven process suites passed all 606 cases in two hosted samples of
118 and 115 s. The original run on the PR base took 220 s on the server. In the split PR run,
the server coverage job took 146 s and the two jobs spanned 234 s from first start to last finish.
The coverage job waited 91 s after planning and the process job waited 3 s. Across both jobs,
225 suite paths and all 24,059 original cases matched the PR base, with three new workflow
cases. The coverage job passed all four root thresholds.
[Slow baseline](https://github.com/clintongormley/waitron/actions/runs/45421132097/job/138541017574),
[PR-base server run](https://github.com/clintongormley/waitron/actions/runs/45441367402/job/138613457274),
[split PR run and targeted hosted attempts](https://github.com/clintongormley/waitron/actions/runs/45442753900).

**Provisioning, 2026-10-19:** run `39267628062`, job `118111582827`, starts provisioning
at14:19:38Z and still starts another file at14:28:27Z, before cancellation at14:28:28Z.
Its log records70 completed files totalling520.5seconds. The largest is
`first-setup-empty-database.test.ts`,160.9seconds; the next is `cli-first-setup.test.ts`,52.3.
This is advancing serial work beyond the shared job's budget, not evidence of a stopped socket
or timer. The underlying cost of the largest file is not profiled by that log.

Provisioning now runs in six shards outside both light bins, with a separate coverage merge.
Its one-worker setting, test bodies and full coverage thresholds stay unchanged. The changes
job selects its dedicated gate, and the aggregate refuses a skipped merge when that gate is
selected. `scripts/ci-workflow.test.mjs` and `scripts/changed-scope.test.mjs` check the partition
and execute the aggregate refusal. All six local shards pass1,471 cases in73 files; the v8
merge retains the earlier full counts: S3725/3800, B2789/2884, F692/701 and L3333/3367.
Individual local shard wall times range from57.75 to134.90seconds, with two processes at a
time. The new layout still needs its own CI timing measurement.

**Shared bin B, 2026-10-26 (A1116):** main run `40266252596`, job `121389421810`,
took 375 seconds overall. The test step took 335 seconds after 37 seconds of setup.
Its log reports 141.56 seconds for menu, 139.46 for identity and 137.85 for workforce;
the longest file was menu's `menu-publication.test.ts`, at 28.3 seconds. The two-process
bin accumulated several large package runs. That log does not identify a single slow operation
inside those packages.

Identity and Workforce now each run `test:coverage` on a dedicated runner. Both light bins
exclude them; their own membership gates select the new jobs and `ci.needs` includes both.
The remaining bins keep the two-process cap. Package tests, Vitest settings and coverage
thresholds are unchanged. `scripts/changed-scope.test.mjs` checks each new gate independently,
and `scripts/ci-workflow.test.mjs` checks their actual pnpm partition and executes the aggregate
with each job failed. Its workflow checks read text; only hosted execution measures the new
layout's runtime. Use the changes job's scope when reading a PR result: a root-only machinery
change skips package jobs, while a manual workflow dispatch runs the full suite.

Measured for A528 over the 42 successful `main` runs that ran the test jobs, up to run
38177927525 (2026-10-11), minutes from the jobs API:

| Job                 | Median | Worst | Of which the test step (median) |
| ------------------- | ------ | ----- | ------------------------------- |
| `test-server (5)`   | 5.3    | 5.9   | 4.6                             |
| `test-server (4)`   | 3.9    | 4.2   | 3.3                             |
| `test-server (2)`   | 3.7    | 4.1   | 3.1                             |
| `test-light-b`      | 3.6    | 3.8   | 3.0                             |
| `test-server (6)`   | 3.6    | 4.3   | 3.0                             |
| `test-light-a`      | 3.4    | 3.7   | 2.9                             |
| `test-dashboard (3)`| 3.4    | 4.1   | 2.8                             |

Every other test job's median was 3.2 minutes or less. The steps beside the test step (checkout,
pnpm, Node, install, the blob upload) took 0.5 to 0.7 minutes of each job.

`test-server (5)` held the two slowest files in the package, read from the shards' `[file-progress]`
lines in runs 38177927525, 38171667214 and 38170124439: `src/bill-payments.test.ts` (140.5–208.5 s) and
`src/boot.test.ts` (163.4–186.8 s). No other server file took more than 73.6 s.

- `bill-payments.test.ts` was slow in Vitest's own deep equality, not in the product: a CPU profile
  of a local run put most of its time in `@vitest/expect`'s `keys`, `eq` and
  `iterableEquality`. Its whole-table `toEqual`s read `print_jobs`, whose `payload` is a
  `Uint8Array`, and Vitest compares a typed array one element at a time. `apps/server` now registers
  an equality tester for byte arrays (`apps/server/src/testing/byte-equality.ts`, through the
  config's `setupFiles`) that compares two arrays of one constructor with `Buffer.compare`, and
  leaves equal bytes to Vitest when either array has an enumerable own key besides its indices,
  string or symbol. Measured locally with coverage: the file fell from 44.3 s to 6.4–7.3 s; with
  the tester, `print-api.test.ts`, `receipt-print.test.ts` and `till-api.receipt.test.ts` together
  took 24.2–29.6 s.
- `boot.test.ts` is real work — a CPU profile put about half of a local run in migrating fresh
  databases and about a sixth in deriving and generating keys — so it was split, test for test, into
  `boot.test.ts`, `boot.restore.test.ts` and `boot.setup-routes.test.ts` (17.9, 14.4 and 23.4 s
  locally, each file run alone, without coverage), with their shared helpers in
  `apps/server/src/testing/boot-harness.ts`. Vitest runs one file on one worker, so a file of that
  size set a floor under its shard.
- `test-server` went from six shards to eight. Vitest 4.1.11 assigns files to shards by the sha1 of
  each file's path, sorted and cut into equal COUNTS (`BaseSequencer.shard`), so which files share a
  shard is luck. A simulation of that split over the three runs' per-file times, with the two fixes
  above applied, left the busiest of six shards with about 870 s of file time (the old shard 5 held
  about 1,080 s, the old shard 2 about 740 s at a 3.7-minute median) and the busiest of eight with
  about 690 s. (Eleven since A801: see "Runners come in two speeds…" below. Sixteen, packed by
  duration, from A938: see "The server's shards: sixteen, packed by measured duration" below.
  Twenty-four since A1297.)

Guards, each weaker than the rule: the 90-second warning above names a slow FILE but never fails a
job; the "pin each sharded package's shard count" case in `scripts/ci-workflow.test.mjs` holds the
counts, not the times; and each test job's 10-minute `timeout-minutes` (the "bounds every test job"
case in the same file) is the only one that stops a job: GitHub cancels it at 10 minutes, which fails
the `ci` check. The final `ci` job also warns when a server or stream job exceeds four minutes,
as described below.

### Inspect duration warnings before refreshing the table

A file absent from its package's duration table gets the table's mean estimate. The sequencer
keeps that fallback and emits a missing-file annotation for its shard, so you can see when the
packing uses an estimate rather than a recorded time.

The final `ci` job reads its attempt's paginated job records and prints each selected server or
stream job's wall time. It combines jobs over 240 seconds and unavailable selected-job metadata
into one advisory annotation. Skipped jobs and cancellations without an assigned runner stay
quiet. An API failure or its 45-second deadline produces an unavailable warning; it does not
change the two existing CI gates.

Inspect the job's setup and test steps before deciding to refresh the table: wall time includes
both, and a slow runner is not evidence that the packing changed. The stream job has no duration
table to refresh. Before using CI timings, check GitHub's incident history for Actions, Git
Operations, API Requests and Webhooks during those runs. Use runs without download HTTP 5xx
responses and with the slowest checkout under about ten seconds. Keep the same coverage mode
across the runs you compare.

After changing the warning, publish your feature branch and run full verification on it with
`gh workflow run ci.yml --ref "$(git branch --show-current)"`. Read that exact head's warning
step log as well as the CI result: it must show real server/stream rows without an unavailable
warning. If the gate accepted final results and completed steps before GitHub published a job's
completion time, retain that manual run's head, attempt and job ids, then make an authenticated
timing re-read of those same rows after publication. API access or parsing failures still need
repair. The local extracted-shell tests use controlled API replies and cannot establish hosted
API access.

### What to do when CI fails

A passing re-run does not explain a failure. Before you retry, read the failed step, keep its
log and record the error and whether any test ran. Check the same failure's history on `main`,
other branches and the campaign failure lists, then write down what you found.

The owner set the rule on 31 October 2026:

> Failing tests need to be fixed, but it's important to not just keep repeating the same
> test when for instance there is a problem with GitHub. We can retry later, but tests that fail
> regularly, i.e. flaky, the root cause needs to be fixed to avoid wasting time on unrelated test
> failures.

> This is not a simple rule like repeat once.

There is no fixed number of re-runs. This decision replaces blanket instructions to never re-run
or never re-run unchanged code. Choose the next action from the evidence:

- **GitHub or registry trouble.** A runner that never starts or is lost, an outage, a refused
  download or upload, or a step taking far longer than usual needs infrastructure investigation.
  Check the service status and the job's history before assigning the cause. Once the evidence
  points to the service, wait for a reason to expect a different result, such as a cleared incident
  or some hours having passed. Work on something else meanwhile. If the same failure keeps
  recurring while the service is healthy, fix the workflow's missing timeout, retry or cache.
- **A test broken by your change.** Fix the change. Re-running it does not repair it.
- **An unrelated test with the same recorded failure before.** Treat the repeated failure as a
  flaky test, a defect whose root-cause fix takes priority. Add this occurrence to the item that
  owns that fix, or create a backlog entry if none exists. Once you have recorded it, you may
  obtain a clean run to land unrelated work while the fix is pending. The clean run qualifies
  that branch; it does not fix the flaky test.
- **An unrelated test failing this way for the first time.** Investigate it as a possible real
  defect. Check changes on `main`, shared fixtures and the runner before assuming chance.

Never keep re-running in hope of green, call a later pass a fix, or skip, disable or loosen a
check to get past the failure. The rules for deliberately changed test expectations still apply.
Do not leave an item parked indefinitely with an unknown cause: if you cannot reproduce it
locally, reproduce it on the test box or add diagnostics in CI. Required checks must still pass
on the branch's current head before you land it.

### Typecheck memory targets

On macOS, updated checkouts under the same account share two compiler slots. Run each
package's typecheck from its package folder. The launcher reads that folder's package.json,
even when you pass a different project with `-p`.

- Server checks take turns using `~/Library/Caches/waitron-typecheck.lock`.
- All other packages take turns using `~/Library/Caches/waitron-typecheck.lock.other`.
  One can run alongside Server.

Keep both files in place. A waiting check prints the lock path. The compiler holds the lock
until it exits. A Server check left in watch mode can keep later Server checks waiting.
Run `lsof ~/Library/Caches/waitron-typecheck.lock` to see which processes have the file open.
If a sandbox denies access, the launcher warns and runs without a lock.
Checkouts that predate the locking launcher also run without one.

On the shared Mac, leave `~/Library/Caches/waitron-typecheck.lock.second` at mode `000`.
That keeps launchers with a second Server slot waiting on the original lock. Remove the
file only once no worktree still has that launcher and no copy of it is running.

The Mac compiler uses an 8 GiB Go memory target unless you set `GOMEMLIMIT` for the check. In the
A1645 Server measurements with TypeScript 7.0.2, peak resident memory went from 11.70–11.74 GiB at
the compiler default to 7.78–7.79 GiB with that target. The target is soft.
On 22 December the largest [A2249 samples](../superpowers/plans/2026-12-22-a2249-mac-typechecks.md)
for Server and Till were 8,616 and 5,367 MiB. Sampling can miss peaks.

CI checks `@waitron/server` in `typecheck (Server)` on GitHub-hosted Ubuntu. `typecheck` checks the
other workspace packages and keeps its existing disposable-runner routing. The required `ci`
check reads both job results. Each typecheck job has the same five-minute job limit as before.
In two warm-cache runs the AMD EPYC 7763 reached Server 172–182 seconds into the compiler step and
hit its deadline while Server was still running. Splitting the work lets the two checks run side
by side. [A1740 measurements and plan](../superpowers/plans/2026-12-01-a1740-typecheck-split.md).

Each Go compiler process gets a soft memory target (`GOMEMLIMIT`).
Disposable runners use `6GiB` and GitHub-hosted runners use `8GiB`. Go can exceed the target
while it manages time spent collecting memory. [Go garbage collector guide](https://go.dev/doc/gc-guide#Memory_limit).

In one [hosted Server pair on an Intel Xeon Platinum 8370C](https://github.com/clintongormley/waitron/actions/runs/45782727177/job/139781855396),
at the 8 GiB target the runner had at least 5.97 GiB available and the swap-out counter stayed at
zero. Server took 74 seconds and used 273 seconds of CPU time (user plus system). At the compiler
default the runner went down to 0.27 GiB available and wrote to swap. Server took 52 seconds and
used 180 seconds of CPU time. A
[full hosted probe](https://github.com/clintongormley/waitron/actions/runs/45781577832/job/139778076732)
at 8 GiB finished the job in 169 seconds on an AMD EPYC 9V45.

In the [24 November probe](https://github.com/clintongormley/waitron/actions/runs/45492983300/job/138795935538),
the previously failing `01ec75f7e0` passed `pnpm typecheck` in 94 seconds, with 123 seconds for the
job. The runner session peaked at 11.39 GiB on a guest with 15.62 GiB of visible RAM and zero swap.
Kernel logs and the recorded memory-kill counters showed zero kills. `GODEBUG=gctrace=1` reported a
Server heap peak of 8,155 MB, about 2 GiB above the target. Server's check took 30.3 seconds. The
guest measurements cover one tuned run. The earlier failures supplied exit logs without peak
memory or kernel records. Recheck the disposable setting if typecheck exits 137 again or takes over 4m30s.

On a disposable-runner probe, add `GODEBUG=gctrace=1` to `pnpm typecheck`. To capture the runner's
memory alongside the compiler trace, read `memory.peak` and `memory.events` for the group named by
`/proc/self/cgroup`, and keep the kernel memory-kill log.

#### When a hosted typecheck reaches its deadline

Read the last package start and completion lines alongside the runner samples. Hosted typecheck
prints the CPU model and samples available memory, peak memory, swap-in and swap-out counts,
memory-kill counters and kernel stall readings.
Exit 124 means the job ran out of time inside the compiler step, or setup used that time before the
compiler could start. A compiler error keeps its own exit code. If GitHub cancels the entire job and
there is no step exit or log, you have no compiler result. Both intentional timeouts on responsive
runners kept their step logs in the [step and job deadline control](https://github.com/clintongormley/waitron/actions/runs/45783712133).

#### Where Server's typecheck spends time

The first code-selected main run after the setting landed used `GOMEMLIMIT=6GiB` on a disposable
runner. The full typecheck passed in 101 seconds, including Server's 35 seconds.
[CI job on `b12dd975fa`](https://github.com/clintongormley/waitron/actions/runs/45500205679/job/138821864840).

On 24 November, a Mac checkout at `2cade3db07` ran
`pnpm --filter @waitron/server typecheck --extendedDiagnostics --generateTrace <trace-dir>`
with heap profiling enabled. The check passed and reported 13,276,566 type instantiations, when
the compiler fills in a generic type's parameters. Its four checker dumps contained 648,313
type records with declarations from Drizzle's database schema and query types, 270,987 from Hono's HTTP handler and
response types, and 122,060 from Vitest's assertion types. These counts include repeated records
across checkers.

The summed file-check time was 123.38 seconds across 4,107 files. The busiest individual file
was `apps/server/src/setup-api.test.ts` at 1.55%, followed by the shared HTTP error boundary
at 1.47% and the database backup evidence check at 1.32%. The setup tests spent time building
typed error fixtures, the error boundary on the JSON response with error parameters and the
backup check on reading table definitions. The earlier trace also put the error boundary and backup check
near the top, while different Server test files led that run.

The shared error boundary's disk-full response was an expensive expression in both traces.
An `object` annotation on its error parameters kept the exact same instantiation count in
three alternating baseline and changed runs with four Go processors. Peak resident memory
changed from 15.00 to 11.20, 14.60 to 14.67, and 12.11 to 12.92 GiB.
The peak reduction fell short of 20% in two of the three comparisons, so the error boundary
keeps its existing types.

### A job far over its usual time on unchanged code: read the runner's setup times first

Use the [failure rule above](#what-to-do-when-ci-fails) to decide whether to re-run. The two
incidents below retain the runner-timing evidence from 16 October 2026.

A test job that runs several times its usual length can be a slow RUNNER rather than a slow file.
The tell is in the job's own log, before any test starts: the pnpm self-install
(npm's `added 1 package in …` line, printed while `scripts/ci-setup-pnpm.sh` runs) and `pnpm install` (`Done in …`) take
several times what they take on other runs, and then every file is slower by about the same factor.
A slow file is the opposite: setup as usual, one file stretched.

The two cases, both on 2026-10-16:

- Run 38947429454 attempt 1, `test-server (4)` (job 117130599004, region centralus), cancelled at its
  10-minute limit with 20 files finished. Its self-install took 6 s and its install 18.9 s; attempt 2
  on the same head (job 117136086883, also centralus) took 985 ms and 4 s, and passed in 2 min 49 s.
  For the 20 files both attempts finished, the `[file-progress]` times summed 1,766.4 s against
  265.0 s — 6.7 times — and no file was less than 4.4 or more than 7.3 times slower. No
  `provisioning.database_holder_frozen` line appears in attempt 1's log.
- Run 38932759150, `test-venue-service (1)` (job 117080878600, region eastus2): self-install 13 s and
  install 54.5 s, against 1 s and 3.1 s on run 38921822907's passing shard 1 (centralus). There the
  slowness also let the venue watchdog kill a test worker (testing-guide.md, "A file of synchronous
  database work gets no timer turn unless `useVenueDb` yields one", fixed in #1815).

How rare: over CI's latest 60 runs (created 2026-10-16 12:28:48Z to 19:59:00Z), every attempt (the
jobs API with `filter=all`), 1,084 `test-*` jobs other than the merge jobs ran; two took more than
twice their group's median successful time, and they are the two above. What made those runners
slow is inside GitHub's machine and not measured here; the region does not explain it, since
centralus served both the slow and the fast `test-server (4)`.

What is kept when it happens: the job log always carries the two setup times. A `test-venue-service`
shard cancelled at its limit also keeps its sampled load and memory (`resources.log`, "A failed
venue-service shard keeps its browser start-up record" below); no other test job samples the runner.

### Runners come in two speeds, and the busiest shard is the one that crosses 4 minutes

A801 (2026-10-18). `test-server (7)` ran 3.9, 3.6 and 4.0 minutes on the three `main` runs before
30498070b, then 5.8 to 6.1 on the five from 30498070b to 585719547, though 30498070b changed no file
under `apps/server`. Earlier `main` runs the same day had already taken 6.0 and 5.6 (4ce6c6523,
45ce9e66d).

- **Nothing in the shard changed.** Its `[file-progress]` lines on run 39051766762 (8fa9669ff, 4.0
  min) and run 39068745456 (bb69ea3ea, 6.1 min) name the same 92 files; every file was slower on the
  second, about 1.5 times, and Vitest's import time rose with it (130 s against 221 s). The two jobs'
  pnpm set-up and install steps were within a second of each other, so this is not the stalled
  runner of the section above.
- **The shards show two speeds.** Vitest's `Duration` for each server shard over seven `main` runs
  (39047556649 to 39071289190): shard 2 took 135–143 s or 202–221 s, shard 7 187–203 s or 316–326 s,
  1.5 to 1.65 times apart; most other shards split the same way, with a few runs in between. About
  four in five of the 56 shard jobs ran at the slower speed. Region does not decide it: centralus
  ran shard 4 at 149 s on one run and at 235 s on another. On pull-request runs the same day shard 7 took either 3.7–4.0 or
  5.6–6.1 minutes, which reads as five slower draws in a row on `main`, not a change.
- **Shard 7 holds the most work.** Vitest 4.1.11 sorts the files by the sha1 of each one's path
  under the package root (`/src/…`) and cuts the list into equal counts (`BaseSequencer.shard`). A
  replay of that split over run 39068745456's per-file times put the same 92 files in each shard as
  the run did, and shard 7 at 1,257 file-seconds against 818–969 for the others. On that run the
  other seven server shard jobs took 4.3–4.8 minutes.
- **About a third of that shard's work was scrypt, much of it test set-up.** A CPU profile of shard
  7's files run locally put `scryptSync` at about 30% of the busy time. Counting the calls (a
  temporary log in `hashSecret` and `verifySecretAsync`, locally without coverage): 3,516 hashes and
  1,210 checks, at about 32 ms each. The shared fixtures under `apps/server/src/testing/` hashed the
  same literal PINs and passwords for every test (`venue-fixtures.ts` alone 620 hashes, 20 s), and
  `restore.test.ts` encrypted the same backup artifact, with its N=2^17 key, for nearly every case.
  The largest single caller, `createJoinRequest` through `testing/enrol.ts` (691 hashes, 22.5 s), was
  the product minting a device token, and stayed (since A1439 that mint is a SHA-256, not scrypt).

The fix: `fixturePinHash` and `fixturePasswordHash` (`apps/server/src/testing/known-secret-hashes.ts`)
hash each distinct secret once per test file, the fixtures and the heaviest set-up functions use
them, and `restore.test.ts` encrypts each distinct archive once. On shard 7's 92 files locally, with
coverage and four workers, alternating old and new code twice on a busy machine (load average
14–22): 670 and 747 s of CPU before, 650 and 554 s after. `test-server` went from eight shards to eleven: the same
replay put the busiest of eleven at 864 file-seconds before the fixture change (nine: 1,136; ten:
953; twelve: 945, because a cluster of heavy files then falls together). (Sixteen, packed by
duration, from A938, 2026-10-21: see "The server's shards: sixteen, packed by measured duration"
below. Twenty-four since A1297.)

What this does not fix: `src/invoice-pdf.test.ts` took 162 s on run 39068745456, a floor under
whichever shard holds it. Local wall times were no guide here: the same old code took 138.7 s and
197.2 s on consecutive runs beside other sessions' tests.
(2026-11-08, A1451: `width()` in `apps/server/src/invoice-page.ts` now remembers each text's
measured width. Locally, without coverage, the file's tests took 27.6-28.8 s before and 13.3-14.3 s
after, with two cases added; its CI time after the change was not measured here.)

<a id="the-tills-shards-seven-because-the-work-outgrew-two"></a>
<a id="till-ci-group-count"></a>

### The Till’s twelve CI groups

**20 December 2026, A2128: the Till runs in twelve groups; groups 10 to 12 always run on GitHub's
runners.** Summed `[file-progress] end` seconds over the Till jobs, keeping the last timing of
each path within a job, rose from 6,245 (897 files, nightly 48456007747, 10 December) to 9,280
(956 files, nightly 50569239487, 20 December). The two runs differ in revision, runner and file
set, so how much of the rise is the suite is not established. On the
20 December run the nine test steps took 343–456 s, 392 s on average, and group 7 hit the 450 s
deadline, so its unfinished files are missing from that sum. Waitron Cloud's runners still admit
only `test-till-1` to `test-till-9` (`scripts/disposable-tests/ci-identity.mjs:4` and
`deploy/disposable-tests/session.py:68` in waitron-cloud at `58d3f5ed2`), so the `test-till`
job's `runs-on` sends a group above 9 to `ubuntu-latest` on every attempt, and the planner's
`test-till` row carries `"server":9`: it counts twelve jobs, as the queue watchdog's inventory
needs, but places at most nine on the server. Guards: "keeps till shards above 9 on GitHub's
runners on every attempt", weaker than its name (a pull request's attempts 1 and 2 only), and the admitted list in
"gives every server job the name and label its runner accepts", both in
`scripts/ci-workflow.test.mjs`, and "places no more of a family on the server than its server
limit" in `scripts/ci-hosted-route.test.mjs`. Once Cloud admits `test-till-10` to `test-till-12`
(Cloud item D737), remove the cap and the `server` field together, raise `test-till` to 12 in that
admitted list, and delete "keeps till shards above 9 on GitHub's runners on every attempt".

A1027 moved the Till to nine groups on 5 December 2026 using the table available that day.
CI merges every group's coverage report. The sequencer assigns whole files. A1870 moves the three
equipment and profile suites out of `src/till-app.test.ts` into
`src/till-app-device-management.test.ts` so they can run in a different group.

**14 December 2026, A2047: the Till's test step gets 450 seconds, not 360; still nine groups.**
"Run the till shard" step times on coverage-on nightly runs: 48456007747 (10 Dec) 229–311 s;
48697460350 (11 Dec) 250–353 s; 49055941166 (13 Dec) 291–366 s, group 5 hit the deadline;
49197980658 (14 Dec) 282–367 s, groups 1, 3, 7 and 8 hit it (exit 124). PR run 49199030810
(coverage off) took 247–367 s, group 8 hitting it. Summed `[file-progress] end` seconds over the
757 files in both the 10 and 14 December nightlies rose about 30%; the 389 files under 3 s on
10 December rose 27%. The two runs differ in revision and runner, so how much of the rise is the
suite and how much is runner load is not established. A quiet night
already reached 353 of 360 s. More groups are not possible yet: Waitron Cloud's disposable runners
accept only `test-till-1` to `test-till-9` (`scripts/disposable-tests/ci-identity.mjs:4` and
`deploy/disposable-tests/session.py:85` in waitron-cloud at `0f1be3144`), and a new group needs
that support published first ([server-routed jobs](#disposable-server-test-runners)).
In runs 49197980658 and 49199030810 and four PR runs from 14 December (49201672211, 49198527200,
49196144305, 49194406218), every Till job ran on GitHub's runners and took at most 39 s before the
test step and at most 8 s after it: 39 + 450 + 5 s grace + 2 s snapshot + 8 = 504 s of 600, plus the wide-file lookup (about 2 s on 10 December, bounded at 20 s). 450 s does not keep the reserve the
[other packages' limits](#a-browser-shard-reports-before-its-job-limit) keep for two one-minute
upload attempts and a 30-second margin, which would give 404 s for 39 s of setup: a Till run that
ends near 450 s and whose first coverage upload attempt times out can reach the ten-minute job limit
before the retry finishes. On the 12 December nightly (48918544741) Till groups 1 and 2 ran on
server runners and took 47 and 43 s before the test step and 10 and 9 s after it:
47 + 450 + 5 + 2 + 10 = 514 s of 600, and the reserve would give 396 s. No run here had a cache miss.

The following measurements record the earlier move from two groups to seven.

A929 (2026-10-20). On four runs (39392294060, 39394031377, 39397847779, 39398967206), timed from the
first to the last line of each job's log, `test-till (2)` took 7.7 to 9.1 minutes and `test-till
(1)` 4.9 to 6.4. The steps before the tests (checkout, pnpm, Node, install, Playwright) took about
30 s in each job of run 39398967206; the test step took 261 s in shard 1 and 477 s in shard 2.

- **More work in one shard.** On those four runs the two shards' `[file-progress]` times summed to
  2,000 to 2,262 file-seconds: shard 2 held 1,162 to 1,363 of them, shard 1 699 to 899. On three of
  the runs (all but 39397847779) the split was the same, 231 files in each shard, and shard 2's
  always summed more (1,162 to 1,301 against 699 to 848), so the gap travels with the files. The
  runner moved the totals too: shard 1's same files took 699 file-seconds on run 39398967206 and 846
  to 848 on the other two. Vitest's reported duration was 0.36 to 0.38 of a shard's file-seconds in
  all eight jobs (259 s for 699 and 475 s for 1,301 on run 39398967206).
- **No large cost shared by every case in the two biggest files.** Shard 2 held three files of 108
  to 145 s each, `src/till-app-drafts.test.ts`, `src/till-app-parties.test.ts` and
  `src/screens/till-counter-cleanup.look.test.ts`; shard 1 held `src/till-app.test.ts` (103 to 143
  s). Run alone locally, the first two's 410 and 565 cases took 292 and 298 s in all, and the
  fastest case of each took 0.09 and 0.08 s, so a cost every case pays could be at most about 37 and
  44 s of those files; the look test's 16 cases each take several screenshots.
- **Why seven.** A replay of Vitest 4.1.11's split (the sha1 of each path under `apps/till`, sorted,
  cut into equal counts) over those runs' per-file times put the same files in each of the two
  shards as the runs did. Over each run's own file names the busiest shard of four would hold 751 to
  892 file-seconds, of five 536 to 628, of six 517 to 611 and of seven 472 to 562, because the heavy
  files sort close together: on run 39398967206 (462 files) the look test and
  `till-app-drafts.test.ts` come 235th and 263rd, so they share a shard at five, six and seven, and
  with `till-app-parties.test.ts` (338th) all three share one at four. On the 477 names this branch
  runs on (run 39397847779 has the same files as the branch head) the two come 240th and 270th: six
  shards split them and seven do not, so there the busiest of six (517) was lighter than the busiest
  of seven (562). Seven was chosen on the random orders below, not on the current names. Names
  change with every new file, so the choice was also tested over 300 random orders per run: the
  busiest of seven held at most 535 to 588 file-seconds in nine orders out of ten, against 587 to
  640 for six. Halving the four heaviest files in that model lowered the busiest shard by only about
  40 to 70 file-seconds, so they were left whole.

The replay predicted the busiest test step at about 175 to 210 s (0.37 of 472 to 562 file-seconds).
Measured on run 39404947291, which is this change plus a one-line comment in
`apps/till/src/main.ts`, because the change alone touches only CI's own files and documents, for
which CI's `changes` job answers `code=false` and runs no package's tests: the seven test steps took
72 to 199 s and the jobs 108 to 240 s, and `test-till-merge` passed over the seven blobs. The
busiest was shard 4, as the replay put it, and at 240 s its job sits at the four-minute line.

The 24 November split moved cancellation and credit, reopening a printed bill, and
the paid unserved dishes confirmation group into `till-app-parties-closing.test.ts`. The
duration table gives that file and `till-app-parties.test.ts` separate weights.

### The server's shards: twenty-four after A1297

A1297 (3 November 2026) runs the server's ordinary tests in twenty-four
duration-packed shards, up from twenty, after refreshing the duration table from
attempts 1–3 of PR run 41551662181 (1,210 files). The coverage merge now expects
twenty-five blobs: the twenty-four shards and the stream job.

The choice comes from a packing model, not from a hosted run. It packed the files
with the real `balancedShards` function over the refreshed table, then timed each
shard with every file at its slowest of the three attempts: a shard's test step
counted as its files' seconds divided by four workers plus 10.5 seconds, plus an
assumed 39 or 51 seconds for the rest of the job. The slowest job came out at
286–298 seconds for twenty shards, 265–277 for twenty-two, 257–269 for
twenty-three and 248–260 for twenty-four. Twenty-four is the first count whose
upper figure is at least ten seconds under 270. The model script is kept in the
Task 5 comment on PR #2418.

Measured on PR run 41556523522 (head `457069e8b6`): the twenty-four
`test-server (N)` jobs took 143–244 seconds, and `test-server-merge` passed over
the twenty-five blobs. That is one pull request run; A1297 is judged on two main
runs.

The shard-count check in `scripts/ci-workflow.test.mjs` pins twenty-four. It
reads workflow text, not what Vitest runs.

### The server's shards: twenty after splitting the recovery suites

The following A1137 measurements describe the earlier twenty-shard layout. The current
layout is described [above](#the-servers-shards-twenty-four-after-a1297).

When a server job exceeds four minutes, check whether one file dominates before
adding runners. A1137 (2026-10-26) splits the slow recovery suites and runs twenty
duration-packed shards. You still merge their coverage with the separate stream
job; the test commands, coverage thresholds and four-worker limit keep their
previous settings.

Main run `40362707290` had 1,034 measured server files totalling 12,571 file-seconds.
The slowest shard jobs took 348 and 336 seconds. Their largest files were
`first-setup-start-again-backup.test.ts` (292 seconds) and
`first-setup-backup-lease.test.ts` (277 seconds); neither file was in the duration
table. On runs `40358961862` and `40358601734`, those files took 349/345 and
302/276 seconds. Moving either whole file cannot meet a four-minute job target.

The two files now each occupy three suites; `setup-first-backup-api.test.ts`,
which took 223–227 seconds on those runs, occupies two. Each original test block
keeps its assertions, setup and waits. The table refresh uses six successful main
runs (`40362707290`, `40358961862`, `40358601734`, `40357741507`, `40356182742`,
`40347986969`) for unchanged files. The eight split files and the newly added
venue-privacy API file use hosted measurements from PR run `40384194599`.
That first run used local coverage timings for the split files; its twenty shard
jobs took 164–266 seconds, median 244. Its logs contain each of the 1,040 selected
ordinary-shard paths exactly once, and its server coverage merge passed.
_2026-11-04, A1131bc slice 4: `first-setup-start-again-backup.test.ts`,
`first-setup-backup-lease.test.ts` and `setup-first-backup-api.test.ts` are deleted with the old
recovery._

A four-worker scheduling model over the three newest measured runs, with an assumed
55 seconds of job overhead and equal-duration subdivisions, estimated 265–284 seconds
for sixteen shards and 230–247 seconds for twenty. These are estimates, not hosted
results. Replaying the first hosted run's measured file times with the refreshed
split estimates gives a 240-second slowest job at twenty shards and 234 seconds
at twenty-two, with the same assumed overhead. The pull request records final
hosted timings; refresh from logs when the estimates drift again.

The shard-count check in `scripts/ci-workflow.test.mjs` pinned twenty then.
It reads workflow text; the duration sequencer's tree-walk guard still does not
prove which files Vitest executes or that the estimates are fresh.

### Refresh after the held-setup suites grew

The following A1252 measurements describe the twenty-shard layout and the duration table before
A1297 refreshed it. The current layout is described [above](#the-servers-shards-twenty-four-after-a1297).

A1252 (31 October 2026) keeps twenty shards. On the newest ten successful main
runs that executed server tests, shard 7 took 239–552 seconds and shard 3 took
201–337 seconds. The latest three runs (`41174582937`, `41174680766`,
`41175259965`) measured `first-setup-start-again-held.test.ts` at 489–499 seconds
and `first-setup-database-holdings.test.ts` at 249–288 seconds. Neither file was
in the committed duration table. Repacking other files cannot shorten a single
file that already exceeds the job target.

The first slice splits only the holdings-reader cases into the original suite
and its `-damage` and `-ledger` siblings, with unchanged shared helpers and hooks
in `apps/server/test/setup-holdings-fixture.ts`. All 35 test declarations retain
their parameter tables, assertions and timeouts. Hosted PR run `41190126243`
measured these three suites at 77.8, 97.4 and 46.8 seconds respectively.

The second slice splits the held-setup cases into the original suite and its
`-damaged`, `-journals`, `-recovery` and `-wipe` siblings. Their shared mocks and
hooks live in `apps/server/test/start-again-held-fixture.ts`; retained-record
readers stay in `apps/server/test/start-again-deleted.ts`. The three fresh-box
restore cases added by A1131 in PR #2335 travel with the other wipe cases.
All existing test bodies, parameter tables and timeouts are retained.

Hosted PR run `41198792682` measured these five suites, including A1131's
three additional cases, at 153.1, 135.7, 110.0, 164.9 and 105.0 seconds respectively.
Those measurements replace the earlier reviewed candidate's timings in the
table. Three later main runs that execute all server shards remain the
qualification for the four-minute target.

The refresh uses ordinary server-shard logs from the newest six successful main
runs that actually ran them: `41175259965`, `41174680766`, `41174582937`,
`41174376178`, `41170107932` and `41169670010`. Feed only `test-server (N)` logs
to `scripts/test-durations.mjs`, since other packages use the same file-progress
format and can reuse relative file names. The split entries use the hosted
measurements above; the other entries retain the six-main medians.

### The server's shards: sixteen, packed by measured duration

The following A938 measurements describe the earlier sixteen-shard layout. The current
layout is described [above](#the-servers-shards-twenty-four-after-a1297).

A938 (2026-10-21). On six `main` runs (39425472781, 39444354037, 39449527877, 39500330558,
39503634628, 39507125783) the slowest of the eleven `test-server (N)` jobs took 349 to 410 s, and on
branch run 39502248529 `test-server (11)` took 454 s. A job's time here is its `completed_at` minus
its `started_at` in `gh api "repos/clintongormley/waitron/actions/runs/<run>/jobs?per_page=100&filter=latest"`.
A file's time is the seconds on its `[file-progress] end` line in the job log, and a shard's
"file-seconds" is the sum of its files' times. The measurement notes are in
`/Users/clintongormley/waitron-campaign-b/a938-measure.md` and the replay scripts and their input in
`/Users/clintongormley/waitron-campaign-b/a938-model/`, outside the repository.

- **Not the setup.** Over the 66 shard jobs of those six runs, a job's time minus its test step's
  time was 35 to 74 s, median 48 s.
- **More work, from one change.** The slowest job of each `main` run was 241 to 294 s on the runs
  from 2026-10-19 12:00Z up to A679 (#1752, run 39381991396), and 349 to 415 s from it on. A679
  added 61 server test files, which took 1,754 of about 10,000 file-seconds on run 39507125783.
- **A few heavy files, much of their time spent deriving the same key again.** Over the six runs
  (the lower middle of six values): `src/first-fiscal-hour.e2e.test.ts` 197 s, which boots the real
  entry point twice per restart test; `src/hour-recovery-placement-1/2/3.test.ts` 169, 154 and
  149 s, which asked for 121, 133 and 94 repeated scrypt derivations at N=2^17 on identical inputs,
  from the test helper and from the product's preview, validate and restore steps each decrypting
  the same archive; `src/first-setup-unused-pdf.test.ts` 151 s, one 84 s test building three
  fixtures; `src/invoice-pdf.test.ts` 119 s, its slowest test's time, without coverage, 95% under `width()`
  (`apps/server/src/invoice-page.ts:47`), about 4.5 times slower under coverage. (2026-11-08, A1451:
  `width()` now remembers each text's measured width; see "What this does not fix" above.)
- **The split put heavy files together.** Vitest 4.1.11 sorts the files by the sha1 of each path and
  cuts the list into equal counts (`BaseSequencer.shard`), so which files share a shard depends only
  on their names. `python3 -I replay2.py files.txt` in the model folder replays that split
  (`replay-verify.py` reproduces every file's shard in all six runs). It estimates a job as 0.262 ×
  its shard's file-seconds + 48 s, which predicts 347 to 395 s for the slowest job against a
  measured 349 to 410 s. "Random p90" is the worst run's 90th percentile over 300 random orderings
  of each run's file names (A929's method):

  | shards | slowest job, today's names / random p90 | the same, with the scrypt memo's local savings |
  | ------ | --------------------------------------- | ---------------------------------------------- |
  | 11     | 395 / 417 s                             | 371 / 386 s                        |
  | 14     | 333 / 357 s                             | 329 / 330 s                        |
  | 16     | 298 / 330 s                             | 298 / 302 s                        |
  | 18     | 303 / 316 s                             | 303 / 288 s                        |
  | 20     | 269 / 293 s                             | 258 / 265 s                        |
  | 24     | 259 / 260 s                             | 259 / 240 s                        |

  Those savings are the earlier local memo's (0.45 of the time for the three hour-recovery files);
  the shipped cache saved less on `hour-recovery-placement-1` locally (70.0 and 69.7 s against 95.2
  and 111.8 s), so these figures are optimistic. Even with the memo, the hash split reaches about
  240 s only at about 24 shards, and today's names at 24 still give 259 s, because heavy files fall
  together by hash.

**The change has two parts.**

1. **A derived-key cache for the tests.** `apps/server/src/testing/derived-key-cache.ts`, installed
   for every server test file by `apps/server/src/testing/derived-key-cache-setup.ts` through the
   config's `setupFiles`, answers a scrypt derivation whose passphrase, salt and cost it has already
   seen from memory; any other input is derived for real, and a failure is never stored. The cache
   lasts one test file: a review probe ran three files under the default config and each started at
   zero, while under `--no-isolate` they shared it. The setup file runs only in Vitest's own workers,
   so a child process a test starts with `execFile` derives for real (read, not measured). Measured
   locally on `src/hour-recovery-placement-1.test.ts` with coverage, with the setup line in and out
   alternately at a load average of about 9 to 12: 70.0 and 69.7 s with it, 95.2 and 111.8 s
   without. That file asked for 164 keys, and 43 were derived. One N=2^17 derivation took about 175
   to 195 ms on the Mac they ran on (two measurements, Node v26.11.1: 175–182 ms and 186–193 ms).
   A restore from a backup file then derived at preview, staging and the next start.
   **2026-11-16:** the archive-key reuse change supersedes that part of the historical receipt;
   [the current rule](conventions-data.md#archive-keys-and-certificate-opening) uses two derivations
   across an uninterrupted setup and restart, with no persisted derived key.

2. **Packing by measured time.** `apps/server/vitest.config.ts` names
   `scripts/vitest-duration-sequencer.mjs` as its sequencer, with the committed table
   `apps/server/test-durations.json` (seconds per test file, keyed by its path under `apps/server`).
   Every shard computes the same packing and keeps its own part: files are taken longest estimate
   first (ties by path) and each goes into the shard whose estimates sum least so far. Each shard
   prints one stdout line, `[duration-sequencer] shard i/n: <files> files, <seconds> estimated s, <k> absent
   from the table`, followed, on the same line, by the absent files' names.

   Since 8 November 2026, absent files also produce one stderr annotation per affected shard.

**Why packing, and why 16.** `python3 -I balanced.py files.txt old.kv` and
`python3 -I firsttable.py files.txt` in the model folder pack each run with a table built from the
other five (leave one out), so the table never sees the run it is judged on, and judge the run on its
own times with the local scrypt memo's savings applied (`memo` in the scripts); the shipped cache saved less than the memo on the one file measured above, so these figures may be optimistic too. "Sim" is a simulation of four files at a time
(`maxWorkers: 4`), longest first, plus 48 s:

| shards | busiest file-seconds per run | slowest job (0.262 ×) | slowest job (sim) | median job (sim) |
| ------ | ---------------------------- | --------------------- | ----------------- | ---------------- |
| 14     | 722–793                      | 237–256 s             | 230–260 s         | 212–227 s        |
| 15     | 675–739                      | 225–242 s             | 221–260 s         | 202–217 s        |
| **16** | **622–676**                  | **211–225 s**         | **214–260 s**     | **194–208 s**    |
| 17     | 596–669                      | 204–223 s             | 205–260 s         | 186–195 s        |

The sim's 260 s ceiling at every count is one file: `src/first-fiscal-hour.e2e.test.ts` took 255 s on
its slowest run, and no packing goes below its longest file. Fifteen puts the modelled slowest at
242 s, at the line, and the suite is growing: from run 39169930434 (2026-10-18; 745 files, 6,339
file-seconds) to run 39507125783 (872 files, 9,957 file-seconds) the file count grew 17% and the
file-seconds 57%. Sixteen gives 211 to 225 s with room to grow. The repository is public
(`gh repo view --json visibility` printed `PUBLIC`), so the five extra jobs run on standard runners at
no charge.

**A file absent from the table is packed at the table's mean and started first in its shard.**
`python3 -I stale.py files.txt old.kv` in the model folder judged a table taken from run 39169930434, from before
A679, which lacks 137 of today's 872 files (2,541 file-seconds, a quarter of the suite). Worst shard
job per run, simulated: at 16 shards, 279 to 332 s with the absent files started by their estimate,
230 to 260 s with them started first (at 15: 297 to 353 s against 249 to 267 s). So with the absent
files started first, as the sequencer does, even a table missing a quarter of the suite (230 to
260 s) does better than a sixteen-way hash split would (298 s on today's names, 302 s at the random
p90, modelled with the memo); started by their estimate, it would not (279 to 332 s). A stale table
makes the shards less even; it does not drop or repeat a file.

**Refreshing the table.** When a server shard drifts past 4 minutes, or the `[duration-sequencer]`
lines name many absent files, rebuild the table from the newest six successful `main` runs that ran
`test-server` (their jobs include `test-server (1)`), keeping the logs outside the worktree:

**8 November 2026:** first inspect setup and test timing, then use qualified runs in the same
coverage mode, as described in [Inspect duration warnings](#inspect-duration-warnings-before-refreshing-the-table).
Crossing four minutes alone does not establish that the table needs refreshing.

```bash
dir=$(mktemp -d); for run in <six run ids>; do
  gh api --paginate "repos/clintongormley/waitron/actions/runs/$run/jobs?per_page=30&filter=latest" \
    --jq '.jobs[] | select(.name | startswith("test-server (")) | .id' |
  while read -r id; do gh run view --repo clintongormley/waitron --job "$id" --log > "$dir/$run-$id.log"; done
done
node scripts/test-durations.mjs apps/server/test-durations.json "$dir"/*.log
pnpm exec prettier --check apps/server/test-durations.json
```

`scripts/test-durations.mjs` takes each file's median over the logs (the mean of the middle two for
an even count), rounded to 0.1 s, at least 0.1 s. If no log holds a `[file-progress] end` line with a time, it writes nothing, prints `no file measurements found in the logs; <out> left unchanged` and exits 1. The models above used the six runs named at the top
of this section (872 paths). The table was previously rebuilt after #1929 landed, from the
six newest `main` runs that ran the server shards (39449527877, 39500330558, 39503634628,
39507125783, 39518421998, 39530877061): 66 logs, 877 paths, the five more being #1929's new test
files.

**9 November 2026, A1398:** the table was refreshed from the 24 ordinary server-shard logs of
[nightly 42550200310, attempt 1](https://github.com/clintongormley/waitron/actions/runs/42550200310/attempts/1),
head `b267e7eb4e83367943326c8bfb97fb1c72a4f73f`: 1,282 timed paths, coverage on, one sample per file.
The table keeps 1,281 rows after omitting `src/tunnel-http.test.ts`, retired by PR #2543.
All 24 shards passed; image smoke failed separately. The watcher approved this single-run
exception on 9 November at 09:37, including its slowest checkout of 16 seconds rather than
[the roughly ten-second criterion](#inspect-duration-warnings-before-refreshing-the-table).
The checked GitHub incident history showed no relevant incident overlapping the run; no download
HTTP 5xx appeared in the 24 server logs. This refresh supplies measured file weights; it establishes
neither a speed comparison nor whole-run qualification.

**18 November 2026.** The server refresh uses the 24 passing, coverage-on server shards in
each of three nightly attempts. The slowest checkouts took 10, 9 and 10 seconds. The shard logs
showed no download HTTP 5xx, and GitHub's incident history showed no overlapping incident
affecting the checked services. Vitest discovered 1,456 files with the ordinary CI shard
exclusions, and 119 still use the fallback, down from 213.
[Nightly 43350911465](https://github.com/clintongormley/waitron/actions/runs/43350911465/attempts/1),
[nightly 43140303337](https://github.com/clintongormley/waitron/actions/runs/43140303337/attempts/1),
[nightly 42944859790](https://github.com/clintongormley/waitron/actions/runs/42944859790/attempts/1),
[GitHub incident history](https://www.githubstatus.com/history).

To reproduce this refresh, collect the 72 ordinary server-shard logs from attempt 1 of those
runs in `$dir`. Use `runs/$run/attempts/1/jobs` in the download command above to select the job IDs.
These commands give the fresh rows precedence and keep earlier rows only for paths tracked in
the measured checkout.

```bash
base=c4e264db3e
git show "$base:apps/server/test-durations.json" > "$dir/prior.json"
git ls-tree -r --name-only "$base" -- apps/server | sed 's|^apps/server/||' > "$dir/server-paths"
node scripts/test-durations.mjs "$dir/measured.json" "$dir"/*.log
jq -sS --rawfile paths "$dir/server-paths" '
  ($paths | split("\n") | INDEX(.)) as $tracked
  | (.[0] * .[1]) | with_entries(select(.key as $key | $tracked | has($key)))
' "$dir/prior.json" "$dir/measured.json" > "$dir/refreshed.json"
```

The suite `apps/server/scripts/bench/build-year.test.ts` gets a 37.1-second weight from
35.1, 81.5 and 37.1 seconds in those nightlies. A replay using four workers and each held-out night's
largest observed setup and teardown overhead put the slowest shard at 185 to 206 seconds
across the three samples. The cancelled PR shard reported 286.0 seconds for the suite, and
the nearby passing job reported 43.3. Both used the same layout with coverage off.
For the 15 files that finished in both jobs, including this suite, dividing each triggering
time by its passing time gave a median ratio of 4.30. The broader slowdown's cause remains
unknown. Keep the suite together on this evidence.
If it repeatedly takes most of a shard's budget, check which cases account for the time
before splitting it. [Triggering shard](https://github.com/clintongormley/waitron/actions/runs/44240361296/job/134586881982),
[passing shard](https://github.com/clintongormley/waitron/actions/runs/44241139118/job/134589297275).

**2 December 2026, A1789.** The refresh uses six recent full `main` runs in which all 24
ordinary Server shards passed with coverage on and the slowest checkout took at most 10
seconds. The longest checkout steps were 10, 9, 9, 9, 10 and 10 seconds, in the order linked
below. The shard logs showed no download HTTP 5xx, and no relevant GitHub incident overlapped
the runs. Collect all 144 ordinary Server shard logs from attempt 1 of the linked runs
(41 GitHub-hosted and 103 self-hosted) and run the rebuild above with base
`7301f35676bca1621e12d8052d0c0177d555b5b5`. No row from the earlier table was kept without a
fresh measurement. Vitest listed 1,672 files at that base with the ordinary Server CI
exclusions. The number using the fallback dropped from 372 to 50.
[28 Nov manual](https://github.com/clintongormley/waitron/actions/runs/46170332175/attempts/1),
[28 Nov nightly](https://github.com/clintongormley/waitron/actions/runs/46097337535/attempts/1),
[27 Nov nightly](https://github.com/clintongormley/waitron/actions/runs/45927524956/attempts/1),
[23 Nov nightly](https://github.com/clintongormley/waitron/actions/runs/45099556798/attempts/1),
[19 Nov nightly](https://github.com/clintongormley/waitron/actions/runs/44443270320/attempts/1),
[13 Nov nightly](https://github.com/clintongormley/waitron/actions/runs/43350911465/attempts/1),
[GitHub incident history](https://www.githubstatus.com/history).

**29 December 2026, A2422.** Server part 24 of nightly 52432737975 was stopped at its 404-second
limit with four files still running and seven not started. The table missed 341 of the files that ran.
The refresh uses the 143 passing coverage-on server logs of the six full `main` runs linked below and
the rebuild above with base `cd4716ecee02ab06797b244af53d8ee9bad27524`; the stopped part's log is left
out, and no earlier row was kept without a fresh measurement. Only the 28 December manual run succeeded
as a whole: four of the others failed and the 27 December manual run was cancelled, but all their
server parts passed apart from the stopped one. The slowest checkout took 1 second, a text search of
the logs found no download HTTP 5xx, and GitHub listed no incident from 25 to 29 December. Vitest listed
1,954 files at that base with the ordinary Server CI exclusions; the number using the fallback dropped
from 342 to 1.

The first four runs were on our own test machines, as were seven parts of the 28 December manual run;
its other 17 parts and the whole 29 December nightly were on GitHub's. Among files that took over 3
seconds in the 27 December nightly, the median file took 1.64 times as long on GitHub's machines on 28
December and 1.57 times on 29 December.

`src/return-both-corrected.test.ts` set the longest part at 24, 26 and 28 parts alike. With 184 tests it
took 157 seconds on our machine and 309 on GitHub's; with 191 it took 282 on GitHub's. The same change
splits it into three files, with the same 191 tests. Their three weights are its median of 156.6 seconds
shared out by the test times in the 29 December log, so the next refresh replaces them.

A replay packed the committed table with four workers and gave every file its slowest time from any of
the six runs, the stopped part included. The longest part came to 304 seconds at 24 parts, 273 at 26 and
258 at 28. In the 29 December nightly, the 23 passing parts ran 8 to 13 seconds longer than their replay.
The watcher's limit for keeping 24 parts was 340, so 24 stay, though this worst case is over the
four-minute target. `src/boot.place-copy.test.ts`, at 209 seconds, is the only file left over 200.
[29 Dec nightly](https://github.com/clintongormley/waitron/actions/runs/52432737975/attempts/1),
[28 Dec manual](https://github.com/clintongormley/waitron/actions/runs/52258841479/attempts/1),
[28 Dec nightly](https://github.com/clintongormley/waitron/actions/runs/52208362595/attempts/1),
[27 Dec manual](https://github.com/clintongormley/waitron/actions/runs/52062801506/attempts/1),
[27 Dec nightly](https://github.com/clintongormley/waitron/actions/runs/52043123917/attempts/1),
[26 Dec nightly](https://github.com/clintongormley/waitron/actions/runs/51882553529/attempts/1),
[GitHub incident history](https://www.githubstatus.com/history).

### Package duration tables

When one shard finishes much later than its siblings, check the setup and file timings before
refreshing its weights. Server, dashboard and till
read their own `test-durations.json` through the same duration sequencer. Each keeps its existing
shard count, worker limits, project groups and coverage merge. Packing spreads estimated work;
it does not shorten a slow file or establish lower total runner minutes.

| Package directory | CI job prefix | Shards |
| --- | --- | --- |
| apps/server | test-server | 24 |
| apps/dashboard | test-dashboard | 7 on full runs, 6 on pull requests |
| apps/till | test-till | 12 |

For any row, collect only that job's logs from qualified runs in one coverage mode, then run:

```bash
node scripts/test-durations.mjs <package-directory>/test-durations.json <log> [<log> …]
```

Use the six-run refresh procedure above with the row's job prefix in place of `test-server`.
The watcher cleared dashboard's initial table from coverage-on nightlies 42741652586 and 42944859790,
and till's from the latter only because its earlier checkout took 11 seconds. The 11 November
14:53 scope decision leaves db, provisioning, venue-service and fiscal-verifactu on Vitest's
file-count split while their jobs stay inside the four-minute target.
The retained measurement inputs showed no relevant overlapping incident or download HTTP 5xx;
the accepted jobs' slowest checkouts were at most 10 seconds. This exception supplies initial
weights, not a measured speed improvement.

**2 January 2027, A2813.** For `src/till-app-device-zones.test.ts` alone, the watcher
cleared six GitHub PR jobs without coverage for the shared Till table. Checkout took
3–12 s, within twice the previous day’s sampled median of 11 s. Jobs 164997500240,
165005156202, 165009798369, 165011839603, 165027278628 and 165031433328 gave a
median of 238.1 s before the test clock change. Earlier refreshes used coverage
with a checkout limit of about ten seconds. The six logs showed no download HTTP 5xx
and GitHub’s incident history showed no overlapping incident.

**20 December 2026, A2128.** The Till table takes the medians of the eight passing Till jobs of
[nightly 50569239487](https://github.com/clintongormley/waitron/actions/runs/50569239487) at
`3557e6924e8a066bec518f6b16a11fea9cc981b8`; group 7 failed at its deadline, so its files keep
their earlier weights. Every first checkout took at most ten seconds. This entry records no check
of GitHub's incident history or of download errors. This refresh uses one run, not the six the
procedure asks for. Of the 957 paths `vitest list` gave at
`0921b15b7c52efa7319bfc2e75a9c1e51e5272fc`, 849 take a new weight, 106 keep an old one and two
(`src/screens/till-own-time.test.ts` and `src/state/order-alerts.test.ts`) have no row. Scored
with `balancedShards`, the new table gives 995 file-seconds per group across nine groups and
746 across twelve. The commands are those of the 6 December refresh below, with the logs of the
passing jobs only and `0921b15b7c52efa7319bfc2e75a9c1e51e5272fc` in place of its refresh base.

On 29 December 2026 the bill payment split divided 253.2 seconds in proportion to file times
from `pnpm exec vitest run --maxWorkers=2 --reporter=json src/till-app-bill-{balances,choices,payments,reader,refunds}.test.ts`
in `apps/till`. Chromium took 47.16, 36.77, 65.94, 41.26 and 43.03 seconds respectively.
The table estimates 51, 39.8, 71.3, 44.6 and 46.5 seconds for those files.

The A2128 split of `till-app-handheld-pay.test.ts` divided its 319.6 seconds in proportion to the
six local Chromium file times from `pnpm exec vitest run src/till-app-handheld-pay --reporter=json`
in `apps/till`. The remaining table cases, presented bills, unanswered cards, sheet picks,
document choice and readers took 90.6, 79.7, 71.2, 44.5, 109.8 and 48.7 seconds locally. Their
initial weights of 65.1, 57.3, 51.2, 32, 79 and 35 seconds are estimates until a coverage run
measures the separate files.

The 29 December 2026 split of `till-app-parties.test.ts` divided its 180.2 seconds in
proportion to file times from a local Chromium run with two workers. Bills, current orders,
edits, kitchen, tables and the cases at the original path took 22.853, 23.204, 14.856,
18.454, 10.923 and 12.140 seconds respectively. The initial estimates were 40.2, 40.8,
26.1, 32.5, 19.2 and 21.4 seconds.

The A2137 split of `till-app.test.ts` divided its 297.8 seconds in proportion to the nine local
Chromium file times from `pnpm exec vitest run src/till-app.test.ts
src/till-app-{sale-documents,held-orders,screens,counter-pay,list-refresh,unsaved,find-bill,refund}.test.ts
--reporter=json` in `apps/till`. The remaining start-up and shell cases, sale documents, held
orders, screens, counter pay, list refreshes, unsaved changes, Find a bill and refunds took 34.16,
15.02, 48.89, 22.92, 38.37, 32.25, 38.34, 24.07 and 32.73 seconds locally. Their initial weights of 35.5,
15.6, 50.8, 23.8, 39.8, 33.5, 39.8, 25 and 34 seconds are estimates until a coverage run measures
the separate files.

**16 December 2026, A2079.** The Till refresh used 45 passing coverage jobs from
[11 December](https://github.com/clintongormley/waitron/actions/runs/48697460350),
[12 December](https://github.com/clintongormley/waitron/actions/runs/48918544741),
[13 December](https://github.com/clintongormley/waitron/actions/runs/49055941166),
[14 December](https://github.com/clintongormley/waitron/actions/runs/49197980658),
[15 December](https://github.com/clintongormley/waitron/actions/runs/49446082768) and
[16 December](https://github.com/clintongormley/waitron/actions/runs/49699776988).
Seven jobs failed. Two others (149688427379 and 153096873583) took 11 seconds to check out.
GitHub reported at most ten whole seconds for each remaining checkout step. The logs showed no download HTTP 5xx
and [GitHub’s incident history](https://www.githubstatus.com/history) showed no overlapping incident.

On `e6289cf168d60b7f4f4be26b800debc9acfe9dab`, with only the qualifying logs in `$dir`,
we kept the medians from `scripts/test-durations.mjs` for 951 of the 953 distinct paths from
`pnpm --filter @waitron/till exec vitest list --filesOnly --json`. The two missing files
(`till-floor-screen.refusal-box.test.ts` and `till-table-order-screen.close-without-paying.test.ts`)
use the table mean of 8.2 seconds. Four qualifying jobs ran drafts in 187.2, 197.4, 203.4 and
211.1 seconds, giving it 200.4 seconds. Scoring both allocations with these weights,
`balancedShards` gave 740–974 seconds of file work per group with the old allocation and
869 seconds per group rounded with the new one. Workers run in parallel, so these sums
do not predict when a job will finish.

```bash
pnpm --filter @waitron/till exec vitest list --filesOnly --json > "$dir/list.json"
node scripts/test-durations.mjs "$dir/measured.json" "$dir"/*.log
jq --slurpfile list "$dir/list.json" '($list[0] | map(.file | split("/apps/till/")[1]) | INDEX(.)) as $paths | with_entries(select($paths[.key]))' "$dir/measured.json" > apps/till/test-durations.json
```

The A2079 split divided those 200.4 seconds in proportion to the five local Chromium file
times from `pnpm exec vitest run src/till-app-drafts --reporter=json` in `apps/till`.
The opening cases, send, tables, menu and bills took 58.14, 41.67, 19.85, 40.86 and 100.49
seconds locally. Their initial weights of 44.6, 32, 15.2, 31.4 and 77.2 seconds are estimates
until a coverage run measures the separate files.

**5 December 2026, A1870.** This refresh used 42 passing, coverage-on Till jobs from
[nightly 45099556798](https://github.com/clintongormley/waitron/actions/runs/45099556798),
[45311390022](https://github.com/clintongormley/waitron/actions/runs/45311390022),
[45532039292](https://github.com/clintongormley/waitron/actions/runs/45532039292),
[46215159722](https://github.com/clintongormley/waitron/actions/runs/46215159722),
[46560812014](https://github.com/clintongormley/waitron/actions/runs/46560812014) and
[46794740946](https://github.com/clintongormley/waitron/actions/runs/46794740946).
The sampled checkouts took at most ten seconds, the job logs showed no download HTTP 5xx,
and the GitHub incident history showed no overlapping incident for the services named in the
qualification rule. The sample excludes 26, 27, 28 and 30 November for 12–14 s checkouts,
4 December for a 14 s checkout and an [Actions incident](https://www.githubstatus.com/incidents/v78mpshn6902),
and 3 and 5 December for Till shard failures.

Vitest discovered 800 distinct Till test files. The old table covered 569. The generator gave 816
rows. Filtering those rows to the paths from `pnpm exec vitest list --filesOnly --json` in `apps/till`
kept 773, leaving three to four estimated files per shard in the local packing.
The old table weighed `src/till-app.test.ts` at 119.8 s. Vitest listed 1,131 cases at
`b36fabffd0` and 1,315 at `8bfb00275b`. The file took 271.4 s in a passing
[5 December coverage job](https://github.com/clintongormley/waitron/actions/runs/47478999585/job/145545396915).
The median across the six qualified samples was 200.9 s. The A1870 table gave the wide order and offline
navigation files weights of 73.9 s and 49.4 s. The Till test step has a 450-second deadline (360 until 14 December 2026).

**6 December 2026, A1027.** The watcher cleared a one-run refresh using the nine coverage-on
Till job logs from [run 47547077115](https://github.com/clintongormley/waitron/actions/runs/47547077115),
which measured [PR #5278](https://github.com/clintongormley/waitron/pull/5278) at
`a96346f99b65b1f123a7644a1838f74e9ceb2f0f`. The source run supplied a weight for each of the 807 paths
Vitest listed at the refresh base, leaving zero retained rows or fallback weights. Comparing the
speed of the two tables would require more runs.
[Source timing checks](https://github.com/clintongormley/waitron/pull/5278#issuecomment-7442364310).

To reproduce the table, save the nine Till job logs from that run in `$dir` and check out the
refresh base `3585e08ebed062dad4682a5c69e939a225ef96dc`.

```bash
git show 3585e08ebed062dad4682a5c69e939a225ef96dc:apps/till/test-durations.json > "$dir/prior.json"
node scripts/test-durations.mjs "$dir/measured.json" "$dir"/till-*.log
(cd apps/till && pnpm exec vitest list --filesOnly --json) |
  jq -r 'map(.file | split("/apps/till/")[-1]) | unique[]' > "$dir/till-paths"
jq -sS --rawfile paths "$dir/till-paths" '
  ($paths | split("\n") | INDEX(.)) as $tests
  | (.[0] * .[1]) | with_entries(select(.key as $key | $tests | has($key)))
' "$dir/prior.json" "$dir/measured.json" > "$dir/refreshed.json"
```

An absent-file warning means a discovered path has no timing row. It still runs, estimated at the
table's mean and started before known files in its shard. New tests since the sampled nightlies
can therefore warn immediately. Retained rows for retired files do not create test specifications;
refresh from current logs rather than inventing measurements. See
[Inspect duration warnings](#inspect-duration-warnings-before-refreshing-the-table) before changing a table.

The dashboard/till discovery cases in `scripts/vitest-duration-sequencer.test.mjs` load each real
config through Vitest and check original specification identities across the configured shard
count, including their project objects, and the local positive timing table. They also require at least one discovered path to match a timing row.
They discover tests without running their bodies; they do not check run-time completeness, freshness or wall time.
The existing root consumer guard checks that edits to the shared sequencer select server, dashboard and till
in CI. Current-head CI supplies execution and coverage evidence.

**Guards, each weaker than its name.** The "apps/server's config packs every server test file into
exactly one shard" case in `scripts/vitest-duration-sequencer.test.mjs` checks that the config's table
equals the JSON, that every value is a number above zero, and that every `*.test.ts` file it finds by
walking `apps/server/src`, `test` and `scripts` lands in exactly one shard for every count from 2 to
24. It never runs Vitest, so it does not see what the config's include and CI's `--exclude` select,
and it never checks that the table is fresh. The "pin each sharded package's shard count" case in
`scripts/ci-workflow.test.mjs` holds the count at 16 by reading `ci.yml` as text. A change to the
sequencer runs the server's tests on a pull request because `ROOT_SCOPE_CONSUMERS` in
`scripts/changed-scope.mjs` lists it. Nothing checks, on every run, that each server test file ran in
exactly one shard.

Measured on the pull request's own run (#1930, run 39535880036 at 8ea96e7be; job =
`completed_at − started_at` from the jobs API). Before, main run 39530877061 (b1be04e2a, the same
day, 11 shards): slowest 420 s, median 298 s. After, attempt 1: slowest 292 s (shard 1), median
219 s; attempt 2: slowest 250 s (shard 11), median 216 s. On attempt 1, shard 1's last file to end
was `first-fiscal-hour.e2e`, at 245.1 s: the job was that file plus 47 s of setup, the floor this
section names. On both attempts the 16 logs held 878 `[file-progress] end` lines with no path
repeated; against main run 39530877061's 877, the one difference was this branch's new
`src/testing/derived-key-cache.test.ts`. The per-shard times are in #1930's description.

### A cheap job can still be the critical path

The since-removed `mutation-verifactu` job was ungated because a mutant is cheap; on run 30650089655
it was 3m26s of a 4m8s run. Sort a run's jobs by duration before calling a job cheap enough to leave
ungated.

### Every job has a time limit

Every job in `.github/workflows/` carries `timeout-minutes`, because without one GitHub lets a job
run for six hours: github/docs `workflow-syntax.md`, `jobs.<job_id>.timeout-minutes`, "The maximum
number of minutes to let a job run before GitHub automatically cancels it. Default: 360". The one
stall that prompted this: PR #1399's image smoke sat 46 minutes on one cache layer download (run
`37743000577`, see "Neither image build uses the remote layer cache" below). A job that reaches its
limit ends `cancelled`, not `failed` — see "The `ci` check passes only when every needed job
succeeded or was skipped" above.

The rule: the longest measured run that ran to its end, times two, rounded up to the next multiple
of 5, and never under 5. A run that failed its own checks ran to its end and counts (ui's 90-minute
mutation run `37267389722` did); a cancelled run does not. The window: ci.yml's latest 264 runs, 2026-10-07 08:24
to 2026-10-08T09:03:33Z, read 2026-10-08; the other workflows' latest 30 runs; `mutation-db` only
since the SQLite switch (#489, 2026-09-23), because its earlier shards ran a different engine.

Current sharded mutation limits:

| Caller in mutation.yml | Called job | Minutes | Calls at once | GitHub groups |
| --- | --- | --- | --- | --- |
| mutation-ui-core | mutation-shard.yml / shard | 25 | 2 | 1 |
| mutation-ui | mutation-shard.yml / shard | 50 | 11 | 7 |
| mutation-db | mutation-shard.yml / shard | 25 | 3 | 2 |
| Each released shard | mutation-shard.yml / choose | 2 | Within its caller's limit | Shared with hosted shards |
| Each selected caller | mutation-sharded.yml / aggregate | 5 | One job | Separate |

The following table starts with the October measurements above and gives run IDs for newer
mutation measurements. Since 13 November, the three
sharded mutation callers use `mutation-sharded.yml`'s `mutation` and `aggregate` jobs. The old job
names in this table remain historical. The `mutation-shared` row records the earlier unsharded job.
[Shared now has seven mutation shards and a five-minute score job](#shared-mutation-shards).

| file               | job                               | longest completed cited (min) | limit |
| ------------------ | --------------------------------- | ------------------------------ | ----- |
| ci.yml             | changes                           | 0.9                            | 5     |
| ci.yml             | lint                              | 8.0 (run 48442583963)          | 12    |
| ci.yml             | root-guards, root-process-guards  | 4.23 and 1.97 (24 November split) | 8     |
| ci.yml             | typecheck                         | 2.1                            | 5     |
| ci.yml             | mutation-shared                   | 3.1                            | 10    |
| ci.yml             | ci                                | 0.7                            | 15    |
| ci.yml             | publish                           | 3.2                            | 10    |
| image-smoke.yml    | smoke                             | 5.7 (run 37629651848)          | 15    |
| mutation.yml       | select                            | not yet measured               | 5     |
| mutation.yml       | mutation-ui-core (matrix shards)  | 23.8 (run 43559793352, 4 shards) | 25    |
| mutation.yml       | mutation-ui-core-aggregate        | not yet measured               | 5     |
| mutation.yml       | mutation-ui (matrix shards)       | 49.3 (run 49284598011, 73 shards) | 50    |
| mutation.yml       | mutation-ui-aggregate             | under 1 (run 38256003987)      | 5     |
| mutation.yml       | mutation-db (matrix shards)       | 24.6 (run 44869195665, 13 shards) | 25    |
| mutation.yml       | mutation-db-aggregate             | 0.3                            | 5     |
| mutation.yml       | mutation-node-db                  | not yet measured in CI; the Stryker run took 8 seconds locally | 10    |
| mutation.yml       | mutation-handover                 | 3.4 (run 42075592113)          | 10    |
| stripe-sandbox.yml | stripe-sandbox                    | 0.7                            | 5     |
| codeql.yml         | analyze (matrix of four languages) | 24.0 (javascript-typescript)  | 50    |

Test jobs and shard legs (10 minutes), `-merge` jobs (5), and both root guard jobs (8) are set
from the owner's four-minute bound (2026-10-09), not the doubling rule; `lint` (12) is set from
[its runs that checked every file](#the-lint-job-reuses-earlier-results-except-on-a-full-run). The
workflow timeout cases in `scripts/ci-workflow.test.mjs` check for limits and pin the named job limits.

On 4 December, with 16 db, 4 ui-core and 41 ui shards, run `47271291162` lost one job in each
package at its time limit. The longest completed jobs took 22m15s, 12m58s and 45m58s, respectively.
These figures describe the previous counts.

**2026-11-13:** CodeQL now uses its [own nightly measurement and a 60-minute limit](#cache-docker-and-codeql-steps-have-measured-limits). Its row above records the earlier default setup.

**2026-10-16, A674:** `ci` is another exception to the doubling rule. Its limit rose from five
to fifteen minutes, with twelve minutes for its jobs API step, to accommodate a ten-minute retry
window. The observed API status lag and chosen margins are recorded under "How the second step
reads the API" above; the table's 0.7-minute measurement predates this change.

**16 November 2026:** the paragraph below records the original limit rationale. CI now supplies
[recorded-duration packing](#dbs-mutation-shards-are-packed-by-estimated-cost); the table above
includes its later CI evidence.

Until A841 slice 1, ui-core ran as one job, the `mutation` matrix, at a 15-minute limit: its longest
measured run was `39373226000` (2026-10-20), 6m44s for 612 mutants at 4 test runners; the
scheduled runs `37267389722`, `36380351019` and `38206876422` took 5m18s, 2m06s and 4m56s. The theme derivation added about 1,180 mutants, so the job became four
`mutation-ui-core` shards with no file cut into ranges. Their 25-minute limit is the doubling rule
applied to a LOCAL measurement, because no CI run of them existed yet: on 2026-10-20 on the owner's
Mac, `pnpm exec stryker run --mutate "$(node ../../scripts/mutation-shard.mjs ui-core <n> 4)"
--concurrency 2 --force` in `packages/ui-core` took 643 s for shard 1 (544 mutants, `derive.ts` and
`colour.ts` among them) and 468 s for shard 4 (448 mutants, `contrast-rules.ts` among them); shards
2 and 3 were not timed and hold about 800 mutants between them (run `39373226000`'s 612 plus the
theme's 1,180, less the two timed shards). Those times are the Stryker command's own wall time,
and leave out a CI job's setup steps, which took about 38 s on run `39373226000` (job start to the
mutation step). 10.7 minutes doubled is 21.4, rounded up to 25. A CI runner gives Stryker 4
test runners (`Creating 4 test runner process(es)` in run `39373226000`'s log) on slower cores.

Dispatch run `38256003987` used 30 UI shards: the slowest shard (9, `wt-data-table.ts:1029-1285`) took 23.7
minutes and the aggregate under 1, so its limit is 50 by the doubling rule. The same shard took 17
minutes on run `38241392066`, before A539 added data-table tests. On
the previous run, `38233718266`, with 20 ui shards, `wt-combobox.ts` and `wt-dialog.ts` each reached
the 30-minute limit alone. Until A539 split it, ui ran inside the `mutation` matrix at a 185-minute
limit, which run `38206876422` reached and was cancelled at. The two db nightlies from the
SQLite switch to 2026-10-05 (`36380351019` and `37267389722`) measured up to 8.8 minutes. On run `38241392066` its shards took 2.9 to 12.2 minutes (shard 10 longest, 732 s),
so its limit is 25 by the doubling rule. On run `41392057587` (2026-11-02) shard 10 was cancelled at that
limit, and shard 7 ran to its end in 24.2 minutes, which the doubling rule would make 50; A1309
repacked the shards by estimated cost instead of raising the limit ("db's mutation shards are packed
by estimated cost").

codeql.yml's figure is from GitHub's default setup, before A488 replaced it: the 55 successful
`main` runs from 2026-10-10 09:16 to 2026-10-11 10:33 UTC, where the `javascript-typescript` job
took at most 24.0 minutes (run `38065526655`) and the other three at most 1.3. Those runs saved an
overlay-base database and codeql.yml does not, so its own durations may differ. The 13 November
measurement below replaces this historical limit for the current workflow.

The `smoke` figure was measured while the remote layer cache was still in place; its limit is
checked again without it: the whole `smoke` job took 2.4 and 2.3 minutes in image-nightly runs
`37757851422` and `37758191291` (commit `642537ead`). The workflows' other jobs already carried their own
limits and are not in the table. A job that calls a reusable workflow (ci.yml's `image`,
image-nightly.yml's `smoke`) cannot carry `timeout-minutes` — it is not among the keywords github/docs
`reusing-workflow-configurations.md` lists for "the job containing the call" — so the called
workflow's own jobs carry it.

Guard: the "job time limits" cases in `scripts/ci-workflow.test.mjs`, weaker than its name — it reads
each workflow as TEXT by indent, so a flow-style job or a `timeout-minutes` written as an expression
is reported as unbounded, it does not judge whether the number is a sensible one, and it exempts
every job with a four-space `uses:`, relying on the called workflow's own jobs, which it reads only
when that workflow is one of this repository's `.github/workflows/` files.

### Every apt wait is bounded

The hosted WebKit job runs Playwright's `install-deps` inside a GNU timeout started by sudo.
It passes APT configuration on sudo's command line so dpkg stays in the process group the timeout
can stop. The deadline sends KILL to the group because the CLI can exit on TERM before GNU
timeout would send its second signal. After a failed attempt, the job bounds `dpkg --configure -a` before retrying once.
`dpkg --configure -a` does not wait for dpkg's lock, so the job waits 2 seconds after each failed run,
then reruns it, each run under a timeout ending at a shared 60-second deadline, and starts no run
once that deadline is reached. APT's `DPkg::Lock::Timeout "60"` makes the retry's apt-get wait for the lock
too. In [run 47417270819](https://github.com/clintongormley/waitron/actions/runs/47417270819/job/145337300411),
attempt 1 was killed at its deadline and, about 80 ms later, `dpkg --configure -a` exited 2 because
dpkg's database lock was held by an unnamed process (pid 4429); under `set -e` the step ended there.
The hosted [dpkg stall probe](https://github.com/clintongormley/waitron/actions/runs/45254587589/job/137972944893)
held the frontend lock at its pre-invoke hook. The backend lock was free at that point.
It exited 137 at the deadline with no running process in the group. Neither lock was held
afterwards, and the retry installed the libraries.

Before that retry, the job switches to an Ubuntu mirror whose hostname is absent from the runner's
mirror list. If both alternate hosts are already listed or the runner uses a different source file
layout, the retry uses the runner's sources. A failed mirror-list write also leaves the retry
available. In the
[hosted control](https://github.com/clintongormley/waitron/actions/runs/45271153603/job/138030991531),
both attempts hit the 90-second deadline while requesting the same held font package.
The [patched job](https://github.com/clintongormley/waitron/actions/runs/45271153603/job/138030992123)
hit the deadline once, fetched that package from Azure and passed eight WebKit cases per app.
The [clean job](https://github.com/clintongormley/waitron/actions/runs/45271153603/job/138030991966)
installed on the first attempt and passed the same cases.

The retry lists the selected mirror first and reserves the Canonical archive for package files.
If one package file is missing, APT can fetch it over HTTPS from Canonical within the same retry.
The [single-mirror control](https://github.com/clintongormley/waitron/actions/runs/45796618926/job/139828793670)
hit the first deadline and then failed on a 404 for the same Speex package. The
[fallback run](https://github.com/clintongormley/waitron/actions/runs/45797267603/job/139831030077)
repeated the deadline and 404, fetched that package from Canonical, and finished its retry in
44 seconds. Eight theme cases per app and 43 dashboard colour-field cases passed in WebKit.
The workflow guard reads the `install-deps webkit` command for a `sudo -n` KILL timeout
expressed in whole seconds. The WebKit job's dpkg recovery cases run the step's shell under bash with
`sudo`, `timeout`, `dpkg`, `node`, `pnpm` and `sleep` replaced by shell functions and `SECONDS` by a
plain counter that only the replaced install (by its 90-second deadline) and `sleep` advance. They
check that the APT configuration file the step writes holds exactly `Dpkg::Use-Pty "false";`,
`DPkg::Lock::Timeout "60";`, a `Dir::Cache::Archives` line naming `$HOME/.cache/webkit-apt/` and
`APT::Keep-Downloaded-Packages "true";`, and that the recovery stops once dpkg succeeds, waits between
refusals, never passes timeout 0 or less, and goes on to attempt 2. They never run real dpkg or apt;
that APT keeps downloads in the cache folder has only the one-off container check below. Mirror
fallback has only one-off verification.

The library install downloads 150 to 180 MB of packages, mostly GStreamer plugins, codecs and
fonts (151 MB in run 47840044719, 176 MB in the other two below).
On 7 December the Azure mirror slowed to about 150 kB/s
([run 47840044719](https://github.com/clintongormley/waitron/actions/runs/47840044719/job/146702027574)'s
first attempt fetched 13 of 151 MB before its 90-second deadline), and both attempts were killed in
pull-request runs including
[47840044719](https://github.com/clintongormley/waitron/actions/runs/47840044719/job/146702027574),
[47841013949](https://github.com/clintongormley/waitron/actions/runs/47841013949/job/146705807798)
and [47857701479](https://github.com/clintongormley/waitron/actions/runs/47857701479/job/146763519276),
the second on `mirrors.edge.kernel.org` after the mirror switch. In each of them the first
attempt's package-list download took about a second; the package files stalled, and the retry on
the other mirror was killed too. So the job keeps APT's downloaded `.deb` files in
`~/.cache/webkit-apt` and restores them from the Actions cache before the install, under a key for the OS, architecture, Ubuntu release, Playwright version
and UTC month, falling back to the newest set without the month, then without the Playwright
version. The packages are cleared before the install whenever the restore reports no matched key,
because a restore that fails while extracting only warns, can leave partial files behind, and APT
reuses a damaged `.deb` of the expected size. Only a run on `main` (the nightly or a manual full
run; an ordinary push to `main` skips this job) that missed the exact key saves the set. A pull
request never saves one: its entry would serve only that pull request's own later runs, and on 7
December the repository held 10.8 GB of active caches in 98 entries, over GitHub's 10 GB
per-repository budget, about 4.7 GB of it in 51 `playwright-webkit-*` browser copies, 50 of them scoped to
single pull requests. A miss, or a package the restored set lacks, still downloads under the same
deadlines and mirror retry. In an `ubuntu:26.04` container, installing
`libwoff1 libhyphen0 libopus0` with those two settings left the four `.deb` files in the folder; a
fresh container given only those files printed `Need to get 0 B/3979 kB of archives.`, and one
without them printed `Need to get 3979 kB of archives.` The workflow guard's "installs the WebKit
libraries from cached packages that only main saves" case reads the settings, the step order and the
save step's condition; it does not run a cache transfer.

Image smoke restores the newest `image-apt-<Ubuntu release>-<architecture>-<UTC date>`
package set before contacting Ubuntu. It installs BlueZ, python3-dbus and python3-gi
through `scripts/image-apt-cache.sh`, using saved signed indexes and debs, the runner's
installed-package status and `apt-get --no-download` inside a network namespace with
no external connection. The log names the saved set and prints the installed versions.
The three named packages already supplied by the runner stay at their installed versions
(`--no-upgrade`); the cache supplies missing packages without downgrading a newer runner baseline.
The workflow's text guards cannot inspect the helper; its real Linux offline probe
is retained with A1509's review evidence.

`image-apt-cache.yml` refreshes the set daily on main, or when you dispatch it. Its
empty package-status file makes apt download the dependency closure, including packages
already installed on that runner, so a later runner image can supply its own missing
dependencies. A failed refresh saves nothing and leaves the previous set available.
An absent set uses the bounded download loop below. A failed offline install warns
with the failed set's date, finishes any interrupted package configuration under a
90-second bound, and uses that loop. A cache-restore failure also falls back to downloads.
A green smoke alone therefore does
not prove a cache hit: check that **Install the saved Ubuntu packages offline** succeeded.
These sets share the repository's cache budget with `node-cache-*`, `playwright-*`,
`lint-results-*` and `webkit-apt-*`; there is no extra storage allocation or cache deletion.

Cold installation and daily refresh each give the hosted runner's native Ubuntu lookup
five seconds. If it fails, they warn, point that runner's resolver at `1.1.1.1` once,
and flush its DNS cache, with five-second bounds on both commands. The Ubuntu hosts
and signature checks stay the same. This check never runs on a successful offline hit.
In A1509 diagnostic run `43061661754`, flushing alone left lookup timed out; switching
the runner's resolver let the unchanged HTTP-source acquisition save its set.

Every `apt-get update` and `apt-get install` in a workflow, in `deploy/Dockerfile`, in
`deploy/waitron.sh` and in the bench's CA probe image (`bench/sqlite-failover/src/probes/linux-binaries.ts`),
and every apt-get download in `scripts/box/system/copy.sh`,
runs under an outer `timeout`, and runs again when it stalls or exits non-zero (in the workflow, the
update and the install run again together), because apt's own read timeout did not end a wait on a
mirror sending a byte every 5 s. A workflow's `playwright install --with-deps` runs apt itself,
where no `-o` option on our command line reaches it, so it must run under `timeout <n>` too.

`deploy/waitron.sh`'s `apt_get` gives apt-get `/dev/null` as its input. GNU `timeout` runs its
command outside the terminal's foreground group, and Linux stops a process there that changes the
terminal's settings, which apt-get does to a terminal input once dpkg finishes; nothing resumes it,
so the attempt waits out its whole limit. On the test box (Debian 13, as root under `script`,
2026-11-27), `timeout 90 apt-get install --reinstall -y nano >&2` exited 124 after installing, and
the same command with `</dev/null` exited 0.

An `apt-get update` that could not connect, or timed out waiting, warned "Failed to fetch" and
exited 0 (apt 2.8.3 and 3.0.3), so a retry loop never saw it fail. The Dockerfile and the bench image
therefore also set `APT::Update::Error-Mode "any"`, which makes that update exit 100 and be retried.
`deploy/waitron.sh` does not: the box's apt sources are not ours, and a broken third-party index must
not fail an install that works without the setting.

The stall: main run `37771042263`, `image / smoke`, step "Load the print agent's AppArmor profile,
and put a stand-in BlueZ on the system bus", `sudo apt-get update`. From 11:36:22Z the log printed
nothing after

    Get:3 http://azure.archive.ubuntu.com/ubuntu noble-updates InRelease [126 kB]

until the job's 15-minute limit cancelled it.

Measured 2026-10-08 in an `ubuntu:24.04` container, apt 2.8.3, against a local listener on a docker
network, each run as `timeout 400 apt-get update`:

- a listener that accepts and never answers: apt gave up after 247 s, with a warning and exit 0;
- one that sends an HTTP 200 head and then nothing: apt gave up after 127 s;
- one that sends the head and then one byte every 5 s: still waiting at 400 s, having printed only
  `Get:1 http://a422-trickle:8099/ubuntu noble InRelease [200 kB]` — the same shape as the CI log.

apt's own read timeout did not end a wait in which a byte arrived every 5 s; an outer limit does.

Normal duration of the whole AppArmor/BlueZ step (apt included) over 29 green runs: median 10 s,
longest 24 s.

The limits chosen:

- In `image-smoke.yml` the cold-download apt calls have a step of their own with `timeout-minutes: 8` (the job's
  limit is 15). Each attempt is `timeout 60` for the update and `timeout 90` for the install, with
  `Acquire::Retries=3` and `Acquire::http::Timeout=30` / `Acquire::https::Timeout=30`, up to three
  attempts: at most 3 × (60 + 90) = 450 s, under the step's 480 s.
  Cached installation has a separate 90-second outer bound and a two-minute step;
  the daily refresh keeps the same three-attempt 60/90-second bounds.
- In `deploy/Dockerfile` each apt-get goes through a `bounded()` wrapper: `timeout 300` per attempt,
  three attempts, with the same apt settings written to `/etc/apt/apt.conf.d/99bounded-waits` and
  removed again in the same `RUN`, so the image ships no apt setting. 300 s rather than CI's 60-90 s,
  because `deploy/waitron.sh install <ref>` builds this same file on the box, for a branch or
  commit, over whatever link the box has. In CI one stalled attempt costs 5 minutes and its retry
  fits inside `smoke`'s 15-minute job limit; three stalled attempts (900 s) do not, and the job's
  limit ends the build first. `publish` (`ci.yml`) builds both targets of the same file under a
  10-minute limit, so one stalled attempt there uses half of it. The bench's CA probe image uses the
  same wrapper and settings.
- In `deploy/waitron.sh`, `apt_get` is the wrapper: three attempts, each under `timeout` (or
  `gtimeout`) for 300 s for an update and 1800 s for an install, with `Acquire::Retries=3` and the
  two read timeouts on the command line, so nothing is written to the box. An install gets longer
  because Docker's packages are large enough that a slow box link can take more than 300 s to fetch.
  The script stops with a message after the third failed attempt, or before the first when neither
  timeout command is installed.
- In `scripts/box/system/copy.sh`, `download` makes three attempts, each under `timeout`: 300 s for
  the lists, 1800 s for Debian's packages and 600 s for Docker's. The apt-get steps
  without internet run once, each under a limit.

The same probe with the bound, run 2026-10-08 in the same containers. If the bound did nothing, the
trickling case would print nothing more after its `Get:1` line until an outside limit killed it, as
it did at 400 s above. The workflow step's loop, copied verbatim less `sudo`, run under `bash`:

- against the trickling listener: three attempts, each ended by `timeout 60` at 60, 120 and 180 s,
  then `apt-get failed or stalled on all three attempts` and exit 1 after 180 s;
- against the silent listener: the same, exit 1 after 180 s;
- control, against the image's own Ubuntu mirror: the update and the install of `bluez`,
  `python3-dbus` and `python3-gi` finished in 10 s, exit 0.

The Dockerfile's `bounded()` wrapper and settings file, copied verbatim, run under `sh` in a
`node:26-slim` container (Debian 13, apt 3.0.3):

- against the trickling listener: `bounded apt-get update` printed
  `attempt N of 3 failed or stalled: apt-get update` after each of its three 300 s attempts, N
  running 1 to 3, and the shell exited 1 after 900 s;
- control, against Debian's own mirror: `bounded apt-get update` and
  `bounded apt-get install -y --no-install-recommends python3-minimal` finished in 4 s, exit 0.

`APT::Update::Error-Mode "any"`, measured 2026-10-08 in `ubuntu:24.04` (apt 2.8.3) and `node:26-slim`
(apt 3.0.3), arm64, with the sources replaced by `deb http://127.0.0.1:9/debian trixie main`, a
closed port. If the setting did nothing, the bounded run would exit 0 after one attempt:

- without the setting, `apt-get update` printed `W: Failed to fetch … Connection refused` and exited
  0, in 7 s, in both images;
- with the settings file exactly as the Dockerfile writes it, it printed `E: Failed to fetch …` and
  exited 100, in 7 s;
- through the Dockerfile's `bounded()`, copied verbatim and run under `sh`, it printed
  `attempt N of 3 failed or stalled: apt-get update` three times and exited 1, in 21 s;
- control, the image's own sources with the same settings: one attempt, exit 0.

Guards: the "apt waits" and "Playwright dependency waits" cases in `scripts/ci-workflow.test.mjs`,
and "the Dockerfile's apt waits" (which also reads the bench's CA probe image) and "waitron.sh's apt
waits" cases in `scripts/deploy-image-env.test.ts`, each weaker than its name — all read TEXT. The
Playwright guard reads the same shell line. It accepts `timeout <n>` or `gnutimeout <n>`
for `--with-deps`. For `install-deps` it checks that the command names
`"$gnu_timeout" -s KILL` inside sudo. The waitron.sh case asks
that every `apt-get` outside a whole-line comment or a `command -v apt-get` sits inside `apt_get()`,
and that every `apt-get` in that body, other than one named inside quotes, runs under
`"$limit" <n>` in its own command; it does not run the shell. The numbers `apt_get` hands to `timeout`,
its retries and its stop are run with stubs (the `timeout` stub drops the limit, so no stall is ever
cut off) by "the apt_get wrapper inside waitron.sh" cases in `scripts/waitron-sh.test.mjs`. Both
workflow cases read steps through the same reader as the "apt installs" case, which takes the quotes
off a one-line `run: "…"` or `run: '…'` value. The apt waits case therefore misses every install
that case's comment lists as passing — among them apt run by a script the step calls, by a
composite or Docker action, by a tool itself (Playwright's dependency installs have their own
case), or from a command
built from a variable — and it checks neither the retry loop nor the step's `timeout-minutes`. It
reads each line on its own, so a `timeout` at the end of a `\`-continued line is reported as
unbounded. The Dockerfile case sees only `apt-get` named in a `RUN`, does not check that `bounded()`
retries, and neither runs the shell nor judges the numbers.

### Every pnpm setup is bounded

Every workflow step that sets pnpm up runs `bash scripts/ci-setup-pnpm.sh` under
`timeout-minutes: 5`, never `pnpm/action-setup`. The script reads the version from `package.json`'s
`packageManager` with a bounded `sed` command, installs it with
`npm install --global --prefix "$RUNNER_TEMP/pnpm-setup"`, checks
that the installed `pnpm --version` prints that version, and puts the prefix's `bin` on
`GITHUB_PATH`. The text reader expects a single quoted `packageManager` key and value on one
line in this committed manifest. It does not parse JSON structure: a nested key can be picked up
instead, and malformed JSON containing that line can pass the version check. Each npm attempt
runs under `timeout` (60 s, `PNPM_SETUP_ATTEMPT_SECONDS`) with a
forced kill 10 s later (`PNPM_SETUP_KILL_SECONDS`); the version check has its own 10 s limit
(`PNPM_SETUP_VERSION_SECONDS`) with a 2 s kill, and a check that fails or is stopped fails the
attempt even when it printed the right version. Three attempts, then the step fails. The initial
`packageManager` read has a separate 10 s limit (`PNPM_SETUP_READ_SECONDS`) and a 2 s forced-kill
grace. This initial read runs once; a failure stops setup before the installer retries begin.
These command allowances total 10 + 2 + 3 × (60 + 10) + 3 × (10 + 2) = 258 s by default.
That sum excludes shell scheduling, prefix cleanup, writing `GITHUB_PATH` and waiting for captured
stdout to close after a command ends; it is not a bound on the entire step. An escaped descendant
holding stdout open can delay a captured read or version check after its `end` line, even though
the timed command has ended. In the jobs whose own limit is also 5 minutes (`changes`, `typecheck`,
the `-merge` jobs and `stripe-sandbox`), that job limit
covers every other step too, so there a setup that needs its third attempt can still end with the
job cancelled.

When setup goes quiet, retain the last `start` line and the next `end` line. The script writes
these to stderr before and after each bounded command, including a shell-escaped command, the
configured limit, exit status and elapsed whole seconds. Installation and `pnpm --version` have
separate labels. A successful command that prints the wrong version gets a separate mismatch
message. The initial read and each prefix cleanup also announce themselves, so a lack of installer
output does not by itself mean npm is running. Cleanup still runs outside these command limits.

**2026-11-05, A1339 measurements:** before A1338, main run
[42037652276](https://github.com/clintongormley/waitron/actions/runs/42037652276) had 81 completed
pnpm-setup steps: median 2 s, with successful steps lasting 10, 12 and 17 s. These are whole-step
times, including installation and version checking, not measurements of the initial read alone.
After A1338, attempt 1 of run [42051923779](https://github.com/clintongormley/waitron/actions/runs/42051923779)
logged `packageManager read: end status=124 elapsed=10s` in jobs `127331413062`, `127331413369`
and `127331413397`, before any installer attempt or test. Another setup step passed in 12 s.
A slow first Node start is a hypothesis; those logs establish the timed-out operation, not why
Node waited. With the former Node reader, the slow-Node stub reproduced the refusal.

**2026-11-05, A1339:** the initial read uses `sed` rather than starting Node before the workflow
sets Node up. The slow-Node regression case must still install the manifest's version on its first
attempt and publish its bin directory; the read-timeout cases use a slow reader stub and retain
their refusal and forced-kill checks. The read, install and version phases keep their separate
limits and progress reports. npm still starts Node inside its install attempt, which has the
longer 60 s allowance and can retry. Removing the initial Node dependency does not explain the
two earlier silent stalls.

**2026-11-05, A1338 (the Node reader was replaced by A1339):** run [42034714487](https://github.com/clintongormley/waitron/actions/runs/42034714487),
job `127269970638`, logged the setup invocation at `13:25:05Z` and the step timeout at
`13:30:17Z`, with no intervening script output. The earlier script logged nothing before its
initial Node read, which had no timeout, and no progress before each installer/version result.
In `scripts/ci-setup-pnpm.test.mjs`, a silent two-second Node stub with a one-second read allowance
first reached installation and exited successfully; after the read bound was added, it exits 1,
reports read status 124 and never invokes npm. This reproduces a silent pre-install wait; it does
not identify the command running in that CI job. A live-child test releases its first installer
stub only after receiving the full install-start line; the stub must acknowledge that release
before it exits. The silent install/version tests report all three
statuses before their own outer test deadline. Retain the next recurrence's named phase before
assigning its cause; the successful fresh-runner sample did not diagnose or repair the old stall.

The stall: main run `38799624567`, job `test-dashboard (2)`. `pnpm/action-setup@v6` printed
"Running self-installer..." and then nothing for 260 s; the next main run did the same shard in
3 min 39 s.

What the action does (source at tag v6, `f520eceda224fe1a4aed5a2a27a194379a409996`,
`src/install-pnpm/run.ts`): `npm ci` of a bootstrap pnpm from a lockfile committed in the action,
into `~/setup-pnpm`, then `pnpm self-update <version>` — two network fetches, neither under any time
limit. A `uses:` step can take `timeout-minutes`, so the action could be bounded in place; but a
retry would need a second copy of the step (`continue-on-error` and a conditional repeat) at every
site, and the two fetches inside the action cannot be bounded separately. So it was replaced.

Measured 2026-10-15: the `Run pnpm/action-setup@v6` step over the last 8 finished `ci.yml` runs on
`main`, from `gh api repos/{owner}/{repo}/actions/runs/<id>/jobs`, each step's
`completed_at - started_at` in whole seconds — 376 step records. Half took 1 s or less, 90% 7 s or
less, 95% 13 s or less; 15 took over 20 s (22, 31, 42, 60, 69, 75, 86, 98, 103, 115, 122, 132, 159,
226, 264), 11 of them over 60 s. The 60 s per attempt was chosen from these timings of the ACTION,
whose two fetches are not the script's one `npm install`; whether the slow ones were stalled or just
slow was not checked.

The control, `scripts/ci-setup-pnpm.test.mjs`, runs the real script under a stubbed `npm` that
sleeps 300 s, with a 1 s limit and a 1 s kill grace: it prints three
`attempt N of 3 failed or stalled` lines and exits 1 in under 15 s. With the `timeout` prefix taken
off the npm call, that case failed (2026-10-15). A second case uses a stub that ignores the polite
stop (`trap '' TERM`); with only `-k` taken off, it failed and the plain hang case still passed.

The script prefers GNU's timeout: `gnutimeout` (Ubuntu 26.04's name for it, package
`gnu-coreutils`), then `gtimeout` (macOS Homebrew), then `timeout`. On GitHub's `ubuntu-26.04`
image `/usr/bin/timeout` is uutils coreutils 0.10.0 (a Rust rewrite of the GNU tools), whose forced
kill reaches only the command it started, so a process that command started and that ignores the
polite stop keeps running after the attempt ends. On 26.04 runners the "kills an attempt that
ignores the polite stop" case timed out at its 30 s limit (main run `41397795382`'s root-guards,
among others). Measured in run `41409021580`, PR #2400's diagnostic workflow, on GitHub
ubuntu-26.04 and 24.04 runners, 2026-11-02, with
`timeout -k 1 1 bash -c "trap '' TERM; sleep 304; exit 0"` under `strace`: on 26.04 it sent
SIGTERM to the group but SIGKILL only to the `bash`, and the `sleep` exited 0 afterwards; GNU
timeout on 24.04 sent SIGKILL to the group, and `gnutimeout -k 1 1` on 26.04, run in the same
shape without `strace`, was itself killed (bash reported it `Killed`) and left no `sleep` of its own
running.

The cause in the source: uucore 0.10.0, `src/uucore/src/lib/features/process/unix.rs:111-113` —
`send_signal_group` first tries to ignore the signal itself, which fails for SIGKILL, so the group
kill is never sent. The "prefers gnutimeout" case in `scripts/ci-setup-pnpm.test.mjs` checks only
that `gnutimeout` is picked first, through a wrapper around whichever timeout the machine has.

The cache moved. The action exported `PNPM_HOME=~/setup-pnpm/node_modules/.bin`, and pnpm 9.15.0
puts its store under `$PNPM_HOME/store/v3` when that is set (`PNPM_HOME=/tmp/fakehome pnpm store
path` printed `/tmp/fakehome/store/v3`, run 2026-10-15 on macOS). The script exports no `PNPM_HOME`,
so the store is at pnpm's default path, and `actions/setup-node`'s `cache: pnpm` entries saved under
the old path will most likely miss once per job until `main` has saved new ones; that was not
measured. The old entries are left for the cache's least-recently-used eviction.

A744 left image-build installs outside this workflow-setup change. **2026-10-16:** A745 adds
separate limits to the Dockerfile's two installs; see “The image build bounds its package installs”
below.

Guards: "the workflows' pnpm setups" in `scripts/ci-workflow.test.mjs`, weaker than its name — it
reads every workflow as TEXT and does not run it: no non-comment `uses: pnpm/action-setup`, a
`timeout-minutes` on every step running the script, and the setup before each job's first step that
runs `pnpm`. A setup in a composite action or a reusable workflow is invisible to it, and a `pnpm`
run by a script the step calls is not seen, and the step's `timeout-minutes` is not compared with
the script's worst case. `scripts/setup-node-pnpm.test.mjs` finds the setup only by a one-line
`run: bash scripts/ci-setup-pnpm.sh`. The script's behaviour — the bound, the kill
grace, the retries, the version check, refusing an empty `RUNNER_TEMP` or `GITHUB_PATH`, a
PATH with no timeout command, and a `packageManager` that is not an exact version — is
run under a stubbed npm by `scripts/ci-setup-pnpm.test.mjs`; the real registry is never contacted
by it.

#### Give a healthy version check its normal allowance

When you simulate a stalled command, shorten the deadline only for that case. The pnpm setup
suite lets healthy version checks use the script's ten-second default; only its deliberately
hanging version check sets a one-second limit. The install-hang and ignored-stop cases retain
their own short install limits, and every child still has the thirty-second outer bound.

A746's controlled probe delays the first successful version check by two seconds. With the former
blanket one-second version limit, `pnpm exec vitest run scripts/ci-setup-pnpm.test.mjs -t 'slow
successful first version'` failed: installation succeeded on attempt 2 rather than the required
attempt 1. For this probe, a temporary wrapper on `PATH` invoked the real `gtimeout` with
`--verbose` and logged each call's exit status. That wrapper recorded TERM and exit 124 for the
first version check. The same added case in the full root run failed beside 6,694 passing cases. The unchanged root
baseline had passed all 6,694 cases, so this probe establishes the short-limit failure mechanism;
it does not establish why A737's original intermittent first check was delayed.

**2026-11-06, ordinary version failures:** A974's pre-push check for #2509 expected status 1
from each version failure. The first returned 1; the next two hit the fixture's one-second
allowance and returned 124. A controlled two-second delay under the old allowance reproduced
that mismatch. The original log is retained in lane F's
`receipts/a974-split-table-names-20261106/`; its host load was not recorded.

The diagnostic now delays its first nonzero version command by two seconds, asserts that the
reported first-call duration reaches two seconds, and lets it use the script's ten-second default.
All original phase/status assertions remain. The install and version stall controls shorten only
the phase they deliberately stall. The production script and its limits are unchanged.

The slow-Node control also gives its healthy reader the normal read allowance and injects a
two-second reader delay whose reported duration is asserted. With a one-second read limit it
fails at the original success assertion; with the default it installs on attempt 1 and retains
the empty-`nodeArgs` assertion.

The zero-delay ordinary-failure control, timed around real `gtimeout` and the stub in a disposable
checkout of `46fde7944a`, took 0.12–0.23 seconds per version call during a concurrent root-guard
run (one-minute host load 4.73). This is a local instrumented sample, not a worst-case bound.
It does not establish what delayed the original commands. Run the passing delayed control with
`pnpm exec vitest run scripts/ci-setup-pnpm.test.mjs -t 'identifies each version-then-fails failure'`.
To reproduce the former mismatch in a disposable checkout, add `PNPM_SETUP_VERSION_SECONDS: "1"`
to that row's environment while keeping the delay and the original status-1 assertion.

### Every Node setup is bounded

Each `actions/setup-node` site has two adjacent attempts, each with
`timeout-minutes: 2`. The first has `id: setup-node` and `continue-on-error: true`;
the second runs only for `steps.setup-node.outcome == 'failure'` and does not tolerate
failure. Both use the same action version, inputs and environment. A successful first attempt
skips the retry. The job's existing deadline still covers all its steps, so a five-minute job
can exhaust its time before both attempts finish. This does not bound the runner's earlier
action-repository download or add a separate limit to post-job cache saving.

On 18 November 2026, a 177,466,126-byte pnpm archive paused during download to
disposable runners. In [server shard 4](https://github.com/clintongormley/waitron/actions/runs/44368424650/job/135029629291),
both attempts reported zero bytes for about 30 seconds before receiving data and later
reached their deadlines. [A later main lint job](https://github.com/clintongormley/waitron/actions/runs/44370591985/job/135036381086)
also reached both deadlines during the restore. The cause of the pauses is unknown.

CI jobs that install packages and can run on the disposable server pass `cache: pnpm` to both
Node setup attempts on GitHub-hosted runners. On disposable runners they pass an empty cache
input and populate the store during the frozen install. CI runs the install once under the
enclosing job deadline. A registry transfer that stalls can spend the remaining job time there.
The cache case in `scripts/ci-workflow.test.mjs` evaluates the declared inputs for both runner
environments. Job logs show which downloads actually ran.

| Source | Source words | Application here |
| --- | --- | --- |
| [GitHub Actions runner context](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#runner-context) | “The environment of the runner executing the job” | Use `runner.environment` to choose the cache input after placement. |
| [setup-node at 949feb2](https://github.com/actions/setup-node/blob/949feb2413d6458794dcd2491c4babbbce0c15c1/src/main.ts#L146-L169) | `const npmRegex = /^(\^)?npm(@.*)?$/` | With an empty input, the automatic detector does not enable caching for this repository's pnpm declaration. |

A1254 measured the latest 200 repository workflow runs returned by the API on 2026-10-31,
from `2026-10-30T18:26:26Z` through `2026-10-31T08:09:05Z`. Across 6,268 job records,
4,343 main `Run actions/setup-node@v7` steps were present, excluding `Post …` steps:

- 4,335 succeeded: median 8 seconds, 99th percentile 11 seconds, maximum 29 seconds.
- One exceeded 60 seconds: [run 41176538952, dashboard shard 1](https://github.com/clintongormley/waitron/actions/runs/41176538952/job/124465342022),
  cancelled after 420 seconds. No shard tests ran in that job; the internal cause remains unverified.
- Three other setup steps were cancelled after 2, 8 and 2 seconds; four were skipped.
  Thus eight step records were not successful, including the four skipped records.

The scan used `gh api repos/clintongormley/waitron/actions/runs?per_page=100&page=N`
for pages 1 and 2, then each run's `/jobs?per_page=100&page=N` pages. Durations are
`completed_at - started_at`; post steps and skipped steps are excluded from the executed timings.
The sample covers all workflow names and branches, with the latest job attempt returned by the API.
A single jobs-page request returned HTTP 502; collection resumed from saved pages and completed.
The two-minute limit gives the sample's slowest successful setup room; it does not establish a
maximum duration for every healthy future setup.

External provenance, read 2026-10-31:

| Claim | Source's words | Application here |
| --- | --- | --- |
| A step has its own deadline | [Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idstepstimeout-minutes): “before killing the process” | Each attempt declares its own two-minute limit. |
| A first failure may be tolerated | [Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idstepscontinue-on-error): “Prevents a job from failing when a step fails.” | Only the first attempt sets `continue-on-error: true`. |
| Retry selection uses the original result | [Steps context](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#steps-context): “before `continue-on-error` is applied” | The retry checks `outcome`, rather than the adjusted `conclusion`. |

Source-level corroboration, rather than a hosted failure probe: runner
[v2.337.0 `StepsRunner.cs:323–336`](https://github.com/actions/runner/blob/v2.337.0/src/Runner.Worker/StepsRunner.cs#L323-L336)
assigns `TaskResult.Failed` when the step's cancellation token is set while the job's is not,
and assigns `TaskResult.Canceled` for the other cancellation path. Its source words are
`step.ExecutionContext.Result = TaskResult.Failed`. The tagged file was fetched through the
contents API (blob `4a114fe0b241c1b6e9ebb7bf205b05108e0faea5`); this does not establish
which runner version a future hosted job uses or prove that a real setup timeout recovers.

The Node-setup cases in `scripts/ci-workflow.test.mjs` are weaker than their name:
they read literal workflow steps and check that both deadlines are whole numbers from one to two
minutes, the failure-only condition, tolerated
first failure, strict second failure, and equal action versions, inputs and environment. They do
not run the hosted timeout or retry path, validate YAML or check for duplicate step ids. The
current sites all use two minutes; this guard also permits a one-minute limit. Composite actions, external reusable workflows, YAML
anchors and expression-based action names are outside the reader. `scripts/setup-node-pnpm.test.mjs`
continues to check the package-manager cache prerequisites for both attempts.

### Every checkout is bounded

Every `actions/checkout` step in `.github/workflows/*.yml` is three steps in a row:

```yaml
      - id: checkout
        name: Check out the code
        uses: actions/checkout@v7
        timeout-minutes: 2
        continue-on-error: true
        env:
          GIT_HTTP_LOW_SPEED_LIMIT: 1000
          GIT_HTTP_LOW_SPEED_TIME: 20
      - name: Stop the first checkout's leftover git
        if: steps.checkout.outcome == 'failure'
        run: for p in $(pgrep '^git(-remote-https?)?$'); do [ "$(readlink /proc/$p/cwd)" = "$GITHUB_WORKSPACE" ] && kill -9 "$p" && echo "stopped git $p"; done; true
      - name: Check out the code, second attempt
        if: steps.checkout.outcome == 'failure'
        uses: actions/checkout@v7
        timeout-minutes: 2
        env:
          GIT_HTTP_LOW_SPEED_LIMIT: 1000
          GIT_HTTP_LOW_SPEED_TIME: 20
```

A site that passes `with:` (for example `fetch-depth: 0`) carries the same `with:` block on both
attempts. There are two layers of limit:

1. **git's own low-speed limit.** git reads `GIT_HTTP_LOW_SPEED_LIMIT` and `_TIME` from the step's
   environment, which the action passes to every git it runs. A transfer that moves less than
   1000 bytes a second for 20 s is ended by git with exit 128, and the action's built-in retry runs
   the fetch again — three fetches at most, 10–20 s apart. For a transfer silent from the start,
   the worst case is 3 × 20 + 2 × 20 = 100 s, inside the step's 120 s. A fetch that moves data
   first and then stalls takes longer (a review on 2026-10-20, in an `ubuntu:24.04` container
   against a local server that sent 20 KB/s for 25 s and then nothing, measured one fetch at
   51.3 s), so three of them can reach the step's limit, which then ends them.
2. **The step's `timeout-minutes: 2`**, for a stall git's limit cannot see: a TLS handshake that
   never completes, or a TCP connect to an address that never answers (both measured below).
   `continue-on-error` lets the job go on; the stop step kills the first attempt's git processes,
   which the runner leaves running; the second attempt runs under its own 2-minute limit and fails
   the job if it fails.

Worst case for one checkout: 2 + 2 minutes. The low-speed limit is set on the two checkout steps
only, so no other step's git sees it. Each workflow file carries one pointer
comment to this section rather than one per site.

A first attempt that fails leaves `##[error]` annotations on a run that still passes. That is the
trace of the stall, kept on purpose. The steps carry names, so the jobs API reports `Check out the
code` and `Check out the code, second attempt`, no longer `Run actions/checkout@v7`; nothing under
`scripts/` or `.github/` read the old name (`grep -rn "Run actions/" scripts/ .github/` found
nothing on 2026-10-20), but a tool elsewhere that does must use the new names.

#### The stalls (2026-10-20)

| Run / job | What happened |
| --- | --- |
| `39446310822`, `test-dashboard (2)` (lane G, `feat/a669-4-kitchen-allergy`) | `git -c protocol.version=2 fetch --no-tags --prune --no-recurse-submodules --depth=1 origin +157e6fa…:refs/remotes/pull/1919/merge` at 15:15:31.76Z, then nothing until `##[error]The operation was canceled.` at 15:21:25.20Z (353 s). Receipt: `~/waitron-campaign-g/receipts/resume-a669-wording-20261020-164550/checkout-job-log.txt`. The same fetch run locally: 8.534 s, exit 0 (`checkout-probe-result.json`). |
| `39440790729` attempt 1, `test-server (4)` (lane C, `feat/a757-4b-owner-look-changes`), job `118690011926` | Jobs API (`gh api repos/clintongormley/waitron/actions/runs/39440790729/attempts/1/jobs`): step `Run actions/checkout@v7` started 14:42:12Z, completed 14:52:10Z, `cancelled`; the job `cancelled` at its 10-minute limit. |
| `39444354037` (a `main` run), `test-till (3)`, job `118702531645` | The fetch started 15:09:30.14Z and printed `* [new ref]` at 15:14:13.00Z — 283 s, then succeeded. `gh run view 39444354037 --log --job 118702531645`. |

All three fell between 14:42 and 15:21 UTC on 2026-10-20. Whether GitHub reported an incident then
was not checked.

#### What the action does with a stalled fetch

Source of the pinned `actions/checkout@v7` (`3d3c42e5aac5ba805825da76410c181273ba90b1`), fetched
with `gh api -H 'Accept: application/vnd.github.raw' "repos/actions/checkout/contents/<path>?ref=<sha>"`:

- `src/git-command-manager.ts` L315–317 — the fetch is wrapped in the retry helper:
  `await retryHelper.execute(async () => { await that.execGit(args) })`
  (https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/src/git-command-manager.ts#L315-L317).
- `src/retry-helper.ts` L3–5 and L25–43 — `defaultMaxAttempts = 3`, sleeps 10–20 s, and retries
  only when the action throws: `try { return await action() } catch (err) { core.info(...) }`
  (https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/src/retry-helper.ts#L25-L43).
- `src/git-command-manager.ts` L628–653 — git runs with `env` copied from `process.env` plus the
  action's own, and `result.exitCode = await exec.exec(\`"${this.gitPath}"\`, args, options)` with
  no time limit in `options`
  (https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/src/git-command-manager.ts#L628-L653).
  So a fetch that never exits is never retried, and a variable on the step's `env:` reaches git.
- `src/git-directory-helper.ts` L33–46 — a later checkout into the same directory deletes
  `index.lock` and `shallow.lock` "left by a previously canceled run or crashed git process", and
  L117–124 deletes the contents when it cannot reuse them.

#### Local measurements

The action's own `dist/index.js` from that SHA, driven by `/tmp/a935-probe/run-action.sh` with
`GITHUB_SERVER_URL`/`INPUT_GITHUB-SERVER-URL` pointed at a local server (node v26.11.1, git 2.56.0,
macOS, 2026-10-20). Before each run the failing case was stated: for "the action waits forever" it
is an exit before the outer limit; for "the low-speed limit ends it" it is exit 124 at the outer
limit.

| Probe | Printed |
| --- | --- |
| A1: silent server (accepts, never answers), no low-speed limit, `gtimeout 150` | `exit=124 seconds=150`; last log line is the `git … fetch` command, the same shape as the CI log |
| A2: silent server, `GIT_HTTP_LOW_SPEED_LIMIT=1000 GIT_HTTP_LOW_SPEED_TIME=10` | `exit=1 seconds=65`; three `Operation too slow. Less than 1000 bytes/sec transferred the last 10 seconds`, with `Waiting 20 seconds` and `Waiting 13 seconds` between |
| A5: server sending an HTTP 200 head, then one byte every 2 s, same limit | `exit=1 seconds=66` |
| A3 / A4: github.com, `actions/checkout` at that SHA, with / without the limit | `exit=0 seconds=1` / `exit=0 seconds=2`, HEAD `3d3c42e…` both |

git alone, in `ubuntu:24.04` (git 2.43.0, libcurl 8.5.0 OpenSSL), each under `timeout 60`:

| Probe | Printed |
| --- | --- |
| P1 silent, no limit | `exit=124 seconds=60` |
| P2 silent, limit 1000/10 | `Operation too slow …` `exit=128 seconds=10` |
| P3 trickle, limit 1000/10 | `exit=128 seconds=10` |
| P4 `http://10.255.255.1` (no answer to connect), limit 1000/10 | `exit=124 seconds=60` — the low-speed limit did not end it |
| P5 / P6 github.com, with / without limit | `exit=0 seconds=1` both |
| P7 `https://` to the silent server (a TLS handshake that never completes), limit 1000/10, under `timeout 400` | `SSL connection timeout` `exit=128 seconds=300` — the low-speed limit did not end it; curl's 300 s connect timeout did |

Margin for a full-history fetch: `git fetch` of all of `clintongormley/waitron` (292 MB `.git`)
from this Mac took 14 s with limit 1000/20, and 15 s and 13 s with the window cut to 2 s — the
2-second window never fired. (Since A1316, 3 November 2026, the full-history checkout is
blobless: see [the section on it](#the-full-history-checkout-skips-old-file-contents-a1316).)

#### Why the stop step's pattern is not `pgrep -x git`

A fetch runs as three processes: `git fetch`, a `git remote-http` (or `remote-https`) wrapper, and
its child `git-remote-http` (or `git-remote-https`), which holds the socket. On Linux a process
name (`comm`) is cut to 15 characters, so both helpers show as `git-remote-http`.

Measured in `ubuntu:24.04`, git 2.43.0, `procps` installed: a `git fetch` started in the background
against the silent server, then after 3 s `ps -eo pid,comm,args | grep -E ' git(-remote-http)?( |$)'`,
then a stop loop with `GITHUB_WORKSPACE` set to the fetch's directory. The failing case for "the
stop step leaves nothing" is a `git-remote-http` line printed after the stop.

- Over `http://`: three processes — `git` (`git -c protocol.version=2 fetch …`), `git`
  (`/usr/lib/git-core/git remote-http …`) and `git-remote-http`
  (`/usr/lib/git-core/git-remote-http …`), all three with that directory as their working
  directory. `pgrep -x git` printed the first two only; `pgrep '^git(-remote-https?)?$'` printed
  all three.
- Over `https://`: the same three, the child's `comm` being `git-remote-http` while its command is
  `/usr/lib/git-core/git-remote-https` (the 15-character cut). Same two pgrep answers.
- The stop loop with `pgrep -x git`: `stopped git` twice, then the `git-remote-http` line was still
  printed — over both schemes. With `pgrep '^git(-remote-https?)?$'`: `stopped git` three times,
  then `no git process left` — over both schemes.

The same split was seen on macOS with git 2.56. The stop step kills only processes whose working
directory is `$GITHUB_WORKSPACE`. Leaving the leftovers running was rejected: a fetch that resumed
would write into `.git` while later steps read it.

#### What the runner does (CI probes)

Runner source v2.337.0 (`src/Runner.Worker/StepsRunner.cs` L322–329): a step whose own time limit
runs out while the job's has not gets `The action '…' has timed out after N minutes.` and
`TaskResult.Failed`; `ExecutionContext.ApplyContinueOnError` then sets `Outcome = Result` and
`Result = Succeeded`. Measured on the throwaway branch `probe/a935-checkout-stall`:

- Run `39468071988`, job `outer-bound` (first attempt pointed at a silent local server with
  `github-server-url`, no low-speed limit, `timeout-minutes: 1`, `continue-on-error: true`):
  `##[error]The action 'Run actions/checkout@v7' has timed out after 1 minutes.`, then
  `attempt 1 outcome=failure conclusion=success; attempt 2 outcome=success`, HEAD equal to
  `GITHUB_SHA`, `status lines: 0`. The first attempt's git outlived the step:
  `2210 64 /usr/bin/git -c protocol.version=2 fetch …` and the wrapper
  `2211 64 /usr/lib/git-core/git remote-http origin http://127.0.0.1:18081/…` were still running.
  That probe's report used `grep '[g]it '`, which cannot match `git-remote-http`, so whether the
  child was also running was not seen. Both post-job checkout cleanups succeeded.
- Same run, job `inner-bound` (limit 1000/20, `timeout-minutes: 3`): three
  `Operation too slow … the last 20 seconds`, `Waiting 10 seconds`, `Waiting 13 seconds`; the first
  attempt failed after 83 s (17:40:14 → 17:41:37); the second attempt succeeded in 8 s.
- Same run, normal speed, five of each, `Run actions/checkout@v7` step seconds: bounded shape
  `fetch-depth: 1` 12, 10, 9, 10, 10 and `fetch-depth: 0` 12, 19, 15, 13, 15; plain checkout
  `fetch-depth: 1` 5, 10, 11, 9, 10 and `fetch-depth: 0` 19, 15, 15, 15, 24. Every second attempt
  `skipped`.
- Run `39469682050`, job `inline-stall`: an earlier stop step (`pgrep -x git`, `$PWD`) printed
  `stopped 2215` and `stopped 2216` — the fetch and the wrapper; the second attempt then took 6 s
  with HEAD equal to `GITHUB_SHA`. Whether the child survived was not seen.

Healthy baseline on `main`: the `Run actions/checkout@v7` step over the 10 latest completed
`ci.yml` runs on `main` (read 2026-10-20 about 17:40 UTC, `gh api …/runs/<id>/jobs`, whole
seconds), 378 step records: median 10, 90th percentile 17, 99th 24, longest 285 (the `test-till (3)`
stall above); next longest 37.

The three steps as committed, on a real runner (throwaway branch `probe/a935-final`, run
`39477790287`, 2026-10-20). Each job ran the steps exactly as written in `ci.yml`'s `lint` job,
with one addition carried identically on both attempts so the guard's "second attempt differs"
check still passes:
`github-server-url: ${{ steps.checkout.outcome == 'failure' && 'https://github.com' || '<silent server>' }}`
— during the first attempt its own outcome is still empty, so only the first attempt was pointed at
a local server that accepts a connection and never answers. A background loop wrote
`ps -eo pid,comm,args | grep -E ' git(-remote-http)?( |$)'` every second, and a report step printed
each process's first sighting, then the same `ps` line once more. Before the run, the failing cases
were stated: a step timeout or a red job for the transfer stall; a red job or a `git-remote-http`
line in the final `ps` for the handshake stall.

- `transfer-stall` (`http://127.0.0.1:18081`): three fetches each ended
  `Operation too slow. Less than 1000 bytes/sec transferred the last 20 seconds`, with
  `Waiting 19 seconds before trying again` and `Waiting 10 seconds before trying again` between,
  then `The process '/usr/bin/git' failed with exit code 128`. The first attempt took 89 s
  (18:47:22 → 18:48:51) and never reached its step limit; the stop step printed nothing; the second
  attempt took 9 s. Report: `first attempt outcome=failure conclusion=success`, HEAD equal to
  `GITHUB_SHA`, `status lines: 0`, `no git process left`. Each failed fetch had shown three
  processes — `git` (the fetch), `git` (`git remote-http`) and `git-remote-http`.
- `handshake-stall` (`https://127.0.0.1:18081`): the first attempt printed its `git … fetch`
  command at 18:47:22, then nothing until
  `##[error]The action 'Check out the code' has timed out after 2 minutes.` at 18:49:22. The
  background `ps` had seen `2088 git /usr/bin/git -c protocol.version=2 fetch …`,
  `2089 git /usr/lib/git-core/git remote-https origin https://127.0.0.1:18081/…` and
  `2090 git-remote-http /usr/lib/git-core/git-remote-https origin https://127.0.0.1:18081/…`. The
  stop step printed `stopped git 2088`, `stopped git 2089`, `stopped git 2090` — the child holding
  the socket included. The second attempt took 11 s. Report:
  `first attempt outcome=failure conclusion=success`, HEAD equal to `GITHUB_SHA`, `status lines: 0`,
  `no git process left`. The job passed.
- `normal`, five of each, the first attempt's step seconds from the jobs API: `fetch-depth: 1` 8,
  11, 9, 8, 9 (median 9) and `fetch-depth: 0` 14, 15, 14, 15, 14 (median 14). Every stop step and
  second attempt `skipped`. The failing case set beforehand was a shallow median over 15 s, a
  full-history median over 25 s, or any second attempt that ran.
- CodeQL, the converted `codeql.yml` dispatched on the probe branch
  (`gh workflow run codeql.yml --ref probe/a935-final`), run `39477797238`: all four legs (`actions`, `c-cpp`,
  `javascript-typescript`, `python`) `success`, the first attempt's step seconds 10, 5, 9, 9, and
  every stop step and second attempt `skipped`; the `javascript-typescript` leg took 1129 s.

#### Why 2 minutes and two attempts

Longest successful job, whole seconds, over the 10 latest green `ci.yml` runs on `main`
(`39449527877, 39444354037, 39425472781, 39421546551, 39415896185, 39415045602, 39411771855, 39409089053, 39408937593, 39405783763`),
against the job's limit in `ci.yml`:

| Job | Longest | Limit | Room |
| --- | --- | --- | --- |
| typecheck | 144 | 300 | 156 |
| lint | 283 | 480 | 197 |
| root-guards | 206 | 480 | 274 |
| test-server (8) / (9) | 399 / 392 | 600 | 201 / 208 |
| test-till (3) | 138 healthy (400 was run `39444354037`, the 283 s stall itself) | 600 | 462 |
| changes, each `-merge` job | 38, at most 46 | 300 | over 250 |

One stall that ends the first attempt at its limit adds at most about 120 s (the healthy ~10 s
checkout is already inside the figures), which fits every row; the least room is in `typecheck`
(156 s) and `lint` (197 s). Two stalls end the job at the second attempt's failure, about 4
minutes in — before every job's limit, so the job reports a failed checkout rather than a
cancellation. A third attempt would push a triple stall past the 5-minute jobs' limits.

The step limit cannot be 90 s: github/docs `workflow-syntax.md` (commit `c67a9362`), under
`jobs.<job_id>.steps[*].timeout-minutes`: "Fractional values are not supported. `timeout-minutes`
must be a positive integer." One minute would cut the low-speed retries short (three 20 s windows
plus two waits need 100 s for a transfer silent from the start, and more for one that moved data
first), so 2 minutes it is.

#### Why not another shape

- **A script like `scripts/ci-setup-pnpm.sh`:** the script is in the repository the step is about
  to check out, so it cannot run before it.
- **A `./` local composite action:** github/docs `workflow-syntax.md` (commit `c67a9362`): "You
  must check out your repository before using the action".
- **A composite action in this repository named by owner and ref** (one file holding the stop and
  the second attempt): in run `39469682050`, merely naming it made the runner download this whole
  repository at job set-up even when the step was skipped
  (`Download action repository 'clintongormley/waitron@32edde19…'`): "Set up job" took 13, 17, 16,
  14, 12 s against 0, 1, 1, 1, 0 s for a plain checkout job. Also github/docs `metadata-syntax.md`
  lists `runs.steps[*]` keys `run`, `shell`, `if`, `name`, `id`, `env`, `working-directory`,
  `uses`, `with`, `continue-on-error` — no `timeout-minutes`, so a composite cannot bound its own
  first attempt.
- **YAML anchors to shorten the copies:** every guard in `scripts/ci-workflow.test.mjs` reads text
  and would see `- *alias` as an empty step; not tried on GitHub.
- **Step limit only, no low-speed limit:** every silent stall would cost the full 2 minutes before
  the retry; with the limit, the action ends a transfer silent from the start in about 100 s at
  worst and retries inside the same step.
- **Low-speed limit only:** P4 and P7 — a connect or handshake stall is not ended by it, and P7
  waited 300 s per fetch, three fetches.

#### The guard

The checkout cases in `scripts/ci-workflow.test.mjs` ("the workflows' checkouts"), weaker than
their name: they read every workflow as TEXT and never run one; a checkout in a composite action,
a called workflow outside `.github/workflows/`, or written through an anchor or expression is not
seen; they hold the first attempt to exactly 2 minutes and the second to at most 2, but do not
judge the low-speed numbers, nor whether the stop step stops anything. They also refuse valid
YAML no site uses: a quoted `timeout-minutes: "2"`, an `if:` wrapped in `${{ }}`, and a low-speed
value followed by a `# comment`.

Deletion proof, 2026-10-20, in a throwaway detached worktree of `79c8459cc`: with the stop step
deleted from `licence.yml`'s first job, `pnpm exec vitest run scripts/ci-workflow.test.mjs -t
'bounds and retries every checkout'` printed `Tests  1 failed | 221 skipped (222)` with exactly

```
"licence.yml: job licence-integrity: leftover git not stopped",
"licence.yml: job licence-integrity: a stall fails the job",
```

— the first attempt, and the second attempt judged on its own once no stop step sits between them.
The same command on the unedited file printed `Tests  1 passed | 221 skipped (222)`.
(`licence.yml` was folded into `ci.yml`'s `changes` job on 2026-11-08, A1455.)

#### Checkout stage diagnostics (28 October 2026, A1178)

A checkout timeout does not identify what Git was waiting for. In three morning main runs
(`40670031426`, `40674869520`, `40695623711`), each run's 76 first checkouts had medians of
11, 12 and 12.5 seconds, with no retry. Later run `40723334721` had a 42.5-second median
and eight retries. Main run `40741827622`, changes job `123005140759`, exhausted both
120-second attempts while fetching full history. Its log did not identify a transfer or
indexing stage. The underlying cause remains unknown.

Fresh local HTTPS fetches of morning main `e0f3e261c` and afternoon main `2906505d1`
produced pack files of 398,612,993 and 404,557,773 bytes, a 1.49% increase, in 17.221 and
15.171 seconds. These are development-machine controls, not the original hosted transfers.
They did not reproduce the timeout.

In `ci.yml`, both checkout attempts set `GIT_TRACE2_EVENT=1` at step
scope. Read the JSON events in the checkout log to locate the last entered region and its
matching exit, or an unfinished child process. After a successful checkout, **Measure checkout
objects** prints whether the repository is shallow and each pack file's byte count. Those counts describe
stored packs, not network traffic. The two-minute attempt limits, low-speed settings, cleanup
and failure-only retry remain in place. Other workflows do not enable these diagnostics.

A local `git ls-remote https://github.com/actions/checkout.git HEAD` control emitted no trace
events; the same command with `GIT_TRACE2_EVENT=1` emitted 26 JSON events on stderr and
returned the same ref on stdout.

Hosted comparison run `40765243305` captured first-attempt timeouts in full-history `changes`
job `123087529127` and shallow `test-payments-stripe` job `123089528738`. Both entered
`fetch_refs` and started `index-pack`, with no matching completion before the 120-second bound.
Their second attempts passed in 90 and 19 seconds. An unfinished `index-pack` can still be
waiting for incoming data; these events do not distinguish transfer from local indexing or
establish the underlying cause. A later successful checkout alone does not explain an earlier
timeout.

#### Checkout history belongs to the job that reads it (A1178)

The `changes` job needs history for `scripts/ci-diff-paths.sh`'s merge-base and range
comparisons, and its sign-off step enumerates the push or pull-request range with
`git rev-list`. It keeps `fetch-depth: 0` on both attempts. The suite jobs use depth one;
their commands take fixed package filters or scope values supplied by `changes` rather than
calculating a Git range themselves. This reduces the history requested by those jobs. It does
not establish the cause of a hosted checkout timeout, including the shallow-checkout failure
in main run `40750935978`, till shard 3 (`123038600113`).

The “uses full history, without old file contents, only for change classification and
sign-off” case in `scripts/ci-workflow.test.mjs` checks each literal checkout step in the workflow files.
Since A1316 it also checks that both attempts in the full-history job set
`filter: blob:none` and that no other checkout sets a `filter` (see
[the next section](#the-full-history-checkout-skips-old-file-contents-a1316)). It is
weaker than its name: it reads text, assumes omitted depth means one, and does not inspect
external reusable workflows, composite actions or dynamically selected actions. It names the
one full-history job, `ci.yml`'s `changes`, and checks both attempts. A1316's local
controls, when there were two such jobs, reverted each of the 22 changed
suite checkout inputs independently and deleted each of the four required full-history inputs;
all 26 changes failed this guard, and the restored candidate passed. Existing behavioral
assertions are unchanged.

Full diagnostic baseline [40757792434](https://github.com/clintongormley/waitron/actions/runs/40757792434)
at `f5975bdf5` and full shallow comparison
[40765243305](https://github.com/clintongormley/waitron/actions/runs/40765243305) at `d6afda128`
each passed 76 jobs, with only publishing skipped. Their package test-file and test counts
matched, including all shard merge reports. The root gained one case, the new history guard
(9,323 to 9,324). Coverage gates, mutation, bundle and image checks passed in both runs.
Individual coverage percentages varied slightly; passing thresholds does not assert identical
execution paths.

Across the same 35 converted suite instances:

| Measurement | Full history | Depth one |
| --- | --- | --- |
| Stored pack bytes, median (range) | 408,161,710 (404,847,975–408,185,911) | 206,776,315 (206,774,141–206,776,386) |
| First-checkout seconds, median (range) | 32 (13–114) | 22 (6–120) |

These are stored pack sizes, not bytes transferred over the network. The two hosted runs do
not isolate timing from runner or network conditions. The shallow Stripe job needed its second
attempt, so this conversion reduces requested history without eliminating checkout timeouts.

| Source | Source's words | Use |
| --- | --- | --- |
| [Git Trace2 API](https://git-scm.com/docs/api-trace2#_enabling_a_target), checked 28 October 2026 | “`1` or `true` - Writes to `STDERR`.” | Send the event target to the existing step log without a separate artifact upload. |

#### The full-history checkout skips old file contents (A1316)

Both attempts of the `changes` job's checkout in `ci.yml` set `filter: blob:none` beside
`fetch-depth: 0`. That makes it a blobless partial clone: git downloads every commit and tree,
and only the files of the checked-out commit. The job needs file contents from history only for
rename detection (see below). It runs `scripts/ci-diff-paths.sh`, which reads commit ancestry
(`git merge-base --is-ancestor`) and changed-file names (`git diff --name-only`), and its sign-off
step reads commit messages through `git rev-list` and `scripts/check-signoff.sh`. The two-minute attempt limits, low-speed
settings, leftover-git stop and second attempt are unchanged.

**What was measured on GitHub's runners** (licence workflow, job "Every commit is signed off",
first checkout attempt, 3 November 2026; that job became a step of `ci.yml`'s `changes` on
2026-11-08, A1455):

- 27 October, 22:36–23:51 UTC, 8 runs: 12–17 seconds.
- 3 November, 09:41–16:19 UTC, 26 runs: 18–39 seconds (most 18–24).
- From 16:31 UTC: 55 (`41675053575`); 120, timed out, on both attempts (`41680882273`, a main
  run that failed); 82; 39; 120 and a second attempt of 120 that failed (`41685772545`,
  attempt 1); 93; 95 (`41690570778`); 120 and a second attempt of 21 (`41692130454`); 22
  (`41691903929`).
- The stored pack after a full checkout was 444,478,492 bytes (`41641361130`, 13:06 UTC) and
  445,365,285 bytes (`41690570778`, 18:06 UTC). The size did not change, so the slowdown was
  not history growth. Its cause is unverified: these are stored pack sizes, and an `index-pack`
  time does not separate waiting for data from local indexing.
- In `41690570778`'s trace, `remote_refs` took 8.3 seconds and `fetch_refs` 85.0 seconds; the
  `index-pack` of 121,287 objects ran 76.5 seconds. In `41692130454`'s successful
  attempt `fetch_refs` took 19.6 seconds.

**What was measured locally** (3 November 2026, a development Mac, github.com over HTTPS,
git 2.56.0, emulating the action's fetch of all branches and tags (the action also passes
`--no-tags`; this run did not) with `git -c protocol.version=2 fetch --prune --no-recurse-submodules [--filter=blob:none] origin
'+refs/heads/*:refs/remotes/origin/*' '+refs/tags/*:refs/tags/*'`, then
`git checkout --detach origin/main`):

- Without a filter: fetch 37 seconds plus checkout 1 second; a 445,018,795-byte pack.
- With `--filter=blob:none`: fetch 2 seconds (a 16,428,533-byte pack holding every commit and
  tree) plus checkout 10 seconds, during which git fetched the checked-out commit's files;
  57,415,032 bytes stored in total. Git set `remote.origin.promisor=true` and
  `remote.origin.partialclonefilter=blob:none` by itself.

Locally, then, the blobless checkout stored about an eighth of the bytes the full one did.
That does not rule out a checkout timeout: the checked-out commit's files are still fetched
under the same limits.

**The jobs' own commands gave the same output on the blobless copy as on a full one.** Each
check was stated first as what failure would look like: different output, a non-zero exit, or a
large extra download.

- `scripts/check-signoff.sh` over `origin/main~300..origin/main`: exit 0, output identical
  (empty). `git log --format='%H%n%B' origin/main` with `GIT_NO_LAZY_FETCH=1` gave the same
  SHA-1 (`f9d3ea7b…`) over 5,001 commits as the full copy. Control: `git show --stat HEAD~3`
  with `GIT_NO_LAZY_FETCH=1` exited 128, so lazy fetching really was off and the messages needed
  no file contents.
- `scripts/ci-diff-paths.sh`'s pull-request path on `origin/feat/a1018-s3-start-check`: exit 0,
  62 paths, identical to `git diff --name-only origin/main...origin/feat/a1018-s3-start-check` in
  the full copy. Stored bytes grew from 57,415,032 to 59,330,612.
- Its push-to-main path at `c42f6a40b7`: exit 0, the same baseline (`74046a654e`) and the same 12
  paths as the full copy.
- `git diff --name-only <c>^ <c>` for four commits that rename files (`a5422c5f6c`, `95ba4c803c`,
  `2dece7303b`, `90f41f4907`): identical output each time. Three of them made one fetch each,
  of 70,127, 46,985 and 16,794 bytes, each `git-remote-https` child taking about half a second.

**One behaviour is new.** To pair renamed files, git's rename detection in
`git diff --name-only` needs the contents of the added and deleted files, so in a blobless copy
it fetches them from GitHub on demand (the extra bytes above). That happens in the `changes`
job's classify step, outside the checkout's two-minute bounds and without the low-speed
variables. It is bounded by the `changes` job's `timeout-minutes: 5`, and a failed diff fails
the step (`set -euo pipefail` in `scripts/ci-diff-paths.sh` and in the classify step). On pull
requests that step already made a network call, `git fetch --no-tags origin "$BASE_REF"`
(`scripts/ci-diff-paths.sh:5`).

| Source | Source's words | Use |
| --- | --- | --- |
| [`actions/checkout` `action.yml` at `3d3c42e5` (`v7`)](https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/action.yml#L60-L64), checked 3 November 2026 | “Partially clone against a given filter. Overrides sparse-checkout if set.” | The `filter` input reaches the action's fetch (`src/git-source-provider.ts` sets `fetchOptions.filter = settings.filter`). |
| [git fetch, `--filter`](https://git-scm.com/docs/git-fetch#Documentation/git-fetch.txt---filterfilter-spec), checked 3 November 2026 | “For example, `--filter=blob:none` will filter out all blobs (file contents) until needed by Git.” | The fetch leaves file contents behind until git needs them. |
| [git partial clone design](https://git-scm.com/docs/partial-clone), checked 3 November 2026 | “Missing objects can later be "demand fetched" if/when needed.” | The checkout and rename detection fetch the files they need. |

The guard is the “uses full history, without old file contents, only for change classification
and sign-off” case, with the limits stated in the section above. In A1316's controls (3 November
2026, when four steps carried the filter), deleting the filter from each of the four steps in turn, and adding it to the `lint` job's two checkout attempts, each failed
it: `pnpm exec vitest run scripts/ci-workflow.test.mjs -t "full history"` exited 1 for each of
the six edits and passed on the unedited file (2 passed, 411 skipped; the other case that name
filter matches, “reads a full history on the first attempt only”, reads a made-up snippet).

### The image build bounds its package installs

A hung package install can consume an image job's whole allowance. The build stage in
`deploy/Dockerfile` gives each `npm install --global pnpm@9.15.0` attempt 60 seconds and each
`pnpm install --frozen-lockfile` attempt 300 seconds. Both use `timeout -k 10`: ten seconds after
the first stop signal, a command that is still running is forcibly stopped. Each failed or
stopped attempt prints its number and command. The first successful attempt ends the loop;
a third failure stops that Dockerfile instruction.

Measured on 2026-10-16 from the first uncached build-stage records in each successful CI run's
`image / smoke` job log (`gh run view <run> --job <job> --log`):

| Run | Job | pnpm setup | Workspace install |
| --- | --- | --- | --- |
| 38830786806 | 116748974125 | 1.8 s | 12.9 s |
| 38843584366 | 116789076300 | 1.8 s | 13.9 s |
| 38846737878 | 116798959862 | 2.0 s | 13.8 s |

The 60-second setup limit allows thirty times this sample's longest setup. The workspace gets
five minutes because a box building a branch uses the same Dockerfile over its own link and
fetches the whole workspace. That allowance is about twenty-one times this sample's longest
workspace install; a slow-link box was not measured. These are per-attempt limits, not build
budgets. Including the kill grace, three setup attempts can take 210 seconds and three workspace
attempts 930 seconds. The CI smoke and publish jobs keep their existing 15- and 10-minute
limits, so their job limit can end the build before all retries finish.

The package-install cases in `scripts/deploy-image-env.test.ts` execute the two Dockerfile
`RUN` bodies under `sh`, with controlled npm and pnpm executables. Each install is checked for
success on attempt one, two and three; three ordinary failures; three hangs; and three installers
that ignore the first stop signal. A timeout adapter records and checks positive command limits
and kill graces, then uses the real timeout executable, shortening only the deliberate hangs to
one second plus a one-second kill grace. The suite checks the command arguments, attempt count,
exit status and whether the next shell command ran. It does not contact a registry, reproduce a
real package-manager hang, or judge whether the chosen production limits suit a particular link.
The image smoke checks the built image separately.

### The GHA cache is a shared per-repository budget, evicted least-recently-used

A new `cache-to: type=gha,mode=max` exporter does not merely cost its own bytes — it competes for
space against every other job's entries, and GitHub reclaims by evicting the least recently used.

Docker layers are what filled it: measured 2026-09-12, the total was at GitHub's 10 GB limit and
image blobs were roughly nine tenths of it, leaving the Playwright browser download and the pnpm
store caches that the test jobs restored to share the remainder. On 2026-10-08 at 09:26 UTC the total
was 11,296 MB, 9,154 MB of it in 941 `buildkit` entries. That was the second reason `publish`
dropped arm64 (`linux/amd64` alone, ci.yml): an emulated second platform's `mode=max` export put a
second set of image layers in on every merge to `main`. Since A399 no workflow exports Docker
layers; the `buildkit` entries already there are left for GitHub to evict, and the pnpm store and
Playwright entries remain.

On 2026-10-11 the cache was CodeQL's: `gh api "repos/:owner/:repo/actions/caches?per_page=100"
--paginate` listed 36 entries and 10,471,063,513 bytes, of which 34 entries and 10,021,766,320 bytes
were keyed `codeql-overlay-base-database-…`, about 1.2 GB for each JavaScript database. The rest was
one `playwright-Linux` entry (271 MB) and one `node-cache` entry (158 MB). GitHub's default setup
saved a database after every push to `main` so that pull-request scans could start from it. Since
A488 CodeQL runs from `codeql.yml`, nightly, and saves nothing (next section).

The total is `gh api repos/:owner/:repo/actions/cache/usage`, but it answers only "how full" — for
WHICH entries a new export competes with, list them with sizes and last-access times
(`gh api "repos/:owner/:repo/actions/caches?per_page=100" --paginate`, or `gh cache list`) and name
them before adding the export.

### The lint job reuses earlier results except on a full run

On a pull request or an ordinary push to `main`, the `lint` job restores the results an earlier
`main` run kept, if there are any for the same Node version and inputs, and ESLint and Prettier
then re-check only files whose content changed. A nightly, release or manual run (`full` is `true`), other than a `server_probe` dispatch, which skips `lint`, restores nothing and checks every file.

The results are kept once a day for each Node version and combination of `eslint.config.js`,
`pnpm-lock.yaml` and every `package.json`, and only by a push to `main`; a pull request reads them
and saves nothing. The Node version is there because both tools ignore results saved under another
one, and `.nvmrc` names only the major version, so two runners can differ. A run restores
before `pnpm install`, because afterwards `**/package.json` would also match the files under `node_modules`. A failed restore or save does not fail the job. Both tools' result files hold
absolute paths, so a run whose checkout folder differs from the saving run's re-checks every file
(measured 2026-11-08 by running a warmed cache over a small fixture from a second folder, not on a
hosted runner).

**What this can miss.** `import-x/no-restricted-paths` reads files other than the one it is
checking, and neither tool's cache watches those. A cached "passed" for an unchanged file can
therefore hide a restricted import that a change to another file caused. The next full run checks
everything; one is scheduled nightly at 02:00 UTC. A change to the Node version or to any of the
files named above starts a new set of results.

**The job's limit is 12 minutes**, one and a half times the longest completed run that checked every
file, not the doubling rule. On 10 December 2026 that run took
[480 s](https://github.com/clintongormley/waitron/actions/runs/48442583963/job/148798740171), and
[another](https://github.com/clintongormley/waitron/actions/runs/48473983639/job/148905280313) was
cancelled at 496 s under the earlier 8-minute limit; both had restored results saved under another
Node version. That day's
[nightly run](https://github.com/clintongormley/waitron/actions/runs/48456007747/job/148849255345),
which restores nothing, took 442 s.

**What it costs the shared cache.** On 2026-11-08 its entries competed with the `node-cache-*`
entries (about 167 MB each) and `playwright-*` (about 279 MB). A whole-repository run on one Mac that
day left 5.7 MB of result files, 0.74 MB after `zstd -3`. At most one set is
kept a day for each Node version and combination of inputs. That run and a second with nothing
changed measured the benefit on the same Mac: ESLint 2 s against 60 s and Prettier 4 s against 85 s.

Guard: the "reuse lint results only on runs that are not full" case in
`scripts/ci-workflow.test.mjs`, weaker than its name: it reads the workflow as text.

### Cache, Docker and CodeQL steps have measured limits

A stalled cache or initialization action should end within its own limit rather than consume
its job. Browser caches get two minutes and `continue-on-error: true`: a restore or save timeout
does not itself fail the job. After a failed restore, the next step removes the browser cache
folder before the browser install runs. The normal install step skips a browser folder with
its completion marker even when its executable is missing. The cleanup
runs only for the restore's failure; a successful restore stays in place. Lint's existing
one-minute optional caches stay as they are. Docker setup and login, and CodeQL initialization,
get one minute. Docker and CodeQL failures still fail the job; analysis uses CodeQL's 60-minute
job limit.

Docker build actions keep limits equal to their enclosing jobs: 15 minutes in image smoke
and 10 in publication. A shorter measured-build limit would cut off the Dockerfile's existing
300-second install attempts before they can retry. These equal limits introduce no earlier
stop than the job already imposed; they do not promise that every internal retry can finish.

The cache and initialization limits use completed action records, doubled and rounded up to
whole minutes. The build limits retain the existing job budgets. These are observations of
completed steps, not tests of a stalled transfer:

| Record | Longest observed step | Limit |
| --- | --- | --- |
| Hosted full CI [43359800227](https://github.com/clintongormley/waitron/actions/runs/43359800227), 27 combined browser caches and 25 restores | cache 12 s, restore 9 s; post-cache 1 s on hits | browser cache 2 min from server records below |
| Server [43393490764](https://github.com/clintongormley/waitron/actions/runs/43393490764), job 131779198469, and [43400749839](https://github.com/clintongormley/waitron/actions/runs/43400749839), job 131807089476 | restore and combined cache each 46 s | 2 min, optional |
| Hosted [42676716419](https://github.com/clintongormley/waitron/actions/runs/42676716419), job 129360366601 | post-cache 5 s; log says cache saved with `playwright-Linux-1.65.0` after a miss | same 2 min, optional; server saves not measured |
| Full CI 43359800227, publication job 131681802754 | buildx 11 s (post 13 s), login 1 s, checking build 58 s, print-agent push 16 s, app push 15 s | setup/login 1 min; builds retain 10 min |
| Image nightly [43067644301](https://github.com/clintongormley/waitron/actions/runs/43067644301), smoke job 130686770204 | buildx 7 s (post 13 s), app 65 s, print-agent 14 s | setup 1 min; builds retain 15 min |
| Seven nightly CodeQL runs, 7–13 November, ending at [43346782629](https://github.com/clintongormley/waitron/actions/runs/43346782629) | init 22 s; JS/TS job 1792 s | init 1 min; job 60 min |

The retained logs include actual bundle downloads: run 42325293985's JS/TS initialization
finished downloading and extracting its CodeQL bundle in 1.3 seconds. The one-minute init
limit therefore includes a measured download, though no stalled-transfer cancellation was tried.

For the CodeQL job, use the job rule above: 1792 seconds doubled and rounded up to five
minutes gives 60. Only three of the seven runs satisfy the checkout-health screen used for
timing comparisons; their longest job is 1651 seconds. That comparison screen does not
exclude completed runs from a time ceiling (watcher, 13 November 10:18).

Keep the combined caches. Runner v2.338.2 source assigns the original action to its post
runner and reads both its timeout and error tolerance there; StepsRunner dequeues post steps
and applies those values. This supports the inference that the same limit covers the post-save
step. No hosted forced-timeout experiment has proved post-save cancellation.

| Source | Own words | What this establishes |
| --- | --- | --- |
| [ActionRunner.cs, v2.338.2](https://github.com/actions/runner/blob/v2.338.2/src/Runner.Worker/ActionRunner.cs#L64), also L41 and L131 | `Timeout => Action?.TimeoutInMinutes`; `ContinueOnError => Action?.ContinueOnError`; `actionRunner.Action = Action` | The post runner receives the same action and reads these properties from it. |
| [StepsRunner.cs, v2.338.2](https://github.com/actions/runner/blob/v2.338.2/src/Runner.Worker/StepsRunner.cs#L71), also L313 and L353 | `PostJobSteps.TryPop(out var postStep)`; `SetTimeout(timeout)`; `ApplyContinueOnError(step.ContinueOnError)` | Post steps pass through the timeout and failure-tolerance handling. |

Keep buildx for image smoke and publication. The publication workflow already rebuilds from
its local checking-build cache with an SBOM and provenance attestation; smoke uses the same
builder for its loaded images. No builder-removal experiment is claimed. This decision
replaces the old backlog question about an unused remote-cache exporter.

Guard: the remaining-network-transfers cases in `scripts/ci-workflow.test.mjs`, weaker than
the behavior: they read workflow text, enforce literal positive step limits within each job
(and the analysis job limit), two-minute optional browser caches at the declared browser path,
build limits equal to their jobs, immediate failure-only browser cleanup, and fatal Docker/CodeQL failures. They do not run the
actions, prove network cancellation, or reach the runner's earlier action-repository download.
That setup-download residual stays open.

### CodeQL scans `main` nightly, and nothing waits for it

`.github/workflows/codeql.yml` runs at 01:37 UTC on the default branch and on request (`gh workflow
run codeql.yml --ref main`), never on a push or a pull request (owner, 2026-10-11, A488). Until then
it was GitHub's default setup, a repository setting with no file, which scanned every push to `main`
and every pull request. It scans the same four languages: `javascript-typescript`; `python`, which
on 2026-10-11 covered three scripts (`apps/print-agent/src/rfcomm-send.py`,
`packages/reporting/reference/generate-dr303-layout.py` and `scripts/fake-bluez.py`); `c-cpp`, which
then covered one file (`apps/server/src/testing/raster-reference/cups-reference.c`); and `actions`,
the workflows themselves. Each uses `build-mode: none`, as the default setup did, and the default
query suite. It uploads under the categories the default setup's analyses carry
(`/language:<language>`, read with `gh api
"repos/:owner/:repo/code-scanning/analyses?ref=refs/heads/main"`).

The scan skips `**/*.test.ts` and `**/*.test.mjs`. On 22 December 2026 the JavaScript and
TypeScript job took [45m 02s with tests](https://github.com/clintongormley/waitron/actions/runs/51001592328)
and [8m 22s without those files](https://github.com/clintongormley/waitron/actions/runs/51001886060).
The second run extracted every other file from the first, including helpers under `test/` and
`testing/`. A finding in product code can disappear when its evidence runs through tests.
All four paths for [alert 104](https://github.com/clintongormley/waitron/security/code-scanning/104)
in `apps/server/src/recovery-source.ts` passed through tests in the first run. The second run
omitted that finding and 60 in tests without fixing any of them.

While the default setup is switched on, GitHub does not process its analyses and the analyze step
fails: `github/codeql-action` at tag `v4`, 2026-10-11, treats the processing error "CodeQL analyses
from advanced configurations cannot be processed when the default setup is enabled" as a
configuration error (`shouldConsiderConfigurationError`, `src/upload-lib.ts`), and the analyze step
waits for processing by default (`wait-for-processing`, `analyze/action.yml`). Read from the source,
not tried on this repository. `gh api repos/:owner/:repo/code-scanning/default-setup --jq .state`
must print `not-configured`; `gh api -X PATCH repos/:owner/:repo/code-scanning/default-setup -f
state=not-configured` switches it off.

It saves nothing to the Actions cache. `CODEQL_OVERLAY_DATABASE_MODE: none` stops the overlay-base
database, which only speeds up a pull-request scan, and `trap-caching: false` stops the TRAP cache,
which the action turns on by itself on a hosted runner when the overlay is off. Both read from
`github/codeql-action` at tag `v4`, 2026-10-11: `checkOverlayEnablement` and `isTrapCachingEnabled`
in `src/config-utils.ts`. Dependency caching is already off for a workflow file
(`getDependencyCachingEnabled`, `src/caching-utils.ts`). Guard: the "CodeQL's workflow" cases in
`scripts/ci-workflow.test.mjs`, weaker than their name — they read codeql.yml as text and do not
check what the action does with either switch.

### Neither image build uses the remote layer cache

Since A399, neither `image-smoke.yml`'s builds nor `publish`'s (ci.yml) import or export a
`type=gha` layer cache.

The import hit only layers before `COPY . .` in `deploy/Dockerfile`. In the image-nightly control
run `37722747608` it hit one layer of the app build, `npm install --global pnpm@9.15.0`, which took
1.8 s to build without it in run `37755993548`; every other layer of that build ran. In publish run
`37750748442` it hit that layer and `WORKDIR /src`, and `pnpm install` rebuilt even after the smoke
build of the same commit. "Build
the image" took a mean of 88 s and at most 127 s over 30 image-nightly runs with the import, and
110 s in run `37755993548` (commit `9ff673d12`) without the import but still exporting, of which
"preparing build cache for export" was 23.4 s. The export was about 17–23 s of every main build.
Without import or export, "Build the image" took 54 s and 55 s (image-nightly runs `37757851422`
and `37758191291`, commit `642537ead`, neither log naming `importing cache manifest` or
`preparing build cache for export`).

The one stall: measured 2026-10-08 on PR #1399, run `37743000577`, job `113198431831`, the cached
print-agent layer `sha256:6e14a6c2683e027cbf0f8e85962c02bf23fea4a97b588241ddac0b68fdc621b8`
reported `0B / 20.81MB` from 07:27:22 UTC until 08:13:06 UTC, then finished downloading
at 08:13:10 UTC. The same layer downloaded in 1.2 seconds in the earlier main-based
image-nightly run `37741541793`. The cause of the remote delay remains unverified.
Retrieve the logs with `gh api --allow-escape-sequences
repos/clintongormley/waitron/actions/jobs/113198431831/logs` and
`gh run view 37741541793 --log`.

### sharp and the server bundle

sharp, which shrinks uploaded photos (`packages/media/src/prepare.ts`), is a native addon that loads
libvips as a separate shared library, and esbuild does not refuse to bundle it. So every Node
bundle in the workspace is built by `scripts/bundle-node.mjs`, which passes `--external:sharp` to
every esbuild command it runs, and the box image carries sharp beside the bundle in
`/app/node_modules`. Measured 2026-09-23 with the repository's esbuild 0.28.2, when each package's
`build` script still spelled out its own esbuild commands:

- With `--external:sharp` removed from the `src/bin.ts` command, `pnpm --filter @waitron/server
  build` exited 0. The resulting `dist/server.js` held no `import("sharp")` and 24 lines naming
  `sharp-libvips`, and `node --check apps/server/dist/server.js` failed with `SyntaxError: Identifier
  'createRequire' has already been declared`: bundled sharp declares it a second time beside the
  `--banner:js` every command adds. The server would not start at all. `bundle-smoke`'s boot step
  would fail too, without naming why; its `grep -q 'import("sharp")'` step names it. With the flag
  back, the bundle held one `import("sharp")` and `node --check` passed.
- A stand-in entry calling `prepareImage` on a demo photo, bundled with the same flags and
  `--external:sharp`, loaded and then failed at the first shrink with `ERR_MODULE_NOT_FOUND: Cannot
  find package 'sharp'` when nothing was beside it. It shrank the photo once a flattened copy of
  `node_modules/.pnpm/sharp@0.35.4…/node_modules` was put beside it. The build stage of
  `deploy/Dockerfile` makes that copy (`/sharp-runtime`), and the runtime stage puts it at
  `/app/node_modules`.
- The provisioning bundle (`dist/bin.js` in `packages/provisioning`) reaches `@waitron/media` as well. Copied to a directory with no
  sharp anywhere above it, it printed its usage and exited 2, because `prepare.ts` imports sharp only
  when a photo is prepared.

**2026-10-07 update:** the shared banner imports `createRequire` as
`__waitronCreateRequire`, so an entry importing Node's `createRequire` can load alongside
the CommonJS shim. `pnpm exec vitest run scripts/bundle-node.test.mjs` first failed its new
load case with `Identifier 'createRequire' has already been declared`, then passed all 15
cases with the alias. The fixture also calls the shim; removing its declaration fails with
`Dynamic require of "node:path" is not supported`, while the package-licence control
passes. The 2026-09-23 duplicate-name failure above records the old banner. Sharp's separate
native runtime remains external.

In the image built from the Dockerfile on linux/arm64 (2026-09-23), run as uid 10001: sharp 0.35.4
loaded libvips 8.18.6 from `/app/node_modules`, and image-smoke's shrink script passed. With
`/app/node_modules` removed, `import("sharp")` failed `ERR_MODULE_NOT_FOUND`. `ldd` on the addon
resolved `libvips-cpp.so.8.18.6` to `@img/sharp-libvips-linux-arm64/lib/`, a separate file.
`/app/node_modules` was 23 MB, 2.7 MB of it `@types/node`, which pnpm links beside sharp for its
peer dependency and the copy follows. pnpm 9.15.0 had also installed the musl builds
(`@img+sharp-linuxmusl-arm64`, `@img+sharp-libvips-linuxmusl-arm64`) on that glibc machine; the build
stage deletes them. A linux/amd64 build of the same Dockerfile (`docker buildx build --platform
linux/amd64`, emulated on an arm64 Mac) carried `@img/sharp-linux-x64` and
`@img/sharp-libvips-linux-x64`, also 23 MB, and passed the same shrink script.

What the guards leave open. `scripts/deploy-image-env.test.ts` takes the flag from the shared
script's own argument builder, which it imports, so every command that script runs is covered. It
cannot see a bundle built some other way: it finds a direct `esbuild` call by reading each
workspace member's `package.json` scripts as TEXT, so a package script that runs a file of its own
which calls esbuild, or esbuild's JavaScript API, passes. `packages/ui-core`'s browser build is
built exactly that way (`packages/ui-core/scripts/build.mjs`) and reaches no sharp. The bundles
that can reach `@waitron/media` are named in the test rather than found: it pins that
`@waitron/server`'s and `@waitron/provisioning`'s `build` scripts name the shared script, so a NEW
member that reaches `@waitron/media` and bundles through something the first case cannot see — a
file of its own, another bundler, or esbuild reached by path — is not flagged. bundle-smoke's
`grep -q 'import("sharp")'` step reads the server bundle (`dist/server.js` in `apps/server`) only,
so the other bundles the server's `build` makes, and `waitron-provision` (`dist/bin.js` in
`packages/provisioning`), are not read by it.

### The stream loop and pause tests run in a job of their own, which downloads two binaries

`apps/server/src/stream-loop.e2e.test.ts` and `apps/server/src/stream-pause.e2e.test.ts` run in
`test-server-stream`, beside the `test-server` shards rather than inside one of them: each
shard's `test:shard` call passes `--exclude` for both files, which Vitest 4.1.11 adds to the
config's own `exclude` list rather than replacing it (`vitest list --filesOnly` in `apps/server`
listed 289 files without the two flags and 287 with them, and the config-excluded
`src/**/*.preprod.test.ts` file in neither, 2026-09-26). The S3 test server's own suite,
`apps/server/src/testing/s3-test-server.test.ts`, has cases that need versitygw too and is excluded
and run the same way (2026-09-30), and so are the Amazon S3 rehearsal's scenarios run against
versitygw, `apps/server/src/s3-rehearsal-scenarios.e2e.test.ts` (2026-10-14), and the
rehearsal's send gate and interrupt suites, `apps/server/src/aws-send-gate.e2e.test.ts` and
`apps/server/src/aws-rehearsal-interrupt.e2e.test.ts`, and the spare's store suite,
`apps/server/src/spare-store.test.ts`, the practice spare's takeover (versitygw alone),
`apps/server/src/spare-practice-mark.e2e.test.ts`, and the two-box joining test (which needs both
binaries), `apps/server/src/spare-join.e2e.test.ts`. So do the full-disk start tests,
`apps/server/src/start-full-disk.e2e.test.ts`, `apps/server/src/start-again-full-disk.e2e.test.ts`
and `apps/server/src/start-from-spare.e2e.test.ts`, the backup-room file,
`apps/server/src/backup-room.e2e.test.ts`, and the handover files,
`apps/server/src/handover-refetch-full-disk.e2e.test.ts` and
`apps/server/src/handover-placement-full-disk.e2e.test.ts`, the restore file,
`apps/server/src/restore-full-disk.e2e.test.ts`, and the Pay for items file,
`apps/server/src/pay-for-items-full-disk.e2e.test.ts`,
which need a small filesystem the job mounts rather than a binary: one tmpfs each, 48 MiB for
`start-from-spare.e2e.test.ts`, 64 MiB for `handover-placement-full-disk.e2e.test.ts` and 32 MiB for
the others. `WAITRON_FULL_DISK_ROOT` names their parent folder; its `start`, `start-again`,
`from-spare`, `backup-room`, `handover`, `placement`, `restore` and `pay-for-items` subfolders each hold one tmpfs
([testing-guide.md](testing-guide.md#the-full-disk-start-tests-run-on-a-small-filesystem)).
`test-server-stream` runs
the same `test:shard` script over those files alone and uploads its blob as `server-blob-stream`,
which `test-server-merge`'s `server-blob-*` download picks up with the shards' blobs, so the
coverage gate counts what those tests reach. It alone runs `node scripts/setup-litestream.mjs` and
`node scripts/setup-s3-test-server.mjs`, because the cases that run them fail rather than skip in CI
without them; the S3 test server's suite runs versitygw alone, and only in some of its cases, and
the S3 rehearsal scenarios and the rehearsal's send gate and interrupt suites run versitygw alone in
every case
([testing-guide.md](testing-guide.md), "The stream loop test skips locally without its two
binaries, and a skip reads as a pass"). That is about 13.5 MB of Litestream and 27.5 MB of versitygw
for linux/amd64 (the release APIs' `size` fields, read 2026-09-25), from GitHub's release downloads,
each checked against a pinned SHA-256. Run locally with `CI=true` on the owner's Mac (2026-09-26),
that job's command took 72 seconds: the loop test 13 and the pause test 70, the two files running
side by side (`apps/server/vitest.config.ts` sets `maxWorkers: 4`). Guard:
`scripts/ci-workflow.test.mjs`, which reads `ci.yml` as TEXT. Its test step sets `TMPDIR=/dev/shm`
([testing-guide.md](testing-guide.md), "In CI their temporary files are in memory"), and a step
before it sets loopback's MTU to 1500
([testing-guide.md](testing-guide.md#the-stream-tests-ci-job-gives-loopback-a-normal-networks-packet-size));
the 2026-09-26 timings in this section were taken before either setting existed.

Measured on CI, one run each side (2026-09-26). After: run 36231025265, PR #682 at `81b07b698`.
Before: run 36229776393, `main` at `1821da0e0`, the last run before the change to execute the
server jobs. Times are each job's start to finish as GitHub reports them.

- `test-server-stream` took 103 s: 3 s for the two downloads, 78 s for the test step (Vitest's
  own `Duration` 77.15 s; the loop test 13.2 s, the pause test 72.1 s). The pause test filled the
  side file with 283 sales, from 5,586,752 to 17,353,472 bytes, in 16.9 s. On the shard before
  the change the same fill took 745 sales and 78.1 s, and A37's run for `464d9eca7` 895 sales and
  82 s.
- The three `test-server` shards took 123, 124 and 170 s, against 106, 130 and 242 s before; the
  pause test had been in the third. From the shards' start to the end of `test-server-merge` the
  server's jobs took 198 s, against 278 s before.
- Their `Test Files` counts were 96, 96 and 95, and with the stream job's 2 that makes 289, the
  total `test-server-merge` reported. Before, the shards held 97, 96 and 96.
- `test-server-merge` reported 289 files and 4,449 tests passed, none skipped, with both stream
  files among them, and the same coverage totals as before: 98.69% statements, 96.71% branches,
  98.7% functions, 99.02% lines.

They are not cached. On 2026-09-25 `gh api repos/:owner/:repo/actions/cache/usage` reported
11,174,362,480 bytes across 1,066 entries, and the plan's grouping of the entries on 2026-09-23 put
about nine tenths of that day's total in Docker layers; a new entry would compete under least-recently-used eviction
with the pnpm store and Playwright entries the test jobs restored at the time (see "The GHA cache is
a shared per-repository budget, evicted least-recently-used" above). Both installers download through
`scripts/download-release.mjs`: a 5xx answer or a network error is retried, up to three attempts
with a growing wait between them, a 4xx answer fails at once, and in CI the step passes the job's
`GITHUB_TOKEN`, which the download sends as a bearer token. The last failure fails the job with a
message naming the URL and the number of attempts. `deploy/Dockerfile`'s `litestream` and `versitygw`
stages give their `curl` `--retry 2` and per-attempt time limits, guarded by `scripts/deploy-image-env.test.ts`,
which reads text. Since A399 (2026-10-08) no workflow exports Docker layers; the layers already
stored stay until GitHub evicts them (see "Neither image build uses the remote layer cache").

**A change to either installer alone selects `apps/server`**, because both are in
`ROOT_SCOPE_CONSUMERS` (`scripts/changed-scope.mjs`) against it. Checked
2026-09-26: `printf 'scripts/setup-litestream.mjs\n' | node scripts/changed-packages.mjs`, and the
same for `scripts/setup-s3-test-server.mjs`, each printed `code=true`, `scope=packages`,
`packages=@waitron/server`; and `pnpm --filter "...@waitron/server" ls --depth -1 --json | node
scripts/changed-scope.mjs`, the gate step as it then stood (since A1461 the step passes
`--filter "@waitron/server"`), printed `server=true` with
every other gate false. `test-server`'s and `test-server-stream`'s `if:` ask for `code` and
`server` both true. PR ranges select those server jobs without package coverage; ordinary main
pushes emit `server=false` and skip them. Their merge job runs only in full verification. Type
checks and bundle checks run when code is selected. Full scheduled/manual verification selects all packages and image smoke,
then publishes main images through the existing tag guard. The PR #682 runs above record the
older job layout, before A1427 scoped main landings and moved full coverage to the nightly run.
A change to `scripts/download-release.mjs` alone, which both installers import, selects no
package, because it is not in `ROOT_SCOPE_CONSUMERS`: `printf 'scripts/download-release.mjs\n' |
node scripts/changed-packages.mjs` printed `code=false`, `scope=root` on 2026-11-09. Its tests and
the installers' tests run in `root-guards`; the real download runs only in `test-server-stream`, on
a pull request that selects `@waitron/server` or on a full run.

**What the guard does not see.** `scripts/ci-workflow.test.mjs` is weaker than its name for the
`TMPDIR=/dev/shm` setting: it reads `ci.yml` as text, so a step an `if:` switches off, or a `run:`
that sets `TMPDIR` again, passes; and it never reads the step's test files, so one that makes its
scratch somewhere other than `tmpdir()` passes too.

## Two TypeScript compilers are installed, and that is deliberate

Since 2026-09-20 a package's `tsc` is **TypeScript 7** — the compiler rewritten in Go. Measured on
this workspace that day, `time pnpm typecheck` went from 2:05.51 to 28.7s. It is doing the same
work: a deliberate `const __probe: number = "not a number";` added to a package's `src/index.ts`
came back as `error TS2322`, and came back green when removed.

In TypeScript 7.1.2, the main export gives you the version. The synchronous and asynchronous
APIs have their own entry points, `typescript/sync` and `typescript/async`. Run these commands
from `apps/server` to check the main export. The second command lists the two entry points
and would also show any remaining `./unstable/*` exports.

```
$ node -e 'const ts = require("typescript"); console.log(Object.keys(ts), typeof ts.createProgram)'
[ 'version', 'versionMajorMinor' ] undefined
$ node -e 'console.log(Object.keys(require("typescript/package.json").exports).filter(k => /sync$|unstable/.test(k)))'
[ './sync', './async' ]
```

typescript-eslint 8.70.0 does not read either API from version 7 — it refuses the version outright,
before it loads its parser. `@typescript-eslint/parser/dist/index.js` reads `ts.versionMajorMinor` at
import time and throws when the major is 7 or above, so the refusal would happen even if version 7
had kept the whole old API. Its words, which are also what `pnpm lint` prints:

> typescript-eslint does not support TS 7.0.
> Please see https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6.0 to run typescript-eslint using the TS 6 API.
> See also https://github.com/typescript-eslint/typescript-eslint/issues/10940 for tracking typescript-eslint's support for TS >=7.1

So the ROOT `package.json` resolves the name `typescript` to `npm:@typescript/typescript6`, the
compatibility package Microsoft published for this. Their announcement, section *Running
Side-by-Side with TypeScript 6.0* (fetched with `curl -sL
https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/` on 2026-09-20 and read with
the HTML tags stripped, rather than through a summarising fetch — see the repository's rule about
quotes that turn out to be paraphrases):

> This package provides an executable named `tsc6`, so that if needed, you can install TypeScript
> 7.0 (which ships its own `tsc` binary) side-by-side without naming conflicts. The new package also
> re-exports the TypeScript 6.0 API, so that you can use `tsc` for TypeScript 7, while other tooling
> can continue to rely on 6.0.

The root is the only place that needs it, though not because ESLint only runs there — 47 manifests
declare `"lint": "eslint ."`. It is because `eslint` and `typescript-eslint` are declared in the ROOT
`package.json` and nowhere else, so whichever directory eslint is launched from, it is the root's
install reading the root's config and resolving `typescript` from the root. Two consequences a reader
will meet:

- **There is no `tsc` at the repository root.** `pnpm exec tsc` there answers `Command "tsc" not
  found`; the root's binary is `tsc6`. On 2026-12-26, `pnpm exec tsc6 --version` at the root reported
  6.0.3 and `pnpm -r exec tsc --version` reported 7.1.2 for every package. Both are
  declared as caret ranges, so re-measure rather than
  trusting those numbers. One reading trap: the root's `node_modules/typescript/package.json` says
  `6.0.2`. That is the alias shim's own version; it re-exports `@typescript/old`, which is
  `typescript@6.0.3`, and 6.0.3 is the compiler you actually get.
- **Raising the root entry to version 7 breaks `pnpm lint`,** with the message above and no lint
  results at all. Leave it on the alias until typescript-eslint's issue 10940 ships version 7
  support — the message names 7.1 as its target — then, after porting every root script that
  imports `typescript` (`git grep -l 'from "typescript"' -- scripts`) to version 7's API or keeping
  the alias for them, collapse both back to one plain range
  (`docs/backlog.md` → Dependency upgrades).

The root DOES therefore have a working TypeScript compiler API, at version 6, importable from the
root Vitest project. The root scripts that import it (`git grep -l 'from "typescript"' -- scripts`)
use that version 6 API. Two places had named its absence as the reason a guard
reads text instead of parsing — the header of `scripts/dashboard-browser-purity.test.ts`, and the
backlog note on `scripts/column-vocabulary.test.ts` — and both were corrected in the same change.

Beyond those scripts, lint and typechecking, nothing in the repository depends on which
compiler is installed, because **`tsc` is never asked to emit here**: every use of it is `tsc --noEmit` inside a
`typecheck` script, the bundles are esbuild's, and Vitest strips types without typechecking — a
claim the tree also makes in `packages/payments-stripe/src/wiring.test.ts`'s barrel test, and one
you can check directly by running a package's suite with no `tsc` involved. That is what bounds a
TypeScript bump's blast radius to `pnpm typecheck`, `pnpm lint`, every root script that imports
`typescript` (`git grep -l 'from "typescript"' -- scripts`) and the suites that run those scripts.

One thing version 7 catches that 5.9.3 did not: a file imported by a relative path that climbs out
of its own package is `error TS6059` ("not under `rootDir`"). Exactly one **typechecked** file in
the tree did that — `apps/server/src/print-agent-e2e.test.ts`. Grepping will turn up three more
(`apps/dashboard/vite.config.ts`, `apps/setup/vite.config.ts` and `apps/till/vite.config.ts` each
import `../../scripts/dev-server-proxy.js`); those are silent only because all three tsconfigs set
`"include": ["src"]`, so the compiler never opens them — not because the rule spares them. The
compiler is the guard for this; no text-scanning guard was added.

The repair, so nobody tidies it away: the climb-out became a workspace subpath import, which is why
`apps/print-agent/package.json` carries a one-entry `exports` map naming `./tcp-probe.js` and
`apps/server` lists `@waitron/print-agent-app` among its test-only dependencies. Delete either and
the relative path is the only way back, along with `TS6059`.

## pnpm filter traps

### The pnpm changed-since filter silently matches nothing in a `git worktree`

Measured on pnpm 9.15.0, and all feature work here happens in one. Verify anything touching the
filter in a clone or on a real PR.

### `pnpm --filter ""` is a hard error

An unquoted `$PACKAGES` expansion still GLOBS even with `eval` gone (`pack*` →
`package.json packages`, measured in bash 3.2, busybox ash and bash 5.3). Both gates build filters
as positional parameters under `set -f … set +f`. What keeps that loop safe is that every member is
named `@waitron/<lowercase-and-hyphens>` — a property of today's manifests, not a rule (`npm pack`
accepts `pack*`).

### A scoped `pnpm` run that selects nothing REPORTS SUCCESS

`No projects matched` and `None of the selected packages has a "test:coverage" script` both exit 0.
CI checks the selection with `scripts/changed-packages.mjs runnable test:coverage`; the hook uses
`runnable typecheck`. The helper refuses an empty run unless every member is in
`PACKAGES_WITHOUT_TESTS` (`scripts/changed-scope.mjs`). Every current workspace member has a
`typecheck` script. A green selection guard alone does not mean a check ran.

### The workspace root is outside `pnpm -r`

Root config (`vitest.config.ts`, `scripts/`) is linted but never typechecked, and
`eslint.config.js` is not type-aware. Proven by mutation: an exported `const x: number = "no"` in
root config passes lint, typecheck and vitest.

### A name-filtered test run does not load the package's guard suites

Not the schema-ownership or error-code-reachability guard suites, nor any e2e suite pinning a
shared wire body with `toEqual`. SP-2b's `/hello` change passed `test sync-api` (11 tests) and
broke two boot suites for two tasks. A focused pass proves only the selected cases; CI supplies
package-wide coverage. Run additional consumer tests locally when useful for investigating shared behavior.

### Adding a workspace package breaks the root guards until it is wired in

Three guards in the root Vitest project read workspace members BY NAME. The `root-guards` job
is enabled on workflows that have not been cancelled, except a `server_probe` dispatch. A new member that is not wired in fails CI, on a branch that may have nothing else wrong with it.

Measured twice, in both directions, on 2026-09-16 — adding `@waitron/bench-sqlite-failover`, then
taking the wiring away again. Unwired, exactly three files in the root project go red, and they are
the three named below; wired, the root project is green. The three:

- `scripts/changed-scope.test.mjs` — a member declaring no `test:coverage` script and not named in
  `PACKAGES_WITHOUT_TESTS` is a mistake, and this fails on it.
- `scripts/ci-workflow.test.mjs` — the shards must select every member exactly once; an unlisted
  member lands in both light bins.
- `scripts/coverage-thresholds.test.ts` — this one does not fail, it CRASHES, with `ENOENT` opening a
  `vitest.config.ts` the new package does not have. A crash rather than an assertion is worth knowing,
  because the message names a missing file and reads like a broken checkout rather than a missing
  registration.

What to wire, for an ordinary package with tests: a `vitest.config.ts` whose thresholds are
`98/98/98/95` (pinned by `scripts/coverage-thresholds.test.ts`), the shard lists
in `scripts/changed-scope.mjs` and `.github/workflows/ci.yml`. A package that declares no
`test:coverage` script at all — today only the two `bench/` members — additionally goes in
`PACKAGES_WITHOUT_TESTS`. A package that runs browser tests also declares `vite` in its
devDependencies at `packages/ui`'s range (guard: the "browser-mode packages' vite" case in
`scripts/ci-workflow.test.mjs`, weaker than its name: it finds browser packages by their
`@vitest/browser-playwright` devDependency and compares the declared range, not the lockfile's
resolved copy).

### A hardcoded cross-package list goes stale when a manifest or scope changes, and scoped CI hides it

Adding a member to `migrations.manifest.json`, `GENERIC_PACKAGES` or `OWN_SHARD_PACKAGES` left
tests in two OTHER packages red until an unrelated task ran them. Grep for tests that pin the list,
run those guards, and verify CI selects every affected consumer. Use a broader local run when
needed to investigate a failure.

A679's first push, 2026-10-19, found another form of this drift. Retiring the fiscal
custodian build removed its manifest's relative reference to `scripts/bundle-node.mjs`.
Two fiscal test helpers still executed that root script, using `../../scripts` from the
package working directory. `root-scope-consumers.test.mjs` resolves literal references from
the containing source file, so it saw neither helper as a root-script consumer and refused
the existing fiscal entry. The full hook reported 7,441 passes and that one failure.

Those helpers now use `fileURLToPath(new URL("../../../scripts/bundle-node.mjs", import.meta.url))`.
A direct path comparison resolves the same executable before and after; the unchanged consumer
guard passes all 22 cases and both real bundled-helper suites pass all 10. No list entry or
assertion was removed. This fixes those literal sites, not the scanner's documented inability
to trace computed paths or transitive root-script imports.

### After a rebase onto a freshly fetched main, the hook checks only the branch's own changes

The hook's sign-off range runs from the remote's old tip to the new tip, but the files it formats,
lints, reads for English and typechecks are worked out differently:

- When the hook has just fetched `origin/main` and the pushed tip now contains main commits the old
  tip did not (a rebase, or a merge of main into the branch), the files are those changed from the
  branch's fork point (its merge base with that fresh `origin/main`) to the new tip. Files only main
  changed, the lockfile among them, are left to the checks main already ran, so a rebase over a
  lockfile change does not turn the push into whole-workspace checks. Added to them are the files
  the old tip changed since its own fork point that this push changes again, so the package of a
  file the branch had already pushed and now moves or drops is still typechecked.
- Otherwise, as in a push on top of the branch's own earlier push, the files are those changed from
  the old tip to the new tip, plus those changed since the branch left `origin/main`. The old-tip
  diff also keeps a file the branch added in an earlier push and has now moved away.
- If the fetch failed, the checkout's own `origin/main` is not trusted to narrow the files, since it
  may hold commits the remote never had; the hook uses the old-tip diff plus the branch's changes
  since that `origin/main` (the old-tip diff alone would miss a change already pushed, which sits on both sides of the rebase and cancels out), and a rebase over a lockfile change still runs whole-workspace checks.

Restacking a dashboard-only branch once printed `all checks passed (@waitron/till + dependents)`;
whether the cancelling-out above was the cause was not checked. The PR's own CI scopes off the PR
diff. Worktrees share `origin/main` and other sessions fetch it too, so after a successful fetch the
hook reads it once and uses that commit throughout; moving the
ref after that read leaves the files checked unchanged. `scripts/pre-push.test.mjs` holds the
rebase, merge, failed-fetch, moved-file, dropped-change and moved-ref cases.

## Concurrency and machine-resource rules

### Browser-mode packages run vitest in real headless Chromium

Browser-mode gates may run concurrently, within one session or across several: a browser run may
start beside another session's browser run when `memory_pressure` reports free memory well above
15% (owner decision 2026-09-24). What is not allowed is adding one beside a backgrounded
whole-workspace `pnpm -r test:coverage` — check what else is testing on the machine first.

The receipt is two 65 GB RAM spikes and a force-quit on 2026-08-30. In one, an implementer subagent
ran the till's browser gate while the controlling session ran verification gates and other subagents
were active; in the other, a backgrounded whole-workspace `pnpm -r test:coverage` ran beside review
and implementer subagents, with six Claude Code sessions open at once. The owner read both incidents
as several sessions testing at once, so one session's own package gates may still run in parallel
(owner decision 2026-09-06, retiring "one gate at a time"), and on 2026-09-24 the owner retired the
ban on starting beside another session's browser run too, keeping the measured-headroom check.

Concurrency is decided by measured headroom, never by a count: before a heavy run check free
memory (`memory_pressure | grep free`) and the heaviest processes
(`ps -axo rss,command | sort -nr | head`), then scale `--workspace-concurrency` to what is free.
Receipt: 77% of 64 GB free on 2026-09-06 with two review sessions, four vitest workers and two
Chromiums running.

### Chromium's launch depends on the Codex seat's PERMISSIONS, not on Codex

Sandboxed, it cannot start
(`bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer: Permission denied (1100)`,
measured 2026-09-06); with approved host execution, a direct Codex driver can run browser tests.
Receipt: on 2026-09-12, `pnpm --filter @waitron/dashboard test src/screens/payments-screen.test.ts`
passed in Chromium. Check host execution before deferring browser testing to another agent.

## Migration-upgrade test coverage

(2026-11-07, A1422) Since A760 the walk starts at the squash epoch
(`scripts/migration-baseline-epoch.json`) and then runs each later migration at its own date. The
old migrations named in the dated measurements below were deleted with the frozen history; read
one with `git show f519799de0:scripts/fixtures/a760-history/<set>/<file>`.

### A migration can fail on a database that already carries earlier migrations and what boot installed after them

Drizzle applies a set's pending migrations in one transaction, so a statement that is legal on a
fresh database — where the same batch creates everything it then names — can be refused on one that
already carries earlier migrations and whatever boot installed after them.

**2026-09-26.** The box took an image whose core `0013` drops `devices.has_cash_drawer` and failed
three starts with `error in trigger waitron_change_devices_update after drop column: no such column:
new.has_cash_drawer`. The change feed's update trigger names every column the table had when boot
installed it, and SQLite refuses to drop a column a trigger names. Every suite migrated a fresh
database before installing the feed, so none met it. The failed migration rolled back whole (the
box still had `has_cash_drawer` and lacked `print_agents.setup_port`, which the same migration
adds); deleting the feed's triggers and retrying started the box, and boot recreated all 285.
`applyMigrations` now removes the feed before migrating (`removeChangeFeed`,
`packages/db/src/change-feed.ts`).

`scripts/migration-upgrade.test.ts` walks one database from the squash epoch through every later
shipped migration in date order, installing the change feed between steps as boot does. Measured 2026-09-26: with
`removeChangeFeed(store.venue)` deleted from `packages/migrations/src/apply.ts`,
`pnpm exec vitest run scripts/migration-upgrade.test.ts` failed dropping
`working_order_lines.variant_id` (core `0006_drop_line_variant_id`) with
`no such column: new.variant_id`. Inferred from that, not run against a real box: a box that booted
before that migration would have failed the same way. Before A760 the guard also met the shape
[conventions-data.md](conventions-data.md#a-migration-set-depends-on-another-through-a-foreign-key-a-trigger-on-its-table-or-a-trigger-body-naming-its-table)
already records: core `0003_variant_inherited_nullable` rebuilt `products` while a trigger from
media's `0001_image_references` read it in its body, and SQLite refuses the rename that ends the
rebuild (`error in trigger products_media_image_fk_parent_delete: no such table: main.products`).
A later rebuild of a table an earlier trigger's BODY reads fails the walk: on 2026-11-07 (A1422) a
synthetic set whose epoch migration added a trigger reading table `p`, followed by a drizzle-shaped
rebuild of `p`, failed the walk with `migrations.apply_failed`, caused by the rename's
`error in trigger watch_reads_p: no such table: main.p`; the same set without the trigger passed.
Both sets ran as a temporary case in `scripts/migration-upgrade.test.ts`, removed afterwards. Until
A164 (2026-10-01) the walk seeded no rows, so a migration that failed only on data passed it; the
next section says what it carries now.

After `applyMigrations` removes the change feed, `installChangeFeed` in `apps/server/src/boot.ts`
reinstalls it. Cost, besides the box that failed three starts on 2026-09-26: an earlier bricked box
that was wiped.

### The upgrade test carries rows through every step

Since A164 (2026-10-01) `scripts/migration-upgrade.test.ts` tops every table up to two rows after
each step, reading that step's own schema: `pragma_table_info`, `pragma_foreign_key_list`, the
unique indexes, and the `CHECK (…)` bodies parsed out of the `CREATE TABLE` text. It writes them
on its own `node:sqlite` connection after the store has closed, with `foreign_keys` and
`recursive_triggers` on, so the file's foreign keys, CHECKs and triggers all apply. A column's
values come from its default, the literals a CHECK compares it with, a short generic list per
declared type, and `CANDIDATES` for the few columns a CHECK or trigger needs a particular shape
for; a search with conflict-directed backjumping picks a combination every CHECK and foreign key
accepts. A nullable column outside every unique index is null wherever its constraints allow, so a
rebuild that makes it required meets a null. The second row repeats the first wherever its constraints allow and differs in the
primary key and in every unique index over plain columns. Before the next step the row counts are recorded,
and a table that still exists afterwards holding fewer rows fails the step. A singleton
(`CHECK (id = 1)`) and the tables `ONE_ROW` names hold one row; at the end, every table but
drizzle's `__drizzle_migrations_*` bookkeeping must hold at least one.

What it was shown to catch, measured 2026-10-01 (Node v26.7.0, its SQLite 3.53.4) by planting a
migration at the end of the menu set and running
`pnpm exec vitest run scripts/migration-upgrade.test.ts`: each plant passed the guard as it stood
before A164 and failed it after.

- `ALTER TABLE labels ADD planted integer NOT NULL` — `Cannot add a NOT NULL column with default
  value NULL`. The same statement on an EMPTY table was accepted (measured in a bare `node:sqlite`
  script), which is why the old guard passed it.
- A drizzle-shaped rebuild of `labels` (create, copy, drop, rename), whose child `product_labels`
  cascades — `Step menu/0099_plant lost rows the step before wrote: product_labels: 2 rows
  before, 0 after`. With the row-count comparison deleted (and `RESETS`' `core/0012` entry, which
  depends on it, removed) the same plant passed: the comparison is what catches it.
- `CREATE UNIQUE INDEX planted_uq ON labels (created_at)` — `UNIQUE constraint failed:
  labels.created_at`.

**On 2026-10-01, seven shipped steps could not carry these rows**, found by running the walk with each failure
logged and the database rebuilt empty at that step: menu `0003_menu_price_nullable` and
`0008_menu_details` (the `menu_items` rebuild's `DROP TABLE` refused with `FOREIGN KEY constraint
failed`), core `0044_drop_table_bill_pointer` (the same for `dining_tables`), core
`0008_node_keyed_rows`, identity `0003_session_token_hash_required` and core `0026_line_vat_class`
(a rebuild making a column required, refused with `NOT NULL constraint failed` on a copied row
whose value is null), and core `0012_printer_calibration`, which rebuilds `drawer_opens` without
copying its rows (`drawer_opens: 2 rows before, 0 after`). These were the first steps `RESETS`
listed; C107 then added core `0055_drop_printer_character_set` (the `printers` rebuild, refused
with `FOREIGN KEY constraint failed` the way `0044` is), and `RESETS` in
`scripts/migration-upgrade.test.ts` held the whole list until A760 (November 2026) left it empty. At
each step it lists, the guard
checks the failure is still the listed one, then migrates an empty database to that point and
carries on. A reset that expects a
row loss must lose exactly the listed tables, so a second table losing rows at the same step fails
the guard; at a step refused by a constraint, nothing else the step does to the rows is seen.
Removing the row-count comparison made the `core/0012` entry fail with
`is listed in RESETS … but it carried the rows`, so a listed step that stops failing is reported.
The null-column refusals are about these synthetic rows; whether a real box held such a null was not
checked.

A new schema the filler cannot satisfy fails with `could not write row N of <table>` (or `could
not write <table>`, when a foreign key names a table the step lacks). First check that the new
schema accepts any row at all; if it does, the fix is usually a `CANDIDATES` entry for the column
or a `ONE_ROW` entry with its reason; a table whose trigger needs rows of several shapes the fill
never makes, as `sale_reissues` needs an original, its credit and a full invoice, gets a `SEEDED`
entry that writes them by hand. It is never a `RESETS` entry, which is for a step that refuses
or loses rows it was given. An entry the walk never reaches fails the guard too; a `CANDIDATES`,
`ONE_ROW` or `SEEDED` entry the walk reaches but no longer needs passes.

Runtime, three runs each on the same machine (`CI` unset, agent variables unset), Vitest's `tests`
figure: 8.05, 8.09 and 8.07 seconds before; 9.93, 9.96 and 9.95 after.

**What the guard does not see.** `scripts/migration-upgrade.test.ts` is weaker than its name. The
rows it carries through each step are synthetic, read from each step's schema rather than written by
the product, so a migration that fails only on values the product writes and they lack passes. It
installs today's change-feed list, and today's append-only list less the tables the previous step
lacked, at every step. Rows are counted, not compared, so a step that rewrites a value passes. And
after the final step it also checks the `products_*` triggers it lists, but a rebuild that drops any
other trigger passes it (SQLite drops one silently: [conventions-data.md](conventions-data.md)).

### An idle timer checks the elapsed gap before reporting a stall

On 2026-10-22, A999's [CI run 39715628369](https://github.com/clintongormley/waitron/actions/runs/39715628369),
root job `119616918051`, reported a gap of `999` ms against the existing `>= 1000` assertion in
`scripts/step-watch.test.mjs`. A1001's injected callbacks at `0` and `999` ms both failed against
that source: neither scheduled another callback. With the elapsed-gap check in `reportStallAfter`,
those cases schedule the remaining `1000` and `1` ms, then reject at exactly `1000` ms with the
held phase in the report. The existing real-timer lower-bound assertion is unchanged.

Run `pnpm exec vitest run scripts/step-watch.test.mjs scripts/migration-upgrade-budget.test.mjs`.
The controlled callbacks reproduce the early-callback path; they do not measure how often a real
timer takes it.

### The upgrade test names the phase it stalled in

`scripts/migration-upgrade.test.ts` times each migration step in five phases — migrate, open,
change feed, close, rows — through `scripts/step-watch.mjs` (`watch.phase`), and runs the whole walk under
`reportStallAfter`, which holds it to two limits. The first is the work budget, in the walk's own
processor time ([below](#the-upgrade-budget-counts-the-walks-own-processor-time)). The second is
the no-progress limit, `NO_PROGRESS_LIMIT_MS`: when no phase starts or finishes for that long in
wall time, the test fails with the phase still running, the process's active resources
(`process.getActiveResourcesInfo()`) and every finished phase's duration. The limit does not stop
the stalled work; it only names it. The active resources are resource TYPES, not a cause, and
the report's own timer is among them. The gap is also checked at every phase event and when the
walk ends, so a synchronous hold longer than the limit that then lets go fails too, with
`No phase started or finished for N ms, past the M ms no-progress limit, until phase X started`
(or `finished`, or `before the body finished` when the walk ends) and the summary.

The two measurements below were taken when the limit was a whole-walk deadline. The report's
content is the same; its first line now reads `Still running after N ms with no phase started or
finished for G ms, past the M ms no-progress limit.`, and the worker's says `its M ms no-progress
timer` where these say `deadline timer`.
Measured 2026-09-28 (Vitest 4.1.11, Node v26.7.0) with the deadline set to one second, `CI=true`
and the agent variables unset, the test failed:

```text
Error: Still running after 1006 ms, past the 1000 ms deadline. Stalled in phase core/0009_node_sealed_state: migrate after 0 ms. Active resources: FSReqPromise, PipeWrap, PipeWrap, PipeWrap, PipeWrap, Timeout.
Phases finished before it:
```

followed by the list.

**A synchronous hold.** The database engine is synchronous, so a stall inside one call also holds
the test thread's timers, and the limit cannot fire until the call returns. A second thread (a
worker) therefore watches too: if the test's thread has not answered `graceMs` (one second) after
the limit fell due, counted from the last phase event the worker has read, the worker writes its own report straight to standard error with `fs.writeSync`,
because a worker's `process.stderr` is relayed through the held thread: measured 2026-09-28 in a
standalone Node v26.7.0 script with the main thread held for one second, a worker's
`process.stderr.write` at 200 ms printed after the main thread was released and
`fs.writeSync(2, …)` printed before it, and the sibling watchdog in
`packages/store/src/venue-liveness.ts` records the same for `console.error`. Measured 2026-09-28 with a
temporary six-second `Atomics.wait` in the `core/0007_node_roles: change feed` phase and a temporary
3000 ms deadline, the worker printed
`The test's thread has not run its 3000 ms deadline timer 1000 ms after it fell due: something synchronous is holding it. Stalled in phase core/0007_node_roles: change feed after 3361 ms.`
followed by the finished phases. Its limits: the worker's report has no `Active resources:` line,
because the worker does not collect one; and once the hold ends, the test's own error names
wherever that thread got to next, with the held phase in its finished list at its long duration — in
the same run,
`Still running after 6776 ms, past the 3000 ms deadline. Stalled in phase core/0008_node_keyed_rows: migrate after 0 ms.`
with `core/0007_node_roles: change feed: 6130 ms` in the list. Whether SQLite's own lock-wait sleep
holds the thread the same way was not measured.

A worker that starts after its report fell due could have its timer fire before it had read the
phase messages already waiting for it, and report `Stalled between phases` with no finished phases:
measured 2026-10-13 in a standalone Node v26.7.0 script with `reportStallAfter`'s `helper` option
pointing at a module that busy-waits 400 ms while loading, one run in 23 did (A544). It now reads
those messages before it writes (`receiveMessageOnPort`). The case "reads the phases the test's
thread already sent when its timer fires before they are delivered" (`scripts/step-watch.test.mjs`)
fires the timer before delivery, and failed without that read.

The helper's own suite leaves room for a paused thread (A770). On 2026-10-16 lane F's pre-push root
run, rebased on A751's merge `39d07827e`, failed "reports the phase a synchronous call holds the
thread in, from another thread, counting from the last phase event" with
`.toMatch() expects to receive a string, but got undefined`: the held call never ran, so the check
read nothing. A751 had made the case wait 60 ms in each of four phases against a 100 ms no-progress
limit, so a delay of 40 ms or more in any one wait fails the body before it reaches the held call;
what delayed lane F's run was not observed. Not reproduced without help, on macOS, Node v26.11.1 and
Vitest 4.1.11: 90 runs of the case beside 28 and then 54 spinning `yes` processes all passed (30,
then 60; the one-minute load average read 12 and 20 around the first batch, 21 as the second began
and 103 two and a half minutes after it ended), and so did 10 runs inside one root coverage run.
Reproduced by pausing the test's thread once, for 200 ms with `Atomics.wait`, 30 ms into the body:
that error, and A751's two sibling cases ("passes a body whose phases keep moving", "fails naming
the phase that stopped") failed too. The three cases now use a 1,000 ms limit and passed with the
same pause. "writes no report when the body waits without holding the thread" passed that pause in
the first run, then failed 8 of 12 runs of it alone in review, on the test thread's own 300 ms
limit; it now waits 600 ms against a 1,000 ms limit and passed 12 of 12, and a watchdog changed to
report at once, or at half the limit, failed it 5 of 5. Receipts are in lane B's campaign folder,
`a770-probe/`.

A healthy run prints the number of timed phases, their summed time, the five slowest, the step
count, the walk's processor and wall time, and both limits. Measured
2026-09-28 with `CI=true`: `224 phases, 4976 ms in all; the slowest:`, then five lines, the first
`payments/0001_payment_resolutions: migrate: 84 ms`. The total covers the timed phases only; copying
the migration folders, rewriting their journals, and the per-source `pragma_table_info` reads and
the `sqlite_master` read between phases (`scripts/migration-upgrade.test.ts`) are not timed, and a
stall in one of those reads is reported as `Stalled between phases`. That summary is a passing test's
`console.log`, which Vitest hides under an AI agent: see
[testing-guide.md](testing-guide.md#vitest-hides-a-passing-tests-console-output-under-an-ai-agent).
The worker's report is written to standard error directly and was visible with `CLAUDECODE=1` and
with `AI_AGENT=1` set. Read from the installed Vitest 4.1.11 source, not run: Vitest 4 starts the
root project's test process with `stdio: "pipe"` and passes its standard error through past the
reporter.

### The upgrade deadline grows with the walk

Since A751 (2026-10-16) this budget is spent in the walk's own processor time, not wall time: see
"The upgrade budget counts the walk's own processor time" below. The measurements in this section
are wall time.

The fixed 110-second deadline failed near the end of a growing walk. On 2026-10-11, main run
38137016367 (`e5447f902`, Node v26.7.0, Vitest 4.1.11, root coverage) printed
`Still running after 110242 ms, past the 110000 ms deadline`, entering
`core/0139_floor_retire_recreate_table_triggers: migrate after 0 ms`. The 1,291 finished phases
summed to 107,403 ms: migrate 50,245; rows 29,266; change feed 22,349; close 2,873; open 2,670.
No finished phase exceeded 1,372 ms. This report places the deadline at the final step; it does
not establish a stall inside that step.

Read back with `gh run view <run> --job <root-guards-job> --log`:

| Passing main run | Test duration | Timed phases | Room under the old deadline |
| --- | ---: | ---: | ---: |
| 38134978065 | 79,738 ms | 77,681 ms | 30,262 ms |
| 38134868867 | 91,492 ms | 89,200 ms | 18,508 ms |
| 38135363758 | 102,551 ms | 100,067 ms | 7,449 ms |
| 38130831236 (first with core 0137–0139) | 105,339 ms | 102,702 ms | 4,661 ms |

Those passing logs retain only the five slowest phases, so they cannot supply a complete
per-step comparison. Core 0138's successful migrate phase took 950, 966 and 988 ms in the latter
three logs. In the failure, core 0137's five phases totalled 265 ms; core 0138's refused attempt
and successful retry totalled 1,540 ms. The three added cuts and reset added 16 reported phases
(1,280 before #1528, 1,296 after). The earlier main run 38127537621 took 76,189 ms; these runs
were on different runners, so their total difference does not measure the migration's cost.

The budget (a wall-time deadline until A751, processor time since) allows 30 seconds plus 500 ms
per distinct post-floor migration date, with one more step for the baseline. Until A751 the test timeout left another ten seconds for the report. For
249 steps that is a 154,500 ms budget, 44,258 ms beyond the captured failing workload and
49,161 ms beyond the slowest passing run above. The fixed allowance covers setup and resets;
the per-step allowance is slightly above the failed walk's average of about 443 ms per step.
This is a workload budget, not a claim that every individual phase fits 500 ms. Two additional
dates, such as the in-flight core 0140 and venue-service 0049, add 1,000 ms; their runtime has
not been measured here. A new reset may require measuring this allowance again.

`scripts/migration-upgrade-budget.test.mjs` sends the captured workload through the real
`reportStallAfter` as processor time, over the heaviest loaded wall time measured: the budget
accepts it, and a walk whose work reaches the budget fails. During A489's failing-test experiment, substituting the old 110,000 ms budget rejected
the captured workload and the doubled walk. All migration,
row-preservation, reset and trigger assertions in the upgrade test stay in force.

### Reducing repeated upgrade-test setup work (A736)

A walk pays setup costs at every migration date, including dates that add no table or row. The
filler now reads a table's constraints only when it has fewer than two rows, or appears in
`ONE_ROW`. It still counts every table before and after filling and compares every carried count
before selecting the tables to fill. A partial child reads its fully populated parent's keys from
the database. Constraint information is read anew whenever a table needs a row; there is no schema
cache across migrations.

Feed installation in this guard runs inside one `withWriteLock` transaction. The next migration
still meets all the installed triggers; the guard does not exercise interruption partway through
feed installation. Product boot and migration code are unchanged. The budget, still 30 seconds plus 500 ms per step,
is now spent in processor time (below).

16 November 2026: CHANGE-FEED-ONE-TX moved `removeChangeFeed`'s drops and boot's `installChangeFeed`
each into one `withWriteLock` transaction.

Measured 2026-10-16 on macOS, Node v26.11.1 and Vitest 4.1.11, from main
`3e713d3a780b8f65447ab203bc9a2f08f336f884`:

- `pnpm exec vitest run scripts/migration-upgrade.test.ts --execArgv=--cpu-prof
  --execArgv=--cpu-prof-dir=<receipt-directory>`: the unchanged test took 57,430 ms. Inclusive CPU
  profile samples attributed 16,714 ms to `installChangeFeed`, 13,323 ms to `removeChangeFeed`, and
  8,498 ms to `carryRows`, including 2,655 ms to `shapeOf`. These samples include native calls;
  they do not separate CPU work from waiting inside SQLite.
- The same profiled command after skipping unnecessary schema reads took 60,630 ms. `shapeOf`
  samples fell to 611 ms and `carryRows` to 6,099 ms, while feed installation/removal samples rose
  to 19,343/14,919 ms. This sample does not show a whole-walk improvement from that change alone.
- A temporary `useVenueDb` probe on the full current schema installed all 186 sources with and
  without `withWriteLock`, in alternating order twice. Installation took 75.28/72.24 ms without
  the transaction and 41.18/39.40 ms with it. Removal took 55.62/53.31 ms without and 22.63/25.23 ms
  with it; removal remains unchanged in this branch. Each installation was checked for a count of 558
  feed triggers, and each removal for an empty feed-trigger list.
- With both test changes, `pnpm exec vitest run scripts/migration-upgrade.test.ts --silent=false
  --disableConsoleIntercept` took 45,610 ms. A temporary full phase report recorded the same
  284 steps, 1,472 phases and 208 populated tables: migrate 28,777 ms, open 915 ms, feed installation
  7,422 ms, close 1,026 ms and rows 6,574 ms. The deadline was 172,000 ms.
- Before the changes, `pnpm exec vitest run --coverage --silent=false --disableConsoleIntercept`
  passed all 6,703 root cases in 68.51 seconds; the upgrade walk's timed phases summed to
  63,429 ms. This run did not reproduce the historical deadline failures.

The regression case in `scripts/migration-upgrade.test.ts` initially failed with two schema reads
where one was required. It now also checks the preserved parent rows and the child's second valid
row. A separate case removes one of three rows and requires a row-loss refusal even though two
rows remain. A third checks `ONE_ROW` reachability when two rows are already present, restoring its
tracking state afterwards. Existing migration, reset, trigger and row-preservation assertions are
unchanged.

The independent run-it review's ordinary candidate run passed in 65,550 ms; its isolated
`ONE_ROW`-omission run passed in 60,540 ms before the dedicated case was added. These additional
samples retain the runtime-variation caveat. Its feed-definition probe compared stored trigger
names and SQL after transactional and ordinary installation at every step: all 286 installations
matched. There are 284 distinct step dates; `core/0012_printer_calibration` and
`venue-service/0038_clammy_klaw` each reach feed installation again after their row-loss reset.
Deleting the schema filter, row-loss refusal or pre-migration feed cleanup made each corresponding
test fail. The driver then deleted the `ONE_ROW` exception in the disposable checkout and observed
the new reachability case fail too. Review artifacts are retained with
[PR #1788](https://github.com/clintongormley/waitron/pull/1788)'s campaign receipts.

The retained failure reports were re-read on 2026-10-16. The table sums only the first contiguous
`Phases finished before it:` block in each log; GitHub repeats part of the CI report in an error
annotation. Summing both copies gives 168,686 ms for that CI failure, rather than the first
report's 160,828 ms.

| Failure | Elapsed / deadline | Finished phases | Sum | Longest finished phase |
| --- | ---: | ---: | ---: | ---: |
| CI run 38607502363, job 116002045326 (2026-10-14) | 166,059 / 165,500 ms | 991 | 160,828 ms | 1,983 ms |
| A10-2 local push (2026-10-14) | 165,546 / 165,500 ms | 1,346 | 162,090 ms | 1,350 ms |
| A585-6 local push (2026-10-15) | 171,087 / 171,000 ms | 1,452 | 167,826 ms | 2,114 ms |

The CI log was retrieved with `gh run view 38607502363 --job 116002045326 --log` and retained as
`receipts/a736/historical-ci-root.log` in Lane F. The local reports are
`receipts/a10-2-ci-fix-push.log` and `receipts/a585-6/push2.log`; their current first-block sums
above replace the old backlog's figures. A parser retained at
`receipts/a736/reparse-phase-reports.py` prints the block's count, sum and maximum.

Other retained context: A10-2's report reached `venue-service/0051_wakeful_loa` 386 ms into its
migrate phase. Its process snapshot and isolated probe are
`receipts/a10-2-upgrade-ps-before.txt` and `receipts/a10-2-upgrade-deadline-probe.log`; the latter
passed in 62,597 ms. A585-6's failure reached `core/0157_mature_sir_ram` 419 ms into migration.
`receipts/a585-6/main-migration-upgrade.log` records an isolated walk passing in 157,630 ms, with
host load 12.09 before and 13.22 after. The previous backlog recorded load 22.07 after the failed
hook; that value has not been rechecked here. Neither isolated pass establishes the cause of the
failure it followed.

These probes identify and reduce repeated work. The reports' longest finished phases and their
accumulated times do not identify which host scheduling or storage event caused the earlier
overruns. The new samples and review experiments remain under
`~/waitron-campaign-f/receipts/a736/`; the developer backlog retains this unresolved variation.

### The upgrade budget counts the walk's own processor time

The budget is the formula above, 30 seconds plus 500 ms per step (173,000 ms for 286 steps), spent
in the walk's main-thread processor time (`process.threadCpuUsage()`; the engine is synchronous on
that thread), checked at every phase event and when the walk ends. The no-progress limit is
120,000 ms of wall time. Vitest's own bound for the case is 1,800,000 ms, a backstop for a walk
that keeps moving while starved. Processor time on one thread cannot exceed the wall time that
passed, so the work budget fails no walk the wall-time deadline passed; a walk slowed only by
other work on the machine now passes. The no-progress limit is new, and stricter in one case: a
walk with 120 s or more in which no phase starts or finishes (at the start, between phases, or
before it ends), finishing inside the old 173 s deadline, passed before and fails now (the largest gap measured under the load below was 34 s). CI's `root-guards` job allows eight minutes (`timeout-minutes: 8`),
below the Vitest bound, so a CI walk starved past that without spending its budget is cut off by
GitHub without the walk's report. What neither limit sees: a walk that waits without using the
processor — on the disk, say — in many gaps each under two minutes.

Measured 2026-10-16 on an 18-core Mac (64 GB, 58–60% of memory free throughout, so processor
starvation rather than swapping), Node v26.11.1, Vitest 4.1.11. "The load" is three root projects
at once (`pnpm vitest run`, one with `--coverage`) plus eight shell loops that only spin; the
one-minute load average peaked between 60 and 102 across the runs. Receipts are in lane B's campaign folder, `a751-receipts/`.

| Run | Wall time | Main-thread processor time | Largest gap between phase events |
| --- | ---: | ---: | ---: |
| The walk alone, on this change | 50,299 ms | 45,145 ms | not recorded |
| Under the load, limits lifted, load kept up for 20 minutes | 1,108,312 ms | 114,909 ms | 34,068 ms |
| Under the load, on this change, one walk in each of the three roots | 901,422–906,051 ms | 114,453–117,148 ms | not recorded |

Under the wall-time deadline the same load failed every walk at about 173 seconds, as it failed
lane G's push on 2026-10-16 (`Still running after 174060 ms, past the 174000 ms deadline`). The
loaded walk spent about 2.5 times the processor time of the walk alone. The budget's margin over
the largest loaded figure is 1.5 times; a heavier load than this was not measured. The no-progress
limit is 3.5 times the largest gap measured, and the Vitest bound 1.6 times the longest loaded wall
time.

### The upgrade test keeps its database in memory on Linux

`scripts/migration-upgrade.test.ts` makes its scratch directory under `scratchParent()`
(`scripts/scratch-dir.mjs`): `/dev/shm`, a memory-backed filesystem on Linux, when it is a
directory, and the system temporary directory otherwise. A passing run's summary names which it
used, though Vitest hides that output under an AI agent (previous section).

Why. The test failed five times in CI's `lint` job. The first, run 36401947339 (2026-09-28, #803's
docs-only head `b3768ddb3`), failed `Test timed out in 120000ms` under the old 120-second bound,
before the per-phase report existed, so nothing is known about its shape. The other four failed the
110-second deadline with the report: runs 36471580455 (#817), 36501083786 (`main`), 36544133895
(`main`) and 36550884979 (#851). Each of those four reports showed the test slow from its first
phase rather than stuck in one. In the 114 `lint` jobs that ran it in CI runs 36466135605
to 36551592480 it took 17 to 112 seconds; the 11 runs over 60 seconds, those four failures among them,
were all in the `centralus` region, and in those 11 every other root suite finished within 27 to 30
seconds of the first root suite finishing, against 31 to 46 seconds on all but two of the other 103
runs. The test commits hundreds of times: a change-feed phase
alone issues a `drop trigger` and a `create trigger` for each of three triggers on each source
present at that step, 86 at the first steps up to 115 at the last, one statement at a time outside
any transaction. The store leaves SQLite's `synchronous` at the driver's default, which reads back as
`2` (full) on Node v26.7.0, so each of those commits waits for the disk. Two probes in a temporary
workflow, 20 runners each, 2026-09-29:

- The test alone, with `TMPDIR=/tmp` and then `TMPDIR=/dev/shm` on the same runner (run
  36553496623): 17 to 34 seconds on the disk and 4 to 8 seconds in memory, the memory run under half
  the disk run's time on every runner. 300 separate `create table` commits took 128 to 709 ms on the
  disk and 8 to 22 ms in memory.
- With this change, `pnpm vitest run --coverage`, the command the `lint` job then ran (run 36554428373):
  the test took 6.2 to 11.5 seconds on all 20, three of them in `centralus`, and every run printed
  `Scratch directory under /dev/shm.`

That the disk caused the 60-to-112-second runs is an inference. The probes show the disk slows this
test 2.5 to 6 times, but neither reproduced that range.

`/dev/shm` has a size limit. Measured 2026-09-29 by the review's run-it seat in a Linux container
(Node v26.10.0) started with `--shm-size=64m`, Docker's default size: the scratch directory peaked at
about 14 MiB and the test passed; after a 56 MiB file was written into `/dev/shm` first, leaving
8 MiB, the test failed with `migrations.apply_failed`. The scratch directory was removed both times.

`useVenueDb` (`packages/db/src/testing/venue-db.ts`) makes its directories under the system
temporary directory. In CI's venue-service shards that is now `/dev/shm` (next section); every other
package's `useVenueDb` suites still make theirs on the runner's disk, and so do the root suites
`scripts/append-only-triggers.test.ts` and `scripts/behavioural-triggers.test.ts`, so they still pay
the disk; A441, one run each side, saw no job's time move consistently when the packages' suites
moved, and did not measure the root suites (`docs/backlog/ci.md`, "The package suites' databases
stay on the runner's disk").

### The venue-service shards keep their test databases in memory

The step that runs each `test-venue-service` shard in `.github/workflows/ci.yml` sets
`TMPDIR=/dev/shm`. Every test database in `@waitron/venue-service` is made by `useVenueDb`, which
makes its directory under `os.tmpdir()` (`packages/db/src/testing/venue-db.ts`), and Node's
`os.tmpdir()` reads `TMPDIR`. So the shard's databases live in memory, and its commits no longer
wait for the runner's disk (previous section: 300 separate commits took 128 to 709 ms on the disk
against 8 to 22 ms in memory). It is the CI step's environment, so a local run still uses the system
temporary directory. On one runner in shard 2, `/dev/shm` (7,995 MB) held at most 14 MB until the
browser started, then 2,090 MB at its peak once Chromium ran. Chromium's profile was there (its
launch line reads `--user-data-dir=/dev/shm/playwright_chromiumdev_profile-…`); how the 2,090 MB
split between the profile and Chromium's other use of `/dev/shm` was not measured. Next section.

Why. Main run 38142687186's job `test-venue-service (4)` (2026-10-11), in region `westus`, hit its
10-minute limit. Against two green runs of the same shard that day, 38158202160 and 38156571198, the
six database-backed test files compared (`routing-store`, `menu-timetable`, `kitchen-screens`,
`department-transfers`, `routing-cells` and `schema/schema-conformance`) each took about ten times
as long, among them `routing-store.test.ts` 68.4 s against 7.0 and 7.3 s, `menu-timetable.test.ts`
118.1 s against 12.0 and 13.1 s, and `kitchen-screens.test.ts` 34.8 s against 3.6 and 3.9 s. In
eight green CI runs that day (38146965866 to 38158202160) shard 4 took 1m43s to 2m18s in total, and
every venue-service shard finished within 3m20s. The setup steps on the failing runner were slow too
(setup-node 72 s against 9 s, the install 44 s against 6 s), so the whole runner was slow, not only
its disk. That the disk caused the overrun is an inference from the previous section's measurements;
it was not measured on this job. A441 (#1477) set `TMPDIR=/dev/shm` on every database test job for
one run each side and no job's time moved consistently (`docs/backlog/ci.md`, "The package suites'
databases stay on the runner's disk"); this change is aimed at runners as slow as that one, not at a
typical runner.

The job's time limit stays 10 minutes. The shards' times with this change, against those green
runs, are in #1553's description, under "Measurement".

Guard: the "venue-service shards' test databases" case in `scripts/ci-workflow.test.mjs`, weaker
than its name: it reads `ci.yml` as TEXT, so a step an `if:` switches off, or a `run:` that sets
`TMPDIR` again, still passes, and it never checks that the tests' databases actually land under
`TMPDIR`.

### A failed venue-service shard keeps its browser start-up record

On 2026-10-11, [run 38170156450 attempt 1's venue-service shard 2](https://github.com/clintongormley/waitron/actions/runs/38170156450/job/114561139899)
passed its 317 database tests, printed nothing for three minutes, and failed with
`Failed to connect to the browser session … within the timeout` before any browser test started.
Its log could not say which start-up step had not happened when the timer ran out. Each
`test-venue-service` shard now keeps a record that can.

What the job does:

- A step before the shard samples the runner every 5 s into
  `$RUNNER_TEMP/shard-diagnostics/resources.log`: load, memory, `/dev/shm`, and the ten largest
  processes.
- The shard step turns on Vitest's browser channels and Playwright's browser log
  (`DEBUG=vitest:browser:pool,vitest:browser:playwright,vitest:browser:api,pw:browser`, plus
  `VITEST_PW_DEBUG=1`, which prints any page request that fails), and writes its whole output to
  `$RUNNER_TEMP/shard-diagnostics/shard.log`. The job log hides one kind of line, the api channel's
  `Triggering command`, one per browser command, so a passing shard's log grows by about 230 lines
  rather than about a thousand.
- When the shard fails or is cancelled — at its time limit, by a newer push to the same pull
  request, or by hand (both steps are `if: failure() || cancelled()`; only the time-limit cancel was
  measured) — a step adds `after.txt` (memory, `/dev/shm`, every large
  process, the end of `dmesg`), and the folder is kept for 14 days as the artifact
  `venue-service-diagnostics-<shard>`. A passing shard keeps nothing.

`failure()` alone is false after a time-limit cancel. On `main` run 38932759150, job
`test-venue-service (1)` (job 117080878600) was cancelled at its 10-minute limit, and its two
`if: failure()` steps did not run while the `if: always()` blob upload did. Probe run 38951332497
(throwaway PR #1813, closed): a job with `timeout-minutes: 1` whose step slept 300 s was cancelled
at its limit; afterwards a step with `if: failure()` was skipped, and steps with `if: cancelled()`
and `if: always() && steps.<id>.outcome != 'success'` ran.

**Reading a record.** Vitest 4.1.11 starts its connection timer when it creates the session
(`BrowserSessions.createSession` in `vitest/dist/chunks/cli-api.*.js`), and the session succeeds
only when the page has connected AND reported ready. In a passing shard the lines come in this
order, each with its time:

1. `vitest:browser:pool … creating session for browser (chromium)` — the timer starts.
2. `vitest:browser:playwright … initializing the browser`, then `pw:browser <launched> pid=…` —
   Chromium started.
3. `… the page is ready`, then `… browser page is created, opening http://localhost:63315/…` — the
   page exists and is navigating.
4. `vitest:browser:api … Browser API connected to orchestrator` — the page connected.
5. `vitest:browser:pool … run test` — the page also reported ready; tests start.

The first missing line is the step that did not happen before the timer ran out. Readiness has no
line of its own: line 4 present and line 5 absent means the page connected and did not report ready
in time.

The old log leaves two readings of its three minutes. The last database test ended at 20:03:05.7
and the error printed at 20:06:05.4, against a 60 s timer. Either about two minutes passed before
the session was created, or the run took about two minutes to end after the timer fired. In the
forced failure below, the provider had closed 1.6 s after the session was created, so a quick
close is what a normal failure looks like; that does not show what the stuck one did. The record's
times tell the two readings apart.

**What the probes measured** (2026-10-12):

- **No reproduction in 100 repeats.** Probe run 38189152637 ran shard `2/4` exactly as CI does, on
  25 runners at a time, four times: 100 of 100 passed. In the last attempt's 25 records (the run's
  artifact list held only the last attempt's), the first browser test started 0.54 to 2.07 s after
  its session was created, median 0.92 s. On attempt 1's first runner, sampled every 2 s, `/dev/shm`
  (7,995 MB) held at most 14 MB before the browser started and peaked at 2,090 MB once Chromium ran,
  and available memory was never below 11,527 MB.
- **The record works on a real failure.** Probe pull request #1573 (run 38192012149) forced shard 2
  to fail with a 1 ms connection limit. It failed with the same message and kept
  `venue-service-diagnostics-2` with all three files and steps 1–4 above timed; shards 1, 3 and 4
  passed and kept nothing.
- **The error is rare.** In the newest 900 CI runs (2026-10-07 02:12 to 2026-10-12 00:47 UTC,
  every attempt), the message appears in the log of one failed test job: the one above. Those runs
  hold 868 venue-service shard jobs.

The first forced-failure probe set the limit on the command line and passed: Vitest 4.1.11 reads
`connectTimeout` from the outer config's `test.browser` block only
([testing-guide.md](testing-guide.md#browser-connection-timeouts)).

Guard: the cases under "the venue-service shards' browser start-up record" in
`scripts/ci-workflow.test.mjs`, weaker than their name: they read `ci.yml` as TEXT and never run a
shard, so a Vitest or Playwright upgrade that renames a debug channel would leave the record silent
while the cases pass. They read the snapshot step's and the upload step's `if:` lines as text, not
what GitHub decides from them, and never read the snapshot step's commands or what the job log's
`grep -v` hides; a sampler or shard step an `if:` switches off still passes. The channel names above were read from Vitest 4.1.11 and
Playwright 1.63.0.

## `prettier --check` on an ignored path prints the same line as a clean one

`docs/` is ignored, except `docs/design/` (`.prettierignore`), so a format check over `docs/backlog.md` reports
`All matched files use Prettier code style!` and exits 0 having checked nothing — CLAUDE.md §1's
"both answers look alike" with a command attached, and the same two lines a genuinely clean path
prints. Re-run 2026-10-03: `pnpm exec prettier --check docs/backlog.md` printed that line and
exited 0, and `pnpm exec prettier --file-info docs/backlog.md` printed
`{ "ignored": true, "inferredParser": null }`. Cost: a dated pointer scripted into a plan matched a
line-wrapped `**Run`, split the bold span and left the paragraph rendering wrong; a format check over
that directory reported clean, and a review seat found it by reading.

## Check every command's exit status

A shell sequence separated by newlines reports only its last command's status. Use `&&` for dependent
validation steps, or capture each status separately. Cost: the A3 review-fix command ran a successful
build after a failed server typecheck and reported success; the pre-push hook correctly refused the
test's incomplete response type. Receipt: #335.


## The box reports the running image's identity

A490 stamps the revision and UTC creation time on both final Dockerfile targets; CI also labels
the published and smoke images with the requested ref. The smoke job prints each image's complete
labels and compares revision, creation time and ref against that build's inputs.
`waitron.sh status` reads the running containers' immutable image IDs, rather than the tags that
may have been pulled since those containers started. Branch installs resolve one commit for both
builds through the commit API, without requiring git on the box.

**2026-10-23, A1036:** branch installs now request JSON and read the SHA and committer date together.
The SHA-only media type and dated probe below describe the earlier path. The current input feeds
the [release-metadata build step](#the-images-release-metadata-comes-from-its-source).

| Source | Source wording | Use |
| --- | --- | --- |
| [GitHub, Get a commit](https://docs.github.com/en/rest/commits/commits#get-a-commit), checked 2026-10-11 | “Returns the commit's SHA-1 hash.” (`application/vnd.github.sha`) | Resolve a branch, tag or abbreviated commit before building. |
| [GitHub, Get a commit](https://docs.github.com/en/rest/commits/commits#get-a-commit), checked 2026-10-23 | “Setting to `application/vnd.github+json` is recommended.” Its response example includes `"committer"` and `"date": "2011-04-14T16:00:49Z"` inside `commit`. | Read `.sha` and `.commit.committer.date` from one response. The installer accepts the shown UTC spelling; an unparseable date stops the install before either image build. |

Probe on 2026-10-23:

```bash
gh api -H 'Accept: application/vnd.github+json' \
  repos/clintongormley/waitron/commits/b15d22d2aa1aad760a18b89eee2ca9017d48d5f2 \
  --jq '[.sha, (.commit.committer.date | fromdateiso8601 | tostring)] | join(":")'
```

This printed `b15d22d2aa1aad760a18b89eee2ca9017d48d5f2:1792771595`, matching
`git show -s --format='%H:%ct' b15d22d2aa1aad760a18b89eee2ca9017d48d5f2`. The response's
committer date was `2026-10-23T16:06:35Z`. This compares one pinned revision; the parser refuses
date spellings it cannot convert.

Probe on 2026-10-11: `curl -fsSL -H 'Accept: application/vnd.github.sha' https://api.github.com/repos/clintongormley/waitron/commits/main`
printed `fb6a474b830ceb51ce96babd133a6a635e5f725d`. The shell regressions cover resolution failure,
both pinned builds, status without labels or running containers, different revisions for the two
services, and UTC-to-local conversion. The source guards read text; the smoke job inspects the
built images.


Keep changing image metadata after package-install `RUN` steps. A490's first label placement
made those steps depend on the timestamp. On Docker Desktop 29.3.0, a scratch probe based on
`node:26-slim` used `ARG C`, `LABEL created="${C}"` and `RUN printf cache-probe > /tmp/a490-cache`.
Two `docker build --progress=plain --build-arg C=<value>` calls with new values `111014521` and
`111014522` each printed `#5 DONE 0.1s` for that RUN. Moving ARG/LABEL after RUN made the second
call print `#5 CACHED`. This measures that tiny Dockerfile, not the box's Docker version or apt's
runtime. Both shipped targets now place the metadata after their final RUN; the deploy guard
checks that ordering as text.


A490's correction also hit a prose occurrence of `ENV`, creating `ENV including`; source scans
passed, but CI failed before building a layer. The driver reproduced `ENV must have two arguments`
with `docker build --check -f deploy/Dockerfile .`. Use anchored instruction lines when moving
Dockerfile declarations, and run that check after changing them. The metadata-order guard now
requires an actual ARG/LABEL line, but remains a source scan, not Docker's parser.


## Root instruction receipts retained on 2026-10-14

These excerpts retain the measurements, mechanisms and guard limits from the root
`CLAUDE.md` before A583 moved their detail here. They do not change the rules.

### Four-minute test jobs

Cost: `test-server (5)` ran a 5.3-minute median behind two files
of about 3 minutes each, one of them slow only in Vitest comparing byte arrays element by
element.

### Four-minute guards

Guards, weaker than the rule: the reporter's warning on a file over 90 s, which never
fails a job, the shard-count pin in `scripts/ci-workflow.test.mjs`, and each test job's 10-minute
`timeout-minutes` (its "bounds every test job" case).

### Browser coverage merge

**A browser package's shard coverage merges through `scripts/vitest-shard-coverage-merge.mjs`,
never a plain `--merge-reports`**, which on Vitest 4.1.11 counts a file some shards never loaded
twice and reads functions low. Cost: the venue-service merge failed at 97.44% functions against
99.32% unsharded.

### Browser coverage guard

Guard: the browser-merge case in `scripts/ci-workflow.test.mjs`, weaker than its
name — it reads `ci.yml` and package.json as text, and counts a package as browser-mode when its
`devDependencies` name `@vitest/browser-playwright`, not by reading its Vitest config.

### Sharp bundle guards

Guards: `scripts/deploy-image-env.test.ts`,
weaker than its name (it finds a direct `esbuild` call by reading package.json TEXT); the
bundle-smoke grep in `.github/workflows/ci.yml`, which reads `dist/server.js` alone; and
image-smoke's sharp step.

### Workflow job limits

Cost: PR #1399's image smoke sat 46 minutes
on one cache download.

### Apt read timeout

**An apt-get in a workflow, `deploy/Dockerfile`, `deploy/waitron.sh` or the bench's CA probe image
runs under an outer `timeout`, and is retried when it stalls or exits non-zero**, because apt's own
read timeout did not end a wait on a mirror sending a byte every 5 s.

### Apt incident

Cost: main run
37771042263's image smoke sat silent in `apt-get update` until its 15-minute limit, and `publish`
was cancelled with it.

### In-memory CI databases

Cost: a main run failed the pause test's bound of at least
1000 ms; a probe reproduced it on one runner in 20, catching a disk stall that held one commit for
about a second. A main run's venue-service shard 4 hit its 10-minute limit on a slow runner; that
the disk caused it is an inference.

### Dynamic imports and mutation

In `packages/db`, whose Stryker config sets `ignoreStatic`, a test loads a source module with
`import()` inside a case only when that case asserts on what the module builds as it loads
(as `describeSchemaConformance`'s `reload` does); otherwise it imports at the top of the file.
Stryker
counts the case as covering the module's load-time code and runs those mutants against it alone. Cost: db's mutation score
read about 86% on three weekly runs (A539).


## Root receipt excerpts moved on 2026-10-23

These passages retain the root instruction receipts moved by A1026. They are excerpts
from `CLAUDE.md` at `0285925d8c0ff55c1e4b86423a0471e78ab6e9b8`, not new measurements.

### `apps/server`'s shards are packed by a committed duration table (`apps/server/test-durations.json`, read by `scripts/vitest-duration-sequencer.mjs`), not by Vitest's hash split

Cost: A938, the hash split's slowest server job took 349–410 s on six `main` runs.

### Every CI test job — one shard of one package — should finish in about 4 minutes

Cost: `test-server (5)` ran a 5.3-minute median.

### A browser package's shard coverage merges through `scripts/vitest-shard-coverage-merge.mjs`, never a plain `--merge-reports`

Cost: the venue-service merge read functions low.

### Moving harness code out of a `.test.ts` and into `src/testing/` can put it under coverage and mutation

Cost: `packages/db`'s branch coverage fell below its bar.

### Two pushes to `main` must never share a CI concurrency group

Cost: a code merge that got NO run at all, so check after a merge that its own run exists.

### Every workflow job carries `timeout-minutes`, except one that calls a reusable workflow, whose called jobs carry it

Cost: PR #1399's image smoke sat 46 minutes.

### An apt-get in a workflow, `deploy/Dockerfile`, `deploy/waitron.sh` or the bench's CA probe image runs under an outer `timeout`, and is retried when it stalls or exits non-zero

Cost: main run 37771042263's image smoke hit its 15-minute limit.

### Every pnpm setup in a workflow runs `scripts/ci-setup-pnpm.sh` — each attempt under `timeout`, three attempts, then fail — never `pnpm/action-setup`, whose self-installer has no time limit of its own

Cost: main run 38799624567's `test-dashboard (2)` sat 260 s in it.

### Every `actions/checkout` runs as three steps: a first attempt under a step `timeout-minutes` with git's low-speed limit and `continue-on-error`, a step that stops its leftover git, and a second attempt run only when the first failed

Cost: run 39446310822's `test-dashboard (2)` fetch printed nothing for 353 s.

### Two TypeScript compilers are installed on purpose, and there is no `tsc` at the ROOT

Cost: raising the root to version 7 makes `pnpm lint` refuse to start with no results at all.

### A migration can fail on a box that already has a trigger naming what it changes

Cost: an earlier bricked box that was wiped, and a box that failed three starts on 2026-09-26.

`applyMigrations` removes the change feed first for that reason (`installChangeFeed` in `apps/server/src/boot.ts` reinstalls it);

### The upgrade test makes its scratch directory under `scratchParent()` (`scripts/scratch-dir.mjs`), which picks `/dev/shm` when it exists, because every commit waits for the disk

Cost: it timed out in CI five times.

### The CI steps that run the stream loop and pause tests and each `test-venue-service` shard set `TMPDIR=/dev/shm`, in CI only

Cost: the pause test failed its bound; a venue-service shard hit its 10-minute limit. The disk explanation for the shard is an inference.

### The stream tests' CI job sets loopback's MTU to 1500 before they run, in CI only

Cost: the pause test's last restore failed twice in CI.

## Every artifact download is bounded

A connection reset can leave only part of the shard reports on disk. In main run
`39909947303`, `test-dashboard-merge` downloaded two artifacts before reporting
`Failed to ListArtifacts: Unable to make request: ECONNRESET` (job `120280838159`).
The reason that connection reset is unverified.

Each artifact download has two attempts. The first has `timeout-minutes: 1` and
`continue-on-error: true`. Only its failed outcome runs the next two steps: remove that
download's directory, then repeat the download with identical inputs and a second one-minute
limit. The removal has a one-minute limit; its failure and the second download's failure fail
the job. A healthy first attempt skips both extra steps. The jobs keep their five-minute limit.
The job's deadline remains an outer limit; stalls in other steps can consume the time available
for recovery. Merge commands, shard-count checks and coverage thresholds stay in place.

Every coverage merge job in `ci.yml` downloads with `scripts/download-coverage-blobs.mjs`, given
the number of reports its shards upload: the shard matrix size, plus one for the server's stream
job. The helper lists the current run's artifacts through GitHub's REST API, keeps the highest-id
copy of each name, refuses when the number of reports differs from that count before downloading
anything, checks each archive's digest and extracts each report with the host's `unzip`. Each of
those jobs grants `actions: read` alongside `contents: read`; the token goes only to the API
requests, not to the storage URL. A refused response's body is cancelled before the helper throws.
The helper's entry in `ROOT_SCOPE_CONSUMERS` names every package whose merge job runs it, so a
change to the helper selects those packages' jobs; the consumer guard recognises `test:merge` jobs
as well as test shards.

Mutation aggregates keep `actions/download-artifact`: one shared step in `mutation-sharded.yml`
runs for each selected package, and shared retains its score job in `ci.yml`. The coverage helper
accepts flat blob reports, while mutation scoring counts report directories. On 13 November the
watcher cleared retaining the bounded action retries: fifteen aggregate downloads across runs
42449385924, 42565346485, 42759951085, 42963449689, 43172917826 and 43384688636 all succeeded
on their first attempt, as did the three in failed nightly 43369710774 and shared's download in
CI 43350911465. API timestamps put them at zero to two seconds; this is a download observation,
not a qualified performance comparison.

The artifact-download cases in `scripts/ci-workflow.test.mjs` are weaker than their name: they
read workflow text, never execute a workflow. They check the action and helper forms, matching
inputs and authentication, cleanup limit and a job budget larger than both attempts plus cleanup;
that no `ci.yml` download of a `-blob-*` pattern uses the action; that every `ci.yml` job running
the helper grants exactly `contents: read` and `actions: read`; and that each helper call's report
count equals what its needed jobs upload.
They recognise literal action names, step fields and the helper's command as two quoted arguments
followed by an unquoted report count, not composite actions, external reusable workflows, YAML
anchors or alternative shell commands. A matching cleanup string does not prove that it ran or
removed a file.

### A rerun till report reaches the merge

On 16 November 2026, [probe run 43918392231](https://github.com/clintongormley/waitron/actions/runs/43918392231), source/workflow `259a27287c2c6ce6347f4604725f8065584330d6`, ran the seven real till shards on hosted runners. Shard 1 job `133478776063` passed 2,219 tests, uploaded artifact `14252137434`, then failed at an inserted post-upload step. Its one job-specific rerun, job `133482557575` in attempt 2, passed the same 2,219 tests and uploaded `14254565996`; the first upload succeeded and its retry stayed unused.

Both artifacts named `till-blob-1` remained visible. Merge job `133484686915` logged the new, higher ID before downloading it. The original report hash was `485efe8717d12eedec4f8ab15f6267246958404d065f88c011b0a7a0d4f5b9cb`; the rerun and downloaded report both hashed to `168bac8b1de7876765b478bbbce101bc436d0c47d743e7766333328c30eb1ad5`. This is one observed ID ordering, with distinct content identifying the rerun.

The helper downloaded seven reports. Their 621 file/project pairs cover all 620 physical till test files plus its configured fallback-browser pair; the merge reported 18,744 passed and 44 skipped tests. The unchanged coverage gate **refused** 97.95% statements against 98%; branches/functions/lines were 95.42/99.02/99.21%. The till source and coverage settings match main's `a0316db9bcf2c18790a38b5ce46583039243c401` tree. This receipt qualifies report delivery; it is not a green coverage result.

### A completed transfer can still leave the download action alive

On 26 October 2026, main run `40349323088`, job `121693827853`, printed completion for all
17 server artifacts at 16:17:29Z and again at 16:18:29Z. Each attempt then stayed active until
its one-minute limit, at 16:18:22Z and 16:19:22Z. Extraction was already complete before the
final action message. Waiting for a runner does not describe those executing steps; the reason
for the separate runner queue delay is unverified.

The jobs API for twelve preceding successful main runs measured eleven first downloads at one
to three seconds. Run `40329021856` instead hit the first minute limit after printing completion,
then its second attempt took two seconds. These measurements do not justify raising the bound.

A local HTTP probe ran the unmodified v8 bundle from commit
`9000827ccba6bdab643e8b6fd33ac0654aef8333`. A healthy 17-artifact control exited in 0.095 seconds.
With one initial 503 response whose body stayed open, the action retried after five seconds and
printed successful completion, but retained that response's TCP socket until the probe stopped
it at twelve seconds. The original runner's socket state was not captured, so attributing that
CI occurrence to the same retained response remains an inference. The helper's in-process HTTP
tests require the server to observe the refused connection closing. A separate process test checks
natural failure exit; deleting cancellation did not break that exit check on Node v26.11.1. A real download
from the failed run verified and extracted all 17 archives in 25.32 seconds on the development
Mac; that is not a measurement of a GitHub-hosted runner.

On 29 October 2026, pull request #2245's run `40939360740`, job `123685605032`
(`test-till-merge`), showed the same signature in both attempts of the action. In the first, six
of the seven till archives verified by 19:37:19.47 and the seventh at 19:37:24.30. In the second,
five verified by 19:38:19.44 and two at 19:38:24.35. Each attempt printed
"Download artifact has finished successfully" and then stayed alive until its one-minute limit. A
five-second gap matches the retry delay the local probe measured after a refused response whose
body stayed open; the runner's socket state was not captured, so the cause is still an inference.
A healthy till download in run `40940255011`, job `123691374072`, verified all seven archives
within 0.07 seconds with no five-second gap. Both logs print the same `DEP0005` `Buffer()`
deprecation warning, so the warning does not tell the two apart; the gap does. `@v8` resolved to
v8.0.2, the bundle the local probe ran, and no newer release existed on 29 October 2026.

The 60 most recent completed main CI runs, created 03:12–19:27 UTC on 29 October 2026, include 27
that ran all seven coverage merge jobs.
In those 27, the action's first attempt hit its one-minute limit three times (run `40910679143`'s
venue-service and provisioning merges, run `40811624914`'s dashboard merge), and the second attempt
succeeded each time. The helper's 27 server first attempts took 7 to 13 seconds, and none needed a
second attempt. That is why every coverage merge now uses the helper.

The helper spends one REST request per page of the artifact listing and one per report it
downloads, so one run with all seven merge jobs makes at least 56 requests; extra listing pages and
second attempts add more. GitHub's rate-limit page says "The rate limit for `GITHUB_TOKEN` is
1,000 requests per hour per repository". Counting, for each merge job that ran in the three hours
of 27–29 October 2026 with the most CI runs started, one listing request plus one per report gives
168, at least 380 and at least 304 helper requests: "at least" because GitHub answered 502 for
some runs' job lists. The highest of those three would use at least 38% of that limit. A listing
GitHub refuses makes the helper fail with an error, and its count check refuses a short listing,
so either way the merge job fails rather than merging part of the reports.

External provenance for this path:

| Source | Source's words | What this establishes |
| --- | --- | --- |
| [Pinned v8 download source](https://github.com/actions/download-artifact/blob/9000827ccba6bdab643e8b6fd33ac0654aef8333/src/download-artifact.ts) | “Download artifact has finished successfully” | The final message follows awaited downloads and digest checks. `merge-multiple` selects their output directory; there is no later extraction phase in this function. |
| [GitHub artifact REST API](https://docs.github.com/en/rest/actions/artifacts#download-an-artifact) | “Actions” repository permissions (read); “302” | The REST path uses read access and returns a storage redirect. |
| [GitHub REST rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api), fetched 2026-10-29 | “The rate limit for `GITHUB_TOKEN` is 1,000 requests per hour per repository.” | The helper's requests share one hourly budget per repository. |


## Every artifact upload is bounded

A shard can finish its tests and still fail while keeping the report. On 25 October 2026,
[main run 40222796480](https://github.com/clintongormley/waitron/actions/runs/40222796480/job/121257963434)
finished the server tests, then its coverage upload reported
`Failed to CreateArtifact: Unable to make request: ETIMEDOUT`. The step ran from 18:56:09Z to
18:58:25Z. The connection failure's cause is unverified. That run's 44 complete, successful
upload logs span 0.86 to 2.48 seconds each, with a median of 1.65 seconds.

Each upload site in the workflow files has two attempts, each with a one-minute step limit.
The first keeps its existing condition and tolerates failure. Only its failed outcome runs the
second. Its condition includes `always()` to override GitHub's default success check; it still
requires a failed first outcome. The second uses identical inputs plus `overwrite: true`; its failure
fails the job. Coverage-report uploads keep `if-no-files-found: error`, and the failed-shard
diagnostics keep their failure-or-cancellation condition and fourteen-day retention. Job limits
remain unchanged and still bound the time available for both attempts.

You need overwrite when a failed response leaves an artifact under the same name. It replaces
that artifact rather than retaining both attempts. It does not make a second upload infallible:
the replacement can still fail or exceed its limit.

| Source                                                                                                                                                                          | Source wording                                                                     | Use                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| [upload-artifact v7 README](https://github.com/actions/upload-artifact/blob/cf430e030ddbb5b0abf93d22962f4752f3646cd9/README.md), checked 2026-10-25                             | “If false, the action will fail if an artifact for the given name already exists.” | Set overwrite only on the retry, where an earlier attempt may have created that name.                       |
| [upload-artifact v7 implementation](https://github.com/actions/upload-artifact/blob/cf430e030ddbb5b0abf93d22962f4752f3646cd9/src/upload/upload-artifact.ts), checked 2026-10-25 | `await deleteArtifactIfExists(inputs.artifactName)`                                | The overwrite branch attempts deletion before uploading; it is replacement, not a merge of report contents. |
| [GitHub Actions expressions](https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#status-check-functions), checked 2026-10-25 | “A default status check of `success()` is applied” | Include an explicit status function so the retry does not depend on earlier steps succeeding. |

[Hosted probe 40227727358](https://github.com/clintongormley/waitron/actions/runs/40227727358)
used `actions/upload-artifact@v7` on head `c3851be0b51f84aa5332d4eef61b18a090fd762d`.
The first upload succeeded and its retry was skipped. A second upload under the same name
failed with `409 Conflict`; its overwrite retry succeeded, replacing artifact `12611494757`
with `12612460480`. Downloading the final artifact returned the replacement file (`after`,
rather than `before`). This measured a complete artifact already present under the name,
not a network timeout or a cancellation during upload. The temporary probe workflow was removed
after collecting its run log and downloaded payload.

**16 November 2026: deadline and partial-transfer interruption.** The same [hosted probe](https://github.com/clintongormley/waitron/actions/runs/43918392231) used unmodified upload v7 `cf430e030ddbb5b0abf93d22962f4752f3646cd9`, with the production one-minute first attempt and failure-only overwrite retry. A first-action-only preload observed the first acknowledged 8 MiB block of a 32 MiB payload, then froze that process for the deadline case or killed it for the interruption case. `ACTIONS_ARTIFACT_UPLOAD_CONCURRENCY: '1'` applied only to each first action; retries used the default.

| Mode; attempt-1 job | First outcome / conclusion | Retry | Final artifact |
| --- | --- | --- | --- |
| Control; `133478776006` | success / success | skipped | `14250762477` |
| Deadline; `133478775903` | failure / success | success | `14250747687` |
| Interruption; `133478776463` | failure / success | success | `14251267126` |

The deadline log says the first action timed out after one minute. The interruption followed its acknowledged block before that deadline. The between-attempt REST listings exposed no artifact under either failed upload's name; the retries recovered without a visible replacement. This does not establish absence of incomplete server state. The earlier collision probe supplies the separate complete-artifact replacement receipt.

Control and interruption jobs downloaded payloads matching their original SHA-256 values. The deadline job's immediate verification download returned 404 after its successful retry; a later direct read of that exact artifact matched payload `25c79bad681706961d4dd725dfc9acb6c77b4dbd7de3bd41efffbdd9fbdd17a4` and archive digest `87197a0fda85ae3d30a32f91d07f3573c6be2c461f9f3529ceb1a3c5ac664ebd`. Its job remains failed on that verification step. No repeat fault dispatch was made. These observations cover a frozen process reaching its step limit and a killed partial transfer, not a socket reset, a live network stall or a CreateArtifact timeout. The disposable workflow and logging preload are discarded.

| Source, checked 16 November 2026 | Source words | Use here |
| --- | --- | --- |
| [Pinned upload bundle](https://github.com/actions/upload-artifact/blob/cf430e030ddbb5b0abf93d22962f4752f3646cd9/dist/upload/index.js#L119966) | “Update progress after block is successfully uploaded to server” | The preload acts at the subsequent progress message, after one block has been accepted. |

The artifact-upload cases in `scripts/ci-workflow.test.mjs` are weaker than their name: they
read workflow text, never run an upload. They recognise literal action names, conditions, step
fields and scalar inputs, not composite actions, external reusable workflows, expressions naming
an action or YAML anchors. They check both attempt limits, matching inputs, failure-only retry,
overwrite, unique step id, the second attempt's ability to fail the job, and a job budget larger
than all of its upload step limits combined. They do not prove that GitHub scheduled a step or
that an interrupted upload can always be recovered.

Local controls removed each actual retry independently and removed overwrite, the explicit status
condition, the second failure's propagation and a first-attempt deadline. All sixteen variants
failed the real-workflow guard; restoring the files passed all 29 upload cases. The complete
workflow suite passed 323 cases before the hosted probe. Parsing both final workflows and
removing the added retry steps and first-attempt fields reproduced their original YAML values,
including every original upload input and condition.


## Root detail moved on 2026-10-26

These excerpts retain the supporting detail and full guard limits from `CLAUDE.md` at
`fa3e76787188a08a8367477202cb03e5840d1b7d` before A1114 shortened the root entries.
They are source excerpts, not new experiments or changes to the rules.

### `apps/server`'s shards are packed by a committed duration table (`apps/server/test-durations.json`, read by `scripts/vitest-duration-sequencer.mjs`), not by Vitest's hash split.

**`apps/server`'s shards are packed by a committed duration table
(`apps/server/test-durations.json`, read by `scripts/vitest-duration-sequencer.mjs`), not by
Vitest's hash split.** A file missing from the table is packed at the table's mean and started
first in its shard; refresh the table with `scripts/test-durations.mjs` when a server shard drifts
past 4 minutes. Guard: `scripts/vitest-duration-sequencer.test.mjs`, weaker than its name — it
checks the packing over a walk of `apps/server`'s `*.test.ts` files, never a Vitest run, and never
that the table is fresh. Receipt:
[ci-and-gates.md](ci-and-gates.md#the-servers-shards-sixteen-packed-by-measured-duration).

### Every CI test job — one shard of one package — should finish in about 4 minutes

**Every CI test job — one shard of one package — should finish in about 4 minutes** (owner,
2026-10-09 and 2026-10-11). Fix a job over it at the cause: a slow file, too few shards, slow
setup; never by cutting a check. Guards, weaker than the rule: the reporter only warns;
`scripts/ci-workflow.test.mjs` pins shard counts and 10-minute limits. Receipt:
[ci-and-gates.md](ci-and-gates.md#every-ci-test-job-should-finish-in-about-4-minutes).

### esbuild bundles sharp without complaint, and the bundle it builds cannot be loaded.

**esbuild bundles sharp without complaint, and the bundle it builds cannot be loaded.** Every
Node bundle is built by `scripts/bundle-node.mjs`, which leaves sharp out of all of them, and the
box image copies sharp into `/app/node_modules`. Guards: `scripts/deploy-image-env.test.ts` and
bundle-smoke (weaker than their names: read text, with bundle-smoke limited to `dist/server.js`),
and image-smoke's sharp step.
Detail: [ci-and-gates.md](ci-and-gates.md).

### Every workflow job carries `timeout-minutes`, except one that calls a reusable workflow, whose called jobs carry it

**Every workflow job carries `timeout-minutes`, except one that calls a reusable workflow, whose
called jobs carry it**; GitHub's default is six hours. Guard: the job-time-limit cases in
`scripts/ci-workflow.test.mjs`, weaker than its name — it reads text, does not judge the number,
and never reads a called workflow kept in another repository.

### An apt-get in a workflow, `deploy/Dockerfile`, `deploy/waitron.sh` or the bench's CA probe image runs under an outer `timeout`, and is retried when it stalls or exits non-zero

**An apt-get in a workflow, `deploy/Dockerfile`, `deploy/waitron.sh` or the bench's CA probe image
runs under an outer `timeout`, and is retried when it stalls or exits non-zero**. A workflow's
`playwright install --with-deps` runs apt too, so it takes the same outer `timeout`. Guards: the
apt-wait and `--with-deps` cases in `scripts/ci-workflow.test.mjs` and the apt-wait cases in
`scripts/deploy-image-env.test.ts`, weaker than their names — they read text and do not check the
retries; the `apt_get` wrapper cases in `scripts/waitron-sh.test.mjs` run waitron.sh's retries
under stubs. Receipt:
[ci-and-gates.md](ci-and-gates.md#every-apt-wait-is-bounded).

### Every pnpm setup in a workflow runs `scripts/ci-setup-pnpm.sh` — each attempt under `timeout`, three attempts, then fail — never `pnpm/action-setup`, whose self-installer has no time limit of its own.

**Every pnpm setup in a workflow runs `scripts/ci-setup-pnpm.sh` — each attempt under `timeout`,
three attempts, then fail — never `pnpm/action-setup`, whose self-installer has no time limit of
its own.** Guards: the pnpm-setup cases in `scripts/ci-workflow.test.mjs`, weaker than their names
— they read text — and `scripts/ci-setup-pnpm.test.mjs`. Receipt:
[ci-and-gates.md](ci-and-gates.md#every-pnpm-setup-is-bounded).

### Every `actions/checkout` runs as three steps: a first attempt under a step `timeout-minutes` with git's low-speed limit and `continue-on-error`, a step that stops its leftover git, and a second attempt run only when the first failed.

**Every `actions/checkout` runs as three steps: a first attempt under a step `timeout-minutes`
with git's low-speed limit and `continue-on-error`, a step that stops its leftover git, and a
second attempt run only when the first failed.** Guard: the checkout cases in
`scripts/ci-workflow.test.mjs`, weaker than their name — they read text and never run a workflow.
Receipt: [ci-and-gates.md](ci-and-gates.md#every-checkout-is-bounded).

### Adding a workspace package fails root guards until it is named in the shard lists

**Adding a workspace package fails root guards until it is named in the shard lists**, and
one of them CRASHES rather than asserting, so the message names a missing `vitest.config.ts`
and reads like a broken checkout. Receipt:
[ci-and-gates.md](ci-and-gates.md#adding-a-workspace-package-breaks-the-root-guards-until-it-is-wired-in).

### Every package whose vitest config enables browser mode runs in real headless Chromium

**Every package whose vitest config enables browser mode runs in real headless Chromium**
(`grep -l browser */*/vitest.config.ts` — two levels, not one — says which). Concurrency is
decided by measured headroom (`memory_pressure | grep free`), never by a count: beside ANOTHER
SESSION's browser run when free memory is well above 15% (owner decision 2026-09-24), never beside
a backgrounded whole-workspace `pnpm -r test:coverage`. Chromium's launch depends on a Codex
seat's PERMISSIONS, not on Codex.

### A migration can fail on a box that already has a trigger naming what it changes.

**A migration can fail on a box that already has a trigger naming what it changes.** A rebuild of
a table another table's trigger BODY reads still fails; from go-live such a migration drops
and recreates those triggers itself
([rule](conventions-data.md#from-go-live-a-rebuild-drops-and-recreates-every-trigger-whose-body-reads-the-table)).
Guard: `scripts/migration-upgrade.test.ts`, weaker than its name — its rows are synthetic and
counted, not compared, and it installs today's change-feed list, and today's append-only list less
the tables the previous step lacked, at every step. Receipt:
[ci-and-gates.md](ci-and-gates.md#a-migration-can-fail-on-a-database-that-already-carries-earlier-migrations-and-what-boot-installed-after-them).

### The upgrade test makes its scratch directory under `scratchParent()` (`scripts/scratch-dir.mjs`), which picks `/dev/shm` when it exists, because every commit waits for the disk.

**The upgrade test makes its scratch directory under `scratchParent()`
(`scripts/scratch-dir.mjs`), which picks `/dev/shm` when it exists, because every commit waits for
the disk.** Nothing guards it. Receipt:
[ci-and-gates.md](ci-and-gates.md#the-upgrade-test-keeps-its-database-in-memory-on-linux).

### The CI steps that run the stream loop and pause tests and each `test-venue-service` shard set `TMPDIR=/dev/shm`, in CI only.

**The CI steps that run the stream loop and pause tests and each `test-venue-service` shard set
`TMPDIR=/dev/shm`, in CI only.** Guard: `scripts/ci-workflow.test.mjs`, weaker than its name — it
reads `ci.yml` as text and never reads the steps' test files. Receipts:
[testing-guide.md](testing-guide.md), "In CI their temporary files are in memory",
and
[ci-and-gates.md](ci-and-gates.md#the-venue-service-shards-keep-their-test-databases-in-memory).

## Root receipts moved on 2026-11-02

These excerpts retain the root instruction receipts from `CLAUDE.md` at
`1d03a7c42142478f6ecabc834f08ffd58bd04d07`. They are not new measurements.

### A mutation floor of 90 in every mutation-tested package

- **A mutation floor of 90 breaks the run in every mutation-tested package — `ui`, `ui-core`,
  `shared`, `fiscal`, `db` and `node-db`** (the owner's 90-everywhere decision of 2026-09-19). WHERE it bites
  differs — on a pull request, only in the nightly run, or only locally — and neither `fiscal`'s nor
  `db`'s floor is package-wide. Guard: `scripts/mutation-break-thresholds.test.mjs`, weaker than its
  name — it reads the workflow as TEXT for the sharded packages' bars (db, ui and ui-core). Which
  package bites where: [ci-and-gates.md](ci-and-gates.md).

### Root entry: CI's test jobs measure coverage, never plain test

**11 November 2026:** server, dashboard and till now use [package duration tables](#package-duration-tables); the copied server-only exception below describes the earlier layout.

- **CI's test jobs measure coverage, never plain `test`**: `test:coverage`, or `test:shard` with
  the package's `-merge` job enforcing the bar. Verify that package’s coverage or merge job on the
  current head; run `pnpm --filter <pkg> test:coverage` locally when investigating a failure.
  Vitest `--shard` splits by FILE COUNT (`apps/server` excepted: its shards are packed by duration),
  so `N` must never exceed a package's test-file count.
  Guard: the "run no more shards than the package has test files" case in
  `scripts/ci-workflow.test.mjs`, weaker than its name — it counts files named `*.test.ts` under the
  package, not what the package's Vitest config includes.

### Root entry: CI does not run every check on every push

2026-11-08: pull-request results are no longer reused (#2557); see [scoped tests and full verification](#scoped-tests-and-full-verification).

- **CI does not run every check on every push.** Read the `changes` job's `code`, `scope` and
  `packages` outputs before treating a green PR as evidence about the workspace. A main push
  reuses a same-repository PR's successful CI only after API verification of equal trees and
  complete successful job evidence, plus a full-green main run for the pushed commit's parent.
  Main retains image smoke before publishing; its summary names both evidence runs. Otherwise normal CI runs.
  [Details and limits](ci-and-gates.md#main-can-reuse-an-identical-pull-request-tree).

### uutils timeout on ubuntu-26.04 runners

- **On GitHub's ubuntu-26.04 runners `timeout` is uutils', not GNU's, and its `-k` forced kill
  reaches the command alone, never its children; a script that relies on `-k` to stop a process tree
  looks for `gnutimeout` first.** Cost: root-guards failed on 26.04 runners when the ignored-stop
  case hit its 30 s limit, main's own CI among them. Guards: the "prefers gnutimeout" and "kills an
  attempt that ignores the polite stop" cases in `scripts/ci-setup-pnpm.test.mjs`, weaker than the
  rule: the process-tree probe covers pnpm setup only; `scripts/ci-main-recovery.test.mjs` also checks ci-diff-paths'
  GNU preference and deadline arguments, but not whether `gh` starts children or how they end.
  [Receipt](ci-and-gates.md#every-pnpm-setup-is-bounded).

## Root receipts moved on 2026-11-09

These supporting fragments are from `CLAUDE.md` at
`c7ca274eeb1426f64a825164ee3411630545efcd`. The headings identify their unchanged root entries.

### Shell command exit status

> A shell sequence separated by newlines reports only its
> LAST command's status.

### Bundle smoke coverage

> A blank dashboard or till still passes, and setup's server routes are not tested.

### Workflow job time limits

> , does not judge the limit
> or read an external called workflow.

## Root receipts moved on 2026-11-10

These supporting fragments are from `CLAUDE.md` at
`9ca4c3cf28787d47bba1f62f1522f49f074cf353`. The headings identify their unchanged root entries;
[Scoped tests and full verification](#scoped-tests-and-full-verification) holds each one in full.

### PR CI runs scoped package tests without package-wide coverage

> UI registry publication keeps its separate package checks;
> deploy-selected image smoke stays on main (owner, 2026-11-08, A1452).

### CI does not run every check on every push

> Main uses the newest completed successful main ancestor to scope quick checks;
> without a baseline, change scope is global.

## Root receipts moved on 2026-11-11

These excerpts are from `CLAUDE.md` at `62a38292d2cd628ec2bae8eff3fa6bfba47e95bb`; they are not new
measurements. Each heading names a root entry that still names its guard and says the guard is
weaker than its name or the rule; the excerpt is the original sentence, which says what the guard
does not see.

### PR CI runs scoped package tests without package-wide coverage; ordinary main pushes run no package tests in `ci.yml`; nightly, manual and release runs enforce `98/98/98/95` coverage

> Guard: `scripts/ci-workflow.test.mjs`, weaker than the rule: workflow text and controlled shell
> fixtures, not a hosted Actions run.

### `mutation-db`'s whole files are packed by the committed `packages/db/mutation-costs.json`, not by bytes

> Guard: the cost-table cases in `scripts/mutation-shard.test.mjs`, weaker than their name:
> existence, shape and that every file named is still mutated, not freshness.

### `bundle-smoke` opens the built setup and customer menu pages in Chromium

> Guard: `scripts/bundle-smoke.test.mjs`, weaker than its name: reads workflow steps and real
> build-script declarations, not the builds or browser check.

### A migration can fail on a box with an earlier trigger naming what it changes, including in the body of a trigger on another table

> Guard: `scripts/migration-upgrade.test.ts`, weaker than its name: synthetic counted rows, not
> compared; today's trigger lists, not each historical boot's.


## An exported helper bundle must not activate the process entry

Share a startup helper through a separate module instead of importing its process entry.
In A950's built readiness library, importing `node-entry.ts` also brought its direct-entry check
into the bundle. Its `import.meta.url` then named the readiness file: executing that supposedly
inert library entered ordinary startup and wrote recovery state. The ahead check now lives in
`upgrade-schema-check.ts`, and the ordinary entry re-exports it.

`apps/server/src/boot.upgrade.test.ts` builds the real library, executes it with an invalid startup
environment, and requires no output or state files. It then invokes the exported checks against a
copied venue and packaged migrations. This guards this entry's packaging and invocation; it does
not qualify the container, a complete upgrade, a test sale or power loss.

## Root receipts moved on 2026-11-24

These excerpts are from `CLAUDE.md` at `ce8d3f6f1474733a701ab982996caa898d00b243`. The headings identify the original entries.

### CI scope overview

> Let the normal pre-push hook run the local checks once; scoped package tests run in PR CI; main pushes run quick checks; the nightly or manual full run enforces package coverage.

### Browser shard coverage

> Guard: the browser-merge case in `scripts/ci-workflow.test.mjs`, weaker than its name — reads text, not the Vitest config.

### Bounded Node setup

> Guard: `scripts/ci-workflow.test.mjs`, weaker than its name: reads workflow text.

### TypeScript compiler versions

> A package's `tsc` is version 7; the root resolves `typescript` to the version 6 API (binary `tsc6`).

### Name-filtered test runs

> A focused pass proves only those cases; CI supplies package-wide coverage.

### Released base images

The scheduled run of `image-apt-cache.yml` also checks the release GitHub marks Latest.
Until there is one, the job exits quietly. It reads the build records of the app, print
agent and tunnel and compares the recorded slim Node and Debian image digests with the
current digests under those same names. A digest identifies an image index across platforms.
A change alone tells you neither which platform changed nor whether it contains a security
fix. If only the tunnel appears, check the app and print agent too. Their Node tag
can stop changing when a new version comes out, leaving Debian fixes for the newer
version. The check misses packages installed separately by the Dockerfiles.

Look for **Waitron release base images changed** in GitHub issues. The job adds new
differences as comments, dated when it first reports them. Close the issue after a new
release. Closing it while a difference remains lets the next run open another issue.
The check builds and publishes nothing.
