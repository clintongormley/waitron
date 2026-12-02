# Till redesign, order screen PR 12: the menu and the order side by side

**Status: cleared by the watcher on 2026-11-30 at 02:57, with the default answer to all eight open questions; a fresh read's findings applied.** Lane C, item
TILL-REDESIGN-ORDER-MENU. PR 12 of the [split](2026-11-26-till-handheld-redesign-pass-1.md): “See
menu and ticket side by side from about 800 px. Keep tiles and foot above a real tablet's keyboard
(A1563), with actions in the order column.” Design: [§8](../specs/2026-11-26-till-handheld-redesign-design.md#8-the-till-the-same-pieces-side-by-side),
§4, §5, §14.1, §14.4 “The till”. It builds on 9a (#4703, not landed, head `caaa5e4901`), 10b
(#4631), 11a (#4676) and 11b (#4713). Line numbers are main at `6508ce57f9` unless a PR is named.
It is cut into **12a**, **12b** and **12c**, each landing on its own.

**What a waiter gets.** On a till or a tablet, an open table shows the menu on the left and the
order on the right, each scrolling on its own. The order column keeps the table's name and the bill
at its top and Pay and Send at its foot, whatever is scrolled. A dish's options open in the order
column, not over the menu. When the tablet's own keyboard comes up for a search, the results and
Pay and Send stay in the part of the screen the keyboard leaves.

## The frames (`~/waitron-campaign-shared/mockups/2026-11-26-till-handheld-redesign/html/`)

Built from `m` (landscape tablet, 1180 × 820) and `s` 1 and 2 (upright, 820 × 1180). **Never built
from:** their tabs across the top (§14.1: a till's bar is `ai`'s, at the bottom), or `s` 2's
search rows (§5 and §8 say tiles).

- **Two columns**, `m` `.body{display:flex}`: the menu `.menu{flex:1; padding:12px 8px 0 12px}`,
  the order `.order{width:420px; background:surface; border-left:1px solid border}`; upright, `s`
  `.portrait .order{width:400px}`. The order column meets the window's right and bottom edges, and
  each column scrolls on its own (`.scroll`).
- **Order column, top**: `m` `.ohead` (padding 6 / 8; name 18 bold with `chevron-down`, “3 guests ·
  Garcia” 13 muted) and `.billdd` (padding 8 / 12; bill box 44 tall, ⋮ 44 square). No title, no
  status pin. **Rows** under them on the page colour.
- **Order column, foot**: `m` `.odock` (padding 10 / 12 / 14, gap 8, a line above), `.odock .btn
  {height:56px}`: Pay outlined, Send teal, no Menu.
- **Menu column**: 10a's search, path and tiles; `m` `.tiles5` five across at 1180, `s` three
  upright, 84 tall, gap 10.
- **Keyboard**, `s` 2: `.kb{height:330px}` across the whole width; both columns end above it and the
  tab bar stays above them.
- **Dish options**: no wide frame. §8: “Pay and every action open in the order's column, not over
  the menu”, and `m`'s caption says the same. So `f` 1's panel docks in the order column (Q4).

## What the till does today

- **Two ways to open a table.** A till opens it as a screen pushed over the floor (the shell's
  `.drill` area, `till-app.ts:5729–5731`). A handheld, `phone-portrait` or `tablet-landscape`, opens
  it as its `order` tab (`built-in-screens.ts:7–8`), passing `embedded` (`#embeddedOrderBody`,
  `till-app.ts:23671`). Embedded, the screen draws no title and no **Back to floor**
  (`till-table-order-screen.ts:3152`, `:3206`), and the 10b sheet is placed against the shell's tab
  area, which stops at the page's padding, instead of reaching the window's edges
  (`table-menu-sheet.ts:9–11`, `:31–34`). **The owner's Pixel tablet is set up as a till:** A1565
  saw its order panel squeezed “on the Counter and on a table's order” (`docs/backlog/till.md:717–719`),
  and only a till has Counter (`built-in-screens.ts:6`; handheld Counter waits for 9b).
- **Where it switches.** `DRAFT_SIDE_BY_SIDE_MIN_WIDTH = 720` (`:305`), measured on a line across the
  screen (`.width-probe`, `:1997–2002`), inside the 24 px page padding (`till-shell.ts:461–467`,
  `index.html:27`). Computed, not run: a 768 px window. A1624-1's pictures agree: at 1280 × 800
  and 844 × 390 the search box starts at x 40.
- **Layout.** A head spans both columns. It holds the title “Table order”, the table's name, the
  status pin, the bill box and ⋮, the dining choice, **Back to floor**, the notices and the
  allergy heading (`:3150–3166`). `.screen-head` is already `display: contents` (`:800–802`), so its
  items are laid out by the screen. Under it the menu takes 3 shares and the order 2
  (`table-order-layout.ts:24–41`). Everything scrolls together in one scroller. At this width the
  10b sheet is a plain column (`table-menu-sheet.ts:155–190`). The period line stays above the menu
  (`:3239`; the watcher kept it on wide, 2026-11-29 03:15).
- **Panels already docked** (14a–d): `orderPaneInset` (the order pane's left edge, `:1488–1491`)
  reaches each panel through `placeOrderPanels` (`table-action-panel-placement.ts:3–18`). A
  full-screen `wt-dialog` then starts there (`wt-dialog.ts:108–111`). Pay is not docked
  (`till-app.ts:20909`); 15b docks it. Dish options are not docked either:
  `dish-options-panel.ts:152–158` passes no inset, and 11b's `01-row-options-1280x800` picture
  shows the panel over the menu.
- **Keyboard.** `main.ts:43` is the only caller of `watchKeyboardInsets` (`state/keyboard-inset.ts:40`).
  It writes `--wt-keyboard-inset` and `--wt-keyboard-top` on the page's root. A newly focused field
  scrolls to `"nearest"` inside an open window (`:64`), and otherwise to the top of what shows
  (`"start"`, `:68`).

**Measured** with throwaway browser tests in the real `till-shell` as a till, none committed:

- **Main, keyboard.** At 1280 × 640 with one Beer, the real `watchKeyboardInsets` was fed a fake
  visible area 256 tall, as `keyboard-inset.layout.test.ts:27–63` does for the Pixel tablet. Then
  search was focused and “b” typed. The page scrolled 231 and a tile row showed at 137–221, but
  **Send all (275–337) and Pay (530–574) were under the keyboard**.
- **9a's head** (a detached worktree at `caaa5e4901`, page padding 24, then removed):
  - At 1280 × 800 with one dish, the foot's bottom was 800, the window's. 9a's
    `margin-block-start: auto` works there.
  - With 12 dishes scrolled to the last, **the table's name was at y −116, off the screen**, and
    the menu had scrolled away with it (scroll 219).
  - At 844 × 390 with one dish, **its row (176–220) lay partly under the 166-tall dock** (top 200).
  - Upright at 420 wide, the head ran 146 tall from the title to the bill box. In a 420 column at
    844 × 390 (345 under the shell's header), the head without its title (about 120) and the dock
    (166) leave about 59: one row at a time, with the pane's own heading above it.

## The change

**12a. Two columns for the table order** (needs 9a landed).

1. **New `apps/till/src/screens/order-columns.ts`** holds the wide styles, which 12c reuses for
   Counter. At wide, `.screen` becomes a grid of two columns: the menu, then the order column at
   `--order-column-width`. That is a property local to this file: 420px, or 400px under
   `@media (orientation: portrait)`. `structure.css` has no `@media` block, and the chrome guard
   does not read pixel sizes (`scripts/no-hardcoded-chrome-views.test.ts:14`). `.layout` and
   `.ordering` take no box of their own (`display: contents`), so the elements stay the same when
   the width crosses (`table-menu-sheet.ts:141–143`). The menu spans every row
   (`grid-row: 1 / -1`). The head's items stack at the top of the order column. Under them sits
   the order pane, which scrolls on its own, and then 9a's dock. The menu's body scrolls on its
   own, where today it is `overflow: visible` (`table-menu-sheet.ts:45–47`).
2. **Placement.** On a till the grid sits against the edges of the `.drill` area, as the 10b sheet
   does (`table-menu-sheet.ts:11–17`), so the order column meets the window's right and bottom. On
   a handheld it takes the sheet's embedded placement (`:31–34`), reaching the page's padding.
3. **The head** keeps its look, except two things `m` drops: the “Table order” title is not drawn
   at wide (the handheld path already draws none), and nor is the status pin (Q5). The pin's
   once-per-party flash notice (`widgets/table-status.ts:146`) stays. (2026-11-30, watcher 12:57:
   the status pin stays, at the end of the name line, as frame m draws it; later fixes changed where
   the order opens and pinned a printing problem, see `docs/developers/design-system.md`, "The table
   order side by side".)
4. **The foot.** 9a's `.order-dock.beside`, its 2/5 width and the 3:2 shares leave
   `table-order-layout.ts`. At wide the foot's buttons are 56 tall, as `m` draws them
   (`--wt-foot-action-height: var(--wt-field-height)`, which is 56, `structure.css:40`). Its
   padding is `--wt-space-3`. The dock is now under the pane, not over it, so `--order-dock-size`
   is 0 at wide. A revealed row then stops `--wt-space-2` above the pane's bottom instead of a
   dock's height higher. 9a's `order-dock-resized` still lifts the bottom messages.
5. **The switch** stays at 720 of the screen (Q2). The bill list's `bottomSheet: !this.wide`
   (`:6900`) already follows it.
6. **File sizes.** The screen is 7,470 of 7,500 on main, and 9a leaves it at no more than 7,451.
   12a adds about 6 lines there: the class switch, the attribute that hides the pin, and no title
   at wide. **`till-app.ts` gets no line.** If one turns out to be needed, the two copies of the
   screen's property list move first into one function in a new `till-app-table-order.ts`. The
   copies are `#embeddedOrderBody`, `:23673–23762`, and the till's, `:23910–23998`.

**12b. Above the keyboard, and dish options in the column** (needs 12a).

As built (2026-12-01, after `finish-branch`'s review): no `keyboard-up` mark; a field in the held grid
goes to the top of its column as the keyboard opens, then `nearest`; the guides gained no sentence.
Step 8 (dish options in the column) was built, then dropped when rebasing onto A1763 (#4886): the
watcher chose main's sheet for dish options (2026-12-01 18:33). The table order then passes its
order column's edges to its menu, its weighing keypad and its New order rows, and Counter to its
menu, so that sheet rises over the order column on a wide screen. After lane P's first
picture review, while the keyboard holds the grid the order shows the dish added last (`lastDish`)
whole above the dock, the order's head scrolling with the rows where the room under it cannot hold
that row whole, a row too tall even then showing from its top, and the menu's scroll is put back
when the keyboard goes, even after the person scrolled it, if the same menu, section and set menu
are open (watcher, 2026-12-01). Rebased onto A1707 (#4829, 2026-12-01), which gave the order its
own top bar and took the shell's header off it: the bar stays fixed and is counted in that room,
the head is the table's warning band (A1771-H), the bill controls, a printing problem and a recorded allergy, and the columns stay
under a staff notice, the one thing the shell still draws above the order, whatever shows (Q3's
covering went with the shell's header).

7. **Keyboard.** `watchKeyboardInsets` also sends a `wt-keyboard` event on `window` whenever the
   keyboard comes or goes, about 3 lines. The screen listens and marks itself `keyboard-up`. While it
   is marked, the grid is `position: fixed` to the part the keyboard leaves (top
   `--wt-keyboard-top`, bottom `--wt-keyboard-inset`), as a full-screen window is
   (`wt-dialog.ts:108–111`). It covers the shell's header only when less than 480 px shows (Q3).
   On the Pixel tablet in landscape 256 show, and upright with `s` 2's keyboard about 950.
   `inOpenSurface` (`keyboard-inset.ts:82`) counts the fixed grid. A field there therefore scrolls
   only within its column and never moves the page, which would carry the columns away. The test
   checks where they land, because a box above the screen could still capture `position: fixed`.
8. **Dish options dock.** `renderDishOptionsPanel` takes `panelInset` for its `wt-dialog`. The screen
   tags `till-menu-browser` (`:3076`) and `till-basket` (`:4450`) `data-order-panel`, which
   `placeOrderPanels` already fills (`table-action-panel-placement.ts:8`, `:17`). They pass it to
   their picker: `menu-browser.ts:969`, and from there to the weighed dish's picker in
   `tender-pay.ts:1015`; and `basket.ts:1095`. Counted additions:
   - `menu-browser.ts` +3 (990 → 993 of its 1,000);
   - `basket.ts` +3 (1,463 of 1,500);
   - `tender-pay.ts`, `modifier-picker.ts` and `dish-options-panel.ts` +2–3 each;
   - the screen about +10, ending near 7,467 of 7,500.

   Nothing has to move out. If `menu-browser.ts` would pass 1,000, its `till-tender-pay` block
   (`:955–966`) moves to `widgets/menu-weigh.ts`. The sent-dish change window is drawn `inline`,
   with no panel of its own (screen `:4064`, `modifier-picker.ts:1035`), so it needs nothing.
   Below the width the inset is 0, so phones keep the full screen. The menu is dimmed beside the
   panel, as beside Guests (`party-guests-dialog.ts:173`).
9. **Backlog.** The A1563 entry (`docs/backlog.md:654`) gains the wide order's search for the
   owner's tablet check. A1565 (`docs/backlog/till.md:717`) is updated with 12a's 1280 × 640 count of
   visible rows.

**12c. Counter side by side** (needs 9b, which has no plan yet, and 12b): Counter reuses
`order-columns.ts` with 9b's ticket and foot, with “Counter · Downstairs bar” in the name's place
(§8). It is planned in detail once 9b's plan exists.

**What 15b needs from 12a**, Pay in the column (not built here): `orderPaneInset` as the column's
left edge, a fixed column width, and the test helper `inWideShell()`. 15b then gives Pay the inset
at `till-app.ts:20909`.

**Kept.** The narrow screen; Counter until 12c; the period line; tile columns (Q7); 14a–d's
docking; every request, total and permission.

## Tests

New `screens/till-table-order-screen.wide.test.ts`. Its `inWideShell()` (in
`till-table-order-screen.test-helpers.ts`) mounts the real `till-shell` with 24 px page padding,
once as a `till` and once as a `tablet-landscape` handheld, embedded. **Failing first**, on both
device kinds unless named:

- **12a.**
  - **Column width**: 420 at 1280 × 800 and 400 at 800 × 1280. On a till its right and bottom
    edges are the window's; on a handheld, the page padding's.
  - **The head stays in view**: with 12 dishes scrolled to the last, the table's name and the bill
    box stay inside the column's top and the menu's search stays where it was. On 9a's head the
    name was at y −116.
  - **The last row clears the foot**: a revealed last row's bottom is `--wt-space-2` above the
    pane's bottom. On 9a's head, at 844 × 390, the one dish lay 20 px under the dock.
  - **No title or pin at wide**; the flash notice still shows.
  - **Foot buttons** are 56 tall at wide and 52 narrow.
  - **Where it switches**: at a 767 window the sheet, at 768 two columns. This passes today and
    is kept as a guard.
- **12b.**
  - **Keyboard, landscape** (the fake visible area fed to the real `watchKeyboardInsets`): at 1280 ×
    640 with 256 showing, Send's bottom is at most 256, and the point at its centre is Send
    (`elementFromPoint`). After typing in search, the field and one whole row of result tiles lie
    in what shows, and the page does not scroll. Today's figures above are the failing case.
  - **Keyboard, upright**: at 800 × 1280 with a 330 keyboard, the shell's header stays visible.
  - **When the keyboard goes**, the columns come back under the header.
  - **Dish options**: at 1280 × 800 the panel's left is the column's and its width 420. At 390 it is
    full width. A row's **Options** (11b) docks too.
- **Guards that pass today**, kept so 12a cannot break them:
  - at 1280 × 800, 800 × 1280 and 844 × 390 the point at the centre of Pay and of Send is that
    button;
  - crossing 768 ↔ 767 keeps the same menu browser element and its open section;
  - `orderPaneInset` equals the column's left, and Guests opens over the column only.
- **Changed checks**, each listed in its PR with `file:line`, before and after. 34 of the table
  screen's test files measure positions at wide sizes. Seven read the scroller the two columns
  shared: `menu-sheet` (15 reads), `view-switch` (9), `open-row` (8), `kitchen-note` (8),
  `sent-open-reveal` (7), `drag` (2) and `split-table` (1). 9a's “side by side at %i × %i, the dock
  lies under the order column” in `order-foot.test.ts` changes too. That puts the estimate at about
  −80–150 lines. A run on main cannot say which checks 12a breaks, so none was run for this.

## Strings, guides, docs

No new strings. `table-service.md` (English `:628–629`) says “On a screen 720 px wide or more, such as
a tablet's”, which counts the screen, not the window. 12a rewrites it in English and Spanish around
the order column, and 12b adds dish options beside the menu. `design-system.md`'s side-by-side
paragraph (`:1370–1407`) gets the two columns and the keyboard rule.

## Size, review, pictures

Changed lines, production / tests / test support, added and removed apart:

- **12a**: +150–200 and −60–90 / +300–380 and −80–150 / +40–60. About 3 hours.
- **12b**: +70–110 / +200–260 / +10–20. About 2.5 hours.
- **12c**: about +60–100 / +150–200 / +10, settled after 9b. About 2 hours.

No risk trigger: no request, total, VAT rule, permission or stored data changes. Review is
`finish-branch`'s Codex run-it seat, given these risks:

- the two device kinds' placement;
- focus and scroll when the width crosses;
- the docked panels' left edge;
- the fixed grid on a real shell, and the page not scrolling on focus;
- closing a docked panel that has changes.

Pictures go to the watcher, lane P, then the owner. They are 1280 × 800, 800 × 1280 and 844 × 390,
light and dark, English and Spanish, as a till and as a handheld tablet, beside `m` and `s`, and are
never committed. **12a:** a table with sent and new dishes; a long order scrolled; Guests docked.
**12b:** dish options docked; a search with the keyboard drawn in as 11a's pictures did. The owner
checks the real keyboard on the Pixel tablet. **Differences to list:**

- the shell's header above the columns (lane F's 5j decides a till's chrome in an order);
- the head's look;
- six tile columns at 1280, where `m` draws five;
- the tile gap of 12 against 10;
- the period line;
- the order column at 844 × 390 showing about one row.

## Collisions (whoever lands second rebases)

- **#4703** (9a): 12a builds on it and removes its `.beside` box.
- **A1624-1 and A1624-2**: the menu box heads the menu column. A1624-2's cover measures that column
  and closes on its scroller, which its step 7 already expects.
- **9b**: comes before 12c.
- **Lane D 13a/13b**: the head.
- **Lane F 5j**: the till's chrome in an order.
- **15b**: docks Pay.

## Questions for the watcher (defaults in brackets)

1. **The cut.** [12a and 12b for the table order, needing only 9a, 10 and 11; 12c for Counter after
   9b, which is Counter's work.]
2. **Where it switches.** §8 says about 800; today it is a 768 px window. [Keep it: an older iPad
   upright (768) gets both columns, and no frame draws 768–799.]
3. **The shell's header while the keyboard is up.** On the tablet in landscape only 256 of 640 px
   show (`keyboard-inset.layout.test.ts:27–30`). The header (to about y 116 in A1624-1's 1280 × 800
   picture, read by eye), search and one tile row need about 264. [Cover the header only when less
   than 480 px shows, so upright, as `s` 2 draws, it stays.]
4. **Dish options on wide.** [In the order column, the menu dimmed beside it, as §8 says for every
   action; this ends PR 11's interim full screen.]
5. **The head.** `m` draws no “Table order” title and no status pin. §4's top bar (‹ Floor, name ⌄,
   guests · party) has no PR in the split. [At wide, drop the title and the pin. The pin's flash
   notice stays. Before building, check that what the pin opens is reachable from the table's name;
   if it is not, the pin stays and is listed. The rest keeps today's look until a top-bar PR is
   assigned.]
6. **Column width.** [420, or 400 when the window is taller than wide, as `m` and `s` draw.]
7. **Tile columns.** 10a kept `HOME_GRID_COLUMNS` (`packages/shared/src/menu-document/device-home.ts:173`).
   By its formula, not measured, that gives about six columns at 1280 and three at 800 upright.
   [Keep it, and list it.]
8. **A phone on its side** (844 × 390). Measured above: the column has room for about one row. The narrow
   layout measured at 420 × 390 showed no whole row. [Keep two columns, so the menu stays in view.
   Show the owner the picture.]
