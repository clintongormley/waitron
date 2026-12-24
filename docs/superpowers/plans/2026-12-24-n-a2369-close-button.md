# A2369: a change by staff never closes a bill; a button does

**Rule** (owner, 24 December 2026): `~/waitron-campaign-shared/edits-never-close-20261224/decision.md`.
A payment, Refund or Keep as tip that settles a bill closes it, as now. A change by staff never does.
A guest's own change from their phone still does (owner, 13:18). Never only take #7057's closing out:
the button, Finish table and the day close arrive in the same change.

**Three pull requests, all fiscal, so the owner lands each.** PR 1: first bills. PR 2: reopened bills,
after lane L's day close for them (Task 2b.3). PR 3: a reopened bill's customer. Base `572ef109d0`.
Server paths are under `apps/server/src/`, till paths under `apps/till/src/`.

## Reuse search

`rg` inside this worktree for `issueWhenFullyPaid|issueIfFullyPaid|settleReopenedBill`, `closeZero`,
`close-reopened|close-without-paying|end-meal`, `closeZeroBill`, `PayEmail`, `renderOrderFoot`,
`tableStates|readCorrectionDue`, plus `docs/developers/shared-pieces.md`.

| Found | Decision |
|---|---|
| `POST /api/working-orders/:id/payments` with amount 0.00 (`bill-payments-api.ts:570`, `closeZeroBill`, `bill-payments.ts:318`) closes a 0.00 bill, table or Counter | **Extended**: the first-bill button. It also accepts a bill with a total and nothing outstanding |
| Counter Pay with its saved basket (`bill-payments.ts:677`) already closes an order its money covers | **Used** when the Counter's basket has unsaved changes |
| `POST …/close-reopened` (`bill-reopen-api.ts:88`), print or email | **Used**: the reopened button. No till code calls it yet |
| Print the bill (`meal-end.ts`) | Not used: tables only, needs paper, refuses `bill.nothing_outstanding` |
| Close without paying (A1914), `POST /api/bills/:id/close` | Not used: the first removes unserved dishes, the second is for empty bills |
| `closeZeroBill` in the till's `api/client.ts:399` | **Used**: it keeps an unanswered request, so the same press repeats it |
| `PayEmail` (`state/pay-email.ts`), `printOwedReceipt`, `showTicket` | **Used**: email instead of paper, and the paper |
| `deliverDepartureReceipt` (`receipt-undelivered.ts:91`): this device's printer, else the department's, else listed as not delivered | **Used** by Finish table |
| `closeSettledReopenedBill`, `readCorrectionDue` (`bill-reopen-close.ts`) | **Used** in PR 2: Finish table and the mark |

No new route.

## Current design

- Drawing `~/waitron-campaign-shared/mockups/2026-12-24-a2369-close-button/`, frames 1, 1b, 1c (PR 1), 2,
  4a to 4d (PR 2); its `NOTES.md` has the words in Spanish, English, Catalan, Valencian and Galician. **Not approved yet: lane P, then the owner.
  No screen work before that.** 2b (Close, no changes) is lane L's 3-i-a.
- It replaces part of frame 2, `2026-12-08-one-refund-window-design.md` §4 (approved 8 December), and
  O19's closing after an edit (14 December).
- It ends the question before a cancel that would close the bill
  (`2026-12-01-till-sent-dish-sheets-design.md`, notes of 9 December): nothing closes, so nothing to ask.

**Pieces used:** foot and buttons `widgets/order-foot.ts` (`wt-foot-button-bar`, `wt-button`); totals
`screens/bill-money-notice.ts`; email window `widgets/invoice-email-dialog.ts`; Paid and Customer
document windows `screens/till-document-delivery.ts`; table mark and Key `state/table-precedence.ts`,
`state/floor-look.ts`, `floor-key.ts`; picker row `screens/table-bill-controls.ts`. No new component.

## Everything that closes a bill today

**Keeps closing** (money moved, or the press is itself the close)

| Press or job | Who | Where |
|---|---|---|
| Cash or hand-keyed card; Counter Pay; Pay at 0.00 | staff | `bill-payments.ts:944`, `:677`, `:401` |
| Reader card; card finished later; a payment resolved by hand | staff, job, dashboard | `bill-payment-settlement.ts:816`, from `bill-reader-payment.ts:287`, `bill-payments-loop.ts:113`, `payments-resolution-routes.ts:355`, `:623` |
| Guest pays by phone (receipt emailed) | guest | `bill-payment-settlement.ts:801` |
| Keep as tip; Refund, at once or answered later | staff, job | `bill-overpaid.ts:182`; `bill-refunds.ts:518`, `:617`; `tender-refund-sends.ts:374`, `:398` |
| Pay for items: the bill the dishes left | staff (a payment) | `pay-for-items.ts:312`; `bill-payment-settlement.ts:833`, `:898` |
| Booking's advance taken off, also when it covers the whole bill | staff (it is money) | `booking-advance-take-off.ts:193` |
| An advance's correction closed or discarded; refunds of an advance finished | staff, job | `invoice-corrections.ts:852`; `invoice-correction-alerts.ts:178` |
| "Has this table paid?" on a copied bill | staff | `copied-bill-answer.ts:90` |
| Today's **Reopen bill** when the money equals the copy | staff | `split-after-print.ts:249`; lane L's 3-i-a retires it |
| Close without paying, its last refund done; a reopened bill's own close | staff, job | `endCancelledBill`; `bill-reopen-close.ts:135` |
| Day close; Print the bill; Defer payment | job, staff | their own code, unchanged except below |

