# A2303: the till never shows an old amount or an old card message

One pull request, stacked on #6892. No new screen, no money rule and no filing changes.
Line numbers are from `a5448dfa97`; paths are under `apps/till/src` unless they say otherwise.

## Reuse search

Read: `state/foot-amounts.ts`, `state/bill-state.ts`, `screens/bill-money-notice.ts`,
`screens/till-table-order-pay-summary.ts`, `widgets/order-foot.ts`, `widgets/bill-pay-dialog.ts`,
`widgets/bill-pay-charge.ts`, `widgets/cash-pay.ts`, `state/deferred-close.ts`,
`state/presented-reader.ts`, `state/bill-payment-results.ts`, `screens/found-bill-refresh.ts`,
`screens/find-bill-row.ts`, `apps/server/src/find-bill-transactions.ts`.

| Need | Already there | Use |
|---|---|---|
| What is still to pay with a card waiting | `outstandingAt` in `bill-money-notice.ts`, which draws "Still to pay" in the same panel | Used as it is, for the button too |
| Pay with no amount | `payAmountPending` in `order-foot.ts` draws the word alone and keeps the room | Used |
| What Pay shows before cash is chosen | `quietAmount()` in the bill payment window, which follows the bill | Used |
| Forgetting a card mark after a check | `checkedWindowCard`, `clearMissing`, `answeredBy` | Used; called where it is missed |
| "Nothing left owing" on a receipt | `correctivesOf` and the sum in `leavesNothingOwing` | Extended to the receipt itself |

## Current design

`DESIGN.md`, "Totals" (line 1339) and the till's Pay and Find a bill sections. Nothing moves; amounts and
one word change.

## Pieces used

Order foot (`widgets/order-foot.ts`), Cash page (`widgets/cash-pay.ts`), Find a bill's row
(`screens/find-bill-row.ts`). No new piece.

## The five changes

1. **Pay on a table names what Pay will take.**
   *Seen:* bill 53.20, a card of 30.00 waiting: "Still to pay 23.20" above "Pay 53.20"; after 23.20 cash
   it says "Pay 30.00" with nothing left to take. Bill actions repeats the wrong figure.
   *Cause:* `payEstimate` (`till-table-order-pay-summary.ts:192`) starts from the bill's own figure, which
   ignores money a waiting card holds; `#draftBillDue` returns early when a card is waiting.
   *Change:* when the balance on screen holds money for a waiting card, `payEstimate` is the total with
   the unsent dishes, less what was received and what is held, never below zero. At zero, Pay stays, and
   opens the waiting payment as now, but shows its word without an amount.
   *Tests:* the button with 30.00 of 53.20 waiting; with an unsent dish too; with nothing left; with no
   card waiting (unchanged). Bill actions' figure in the first case.

2. **Pay's Cash page follows the bill.**
   *Seen:* 24.70 kept after another till made it 29.70.
   *Cause:* `#cashDue` is set when Cash opens and moves only with an answered quote; with no cash typed
   there is no quote to ask (`quoteRequest` returns null), so it never moves.
   *Change:* when the bill's figures change while Cash is open, the amount becomes the new one. Cash that
   was typed or chosen is kept, and the short-cash message appears by the rule that is there now.
   *Tests:* nothing typed; an amount typed; the Exact tile chosen (its old amount is kept as typed cash
   is, and Take payment refuses it as short). A tip or a share already chosen keeps its own amount rule.

3. **Once the box says the card was not charged, nothing says it may have been.**
   *Seen:* "This payment is recorded as not taken" beside "may have gone through" under Defer payment, on
   a table's bill. In Find a bill the old warning keeps Defer payment and Reopen bill grey until Pay is
   opened (from #6178).
   *Likely cause, to prove with the failing test first:* `#pendingRead` (`bill-payment-results.ts:334`)
   calls `checkedWindowCard` only for a bill opened from Find a bill, so a table's bill keeps its mark in
   `unknownCardOutcome`. For Find a bill, find the read that shows no payment waiting and leaves the mark.
   *Change:* a read from the box that settles the card's fate clears the mark in both places.
   *It must not clear:* while any payment on the bill is still waiting; when the read failed; when the mark
   is for another card (`mark.submissionId`); when the read was sent before the card was.
   A test for each, because a mark cleared too early lets a guest be charged twice.

4. **Find a bill says a cancelled receipt was cancelled.**
   *Seen:* A-402, cancelled and never paid, listed as "Unpaid".
   *Change:* the box adds `cancelled: true` to a sale or full invoice whose correctives leave nothing
   owing. The row says "Cancelled" where it said "Unpaid". A row with payments keeps its payment words, and a
   receipt really unpaid keeps "Unpaid". The receipt's own page has no such word (it says "Everything on
   this receipt has been refunded"), so the word is the one used for cancelled receipts elsewhere, in
   every language the till has.
   The sum is worked out for the 50 rows of the page, never for every sale searched.
   *Tests:* on the box: cancelled unpaid, part corrected, paid then wholly refunded, unpaid. On the till:
   the word for each, and that the list still opens the receipt.

5. **Spanish «escríbelo» becomes «escríbela»** (`i18n/strings.ts:5823`; it speaks of «una cantidad»).

## Not changed, and why

**A typed percentage in Discount the bill still takes two presses.** The first press asks the box what the
discount comes to and puts it on the button ("Take 7% off the bill · −€1.55"); the second takes it. With
one press, money would come off before staff saw how much. The ready-made percentages work the same way:
the tap shows the amount, the button takes it.

## How it is built

Three implementers in turn, each test first: (a) changes 1 and 2; (b) change 3; (c) changes 4 and 5.
Files at their size limit: `widgets/bill-pay-dialog.ts` (1,480 of 1,480) and
`screens/till-table-order-screen.ts` (1,599 of 1,610): add nothing net to the first.
`till-app.ts` has its own limit: check it with `scripts/product-file-size.test.ts`.

Land-check:
product: 40-130
tests: 200-600
files:
- apps/till/src/**
- apps/server/src/find-bill-*
- packages/orders-sales/src/find-bill-types.ts
- docs/superpowers/plans/2026-12-23-o-a2303-current-amounts.md
