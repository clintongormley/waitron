# A1920 cut 5 · Periods on a phone

Read one row per period, under its department, with hours, menus, calendar links and the existing edit and delete controls. This cut covers the Periods list. Calendar, the period editor, and the rules that decide which period is running are outside it.

## Current design

- Use DESIGN.md’s List rows rule and the right halves of the 7 December phone comparisons, especially the shared title, status, details and menu pattern. The owner approved this pattern for every dashboard list at 13:54 on 7 December, “Yes, every list (Recommended)” (`desk/done/20261207-1148-p-a1906-phone-rows.md`). Apply it to the Periods phone cards.
- Keep the grouping, marks and wide table from `mockups/2026-12-01-periods-headings-now/desktop-2130.png`, `desktop-1430.png` and `phone-390-2130.png`, and [Periods headings and Now, §§1–2](../specs/2026-12-01-periods-headings-and-now.md), approved on 1 December. The 7 December rule replaces the separate card renderer. Use the 1 December drawings for the content and the wide headings instead of `p1` and `p2` from 29 November.

## Pieces used

- `wt-data-table.ts` and `wt-data-table-phone-row.ts` draw the department and period rows, use the existing width boundary and keep the real period address and pinned `wt-row-actions.ts` menu. Reuse the existing period swatch, Now badge and bar, Closed now label, `period-hours-summary.ts` hours and season links from `periods-list.ts`. The phone title contains the swatch and name, Now sits at the end, and the muted details keep the phone card’s hours, menu names and links in their existing order.
- Keep the shared `ListRefusalActions` banner through the table’s `row-refusal` slot, the existing No periods and No departments messages, and the same page header and Add period button. `rg -n 'phoneRow|rowRepeatsHeadings' packages/ui/src/components/wt-data-table{,-phone-row}.ts` finds the shared summary and repeated headings. Extend the existing phone heading style to cover repeated headings, which live in the table body. They stay available to assistive technology and appear on keyboard focus like the single header.

## Build and verification

- Start with a failing browser assertion in `packages/venue-service/src/dashboard/periods-list.test.ts` that Lunch uses the shared phone row at 390 px, while `Now` stays with Lunch and the empty department keeps its message. Keep the existing passive refresh, unreadable clock and four-pixel bar assertions. In `packages/ui/src/components/wt-data-table.head-and-cells.test.ts`, cover phone repeated headings’ visual hiding and keyboard reveal with names still in the accessibility tree. Keep the existing refusal offset case and assert the banner follows the department band when its headings are hidden.
- In `periods-list.ts` supply `.phoneRow` on the existing table. Reuse the current phone content helpers and remove `phoneList` and `phoneEdit`. In `periods-list.styles.ts` remove the second list’s layout and apply existing marks and detail styles to the shared row. Keep the calendar intro’s existing phone visibility. Make the heading-style adjustment in `wt-data-table-phone-row.ts` and keep the existing wide repeated headings and remembered columns.
- Keep `periods-list.editing.test.ts` assertions for phone row taps, separate calendar links, visible link refusals and action menus, updating the queries to use the table. Keep the phone delete case and `periods-list.a11y.test.ts` checks in both themes. Run the five `periods-list*.test.ts` files and the affected shared table test file. Update `docs/developers/shared-pieces.md`, `docs/developers/design-system.md` and the en/es `apps/server/src/guide/*/opening-hours.md` Periods sections. Run the guide checks.
- Open before and built Periods at 390 and 1440 px in English and Spanish, light and dark. Include a running period, an empty or closed department and an editor’s row menu. Send Lane P and the watcher the pictures and the Design rule change line for the owner’s decision.

Expected diff is +45–85 product lines and +35–70 test lines, plus the guide and catalogue edits. Count removals separately. No new table API or strings.
