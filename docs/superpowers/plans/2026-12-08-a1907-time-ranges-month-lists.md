# A1907 PR 3 · Time ranges and Spanish month lists

Staff see `10:00–17:00` in every language and see `enero` in Spanish month pick lists, including VAT return. The owner chose both on 8 Dec at 09:49. The record is `desk/done/20261208-0119-k-time-ranges-month-lists.md`. Calendar and attendance headings from PR 2 are on main in #5535.

## Current design

- Use **Time range** and **Month in a pick list** in `DESIGN.md` (owner, 8 Dec). Those text rules take precedence over spacing and month labels in earlier pictures.
- Keep the till `ca`–`ce` drawings, till redesign §§7.14–7.15 (27 Nov), and Dashboard’s `hX-dash-my-hours-1440.png`, one-of-each Round 13 (2 Dec). Keep Calendar’s `q1b`–`m1` drawings and Calendar §3 (29 Nov), Seasons’ `b1`–`b3` and its 29 Nov spec, and the dashboard report controls from one-of-each Rounds 11–12 (2 Dec). Where the current drawings have no entry, use the screen on main and apply the owner’s 8 Dec wording. Set aside the till’s 25 Nov Check your times picture.

## Pieces used

- Keep the current row, dialog and clock labels in `packages/workforce/src/hours-ui/` and `apps/till/src/widgets/till-clock-out-sheet.ts`. Keep the schedule cards and Calendar painters. Reuse the wall times these surfaces already calculate. Keep `wt-combobox.ts` and `formatMonthName` for Seasons and VAT return, with the VAT option values `01`–`12` and all quarters as before.
- The search `rg -n 'formatTimeRange|–|\\u2013' apps packages -g '*.ts' -g '!*.test.ts'` found no shared time-range formatter and found the inline copies below. Add `formatTimeRange(start: string, end: string): string` in `packages/shared/src/date-time.ts` and export it through `index.ts`. It joins two already-formatted clock labels. Export its separator for existing range markup with two separately tagged endpoints. Keep dates on overnight attendance endpoints, exact `datetime` attributes and the staffing badge’s no-wrap treatment.

## Build and check

1. Start with failing browser assertions in Workforce `hours-approval-queue.test.ts` and `hours-view.test.ts` for compact text on finished and overnight ranges. Update the till clock-in test’s planned overnight shift, and pin the clock-out preview range in `till-app.clock.test.ts`. In Dashboard `vat-return-screen.test.ts`, check `enero` and `diciembre` with options still valued `01` and `12`. Keep the download assertions. Watch those checks fail on today’s text. Pin the shared join of `22:00` and `02:00` in `date-time.test.ts`.
2. Use the formatter or its separator in Workforce `hours-{approval-queue,view,day-dialog}.ts`, Till `screens/{till-clock-in-screen,till-schedule-screen}.ts` and `widgets/till-clock-out-sheet.ts`, and Dashboard `widgets/hours-record.ts` and `screens/{my-schedule-screen,business-day-start-editor}.ts`. Preserve the wording for an ongoing shift. Switch `screens/vat-return-screen.ts` to the bare month name in Spanish, keeping the other locale labels and period identifiers.
3. Route existing compact strings through the same formatter in Staffing `dashboard/{format,open-slots-menu,rota-cards,rota-format,slot-picker,staffing-grid}.ts` and Venue Service `dashboard/{clock-change-conflict,opening-hours-day,opening-hours-month,paint-grid,period-hours-summary,week-rows,strings}.ts`. Supply the already joined range to the Calendar’s translated closed and named phrases. Leave date ranges, prose times, exports and clock arithmetic as they are.
4. Run the changed test files, the Staffing grid/month and Calendar day/month/week cases, the date display and English guards, and scoped types at the normal gate. Check actual English and Spanish renders of To approve, My hours, Calendar/Staffing and the VAT picker at 390 px and desktop in both themes. Send the pictures to Lane P and request the owner’s picture clearance. Update the helper entries in `docs/developers/{shared-pieces,design-system}.md`, and pass the two `Design rule change:` lines to Lane P. A1907 has no current backlog entry to retire (`rg -n 'A1907|Dates shown one way' docs/backlog.md docs/backlog`).

Expected diff is about 105 added and 95 removed production lines, and 30 added and 10 removed test lines. Existing markup and endpoint handling stay in their callers. No new UI piece, dependency, data changes or fiscal filing work.
