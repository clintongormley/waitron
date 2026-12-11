# A2008: kitchen boards that read from across the kitchen

Status: approved by the owner, 11 December 2026 (the drawings and the answers quoted in section 1).
Written for the building lane, its plan reader and the design-review lane.

Drawings (never committed): `~/waitron-campaign-shared/mockups/2026-12-11-kitchen-boards/`.
`png/k1` to `png/k12` (no k10), each `-light` and `-dark`; `html/build.cjs` writes the pages and retakes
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

Also decided in the same session but built separately: "Remove all three" messages after Send on the
till (queued to lane D through the watcher inbox, 11 Dec 14:53). Not part of A2008.

## 2. What changes, in one list

1. One header row with the Waitron logo; the device's language, theme, text size, help and about move
   into one ⋮ menu (F21, F19).
2. Dish lines become the largest text on the board; the waiter's note in full ink (F1, F26, F24).
3. No "Diet / Diet not reviewed" line on kitchen boards (F2).
4. One shared kitchen card for the pass and the station: one head order, one lateness signal, one
   action style (F4, F5, F6, F10, F11, F13, F14, F15).
5. A visible button per card instead of an invisible tap, and an Undo bar after a move (F3, F16).
6. Held cards show the table's allergies and who releases them (F9, open question 3 of the critique).
7. Overview on by default on station screens, larger, "1 held" instead of "+1" (F12, F27).
8. Merged stations: a row of station chips, every card tagged with its station's colour (F7, F8, F28).
9. Pass display looks like what it is (F20).
10. A profile change keeps the old board until the new one draws (F17, F18).
11. The device chooses its own text size and its Merged/Stacked view in the ⋮ menu.
12. The dashboard's Pass switch says what it allows (F9).

## 3. How it looks

Sizes are for a 1512 × 900 counter screen at text size Normal; see 3.10 for text size.

### 3.1 Header (all kitchen boards; `k1`, `k3`, `k5`)

One 68 px row, 24 px side padding. Left: the Waitron lockup (`wt-waitron-lockup`, 26 px tall; 18 px on a
phone), then the board's name at 26 px bold: "Pass", the station's name on a one-station screen
("Kitchen"), or "Stations" when merged. On a station screen, after the name, "n dishes to make" at 18 px
muted. Right: on a one-station screen a quiet "Close for today" button (secondary, 48 px, transparent);
then "Columns" (columns icon and word, 48 px, secondary) except on a Pass display; then a 48 × 48 ⋮
button. Nothing else: the "Stations: Deli prep, …" line under the name goes; the separate help, about,
theme and language buttons go into the ⋮ menu. "Choose another device" keeps today's rule (from reading
`apps/till/src/till-app.ts` around 13355: shown on development and demo boxes only); it goes into the ⋮
menu as its last row where shown.

### 3.2 The ⋮ menu (`k2`, `k12`)

A 300 px menu under the ⋮ button with rows 52 px tall: Language (current value, chevron), Theme (current
value), Text size (current value), Stations (current value: Merged or Stacked; only on a station screen
covering more than one station), a divider, Help, About Waitron. Each value row opens its choices the way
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
- **Station, Waiting card:** "Start", outlined (2 px border in text colour, surface fill), with a "Move…"
  button (arrow icon and word, 64 px tall, secondary) beside it: one per card, replacing the one under
  every dish. It opens today's move dialog for the card's dishes.
- **Station, Preparing card:** "Ready", teal (primary).
- **Station, Ready card:** "Back to Preparing", quiet secondary, 52 px.
- **Pass, In progress card:** "Ready", teal.
- **Pass, To fire card the pass releases:** "Fire", teal (today's rule for when Fire shows,
  `apps/till/src/state/pass-view.ts` around 116, is unchanged).
- **Pass, held card the waiter releases, and Pass, Ready card:** no button. The Ready card leaves when
  served, as today.
- Tapping a card's head or a dish row moves nothing (today it advances the card or the dish).
- **Undo (`k4`):** after Start, Ready, Back to Preparing or Fire, a bar centred 26 px above the bottom
  edge, 60 px tall, dark ground (light in the dark theme), for about five seconds: "D3 · Sharing plates
  moved to Preparing" and an "Undo" button. Undo puts the card back to the step it came from. The board
  does not scroll or jump when a card moves.

### 3.7 Merged stations (`k5`, `k12`)

One board for every station the device covers, as today: a card is one station's share of a table's
course. Under the header, a row of 48 px chips, one per station: the station's colour dot, its name in
bold and its count of dishes to make; a closed station shows its dot, its name and "· closed" in muted
text. Tapping a chip opens that station's menu: Close for today, or Open, with today's confirmation. On
the board, the second line of every card starts with a station tag: a 30 px pill in the station's pale
colour with its dot and name (the prep-station palette, `--wt-color-station-<colour>` and `-dot`).
Overview rows carry the same dot before the dish name. Stacked keeps today's layout of one board per
station, each under its own 60 px station heading (name, dishes to make, quiet Close for today,
Columns).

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

### 3.13 Dashboard: device profile, Kitchen screen tab (`k11`)

Only the Pass switch changes its words: "Can fire and mark orders ready" becomes **"Marks orders ready,
and fires courses that wait for the pass"**, in English, Spanish and Catalan
(`device_profiles.till.pass_actions` in `apps/dashboard/src/i18n/strings.ts` and its twins). The same
switch appears on a till profile's kitchen choice. Nothing else on the tab changes; Merged/Stacked and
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
4. **"One item at a time" stations** (`prep.bump_mode` "line") are not drawn. Proposal: each dish row
   gets its own 48 px step button at the row's end, and the card's big button moves the whole card. The
   lane draws it and shows the owner before building that part.

## 5. Pieces used

`wt-waitron-lockup`; the shared menu and segmented choices the till already uses for language and
theme; the prep-station colour tokens; `kitchen-allergy-block`; the notes speech-mark icon of the
approved notes frames; the shared button. The two hand-made cards (`pass-board.ts` `.ticket` and
`station-queue-styles.ts` `.ticket`) become one shared kitchen card piece used by both boards (F4), added
to the shared pieces list and design-system.md in the same PR.

## 6. Not decided

- Whether the expediter may fire a course the waiter holds (critique question 2): drawn as today, no.
- The exact Large and Extra large factors (3.10); the lane measures them at 1024 and 1512.
- Section 4.4's per-dish buttons on "One item at a time" stations.

## 7. For the builders

- DESIGN.md: the design-review lane adds this to "Current drawings" (Till) and removes the boards from
  "Screens with no approved drawing"; the building PRs write a `Design rule change:` line.
- Every screen PR shows the built board beside its frame, light and dark, at 1512, 1024 and 390, and
  passes the Impeccable finish reviewer against these frames before landing.
- The guides (English and Spanish) change where they describe tapping a card or a dish, the device
  buttons, Merged/Stacked and the Diet line.
- Suggested order: (1) the shared card with sizes, no Diet line, the header and ⋮ menu; (2) buttons and
  Undo; (3) merged chips and station tags, Overview defaults; (4) held-card allergies (box side); (5)
  profile-change strip and faster pickup; (6) text size; (7) the dashboard switch's words.
