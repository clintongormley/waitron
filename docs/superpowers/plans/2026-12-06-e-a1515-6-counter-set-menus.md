# A1515-6 · Sell set menus at the eat-in Counter

Staff can add dishes from any folder on an eat-in Counter order, park or send it, and take the
best set-menu price the box finds. The English and Spanish guides show how to publish a set menu
and sell it. Both Madrid demo lunch menus still publish and price correctly.
[Design §§8–9 and piece 6](../specs/2026-11-24-set-menus-automatic-grouping-design.md#the-pieces-for-planning).
A1515-4 is on main at `ac69c94490` (#5177). Use the A1515-1 approval and landing path in Lane E’s queue.

1. In `apps/server/src/till-api.set-menus.test.ts`, extend the existing takeaway cases to cover eat-in
   Park and Pay, a sent round and the preflight check before Pay or Send. Require the existing €4.00
   grouping with its saved covered dish and set-menu line. In `set-menu-links.test.ts`, require an
   ordinary offer for a dish listed in a set menu to record the copy on an eat-in Counter order too.
   In `set-menu-dining-switch.test.ts` and `set-menu-bill-split.test.ts`, require the saved grouping
   to survive switching an unsent order to Eat here or moving a bill from a table to Counter.
   Update the existing named refusal assertions for draft saves and dish moves to assert saved
   dishes, copies and prices. Run the changed cases and watch the old seating refusals fail them.
2. Reuse the published-offer lookup, recorded copies and existing grouping in `set-menu-bill.ts`,
   `set-menu-links.ts` and `set-menu-regroup.ts`. Remove the seating checks in `working-order-pricing.ts`
   and `order-drafts.ts`, the pricing-only row argument and its callers in `working-order-open.ts`
   and `till-menu-routes.ts`, and the seating and dining restrictions in `working-order-transfer.ts`,
   `move-bill.ts` and `order-dining.ts`. Drop the old switch and seating branches that linked dishes
   only when they first became eligible. Keep the existing offer, bill edit and service checks.
   Retire the two unused refusal codes from `errors.ts`, `till-api-errors.ts` and Till `i18n/codes.ts`.
3. In `apps/till/src/till-app-set-menus.test.ts`, start on Eat here, open a folder, tap its dish and
   verify the basket accepts the recorded offer. Watch the test fail first. Remove the dining checks
   in `screens/till-counter-screen.ts` and `state/till-menu-offers.ts`. Use the existing basket and
   payment views. Check both dining choices and review the Counter at phone and desktop widths.
4. Rewrite the Set menus sections of `apps/server/src/guide/{en,es}/{products,table-service}.md`.
   On both Counters, staff can add dishes from any folder and check the grouped price in Pay. Run
   `guide-content.test.ts` and `scripts/demo-seed/seed-set-menus.test.ts` in Server. Keep the demo
   data if those two real published copies and their existing price example pass. Update
   `docs/backlog/menu.md` and give the earlier server plan a dated pointer for the retired refusals.

Budget about 100 changed production lines, 150 test lines and 60 guide lines. The existing set-menu
calculation, kitchen lines and invoice issuance stay in place. Run the affected Server and Till
files, the retired-code guard and the unedited fiscal cases before the full branch review.
