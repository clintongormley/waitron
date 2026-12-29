# A2591 · Choose the booking once, then pay the balance

**Not cleared to build.** Watcher 09:08 requests review 2’s option B. L conditionally supports it (lane I questions 09:17, `~/waitron-campaign-i/receipts/a2591/lane-l.md`, trials with substituted triggers). Await watcher clearance.

## Reuse search

Traced seating in `packages/bookings/src/{bookings,floor}.ts` and payment links in `apps/server/src/bill-advances.ts`. Extend `seatBooking` and `linkSeatedBooking` with C1’s ordinary payment and `linkBookingAdvance` at choice, replacing P §11’s delayed writes. Keep `f0f0d82f8b`’s checks. Drop table matching, separate phone deductions and Finish prompts.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), December 2026. Seat `till/u`, order `b1` 1–3 and menus `b2` 5, [quieter order §§1–3, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md), 9 Dec. `1-bill` and `1-finish`, [overpaid §§12–13](../specs/2026-12-02-overpaid-bills-simpler-design.md), 2 and 20 Dec. Phone `s2` 1, `s3` 1–4, `s7`, [online ordering §§6–7](../specs/2026-12-22-online-ordering-design.md), 22 Dec. Keep Dashboard B1–B4, retire till T1–T6 (7 Dec).
- The owner asked for ordinary payments and manual close at exact cover (watcher 29 Dec 07:21, P’s drawing 2). **Await owner** on `~/waitron-campaign-p/designs/a2591/design.md` (01–08, 10–13, 20–23), including undo, moves without a PIN and loss of Counter use.
- **After Refund or Keep as tip** — lane C’s owner question 0818 is pending. Recommend staying open. Match and test C1’s answer regardless of P §6.

## Pieces used

- Extend `widgets/{seat-dialog,table-party-actions}.ts`. Follow `open-bill-picker.ts` with `packages/ui/src/components/wt-{menu-row,dialog,full-screen-panel,top-bar,input,answer-row}.ts`, `packages/shared/src/{text-search,money-format}.ts`, `packages/ui/src/empty-read-message.ts`, `widgets/first-read-notice.ts` and `packages/ui-core/src/components/wt-form-actions.ts`.
- Keep `packages/ui/src/bill-money/{balance,history}.ts`, `widgets/{bill-payments-list,order-foot}.ts`, `state/close-paid-bill.ts` and the customer menu’s `guest-table.ts` function `orderPayments`.

**Order** (watcher 08:42/09:08, C’s A2395 §5) — #7765 → #7776 → F 3b → C1 (behind A2531 2c-1, rebase after #7733) → I1 → I2 → C2. Keep C1’s short Pay list for walk-ins until I2 replaces it. Show C1, I1 and I2 together. Test each case red then its file green. Estimate 690–850 product lines including generated files.

## I1 · Apply and release ordinary booking payments

Choosing Mia’s booking puts €10 on her €17.50 bill immediately. Her phone asks for €7.50. Undo returns all her unused payments together. The database checks the bill and invoice before removing the payment and its link. The order keeps both decisions permanently. After a switch, a returned receipt that already used the advance releases the spare’s unused copy.

**I1 stands alone.** Wait for owner approval of picture 08 before building. Include the Booking menu’s No booking action for seated parties from the start. C1’s separate Pay action stays final. On an empty bill show Total, Paid and Send. Offer the excess only at Finish. I2 adds search and replacement.

**First round** (watcher 09:26). Before the kitchen receives the order, quote and reserve €7.50 on the party’s otherwise empty bill holding only its €10 booking payment. Later rounds stay separate.

<details><summary>I1 checks and files · 430–510 product lines, 550–820 test lines</summary>

