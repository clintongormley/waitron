# A1691 Keep unticketed bill history out of live kitchen reads

Keep Counter waiting, the pass board and station queues fast as paid bills with no tickets
accumulate. Counter handover refuses without a ticket and Finish table stamps only ticketed
bills. Keep the stamp for handover. Cancellations and credits still use it to identify served
dishes. Claude reviewed the first plan and proposed the ticket writer. The watcher chose it
in Lane E questions.md at 09:13 CET, 30 November 2026. At 09:26 CET the watcher
confirmed that the last ticket moving or being cancelled takes the bill out of the index.

## Build and check

1. Add failing tests in `history-read-plans.test.ts`. The kitchen reads skip an unticketed
   paid bill, and Counter waiting uses the index to find settled candidates. Use the existing SQL observer for the pass and station and preserve their results.
   Keep the Counter no-ticket refusal and the placed-before-payment case. Check the split of
   a sent dish in `party-bill-actions.test.ts`. In `orders.transition.test.ts`, add the first
   ticket after settlement and remove the last ticket directly or through line deletion.
2. In `packages/db/src/schema/orders.ts` and `packages/db/triggers/core.sql`, add a
   default-false flag for whether any ticket item belongs to the bill. Ticket insertion adds
   it, and direct deletion clears it when the bill has no tickets left. A line deletion
   cascades to the ticket after the parent line is gone, so recalculate using the deleted
   line's bill ID. A whole transfer changes `working_order_lines.working_order_id` in place
   (`working-order-transfer.ts`), so credit the destination and check the source for remaining
   tickets. Splitting part of a line within its bill creates any new ticket through the
   existing insert path.
   Preserve the settled-row restrictions and permit only the derived flag by itself. Keep
   the emergency return's new pending-refund bill unticketed by resetting its flag when
   inserting the copy, which carries no lines or tickets. Update the demo seed baseline
   expectation from the captured ticket and line rows.
3. Add the literal flag predicate to the partial index and its readers in
   `kitchen-ticket-state.ts` and `working-order-counter.ts`. Keep placed Counter bills on the
   status index. Payments and Finish table keep their existing writes. Keep the index on the
   floor pending-delivery query, which also requires a ticket. Run the red cases again with
   the surrounding handover, kitchen release and cancellation tests.

## Measure and ship

Measure the exact before and after SQL and binds for Counter waiting, the pass board and
station queues. Reuse the [A1690 replay](2026-11-30-a1690-counter-waiting-history.md) on
`node:26-slim` with 90,000 historical bills and 10% and 30% unticketed. Require equal rows,
the intended indexed paths and a lower median at both shares before calling it faster. Use
15 warmed executions per statement, without planner statistics. Record the results here and
link them from the query-plan backlog bundle, keeping its open entries.

Regenerate the core baseline with `pnpm --filter @waitron/server migration-baseline rebuild
--set core`. Compare both protection lists and account for the differences. Run the four
schema guards in CLAUDE.md §3 and the unedited golden write-path and immutability tests.
Open the PR with **Needs a venue reset**. List Counter waiting under
`Sale-path read changed:`. Leave old venue rows to the pre-live reset.

Estimate about 90 product lines and 75 test lines, plus generated schema and these notes.

## One-year replay

The box image ran Node 26.13.1 and SQLite 3.54.1 on Linux arm64, with STAT4 off and no
planner statistics. Each median is from 15 prepared statement executions on the same
90,000-bill fixture before and after the change. Both versions returned equal rows,
including Counter bills handed over before payment.

| Statement | 10% unticketed, before → after | 30% unticketed, before → after |
| --- | ---: | ---: |
| Counter waiting | 11.78 → 0.09 ms | 26.61 → 0.07 ms |
| Pass board discovery | 24.40 → 0.10 ms | 56.24 → 0.08 ms |
| Station queue dishes | 35.45 → 0.13 ms | 80.01 → 0.11 ms |

All three now walk the ticketed subset of the uncollected index. The Counter statement
also drops its per-bill ticket probe. The pass and station statements retain their indexed
line and ticket lookups. These timings cover the statements in the box image.
