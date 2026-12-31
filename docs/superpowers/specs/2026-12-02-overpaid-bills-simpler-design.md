# Overpaid bills, made simpler

> 22 December 2026 · The [A2256-BOX plan](../plans/2026-12-22-a2256-box.md) changes the newest-first allocation below for Keep and day close. The watcher chose the newest payment that can cover the whole amount, otherwise the largest payments first.

> 23 December 2026 · Sections 6 and 9 describe the list, the alert and the report for bills the day close closed. They now also include a bill that has its receipt and is still open, from the business day after it was opened, dated by the business day it was opened. A bill is left out while a card payment for one of its dishes, on a bill of its own, has no answer, unless staff counted that card as paid. The row says "Not decided, closed at the end of the day" only while the bill is closed and the day close closed it; any open bill's row, a reopened one's included, and that of a bill staff closed again, says "Not decided". The window says the receipt was "issued when the day closed" whenever the day close issued it, whether the bill is open or closed, and otherwise "receipt" with the number. The Overpaid list's date filter finds an overpaid bill by the business day its row shows; a kept tip is still found by the time it was kept, in calendar days except under the business-day choice. The opened row no longer says "Not decided at the table.": the row already says it (the watcher, 23 December 23:20).

> 25 December 2026 (A1950 PR 2b-ii) · The list also includes a paid bill that was reopened and closed again, from the business day after it was first reopened. Its row says "Not decided", even when the day close closed it.

> 31 December 2026 (A2701) · A paid bill reopened and closed again is listed at once when its table has finished or it is a Counter order. While its table is open, the note of 25 December still holds.

> 27 December 2026 (A2397) · A closed bill the day close itself reopened, to take off a dish never sent, is listed at once, and its row says "Not decided, closed at the end of the day" until staff reopen it. Money closed as a deferred payment was never received, so it is not extra: what comes off the bill lowers the deferred part first. On a cancelled bill the day close also sets the card tip aside, unless the report of the day it was paid is already written.

> 31 December 2026 (A2706) · In the Overpaid list a kept tip is now dated, and found, by the business day its bill was opened, like an overpaid bill, or closed when it was opened before the time was confirmed.

Status: approved by the owner, 2 December 2026 ("Y", after reading it and the list of the writer's
calls). It replaces parts of [the 24 November design](2026-11-24-overpaid-open-bills-design.md), as
listed at the end of section 11. Where the two disagree, this one wins.

