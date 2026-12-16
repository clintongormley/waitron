# Overpaid bills PR 3 · Correct only the advance used

Cleared by the watcher on 16 Dec 2026. Build on main after #5648, #6076, #6167 and #6208. Three hours to open each PR. Sizes in product / test lines.

**Current design** · [Overpaid §§7, 12 (2 Dec)](../specs/2026-12-02-overpaid-bills-simpler-design.md) keeps early receipts and frames `1-bill`, `5a-finish`, `5b-handed-over`. [Refund §§2.3–2.6, 4, 8.3 (8 Dec)](../specs/2026-12-08-one-refund-window-design.md) replaces `2-refund` with `4-refund`. In 3a the bill is already reopened and closes automatically when balanced (O19). [A1950 PR 5](2026-12-08-one-refund-window.md) covers closed bills.

## Reuse search and pieces used · git grep on origin/main at b73b273486

| Search in apps, packages or A1950 | Decision |
| --- | --- |
| `refundPayment`, `refundParentOf`, `findSubmission` | Extend refunds to advances. Reuse payment lookup and retry checks to avoid paying twice. |
| `refundNeedsOf`, `withRefundPinCheck`, `refundSuggested` | Reuse §2.6 permissions, PIN and the cap at the remaining excess or payment, whichever is less. |
| `authorizeReopenedCredit`, `authorizeReopening`, `fileCorrectionAutomatically` | Add a third reopened-bill authority for refunds. Extend late filing to accept it because it rechecks `sale.rectify`. Leave `correction-approval.ts` unchanged. |
| `settleReopenedBill`, `creditStandingAdvances` | Reuse automatic close. Skip the latter as it clears all standing advances. |
| `defaultCorrectiveWay`, `deliverPartialCorrective` | Reuse to choose full invoice delivery and send corrections. |
| `finishOverpaidSheet`, `refundPayout`, `TillSupervisorOverrideDialog`, `advanceTicket` | Use `widgets/{finish-overpaid-sheet,refund-payout,supervisor-override-dialog,bill-payments-list}.ts` for Finish, method, PIN and receipt details. Coordinate frame 4 with 4b-i. |
| `payment-icon` | Extend `packages/ui/src/components/wt-answer-row.ts` with A1950’s new `advance` receipt icon (line 476). Neither cash nor card identifies an advance. |

## 3a-i · Core and server · 450 / 550 · Can land before A1950 3-i-a
- [ ] For reopened bills only, allow edits below advances in `bill-advances.ts` and lift `refuseAdvanceRefund` (`advance.taken_off_final_invoice`) for non-booking payments in `bill-refunds.ts:328–330` (A1950 Task 5.1). Match the correction ID on retry in `readRefundSubject`.
- [ ] In `record-correction.ts:150–158` and `correction-reopen.ts` a completed refund authorises one correction for that exact advance payment and amount. In `record-correction.approval.test.ts` allow a waiter without `sale.rectify`. Reject wrong payment, wrong amount and reuse.
- [ ] Accept that authority at `invoice-correction-alerts.ts:185` too. Keep failed filings open in `{invoice-correction-legs,tender-refund-sends}.ts`. In `invoice-correction-alerts.test.ts` let the waiter’s card refund finish later, fail filing, then recover and deliver once without repaying.
- [ ] **Both receipts once (§8.3)** In `advance-corrections.test.ts` cancel €9 from €25 paid €20 in advance and €5 later. Refund €5 then €4. Correct the bill’s receipt and the advance’s once each, even if another till returns €4 after interruption. Print or email both via `{partial-corrective,bill-reopen-close}.ts`.
- [ ] **Advance issued as a full invoice** Test that its corrected full invoice follows its last delivery method (owner, 8 Dec 14:36) or prints if never sent (11 Dec).
- [ ] **§2.5 amendment, 16 Dec** Correct the advance first, preserving its operation date. Reprints count only earlier corrections (`advance-own-groups.ts:22–25`). In the same transaction, under existing reopening authority, `bill-reopen-change.ts` reverses the €20 deduction, deducts €16 and cancels the dish in one correction by differences. The bill falls €5 to zero.
- [ ] In `partial-correction-breakdown.test.ts` test €16 meals at 21% and 10% against the corrected 10% advance (€14.54 + €1.46). Update core `{partial-correction-breakdown,correction-history,correction-target,deductions-taken,restatement-lines}.ts`. Update the four readers and test zero owing, reprint as an advance, next preview and second close in `{closed-bill-money.advance,reopened-bill-money,restated-invoice,bill-reopen-change}.test.ts`.

## 3a-ii · Till · 200 / 250 · After 3a-i and A1950 3-i-a
- [ ] Extend `{till-bill-refund,bill-refund-dialog}.ts` with **Paid in advance**, muted amount, receipt number and date with year. L reuses it for View payments and individual refunds in PR 5. Use **Refund / Devolver** and **Refund method**.
- [ ] In `till-app-bill-payments.test.ts` check permissions and any PIN for both payouts up front. One press sends €5 then €4 (owner, 8 Dec 14:35). Give each its own ID and cap. Wait for completion between refunds. Choose cash, newest card, then advances.

## 3b · Before issue · 220 / 350 · Before A1950 PR 5
- [ ] In `{advance-final,advance-corrections,close-of-day,till-app-parties-closing}.test.ts` edit €21 to €11 against €15 advanced. File nothing on edit. More dishes absorb €4 or Refund at Finish returns it, leaving €11 deducted. Hold issue while pending in `bill-payment-settlement.ts`. Retire `refuseBelowAdvances`, `allowBelowAdvances`, `bill_refund.excess_on_advance` and the refusal checks in all 26 test files matching `bill.below_advances`. Test once that booking payments remain excluded from refunds here.

## 3c · Card tips · 260 / 350 excluding generated baseline
- [ ] Skip advances until the accountant confirms correction without payout. In `{bill-overpaid,tender-refund-balance,bill-money-notice}.ts` use ordinary cards then advance cards, newest first within each. Correct and tip together. In `packages/db/triggers/core.sql` admit only the corrected advance’s tender. Test €15 reduced to €11, €4 tip, €0 receipt, no payout, cash refusal and pending/completed refund limits in `{bill-overpaid,tender-refund-balance}.test.ts` and `packages/db/src/schema/bill-payments.test.ts`. Coordinate rebuild with F 4a and L 4a-ii. Disclose reset.

Each refund PR keeps bills below advances open overnight (`close-of-day.ts`, before pricing). Run named tests red then green, A1950 §2 guards and unchanged golden huella and inmutabilidad. Screens need English and Spanish guides and lane P pictures. Each PR needs two Claude run-it reviewers, a fresh read of fixes and lane L’s read before the owner lands it.
