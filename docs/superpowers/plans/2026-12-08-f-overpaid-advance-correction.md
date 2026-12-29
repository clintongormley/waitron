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

> **24 December 2026, [A2333](2026-12-24-c-a2333-second-advance-refund.md):** several refunds may now join an advance's one open request. Core accepts their exact sum, not one matching refund. A first refund may be any part of the excess, whatever the other payments can return, and a cancellation while the request waits is allowed. This replaces what 3a-i Core and the items and notes below say on those points.

**Reopened bills only.** Correct the advance then the bill in one transaction. Owner, 17 Dec 09:45, “Advance first (Recommended)” (`desk/done/20261216-1855-f-advance-order.md`, [Refund §2.5](../specs/2026-12-08-one-refund-window-design.md#25-advances-o10)). Leave first issue, tips, day close and Sales & takings separate.

**Watcher, F `questions.md`, 23 Dec 01:58 and 05:57.** The watcher revised the split at 07:47 on 23 Dec. Only reprinting stays separate. “Owner to land” after L answers the −€0.01 VAT question. Land both before 3a-ii, which waits for L’s Reopen button.

**Reuse and tests** · `apps/server/src` · Run each case failing first, then passing.

- [ ] `advance-corrections.test.ts` **€5 cash then €4 from the advance**. Reopen €25 paid €20 ahead and €5 cash. In `bill-advances.ts` allow only cancels and discounts below advances. Refuse dish moves below them. Cancel €9 without filing. Keep advances outside `excessShares` and combined Cash (#6831). Count day-close money once on its payment (#6787). Prefer one ordinary payment that fits (#6820). Here default to €5 cash. Another till sees €4 left. Check §2.6 rights or PIN per payment and cap at the smaller of excess and payment left.
- [ ] **€4 first**. In `reopened-bill-money.ts` count completed advance refunds awaiting filing once in `readOnSale`, shared by `reopenedMoneyAt` and `reopenedBillMoney`. After filing use only the reduced deduction. Run `sweepInvoiceCorrections` between refunds. Assert no filing or refusal alert. Another till sees €5, refunds €5 cash and closes at zero. Repeat with €15 cash (€35 less €9) and refuse €9. Choosing all €9 from the advance on €25 leaves €11 deducted and €5 cash paid.
- [ ] **One open request per advance**. (2026-12-24: further refunds join it, and €3 from the advance leaving €6 against €5 cash is accepted, [A2333](2026-12-24-c-a2333-second-advance-refund.md).) After confirmed card failure discard the unpaid request and retry in cash without `invoice_correction.already_open`.
- [ ] **Lost reply**. Only for reopened excess, bypass `refuseAdvanceRefund` in `refundPayment` (`bill-refunds.ts:332–333`) and the taken-off checks in `openInvoiceCorrection` and `reserveTenderRefund`. Keep booking refusals (330–331). Link payment and reason Overpaid. Use separate submission IDs. Recover the correction ID in `readRefundSubject` via `correctionOfLeg` after close. Reject changed retries and fresh refunds against copied refunds. Keep cash matching after a switch (#6871).
- [ ] `invoice-correction-alerts.test.ts` **Late card**. For these requests route immediate and late refunds through settlement. In `fileCorrectionAutomatically` retry the whole close or skip quietly while unsettled. Never file the advance alone. In `closeReopenedBill`, including Print, Email and split closes, file the waiting advance before `changeSinceLastClose` or whole credit. Skip `creditStandingAdvances`. Recheck reopening. Use `authorizeAdvanceRefund` with `{ advanceCorrectionId, billPaymentId }` without `sale.rectify` only for the exact completed refund. Mark filed and correct the bill under `reopeningId`.
- [ ] **Refuse the second filing locally**. Inside `settleReopenedBill`, `withRecoverableWrite` undoes only the close. Assert both refunds remain, neither correction files, request and bill stay open and `invoice_correction.filing_refused` is raised. Sequential and concurrent retries yield one filed request, two corrections and no repeat payout or drawer opening.
- [ ] **Delivery in both suites**. Check `deliverPartialCorrective` and `closeSettledReopenedBill` queue each correction once. Test the advance and the bill each as a full invoice. Follow the last delivery method or default to print. Without print or email list both as undelivered (#6862).
- [ ] `bill-reopen-change.test.ts` **Filed amounts**. Preserve the advance’s operation date. Reverse €20, deduct the filed €14.54 base and €1.46 VAT and cancel €9 in one bill correction. Use the filed split for preview and close. Core rejects the €14.55 base from `priceForIssuance`’s `deductAdvances`.

| Meal with €20 advanced at 10% | Bill correction in euros, base / VAT |
| --- | --- |
| €25 at 10%, cancel €9 (leaves €14.55 + €1.45) | −4.54 / −0.46 |
| €25 at 21%, cancel €9 (leaves €13.22 + €2.78) | 10% +3.64 / +0.36 and 21% −7.44 / −1.56 |
| €15 at 10% plus €10 at 21%, cancel €9 at 10% | 10% −4.55 / −0.45 |
| €20 at 10% paid entirely in advance, cancel €4 | +0.01 / −0.01 (L’s open AEAT question) |

- [ ] **Cancel every dish** on €25. Refund €5 cash and €20 from the advance. Correct both receipts once.

The discount and removal callers distinguish cancellations and discounts from dish moves. The advance fixture adds a €9 dish for the cancellation.

**Watcher, F questions.md, 23 Dec 07:47 and 07:57.** After €4 from an advance and €5 cash on a €35 bill reduced by €9, check zero owed and zero extra on the settled bill. Refuse a second till’s €4. Reopen again and close unchanged without another filing. Refuse filing the advance alone. Refuse a cancellation that would strand a further €5 while that advance refund is open. The database fixes the request amount and core checks one matching payout (packages/db/triggers/core.sql:532 and packages/core/src/correction-reopen.ts:83–125). Check Print while overpaid or waiting for the card.

**Watcher, F questions.md, 23 Dec 08:42.** On €35, reopen again, cancel the €6 Side and refund €6 from the same advance. Follow the replacement deduction through both corrections in the receipt reader. Check that the bill settles, both corrections file and the receipt deducts €10. Leave the reversal’s printed VAT and the removal explanation to Reprint.

Land-check:
product: 415-535
tests: 435-630
files:
- apps/server/src/restated-invoice.ts
- apps/server/src/restated-receipt-lines.ts
- apps/server/src/booking-advance-take-off.test.ts
- apps/server/src/find-bill-bills.ts
- apps/server/src/till-api-errors.ts
- apps/server/src/adjustments-apply.ts
- apps/server/src/bill-discounts-give.ts
- apps/server/src/set-menu-dish-release.ts
- apps/server/src/working-order-removal.ts
- apps/server/src/testing/advance-bills.ts
- docs/superpowers/plans/2026-12-08-f-overpaid-advance-correction.md
- docs/superpowers/specs/2026-12-08-one-refund-window-design.md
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

## 3a-i Server follow-up · Reprint

- [ ] In `restated-invoice.test.ts`, after €5 then €4, show €20 deducted originally and €16 after correction, outside Discount (#6828). Read only earlier corrections (`advance-own-groups.ts:22–25`).

## 3a-ii · Till · 200 / 250 · After 3a-i and A1950 3-i-a
- [ ] **Before building**, ask lane P to draw the two-payment refund for the owner (O12). In `{till-bill-refund,bill-refund-dialog}.ts` add frame 4’s **Paid in advance** row to today’s window (receipt icon, muted amount, receipt number and date with year). L reuses it in PR 5. Keep **Reason: Overpaid** fixed. Omit **What to refund**.
> **24 December 2026, [A2353](2026-12-24-c-a2353-finish-unserved-dish.md):** the till can now refund from an advance on a reopened bill. The order is: one ordinary payment that holds the whole excess; if none, one advance that holds it all; if neither, ordinary payments first, then advances for the rest. This replaces "cash, newest card, then advances" below. It also replaces the €5 + €4 example: an advance of €9 or more gives back the whole €9, and only a smaller one shares it with the €5 cash. **Keep as tip** is hidden there while part of the excess lies in an advance, only until 3c: the owner's 20 December rule offers it wherever **Refund** is. Still to build here: the **Paid in advance** row and its drawing.

- [ ] Choose cash, newest card, then advances. **Refund method** shows **In cash** alone for €5 cash or a cash advance. For €4 from a card advance offer **To the card** or **In cash** on frame 4’s full-width `wt-segmented-control`, without a hint. Leave `refundPayout`’s radios untouched (A1950 4b-i deletes them).
- [ ] In `till-app-bill-payments.test.ts` one **Refund €9** press (**Devolver**) checks both permissions and any PIN up front, pays €5 cash, waits for completion, then returns €4 from the advance by the chosen method. Separate IDs and caps. `refundResult` shows success only when both complete.
- [ ] Leave refunds waiting for the close out of what an advance has left (`refundableOf`, `apps/till/src/state/bill-payment.ts`). The server's `left` still counts them ([A2333](2026-12-24-c-a2333-second-advance-refund.md)).

## 3b · Before issue · 220 / 350 · Before A1950 PR 5

> 29 December 2026 · The [guest advance refund plan](2026-12-29-f-advance-refund-3b.md) replaces this step.

- [ ] Lift `bill.refund_of_advance` at `bill-refunds.ts:328–330` for Refund at Finish on open bills too. Test booking payments stay excluded. In `{advance-final,advance-corrections,close-of-day,till-app-parties-closing}.test.ts` edit €21 to €11 against €15 advanced. File nothing on edit. More dishes absorb €4 or Finish refunds it, leaving €11 deducted. Hold issue while pending in `bill-payment-settlement.ts`.
- [ ] Retire `refuseBelowAdvances`, `allowBelowAdvances`, `bill_refund.excess_on_advance` and the refusal checks in all 26 test files matching `bill.below_advances`. Leaving bills below advances open overnight (`close-of-day.ts`, before pricing) is a stopgap until 3c lands. _26 December 2026 (A2397): the day close now closes them._

## 3c · Card tips and day close · 260 / 350 excluding generated baseline · Build last
- [ ] **Tips** Build §7’s best guess while the accountant confirms it (owner, 8 Dec). In `{bill-overpaid,tender-refund-balance,bill-money-notice}.ts` use ordinary cards then advance cards, newest first within each. Correct and tip together. In `packages/db/triggers/core.sql` admit only the corrected advance’s tender. Test €15 reduced to €11, €4 tip, €0 receipt, no payout, cash refusal and pending/completed refund limits in `{bill-overpaid,tender-refund-balance}.test.ts` and `packages/db/src/schema/bill-payments.test.ts`. Coordinate rebuild with F 4a and L 4a-ii. Disclose reset.
> **25 December 2026, [A2397](2026-12-25-a2397-day-end-closes-every-bill.md):** its PR 1 replaces the Day close half below. The day close leaves the advance's own receipt as it is and takes off no more than the meal, and the Overpaid bills list shows the rest. The Tips half stays here.

- [ ] **Day close (O2, §7)** Close bills below advances in `close-of-day.ts`. Use ordinary payments then advances, newest first within each. In `close-of-day.test.ts` assert closing corrects the €15 advance to €11 as €4 moves to the Overpaid bills list.

Run named tests red then green, A1950 §2 guards and unchanged golden huella and inmutabilidad. Screens need English and Spanish guides and lane P pictures. Each PR needs two Claude run-it reviewers, a fresh read of fixes and lane L’s read before the owner lands it.
