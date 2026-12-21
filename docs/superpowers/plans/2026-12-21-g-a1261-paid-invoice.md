# Lane G · A1261 · Full invoice from a paid bill’s ⋮

## Reuse search

- Searched `apps/till/src` for `invoice.full`, `paid-counter-receipt` and `openHistoricalReceipt`. Reuse Counter’s **⋮ → Full invoice → receipt**, then **Make it a full invoice**. Keep Find a bill’s preview, customer, delivery, confirmation and credit plus replacement invoice (`full-invoice-reissue-flow.ts`, `api/full-invoice-reissue-api.ts`). No server or fiscal changes.
- Counter’s `getFindBill` excludes settled table orders (`apps/server/src/find-bill-bills.ts:56–69`). Use Pay’s bill balance for `saleId` and `reissued` (`bill-balance.ts:367–397`). A payment’s sale can belong to an advance.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · [Order §§3, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md), b2 4–6 and b6 14, approved 9 Dec 2026, supersede i/j. Sheet surface m2b, m2e, m3a–f approved 10 Dec.
- [Till §§7.4, 7.12](../specs/2026-11-26-till-handheld-redesign-design.md), q4 and bf approved 26 Nov. [Refund §4](../specs/2026-12-08-one-refund-window-design.md), 7-receipt approved 8 Dec, supersedes bf’s actions.

## Pieces used

- Keep `table-bill-controls.ts` for the picker and heading, `order-bill-sheet.ts` for the sheet and row, `table-party-actions.ts` for the page icon.
- Keep `till-ticket-view.ts`, `ticket-actions.ts` and `till-receipt-full-invoice.ts` for the receipt, actions and refusal. Keep `invoice-details-screen.ts` for fields, delivery and confirmation. Formats and Patterns stay unchanged.


Lane G queue A1261, assigned by the watcher 21 Dec 2026 at 07:08, says “Build that default”. Staff can replace a paid receipt before Finish table without searching for it.

1. Pick a paid bill by title when several share a table. Show **Full invoice** before Receipt copy on either layout with full invoices enabled and take-orders. Use isPaid, receiptAvailable and F2. Exclude cancelled, deferred, abandoned, full and already replaced bills (latestCustomer). Keep open and placed bills’ pre-issue choice and printed unpaid bills’ Pay path.
2. On tap only, read getBillBalance by working order ID in FoundBillOpening. Keep this read out of the order totals. Ignore stale visits, sessions and selections. Report failed reads as elsewhere on the till. Refresh on a missing sale or reissue. Open the receipt with both IDs, returnTo origin and giveBack false. Use the existing bill document dispatch without growing the order screen. Replace the inline Counter handler with one event and one FoundBillOpening method shared by Counter and table.
3. Preserve the table return through issuance and Show full invoice. Refresh on return. Restore the selected paid bill if still shown even without a dedicated Order screen. Keep ordinary address validation and Find a bill returns unchanged.
4. Run pnpm exec vitest run per named file in the app, first seeing the missing action fail. Table-menu tests cover states and order. Bill-payments tests select distinct bills, including one with no payments listed. Test one table reissue on one layout with preview by sale and delivery by order together, no prepayment write and no second offer. Check failure and late reads, Back on both layouts and the Counter and Pay returns below. Rerun Counter payment-window, pay-invoice and full-invoice-reissue-flow tests.
5. Update all four table-service guides and run guide-content.test.ts. Remove A1261 from both backlogs and A803’s reference. Send Lane P menu, receipt and details at 390 and 1024, en/es, light/dark. Post READY TO LAND and file the watcher request with Lane P’s pass for owner landing (fiscal).

## For the owner to see

The watcher cleared this on 21 December at 07:27. Both issuing and Show full invoice keep the receipt’s return destination. From a paid Counter order or a Pay receipt, Back now takes staff where they came from instead of Find a bill.

Land-check:
product: 55-110
tests: 300-450
files:
- apps/till/src/state/till-table-opening.ts
- apps/till/src/screens/found-bill-opening.ts
- apps/till/src/screens/table-bill-controls.ts
- apps/till/src/screens/till-table-order-bill-documents.ts
- apps/till/src/screens/till-table-order-screen.ts
- apps/till/src/till-screen-bodies.ts
- apps/till/src/till-app.ts
- apps/till/src/screens/till-table-order-screen.table-menu.test.ts
- apps/till/src/till-app-bill-payments.test.ts
- apps/server/src/guide/*/table-service.md
- docs/backlog/till.md
- docs/backlog.md
- docs/superpowers/plans/2026-12-21-g-a1261-paid-invoice.md
