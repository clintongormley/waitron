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

## 3a-i Server (2026-12-23)

**Owner, 17 Dec 09:45, “Advance first (Recommended)”** (`desk/done/20261216-1855-f-advance-order.md`, Lane F `questions.md` 23 Dec 01:26). Correct the advance receipt first, then the bill, in one transaction. This replaces the order in [Refund §2.5](../specs/2026-12-08-one-refund-window-design.md#25-advances-o10). A reprint reads only earlier corrections (`advance-own-groups.ts:22–25`).

**Reuse search** · `rg` in `apps/server/src` and `packages/core/src` found `refundPayment` and `settleReopenedBill` to extend. Keep advances outside `excessShares` (`bill-balance.ts:234–248`). Reuse its ordinary split and #6247’s `authorizeAdvanceRefund`. Skip `creditStandingAdvances` (clears all advances) and #6831’s combined Cash split (receipt’s own payments only).

**Scope** · One server PR for overpaid bills reopened in place. Leave first issue, tips, day close and Sales & takings separate. Land before 3a-ii, which waits for L’s Reopen button.

**Files and named tests** · In `apps/server/src`, run each case failing first, then passing.

- [ ] `advance-corrections.test.ts` **€5 cash, then €4 from the advance**. In `bill-advances.ts` allow cancelling €9 from €25 paid €20 ahead and €5 later. File nothing on edit. In `bill-balance.ts` and `bill-refunds.ts` count day-close money once (#6787). Keep it on its payment and prefer one ordinary payment that fits (#6820). Suggest cash, newest card, then advances. Assert the €20 advance never takes the whole €9 by default. After refunding €5 cash, another till sees €4 left. Cap each refund at the lesser of payment left and excess. Check §2.6 rights or PIN per payment.
- [ ] **Lost reply**. Bypass `refuseAdvanceRefund` at `bill-refunds.ts:332–333` and only the taken-off advance refusals in `openInvoiceCorrection` and `reserveTenderRefund` for this reopened bill’s non-booking advance refund against excess. Keep the booking refusal at 330–331. Link the eligible payment with reason Overpaid. Use separate submission IDs. In `readRefundSubject` recover the correction ID via `correctionOfLeg` even after close. Reject changed requests. Preserve cash matching after a switch (#6871) and the block on fresh refunds against a copied refund.
- [ ] **Staff choice** ([§7](../specs/2026-12-02-overpaid-bills-simpler-design.md#7-money-paid-with-its-own-receipt-advances)). Test €4 from the advance first. Keep its correction open until €5 cash closes the bill and files both in order. Choosing all €9 from the advance leaves €11 deducted and €5 cash paid. Correct each receipt once.
- [ ] `invoice-correction-alerts.test.ts` **late card, second filing refused**. Immediate filing and `fileCorrectionAutomatically` recheck the reopening and exact completed refund. Use `{ advanceCorrectionId, billPaymentId }` without `sale.rectify` for that refund alone. Mark the request filed and close under `reopeningId`. If closing fails, roll back the transaction before either correction commits. Assert a local filing refusal raises `invoice_correction.filing_refused`. Keep the completed refund, leaving the request and bill open. Sequential and concurrent retries must yield one filed request, two corrections and no repeat payout or drawer opening.
- [ ] **Delivery** in both suites. Queue print or email once each through `deliverPartialCorrective` and `closeSettledReopenedBill`. Follow the full invoice’s last method or default to print. With neither route, assert both appear as undelivered (#6862).
- [ ] `bill-reopen-change.test.ts` **€16 meal at 10% and 21%**. Preserve the advance’s operation date. Reverse its €20 deduction, deduct the corrected advance’s filed €14.54 base and €1.46 VAT, and cancel €9 in one bill correction by differences (−€5). At 10% the meal is €14.55 + €1.45, leaving +€0.01 base and −€0.01 VAT, net zero. At 21% assert €13.22 + €2.78 against the same 10% advance. AEAT acceptance of negative VAT remains unverified.
- [ ] `{closed-bill-money.advance,reopened-bill-money,restated-invoice}.test.ts` **reopen again**. Assert zero owed and zero extra. Keep the advance out of #6828’s single Discount sum. Reprint €20 on the original and €16 deducted on the corrected bill in the €5 then €4 example. Preview and close again using the replacement deduction once.

Land-check:
product: 250-400
tests: 320-500
files:
- apps/server/src/advance-corrections*.ts
- apps/server/src/advance-taken-off.ts
- apps/server/src/bill-advances.ts
- apps/server/src/bill-balance.ts
- apps/server/src/bill-refunds*.ts
- apps/server/src/bill-reopen-change*.ts
- apps/server/src/bill-reopen-close.ts
- apps/server/src/closed-bill-money*.ts
- apps/server/src/correction-payments.ts
- apps/server/src/invoice-correction*.ts
- apps/server/src/partial-corrective.ts
- apps/server/src/reopened-bill-money*.ts
- apps/server/src/reopened-bill-settle.ts
- apps/server/src/restated-invoice*.ts
- apps/server/src/tender-refund-reservation.ts
- apps/server/src/tender-refund-sends.ts
- docs/backlog.md
- docs/backlog/till.md

## 3a-i · Server · 270 / 350 · From main after #6208 (landed) · May precede A1950 3-i-a

> Historical only. The [23 December replacement](#3a-i-server-2026-12-23) supersedes this section, including the wait for the owner.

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
