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
| What Pay shows before cash is chosen | `quietAmount()` in the bill payment window, which follows the bill | Used for the whole bill and a share |
| Forgetting a card mark after a check | `checkedWindowCard`, `clearMissing`, `noteListedPayments` | Not enough: none compares ids for every mark; one new function does |
| "Nothing left owing" on a receipt | `correctivesOf`, the sum in `leavesNothingOwing`, and `tipHistory`'s query per page | Used for the page's rows |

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
   *Change:* in `payEstimate`, when `reservedOf(balanceShown())` is set, the figure is
   `draftBillDue(balance, draftTotal ?? balance.total)`, never below zero. In every other case (balance not
   read, another bill's, the box's price still to come) today's figure stays. `#draftBillDue`'s early return
   stays: `payOffered` uses it, and Pay would vanish at zero. At zero, Pay stays and opens the waiting
   payment as now, but shows its word without an amount; Bill actions and the amount row
   (`#billAmount`) show no €0.00.
   "Still to pay at this table" keeps today's figures for every bill, since the other bills' figures do
   not count waiting cards either: `tableOwes` and `stillToPayShows` get the old figure.
   *Tests:* 30.00 of 53.20 waiting; with an unsent dish too; with nothing left; no card waiting (unchanged);
   Bill actions in the first and third cases; the table total unchanged.

2. **Pay's Cash page follows the bill.**
   *Seen:* 24.70 kept after another till made it 29.70.
   *Cause:* `#cashDue` is set when Cash opens and moves only with an answered quote; with no cash typed
   there is no quote to ask (`quoteRequest` returns null), so it never moves.
   *Change:* when the bill's balance changes while Cash is open, until a fresh quote answers:

   | Way | Amount |
   |---|---|
   | Whole, share | `quietAmount()` |
   | An amount | the smaller of the amount typed and what is still owed |
   | Items | the last amount the box gave (`quietAmount()` is blank there) |

   Cash typed or chosen is kept, and the short-cash message appears by the rule that is there now. The Exact
   and round tiles follow the new amount.
   *Tests:* each way with nothing typed, bill up and bill down; an amount typed; Exact chosen, then the bill
   goes up.

3. **Once the box says the card was not charged, nothing says it may have been.**
   *Seen:* "This payment is recorded as not taken" beside "may have gone through" under Defer payment, on
   a table's bill. In Find a bill the old warning keeps Defer payment and Reopen bill grey until Pay is
   opened (from #6178).
   *Cause, shown by a test in the plan's review:* the till remembers an unanswered card as a mark
   (`unknownCardOutcome`). Several reads show the card's result and leave the mark: `#pendingRead` for a
   table's bill (`bill-payment-results.ts:334`), `#freeShownPayment` (:519), a successful Check again through
   `onBillPayConfirm` (:888), ordinary balance reads (`showBillPayingBalance` :228,
   `till-table-reads.ts:722`). For Pay for items the mark is on the table's bill and the payment on the
   items' bill. Find a bill reads only `getFindBill`, which does not list every waiting card.
   `checkedWindowCard` cannot simply be called in more places: it does not compare the answered card with
   the marked one, and clears the mark of a different card.
   *Change:* one function in a new file settles marks by submission id (#6178's `noteListedPayments` is the
   model), called from each read above. Find a bill reads `getBillBalance` when it opens or refreshes a
   marked bill, and settles from that answer.
   *It clears a card only when a balance or a check answer lists that card's own id as received, declined
   or failed.* `clearMissing`'s `not_received` case stays as it is. It never clears:
   - when the marked id is not in the answer, or is still waiting;
   - another card: with an earlier or a second card unanswered, only the answered one goes;
   - from `getFindBill`, a failed read, or a read sent before the card was;
   - Pay's whole-bill card without `dropWholeBill` and reading the amount again, as `settleCardMark` does.

   A test for each, because a mark cleared too early lets a guest be charged twice. First check whether the
   box can ever turn a failed payment into a received one; if it can, stop and say so.

4. **Find a bill says a cancelled receipt was cancelled.**
   *Seen:* A-402, cancelled and never paid, listed as "Unpaid".
   *Change:* for the page's `sale` and `full-invoice` rows, a second query over their ids (as `tipHistory`
   does) finds those with at least one correction and nothing left owing, and the box adds
   `cancelled: true`. A free receipt of €0.00 with no correction is not cancelled. The row says "Cancelled"
   where it said "Unpaid". A row with payments keeps its payment words, and a receipt really unpaid keeps
   "Unpaid". The receipt's own page has no such word. New words, following the till's words for a cancelled receipt: en Cancelled, es Anulado,
   ca and ca-valencia Anul·lat, gl Anulado, and a Basque word where the neighbouring keys have one.
   Not `station.notice.void`, the kitchen's word.
   *Tests:* on the box: cancelled unpaid, replaced then cancelled, part corrected, paid then wholly
   refunded, unpaid, free. On the till: the word for each.

5. **Spanish «escríbelo» becomes «escríbela»** (`i18n/strings.ts:5823`; it speaks of «una cantidad»).

## Not changed, and why

**A typed percentage in Discount the bill still takes two presses.** The first press asks the box what the
discount comes to and puts it on the button ("Take 7% off the bill · −€1.55"); the second takes it. With
one press, money would come off before staff saw how much. The ready-made percentages work the same way:
the tap shows the amount, the button takes it.

## How it is built

Three implementers in turn, each test first: (a) changes 1 and 2; (b) change 3; (c) changes 4 and 5.
Files at or near their size limit: `widgets/bill-pay-dialog.ts` (1,480 of 1,480),
`state/bill-payment-results.ts` (996 of 1,000), `screens/found-bill-opening.ts` (998 of 1,000) and
`screens/till-table-order-screen.ts` (1,599 of 1,610): new code goes in other files.
`till-app.ts` has its own limit: check it with `scripts/product-file-size.test.ts`.

Land-check:
product: 90-220
tests: 250-700
files:
- apps/till/src/**
- apps/server/src/find-bill-*
- apps/till/test/**
- docs/superpowers/plans/2026-12-23-o-a2303-current-amounts.md
- docs/backlog.md
- apps/server/src/guide/*/table-service.md
