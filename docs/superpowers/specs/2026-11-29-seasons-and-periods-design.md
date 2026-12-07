# Seasons move onto the Calendar, and Periods show their hours

> Superseded for the period editor (§4.9) by [2026-11-30-a1712-period-editor-cards.md](2026-11-30-a1712-period-editor-cards.md), 2026-11-30, and for the Periods list's headings and Now (frame `p1`) by [2026-12-01-periods-headings-and-now.md](2026-12-01-periods-headings-and-now.md), 2026-12-01.

Status: On 2026-11-29 the owner chose Calendar placement (B), approved the Periods frames P1–P5
with the four season chips kept in P1, and kept the name Periods. At 14:54 the owner also approved
the season edit and delete windows shown in B2 and B3. Backlog entry A1669.

## 1. Why

An Impeccable critique of the dashboard's Seasons and Periods pages on 2026-11-29 scored them 24
out of 40 (`.impeccable/critique/2026-11-29T12-25-57Z__e-service-src-dashboard-seasons-screen-ts-53b92564.md`
and `…periods-list-ts-8a11f4c3.md` in the main checkout, not committed). Two reviewers worked
separately on Claude's own demo stack: one read the source and drove both pages in headless Chromium
at 1440×900 and 390×844 in light and dark; the other ran the automated checker (blind here: it
cannot see inside shadow DOM, shown by a control) and measured contrast, target sizes, overflow,
axe-core and the Tab order. Neither pressed Save or confirmed a delete. What they found:

- **Neither page leads to the hours.** Saving a season returns to its list with no way into that
  season's week; `seasons-screen.ts` never uses `seasonPainterPath`. Add period has no time fields,
  and a new period shows "Not painted anywhere" as plain warning-coloured text
  (`periods-list.ts`, `paintedInCell`).
- **Periods never shows when a period runs.** Times live only in the Calendar's week editor.
- **The delete dialogs are worded for the code, at the riskiest moment.** Deleting the Deli's only
  period says "Painted in 4 seasons. Its painted time becomes closed in the seasons, and the season
  shows through on special days", never that the Deli closes. The period delete defaults to
  "Replace with: None", which closes the hours. The season delete's confirm works while its impact
  is still loading (`seasons-screen.ts`, `renderDeletion`: only `busy` disables it), and lists
  "Deli and Restaurant and bar".
- **Jargon and no help.** "Painted in", "routing cell"; no help bubble on either page; the guide
  never says how to set a period's times.
- **Phone width.** The Periods table is 510px inside a 374px area; scrolled sideways the names
  vanish. Season chips are 19px tall, under the 24px minimum.
- **The Seasons page repeats the Calendar's year view with less information.** The year view
  already tints every day by season and shows the seasons as chips that open each week.
- Smaller points: the season colour picker's swatch is near invisible (fill against field 1.08:1);
  the season swatch looks like an unticked checkbox; "+ Add period" against "Add season"; Floor
  plan blank in one row and "—" in another; the period editor skips a heading level (h1 → h3
  "Last orders"); deleting the last season is disabled with no reason given.

## 2. Decisions (owner, 2026-11-29)

1. **Seasons are managed from the Calendar's season chips; the Seasons page is removed** (option B
   of two mock-ups; option A kept the page with a year strip).
