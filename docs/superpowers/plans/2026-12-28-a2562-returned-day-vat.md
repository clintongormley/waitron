# A2562 · After an emergency switch, count the old box’s day-close receipt in opening-day VAT

## Reuse search

- `git diff main d9ccc1cded -- packages/reporting/src/business-day.ts docs/backlog/replication-cloud.md` — **Stack on #7619.** It adds returned corrections to `saleInTradingWindow` and records Lane L’s 30.00 filed, 0.00 shown. The receipt still misses the direct order join.
- `git grep -n -E 'working_order_id: null|returnedSaleBills|bill_reopenings' d9ccc1cded -- packages/fiscal-verifactu/src/handover-return.ts` — the receiver clears the sale’s order ID and links only bills it holds. Corrections can share that link.

## Tests first

1. `old-box-sold.test.ts` · “counts the returned receipt once on opening day” (Lane L, D2). Use `table` and `serveSent` for Octopus and Croquettes **before** `takeOverOnCopy`. Run the old box’s `dayClose` next day, then `returnedTo(now, old)` twice. Check 30.00 with `standInAgency`. Match both boxes’ venue-wide `computeDailyClose` VAT by rate, one sale at 30.00 gross on opening day, zero next day, 30.00 across both.
2. `business-day.test.ts` · “only the linked original follows the opening day”. Open Monday, issue Tuesday. Expect 22.00 Monday only, zero both days without the order or trusted time. A linked day-close correction of a Tuesday staff receipt on a Monday bill counts Tuesday only.
3. Run each file in its package with `pnpm exec vitest run --maxWorkers=2 src/<filename>`. See 0.00 instead of 30.00 and 22.00 respectively. Rerun both to green.

## Reporting only

In `business-day.ts`, select orders by `trusted_opened_at`. Join through `returned_sale_bills` to `business_day_close` sales with `corrects_sale_id is null`. VAT, counts, voids, category sales and Top sellers share this rule. Keep #7619’s correction dates and remove its now stale comment about receipts never counting. No screen, filing, schema or return changes.

**Watcher** — A sale’s optional supply_day is a calendar date (record-sale.ts), insufficient to infer the opening time across a cutover. Without a trusted copied opening, leave the receipt undated. Narrow A2562 in `replication-cloud.md` to that gap and the still omitted day-close correction of a returned day-close receipt. Lane L reviews the build. The owner lands it.

```
Land-check:
product: 6-16
tests: 45-95
files:
- docs/superpowers/plans/2026-12-28-a2562-returned-day-vat.md
- packages/reporting/src/business-day.ts
- packages/reporting/src/business-day.test.ts
- apps/server/src/old-box-sold.test.ts
- docs/backlog/replication-cloud.md
```
