# A1815 numeric counts and paired-reader amounts

You can compare the Products count in Units, the Held behind it count in Fiscal filing, and the Amount in the paired-reader backup audit with the same even-width digits used for Orders totals. This slice takes the three columns named in the backlog. Access roles’ People count remains open under A1815.

## Current design

- Use `mockups/2026-12-02-report-tables/option-report-A.png` and [Round 12, “The owner’s decisions” and “How it looks”](../specs/2026-12-02-one-of-each-ui-design.md#round-12--report-tables-a1815), both approved on 2 Dec 2026 in session `8fdcff20-44af-4dfb-b7ba-cbc6def8f8f4`. `DESIGN.md` → Current drawings → Reports names the frame, and Patterns → Tables names these three columns as still awaiting the numeric option. `r08-fiscal-filing-cases-faked.png` and `r06-card-payment-comparison-empty.png` show the earlier screens.
- Units keeps `mockups/2026-11-28-units-screen/units-list.png` and [Units §4](../specs/2026-11-28-units-screen-design.md#4-the-screen-in-words), approved 28 Nov 2026, with the newer numeric rule.

## Shared pieces

- `packages/ui/src/components/wt-data-table.ts` and `wt-data-table-report.ts` draw the headings, figures, filter and column controls, and empty states. Use the existing `DataTableColumn.numeric` option. Keep the existing `wt-row-actions.ts` and `wt-button.ts` controls in Units and Fiscal filing, and the `wt-combobox.ts` status filter and `wt-input.ts` date field in the audit.
- Keep the count text from Units’ `String` and Fiscal filing’s `count`, the audit’s `formatMoney` in `packages/shared/src/money-format.ts`, and existing date and time formatting. Keep the existing sorting and audit status filtering, row actions, narrow layout and list behavior.

## Build and check

- Extend three Chromium cases. In `apps/dashboard/src/screens/units-screen.test.ts`, use “opens Products for a unit from its counted row-menu action”. In `packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.test.ts`, use “lists each case, and View on a conflict case shows both fingerprints”. In `apps/dashboard/src/widgets/backup-audit.test.ts`, use “shows standalone matches and exceptions, filters paired readers and reads a changed day passively”. Check the named heading and its populated cell in the rendered table for computed `text-align: end` and `font-variant-numeric: tabular-nums`, keeping the existing value and behavior assertions. Expect `normal` where `tabular-nums` is required on the original code.
- Replace `align: "end"` with `numeric: true` on `products` in `apps/dashboard/src/screens/units-screen.ts`, `held` in `packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts`, and `amount` in `apps/dashboard/src/widgets/backup-audit.ts`. The changes are to column presentation. Update `docs/backlog.md` for the three columns and keep the remaining adoption work listed.
- Run `pnpm --filter @waitron/dashboard exec vitest run src/screens/units-screen.test.ts src/widgets/backup-audit.test.ts` and `pnpm --filter @waitron/fiscal-verifactu exec vitest run src/dashboard/fiscal-filing-screen.test.ts`, then typecheck both packages. Use one Claude run-it review and normal push checks and CI.
- Compare before and after against the approved table frame at 390 and 1440 px, in both themes and in English and Spanish. Show at least two rows per table with different digits of the same length, such as 11 and 88, so the owner can judge the change in digit width. Give the pictures to Lane P through the watcher and wait for the owner’s picture decision before landing. In the PR’s `Design rule change:` line, tell Lane P that Units’ Products, Fiscal filing’s Held behind it and the backup audit’s Amount now follow the numeric rule, so Lane P can remove the dated exceptions from `DESIGN.md`.

Expect 3 product lines added and 3 removed, 20–35 test lines added across the existing cases, and a short backlog edit.
