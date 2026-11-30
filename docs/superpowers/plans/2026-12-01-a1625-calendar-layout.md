# A1625 slice 7 · Calendar layout and editors

[Calendar design](../specs/2026-11-29-calendar-redesign-design.md), §§4.2, 4.11, 4.13–4.15, 6, 8–9.
The watcher cleared this order on 1 December at 00:55 after Claude’s plan review. Each part can ship on
its own. Start each change with the named check failing, then implement and run it again.

## 7a · Staffing paint and role colours

Staff can pick a brush without moving the chip row, use block menus without covering the resize
edges, and read every role on a crowded day. Reserve the bold width in `paint-row.ts`. Opt the
block menus in `paint-grid.ts` and `staffing-grid.ts` into top-aligned side placement in
`paint-grid-parts.ts` (`placePopover`). Try the end side, then start. On a narrow screen keep the
menu on screen using the existing fallback when neither side fits. Suppress the open block’s hover
title. Other popovers keep their placement. Keep guide bands and hide covered labels between blocks.
Move staffing grid styles into `staffing-grid-styles.ts`. Expect `staffing-grid.ts` to finish near
850 lines, below its 1,000-line limit. Group `laneLayout`
in `packages/staffing/src/block-model.ts` per role ordered by `compareNamedLabels`. Keep the old
within-role overlap math, sum the role widths and allow grid-local scroll only above the available
width, at `--wt-tap-min` per lane. Add **Add staff role** to the staffing painter strings. Use
`firstUnusedCalendarColour` in `staff-roles.ts` for starter Team and call `createStarterStaffRole`
from `apps/server/scripts/demo-seed/seed-staff.ts` for the demo. Existing colours, Works in and name
ordering stay as saved. `paint-grid-parts.test.ts` owns side placement and fallback. The paint and
staffing grid tests check that their block menus ask for side placement and suppress the hover
title. `block-model.test.ts` covers grouped overlaps, and the staffing grid checks day width and
scroll. The staffing painters check stable chips and the localized button. `staff-roles.test.ts`
covers the starter colour. Provisioning and seed tests keep their own setup, import and demo
assertions, with import checking that a saved role keeps its colour. Run the paint and staffing
axe suites.
Estimate 190–240 product lines and 160–210 test lines, plus about 170 style lines moved.

## 7b · Keys and readable desktop Calendar

Share samples and the help-mode bubble in `calendar-key.ts` and the Year, Month and Week views.
Month and Week show their own red holiday text, purple special-day mark, Closed and Today. Week
uses `closedHatch` for striped zone closures. Add bilingual key wording in `strings.ts` and a
`help-guide.ts` link to a new marks section in `opening-hours.md`. In `opening-hours-month.ts` show
names on Mondays only, keep aligned bar slots on closed days, and ellipsize day names with the
full names in the pop-up. Use `--wt-tap-min` for Year days, month links and `season-chips.ts` targets.
Fit three months when four cannot fit, then fewer as needed. Verify marks, geometry and long
names with `opening-hours-{year,month,week}.test.ts`, `calendar-day-names.test.ts` and the view axe
suites. Compare desktop Month beside d1 and the keys beside q3 and s4. Estimate 160–220 product
lines and 110–160 test lines.

## 7c · Phone Month

In `opening-hours-month.ts`, show an in-month day per row below about 600 px. Use a season-tinted
date tag, Today label and outline, stacked bars and one localized row-order line reflecting Show,
including station rows. Fold the station Rows cue into that line. Keep the date controls, real
Select days checkboxes, Now mark and purple special-day marks without bridging stacked rows.
Make Up and Down move a day on the phone and keep the desktop seven-day movement. Extend
`day-picking.ts` only for the Month’s layout and leave other callers’ movement intact. Use the Month
browser and axe files to check dates, selection, arrow keys and no page-wide scroll at 390 px.
Compare beside d1. Estimate 160–220 product lines and 110–170 test lines.

## 7d · Opening hours editors

Move the existing actions to a sticky phone footer in `painter-frame.ts`, keeping one error line
above them. Move and reword the coverage line in `season-painter.ts` and add a localized date count
and list for special days. Put the special-day Name, Dates and Every year fields behind a phone
`wt-disclosure` in the new `special-day-details.ts`, with their draft and request handling in
`special-day-painter.ts` and the panel open for any field needing attention. Move the details out
early so `special-day-painter.ts` finishes near 1,900 lines, below its 2,000-line limit. Use Select days’ checkbox
styling for the 44 px Closed and Close the whole venue targets. Feed `add-dates-calendar.ts` the saved
month’s holiday, tint and Today marks using existing calendar helpers. Rename **Add period** in
`strings.ts`. Keep `savableAtOpen` for a new day prefilled from a holiday. An invalid or unchanged
draft stays quiet, with field feedback and retries as today. Cancel discards and the close cross
keeps its confirmation. Keep midnight wording and solid marks. Check both editors for sideways
scroll at 390 px. Exercise these behaviors in
`special-day-painter{,.save,.unsaved}.test.ts`, `season-painter.test.ts`, `painter-frame.test.ts`,
`add-dates-calendar.test.ts` and their axe suites. Estimate 240–320 product lines and 160–220 test
lines, plus about 110 lines moved out of the special-day painter.

For each PR, update both language guides and any affected design-system notes, retaining the
anchors and Rota steps. Run the guide link and content tests. Check A1669’s changes to shared
Calendar files and keep both behaviors. Screens go to Lane P and then the owner, with desktop and
390 px comparisons in light and dark. Keep captures out of git. Record remaining parts in the
backlog after each PR and remove A1625 after the last. Station last-orders rules, booking counts,
migrations, fiscal code and the till are outside this work.
