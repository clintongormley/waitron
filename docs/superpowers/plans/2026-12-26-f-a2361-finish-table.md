# A2361 · Finish table gives the same refund in any tap order

## Reuse search

On #7166 (`658dc135e2`), `rg` for `previewFinish|expectedRefunds|stillToPay` in apps and packages
found Finish’s preview. Extend it. Keep Reopen’s discounts, `readFinishMoney`, #7166’s Refund
and ordinary bills’ `dishRefund`. Cancel’s bill order (`cancel-items.ts:123`) alone misses held Soup.

**Tick what comes off in any order.** Show one figure per bill after each change. Owing money
blocks Finish, never a dish. No other bill’s refund covers it. Once answered, keep **Cancel**
at zero and **Cancel and refund** with the total, subject to reason, note and approval.

| Paid | Before on #7166 · order tried | Refund in every order | Bill left |
|---|---|---|---|
| €5.50 · €14.00 menu at 75% off | €6.00 Soup and €10.00 Hake both grey, €0.00 | €3.50 | €2.00 Water |
| €22.00 · Special at 75% off | Soup then tart €15.00, reverse €1.00 | €1.00 | €19.00 Sea bass + €2.00 Water |
| €6.75 · Daily at 75% off | Sirloin then Soup €0.00, reverse €4.75 | €4.75 | €2.00 Water |
| €22.00 · two Specials | Sea bass after both Soups €5.50, between €10.00, first €6.25 | €6.25 | €21.00 less 25% = €15.75 |
| €14.00 · both Soups and Sirloin held | Opens at €1.00, tap one Soup for €7.00 | €7.00 for Sirloin + one Soup | €7.00 |

**Decision for the watcher.** Open with all unsent dishes off. On the €14 bill the remaining
Sea bass (€19) and Water (€2) suggest **€7 still to pay**. Verify that figure first. The trial
showed **€7 back** only with one Soup still charged. I recommend showing the debt and blocking
Finish until the bill balances, never choosing a Soup to charge for the waiter. Test both
choices against the corrected bill and check that refusing Finish writes nothing.

## Current design

- [Taking dishes off a bill](../../../DESIGN.md#current-drawings) c7/c7b/c11 and [One refund window](../specs/2026-12-08-one-refund-window-design.md) O17, §3 row 6b, owner 8 Dec 2026. Keep 23 Dec plain choices. Lane P draws the change from 25 Dec card amounts to one **Refund** or **Still to pay** figure for owner approval.

## Pieces used

- `packages/ui/src/components/` wt-step-sheet, wt-choice-tile, wt-menu-row, wt-foot-button-bar, wt-button. `apps/till/src/widgets/` bill-total-pair.ts, reason-steps.ts, approval-step.ts, first-read-notice.ts, recovery-refusal.ts. Existing words and `packages/shared/src/money-format.ts`.

## One fiscal PR · owner lands

Build after #7166 lands, Claude review, lane L’s tax read and watcher clearance. Watch each case
fail then pass, one file at a time (`pnpm exec vitest run <file> --maxWorkers=2`).

1. **Server · “Preview, Finish and correction agree”.** Recreate the five bills in `finish-party-discounts.test.ts`. Price the whole choice in bill order. Show any shortfall without dropping dishes or trying subsets. Recheck linked free dishes and price the final set together. Return ordered dish IDs and refund or debt. Keep booking, prior refund and stale amount checks.
2. **Till · “Every order reaches the same Refund” and “Undo held Soup”.** Start with every unsent dish off. Replace the second lookup with one answer per bill. Ignore late replies and submit the quoted order with `expectedRefunds` (`finish-party-service.ts:285–316`). Cover both orders per pair, all six for two Specials, separate bills, free dishes and failed reads. Update five guides and retire A2361.

```
Land-check:
product: 120-210
tests: 320-520
files:
- apps/server/src/finish-party-pricing.ts
- apps/server/src/finish-party-discounts.test.ts
- apps/server/src/finish-party-advances.test.ts
- apps/server/src/finish-party-service.test.ts
- apps/server/src/testing/daily-bill.ts
- apps/server/src/testing/set-menu-spec-fixture.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/screens/finish-table-pricing.ts
- apps/till/src/widgets/finish-table-dialog.ts
- apps/till/src/widgets/finish-table-dialog.test.ts
- apps/till/src/till-app-parties-closing.test.ts
- apps/server/src/guide/*/table-service.md
- docs/backlog.md
- docs/superpowers/plans/2026-12-26-f-a2361-finish-table.md
```
