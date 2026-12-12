# A1920 · One row per dashboard item on a phone

Ship the shared phone layout with Users first. Each cut fits three hours to its PR. Finish when every dashboard item list uses it, including module screens.

## Current design

- [DESIGN.md](../../../DESIGN.md), **List rows** and **Current drawings**. The right halves of the Users, Products, Printers and Floor plans comparisons in `mockups/2026-12-07-phone-rows/` and their `NOTES.md` carry the 7 Dec 13:54 decision. Set aside the older phone rows in Products b2, Printers p3 and Floor plans f1–f6. Devices m7 (A1851 Q9) and Card readers (A1854 Q5) were approved on 4 Dec. Use the current drawings for other screens.
- Keep the heading, Add, search, Filters and paging shown. The chooser appears in the wide table (watcher, 8 Dec 00:23). Owner, 7 Dec 18:07, quoted in Lane D `questions.md` by the watcher at 18:12: “keep the search bar and filter buttons no matter what the table size - it makes the interface uniform and we don't need to think about all of these special cases”. #5497 owns the row-count threshold. The 14:02 decisions put availability in Products’ ⋮ and zone links behind their set.

## Pieces used

- Move `apps/dashboard/src/widgets/phone-row.ts`’s renderer and styles into `packages/ui/src/components/wt-data-table-phone-row.ts`. Searches for `phoneRow|PhoneRows|layoutHiddenColumns` found one renderer with repeated screen setup. The optional `phoneRow(row)` callback provides title, trailing value and details. A report keeps its columns. Calculate the visible columns and first cell in the helper, with the table supplying its existing row controls. Skip phone layout for report tables.
- Reuse the table’s toolbar, header with focus reveal, paging and load/empty/refusal display, `row-activate.ts` links, selection and tree controls, pinned `wt-row-actions`, existing direct actions, `status-dot.ts`, `inherited-mark.ts` and existing time/price formatting. Use existing zone links for Floor plans.

## Build and verification

- **1. Shared and Users** (200–320 production / 150–240 test lines). Switch at 48 rem of the table’s own width, as in #5368. Keep the table’s separate 440 px tree behavior, chooser and saved wide columns. Use name / status / role · email in `staff-list.ts`. Migrate Device profiles and Card readers, and remove their phone-row layout code. Put the renderer and width logic in a separate file to keep `wt-data-table.ts` below 3,500 lines. Move the layout, hidden-table, first-frame and heading focus checks into the shared table suite. Check saved wide columns in `wt-data-table.view-memory.test.ts`. Users, Device profiles and Card readers test their summaries only, including a User with a missing role or email. Update the shared catalogue and the table layout entries in `design-system.md` and `conventions-ui.md`.
- **2. Products** (90–150 / 65–100). List landed in #5588. For the Tree, see the [phone Products Tree cut](2026-12-08-d-a1920-products-tree-phone.md). In `product-list.ts`, show item / formatted price including per-unit / category with variants or extras. Replace the 440 px product-row layout switch, retaining tree, folder, selection and drag controls. Keep the wide switch. Reuse `product.mark_available` / `product.mark_unavailable`, `change-availability`, pending state and existing refusal feedback. Check weighted pricing and refused or pending changes in `product-list.test.ts` and `product-browser.test.ts`.
- **3. Printers and Devices** (100–170 / 65–110). In `printer-list-presentation.ts` and `printers-screen.ts`, use name / status / print purposes. In `devices-screen.ts`, use m7’s profile/printer/reader details and last-seen/battery status. Check links and menus in the screen suites.
- **4. Floor plans** (90–145 / 65–100). Replace the 600 px cards in `floor-plans-screen.ts` with one shared table per department at the phone boundary. Show set / Default / periods · zones with counts. Use the Products Tree’s shared expand control to reveal a set’s zone links. Keep read-only zone text and wide grids. See the [Floor plans cut](2026-12-10-d-a1920-floor-plans-phone.md).
- **5 onward. Other lists** (each cut 90–180 / 40–90). Check app and module routes and nested lists. Cover catalog, menus/publications/structure, roles, departments, periods, stations, languages/themes, orders, invoices, alerts, filing, handover/backup, devices and print work. Reports (including Sales, Overview, Planned vs actual and Adjustment totals), form grids and pickers retain their own layouts. Record a phone check for every item list. See the [Staff roles, Access roles and Prep stations cut](2026-12-12-n-a1920-roles-and-stations-phone.md), the [Departments and zones cut](2026-12-12-n-a1920-departments-and-zones-phone.md), the [Menus, Set menus, Extras and Options cut](2026-12-12-n-a1920-menus-and-extras-phone.md) and the [Alerts cut](2026-12-12-n-a1920-alerts-phone.md).

Start each cut red. Verify en/es at 390 and 1440 in both themes, update affected guides and backlog, and send Lane P the pictures and `Design rule change:` line, including the moved helper path.

The [A2034 cut (b) plan](2026-12-13-d-a2034-remaining-phone-lists.md) covers Units, Translations,
Themes, Servers and Scheduled versions. Cut (c) covers Bookings, Purchases and the nested Units
products list.
