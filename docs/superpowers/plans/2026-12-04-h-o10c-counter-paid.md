# O10c Counter Paid design B

After paying for dishes on a sent Counter order, staff can hand over the paid order and take the
next payment. This amends only the Counter part of [the O10c plan](2026-12-03-h-o10c-items-paid.md)
in PR #5090. The owner's 4 December choice, recorded in lane H `questions.md` at 11:25, is “the
table's Paid screen in Counter words, plus a Handed over button on the paid card”. The frames are
s1–s4b in `~/waitron-campaign-shared/mockups/2026-12-04-counter-part-payment/NOTES.md`.

The watcher cleared this Paid slice on 4 December at 11:46, after the owner chose
“Allow it” for adding dishes to a sent Counter order. Frames s4a and s4b belong to O10d, its
own PR and plan. Here the source order retains its existing actions and shows the last split's
paid dishes and order number during this visit.

0. Rebase the conflicting branch on main and install from the lockfile. Check the `till-app.ts`
   and `bill-pay-dialog.ts` caps on that tip before editing.
1. Start red in `till-app-counter-payment-window.test.ts` for immediate cash and later card Paid,
   the receipt and slip IDs, header Back to Counter, and the Items, Whole bill and source-order
   routes. Keep the existing decline and receipt assertions. Check at till width that Paid fits
   the order column. In `widgets/items-paid.test.ts`, check Counter wording, the remaining rows,
   and hand-over available, completed and refused. Keep the table Back assertion in
   `widgets/paid-screen.test.ts`.

2. In `till-app.ts`, send confirmed Counter Items through the immediate `#onBillPaid` and later
   `#onPendingEnded` gates to `#showPaidTicket`. Pass `keepsBasket` through `PaidTicketContext`.
   Use the filed ticket's order number, the Counter source's number, lines and balance, and the
   existing slip and delivery handling. The paid order keeps its immediate owed-print request,
   including the fallback if Paid cannot open. Avoid another request through close. Follow
   `watchCounterOrders` while Paid is open. Refresh Waiting and the source balance and lines, with
   the existing Counter failure handling and protection against replies from a previous visit.
3. In `state/paid-settlement.ts` and `till-navigation.ts`, reopen Counter Pay on `returnTo` with the
   requested way and reuse the Counter list route for header back. Reuse `#onHandOverOrder` and
   `markCollected`. Share its Waiting button. Keep a refusal in the card row, and show Handed over
   on success or an already-collected response. Use a current Waiting row's eligibility and the
   source's known collected state. The watcher’s 12:30 review decision moved confirmation of
   hand-over elsewhere to O10d because Waiting omits both collected and unticketed settled orders.
4. Reuse `widgets/settlement-document-dialog.ts` and its `till-paid-screen` in a named Counter
   order-pane slot in `screens/till-counter-screen.ts`. The watcher’s 12:30 review decision keeps
   the till bar available. Close Paid when opening another screen, changing zone or switching tab.
   Replace the basket, total and payment cells while Paid is shown. Focus the Paid header on entry
   and wire Counter Back through its normal navigation and Escape handling. Reuse `paidCard` and
   `remainingDishes` in `widgets/items-paid.ts` with Counter order labels and a source-read retry.
   Keep the other Paid callers' back behavior. Share the existing Cash panel in
   `widgets/cash-pay.ts`, adding tendered cash to its Paid use from the confirmed payment
   (main has the original Cash panel and no shared version). Receipt-delivery and invoice-email
   controls still use their existing pop-ups. Keep new wiring in small files outside
   `till-app.ts` and `bill-pay-dialog.ts`. Remove the old summary and labels from
   `payment-taken.ts`, `bill-pay-dialog.ts`, `items-paid.ts` and both locales. Update both guides,
   the design system and the O10c backlog note.

Budget about 330 added product and 200 added test lines, with about 45 and 50 removed respectively.
Keep payment, issuance, filing and hand-over rules. Run the changed browser files, Paid accessibility,
Till types, Server Items cases and the queue's fiscal and published-menu gates. Compare the cleared
frames at 390, 1024 and 1440 px, English and Spanish, light and dark. Lane P reviews the pictures
before owner review and landing. Use two Claude run-it reviews.
