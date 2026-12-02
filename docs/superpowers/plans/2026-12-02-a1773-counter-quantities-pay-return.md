# Counter quantities and return from Pay (A1773)

Staff can expand a paid order on their Counter and read `1 ×` or `2 ×` for whole quantities and a localised decimal for fractions. After taking payment at a Counter, staff return to that Counter, including when the device starts on the table Floor. Source is the owner’s 1 December demo report as relayed in Lane F’s A1773 queue entry.

## Quantities

- [ ] In `apps/till/src/widgets/counter-waiting.test.ts`, exercise the paid order’s expanded rows with `1.000`, `2.000` and `0.375` using distinct dish/extra names. Pin the displayed quantities (`1`, `2`, `0.375` in English and a comma for the Spanish fraction). A compact ready-row assertion also covers `counter-waiting.ts`’s own quantity display. Run the file before editing the renderer and capture the 390 px before picture from the failing fixture.
- [ ] Use `quantityText` in `apps/till/src/widgets/order-preview.ts` and `counter-waiting.ts`. `apps/server/src/order-preview.ts` supplies three-place strings to Counter Waiting and Held orders. Sweep `formatDecimalInput` across the till and record each changed site in the PR. Check the stored dish and extra amounts in `party-allergy-dialog.ts`, `department-transfers.ts`, `dish-options-recorded.ts` and `basket.ts` under `apps/till/src/widgets/`. Check the producers of adjustment and Pay quantities, which normally trim them, and the already-trimmed table summaries. Keep the deliberate measured-unit precision in `state/order-line.ts`, `widgets/queue-crossrefs.ts` and `widgets/dish-choice-groups.ts`. Cash entry, rates and other editable values use their existing formatters.

## Return after payment

- [ ] In `apps/till/src/till-app-counter-payment-window.test.ts`, reuse the cash fixture with `deviceZonesFixture(["bar-de-abajo"], ["z1"], null)` and a named bar. Enter it via the zone chooser, pay in cash and use the document’s Done control. Expect the named Counter overview and cleared basket. Exercise both a Waiting-row payment and the basket opened by New order because the latter can otherwise stay open. Establish the wrong destination before editing. Extend the existing Floor-origin Find a bill cash case in `apps/till/src/till-app-handheld-pay.test.ts` to close the document and check Floor is visible.
- [ ] Keep the allowed Counter and selected zone in `#onNewSale` in `apps/till/src/till-app.ts` when it is still the active tab and the payment came from that Counter. The settlement’s surface is shared by Find a bill, so use the existing tab and drill context. Reuse the overview reset in `apps/till/src/screens/till-counter-screen.ts` for an emptied New order basket. Keep this at the payment return so A1771 PR 3 can reuse it when it reworks the chooser and Floor history.

## Verify and land

- [ ] Run the changed browser files and focused existing navigation checks. Capture the 390 px after picture with the same order, and check light and dark. Keep images in Lane F evidence. The existing guide instruction is to press Done to carry on. A1773 is tracked in the queue.
- [ ] Budget about 35 product lines and 95 test lines. One pull request, one Claude run-it review, then Lane F lands after current-head CI. Record the payment-return location for A1771 PR 3.
