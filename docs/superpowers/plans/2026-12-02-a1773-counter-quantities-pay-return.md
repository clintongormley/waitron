# Counter quantities and return from Pay (A1773)

Staff can expand a paid order on their Counter and read `1 ×` or `2 ×` for whole quantities and a localised decimal for fractions. After taking payment at a Counter, staff return to that Counter, including when the device starts on the table Floor. Source is the owner’s 1 December demo report as relayed in Lane F’s A1773 queue entry.

## Quantities

- [ ] In `apps/till/src/widgets/counter-waiting.test.ts`, exercise the paid order’s expanded rows with `1.000`, `2.000` and `0.375` using distinct dish/extra names. Pin the displayed quantities (`1`, `2`, `0.375` in English and a comma for the Spanish fraction). A compact ready-row assertion also covers `counter-waiting.ts`’s own quantity display. Run the file before editing the renderer and capture the 390 px before picture from the failing fixture.
- [ ] Use the existing `quantityText` in `apps/till/src/widgets/order-preview.ts` and `counter-waiting.ts`. The server’s `apps/server/src/order-preview.ts` supplies three-place strings to both Counter Waiting and Held orders. Trace the other till `formatDecimalInput` calls and switch raw display-only stored counts to `quantityText` where they can show the same suffix. Check `party-allergy-dialog.ts`, `department-transfers.ts`, `dish-options-recorded.ts`, `bill-pay-dialog.ts`, `adjustment-dialog.ts` and the basket’s extra totals under `apps/till/src/widgets/`. The table draft and fire summaries in `apps/till/src/screens/till-table-order-screen.ts` already trim their counts. Preserve explicit unit precision and editable values.

## Return after payment

- [ ] In `apps/till/src/till-app-counter-payment-window.test.ts`, reuse the sent-order cash fixture and `apps/till/test/device-zones.ts`. Put an allowed named Counter on a device with a table Floor home, enter it through the normal zone choice, take the whole bill in cash and close the resulting document via its real control. Expect the named Counter overview and cleared basket. Establish the wrong Floor destination before editing the app. If the demo path goes through a different payment entry, reproduce that path in the same suite.
- [ ] Follow settlement close to `#onNewSale` in `apps/till/src/till-app.ts`. Keep the active allowed Counter and its zone when closing a payment started there. Reuse the current Counter overview/basket reset in `apps/till/src/screens/till-counter-screen.ts` if the test needs it. Keep existing fallback navigation for other entry points such as Find a bill. Leave the zone chooser and Floor history redesign to A1771 PR 3. Payment requests, amounts and document output stay as they are.

## Verify and land

- [ ] Run the changed browser files and focused existing counter, table and Find a bill navigation checks. Capture the 390 px after picture with the same order, and check light and dark. Keep images in Lane F evidence. Update the `counter-part-payments` sections in `apps/server/src/guide/en/table-service.md` and `apps/server/src/guide/es/table-service.md`. A1773 is tracked in the queue, with no matching entry in `docs/backlog.md` or `docs/backlog/` at the branch base.
- [ ] Budget about 30 product lines and 85 test lines, plus the two guide edits. One pull request, one Claude run-it review, then Lane F lands after current-head CI. Record the narrow settlement-close location for A1771 PR 3.
