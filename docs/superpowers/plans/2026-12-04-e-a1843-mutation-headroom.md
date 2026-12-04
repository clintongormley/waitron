# Lane E A1843 mutation headroom

The 4 December nightly cancelled db 4 and ui-core 4 at 25 minutes and ui 35 at 50 minutes. Its slowest completed jobs took 22m15s, 12m58s and 45m58s respectively. Db 2 with `sales.ts` finished in 19m, and ui 32 with `wt-row-actions.ts` took 45m35s. On 3 December, ui 32 hit 50 minutes and ui-core 4 with the previous `wt-input.ts` finished in 20m13s. Both runs had slow checkouts (37s and 13s at worst), so these are observations of the failed runs. Get a fresh, healthy timing measurement before landing. [3 December](https://github.com/clintongormley/waitron/actions/runs/47040256286), [4 December](https://github.com/clintongormley/waitron/actions/runs/47271291162).

Refresh the three `packages/{db,ui-core,ui}/mutation-costs.json` tables using the 31 db, 7 ui-core and 80 ui reports from the two nightlies. Use `scripts/mutation-costs.mjs` as provided for db. For both browser packages, sum reported tested durations per whole file per run, excluding the existing four untested statuses, then take the median across the available runs. Keep the existing byte fallback for files with no sample. The lone prior ui weight kept in the provisional simulation can fall back to bytes or be replaced by a complete report. The 4 December input shard has no report and `wt-input.ts` changed between runs, so its estimate needs the hosted check. [Existing refresh recipes](../../developers/ci-and-gates.md#dbs-mutation-shards-are-packed-by-estimated-cost).

| Package | Jobs before → after | Weight of old jobs that timed out | New largest mixed job / lone file |
| --- | ---: | ---: | ---: |
| db | 16 → 18 | 955 | 658 / 779 |
| ui-core | 4 → 6 | 2559 | 961 / 1207 |
| ui | 41 → 44 | 9567 (3 Dec), 5392 (4 Dec) | 4201 / 7486 |

These weights rank work rather than predict elapsed minutes. Db 4's log stops at 693/694 without naming the last mutant. Ui 35 reports 84 static mutants. If a lone file or existing range still takes too long, save the job and identify the slow work before changing any range. Send any range change back to the watcher with evidence that the full mutation selection is preserved.

Change three matrix counts in `.github/workflows/mutation.yml` and the matching expectations in `scripts/ci-workflow.test.mjs`. Update the current counts and browser refresh recipe in `docs/developers/ci-and-gates.md`. Expect about 20 hand-edited lines plus the three generated tables. Keep the deadlines, 90 floor and all current targets, including the 30 UI ranges. Run `pnpm exec vitest run scripts/mutation-shard.test.mjs scripts/ci-workflow.test.mjs` and compare the old and new target lists for equal, non-empty coverage.

Dispatch `mutation.yml` with `-f packages=ui,ui-core,db` on the feature branch and check its SHA. Every selected job and all three aggregates must pass, with the slowest jobs at or below 23/23/48 minutes for db/ui-core/ui. Report elapsed time and fraction of the limit. Check incident history, the logs for HTTP 5xx downloads and checkout durations per the lane rule. After landing, run the same check on `main` and verify its head contains the same packing. One diagnostic and one fix per failed measurement.
