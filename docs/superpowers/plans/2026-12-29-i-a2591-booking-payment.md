# A2591 · Choose the booking once, then pay the balance

**Reuse search** (`git show bcf77e6abe:<file>`). Extend `seatBooking` and `linkSeatedBooking` in `packages/bookings/src/bookings.ts` and the till’s caller in `floor.ts`. At seating or first choice use C1’s ordinary payment and `linkBookingAdvance` in `apps/server/src/bill-advances.ts`. Keep `f0f0d82f8b`’s checks. Reuse `applySeatedAdvances` with the allergy, checkout, correction and kitchen checks in `booking-advance-take-off.ts:75–86`. This replaces P §11’s delayed writes. No table matching, separate phone deduction or booking question at Finish.

**I2/I3 correction, 30 December.** “I think a waiter must be involved to assign it” (owner, 29 Dec 06:24, `~/waitron-campaign-i/questions.md`). The watcher held I2 at 12:17. This revision awaits review and clearance.

| Pull request | What changes for staff and guests | Product lines | Test lines |
| --- | --- | ---: | ---: |
| I1 · Pay the balance | Seat Mia from her booking and her €10.00 counts as Paid. Her phone shows €7.50 for a €17.50 first round and the server reserves that amount before the kitchen gets the order. Staff can finish an empty table. | 580–660 | 940–1,100 |
| I2a · From the booking | Put the whole amount on an open bill, including at the Counter. | 440–580 | 470–650 |
| I3 · Correct a choice | Move unused money through the same picker. Release a duplicate after a switch. | 420–560 | 520–720 |
| I2b · From the table | Choose, replace or clear the booking. Retire the separate list in Pay. | 300–410 | 360–530 |
| I2c · Closed bills | Reopen and apply together, then refund or keep the excess. | 290–420 | 410–580 |

**Proposed after #7776, lane F’s open-bill refund (3b), A2395 and I1** (watcher 14:24, booking first). Pair I2a with I3 for immediate undo (09:47), then I2b and I2c. Allow three hours each. Estimates include generated changes. See `questions.md` at 14:16, 14:24 and 30 Dec 00:33 for later I1 decisions.

<details><summary>Current design, evidence, dependencies and shared checks</summary>

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), December 2026. Seat `till/u`, order `b1` 1–3 and menus `b2` 5, [quieter order §§1–3, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md), 9 Dec. `1-bill` and `1-finish`, [overpaid §§12–13](../specs/2026-12-02-overpaid-bills-simpler-design.md), 2 and 20 Dec. Phone `s2` 1, `s3` 1–4, `s7`, [online ordering §§6–7](../specs/2026-12-22-online-ordering-design.md), 22 Dec. Keep Dashboard B1–B4, retire till T1–T6 (7 Dec).
- `~/waitron-campaign-p/designs/a2591-2/builder-notes.md` §§1–32, frames 01–08, 10–13, 20–23 and 30–41b replace the earlier drawing. Owner, 29 Dec 13:53, “yes as drawn, except: - if putting it on a table, only show seated tables”. P supplied 33b/c’s words. Keep [Reopen bill and Approval inside a sheet](../../../DESIGN.md) (A2531, 26/28 Dec).
- **Owner decision, reported by the watcher at 10:47 on 29 December 2026.** “Stays open, always (Recommended)”. Refund and Keep as tip leave every bill open. Only a last payment or staff pressing Close closes it. Test this in I1 regardless of P §6. Finish table remains available. See `desk/done/20261229-0818-c-a2395-close-after-refund.md`.
- Keep lane C’s A2395 PR 2 after the chooser. Lane L’s release conditions and 09:43 exception are in `~/waitron-campaign-i/receipts/a2591/lane-l.md`. Lane C owns A2601’s alert when release is blocked.

## Pieces used

- Keep `packages/ui/src/bill-money/{balance,history}.ts`, `widgets/{bill-payments-list,order-foot}.ts`, `state/close-paid-bill.ts` and the customer menu’s `guest-table.ts` function `orderPayments`.
- Extend `widgets/{seat-dialog,table-party-actions}.ts`. Follow `open-bill-picker.ts` with `packages/ui/src/components/wt-{menu-row,dialog,full-screen-panel,top-bar,input,answer-row}.ts`, `packages/shared/src/{text-search,money-format}.ts`, `packages/ui/src/empty-read-message.ts`, `widgets/first-read-notice.ts` and `packages/ui-core/src/components/wt-form-actions.ts`.
- Reuse `partyActionRow`, `widgets/{table-picker,found-booking-dialog,approval-step,cancel-credit-dialog,bill-refund-dialog,bill-refund-ways}.ts`, `screens/{order-destination,till-find-bill-screen}.ts`, UI’s `wt-step-sheet.ts`, `booking-payment-line.ts` and shared `date-time.ts`. Update both shared-piece guides with changed inputs.