**Stops closing** (staff changes)

| Press | Where |
|---|---|
| Cancel a dish or several, table and Counter | `line-cancel-api.ts:106`, `cancel-items-api.ts:125` |
| Discount, Free (closes at 0.00 too today), an extra's Cancel | `adjustments-api.ts:265` |
| Discard or save a new order; split it | `adjustments-api.ts:200`; `till-draft-routes.ts:271`, `:351` |
| Remove a discount; move dishes (both bills); join (#7057) | `bill-discounts-api.ts:124`; `till-bill-move-routes.ts:137`, `:138`, `:218` |
| Send an order; edit or swap a dish; split a table | `till-draft-routes.ts:482`; `till-order-line-routes.ts:249`; `till-table-routes.ts:780` |
| Counter: save, send | `working-order-held-write.ts:145`; `working-order-counter.ts:305` |
| **Payment recovery job**, sent Counter orders with no receipt | `bill-payments-loop.ts:219-288` |

The last row exists for a Counter Send during a clock wait (#6350) and is due at every restart
(`boot.ts:2490`). Left alone it closes an order staff left exactly paid, so it goes.

**Guests:** only a guest's payment closes a bill today. No guest cancel or change route is on main, so
nothing is removed. Lane I's guest cancel and change must call `issueWhenFullyPaid`; tell lane I.

## What is there now

- **Till, table:** `till-table-order-pay-summary.ts` (`payOffered`) draws Pay through `order-foot.ts` for
  any open bill not paid too much, so an exactly paid one reads "Pay €0.00". It opens a payment window,
  and the box refuses a 0.00 payment on it. A tablet at a 0.00 total shows Cash and Card. Unsent dishes make Pay quiet.
- **Till, Counter:** `till-counter-screen.ts:672` does the same through `tender-pay.ts`. With unsaved
  changes and nothing owed it draws no Pay.
- The bill's row already carries `outstanding`, `total`, `overpaid` and `reserved`: PR 1 needs no new field.
- **Finish table** refuses `party.bill_outstanding` for any open bill with dishes (`party-close.ts:293`).
- **Day close** (#7052) issues an exactly paid **table** bill, but skips a **Counter** order
  (`close-of-day.ts:131`). A bill with a held dish not made stays open, as now.
- **Reopened bills:** on this base nobody can leave a bill reopened: only Finish table reopens one, and it
  closes it in the same step. Today's Reopen bill makes a new first bill, so PR 1's button serves it. **Lane L's
  #6647 (approved, not landed) changes that:** Pay for items on a printed receipt will leave the bill reopened.

## PR 1: first bills (fiscal)

**A waiter can:** cancel, discount or move on a part-paid bill and see **Close and print receipt** or **Email
receipt** when nothing is left to pay. Nothing is filed until that press, Finish table or the day close.

**Reopened bills keep closing by themselves until PR 2.** Otherwise a bill #6647 leaves reopened, then
edited to exactly paid, would be stuck with no button. The staff call sites use one small helper that
closes only a reopened bill; PR 2 deletes it.

Test first, each red before its code:

1. **Button route.** New `close-paid-bill.test.ts`: cancel to exactly paid → open, nothing filed; press → one
   record, dated by today's rule for a paid bill; same press again → same receipt, still one record; owing and
   overpaid → refused; unsent dish, refund or card under way, clock unconfirmed → today's refusals; 0.00 with
   no payment, 0.00 with all money given back, covered by an advance alone; Counter; a pay-first table with a
   free dish added, which the press must send to the kitchen. Code: `closeZeroBill` checks what is outstanding, not
   the total, and stops passing a zero price. Permission stays `payment.take`, plus a way of paying the device has.
2. **Staff changes stop closing.** Each row of the second table: still open, nothing filed, no `invoice`.
3. **Finish table** (`finish-party-service.test.ts`): closes each exactly paid or 0.00 bill with dishes in its
   own step, delivers with `deliverDepartureReceipt`, then finishes. A refusal undoes it all; pressing
   again files nothing twice. It asks only `take-orders`, as the edits that close bills today do.
4. **Day close** (`close-of-day.test.ts`): an exactly paid Counter order is issued and handed over; one that
   owes is still left alone.
5. **Recovery job:** remove the block, `counterReceipts` and its use in `boot.ts`.
6. **Till:** `order-foot.ts` draws the two buttons; new `state/close-paid-bill.ts` runs them for table and Counter.
   Email opens the email window first, then closes and sends. The 0.00 paths (`counterZeroPay`, `zeroClose`,
   the tablet's Cash/Card at 0.00) go. Print the bill is not offered when nothing is owed. `tender-pay.ts` (1,000
   lines) and `till-counter-screen.ts` (999) are at the size limit, so new code goes in the new file.
   Tests: `order-foot`, `till-table-order-pay-summary`, `till-counter-screen`, new `till-app-close-paid-bill`;
   phone and tablet, both themes, compared with the frames.
7. **Guides**, `guide/{en,es,ca,ca-ES-valencia,gl}/table-service.md`. English lines: 38 (discount to zero), 189 (an edit
   settles), 896 (cancelling would close), 1292 (day end: Counter), 1456 (moving dishes). Same passages in the others.
8. **Specs:** dated pointers at O19, §2.3 and §4 frame 2, and at the 9 December notes of the sent-dish spec.
   Old text stays. `DESIGN.md` "Current drawings" gains the frames. `docs/backlog.md` has no entry for this; none to delete.

Commands, one at a time: `pnpm --filter @waitron/server exec vitest run src/<file> --maxWorkers=2`, the same for
`@waitron/till`, and `guide-content.test.ts`.

**Tests that change on purpose.** Old: closes, answers an invoice, one record. New: open, no record; then the
button closes it once. I switched closing off for first bills only: **126 tests in 28 files** failed.

- *The rule itself:* `till-bill-move-paid` 3, `bill-discounts-api` 3, `bill-discounts-give.free` 1, `line-cancel-api` 6,
  `cancel-items-api` 2, `till-api.counter-round` 2, `.drafts` 2, `.move-dishes` 2, `.sale-flow` 2, `.bill-actions` 1,
  `split-table.fiscal` 5, `draft-split` 2, `bill-payments-api` 15, `bill-unsent` 3, `bill-overpaid` 1, `advance-final` 2,
  `adjustments-api` 13, `adjustments-bill-payments` 4, `adjustments-report` 1, `bill-discounts-crystallise.refusals` 1.
- *An edit was only the way to get a receipt; press the button, keep every other check:* `receipt-undelivered` 23,
  `receipt-language` 4, `made-here.routes` 3, `reopened-bill-money` 1, `zone-economic-boundaries` 1.
- *Refusals while filing, which now belong to the button:* `clock-unconfirmed-gate` 7, `clock-behind-stop.records` 3,
  `fingerprint-refusal.implicit` 13. Keep each refusal case; press the button in place of the edit.

No golden hash, `inmutabilidad` or `scripts/` guard changes.

Land-check:
product: 350-620
tests: 900-1600
files:
- apps/server/src/*
- apps/till/src/*
- docs/superpowers/specs/2026-12-0*
- docs/superpowers/plans/2026-12-24-n-a2369-close-button.md
- DESIGN.md

## PR 2: reopened bills, and what is no longer needed (fiscal)

**Needs on main:** #6647 and the three that land with it, and Task 2b.3. **Lands before or with** 3-i-a.

**A waiter can:** change a reopened bill, see it and its table marked **Corrected receipt**, and press **Print
corrected receipt** or **Email receipt**.

1. Staff changes stop closing reopened bills; the helper goes. `bill-reopen-settle.test.ts` and the others below.
2. The button calls `close-reopened`. A repeat after a lost answer is refused `bill.not_reopened` and files
   nothing; the till then reads the bill and shows it closed, as it does for other lost answers.
3. Finish table closes a changed, exactly paid reopened bill with `closeSettledReopenedBill`.
4. The mark: a new table signal beside `bill_requested` (`packages/shared/src/table-signals.ts`, server and till
   `table-signals.ts`), and the picker's line, both from `readCorrectionDue`, read only for reopened bills. That
   function prices the bill and undoes its work, so measure the floor read before using it there.
5. **Deleted:** `bill.cancel_would_close`, `closeConfirmed`, `beforeClosing`, the Cancel sheet's question step, and the till's
   own versions of it for an extra's Cancel and one-tap Free (`billWouldClose`, `till-adjustments.ts:466`). The question
   has no sentence of its own: it uses the shared "The bill goes from…" line, which Discount keeps.
   `working_order.automatic_settlement` and `automatic: true`. The `invoice` in every edit's answer and the till code that
   shows it.
6. **From #7057:** goes: both invoices in move and join answers, join's issuing transaction, the discount removal's
   invoice, `returnTo`, `#discountSettled` and the two refusals only filing can give. Stays: `adjustment.no_longer_applies`
   for the receiving bill.

A further **28 tests in 9 files** failed when reopened bills stopped too: `bill-reopen-settle` 6, `bill-overpaid` 6,
`bill-reopen-goodwill` 5, `bill-reopen-close` 4, `bill-reopen-full-invoice-close` 2, `bill-reopen-settle.email-routes` 2,
`bill-reopen`, `till-api.table-actions` and `unpaid-departure` 1 each. Same old and new expectation, with one correction in
place of one receipt. On the till, `till-app-cancel-sheet.test.ts:1439-2330`, `cancel-sheet.test.ts:547-640` and
`till-app-counter-adjustments.test.ts:3878` lose their question cases.

Land-check:
product: 300-600
tests: 700-1300
files:
- apps/server/src/*
- apps/till/src/*
- packages/shared/src/table-signals*
- docs/superpowers/specs/2026-12-0*
- docs/superpowers/plans/2026-12-24-n-a2369-close-button.md
- DESIGN.md

## PR 3: a reopened bill's customer (fiscal, later)

**A waiter can:** change the customer, or make it a full invoice, on a reopened bill, and have it filed with the
other changes when the bill closes. Today `changeCustomer` closes the reopening and files at once
(`customer-change.ts:242`; the same in `full-invoice-reissue-api.ts:134`). Not reachable on this base; reachable from Find a
bill once #6647 lands. Between PR 2 and PR 3 it goes on closing and filing at once: correct filings, two documents, not
yet the owner's rule.

Steps: store the waiting customer on `bill_reopenings` (a new column, so **every venue is reset**); the change writes it
and files nothing; closing by the button, Finish table or the day close files it; the screen shows it as waiting. On a closed
bill Change customer stays one press. Plan the filing only after the fiscal reader answers question 1.

Land-check:
product: 250-600
tests: 500-1100
files:
- apps/server/src/*
- apps/till/src/*
- packages/db/*
- scripts/migration-baseline-epoch.json
- docs/superpowers/plans/2026-12-24-n-a2369-close-button.md

## Where the rule falls short

- A device that takes no payments gets no button. Its tables close with Finish table. A Counter order waits for another
  till or the day close.
- The day close leaves a bill open for a held dish, a refund or card under way, or an unanswered copied bill, as now.
- If a card completes while a new order is unsent, discarding that order used to issue the receipt. Now staff press the button.

## Ran, and only read

**Ran** (throwaway copy of `572ef109d0`, since removed; `--maxWorkers=2`):

- *With edits no longer closing:* a €10.00 paid table bill stayed open with no record; today's 0.00 route refused it
  (`management.request_invalid`, amount) and Finish table refused it. With the route change, one press filed one record and
  the same press again returned the same receipt, still one record; bills €1.00 under and over were refused. A Counter
  order closed the same way.
- The day close answered `not_due` for an exactly paid Counter order; with line 131 changed it issued €12.00.
- The recovery job closed an exactly paid sent Counter order by itself.
- 167 server suites with edits not closing: 154 failures of 8,559. The 36 failing files with only first bills changed: 126.
  The same 36 files unchanged: 0 of 1,771.

**Only read:** all till behaviour, email, Finish table's new step, pay-first tables, full invoices, `close-reopened`, and
#6647 (its description). I chose the 167 suites by searching for the edits' names; the rest of the server's, and every till suite, were not run.

## Questions

1. **Fiscal reader:** when a reopened bill's dishes and customer both changed, may closing file only the credit of the old
   invoice and one new invoice, without first correcting the dishes? Facts: today the dishes' correction is filed, then the
   customer's (§2.3; the owner accepted two on 14 December, "Two is fine"). Moving to another customer already credits
   the whole invoice and issues a new one (`moveToCustomer`). *Recommended: ask it, and keep two until answered.*
2. **Fiscal reader:** a receipt now waits from the edit until the press, Finish table or the day close. Is anything filed late
   by that? *Recommended: no; the money was taken earlier and an unpaid bill already waits the same way. Confirm the date
   of operation on a bill edited to exactly paid the next day.*
3. **Watcher:** may reopened bills keep closing by themselves until PR 2? *Recommended: yes, or #6647's bills get stuck.*
4. **Watcher and lane L:** the order #6647's group, PR 1, 2b.3, PR 2, then 3-i-a. PR 1 can also land first. *Recommended: yes.*
5. **Owner, with the drawing:** its note 3 shows no button when the till can neither print nor email. A Counter order has no
   Finish table, so it would wait for the day close. *Recommended: show **Close bill** there; the receipt is listed as not delivered.*
