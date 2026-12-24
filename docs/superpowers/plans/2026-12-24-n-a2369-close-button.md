# A2369: a change by staff never closes a bill; a button does

**Rule** (owner, 24 December 2026): `~/waitron-campaign-shared/edits-never-close-20261224/decision.md`.
A payment, Refund or Keep as tip that settles a bill closes it, as now. A change by staff never does.
A guest's own change from their phone still does (owner, 13:18). Never only take #7057's closing out:
the button, Finish table and the day close arrive in the same change.

**Three pull requests, all fiscal, so the owner lands each.** PR 1: first bills. PR 2: reopened bills,
after lane L's day close for them (Task 2b.3). PR 3: a reopened bill's customer. Line numbers are at
`8a017dcd6b`. Server paths are under `apps/server/src/`, till paths under `apps/till/src/`.

## Reuse search

`rg` in this worktree for `issueWhenFullyPaid|issueIfFullyPaid|settleReopenedBill`, `closeZero`,
`close-reopened|end-meal`, `PayEmail`, `renderOrderFoot`, `tableStates|readCorrectionDue`,
`raiseDishesNotSent`, `payment_in_flight`, `receipt_no_way`; and `docs/developers/shared-pieces.md`. No new route.

| Found | Decision |
|---|---|
| `POST /api/working-orders/:id/payments` with 0.00 (`bill-payments-api.ts:570`, `closeZeroBill`, `bill-payments.ts:319`) and the till's `closeZeroBill` (`api/client.ts:399`), which repeats an unanswered request | **Extended**: the first-bill button |
| Counter Pay with its saved basket (`bill-payments.ts:692`) closes an order its money covers | **Used** when the Counter's basket has unsaved changes |
| `POST …/close-reopened` (`bill-reopen-api.ts:88`), print or email; no till code calls it yet | **Used**: the reopened button |
| `PayEmail`, `printOwedReceipt`, `showTicket`; `deliverDepartureReceipt` (`receipt-undelivered.ts:91`) | **Used**: email, paper, and Finish table's delivery |
| `closeSettledReopenedBill`, `readCorrectionDue` (`bill-reopen-close.ts`) | **Used** in PR 2 |
| `order.payment_in_flight`, `payment.receipt_no_way`, `document.no_receipt_printer_assigned`, "Close bill" (`deferred_close.close`) | **Used**: the words exist |
| `raiseDishesNotSent` (`dish-not-sent-alert.ts:31`): an alert naming a paid order's unmade dishes | **Used** by the day close |
| Finish table's overpaid sheet, with Refund and Keep as tip (`widgets/finish-overpaid-sheet.ts`) | **Used** when Finish takes a dish off a paid bill |
| Print the bill; Close without paying; `POST /api/bills/:id/close` | Not used: refuses when nothing is owed; removes unserved dishes; empty bills only |

## Current design

- `~/waitron-campaign-shared/mockups/2026-12-24-a2369-close-button/`; words in its `NOTES.md`. Lane P: fix first.
  **No screen work until the owner approves the corrected frames.** 2b (Close, no changes) is lane L's 3-i-a.
- PR 1: 1, 1b, 1c, and new frames for no printer assigned, neither way, and Finish table's window.
  PR 2: 2, 4a to 4d, and the window's reopened rows. PR 3: the changed customer.
- Replaces part of frame 2 and §2.3 of `2026-12-08-one-refund-window-design.md`, and O19's closing after an edit.

**Pieces used:** `widgets/order-foot.ts` (`wt-foot-button-bar`, `wt-button`), `screens/bill-money-notice.ts`,
`widgets/invoice-email-dialog.ts`, `screens/till-document-delivery.ts`, `widgets/finish-overpaid-sheet.ts`,
`state/table-precedence.ts`, `state/floor-look.ts`, `floor-key.ts`, `screens/table-bill-controls.ts`. No new component.

## Everything that closes a bill today

