# A1913 · Shared quantity labels on recorded dishes

## Reuse search

- `rg -n 'formatQuantityName|dishLine|kitchenExtraLabel|countedExtraText' apps/till/src packages/shared/src`
  found the shared join and the till’s unit and decimal formatting. `order-preview.ts` already
  works out the amount for a saved extra from its own quantity, its dish’s quantity and its saved unit.
  The shared calculation will call the existing `extraLine` from `dish-format.ts` to draw the label.
- `rg -n 'readStaffUnitNames|perDishOptionQuantity' apps/server/src` found the unit lookup and the
  per-dish calculation in `order-group-reads.ts`. The fallback and Items use the bill read in
  `stored-order-lines.ts`, and `pay-for-items.ts` returns that read for the priced review too.
- `rg -n 'renderRecordedGroups|extraOwnNutrition' apps/till/src/widgets` found the read-only groups
  and the Counter basket’s lookup of a saved extra by dish, list and product. Reuse that lookup.

## Current design and pieces used

- [Current drawings](../../../DESIGN.md#current-drawings) names `bb` and till redesign §§7.9 and
  14.5 for Items (approved 26 Nov, saved options in [O11](2026-12-05-h-o11-optioned-items.md)),
  `b3` frame 10 and §4 for dish options (9 Dec, supersedes `f` 1), and `b1` frames 1–3 and `b6`
  frame 13 for the order (9 Dec, supersedes `d` and `g`). Use the existing order view for the
  read-only fallback. The owner’s 7 Dec shared form and 11 Dec weight rule apply to the labels.
  [Quantities and weights](../../../DESIGN.md#quantities-and-weights)
- Items keeps `wt-dish-pick-row`, its quantity column and stepper, `dotParts` and
  `till-set-menu-bill-view`. `dish-options-recorded.ts` keeps its headings, saved answers and
  note. The fallback keeps its list, `lineTotal` price, allergy and nutrition icons, course and note.

## Build and check

Staff see `2 × Cheese` for two counted extras and `0.25 kg Cheese` when the bill supplies a saved
measure. A single counted extra reads `Cheese`. The fallback shows `1 × Steak`, `2 × Burger`
and `250 ml Juice`. Picked dish summaries use `2 × Beer` or `250 ml Juice`. Where a quantity has no unit word it uses the counted form. Paper, Last added’s
remaining suffix, and the other callers listed by the existing quantity guard stay in A1913.

1. In `apps/server/src/staff-unit-names.test.ts`, check the bill read for the measured Water extra
   already sent to the kitchen. Watch it fail. In `stored-order-lines.ts`, reuse `readStaffUnitNames`
   for children with a saved measure and `soldInEach` false. Expose their saved unit in
   `TabLine.unitName`. Document the field on the server and in `apps/till/src/api/kitchen-api.ts`.
   Keep the guard for Each ahead of both the translated and saved word. Keep stored quantities and prices.
2. In Till, update the existing double-Cheese picker and review checks in `till-app-pay-for-items.test.ts`,
   the price and picked-name cases in `state/bill-payment.test.ts` and `widgets/bill-pay-dialog.test.ts`,
   and the recorded groups in `widgets/dish-options.look.test.ts`. In `widgets/basket.line-details.test.ts`
   check a saved measured extra through the actual read-only panel. In `widgets/items-pay.test.ts`,
   check `250 ml` in the priced review with a normal bill. Update fallback label checks in
   `screens/till-table-order-screen.{sent-fallback,current-orders,adjustments,current-list-retirement,allergy}.test.ts`.
   Include the three fallback dish labels, a measured extra and a single counted extra. Check both
   the extra label and measured dish unit in `items-paid.test.ts`. Put the shared helper’s cases in
   `dish-format.test.ts`, with one label check per screen where possible. Preserve prices, picks,
   icons and Spanish decimals.
3. Run those checks red and then move `order-preview.ts`’s existing calculation into `dish-format.ts`.
   Share it with the fallback, `payLines` and the priced review against the saved extra’s parent line.
   Remove `countedExtraText`. Pass an optional display label from `basket.ts` into `modifier-picker.ts`
   and `dish-options-recorded.ts`. Use `#nutritionExtraByPick` for all saved dish extras, including on
   dishes still to be sent. For local recorded picks use `kitchenExtraLabel`. Keep selection inputs.
   In `items-pay.ts`, pass raw amounts to `dishLine` for picked summaries and keep a single counted
   dish’s bare name. Put each saved or unsent dish’s unit on `BillDish` for the shared set-menu view.
   The Paid quantity column also shows the dish’s unit through `quantityText`. All existing
   `payLines` consumers, including refund rows, receive the shared extra labels.
4. Rerun the affected tests, `widgets/order-preview.look.test.ts` and `scripts/shared-quantity-names.test.ts`.
   Remove the migrated joins from the guard’s exceptions. Restore one removed suffix in a disposable
   checkout and watch the guard fail. Check the three views at 390 and 1280 px in English and Spanish,
   light and dark, for Lane P. Update both till guides, the shared pieces docs and the A1913 backlog
   line. Include a `Design rule change:` line for Lane P’s Quantities and weights update.

The watcher cleared this plan with these changes at 06:26 on 14 Dec. Estimate 150–225 product lines
changed and +65–110/−15–30 test lines, plus the guides and backlog.

At 08:07 on 14 Dec the watcher cleared the rebase onto A1984 and changed the single-dish example
in Sent to `Steak`. Paid and Items use the same label. The separate Table Order Bill view was
removed in #5990. The itemised review in Items keeps the saved unit.
