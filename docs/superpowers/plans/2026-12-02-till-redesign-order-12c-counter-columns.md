# Till redesign, order screen PR 12c: Counter side by side

Cleared by the watcher 2026-12-02 13:23 with the changes below applied (lane C's questions.md).

> **2026-12-03:** since #5000 a till draws the bottom bar, and as its header only the venue’s logo when one is set,
> on the Counter, and #4933 retired `tablet-landscape`; what the Counter does against that shell is
> in `docs/developers/design-system.md`, not the description below.

Lane C, item TILL-REDESIGN-ORDER-MENU. The last part of [PR 12](2026-11-30-till-redesign-order-12-wide-order.md)
(cleared by the watcher 2026-11-30 02:57; 12a #4790 and 12b #4836 landed). Design
[§8](../specs/2026-11-26-till-handheld-redesign-design.md#8-the-till-the-same-pieces-side-by-side):
“A counter sale uses the same screen, with ‘Counter · Downstairs bar’ in place of the table.” Frames
`m` (1180 × 820) and `s` 1 and 2 (upright, with the keyboard), as for 12a and 12b. Its needs are
on main: 9b (#4800, #4812) and 12b. Line numbers are main at `277d283420`.

**What staff get.** On a till or a tablet, a Counter sale shows the menu on the left and the order
in a 420 px column on the right (400 upright) that meets the window's right and bottom edges, with
Pay and Send 56 px tall at its foot, as a table's order does since 12a; the till's own header with
its Floor and Counter tabs stays above. When a tablet's keyboard comes up for a search, the results
and Pay and Send stay in the part of the screen it leaves, which ends the Counter half of A1563 (its
search at or under the keyboard). The column gives the order 40 px more on each side and at the
bottom; whether that ends A1565 (the order squeezed to one line on the owner's Pixel tablet) is
measured, not assumed (Tests).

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
2. **One width rule.** The Counter gains a `wide` property set from a width probe inside
   `--wt-screen-edge`, as the table order's is (`till-table-order-screen.ts:778–783`, `:1960`):
   wide from 720 px of screen, a 768 px window (Q1). Everything that reads the phone query today
   follows it: narrow mode, which draws the Menu sheet, the last-added strip, the Menu button and
   the inert cells (`:762`); weighing in the menu (`.weighs`, `:434`), so a weighed dish between
   640 and 767 px is weighed in the sheet, not in the Pay cell's keypad under it; the
   `PHONE_WIDTH` and `LANDSCAPE_PHONE` style blocks (`:234–268`), whose 7 : 6 columns go; and
   `#orderPane` (`:497–501`), which today compares the element's own width with 720.
3. **Columns.** At wide, `.sale-grid` becomes `minmax(0, 1fr) var(--order-column-width)` with no
   gap, and the body loses its 16 px padding. The width property and the 56 px foot
   (`--wt-foot-action-height: var(--wt-field-height)`, foot padding `--wt-space-3`) come from a small
   `orderColumnShared` style exported by `order-columns.ts`, which the table order's
   `orderColumnStyles` uses too, so the two cannot drift. The order side's three cells keep the
   surface colour and the line before them. The Counter keeps its own cells (ticket, total, Pay):
   moving it onto the table's `.screen.columns` markup would redo 9b's ticket and foot for no gain
   on screen (Q3).
4. **Edges, keeping the till's header.** The table's mark cannot be reused: with `data-order-edge`
   set the shell draws no header (`widgets/till-shell.ts:1677`), which on the Counter holds the
   Floor and Counter tabs, the dark Counter band and the staff menu, and `shell-edge.ts:7–9` lifts
   the shell 24 px. So `markOrderEdge` gives the Counter its own value, `counter`, which pulls only
   the body's sides and bottom and is left out of `shell-edge.ts`'s 24 px lift, so the header's
   top does not move; the header test moves into a `shell-edge.ts` function, so
   `till-shell.ts` (1,749 of 1,750) gains no line. The mark goes by element, so the Counter's queue
   (`till-counter-floor`, drawn by the same element, `:909–934`) is marked too: everything the
   Counter draws pads itself back by `--wt-screen-edge` except a wide sale's order side, so the
   queue and a narrow Counter do not move. On a handheld the shell's bottom bar
   (`till-shell.ts:1638–1639`, `:1726–1735`) is drawn under the body, so the column stops at the
   bar's top; on a till, at the window's bottom.
5. **Keyboard.** `KeyboardBand` takes the parts it reads as a small argument, the table passing
   today's: the grid; the menu, looked up inside the grid rather than `.columns [data-browsing]`
   (`order-columns.ts:282–287`); the order's scrolling box; its foot; its rows, replacing both
   `newRows` and the sent-rows fallback in `lastDish` (`:496–535`); and the head, with the
   `ShortWindow` that moves it, both optional. The Counter passes `.sale-grid`, `.basket-cell`,
   `.payment-cell` and its basket's entries, and no head: its top bar is sticky inside the ticket.
   The fixed-band rule moves into the shared style. While the keyboard is up the grid is held to
   the part it leaves, the dish added last shows whole above the foot, and the menu's scroll goes
   back when it closes, as on a table (watcher, 2026-12-01).
6. **Every action in the column** (§8): the custom-item window and its PIN window (`:598`, `:628`)
   take the Counter's `orderSheetInsets`, as Pay and dish options already do.
7. **Kept**: the queue, the ticket, the total cell where Pay cannot show it, Park, the dining
   choice, the shell's header with its dark Counter band (69 px; lane F 5j owns a till's chrome,
   Q4), every request, total and permission. `till-app.ts` gets no line.

## Tests

New `screens/till-counter-screen.wide.test.ts`, mounting the Counter as the app does (a shell child,
24 px padding), as a `till` and as a `tablet-landscape` handheld with its bottom bar drawn.
**Failing first**, each with today's figure from the table above as the failing case:

- order column 420 at 1280 × 800 and 844 × 390, 400 at 800 × 1280 (today 396, 349 and 375); on a
  till its right and bottom are the window's (today 1240 and 760); on a handheld its bottom is the
  bottom bar's top and the point at the centre of Pay is Pay;
- Pay and Send 56 tall at wide (today 52), 52 under the switch;
- at a 767 px window the Menu button and sheet, at 768 two columns (today columns down to 640);
  at a 700 px window a weighed dish's keypad opens in the sheet and takes taps;
- keyboard at 1280 × 640 with 256 showing: Send's bottom at most 256 and the point at its centre is
  Send; after typing, search and one whole tile row show; the page does not scroll (today 179);
  when the keyboard goes the columns come back; the dish added last shows whole above the foot;
- the custom-item window's left is the column's.

- the shell's header top is where it is today with the Counter's mark set (the lift is not
  applied to `counter`).

The Counter's keyboard checks test only the Counter's own wiring: Send above the keyboard, no page
scroll, and the dish added last taken from the Counter's rows. The shared keyboard code's behaviour
is already tested on the table order and is not tested again here.

Guards that pass today, kept: the shell's header with the Floor tab shows over the queue and over a
sale; the queue's position is unchanged; the ticket scrolls alone with its top bar in view; dish
options and Pay open over the column only; the table order's `wide` tests still pass with
`KeyboardBand`'s new argument. Changed checks in `till-counter-screen.layout.test.ts` and the other
Counter files that pin positions are listed in the PR with `file:line`, before and after.

**A1565, measured before and after** (pass rule set now: at least three whole dish rows in the
ticket): the Counter at 1280 × 640, and at 1024 × 768 with text at 130 %, both with 12 dishes. The
gain is only the 40 px of padding less 4 px of taller buttons, so A1565 may not clear; it is deleted
only if both pass, and otherwise narrowed to what is left with the new figures.

## Strings, guides, docs, backlog

No new strings. `table-service.md`'s “Take an order on a phone” (English `:664`, and its Spanish
twin) says “any table screen narrower than 720 px”; it becomes “any table or Counter screen”, since
a Counter that narrow now shows **Menu** too (Q1). `design-system.md`'s “The table
order side by side” gains the Counter in one sentence. Backlog: A1565 as measured above; the A1563
entry (`docs/backlog.md:667`) drops the Counter's search.

## Size, review, pictures

Production about +110–170 / −40–70, besides about 170 lines moved unchanged in step 1 (counted apart);
tests +200–280; test support +10–20. About 3 hours. No risk trigger: no request, total, VAT rule,
permission or stored data changes. Review: `finish-branch`'s Codex run-it seat, told the risks: the
shell's header and the queue's position under the new edge mark; a narrow Counter's padding; the
handheld's bottom bar over Pay; focus, the Menu sheet and weighing when the width crosses 768; the
keyboard band on a Counter with the total cell drawn; the table order's band unchanged.

Pictures to the watcher, lane P, then the owner: 1280 × 800, 1180 × 820, 800 × 1280 and 844 × 390,
light and dark, English and Spanish, as a till and a handheld tablet, beside `m` and `s`; a short and
a long ticket; dish options open; search with the keyboard drawn in, as 12b's were. Never
committed. **Differences to list**: the dark Counter band above the columns (Q4: lane F's A1771 PR 3 decides it); the ticket's
own top bar instead of `m`'s head; the total cell when Pay cannot carry the amount; tile columns by
today's rule; at 844 × 390 the order shows about two rows.

## Collisions

No open pull request touches `till-counter-screen.ts`, `order-columns.ts`, `shell-edge.ts` or
`keyboard-inset.ts` (checked 2026-12-02 13:10). `widgets/till-shell.ts` is changed by #4932 (lane
F, A1771 PR 2) and #4933 (A1761-2 D): whoever lands second rebases and keeps both sides. Lane F's `till-app.ts` split does not meet it.

## Answers (watcher, 2026-12-02 13:23)

1. Switch at the table's 768 px window: yes.
2. A phone on its side gets two columns: yes; the owner sees the picture.
3. Keep the Counter's own cells and share the width, foot and keyboard code: yes.
4. Frame `m` does draw the light tab bar; what it lacks is the dark Counter band, which belongs to
   lane F's A1771 PR 3 (5j.2, Counter navigation). 12c leaves the band as it is today.