**Keeps closing**

| Press or job | Where |
|---|---|
| Cash, hand-keyed card, Counter Pay | `bill-payments.ts:954`, `:692` |
| Reader card; card finished later or resolved by hand | `bill-payment-settlement.ts:816`, from `bill-reader-payment.ts:287`, `bill-payments-loop.ts:113`, `payments-resolution-routes.ts:355`, `:623` |
| Guest pays by phone (receipt emailed) | `bill-payment-settlement.ts:801` |
| Keep as tip; Refund, at once or answered later | `bill-overpaid.ts:182`; `bill-refunds.ts:508`, `:607`; `tender-refund-sends.ts:374`, `:398` |
| Pay for items, both bills; a booking's advance taken off | `pay-for-items.ts:312`, `bill-payment-settlement.ts:833`, `:898`; `booking-advance-take-off.ts:193` |
| **No money moves:** "Has this table paid?"; closing or discarding an advance's correction | `copied-bill-answer.ts:90`; `invoice-corrections.ts:829`, `invoice-correction-alerts.ts:178` |
| Today's **Reopen bill** when the money equals the copy (3-i-a retires it) | `split-after-print.ts:249` |
| Close without paying, its last refund done | `cancelled-bill.ts:31` |
| **A reopened bill** also closes when a bill holding one of its dishes issues, when guests leave without paying, and on Change customer or full invoice (until PR 3) | `bill-reopen-close.ts:539`; `unpaid-departure.ts:116`; `customer-change.ts:242`, `full-invoice-reissue-api.ts:134` |
| Day close; Print the bill; Defer payment | their own code |

**Stops closing** (staff changes)

| Press | Where |
|---|---|
| Cancel one dish or several, table and Counter | `line-cancel-api.ts:106`, `cancel-items-api.ts:125` |
| Discount, Free, an extra's Cancel; remove a discount | `adjustments-api.ts:265`; `bill-discounts-api.ts:124` |
| Discard, save, split or send an order; edit or swap a dish | `adjustments-api.ts:200`; `till-draft-routes.ts:271`, `:351`, `:482`; `till-order-line-routes.ts:249` |
| Move dishes (both bills); join; split a table | `till-bill-move-routes.ts:137`, `:138`, `:218`; `till-table-routes.ts:780` |
| Counter: save, send | `working-order-held-write.ts:145`; `working-order-counter.ts:305` |
| **Payment recovery job**, sent Counter orders with no receipt | `bill-payments-loop.ts:219-288`, due at every restart (`boot.ts:2159`) |

The job goes because it would close an order staff left exactly paid. **Guests:** no guest cancel or change is on
main, so nothing is removed; tell lane I theirs must call `issueWhenFullyPaid`.

**Also read "is it closed?"**, and wait for the button: the Counter's hand-over (`working-order-counter.ts:518`,
`working_order.not_settled`); a phone's scan of the table (`guest-visit.ts:92`); a deferred payment's and a
walkout's own closing of the table (`deferred-close.ts:447`, `unpaid-departure.ts:290`). The last three share Finish
table's check, so Finish's new step must be its own: `readPartyFinishReadiness` goes on answering `other_bills`.

## PR 1: first bills (fiscal)

**A waiter can:** cancel, discount or move on a part-paid bill and see **Close and print receipt** or **Email
receipt** when nothing is left to pay. Nothing is filed until that press, Finish table or the day close.

**Reopened bills keep closing by themselves until PR 2**, or a bill #6647 leaves reopened would have no button. The
staff call sites use one small helper that closes only a reopened bill; PR 2 deletes it.

Test first, each red before its code:

