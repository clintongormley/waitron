# A2591 · Choose the booking once, then pay the balance

**Reuse search.** Extend `seatBooking` and `linkSeatedBooking` in `packages/bookings/src/bookings.ts` and the till’s caller in `floor.ts`. At seating or first choice use C1’s ordinary payment and `linkBookingAdvance` in `apps/server/src/bill-advances.ts`. Keep `f0f0d82f8b`’s checks. This replaces P §11’s delayed writes. No table matching, separate phone deduction or booking question at Finish.

**The watcher cleared this plan with the reader’s nine changes** (29 December, 09:47 and 10:25). Lane I builds A2395 PR 1 (C1) first on its own branch and PR, with lane L reviewing it, then builds I1 on C1 (09:48). The owner lands C1 and all three A2591 PRs.

| Pull request | What changes for staff and guests | Product lines | Test lines |
| --- | --- | ---: | ---: |
| I1 · Pay the balance | Seat Mia from her booking and her €10.00 counts as Paid. Her phone shows €7.50 for a €17.50 first round and the server reserves that amount before the kitchen gets the order. Staff can finish an empty table. | 210–260 | 340–485 |
| I2 · Choose the booking | At Seat or in either table menu, staff can identify a party’s booking. The separate list in Pay goes. | 235–290 | 330–520 |
| I3 · Undo, only with approval of 08 | Staff can clear or replace a mistaken choice while the payments are unused. Keep the history and release a duplicate on the spare when the original receipt returns. | 275–330 | 370–550 |

**Landing order.** I1 fixes fault 25 on its own after C1. Keep C1’s short Pay list for walk-ins until I2. The 08:35 drawing includes picture 08. If approved, land I2 and I3 together without a temporary warning. Only if the owner declines undo, omit I3 and have P draw a final-choice warning for I2 before staff save. Estimates include generated files and exclude C1. Allow three hours to open each PR, **445–550 product lines through I2, 720–880 with I3**.

<details><summary>Current design, evidence, dependencies and shared checks</summary>

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), December 2026. Seat `till/u`, order `b1` 1–3 and menus `b2` 5, [quieter order §§1–3, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md), 9 Dec. `1-bill` and `1-finish`, [overpaid §§12–13](../specs/2026-12-02-overpaid-bills-simpler-design.md), 2 and 20 Dec. Phone `s2` 1, `s3` 1–4, `s7`, [online ordering §§6–7](../specs/2026-12-22-online-ordering-design.md), 22 Dec. Keep Dashboard B1–B4, retire till T1–T6 (7 Dec).
- The owner asked for ordinary payments and manual close at exact cover (29 Dec 07:21, P’s drawing 2). Build the server and phone balance now. Screen changes, including I1’s arrival card and I2’s chooser, await the owner’s 08:35 decision on `~/waitron-campaign-p/designs/a2591/design.md` (01–08, 10–13, 20–23), including moves without a PIN and loss of Counter use.
- **Owner decision, reported by the watcher at 10:47 on 29 December 2026.** “Stays open, always (Recommended)”. Refund and Keep as tip leave every bill open. Only a last payment or staff pressing Close closes it. Test this in I1 regardless of P §6. Finish table remains available. See `desk/done/20261229-0818-c-a2395-close-after-refund.md`.
- #7765 → #7776 → F 3b → C1 (behind A2531 2c-1, rebase after #7733) → I1 → I2 (with I3 if approved) → lane C’s A2395 PR 2. See `~/waitron-campaign-c/a2395-ordinary-advance-plan.md` §5. Show C1, I1 and I2 together. For I3 follow L’s four conditions and 09:43 exception in `~/waitron-campaign-i/receipts/a2591/lane-l.md`. Lane C owns the A2601 alert when release is blocked.

## Pieces used

- Keep `packages/ui/src/bill-money/{balance,history}.ts`, `widgets/{bill-payments-list,order-foot}.ts`, `state/close-paid-bill.ts` and the customer menu’s `guest-table.ts` function `orderPayments`.
- Extend `widgets/{seat-dialog,table-party-actions}.ts`. Follow `open-bill-picker.ts` with `packages/ui/src/components/wt-{menu-row,dialog,full-screen-panel,top-bar,input,answer-row}.ts`, `packages/shared/src/{text-search,money-format}.ts`, `packages/ui/src/empty-read-message.ts`, `widgets/first-read-notice.ts` and `packages/ui-core/src/components/wt-form-actions.ts`.

