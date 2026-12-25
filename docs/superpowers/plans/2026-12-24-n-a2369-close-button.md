# A2369: a change by staff never closes a bill; a button does

**Rule** (owner, 24 December 2026): `~/waitron-campaign-shared/edits-never-close-20261224/decision.md`. A payment,
Refund or Keep as tip that settles a bill closes it, as now. A change by staff never does. A guest's own change from
their phone still does.

**Seven pull requests, all fiscal, so the owner lands each.** First bills: **1a** the box, **1a-ii** the day close with a dish
never made, **1b-i** the till's button, **1b-ii** Finish table, **1c** staff changes stop closing. Then **PR 2**, reopened bills, and
**PR 3**, a reopened bill's customer. Never land 1c without 1a and both parts of 1b, so no bill is stuck.

Line numbers are at `8a017dcd6b`. Server paths are under `apps/server/src/`, till paths under `apps/till/src/`. Drawing
notes: `~/waitron-campaign-shared/mockups/2026-12-24-a2369-close-button/NOTES.md`. Lane P's second read:
`~/waitron-campaign-n/receipts/a2369/impeccable-drawing-2.md` ("P2" below).

## Reuse search

`rg` in this worktree for `issueWhenFullyPaid|settleReopenedBill`, `closeZero`, `close-reopened`, `PayEmail`, `renderOrderFoot`,
`emptyOpenBill`, `readCorrectionDue`, `payment_in_flight`, `receipt_no_way`, `undelivered`, `renderInvoicePrinter`,
`unprintedReceipt`, `needsReceiptChoice`, `payInvoiceDeliveryOf`, `readInvoiceDeliveryOptions`; and `docs/developers/shared-pieces.md`. No new route.

| Found | Decision |
|---|---|
| `POST /api/working-orders/:id/payments` with 0.00 (`closeZeroBill`, `bill-payments.ts:319`) and the till's `closeZeroBill` (`api/client.ts:399`), which repeats an unanswered request | **Extended**: the first-bill button |
| Counter Pay with its saved basket (`bill-payments.ts:692`) closes an order its money covers | **Used** when the Counter's basket has unsaved changes |
| Finish table's window (`widgets/finish-overpaid-sheet.ts`), which settles overpaid bills one by one and then calls `finishTable` | **Extended** (1b-ii): it also closes exactly paid bills. `finishTable` and its dish dialog do not change |
| The "Customer document" window as after a refund (`undelivered`, `widgets/settlement-document-dialog.ts:790`), and its printer picker (`renderInvoicePrinter`, `screens/till-ticket-view.ts:384`) | **Extended** (1b-i): "Bill closed.", the picker and print, for a close with no printer. The refund's window does not change |
| The email window (`widgets/invoice-email-dialog.ts`) | **Extended**: its main button can say "Close and email" |
| `PayEmail`, `printOwedReceipt`, `#showTicket` | **Used**: email, paper, opening the window |
| `needsReceiptChoice` (`widgets/pay-delivery.ts:35`), `payInvoiceDeliveryOf` (`state/pay-invoice-choice.ts:55`), `readInvoiceDeliveryOptions` (`screens/invoice-details-view.ts:83`) | **Used**: which printer counts, for a receipt and an invoice; whether email is possible |
| The red box after Close without paying (`unprintedReceipt`, `state/counter-error.ts:15`) | Not used in the end (1b-ii): Finish table can have several documents to name, so it has its own `undelivered` beside it |
| Words: `order.payment_in_flight`, `payment.receipt_no_way`, `document.no_receipt_printer_assigned`, `paid.receipt_not_sent`, `deferred_close.close` | **Used**. New: "Close and print", "Close and email", "Bill closed.", and Finish table's rows |
| `emptyOpenBill` (`state/bill-state.ts:205`), `reopened` on the till's bill | **Used**: which open bills the window closes |
| `POST …/close-reopened` (`bill-reopen-api.ts:88`); `closeSettledReopenedBill`, `readCorrectionDue` (`bill-reopen-close.ts`) | **Used** in PR 2 |
| Print the bill; Close without paying; `POST /api/bills/:id/close` | Not used: refuses when nothing is owed; removes unserved dishes; empty bills only |

## Current design

- **Approved by the owner on 24 December, 15:59,** with two changes: the words of the pair, and no printer. Both are redrawn; lane P's third
  read found nothing material.
- 1b-i: `1`, `1b`, `1c`, `1d-no-printer-assigned`, `1d-no-printer-assigned-pressed`, `1e`. 1b-ii: `5`. PR 2: `2`, `2c`, `4a` to `4d`, and `5`'s reopened row. PR 3: `2d`.
  Unchanged today: `3a`, `3b`. `2b` (Close, no changes) is lane L's 3-i-a.
- `1d-no-printer-assigned-pressed` shows a closed bill under the Customer document window. The first drawing, where the bill stayed open with Pay's
  crossed-out printer button, is replaced.
- They replace part of frame 2 and §2.3 of `2026-12-08-one-refund-window-design.md`, and O19's closing after an edit.

**Pieces used:** `widgets/order-foot.ts` (`wt-foot-button-bar`, `wt-button`), `screens/bill-money-notice.ts`,
`widgets/settlement-document-dialog.ts` with `screens/till-ticket-view.ts`'s printer picker, `widgets/invoice-email-dialog.ts`,
`screens/till-document-delivery.ts`, `widgets/finish-overpaid-sheet.ts`, `state/table-precedence.ts`, `state/floor-look.ts`, `floor-key.ts`,
`screens/table-bill-controls.ts`. No new component.

## Everything that closes a bill today

**Keeps closing**, besides the day close, Print the bill and Defer payment:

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

**Stops closing in 1c** (staff changes)

| Press | Where |
|---|---|
| Cancel one dish or several, table and Counter | `line-cancel-api.ts:106`, `cancel-items-api.ts:125` |
| Discount, Free, an extra's Cancel; remove a discount | `adjustments-api.ts:265`; `bill-discounts-api.ts:124` |
| Discard, save, split or send an order; edit or swap a dish | `adjustments-api.ts:200`; `till-draft-routes.ts:271`, `:351`, `:482`; `till-order-line-routes.ts:249` |
| Move dishes (both bills); join; split a table | `till-bill-move-routes.ts:137`, `:138`, `:218`; `till-table-routes.ts:780` |
| Counter: save, send | `working-order-held-write.ts:145`; `working-order-counter.ts:305` |
| **Payment recovery job**, sent Counter orders with no receipt | `bill-payments-loop.ts:219-288`, due at every restart (`boot.ts:2159`) |

