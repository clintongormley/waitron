# A2443 · Refund €5 against the invoice the old box issued

Lane L reviewed `1d6622b569` against A2420 draft `89efdcfcae` (`receipts/a2443-fiscal-read.md`). Watcher clearance, 26 December 17:53. Build after A2420 lands on main. The owner lands A2443.

## Reuse search

Take over [A1342’s dish lines](../../backlog/replication-cloud.md#a1342-return-a-stopped-boxs-records-before-reset). The spare copied paid A/1 (€25). Only the old box issued full invoice F/1 or replacement R/1 with fresh line IDs (`record-reissue.ts:133`, `record-replacement.ts:192–202`). Both signed returns omit those rows (`handover-summary.ts:99–121`). Refunds need the chosen invoice’s own lines (`correction-history.ts:241,362`). Never reconstruct them.

**Current design** · Keep the [till Refund window](../../../DESIGN.md#current-drawings) (8 December), [Dashboard closed bill](../../../DESIGN.md#a-closed-bills-money-dashboard) (24 December) and [red line above the buttons](../../../DESIGN.md#refusal-line).

**Pieces used** · Reuse `codeMessage` in both apps and the till’s `refusalText` and `refundFoot`. Keep Money back under way’s Finish wording.

Orders already draws each invoice with its own link in `order-detail-dialog.ts` (DESIGN.md, List rows, 4 December). Use its reissue line for each invoice and credit pair, with the refund target last (watcher, 27 December 02:44).

## One pull request

- [ ] **Refund.** In `return-both-corrected.test.ts`, compare both boxes’ line IDs. Watch the €5 cash preview fail after return, then succeed. Submit twice with the same request. Expect **one €5 refund and one correction leaving €20**. Check the filed NF/1 names F/1 and its customer, or NR/1 names R/1. Check returned IDs on correction lines. Refuse another €25. Keep local issue as control. On A2420’s third box refund against the customer change on NX/1.
- [ ] **Send.** Like A2409’s `paper`, put exact `sale_lines` in line order in one optional JSON text field `sale.lines` on receipts, full invoices and replacements only. Move parsing out of `handover-return.ts` for its 1,000-line cap. Each sale counts once towards 100 top-level rows. Dishes count only towards 256 KiB. If the group exceeds that in a fresh batch, omit dishes of parents outside the record range first (watcher, 27 December 02:50). If still too large, omit all dishes and send the records. Check a third box receives the 130 invoice lines and previews €5.
- [ ] **Receive.** Strip `lines` for sale comparison and insertion. For matching new or held sales check columns, sale ID, parents, deposits and absence of correction links. Insert together, parents first. Keep held rows on replay or omission. For bad lines, differing held rows (test changed cents), missing parent or missing deposit, skip that sale’s lines, log why through `ReturnedRecordsOwner` and answer complete. Check later invoices arrive directly and through another box. Preserve record and payment checks.
- [ ] **Deposit.** In `advancesTakenOff` prefer the current box, then the box taken over last, then earliest issue. Copy a €22 deposit on €71.50. Both boxes finish the bill. After return refund €55 on NS/1. The accountant’s sheet must link A/1 to NS/1, never A/2.
- [ ] **Orders** (watcher, 26 December 19:39). In `orders-detail.ts`, include the other box’s full invoice in the existing list. In `return-both-corrected.test.ts`, after repeated returns check A/1 shows F/1 and NX/1 once each, paid or unpaid. With one issuer show F/1 once. Keep the existing refund choice. Check both pairs in the Dashboard and keep the numbers as links for staff who can inspect invoices.
- [ ] **Refusal.** Map `sale.correction_history_unusable` to `give_back.items_missing` only for a target sale with zero stored lines. Check read, preview and submission. Match till and Dashboard in every staff language. “The items on this receipt or invoice are missing, so the refund cannot be recorded.” Keep today’s message when only a correction lacks lines. Keep other refusals and prior refund blocks. Update the guide in all languages.
- [ ] **Limits.** In `handover-return.test.ts` check 100 lines fit and a 300-line example exceeding 256 KiB still delivers the records. On the server expect the €5 refund to work only for the first. Report maximum bytes, behaviour at the limit, batch count and time with and without dishes in the PR.
- [ ] **Retry.** In `return-records.real.test.ts` lose a signed reply, retry and compare lines and fiscal records. Expect no print or drawer jobs from return. Refund €5 on F/1. Check reprints show dishes and a returned €25 receipt can become a €25 full invoice with unchanged VAT.

**Report limit.** In Lane L’s trial the old box sold and fully refunded a €25 steak after the copy. Returning only sale lines worsened dish and category reports from one steak (€22.73) to two (€45.46). Document this in A1342 and the PR. Lane L’s A2463 brings correction lines and `invoice_corrections` together once `correctedByBothBoxes` and `versionNamedBySql` stop relying on missing lines. Leave credits, bill payments, tips, schema and filing unchanged.

Recheck invoice names, duplicate alerts, VAT totals, the tax-office list, top sellers, category sales, fiscal writes and immutability. Document matching versions and the observed retry after confirmation.

```text
Land-check:
product: 160-300
tests: 300-460
files:
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/returned-lines.ts
- packages/fiscal-verifactu/src/returned-batches.ts
- packages/fiscal-verifactu/src/handover-return.test.ts
- packages/module/src/handover.ts
- apps/server/src/return-records-api.ts
- apps/server/src/return-records.real.test.ts
- apps/server/src/return-both-corrected.test.ts
- apps/server/src/orders-detail.ts
- apps/dashboard/src/api/orders-api.ts
- apps/dashboard/src/widgets/order-detail-dialog.ts
- apps/dashboard/src/widgets/order-detail-dialog.test.ts
- DESIGN.md
- apps/server/src/advance-taken-off.ts
- apps/server/src/advance-taken-off.test.ts
- apps/server/src/give-back-read.ts
- apps/server/src/give-back-api.ts
- apps/server/src/give-back-api.test.ts
- apps/server/src/errors.ts
- apps/till/src/i18n/codes.ts
- apps/till/src/i18n/codes.test.ts
- apps/dashboard/src/i18n/codes.ts
- apps/dashboard/src/i18n/codes.test.ts
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/gl/table-service.md
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-26-i-a2443-return-lines.md
```
