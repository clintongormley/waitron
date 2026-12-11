# A1949 Discount sheet amount choice

Staff choose Free, % or € from the shared pick-one bar on the Discount sheet. The sheet shows only the kinds their reason allows. A reason with one kind keeps its direct entry or confirmation.

## Current design

- **Discount sheet.** Phones 3 and 4 in `mockups/2026-12-01-sent-dish-sheets/sent-dish-sheets.html` and [sent-dish sheets §3](../specs/2026-12-01-till-sent-dish-sheets-design.md#3-discount-owner-approved-phones-3-and-4) were approved on 1 Dec. The 8 Dec note in §3 and [Choosing one](../../../DESIGN.md#choosing-one) omit unavailable kinds. Use §3’s short labels. The 29 Nov `dt-a`–`dt-e` drawings describe discounts already on a bill.
- **Pick-one bar.** Use `mockups/2026-12-02-tabs-and-switches/option-pickone-A.png` and [one-of-each Round 10](../specs/2026-12-02-one-of-each-ui-design.md), approved 2 Dec. The owner adopted Choosing one on 8 Dec at 14:37. The watcher assigned this row to A1949 on 8 Dec at 20:56 and confirmed it on 10 Dec at 00:42.

## Pieces used

- Use `packages/ui/src/components/wt-segmented-control.ts` for How much and `wt-step-sheet.ts` for the enclosing sheet and its refusal. Keep `wt-choice-tile.ts` for targets and quick amounts, `wt-count-row.ts` for portions, `apps/till/src/widgets/till-amount-entry.ts` for typed amounts and its keypad, and `wt-button.ts` for confirmation. Keep the existing preview facts and money formatting in `apps/till/src/widgets/discount-sheet.ts`.

## Build and check

- Start in `apps/till/src/widgets/discount-sheet.test.ts` with “leaves out the kinds a reason lacks, and opens on its first kind”. Have it open Regular, find the named bar and check the two real radio buttons in order, % checked and € available. Confirm that the old tile row fails the new assertion. Keep the existing one-kind and preview assertions.
- In `apps/till/src/widgets/discount-sheet.ts` render an `equal-width` bar with `data-how-much` from `reasonKinds(reason, target)` when two or more kinds are allowed. Align it with the other rows using their existing inset. Use `hide-label` to name the group without repeating the heading. Keep Free, % and € as the visible and spoken labels. Use manual activation and reselect so arrows move focus and explicit activation uses `#pickKind`, including previewing Free again or refocusing the € field.
- Stop `wt-change` at the sheet. After calling `#pickKind`, set the bar’s value to the sheet’s `kind`, because the bar updates its own value before emitting and the sheet can refuse a pick while busy. Keep the radios enabled so focus can stay on the selected radio during the preview. The enclosing step sheet already marks itself busy and holds clicks. Replace the kind tiles’ busy-property checks with assertions for the sheet’s busy state, the radio’s selection and focus during and after the preview, and an unchanged preview count after a click or Enter during the wait. In the existing test that lifts the sheet’s click hold, activate a different option to check that the bar returns to the sheet’s choice.
- Use the existing `segmentedButton` and `segmentedButtons` helpers to reach the radios in `discount-sheet.test.ts`, `discount-sheet.a11y.test.ts`, `till-app-adjustments.test.ts` and `till-app-counter-adjustments.test.ts`. Keep the amount, preview, confirm and refusal assertions. Run those four files with `pnpm --filter @waitron/till exec vitest run --project chromium` and their paths relative to `apps/till`.
- Compare before and after at 390 px and desktop in light and dark, English and Spanish. Check the shorter row and fit with all shipped labels at 390 px. Include a reason that leaves out Free and one that allows all three. Request Lane P’s review and the owner’s picture approval as required by the queue.

This cut covers the Discount sheet’s kind row. Pay, other Discount sheet controls, discount rules, amounts and approval stay outside it. Estimate about 35 added product lines and 90 added test lines, mostly selector updates.

PR description line cleared by the watcher on 11 Dec at 11:16: “Design rule change: none. DESIGN.md's Choosing one rule (owner, 8 Dec 14:37) already says to use the pick-one bar; the shorter 44 px row is the bar's own height.”
