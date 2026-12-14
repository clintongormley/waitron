# A2053 allergy window implementation plan

## Reuse search

- `rg -n 'till-party-allergy-dialog|orderSheetPlacement|togglePill|allergenIcons' apps/till/src packages/ui/src` found the single allergy editor and its table, Counter Pay and Counter move callers. Extend that editor and the callers’ existing check, draft, recovery and placement flows. Use the existing pill and allergen icon helpers.
- `rg -n 'KitchenAllergyBlock|freezeKitchenAllergies|emitAllergy' apps packages` found the captured allergy copy, common board renderer and kitchen ticket renderer. Extend that copy and those renderers for table lists and corrections. Keep the existing first-copy and reprint paths.

## Current design and pieces used

The owner approved [the allergy-window spec](../specs/2026-12-14-allergy-window-design.md) board by board on 14 December 2026. Use boards `a1`–`a3` and `a5`, frames 1–12 and 14–16, for **The window** and **Counter Pay**. Use `a4`, frame 13, for **What reaches the kitchen**. The approved window supersedes the centred #5978 window in `DESIGN.md`’s Counter check entry. Its unpicked Pay tiles and the existing kitchen card layout still apply.

- Sheet and Back use `wt-step-sheet.ts` and `table-action-panel-placement.ts`. Questions use `wt-choice-tile.ts`. Dish selection uses the same tile’s check, hint and `detail` slot with non-interactive `nutrition-icons.ts` marks. Keep expandable `wt-dish-facts.ts` details outside the choice button. The guest list uses the existing locale’s `allergenLabel` and quantity/time formatters.
- Fields and inline refusals use `wt-input.ts`, `wt-textarea.ts` and `wt-form-actions.ts`. Allergen and kind buttons use `toggle-pill.ts`. Actions use `wt-button.ts`. Alerts use `wt-icon.ts` with `staff-notice-warning`, and the approved labelled lists. Keep the existing draft and delete confirmations. Board warnings reuse `kitchen-allergy-block.ts`. Paper reuses `kitchen-ticket.ts`’s allergy block and wrapping.

## 1. Till window

Waiters can record guest allergies, choose whole dishes one guest at a time and see a separate alert only for a clash. In `widgets/party-allergy-dialog.ts` (move presentation styles out to stay under the 1,000-line limit) and `state/party-allergy.ts`, keep the existing line assignments and extras-inclusive code matching. Compare an assigned line only to its guest, and a table line to all guests. Back keeps assignments. Change and the table editor keep access to previously sent lines, editing, confirmed deletion and Save. Wire the order-column sheet through `screens/table-allergy.ts`, `screens/held-order-move.ts` and `widgets/late-send-dialog.ts`. Counter Continue returns to Pay with the staged summary and Change. Cancel preserves the previous check. Use the approved words in the till catalogues. Update the design-system entry and the English and Spanish Products guide.

Write and run failing cases in `party-allergy-dialog.test.ts` for an assigned line that contains only another guest’s allergen, a table line that matches two guests including an extra, and Back preserving choices before explicit confirmation. `till-app-late-send.test.ts` checks that Counter Continue stages the answer without paying. Keep the existing table Send, move, unsaved and refusal recovery assertions. Rerun the affected files after implementation. Estimate +420–490/−240–290 product lines and +80–115/−35–60 test lines.

## 2. Kitchen cards and paper

Station, Pass and paper show the same guest or table list. Move the clash test from `state/party-allergy.ts` to `packages/shared/src/allergen-map.ts` so `apps/server/src/kitchen-allergy.ts` and the till use the same rule to capture table clashes in the existing `KitchenAllergyBlock` (`packages/shared/src/kitchen-notice-types.ts`). Preserve captured labels and the original copy. Carry explicit alert acceptance through the existing submission and capture path so an ingredient correction alone cannot produce “Sent anyway”. Keep notification and reprint actions and update both language versions of Kitchen service. Render the approved lists in `kitchen-allergy-block.ts`, `kitchen-ticket.ts` and their catalogues.

Start with a failing captured-copy case in `kitchen-allergy.capture.test.ts` for an assigned non-clash, a shared clash and an unassigned non-clash. Then assert the resulting lists and acceptance marker in `till-station-screen.allergy.test.ts`, `till-pass-screen.allergy.test.ts` and `kitchen-ticket.allergy.test.ts`. Rerun notice, language and reprint cases. Estimate +330–440/−65–100 product lines and +130–185/−30–55 test lines.

Each PR works on its own. Use the existing routes and printer routing. Keep this out of fiscal records and schema changes. Run the lane’s unchanged fiscal and menu guards. Check both themes in English and Spanish at 390 and 1024 px against the frames, and send the pictures to Lane P. Run two Claude reviews for the kitchen and paper PR.
