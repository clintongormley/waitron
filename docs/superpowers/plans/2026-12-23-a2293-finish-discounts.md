# A2293 — Keep the paid price when Finish table cancels a dish

## Reuse search

I searched for `regroupBills`, `frozenLinesOf`, `discountSpecLine`, `refundHandoff` and
`getAnimations` in the server, orders-sales and till. Use the existing removal and closing
correction, the set-menu venue and signed-in `specTillApp`, and the animation wait from
`till-app-cancel-sheet.test.ts`. Keep the till's `cancelRefundShare` and the existing payment flow.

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
   both together and €3.33 off the bill. Include a discount on an individual dish.
2. In `apps/server/src/line-cancel.ts` and `working-order-removal.ts`, leave the other lines at
   their paid prices when Finish removes a separate dish from a reopened bill. Bypass only
   the unnecessary regrouping for that removal, including grouped portions. Keep normal
   regrouping when removing a menu member or editing an unpaid order. Check those controls
   in `set-menu-regroup-paths.test.ts` and run `finish-party-service.test.ts`.
3. In the till's `till-app-parties-closing.test.ts`, check the sheet's selected total and refund
   handoff against the same paid share. In `widgets/finish-table-dialog.a11y.test.ts`, wait
   for the sheet to finish opening before the colour check (watcher 22 December 23:57).
   Run both files and the lane's unchanged fiscal and menu checks. The owner lands this PR.

One PR, about 25 product and 190 test lines.

Land-check:
product: 5-40
tests: 140-230
files:
- apps/server/src/line-cancel.ts
- apps/server/src/working-order-removal.ts
- apps/server/src/finish-party-discounts.test.ts
- apps/till/src/till-app-parties-closing.test.ts
- apps/till/src/widgets/finish-table-dialog.a11y.test.ts
- docs/superpowers/plans/2026-12-23-a2293-finish-discounts.md
