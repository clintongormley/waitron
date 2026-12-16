# A1975 · Calmer phone till: build plan

**What staff get** ([backlog A1975](../../backlog/till.md#a1975-calmer-phone-till-screens); owner, 9 Dec:
"too much text, too many things going on", "more whitespace would make it feel calmer"): less text, smaller
type and more space on the phone till. Menus and sheets are solid white over a frosted screen and slide in
and out. The ☰ menu's rows say what they hold. The band of table shortcuts goes, and a table with an order
not sent carries a pencil on its corner instead, except while somebody else is taking that order. Choosing a
name, typing a PIN, choosing a device and the greeting lose everything that does not need to be there. Pay,
Cash and Paid keep their approved layout.

Drawings: `~/waitron-campaign-shared/mockups/2026-12-09-calmer-phone-till/` (frames `m1a`–`m3f`, `f1`–`f5`,
`p0`–`p3`, `t1`; `NOTES.md` and one NOTES file per group). Mock-ups are never committed. The owner approved
them on 10 Dec 15:59: "Build it as drawn (Recommended)".

Code read on `origin/main` at 90b5ca46d6, and the open pull requests' file lists and branches, on 12 Dec; read,
not run, except where a command or a probe is named.

## Later answers that win

| Earlier | Later, and what this plan builds |
| --- | --- |
| Backlog: menus are see-through frosted glass | Owner, 9 Dec 21:50, "White over frosted (Recommended)": a solid white sheet, the screen behind it frosted |
| Backlog: show an age over an hour as "since yesterday 17:16" | Owner, 9 Dec 21:50, "No, keep how long ago": nothing changes |
| Backlog: the pencil marks a table "where you have unsent dishes" | Owner, 9 Dec 21:50: "any unsent order, but not while somebody has that order open" |
| Frames f1, f1b, f3 and m3d: zone arrows at the map's sides | Owner, 10 Dec 13:49: beside the dots on every phone floor view. Already built (#5682) |
| A1984 `b2`: the bill's ⋮ rows at 16 px | Owner, 9 Dec 22:00, "B: money kept (Recommended)": every till menu row at 14 px |
| Frame p3: the greeting always offers Not now | Owner, 10 Dec: "i think "not now" will probably result in the "used a till" entry. but "i'm not working" should prevent that"; drawn as A1979's `h8`, approved 11 Dec. Someone Waitron knows is clocked out is offered **I'm not working** in its place; **Not now** stays for End break and when the clock state is unknown. A1979 builds it (lane O, its P6); PR 5 gives both the same look |

## Who builds which part of the drawings

| Part of the drawings | Drawn today by | Where it stands | Left for A1975 |
| --- | --- | --- | --- |
| White sheet over a frosted screen, sliding in and out (m2b, m2e, m3a–m3f) | `packages/ui/src/components/menu-sheet-styles.ts`, read by `wt-step-sheet`, `wt-row-actions` and `wt-full-screen-panel` | Not built | PR 1 |
| ☰ on the floor (m1a–m1h) | `apps/till/src/widgets/till-shell-menus.ts`, `floor-menu-layers.ts`, `floor-clock-controls.ts`, `floor-bar.ts` | Not built | PR 2 |
| The "1" on Your time (m1c) | the same files | A1979, lane O | Nothing |
| Every other till ☰ from one builder (DESIGN.md "The till's ☰ menu") | `till-shell-menus.ts` | A1913, lane E | PR 5 uses the same This device rows; lane E's builder takes PR 2's order |
| No Demo, Preparation or Live strip | `apps/till/src/till-app.ts:13119-13125`, `till-app-styles.ts` | Not built | PR 2 |
| No shortcut band, corner pencil, the way back (f1, f3), Find a bill's bar with only ☰ and its title (f2) | `till-shell.ts` `#tableShortcuts`, `floor-bar.ts` `floorBarTable` and `drillControls`, `state/bar-tables.ts`, `packages/ui/src/components/wt-floor-map.ts` | Not built. Find a bill's red "Refund" and grey "Full invoice" badges already are (`apps/till/src/screens/find-bill-row.ts:107`) | PR 3 |
| No pencil, blue or Not sent row while somebody has the order open (f1b) | `apps/till/src/state/table-precedence.ts:47` counts every unsent order | Not built | PR 4 |
| Spanish floor jobs as infinitives, "Recoger la mesa" (NOTES-floor) | `apps/till/src/i18n/strings.ts:4472-4494` | Not built; A1974's plan does not name them | PR 3 |
| Spanish "desde las 15:17" (m2e) | `floor.menu_seated_at`, `strings.ts:4559` | Not built, nor on #5794, which draws the row | PR 2 |
| One row per table, its grey pencil, short lines, 14 and 16 px (f4, f5) | `apps/till/src/screens/floor-job-list.ts` | A1974 PR 2 and PR 3 ([plan](2026-12-11-a1974-one-alert-per-table.md)) | Only "Other jobs" with nothing above it: PR 3 |
| Zone arrows beside the dots on every phone view, zone lists and All zones included (f5) | `apps/till/src/screens/floor-zone-paging.ts:211`, grey at `packages/ui/src/components/floor-map-paging.ts:100` | Built: #5664 and #5682 | Nothing |
| The map's Key (f1) | `apps/till/src/widgets/floor-key.ts` | Built: #5688 | Keep its button clear of the new pencil: PR 3 |
| Order screen: the empty-basket line, footer, title, no bill box, ⋮, course words, "sends now", "+ No course", "€14.30", alerts, allergy answers | `till-table-order-screen.ts` and around it | A1984, lane K ([plan](2026-12-11-k-a1984-quieter-order.md)): #5766 landed, #5794 open, PRs 3 to 7 to come | Sizes left over only: PR 6 |
| Split (the critique's points) | `bill-pay-dialog.ts` | A1997, #5767 landed | Nothing |
| The red refusal box; windows' refusals | `apps/till/src/widgets/refusal-box.ts` on #5709 | A1976: #5709 with the owner; PR 2a ready on `feat/b-a1976-window-refusals` | Nothing. A refusal inside a sheet sits on the white sheet, so PR 1 does not touch it |
| Names, PIN, device chooser, greeting (p0–p3), with ☰ at the top right of the names and the device chooser | `till-lock-screen.ts`, `till-device-chooser.ts`, `till-clock-in-screen.ts` | Not built | PR 5 |
| I'm not working on the greeting (A1979 `h8`) | `till-clock-in-screen.ts` | A1979 P6, lane O | Nothing; whoever lands second rebases |
| One scale of text sizes (t1) | many files, listed under PR 6 | Not built | PR 2 for menu rows; PR 5 for its screens; PR 6 for the rest |

## Where the shared sheet lives, and every sheet

The look is one file, `packages/ui/src/components/menu-sheet-styles.ts`. Three pieces draw it:
`wt-row-actions bottom-sheet` (a button and its menu), `wt-step-sheet` (a sheet the page opens) and
`wt-full-screen-panel rising`. A `wt-step-sheet modal` sits inside a `wt-dialog`, whose `::backdrop` is its dark
layer (`packages/ui/src/components/wt-dialog.ts:114`); the phone's Menu has a dark layer of its own
(`apps/till/src/screens/table-menu-sheet.ts:57-60`).

How a sheet leaves depends on who holds it. A menu or a plain step sheet that **stays in the page** can slide away
by itself. One its owner **takes out of the page** needs its owner to wait. A sheet that is a **dialog** cannot
wait: until it closes, the page behind takes no taps. Every sheet slides in, except a step that takes its menu's
place.

| Sheet | Who draws it | How it closes | On closing | Task |
| --- | --- | --- | --- | --- |
| ☰; the zone menu | `widgets/floor-bar.ts:69`; `:426` | Its own menu closes, stays in the page | Slides | 4 |
| The table's menu | `screens/table-party-menu.ts:138` | Same | Slides | 4 |
| The bill's ⋮; choosing a bill | `screens/table-bill-controls.ts:144`, `:274` | Same | Slides | 4 |
| An unsent dish's ⋮ | `widgets/unsent-row-more.ts:57` | Same; its row may go with it | Slides; goes at once if its row goes | 4 |
| A sent dish's sheet | `widgets/sent-row-open.ts:248` | Same | Slides | 4 |
| The bill note | `widgets/bill-note-menu.ts:50` | Same | Slides | 4 |
| The device sheet | `widgets/device-sheet.ts:531` | Same | Slides | 4 |
| Find a bill's filters | `packages/ui/src/components/choice-chip.ts:55` | Same | Slides | 4 |
| Find a bill's bill sheets | `screens/find-bill-sheets.ts:96`, `screens/till-find-bill-screen.ts:629` | Same | Slides | 4 |
| Print again | `screens/print-again-sheet.ts:347` | Same | Slides | 4 |
| The Key | `widgets/floor-key.ts:178` | `open` goes false, stays in the page | Slides | 4 |
| Moving a new dish | `screens/draft-move.ts:164` | Same | Slides | 4 |
| Cancel | `#renderCancelItem`, `till-app.ts:6439` | Taken out while still open | Slides, held by its owner | 6 |
| Discount; Cancel an extra | `TillAdjustments.render`, `screens/till-adjustments.ts:127` | Same | Slides, held by its owner | 6 |
| Move to another station | `renderMoveStation`, `screens/station-choices.ts:523` | Same | Slides, held by its owner | 6 |
| Table details | `#detailsSheet`, `screens/till-floor-screen.ts:644` | Its menu closes, then it is taken out; an action takes it out while open | Slides, held by its owner | 6 |
| Seated today; Split joined tables | `seatsPrompt()` and `splitJoined()`, `screens/till-floor-layout-edits.ts:819`, `:864` | Dialog closes, then taken out | Goes at once | 5 |
| Refund an overpaid bill | `screens/till-bill-refund.ts:279`, drawn by `till-app.ts` | Same | Goes at once | 5 |
| Finish an overpaid bill | `screens/finish-table.ts:328` | Taken out while open | Goes at once | 5 |
| Move a booking; Move a delivery | `widgets/floor-move-booking.ts:210`, `widgets/floor-move-delivery.ts:97` | Taken out while open | Goes at once | 5 |
| "Has this table paid?" | `widgets/copied-bill-dialog.ts:46`, added and removed by script | Dialog closes, then removed | Goes at once | 5 |
| The discounts check; the changed-dish question | `widgets/discounts-check-dialog.ts:46`, `widgets/changed-dish-dialog.ts:17` | Dialog closes, then taken out | Goes at once | 5 |
| Clocking out (rising window) | `widgets/till-clock-out-sheet.ts:232` | Taken out while open | Goes at once | 5 |
| A manager's PIN (rising window) | `widgets/give-back-dialog.ts:968`, `widgets/give-back-under-way.ts:788`, `screens/till-counter-screen.ts:525`; every other use of the PIN window is an ordinary dialog | Taken out while open | Goes at once | 5 |
| A dish's options beside the order column (rising window) | `widgets/dish-options-panel.ts:172` | Dialog closes | Goes at once | 5 |
| The phone's Menu | `screens/table-menu-sheet.ts:193` | Hidden, stays in the page; not a pop-up, so nothing waits | Slides | 5 |

Paths without a folder are under `apps/till/src`.

## Room in each file touched

Product files hold 1,000 lines unless `scripts/product-file-size-limits.json` names a cap. Guides and
translation files are not counted. `wc -l` at 90b5ca46d6.

| File | Lines / cap | PR | Note |
| --- | --- | --- | --- |
| `packages/ui/src/components/wt-step-sheet.ts` | 990 / 1000 | 1 | **10 lines.** New rules go in `menu-sheet-styles.ts`, the waiting in its own file. Open #5773 moves about 40 lines out to `step-sheet-measure.ts` |
| `packages/ui/src/components/menu-sheet-styles.ts` | 153 / 1000 | 1 | |
| `packages/ui/src/components/wt-row-actions.ts` | 767 / 1000 | 1 | |
| `packages/ui/src/components/wt-dialog.ts` | 846 / 1000 | 1 | |
| `apps/till/src/till-app.ts` | 13489 / 13493 | 1–5 | **4 lines**, and ten open PRs change it. PR 2 removes the strip (about 7 lines); PR 3 removes most of the band's code (7470–7590) |
| `apps/till/src/screens/till-floor-screen.ts` | 1359 / 1364 | 1, 3, 4 | **5 lines.** Change in place or move code out |
| `packages/ui/src/components/wt-floor-map.ts` | 1228 / 1250 | 3 | 22 lines; the badge's style goes in `floor-map-styles.ts` (226) |
| `apps/till/src/widgets/bill-pay-dialog.ts` | 2499 / 2500 | – | Not touched |
| `apps/till/src/screens/till-lock-screen.ts` | 877 / 1000 | 2, 5 | Shrinks in PR 5 |
| `apps/till/src/widgets/draft-row.ts` | 949 / 1000 | 6 | Sizes change in place |
| `till-shell.ts` 526, `till-shell-menus.ts` 236, `floor-bar.ts` 680, `floor-bar-styles.ts` 407, `floor-menu-layers.ts` 298, `floor-clock-controls.ts` 190, `bar-tables.ts` 197, `floor-job-list.ts` 711, `till-find-bill-screen.ts` 750, `till-device-chooser.ts` 222, `till-clock-in-screen.ts` 265, `table-precedence.ts` 75, `find-bill-row.ts` 220, `floor-look.ts` 547, `floor-map-corner.ts` 117, `working-order-table-state.ts` 525 | / 1000 | 2–6 | Room enough |

## Open pull requests on the same files

`gh pr list`, 12 Dec. None is waited for: whichever lands second rebases.

| File | Open pull requests |
| --- | --- |
| `till-app.ts` | #5670, #5709, #5763, #5773, #5780, #5788, #5792, #5793, #5794, #5795 |
| `till-floor-screen.ts` | #5792, #5793, #5794 |
| `wt-step-sheet.ts` | #5773, #5794 (one line) |
| `wt-row-actions.ts`, `table-menu-sheet.ts`, `table-bill-controls.ts` | #5794 |
| `table-party-menu.ts` | #5792, #5794 |
| `cancel-sheet-view.ts`, `discount-sheet-view.ts`, `till-adjustments.ts` | #5773 |
| `table-order-layout.ts` | #5709, #5794 |
| `floor-job-list.ts` | #5787, #5792, #5793 |
| `floor-look.ts`, `floor-bar.ts`, `till-shell.ts` | #5793 |
| `floor-bar-styles.ts`, `till-app-styles.ts` | #5709 |
| `floor-map-styles.ts` | #5787 |
| `structure.css` | #5709, #5787 |
| `till-find-bill-screen.ts` | #5670, #5803 |
| `find-bill-row.ts` | #5803 |
| `i18n/strings.ts` | most of them; #5799 moves Find a bill's words |

## The cut

1. **PR 1 · Sheets: white over a frosted screen, sliding in and out**, as two pull requests (watcher, 12 Dec
   00:58). Detailed below.
   - **PR 1a:** the white sheet, the frost and the slide in, with their docs and pictures: Tasks 2, 3, 5 (the frost
     and the slide in), 10 and 11.
   - **PR 1b:** the slide out: Tasks 1, 4, 6 to 9 and the phone's Menu sliding away (Task 5), with its own
     pictures and the note for the owner on open question 1.
2. **PR 2 · ☰ says what it holds, and no mode strip** (~170).
3. **PR 3 · No shortcut band; a pencil on the table** (~95 added, ~200 removed).
4. **PR 4 · An order somebody is taking is not "not sent"** (~40). Light path.
5. **PR 5 · Your name, your PIN, the device and the greeting** (~180).
6. **PR 6 · The rest of the text sizes** (~80).

PR 1 goes first: PR 2's ☰ and PR 5's new ☰ are drawn on its look. PR 3 goes before PR 4, which hides what
PR 3 draws, and frees the lines PR 4 needs in `till-app.ts`; if open question 8 is settled before PR 3 starts,
the two can be one PR. PR 5 follows PR 2 (it reuses the This device rows). PR 6 is last so it changes only what
A1984 and A1974 have not already redrawn. Each leaves main working.

---

## PR 1 · Sheets: white over a frosted screen, sliding in and out

**PR 1a leaves every close as it is today:** the sheet goes at once, and what `:popover-open`, `open`, focus and the
toggle event say does not change. Everything below about leaving, closing and `leaving-layer.ts` is PR 1b.

Every till menu and sheet is solid white with a grey line over its top and down its sides. The screen behind
is blurred and veiled in the page's own colour in place of the dark layer. The sheet slides up from the
bottom edge, or from behind the bottom bar, and back down when it closes, in Chromium and WebKit alike; the
frost fades with it. A few closes cannot slide and go at once (listed below). With reduced motion both appear and go at once.
With reduced transparency there is no blur and a denser veil. In the order column on a tablet or till, only that
column is frosted; the menu beside it stays clear.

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
| Closing a sheet only once it has slid away | **New**, one function in `packages/ui/src/leaving-layer.ts` that `wt-step-sheet` calls, and `wt-row-actions` through its sheet. Search: `rg -n "getAnimations\(" apps packages --glob '!*.test.ts'`: nothing there waits for an animation before closing a pop-up. Two pieces already finish only after their own movement: `wt-notice.ts:105` fades, then goes on `animationend` or `animationcancel`, and `wt-disclosure.ts:336-347` waits for its own height `transitionend`, ignoring events from anything inside it. `leaving-layer.ts` takes their rule (only the sheet's own movement counts, and one cut short still finishes) and differs because two components need it on a layer they do not draw alone, and because a sheet with nothing moving (reduced motion) sends no event and must close at once. PR 1b's Task 4 tries their event first |
| Keeping a sheet its owner takes out until it has slid away | **New**, a small Lit directive, `leavingSheet`, at four places. Search: `rg -n "extends AsyncDirective" apps packages`; `track-dialog.ts` records open dialogs and keeps nothing in the page |

**How it is built.** Probed on a test page, not the till, in Playwright's Chromium 159 and WebKit 27.2 (12 Dec):
a pop-up whose closing waited for its slide, both kinds (`popover` and `popover="manual"`), kept sliding over page
content at `z-index: 999`; halfway, focus was already back on its button and a tap reached the page button under it.

- The veil is a `::before` of the sheet's full-window layer, placed inside
  `--wt-row-actions-sheet-inline-inset`. That is what frosts the order column alone. The layer itself has no
  background.
- The sheet moves by its own full height (`translate: 0 100%`); the layer already clips at the bar's top
  edge, so ☰ comes out from behind the bar.
- **Closing marks the layer as leaving, slides it, then calls `hidePopover()`.** Being closed is immediate, as
  today: `open`, the events, the button's expanded state and focus change at once. The leaving layer is `inert`
  and has `pointer-events: none`. One way for both browsers: no `overlay` or `transition-behavior`.
- **A leaving layer still matches `:popover-open`.** What must count it as closed:
  - `wt-row-actions.ts`: opening, closing, the button, the keys, placing and the toggle event (lines 305, 327,
    345, 392, 456–471, 626, 669), through one private getter;
  - `wt-step-sheet.ts:491` (opening) and `:749` (closing). Line 438 also reads `open`, so it needs no change.
    Lines 495 and 548, which take over from an open menu, keep counting a leaving menu as open: the step then
    takes its place instead of rising beside a falling menu;
  - `packages/ui/src/modal-layer.ts:93`: without it the keypad ignores keys while a sheet leaves
    (`apps/till/src/state/pad-keys.ts:98`);
  - `apps/till/src/screens/order-columns.ts:51`, or a menu on its way out opens again when the screen turns.
    (No longer: since #5794 the bill menu stays in the fixed title, so nothing there opens it again.)

  `apps/till/src/state/keyboard-inset.ts:71` needs no change: it looks around the field being typed in, and a
  leaving sheet holds no focus.
- **The frost on an iPhone or iPad is not checked**: Playwright's WebKit draws no backdrop blur at all, even for a
  plain box, and there is no Apple device (`docs/backlog/till.md:2348-2349`). The sheet is solid white, so its text
  reads the same whether or not the screen behind is blurred. The PR says this.

**Closes that do not slide: the sheet goes at once, as today** (13 Dec: Escape and the closes the browser starts now slide; see open question 1)

- Closes the browser does itself, in both browsers probed: a tap on the bar below an open menu, and a window opening
  over it. Android's Back is the same kind of close, not probed. A menu whose own row or screen leaves the page
  goes with it.
- In both browsers, a tap on the page, Escape or a window opening while a menu is sliding away cuts the slide short.
  On the till, a number pad in front takes Escape first (`pad-keys.ts` `routeKey`) and the slide goes on.
  The tap still lands. A plain step sheet is not cut short: it finishes sliding, under a window opened meanwhile.
- The sheets and rising windows that are dialogs (task 5 in the table above, the phone's Menu excepted). Probed: a
  dialog held open for its slide swallows a tap on the page, so these close at once and the page answers.

### Task 1 · Probe the real pieces

On a throwaway edit of `wt-row-actions` and `wt-step-sheet`, in Chromium and in WebKit (Playwright's, on the
`packages/ui` workbench), with the slide slowed to 600 ms: close a menu by its button, by a tap outside, by Escape
and by a row; close a plain step sheet; tap the bar under a menu; open a window from a row; tap a page button
mid-slide. Android's Back: say it was not tried if the tools cannot send it. For each: did it slide, was the page
usable, where was focus. Put the answers in the PR's description and correct the two lists above if they differ.
Commit only that correction.

### Task 2 · The white sheet and the frost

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
**As built, 12 December:** #5794's till rules are deleted; the shared sheet keeps the one veil itself
(`openSheetAround` in `menu-sheet-veil.ts`).

### Task 3 · The slide in

Failing tests first, same files, with `commands.emulateReducedMotion("no-preference")`:

1. Opening runs one `translate` from the sheet's full height to 0, `ease-out`, over `--wt-duration-move`;
   the veil's opacity runs 0 to 1 over the same time.
2. Reduced motion: no animation, and the sheet is in place at once.
3. A step that takes over from an open menu (`#takeOver`) appears in place: no slide on the step, none on the
   menu it replaces, and the veil never drops.
4. A wide panel joined to the bar slides its full height; a wide panel beside its button (the Key, Table
   details) moves `--wt-space-4` from its button's side and fades (open question 2).

### Task 4 · The slide out, for menus and sheets that stay in the page

`packages/ui/src/leaving-layer.ts` (~35 lines) with its own test file: mark the layer as leaving, wait for the
sheet's own slide, then close it; finish at once when nothing is moving; say whether a layer is leaving. Failing
tests first there and in the two components' files, motion on:

1. Straight after `hide()`: `open` is false, the toggle event has fired once, the button says it is closed and
   focus is back on it, while the sheet is still drawn and moving (`ease-in`) and the veil is fading; a point
   under it answers `elementFromPoint` with the page. When the slide ends, the layer is closed.
2. Opened again halfway through closing, it ends fully open, above anything opened since.
3. Reduced motion: the layer is closed straight after `hide()`.
4. A spinner turning inside the sheet does not hold it open.
5. The button, Escape, a resize and a scroll during the slide neither reopen the menu nor move it.
6. A step opened while its menu is leaving takes the menu's place, as from an open one. `carryVeilOn`
   (`menu-sheet-veil.ts`) copies the running fade whichever way it goes; from a leaving menu the step's veil must
   fade in from that strength.
7. `surfaceOutside` and `openSurfaces` leave out a leaving sheet.
8. ☰'s layer ends at the bar's top edge while the sheet is halfway.

Pitfalls. Wait for the sheet's own slide, never for every animation inside it. For the second case, close the
leaving layer and open it afresh: reusing it would leave it under anything opened since. Whatever places the sheet
must hold while it leaves, or it jumps: the grid and its alignment; `[action-sheet][open]`, since `hideInMenu()`
drops `open` first; `draft-move.ts:162-174`, which clears its place and insets as it closes. A menu that resets
itself on close (`floor-menu-layers.ts` `#onToggle` goes back to its first page) must not change height while
sliding away: reset it when it next opens. Keep the `:is(:popover-open, .\:popover-open)` selector for the
fallback, whose suite is `packages/ui/src/popover-fallback.test.ts`.

### Task 5 · Sheets that are dialogs, rising windows and the phone's Menu

Failing tests first:

1. `wt-dialog.test.ts`: an ordinary dialog's backdrop is still the dark layer, unblurred. `wt-step-sheet.test.ts`:
   a `modal` sheet's backdrop is the veil with the blur, inside the inline inset, and its sheet slides in; a
   centred one and a form at a wide width fade in and do not slide; closing any of them closes it at once. The same
   for a window holding a rising panel (clocking out, a manager's PIN, a dish's options).
2. `wt-full-screen-panel.test.ts`: the two cases that pin a rise from 23 px now pin the panel's full height.
3. `apps/till/src/screens/till-table-order-screen.menu-sheet.test.ts`: the phone's Menu layer is the veil;
   opening it slides it in. PR 1b: closing it slides it down and then hides it, and a tap on the order reaches it
   meanwhile.

Then: variables on `wt-dialog`'s `::backdrop` (its colour; blur, default none; inline inset, default 0) set by
`wt-step-sheet` and by the three rising windows; `sheetEnterStyles` in `wt-full-screen-panel`; and `.menu-sheet-veil` in `table-menu-sheet.ts`,
whose `[hidden]` waits for the slide in CSS (it is not a pop-up, so nothing is drawn over it). The three rising
windows get the frost too (watcher, 12 Dec): `wt-full-screen-panel` draws them with the same sheet top, handle and
slide, so a dark layer behind them would be a second look for one piece. Look at the phone's Menu with the filter box open inside it:
`menu-cover.ts` draws its own veil there, and it must still read as one.

### Task 6 · The four sheets their owner takes out

A wrapper is still needed here: a sheet taken out of the page cannot be drawn, however it closes. It is needed at
four places only, so one small directive, `leavingSheet(view)` in `apps/till/src/widgets/leaving-sheet.ts` (~35
lines), rather than a change to what each owner remembers: when its owner draws nothing, it closes the sheet, keeps
it until `leaving-layer.ts` says it has gone, then takes it out. It goes where the owner returns, on both paths
(nothing and the sheet): `#renderCancelItem`, `TillAdjustments.render`, `renderMoveStation` and `#detailsSheet`. A
wrapper inside `cancelSheetView` and its like would go with the sheet, because the owner stops calling them.

Failing tests first, `apps/till/src/widgets/leaving-sheet.test.ts`: kept while moving, then gone; gone at once with
reduced motion; opened again halfway it is drawn fresh and answers its own events; a manager's PIN window drawn
beside the sheet goes at once, not with it; the page disconnected halfway leaves nothing behind. Then one case per
owner, in `till-app-cancel-sheet.test.ts`, `till-app-adjustments.test.ts`, the station move's and the table details'
files: the answer is acted on at once, the sheet leaves after it.

#5773 asks for the PIN inside the Cancel and Discount sheets. If it has landed, the case of a PIN window beside the
sheet goes.

### Task 7 · The till's suites: screens

Run the 30 files of `apps/till/src/screens` that open a sheet (`rg -l "wt-step-sheet|bottom-sheet|wt-row-actions"
apps/till/src/screens -g '*.test.ts'`) and fix what the slide changed. A test that measures a sheet's place waits
for its slide; one that asks whether a menu is closed asks the button's `aria-expanded` or the menu's `open`, through
one helper in `widgets/test-helpers.ts`. Never turn motion off for a whole suite.

### Task 8 · The till's suites: widgets and the app

The same for the 41 files of `widgets` and the 29 `till-app*` files. Commit between the two.

### Task 9 · The other packages

The whole of `packages/ui`, then `pnpm --filter @waitron/ui mutation` (floor 90); the `packages/workforce` and
`packages/venue-service` files that use `wt-dialog` or `wt-row-actions` (25); the dashboard's that use
`wt-row-actions`.

### Task 10 · Docs

`docs/developers/design-system.md:200-206` (the two overlays), `:350` and `:584` (the rising sheet);
`docs/developers/shared-pieces.md:84-91`, with the two new pieces. Backlog A1975: record the later answers in the
table above and drop the points built or superseded.

### Task 11 · Pictures

One script, so a retake costs one command. The list is below.

**Test checks known to change, and why**

- `wt-step-sheet.test.ts:2327` and `wt-row-actions.test.ts:411` and its long-menu case (~1791): the layer's
  colour is the dark layer; it becomes the veil on `::before`.
- `wt-full-screen-panel.test.ts`, "rises from below on first draw" and "rises again each time": 23 px becomes
  the panel's height.
- `till-table-order-screen.menu-sheet.test.ts:187`: the Menu's layer colour.
- Tests that read `:popover-open` as false straight after closing: 55 lines in the two components' test files and
  27 in fifteen till files (`rg -n "popover-open.*toBe\(false\)"`). A leaving sheet still matches it.
- Till tests that expect Cancel, Discount, Cancel an extra, Move to another station or Table details to be gone in
  the same update: the sheet is closed at once but taken out after its slide.

**Pictures.** At 390: ☰ closed, halfway, open (m3d–m3f); the bill's ⋮ closed, halfway, open (m3a–m3c); a step
opened from ⋮; Cancel; the phone's Menu. At 1024: ☰, Cancel with only the order column frosted, the Key,
Seated today. Both languages and both themes. ☰ and ⋮ with reduced motion, 30 ms after opening and after
closing. One ⋮ with reduced transparency. Halfway stills by pausing the sheet's animations at 75 ms.

The bill's ⋮ at 1024 with only its column frosted (m3b, m3c) is taken at whichever of PR 1 and #5794 lands second:
that menu opens inside the order column only with #5794. PR 1 does not wait for it.

**Design rule change:** lines (full words in NOTES-menus.md, "Design rule changes")

- `Design rule change: Pop-ups, sheets and dialogs — a till sheet is white with its top shadow and a grey
  border down its sides and over its top; the screen behind it is frosted, or under reduced transparency the
  denser veil with no blur. Replaces "scrim".`
- `Design rule change: Shadow Vocabulary, Scrim — dims the page behind a modal only; behind a till sheet the
  page is frosted.`
- `Design rule change: Motion — a sheet slides in from the bottom edge, or ☰'s out of the bar, over
  --wt-duration-move with ease-out, and back with ease-in; the frost fades with it; with reduced motion both
  appear and go at once. A sheet that is a dialog slides in and goes at once.` The last sentence is open question 1's;
  open question 2 adds the panels beside a button. PR 1a's line covers the slide in only; PR 1b's adds the rest.
- Each pull request's lines also name the entry of DESIGN.md's "Current drawings" they replace: for PR 1, the sheets'
  look in `m2b`, `m2e` and `m3a`–`m3f`.

**Review weight.** No risk trigger: light path. It changes a piece every till screen uses, so the run-it seat
gets the list of sheets above and tries opening, closing, reopening mid-slide and tapping through.

**Estimate.** About 200 product lines: the look and the slide ~75, closing after the slide in the shared pieces ~70,
the four owners ~50. About 400 lines of tests, and up to a hundred till test files to run, of which about twenty
need a change.

---

## PR 2 · ☰ says what it holds, and no mode strip (~170 product lines)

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
guides. Set `--wt-menu-row-label-size` to 14 and the 48 px row for the till only, at the till app's root: the
dashboard reads the same setting, and the type scale is the till's.

**That setting also sizes things that are not menu rows.** Every reader
(`rg -n "menu-row-label-size" apps packages`), and its size on the till after this PR by the scale in NOTES-start.md:

| Reader | What it draws | Size on the till |
| --- | --- | --- |
| `packages/ui/src/components/wt-menu-row.ts:45`; `floor-menu-layers.ts:33`, `:69` | Menu rows (not the Key's rows, which set their own size since A1974 PR 2) | 14 |
| `table-bill-controls.ts:294`, `:316` | The rows that choose a bill | 14 |
| `packages/ui/src/components/wt-answer-row.ts:61`; `wt-choice-tile.ts:78` | A sheet's answers; a receipt's row choices | 14 |
| `packages/ui/src/components/wt-step-sheet.ts:261` | A sheet's question | 14 |
| `table-order-layout.ts:90` | The order screen's back word | 14 |
| `find-bill-sheets.ts:72`; `bill-note-menu.ts:30`; `order-kitchen-note.ts:104`; `table-party-menu.ts:228` (#5794 moves it to `table-party-actions.ts:155`) | A centred row; the note shown at a row's end | 14 |
| `floor-job-list.ts:503` | "8 tables free", a station's heading | 14 |
| `floor-job-list.ts:583`, `:588` | A table's name heading its row, and the transfer icon beside it | **16, held**, unless A1974 PR 3 already has |
| `till-clock-in-screen.ts:130` | The greeting's buttons (p3) | **16, held** |
| `floor-table-menu.ts:213`, `:227` | The full-width buttons on a table's sheets | **16, held** |
| `packages/workforce/src/hours-ui/correction-dialog-styles.ts:152` | Save in Fix my hours | **16, held** |
| `packages/workforce/src/hours-ui/attendance-questions.ts:80`, `:90` | Check your times: its lines and its buttons | **16, held**; lane O's A1979 redraws them |
| `guest-tip-steps.ts:57` | Bill and Tip on the screen the guest reads; no frame changes it | **16, held** |
| `table-party-menu.ts:188` | The order screen's title | **18**, its own title size; gone once #5794 lands |

The readers set to 14 follow the setting, since the ones that average it with 14 px come to 14 too. The held ones
move to a size of their own in `packages/ui-core/src/tokens/structure.css`, beside line 51, so a later change to
menu rows cannot reach them. Checks on the till: one per held reader (`till-clock-in-screen.test.ts:43`,
`guest-bill.test.ts:1179` and `packages/workforce/src/hours-ui/attendance-questions.test.ts:82` pin 16 today; add
the floor list's name, the table sheet's buttons and Fix my hours' Save), drawn inside the till app's root, where
the new size applies.

**Words.** "Find a bill or receipt" / "Buscar cuenta o ticket"; "Cash" / "Efectivo"; "Department transfers" /
"Traspasos entre departamentos"; "Your time" / "Tu jornada". Catalan, Valencian and Galician for lane H
(#5799 is open on the Find a bill words). Spanish `floor.menu_seated_at` becomes "desde las {time}" (m2e), and "desde
la 1:17" at one o'clock, as `attendanceHourArticle` already makes the clock's lines; English and Catalan stay.
Remove the keys left unused (the `floor.*_subtitle` group, `floor.menu_bills_cash`, `floor.menu_device_subtitle`,
`floor.incoming_transfers`, `floor.no_transfers`, `mode.live`). Guides: "Bills and cash" at `apps/server/src/guide/en/table-service.md:307` and `:1367`, and
their Spanish pair.

**Current design.** `m1a`–`m1h`, `p1b`, `p1c`; NOTES-menus "The ☰ menu: what decides each row". Owner, 9 Dec
21:50, Department transfers with nothing waiting: "Leave it off (Recommended)"; 10 Dec 15:59, "Build it as
drawn". Sets aside the second lines and "Bills and cash" of the 1 Dec two-layer menu, whose two layers stay.

**Pieces used.** `wt-menu-row`; `wt-initials`; `wt-button` through `floorShiftActions`; `wt-count-badge`;
`wt-lozenge` for the badge; `till-floor-menu-layers` for the steps. No new piece.

**Test checks known to change, and why.** Till tests that pin 16 px on a menu row; `till-app-mode-strip.test.ts`
and "keeps the Live label without a Demo bar" in `till-app.test.ts` (the owner's rule replaces them); the strip in
`till-counter-screen.wide.test.ts`, `till-counter-screen.phone-edge.test.ts` and
`till-app-counter-adjustments.test.ts`; `till-app.clock.test.ts`, `till-shell.device-zones.test.ts` and
`till-shell.counter-cleanup.test.ts` (second lines and groups).

**Pictures.** `m1a`–`m1h`, the PIN screen's badge, and one of each held reader (the greeting, Check your times, Fix
my hours, a table's sheet, the guest's tip) at 390 and 1024; both languages and themes.

**Design rule change** (replaces Current drawings' "Floor ☰ menu and zone sheet", the 1 Dec two-layer menu, with
`m1a`–`m1h`): the ☰ order; the Demo and Preparation badge and no mode strip (NOTES-menus, NOTES-start).
**Review weight.** Light path.

---

## PR 3 · No shortcut band; a pencil on the table (~95 added, ~200 removed)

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
- Spanish floor jobs as infinitives (`strings.ts:4472-4494`): "Recoger la mesa", "Recoger los platos listos",
  "Recoger en {station}", "Mover la mesa", "Agotado: avisar a la mesa", and the short forms on the map and the bar,
  "Recoger" and "Avisar". A1974's plan and #5792 leave these words alone. "Pregunta en cocina" and its two fellows go
  with A1974 PR 2; if it has not landed, they become "Preguntar…" here.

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
through the band); `floor-look.test.ts` (Not sent's words inside a table); till tests that read the Spanish jobs.

**Pictures.** `f1`, `f2`, `f3` at 390 and 1024; a joined table, a small round table and an allergy table with a
pencil; a table under the Key's corner; the wide handheld's bar. Both languages and themes.

**Design rule change** (replaces Current drawings' "Floor, phone" frames with `f1`–`f5`): no shortcut band; the corner pencil; the Key clear of the pencil; "Other jobs" never
alone; Find a bill's title; Spanish floor jobs are infinitives.

**Review weight.** Light path. The run-it seat tries every way back listed above on a handheld.

---

## PR 4 · An order somebody is taking is not "not sent" (~40 product lines)

**16 December 2026, watcher at 16:07.** Include the pencil on a turned table and an uneven
join here. Anchor it to a real table corner, keeping it on the top point of a diamond.

**Scope.** While somebody else is taking an order, its table shows no pencil, no blue and no Not sent row or icon:
it shows its next state, "Seated, nothing needed" at least, never Free. With several bills the table counts as not
sent while one unsent order is being taken by nobody. Left unsent, all of it comes back.

**How the till knows: the last save.** The box already sends when each unsent order was last saved
(`UnsentDraft.savedAt`, `apps/server/src/order-drafts.ts:278`, read into the floor at
`apps/till/src/api/floor-api.ts:117`), and a till saves 0.4 seconds after each change
(`apps/till/src/state/draft-sync.ts:51`). So another person's order counts as being taken for a minute after its last
save. Your own never does: if you are looking at the floor, you have left it. Nothing changes on the box: no route,
no new field, no repeated message.

It is wrong in two ways, each for a short time: somebody who holds an order open without changing it for over a
minute gets the pencil early; somebody who leaves an order unsent gets it up to a minute late. A till whose clock
is wrong against the box's is out by that much more, as its "Late 12 min" already is.

**The other way, not planned** (open question 8): the till tells the box while an order is on its screen and repeats
it, and the box keeps that in memory and adds one yes or no to each unsent order. It would be right while somebody
thinks, and right within seconds of them leaving. It costs a new route with its permission and zone checks, a message
from every till every 15 seconds, a new field between box and till, about 130 lines and the full review.

**Order of work.** `apps/till/src/state/table-precedence.test.ts` first: another person's order 59 and 61 seconds
after its save; your own; one of two orders being taken; a table whose only job is Not sent. Then
`table-precedence.ts:47`, with the signed-in person passed in, and the pencil from the same answer. The floor screen
does not know who is signed in; it and `till-app.ts` are near their limits, so pass it in place. Then
`#watchReminders` (`till-floor-screen.ts:469`) must wake when the minute ends: the floor's read every 15 seconds
redraws nothing when the tables have not changed (`apps/till/src/state/floor-read.ts:285-290`), so without this the
pencil would not come back on a quiet floor. A test with a fake clock and no new read proves it. The other readers
of unsent orders (paying, joining, a table's own sheet) keep counting every one.

**Current design.** `f1b`. Owner, 9 Dec 21:50: "any unsent order, but not while somebody has that order open (ie not
while they are taking the order)"; the blue and the row were part of the question answered 10 Dec 15:59, "Build it
as drawn (Recommended)". No mark says somebody is in an order.

**Pieces used.** PR 3's pencil; nothing new is drawn.

**Test checks known to change, and why.** None known: the fixtures give fixed, past dates for an order's last save,
so those orders count as left. Run the files that set a clock and give a table an unsent order, since theirs may be
within the minute.

**Pictures.** `f1b` at 390 and 1024: while the order is being taken, and after the minute.

**Design rule change:** the rule of an open order (NOTES-floor), worded as a minute after the last change.
**Review weight.** Light path: the till only, no contract, no right and no money.

---

## PR 5 · Your name, your PIN, the device and the greeting (~180 product lines)

**Scope.** On paired tills keep the centred device name, two columns of cards with initials and
Someone else… from s1 (11 Dec). On unpaired tills use p0’s 18 px heading and 14 px rows edge to edge.
Both have one ☰ at the top right (watcher, 17 Dec 00:19). That
☰ (p0b): Language, Theme, Report a problem, About Waitron and, only where the box allows it, Choose another
device. On the PIN screen keep "Not {name}?" and Log in below Forgot PIN? where recovery is available.
Keep Back on the recovery code step. No ☰ or corner of buttons on the PIN screen. Clear at 14. Device chooser (p2): one 18 px heading with the same ☰ at the top right (without Choose
another device, which this screen is), rows grouped Point of Sale and Station screens, a tap uses the device, a
quiet Pair another device. Greeting (p3): "Hello, Marta" at 18, today's shift, Clock in the only teal, and one plain
16 px button under it: **Not now**, or **I'm not working** for someone Waitron knows is clocked out. That second
answer is A1979's (lane O, its P6), which changes what the box records; PR 5 only draws whichever button is there.
Whoever lands second rebases and keeps both. Every notice these screens show today stays, as does the venue's
logo, which the frames do not draw.

**Order of work.** `till-lock-screen.test.ts`, `till-device-chooser.test.ts` and `till-clock-in-screen.test.ts`
first, with their a11y files; the This device rows shared from `till-shell-menus.ts`; then each screen. If the
diff passes about 200 lines, the device chooser (a demo or development box only) goes in its own PR.

**Current design.** The owner approved `p0`–`p3` on 10 Dec at 15:59. For PIN navigation, the 11 Dec
drawings `s4` and `s5` in DESIGN.md, “PIN and approval steps”, supersede the back arrow in `p1a`–`p1c`
(watcher, 17 Dec 00:15). Keep the 11 Dec `h8` choice of clock actions under `p3`’s greeting.

**Pieces used.** `wt-menu-row`, `wt-icon-button`, `wt-row-actions bottom-sheet`, `wt-language-chooser` and the theme
choices as ☰ has them, `wt-lozenge`, `till-numeric-pad`, `wt-button`, `wt-foot-button-bar`. The group labels use
`menuSheetSectionHeadingStyles`; no piece draws a label over a till list (NOTES-start gives the search).

**Test checks known to change, and why.** The greeting drops the initials and repeated status.
Check the new menu on these screens and in `till-app` tests that press them or the corner's language and theme buttons.

**Pictures.** Every p frame at 390 and 1024, both languages and themes; a list of 30 names; the PIN screen with a
refusal and with each notice; no box answering; the greeting on a break (Not now) and, once A1979 P6 has landed,
clocked out (I'm not working).

**Design rule change.** The menu before sign-in, the device chooser and the greeting. **Review weight.** These are
sign-in screens: full ceremony, though no request changes.

---

## PR 6 · The rest of the text sizes (~80 product lines)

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
| Find a bill: the search's hint (15) | `apps/till/src/screens/till-find-bill-screen.ts:94` | 14 |
| Find a bill: the table or name heading a row, and its amount (14; f2 draws 16) | `apps/till/src/screens/find-bill-row.ts`, `.place` and `.amount` | 16 |
| Find a bill: the strip over the list, its title (15) and the line under it (13); no frame draws it | `apps/till/src/screens/find-bill-sheets.ts:53`, `:58` | 14; 14 |
| "Change to give"; Paid's rows | `apps/till/src/widgets/cash-change-panel.ts:14`; `settlement-document-dialog.ts:44` | 14 |

Find a bill's back word, filter buttons and receipt numbers are already on the scale. Pay's 42, Cash's "To pay"
42, its typed amount and € at 24, the change at 26 and Paid's 30 stay. `packages/ui` pieces here are also used by the dashboard and `packages/workforce`
(`rg -l "wt-foot-button-bar|wt-choice-tile|menu-tile-styles" apps/dashboard packages`): the till sets its size
from its own root and the others keep theirs.

**Order of work.** One test per size in the file that owns it, then the change; then look at names that now wrap
differently, and at #5779's smallest map tables. **Current design.** `t1`, and `compare/pay-sizes-01.png` row B:
owner, 9 Dec 22:00, "B: money kept (Recommended)". **Pieces used.** The ones in the table; no new one.
**Test checks known to change.** Those that pin a size in px in the files above, and layout tests that count
wrapped lines. **Pictures.** Floor, menu, order, seat sheet, Find a bill, Pay, Cash, Paid at 390 and 1024, both languages and
themes. **Design rule change:** the type scale (NOTES-start, replacing Typography's "four sizes").
**Review weight.** Light path.

---

## Open questions

**Answered by the watcher, 12 Dec 00:58** (`~/waitron-campaign-b/questions.md`): PR 1a starts now; 3 yes, with the
rising windows; 4, 5, 6 and 7 as recommended (lane K is told); 8 the minute, with an order left alone for over a minute
shown in PR 4's pictures. 1 goes to the owner with PR 1b's pictures. 2 went with
PR 1a's, and the owner answered on 12 Dec 12:36: "Keep it (Recommended)".

1. **For the owner, with PR 1's pictures: some sheets slide in but go at once when closed.** Those that stop the page
   until you answer (Seated today, Split joined tables, "Has this table paid?", the two discount questions, moving a
   booking or a delivery, the two for an overpaid bill, clocking out, a manager's PIN, a dish's options beside the
   order), and a menu closed by a tap on the bar below it, by Android's Back or by a window opening over it. Every menu and every step of a menu
   slides out otherwise. Recommend: leave these. Sliding the first group out would make the page ignore taps for the
   sixth of a second it takes. **Owner, 13 Dec: those windows' own buttons still close them at once (15:15,
   "agreed"); a menu closed by a tap on the bar slides (15:15, "i think that should slide too"); and
   Escape should fade too (22:31, "i think ESC should make it fade as well"). PR 1b builds both; windows
   that never slid in still go at once, as built.**
2. **For the owner, with PR 1's pictures: wide panels beside their button have no drawing for motion** (the Key and
   Table details at 1024). Recommend: a 16 px move from the button's side with a fade, not a full slide.
3. **Does every till sheet get the frost, or only menus?** The frames draw two menus; the approved rule says "a
   till sheet". Recommend: every `wt-step-sheet`, centred and form ones too, and the phone's Menu; ordinary
   windows keep the dark layer. **Watcher, 12 Dec: yes, and the three rising windows (clocking out, a manager's PIN, a
   dish's options) get the frost too.**
4. **Sizes on the order screen: lane K or here.** A1984's approved boards draw its ⋮ rows at 16 and new dishes'
   prices at 15; the later scale says 14. Recommend: lane K builds its remaining PRs at the new scale and PR 6
   changes only what is left. The watcher tells lane K.
5. **"Other jobs" alone** is A1975's in A1974's plan, but A1974 PR 3 rewrites that list. Recommend: whichever
   lands first does it; it is one condition.
6. **Find a bill's line under its title.** f2 drops "Paid today", which the Today chip already says. With other dates
   the line only repeats the date button, which shows a chosen range in full
   (`packages/ui/src/components/wt-date-range-filter.ts:75`). Its first word is "issued" in place of "paid" only when
   the Kind filter is on "Correction or credit" (`till-find-bill-screen.ts:616`), and that button then says so; with
   Kind on "Refund" it says "Paid", so it does not tell refunds apart today, and their red badge does. While searching,
   the line says how many were found, which nothing else says and no frame covers. Recommend: drop the line for every
   date and kind, and keep the count while searching.
7. **The venue's Appearance setting sets four text sizes; the scale now has a fifth, 16.** Recommend: 16 follows
   the two sizes beside it, as today's code averages them, and gets no setting of its own.
8. **For the watcher, before PR 4: how the floor knows an order is being taken.** A minute after its last save (as
   planned: no change to the box, at most about a minute out), or a new message from each till (right within
   seconds; about 130 lines, a new route and the full review). Recommend: the minute.

## Where the drawings or answers and the code disagree

- Frames f1, f1b, f3 and m3d put the zone arrows at the map's sides; the code has them beside the dots
  (`floor-zone-paging.ts:211`), which is the owner's later answer.
- NOTES-menus says surface b "needs nothing new beyond moving the veil onto the sheet layer". Three more places
  have their own dark layer: `wt-dialog.ts:114`, `table-menu-sheet.ts:57-60` and a sheet over the order column,
  where today's layer covers the whole window (`menu-sheet-styles.ts:19`) until #5794 clips it.
- The backlog says a change in the shared sheet reaches every menu. Opening does; closing does not for the four
  sheets their owner takes out of the page while they are open (Task 6), nor for those that are dialogs.
- `structure.css:177` and `design-system.md:200-206` say sheets keep the dark layer; the owner's choice replaces
  both.
- NOTES-menus draws Clock in as a button; the code draws it as a row (`till-shell-menus.ts:138-141`).
- NOTES-floor calls the Key "on its branch"; it is on main (#5688), and it measures table shapes, not badges.
- The frames draw no venue logo on the names and PIN screens; the code draws one where the venue has it
  (`till-lock-screen.ts`, `#renderLogo`). It stays.
- On the till form factor there is no band to remove (`till-app.ts:7476`), so PR 3 gives tills only the pencil
  and the way back.