1. **Button route** (new `close-paid-bill.test.ts`). `closeZeroBill` checks what is outstanding, not the total, and
   stops passing a zero price.
   - Cancel to exactly paid: open, no record. Press: one record. Same press again: same receipt, one record.
   - Owing and overpaid: refused. Card or refund under way: `refuseBillPaymentInFlight` first, so `order.payment_in_flight`
     ("This order already has a card payment in progress.") or `bill.refund_in_progress`. Clock unconfirmed: as today.
   - 0.00 with no payment; 0.00 with all money given back; covered by an advance alone; a pay-first table or Counter
     order with an unsent dish, which the press sends to the kitchen. A new dish added to a *sent* Counter order is still
     refused `bill.unsent_dishes`.
   - The Counter sends the order's revision, and a stale one is refused. Tables already send `expectedEdit`.
   - **Date.** A table bill: as today. A Counter order: the day its latest payment was accepted, as the recovery job dates
     it (`datedByLatestAcceptance`), here and at `bill-payments.ts:692`. Tests: pressed next day, days later, across a quarter end.
2. **Staff changes stop closing.** Each row of the second table: still open, no record, no `invoice`. A paid open Counter
   order: hand-over refused until the press, then served.
3. **Finish table** (`finish-party-service.test.ts`), in one transaction:
   1. List the unserved dishes of exactly paid and 0.00 open bills with those of closed ones; refuse until confirmed, as today.
   2. Cancel them on the open bill. Keeping the charge of a dish not started is refused there today (`line-cancel.ts:272`); allow it at Finish.
   3. Close each bill still exactly paid, deliver with `deliverDepartureReceipt`, then finish.
   4. A dish ticked **Refund** leaves its bill overpaid: the cancel is saved, the table stays open (a new answer beside
      `closed`), and the till opens its overpaid sheet. Refund then closes the bill at its new total.
   5. "Collect at the Counter" moves a closed bill, so there the bill closes after the list is compared and before the move.

   Tests, each counting records: pay-first and ordinary table, charge kept and refunded, the confirmed list pressed
   again; a set menu's price quote (`finish-party-pricing.ts` prices only closed bills). It asks only `take-orders`. **Finish now
   issues a receipt nobody at that device chose to print**; the window's rows say so.
4. **Day close** (`close-of-day.test.ts`, `close-of-day.every-path.later-sale-date.test.ts`):
   - A sent Counter order is looked at even with no payment (`closeCandidate`, `:217`). Exactly paid: issued and handed over.
     At 0.00: issued at 0.00, as a table bill is. Owing: left alone, as now (`:130`).
   - **Exactly paid with an unmade dish, table or Counter: issued**, and the dish listed under Alerts by `raiseDishesNotSent`,
     with a sentence of its own. Today the bill is left open and that answer goes nowhere: no log and no alert
     (`issueDue` reads only `money_moving`). It stays among the open tables or Counter orders with nothing saying so, and it does
     not by itself make the job look again before the next day's end or a restart. Owing, overpaid or 0.00 with an unmade dish: left open, as now (`:120`
     moves below `:130`). An owner's decision covers this: question 3.
   - **Date.** The close passes it: a Counter order by its latest payment, or its day's end when it holds no money; a table bill by
     its day's end, as now. **`closeOfDayEnd` stays as it is** (see After the read, 1). Tests: on time, days late, across a quarter end.
5. **Recovery job:** remove the block, `counterReceipts` and its use in `boot.ts`.
6. **Till.** `order-foot.ts` draws the buttons; new `state/close-paid-bill.ts` runs them for table and Counter.

   | This device | Foot |
   |---|---|
   | Prints | **Close and print receipt**, **Email receipt**. The email window's send button reads **Close and email receipt** |
   | May print, no printer assigned | The same two, and Pay's crossed-out printer button. Print sends nothing; the bill stays open under the red line "No receipt printer is assigned to this device." (question 4) |
   | May not print | **Close and email receipt** alone, no amber words |
   | Neither | "The receipt cannot be printed or emailed." above **Close bill**; the receipt is listed under Alerts as not delivered, as today (watcher, 14:18) |

   Finish table's window lists each exactly paid bill and what it will issue. The 0.00 paths (`counterZeroPay`, `zeroClose`, the
   tablet's Cash and Card at 0.00) go. Print the bill is not offered when nothing is owed. `tender-pay.ts` and `finish-table.ts` are at
   the 1,000-line limit and `till-counter-screen.ts` at 999: new code goes in new files. Tests: `order-foot`,
   `till-table-order-pay-summary`, `till-counter-screen`, `finish-table`, new `till-app-close-paid-bill`; phone and tablet, both
   themes, compared with the frames. New words in every till language, Basque included.
