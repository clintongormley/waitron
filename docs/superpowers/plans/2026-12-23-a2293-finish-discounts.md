# A2293 — Keep the paid price when Finish table cancels a dish

_24 December 2026 (A2350): on a bill with a set menu, Finish table now gives back what cancelling
before paying saves, so Water with €3.33 off gives back €2.00, not its paid share of €1.68._

_25 December 2026 (A2361): the same now holds on any bill with a discount on a dish that still costs something._

This covers standalone dishes through Finish and extras through the adjustment routes on paid bills.
Cancelling a dish inside the Daily can still
give a different amount or fail, and printed unpaid bills remain outside this fix.
A2294 covers menu dishes. A2295 covers discounts lost when adding dishes.

## Reuse search

I searched for `regroupBills`, `frozenLinesOf`, `discountSpecLine`, `refundHandoff` and
`getAnimations` in the server, orders-sales and till. Use the existing removal and closing
correction, the set-menu venue and signed-in `specTillApp`, and `slidIn` and `slideOf` from
`packages/ui/src/test-helpers.ts`. Keep the till's `cancelRefundShare` and the existing payment flow.

## Result and scope

When staff cancel an unserved Water on a paid table, the amount offered, the reduction on the
corrected receipt and the money available to give back must agree. Finish already reopens the
bill, removes the dish and closes it again. At payment, `bill-discounts-crystallise.ts` writes
discounts into prices and deletes pending discounts. Rebuilding the untouched Daily from its
menu price then restores €19 instead of €17.10 or €17.67 in the two single-percentage cases.

**Current design** — DESIGN.md lines 2015–2027, c7, c7b and c11 approved 8 December,
and the Finish table sheet in #6856. **Pieces used** — keep the choices, amounts and button in
`apps/till/src/widgets/finish-table-dialog.ts` and the preview in `screens/finish-table.ts`.
No change to the design, refund permissions, payment routes, tax records already issued or
the separate split-bill fault in Lane L's plan.

## Work and checks

1. Run `pnpm --filter @waitron/server exec vitest run src/finish-party-discounts.test.ts --maxWorkers=2`.
   POST to Finish after paying for Soup and Sirloin in a Daily plus Water. Check the original
   receipt's correction and the returned overpayment for 10% off the Daily, 7% off the bill,
   both together and €3.33 off the bill. Put 10% or €0.20 off Water itself through
   the adjustments route and expect €1.80. Read the actual cancellation quote before Finish.
   Require success and compare the paid share, the returned amount and the receipt reduction.
   The two observed 500s coincide with the €19 menu price exceeding the original payment
   (€17.67 or €17.76). Confirm the exception in the diagnostic before attributing it to that.
2. In `apps/server/src/working-order-removal.ts`, check the removed rows before
   `deleteDishes` clears membership. For a settled bill reopened for editing, skip the
   regroup after a whole or partial removal when no removed row is itself a menu or a menu dish.
   Use the open reopening's status before reopening. Apply this to single and grouped
   removals without a Finish flag and to the adjustment preview (watcher 00:22).
   Test one Water served out of two and preview against saved cancellation. Keep regrouping
   for menu members and unpaid orders. Check the existing partial Hake case in
   `set-menu-regroup-paths.test.ts` and `finish-party-service.test.ts`.
3. Run the existing till `till-app-parties-closing.test.ts` and `widgets/finish-table-dialog.test.ts`
   cases for the chosen total and handoff. Check #6856 with the same quoted paid share.
   In `widgets/finish-table-dialog.a11y.test.ts`, if still needed, wait for the sheet animation
   before checking colours on opening and any reopening (watcher 22 December 23:57).
   Run that file and the lane's unchanged fiscal and menu checks. The owner lands this PR.

4. The watcher cleared extras on 23 December at 00:52. Test Bread on both a separate
   Soup and a Soup in the Daily, grouped Water, a menu dish and a second reopening.
   Record the known wrong reduction on a printed unpaid bill without changing it.

One PR, about 30 product and 280 test lines.

Land-check:
product: 5-45
tests: 140-310
files:
- apps/server/src/working-order-removal.ts
- apps/server/src/finish-party-discounts.test.ts
- apps/server/src/set-menu-regroup-paths.test.ts
- apps/till/src/widgets/finish-table-dialog.a11y.test.ts
- docs/superpowers/plans/2026-12-23-a2293-finish-discounts.md
