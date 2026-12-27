# A2484 · Finish a phone or card payment after an emergency switch

## Reuse search

I traced lane L’s #7410 findings 2–3 through `bill_payment_id` and `bill_settle_failed`. The old sale keeps the bill and payment links (`handover-return.ts:492–498,586–595`). `copied-bill-return.ts` waits for payment. When SumUp confirms the charge, `bill-payments-loop.ts` tries to record it again. `sales.ts:438–440` allows it only once. Keep #7410’s recovery when no sale has returned (`aea6937251`).

**#7382 cannot name both first receipts.** `issuedByBothBoxes` (`taken-over-correction.ts:89–93`) needs a common earlier document. If payment clears first, both boxes can file the meal independently as A/1 and NS/1. That double filing and possible second kitchen ticket stay out of scope.

## What staff will see

- **Current design** — Dashboard bell and Alerts, `DESIGN.md:1449–50`, List rows, owner 13 December 2026. No new screen or table.
- **Pieces used** — `alert-row.ts`, `alerts-screen.ts`’s wide table and `alert-format.ts`’s order link. Lane P checks both themes and widths.

## Build and prove in one fiscal pull request

See each test fail first. Rerun each changed suite after the fix.

1. **“Records first”** in `switch-payments.test.ts`. Use `testing/taken-over-box.ts` to copy a pending phone or reader payment, finish on the old box, return records, then check twice. Expect a closed bill, one sale, one received payment, one `sold_on_old_box` answer, no refund or `payment.bill_settle_failed`. In `completeBillPayment`, after confirmed capture and before issuing anything, match the paid sale through `soldBills` by bill, exact card payment ID, amount and tip. Reject an equal amount under another ID. Keep checks for changed dishes, drafts, reopening, refunds and unrelated money. In the same transaction call `linkCardBillPayments`, `recordSoldOnOldBox` and `endCopiedBillAsPaid`.
2. **“Pay first returns Paid”** in `guest-send.test.ts`. Use `completePaidGuestOrder` without claiming delivery. Check €22 plus €1 tip, no repeat Pay, ticket or email. Preserve restore and confirmed expiry.
3. **“One warning until SumUp answers”** in Payments’ `alerts.test.ts`. Day close skips copies (`close-of-day.ts:413`). Use `PAYMENTS_ALERTS.sources` for one warning per order after an hour from payment start, as in `tender-refund-recovery.ts`. Require an open or placed bill with `beforeRestore` and `copiedFingerprint`, a pending payment and an unresolved reader attempt or checkout. Keep checking. Test silence before the hour and on restore alone, one row after a day offline, none after confirmed payment or failure.
4. **“Payment still unconfirmed”** in Dashboard’s `i18n/alerts.test.ts` checks all staff translations of “The payment for order 42 is still unconfirmed after the switch.” Extend `dashboard-app.test.ts`’s filtered-out order case for both links.

**Lane I overlap** — `guest-send.test.ts` and `bill-payment-settlement.ts` (already 1,000 lines, trim comments and keep matching in `copied-bill-return.ts`). Recheck staff takeover. Lane L reads before the owner lands. Room enablement waits. Estimate 120 product and 260 test lines added.

```
Land-check:
product: 100-145
tests: 220-310
files:
- docs/superpowers/plans/2026-12-27-a2484-switch-payments.md
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/copied-bill-return.ts
- apps/server/src/switch-payments.test.ts
- apps/server/src/guest-send.test.ts
- packages/payments/src/alerts.ts
- packages/payments/src/alerts.test.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/dashboard/src/widgets/alert-format.ts
- apps/dashboard/src/dashboard-app.test.ts
```
