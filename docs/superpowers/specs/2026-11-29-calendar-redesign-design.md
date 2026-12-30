# The Calendar redesign: today, now, clear colours, one way around

> 30 December 2026. The [phone Calendar plan](../plans/2026-12-30-a2671-calendar-phone.md) updates the hours editors and the Month and Week header.

> Superseded for the Year/Month/Week switch and the painter's paint and zone rows by [2026-12-02-one-of-each-ui-design.md](2026-12-02-one-of-each-ui-design.md) round 10, 2026-12-02.

Status: approved by the owner on 2026-11-29, from the mock-ups below. Backlog entry A1625.

## 1. Why

An Impeccable critique of the dashboard Calendar on 2026-11-29 scored it 21 out of 40
(`.impeccable/critique/2026-11-29T12-44-17Z__ice-src-dashboard-opening-hours-screen-ts-cb23bc3e.md`
in the main checkout, not committed). Two reviewers worked separately in the owner's Chrome on the
demo stack, read-only: one drove every view in both themes and at 390px, the other ran the
automated checker (blind inside shadow DOM, shown by a control) and a shadow-DOM-walking script for
contrast, italics and target sizes. The owner added their own points while choosing. What was found:

- **You cannot tell which day is today.** The Year marks it with an underline only
  (`opening-hours-year.ts`, `[aria-current="date"]`) and opens on January.
- **Nothing shows which period is running now** (A1625: the owner extended Lunch and could not see
  that the pre-lunch Bar period was still on).
- **Colour means different things in different places.** A holiday is a red outline, which reads as
  a warning; a special day on a holiday adds a red dot. The Month's bars fall back to Waitron's teal
  (`opening-hours-month.ts`, `.segment`, because `joinPlacedRanges` drops the period), while the Week
  draws periods in their own colours. Every new period, season and staff role takes the first unused
  colour starting at red (`firstUnusedCalendarColour` in `calendar-colours.ts`, and the server's own
  copy in `menu-timetable.ts`), so a venue's first period, usually its longest, is red.
- **No key.** Red outline, purple outline, dark fill, the season line and pale versus strong blocks
  are never explained.
- **Getting lost.** Twelve places (Year, Month, Week, two hours editors, the Staffing month and its
  two editors, Rota, three pop-ups) behind three tabs whose destination depends on where you came
  from: Rota never keeps your week and moves the sidebar to Team; closing an hours editor reached
  from Staffing lands on a Month; the season's hours are a small link in the day pop-up.
- **Staffing and Rota are unclear.** The Staffing month is blank until staffing is painted, with no
  word on what to do; the Rota does not say what must be set up first. Owner: "what's the
  difference between staffing and rota? should these two views even be here or should they be in
  the team section?"
- **Zones and prep stations are hard to find.** A zone's own hours hide in the editor's department
  drop-down; the day pop-up lists every zone and station at equal weight, so "Terrace 09:00–23:00"
  hides among identical lines; station hours come from Periods' Last orders, which the Calendar
  explains in one jargon sentence.
- **Selecting several days is hidden**: Year and Month, by Shift-click, Cmd-click or press-and-hold; a
  plain click opens the pop-up instead (`day-picking.ts`).
- **Painting needs a pointer.** A day column is `tabindex="-1"` and starts painting only on
  `pointerdown`; a focused block answers Delete only (`paint-grid.ts`).
- Smaller points: special-day Save turns teal with the Name empty; the special day's tick boxes are
  about 13px; the month repeats department names in every square; year squares are 32px wide; the
  hours editors never show the drag hint the staffing editor shows (`painter.hint` is rendered only
  by `packages/staffing/src/dashboard/painter-parts.ts`); "+ New period"; staff role dots grey in the
  staffing editor; the pop-up covers the month heading.

