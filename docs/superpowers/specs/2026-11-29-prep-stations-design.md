# Prep stations: one station form, a Routes table that shows what is set, and deletes that say where dishes go

> **2027-01-01:** the owner replaced the Review route change window and the delete window's list of dishes (frames 7 and 9). See the
> [A2769 design](2027-01-01-a2769-simpler-prep-stations-design.md), part 3.

Status: approved by the owner on 2026-11-29, from the mock-ups described in §3. Item A1668.

## 1. Why

An Impeccable critique of the dashboard's Prep stations page on 2026-11-29 scored it 25 out of 40
(`.impeccable/critique/2026-11-29T14-38-34Z__ice-src-dashboard-prep-stations-screen-ts-112a7a93.md`
in the main checkout, not committed). One reviewer drove the live demo venue in both themes at
1280 and 390 pixels; the other ran the automated checker, which found nothing because it cannot
see inside the page's components. Each point below was checked in the source:

- **Add station and Edit station are two different forms.** Add is a flat list in
  `prep-stations-screen.ts` (`#dialog`), whose required fields after Name and Colour are the four
  late-flag minutes, labelled "Waiting after (min)" and so on, before Ticket printers. Edit is the
  sectioned `prep-station-editor` (`station-editor.ts`), which labels the same fields "Waiting",
  "Overdue", "Forgotten" and "Ready warning". Nothing says what any flag does.
- **"Waiting" means two things.** `prep.health.warm` (the late flag) and `prep.health.waiting`
  both read "Waiting" (`packages/venue-service/src/dashboard/strings.ts`), and the station screen
  calls a dish not yet started "Waiting" (`station.state.queued`, `apps/till/src/i18n/strings.ts`).
- **The default station has two controls and only one is guarded.** "Dishes with no route go to"
  saves the moment a station is picked (`#makeDefault`, called from the field's `wt-change` in
  `prep-stations-screen.ts`), with no preview, while every cell change goes through "Review route
  change". The table's top-left cell, All categories × Every zone, already draws that same
  setting (`#defaultCell`, `routing-grid.ts`), and `selectRoutingCell` never reads a stored All
  categories × Every zone cell (`routing.ts`, the `candidate.kind !== "all"` test).
- **The cell editor's words are the code's.** "From Every zone", a Save that is ready before
  anything changes (deliberate: `savableAtOpen`, `routing-cell-editor.ts`), and a loud red
  "Clear setting" that does not say where the cell goes back to.
- **The delete dialog lists chores, not outcomes.** "Remove 6 normal routing rules." and "Remove
  this printer link: Demo printer." (`station-delete-copy.ts`) read like the real instructions
  above them, and it never says which station the dishes go to next. Its "Before you delete"
  heading is small grey capitals (`.group[data-group="refusals"] h3` in
  `packages/ui/src/components/wt-delete-dialog.ts`), while "Settings that are removed" is bold
  body text: two heading styles in one dialog.
- **Smaller points:** the colour key sits under the table, below the fold; the last zone column
  is cut off at 1280 pixels; row names break mid-word at 390; an Overdue time below Waiting shows
  no error until Save; the hints under two switches sit a paragraph's distance below them.

## 2. Decisions (owner, 2026-11-29)

1. **The station form** (frames 1 and 2): one form for Add and Edit, as drawn ("Yes, this look").
2. **"Late" replaces "Waiting" for the first late flag** (shown in frame 2 and approved with it).
3. **The Routes table colours every cell by where its dishes go**: full colour and a bold name
   where the cell is set, a paler shade of the same colour where it follows another setting, and
   a grey name in a following zone cell when its destination or period choices differ from the
   row's saved Every zone settings (frames 3, 4 and 10). The owner first
   chose plain unset cells, then, shown the consequence: "keep names in grey and i think we should
   add back background colours, it makes it easier to see for each cell which destination it goes
   to". Then, shown the paler shade: "Yes, this look". On 30 November, after seeing the built
   table beside frame 3, the owner confirmed the comparison: "Every zone rule, land".
