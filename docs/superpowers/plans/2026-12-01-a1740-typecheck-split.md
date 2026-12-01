# A1740. Run the server typecheck alongside the rest of the workspace

On [30 November](https://github.com/clintongormley/waitron/actions/runs/46397150545/attempts/1)
and [1 December](https://github.com/clintongormley/waitron/actions/runs/46609735153/job/142512004548),
warm-cache jobs on GitHub's AMD EPYC 7763 completed the same 53 projects before reaching Server,
which then ran another 77–79 seconds up to the deadline. The compiler steps spent 182 and 172
seconds before Server. Four passing hosted comparisons took 161–203 seconds total, including
52–68 seconds in Server. In the 1 December failure, the next longest completed checks were Till
(27 s), fiscal-verifactu (26 s) and venue-service (23 s). Neither timeout showed swap or a memory
kill. The sequential schedule puts the longest check after a block that also slows down.

At the failing SHA on a four-CPU ARM Linux container with 16 GiB and the CI memory target, the
ordinary check passed in 78 seconds. Dropping package order moved Server to the first group and
passed in 77 seconds, while peak memory rose from 10.64 to 15.42 GiB. The documented hosted test
at the compiler's default memory setting used swap. Keep the 8 GiB hosted and 6 GiB disposable
targets. The ARM timing tests the ordering change, with hosted runtime still to measure.

## One pull request

- [ ] Start by adapting the existing guard in `scripts/ci-workflow.test.mjs`. Show the old job
  fails the complementary selector and routing assertions. Keep the compiler exit and hosted
  deadline assertions on both routes. Exercise a failed member through the existing aggregate.
- [ ] In `.github/workflows/ci.yml`, add two variations under `typecheck` with
  `strategy.fail-fast: false`. Use `pnpm -r --filter "$TYPECHECK_FILTER" --fail-if-no-match typecheck`.
  The `!@waitron/server` member keeps the visible name `typecheck`, its existing `-typecheck-1` label
  and route. The `@waitron/server` member is `typecheck (Server)` and always runs hosted. Keep the
  watchdog inventory's one disposable-capable member, the existing `code` gate and the `ci`
  dependency on the matrix. The jobs API check already accepts members with the `typecheck (`
  prefix. Reuse checkout, locked install, diagnostics and deadlines. The known job name and
  label stay valid for the Cloud runner controller, with no change in Cloud.
- [ ] Verify the actual pnpm member lists cover each current project once. Read both jobs and
  the required result on the PR and the main merge. A qualifying hosted comparison has clean
  incident and download records, checkout around ten seconds or less and each member below
  four minutes. Record the first five ordinary main runs with hosted measurements, including
  the results on the 7763 when it appears. Keep the 7763 comparison open until it has evidence.
- [ ] Update `docs/developers/ci-and-gates.md` and the CI section of `docs/backlog.md`. A1740 is
  tracked in the lane queue. Run the normal finish and landing checks.

Expect about 15 workflow lines and 50 guard lines plus short docs. Each code-selected run adds
one hosted checkout and install. The disposable allocation, compiler inputs and limits stay as
they are.