For each case, watch the assertion fail first, then make the smallest change and run the whole named test file. Check both themes at 390 and 1280 px. Update all languages and guides with each screen. Each PR carries `Design rule change:`. After P passes the pictures, send each landing request through the watcher to the owner.

**I3 only.** Disclose the venue reset on the PR’s first line. Run `pnpm --filter @waitron/server migration-baseline rebuild --set core`, then `scripts/{schema-constraints,append-only-triggers,append-only-migration-sets,behavioural-triggers,floor-kitchen-triggers,starting-migrations}.test.ts`, `packages/composition/src/composition.test.ts` and `packages/fiscal-verifactu/src/{write-path.e2e,inmutabilidad}.test.ts`.

</details>

## I1 · Seat from a booking and pay the balance

<details><summary>Checks and files · 210–260 product lines, 340–485 test lines</summary>

- [ ] `booking-seat.test.ts`, `floor-today-seat-api.test.ts`, `payments-seat.test.ts`. Apply each `advancesLeftWaiting` sale once to `tabId` inside seating, through `till-table-routes.ts:333–394` on the till and `bookingAdvanceServices` on Dashboard. Test zero and two advances and a retry. Store choice time and actor (staff plus till device or Dashboard staff). Show original `createdAt` and `recordedBy`, date and time alone on phones.
- [ ] Keep C1’s payment checks, including `checkTradingFor` and `requireEconomicWrite`. Check trading, time and permission to issue without comparing the clock to the last record (`bill-payments.ts:508–519`, `start-clock-gate.ts:28–43`, Veri*Factu `clock-behind.ts:20–25` and `backend.ts:257–279`).
- [ ] `floor-today-seat-api.test.ts`, `till-app-table-service.test.ts`. While the box awaits time confirmation, a prepaid arrival returns 409 `clock.unconfirmed`. The waiter sees “Can't be recorded: the box is waiting for its time to be confirmed.” (`state/table-refusals.ts:54`, `i18n/codes.ts:2506`). The booking stays Booked, with no party, bill or payment link. An arrival without money still works.
- [ ] Picture 01, `seat-dialog.test.ts`. Show “€10.00 paid” on Mia’s arrival card before the press that applies it. Use the sum still waiting, omit the line for zero and translate it in every language. Another booking waits for I2.
- [ ] `bookings-screen.payments.test.ts`, `payments-seat.test.ts`. For a linked prepaid booking skip immediate completion by `usedOnBill`. Block only Cancel on Dashboard and server. Keep the existing Refund refusal (`advance.not_waiting`, `booking-advance-outcome.ts:211`). Keep Complete available, including after a full refund when the party leaves without settling a bill.
- [ ] `party-bill-actions.test.ts`, `close-of-day.test.ts`. At `recordTableSettlement` (`till-sale.ts:559`, shared by all three settlement paths), complete the linked prepaid booking if still Seated. Resolve Bookings through `ALL_MODULES` like `VENUE_SERVICE` so this works after restart with Bookings off. Reuse that completion for an unpaid departure at `insertDeparture`. Test deferred close, day end and prior manual completion. No bookings trigger, database rebuild or venue reset.
- [ ] `find-bill-bills.test.ts`, `orders-detail.test.ts`, `party-bill-actions.test.ts`. Check Bills and Orders refresh, moves, joins, splits and reopening retaining payment. `holdsPayment` must refuse merging away the paid bill.
- [ ] `bill-money-notice.test.ts`, `till-app-table-service.test.ts`. With no dishes show Total €0.00, Paid €10.00 and Send alone. Omit Overpaid on the order and bill list. Applying the advance or adding a dish that exactly covers it leaves the bill open and invoice unchanged, with nothing numbered or printed. For a pay-first till round covered exactly, show the existing waiting-for-payment words beside Close. The dish stays unsent until Close sends it once (C1, watcher 10:25).
- [ ] `finish-party-advances.test.ts`, `till-app-finish-paid-bills.test.ts`. With no dishes, offer the excess only at Finish table, through both refusal paths in `finish-table.ts:239,760`. Test **Refund €10.00** and **Keep €10.00 as tip**. Each corrects the advance in full and lets the table finish without issuing a €0.00 receipt. A kept tip still blocks abandonment (`bill-payment-rows.ts:322`, `party-close.ts:174`). Settle that empty bill through `settleEmptyBill` before finishing, preserving the tip and the general money check.
- [ ] `guest-{table-bill,payment,payment-items,split,send}.test.ts`. Fault 25 — €17.50 without a booking or for another party, €7.50 after €10 or two €3.75 shares. Race phones, retry and refuse stale or excess amounts before SumUp. One deduction, two receipts totalling €17.50.
- [ ] `guest-send.test.ts` and `customer-menu-app.test.ts` (watcher 09:26). Before the kitchen receives the first round, quote and reserve €7.50 on the otherwise empty bill holding only Mia’s €10 booking payment. Test a separate second round. Extend only `reserveApprovedOrder` and its quote. Leave `unusedSeat` strict so cancelling cannot abandon a paid bill.

