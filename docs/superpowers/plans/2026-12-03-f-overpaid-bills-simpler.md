# Overpaid bills implementation plan

Staff see **Overpaid** on table and Counter bills. The money counts towards more dishes until staff refund it or keep it as a tip. Day close settles the meal on its business day and frees the table. The manager settles what is left in **Find a bill** on the day they act.

Build on main from the [design and drawings](../specs/2026-12-02-overpaid-bills-simpler-design.md) and [earlier design §§9–10](../specs/2026-11-24-overpaid-open-bills-design.md) as amended. On 2 December the watcher recorded that the owner “approved a simpler redesign” (22:06) and “approved the look” (22:21) in Lane F’s questions.md. The owner’s choices are in design §0. Each PR has three hours to open. Estimates are product lines plus test lines, before generated migrations.

1. **See and settle an overpayment during service** (400 + 220). Share the table and Counter totals and actions, label the picker and hide Pay while overpaid. Open the refund dialog directly with the Overpaid reason and an eligible cash payment or the newest eligible card. Reuse the current refund, tip and receipt paths. Drawings 1–2. See the [PR 1 plan](2026-12-03-f-overpaid-bills-service-totals.md) for reader-card digits and the shared refund flow. Staff can see the amount paid and refund eligible payments or keep an eligible overpayment as a tip from the bill.
2. **Cancel, move and finish during service** (420 + 250). When a cancel would leave an overpayment, offer Cancel and refund or Cancel, keep it on the bill. Refund uses the balance after the edit. Offer to move the whole bill before moving its last dish. If emptied, the source keeps its money and offers Refund with a reason why tip is unavailable. Reuse the question for every overpaid bill at Finish, the selected bill at Print and the Counter order at Handed over. Hide Left without paying for an overpaid bill. Delete `bill.received_exceeds_total_excess`, `bill.received_exceeds_total_line_excess`, `bill.received_exceeds_total_send_excess`, `bill.received_exceeds_total_merge_excess`, `table.finish_overpaid`, `table.finish_overpaid_give_back` and `table.finish_bill_holds_money`. Give the unpaid-departure dialog its own wording for the still-valid `bill.payments_received` refusal. Keep the money-in-flight, paid-merge and service-mode guards. Reuse `cancel-item-dialog.ts`, `finish-table-dialog.ts` and Server’s `bill-actions.ts`, `party-close.ts` and `meal-end.ts`. Check the empty source and a partial refund during Finish in Till’s `till-app-{meal-end,move-dishes}.test.ts` and Server’s `{line-cancel-api,move-dishes,counter-handover}.test.ts`. Empty bills remain open at cutover through PR 5. Drawings 3–5b. Staff can choose what to do with the overpayment when they cancel, print, finish or hand over, and move the last dish while leaving its payment on the source bill.
3. **Settle payments that have their own receipts** (430 + 280). Reuse `bill-advances.ts`, `bill-overpaid.ts`, `bill-refunds.ts` and corrective filing and delivery. A live refund or tip authorised under §8 corrects only the amount used on that advance. Keep general invoice correction permissions. On card recovery use the saved refund amount and outcome. For tip and later for day close, use ordinary payments newest first, then advances newest first. Adjust the tender guard and rebuild core’s baseline. Remove `refuseBelowAdvances` and its `bill.below_advances` refusal (§9 calls it `bill.edit_below_advances`) after tracing callers, once both live answers work and `issueBillAtClose` returns `left_open` without issuing below the advances. Change the named close expectation in `advance-final.test.ts` accordingly. Check the €4 correction on a €15 advance for an €11 meal, the lost reply and the no-filing edit in `{advance-corrections,bill-overpaid,bill-refunds.card}.test.ts`. Coordinate ADVISER-ADVANCES 1b with the watcher. Carry the accountant’s open question from §7. Staff can refund or keep as a tip the overpayment from a payment with its own receipt, with Waitron making the correction.
4. **Prepare the settlement** in two PRs. Staff settle the held amount after PR 5 creates it at day close.
   - **4a, payment storage and settlement** (500–600 product + 250–300 test lines). Store held principal, the amount kept as tip and its timestamp on `bill_payments`. Add an immutable held refund amount on `refunds`. Keep gross payment and sale tender fixed. Pending refunds reserve their share. Reuse refund submission and recovery with the saved split. Require a remaining held balance for settlement. Trace gross collection, provider caps and money guards before rebuilding core’s baseline. `bill-refunds.card.test.ts` owns duplicate requests, pending reservations and recovery. Seed held money in the tests. Keep the existing day close and alert until PR 5.
   - **4b, Find a bill and settlement sheet** (240–320 product + about 250 test lines). Build the one list and the 6b sheet below after 4a. The filter ships with the screen in 4b. The new list first gains actual held balances when PR 5 runs day close.
5. **Turn on the new day close and reconcile Sales** (500 + 280). Switch table and overpaid Counter bills together in `close-of-day.ts`. Keep the unsent-dish exception. Before issuing, correct advances through the existing writer in the same transaction and clock reading. Test a reissued full-invoice advance left for later delivery. Close empty bills without receipts, and check whether existing accounting can report their tips before offering that action. Allocate the excess from applied to held before recording tender coverage and stamp the meal settled on its business day. `cash-up.ts` counts all received money on its receipt day and held refunds and tips on their own days. `closed-bills.ts` dates the meal at close. Replace the old per-bill alerts and held-money report with one outstanding count and the selected days’ table. Add the approved cash-for-card note and retire the old issued-bill path `excessOnDayCloseSale` and the `bill.refund_due_open` and `bill.refund_due_issued` alerts that §9 describes. Test in `close-of-day.test.ts`, `report-api.overpaid.test.ts` and `cash-up-tender-refunds.test.ts` with €60 collected, a €50 meal and €10 refunded or tipped next day. Drawing 7. Clear the backlog entry. Managers can settle the held amount in Find a bill and see bills still waiting in Sales & takings after the meal closes.

