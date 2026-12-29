# PR 3b · Refund a guest’s advance before the bill has a receipt

## Reuse search

- `git show 7b320447f0` (#7439) — reuse A2395’s correction and issue order (`booking-advance-take-off.ts:222–249`). Skip Take off because the guest’s payment is already linked.
- `git diff main...feat/c-a2546-booking-refund-closed-bill` — build on C’s `refundThroughTender`, `fileCorrectionIn` and card recovery. Its `advanceExcesses` reads settled bills only.
- `git diff main...fix/c-a2395-pay-after-keep` — Pay closes after Take off. Leave the kept difference to [C’s PR 4](2026-12-25-c-a2395-booking-refund.md).
- `git grep -nE 'refuseBelowAdvances|bill.below_advances|bill.refund_of_advance' main -- apps/server/src` — narrow two 409 checks for [§§4, 7](../specs/2026-12-02-overpaid-bills-simpler-design.md) and [Refund §2.5](../specs/2026-12-08-one-refund-window-design.md).

- **Current design** · DESIGN.md lines 4119–4132 and 3807–3808. Overpaid §12 frame `1-bill` (2 Dec), §13 (20 Dec) and Refund §4 frame `4-refund` (8 Dec). Keep stays visible as directed by the watcher on 29 Dec at 02:40, quoting the owner on 26 Dec at 13:18.
- **Pieces used** · `bill-money-notice.ts` totals and buttons, `till-bill-refund.ts` payment selection and `bill-refund-dialog.ts` choices. Check the existing layout with lane P.

## Refund before issue

Watcher, Lane F questions.md 29 Dec 02:17, “Use that code for the guest's advance”. Stack on A2546 (reviewed here at d4df813c26) if still outstanding. A2421 takes priority once #7700 lands. Lane L reads, owner lands.

1. **Edit.** In `bill-advances.ts`, exclude guest advances from `bill.below_advances` before first issue, including placed Counter orders. Keep booking, issued, pending and day-close rules. In `bill-balance.ts` share the guest selection only, without turning on reopened booking choices.
2. **Refund.** In `bill-refunds.ts` preserve replay first. For a new till overpayment refund with zero tip, check rights, drawer, live excess and payment left. While an advance correction is open, block fresh payouts on that bill, including ordinary payments. Preserve `bill.refund_of_advance` for plain refunds. Use `openReopenedAdvanceCorrection` and C’s tender payout. Pass the exact payment and correction approval for cash. Give the correction the refund’s submissionId. Match it in `advance-reopening.ts` and require that payment’s linked completed refund for the exact amount. Hand-opened corrections retain their own approval.
3. **Settle.** Put the route checks and issue step in guest-advance-refund.ts. After cash filing and after C’s card `fileAfterRefund` or sweep reaches filing in `invoice-correction-alerts.ts`, issue the paid bill via `issueHeldBill` inside the filing transaction. Share the issue step for a manual correction that now exactly covers an unissued guest bill. Leave unsent orders open. Keep Take off unchanged. In `tender-refund-sends.ts` close only this route’s empty correction on decline.
4. **Till.** Leave `excessCanBeTip` unchanged. Land with or after C’s A2576 for never-closed bills. Check Keep €10 on a €50 advance against a €40 meal gives one −€10 correction, €0 bill and €10 tip. Keep Pay’s receipt link. Check Print before refund and use neutral payment wording in every locale for `advance.exceeds_bill`. Correct table-service.md:600 in every guide language, update the backlog and point old §3b here. Lane P checks the pictures and owns DESIGN.md.

## Red then green

Run each named file before and after its change with `pnpm --filter @waitron/server exec vitest run --maxWorkers=2 <file>` (till uses `@waitron/till`). Run golden huella and inmutabilidad unchanged.

- Edit suites below including `adjustments-bill-payments` and `advance-money` — preview and save €40 against €50 instead of 409. No filing. Another €10 of food absorbs it. Pay for items moves whole or partial lines leaving the source overpaid. Combined Counter payment still refuses `bill.payments_received`.
- `advance-final` — one €10 refund, one −€10 correction against €50, then a €0 bill deducting €40. Check both deliveries, mixed payments, rollback, replay, stale 409 `advance.taken_off_final_invoice` and manual correction rights and issue.
- `bill-refunds.card` — pending holds issue, decline permits a different retry, completed but unfiled blocks a fresh ID, recovery issues once. `bill-money-notice` — Refund available, Keep visible.

Estimate 180–320 product and 400–650 test lines added beyond C.

```
Land-check:
product: 180-320
tests: 400-650
files:
- apps/server/src/guest-advance-refund.ts
- apps/till/src/i18n/codes.test.ts
- apps/server/src/bill-advances.ts
- apps/server/src/bill-balance.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/reopened-advance-correction.ts
- apps/server/src/advance-reopening.ts
- apps/server/src/invoice-corrections.ts
- apps/server/src/invoice-correction-alerts.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/bill-discounts-api.ts
- apps/server/src/guide/*/table-service.md
- apps/till/src/i18n/codes.ts
- docs/superpowers/plans/2026-12-08-f-overpaid-advance-correction.md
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
