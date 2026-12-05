# A1515-4 slice 3 · Prices on the new bill

When you choose Tarta on its own, Pay shows Tarta €6.00 and a €6.00 total. When the new bill
groups the selection into a set menu, the menu carries the price and the dishes it covers show
without a price. Supplements, paid extras and discounts account for the rest of the total.

This amends [slice 3](2026-11-27-a1515-4-till-set-menus.md#slices) in #5177. The watcher recorded
the owner's instruction at 11:10 CET on 5 December 2026 in Lane E's `questions.md`:

> Instead, price the items being moved to a new bill as if they were already their own bill.

## Which menu goes

A saved set goes whole when every billed portion linked to that specific menu row is selected
in full. A dish stopped with its charge kept counts. An unused place has no portion to select.
Two of three billed courses leave the original set incomplete. Keep the existing server checks
in `readPicks` and `resolveMoveLines` for what travels, including held discounts and explicit menu
picks. The normal grouping on the new bill gives the displayed prices.

**Question.** Should the new bill offer the normal set price if one or two selected dishes can
form a cheaper menu with an empty place? Keep ordinary grouping as the recommendation. Tarta
still costs €6 alone. Hake alone already qualifies for a €14 Daily and costs €16 à la carte.
The same rule applies to two of three courses. [Existing rule](../specs/2026-11-24-set-menus-automatic-grouping-design.md#4-the-calculation)

## Build and check

- Extend the existing rollback quote in `apps/server/src/pay-for-items.ts` with display rows
  from the moved bill, using `readStoredOrder` and the worked discounts from `readBillFigures`.
  Carry names, quantities and charged amounts through `apps/till/src/api/item-payment-types.ts`,
  `api/payments-api.ts` and `state/pay-for-items.ts`. Preserve the existing payment allocation,
  stale-price checks and whole-bill route. Start red in `pay-for-items.set-menus.test.ts` with
  a single dish, two of three, and every dish in a set. Check the menu, extra or discount rows
  and their sum against the quote and sale, and verify that quoting leaves the source intact.
- Use the current quote for the selected bill's rows in `widgets/items-pay.ts` and
  `widgets/bill-pay-dialog.ts`, including Paying for. Keep picker quantities attached to the
  source lines, and clear the displayed rows on a change of selection or bill. Remove the
  repricing explanation and the obvious receipt/rest-of-bill sentences from
  `widgets/pay-items-invoice-line.ts` and `i18n/strings.ts`. Keep the warning that a printed
  source will be credited. In `till-app-pay-for-items.test.ts` pin the row and amount for
  Tarta and the complete menu, including a stale quote.
- Move uses the saved destination's Bill once it shows those lines. Its quantity picker
  has dish names and counts. Keep D23's before-confirmation Move quote separate and verify
  the new Bill's priced rows after Move in `till-app-move-dishes.test.ts`. Update
  `docs/developers/design-system.md`, `apps/server/src/guide/{en,es}/table-service.md` and the backlog.
- The new receipt uses the existing sale's rows and receipt format. Covered dishes may be
  omitted on a simplified receipt. A printed source goes through `split-after-print.ts` and
  `creditWholeInvoice` for a credit note reversing the original invoice's amounts and VAT.
  Extend the existing printed-source case to check the new €6 sale's receipt and the €14
  original's credit note. Keep the existing mixed-rate receipt and fiscal cases.

Estimate against `4ec9168fdc` is product +150/−65 and tests +95/−25, about 335 changed lines
on top of the current 1,278. Clear the revised scope and size before coding. Send new pictures
through Lane P and the watcher. The owner lands the fiscal PR.