**7 December 2026, Find a bill.** The owner chose one results list with an Overpaid filter.
This replaces the separate till group described in §§6, 9 and 11 and drawn in §12, frame 6a.
Use the edge-to-edge results in `till/be` from [the current drawings](../../../DESIGN.md#current-drawings)
and keep the settlement sheet in 6b. See the [plan amendment](../plans/2026-12-03-f-overpaid-bills-simpler.md#find-a-bill-amendment-7-december-2026).

**8 December 2026, Keep as tip on card payments only** (replaced on 20 December, §13). Following the owner's 4 December rule that a
tip is never recorded on a cash payment, Keep as tip moves the extra into the tips of the bill's card
payments only. The button offers what those card payments can hold, and is not shown when they can
hold none; the rest stays overpaid, to be given back. With no card payment to hold any of it the box
refuses `bill.tip_needs_card`. "Either one closes Bill N" shows only when Keep as tip would keep the
whole extra.

**20 December 2026, Keep as tip on every bill, recorded at once, reviewed later.** The owner
read the frames listed below and said "ok let's go with this". This replaces the 8 December "card
payments only" note above, and the parts of §§3, 5, 5a, 6, 8, 9 and 12 that disagree with it.
See [§13](#13-keep-as-tip-on-every-bill-20-december-2026).

**8 December 2026, who may refund.** §8 is replaced by §2.6 of
[the one refund window design](2026-12-08-one-refund-window-design.md): cash back for a card payment
needs **Give cash refunds**, the renamed **Refund payments**, and a holder's PIN only when the person
lacks it.

## 0. What the owner decided, 2 December 2026

The owner read a critique of the feature as built (its screens on `main` and on PR 4c, #4998). They
said it "feels poorly thought out, inconsistent, and full of jargon", and asked for "a new plan that is
simpler, more consistent, and can apply anywhere". Their words, in the order they were said:

- On the bill's totals: "instead of left to pay 0, I'd either say left to pay minus 10 euros or
  overpaid 10 euros. I don't know which is easier to understand in the moment."
- On cancelling a paid dish: "if we cancel a dish, … and they've already paid, we immediately offer a
  refund". (Checked: today the cancel window offers "Cancel and refund" only once the bill is closed.
  On an open bill that has taken money it offers "Cancel, don't charge" or "Cancel, still charge",
  and the extra turns up afterwards. `cancel-item-dialog.ts` `#options`.)
- On the refused move of the last dish: "if it leaves nothing on there, why are they moving it? But
  maybe they can move a dish which leaves 2 other dishes still on the bill, but a total of less than
  has already been paid."
- On money paid with its own receipt (an advance): "it may just be easier to hand back some money,
  some cash, rather than having to worry about individual receipts. … it could just be tip. I think
  we need the option of treating this as tip. Also, if it comes out as cash, it can be given back to
  the customer or kept as tip very easily outside of Waitron."
- On the day close: "I think we just got to close the tables and produce a report saying overpayments
  in these places, or these bills have got overpayments linked to them, and leave the choice of
  [keep as] tip or refund to customer. But that can be done the next day."
- Asked whether Finish should also offer "Decide later": "at that stage the customer has gone which
  essentially makes the decision moot. I think they should choose there and then".
- Asked how the day close should treat the bill: **A**, "the bill closes, and the €10 becomes a
  separate entry on the list" (section 10 has both choices).
- Asked whether the rule covers Counter orders too: "Include it" (section 5a).
- Asked whether PR 4c (#4998) lands first or is set aside: "Set it aside" (section 11).
- Shown the drawn screens (section 12), 2 December, late: "All looks good except sales and takings
  where it is one alert for one bill, but there could be several bills like that. It should just be
  part of a report, maybe with one alert saying (n) overpaid bills or the like" (section 6).
- Shown the two notes on Sales & takings, explained with an example, and asked whether to use the
  clearer wording in section 9: "Yes, use these".
- After seeing the Table and Counter totals on 4 December, the owner said “Remove the ‘counts
  towards…’ line” and “Then land”, as recorded by the watcher at 23:39 for #5084.

Still true from earlier decisions: English says **Refund** and Spanish **Devolver**, never "give
back" (owner, 26 November). Cash back for a card payment uses the **Refund payments** permission and
asks for a PIN every time (owner, 1 December 22:48). Nothing is refunded or kept as a tip by itself:
staff or a manager choose.

## 1. Why this exists

The 24 November rule is sound: a change to an open bill may leave it paid more than it comes to. What
the build got wrong is everything around it, as the critique found:

- the same money has about a dozen names ("€10.00 over", "Paid €10.00 more than this bill comes to",
  "the extra", "Paid over the total", "overpaid by", "Held to give back", "holds money", "money to
  return", and "Refund" used as a status);
- the decision is asked during service, and neither button says it closes the bill;
- two refusals (moving the last dish, and editing below an advance) only offer a way out that refunds
  the guest, and the advance one makes a waiter work out receipt arithmetic;
- after the day close, the table stays occupied until someone refunds money to a guest who has gone;
- pressing Refund opens a window titled **Pay**, with a form for taking more money.

The goal is one rule, one name and one question, the same wherever the money turns up.

## 2. The rule

**Any change may leave a bill paid more than it comes to. Waitron never refuses a change for that
reason. The money is called *overpaid*, and there is only ever one question about it: Refund it, or
Keep it as a tip.**

The question is asked in three places, with the same two buttons:

1. **When a cancel causes it.** The cancel window offers the refund at once (section 4).
2. **When the meal ends.** Finish asks it, and staff must answer before the table finishes (section 5).
   At the Counter, **Handed over** asks it (section 5a).
3. **The next day.** The day close closes every bill or Counter order still overpaid and frees its
   table. The money
   goes on the **Overpaid bills** list, where a manager answers it (section 6).

Until then, the money counts towards anything else the guests order, as it does today: with €10.00
overpaid, a €6.00 dessert leaves €4.00 overpaid; a €15.00 one leaves €5.00 to pay, and Pay comes back.

**Goals.** Staff understand it in the moment; the same words and buttons everywhere; no table stuck
overnight; reports put each meal on the day it was eaten.

**Not goals.** Moving overpaid money to another bill or table; vouchers or credit for next time;
recording *why* a bill is overpaid; anything on the floor plan.

**Anti-goals (a failure even if it works).** A waiter ever needing to know what an advance or a
corrective invoice is to finish a table. A refusal whose only button refunds a guest who is still
eating. Any screen that names the money differently from the rest.

## 3. The bill (till)

The box that sits between the order and the totals goes. The money moves into the totals, where staff
already look:

```text
Total                       €50.00
Paid                        €60.00
Overpaid                    €10.00
[ Refund €10.00 ]   [ Keep €10.00 as tip ]
Either one closes Bill 1 at €50.00.
```

- **Paid** shows on any bill that has taken money, overpaid or not. Then the last line is either
  **Still to pay** (as today) or **Overpaid**, never both and never a negative amount. (The owner
  asked which reads better, "Still to pay −€10.00" or "Overpaid €10.00". This design picks
  *Overpaid*: a minus sign is small and easy to miss in a hurry, and "Still to pay −€10" can be read
  as "€10 to pay".)
- The two buttons are full-size (44 pixels tall at least), not the small size the box uses today.
- **Keep as tip** shows only where the venue takes tips and the bill has something on it to tip on
  (section 8).
- The bill picker at the top reads **Bill 1 · €10.00 overpaid**.
- Pay is not offered while a bill is overpaid (as today).

**Refund goes straight to the refund window, over the bill.** It never opens the Pay window.

- **Waitron chooses the payment, and staff may change it** (owner, 2 December: "Y" to this). The
  window opens with one payment chosen and the amount filled in, by this order:
  1. a cash payment, if there is one (the drawer opens; no card company, no fees);
  2. otherwise the newest card payment;
  3. a payment with its own receipt only when nothing else can take the refund.
     _(24 December 2026: on a reopened bill the order is A2353's: see the note at frame 4 of `2026-12-08-one-refund-window-design.md`.)_

  The other payments are listed under it, and a tap on one chooses it instead, for when the guests
  say whose money it is. With one payment there is nothing to choose. The rest is the existing
  refund window: amount, how it goes back (to the card, in cash, or on the separate terminal), and
  the PIN step where one is needed.
- The refund window's reason is filled in as **Overpaid** for these refunds, so nobody has to pick one.
- "The whole payment" is not the first or preselected choice on an overpaid bill; the overpaid amount is.
- When it is done, the till goes back to the bill, not to a Pay screen.

**After a refund or tip that leaves the bill exactly paid**, the bill closes and its receipt is
issued, as today. Anything ordered afterwards goes on a new bill.

## 4. Changes that make a bill overpaid

**Cancelling a dish on a bill that has taken money.** If the cancel would leave the bill overpaid, the
cancel window offers, alongside its usual choices:

- **Cancel and refund €10.00**: cancels and opens the refund for that amount, as on a closed bill.
- **Cancel, keep it on the bill**: cancels; the bill shows Overpaid €10.00 and the money counts
  towards what they order next.

Keep as tip is not offered here: mid-meal the money may still go on more dishes. It is on the bill.

**Moving dishes.** A move may leave the bill with dishes worth less than it has been paid (the owner's
"2 other dishes still on the bill" case). It is accepted, and the bill shows Overpaid. No question is
asked in the move window.

**Moving the last dish off a bill that has taken money** is accepted too: the bill is left with
nothing on it, overpaid by everything paid on it. The move window says so before it moves, and offers
the move the person most likely wants:

```text
Bill 1 will have nothing left on it, and €20.00 paid.
[ Move the whole bill instead ]   [ Move the dish anyway ]
```

**Any other change** (a discount, a price correction, a set menu worked out again) follows the same
rule: accepted, and the bill shows Overpaid.

**Still refused, unchanged:** any change while a card payment or a card refund is in progress;
merging away a bill that has taken money; changing eat-in or takeaway on one.

## 5. When the meal ends

**Finish** on a table with an overpaid bill does not refuse. It asks, for each overpaid bill, in the
Finish window:

```text
Bill 1 is overpaid by €10.00. Refund it or keep it as a tip to finish the table.
[ Refund €10.00 ]   [ Keep €10.00 as tip ]
```

There is no third choice (owner: "they should choose there and then"). Refund opens the refund window
(section 3); when every overpaid bill is settled, Finish completes.

**Print the bill** while it is overpaid asks the same question first, because printing issues the
receipt and ends the meal.

**Left without paying** is not offered for a bill that is overpaid: nothing on it is unpaid.

## 5a. Counter orders

A Counter order follows the same rule, with the same totals block (section 3) on the Counter screen,
in place of today's box there (`till-counter-screen.ts` shows the same `overpaidNotice`).

- **The question is asked at Handed over**, where a Counter order ends: marking an overpaid order
  handed over asks "This order is overpaid by €10.00. Refund it or keep it as a tip to hand it over."
  with the same two buttons, and no third choice.
- A cancel on a paid Counter order offers **Cancel and refund** at once, as in section 4.
- At the day close, a Counter order still overpaid is closed and its money goes on the Overpaid
  bills list, as in section 6.

## 6. The day close and the Overpaid bills list

**22 December 2026 amendment.** The owner said “no, dishes that were never sent get cancelled”.
When the day close issues or settles a bill, it discards that bill’s basket, even when the guest
paid exactly the amount due. Held dishes and unsent Counter lines already in the total still
block the close. A separate bill’s basket stays with that bill.

**24 December 2026 amendment (A2369).** They still block the close of an overpaid bill. A bill paid
exactly now gets its receipt at the day close although a dish was never sent, and the dish is listed
under Alerts. The owner: “Issue it, add an alert (Recommended)”.

**25 December 2026 (A2397).** A dish never sent now comes off at the day close and no longer keeps a
bill open; see the [plan](../plans/2026-12-25-a2397-day-end-closes-every-bill.md).

At the day close, a table bill or Counter order still overpaid is **closed like any other**:

1. Its receipt is issued for what it comes to, dated the end of its business day, as today.
2. Its sale is **marked paid at that total**, on that day. The overpaid money is moved off the sale
   and becomes an **overpaid entry** for that bill (section 11 suggests how it is stored).
3. The table is finished and freed (a Counter order is marked done).
4. The entry appears on the **Overpaid bills** list.

A bill with nothing left on it but money paid (every dish cancelled or moved off) is closed with no
receipt, as an empty bill is today, and its whole amount becomes an entry.

Bills the close leaves open today for other reasons (a dish the kitchen was never asked to make)
stay as they are. (24 December 2026: except a bill paid exactly; see the amendment above.)

**The list.** On the till, in **Find a bill**, a group headed **Overpaid bills**, with one row per
entry:

```text
Overpaid bills
Table 7 · Bill 1 · Tue 1 Dec            Overpaid €10.00   ›
```

Opening a row shows the bill's payments and the same two buttons, **Refund €10.00** and **Keep €10.00
as tip**. Refund works as in section 3, from the payments the money came from: back to the card
through the card reader or the card company, on the separate terminal, or in cash. Cash taken out of
the drawer may be handed to the guest or set aside; what happens to it after that is outside Waitron
(owner: "it can be given back to the customer or kept as tip very easily outside of Waitron").

Settling an entry is recorded on the day it is settled: a refund comes out of that day's takings, and
a tip goes into that day's tips. The sale and its receipt do not change.

> **2026-12-24 (A2382):** nothing filed changes, but a receipt printed again can show the kept tip and
> what was refunded of it.

**On the dashboard:**

- **One alert, however many entries are waiting** (owner, 2 December, late: "one alert saying (n)
  overpaid bills"). It counts every entry not yet settled, whatever its day, and replaces the
  one-alert-per-bill wording of 1 December. It goes away when the last entry is settled. Words in
  section 9.
- **Sales & takings** gets, in place of PR 4c's "Held to give back" and "Cash given back for card
  payments":
  - a line **Cash refunds for card payments** / **Devoluciones en efectivo de pagos con tarjeta**,
    with a note under it;
  - a section of the report, **Overpaid, not yet settled** / **Pagado de más, sin resolver**: a table
    with one row per entry from the chosen days still waiting for a decision (the bill, its day, the
    amount), a Total row, and a note under the table. It is left out when there are none.

  The notes (section 9) tell a manager counting the drawer whether that money is already inside the
  Cash and Card rows above. As read on `main` (`packages/reporting/src/cash-up.ts`,
  `cashMovements`): a cash refund of a card payment is recorded under the cash method, so the Cash
  row is already lower by it. Money moved to `held` (section 11) must stay in the rows until refunded.

## 7. Money paid with its own receipt (advances)

Staff never deal with receipts. An advance is a payment like any other in the overpaid amount:

- **The bill may come to less than its advances.** The refusal "…paid with its own receipt, so the
  bill cannot come to less than that. First refund €4.00 on that receipt" goes.
- **Whatever amount is taken out of a payment that has its own receipt corrects that receipt by that
  amount**, with a corrective invoice, as refunding an advance does on `main` today
  (`refusePlainRefundOfAdvance`, `advance-taken-off.ts`). That holds whether the amount is refunded,
  kept as a tip, or moved onto the list at the day close.
- **A refund** comes from the payment chosen in the refund window (section 3: Waitron's choice, which
  avoids payments with their own receipt, or the one staff tap instead). If that payment has its own
  receipt, the receipt is corrected by the amount refunded, and the till does not explain why. The
  rest of the bill is then covered by the other payments, as it is today.
- **Keep as tip and the day close**, where nobody chooses a payment: the money comes from payments
  without their own receipt first, newest first, and from payments with their own receipt only for
  what those cannot cover, newest first. This files the fewest corrections. *(This design's call.)*
- Nothing is corrected while the guests are still ordering: if they order more, the money may go on
  the new dishes and no correction is needed at all.

Example: a €21.00 bill; Ana paid €15.00 and took a receipt; a €10.00 dish is cancelled. The bill is
now €11.00 and shows Overpaid €4.00. At Finish, the waiter chooses Keep €4.00 as tip. There is no other
payment, so Waitron corrects Ana's receipt from €15.00 to €11.00, records €4.00 of her payment as a
tip, and issues the bill's own receipt at €0.00 with the advance taken off.

**A full invoice corrected with nobody there.** An advance may be a full invoice made out to a named
customer; its correction is a corrective full invoice, and the till normally asks staff how to deliver
it. Where staff are present (a refund, Keep as tip at Finish) the till asks, as it does today. At the
unattended day close it is filed and not sent, and it can be printed or emailed later from Find a bill,
as the existing "not sent" outcome allows (`give_back.corrective_not_sent`). *(This design's call.)*

**For the venue's accountant to confirm (best guess built meanwhile):** that keeping part of an
advance as a tip is correctly filed as a corrective invoice reducing that receipt, with no refund to
the customer. The best guess is yes: a tip freely left is not payment for what was sold, so it should
not stay in the sale.

## 8. Who may do what

| | During service, or at Finish | The next day, from the list |
| --- | --- | --- |
| Refund up to what is overpaid | anyone who takes payments, no PIN | **Refund payments**, or a PIN from someone who has it |
| Keep as a tip | anyone who takes payments | **Refund payments**, or a PIN from someone who has it |
| Cash back for a card payment | a PIN with **Refund payments**, every time | the same |
| Refund more than what is overpaid | **Refund payments**, or a PIN | not offered: the bill is closed |

The first column is today's rule. The second column's Keep as tip permission is this design's call:
the next day it is a money decision for whoever may refund.

**Keep as tip on a bill with nothing on it.** Today the server refuses it (`bill.tip_needs_a_sale`:
"there is no sale to tip on"). The builder finds out whether a tip can be recorded and reported with
no sale. If it can, Keep as tip is offered there like anywhere else. Otherwise only Refund is offered
on such a bill, and the Find a bill list says why in one line.

**7 December owner decision.** On the bill and in Finish, cash-only excess and a bill whose total
is zero show the overpayment and Refund. See the [Finish amendment](../plans/2026-12-07-f-overpaid-finish.md#owner-review-amendment-7-december).

## 9. Words

One name for the money, one for each action. English and Spanish:

| Where | English | Spanish |
| --- | --- | --- |
| Totals line | Overpaid €10.00 | Pagado de más 10,00 € |
| Buttons | Refund €10.00 · Keep €10.00 as tip | Devolver 10,00 € · Dejar 10,00 € de propina |
| Under the buttons | Either one closes Bill 1 at €50.00. | Cualquiera de las dos cierra la Cuenta 1 por 50,00 €. |
| Bill picker | Bill 1 · €10.00 overpaid | Cuenta 1 · 10,00 € de más |
| Finish | Bill 1 is overpaid by €10.00. Refund it or keep it as a tip to finish the table. | En la Cuenta 1 se han pagado 10,00 € de más. Devuélvelos o déjalos de propina para cerrar la mesa. |
| Refund window title | Refund €10.00 overpaid on Bill 1 | Devolver 10,00 € pagados de más en la Cuenta 1 |
| Over the other payments | Refund a different payment instead | Devolver otro pago |
| Refund reason | Overpaid | Pagado de más |
| Last-dish move | Bill 1 will have nothing left on it, and €20.00 paid. · Move the whole bill instead · Move the dish anyway | A la Cuenta 1 no le quedará nada y tiene 20,00 € pagados. · Mover toda la cuenta · Mover el plato igualmente |
| Cancel window | Cancel and refund €10.00 · Cancel, keep it on the bill | Cancelar y devolver 10,00 € · Cancelar y dejarlo en la cuenta |
| Find a bill group and row | Overpaid bills · Table 7 · Bill 1 · Tue 1 Dec · Overpaid €10.00 | Cuentas pagadas de más · Mesa 7 · Cuenta 1 · mar 1 dic · Pagado de más 10,00 € |
| The same row for a Counter order | Counter · Ana's order · Tue 1 Dec · Overpaid €10.00 | Mostrador · Pedido de Ana · mar 1 dic · Pagado de más 10,00 € |
| Handed over, overpaid | This order is overpaid by €10.00. Refund it or keep it as a tip to hand it over. | En este pedido se han pagado 10,00 € de más. Devuélvelos o déjalos de propina para entregarlo. |
| Sales line and section | Cash refunds for card payments · Overpaid, not yet settled | Devoluciones en efectivo de pagos con tarjeta · Pagado de más, sin resolver |
| Under the cash refunds line | Cash from the drawer used to refund card payments. The Cash row above is already €7.00 lower because of it. | Efectivo del cajón usado para devolver pagos con tarjeta. La fila de Efectivo de arriba ya es 7,00 € más baja por ello. |
| Under the overpaid table | This money was paid, so it is included in the Cash and Card rows above. If it is refunded later, it comes off the takings of the day it is refunded. | Este dinero se cobró, así que está incluido en las filas de Efectivo y Tarjeta de arriba. Si se devuelve más tarde, se descuenta de los cobros del día en que se devuelve. |
| Overpaid table's columns | Bill · Day · Overpaid · Total | Cuenta · Día · Pagado de más · Total |
| The alert (2 or more) | 2 bills were overpaid and are not settled yet. Their receipts were issued when the day closed. Settle them in Find a bill on a till. | 2 cuentas se pagaron de más y aún no se han resuelto. Sus tickets se emitieron al cerrar el día. Resuélvelas en Buscar cuenta en una caja. |
| The alert (1) | 1 bill was overpaid and is not settled yet. Its receipt was issued when the day closed. Settle it in Find a bill on a till. | 1 cuenta se pagó de más y aún no se ha resuelto. Su ticket se emitió al cerrar el día. Resuélvela en Buscar cuenta en una caja. |
| Cancel window, above the choices | Bill 1 is already paid. Cancelling leaves €22.00 overpaid. | La Cuenta 1 ya está pagada. Al cancelar quedan 22,00 € pagados de más. |
| Under "Cancel, keep it on the bill" | It counts towards anything they order next. | Vale para lo que pidan después. |
| Settle view, under the buttons | Needs Refund payments permission, or a PIN from someone who has it. | Hace falta permiso para devolver pagos, o el PIN de alguien que lo tenga. |
| Settle view, under its title | Tue 1 Dec · receipt A/1043 issued when the day closed | mar 1 dic · ticket A/1043 emitido al cerrar el día |
| Finish window title, Handed over title | Finish Table 7 · Hand over Ana's order | Cerrar la Mesa 7 · Entregar el pedido de Ana |

**21 December owner question** ("Where is the refund to card option?", A2118 #6488). Refund on the
bill, the Counter and Finish can say **Refund €10.00 to the card** («Devolver 10,00 € a la tarjeta»)
or **Refund €10.00 in cash** («Devolver 10,00 € en efectivo»).

Words that go everywhere they appear for this money: "over" on its own, "the extra", "more than this
bill comes to", "Paid over the total", "holds money", "Held to give back", "money to return", "give
back" in the guides, and "Refund" used as a status in a list. Old refusal wording for the rule this
replaces is deleted: `bill.received_exceeds_total_excess`, `_line_excess`, `_send_excess`,
`_merge_excess`, `bill.edit_below_advances`, `table.finish_overpaid`, `table.finish_overpaid_give_back`,
`table.finish_bill_holds_money`, `table.overpaid_day_closed` and `_invoice`, and any server code that
raises them only for this rule.

The staff guides (`apps/server/src/guide/{en,es}/table-service.md` and `sales.md`) are rewritten to
match, in both languages, with no hidden rules (such as "unless it refunds no more than the bill was
paid over its total").

## 10. Approaches considered for the day close

- **A. The bill closes and the money becomes a separate entry** (chosen by the owner). Everything about
  the meal lands on the day it was eaten; settling shows on the day it is settled. Costs a new place to
  keep the entry, and teaching the refund route to refund from it.
- **B. The table is freed but the bill stays open with the money on it.** Reuses what is on `main`
  (refunding up to the extra on a bill the day close issued). But the bill would count as closed on
  the day it is settled, putting a meal in another day's "Bills closed", and its receipt would show
  unpaid until then. Cheaper, about a third of A, with oddities that show in Sales.
- **C. Keep it as a tip automatically at the close, with a way to undo.** Ruled out: the owner wants
  the choice made deliberately the next day.

## 11. For the builder

**22 December 2026 amendment.** The owner said “no, it's fine to open it. it doesn't change what has been paid. maybe the waiter wants to remove an incorrect discount which will use the overpaid amount up”.
Count the money set aside once when you reopen the bill. Only the excess over the revised total
remains available to refund or keep. Wait for any payment or refund in progress.

**This touches fiscal invariants, and it changes what landed in six pull requests on `main`**
(#4845, #4855, #4914, #4922, #4952, #4982). It takes the full review, and the owner lands it. Nothing
is live, so there is no data to carry forward (CLAUDE.md, "No backwards-compatibility … until Waitron
is in production"). A schema change rebuilds the set's starting migration.

**Storing the overpaid entry (this design's suggestion; the builder may choose otherwise and say
why).** Add a third bucket to `bill_payments` beside `applied` and `tip`, say `held`: money received
that is neither the sale nor a tip. At the day close, the overpaid amount moves from `applied` to
`held` on the bill's received payments, newest first, the same way Keep as tip moves it to `tip`
today (`keepOverpaidAsTip`, `bill-overpaid.ts`). The sale's coverage check
(`sale_settlements_check_coverage`, `packages/db/triggers/core.sql`) then holds exactly, and the
list is every bill payment with `held` above zero. Settling moves `held` to `tip`, or refunds it. The
payment invariants in `core.sql` (`applied + tip` unchanged when moving between them; `applied` never
below what refunds have taken from it) must be extended to the three buckets, and refunds must say
which bucket they take from.

**What must change, at least** (the builder traces every consumer before changing a field's meaning):

- `close-of-day.ts` `issueBillAtClose`: settle the sale at its total, move the rest to `held`, finish
  the party. The empty-bill case closes with no sale. The advance case corrects advances first
  (section 7) rather than being refused by pricing (`advance.exceeds_bill`).
- Reports that date a bill by its settlement (`packages/reporting/src/closed-bills.ts`, and what PR 2
  changed so the bill counted as closed on the day the extra went back): date it by the day close.
- Cash-up and takings (`packages/reporting/src/cash-up.ts`): money moved to `held` stays in expected
  cash and card takings until refunded; a tip from `held` counts in tips on the day it is kept.
- The Sales line, the Overpaid section and their notes; the alert (`overpaidBillAlertSource`,
  `alert-sources.ts`, and its words in `apps/dashboard/src/i18n/alert-messages.ts`) becomes one alert
  that counts the entries still waiting, instead of one per open bill.
- Remove the refusals: `refuseMoveLeavingMoney` (`bill-actions.ts`), `refuseBelowAdvances` on edits,
  Finish's overpaid refusal, Print's refusal while overpaid (replaced by the question).
- Advances: the automatic correction at settlement (section 7), reusing the advance-refund route's
  corrective, for a refund, a tip or the close. The database rule that money moves to a tip only on
  payments with no recorded tender (`bill_payments_guard_update`, `core.sql`) must allow it for an
  advance's payment once its receipt is corrected.
- Build order: the advance-as-full-invoice work (ADVISER-ADVANCES piece 1b, planned 2 December)
  changes the same advance paths. Whichever lands second rebases onto the other; the watcher orders
  them.
- Till: the totals block (section 3) replaces `bill-money-notice.ts`'s box; Refund opens the refund
  window directly (today `#openRefund` in `till-app.ts` goes through `#openBillPaying`); the cancel
  window's new choices on an open bill (`cancel-item-dialog.ts`); the last-dish move prompt; Finish's
  question; Find a bill's Overpaid bills group and its settle view; the Counter screen's totals
  block and the question at Handed over (section 5a).
- Day close for Counter orders: today the close only reaches bills that belong to a seated party
  (`dueBills` and `readCloseableBill` in `close-of-day.ts`), so a released Counter order is never
  reached. It must reach a Counter order still overpaid, and only that, with whatever else a Counter
  order needs to be closed there (the builder finds out what "done" means for one).
- Words (section 9) in `apps/till/src/i18n/strings.ts`, `apps/dashboard/src/i18n/strings.ts`, the
  alert messages and the guides; `refund-wording.test.ts` keeps guarding Refund/Devolver.

**Left to the builder:** how the work splits into pull requests (a rough guess: server day close and
storage; server refusals and advances; till bill, refund and Finish; till Find a bill, dashboard and
guides); the exact layout of the totals block within the design system; how many payments the
several-payments chooser shows before scrolling.

**Effect on work in flight.** PR 4c (#4998, lane F) builds on the old model. The owner chose to set
it aside (2 December: "Set it aside"): it is closed without landing, and this design is built from
`main`. Its capture setup and tests may be reused. The watcher relays this to lane F. The backlog entry (`docs/backlog.md`, "Overpaid open bills")
points here; the watcher replaces lane F's OVERPAID-BILLS queue entry with the build of this design.

The 24 November design gets a dated pointer to this one. Its sections 3, 4 (Keep as tip and the
open-bill windows), 6, 7, 8 and 11 are replaced; its section 9 (cash back for a card) and section 10
(what is filed) stand, except that a correction to an advance (section 7 here) is now filed when the
money is settled.

## 12. How it looks

The owner approved these drawings on 2 December, late (section 0). They are web pages in
`~/waitron-campaign-shared/mockups/2026-12-02-overpaid-bills-simpler/html/`, with pictures beside
them at 1024 and 390 pixels wide in English and Spanish (`<page>-<en|es>-<width>.png`). They are
not committed. The pages use the design system's own colour and size tokens, so a built screen
should match them by eye. Every pull request that builds a screen shows it beside its drawing,
light and dark, at 390 and 1024 pixels, and passes a design review against the drawing before it
lands. Where the drawings and this text disagree, the text wins; where the text is silent, follow the
drawing.

**Everywhere.** The two answers are always a pair of equal-width secondary buttons (white fill,
1-pixel border, bold text, at least 44 pixels tall), Refund first, then Keep as tip. They sit side by
side when both labels fit and stack full-width on a phone. Neither is the primary colour: neither
answer is the expected one. Every button label carries its amount. Amounts never wrap onto a
second line. No icons are added beyond those named here.

**1. The bill's totals** (`1-bill`). At the bottom of the bill's scrolling list, after New order,
separated from it by a 1-pixel border: rows **Total** and **Paid**, each with the label in muted
bold on the left and the amount in bold on the right. Then another 1-pixel border, and **Overpaid**:
its label in ordinary text colour, bold, and its amount one size larger than Total's (the
extra-large font size token). Then the button pair. Under the buttons, centred, in small muted text:
"Either one closes Bill 1 at €50.00." The old box between the order and the totals is gone. The bill
picker reads **Bill 1** in bold, then "· €10.00 overpaid" in muted text. The footer has Send only; no Pay while overpaid. Not
overpaid but part-paid: Total, Paid, then **Still to pay** in the place of Overpaid, with no line,
buttons or note under it.

**2. The refund window** (`2-refund`). A centred dialog over the dimmed till (a sheet from the
bottom on a phone). Title: "Refund €10.00 overpaid on Bill 1", with the close cross. First, the
payment Waitron chose, as a card-shaped row: a card or cash outline icon on the left, the payment's
name in bold ("Card ending 0817") with "Paid €25.00 · 21:04" under it in small muted text, and a
filled primary-colour circle with a white tick on the right. The row has a 2-pixel primary-colour
border. Under it, small muted bold text "Refund a different payment instead", then the other
payments in one bordered list, each row the same shape with a chevron (›) on the right instead of
the tick. A tap on one makes it the chosen row and moves the old one into the list. With only one
payment, the heading and list are not shown. Then the amount field, filled in with the overpaid
amount and required. Then **How it goes back** as radios (Back to the card, chosen; In cash
instead, with the hint "Needs a PIN with Refund payments permission."), shown only for a card
payment on a till that can pay out cash. Then a plain line "Reason: Overpaid" (muted label), not a
field. Footer: Cancel (secondary) and "Refund €10.00" (primary), at the right.

**3. The cancel window** (`3-cancel`). Today's cancel window, with the dish name and price in bold
at the top, then "Has preparation started?" as two joined buttons (Yes, No), then "What happens to
the charge?" with, under the question, a muted line "Bill 1 is already paid. Cancelling leaves
€22.00 overpaid." The two radios: "Cancel and refund €22.00" (chosen when the dialog opens) and
"Cancel, keep it on the bill" with the muted hint "It counts towards anything they order next."
under its label. Then the reason field. Footer: Back, and a primary button that repeats the chosen
radio's label.

**4. Moving the last dish** (`4-move-last-dish`). In the move window, after the dish list and
"Move them to", pressing Move shows a block in the warning tint (no border), with one bold sentence,
"Bill 1 will have nothing left on it, and €20.00 paid.", and two buttons: "Move the whole bill
instead" (primary, first) and "Move the dish anyway" (secondary). It takes the place of the Move
button; Back stays in the footer.

**5. Finish and Handed over** (`5a-finish`, `5b-handed-over`). Finish's window lists the table's
bills: a settled bill is one row, its name and total on the left and "Paid ✓" in muted text on the
right. Each overpaid bill is a bordered block on a white fill with the sentence from section 9 and
the button pair. "Finish table" stays disabled until every block is answered; an answered block
becomes a settled row. Handed over shows the same block on its own, under the title "Hand over Ana's
order", with Back in the footer.

**6. Find a bill** (`6a-find-bill`, `6b-settle`). Under the search field, a group heading
"OVERPAID BILLS" in the existing small, muted, capitals style, then the entries in one bordered,
rounded list. Each row: the bill in bold ("Table 7 · Bill 1", or "Counter · Ana's order"), the day
under it in small muted text; on the right "Overpaid" in small muted text above the amount in bold;
then a chevron. The usual "Newest first" list follows. The group is not shown when it is empty.
Opening a row shows a dialog titled with the bill, its day and receipt under the title in muted
text, then Total, Paid and Overpaid exactly as on the bill (item 1), then the bill's payments as a
plain list (icon, name, time, amount on the right; no ticks or chevrons), then the button pair, then
a centred muted line saying who may do it (section 9). Footer: Close.

**7. Sales & takings** (`7-sales`). The alert sits at the top of the page in the warning tint with
the round warning mark, its last sentence in bold. Under the Tender by device table: the "Cash
refunds for card payments" line, label left and amount right in bold, with its note in small muted
text under it. Then a section headed "Overpaid, not yet settled" in the report's existing section
heading style, a table in the report's existing table style with columns Bill, Day and Overpaid
(amounts right-aligned) and a bold Total row, and its note under the table in small muted text.

## 13. Keep as tip on every bill (20 December 2026)

**23 December 2026 · Box only.** After you close a bill again, the box can keep the
whole overpayment as a tip, including money set aside at day close. The 22 December note about
Refund alone still applies to the table screens until lane H adds the buttons. [Keep after closing again](../plans/2026-12-22-a2256-keep.md).

_23 December 2026 (A2256 H2). With Take payments, you can now keep the whole overpayment
as a tip wherever the bill, Finish table or Handed over offers Refund after closing again.
[Refund choices](../plans/2026-12-22-a2256-refunds.md)._

**22 December 2026 amendment.** The owner’s decisions in [section 6](#6-the-day-close-and-the-overpaid-bills-list)
and [section 11](#11-for-the-builder) apply here too. If the guest paid €50 for a €40 bill and
the corrected total is €45, you can still keep or refund €5. At €50 there is nothing left to decide.

> 22 December 2026 · [A2256](../plans/2026-12-22-a2256-refunds.md) updates the button wording.
> The bill, Finish, Handed over and Find show **Refund €9.50**. You choose where the money goes
> in the refund window.


The owner's reasoning, 20 December: a tip kept in Waitron is recorded and taxed, while a cash
refund takes the money out of Waitron. A refund in cash is also how a waiter could take money, which
is why it needs a permission. So staff should always be able to say what the guest wants, and the
owner should be able to look at every overpaid bill the next morning and refund it in cash there.
On how it is recorded, the owner asked: "why do we record the manager's keep-as-tip but not the
waiter's? … if we do keep it in the system then we need to record it." The owner chose the button
name **Refund in cash**, not "take it out", so that it does not look like a way round tax.

**At the table.** Keep as tip is offered wherever Refund is offered for overpaid money: on the bill,
at Finish and at Handed over. It shows on every bill, whether the guests paid in cash or by card,
and whether or not the venue takes tips. Pressing it:

- records the whole overpaid amount as a tip at once, taken from the bill's payments in the order
  §7 gives (payments without their own receipt first, newest first), cash payments included;
- records who pressed it and when;
- closes the bill at its total and issues its receipt, as today, and finishes the table.

_(2026-12-22, A2118 #6488: not yet on a closed bill, which offers Refund alone. That is the watcher's
call, not the owner's. The "Either one closes" line below was removed at the owner's request, #6723.)_

"Either one closes Bill N" now always shows, because Keep as tip always keeps the whole amount.
`bill.tip_needs_card` goes. The owner's 4 December rule still holds for change from a cash payment:
that money never enters the takings, so nothing is recorded. Overpaid money is already in the
takings, so where it went must be recorded, as a tip or as a refund.

**The Overpaid filter in Find a bill** lists two kinds of row:

- **Tip** (a neutral `wt-lozenge`): overpaid money kept as a tip at the table. The second line
  reads "Tue 1 Dec · Kept as tip by Ana". Nothing needs doing, so the dashboard alert does not
  count these rows.
- **Overpaid** (the money-back tone, as on 7 December): a bill the day close closed while still
  overpaid. The second line reads "Mon 30 Nov · Not decided, closed at the end of the day". The
  alert counts these until each is settled.

**Opening a Tip row** shows Total, Paid and **Tip**, the line "Kept as tip at the table by Ana,
22:41.", the bill's payments, and the buttons **Refund €X in cash** and, when a card paid,
**Refund €X to the card**. There is no Keep as tip button, because the money already is one.

- A refund reverses the tip with a second entry. The tip that was kept is never deleted or edited
  away: the bill's history shows both, "Ana kept €10.00 as tip, 22:41" and "Clinton refunded €10.00
  in cash", with the refund's time. How this is stored is the builder's choice.
- The tip counts in tips on the day it was kept, and the refund is taken off on the day it is made,
  as §6 already does for settling.
- A tip is not part of any receipt or filed record (the filing code in `packages/fiscal-verifactu`
  has no tip), so reversing one changes no receipt and files nothing, except where §7's advance
  correction applies.
  (2026-12-24, A2382: a receipt printed again can now show the kept tip and what was refunded of it.
  Nothing filed changes.)
- **A cash refund of money kept as a tip needs Give cash refunds, or a holder's PIN, whatever day
  the money was paid** (owner, 20 December). Without this, a waiter could mark a cash bill as a tip
  and refund it to themselves the same evening with no PIN. A refund to the card needs only what it
  needs today.

**Opening an Overpaid row** (not decided) shows "Not decided at the table." and the buttons
**Refund €X in cash**, **Refund €X to the card** when a card paid, and **Keep €X as tip**. Keep as
tip there records the tip as at the table, on cash payments too, and the row becomes a Tip row.
A cash refund here needs Give cash refunds already, because the payment was received on an earlier
day (§2.6 of the one refund window design).

**Words.**

| Where | English | Spanish |
| --- | --- | --- |
| Buttons on a list row | Refund €10.00 in cash · Refund €10.00 to the card · Keep €10.00 as tip | Devolver 10,00 € en efectivo · Devolver 10,00 € a la tarjeta · Dejar 10,00 € de propina |
| Badge and totals line | Tip | Propina |
| Second line of a Tip row | Tue 1 Dec · Kept as tip by Ana | mar 1 dic · Dejado de propina por Ana |
| Second line of an Overpaid row | Mon 30 Nov · Not decided, closed at the end of the day | lun 30 nov · Sin decidir, cerrada al cerrar el día |
| In the opened row | Kept as tip at the table by Ana, 22:41. · Not decided at the table. | Dejado de propina en la mesa por Ana, 22:41. · Sin decidir en la mesa. |
| Under the buttons | A cash refund needs Give cash refunds, or a PIN from someone who has it. | Una devolución en efectivo requiere Dar devoluciones en efectivo, o el PIN de alguien que lo tenga. |
| Finish, a bill answered with Keep as tip | Bill 3 · €46.00 … €4.00 kept as tip ✓ | Cuenta 3 · 46,00 € … 4,00 € de propina ✓ |

**Drawings**, approved with this section, are web pages in
`~/waitron-campaign-shared/mockups/2026-12-20-keep-as-tip-always/html/`, with pictures beside
them: `1-finish`, `2-find-bill`, `3-settle-tip` (a card bill kept as a tip), `4-settle-not-decided`
and `5-settle-tip-cash` (a cash bill kept as a tip), in English at 1024 and 390 pixels, Spanish at
390, and dark at 1024. They are not committed. Where they and this text disagree, the text wins.

**For the builder.** This changes built behaviour and is fiscal-adjacent, so it takes the full
review and the owner lands it. At least:

- `keepOverpaidAsTip` (`apps/server/src/bill-overpaid.ts`) takes cash payments too and keeps the
  whole amount; `bill.tip_needs_card` and its till wording go.
- The database guard `bill_payments_guard_update` (`packages/db/triggers/core.sql`) lets a tip grow
  only on a payment with no recorded tender. It must allow overpaid money to become a tip on a cash
  payment, and a refund to take a kept tip back out, while still refusing a tip from change.
- The refund permission rule (`apps/server/src/refund-permission.ts`) adds: cash out of money kept
  as a tip needs `sale.refund` whatever the day.
- The till shows Keep as tip on every overpaid bill; the guides (`apps/server/src/guide/{en,es}`)
  drop "card payments only".
- The list, the day close's `held` money and the alert are still to build (§§6 and 11); build them
  with this section.