I2 and I3 test names omit `.test.ts`. For each case, watch the assertion fail first, then make the smallest change and run the whole named test file. Check English, Spanish and Galician in both themes at 390 and 1280 px. Update all languages and guides with each screen. Only lane P edits DESIGN.md. Each PR carries `Design rule change:`. Get P’s picture read and L’s money read before pushing, then send each landing request through the watcher to the owner.

**I3 only.** Disclose the venue reset on the PR’s first line. Run `pnpm --filter @waitron/server migration-baseline rebuild --set core`, then `scripts/{schema-constraints,append-only-triggers,append-only-migration-sets,behavioural-triggers,floor-kitchen-triggers,starting-migrations}.test.ts`, `packages/composition/src/composition.test.ts` and `packages/fiscal-verifactu/src/{write-path.e2e,inmutabilidad}.test.ts`.

</details>

## I1 · Seat from a booking and pay the balance

<details><summary>Checks and files · 580–660 product lines, 940–1,100 test lines</summary>

- [ ] `booking-seat.test.ts`, `floor-today-seat-api.test.ts`, `payments-seat.test.ts`. Apply each `advancesLeftWaiting` sale once to `tabId` inside seating, through `till-table-routes.ts:333–394` on the till and `bookingAdvanceServices` on Dashboard. Test zero and two advances and a retry. Store choice time and actor (staff plus till device or Dashboard staff). Show original `createdAt` and `recordedBy`, date and time alone on phones.
- [ ] Keep C1’s payment checks, including `checkTradingFor` and `requireEconomicWrite`. Check trading, time and permission to issue without comparing the clock to the last record (`bill-payments.ts:508–519`, `start-clock-gate.ts:28–43`, Veri*Factu `clock-behind.ts:20–25` and `backend.ts:257–279`).
- [ ] `floor-today-seat-api.test.ts`, `till-app-table-service.test.ts`. While the box awaits time confirmation, a prepaid arrival returns 409 `clock.unconfirmed`. The waiter sees “Can't be recorded: the box is waiting for its time to be confirmed.” (`state/table-refusals.ts:54`, `i18n/codes.ts:2506`). The booking stays Booked, with no party, bill or payment link. An arrival without money still works.
- [ ] Picture 01, `seat-dialog.test.ts`. Show “€10.00 paid” on Mia’s arrival card before the press that applies it. Use the sum still waiting, omit the line for zero and translate it in every language. Another booking waits for I2.
- [ ] `bookings-screen.payments.test.ts`, `payments-seat.test.ts`. For a linked prepaid booking skip immediate completion by `usedOnBill`. Block only Cancel on Dashboard and server. Keep the existing Refund refusal (`advance.not_waiting`, `booking-advance-outcome.ts:211`). Hide Complete while money counts on the open bill and show it after a full refund. Leave the server action unchanged (watcher 30 Dec 00:33).
- [ ] `party-bill-actions.test.ts`, `close-of-day.test.ts`. At `recordTableSettlement` (`till-sale.ts:559`, shared by all three settlement paths), complete the linked prepaid booking if still Seated. Resolve Bookings through `ALL_MODULES` like `VENUE_SERVICE` so this works after restart with Bookings off. Reuse that completion for an unpaid departure at `insertDeparture`. Test deferred close, day end and prior manual completion. No bookings trigger, database rebuild or venue reset.
- [ ] `find-bill-bills.test.ts`, `orders-detail.test.ts`, `party-bill-actions.test.ts`. Check Bills and Orders refresh, moves, joins, splits and reopening retaining payment. `holdsPayment` must refuse merging away the paid bill.
- [ ] `bill-money-notice.test.ts`, `till-app-table-service.test.ts`. With no dishes show Total €0.00, Paid €10.00 and Send alone. Omit Overpaid on the order and bill list. Applying the advance or adding a dish that exactly covers it leaves the bill open and invoice unchanged, with nothing numbered or printed. For a fully covered pay-first round send one kitchen ticket as soon as nothing is owed. Keep the allergy check and leave the bill open for Close (watcher 30 Dec 00:51).
- [ ] `finish-party-advances.test.ts`, `till-app-finish-paid-bills.test.ts`. With no dishes, offer the excess only at Finish table, through both refusal paths in `finish-table.ts:239,760`. Test **Refund €10.00** and **Keep €10.00 as tip**. Each corrects the advance in full and lets the table finish without issuing a €0.00 receipt. A kept tip still blocks abandonment (`bill-payment-rows.ts:322`, `party-close.ts:174`). Settle that empty bill through `settleEmptyBill` before finishing, preserving the tip and the general money check.
- [ ] `guest-{table-bill,payment,payment-items,split,send}.test.ts`. Fault 25 — €17.50 without a booking or for another party, €7.50 after €10 or two €3.75 shares. Race phones, retry and refuse stale or excess amounts before SumUp. One deduction, two receipts totalling €17.50.
- [ ] `guest-send.test.ts` and `customer-menu-app.test.ts` (watcher 09:26). Before the kitchen receives the first round, quote and reserve €7.50 on the otherwise empty bill holding only Mia’s €10 booking payment. Test a separate second round. Show Total, Paid and Still to pay while awaiting acceptance. Use the box’s overpaid amount. Leave `unusedSeat` strict so cancelling cannot abandon a paid bill.

