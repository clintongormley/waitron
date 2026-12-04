# O10c Counter Paid design B

After paying for dishes on a sent Counter order, staff can hand over the paid order and take the
next payment. This amends only the Counter part of [the O10c plan](2026-12-03-h-o10c-items-paid.md)
in PR #5090. The owner's 4 December choice, recorded in lane H `questions.md` at 11:25, is “the
table's Paid screen in Counter words, plus a Handed over button on the paid card”. The frames are
s1–s4b in `~/waitron-campaign-shared/mockups/2026-12-04-counter-part-payment/NOTES.md`.

**Decision needed before the build.** s4a and s4b assume staff can add dishes to a Counter order
that is already sent. Pay for items restores its source to `placed` (`apps/server/src/sent-order-open.ts:56`).
The Counter locks its menu in collect (`apps/till/src/screens/till-counter-screen.ts:277`), and the
server's “freezes composition” test in `working-order.pay-and-dispatch.test.ts` asserts
`working_order.not_open` when saving changed lines. A new menu click handler alone cannot deliver
s4a or cause a change that s4b can read. Recommend keeping the current write rule in #5090 and
getting a separate decision on adding dishes to sent orders. The build below depends on that cut
being cleared. The source order stays available for its existing actions, with the note naming the
last split's paid dishes and order number during this visit, without an amount.

0. Rebase the conflicting branch on main and install from the lockfile. Check the `till-app.ts`
   and `bill-pay-dialog.ts` caps on that tip before editing.
1. Start red in `apps/till/src/till-app-counter-payment-window.test.ts`. Replace the old summary
   assertions. Pin immediate cash and later card Paid, the actual paid order and slip IDs, an
   inherited hand-over, and a refusal on the card followed by success. Keep decline and receipt
   assertions. Assert that the header returns to the Counter list, the foot opens the source order
   or its Pay in Items or Whole bill, and final Paid returns to Counter. Check that the wide Paid
   pane fits the existing split layout and leaves the menu outside its bounds.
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
   source's known collected state. Initially missing rows can be zone-filtered. A successful
   same-scope refresh can confirm a previously seen settled Waiting row left after hand-over.
4. Reuse `widgets/settlement-document-dialog.ts` and its `till-paid-screen` in a named Counter
   order-pane slot in `screens/till-counter-screen.ts`. The modal wrapper blocks outside clicks.
   Replace the basket, total and payment cells while Paid is shown. Focus the Paid header on entry
   and wire Counter Back through its normal navigation and Escape handling. Reuse `paidCard` and
   `remainingDishes` in `widgets/items-paid.ts` with Counter order labels and a source-read retry.
   Keep the other Paid callers' back behavior. Remove the old summary and labels from
   `payment-taken.ts`, `bill-pay-dialog.ts`, `items-paid.ts` and both locales. Update both guides,
   the design system and the O10c backlog note.

Budget about 330 added product and 200 added test lines, with about 45 and 50 removed respectively.
Keep payment, issuance, filing and hand-over rules. Run the changed browser files, Paid accessibility,
Till types, Server Items cases and the queue's fiscal and published-menu gates. Compare the cleared
frames at 390, 1024 and 1440 px, English and Spanish, light and dark. Lane P reviews the pictures
before owner review and landing. Use two Claude run-it reviews.