```
Land-check:
product: 210-260
tests: 340-485
files:
- packages/module/src/booking-seats.ts
- packages/module/src/floor-annotations.ts
- packages/module/src/testing/booking-advances*.ts
- packages/bookings/src/bookings*.ts
- packages/bookings/src/floor*.ts
- packages/bookings/src/payments-seat*.ts
- packages/bookings/src/testing/fake-core.ts
- packages/bookings/src/dashboard/booking-actions*.ts
- packages/bookings/src/dashboard/bookings-screen*.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/till-sale.ts
- apps/server/src/unpaid-departure.ts
- apps/server/src/booking-advance.ts
- apps/server/src/booking-advance-take-off*.ts
- apps/server/src/booking-advance-waiting*.ts
- apps/server/src/bill-advances.ts
- apps/server/src/bill-balance.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/finish-party-service.ts
- apps/server/src/finish-party-advances.test.ts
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
- apps/till/src/api/floor-api.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/floor*.ts
- apps/till/src/widgets/seat-dialog*.ts
- apps/till/src/screens/bill-money-notice*.ts
- apps/till/src/screens/till-table-order-pay-summary.ts
- apps/till/src/screens/finish-paid-bills.ts
- apps/till/src/screens/finish-table.ts
- apps/till/src/till-app-table-service.test.ts
- apps/till/src/till-app-finish-paid-bills.test.ts
- apps/customer-menu/src/table-checkout.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- apps/server/src/guide/*/modules.md
- apps/server/src/guide/*/table-service.md
```

</details>

## I2 · Identify the booking at Seat or in the table menu

<details><summary>Checks and files · 235–290 product lines, 330–520 test lines</summary>

- [ ] `seat-dialog.test.ts`, `till-app-table-service.test.ts`. Offer Another booking or They have a booking when available. One new `widgets/booking-picker.ts` lists today’s unseated bookings and yesterday’s until day end, including late arrivals. Sort by time, search name, phone, table and time. Show guests and paid amount. Test empty, error and retry. At Seat only confirming arrival saves and frees Dining 4. Only if the owner declines undo, test P’s final-choice warning before the saving action at each entry.
- [ ] `till-booking-api.test.ts`, `till-api.profile-{actions,zones}.test.ts`. A menu choice saves immediately on the displayed bill (`table-party-menu.ts`) or first open bill (`table-details-sheet.ts`). Reuse I1’s write. Keep party size and name, filling a missing name once. Test seating at Dining 7 with seating rights, subject to the owner’s pending decision on moves without Manage bookings or a PIN. Filter and refuse either table outside device zones. Preserve ordinary move permissions.
- [ ] In `runServiceCommand` recheck party, rights, zones, booking and bill revision. Refuse a first choice on a printed, closed or reopened bill, after any prior payment or during checkout. Allow after checkout fails. Test competing choices and refresh in `till-booking-api.test.ts` and `till-app-table-service.test.ts`. Refuse a second choice on the server. Offer neither replacement nor No booking for a saved choice.
- [ ] `bill-money-notice.test.ts`, `till-app-finish-paid-bills.test.ts`, `customer-menu-app.test.ts`. €10 against €14/€6/€10 gives €4 due/€4 back/manual Print or Email. Retire C1’s Pay list, route and waiting notices, with Counter removal subject to the owner’s answer. Move fixtures to the shared write. Keep payer names and behavioural assertions in the payment and closing suites below.

