# A1027. Refresh the nine-group Till timing table

The watcher asked on 5 December at 18:41 CET for one follow-up to [#5278](https://github.com/clintongormley/waitron/pull/5278). Give CI measured weights for the current Till test files and qualify the resulting nine groups once. All nine jobs and their coverage merge must pass, along with required PR checks on the same head.

## Qualification limit

On 6 December at 00:26 CET, the watcher cleared a 330-second total job-time limit for Groups 2–9. Group 1 is exempt from that limit because splitting `src/till-app.test.ts` belongs to Lane F’s A1870. All nine groups still have to pass with their existing test-step deadlines.

## Refresh the weights

- [ ] Use the nine retained, coverage-on Till logs from [run 47547077115](https://github.com/clintongormley/waitron/actions/runs/47547077115). The [timing receipt](https://github.com/clintongormley/waitron/pull/5278#issuecomment-7442364310) records the source health checks and `bill-pay-dialog.cash.test.ts` at 40.5 seconds against its 6.5-second estimate. The watcher cleared this single-run exception to the usual six-run median.
- [ ] Save the prior `apps/till/test-durations.json` with `git show <base>:apps/till/test-durations.json`. Record the base SHA from the branch. Run `node scripts/test-durations.mjs <scratch>/measured.json <nine logs>` in the checkout, using a scratch directory from `mktemp -d`. With the existing Server refresh’s `jq` merge pattern, let measured rows override prior rows and filter to `pnpm exec vitest list --filesOnly --json` from `apps/till`. Keep the sequencer fallback where neither table has a row. Check measured and retained row counts and the cash test’s 40.5-second entry. Use `balancedShards` from `scripts/vitest-duration-sequencer.mjs` with both tables and the same discovered paths to record where the long file goes and measure the remaining estimated work in its group.
- [ ] In `docs/developers/ci-and-gates.md`, record who cleared the single-run refresh, the source, reproduction commands, file counts and fallback count. Date the earlier table descriptions in “The Till’s nine CI groups” and the A1870 note under “Package duration tables”. One run gives current weights and a timing result on one head. The investigation entry in `docs/backlog/ci.md` was removed with #5278. Keep the nine groups, tracing, deadlines, workers and coverage merge. The separate long-file split stays with A1870.
- [ ] Run `pnpm exec vitest run scripts/vitest-duration-sequencer.test.mjs` to check assignment of each project/file pair, plus the existing lane gates in `packages/fiscal-verifactu/src/{write-path.e2e,inmutabilidad}.test.ts`, `apps/server/src/till-api.sell-published.test.ts` and `apps/till/src/till-app-menu-refresh.test.ts` through their package Vitest commands. The refresh adds zero implementation and test lines. Expect up to about 810 generated rows on each side of the diff and about 15 changed guide lines.

## Qualify one head

- [ ] Use the normal branch review, push hook and PR CI. Dispatch `gh workflow run ci.yml --ref fix/h-a1027-till-timing-refresh` for the reviewed head. Record each Till job’s elapsed time from `started_at` to `completed_at`, its test-step duration and the coverage merge’s file and test counts. Apply the existing GitHub incident, checkout and download checks. Record the results in the PR thread on the qualified head.
- [ ] Groups 2–9 must each finish in 330 seconds or less. If any exceeds that limit, a Till job or its coverage merge fails, or the timing run is unqualified, record the group or infrastructure cause and leave A1027 open for the watcher’s decision. A separate failure elsewhere in full CI goes through the lane’s CI failure rule. The watcher asked for one timing round.
