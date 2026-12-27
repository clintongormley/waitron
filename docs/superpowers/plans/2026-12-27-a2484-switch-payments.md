# A2484 · Finish a phone or card payment after an emergency switch

## Reuse search

I traced lane L’s #7410 findings 2–3 through `bill_payment_id` and `bill_settle_failed`. The old sale keeps the bill and payment links (`handover-return.ts:492–498,586–595`). `copied-bill-return.ts` waits for payment. When SumUp confirms the charge, `bill-payments-loop.ts` tries to record it again. `sales.ts:438–440` allows it only once. Keep #7410’s recovery when no sale has returned (`aea6937251`).

**#7382 cannot name both first receipts.** `issuedByBothBoxes` (`taken-over-correction.ts:89–93`) needs a common earlier document. If payment clears first, both boxes can file the meal independently as A/1 and NS/1. That double filing and possible second kitchen ticket stay out of scope.

The existing `bill.day_close_stuck` Problem links to the order and clears from the live list (`overpaid-bill-alert.ts:46–63`). Extend that list. Keep the Dashboard bell, Alerts rows and words (`DESIGN.md:1449–50`). No new message, screen, table or payment job.

## One fiscal pull request

Write each case first, see it fail, then rerun the changed suites.

1. **Records first** in `switch-payments.test.ts`. With `testing/taken-over-box.ts`, copy a pending phone or reader charge, sell on the old box, return records, then confirm twice. In `completeBillPayment`, after saving receipt of the money and before the customer branch (line 805), use the copied bill closure path. Extend `soldBills` to require the returned bill link, exact card payment ID, amount and tip for this path. Link that payment with `linkCardBillPayments` and exclude only its accounted money from the pending and held checks. Keep the unchanged bill, reopening, draft, refund and unrelated money checks. Record one `sold_on_old_box` answer and end the copy as paid in that transaction. Assert one sale, one payment, no new drawer entry, advance, refund, issue or retry alert. A different ID for the same amount must fail to match. If the ID is already filed but totals or dishes disagree, leave the bill for reconciliation without promising a retry. Confirm the existing payment difference alert covers that refusal with lane L before building. Genuine recording failures keep their retry.
2. **Pay first** in `guest-send.test.ts`. Prove the copied order joins its party and returned sale. End the local copy as abandoned like other old sales, with the guest payment complete and Paid visible. Check €22 plus €1 tip, no repeat Pay, ticket, email or false kitchen failure. Preserve expiry and restore withdrawal. If the party link or delivery evidence is missing, bring the case to lane L before changing those checks.
3. **SumUp offline** in `close-of-day.stuck-bill.test.ts`. Feed switched open or placed bills with an unresolved provider payment to the stuck list only, independent of fingerprint. Keep them out of automatic closing and report blocking. Reuse the hour of repeated observations after day end from `waitForMoney`, separating its timing from its unfinished list. Assert silence before then and for restore alone, one Problem after repeated checks and a day offline, none on the next check after success or confirmed failure even if still open. Update the exception in DESIGN.

Lane I overlap includes settlement and guest-send. Keep matching in copied-bill-return and extract a helper if needed for the settlement file limit. Lane L reads before owner landing. Rooms stay off. Estimate 120 product and 260 test lines.

```
Land-check:
product: 100-145
tests: 220-310
files:
- docs/superpowers/plans/2026-12-27-a2484-switch-payments.md
- DESIGN.md
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/bill-payments-loop.ts
- apps/server/src/copied-bill-return.ts
- apps/server/src/copied-bill-answer.ts
- apps/server/src/switch-payments.test.ts
- apps/server/src/guest-send.test.ts
- apps/server/src/close-of-day.ts
- apps/server/src/close-of-day.stuck-bill.test.ts
```