7. **Guides**, `guide/{en,es,ca,ca-ES-valencia,gl}/table-service.md`; in English, lines 38, 189, 896, 1292 and 1456, and Finish table.
8. **Rulebook and specs:** `DESIGN.md:1387` (close button; "paid in full **and closed**"), `:2389-2408` (the four cases) and Current
   drawings; dated pointers at O19, §2.3 and frame 2, and the 9 December notes of the sent-dish spec.

**Tests that change on purpose.** Old: closes, answers an invoice, one record. New: open, no record; then the button closes
it once. With closing off for first bills only, **126 tests in 28 files** failed:

- *The rule itself:* `till-bill-move-paid` 3, `bill-discounts-api` 3, `bill-discounts-give.free` 1, `line-cancel-api` 6,
  `cancel-items-api` 2, `till-api.counter-round` 2, `.drafts` 2, `.move-dishes` 2, `.sale-flow` 2, `.bill-actions` 1,
  `split-table.fiscal` 5, `draft-split` 2, `bill-payments-api` 15, `bill-unsent` 3, `bill-overpaid` 1, `advance-final` 2,
  `adjustments-api` 13, `adjustments-bill-payments` 4, `adjustments-report` 1, `bill-discounts-crystallise.refusals` 1.
- *An edit was only the way to a receipt; press the button, keep every other check:* `receipt-undelivered` 23,
  `receipt-language` 4, `made-here.routes` 3, `reopened-bill-money` 1, `zone-economic-boundaries` 1.
- *Refusals while filing, now the button's; keep each case:* `clock-unconfirmed-gate` 7, `clock-behind-stop.records` 3,
  `fingerprint-refusal.implicit` 13.

And: `bill-unsent.test.ts:505-562` tests the job itself: replace it with a Send during a clock wait, then the button and, in a
second case, the day close. `boot.start-clock-gate.test.ts:108-116` and `:367-382` go. `unpaid-departure.test.ts:1525` (2 cases):
Finish now closes a bill given away in full. No golden hash, `inmutabilidad` or `scripts/` guard changes.

