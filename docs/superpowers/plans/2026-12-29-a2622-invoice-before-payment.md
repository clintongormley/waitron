# A2622 · Check the full invoice before payment · Lane F · `fix/f-a2622-invoice-before-payment`

## Reuse search

- Searched `checkIssuable|selectOrderInvoice|requireTaxpayerDomicile` in server and packages. Keep `packages/orders-sales/src/invoice-selection.ts:144` (receipt limit, customer, live series) unchanged because parking uses it too. Reuse `packages/core/src/correction-eligibility.ts:69`. Keep final checks in `packages/core/src/record-sale.ts:250–288`.
- Traced `previewBillPayment|otherCardPay|afterCardCharged` in both apps. Extend Pay’s preview and reuse **Check again**. No new route or storage.

## Current design

- `DESIGN.md:3191,3326` and `docs/superpowers/specs/2026-11-26-till-handheld-redesign-design.md` §§7.9–7.10. Owner approved Pay `ah` and Other card machine `bd` on 26 Nov 2026, full invoice `d1-pay-full-invoice-*` on 22 Dec. Keep the red refusal line (`DESIGN.md:1414`, 13 Dec).

## Pieces used

- `apps/till/src/widgets/` supplies `quiet-pay.ts` (panel, header, amount), `other-card-pay.ts` (machine, slip, buttons), `recovery-refusal.ts` (foot line), `pay-refusal.ts` and `../i18n/codes.ts:955` (words). Keep `packages/shared/src/money-format.ts`.

## What fails and what changes

Lane F `receipts/a2620/walk.md` §1, demo sale four, `4416e6d3e6`. After **It went through**, Dan’s €2.50 charge instructions stayed beside the missing-address refusal. Today counted only the first three new bills. Adding the address and confirming again recorded one invoice. No real charge.

- [ ] In `apps/server/src/bill-payments.ts:227,765`, preview and fresh payment share `checkIssuable`. Call `requireTaxpayerDomicile` after full invoice selection, before reserving payment. Cash, Other card machine, reader, Items and online payments share this check. Preserve retries and already issued bills. The reader appears exposed too (`bill-reader-payment.ts:173,248,283`, code only).
## Watcher clearance, 30 December 00:33

- Check separate full invoices through `paymentInvoiceColumns` before collection and in Cash and Other card machine previews. Send the choice without delivery only there. Keep Pay’s receipt question. Include the missing-address code in guest payment refusals.
- Check once on pressing Cash or Other card machine on presented Pay. Keep the red line on Pay if refused. A fresh press checks again. Counter uses the payment window for orders and unissued waiting bills (`till-counter-screen.ts:679`, `state/bill-state.ts` function `counterPaymentWindow`). Leave direct tender for issued bills alone.
- Show charge steps only after that screen’s check. Hide the label, steps and decline while sending or after a manual-card refusal, including through slip and machine edits. Keep the amount and **It went through**. Show the existing manual charge warning for this refusal. Back still returns to Pay. No new state or storage.
- Only after reader capture, map the address failure to the existing charged warning with reason `issuance_refused`. Keep the final invoice check.

## Failing first

Run the changed files with `pnpm exec vitest run --maxWorkers=2` in each app. Simulator only. Check preview and reader refusal with no collection or writes, a separate invoice, guest refusal before checkout, and the warning after capture. In browser tests check presented Pay, charge steps before and after the check and after a late refusal. Lane P reads pictures and lane L reads payment changes before push. Owner lands.

```
Land-check:
product: 70-185
tests: 120-360
files:
- docs/superpowers/plans/2026-12-29-a2622-invoice-before-payment.md
- apps/server/src/bill-payments.ts
- apps/server/src/bill-payment-invoice.ts
- apps/server/src/bill-payment-types.ts
- apps/server/src/bill-payments-api.ts
- apps/server/src/bill-payment-failures.ts
- apps/server/src/online-payment.ts
- apps/server/src/online-payment.test.ts
- apps/till/src/state/whole-bill-pay.ts
- apps/till/src/state/till-app-types.ts
- apps/till/src/state/bill-payment-checks.ts
- apps/till/src/state/bill-payment-results.ts
- apps/till/src/widgets/bill-pay-entry.ts
- apps/till/src/widgets/presented-pay-dialog.ts
- apps/till/src/widgets/presented-pay-dialog.test.ts
- apps/server/src/simplified-limit.test.ts
- apps/server/src/advance-full-invoice-at-payment.test.ts
- apps/server/src/card-charged-not-recorded.test.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/state/pay-for-items.ts
- apps/till/src/state/table-pay-quote.ts
- apps/till/src/widgets/bill-pay-confirmation.ts
- apps/till/src/widgets/bill-pay-charge.ts
- apps/till/src/widgets/other-card-pay.ts
- apps/till/src/till-app-advance-full-invoice.test.ts
- apps/till/src/till-app-counter-payment-window.test.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- apps/till/src/widgets/pay-refusal.ts
- apps/till/src/**/sale-refusals.ts
```
