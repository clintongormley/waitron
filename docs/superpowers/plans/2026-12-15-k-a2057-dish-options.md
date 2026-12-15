# A2057 Dish Options editor

## Reuse search

`rg -n 'renderDishOptionsPanel|openLineDetails|removeDraftLines|remove-draft-line' apps/till/src` found the shared editor in `widgets/dish-options-panel.ts` and `widgets/modifier-picker.ts`, the selected draft lines in `widgets/basket.ts`, and two existing removal routes. Table Order’s `removeDraftLines` in `screens/till-table-order-draft-dishes.ts` and Counter’s `remove-draft-line` listener both put removed dishes on Undo. Reuse those routes from the editor, using the basket’s current selected lines instead of the original sheet’s callback.

## Current design and pieces used

Under Current drawings, `DESIGN.md` points to board b3 frame 10 and the [order spec](../specs/2026-12-09-phone-order-screen-quieter-design.md) §4. The owner approved both on 9 December 2026. Section 10 uses the same editor at both widths. The [Counter spec](../specs/2026-12-09-counter-on-the-new-order-column-design.md) §4 points to the same dish sheet. The earlier till/f frame 1 is set aside here.

- Keep `wt-dialog`, `wt-full-screen-panel`, `trackDialog` and the existing order-column placement. Use `wt-top-bar`’s icon-only Back with its translated label and the existing discard check. The caption refers to Back, though the frame draws no icon. An on-screen Back lets staff leave when Done is disabled.
- Put the existing `renderPortionStepper` and `wt-stepper` beside the dish name and unit price. Keep the existing quantity field for weighed dishes. A folded group's count stays editable on its dish sheet. Keep the existing choice groups, `wt-input` note, option price hints and `dish-options-recorded.ts` nutrition in the body. Nutrition there includes extras.
- Keep `wt-foot-button-bar` and `wt-button` for the two actions. Use the same `--wt-action-text` and danger colour as the Remove button in `widgets/order-foot.ts`. Done takes you to the order, saving valid changes once or closing an unchanged editor without a write. Incomplete choices, an invalid quantity or a busy order keep Done disabled. Back leaves the dish intact and asks before discarding changes.

## Build and verification

- [ ] Start with `till-table-order-screen.line-detail.test.ts`. Open a draft dish’s Options and assert the quantity at the top, Remove and Done below the choices and an arrow in place of ×. Use Done after changing the quantity and note, then on an unchanged opening. Assert only the changed draft is written. Remove with a staged note, then use Undo and assert the same dish comes back with its original note. Keep a second dish in the order to prove which Remove acts on.
- [ ] Give the shared picker the draft removal action from `basket.ts`. At the click, require the same live selection and edit checks as Done, then pass the line or folded group to the existing Undo path. Keep basket within its file cap. Use this layout on editable, unsent table and Counter dishes that can be removed. Menu Add and saved Options retain their own actions. Add Done to the five Till catalogues beside the Options labels.
- [ ] Use the split-units browser file for folded-group Remove and its fixed count, the Counter menu file for its draft Undo, and `till-app-order-back.test.ts` for Back after Remove and Done. At 1180 px, exercise the on-screen Back while Done is disabled, including retaining an edit in the discard question. Preserve the existing weighed, required-choice and Menu Add checks. Run those files and `modifier-picker.panel.test.ts` and `modifier-picker.quantity.test.ts` with `pnpm --filter @waitron/till exec vitest run`.
- [ ] Update both table-service guides and the shared-piece documentation, remove A2057 from `docs/backlog/till.md`, and run `guide-content.test.ts` and `guide-links.test.ts`. Keep the 390 and 1180 px English and Spanish, light and dark screenshots beside frame 10 in the Lane K receipt folder for Lane P.

Estimate 110–150 added product lines and 80–110 added test lines, plus the guides and shared-piece notes.