- [ ] `booking-seat.test.ts`, `floor-today-seat-api.test.ts`, `payments-seat.test.ts`. Apply each `advancesLeftWaiting` sale once to `tabId` in the same transaction. Test zero and two advances. Keep C1’s checks, choice time and actor (staff plus till device or Dashboard staff). Display original `createdAt` and `recordedBy`, date and time alone on phones.
- [ ] `bookings-screen.payments.test.ts`, `party-bill-actions.test.ts`. Skip `usedOnBill` for tied bookings. Block Dashboard Refund, Cancel and Complete in screen and server. Keep P §11’s automatic completion pending watcher confirmation. New triggers in `packages/bookings/triggers/bookings.sql` complete on settlement or unpaid departure, including day end. Verify deferred close, Bills and Orders refresh, restart with Bookings off, and moves, joins, splits and reopening retaining payment. `holdsPayment` must refuse merging away the paid bill.
- [ ] `till-booking-api.test.ts`, `order-events.test.ts`. In `runServiceCommand` recheck party, rights, zones, booking and bill revision. Clear atomically. Check that the entire group belongs to the same seated booking through Bookings inside the transaction. I2 extends this to replacement and reselection. Restore Booked without a table. Record choices and releases permanently in `order_events` with actor, time, booking, bill, payment ids and amounts. Retry after undo changes nothing.
- [ ] Use `booking.chosen` and `booking.released` with their own actor check. Only automatic release names a returned receipt instead of staff. In `close-of-day.ts` exclude both from `everOrdered`. Test that choosing then clearing without ordering raises no day-end alert.
- [ ] `bill-money-notice.test.ts`, `till-app-{table-service,finish-paid-bills}.test.ts`. Check the empty bill on order, list and Finish. Test No booking and both refusal messages in the menu before the picker lands.
- [ ] DB `bill-{advances,payments}.test.ts`. Keep both unique keys, RESTRICT (`schema/bill-advances.ts:35–41`) and move restrictions (`core.sql:129–152`). Replace blanket append-only for `bill_advances` in classification and manifest with update refusal and guarded deletion. Propose an `order_events` trigger that deletes matching links first, then their received `booking_advance` rows. Narrow `bill_payments_no_delete` (line 276) only for this release. Register replacement migration triggers in the manifest and core descriptor. Test missing and altered triggers at startup. Test direct deletes and link updates fail. A failure on the second advance must roll back both.
- [ ] Core checks only its own records. Require an open bill, never reopened or printed to pay. Block staff release after a bill receipt, pending or received money outside this group, prior deduction, refund or kept tip. Check the advance for pending refunds and open corrections. Follow `sale_settlements_check_coverage` through corrections, replacements and reissues to compare the current invoice with the applied amount. Allow release of €6 corrected from €10 before choice. Refuse after a later correction. Scope `receivedAfterRow` to its bill. In `advance-card-completes-bill.test.ts` deleting another bill’s newest payment must preserve receipt order.
- [ ] `copied-bill-answer.test.ts`, `return-records.real.test.ts`. After a switch, block staff undo until they answer “Has this table paid?” On return, match by advance across bills. Only a returned receipt deducting it elsewhere overrides the prior deduction and unanswered question. Release the otherwise unused copy automatically. Record system and receipt. Exclude `advancesTakenOff` from `advancesLeftWaiting` even without links. Two €15 meals file €30 including the advance.
- [ ] `guest-{table-bill,payment,payment-items,split,send}.test.ts`. Fault 25 — €17.50 before choice or for another party, €7.50 after €10 or two €3.75 shares. Race phones, retry, refuse stale/excess amounts before SumUp. One deduction, two receipts totalling €17.50. Choice, exact-cover dish and undo leave bill open and invoice unchanged, nothing numbered or printed.
- [ ] Test the first round and a separate second round in `guest-send.test.ts` and `customer-menu-app.test.ts`. Extend only `reserveApprovedOrder` and its quote. Leave `unusedSeat` strict so cancelling cannot abandon a paid bill.
- [ ] Disclose the venue reset on the first line of I1’s PR. Run `pnpm --filter @waitron/server migration-baseline rebuild --set <name>` for core and bookings, then schema-constraints, both append-only guards, behavioural-triggers, floor-kitchen-triggers, starting-migrations, composition and inmutabilidad.

