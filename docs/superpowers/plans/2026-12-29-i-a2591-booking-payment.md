# A2591 · Choose the booking once, then pay the balance

**Reuse search.** Extend `seatBooking` and `linkSeatedBooking` in `packages/bookings/src/{bookings,floor}.ts`. At seating or first choice use C1’s ordinary payment and `linkBookingAdvance` in `apps/server/src/bill-advances.ts`. Keep `f0f0d82f8b`’s checks. This replaces P §11’s delayed writes. No table matching, separate phone deduction or Finish prompt.

**Draft for the watcher’s read. Not cleared to build.** The watcher set this order at 09:34 on 29 December. The owner’s answer on picture 08 is pending.

| Pull request | What changes for staff and guests | Product lines | Test lines |
| --- | --- | ---: | ---: |
| I1 · Pay the balance | Seat Mia from her booking and her €10 appears as an ordinary payment. The empty bill shows Total, Paid and Send without Overpaid. For a €17.50 first round, her phone shows €7.50 and the server reserves that amount before the order reaches the kitchen. The booking completes when the bill closes. | 165–205 | 270–390 |
| I2 · Choose the booking | At Seat or in either table menu, staff can identify a party’s booking. The choice is final until I3. | 245–305 | 350–560 |
| I3 · Undo, only if the owner says yes to 08 | Staff can clear or replace a mistaken choice while the payments are unused. Release the payments together, keep the history and handle the spare’s unused copy after a switch. | 265–320 | 340–510 |

**Landing order.** I1 stands alone. Keep C1’s short Pay list for walk-ins until I2. I2 can land separately only if lane P draws a warning in the window and staff see that the choice is final **before** they press it. Otherwise hold I2 to land with I3. Without a yes to 08, do not build I3. Estimates include generated files, **410–510 product lines through I2, 675–830 with I3**.

<details><summary>Current design, evidence, dependencies and shared checks</summary>

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), December 2026. Seat `till/u`, order `b1` 1–3 and menus `b2` 5, [quieter order §§1–3, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md), 9 Dec. `1-bill` and `1-finish`, [overpaid §§12–13](../specs/2026-12-02-overpaid-bills-simpler-design.md), 2 and 20 Dec. Phone `s2` 1, `s3` 1–4, `s7`, [online ordering §§6–7](../specs/2026-12-22-online-ordering-design.md), 22 Dec. Keep Dashboard B1–B4, retire till T1–T6 (7 Dec).
- The owner asked for ordinary payments and manual close at exact cover (watcher 29 Dec 07:21, P’s drawing 2). Await the owner on `~/waitron-campaign-p/designs/a2591/design.md` (01–08, 10–13, 20–23), including undo, moves without a PIN and loss of Counter use. After Refund or Keep as tip, recommend staying open. Lane C’s question 0818 is pending. Match and test C1’s answer regardless of P §6.
- Watcher 09:08 requested review 2’s option B. L’s support is conditional (lane I questions 09:17, `~/waitron-campaign-i/receipts/a2591/lane-l.md`, trials with substituted triggers). The watcher asked L what happens if the spare already took cash. Await L’s answer to I and C for I3 or A2601. Keep that case out of I1.
- Dependencies (watcher 08:42/09:08, C’s A2395 §5) — #7765 → #7776 → F 3b → C1 (behind A2531 2c-1, rebase after #7733) → I1 → I2 → C2. Show C1, I1 and I2 together. I3 is I’s last PR.

## Pieces used

- Keep `packages/ui/src/bill-money/{balance,history}.ts`, `widgets/{bill-payments-list,order-foot}.ts`, `state/close-paid-bill.ts` and the customer menu’s `guest-table.ts` function `orderPayments`.
- Extend `widgets/{seat-dialog,table-party-actions}.ts`. Follow `open-bill-picker.ts` with `packages/ui/src/components/wt-{menu-row,dialog,full-screen-panel,top-bar,input,answer-row}.ts`, `packages/shared/src/{text-search,money-format}.ts`, `packages/ui/src/empty-read-message.ts`, `widgets/first-read-notice.ts` and `packages/ui-core/src/components/wt-form-actions.ts`.

