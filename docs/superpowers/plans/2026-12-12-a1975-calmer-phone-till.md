# A1975 · Calmer phone till: build plan

**What staff get** ([backlog A1975](../../backlog/till.md#a1975-calmer-phone-till-screens); owner, 9 Dec:
"too much text, too many things going on", "more whitespace would make it feel calmer"): less text, smaller
type and more space on the phone till. Menus and sheets are solid white over a frosted screen and slide in
and out. The ☰ menu's rows say what they hold. The band of table shortcuts goes, and a table with an order
not sent carries a pencil on its corner instead, except while somebody is taking that order. Choosing a name,
typing a PIN, choosing a device and the greeting lose everything that does not need to be there. Pay, Cash
and Paid keep their approved layout.

Drawings: `~/waitron-campaign-shared/mockups/2026-12-09-calmer-phone-till/` (frames `m1a`–`m3f`, `f1`–`f5`,
`p0`–`p3`, `t1`; `NOTES.md` and one NOTES file per group). Mock-ups are never committed. The owner approved
them on 10 Dec 15:59: "Build it as drawn (Recommended)".

Code read on `origin/main` at 90b5ca46d6 and on the open PRs' branches on 12 Dec; read, not run, except where a
command or a probe is named.

## Later answers that win

| Earlier | Later, and what this plan builds |
| --- | --- |
| Backlog: menus are see-through frosted glass | Owner, 9 Dec 21:50, "White over frosted (Recommended)": a solid white sheet, the screen behind it frosted |
| Backlog: show an age over an hour as "since yesterday 17:16" | Owner, 9 Dec 21:50, "No, keep how long ago": nothing changes |
| Backlog: the pencil marks a table "where you have unsent dishes" | Owner, 9 Dec 21:50: "any unsent order, but not while somebody has that order open" |
| Frames f1, f1b, f3 and m3d: zone arrows at the map's sides | Owner, 10 Dec 13:49: beside the dots on every phone floor view. Already built (#5682) |
| A1984 `b2`: the bill's ⋮ rows at 16 px | Owner, 9 Dec 22:00, "B: money kept (Recommended)": every till menu row at 14 px |

## Who builds which part of the drawings

| Part of the drawings | Drawn today by | Where it stands | Left for A1975 |
| --- | --- | --- | --- |
| White sheet over a frosted screen, sliding in and out (m2b, m2e, m3a–m3f) | `packages/ui/src/components/menu-sheet-styles.ts`, read by `wt-step-sheet`, `wt-row-actions` and `wt-full-screen-panel` | Not built | PR 1 |
| ☰ on the floor (m1a–m1h) | `apps/till/src/widgets/till-shell-menus.ts`, `floor-menu-layers.ts`, `floor-clock-controls.ts`, `floor-bar.ts` | Not built | PR 2 |
| The "1" on Your time (m1c) | the same files | A1979, lane O | Nothing |
| Every other till ☰ from one builder (DESIGN.md "The till's ☰ menu") | `till-shell-menus.ts` | A1913, lane E | PR 5 uses the same This device rows; lane E's builder takes PR 2's order |
| No Demo, Preparation or Live strip | `apps/till/src/till-app.ts:13119-13125`, `till-app-styles.ts` | Not built | PR 2 |
| No shortcut band, corner pencil, the way back (f1, f3), Find a bill's bar with only ☰ and its title (f2) | `till-shell.ts` `#tableShortcuts`, `floor-bar.ts` `floorBarTable` and `drillControls`, `state/bar-tables.ts`, `packages/ui/src/components/wt-floor-map.ts` | Not built. Find a bill's red "Refund" and grey "Full invoice" badges already are (`apps/till/src/screens/find-bill-row.ts:107`) | PR 3 |
| No pencil, blue or Not sent row while somebody has the order open (f1b) | nothing: no signal exists | Not built | PR 4 |
| One row per table, its grey pencil, short lines, 14 and 16 px (f4, f5) | `apps/till/src/screens/floor-job-list.ts` | A1974 PR 2 and PR 3 ([plan](2026-12-11-a1974-one-alert-per-table.md)) | Only "Other jobs" with nothing above it: PR 3 |
| Zone arrows beside the dots on every phone view, zone lists and All zones included (f5) | `apps/till/src/screens/floor-zone-paging.ts:211`, grey at `packages/ui/src/components/floor-map-paging.ts:100` | Built: #5664 and #5682 | Nothing |
| The map's Key (f1) | `apps/till/src/widgets/floor-key.ts` | Built: #5688 | Keep its button clear of the new pencil: PR 3 |
| Order screen: the empty-basket line, footer, title, no bill box, ⋮, course words, "sends now", "+ No course", "€14.30", alerts, allergy answers | `till-table-order-screen.ts` and around it | A1984, lane K ([plan](2026-12-11-k-a1984-quieter-order.md)): #5766 landed, #5794 open, PRs 3 to 7 to come | Sizes left over only: PR 6 |
| Split (the critique's points) | `bill-pay-dialog.ts` | A1997, #5767 landed | Nothing |
| The red refusal box; windows' refusals | `apps/till/src/widgets/refusal-box.ts` on #5709 | A1976: #5709 with the owner; PR 2a ready on `feat/b-a1976-window-refusals` | Nothing. A refusal inside a sheet sits on the white sheet, so PR 1 does not touch it |
| Names, PIN, device chooser, greeting (p0–p3) | `till-lock-screen.ts`, `till-device-chooser.ts`, `till-clock-in-screen.ts` | Not built | PR 5 |
| One scale of text sizes (t1) | many files, listed under PR 6 | Not built | PR 2 for menu rows; PR 5 for its screens; PR 6 for the rest |

## Where the shared sheet lives, and who uses it

The look is one file, `packages/ui/src/components/menu-sheet-styles.ts`. Three pieces draw it:

- **`wt-row-actions bottom-sheet`**, a ⋮ or ☰ button and its menu. Used by the floor's ☰ and its zone menu
  (`widgets/floor-bar.ts`), the table's and bill's ⋮ (`screens/table-party-menu.ts`,
  `screens/table-bill-controls.ts`), an unsent dish's ⋮ (`widgets/unsent-row-more.ts`), a sent dish's sheet
  (`widgets/sent-row-open.ts`), Table details (`widgets/table-details-sheet.ts`), the bill note
  (`widgets/bill-note-menu.ts`), the device sheet (`widgets/device-sheet.ts`), Find a bill's filters and bill
  sheets (`screens/find-bill-sheets.ts`, `screens/till-find-bill-screen.ts`, and the date filter through
  `packages/ui/src/components/choice-chip.ts`) and Print again (`screens/print-again-sheet.ts`).
- **`wt-step-sheet`**, a sheet opened by the page. Kept in the page while closed: the Key, moving a new dish
  (`screens/draft-move.ts`), Seated today, Split joined tables, Refund a bill, the discounts check. Taken out
  of the page as it closes: Cancel, Discount, Cancel an extra, Move to another station, Finish an overpaid
  bill, Move a booking, Move a delivery, the copied-bill question.
- **`wt-full-screen-panel rising`**: the phone's Menu (`screens/table-menu-sheet.ts`, which has its own dark
  layer at lines 57–60), a manager's PIN, clocking out, a dish's options.

`wt-dialog` is a fourth place: a `wt-step-sheet modal` sits in one, and its dark layer is the dialog's
`::backdrop` (`packages/ui/src/components/wt-dialog.ts:114`).

## Room in each file touched

Product files hold 1,000 lines unless `scripts/product-file-size-limits.json` names a cap. Guides and
translation files are not counted. `wc -l` at 90b5ca46d6.

| File | Lines / cap | PR | Note |
| --- | --- | --- | --- |
| `packages/ui/src/components/wt-step-sheet.ts` | 990 / 1000 | 1 | **10 lines.** New rules go in `menu-sheet-styles.ts`. Open #5773 moves about 40 lines out to `step-sheet-measure.ts` |
| `packages/ui/src/components/menu-sheet-styles.ts` | 153 / 1000 | 1 | |
| `packages/ui/src/components/wt-row-actions.ts` | 767 / 1000 | 1 | #5794 also changes it |
| `packages/ui/src/components/wt-dialog.ts` | 846 / 1000 | 1 | |
| `apps/till/src/till-app.ts` | 13489 / 13493 | 2–5 | **4 lines**, and nine open PRs change it. PR 2 removes the strip (about 7 lines); PR 3 removes most of the band's code (7470–7590) |
| `apps/till/src/screens/till-floor-screen.ts` | 1359 / 1364 | 3, 4 | **5 lines.** #5794, #5793 and #5792 change it too. Change in place or move code out |
| `packages/ui/src/components/wt-floor-map.ts` | 1228 / 1250 | 3 | 22 lines; the badge's style goes in `floor-map-styles.ts` (226) |
| `apps/server/src/order-drafts.ts` | 1746 / 1750 | 4 | **4 lines.** The new memory goes in its own file |
| `apps/till/src/widgets/bill-pay-dialog.ts` | 2499 / 2500 | – | Not touched |
| `apps/till/src/screens/till-lock-screen.ts` | 877 / 1000 | 2, 5 | Shrinks in PR 5 |
| `apps/till/src/widgets/draft-row.ts` | 949 / 1000 | 6 | Sizes change in place |
| `till-shell.ts` 526, `till-shell-menus.ts` 236, `floor-bar.ts` 680, `floor-bar-styles.ts` 407, `floor-menu-layers.ts` 298, `floor-clock-controls.ts` 190, `bar-tables.ts` 197, `floor-job-list.ts` 711, `till-find-bill-screen.ts` 750, `till-device-chooser.ts` 222, `till-clock-in-screen.ts` 265, `floor-look.ts` 547, `floor-map-corner.ts` 117, `working-order-table-state.ts` 525 | / 1000 | 2–6 | Room enough |

## The cut

1. **PR 1 · Sheets: white over a frosted screen, sliding in and out** (~150 product lines). Detailed below.
2. **PR 2 · ☰ says what it holds, and no mode strip** (~150).
3. **PR 3 · No shortcut band; a pencil on the table** (~90 added, ~200 removed).
4. **PR 4 · An order somebody has open is not "not sent"** (~130). Full review.
5. **PR 5 · Your name, your PIN, the device and the greeting** (~170).
6. **PR 6 · The rest of the text sizes** (~70).

PR 1 goes first: PR 2's ☰ and PR 5's new ☰ are drawn on its look. PR 3 goes before PR 4, which hides what
PR 3 draws, and frees the lines PR 4 needs in `till-app.ts`. PR 5 follows PR 2 (it reuses the This device
rows). PR 6 is last so it changes only what A1984 and A1974 have not already redrawn. None waits for an open
PR: where one in the tables above is open, whichever lands second rebases. Each leaves main working.

---

## PR 1 · Sheets: white over a frosted screen, sliding in and out

Every till menu and sheet is solid white with a grey line over its top and down its sides. The screen behind
is blurred and veiled in the page's own colour in place of the dark layer. The sheet slides up from the
bottom edge, or from behind the bottom bar, and back down when it closes; the frost fades with it. With
reduced motion both appear and go at once. With reduced transparency there is no blur and a denser veil. In
the order column on a tablet or till, only that column is frosted; the menu beside it stays clear.

**Current design**

- `m2b` (☰ over the floor) and `m2e` (the bill's ⋮), NOTES-menus "The frames": chosen by the owner, 9 Dec
  21:50, "White over frosted (Recommended)". `m3a`–`m3f` (closed, halfway, open), approved 10 Dec 15:59,
  "Build it as drawn (Recommended)". The owner's words on motion: backlog A1975, "Every pop-up menu slides in
  from where it comes from and back out when closed".
- The sheet's own shape (rows edge to edge, grab bar, joined to the bar) stays as DESIGN.md "Pop-ups, sheets
  and dialogs" has it: owner, 2 Dec, one-of-each Round 1.
- Set aside: the dark layer behind till sheets (DESIGN.md:330 and :796); `m2a`, `m2c`, `m2d`, `m2f`.

**Pieces used**

| Thing on screen | Piece that draws it |
| --- | --- |
| The sheet, its line, shadow, grab bar and rows | `menu-sheet-styles.ts`, in `wt-step-sheet`, `wt-row-actions` and `wt-full-screen-panel` |
| The frost | the till's menu box veil: `--wt-color-veil`, `--wt-blur-veil`, `--wt-color-veil-solid` (`packages/ui-core/src/tokens/structure.css:177-181`), as `apps/till/src/widgets/menu-cover.ts` uses them |
| The frost behind a sheet that is a dialog | `wt-dialog`'s `::backdrop`, given a blur and side insets by the sheet |
| The slide | `--wt-duration-move` (150 ms), already the sheet's duration |
| Keeping a sheet in the page until it has slid away | **New**, a small Lit directive, `leavingSheet`. Search: `rg -n "extends AsyncDirective" apps packages` and `rg -n "getAnimations\(" apps packages --glob '!*.test.ts'`; `track-dialog.ts` records open dialogs and keeps nothing in the page |

**How it is built**, from a probe in Playwright's Chromium 159 and WebKit 27.2 (12 Dec; a test page, not the
till):

- The veil is a `::before` of the sheet's full-window layer, placed inside
  `--wt-row-actions-sheet-inline-inset`. That is what frosts the order column alone. The layer itself has no
  background.
- The sheet moves by its own full height (`translate: 0 100%`); the layer already clips at the bar's top
  edge, so ☰ comes out from behind the bar.
- Closing is CSS only: the layer keeps its `display` and its place above the page until the slide ends
  (`transition-behavior: allow-discrete` on `display` and `overlay`, each in its own declaration). Being
  closed stays immediate: `open`, the events, focus and the toggles change at once, as today. The leaving
  layer has `pointer-events: none`, so the next tap reaches the page.
- **In Chromium the sheet slides out. In WebKit (every iPhone and iPad browser) it slides in but goes at once
  on closing**, as today: WebKit has no `overlay`, and a closed popover's `display` was `none` 30 ms later
  with or without it. Holding it open by script did slide, but the page's later content was then drawn over
  it. See open question 1. The phone's Menu is not a popover and slides out in both.
- Playwright's WebKit draws no backdrop blur at all, even for a plain box, so it says nothing about the frost
  on an iPhone or iPad: look at a real one before landing.

### Task 1 · The white sheet and the frost

Failing tests first (`pnpm --filter @waitron/ui exec vitest run <files>`; read the `Tests` count).
`packages/ui/src/components/wt-step-sheet.test.ts` and `wt-row-actions.test.ts`:

1. An open sheet at 390: the layer's background is transparent; its `::before` is `--wt-color-veil` blurred
   by `--wt-blur-veil`; the sheet has a `--wt-color-border` line on its top and both sides, none at its foot.
   (Each with the token overridden, as the tests beside it do.)
2. With `--wt-row-actions-sheet-inline-inset: 100px 50px` the veil starts 100 px in and ends 50 px in.
3. Under reduced transparency: `--wt-color-veil-solid`, no blur. The till's vitest config has
   `emulateReducedTransparency` (`apps/till/vitest.config.ts:38`); give `packages/ui/vitest.config.ts` the
   same command.
4. An ordinary pop-up (no `bottom-sheet`) has no veil.
5. A step opened over its menu shows one veil, not two (`data-over-menu`).
6. The forced-colours line stays (`wt-step-sheet.forced-colors.test.ts` and its neighbour keep passing).

Then change `sheetLayerStyles` and `sheetSurfaceStyles`, the `data-over-menu` rule and the comment at
`structure.css:177` (it says sheets keep the dark layer). If #5794 has landed, its rules that hide the outer
menu's background while the table's menu is open over it (`background-color: transparent`,
`background-clip: content-box`) must act on the veil instead; its tests say whether they do.

### Task 2 · The slide, in and out

Failing tests first, same files, with `commands.emulateReducedMotion("no-preference")`:

1. Opening runs one `translate` from the sheet's full height to 0, `ease-out`, over `--wt-duration-move`;
   the veil's opacity runs 0 to 1 over the same time.
2. Closing: straight after `hide()`, `open` is false, the toggle event has fired and focus is back on the
   trigger, while the sheet is still drawn and moving (`ease-in`); a point under it answers
   `elementFromPoint` with the page, not the sheet; once the animations finish, the layer is not displayed.
3. Opened again halfway through closing, it ends fully open.
4. Reduced motion: no animation either way, and the layer is not displayed straight after `hide()`.
5. A step that takes over from an open menu (`#takeOver`) appears in place: no slide on the step, no slide
   on the menu it replaces, and the veil never drops.
6. A wide panel joined to the bar slides its full height; a wide panel beside its button (the Key, Table
   details) moves `--wt-space-4` from its button's side and fades (open question 2).
7. ☰'s layer ends at the bar's top edge while the sheet is halfway.

Pitfalls: anything that places the sheet (the grid, its alignment, the dialog's `flex-direction`,
`data-centered`, which `#hide()` drops at once) must also hold while it is leaving, or the sheet jumps;
`pointer-events` must not be animated; keep the `:is(:popover-open, .\:popover-open)` selector for the
fallback, whose suite is `packages/ui/src/popover-fallback.test.ts`. A menu that resets itself on close
(`till-floor-menu-layers` goes back to its first page, `floor-menu-layers.ts` `#onToggle`) must not change
height while sliding away: reset it when it next opens.

### Task 3 · Sheets that are dialogs, rising panels and the phone's Menu

Failing tests first:

1. `wt-dialog.test.ts`: an ordinary dialog's backdrop is still the dark layer, unblurred. `wt-step-sheet.test.ts`:
   a `modal` sheet's backdrop is the veil with the blur, inside the inline inset, and its sheet slides in and
   out; a centred one and a form at a wide width fade and do not slide.
2. `wt-full-screen-panel.test.ts`: the two cases that pin a rise from 23 px now pin the panel's full height.
3. `apps/till/src/screens/till-table-order-screen.menu-sheet.test.ts`: the phone's Menu layer is the veil;
   closing it slides it down and then hides it.

Then: two variables on `wt-dialog`'s `::backdrop` (blur, default none; inline inset, default 0) set by
`wt-step-sheet`; `sheetEnterStyles` and the new leaving rules in `wt-full-screen-panel`; and
`.menu-sheet-scrim` in `table-menu-sheet.ts`. Look at the phone's Menu with the filter box open inside it:
`menu-cover.ts` draws its own veil there, and it must still read as one.

### Task 4 · Sheets that leave the page as they close

`leavingSheet(template)` in `apps/till/src/widgets/leaving-sheet.ts` (~35 lines): when the view it wraps
draws nothing any more, it sets the sheet's `open` to false, keeps it, inert, until its animations have
finished, then removes it. With none running (reduced motion, WebKit) it goes at once. Shown again before
that, it is drawn fresh, not from the old element.

Failing tests first, `apps/till/src/widgets/leaving-sheet.test.ts`: kept while moving, inert, then gone; gone
at once with reduced motion; shown again mid-way ends open and answers its own events; the page disconnected
mid-way leaves nothing behind.

Then wrap the eight views: `cancel-sheet-view.ts`, `discount-sheet-view.ts` (Discount and Cancel an extra),
`move-station-sheet.ts`, `finish-overpaid-sheet.ts`, `floor-move-booking.ts`, `floor-move-delivery.ts`,
`copied-bill-dialog.ts`. #5773 also changes the first three. Where a till file has no room, the wrap goes in
the view, not its caller.

### Task 5 · The till's own suites, pictures and docs

1. Run every till test file that opens a sheet (`rg -l "wt-step-sheet|bottom-sheet|wt-row-actions" apps/till/src
   -g '*.test.ts'`), then the dashboard's, `packages/workforce`'s and `packages/venue-service`'s focused
   files for `wt-dialog` and `wt-row-actions`. A test that measures a sheet's position now measures it while
   moving: wait for its animations, never turn motion off for the whole suite.
2. `pnpm --filter @waitron/ui mutation` (floor 90).
3. `docs/developers/design-system.md:200-206` (the two overlays) and `docs/developers/shared-pieces.md:84-91`.
   Backlog A1975: record the later answers in the table above and drop the points built or superseded.
4. Pictures, below.

**Test checks known to change, and why**

- `wt-step-sheet.test.ts:2327` and `wt-row-actions.test.ts:411` and its long-menu case (~1791): the layer's
  colour is the dark layer; it becomes the veil on `::before`.
- `wt-full-screen-panel.test.ts`, "rises from below on first draw" and "rises again each time": 23 px becomes
  the panel's height.
- `till-table-order-screen.menu-sheet.test.ts:187`: the Menu's layer colour.
- Till tests that expect one of the eight sheets to be gone in the same update: the sheet is closed at once
  but removed after its slide.

**Pictures.** At 390: ☰ closed, halfway, open (m3d–m3f); the bill's ⋮ closed, halfway, open (m3a–m3c); a step
opened from ⋮; Cancel; the phone's Menu. At 1024: ☰, the bill's ⋮ with only its column frosted, the Key,
Seated today. Both languages and both themes. ☰ and ⋮ with reduced motion, 30 ms after opening and after
closing. One ⋮ with reduced transparency. A real iPhone or iPad: ☰ open, in light and dark. Halfway stills by
pausing the sheet's animations at 75 ms.

**Design rule change:** lines (full words in NOTES-menus.md, "Design rule changes")

- `Design rule change: Pop-ups, sheets and dialogs — a till sheet is white with its top shadow and a grey
  border down its sides and over its top; the screen behind it is frosted, or under reduced transparency the
  denser veil with no blur. Replaces "scrim".`
- `Design rule change: Shadow Vocabulary, Scrim — dims the page behind a modal only; behind a till sheet the
  page is frosted.`
- `Design rule change: Motion — a sheet slides in from the bottom edge, or ☰'s out of the bar, over
  --wt-duration-move with ease-out, and back with ease-in; the frost fades with it; with reduced motion both
  appear and go at once.` Plus what open questions 1 and 2 settle.

**Review weight.** No risk trigger: light path. It changes a piece every till screen uses, so the run-it seat
gets the list of sheets above and tries opening, closing, reopening mid-slide and tapping through.

---

## PR 2 · ☰ says what it holds, and no mode strip (~150 product lines)

**Scope.** The floor's ☰ on a phone and a till:

- Your name at 16 px with no line under it in any state, then the clock buttons: Start break and Clock out, End
  break (teal), or one full-width Clock in.
- Waiting for you (Hours to approve, Department transfers with its amber count) only while something waits,
  then a 12 px gap with no line.
- Find a bill or receipt; **Cash ›** (Cash in or out, Close the drawer, Take a float); Department transfers,
  only when there is something to act on and it is not already under Waiting for you; My hours, or **Your time
  ›** where the schedule shows too; This device ›; Help (a till has it in the bar); Log out.
- Rows 14 px, 48 px tall, no second lines. A group with one row shows that row.

The mode strip goes from every till screen. A demo venue shows a grey "Demo" badge, a venue in preparation
"Preparation", beside the name in ☰ and on the PIN screen; a live venue shows nothing. Find a bill's title
follows its row's name.

**Order of work.** Tests first in `apps/till/src/widgets/till-shell.test.ts` (the
☰'s steps have no test file of their own): one per right (waiter, cashier, manager, neither cash nor clock), clocked out, on a break, transfers waiting,
none, and to act on with none waiting (`floorTransferActionable`). Then `floorMoreLayers`, `floorTransferRow`
(which today draws a greyed "None"), `floorOperatorLine`, the badge through `till-shell`, the strip, words,
guides. Set `--wt-menu-row-label-size` and the 48 px row for the till only, at the till app's root: the
dashboard's account menu and hours screens read the same token
(`rg -n "menu-row-label-size" packages/workforce packages/ui/src`), and the type scale is the till's. Hold the
floor list's table names at 16 (`floor-job-list.ts:583-588`) unless A1974 PR 3 already has.

**Words.** "Find a bill or receipt" / "Buscar cuenta o ticket"; "Cash" / "Efectivo"; "Department transfers" /
"Traspasos entre departamentos"; "Your time" / "Tu jornada". Catalan, Valencian and Galician for lane H
(#5799 is open on the Find a bill words). Remove the keys left unused (the `floor.*_subtitle` group,
`floor.menu_bills_cash`, `floor.menu_device_subtitle`, `floor.incoming_transfers`, `floor.no_transfers`,
`mode.live`). Guides: "Bills and cash" at `apps/server/src/guide/en/table-service.md:307` and `:1367`, and
their Spanish pair.

**Current design.** `m1a`–`m1h`, `p1b`, `p1c`; NOTES-menus "The ☰ menu: what decides each row". Owner, 9 Dec
21:50, Department transfers with nothing waiting: "Leave it off (Recommended)"; 10 Dec 15:59, "Build it as
drawn". Sets aside the second lines and "Bills and cash" of the 1 Dec two-layer menu, whose two layers stay.

**Pieces used.** `wt-menu-row`; `wt-initials`; `wt-button` through `floorShiftActions`; `wt-count-badge`;
`wt-lozenge` for the badge; `till-floor-menu-layers` for the steps. No new piece.

**Test checks known to change, and why.** `till-app-mode-strip.test.ts` and "keeps the Live label without a
Demo bar" in `till-app.test.ts` (the owner's rule replaces them); the strip in
`till-counter-screen.wide.test.ts`, `till-counter-screen.phone-edge.test.ts` and
`till-app-counter-adjustments.test.ts`; `till-app.clock.test.ts`, `till-shell.device-zones.test.ts` and
`till-shell.counter-cleanup.test.ts` (second lines and groups).

**Pictures.** `m1a`–`m1h` and the PIN screen's badge at 390 and 1024; both languages and themes.

**Design rule change:** the ☰ order; the Demo and Preparation badge and no mode strip (NOTES-menus, NOTES-start).
**Review weight.** Light path.

---

## PR 3 · No shortcut band; a pencil on the table (~90 added, ~200 removed)

**Scope.**

- The band goes from above the phone's map, a wide handheld's bar and Find a bill's bar, which keeps only ☰.
- A table with an order not sent by anybody carries a round pencil on its corner, whatever its colour, so a
  forgotten or amber table shows both. The word "Unsent" and the pencil inside a table go from the map. A joined
  table has one pencil. It is read out as "{table} unsent".
- The way back: ⌂ Tables opens the floor on the table's zone, as today. Tapping the table you left goes back to
  that bill as you left it, through the path the band's button takes today (`till-app.ts` `#onOpenBarTable`,
  `#showHeldBarBill`). A table still being seated, which the floor read does not list yet, is drawn seated from
  this device's own record. Your own order on another zone, or on a table waiting to be cleared or moved, also
  reaches its draft by a tap on the table. The band offers those today (`till-floor-screen.ts:1010`,
  `coversDraft`), so check each before it goes.
- The Key's button stays clear of the pencil (`packages/ui/src/floor-map-corner.ts` measures table shapes only).
- "Other jobs" shows only under another section (`floor-job-list.ts:365`).
- Find a bill: no line under the title while the **Today** chip is on (f2). See open question 6 for the line
  with other dates and searches.

**Order of work.** The pencil in `packages/ui` first (`wt-floor-map.test.ts`, its forced-colours and a11y
files, `floor-map-corner.test.ts`); then the map's model (`floor-look.ts`, `state/floor-map.ts`); then the way
back, moving every case of `till-app-bar-tables.test.ts` that ends at the right bill to a tap on the table
before deleting the band; then the band, `floorBarTable`, what is left unused in `bar-tables.ts`, the words and
the guides (`table-service.md:322`, `:787`, `:949` and their Spanish pair).

**Current design.** `f1`, `f2`, `f3`, `f4`'s heading; NOTES-floor "Design rule changes". Owner, 9 Dec: no band, the
mark on the table itself (backlog A1975); 9 Dec 21:50: "any unsent order"; 10 Dec 15:59, "Build it as drawn".
The frames' arrows at the map's sides are superseded (above).

**Pieces used.** The map, `wt-floor-map`. The pencil: **a variant** of the map's allergy mark
(`[part="allergy"]`, `floor-map-styles.ts:192`): white with the dark `floor-unsent` icon, on the top right
corner (the allergy mark has the top left), at the top point of a diamond table. NOTES-floor "Pieces used"
gives the search. Find a bill's bar: `drillControls`.

**Test checks known to change, and why.** `state/bar-tables.test.ts`, `till-app-bar-tables.test.ts`,
`till-shell.test.ts`, `till-shell.handheld-bar.test.ts`, `till-shell.keyboard.test.ts`, `till-shell.a11y.test.ts`
(the band); `till-app-drafts.test.ts`, `till-app-parties.test.ts`, `till-app-table-service.test.ts`,
`till-app-device-zones.test.ts`, `till-app-allergy.test.ts`, `till-app-floor-empty.test.ts` (they go back
through the band); `floor-look.test.ts` (Not sent's words inside a table).

**Pictures.** `f1`, `f2`, `f3` at 390 and 1024; a joined table, a small round table and an allergy table with a
pencil; a table under the Key's corner; the wide handheld's bar. Both languages and themes.

**Design rule change:** no shortcut band; the corner pencil; the Key clear of the pencil; "Other jobs" never
alone; Find a bill's title.

**Review weight.** Light path. The run-it seat tries every way back listed above on a handheld.

---

## PR 4 · An order somebody has open is not "not sent" (~130 product lines)

**Scope.** While somebody has an order open on their screen, its table shows no pencil, no blue and no Not sent
row or icon: it shows its next state, "Seated, nothing needed" at least, never Free. With several bills the
table counts as not sent while one unsent order is open to nobody. Left unsent, all of it comes back.

Nothing tells the box today that an order is open (NOTES-floor, "Does the till know that somebody has an order
open?"). The smallest signal: while an order is on its screen, the till says so to the box and repeats it, and
says "closed" on leaving, signing out or a hidden page. The box keeps this in memory only, forgets one not
repeated, and adds one yes or no to each `UnsentDraft` in the floor read
(`apps/server/src/working-order-table-state.ts`). A change wakes the floors through the existing unsent-order
message. A locked phone or a lost connection needs no message: the repeats stop. Suggested: repeat every 15
seconds, the till's present rhythm, and forget after 40.

**Order of work.** The box's memory as its own file with a fake clock, then the route beside
`apps/server/src/till-draft-routes.ts:83` with the session right and zone check its neighbours have, and the
lists of routes other tests hold (A1974's plan, Task 1, names them); the field in the floor read; the till's
sender in its own file; then `table-precedence.ts:47` and the pencil. Failing cases worth naming: two devices
on one order, and one leaves; a restart of the box (the pencil shows until the next repeat); the same person's
order on two devices; nothing is written to the database.

**Current design.** `f1b`. Owner, 9 Dec 21:50 (the pencil); the blue and the row were part of the question
answered 10 Dec 15:59, "Build it as drawn (Recommended)". No mark says somebody is in an order.

**Pieces used.** PR 3's pencil; nothing new is drawn.

**Test checks known to change, and why.** Tests that pin a whole `UnsentDraft` (`order-drafts.db.test.ts` and any
`toEqual` on the floor read): one more field.

**Pictures.** `f1b` at 390 and 1024, before and after leaving the order.

**Design rule change:** the rule of an open order (NOTES-floor). **Review weight.** The box sends the till a new
field and gains a route: full ceremony, two run-it reads.

---

## PR 5 · Your name, your PIN, the device and the greeting (~170 product lines)

**Scope.** Names (p0): the device's name at 18, one ☰ at the top right, the names as 14 px rows edge to edge. That
☰ (p0b): Language, Theme, Report a problem, About Waitron and, only where the box allows it, Choose another
device. PIN (p1a–p1c): ‹ at the top left named "Choose your name" in place of "Not {name}?", no ☰, no corner of
buttons, Clear at 14. Device chooser (p2): one 18 px heading, rows grouped Point of Sale and Station screens, a
tap uses the device, a quiet Pair another device. Greeting (p3): "Hello, Marta" at 18, today's shift, Clock in
the only teal, Not now a plain 16 px button. Every notice these screens show today stays, as does the venue's
logo, which the frames do not draw.

**Order of work.** `till-lock-screen.test.ts`, `till-device-chooser.test.ts` and `till-clock-in-screen.test.ts`
first, with their a11y files; the This device rows shared from `till-shell-menus.ts`; then each screen. If the
diff passes about 200 lines, the device chooser (a demo or development box only) goes in its own PR.

**Current design.** `p0`–`p3`, approved 10 Dec 15:59; the first drawings for these screens (DESIGN.md "Screens with
no approved drawing" names the PIN screen).

**Pieces used.** `wt-menu-row`, `wt-icon-button`, `wt-row-actions bottom-sheet`, `wt-language-chooser` and the theme
choices as ☰ has them, `wt-lozenge`, `till-numeric-pad`, `wt-button`, `wt-foot-button-bar`. The group labels use
`menuSheetSectionHeadingStyles`; no piece draws a label over a till list (NOTES-start gives the search).

**Test checks known to change, and why.** Those screens' own tests (name buttons become rows, "Not {name}?"
becomes ‹); `till-app` tests that press them or the corner's language and theme buttons.

**Pictures.** Every p frame at 390 and 1024, both languages and themes; a list of 30 names; the PIN screen with a
refusal and with each notice; no box answering.

**Design rule change:** ☰ before sign-in; the PIN screen's ‹; the device chooser. **Review weight.** These are
sign-in screens: full ceremony, though no request changes.

---

## PR 6 · The rest of the text sizes (~70 product lines)

**Scope.** Only what A1984 and A1974 have not redrawn by then; NOTES-start "The type scale" is the list. At
90b5ca46d6:

| What | Where | Becomes |
| --- | --- | --- |
| Map captions | `packages/ui/src/floor-map-caption.ts:125` | 12 |
| Map table names | `apps/till/src/widgets/floor-bar-styles.ts:84` | 18 |
| Zone box in the bar | `floor-bar-styles.ts:300` | 16 |
| Seat sheet's labels | `apps/till/src/widgets/seat-dialog.ts:118` | 14 |
| Menu tile names on a phone; prices | `packages/ui/src/menu-tile-styles.ts:15`, `:170` | 16; 14 |
| Menu switcher | `apps/till/src/widgets/menu-switcher.ts:103` | 16 |
| Dish names; new dishes' prices | `apps/till/src/widgets/row-text.ts:33-97`; `draft-row.ts:296` | 16; 14 |
| Pay's and Paid's foot buttons | `packages/ui/src/components/wt-foot-button-bar.ts:15` | 16 |
| Ways to pay, Cash's tiles | `packages/ui/src/components/wt-choice-tile.ts:39` | 16 |
| "Change to give"; Paid's rows | `apps/till/src/widgets/cash-change-panel.ts:14`; `settlement-document-dialog.ts:44` | 14 |

Pay's 42, Cash's "To pay" 42, its typed amount and € at 24, the change at 26 and Paid's 30 stay. `packages/ui`
pieces here are also used by the dashboard and `packages/workforce`
(`rg -l "wt-foot-button-bar|wt-choice-tile|menu-tile-styles" apps/dashboard packages`): the till sets its size
from its own root and the others keep theirs.

**Order of work.** One test per size in the file that owns it, then the change; then look at names that now wrap
differently, and at #5779's smallest map tables. **Current design.** `t1`, and `compare/pay-sizes-01.png` row B:
owner, 9 Dec 22:00, "B: money kept (Recommended)". **Pieces used.** The ones in the table; no new one.
**Test checks known to change.** Those that pin a size in px in the files above, and layout tests that count
wrapped lines. **Pictures.** Floor, menu, order, seat sheet, Pay, Cash, Paid at 390 and 1024, both languages and
themes. **Design rule change:** the type scale (NOTES-start, replacing Typography's "four sizes").
**Review weight.** Light path.

---

## Open questions

1. **iPhone and iPad: the sheet slides in but goes at once when closed.** The browser there cannot keep a closed
   pop-up above the page. Recommend: accept it, as the owner's browser rule allows (a newer feature with a
   fallback, 15 Nov), and tell the owner when PR 1's pictures go to him.
2. **Wide panels beside their button have no drawing for motion** (the Key and Table details at 1024). Recommend:
   a 16 px move from the button's side with a fade, shown to lane P with PR 1's pictures.
3. **Does every till sheet get the frost, or only menus?** The frames draw two menus; the approved rule says "a
   till sheet". Recommend: every `wt-step-sheet`, centred and form ones too, and the phone's Menu; ordinary
   dialogs (`wt-dialog`, `wt-modal`) keep the dark layer.
4. **Sizes on the order screen: lane K or here.** A1984's approved boards draw its ⋮ rows at 16 and new dishes'
   prices at 15; the later scale says 14. Recommend: lane K builds its remaining PRs at the new scale and PR 6
   changes only what is left. The watcher tells lane K.
5. **"Other jobs" alone** is A1975's in A1974's plan, but A1974 PR 3 rewrites that list. Recommend: whichever
   lands first does it; it is one condition.
6. **Find a bill's line under its title.** f2 drops "Paid today", which the Today chip already says. The same
   line also says how many results a search found (`till-find-bill-screen.ts:613-622`), which no frame covers.
   Recommend: drop the line for every date choice and keep the count while searching.
7. **The venue's Appearance setting sets four text sizes; the scale now has a fifth, 16.** Recommend: 16 follows
   the two sizes beside it, as today's code averages them, and gets no setting of its own.

## Where the drawings or answers and the code disagree

- Frames f1, f1b, f3 and m3d put the zone arrows at the map's sides; the code has them beside the dots
  (`floor-zone-paging.ts:211`), which is the owner's later answer.
- NOTES-menus says surface b "needs nothing new beyond moving the veil onto the sheet layer". Three more places
  have their own dark layer: `wt-dialog.ts:114`, `table-menu-sheet.ts:57-60` and a sheet over the order column,
  where today's layer covers the whole window (`menu-sheet-styles.ts:19`) until #5794 clips it.
- The backlog says a change in the shared sheet reaches every menu. Opening does; closing does not for the
  eight sheets taken out of the page as they close (Task 4).
- `structure.css:177` and `design-system.md:200-206` say sheets keep the dark layer; the owner's choice replaces
  both.
- NOTES-menus draws Clock in as a button; the code draws it as a row (`till-shell-menus.ts:138-141`).
- NOTES-floor calls the Key "on its branch"; it is on main (#5688), and it measures table shapes, not badges.
- The frames draw no venue logo on the names and PIN screens; the code draws one where the venue has it
  (`till-lock-screen.ts`, `#renderLogo`). It stays.
- On the till form factor there is no band to remove (`till-app.ts:7476`), so PR 3 gives tills only the pencil
  and the way back.