**Guests:** no guest cancel or change is on main; tell lane I theirs must call `issueWhenFullyPaid`.

**Also wait for the bill to close:** the Counter's hand-over (`working-order-counter.ts:518`); a phone's scan of the table
(`guest-visit.ts:92`); a deferred payment's and a walkout's own closing of the table (`deferred-close.ts:447`, `unpaid-departure.ts:290`).

## 1a: the box closes an exactly paid bill when asked (fiscal)

1. **The button's route** (`close-paid-bill.test.ts`). `closeZeroBill` checks what is outstanding, not the total, and stops
   passing a zero price.
   - One record however often it is pressed, by one till or two at once. Owing or overpaid: refused. Card or refund under
     way: `order.payment_in_flight`, `bill.refund_in_progress`.
   - 0.00 with no payment; 0.00 with all money given back; covered by an advance alone; a pay-first table or Counter order
     with an unsent dish, which the press sends to the kitchen. A new dish on a *sent* Counter order: still `bill.unsent_dishes`.
   - One clock refusal and one fingerprint refusal.
   - **It needs only `take-orders`,** with no `payment.take` and no cash or card check. A reopened bill at 0.00 still asks for a
     payment's rights, as before.
2. **Its date.** A table bill: as today. A Counter order: the day its latest payment was accepted, as the recovery job
   dates it (`datedByLatestAcceptance`), here and at `bill-payments.ts:692`. Late and quarter-end dates are tested once,
   where the date is worked out; the button and the day close get one late case each.
3. **Day close** (`close-of-day.ts:130`). A Counter order that took a payment and is exactly paid: issued and handed over. At
   0.00 holding no money (none taken, or all of it given back): left alone, as on main; moved to 1c (watcher). At 0.00 holding
   only a tip: issued (watcher, 18:10). Owing: left alone, as now. The close passes the date: a
   Counter order by its latest payment, or its day's end when only an advance covers it; an overpaid one and a table bill by
   their day's end, as now. Every Counter order with a kitchen ticket that the close issues is
   handed over, at 0.00 too.
   - **When it was settled:** the last payment's time, so Bills closed counts it on the day it was paid. An overpaid one keeps its day's end
     (2 December spec, section 6).
   - **Leave `closeOfDayEnd` as it is.** I removed its Counter exception and `close-of-day.every-path.later-sale-date.test.ts:256` failed.
   - **A dish never made still leaves the bill open** (`:120`), as decided on 19 November, until 1a-ii.

Land-check:
product: 120-200
tests: 800-1350
files:
- apps/server/src/bill-left-open.later-sale-date.test.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/bill-payments-api.ts
- apps/server/src/bill-payments.ts
- apps/server/src/close-bill-access.ts
- apps/server/src/close-of-day.every-path.later-sale-date.test.ts
- apps/server/src/close-of-day.later-sale-date.test.ts
- apps/server/src/close-of-day.test.ts
- apps/server/src/close-of-day.ts
- apps/server/src/close-paid-bill.test.ts
- apps/server/src/fingerprint-refusal.implicit.test.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/sale-day.ts
- apps/server/src/take-payment-permission.test.ts
- apps/server/src/testing/exactly-paid-fixture.ts
- apps/server/src/till-api.profile-actions.test.ts
- docs/backlog.md
- docs/backlog/fiscal.md
- docs/developers/conventions-ui.md
- docs/superpowers/plans/2026-12-24-n-a2369-close-button.md
- packages/fiscal-verifactu/test/invoice-records.ts

## 1b: the till's button, then Finish table (fiscal, two pull requests)

**1b-i** is the button, on tables and the Counter: T1, T2, T4, T6. **1b-ii** is Finish table: T5 (T3 was cut). Drawings: the owner, 24 December, 15:59.
Cleared by the watcher at 16:30 with six edits, all in here. Neither lands before 1a (#7101). Between the two, Finish table refuses an exactly
paid bill as today, and the button is there to close it.

Line numbers are at `daa695a4fc`; read there, not run. Till paths are under `apps/till/src/`. "P3" is lane P's third read,
`~/waitron-campaign-n/receipts/a2369/impeccable-drawing-3.md`.

### What staff see

1. **When the button shows.** An open bill with dishes, not `reopened`, nothing left to pay, not overpaid, no card or refund under
   way. Read a waiting card from `reserved`: `outstanding` says 0.00 while a card is waiting.
   - At a table, and on a Counter that sends first: nothing unsent.
   - On a Counter that takes payment first, the dishes are unsent by nature. The press first runs what Pay runs today
     (`screens/till-counter-bill-pay.ts`: save the basket, late send, allergy, invoice choice), then closes. If the saved order turns out
     to owe money, Pay opens as today. Without this, a free Counter order would have no button.
2. **The words**, the same for a receipt and a full invoice:

   | This device | Foot |
   |---|---|
   | Prints | **Close and print**, **Close and email** |
   | May print, no printer assigned | The same two, and nothing about the printer. Print closes the bill, then the window in point 4 opens |
   | May not print | **Close and email** alone |
   | Neither | "The receipt cannot be printed or emailed." above **Close bill**. The receipt is listed under Alerts |

   A switched-off printer counts as "Prints": its job waits. Whether email is possible comes from `readInvoiceDeliveryOptions`
   (`screens/invoice-details-view.ts:83`). The buttons are greyed while it is read; if the read fails, email is offered.
3. **Close and email** opens today's email window, whose main button says the same. The bill closes, then the email goes. A refused close
   stays in that window, in red. If the email fails, the window in point 4 opens with "Receipt not sent". A till that may not
   print cannot email from that window (`emailAction`, `screens/till-ticket-view.ts:210`), so it gets the red line on the order instead.
4. **The window after a close with no printer** is frame `1d-no-printer-assigned-pressed`: "Bill closed.", the red line, "Receipt printer: None",
   "Send by email", Done. No Receipt or Full invoice choice, no closing sentence.
   - It is the refund's version of the "Customer document" window (`undelivered`, `widgets/settlement-document-dialog.ts:790`, state
     `TillApp.settlementDocument`), opened through `#showTicket` (`till-app.ts:5465`) with "Bill closed." where the refund's words go.
   - **Added, for a close only:** the window's own printer picker (`renderInvoicePrinter`, `screens/till-ticket-view.ts:384`) and, once a
     printer is picked, "Print on Barra" for it; the red line then goes. After a refund the window stays as it is.
   - "Send by email" opens the email step with today's words, not "Close and email": the bill is already closed.
   - The first paper is the original (`enqueueOriginalReceipt`, `apps/server/src/receipt-print.ts:845`); a second press queues nothing.
     Done after picking a printer prints it too, because the receipt is still owed.