For each case, watch the assertion fail first, then make the smallest change and run the whole named test file. Check both themes at 390 and 1280 px. Update all languages and guides with each screen. Each PR carries `Design rule change:`. After P passes the pictures, request watcher landing by section, respecting the I2 condition above. Never merge.

For I1 (bookings) and I3 (core), disclose the venue reset on the PR’s first line. Run `pnpm --filter @waitron/server migration-baseline rebuild --set <name>` for that set, then `scripts/{schema-constraints,append-only-triggers,append-only-migration-sets,behavioural-triggers,floor-kitchen-triggers,starting-migrations}.test.ts`, `packages/composition/src/composition.test.ts` and `packages/fiscal-verifactu/src/{write-path.e2e,inmutabilidad}.test.ts`.

</details>

## I1 · Seat from a booking and pay the balance

<details><summary>Checks and files · 165–205 product lines, 270–390 test lines</summary>

- [ ] `booking-seat.test.ts`, `floor-today-seat-api.test.ts`, `payments-seat.test.ts`. In the seating transaction apply each `advancesLeftWaiting` sale once to `tabId`. Test zero and two advances and a retry. Keep C1’s checks, choice time and actor (staff plus till device or Dashboard staff). Show original `createdAt` and `recordedBy`, date and time alone on phones.
- [ ] `bookings-screen.payments.test.ts`, `party-bill-actions.test.ts`, `close-of-day.test.ts`. Skip `usedOnBill` for tied bookings. Block Dashboard Refund, Cancel and Complete in screen and server. Keep the booking seated until its bill closes (watcher 09:34). Complete it on settlement or unpaid departure, including day end, through `packages/bookings/triggers/bookings.sql`. Test deferred close and restart with Bookings off. Keep core’s deletion rules intact.
- [ ] `find-bill-bills.test.ts`, `orders-detail.test.ts`, `party-bill-actions.test.ts`. Check Bills and Orders refresh, moves, joins, splits and reopening retaining payment. `holdsPayment` must refuse merging away the paid bill.
- [ ] `bill-money-notice.test.ts`, `till-app-table-service.test.ts`, `till-app-finish-paid-bills.test.ts`. Check the empty bill on order, list and Finish. Offer the excess only at Finish. Applying the advance or adding a dish that exactly covers it leaves the bill open and the invoice unchanged, with nothing numbered or printed.
- [ ] `guest-{table-bill,payment,payment-items,split,send}.test.ts`. Fault 25 — €17.50 without a booking or for another party, €7.50 after €10 or two €3.75 shares. Race phones, retry and refuse stale or excess amounts before SumUp. One deduction, two receipts totalling €17.50.
- [ ] `guest-send.test.ts` and `customer-menu-app.test.ts` (watcher 09:26). Before the kitchen receives the first round, quote and reserve €7.50 on the otherwise empty bill holding only Mia’s €10 booking payment. Test a separate second round. Extend only `reserveApprovedOrder` and its quote. Leave `unusedSeat` strict so cancelling cannot abandon a paid bill.

