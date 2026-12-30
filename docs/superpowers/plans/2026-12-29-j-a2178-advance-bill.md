# A2178 · Take a booking advance by card · Lane J

## Reuse search

Searched `apps/server/src/` (paths below) for `completeBillPayment|linkCardBillPayments|readFiledReceiptLines` and `staffOpenOrder|LISTED_BILL|includeEmptyBills|oldPayments`. Reviewed `40542236d1..680f3adea5`. Replace **only PR 1** of `680f3adea5:docs/superpowers/plans/2026-12-26-j-a2178-booking-card.md`. After both parts staff can charge on the till and refund the original card from the receipt. Until Dashboard PR 2 adds card refunds on Cancel, No-show and Refund, keep the existing cash and Outside Waitron choices under booking permissions. Dashboard collection stays in PR 3. Estimates exclude generated migrations, epoch metadata and guide translations.

J’s five checks passed on `f401831f00` with a fake provider, one bill sharing the booking ID and a reopened SQLite snapshot. If any needs a large fix, stop and tell the watcher which.

## Current design

The owner approved P’s `a2178-2` on 29 Dec at 13:58 (J’s `questions.md`). **Advance payment** only (`DESIGN.md:2427`). Use A2591 (owner, 29 Dec 13:53) frames 05, 10–13 and 20–23. The watcher chose the hidden bill at 18:18. Lane L reviews. Both PRs reach the owner together for landing.

## Pieces used

### PR 1a · Box

- [ ] Keep `680f3adea5`’s `till-booking-api.ts:105–155`, `packages/bookings/src/routes.ts:160–169` and `booking-advance.ts:128–183` checks. Require Manage bookings or manager PIN, exact booking ID, zone, payment rights and device access. Check Booked, reader, account, clock, amount, recipient and delivery before charging. Refusals send nothing (`till-booking-api.test.ts`).
- [ ] Each attempt gets a fresh submission ID as bill ID and one order number. Return the original result on retry before rechecking Booked. Refuse changed requests and competing starts. Open without dishes or table (`working-order-open.ts:225`, `existingService`). Index the optional booking ID on `working_orders`, store date, table and party size alongside it and freeze them through every transition in `working_orders_enforce_transition` (orders.ts:69). Reuse invoice and delivery fields. **No payment table changes.** Rebuild core. Lead the PR and landing request with the venue reset.
- [ ] Empty bills owe nothing (`packages/orders-sales/src/bill-allocation.ts:121`). Open and reserve with `storeBillPayment` in one transaction. After commit use `collectBegunReaderPayment` (`bill-reader-payment.ts:227`). Share Check again and Stop (`bill-payments-api.ts:317,791–816`), recovery, alerts and restored cards. No separate provider route. Pending blocks Take, Record, Cancel, No-show and Complete. In `payments-seat.ts`, applying the first €50 while another €50 is pending must leave the booking open for the late reply. Allow Edit and Seat. Abandon declined bills.
- [ ] At `completeBillPayment` (`bill-payment-settlement.ts:719`), between `recordBillDrawerPayment` and `issueAdvanceIfOwed`, adapt `issueOnce` (`680f3adea5`, `packages/bookings/src/bookings.ts:297–332`). Call `issueBookingAdvance`, link the sale and close together. Invoice the actual charge or manager-confirmed remainder (`payments-resolution-routes.ts:183`). Keep `cardSaleMoment` for VAT, confirmation for issue and `reportedAt` for takings. Set sale `workingOrderId` and card tender `billPaymentId`. Call `linkCardBillPayments`, skip `advancePlaces`, replay with `readFiledReceiptLines`. Return Card in `describeAdvances`. Assert no `bill_advances` row at charge. Only `takeOffBookingAdvance` writes it when applying the money.
- [ ] The lists query separately. Hide orders carrying that field with one shared filter in `working-order-edit-state.ts:232`, `find-bill-bills.ts:96` and `orders-list.ts:119,223`, including copied bills. Keep reads by ID for recovery. In `sale-originals.ts` list the advance itself for Orders, detail and alerts. Test invoice-number lookup, an overnight wait and a restored attempt without a provider row. Link unresolved charges to the booking and keep **Check card payments** available to managers. Leave `copied-bill-answer.ts:216` unfiltered for matching old receipts (`copied-bill-return.ts:133`).

