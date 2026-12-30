# A2591 · Choose the booking once, then pay the balance

**Reuse search** (`git show bcf77e6abe:<file>`). Extend `seatBooking` and `linkSeatedBooking` in `packages/bookings/src/bookings.ts` and the till’s caller in `floor.ts`. At seating or first choice use C1’s ordinary payment and `linkBookingAdvance` in `apps/server/src/bill-advances.ts`. Keep `f0f0d82f8b`’s checks. Reuse `applySeatedAdvances` with the allergy, checkout, correction and kitchen checks in `booking-advance-take-off.ts:75–86`. This replaces P §11’s delayed writes. No table matching, separate phone deduction or booking question at Finish.

**I2/I3, 30 December.** “I think a waiter must be involved to assign it” (owner, 29 Dec 06:24, `~/waitron-campaign-i/questions.md`). Claude reviewed `ae093fbd0d` (`receipts/a2591/i2-report-0304.md`). The watcher cleared part 2 with changes at 03:24 in the same questions file. Lane L has two separate decisions below. The owner’s 13:53 answer covers the drawing.

| Pull request | What changes for staff and guests | Product lines | Test lines |
| --- | --- | ---: | ---: |
| I1 · Pay the balance | Seat Mia from her booking and her €10.00 counts as Paid. Her phone shows €7.50 for a €17.50 first round and the server reserves that amount before the kitchen gets the order. Staff can finish an empty table. | 580–660 | 940–1,100 |
| I2a · From the booking | Put the whole amount on a seated table’s open bill. Find a bill and Counter follow separately. | 805–805 | 927–927 |
| I2a · Find a bill | Choose an open bill, including a parked or sent Counter order, from Bills or Seat. | 352–352 | 322–322 |
| I3 · Move | Move unused money through the same picker. Staff use Reopen bill after a duplicate. | 280–455 | 340–700 |
| I2b · From the table | Choose, replace or clear the booking. Retire the separate list in Pay. | 300–600 | 360–550 |
| I2c · Closed bills | Reopen and apply together, then refund or keep the excess. | 290–420 | 410–580 |

**Build order.** Keep #7776, lane F’s open-bill refund (3b) and A2395 PR 1 as prerequisites. Stack I2a on I1 and I3 on I2a for immediate undo, then I2b and I2c. Nothing in A2591 lands before #7871 (A2395 1b, watcher 01:43). Show the owner all of part 2 together once. Allow three hours per PR. Estimates include generated changes. At the watcher’s direction on 30 December at 03:24, split **Find a bill** (38–38b, including Counter) into its own PR within this set. See `questions.md` at 14:16, 14:24 and 30 Dec 00:33 for later I1 decisions.

<details><summary>Current design, evidence, dependencies and shared checks</summary>

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), December 2026. Seat `till/u`, order `b1` 1–3 and menus `b2` 5, [quieter order §§1–3, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md), 9 Dec. `1-bill` and `1-finish`, [overpaid §§12–13](../specs/2026-12-02-overpaid-bills-simpler-design.md), 2 and 20 Dec. Phone `s2` 1, `s3` 1–4, `s7`, [online ordering §§6–7](../specs/2026-12-22-online-ordering-design.md), 22 Dec. Keep Dashboard B1–B4, retire till T1–T6 (7 Dec).
- `~/waitron-campaign-p/designs/a2591-2/builder-notes.md` §§1–32, frames 01–08, 10–13, 20–23 and 30–41b replace the earlier drawing. Owner, 29 Dec 13:53, “yes as drawn, except: - if putting it on a table, only show seated tables”. P supplied 33b/c’s words. Keep [Reopen bill and Approval inside a sheet](../../../DESIGN.md) (A2531, 26/28 Dec).
- **Owner decision, reported by the watcher at 10:47 on 29 December 2026.** “Stays open, always (Recommended)”. Refund and Keep as tip leave every bill open. Only a last payment or staff pressing Close closes it. Test this in I1 regardless of P §6. Finish table remains available. See `desk/done/20261229-0818-c-a2395-close-after-refund.md`.
- Keep lane C’s A2395 PR 2 after the chooser. Lane L’s release conditions and conditional 09:43 exception are in `~/waitron-campaign-i/receipts/a2591/lane-l.md`. Lane C owns A2601’s alert and A2632’s check for a payment already taken off.