```
Land-check:
product: 165-205
tests: 270-390
files:
- packages/module/src/booking-seats.ts
- packages/module/src/testing/booking-advances*.ts
- packages/bookings/src/bookings*.ts
- packages/bookings/src/floor*.ts
- packages/bookings/src/payments-seat*.ts
- packages/bookings/src/dashboard/booking-actions*.ts
- packages/bookings/src/dashboard/bookings-screen*.ts
- packages/bookings/triggers/bookings.sql
- packages/bookings/drizzle/0000_baseline.sql
- packages/bookings/drizzle/meta/*.json
- packages/migrations/migrations.manifest.json
- scripts/migration-baseline-epoch.json
- apps/server/src/booking-advance-take-off*.ts
- apps/server/src/booking-advance-waiting*.ts
- apps/server/src/bill-advances.ts
- apps/server/src/bill-balance.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/guest-order-money.ts
- apps/server/src/guest-send.ts
- apps/server/src/guest-reservations.ts
- apps/server/src/booking-seat.test.ts
- apps/server/src/floor-today-seat-api.test.ts
- apps/server/src/party-bill-actions.test.ts
- apps/server/src/find-bill-bills.test.ts
- apps/server/src/orders-detail.test.ts
- apps/server/src/close-of-day.test.ts
- apps/server/src/guest-table-bill.test.ts
- apps/server/src/guest-payment.test.ts
- apps/server/src/guest-payment-items.test.ts
- apps/server/src/guest-split.test.ts
- apps/server/src/guest-send.test.ts
- apps/till/src/screens/bill-money-notice*.ts
- apps/till/src/screens/till-table-order-pay-summary.ts
- apps/till/src/screens/finish-paid-bills.ts
- apps/till/src/till-app-table-service.test.ts
- apps/till/src/till-app-finish-paid-bills.test.ts
- apps/customer-menu/src/table-checkout.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- apps/server/src/guide/*/modules.md
- apps/server/src/guide/*/table-service.md
```

</details>

## I2 · Identify the booking at Seat or in the table menu

<details><summary>Checks and files · 245–305 product lines, 350–560 test lines</summary>

- [ ] `seat-dialog.test.ts`, `till-app-table-service.test.ts`. Offer Another booking or They have a booking when available. One new `widgets/booking-picker.ts` lists today’s unseated bookings and yesterday’s until day end, including late arrivals. Sort by time, search name, phone, table and time. Show guests and paid amount. Test empty, error and retry. At Seat only confirming arrival saves and frees Dining 4. For a separate landing, test P’s final-choice warning before the saving action at each entry.
- [ ] `till-booking-api.test.ts`, `till-api.profile-{actions,zones}.test.ts`. A menu choice saves immediately on the displayed bill (`table-party-menu.ts`) or first open bill (`table-details-sheet.ts`). Reuse I1’s write. Keep party size and name, filling a missing name once. Test seating at Dining 7 with seating rights, subject to the owner’s pending decision on moves without Manage bookings or a PIN. Filter and refuse either table outside device zones. Preserve ordinary move permissions.
- [ ] In `runServiceCommand` recheck party, rights, zones, booking and bill revision. Refuse a first choice on a printed, closed or reopened bill, after any prior payment or during checkout. Allow after checkout fails. Test competing choices and refresh in `till-booking-api.test.ts` and `till-app-table-service.test.ts`. Refuse a second choice on the server. Offer neither replacement nor No booking for a saved choice.
- [ ] `bill-money-notice.test.ts`, `till-app-finish-paid-bills.test.ts`, `customer-menu-app.test.ts`. €10 against €14/€6/€10 gives €4 due/€4 back/manual Print or Email. Retire C1’s Pay list, route and waiting notices, with Counter removal subject to the owner’s answer. Move fixtures to the shared write. Keep payer names and behavioural assertions in the payment and closing suites below.

