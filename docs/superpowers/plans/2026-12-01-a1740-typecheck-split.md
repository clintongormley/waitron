# A1740. Run the server typecheck alongside the rest of the workspace

On [30 November](https://github.com/clintongormley/waitron/actions/runs/46397150545/attempts/1)
and [1 December](https://github.com/clintongormley/waitron/actions/runs/46609735153/job/142512004548),
warm-cache jobs on GitHub's AMD EPYC 7763 completed the same 53 projects before reaching Server,
which then ran another 77–79 seconds up to the deadline. The compiler steps spent 182 and 172
seconds before Server. Four passing hosted comparisons took 161–203 seconds total, including
52–68 seconds in Server. In the 1 December failure, the next longest completed checks were Till
(27 s), fiscal-verifactu (26 s) and venue-service (23 s). Neither timeout showed swap or a memory
kill. Dependency order puts the longest check after a block that also slows down.

At the failing SHA on a four-CPU ARM Linux container with 16 GiB and the CI memory target, the
ordinary check passed in 78 seconds. Dropping package order moved Server to the first group and
passed in 77 seconds, while peak memory rose from 10.64 to 15.42 GiB. The documented hosted test
at the compiler's default memory setting used swap. Keep the 8 GiB hosted and 6 GiB disposable
targets. Keep plain typechecks under [the A1448 decision](../../backlog/ci.md#decisions-and-deliberate-limits).
The ARM timing tests the ordering change. The two main failures are the timing controls.

## One pull request

- [ ] In `scripts/ci-workflow.test.mjs`, make the existing guard fail against the single job.
  Assert the two exact filter commands, direct and wrapped exit statuses and hosted deadline.
  Check the name and labels with the planner on and off and on both rerun routes. Exercise a
  failed member through the existing aggregate.
- [ ] In `.github/workflows/ci.yml`, add `matrix.shard: [1, 2]` with `strategy.fail-fast: false`.
  Shard 1 is exactly `typecheck` and uses `!@waitron/server`. Shard 2 is `typecheck (Server)` and
  uses `@waitron/server`. Gate the existing self-hosted expression first on shard 1, so only
  that shard can claim the existing `-typecheck-1` label. Run
  `pnpm -r --filter "$TYPECHECK_FILTER" --fail-if-no-match typecheck` in the shared step.
  Keep the watchdog's one disposable-capable member, the `code` gate and the `ci` dependency.
  The jobs API check already accepts `typecheck (`. Reuse checkout, locked install, diagnostics
  and deadlines. The Cloud controller already accepts the remaining routed name and label.
- [ ] Compare the actual compiler runs with the unfiltered workspace. Together the job logs
  must show every current package once, with the root script absent. Check the PR and merge CI
  on their exact SHAs. If the root-only PR skips typechecks, run the workflow on the same
  branch head by hand, then sample ordinary code-selected main runs after landing. Record the
  first five ordinary main runs with hosted measurements. Compare timings only in a clean incident window, with no
  download 5xx and checkout around ten seconds or less. Each hosted job must finish under
  four minutes, and on a 7763 the non-Server compiler step must finish within 190 seconds.
  If a qualifying run misses either bar, record its slow step and return to the watcher.
  If the five-run sample has no 7763 result within two working days, report the sample and close
  A1740 as the watcher cleared on 1 December at 11:26.
- [ ] Update `docs/developers/ci-and-gates.md` and the CI section of `docs/backlog.md`. A1740 is
  tracked in the lane queue. Run the normal finish and landing checks.

Expect about 15 workflow lines and 50 guard lines plus short docs. Each code-selected run adds
one hosted checkout and install. The disposable allocation, compiler inputs and limits stay as
they are.
