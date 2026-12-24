# A2336 · Count each dish once in Best sellers

## Reuse search

- `rg 'computeTopSellers|billReopenings|saleLineDishes|removedLine'` across reporting, db and server. Extend `packages/reporting/src/top-sellers.ts` before ranking. Keep [A2122](2026-12-20-d-a2122-top-sellers.md) for ordinary corrections. A price rise itself carries quantity 1 (`apps/server/src/bill-reopen-change.ts:734–749`). Lane L’s price-based trial still missed 54 of 240 bills.
- Reuse `@waitron/db`’s `removedLine` on each working line. It drops a removed dish and its extras, while keeping a cancellation that retained the charge. A zero price alone also matches sold menu dishes. `sale_line_dishes` links several portions to one row and extras to their parent dishes. Counting links duplicates portions and misses the menu itself (`order-portions.ts:85–125`, `bill-reopen-change.ts:125–130`).

## Current design

[Reports](../../../DESIGN.md#current-drawings), `option-report-A.png` and [one-of-each round 12](../specs/2026-12-02-one-of-each-ui-design.md#round-12--report-tables-a1815), both owner-approved 2 Dec 2026. Quantity values only.

## Pieces used

Keep `apps/dashboard/src/widgets/top-sellers-table.ts` with `wt-data-table`, `emptyReadMessage`, `../quantity.ts` and `formatMoney`. The daily email uses the same figures through `apps/server/src/daily-sales-figures.ts`.

## Proposed report-only scope for the watcher

Lane L’s script at `000574d9e6`, both readers unchanged, gave 102 wrong counts in 240 bills. Grouping by number of reopening corrections gave 4 wrong of 50 with none, 73 of 154 with one and 25 of 36 with several. Seed 77 bill 45 cancelled free Hake without filing. Counting corrections alone misses it.

On a second baseline run each bill’s closes mapped to one business day and box under rule 2. None had an open edit, voided closing correction, replacement closing correction or cancelled line still in a menu. `removedLine` agreed with the script’s exclusions on all 240, including Hake. This makes zero plausible. Only a run of the changed report can show it.

1. For a closed bill, take the difference between the remaining bill dishes and the original non-advance sale lines, in thousandths by frozen staff name and variant. Use each remaining line’s stored quantity after a partial removal, extras under their own names. Include names missing from the correction. Use `sales.working_order_id` for the sale the report counted. In SQL for each closed row use the document rule of `invoiceReopened` (`apps/server/src/bill-reopen-change.ts:365–393`) from `reopened_version_id` to identify the standing invoice. A restatement holds differences, so subtracting its lines as a whole bill would be wrong.
2. Count completed closes, including those with no correction. When all closes fall on one business day and box, replace only their quantity changes with this difference once at the last close. Use the included closing correction’s reporting day and box, or propose `closed_at` and the original sale’s box when no correction exists. Keep the original day’s sale, existing issue, reversal, node and reissue filters, ordinary refunds and all net cents including divided-menu shares. Sum before ranking. No fiscal, schema, API or screen edits.

## Decision needed before building

For an unsupported invoice target, open edit, voided or excluded closing correction or changes spanning days or boxes, the proposed fallback keeps A2122. **Reopening tomorrow can then change yesterday’s count back to the wrong one after the email went out.** A cancelled dish still in a menu falls outside `removedLine` and stays counted. Confirm those limits and using close time and the original box when nothing files.

At `9c7b195755`, `bill-reopenings.ts:24–42` stores no per-close dishes or issuing box. Regrouping deletes menu rows (`set-menu-regroup.ts:312–359`). A2295 at `d4b5893817` can leave `printed_lines` null (`bill-reopen-close.ts:130–142,521–546`). `ticketLinesFrom` saves customer descriptions without separate staff names or variants (`packages/orders-sales/src/receipt-lines.ts:145–166`). Saving quantities at each close would go beyond a report-only change.

## Checks and size

- [ ] Extend the stale Hake test in `finish-party-discounts.test.ts:305`. Require Soup 1, Hake 0, Daily 0 and Water 1 after replay. In new `reports.best-sellers.test.ts` cover a quiet close followed by a correction, free cancellation, a later open edit and day and box totals under the agreed rule. Keep existing reporting tests for corrections, variants, voids and reissues.
- [ ] Run both server files and reporting’s `src/top-sellers` with `pnpm --filter @waitron/<package> exec vitest run --maxWorkers=2`. In scratch with #6915 and A2295 run Lane L’s `receipts/a2295/best-sellers-random.test.ts.txt` against the baseline. Require final `ZZTALLY` of 240 bills, `newWrong=0` (zero bills disagree with the dishes left, including errors already present), `money=0`. Check two Paellas after removing 25% off. Use the landing gate.

Land-check:
product: 60-110
tests: 75-140
files:
- packages/reporting/src/top-sellers.ts
- apps/server/src/finish-party-discounts.test.ts
- apps/server/src/reports.best-sellers.test.ts
- docs/superpowers/plans/2026-12-24-h-a2336-best-sellers.md
