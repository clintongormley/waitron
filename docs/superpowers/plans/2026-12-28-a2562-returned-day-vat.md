# A2562 · After an emergency switch, count the old box’s day-close receipt in issue-day VAT

> 2026-12-28: replaced by A2458. A returned receipt now counts in the daily report on the day it comes back.

## Reuse search

- `git diff main d9ccc1cded -- packages/reporting/src/business-day.ts docs/backlog/replication-cloud.md` — **Reuse #7619.** It adds returned corrections to `saleInTradingWindow` and records Lane L’s 30.00 filed, 0.00 shown. The receipt still misses the direct order join.
- `git grep -n -E 'working_order_id: null|returnedSaleBills|bill_reopenings' d9ccc1cded -- packages/fiscal-verifactu/src/handover-return.ts` — the receiver clears the sale’s order ID and links only bills it holds. Corrections can share that link.

## Tests first

#7619 landed at b787c35bba. On 28 December the watcher cleared the correction at 10:52 and replaced the opening-day rule with issue day only at 11:21. A copied bill should not move a returned receipt into an earlier, finished report.

1. In `old-box-sold.test.ts`, seat and serve the 30.00 table before copying (Lane L’s D2), then in a second case after copying. Run the old box’s day close. As in D2, set the test clock to the close time before calling `returnedTo(now, old)` twice and restore it after the test. Check 30.00 filed with `standInAgency`. Compare venue VAT by rate. The new box should count one sale on issue day with or without the copy, zero on opening day and 30.00 over both.
2. In `business-day.test.ts`, cover a link without a trusted opening and a later staff refund. In #7619’s “on no day” case, count 22.00 less the 1.10 automatic correction on Tuesday (20.90), then the separate Wednesday refund of 2.20 (18.70 over both days). Link the staff receipt as well as its correction to the copied bill. A linked day-close correction of a staff receipt must still follow #7619’s rule, once.
3. Run each file in its package with `pnpm exec vitest run --maxWorkers=2 src/<filename>`. Check the split bill and combine the query with A2458 to catch counting on both days. Rerun both to green.

## Reporting only

In `saleInTradingWindow`, select `business_day_close` originals with null order and correction IDs. Use the existing sales issue index. Both parts of a split bill issued together count on that day. If the receipt returns after that day ends, the finished figures can still change (A2458).

VAT, counts, voids, category sales and Top sellers share this rule. Remove the exclusion for returned originals in the correction query. Their automatic corrections count on the receipt’s issue day. Keep the remaining date and count limits in the backlog. Cash can count on a different day (`cash-up.ts`, COUNTED_AT). No cash, screen, filing, schema or return changes. Lane L reviews the build. The owner lands it.

```
Land-check:
product: 7-12
tests: 55-110
files:
- docs/superpowers/plans/2026-12-28-a2562-returned-day-vat.md
- packages/reporting/src/business-day.ts
- packages/reporting/src/business-day.test.ts
- apps/server/src/old-box-sold.test.ts
- packages/reporting/src/daily-close.ts
- docs/backlog/fiscal.md
- docs/backlog/replication-cloud.md
```
