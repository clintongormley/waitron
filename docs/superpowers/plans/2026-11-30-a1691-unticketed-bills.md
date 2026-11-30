# A1691 Keep unticketed bill history out of live kitchen reads

Keep Counter waiting, the pass board and station queues fast as paid bills with no kitchen
tickets accumulate. Keep `collectedAt` for handover and the existing unpaid-departure stop.
Counter's handover refuses a bill with no ticket. Finish table also stamps only bills with
tickets. An empty timestamp therefore leaves those old bills in `working_orders_uncollected_idx`.
A false handover would affect the served-dish checks for cancellations and credits, order
counts.

## Build and check

1. Extend the no-station case in `apps/server/src/counter-handover.test.ts` to check that the
   paid bill leaves the index while its handover stamp stays empty and `ticket.not_fired`
   still answers. Cover a newly issued and an already issued bill using the existing cash
   helpers. In `party-close.test.ts`, check an unticketed paid bill stays eligible while its
   party is open and leaves on Finish table. Use `onUncollectedBill` to check membership.
   Run red before the change. Keep the existing ticketed and placed Counter cases.
2. Add a default-false `closedWithoutKitchenTicket` flag in `packages/db/src/schema/orders.ts`.
   After either existing settlement update, flag an unticketed bill when it has no open
   party. Use bill-keyed line and ticket lookups. This covers a departed bill paid later.
   Flag unticketed table bills in `party-close.ts` when `handOverFinishedBills` runs.
   Keep an open table's bills eligible so Fire can create a held extra's first ticket.
   Set the flag for settled demo seed bills and update `seed.madrid-baseline.test.ts`.
   In `packages/db/triggers/core.sql`, allow the flag's one-way settled change with other
   protected fields sealed. Keep the handover write separate and preserve the flag in
   other transitions. `orders.transition.test.ts` covers the flag write, reversal, an
   attempt combined with a handover stamp or a protected field, and use on unsettled bills.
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
the PR with **Needs a venue reset**. List Counter waiting and settlement’s ticket lookup
under `Sale-path read changed:`.
The pre-live reset clears existing rows.

The watcher is deciding whether the ticket writer can maintain the index more simply.
The estimates of 65 product and 55 test lines before review need updating once it chooses.
