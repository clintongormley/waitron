# A2057 Dish Options editor

## Reuse search

`rg -n 'renderDishOptionsPanel|openLineDetails|removeDraftLines' apps/till/src` led to `widgets/dish-options-panel.ts` and `widgets/modifier-picker.ts` for the shared editor, and `widgets/draft-row-open.ts` and `screens/till-table-order-draft-dishes.ts` for opening Options and removing a draft with Undo. Extend those paths. `widgets/basket.ts` already carries the open dish or folded group through to confirmation. Carry the dish sheet’s existing Remove action with that selection and clear it on close.

## Current design and pieces used

`DESIGN.md` under Current drawings points to board b3 frame 10 and the [order spec](../specs/2026-12-09-phone-order-screen-quieter-design.md) §4. The owner approved both on 9 December 2026. Section 10 gives the same editor to a phone and the order column on a wide till. Leave the older till/f frame 1 aside.

- Sheet and placement use the editor’s `wt-dialog`, `wt-full-screen-panel`, `trackDialog` and order-column insets. Keep its browser Back and discard handling. The Options header uses `wt-dish-facts` with the existing name, price and `heading-control` slot, as `widgets/product-info.ts` uses on the dish sheet.
- Quantity uses the editor’s `renderPortionStepper` and `wt-stepper` in the header. Choice tiles, the note field and recorded dietary information stay with `dish-choice-groups.ts`, `wt-input` and `dish-options-recorded.ts`. Keep the existing quantity field for weighed dishes and the current fixed-count rules.
- Remove and Done use the editor’s existing `wt-foot-button-bar` and `wt-button`. Keep the usual red text on Remove and put Done on the right. Remove goes through `removeDraftLines` and the existing Undo bar. Done uses the existing confirmation for valid changes. With no changes it closes without writing. Back still asks before discarding an edit. Remove stays available when choices are incomplete and respects the same restrictions as the dish sheet.

## Build and verification

- [ ] Start with `till-table-order-screen.line-detail.test.ts`. Open Options through a new table dish. Assert quantity in the header, Remove and Done at the foot and no ×. Change count and note, then assert Done saves both to that dish. Cover Done with no edits and Remove followed by Undo, using a second dish to pin the scope of removal. Run the file and watch the new checks fail on the old controls.
- [ ] Opt into this presentation from editable table draft sheet openings in `draft-row-open.ts`, passing the live Remove callback into `basket.ts`. Use that callback in `modifier-picker.ts` and place the controls in `dish-options-panel.ts`. Keep `basket.ts` within its existing size limit. Menu Add, Counter and saved or recorded Options keep their current actions. A folded group's Remove follows its existing group action, and a single portion follows its own action. Localize Done with the Till’s other Options labels and reuse its translated Remove.
- [ ] Run the changed line-detail file plus `till-table-order-screen.split-units.test.ts`, `till-app-order-back.test.ts`, `modifier-picker.panel.test.ts` and `modifier-picker.quantity.test.ts` with `pnpm --filter @waitron/till exec vitest run` and those filenames. Preserve the existing draft, amount and history assertions. Update both table-service guides and the shared-piece documentation, remove A2057 from `docs/backlog/till.md`, and run the guide checks. Capture the running Options editor beside frame 10 at 390 and 1180 px in English and Spanish, light and dark, for Lane P.

Estimate 110–150 added product lines and 60–80 added test lines, plus the guide and catalogue notes.
