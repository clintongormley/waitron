# A1515-6 · Sell set menus at the eat-in Counter

Staff can add dishes from any folder on an eat-in Counter order, park or send it, and take the
best set-menu price the box finds. The English and Spanish guides cover publishing and selling
set menus. Both Madrid demo lunch menus still publish and work with automatic pricing.
[A1515-4](https://github.com/clintongormley/waitron/pull/5177) is on main. Before building, the watcher
must settle [design §8’s open owner decision](../specs/2026-11-24-set-menus-automatic-grouping-design.md#8-where-set-menus-can-be-sold)
and clear this plan. The owner lands the PR after the two Claude run-it reads and green CI, as for A1515-1.

1. In `apps/server/src/till-api.set-menus.test.ts`, cover eat-in Park, Pay, another sent round and
   preflight with the existing €4.00 fixture. Require the saved covered dish and set-menu line,
   the payment total and the issued sale. Preserve the stored dining choice on held orders and the
   refusal from a zone fixed to the other dining choice. Run these cases against the base first.
2. In `apps/server/src`, remove `isSetMenuBill`, `isSetMenuBillRow`, `refuseUnlessSetMenuBill` and
   `hasDraftSetMenuLines` from `set-menu-bill.ts`. Every bill can now link published offers and
   group its recorded copies through `set-menu-links.ts` and `set-menu-regroup.ts`, including
   `takesSetMenus` for discounts. Drop the seating refusals in `working-order-pricing.ts`,
   `order-drafts.ts`, `working-order-transfer.ts`, `move-bill.ts` and `order-dining.ts`. Drop the
   pricing-only row argument from `working-order-open.ts`, `till-menu-routes.ts` and other callers.
   Keep the fresh preflight's dining-policy validation in `till-menu-routes.ts` and preserve the
   offer, bill edit and service checks. Cut both retired codes from Server and Till and run
   `scripts/alert-codes.test.ts` and `scripts/errors-reachable.test.ts`.
3. A move or dining switch keeps its saved copies and prices. Drop the old late-linking branches,
   `linkSetMenusForHeldDishes`, the automatic issuance hook for `/api/bills/:id/move`, and its
   now-unused result fields and Till consumers. Keep the dish-move route’s issuance path.
   In `set-menu-dining-switch.test.ts` pin an eat-in order that already groups, then switch or
   seat it after a new offer goes on sale. In `set-menu-bill-split.test.ts` pin the move to Counter
   with a saved group and the move with an open draft. Update the old refusals in
   `set-menu-bill.test.ts`, `set-menu-links.test.ts`, `set-menu-drafts.test.ts`,
   `set-menu-bill-moves.test.ts`, `set-menu-regroup-moves.test.ts` and Till `i18n/codes.test.ts`.
   Keep the existing saved-row assertions and check the new copies and prices where those change.
   Use `bill-discounts-give.dishes.test.ts` for an eat-in Counter dish-discount preview.
4. In `apps/till/src/till-app-set-menus.test.ts`, start on Eat here, open a folder, tap its dish and
   assert the basket accepts the recorded offer. Watch the test fail first. Remove the dining checks
   in `screens/till-counter-screen.ts` and `state/till-menu-offers.ts`, and the takeaway-only reload
   after switching dining. Use the existing basket and Pay views and check them at both widths.
5. Update the Counter set-menu instructions in `apps/server/src/guide/{en,es}/table-service.md`
   and the lunch demo example in both `products.md` guides. Run `guide-content.test.ts`. Read the
   two real published copies in `scripts/demo-seed/seed-set-menus.test.ts` and price the existing
   example through `groupSetMenus` using its published dishes, offers and supplements. Verify the
   cheapest total against the published prices. Adjust the demo data only if the check shows it
   needs a change. Update `docs/backlog/menu.md` and the earlier server plan’s dated decision pointer.

Budget about 180 changed production lines, 220 test lines and 15 guide lines. Run every affected
Server and Till suite and the unchanged `write-path.e2e` and `inmutabilidad` suites before review.
