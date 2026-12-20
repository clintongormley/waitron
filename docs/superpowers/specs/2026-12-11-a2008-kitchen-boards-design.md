# A2008: kitchen boards that read from across the kitchen

Status: approved by the owner, 11 December 2026 (the drawings and the answers quoted in section 1).
Written for the building lane, its plan reader and the design-review lane.

Drawings (never committed): `~/waitron-campaign-shared/mockups/2026-12-11-kitchen-boards/`.
`png/k1` to `png/k20` (no k10), each `-light` and `-dark`; `html/build.cjs` writes the pages and retakes
the pictures (`PW=<the workspace's playwright index.js> node build.cjs`); `NOTES.md` lists every frame;
`today/` holds the screens as they were on 11 Dec; `critique-2026-12-11.md` is the critique behind this
(28 findings, F1 to F28; also in the main checkout's git-ignored `apps/till/.impeccable/critique/`).

Until now the kitchen and pass boards had no approved drawing (DESIGN.md, "Screens with no approved
drawing"). These drawings become their current drawing.

## 1. Where this came from, and the owner's words

An Impeccable critique of the kitchen device screen on the owner's demo box, with real test orders,
the device switched between its Station, Pass and Pass display profiles. It scored 16/40: the safety
pieces (allergy line, held courses, the stale-screen warning) were right, but dish names were 14 px,
the waiter's note 12 px grey, a one-tap move had no visible control and no undo, "Diet not reviewed"
sat in amber on every dish, and the device's own controls took the top 103 px of an 813 px screen.

The owner's answers, session "impeccable-kitchen-critique", 11 Dec 2026. Each is the question as the
owner saw it, then the label picked or the words typed.

1. "The kitchen screen critique found five main problems: (1) dish names and the waiter's note too
   small to read from across the kitchen, (2) Station cards move on an invisible tap with no undo, (3)
   amber "Diet not reviewed" on every dish, (4) solid-teal "Close for today" and a Merged view that
   pushes tickets down, (5) held courses with no Fire and no reason. Which should a drawing tackle
   first?" → **"Readability first"**.
2. "How much of the critique's 28 findings should the drawing and plan cover?" → **"Everything"**.
3. Unprompted: **"also the pass screens lose a lot of vertical space to language, theme etc"**.
4. "The kitchen screen's Board/Tickets switch was removed on 27 Oct (#2123), after you approved "one
   card per batch" in the October device-screens design. Today a dish-by-dish view survives only as the
   Overview column (a count per dish, hidden under Columns). What should the new drawing do?" →
   **"Overview on, larger (Recommended)"**.
5. "The language, theme, help and about buttons take the top 103 px of the Pass (the first column starts
   183 px down an 813 px screen). How should the drawing reclaim it?" → **"one header row including the
   logo"**; then, shown the drawings: **"by logo, i meant the waitron logo"**.
6. "A held course can't show its allergy until it's fired (from reading the code: the allergy is copied
   onto a dish only at firing). Should held cards show the table's allergies?" → **"Yes, show them
   (Recommended)"**.
7. Shown the merged drawing: **"how does the merged pass work? do you have to tap into each station? or
   does it show all stations on one screen? in which case each station should be marked."** Answered:
   one board for every station; each card now carries its station's colour tag (section 3.7).
8. "Redrawn with the Waitron logo, and Merged as one board where every card carries its station's colour
   tag (Pass and Merged pictures just above). Is this the right look?" → **"Yes, write it up"**.
9. Unprompted: **"the kitchen screen device profiles screen may need updating too?"** Then, to "Which
   changes should the dashboard's device profile "Kitchen screen" tab get alongside the new kitchen
   boards (drawn and specced together)?": **"Reword the Fire switch, i think the text size should be
   settable on the device rather than in the device profile, no? also merged/stacked"**; and, shown a
   profile drawing with a Merged/Stacked choice in it: **"no i meant the merged/stacked should be on
   the device, not in the profile"**.

10. Later the same day: **"how do you close a station when the screen shows multiple stations?"**, then
    **"show me first, and shoe me the one item at a time flow as well"**, then **"i'm not sure it is just
    one item at a time, i think you need to be able to mark individual items in a ticket as ready as
    well"**.
