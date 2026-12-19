# Overpaid bills PR 3 · Correct only the advance used

## Reuse search and pieces used · git grep in apps, packages and [A1950](2026-12-08-one-refund-window.md)

| Existing pieces | Use |
| --- | --- |
| `refundPayment`, `refundParentOf`, `findSubmission` | Look up advances and check retries. |
| `openInvoiceCorrection` (`invoice-corrections.ts:341`) | Open the advance correction and recover it on resend. |
| `refundNeedsOf`, `withRefundPinCheck`, `refundSuggested` | §2.6 permissions, PIN and cap (lesser of payment and remaining excess). |
| `authorizeReopenedCredit`, `authorizeReopening`, `fileCorrectionAutomatically` | Add refund authority through late filing. Leave `correction-approval.ts` unchanged. |
| `settleReopenedBill`, `defaultCorrectiveWay`, `deliverPartialCorrective` | Close automatically and deliver corrections. Skip `creditStandingAdvances`, which clears every advance. |
| `finishOverpaidSheet`, `TillSupervisorOverrideDialog`, `advanceTicket` | Finish, PIN and receipt details. Add A1950’s `advance` receipt icon to `wt-answer-row.ts` (`payment-icon`). |
| `refundResult` (`give-back-result.ts:165`) | Show both outcomes. |

Watcher clearance, 16 Dec · 3 hours to open each PR · product / test lines. [Overpaid §§7, 12 (2 Dec)](../specs/2026-12-02-overpaid-bills-simpler-design.md) keeps early receipts and frames 1, 5a and 5b. [Refund §§2.3–2.6, 4, 8.3 (8 Dec, amended 14 Dec)](../specs/2026-12-08-one-refund-window-design.md) replaces frame 2 with 4. 3a covers reopened bills (automatic close, O19), A1950 PR 5 closed bills.

## 3a-i · Core · 180 / 200 · Start now without #6208
- [x] In `record-correction.ts` and `correction-reopen.ts`, a completed refund authorises one correction for that exact advance payment and amount. In `record-correction.approval.test.ts` allow a waiter without `sale.rectify`. Reject a different payment, a different amount or a filed request.
- [x] Update `partial-correction-breakdown.ts` and `correction-target.ts`. Reuse the history, deduction and restatement readers through the added rows. In `record-correction.reopening.test.ts` test €16 meals at 21% and 10% against the corrected 10% advance (€14.54 + €1.46).

## 3a-i · Server · 270 / 350 · From main after #6208 (landed) · May precede A1950 3-i-a
- [ ] Keep single use in the existing filing transaction (watcher, 16 Dec 18:16). Submit the same open approval twice in sequence and twice at once. Each case must leave one sale and a filed request.
- [ ] On reopened bills allow edits below advances (`bill-advances.ts`). Lift `refuseAdvanceRefund` (`advance.taken_off_final_invoice`) for non-booking advances in `bill-refunds.ts:328–330` (A1950 Task 5.1). Match the correction ID on resend in `readRefundSubject`.
- [ ] **§8.3** In `advance-corrections.test.ts` cancel €9 from €25 paid €20 in advance and €5 cash later. Refund €5 then €4. Correct and deliver both receipts once (print or email), even across tills after interruption, via `{partial-corrective,bill-reopen-close}.ts`. Test full-invoice advances follow the last delivery method or print if never sent.
- [ ] **Proposed change to §2.5** (watcher, 16 Dec, from review finding 6; owner asked 2026-12-16 18:53). Wait for the owner’s answer before building the server filing order. Core already requires the corrected advance before the bill deduction. A bill-first decision requires changing that check and its test before landing. The watcher proposes correcting the advance first, preserving its operation date. In the same transaction, under reopening authority, `bill-reopen-change.ts` reverses the €20 deduction, deducts €16 and cancels the dish in one correction by differences. The bill falls €5 to zero. Reprints count only earlier corrections (`advance-own-groups.ts:22–25`).
- [ ] **Late filing (§2.3)** Accept refund authority at `invoice-correction-alerts.ts:185`. Keep failed filings open in `{invoice-correction-legs,tender-refund-sends}.ts`. In `invoice-correction-alerts.test.ts` finish the waiter’s card refund late, then fail filing. Assert the bill stays reopened until both corrections file. Assert recovery files both corrections in one transaction in the order the owner chooses. Deliver once without repaying.
- [ ] Update four readers. Test zero owing, reprint as an advance, next preview and second close in `{closed-bill-money.advance,reopened-bill-money,restated-invoice,bill-reopen-change}.test.ts`.

## 3a-ii · Till · 200 / 250 · After 3a-i and A1950 3-i-a
- [ ] **Before building**, ask lane P to draw the two-payment refund for the owner (O12). In `{till-bill-refund,bill-refund-dialog}.ts` add frame 4’s **Paid in advance** row to today’s window (receipt icon, muted amount, receipt number and date with year). L reuses it in PR 5. Keep **Reason: Overpaid** fixed. Omit **What to refund**.
- [ ] Choose cash, newest card, then advances. **Refund method** shows **In cash** alone for €5 cash or a cash advance. For €4 from a card advance offer **To the card** or **In cash** on frame 4’s full-width `wt-segmented-control`, without a hint. Leave `refundPayout`’s radios untouched (A1950 4b-i deletes them).
- [ ] In `till-app-bill-payments.test.ts` one **Refund €9** press (**Devolver**) checks both permissions and any PIN up front, pays €5 cash, waits for completion, then returns €4 from the advance by the chosen method. Separate IDs and caps. `refundResult` shows success only when both complete.

## 3b · Before issue · 220 / 350 · Before A1950 PR 5
- [ ] Lift `bill.refund_of_advance` at `bill-refunds.ts:328–330` for Refund at Finish on open bills too. Test booking payments stay excluded. In `{advance-final,advance-corrections,close-of-day,till-app-parties-closing}.test.ts` edit €21 to €11 against €15 advanced. File nothing on edit. More dishes absorb €4 or Finish refunds it, leaving €11 deducted. Hold issue while pending in `bill-payment-settlement.ts`.
- [ ] Retire `refuseBelowAdvances`, `allowBelowAdvances`, `bill_refund.excess_on_advance` and the refusal checks in all 26 test files matching `bill.below_advances`. Leaving bills below advances open overnight (`close-of-day.ts`, before pricing) is a stopgap until 3c lands.

## 3c · Card tips and day close · 260 / 350 excluding generated baseline · Build last
- [ ] **Tips** Build §7’s best guess while the accountant confirms it (owner, 8 Dec). In `{bill-overpaid,tender-refund-balance,bill-money-notice}.ts` use ordinary cards then advance cards, newest first within each. Correct and tip together. In `packages/db/triggers/core.sql` admit only the corrected advance’s tender. Test €15 reduced to €11, €4 tip, €0 receipt, no payout, cash refusal and pending/completed refund limits in `{bill-overpaid,tender-refund-balance}.test.ts` and `packages/db/src/schema/bill-payments.test.ts`. Coordinate rebuild with F 4a and L 4a-ii. Disclose reset.
- [ ] **Day close (O2, §7)** Close bills below advances in `close-of-day.ts`. Use ordinary payments then advances, newest first within each. In `close-of-day.test.ts` assert closing corrects the €15 advance to €11 as €4 moves to the Overpaid bills list.

Run named tests red then green, A1950 §2 guards and unchanged golden huella and inmutabilidad. Screens need English and Spanish guides and lane P pictures. Each PR needs two Claude run-it reviewers, a fresh read of fixes and lane L’s read before the owner lands it.