**Tests, failing then passing.** In `booking-advance.test.ts` and `bill-payments-loop.test.ts`, expect one invoice linked to the booking and one delivery attempt per charge for immediate reply, reply after seating and full box restart between charge and issue. Cover retries, two €50 advances, €9 captured of €10, clock wait and missing printer (list undelivered). `bill-payments.cash-up.test.ts` counts €10 once (`packages/reporting/src/cash-up.ts:134–141`).

In `give-back-advances.test.ts` preview and press Give back to the original card before and after seating. Match the card through `bill-payment-tenders.ts:9` and `tender-refund-balance.ts:261`. Record and assert Given back on the booking even before seating (`booking-advance-outcome.ts`). Refuse a stale refund after final deduction. **Only `look-before-refund.test.ts` waits for L’s A2396 1b**. A refund found at the provider triggers no second payout.

**Limits.** Check again never resends. Alert after an hour without an answer, immediately on late refusal or failed filing. If the €120 meal is paid, issue the late €100 separately and flag it for refund. Compare missing charges after a switch by provider and reference. Keep the 31 December charge and 1 January issue example for the adviser.

<details><summary>1a · Estimated additions</summary>

```
Land-check:
product: 650-820
tests: 680-880
files:
- docs/superpowers/plans/2026-12-29-j-a2178-advance-bill.md
- docs/compliance/asesor-questions.md
- packages/db/src/schema/orders*.ts
- packages/db/triggers/core.sql
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/*.json
- scripts/migration-baseline-epoch.json
- packages/module/src/booking-seats.ts
- packages/bookings/src/bookings*.ts
- packages/bookings/src/routes*.ts
- packages/bookings/src/payments-seat*.ts
- packages/bookings/src/customer-bookings*.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/till-api.profile-*.test.ts
- apps/server/src/till-card-collector.ts
- apps/server/src/booking-advance*.ts
- apps/server/src/booking-payment-delivery*.ts
- apps/server/src/working-order-open.ts
- apps/server/src/working-order-edit-state.ts
- apps/server/src/working-order-held-read.test.ts
- apps/server/src/find-bill-bills*.ts
- apps/server/src/orders-list*.ts
- apps/server/src/sale-originals.ts
- apps/server/src/orders-sale*.ts
- apps/server/src/close-of-day*.test.ts
- apps/server/src/alert-sources*.ts
- apps/server/src/copied-bills-report.test.ts
- apps/server/src/bill-reader-payment.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/bill-payment-tenders.ts
- apps/server/src/bill-payment-types.ts
- apps/server/src/bill-payments-api.ts
- apps/server/src/bill-payments-loop.test.ts
- apps/server/src/bill-payments.cash-up.test.ts
- apps/server/src/payments-resolution-routes.ts
- apps/server/src/payments-api.stuck.test.ts
- apps/server/src/till-sale.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/tender-refund-balance*.ts
- apps/server/src/give-back-read.ts
- apps/server/src/give-back-plan.ts
- apps/server/src/give-back-advances.test.ts
- apps/server/src/found-refunds.test.ts
- apps/server/src/look-before-refund.test.ts
```

</details>

### PR 1b · Till

- [ ] In `apps/till/src/widgets/found-booking-dialog.ts`, offer **Take card payment…** for Booked with a reader. Reuse `till-manager-pin.ts`, `bill-pay-dialog.ts`, `pay-invoice-line.ts`, `pay-device-sheet.ts`, `card-waiting.ts` and `paid-screen.ts`. No kind or tip choice. Show Card on `packages/ui/src/booking-payment-line.ts`.

- [ ] `found-booking-dialog.test.ts` and `till-app-booking-payments.test.ts` cover reader choice, draft kept on decline, refused Stop, Check again on booking and seated bill, and Paid showing card and document. Offer Refund or Keep as tip for €4 on a €6 meal paid with €10. Leave a zero balance open until staff close it, then hide the separate refund. Translate screens and guides. P reviews phone and wide in both themes, including Galician.

<details><summary>1b · Estimated additions</summary>

```
Land-check:
product: 240-880
tests: 170-790
files:
- apps/till/src/api/find-bill-*.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/state/bill-payment*.ts
- apps/till/src/widgets/found-booking-dialog*.ts
- apps/till/src/widgets/booking-payments-pay*.ts
- apps/till/src/widgets/bill-pay-dialog*.ts
- apps/till/src/widgets/card-waiting*.ts
- apps/till/src/widgets/paid-screen*.ts
- apps/till/src/till-app-booking-payments.test.ts
- apps/till/src/i18n/strings/find-bill*.ts
- packages/ui/src/booking-payment-line*.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/modules.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
```

</details>
