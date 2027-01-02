# One refund window: fix the bill, then balance the money

Status: approved by the owner, 8 December 2026 (model, drawings and this text). Written for the builders (lanes F, N and
whoever the watcher picks) and for the plan reader. Amended by the owner on 14 December 2026 (O19): a
reopened bill takes payments and refunds, and closes by itself. Frames 2 and 2b's drawings predate
O19 and are redrawn (§4).

Drawings (never committed): `~/waitron-campaign-shared/mockups/2026-12-08-one-refund-window/`.
`html/` holds the pages, `base.css`, `frame.js` and `shoot.mjs` (`node shoot.mjs [prefix…]` retakes
them); the PNGs are `<frame>-<en|es>-<390|1024>-<light|dark>.png`. The owner approved them on
8 December ("looks good", after removing frame 4's approval hint).

## 0. What the owner decided, 8 December 2026

The owner asked for a review of every way money goes back to a guest
(`docs/handoffs/2026-12-07-refund-process-review.md` in the main checkout, gitignored). It found
twelve paths with two refund windows, different permissions for the same refund, and dead ends.
The owner then set out one model:

> Bills/Receipts: a bill can be open or closed. While open, changes can be made to it: items can be
> added or removed, discounts can be added or removed, items and discounts can be moved to other
> bills. To reopen a bill we need to issue a corrective. […] When a receipt is printed or emailed or
> filed, then the bill is closed. Any further changes require another corrective.
>
> Payments: a bill can have zero or more payments. […] An overpaid bill can have one or more of three
> outcomes: a refund on a card, a refund in cash (which may go to the customer or may go to the tip
> jar, not recorded in Waitron), kept in Waitron as tip. An underpaid bill either requires payment,
> or it is left as unpaid, or it is reopened and a discount is added to match the payment and to
> close the bill. A payment can be refunded to a card (the whole amount or a partial amount), or in
> cash.
>
> First the bill is adjusted (ie opened, changed, then closed), then payments are either taken or
> refunded to balance. Payments can be reassigned to a new bill. […] An advance is a payment made in
> advance which doesn't specify the items received, but instead is just for an amount, and it has its
> own receipt/invoice. […] To refund all or part of an advance, it first needs to be removed from the
> bill it has been added to.

| # | Decision | The owner's words |
| --- | --- | --- |
| O1 | Staff **Reopen** a closed bill, make every change, then close it: **one corrective per reopening**. | "neater and has less churn" |
| O2 | A reopened bill **closes when its new receipt is printed or emailed, when it is paid, or at the day close**. Closing prints or emails. **Widened by O19 (14 Dec):** it also closes by itself. | "closing the bill should trigger printing or emailing. so i think 1 and 3 are really the same thing" |
| O3 | **One Reopen** replaces today's **Reopen bill** (split after printing) and **Cancel and refund**. Waitron picks the corrective at close. | "yes" |
| O4 | A **split** closes bill 1 by **substitution** and gives bill 2 a new receipt. A waiter may still empty bill 1, which takes it to zero. The adviser has the question (5 December email). | "yes. although the waiter could still do the second option […] We have already asked the adviser this - it is in the email" |
| O5 | **Anyone who can take payments can refund.** **Cash back for a card payment** has its own permission. | "possibly the ability to refund in cash when the payment was made on a card should be its own permission as […] this is a common way to steal money" |
| O6 | A **cash refund on a bill closed on an earlier day** also needs that cash permission. Same-day cash refunds stay open to anyone who takes payments. | "i like this" |
| O7 | **A PIN only when the person lacks the permission** and a holder approves; never "every time". | "no, the PIN only when somebody needs a manager to approve" |
| O8 | **Payments move between bills whole**, never divided. | "it is also a rare occurrence - i think it is ok to make them do two payments instead" |
| O9 | **Reopening a bill closed today** is open to anyone who takes payments; **reopening a bill closed on an earlier day** needs **Issue corrective receipts and invoices** (`sale.rectify`). | picker: "Same day open, earlier day needs it (Recommended)" |
| O10 | **Advances: keep them and correct them automatically** (the 2 December design's §7, lane F's PR 3). Staff never handle an advance's receipt. | picker: "A: build the correction (Recommended)" |
| O11 | **Receipts can be emailed**, not only full invoices. | "today we only email invoices, not receipts, i think, but there is no reason we shouldn't do so" |
| O12 | Every screen is drawn and described **so lanes do not invent layouts**. | "i want the designs nailed down so that lanes don't invent layouts" |
| O13 | Approach A (section 7): fix the bill first, then the money, as small pull requests that each delete what they replace. | "A" |
| O14 | **A refund may leave a closed bill owing.** "€10 back from what I paid" refunds money only; the receipt stays; the bill shows Still to pay. "€10 off the bill" is a Reopen. | "in the first case, the bill would be left owing and somebody else might have to pay the missing amount. i think this is correct and allowable. the receipt itself doesn't change, just how the bill has been paid. So allow it" |
| O15 | **Removing the charge of a dish already sent or served** moves from Refund payments to the **discount permissions** (Approve discounts). How a removal is stored does not change: "as a 100% discount" was this spec's gloss, not the owner's words (2026-12-09, lane L questions.md, WATCHER 2026-12-09 09:23). | picker: "Move it to the discount permissions" |
| O16 | **A refund keyed by hand on the separate card terminal** needs the cash permission, a holder's PIN only when the person lacks it. | picker: "Treat it like cash (Recommended)" |
| O17 | _2026-12-28. [A2403, PR 1](../plans/2026-12-26-f-a2403-cancel.md) supersedes this row and frame 6b. Cancel dish returns to the order. Only an emptied paid bill opens Refund immediately._ **Finish table's "Cancel and refund €X"** for unserved dishes on a paid bill stays one press, done as a Reopen: reopen, take the dishes off, close (print the corrected receipt, one corrective), then frame 4. _(2026-12-24, A2353: a bill worth less than its payments with their own receipts opens frame 4 first. The refund then closes it and files the corrections.)_ | picker: "One press, done as a Reopen (Recommended)" |
| O18 | **A full invoice splits as a receipt does** (O4): bill 1's invoice is corrected down to what stays on it, by substitution to the same customer (R4 "S" for a split alone, R1 "S" when an amount also changed); bill 2 gets a new full invoice or receipt. Emptying bill 1 still takes it to zero (R4 by differences). Added after approval, 8 December evening. | picker: "Same as tickets (Recommended)", to "Should full invoices work the same way as tickets?" |
| O19 | **A reopened bill takes payments and refunds, and closes by itself (14 December 2026).** Pay, Refund and Keep as tip work on a reopened bill as on any bill. Nobody closes it to move on: it closes, and its corrected receipt or invoice goes out, as soon as its money is right again (§2.3). Changing its customer closes it at once and issues the new invoice (_28 December 2026 (A2369): no longer; the new customer waits until the bill closes, §2.3_). Replaces §2.3's "an edit never closes a reopened bill" and "Pay is not offered while it is reopened", and §2.4's "Refund and Keep as tip appear only once it is closed". | On #6033, 14 Dec: "I don't understand. Why is everything refused if the bill is open? You make changes when the bill is open." Then: "Okay. First of all, surely payments should be allowed on a reopened bill, because and refunds. In fact, we add a dish which costs extra, so we have to pay for that, or we add a discount, so there's less money, so we have to return the money. My concern is that this is something the waiter shouldn't have to think about. They shouldn't have to think, oh, I need to close it, and then that will issue the corrective, and then we'll do the next step. It should be, oh, I'm reopening it and issuing it to a different client, done. And the closing and issuing of a new receipt or invoice happens automatically." |

Unchanged and relied on: corrections by substitution, naming the latest version, and to zero by
differences ([28 November design](2026-11-28-corrections-by-substitution-design.md) D1–D3, built by
A1642); a served dish taken off stays on as a discount of up to 100% (owner, 2 December); Keep as
tip takes card money only (owner, 7 December 20:45, built by #5501 and #5568) (replaced on 20 December 2026: Keep as tip takes cash too, see [§13 of the 2 December design](2026-12-02-overpaid-bills-simpler-design.md#13-keep-as-tip-on-every-bill-20-december-2026)); who may refund what
was overpaid during service (anyone who takes payments, no PIN: today's rule).

## 1. Why

Today the rules depend on where the bill is in its life, not on what the money is for. Staff meet
two refund windows ("Refund a payment" on the bill, "What is the refund for?" on the receipt) with
different steps and words, the same-looking "Refund €X" button asks for different permissions in
two places, and an overpaid bill whose only payment has its own receipt is a dead end.

**Goals.** One idea staff can hold: change the bill and settle the money, in either order; Waitron
closes it (O19). One window for money, reached the same way everywhere. Staff never choose a kind of
corrective and never see the word. No table stuck overnight.

**Not goals.** Dividing a payment between bills (O8). Vouchers or credit for next time. Recording
whether cash refunded went to the guest or the tip jar. Changing the 2 December day-close design
(its Overpaid bills list stays).

**Anti-goals (a failure even if it works).** A waiter needing to know what a corrective or an
advance is. A waiter needing to close a reopened bill before taking or giving back money (O19). A
refund window that changes the receipt. A change to a closed bill that files more than one
corrective per reopening (one exception, accepted by the owner on 14 Dec: §2.3's customer change). A screen
built from anything but the drawings below.

## 2. The model

### 2.1 Bills

- A bill is **open** or **closed**. It closes when its receipt is printed, emailed or filed (paid in
  full issues and files it; the day close files it).
- An **open** bill takes any change: add or remove dishes, add or remove discounts, move dishes or
  discounts to another bill. Nothing is filed until it closes.
  _2026-12-26 (A2369): a change by staff no longer closes a bill that has no receipt yet, even when it
  leaves nothing to pay. Staff close it with **Print receipt** or **Email receipt**, or the day
  close does. A payment, Refund or Keep as tip still closes it._
- A **closed** bill changes only through **Reopen**. A reopened bill is open again: every change
  above is allowed, and its earlier receipt stays as it was until the bill closes again.
- **Closing a reopened bill** (O2, O19) files exactly one document, chosen by Waitron, never by staff:

  | What the reopened bill holds when it closes | What Waitron files |
  | --- | --- |
  | the same lines and amounts as its latest receipt | nothing (**Close, no changes**) |
  | anything with a total above zero | a corrective **by substitution** naming the latest version (R5 "S"; R1 "S" for a full invoice), 28 Nov D1–D2 |
  | nothing (every line cancelled or moved off) | a corrective **to zero by differences** (28 Nov D3) |

  Dishes moved to another bill appear on that bill's own receipt when it closes (O4).
- A dish the kitchen made that comes off a closed bill stays on it as a discount of up to 100% (2 Dec
  rule); a dish never made comes off.

### 2.2 Payments

- Payments sit beside the bill and are never part of the record filed with AEAT. Moving or
  refunding one files nothing, except for an advance (2.5). The printed receipt does list the bill's
  payments (`apps/server/src/bill-payment-settlement.ts:505-506`); a copy printed after a move or a
  refund shows the payments as they stand then.
- Payments against the bill's total: **paid** (equal), **overpaid** (more), **still to pay** (less).
- **Overpaid**, on a reopened or a closed bill: **Refund** (to the card, or in cash) or **Keep as
  tip** (card money only). Any mix of the two, as today.
- **Still to pay**, on a reopened or a closed bill: **Pay** or **Record unpaid departure**; on a
  closed bill also **Reopen bill** and add a discount.
- **A refund may leave a closed bill owing** (O14). Money back from what was paid changes no receipt;
  the bill then shows Still to pay with frame 8's choices. A bill left owing at the day close is
  treated like any unpaid bill at the day close today (builder: trace what that is and keep it).
- **Any payment** can be refunded in whole or part, to its card or in cash, and **moved whole** to
  another bill (O8): this table's bills or another table's, open or closed. A move files nothing.
  **An advance is not moved** (its taking-off changes the later bill's filed figures, A1883,
  `apps/server/src/advance-taken-off.ts`): its ⋮ offers Refund only (my call, 8 Dec).

### 2.3 When a reopened bill closes (O19, 14 Dec; the split, earlier-day and full-invoice rules are my calls of 8 Dec; rules marked "watcher-cleared, 14 Dec" are not the owner's words)

_2026-12-26 (A2369): this section still holds for reopened bills. The owner has decided that a change
by staff will stop closing them too ([plan](../plans/2026-12-24-n-a2369-close-button.md), PR 2)._

_2026-12-27 (A2369): an edit by staff no longer closes a reopened bill. Where this section says one does,
**Print corrected receipt**, **Email corrected receipt** or **Close, no changes** closes it instead, or Finish
table, or the day close. The other ways here still close it, a changed customer included._

_2026-12-28 (A2369): a changed customer no longer closes it either. **Change customer** and **Make it a full
invoice** file nothing on a reopened bill: the new customer waits, and can be changed again or back. Whatever
closes the bill then files the dishes' correction, if any, and that customer's documents: **Print invoice** or
**Email invoice** (**Print corrected invoice** or **Email corrected invoice** when the invoice is only corrected), a payment,
Refund, Keep as tip, Finish table or the day close. With every dish cancelled, only the correction to zero is
filed ([plan](../plans/2026-12-24-n-a2369-close-button.md))._

_2026-12-30 (A2651): a card the reader never answered no longer keeps a reopened bill from closing by
itself once staff have chosen another way to pay and the rest is paid. A card counted as paid does not
close it by itself: the bill closes once the money received pays the rest._

A reopened bill is **settled** when no payment or refund on it is under way, no dish on it is waiting
to be sent, and the money it has kept (its payments, less tips and what was given back) equals its
total as it stands now. Money given back with its own correction before the bill was reopened stays
given: it is not owed again, and a change that would charge a dish less than was given back on it is
refused (watcher-cleared, 14 and 15 Dec). Then:

- **It closes by itself as soon as it is settled after anything is done to it:** a payment, a
  refund, Keep as tip, a payment moved onto or off it, or an edit (an equal-price swap leaves it
  settled at once). Closing files what changed since it was last closed, as 2.1 says (one document,
  chosen by Waitron), or nothing when nothing changed. Reopening alone does nothing. A bill that
  closes by itself with nothing changed (it owed or was overpaid before it was reopened, and the
  money is now right) prints and emails nothing: there is no new document (watcher-cleared, 14 Dec).
- **Where the corrected document goes** (watcher-cleared, 14 Dec)**:** printed at the receipt printer of the till where it was
  settled, as **Print the bill** prints it; when the bill's latest receipt or invoice was emailed and
  not printed, emailed to the same address instead. Settling never fails for want of a printer or
  email: the money has moved, so the bill closes. A till that can neither print nor email it meets
  A2011's open gap (`docs/backlog.md`), which other corrections share today.
  _2026-12-20 (A2011): a settle close prints only where `correctiveReceiptPrints` says the till may
  print receipts and has a receipt printer; otherwise its correction is listed as not delivered
  (`closeSettledReopenedBill`)._
  _2026-12-22 (A2011 part 3m): another correction of a receipt that a till cannot print is now emailed
  to where the receipt was emailed, else listed as not delivered (`deliverPartialCorrective`)._
  _2026-12-22 (A2011; owner, 17:38): Finish table's Cancel and refund (O17) no longer refuses when the
  corrected receipt can be neither printed nor emailed. It closes through `closeSettledReopenedBill`,
  so the correction is emailed, else printed, else listed as not delivered._
  _2026-12-23 (A2011): on the Refund sheet staff may choose Print or an email address for the correction
  their refund files; that replaces the known address for that bill only. A refund the recovery job
  finishes uses the known address._
  _2026-12-23 (A2011): so too for a first receipt, and after Finish table for a correction only listed._
  _2026-12-24 (A2011; watcher, 23 Dec 09:52, applying the owner's 22 Dec 17:38 answer on payments and
  refunds): Change customer, Make it a full invoice and Record unpaid departure close a reopened bill
  the same way, and no longer refuse for that either._
- **Changing the customer** (Change customer, or Make it a full invoice for a receipt) on a reopened
  bill closes it at once, whatever its money, and issues the new invoice the way the person chose
  there. If dishes or discounts also changed in this reopening, Waitron first files their correction
  as at any close, then the customer change files as it does on a closed bill today (a credit to zero
  and the new invoice). That is two corrective documents for one reopening, against §1's anti-goal:
  accepted by the owner, 14 Dec 23:02: "Two is fine (Recommended)".
- **Left unchanged** (watcher-cleared, 14 Dec)**:** a reopened bill with nothing changed closes,
  filing nothing, when the waiter presses **Close, no changes** or leaves it (back to the floor, another bill or another table) on
  the till that reopened it.
- **Left changed and not settled** (still to pay, or overpaid): it stays reopened, its money shown
  live, until it is settled, someone prints or emails it by hand (O2; it then closes owing or
  overpaid, frames 8 and 3), or the day close closes it.
- **Recorded as an unpaid departure** while reopened and still to pay (watcher-cleared, 14 Dec):
  Waitron closes it (printing
  its corrected receipt), then records the departure for what it owes.
  _2026-12-24 (A2011): the corrected receipt is emailed, else printed, else listed as not delivered,
  as under "Where the corrected document goes" above._
- If settling cannot file at that moment (the box waiting for its time to be confirmed), Waitron
  does not try to close it (watcher-cleared, 14 Dec): the money stays taken and the bill stays reopened; it closes at the next payment, edit or press on it, or at
  the day close.
- A refund or payment that settles the bill part-way through several changes closes it; a further
  change is a second reopening and a second correction naming the first, which the law allows
  (repeated corrections: RD 1619/2012 art. 15.5, `docs/compliance/verifactu-findings.md`). Its date
  is the day it is filed, as for every correction.
- Whole-bill actions stay refused while a bill is reopened (`bill.reopened`): merging it, moving it
  to another table, deleting or cancelling it, Pay later, splitting or joining its table, Finish
  table while it is emptied, and the open bill's own invoice choice (the customer and invoice type a
  reopened bill keeps are pinned; the customer changes only through Change customer).
- **Split order:** when a bill holding dishes moved from a reopened bill closes first, Waitron files
  the reopened bill's corrective first, closing it with what it holds then, then issues the new
  receipt. No dish is ever on two live receipts.
- **A bill reopened from an earlier day** takes no new dishes (no New order, nothing sent to a
  kitchen): only cancels, discounts and moves. It opens on its own screen from Find a bill, never at
  the table, which may have new guests.
- **A bill recorded as an unpaid departure** is not reopened (today's `bill.left_unpaid`,
  `apps/server/src/bill-reopen-state.ts:23`) until lane L's queued item that makes it reopenable
  lands; frame 8's ⋮ hides Reopen bill once the departure is recorded. _2027-01-01 (A2529): the box
  now reopens such a bill in place, and the till's ⋮ menu and Bills offer it._
- **Full invoices** (O18): reopening one follows the 28 November design for amounts (D1: amounts
  changed, no dish moved → R1 "S") and splits as a receipt does: dishes moved to another bill → bill
  1's invoice corrected down by substitution to the same customer, R4 "S" for a split alone and R1
  "S" when an amount also changed in the same reopening (the adviser has both, 5 December email
  question 3 as updated 8 December, and Q70); bill 2 gets a new full invoice or receipt. Every dish
  moved off → R4 to zero by differences, then the new bills (28 Nov D4). A change of customer or a
  switch to a receipt on bill 1 stays the customer-change path. Receipts follow 2.1 and O4.

### 2.4 The order

Change the bill and balance the money in either order (O19). While a bill is reopened its totals
show what it owes or overpaid as it stands, and Pay, Refund and Keep as tip work as on any bill
(frame 2); the bill closes when the money is right (2.3). On an open bill that was never closed, the
money block works as today (frame `2026-12-02-overpaid-bills-simpler` 1-bill): mid-meal money still
counts towards what they order next.

### 2.5 Advances (O10)

> 23 December 2026. The owner chose “Advance first (Recommended)” on 17 December at 09:45.
> For refunds, [correct the advance first, then the bill in the same step](../plans/2026-12-08-f-overpaid-advance-correction.md#3a-i-server-2026-12-23). This supersedes the order below.

An advance is a payment with its own receipt, for an amount rather than dishes. Added to a later
bill, it lowers what is owed. Staff see it as one more payment ("Paid in advance", its receipt
number) and refund it like any other; it is never moved (2.2). Waitron does the paperwork itself:

1. refunding (or keeping as tip) money that an advance paid on a bill takes the advance off that
   bill first: the bill's receipt is corrected (the 5 December "remove S90 from S101" corrective,
   lane L);
2. then the advance's own receipt is corrected by what goes back.

Building this is lane F's PR 3 of the overpaid-bills plan (2 Dec design §7); this design only puts
the advance in the payments list and the refund window. The #5501 muted line "The extra was paid as
an advance." (`bill_refund.excess_on_advance`) goes when PR 3 lands.

### 2.6 Who may do what (replaces the 2 December design's §8)

| Action | Who | Approval |
| --- | --- | --- |
| Refund to a card, any amount up to the payment | anyone who takes payments (`payment.take`) | none |
| Refund cash paid in cash, on a bill closed today or still open | anyone who takes payments | none |
| Keep as tip | anyone who takes payments | none |
| Cash back for a card payment | the cash permission | a holder's PIN when the person lacks it (O7) |
| Cash refund of a payment received on an earlier day | the cash permission | the same |
| A refund keyed by hand on the separate card terminal (O16) | the cash permission | the same |
| Remove the charge of a dish already sent or served (O15) | Approve discounts (`adjustment.approve`); storage unchanged (2026-12-09, lane L questions.md, WATCHER 2026-12-09 09:23) | a holder's PIN when the person lacks it |
| Reopen a bill closed today | anyone who takes payments | none |
| Reopen a bill closed on an earlier day | Issue corrective receipts and invoices (`sale.rectify`) | a holder's PIN when the person lacks it |
| Pay, refund or keep as tip on a reopened bill (O19) | as on any bill (the rows above) | as on any bill |
| Other discounts and cancels inside a reopened bill | today's discount and cancel rights, unchanged | as today |
| Move a payment | anyone who takes payments | none |
| Record a stuck card refund's outcome (dashboard) | the cash permission | — |

**The cash permission** is today's **Refund payments** (`sale.refund`), renamed for what it now
guards. Today it also guards removing the charge of a started or served dish
(`packages/adjustments/src/policy.ts:182-186`, used at `apps/server/src/adjustments-apply.ts:593`;
dashboard description `apps/dashboard/src/i18n/strings.ts:41`); that moves to Approve discounts (O15). Proposed words (builder's call, owner reads them in the PR): **Give cash refunds** /
**Dar devoluciones en efectivo**, description line "Cash back for a card payment, and cash refunds
on a bill closed on an earlier day." / "Efectivo por un pago con tarjeta, y devoluciones en
efectivo de una cuenta cerrada otro día." The id may stay `sale.refund`; the builder decides.

"Earlier day" is judged by the **payment** for a cash refund: a payment received before the
venue's current trading day began (the day-close boundary the till already uses). So moving
yesterday's cash payment onto today's bill does not lift the check (my call, 8 Dec). For Reopen it is
judged by the bill's first receipt.

The dashboard's actions on a stuck card refund (review row 12, `Manage hardware` today) move to the
cash permission: it is a money decision. Test first; the watcher queued it separately on 8 December
and it may land on its own.

## 3. Every path, before and after

Numbers are the review's (section 3 of the handoff file).

| # | Today | After |
| --- | --- | --- |
| 1 | Overpaid open bill → Refund (Window A) | unchanged: frame 4 |
| 2 | Overpaid open bill → Keep as tip (card) | unchanged |
| 3 | Cancel a dish after money was taken (open bill) → bill turns Overpaid | unchanged. The 2 Dec design's "Cancel and refund" on an open bill is **not built** (section 6) |
| 4 | Move the last dish off a paid bill: refused, "Refund €X" needs Refund payments | the 2 Dec "Move the whole bill instead / Move the dish anyway" question stays; the emptied bill's money is refunded, kept as tip or **moved** (frame 6). No refusal button |
| 5 | Advance on an overpaid bill: dead end | section 2.5 |
| 6 | Finish with an overpaid bill (#5501) | unchanged layout; its Refund opens frame 4 |
| 6b | Finish with unserved dishes on a paid bill: "Cancel and refund €X" (`finish-table-dialog.ts:511`, server `till-table-routes.ts:369-405`) | same button and words; done as a Reopen (O17): one corrective, the corrected receipt prints, then frame 4 _(2026-12-24, A2353: a bill worth less than its payments with their own receipts opens frame 4 first. The refund then closes it and files the corrections.)_ |
| 7 | After the day close: Window A capped, needs Refund payments | the day close files any reopened bill; the 2 Dec Overpaid list stays; a card refund needs nothing extra, a cash one needs the cash permission (2.6) |
| 8 | Cancel a dish on a settled bill → "Cancel and refund" → Window B | **Reopen** (frame 1b) → cancel or discount → **Refund** (frame 4) → the bill closes by itself and its corrected receipt prints (O19) |
| 9 | Find a bill → receipt → Refund → Window B (Dishes / An amount / The tip) | frame 7: **Reopen bill** for dishes or an amount; **View payments** → a payment's ⋮ → Refund for the tip or any money |
| 10 | Nothing was served (void) | unchanged |
| 11 | Reopen bill (split after print): credit the whole receipt, move dishes and payments to a new bill | **Reopen** keeps the same bill (2.1); moving dishes to another bill splits it (O4) |
| 12 | Dashboard stuck card refund: Manage hardware | cash permission (2.6) |

## 4. How it looks

Every screen below is drawn in the folder above. Build from the drawing and this text, not from
today's screens. Where a screen reuses an approved piece, the piece is named; build it from that
piece. Sizes and colours come from the `--wt-*` tokens the drawings import.

Common to every frame: the table screen's head (‹ Floor, table name with ⌄, guests line), the bill
picker with ⌄ and its ⋮ button (till redesign `j` B), the Sent section's dish rows (quantity, name,
price at the right), the totals block of the 2 December design (frame 1-bill: Total and Paid in
bold muted labels, figures right-aligned, the last line larger with a rule above it).

### Frame 1: a closed bill (`1-closed`)

- Picker reads **Bill 1 · Paid** (the tag in muted text after a middle dot).
- The Sent heading has no **Serve all** link. Dish rows end in their price only: no chevron, no ⋮.
- There is no New order section and no basket.
- Totals: **Total** and **Paid**; **View payments** is a primary-text link beside the word Paid, on
  the same line. No Overpaid line when paid exactly.
- Under the totals, one muted small line: "Closed. Receipt T-0412 printed at 21:06." ("emailed"
  when emailed; "issued at the day close" when filed).
- Then one full-width secondary button **Reopen bill** (`.btn`, 44 px or more, outline, bold).
- The foot keeps **Send**, disabled.
- The bill's ⋮ menu also offers **Reopen bill** in the place today's Reopen bill sits (till redesign
  `i` 3's list, where "Print the bill" is for an open bill).

### Frame 1b: a dish on a closed bill (`1b-closed-dish`)

- Tapping a dish row on a closed bill opens its sheet (the sent-dish sheets' step sheet,
  `wt-step-sheet`, phone: bottom sheet; wide: centred dialog), heading the dish name, ✕ at the right.
- A muted line with the dish facts: "1 · €9.50 · sent 20:41 · served".
- One plain sentence: "Bill 1 is closed: its receipt is printed."
- One row in a bordered list: **Reopen Bill 1 to change this dish**, ending in ›. Tapping it reopens
  the bill and the sheet carries on to that dish's usual Cancel, Discount and Change rows.
- No Cancel or Discount rows on a closed bill, and no "Cancel and refund".

### Frame 2: reopened, changed (`2-reopened`)

The drawing predates O19: lane P redraws frames 2 and 2b to this text (one with Still to pay, one
with Overpaid) for the owner's approval before PR 3-i-a builds them.

- Picker: **Bill 1 · Reopened**.
- Above the Sent section, an info notice (`--wt-color-notice-info-tint` fill, medium radius, no
  border): bold **Reopened**, then muted "When the bill is settled, its corrected receipt prints by
  itself." The till's shared notice piece draws it; no icon.
- Dishes act as on an open bill (their ⋮ sheets, Serve all when anything is unserved). A discounted
  dish shows its old price struck through in muted text, then the new price, and a muted second
  line "Discount 100% · Not right" (the discount's share and reason, as the discounts-on-the-bill
  frames `dt-*` draw a discount on a dish).
- New order and the basket are shown: dishes can be added.
- Totals update live: Total, Paid (with View payments), and **Overpaid** or **Still to pay** when
  they differ.
- **Still to pay:** the foot is the open bill's **Pay €6.50** (today's Pay). Paying it settles the
  bill (2.3).
- **Overpaid:** under the totals, the 2 December pair **Refund €9.50** and **Keep €9.50 as tip**,
  placed as frame 3 places it, then the muted centred line "Either one settles Bill 1." Keep as tip
  shows only where frame 3 shows it.
- Settling closes the bill: it then shows frame 1 with "Closed. Corrected receipt printed at 21:32."
- **Print the bill** and **Email** move to the bill's ⋮ menu while it is reopened, where Print the
  bill sits for an open bill: either closes the bill by hand as it stands (O2), for instance to hand
  the guests the corrected bill before they pay. Email opens today's email step (the full invoice's
  "Send the invoice" email field, `invoice.email`), now for a receipt too (O11).

### Frame 2b: reopened, nothing changed yet (`2b-reopened-unchanged`)

- As frame 2, with no change made: the foot has one primary button **Close, no changes**, which
  files nothing and returns to frame 1. Leaving the bill on the till that reopened it does the same
  (2.3). As soon as anything changes, the bill shows frame 2's money.
- A bill that already owed or was overpaid before it was reopened (O14) shows frame 2's Pay or pair
  instead; settling it closes it, filing nothing.

### Frame 3: closed again, overpaid (`3-closed-overpaid`)

**23 December 2026 · Box only.** After you close a bill again, the box can keep the
whole overpayment as a tip, including money set aside at day close. The 22 December note about
Refund alone still applies to the table screens until lane H adds the buttons. [Keep after closing again](../plans/2026-12-22-a2256-keep.md).

_23 December 2026 (A2256 H2). With Take payments, you can now keep the whole overpayment
as a tip wherever the bill, Finish table or Handed over offers Refund after closing again.
[Refund choices](../plans/2026-12-22-a2256-refunds.md)._

- Picker: **Bill 1 · €9.50 overpaid** (today's tag).
- No basket. Discounted dish as in frame 2.
- Totals: Total, Paid with View payments, Overpaid (the 2 December block).
- Muted line: "Closed. Corrected receipt printed at 21:32."
- **Refund €9.50** and **Keep €9.50 as tip**, the 2 December pair (side by side on a wide screen,
  stacked on a phone), then the muted centred line "Either one settles Bill 1."
- Keep as tip shows only where the 2 December design and #5501 show it today (card money that can
  hold a tip).

_(2026-12-22: Keep as tip takes cash too, and the "Either one" line is gone from frames 2 and 3 and
from the wording table in §5 (#6723). A reopened bill offers Refund and Keep as tip; a closed bill
shows Refund alone for now (A2118 #6488).)_

### Frame 4: the refund window (`4-refund`)

The 2 December refund sheet (frame `2-refund`), with these changes only:

- The payments it lists include an advance: a receipt-shaped icon (a small portrait rectangle with
  lines) instead of the card icon, **Paid in advance**, and muted "€20.00 · receipt T-0398 · 19 Nov".
  Waitron still chooses cash first, then the newest card, then an advance (2 Dec §3).
  _2026-12-24 (A2353, the watcher's choice): on a reopened bill whose ordinary payments cannot cover
  the extra, the refund comes from one payment made in advance if one can hold all of it. If none can,
  it comes from the ordinary payments first and then from payments made in advance for the rest. A
  28.90 bill paid 26.70 in advance and 2.20 at the end gives 7.80 back from the 26.70. The choice of
  cash or card is separate and is still made in this window._
- **Refund method** (the owner's English, 12 December 2026; "How to refund" in the frames and on
  8 Dec): **To the card** and **In cash** as a full-width pick-one bar
  (`wt-segmented-control`, the chosen option filled with the text colour, DESIGN.md "Tabs, pick-one
  bar and on/off pills"), replacing the 2 December frame's radios; **no hint line** under it. When
  the person lacks the cash permission and chooses cash, Refund asks for a holder's PIN through
  today's approval step (`give_back.approval_prompt`'s step), only then (O7).
- Cash paid in cash shows only **In cash** (no pick-one bar).
  (2026-12-21, owner, A2118 #6488: "Delete the sentence "5€ Will be refunded in cash. The cash drawer
  will open"". The refund window has no sentence saying the money goes back in cash or the drawer
  opens.)
- **Opened from a payment's ⋮** (frames `4b-refund-tip`, `4c-refund-amount`): above How
  to refund, a legend **What to refund** and a full-width pick-one bar of two options:
  - **the amount that can go back without leaving the bill owing**, shown as the figure alone
    ("€3.00"): this payment's tip plus any overpaid money it carries, never labelled "tip" (on an
    overpaid bill it is not one). Chosen, no amount field is shown;
  - **An amount**: shows the **Amount to refund** field and under it a muted line "Up to €33.00. More
    than €3.00 leaves Bill 1 owing." (O14).
  When that figure is zero (a paid bill, no tip), the bar is not shown and the field is. Opened from
  Overpaid (frame 4), the bar is not shown.
  _2027-01-01 (A2795): this bar is replaced. A payment that still holds both the bill's money and a
  tip asks Bill or Tip, each with what is left of it, and the amount field always shows._
- **Reason: Overpaid** stays fixed when opened from Overpaid. Opened from a payment's ⋮ (frame 5b)
  on a bill that is not overpaid, the reason is chosen from the venue's refund reasons as today.
  _2026-12-23 (A2011): the reason Overpaid is still sent, but its line is no longer drawn._
- Title: "Refund €9.50 overpaid on Bill 1" from Overpaid; from a payment's ⋮, by the kind of
  payment: **Refund card payment**, **Refund cash payment**, **Refund payment made in advance**
  (owner 8 Dec: "really it is 'Refund card payment'").
- Foot: **Cancel**, **Refund €9.50** (primary).

### Frame 5: View payments (`5-payments`)

- A sheet titled **Payments on this bill** (`bill_pay.payments`), ✕ at the right.
- A bordered list, one row per payment: icon (card, cash, or the advance's receipt icon), bold what
  ("Card ending 0817", "Cash", "Paid in advance"), muted "€30.00 · 21:04" (an advance adds "receipt
  T-0398" and its date), and a ⋮ at the right end of the row (muted, bold, 44 px tap area).
- Under the list, the bill's Total, Paid and Overpaid or Still to pay lines, as in the totals block.
- A refunded payment shows its refunds under it as today (`bill-payments-list.ts`); a payment whose
  card refund is waiting shows today's waiting line and no ⋮.

### Frame 5b: one payment's ⋮ (`5b-payment-actions`)

- A sheet headed by the payment ("Card ending 0817"), muted "Paid €30.00 at 21:04 on Bill 1".
- A bordered list of two rows ending in ›: **Refund** (opens frame 4 for this payment) and
  **Move to another bill** (frame 6). No other rows. An advance's sheet has **Refund** only (2.2).

### Frame 6: move a payment (`6-move-payment`)

- A sheet titled "Move card ending 0817 (€30.00)".
- Muted line: "The whole payment moves to the bill you choose."
- A small bold muted heading with the table's name ("Table 7"), then a bordered list of this table's
  other bills: "Bill 2 · Ana", with a muted second line "Still to pay €30.00" (or "Paid", or
  "€x overpaid"), ending in ›.
- Then a separate bordered row **Another table…** ›, which opens the table chooser Move dishes uses
  for its "Another table…" (`table.move_dishes_another_table`), then that table's bills.
- Tapping a bill moves the payment at once and closes the sheet; the bill shows its new totals. If
  a refund on the payment is waiting, the move is refused with today's waiting words.

### Frame 7: a receipt from Find a bill (`7-receipt`)

Till redesign frame `bf` (the receipt screen), with its actions changed:

- **Print again** (printer icon, muted printer name at the right), **Make it a full invoice**
  (document icon, muted "for a company"), **Reopen bill** (circular-arrow icon, nothing at the
  right) and **View payments** (euro icon, muted count and ›). **Refund** is gone.
- Reopen bill opens the bill reopened (frame 2): at its table if the bill is from the current trading
  day and the table still holds it; otherwise on the bill's own screen, with no New order (2.3).
- An overpaid bill found here shows the 2 December settle view (`6b-settle`), whose Refund opens
  frame 4. Find a bill's Overpaid filter (7 December amendment) is unchanged.

### Frame 8: closed again, still to pay (`8-closed-underpaid`)

Shown when a bill closed owing: printed or emailed by hand while reopened, closed by the day close,
or left owing by a refund after closing (O14). A reopened bill that is paid closes paid (O19).

- Picker: **Bill 1 · €6.50 to pay**. The added dish is a normal row.
- Totals: Total, Paid with View payments, **Still to pay** (larger line).
- Muted line: "Closed. Corrected receipt printed at 21:32."
- Foot: one primary **Pay €6.50** (today's Pay). **Record unpaid departure** stays in the bill's ⋮
  menu, and **Reopen bill** too, for a discount to match.

### Counter orders

A Counter order is a bill: the same rules, the same frames' pieces on the Counter screen, reopened
from Find a bill (frame 7) or from the Counter screen's own ⋮. No separate drawings; the Counter
part-payment frames (`2026-12-04-counter-part-payment`) and 5b-handed-over keep their layout.

### Roles (dashboard)

Text only: the Refund payments permission's name and description change (2.6). No layout change.

## 5. Words

English and Spanish, reusing the till's keys where they exist.

| Where | English | Spanish |
| --- | --- | --- |
| Picker tag, closed | Paid | Pagada |
| Picker tag, reopened | Reopened | Reabierta |
| Picker tag, still to pay | €6.50 to pay | 6,50 € por pagar |
| Closed line | Closed. Receipt T-0412 printed at 21:06. | Cerrada. Ticket T-0412 impreso a las 21:06. |
| Closed line, corrected | Closed. Corrected receipt printed at 21:32. | Cerrada. Ticket corregido impreso a las 21:32. |
| Button / menu | Reopen bill (`split.action`) | Reabrir cuenta |
| Dish sheet | Bill 1 is closed: its receipt is printed. | La Cuenta 1 está cerrada: su ticket está impreso. |
| Dish sheet row | Reopen Bill 1 to change this dish | Reabrir la Cuenta 1 para cambiar este plato |
| Notice | Reopened · When the bill is settled, its corrected receipt prints by itself. | Reabierta · Cuando la cuenta quede saldada, su ticket corregido se imprime solo. |
| Foot | Email · Print the bill (`bill.print`) | Enviar por correo · Imprimir la cuenta |
| Foot, unchanged | Close, no changes | Cerrar sin cambios |
| Under the pair | Either one settles Bill 1. | Cualquiera de las dos salda la Cuenta 1. |
| Payments | Payments on this bill (`bill_pay.payments`) · View payments | Pagos de esta cuenta · Ver pagos |
| Advance row | Paid in advance · receipt T-0398 | Pagado por adelantado · ticket T-0398 |
| ⋮ rows | Refund · Move to another bill | Devolver · Mover a otra cuenta |
| Refund window | How to refund · To the card · In cash (12 December 2026: the owner chose "Refund method" in English; the Spanish stays «Cómo devolver») | Cómo devolver · A la tarjeta · En efectivo |
| Refund window | What to refund · An amount | Qué devolver · Un importe |
| Refund title from ⋮ | Refund card payment · Refund cash payment · Refund payment made in advance | Devolver pago con tarjeta · Devolver pago en efectivo · Devolver pago por adelantado |
| Move sheet | The whole payment moves to the bill you choose. · Another table… (`table.move_dishes_another_table`) | El pago entero pasa a la cuenta que elijas. · Otra mesa… |

Staff never see "corrective", "rectificativa", "substitution" or "advance" outside the advance row's
"Paid in advance" (2 Dec anti-goal). Refunds say "Refund" / "Devolver" everywhere (owner, 26 Nov).

## 6. What this changes in other designs and in-flight work

- **2 December overpaid-bills design** (lane F): §2's "Cancel and refund" offer on an open bill and
  §4's cancel choices are **not built**; §8 is replaced by 2.6 here; its not-goal "moving overpaid
  money to another bill" is now a goal (frame 6). §6 (day close closes the bill, Overpaid bills list)
  and §7 (automatic advance correction, PR 3) stand. The last-dish question in §4 stands.
  The watcher held PR 2's remainder, PR 4b's settlement sheet and PR 5's screens on 8 December until
  this spec is on `main`: PR 4b's sheet is frame `6b-settle` with frame 4 behind it; PR 5's day close
  also files the corrective of any bill still reopened (2.1).
- **28 November substitution design**: D3's "split after printing … to zero" is replaced by O4 for a
  split that leaves dishes on bill 1, and D4's for a full invoice by O18 (a full invoice emptied by
  the split still goes to zero).
- **1 December sent-dish sheets** (lane N, A1762): on a closed bill the Cancel sheet's "Cancel and
  refund" and "Cancel, still charge" answers give way to frame 1b's Reopen row; on an open or
  reopened bill the sheets are unchanged.
- **24 November overpaid design**: "a PIN every time" for cash back is replaced by O7.
- **#5501** (Finish, landed): layout unchanged; its muted "Refund unavailable" advance line goes with
  lane F's PR 3.

## 7. Approaches considered

- **A. Fix the bill first, then the money (chosen, O13).** Permissions, then Reopen, then the money
  window, then advances, as small pull requests, each deleting what it replaces. Nothing is built
  twice: the money window arrives when Reopen exists to take over dish refunds.
- **B. Money window first, then Reopen.** Staff see one window sooner, but the receipt window stays
  for dish refunds until Reopen lands, so there are two windows for a while and the receipt window
  is reworked and then deleted.
- **C. One branch for everything.** Ruled out: correctives and money in one diff are hard to review,
  and a wrong filing cannot be undone.

## 8. For the builder

### 8.1 Suggested pull requests (the plan decides)

1. **Permissions** (server, till approval steps, dashboard Roles words): 2.6. Risk trigger
   (permissions): full review path. The refund routes choose today between `payment.take` and
   `sale.refund` in `apps/server/src/bill-overpaid.ts:74-82`, `apps/server/src/bill-refunds.ts:239`
   and `:320`, and `apps/server/src/give-back-plan.ts:250`; trace every consumer of `sale.refund`
   (`git grep '"sale.refund"'`) before changing one.
2. **Reopen, server**: reopen keeps the same bill; closing files nothing, a substitution or a
   to-zero corrective (2.1) through the A1642 machinery
   (`packages/fiscal-verifactu/src/restatement-record.ts`); paid-in-full and the day close close a
   reopened bill; receipts can be emailed (the mail path already draws any sale:
   `readReceiptEmailDocument`, `apps/server/src/invoice-document.ts:51`; read, not run). Today's
   split after printing is `apps/server/src/split-after-print.ts` (`splitAfterPrint`,
   `reopenToSplitIn`) and `apps/server/src/reopened-bills.ts`. Fiscal: the owner lands it; golden
   huella and inmutabilidad pass unedited.
3. **Reopen, till**: frames 1, 1b, 2, 2b, 8. Retires the split-after-print flow's screens, the
   closed bill's Cancel and refund (`cancel_item.refund`) and the receipt window's Dishes and An
   amount.
4. **Money window**: frames 3–7. Moving a payment (server and till) is new; today's split after printing
   moves every received payment at once (`carryReceivedPayments`,
   `apps/server/src/split-after-print-money.ts:51`). Retires the receipt window
   ("What is the refund for?", `apps/server/src/give-back*.ts` and the till's give-back screens) and
   Move-last-dish's refusal button.
5. **Advances in the money window**: the advance row in frames 4 and 5, after lane F's PR 3.

Each screen PR shows the built screen beside its frame (390 and 1024, light and dark, English and
Spanish), passes the Impeccable finish review against the frame, and lists its pieces as lane rule 5
asks.

### 8.2 Left to the builder

- Data shape for "reopened" (a state on the bill, or a marker on its latest sale), as long as the
  model in 2.1 holds and one reopening files at most one document.
- How a reopened bill's lines are compared with its latest receipt to decide "nothing changed".
- The exact approval step reused for the cash permission and for Reopen on an earlier day's bill.
- Whether the permission id `sale.refund` is renamed.

### 8.3 Checks a plan must name

- A reopened bill closed with no change files nothing; with a discount, one substitution naming the
  latest version; emptied, one to-zero corrective. Reopened twice: the second substitution names the
  first.
- A split (dishes moved to bill 2) files a substitution on bill 1 and a new receipt on bill 2.
- The day close closes a reopened bill and files its corrective, once.
- O19: a paid bill reopened with a discount, then refunded the difference, closes by that refund and
  files one substitution; a dish added, then paid for, closes by that payment; an equal-price swap
  closes at the swap; reopening alone closes nothing; a reopened bill left unchanged closes, filing
  nothing, when left; Change customer on a reopened bill issues the new invoice in the same press.
  _(2026-12-28, A2369: no longer; the new customer waits until the bill closes, §2.3.)_
- A cash refund on yesterday's bill without the cash permission asks a holder's PIN; with it, none;
  a card refund on yesterday's bill asks nothing.
- Reopen on yesterday's bill without `sale.rectify` asks a holder's PIN.
- A moved payment leaves both receipts untouched and both bills' totals right; a card refund after
  the move goes back to the same card.
- An advance refunded through frame 4 corrects the bill's receipt and the advance's, once each.
