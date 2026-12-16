# The till floor plan: one layout, a map that fills its space, swipe between zones, and calmer joins (design)

Status: approved by the owner in conversation on 1 December 2026 ("all your suggestions are good",
with the changes quoted under each decision), after seeing the mock-ups listed below. Decisions
marked **owner** are the owner's; **my call** marks the writer's (Claude, the owner's design
session) for the owner to check in the built pictures. Statements about today's code cite
`file:line` on `main` at `f4cd3b732e` and come from reading the code, not from running it.

Companion to [the floor menu in two layers](2026-12-01-till-floor-menu-two-layers-design.md): build
both as one bundle. That spec moves the zone's layout options into the zone sheet and reshapes the
☰ sheet; this one assumes it.

## Why, and what the code does today

The owner, on a phone, a phone-profile browser and a till, on the demo venue:

- "on the floor plans today, you can zoom out. this really isn't needed. if anything we should
  allow you to zoom in but otherwise always render the map at the biggest size (within limits, if
  there is one small table in the whole floor we probably don't want it to take up the whole
  screen)." The map fits its box, then allows half that size to four times it (`MIN_ZOOM`,
  `MAX_ZOOM`, `packages/ui/src/components/wt-floor-map.ts:129-130`; `#fitView`, `:953`). On a till
  the box itself is held small: its height leaves eight tap heights for other controls
  (`apps/till/src/screens/floor-map-styles.ts:14-17`), so a 1280 × 800 till drew Comedor in about
  half the height.
- "if we do zoom in, then double tapping on the background should reset the zoom." Already so
  (`#onDoubleTap`, `wt-floor-map.ts:605`): kept.
- "we could swipe left and right on the background to move between plans (instead of having to use
  the dropdown at the bottom)."
- "on the till, the dropdown switches to zone chips when you have only two zones, plus the menu
  moves from the bottom to the top. and zones on this device moves into the menu. this is all very
  disconcerting. let's keep the layout standardised." The switch is width: below 800 px the bottom
  bar, from 800 px the top header with zone chips (`apps/till/src/widgets/till-shell.ts:786`,
  `isNarrowFloor` at `:526`, which also keeps the bar on a handheld with counter zones).
- "One possibility i've thought of for the widescreen view (maybe for All Zones) is to show a small
  version of each map on the same screen, so you can click one to open that plan."
- "clicking to drag a table takes a few seconds to react, it's quite slow" ("it feels like at least
  1 second"). A hold waits `LONG_PRESS_MS = 500` (`packages/ui/src/gestures.ts:6`); what makes the
  rest of the wait is not known.
- "tables can overlap a lot before they trigger the join dialog". The join target is the table
  under the pointer (`#targetAt`, `wt-floor-map.ts:715`), not the overlap.
- "the modal for specifying the number of seats is functional but a bit ugly and small"
  (`apps/till/src/widgets/today-seats-dialog.ts`, heading "Seats for 5+7" from
  `apps/till/src/screens/till-floor-screen.ts:1863`).

## Decisions

### 1. One layout at every width and on every device (owner)

The floor always uses today's bottom bar: the zone button, List / Map, ☰. The top header's zone
chips, its ☰ and its separate place for zones on this device go, on phones, tablets and tills
alike. What the header carries today reaches the same places it does on a phone: the person, the
clock and Help in ☰; other screens (counters, kitchen screens) and Choose zones for this phone in
the zone sheet.

On a wide screen the zone button is about 340 px wide at the start, with List and ☰ at the end; it
does not stretch across the bar (my call).

The till's other screens (an order, the counter) are out of scope.

### 2. The map fills its space at its largest (owner)

- The map's box takes all the height between the line above it and whatever sits above the bottom
  bar (the other-zone strip, the zone dots). The fixed eight-tap reserve goes.
- The map fits that box: the largest scale that shows every table.
- **Zooming out below the fit is gone.** Pinch, the wheel and the keyboard stop at the fitted size.
- **A cap on table size** so a sparse zone does not draw one table across the screen: a two-person
  table's side stops at about 120 px, as a starting point the lane tunes by picture (my call on the
  number; owner on the cap).
