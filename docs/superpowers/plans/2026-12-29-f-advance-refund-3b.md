# PR 3b · Refund a guest’s advance before the bill has a receipt

## Reuse search

- `git show 7b320447f0` (#7439) — reuse A2395’s correction and issue order (`booking-advance-take-off.ts:222–249`). Skip Take off because the guest’s payment is already linked.
- `git diff main...feat/c-a2546-booking-refund-closed-bill` — build on C’s `refundThroughTender`, `fileCorrectionIn` and card recovery. Its `advanceExcesses` reads settled bills only.
- `git diff main...fix/c-a2395-pay-after-keep` — Pay closes after Take off. Leave the kept difference to [C’s PR 4](2026-12-25-c-a2395-booking-refund.md).
- `git grep -nE 'refuseBelowAdvances|bill.below_advances|bill.refund_of_advance' main -- apps/server/src` — narrow two 409 checks for [§§4, 7](../specs/2026-12-02-overpaid-bills-simpler-design.md) and [Refund §2.5](../specs/2026-12-08-one-refund-window-design.md).

- **Current design** · DESIGN.md lines 4119–4132 and 3807–3808. Overpaid §12 frame `1-bill` (2 Dec), §13 (20 Dec) and Refund §4 frame `4-refund` (8 Dec). The 25 Dec exception for hiding Keep covers reopened bills. Extending it here needs a decision.
- **Pieces used** · `bill-money-notice.ts` totals and buttons, `till-bill-refund.ts` payment selection and `bill-refund-dialog.ts` choices. Check the existing layout with lane P.

## Refund before issue

Lane F, 29 December 02:17. A2421 PR 2 comes first once #7700 lands. Lane L reviews. The owner lands 3b.

1. **Edit** — In `bill-advances.ts:427–472`, exclude guest advances from `bill.below_advances` only on open, unissued bills. Cancelling, discounting, repricing or moving dishes may leave €50 paid against €40. File nothing while another €10 of food could absorb it. Preserve booking limits, pending payment blocks, issued bills, day close and `advance.exceeds_bill` at issue.
2. **Refund** — Reuse `bill-balance.ts`’s reopened payment selection for guests. In `bill-refunds.ts:441–470`, allow a zero-tip overpayment refund against the guest’s advance only up to the live excess and payment remaining. Plain refunds still get `bill.refund_of_advance` because they skip correction. Preserve permissions and drawer checks. Subject to watcher clearance, apply the reopened `excessCanBeTip` limit before issue too. No new UI, advance tips or H2 changes.
3. **Correct once** — Use `openReopenedAdvanceCorrection` and C’s payout. File with cash payment or after card success. Extend `approvalOfRefunds` in `advance-reopening.ts` for the matching completed refund before issue, including recovery. Use the existing `issueAdvanceBill` → `issueHeldBill` call after filing. Leave unsent orders open. Print or email both documents.

## Red then green

Watch each new assertion fail, then pass after its change. Run `pnpm --filter @waitron/server exec vitest run --maxWorkers=2 <file>` (till uses `@waitron/till`).

- `advance-money.test.ts` and edit suites below — 409 becomes matching preview and saved totals, no filing, €10 absorbed or refundable. Combined edit and payment still gets 409, now `bill.payments_received` (`pay-owing-nothing.test.ts`).
- `advance-final.test.ts` — missing offer or 409 becomes one €10 payout, one −€10 correction linked to the €50 receipt, then a €0 bill deducting €40. Check delivery, mixed payments, rollback, identical retry and a stale second till’s 409 with no further writes.
- `bill-refunds.card.test.ts` — pending or declined pays and files nothing. Recovery after a lost reply finishes once. `bill-money-notice.test.ts` — Refund available, Keep unavailable for the advance alone.

## Size

Estimate 100–190 product lines and 300–510 test lines added beyond C’s changes.

```
Land-check:
product: 100-190
tests: 300-510
files:
- apps/server/src/bill-advances.ts
- apps/server/src/bill-balance.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/reopened-advance-correction.ts
- apps/server/src/advance-reopening.ts
- apps/server/src/invoice-corrections.ts
- apps/server/src/advance-money.test.ts
- apps/server/src/advance-final.test.ts
- apps/server/src/bill-refunds.card.test.ts
- apps/server/src/adjustments-bill-payments.test.ts
- apps/server/src/bill-discounts-*.test.ts
- apps/server/src/bill-payments.test.ts
- apps/server/src/pay-for-items.*.test.ts
- apps/server/src/pay-owing-nothing.test.ts
- apps/server/src/set-menu-*-moves.test.ts
- apps/server/src/till-api.table-actions.test.ts
- apps/till/src/screens/bill-money-notice*.ts
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-29-f-advance-refund-3b.md
```
