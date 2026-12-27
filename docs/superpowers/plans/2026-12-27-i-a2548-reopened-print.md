## Reuse search · A2548 · Print on an unchanged reopened bill · Lane L reads, owner lands
- `rg 'printsAsFullInvoice|owesInvoiceOriginal|enqueueOriginalReceipt'` found the shared full invoice check and the original queue used by `printClosedBill`.
- Beside `printReopened`, seat Wine box (€25), take €22 on account, call `chooseFullInvoice`, pay €3 cash and reopen. Check Print with no prior job (409 today), with an exhausted job and with a completed original.
- In `owesInvoiceOriginal` use `printsAsFullInvoice(ticket.invoiceType)` for F1, R1 and R4. Trim both correction-only comments. Rerun for 200 and one new job for that invoice, marked as a copy only after completed delivery.
- Scope is the server’s `close-reopened` Print action. Keep the existing layout. The watcher cleared exhausted original retries on 27 December at 23:50 (Lane I questions.md). Reuse the invoice reservation in receipt-print.ts to check for active delivery. Leave till controls and delivery of a separate credit unchanged.

```
Land-check:
product: 2-20
tests: 15-70
files:
- apps/server/src/invoice-delivery-status.ts
- docs/backlog/fiscal.md
- apps/server/src/receipt-print.ts
- apps/server/src/bill-reopen-close.ts
- apps/server/src/reopened-bill-money.test.ts
- docs/developers/conventions-ui.md
- docs/superpowers/plans/2026-12-27-i-a2548-reopened-print.md
```
