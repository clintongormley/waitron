# A2270 · Payment differences after an emergency switch

**PR 2 requires a venue reset.** Add append-only `handover_payment_differences` to `venue.db` and rebuild core’s starting migration (watcher 21:04). Lead the PR with the reset and [incompatible earlier backups](../../developers/conventions-data.md#a-schema-change-rebuilds-the-sets-one-starting-migration).

The new box keeps its figures, finishes the return and lists differences for the accountant without individual acceptance (owner via watcher, K questions, 22 Dec 17:25, “Yes, list it (Recommended)”).

## Reuse search

`rg 'matchingActivation|inspectReturnedPayments|readCopiedBills'` · Reuse activation and eligibility checks. Batch digests lack figures (`schema/handover/return-batches.ts:7–14`). Read differences separately since `copied-bills-report.ts:80–84` selects only marked or answered bills.

## Current design

Use the [Report A and phone row drawings](../../../DESIGN.md#current-drawings) approved 2 and 7 Dec respectively, and the existing bell on main.

“The boxes recorded different payments after a switch.” **View payment differences** opens **Bills from before a switch or restore → Payment differences** below the bills. _(2026-12-27, A2469: not raised, or ended, for a bill both boxes sold while both sales stand, which has its own alert.)_

| Invoice | Old box | New box |
| --- | --- | --- |
| A/1042 | Office box · Cash €20.00 · Tip €2.00 | Bar box · Card €20.00 |
| A/1043 | Office box · Card · Refund €5.00 · Refund completed | Bar box · Card · Refund €5.00 · Refund failed |

**Pieces used** · `copied-bills-list.ts`, `wt-data-table.ts`, `money-format.ts`, `date-time.ts`, `alert-row.ts`, `alert-format.ts`, `wt-button.ts` and `handover-report-warning.ts`. Old box always first (watcher 21:09), each date and time in grey below its figures. Phone drawings measured at both ends pin Invoice (`pinned: "start"`) beside 200px box columns. Lane P cleared the phone drawings for the owner at 22:12. Owner approved with two changes via watcher 22:37, 22 Dec. Use Lane K’s receipts/a2270/revised/{second,phone}/drawings without the sentence about keeping figures.

Design rule change: Omit an empty Payment differences section including its heading. Pin Invoice with the divider only on overflow. Use 200px columns only on phones. Add the approved table and bell to Dashboard drawings. The alert names the destination table instead of “Go to” plus the page name.

## PR 1 · Refund rules without a reset

Watcher cleared this split at 22:23 on 22 Dec. The owner lands both PRs.

- [ ] **Rules** · `handover-return.test.ts` · Ignore completion and lookup times alone on the same completed refund. Match completed cash by sale, submission and fingerprint before insertion and at final comparison. PR 1 counts one cash refund even with two drawer requests and gives no warning. Never merge cards by request. Import compatible payments and distinct refunds even above payment or tip. Two distinct €6 refunds against €10 both count as money already paid. Keep payout limits and `bill.excess_refund`.

Land-check:
product: 25-65
tests: 30-65
files:
- packages/fiscal-verifactu/src/handover-return*.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-22-k-a2270-payment-clashes.md

## PR 2 · Settle and list differences

- [ ] **Storage** · Key by activation and sale (foreign keys) plus disputed payment group or refund. Save only methods, amounts and tips in cents, outcomes and times for both sides. Register with `appendOnly` (ledger), the manifest and `HANDOVER_TABLES`. Run `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Add the table to the existing append-only trigger test. Test keys in `schema/handover/migrations.test.ts`, identical, changed and missing copies in `backup-verification.test.ts`.
- [ ] **Eligibility** · Pass the matched emergency activation through `handover-summary.ts`. In `handover-return.ts` resolve only rejected groups or conflicting entries, including distinct equal settlements, on matching sender sales and fiscal records. Exclude forwarded records, linked captures, returned orders and unfinished refunds except local failures matching incoming completions by refund, tender and source IDs. Without a matching emergency activation, settle nothing and write no difference. Preserve pending recovery.
- [ ] **Return** · In `return-records-api.ts` inspect after storing the sale and invoice record but before inserting payments. Test completion on the first send. Include refunds on rejected payments in the same report row without importing them. Show “No payment” when that side has none. Give eligible differences to `return-payment-differences.ts` and save rows with the returned records in one venue transaction. Keep `checkedReturn`, signed receipts and whole-inventory confirmation. Remove both `return-clashes` routes, the acceptance envelope, signed batch retention, `acceptPermission`, manual `accepted` input and restart instructions. Leave old local events alone. In `return-records.test.ts` and `return-records.real.test.ts` check mixed batches retain resolved rows while unresolved records wait, lost replies and restarts never duplicate rows, sales and VAT stay unchanged and no money moves. Keep the refusal on the same tender for a failed copy bearing the emergency source ID (`tender-refund-reservation.test.ts:774–810`).
- [ ] **Report** · Exclude compatible later refunds, such as a separate refund on the new box after receipt. When both boxes recorded a drawer request (both `refunds.drawer_opened_at` values set) for one cash request, list each box’s refund and time with no new words, counting one refund (watcher 23:25). Test both cases. Use `readInvoiceNumbers` and interval box names. Verify both outcomes and times after another switch or restore with zero copied bills. One row per case, separate sheet, numeric amounts, separate `report.export` permission (`report-api.copied-bills.test.ts`, `copied-bills-workbook.test.ts`).
- [ ] **Alert** · Only fresh inserts call `recordIncidentOnce`. Link one open event through `CORE_ALERTS` for `report.view`. **Mark handled** clears the bell, preserves report and spreadsheet and survives replay. Test navigation, fixed Invoice and the next column visible at the edge (`dashboard-app.handover-intervals.test.ts`, `copied-bills-list.test.ts`). Update five languages, permission help and both A1342 entries. Servers guides explain that after a confirmed wipe only report fields remain for the comparison, without provider references or the signed batch. For unresolved clashes the stopped box shows an unconfirmed return and offers the data download. The automatic loop stops (`return-records.ts:387`).

Run changed suites including `append-only-triggers` and `alert-codes`, plus `classification-complete`, `schema-conformance`, `schema-constraints`, `append-only-migration-sets`, `composition`, `behavioural-triggers`, `starting-migrations`, `guide-content`, `errors-reachable`, `product-file-size` and unchanged `write-path.e2e` and `inmutabilidad`. Lane P checks English/Spanish at 390/1440px in both themes. Owner lands.

Measured on 23 December against cac2b7c317. The additions below exclude 108 generated lines and documentation. The branch removes 592 product lines, 458 test lines, two test support lines and four generated lines.

Lane P passed cdd9b4a172 on 23 December. The watcher cleared the fixed comparison exception at 03:14. After switching the phone width to the shared spacing token, all 30 report and alert pictures matched the passed images byte for byte. Other changes cover tests, guides and documentation.

Land-check:
product: 698-698
tests: 738-738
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
- apps/server/src/alerts.test.ts
- apps/server/src/i18n/restricted-page.test.ts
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
- scripts/dashboard-table-customisation.test.ts
- docs/developers/design-system.md
- scripts/append-only-triggers.test.ts
- scripts/peer-route-inventory.test.ts
- scripts/alert-codes.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-22-k-a2270-payment-clashes.md

## Review decisions, 23 December

The watcher cleared a simpler first-send check at 01:38 in Lane K’s questions. Compare the sale’s record IDs with the IDs that passed the collision checks. Write the records in filing order in the same transaction. This covers a sale, a second sale and a correction of the first sale in one batch.

Two settlements with no payment on either side finish silently. A local failed refund unrelated to the incoming refund still prevents automatic settlement, as does a return to a third box with no matching emergency switch.

At 01:49 the watcher cleared one retry after storing the batch’s sales if the payments didn’t cover the sale. A credit can precede payment. If coverage still fails with no payment or settlement here, the return stays incomplete. Report a repeated cash refund with two drawer requests even alongside an unrelated failed or pending refund.
