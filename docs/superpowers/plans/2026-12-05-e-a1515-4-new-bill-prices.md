# A1515-4 slice 3 · Prices on the new bill

When you choose Tarta on its own, Pay shows Tarta €6.00 and a €6.00 total. When the new bill
groups the selection into a set menu, the menu carries the price and the dishes it covers show
without a price. Supplements, paid extras and discounts account for the rest of the total.

This amends [slice 3](2026-11-27-a1515-4-till-set-menus.md#slices) in #5177. The watcher recorded
the owner's instruction at 11:10 CET on 5 December 2026 in Lane E's `questions.md`:

> Instead, price the items being moved to a new bill as if they were already their own bill.

## Which menu goes

A saved set picked dish by dish goes whole when every billed portion linked to that menu row is
selected in full. A stopped dish whose charge was kept counts. An unused place has no portion to
select. Two of three billed courses leave that saved set incomplete. The existing `readPicks`
and `resolveMoveLines` rules determine what travels. The new bill's own grouping gives the prices
shown. Dishes from different saved sets can form a set together.

Use ordinary grouping for one or two selected courses. Tarta costs €6 alone. Hake alone qualifies
for a €14 Daily with an empty place and costs €16 à la carte. The watcher cleared this rule at
11:35 CET on 5 December. The owner sees both Hake prices and the bill rising from €16 to €22
when a €14 Daily and €2 Water become €14 Hake on its own bill and €6 Soup with the €2 Water.
[Grouping rule](../specs/2026-11-24-set-menus-automatic-grouping-design.md#4-the-calculation)

## Build and check

- In `apps/server/src/pay-for-items.ts`, extend the rollback quote with existing `TabLine`,
  set-menu and held-discount views from the moved bill. Reuse `readTabLines`, `readBillSetMenus`
  and `discountViewsOf` with the discounts already worked out by `readBillFigures`. Carry
  that quote through `apps/till/src/api/{item-payment-types,payments-api}.ts` and
  `state/pay-for-items.ts`. Start red in `pay-for-items.set-menus.test.ts` for a single dish and a
  complete set with an extra. Check the returned rows and that the quote leaves the source alone.
  Extend existing fixed and percentage discount cases in `pay-for-items.preview-discounts.test.ts`
  to check the displayed deduction and keep the extra-price case.
- Use `tableSetMenuBill` and `till-set-menu-bill-view` in Items review and Pay's Paying for.
  Render discount labels and amounts through `widgets/bill-discount-row.ts`, with read-only
  review rows. Keep source rows for selecting quantities. During a fresh quote show the chosen
  names, then the new prices when that quote matches. Remove `itemsPriceBreakdown` and its
  strings, `PayLine.setMenu.dishCount` and `total`, the redundant receipt sentences in
  `widgets/pay-items-invoice-line.ts` and the source menu caption in `widgets/items-paid.ts`.
  Keep the printed-source warning and the whole-bill route. In `till-app-pay-for-items.test.ts`,
  check Tarta and a complete menu. When a discount on a covered dish causes a refusal, check
  that Paying for shows the selected names without the previous prices. The 14:38 review fixes
  keep `PayLine.setMenu.total` for the source menu's price row in Items.
- Move's quantity picker shows names and counts. Show Move and the destination Bill in the
  pictures. D23 holds the Move quote. Split table needs its own price read for the table move,
  recorded in the menu backlog. Show Paid's remaining amount when breaking a menu raises the
  table total. Update the design system, both table-service guides and the backlog.
- Leave receipt rendering and filing on their existing paths. The new sale prints its own
  priced rows, with the receipt's existing covered-dish and VAT rules. `creditWholeInvoice` in
  `split-after-print.ts` reverses the entire original invoice, with its amounts and VAT. Extend
  the existing printed-source case to check the new €6 receipt and the credit against its
  original. Run the existing mixed-rate receipt and fiscal cases.

The watcher cleared the amended scope and about 1,660 changed product and test lines at 11:35
CET on 5 December. Send the pictures through Lane P and the watcher. The owner lands the fiscal PR.