5. **The alert needs no new code.** When the device that closes the bill cannot print, the box lists the receipt as it closes the
   bill (`recordUndeliveredUnlessPrintable`, `apps/server/src/receipt-undelivered.ts:45`) and clears it once printed or emailed.
6. **A full invoice.** Pressing print when the saved choice is email, or the other way round, saves the new choice first, as Pay does
   (`widgets/pay-delivery.ts` `proceed`). If that save is refused, nothing closes.
   - **Which printer counts as assigned:** the one `payInvoiceDeliveryOf` names (`state/pay-invoice-choice.ts:55`): the invoice's saved printer, else
     this device's invoice printer when another device saved the choice, else its receipt printer.
   - So an invoice saved for an A4 printer shows "Close and print", prints there and opens no window, on a till with no
     receipt printer. A receipt still needs the receipt printer (`needsReceiptChoice`, `widgets/pay-delivery.ts:35`).
7. **Finish table** (1b-ii).
   - An exactly paid bill opens its window, where today it gives a refusal (`finishBlocker`, `state/bill-state.ts:64`; `screens/finish-table.ts:248`).
   - Rows: **Receipt to print**, or **Receipt to issue** when the till may not print it or it goes by email (a till that may print but has no printer assigned still says "to print"); "Invoice to..." for a full invoice. An empty
     bill (`emptyOpenBill`) gets no row and is not closed. A reopened bill: as today.
   - While the bills close, Finish table stays teal with its spinner, keeps focus and ignores presses.
   - **Finish** closes the listed bills one at a time through the button's route, prints each, then calls `finishTable`.
   - **Dishes not yet served come after the closes** (settled 24 December, while building). The box refuses `party.bill_outstanding`
     for any open bill with dishes before it lists what is unserved, and lists that only for closed bills (`finish-party-service.ts`), so
     asking about dishes first would need a box change. Today's dish window then opens unchanged. Back from it leaves the bills closed and
     the table open.
   - **No printer:** no "Customer document" window; the Finish window still lists the bills. Every bill closes, the table finishes, and the
     till's red box says once "Receipt could not print.", or "Receipts could not print." for more than one, and why. A full invoice says "Full
     invoice not delivered." and why; with a receipt as well, the receipt and its reason come first, then "Full invoice not delivered."
     (`undelivered`, `state/counter-error.ts`). It waits for the end: the table finished, the dish window left with Back, or `finishTable` refused, when it is said together
     with that refusal. The receipts stay under Alerts. Anyone who wants email presses the
     bill's own button first.
   - One refused: stop, say why on the red line, read the edits and the bills again. Bills already closed stay closed and read Paid. If the person leaves the
     table or signs out part way, stop there too.
   - No answer: the bill is read again. Once it is read as closed, now, after Try again or on opening the table again, the till asks for its receipt with
     `printOwedReceipt`, which prints it only if it is still owed.
8. **The box refuses a stale Counter order** with `working_order.out_of_date`. Today it checks only a table's order (`requireOrderBillEditor`,
   `apps/server/src/bill-editing.ts:209`). **The settled answer comes first**, so a stale screen on a closed bill gets its receipt, not a refusal.

**Until 1c is on main, a bill showing the button can still close by itself:** a second change by staff, or the recovery job at a
restart or when the clock is confirmed. Pressing then answers that same receipt and files nothing.

### Tasks

Failing tests first, one run at a time: `pnpm --filter @waitron/till exec vitest run <files> --maxWorkers=2` (`@waitron/server` for the box), then
that package's `typecheck`. "Beside" means in separate worktrees. Sizes are estimates: product lines / test lines.

#### 1b-i

**T1. The box refuses a stale Counter order (30 / 140).** Beside T2.
- `closeZeroBillIn` calls a check in `close-bill-access.ts` after `requirePayableBill`, which already reads `revision`. `bill-payments.ts` has 16
  lines left and `bill-payments-api.ts` 3, so each gets one or two; count again after 1a's last fixes.
- **Ordinary Pay sends the revision too.** On a sent Counter order whose total is 0.00, `#payWholeBill` sends 0.00 (`api/client.ts:801`): Collect in
  cash or a typed card (`screens/till-counter-tender.ts:910`), and the reader's `pay` with no basket (`api/client.ts:433`). Both pass it. Paying from
  the basket (`:272`) sends a share with the basket's own revision, so nothing changes there.
- Tests, `close-paid-bill.test.ts`: a discount from another till, then a stale press: refused, nothing filed; the fresh press closes; a stale
  press on a closed bill: 200, same receipt; a Counter close with no revision: `management.request_invalid`; a table needs none; **a reopened Counter
  order at 0.00 still closes from ordinary Pay**; a pay-first order of free dishes closes and its dishes reach the kitchen.
  `api/client.test.ts`: at 0.00, Collect and the reader both carry the revision.

**T2. The closing flow, its words and the window (230 / 330).** Beside T1.
- New `state/close-paid-bill.ts`: which buttons, which printer, the press, a refusal, an answer that never came.
  Then the till reads the bill again: closed, it sends the same request again, which files nothing, and prints or emails as pressed; still
  open, it says "The box did not answer." and the buttons stay. `invoice-email-dialog.ts` takes its button's words, and its buttons stack on
  an upright phone (`stackOnPhone` on the shared `wt-invoice-email-dialog`). `settlement-document-dialog.ts` (923 lines) gets point 4.
- Tests, `state/close-paid-bill.test.ts`: each row of the table; two quick presses send one close; close refused; email failed, on a till that
  may print and one that may not; **an A4 invoice on a till with no receipt printer prints there, no window**; an invoice's choice changed, and
  its save refused; the person signs out while it runs. `settlement-document-dialog.test.ts` and its a11y file: the frame's five parts and nothing
  else; a printer picked, then printed once; the email step's words; the refund's window unchanged.

**T4. The table's foot (90 / 180).** After T2.
- `widgets/order-foot.ts`, `screens/table-order-foot-options.ts`, `screens/till-table-order-pay-summary.ts`, `screens/table-order-dock.ts`; a few lines in
  `till-app.ts` (6,701 of 6,750) and `screens/till-table-order-screen.ts` (1,603 of 1,610).