```
Land-check:
product: 580-660
tests: 940-1100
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

## I2a · From the booking (01, 30–38b)

**Before I2a.** Settle with the watcher and L whether an unnamed receipt may go on a named invoice, and when a booking completes on a money-only transfer (including Counter). Use P’s five-language refusals in `receipts/a2591/lane-p-i2-words.md`.

- [ ] `find-bill-api`. Extend `find-bill-upcoming.ts` and `customer-bookings.ts`. Keep future bookings. Find today’s and yesterday’s booked, seated or completed bookings with waiting or used payments, including yesterday’s date filter.
- [ ] `found-booking-dialog`, `seat-dialog`. **Put {amount} on a bill** takes all waiting payments together from Bills or the original Seat card only. Test each status with details locked independently of payment actions. Back restores both choices.
- [ ] `till-app-booking-payments`. **A table** filters live `party !== null` before `pickableTables` and `searchBy` on `shownName`. Keep search. “There are no seated tables.” overrides “No results”. Party gone → inline `party.changed_gone`, nothing saved.
- [ ] `till-find-bill-screen`. **Find a bill** starts on Bills, Open, Any date. Select bills only, including saved Counter and departed parties. Exclude bookings, payments and advance receipts.
- [ ] `till-booking-api`. Create a bill only for a party with no bills and apply together (`createPartyBill`). Until I2c list only open bills (dishes and total). Test closed-only parties and filters cannot bypass this, refuse printed bills inline. In I2c include paid times. Link the party unless it already has another booking. Then apply only the money. Test prior cash and completion at close.

**All routes.** In `booking-choice.ts`, recheck session, party, revisions and amounts inside `runServiceCommand`. Test retries and both zones on reads and writes. Assignment and undo need seating rights (`take-orders`) without PIN, even across tables. Ordinary moves keep their permissions. Refuse mismatched full-invoice customers (watcher 12:11). Test `sameIdentity` in `reopened-choices.ts` against each current document after reissue, including matches.

<details><summary>Files and estimates</summary>

```
Land-check:
product: 440-580
tests: 470-650
files:
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- packages/module/src/booking-seats.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/booking-choice*.ts
- apps/server/src/errors.ts
- apps/server/src/till-api-errors.ts
- apps/server/src/till-api.profile-actions.test.ts
- apps/server/src/till-api.profile-zones.test.ts
- apps/server/src/till-api.session-person.test.ts
- apps/till/src/api/find-bill-*.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/find-bill*.ts
- apps/till/src/i18n/strings/floor*.ts
- apps/till/src/i18n/strings/settlement-eu.ts
- apps/till/src/screens/booking-*.ts
- apps/till/src/till-app-booking-payments.test.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/modules.md
- packages/bookings/src/customer-bookings*.ts
- packages/bookings/src/bookings*.ts
- packages/bookings/src/payments-seat*.ts
- apps/server/src/find-bill-api*.ts
- apps/server/src/find-bill-upcoming*.ts
- apps/server/src/find-bill-types.ts
- apps/server/src/booking-advance*.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/till-party-bills.ts
- apps/server/src/parties.ts
- apps/server/src/till-sale.ts
- apps/server/src/reopened-choices*.ts
- apps/server/src/bill-balance.ts
- apps/till/src/widgets/seat-dialog*.ts
- apps/till/src/widgets/found-booking-dialog*.ts
- apps/till/src/widgets/table-party-actions.ts
- apps/till/src/widgets/table-picker*.ts
- apps/till/src/screens/till-find-bill-screen*.ts
- apps/till/src/screens/found-bill-opening*.ts
- apps/till/src/screens/find-bill-*.ts
- apps/till/src/screens/floor-seating.ts
- apps/till/src/screens/till-floor-table-dialogs.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/till-app.ts
- apps/till/src/till-app-find-bill.test.ts
- packages/orders-sales/src/find-bill-*.ts
- packages/module/src/testing/booking-advances*.ts
```

</details>

## I3 · Move unused payments (41–41b)

The watcher chose “the ordinary payment at the choice, released by the database while unused” (29 Dec 09:26, Lane I questions). Moving a row alone leaves No booking without a destination. Marking it declined leaves the unique link in place. Keep the choice history because release removes the payment and its link. L’s fourth condition (09:17) requires release on the spare, “Otherwise €30.00 of meals is filed as €20.00.” Apply the 09:43 exception below.

- [ ] `booking-payment-line`, `found-booking-dialog`. Show place and paid time from the box. Offer **Move** through I2a only while unused, otherwise show `found_booking.closed`.
- [ ] `till-booking-api`, `guest-table-bill`. In `booking-release.ts`, have Bookings verify the whole group belongs to one booking inside the transfer transaction. Test second-payment rollback, replay after undo and €17.50 restored without filing, numbering or printing.
- [ ] DB `order-events`, `bill-advances`, `bill-payments`, `migrate`. Record permanent `booking.chosen` and `booking.released` events including I1 (actor, time, booking, bill, payment IDs, amounts). Exclude from `everOrdered`. Only the release trigger deletes links then payments. Retain uniqueness, references and move guards. Test direct deletes, link updates and missing/altered triggers.
- [ ] Core triggers enforce L’s checks on open bills. Block staff release after issue, printing to pay, reopening, other pending/received money, deduction, refund or tip, during refunds/corrections and before answering the switch question. Allow a €10 invoice corrected to €6 before choosing the €6, reject later changes. Scope `receivedAfterRow` by bill.
- [ ] `return-records.real`. Only a returned receipt using that advance elsewhere overrides cash/card and switch-answer checks on the spare. Preserve even pending cards. Record system and receipt. Exclude `advancesTakenOff` from waiting. With €2 cash, €3 due becomes €13 and two €15 meals file €30.

<details><summary>Files and estimates</summary>

```
Land-check:
product: 420-560
tests: 520-720
files:
- packages/db/src/classification.ts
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
- apps/server/src/advance-taken-off.ts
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
- apps/server/src/guide/*/modules.md
- apps/server/src/guide/*/table-service.md
- apps/server/src/booking-choice*.ts
- apps/server/src/till-api.session-person.test.ts
- apps/till/src/api/find-bill-*.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/find-bill*.ts
- apps/till/src/i18n/strings/floor*.ts
- apps/till/src/i18n/strings/settlement-eu.ts
- apps/till/src/screens/booking-*.ts
- apps/till/src/till-app-booking-payments.test.ts
- packages/ui/src/booking-payment-line*.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- apps/server/src/booking-advance.ts
- apps/server/src/booking-advance-take-off*.ts
- apps/server/src/booking-release*.ts
- apps/server/src/booking-seat.test.ts
- apps/server/src/floor-today-seat-api.test.ts
- apps/server/src/return-records.ts
- apps/server/src/bill-payment-rows.ts
- apps/till/src/widgets/found-booking-dialog*.ts
- apps/till/src/screens/till-find-bill-screen*.ts
```

</details>

## I2b · From the table (01–08)

- [ ] `seat-dialog`, `floor-today-seat-api`. Share **Which booking?** (`booking-picker.ts`) across Seat and both menus. List today’s unseated bookings by time, including late arrivals. Include yesterday’s until business day end. Search name, phone, table and time. Show guests and paid amount. Test retry, empty and freeing the previous table only on confirmation.
- [ ] `till-app-table-service`, `till-booking-api`. Save immediately on the displayed bill or first open bill from Tables. Keep headcount and name, filling a blank once. Refuse printed-to-pay or busy bills inline. Refresh stale choices. Reuse I3 for another bill, replacement or **No booking**. Restore Booked without a table, retaining party name. Explain refunded or tipped money (§11).
- [ ] Retire Pay’s list, notices, words and endpoint. Move fixtures, preserving payer names (`bill-balance.ts:762–768`), allergy, kitchen and money assertions.

<details><summary>Files and estimates</summary>

```
Land-check:
product: 300-410
tests: 360-530
files:
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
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
- apps/customer-menu/src/customer-menu-table-payment.test.ts
- apps/server/src/booking-choice*.ts
- apps/server/src/till-api.session-person.test.ts
- apps/till/src/api/find-bill-*.ts
- apps/till/src/i18n/strings/find-bill*.ts
- apps/till/src/i18n/strings/settlement-eu.ts
- apps/till/src/screens/booking-*.ts
- packages/bookings/src/bookings*.ts
- apps/server/src/return-paid-twice.test.ts
- apps/server/src/return-waiting-refund.test.ts
- apps/server/src/advance-extra-closed-bill.test.ts
- apps/server/src/booking-advance.ts
- apps/till/src/till-app.ts
- apps/till/src/till-app-close-counter-bill.test.ts
- apps/till/src/screens/table-service-*.ts
- packages/module/src/testing/booking-advances*.ts
```

</details>

## I2c · Closed and reopened bills via either destination (34, 38–40c)

- [ ] `bill-reopen-api`, `till-app-reopen-paid-bill`. List closed alongside open. Show place, total, paid time or unpaid, resulting balance and finality. Keep unserved questions, device checks, `payment.take` and earlier-day `sale.rectify` or inline approval. Cancel returns to 39. Test §27 reasons with Back only.
- [ ] In one request and transaction, reopen if needed (`reopenBill`), restore discounts, release any source payment and apply the group. Test rollback, already reopened bills and no subsequent move. Open the seated order or A2531-2’s bill screen.
- [ ] `advance-extra-closed-bill`, `bill-refund-dialog`. €24 paid plus €10 leaves €10 overpaid. Show `whoseMoney`. Refunding guests or keeping the tip leaves a −€10 correction for Print or Email at Close. Refunding Mia delivers her correction to zero immediately, leaving €24 and **Close, no changes**. Both stay open until Close. Check today’s drawer for earlier bills, day close at €14 with €10 extra and €10 on €5 allowing Refund only.

Check A2531-2 availability before I2c.

<details><summary>Files and estimates</summary>

```
Land-check:
product: 290-420
tests: 410-580
files:
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- packages/module/src/booking-seats.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/booking-choice*.ts
- apps/server/src/errors.ts
- apps/server/src/till-api-errors.ts
- apps/server/src/till-api.profile-actions.test.ts
- apps/server/src/till-api.profile-zones.test.ts
- apps/server/src/till-api.session-person.test.ts
- apps/till/src/api/find-bill-*.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/find-bill*.ts
- apps/till/src/i18n/strings/floor*.ts
- apps/till/src/i18n/strings/settlement-eu.ts
- apps/till/src/screens/booking-*.ts
- apps/till/src/till-app-booking-payments.test.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/modules.md
- apps/server/src/bill-reopen*.ts
- apps/server/src/split-after-print*.ts
- apps/server/src/booking-advance*.ts
- apps/server/src/advance-extra-closed-bill.test.ts
- apps/server/src/close-of-day.reopened.test.ts
- apps/server/src/till-sale.ts
- apps/server/src/till-party-bills.ts
- apps/server/src/bill-advances.ts
- apps/server/src/reopened-choices*.ts
- apps/server/src/find-bill-bills*.ts
- apps/till/src/api/orders-api.ts
- apps/till/src/widgets/booking-picker*.ts
- apps/till/src/widgets/cancel-credit-dialog*.ts
- apps/till/src/widgets/bill-refund-*.ts
- apps/till/src/widgets/found-booking-dialog*.ts
- apps/till/src/screens/cancel-credit*.ts
- apps/till/src/screens/till-find-bill-screen*.ts
- apps/till/src/screens/found-bill-*.ts
- apps/till/src/screens/till-bill-refund*.ts
- apps/till/src/state/close-paid-bill*.ts
- apps/till/src/state/reopened-bill*.ts
- apps/till/src/till-app-reopen-paid-bill.test.ts
- apps/till/src/till-app-find-bill-reopen.test.ts
- apps/till/src/till-app-bill-refunds.test.ts
- apps/till/src/till-app.ts
- packages/bookings/src/bookings*.ts
- packages/bookings/src/payments-seat*.ts
```

</details>