```
Land-check:
product: 245-305
tests: 350-560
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

## I3 · Undo and release unused payments, conditional on picture 08

<details><summary>Checks and files · 265–320 product lines, 340–510 test lines</summary>

- [ ] `till-app-table-service.test.ts`, `till-booking-api.test.ts`, `till-api.profile-{actions,zones}.test.ts`. Replace the final-choice warning if present. With I2’s seating rights and zone checks, offer replacement or No booking in both menus. Block during checkout, allow after failure. Test “Part of Mia’s €10.00 was refunded or kept as tip.” Otherwise “This booking can no longer be changed.” Test closed and reopened bills and refresh after competing changes.
- [ ] In `runServiceCommand` repeat I2’s checks. **The server asks Bookings inside the transaction whether the entire group belongs to the same seated booking.** Refuse a mixed group. Clear all links and payments together, restore Booked without a table and apply any replacement through I1 in that transaction. Test reselection, retry after undo and failure on the second advance rolling back both in `till-booking-api.test.ts`. In `guest-table-bill.test.ts` undo restores €17.50 due and leaves the bill open and invoice unchanged, nothing numbered or printed.
- [ ] `order-events.test.ts`, `close-of-day.test.ts`. Record `booking.chosen` and `booking.released` permanently in `order_events` with actor, time, booking, bill, payment ids and amounts. Check actors separately. Only automatic release records the system and returned receipt in place of staff. Exclude both events from `everOrdered` in `close-of-day.ts`. Choosing then clearing without ordering raises no day-end alert.
- [ ] DB `bill-{advances,payments}.test.ts`, `migrate.test.ts`. Keep both unique keys, RESTRICT (`schema/bill-advances.ts:35–41`) and move restrictions (`core.sql:129–152`). Replace blanket append-only for `bill_advances` in classification and manifest with update refusal and guarded deletion. Use an `order_events` trigger to delete matching links first, then their received `booking_advance` rows. Narrow `bill_payments_no_delete` (line 276) only for this release. Register replacement triggers in the manifest and core descriptor. Test missing and altered triggers at startup. Direct deletes and link updates must fail.
- [ ] Core triggers check only core records. Require an open bill, never reopened or printed to pay. Block staff release after a bill receipt, pending or received money outside this group, prior deduction, refund or kept tip. Check pending advance refunds and open corrections. Follow `sale_settlements_check_coverage` through corrections, replacements and reissues to compare the current invoice with the applied amount. Allow release of €6 corrected from €10 before choice. Refuse after a later correction. Scope `receivedAfterRow` to its bill. In `advance-card-completes-bill.test.ts` deleting another bill’s newest payment must preserve receipt order.
- [ ] `copied-bill-answer.test.ts`, `return-records.real.test.ts`. After a switch, block staff undo until they answer “Has this table paid?” Match by advance across bills. Only a returned receipt deducting it elsewhere overrides the prior deduction and unanswered question. Automatically release the otherwise unused copy. Exclude `advancesTakenOff` from `advancesLeftWaiting` even without links. Two €15 meals file €30 including the advance. Keep the spare that already took cash separate pending L’s answer.

```
Land-check:
product: 265-320
tests: 340-510
files:
- packages/db/src/classification.ts
- packages/db/src/migrations.ts
- packages/db/src/migrate.test.ts
- packages/db/src/schema/order-events*.ts
- packages/db/src/trigger-refusals.ts
- packages/db/src/schema/bill-advances*.ts
- packages/db/src/schema/bill-payments*.ts
- packages/db/triggers/core.sql
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/*.json
- packages/migrations/migrations.manifest.json
- scripts/migration-baseline-epoch.json
- scripts/append-only-triggers.test.ts
- scripts/behavioural-triggers.test.ts
- scripts/floor-kitchen-triggers.test.ts
- packages/module/src/booking-seats.ts
- packages/module/src/testing/booking-advances*.ts
- packages/bookings/src/bookings*.ts
- packages/bookings/src/floor*.ts
- packages/bookings/src/payments-seat*.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/till-api-errors.ts
- apps/server/src/errors.ts
- apps/server/src/till-api.profile-actions.test.ts
- apps/server/src/till-api.profile-zones.test.ts
- apps/server/src/booking-advance-waiting*.ts
- apps/server/src/bill-advances.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/advance-card-completes-bill.test.ts
- apps/server/src/close-of-day.ts
- apps/server/src/close-of-day.test.ts
- apps/server/src/copied-bill-return.ts
- apps/server/src/copied-bill-answer.test.ts
- apps/server/src/return-records-api.ts
- apps/server/src/return-records.real.test.ts
- apps/server/src/guest-table-bill.test.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/floor*.ts
- apps/till/src/screens/table-party-menu.ts
- apps/till/src/widgets/booking-picker*.ts
- apps/till/src/widgets/table-party-actions.ts
- apps/till/src/widgets/table-details-sheet*.ts
- apps/till/src/widgets/seat-dialog*.ts
- apps/till/src/till-app-table-service.test.ts
- apps/server/src/guide/*/modules.md
- apps/server/src/guide/*/table-service.md
```

</details>
