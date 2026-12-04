# O10c Counter Paid design B

After paying for dishes on a sent Counter order, staff can hand over the paid order, take the next
payment or add to the original order. This replaces the Counter part of [the O10c plan](2026-12-03-h-o10c-items-paid.md)
in PR #5090. On 4 December the owner picked B, “the table's Paid screen in Counter words, plus a
Handed over button on the paid card”, recorded in lane H `questions.md` at 11:25. The approved
Counter frames and actions are in `~/waitron-campaign-shared/mockups/2026-12-04-counter-part-payment/NOTES.md`,
scenarios s1–s4b. The final **Pay the rest** payment in this flow shows Paid with **Back to Counter**.
The existing payment paths outside this sent-order flow and the table half stay in their scope.

1. In `apps/till/src/till-app-counter-payment-window.test.ts`, start with the sent Items cases.
   Assert Paid replaces Pay on immediate and later approval, with the paid order number, amount,
   dishes and slip ID. Use the existing Pay entry for **Next guest** and **Pay the rest**, with
   Items and Whole bill selected respectively. The final successful payment shows all paid and
   returns to the Counter list. Keep the existing decline and receipt assertions. Cover the paid
   card's hand-over request, its refusal and subsequent success, and the inherited collected state.
2. In `till-app.ts`, route confirmed payments from this Counter flow out of the Pay window, keeping
   the same-order and session checks after reads. Put the Counter Paid state and callbacks in
   `state/counter-paid.ts`, reusing `state/items-paid.ts`, the Counter loader and the hand-over
   handler. Use the filed ticket's order number for the paid order and the actual source order's
   number for the original. Use the existing Waiting refresh for the settled Counter order's
   hand-over state. Only act on a successful, current read of the order list, and only send the
   existing collect call when that paid order can be handed over. Keep the existing owed receipt
   request and delivery and slip paths with the confirmed order and payment IDs. Reuse the current
   Counter order and balance reads for the remaining rows and amount. Drop answers after leaving
   Paid. Pin an external dish addition changing the remaining rows and amount with Paid still
   visible, and a menu tap opening the source order with the added dish in the wide Counter test.
3. Mount the shared `till-paid-screen` in `screens/till-counter-screen.ts`'s order pane, filling the
   phone and leaving the menu live on a till. Reuse `widgets/items-paid.ts` for the card and rows,
   the shared amount and foot controls, and Counter's hand-over action styling. In `widgets/paid-screen.ts`
   use the existing header back and distinguish it from the optional foot back where Counter needs
   both. Add Counter words in `i18n/strings.ts`. Remove the improvised summary from
   `widgets/payment-taken.ts` and `widgets/bill-pay-dialog.ts`. Keep the amount and change from the
   payment and all remaining figures from the source order. The source order's note names the paid
   dishes and their order number without an amount. Update the English and Spanish table-service
   guides, `docs/developers/design-system.md` and the existing O10c note in `docs/backlog/menu.md`.

Budget for this amendment is about 330 added product lines and 200 added test lines, with an
estimated 45 product lines and 50 test lines removed. Keep both existing file caps. No migrations,
new payment rules, or changes to fiscal receipt issuance, filing or hand-over rules. If the existing
reads and calls cannot supply the design, take that finding to the watcher before changing a server
contract. Rebase the conflicting PR and install from the lockfile. Run the changed browser files,
Paid accessibility, Till types, Server Items cases and the queue's unchanged fiscal and published
menu gates. Compare B and s4a at 390, 1024 and 1440 px, in both languages and themes. Get Lane P’s
read before owner picture review and landing. Use two Claude run-it reviews for the revised PR.
