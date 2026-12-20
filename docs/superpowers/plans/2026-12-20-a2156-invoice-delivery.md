# A2156 · Show and resend a billed full invoice from a refund or correction

## Reuse search

Read at `61f95850d7`. The request is in `docs/backlog.md:691` and `docs/backlog/printers.md:212`.

- `rg 'openHistoricalReceipt|openInvoice|refund-original'` found one shared opener. Only sale refunds offer Original (`till-refund-acknowledgment.ts:140`). Only bill acknowledgments carry the bill ID (`tender-refund-types.ts:47–55`). The refund row has both IDs (`find-bill-transactions.ts:169–175,256–257`).
- `rg 'getTransactionReceipt|ticketDeliveryTarget'` led to `payments-api.ts:220`. The receipt omits the bill ID. Reuse `ticket-delivery.ts` and `till-document-delivery.ts` for status, Email and Print through `/api/sales/:id` (`till-sale-receipt-routes.ts:76,217,256`). Leave Dashboard’s management routes alone. Transaction delivery refuses billed sales (`transaction-receipt-api.ts:101–102`), triggering repeat reads.

## Current design

- `DESIGN.md:2182–2186` → Current drawings → After payment. `till/be`, `bf` and till redesign §§7.12–7.13 listed as approved in DESIGN.md:2182–2186; no owner quote found. Use `7-receipt` from `2026-12-08-one-refund-window-design.md` §4 for actions, approved 8 Dec, superseding `bf`’s actions.

## Pieces used

- Keep `till-refund-acknowledgment.ts` for amounts, time and Original, `till-receipt-screen.ts` and `till-receipt-preview.ts` for the panel, number, tables and footer, and `../widgets/ticket-actions.ts` for rows.
- Keep `till-ticket-view.ts` for status and buttons, `till-receipt-screen.ts` for refusals, `../widgets/invoice-email-dialog.ts` for the address and `print-again-sheet.ts` for printer choice. Formats and Patterns stay unchanged.

## Which document is sent (watcher clearance, 20 December at 22:27)

Use the same delivery for every full invoice opening because Find a bill already passes the bill ID for that sale’s row (found-bill-opening.ts:192–201). A never-reopened bill sends its own full invoice. After reopening, regardless of where staff opened the invoice, the bill can send the latest version and accompanying documents even though the ticket shows the original (`receipt-version.ts:28–34,69–109`). A details correction can then appear in both the panel and the correction retry line. Changing which documents a bill sends or combining the controls is outside this proposal.

## One pull request

Keep till-app.ts growth below 27 lines (7,168 of 7,195 at planning).

- [ ] First add **Refund Original shows billed F1 delivery and sends Email and Print** in `till-app-find-bill.test.ts`. Return the bill ID in the receipt fixture. Click Original with distinct refund, sale and bill IDs. Watch transaction reads fail the bill assertions. Check the sent email on screen, then separately email a copy and use `printAgain` for A4. Expect `getReceiptPrintStatus` and `getInvoiceDeliveries` before and after each action, `requestEmailDelivery` and `requestPrintDelivery` with bill ID, address or printer and fresh key.
- [ ] In `transaction-receipt-api.test.ts` add **Receipt names only its own bill**. Compare `testing/full-invoice-give-back.ts`’s `fullInvoice` with `seedReissuedReceipt`. Watch the billed F1 fail for missing ID. The reissue must omit it even with one related bill. Keep `sale.not_found` on billed transaction delivery.
- [ ] In `transaction-receipt.ts` extract a read returning the ticket and the sale’s own `workingOrderId`. Keep `readTransactionReceipt` returning just the ticket. After zone checks, include the ID when the sale owns a bill in `GET /api/transactions/:saleId/receipt`. Declare it optional on `TransactionReceipt`. Verify the test passes.
- [ ] Add **Money back under way opens the billed F1** in `till-app-refund.test.ts` and **Corrected details keep bill delivery and separate corrective retry** in `till-app-customer-change.test.ts`. Start each without a bill ID and return it on the original F1 read. Watch the bill read assertions fail. Keep retry by corrective sale ID. In `customer-change.test.ts` reuse the details change at line 1150 with and without reopening and check the sale IDs saved in invoiceDeliveries after sending through the bill.
- [ ] In `found-bill-opening.ts` after `openHistoricalReceipt` checks the visit, use the returned ID only for a missing ID on a full invoice (`deliversAsFullInvoice`). Apply this to every full invoice opening (watcher, 20 December at 23:42). Check a row without an ID and verify Refund Original makes no bill print read for a simplified receipt. The shared opener already reads the receipt. Pass it to both `showTicket` and invoice history. Customer moves and Make it a full invoice open new sales without inheriting a bill. Preserve receipt copies by sale, Back, permissions, retries and fiscal behaviour.
- [ ] Use `pnpm exec vitest run` per app for each step. Rerun all five plus `full-invoice-reissue-flow.test.ts` and `till-app.document-printer-choice.test.ts`. Remove only delivery backlog text, rename both A4 headings and update the link. Rebase if #5873 lands first. Request owner landing through the watcher.

Land-check:
product: 30-90
tests: 250-400
files:
- apps/server/src/transaction-receipt.ts
- apps/server/src/transaction-receipt-api.ts
- apps/server/src/transaction-receipt-api.test.ts
- apps/server/src/customer-change.test.ts
- apps/till/src/till-app.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/screens/found-bill-opening.ts
- apps/till/src/till-app-find-bill.test.ts
- apps/till/src/till-app-refund.test.ts
- apps/till/src/till-app-customer-change.test.ts
- docs/backlog.md
- docs/backlog/printers.md
- docs/superpowers/plans/2026-12-20-a2156-invoice-delivery.md
