# A2562 · After an emergency switch, count the old box’s day-close receipt in opening-day VAT

## Reuse search

- `git diff main d9ccc1cded -- packages/reporting/src/business-day.ts docs/backlog/replication-cloud.md` — **Stack on #7619.** It adds returned corrections to `saleInTradingWindow` and records Lane L’s 30.00 filed, 0.00 shown. The receipt still misses the direct order join.
- `git grep -n -E 'working_order_id: null|returnedSaleBills|bill_reopenings' d9ccc1cded -- packages/fiscal-verifactu/src/handover-return.ts` — the receiver clears the sale’s order ID and links only bills it holds. Corrections can share that link.

## Tests first

Build on #7619 at d9ccc1cded, checking its changes again if it moves. The watcher cleared the fallback on 28 December at 05:33 and the correction at 10:52.

1. In `old-box-sold.test.ts`, seat and serve the 30.00 table before copying (Lane L’s D2), then in a second case after copying. Run the old box’s day close. As in D2, set the test clock to the close time before calling `returnedTo(now, old)` twice and restore it after the test. Check 30.00 filed with `standInAgency`. Compare venue VAT by rate. The new box should count one sale on opening day with the copy, on issue day without it, zero on the other day and 30.00 over both.
2. In `business-day.test.ts`, cover a link without a trusted opening and a later staff refund. In #7619’s “on no day” case, count 22.00 less the 1.10 automatic correction on Tuesday (20.90), then the separate Wednesday refund of 2.20 (18.70 over both days). Link the staff receipt as well as its correction to the copied bill. A linked day-close correction of a staff receipt must still follow #7619’s rule, once.
3. Run each file in its package with `pnpm exec vitest run --maxWorkers=2 src/<filename>`. Expect the missing gross (0.00 instead of 30.00) before the fix. Rerun both to green.

## Reporting only

In `saleInTradingWindow`, select `business_day_close` originals with null order and correction IDs. Start at `working_orders_trusted_opened_at_idx`, cross join through `returned_sale_bills_working_order_idx` to the sale. For originals without a trusted link use `sales_issued_idx` and exclude any with a trusted link. The fallback can cross a period boundary. A calendar supply date alone does not give the opening time.

VAT, counts, voids, category sales and Top sellers share this rule. Remove the exclusion for returned originals in the correction query. Their automatic corrections count on the receipt’s issue day. Keep the remaining date and count limits in the backlog. Cash can count on a different day (`cash-up.ts`, COUNTED_AT). No cash, screen, filing, schema or return changes. Lane L reviews the build. The owner lands it.

```
Land-check:
product: 12-28
tests: 55-110
files:
- docs/superpowers/plans/2026-12-28-a2562-returned-day-vat.md
- packages/reporting/src/business-day.ts
- packages/reporting/src/business-day.test.ts
- apps/server/src/old-box-sold.test.ts
- docs/backlog/replication-cloud.md
```