2. **Periods list:** a column of each period's hours in the current season; "Painted in" becomes
   **"Open in"** and **keeps one chip per season**, each opening that season's week, made taller
   (owner: "don't the season chips open the hours for those seasons, so we lose that link if we say
   'All seasons'?"); "No hours yet. **Set hours**" on a period with none; a one-line explanation
   under the heading.
3. **Phone:** each period is a card, grouped under its department.
4. **Deleting a period** says when it runs, asks "What should happen to those hours?" with two
   choices, **nothing pre-chosen**, and Delete stays greyed out until one is picked.
5. **Deleting a department's only period** says plainly that it closes the department every day,
   and the button is named for that.
6. **After adding a period** the current season's week for its department opens with the new period
   already picked to paint.
7. **The name stays "Periods" ("Periodos")**: "service" already names service steps, service zones,
   counter and table service and the till's service area.
8. **Everything else in the critique is fixed too** (owner's scope answer: "Everything listed").

## 3. The frames

In `~/waitron-campaign-shared/mockups/2026-11-29-seasons-periods/` (`placement.html`,
`periods.html`, `base.css` and their pictures; never committed). The yellow notes are explanations,
not part of the screen. The hours in the frames are made up; the built screen reads the real ones.
`placement.html` still draws the rejected option A (frames 1 and 2); build only B.

| Frame | Picture | Shows |
| --- | --- | --- |
| `b1` | `b1-calendar-chips.png` | Calendar year view: chip menu open on Summer, "+ Add season" last, no Seasons in the sidebar |
| `b2` | `b2-calendar-edit.png` | Edit Summer as a dialog over the Calendar, with the "what moves" box |
| `b3` | `b3-delete-season.png` | Delete Summer from its chip menu |
| `p1` | `p1-periods-list.png` | Periods list, desktop |
| `p2` | `p2-periods-phone.png` | Periods list at 390px |
| `p3` | `p3-delete-dinner.png` | Deleting Dinner, "Lunch" chosen |
| `p4` | `p4-delete-deli.png` | Deleting the Deli's only period |
| `p5` | `p5-after-add.png` | The week editor right after adding Brunch (Sat and Sun mornings painted) |

## 4. How it looks

### 4.1 Calendar season chips (`b1`)

- The chips row stays where it is, above the months: the muted label "Seasons", then one chip per
  season in start order, then **"+ Add season"**.
- Each season chip keeps today's look (pill, the season's tint fill with its saturated border, text
  "Summer · 1 Jun – 31 Aug") and gains a small **▾** caret at its right end, after the dates.
- **Clicking a chip opens a menu** below it (the shared row-menu look: white, 8px radius, shadow 2,
  items 44px tall) with three items, in order:
  1. **Set hours**: opens that season's week, exactly as clicking the chip does today
     (`seasonPainterPath`).
  2. **Edit name, colour and dates**: opens the season dialog (§4.2).
  3. **Delete Summer…**: in danger-coloured text, above a divider line; opens §4.3.
  The chip shows the focus ring while its menu is open. Escape or a click outside closes it.
- **"+ Add season"** is a pill of the same height with a **dashed** 1.5px border in the line colour,
  white fill, bold text, no caret. It opens the season dialog empty.
- **Read-only** (no `venue.configure`): chips keep today's behaviour (open the week to view, no
  caret, no menu) and "+ Add season" is not drawn.
- Chips stay where they are today: the Opening hours tab's year view only.
  (2026-11-29: A1625's design later puts the same chips row on Month and Week too, after this
  slice; see `2026-11-29-calendar-redesign-design.md` §4.6.)

### 4.2 The season dialog (`b2`)

- A `wt-modal`, about 560px wide, heading **"Edit Summer"** or **"Add season"**.
- Fields, top to bottom: **Name** (required), **Colour** (required, the existing colour picker with
  its "used by" names), then a group label **"Starts on"** (required mark) above **Day** and
  **Month** side by side, each about 132px wide. "Starts on" is visible text, not only a
  screen-reader label.
- The **colour swatch** in the closed picker is drawn with the season's saturated border colour
  (the chip's border), 22px, so it is visible against the field; the same in the picker's list.
- Under the dates, a **white box with a 1px border, 8px radius** (not a coloured notice) says what
  the dates mean, recomputed as the fields change:
  - first line, bold: "**Summer runs 15 Jun – 31 Aug.**" then plain "It ends when Autumn starts.";
  - second line, muted, only when a neighbour's dates change: "Spring will end on 14 Jun instead of
    31 May, so 1–14 Jun keep Spring's hours."
  - Adding a season: "**Brunch season runs 1 Jul – 31 Aug.** It starts with a copy of Summer's
    hours." (the server already copies the week of the season it starts in, `seasons.ts`); a
    neighbour line as above.
  - When Winter crosses February, the end reads "28 Feb (29 Feb in leap years)".
- Footer: Cancel left, Save right, inside the dialog, so the two are about 450px apart, not 1,000.
  Save follows the Forms contract: quiet until the draft changes, then teal.
- Refusals stay as today (inline under the field, one message above the buttons), including the
  business-day-start clash.

### 4.3 Deleting a season (`b3`)

- Compact `wt-modal`, heading **"Delete Summer?"**.
- Paragraph 1: "Summer's days, 1 Jun – 31 Aug, become part of Spring and open Spring's hours."
- Paragraph 2: "**Summer's own hours are deleted** for Restaurant and bar, and for the Deli." Each
  department after the first is introduced with "and for", so a department named "Restaurant and
  bar" reads unambiguously. No departments: "No department has its own hours in Summer."
- Paragraph 3, muted: "Special days in Summer keep their own hours." (special days' hours are stored
  against the special day, not the season).
- While the impact loads, paragraph 2 reads "Checking what changes…" and **Delete Summer is greyed
  out** (as the period delete already does). If the read fails, say so and keep today's choice to
  delete anyway, as the comment at the read says.
- **The last season**: its chip menu shows "Delete Winter…" greyed out with the line "A venue needs
  at least one season." under it, instead of a silent disabled item.

### 4.4 Sidebar and search

- **Seasons leaves Venue setup**; the `seasons` screen and `/seasons` route are removed, with
  `seasons-screen.ts` and `seasonsPath`. An old `/seasons` address goes to the Calendar's year view.
- Typing "Seasons" (or "Temporadas") in Search pages finds **Calendar**.

### 4.5 Periods list, desktop (`p1`)

- Heading "Periods", button **"Add period"** (no "+", matching "Add season"). The "Customise
  columns" button above the table is the shared `wt-data-table`'s and stays as it is (the frame
  leaves it out); moving it would change every table and is not part of this work.
