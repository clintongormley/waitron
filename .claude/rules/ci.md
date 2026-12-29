---
paths:
  - ".github/**"
  - ".husky/**"
  - "scripts/**"
  - "deploy/**"
  - "bench/**"
  - "**/vitest*.config.ts"
  - "**/stryker*.json"
  - "**/stryker*.mjs"
---

# Rules for CI, the pre-push hook, workflows, deploy and bench

The root `CLAUDE.md`'s rules still apply. Paths below are written from the repository root; links
are relative to this file.

## From §2: The gate

- **`apps/server`'s shards are packed by the committed duration table, not Vitest's hash split.**
  Refresh it with `scripts/test-durations.mjs` when a shard drifts past 4 minutes. Guard:
  `scripts/vitest-duration-sequencer.test.mjs`, weaker than its name.
- **Every CI test job should finish in about 4 minutes** (owner, 2026-10-09 and 2026-10-11).
  Fix the cause, never cut a check. Guards, weaker than the rule: the reporter only warns;
  `scripts/ci-workflow.test.mjs` pins shard counts and 10-minute limits.
- **A browser package's shard coverage merges through `scripts/vitest-shard-coverage-merge.mjs`,
  never a plain `--merge-reports`**. Guard: the browser-merge case in
  `scripts/ci-workflow.test.mjs`, weaker than its name. Receipt:
  [ci-and-gates.md](../../docs/developers/ci-and-gates.md).