## Pieces used

- Keep `packages/ui/src/bill-money/{balance,history}.ts`, `widgets/{bill-payments-list,order-foot}.ts`, `state/close-paid-bill.ts` and the customer menu’s `guest-table.ts` function `orderPayments`.
- Extend `widgets/{seat-dialog,table-party-actions}.ts`. Follow `open-bill-picker.ts` with `packages/ui/src/components/wt-{menu-row,dialog,full-screen-panel,top-bar,input,answer-row}.ts`, `packages/shared/src/{text-search,money-format}.ts`, `packages/ui/src/empty-read-message.ts`, `widgets/first-read-notice.ts` and `packages/ui-core/src/components/wt-form-actions.ts`.
- Reuse `partyActionRow`, `widgets/{table-picker,found-booking-dialog,approval-step,cancel-credit-dialog,bill-refund-dialog,bill-refund-ways}.ts`, `screens/{order-destination,till-find-bill-screen}.ts`, UI’s `wt-step-sheet.ts`, `booking-payment-line.ts` and shared `date-time.ts`. Update both shared-piece guides with changed inputs.

I2 and I3 test names omit `.test.ts`. For each case, watch the assertion fail first, then make the smallest change and run the whole named test file. Check English, Spanish and Galician in both themes at 390 and 1280 px. Update all languages and guides with each screen. Only lane P edits DESIGN.md. Each PR carries `Design rule change:`. Get P’s picture read and L’s money read before pushing. Send the landing requests through the watcher for one owner review of part 2.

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
- [ ] `guest-send.test.ts` and `customer-menu-app.test.ts` (watcher 09:26). Before the kitchen receives the first round, quote and reserve €7.50 on the otherwise empty bill holding only Mia’s €10 booking payment. After the kitchen receives every dish, use the same open bill while booking credit remains. After a €3 beer, show Paid €7 and charge €13 for a €20 order. With no credit left, keep rounds separate (watcher 30 Dec 04:08). Show Total, Paid and Still to pay while awaiting acceptance. Use the box’s overpaid amount. Leave `unusedSeat` strict so cancelling cannot abandon a paid bill.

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

**Reuse at `2b9382eb02`.** Put party and destination checks in new `apps/server/src/booking-choice.ts`. Import `readPartyBills`, `createPartyBill` and `runServiceCommand` from `parties.ts` (1,000 lines). Put the Bills selection mode in new `apps/till/src/screens/find-bill-booking-choice.ts`. Extract the result rows from `till-find-bill-screen.ts:882–927` (998 lines in the file) to share the existing row renderers and leave room for wiring. Reuse these files through I2c. Use P’s six-language wording in `~/waitron-campaign-i/receipts/a2591/lane-p-i2-words.md`.

