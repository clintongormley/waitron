# A1949 Discount sheet amount choice

Staff choose Free, % or € from the shared pick-one bar on the Discount sheet. The sheet shows only the kinds their reason allows. A reason with one kind keeps its direct entry or confirmation.

## Current design

- **Discount sheet.** Phones 3 and 4 in `mockups/2026-12-01-sent-dish-sheets/sent-dish-sheets.html` and [sent-dish sheets §3](../specs/2026-12-01-till-sent-dish-sheets-design.md#3-discount-owner-approved-phones-3-and-4) were approved on 1 Dec. The 8 Dec note in §3 and [Choosing one](../../../DESIGN.md#choosing-one) omit unavailable kinds. Use §3’s short labels. The 29 Nov `dt-a`–`dt-e` drawings describe discounts already on a bill.
- **Pick-one bar.** Use `mockups/2026-12-02-tabs-and-switches/option-pickone-A.png` and [one-of-each Round 10](../specs/2026-12-02-one-of-each-ui-design.md), approved 2 Dec. The owner adopted Choosing one on 8 Dec at 14:37. The watcher assigned this row to A1949 on 8 Dec at 20:56 and confirmed it on 10 Dec at 00:42.

## Pieces used

- Use `packages/ui/src/components/wt-segmented-control.ts` for How much and `wt-step-sheet.ts` for the enclosing sheet and its refusal. Keep `wt-choice-tile.ts` for targets and quick amounts, `wt-count-row.ts` for portions, `apps/till/src/widgets/till-amount-entry.ts` for typed amounts and its keypad, and `wt-button.ts` for confirmation. Keep the existing preview facts and money formatting in `apps/till/src/widgets/discount-sheet.ts`.

## Build and check

- Start in `apps/till/src/widgets/discount-sheet.test.ts` with “leaves out the kinds a reason lacks, and opens on its first kind”. Have it open Regular, find the named bar and check the two real radio buttons in order, % checked and € available. Confirm that the old tile row fails the new assertion. Keep the existing one-kind and preview assertions.
- In `apps/till/src/widgets/discount-sheet.ts` render the stock bar from `reasonKinds(reason, target)` when two or more kinds are allowed. Keep How much as the accessible name and give the % and € buttons the existing localized Percentage off and Amount off names. Use manual activation and reselect so arrow keys move focus and explicit activation uses the existing `#pickKind` flow, including a repeated Free preview or focus on a repeated € choice. Keep the sheet’s busy focus and refusal behavior. Exercise a busy click and keyboard activation to check that the choice and preview count hold.
- Update selectors for the real bar buttons in `discount-sheet.test.ts`, `discount-sheet.a11y.test.ts`, `till-app-adjustments.test.ts` and `till-app-counter-adjustments.test.ts`. Retain each amount, preview, confirm and refusal assertion. Run those four Chromium files with `pnpm --filter @waitron/till exec vitest run --project chromium` and their repo-relative-to-Till paths.
- Compare before and after at 390 px and desktop in light and dark, English and Spanish. Check fit with the other shipped labels at 390 px. Include a reason that leaves out Free and one that allows all three. Request Lane P’s review and the owner’s approval before landing.

This cut covers the Discount sheet’s kind row. Pay, other Discount sheet controls, discount rules, amounts and approval stay outside it. Estimate about 35 added product lines and 90 added test lines, mostly selector updates.