11. Shown the chip menus, a Stacked board and per-dish buttons, to "Kitchen boards (pictures just above):
    Merged stations get a ⌄ on each station chip that opens Close for today / Open; Stacked gives each
    station its own heading with Close for today. Every station card with 2+ dishes gets a Start/Ready
    button on each dish plus Start all / All ready for the card. Is this right?": **"stacked is a waste
    of time, it's a bad layout. it should be either merged or tabs, and tabs should show the most
    important status (eg forgotten). in the first image, hake is crossed out as ready, but there is not
    undo button"**.
12. "With a button on every dish and an all button on every card, each prep station's dashboard setting
    "Done on the screen: One item at a time / Whole ticket at once" no longer changes anything. Remove
    it?" → **"Remove it (Recommended)"**.
13. Shown tabs with "⚠ 1 forgotten" and "1 late" labels: **"i don't think we need the full "forgotten"
    text, it'll make the tabs bounce around a lot. intead we can just reuse the dot colour and have a
    two level warning, eg red and flashing red, to indicate late and forgotten"**.
14. "Station tabs (picture just above): no words, the station's dot turns solid red when something is
    late and flashes red when something is forgotten (a steady ring with reduced motion), each dot in a
    fixed slot so tabs never move. Right?" → **"Yes, add to the spec"**.

