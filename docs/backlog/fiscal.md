# Fiscal records, invoices and the asesor — detail

> **2026-10-10, receipt presentation:** A366 slice 7 supersedes the F1 location-address
> exclusions below. Thermal and till receipts follow the global current-address switch,
> independently of filed domicile; A4 omits the optional current-address block. Filed domicile
> remains. Follow [the slice 7 plan](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-10-08-a366-slice-7-receipts-per-department.md).

The open entries are listed in [the backlog](../backlog.md), under "Fiscal records, invoices and the asesor". This file holds
their full text.

## Reopening a bill after a VAT change

- **A reopened bill holding goodwill, after a VAT rate change (found by A2333's review, 24 December 2026).**
  Money was given back on a dish the guest kept, the VAT rate then changed, and the bill was reopened:
  every cut and the close are refused `bill.dish_holds_goodwill`, so the bill stays open. The check
  compares the dish at the new rate with what the receipt charged at the old one
  (`changeSinceLastClose`, `apps/server/src/bill-reopen-change.ts`).

## A2011: every receipt or invoice Waitron issues is printed or emailed

Whole-bill Pay offers receipt email before payment on a device without a printer. In **Find a bill**, you can choose a full invoice for a sent Counter order before taking payment on a till that can take orders and payments. **A2298** remains open for parked, unsent Counter orders on phones. For those orders, an issued receipt or a till without order rights, make the receipt a full invoice after payment. Keep the delivery choice in the table menu until **Print the bill** offers it.

The owner lands this fiscal change. Not yet true on every path. A receipt's correction, cancellation
receipt or credit that a till cannot print (it may not print receipts, has no receipt printer, or the
print could not be queued) is emailed to the address its receipt was emailed to, else listed as not delivered
(`deliverPartialCorrective`, `apps/server/src/partial-corrective.ts`; "where the correction a person's card leg
files goes", `apps/server/src/invoice-correction-alerts.test.ts`). **Close** on a reopened bill with print chosen, or on a
till that may not print with no address typed, never emails its receipt's correction: one it cannot print is listed
(`closeAndPrintReopenedBill`, `apps/server/src/bill-reopen-close.ts`). In a venue with neither a receipt printer
nor email set up that alert never clears, as it has no "handled" button. On a till with no receipt printer, staff choose print or email at Close for the bill’s first receipt or
correction after a refund. Before you first close the bill, **Refund** offers the booking's own delivery
choice when you refund one booking payment. When you refund several at once, each correction uses its
own delivery history. For a guest advance other than a booking payment, Pay still needs a delivery choice for the advance's own correction
(`apps/server/src/bill-refunds.ts`, `apps/till/src/screens/till-bill-refund.ts`). Left for part 3e: the same choice on
Close without paying; and an email choice for a receipt
(`apps/server/src/give-back-plan.ts` refuses it). The
first print of a receipt or correction listed as not delivered is its original (#7077; owner, 2026-12-24 10:26). So is the next print of a receipt or its correction whose print gave up,
a print that stopped halfway included, from **Print again**, the bill's own Reprint or the dashboard's Orders, and the first
print of a listed receipt from the last two (A2011, 30 December 2026; [limits](#uncertain-receipt-delivery)).
A full invoice's correction whose email has an unknown outcome prints as an original, so a guest whose email did
arrive can hold two. Neither an email nor **Print again** at another printer can replace a print a printer has taken and not
reported on or, at a printer that is switched on, one queued under a minute ago (`originalsEmailMayEnd`,
`apps/server/src/owed-receipts.ts`):
**Print again** then gives a copy, marked DUPLICADO, only of a receipt that is not a bill's own (a guest's own, or a
receipt's correction, cancellation or credit) with no failed delivery before. On a bill's receipt, on another that had a failed
delivery, and on one opened on the till while its print was stuck, it says that the receipt is already waiting. A print that never connects gives up after its
fifth try, about two minutes after the first, or a full invoice's after its first; from then on it no longer counts as waiting.
A receipt nobody printed or emailed is listed only after a day, and never once it is 31 days old (`missedReceipts`,
`apps/server/src/owed-receipts.ts`), except one an old box returns, which is listed as soon as its records are back,
whatever its age. After a restore, a receipt printed since the backup is listed too, and printing it
gives a second original. A receipt emailed to a wrong address that accepted it can only be printed, as a copy.

**Refund opened again after a lost answer** (left open by #7206). Another person, or the same one after signing out, is
not told how the refund ended. On a receipt that also has a full invoice, lost cash is found only from the one staff
had open, and a lost card part only from the receipt. If a refund's whole request never reached the box, nothing says it is
unrecorded.

**A printer took a job and never answered.** List a receipt still marked as printing
after a day at a switched-on printer; a minute after the last claim or renewal the box can hand the job out again. A full invoice's claim ends as
unknown after that minute instead (`expireInvoiceDeliveryClaims`). Let staff check the paper and choose **Print
again** or **Mark handled**. Delivery alerts are ongoing. Only recorded incidents offer **Mark
handled** (`apps/dashboard/src/widgets/alert-format.ts`, `incidentIdOf`).

A receipt correction or cancellation is listed after its print gives up. The 10-minute retry does
not print it again (`stillOwed`, `apps/server/src/owed-receipts.ts`).
Accepted (watcher, 2026-12-22 01:26): while a booking's full invoice waits at a switched-off receipt
printer it is listed, but Orders and Find a bill refuse to print it. **Print on another
printer** in Print queue moves it (`reprintJobOn`, `apps/server/src/print-job-reprint.ts`).
Orders also refuses to print an ordinary full invoice while it waits on a switched-off printer
(`invoice_delivery.active`). The dashboard's corrective remedy (`corrective-invoice`) is
switched off and delivers nothing; switching it on must also deliver what it files.
When a reopened bill closes and Waitron cannot email, print or save its print job, it
lists its correction as not delivered (`apps/server/src/bill-reopen-close.ts`).
`GET /api/sales/:id` still answers a reopened bill with its first document. Where the till reads it (among others, a
bill found already paid, a reader card's payment found received by a later check, or a payment whose answer was lost),
its window names the first document while the print state and Retry are the latest version's. Answering with
the latest version must keep `newestVersion`, which closing as a deferred payment reads. A payment's own answer is
already the latest version, and `settlement-document-dialog.ts` still gives a corrected full invoice (R1, R4) a
receipt's title and print button, and does not refresh its delivery by itself.
**Change customer** and **Make it a full invoice** no longer close a reopened bill: the new customer waits, and the close
files and sends that customer's documents too, listing any it cannot send (A2369,
`apps/server/src/waiting-customer-filing.ts`). The closing button's answer names only the document the customer keeps, so as the bill
closes the till does not say that the dishes' correction or the credit was listed: **Alerts** lists it, and
**Bills** says "Not delivered." on a receipt, or on a receipt's correction or credit. After **Cancel dish** in Finish
table, the bill stays open. **Refund** also leaves it open, even when the balance reaches zero.
When a reopened bill's refund gives back money from a payment with its own receipt, closing the bill files two
corrections: the payment's and the bill's. If neither can print and the bill's own receipt still stands above €0.00, the till offers only the bill's to print or email. There the
payment's, which can be the one whose amount changed, is listed in **Alerts** and says "Not delivered." in **Bills**, where it can be emailed, but the till does not say so as the bill closes (seen on Finish
table, 24 December 2026, A2353: `deliverPartialCorrective` lists the payment's, `readClosingCorrection` names only the
bill's). Nor does the Refund window ask how to send a receipt first on such a bill.
Close without paying (`apps/server/src/close-without-paying-cancel.ts`, `close-without-paying.ts`), Reopen to split
(`apps/server/src/split-after-print.ts`) and Pay for items (`apps/server/src/pay-for-items.ts`, through
`split-after-print.ts`) deliver a corrected receipt or credit through `deliverPartialCorrective`. Reopen to split and Pay
for items do not say on the till when it neither printed nor went by email; Close without paying does, unless by
then the till has left that table or order (another one opened, the table's bill gone to another department, the Counter
order changed, or the person signed out). Its "A corrected receipt prints." can promise a print the box then could not queue, and emails or lists instead.
When another till's Check again finishes a card refund and files its correction, the box files the corrective
under the till that opened the correction (`fileCorrectionAutomatically`, `apps/server/src/invoice-correction-alerts.ts`)
but prints it at the till that asked. When nothing was queued there, that till shows "Receipt could not print"
rather than what is wrong with its own printer, and the opening till, if it reads the correction, names its own
receipt printer's fault, when it has one, for a print never sent to it. The box does not record which till a
filing's receipt was for.
When a document can be neither printed nor emailed and the write of its "not delivered" record also fails, the
filing stands, only the box's log says so, no alert is raised, and the order lists the document without "Not
delivered." (run with that write refused, for the correction of a ticket and of a full invoice; `recordReceiptUndelivered`, `sendFiledCorrective`; A2546's review, 29 December 2026).
Left open by A2011 parts 1, 2, 3a, 3b, 3f, 3l and 3m.

## Structured B2B invoices before the applicable 2027 or 2028 date

The [27 October source check](../compliance/research/2026-10-27-a948-operation-date-and-b2b.md#b2b-delivery-the-rules-exist-their-mandatory-application-is-later)
separates current paper/agreed-electronic delivery qualification from future structured B2B
integration. The general mandate applies from 6 October 2027 above the issuer's EUR8 million
threshold, or 6 October 2028 otherwise. Establish scope and design exchange, public-solution
copies and required state/payment reporting before the applicable date. No connector is built
or qualified by this research; current delivery and preservation checks remain open.

## A446. Build the pre-bill: each printed pre-bill is stored as printed and linked to the invoice that follows

**Owner, 2026-11-17: not scheduled.** Asked whether to build the printed pre-bill or decision D1
first, the owner chose "Drop it; queue D1", and then: "the printed pre-bill, leave it on the backlog
for the foreseeable future". A table's ticket is issued when staff print the bill instead (D1,
[adviser answers B1](../compliance/2026-11-15-adviser-answers.md#b1-a-tables-ticket-waits-until-the-bill-is-fully-paid)).
The design (A803 §3.9) and what the plans say about the pre-bill are kept as written. The rest of
this entry is the 4 November decision, which this one sets aside.

**Owner, 2026-11-18** (the adviser is still to confirm the details; question 2 of the
[19 November sheet](../compliance/2026-11-19-adviser-meeting.md)): "No pre-bill is fine, and saves us
the hassle of having another system to track. If the bill changes after it is issued then we just
issue a correction or cancellation." Guests who split a bill after it was printed take the correction:
see [Reopen bill](#adviser-split-after-print-a-printed-bill-is-split-by-a-whole-credit-note-and-copies-of-its-dishes-watcher-2026-11-20).

**Owner, 2026-11-04: build it now to the strict reading, without waiting for S2.** Today a table
cannot get a printed bill before paying: "bill requested" only marks the floor plan. If S2 says a
precuenta does not count, the stored copies are merely unnecessary. S1 (when the invoice must be
issued) could still change this, so read its answer before landing if it has arrived. The design is
A803 §3.9. It lists a pre-bill's dishes by order line id, not portion id: A1308 makes the line the
dish's identity (owner, 2026-11-04), so a pre-bill built first needs no rework. Those ids take no
foreign key, because a cancelled dish's line is deleted. Printing it never fires held food and never
marks a line sent (Q21).

AEAT's FAQ calls a system without that link «susceptible de sanción»,
and the pre-bill carries no tax QR code. Whether a precuenta counts is asked as [S2](../compliance/asesor-questions.md#the-shortened-list-2026-10-09).

**A446. Build the pre-bill: each printed pre-bill is stored as printed and linked to the invoice that follows — NOT SCHEDULED: it stays on the backlog for the foreseeable future (owner, 2026-11-17: "the printed pre-bill, leave it on the backlog for the foreseeable future").** A table's ticket is issued when staff print the bill instead (decision D1). The design stays A803 §3.9, kept as written. The owner's answer (owner, 2026-11-18, question 2 of the [19 November sheet](../compliance/2026-11-19-adviser-meeting.md)): no pre-bill is needed, and a bill changed after it is issued takes a corrective or a cancellation; the adviser is still to confirm the details.

## A447. A part payment whose payer wants a receipt is an advance

Asked as [S3](../compliance/asesor-questions.md#the-shortened-list-2026-10-09) (LIVA 75.Dos, RD
1619/2012 art. 2.1). The owner's answers of 18 November 2026 (owner, 2026-11-18, question 1 of the
[19 November sheet](../compliance/2026-11-19-adviser-meeting.md)) and 19 November (decision D1 and
the 20:30 answers, quoted in the
[advances plan](../superpowers/plans/2026-11-19-adviser-advances.md#where-the-rules-come-from));
the adviser is still to confirm the details:

- **When the meal ends, and so when its ticket is issued:** "Whichever comes first: printing the
  bill; taking the last payment; close of trading day", or staff marking the table as having left
  without paying (owner, 2026-11-18). The trading day is the venue's own day,
  set to end at an hour when it is closed, such as 05:00. A ticket issued before it is paid shows
  the amount still owed.
- **Which payments are advances:** "a payment made before the meal begins should be an advance, a
  part payment after the meal has begun but before it has ended: if it needs a receipt, it is an
  advance, if it doesn't then it is just part payment" (owner, 2026-11-19, D1), and "We can take
  multiple payments towards the final bill. Each one doesn't need a receipt (unless they want one)"
  (owner, 2026-11-19 20:30). So a part payment during the meal is an advance only when its payer
  wants their own receipt.

On 20 December 2026 the owner explained why the line and its Spanish filing description
omit the table and order number (A2109, #6514). “The bill may be reopened and corrected later.
The advance isn't going to change because the later invoice changes (unless the advance itself
is affected). So we should name nothing”. The owner also asked to omit the table and order
number from the advance receipt header on paper and in its preview.

Built: on a part payment that leaves something owed on a bill with no invoice yet, the till offers
an own receipt or invoice. The choice starts on **Part payment** for each payer. The separate option reads
**Separate invoice** while full invoice details apply to the payment and **Separate receipt** otherwise.
**Receipt instead** clears the payment's invoice details and returns the option to **Separate receipt**
(`separateDocumentLabel` in `apps/till/src/widgets/pay-own-invoice.ts`).
Choosing the separate option issues the payer a ticket of one line, or a full invoice as they choose in Pay
(below),
«Pago a cuenta», at the dine-in rate of the day it was paid
(`issueAdvance` in `apps/server/src/bill-advances.ts`). After selecting the separate option, on a device
that takes orders where the box issues full invoices, Pay shows that payer's own invoice line, starting from the bill's choice, and the payment
row keeps the ticket or full invoice to any customer they choose, sent the way they choose, for
the advance to be issued from
([piece 1b plan](../superpowers/plans/2026-12-02-advance-full-invoice.md)). The bill's own invoice, however it is issued,
takes each advance off (`apps/server/src/advance-deduction.ts`). Its printed ticket lists the
dishes, then «Pago a cuenta n.º A/12, 19/11/2026 −30,00» for each advance, then the total less the
advances, with the advance's own filed base and VAT at the line's rate printed under the advance
line, counting only the corrections of the advance written before the printed invoice was
(`apps/server/src/receipt-advances.test.ts`, "the advance's own base and VAT, and no price each, is
printed under an advance line"; `apps/server/src/reopen-with-advance.test.ts`, "a reprint of the
old receipt and of its credit, …"), and the ticket's VAT
table takes the advance off its rate's row: with dishes taken away of €20 at 10% and €80 at 21% and a €50
advance, that row reads `10% −27,27 −2,73` (the same file, "example 2: … the VAT table's 10% row
is negative"); whether that is enough is
asked in question 12 of the 19 November sheet (the advances plan's Q4). Its record takes off the advance's own filed base and VAT
(`apps/server/src/advance-deduction.test.ts`, "example 8 subtracts the advance's own base and
VAT"). Using **Part payment** keeps a plain part payment and issues no invoice
(`apps/server/src/bill-payments-api.test.ts`, "leaves €70.00 outstanding on a €120.00 bill,
changes no line's price, and issues no invoice"). Printing the bill issues the ticket before
payment; a payment after that is not an advance (question 2). Once the table's invoice that took an
advance off is paid, or while its bill is left unpaid (the watcher, 2026-12-24, A2327), the till refuses to correct the advance's own ticket (owner, 2026-11-20 14:26: "ok. it would be very weird for the staff to do
this, but ok"; `advance.taken_off_final_invoice`, `apps/server/src/advance-taken-off.ts`). (2026-11-25: the two buttons became one Give money back, PR 2 of [docs/superpowers/plans/2026-11-24-give-money-back.md](../superpowers/plans/2026-11-24-give-money-back.md).)
Since A1885 Route A ([plan](../superpowers/plans/2026-12-06-a1885-route-a.md)), an advance's money
goes back through Give money back on the table's invoice that took it off: that can give back
what the advances' payments hold too, once the invoice's own payments' money is in the correction,
and when any of it comes from an advance, every advance the invoice took off is credited to zero and
filed with the invoice's corrective, which restates the invoice without them at its own dishes'
rates. While the ticket that took the advance off is printed and not fully paid, Refund on the
advance's own ticket gives its money back and corrects both tickets, for a Counter order and a table
alike (`apps/server/src/advance-reopening.ts`,
[plan](../superpowers/plans/2026-12-24-c-a2327-correct-both-receipts.md)). Once that ticket is paid,
or while its bill is left unpaid, Refund there gives back only the tip and refuses the rest with
`advance.taken_off_final_invoice` (decision DA6 under _Decisions and deliberate limits_). A plain
refund, or a bill refund of its payment's meal money that is not overpaid, is refused with that code
from the moment a ticket took the advance off (`refuseAdvanceRefund`); a bill refund of its tip alone
is accepted. The till says only what
failed: the bill took the advance off, or is not fully paid yet (decision D3). A placed
Counter order cannot be cancelled while a deposit its ticket took off still holds money
(`bill.payments_received`, `apps/server/src/advance-taken-off.test.ts`). Category sales count an advance's own corrective
under payments on account, not under the dishes (D2 (a),
[the 5 Dec plan §3.6](../superpowers/plans/2026-12-05-a1885-deposit-corrective.md)).
So that a correction opened before the table's
invoice cannot file a credit note after it, the table's invoice is held back while a correction of
one of its advances is open: the payment that pays the bill off (refused before any card reader is
asked, and before staff charge a card on a separate terminal), Print the bill, the unpaid departure, Close without paying, deferred close and an edit of the bill that would leave
it paid are refused with `advance.correction_open`; a reader payment started before the correction
was opened keeps its money and issues no invoice; when the correction is closed or discarded, the
table's invoice is issued if the bill is then paid off, under the device and person of the bill's
latest received payment that is not an advance, dated as recovery would date it (tested with
Discard, `apps/server/src/advance-corrections.test.ts` and
`advance-corrections.later-sale-date.test.ts`), and ending it is refused when
issuing that invoice is refused, as while the box waits for its time (`clock.unconfirmed`, tested);
the close of the business day refuses it too and issues nothing.

Since TILL-REDESIGN-FISCAL PR 7b, an advance's ticket that no table's invoice has taken off can be
made a full invoice with **Make it a full invoice** in Find a bill (`admitReissue`,
`packages/core/src/record-reissue.ts`). Since TILL-REDESIGN-FISCAL PR 8, so can the table's ticket that took an advance
off: its full invoice repeats the payment-on-account line, and wherever staff see which document
took the advance off they see that full invoice (`advancesTakenOff`). Since TILL-REDESIGN-FISCAL PR 9,
so can a receipt still unpaid or closed as a deferred payment: what is owed stays on the receipt,
a later payment settles the receipt, and the accountant's deferred sheet names the full invoice
beside the receipt.

Built (piece 4, [plan](../superpowers/plans/2026-12-05-adviser-advances-piece4.md)): an advance
paid before the day, such as a company's €1,000 for its staff dinner. A `booking.manage` holder
records the payment against a booked booking on the Dashboard (`POST
/management-api/bookings/:id/payments`); Waitron issues the company a ticket or full invoice at
once, from the `dashboard` origin, with the day the money arrived as its operation date, and links
it in `booking_advances`. Choose the drawer that received the cash or Outside Waitron.
For a payment received today, Waitron queues a drawer opening only for the chosen drawer.
For an earlier payment, it adds cash if the drawer has no saved count or if the last count,
recount or finish in drawer sequence falls before that business day ([payment place](../superpowers/plans/2026-12-27-a2402-payment-place.md)).
The payment is stored once, in `bill_payments`, as cash or outside Waitron, with its booking in `booking_id`. It waits on a
closed bill of its own that no list shows, which takes one order number. Seating the guests, or adding
it in Pay (`POST /api/working-orders/:id/booking-payments`), moves it whole to their bill
(`apps/server/src/booking-advance-take-off.ts`). Nothing more enters the drawer.
If it covers the bill exactly, close the bill by hand to issue the €0.00 receipt.

If the meal costs less, use **Refund** or **Keep as tip** on the overpaid bill.
For a €6 meal paid with €10, refunding €3 corrects the booking invoice to €7 and
leaves €1 over. Refund the last €1 and the invoice comes to €6. Keeping the whole €4
as a tip also corrects the invoice to €6. In either case, close the bill by hand
to issue the €0.00 receipt.

Adding the payment is final. You can refund it in cash or outside Waitron while the bill
is open or reopened. On a closed bill you can return the excess
([A2395 plan](../superpowers/plans/2026-12-25-c-a2395-booking-refund.md)).
When a booking alone paid a bill that is reopened, cut and refunded, the close sends the booking's
corrected receipt and the bill's own the way staff press, unless another customer waits or the two
documents name different customers. By Email, the booking's also keeps its own way when the box cannot
email, or when the bill still owes, the booking's receipt names a customer and nobody waits for the
bill's invoice. With any other payer, the booking's keeps its own way.

No-show and Cancel on a
booking whose payment is still waiting, and Refund… on that payment, file the corrective that takes it to zero, recorded in
`advance_outcomes` as kept or given back. Staff choose to print or email Record a payment's receipt or full invoice
(`apps/server/src/booking-payment-delivery.ts`); with no printer and no email the payment is recorded and its receipt
is listed as not delivered. The correction No-show, Cancel or Refund… files for a
payment whose receipt or invoice was not emailed prints on the venue's receipt or invoice
printer chosen on the Printers page (`apps/server/src/venue-print.ts`); with none chosen nothing
prints and it is recorded as not delivered (owner, 2026-12-20: "Main printer, automatic. but we should have a setting
for a receipt printer and an invoice printer for the venue"). Recording the VAT given back waits for the adviser's Q9 and the owner; D4's tip choice is
held until the adviser answers Q8. Where the company can pay afterwards instead, the dinner can
be closed as a deferred payment (`POST /api/working-orders/:id/close-deferred`,
`apps/server/src/deferred-close-api.ts`), which issues the invoice on the night, so no advance
arises (owner, 2026-11-18). A walkout's ticket is for the full amount, with everything still owed.
(2026-12-10, A1986: the box can now leave the unserved dishes off the invoice, or take them off one
already issued; see the note of that date under
[Reopen bill](#adviser-split-after-print-a-printed-bill-is-split-by-a-whole-credit-note-and-copies-of-its-dishes-watcher-2026-11-20).)

Owner, 2026-11-19 (decision D1 and the 20:30 answers): a part payment during the meal is an advance, with its own invoice and VAT, only when its payer wants their own receipt, and the final ticket takes it off; the adviser is still to confirm the details. The till's advance ticket is built, and since TILL-REDESIGN-FISCAL PR 7b its ticket can be made a full invoice in Find a bill until the table's bill takes it off; an advance paid before the day is built (piece 4); piece 5 still needs the VAT given back. Fiscal: the owner lands it.

## Adviser confirmation: supplier invoice numbers by issue year

Confirm the owner's A981
rule in [Q18(b)](../compliance/asesor-questions.md): the same supplier's number is refused within
one issue year and accepted in another with a warning. The receipt date still sets the VAT
reporting period.

## The reconcile sweep may raise a second "accepted with errors" warning

This can happen when it corrects a record the drain is still sending
(`packages/fiscal-verifactu/src/reconcile.ts`);
only one case opens, as cases are one per record. Found by reading in #1596's review, not run;
nothing runs the sweep yet, so check it when the sweep is scheduled.

## Should `packages/fiscal-verifactu` have a mutation floor?

It has no Stryker config, so the
minute-name rules A947 slice 4a added are covered by tests and hand-run deletions only (the
plan's Mutation section lists them). Decide whether it joins the mutation-tested packages.

## Walk-up invoice dates follow the server process time zone

**1 November landing update:** A696 landed in [#2369](https://github.com/clintongormley/waitron/pull/2369).
New invoice dates and record offsets use the writing node's saved venue zone; the
[coverage ledger](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-21-a696-startup-zone-validation.md#task-20-coverage-ledger)
records the qualification. The 15 October observations below describe the earlier process-zone
behavior.

Found during A693's test-only fix (2026-10-15). In an installed disposable copy,
`transactional-series.test.ts` issued real walk-up invoices with the venue's stored
`time_zone` fixed to `Europe/Madrid`. At `2026-10-14T23:30:00Z`, the stored
`fecha_expedicion_factura` was `2026-10-14` under process `TZ=UTC` or
`TZ=America/New_York`, and `2026-10-15` under `TZ=Europe/Madrid` or `TZ=Asia/Tokyo`.
At noon UTC all four stored `2026-10-14`.

`apps/server/src/till-backend.ts`'s `systemClock` takes the offset from the process's
`getTimezoneOffset()`; `git blame -L 14,25` attributes it to `d49e2e986` (2026-08-05).
A693 changes no production code. Deployment's runtime ENV and compose app settings do not
set `TZ` or mount a local-time file; a local `node:26.11.1-slim` process reported `UTC`.
That probe does not measure an operator's configured appliance.

**A696 audit/design, 2026-10-15:** the
[audit and design proposal](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-15-a696-invoice-time-zone-design.md)
traces every discovered issuing, replay, resend, import and seed path. Driver probes extend the
process-zone observation to held orders, unpaid invoices, table payments, reader capture/recovery,
public unpaid departure and cancellation credits, core F1/F3 and R5, and emergency series.
An annulment retains the original invoice date. Next-day Tokyo outbox sends retain the stored
fiscal payloads and rows; real AEAT acceptance, lost-response/restart and restore are not measured.
No product fix is built.

**Decision update, 2026-10-15:** the owner chose the saved venue zone, including DST, for every
new invoice date and record offset, ordinary receipt and till, independently of the process zone.
Old records stay unchanged. See the [recorded decision](#decisions-and-deliberate-limits) and
the [spec's dated answer](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-15-a696-invoice-time-zone-design.md#owner-decision-recorded-2026-10-15-the-venues-saved-time-zone).

**Current direction, updated 2026-10-20:** the owner's 2026-10-15 ~22:25 answer supersedes the
17:20 mid-payment repair proposal. Check the saved zone at startup and every application writer;
admit no sale, payment or invoice while it is bad. Keep manager login and zone confirmation
reachable with `venue.configure`, only for a missing/invalid zone. Valid-to-valid settings locks
remain. The [startup redesign](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-20-a696-startup-zone-validation-design.md)
proposes repair-only authenticated serving followed by restart, and identifies A166's country-pack
dependency. The dropped post-capture state, resume action
and reporting consequence remain only in the historical guided proposal and decision below.
The audit also found a
source-only F2 presentation gap: `readReceiptIssuer` supplies the stored offset only for a named
recipient, leaving ordinary receipt views to their runtime zone. The approved behavior includes
consistent ordinary receipt and till dates; passing the saved offset remains a proposed mechanism.
Existing settings history locks are retained; this decision authorizes no repair bypass.
No stored fiscal row is to be rewritten.

## Owner decision 2026-09-24: a void counts on the day it is made, not the day of the sale

- Found by #601 (`packages/reporting`). **Owner decision 2026-09-24: a void counts on the day it
  is made, not the day of the sale** (built in #605 for the daily close's VAT, the period VAT
  summary and top sellers). The _modelo 303_ file counts a void made by the last day of its
  sale's period in that period; a void made later leaves that period's file as it was and goes on
  the corrections workbook of the period it is made in, listed against the sale's period (pinned by
  "C: a later void leaves the ended quarter as it was" in `vat-return.test.ts` and "lists, for a
  year, a void of the previous year's invoice" in `vat-corrections.test.ts`). That settles Q25
  (which VAT period a later annulment lands in) by owner decision D12 of 2026-11-16,
  which the owner's answer of 18 November keeps (owner, 2026-11-18, question 8 of the
  [19 November sheet](../compliance/2026-11-19-adviser-meeting.md)); the adviser is still to confirm the details.
  The accountant's sheet lists a voided invoice again as a minus row under the day of the void in the
  sale's own UTC offset, the day these figures count it made (watcher, 2026-11-25).
  Test titles still say "tenant"
  (`top-sellers.test.ts:501`, `overdue-orders.test.ts:252`, `vat-summary.test.ts:233`,
  `vat-summary-period.test.ts:128`), "design §3" (`overdue-orders.test.ts:194`) and "spec §12"
  (`top-sellers.test.ts:307`). `toDr303Record` (`src/dr303.ts`) does not cross-check a monthly total against a
  quarterly period code such as "4T"; a test pins that and the one route that builds the file
  takes both from the same code, so it looks deliberate — worth the owner's eye because it is a
  tax file. The top-sellers fixtures give most lines no kitchen name, where CLAUDE.md §3 asks all
  three names to differ (top-sellers never reads that name).
  `packages/core/src/errors.ts` names `scripts/errors-reachable.test.ts` without the hedge
  that the guard matches text.

— The _modelo 303_ file counts a void made by the last day of its sale's period in that period; a void made later leaves that period's file as it was and goes on the corrections workbook of the period it is made in, listed against the sale's period. That settles Q25 (which VAT period a later annulment lands in) by owner decision D12, which the owner's answer of 18 November keeps (owner, 2026-11-18, question 8 of the [19 November sheet](../compliance/2026-11-19-adviser-meeting.md)); the adviser is still to confirm the details.

## Stale comment claims found by #592

- Found by #592 (`packages/fiscal`).
  `FiscalBackend.pendingCount` has no caller outside the backends and their tests, yet
  `packages/db/src/schema/sales.ts` says it is how the count is read.
  `packages/fiscal-verifactu/src/slot.ts`
  says `validate` runs BEFORE `provisionVenue`, which #592 narrowed in `contribution.ts` to an
  instruction to the caller, because `apps/server/scripts/cloud-integration-fixture.ts` calls
  `provisionVenue` without it. `packages/fiscal-verifactu/src/no-regime-scope.test.ts:7` says
  `packages/fiscal`'s guard forbids ENGLISH regime terms; its list is half Spanish.
  `no-hardcoded-margin.test.ts` scans only the files directly in `packages/fiscal/src`, not
  `src/testing/`, and does not say so.

## `packages/fiscal-verifactu` code

- `packages/fiscal-verifactu` code, found by #562; not changed unless marked:
  - The inner try/catch around the log call in `aeat-transport.ts`'s `closeAll` is dead: with it
    removed, the "LOGGER fails" case still passed, because `Promise.allSettled` absorbs the
    rejection.
  - With the nested `tx.transaction` in `appendToChain` replaced by a direct
    `attemptAppend(tx, …)`, `pnpm --filter @waitron/fiscal-verifactu exec vitest run src/chain.test.ts`
    left the real-collision case passing and failed three stub-based cases. Those failures exercise
    the stub's shape rather than the rollback of a losing attempt's writes.
  - `write-path.e2e.test.ts` (lines 410 and 414) points at `test/fixtures.ts:249-256` for a
    receipt of one basket hashing differently filed 16th and filed standalone, and at
    `test/write-path-fixtures.ts:37-44` for `steadyClock`. The receipt is now at
    `test/fixtures.ts:264-267` and `steadyClock` at `test/write-path-fixtures.ts:22-34`. Correct
    them only in a change allowed to touch that file.
- **When a pull request next rebuilds the fiscal tables, remove the sending state `detenido`**
  (watcher, 2026-12-28, A2571). Nothing writes it. It stands in two lists that must agree:
  `ENVIO_STATES` (`src/filing-states.ts`) and the table's `verifactu_submissions_estado_ck`
  (`src/schema/verifactu-submissions.ts`). `src/dashboard/filing-progress.ts` leaves it out by name,
  and comments in `src/reconcile.ts` and `src/backend.ts` still speak of it.

## Reporting — the fiscal remainder (parked)

Two pre-filing caveats a human must clear before the first
LIVE 303 filing: validate the DR303 file once against the real AEAT "por fichero" uploader (we
omit página 2, régimen simplificado); and an asesor must confirm the **prorrata** treatment
(`computeInputVat` scales only the cuota by `deductible_proportion`). Deferred build slices:
rectificativas de facturas recibidas (casilla 40/41, needs a `corrects_purchase_invoice_id`
self-FK); bienes-de-inversión regularización (43); the prorrata rule (44, asesor-driven);
intra-community and import boxes (32–39); a libro-registro / Pre303 export.

## `packages/fiscal-verifactu` restates rules the validator owns

- `venue-fields.ts` repeats the venue-field patterns and caps, kept honest by drift guards
  (`record-limits.test.ts` compares the recipient
  name cap with the validator's verdict). `backend.ts`'s simplified-invoice limit no longer restates
  the validator's rule: it is the owner's €3,000 (A741), and `record-limits.test.ts` checks our
  verdict against the validator's at six totals.
  Exporting the patterns from the library instead was DEFERRED on purpose (owner, 2026-09-12) — it
  widens an audited fiscal library's public surface and the drift guard already closes the risk.
  Revisit when something else needs those patterns.

<a id="a1e-simplified-and-full-invoices-use-separate-series--built-public-f1-disabled-2026-10-06"></a>

## A1e. Simplified and full invoices use separate series

A231 [#1256](https://github.com/clintongormley/waitron/pull/1256) adds the `full` purpose beside
`standard` and `corrective`, provisions its series, and makes core require it for F1.
Table bill payments, unpaid departures and Counter bills paid through the shared Pay window can issue F1. The separate-series
basis is recorded in [verifactu-findings.md §10.1](../compliance/verifactu-findings.md).
**Next action:** complete A231's remaining paths and qualification below. Asesor Q5(d) was answered
by answer 1.14 on 15 November, and its F3 half no longer arises: Waitron will issue no F3
(2026-11-28, [design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), D6 and D9).
_2026-11-23: every box has a fourth series, `full_corrective` (default code `FR`), for correctives of
full invoices. A replacement takes it when the invoice it replaces names a customer and `corrective`
otherwise, and core refuses the wrong series before a number is taken
(`packages/core/src/record-replacement.ts`); a correction by differences refuses any invoice naming a customer
(`packages/core/src/correction-eligibility.ts`) and stays on `corrective`. The basis is the second half of adviser answer 1.14 (15 November; B8 in
[the answers](../compliance/2026-11-15-adviser-answers.md))._
_2026-11-26: Give money back files a correction by differences against a full invoice (an R1) on
`full_corrective` (CORRECT-FULL-INVOICE PR 2a)._
_2026-11-28 ([design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), D1 to D3): a correction that leaves an invoice above
zero is a substitution (`TipoRectificativa` "S") naming the latest version, R5 for a ticket and R1 for a
full invoice; one that takes it to zero stays by differences. Receipts are corrected this way since A1642
PR 3, and full invoices since A1642 PR 4, with an R1 on `full_corrective` naming the stored customer. A
correction also files by differences after a correction by differences, after a correction of the invoice a
replacement replaced, when it would state a rate the invoice was never sold at, when a restated rate
would be below zero, would leave VAT on no base or no VAT on a base whose VAT rounds to a cent (which the record
check accepts since 0.3.0; owner, 11 Dec: "land without substitution"), or would have VAT 10.00 or more from base × rate, where the check refuses more than 10.00 (watcher, 5 Dec 08:18 and 11:17), when the restated total
reaches 100,000,000.00, or when its lines would take a line past its price or put back more than was taken. The receipt printer's paper,
the A4 page, the emailed copy and the PDF download with no ticket drawing print the corrected bill and
the amount of the correction (0.00 on a Q37 replacement)._
_2026-12-08 (A1950 PR 2a-i): a correction stating a rate the invoice was never sold at is restated like any
other, and a dish added on a line naming no receipt row prints as a row of its own._
_2026-12-09 (A1970): a sale files a rate as it works out, with no cent moved from base to VAT (owner, on the library's
check: "that sounds like a bad rule - remove that constraint"; the watcher cleared dropping the cent rule on
sales, D11 of the [advances plan](../superpowers/plans/2026-11-19-adviser-advances.md), under it)._
_2026-12-03: A1642 PR 2c makes the **Invoices** page (Sales and tax) and its month download show a restatement as
filed (its corrected total and VAT split, naming the version it replaces) and name the latest version on a
correction by differences (since A2409, the version it was filed against); the accountant sheet keeps the change and labels it a corrective by substitution._
_2026-12-05: a receipt made a full invoice keeps a dish whose money was all given back, at 0.00 under its list price,
on the full invoice and its credit (the owner's rule of 2 December 18:20 for the bill, applied here as the watcher
cleared on 5 December 04:07); a rate held only by such a dish files no 0.00 group._

<a id="a231-full-invoices-at-the-till--gated-implementation-landed-2026-10-06"></a>

<a id="no-sale-over-3000-can-be-made-at-all"></a>

## A231. Full invoices at the till

The owner authorised the gated implementation, which landed as
[#1256](https://github.com/clintongormley/waitron/pull/1256), squash `2d972685530676fbe7c182760f0d96f461214e47`.
Existing preproduction venues require a reset for that schema change. A948 enables the prepared
F1 paths in every environment, with no environment switch. The [design](../superpowers/specs/2026-10-03-full-invoices-at-till-design.md) and
[implementation plan](../superpowers/plans/2026-10-03-full-invoices-at-till.md) retain the decisions
and dated implementation receipts.

The build covers a saved recipient's tax ID or foreign document (with its type and issuing
country), name and address, a separate full-invoice
series, taxpayer domicile, filed receipt data and replay, original/duplicate printing, delivery
status and retry, invoice lookup, and reporting. Paper and till
omit the venue address when an F1 shows its filed taxpayer domicile; phone/email and the
F2/absent-domicile controls remain. Refund on an F1 files an R1 (CORRECT-FULL-INVOICE PR 2a), by
substitution while it leaves the invoice above zero, except in the cases the 2026-11-28 note above lists (A1642 PR 4), and by differences to zero, and a dish's money given back with Cancel and refund goes on that R1 too (PR 2b). Since A1643
PR 2, cancelling a printed F1 nothing was served on (now **Close without paying**) files an R1 to zero and **Reopen bill** an R4 to zero,
the reopened bill starting as a full invoice for the same customer. Since A1643 PR 3, **Pay for
items** on a printed F1 reopens it the same way, and the person paid out gets a full invoice for the
same customer by default, or, chosen on Pay, for another customer or a receipt. (2026-11-28, [design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md): the R1 becomes
by substitution when it leaves the invoice above zero (D1, built in A1642 PR 4), and cancelling or splitting a printed F1
is built (A1643 PRs 2 and 3) by differences to zero, an R4 for a split and an R1 for a cancel, best guesses the
adviser is to confirm (D4). Since A1643 PR 1a every corrective stores why it was issued
(`sales.correction_reason`; on a full invoice "article_80" files an R1 and "other" an R4), and core credits a full invoice to zero when its caller states one of the two. Since A1643 PR 1b core also takes a whole credit of an invoice that already holds corrections, at what it stands at (`standingCredit`, `packages/core/src/standing-credit.ts`), and the papers, the tax office list and the till call a customer-naming corrective R4 when its stored reason is "other" and R1 otherwise. Since A1643 PR 4 core can restate a full invoice for the same customer with corrected details, an R4 by substitution (`recordCustomerCorrection`, `packages/core/src/record-customer-correction.ts`), and every later corrective of it names the corrected customer. Since A1643 PR 5a the till's server calls it: `POST /api/transactions/:saleId/customer-change` (`apps/server/src/customer-change.ts`) corrects a paid full invoice's customer details for the same customer (the same tax number, document type and issuing country) with one R4 "S"; a replacement of a refused full invoice names the customer as last corrected; and invoice lookup, Find a bill, order detail and the pay-later invoices export show the latest customer. Since A1643 PR 5b the same route moves a paid full invoice to another customer, or one holding a correction by differences to any customer or details other than its latest version's (else `sale.customer_unchanged`), with an R4 "I" credit to zero naming the old customer and a new F1 to the new one carrying the old one's day of operation, linked by one `sale_reissues` row (`recordCustomerReissue`, `packages/core/src/record-customer-reissue.ts`); the money stays on the old F1. Since A2572 the invoice can be moved again, or back, and the money stays on the first sale ([limits](#a2572-a-later-change-of-customer-when-aeat-refused-the-one-before-28-december-2026)). Since A2559, an invoice AEAT refused and holds nothing of gets one R4 "S" to the new customer instead. Since A1643 PR 6 the till offers it: **Change customer** on a past full invoice in Find a bill opens a screen filled with the latest customer, says under the details whether the press corrects these details or issues a new invoice (to another customer, or on an invoice holding a correction by differences, which the route's read reports as `alwaysMoves`), asks for an in-place PIN where the person lacks the right, sends a move's new invoice only a way staff chose or the box works out without the old customer's address, and ends on the invoice the press left current (a move's new invoice), or, when that invoice cannot be opened, on the ticket still showing, whose Change customer reads again, with a line naming what was issued and how it was sent. On a reopened bill (A2369, 28 December 2026) the press issues nothing, that line is not shown, and the till opens the bill instead. Since A1643 PR 8b the same row also corrects or moves a full invoice nobody has paid yet, wherever its bill is; the bill still owes the same and a later payment settles the original invoice. Since A1964 Defer payment also closes such a bill once only its customer's details were corrected (an R4 "S" of total 0, stored reason "other"), on the original invoice and filing nothing; a correction that changes amounts, or one by differences, still refuses `deferred_close.ineligible` (`correction`). After the close the till opens the invoice's newest version, here the correction, which asks for the transfer under its own number, as a deferral corrected afterwards already did, while no paper of an earlier version asks for it, a print of the original still waiting included; the pay-later invoices export keeps the original's row, the correction under Corrected by. Since A1643 PR 8 the same row also moves a full invoice that took off a payment on account made as a receipt; a full invoice issued as an advance (a deposit), except a booking's issued as one from the start and not taken off yet, which can be moved once, or one that took off an advance invoiced to a customer (a full invoice, or a receipt since made one), stays refused ([plan](../superpowers/plans/2026-11-28-substitution-2-full-invoice-changes.md) P17 and P18).)

The owner approved the historical-export fixture's current artifact
refusal, including its could-not-open operator advice; provenance, HTTP400/domain-error,
unchanged-database and empty-staging checks remain. This is preproduction format rejection,
with no backward-compatibility implementation.

The till offers **Full invoice**. A saved recipient can be invoiced through table bill
payments or an unpaid departure, and, since #2725, a Counter bill paid through the shared Pay
window, or, since A1972, a Counter bill closed as a deferred payment.
The shared Full invoice control is visible at the counter; the
till saves that choice on the order before the Pay window opens. Pay itself also offers **Full invoice instead**, and **Receipt instead** under a saved full invoice's line. Placing a ticket-then-pay order saves it without issuing an invoice. The retired invoice-first
zone setting creates no separate public issuance route. A payment that carries the Counter basket
refuses F1 whatever its total. The till offers neither **Full invoice** nor **Full invoice instead** on
a Counter bill that comes to €0.00. An unsent Counter basket of ordinary dishes taken to €0.00 after a
full invoice was chosen is closed with a receipt (A1697). A sent order or a set menu at €0.00 is closed
with the full invoice already saved. While a Counter order shows its closing buttons, which took the
place of Pay (A2369, 2026-12-25), the till shows that invoice above them, with **Receipt instead** where
the box allows it. A reopened order still opens Pay. A saved F1 choice still permits the bill to grow above the simplified ceiling;
the existing recipient checks and F1 series selection remain in place.

**Open, for the owner (left open by A1697):** a Counter bill closed at €0.00 without its basket
issues a saved F1. On 2026-12-01 two throwaway server tests saved F1 on a €0.00 Counter order and
closed it through the saved-bill close route (`closeZeroBill`, reached from
`apps/server/src/bill-payments-api.ts`): placed, by cash and by card reader, and open, each answered
200, settled, F1. A555's note below says zero-total counter bills refuse F1. The till does not offer
a full invoice at €0.00, so this is reached only through a choice saved before the bill came to
€0.00. Since A2369 (2026-12-24) the day close, with no press, does the same to a Counter order at
€0.00 that an advance covers, or to one that holds only a tip, with a dish sent to the kitchen: a throwaway server test on 2026-12-24 saved F1
on one of each and got an F1 at €0.00 for both. Whether the box should refuse it is the owner's call.

**Next action:** complete the physical 58/80 mm paper and QR checks, the asesor's
manual-remedy confirmation and current business-invoice delivery qualification as separate work.
Future structured B2B integration has its own entry above. F3 conversion is decided against
(2026-11-28, [design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), D6): a full invoice for a past ticket credits the ticket with a negative
F2 and issues an F1, in the design's lane A plan. F1's correction path is CORRECT-FULL-INVOICE ([plan](../superpowers/plans/2026-11-25-correct-full-invoice.md)).

**A231/A948. Full invoices at the till** — table bill payments, per-bill unpaid departures and, since #2725, Counter bills paid through the shared Pay window issue F1. A payment that carries the Counter basket still refuses it; since A1972 a Counter bill closed as a deferred payment issues its F1. The till offers no full invoice on a Counter bill that comes to €0.00 (A1697). **Open, for the owner:** a Counter bill closed at €0.00 without its basket issues a saved F1, and so does the day close for one with a dish sent to the kitchen that an advance covers or that holds only a tip, although A555's note says zero-total counter bills refuse it. **Next action:** complete physical paper/QR qualification, the asesor's manual-remedy confirmation and current business-invoice delivery qualification as separate work. The owner removed these as switch prerequisites on 2026-10-27. An unpaid departure, Print the bill or the close of the business day that issues the invoice of a presented bill loses the table name on it: `issueUnpaidInvoice` saves it only on an open bill (`apps/server/src/working-order-invoice.ts`), and neither `settleIssuedOwingNothing` nor the later collection sets it. A deferred-payment close (`closeBillDeferredTx`, `apps/server/src/deferred-close.ts`) now passes it to `settleIssuedOrder` (A275); a bill that leaves owing needs a decision on when to save it.

## When the business e-invoicing regime starts

**Not for go-live (owner, 2026-11-11): "we have lots of time to get this done".** Build it
after go-live, well before the first deadline below.

Found by A231d's research. [Orden HAC/1028/2026](https://www.boe.es/buscar/doc.php?id=BOE-A-2026-20587) (BOE núm. 247, 5 October 2026) «entrará en vigor el día siguiente al de su publicación en el «Boletín Oficial del Estado», dándose inicio al cómputo de los plazos» of [RD 238/2026](https://www.boe.es/buscar/act.php?id=BOE-A-2026-7295)'s fourth final provision: «Doce meses después» for businesses whose turnover is over €8 million, and «Veinticuatro meses después, para el resto de los empresarios y profesionales». So from about October 2027, or October 2028 for smaller businesses, an invoice to a Spanish business must be a structured message, and a PDF alone is not enough (the design's register, RD 238/2026 art. 7.1). The exact end day of each period, and whether a restaurant's F1s to businesses fall inside the regime, are asked as [Q45](../compliance/asesor-questions.md#q45-when-does-structured-business-invoicing-reach-a-restaurants-full-invoices-added-2026-10-07). Researched 2026-10-07 in the watcher session; the fetched texts were not kept in the repository.

## Protected write-path test policy quotation

W41s-7's two run-it reviews found the header of
`packages/fiscal-verifactu/src/write-path.e2e.test.ts` still quoting “no fiscal condition blocks a
sale”. The owner-approved local conflict stop is narrower than that old quotation. The protected
file and all its assertions remain unchanged; reconcile its explanatory header when that protected
file's edit scope is authorised. The live procedure is documented in
[hour recovery](../operations/hour-recovery.md#switch-a-running-box-after-an-invoice-identity-conflict).

## W41s. Fiscal prevention and offline recovery — DESIGN AND REVISED PLAN APPROVED (2026-10-04)

Importing, matching or reconciling recovered history, and any missing-history remedy, stay out:
the owner's answer to Q41 (owner, 2026-11-18, question 10 of the
[19 November sheet](../compliance/2026-11-19-adviser-meeting.md); the adviser is still to confirm the details) is to record what happened rather
than rebuild lost invoices from AEAT's records ([incident record](#an-incident-record-the-venue-can-show-the-tax-office-hardware-faults-a-break-in-lost-data)). Signed witnesses and fencing (W41s-10b) were retired on 9 November
2026: A1342 (#2654) stops a returning old main box once a spare it vouched for has taken over, on
signed newer evidence in the backup bucket. A box restored from backup keeps the old box's id.
The [A1418 replacement check](../superpowers/plans/2026-11-26-h-a1418-replacement-stop.md) stops the
old solo box once it verifies a newer copy signed with its own key. Keep the old box off and
disconnected during recovery and while it has no verified replacement. Keep their authority, recovery and
public fiscal-enablement gates. W41s-10a's remaining qualification work follows.

### Qualify reconciliation against live AEAT

Exercise the startup/daily lookup through the real AEAT service. Retain the taxpayer, node and
environment scope; an incomplete or failed lookup, or one holding a record Waitron could not check,
remains unknown. Find out whether AEAT ever answers `ConDatos` with no record, for example on an
empty last page: Waitron then leaves the month not checked (A2476). Do not treat a lookup result as
freshness, allocation authority or evidence that an old writer stopped. Signed witnesses and
fencing belong to A1342 (landed) and A1418.

### Qualify offline recovery through production TLS

Extend the old-backup/new-hardware exercise (`apps/server/src/restore-missing-history.e2e.test.ts`)
to the production HTTPS connection and fresh device pairing. Keep the administrator
approval, cookie admission, recovered-series and retired counter checks. The loopback HTTP
qualification in #2449 is not a production TLS result.

### Take a till payment through a booted restored server

Left open by W41s-11: restore both archive and stream backups without enrolled devices or
internet time, start the recovered server, pair a fresh till and take a payment through its API.
Check the recovered series, one invoice and one tender, original records, retired counters and replay.
Keep optional browser receipt observations separate from recovery authority; missing storage or
an unlisted invoice number is not proof that a number was unused.

Evidence inspection and persistent-repair policy remain separate A1089 work.

### Task 8 staff refund and held-cancellation qualification, 2 November 2026

**29 December 2026, A2421.** The test now uses a plain €12 refund before voiding the invoice.
See `refundThenVoid` in the test below. The cancellation link described here has gone.

`apps/server/src/fiscal-remedy.staff-refund.test.ts` uses a real provisioned venue. Through the
till's routes it seats a party, orders a House salad and takes 12.00 in cash; it then cancels the
dish with Cancel and refund (the Refund tick, `refundableCancel` in
`apps/server/src/testing/cancel-line.ts`) and returns 12.00 in cash through the till's refund route,
naming that cancel. Only then does it cancel the invoice, with core's `recordVoid`; the refund route
deliberately refuses an already voided invoice. The filing queue sets the ordinary cancellation
aside after the original's definitive rejection.
An explicitly enabled synthetic correction is accepted by the real client and fake tax service;
the administrator then releases the same cancellation. Concurrent release and reordered retries
return the saved decision. A refund retry returns the original completed refund. The checks compare
all sale, line, tender, settlement, void, refund, drawer, print-job and series rows, plus the
immutable fiscal rows and chain head after release and filing.

The other cases retain those accounting effects while refusing record-producing remedies for
unknown outcomes, conflicting invoice identities and an already generated ordinary cancellation.
Since A1425 the administrator may release a held cancellation once its original's
correction is accepted, whichever issuing chain the correction is on. The original rejection in
these cases is synthetic stored evidence; they do not send a real refund or establish a legal
remedy. The public permitted-remedy set stays empty. The completed implementation still needs the
owner's fiscal review before landing and separate legal authority before production enablement.

No product path reaches the held-cancellation remedy today: the filing queue setting such a
cancellation aside (`cancelsRefusedOriginal` and `setAside` in
`packages/fiscal-verifactu/src/drain.ts`), `releaseHeldCancellation`
(`packages/fiscal-verifactu/src/record-remedy-held.ts`) and the correction remedy's exception for a
held (`retenido`) cancellation (`packages/fiscal-verifactu/src/record-remedy.ts:185-187`), a remedy
refused for a voided sale while `release-held-cancellation` is off or while its cancellation is not
on this box (`record-remedy.ts:188-190`). The till's **Close without paying** (core's `recordVoid`, from
`cancelBill` in `apps/server/src/close-without-paying-cancel.ts`) writes such a cancellation when
it cancels a receipt AEAT has not answered and AEAT then refuses that receipt; a receipt whose
current version AEAT has already refused, with any code, it does not cancel (`fiscal.original_refused`). With `release-held-cancellation`
off, the cancellation's case and the refused receipt's stay open. The code is kept, not deleted.

The whole-branch review reproduced a dependency cycle when a correction was appended behind an
ordinary cancellation still waiting to be sent: the cancellation waited for that correction's
answer, while the correction waited behind the cancellation. The action now refuses unless any
existing ordinary cancellation is already held for resolution. It also refuses completed,
failed or unknown cancellation states and a synthetic held absent-original cancellation. Once
the queue has actually held the ordinary cancellation, the same decision can be submitted again,
accepted and followed by its explicit release (2026-11-25: for a voided sale, only while
`release-held-cancellation` is enabled; it is off on every box). No queue-order rule was weakened.

For a definitively rejected delivery, the correction action requires a matching non-null rejection
code on the case and delivery; it refuses code 3000 in either admissible outcome. This aligns the
rejected-record boundary with the sibling remedies. The duplicate-code probe used synthetic
stored evidence: the pinned library's reducer returned duplicate outcomes for the tested 3000
reply variants, not a plain rejection. No claim that normal filing generated that inconsistent
state is made. Accepted-with-errors acknowledgement preservation retains its existing behavior.

The staff suite also exercises the built-in empty policy for all five actions in both deployment
modes. The policy is a permitted-action set shared by those modes; a future enablement decision
must account for that scope. The two Claude reviews' findings and deliberate refusal choice are
recorded in the pull request; a passing synthetic tax-service response supplies no legal authority.

**1 November 2026, Task 8 storage decision (owner).** A correction keeps the invoice's issuer,
number and issue date. Its nullable `corrects_registro_id` names the version it replaces;
a unique index permits one replacement per version, and the invoice-identity index applies
only to originals. This permits successive corrections without updating earlier records.
The generated storage migration adds the column and replaces indexes; it does not rebuild
the table.
Correction payload persistence, administrator-only remedy operations, held-case
resolution and the real AEAT second-correction proof remain part of Task 8 before publication.
Of the disputed production remedies, the corrective invoice (the replacement) is built to file as
an R5 "S" (owner's answers A–E, 2026-11-14) and offered on the case dialog for a simplified invoice
refused for a future date, a receipt's credit only once AEAT holds its receipt and its full invoice (plan PR 6b), and (2026-12-24) for a correction refused for a future date, which is issued again rather than replaced; the others stay disabled pending Q35/Q38/Q40 or a case-specific owner
decision. Q37-FIX enables the correction record and the replacement for rejected records only.

**1 November 2026, Task 8 receipt replay check.** The receipt lookup explicitly selects the
original issued alta by its empty correction link. `record-version-receipt.test.ts` stores
three versions with different issuer names, VAT and totals, then compares the replay with the
original receipt under both ordinary and reversed unordered-query traversal. Before that
filter, the reversed traversal returned the second correction's figures. This check covers
receipt replay, not the remaining current-version filing and remedy decisions.

**1 November 2026, Task 8 marker and append checks.** `Subsanacion`, `RechazoPrevio`
and `SinRegistroPrevio` have nullable stored columns. The payload round-trip cases compare the
built and rebuilt records and their XML markers, including explicit `N` and omitted fields.
The append cases exercise successive correction links after an unrelated sale, retain older
rows and recompute the new fingerprints. A competing replacement receives
`fiscal.record_already_corrected`; a missing target, different invoice, sale or node, an
anulación target or an absent correction flag receives `fiscal.remedy_invalid`.
The generated marker migration adds columns without rebuilding the table. These checks do
not implement administrator remedy actions, select the current version for filing, resolve held
cases or prove acceptance by AEAT. Those remain Task 8 work before publication.

**1 November 2026, Task 8 cancellation and consultation checks.** The cancellation queries use
the alta with no replacement. `drain.record-versions.test.ts` exercises two corrections: older
refusals do not set aside a cancellation after the current version is accepted; an unknown
current outcome keeps the cancellation and its later records unsent; a refused current version
sets the cancellation aside. A held cancellation is not set aside using an older refusal while
the current version is unknown. Every case compares the immutable record rows before and after.

`reconcile.record-versions.test.ts` exercises a consultation reporting only the second
correction's reference. Earlier delivery rows and acknowledgements stay unchanged; the current
version still receives lost-acknowledgement recovery or no-trace resubmission. The reconciliation
write transaction rechecks which versions remain current after the network request; a correction
appended during that request prevents a stale resubmission of its predecessor. These tests use
the library's fake authority; live second-correction acceptance, the administrator action boundary
and held-case resolution remain unfinished.

**1 November 2026, Task 8 payload and backend version admission.** The row converter refuses
optional library fields without stored counterparts rather than silently discarding them, including
explicit `N` flags. It also refuses caller-supplied `RefExterna`: the drainer assigns the stored row
id when submitting. Credit-note and substitution admission use the unreplaced version's invoice
type; a correction from F2 to F1 therefore refuses the existing R5/F3 paths, while a correction to
F2 permits them. Void identity and origin come from the issued original, while its chain pointer
uses the current head. These are synthetic storage and backend checks; no new remedy is enabled.

**2 January 2027 (A2791):** the reference now also names the record's bill after its row id
(`referenceOf`, `packages/fiscal-verifactu/src/bill-reference.ts`).

**1 November 2026, Task 8 administrator action boundary.** The fiscal module grants
`fiscal.remedy` to administrators only. `applyRecordCorrection` checks the live management
session and the caller's server policy before creating a correction and its case-resolution event
in one transaction. A retry with the same decision returns the saved record and event; changed
facts under that action key are refused. Its checks include the target node and environment on
replay. The synthetic cases retain original record and delivery rows, exercise two successive
version cases and report a malformed predecessor without rewriting it.

The public `POST /management-api/fiscal-records/remedy` route refuses every remedy kind.
Client-supplied enablement and operator fields cannot grant authority. No production action is
enabled. The HTTP adapter covers synthetic corrections to stored invoice facts for rejected records
and records accepted with errors. The separately gated synthetic absent-original operation is
described below. The separately gated corrective HTTP adapter is also described below. Resolution
of existing held cancellations now has the synthetic path described
below. Actual staff cancellation/refund qualification remains Task 8 work. The live second-correction
prerequisite is recorded in the dated entry below.

**2 November 2026, Task 8 synthetic corrective-invoice transaction.** The internal operation
uses the existing core correction writer, which now accepts a management session and still checks
`sale.rectify`. The remedy operation separately checks the live administrator's `fiscal.remedy`
permission and its server policy. It requires a current alta with a matching rejection or
accepted-with-errors case and delivery evidence; unknown outcomes, duplicate conflicts and an
already generated cancellation are refused. It binds the original sale and issuing node from the
selected record and host, then writes the corrective sale, its numbered R5, delivery and case event
in one transaction. The earlier sale, fiscal rows and tenders remain unchanged in these tests.
Retries compare the complete decision and return the saved sale, record and event without another
number or payment. A failed resolution rolls the accounting and number allocation back.

`record-remedy-corrective.test.ts` exercises this internal transaction with real accounting and
fiscal writers. No new production remedy is enabled.

**2 November 2026, Task 8 synthetic corrective HTTP boundary.** With a test policy explicitly
allowing `corrective-invoice`, the management route passes validated signed line facts to that
transaction. The host supplies the node, deployment environment and clock; the action uses
`operator_script` origin and the authenticated administrator. Client claims for those values are
refused. The wire input accepts the series, total, operation description, whole-invoice flag and
lines with number, name, language descriptions, quantity, unit price, VAT rate and base, plus
optional gross amount, product id and original-line id. Other line metadata is refused rather
than discarded. Core retains its accounting, whole-invoice, line-reference and series checks.

`record-remedy-corrective-http.test.ts` exercises the real route and writers, including distinct
production/preproduction stamps, fractional quantities, whole-invoice credits, parallel retries,
changed decisions, live write authority and clock refusals. These synthetic operations leave the
earlier sale, fiscal records and payment/refund rows unchanged. The route's default policy remains
empty. Existing held cancellations have a separate synthetic path below. Actual
staff cancellation/refund integration remains unfinished; this HTTP milestone does not complete Task 8.

**2 November 2026, Task 8 synthetic held-cancellation release.** A cancellation already set
aside has its own immutable identity, so this operation submits that existing record. With a test
policy allowing `release-held-cancellation`, you name the held cancellation, its case and the
accepted current invoice version. The operation requires the same sale, invoice identity and
environment, a cancellation written by this box or a box in its takeover history (since A1425
the accepted version may be on any issuing chain), an ordinary cancellation still set aside, and
its matching `fiscal.anulacion_retenida` case. A pending, unknown, rejected, accepted-with-errors or superseded
invoice version is refused. Production policy remains empty.

The delivery becomes pending and due at the action's clock reading, its held acknowledgement is
deleted, and a resolution event records the signed-in administrator and complete decision in one
transaction. The event names no new remedy record. Changed decisions or another administrator
cannot reuse the action key. A retry returns the saved release even after submission; it still
checks the current administrator, server policy, writable host, node and environment. An earlier
different resolution rolls the delivery and acknowledgement changes back.

`record-remedy-held.test.ts` sends a correction through the real client to the fake tax service,
releases the held cancellation, and then submits that same cancellation. Its fiscal rows, chain
head and sales stay unchanged by the release. This synthetic exercise does not qualify the actual
staff cancellation/refund path or a production legal remedy. Those remain before whole-item review
and publication. Since A1425 (#2570) a new cancellation goes on the chain of the box running now,
whichever box made the sale.

**2 November 2026, Task 8 synthetic absent-original cancellation.** An administrator explicitly
selects the operation for a current rejected alta with matching case evidence. Unknown outcomes,
duplicate conflicts, a different case, an existing cancellation and a superseded version are
refused. The new immutable cancellation keeps the invoice identity and issued origin, carries
`SinRegistroPrevio=S` and joins the current chain head. Its delivery and resolution event commit
together. A retry compares the complete decision and returns its saved result without another
append. These checks leave sales and earlier fiscal rows unchanged; they do not qualify a staff
refund or resolve an already generated unsuitable cancellation.

The filing loop distinguishes this stored absent-original operation from an ordinary cancellation
of a rejected original. Synthetic filing tests send the former and retain the ordinary hold.
The production enabled set stays empty. This is an engineering path under the plan's synthetic
gate, not an adviser answer or a new live AEAT receipt. Historical descriptions of ordinary
cancellation holds below retain their original scope.

**2 November 2026, Task 8 live second-correction prerequisite.** Verifactu
[#150](https://github.com/waitron-io/verifactu/pull/150) adds the manual `double-correction`
probe. Its single authorised [AEAT TEST run](https://github.com/waitron-io/verifactu/actions/runs/41370629637)
submitted an original alta and two description corrections under invoice
`CI/20261102/41370629637-DOUBLE`, dated `02-11-2026`, on one synthetic installation.
All three batch and line replies were `Correcto`, without an error code. Each correction kept
that identity, used `Subsanacion=S` and `RechazoPrevio=N`, and linked to the preceding version.
The final consultation returned one `Correcto` record with the second correction's description,
fingerprint and link to the first correction.

The [dated evidence](../superpowers/specs/2026-11-02-aeat-double-correction-evidence.json)
retains the records, parsed replies and request/reply SOAP after identity masking. You can use
this as the Task 8 storage design's live prerequisite for two successive corrections. It does
not settle which invoice errors legally permit that remedy or enable production policy.
Rejected originals, changed money or tax, actual staff refunds and held-record resolution remain
outside this run; the remaining Task 8 workflows still need implementation and qualification.

| Source, checked 2 November 2026 | Exact words | Observation |
| --- | --- | --- |
| [AEAT TEST run 41370629637](https://github.com/waitron-io/verifactu/actions/runs/41370629637), three submission replies | `EstadoEnvio: "Correcto"`, `EstadoRegistro: "Correcto"` | The original and both S/N description corrections received those states. |
| Same run, final consultation | `ResultadoConsulta: "ConDatos"`, `EstadoRegistro: "Correcto"` | One record carried fingerprint `BB7FFF9845DDB687E31FA5404A273EE186F9D3FAF6FC8EC7B8A04E00ECF2F3F1` and description `Double correction probe: secondCorrection`. |

**2 November 2026, Task 8 corrected-fact requests.** The synthetic HTTP adapter accepts partial
corrections to the stored description, issuer name, invoice type, recipients, tax breakdown, total
and tax amounts, corrective/substitution references and correction amounts. Omitted fields keep
the selected version's facts; explicit null removes optional recipients or correction fields from
the new version. The invoice's issuer tax number, number and issue date remain unchanged. Reference
calendar dates survive a change in generation offset. Amounts must be exact decimal strings;
nested unknown fields and malformed choices are refused before the record builder, which still
validates the complete record. The saved decision includes all supplied facts and the prior outcome,
so changing a fact on retry refuses while object key order does not matter. Tests compare original
records, deliveries and sale rows. These are synthetic record corrections, not new accounting or
refund operations; all production remedies remain disabled. _2026-11-11: a changed rate, base, VAT,
total or correction amount is now refused with `fiscal.remedy_amount_changed`, before the saved
decision is compared; a changed tax type, regime, taxed or not-subject class or exemption reason on
a breakdown line is refused with `fiscal.remedy_class_changed` at the same point; see [A1481](#a1481-a-fix-never-changes-an-invoices-amounts-owner-2026-11-11)._
_2026-11-14: Q37-FIX enables the correction record in production, for rejected records only; see
the W41s entry. A changed
issuer name is refused with `fiscal.remedy_issuer_changed`; a changed invoice type, recipients,
correction type, corrected invoice or replaced invoice, or null for one the record carries, with
`fiscal.remedy_printed_fact_changed`._

**2 November 2026, Task 8 explicit accepted-with-errors description decisions.** With a synthetic
server policy, `priorOutcome: "accepted-with-errors"` requires both an accepted-with-errors delivery
and that cause on the selected filing case. The correction retains `Subsanacion=S` and
`RechazoPrevio=N`; the rejected path retains S/X. Omitting the selection means rejected, so omitted
and explicit rejected decisions share one saved result. A changed selection under a saved action
key is refused. Retries after a later delivery outcome and clock change preserve the saved result.
The tests compare earlier records, deliveries and case facts, including two successive synthetic
accepted-with-errors corrections. These are local engineering checks, not AEAT acceptance or a
decision that a particular invoice error permits this remedy. Production policies remain empty.
_2026-11-14: Q37-FIX enables the correction record in production for rejected records only; a
correction of an accepted-with-errors case stays refused (`fiscal.remedy_disabled` naming
`priorOutcome`) unless a policy carries `ACCEPTED_WITH_ERRORS_CORRECTION`. A record of a former main
this box took back keeps the reach A1342 gave it, both outcomes. Checked by the default-policy and
returned-record cases in `packages/fiscal-verifactu/src/record-remedy-http.test.ts`; see the W41s
entry._

| Source, checked 2 November 2026 | Exact words | Scope |
| --- | --- | --- |
| [AEAT service description v1.0.3, §9.1.2, p.56](https://sede.agenciatributaria.gob.es/static_files/AEAT_Desarrolladores/EEDD/IVA/VERI-FACTU/Veri-Factu_Descripcion_SWeb.pdf) | “No informar <RechazoPrevio> o informarlo con valor N” | The ordinary correction operation uses S with an absent or N prior-rejection marker. The section covers accepted records, including acceptance with errors, when another invoicing remedy is not required. This does not settle the adviser's open questions. |

**1 November 2026, Task 8 synthetic HTTP description correction.** With an explicit server-side
test policy, the route appends a correction and resolves its case. It accepts a description, case
and record references, reason and action key; it refuses unknown fields, including client claims
about policy, operator, node, deployment, software identity or generation time. Boot supplies
record-generation facts through the module route context. Its write check reads the current mode,
primary role and fence and requires trading admission; the adapter binds the clock to the stored
issue zone inside the write transaction. The invoice identity, amounts, tax breakdown, recipient
and corrective/substitution fields come from the selected immutable record. Tests preserve these
fields across a summer-to-winter offset change and retain the original invoice calendar day.

The saved decision excludes server generation facts, so a retry after the clock advances returns
the committed record and event. A changed description under that action key is refused; a changed
original delivery outcome after commit does not generate another correction. Two successive
rejected versions are exercised through HTTP with the earlier records and case facts retained.
These are synthetic checks, not AEAT acceptance or legal enablement. The production policy
remains empty; every disputed production action is refused.

 Earlier
Task 7 automatic-switch requirements below are historical; the 1 November decision supersedes them.

**2026-10-12, a conflict no longer holds its chain (owner).** A record AEAT refuses as a duplicate
(3000) while holding a different or cancelled record under that key is now `rechazado` with code
3000, with its incident and filing case, and the chain's later records are still sent
(`handleDuplicate`, `packages/fiscal-verifactu/src/drain.ts`). AEAT preproduction accepted, without
a warning, a later record after a conflict over changed contents; none after a conflict over a
cancelled record was tested ([W41s-1c
receipt](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#successor-receipt-2026-10-12-w41s-1c-both-probes-re-run-with-fresh-chains)).
The owner wants three conflicts in a row to switch to a fresh number series automatically and keep
selling (needs Tasks 4 and 7). A cancellation whose original AEAT refused is now set aside on its
own (envío state `retenido`, migration `0005_envio_retenido`) with an `error` incident and a filing
case, both `fiscal.anulacion_retenida`, and holds nothing behind it. A record accepted with errors
opens a filing case unless AEAT exempts the code (2004, 2009); a re-sent one AEAT answers as a
duplicate (3000), and one the reconciliation sweep corrects (`reconcile`, run by the daily
reconciliation sweep), are judged by the stored copy's own error, read from the duplicate detail or
AEAT's consulta. What still holds later records: the wait behind an unknown answer or a whole sending AEAT
refused. Refusals of single records hold none, however many come in a row (owner, 2026-12-28, A2571).
When AEAT refuses a whole sending with a code that is not a technical fault of its own, the manager
gets the alert at once and the email about a minute later; a refused certificate sends that email too
(watcher, 2026-12-29, A2571).

**2026-10-13, old-backup authentication:** the owner chose the verifier in the selected
backup for cold restore; live takeover keeps the live verifier. The key name is now stored
beside each newly minted verifier, shown with the handover secret, and read from the placed
backup before the restore authentication callback. The runbooks warn you to keep older paper
keys until no backup from before their replacement remains. No outside current-key record is planned.

**2026-10-12, standby decision:** the owner selected dormant reservation at join and activation at
takeover. _2026-11-14 (A947 3b-F):_ for a Veri*Factu spare, nothing fiscal is reserved at the join and the
activation writes its dormant setup first (option (c) of the [3b plan](../superpowers/plans/2026-11-04-a947-3b-spare-hosts-store.md)'s question Q1; the owner's choice is recorded only as the campaign watcher's relay of 2026-11-04). Historical signature verification
is separate from current outside consumption; it does not authenticate the caller or prove the
current register state. Takeover must
authenticate the administrator, isolate the old box, rule out parallel recovery and check
outside consumption before atomic activation. All three invoice purposes stay separate.

**Update, 2026-10-04:** the owner requires prevention before conflict recovery, including an
old-backup restore on new hardware with no internet. The
[revised design](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md)
records manual recovery, a paper allocation register in the recovery pack, an optional cloud
registry reachable by phone, emergency random series and an explicit later switch to a fresh
short series. Device evidence is optional. Matching invoice date and amounts no longer excuse
a fingerprint mismatch. Q5(f) and Q33–Q40 in the adviser document are revised, and Q41 covers
issued invoices missing from the backup. The owner approved this design ("lgtm") and selected
queue execution. The [revised implementation plan](../superpowers/plans/2026-10-04-fiscal-prevention-and-offline-recovery.md)
separates development from production-enablement gates: prevention and evidence work can
proceed while adviser answers are pending; disputed remedies retain explicit gates. It includes
an allocation-contract checkpoint, live AEAT probes, offline recovery, corrective workflows and
a separately owned Cloud registry workstream. The owner approved the revised plan on 2026-10-04;
it replaces the 2026-10-03 task list while W41s remains the backlog item. The owner approved
the allocation and recovery contract in §9 and granted W41s-4 a narrow H2 scope exception on
2026-10-05. Task 2 landed as [#1213](https://github.com/clintongormley/waitron/pull/1213).
W41s-1 completed eight synthetic preproduction probes;
[the dated protocol receipt](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#71-protocol-receipt-2026-10-05-w41s-1)
records each outcome and its limits; the library probe PR is
[waitron-io/verifactu#132](https://github.com/waitron-io/verifactu/pull/132) (no release tag was created).
**Update, 2026-10-05 (W41s-1d):** [the asesor questions](../compliance/asesor-questions.md)
Q33–Q41 and [the findings, §16](../compliance/verifactu-findings.md#16-aeat-test-service-observations-for-conflict-recovery-added-2026-10-05-w41s-1)
now carry the test-system receipts and their limits. The legal questions remain open.
W41s-10c landed as [#1264](https://github.com/clintongormley/waitron/pull/1264). A231 #1256 has
landed before A948 enabled the prepared table and unpaid-departure F1 paths. **Next action:** continue the approved dependent W41s tasks in campaign order,
keeping each task's fiscal and adviser gates.
**Update, 2026-10-12 (W41s-1c re-run):** the clock fix merged as verifactu
[#141](https://github.com/waitron-io/verifactu/pull/141) and both probes ran again on its main
commit; [the dated receipt](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#successor-receipt-2026-10-12-w41s-1c-both-probes-re-run-with-fresh-chains)
sits beside the partial one. Every line was free of 2004. The successor after a 3000 refusal,
the batch successor sent with its refused predecessor, the next successor after it, and the
successor linked to an unsent cancellation all returned `Correcto`. An exact re-send of the
accepted batch successor returned `Incorrecto`/3000 with `EstadoRegistroDuplicado` `Correcta`.
No consulta, production run or legal answer is behind this; existing holds are unchanged.

A line AEAT moves away from its record's position is never applied, so that record stays unknown and
is retried, while records whose line is still at their position are applied as usual. A record whose
line AEAT moved in every reply it was sent in would never be confirmed: Route B's lookup never runs
for it, each retry sends it again in the same chain order while the later records of its chain wait
behind it — loud (an alert per record) and never a wrong acceptance. One option for the owner, not
built: after a mismatch, send each unknown record again in an envío of its own. An incident is not
stored while one with the same code for the same sale is open, so while a
`fiscal.respuesta_descuadrada` is open for a sale, a later mismatched reply to an envío whose first
record belongs to the same sale (that record again, or the sale's cancellation) keeps none of its
lines.

**2026-10-22, A985 observation:** the cancellation-reply identity question is
answered for the two synthetic cancellation submissions in
[run 39721604913](https://github.com/waitron-io/verifactu/actions/runs/39721604913): both replies
named the cancelled invoice and operation `Anulacion`. The unchanged retry returned `Correcto`,
not duplicate `3000`; its lookup returned `Anulado` with the cancellation's fingerprint.
The duplicate-response path remains unobserved in this run. See the
[dated findings and limits](../compliance/verifactu-findings.md#19-cancellation-replay-zero-total-and-wrong-fingerprint-added-2026-10-22-a985).

**W41s-4 reconnect qualification, recorded 2026-10-12:** extend the reconnect qualification
through the recovery runtime path; the recorded test exercises an offline and then successful
fiscal drain without a series switch.

Importing, matching or reconciling recovered history, and any missing-history remedy, stay out: the owner's answer to Q41 (owner, 2026-11-18, question 10 of the [19 November sheet](../compliance/2026-11-19-adviser-meeting.md)) is to record what happened rather than rebuild lost invoices (the incident record below); the adviser is still to confirm the details. A1342 (#2654) stops a returning old main box once a spare it vouched for has taken over. A1418 stops a solo main box after it verifies a newer copy in its bucket signed with its own key. A box that cannot verify a replacement can still trade. Qualify live AEAT reconciliation, production TLS and a till payment through a booted restored server. Of Task 8's disputed production remedies, the corrective invoice (the replacement) is built to file as an R5 "S" (owner's answers A–E, 2026-11-14), and for a full invoice as an R4 "S" (A1407, switched on 2026-12-01), and offered on the case dialog for a simplified or full invoice refused for a future date, and a receipt's credit only once AEAT holds its receipt and its full invoice (plan PR 6b); the others stay disabled pending Q35/Q38/Q40 or a case-specific owner decision. Once its original's correction is accepted, on any issuing chain, an administrator may release a held cancellation through a remedy, which only a test policy enables today (production's `ENABLED_REMEDIES` holds only `record-correction`, `replacement-invoice` and `full-invoice-replacement`, for rejected records, and adds the accepted-with-errors correction only for a former main box's records (the returned-record allowance); `packages/fiscal-verifactu/src/record-remedy-routes.ts`).

## C126 (cancelling an order whose invoice was issued credits it; owner, 2026-10-02, option b, decided without the asesor) — landed as #1030

_2026-11-26: CANCEL-UNSERVED PR 3 ([plan](../superpowers/plans/2026-11-25-cancel-unserved.md) §5) replaces C126 for a printed bill nothing was served on, nobody paid and that names no customer: the till's **Nothing was served** files a cancellation of the receipt, not a corrective._

_2026-12-16 (A1986 follow-up 2): the route this entry was built on, `POST /api/working-orders/:id/cancel`,
and its approver list, `GET /api/cancel-credit-authorizers`, are gone. A bill is cancelled through
**Close without paying** (`POST /api/bills/:id/close-without-paying`), whose notes are under
[Reopen bill](#adviser-split-after-print-a-printed-bill-is-split-by-a-whole-credit-note-and-copies-of-its-dishes-watcher-2026-11-20)._
_2026-12-02 (A1643 PR 2): on a full invoice naming a customer, the cancel files an R1 to zero in the
full invoices' corrective series; an invoice already corrected is credited for what it
stands at._

- **C126 (cancelling an order whose invoice was issued credits it; owner, 2026-10-02, option b,
  decided without the asesor) — landed as #1030.** The credit (`apps/server/src/cancel-credit.ts`) is
  an R5 corrective invoice, by differences, for the whole invoice. The PIN override is B33
  (#1041). The owner dropped the dashboard Orders screen's "Invoice not credited" mark
  (2026-10-02 ~12:05): such a bill is to show as Cancelled with its credit note. Open:
  - **B32 (the till offers "Cancel and credit"; owner, 2026-10-02 ~12:05) — landed as #1055.**
    The dialog's dismiss button reads "Keep the bill" ("Mantener la cuenta"), not the
    shared "Cancel" beside "Cancel and credit" (owner, 2026-10-02). The owner also kept the
    cancel's answer empty.
    _2026-11-26 (CANCEL-UNSERVED PR 3): the owner chose "Say what was filed" — "The till's message
    is right straight away; your bills rule for the number stays." The answer that said it went with
    the route (2026-12-16)._
    _2027-01-01 (A2759): a closed bill that a refund left owing is never recorded as left unpaid by
    staff. Close without paying refuses it, and so does `POST /api/parties/:id/unpaid-departure`, which
    the till no longer calls._
  - **Done by B34 (#1077, 2026-10-03; owner, 2026-10-02): a counter order invoiced when it was placed and still
    unpaid can be cancelled with a credit note at the till.**
    _2026-12-16: the box cancels a Counter order through Close without paying
    (`apps/server/src/close-without-paying-counter.test.ts`, "the cancel ending on a Counter order");
    the till opens that screen for a table's bill, a sent Counter order and, from Bills, one the day close
    left unpaid (`apps/till/src/screens/close-without-paying.ts`)._
  - **A fully credited bill's original invoice can still be reprinted**, from the till and from
    the dashboard; the server allows it. Whether a reprint should say the invoice was credited is
    not decided.
  - **Left in the dashboard Orders plan and spec after #1034 landed beside C126:** their banners
    still say C126 "is to" credit the bill (it is built); the plan's owner-answers row 7 still says
    "Task 2, as written" for the dropped mark; its Task 1 voided-bill case still lists
    `invoiceNotCredited: false` with no pointer to the drop; and #1034 did not write its planned
    test that a cancelled bill with an invoice shows its credit note.

## A1571. What AEAT's answers to real certificates change

Left open by A888's session with the owner on 2026-11-25 (A795's design
[§8](../superpowers/specs/2026-10-18-a795-aeat-certificate-after-setup-design.md)). What was run, and
its limits: [first-aeat-contact.md](../compliance/first-aeat-contact.md#2026-11-25--real-certificates-against-both-environments).

Not established: how AEAT answers a certificate that is only expired (the one tested was revoked
too, and its company is closed), a company seal at either address, where a seal keeps the tax ID
(owner: no seal is needed), and a Windows export.

## Takeaway set menus and drinks without food: waiting for the adviser

Two of the [VAT rates design](../superpowers/specs/2026-11-21-vat-rates-design.md#open-with-the-adviser)'s
points wait for the tax adviser (question 4 of the
[19 November sheet](../compliance/2026-11-19-adviser-meeting.md)). Taken away, a set menu's price is
divided between its dishes, when their takeaway rates differ, in proportion to their à la carte
prices (owner, 24 November); he is asked to confirm it. On 18 November he said drinks served in the
restaurant without food may take 21%, certainly once the kitchen has stopped serving; until he says
which rule he relies on, every drink served on the premises is at the one dine-in rate (owner,
21 November). Either answer can change the rate a ticket is filed at.

## Offer 2%, 5% and 7.5% taken away once modelo 303 can report them

Spain's pack lets a person pick only 0, 4, 10 and 21% for a product taken away, not 2, 5 or
7.5 (`pickableVatRates` in `packages/country-es/src/spain.ts`),
because `mapModelo303` (`packages/reporting/src/modelo-303.ts`) has a box for only those four and
refuses any other rate, so one sale at 5% would make that period's modelo 303 download fail.
Check which of 2, 5 and 7.5 have a row on the current modelo 303 form (the committed AEAT record
design, `packages/reporting/reference/DR303e26.xlsx`) and map those; the code says the 5% row is
gone from the 2026 form (`DEVENGADO_BOXES` in `packages/reporting/src/modelo-303.ts`). A rate
with no row cannot be offered taken away. `apps/server/src/vat-rates-reportable.test.ts` fails if
the pick list is widened without the mapping.

## Correcting a paid invoice: what A802 left open

Staff correct part of a paid invoice from **Refund** on a past receipt (A802, the
[design](../superpowers/specs/2026-10-20-a802-partial-paid-invoice-correction-design.md) and the
[reshape plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-a802-reshape.md); how it runs is the
[owner's decision](#a802-a-correction-runs-like-a-bill-in-reverse-owner-2026-11-12)). Left open by
A802 slice 5b (#3108):

- **Counting an earlier ordinary refund towards a correction:** the design's assignment of earlier
  refunds is not built, so such a refund stays unrelated.

Also open, from before A802:

- **The derived correction path**, which works out VAT by rounding, checks almost nothing against
  the invoice when it files by differences: a −12.00 corrective whose lines came to −12.10 was accepted
  (from `e56323007c`, #982; the runs in the [A802 slice 3 plan](../superpowers/plans/2026-11-10-a802-correction-history.md)).
  A receipt's restatement refuses such a split (`sale.correction_breakdown_invalid`).

Left open by A1642 PR 3:

- **A share given back from a dish in one of two divided set menus prints spread over both**
  (watcher, 2026-12-05 04:21, A1642 PR 3 point 4 (b)). On a corrected receipt, 1.00 given back off the
  Burger in Lunch to go (11.63) prints as 0.68 off Lunch to go and 0.32 off Lunch B (5.50)
  (`restated-invoice.test.ts`, "shares a set-menu part given back over every divided set menu by
  price"; `withRestatedDiscounts`, `apps/server/src/restated-receipt-lines.ts`, through core's
  `setMenuPartsLeft`); the VAT table and the filing are right. The fix chosen is (a): at sale, link
  each filed set-menu dish row to its order line in `sale_line_dishes`, which needs no migration.
  Today only `linkSaleDishes` (`apps/server/src/order-portions.ts`) writes that table, for dishes
  bound to a portion, and two places read it: `cancellation-refund-value.ts` (a cancelled dish's
  refund value) and `setMenuRows` in `wrong-vat-rates.ts`, which already reads set-menu dish rows
  through it and would see the new links. No other product code under `apps/` or `packages/` names the
  table (a search for `saleLineDishes` and `sale_line_dishes`, 2026-12-05), so no kitchen count or dish report reads it.

## "No tax (0%)" is an open fiscal question, and it must be answered before the first live filing

The 2026-10-09 research found the only 0% rate in the VAT Law is art. 91.Cuatro, goods
donated to non-profits; the 0% on basic foods ended on 30 September 2024.

From **The product editor and menu (#345, #379, #387) — what is left open.**
[Operator guide](../../apps/server/src/guide/en/products.md); [developer guide](../developers/products.md).

- The selector shows the menu's zero-rate class under that name; pricing puts the
  whole gross in the base with zero VAT, and Veri\*Factu files it as `S1` — taxable, not exempt — at
  a 0.00 rate. AEAT separately requires a _non-subject_ operation to record its cause (`N1`,
  Articles 7, 14 and others; `N2`, place-of-supply rules), and nothing established that any of this
  venue's products is legally non-subject. Asesor question Q20 asks which intended cases belong in
  `S1` and which need `N1` or `N2`, and whether the label should read "IVA 0%" rather than "Sin
  impuestos". **Non-blocking while pre-production; blocking before going live.** If the answer moves
  a case to `N1`/`N2`, that is an explicit classification threaded through sale facts, reporting and
  every Veri\*Factu sale and correction path — never a quiet redefinition of `zero`.

## Loose ends left by A230 (`@waitron/verifactu` 0.2.1, #1099).

- A resent cancellation AEAT already holds now counts as accepted when AEAT's stored fingerprint
  matches the cancellation's (`drain.ts`'s `handleDuplicate`; a mismatch is refused with
  `fiscal.duplicado_anulado`). The TEST-service retry in A985 returned `Correcto`, with a
  subsequent lookup `Anulado` and the matching cancellation fingerprint. A real
  `3000`/`Anulada` response and Waitron's handling of it remain unobserved in that run.
  [Findings](../compliance/verifactu-findings.md#19-cancellation-replay-zero-total-and-wrong-fingerprint-added-2026-10-22-a985).
- A voided sale whose lookup AEAT answers under the sale's own reference is not handled; not
  shown to happen either way.
- An unusable `TiempoEsperaEnvio` is not recorded anywhere (the raw value is dropped).

## Bundle: Settle the hold behind an unknown answer

2 entries, size S.

- **Still open after W41s-3 (#1289): one reply can open up to 1,000 filing cases.** A refusal
  that applies to every later record (one about the taxpayer's identity, say) opens one case per
  record in that reply (`MAX_REGISTROS_POR_ENVIO`), and later replies open more.
  [Detail](fiscal.md#still-open-after-w41s-3-1289-one-reply-can-open-up-to-1000-filing-cases)
- **Re-examine the hold behind an unknown outcome once AEAT's developer channel answers** — OPEN (owner 2026-10-06).
  The owner's view on [Q47](../compliance/asesor-questions.md#q47-keeping-a-chains-later-records-unsent-added-2026-10-12) (S19),
  (owner, 2026-11-18; the adviser is still to confirm the details): nothing seems to need holding back, since AEAT accepts later records when
  an earlier one is refused; the owner suggests asking AEAT's developer channel first. No change until then.
  [Detail](fiscal.md#re-examine-the-hold-behind-an-unknown-outcome-once-aeats-developer-channel-answers)

## Bundle: One authorised edit of a protected test, plus its neighbours

4 entries, size S.

- **`packages/fiscal-verifactu` code** — found by #562 while pruning comments. **Open:** the inner
  try/catch around the log call in `aeat-transport.ts`'s `closeAll` is dead; removing
  `appendToChain`'s nested `tx.transaction` leaves the real-collision test passing but three
  stubbed cases fail. `write-path.e2e.test.ts` points
  at fixture lines that have moved. [Detail](fiscal.md#packagesfiscal-verifactu-code)
- **Reconcile the protected fiscal write-path test's old policy quotation.** Its header still says
  no fiscal condition blocks a sale; the approved local conflict stop is an exception. Keep its
  behavioral assertions and protected-file scope intact.
  [Detail](fiscal.md#protected-write-path-test-policy-quotation).
- **Test files in `packages/fiscal-verifactu` still name their database handle `pg`**
  (`git grep -l 'const pg = ' packages/fiscal-verifactu`), among them `write-path.e2e.test.ts` and
  `inmutabilidad.test.ts`. Rename it in the same authorised edit. Left by the T2 sweep (2026-09-23).
- **Deleted-spec citations in `packages/fiscal-verifactu/src/write-path.e2e.test.ts`.**
  The golden test must pass unedited. Keep these citations until the protected edit described
  here is authorised (Lane K watcher, 2026-11-23 00:59).

## An incident record the venue can show the tax office: hardware faults, a break-in, lost data

Asked whether a venue whose server was restored from an old backup may rebuild the missing
invoices from AEAT's query service (the adviser's answer 1.16 of 15 November), the owner answered
(owner, 2026-11-18; the adviser is still to confirm the details; question 10 of the
[19 November sheet](../compliance/2026-11-19-adviser-meeting.md)): "if the data is gone, how would
we rebuild? the important thing is to record all issues eg hardware issues, being hacked, data
loss, etc, so that we can explain what happened". This replaces the 15 November recommendation
(D9) to keep what AEAT returns so copies could be rebuilt. The venue needs a record of every such
incident that outlives the data it explains and that it can show the tax office. Not designed:
what is recorded and by whom, how a person adds an incident the box cannot see (a break-in), what
the box adds by itself, and how the record reaches the tax office.

## Receipts issued a day after the meal ended that still carry only the issue date

LATER-SALE-DATE (below) says the meal ends at the first of printing the bill, the last payment or
the close of the business day. Among the paths that issue a receipt on a later day, these still file
the issue date alone. Under that rule each should carry the earlier of the print's day and the last
payment's day, no later than the day the business day ended; what is left is building it (lane L's
review of #5763):

- **Pay for items on a printed bill paid by a card at the reader:** the rest's receipt, and the
  receipt for the items paid for, are issued when the card completes, with no meal end from the
  printed bill (read, not run). Paid in cash or by a hand-keyed card, both take the printed
  bill's meal end.
- **A reopened bill its payments do not cover exactly**, printed or paid on a later day, takes no
  meal end from the original printing (read, not run).
- **Pay for items on a bill not yet printed** passes no meal end (read, not run).

## Decisions and deliberate limits

### Uncertain receipt delivery

The owner decided on 30 December 2026, "No, stay with the original", as on 7 October 2026: "a retry after a failed or
uncertain send is still the original". So a guest can hold two originals, one of them perhaps cut short:

- after a print that stopped halfway, whether the next original is a retry, a move to another printer, a new print or an
  email;
- after a print whose "printed" report was lost or came too late;
- when a printer is deleted while it is printing. For a full invoice, the next copy is a duplicate if the agent
  confirms that it printed before a newer delivery attempt exists;
- when `close-reopened` (A2548), asked to print an unchanged reopened bill, prints a full invoice or its
  correction again after such a print. Lane L reproduced it with a full invoice on 28 December 2026;
- when the old box printed the original after the last copy before an emergency switch: **Reprint**, **Print again**,
  **Orders**, **Retry original** and `close-reopened` on the new box can print a second one. Lane L ran it on 28 and 29
  December 2026, the second time by deleting the print's record, not with a real switch. The new box can also print it by itself;
- when the old box was sending a receipt to its printer as it died, and that paper did come out. Once the old box's
  records are back, a receipt made after the last copy is listed as not delivered and its next paper is the original,
  unless a full invoice has replaced it, a DUPLICADO of it had printed, or an email of it was sent or may have arrived. An email that was being sent, or a full
  invoice's print, still comes back as perhaps delivered.

The outbox's job count does not say how many papers came out.

Limits of which paper is the original (A2011):

- While a print is still waiting or being tried, **Reprint** and **Orders** give a DUPLICADO and the original can still
  come out later; **Print again** in Bills moves it to another printer once it counts as stuck.
- A print a printer took and never reported on stays "already waiting" until the box can hand it out again, when its
  printer is back. A receipt that is not a bill's own, with no failed delivery before, offers a DUPLICADO instead, unless it was
  opened while its print was stuck.
- For a paid receipt that nothing has tried to print or email, and that is not yet listed as not delivered, **Reprint** and
  **Orders** give a DUPLICADO, and its original can still print by itself.
- For an unpaid bill, **Reprint** and **Orders** print the original only once a print of it gave up, and
  all three buttons give a DUPLICADO once staff recorded it as left without paying and its print gave up. Once the guest
  pays, they give the original. **Reprint** and **Orders** also give a DUPLICADO on a paid bill that is reopened and
  still open, when its receipt is listed as not delivered and was never printed.
- Once a DUPLICADO has printed, or while one waits at a printer that is switched on, all three buttons give a DUPLICADO, even if the original's own print then gives up;
  **Retry original** still prints the original where it is still shown: in **Bills** it is left out while **Print again**
  lists a receipt printer. While that print still waits and is stuck, **Print again** moves it to
  another printer as the original, though a DUPLICADO has printed.
- An email that may have arrived makes a receipt's next paper a DUPLICADO; a full invoice still prints its original.
- The receipt routes behind **Print again**, **Reprint** and **Orders** refuse a full invoice whose print gave up.
  **Print again** prints its original on the device's invoice printer or, on a device with none, for a full invoice made
  by **Make a full invoice** or **Change customer**, on its receipt printer. **Retry original**, where it is still shown,
  **Invoice printer** and **Print queue** print it too.
- After an emergency switch, for a receipt the old box made after the new box's last copy: **Print again** prints it, and
  so does **Orders** from the receipt's own row; **Reprint** on the copied bill prints nothing, and **Orders** refuses that
  bill. If its first print was still waiting or being printed there when a DUPLICADO of it had printed there, it gives
  only a DUPLICADO. A receipt the copy already held keeps its waiting print, so its original still comes out.

**Collection after a correction (C50).** The watcher ruled out a corrected-total line on 26 December
2026. After a €2.42 credit, the original and copy showed €18 total and €15.58 cash or €20 cash with
€4.42 change. The [29 September question about replacing the invoice](../compliance/asesor-questions.md)
is separate.

**A receipt waiting to print at the backup can print twice (A2011; watcher, 29 December 2026).** Ana's €23.50 receipt
was waiting to print when the backup was taken, and printed a minute later. The restored box prints the same receipt, with
the same number, once more. So does the spare after an emergency switch. It stays that way: nothing is filed or counted
twice, while the cure would keep back receipts guests still wait for and raise an alert for each.

**What the alerts for two boxes' papers leave out (A2469, lane L's choice, cleared by the watcher, 27 December
2026).** It replaces A2428's rule, which spoke only of a shared refund. When an old box's records come back after an
emergency switch, Alerts now says "The sale on receipt A/1 was corrected on more than one box." or "Two boxes issued A/1 and NS/1
for the same sale." Every box still files at once and nothing is held. The limits, from
lane L's trials against the stand-in agency and the plan's reader:

- **After a double sale is put right, the bill offers its money back, also where nobody overpaid.** Staff reopen this
  box's bill, take every dish off and print. The agency then holds 30.00, which is right. The bill and the overpaid
  list then offer the 30.00 this box took. That is right when the guest paid on both boxes, and wrong when one payment
  covered both receipts. The old box's receipt does not say which: 10.00 of cash it took before printing did not come
  back with it. A rule that hid the offer also hid that 10.00, so it was taken out in review.
- **The double-sale alert is silent when one of the two receipts was already cancelled or down to 0.00** at the check.
  If the check runs between the return of the old box's receipt and of its correction to 0.00, the alert comes first and
  stays until somebody marks it handled (run). Where one receipt is left, "The boxes recorded different payments after a
  switch." comes once for each bill whose payments differ, without naming it. If it came before this box issued its
  receipt, the double-sale alert ends it.
- **A double correction cannot be put right** with today's buttons.
- **A double sale can be put right only from this box's receipt.** The old box's came back without its dishes. Two
  cases are not finished: when this box split the bill, each of its receipts must be cancelled, and the alert names
  one; when a 10.00 dish was taken off here only, 30.00 is the lowest the agency reaches, where 20.00 is right.
- **A correction alert appears where nothing is wrong** when each box gave its own money back or took off a different
  dish, when a third box did nothing while the first two corrected in turn, and when this box only changed the
  customer while the old one gave money back. The sentence is still true.
  Since A2611 it also appears when this box changes the amount or VAT split after the old box's correction.
  Usually the old box had made the receipt a full invoice, and this box corrects that invoice.
  In the amount-only trial, 23 of the 1,134 closed bills with the right total newly showed it.
  Those 23 exclude another case. The old box gives back
  5.00 and makes a full invoice. After its records come back, this box gives back a separate 3.00 as goodwill.
  The bill is right and the warning appears.
- **A handled warning can hide a later double refund.** In that example, if somebody marks the warning handled
  and the old box also refunds the same 3.00, the records coming back a second time raise no new warning.
  Before A2611 that second return raised the warning. With three boxes a second doubled refund can also be silent.
- **There is one alert for each receipt, not each bill.** A bill with a deposit can raise two.
- **Silent:** two earlier boxes sold the bill and this box did not (60.00 where 30.00 is right); one box cancels a
  receipt and the other corrects it; only part of a bill was
  split off and sold there, and the whole bill here; an advance was taken on both and the bill is still open; the old
  box gave 12.00 back and filed no correction; both swapped a dish for one of the same price at the same VAT rate, where
  the agency's total is right.
- **The order shows this box's receipt, not the old box's.** The alert names both, and Copied bills lists the old one.

**A reopened bill the old box had already corrected usually closes filing nothing while nobody here changed its dishes
or discounts: since the switch when it was open then, since this reopening when it was closed (A2463, the
watcher's choice, 26 December 2026). Changed here, the ordinary close files that change. Where that is refused, it files
what the bill's own dishes come to, less what every box has filed for it, by VAT rate, and nothing when that is nothing
(A2652; the owner, 30 December 2026: "Yes, the same bill put right (Recommended)"). It does the same where the ordinary
close would count again what is filed already (lane L, 31 December 2026, not an owner decision). Its paper then says
"Amount of the correction", not the dish.** It counts again after such a close, when the old box took a booking
payment or a payment on account back off the bill, or when a dish was only swapped for the same one at the same price
and VAT rate. A dish
that never got a receipt row, such as a beer a set menu covers, counts as added when it was sent or moved since the
switch, or has no sent time. What is still wrong:

- Dishes sent, cancelled and moved are told by this box's clock. If it is set back past the switch while the bill
  is reopened, a 14.00 set menu taken off and ordered again closes a 24.00 bill with the agency at 10.00 and no
  alert about the bill (run; the alerts were not). Set back only past the reopening, a dish moved to another
  bill and back is missed too (not run). If the old box's clock ran ahead, a beer the set menu covers, sent there before its last copy, can
  count as a change on an unchanged bill, as can a grouped Counter order from before receipts named their dishes.
- A set menu taken off and ordered again here before the old box's records are back closes the bill with
  nothing filed. If the old box had taken that menu off, for 14.00, the agency then holds 14.00 too little with
  no alert.
- Besides those of a deposit or booking payment in [replication-cloud.md](replication-cloud.md), two refusals stay, the same on a box that never switched, each met on one of 932 made-up bills: a close with
  `sale.correction_reopening_invalid`, and a discount that no longer holds, `adjustment.no_longer_applies` (run).
- Money given back from a payment on account of a printed, unpaid bill of this kind is filed the same way, but only where
  it would otherwise be refused (the watcher, 31 December 2026, not an owner decision). 5.00 of 15.00 on a 30.00 bill
  leaves 30.00 filed, and Pay asks 20.00 (run). What is still wrong with it (all run):
  - On a 35.00 bill, a 10.00 wine the old box took off and nobody here did is filed and charged again by the refund, as
    **Reopen bill** and **Print** do: Pay asks 25.00 where 15.00 is right. The refund window does not say so; an alert comes
    afterwards. Taking the wine off here, or discounting it in full once it is served, and pressing **Print** gives
    the right amounts, before the refund or after it.
  - Once the bill is paid and closed, the refund is refused, from the payment and from the bill's own receipt. A box that
    never switched gives it back from the bill's receipt.
- Both boxes took a 20.00 salad off, and a 14.00 set menu was sold here: Pay says 20.00 over where 6.00 is right, until
  the bill is reopened (run).
- **Print** can ask how to send a corrected receipt and then file nothing, when both boxes took the same
  wine off or sold it again at another VAT rate (run). The receipts print again.
- **Print** on an unchanged bill whose last paper still waits is refused once, then prints the receipts again.
- The old box asked for a card refund of a deposit just before the switch, the card company did not answer, staff here
  counted it as failed, and it did go through (all run):
  - All of a 10.00 deposit, a 20.00 salad then sold here. Found here once the old box's records are back, Pay asks the right
    20.00, and the closed bill says 0.00 is owed. If staff reopen it, Pay and Find a bill say 10.00 is owed, which nobody
    owes: pressing **Print** or **Close** without taking money closes it with the right 20.00 filed. Taking the 10.00 also
    leaves 20.00 filed but charges the guest too much, and a 10.00 discount closes it with only 10.00 filed, which is wrong.
  - The same refund found here before the records are back: Pay asks 30.00. 20.00 is filed.
  - The same bill paid and closed here before the records are back: once the refund is found it asks the right 10.00, but
    only 10.00 is filed until staff reopen it and press **Print**, which files the other 10.00.
    Reopened before that 10.00 is paid, Pay asks 20.00 where 10.00 is right. Pressing **Print** first files the other
    10.00 and Pay then asks the right 10.00; taking 10.00 first and then pressing **Print** ends the same.
  - In the eight bills run for A2766 the closed bill's figure was right, and seven asked too much once reopened. Example:
    the closed bill says 5.00 is owed and, reopened, Pay asks 15.00. Staff take 5.00 and press **Close**, or **Print** where **Close** is refused, and the right 20.00 is
    filed. If they took 15.00, no screen says so, and refunding 10.00 puts it right (run; the watcher
    accepted it on 1 January 2027).
  - Once that 20.00 bill is closed, 4.00 for a snack taken off afterwards should show as 4.00 over. It shows 0.00, and
    giving it back as paid too much is refused (`bill.overpaid_changed`); an ordinary refund of 4.00 works.
  - If staff here also gave that 10.00 back in cash, the bill files the deposit's return twice. Giving the whole 20.00
    salad back afterwards leaves minus 10.00 filed, and the guest with 40.00 back of 30.00 paid (on main too). Alerts
    name the double refund and the double correction.
  - A paid bill reopened with its wine off, nothing owed. Found here before the records are back, Pay asks 0.00, and
    **Print** or **Close** closes the bill with 20.00 filed. Found once they are back, Pay asks 10.00 that nobody owes:
    **Print** closes it with 20.00 filed, taking no money.
  - Only 3.00 of a 5.00 deposit, a 20.00 salad then sold here, found here once the old box's records are back: Pay asks
    21.00 where 18.00 is right. A 3.00 discount makes Pay ask 18.00, but 17.00 is then filed for that salad.
- A 3.00 beer the old box had filed on a 30.00 bill, taken off here once its records are back, closes at the right
  30.00 (A2652).
- What this box's bill says is filed, so a change the old box made and staff here do not enter is lost: a 10.00 wine
  taken off there and left on here, with a 4.00 snack sold here, files 34.00 where 24.00 is right, and 5.00 the old box
  gave away is charged again with that snack, 34.00 where 29.00 is right (A2652, run). An alert comes for both.
- 10.00 given back here as goodwill for a wine then taken off here leaves 10.00 filed for a 20.00 salad (run).
- Both boxes giving back the same 5.00 of a paid 30.00 bill leaves 20.00 filed where 25.00 is right, with an alert (run).
  When that 5.00 is for a 5.00 plate taken off a paid 35.00 bill, 25.00 is filed where 30.00 is right, and **Reopen bill**
  and **Close** do not put it right (run).
- Money the old box took after its last copy is not on the main box: the closed bill says it is owed. Staff can
  finish the table all the same, and nothing is recorded as left unpaid (A2759).
- Until it is closed, the bill shows what its own dishes come to. After 5.00 the old box gave back it asks for
  5.00. After a steak the old box sold for 13.00 it offers 12.00 back, which is lost if staff give it.
- Its paper lists the first receipt's dishes above the corrected total. A2443 leaves corrections out.
- A dish taken off before a restore or a planned handover was refused before A2652, and not run again since.
- A bill closed at the switch, which the old box corrected and then made a full invoice or moved to another
  customer, closes with nothing filed while nobody has changed it here since reopening it (A2635). Paid 30.00,
  with a 6.00 side sold there: Pay asks 6.00 and the agency keeps 36.00. If this box had sold a 4.00 snack before
  that invoice came back, 34.00 stays 34.00. The same holds, with a full invoice or without, when the old box
  took a 10.00 wine off and gave back a 10.00 payment on account: Pay asks nothing and 20.00 stays 20.00 (A2638).
  If this box had swapped a 10.00 wine at 21% for 10.00 of food at 10% before that invoice came back, the swap is
  not filed again.
- Changed here after that, such a bill closes and can file a wrong amount (the owner, 30 December 2026: nobody may be
  left stuck, and a small wrong amount after an emergency switch is accepted). With the 6.00 side sold on the old box,
  a 4.00 snack sold here leaves 34.00 filed where 40.00 is right; with the side entered here too, 40.00 is filed (run).
  Alerts then says the sale on the receipt was corrected on more than one box. A snack rung up since the reopening and
  taken off again is no change.
- When money was given back here after the first close, 3.00 of the 36.00 above, the bill reopened unchanged closes at
  33.00. With a 4.00 snack sold here it closes at 31.00, and with the side entered here too at the right 37.00 (run).
- What this box filed on the receipt before the old box's full invoice came back counts once: 5.00 given back here and
  a 4.00 snack leave 29.00; a snack before and one after leave 38.00; after the swap above, a snack leaves 34.00 at 10%.
- If only the first snack is sold here and it is then taken off again, 34.00 stays filed where 30.00 is right, with
  no alert (run).
- If both boxes gave back the same 5.00, the old one before its full invoice, a 4.00 snack leaves 29.00 where 24.00 is
  right: the bill asks for that 5.00 again (run).
- If both boxes took the 10.00 wine off and this box then made the full invoice, a 4.00 snack leaves 14.00 where 24.00
  is right (run).
- A booking payment. This box takes a 10.00 one off a 15.00 meal and prints 5.00, or the day close files it. When the
  old box's records say that box gave the 10.00 back, or kept it or part of it as a charge or a tip, this box corrects the
  receipt to 15.00 by itself and Pay asks 15.00; 10.00 when only 5.00 went back (A2652; the watcher, 30 December 2026,
  not an owner decision). It names nobody and no alert comes. If the guest had paid the 5.00 before the records came, 5.00 stays filed until staff reopen the bill, when Pay
  asks 10.00. Money the old box kept as a charge stays taken: the guest pays 15.00 for the meal as well.
  It waits until all the old box's records are here, at the day close too. If they stop half way and the rest comes
  after that night, 15.00 is filed. If the rest never comes, 5.00 stays filed and Pay says 5.00 over until staff reopen
  the bill and close it: 15.00 is then filed and Pay asks 15.00. If the rest comes after staff did that, or is turned
  away because the bill is still reopened and comes again once it is closed, 25.00 is filed where 15.00 is right, and
  Alerts says two boxes corrected the sale (run).
  If the correction is refused at the day close, Alerts names the bill and the day close tries again; until then the bill
  can be recorded as left unpaid for 5.00, and that record keeps saying 5.00 (run).
- A bill staff answered **Not paid** closes by itself, as paid on the old box, when that box's records show it was sold
  there, unless this box has filed a receipt or invoice for it, its dishes changed here, or it holds a payment or an
  unsent dish here (run; A2652; the watcher, 30 December 2026).
- A bill paid with that 10.00 and 5.00 in cash, still reopened at the switch, whose 10.00 the old box then gave back
  with two of its three dishes: Pay and Bills ask 10.00, and 15.00 is filed for the 15.00 here. Reopened only after the
  switch and not changed here, it follows the old box: nothing is owed and 5.00 stays filed (run). If the old box gave
  the 10.00 back but never closed the bill, nothing is asked here and 15.00 stays filed (run).
- After the old box took the 10.00 wine off and gave a 10.00 payment on account back, with no full invoice, a 4.00
  snack sold here makes Pay ask 14.00, which counts the 10.00 again. The bill closes with 34.00 filed where 24.00 is
  right, and an alert; on a takeaway bill that is 24.00 at 10% and 10.00 at 21%. With the wine taken off here too, or
  discounted in full once served, Pay asks 4.00 and 24.00 is filed; without the snack, nothing more is filed and 20.00 stays (run).
- A printed, unpaid 30.00 bill the old box made a full invoice, with a 4.00 snack filed here before that came back:
  when every dish is then moved to another bill, it closes and the agency keeps 4.00 for it where nothing is right,
  with no alert (run, on `main` too).
- When both boxes took the 10.00 wine off and gave the same 10.00 deposit or payment on account back, the bill
  closes with nothing more filed, and the agency keeps 10.00 where 20.00 is right. Alerts says so.
- A payment on account given back is two corrections. If the old box's records stop coming between the two and staff
  reopen and pay here meanwhile, 10.00 is filed again: 30.00 where 20.00 is right, with no alert (run, on `main` too;
  sending both together would probably cure it, not tried).
- After two switches, a bill open at the first, whose wine the middle box took off and whose 10.00 it gave back:
  Pay here asks 10.00 the guest does not owe and takes it. 20.00 stays filed, which is right (run, on `main` too, but
  not run again since a deposit the old box gave back stopped counting as paid).
- When both boxes took the same 12.00 salad off a 37.00 bill, 12.00 is filed twice (A2469). The bill then
  closes at 13.00 with 25.00 of food on it. Alerts says more than one box corrected the sale on the receipt.
- Money given back on such a bill is counted once only when both boxes took the same line off whole, or when the
  bill was open at a switch and nobody has changed it here since, except to close it, and it held no discount
  (A2547). It is still offered twice when each box took the wine off a set menu by itself (4.00 of 24.00), when both
  already held the same 5.00 discount, when each gave the same 5.00 discount by itself (which may be right), or when
  the old box also added another of the dish both took off. When both took a plate off a 35.00 bill and added a 4.00
  snack before the switch, the old box then took the wine off, and here the snack came off and 5.00 went back, 10.00
  is due and 6.00 is offered; without the plate main offers 6.00 as well. With the wine off before the switch and the
  snack on hold then, sent here after it and cancelled by the old box, 4.00 is due after 6.00 went back and 0.00 is
  offered. With the wine off and a second plate added before the switch, the old box then cancelling one plate and this
  box the other, 5.00 is due and 0.00 is offered. Find a bill still uses the old sum: it can list a bill with nothing left to give back, or 10.00 where 5.00
  is left.
- A booking's 10.00 payment that the old box's records show on another bill counts for nothing here once the bill is
  reopened (A2689). When 5.00 of that payment was given back or kept as a tip before the records came, a bill cut to
  5.00 rightly asks for 10.00; once that is paid it says 5.00 is overpaid and offers it back.
- The closed bill's figures then do not add up on screen: 35.00 paid less 5.00 back shows a total of 25.00 and nothing
  overpaid, and once reopened a total of 30.00. With a 22.00 deposit on 25.00 the total reads 17.00.
- A 25.00 bill, 22.00 of it a deposit, paid at the switch and corrected only by the old box, says 5.00 can be kept
  as a tip. Pressing it is refused: only the deposit's 2.00 can be kept. Refund offers all 5.00.
- Once closed, it takes no goodwill refund, full invoice or customer change on the main box.
- On a third box, a bill still reopened when it took over, which only the first box had corrected, closes at 25.00
  where 20.00 is right (run).
- A bill staff had answered for as a copy before the switch was refused here before A2652, and not run again
  since, if it was changed between an earlier emergency switch and this one, or if a restore had marked it and it was closed before the switch.
- Of a full invoice corrected twice there, Print gives the latest correction. The earlier papers the guest
  never got are listed as not delivered.

**The box issues a refused correction again by itself (owner, 2026-12-22, "By itself
(Recommended)").** Once for each correction AEAT refused for a future date
(`apps/server/src/refused-correction-job.ts`). A person presses Send when AEAT refuses the new one
too, when the refused one is not on the box's current installation (a restore, a takeover or a change
of producer since it was issued), or when no name is stored on it.

**Finish table issues a paid bill's receipt before it asks about dishes not served (watcher, 2026-12-25,
A2369).** The box refuses to finish while a bill with dishes is open, and lists dishes not served only on
closed bills (`readFinishState`, `apps/server/src/finish-party-service.ts`). So a dish refunded in that
window gets a receipt and then a corrected one, as on any closed bill. Asking first was considered and
not built: it is rare, and the corrected receipt is right.

**A wrong VAT rate goes on a report for the accountant (owner, D6 and D12, 2026-11-16, after the
adviser's answers 1.12 and 1.13, [Parts B6 and B13](../compliance/2026-11-15-adviser-answers.md);
owner, 2026-11-18).** Moved here from the A1659 backlog entry, deleted once the
[design](../superpowers/specs/2026-11-30-wrong-vat-rate-report-design.md) was built. The owner's answers
to question 5 of the [19 November sheet](../compliance/2026-11-19-adviser-meeting.md): a rate set
too low, "it should be per invoice line. but we should just produce a corrections report which goes
to the accountant"; a rate set too high, "Again, we just produce a correction report which goes to
the accountant", who decides what to file. The adviser is still to confirm the details. Customers'
tickets stay as they are and nothing goes to AEAT: the law bars charging customers the difference
(LIVA 89.Tres.1.º). The VAT owed is worked out per invoice line, treating the price charged as
including the right rate, and the product's rate is corrected for sales from the day the correction
is recorded.

**No company seal: A853 withdrawn (owner, 2026-11-28).** "I'm abandoning seal certs, they are too
expensive." A853 would have let the box make a seal's private key and the request for FNMT
([design](../superpowers/specs/2026-11-27-a853-seal-key-on-the-box-design.md),
[plan](../superpowers/plans/2026-11-28-a853-seal-key-on-the-box.md)); none of it was built. Every box
files with its customer's representative certificate; a cloud box would later file with Waitron's
own certificate instead ([later.md](later.md#waitron-files-with-its-own-certificate-for-cloud-failover-customers)).

**When a table's ticket is issued (owner, 2026-11-17 and 2026-11-19).** Moved here from the deleted MEAL-END-TICKET and ADVISER-CLOSE-OF-DAY-TICKET plans. Print the bill issues the ticket, paid or not. Dishes not yet served do not hold it back: "Warn, let staff print". "once a bill is printed (its invoice issued), neither invoice switch may happen". A bill still open when the business day ends is issued then: D1 "Calendar day it ended (Recommended)" for its date, D2 "New: close of business day (Recommended)" for what the record names as having issued it, and D3–D6 "Accept all four (Recommended)": nothing prints at the close, a bill with dishes the kitchen is not making is left open, table bills only, and bills a restored box found open are left for staff to review, never issued automatically (since A1620, 2026-11-28, so are the bills an emergency switch's copy held; since A1660 piece 2a, 2026-11-30, a bill answered `normal` loses its mark, and the close of day then treats it like any other bill, and since A2474, 2027-01-01, one whose receipt was issued before the switch or restore closes too, answered or not: see below). (2026-11-19, while building: D3 went back to the owner, because a bill then recorded as a walkout gets no printed ticket. 2026-12-12, A2011: the close still prints nothing and now lists its bill as not delivered; an unpaid departure prints a receipt it issues, or a paid bill's receipt not yet queued, emailed or printed as a copy, on the device that recorded it, or lists it. 2026-12-22, A2011: both now print a receipt on the department's receipt printer, a departure only when its own device cannot, and list it when there is none; a full invoice set for A4 or email goes that way, and day end lists one it cannot queue; the owner, relayed by the watcher: "a per department main printer which inherits from the venue main printer".) The adviser's confirmation is still awaited ([the 19 November sheet](../compliance/2026-11-19-adviser-meeting.md)). (2026-12-24, A2369: wider than "table bills only" above; cleared by the watcher, for the owner to confirm at landing. The day close already issued an overpaid Counter order (A2209). It now also issues one its payments cover exactly, one at 0.00 that an advance covers and, since 2026-12-26, any other at 0.00 that was sent, a free one or one whose money was all given back included (owner, 2026-12-25, for a free one: "Yes, same as a table"). One that still owes is left open, and so is a free one never sent.) (2026-12-24, A2369: a bill paid exactly, table or Counter, now gets its receipt at the day close although a dish was never sent to the kitchen, and that dish is listed under Alerts; the owner, asked whether the receipt should go out when a guest has paid the whole bill but one dish was never made: "Issue it, add an alert (Recommended)". A bill its advances cover whole counts as paid too, though its own invoice comes to 0.00. For all these bills this replaces D3–D6's "left open". One that owes, is overpaid, or comes to 0.00 with no advance taken off it, is still left open with such a dish.) (2026-12-26, A2397: the two A2369 notes above no longer describe the day close, which leaves none of these bills open; see the next entry.)

**The day close closes every bill (owner, 2026-12-24 and 2026-12-25; A2397, fiscal, for the owner to confirm at landing).**
The [plan](../superpowers/plans/2026-12-25-a2397-day-end-closes-every-bill.md) has a table of the cases as first planned; its note of
26 December says which rows the served-dishes rule replaced.

- With nothing printed and no money held, only the dishes marked served are charged, and those cancelled with their
  charge kept: every other dish comes off, sent or held. With none to charge the bill is cancelled and files nothing
  (the owner, 26 December, 22:24 and 22:27). Money paid and then all given back counts as none held (the watcher,
  26 December, 23:08).
- On a bill printed, reopened or holding money (an advance counts), a dish never sent to the kitchen comes off, on a bill paid in full too: the owner, 25 December, 14:48, "Take it off".
  Also so when a till took the full amount and issued the receipt: the receipt is corrected and what was paid over is listed
  the same morning. The dish stays on when staff corrected that receipt to give money back, unless it was all for
  other dishes, or while such a correction is unfinished. On a paid bill that is closed when the day ends, it also stays on when the receipt is from before a restore, a
  takeover by the spare or a change of producer: after an emergency switch or a restore the old box may have filed the
  same correction, and the same check catches the others. Such a bill counts in the night's alert and is under
  **Closed by the box**, but nothing there says that the dish stayed on. With all the money given back by correcting the
  receipt it stays on and nothing is flagged.
  This replaces "Issue it, add an alert" of 24 December. A dish waiting at the pass was sent, and stays.
- The bill then gets its receipt. A printed one is corrected. What is still owed is recorded as left unpaid, naming nobody.
  A paid bill that a refund left owing is not, when the night frees its table (A2759).
  What was paid over is on the Overpaid bills list. A bill with no dish left ends and files
  nothing, unless it already had its receipt, which is corrected to zero.
- On a bill closed as a deferred payment, what comes off lowers the deferred part first. Only money received over the
  rest is overpaid. When the bill also took other payments, the corrected receipt prints, as **Remaining**,
  only what is still owed, and nothing once that is 0.00.
- A correction the day close files does not go to the A4 printer its full invoice was printed on. For a bill a guest
  paid by phone it is emailed only when the department has a receipt contact address. Otherwise it prints on the
  department's receipt printer, or is listed as not delivered when there is none.
- Staff can cancel a bill left unpaid this way, with its receipt: **Cancel bill** in **Bills**, at a table or on the
  Counter, while it holds no money and no dish is marked served. It counts on the day it is made. It is not offered when
  the receipt is from before a restore, a takeover by the spare or a change of producer, as the old box may have
  cancelled or credited it already.
- A bill left unpaid, then reopened and closed still owing, is off the unpaid list until the next night leaves it again
  (A2529). In **Bills** it has a row of its own that says "Left without paying", also with a part payment, once its
  table has finished or when it has no table; while its table is open, the table's own state shows. If none of its
  dishes was marked served, it is not listed while a card payment on it has no answer; the payment is in **Payments**
  (run). A Counter order is also back on the Counter's waiting list until that night
  (`apps/server/src/reopen-left-unpaid.readers.test.ts`, "keeps a reopened Counter order waiting at the Counter").
  A **paid** bill that a refund left owing is never left unpaid by the night that frees its table
  (A2759). Reopened and closed unchanged on a freed table, it is under **Paid** in **Bills**, not among the unpaid, and
  **Reopen bill** still takes the money (run).
- A Counter order holding money closes the same way; an unpaid one is cancelled, unless a dish was cancelled
  with its charge kept, which is charged. This replaces A2369's rule that one still owing stays open. One sent and then moved to a table keeps all its dishes, which the database does not let go:
  with none served it is cancelled whole, and with any served it is charged for all of them.
- A bill staff cancelled while it held the guest's money closes, and the money is listed. Its card tip is listed
  with it and goes back in the same refund, so the day it was paid no longer counts it as a tip. An extra staff kept as a
  tip stays out. The box does this after the day has ended and before it saves that day's report, so the tips of a
  day that has just ended can still go down, as its sales can (A2458). Once the report of the
  day the tip was paid is saved, the tip stays a tip.
- The table is freed once all its bills are done with.
- One alert a night says how many bills the box closed, and **See the bills** opens them in Orders (the link and Orders:
  the owner, 27 December, 00:52). A bill's details list the dishes taken off, on a cancelled bill too, and the filter
  **Closed by the box** finds the bills on any date (the watcher, 27 December, 00:52).
  No alert names the dishes charged but not marked served. This replaces an alert for each bill, of 25 December.
- A night has no alert when every bill closed that night is the one named by an unhandled alert of an earlier night.
  The filter still finds its bills.
- A bill from an earlier day takes no more dishes: the table's Send, a held dish, the Counter's send and the guest's phone
  answer `bill.reopened_away`. An online order counts on the day it is wanted. While the box's time is not confirmed the
  dish is still sent, so that orders reach the kitchen.
- Still left open: an online order wanted today or later, a bill with no receipt waiting for **Has this table paid?**, and one with a
  payment, a refund or an advance's correction under way. The last is looked at again each minute, and holds
  back the daily report for up to an hour (A2418, below).
- A paid bill reopened after the day began, given a sent dish, and closed first because an older reopened bill holds one
  of its dishes, stays settled and owing with no left-unpaid record when its table was already finished. The night's
  alert counts it.
- A bill from an earlier day answered **Not paid** can be cancelled by the box before staff take the payment, within a
  minute when another bill waits on money, if it was not printed, holds no money and none of its dishes was marked served.
- A table that cannot be freed once its bills are closed, because of an error or a refund under way on a paid bill, is
  tried again each minute and stays taken, but no alert names it: the alert for a bill that cannot close reads bills only.
  **Next action:** an alert that names the table; its sentence is new, so it is drawn first.
- Also left open: a bill that had no receipt when this box took over, once the old box's records bring one back. If they
  come back only after the close, the meal has two receipts: €30.00 from the old box and €20.00 or €30.00 from this one.

**A bill the day close cannot close holds back the daily report for one hour (A2418; the watcher, 25 December, 23:32).**
That is a bill with a payment, a refund or an advance's correction under way, or one whose close is refused or fails.

- An hour after the day ends the report goes. That night's sales total leaves a stuck bill out, except for a receipt
  already issued for one guest's payment on it. The email names orders from that day that the box could not close
  and that still lack a receipt when it prepares the email. You see the list when you use your own mail server
  or when both your box and Waitron Cloud support it.
  The box does not send the report again when the bill closes.
- A stuck reopened bill already has a receipt, so the sales total of a night it was issued and reopened on counts it
  at its last receipt's amount. The email does not name it; only Alerts does.
- An alert names the bill. One whose close is refused or fails is named from the first look after that hour. One with money
  under way is named once every look for an hour has found the same payment, refund or correction under way: about a
  minute after the report, or an hour after the box starts again. The wait is there because a box that starts the next day
  can find a guest in the middle of an ordinary card payment.
- Bills left open on purpose do not hold back the report, and none is named (A2397). They are an online
  order wanted today or later, a bill with no receipt waiting for **Has this table paid?**, and one whose receipt came
  back with the old box's records (above).
- A bill that waits for one of these because a dish on it came from there is named under Alerts and holds back the
  report like a refused one, whether it has no receipt yet or is itself reopened; one that waits for money under way
  on a reopened one is named like a bill with money under way. The email names it only if it has no receipt.

_2026-12-25 (A1950 PR 2b-ii; fiscal, for the owner to confirm at landing): the day close also closes a
bill left reopened since before the business day began, at a table or the Counter. It discards the unsent
basket, files what changed as one correction, naming nobody as the closer, and emails or prints the
corrected receipt, or lists it as not delivered. An unchanged bill closes and files nothing. It leaves
open one with a card payment or refund under way, which it looks at again each minute. A held dish comes off
(A2397, above). While a payment on the bill is under way, or its close is refused, it holds back the report for up to
an hour, and Alerts then names the bill._

**The day close also closes the old box's bills that have a receipt (A2474; the owner, 26 December 2026: "no exception
for reopened bills from the old box, close them and flag them in a report").** That holds after an emergency switch (run), and after
a planned one, a restore or a change of producer (read: the tests only retire the invoice series or set the restore's mark), whether or not somebody answered **Has this table paid?**. The day
close files through the same close as **Print**, and all stand under **Closed by the box**. A bill that still owes is left unpaid; one
nobody answered for also keeps the question and its table. A bill with no receipt that nobody answered for stays open: the old box may have sold it, and
a second receipt would file the meal twice. What to know (run):

- **A held dish on the receipt stays while nobody has answered**, as the old box may have served it and been paid for it
  (the watcher, 27 December; for the owner to confirm at landing). Added after the receipt, it comes off. After **Not
  paid** it comes off. A paid bill that is closed when the day ends keeps it either way, also when staff
  reopened it and closed it again (A2397).
- **The same 10.00 dish taken off a 30.00 bill on both boxes, the old box's records back after the night:** the agency holds 10.00
  where 20.00 is right, and `bill.corrected_twice` names the receipt. **Reopen bill**, then **Print**, makes it 20.00,
  also on a bill never paid. Back before the night, nothing is filed twice. After a restore the lost box's
  records never come back, so nothing warns (not run).
- **The dish was paid with a card deposit that went back by card, and this box found that refund before the night:** a
  30.00 bill, its 10.00 wine taken off and the 10.00 deposit refunded on the old box, whose records come back after the
  night. 10.00 is filed where 20.00 is right, and `bill.corrected_twice` names the receipt. **Reopen bill**, then **Print**,
  is refused here, because Pay asks for 10.00 the guest does not owe. What puts it right: **Reopen bill**, take 10.00
  in cash, which closes the bill at 20.00, then refund that 10.00. The closed bill then shows 10.00 owed that nobody owes. The same
  steps work when the old box gave the deposit back in cash as well as by card (both run on the box, not on a till).
  Records back before the night: 20.00 stays filed and staff have nothing to do.
- **The same story when the dish was added or taken off before the switch** is not put right that way. A 6.00 side added to a
  paid 35.00 bill, which both boxes then close: 47.00 is filed where 41.00 is right, Pay asks 12.00 where 6.00 is, and
  **Reopen bill**, then **Print**, files nothing. Alerts names the receipt. What does put it right: **Reopen bill**, discount
  the side in full, **Print**; then **Reopen bill** again, remove that discount and take the 6.00.
  For a 10.00 dish taken off a paid 30.00 bill, 10.00 is filed where 20.00 is right: **Reopen bill**, take 1.00 off any dish,
  **Print**; then **Reopen bill** again, remove that discount and **Print**. Removing the discount before the first **Print**
  files nothing (run). If the old box also took another dish off after its last copy, take that dish off here too and press
  **Print** (run). Before A2474 the night left such a bill open, at the right 41.00 or 20.00.
- **A held dish moved to another printed bill before the switch** counts as on a receipt: a 10.00 dish moved from a 30.00 bill
  to a 10.00 one stays there while nobody has answered, and 40.00 is filed for the two. Staff answer **Not paid**, take it
  off and print.
- **A bill reopened here while the old box's records say it was paid there still asks for its money, with no alert:** 30.00
  owed on a 30.00 bill, and the agency holds the right 30.00. The night then leaves it unpaid. It ends as paid on the old box only if
  those records arrive again. Not reopened, it ends by itself when they arrive, asking for nothing.
- **A paid bill that keeps a held dish can show two closing lines in its history for one night**, one for the bill and one for its table.
  The list and the alert count it once.

- _**One refund corrected on both boxes, on `main` too (A2469).** Finish table leaves a 25.00 bill open for a 20.00
  card refund, still unanswered at the spare's last copy. The old box then completes it, corrects the bill and
  dies; the spare completes it too, and corrects the bill again once staff answer "Has this table paid?". When the old box's
  records come back late the agency holds −15.00 where 5.00 is right. The alert
  `bill.corrected_twice` names the receipt._
- _**One dish taken off on both boxes, on `main` too: the correction is filed twice, and Alerts says so (A2469).** Staff can
  meet it with **Reopen bill** on a printed or paid bill at its table, on a paid bill's receipt in **Bills** once the table has
  finished, on a bill left unpaid in **Bills**, or when a card declined, or cancelled, in **Pay for items**
  leaves a printed bill reopened (only the **Pay for items** way was run, on `main`, 26 December 2026).
  Both boxes then take the same 10.00 dish off that 30.00 bill, and the old
  box's records come back late. Taking 20.00 in cash, or refunding 10.00, on this box leaves the agency with 10.00
  instead of 20.00._
- _**One unpaid bill reopened on both boxes, without A2397's Cancel bill too (A2483; run, 28 December 2026).** Staff
  record a printed 30.00 bill as unpaid. After an emergency switch **Reopen bill** credits its receipt on this box,
  though the old box had already credited it after the last copy: 30.00, −30.00, −30.00 once its records are back.
  The same happens when **Split equally** or **An amount** in Pay reopens a printed 30.00 bill on both
  boxes: 30.00 paid, 0.00 at the agency, and `bill.corrected_twice` names it (`old-box-twice.test.ts`).
  Since A2529 (1 January 2027) the till's **Reopen bill** itself credits nothing, so only the ways in Pay do this._
- _**A booking's payment refunded on both boxes around an emergency switch (A2546).** A closed bill of 7.00 is
  3.00 over in a booking's payment. The old box gives the 3.00 back, and the new box, which has not seen that
  refund, gives it back again: 4.00 is held and filed for a 7.00 meal, and the venue has lost 3.00. When the new
  box's last copy holds the old box's refund, it can give back what is left of that payment (A2547,
  `advance-extra-closed-bill.test.ts`), with the exceptions in [replication-cloud.md](replication-cloud.md). An
  extra it cannot give back stays on the Overpaid bills list until you keep it as a tip._
- _**Which day the correction counts on.** Sales & takings counts it on the day staff reopened the bill. When the
  box itself reopens a printed or paid bill at the day close, to take off a dish never sent, or corrects a receipt because the old box gave a booking payment back or kept it
  (A2652), it counts on the day of the bill's receipt (A2397; the watcher, 27 December), so both are on one day. Once the report of that day
  is written, it counts on the day the box closes the bill (A2458, below). In every case the
  VAT return and the accountant's files count it on the day it was filed, usually the next morning. After
  the last night of a month or quarter it is therefore on the new period's list of corrections to earlier
  periods. A correction to an advance's own receipt counts on the day it was filed everywhere._
- _**A bill that comes to less than its advances closes at the day close**, reopened or not: its receipt
  and corrections come to 0.00, the advances taking off no more than the meal
  ([A2397](../superpowers/plans/2026-12-25-a2397-day-end-closes-every-bill.md)). The advance's own receipt
  stays as it is until you refund the extra or keep it as a tip. Both correct the advance's receipt
  (A2546 and A2576). You can refund part and keep the rest as a tip (owner, 26 December 2026, 13:18
  and 13:19). The accountant has yet to confirm the correction for a tip. An advance cut to nothing can be taken
  off again: whole at any close, and in part only by the day close, where the bill then comes to exactly
  0.00. Not every bill of a few cents closes: four Sides discounted to 0.16 in all, with an advance of 0.08,
  reopened and cut by 0.12, stay open every night (`sale.correction_breakdown_invalid`)._
- _**A bill with two deposits and every dish taken off may not close by hand** (`bill.overpaid`). It happens
  when staff record a card refund of the first deposit as not refunded, give that money back in cash, and
  the card refund then arrives. The next day close ends the bill, but files 3.00 for a meal of 0.00. The
  way out (run by lane L, 1 January 2027, no test): on the closed bill, without **Reopen bill**, press **Refund** for the
  3.00 shown as overpaid. Reopening first blocks it. It hands out another 3.00, and the bill then shows 8.00 owed,
  which the box lets staff take; 0.00 is then filed (A2726, a
  limit; the watcher, 31 December 2026; `apps/server/src/late-refund-mixed.test.ts`)._
- _**Too much stays filed on a closed bill nobody reopens**, when the day close closed it while it was overpaid and
  a card refund recorded as not refunded then arrives. A 15.00 bill with a 10.00 card deposit, cut to
  5.00, keeps 10.00 filed after its 10.00 refund arrives. Alerts names the refund. **Reopen bill** and then
  **Close** files 5.00 (A2726, a limit; `apps/server/src/late-refund-mixed.test.ts`)._
- _**After a switch of boxes, one very rare bill asks the guest for a late card refund again.** The refund arrives before
  the switch, the old box stays in use, reopens the bill and corrects it, its records come back, and staff then
  reopen the bill once more: a 5.00 refund shows 5.00 owed that nobody owes. The way out (run by lane L, no test): **Close**, then **Print receipt**, before
  the last dish is taken off; the right 5.00 is filed. Until that last
  **Reopen bill** the bill and what is filed are right. After it, **Close** is refused while the false 5.00 shows; if the
  last dish is then taken off, **Close** works but leaves 5.00 filed for a meal of 0.00 (A2726, a limit; run, 1 January 2027)._

**A finished day's figures stay as written (A2458; owner, 26 December: "each report should be immutable once
written").** The daily report uses the day a thing is reported, and the bill's own list shows when it happened. The
VAT return still counts each invoice in the period it belongs to. A card payment of the night before that is confirmed
the next day, a bill reopened the next day and money given back the next day on a separate card terminal do not change
the old day's sales, money or bills closed.

- A day's report is written once the day close has nothing left to close, or an hour after the day ended. The box saves
  that moment (`day_reports`), whether or not the report is emailed; until then the day can still change.
- A bill the box closes, or a dish it takes off a closed bill, counts on the bill's own day until that day's report is
  written, and after that on the day the box does it. A €40.00 bill of 31 December that a card with no answer keeps
  open, closed by the box at noon on 1 January, is a sale of 1 January. Its invoice keeps its own dates.
- If the box was off when a day ended, the first report it writes after it starts closes that day too. The bills it
  closes at that first look count on their own day (#3916); one a card still holds then counts on the day
  the box closes it. The same is so after restoring a backup made before the report was written.
- A card payment confirmed after its day ended counts on the day it is confirmed. If the box then closes the bill and the
  sale counts on the day the bill was opened, the payment counts on the day it was asked for. A payment with its own
  receipt stays on that receipt's day. A drawer's list still shows when the card was confirmed.
- Money taken before its bill has a receipt counts under the bill's own department. Moving the bill to another
  department's table on a later day still moves that money, and a renamed department shows its new name on old days.
- The new day's report does not say that a sale comes from a bill of an earlier day.
- A deposit is invoiced at the VAT rate of the day the guest paid, also when only the next day's check finds the card
  payment, or, where only that is known, of the day the card was put to the reader. Its invoice is still dated the day it
  is found ([Q71](../compliance/asesor-questions.md)), and the bill's own receipt takes the deposit off at that same rate.
- Not cured: when the box's clock is set back after a report was written, a bill the box then closes at a time before
  that moment still counts in that report. On the list of separate-terminal payments, a payment on a bill printed that
  day and paid off later gains its invoice number, or the new order number when the bill is reopened as a copy; no amount
  changes.
- The adjustments report still goes by the day the bill was opened.
- **What an old box hands back counts on the day it comes back** (the watcher, 28 December, 12:54). A sale, payment, tip,
  refund, cancelling or closed bill has its arrival saved in `returned_rows`. The VAT return and the accountant's
  workbook's invoices still go by the invoice's own date (the workbook's Tips sheet follows the daily report): a 30.00
  receipt of 31 December that comes back on 2 January is in the last quarter's VAT return and in January's Sales &
  takings. A tip is shared among the people who worked the day it was left. The arrival day's cash then includes money that went into a
  drawer or the bank on the old day. The page, the download and the box's own email say how much came from the old box
  (words: owner, 28 December, 14:07).
- Not built: Waitron Cloud's daily email has the right totals but not the sentence about the old box. Adding it needs a
  change in Cloud, which refuses facts it does not know.
- Not cured: 10.00 the old box took towards a bill it never finished does not come back, so no report shows it.
- Not cured, where each waiter keeps their own tips: a tip an old box hands back is shared among those who served here the
  day it was left, or shows as **Not shared out** when nobody did, because the returned sale names no bill here (run,
  28 December; by reading, the same before A2458).
- Not cured, on days whose tips are shared: when a day's own tip and a returned one are both given back, a cent for each
  arrival can stay with the wrong person. In the workbook's Tips sheet a returned tip has 0.00 hours beside it, though the
  amount is right (both run, 28 December).
- Not cured: with three boxes, a 30.00 bill of the first that reaches the third through a second one that never held it
  counts 30.00 in sales and money received there, but not in **Bills closed** (run, 28 December).
- Not cured: when this box's clock ran fast, wrote a day's report and is then put back before that day's end, what an old
  box returns before that end counts on the written day (30.00, run, 28 December).
- Best sellers can still change on a finished day when a bill is reopened again on a later day, or when an old box hands
  back its own correction of a bill this box corrected too (one 1.00 croquette fewer, the money the same; run, 28 December)
  ([limit](dashboard.md#decisions-and-deliberate-limits)).
- A bill the day close closed at 0.00 with money left over stays in its own day's count of closed bills when staff give
  that money back later (tried on 28 December: cash, card, only part of it, and a bill reopened the next day and closed
  again). `packages/reporting/src/closed-bills.ts` still goes by the bill's closing time after such a refund, which in
  those cases is on the same day. Not tried: a bill the box closes only after its day's report is written.

**The recovery pack's paper-block check compares no venue id (owner, 2026-11-09).** The box's recovery key is what counts; the venue name printed on the sheet is for the person to check by eye, though the signed block still carries `recipientVenueId`. The owner's words: "There is only one venue so there is no point comparing the ID. We have the name on the sheet that the user can check, but the important bit for us is the recovery key." (2026-11-24: the node recovery pack this named was removed in A1323 PR 2c; the check itself, `verifyPaperBlockSnapshot`, remains and compares no venue id.)

**A corrective or credit that takes a bill to zero prints one line per VAT rate (A1884; owner,
2026-12-05: "i thought we could just do a -total correction. do we actually need to list and
subtract every item?"; D1–D10 cleared as recommended by the watcher, 2026-12-05 18:00, lane L
`questions.md`).** Every corrective by differences that takes a ticket or full invoice to 0.00
(**Cancel**, **Reopen bill**, **Pay for items** on a printed bill, the give-back of everything left)
prints "Restaurant service" («Servicio de restauración»), or "Food and drink to take away" for a
takeaway bill, once per rate, under the heading "Fully corrects invoice"; the credit of a ticket
made a full invoice, and that credit's replacement, print the same line under their own headings.
A full invoice's line reads −1 at the rate's base. An advance's own
document keeps its payment-on-account line; an advance taken off the bill keeps its row; 0.00 rates,
discounts and 0.00 given-back rows drop. Only printing changes: stored lines, reports and filing are
as before. "To zero" is summed when printing, over the corrections this box wrote up to the
document, so a part give-back can still print as one line where a handover return stores two boxes'
corrections of one receipt out of order (D9;
[when that happens](replication-cloud.md#a1342-return-a-stopped-boxs-records-before-reset)). Built on
our reading ahead of the adviser's answer to question 1(b) of the 5 December email; an answer asking
for the dishes reverses it.
_2026-12-31 (A2705): not when an advance still pays for dishes on the invoice. A correction that leaves it at 0.00
then prints its own lines under "Corrects invoice", and Bills, Orders, the print queue and the returned invoices list
call it a correction. Zero alone still decides when a correction counted, other than one that only changed the
customer's details, came back from another box without its lines, so a correction of one dish can then read as a
cancellation; and once the bill's dishes were copied to a new bill (**Reopen bill** when it cancels the receipt, or
**Pay for items** when it copies the bill)._
[Plan](../superpowers/plans/2026-12-05-a1884-one-line-corrective.md).

**Cancelling a bill with no receipt and nothing served needs Void sales (the watcher's decision of
2026-12-16, not the owner's; lane C `questions.md`, 15:47).** Close without paying asks for
**Void sales**, the signed-in person's or an approver's by PIN.

**A bill a person recorded as unpaid is not cancelled (the watcher's decision of 2026-12-16, not the owner's;
same entry).** Close without paying refuses it (`bill.nothing_outstanding`).
**Reopen bill** opens the same bill again and files nothing (A2529).
_2026-12-27 (A2397): one the day close left unpaid can be cancelled, with **Cancel bill** in **Bills**,
while it holds no money and no dish is marked served; see "The day close closes every bill" above._

### A VAT period counts what belongs to it and was recorded by its last day (owner, 2026-11-16 and 2026-11-19)

The VAT return (modelo 303) for a month or quarter counts the sales VAT that belongs to that period
and was recorded by its last day; a correction, void, date replacement or late ticket recorded
later leaves it as it was and is listed on the corrections workbook of the period in which it was
recorded, against the earlier period it belongs to. The owner's words: "a filed report never
changes", "we use a corrections report instead of just adding the transaction to the current
period" (D12, 2026-11-16, [adviser answers](../compliance/2026-11-15-adviser-answers.md)), and a
period counts as filed on "The day it ends (Recommended)" (the corrections report's D1, 2026-11-19,
relayed by the watcher, lane L `questions.md`, "WATCHER 2026-11-19 17:05"). Which way a
correction's line points, reading a void's date in its sale's offset, and putting a corrective of an
exchange invoice on that invoice's own date are the watcher's choices (the plan's D5, D7 and D8;
[plan](../superpowers/plans/2026-11-19-adviser-corrections-report.md) → Design). The plan's
movement table, which decides how each kind of record moves VAT, and the handover limit below are not
asked (the watcher, 2026-11-24): the accountant decides from the workbook, reading across the owner's rule of 2026-11-21 ("leave it up to
the restaurant and their accountant. Our job then is to provide the information they need to do their
job"). Deliberate limits:
a record stamped under a wrong clock counts where its stamp puts it, except one AEAT refused for a
future date and Waitron issued again: it counts on the earliest of its own date and those of the
corrections issuing it again; invoices and voids returned
after a handover count on their own stamps, since nothing records when they arrived; every
replacement and the invoice it replaces are read whatever their date. The purchases side is not
covered: a supplier invoice dated in an ended period can still be added, changed or deleted, and
that period's return changes with it.

### A993: a change of producer opens a new installation (owner and watcher, 2026-11-06 to 2026-11-24)

The owner's constraint (2026-11-06, about 18:13): a start opens a new installation for a producer
difference only when the upgrade's own marker names that same new producer; otherwise it keeps
refusing. The choices below are in the
[plan](../superpowers/plans/2026-11-11-a993-identity-change.md), by its decision numbers. The owner
said "build it" (2026-11-21) and "yes" to who may open it (3) and to the four messages (7)
(2026-11-22 12:52); the watcher cleared the plan, took 12, and cleared carrying a waiting note to a
later release (6, 2026-11-24).

- **1. Only the producer opens one, and no column stores it.** A chain's producer is its latest
  record's. A change of the two-character code or of the fiscal mode opens nothing, and a preproduction box changes producer on the same chain (the owner
  did not mind this before A993, since such a box can be reset; the plan keeps it).
- **2. No check when a record is written, and no guard for an old release started by hand.** Between
  the opening and its first record a start under any producer passes. The owner, 2026-11-22: "there
  should be no releases started by hand, so no need for a guard".
- **3. The new release opens it at its start, once the start's time is confirmed** by the time
  service or by any person who confirms the time on a till or Box status. Two devices alone do not.
- **4. No stuck page and no new clock route:** the start keeps waiting until the opening commits.
- **7. Four waiting messages of its own;** the upgrade's report has none.
- **12. The upgrade's copy is told its time is synchronised,** so a box whose time service is not
  synchronised can still upgrade. Its test sale no longer proves that the new version can get through its own wait
  for the time; an accepted upgrade has no Restore.

### A445: a free item on a ticket with two or more VAT rates takes its share of the price paid (owner and watcher, 2026-11-23)

When a ticket mixing VAT rates holds an item given free (a comp, or a discount that takes it to
€0), the price paid is shared across every line, the free one included, by menu price, and each
share is filed at its line's own rate (the adviser's answer 1.10 of 15 November, DGT V0555-17,
[adviser answers](../compliance/2026-11-15-adviser-answers.md) section B4; the owner's word of 21
November, "i think we can build them", lane L `questions.md`, "WATCHER 2026-11-21 18:17").
Its scope, free items on tickets at two or more rates only, is the watcher's call (the plan's D2,
lane L `questions.md`, "WATCHER 2026-11-23 13:47"). When the same ticket also carries another
discount, every line weighs its menu price, so that discount is shared too: the watcher's call
following the owner's O1 rule ("its the proportions which matter", said about goodwill money back),
not the owner's own answer (O3, "WATCHER 2026-11-23 16:05"); the owner landed #4166 on 2026-11-23 with it
listed as the watcher's call. A waiting free item comes back with the
last paid dishes, never on its own. On a €10 salad with a free €2 water the owner said
"they would have to return both, and get the 10€ back" (O4, "WATCHER 2026-11-23 14:17").
If staff already served the water, leave it on the bill for free. On the order and at Finish
table, refund what was paid less the cost of the dishes left. The missing salad still gives
€10 back. This replaces the served-water refusal in #4166
([A2377](../superpowers/plans/2026-12-24-h-a2377-free-served.md), #7117 for Finish table,
watcher 29 December 2026 at 01:49 for the order, A2421). Question 14 of the
[19 November sheet](../compliance/2026-11-19-adviser-meeting.md) asks the adviser to confirm.
[Plan](../superpowers/plans/2026-11-19-adviser-goodwill-corrective.md).

### Goodwill money back goes through Correct invoice (owner and watcher, 2026-11-23)

(2026-11-25: the two buttons became one Give money back, PR 2 of [docs/superpowers/plans/2026-11-24-give-money-back.md](../superpowers/plans/2026-11-24-give-money-back.md).)

Money given back as goodwill takes a corrective: the owner's "yes" to question 6 of the
[19 November sheet](../compliance/2026-11-19-adviser-meeting.md) on 18 November, "yes and yes" on 21
November, and "take this as confirmed" (lane L `questions.md`, "WATCHER 2026-11-21 18:17"). So
**Refund a payment** refuses the payment money **Correct invoice** would give back now, and Correct
invoice gives it back with a corrective (`tender.refund_needs_correction` in `apps/server/src/tender-refund-reservation.ts`).
(2026-12-14, A1950 PR 4a-i: a refund of a settled bill's payment, and from PR 2c-i a reopened one's, through the bill
(`refundPayment`, `apps/server/src/bill-refunds.ts`) skips this check and may leave the bill owing,
the owner's O14 of 8 December in [the one refund window spec](../superpowers/specs/2026-12-08-one-refund-window-design.md);
the receipt's Refund a payment keeps it.)
That rule is the watcher's choice 1: cleared on 19 November at 09:05, parked by the owner at 10:03,
and built on the owner's word of 21 November 18:17; shown to the owner as replacing the A802
approval's "goodwill refunds stay money-only" with no objection (O5, "WATCHER 2026-11-23 14:18").
A tip given back on its own stays open, up to what is left of it: the owner's "Yes" (O2, 14:17).
Where Correct invoice refuses for good (another box's ticket, no
filing record, records that need checking, and, until 2026-11-26, a full invoice naming a
customer), Refund a payment stays open; where it only waits (a filing refused, stopped or held,
another refund pending, the clock), Refund a payment waits too for that money: the watcher's call (O7, "WATCHER
2026-11-23 14:55"). The owner landed #4192 on 2026-11-24 with O7 to O9 listed as the watcher's calls, and
the same day approved one Give money back that picks the right way by itself
([plan](../superpowers/plans/2026-11-24-give-money-back.md)), so none of them is asked again. A refund naming no dishes counts against cancelled dishes still
owed and is capped by them, the PIN rule unchanged: the watcher's call (O8, 14:55). A hand-keyed card
refund of money Correct invoice could give back is refused before the terminal step: the watcher's clearance of the lane's change (2026-11-23 22:51).
[Plan](../superpowers/plans/2026-11-19-adviser-goodwill-corrective.md).
(2026-11-26: a full invoice naming a customer is corrected with an R1 unless the tax agency refused it
with no fix, which Refund a payment keeps open; while the business has no registered address, Refund a
payment waits until it is added. CORRECT-FULL-INVOICE PR 2a.)
(2026-11-27, A1614: another box's ticket is no longer refused for good. It is judged by its filing
like this box's own, and while the tax agency has not answered it Correct invoice waits
(`filing_pending`), so Refund a payment waits too for that money.)
(2026-11-27: on a full invoice the cancels' money goes on the corrective too, so Refund a payment
refuses it whether or not it names the cancel, and waits while the box's records need checking.
CORRECT-FULL-INVOICE PR 2b.)
(2026-11-27, A1619: Correct invoice no longer waits for, or is stopped by, the tax agency's answer to
the original, on this box's tickets or another box's, a full invoice refused with no fix included. So
Refund a payment no longer waits on that answer either: it refuses the money Correct invoice gives
back (`tender.refund_needs_correction`), and Give money back files the corrective. Since A1619 PR 2
(2026-11-28), a receipt AEAT refused for a future date that has a corrective still takes Fiscal
filing's **Send the replacement**, at the receipt's whole amount, the corrective still counting
([plan](../superpowers/plans/2026-11-27-a1619-corrections-never-wait-for-aeat.md)).)
(2026-12-16, A1950: when a receipt's earlier corrections cannot be read
(`sale.correction_history_unusable`), Correct invoice waits instead of refusing for good, so Give
money back and the receipt's Refund a payment refuse the receipt's money and move none of it, except
money its cancels still owe on a receipt naming no customer: the owner's "Refuse (Recommended)" (lane
L questions archive, "WATCHER 2026-12-16 09:48").)

### Money given back is shared by menu price (owner and watcher, 2026-11-23)

A correction's amount is shared across the dishes in proportion to their menu prices: the owner's
words, "its the proportions which matter" (O1, lane L `questions.md`, "WATCHER 2026-11-23 14:15").
A dish whose share is more than is left of it (after an earlier discount or correction) gives back
what is left, and the rest is shared over the others in the same proportions: the watcher's build
rule in that entry. When staff tick dishes, the same rule runs over the
ticked dishes, so ticking every dish equals ticking none: the watcher's call (O9, "WATCHER
2026-11-23 15:17"). Question 14 of the
[19 November sheet](../compliance/2026-11-19-adviser-meeting.md) asks the adviser to confirm.
[Plan](../superpowers/plans/2026-11-19-adviser-goodwill-corrective.md).

### Correct invoice offers every reason, Complaint included (owner, 2026-11-23)

(2026-11-25: the two buttons became one Give money back, PR 2 of [docs/superpowers/plans/2026-11-24-give-money-back.md](../superpowers/plans/2026-11-24-give-money-back.md).)

Correct invoice, and its card step, offer every adjustment reason, so staff choose **Complaint**
for goodwill money back: the owner's "Add it" (O6, lane L `questions.md`, "WATCHER 2026-11-23
14:18").

### ADVISER-SPLIT-AFTER-PRINT: a printed bill is split by a whole credit note and copies of its dishes (watcher, 2026-11-20)

_2026-12-29 (A1950, Task 3.8's first slice): **Reopen bill** in the ⋮ of a printed, unpaid bill now opens
the same bill and files nothing; for an earlier day's bill it needs **Issue corrective receipts and
invoices**, or the PIN of someone who has it. What follows still holds for **Split
equally** and **An amount** in Pay, and for **Pay for items**' three copy cases._

_2027-01-01 (A2529): a bill left unpaid is reopened the same way, from its table or from **Bills**. The till no
longer names a table or the counter for a reopened bill; the box's route still accepts one (`reopenOnto`,
`apps/server/src/split-after-print.ts`), which nothing in the till sends._

The owner's answer of 18 November allows either a correction or a cancellation (question 2 of the
[19 November sheet](../compliance/2026-11-19-adviser-meeting.md)). **Reopen bill** on a table's
printed, unpaid bill files a whole credit note and puts copies of
its dishes on a new open bill of the party; staff then use Move dishes and Print the bill. The copies
are new dish rows, an exception to A1308's "the order line is the dish", because a printed ticket is
drawn from its bill's lines and the credited ticket must still reprint with its dishes. The design,
D1 (an approver's PIN), D2 (no paper for the credit note) and D3 (a part-paid
printed bill stays refused) are the lane watcher's choices of 2026-11-20 (lane L `questions.md`,
09:58 and 10:11); D4 (a dish held in an unsent group is fired first) is the lane's
default. The owner landed #3876 on 2026-11-20 ("land it"), whose description lists D1 to D4 as theirs to
change. `copyBillDishes` (`apps/server/src/split-after-print.ts`) lists the tables keyed to a dish
line by hand; nothing checks it.

_2026-12-11 (A2011 part 2): the owner's rule ("any time we issue any type of receipt or invoice we
must either print it or email it, by law") replaces D2: a receipt's credit note now prints on the
till that reopens the bill, when that till may print receipts and its receipt printer resolves._

_2026-11-25: the owner's answers of 24 November replace D1 and D3 (A1515 piece 1, pull request 4,
[plan](../superpowers/plans/2026-11-24-a1515-1-pay-for-items-new-bill.md)). D1: **Reopen bill**
asks nobody for a PIN; the credit note names the signed-in person, backed by the reopened bill it
opened ("1 A"). D3: a part-paid printed bill can be split, its money moving to the reopened bill
("2 B"). One holding a payment on its own receipt (an advance) can be reopened too (owner,
2026-11-25, "I think a bill that has been partially paid by an advance can still be opened, no?",
replacing the "ok" of 24 November to refusing it; lane C `queue.md`, REOPEN-WITH-ADVANCE,
[plan](../superpowers/plans/2026-11-25-reopen-with-advance.md)). The advance's payment moves to the
reopened bill, which counts it and cannot go below it: the lane watcher's choice of how to build
the owner's ask (lane C `questions.md`, 2026-11-25 15:22, confirmed 23:43), not the owner's. While
the bill can still be reopened, Give money back on the advance says "Reopen the bill, then give the
money back.": the owner's choice (c) (lane C `questions.md`, 2026-11-25 16:20), given as steps:
"first reopen Luis' bill / then remove the advance / then open Ana's bill / refund the 20€ / print
luis' bill for 72€ again". (2026-11-27: the till now says "Reopen the bill, then refund it." in a
window named Refund. 2026-12-06: those words are gone; the till says only that the table's bill is
not fully paid yet, decision D3 of A1885 under _Decisions and deliberate limits_. 2026-12-24, A2327:
Refund on the advance now corrects both receipts itself, with no reopening by staff.) That giving it back on the reopened bill is one action (it corrects the
advance's receipt, refunds, and the bill stops counting it) is the lane watcher's build note in
the same entry._

_2026-11-25: **Reopen bill** on a bill where something was served (or its charge kept) and other dishes
never came offers **Stop these dishes and reopen** (CANCEL-UNSERVED PR 2, [plan](../superpowers/plans/2026-11-25-cancel-unserved.md) §4; the
owner's "yes", lane L `questions.md`, 16:43). It stops those dishes in the kitchen and leaves them off
the reopened bill, except a dish the kitchen had started or finished, which keeps its charge there
(watcher, 22:42). On the till, that dish's ⋮ sheet among the sent dishes offers **Discount…**, as for any dish cancelled with its charge kept, which takes the charge off with a reason (A1599). An extra of that dish the kitchen had not started comes off. The stop is not offered on a bill holding a payment, one given back in full included.
(2026-12-10: it is; the payments move to the reopened bill. Watcher, lane C `questions.md`, 01:56.
It is refused, `bill.below_advances`, when a payment with its own receipt is more than what is left,
and `adjustment.no_longer_applies` when the payments would be more than the reopened bill and an
amount off on it is cut down to what is left, which would otherwise give back money for dishes
served (lane L's review, 11 December). A discount whose set menu is gone does not refuse it: its
dishes go back to full price, so the bill can only go up (review of PR #5763, 11 December).
After any Reopen, stop or not, when the payments come to exactly the reopened bill's total, its
receipt is issued and it is settled at once: the watcher ruled for a Reopen that stops dishes (05:54);
lane C extended it to every Reopen on 11 December, after task C's review found reopened bills a cent
lower by rounding left open and unclosable, and the watcher ruled to keep it (11 December, 16:44).)
A dish held in an unsent group is stopped without being fired; D4 still applies to **Mark served**._

_2026-11-26: **Reopen bill**, **Pay for items** on a printed bill and a cancel that files a corrective
refuse a receipt whose current version AEAT refused and that nothing replaced
(`fiscal.original_refused`, by the filing queue's own test through the seat's `refuseCreditOf`):
the corrective would be filed against a receipt AEAT refused, after which Fiscal filing's replacement is
refused (`sale.replacement_not_first`) (watcher, lane L `questions.md`, 16:37)._
(2026-11-27, A1614 D5: they also refuse while a version on another chain is unanswered or held,
`fiscal.original_unanswered`.)
(2026-11-27, A1619: **Reopen bill**, **Pay for items** on a printed bill and a cancel that files a
corrective file their credit at once, whatever AEAT has answered about the receipt, on this box's
chain or another's (the owner's answer, D1, and the watcher's D2 of the
[plan](../superpowers/plans/2026-11-27-a1619-corrections-never-wait-for-aeat.md), retiring the
watcher's 26 November rule). Since A1619 PR 2 (2026-11-28), Fiscal filing's replacement of such a
receipt still goes through afterwards, at the receipt's whole amount. **Close without
paying**, which cancels the receipt rather than correcting it, still refuses both
(`fiscal.original_refused`, `fiscal.original_unanswered`, `packages/fiscal-verifactu/src/backend.ts`'s
`recordVoid`).)
In Preparation, **Close without paying** refused a bill printed before the tax ID changed
with nothing served. Preparation sends no filing to get an answer. Taking payment closed the bill
(A2370-TAXID, Lane L, 2026-12-29, `409 fiscal.original_unanswered`).

_2026-12-10 (A1986, pull requests 1a-i and 1a-ii): the box can close a table's bill whose guests left
without paying (a Counter order too since pull request 1c), when something on it was served (`/api/bills/:id/close-without-paying`). The owner, 9 December: "If a dish is served then it should be billed". What the
served dishes still owe is recorded unpaid; served dishes worth 0.00 with nothing paid settle the
invoice instead. When the payments cover the served dishes, the close is refused._

- _No receipt yet: every unserved dish comes off the bill, its set menus are worked out again, as
  cancelling a dish does (watcher, lane C `questions.md`, 9 December 23:45), and one receipt is issued
  for what is left, printed on the device that closed the bill, else on its department's receipt printer, or listed as not delivered (A2011). A discount that no longer fits refuses the close, as it refuses printing._
- _A receipt already: one corrective takes the charged dishes nobody was served off it. A set menu with
  any dish served stays at its whole price, and the close is refused when charged dishes must come off
  a receipt that spreads its amounts across VAT rates, or, depending on the order of its dishes, one
  with a payment on account (both the lane watcher's choices, lane C `questions.md`, 9 December 23:07 and 10
  December 01:32)._

_**Reopen bill** afterwards leaves off the dishes whose charge came off, started or not, with
their part of any amount given off._

_2026-12-13 (A1986, pull request 1b): with nothing served, the same route's `ending: "cancel"`
cancels the bill. With no receipt it files nothing; with one and no
money held it annuls the receipt, or files a corrective to zero when the receipt names a customer,
once held money or already has a corrective. Either way, a table with no other bill still open,
printed or paid gets a new empty one. A printed bill still holding money gets its corrective to
zero at once and keeps the table owing 0.00 until the last of the money, card tip included, is
refunded; then it ends as cancelled, filing nothing more. It refuses a payment on account
(`bill.payments_received`) and money held with no receipt. Both endings now refuse a bill reopened
and not closed again (`bill.reopened`). The Cancellations report gives each dish the reason "Bill
cancelled" («Cuenta anulada»)._

- _A printed bill with a payment on account and nothing served is refused by Close without paying
  (`bill.payments_received`) until its dishes are marked served, or its payment on account is refunded in full; once served it
  can be recorded unpaid: the
  [refund spec](../superpowers/specs/2026-12-08-one-refund-window-design.md)'s §2.5 covers it,
  built as the overpaid-bills plan's PR 3 (watcher, lane C `questions.md`, 12 December 21:11)._

_2026-12-13 (A1986, pull request 1c): both endings work on a Counter order, filing what they file
for a table's bill. A Counter order left unpaid gets an unpaid record with no table, leaves the
Counter's waiting list and stays owed in Find a bill; one cancelled while holding money stays on the
list until the refund. A pay-later order sent with no receipt, at the Counter or moved to a table
with nothing served there, is cancelled with its dishes kept on the bill, filing nothing._

- _At the Counter no dish can be marked served, so a pay-later order there can only be cancelled. A
  customer who leaves without paying goes through Pay later, which issues the receipt (the A1988
  spec §3, answer 4a; watcher, lane C `questions.md`, 13 December 12:34). A1988-2 words the
  Counter row so staff do not cancel food that was eaten._
- _A pay-later Counter order moved to a table, with no receipt and one dish served there while
  another was not, is still refused (`working_order.not_open`; watcher, lane C `questions.md`,
  13 December 12:34, Q3)._

_2026-12-14 (A1986 follow-up 1): the cancel now accepts a table's bill with no receipt that holds
money, filing nothing, and leaves it waiting; when the last money, card tip included, is refunded,
the bill ends with no receipt ever issued (watcher, lane C `questions.md`, 13 December 22:49, option
(a)). An order still waiting for payment with no receipt (a pay-later Counter order, at the Counter
or moved to a table) still refuses money held. While it waits, a cancelled bill takes no dishes or
payments and issues no advance receipt. With
nothing served and no payment on account, the till offers **Cancel and refund** on a table's open
bill with no receipt that holds money, then opens the refund window, or with several payments the
list of them._

_2026-12-17 (A1986): On a cancelled bill the till includes the remaining tip in the refund
amount. The bill switcher shows that amount only for the selected bill. The refund result
appears in the next window or payments list. After the last refund it stays on screen until
dismissed. A printed cancelled bill offers neither Reopen bill nor Close without paying._

### W41s-11: the guide is the recovery procedure, and the old box is kept off by hand after a restore (watcher, 2026-11-14)

The recovery guide's **After a recovery** section (`apps/server/src/guide/en/backup-recovery.md`,
`#after-recovery`, and its Spanish twin) is the procedure after restoring on new hardware; there is
no separate operations file. It tells the owner to keep the old box switched off and disconnected,
because after a restore it can go on selling if it is switched on again (#4426).

_2026-11-26, A1418 slice 3. The guide still says to keep the old box switched off. A solo box can
trade until it verifies the replacement’s newer bucket copy._

### A555: counter full invoices stay as the Pay window issues them (owner, 2026-11-12)

The owner chose to keep counter full invoices through the shared Pay window as main issues them:
"keep what works, fix the printer choice". The Full invoice choice, with an Email or A4 original,
is saved before Pay and the invoice is issued on the last payment; paper is printed after payment,
from **Print on {printer}** in the window that follows it (from 19 November 2026, ADVISER-NO-NONE,
closing that window also prints the receipt unless an original was emailed or sent to an A4 printer). Direct `POST /api/pay`, unissued
`/collect`, closing a counter bill by transfer and zero-total counter bills still refuse F1 with
`sale.full_invoice_unavailable`. Pinned by the full-invoice cases in
`apps/server/src/counter-bill-payments.test.ts`. Relayed by the watcher in lane L's
`questions.md` (2026-11-12 11:31) and the watcher handoff (2026-11-12 11:58).

_2026-12-01, A1697: a €0.00 Counter bill closed without its basket issues a saved F1, and since A2369
(2026-12-24) so does the day close for one with a dish sent to the kitchen that an advance covers or that holds only a tip; see
[Full invoices at the till](#a231-full-invoices-at-the-till)._

_2026-12-09, A1972: a Counter bill closed as a deferred payment issues its saved F1 (owner: "there
should be no distinction between a counter and a table bill")._

21 November 2026. [#3917](https://github.com/clintongormley/waitron/pull/3917) retired the
separate counter Collect payment route. See [Full invoices at the till](#a231-full-invoices-at-the-till)
for the current limits.

### A802: a correction runs like a bill in reverse (owner, 2026-11-12)

(2026-11-25: the two buttons became one Give money back, PR 2 of [docs/superpowers/plans/2026-11-24-give-money-back.md](../superpowers/plans/2026-11-24-give-money-back.md).)

A correction of a paid invoice is opened first (every filing check up front, nothing filed, no money
moved), money goes back through Refund a payment as legs linked to it, and the corrective invoice is
filed **"When all money is back"**: once every refund in it has gone through. This replaces the
2026-10-21 "file when opened". **"Opening approval counts"**: when a card refund is confirmed later
with nobody signed in, the approval given at opening counts and Waitron files the corrective
automatically, falling back to an alert and a manager's Record correction whenever that filing is
refused; this authorises a small change to the protected fiscal core (`recordCorrection`'s session
check). Recorded in the campaign's `questions.md`, 2026-11-12 12:37; the shape and its card cases
are in [the note](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-a802-correction-primitives.md).

**2026-11-12, as built in PR 1a:** cash goes back through the correction's own cash route, not
Refund a payment ([reshape plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-a802-reshape.md), decision 13), and
Open does not check the corrective series, which the last cash step does.

**2026-11-12, as built in PR 1b:** tickets paid by card, or by card and cash, are corrected the
same way: a card refund joins through Refund a payment and files nothing, and a manager presses
Record correction once all the money is back, until PR 2 files it automatically. A correction that
gave money back over an hour ago and is still open raises `invoice_correction.unfinished`, a warning
among the tax-filing alerts.

**2026-11-12, as built in PR 2:** once a correction's money is all back, Waitron files the
corrective itself on the approval given at opening, under the till that opened it: at the till
when its card refund goes through, or in the background check (about once a minute) when the card
company confirms it later. The refund is recorded first and is never undone. A refused filing
raises `invoice_correction.filing_refused`, an error among the tax-filing alerts, once per ticket
while that alert is open;
the check tries again each minute while refunds are not paused, and attempts no filing while the approver is suspended or lacks
the right to correct invoices, or while the invoice can no longer be corrected
(decision 14 of the [reshape plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-a802-reshape.md)).

**2026-11-13, as built in PR 3 (slice 5a):** a corrective invoice prints its original at the till
only when a person's request filed it (the last cash step or File now) and the till may print
receipts; an automatic filing and a replayed request print nothing, and a reprint is marked a copy
and opens no drawer. When it prints is the watcher's rule (lane L `questions.md`, 2026-11-13 01:05);
the print-receipt condition follows the card slip's and came from this branch's review. The owner landed
#3085 on 2026-11-13 ("Land it") with both as the points to confirm, and Give money back keeps them: a
cash correction prints its receipt and a card one does not
([plan](../superpowers/plans/2026-11-24-give-money-back.md), D14).
_2026-12-11 (A2011): reversed by the owner ("any time we issue any type of receipt or invoice we
must either print it or email it, by law"): a receipt's corrective filed while a person waits at a
till (Check again included) prints on that till, not the one that opened the correction, when it
may print receipts and its receipt printer resolves. One a background pass files (a card refund the card company confirms by itself, or the
check that files a correction left open) is emailed instead, to an address the corrected sale, or the
receipt it replaced, was emailed to (never one the mail server refused), when the box can send email; otherwise it prints on the
till that opened the correction, when that till may print receipts and its receipt printer resolves
(the owner's answer to Q3, relayed by the watcher in lane L's `questions.md`, 2026-12-11
21:25: "print or email, if there was an email address recorded then use that, otherwise print it").
Never both; once it is filed, a replayed request sends nothing more._
_2026-12-22 (A2011 part 3m; watcher, 2026-12-22 03:58): one a person waits for that could not be queued to print is
emailed to that same address when the box can send email, with no choice shown; one that goes neither way,
a background one included, is listed as not delivered._
_2027-01-01 (A2770): one the night's close both opens and files has no till; when it is not emailed, it prints on the
venue's own printer._
_2026-11-15 (A1407): a replacement corrective's first till reprint is its original; later ones are
copies._
_2026-12-16 (A2011 part 3l): when **Send the replacement** has already printed it, every till print
is a copy._
_2026-11-29 (CORRECT-FULL-INVOICE, its corrective's way): The corrective goes out once, when it is filed, and the give-back form's
way is worked out on the till that pressed Give back from the previous way. That is found by going
back through the earlier correctives of the same invoice, the one filed last first: a corrective's
way is the last attempt to deliver it that went out, copies such as a reprint left out, else the
last one tried, leaving out the attempt its filing made; else the way its correction stored; one
with neither is passed over. With none, it is how the invoice went. From it: email to that address
when the previous way was email and the box can email now; that way's printer, A4 or receipt, when
the till may print receipts and is offered it; for an A4 way, else the till's own A4 printer;
otherwise the till's receipt printer, and otherwise not at all (the till may not print receipts or
has no receipt printer). Since PR 4a-choice, staff can choose another printer or email address on the give-back form,
and since PR 4b the way is stored on the correction at the press: the one staff chose, or, when they
keep the form's way, that way, so a later filing uses it whichever till files the corrective and
whenever (a late card answer, the background check, a refund finished from Find a bill's Refunds
under way, File now), while the box can still send email or that printer is still on and not
deleted; otherwise nothing is sent and the box tries to record a failed attempt (keeping the filing
if that fails too); once one is recorded, the dashboard shows the corrective as not delivered. It also tries to when
sending threw or no way was stored, but records none for a receipt print the receipt path does not
queue (`"exists"`, `"not_queued"`). Nothing falls back at filing to the way the original invoice went (owner,
2026-11-29: "Always offer a choice of destination for the invoice in the moment if sending, using
the previous value as the default"; "We don't need to remember the original way, just the previous
way. So if it is issued in an automated fashion when nobody is there and the previous way is no
longer available, then create an alert"). Money back under way's end screen does not say "A corrective receipt (−{amount}) is
printing.", because the till cannot know it is true; "Its corrective receipt can be printed from
Find a bill." stays (the watcher, 2026-11-29, on the owner's answer 3)._
_2026-12-11 (A2006): that line now reads "Receipt correction: available in Find a bill. It was not printed."; for a correction that takes the receipt to zero it reads "Cancellation receipt: available in Find a bill. It was not printed." (A2006 follow-up)._
_2026-12-11 (A2011): both receipt lines are gone._
_2026-12-22 (A2011): a receipt print the receipt path answers `"not_queued"` now records a failed attempt too; `"exists"` still records none._
_2026-11-28 (CORRECT-FULL-INVOICE PR 4a): a corrective invoice (R1) is sent once when it is filed,
whoever files it, where it can be sent (the CORRECT-FULL-INVOICE line above), and the till's Reprint prints its original while none has gone out; a corrective
receipt keeps the rule above._
_2026-12-24 (A2011): except a corrective receipt recorded as not delivered: its first print from
Find a bill or after the refund is its original, unless an email of it has gone or may still arrive,
and later ones are copies. The bill's own Reprint follows the same rule since 30 December 2026._
_2026-11-29 (CORRECT-FULL-INVOICE PR 5): Find a bill now gives a corrective invoice (R1) the full
invoice's delivery block and print choices, email included, in place of the Reprint above._

### A444: a full invoice shows only the date it was created (owner, 2026-11-12)

The owner, 2026-11-12, about 11:00 in the watcher's window: "I think we should use the creation
date. That way our invoices and AEAT and our reports will all use the same dates and times."
Asked whether lane L should switch to the creation date everywhere and park what it built until
the adviser answers, the owner answered "yes" (11:10). This replaces the 27 October rule ("the
meal ends when the bill closes") until the adviser answers
[S4](../compliance/asesor-questions.md#the-shortened-list-2026-10-09). No invoice, full or
simplified, carries a separate operation date (exceptions in the dated notes below): paper, the till, the A4/email document and the
accountant export show the creation date, which is the only date AEAT receives. This also answers
"Can a simplified invoice carry an operation date different from its issue date?", left open by
A663 Part 2: no, except a replacement corrective of a refused simplified invoice and an invoice
issued on a later day than the sale (dated notes below). The work built for the bill-close date stays parked on
`feat/a444-fiscal-operation-day` and `feat/a444-close-day-capture`, branches in lane L's local
worktrees that were never pushed, and its plan on `docs/a444-revised-plan`.
_2026-11-14 (owner's answer B, Q37-FIX): an exception is a replacement corrective (R5 "S") of
a refused simplified invoice, which files the original sale's real day as `FechaOperacion` when it
differs from its own date._
_2026-11-15 (A1407): an R4 "S" replacing a refused full invoice is the same exception, filing the
real day as `FechaOperacion` when it differs from its own date; it is built but switched off
(`FULL_INVOICE_REPLACEMENT_ON`). The owner, 2026-11-15 01:58, relayed by the watcher: "the operation
date is when the table closes, which normally coincides with the invoice date", and "where an
invoice is issued days after the meal finished … the operation date and the invoice date should be
distinct". So a replacement corrective, R4 and R5 alike, prints a "Date of the sale" row with that
real day when it differs from its own issue date (Task 3a of the
[A1407 plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-15-a1407-full-invoice-replacement.md)). The owner's
reading has two parts: the creation-date rule above covers an invoice issued at the end of the meal,
when the table closes, which normally coincides with the invoice date; an invoice issued days after
the meal carries a separate date of sale. A1407 step 2 applies that to replacement correctives. The owner
ruled on 2026-11-15 at 05:28 that an invoice issued on a later day (card recovery, a bill paid or
left open for days, a takeaway collected days later) files and prints the sale date too, queued as
LATER-SALE-DATE._
_2026-12-01 (A1407): the R4 "S" is switched on._
_2026-12-25 (A2400): a correction by differences ("I") issued on a later day than the sale stores,
files and prints the sale's day too, as one by substitution does
([plan](../superpowers/plans/2026-12-25-a2400-sale-date-on-corrections.md)). AEAT lists it under the
sale's month: its test service found a refund issued in December for a November sale under month 11
and not under 12 (test run 51833037698), and its reply states the sale's day (lookup run
51851507755). A record the monthly check cannot read (A2415) or place no longer stops that month: it
is listed as not checked, or only counted when it names no invoice; the other records AEAT returned
are compared, and none is taken for missing in that month meanwhile. A page that says it holds data
and gives no record counts as one such record. When no record in the list can be compared, for lack
of a usable fingerprint or software block, their invoices are listed too, new ones once a day, but
one absent from the list is sent again as usual (A2476). One alert lists, for
each month, the first five of those invoices and how many more, and how many records name none; what
a person marked handled is not listed again. The VAT return, modelo 303 and the corrections report do
not change, and the accountant export still lists it under its own issue day._
_2026-11-20 (LATER-SALE-DATE): an invoice an order issues on a later calendar day than the moment
its meal ended files that day as `FechaOperacion`, uses its VAT rates, prints it as the date of the
sale, keeps it in `sales.supply_day`, and counts in that day's period on the VAT return and in the
accountant export, which picks it by that day, else its issue date, and shows it in its sale-date column.
The meal ends at whichever comes first: printing the bill, taking the last payment, or the close of
the business day (the owner's words of 18 November, in the [19 November sheet](../compliance/2026-11-19-adviser-meeting.md));
its day is the calendar day of that moment (the owner's D1, "Calendar day it ended", relayed by the
watcher, lane L `questions.md`, "WATCHER 2026-11-19 17:05"). Serving marks date nothing. Card
recovery and a bill payment the box completes later pass the moment the last payment still holding
money was accepted. A table bill the close of day counts as due (`closeOfDayEnd`, `close-of-day.ts`:
opened by any box, with a trusted opening time, not left for staff by a restore or an emergency switch), issued after the
business day it was opened in ended, is dated no later than that day's end,
whichever path issues it: the owner's "whichever comes first" above (the owner's D2, "Yes, leave
them to close of day", same record, chose to build nothing for these bills on this branch; the
watcher has not yet cleared this). A bill paid in full before that day ended but held open past it is
dated by the day's end, not by its last payment as that rule would give: a stated limit. Every other invoice carries one date.
(2026-12-24, A2369: an exactly paid Counter order closed on a later day by its closing button, by Counter
Pay finding its saved order already paid, or by the day close, carries the day the last payment it
still holds was accepted. One at 0.00 that an advance covers carries the day its business day ended
when the button or the day close comes after that. So does a sent one at 0.00 that took no payment,
or whose money was all given back, when a button closes it; since A2397 the day close cancels it unless
one of its dishes was marked served. A free one never sent, closed by its button, carries the issue date
alone. One at 0.00 that
holds only a tip carries the day that payment was accepted when the day close closes it. An overpaid
one the day close closes carries the day its business day ended, whenever it was paid. The day close
saves an exactly paid one as settled when it was last paid, so Bills closed counts it that day, and,
like a table bill, an overpaid one, a printed one it settles, and one at 0.00 as settled at the end of
the business day it was opened in. A dish never sent to the kitchen
changes none of these dates: since A2397 it comes off first. For a table bill that is the owner's choice, 24 December: "Same rule as other tables
(Recommended)". For a Counter order it is not: the owner was asked about tables only, and the order is
dated as the same order sent already is.)
(2026-12-29, A2604: when a tip closes a Counter order, it counts at the moment of the payment that tip came from.) A card
found later carries roughly when the reader was asked (SumUp's time is the checkout's start), so a
tap just after midnight still files the earlier day. The owner's answers relayed by the watcher on
2026-11-15 at 12:12 and 20:59 (lane L `archive/questions-to-2026-11-18.md`): "sale day" for the
VAT return and the export, and "(a) By meal date" for how the export picks such an invoice.
[Plan](../superpowers/plans/2026-11-15-later-sale-date.md)._
_2026-12-11 (A1986): the receipt Close without paying files for a bill with no receipt yet passes
that moment too, leaving out payments that paid an advance with their own receipt (lane L's review
of #5763). The receipt Reopen bill issues when the payments cover the reopened bill exactly, and the
rest's receipt Pay for items issues on a printed bill when it is paid in cash or by a hand-keyed
card, take the earlier of that moment and when the printed bill's meal ended (its receipt's sale
date, else its issue), whichever came first (#5763's review)._
_2026-11-21: since the corrections report's PR 1, such an invoice counts in that day's period on
the VAT return only when issued within that period; otherwise it is on the corrections list of the
period it was issued in
([plan](../superpowers/plans/2026-11-19-adviser-corrections-report.md))._

### A1481: a fix never changes an invoice's amounts (owner, 2026-11-11)

A fix re-sends the same invoice, so `applyCorrectedRecordFacts` refuses a changed rate, base, VAT or
total with `fiscal.remedy_amount_changed` before writing anything (option A). A fix of a corrective
invoice also refuses changed correction amounts (`ImporteRectificacion`; owner, 17:22, "correct"),
and so does a fix that adds or removes non-zero ones. An amount error takes a new corrective
invoice, which carries new amounts. Recorded in the campaign's `questions.md`, 2026-11-11 14:12,
14:20 and 17:22. A fix that changes what a line is (its tax type, regime, taxed or not-subject class,
or exemption reason) is refused too, with `fiscal.remedy_class_changed` when its amounts are
unchanged; a line whose amounts also changed is refused with `fiscal.remedy_amount_changed` first
(owner, 2026-11-11, "Yes"; a missing tax type counts as IVA).

### Q37-FIX: a correction record changes only the description (owner 2026-11-13, watcher 2026-11-14)

The Fiscal filing page offers a correction record only for a record AEAT refused with code `1100`,
and the server refuses a new issuer name through it with `fiscal.remedy_issuer_changed` (owner's
picker answer, 2026-11-13 22:09, "Yes to both"). The watcher narrowed the offer to a refusal whose
AEAT message names `DescripcionOperacion`, and had the server also refuse a changed invoice type,
recipients, correction type, corrected invoice or replaced invoice with
`fiscal.remedy_printed_fact_changed` (campaign `questions.md`, 2026-11-14 00:01 and 00:27).
_2026-12-28 (A2554): the owner's answer of 28 December 02:31 ("Yes, and test it") replaces the page's
half of this. A registration or correction refused for any reason but a future date, with no other
fix, gets **Send again**, which files the same number, date and amounts as a correction record; never a
duplicate (`3000`), a cancellation, an invoice cancelled in Waitron, or one AEAT may hold another
version of. What the server refuses to change is unchanged. AEAT's test service (verifactu run
52204634213) took such a resend of a refused correction, refused one of an accepted
receipt with `3000`, and refused a full invoice to an unregistered Spanish number with `1239`, so a
customer's number that is really wrong would be refused again; Change customer puts that right (A2559)._
_2026-12-28 (A2571): except AEAT's own technical faults (1241, 1243, 1256, 1288). They are no refusal:
the same record waits and is sent again by itself, after a minute and then up to hourly, and later
records go meanwhile. No case opens, so Send again is never offered for them: a new record would clash
with the first if AEAT had kept it. Shown against the stand-in agency. AEAT's test service
(28 December) accepted a record sent again unchanged once the cause of a refusal had gone (1112, 3002)
and late records; that it treats these four codes the same is our conclusion._
_2026-12-28 (A2571): when two or more invoices that **Send again** takes were refused with one AEAT
code, one press sends them all (owner, 28 December 13:14 and 14:09), each as a request and a saved
step of its own. "Refused" in Sending progress counts only invoices still refused (owner, 14:09)._

A simplified invoice AEAT refused for a future date is put right by a replacement corrective
invoice, R5 with `TipoRectificativa` "S", offered on any day (owner's picker, 2026-11-13 22:09).
(2026-11-28, A1619 PR 2: also once the receipt has a corrective, which money
given back or a credit files at once; the replacement carries the receipt's whole amount and the
corrective keeps counting.) (2026-11-30, full invoice for a receipt, PR 3b: not offered for the credit that
cancelled a receipt made a full invoice, plan N10; the remedy route refuses it with
`fiscal.remedy_invalid`.) (2026-12-01, PR 6b: offered for that credit once AEAT holds its receipt and its full invoice.) (2026-11-30, PR 4c: offered for a receipt made a full invoice like any
other receipt, plan N8; a later refund still goes on its full invoice.) Answers A–D (owner, relayed 2026-11-14 09:50): rectified amounts 0.00, the real
day as its operation date, the printed copy says it replaces the invoice in full with a 0,00 €
rectification, and a later refund names the replacement. E: the sale counts in its real day's VAT
period (owner, 2026-11-14 17:20). The replacement is dated today (watcher, 11:54); the real day is
asked of the administrator and stored as `sales.supply_day` (watcher, 18:22).
_2026-11-15 (A1407): a full invoice refused the same way is to be put right by an R4 "S" naming
the same customer, with the same rectified amounts, real day and VAT period (Q37's A, C and E
carried over by the plan's default 4; not confirmed by the owner). It is built but
switched off (`FULL_INVOICE_REPLACEMENT_ON` in `packages/fiscal-verifactu/src/put-right.ts`) until
adviser question S14 is answered and AEAT's test service has accepted one._
_2026-11-28: S14 was answered on 15 November (answer 1.14), so the remaining condition is AEAT's test
service accepting one, as the 2026-11-23 note below says._
_2026-11-21: since the corrections report's PR 1, a replacement made after its real day's period
has ended leaves that period's VAT return as it was and is on the corrections workbook of the period
it is made in (pinned by "B: a replacement naming an earlier quarter leaves that quarter as it was"
in `vat-return.test.ts`)._
_2026-11-23: the R4 "S" now numbers from the full-invoice corrective series
(`packages/fiscal-verifactu/src/record-remedy-replacement.ts`); it stays switched off until AEAT's
test service has accepted one._
_2026-12-01 (A1407): AEAT's test service accepted an R4 "S" replacing a refused full invoice
(verifactu run 46607297856, A1715), and the owner switched it on ("Switch on + ask adviser
(Recommended)"; lane L `questions.md`, "WATCHER 2026-12-01 10:11"). Question 17 of the
[19 November sheet](../compliance/2026-11-19-adviser-meeting.md) asks the adviser whether the R4 "S"
and R5 "S" are the right documents._
_2026-12-01 (A1770): the owner chose to deliver the R4 "S" like the full invoice it replaces
("Email it like a full invoice"); since A1770 PR 1 the till offers it on the office printer and
by email, and since PR 2 **Send the replacement** (under the case's **Fix** heading) emails it by
itself when the box can send email and the refused invoice went by email — or, if a corrective
invoice was filed against it, the newest one did._
_2026-12-12 (A2011 part 3a): a receipt's replacement is now emailed too, or listed as undelivered._
_2026-12-16 (A2011 part 3l): the replacement of a receipt or full invoice that was printed now prints
by itself. One whose receipt was printed and also emailed is only emailed, or printed if the box
cannot email it (watcher, 2026-12-16; the owner's rule of 11 December is "either print it or email it").
A full invoice's goes the way its newest corrective went, if it has one._
_2026-12-23 (A2011): a receipt's replacement that prints, when its receipt printers are all off or deleted,
prints on its department's receipt printer when that is on, else the issuing till's when that is on, else waits
at the department's. One whose receipt never went to a receipt printer is emailed where it can be,
else prints on the department's._

### A2494: a damaged write-ahead log can lose invoices without a word (watcher, 2026-12-27)

**A damaged write-ahead log can lose invoices without a word (A2494, watcher, 27 December 2026).** The
newest sales are in `venue.db-wal` until SQLite copies them into `venue.db`. If a damaged disk cuts that
file short or spoils its start, SQLite keeps the part it can still read. The start, SQLite's
`integrity_check` and our chain check then report nothing. Example: of A-0CNQW/1, /2 and /3 only /1 is left,
and the next sale is A-0CNQW/2 again.

- If the lost invoices had reached AEAT, one of two guards stops the box until an administrator changes
  the installation name. The check of what AEAT holds, soon after each start and then daily, finds /2 and /3
  and the next sale is refused. If a sale is filed first, AEAT refuses its repeated number as a duplicate
  with a different fingerprint, an alert is raised and the sale after it is refused; that one customer already
  holds a repeated number.
- If they had not reached AEAT, nothing notices. AEAT accepts the new A-0CNQW/2, two customers hold that
  number, and the first /2 and the /3 are never declared.

Tested on 27 December 2026 by damaging the file, with a pretend AEAT. Not built, because it needs a damaged
disk and unsent invoices at the same moment: SQLite is set to force the log to disk at each sale
(`journal_mode` WAL, `synchronous` FULL), so an ordinary power cut is not expected to do this; no power cut
was tried. Comparing the log with its index file, `venue.db-shm`, would rest on something SQLite does not
promise.

### A2559: a full invoice refused for its customer (watcher, 2026-12-28)

A full invoice of 42.00 names a wrong tax number or name, and AEAT refuses it. **Change customer** on the
till issues one R4 "S" of 42.00 replacing 0.00, and closes the refused cases
(`packages/fiscal-verifactu/src/refused-versions.ts`), when AEAT has answered every document of the
invoice, refused at least one, and holds 0.00 in all. Q73 and Q74 of the
[adviser's questions](../compliance/asesor-questions.md) ask whether it is the right document. What it
leaves as it is, tried on 28 December 2026 with a pretend AEAT unless marked:

- **A refund AEAT accepts while the invoice stays refused.** 12.00 is refunded and accepted: AEAT holds
  -12.00, 30.00 is right, and Change customer does not put it right. The case stays open, except when the R4
  itself was refused `1112` and is issued again after the refund: then it closes, and no
  alert says the amount is wrong.
- **That refused R4 is not issued again by the box itself**, because AEAT does not hold the invoice it
  corrects. Its case stays open until staff press Send the replacement, or Change customer again.
- **AEAT accepts the invoice while the form is open** (after Send again). The form said an updated invoice; the
  press files a credit and a new invoice. AEAT holds 42.00 either way.
- **A customer waits on the reopened bill of a refused invoice, and the dishes' correction cannot name them.**
  Where it can, one R4 does: 30.00 refused, 9.50 off, 20.50 replacing 0.00. Where it cannot, a case stays
  open. Every dish cancelled: -30.00 if AEAT accepts the credit, 0.00 is right. 55.00 cut to 0.05:
  -54.95 if it accepts the difference, 0.05 is right. No answer yet when the bill closes: -9.50 if it accepts
  the later papers, or 0.00 if only the name was wrong and it refuses those naming the old one; 20.50 is right.
  Nor can it after a refund AEAT accepted (42.00 refused, 5.00 refunded, 12.00 off: -12.00), or on an invoice
  from before a restore or an emergency switch (read in the code). **Change customer** on the reopened bill refuses at once a change that could
  not be issued then (A2369); a dish changed or an answer that comes afterwards can still lead to one of these.
- **A printed bill split after AEAT refused its invoice:** both cases stay open.
- **Pressed before any answer.** Another number: 42.00, with two cases left open. Only the name put right: 0.00 with a case open, until pressed again with some detail changed.
- **An invoice from before a restore or an emergency switch.** The rule is off, as the copy may not know
  of a later acceptance: 42.00 with two cases open (made from a receipt: read in the code).
- **All 42.00 refunded on the refused invoice:** 0.00 is right, and both cases stay open.
- **The accountant's list** keeps 42.00 beside the wrong number and 0.00 beside the right one (read in
  the code).

### A2572: a later change of customer when AEAT refused the one before (28 December 2026)

**Change customer** can be used again on the same invoice, or to go back to the first customer. A change
to another customer files a credit of the invoice being left and a new invoice, also when AEAT refused papers
of the change before. It files one updated invoice instead when AEAT has answered every document of the bill,
refused at least one, and holds €0.00 in all (A2559's rule). When it has refused one document and still has
to answer another, the change is refused (`customer_change.unanswered`), unless a customer already waits on the reopened
bill, or the refusal is one the box cannot count on: `1112` on the invoice being left, `3000`, or a record from
before a restore or an emergency switch. A document answered 1241, 1243, 1256 or 1288 counts as unanswered, as the
box sends the same one again by itself (A2571). Correcting only the same customer's details files one updated invoice, as before, unless the invoice holds a correction by differences.
The change never sends those refused papers again, because the box cannot know whether that would put the
sum right or wrong. The box's own job can still send one of them (last point below). *Example, tried with a pretend AEAT:* a bill of €42.00 has a receipt AEAT
accepted. The receipt is made a full invoice, which files a credit of -€42.00 (the first credit) and an
invoice of €42.00, and AEAT refuses both. The customer is then changed, which files a second credit of
-€42.00 and a new invoice of €42.00, and AEAT accepts the new invoice.

- **AEAT refuses the second credit too**, as when the customer's number was wrong: it holds €84.00 and three
  cases are open, the first credit, the invoice being left and its credit. **Send again** on the first
  credit, and on no other, gives €42.00; the other two cases stay open.
- **AEAT accepts the second credit**, as when the cause has gone: it already holds €42.00, with two cases
  open. Sending only the first credit again gives €0.00. Send the first credit and the invoice filed with
  it, both or neither: both give €42.00 and close the two cases.
- **Staff cannot tell which to press.** The list of cases shows neither the amount nor the bill; the amount
  is inside each case.
- **After a date in the future (`1112`) one credit goes by itself.** The box issues a full invoice's refused
  credit again under a new number (`apps/server/src/refused-correction-job.ts`). A full invoice is moved,
  AEAT refuses both papers as dated in the future, and it is moved again: AEAT holds €42.00. The credit
  issued again makes it €0.00, until staff press **Send the replacement** on the invoice's own case. The
  button was pressed in the trial; the job was only read.

The alert that too much was refunded (`bill.excess_refund`, `excessRefunds` in `apps/server/src/closed-bill-money.ts`)
still names the bill's first invoice after a change of customer, a first one too; the alert of a refund found at
the card provider names the last one (read in the code).

When the first credit is a receipt's, refused as dated in the future, there may be no button at all:
[€84.00 for a €42.00 bill](#a-4200-bill-can-end-at-8400-at-aeat-with-no-button-to-put-it-right).

### A1425 part 1: after a takeover (owner, 2026-11-08)

A box the held membership chart does not name `serving-primary` refuses a sale before any money moves.
So far only on a Veri\*Factu venue: `NoneBackend` has no such check.
A conflict AEAT reports on a record inherited from a box this one took over from is recorded and does
not stop this box. Approved with #2570; the note is in the campaign's
`questions.md`, 2026-11-08 10:44.
_2026-12-28 (A2554): nor does one on an invoice sent again here that was numbered under an earlier
identity, as before a restore or an emergency switch; one on this box's own number still stops sales._

### W41s-7: administrator conflict switching only (owner, 2026-11-01)

After the conflict reply commits, stop issuance on its clashing identity until an administrator
uses the venue's current master key and the existing activation writer to select a fresh minute identity.
Keep the rejected original and its case. The owner excludes automatic switching permanently and
removes Task 7's outside sole-seller grant, fence acknowledgement, outside switch history and
24-hour automatic limit. Those are not prerequisites for this administrator procedure.
The permitted writer rotates the affected node's identity and series and resets its chain head;
record contents, hash and number-allocation logic, `registerSif`, `restoreFiscal` and protected
assertions remain outside the change. See the [implementation plan](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-11-01-w41s-7-conflict-recovery.md).

- **27 October 2026, A1157:** Keep the normalized text and source files alongside the library's
  watched fingerprints, updated by `--refresh`; keep date stamps in the comparison (owner: “we
  should keep one for comparison”). The exact October scope-page edit remains unrecovered.
  [Current-rule review and archive limits](../compliance/research/2026-10-27-a1157-faq.md).

- **A948, owner decision 2026-10-27: enable full invoices in every environment now.** No
  environment flag remains. A555, A444, applicable B2B delivery, physical paper/QR checks and
  the asesor's manual-remedy approval were dropped as prerequisites to the switch, not closed.
  Counter sales, integrated-card payment and unissued counter collection retain their F1 refusal
  until A555 carries original delivery through payment. Saved F1 choices may grow above the
  simplified-invoice ceiling.
  2026-11-12, A555: Counter bills paid through the shared Pay window have issued full invoices
  since #2725, and the owner chose to keep that; see [the A555 decision](#a555-counter-full-invoices-stay-as-the-pay-window-issues-them-owner-2026-11-12).
  2026-11-12: A444 is closed by the creation-date decision above.

- **Backup access is independent of a retained setup's password (A731; owner, 2026-10-15).**
  Authenticate the selected backup with its own named node key, plus the archive key or source
  credentials it needs. Keep unrelated local records opaque and retain their files. A key that
  opens the backup does not replace fiscal history admission. Follow
  [repair recovery](../operations/hour-recovery.md#recover-while-first-setup-is-blocked).
  (2026-10-31, A1131bc slice 3: a new recovery no longer keeps the failed setup's files; Recover from
  backup deletes the setup first, then uses the ordinary restore. The anchor now describes that.)

- **Pre-squash certificate metadata (A889).** Until a pre-A795 test box is reset under
  [A760](../operations/a760-migration-squash.md), reinstall its certificate through the
  certificate card if it shows **Installed: not recorded**. The card, its certificate alerts (AEAT's
  refusal and expiry) and the reminder emails use an install record. A direct `waitron-credentials set --purpose fiscal.aeat`
  write still creates no install record; use the card when you need that metadata. Removing
  A889 from open work does not mean the planned A760 reset has run.

- **Lost credentials use reinstallation, not A732's recovery desk (owner, 2026-10-21).**
  A732's fresh-workspace action, taxpayer-proof routes and recovery desk are withdrawn.
  If you have lost both the administrator password and recovery sheet, reinstall and set up
  the box again. This loses its local data and starts a fresh fiscal identity and chain.
  Copies held separately remain separate recovery sources, requiring their own recovery keys;
  reinstalling does not recover access to them. See [first Live setup](../operations/first-live-fiscal-setup.md#when-both-credentials-are-lost).

- **The Cloud fiscal allocation registry is dropped (owner, 2026-10-29, A1189).** "We no longer
  have the reservations because we use the time-based codes instead." Waitron's client and report
  journal are removed; the fiscal package still reads old Cloud receipts until
  [their retirement](#retire-the-historical-allocation-formats-from-fiscal-verifactu).

- **A €0 fully comped sale settles when it is comped (owner, 2026-10-21).** Keep the
  settlement-time behaviour; do not backdate it to the invoice's issue time.

### A venue without Cloud needs a usable paper-custodian route

The owner approved the hour-code design on 16 October 2026 at 14:50, replacing paper/Cloud
allocation and S/P/C/E naming with taxpayer-wide coordination, clock/history checks and one
recovery-key PDF. The 18 October clarification requires one prefix for each invoice purpose.
The owner approved the generated PDF and exact retained CLI-launch patch on 19 October.
The [approved design](../superpowers/specs/2026-10-16-a679-hour-coded-series-design.md) retains the
decisions and their earlier alternatives. No simultaneous-box reservation guarantee
or conversion of old fiscal records is part of this change. (2026-10-22: A947 slice 4a replaced
the hour names with five-symbol UTC-minute names, the recent-setup question with a 30-second
check against a second clock, and dropped the installation code from the sheet; see the
[A947 design](../superpowers/specs/2026-10-21-a947-two-box-failover-design.md) §6.5 and §6.7.)

- **A795, owner decisions 2026-10-18 (design §9, Q1–Q3).** Replacing the AEAT certificate needs the
  existing `system.manage` (managers and admins); no new permission. Warnings go by type, in
  calendar days left: a company seal turns amber at 90 and red at 30, a representative certificate
  at 60 and 14 (`CERTIFICATE_THRESHOLDS`, `packages/fiscal-verifactu/src/certificate-dates.ts`). The
  box emails every active person holding `system.manage` who has an email address, at most once per
  person and stage. Receipt: [plan §1](../superpowers/plans/2026-10-18-a795-aeat-certificate-after-setup.md).

- **A845 (#1895), owner decision 2026-10-17: cancelling an invoiced bill checks the permission first**, as
  the refund and unpaid-departure routes do: "not permitted" (with the PIN checked and
  counted) comes before any payment refusal.
  Close without paying checks this when a card is at the reader, a payment on account is held
  or a card refund is in progress (`apps/server/src/cancel-invoiced-order.test.ts`,
  `close-without-paying-cancel.test.ts` and `close-without-paying-waiting.test.ts`).

- **A741, owner decision 2026-10-15: one large-bill limit of €3,000** (#1774). A sale of exactly
  €3,000.00 is accepted and one of €3,000.01 refused (`simplifiedInvoiceLimit`,
  `packages/fiscal-verifactu/src/backend.ts`), inside the 3,010.00 that `@waitron/verifactu`'s
  validator applies. The till asks whether a large bill is for different people at the server's
  limit, and asks no full-invoice question and draws no Full invoice button while the server sends
  `fullInvoices: false`.
- **A696, owner decision 2026-10-15: “A — Venue's time zone”.** Every new invoice date and
  record offset, ordinary receipt and till use the saved venue zone, including DST, independently
  of the process zone. Old records, including their dates, offsets and hashes, stay unchanged.
  Receipt: `~/waitron-campaign-e/questions.md`, **WATCHER 2026-10-15 ~05:12**, “OWNER ANSWER
  to A696 question 1”; [spec decision](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-15-a696-invoice-time-zone-design.md#owner-decision-recorded-2026-10-15-the-venues-saved-time-zone).
  That answer alone grants no repair permission or build approval; the later 17:20 scope
  decision is recorded below. A696 stays open and A444 stays separate. (2026-11-12: A444 is
  closed by the creation-date decision above.)
- **A2820, owner 2027-01-02: the time zone repair page is withdrawn, with nothing in its place.** The zone is set at setup and never changes, so only a damaged database could need it. Such a box doesn't start, and the venue restores a backup.
  The start is the only check; payments and invoices don't ask again. Replaces the repair in the next two entries; part 10 of the [design](../superpowers/specs/2027-01-02-a2820-simpler-opening-hours-design.md) builds it.
- **A696, owner decision 2026-10-15 17:20: include restricted guided zone repair.** Only an
  invalid or missing saved zone is eligible. A manager confirms the named zone, the captured
  payment resumes without another charge, and new issuance uses the recovery instant and its
  venue offset. Keep the capture instant and settled replay facts; valid-to-valid settings locks
  stay in force. Receipt: `~/waitron-campaign-e/questions.md`, **WATCHER 17:20**, answer to
  A696 question 2. The [exact design](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-15-a696-guided-zone-repair-design.md)
  awaits owner approval before planning or building; the scope answer does not approve its
  proposed permission or repair mechanism.
- **A696, owner supersession 2026-10-15 ~22:25, recorded here 2026-10-20:** validate the saved
  zone at startup and every writer; stop trading before any sale, payment or invoice under a bad
  zone. A manager/admin confirms only a missing/invalid zone using existing `venue.configure`,
  one handled incident and no new table. Valid-zone changes keep all settings locks. This replaces
  the 17:20 post-capture repair direction above: drop its captured-payment failure state, resume
  action and historical-reporting consequence. Keep mid-payment recovery only if a supported live
  invalidation path is evidenced. Receipt:
  `~/waitron-campaign-e/questions.md`, **OWNER 2026-10-15 ~22:25**.
  The [startup redesign](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-20-a696-startup-zone-validation-design.md)
  passed requirements review.

- **Reply matching (owner, 2026-10-06).** Line N of AEAT's reply is paired with record N of the envío, and is
applied only when its reference holds that record's id, names the invoice (issuer NIF, number, date)
the record was sent as, and names no operation (`Operacion.TipoOperacion`) other than the one sent;
a line with no operation is not refused for that.

- **Records that need a person's decision (owner, 2026-10-12, PR #1596).** A 3000 conflict is
  refused and holds nothing; a cancellation of a refused original is set aside (`retenido`) with a
  filing case of its own and holds nothing; a record accepted with errors opens a filing case
  unless AEAT exempts its code (2004, 2009).
- **Decided (owner, 2026-10-02): a whole-invoice credit copies the invoice's own VAT split,
  negated** (`recordCorrection`'s `wholeInvoice`, `packages/core/src/record-correction.ts`).
  Worked out from the lines, as a partial correction still is, a 0.55 dish at 21% invoiced
  0.45 + 0.10 reverses to -0.45 - 0.09 (measured 2026-10-02); copied, it is -0.45 - 0.10.
- **Over-limit invoices (A261-2c, #1285; owner decision, 2026-10-06).** Non-fiscal placement
  accepts an over-limit order; collection refuses the over-limit invoice without taking money.
- **What a legal-name change leaves reading the current name (A494, 2026-10-11).** On a venue with
  no tax regime, a reprinted receipt and an emailed invoice show the current name, since none is
  stored with them (`apps/server/src/receipt-print.ts`, `apps/server/src/invoice-document.ts`). The
  card payment slip, the Modelo 303 export and the till's start-up read the current name.
- **Full invoices by email or on A4: the owner's answers in place of the asesor's (2026-10-07, A231d's
  plan Task 0.1, so A231p could be built).** The owner dropped the enablement prerequisites on
  2026-10-27 (A948 above); the asesor is still asked to confirm these as [Q44](../compliance/asesor-questions.md#q44-sending-a-full-invoice-as-a-pdf-by-email-or-on-a4--the-owners-interim-answers-added-2026-10-07):
  1. A PDF emailed after a paper original, or paper after an emailed original, is a «duplicado» and is marked so.
  2. Consent to email: staff ask the customer and record the answer on the till. The customer does not sign or confirm anything themselves.
     **Gap found 2026-10-09 (A448):** for a consumer, TRLGDCU art. 63.3 requires the request for consent to «precisar la forma en la que se procederá a recibir la factura electrónica, así como la posibilidad de que el destinatario que haya dado su consentimiento pueda revocarlo y la forma en la que podrá realizarse dicha revocación». The till's question must say both.
     _2026-10-12: for the product this answer is superseded. The owner removed the consent step on
     2026-10-09 ("We don't need customer consent to send them an email; just giving us the email
     address is sufficient."), and A231q's tasks C1a and C1b removed it.
     A448 keeps the
     legal question open._
  3. Keeping: the same as a printed F1 — the invoice's database record. No copy of the PDF file is stored. The reconciled plan drops the proposed delivered-PDF table and keeps delivery metadata only.
  4. An unsigned PDF is a valid original for a business customer before the [business regime](#when-the-business-e-invoicing-regime-starts) applies, carrying the same QR and legend as paper. Receipts, each found word for word in the source fetched 2026-10-07: RD 1619/2012 art. 8.4, «se presumirá acreditada cuando se haya expedido utilizando un sistema o programa informático en conformidad con los requisitos»; DGT binding ruling V2891-18 (08/11/2018), an emailed PDF «con independencia de que no haya sido firmada digitalmente por el emisor de la misma, tendrá la calificación de factura electrónica»; AEAT's Veri*Factu FAQ, the QR on a PDF «no tendrá especialidades respecto de la que corresponde a la emisión en papel».
  5. A retry after a failed or uncertain send is still the original.
- **Office printers are sent pages Waitron draws itself, rather than through CUPS** (owner, 2026-10-03,
  A231d's decision 10): PDF when the printer lists it, else PWG Raster, else Apple Raster
  (`apps/print-agent/src/ipp-capabilities.ts`). The measurements behind it are in the
  [design](../superpowers/specs/2026-10-03-invoice-pdf-email-and-office-printing-design.md). Office
  printing reverses the 2026-09-09 provisioning design's "raw ESC/POS only" decision.

**Update, 2026-10-12 (W41s-4 key authority):** the owner selected the current node key alone
with permanent attribution to its authentication event. Internal qualification now checks the
real verifier before the lock and rechecks it in the write transaction. Signed consumption and
approval bind `{kind:"recovery-key",nodeId,eventId}`; normal administrator actions retain person
attribution.

**2026-10-14, approved hook-contract checks:** the owner approved exactly the seven groups in
[the supplemental request](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-14-w41s4-hook-contract-assertion-approval.md).

**2026-10-14 setup-check approval:** both exact setup-check changes are approved and applied.
[Exact proposals and retained checks](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-14-w41s4-setup-check-approval.md).
[Host checks and demo decision](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-14-w41s4-host-check-and-demo-decision.md).

### W41s-4 recovery-key label, 2026-10-13

The owner's 18:00 naming override replaces the random 16-character label with the UTC issue
date and four characters from an alphabet without 0/O, 1/I/L, 2/Z, 5/S, 6/G or 8/B pairs. The
stored spelling is `2026-10-15 · K7QF`; the handover shows `Recovery key 15 Oct 2026 · K7QF`
or `Clave de recuperación 15 oct 2026 · K7QF`. Switching language keeps the stored spelling
and secret. A replacement redraws a code matching the current key's name inside the same
transaction that replaces the verifier. The short name does not promise uniqueness across
all historical papers and never authenticates an operation.

### W41s-4 adoption boundary checkpoint, 2026-10-14

An adoption file cannot carry the live authentication that an allocated standby needs. When an
independently prepared module owns series at activation, the public adopter refuses before its
first local write, and the setup route returns `409 module.operation_invalid` (since 2026-11-12,
`409 mirror.standby_series_unsupported`). The pending worker
logs that refusal and keeps the complete adoption file. A booted pending mirror returns only its
pending status, with no ambient viewer session, sealed node key or selling identity created by
that step. A disabled allocation module does not prevent adoption.

**Review clarification, 2026-10-14:** the defaults now select allocated hooks, so a fiscal
standby's public adoption deliberately refuses rather than completing. No shipped caller supplies
fresh establishment authority and the primary's venue copy together. This is the missing-allocation
refusal allowed by spec §9.4, not a completed join journey. The open backlog entry carries the
remaining copy and authentication work. A primary reservation remains consumed/reserved even if
its empty spare cannot finish adoption.
_2026-11-14 (A947 3b-F):_ the adoption refusal above is gone; a join writes nothing fiscal, and the
activation writes the spare's dormant setup first.

- **A deposit's refusal, once the table's ticket took it off, says only what failed (A1885
  decision D3 (a): the plan's recommendation, which the watcher found sound on 2026-12-06).** The
  till's `advance.taken_off_final_invoice` words no longer send staff anywhere: they say the
  bill took the deposit off, or is not fully paid yet. This
  replaces the owner's "Reopen the bill, then refund it." of 2026-11-25 under the owner's newer
  rule that a refusal says what failed and stops there; Reopen bill stays a button.
  [Plan §3.5–3.6](../superpowers/plans/2026-12-05-a1885-deposit-corrective.md)
- **A1885 Route A: a deposit the table's ticket took off goes back through that ticket (owner and
  watcher, 2026-12-06).** DA6, the owner (10:36): "we should still be able to give money back on a
  paid advance as long as it's not applied to a bill. Once it's applied to a bill, let's lock it and
  then you only use the new functionality." So a deposit no ticket has taken off keeps Give money
  back and Correct invoice on its own ticket, and one a ticket has taken off is refused there. (Since
  A2327, the watcher, 2026-12-24, only once that ticket is paid or while its bill is left unpaid: otherwise,
  Refund on the deposit corrects both, by section 2.5 of the
  [8 December refund design](../superpowers/specs/2026-12-08-one-refund-window-design.md).) The
  watcher cleared the rest (10:18): DA1 (a), a full invoice of the deposit backed out by an R4,
  reason "other"; DA2 (a), every deposit on the ticket backed out together; DA3 (a), the restated
  ticket's amount line as the adviser email draws it; DA4, no table of back-outs: a back-out is
  read from the ticket's own filed correctives; DA5 (a), a 0.00 second press filed; DA7 (a), a
  deposit's payment used only once the ticket's own payments hold nothing outside the correction,
  in the order the ticket took them off; DA8 (a), PR 0 (AEAT's test service) beside PR 1. The
  owner dropped the two-step path (12:15). No "released" reading was built (the watcher's change 5,
  11:15, applied 12:15: only if a cancel could reach it): besides Reopen bill's credit, which frees
  the deposit for the reopened bill, the one whole credit of a ticket that took a deposit off,
  cancelling a placed Counter order, is refused while the deposit holds money.
  [Plan §3, §5, §11](../superpowers/plans/2026-12-06-a1885-route-a.md)
- **A booking's deposit is used by adding it to a bill, not by a Complete button (owner,
  2026-12-21 16:48).** The owner: "not the complete button, a deposit is used by adding it to a
  bill, not by pressing complete". So a Booked or Seated booking becomes Completed by itself when a
  bill takes its payment off and none of its other payments is still waiting
  (`packages/bookings/src/payments-seat.ts`, `usedOnBill`); no Complete button was built for it.
  A payment still waiting, whatever the booking's status, has Refund…, which gives the whole of
  what is left back and files its corrective. On the Dashboard, choose the drawer you took the money
  from or Outside Waitron if no drawer paid it out.
  [Piece 5 plan, "Piece 5a-ii as cleared"](../superpowers/plans/2026-12-05-adviser-advances-piece5.md#piece-5a-ii-as-cleared-21-december-2026)
- **`packages/fiscal-verifactu` restates rules the validator owns** — Exporting the patterns from the library instead was DEFERRED on purpose (owner, 2026-09-12).
  Revisit when something else needs those patterns.
  [Detail](fiscal.md#packagesfiscal-verifactu-restates-rules-the-validator-owns)
- **A product has one price whether it is eaten here or taken away (owner, 2026-11-14, A1522).** The design's words: "The price includes VAT, so a takeaway sale leaves the venue less after VAT … There is no separate takeaway price."

## W41s-6 pack-download checkpoint (2026-10-14)

Follow the [offline restore procedure](../developers/offline-fiscal-restore.md) for the outside
mounts and operator steps. Task 11 still owns the complete operational exercise; these checks
did not test physical power loss, a physical printer or remote incident storage.

## Still open after W41s-3 (#1289): one reply can open up to 1,000 filing cases

A refusal
that applies to every later record (one about the taxpayer's identity, say) opens one case per
record in that reply (`MAX_REGISTROS_POR_ENVIO`), and later replies open more.
The successor probes are finished: W41s-1c's [receipt](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#successor-receipt-2026-10-12-w41s-1c-both-probes-re-run-with-fresh-chains)
records warning-free `Correcto` successors after a 3000 refusal and after an unsent
cancellation, and a 3000 answer to an exact re-send. The holds after a 3000 conflict and behind a
cancellation of a refused invoice were dropped on 2026-10-12 (owner).
[W41s detail](#w41s-fiscal-prevention-and-offline-recovery--design-and-revised-plan-approved-2026-10-04)

## Re-examine the hold behind an unknown outcome once AEAT's developer channel answers

**Re-examine the hold behind an unknown outcome once AEAT's developer channel answers** — OPEN
(owner 2026-10-06; the owner's view, 2026-11-18). The owner kept the hold for now (it landed with
W41s-3c, #1304) and asked to revisit it when the asesor answers Q37 and its siblings
([questions](../compliance/asesor-questions.md)): drop the hold, keep it, or add the overtaking case
to the W41s-1b probe first. The W41s-1b probes have since run without an overtaking case; their
results are in [W41s-1c's
receipt](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#successor-receipt-2026-10-12-w41s-1c-both-probes-re-run-with-fresh-chains).
The decision is put to the asesor as
[Q47](../compliance/asesor-questions.md#q47-keeping-a-chains-later-records-unsent-added-2026-10-12)
(S19 in the short list). The owner's view (owner, 2026-11-18; the adviser is still to confirm the
details; question 11 of the [19 November sheet](../compliance/2026-11-19-adviser-meeting.md)): "we
should ask on the AEAT developer's channel, but given that they already accept invoices 2-999 when
invoice 1 in the chain has been rejected, it seems that we don't need to hold anything back."
Nothing changes until AEAT's developer channel answers. The holds after a 3000 conflict and behind a
cancellation of a refused invoice were dropped on 2026-10-12 (owner). [W41s
detail](#w41s-fiscal-prevention-and-offline-recovery--design-and-revised-plan-approved-2026-10-04)

## A940. Waitron's declaración responsable — design approved 2026-10-22; slice 1 landed 2026-10-23 (#2000).

The producer's statement that a version meets the Veri\*Factu rules, one per release,
readable on every terminal and before installation (compliance plan Step 8). The
[design](../superpowers/specs/2026-10-21-a940-declaracion-responsable-design.md) drafts the text
from AEAT's worked example, makes `pnpm release prepare` land each version's copy in a pull
request and `pnpm release tag` tag it, adds About Waitron to the dashboard, the till's More menu,
an ⓘ corner and the setup wizard, serves it at `/legal/declaration` before setup, on the
plain-HTTP page and on the recovery page, attaches it to each GitHub Release, and gives the
`@waitron/verifactu` library its own declaration. The owner answered all four questions on
2026-10-21: he is the producer (his name, NIF and publishable postal address were supplied by
2026-11-04 and are public); e) = «S» for this version and f) = «N»; item d) is the draft sent to the asesor as
Q53, pending their answer; production boxes run releases only. The owner approved the second revision on 2026-10-22 (about 02:45) and chose
A993's offline behaviour (about 02:55); the third revision folds those answers in. Slice 1,
built from its [plan](../superpowers/plans/2026-10-22-a940-1-software-identity.md), landed on
2026-10-23 (pull request #2000): every record kind's software block, built in
`buildSistemaInformatico` (`packages/fiscal-verifactu/src/backend.ts`), names "Waitron", the
build's version (`0.0.0-dev`, plus the build's commit on a published build; since slice 4's first
pull request a bundle built with a release version names that version) instead of `0.0.0`,
and `TipoUsoPosibleMultiOT = N`. Two test checks
changed with it: the Spanish practice sales were re-recorded (only their software block moved),
and the pinned digest of the shipped XML in `apps/server/src/full-comp.fiscal-identity.test.ts`
changed (the owner accepted it on 2026-10-23). [Task 8](../superpowers/plans/2026-10-22-a940-1-software-identity.md),
rewritten on 2026-11-06 for the owner's answers of 4 and 6 November, has landed. The name, tax number and
postal address are public; they are three settings named for the software's producer
(`WAITRON_PRODUCER_NAME`, `WAITRON_PRODUCER_TAX_ID`, `WAITRON_PRODUCER_ADDRESS`), carried by each
official image from repository secrets of the same names and never committed, so a fork builds with
its own. A production start with none refuses (`sif.producer_unset`); since A940 slice 4, a bundle
built without a release version refuses earlier, with `server.unreleased_build`, and a release image
cannot be built without them; a partly set or malformed value refuses in every environment; and a production start
whose open chain was made under another tax number refuses (`sif.producer_changed`) unless the
checked upgrade's note names the change, and then opens a new installation
([decisions](#a993-a-change-of-producer-opens-a-new-installation-owner-and-watcher-2026-11-06-to-2026-11-24)).
The three secrets hold placeholder values for now (owner, 2026-11-08; `gh secret list` showed all three set that day); replace them, with
`gh secret set --env-file ~/waitron-campaign-shared/private/producer-identity.env --app actions --repo clintongormley/waitron`,
before any box starts in production, because a later change opens a new fiscal installation on each production box.
Every full run's publish job fails while any is missing. Once an image carrying a placeholder is published, replacing its tax number also needs `WAITRON_PRODUCER_CHANGE_ALLOWED` set to the new number. The publish job runs on every full run (the nightly, a
manual run on `main`, a `v*` tag), so a changed name or address reaches boxes as they update, but a
changed tax number fails the publish unless the repository variable
`WAITRON_PRODUCER_CHANGE_ALLOWED` holds it. Watch the first nightly or manual publish:
the job builds with `load: true`, checks the three values inside the image and runs the server's
own producer check there, then pushes from the builder's cache, and that sequence has never run on GitHub's runners. The real-fork test (the
plan's 8g Step 5) is still to do.
Slice 2 landed (#2820, #2827 and #2836; [plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-11-a940-2-release-declaration.md)): the text, its renderer, the A4 PDF's renderer, the package's `declaration` command (`show`, `write`, `check`), and `pnpm release prepare` and `pnpm release tag` with their [runbook](../operations/release.md). Both release commands run since the release-blocker line in `packages/fiscal-verifactu/declarations/template.md` was deleted on 22 November; version 0.1.0's item d) is Q53's draft (owner: "Just put in whatever we have for now, we can update it later"). Slice 3 landed (#2861, #2874, #2916, #2974; [plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-11-a940-3-in-app-declaration.md)): every box answers `/legal/declaration` (and `.pdf`, `.txt`) and `/legal/about` on every listener, and says it has none when its image carries none; every terminal opens it — the dashboard, the till, a kitchen screen, the till's sign-in and join screens and the setup wizard — and the guide's About Waitron page says where. Slice 4 landed (#2987, #3001, #3014; [plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-a940-4-release-image.md)): a `v1.2.3` tag on `main` publishes an image whose records say `1.2.3` and which holds that version's declaration in `/app/declaration/`, checked inside the built image with `node /app/server.js check-release 1.2.3`; CI refuses a tag that is not on `main`, is not a release version, whose declaration is missing, blocked or disagrees with the code, or whose version is already published; a `release` job attaches `waitron-1.2.3-declaration.pdf` and `.txt`, copied out of the published image, to the GitHub Release; `waitron.sh install v1.2.3` pulls the published images; a production start of a bundle built without a release version stops on the recovery page with `server.unreleased_build` ("This box is running a test build."), while a start from source is not refused; and a root guard (`scripts/released-declarations.mjs`) fails when a released version's declaration changes or its tag is missing. So an official image refuses a production start unless it was built from a release tag (a start from source is not refused). **Open point for the owner.** The recovery page says a test build cannot run in production. Its only button retries the same build. Installing a release from this page would require a way to install without a terminal (B3’s installer or A950’s upgrades). Slice 5 landed (#3051; [plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-13-a940-5-kept-declarations.md)): a box that starts selling keeps the declaration of the release it runs in the venue database, and the declaration page every About screen opens lists each earlier version it has kept under «Versiones anteriores», each opening that version's text. Slice 6's library half landed (waitron-io/verifactu#152); a library release that carries its own declaration, and item d) saying so again, remain (no version published so far has one).
Still needed from outside, for the next version's declaration: the asesor's answer to Q53, now question 9 of the
[19 November adviser sheet](../compliance/2026-11-19-adviser-meeting.md); the owner's answers
of 18 November leave items d) and f) to be confirmed. The
owner's address is settled: supplied on 2026-11-04, it travels with the other two.

**Parked until a live release is near** (owner, 2026-11-26 19:39: "nothing is going to happen there until we're ready to release a live version"). No lane holds it. When it is picked up:
- Everything on Waitron's side is built but one small PR: depend on the first `@waitron/verifactu` release that carries a declaration and make `pnpm release prepare` refuse a library with none, per [the plan](../superpowers/plans/2026-11-14-a940-6-library-declaration.md). That release waits for the asesor's Q53 answer (owner, 2026-11-22 13:12: "that release is public - let's wait on doing that declaration"); 0.3.0 was published without one (owner, 2026-12-09: "publish without a declaration, like we did for 0.2.1"). Before that release's tag is cut, a verifactu PR puts back what waitron-io/verifactu#177 took out (the declaration steps and write permission in `release.yml`, and `DECLARACION-RESPONSABLE.md` in `package.json`'s `files`) and removes the template's release-blocker line; a tag pushed without it publishes no declaration. The owner or the watcher cuts the tag; verifactu's four release settings are set (20 Nov).
- Before the release, the declaration template (`packages/fiscal-verifactu/declarations/template.md`) still mentions a standby server; make it say what is true at that release.
- The owner's rules: a declaration only when a version is released, one per version, published before that version is used and kept with the release (2026-10-21); the wording is the owner's to approve.

Task 8 landed: the producer's name, tax number and postal address are three public settings each official image carries from repository secrets, never committed; a production start refuses without them. The three secrets hold placeholder values for now (owner, 2026-11-08); replace them (`gh secret set --env-file ~/waitron-campaign-shared/private/producer-identity.env --app actions --repo clintongormley/waitron`) before any box starts in production, because a later change opens a new fiscal installation on each production box ([runbook](../operations/release.md#when-the-producer-or-the-system-code-changes)); every full run's publish job fails while any is missing; once an image carrying a placeholder is published, the publish job also refuses the real tax number unless the repository variable `WAITRON_PRODUCER_CHANGE_ALLOWED` holds it; watch the first nightly or manual publish (its load-then-push build had not run on GitHub before). Slice 2 landed (#2820, #2827 and #2836): the text, its renderer, the A4 PDF's renderer, the package's `declaration` command, and `pnpm release prepare` and `pnpm release tag` with their [runbook](../operations/release.md). Both release commands run since the template's release-blocker line was deleted on 22 November; version 0.1.0's item d) is Q53's draft (owner: [plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-11-a940-3-in-app-declaration.md)): every box, in every state and on every listener, answers `/legal/declaration` (and `.pdf`, `.txt`) and `/legal/about`, and says it has no declaration when its image carries none; every terminal opens it: the dashboard's account menu and sign-in screen open About Waitron; on the till, More holds About Waitron just above Log out, and a kitchen screen's corner, the till's sign-in and join screens and the setup wizard have an ⓘ that opens it; the guide's About Waitron page says where to find it. [plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-a940-4-release-image.md)): a `v1.2.3` tag on `main` publishes an image whose records say `1.2.3` and which carries that version's declaration; CI refuses a tag off `main`, a bad version, a missing, blocked or disagreeing declaration, or a version already published; the GitHub Release gets the declaration's PDF and text from the published image; `waitron.sh install v1.2.3` pulls it; a production start on a bundle that is not a release refuses `server.unreleased_build`; a root guard fails when a released declaration changes or its tag is missing. [plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-13-a940-5-kept-declarations.md)): a box that starts selling keeps its release's declaration in the venue database, and the declaration page lists each earlier version kept under «Versiones anteriores». Slice 6's library half landed (waitron-io/verifactu#152; [plan](../superpowers/plans/2026-11-14-a940-6-library-declaration.md)): the text of the library's own declaration is drafted, and AEAT's demand service is removed. 0.3.0 and 0.4.0 were published without a declaration, and Waitron uses 0.4.0 (A2415). Still open: a library release that carries one, which waits for the asesor's Q53 answer and for #177's declaration steps to be put back; then Waitron moves to it, item d) says again that the library has its own declaration, and `pnpm release prepare` refuses a library with no declaration. Still needed from outside, for the next version's declaration: the asesor's answer to Q53, now question 9 of the [19 November adviser sheet](../compliance/2026-11-19-adviser-meeting.md); the owner's answers of 18 November leave items d) and f) to be confirmed. The owner's publishable address is settled (supplied 2026-11-04; it travels with the other two).

## Retire the historical allocation formats from `fiscal-verifactu`

_2027-01-02: the owner said "remove". It is part 5 of [A2824](../superpowers/specs/2027-01-02-a2824-checks-that-never-say-no-design.md#5-the-old-ways-of-naming-an-installation)._

Signed paper, Cloud receipts and emergency names are still read by historical code: the activation
check (`packages/fiscal-verifactu/src/allocation-envelope.ts`, its Cloud branch importing
`cloud-evidence.ts`) and the historical setup
contribution (`initial-setup.ts`, spread into production by `hour-configuration.ts`). Removing the
formats changes activation and the remaining assertions of several tests (among them
`hour-configuration.test.ts`, `backup-verification-history.test.ts`,
`paper-register-history.test.ts`, and the server's `retired-first-setup-routes.test.ts` and
`hour-restore-retired-inputs.test.ts`), so it is its own fiscal change for the owner to land. Left
by A1189 (2026-10-29), which removed the server's unused registry client and report journal.
A2771 (2027-01-01) deleted the code that prepared an emergency name. Only tests now draw one:
`drawEmergencyIdentity`, `encodeEmergencyIdentity` and the emergency branches in
`allocation-envelope.ts` and `allocation-operation.ts` are still to remove, with the export of
`drawEmergencyIdentity` in `index.ts`. `reserved-series.ts` keeps invoice series codes short to
leave room for the old 27-character name; whether that limit can change is a separate question.
`backup-verification-history.ts` still checks stored rows that carry such a name.

## Rename the `hour-*` names to minute names

Left by A947 slice 4a, which made every
installation code a UTC minute but kept the `packages/fiscal-verifactu/src/hour-*.ts` file names,
their identifiers, the `source: "hour"` label the allocations carry, and test titles that still
say "hour" for what is now a minute (for example "same-hour code", "burns the entire hour"). Before go-live it needs
no compatibility code: until then any installation may be reset (CLAUDE.md §3).

## Probe a replacement R5 "S" for a refused receipt, with the real day as its date of operation and after the refused original's date has passed, on AEAT's test service (go-live; watcher, 2026-11-14 18:22)

**Probe a replacement R5 "S" for a refused receipt, with the real day as its date of operation and after the refused original's date has passed, on AEAT's test service (go-live; watcher, 2026-11-14 18:22).** Run
before the first real R5 'S': a simplified invoice refused for a future date (`1112`), then a
replacement R5 "S" naming it with rectified amounts 0.00 / 0.00, sent with the real day as its date
of operation, and sent once the original's date has passed. It needs a `live-aeat` mode in the `verifactu` repo, which needs the owner's approval, by
A985's precedent. Left open by Q37-FIX. The other cases this probe listed have run, each answered
`Correcto`: run 46070947073 (A1619 PR 2, 2026-11-28) sent the R5 "S", with no date of operation,
while the receipt's date was still in the future, alone and after a refund; run 46607297856
(A1715, 2026-12-01, mode `refused-reissue-repair`) sent an R4 "S" replacing a refused full invoice,
naming the same customer, and an R5 "S" replacing a refused credit (not a receipt), both while the
refused records' date was still in the future, in two cases, the second with the real day
(yesterday) as their date of operation ([recorded](../superpowers/plans/2026-11-28-full-invoice-for-a-receipt.md)).

## A1407. A full invoice AEAT refused for a future date is put right by a replacement R4, built 2026-11-15 and switched on 2026-12-01

**A1407. A full invoice AEAT refused for a future date is put right by a replacement R4, built 2026-11-15 and switched on 2026-12-01.** The writer and the case dialog's **Send the replacement** (under its **Fix** heading) file an R4 "S" naming the same customer and the day the sale really happened (`FULL_INVOICE_REPLACEMENT_ON` in `packages/fiscal-verifactu/src/put-right.ts`, switched on by the owner, 2026-12-01: "Switch on + ask adviser (Recommended)"). AEAT's test service accepted such an R4 "S" in verifactu run 46607297856 (A1715). Find a bill names it a replacement corrective invoice, and the case dialog's Spanish button reads **Enviar la factura rectificativa**. Since A1770 (owner, 2026-12-01: "Email it like a full invoice") the replacement is delivered like any corrective full invoice from Find a bill (office printer, email, delivery tracking and alerts), and since A1770 PR 2 **Send the replacement** emails it by itself when the box can send email and the refused invoice went by email — or, if a corrective invoice was filed against it, the newest one did — to that same address, and its message says whether it is being emailed (since A2011 part 3a a receipt's replacement is emailed too, to an address the receipt or a copy of it was emailed to, with its own message when it is being emailed; since A2011 part 3l the replacement of a printed receipt or full invoice prints by itself, unless the receipt was also emailed or the invoice's newest corrective went by email, and the message says it was sent to the printer; a replacement of either kind that is neither emailed nor printed is recorded as undelivered, so the alert lists it until it is printed or emailed; a receipt's replacement filed before the receipt is made a full invoice leaves the alert then, as the full invoice's credit cancels it, and one filed afterwards stays). Whether the R4 "S" and R5 "S" replacements are the right documents is question 17 of the [19 November sheet](../compliance/2026-11-19-adviser-meeting.md), added 2026-12-01. `computeVatReturn` counts a refused full invoice in its issue date's period unless it is replaced before that period ends. Since A1619 PR 2 the writer also takes the R4 of a full invoice that already holds a corrective by differences (an R1), at the invoice's whole amount, the R1 still counting. Since A1642 PR 4 a give-back that leaves a full invoice above zero files an R1 "S" instead; the date fix of an invoice holding one files the R4 "S" at the original's figures with 0.00 base and 0.00 VAT rectified, and a later give-back files an R1 "I" naming the R4, as for a receipt (the "replaces a full invoice a give-back restated" case in `packages/fiscal-verifactu/src/record-remedy-replacement.test.ts`). AEAT's test service has run that sequence for a receipt only (verifactu run 47515572009, case J). A simplified invoice refused for a future date is put right from the case dialog with a replacement R5 (Q37-FIX); the credit that cancelled a receipt made a full invoice only once AEAT holds that receipt and that full invoice (plan PR 6b). Since A1420 PR 2, refusals for a future date (`1112`) no longer hold the rest of a chain; a record refused for a future date should get its corrective at once, naming the refused invoice, which AEAT's developer FAQ §17 says resolves it (case 2.a) and AEAT's test service accepted for an R1 (verifactu run 37286368370). Clocks running behind are not listed for the owner. The invoices to correct are those AEAT refuses as dated in the future (`1112`); a wrong date AEAT accepts is not corrected (owner, 2026-11-10; A1420 D8; kept by the owner on 2026-11-18 over the date-corrective plan of question 8 of the [19 November sheet](../compliance/2026-11-19-adviser-meeting.md)). Such a corrective goes in a corrective series apart from the tickets (owner, 2026-11-18), and when it moves VAT into or out of a period that has ended, that goes on the corrections workbook of the period it is made in (the VAT return screen's **Download corrections (XLSX)**). An enabled remedy takes the start gate first (A1420 R7). AEAT's `TimestampPresentacion` is read but not stored: kept with each record, it would prove the real time of most sales, and that part needs a column. Read, not run. [Findings](../compliance/research/2026-11-06-adviser-clock.md)

## A €42.00 bill can end at €84.00 at AEAT with no button to put it right

Left open by A2572 (28 December 2026); tried with a pretend AEAT. A receipt of €42.00 is accepted. It is made
a full invoice, which files a credit of -€42.00 for the receipt and an invoice of €42.00. AEAT refuses the
credit as dated in the future (`1112`) and the invoice for the customer's number (`1239`), so it holds €42.00.
**Change customer** then files a credit for that invoice and a new invoice of €42.00 to the right customer.
AEAT accepts the new invoice and refuses the credit, which names the wrong number. It holds €84.00.

Only the receipt's credit, issued again, would make it €42.00. Fiscal filing offers that once AEAT holds both
the receipt and the invoice made from it (`receiptAndInvoiceHeld`, `packages/fiscal-verifactu/src/put-right.ts`),
and it never takes an invoice with a wrong number. The three cases and their alerts stay open.

Both papers carry one clock reading, so a date in the future normally refuses both for the same reason, and
the sum is then right after the change. Which code AEAT gives an invoice with both faults is not known.

## A bill's own replacement that AEAT refuses again for a future date has no fix

When AEAT refuses a bill for a future date, its replacement can be refused for the same reason.
Fiscal filing offers nothing for that second refusal. It takes the box's clock being wrong twice,
and it needs a change to the database rule `sales_corrects_an_invoice`, which refuses a correction
of a correction.

A refused correction, unlike a bill's replacement, is issued again by the box itself
(`apps/server/src/refused-correction-job.ts`), or by an administrator from Fiscal filing. AEAT's
test service accepted those records in verifactu run 51319488018. Whether they are the right
documents is question 17 of the [19 November sheet](../compliance/2026-11-19-adviser-meeting.md).
