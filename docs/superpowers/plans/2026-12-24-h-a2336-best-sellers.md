# A2336 · Count each dish once in Best sellers

## Reuse search

- `rg 'computeTopSellers|billReopenings|saleLineDishes|removedLine'` across reporting, db and server. Extend `packages/reporting/src/top-sellers.ts` before ranking. Keep [A2122](2026-12-20-d-a2122-top-sellers.md) for ordinary corrections. A price rise itself carries quantity 1 (`apps/server/src/bill-reopen-change.ts:734–749`). Lane L’s price-based trial still missed 54 of 240 bills.
- Reuse `@waitron/db`’s `removedLine` on each working line. It drops a removed dish and its extras, while keeping a cancellation that retained the charge. A zero price alone also matches sold menu dishes. `sale_line_dishes` links several portions to one row and extras to their parent dishes. Counting links duplicates portions and misses the menu itself (`order-portions.ts:85–125`, `bill-reopen-change.ts:125–130`).

## Current design

[Reports](../../../DESIGN.md#current-drawings), `option-report-A.png` and [one-of-each round 12](../specs/2026-12-02-one-of-each-ui-design.md#round-12--report-tables-a1815), both owner-approved 2 Dec 2026. Quantity values only.

## Pieces used

Keep `apps/dashboard/src/widgets/top-sellers-table.ts` with `wt-data-table`, `emptyReadMessage`, `../quantity.ts` and `formatMoney`. The daily email uses the same figures through `apps/server/src/daily-sales-figures.ts`.

## What the report can count

1. Keep the original sale on its own day and box. For one completed reopening, replace **only its correction’s quantities** with the remaining `working_order_lines` minus the original non-advance `sale_lines`. Sum each side in thousandths by frozen staff name and variant. Include names absent from the correction. Finish table subtracts one Hake and one Daily and adds no Soup. Removing 25% off two Paellas adds zero.
2. Link the original by `sales.working_order_id` and the closing sale by `bill_reopenings.corrective_sale_id`. Read the bill’s history before filtering. Several corrections can share one difference if all changes belong to one business day and box and none was voided. Apply it once there. Keep `issuedSalesClause`, `reversedSalesClause` and `nodeScopeClause` from `business-day.ts`, including automatic close timing. Preserve net cents, divided-menu shares, give-backs, replacements, reissues and void signs. Combine before `limit`. No fiscal, schema, API or screen changes.

## Missing history

At `9c7b195755`, `bill_reopenings` stores the prior document and optional correction, without the dishes at close (`packages/db/src/schema/bill-reopenings.ts:24–42`). Regrouping deletes menu rows (`set-menu-regroup.ts:312–359`). Portion events record moves and cancellations only for bound lines (`order-portions.ts:281–308`).

A2295 at `d4b5893817` can leave `printed_lines` null even after a correction (`bill-reopen-close.ts:130–142,521–546`). `ticketLinesFrom` saves customer descriptions without separate staff names or variants (`packages/orders-sales/src/receipt-lines.ts:145–166`).

**Take the gap to the watcher before 3-i-a.** What’s missing is a reliable count by staff name and variant at each close, plus a box for changes that file nothing. Today’s rows cannot establish intermediate counts across days, boxes or an unfinished edit. For those cases keep the existing invoice calculation, with its known limits, pending watcher clearance. Moving the difference to the latest close rewrites earlier reports. Switching methods for wider ranges breaks agreement with daily totals.

## Checks and size for one report-only PR

- [ ] First extend the stale Hake case in `finish-party-discounts.test.ts:305`. Reproduce Soup 2, Hake 1, then require 1 and 0 after replay. In `reports.best-sellers.test.ts` use the existing server bill fixtures for a later-day close and an open edit. In scratch with #6915 use A2295’s `correctedBills` for “remove 25% off two Paellas, then cancel one”. For two edits on one day and box require combined 1, unchanged net and no live edit leaking into a past day.
- [ ] Run both server files and reporting’s `src/top-sellers` with `pnpm --filter @waitron/<package> exec vitest run --maxWorkers=2`. In a `mktemp -d` checkout run Lane L’s `~/waitron-campaign-l/receipts/a2295/best-sellers-random.test.ts.txt` with A2295’s fixture and the baseline as `top-sellers-old.ts`. Require `ZZTALLY` to show 240 bills, `newWrong=0`, `money=0`. That single-box comparison cannot prove the daily split. Use the landing gate after both checks pass.

Land-check:
product: 60-110
tests: 75-140
files:
- packages/reporting/src/top-sellers.ts
- apps/server/src/finish-party-discounts.test.ts
- apps/server/src/reports.best-sellers.test.ts
- docs/superpowers/plans/2026-12-24-h-a2336-best-sellers.md