```
Land-check:
product: 430-510
tests: 550-820
files:
- packages/db/src/classification.ts
- packages/db/src/migrations.ts
- packages/db/src/migrate.test.ts
- apps/server/src/close-of-day.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/floor*.ts
- apps/till/src/screens/table-party-menu.ts
- apps/till/src/screens/bill-money-notice*.ts
- apps/till/src/screens/till-table-order-pay-summary.ts
- apps/till/src/screens/finish-paid-bills.ts
- apps/till/src/widgets/table-party-actions.ts
- apps/till/src/state/till-table-*.ts
- apps/till/src/till-app-table-service.test.ts
- apps/till/src/till-app-finish-paid-bills.test.ts
- packages/db/src/schema/order-events*.ts
- packages/db/src/trigger-refusals.ts
- packages/db/src/schema/bill-advances*.ts
- packages/db/src/schema/bill-payments*.ts
- packages/db/triggers/core.sql
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/*.json
- packages/bookings/triggers/bookings.sql
- packages/bookings/drizzle/0000_baseline.sql
- packages/bookings/drizzle/meta/*.json
- packages/migrations/migrations.manifest.json
- scripts/migration-baseline-epoch.json
- scripts/append-only-triggers.test.ts
- scripts/behavioural-triggers.test.ts
- scripts/floor-kitchen-triggers.test.ts
- packages/module/src/booking-seats.ts
- packages/module/src/testing/booking-advances*.ts
- packages/module/src/floor-annotations.ts
- packages/bookings/src/bookings*.ts
- packages/bookings/src/floor*.ts
- packages/bookings/src/payments-seat*.ts
- packages/bookings/src/dashboard/booking-actions*.ts
- packages/bookings/src/dashboard/bookings-screen*.ts
- apps/server/src/booking-advance*.ts
- apps/server/src/bill-advances.ts
- apps/server/src/copied-bill-return.ts
- apps/server/src/return-records-api.ts
- apps/server/src/bill-balance.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/till-api-errors.ts
- apps/server/src/errors.ts
- apps/server/src/guest-order-money.ts
- apps/server/src/guest-send.ts
- apps/server/src/guest-reservations.ts
- apps/server/src/booking-seat.test.ts
- apps/server/src/floor-today-seat-api.test.ts
- apps/server/src/advance-card-completes-bill.test.ts
- apps/server/src/party-bill-actions.test.ts
- apps/server/src/find-bill-bills.test.ts
- apps/server/src/orders-detail.test.ts
- apps/server/src/close-of-day*.test.ts
- apps/server/src/copied-bill-*.test.ts
- apps/server/src/return-records.real.test.ts
- apps/server/src/guest-table-bill.test.ts
- apps/server/src/guest-payment.test.ts
- apps/server/src/guest-payment-items.test.ts
- apps/server/src/guest-split.test.ts
- apps/server/src/guest-send.test.ts
- apps/server/src/till-api.profile-actions.test.ts
- apps/server/src/till-api.profile-zones.test.ts
- apps/customer-menu/src/table-checkout.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- apps/server/src/guide/*/modules.md
- apps/server/src/guide/*/table-service.md
```

</details>

## I2 · Choose or correct the booking

Use one list for Seat and both table menus. Confirm at arrival, save immediately from a menu. Staff who can seat guests can move, replace or clear the booking within their zones. Remove C1’s short list, its route and the waiting notices.

<details><summary>I2 checks and files · 260–340 product lines, 410–690 test lines</summary>

