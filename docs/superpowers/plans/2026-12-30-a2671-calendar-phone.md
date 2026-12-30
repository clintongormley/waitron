# A2671 · Lane D · Edit Calendar hours on a phone

## Reuse search

- `rg -l 'ColumnStroke|CopyChooser|startHoldTimer|dayStrip|dayList' packages -g '*.ts' -g '!*test*'` · Extend both grids’ menus and dragging in `paint-grid-parts.ts` using `packages/ui/src/gestures.ts` as in `day-picking.ts`.
- `rg -l 'day strip|day list|wt-choice-tile|wt-answer-row|painter-frame' docs/developers` · No miniature timetable. Answer rows lack colour slots. Build `painter-day-strip.ts` on choice tiles and `painter-day-list.ts` with `rowLinkChevron` (`packages/ui/src/row-activate.ts`). Export both via `painter.ts` for all editors.
- `rg -l 'paintStretch|layerZonePaint|resizeBlock|periodStepper|calendarKey' packages/{venue-service,staffing}/src/dashboard -g'!*test*'` · Keep `paint-model.ts`, `day-paint.ts`, Staffing’s `block-model.ts`, `packages/ui/src/period-stepper.ts` and `calendar-key.ts`. Preserve permissions, saves and business-day boundaries.

## Current design

Owner, 30 Dec 2026 (D queue, “lgtm”) · `~/waitron-campaign-shared/mockups/2026-12-30-calendar-phone/design.md` including **Not drawn**, `rules-check.md` builder remarks and `critique.md` F11. Frames below supersede overlapping 29 Nov Calendar drawings (§§3–4, especially §4.2) and Online booking 05’s phone layout and instructions. Notify K (third choice, A2630) through the watcher when PR 1 lands.

## Pieces used by file

`packages/venue-service/src/dashboard/` (PR 3 uses `packages/staffing/src/dashboard/`) · `painter-frame.ts` pins actions and refusals, `painter-parts.ts` supplies switch and arrows, `hours-view.ts` and `packages/shared/src/date-time.ts` format dates and times. From `packages/ui/src/` use `first-read-notice.ts`, `empty-read-message.ts` and `components/wt-*.ts` (modal, combobox, number-stepper, row-actions, button, form-actions, help-tooltip).

Each PR · Watch named cases fail then pass, one run at a time (`pnpm exec vitest run --maxWorkers=2`, headless Chromium). Replace instructions at every width with linked Help in six languages (`strings.ts`). Rewrite five guides (en, es, ca, ca-ES-valencia, gl) and run `apps/server/src/guide-content.test.ts`. Before pushing send P both themes at 1440/768/390/360 including Spanish at 360. P alone edits DESIGN.md (14:29). Include `Design rule change:` in each PR and file its section with P’s pass at the gate.

## PR 1 · Season hours and zones · 01–07, 09–10, 16–19, 90–91, 95–96

`season-painter.test.ts` · Below 720 px wide **or** 480 high, show one area picker, seven spoken day buttons and one list, two columns sideways. Tap rows or prefilled gaps, never paint. Whole-day Closed stays fixed. Zones edit closures only. Copy starts disabled. Refusals reveal and mark day and row. Read-only shows Close alone.

`paint-grid.test.ts`, `paint-grid.keyboard.test.ts`, `season-painter.unsaved.test.ts` · Extend `paint-grid-add-hours.ts` for 15-minute Add/Change, replacement preview and Delete. Reuse `period-editing.ts` with Save. Hide pencil for Closed. Only outer Save stores hours. Wide blocks and empty hours open this window. Keep keyboard edits and mouse painting. Show handles on hover/focus. Simulate tablet swipe (scroll) versus hold then drag (paint). Check exports in `painter.test.ts`. Add backlog entry and dated spec pointer.

```text
Land-check:
product: 950-1450
tests: 450-750
files:
- packages/venue-service/src/dashboard/paint*.ts
- packages/venue-service/src/dashboard/season-painter*.ts
- packages/venue-service/src/dashboard/period-editing.ts
- packages/venue-service/src/dashboard/strings*.ts
- apps/server/src/guide/*/opening-hours.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/superpowers/plans/2026-12-30-a2671-calendar-phone.md
- docs/superpowers/specs/2026-11-29-calendar-redesign-design.md
- docs/backlog.md
```

## PR 2 · Special-day hours · 11–12d except 12b, 20, 92

`special-day-painter.test.ts` · In `special-day-phone.ts` put `special-day-details.ts` first, folded only when saved. Scroll the Add dates calendar into view. Check zero, one and seven dates and Spanish buttons at 360. Put dated venue ticks above areas, scrolling with wide columns, ⋮ at right. Reopening restores hours. Confirm **Delete special day** removes all dates.

`special-day-painter.paint.test.ts` · Close one department on one date. Deleting a period closes those hours. Deleting Closed restores the season. Zones allow Open/Closed, no Delete on usual closures. Copy needs multiple dates. Follow the season replaces Clear.

```text
Land-check:
product: 430-740
tests: 280-490
files:
- packages/venue-service/src/dashboard/special-day-*.ts
- packages/venue-service/src/dashboard/add-dates-calendar*.ts
- packages/venue-service/src/dashboard/paint*.ts
- packages/venue-service/src/dashboard/strings*.ts
- apps/server/src/guide/*/opening-hours.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
```

## PR 3 · Staffing · 08, 08b, 12b

`staffing-season-painter.test.ts`, `staffing-special-day-painter.test.ts`, `staffing-grid.test.ts` · Reuse PR 1’s frame, strip, list and gestures. `staffing-day.ts` shows Open for departments, Orders for stations. Edit overlapping roles, counts and times. Offer `staff-role-dialog.ts` without eligible roles. Keep name and dates read-only (`packages/staffing/src/staffing-types.ts:58` lacks “every year”). Edit one area’s whole date. Delete reduces staff. Check Copy, Clear and Follow the season, including empty “Follows the season”.

```text
Land-check:
product: 420-740
tests: 270-480
files:
- packages/staffing/src/dashboard/staffing-*.ts
- packages/staffing/src/dashboard/painter-parts.ts
- packages/staffing/src/dashboard/strings*.ts
- apps/server/src/guide/*/opening-hours.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
```

## PR 4 · Month and Week header, Today and F11 · 13–15

`season-chips.test.ts`, `opening-hours-screen.test.ts` · Swipe one phone row from the current season without changing Week. Move key below days. Keep Top/Bottom and existing day box (14b). Open at top. Only Today scrolls to the day or Year’s current month, even within the same period. Put new scrolling in `calendar-navigation.ts` and shrink `opening-hours-screen.ts`. `opening-hours-week.test.ts` · At 1280 show Lunch and Dinner alone when times won’t fit. Remove A2671. Real phones stay with A720.

```text
Land-check:
product: 100-220
tests: 100-210
files:
- packages/venue-service/src/dashboard/season-chips*.ts
- packages/venue-service/src/dashboard/calendar-navigation.ts
- packages/venue-service/src/dashboard/opening-hours-screen*.ts
- packages/venue-service/src/dashboard/opening-hours-month*.ts
- packages/venue-service/src/dashboard/opening-hours-week*.ts
- packages/venue-service/src/dashboard/opening-hours-year*.ts
- apps/server/src/guide/*/opening-hours.md
- docs/backlog.md
```
