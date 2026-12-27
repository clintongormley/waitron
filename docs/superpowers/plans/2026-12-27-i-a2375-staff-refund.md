# A2375 · Staff refund unavailable dishes

## Reuse search

At `3f265e4692` I traced `settleFromProviderRow`, `settleEmptyBill`, `outstandingBills` and `bill-refunds.ts:547–595`. **Removing dishes alone leaves the bill overpaid.** The exact-payment check then skips kitchen release and can issue an advance receipt (`bill-payment-settlement.ts:298,343–352,537–541`).

## Current design

The owner chose “Staff, with Refund (Recommended)” on 27 Dec at 11:03 (lane I questions.md). Keep [1B](2026-12-26-a2375-pay-first.md)’s locked bill and #7466’s checkout duration. [Current drawings](../../../DESIGN.md#current-drawings) cover Overpaid (2 and 20 Dec), phone payment s3 (24 Dec) and A2375 (26 Dec). The watcher cleared this revision at 13:55 on 27 Dec with lane P’s a2375-sold-out frames 4 and 5.

## Pieces used

Keep table-checkout.ts’s Paid page, foot bar and formatMoney. Group customer names as in myDishNames. Reuse collection-received.ts’s return wording after confirmation. Staff use Find a bill → Overpaid → Refund (find-tip-sheet.ts). Keep the ordinary alert and Pay close.

## Phone payment

**27 December, watcher 14:41, 14:48, 15:04 and 15:13.** Check the whole basket first. If it fails, check each dish. Count only the phone’s dishes. With no chargeable food left, send nothing and hold the whole charge including the tip. On the reserved bill, refuse staff draft changes and Send with order.payment_in_flight until payment succeeds or cancellation finishes, even after staff ask to cancel. Show the decision once the order answer arrives, with translated names and weights. Omit the first list unless sent. The amount shown stays as it was at confirmation, even after Refund.

- [ ] In completeBillPayment, including recovery and manager confirmation, identify the phone’s own order with approvedCheckout. In guest-pay-first-settlement.ts check each dish against the current period, menu, choices, extras and stored line’s payable flag. Keep the agreed price across republication. Remove a guest’s incomplete set in full. For automatic groups remove only missing dishes with deleteDishes, then regroupBills. Save rejected names and quantities once in serviceCommands under a dedicated fixed ID per bill.
- [ ] If any remain, receive the charge with its tip and move the meal excess to held before settlement. Send the remaining dishes and email one receipt. Otherwise receive the whole charge as meal with zero tip, then hold all of it in the same transaction (core.sql:161–187). Clear the request as unavailable and call settleEmptyBill without ending the visit. No sale, email or ticket.
- [ ] Date bill.overpaid from confirmation and omit the day-close label here. Show the original charge, sent and unavailable lists and actual amount held on reload. With nothing sent show Order not sent and Back to menu. No automatic return or schema change.

Start with guest-send.test.ts for republishing, lost confirmation, deleted dishes, both set cases, replay and staff takeover. Check €30 food plus €3 tip with €20 missing gives a €10 receipt, €3 tip and €20 held. With nothing left, one Refund returns €33. Check the alert and its removal in guest-send.test.ts. Test lists and reload in customer-menu-app.test.ts. Lane L reads the built payment and deadline changes. Lane P checks the pictures.

```
Land-check:
product: 220-410
tests: 280-500
files:
- apps/server/src/guest-*.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/order-group-submission.ts
- apps/server/src/working-order-edit-state.ts
- apps/server/src/online-payment.ts
- apps/server/src/online-payment-result.ts
- apps/server/src/copied-bill-answer.ts
- apps/customer-menu/src/customer-menu-*.ts
- apps/customer-menu/src/main.ts
- apps/customer-menu/src/guest-table-send.ts
- apps/server/src/overpaid-bill*.ts
- apps/server/src/find-bill-transactions.ts
- apps/customer-menu/src/*checkout*.ts
- packages/shared/src/i18n/guest-menu.ts
- docs/superpowers/plans/2026-12-27-i-a2375-*.md
```

## Staff Pay

**27 December, watcher 16:43.** Staff Pay is a separate pull request. Follow lane P’s six corrections from the 16:26 read. Keep the name of a set menu with the pending order. When hours end, withdraw the order. After the last bill disappears, keep “Order not sent” and the list visible. Hide Pay there (watcher, 17:00).

**27 December, watcher 20:32 and 20:38.** This replaces automatic removal at staff Pay and the saved price comparisons. Use the existing guest order review (guest-orders.ts and guest-approval.ts) for a changed order. Keep the remaining dishes, the new total and the names of unavailable dishes. Staff must accept again or decline. Close an order with nothing chargeable left. Keep rooms closed.

When staff cancel a phone checkout before taking money, check availability on the reserved bill. Ignore lines staff already removed when a phone retries by order ID. Once a payment has been received, cancellation leaves the dishes and balance alone. Staff can still use Cancel themselves.

**27 December, watcher 21:10–21:27.** Restart the review clock while keeping the original time for the ten-minute limit. A new name or an allergen that touches nobody does not require another acceptance. Withdraw an order with a new allergy warning and name the dish and allergen on the till. Show the new total in bold when only the price changes. Keep units on weighed dishes. After Accept, refresh the open table. Release an unused seat when review ends without acceptance.

**27 December, watcher 21:50.** If staff have already split a set, check each dish still on the bill when a phone payment completes or staff cancel it. Otherwise remove the whole set when a dish is unavailable. Check both outcomes in guest-send.test.ts. Show the names even when the last bill disappears before the payment check.

Use the open Pay window’s lines and the refreshed bill to name the dishes removed after cancellation. Reuse the bill notice and portion grouping. The guest phone’s review and allergy screens follow in their own pull request before rooms open.

Check regrouping into a €25 Lunch, the €8 starter, price changes, unchanged and empty orders, manual removal and both partly paid bills in guest-send.test.ts and guest-payment.test.ts. Check the review and closed order in till-app-current-bill-pay.test.ts. Lane P reads the revised pictures.

```
Land-check:
product: 60-350
tests: 80-620
files:
- apps/server/src/bill-payments-loop.ts
- apps/server/src/guest-*.ts
- packages/db/src/schema/parties.ts
- apps/till/src/api/orders-api.ts
- apps/till/src/screens/table-order-screen-styles.ts
- apps/till/src/screens/till-table-order-screen.ts
- apps/till/src/screens/till-table-order-pay-summary.ts
- apps/till/src/screens/till-table-order-sent-view.ts
- apps/till/src/state/till-table-reads.ts
- apps/till/src/state/bill-payment-results.ts
- apps/till/src/state/pending-card-watch.ts
- apps/till/src/state/table-pay-quote.ts
- apps/till/src/till-pay-views.ts
- apps/till/src/state/reopened-bill.ts
- apps/till/src/state/till-table-bill-navigation.ts
- apps/till/src/till-app.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/guest-orders.ts
- apps/till/src/widgets/quiet-pay.ts
- apps/till/src/widgets/guest-approval.ts
- apps/till/src/till-app-current-bill-pay.test.ts
- docs/superpowers/plans/2026-12-27-i-a2375-staff-refund.md
```