4. **The separate "Dishes with no route go to" field is removed.** The default station is changed
   by opening the top-left cell, with the same preview as every other cell (frame 7: "Remove the
   field").
5. **The cell editor** (frames 5 and 6), with the wording rewritten after the owner called the
   first draft "badly written jargon", and without its second sentence: "drop the 'choose a station
   here...' sentence, it's just confusing and should be obvious from how the routing table works".
6. **The delete dialog** (frames 8 and 9) as drawn, and the shared dialog's refusal heading
   becomes plain bold in all twelve dialogs that use it ("Yes, all 12 dialogs").

Not changed, a correction recorded: the critique said new stations default to Red. They already
start on the first colour no station uses (`firstUnusedStationColour`,
`packages/shared/src/station-colours.ts`); the demo showed Red because Red is first and unused.

## 3. The approved look

The mock-ups are an HTML drawing on the real token values, kept outside the repository as the
convention requires: `~/waitron-campaign-shared/mockups/2026-11-29-prep-stations/` (`index.html`,
`base.css`, `prep.css` and one PNG per frame). Product counts and category names in them are
illustrative.

**Frame 1, Add station (`f1-add-station.png`).** A `wt-modal` titled "Add station". Always shown, in
this order: Name (required), Colour (required, the colour chooser with its swatch), Ticket printers
with its existing hint under it, and the Held at the pass switch with its hint as the switch's
description, directly under its label. Then three `wt-disclosure` sections, closed, each a bordered
box with a chevron at its start, a bold title and a one-line muted summary of its current values:
**Tickets** (the moved-slip choice, identical dishes, print held groups in advance, changes after
sending), **When it is closed** (the "when closed" station, or "Ask each time"), **Station screen**
(the four late flags in minutes, then Done on the screen). Save is quiet and disabled until a field
changes, as today.

**Frame 2, Station screen opened (`f2-station-screen-open.png`).** The same form in Edit, scrolled.
Opened, the section starts with one muted line, "Counted from when a dish reaches this station.",
then one row per late flag: the minutes field on the left, about 200 pixels wide, and to its right
a small sample of the mark the flag draws, followed by a short phrase saying what it does. Then Done
on the screen. A minutes value out of order shows its error under that field while typing ("Make it
longer than Late (5)."), and Save stays disabled with the bottom message until it is fixed.

**Frames 3 and 4, Routes in light and dark (`f3-routes-light.png`, `f4-routes-dark.png`).** No field
above the search. Under the search and Period, one line of key: each used station's swatch and
name, then "**Bold**: set in that cell. Paler: follows its row's Every zone, or else the category
it sits in." The table:

- a cell **set** in itself: the station's full fill (`--wt-color-station-<colour>`), its name in
  bold `--wt-color-text`;
- a cell that **follows** another setting: a paler fill of its destination's colour (new tokens,
  §4b). A following zone cell hides the name when it matches the row's saved Every zone settings.
  When it differs, it shows the destination in `--wt-color-text-muted` (Mojito and Negroni on the
  Terrace in the frame). Following cells in the Every zone column show the name in muted text.
- the top-left cell reads "All categories" with a second muted line, "and dishes with no route";
- the header row and the first column stay in place while the table scrolls, the first column
  with a soft shadow on its right edge; the last column is reached by scrolling sideways.

**Frame 10, Routes at 390 pixels (`f10-routes-phone.png`).** The first column's heading reads
"Category" and its names wrap between words; station names in cells wrap too. The key wraps.

**Frame 5, a following cell's editor (`f5-cell-inherited.png`).** Heading "Desserts, Terrace". One
sentence: "Desserts on the Terrace go to **Kitchen**, the station chosen for Desserts in all
zones." Then the Station field, then a text link "+ A different station at certain times". Footer:
Cancel, and a ready teal **Set here**.

**Frame 6, a set cell's editor (`f6-cell-set.png`).** One sentence: "Desserts on the Terrace go to
**Deli prep**. Without this choice they would go to Kitchen, the station chosen for Desserts in all
zones." The Station field and the period link, then, after a rule, a secondary button **Go back to
Kitchen**. Footer: Cancel, and Save, quiet until a change.

**Frame 7, the default station's preview (`f7-default-preview.png`).** Opened from the top-left cell
after choosing another station: the existing "Review route change" dialog, with "All categories,
Every zone: this changes Kitchen to Deli prep.", the moved-products box and its Show products
disclosure, Cancel and Confirm.

**Frame 8, delete blocked (`f8-delete-blocked.png`).** Heading "Delete Kitchen?". One sentence on
why: "Kitchen is where dishes with no route go, and two station screens show it." Then, in plain
bold, "Before you can delete it", and a bulleted list whose named places are links: "Choose another
station for **All categories, Every zone** on Routes (dishes with no route go there)." and "Move
these screens to another station: **Pass**, **Station screen**." The delete button reads "Delete
Kitchen", disabled.

**Frame 9, delete allowed (`f9-delete-allowed.png`).** Heading "Delete Downstairs bar prep?". A
sentence naming where its dishes go: "Cocktails, Coffee, Soft drinks and Wine and beer go to
**Kitchen** instead, the setting above them." A sentence for what else it comes off: "It comes off
Demo printer and off the Demo pass profile." Then "**This cannot be undone.**" Footer: Cancel and
a red "Delete Downstairs bar prep".

## 4. What changes

### 4a. One station form

- `prep-station-editor` becomes the form for both Add and Edit; the Add dialog in
  `prep-stations-screen.ts` (`#dialog`, `#field`, `#newStationColour`, `#newStationPrinters`) goes.
  Add keeps its own behaviour: `firstUnusedStationColour`, the printers every station uses, the
  `printers_every_station` hint, its refusals by field, and its save path.
- The always-shown fields and the three `wt-disclosure` sections are as frame 1. The design
  system's [Fold a long form into collapsible sections with summaries](../../developers/design-system.md#fold-a-long-form-into-collapsible-sections-with-summaries)
  is the pattern. A section holding a field with an error opens itself.
- When it is closed stays hidden for the default station, as today (`station.isDefault`).
- The moved-slip choice becomes an ordinary labelled `wt-combobox` (today a `fieldset` with a
  hidden-label combobox, the only field whose label sits above it).
  (2026-11-30: superseded. It is now a switch, and the other two- and three-way choices are
  joined buttons; see the design system's "Choose a setting's control by the question it asks".)
- Switch hints use the switch's own description line; the separate `.note` paragraphs
  (`held-work-hint`, `rest-of-order-hint`) go.
- The minutes order check runs as the value changes, using the existing `prep.threshold_invalid`
  rule but a message naming the field it must exceed ("Make it longer than Late (5).").
- **Wording.** `prep.warm` becomes "Late after (min)" and `prep.health.warm` "Late". Spanish: a
  word distinct from "Esperando" and from Overdue's "Con retraso"; the PR names the choice. The
  four flag descriptions in frame 2 are drafts: write each from the code that draws the mark
  (`classifyBand`, `packages/shared/src/timing.ts`; the station screen's card states; the till's
  floor rings and Ready bar), in English and Spanish, and change the sample marks to match.

### 4b. The Routes table

- Add a paler fill per station colour, `--wt-color-station-<colour>-pale`, light and dark, in
  `packages/ui-core/src/tokens/colors.css`, beside the table in design-system.md's station-colour
  section. Its "station colours" tests gain: `--wt-color-text-muted` is 4.5:1 or more on every
  pale fill, and `--wt-color-text` 4.5:1 or more on every full fill, in both themes. The mock-up
  mixed 45% of the full fill into `--wt-color-surface`; the values the tests pass decide.
- `routing-grid.ts` paints a set cell with the full fill and a following cell (styles `inherited`,
  `differs` and `blank`) with the pale fill of its destination. Text stays as today: set cells
  bold, `inherited` and `differs` cells the muted name, `blank` cells nothing visible (the spoken
  label keeps the name).
- The key moves above the table and gains the sentence in frame 3. Headers and the first column
  become `position: sticky`, the first column with a right-edge shadow.
- At narrow widths the first column's heading uses a shorter string ("Category" / "Categoría") and
  names wrap at spaces (`overflow-wrap: normal`, no `word-break`).

**29 November 2026, watcher clearance for slice 2.** Use the row's saved Every zone destination
for the muted-name comparison. Frame 3 shows Mojito's blank Downstairs bar zone cell after its
named Terrace cell. The two zone cells send to different stations, and the blank cell matches
Every zone.

### 4c. The default station lives in the top-left cell

- Remove the `default-setting` block from `prep-stations-screen.ts`: the field, `#makeDefault`'s
  call from it, `defaultError`, and the read-only sentence. Keep `routing.default_repair`, drawn
  above the table when the venue has no usable default.
- The top-left cell opens the cell editor like any other. Its sentence: "Dishes with no route go to
  **Kitchen**." It has no "Go back to" button (there is nothing to fall back to), and its Station
  field is required. Choosing a station and confirming shows "Review route change"; its preview
  counts the products that move, as for any cell. Confirm calls the existing default-station
  write (`setDefaultStation`).
- The preview needs the server to count moves for a default change: extend `previewRoutingChange`
  (`packages/venue-service/src/routing-store.ts`) or add a sibling, reusing its move calculation.
- Today the top-left cell is drawn as text, not a button (`#defaultCell`). It becomes a button only
  with `canMakeDefault`; without it, it stays text. _22 December 2026: every cell a person can open is now a
  link; see the PR 3 section of the [links plan](../plans/2026-12-21-a2230-links.md)._

### 4d. The cell editor

- Replace `routing.editor_from` ("From {source}") with one sentence naming the row, the zone, the
  station and why, by where the choice comes from (`#source` in `routing-grid.ts` already works it
  out):
  - its own row's Every zone: "{row} on the {zone} go to {station}, the station chosen for {row}
    in all zones."
  - another row's cell (its category): "{row} on the {zone} go to {station}, the station chosen for
    {category}." (with "in {zone}" when that cell is a zone's, not Every zone);
  - the default: "{row} on the {zone} go to {station}, where dishes with no route go."
  A set cell: "{row} on the {zone} go to {station}. Without this choice they would go to
  {fallback}, …" with the same three endings. Every zone's own cells read "{row} in all zones …".
  Spanish follows the same pattern; the PR shows both.
- A following cell's Save is labelled **Set here** (`savableAtOpen` unchanged). A set cell's
  "Clear setting" becomes a secondary button **Go back to {fallback}** after a rule, not in the
  footer.
- `routing.add_line` becomes "+ A different station at certain times".

### 4e. The delete dialog

- **Shared dialog.** In `wt-delete-dialog.ts`, the refusals heading loses its small-caps rule and
  is styled as the other group headings. That changes every dialog using the component; take a
  look at each in both themes. `prep.delete_refusals` becomes "Before you can delete it".
- **Heading:** "Delete {station}?", and the confirm button "Delete {station}".
- **Refusals** become linked sentences (frame 8): the default station's names the top-left cell
  and links to Routes with that cell's editor opened; a screen's names each screen and links to
  the page where that screen's station is changed (check which, from the refusal's targets).
- **Allowed** (frame 9): station delete copy moves to the shared dialog's `summary` form (as
  `printer-delete-copy.ts` does). The server's delete impact (`station-delete-settings.ts`) adds
  where the routed dishes go: for each group of removed cells, the categories or products and the
  station they fall back to, from the same calculation `previewRoutingChange` uses. The sentence
  lists up to four names, then "and {n} more". Printer links, profile screens, Made here, daily
  settings and last-orders settings become one sentence of what the station comes off; work that
  ends keeps its own sentence.

