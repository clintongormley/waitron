# A2270 · Payment differences after an emergency switch

## Reuse search

- Main `aa2c44a273` · `git show 715ae0013b` (#6812) and `rg 'inspectReturnedPayments|acceptPermission'`. Reuse eligibility, including “completed there, failed here” for matching refund, payment and source IDs. #6812 still requires acceptance here. Keep its separate excess refunds, payout limits and `bill.excess_refund` alert.
- `rg 'retainReturnClashes|readCopiedBills|alertButtons'` · Extend the evidence, report, download and alert flow. Successful batches skip evidence (`return-records-api.ts:116–122`). Batch digests lack figures. Read differences separately because `copied-bills-report.ts:80–84` selects only marked or answered bills.

## What you see

The new box keeps its figures and finishes the return without anyone pressing Accept (owner, K queue A2270, 22 Dec 17:25, “Yes, list it (Recommended)”). The watcher cleared the wording and row order in K questions at 20:14.

“The boxes recorded different payments after a switch.” **Go to Handover intervals** opens **Handover intervals → Bills from before a switch or restore → Payment differences**. The page says “The new box kept its own figures.”

| Invoice | Old box | New box |
| --- | --- | --- |
| A/1042 | Office box · Cash €20.00 · Tip €2.00 | Bar box · Card €20.00 |
| A/1043 | Office box · Card · Refund €5.00 · Refund completed | Bar box · Card · Refund €5.00 · Refund failed |

Per watcher 20:58, show each box’s recorded date and time in grey below its figures. Keep the bills table above this subsection. **Mark handled** clears the incident from the bell and leaves the rows in the report and download.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · `2026-12-02-report-tables/option-report-A.png`, one-of-each rounds 11–12, approved 2 Dec. Reports scroll within the card on phones.
- Alerts as on main (no dedicated frame or spec, 7 Dec rule), `2026-12-07-phone-rows/` right halves, approved 7 Dec. Retire the Servers proposal. Lane P reviews both drawings before the watcher shows the owner. Wait for the owner's visual approval.

## Pieces used

- `copied-bills-list.ts` keeps Refresh, Download, `dashboard-read-notice.ts` and `wt-form-actions.ts` errors. Reuse `wt-data-table.ts` including empty states, `order-detail-dialog.ts` payment words, `money-format.ts` and `date-time.ts`.
- `alert-row.ts`, `alert-format.ts`, `wt-button.ts` and `handover-report-warning.ts` supply the row, time, button and report link.

## One PR · tests first

Pending watcher decision after review. Local rows stay behind on a later switch. Proposed alternative awaiting clearance: save the report fields with venue data. The estimates below cover the local option.

- [ ] `handover-return.test.ts` · In `handover-return.ts`, ignore completion and lookup times alone on the same completed refund. Match completed cash by sale, submission and fingerprint before insertion and at final comparison. Neither gets a row. Never merge separate card refunds by request (`tender-refund-sends.ts:566`).
- [ ] Match the emergency switch, sender’s sale and original fiscal records. Import compatible payments and distinct refunds, even above the payment or tip. Within the existing eligibility check, resolve only rejected payment groups and conflicting stored entries, including separate settlements for equal sums. Keep the stopped box’s existing return status (restricted-page.ts) for unresolved cases. Never auto-settle mismatched originals, forwarded records, linked captures or returned working orders, unfinished incoming refunds, or local refunds outside the completed and matching failed cases (handover-return.ts:301–323). Keep pending recovery. Check whether a failed local card refund still offers a fresh refund after the other box completed it. Check sales and VAT unchanged. Issue no payment or refund.
- [ ] `return-records.real.test.ts`, `return-records.test.ts` · Pass resolved cases through `handover-summary.ts` to the receiver. Keep `checkedReturn`, signed receipts and whole-inventory confirmation. Remove both `return-clashes` routes, signed decisions, permission hook and restart wording. No Servers controls.
- [ ] After saving venue data, retain both sides in `return-clash-evidence` before replying, including successful batches. Deduplicate by switch and disputed payment group or refund. Test failed save and retry, lost reply, restart and a mixed return still awaiting other records. Read saved figures after closure even if the sender leaves. Reuse the receiver’s local `node.db` without a migration.
- [ ] `report-api.copied-bills.test.ts`, `copied-bills-workbook.test.ts` · Wire that read in `boot.ts`. Use `readInvoiceNumbers` and interval box names. Share only display fields with the list and a separate worksheet, one row per case, numeric amounts. Keep `report.view` and `report.export` separate.
- [ ] `copied-bills-list.test.ts`, `dashboard-app.handover-intervals.test.ts` · Closed receipt, zero copied bills, download and one event linking report viewers to the rows. Test Mark handled removes it from the bell while both the report and spreadsheet still show the differences. Test a retry does not reopen it. Update five languages and both A1342 entries. Inspect English and Spanish at 390/1440, light and dark.

Run changed suites, `guide-content`, `alert-codes`, `errors-reachable`, `product-file-size` and unedited `write-path.e2e` and `inmutabilidad`. Lane P checks the result. Owner lands. Land-check counts additions. Expect roughly 400 product and 400 test lines removed, no generated files.

Land-check:
product: 235-335
tests: 155-245
files:
- packages/fiscal-verifactu/src/handover-return*.ts
- packages/fiscal-verifactu/src/handover-summary*.ts
- packages/fiscal-verifactu/src/returned-invoices.test.ts
- packages/module/src/handover.ts
- packages/module/src/index.ts
- packages/handover/src/envelope*.ts
- packages/shared/src/handover-envelope-types.ts
- packages/db/src/activity-kinds.ts
- apps/server/src/return-records*.ts
- apps/server/src/return-clash-acceptance.ts
- apps/server/src/return-payment-differences.ts
- apps/server/src/returned-corrective-names.test.ts
- apps/server/src/boot.returned-invoices.test.ts
- apps/server/src/reset-order-duty.test.ts
- apps/server/src/replaced-reset-check.test.ts
- apps/server/src/restricted-page*.ts
- apps/server/src/i18n/restricted-page*.ts
- apps/server/src/boot.ts
- apps/server/src/errors.ts
- apps/server/src/report-api.ts
- apps/server/src/report-api.copied-bills.test.ts
- apps/server/src/copied-bills-*.ts
- apps/server/src/i18n/copied-bills-report.ts
- apps/server/src/guide/*/servers.md
- apps/server/test/peer-route-inventory.ts
- apps/dashboard/src/api/reporting-api.ts
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/dashboard-app.handover-intervals.test.ts
- apps/dashboard/src/screens/handover-intervals-screen*.ts
- apps/dashboard/src/widgets/copied-bills-list*.ts
- apps/dashboard/src/widgets/alert-format*.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/handover-intervals*.ts
- scripts/peer-route-inventory.test.ts
- scripts/ongoing-alert-codes.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-22-k-a2270-payment-clashes.md
