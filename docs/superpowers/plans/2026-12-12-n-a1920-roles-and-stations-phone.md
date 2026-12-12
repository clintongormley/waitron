# A1920 cut 6 · Staff roles, Access roles and Prep stations on a phone

Cleared by the watcher on 12 Dec 2026 at 02:14 with three changes, all included here: details on one line joined by ` · `, screen links separated by commas, and fewer repeated checks. At 05:01 the same day, after lane P's read of the pictures, the watcher had the Prep stations note moved below the details, where Printers draws it.

**Outcome:** on a phone, a manager reads each staff role, access role and prep station as one row, with no sideways scrolling, and opens it from its row or its ⋮ menu. The rows appear wherever the table is 48 rem wide or less (768 px at the browser's normal text size); where the table is wider it is unchanged. Before this, Staff roles and Access roles scrolled sideways at 390 px; Prep stations did not, but squeezed its columns to fit.

Part of "5 onward" in `docs/superpowers/plans/2026-12-07-d-a1920-phone-list-rows.md` (main). These three come first because they are flat lists with no drag, no inputs and no open pull request on their files.

## Current design
- DESIGN.md, **List rows**, and the right halves of the pictures in `mockups/2026-12-07-phone-rows/` with `NOTES.md`: bold name, status at the end, muted details under, ⋮ kept. Owner, 7 Dec 13:54: "Yes, every list (Recommended)".
- The wide tables keep their own approved drawings: Staff roles `mockups/2026-12-01-staff-roles-works-in/list-desktop` (1 Dec), Prep stations `mockups/2026-11-29-prep-stations/` (29 Nov). Access roles has no drawing, so its wide table stays as built.
- **Set aside:** `list-390.png` of 1 Dec and decision "on a phone the columns stay as on desktop" in `2026-12-01-staff-roles-works-in.md` line 60. The 7 Dec answer is newer.

## What each row shows
| List | Name line | End of the name line | Details, one grey line joined by ` · ` |
| --- | --- | --- | --- |
| Staff roles | colour square, name | nothing (it has no status) | `Works in: Kitchen, Upstairs bar` · `People: Marta Ruiz`, or just `No people` when nobody has the role |
| Access roles | name | nothing | `People: 3` |
| Prep stations | colour square, name | nothing | `Tickets printed on: Epson, Star` · `Shown on: Bar display, Pass` (still links, separated by commas) · `Held at the pass: Yes`, only when it is yes; then, on its own line below, today's note if there is one (`Closed for today → Grill`), as Printers does |

- The words before each colon are today's column headings, and the values are today's cells, so there are no new strings and every language works. "Everywhere", "No places", "No people", "No printer" and "None" are shown as in the wide cells.
- The station note goes on its own line below the details, not at the end of the name line: it names another station and is too long for the end, as Printers does with its problem text (DESIGN.md, "Printers and Devices on a phone").
- "Held at the pass: No" is left out on a phone. It is the usual case.

## Pieces used
- The row: `wt-data-table`'s `phoneRow` (`packages/ui/src/components/wt-data-table-phone-row.ts`), for the layout, the 48 rem switch, the hidden headings and the missing column chooser.
- Everything else is what the lists use today: page header and Add button, Search (Access roles), Filters (Staff roles), `wt-row-actions`, row links, `ListRefusalActions`, the colour squares, loading, empty and failed-load displays.
- No new option, format or string. Search run: `git grep phoneRow -- apps packages`. One helper was added during the build: `phoneRowLabelled`, in the shared phone-row file, keeps each label whole and beside the first word of its value where the two fit on one line. All three lists use it.

## Build
1. `packages/staffing/src/dashboard/staff-roles-screen.ts`: add `phoneRow`, reusing `worksInCell`, `holderNames` and one function for the square and name, shared with the Name column.
2. `apps/dashboard/src/screens/access-roles-screen.ts`: add `phoneRow` with the name and people count.
3. `packages/venue-service/src/dashboard/station-table.ts`: add `phoneRow`. Reuse the square and name, and move the note out of the name on a phone. Limit the `table-head` and `station-cell` tight spacing to the wide table, because those outside rules would override the shared phone row's spacing. Screen links have nothing between them outside the wide cell's grid, so on a phone separate them with commas inside the details line (design-system.md:417), with no stacked layout.
4. Guides, English and Spanish: `staff.md` ("the **Works in** column") and `kitchen-service.md` ("shows **Yes** or **No**", and "Follow a name under **Shown on**", en line 498, es line 546) say what the list shows at both widths. The pass sentence does not promise a **No**, which the phone leaves out.
5. `docs/developers/shared-pieces.md` and `design-system.md`: describe `phoneRowLabelled`.
6. A dated pointer at decision 4 of `2026-12-01-staff-roles-works-in.md`: the phone part is replaced by the 7 Dec answer.

About +75 product lines and +110 test lines. About 2.5 hours to the PR.

## Tests (each starts red)
- The test browser is 414 px wide by default, so these suites turn into phone rows once the option is on. `staff-roles-screen.test.ts` and `station-table.test.ts` set 1280 px before each case, and `prep-stations-screen.test.ts` does the same; its "Routing handover" cases run at 390 and 1280 px and now check the wide headings only at 1280 px, and the other checks stay as they are. New phone cases set the page to 390 px and wait for the table's `phone-rows` mark before checking anything.
- Per-screen cases cover only that screen's own row content; the shared table's suite owns clipping, row opening and ⋮ in view.
- `wt-data-table.test.ts` at 390 px: a label stays on one line with the first word of its value, wherever the line breaks fall. The per-screen cases check only that each label uses the no-break spaces.
- `staff-roles-screen.test.ts` at 390 px: a role's row shows its name, places and people, or "No people" without the label. A read-only viewer's row has no link or menu. "keeps the People names visible beside actions on a phone" checks the old columns; it now checks the same names in the phone row.
- `access-roles-screen.test.ts` at 390 px: name and people count.
- `station-table.test.ts`: "keeps the table with its read-outs inside … 390px" splits in two. At 390 px the printers and screens are shown inside the row. The heading-wrap and narrower-than-unwrapped checks stay for the wide table at 800 px, with longer printer and screen names so they can still fail there; proved by removing `wrap-to-fit`. New: the closed-today note is on its own line below the details, with a gap of half `--wt-space-1`; "Held at the pass" shows only for the station that has it. In `prep-stations-screen.test.ts`: two screens on one station do not run together, and a screen link opens the device, not the station.
- Every case whose width or check changes is listed in the PR under "Changed test checks".
- The three a11y files check both the wide table (1280 px) and the phone row (390 px), in both themes.

## Pictures, rules written first
Before and after, at 390 and 1440 px, English and Spanish, light and dark, plus one menu open per list at 390:
- P1 nothing scrolls sideways at 390.
- P2 name and details start at the same left edge as Users and Periods (29 px).
- P3 ⋮ in view on every row.
- P4 1440 px pictures identical to main.

They go to lane P, then the owner. If #5791 lands first (it edits the shared phone-row file), they are retaken.

`Design rule change:` the List rows line that names the lists using phone rows gains Staff roles, Access roles and Prep stations; Current drawings → Staff roles drops `list-390`. No rule changes.

## Not in this cut
Departments and zones (drag grips, its own cut), Routes (a grid), and every other list. Proposed order for the rest, one plan each:
7. Orders, Invoices, Fiscal filing (after #5791, which is changing the same rows).
8. Departments and zones.
9. Menus, Set menus, Extras and Options.
10. Alerts, Print agents, Print queue, Modules.
11. Units, Translations, Themes, Servers, a menu's versions.
12. Bookings (with the two ⋮ entries in the queue) and Purchases, which draw their own cards.

Left alone as reports, grids or pickers: Handover intervals, copied bills, Card payment check, the sales tables, the device profile's printer grid, and the Add printer and customer search windows.
