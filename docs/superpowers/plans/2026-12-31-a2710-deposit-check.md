# A2710 — A counted deposit refund in Check card payments

Lane F · `feat/f-a2710-deposit-check` · local only on A2617 `3a0489ae3e`

## Reuse search

Searched `apps`, `packages` and `docs` for `Check card payments`, `attest`, `countedSql`, `lateRefundOf`, `booking_advance` and `A2617`.

- **Reuse** the existing bill refund list, manager PIN and note, outcome dialog, permission checks and weekly deadline.
- **Extend** `counted-refunds.ts`, `tender-refund-sends.ts` and `late-deposit-refund.ts` to handle the manager’s decision on a deposit.
- **Keep** the existing SumUp lookup, receipt correction, balance and duplicate-refund alerts. No second list, route or provider request.

## Current design

- A2617 revision 2, `~/waitron-campaign-p/designs/a2617-2/`, pictures 10 and 15 and `builder-notes.md:195–201`. Owner approved 30 December 2026 at 00:24. This supersedes the first drawing.
- `2026-09-26-bill-payments-design.md` §6b, owner decision 26 September, amended 30 December. `docs/design/dashboard-money.md` has no separate drawing for this list. Keep the existing Dashboard appearance under DESIGN.md’s fallback rule of 7 December.

## Pieces used

- `apps/dashboard/src/screens/payments-screen.ts` already draws the bill link, details, count, outcome dialog, fields, buttons and refusal. Keep `check-list-read.ts` and `widgets/dashboard-read-notice.ts` for loading and failures.
- `packages/ui/src/bill-money/refund-outcome.ts` supplies `refundCount`. Keep `packages/shared/src/money-format.ts`, `widgets/alert-format.ts` and the existing translations.

## What the code permits

Only reader deposits applied to a bill (watcher, 31 December 10:19). Bookings records method `other` (`booking-advance.ts:175`), returned in cash or Outside Waitron (`tender-refund-reservation.ts:314–324`). Use the reader fixture in `testing/advance-bills.ts:189`.

The bill list joins on `refunds.billPaymentId`, while a deposit refund belongs to its receipt’s tender. The tender list admits only pending refunds (`payments-refunds-routes.ts:99,200–208`). Two checks also restrict recording. `readBillRefund` rejects that parent, `readStuckTenderRefund` excludes counted rows, and `refunds_review_ck` requires a bill payment.

**A completed decision needs a money review.** Counting can discard the original correction. SumUp’s late answer creates a linked refund and files a new correction. `correction-reopen.ts:150–169` requires provider confirmation and a reference. A manager’s note supplies neither. Merely widening the list and database check risks recording money without correcting the receipt.

## Implementation and tests

- [ ] **Red first.** In `counted-refunds.test.ts`, adapt `lateAdvance` to press the real till `/count` after 60 seconds. Its existing `count()` records a manager decision instead. Assert a €5 refund of a €10 reader deposit appears once in the manager list with the original person and time. Expect the missing row on A2617. Keep ordinary receipted payments outside this deposit change unless the watcher changes the scope.
- [ ] Extend the bill list through `bill_advances`, retaining the existing row shape. Admit only eligible counted deposits. Recheck the same eligibility inside `/bill-refunds/:id/attest`, including no linked completion, no active lookup and less than seven days since sending. Preserve pending tender handling.
- [ ] **Refund not made** keeps recovery running. For **Refunded**, save the review and linked completion together. Put the manager and note on the linked row, leaving provider status empty. Core accepts either provider completion with its number or that named confirmation against a failed counted original for the same sale and payment. Keep every other check. Test refusals and compare amount, VAT, day and reference with SumUp. If already invoiced, exhausted or still correcting and no linked row is created, let the original complete with its review.
- [ ] Give the confirmed return priority over equal waiting refunds. Check for a linked row first and attach the number to the original once. Hold the correction and alert if another equal card or Outside Waitron refund on that payment since sending may own the only return. Test both orders, cash already returned, expiry, retry and restart before filing. A later provider failure records the number and failure, alerts once and stops any unopened correction. Keep filed records intact.
- [ ] Restore the reviewer on emergency return, insert a missing original as failed without review then apply the review and any completion by update. Compare linked completions ignoring provider status, confirming person and note. Test each decision on copies before sending, while waiting and after counting, including both boxes confirming. Count money once. Rebuild core and run unchanged schema and fiscal guards.
- [ ] Run focused server suites `counted-refunds`, `bill-refunds.card`, `booking-advance-refund`, core `record-correction.approval` and Dashboard `payments-screen.bill-recovery`. Check both themes at phone and desktop widths. Update the guide in its five languages only for the scope proved.

One PR after A2617 lands (watcher, 31 December 10:15). Recheck the tip split and file limits then. Keep new logic outside the full sends file. Lane A reads the money and lane P reads the visible result before push. The owner lands this fiscal change through the watcher.

```text
Land-check:
product: 120-260
tests: 180-360
files:
- apps/server/src/payments-refunds-routes.ts
- apps/server/src/deposit-refund-review.ts
- apps/server/src/counted-refunds.ts
- apps/server/src/counted-refunds.test.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/tender-refund-recovery.ts
- apps/server/src/late-deposit-refund.ts
- apps/server/src/guide/*/table-service.md
- packages/core/src/correction-reopen.ts
- packages/core/src/record-correction.approval.test.ts
- packages/db/src/schema/refunds.ts
- packages/db/triggers/core.sql
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- apps/server/src/return-waiting-refund.test.ts
- apps/server/src/closed-bill-money.ts
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/handover-return-found.ts
- scripts/migration-baseline-epoch.json
- docs/superpowers/plans/2026-12-31-a2710-deposit-check.md
```

## Watcher decisions on 31 December 2026

These decisions in Lane F’s questions.md supersede the corresponding steps above.

- At 14:10 the watcher included ordinary card payments with a receipt. At 14:41 the watcher asked for a read-only row while the original correction is open.
- At 15:37 the watcher kept the manager’s confirmation when SumUp later reports failure. Keep the conflict alert and let staff finish the bill. At 16:02 the watcher kept filing on the next recovery pass.
- At 16:39 the watcher required the same hold whichever of two overlapping equal refunds gets the only SumUp reference. The other correction waits with the existing alert.
- At 16:46 the watcher gave the already filed manager confirmation first choice of a matching reference. After printing, keep the closed bill’s figures, record the reference and keep the alert.
