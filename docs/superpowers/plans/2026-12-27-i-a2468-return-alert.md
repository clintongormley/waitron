# A2468 · One warning about money missing after an emergency switch

## Reuse search

- `rg -n 'A1342|bill payments' docs/backlog{.md,/replication-cloud.md}` and `rg -n 'selectedRecords|makeReturnedBatches' packages/fiscal-verifactu/src/handover-return.ts`. Read payments independently of invoices to include unprinted Counter orders.
- `rg -n 'returned_payment_conflict|alertButtonTemplates|sendBatches' apps packages`. Reuse #7482’s signed return and warning. Preserve pending refunds. Leave the part 2 branch and receipts untouched.

**Current design** · [Alerts, List rows](../../../DESIGN.md#list-rows) (13–14 Dec, #6733). One warning in the bell, phone list and wide table.

**Pieces used** · `dashboard-alert-row`, `wt-data-table`, `formatMoney`, `formatAlertTime`, **Go to Orders**. Reuse P’s “took” and “refunded” from `fix/i-a2468-part-paid`, Orders’ Cash/Card/Counter and `business_day.conflicts_more`. Ask P only for missing words.

## Lane I · Watcher, 27 Dec 10:30

- [ ] **Sender · “250 payments leave later invoices intact”.** Sign one optional list alongside the old box’s last invoice batch, even an empty one. Include received cash/card on unfinished orders, advances via `bill_advances` and completed refunds via payment or tender. Send event and order IDs, receipt or order number, table from `readReceiptOrder`, direction, cents, method and time. Keep batches, confirmation and retries unchanged.
- [ ] **Receiver · “Missing money survives replay”.** On emergency return only, validate and exclude IDs already received, refunded or handled here. Merge remaining IDs into one `bill.returned_payment_conflict` in `incidents.params` without a sale ID. **Mark handled** clears all lines together. Test €30 printed, €13 Counter, €5 refunded and R11’s €10 of €20 even when its advance receipt arrived. Assert no money moves or attaches.
- [ ] **Dashboard · “Only held orders open”** checks each line’s button with and without permission. **“Missing money in six languages”** checks amounts and “and N more”. Replace parts 2–3 in both A1342 entries. Add two sentences in each guide naming **Pay → Cash / Other card machine** and **Refund** beside the payment, avoiding a second charge or refund.

**Feasibility gaps** · Bound the signed request to 512 KiB (`return-records-api.ts:52`). Cut details first, retaining IDs to count missing lines here. If even IDs overflow, an exact count is unknown. Flag this and any growth beyond the estimates below (translations excluded) before building. #7480’s `SOLD_BY_BOTH` matches by order ID. Verify the €25 Counter pair and cite it in the PR or tell L and the watcher. One Claude run-it review, then L, then the owner.

**Watcher update, 27 Dec 12:09** · Include held amounts and ended bills outside the invoice return. Skip and log unreadable entries individually. Reserve space for details. Name advances by receipt and leave them out of Pay. The pop-up shows only the heading. Append entries only until handled. Test copied payments, a planned switch and overflow. The watcher cleared 220 product lines apart from translations and 230 test lines.

**Watcher update, 27 Dec 15:41** · Warn even when the first box returns directly to the third after two emergency switches. Keep planned moves quiet. List unfinished card payments and refunds separately in the same alert, using lane P’s words for the unknown result. Move no money. Lane L checks both cases. The new limits below replace the earlier estimates.

```text
Land-check:
product: 110-370
tests: 140-460
files:
- apps/dashboard/src/widgets/alert-toast.ts
- packages/db/src/schema/incidents.ts
- scripts/alert-codes.test.ts
- apps/server/src/return-records.ts
- apps/server/src/return-records-api.ts
- apps/server/src/return-money-alert.ts
- apps/server/src/receipt-order.ts
- apps/server/src/overpaid-bills.ts
- apps/server/src/return-waiting-refund.test.ts
- packages/fiscal-verifactu/src/errors.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/alerts.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/dashboard/src/widgets/alert-format.ts
- apps/dashboard/src/widgets/alert-row.ts
- apps/dashboard/src/widgets/alert-row.test.ts
- apps/server/src/advance-corrections.test.ts
- apps/server/src/bill-overpaid.test.ts
- apps/server/src/close-of-day.reopened.test.ts
- apps/dashboard/src/screens/alerts-screen.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/server/src/guide/*/servers.md
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-27-i-a2468-return-alert.md
```
