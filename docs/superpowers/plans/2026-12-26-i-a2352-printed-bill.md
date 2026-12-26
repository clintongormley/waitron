# A2352 · Pay a printed table bill by phone

## Reuse search

- Traced `issueUnpaidInvoice` from **Print the bill** (`meal-end.ts:137–187`). Reuse the till’s settlement of that sale. Splitting dishes reopens it under staff permissions (`pay-for-items.ts:455`), so leave that to staff.
- Checked #7213 with `git show feat/i-a2277-dish-picker` (`5e80454978`). A2346 fault 19 concerns the phone’s `callBar`, `requireOpenBill` at `online-payment.ts:215` and `requireTillSettlement` at `bill-payment-settlement.ts:359–396`. Extend the phone path only. Keep [A2277](2026-12-23-i-a2277-table-pay.md)’s visit, retry, SumUp, Stop and recovery.

## Current design

- [Online ordering §§6–7](../specs/2026-12-22-online-ordering-design.md#paying) and `s3` 1, 3, 4 approved 22 Dec 2026, built pages 24 Dec (#7155, `DESIGN.md:4520–4574`).
- Proposed exception for watcher clearance. On the test menu, replace the printed notice with **Pay** for the balance. Offer **Everything**, **Another amount** and tips. Keep the printed receipt and omit email even on the last payment. Guest email excludes staff-issued sales (`packages/db/triggers/core.sql:26–65`). Leave equal splits, pay before sending, collection and publication out.

## Pieces used

- Keep `guest-table.ts`’s bar and `table-checkout.ts`’s Pay and Paid pages. Reuse `ui/src/components/wt-{foot-button-bar,button,choice-tile,price-input}.ts`, `ui/src/bill-money/{guest-tip,balance,part-paid}.ts`, `ui-core/src/components/wt-form-actions.ts` and `shared/src/money-format.ts` under `packages/`.

## One pull request · failing test first for each step

- [ ] `guest-payment.test.ts` “Print first”. Keep `printed` (it includes reopened bills). In server `guest-table.ts` add `payPrinted` only for placed, issued, uncancelled pay-later table bills. Recheck in `reserveOnlinePayment` after replay and visit checks. Require `receipt.kind = none` here. Reject stale email, dish quotes and moves before SumUp. Keep open bills’ email rules.
- [ ] Same suite, “Two phones and a till race for €15”. Match `readBillBalance.outstanding` inside the reservation transaction with `readBillFigures` and `fundsOf`. €30 less €5 advance, €4 cash and €6 pending leaves €15 regardless of tips. One winner. Keep refund checks. Use `refusePendingPartPayment(any, fixed-online-allowed)` for readers because `open` skips placed bills. Pass invoiced status to `checkIssuable` and `checkCoveringPayment`, reuse `bill-payments.ts`’s `checkPayingOffPrintedBill` and preserve receipt language.
- [ ] `bill-payment-customer.test.ts` “Two payments settle one printed sale”. In `bill-payment-settlement.ts`, record each confirmed phone payment even while another waits. Once `readyToIssue` finds the balance covered, share `partPaymentTenders`, `settleIssuedOrder` and `linkCardBillPayments`. Refresh queued originals. Check either payment finishing first, cash finishing, cancellation releasing funds and replay after a lost reply. Assert one settlement on the original sale, correct tips and card links, unchanged fiscal records and no new advance, email, print or drawer job from the phone.
- [ ] `customer-menu-app.test.ts` “Print during Choose dishes”. Return to Our order on print or stale email refusal, refresh and discard picks and quotes. Hide both dish choices. Require positive `owed`, checkout enabled and no pending reader for Pay. Preserve submitted attempts through reload. Check Paid and the printed notice without checkout. Qualify #7213’s dish advice in all five guides.

Build after #7213 lands (watcher, 26 Dec 01:56), Claude plan review and watcher clearance. Run unchanged `write-path.e2e.test.ts` and `inmutabilidad.test.ts`. Fresh fiscal reader and Lane P review at phone and wide widths in both themes. Owner lands. Update A508 after landing.

Land-check:
product: 90-155
tests: 200-340
files:
- docs/superpowers/plans/2026-12-26-i-a2352-printed-bill.md
- apps/server/src/guest-table.ts
- apps/server/src/guest-payment*.ts
- apps/server/src/online-payment.ts
- apps/server/src/bill-payments.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/bill-payment-customer*.ts
- apps/server/src/guide/*/table-service.md
- apps/customer-menu/src/guest-table.ts
- apps/customer-menu/src/table-checkout.ts
- apps/customer-menu/src/customer-menu-app.test.ts
