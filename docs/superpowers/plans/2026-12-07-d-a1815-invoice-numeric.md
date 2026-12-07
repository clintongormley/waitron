# A1815 numeric columns in invoice lists

You can compare invoice totals and VAT figures down a column when the headings and values line up on the right and every digit takes the same width. This slice covers Invoices and the results of **Find an invoice customer** on Orders. It follows [Round 12](../specs/2026-12-02-one-of-each-ui-design.md#round-12--report-tables-a1815). The owner chose “A: the shared card (Recommended)” on 2 December 2026 in session `8fdcff20-44af-4dfb-b7ba-cbc6def8f8f4`. The question named Invoices. The queue names the remaining numeric columns.

## Invoice lists

- Extend the existing two-rate case in `apps/dashboard/src/screens/tax-office-screen.test.ts`. Check the rendered Total, Base, VAT rate and VAT headings and a cell in each column for end alignment and `tabular-nums`. Keep the assertions that check the two VAT lines. Extend the three-result case in `apps/dashboard/src/widgets/invoice-customer-dialog.test.ts` to check the rendered Total heading and a total cell the same way, keeping the localized amounts and answer order checks. Run the two files before editing the screens. Expect the missing tabular digits to fail both cases and end alignment to fail for the search results.
- In `apps/dashboard/src/screens/tax-office-screen.ts`, replace `align: "end"` with `numeric: true` on `total`, `base`, `rate` and `tax`. In `apps/dashboard/src/widgets/invoice-customer-dialog.ts`, set `numeric: true` on `total`. Reuse the shared `DataTableColumn` option as Orders does. Invoice references, localized formats, row order, column choices and each row's VAT lines keep their existing behavior. Other lists and removable filter tags stay in A1815 for separate slices.
- In the English and Spanish Invoices and Staff guides, explain where to compare the figures. Update `docs/backlog.md` to record these two lists when they adopt the numeric columns.

## Checks and size

- Run `pnpm --filter @waitron/dashboard exec vitest run src/screens/tax-office-screen.test.ts src/widgets/invoice-customer-dialog.test.ts src/screens/tax-office-screen.a11y.test.ts src/widgets/invoice-customer-dialog.a11y.test.ts`, Dashboard typechecking, the server guide-content suite and the root guide-link check.
- Compare before and after at 390 and 1440 px, in English and Spanish, in light and dark. Show the Invoices figures after scrolling within the phone table, with a row containing two VAT rates, and the localized totals in the Orders dialog. Compare the numeric treatment with `option-report-A.png` and send the comparison to Lane P and the owner through the watcher.
- Expect 5 product lines added and 4 removed, about 20 test lines added across the two existing cases, and a short guide and backlog change. Use one whole-branch Claude review. The changes are to column presentation and reuse the table API on main.