15. **"what about the screen that shows the whole order?"** Offered three readings (the "Also on this
    order" list on station cards, missing from the drawings; the pass; the old Tickets view), and asked
    "Is it the first one you mean, or something else?": **"yes"**.
16. Shown "Also on this order" drawn on station cards, asked to add it to the spec: **"Yes, add to the
    spec"**, followed by **"i wonder if it is more specific than that, eg not the whole order but i'm
    interested in this station (which i run) and this other station (read only view)"**.
17. "A station screen that runs Kitchen and watches Deli prep read-only: in the device profile each
    station would be Runs / Watches / not shown. How should the watched station appear on the screen?"
    → **"on my cards. but i don't think we should define this in the profile. each station can configure
    their own setup. but there is overlap with the tabbed version. which tabs do we show? read-write or
    also read-only? (for a pass display they'd all be read only) with tabs, if i have x and y as
    read-write and z as read only, what do i show as "also on this order" when i'm on tab x? y and
    z?"**
18. "When a screen watches nothing, what does it show?" → **"Nothing (Recommended)"**.
19. Shown a "Watch stations" menu: **"we need a way to choose which stations we control too. so the
    device profile would say show stations X, Y, Z. the device would choose that it wants to control X
    and Y, and watch Z. Similarly the station could just choose to control X and to watch nothing"**.
20. Shown the Stations panel (Control / Watch / Off per station, Merged or Tabs): **"Yes, add to the
    spec"**.

21. Told the plan must fit "at least one station on Control" with profiles lacking "Marks dishes
    ready": **"this needn't be the rule. if all stations are read only, that's essentially a pass
    display, no?"**. Asked what such a screen shows: **"show me the two mockups for comparison"**.
22. "A station screen with every station on Watch (pictures just above): which should it show?" →
    **"The Pass display (Recommended)"** (picture `k19`, over the view-only station boards of `k20`).

Also decided in the same session but built separately: "Remove all three" messages after Send on the
till (queued to lane D through the watcher inbox, 11 Dec 14:53). Not part of A2008.

## 2. What changes, in one list

1. One header row with the Waitron logo; the device's language, theme, text size, help and about move
   into one ⋮ menu (F21, F19).
2. Dish lines become the largest text on the board; the waiter's note in full ink (F1, F26, F24).
3. No "Diet / Diet not reviewed" line on kitchen boards (F2).
4. One shared kitchen card for the pass and the station: one head order, one lateness signal, one
   action style (F4, F5, F6, F10, F11, F13, F14, F15).
5. A visible button per card, and on a station card with two or more dishes a button per dish, instead
   of an invisible tap; Undo on a finished dish's row, and an Undo bar after a whole-card move (F3,
   F16). The prep stations' "Done on the screen" setting goes.
6. Held cards show the table's allergies and who releases them (F9, open question 3 of the critique).
7. Overview on by default on station screens, larger, "1 held" instead of "+1" (F12, F27).
8. Several stations: Merged (a row of station chips with menus, every card tagged with its station's
   colour) or Tabs (one station at a time, each tab's dot warning of late or forgotten work); Stacked
   goes (F7, F8, F28).
9. Pass display looks like what it is (F20).
10. A profile change keeps the old board until the new one draws (F17, F18).
11. The device chooses its own text size, and in a Stations panel which of its profile's stations it
    controls, watches or leaves off, and Merged or Tabs (3.13).
12. The dashboard's Pass switch says what it allows (F9).
13. Station cards list the order's dishes at the screen's other controlled or watched stations
    ("Also on this order", 3.6).

## 3. How it looks

Sizes are for a 1512 × 900 counter screen at text size Normal; see 3.10 for text size.

### 3.1 Header (all kitchen boards; `k1`, `k3`, `k5`)

One 68 px row, 24 px side padding. Left: the Waitron lockup (`wt-waitron-lockup`, 26 px tall; 18 px on a
phone), then the board's name at 26 px bold: "Pass", the station's name on a one-station screen
("Kitchen"), or "Stations" when it covers several. On a station screen, after the name, "n dishes to make" at 18 px
muted. Right: on a one-station screen a quiet "Close for today" button (on Tabs, "Close Kitchen for today"
naming the station on screen, or "Open" when that station is closed) (secondary, 48 px, transparent);
then "Columns" (columns icon and word, 48 px, secondary) except on a Pass display; then a 48 × 48 ⋮
button. Nothing else: the "Stations: Deli prep, …" line under the name goes; the separate help, about,
theme and language buttons go into the ⋮ menu. "Choose another device" keeps today's rule (from reading
`apps/till/src/till-app.ts` around 13355: shown on development and demo boxes only); it goes into the ⋮
menu as its last row where shown.

### 3.2 The ⋮ menu (`k2`, `k12`)

**13 Dec 2026:** The kitchen device menu opens from ☰ on every board. [Owner decision](../../developers/design-decisions.md#the-kitchen-device-header-station-pass-and-pass-display).

A 300 px menu under the ⋮ button with rows 52 px tall: Language (current value, chevron), Theme (current
value), Text size (current value), Stations (a short summary: "2 controlled · 1 watched", "Kitchen · 1 watched"; opens the
Stations panel, 3.13; only on a station screen whose profile allows more than one station), a divider, Help, About Waitron. Each value row opens its choices the way
today's language and theme controls do.

### 3.3 Column headings

52 px bars, white surface, 1 px border, 8 px corners. The name at 19 px bold in normal ink (no
uppercase), the count in a grey pill (`--wt-color-badge-neutral-tint`), the collapse chevron at the right
in muted ink. Column names do not change (Pass: To fire, In progress, Ready; Station: Waiting, Preparing,
Ready); see 3.5 for the caption that made "In progress" read wrong.

### 3.4 The card (both boards; `k1`, `k3`)

- White surface, 10 px corners, no inner boxes: the head, an optional band, the dish rows and the
  action area are separated by hairlines.
- **Head line:** the table's short name at 30 px extra bold; the course name at 21 px semibold, wrapping
  rather than truncating; at the right the age label: minutes ("8 min") at 20 px extra bold in an 8 px
  rounded label.
- **Second line, 16 px muted:** on a merged station board first the station tag (3.7); the order number
  ("#441"); a red filled "ALLERGY" label when any dish on the card has an allergy; on a held card who
  releases it ("Held by the waiter") or, on a To fire card the pass releases, when it was asked ("Asked 1
  min ago"). "Group n" is not shown; "New order / Next course / Added" is not shown.
- **Lateness:** no bar down one side (Impeccable's craft floor rules a one-sided bar out). Fresh: 1 px
  border, grey age label. Warm: 3 px border and a filled age label in the warning colour. Late: the same
  in the danger colour. Ready: 3 px border in the success colour and a pale-green "Ready 3 min" label
  (`--wt-color-tab-ready-tint`, `--wt-color-badge-success-text`). Teal never marks a state; green means
  ready only (a just-arrived card is not green). The age bands themselves are today's.
- **Held card:** 2 px dashed border in muted ink, no fill, no age label. Dishes in normal ink.
- **Table allergy band (held cards; new):** under the head, a pale-red band
  (`--wt-color-notice-danger-tint`) with a warning icon and "Table allergy · Seat 2: Cereals containing
  gluten (Wheat)" at 19 px bold in the danger colour, one line per allergy answer.

### 3.5 Dish rows

- Quantity ("2×") and the kitchen name at 26 px bold, names exactly as typed; the name wraps.
- Options and extras under it at 19 px in normal ink ("Whisky sauce · Rare").
- The waiter's note on its own line at 19 px in normal ink, with the speech-mark icon of the approved
  notes frame 5 (`mockups/2026-11-29-station-notes/5-dish-rows-*.png`).
- A dish's allergy: "ALLERGY · Seat 2: …" at 19 px extra bold in the danger colour (today's
  `kitchen-allergy-block`, larger).
- **Pass only**, a caption at 16 px muted: the dish's state, then its station with that station's colour
  dot: "Not started · ● Downstairs bar", "Preparing · ● Kitchen", "Ready · ● Kitchen" with "Ready" in
  the success colour. "Waiting" becomes "Not started" in this caption only (F13).
- **Station only:** a dish already Ready on a card still preparing is struck through, muted, with "Ready"
  under it in the success colour.
- No "Diet / Diet not reviewed" line on any kitchen board. A diet the dish actually declares (for
  example Vegan) is not drawn either in this design; the dashboard keeps the diet review.

### 3.6 Actions

- One action area per card, under the dishes, 12 × 16 px padding; its main button 64 px tall, full
  width, 23 px extra bold.
- **Station, a card with one dish:** one big button only: "Start" (outlined: 2 px border in text colour,
  surface fill) while Waiting, "Ready" (teal) while Preparing.
- **Station, a card with two or more dishes (`k16`):** each dish row has its own step button at the
  row's right end, 52 px tall, at least 110 px wide, 19 px extra bold: "Start" (outlined) while the dish
  waits, "Ready" (teal) while it cooks. The card's big button reads "Start all" (outlined) while any dish
  waits and "All ready" (teal) once every dish is cooking. A dish marked Ready is struck through, muted,
  with "Ready" under it in the success colour, and its row button becomes a quiet "Undo" (1 px border,
  semibold) that puts that dish back to Preparing. A dish that is cooking on a Waiting card shows
  "Preparing" under its name. This holds on every station: there is no per-station mode.
- **Station, Waiting card:** beside the big button, a "Move…" button (arrow icon and word, 64 px tall,
  secondary): one per card, replacing the one under every dish. It opens today's move dialog for the
  card's dishes.
- **Station, Ready card:** "Back to Preparing", quiet secondary, 52 px.
- **"Also on this order" (station cards; `k3`, `k15`):** between the dishes and the action area, a
  section on the page's grey (`--wt-color-bg`), 10 × 16 px padding: the heading "Also on this order"
  (15 px bold muted), then one 30 px row per dish: the station's colour dot, the quantity and kitchen
  name (17 px semibold), "· station name" (muted), and at the right its state (17 px semibold muted:
  "Waiting", "Preparing", "On hold"; "Ready" in the success colour). Dishes of the same course first.
  It lists that order's dishes from the stations this screen controls or watches (3.13) whose cards are
  not on screen now: on Tabs, the other controlled stations and the watched ones; on Merged or a
  one-station screen, the watched ones. View only. With nothing to list, the section is not drawn (so
  a screen that controls one station and watches none shows none). Today's separate "Goes with …" line
  (`station.goes_with`) is dropped: the list names the stations.
- **Pass, In progress card:** "Ready", teal.
- **Pass, To fire card the pass releases:** "Fire", teal (today's rule for when Fire shows,
  `apps/till/src/state/pass-view.ts` around 116, is unchanged).
- **Pass, held card the waiter releases, and Pass, Ready card:** no button. The Ready card leaves when
  served, as today.
- Tapping a card's head or a dish row moves nothing (today it advances the card or the dish).
- **Undo bar (`k4`):** after a whole-card move (Start, Start all, Ready, All ready, Back to Preparing or
  Fire), a bar centred 26 px above the bottom
  edge, 60 px tall, dark ground (light in the dark theme), for about five seconds: "D3 · Sharing plates
  moved to Preparing" and an "Undo" button. Undo puts the card back to the step it came from. The board
  does not scroll or jump when a card moves.

### 3.7 Several stations: Merged or Tabs (`k5`, `k12`, `k13`, `k14`, `k15`)

The device chooses, in its ⋮ menu (3.2). Stacked, today's other layout, is removed.

**Merged (`k5`).** One board for every station the device covers, as today: a card is one station's
share of a table's course. Under the header, a row of 48 px chips, one per station: the station's colour
dot, its name in bold, its count of dishes to make, and a ⌄ at the end; a closed station shows its dot,
its name and "· closed" in muted text, and the ⌄. On the board, the second line of every card starts
with a station tag: a 30 px pill in the station's pale colour with its dot and name (the prep-station
palette, `--wt-color-station-<colour>` and `-dot`). Overview rows carry the same dot before the dish
name.

**A chip's menu (`k13`, `k14`).** Tapping a chip draws it with a 2 px border in text colour and opens a
300 px menu under it: the station's dot and name (19 px extra bold), then "Open · 4 dishes to make" or
"Closed for today" (16 px muted), a divider, and one 52 px row: "Close for today" for an open station,
"Open" for a closed one, each with today's confirmation.

**Tabs (`k15`).** Under the header, a row of tabs, one per station the screen controls (watched
stations are never tabs), 60 px tall, divided from the board
by a hairline. Each tab: a fixed 22 px slot holding the station's dot, then its name at 19 px and its
count (muted); a closed station reads "Upstairs bar · closed". The selected tab is extra bold in normal
ink with a 4 px teal underline; the others semibold muted. The board under the tabs is that one
station's board. The tab's dot carries its station's most urgent state, with no words, so no tab
changes width: its own colour when all is well; a solid red dot (danger) when any card on it is late;
a red dot with a pale-red halo ring that flashes when any dish on it is forgotten (the same "forgotten"
the pass flags today, `expo.item_forgotten`). With reduced motion the halo stays still. Because a
station's own colour may be red, the warning dot keeps its halo or a slightly larger size so the two
read differently; the lane checks this against the red station colour.

### 3.8 Overview (`k3`, `k5`)

On by default on station screens from about 1200 px wide; off by default below that and on the pass
(Columns can still switch it). 250 px wide. Each row: the dish's kitchen name at 19 px bold (wrapping, with
12 px clear of the count), the count at 24 px extra bold; portions still held as "1 held" in 15 px muted
text under the count.

### 3.9 Pass display (`k6`)

The pass board with no Fire, Ready or Undo, no Columns button, and a "View only" label (16 px bold muted,
1 px border) in the header before ⋮. Its name stays "Pass".

### 3.10 Text size (`k2`, `k12`)

A per-device choice in the ⋮ menu: Normal, Large, Extra large, kept on the device the way its theme is.
Normal is the sizes in this section; Large and Extra large scale every size in the board (not the
header) by about 1.15 and 1.3. It does not change the venue's text size for tills.

### 3.11 Profile change on the device (`k7`)

When the device's profile changes, the old board stays, dimmed to about 45 %, under a 52 px grey strip
"Switching to Station…" (or Pass, Pass display) until the new screen draws. No blank page.

### 3.12 Narrow screens (`k8`, `k9`)

1024 × 768: the same board, Overview hidden by default. 390 × 844: a 60 px header (18 px logo, the name,
a Columns icon button, ⋮); each column a collapsible 52 px bar; cards full width.

### 3.13 The Stations panel (`k17`, `k18`)

The ⋮ menu's Stations row opens a 470 px panel beside the menu: the heading "Stations" (17 px extra
bold) and "Watched stations show on cards, view only" (15 px muted), then one 60 px row per station the
device's profile allows: its colour dot and name, and at the right a three-way choice, **Control |
Watch | Off** (the selected one filled in text colour, as the till's other pick-one choices). At least one station
stays on Control or Watch: the last one cannot be set to Off. With every station on Watch, the screen shows the Pass display for its watched stations (`k19`): the
pass board of 3.9, view only, its header naming the stations ("Kitchen + Deli prep") with the "View
only" label; the ⋮ menu keeps Stations so a cook can take one back on Control. When two or more are on
Control, a last row "Stations I control" offers **Merged | Tabs**. The choices are kept on the device, as its
theme is. Controlled stations are the screen's board (one board, Merged, or one tab each); watched
stations appear only in "Also on this order"; Off stations do not appear. A device whose profile
shows the Pass display has no Stations panel.

### 3.14 Dashboard: device profile, Kitchen screen tab (`k11`)

Only the Pass switch changes its words: "Can fire and mark orders ready" becomes **"Marks orders ready,
and fires courses that wait for the pass"**, in English, Spanish and Catalan
(`device_profiles.till.pass_actions` in `apps/dashboard/src/i18n/strings.ts` and its twins). The same
switch appears on a till profile's kitchen choice. The profile's Stations list now means the stations a device may show; the device chooses among them
(3.13). Nothing else on the tab changes; Merged/Tabs, watching and
text size are the device's own (section 1, answer 9).

## 4. Behaviour the box and the till need

1. **Held cards show the table's allergies.** Today a dish carries an allergy only once fired or sent to
   wait for the pass (by reading `readTicketAllergies` in `packages/venue-service/src/kitchen-allergy.ts`, which reads only frozen allergies, and
   `working-order-kitchen-fire.ts` around 373 and 785). The station and pass reads must give a held card
   the table's recorded allergy answers. A reading, not a run: the plan confirms it first.
2. **Undo** needs a way back one step for each move the card button makes (Waiting ↔ Preparing ↔ Ready;
   Fire within its own rules). The plan checks which already exist (Back to Preparing does).
3. **A profile change** reaches the device as soon as the live update arrives, rather than up to 18 s
   later as seen on the demo box (F18); the device keeps the old board until the new one is ready.
   **19 Dec 2026.** The owner chose a [three-second check](../plans/2026-12-19-a2008-profile-pickup.md#timing)
   in place of the live trigger above. Permission-only edits keep their existing timing.
4. **Per-dish and whole-card steps on every station.** Today a prep station's setting "Done on the
   screen" ("One item at a time" or "Whole ticket at once", `kitchen_stations.bump_mode`, strings
   `prep.bump_mode*` in `packages/venue-service/src/dashboard/strings.ts`) decides what a tap moves. It
   is removed from the Prep stations editor, and the boards always offer both (3.6). Whether its column
   is dropped is the plan's choice (no data carry-over is needed before go-live).
5. **Undo on a dish:** a finished dish goes back to Preparing from its own row (3.6).
6. **Tabs and the Stations panel:** the device remembers, for each station its profile allows, Control,
   Watch or Off, its Merged or Tabs choice and its selected tab, as it remembers its theme. When the
   profile's list changes, a station new to it starts on Control and one removed is forgotten. Each
   tab needs its station's late and forgotten state from the reads the board already makes.
7. **"Also on this order"** needs, for each card, the order's dishes at the watched and other
   controlled stations with their state. Today's reads carry the whole order's other dishes
   (`group.elsewhere`, drawn at `apps/till/src/widgets/station-queue.ts:532-549`); the board filters
   them to the stations 3.6 names. A watched station's dishes are read only.
8. A profile without "Marks dishes ready" offers only Watch and Off in the Stations panel, so such a
   device always shows the Pass display for its stations (3.13).

## 5. Pieces used

`wt-waitron-lockup`; the shared menu and segmented choices the till already uses for language and
theme; the prep-station colour tokens; `kitchen-allergy-block`; the notes speech-mark icon of the
approved notes frames; the shared button. The two hand-made cards (`pass-board.ts` `.ticket` and
`station-queue-styles.ts` `.ticket`) become one shared kitchen card piece used by both boards (F4), added
to the shared pieces list and design-system.md in the same PR.

## 6. Not decided

- Whether the expediter may fire a course the waiter holds (critique question 2): drawn as today, no.
- The exact Large and Extra large factors (3.10); the lane measures them at 1024 and 1512.

## 7. For the builders

- DESIGN.md: the design-review lane adds this to "Current drawings" (Till) and removes the boards from
  "Screens with no approved drawing"; the building PRs write a `Design rule change:` line.
- Every screen PR shows the built board beside its frame, light and dark, at 1512, 1024 and 390, and
  passes the Impeccable finish reviewer against these frames before landing.
- The guides (English and Spanish) change where they describe tapping a card or a dish, the device
  buttons, Merged/Stacked (now Merged/Tabs) and the Diet line, and the Prep stations guide loses "Done on the screen".
- Suggested order: (1) the shared card with sizes, no Diet line, the header and ⋮ menu; (2) card and dish buttons, row Undo and the Undo bar, and the "Done on the screen" setting's
  removal; (3) merged chips and their menus, station tags, Tabs in place of Stacked, the Stations panel and
  "Also on this order", Overview defaults; (4) held-card allergies (box side); (5)
  profile-change strip and faster pickup; (6) text size; (7) the dashboard switch's words.
