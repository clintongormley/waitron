# A2484 · Finish a phone or card payment after an emergency switch

## Reuse search

I traced lane L’s #7410 findings 2–3 through `bill_payment_id` and `bill_settle_failed`. The old sale keeps the bill and payment links (`handover-return.ts:492–498,586–595`). `copied-bill-return.ts` waits for payment. When SumUp confirms the charge, `bill-payments-loop.ts` tries to record it again. `sales.ts:438–440` allows it only once. Keep #7410’s recovery when no sale has returned (`aea6937251`).

**#7382 cannot name both first receipts.** `issuedByBothBoxes` (`taken-over-correction.ts:89–93`) needs a common earlier document. If payment clears first, both boxes can file the meal independently as A/1 and NS/1. That double filing and possible second kitchen ticket stay out of scope.

The existing `bill.day_close_stuck` Problem links to the order and clears from the live list (`overpaid-bill-alert.ts:46–63`). Extend that list. No new screen, table or payment job.

**Current design** — DESIGN.md:1449–50 (bell row, owner 13 Dec) and A2270 drawings at 4270–79 (differences, owner 22 Dec). The kitchen wording comes from the watcher, 27 Dec 03:40.
**Pieces used** — keep the bell and Alerts row and buttons in `apps/dashboard/src/widgets/alert-row.ts`, the existing payment difference and day-end Problems and the paid dish alert in `dish-not-sent-alert.ts`. Use `alert-messages.ts` for the five languages.

## Returned receipts and Pay first (PR 1)

Lane L reviewed the plan at 03:38 on 27 Dec. The watcher cleared these changes at 03:40. Run each case first and rerun the changed suites.

1. **Records and payment in either order.** Use one match in copied-bill-return for confirmation, return and “Paid on the old box”. Count each payment whose ID, amount and tip match a paid old receipt for that bill, including one printed before the switch. Exclude all such money from held checks. Counter orders require the ID even for equal totals. Keep the bill, reopening, draft, refund and unrelated money checks. Link the payment, record one sold_on_old_box answer and close the copy. If the receipt contains the ID but closure fails, save the money without issuing or promising a retry. Record the payment difference once no card on the bill awaits a check. Keep retries for genuine failures.
   In switch-payments.test.ts use testing/taken-over-box.ts for phone and reader, repeated confirmation, prior print, Counter, wrong ID, €8 cash plus €12 card without an early alert, €30 in both orders and €22 against €23. Check one sale and payment per charge, no extra drawer entry, advance or refund.
2. **Pay first.** In guest-send.test.ts check €22 plus €1 tip, the party link, closed copy, Paid and no repeat payment, ticket or email. Keep expiry and restore withdrawal. For this order’s dishes only, replace the prep station failure with “Order 42 was paid on the old box. This box cannot tell whether the kitchen got: Octopus.” Check the missed dish and the wording with lane P.
3. **SumUp offline** in `close-of-day.stuck-bill.test.ts`. Feed switched open or placed bills with an unresolved provider payment to the stuck list only, independent of fingerprint. Keep them out of automatic closing and report blocking. Reuse the hour of repeated observations after day end from `waitForMoney`, separating its timing from its unfinished list. Assert silence before then and for restore alone, one Problem after repeated checks and a day offline, none on the next check after success or confirmed failure even if still open. Flag the exception for lane P in the PR.

Lane I overlap includes settlement and guest-send. Keep matching in copied-bill-return and extract a helper if needed for the settlement file limit. Lane L reads before owner landing. Rooms stay off. The watcher split step 3 into PR 2 on 27 Dec at 04:59 and allowed 210 product and 390 test lines for PR 1 including review fixes. At 06:35 the watcher raised the test limit to 460 for Lane L’s three cases. Check for an old cash sale even when the only card fails, warn about held dishes and match a settled payment even after a full refund. Keep the positive balance check for automatic closure.

```
Land-check:
product: 100-210
tests: 220-460
files:
- docs/superpowers/plans/2026-12-27-a2484-switch-payments.md
- apps/server/src/dish-not-sent-alert.ts
- apps/dashboard/src/i18n/alert*.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/bill-payments-loop.ts
- apps/server/src/copied-bill-return.ts
- apps/server/src/copied-bill-answer.ts
- apps/server/src/switch-payments.test.ts
- apps/server/src/guest-send.test.ts
- apps/server/src/errors.ts
- apps/server/src/guest-pay-first-settlement.ts
```

## SumUp offline (PR 2)

Step 3 above uses the existing day-end Problem.

```
Land-check:
product: 20-30
tests: 50-70
files:
- apps/server/src/close-of-day.ts
- apps/server/src/close-of-day.stuck-bill.test.ts
```
