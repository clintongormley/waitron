# A1824 UI mutation packing

The nightly UI mutation check should finish all 41 jobs and report a combined score of at least
90%. Aim for whole-file jobs of 45 minutes or less, leaving five minutes before the limit.

Run `47040256286` stopped job `144028051483` after 1,461 of 1,476 mutations and 21 individual
timeouts. Its score job received 40 of 41 reports. Running Stryker 10.1.1's instrumenter on the
files named in that job's log reproduced the 1,476 mutations. Row actions accounted for 674 and
the new menu placement file for 227. They land in the same whole-file job on current main too.
The older table gives row actions 2,211.6 seconds of weight and estimates menu placement from
file size. The last two available row-actions reports record 3,773.8 and 4,407.8 seconds of work
for 577 mutations. The failed job's missing report leaves its individual timeouts unattributed.

1. Repack with the existing whole-file assignment in `scripts/mutation-shard.mjs`. Refresh
   `packages/ui/mutation-costs.json` using the median of reported mutation durations per file
   from runs `46814756189`, `46888748669` and the 40 available reports from `47040256286`, as in
   `docs/developers/ci-and-gates.md`. Give row actions a provisional weight of 5,149 from the
   higher of its two recorded totals scaled by `674 / 577`. Seed menu placement at 1,734 using
   the same provisional cost per mutation and its count of 227. The three-run replay on
   `cdf3b4143a` lowers the largest estimated whole-file load from 8,553 to 5,605 summed seconds
   and puts row actions in its own job. CI will measure the elapsed time.
2. Compare the 41 outputs of `node scripts/mutation-shard.mjs ui <shard> 41` before and after.
   Expect the current layout to put the two files together. Expect the refreshed layout to
   separate them, keep every whole-file target once and preserve all 30 existing line ranges.
   Run the existing cost-table and workflow guards in `scripts/mutation-shard.test.mjs` and
   `scripts/ci-workflow.test.mjs`. Record the packing evidence in `docs/developers/ci-and-gates.md`.
   Expect about 120 changed weight rows, 10 lines of developer notes and zero product or test lines.
3. After the reviewed PR lands, run `gh workflow run mutation.yml --ref main -f packages=ui`.
   Read the exact head, 41 job results, slowest whole-file job and combined score. A missing
   report or a whole-file job above 45 minutes needs investigation before calling the margin
   demonstrated. Apply the campaign's GitHub incident and checkout checks before using CI timings.

The change is limited to weight data and its documentation. The workflow retains the current
matrix, mutation targets, tests, timeout and aggregate score floor.
