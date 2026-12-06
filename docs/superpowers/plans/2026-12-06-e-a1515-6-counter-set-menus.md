# A1515-6 · Sell set menus in both dining choices at the Counter

Staff can add dishes from any folder on an eat-in or takeaway Counter order, park or send it, and
take the best set-menu price the box finds. The English and Spanish guides cover publishing and selling
set menus. Both Madrid demo lunch menus still publish and work with automatic pricing.
[A1515-4](https://github.com/clintongormley/waitron/pull/5177) is on main. Before building, the watcher
must settle [design §8’s open owner decision](../specs/2026-11-24-set-menus-automatic-grouping-design.md#8-where-set-menus-can-be-sold)
and clear this plan. The owner lands the PR after the two Claude run-it reads and green CI, as for A1515-1.

The owner chose “Counter eat-in gets them (Recommended)”, recorded in Lane E’s `questions.md` at
09:31 CET on 6 December. After the run-it reviews confirmed that Counter takeaway already had set
menus, the owner chose “Keep them (Recommended)” at 20:31. The watcher recorded the corrected
rule in the same file and cleared the build. The move route keeps its issuance transaction.
Delivery and issued sales are outside this change.

1. In `apps/server/src/till-api.set-menus.test.ts`, cover eat-in Park, Pay, another sent round and
   preflight with the existing €4.00 fixture. Require the saved covered dish and set-menu line,
   the payment total and the issued sale. Preserve the stored dining choice on held orders and the
   refusal from a zone fixed to the other dining choice. Run these cases against the base first.
2. Remove the seating requirement from pricing, linking, grouping, draft saves and dish moves.
   Keep the zone’s dining policy for new Counter baskets. Cover Park, Pay and preflight in both
   dining choices.
3. Keep the saved copies and prices on a move or a dining switch. Remove late linking and the
   automatic invoice on whole-bill moves, with their result fields and till consumers. Keep the
   move transaction and the dish-move route’s issuance path. Retain the saved-row and draft checks.
4. In `apps/till/src/till-app-set-menus.test.ts`, start on Eat here, open a folder, tap its dish and
   check the basket. Watch the test fail first. Offer the same folders on Eat here and Take away.
   An unsent basket keeps its set-menu choices on a switch. Keep the reload when a switch saves
   custom takeaway rates. Use the existing basket and Pay views and check them at both widths.
5. Update the Counter set-menu instructions in `apps/server/src/guide/{en,es}/table-service.md`
   and the lunch demo example in both `products.md` guides. Run `guide-content.test.ts`. Read the
   two real published copies in `scripts/demo-seed/seed-set-menus.test.ts` and price the existing
   example through `groupSetMenus` using its published dishes, offers and supplements. Verify the
   cheapest total against the published prices. Adjust the demo data only if the check shows it
   needs a change. Update `docs/backlog/menu.md` and the earlier server plan’s dated decision pointer.

Budget about 180 changed production lines, 220 test lines and 15 guide lines. Run every affected
Server and Till suite and the unchanged `write-path.e2e` and `inmutabilidad` suites before review.