- Zooming in stays up to four times the fit. Double-tap on the background returns to the fit, as
  today.

### 3. Swipe between zones (owner)

- At the fitted size, a horizontal swipe on the map's background moves to the next or previous zone,
  in the zone sheet's order, among the zones chosen for this device. It wraps at neither end.
  (9 December 2026, owner, A1977: the zones wrap at both ends, by swipe, arrow and Left/Right; the
  phone's arrows are buttons.)
- While zoomed in, a drag on the background pans the map; a double-tap returns to the fit, and then
  a swipe changes zone.
- A swipe starting on a table never changes zone.
- Swipe passes over All zones and counters; those are chosen from the zone sheet.
  (9 December 2026, A1987: the owner asked that swiping reach All zones; it joins the cycle, before the first room; counters stay out. Its place is the owner's decision: the Counter spec, `2026-12-09-counter-on-the-new-order-column-design.md` (A1988), starts the loop at All zones (§7) and records the owner's "yes" to All zones in the loop, then "go" (§0); its board `c4` is captioned "All zones also takes its place in the swipe and arrow loop, before the first room.") (13 December 2026, owner, A2043: counters join the loop after the seating areas; `docs/superpowers/plans/2026-12-14-a2043-2-counter-loop.md`.)
- **The Left and Right arrow keys do the same** (owner: "when we page left and right on the floor
  plans on the till, allow to use the left and right arrow keys as well") while no table and no text
  field has focus. With a table focused, the arrows keep moving between tables as today
  (`#moveFocus`, `packages/ui/src/components/wt-floor-map.ts:835`).
- Small dots above the bottom bar show how many zones there are and which is open (my call), drawn
  only with two or more zones.
- The map slides with the finger and the next zone slides in; with reduced motion it changes at
  once.
- The List view is out of scope.

### 4. Wide screens, All zones: every map small, beside the action list (owner)

From the same width as today's switch (800 px):

- All zones shows a grid of cards, one per zone chosen for this device: the zone's name, its status
  badge as the zone sheet shows it ("Check the table 21 min"), and its map, small, live, in the
  same table colours. Tapping a card opens that zone.
- The action list (`floorJobs`, `apps/till/src/state/floor-jobs.ts:54`, as the List view draws it)
  sits in a column at the end, about 340 px wide, grouped by zone (owner: "i would keep the action
  list as well, but in a column on the right").
- No count line on a card (owner: "not needed i think, you can see it").
- Narrower than that, All zones stays as today.
  (15 December 2026: replaced by A2043, [All zones on a phone gets Map and List](../plans/2026-12-15-a2043-3-all-zones-phone-map.md).)

### 5. Picking a table up (owner)

- The lane first measures, on the owner's phone and in Chromium, where the time goes between the
  press and the table moving (today's hold is 500 ms; the owner feels at least a second), and fixes
  what it finds.
- With a mouse, a table moves as soon as it is dragged past the slop distance: no hold.
- On touch, the hold drops to about 250 ms, and the table lifts visibly (its held look) the moment
  the finger lands, so the hold feels immediate.
- Who may move tables is unchanged.

### 6. Joining by overlap (owner)

- A table or group lights up its target as soon as the table shapes overlap. Letting go asks to
  join them. Both the shape and the turn of each table count. With several targets, the one it
  covers most wins.
- Tables placed edge to edge (today's 5 and 7) or with a visible gap stay separate.
- The owner clarified on 5 December 2026, as relayed by the watcher at 11:54, "i never said a
  quarter of a table. i said if the tables overlap at all".

### 7. The seats question (owner)

- Heading "Join 5 and 7" for a join (Spanish "Unir 5 y 7"), with "How many seats?" under it; other
  seat questions keep a heading naming their table.
- The number large in the middle, with round − and + buttons of 64 px either side; tapping the
  number still lets you type it.
- Cancel and Join (or the action's own word) as two full-size buttons sharing the width.
- A bottom sheet on a phone; a centred window about 400 px wide on a wide screen.
- It starts at the number it suggests today.
- **Every number stepper on the till** gets the large round − and + (owner said yes to the
  recommendation: the till is used by touch, and a look is fixed in the shared piece). This is a
  till-wide look of `wt-number-stepper`; the dashboard keeps its compact stepper. The lane posts a
  picture of each till screen that has one.

6 December 2026: the [number-entry decision](2026-12-02-one-of-each-ui-design.md#round-8--number-money-percentage-and-time-of-day-entry-a1807)
supersedes typed seats on the Till. Keep the larger button-only count for the three Floor questions,
as recorded in the [Seats and Split plan](../plans/2026-12-05-f-a1771-seats-split.md).

### 8. Splitting a join (owner)

The owner: "when you split tables, you can choose to split both tables. perhaps the last one can't
be chosen?" Today the window (`apps/till/src/widgets/split-joined-dialog.ts`) offers every table in
a dropdown and refuses only after all are ticked ("Leave at least 1 table joined.", `:153`); with
two tables the choice really decides where the guests stay (`guestsMoveTo`,
`apps/till/src/state/floor-today.ts:417`). Agreed ("y"):

- **Two tables, guests seated:** "Which table do the guests keep?" with the two tables as radio
  rows (name and seats); Split moves the other one away.
- **Two tables, nobody seated:** no choice; "Split 5 and 7?" with Split and Cancel.
- **Three or more:** "Which tables come away?" as a visible list of ticks, not a dropdown; once one
  table is left unticked it is drawn disabled, so all can never be ticked. The "Guests stay at …"
  line and the seats question (when two or more stay joined) keep today's rules.
- The same window look as the seats question: about 400 px wide, full-size Cancel and Split; a
  bottom sheet on a phone.
- **The seats of what stays are a second step** (owner: "'Seats for what stays' is a bit of a weird
  question. perhaps we ask how many people remain at table X (or X+Y) after table Z has been split
  in a second step"). Step one chooses what comes away; when two or more tables stay joined, Split
  leads to the seats window of decision 7 headed by what stays, "How many seats at 6 + 8?",
  starting at today's suggestion. Today's "Seats for what stays" field (`floor.seats_staying`) goes.
  (2026-12-08, A1942: a group of tables is listed by their own names in the person's language,
  with no "Table" word anywhere a table is named: "Split 5 and 7?", "How many seats at 6 and 8?",
  "Join 5 and 7"; owner, 8 Dec.)
- **Seats are not guests, and the window shows it** (owner: "it is a point of confusion, worth making
  that clear"). While a party is seated there, a muted line under the number names its guests,
  "The party keeps its 6 guests." (the party's own count, changed under Guests). The join's seats
  window (decision 7) carries the same line.

### 12. A joined group behaves as one table (owner)

The owner asked whether a table can be turned while moving it; the approved redesign's §9.6
already answers it: after a drop the table stays selected with the editor's turn handle (owner:
"nice"). For joined tables (owner: "i think joined tables (which currently lose options like take
off, rotate) should keep them", then "yes" to the following):

- **Turning:** the turn handle on a joined group turns the whole group as one about its centre;
  each table keeps its place in the group. Today Rotate is offered only for a table on its own
  (`sheetActions`, `apps/till/src/state/floor-today.ts:373`) and the server turns one table
  (`rotateToday`, `apps/server/src/floor-today-edits.ts:40`).
- **Taking off:** a free joined group can be taken off (the "Take off" drop area of §9.6, or its
  menu); every table in it goes. A group with guests cannot, as for one table.
- **Back to saved place** sends every table of the group back to its saved place and ends the join
  (owner: "'Back to saved place' on a group of 3 only sends one back, not all 3"; today
  `backToSaved`, `floor-today-edits.ts:112-131`, moves one table out of the join).
- **Dragging a group onto a table joins them** (owner, reporting it as a bug: "dragging a group onto
  another table doesn't join the tables, you have to do it the other way around"). Today the till
  says "Drag the other table onto it" (`floor.drop_merge`, `floor-today.ts`) and the server refuses
  a moving table already in a join (`table.merged`, `writeMerge`,
  `apps/server/src/floor-today-merges.ts:154`). The group moves as one so its nearest table touches
  the dropped-on table on the side it was dropped, which stays put, exactly as one table does; a
  group dropped on a group joins the same way. The party rules of a join (asking before two parties
  merge) are unchanged.
- **Placement on a join is unchanged** (owner: "i've tried dropping onto a side and it works well
  already, i don't think we need to change that").


### 9. A key to the map's colours (owner)

The owner: "we need a key on the floor plan to understand what all the colours mean". Nothing on
screen explains them today. Agreed ("looks good", and "should we call them borders instead of
marks?"):

- A small **Key** button in the map's top corner, about 36 px tall with its 44 px tap area, opens a
  sheet (a panel on a wide screen) headed **Key**.
- **Colours**, each drawn as a small table in its real fill, from `FILL_OF` and `fillOf`
  (`apps/till/src/state/floor-look.ts:72`, `:436`) and `packages/ui/src/floor-map-fills.ts`: Free;
  Reserved; Seated, nothing needed (also a held course); Order not sent; Bill asked for; Food ready
  to collect; Needs you, with the second line "Fire a course, an item ran out, check the table";
  Forgotten (with its pulse, still under reduced motion).
- **Borders**: Waiting (the warning ring), Overdue (the danger ring), both drawn inside the edge as
  `packages/ui/src/floor-ring.ts` draws them; To clear or move (the dashed warning edge).
- Every swatch reads the same tokens as the map, so the key cannot drift from it; a test pins the
  key's list against the fills and outlines the map can draw.
- English and Spanish words; the guide's floor section names the Key button.

9 December 2026, as built (A1985): where a row names a job it uses the map's words: "Not sent", with
"Or dishes to deliver" below it; "Wants to pay"; and "Collect ready dishes". "Needs you" stays as drawn;
its second line also names taking the order. Overdue also shows the map's outer pulsing ring. The dashed
edge reads "Needs clearing or moving". On All zones the
Key has its own row above the room cards. A room's map hides the Key while "Can't reach the box" or a
booking refusal is over it.

### 10. The table sheet, aligned (owner)

The owner, on table 3's sheet: "the alignment here is a bit messy". In the owner's screenshot the
table's swatch sits lower than its name, the warning and Snooze are drawn as one joined box, and
the action rows' text, chevrons and divider do not line up with **Open the order**'s edges
(`apps/till/src/widgets/table-details-sheet.ts`). Agreed:

- The swatch's top lines up with the name's; the details line under the name as today.
- A warning gets its own full-width band in the warning's light fill: its icon and words ("Check the
  table · 34 min") with **Snooze 5 min** as a button at its end. _2026-12-12: A1974 puts the answers on
  a second line under the words and adds **Checked** for Check the table
  ([plan, PR 1](../plans/2026-12-11-a1974-one-alert-per-table.md#pr-1--checked))._
- **Open the order** as today, full width.
- The actions (`sheetActions`, `apps/till/src/state/floor-today.ts:363`) in one white group whose
  edges match the button, rows as the menu sheets' (decision 4 of the menu spec), today's labels.

On 1 December the owner clarified the layout. When a table warning and a more urgent job both show,
the job is above the table warning. **Snooze 5 min** belongs on the table warning's own strip, in the
sheet and at the top of the order. [Decision on PR #4898](https://github.com/clintongormley/waitron/pull/4898#issuecomment-7323543423)

### 11. The order screen says what the table needs (owner)

The owner: "when i click into table 3 i don't see the warning anywhere". On the wide order screen
the status is the compact pin: the icon alone, with no fill and no words
(`apps/till/src/widgets/table-status.ts:157-161`, `#tableStatus(true)` in
`apps/till/src/screens/till-table-order-screen.ts:6748`). Agreed:

- While the table needs something (a kind that fills the map warning, danger, bill or ready), the
  table sheet's band from decision 10 runs across the top of the order column, under the table's
  name, with its Snooze where the table sheet offers one.
- A calm table (seated, nothing needed; held) shows no band.
- The phone's order screen gets the same band.
- **The ⏱ status button and the window it opens go** from the order screen (owner, on the window
  showing "Table 3, 4 seats, Guests: 2, Owes €111.00" and the warning with only Close: "this modal
  is useless - we already have this info elsewhere"). The pin (`till-table-status`'s
  `[data-status-pin]`) opens a read-only `till-table-details-sheet`; the band replaces both. The
  once-per-party notice (`wt-toast` `[data-flash-notice]` in the same element) stays.

## Mock-ups

Never committed. `~/waitron-campaign-shared/mockups/2026-12-01-floor-menu/`:

- `floor-plan.html`: `#phone` (the map at its largest, with the zone dots), `#wide` (the same
  layout on a wide screen), `#overview` (All zones: the cards and the action-list column). In
  `#wide` table 5's label is drawn rotated, and in `#overview` the small maps are stretched to their
  cards; both are slips in the drawing, not decisions.
- `join-seats.html`: `#wide`, `#phone`.
- `key.html`: `#closed` (the Key button on the map), `#open` (the key).
- `table-sheet.html`: `#sheet` (the table sheet; its row labels are placeholders, today's stay),
  `#order` (the band on the order column).
- `split.html`: `#two` (two tables, guests seated), `#three` (three tables, two ticked).

## Guides

Update the English and Spanish guide passages on the floor's controls, zooming and joining tables,
among them `apps/server/src/guide/en/table-service.md` near lines 1117-1121 (the bar and the wide
handheld's header), and their Spanish twins.

## Tests the build needs

- Layout: the bottom bar at 390, 800 and 1280 px, on the handheld and till profiles; no zone chips.
- Fit: the map box fills the space; the fitted scale is the largest that shows every table, capped;
  pinch, wheel and keyboard cannot go below it.
- Swipe and keys: Left/Right change zone with no table or field focused, and move between tables
  with one focused; a swipe changes zone at the fit, pans when zoomed, never from a table, skips All zones and
  counters, wraps at each end (A1977); dots match.
  (9 December 2026, A1987: the owner asked that swiping reach All zones; it joins the cycle, before the first room; counters stay out. Its place is the owner's decision: the Counter spec, `2026-12-09-counter-on-the-new-order-column-design.md` (A1988), starts the loop at All zones (§7) and records the owner's "yes" to All zones in the loop, then "go" (§0); its board `c4` is captioned "All zones also takes its place in the swipe and arrow loop, before the first room.") (13 December 2026, owner, A2043: counters join the loop after the seating areas; `docs/superpowers/plans/2026-12-14-a2043-2-counter-loop.md`.)
- Overview: one card per chosen zone, a tap opens it, the action list beside it.
- Drag: a mouse drag moves at once; a touch hold lifts at once and moves after the shortened hold;
  the measured delay is gone.
- Join: any overlap between table shapes highlights the most-covered table and asks to join on
  release. Edge contact and visible gaps leave the tables separate.
- Seats: the new window in both layouts; the stepper's till look on every till screen with one.
- Key: every fill and border the map can draw appears in the key, and nothing else.
- Table sheet and order band: the band shows for a warning, danger, bill or ready table and not for
  a calm one; Snooze works from both.
- Joined groups: turn as one, taken off together, Back to saved place returns every table, a group
  dragged onto a table or a group joins.
- Split: the second step's seats window, its guests line with and without a party; two tables with and without guests; three tables with the last unticked one disabled.
