# Periods: headings under each department, and the period running now

On 1 December 2026 the owner asked for two changes to the Periods page (`/periods`):

- "the table headers should be repeated under each department instead of sitting in their own
  table at the top";
- "we should show which period is active now".

The owner approved the desktop frame below ("yes it does") and added "the open period in the deli
should also be marked now": every department's running period is marked, whichever department it
is in. The 14:30 frame was drawn to show that and shown to the owner.

**Frames:** `~/waitron-campaign-shared/mockups/2026-12-01-periods-headings-now/` (never committed):

- `before-desktop.png`: the page today, the owner's own screenshot.
- `desktop-2130.png`: the approved frame, at 21:30 on a winter evening: Dinner is running and the
  Deli is closed.
- `desktop-1430.png`: the same page at 14:30, with Lunch and the Deli's Open both running.
- `phone-390-2130.png`: the phone cards at 21:30, drawn after the approval to match it.
- The `.html` file beside each picture drew it. The column widths in the frames are drawn by hand;
  the table keeps working out its own.

**Code:** `packages/venue-service/src/dashboard/periods-list.ts` and `periods-list.styles.ts` (the
page), `strings.ts` (English and Spanish), `packages/venue-service/src/menu-timetable.ts`
(`readOpeningHoursModel`, `resolveDepartmentService`), `menu-timetable-types.ts`
(`OpeningHoursModel`), and `packages/ui/src/components/wt-data-table.ts` (the shared table).

## 1. Decisions

1. **The column headings repeat under each department name, in one table.** Today the page is one
   `wt-data-table` whose department rows sit between period rows, so the headings appear once, at
   the top (`before-desktop.png`). After the change the table draws no heading row at the top; each
   department's name band is followed by its own heading row, then its periods.
   - It stays **one table**, not one table per department, so the columns line up from one
     department to the next and there is one Customise columns button. Separate tables each work
     out their own column widths.
   - The shared table gains an option for this, for example `rowRepeatsHeadings: (row) => boolean`,
     naming the rows a heading row follows. Periods passes it for department rows. Periods offers
     no sorting, column filters or heading help badges, so the option need not support them; its
     entry in `design-system.md` says so.
   - A screen reader still names the column of every cell. Check it in the browser's accessibility
     tree, not by reading the markup.
   - A department with no periods keeps its band and its "No periods" note, with no heading row
     under it. The owner was not asked about this case; this spec decides it.
   - Phone width (below 600 px of content) already groups cards under department headings and has no
     column headings; it is unchanged by this decision.
2. **Each department's running period is marked "Now".** The running period is the one the till is
   serving in that department at this moment: `resolveDepartmentService`'s `periodId`, the answer
   order pricing and dish routing also take (`apps/server/src/working-order-pricing.ts`,
   `routing-store.ts`). It reads the day through `resolveDepartmentDays`, so a special day and the
   season in force count. The server works it out, never the browser.
   - `readOpeningHoursModel` adds `runningPeriodId: string | null` to each department, from
     `resolveDepartmentService` at the read's own `at`, passing the clock it already holds.
   - The mark moves on when a period starts or ends, without a reload. The model also carries the
     earliest moment any department's answer can next change (the end of a running period or the
     start of the next one); the page re-reads the model then, as a passive read.
3. **A department with nothing running says "Closed now"** beside its name, on desktop and phone
   (`desktop-2130.png`, Deli).
4. **When the box cannot read its clock** (`clockReadable: false`), nothing is marked and no
   department says "Closed now".
5. Viewers, who cannot edit periods, see the marks too.

## 2. How it looks

Desktop (`desktop-2130.png`, `desktop-1430.png`):

- **Department band:** the full width of the unpinned columns, on `--wt-color-bg`, as today. The
  name is bold, one step above the row text. There is more space above the name than below it, so
  each band reads as the start of a new block; the first band has less space above it. A line of
  `--wt-color-border` separates a band from the rows above it.
- **Heading row under each band:** the same labels, weight and colour as today's heading row, on
  `--wt-color-surface`, with a `--wt-color-border` line above and below. The pinned Actions
  column's heading cell repeats with it.
- **"Now":** a label straight after the period's name, on the same line: `--wt-color-primary` fill,
  `--wt-color-on-primary` text, bold, a step smaller than the name, fully rounded ends. The running
  period's name is bold. The row has a 4 px `--wt-color-primary` bar on its leading edge, inside
  the first cell, which stays while the row is hovered.
- **"Closed now":** after the department's name in its band, `--wt-color-text-muted`, normal
  weight, a step smaller than the name.

Phone (`phone-390-2130.png`):

- "Now" after the name in the card's title line, the same label as on desktop, and the same 4 px
  bar on the card's leading edge.
- "Closed now" after the department's heading, muted and normal weight, as on desktop.

Wording: **Now** / **Ahora**, **Closed now** / **Cerrado ahora**.

## 3. Tests

- The shared table: a heading row follows each row the option names and none is drawn at the top;
  the columns stay one set of widths; an axe test of the repeated heading rows in both themes.
- Periods: the running period of each department is marked from `runningPeriodId`; "Closed now"
  when it is null; neither when the clock cannot be read; the page re-reads at the moment the model
  names and moves the mark; the phone cards carry the same marks.
- The server: `runningPeriodId` agrees with `resolveDepartmentService` on an ordinary day and on a
  special day whose hours differ from the season's week, and the next-change moment is the end of
  the running period, or the next period's start when none is running.
- The built page at 1280 px and 390 px, light and dark, beside the frames, before landing.

## 4. Documents

- `docs/developers/design-system.md`: the Periods page section and the `wt-data-table` row (the
  new option).
- The Periods section of the opening-hours guide (`{#periods}`), English and Spanish: one sentence
  saying "Now" marks the period each department is serving at the moment.
