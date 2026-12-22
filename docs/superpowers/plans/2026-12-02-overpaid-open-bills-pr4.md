# Overpaid open bills · PR 4 plan

[Design §§3, 4, 7, 9–10, 12–13](../specs/2026-11-24-overpaid-open-bills-design.md) · [PR 1](2026-12-01-overpaid-open-bills-pr1.md) · [PR 3](2026-12-01-overpaid-open-bills-pr3.md)

Claude reviewed the plan on 2 December. The watcher cleared it at 03:56 with the three slices below.
Start 4a from main after the owner lands #4922 (reviewed head `5a9f3b00e5`). Main contains #4914
`86e07c856a`, day close #4855 `63a536984c`, Give money back #4300 `787644b5f5` and #4344
`c19dad836f`, and A1515-1 PR 2 #4280 `584f5fc894`. Start each following slice after the prior one lands.

## 4a · Show where the money went

For a payout before settlement, receipt copies, A4 invoices and dashboard order details show €15 charged
to the card and €5 given back in cash. After settlement, order details and a full invoice made later show
the cash payout. The original receipt copy and the corrective’s own document omit that later payout.
Reproduce the display in all three views first. Carry the stored payout method through `apps/server/src/bill-payment-money.ts`,
`apps/server/src/receipt-payments.ts`, `apps/server/src/sale-payments.ts` and `packages/orders-sales/src/receipt-sale-types.ts`.
Reuse receipt and corrective links when making a full invoice after a cash payout. In `apps/server/src/receipt-document.ts`
and `apps/server/src/invoice-layout.ts`, use a single translated phrase for cash returned against a card.
Use “Given back in cash” and “Devuelto en efectivo” in English and Spanish. Same-method refunds
keep their label. Pass the payout through `apps/server/src/orders-detail.ts`,
`apps/dashboard/src/api/orders-api.ts` and `apps/dashboard/src/widgets/order-detail-dialog.ts` to the existing order view.

Use `apps/server/src/bill-refunds.card.test.ts`, `apps/server/src/invoice-layout.test.ts`,
`apps/server/src/reissue-payments.test.ts`, `apps/server/src/orders-list.test.ts` and
`apps/dashboard/src/widgets/order-detail-dialog.test.ts` to check the original charge, the cash label,
and the same-method control across a receipt copy, a later full invoice and order details. Estimate +140–180/−15–30 product,
+90–120/−5–10 tests. Printed wording changes. Give the owner receipt and A4 samples as well as the dashboard capture.

## 4b · Choose cash or card in both refund windows

Follow drawings 2 (one payment), 3 (several payments) and 6 (cash for a card) in
`~/waitron-campaign-shared/desk/overpaid-bill/` for the open-bill window and the matching Give money back choice.
Use picture 6’s note with the actual amount. “€10.00 goes back in cash. The cash drawer opens. The day's report
names it as cash given back for a card payment.” The daily-close response already carries that amount. 4c displays it in Sales.
_(2026-12-21, owner, A2118 #6488: this note is removed; see Frame 4 of `docs/superpowers/specs/2026-12-08-one-refund-window-design.md`.)_
Use “Enter a PIN with Refund payments permission” / “Introduce un PIN con permiso para devolver pagos”.
In `apps/till/src/widgets/bill-refund-dialog.ts`, `apps/till/src/api/payments-api.ts`, `apps/till/src/state/bill-payment.ts`,
`apps/till/src/till-app.ts` and `apps/till/src/widgets/bill-payments-list.ts`, use `#takesCash()` and send `cashInstead: true`
with the card payment id in the retry fingerprint. Disable the `pinFreeUpTo` shortcut for cash instead and after day close.
Omit terminal confirmation for cash and show the saved payout in the result and history. Show the server’s missing-drawer refusal in the dialog.
In `apps/till/src/widgets/give-back-dialog.ts`, `apps/till/src/widgets/give-back-draft.ts`,
`apps/till/src/widgets/give-back-form.ts`, `apps/till/src/state/give-back.ts` and `apps/till/src/api/give-back-types.ts`,
use `GiveBackWay.cashInstead` alongside the ordinary `allowedHere` and `reason`. Send the chosen card `way` with
`cashInstead` in preview and write. An open correction uses the existing `/cash` with the card `tenderId`.
In `apps/server/src/give-back-read.ts`, make GET count a payment once if either payout opens the purpose or line.

In `apps/server/src/give-back.test.ts`, add the cash-only GET answer and its card-preview refusal. Existing server
tests from #4914 and #4922 own the PIN and drawer refusals. Use `apps/till/src/widgets/bill-refund-dialog.test.ts`,
`apps/till/src/till-app-bill-payments.test.ts`, `apps/till/src/widgets/give-back-dialog.test.ts` and
`apps/till/src/widgets/give-back-dialog.corrective.test.ts` for the choice, request and retry, fresh PIN prompt,
and displayed server refusal. Estimate +250–290/−25–40 product, +160–200/−10–15 tests. Printed wording stays as in 4a.

## 4c · Explain the extra and where to find it

Use drawings 1 and 5 for the open-bill box, 4 for Finish, and 7 for the after-close box. In `apps/till/src/widgets/counter-error-message.ts`,
`apps/till/src/till-app.ts` and till i18n, replace the edit-time “Refund first” prompt with the design’s below-advance and
last-dish wording and advance shortcut. Use `apps/server/src/bill-balance.ts` and `apps/till/src/screens/bill-money-notice.ts`
for the open-bill second line and the issued-receipt number. After day close, the box and Finish offer Give back alone.
Show “€X over” and Give back through `apps/server/src/find-bill-bills.ts`, `apps/till/src/api/find-bill-api.ts` and
`apps/till/src/screens/find-bill-sheets.ts`. In `apps/dashboard/src/api/reporting-api.ts` and
`apps/dashboard/src/screens/dashboard-sales-screen.ts`, show `heldToGiveBack` and `cash.cashGivenBackForCardPayments` in Sales.
Update `table-service.md` and `sales.md` in `apps/server/src/guide/en/` and `apps/server/src/guide/es/`.
Record each slice’s remaining work in `docs/backlog.md` as it lands.

Run the focused checks in `till-app-adjustments.test.ts`, `bill-money-notice.test.ts`, `bill-overpaid.test.ts`,
`till-find-bill-screen.test.ts` and `dashboard-sales-screen.test.ts` for the new copy, advance shortcut, after-close action,
existing single filing, Find a bill and Sales. Run the guide checks. Estimate +160–180/−40–60 product,
+100–130/−10–20 tests. Printed wording stays as in 4a.

Each slice reuses existing records, filing and drawer paths. Run the unedited fiscal suites with
`pnpm --filter @waitron/fiscal-verifactu exec vitest run src/write-path.e2e.test.ts src/inmutabilidad.test.ts`.
Use two Claude run-it reads, a fresh read of fixes and exact-head CI for each product PR. Send each till or dashboard
capture to Lane P, then to the owner before landing. The owner lands all three product PRs under design §12.
