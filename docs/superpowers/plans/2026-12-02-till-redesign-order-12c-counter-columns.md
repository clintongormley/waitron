# Till redesign, order screen PR 12c: Counter side by side · PLAN FOR APPROVAL

Lane C, item TILL-REDESIGN-ORDER-MENU. The last part of [PR 12](2026-11-30-till-redesign-order-12-wide-order.md)
(cleared by the watcher 2026-11-30 02:57; 12a #4790 and 12b #4836 landed). Design
[§8](../specs/2026-11-26-till-handheld-redesign-design.md#8-the-till-the-same-pieces-side-by-side):
“A counter sale uses the same screen, with ‘Counter · Downstairs bar’ in place of the table.” Frames
`m` (1180 × 820) and `s` 1 and 2 (upright, with the keyboard), as for 12a and 12b. Its needs are
on main: 9b (#4800, #4812) and 12b. Line numbers are main at `277d283420`.

**What staff get.** On a till or a tablet, a Counter sale shows the menu on the left and the order
in a 420 px column on the right (400 upright) that meets the window's right and bottom edges, with
Pay and Send 56 px tall at its foot, as a table's order does since 12a. When a tablet's keyboard
comes up for a search, the results and Pay and Send stay in the part of the screen it leaves. This
ends A1565 for the Counter (the order squeezed to one line on the owner's Pixel tablet) and the
Counter half of A1563 (its search at or under the keyboard).

## What the Counter does today

Measured on main in headless Chromium, real `till-shell` as a `till` with the page's 24 px padding,
ticket-then-pay flow, a throwaway test since deleted:

| Window   | Menu       | Order (ticket + foot) | Foot | Pay, Send |
| -------- | ---------- | --------------------- | ---- | --------- |
| 1280×800 | x 40–832   | x 844–1240, y 109–760 | 85   | 52 tall   |
| 1180×820 | x 40–765   | x 777–1140, y 109–780 | 85   | 52 tall   |
| 800×1280 | x 40–373   | x 385–760, y 109–1240 | 85   | 52 tall   |
| 844×390  | x 40–447   | x 455–804, y 93–366   | 67   | 52 tall   |

- **Edges.** The order stops 40 px short of the window's right and bottom: the page's 24 plus the
  Counter's own 16 (`.body.grid-body`, `till-counter-screen.ts:120–126`). `markOrderEdge`
  (`widgets/shell-edge.ts:30–40`) knows only the table order. The Counter is a plain child of the
  shell (`till-app.ts:25123`), the shell's “body”, on a till and on a handheld tablet alike.
- **Columns.** Its own `.sale-grid`, 2 : 1 with a 7-tap minimum (`:133–139`), 47 : 53 upright,
  7 : 6 on a phone on its side (`:228–241`). Upright the menu gets 333 px.
- **Scrolling** already works per side: with 12 dishes the ticket scrolls alone, its top bar with
  “Counter · Bar” stays (sticky, `basket-styles.ts:31–35`), and the menu does not move.
- **Where it switches**: under a 640 px window (`PHONE_WIDTH`, `:327`, `:762`), not the table's 720 px
  of screen (`DRAFT_SIDE_BY_SIDE_MIN_WIDTH`, already used by its `#orderPane`, `:497–501`). At
  844 × 390 it is two columns, with 2 whole dish rows of 12.
- **Keyboard** (1280 × 640, 256 px left, “b” typed in search): the whole page scrolled 179 px;
  search and one tile row show, but **Pay and Send sit at y 347–399, under the keyboard**, and the
  heading is off the top. Nothing holds the Counter to the band: 12b's `KeyboardBand`
  (`order-columns.ts:194–375`) reads the table's parts (`.screen.columns`, `[data-draft-pane]`,
  `[data-round-controls] till-basket`).
- **Already in the column**: dish options rise over the order only (x 844, 396 wide, to the window's
  bottom: A1763 with 12b's edges), and Pay docks there (A1746, `table-action-panel-placement.ts:74`).

## The change

1. **Room first.** The Counter is 945 of its 1,000 lines. Its styles (`:99–270`) move to a new
   `screens/till-counter-screen-styles.ts` unchanged, as 12b did for the menu browser.
2. **Columns.** At wide, `.sale-grid` becomes `minmax(0, 1fr) var(--order-column-width)` with no
   gap, and the body loses its 16 px padding. The width property and the 56 px foot
   (`--wt-foot-action-height: var(--wt-field-height)`, foot padding `--wt-space-3`) come from a small
   `orderColumnShared` style exported by `order-columns.ts`, which the table order's
   `orderColumnStyles` uses too, so the two cannot drift. The order side's three cells keep the
   surface colour and the line before them. The Counter keeps its own cells (ticket, total, Pay):
   moving it onto the table's `.screen.columns` markup would redo 9b's ticket and foot for no gain
   on screen.
3. **Edges.** `markOrderEdge` also recognises `till-counter-screen`, so its box reaches the window's
   sides and bottom; the menu pads back by `--wt-screen-edge` as the table's `.browsing` does. The
   Counter's queue (`till-counter-floor`, drawn by the same element) pads itself back too, so it does
   not move.
4. **Where it switches**: the table's rule, 720 px of screen (a 768 px window). Narrower, the phone
   layout with its Menu sheet and Menu button (Q1).
5. **Keyboard.** `KeyboardBand` takes the parts it reads as a small argument (the grid, the
   order's scrolling box, its foot, its rows, an optional head), the table passing today's. The
   Counter passes `.sale-grid`, `.basket-cell`, `.payment-cell` and its basket's rows, with no head:
   its top bar is sticky inside the ticket. The fixed-band rule moves into the shared style.
   While the keyboard is up the grid is held to the part it leaves, the dish added last shows whole
   above the foot, and the menu's scroll goes back when it closes, as on a table (watcher,
   2026-12-01).
6. **Kept**: the queue, the ticket, the total cell where Pay cannot show it, Park, the dining
   choice, the shell's dark Counter band (69 px; lane F 5j owns a till's chrome), every request,
   total and permission. `till-app.ts` gets no line.

## Tests

New `screens/till-counter-screen.wide.test.ts`, mounting the Counter as the app does (a shell child,
24 px padding), as a `till` and as a `tablet-landscape` handheld. **Failing first**, each with
today's figure from the table above as the failing case:

- order column 420 at 1280 × 800 and 400 at 800 × 1280, its right and bottom the window's (today
  1240 and 760, 383 wide and 375);
- Pay and Send 56 tall at wide (today 52), 52 under the switch;
- at a 767 px window the Menu button and sheet, at 768 two columns (today columns down to 640);
- at 1280 × 640 with no keyboard the ticket shows at least three whole rows (A1565: “one line high”;
  this figure is measured on main before the test is trusted);
- keyboard at 1280 × 640 with 256 showing: Send's bottom at most 256 and the point at its centre is
  Send; after typing, search and one whole tile row show; the page does not scroll (today 179);
  when the keyboard goes the columns come back; the dish added last shows whole above the foot.

Guards that pass today, kept: the ticket scrolls alone with its top bar in view; dish options and
the Pay panel open over the column only (their left is the column's); the queue's position is
unchanged; the table order's `wide` tests still pass with `KeyboardBand`'s new argument. Changed
checks in `till-counter-screen.layout.test.ts` and the other Counter files that pin positions are
listed in the PR with `file:line`, before and after.

## Strings, guides, docs, backlog

No new strings. `table-service.md`'s “Take an order on a phone” (English `:664`, and its Spanish
twin) says “any table screen narrower than 720 px”; it becomes “any table or Counter screen”, since
a Counter that narrow now shows **Menu** too (Q1). `design-system.md`'s “The table
order side by side” gains the Counter in one sentence. Backlog: A1565 is deleted with its bundle's
heading and index line; the A1563 entry (`docs/backlog.md:667`) drops the Counter's search.

## Size, review, pictures

Production about +70–120 / −30–60, besides about 170 lines moved unchanged in step 1 (counted apart);
tests +200–280; test support +10–20. About 2.5 hours. No risk trigger: no request, total, VAT rule,
permission or stored data changes. Review: `finish-branch`'s Codex run-it seat, told the risks: the
queue's position under the new edge; focus and the Menu sheet when the width crosses 768; the
keyboard band on a Counter with a sold-out notice or the total cell drawn; the table order's band
unchanged.

Pictures to the watcher, lane P, then the owner: 1280 × 800, 1180 × 820, 800 × 1280 and 844 × 390,
light and dark, English and Spanish, as a till and a handheld tablet, beside `m` and `s`; a short and
a long ticket; dish options open; search with the keyboard drawn in, as 12b's were. Never
committed. **Differences to list**: the shell's dark Counter band above the columns; the ticket's
own top bar instead of `m`'s head; the total cell when Pay cannot carry the amount; tile columns by
today's rule; at 844 × 390 the order shows about two rows.

## Collisions

No open pull request touches `till-counter-screen.ts`, `order-columns.ts`, `shell-edge.ts` or
`keyboard-inset.ts` (checked 2026-12-02 13:30). Lane F's `till-app.ts` split does not meet it.

## Questions for the watcher (defaults in brackets)

1. **Where the Counter switches.** [The table's: a 768 px window. Between 640 and 767 px the
   Counter then shows the phone layout with the Menu sheet, as a table does; today it squeezes two
   columns there.]
2. **A phone on its side** (844 × 390). [Two columns, as the table order kept (PR 12 Q8): the order
   column then holds about two dish rows; the owner sees that picture.]
3. **Markup.** [Keep the Counter's own cells and share only the column width, the foot size and the
   keyboard band, rather than rebuilding it on the table order's markup.]