- The wide till's amber "No receipt printer" line is not shown on a till that may not print (`screens/till-table-order-menu-pane.ts:141`), as
  the drawing notes ask.
- Tests, `widgets/order-foot.test.ts`, its a11y file, `screens/till-table-order-screen.order-foot.test.ts` and new
  `till-app-close-paid-bill.test.ts`: the four devices; no printer, then print from the window; adding a dish brings back Pay and
  Send; a waiting card shows no button; Finish table's button appears after the close; the amber line.

**T6. The Counter's foot.** After T1 and T4.
- `widgets/tender-pay.ts` is full: the Counter's foot moves to new `widgets/tender-pay-counter-foot.ts`, and what decides and runs its closing
  buttons is new `screens/counter-paid-bill.ts`. `screens/till-counter-screen.ts` (1,000) gets no net line.
- `counterZeroPay`, `counterZeroTender` (`state/table-pay-quote.ts`), `zeroClose` (`till-pay-views.ts`, `widgets/bill-pay-dialog.ts`,
  `widgets/bill-pay-entry.ts`) and `quietZeroPay` (`widgets/quiet-pay.ts`) **stay**, for a reopened Counter order at 0.00 with a set menu: it gets
  no closing button until PR 2, and Pay's Confirm closes it. `closeZeroOnReader` (`state/whole-bill-pay.ts`) stays for a reopened table bill at
  0.00 until PR 2.
- **Send alone**, as at a table, when nothing is owed and a dish is unsent: a Counter that sends first, or a sent order given a new free dish. An
  order the box reads as reopened keeps Pay. View payments stays under the totals.
- **The check window** that asks for a name or allergies before a pay-first close carries the words of the button pressed.
- **After a close nothing opens, as at a table** (the watcher, 24 December, 23:13): the order is let go and the Counter is ready for a new one.
  With no printer, or a failed email, point 4's window still opens.
- **A full invoice stays a full invoice** where Pay kept it: on a set menu closed before it is sent, and on any sent order. Ordinary free dishes
  closed before they are sent get a receipt, as Pay gave them.
- When the box issues the document as the basket is saved, the Customer document window opens, as on main, and nothing is closed again.
- Tests: new `till-app-close-counter-bill.test.ts`. `till-app-counter-payment-window.test.ts` keeps what it promises for a free set menu, now on a
  reopened one, and the same from the button: one close, one receipt, the basket let go, a refusal said. A pay-first basket not yet saved; an
  order that owes after saving opens Pay; a stale order is refused and read again.

**Pictures for lane P.** 390 light in English and Spanish unless it says more; one dark of each at 390.
1. The table's foot with both buttons, also at 1024, and at 390 in Galician. 2. May not print. 3. Neither way.
4. The email window, an address typed. 5. No printer, after the press, also at 1024; then with a printer picked.
6. The Counter's foot, also at 1024. 7. A full invoice's foot.

Then two last tests (40 lines): two tills pressing at once put one original on paper; the new words exist in every till language.

Design rule change: P3's Text 1: Finish table takes Pay and Send's place once every bill with dishes is paid in full **and closed**.
Design rule change: P3's Text 2, its first-bill, email window, no-printer, may-not-print and neither-way lines (its reopened lines wait for PR 2).
Design rule change: P3's Text 9, the Order screen's pointer to frames `1` to `1e`.

Land-check:
product: 700-1050
tests: 1800-3600
files:
- apps/server/src/bill-payment-types.ts
- apps/server/src/bill-payments-api.ts
- apps/server/src/bill-payments.ts
- apps/server/src/close-bill-access.ts
- apps/server/src/errors.ts
- apps/server/src/close-paid-bill.test.ts
- apps/server/src/close-of-day.later-sale-date.test.ts
- apps/server/src/collect-by-invoice.test.ts
- apps/server/src/counter-handover.test.ts
- apps/server/src/pay-owing-nothing.test.ts
- apps/server/src/testing/exactly-paid-fixture.ts
- apps/server/src/till-sales.disk-full.test.ts
- apps/till/src/api/client.ts
- apps/till/src/api/client.test.ts
- apps/till/src/state/close-paid-bill.ts
- apps/till/src/state/close-paid-bill.test.ts
- apps/till/src/state/table-pay-quote.ts
- apps/till/src/state/till-app-types.ts
- apps/till/src/screens/table-order-dock.ts
- apps/till/src/screens/table-order-foot-options.ts
- apps/till/src/screens/table-paid-bill.ts
- apps/till/src/screens/till-counter-bill-pay.ts
- apps/till/src/screens/till-counter-screen.ts
- apps/till/src/screens/till-counter-tender.ts
- apps/till/src/screens/till-table-order-menu-pane.ts
- apps/till/src/screens/till-table-order-pay-summary.ts
- apps/till/src/screens/till-table-order-screen.ts
- apps/till/src/screens/till-table-order-screen.order-foot.test.ts
- apps/till/src/widgets/invoice-email-dialog.ts
- apps/till/src/widgets/invoice-email-dialog.test.ts
- apps/till/src/widgets/order-foot.ts
- apps/till/src/widgets/order-foot.test.ts
- apps/till/src/widgets/order-foot.a11y.test.ts
- apps/till/src/widgets/order-foot.test-helpers.ts
- apps/till/src/widgets/service-period.ts
- apps/till/src/widgets/settlement-document-dialog.ts
- apps/till/src/widgets/settlement-document-dialog.test.ts
- apps/till/src/widgets/settlement-document-dialog.a11y.test.ts
- apps/till/src/widgets/tender-pay.ts
- apps/till/src/widgets/tender-pay-counter-foot.ts
- apps/till/src/till-app.ts
- apps/till/src/till-pay-views.ts
- apps/till/src/till-screen-bodies.ts
- apps/till/src/till-app-bill-payments.test.ts
- apps/till/src/till-app-close-paid-bill.test.ts
- apps/till/src/till-app-copied-bill.test.ts
- apps/till/src/till-app-counter-payment-window.test.ts
- apps/till/src/till-app-pay-for-items.test.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/order*
- apps/till/src/i18n/strings/pay*
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/gl/table-service.md
- apps/till/src/i18n/strings.test.ts
- apps/till/src/invoice-choice-requests.test.ts
- apps/till/src/screens/counter-paid-bill.ts
- apps/till/src/screens/counter-set-menu-prices.ts
- apps/till/src/screens/till-counter-placement.ts
- apps/till/src/state/counter-nothing-to-pay.ts
- apps/till/src/till-app-close-counter-bill.test.ts
- apps/till/src/till-app-counter-move-station.test.ts
- apps/till/src/screens/counter-order-check.ts
- docs/backlog/fiscal.md
- docs/developers/conventions-ui.md
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- packages/ui/src/components/wt-invoice-email-dialog.a11y.test.ts
- packages/ui/src/components/wt-invoice-email-dialog.test.ts
- packages/ui/src/components/wt-invoice-email-dialog.ts
- docs/superpowers/plans/2026-12-24-n-a2369-close-button.md

