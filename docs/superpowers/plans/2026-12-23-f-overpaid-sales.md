# Lane F · Overpaid bills in Sales & takings · One read-only PR

## Reuse search

- `git show --stat 74f51ee7ad` (#6787). Reuse `close-of-day.ts` payment holds. Extend `overpaid-bill-alert.ts`, which still warns per bill, even before close.
- `rg 'heldToGiveBack|cashGivenBackForCardPayments|getSalesPeriod' apps packages`. Keep the fixed snapshot in `daily-sales-figures.ts` separate. Display `cash-up.ts`’s refund figure without subtracting it again.

## Current design

- [Simpler bills](../specs/2026-12-02-overpaid-bills-simpler-design.md) §§6, 9, 11, 12.7 (owner, 2 Dec 2026), §13 (20 Dec), reopening amendment (22 Dec).
- [DESIGN](../../../DESIGN.md#current-drawings) excludes `7-sales`. Use `option-report-A` and `option-dates-A` ([rounds 12 and 11](../specs/2026-12-02-one-of-each-ui-design.md), owner, 2 Dec). Get owner approval for the revised drawing before building.

## Pieces used

- Keep `dashboard-sales-screen.ts` headings, muted notes, `wt-date-range-filter.ts`, `first-list-read.ts` and `dashboard-read-notice.ts`. Use `wt-banner.ts` warning above dates and `alert-row.ts` in Alerts with the same `alert-messages.ts` singular/plural count.
- Use `metric-row.ts` under Tender by device and `wt-data-table.ts` in report mode with sortable Bill, Day, numeric Overpaid and bold Total. Reuse `formatBusinessDate` (`date-time.ts`) and `formatMoney` (`money-format.ts`). Omit empty sections.

## One PR · Test each change red, then green

- [ ] **One all-days warning** under `report.view`, gone at zero. Share Find’s Overpaid read from `find-bill-transactions.ts` in `overpaid-bills.ts` (`undecidedCentsSql`, `reopenedBillMoney`). In `alert-sources.test.ts`, `close-of-day-job.test.ts` and `bill-overpaid.test.ts` count each day-closed bill once across payments, including Counter and empty bills. Exclude unclosed bills, pre-restore rows and kept tips. Repricing €40 paid €50 to €45 leaves €5. Preserve excess-refund and undelivered-receipt alerts.
- [ ] **Selected days** in `report-api.ts` daily-close and period. Return global count, selected rows and exact total. Share `readHistoryNodes` scope via `boot.ts`. Keep the original business day through reopening and saved table/bill or Counter names and numbers. In `report-api.overpaid.test.ts`, €10 and €4 on different days give count two outside the range, €14 together, €12 after a completed €2 refund. Check €60 cash for a €50 meal stays €60 that day and a €10 refund clears the balance and reduces cash only the next day.
- [ ] **Sales** via `reporting-api.ts` and `widgets/overpaid-bills.ts`. Test live refresh, singular/plural and empty states in `live-queries.test.ts`, `alerts.test.ts` and `dashboard-sales-screen.test.ts`. Show **Cash refunds for card payments** when present and **Overpaid, not yet settled** with §9 notes. Bold the Find a bill instruction. Omit the receipt claim if any bill lacks one and “rows above” on ranges. Use Refund/Devolver. Update five languages and sales guides. Trim both backlogs.

Independent of 3a-i/ii. No till, payment, close, schema, filing, email or export changes. Claude plan read and watcher clearance before build. Run serially with `--maxWorkers=2`, including unchanged golden huella and inmutabilidad. Two Claude run-it reviews, then fresh review of fixes. Show English/Spanish and a Galician wrap check at 390/1024 in both themes beside the drawing to lane P, then the owner. PR includes `Design rule change:`. Only P edits DESIGN.md. **Owner lands.**

Land-check:
product: 250-400
tests: 200-350
files:
- apps/server/src/overpaid-bill*.ts
- apps/server/src/boot.ts
- apps/server/src/find-bill-transactions*.ts
- apps/server/src/alert-sources.test.ts
- apps/server/src/close-of-day-job.test.ts
- apps/server/src/bill-overpaid.test.ts
- apps/server/src/report-api*.ts
- apps/server/src/guide/*/sales.md
- apps/dashboard/src/api/reporting-api.ts
- apps/dashboard/src/api/live-queries*.ts
- apps/dashboard/src/screens/dashboard-sales-screen*.ts
- apps/dashboard/src/screens/alerts-screen.test.ts
- apps/dashboard/src/widgets/overpaid-bills.ts
- apps/dashboard/src/i18n/alert*.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/sales*.ts
- docs/backlog.md
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-23-f-overpaid-sales.md
