# A2420 · Return both invoices and the old box’s later sales

**26 December, 19:51 update.** The watcher cleared the plan at 08:04 and the reset at 19:09. At 19:51 the watcher cleared the reopening check in the same reset. Rebuild core with that check. The limits below replace the estimates in the original plan. Keep a linked credit and invoice together within one batch or refuse the oversized pair. Test VAT after each batch and compare the old box’s reprints with the returned copies. Lane P passed the alert on `d6eca476a4` and waived another read for its Galician wording correction. The owner decides whether to land.

**Build held · one fiscal PR · owner lands.** Lane L reviewed changes since `a9e2a8bbb6`, including the schema rule (`~/waitron-campaign-l/receipts/a2420/plan-read-2.md`). Wait for watcher clearance and both A2409 PRs on main. Queue the core starting database reset after A2409. First PR line “Reset test venues. Earlier backups cannot be restored.”

## Reuse search

Likely rare, unmeasured. Both boxes must act on the same document across a gap in the copy. Lane L reproduced all four cases (`~/waitron-campaign-l/receipts/a2420/plan-read.md`). Return all records and links unchanged. Preserve chain checks, delivery evidence and queued filings. The return files, cancels and refunds nothing.

**One rule for every reader and filing action.** `git grep` for `sale_reissues`, `credits_sale_id` and `repeats_sale_id` found readers in core, reporting and server. `git show 2a3c0de9e9:packages/core/src/correction-target.ts` found the existing order. Share A2409’s `newestVersionFirst` in `@waitron/db`’s `standingDocumentId` for each original and action. At return, prefer the serving box’s document, then the one from the last box taken over. The choice stays NX/1 if the old box comes back in charge under its own ID. Use the same choice for the replacement in `copied-row-dishes.ts` and the invoice named in `record-reissue.ts`’s “already a full invoice” refusal. Core’s `correctionTargetsFor` routes either invoice through the original for refunds, Change customer, full invoices and reopening. The other invoice adds nothing and is never a target. Count actual refunds on both sides in `correctivesOf`.

List each document once in Find a bill and the tax office list. Keep filed references on reprints. **Repeat this two-box table in the PR. Refund targets are provisional.** The old box issued F/1. The serving box issued NX/1 and holds its dish lines.

| Case | List and refund | Filed in L’s examples | VAT and workbook proposal |
| --- | --- | --- | --- |
| Two full invoices | Search either number. Receipt A/1, F/1 and NX/1 share one balance and correct NX/1. | 25 − 25 + 25 − 25 + 25 | 22.73 + 2.27 once |
| Refund 5 on F/1 and 20 on NX/1 | Nothing left to refund | F/1 shows 20, NX/1 shows 5 | 0.00 |
| Both change customer on F/1 | F/2 and NX/1 keep their customers. All three lead to NX/1. | Two credits and two invoices of 25 | 22.73 + 2.27 once |
| Both replace refused A/1 | Only A/1 offers refunds, correcting the serving box’s replacement. | Two replacements of 25 = 50 | 22.73 + 2.27 once |
| Both reissue a refused correction | Zero each in Find a bill and workbook. Refund 3 against NR/1, leaving 17. | Tax office list shows 20 each | 18.18 + 1.82 before refund |

## Tests first · estimated product/test lines

