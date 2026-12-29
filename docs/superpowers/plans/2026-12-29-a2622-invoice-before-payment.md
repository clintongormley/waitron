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
- [ ] Separate invoices reach `paymentInvoiceColumns` only at payment (789). Check the selected invoice there too. Include the payer’s choice in both previews, sharing parsing, permission and delivery checks. A changed choice invalidates the previous amount.
- [ ] Show charge instructions only after a matching preview succeeds. **It went through** previews again before sending (`apps/till/src/state/bill-payment-results.ts:803`). If either step refuses the invoice, keep amount, machine and slip for recording only. Hide charge heading, steps and decline through rechecks. Update all five guides.
- [ ] A captured reader payment stays pending on rollback (`bill-payment-settlement.ts:514`). `bill-payment-failures.ts:36` passes the address error through. Map invoice refusals only after capture to `sale.charged_not_recorded`. Recheck the same submission.

## Review decisions to clear with the watcher

- Check the bill even if a part payer wants a receipt. A receipt bill with no full invoice still works. Map the address refusal through `tablePaymentRefusals` before guest checkout.
- At a table, a placed order without an invoice opens presented Pay (`till-table-order-pay-summary.ts:543`). Preview the whole share before offering cash or either card. Trace Counter’s plain `tender-pay-card.ts` too and use the same preview if reachable. Keep the payer’s last allocation only to edit the choice. Never charge against it. Let **Check again** repeat a refused preview with unchanged input.
- In `BillPaying` and `PresentedPaying`, retain the confirmed amount, machine and slip through edits and rechecks until recording succeeds. Back must not return to charging. A changed total must not replace the charged amount. Lane P and the owner must clear the proposed recording controls and exit before build. No new persistence.
- After reader capture only, treat `fiscal.taxpayer_domicile_missing`, `series.no_full_for_node` and `invoice.recipient_invalid` as `issuance_refused`. Show the existing charged warning and keep the original refusal visible in the same panel. Use the existing payment check for parts, not a new submission.
- Leave reopened customer changes with their existing check and recovery (`waiting-customer-change.ts:57–81`, `reopened-bill-settle.ts:98–130`). Confirm scope and revised size before building.

## Failing first

Watch each case fail before its fix, then pass the changed suites in turn with `pnpm exec vitest run --maxWorkers=2 src/<file>` from each app. Simulator only.

- **Refuses before collection** — extend `simplified-limit.test.ts:600` beyond cash. Expect preview and direct reader 409 `fiscal.taxpayer_domicile_missing`, empty parameters, unchanged `written()` including collections. Receipts still work.
- **Dan’s €2.50** — Counter window. Expect the existing address message before any charge instructions, cash request or reader start. Restore the address and pay once.
- **Separate invoice on a receipt** — till advance suite checks the choice sent, server advance suite its refusal.
- **No second charge** — Counter window and charged-card suites. Remove the address after preview or during collection. Expect recording only or Check again, one reader collection and one invoice after repair.

Also test the presented sheet, a refused choice changed back to receipt, unchanged retry after repair, Back and machine edits after confirmation, captured part payment recovery, and a guest 409 before checkout. Lane P reads local pictures before push. Fiscal change. The owner lands it.

```
Land-check:
product: 120-200
tests: 180-300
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
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/gl/table-service.md
```
