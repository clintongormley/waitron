# A1691 Keep unticketed bill history out of live kitchen reads

Keep Counter waiting, the pass board and station queues fast as paid bills with no tickets
accumulate. Counter handover refuses without a ticket and Finish table stamps only ticketed
bills. Keep the stamp for handover. Cancellations and credits still use it to identify served
dishes. Claude reviewed the first plan and proposed the ticket writer. The watcher chose it
in Lane E questions.md at 09:13 CET, 30 November 2026, subject to checking transfers.

## Build and check

1. Run red in `history-read-plans.test.ts`: an unticketed paid bill must leave the bill IDs
   visited by the kitchen reads, and the settled Counter candidate must use the tightened
   index. Use the existing SQL observer for the pass and station and preserve their results.
   Keep the Counter no-ticket handover refusal and the placed-before-payment case. Extend
   `party-bill-actions.test.ts` where a paid check gets its first ticket on Fire. Use the
   split of a sent dish to check the old and new bills, and check last-ticket removal in a
   DB test that exercises ticket deletion and cascading line removal.
2. In `packages/db/src/schema/orders.ts` and `packages/db/triggers/core.sql`, add a
   default-false flag for whether any ticket item belongs to the bill. Ticket insertion adds
   it, and direct deletion clears it when the bill has no tickets left. A line deletion
   cascades to the ticket after the parent line is gone, so recalculate using the deleted
   line's bill ID. A whole transfer changes `working_order_lines.working_order_id` in place
   (`working-order-transfer.ts`), so credit the destination and check the source for remaining
   tickets. A partial transfer creates a new ticket through the existing insert path.
   Preserve the settled-row restrictions and permit only the derived flag by itself. Keep
   the emergency return's new pending-refund bill unticketed because it copies no lines or
   tickets. Update the demo seed baseline expectation from the captured ticket and line rows.
3. Add the literal flag predicate to the partial index and its readers in
   `kitchen-ticket-state.ts` and `working-order-counter.ts`. Keep placed Counter bills on the
   status index. Payments and Finish table keep their existing writes. Run the red cases
   again with the surrounding handover, kitchen release and cancellation tests.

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
