# O10c Counter Paid design B

After paying for dishes on a sent Counter order, staff can hand over the paid order, take the next
payment or add to the original order. This replaces the Counter part of [the O10c plan](2026-12-03-h-o10c-items-paid.md)
in PR #5090. The owner's 4 December choice, recorded in lane H `questions.md` at 11:25, is “the
table's Paid screen in Counter words, plus a Handed over button on the paid card”. Follow s1–s4b in
`~/waitron-campaign-shared/mockups/2026-12-04-counter-part-payment/NOTES.md`, including the last
**Pay the rest** payment. Keep the table half and payment paths outside this sent-order flow.

0. Rebase the conflicting branch on main and install from the lockfile. Check the `till-app.ts`
   and `bill-pay-dialog.ts` caps on that tip before editing.
1. Start red in `apps/till/src/till-app-counter-payment-window.test.ts`. Replace the old **Dishes
   paid** and **Still on this order** assertions. Pin immediate cash and later card Paid, the actual
   paid order and slip IDs, and a hand-over refusal in the card row followed by success. Pin an
   already handed-over source. Keep decline and receipt assertions. Check that Next guest opens
   Items, Pay the rest opens Whole bill, and final Paid returns to the Counter list. Test s4a with
   a wide-menu click reaching the source order and s4b with a live add leaving Paid visible and
   updating the highlighted row, subtitle and amount together.
2. In `till-app.ts` reuse `#showPaidTicket`, `SettlementDocument.keepsBasket` and the existing slip
   and delivery handling. Derive the numbers from the filed ticket and the source order. Keep the
   immediate Counter owed-print request on the paid ID and the existing fallback if Paid cannot
   open. Use the existing Counter order and balance reads with `queuedLiveRefresh` and its order
   events while Paid is open. Drop any answer from a previous order or visit. Use the source read
   for all remaining figures. Keep the s4a note from the latest split's filed ticket and selected
   dishes on this device for that order visit. Keep it through the add, with no amount.
3. Reuse `#onHandOverOrder` and its `markCollected` request. Share the button from
   `widgets/counter-waiting.ts`. Give Paid the outcome so failure stays in the card row and the
   button remains. Use a current Waiting row's `canHandOver` and the source's known collected
   state. Waiting is zone-filtered, so a missing row alone cannot establish hand-over. A successful
   same-scope refresh can confirm the departure of a settled row previously seen as eligible. If
   existing reads cannot establish the states required in the frames, raise that before a server
   contract change.
4. Reuse `widgets/settlement-document-dialog.ts` and its `till-paid-screen` and `widgets/items-paid.ts`
   content. Put a non-modal Counter Paid view of that host into the order pane in
   `screens/till-counter-screen.ts`. The current `wt-dialog` is modal even when it is visually
   inset, so the existing wrapper would block a menu click. Replace basket, total and payment
   cells while Paid is shown. Leave the live menu on wide screens and fill the pane on phones.
   Give `widgets/paid-screen.ts` a distinct Counter header back, with existing callers checked in
   `paid-screen.test.ts`. Reuse the shared cash-change, card and row pieces. Remove the improvised
   summary from `payment-taken.ts`, `bill-pay-dialog.ts`, `items-paid.ts` and both locales in
   `i18n/strings.ts`. Update both table-service guides, `design-system.md` and the O10c backlog note.

Budget about 330 added product and 200 added test lines, with about 45 and 50 removed respectively.
No migration or change to payment, receipt issuance, filing or hand-over rules. Run the changed
browser files, Paid accessibility, Till types, Server Items cases and the queue's unchanged fiscal
and published-menu gates. Compare B and s4a at 390, 1024 and 1440 px, in both languages and themes.
Lane P reads before the owner sees the pictures and the PR lands. Use two Claude run-it reviews.
