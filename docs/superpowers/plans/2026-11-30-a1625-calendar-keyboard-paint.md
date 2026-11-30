# A1625 slice 6 — Paint Calendar hours with the keyboard

[Calendar design](../specs/2026-11-29-calendar-redesign-design.md), §4.10, §7–9, frame h1.
The owner chose “Yes, as drawn (Recommended)” for h1 on 29 November at about 14:51, as recorded
in item 13 of `~/waitron-campaign-shared/desk/approvals/a1625-calendar-owner-words.md`.

Managers can add, resize and remove hours from the keyboard in a season’s standard week and in a
special day, including zones. Keyboard edits go through the same draft and Save as a drag.

- **Reach a day or block.** In `packages/venue-service/src/dashboard/paint-grid.ts`, make each
  editable day body one Tab stop with the teal outline. Keep block buttons focusable by arrows and
  pointer, outside the Tab order. Up/Down order the day’s blocks by their start on its business-day
  ruler. From the day body, Down enters the first block and Up the last. Left/Right move to the
  next column’s block covering the focused block’s start clock time, or its day body. Left/Right from a day body moves to the next day body. Keep the
  existing block Enter menu and use the name “{period} {from}–{to}, {day}”. Handle keys on the day
  or block itself, letting forms, menus and closure ticks handle their own keys.
- **Add and resize.** In `paint-grid-add-hours.ts`, use a named popover placed by `placePopover`,
  labelled Period, From and To `wt-combobox` controls. Offer the allowed brushes (`paintable` or the
  block menu default), select the current brush or the first choice, and offer quarter-hour times
  plus the column’s exact changeover. Editable empty days accept Add. `closedAllDay` and read-only
  days do not. Focus the first editable field and keep the day outlined while the box is open.
  Escape stays inside the editor and, like Cancel, returns to the day. Changing the target or
  making the grid read-only closes the box. Check `stepSpan` before Add. A 23:00–01:00 span can
  cross midnight within the ruler, while crossing its changeover shows a field error under To and disables Add until corrected. Use
  `paintStretch` and the existing Closed rules. Shift+Up/Down moves the end to the previous or next
  quarter hour, including a closer changeover boundary. Keep the block if the move would erase it.
  A shortened block replaces its old span. An extension paints over what it covers. Focus the
  result covering the start, including a joined block, or the day if the result disappears.
- **Show the controls.** Give `painter-frame.ts` a hint slot filled only by editable Calendar
  hours in `season-painter.ts` and `special-day-painter.ts`. Put the pointer line and keyboard
  instructions with tokenized key caps under the title. Add localized keys in `strings.ts` and
  leave `painter.hint` word for word. Staffing keeps its existing pointer hint, per the watcher’s
  clearance on 30 November at 16:39. Add the keyboard steps to both
  `apps/server/src/guide/{en,es}/opening-hours.md` guides with `{#keyboard-painting}` and retire
  this slice from `docs/backlog.md`. Slice 7 keeps the Month and Week keys and the phone layout.
- **Prove it in Chromium.** Start with a failing real Tab and Enter case in
  `paint-grid.keyboard.test.ts`. Check arrow order across midnight, allowed brushes, Add after
  midnight and joining the prior block, off-quarter changeover, resize, Delete and Escape inside
  a modal. In `paint-grid.test.ts`, keep the labelled-menu and Delete assertions. Update the name
  and Tab assertions to the specified order, including reaching the next day from the menu and
  reopening on the next block with Escape, Down and Enter. The season and special-day painter
  suites now expect the visible hint and exercise the saved draft. Run the two existing staffing
  painter hint cases. Run the Add state in both themes in `paint-grid.a11y.test.ts`, the popover
  fallback and guide checks. Compare built 390 px and desktop screens in both themes and languages
  against h1 for Lane P and the owner. Point out the midnight behavior the spec added to h1.

Estimate 260–350 added product lines, 250–350 added test lines and a short guide edit per language.