- [ ] `find-bill-api`. Extend `find-bill-upcoming.ts` and `customer-bookings.ts`. Keep future bookings. Find today’s and yesterday’s booked, seated or completed bookings with waiting or used payments, including yesterday’s date filter.
- [ ] **Watcher clarification, 30 December 05:25, lane I questions.** Only offer and accept assignment for the current or previous business day. Keep future bookings searchable. Test the business day boundary in the till and on the server, including a direct request. When closing a bill, never complete a future booking. Copy the booking name only when newly linking an unnamed party. Keep a name staff entered. After a lost reply, retry the same request with the same id and revisions.
- [ ] `found-booking-dialog`, `seat-dialog`. **Put {amount} on a bill** takes all waiting payments together from Bills or the original Seat card only. Test each status with details locked independently of payment actions. Back restores both choices.
- [ ] `till-app-booking-payments`. **A table** filters live `party !== null` before `pickableTables` and `searchBy` on `shownName`. Keep search. “There are no seated tables.” overrides “No results”. Party gone → inline `party.changed_gone`, nothing saved.
- [ ] `till-find-bill-screen`. **Find a bill** starts on Bills, Open, Any date. Reuse `billFilters`, `billQuery`, `openRow` and `findBillRow`. Select bills only, including saved Counter and departed parties. Exclude bookings, payments and advance receipts even after changing filters. Keep ordinary Bills unchanged.
- [ ] `till-booking-api`, `till-app-booking-payments`. Count all the party’s bills before filtering. With none, create a bill and apply the payment in one transaction. If the sole bill is open, apply and open it. With several, ask **Which bill?** and show dishes and total for each open bill. Until I2c exclude closed bills from both routes, recheck at the write and refuse printed bills inline. Keep any other booking attached to the party and apply only the money. Otherwise link the party where there is one. Test prior cash.
- [ ] If the only bill is closed, show **“{table}'s bill is closed.”** using the tile name. Keep the table list and Back, clear the red line on another choice and create nothing. Send P one Spanish capture at 390 px. Omit this temporary state from the owner’s pictures.
- [ ] `payments-seat`, `till-booking-api`. Use `applySeatedAdvances` without `usedOnBill`’s immediate completion. At close reuse `completePrepaidBooking` (`till-sale.ts:559–574`). In Bookings extend `completeSeatedBill` with a separate lookup from the current `billPayments.workingOrderId` through `billAdvances.billPaymentId` and `advanceSaleId` to `bookingAdvances.bookingId`. Keep the lookup valid after reopening a printed bill moves the payment (`split-after-print-money.ts:43`). Test a booked customer at the Counter with no tab and money alone on another booking’s bill. The paying booking stays open through assignment and closing an unrelated bill, then completes once at its own bill’s close. Preserve the other booking’s link and leave completed bookings alone.

**All routes.** In `booking-choice.ts`, recheck session, party, revisions and amounts inside `runServiceCommand`. Test retries and both zones on reads and writes. Assignment and undo need seating rights (`take-orders`) without PIN, even across tables. Ordinary moves keep their permissions.

- [ ] `till-booking-api`, `booking-advance-waiting`. A bill with a plain receipt accepts both named and unnamed payments. If the bill’s invoice names a customer, refuse a payment invoiced to someone else (watcher 12:11). **Only once L confirms**, refuse an unnamed payment receipt on that bill too. Use P §28 with Back, leaving the entire group where it was. Test each current document after reissue with `sameIdentity` (`reopened-choices.ts:26–32`). Extend `currentDocuments` (`booking-advance-left.ts:20–44`) to read the identifier type and country alongside the tax number. Never infer identity from the booking contact name.
- [ ] `till-app-booking-payments`. Keep the way back to ordinary **Bills**. For the same customer, open the waiting payment’s receipt by number, choose **Make it a full invoice** when offered, enter that customer and delivery, confirm and retry the booking. Test refusal then success with the same payment (`found-bill-opening.ts:842–849`, `till-receipt-full-invoice.ts:69–99`, `booking-advance-waiting.test.ts:161–204`). Otherwise staff can choose a compatible bill or return a waiting payment through Dashboard → **Bookings** → **Refund…** and settle the bill separately (`booking-payment-row.ts:43–59`, `booking-advance-outcome.ts:203–213`). Put these choices in the guide, keeping the refusal to P’s sentence.

<details><summary>Files and estimates</summary>
**I2a size, 30 December, after Lane L’s read.** The watcher cleared the midnight fix and three checks at 06:51 in Lane I’s questions. Seat uses the same business day as assignment, including when its 30-minute window crosses the start of the next day. At close, a future booking still marked Booked stays open. Check a card payment in flight, another party’s bill and a changed amount before assignment.

`git diff --numstat 315afc23a2 50f679c484` gives product +805/−97, tests +925/−14 and test support +2/−0. This excludes **Find a bill** and Counter.

