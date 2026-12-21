# Lane G · A1261 · Full invoice from a paid bill’s ⋮

## Reuse search

- Searched `apps/till/src` for `invoice.full`, `paid-counter-receipt` and `openHistoricalReceipt`. Reuse Counter’s receipt opening, with **⋮ → Make it a full invoice** going straight to details on a successful preview. Keep Find a bill’s preview, customer, delivery, confirmation and credit plus replacement invoice (`full-invoice-reissue-flow.ts`, `api/full-invoice-reissue-api.ts`). No server or fiscal changes.
- Counter’s `getFindBill` excludes settled table orders (`apps/server/src/find-bill-bills.ts:56–69`). Use Pay’s bill balance for `saleId` and `reissued` (`bill-balance.ts:367–397`). A payment’s sale can belong to an advance.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · [Order §§3, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md), b2 4–6 and b6 14, approved 9 Dec 2026, supersede i/j. Sheet surface m2b, m2e, m3a–f approved 10 Dec.
- [Till §§7.4, 7.12](../specs/2026-11-26-till-handheld-redesign-design.md), q4 and bf approved 26 Nov. [Refund §4](../specs/2026-12-08-one-refund-window-design.md), 7-receipt approved 8 Dec, supersedes bf’s actions.

## Pieces used

- Keep `table-bill-controls.ts` for the picker and heading, `order-bill-sheet.ts` for the sheet and row, `table-party-actions.ts` for the page icon.
- Keep `till-ticket-view.ts`, `ticket-actions.ts` and `till-receipt-full-invoice.ts` for the receipt, actions and refusal. Keep `invoice-details-screen.ts` for fields, delivery and confirmation. Formats and Patterns stay unchanged.

## One pull request after PLAN FOR APPROVAL and watcher clearance

1. **Select the bill before Finish table.** The floor prefers an owing bill, then the last eligible bill (`working-order-table-state.ts:431`). With several, tap the title and choose the row marked **Paid**. Extend `loadBillBalance` for the selected paid receipt even without `hasPayments`, including selection changes in `followBillsRead`.
2. **Show Make it a full invoice** before Receipt copy on both layouts with full invoices enabled and `take-orders`. Reuse `isPaid` (settled, never deferred). Use `full_invoice.make` with the page icon. Require receiptAvailable, a non-cancelled F2 receipt and matching settled `balanceShown()` with sale ID and no reissue. Otherwise omit the new row. Abandoned bills stay hidden. Open or placed bills without an invoice number keep the existing choice, including part payments. Printed unpaid bills keep their Pay path.
3. **Share the Counter event.** Pass sale and working order IDs to `FoundBillOpening.openHistoricalReceipt` with `returnTo: "origin"`, `giveBack: false`. Only for this tap, let the existing receipt preview send its normal full-invoice-open once on success. Keep the receipt’s refusal or already-issued action otherwise. Ignore replies after the visit, bill or sale changes. Keep `till-app.ts` and the order screen at their caps or smaller.
4. **Test first** with `pnpm exec vitest run` per app. Watch the missing row fail, then pass. Table-menu tests cover visibility, order and existing actions. In bill-payments use `test/bill-pay-app.ts` for a lone paid bill without payment rows and switching between receipts. One tap opens details after preview. A refusal opens no form. Check preview by sale, delivery by order, no invoice-choice write, Back to table and a late reply after switching. Rerun Counter payment-window, pay-invoice and full-invoice-reissue-flow suites. Server `full-invoice-reissue-api.test.ts` covers issuance.
5. Update all four table-service guides at `settlement-document`, `full-invoice` and `bill-switcher`. Run `guide-content.test.ts`. Remove A1261 from both backlogs and A803’s reference. Capture ⋮, receipt and details at 390 and 1024, en/es, light/dark. Post READY FOR LANE P. After its pass, post READY TO LAND and file the watcher request with its report for owner landing (fiscal).

Land-check:
product: 55-110
tests: 100-200
files:
- apps/till/src/state/till-table-reads.ts
- apps/till/src/screens/table-bill-controls.ts
- apps/till/src/screens/till-table-order-bill-documents.ts
- apps/till/src/screens/till-table-order-screen.ts
- apps/till/src/till-screen-bodies.ts
- apps/till/src/screens/counter-paid-order.ts
- apps/till/src/widgets/table-party-actions.ts
- apps/till/src/screens/found-bill-opening.ts
- apps/till/src/screens/till-ticket-view.ts
- apps/till/src/widgets/ticket-actions.ts
- apps/till/src/screens/till-receipt-full-invoice.ts
- apps/till/src/till-app.ts
- apps/till/src/screens/till-table-order-screen.table-menu.test.ts
- apps/till/src/till-app-bill-payments.test.ts
- apps/server/src/guide/*/table-service.md
- docs/backlog/till.md
- docs/backlog.md
- docs/superpowers/plans/2026-12-21-g-a1261-paid-invoice.md
