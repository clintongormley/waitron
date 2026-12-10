# Correct an overpayment with its own receipt

From **Overpaid** or **Finish**, staff can refund an overpayment that includes an advance or keep eligible
card money as tip. Waitron corrects the receipts automatically. The owner chose “A: build the correction
(Recommended)” on 8 December. [Refund design O10, §§2.4–2.6, 6,
8.3](../specs/2026-12-08-one-refund-window-design.md) governs [overpaid PR
3](2026-12-03-f-overpaid-bills-simpler.md). [2 December §§3, 5,
7](../specs/2026-12-02-overpaid-bills-simpler-design.md) supplies the live actions and tip example.
Decisions are in `~/waitron-campaign-f/archive/questions-to-2026-12-08.md:432–495` and the
`OVERPAID-BILLS-SIMPLER` queue block.

**Dependencies.** Post after A1950 PR 1 clears (watcher 15:23).
[#5648](https://github.com/clintongormley/waitron/pull/5648) and
[#5650](https://github.com/clintongormley/waitron/pull/5650) are on main. Build after **4a-i**, land before
PR 5. [Task 4a.2](2026-12-08-one-refund-window.md#task-4a2-one-refund-route-for-any-payment) plans `refundPayment`,
`refundParentOf` (payment or sale/tender), tender-aware `findSubmission` and `mayLeaveOwing` on the same
`POST /api/working-orders/:id/payments/:paymentId/refunds`. Reuse `refund-permission.ts` (`refundNeedsOf`,
`refundPermission`, `authorizeRefund`, `admitsOwnRepeat`), `trading-day.ts` (`receivedOnEarlierDay`) and
`withRefundPinCheck`. Apply §2.6 to each payment, with a holder’s PIN only where needed. Keep device, zone and cash checks.

**Watcher decision before build.** A1950 §5 puts this PR before PR 5, but Tasks 4a.2/5.1 keep
`refuseAdvanceRefund` until PR 5. Both plans assign deletion of the #5501 hint. Recommend activating the
existing Overpaid/Finish action here and opening the general advance refund in PR 5. Confirm the split, hint ownership and
the record type for a bill whose only change is the partial deduction. If activation waits, keep the Till change and edit-gate removal with it. Coordinate the trigger edit with lane F’s held-money PR 4a
and A1950 4a-ii. Check [ADVISER-ADVANCES 1b](2026-12-02-advance-full-invoice.md) and
[#5523](https://github.com/clintongormley/waitron/pull/5523). [A1950 §§5–6, Tasks 4b.2, 4b.4, 5.1 and
§9](2026-12-08-one-refund-window.md).

**3a · Refund and file (~400 product / 270 test lines).** In
`apps/server/src/{bill-refunds,bill-advances,advance-taken-off}.ts`, resolve the original tender, current
invoice (including a named replacement) and the bill that deducted it. Refund eligible table money first
(cash, then newest card by default), then the shortfall from the advance, in one staff action. Preflight
both legs and their permissions. Reuse `reserveTenderRefund`/`carryNewTenderRefund`,
`invoice-correction-legs.ts`, `tender-refund-sends.ts` and `invoice-correction-alerts.ts` for reservations,
outcomes and retry under the existing submission and fingerprint. Hold issuance while pending. Retain money
already moved if a later leg or filing waits. File both corrections together, bill first, via
`recordCorrection`, using the original deduction’s VAT. Review
`packages/core/src/{record-correction,partial-correction-breakdown,restatement-lines,correction-history,correction-approval}.ts`
for partial deductions and authority limited to the saved bill, advance and amount. Route protected H2
changes to the watcher before building. Trace net deductions through Server’s `correction-payments.ts`,
`bill-payment-rows.ts`, `find-bill-bills.ts` and `packages/orders-sales/src/receipt-facts.ts`.

In Server’s `corrective-delivery.ts`, reuse `readWayOf`, `readShownCorrectiveDelivery` and
`sendFiledCorrective` for the owner’s 14:36 “Same way as last time; file only if none”. Check the actual prior delivery method before using
the display helper’s fallback. With no prior delivery, file without sending.

**3a red → green.** Server’s `advance-corrections.test.ts` and `bill-refunds.card.test.ts`: replace the
advance refusal with the owner’s 14:35 result. €20 advance + €5 table payment, €9 refund → €5 from the table
payment, then €4 from the advance. Correct the issued bill once with €16 still deducted, then correct the
advance once to €16 with its original operation date. An unissued bill gets only the advance corrective
before normal issuance. Check that a failed advance payout files neither correction and lost-reply replay
repeats neither payout nor filing. In `corrective-delivery-choice.test.ts`, cover prior delivery and
file-only with a printer available. A1950’s frame 4 case applies the same once-per-receipt assertion.

**Till with 3a.** In `apps/till/src/{screens/till-bill-refund,widgets/bill-refund-dialog,i18n/strings}.ts`,
reuse the `wt-step-sheet`, selected `wt-answer-row` and amount, payout and approval controls. Entry pieces
are `screens/bill-money-notice.ts` and `widgets/finish-overpaid-sheet.ts`. Show the selected advance with a
receipt icon (reuse `wt-icon`’s `page`), **Paid in advance**, muted amount, receipt number and date
(`formatAbsoluteDate`) from [8 December’s approved frame 4,
§§4–5](../specs/2026-12-08-one-refund-window-design.md#frame-4-the-refund-window-4-refund). It stays outside
the switch-to choices (14:33). PR 5 owns the general frames 4/5 advance rows and payment menu. On activation
retire `bill_refund.excess_on_advance` and update `apps/server/src/guide/{en,es}/table-service.md`. Pin the
selected row and one Refund action in Till’s `widgets/bill-refund-dialog.test.ts`,
`till-app-bill-payments.test.ts` and `till-app-parties-closing.test.ts`.

**3b · Tip and day close (~240 product / 250 test lines, plus generated baseline).** In
`apps/server/src/{bill-overpaid,bill-advances,tender-refund-balance,close-of-day}.ts` and Till’s
`bill-money-notice.ts`, keep the ordinary eligible cards newest first, then advance cards newest first.
Correct the advance and move principal to tip in one transaction. Reduce refundable principal once, with no
payout. Filing an advance correction for a tip alone awaits the accountant’s confirmation. In
`packages/db/triggers/core.sql`, admit only the corrected advance’s tender in `bill_payments_guard_update`,
preserving the refund floor. Rebuild core’s `packages/db/drizzle/0000_baseline.sql` and name the venue
reset. Return `left_open` before pricing writes: an unsettled bill below its advances stays open overnight.
Once both live actions work, remove `refuseBelowAdvances` and its error across edit, discount, transfer,
seating and set-menu release callers and their Till refusals (28 paths on `e86f19c785`,
`git grep -l -F bill.below_advances e86f19c785 -- apps packages scripts`).

**3b red → green.** Server’s `advance-corrections.test.ts`, `bill-overpaid.test.ts`, `advance-final.test.ts`
and `packages/db/src/schema/bill-payments.test.ts`: edit €21 to €11 with a €15 advance without filing.
Replace the day-close `advance.exceeds_bill` expectation with `left_open` and no new invoice. Keep €4 as tip
from the advance card and get one corrective to €11, a €0 bill receipt, €4 tip and no refund. Check ordinary
cards first, no double tip or refund of tipped principal, and the ordinary tender refusal. A1950 owns the
last-dish prompt, settlement sheet and day-close expansion. The open-bill Cancel and refund remainder is
dropped.

Run the named cases red then green with `pnpm --filter <package> exec vitest run <suite>`, plus A1950 §2’s
schema guards and unedited golden huella and inmutabilidad suites. Claude plan read → `PLAN FOR APPROVAL` →
watcher clearance. After build, two Claude run-it reviews and a fresh read of fixes, signed-off commits and
green current-head CI. For Till changes, lane P compares the live screen with the frame at 390 and 1024 px
in both themes and languages, then its Impeccable finish review goes to the owner. The owner lands the PR.
