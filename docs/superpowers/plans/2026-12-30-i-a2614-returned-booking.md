# A2614-OWN · Mia’s refunded booking payment after a switch

## Reuse search

- Searched main (`08b8cf7d52`) for `advancesLeftWaiting` and `advanceOwnGroups`. Keep #7887’s `booking-advance-left.ts` and `packages/db/src/correctives-of.ts` unchanged. Export its existing `standingDeduction` through `packages/db/src/index.ts` for the bill’s own receipt. Pay and the request to apply a payment share the checks for money left after corrections and use on another bill.
- Read #7880’s `bill-advances.ts` and `correctives-of.ts` with `git show 656fce16a3:<path>`. Use its distinction between money refunded and money still held. For this full refund, `packages/fiscal-verifactu/src/handover-return.ts:230–233,518` marks the completed refund in `returned_rows`.
- Extend `apps/server/src/booking-payment-used-elsewhere.test.ts` for its two boxes, Pay requests and tax agency stand-in. Reuse `bookingPaymentCredit` as in `return-booking-payment-below-zero.test.ts`.

## Goal

Mia paid €10.00 when booking. The old box gave it all back. Once its records arrive, Pay asks for €15.00, the bill closes on payment and Waitron files the €15.00 meal once.

## Scope and omissions

The news arrives on an open bill before its first receipt. Keep the result through printing and payment. An earlier receipt already deducting the payment and a booking payment kept as a charge are outside this fix. Leave out partial refunds, tips, alerts, reopening, the Bills list, Close without paying, Finish table refusals and Paid on phone and till. No design change. Leave fiscal writers and Lane C’s branch untouched.

## Tests first and change

- [ ] Use `tables()`, `takeOverOnCopy` and `answerNotPaid`. Confirm Pay offers €10.00. Refund it on the old box with `given_back`. Deliver the records with `returnedTo(now, old)` and check every batch arrived.
- [ ] **Before linking** — Pay drops the offer. A stale selection gets 409 `advance.not_waiting` and adds no payment. Keep this check even if it already passes.
- [ ] **After linking** — Apply €10.00 before the records arrive. Check €5.00 due. After they arrive the bill stays open and the linked payment has €0.00 left. Repeat with staff printing after the news and check Pay still asks €15.00 after printing.
- [ ] **Both** — Read €15.00 due from Pay. Take €15.00 cash once. Require `billOf` to show `settled` and Pay to show €0.00 due. Check the single validated meal record with `filedAs` on `restId` and the total accepted by `filed(now)`. Both must be €15.00 (€10.00 − €10.00 + €15.00).
- [ ] Run `pnpm --filter @waitron/server exec vitest run --maxWorkers=2 src/booking-payment-used-elsewhere.test.ts`. Reproduce the late failure before editing product code. Look for €10.00 still counted or a bill that fails to close.
- [ ] In `apps/server/src/bill-advances.ts`, extend the completed refund check in `readBillAdvances`. Use the grouped reads. When the booking receipt stands at zero and completed returned refunds cover at least the payment’s `applied` amount, keep `left` at zero unless this bill’s own receipt still deducts that advance (`standingDeduction`). Preserve the link, the zero invoice deduction and the fallback at lines 401–404 for other cases.
- [ ] Rerun the suite. Require unchanged `returned-payment-given-back.test.ts`, `returned-correction-lines.test.ts` (A2638), `return-booking-payment-below-zero.test.ts`, `booking-advance-take-off.test.ts` and both fiscal checks to pass. Run the golden fingerprint (`packages/fiscal-verifactu/src/write-path.e2e.test.ts`) and `inmutabilidad.test.ts` unedited, one run at a time.

Expect 20–40 product lines and 50–110 test lines. Stop before exceeding 120 and 220 respectively. Lane L reads before push. The owner lands.

**30 December, 16:51, watcher amendment.** Include a full refund split across the boxes.
Each gives back €5 of €10. Take the old box’s share out of the payment once. Check that
Pay asks €5 for the remaining dish, the bill closes and €5 is filed.

Land-check:
product: 1-120
tests: 20-220
files:
- packages/db/src/index.ts
- apps/server/src/bill-advances.ts
- apps/server/src/booking-payment-used-elsewhere.test.ts
- docs/superpowers/plans/2026-12-30-i-a2614-returned-booking.md
- docs/backlog.md