### 4f. Guides

`apps/server/src/guide/en/kitchen-service.md` and its Spanish twin: the late-flags paragraph in
"Keep food visible until service ends" (names and where they are set), "Delete a prep station"
(what the window now says), and "Choose where unrouted dishes go" (`{#default-station}`: open the
top-left cell on Routes). Check `apps/server/src/guide-content.test.ts` and
`scripts/guide-links.test.ts` still pass; no section id changes.

## 5. Not changing

- How routing chooses a station (`selectRoutingCell`), period routes, and what a cell edit stores.
- The Stations table's columns, and the station colour list.
- `savableAtOpen` on a following cell.
- How a new station's colour and printers are chosen.

## 6. How to build it

Three slices for lane D, each with screenshots in its PR beside the matching frame, in both themes
at 1440 and 390 pixels, and an `impeccable:impeccable-finish-reviewer` pass against the frames
before landing.

1. **Station form and wording (§4a, its part of §4f).** Tests: Add and Edit render the same form;
   Add keeps its first-unused colour, every-station printers and refusals; a field error inside a
   closed section opens it; the minutes order error shows on change and Save stays disabled; the
   unsaved-changes tests for both. The axe tests cover each section open and closed in both themes.
2. **Routes table, default cell and cell editor (§4b, §4c, §4d, their part of §4f).** Tests: the
   new tokens' contrast cases; a set cell paints full and a following cell pale, by measured
   computed colour; `differs` shows the name; the top-left cell opens the editor, previews, and
   writes the default; no default field remains; each editor sentence for each source, in both
   languages; Go back to writes the clear.
3. **Delete dialog (§4e, its part of §4f).** Tests: the server impact names fallback stations for
   removed cells (a database test with a category, a product and a zone cell); the copy's
   sentences and the four-name cut-off; links in refusals; the shared heading change in
   `wt-delete-dialog`'s tests, and a look at the other eleven dialogs.
