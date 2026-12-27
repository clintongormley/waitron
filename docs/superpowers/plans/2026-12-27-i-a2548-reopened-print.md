## Reuse search · A2548 · Print a reopened bill · Lane L reads the plan, the owner lands
- `rg 'printsAsFullInvoice|owesInvoiceOriginal|enqueueOriginalReceipt'` found the F1/R1/R4 check and the original queue used by `printClosedBill`.
- First add “prints the original full invoice on reopening” beside `printReopened`. Reopen €25 unchanged with €22 on account and no print job for the €3 F1.
- Confirm Print returns 409 (`invoice_delivery.receipt_invalid`), then replace the R1/R4 check in `owesInvoiceOriginal` with `printsAsFullInvoice(ticket.invoiceType)`.
- Rerun for 200 and exactly one queued job with `receiptCopy: false` for that F1. Keep marked copies after completed delivery, retries and layout unchanged.

```
Land-check:
product: 2-5
tests: 12-25
files:
- apps/server/src/bill-reopen-close.ts
- apps/server/src/reopened-bill-money.test.ts
- docs/superpowers/plans/2026-12-27-i-a2548-reopened-print.md
```
