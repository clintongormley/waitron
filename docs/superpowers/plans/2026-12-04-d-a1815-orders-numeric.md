# A1815 Orders amount alignment

Staff scanning Dashboard Orders can compare **Total** and **Still owed** down the table with the amounts and headings aligned at the right and digits of even width. This slice follows [Round 12](../specs/2026-12-02-one-of-each-ui-design.md#round-12--report-tables-a1815). Main already has the shared numeric column option, so this slice can land independently of the other report PRs after its own screenshot decision.

## Orders

- Begin in `apps/dashboard/src/screens/orders-screen.test.ts`. Extend the debt-row case to locate the rendered **Total** and **Still owed** headers and their cells. Assert that the amounts still read `€30.00` and `€15.00`, the header and cell alignment is `end`, and the amounts use `tabular-nums`. Run this case on the baseline and expect it to fail at alignment. The shared table's own tests already check sortable heading geometry and the Orders suite already checks the Total sort with a refresh in flight.
- In `apps/dashboard/src/screens/orders-screen.ts`, set the existing `DataTableColumn.numeric` option on `total` and `owed`. Keep localized amounts, the blank when there is no debt, the bold owed amount and Total's existing server sort. Bill and Invoice are references. Keep the existing list layout, paging, filters and column choices. Adjustment report tables, filter tags and adoption on other lists are separate slices.
- In the English and Spanish `apps/server/src/guide/{en,es}/table-service.md`, add one sentence under `#dashboard-documents` directing staff to **Still owed** / **Pendiente** to check how much remains due. Update `docs/backlog.md` when Orders adopts the option and leave the remaining round open.

## Checks and size

- Rerun Dashboard `src/screens/orders-screen.test.ts` and `src/screens/orders-screen.a11y.test.ts`, Dashboard typecheck, Server `src/guide-content.test.ts` and root `scripts/guide-links.test.ts`.
- Use the existing browser fixture approach to compare the same sample orders on the base and candidate at 390 and 1280 px in English and Spanish, light and dark. Show the money columns in the phone's horizontal scroll area. Compare them with `option-report-A.png` and ask the watcher to relay the screenshot decision before landing.
- Expect two product lines, about 15–25 test lines, and one short sentence per guide plus a backlog edit. Use one whole-branch Claude review. The branch uses the shared table API as it exists on main.