During service, Take payments permits refunds up to the overpayment and tips. Larger refunds and either later action need Refund payments or its holder’s PIN. Cash for card always needs that PIN and a cash-enabled till. Preserve device and zone checks. Offer tip only where the venue takes tips. Use Refund/Devolver. Remove retired words and refusals as their replacements land, and update the English and Spanish guides with each screen.

Use focused failing tests first. Get Claude’s read and watcher clearance per PR, then two run-it reviews and the unedited fiscal golden and immutability tests. Use the existing fiscal writers within H2. Route a protected change to the watcher before building it. Give Lane P and then the owner each changed screen beside its drawing in both themes and languages at 390 and 1024 px. The owner lands each PR.

## Find a bill amendment, 7 December 2026

Lane F’s `questions.md` relays the owner’s 12:31 picker answer. Claude reviewed the amendment.
The watcher cleared it with the changes below at 17:01.

> i don't think we should single out overpaid bills here into their own section. it should be one results table, that allows you to filter on overpaid bills should you so choose

**Current design.** Use `till/be` (approved 26 November), #5432’s edge-to-edge search band and rows,
and the single list the owner chose on 7 December. In PR 4, retire 6a’s heading, rounded card,
overpaid-only rows and chevrons, separate list and empty state. Keep the `6b-settle-*` sheet, approved
on 2 December, and its owed and refund-in-progress strips. [DESIGN.md → Current drawings](../../../DESIGN.md#current-drawings),
[till redesign §§7.12–7.13](../specs/2026-11-26-till-handheld-redesign-design.md#712-pass-3-after-payment-find-a-bill-the-receipt-refunds-and-corrections),
[superseded till list wording in the simpler design §§6, 9, 11 and 12 item 6](../specs/2026-12-02-overpaid-bills-simpler-design.md#6-the-day-close-and-the-overpaid-bills-list).

**Pieces used.** Keep the search, Days and Staff controls in
`apps/till/src/screens/till-find-bill-screen.ts`. Add **Overpaid** to the existing Kind control,
drawn by `packages/ui/src/components/choice-chip.ts`. **Any kind** still shows the mixed list.
Use the existing rows and money formatting in `apps/till/src/screens/find-bill-row.ts`. At the
trailing edge, show the remaining amount beside a shared `wt-lozenge` badge marked **Overpaid**
in English and **Pagado de más** in Spanish. Use the money-back tone. A full-invoice row keeps
its existing document type badge and shows the overpayment badge and balance as well.

Build the settlement sheet with `wt-step-sheet` as used in
`apps/till/src/widgets/bill-refund-dialog.ts`, `billOrderTotals` from
`apps/till/src/screens/bill-money-notice.ts`, `paymentsList` from
`apps/till/src/widgets/bill-payments-list.ts` and PR 1’s **Refund** and **Keep as tip** actions.
Format its day with `formatAbsoluteDate` from `packages/shared/src/date-time.ts` (for example,
**7 Dec 2026** or **7 dic 2026**).

**Filter and open.** Selecting **Overpaid** sets Days to **Any** on the existing control, so a
balance from an earlier day can appear. Staff can narrow Days afterwards. Clearing Overpaid keeps
the selected Days value. Open 6b from an overpaid row. Its receipt reference opens the existing
receipt view. If the bill has no receipt, show the day alone. Compare the list with `be` and the
sheet with `6b`, including the receipt reference in the pictures that go to Lane P before the owner.

Design rule change: Find a bill uses one edge-to-edge results list from `be`, with Overpaid in Kind. The separate group in 6a is retired and the settlement sheet comes from 6b.

**Read and check.** Extend the existing `/api/transactions` read in
`apps/server/src/find-bill-transactions.ts`, the parser in
`packages/orders-sales/src/find-bill-query.ts`, the server and till `find-bill-types.ts` files and
`apps/till/src/api/find-bill-api.ts`. Filter by remaining held balance alongside search, date,
staff and the device’s zones before the count and 50-row page. Mark only the bill’s current meal
invoice row, following existing replacement and restatement links from the meal’s sale. Advance,
credit and refund rows keep their own meaning. When there is no meal receipt, project one result
keyed by bill id with the close date, name and remaining amount. It appears under **Any kind**
and **Overpaid** while money is still owed back. Staff can find it by its bill details or remaining
amount. Scope it by the working order’s zone. Exclude it from a named Staff selection if it has no
attributed operator.

Use `find-bill-transactions.test.ts` for an earlier day, a match beyond the first unfiltered page,
an advance and replaced meal receipt, a partly settled bill and an out-of-zone bill. Count matches
after the filters. Check that the displayed and searchable refund amount includes held money for
issued bills. Check that an emptied bill appears under both kinds before settlement and leaves
both results after refunding its remaining balance. Use `till-find-bill-screen.test.ts` for one mixed
list, the full-invoice badges, switching Days to Any on selection, preserving a narrowed Days
value when clearing Overpaid, Show more, opening 6b for either kind of bill and refreshing the
results after settlement. Use `find-bill-api.test.ts` for the route permission and accepted query.
In PR 5, update `apps/server/src/guide/{en,es}/table-service.md` when day close starts creating
held balances.
