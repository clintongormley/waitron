# A2591 · Choose the booking once, then pay the balance

## Reuse search

- `git diff ed11b90531...fix/c-a2395-pay-after-keep` and `git grep` there. Reuse `linkBookingAdvance`. Move completion from `usedOnBill` to bill close. C replaces Take off, Keep the difference and Refund the difference.
- Traced `seatBooking` and `linkSeatedBooking` in `bookings.ts`. Extend `floor.ts` to accept another table like Dashboard. Use `CustomerBookings.read` by bill id. Keep `f0f0d82f8b`’s party, join, split, pay-first, retry and filing checks. Drop table matching, phone deduction and Finish prompts.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), December 2026. Seat `till/u`, order `b1` 1–3 and both menus `b2` 5, [quieter order §§1–3, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md), 9 Dec. Overpaid `1-bill` and `1-finish`, [§§12–13](../specs/2026-12-02-overpaid-bills-simpler-design.md), 2 and 20 Dec. Phone `s2` 1, `s3` 1–4, `s7`, [§§6–7](../specs/2026-12-22-online-ordering-design.md), 22 Dec. Keep Dashboard B1–B4, retire till T1–T6 (7 Dec, adviser advances piece 4 §Screens).
- **Owner, 29 Dec 07:21/07:25.** Staff choose the booking. Paid counts immediately. Use ordinary Pay, Refund or Keep as tip. Exact cover stays open until staff close it.
- **Awaiting owner approval** of `~/waitron-campaign-p/designs/a2591/design.md` drawing 2 (01–08, 10–13, 20–23). It lets any waiter who can seat guests assign another table without a PIN, allows undo with the payment and removes booking payments at the Counter.
- **Before building**, settle whether Refund or Keep closes the bill (P’s `builder-notes.md` §6 says yes, C §3 proposes no). Lane L checks deferred writes and filing at close (§18). Await watcher clearance.

## Pieces used

- Extend `widgets/{seat-dialog,table-party-actions}.ts`. Reuse `packages/ui/src/components/wt-{menu-row,dialog,full-screen-panel,top-bar,input,answer-row}.ts`, `packages/shared/src/{text-search,money-format}.ts`, `packages/ui/src/empty-read-message.ts`, `widgets/first-read-notice.ts` and `packages/ui-core/src/components/wt-form-actions.ts`.
- Keep `packages/ui/src/bill-money/{balance,history}.ts`, `widgets/{bill-payments-list,order-foot}.ts`, `state/close-paid-bill.ts` and `guest-table.ts`’s `orderPayments`.

**Order** per watcher 08:42 and `~/waitron-campaign-c/a2395-ordinary-advance-plan.md` §5. #7765 → #7776 → F 3b → C1 (ordinary row) → I1 → I2 → C2 (remove kept-part arithmetic). Show C1 and both I PRs together. Run each named test red then green.

## I1 · Count the selected booking on one bill

- [ ] `booking-seat.test.ts`, `payments-seat.test.ts`, `bookings-screen.payments.test.ts` — till and Dashboard seating, two advances, restart. Extend `booking-seats.ts` and `payments-seat.ts`. For each seated booking, count `advancesLeftWaiting` once on its `tabId` in `bill-payment-rows.ts` and `bill-advances.ts`. Exclude tied payments from Pay’s list. Hide and block Dashboard Refund, Cancel and Complete while tied.
- [ ] `booking-advance-take-off.test.ts` — choice files nothing. To allow undo (`packages/db/drizzle/0000_baseline.sql` lines 1619, 3496, 3643), write C’s payment and link atomically at first other payment (immediately if present), print to pay, refund, tip or close. Complete on close including day end. Display the original recording date/time and staff name (phone omits name). Preserve stored times.
- [ ] `guest-{table-bill,payment,split,payment-items,send}.test.ts` — fault 25. Before selection or for another party at that table, show €17.50 without booking details. After €10, charge €7.50 or two €3.75 shares. Race phones and retry. Reject stale or excessive amounts before SumUp. Assert one deduction and €17.50 filed across both receipts. Pay-first uses the same balance in `guest-send.ts` and `table-checkout.ts`.

Land-check:
product: 480-730
tests: 540-820
files:
- packages/module/src/booking-seats.ts
- packages/bookings/src/*booking*.ts
- packages/bookings/src/payments-seat*.ts
- packages/bookings/src/routes*.ts
- packages/bookings/src/dashboard/booking*.ts
- apps/server/src/booking-*.ts
- apps/server/src/bill-*.ts
- apps/server/src/guest-*.ts
- apps/server/src/online-payment.ts
- apps/server/src/meal-end*.ts
- apps/server/src/close-of-day*.ts
- apps/server/src/finish-party-*.ts
- apps/server/src/parties.ts
- apps/server/src/guide/*/modules.md
- apps/server/src/boot.ts
- apps/server/src/till-*.ts
- apps/server/src/table-payment.ts
- apps/customer-menu/src/table-checkout.ts
- apps/customer-menu/src/customer-menu-app.test.ts

## I2 · Choose or correct the booking

- [ ] `floor-today-seat-api.test.ts`, `till-booking-api.test.ts` — extend `till-table-routes.ts`, `till-booking-api.ts` and `floor-api.ts`. Seating Mia at 7 frees Dining 4. Check seating rights, zones and current party/bill/booking together. Reject printed, pending-card, final or reopened changes atomically. Refresh stale choices. Moves, joins and splits retain the link with the bill.
- [ ] `seat-dialog.test.ts`, `till-app-table-service.test.ts` — one `widgets/booking-picker.ts`. Seat shows paid amount and waits for arrival confirmation. Booking saves immediately on the displayed bill (`table-party-menu.ts`) or first open bill (`table-details-sheet.ts`). Search unseated bookings by name, phone, table or time, including late arrivals today and yesterday until day end. Preserve walk-in size and fill only a missing name. Reselect to move. Replacement or No booking returns the original booking and money without a table.
- [ ] Remove Pay list, route and waiting notices across languages and guides. `bill-money-notice.test.ts`, `till-app-finish-paid-bills.test.ts`, `customer-menu-app.test.ts` — €10 paid against €14/€6/€10 gives €4 due/€4 back/manual Print or Email. Empty shows Total, Paid and Send. Finish offers the full excess.

Both PRs carry `Design rule change:`. Check both themes and widths. After P passes, request watcher landing by section. Never merge.

Land-check:
product: 430-680
tests: 390-660
files:
- packages/module/src/floor-annotations.ts
- packages/module/src/booking-seats.ts
- packages/bookings/src/floor*.ts
- packages/bookings/src/bookings*.ts
- apps/server/src/till-*.ts
- apps/server/src/floor-today-seat-api.test.ts
- apps/server/src/booking-advance-*.ts
- apps/server/src/bill-*.ts
- apps/server/src/parties.ts
- apps/server/src/party-*.ts
- apps/server/src/move-bill.ts
- apps/server/src/table-actions.ts
- apps/server/src/guest-split.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/modules.md
- apps/till/src/api/*.ts
- apps/till/src/i18n/*
- apps/till/src/screens/*bill*.ts
- apps/till/src/screens/*table*.ts
- apps/till/src/state/till-table-*.ts
- apps/till/src/widgets/*booking*.ts
- apps/till/src/widgets/*table*.ts
- apps/till/src/widgets/seat-dialog*.ts
- apps/till/src/widgets/bill-pay*.ts
- apps/till/src/till-*.ts
- apps/customer-menu/src/customer-menu-app.test.ts
