# A1815 numeric counts and paired-reader amounts

You can compare the Products count in Units, the Held behind it count in Fiscal filing, and the Amount in the paired-reader backup audit with the same even-width digits used for Orders totals. Access roles’ People count moves from the left to the right of its column and uses the same digits.

## Current design

- Use `mockups/2026-12-02-report-tables/option-report-A.png` and [Round 12, “The owner’s decisions” and “How it looks”](../specs/2026-12-02-one-of-each-ui-design.md#round-12--report-tables-a1815), both approved on 2 Dec 2026 in session `8fdcff20-44af-4dfb-b7ba-cbc6def8f8f4`. `DESIGN.md` → Current drawings → Reports names the frame, and Patterns → Tables names these three columns as still awaiting the numeric option. `r08-fiscal-filing-cases-faked.png` and `r06-card-payment-comparison-empty.png` show the earlier screens.
- Units keeps `mockups/2026-11-28-units-screen/units-list.png` and [Units §4](../specs/2026-11-28-units-screen-design.md#4-the-screen-in-words), approved 28 Nov 2026, with the newer numeric rule.

- Access roles uses the list on main (no separate current drawing) and the 2 Dec Round 12 numeric-column decision. The watcher cleared that application on 8 Dec, with the owner’s decision on the pictures due before landing. The shared table demo’s Price uses the same decision.

## Shared pieces

- `packages/ui/src/components/wt-data-table.ts` and `wt-data-table-report.ts` draw the headings, figures, filter and column controls, and empty states. Use the existing `DataTableColumn.numeric` option. Keep the existing `wt-row-actions.ts` and `wt-button.ts` controls in Units, Fiscal filing and Access roles, and the `wt-combobox.ts` status filter and `wt-input.ts` date field in the audit.
- Keep the count text from Units’ and Access roles’ `String` and Fiscal filing’s `count`, the audit’s `formatMoney` in `packages/shared/src/money-format.ts`, and existing date and time formatting. Keep the existing sorting and audit status filtering, row actions, narrow layout and list behavior.

## Build and check

- Extend existing Chromium cases. In `apps/dashboard/src/screens/units-screen.test.ts`, use “opens Products for a unit from its counted row-menu action”. In `packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.test.ts`, use “lists each case, and View on a conflict case shows both fingerprints”. In `apps/dashboard/src/widgets/backup-audit.test.ts`, use “shows standalone matches and exceptions, filters paired readers and reads a changed day passively”. In `apps/dashboard/src/screens/access-roles-screen.test.ts`, check the filtered Accountant row. Check `data-numeric` on each named heading and a populated cell. The shared table's browser tests already check computed styling.
- Use `numeric: true` on `products` in `apps/dashboard/src/screens/units-screen.ts`, `held` in `packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts`, `amount` in `apps/dashboard/src/widgets/backup-audit.ts`, `people` in `apps/dashboard/src/screens/access-roles-screen.ts`, and Price in `packages/ui/demo/main.ts`. Close A1815 by deleting its remaining backlog entry.
- Run the three named Dashboard files and the Fiscal filing file in Chromium, then typecheck Dashboard and Fiscal Verifactu. Verify Price on the shared table demo page. Use one Claude run-it review and normal push checks and CI.
- Compare before and after against the approved table frame at 390 and 1440 px, in both themes and in English and Spanish. Show at least two rows per table with different digits of the same length, such as 11 and 88, so the owner can judge the change in digit width. Give the pictures to Lane P through the watcher and wait for the owner’s picture decision before landing. In the PR’s `Design rule change:` line, tell Lane P that Units’ Products, Fiscal filing’s Held behind it and the backup audit’s Amount now follow the numeric rule, so Lane P can remove the dated exceptions from `DESIGN.md`. Name the move of Access roles’ People heading and figures in the same line.

Expect 5 product and demo lines added and 4 removed, about 15 test lines across existing cases, and removal of the A1815 backlog entry.
