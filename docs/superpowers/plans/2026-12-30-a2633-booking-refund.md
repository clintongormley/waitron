# A2633 · Settle a booking’s card return once

## Reuse search

I searched server and Bookings code and the A2396 and A2402 plans for `advancesLeftWaiting`, `payment_check` and `fileCorrectionIn`. Keep the shared balance for till Cancel and Take off. It counts corrections. Add a Dashboard read deducting completed card returns from the daily check without a correction link. Waitron’s own booking refunds can also lack a link, so exclude them. Confirm this distinction with L.

Stack on J’s A2178 1b (`d7888bd720`), which must land first. I repeated L’s R1–R4 there. The reader route answered 404 on `07a8c84128`. Reuse J’s reader and recording of the return on filing.

## One action

1. Fail first with `readerBooking` and `storeFoundRefunds` in `till-booking-api.test.ts`. Cross €40 and €10 back on €40 with receipts (R5), full invoices (R1), Give back and Keep. Check links, delivery, outcomes, no duplicate on retry and no second payout. Check Dashboard amounts and requests in both suites below.
2. Confirm the remaining €30 and document before writing. Reject stale details. Keep till Cancel’s refusal until filing. Test Dashboard Cancel and No-show with no payment left, including refusal without correction rights. Keep economic, clock and permission checks before filing, even at zero. Exclude advances on bills and check for open corrections on both advance and target.
3. Before any early return, pass the stored amount as gross and its cents last to unchanged `checkCorrectionOpenable`. Use `insertCorrection`, `linkRefundToCorrection` and `fileCorrectionIn` with Dashboard authority. Pass the database through the service callers below. Send nothing. Reread in the same transaction. Use `creditToZero` and the existing choice for €30 or do nothing at zero. Test an already credited invoice stays at zero. Never invent or split a refund to fit. A mark alone awaits C’s A2617.

**Current design and pieces used** · Keep Dashboard’s booking confirmation and shared payment line. **Watcher decision before build** — at zero, hiding Refund leaves completed bookings without an action. J displays a card return but stores only one outcome in the view. Agree how to file at zero and show €10 back plus €30 kept or refunded before changing controls or words.

Run unchanged golden and inmutabilidad checks. L reads before push. Give J the commit for 2a. Owner lands through the watcher.

```
Land-check:
product: 90-180
tests: 120-260
files:
- apps/server/src/booking-advance*.ts
- apps/server/src/boot.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/testing/booking-payment-credit.ts
- apps/server/src/testing/booked-party.ts
- apps/server/src/testing/customer-copy.ts
- apps/server/src/booking-payment-delivery.test.ts
- apps/server/src/customer-find-api.test.ts
- apps/server/src/finish-party-advances.test.ts
- apps/server/src/orders-sale-without-order.test.ts
- apps/server/scripts/a1308/time-today-wake.ts
- packages/module/src/booking-seats.ts
- packages/bookings/src/dashboard/booking-payment-actions*.test.ts
- docs/superpowers/plans/2026-12-30-a2633-booking-refund.md
```