Checked and dropped: "Cancel throws away painted hours without asking" is deliberate. Cancel means
discard, the × asks first (`painter-frame.unsaved.test.ts`, "the Cancel footer discards the painter
instead of taking the close-cross path").

## 2. Decisions (owner, 2026-11-29)

1. **Holidays are red-letter days**: a red corner flag and a red number, no outline (frame `q1b`, A2).
2. **Every month names its holidays and special days** in a band at its foot, cards kept level.
3. **Special days keep a solid purple border, and every dashed special-day line becomes solid**
   (owner: "don't use a dashed/dotted line for special days, use a solid border").
4. **Today**: teal outline on the day, the current month's card outlined and labelled, the page
   opens on the current month, a Today button and a "Today is …" line (frame `q2`, T1).
5. **A one-line key** under the season chips (frame `q3`).
6. **Automatic colours start at blue**: blue, green, purple, amber, teal, pink, sky, brown, indigo,
   lime, magenta, cyan, orange, yellow, red, grey; red stays choosable; existing rows keep theirs;
   the demo is re-seeded in the new order (frame `q4`).
7. **The Month's bars show each period in its own colour**, as the Week does (frame `q4b`, P).
8. **Month and Week stay** ("it lets you scan for issues over the month or week. just fix the
   navigation").
9. **One Year | Month | Week switch replaces the three tabs**; it keeps the date; one Today button;
   a **Now line**; a time mark on today; editors close back to where they were opened (frame `s2`,
   top).
10. **Season chips on all three views** (frame `s3`). This extends A1669, which keeps them on the
    Year only.
11. **Staffing and Rota move to Team › Rota**, which gains Week | Month, a Staffing needs button and
    a setup-steps card. The Calendar becomes opening hours only (frame `s2`, bottom).
12. **Zones and stations**: a visible zone row in the editors, a day pop-up that shows only what
    differs, thin zone rows on the Week (frame `s4`).
13. **Painting from the keyboard** (frame `h1`).
14. **Department names once per row** in the Month; one row per day on a phone (frame `d1`).
15. **A Select days mode on all three views** (frame `m1`); **one special day covers all the ticked
    dates**, as today.
16. **Everything else in the critique is fixed too** (§4.14), as listed to the owner and agreed.

## 3. The frames

In `~/waitron-campaign-shared/mockups/2026-11-29-calendar-colour/` (HTML, `base.css` and PNGs; never
committed). Yellow notes explain; they are not part of the screen. Hours, holiday names and special
days in the frames are made up; the built screen reads the real ones. `q1-holidays` is superseded by
`q1b`; `s1-map` is the map of today's places, not a screen.

| Frame | Picture | Shows |
| --- | --- | --- |
| `q1b` | `q1b-holiday-flags.png` | Holiday marks; build row **A2** only |
| `q2` | `q2-today.png` | Finding today; build **T1** (top) only |
| `q3` | `q3-key.png` | Year with the key, the holiday/special-day band, today |
| `q4` | `q4-period-colours.png` | Week and Month in the new automatic colours (right half) |
| `q4b` | `q4b-month-open.png` | Month bars; build row **P** only |
| `s2` | `s2-nav.png` | S2a Calendar navigation; S2b Team › Rota with the steps card |
| `s3` | `s3-chips.png` | Season chips on Month and Week; the Week's today row and time mark |
| `s4` | `s4-zones-stations.png` | S4a editor zone row; S4b day pop-up; S4c Week zone row |
| `h1` | `h1-keyboard-paint.png` | Keyboard painting (see §4.10 on midnight) |
| `d1` | `d1-month-names.png` | Month names on Mondays; phone month |
| `m1` | `m1-select-days.png` | Select days mode on the Month |

`m1` and `s3` still draw department names in every month square; build §4.11 there too.

## 4. How it looks

### 4.1 Year: days and marks (`q1b` A2, `q3`)

- Day squares keep their season tint fill and size rules (§4.13 for size).
- **Public holiday**: the number is **bold and red** (`--wt-color-palette-red`); a **14px right
  triangle in palette red sits in the square's top-right corner**, its outer corner following the
  square's radius. On a closed (dark) day the number and flag use a light red that reads at least
  4.5:1 on the dark fill (the dark theme's palette red value, `#ff7a70`; add a token for it). No
  outline and no dot.
- **Special day**: a **solid 2px purple border** (`--wt-color-palette-purple`), bold number, as today.
  A special day on a holiday has both the purple border and the red flag and number; no dot.
- **Closed all day**: the dark fill with its own text colour, as today.
- **Today**: **white fill, 2px teal border** (`--wt-color-primary`), bold number in
  `--wt-color-primary-text`. A selected day keeps its teal fill (they cannot be confused: today is an
  outline, selection a fill).
- **The current month's card** has a **2px teal border** and, after its name, a pill "**This month**"
  (12px, bold, primary text on the pale primary wash, full radius).
- **The band at each card's foot**: a 1px top rule, 8px above it, then one line per holiday or
  special day in date order, 12px: a marker (a 9px red triangle for a holiday, a 9px purple-bordered
  square for a special day that is not a holiday), the date bold ("8 Dec"), then the name, then for a
  closed day a muted "· Closed". A special day's line adds its hours in muted text when it has its own
  ("Christmas Eve · closes 17:00"). A month with none says, muted, "No holidays or special days".
  The band has a minimum height of three lines; every card in a row is the same height and every
  grid has six week rows, so grids line up and cards end level (`q1b`, `q3`).

### 4.2 Year: header, Today and key (`q2` T1, `q3`)

> **30 December 2026 · A2670.** The owner replaced the opening scroll below and in
> [Calendar navigation, step 1](../plans/2026-11-30-a1625-calendar-navigation.md).
> Year and Month open at the top at every width, including when you use the view switch to return
> from Month to Year.
> Press **Today** to scroll to the current month in Year or to today’s row in Month.

- Under the view switch (§4.5): ‹ **2026** › then a **Today** button (secondary, 44px), then the line
  "**Today is Sunday 29 November**" (bold) and, muted, "· Autumn" (the current season's name).
- The page **opens scrolled so the current month's row is in view**, not January. Today returns there
  from any year.
- The season chips row (A1669's chips, menus and "+ Add season"); the **current season's chip has a
  ring**: a 2px white gap then a 2px ring in that season's line colour.
- Under the chips, a **muted 13px key**, items 18px apart, each an 18px sample then words:
  red-flag square "Public holiday", purple-bordered square "Special day", dark square "Closed all
  day", teal-bordered white square "Today", and plain text "Day colours: the season". On Month and
  Week the key reads the marks those views use (holiday name in red, purple border, Closed, Today).

### 4.3 Automatic colours (`q4`)

- One shared order for the first unused colour: **blue, green, purple, amber, teal, pink, sky,
  brown, indigo, lime, magenta, cyan, orange, yellow, red, grey**. It replaces the start of
  `CALENDAR_COLOURS` as the automatic choice only; `CALENDAR_COLOURS` keeps the owner's rainbow order
  for the colour picker (A753). It applies wherever the first unused colour is chosen: a new period
  (dashboard `period-dialog.ts` and the server's `menu-timetable.ts`), a new season
  (`season-draft.ts`) and a new staff role (`staff-role-dialog.ts`).
- Existing rows keep their colours. The demo seed takes the new order (its periods today are Bar
  red, Lunch orange, Dinner amber; the Deli's Open red).

### 4.4 Month bars in period colours (`q4b` P)

- Each department's bar is drawn as its periods, each in its own colour, as the Week does; joining
  adjacent ranges (`joinPlacedRanges`) no longer throws away the period. Teal is never a bar colour.
- A closed stretch is the track colour; a zone that differs is not drawn in the Month (it is in the
  pop-up and the Week).

### 4.5 One view switch, Today and the Now line (`s2` S2a, `s3`)

- The **Opening hours / Staffing / Rota tabs go**. Beside the "Calendar" heading, a segmented
  control **Year | Month | Week** (the existing segmented look; the chosen one filled teal).
- **Switching keeps the date**: Year → Month opens the month of the last day clicked, else the
  current month; → Week opens the week of the last day clicked, else this week; Week → Month opens
  the week's month. ‹ › step by year, month or week as today.
- **Today** button on every view (secondary, after ‹ ›), returning to the current year, month or
  week.
- The small heading links ("Nov", "2026") go; the switch replaces them.
- **The Now line**, on all three views under the toolbar: a white box, 1px border, 8px radius, 8px
  12px padding, 14px. A 10px teal dot with a pale-primary halo, then bold "**Now, Sun 14:20**", then
  per department shown: "{Department}: [swatch] **{period}** until {end}, then [swatch] {next
  period}" ("then …" only when another period starts at that end), departments separated by a muted
  "·". A closed department: "{Department}: closed, opens {time}" or "closed today". Swatches are 10px
  squares, 3px radius, in the period's colour. It updates each minute and follows the "Show" choice.
- **Time mark**: on today's bars in the Month and on today's row in the Week, a 2px vertical line in
  the text colour at the current time, extending 3–4px above and below the bar.
- **Today in the Month**: the day's square outlined 2px teal with a "Today" pill after the number
  (as today's Month). **Today in the Week**: the day's whole row in a white box with a 2px teal
  border, 8px radius, "Today" pill after the day name (`s3` S3b).
- **Editors close back to where they were opened** (the view and date), always; never to a
  different view.

### 4.6 Season chips on Year, Month and Week (`s3`)

- The same chips row as A1669 §4.1 (chip menu Set hours / Edit name, colour and dates / Delete,
  "+ Add season" last, read-only behaviour), on all three views, between the Now line and the days,
  with the current season ringed (§4.2).
- Build after A1669's slice 1, which makes the chips row; this changes only where it is drawn.

### 4.7 Team › Rota, and Staffing needs (`s2` S2b)

**29 November 2026, 21:03, watcher ruling.** Use the new Team › Rota address. The old Calendar
addresses expire with this move, under the before-go-live compatibility rule.

- **Rota lives only under Team** (its sidebar entry stays where it is); it is no longer a Calendar
  view. The highlight stays on Team › Rota.
- Header: "Rota", a segmented **Week | Month**, then a secondary button **"Staffing needs"**.
  Toolbar: ‹ "23 – 29 Nov 2026" ›, **Today**, and "Show" (Everyone or an area). The owner’s 21:31
  correction centres the date between closer arrows, with one width across dates in both views.
- **Week** is today's Rota week. **Month** is today's Staffing month (per day, each area's slots
  needed and "N unfilled"; its day box), moved here.
- **"Staffing needs"** opens the current season's week editor on its **Staffing** side. The season
  and special-day editors keep their **Opening hours | Staffing** switch, so needs can still be
  painted from the Calendar.
- **The steps card**, shown in place of the grid until a rota can be made (no staff roles, nobody
  holding one, or no staffing painted for the week): a white card (16px radius, 1px border, 18px
  22px padding), heading "**Before you can fill a rota**", a muted line "A rota fills the staffing
  each area needs with people who hold the right staff role.", then four rows, each 1px-ruled
  above: a 28px circle (done: teal fill with a white tick; next: 2px teal border, teal number; later:
  grey border, muted number), a bold title, a muted line, and a button at the right end:
  1. "Staff roles", line listing the role names when done ("Waiter, Bartender, Cook, Deli counter")
     or "None yet"; button **Edit** or **Add staff roles** (to Team › Staff roles).
  2. "Give people their staff roles", line "Nobody holds a staff role yet. Open a person in Users
     and choose their staff roles." when not done; button **Open Users**.
  3. "Staffing needs for each season", line "How many of each role each area needs, and when.
     Paint each season's week once."; button "Set {current season}'s needs" (opens §4.7's editor).
  4. "Fill this week", line "Then put people into the slots and publish the week."; no button.
  The first unfinished step's button is primary (teal); the others secondary.
- Words: the Show choice and matching actions read **Everyone** (Spanish **Todo el equipo**),
  as corrected by the owner at 21:31. the Staffing day box's "Week's rota is Draft" → "**This
  week's rota: not published yet**" (and "This week's rota: published").
- The Calendar's Staffing tab, Staffing month and their search destination "Staffing" go from the
  Calendar; "Staffing" in Search pages finds Team › Rota.

### 4.8 Zones in the editors (`s4` S4a)

- In the season week and special-day editors, the department drop-down is replaced by two rows
  under the summary line, each with a muted 13px label 92px wide:
  - **Department**: a segmented control of the departments.
  - **Zone**: one button per zone of the chosen department (8px radius, 1px border, 7px 12px
    padding), two lines: the zone name (14px) and a 12px caption: muted "as {department}" when its
    hours match, or bold text-colour "closes 23:00" / "opens 11:00" / "own hours" when they differ.
    The chosen one has a 2px teal border.
  - Under them, muted 13px: "A zone opens with its department. Paint **Closed** over the times this
    zone shuts early or opens late."
- Choosing a department shows its own hours and the period brushes; choosing a zone shows the
  department's hours faded and only the Closed brush, as today, with the muted line beside the brush
  "{Zone}'s hours can only be shorter than {Department}'s."
- On a phone both rows scroll sideways inside their own strip.

### 4.9 The day pop-up (`s4` S4b)

- Heading: the long date ("Sunday 29 November"); a muted line naming where the hours come from
  ("Autumn's standard hours", or the special day's name).
- One section per department, 1px-ruled above: the department bold with its hours right-aligned in
  tabular figures; then **only zones that differ**, indented 14px, "**Terrace** closes 23:00"; then
  one muted line naming the zones that match ("Dining room, Downstairs bar, Upstairs bar and Bar
  seating: as Restaurant and bar"). A closed department reads "Closed" on its line.
- A **Prep stations** section (when the venue has any): each station indented with its hours in the
  same right column; stations with identical hours share a line ("Upstairs bar prep · Deli prep —
  Closed"); then muted "A station takes orders while its periods run, plus their last orders." and a
  link "**Change last orders in Periods**" (to the Periods page).
- All times sit in one right-aligned column.
- Buttons (40px+): primary "**Edit {season}'s standard week**" (on a special day: "Edit {name}"),
  secondary "Make a special day" (hidden when read-only, as today), secondary "Open this week" (Year
  and Month). The small season link goes.
- The pop-up opens beside the day (below, or above when there is no room), never over the toolbar or
  the "Show" field.

### 4.10 Keyboard painting (`h1`)

- Under the editor's title, the hint line: "Drag down a day to paint · drag over a block to replace
  it. Keyboard: Tab to a day, Enter to add hours, ← → ↑ ↓ between blocks, Shift + ↑ ↓ to move the
  end, Delete to remove." Keys drawn as small key caps (1px border, 2px bottom border, 4px radius).
  The hours editors show it as well as the staffing editor.
- Each day column is reachable by Tab (one stop per column; arrows move between columns), focused
  with the teal focus ring.
- **Enter on a day** opens a small box beside it, heading "Add hours on Tuesday", fields **Period**
  (starting as the picked brush), **From** and **To** in 15-minute steps, Cancel and **Add**
  (primary). A To earlier than From runs past midnight, as a drag does. Add paints as a drag of the
  same span would (replacing what it covers).
- **Arrow keys** move focus between blocks (↑ ↓ within a day, ← → to the neighbouring day's block
  at the same time). **Shift + ↑ ↓** moves the focused block's end by 15 minutes; the label updates.
  **Delete** removes it, as today.
- Screen readers hear each block as "{period} {from}–{to}, {day}".

### 4.11 Month: names once per row; phone (`d1`)

- Desktop: department names appear only in the first column (Mondays); other days keep the same
  vertical slots and draw only the bars, so bars line up across the row. A day's holiday or special
  day name takes one line under the date, cut with "…" when long (full name in the pop-up).
- Phone (below about 600px): one row per day: a date tag (bold, in the season's tint, 4px radius)
  and the department bars stacked; above the list one muted line "Top bar: **Restaurant and bar**
  · Bottom: **Deli**" (naming the departments shown in order). Today's row has a 2px teal outline and
  "Today" under the date. No coloured stripe down a side.

### 4.12 Select days (`m1`)

- A secondary button **"Select days"** in the toolbar of Year, Month and Week. When on, it reads
  "✓ Selecting days" with a 2px teal border, primary text and the pale primary wash. Pressing
  it again leaves the mode and discards the ticks.
- While on: every day shows an 18px tick box in its top-right corner (1.5px line border, white;
  ticked: teal fill, white tick) — on the Year inside the square, on the Month in the square, on the
  Week beside the day heading. A click or tap ticks or unticks (no pop-up); a drag ticks a run. A
  ticked day gets the pale primary wash and a teal border. A muted line under the chips: "Click days
  to tick them, or drag across several. The ticks stay while you move between Year, Month and Week."
- **Ticks survive** switching views and moving between months and years.
- **The bar** (two or more ticked, or any while the mode is on): sticky at the bottom, white, 1px
  border, 8px radius, shadow 2: bold "**4 days selected**" then " · 1–3 Dec · 6 Dec" (runs joined, as
  today's `calendarSelection` summary), then **Clear**, **Done** (leaves the mode, keeping nothing),
  and primary **Make a special day**, which opens one special day over all the ticked dates (the
  existing `dates` address).
- Without the mode, Year and Month keep Shift-click, Cmd/Ctrl-click and press-and-hold.
  In Week the date heading opens the day pop-up. Swiping still changes dates on phone Week.

### 4.13 Sizes and phone

- Year squares are at least 44×44px; where four months across cannot fit that, three across. Month
  names and season chips get 44px tap areas.
- In both editors on a phone, **Cancel and Save sit in a bar along the bottom** (sticky, white, top
  rule), not in the header.
- On the special-day editor on a phone, name, dates and "Every year" fold into one summary line
  ("Christmas Day · 25 Dec · every year ✎") that opens them, so the grid starts on the first screen.
- The special day's "Closed" and "Close the whole venue" use the house tick box (44px target).

### 4.14 Everything else

- The sentence "Last orders after a period ends extend the station's hours… routing or zone closing
  times" leaves the Month and Week (the pop-up's station lines replace it).
- "+ New period" → "**Add period**"; "+ New staff role" → "**Add staff role**".
- Special-day **Save** stays quiet until the Name is filled and something changed (Forms contract).
- Above Save in both editors, a muted line saying what the change covers: "Changes every week from
  1 Sep to 30 Nov for Restaurant and bar", or "Changes 3 dates: 24, 25 and 31 Dec". (Bookings outside
  the new hours are not counted; not asked for.)
- Midnight stays "23:00–00:00"; past midnight stays "20:00–00:30".
- The special-day date picker draws holidays (red-letter), season tints and today like the Year.
- Staff role colour dots in the staffing editor show their colours (today grey).
- **Special-day lines are solid everywhere**: `SPECIAL_DAY_LINE` (`season-tint.ts`) stays purple and
  becomes solid in the Month runs and the editors' top band; the design-system note that "dashed marks
  distinguish special days from solid season lines" is replaced.

### 4.15 The staffing editor and staff roles (owner, 2026-11-30)

Raised by the owner from screenshots of the season staffing editor; decisions "4 A", "5 yes" and
"i don't think we need moves up/down or drag for staff roles. it can just be a normal table." The
mock-up of the crowded-day choice is in the session's scratch folder, not committed.

- **Paint chips keep their size when chosen.** Today the chosen chip's name turns bold
  (`.pot button[aria-pressed="true"]` in `paint-row.ts`), the wider letters grow the chip and every
  chip after it moves. Each chip reserves the width of its bold name at all times, so choosing one
  changes only its look. Shared with the hours editors.
- **A block's pop-up opens beside the block**, to its end side, or its start side when there is no
  room, top-aligned with the block, never over its top or bottom edge (today `placePopover` puts it
  under the block, over the drag handle for its end). The same in the hours editors' block pop-up
  (`paint-grid.ts`). The block's hover title is not drawn while its pop-up is open (it covered the
  pop-up's "Staff role" label).
- **Period labels do not show through between blocks**: a guide label covered by blocks is hidden,
  not left as slivers in the gaps.
- **Every staff role has its colour.** The starter role ("Team") and the demo roles are created
  without one today, so they are all grey; they take the automatic colour order like a role added on
  the Staff roles page. The Staff roles list, the paint chips and the blocks all show it.
- **A crowded day takes the room it needs (choice A).** A day's blocks are laid out by staff role:
  each role present that day gets its own lanes (two of its blocks that overlap sit side by side
  within them), roles in name order, so nothing stair-steps. A lane is never narrower than
  `--wt-tap-min` (44px): a day's column has a minimum width of its lane count times that, the other
  days share what is left, and the week scrolls sideways only when the columns no longer fit.
- **A staff role says where it works.** The staff role dialog gains **Works in**: "Everywhere" (the
  default) or a chosen list of departments and prep stations. The staffing editor shows a role's chip
  only in the places it works, and a block pop-up's Staff role list offers only those roles. Taking a
  place off a role is refused while that role has staffing painted there (seasons or special days),
  naming the places; the person removes the paint first. The rota's slots follow the paint, so they
  change only through it. A place deleted from the venue leaves the role's list.
- **Staff roles are a plain table**: no Move up / Move down, no drag; the list, the chips, the rota's
  rows and every picker sort by name. The `position` column goes. Both this and Works in change the
  schema before go-live, so the PR's first line says it needs a venue reset.

## 5. Words

English; the Spanish twin in the same change.

| Where | English | Spanish |
| --- | --- | --- |
| View switch | Year · Month · Week | Año · Mes · Semana |
| Toolbar | Today | Hoy |
| Year | Today is {weekday} {day} {month} · {season} | Hoy es {weekday} {day} de {month} · {season} |
| Year card | This month | Este mes |
| Key | Public holiday · Special day · Closed all day · Today · Day colours: the season | Festivo · Día especial · Cerrado todo el día · Hoy · Colores: la temporada |
| Band | No holidays or special days | Sin festivos ni días especiales |
| Now line | Now, {day} {time} · {dept}: {period} until {end}, then {next} | Ahora, {day} {time} · {dept}: {period} hasta las {end}, luego {next} |
| Now line | {dept}: closed, opens {time} · closed today | {dept}: cerrado, abre a las {time} · cerrado hoy |
| Editors | A zone opens with its department. Paint Closed over the times this zone shuts early or opens late. | Una zona abre con su departamento. Pinta Cerrado en las horas en que cierra antes o abre más tarde. |
| Zone caption | as {department} · closes {time} · opens {time} · own hours | como {department} · cierra a las {time} · abre a las {time} · horario propio |
| Pop-up | A station takes orders while its periods run, plus their last orders. Change last orders in Periods | Una estación recibe pedidos mientras duran sus periodos, más sus últimos pedidos. Cambiar últimos pedidos en Periodos |
| Pop-up | Edit {season}'s standard week | Editar la semana estándar de {season} |
| Select days | Select days · ✓ Selecting days · Done | Seleccionar días · ✓ Seleccionando días · Listo |
| Rota | Before you can fill a rota · Staffing needs · Everyone | Antes de poder hacer los turnos · Personal necesario · Todo el equipo |
| Rota | This week's rota: not published yet / published | Turnos de esta semana: sin publicar / publicados |
| Editors | Add period · Add staff role | Añadir periodo · Añadir rol de personal |
| Staff role dialog | Works in · Everywhere · Only in these places | Trabaja en · En todas partes · Solo en estos sitios |
| Staff role refusal | {role} still has staffing painted in {places}. Remove it there first, then take those places off. | {role} todavía tiene personal pintado en {places}. Quítalo allí primero y luego quita esos sitios. |

The Spanish keeps the translation files' existing terms ("Turnos" for the rota, "Todo el equipo",
"Roles de personal", "Crear un día especial", "Hoy"). Every sentence is
checked against the code that does what it describes before it ships (CLAUDE.md §3, help bubbles).

## 6. Help and the guide

- Rewrite the guide's Calendar sections (`apps/server/src/guide/en/opening-hours.md` and the Spanish
  twin) for the switch, Today, the Now line, the key, Select days, zones in the editors and keyboard
  painting; move Staffing and Rota to the staff guide (`staff.md`) under Rota, with the four steps.
  Keep the `{#…}` ids; coordinate with A1669's guide rewrite of `{#seasons}` and `{#periods}`.
- A help bubble beside the key ("Holidays are red, special days have a purple border. Click a day to
  see its hours, or a season to set its standard week."), linking to the guide.

## 7. Accessibility checks

- Each day button keeps naming its holiday, special day and Closed (as today) and adds "today".
- The Now line is a live region that announces only when the period changes, not each minute.
- Tick boxes in Select days are real checkboxes named with the date.
- Keyboard painting as §4.10, with axe in both themes for each new state (key, Now line, pop-up,
  steps card, Select days bar, Add hours box) in the components' `*.a11y.test.ts`.

## 8. Checks the build adds

- Year: holiday flag and red number, special-day border, both on one day, closed holiday, today
  outline beside a selected day; the band's lines and empty text; level cards; opens on the current
  month; Today from another year.
- Colours: the automatic order for a period (dashboard and server), a season and a staff role;
  existing rows unchanged.
- Month bars split by period; no teal.
- Switch keeps the date in every direction and editors close back to their origin.
- Now line: mid-period, between periods, closed, past midnight, per "Show" choice; the time mark.
- Pop-up: only differing zones, the matching line, stations grouped, the Periods link.
- Keyboard painting: Tab, Enter, Add past midnight, arrows, Shift+arrows, Delete.
- Select days: ticks across views and months, drag, Clear, Done, Make a special day with the dates.
- Rota steps card: each step's done/next/later state and its button.
- Phone at 390px: no sideways scroll; editors' bottom bar; the special-day summary line.

Each screen PR shows its built screens beside the frames above (390px, light and dark) and passes
the `impeccable:impeccable-finish-reviewer` against them before landing.

## 9. Order and dependencies

Slices for lane D, each its own PR:

1. **Marks and colour** (§4.1–4.4, §4.14's solid special-day lines, demo re-seed).
2. **Team › Rota** (§4.7): moves Staffing and Rota out; removes the tabs' Staffing and Rota.
3. **Navigation** (§4.5, §4.6): the switch, Today, Now line, time marks, chips on all views
   (after A1669 slice 1), editors close back.
4. **Zones and the pop-up** (§4.8, §4.9, the Week's zone rows from frame `s4` S4c).
5. **Select days** (§4.12).
6. **Keyboard painting** (§4.10).
7. **Month layout, phone and the rest** (§4.11, §4.13, §4.14's remaining points, §4.15, §6).

Slice 3 needs slice 2 (the tabs can only go once Rota and Staffing have a home). A1669's slices are
independent except that slice 3 here draws A1669's chips row. A1568 (last orders per station) owns
the stations' hours; this work only shows and links them.

## 10. Not in this work

- Counting bookings that fall outside changed hours (§4.14).
- The Week's zone rows show zones only; prep stations stay under "Show".
- The till's side of "which period is on now" (A1624).