```
Land-check:
product: 805-805
tests: 927-927
files:
- packages/shared/src/business-day-clock.ts
- packages/shared/src/index.ts
- packages/module/src/floor-annotations.ts
- packages/bookings/src/floor.ts
- apps/server/src/floor-today-seat-api.test.ts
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
- apps/server/src/till-sale.ts
- apps/server/src/reopened-choices*.ts
- apps/server/src/bill-balance.ts
- apps/till/src/widgets/seat-dialog*.ts
- apps/till/src/widgets/found-booking-dialog*.ts
- apps/till/src/widgets/table-party-actions.ts
- apps/till/src/widgets/table-picker*.ts
- apps/till/src/screens/till-find-bill-screen*.ts
- apps/till/src/screens/find-bill-booking-choice.ts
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

## I2a · Find a bill and Counter (38–38b)

Separate pull request for the Find a bill choice above, as directed by the watcher on 30 December at 03:24. The till test checks that choosing a parked or sent €60 Counter bill from Bills or Seat opens that order with €20 left to pay after a €40 payment. The server test checks the assignment, retry and kitchen state. The watcher’s 06:46 direction on 30 December includes sent orders without receipts, live row states and the Bills refusal box. Keep the bottom bar covered and omit the single-option Bills filter. Closed bills stay with I2c.

The watcher cleared lane N’s two findings on 30 December at 09:00. Open the selected Counter order even when another saved order is on screen, both on a direct press in Bills and after applying a payment. Check that grouped results leave the bill choice open, a lost reply only retries the same bill and a restricted till cannot apply money at another counter.

```
Land-check:
product: 352-360
tests: 322-450
files:
- apps/server/src/booking-choice.ts
- apps/server/src/find-bill-bills.test.ts
- apps/server/src/find-bill-bills.ts
- apps/server/src/find-bill-page.ts
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/gl/table-service.md
- apps/server/src/till-booking-api.test.ts
- apps/till/src/api/find-bill-types.ts
- apps/till/src/screens/find-bill-booking-choice.ts
- apps/till/src/screens/find-bill-filters.ts
- apps/till/src/screens/find-bill-open-row.ts
- apps/till/src/screens/find-bill-open.ts
- apps/till/src/screens/floor-seating.ts
- apps/till/src/screens/till-find-bill-screen.test.ts
- apps/till/src/screens/till-find-bill-screen.ts
- apps/till/src/screens/till-floor-screen.ts
- apps/till/src/screens/till-floor-table-dialogs.ts
- apps/till/src/till-app.ts
- apps/till/src/till-app-parties.test.ts
- apps/till/src/till-screen-bodies.ts
- apps/till/src/widgets/booking-payment-choice.ts
- apps/till/src/widgets/found-booking-dialog.test.ts
- apps/till/src/widgets/seat-dialog.test.ts
- apps/till/src/widgets/seat-dialog.ts
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
```

## I3 · Move unused payments (41–41b)

Keep one database release for **Move**, replacement and **No booking** (watcher, 29 Dec 09:26 and 30 Dec 03:24). Moving a row alone needs a destination. Marking it declined leaves the unique link in place. I3 depends on both #7855 (**Reopen bill** asks for the missing payment, per the watcher) and lane C’s A2632 (a payment already taken off stays out of the waiting list). Check both together before relying on them.

- [ ] `booking-payment-line`, `found-booking-dialog`. Show place and paid time from the box. Offer **Move** through I2a only while unused, otherwise show `found_booking.closed`.
- [ ] `till-booking-api`, `guest-table-bill`. In `booking-release.ts`, have Bookings verify the whole group belongs to one booking inside the transfer transaction. Test second-payment rollback, replay after undo and €17.50 restored without filing, numbering or printing. After a move only closing the destination completes the paying booking.
- [ ] DB `order-events`, `bill-advances`, `bill-payments`, `migrate`. Write only the permanent `booking.released` event. Before deleting, copy each payment’s chooser and time (`requestedBy`, `source`, `deviceId`, `receivedAt` at `2b9382eb02:apps/server/src/booking-advance-take-off.ts:125–143`), booking, bill, payment and advance IDs and amounts. Record who released them and when separately. Test different staff and times, including a Dashboard choice. No extra write at selection or change to I1. Exclude the release from `everOrdered`. Only the release trigger deletes links then payments. Retain uniqueness, references and move guards. Test direct deletes, link updates and missing/altered triggers.
- [ ] Core triggers enforce L’s checks on open bills. Block staff release after issue, printing to pay, reopening, pending or received money from other payment methods, deduction, refund or tip, during refunds/corrections and before answering the switch question. Allow a €10 invoice corrected to €6 before choosing the €6, reject later changes. Scope `receivedAfterRow` by bill.
- [ ] Once #7855 and #7867 land, leave the spare’s copy alone. Check the returned receipt case against #7855 and A2632. Staff use **Reopen bill**, collect the missing €10 and close. Check two €15 meals file €30 in total and the payment never appears as waiting again.
- [ ] With two bookings on one bill, move only the chosen booking’s payments. Check the other payment stays linked and still reduces the original balance. Keep every other refusal, including an unanswered switch question on either bill.

<details><summary>Files and estimates</summary>

```
Land-check:
product: 280-455
tests: 340-700
files:
- docs/developers/conventions-data.md
- packages/composition/src/modules.ts
- apps/server/src/booking-advance.ts
- apps/server/src/booking-payment-used-elsewhere.test.ts
- apps/server/src/boot.ts
- apps/server/src/boot.failed-start.test.ts
- apps/server/src/day-close-alert.test.ts
- apps/till/src/widgets/booking-payment-choice.ts
- apps/till/src/widgets/seat-dialog.test.ts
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
- apps/server/src/booking-advance-waiting.test.ts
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
- apps/server/src/booking-release*.ts
- apps/server/src/return-records.ts
- apps/server/src/bill-payment-rows.ts
- apps/till/src/widgets/found-booking-dialog*.ts
- apps/till/src/screens/find-bill-booking-choice.ts
```

Lane L agreed to omit automatic release on 30 December at 04:26, subject to #7855 and #7867 landing. The watcher confirmed at 04:31 and cleared moving one of two bookings and the revised estimates at 10:04 in Lane I’s `questions.md`.

</details>

## I2b · From the table (01–08)

When deciding when a booking finishes, include lane N’s 30 December 08:56 case. Staff apply €10 to a reopened bill, give it back in cash and close the bill. N found that the booking stayed Booked or Seated at both a table and the Counter. The watcher assigned this question here at 09:00.

- [ ] `seat-dialog`, `floor-today-seat-api`. Share **Which booking?** (`booking-picker.ts`) across Seat and both menus. List today’s unseated bookings by time, including late arrivals. Include yesterday’s until business day end. Search name, phone, table and time. Show guests and paid amount. Test retry, empty and freeing the previous table only on confirmation.
- [ ] `till-app-table-service`, `till-booking-api`. Save immediately on the displayed bill or first open bill from Tables. Keep headcount and name, filling a blank once. Refuse printed-to-pay or busy bills inline. Refresh stale choices. Reuse I3 for another bill, replacement or **No booking**. Restore Booked without a table, retaining party name. Explain refunded or tipped money (§11).
- [ ] Retire Pay’s list, notices, words and endpoint. Move fixtures, preserving payer names (`bill-balance.ts:762–768`), allergy, kitchen and money assertions.

<details><summary>Files and estimates</summary>

```
Land-check:
product: 300-600
tests: 360-550
files:
- apps/server/src/bill-reopen-close.ts
- apps/till/src/api/client.test.ts
- apps/till/src/state/floor-job-actions.ts
- apps/till/src/till-app-parties.test.ts
- packages/bookings/src/customer-bookings.ts
- packages/module/src/index.ts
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

- [ ] `bill-reopen-api`, `till-app-reopen-paid-bill`. Remove I2a’s temporary sentence. If the table’s only bill is closed, go straight to **Reopen bill**. With several bills list closed alongside open, with paid times. Show place, total, paid time or unpaid, resulting balance and finality. Keep unserved questions, device checks, `payment.take` and earlier-day `sale.rectify` or inline approval. Cancel returns to 39. Test §27 reasons with Back only.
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
- apps/till/src/screens/find-bill-booking-choice.ts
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