#### 1b-ii

**T3 was cut.** It was to move the overpaid part out of `screens/finish-table.ts` to make room under the 1,000-line limit. The new steps went
into their own file instead, so `finish-table.ts` stays under the limit and nothing had to move.

**T5. Finish table closes paid bills (120 / 240).** After T2.
- New `screens/finish-paid-bills.ts`; `screens/finish-table.ts`, `widgets/finish-overpaid-sheet.ts`, `state/bill-state.ts`.
- Order: close and print each paid bill, then `finishTable`, then its dish window if a dish is unserved.
- Tests, new `till-app-finish-paid-bills.test.ts` and `state/bill-state.test.ts`: two bills with a printer; two without: both close, the table
  finishes, one red box, no window; an A4 invoice with no receipt printer prints and is not in that box; the second refused; an empty bill beside
  a paid one; a paid bill beside one that owes (today's refusal) and beside an overpaid one; may not print; signing out between bills;
  a paid bill with a dish not yet served, with and without a printer; a full invoice with no printer, alone and beside a receipt; the spinner;
  a close with no answer, found closed later; a stale edit, then a second press; a bill from the copy; your own unsent dish, saved or put
  aside; a whole payment with no answer.
- Added by the watcher, its own commit: a sent Counter order's top bar stopped 12 px short of the right edge (`widgets/basket-styles.ts`).

**Pictures for lane P.** 390 light in English and Spanish, one dark of each at 390: a bill to print beside a paid one, also at 1024;
"Receipt to issue"; the floor after finishing two bills with no printer, and after a full invoice with none; the spinner; the second bill
refused.

Design rule change: P3's Text 9, Finish table's rows "Receipt to print" and "Receipt to issue", and the Overpaid bills pointer to frame `5`.
Design rule change: with no printer the Finish window still opens and lists the bills; no "Customer document" window opens. Finish table closes
every bill, with its spinner while it does, then says once, in the floating red box, "Receipt could not print." or "Receipts could not print.",
or "Full invoice not delivered." for a full invoice, and the reason (the watcher, 24 December, 16:30; the words, lane P, 25 December).

Land-check:
product: 380-550
tests: 700-900
files:
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/gl/table-service.md
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/order-eu.ts
- apps/till/src/i18n/strings/order-gl.ts
- apps/till/src/i18n/strings/order.ts
- apps/till/src/i18n/strings/pay-gl.ts
- apps/till/src/i18n/strings/pay.ts
- apps/till/src/screens/finish-paid-bills.ts
- apps/till/src/screens/finish-table.ts
- apps/till/src/screens/table-order-foot-options.ts
- apps/till/src/screens/table-paid-bill.ts
- apps/till/src/screens/till-counter-screen.phone-edge.test.ts
- apps/till/src/screens/till-table-order-pay-summary.ts
- apps/till/src/state/bill-state.test.ts
- apps/till/src/state/bill-state.ts
- apps/till/src/state/close-paid-bill.ts
- apps/till/src/state/counter-error.ts
- apps/till/src/till-app-counter-pay-window-back.test.ts
- apps/till/src/till-app-finish-paid-bills.test.ts
- apps/till/src/till-app.ts
- apps/till/src/widgets/basket-styles.ts
- apps/till/src/widgets/counter-error-message.ts
- apps/till/src/widgets/finish-overpaid-sheet.ts
- apps/till/src/widgets/finish-refund-list.ts
- docs/backlog/fiscal.md
- docs/superpowers/plans/2026-12-24-n-a2369-close-button.md

## The full invoice first, at the Counter (25 December)

**The need.** Owner, 25 December, 09:50, about the Counter's closing buttons: "Show the invoice first". When a Counter order will close as a
full invoice, its foot says so above **Close and print**, with **Receipt instead**.

1. **The line** is Pay's own (`till-pay-invoice-line`: customer, **Change**, **Receipt instead**), above the buttons at every width; a refusal
   sits between the two. No new piece and no new words.
2. **When.** Whenever the order shows its closing buttons and will close as a full invoice. Ordinary dishes not sent that come to 0.00 close
   with a receipt, so they show none. A reopened order still opens Pay.
3. **Receipt instead** is offered only where the box allows it: no payment other than an advance, and not over the limit for a receipt.
   It saves the receipt while the buttons are grey, and keeps a dish not saved yet unless another till changed the order, as every save does.
   Meanwhile **Change** and **Receipt instead** fade.
4. **Change** keeps the new customer on the till until the close, which saves it first.
5. The line ignores both presses from the first moment of a close.
6. **Another till changed the order:** once it is read again, an invoice this till had already saved is let go, so an old address never goes
   out over a corrected one and a press is not refused for ever. A customer not saved yet is kept.
7. **A till that may not take orders** shows the customer only, and only the way the invoice is already saved for: the box needs `take-orders`
   to change either. Saved for email, the line shows the address, and **Close and email** sends there without asking.

A table's paid bill and Finish table do not change.

_25 December: true of the Counter's pull request (#7195) only. A table's paid bill shows the invoice from the next section on; Finish table
still does not change._

Design rule change: a Counter order that closes as a full invoice shows Pay's invoice box and Receipt instead above its closing buttons.

Land-check:
product: 100-190
tests: 330-560
files:
- apps/server/src/guide/*/table-service.md
- apps/till/src/screens/counter-paid-bill.ts
- apps/till/src/screens/till-counter-bill-pay.ts
- apps/till/src/screens/till-invoice-recipient.ts
- apps/till/src/state/close-paid-bill.test.ts
- apps/till/src/state/close-paid-bill.ts
- apps/till/src/state/counter-nothing-to-pay.ts
- apps/till/src/state/pay-invoice-choice.ts
- apps/till/src/till-app-close-counter-bill.test.ts
- apps/till/src/till-app.ts
- apps/till/src/widgets/order-foot.ts
- apps/till/src/widgets/pay-invoice-line*.ts
- apps/till/src/widgets/tender-pay-counter-foot.ts
- apps/till/src/widgets/tender-pay.ts
- docs/backlog/fiscal.md
- docs/compliance/2026-11-19-adviser-meeting.md
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- docs/superpowers/plans/2026-12-24-n-a2369-close-button.md

## The full invoice first, at a table (25 December)

**The need.** The watcher's next step after the Counter's (#7195), not something the owner has asked for. A table's paid bill that will close
as a full invoice shows the same box above **Close and print** and **Close and email**: the customer, **Change** and **Receipt instead**.

1. **The box and its rules are the Counter's**, moved to where both screens use them (`PaidBillClose.closes()`, `renderOrderFoot`). No new
   piece and no new words. The Counter does not change.
2. **Receipt instead** follows the Counter's rule: no payment other than an advance, and not over the limit for a receipt. When the
   payments could not be read, it is not offered.
3. **The customer page**, opened from the box or from **⋮**, offers Receipt instead on a paid table bill only where the box does. A bill with
   money left to pay keeps the page as it was.
4. **Change saves at once**, as a table always has. After that save, or Receipt instead, the closing buttons stay grey until the bill has been
   read again, and its dishes too after Receipt instead above the buttons or a save with no answer. Before, the till read only the bill, and a bill brought to 0.00 by a discount showed **Pay** at its full price.
5. **A till that may not take orders** shows the customer only, and only the way the invoice is already saved for. Before, it offered both,
   and the box refused the one not saved.
6. **A discounted bill that still owes** keeps its amount on **Pay** after its customer is changed. Before, the till read the bill again but
   not its dishes, and showed the dishes' full price until the next read (added 25 December, cleared by the watcher at 18:55). After an
   invoice choice saved inside Pay the till now reads the dishes at once too; the full price can still show until they arrive (from the review).
7. **While a save or a close is out**, the bill's closing buttons stay grey, also after a visit to another bill, and a second change to that
   bill does nothing. **Finish table** does not close a bill while its invoice change is being saved (from the review).

**Print the bill** does not change, nor does **Finish table** beyond point 7.

Design rule change: a table's paid bill that closes as a full invoice shows the same invoice box above its closing buttons as the Counter
does. On such a bill the customer page offers Receipt instead only where the box does.

Land-check:
product: 160-240
tests: 280-480
files:
- apps/server/src/bill-payments.card.test.ts
- apps/server/src/guide/*/table-service.md
- apps/till/src/screens/counter-paid-bill.ts
- apps/till/src/screens/finish-paid-bills.ts
- apps/till/src/screens/table-order-dock.ts
- apps/till/src/screens/table-paid-bill.ts
- apps/till/src/screens/till-invoice-recipient.ts
- apps/till/src/screens/till-table-order-pay-summary.ts
- apps/till/src/screens/till-table-order-screen.order-foot.test.ts
- apps/till/src/state/close-paid-bill.test.ts
- apps/till/src/state/close-paid-bill.ts
- apps/till/src/state/pay-invoice-choice.ts
- apps/till/src/till-app-close-paid-bill.test.ts
- apps/till/src/till-app-pay-invoice.test.ts
- apps/till/src/till-app.ts
- apps/till/src/widgets/order-foot.ts
- apps/till/src/widgets/tender-pay-counter-foot.ts
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- docs/superpowers/plans/2026-12-24-n-a2369-close-button.md

## 1c: staff changes stop closing first bills (fiscal, after both parts of 1b)

1. **Each row of the second table:** still open, no record, no `invoice`. One such case per edit. Hand-over of a paid open Counter
   order is refused until the press, then served.
2. **Reopened bills keep closing by themselves until PR 2** (watcher, 15:11): the staff call sites use one small helper that closes
   only a reopened bill (new `close-reopened-after-change.ts`); PR 2 deletes it.
3. **The recovery job goes,** or it would close an order staff left exactly paid: its block, `counterReceipts` and its use in `boot.ts`.
4. **Free Counter orders at the day close: only if the owner says yes.** Once staff changes stop closing bills, nothing else closes
   one that nobody presses; if no, it stays open on the waiting list. The watcher's question for him: "A dish is given away at the
   counter and the order comes to 0.00. If nobody closes it, does the day close issue its 0.00 receipt, as for a table?" The code and
   tests taken out of 1a are in `~/waitron-campaign-n/receipts/a2369/free-counter-orders.patch`; add those files to Land-check then.
5. **Guides,** `guide/{en,es,ca,ca-ES-valencia,gl}/table-service.md`; in English, lines 38, 189, 896, 1292 and 1456, and Finish table.
   Dated pointers at O19, §2.3 and frame 2, and at the 9 December notes of the sent-dish spec.
6. **Till code this leaves for reopened bills only,** until PR 2 deletes it: what each change does with the `invoice` in its answer. Under
   `apps/till/src/`: `state/counter-round.ts`, `state/bill-discounts-controller.ts`, `screens/till-counter-placement.ts`,
   `screens/till-adjustments.ts`, `screens/item-cancellation.ts`, `screens/table-bill-actions.ts`, `screens/table-draft-send.ts`. Read, not run.

**Tests that change on purpose.** Old: closes, answers an invoice, one record. New: open, no record. With closing off for first bills
only, **126 tests in 28 files** failed (at `572ef109d0`; count again after 1a):

- *The rule itself:* `till-bill-move-paid` 3, `bill-discounts-api` 3, `bill-discounts-give.free` 1, `line-cancel-api` 6,
  `cancel-items-api` 2, `till-api.counter-round` 2, `.drafts` 2, `.move-dishes` 2, `.sale-flow` 2, `.bill-actions` 1,
  `split-table.fiscal` 5, `draft-split` 2, `bill-payments-api` 15, `bill-unsent` 3, `bill-overpaid` 1, `advance-final` 2,
  `adjustments-api` 13, `adjustments-bill-payments` 4, `adjustments-report` 1, `bill-discounts-crystallise.refusals` 1.
- *An edit was only the way to a receipt; press the button, keep every other check:* `receipt-undelivered` 23,
  `receipt-language` 4, `made-here.routes` 3, `reopened-bill-money` 1, `zone-economic-boundaries` 1.
- *Refusals while an edit files; the edit no longer files, so these go:* `fingerprint-refusal.implicit` 13, `clock-unconfirmed-gate` 7,
  `clock-behind-stop.records` 3. 1a holds the button's two. Keep any case where a payment files.
- *The job itself:* `bill-unsent.test.ts:505-562` becomes a Send during a clock wait, then the button and, in a second case, the day
  close. `boot.start-clock-gate.test.ts:108-116` and `:367-382` go, and the job's comparison in `close-paid-bill.test.ts`.

No golden hash, `inmutabilidad` or `scripts/` guard changes. `unpaid-departure.test.ts` should not change either.

Land-check:
product: 120-250
tests: 350-650
files:
- apps/server/src/line-cancel-api.ts
- apps/server/src/cancel-items-api.ts
- apps/server/src/adjustments-api.ts
- apps/server/src/bill-discounts-api.ts
- apps/server/src/till-draft-routes.ts
- apps/server/src/till-order-line-routes.ts
- apps/server/src/till-bill-move-routes.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/working-order-held-write.ts
- apps/server/src/working-order-counter.ts
- apps/server/src/close-reopened-after-change.ts
- apps/server/src/bill-payments-loop.ts
- apps/server/src/boot.ts
- apps/server/src/close-paid-bill.test.ts
- apps/server/src/till-bill-move-paid.test.ts
- apps/server/src/bill-discounts-api.test.ts
- apps/server/src/bill-discounts-give.free.test.ts
- apps/server/src/bill-discounts-crystallise.refusals.test.ts
- apps/server/src/line-cancel-api.test.ts
- apps/server/src/cancel-items-api.test.ts
- apps/server/src/till-api.counter-round.test.ts
- apps/server/src/till-api.drafts.test.ts
- apps/server/src/till-api.move-dishes.test.ts
- apps/server/src/till-api.sale-flow.test.ts
- apps/server/src/till-api.bill-actions.test.ts
- apps/server/src/split-table.fiscal.test.ts
- apps/server/src/draft-split.test.ts
- apps/server/src/bill-payments-api.test.ts
- apps/server/src/bill-unsent.test.ts
- apps/server/src/bill-overpaid.test.ts
- apps/server/src/advance-final.test.ts
- apps/server/src/adjustments-api.test.ts
- apps/server/src/adjustments-bill-payments.test.ts
- apps/server/src/adjustments-report.test.ts
- apps/server/src/receipt-undelivered.test.ts
- apps/server/src/receipt-language.test.ts
- apps/server/src/made-here.routes.test.ts
- apps/server/src/reopened-bill-money.test.ts
- apps/server/src/zone-economic-boundaries.test.ts
- apps/server/src/fingerprint-refusal.implicit.test.ts
- apps/server/src/clock-unconfirmed-gate.test.ts
- apps/server/src/clock-behind-stop.records.test.ts
- apps/server/src/boot.start-clock-gate.test.ts
- apps/server/src/guide/*/table-service.md
- docs/superpowers/specs/2026-12-08-one-refund-window-design.md
- docs/superpowers/specs/2026-12-01-till-sent-dish-sheets-design.md
- docs/superpowers/plans/2026-12-24-n-a2369-close-button.md

## 1a-ii: the day close issues a paid bill with a dish never made (fiscal, being built)

**Needs on main:** 1a. Question 3, the owner, 24 December 15:59: "Issue it, add an alert (Recommended)".

The day close issues an exactly paid bill, table or Counter, although a dish was never sent to the kitchen, sends nothing, and lists the
dish under Alerts by `raiseDishesNotSent` (`dish-not-sent-alert.ts`) with a sentence of its own.
- So is one whose advances cover the whole bill: the guest has paid, though its own invoice comes to 0.00.
- One that owes, is overpaid, or comes to 0.00 with no advance taken off it, stays open with such a dish, as before.
  An advance given back in full takes nothing off. A bill that owes stays open also while an advance is being given back.
- Settling time and hand-over: as in 1a.
- The names come from the dishes `ordersWithUnfiredDish` finds (`unfiredDishes`), so a held course is named, and so is a
  dish the waiter asked for that the pass has not released. The kitchen refuses to start either, so the alert says it "was never told to
  prepare" them, which is true of both.
- A dish taken off sale since does not stop the receipt: the money is already in.
- The alert names each dish as its order line saved it, so a later rename does not change it. The same alert raised at a payment or a
  collection does so too, and now names a variant with its product, "Coffee (Large)".
- **The date:** a dish never sent changes nothing about it. A table bill issued after its business day ended carries that day's end, however it
  is closed and whenever it was paid. The owner chose this on 24 December, 21:20: "Same rule as other
  tables (Recommended)". `closeOfDayEnd` and `datedLate` therefore no longer look at the dishes.
- **Counter orders follow, which the owner was not asked:** one at 0.00 with a dish never sent, closed on a later day by paying 0.00, carries its
  business day's end, as the same order sent does on main. Three kinds: all its money given back; its advance given back and the dishes made free;
  an advance covering it. Only the last can change the tax, when the VAT rate changed in between.
- If an advance is being given back on a fully paid bill with such a dish, the day close tries again every minute and the daily email waits
  for it, as for a bill whose dishes were all sent.
- **One test on main changes by the 15:59 answer:** `close-of-day.test.ts`, "leaves open an exactly paid bill with a dish the kitchen was never
  given, table or Counter", which now expects the receipt and the alert.
- **One test on main changes by the date decision:** `close-of-day.every-path.later-sale-date.test.ts`, "keeps one date when the bill holds a dish
  the kitchen was never asked for, which the close leaves open" (#3398). Opened Monday 16 March and paid in cash on Thursday the 19th, the bill filed
  the 19th alone at 10%; it now files the 17th at 21%, issued on the 19th. It is renamed "files the end of that day when cash pays on Thursday a
  bill holding a dish the kitchen was never asked for".

Land-check:
product: 40-150
tests: 400-750
files:
- apps/server/src/close-of-day.ts
- apps/server/src/working-order-serving.ts
- apps/server/src/working-order-invoice.ts
- apps/server/src/dish-not-sent-alert.ts
- apps/server/src/dish-not-sent-alert.test.ts
- apps/server/src/till-sale.ts
- apps/server/src/collection-release.ts
- apps/server/src/working-order-kitchen-fire.ts
- apps/server/src/till-api.unroutable-dish.test.ts
- apps/server/src/errors.ts
- apps/server/src/close-of-day.test.ts
- apps/server/src/close-of-day.later-sale-date.test.ts
- apps/server/src/close-of-day.every-path.later-sale-date.test.ts
- apps/server/src/testing/later-sale-date-fixture.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/gl/table-service.md
- docs/backlog/fiscal.md
- docs/superpowers/plans/2026-12-24-n-a2369-close-button.md
- docs/superpowers/specs/2026-12-02-overpaid-bills-simpler-design.md

## PR 2: reopened bills, and what is no longer needed (fiscal)

**Needs on main:** 1c, #6647 and the three that land with it, and lane L's Task 2b.3. **Lands before or with** 3-i-a. Product 350-700, tests
800-1,400. Its own read comes later, with its Land-check block naming files.

**A waiter can:** change a reopened bill, see it and its table marked **Receipt to correct** («Corregir el ticket»), and press
**Print corrected receipt** or **Email receipt**.

1. Staff changes stop closing reopened bills; the helper goes. Leaving an unchanged one still closes it and files nothing (§2.3).
2. The button calls `close-reopened`. A repeat after a lost answer is refused `bill.not_reopened` and files nothing; the till
   then reads the bill. The email window's button reads **Email corrected receipt**.
3. 1a's route refuses a reopened bill (`bill.reopened`), so an old 0.00 request sent again cannot close one.
4. Finish table's window also closes a changed, exactly paid reopened bill, by the same call. Its row reads **Corrected receipt to
   print**, or **to issue**.
5. The mark: a new table signal (`packages/shared/src/table-signals.ts`, server and till `table-signals.ts`), solid amber, below Not
   sent: your own work at once, somebody else's a minute after their last change. It and the picker's line come from
   `readCorrectionDue`, which prices the bill and undoes its work: measure the floor read first.
6. **Deleted:** `bill.cancel_would_close`, `closeConfirmed`, `beforeClosing`, the Cancel sheet's question, `billWouldClose`
   (`screens/till-adjustments.ts:466`), `working_order.automatic_settlement`, and the `invoice` in every edit's answer with the till
   code that shows it. From #7057: both invoices in move and join answers, `returnTo`, `#discountSettled`.
   `adjustment.no_longer_applies` stays for the receiving bill.

A further **28 tests in 9 files** failed: `bill-reopen-settle` 6, `bill-overpaid` 6, `bill-reopen-goodwill` 5, `bill-reopen-close` 4,
`bill-reopen-full-invoice-close` 2, `bill-reopen-settle.email-routes` 2, `bill-reopen`, `till-api.table-actions` and
`unpaid-departure` 1 each. The question cases go from `till-app-cancel-sheet`, `cancel-sheet` and `till-app-counter-adjustments`.

Design rule change: a reopened bill's closing buttons, its word Reopened, the picker's line, the amber mark, the Key and the jobs list
(P2, changes 2 to 8); the new frames replace the refund window's `2-reopened` and `2b-reopened-unchanged` (P2, change 9).

## PR 3: a reopened bill's customer (fiscal, later)

Product 350-700, tests 700-1,400. Its own read comes later, with its Land-check block naming files.

**A waiter can:** change the customer, or make it a full invoice, on a reopened bill, and have it filed when the bill closes. Until
then it closes and files at once, as today. On a closed bill it stays one press.

1. Store the waiting customer on `bill_reopenings` (a new column, so **every venue is reset**). The change writes it and files nothing.
2. **File it inside `closeReopenedBill`** (`bill-reopen-close.ts:77`), after the dishes' correction. A payment, Refund, Keep as tip, a
   dish's new bill, a walkout and an advance's correction all close there. A waiting customer counts as a change, so **Close, no
   changes** refuses. Tests: one per way of closing, each checking whose name is on each document; a refused filing leaves the bill
   reopened and the payment standing.
3. The screen shows "Full invoice · Acme SL" with Change. Another customer, or a receipt made a full invoice: **Print invoice** and
   the mark **Invoice to issue** («Emitir la factura»). The same customer's details fixed: **Print corrected invoice**.

Design rule change: the closing rule's customer lines, and "Invoice to issue" in the picker, the mark and the jobs list (P2, changes 2, 5, 6 and 8).

## Ran, and only read

**Ran at `8a017dcd6b`** (24 December, throwaway checkout, since removed; payments put straight into the database; my rough version of
1a's route). Close through the route, then today's `finishTable`:

- Pay-first with an unsent dish, held, and sent; charge kept and refunded. Finish listed the same dishes twice running, and the
  confirmed list closed the table. Kept: one record. Refunded: 26.00, then -26.00.
- Pay-first with every station switched off: closed. The kitchen starting the dish before the confirmation: refused once, then closed.
- Free closed a bill, then a press from a screen that had not seen it: the same receipt, one record. An empty bill: `sale.empty_basket`.

**Ran at `51ce4094bd`:** a Counter order opened and paid Monday 16 March 22:30, closed by the button or the day close on Tuesday or Thursday:
operation date 16 March; paid 31 March and closed 2 April: 31 March. Card under way: `order.payment_in_flight`. Day close: an unpaid
Counter order is not due, and one at 0.00 is issued.

**Ran at `572ef109d0`:** 167 server suites with edits not closing: 154 failures of 8,559; the 36 failing files unchanged: 0 of 1,771.

**Only read:** all till behaviour, paper, email, Collect at the Counter, set-menu quotes, `close-reopened`, PR 3, and #6647.

## Questions

1. **Adviser:** a reopened bill's dishes changed **and** it goes to a *different* customer, or a receipt becomes a full invoice. May closing
   file only the credit and one new invoice, without first correcting the dishes (`2026-11-19-adviser-meeting.md:387-396`)? *Recommended: keep two corrections until answered.*
2. **Adviser:** a paid bill may now wait hours for its receipt, sometimes past midnight, and then carries the day of the sale. Is that
   acceptable? *Recommended: yes, as an unpaid bill waits today.*
3. **Owner** (the watcher asks it with the drawings; best answered before 1c): at the day close, should a bill paid in full get its receipt
   even if a dish was never made, with the dish listed under Alerts? On 19 November you accepted that such bills stay open
   (`docs/backlog/fiscal.md:1207`). *Recommended: yes; a payment already issues the receipt before the dish is made.*
   **Answered 24 December: yes; built in 1a-ii.**
4. **Owner:** **Close and print receipt** on a till with no printer assigned: stay open with the red line, or close and offer email?
   *Recommended: stay open; Email receipt is beside it.*
5. **Owner:** the table's mark, "Receipt to correct", solid amber? *Recommended: yes.*
6. **Owner:** Finish table also prints any receipt still waiting, and its window lists each one first. Right as drawn? *Recommended: yes.*
7. **Owner, to know:** answering "Has this table paid?" and closing or discarding an advance's correction still close a paid bill, though no
   money moves at that press. *Recommended: leave them; the press answers whether the bill is paid.*