- [ ] `seat-dialog.test.ts`, `till-app-table-service.test.ts`. Offer Another booking or They have a booking when available. One new `widgets/booking-picker.ts` lists today’s unseated bookings and yesterday’s until day end, including late arrivals. Sort by time, search name, phone, table and time. Show guests and paid amount. Test empty, error and retry. Only arrival saves and frees Dining 4.
- [ ] `till-booking-api.test.ts`, `till-api.profile-{actions,zones}.test.ts`. Booking saves immediately on displayed bill (`table-party-menu.ts`) or first open bill (`table-details-sheet.ts`). Keep size and name, filling a missing name once. Seat at Dining 7, replace or choose No booking without Manage bookings or PIN. Filter and refuse either table outside device zones. Preserve ordinary move permissions.
- [ ] Refuse a first choice on a printed bill or during checkout. Block changes during checkout, allow after failure. A prior payment locks the choice. Test “Part of Mia’s €10.00 was refunded or kept as tip.” Otherwise “This booking can no longer be changed.” Include closed and reopened bills and refresh after competing choices.
- [ ] `bill-money-notice.test.ts`, `till-app-finish-paid-bills.test.ts`, `customer-menu-app.test.ts`. €10 against €14/€6/€10 gives €4 due/€4 back/manual Print or Email. Remove C1’s list, route, waiting notices and Counter entry. Move fixtures to the shared write. Keep payer names and assertions. Update all languages and guides.

```
Land-check:
product: 260-340
tests: 410-690
files:
- packages/module/src/booking-seats.ts
- packages/module/src/floor-annotations.ts
- packages/bookings/src/floor*.ts
- packages/bookings/src/payments-seat*.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/till-draft-routes.ts
- apps/server/src/till-party-bills.ts
- apps/server/src/parties.ts
- apps/server/src/booking-advance-*.ts
- apps/server/src/bill-payments-api.ts
- apps/server/src/bill-balance.ts
- apps/server/src/guest-split.ts
- apps/server/src/testing/daily-bill.ts
- apps/server/src/accountant-export.booking-payments.test.ts
- apps/server/src/advance-extra-after-day-close.test.ts
- apps/server/src/close-of-day.reopened.test.ts
- apps/server/src/customer-search-visits.test.ts
- apps/server/src/give-back-advances.test.ts
- apps/server/src/orders-sale-without-order.test.ts
- apps/server/src/overpaid-bills.test.ts
- apps/server/src/errors.ts
- apps/server/src/till-api-errors.ts
- apps/server/src/floor-today-seat-api.test.ts
- apps/server/src/till-api.profile-actions.test.ts
- apps/server/src/till-api.profile-zones.test.ts
- apps/server/src/bill-payments-api.test.ts
- apps/server/src/finish-party-*.test.ts
- apps/server/src/guest-split.test.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/modules.md
- apps/till/src/api/floor-api.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/api/booking-take-off-client.test.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/floor*.ts
- apps/till/src/i18n/strings/order*.ts
- apps/till/src/i18n/strings/pay*.ts
- apps/till/src/screens/floor-seating.ts
- apps/till/src/screens/till-floor-table-dialogs.ts
- apps/till/src/screens/table-paid-bill.ts
- apps/till/src/screens/table-party-menu.ts
- apps/till/src/screens/finish-table.ts
- apps/till/src/screens/till-table-order-pay-summary.ts
- apps/till/src/screens/till-table-order-top-bar.ts
- apps/till/src/screens/till-table-order-bill-documents.ts
- apps/till/src/screens/bill-money-notice*.ts
- apps/till/src/screens/finish-paid-bills.ts
- apps/till/src/state/till-table-*.ts
- apps/till/src/state/bill-state*.ts
- apps/till/src/widgets/booking-picker*.ts
- apps/till/src/widgets/booking-payments*.ts
- apps/till/src/widgets/table-party-actions.ts
- apps/till/src/widgets/table-details-sheet*.ts
- apps/till/src/widgets/seat-dialog*.ts
- apps/till/src/widgets/bill-pay-dialog*.ts
- apps/till/src/widgets/bill-pay-entry.ts
- apps/till/src/till-pay-views.ts
- apps/till/src/till-app-table-service.test.ts
- apps/till/src/till-app-booking-payments.test.ts
- apps/till/src/till-app-finish-paid-bills.test.ts
- apps/till/src/till-app-parties-closing.test.ts
- apps/till/src/till-app-handheld-pay-document-choice.test.ts
- apps/customer-menu/src/customer-menu-app.test.ts
```

</details>

Both PRs carry `Design rule change:`. Check both themes at 390 and 1280 px. After P passes, request watcher landing by section. Never merge.