- Under the heading, a muted line: "A period is one service, such as Lunch or Dinner: what is served
  and where. You set when it runs on the Calendar." ("Calendar" is a link to the year view.)
- Columns, in order: **Period**, **Hours in Winter (now)** (the current season's name), **Customer
  menu**, **Staff-only menus**, **Floor plan**, **Open in**, then the pinned ⋮.
- **Period**: a **solid** 14px square of the period's colour, 4px radius, then the name.
- **Hours in {season} (now)**: the period's spans in the current season's standard week for its
  department, grouped into runs of days with identical spans. One line per run: a muted day label
  about 72px wide ("Every day", "Mon–Thu", "Sat") then the spans, comma-separated, 24-hour
  ("09:00–13:00, 16:00–20:00"). A span past midnight reads "20:00–00:30". Days without this period
  are not listed. More than three runs: "Varies by day". Special days are ignored.
- **No hours in any season or special day**: muted "No hours yet." then a bold underlined link
  **"Set hours"** in the primary text colour, opening the current season's week for the period's
  department with this period picked (§4.8). Not the warning colour.
- **Open in**: one chip per season the period is painted in (and one per special day, as today),
  each a link to that season's week (`seasonPainterPath` with the department) as today. Chips are
  **at least 28px tall** with 4px between them, the season's tint fill and saturated border. A
  period painted nowhere shows muted "Nowhere yet".
- **Floor plan**: the period's own plan in normal text; when it uses the department's plan, that
  plan's name in muted text; "—" only when there is no plan at all.

### 4.6 Periods list, phone (`p2`)

- Below about 600px the table becomes one white card list (16px radius, 1px border), with a grey
  department heading row (bold) above each department's periods.
- Each period is a row: line 1 the swatch and name (bold, 16px) with the ⋮ at the right in a 44px
  column; line 2 the hours, runs joined with " · " ("Mon–Thu 20:00–23:00 · Fri–Sat 20:00–00:30");
  line 3 the menus (customer menu, then staff-only); line 4 the Open-in chips, wrapping. Lines 2–3
  are muted 13px. Tapping the row opens the period, as a row click does on desktop.
- The page never scrolls sideways.

### 4.7 Deleting a period (`p3`, `p4`)

Compact `wt-modal`, heading **"Delete Dinner?"**.

**A period another period can take over from** (`p3`):

- Paragraph: "Dinner is open in all four seasons, Mon–Thu 20:00–23:00 and Fri–Sat 20:00–00:30." The
  times are the current season's (§4.5 rule); when it is painted in only some seasons, name them
  ("in Spring and Summer"); special days add "and on 2 special days". Then, when it has routing:
  "Its prep-station routing (Kitchen) is removed either way." (today's code removes it in both
  cases).
- Bold line: "**What should happen to those hours?**"
- Two choice cards (1px border, 8px radius, 12px padding; the chosen one gets a primary-coloured
  border and a pale primary tint, the radio filled in primary):
  1. "Another period takes them over", with the period picker (today's `replacementPeriodId`
     combobox, without its "None" option) inside the card, and under it, muted: "Lunch's menus and
     last orders apply then instead." (named for the chosen period).
  2. "Close Restaurant and bar at those times", muted under it: "No orders can be taken then."
- **Nothing is chosen when the dialog opens.** "Delete Dinner" (danger fill) is greyed out until a
  choice is made, and until the impact has loaded. Choosing card 1 with no period picked keeps it
  greyed out.
- A period painted nowhere keeps today's single line ("Not painted anywhere. No hours change.") and
  no choice cards.

**A department's only period** (`p4`):

- Paragraph: "Open is the Deli's only period. **Deleting it closes the Deli every day of the
  year**, in all four seasons and on special days." (seasons and special days named as above).
- Muted line: "To keep the Deli open, add another period for it first."
- No choice cards. The danger button reads **"Close the Deli and delete Open"**.

### 4.8 After adding a period (`p5`)

- Saving **Add period** opens the current season's week for the new period's department (the
  season painter), with the new period already picked as the brush (a new `paint` part in
  `seasonPainterPath`'s address, also used by §4.5's "Set hours").
- Under the brush row, a pale-primary notice (8px radius, bold primary-dark text): "Brunch is saved.
  Drag across the week to give it hours, then Save. Other seasons keep their own weeks: use ‹ › to
  set them too." It shows only when arriving from Add period or "Set hours", and goes once
  something is painted.
- Cancel leaves the week and returns to Periods, with Brunch saved and "No hours yet. Set hours"
  on its row. The unsaved-changes prompt applies as today.
- Editing an existing period still returns to the list.

### 4.9 The period editor

- "Last orders" becomes an `h2`, fixing the skipped heading level.
- "Painted in" becomes "Open in", its chips at least 28px tall (27px today at phone width).

## 5. Words

English (Spanish twin in the same change, matching):

| Today | New |
| --- | --- |
| Painted in / Pintado en | Open in / Abierto en |
| Not painted anywhere / Sin pintar en ningún sitio | No hours yet. Set hours / Sin horario. Poner horario |
| Named in 1 routing cell: … | Its prep-station routing (Kitchen) is removed either way. |
| Its painted time becomes closed in the seasons, and the season shows through on special days. | Close Restaurant and bar at those times · No orders can be taken then. |
| Replace with / None | Another period takes them over (no "None") |
| + Add period / + Añadir periodo | Add period / Añadir periodo |
| The hours of {departments} in it are lost. | {Season}'s own hours are deleted for {A}, and for {B}. |
| Its days join {previous}. | {Season}'s days, {from} – {to}, become part of {previous} and open {previous}'s hours. |

Every sentence above is checked against the code that does what it describes before it ships
(CLAUDE.md §3, help bubbles).

## 6. Help and the guide

- **Help bubbles** (`wt-help-tooltip`, `mode="help-mode"`): one beside the Calendar's "Seasons"
  label ("Each season has its own standard week of opening hours and runs until the next one
  starts. Click a season to set its hours, change its dates or delete it."), and one beside the
  Periods heading ("A period is one service, such as Lunch. Set its menus here; set when it runs by
  painting it on the Calendar's week for each season."), each linking to its guide section.
- **Guide** (`apps/server/src/guide/en/opening-hours.md` and the Spanish twin): rewrite
  `{#seasons}` for the chip menu (and drop "Open Seasons under Venue setup"); move its Staffing and
  Rota paragraphs under a staffing section of their own; rewrite `{#periods}` to say the hours
  column, "Open in", "Set hours", and that a new period opens its week. Keep the `{#…}` ids.
  (2026-11-29: A1625's design moves Staffing and Rota to Team › Rota and their guide text to
  `staff.md`; whichever lands first moves the paragraphs, the other follows.)

## 7. Accessibility checks

- Each chip's menu button is named "Summer · 1 Jun – 31 Aug, options"; the menu items are named in
  full ("Delete Summer…").
- Open-in chip links are named with the period: "Dinner in Spring", not "Spring" alone.
- Delete buttons say why they are greyed out (`aria-describedby` to the line that explains).
- axe in both themes for each new state (chip menu open, season dialog, both delete dialogs, phone
  cards), in the components' `*.a11y.test.ts`.

## 8. Checks the build adds

- Season dialog: the "what moves" box for a moved start, an added season, and Winter across
  February (both a leap and a common year).
- Season delete: confirm greyed out while the impact loads; "and for" list wording; last-season
  reason.
- Periods hours column: identical days grouped, a span past midnight, "Varies by day" past three
  runs, a period painted in no season of the current one.
- Period delete: nothing pre-chosen and Delete greyed out; each choice enables it; the only-period
  dialog; routing line only when routing exists.
- After add: the week opens with the new period picked; "Set hours" does the same; Cancel returns
  with the period saved.
- `/seasons` goes to the Calendar; Search pages finds Calendar for "Seasons".
- Phone: no sideways scroll at 390px; chips ≥ 28px.

Each screen PR shows its built screens beside the frames above (390px, light and dark) and passes
the `impeccable:impeccable-finish-reviewer` against them before landing.

## 9. Order and dependencies

Three slices for lane D, each its own PR:

1. **Seasons onto the Calendar** (§4.1–4.4, the seasons help bubble and guide section). Removes the
   Seasons page.
2. **Periods list and after-add** (§4.5, §4.6, §4.8, §4.9, the periods help bubble and guide
   section, the painter's `paint` address part).
3. **Period delete** (§4.7).

Slice 2's hours column and slice 3's dialog share the "hours summary" rule (§4.5); build it once in
slice 2. A1625 (the Calendar redesign session) is held and not touched by this work; the chips
row is the only part of the year view that changes.

## 10. Not in this work

- The Calendar's own redesign (A1625).
- Demo data: Dinner and Lunch use amber and orange, which look alike; that is the demo's choice, not
  the picker's. The demo seed may move Dinner to another colour in slice 2 if it is one line.
