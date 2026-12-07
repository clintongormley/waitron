# Overpaid bills implementation plan

Staff see **Overpaid** on table and Counter bills. The money counts towards more dishes until staff refund it or keep it as a tip. Day close settles the meal on its business day and frees the table. The manager settles what is left in **Find a bill** on the day they act.

Build on main from the [design and drawings](../specs/2026-12-02-overpaid-bills-simpler-design.md) and [earlier design §§9–10](../specs/2026-11-24-overpaid-open-bills-design.md) as amended. On 2 December the watcher recorded that the owner “approved a simpler redesign” (22:06) and “approved the look” (22:21) in Lane F’s questions.md. The owner’s choices are in design §0. Each PR has three hours to open. Estimates are product lines plus test lines, before generated migrations.

1. **See and settle an overpayment during service** (400 + 220). Share the table and Counter totals and actions, label the picker and hide Pay while overpaid. Open the refund dialog directly with the Overpaid reason and an eligible cash payment or the newest eligible card. Reuse the current refund, tip and receipt paths. Drawings 1–2. See the [PR 1 plan](2026-12-03-f-overpaid-bills-service-totals.md) for reader-card digits and the shared refund flow. Staff can see the amount paid and refund eligible payments or keep an eligible overpayment as a tip from the bill.
2. **Cancel, move and finish during service** (420 + 250). When a cancel would leave an overpayment, offer Cancel and refund or Cancel, keep it on the bill. Refund uses the balance after the edit. Offer to move the whole bill before moving its last dish. If emptied, the source keeps its money and offers Refund with a reason why tip is unavailable. Reuse the question for every overpaid bill at Finish, the selected bill at Print and the Counter order at Handed over. Hide Left without paying for an overpaid bill. Delete `bill.received_exceeds_total_excess`, `bill.received_exceeds_total_line_excess`, `bill.received_exceeds_total_send_excess`, `bill.received_exceeds_total_merge_excess`, `table.finish_overpaid`, `table.finish_overpaid_give_back` and `table.finish_bill_holds_money`. Give the unpaid-departure dialog its own wording for the still-valid `bill.payments_received` refusal. Keep the money-in-flight, paid-merge and service-mode guards. Reuse `cancel-item-dialog.ts`, `finish-table-dialog.ts` and Server’s `bill-actions.ts`, `party-close.ts` and `meal-end.ts`. Check the empty source and a partial refund during Finish in Till’s `till-app-{meal-end,move-dishes}.test.ts` and Server’s `{line-cancel-api,move-dishes,counter-handover}.test.ts`. Empty bills remain open at cutover through PR 5. Drawings 3–5b. Staff can choose what to do with the overpayment when they cancel, print, finish or hand over, and move the last dish while leaving its payment on the source bill.
3. **Settle payments that have their own receipts** (430 + 280). Reuse `bill-advances.ts`, `bill-overpaid.ts`, `bill-refunds.ts` and corrective filing and delivery. A live refund or tip authorised under §8 corrects only the amount used on that advance. Keep general invoice correction permissions. On card recovery use the saved refund amount and outcome. For tip and later for day close, use ordinary payments newest first, then advances newest first. Adjust the tender guard and rebuild core’s baseline. Remove `refuseBelowAdvances` and its `bill.below_advances` refusal (§9 calls it `bill.edit_below_advances`) after tracing callers, once both live answers work and `issueBillAtClose` returns `left_open` without issuing below the advances. Change the named close expectation in `advance-final.test.ts` accordingly. Check the €4 correction on a €15 advance for an €11 meal, the lost reply and the no-filing edit in `{advance-corrections,bill-overpaid,bill-refunds.card}.test.ts`. Coordinate ADVISER-ADVANCES 1b with the watcher. Carry the accountant’s open question from §7. Staff can refund or keep as a tip the overpayment from a payment with its own receipt, with Waitron making the correction.
4. **Prepare the settlement screen and payment storage** (700 + 390). Prepare the single Find a bill list below and build the 6b settlement sheet. Share totals, buttons and `bill-payments-list.ts`. Store held principal, the amount kept as tip and its timestamp on `bill_payments`. Add an immutable held refund amount on `refunds`. Keep the payment’s gross amount fixed when reallocating it. Pending refunds reserve their share. Reuse the existing refund submission and recovery path with the saved split and leave the sale tender intact. Require a remaining held balance for the new settlement actions. Trace gross collection, provider caps and money guards before rebuilding core’s baseline. Seed held money in tests. `find-bill-api.test.ts` checks the route and its own permission answer. `bill-refunds.card.test.ts` owns duplicate requests and card-refund recovery. `till-find-bill-screen.test.ts` owns the screen actions. Keep the old alert and close until PR 5. Staff see the filter and settlement sheet in PR 5, when the new day close starts creating held balances.
5. **Turn on the new day close and reconcile Sales** (500 + 280). Switch table and overpaid Counter bills together in `close-of-day.ts`. Keep the unsent-dish exception. Before issuing, correct advances through the existing writer in the same transaction and clock reading. Test a reissued full-invoice advance left for later delivery. Close empty bills without receipts, and check whether existing accounting can report their tips before offering that action. Allocate the excess from applied to held before recording tender coverage and stamp the meal settled on its business day. `cash-up.ts` counts all received money on its receipt day and held refunds and tips on their own days. `closed-bills.ts` dates the meal at close. Replace the old per-bill alerts and held-money report with one outstanding count and the selected days’ table. Add the approved cash-for-card note and retire the old issued-bill path `excessOnDayCloseSale` and the `bill.refund_due_open` and `bill.refund_due_issued` alerts that §9 describes. Test in `close-of-day.test.ts`, `report-api.overpaid.test.ts` and `cash-up-tender-refunds.test.ts` with €60 collected, a €50 meal and €10 refunded or tipped next day. Drawing 7. Clear the backlog entry. Managers can settle the held amount in Find a bill and see bills still waiting in Sales & takings after the meal closes.

