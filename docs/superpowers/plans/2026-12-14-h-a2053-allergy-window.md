# A2053 allergy window implementation plan

## Reuse search

- `rg -n 'till-party-allergy-dialog|orderSheetPlacement|togglePill|allergenIcons' apps packages` found the shared till editor and the Dashboard’s `product-nutrition-picker.ts`. Move its allergen and gluten/nut choice rendering to `packages/ui/src/allergen-choices.ts` for both callers. Keep the Dashboard’s inheritance and diet controls with its picker. Extend the till’s existing Send, Pay, Change and Move flows.
- `rg -n 'KitchenAllergyBlock|freezeKitchenAllergies|emitAllergy' apps packages` found the stored copy and three constraints, shared board block, ticket renderer, and correction paths. Extend those. `working-order-kitchen-fire.ts` can capture a held dish at later Fire, so a clash at capture does not establish an earlier confirmation.

## Current design and pieces used

[The allergy-window spec](../specs/2026-12-14-allergy-window-design.md) and the design-session handoff record the owner’s 14 December 2026 board-by-board approval. Use boards `a1`–`a3` and `a5`, frames 1–12 and 14–16, for **The window** and **Counter Pay**. Use `a4`, frame 13, for **What reaches the kitchen**. These frames replace the centred #5978 window and keep its unpicked Pay tiles.

- Use `wt-step-sheet.ts` with `table-action-panel-placement.ts`. Use its heading slot and `wt-icon-button.ts` for the named Back arrow. Use `wt-choice-tile.ts` with its existing end check and owner hint. The checked part supplies the empty-circle treatment. Its `detail` slot takes `nutrition-icons.ts` marks. Keep interactive `wt-dish-facts.ts` outside the choice button.
- Use `wt-input.ts`, `wt-textarea.ts`, `wt-form-actions.ts` and `wt-button.ts` for fields, errors and actions. Use `toggle-pill.ts` with an optional end tick for the approved guest buttons. Use `wt-icon.ts` for the alert and note. Reuse the quantity, time and allergen label formatters, draft and delete confirmations, and both existing kitchen renderers.

## 1. Guest choices

Staff get the 14 large allergen buttons and gluten/nut kinds in every existing allergy opening. Extract the existing Dashboard choices with its tests retained. Update the till guest rendering in `party-allergy-dialog.ts` and its catalogues. First fail `party-allergy-dialog.test.ts` on the pressed button and required kinds. Rerun Dashboard `product-nutrition-picker.test.ts` and the till’s unsaved, validation and accessibility cases. Estimate +200–290/−100–180 product lines and +35–60/−20–45 test lines.

## 2. Till sheet and alert

Use the sheet for Send, Change and table-name Edit, Counter Pay and Counter Move. Put guest, dish and alert presentation in `widgets/party-allergy-steps.ts` to keep the editor under 1,000 lines. Existing table and move controllers retain ownership of save, retry and draft cleanup. In `state/party-allergy.ts`, compare a whole line and its extras to its selected guest or all guests if unassigned. Edit includes sent dishes and retains Save and removal. Later Sends omit offered dishes. `late-send-dialog.ts` returns Continue to Pay with staged choices and Change. Cancel retains the earlier check. Test a guest’s dish that only matches another guest, a shared extra that matches two guests, and Back preserving picks before confirming. `till-app-late-send.test.ts` proves Continue stages without paying. Retain the move and recovery assertions. Update both Products guides. Estimate +310–390/−160–210 product lines and +100–150/−70–110 test lines.

## 3. Kitchen copies and corrections

Extend `KitchenAllergyBlock` with a table variant containing each matching guest’s name, overlapping codes and captured English and Spanish labels. Keep the single-guest variant. The current constraint requires `who` at the top level. Update the three checks through `kitchenAllergyBlockCheck` and rebuild core’s starting migration if the watcher clears the reset. Keep the original copy for reprints. Resolve guest and ingredient corrections for affected table dishes, including a formerly empty copy. Use the same matcher in both ends via `packages/shared/src/allergen-map.ts`. Update the board renderer and `kitchen-ticket.ts` including its merge key. Show “Sent anyway” only from evidence of the original acceptance, including when a held dish fires later. The watcher must settle where that evidence lives before this slice. Test capture, table notices and corrections, held Fire, both boards, paper merging and reprint. Update both Kitchen service guides. Estimate +400–520/−90–130 product and +160–210/−30–60 test lines, plus the generated baseline and snapshot.

Put shared changes in both component guides. Review Catalan, Valencian and Galician wording and Basque on paper. Submit 390/1024 px English/Spanish light/dark comparisons as `READY FOR LANE P` with the Design rule change line. Run the unchanged lane guards and two Claude run-it seats for the kitchen PR.
