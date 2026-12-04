# A1815 Orders amount alignment

Staff scanning Dashboard Orders can compare **Total** and **Still owed** down the table with the amounts and headings aligned at the right and digits of even width. This slice follows [Round 12](../specs/2026-12-02-one-of-each-ui-design.md#round-12--report-tables-a1815). Main already has the shared numeric column option, so this slice can land independently after its own screenshot decision.

## Orders

- Begin in `apps/dashboard/src/screens/orders-screen.test.ts`. In the existing debt-row case, check that the `total` and `owed` columns both opt into `numeric`, alongside the existing assertion for the pinned row menu. The baseline should fail because the options are missing. The shared table's browser tests own alignment, even-width digits and sortable heading position. The Orders suite already checks the Total sort with a refresh in flight.
- In `apps/dashboard/src/screens/orders-screen.ts`, set the existing `DataTableColumn.numeric` option on `total` and `owed`. Preserve localized amounts, the blank when there is no debt, the bold owed amount and Total's existing server sort. Bill and Invoice are references. Keep the existing list layout, paging, filters and column choices. Adjustment report tables, filter tags and adoption on other lists are separate slices.
- Update `docs/backlog.md` when Orders adopts the option and leave the remaining round open. The change is visual and staff use the same controls described in the existing guide.

## Checks and size

- Rerun Dashboard `src/screens/orders-screen.test.ts` and `src/screens/orders-screen.a11y.test.ts`, and Dashboard typecheck.
- Capture the same sample orders on the base and candidate at 390 and 1280 px in English and Spanish, light and dark, as required by the lane. Include localized currency and a row with nothing owed. Show the money columns in the phone's horizontal scroll area. Compare them with `option-report-A.png` and ask the watcher to relay the screenshot decision before landing.
- Expect two product lines, two test assertions and a short backlog edit. Use one whole-branch Claude review. The branch uses the shared table API as it exists on main.

The owner chose “A: the shared card (Recommended)” on 2 December 2026 in session `8fdcff20-44af-4dfb-b7ba-cbc6def8f8f4`, line 910 at 19:58 CET. The question named Orders. Implementing Orders first is the builder's call recorded in Round 12. Claude reviewed this plan. The watcher cleared this plan on 4 December 2026 at 10:21 (Lane D `questions.md`). The owner’s screenshot decision is pending.
