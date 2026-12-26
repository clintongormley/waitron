# A2361 · Finish table gives the same refund in any tap order

## Reuse search

On #7166 (`658dc135e2`), `rg` for `previewFinish|expectedRefunds|stillToPay` in apps and packages
found Finish’s preview. Extend it. Keep Reopen’s discounts, `readFinishMoney`, #7166’s Refund
and ordinary bills’ `dishRefund`. Use Cancel’s bill order (`cancel-items.ts:123`) on the box.

**Tick the dishes that did not arrive, in any order.** The box prices what stays, including
discounts that still apply. You give back what the guest paid above that price. If they owe
money, check the selection or go back to the bill. Finish waits. Each bill stands alone.

| Paid | Before on #7166 · order tried | Whole choice, any order | Bill left |
|---|---|---|---|
| €5.50 · €14.00 menu at 75% off | €6.00 Soup and €10.00 Hake both grey, €0.00 | €3.50 | €2.00 Water |
| €22.00 · €20 Special at 75% off, €15 tart, €2 Water | Soup then tart €15.00, reverse €1.00 | €1.00 | €19.00 Sea bass + €2.00 Water |
| €6.75 · (€14 Daily + €5 Sirloin) at 75% off + €2 Water | Sirloin then Soup €0.00, reverse €4.75 | €4.75 | €2.00 Water |
| €22.00 · €20 less €6, €20 less 33.33%, €2 Water, then 25% off | Sea bass after both Soups €5.50, between €10.00, first €6.25 | €6.25 | €21.00 less 25% = €15.75 |
| €14.00 · both Soups and Sirloin held | Opens at €1.00, tap one Soup for €7.00 | All off, €7 owing (verify). Sirloin and one Soup, €7 back | €21 or €7 |

**Owner decision via watcher.** The €14 trial used €20 Special and €19 Daily, €12 and €15 off
the two menus and €2 Water. All unsent dishes off leaves Sea bass €19 + Water €2. Verify
the €7 debt first. The €7 refund kept one Soup charged. Test each Soup separately. As on the
tart bill, I recommend showing the repriced bill, never choosing a Soup to charge for the waiter.

## Current design

- [Taking dishes off a bill](../../../DESIGN.md#current-drawings) c7/c7b/c11 and [One refund window](../specs/2026-12-08-one-refund-window-design.md) O17, §3 row 6b, owner 8 Dec 2026 (spec lines 3–11). Keep 23 Dec plain choices. Lane P draws the change from 25 Dec card amounts to one `bill-total-pair` **Refund** or **Still to pay** figure for owner approval.

## Pieces used

- `packages/ui/src/components/` wt-step-sheet, wt-choice-tile, wt-menu-row, wt-foot-button-bar, wt-button. `apps/till/src/widgets/` bill-total-pair.ts, reason-steps.ts, approval-step.ts, first-read-notice.ts, recovery-refusal.ts. Existing words and `packages/shared/src/money-format.ts`.

## One fiscal PR · owner lands

Build after #7166 lands, Claude review, lane L’s tax read and watcher clearance. Watch each case
fail then pass, one file at a time (`pnpm exec vitest run <file> --maxWorkers=2`).

1. **Server · “Preview, Finish and correction agree”.** In `finish-party-discounts.test.ts` revisit 398, 584, 1083, 1112, 1124 and 1138. Use €10 Hake only in the trial, keeping the €16 default. Check both VAT rates with `waterAt21`. Sort by bill line in preview and Finish. Drop per-dish trials and subset retries. Return one refund or debt. Check free pairs, goodwill and advances on the final set, preserve payment and booking limits and refuse stale amounts without writing.
2. **Till · “Every order reaches the same Refund”.** Open with unsent dishes off. Replace the second lookup with one answer per bill. Ignore late replies. Keep `expectedRefunds`, reason and approval. Disable confirmation while owing, otherwise show Cancel or Cancel and refund with the total. Cover both orders per pair, all six for two Specials, undo, separate bills and failed reads. Update five guides and retire A2361. Lane P owns DESIGN.md separately.

Estimate removing 100–180 product and 100–220 test lines. Additions below.

```
Land-check:
product: 120-210
tests: 320-520
files:
- apps/server/src/finish-party-pricing.ts
- apps/server/src/finish-party-service.ts
- apps/server/src/finish-party-discounts.test.ts
- apps/server/src/finish-party-advances.test.ts
- apps/server/src/finish-party-service.test.ts
- apps/server/src/testing/daily-bill.ts
- apps/server/src/testing/set-menu-spec-fixture.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/screens/finish-table-pricing.ts
- apps/till/src/screens/finish-table.ts
- apps/till/src/widgets/finish-table-dialog.ts
- apps/till/src/widgets/finish-table-dialog.test.ts
- apps/till/src/till-app-parties-closing.test.ts
- apps/server/src/guide/*/table-service.md
- docs/backlog.md
- docs/superpowers/plans/2026-12-26-f-a2361-finish-table.md
```
