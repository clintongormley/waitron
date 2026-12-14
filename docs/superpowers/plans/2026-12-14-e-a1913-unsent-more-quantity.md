# A1913 · Extra quantities on an unsent dish’s More sheet

## Reuse search

- `rg -n 'dishFacts\(|kitchenExtraLabel|orderExtraLabel' apps/till/src/widgets` found the shared
  facts in `sent-dish-sheet.ts` and the format already used on draft rows and on the sent sheet.
  Use `kitchenExtraLabel` inside the shared facts. The parked dish already has each extra’s count
  in `SelectedExtra.quantity` (`state/working-order-lines.ts`).
- `rg -n 'basketSavedRowMore|data-unsent-more' apps/till/src/widgets` found the existing Counter
  entry point and `basket.unsent-more-sheet.test.ts`. Reuse the sheet and its browser fixture.

## Current design and pieces used

- [Current drawings](../../../DESIGN.md#current-drawings) names b4/7–9 and
  [A1984 §4](../specs/2026-12-09-phone-order-screen-quieter-design.md#4-tapping-a-dish-one-sheet-new-or-sent),
  approved 9 Dec 2026, over the earlier sent-dish phone 1. The till’s sheet surface follows the
  10 Dec drawings. [Quantities and weights](../../../DESIGN.md#quantities-and-weights) applies
  the owner’s 7 Dec shared form to the extra’s label. The owner wrote “"2 x Croqueta" and this
  should be a shared component used everywhere” at 12:18 in `desk/done/20261207-1148-p-a1906-quantity-times.md`.
- `unsent-row-more.ts` continues to use `wt-row-actions`, `wt-icon` and `wt-menu-row`.
  `dishFacts` keeps `wt-dish-facts` for the heading, price, options, note and allergen icons.
  `dish-format.ts` supplies the extra label through the existing `kitchenExtraLabel`.

## Build and check

Staff opening More on a parked Counter dish see `2 × Cheese` for two extras per dish. A single
extra reads `Cheese`. This cut changes that label on the unsent sheet. Items Pay, recorded details,
the bill-lines fallback list, the sent Counter basket rows and paper stay in the backlog.

1. In `apps/till/src/widgets/basket.unsent-more-sheet.test.ts`, check `2 × Cheese` on a folded saved
   row of two dishes. Give the fixture two `portionLineIds`, one stored dish line each and two
   cheeses on each dish’s stored extra line, as in `state/counter-portion-rows.ts`. Check the
   single-extra label in the existing allergen case and keep its assertions. Run
   `pnpm --filter @waitron/till exec vitest run src/widgets/basket.unsent-more-sheet.test.ts --reporter=default`.
   The multiple-extra check should fail on `Cheese ×2`.
2. In `basket-adjustment-actions.ts`, pass `perDish: extra.quantity` through the existing
   projection and keep `extra` for the saved-line and nutrition lookup. In `sent-dish-sheet.ts`,
   let `SheetExtra` accept the input of `kitchenExtraLabel`, call that formatter inside `dishFacts`
   and remove the callback. Its two callers, `unsent-row-more.ts` and `sentDishSheet`, use the
   same facts. Keep the extra’s staff name, order, options, notes and allergens.
3. Rerun that file, `src/widgets/sent-dish-sheet.test.ts` and
   `src/screens/till-table-order-screen.sent-portions.test.ts`. Run the existing quantity guard with
   `pnpm exec vitest run scripts/shared-quantity-names.test.ts`.
   For Lane P, compare at 390 px before and after in English light and Spanish dark. Open the
   result at 1180 px in English dark and Spanish light. The PR’s `Design rule change:` line asks
   Lane P to name the unsent sheet under Quantities and weights and remove the old suffix example.
   Add the unsent use to `docs/developers/shared-pieces.md` and `docs/developers/design-system.md`.
   In `apps/server/src/guide/{en,es}/table-service.md`, say at the parked Counter More step that the
   sheet shows extras for one dish. In `docs/backlog.md`, replace the finished More entry in A1913’s
   list with the remaining sent Counter basket rows.

Estimate production +6–12/−8–16 lines and tests +8–22/−0–6 lines, plus the guide and catalogue edits.

On 14 December at 02:51 CET, the watcher cleared this plan in Lane E's `questions.md` and
included sent Counter basket rows. Remove the sent-only suffix in `orderExtraLabel`, update
the repeated-pick assertion in `basket.test.ts` and close both surfaces in the backlog.
