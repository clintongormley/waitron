# A2270 · Payment differences after an emergency switch

**Venue reset required.** Add append-only `handover_payment_differences` to `venue.db` and rebuild core’s starting migration (watcher 21:04). Lead the PR with the reset and [incompatible earlier backups](../../developers/conventions-data.md#a-schema-change-rebuilds-the-sets-one-starting-migration).

The new box keeps its figures, finishes the return and lists differences for the accountant without individual acceptance (owner via watcher, K questions, 22 Dec 17:25, “Yes, list it (Recommended)”).

## Reuse search

`rg 'matchingActivation|inspectReturnedPayments|readCopiedBills'` · Reuse activation and eligibility checks. Batch digests lack figures (`schema/handover/return-batches.ts:7–14`). Read differences separately since `copied-bills-report.ts:80–84` selects only marked or answered bills.

## Current design

Use the [Report A and phone row drawings](../../../DESIGN.md#current-drawings) approved 2 and 7 Dec respectively, and the existing bell on main.

“The boxes recorded different payments after a switch.” **Go to Handover intervals** opens **Bills from before a switch or restore → Payment differences** below the bills. “The new box kept its own figures.”

| Invoice | Old box | New box |
| --- | --- | --- |
| A/1042 | Office box · Cash €20.00 · Tip €2.00 | Bar box · Card €20.00 |
| A/1043 | Office box · Card · Refund €5.00 · Refund completed | Bar box · Card · Refund €5.00 · Refund failed |

**Pieces used** · `copied-bills-list.ts`, `wt-data-table.ts`, `money-format.ts`, `date-time.ts`, `alert-row.ts`, `alert-format.ts`, `wt-button.ts` and `handover-report-warning.ts`. Old box always first (watcher 21:09), each date and time in grey below its figures. Phone drawings measured at both ends pin Invoice (`pinned: "start"`) beside 200px box columns. Lane P cleared the phone drawings for the owner at 22:12. **Owner’s visual approval pending.**

## One PR · tests first

- [ ] **Storage** · Key by activation and sale (foreign keys) plus disputed payment group or refund. Save only methods, amounts and tips in cents, outcomes and times for both sides. Register with `appendOnly` (ledger), the manifest and `HANDOVER_TABLES`. Run `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Test keys and refused edits/deletes in `schema/handover/migrations.test.ts`, identical, changed and missing copies in `backup-verification.test.ts`.
- [ ] **Rules** · `handover-return.test.ts` · Ignore completion and lookup times alone on the same completed refund. Match completed cash by sale, submission and fingerprint before insertion and at final comparison. Neither gets a row. Never merge cards by request. Import compatible payments and distinct refunds even above payment or tip. Two distinct €6 refunds against €10 both count as money already paid. Keep payout limits and `bill.excess_refund`.
- [ ] **Eligibility** · Pass the matched emergency activation through `handover-summary.ts`. In `handover-return.ts` resolve only rejected groups or conflicting entries, including distinct equal settlements, on matching sender sales and fiscal records. Exclude forwarded records, linked captures, returned orders and unfinished refunds except local failures matching incoming completions by refund, tender and source IDs. Without a matching emergency activation, settle nothing and write no difference. Preserve pending recovery.
- [ ] **Return** · In `return-records-api.ts` inspect before receipt changes the figures. Give eligible differences to `return-payment-differences.ts` and save rows with the returned records in one venue transaction. Keep `checkedReturn`, signed receipts and whole-inventory confirmation. Remove both `return-clashes` routes, the acceptance envelope, signed batch retention, `acceptPermission`, manual `accepted` input and restart instructions. Leave old local events alone. In `return-records.test.ts` and `return-records.real.test.ts` check mixed batches retain resolved rows while unresolved records wait, lost replies and restarts never duplicate rows, sales and VAT stay unchanged and no money moves. Keep the refusal on the same tender for a failed copy bearing the emergency source ID (`tender-refund-reservation.test.ts:774–810`).
- [ ] **Report** · Use `readInvoiceNumbers` and interval box names. Verify both outcomes and times after another switch or restore with zero copied bills. One row per case, separate sheet, numeric amounts, separate `report.export` permission (`report-api.copied-bills.test.ts`, `copied-bills-workbook.test.ts`).
- [ ] **Alert** · Only fresh inserts call `recordIncidentOnce`. Link one open event through `CORE_ALERTS` for `report.view`. **Mark handled** clears the bell, preserves report and spreadsheet and survives replay. Test navigation, fixed Invoice and the next column visible at the edge (`dashboard-app.handover-intervals.test.ts`, `copied-bills-list.test.ts`). Update five languages, permission help and both A1342 entries. Servers guides explain that after a confirmed wipe only report fields remain for the comparison, without provider references or the signed batch. For unresolved clashes the stopped box shows an unconfirmed return and offers the data download. The automatic loop stops (`return-records.ts:387`).

Run changed suites including `append-only-triggers` and `alert-codes`, plus `classification-complete`, `schema-conformance`, `schema-constraints`, `append-only-migration-sets`, `composition`, `behavioural-triggers`, `starting-migrations`, `guide-content`, `errors-reachable`, `product-file-size` and unchanged `write-path.e2e` and `inmutabilidad`. Lane P checks English/Spanish at 390/1440px in both themes. Owner lands.

Handwritten additions below exclude **95–125 generated lines** (batch table precedent, `git show --numstat 524fffc938`, 88) and roughly 400 product and 400 test deletions.

Land-check:
product: 360-510
tests: 310-470
files:
- packages/db/src/schema/handover/payment-differences.ts
- packages/db/src/schema/handover/index.ts
- packages/db/src/schema/handover/migrations.test.ts
- packages/db/src/index.ts
- packages/db/src/classification*.ts
- packages/db/src/alerts*.ts
- packages/db/src/activity-kinds.ts
- packages/migrations/migrations.manifest.json
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- scripts/migration-baseline-epoch.json
- packages/handover/src/tables.ts
- packages/handover/src/backup-verification*.ts
- packages/handover/src/envelope*.ts
- packages/fiscal-verifactu/src/handover-return*.ts
- packages/fiscal-verifactu/src/handover-summary*.ts
- packages/fiscal-verifactu/src/returned-invoices.test.ts
- packages/module/src/handover.ts
- packages/module/src/index.ts
- packages/shared/src/handover-envelope-types.ts
- apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts
- apps/server/src/backup-verification-target.test.ts
- apps/server/src/return-records*.ts
- apps/server/src/return-clash-acceptance.ts
- apps/server/src/return-payment-differences.ts
- apps/server/src/returned-corrective-names.test.ts
- apps/server/src/boot.returned-invoices.test.ts
- apps/server/src/reset-order-duty.test.ts
- apps/server/src/replaced-reset-check.test.ts
- apps/server/src/restricted-page*.ts
- apps/server/src/i18n/restricted-page.ts
- apps/server/src/errors.ts
- apps/server/src/alerts-api.test.ts
- apps/server/src/report-api.ts
- apps/server/src/report-api.copied-bills.test.ts
- apps/server/src/copied-bills-*.ts
- apps/server/src/i18n/copied-bills-report.ts
- apps/server/src/guide/*/servers.md
- apps/server/test/peer-route-inventory.ts
- apps/dashboard/src/api/reporting-api.ts
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/dashboard-app.handover-intervals.test.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/screens/handover-intervals-screen*.ts
- apps/dashboard/src/widgets/copied-bills-list*.ts
- apps/dashboard/src/widgets/alert-format*.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/handover-intervals*.ts
- apps/dashboard/src/i18n/strings/users-and-access-roles*.ts
- scripts/append-only-triggers.test.ts
- scripts/peer-route-inventory.test.ts
- scripts/alert-codes.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-22-k-a2270-payment-clashes.md
