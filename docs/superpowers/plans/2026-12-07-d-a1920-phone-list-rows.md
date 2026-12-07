# A1920 · One row per dashboard item on a phone

Ship the shared phone layout with Users first. Finish when every dashboard item list uses it, including module screens. Reports retain their sideways-scrolling grids. Each cut fits three hours to its PR.

## Current design

- [DESIGN.md](../../../DESIGN.md), **List rows** and **Current drawings**. Use the right halves of the Users, Products, Printers and Floor plans comparisons in `mockups/2026-12-07-phone-rows/` and their companion `NOTES.md` (7 Dec, 13:54). Set aside the older phone rows in Products b2, Printers p3 and Floor plans f1–f6. The 7 Dec decision serves as the spec for those comparisons. Devices `m7` (A1851 Q9) and Card readers (A1854 Q5) were approved on 4 Dec. Use the current frames for other screens and the same row pattern throughout. Get a drawing cleared first where the screen has no approved design.
- Keep the heading, Add, search, Filters, chooser and paging shown in the comparisons. The owner’s 18:07 decision keeps search and Filters visible at every list size. Lane E #5497 owns the threshold change. The 14:02 decisions put availability in Products’ ⋮ and zone links behind their set.

## Pieces used

- Move `apps/dashboard/src/widgets/phone-row.ts`’s `phoneRow` renderer and styles into a sibling of `packages/ui/src/components/wt-data-table.ts`. `rg 'phoneRow|PhoneRows|layoutHiddenColumns'` found the existing renderer and its per-screen setup. An optional `phoneRow(row)` callback provides title, trailing value and details only. Share the dashboard’s 48 rem drawer boundary so a narrow pane on a tablet above it still uses columns.
- Reuse `wt-data-table`’s toolbar, sorting, filters, rows, paging, loading/empty/refusal display, selection and tree controls. Preserve activators from `row-activate.ts`, pinned `wt-row-actions`, existing direct actions, `status-dot.ts`, `inherited-mark.ts` and existing time/price formatting. Use the existing `wt-dialog`, `zoneRow` and `layoutPath` for opening a floor plan through its set.

## Build and verify

- **Shared and Users** (200–320 production / 150–240 test lines). Use `staff-list.ts` for name, status and role · email. Migrate `device-profiles-list.ts` and `reader-list-columns.ts` from their pane-width layout. Keep the existing sort actions available in the shared chooser on touch, with no second toolbar. The chooser keeps the same saved wide columns. Phone summaries stay fixed. Put layout code outside the table’s 3,500-line cap. Start red in `wt-data-table.scaled.test.ts` and `wt-data-table.view-memory.test.ts`: name, actions and long details fit at 390 px, keyboard focus reaches the existing controls, an 820 px tablet keeps columns with a 390 px pane, and switching widths preserves sort, filter and column choices. `staff-screen.paging.test.ts` covers the real query.
- **Products** (90–150 / 65–100). In `product-list.ts`, show name and formatted price, including per-unit, with category and applicable variants or extras. Replace the phone photo and switch with the approved summary and use the existing `change-availability` action in ⋮. Keep List and Tree controls, selection and the wide switch. Exercise a weighted variant and a refused change in `product-list.test.ts` / `product-browser.test.ts`.
- **Printers and Devices** (100–170 / 65–110). In `printer-list-presentation.ts` and `printers-screen.ts`, show name, status and print purposes. In `devices-screen.ts`, use m7’s profile/printer/reader details and last-seen/battery status. Verify each existing link and menu in its screen suite.
- **Floor plans** (90–145 / 65–100). In `packages/venue-service/src/dashboard/floor-plans-screen.ts`, keep the wide grid and replace phone cards with set name, Default and periods · zones with counts. Tap a set to reach its existing zone links in one step. `floor-plans-screen.test.ts` covers link destinations and read-only access.
- **Remaining lists** (each cut 90–180 / 40–90). Cut catalog (menus, modifiers, units), team/venue (roles, departments, periods, courses, stations), then operations (orders, invoices, alerts, servers, queue, agents and pairing). Inventory app and module routes, including bespoke lists and tabs. Record a phone check for each item list and identify any report grid by purpose before closing the item.

Every cut starts red, verifies en/es at 390/1440 in both themes, updates affected guide steps and backlog, and sends pictures to Lane P with the PR’s `Design rule change:` line.