During service, Take payments permits refunds up to the overpayment and tips. Larger refunds and either later action need Refund payments or its holder’s PIN. Cash for card always needs that PIN and a cash-enabled till. Preserve device and zone checks. Offer tip only where the venue takes tips. Use Refund/Devolver. Remove retired words and refusals as their replacements land, and update the English and Spanish guides with each screen.

Use focused failing tests first. Get Claude’s read and watcher clearance per PR, then two run-it reviews and the unedited fiscal golden and immutability tests. Use the existing fiscal writers within H2. Route a protected change to the watcher before building it. Give Lane P and then the owner each changed screen beside its drawing in both themes and languages at 390 and 1024 px. The owner lands each PR.

## Find a bill amendment, 7 December 2026

Lane F’s `questions.md` relays the owner’s 12:31 picker answer. The watcher asked for this plan
amendment at 13:01.

> i don't think we should single out overpaid bills here into their own section. it should be one results table, that allows you to filter on overpaid bills should you so choose

**Current design.** Use `till/be` (26 November) and #5432’s edge-to-edge search band and rows
(7 December). In PR 4 above, drop 6a’s separate heading, rounded card, overpaid-only row layout
and chevrons, and its own list and empty-state logic. Keep the 2 December `6b-settle-*` sheet and
the owed and refund-in-progress strips. [DESIGN.md → Current drawings](../../../DESIGN.md#current-drawings),
[till redesign §§7.12–7.13](../specs/2026-11-26-till-handheld-redesign-design.md#712-pass-3-after-payment-find-a-bill-the-receipt-refunds-and-corrections),
[superseded till list wording in the simpler design §§6, 9, 11 and 12 item 6](../specs/2026-12-02-overpaid-bills-simpler-design.md#6-the-day-close-and-the-overpaid-bills-list).

**Pieces used.** Keep the search, Days and Staff controls in
`apps/till/src/screens/till-find-bill-screen.ts`. Add **Overpaid** to the existing Kind control,
drawn by `packages/ui/src/components/choice-chip.ts`. **Any kind** still shows the mixed list.
Use the existing rows and money formatting in `apps/till/src/screens/find-bill-row.ts`. Show
the remaining amount at the end with the shared badge in `packages/ui/src/components/wt-lozenge.ts`.
The row opens 6b for a bill awaiting settlement. Keep the existing receipt opening available for
issued bills.

Design rule change: Find a bill uses one edge-to-edge results list from `be`, with an Overpaid filter in the search band. Set aside the separate group in 6a and keep the 6b settlement sheet.

The list already searches by number, table, name, card digits or amount through `/api/transactions`.
The server applies search, Days, Staff, Kind and device zones before counting and taking 50 rows
at a time. Show more gets the next page. Apply Overpaid there too, using the remaining held
balance. Extend `apps/server/src/find-bill-transactions.ts`, the shared parser
`packages/orders-sales/src/find-bill-query.ts` and query type, the server and till row types in
`find-bill-types.ts`, and the till client `apps/till/src/api/find-bill-api.ts`. Mark the meal’s sale
row once per bill. Include a closed empty bill with held money in the same results by bill id and
close date, with its available bill and payment details and no receipt number.

In `apps/server/src/find-bill-transactions.test.ts`, check that Overpaid combines with search,
Days and Staff before counting and paging. Put a match beyond the first unfiltered page and
include a held bill without a receipt, a settled bill and a bill outside the device’s zones.
In `apps/till/src/screens/till-find-bill-screen.test.ts`, check one mixed list by default, page-zero
requests on selecting and clearing Overpaid with the other choices intact, Show more with the
filter still applied, and the overpaid row opening 6b. PR 4 adds about 150 product lines and 100
test lines for the shared read, the row without a receipt and the filter after dropping the group.
Update the English and Spanish `apps/server/src/guide/{en,es}/table-service.md` when PR 5 turns it on.