```
Land-check:
product: 235-290
tests: 330-520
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

<details><summary>Checks and files · 275–330 product lines, 370–550 test lines</summary>

- [ ] `till-app-table-service.test.ts`, `till-booking-api.test.ts`, `till-api.profile-{actions,zones}.test.ts`. With I2’s seating rights and zone checks, offer replacement or No booking in both menus. Block during checkout, allow after failure. Test “Part of Mia’s €10.00 was refunded or kept as tip.” Otherwise “This booking can no longer be changed.” Test closed and reopened bills and refresh after competing changes.
- [ ] For staff undo, recheck party, rights, zones and bill revision in `runServiceCommand`. **The server asks Bookings inside the transaction whether the entire group belongs to the same seated booking.** Refuse a mixed group. Clear the group’s links and payments together, restore Booked without a table and apply any replacement through I1 in that transaction. Test reselection, retry after undo and failure on the second advance rolling back both in `till-booking-api.test.ts`. In `guest-table-bill.test.ts` undo restores €17.50 due and leaves the bill open and invoice unchanged, nothing numbered or printed.
- [ ] `order-events.test.ts`, `close-of-day.test.ts`. Record `booking.chosen` and `booking.released` permanently in `order_events` with actor, time, booking, bill, payment ids and amounts. Check actors separately. Only automatic release records the system and returned receipt in place of staff. Exclude both events from `everOrdered` in `close-of-day.ts`. Choosing then clearing without ordering raises no day-end alert.
- [ ] DB `bill-{advances,payments}.test.ts`, `migrate.test.ts`. Keep both unique keys, RESTRICT (`schema/bill-advances.ts:35–41`) and move restrictions (`core.sql:129–152`). Replace blanket append-only for `bill_advances` in classification and manifest with update refusal and guarded deletion. Use an `order_events` trigger to delete matching links first, then their received `booking_advance` rows. Narrow `bill_payments_no_delete` (line 276) only for this release. Register replacement triggers in the manifest and core descriptor. Test missing and altered triggers at startup. Direct deletes and link updates must fail.
- [ ] Core triggers check only core records. Require an open bill, never reopened or printed to pay. Block staff release after a bill receipt, pending or received money outside this group, prior deduction, refund or kept tip. Check pending advance refunds and open corrections. Follow `sale_settlements_check_coverage` through corrections, replacements and reissues to compare the current invoice with the applied amount. Allow release of €6 corrected from €10 before choice. Refuse after a later correction. Scope `receivedAfterRow` to its bill. In `advance-card-completes-bill.test.ts` deleting another bill’s newest payment must preserve receipt order.
- [ ] `copied-bill-answer.test.ts`. After a switch, staff must answer “Has this table paid?” before undo. Other cash or card payments still block staff undo. Keep this separate from automatic release.
- [ ] `return-records.real.test.ts` (L, 09:43). Only a returned receipt using the same advance elsewhere lets the database release the spare’s duplicate immediately, even before that answer. Test cash, card and a card payment in progress. Preserve each. Require an open bill with no receipt of its own, never printed to pay or reopened, and none of the advance refunded or kept as tip.
- [ ] In `booking-advance-left.ts`, exclude `advancesTakenOff` from `advancesLeftWaiting` even without links. In `return-records.real.test.ts`, check the €10.00 is never offered again. For two €15.00 meals with €2.00 cash on the spare, its balance rises from €3.00 to €13.00 and paying it brings the filed total to €30.00 including the advance.

```
Land-check:
product: 275-330
tests: 370-550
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
- apps/server/src/booking-advance-left.ts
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
