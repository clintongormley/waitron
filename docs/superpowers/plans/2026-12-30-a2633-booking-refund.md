# A2633 · Settle a booking’s card return once

## Reuse search

I searched server and Bookings code and the A2396 and A2402 plans for `advancesLeftWaiting`, `payment_check` and `fileCorrectionIn`. Keep the shared balance for till Cancel and Take off. It counts corrections. Add a Dashboard read deducting completed card returns from the daily check without a correction link. Waitron’s own booking refunds can also lack a link, so exclude them. Confirm this distinction with L.

Stack on J’s A2178 1b (`d7888bd720`), which must land first. I repeated L’s R1–R4 there. The reader route answered 404 on `07a8c84128`. Reuse J’s reader and recording of the return on filing.

## Watcher decisions, 30 December 03:14 and 03:15

These replace the earlier instructions about completed bookings and provider marks below.

- On a completed booking with a stored full return and its correction still due, staff confirm the amount and document through the existing refund window. Show what went back and when. File once and send nothing. P settles the words. The alert points to Bills and stays there.
- Only a stored refund counts. Check that the receipt route sends no second card refund when the provider lists the whole payment returned. Keep does not ask the provider. Name the gap for Keep and cash before the daily check in the pull request.

## One action

1. Fail first with `readerBooking` and `storeFoundRefunds` in `till-booking-api.test.ts`. Cross €40 and €10 back on €40 with receipts (R5), full invoices (R1), Give back and Keep. Check links, delivery, outcomes, no duplicate on retry and no second payout. Check Dashboard amounts and requests in both suites below.
2. Confirm the remaining €30 and document before writing. Reject stale details. Keep till Cancel’s refusal until filing. Test Dashboard Cancel and No-show with no payment left, including refusal without correction rights. Keep economic, clock and permission checks before filing, even at zero. Exclude advances on bills and check for open corrections on both advance and target.
3. Before any early return, pass the stored amount as gross and its cents last to unchanged `checkCorrectionOpenable`. Use `insertCorrection`, `linkRefundToCorrection` and `fileCorrectionIn` with Dashboard authority. Pass the database through the service callers below. Send nothing. Reread in the same transaction. Use `creditToZero` and the existing choice for €30 or do nothing at zero. Test an already credited invoice stays at zero. Never invent or split a refund to fit. A mark alone awaits C’s A2617.

## Decisions for A2178 2a

The watcher transferred this work to J on 30 December at 02:53 (J’s questions.md). Use 1b at `9351445cd6`. The first product commit of 2a covers stored returns. Keep `advancesLeftWaiting` unchanged. Check against #7871, which handles Take off.

- When €40 of €40 has gone back, Dashboard Cancel and No-show file the correction and close the booking. Till Cancel refuses until filing without saying there is money left to return.
- On a completed booking show **Refunded €40.00** without a new button. Confirm with L that A2396 part 2 covers the booking’s own receipt. Leave any return that exceeds the invoice balance to the existing alert.
- **Current design** · Use the booking drawings and approval dates in the A2178 refund plan. P checks the mixed result before push.
- **Pieces used** · Keep Dashboard’s booking confirmation and `booking-payment-line.ts`. Check that €10 returned and €30 kept or refunded appear on separate lines using the existing words.

Run unchanged golden and inmutabilidad checks. L reads the money before push. The owner sees all four PRs together. The A2178 2a estimates include the additions below.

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
