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

**Settle the scope with the watcher before building.** A payment recorded in Bookings has tender method `other` (`booking-advance.ts:175`). Its refund goes to cash or Outside Waitron (`tender-refund-reservation.ts:314–324`). The candidate to reproduce is a reader deposit with its own receipt, as in `testing/advance-bills.ts:189`. Prove that distinction first.

The bill list joins on `refunds.billPaymentId`, while a deposit refund belongs to its receipt’s tender. The tender list admits only pending refunds (`payments-refunds-routes.ts:99,200–208`). Two checks also restrict recording. `readBillRefund` rejects that parent, `readStuckTenderRefund` excludes counted rows, and `refunds_review_ck` requires a bill payment.

**A completed decision needs a money review.** Counting can discard the original correction. SumUp’s late answer creates a linked refund and files a new correction. `correction-reopen.ts:150–169` requires provider confirmation and a reference. A manager’s note supplies neither. Merely widening the list and database check risks recording money without correcting the receipt.

## Implementation and tests

- [ ] **Red first.** In `counted-refunds.test.ts`, adapt `lateAdvance` to press the real till `/count` after 60 seconds. Its existing `count()` records a manager decision instead. Assert a €5 refund of a €10 reader deposit appears once in the manager list with the original person and time. Expect the missing row on A2617. Check the Bookings case separately.
- [ ] Extend the bill list through `bill_advances`, retaining the existing row shape. Admit only eligible counted deposits. Recheck the same eligibility inside `/bill-refunds/:id/attest`, including no linked completion, no active lookup and less than seven days since sending. Preserve pending tender handling.
- [ ] Record **Refund not made** once and continue recovery. For **Refunded**, reuse the linked completion and correction path, accepting a verified manager decision as a distinct source of evidence only after lane A or L and the watcher clear that fiscal change. Preserve the count, reviewer, note and time. Never invent a provider reference. A later matching answer supplies the reference once.
- [ ] Test both decisions, expiry, repeated submission, provider-first and manager-first completion, cash already returned, delayed filing and emergency return. Assert one payment refund, the correct balance and correction, and no second send. Check reviewer history. Rebuild the core baseline and run the unchanged schema and fiscal guards.
- [ ] Run focused server suites `counted-refunds`, `bill-refunds.card`, `booking-advance-refund`, core `record-correction.approval` and Dashboard `payments-screen.bill-recovery`. Check both themes at phone and desktop widths. Update the guide in its five languages only for the scope proved.

One PR after A2617. H1a permits only one outstanding migration. Obtain the watcher’s decision before overlapping baseline work. Lane A or L reads the money and lane P reads the visible result locally before push. File the landing request under rule 7. The watcher handles landing.

```text
Land-check:
product: 120-260
tests: 180-360
files:
- apps/server/src/payments-refunds-routes.ts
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
- packages/fiscal-verifactu/src/handover-return.ts
- scripts/migration-baseline-epoch.json
- docs/superpowers/plans/2026-12-31-a2710-deposit-check.md
```
