# A1913 · Use the Card readers toolbar rule on Devices

On Devices, show the full toolbar from nine device rows, counted before search and filters. At phone width, fit Filters beside Search and leave column choices on desktop. A short list shows default columns and keeps only active filter tags and Search while it holds text. An empty linked profile keeps its removable tag. Move keyboard focus to the table when an empty focused Search disappears. Keep the remembered view so it applies when the table grows again. The watcher cleared the plain tables at 15:52 CET and these shared changes after Lane P's first review at 17:11 CET on 7 Dec.

## Current design

- Devices desktop `m1` and phone `m7` in `mockups/2026-12-04-devices-pairing/`, [Devices design, decision 9 and Part 4](../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-4--the-list-the-edit-dialog-and-delete-frames-m1-m6-m7), approved 4 Dec. The owner fixed nine rows on 7 Dec. See [DESIGN.md, Tables and their filters](../../../DESIGN.md#tables-and-their-filters).
- Set menus uses `shots/menus-list-tabs-desktop.png` and `-phone.png` as separate pages and the Set menus section of the [list design](../specs/2026-11-24-menus-list-tabs-design.md), approved 24 Nov. Print agents uses the [Printers design](../specs/2026-12-01-printers-page-design.md), approved 1 Dec. Access roles follows the list on `main` and the owner's 7 Dec table-tools choice.
- Use `option-filters-A.png` from the 2 Dec report-table drawings for filter tags and the phone Menus list frame for Filters beside Search. Devices' missing battery mark follows F23. The action menu stays on each row.

## Pieces used

- `apps/dashboard/src/widgets/table-tools.ts` supplies `showsTableTools`. Devices and Card readers use `PhoneRows` from `widgets/phone-row.ts` so the chooser follows the screen width. `packages/ui/src/components/wt-data-table.ts` supplies Search, Filters, removable tags, the focus target, column choices, empty feedback and rows. Its `wt-data-table-filter-styles.ts` owns the toolbar and tags. `packages/dashboard-kit/src/table-strings.ts` supplies the no-match text. The same table provides Search and saved views on Set menus, Print agents and Access roles, with their existing headers and row actions.

## Build and checks

1. Use the shared `active-tools-only` table option on Devices, Card readers, Set menus, Print agents and Access roles. Keep Search and filter definitions in place so the table can apply active choices below the threshold and preserve the view in storage. The table hides the chooser and Filters button, defers restoring a saved view while first opened short, and keeps default columns while short. Test Search, filter removal and focus in the shared table. Test phone geometry, tags and the actions heading there too.
2. Verify the Devices toolbar on a large list, active choices and default columns after a live shrink, and the filter-tag-only empty profile link. Remove the tag and verify the Devices address and unscoped list return. Show the dash for an unreported battery in the existing Battery cell and keep the missing-value text accessible.
3. Use the existing source scan in `scripts/dashboard-table-customisation.test.ts` to check the main tables' shared threshold binding. Keep exact path-and-label entries for tables still awaiting adoption and for the existing exceptions. Delete the binding in a disposable copy to prove the guard. The scanner cannot follow variable scopes or check the runtime row count.
4. Run the changed Dashboard and shared table checks. Compare Devices and Set menus at 390 px and desktop in both themes and languages. Include the empty linked profile and short and long Devices lists. Update A1851 and the bilingual staff guides. The remaining lists with filters, paging or report-specific tools and the Orders filter row have later cuts. PR line `Design rule change: none`.

The shared change adds one table setting and moves the existing toolbar styles beside the filter-tag styles. The test changes cover the rendered behavior and the root guard, including fixtures for nine rows and the list of tables still to move.