Land-check:
product: 550-950
tests: 1300-2200
files:
- apps/server/src/*
- apps/till/src/*
- apps/dashboard/src/i18n/*
- docs/superpowers/specs/2026-12-0*
- docs/superpowers/plans/2026-12-24-n-a2369-close-button.md
- DESIGN.md

## PR 2: reopened bills, and what is no longer needed (fiscal)

**Needs on main:** #6647 and the three that land with it, and Task 2b.3. **Lands before or with** 3-i-a.

**A waiter can:** change a reopened bill, see it and its table marked **Receipt to correct** («Ticket por corregir»), and
press **Print corrected receipt** or **Email receipt**.

1. Staff changes stop closing reopened bills; the helper goes. Leaving an unchanged one still closes it and files nothing (§2.3).
2. The button calls `close-reopened`. A repeat after a lost answer is refused `bill.not_reopened` and files nothing; the till
   then reads the bill. The email window's send button reads **Email corrected receipt**.
3. PR 1's route refuses a reopened bill (`bill.reopened`), so an old 0.00 request sent again cannot close one.
4. Finish table closes a changed, exactly paid reopened bill with `closeSettledReopenedBill`, unserved dishes first as in PR 1.
   Its window's row says a corrected receipt will be issued.
5. The mark: a new table signal (`packages/shared/src/table-signals.ts`, server and till `table-signals.ts`), solid amber, below Not sent.
   It appears as Not sent does: your own work at once, somebody else's a minute after their last change (`DESIGN.md:1658`). It and
   the picker's line come from `readCorrectionDue`, which prices the bill and undoes its work: measure the floor read first.
6. **Deleted:** `bill.cancel_would_close`, `closeConfirmed`, `beforeClosing`, the Cancel sheet's question, `billWouldClose`
   (`screens/till-adjustments.ts:466`), `working_order.automatic_settlement`, and the `invoice` in every edit's answer with the till code
   that shows it. From #7057: both invoices in move and join answers, `returnTo`, `#discountSettled`.
   `adjustment.no_longer_applies` stays for the receiving bill.
7. `DESIGN.md:1065`, `:1381`, `:1611`, `:1613`, `:1634`, `:1649`, `:3058`, `:2779`, and pointers at `:1859`, `:1906`, `:2281`, `:2937`.

A further **28 tests in 9 files** failed: `bill-reopen-settle` 6, `bill-overpaid` 6, `bill-reopen-goodwill` 5, `bill-reopen-close` 4,
`bill-reopen-full-invoice-close` 2, `bill-reopen-settle.email-routes` 2, `bill-reopen`, `till-api.table-actions` and
`unpaid-departure` 1 each. The question cases go from `till-app-cancel-sheet`, `cancel-sheet` and `till-app-counter-adjustments`.

Land-check:
product: 350-700
tests: 800-1400
files:
- apps/server/src/*
- apps/till/src/*
- packages/shared/src/table-signals*
- docs/superpowers/specs/2026-12-0*
- docs/superpowers/plans/2026-12-24-n-a2369-close-button.md
- DESIGN.md

## PR 3: a reopened bill's customer (fiscal, later)

**A waiter can:** change the customer, or make it a full invoice, on a reopened bill, and have it filed when the bill closes. Until
then it closes and files at once, as today: correct filings, not yet the owner's rule. On a closed bill it stays one press.

1. Store the waiting customer on `bill_reopenings` (a new column, so **every venue is reset**). The change writes it and files nothing.
2. **File it inside `closeReopenedBill`** (`bill-reopen-close.ts:77`), after the dishes' correction. A payment, Refund, Keep as tip, a
   dish's new bill, a walkout and an advance's correction all close there. A waiting customer counts as a change, so **Close, no
   changes** refuses. Tests: one per way of closing, each checking whose name is on each document; a refused filing leaves the bill
   reopened and the payment standing.
3. The screen shows "Full invoice · Acme SL" with Change (`DESIGN.md:2410`). Buttons, mark and picker line say invoice.

Land-check:
product: 350-700
tests: 700-1400
files:
- apps/server/src/*
- apps/till/src/*
- packages/db/*
- scripts/migration-baseline-epoch.json
- docs/superpowers/plans/2026-12-24-n-a2369-close-button.md
- DESIGN.md

## Where the rule falls short

- A device that takes no payments gets no button. Its tables close with Finish table; a Counter order waits for another till or the day close.
- The day close leaves a bill open for a refund or card under way or an unanswered copied bill, as now.

## After the read

| Point | Done? | How |
|---|---|---|
| 1 Late Counter close | Yes, differently | The close passes the date. **Removing `closeOfDayEnd`'s Counter exception is wrong:** I ran it, and a takeaway opened Monday and paid Thursday was no longer dated Thursday alone (`close-of-day.every-path.later-sale-date.test.ts:256` failed). It also gives 17 March, not the job's 16 |
| 2 Button's date | Yes | PR 1 step 1 |
| 3 Paid, unmade dish | Yes | Issued and alerted, table and Counter alike; question 3 |
| 4 Finish table | Yes | PR 1 step 3 |
| 5 Waiting customer | Yes | PR 3 step 2 |
| 6 Adviser's question | Yes | Question 1 |
| 7 Tie to the screen | Yes | PR 1 step 1, PR 2 step 3 |
| 8 Card under way | Yes | Existing code and sentence |
| 9 Who reads "closed" | Yes | Listed; hand-over tested |
| 10 Changed tests | Yes | Both files, and `unpaid-departure` |
| 11 Closing table | Yes | And question 6 |
| 12 Rebase | Yes | Lines refreshed |
| Drawing 1 to 6 | Yes, as text | Table in PR 1 step 6; PR 2 steps 2, 4, 5; PR 3 step 3. The frames themselves are still to draw |

## Ran, and only read

**Ran on `51ce4094bd`** (throwaway checkout, since removed; payments put straight into the database; my own rough version of PR 1's
steps 1, 3 and 4):

- Counter order opened and paid Monday 16 March 22:30. Button and day close both: Tuesday, operation date 16 March; Thursday, 16 March;
  paid 31 March and closed 2 April, 31 March. An overpaid one closed Thursday also gives 16 March; the fiscal reader measured 17 before.
- Day close: paid Counter order never sent, and paid table with a held course: both issued with an alert. The held course's name was
  missing from it, so take names from the dishes `ordersWithUnfiredDish` finds. Unpaid Counter order: `not_due`. At 0.00: issued.
- Card under way: `order.payment_in_flight`.
- Finish table, confirmed list pressed once, on a pay-first, a held and a sent table. Charge kept: closed, one record of 26.00. All
  refunded: bill open and overpaid, no record. Pressing again changed nothing.
- The day-close, Finish, walkout and line-cancel suites with those changes: 2 of 523 failed, the two `unpaid-departure` cases above.

**Ran earlier on `572ef109d0`:** the button filed one record, and the same one when pressed again; bills 1.00 over or under were
refused. 167 server suites with edits not closing: 154 failures of 8,559 (126 with only first bills changed); the 36 failing files
unchanged: 0 of 1,771.

**Only read:** all till behaviour, email, Refund after Finish leaves a bill overpaid, Collect at the Counter, set-menu quotes, full
invoices, `close-reopened`, all of PR 3, and #6647 (its description, still open). The rest of the server's suites and every till suite were not run.

## Questions

1. **Adviser:** a reopened bill's dishes changed **and** it goes to a *different* customer, or a receipt becomes a full invoice. May closing file
   only the credit and one new invoice, without first correcting the dishes? Corrected details of the same customer are already recorded as
   one correction carrying both (`2026-11-19-adviser-meeting.md:387-396`). *Recommended: keep two corrections until answered.*
2. **Adviser:** a paid bill may now wait for its receipt until the press or the day close, a few hours, sometimes past midnight. Is that
   acceptable? It then carries the day of the sale as above. *Recommended: yes, as an unpaid bill waits today.*
3. **Owner:** at the day close, should a bill paid in full get its receipt even if a dish was never made, with the dish listed under Alerts? On
   19 November you accepted that such bills stay open (`docs/backlog/fiscal.md:1207`); now one could hold the guest's money with no receipt.
   *Recommended: yes; a payment already issues the receipt before the dish is made.*
4. **Owner:** **Close and print receipt** on a till with no printer assigned: stay open with the red line, or close and offer email?
   *Recommended: stay open; Email receipt is beside it.*
5. **Owner:** the table's mark, "Receipt to correct"? And the buttons and amber table as drawn? *Recommended: yes to both.*
6. **Owner, to know:** answering "Has this table paid?" and closing or discarding an advance's correction still close a paid bill, though no money
   moves at that press. *Recommended: leave them; the press answers whether the bill is paid.*
7. **Watcher:** reopened bills keep closing by themselves until PR 2; order #6647's group, PR 1, 2b.3, PR 2, then 3-i-a. *Recommended: yes.*
