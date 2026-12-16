# PLAN FOR APPROVAL · Overpaid bills PR 3 · Correct only the advance used

## Reuse search

Ran `rg` in `apps` and `packages` at `63e8f48e11`. Reuse `refundPayment`, `refundSuggested` and `settleReopenedBill`. Avoid `creditStandingAdvances`, which clears every standing advance (`invoice-corrections.ts:604–606`).

## Current design · 16 December 2026

[Overpaid §7](../specs/2026-12-02-overpaid-bills-simpler-design.md) (2 Dec, card tips only 8 Dec) keeps early receipts and frames `1-bill`, `5a-finish`, `5b-handed-over`. [Refund §§2.3–2.6, 4, 8.3](../specs/2026-12-08-one-refund-window-design.md) (8 Dec) replaces `2-refund` with `4-refund`. Use **Refund / Devolver** and **Refund method** (12 Dec).

**Reopened first** per the owner’s 8 Dec 14:35 example and O19 (14 Dec). F builds **Paid in advance** in 3a (watcher, 16 Dec 10:04 and 10:57). L reuses it for View payments and individual refunds in [A1950 PR 5](2026-12-08-one-refund-window.md).

Await watcher clearance before building. Build on main after #5648, #6076, #6167 and #6208. For till access, propose landing 3a after A1950’s 3-i-a (which follows 2b-ii), coordinating frame 4 with 4b-i. Both refunds precede PR 5.

## Pieces used by file

- Server `apps/server/src` · `bill-refunds.ts` uses `refund-parent.ts` for the payment, `refund-permission.ts` and `tender-refund-authorization.ts` for approval, `bill-payments.ts` for retries.
- Till `apps/till/src` · Extend `screens/till-bill-refund.ts` and `widgets/bill-refund-dialog.ts`. Reuse `widgets/{finish-overpaid-sheet,refund-payout,supervisor-override-dialog}.ts` for Finish, payment method and PIN. Extend the cash and card icons with A1950’s receipt icon for advances in `packages/ui/src/components/wt-answer-row.ts`. Follow `widgets/bill-payments-list.ts` for muted amount, receipt number and date including year.

## Three usable PRs · three hours each to open · estimated product / test lines

### 3a · Refund €9 on a reopened bill · 650 / 800

- [ ] `reopened-bill-money.test.ts` and Till `till-app-bill-payments.test.ts` · Reopen a €25 bill (€20 advance, €5 later). Allow cancelling €9 below advances on reopened bills only in `bill-advances.ts`. Check §2.6 permissions and any PIN for both payouts upfront. One press sends two ordinary refunds (€5 then €4), separate IDs, cash then newest card then advances. Cap each at the remaining excess. Wait for completion before continuing. After interruption any till can refund the remaining €4. Match the correction ID in `readRefundSubject` on retry.
- [ ] Core `packages/core/src/{record-correction,correction-approval}.ts` · A completed refund authorises one correction of that advance’s own payment for exactly that amount. Test a waiter without `sale.rectify`, wrong payment, wrong amount and reuse in `record-correction.approval.test.ts`. In `{invoice-correction-legs,invoice-correction-alerts,tender-refund-sends}.ts` keep the correction open if filing fails after card success. `invoice-correction-alerts.test.ts` proves recovery delivers once without repaying.
- [ ] **16 Dec amendment to §2.5.** Reuse reopen → refund → close in one press when needed. A reopened bill closes automatically when balanced. Preserve the advance’s operation date. Correct the advance first, then the bill in one transaction because reprints count earlier corrections only (`advance-own-groups.ts:22–25`). Under existing reopening authority, `bill-reopen-change.ts` reverses the whole €20 deduction and deducts €16 alongside the cancelled dish in one correction. Print or email both via `partial-corrective.ts` and `bill-reopen-close.ts` (owner, 11 Dec).
- [ ] Fail Core `partial-correction-breakdown.test.ts` on a **21% meal**. Deduct the corrected 10% advance’s **€14.54 + €1.46**, leaving €16 at 21%. The bill falls €5 to zero by differences. Cover 10% meals too. Update Core `{partial-correction-breakdown,correction-history,correction-target,deductions-taken,restatement-lines}.ts` and `{closed-bill-money,reopened-bill-money,restated-invoice}.ts`. Test zero owing, reprint as an advance, next preview and second close in `{closed-bill-money.advance,restated-invoice,bill-reopen-change}.test.ts`.

### 3b · Refund before issue · 220 / 350

- [ ] `{advance-final,advance-corrections,close-of-day}.test.ts` and Till `till-app-parties-closing.test.ts` · Edit €21 to €11 against €15 advanced. File nothing on edit. More dishes can absorb €4 or Refund at Finish returns it, leaving €11 deducted. Hold issue while pending in `bill-payment-settlement.ts`. Allow edits below advances here too. Retire `refuseBelowAdvances`, `allowBelowAdvances` and `bill_refund.excess_on_advance`. Preserve booking restrictions.

### 3c · Keep card money as tip · 260 / 350 excluding generated baseline

- [ ] Skip advances for tips until the accountant confirms correction without payout. In `{bill-overpaid,tender-refund-balance}.ts` and Till `screens/bill-money-notice.ts`, use ordinary cards then advance cards, newest first within each. Correct and tip together. In `packages/db/triggers/core.sql` admit only the corrected advance’s tender. `{bill-overpaid,tender-refund-balance}.test.ts` and `packages/db/src/schema/bill-payments.test.ts` cover €15 → €11 advance, €4 tip, €0 receipt, no payout, cash refusal and pending/completed refund limits.

Each refund PR leaves its bill open overnight below advances (`close-of-day.ts`, before pricing). Run named tests red then green, A1950 §2 guards and unchanged golden huella and inmutabilidad. Coordinate 3c’s core rebuild with F 4a and L 4a-ii. Disclose reset. Two Claude run-it reviews per PR, fresh read of fixes, English and Spanish guides and lane P pictures for screens. The owner lands each PR.
