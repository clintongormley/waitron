# A1913 · Shared quantity labels on recorded dishes

## Reuse search

- `rg -n 'formatQuantityName|dishLine|kitchenExtraLabel|countedExtraText' apps/till/src packages/shared/src`
  found the shared join, the till’s unit and decimal formatting, and the two uses of the old
  extra suffix. Use those shared formatters and remove the old suffix where a label is migrated.
- `rg -n 'readStaffUnitNames|perDishOptionQuantity' apps/server/src` found the stored unit words
  and per-dish calculation in `order-group-reads.ts`. `readTabLines` in `stored-order-lines.ts`
  already reads the same saved unit words for dishes, and serves both the fallback and Items
  review. Reuse that reader for measured children, with the same sold-in-Each check.

## Current design and pieces used

- [Current drawings](../../../DESIGN.md#current-drawings) names `bb` and till redesign §§7.9 and
  14.5 for Items (approved 26 Nov, saved options in [O11](2026-12-05-h-o11-optioned-items.md)),
  `b3` frame 10 and §4 for dish options (9 Dec, supersedes `f` 1), and `b1` frames 1–3 and `b6`
  frame 13 for the order (9 Dec, supersedes `d` and `g`). Use the existing order view for the
  read-only fallback. The owner’s 7 Dec shared form and later weight rule apply to the labels.
  [Quantities and weights](../../../DESIGN.md#quantities-and-weights)
- Items keeps `wt-dish-pick-row`, its quantity column and stepper, `dotParts` and
  `till-set-menu-bill-view`. Recorded options keep the read-only groups in `dish-options-recorded.ts`.
  The fallback keeps its list, `lineTotal` price, nutrition and allergy icons, and course and
  note. All three use the existing quantity formatting. The set-menu quantity in its own column
  uses `quantityText`, as the dish columns do.

## Build and check

Staff see `2 × Cheese` for two counted extras and `0.25 kg Cheese` when the bill supplies a saved
measure. A recorded answer with one pick still reads `Cheese`. Picked dish summaries use `2 × Beer`
or `250 ml Juice`. Paper follows in its own cut, with the printer character check from the queue.

1. Update `apps/server/src/staff-unit-names.test.ts`’s existing measured Water extra case to check
   the bill read alongside the current order, station and pass. Watch the bill’s unit assertion fail.
   In `stored-order-lines.ts`, expose the measured child’s unit words through `TabLine.unitName` using
   the existing `readStaffUnitNames` lookup, checking the saved `soldInEach` flag. Mirror the field
   comment in `apps/till/src/api/kitchen-api.ts`. Keep the quantities and prices the read returns.
2. In `apps/till/src/till-app-pay-for-items.test.ts`, change the existing double-Cheese picker and
   review assertions to `Medium · 2 × Cheese`, keeping their picks and price checks. In
   `state/bill-payment.test.ts`, pin a weighed extra and `250 ml Juice`, and update the counted-extra
   assertion. In `widgets/bill-pay-dialog.test.ts`, check the counted pick in the payment summary.
   In `widgets/dish-options.look.test.ts`, expect `2 × Cheddar` beside `Chips`. In
   `screens/till-table-order-screen.sent-fallback.test.ts`, check counted labels and a measured extra
   beside its existing price. Keep the Spanish decimal check in `till-table-order-screen.current-orders.test.ts`.
3. Run those checks red, then use `kitchenExtraLabel` for recorded picks and `dishLine` for the
   fallback and picked summaries. Use one stored extra label in `dish-format.ts` from
   `state/bill-payment.ts`, the Items set-menu review in `widgets/items-pay.ts`, and the fallback in
   `screens/till-table-order-sent-view.ts`. Derive the per-dish amount from the saved child and parent
   quantities, as the current order does. Use the existing counted and measured formatting helpers.
   Keep the fallback’s explicit count of one. Keep each price, selection, grouping and saved name.
4. Rerun the affected tests and `scripts/shared-quantity-names.test.ts`. Remove each migrated join
   from the guard’s existing exceptions. In a disposable checkout, restore one removed suffix and
   confirm that the guard fails. Check 390 and 1280 px in English and Spanish, light and dark, against
   the current drawings for Lane P. Update both till guides, the shared pieces documentation and the
   A1913 backlog line. The PR’s design rule line asks Lane P to name the migrated surfaces.

Estimate +55–85/−20–40 product lines and +45–75/−10–25 test lines, plus the guides and backlog.
