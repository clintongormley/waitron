# Till redesign, order screen PR 9c: dragging new dishes between courses

**Cleared by the watcher 2026-11-30 20:08** (lane N questions.md, "9c: plan CLEARED"): build 9c-1a, then 9c-1b, then 9c-2, each its own PR; the six remaining defaults stand; tests within twice the code, each behaviour tested once at the code that owns it.

Plan read: receipts/till-order-9c/plan-read.md, folded in.
Watcher's six changes of 2026-11-30 19:44 applied.

Lane N, item TILL-REDESIGN-ORDER, PR 9c of the [split](docs/superpowers/plans/2026-11-26-till-handheld-redesign-pass-1.md)
(row "N · 9c, 9d Courses": "Drag unsent rows or portions between fire groups, keeping the dish's
printed course"). Design: §4 "(pass 2) Courses, dragging and selecting", §14.2 "Course heading",
§14.4 "Rows", "Dragging", "The bin while dragging", "Undo after removing"; §14.1 (`af` 2's foot is
`bi` 2's bin). Line numbers are main at `c7278f1120`. Since then main has gained A1685 (#4789), and
the screen is now 7,431 lines. **Three PRs**, each leaving main working: **9c-1a** headings, **9c-1b**
dragging by the grip, **9c-2** the bin and Undo.

## What staff can do when each lands

**9c-1a.** New dishes sit under headings named after their course: "Mains", or "Mains + Starters"
when a course holds dishes of other courses. Each heading has a pill saying what Send does:
**sends now** (teal) or **held · fire later** (grey). Move to… lists the same names. Its
**+ New course** puts the chosen dishes in a new course at the end. Moving or removing one dish of
an unfolded row keeps the others folded. Dragging works as today, by holding a row.
**9c-1b.** Every new row, and every single row of an unfolded dish, has a grip at its left edge.
Take a row by its grip and drop it anywhere on another course, on a held course already sent, or
on **+ New course** at the end. While you drag, the row lifts and follows your finger, a dashed slot
marks where it was, the course under it lights up, and the list scrolls near its edges. Sent dishes
have no grip.
**9c-2.** While a row is dragged, the foot gives way to a red **Remove** area. Dropping there
removes the dish at once, and a bar says "Croquettes removed" with **Undo** for 5 seconds.
Undo puts back the same dish with its options, note, allergy tick and place. The opened row's bin
at 1 and the draft bar's Remove get the same bar.

## The frames it builds to (`~/waitron-campaign-shared/mockups/2026-11-26-till-handheld-redesign/html/`)

- **Heading**, `af` 1 `.ch` (padding 12/16/6, 13 bold caps, muted) and `.ch .w` (13, weight 600,
  padding 3/10, fully rounded). `.w.now` is teal on `--wt-color-primary`; plain `.w` sits on
  `--wt-color-surface-sunken`. Nothing else is in the heading: no ⋮, no tick box, and no course
  sub-headings inside a group (none in `af` or `bi`).
- **Row**, `af` 1 `.r`: grid 36 grip / 28 quantity / name / price / 40 arrow, 52 tall. `.r .g` is
  the grip, muted, `column-grip` (§14). Unfolded rows are `.r.sub` (22 indent, page background).
- **Dragging**, `af` 2:
  - `.r.lift`: 2px teal outline, radius 8, rotated −1.5°, shadow, 10 in.
  - `.r.gap`: 52 tall, 2px dashed border colour, radius 8.
  - `.ch.drop`: light blue, 2px dashed teal outline at −4, radius 6.
  - `.newc`: 48 tall, margins 10/12, 2px dashed, radius 10, `plus` and words in
    `--wt-color-primary-text`, weight 600.
- **Bin**, `bi` 2 `.bindrop`: 72 tall, margins 10/12/22, radius 14, 2px dashed danger on
  `--wt-color-tab-danger-tint`, danger 16 bold. `.hot` is solid with an inset 2px. `.r.lift.over`
  has a red outline and opacity .92 (2026-12-01, watcher: fully opaque over the box, so the row beneath does not show through). Its icon is `menu-delete`, as the opened row's bin
  (`wt-stepper.ts:258`).
- **Undo bar**, `bi` 3 `.toast`: 12 in, 10 above the dock, 52 tall, radius 10, `--wt-color-text`
  fill, surface text 15, **Undo** 15 bold and 44 tall, `--wt-shadow-2`.
- Not built: `af` 3 and `bi` 1 (selecting, 9d). No frame §12 turned down is used.

## What exists today, and what the box does

- **Course and fire group are separate.** A line keeps `courseId`, which prints on the ticket, and
  `place`, its fire group: `fire`, a `new` slot, or `join` a held group (`state/draft-place.ts:5–8`).
  Release comes from the place only (`state/draft-layout.ts:150–175`; `api/kitchen-api.ts:31`).
  `setLinePlaces` changes only `place` (`state/working-order.ts:787–794`).
- **Dragging now** (A773-1, #1897):
  - A 500 ms hold on a row, its tick box or a new group's heading, then move (`Gestures`, screen
    `:1953–1966`; `#pressDraft`/`#dropDraft`, `:2105–2313`).
  - A row drags itself, or every ticked row if it is ticked (`:2126–2134`). A heading drags its whole
    group (`:2255–2268`).
  - A drop anywhere on a group's section joins it (`:2242–2244`, `:2304`). Gaps between groups make a
    new group (`:2269–2303`). A sent held group joins that (`:2307–2312`).
  - Nothing follows the finger (`widgets/draft-row.ts:263`).
- **The heading** has ⋮ Move earlier/later (`:4507–4558`) and is a whole-group tick box
  (`:4578–4612`). Mixed groups draw course sub-headings (`draft-layout.ts:108`, screen `:4621–4625`).
  Move to… → New group lands just after the dishes' own group (`:4999–5006`).
- **The fold breaks.** An unfolded row is a "split family" of lines of one. The family needs every
  member present and identical, place included (`working-order.ts:708–747`). The plan read ran two
  cases: moving one portion and removing one portion (`:874–887`). Both left the whole row unfolded,
  with no fold header.
- **No box change.** The place travels in the draft save (`state/draft-lines.ts:19–27`). The box
  checks and stores it (`apps/server/src/order-drafts.ts:1149–1174`, `:1060–1064`).
- **Removing re-runs first-order placement** (`working-order.ts:556–560`). Removing the starter moves
  the mains into sends now.
- **Why Undo keeps the old id.** The draft saves 400 ms after an edit (`draft-sync.ts:40`), and the
  box refuses an id no longer in the draft (`order-drafts.ts:380–385`). A copy under a new id would
  lose three things:
  - the allergy tick, which is keyed on the draft line (`party-allergy-dialog.ts:243–247`) and
    deleted with it (`packages/db/src/schema/venue-service/party-allergy.ts:53–56`);
  - a set-menu dish whose offer changed (`order-drafts.ts:390–399`, `:433`);
  - a dish on an archived course (`:1181–1207`).
- **Send asks about the allergy check again, but unticked.** The box marks every draft dish
  `offeredBefore: false` (`apps/server/src/party-allergy.ts:216`), and the till shows the check
  (`state/party-allergy-flow.ts:24–28`). I ran `prepareAllergySend` in a `mktemp -d` copy:
  - a draft dish under "allergies" opened the check once;
  - with every dish offered before, it opened zero times;
  - with the answer "none", it opened zero times.

  Nothing I read forces the dish to be ticked again.
- **Fiscal: nothing.** Only unsent draft lines are touched. No invoice, chain, record or filing.

## 9c-1a: headings (about 2.5 h)

1. **Course pills, shared (lane N, `packages/ui`).** `wt-course-heading` (137 lines) gains marks
   `now` and `held` beside `sent`. The pill's word goes into the heading's name, as `sent` does
   (`:98–104`). It also gains a reflected `dropping` (`.ch.drop`), used by 9c-1b. #4792 (lane F,
   open) draws "Held · fire later" as a local span with `table.group_held_later`. Whoever lands
   second moves it onto the `held` mark and one string.
2. **Names.** `state/fire-group-name.ts` (new) builds the name from a `LayoutGroup`:
   - the course with most dishes (`newOrderItems`; ties go to the earlier course), then the other
     courses by name in course order: "Mains + Starters" / «Principales + Entrantes»;
   - "No course" (`table.course_none`) where a dish has none;
   - **repeats:** when two of the bill's draft headings read the same, each gets its place in firing
     order ("Mains · 1", "Mains · 2");
   - **a join** keeps today's label after the course: "Mains · Joins Group 7 · Table 4"
     (`widgets/group-name.ts:8–12`);
   - the pill is `now` for `fire`, and `held` for `new` and `join`.
3. **Move to…** labels its choices with the name plus the pill word, so each choice is distinct.
   "New group" becomes **+ New course** and lands at the end, using today's end-gap placement
   (`:2269–2303`). This is the keyboard and screen-reader way to reorder: send courses to the end in
   turn.
4. **Removed:** the heading's ⋮ Move earlier/later (`:4507–4558`), the whole-group tick box
   (`:4578–4612`), and the course sub-headings (`:4621–4625`; `draft-layout.ts` keeps its sections,
   which still sort the rows). The strings `table.group_earlier` and `table.group_later` stay:
   `sent-orders.ts:731`, `:742` uses them.
5. **The fold rule**, in `working-order.ts` (1,093 of 1,250 lines), for both `setLinePlaces` and
   `removeLine`: lines that leave a family come out of it, and the rest stay a family while two or
   more remain.
6. **Stays:** today's hold-to-drag, gaps, heading drag (until 9c-1b), row tick boxes, and the draft
   bar's Move to…, Remove and Fire (until 9d).

## 9c-1b: dragging by the grip (about 3 h)

7. **`screens/draft-drag.ts` (new).** The drag code moves out of the screen (`:2074–2313`, about 240
   lines), together with its one set of checks that a drag is still current (`#draftPressCurrent`).
   - **Two ways in:** the grip, and today's hold on a row. The grip has `touch-action: none` and
     pointer capture on the screen host, which outlives the row turning into the slot. Dragging
     starts after 8 px, with no hold.
   - **On move:** it hit-tests (`pointerElementsAt`) and counts a drop anywhere on a group's section.
     It sets `dropping` on that group's heading, or, by attribute, on the sent panel's held heading
     (`sent-orders.ts` is at 1,000 lines).
   - **Lift and scroll:** it moves the lift and scrolls with `DragEdgeScroll`, which follows whichever
     ancestor scrolls. The mouse cursor uses `holdPageCursor`.
8. **`screens/draft-lift.ts` (new)** draws the lifted copy with `pointer-events: none`. The row left
   behind (`[data-draft-dragging]`) is drawn as `.r.gap`.
9. **The grip.** `draft-row.ts` gets a `grip-<n>` slot as a 36 px first column. The screen fills it
   (`data-draft-grip`, `aria-hidden`, not focusable) where it draws the tick box (`:4675–4689`), and
   not when the order is locked. The tick box stays after the grip until 9d, a listed difference.
   `column-grip` moves from `wt-data-table.ts:50` into `wt-icon.ts`'s shared set.
10. **Removed:** dragging a group by its heading, and the gaps between groups. **+ New course** (`.newc`)
    replaces the end gap. It is drawn at all times, as the frames do, and is a drop target only.

## 9c-2: the bin and Undo (about 3 h)

11. **Undo bar, shared.** `wt-toast` gains `variant="bar"`: no close button, the message as plain text
    rather than the button that closes the toast (`wt-toast.ts:144–150`), and the action slotted. Its
    owner opens it with `duration=0` and closes it. Lane F's "Table 6 moved · Undo" and 9d reuse it.
12. **The same dish comes back.**
    - `DraftStore.holdSaves()` holds the debounced save. `DraftSync.#scheduleSave`
      (`draft-sync.ts:894–901`) waits while the hold is on, then saves 400 ms after it ends.
    - `flush()` (`:612–622`) runs before Send, a bill switch or leaving (`till-app.ts:10462`,
      `:12272`, `:13409`, `:14386`). It ends the hold first and saves at once.
    - Undo puts back the same line objects through `WorkingOrderStore.restoreLines`: the old
      `draftLineId`, so the allergy tick, the set-menu facts and the course stay too. It also puts
      back the other lines' places and the fold. The tick-box selection is not restored.
13. **One clock, with a cap.** `screens/draft-undo.ts` (new) owns the only timer.
    - Undo lasts 5 s and pauses while focus is inside the bar, but **never runs past 30 s from the
      removal**, focus or not.
    - When it ends, the bar closes and the hold is released, so the removal saves.
    - Under a modal it keeps running.
    - Any other edit, a Send, a bill switch or a second removal ends it at once.

    **Limit:** a removed dish stays unsaved until 5 s after the last removal, or longer with focus
    on Undo, but never more than 30 s after the oldest removal not yet saved. If the till
    reloads in that time, the dish is still in the box's draft and shows again, unsent.
14. **What gets Undo.** `#removeDraftLines` (`:4938`) starts the clock, so the bin drop, the opened
    row's bin (`:4695`) and Remove (`:4932`) all get Undo. Wording: "Croquettes removed", "2 Bravas
    removed", "3 dishes removed".
15. **The bin.** While a row is dragged, `<till-drag-bin>` (`widgets/drag-bin.ts`, new) replaces the
    draft bar and foot in `#orderDock` (`:3227`). The Undo bar sits above the whole dock. The dock's
    reported height includes it (`:2725–2745`), so the Served message rises above it (A1211). There
    is no `till-app.ts` change.
16. **Left without Undo:**
    - the last-added strip's − at 1 (`widgets/last-added.ts:166–170`): it shows on the Menu view,
      where a phone hides the dock (`:3237–3238`), and Counter shares it;
    - the basket's ×: it is not drawn on the table's new rows (`basket.ts:592–593`, screen `:4636`);
    - removals that answer a refusal (`:4750`, `:4799`);
    - a removal while a save that Send, Pay, a bill switch, leaving, Cancel or a place correction
      asked for is waiting or out (`DraftSync.holdSaves` grants no hold), or after the 30 s of an
      earlier removal still unsaved have run out; the removal saves as any edit does.

**Strings (EN / ES):**

| Key | English | Spanish |
|---|---|---|
| `table.group_sends_now` | "sends now" | «sale ya» |
| `table.group_held_later` (#4792's) | "held · fire later" | «en espera · marchar después» |
| `table.new_course` | "New course" | «Nuevo orden del plato» |
| `table.dish_removed` | "{dish} removed" | «Quitado: {dish}» |
| `table.dishes_removed` | "{n} dishes removed" | «{n} platos quitados» |

The " + " join between course names needs no string. `action.remove` and `expo.undo` are reused.

## Size (estimates, lines added / removed)

| PR | Production code | Tests |
|---|---|---|
| 9c-1a | about +190 / −130: `wt-course-heading` +40, `fire-group-name.ts` +70, `working-order.ts` +25, screen +45 / −130 (⋮, tick box, sub-headings, Move to… new), strings +10 | about +430 / −190: ui pill tests +90, `fire-group-name.test.ts` +100, `working-order.test.ts` +60, screen tests +180 new, changed checks about +100 / −190 |
| 9c-1b | about +430 / −300, of which about 240 lines are moved: `draft-drag.ts` +300, `draft-lift.ts` +70, `draft-row.ts` +25, `wt-icon` +3 / −1, screen +30 / −300 | about +350 / −150: `grip-drag.test.ts` +300 new, a11y +40, changed checks about +10 / −150 |
| 9c-2 | about +330 / −10: `wt-toast` +40, `draft-sync.ts` +30, `restoreLines` +40, `draft-undo.ts` +110, `drag-bin.ts` +70, screen +40 / −10 | about +600: `wt-toast` bar +90, `draft-sync.test.ts` +70, `working-order.test.ts` +70, screen +300, A1211 +70 |

Each PR also changes the guides by about ±30. The screen goes from about 7,431 to 7,346, then 7,076,
then 7,106, all under its 7,500 cap.

## Tests, failing first (till and ui browser suites, real pointer events)

**9c-1a**
- **Pills:** a token test (the pill fills follow their tokens; the `dropping` outline) and an a11y
  test in both themes, with the pill's word in the heading's name.
- **`fire-group-name.test.ts`:** one course; a mixed course reading "Mains + Starters" (EN) and
  «Principales + Entrantes» (ES); majority and tie; no course; repeated names numbered; a join
  keeping "Table 4".
- **`working-order.test.ts`:** moving or removing one portion of three keeps the other two folded;
  two of three dissolves the fold.
- **Screen:** a mixed course has one heading and no sub-headings. Two "Mains" courses give two
  different Move to… choices. Move to… → **+ New course** places the dishes after every other course,
  held, and the next `submit-draft` carries their old `courseId`. Send's releases match the pills.

**9c-1b**
- **Grip drop:** onto another course, it changes only that line's `place`. Over a course's rows, it
  lights the heading and joins that course. A portion drop moves one dish and the fold reads ×2.
- **+ New course** makes a held course at the end. A drop on a sent held heading joins it without
  sending.
- **Mid-drag:** the old row is the slot, and the lift's centre is at the finger.
- **No change:** a grip tap, and a grip swipe that ends on its own course. A 390×844 drag near the
  foot scrolls.
- **One stale-drag case:** the existing "cannot apply after … changes" matrix (`drag.test.ts:460`)
  stays as the one test of the shared check, now in `draft-drag.ts`. The grip gets one case: a grip
  drag where `busy` turns on before the drop moves nothing, which shows it goes through that check.

**9c-2**
- **Bin:** dragging shows the bin and no Send. Over it, the bin is solid. A drop removes the dish
  with no dialog and shows the bar (EN, ES).
- **Undo:** returns the same `draftLineId`, options, note and course. An allergy-ticked dish keeps
  its mark after Undo (this fails with a copy). In the first-order case, the mains move back to held.
- **Clock and hold:**
  - the bar ends at 5 s, and no draft save goes out before then;
  - with focus on Undo it still works at 7 s, and at 30 s it ends and the save goes out (the cap);
  - another edit ends it;
  - the opened row's bin and Remove offer it.
- **`draft-sync.test.ts`:** no save while held; one save 400 ms after release; `flush()` saves at
  once and ends the hold.
- **A1211** (`till-app-order-dock-messages.test.ts`): at 390×844, with the draft bar, the Undo bar
  and the Served message all up, `elementFromPoint` at Undo is Undo, and the message sits above the
  bar.

**Changed test checks** (owner's 2026-10-05 rule; each PR lists before and after):
- **9c-1a, ⋮ removed:**
  - `drag.test.ts:135`, `:155` (the stale-menu matrix) and `:179`;
  - `arrangement-authority.test.ts:79` and `:135` (the "heading" kind leaves the loop);
  - `drag.a11y.test.ts:57`: the keyboard alternative becomes Move to… → + New course.
- **9c-1a, sub-headings removed:**
  - `new-order.test.ts:117`, `:127–141` (now one heading, "Mains + Desserts");
  - `new-order.a11y.test.ts:78`;
  - `till-table-order-screen.test.ts:1243–1298` (`sectionNames`).
- **9c-1a, heading tick box removed:** the tests move onto row tick boxes:
  - `new-order.test.ts:48` (the helper, used at `:69–82`, `:159–174`, `:296`) and `:194`;
  - `new-order.a11y.test.ts:82–85`, `:94`;
  - `direct-send.test.ts:132`, `:223`;
  - `split-units.test.ts:266` (tick each unit; same assertion).
- **9c-1a, heading words:**
  - `new-order.test.ts:103–111`, `:308–318` (join label kept), `:225` ("New group");
  - `till-table-order-screen.test.ts:874`, `:1540`, `:1557`.
- **9c-1a, Move to… → New now lands at the end.** Re-run these, and list any whose place moves:
  `drag.test.ts:89`; `till-table-order-screen.test.ts:2035`, `:2210`; `new-order.test.ts:299`,
  `:385`; `till-app-drafts.test.ts:9060`.
- **9c-1b:**
  - `drag.test.ts:113` (heading as hold target);
  - `:121–133` and `arrangement-authority.test.ts:244` (`data-draft-dragging` becomes the slot);
  - `:286` and `:351` (gaps);
  - `:310` and `:326` (heading drag);
  - `:299` is kept, as the "+ New course after a join" case.

## Docs, pictures, review

- **Guides** (`apps/server/src/guide/{en,es}/table-service.md`): in 9c-1a, rewrite `:631` ("Move
  Mains into **Fire now**") for the pills and **+ New course**, with `en/products.md:172` and `:181`
  and their twins. 9c-1b rewrites `:636–637` and ES `:672` for the grip. 9c-2 adds Remove and Undo.
- **`design-system.md`:** each PR adds its pieces.
- **Pictures, per state:** at rest beside `af` 1, mid-drag beside `af` 2, over the bin beside `bi` 2,
  and Undo beside `bi` 3.
  - Phone 390×844 upright, light and dark, EN and ES.
  - Light EN only at 1280×800 (till) and 844×390 (sideways phone).
- **Known differences, listed with the pictures:** the tick box after the grip until 9d; radius 10 and
  14 drawn with the nearest token; the lift's shadow is `--wt-shadow-2`; the Undo colour.
- **The owner's picture note says, in one line:** "A mixed course reads 'Mains + Starters', not
  'Mains + 1 starter': a course has one name and no singular form."
- **Review:** implementer subagents, task by task; finish-branch's wave; lane P's read; then the
  owner's OK.

## Keyboard and screen readers

Drag is never the only way:
- **Move to…** (9d's Move) moves ticked rows to any course, with distinct choices. Its **+ New
  course** puts them at the end, which is how to reorder courses without dragging.
- **Remove** and the opened row's bin remove.
- **The grip and + New course** are hidden from screen readers, as today's gaps are.
- **The Undo bar:** its message is a live status and Undo is a real button. Its clock pauses on
  focus, up to the 30 s cap.

## What 9c leaves to 9d

- Holding a row to select, and the selecting header.
- `af` 3's tick boxes in the grips' place.
- Drawing the grip again under 315 px (`draft-row.ts`'s `@container (width < 315px)`, added by 9c-1b)
  once the tick box leaves the row.
- `bi` 1's foot: the bin, **Move** and its "Move to" sheet, **Send these N now**, Comp, Void, Move to
  station.
- Retiring the draft bar. 9d's bin calls 9c-2's removal, hold and bar.

## Collisions (whoever lands second rebases)

- **Lane H, A1707:** screen hunks at imports, `:825`, `:3111–3166` and `:4326–4345`. None is in the
  drag, sections or dock code. It shares `till-app-order-dock-messages.test.ts`, `strings.ts` and the
  guide.
- **#4792 (lane F):** the held pill above, `sent-orders.ts`, and the screen.
- **#4790 (lane C, 12a):** the screen, `basket.ts`, `order-foot.ts`, the dock's size, `drag.test.ts`
  (`shortOrderScroller`), and the scrolling pane.

## Open points for the watcher

1. **The grip starts at 8 px, with no hold.** A thumb scrolling near the left edge may start a drag,
   which drops back harmlessly. Recommend yes.
2. **+ New course at rest** is a drop target only, as `af` 1 and `bi` 3 draw it. Recommend as drawn.
3. **A moved portion** keeps its `noMerge` and stays its own row. An unfolded dish's header has no
   grip: fold it to drag all of them. Recommend yes.
   The owner's 1 December regrouping decision supersedes the display rule. See
   [PR 7b](2026-12-06-e-till-order-7b-unfold-portions.md).
4. **Undo's colour.** `bi` 3 uses the other theme's teal, which has no token. Recommend bold surface
   colour.
5. **The bin icon** is `menu-delete`, as the opened row's bin, against §14's `delete`. Recommend
   `menu-delete`, so there is one bin.
6. **Pill case.** §14.2 and `af` 1 write "held · fire later"; #4792 writes "Held · fire later".
   Recommend the frame's lowercase for both.

## Plan read

- **Folded in:** all Important findings (I1–I5) and the Minors M1–M10.
- **M7:** the sent-row grip test is dropped. `till-sent-orders` has no grip code for it to catch.
- **One fact differs:** M6 says #4792's string is lowercase, but `gh pr diff 4792` shows
  `"table.group_held_later": "Held · fire later"`. Hence open point 6.
- **Watcher's 19:44 changes:**
  - ⋮ and the sub-headings dropped;
  - the "Mains + Starters" wording, with its picture-note line;
  - the 1a / 1b / 2 split;
  - sizes per PR;
  - one stale-drag matrix;
  - the 30 s Undo cap.