- **Choice 80/150.** Reverse fixed box IDs. Match Orders’ invoice, credit and customer. With two boxes, rename from F/1 then refund 5.00 under NX/1’s updated name. Reopen and close. Test identical and different customer changes. With a third box serving, choose the second box’s NX/1. Change customer succeeds but the 5.00 refund fails with `sale.correction_history_unusable`.
- **Deposits and VAT 55/120.** Use the rule in all five deposit readers below and `record-customer-reissue.ts`. On 71.50 deduct 22 once, issue the final 49.50 receipt, check 65 + 6.50 VAT. Pay before return too and reprint with one deduction. In `vat-movements.ts` fix the replacement join and both date moves. Move 25 once from December to 15 November, one workbook receipt row. Remove obsolete uniqueness claims.
- **Database and return 95/235.** Land both parts above with this change. Append `node_id` to `sales_one_{credit,replacement,repeat}_uq`, retaining filters. On `sales`, refuse a second credit, replacement or repeat of the same document by another box unless that box was taken over and has not come back in charge. Test all three refusals on the serving box after return and on an unrelated box. Make `sale_reissues_original_key` lookup only. Keep credit and invoice unique. In `sale_reissues_check_pair` allow another link of either kind only for a stored credit and invoice from the same taken-over box with no prior link for that original from that box. Apply `sales_customer_correction_insert`’s takeover test throughout. **Disclose in PR** that only triggers refuse unrelated boxes and startup skips these checks. Preserve append-only triggers. Test same box, unrelated box, return to power and earlier rows in one insert. Catch and test the exact trigger refusal in `handover-return.ts` (incomplete batch) and `record-reissue.ts` (already reissued).
- **Alert 50/65.** Reuse A2409’s takeover precheck, payment check, `bill.corrected_twice` and `recordIncidentOnce`. One alert per returned non-standing document, counting a linked pair by invoice. “Two boxes issued F/1 and NX/1 for A/1.” Only **Mark handled** closes it. Test all three numbers, retry, no revival and one issuer. Five languages, lane P reads.
- **Current design** — Alerts and bell, `DESIGN.md:1431–1432`, owner 13 December.
- **Pieces used** — `alert-row.ts`, `alert-format.ts`, `formatInvoiceNumber`.

Extend `return-both-corrected.test.ts` across the table. Stop between credit and invoice, check VAT still counts one sale, resume and retry. Compare every filed field, submissions, later sales and totals. [Rebuild core and run migration checks](../../developers/conventions-data.md#a-schema-change-rebuilds-the-sets-one-starting-migration) plus unchanged `write-path.e2e.test.ts` and `inmutabilidad.test.ts`.

**Limit for backlog and PR** — Returned documents lack dish lines. In L’s second read (§2), when only the old box issued F/1 or replaced A/1, the serving box refused every refund (`sale.correction_history_unusable`), even before any correction. With NX/1 alone a 5.00 refund worked. In L’s first read (§9), the serving box also refused to reprint the old box’s correction of its own full invoice or refund it further.

**Adviser · question 15 in both languages, without delaying return.** Which invoice stands in each case? Must we cancel one full invoice, and which? If the agency has 50 for a 25 meal, do we declare 25 and how do we cancel the extra replacement? After refunding 5 and 20, is anything still owed?

Original estimate 280/570. Ask the watcher before exceeding 430/800, naming what could be omitted. Report generated baseline, metadata and epoch separately and together in the PR.

```
Land-check:
product: 250-430
tests: 510-800
files:
- docs/superpowers/plans/2026-12-26-i-a2420-return-invoices.md
- packages/fiscal-verifactu/src/returned-issues.ts
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/handover-return.test.ts
- packages/orders-sales/src/invoice-typing.ts
- apps/server/src/tax-office-list.ts
- packages/db/src/schema/sale*.ts
- packages/db/src/trigger-refusals.ts
- packages/db/src/correctives-of.ts
- packages/db/src/index.ts
- packages/db/src/standing-document.ts
- packages/db/triggers/core.sql
- packages/db/drizzle/**
- scripts/migration-baseline-epoch.json
- scripts/schema-constraints.test.ts
- scripts/behavioural-triggers.test.ts
- scripts/corrective-sums.test.ts
- packages/core/src/correction-target*.ts
- packages/core/src/record-reissue.ts
- packages/core/src/record-reissue.test.ts
- packages/core/src/record-customer-reissue.ts
- packages/reporting/src/vat-movements*.ts
- apps/server/src/latest-version-sql.ts
- apps/server/src/newest-customer.ts
- apps/server/src/orders-detail.ts
- apps/server/src/copied-row-dishes.ts
- apps/server/src/find-bill-bills.ts
- apps/server/src/accountant-export.ts
- apps/server/src/customer-change.ts
- apps/server/src/bill-advances.ts
- apps/server/src/receipt-adjustments.ts
- apps/server/src/advance-taken-off.ts
- apps/server/src/booking-advance-left.ts
- apps/server/src/deferred-payment-export.ts
- apps/server/src/taken-over-correction.ts
- apps/server/src/bill-refund-alerts.ts
- apps/server/src/errors.ts
- apps/server/src/return-both-corrected.test.ts
- apps/server/src/testing/taken-over.ts
- apps/dashboard/src/i18n/alert*.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/compliance/2026-11-19-adviser-meeting.md
```