- **`bundle-smoke` builds dashboard, setup, till and customer menu. Chromium opens setup with
  intercepted server reads and opens customer menu with a published snapshot**; PRs whose scope is `documentation` or `root` skip it. Guard:
  `scripts/bundle-smoke.test.mjs`, weaker than its name.
  [Detail](../../docs/developers/ci-and-gates.md#built-applications-in-bundle-smoke).
- **Every Node bundle is built by `scripts/bundle-node.mjs`, which leaves sharp out; the box image
  copies sharp into `/app/node_modules`.** Guards: `scripts/deploy-image-env.test.ts` and bundle-smoke
  (weaker than their names), and image-smoke's sharp step.
- **Two pushes to `main` must never share a CI concurrency group; `publish-ui.yml`'s fixed group is
  the exception while it keeps `queue: max` and `cancel-in-progress: false` (#2526).** Check after a
  merge that its own run exists. Publishing asks `scripts/main-tag-guard.sh` before moving `:main`.
  Guards: `scripts/ci-workflow.test.mjs`, weaker than its name, and
  `scripts/main-tag-guard.test.mjs`.
  [Limits](../../docs/developers/ci-and-gates.md#two-pushes-to-main-must-never-share-a-concurrency-group).
- **A cheap job can still be the critical path.** Sort a run's jobs by duration before calling one
  cheap enough to leave ungated.
- **The GHA cache is a shared per-repository budget, evicted least-recently-used.** Name the entries
  a new exporter would compete with before adding it.
- **Every workflow job carries `timeout-minutes`; a reusable workflow's called jobs carry it.**
  Guard: `scripts/ci-workflow.test.mjs`, weaker than its name.
- **An apt-get in a workflow, `deploy/Dockerfile`, `deploy/waitron.sh` or the bench's CA probe image
  runs under an outer `timeout` and retries stalls and failures; so does `playwright install --with-deps`,
  and every `curl` in `deploy/Dockerfile` carries `--retry`, `--connect-timeout` and `--max-time`.**
  Guards: `scripts/ci-workflow.test.mjs` and `scripts/deploy-image-env.test.ts`, weaker than their names. `scripts/waitron-sh.test.mjs` runs waitron.sh's retries under stubs.
  `scripts/box/system/copy.sh` does the same for its downloads; its apt-get steps without internet run
  once, under a limit. `scripts/box/system/update.test.mjs` counts the three tries of its list download.
- **`deploy/waitron.sh`'s apt-get takes `</dev/null`**: `timeout` runs it outside the terminal's
  foreground group, where Linux stops it when it resets the terminal after dpkg. Cost: a reset run
  from a terminal sat after its apt-get finished until the 30-minute limit. Guard: the "gives
  apt-get /dev/null as its input" case in `scripts/waitron-sh.test.mjs`, weaker than the rule: the
  `apt_get` wrapper only.
  [Receipt](../../docs/developers/ci-and-gates.md#every-apt-wait-is-bounded).
- **Every workflow pnpm setup runs `scripts/ci-setup-pnpm.sh`: three attempts, each under `timeout`,
  then fail. Never use `pnpm/action-setup`.** Guards: `scripts/ci-workflow.test.mjs` (weaker than its name) and `scripts/ci-setup-pnpm.test.mjs`.
- **On GitHub's ubuntu-26.04 runners `timeout` is uutils', not GNU's, and its `-k` forced kill
  reaches the command alone, never its children; a script that relies on `-k` to stop a process tree
  looks for `gnutimeout` first.** Cost: root-guards failed on 26.04 runners. Guards: the "prefers
  gnutimeout" and "kills an attempt that ignores the polite stop" cases in `scripts/ci-setup-pnpm.test.mjs`, weaker than the
  rule. `scripts/ci-main-recovery.test.mjs` also checks ci-diff-paths'
  GNU preference and deadline arguments.
  [Receipt](../../docs/developers/ci-and-gates.md#every-pnpm-setup-is-bounded).
- **Every `actions/setup-node` has two bounded attempts; only a failed first attempt runs the retry,
  and a second failure fails the job.** Guard: `scripts/ci-workflow.test.mjs`, weaker than its name. Receipt: [ci-and-gates.md](../../docs/developers/ci-and-gates.md#every-node-setup-is-bounded).
- **Every `actions/checkout` uses a bounded first attempt with git's low-speed limit and
  `continue-on-error`, a leftover-git stop, then a failure-only second attempt.** Guard:
  `scripts/ci-workflow.test.mjs`, weaker than its name.
- **Every artifact download has two bounded attempts, clearing its partial directory before the
  second; only the first failure is tolerated.** Guard: the artifact-download cases in
  `scripts/ci-workflow.test.mjs`, weaker than their name. Receipt and limits: [ci-and-gates.md](../../docs/developers/ci-and-gates.md#every-artifact-download-is-bounded).
- **Every artifact upload has two bounded attempts; only a failed first attempt runs the retry,
  with `overwrite: true`, and a second failure fails the job.** Guard:
  `scripts/ci-workflow.test.mjs`, weaker than its name. Receipt: [ci-and-gates.md](../../docs/developers/ci-and-gates.md#every-artifact-upload-is-bounded).
- **The upgrade test uses `scratchParent()` from `scripts/scratch-dir.mjs` for its scratch directory.**
  It prefers `/dev/shm` when present. Nothing guards it.
- **CI's stream loop/pause tests and each `test-venue-service` shard set `TMPDIR=/dev/shm`, in CI only.**
  Guard: `scripts/ci-workflow.test.mjs`, weaker than its name.
- **The stream tests' CI job sets loopback's MTU to 1500 before they run, in CI only.** Guard:
  `scripts/ci-workflow.test.mjs`, weaker than its name. Receipt:
  [testing-guide.md](../../docs/developers/testing-guide.md#the-stream-tests-ci-job-gives-loopback-a-normal-networks-packet-size).

## From §4: Testing

- **Locate the unfinished package before diagnosing a silent shard as database contention.** A
  Vitest test timer does not bound a browser whose event loop has stopped; use an outer deadline,
  and never a retry as proof of repair. Browser shards use the diagnostic deadline wrapper; guard:
  `scripts/ci-workflow.test.mjs`, weaker than its name — reads text, never runs the deadline.
- **A recurrent stall needs a retained log and a snapshot of whatever it was waiting on.** Locate
  the stalled operation before assigning its cause to resource contention.
