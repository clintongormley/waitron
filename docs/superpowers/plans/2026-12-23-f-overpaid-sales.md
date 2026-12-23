# Lane F · Overpaid bills in Sales & takings · One read-only PR

## Reuse search

- `git show --stat 74f51ee7ad` (#6787). Reuse `close-of-day.ts` payment holds. Extend `overpaid-bill-alert.ts`, which still warns per bill, even before close.
- `rg 'heldToGiveBack|cashGivenBackForCardPayments|getSalesPeriod' apps packages`. Replace the unused snapshot from `daily-sales-figures.ts` with current balances. Display `cash-up.ts`’s refund figure without subtracting it again.

## Current design

- [Simpler bills](../specs/2026-12-02-overpaid-bills-simpler-design.md) §§6, 9, 11, 12.7 (owner, 2 Dec 2026), §13 (20 Dec), reopening amendment (22 Dec).
- Use `7-sales` (§12.7) and the shared `option-report-A` and `option-dates-A` patterns (2 Dec). [DESIGN](../../../DESIGN.md#current-drawings) excludes the frame at line 2533. The watcher clarified on 23 Dec at 01:58 in Lane F questions, “build from that, no new drawing”. Lane P compares the pictures before owner review.

## Pieces used

- Keep `dashboard-sales-screen.ts` headings, muted notes, `wt-date-range-filter.ts`, `first-list-read.ts` and `dashboard-read-notice.ts`. Use `wt-banner.ts` warning above dates and `alert-row.ts` in Alerts with the same `alert-messages.ts` singular/plural count.
- Use `metric-row.ts` under Tender by device and `wt-data-table.ts` in report mode with sortable Bill, Day, numeric Overpaid and bold Total. Reuse `formatBusinessDate` (`dashboard-kit/src/date-format.ts`) and `formatMoney` (`money-format.ts`). Omit empty sections.

## One PR · Test each change red, then green

- [x] **One warning.** Extract the held-payment part of `find-bill-transactions.ts` into `overpaid-bills.ts`. Start with distinct bills with received payments holding money. Count only positive balances from `undecidedCentsSql` or `reopenedBillMoney`, regardless of sale source. Exclude pre-restore bills only on Dashboard. In `alert-sources.test.ts`, `close-of-day-job.test.ts` and `bill-overpaid.test.ts` cover split payments, empty bills, Counter, tips, never-closed bills and reopening €40 paid €50 at €45 (€5 remains through closing again). Replace `bill.refund_due_open` and `bill.refund_due_issued` with one ongoing `bill.overpaid` under `report.view`, dated from the earliest outstanding close. Check one, two, then none. Preserve unrelated warnings.
- [x] **Dashboard arrivals** (watcher, 23 Dec 02:08). Keep the ongoing warning until settlement. Compare the summary’s `params.billIds` in this tab only. Test A → A+B → B → C gives 0/1/0/1 pop-ups. The server step above supplies the IDs alongside the count. Keep IDs out of the message.
- [x] **Selected days.** In `report-api.ts` return the venue count, rows and total for daily close and periods. Use the original business day from `trusted_opened_at` even after later issue, saved table/bill or Counter names and numbers. Replace snapshot checks in `report-api.overpaid.test.ts` and `report-api.tender-refunds.test.ts`. €10 and €4 across days give count two even outside the range, €14 together and €12 after a €2 refund. Extend the €60/€50 case to show the row clears while only next-day cash falls.
- [x] Refresh both Sales reads and Alerts in `live-queries.ts` on changes to bill_payments, refunds, working_orders, working_order_lines, bill_kept_tips and bill_reopenings.
- [x] **Sales** via `reporting-api.ts` and `widgets/overpaid-bills.ts`. Test live refresh, singular/plural and empty states in `live-queries.test.ts`, `alerts.test.ts` and `dashboard-sales-screen.test.ts`. Show **Cash refunds for card payments** on single days when present and **Overpaid, not yet settled** with §9 notes. Bold the Find a bill instruction. Omit the receipt claim if any bill lacks one and “rows above” on ranges. Use Refund/Devolver. Update five languages and sales guides. Trim both backlogs.

Independent of 3a-i/ii. No till, payment, close, schema, filing, email or export changes. Claude plan read and watcher clearance before build. Run serially with `--maxWorkers=2`, including unchanged golden huella and inmutabilidad. Two Claude run-it reviews, then fresh review of fixes. Show English/Spanish and a Galician wrap check at 390/1024 in both themes beside the drawing to lane P, then the owner. PR includes `Design rule change:`. Only P edits DESIGN.md. **Owner lands.**

Land-check:
product: 250-400
tests: 200-350
files:
- apps/server/src/overpaid-bill*.ts
- apps/server/src/daily-sales-figures.ts
- apps/server/src/find-bill-transactions*.ts
- apps/server/src/alert-sources.test.ts
- apps/server/src/close-of-day-job.test.ts
- apps/server/src/bill-overpaid.test.ts
- apps/server/src/bill-payment-rows.ts
- apps/server/src/report-api*.ts
- apps/server/src/guide/*/sales.md
- apps/dashboard/src/state/alert-arrivals*.ts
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
