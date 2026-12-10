# A quieter order screen, phone and till (A1984)

Status: approved by the owner, 9 December 2026 (the five drawing boards and the decisions below; the
owner's "ok" after board 5). Written for the builders (whichever lanes the watcher picks) and for the
plan reader.

Drawings (never committed): `~/waitron-campaign-shared/mockups/2026-12-09-order-screen-quieter/`.
`order.html` is the page; `b1.png` to `b5.png` are its five boards at 390-point phones and `b6.png` the
same screen on a tablet or till (1180 points), light theme; `b1-dark.png` to `b6-dark.png` are the
same boards in the dark theme;
`node render.mjs` (with the workspace's Playwright) retakes them. The critique behind it is in the
main checkout's `apps/till/.impeccable/critique/2026-12-09T15-09-43Z__src-screens-till-table-order-screen-ts.md`
(not tracked by git).

## 0. Where this came from

The owner used the till on an Android phone at a demo table and sent notes while an Impeccable
critique ran at 390 px (24/40). The owner's rule for all of it: **"always think: less is more"**.
Each fact appears once, where it is acted on; remove before restyling.

The owner's words, in order:

> the table menu is very noisy, and with the chevron it looks like you should be able to select a
> different table from it, rather than seeing the table menu (which i'd expect behind a kebab icon)

> it shows the "Forgotten" bar in the menu, although that's already showing on the order itself

> the menu has no whitespace on the sides, so it is very cramped

> there's a double border at the bottom between join tables and finish table

> the "unsent menu" line should be visible on the order, so not need to be repeated here

> the number of guests could be in the "Guests" menu entry, not in the top / same for the name, if
> any / also the number of bills is not needed. seated at is useful […] could we add icons to this
> menu, like we have for item menus?

> There is a lot of space used at the top […] Any way to compress that into a single line? Could
> Tables be replaced with a home icon?

> [the course sections] are not collapsable and remain displayed long after they are not of
> interest (they are fired, sent, and served). also if you serve one item but not others it is very
> difficult to distinguish which has been served and which hasn't. […] the current basket - things
> which haven't been sent yet […] things to attend to - ie things to serve or fire […] completed
> items (fired, sent, and served) - this section is collapsed by default. as dishes get marked served
> they become grey. to serve items remain visible. When the whole course has been served, after a
> delay to correct any mistake, the whole course moves to completed

> i wouldn't reverse the order though. keep the new items at the bottom, and the served items at the
> top. we scroll down as we add enw items. […] They're not thinking about the drinks while they're
> taking new orders. the previous courses can be visible but their contents collapsed

> in 2-1, it says "Table 3, €87.10", we don't need the amount there. The table + bill menu is very
> long. a bunch of that stuff you can do from the floor plan table menu as well. i wonder if the
> principal menu should be for the bill, with one entry to link to the table menu? […] It's missing
> the +- stepper and options for new and sent dishes, and serve buttons for sent dishes

> i'm a bit concerned about the shared table|bill header, because both can be named, we probably
> should use the short table name, but also trim names that are too long

Answers the owner gave to questions: Courses/Bill switch: "Drop it, pay opens the bill." Scope: all
40 critique findings. A collapsed heading shows name, state, and red if forgotten. Delay before a
served course moves to Done: 10 seconds ("ok"). Drag grips: "i think this is ok, actually. it is
useful"; hiding them behind press-and-hold was refused ("and that selects an item anyway"). Tips:
"i think we should turn tips on by default, and show the bill preview by default". Split equally's
starting number: today's rule stays ("that's fine"). A drag changing only when a dish is sent, not
its course: stays ("that's fine too").

## 1. The top: one line

Board 1, board 5.

- One bar: **⌂** at the left (it goes to the tables screen, as A1977 decides; its accessible name
  stays "Tables"), the **title** in the middle, **⋮** at the right. Nothing else above the dishes:
  no "N guests" line, no bill box, no Forgotten band, no Courses/Bill switch.
- **Title, one bill:** the table's full name ("Terrace 4"), or a joined party in the floor map's form
  ("Terrace 4 + 5 + 7"). No arrow. Too long: cut with "…".
- **Title, two or more bills:** the table's short name, then the bill, then a down arrow:
  "T4 · Bill 2 ⌄". A named bill shows its name in place of its number ("T4 · Ana ⌄"). Joined:
  "T4 + T5 + T7 · Ana ⌄". When it does not fit, the bill's part is cut with "…" first; the short
  table name and the arrow never are. Full names are in the bill switcher and the table's menu.
- The **arrow only picks a bill** (§3.3). The **⋮ is the bill's menu** (§3.1).
- **The Courses/Bill switch goes on the phone.** Pay opens the bill (the guest's bill, §6).

## 2. The dishes: Done, then what needs doing, then the new order

Board 1 frames 1–3, board 3 frame 12.

- **Order, top to bottom:** **Done** (collapsed by default), then courses **to attend to** (to fire
  or to serve), then the **new order** (not sent). The list grows downwards as dishes are added.
  Opening a bill with unsent dishes shows the new order.
- **To attend to**, in menu order (held Starters above held Mains). A dish still to serve is in the
  full text colour; a served dish turns muted grey with a green tick at its right and stays in place.
  A row of several where some are served splits into the served and the unserved ("2 Beer" black,
  "3 Beer ✓" grey).
- **Done:** once every dish of a course is served, the course moves into Done **10 seconds** later;
  until then a tap on a grey dish's sheet can undo Served. Done shows as one line, "▸ Done · N
  dishes"; tapped, it opens and shows its courses in grey with "Served hh:mm".
- **While a new order is being built** (from the first dish added until Send), every course above it
  folds to its heading line: name, state and a count ("▸ Mains · Held · 2 dishes"). A late or
  forgotten course keeps its colour folded. Tapping a folded heading opens that course. After Send
  the courses open again.
- **Course headings are bolder:** the course name in the text colour, bold; its state muted after a
  "·". They line up with each other (A1980).
- **Lateness sits on the course it is about**, in the heading, beside Serve all: amber with "Late
  12 min", red with "Forgotten 23 min" (one word and one colour per state, A1974). No band above the
  list, no pop-up.
- **An alert about another bill** is one line under the title naming it ("Bill 2 · Drinks forgotten
  12 min ›") and opens that bill.
- **"Check the table"** (no course to sit on) is one line under the title, with **Snooze** and
  **Checked** (A1974's Checked).
- **The new order:** its drag grips stay (§7). When a course sends is a plain grey word with a small
  arrow ("sends now ⌄", "held ⌄"), never a teal pill (A1975). "Kitchen closed" is said once, at Send
  (§5), not on every new dish.
- **"Still to pay at this table"** shows only with two or more bills, as one line always in view above
  the buttons (A1975).
- **Footer:** Menu | Pay | Send. Pay is greyed while dishes are unsent (A1976); with nothing to send,
  Send is greyed and Pay is the teal one; a table paid in full shows Finish table there (A1981).

## 3. Menus

Board 2. Every menu is a sheet from the bottom with an icon on every row, side margins equal to the
rows' (the floor's sheet already has them, `apps/till/src/widgets/floor-table-menu.ts:174`), no
divider under the last row, and nothing in its header the rows already say. The sheet's surface
(frosted or solid) is A1975's open choice.

### 3.1 ⋮: the bill's menu

Header: "Bill 1 · €72.60". First row: **"Table 3 · seated 15:17 ›"**, which opens the table's menu.
Then the bill's actions with icons: Print the bill, Full invoice, New bill, Move dishes, Merge bills
(only with two or more bills), Name this bill, Discount the bill, Record unpaid departure.

### 3.2 The table's menu

Opened from that first row, with ‹ back to the bill's menu; the same menu the floor plan's table
opens. Header: the table and "seated 15:17", nothing more: no amount, no guests, no party name, no
bill count, no "to serve", no unsent-order line, no Forgotten state, no state swatch. Rows: Allergies
(value), Kitchen note, Guests (count), Name the party (name), Bill requested (switch), Move to
another table, Join tables, then **Finish table** as a button with margins.

"Note for the kitchen" becomes **"Kitchen note"** (the note prints on kitchen tickets and shows on the
station screens and the pass; the owner had asked about "Table note" and approved the boards with
"Kitchen note").

On the **floor plan's** copy of this sheet, the unsent-order line may stay (the order is not on
screen there), but it wraps instead of running off the screen (§8.2), counts dishes, and names the
signed-in person as "you".

### 3.3 The title's arrow: bills

Only with two or more bills. A sheet "Bills · Table 3": each bill with its name and **one total, the
same figure Pay asks for**, a tick on the current one, an alert line under a bill that has one, then
"+ New bill". Choosing a bill opens its order, not the menu (A1981).

## 4. Tapping a dish: one sheet, new or sent

Board 4. A tap on a dish row always opens that dish's sheet; **nothing opens inside the list any
more** (the inline boxes of `apps/till/src/widgets/sent-row-open.ts` and
`apps/till/src/widgets/draft-row-open.ts` go). On a row of several, the arrow only unfolds and folds
the portions; a tap on the row or on a portion opens the sheet.

- **Header:** the dish, its price, its state (not sent / fired hh:mm / served hh:mm) and its
  allergens, with the **– n +** stepper at the right.
- **New dish:** Options, Note, Discount (where allowed today), Move to another bill, Remove (red,
  last). At 1, – asks before removing.
- **Sent, still to serve:** **Serve 1** and **Serve n** buttons under the header, then Options,
  Discount, Move to another station, Move to another bill, Cancel (red, last). + adds another to the
  new order; – cancels one, asking why, as Cancel does.
- **Served:** "✓ Served · Undo" in place of the Serve buttons; the rest as above.
- **Options** has **no course field** any more. Dragging moves a dish between groups and changes
  only when it is sent (today's `apps/till/src/screens/draft-drag.ts` behaviour, unchanged by the
  owner's choice); the dish keeps its own course name on the kitchen ticket.
- A required choice (how a steak is cooked) starts **unpicked**, unless the venue set a default for
  it; check whether the demo's preselected "Medium" is a venue default before changing anything.

## 5. Send: one check

Board 3 frame 11. One sheet, one layout, in place of today's two dialogs in a row: "Send 5 dishes",
the allergy question with two full-width answers (None / Add allergies), and, only when it applies,
"Kitchen closed" naming the dishes once (merged: "2 Flan · 1 Catalan custard") with **Remove these 3**
and **Send anyway**; then **Send 5** and Cancel. No "Sending…" until Send is pressed, and no
"Fired: 1 group. Held: 1 group." pop-up afterwards (A1975, A1976).

## 6. Pay shows the guest's bill; tips are on by default

- **Tips default to on** for a venue (`packages/payments/src/settings.ts:62`, `:74`), and the demo
  venue has them on.
- **Pay's first view is the guest's bill whether or not tips are on.** Today `showsGuestBill`
  (`apps/till/src/state/guest-bill.ts:25-44`) requires tips; drop that condition. The tip choice on
  it still needs tips on and a card method (`apps/till/src/state/guest-tip.ts:36-41`). The other
  conditions (a table bill paid whole, not already printed, nothing paid or held on it, a total above
  zero) are unchanged.

## 7. Drag grips stay

The grips on new dishes stay as they are. A grip is the only place that starts a drag
(`apps/till/src/widgets/draft-row.ts:662`, `touch-action: none` on the grip alone), and press and
hold already selects a dish, so there is no "reordering" moment to show them in. A1975's line
"show drag handles only while reordering" is deleted with this change.

## 8. Faults to fix, with their causes

### 8.1 Back from Options leaves the order, then the menu page is dead

Cause, from code and one probe (Playwright Chromium at 390 px; a button outside a modal dialog open
inside a hidden section took 0 of 1 clicks, 1 of 1 with no dialog and after closing it):

- Options is a modal `wt-dialog` set to refuse the browser's close request because the editor has an
  unsaved-changes guard (`packages/ui/src/components/wt-dialog.ts:802`,
  `apps/till/src/widgets/modifier-picker.ts:259-290`). Android Back therefore goes to history, which
  shows the menu pane (`apps/till/src/till-navigation.ts:255-276`).
- Showing the menu pane only hides the order pane; the basket closes the editor only on Save, Cancel,
  its own close, a swapped order or a lock (`apps/till/src/widgets/basket.ts:364-376`, `441-445`). The
  modal stays open, invisible, and everything outside it stops taking taps.

Fix: (1) every sheet and dialog on the order screen takes a history step when it opens, and Back
closes it through its guard; (2) a sheet or dialog closes whenever its pane is hidden or the screen
is left. Check every modal on the order screen, not only Options, and test it with Back, not Escape
(Escape works today and hides the fault).

Added 2026-12-09: branch `fix/a1984-order-screen-faults` built fix (2) for a change of pane on a phone: a window the new pane hides is asked to close, and one that will not close brings its pane back. Fix (1) stays open in `docs/backlog/till.md`, A1984. Updated 2026-12-10: fix (1) is built on branch `fix/a1984-back-closes-window`, at every width and without a history step: with a window, sheet or action menu open over a table's order, drawn by the order screen or by the app, Back or Forward asks the latest one to close and leaves the address as it was (`apps/till/src/order-window-back.ts`). Back on the question about unsaved changes keeps them. Pay and the steps inside it keep their own Back.

### 8.2 The table sheet runs off the screen and has no side margins

The order screen's table sheet sits inside `wt-top-bar`'s title slot (`apps/till/src/screens/table-party-menu.ts:133`)
and inherits its `text-wrap: nowrap` (`packages/ui/src/components/wt-top-bar.ts:61-66`), so a long
party name or unsent-order line is clipped and pushes the sheet sideways (the scroll bar the owner
saw). Only the floor's copy gets side padding. With §3 the sheet opens from ⋮, outside the title;
the floor's copy still needs its lines to wrap.

### 8.3 Smaller faults the critique found (all in scope)

- The unsent-order count counts lines, not dishes, and lags (`apps/till/src/widgets/table-details-sheet.ts:40-49`,
  `apps/till/src/screens/table-bill-controls.ts:80`): count dishes, as Send does.
- One bill shows two totals (switcher €96.60, bill row and Pay €106.30): one figure everywhere, Pay's.
- Set-menu prices in the order do not add up and change by themselves ("2 Sirloin" €29.50 folded,
  €43.00 unfolded; a sent Sirloin turning "in menu" when a dessert is added): a folded row equals the
  sum of its rows; a set-menu dish reads "in Menu of the day", never a bare "in menu"; A1980 puts the
  menu's dishes inside the menu's courses.
- Dishes reorder themselves after Send: keep the order they had.
- The footer changes under the thumb (a second tap 300 ms later landed on Pay): ignore taps on the
  footer for about 400 ms after its buttons change.
- A toast's close button sat on a course's Fire button: keep toasts clear of row actions.
- The kitchen-closed list named "1× Sirloin" twice and "Remove them" did not say what: §5.
- The held course's bare ⋮ beside Fire is announced "More · Group 3": name it by its course.
- Menu tiles keep a hover look after a tap (`packages/ui/src/menu-tile-styles.ts:197`): limit hover to
  `@media (hover: hover)`. Seen only with emulated touch.
- "Fired 0 min ago" reads "just now" (DESIGN.md's "How long ago" format).
- When the menu sheet covers the order on a table with two or more bills, its Order bar names the bill
  being added to ("Order · Bill 2 · 3 new").

## 9. How this fits the items queued earlier on 9 December

- **A1974** (one alert per table): the order screen's part is §2 (lateness on the course, the other
  bill's line, Check the table with Checked). Its floor list and map parts are unchanged.
- **A1975** (calmer phone screens): its "one bill: no bill box" agrees with §1; its order-screen points
  (no "Basket is empty", no Fired/Held pop-up, a grey "sends now", no "+ No course", "€14.30" not
  "+€14.30", type sizes back to the scale, the edges) all stand. Its drag-handle line is deleted (§7).
  The sheet's frosted or solid surface stays its open choice.
- **A1976:** Pay greyed while unsent, and no "Sending…" before the allergy answer, as §2 and §5 draw.
- **A1977:** ⌂ is its Tables button.
- **A1980:** course names in place of "Group n", headings that line up, one selection at a time.
- **A1981:** a bill with dishes opens on its order; Finish table in the footer of a table paid in full.

`DESIGN.md`'s Current drawings for "Order screen" and "Table and bill menus" (`till/` `d`, `g`, `i`,
`j`) are superseded for the phone by these boards; lane P updates `DESIGN.md` (each building PR writes
its `Design rule change:` line).

## 10. One design at every width

The owner, 9 December, on the first version of this spec, which left the wide till alone: "things
should be consistent between the two layouts. it shouldn't be like using two different UIs".

Board 6. On a tablet or a fixed till the menu stays open on the left and the order column on the
right is the phone's screen, piece for piece: the same one-line top (§1), the same three parts (§2),
the same ⋮ bill menu with the table's menu one row in (§3), the same dish sheet (§4) and Send check
(§5). Sheets open inside the order column, leaving the menu as it is. The only difference is the
footer: no Menu button, because the menu is always on screen (Pay | Send). The Counter uses the same
column; its own parts are in `2026-12-09-counter-on-the-new-order-column-design.md` (A1988). Build
each piece once, shared by both widths; a difference between them needs the owner's agreement.

## 11. Not drawn

The till's own bottom bar on the order screen at wide width (zone, person, help, ≡ as
`till/ai` draws it on the floor) is unchanged; the floor plan's own table sheet beyond §3.2's note.
