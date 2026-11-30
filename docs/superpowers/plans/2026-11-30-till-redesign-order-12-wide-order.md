# Till redesign, order screen PR 12: the menu and the order side by side

**Status: plan, for the watcher.** Lane C, item TILL-REDESIGN-ORDER-MENU. PR 12 of the
[split](2026-11-26-till-handheld-redesign-pass-1.md): “See menu and ticket side by side from about
800 px. Keep tiles and foot above a real tablet's keyboard (A1563), with actions in the order
column.” Design: [§8 “The till: the same pieces side by side”](../specs/2026-11-26-till-handheld-redesign-design.md#8-the-till-the-same-pieces-side-by-side),
§4, §5, §14.1 and §14.4 “The till”. It builds on 9a (#4703, not landed, read at `caaa5e4901`), 10b
(#4631), 11a (#4676) and 11b (#4713). Line numbers are main at `6508ce57f9` unless a PR is named.
It is cut into **12a**, **12b** and **12c**, each landing on its own.

**What a waiter gets.** On a till or tablet, an open table shows the menu on the left and the order
on the right, each scrolling on its own. The order column holds the table's name, the bill, the
dishes and, at its foot, Pay and Send, always at the bottom of the screen. A dish's options open in
the order column, not over the menu. When the tablet's own keyboard comes up for a search, the
results and the order's Pay and Send stay in the part of the screen the keyboard leaves.

## The frames (`~/waitron-campaign-shared/mockups/2026-11-26-till-handheld-redesign/html/`)

Built from `m` (landscape tablet, 1180 × 820) and `s` 1 and 2 (upright, 820 × 1180). **Never built
from:** `m`'s and `s`'s tabs across the top (§14.1: a till's bar is `ai`'s), or `s` 2's search rows
(§5 and §8 say tiles; PR 10's plan already lists them as never built).

- **Two columns**, `m` `.body{display:flex}`: the menu `.menu{flex:1; padding:12px 8px 0 12px}`
  (`--wt-space-3`, `--wt-space-2`), the order `.order{width:420px; background:surface;
  border-left:1px solid border}`. Upright, `s` `.portrait .order{width:400px}`. The order column
  reaches the window's right and bottom edges. Each column scrolls on its own (`.scroll`).
- **Order column, top**: `m` `.ohead` (padding 6 / 8, a line under it; name 18 bold with
  `chevron-down`, “3 guests · Garcia” 13 muted) and `.billdd` (padding 8 / 12; bill box 44 tall,
  ⋮ 44 square). **Rows** under them on the page colour (`.scroll`, `--wt-color-bg`).
- **Order column, foot**: `m` `.odock` (padding 10 / 12 / 14, gap 8, a line above): Pay outlined and
  Send teal, no Menu (9a's `menu: !wide`). `m` draws the buttons 56 tall; 9a lists the bar's 52.
- **Menu column**: search, path and tiles as 10a built them; `m` `.tiles5` draws five across at
  1180, `s` three upright, 84 tall, gap 10.
- **Keyboard**, `s` 2: `.kb{height:330px}` across the whole width at the bottom; both columns end
  above it, the order's foot included.
- **Dish options** on wide: no frame draws them. §8: “Pay and every action open in the order's
  column, not over the menu”; `m`'s caption: “Pay and every action open in the order column on the
  right rather than covering the menu.” So `f` 1's panel docks in the order column (question 4).

## What the till does today

- **Where it switches.** `DRAFT_SIDE_BY_SIDE_MIN_WIDTH = 720` (`screens/till-table-order-screen.ts:305`),
  measured on a line across the screen (`.width-probe`, `:1997–2002`). The screen sits inside the
  shell's drill box, padded by `--wt-page-padding` (`widgets/till-shell.ts:461–467`), which is 24
  above 40rem (`apps/till/index.html:27`, `:39–42`). So, computed rather than run, the switch falls
  at a 768 px window. The A1624-1 pictures agree (`~/waitron-campaign-c/a1624-1-shots/`): at 1280 ×
  800 and 844 × 390 the search box starts at x 40 (24 page padding plus the screen's own 16,
  `:809`).
- **How it is laid out.** The head spans the whole width above both columns: the “Table order”
  title, the table's name, the status pin, the bill box and ⋮, the dining choice and **Back to
  floor** (`:3150–3166`). Under it the menu takes 3 shares and the order 2
  (`screens/table-order-layout.ts:24–41`). Both scroll together in the drill box (one scroller,
  `till-shell.ts:461–467`). 10b's sheet is drawn as a plain column at this width: no rising, no dim,
  no Last added and no Order foot (`screens/table-menu-sheet.ts:155–190`, the screen `:3231–3243`).
  The period line sits above the menu (`:3239`). The watcher kept it on wide on 2026-11-29 at 03:15
  (PR 10's plan, lines 9–12).
- **9a's foot** (#4703): on wide it is a separate box under the order, as wide as the 2 shares
  (`.order-dock.beside`, its `width: calc(…) * 2 / 5`), `position: sticky; bottom: 0` in the drill
  box (#4703's `table-order-layout.ts`). It has no Menu.
- **Measured.** I ran a throwaway browser test (not committed) in the real `till-shell` at 1280 ×
  640, a till, with one Beer added. It fed the real `watchKeyboardInsets` a fake visible area 256
  tall, as `state/keyboard-inset.layout.test.ts:27–63` does for the owner's Pixel tablet, focused
  search and typed “b”. The harness has no page padding.
  - Without a keyboard: the menu column was 727 wide and the order 505. The order ran to y 805 in a
    640 window, with Pay at 761–805: below the screen until scrolled.
  - With the keyboard: the drill box scrolled 231, search sat at 69–113 and a tile row at 137–221,
    above the keyboard. But **Send all at 275–337 and Pay at 530–574 were under the keyboard.**
    9a's sticky foot would sit at the drill box's bottom, 640, also under it. I read that from
    #4703's CSS; I did not run it.
- **Dish options** open full width at every width. `renderDishOptionsPanel` gives its `wt-dialog`
  no `panelInset` (`widgets/dish-options-panel.ts:152–158`). 11b's `01-row-options-1280x800`
  picture shows it covering the menu.
- **Panels already docked** (14a–d): the screen's `orderPaneInset` (the order pane's left edge,
  `:1488–1491`) is handed to each panel by `placeOrderPanels`
  (`screens/table-action-panel-placement.ts:3–18`). A full-screen `wt-dialog` then starts there
  (`packages/ui/src/components/wt-dialog.ts:108–111`, `:745–749`). Pay is not docked:
  `till-app.ts:20909` passes 0 when the panel is Pay. 15b changes that.
- **Keyboard.** `main.ts:43` runs `watchKeyboardInsets` (`state/keyboard-inset.ts:40`). It writes
  `--wt-keyboard-inset` and `--wt-keyboard-top` on the page's root. On a newly focused field it
  scrolls the field to `"nearest"` inside an open window (`:64`), else to the top of the visible
  part (`"start"`, `:68`). `index.html:17–20` gives the page room below to scroll into.

## The change

**12a. Two columns for the table order** (needs 9a landed; 10b, 11a and 11b have landed).

1. **One rule, new file.** New `apps/till/src/screens/order-columns.ts` exports the wide styles. 12c
   imports them for Counter. At wide, `.screen` becomes a grid of two columns: the menu, then
   `var(--wt-order-column-width)`. `.layout` and `.ordering` become `display: contents`, so the menu
   browser, the order and the head keep their elements when the width crosses. Today's rule says so
   (`table-menu-sheet.ts:141–143`) and a test pins it. Rows in the order column: the head, the
   order pane (`overflow: auto`) and 9a's dock. The menu column scrolls on its own (`::part(body)`
   becomes `overflow: auto`, where today it is `visible`, `table-menu-sheet.ts:45–47`). The grid
   sits against the drill box's padding box, as the 10b sheet does (`table-menu-sheet.ts:11–17`),
   so the order column meets the window's right and bottom edges.
2. **A width token.** `--wt-order-column-width` goes in `packages/ui-core/src/tokens/structure.css`
   beside the keyboard tokens. It is 26.25rem (420, `m`), and 25rem (400, `s`) when the window is
   taller than wide.
3. **The head moves into the order column** as built today, unchanged in look (question 5). A screen
   reader still reads it first. The menu column starts with A1624's box or search.
4. **9a's foot** sits in the column's last row. `.order-dock.beside`, its 2/5 width and the 3:2
   shares leave `table-order-layout.ts`. `--order-dock-size` and the scroll margins stay. They now
   measure against the order pane, which `scrollAreaOf` (`widgets/row-text.ts:63`) finds by itself.
   The screen's reveal helpers (`#revealOpenRowAgain`, `:2065`; `#clearOrderTopOnceDrawn`,
   `:4401`; `#revealPayUnsent`, `:5190`) then scroll the order pane, and a test checks each.
5. **The width rule** stays at 720 of the screen, a 768 px window on a till (question 2). The bill
   list's `bottomSheet: !this.wide` (`:6900`) already follows it, so nothing else moves.
6. **Size.** `till-table-order-screen.ts` is 7,470 of its 7,500 cap; 9a leaves it at no more than
   7,451. 12a adds there only the class switch, about 5 lines, and its CSS goes in the new file.
   **`till-app.ts` gets no line.** If a step turns out to need one, it first moves the two copies
   of the order screen's property list (`#embeddedOrderBody`, `:23673–23762`, and the drill's,
   `:23910–23998`) into one function in a new `apps/till/src/till-app-table-order.ts`.

**12b. Above the keyboard, and dish options in the column** (needs 12a).

7. **The keyboard.** While the device's keyboard is up, the two columns fill exactly the part of
   the window it leaves: `position: fixed`, top `--wt-keyboard-top`, bottom `--wt-keyboard-inset`,
   as a full-screen window already is (`wt-dialog.ts:108–111`). This covers the shell's header
   until the keyboard goes (question 3). `watchKeyboardInsets` gains an optional callback the
   screen uses to set a reflected `keyboard-up`. `inOpenSurface` (`keyboard-inset.ts:82`) also
   counts the fixed order. A field focused there then scrolls only within its own column
   (`"nearest"`) and never moves the page, which would carry the columns off the top. The plan
   does not say that a `position: fixed` child escapes every box above the screen. The test checks
   where the columns land.
8. **Dish options dock** (question 4). `renderDishOptionsPanel` takes `panelInset` and passes it to
   its `wt-dialog`. `till-menu-browser` (screen `:3076`) and `till-basket` (`:4450`) carry
   `data-order-panel` and a `panelInset` property, which `placeOrderPanels` already sets on every
   such element (`table-action-panel-placement.ts:8`, `:17`). They hand it to their picker
   (`menu-browser.ts:969`, `basket.ts:1095`). The sent-dish change window (screen `:4064`) gets it
   the same way. Below the width, `orderPaneInset` is 0, so phones keep the full screen. The menu
   is dimmed behind the panel, as behind Guests (`party-guests-dialog.ts:173`).
9. **Backlog.** The A1563 entry (`docs/backlog.md:654`, the owner's tablet check) gains the wide
   order's search.

**12c. Counter side by side** (needs 9b, which has no plan yet, and 12b). Counter imports
`order-columns.ts` with its own ticket and 9b's foot. Its title reads “Counter · Downstairs bar”
where the table's name goes (§8). It is planned in detail once 9b's plan exists.

**What 15b needs from 12a** (Pay in the column; not built here): `orderPaneInset` returns the
column's left edge; the column has a fixed width; and the test helper `inWideShell()` (below) opens
the table at till sizes. 15b then changes `till-app.ts:20909` to give Pay the inset, and Pay covers
the column from top to foot as the 14a panels do.

**Kept as it is.** The narrow screen (the sheet, 9a's foot with Menu, Last added). Counter until
12c. The period line above the menu. Tile columns (`HOME_GRID_COLUMNS`, question 7). 14a–d's
docking. Every request, total and permission.

## Tests, failing first

New `screens/till-table-order-screen.wide.test.ts`. It uses `inWideShell()` in
`till-table-order-screen.test-helpers.ts`: the real `till-shell` as a till, with
`--wt-page-padding: 24px` on the host so window and screen widths are the till's.

- **12a.**
  - **Where it switches**: at a 768 window two columns, at 767 the sheet. Fails if the rule moves.
  - **Column width**: the order column is 420 wide at 1280 × 800 and 400 at 800 × 1280. Its right
    and bottom edges are the window's.
  - **Head**: the table's name, the bill box and ⋮ are inside the column, above the first row.
  - **Scrolling**: scrolling the menu leaves the order's rows and foot still. A 40-dish order
    scrolls inside its column, and its last row clears the foot.
  - **Foot**: with one dish, the foot's bottom is the window's bottom. Fails on 9a's sticky box,
    which on a short order sits under the content.
  - **Taps**: at 1280 × 800, 800 × 1280 and 844 × 390, the point at the centre of Pay and of Send
    is that button (`elementFromPoint`).
  - **Crossing widths**: going from 768 to 767 and back keeps the same browser element and its open
    section.
  - **Docked panels**: `orderPaneInset` equals the column's left, and Guests opens over the column
    only.
- **12b.**
  - **Keyboard, landscape** (`watchKeyboardInsets` fed a fake visible area, as
    `keyboard-inset.layout.test.ts:27–63`): at 1280 × 640 with 256 visible, Send's bottom is at
    most 256 and the point at its centre is Send. After typing in search, the field and one whole
    row of result tiles lie between the band's top and 256, and `scrollY` stays 0. Today's figures
    above (Send all at 275–337) are the failing case. When the keyboard goes, the columns return
    under the header.
  - **Keyboard, upright**: the same at 800 × 1280 with `s` 2's 330.
  - **Dish options**: at 1280 × 800 a dish's options open with the panel's left at the column's
    left and its width 420. The menu shows dimmed beside it. At 390 the panel is full width. ×
    returns focus. The note's keyboard keeps the panel's foot above it.
  - **Row options**: a row's **Options** (11b) opens docked.
- **Changed test checks**, each listed in its PR with `file:line`, the old check and the new one:
  9a's “side by side at %i × %i, the dock lies under the order column” in
  `till-table-order-screen.order-foot.test.ts` (#4703), and side-by-side cases that scroll the
  drill box rather than a column, such as `till-table-order-screen.view-switch.test.ts:215`
  (“shows browsing's place in the menu side by side when it widens on Order…”).

## Strings, guides, docs

No new strings. `table-service.md`'s “On a screen 720 px wide or more, such as a tablet's”
(English `:628–629`) counts the screen, not the window. 12a rewrites it in English and Spanish as a
till or tablet, with the order column and Pay and Send at its foot. 12b adds that a dish's choices
open beside the menu. `design-system.md`'s side-by-side paragraph (`:1370–1407`) gets the two
columns, the token and the keyboard rule.

## Size, review, pictures

Changed lines, production / tests / test support, added and removed apart:

- **12a**: +140–190 and −60–90 / +280–360 and −40–60 / +30–50. About 3 hours.
- **12b**: +60–100 / +200–260 / +10–20. About 2.5 hours.
- **12c**: about +60–100 / +150–200 / +10. About 2 hours, settled after 9b.

No risk trigger: no request, total, VAT rule, permission or stored data changes. Review is
`finish-branch`'s Codex run-it seat, given these risks:

- 12a: focus and scroll on width crossings, and the docked panels' left edge;
- 12b: the fixed band on a real `till-shell`, a page scroll on focus, and the leave check on × in a
  docked panel.

Pictures go to the watcher, lane P, then the owner. They are 1280 × 800, 800 × 1280 and 844 × 390,
light and dark, English and Spanish, beside `m` and `s`, and are never committed. **12a:** a table
with sent and new dishes; a long order scrolled; Guests docked. **12b:** dish options docked; a
search with the keyboard band drawn as 11a's harness did (`till-order-11a-shots-harness`, picture
05). The owner checks the real keyboard on the Pixel tablet in landscape. **Differences to list:**

- the shell's header above the columns, where `m` draws none (lane F's 5j decides the till's chrome
  in an order);
- the head's look, which is today's (question 5);
- six tile columns at 1280 where `m` draws five at 1180;
- the tile gap of 12, where the frame draws 10;
- the 52 foot buttons, where the frame draws 56;
- the period line.

## Collisions (whoever lands second rebases)

- **#4703** (9a): 12a builds on it and removes its `.beside` box.
- **A1624-1** (`feat/c-a1624-1-menu-box`) and **A1624-2**: the box heads the menu column, and
  A1624-2's cover measures that column and closes on its scroller. A1624-2's step 7 already
  expects “the column's scroller on a till”, which 12a creates.
- **9b**: Counter, so 12c follows it.
- **Lane D 13a/13b**: the head that 12a moves.
- **Lane F 5j**: “open an order across the full width” and the till's bar.
- **15b**: Pay docked in the column.

## Questions for the watcher (defaults in brackets)

1. **The cut.** [12a and 12b for the table order, needing only 9a, 10 and 11; 12c for Counter after
   9b. The split's “Needs 9a–b” is met for the table part without 9b, which is Counter's.]
2. **Where it switches.** “About 800 px” in §8. Today's 720 of the screen is a 768 window on a till.
   [Keep 720. It is about 800, an older iPad upright (768) gets both columns, and no frame draws
   768–799.]
3. **The shell's header while the keyboard is up.** On the owner's tablet in landscape only the top
   256 of 640 px show (`keyboard-inset.layout.test.ts:27–30`). The header (to about y 116 in
   A1624-1's 1280 × 800 picture, read by eye), search and one 84-tall tile row need about 264.
   [The columns cover the header until the keyboard goes. The till's bar is at the bottom in the
   redesign (`ai`), where the keyboard covers it anyway.]
4. **Dish options on wide.** [Docked in the order column, with the menu dimmed beside it, as §8 and
   `m`'s caption say for “every action”. It replaces PR 11's interim full screen.]
5. **The order column's head.** §4's top bar (‹ Floor, name ⌄, guests · party) has no PR in the
   split at either width. [12a moves today's head as it is, the “Table order” title and status pin
   included. The look is listed as a difference until a top-bar PR is assigned.]
6. **Column width.** [420, or 400 when the window is taller than wide, as `m` and `s` draw it, in
   one token.]
7. **Tile columns.** 10a kept `HOME_GRID_COLUMNS`. By its formula
   (`packages/shared/src/menu-document/device-home.ts:173`) that gives about six columns at 1280
   and three at 800 upright; not yet measured. [Keep it; list it.]
8. **Phone on its side** (844 × 390). It stays two columns, as today. [Yes; pictured.]
