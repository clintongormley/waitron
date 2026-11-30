# A1691 Keep unticketed bill history out of live kitchen reads

Keep Counter waiting, the pass board and station queues fast as paid bills with no kitchen
tickets accumulate. Keep `collectedAt` for handover and the existing unpaid-departure stop.
Counter's handover refuses a bill with no ticket. Finish table also stamps only bills with
tickets. An empty timestamp therefore leaves those old bills in `working_orders_uncollected_idx`.
A false handover would affect the served-dish checks for cancellations and credits, order
counts and overdue reporting.

## Build and check

1. Extend the no-station case in `apps/server/src/counter-handover.test.ts` to check that the
   paid bill leaves the index while its handover stamp stays empty and `ticket.not_fired`
   still answers. Cover a newly issued and an already issued bill using the existing cash
   helpers. In `party-close.test.ts`, check an unticketed paid bill stays eligible while its
   party is open and leaves on Finish table. Use `onUncollectedBill` to check membership.
   Run red before the change. Keep the existing ticketed and placed Counter cases.
2. Add a default-false `closedWithoutKitchenTicket` flag in `packages/db/src/schema/orders.ts`.
   In `till-sale.ts`, share the settlement update with `bill-payment-settlement.ts`. Set the
   flag for a counter bill when no ticket exists after payment dispatch, using a bill-keyed
   line-to-ticket lookup. Set it on the same update in the demo seed, whose historical bills
   have no tickets. In `party-close.ts`, have `handOverFinishedBills` set the flag for settled
   unticketed bills as their party closes. Keep the existing stamp for ticketed bills. Reuse
   the settled handover branch in `packages/db/triggers/core.sql` to allow the flag's one-way
   change with the other protected fields sealed. A paid table may still release a held
   No preparation line that gives an extra its first ticket. Its open party keeps it eligible.
3. Add the literal false predicate to the existing index and to its two readers in
   `kitchen-ticket-state.ts` and the settled branch of `working-order-counter.ts`. Keep
   the placed branch and its handover behavior. Update the index assertion and control in
   `history-read-plans.test.ts`. Keep its results checks for all three reads. Run green with
   the named tests, `split-off-extras.release.test.ts`, `party-bill-actions.test.ts`,
   `deferred-close.test.ts` and `unpaid-departure-kitchen.test.ts`. Preserve refunds, invoicing
   and existing handover responses. Review the new permitted database write separately.

## Measure and ship

Replay before and after product SQL and binds in `node:26-slim` with 90,000 historical bills,
10% and 30% unticketed, and live ticketed rows. Keep a placed bill handed over before payment.
Capture full query plans, median of 15 warm runs per statement and identical live results.
Record Node, SQLite and STAT4, with no planner statistics. Reuse the A1688 and A1690 replay
fixtures. Record the three reads' timings with the PR and link them from the existing query
plans bundle while keeping its open items. [A1690 replay](2026-11-30-a1690-counter-waiting-history.md)

Run `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Compare both
protection lists and account for the flag, predicate and allowed transition. Run the four
schema guards in CLAUDE.md §3 and the unedited fiscal golden and immutability tests. Open
the PR with **Needs a venue reset** and list any sale-path read under `Sale-path read changed:`.
The pre-live reset clears existing rows.

About 65 product and 55 test lines, plus the regenerated starting migration.
