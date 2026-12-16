# OVERPAID PR 3 · Correct only the advance money used

## Reuse search

Checked #6076 (`git show --stat 42a555101b`) and searched `apps`, `packages`, `docs` for `refundPayment`, `creditStandingAdvances`, `readShownCorrectiveDelivery` and `liveRefundPayments`. Paths start at `apps/server/src`, Till `apps/till/src` or Core `packages/core/src`.

- Extend #6076’s `refundPayment` in `bill-refunds.ts` via `bill-payments-api.ts`’s `POST /api/working-orders/:id/payments/:paymentId/refunds`. Reuse `refund-parent.ts`’s `refundParentOf`, `bill-payments.ts`’s `findSubmission` and `tender-refunds.ts`’s automatic filing. [A1950](2026-12-08-one-refund-window.md) 4c.2 retires Give back.
- Keep #5648’s `refundNeedsOf`, `receivedOnEarlierDay`, `withRefundPinCheck` and `admitsOwnRepeat` in `{refund-permission,trading-day,tender-refund-authorization}.ts`. Extend `invoice-corrections.ts` through `partial-corrective.ts`. Avoid A1885’s `creditStandingAdvances` here because it zeros every advance first.

## Current design

- [Overpaid §§3, 5, 7, 12](../specs/2026-12-02-overpaid-bills-simpler-design.md) · owner 2 Dec · `1-bill`, `5a-finish`, `5b-handed-over`. Card tips only (7 Dec).
- [Refund §§2.5–2.6, 4, 6, 8.3](../specs/2026-12-08-one-refund-window-design.md) · owner 8 Dec · `4-refund` replaces `2-refund`. **Refund method** (12 Dec). Keep A1950 §0’s `bill.reopened` for advance refunds during reopening (O19, 14 Dec).

## Pieces used

- Till `screens/bill-money-notice.ts` and `widgets/{bill-total-pair,finish-overpaid-sheet,bill-refund-dialog,till-amount-entry,reason-picker,refund-payout,supervisor-override-dialog}.ts` cover totals, actions, amount, reason, payout and PIN.
- Reuse `packages/ui/src/components/wt-{step-sheet,answer-row,segmented-control,form-actions,button}.ts` for sheet, payment, method, refusal and buttons. Share Lane L’s receipt icon since `paymentIcon` accepts only cash/card. Follow `widgets/bill-payments-list.ts` for `formatMoney`, supplied invoice number and `formatAbsoluteDate` including year.

## Proposed PRs · three hours each to open

| PR · product / test lines | Result and files | Failing tests first |
| --- | --- | --- |
| 3a-i · 320 / 430 | Refund through the shared route before bill issue. Link the advance’s sale and tender in `{bill-refunds,invoice-correction-legs,invoice-correction-alerts}.ts` and `tender-refund-{reservation,completion,sends}.ts`. Hold issue while pending. | `{advance-corrections,bill-refunds.card,corrective-delivery-choice}.test.ts` · €4 back corrects €15 to €11 before normal issue. Failure files nothing. Recovery pays and delivers once. Cover email, print and no history with a printer available. |
| 3a-ii · 450 / 560 | Refund through that route after issue. File bill then advance together, preserving its VAT and operation date. Extend `{advance-taken-off,correction-payments,bill-advances,closed-bill-money,find-bill-bills}.ts` and Core `{record-correction,correction-approval,partial-correction-breakdown,correction-history,restatement-lines}.ts`. | Core `{partial-correction-breakdown,record-correction.approval}.test.ts`, Server `{advance-back-out-readers,closed-bill-money.advance,receipt-advances}.test.ts` · another refund uses only the remainder. Balance, reprint and reissued invoice agree. Reject unrelated deductions. |
| 3a-iii · 320 / 460 | Split one refund in `{bill-refunds,bill-payments,invoice-correction-legs}.ts`. Check amounts, permissions, drawer, device and zone before either payout. Cash first, newest card next, advances last. | `{settled-bill-refunds,settled-bill-refund-replay,bill-refunds.card}.test.ts` · owner 8 Dec 14:35, €20 advance plus €5 later, €9 back returns €5 then €4. Bill deducts €16 once, advance falls to €16 once. Second payout fails or reply lost → never repeat €5. |
| 3a-iv · 240 / 320 | Enable Overpaid and Finish. Extend Till `screens/till-bill-refund.ts` and dialog amount limits. Selected advance shows **Paid in advance**, muted amount, number and date. Remove `bill_refund.excess_on_advance` from `i18n/{strings,strings/corrections,strings/corrections-gl}.ts`. | Till `{widgets/bill-refund-dialog,till-app-bill-payments,till-app-parties-closing}.test.ts` · repeat §8.3 through frame 4 in one press. No switching to advances. Card and same-day cash need `payment.take`. Cash for card, earlier-day cash and manual terminal need `sale.refund`, PIN only if missing. |
| 3b-i · 280 / 380 | Keep as tip with `payment.take` in `{bill-overpaid,tender-refund-balance}.ts` and Till `screens/bill-money-notice.ts`. Use ordinary cards then advance cards, newest first within each. Correct and tip together. In `packages/db/triggers/core.sql` admit only the corrected advance’s tender. | `{bill-overpaid,tender-refund-balance}.test.ts`, `packages/db/src/schema/bill-payments.test.ts` · €15 card on €11 meal gives €11 advance, €4 tip, €0 receipt, no payout. Protect pending and completed refunds. Reject reuse, cash, zero meals and unrelated tenders. |
| 3b-ii · 180 / 480 | Allow edits once both actions work. Retire the check and bypass below. Return `left_open` before pricing writes in `close-of-day.ts`. | `{advance-final,bill-payments,adjustments-bill-payments}.test.ts` and affected suites · editing €21 to €11 files nothing. More dishes can absorb the extra. Unsettled bills below advances stay open overnight. |

`git grep -lE 'refuseBelowAdvances|allowBelowAdvances|bill\.below_advances' -- apps packages scripts` names 45 files including 26 tests at `10a5ad17a3`. Preserve booking restrictions. Update `guide/{en,es}/table-service.md` with each control.

## Decisions before build

**Planning only** (watcher 16 Dec 08:13). Claude read the earlier drafts. Lane L reads this revision before the watcher clears it. Land between A1950 4a-i and 5.

- **Lane L and watcher** · Tasks 4a.2 and 5.1 keep `refuseAdvanceRefund` until PR 5. Propose enabling only Overpaid and Finish here and removing the hint from #5501 per §§2.5 and 6. PR 5 owns general rows and View payments. Agree how one request reports and retries two payouts. `refundPrint` includes the linked correction id. `readRefundSubject` omits it.
- **Watcher** · decide which document changes only a deduction and how to authorise only this bill, advance and amount. Automatic filing checks `sale.rectify`. Reconcile the owner’s 8 Dec delivery choice (same way, file only if none) with 11 Dec A2011. Check `corrective-delivery.ts`’s `readWayOf` before `readShownCorrectiveDelivery` can default to print. The accountant still needs to confirm the tip treatment.

Coordinate F 4a and L 4a-ii before rebuilding core’s baseline (generated SQL excluded). Disclose reset. Run A1950 §2 guards and unchanged golden huella and inmutabilidad. Two Claude run-it reviews per PR, fresh read of fixes, Lane P for screens. The owner lands.
