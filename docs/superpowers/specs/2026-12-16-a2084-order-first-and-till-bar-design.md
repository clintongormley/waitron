# Order first, place it later, and one bar on every till screen (A2084)

Status: decided by the owner, 16 December 2026, in a design session on the main checkout, over the
drawings below; the bar's third button (§8) settled the same day from Square's screens. Written for the builders
(whichever lanes the watcher picks) and for the plan reader.

Drawings (never committed): `~/waitron-campaign-shared/mockups/2026-12-16-order-first/`.
`order-first.html` is the page; `o1.png` to `o6.png` are its six boards in the light theme,
`o1-dark.png` to `o6-dark.png` the same in the dark theme. `render.mjs` retakes them
(`node ~/waitron-campaign-shared/mockups/2026-12-16-order-first/render.mjs`; it loads Playwright from
the main checkout's `node_modules/.pnpm`). The frames are numbered 1 to 17, with 1b, and this spec
cites them by number. The boards copy the look of the approved order-screen drawings
(`~/waitron-campaign-shared/mockups/2026-12-09-order-screen-quieter/`) and the Counter's
(`…/2026-12-09-counter/`); where a frame and those differ in a detail this spec does not mention, the
older approved drawing and DESIGN.md win.

## 0. Where this came from

The owner sent videos of Square's point of sale in use at a bar: the waiter opens the till on the
menu, takes the order, and only at Send says where it goes (an open bill, a new bill at a table with
its guests, or a named bill), or presses Pay and takes the money with no table at all. The owner's
words, verbatim:

> they start by showing the menu, making the order, and then assigning it to a table (or not, i'll
> send those screenshots next). apparently this is very convenient for the waiters because somebody
> walks in and asks for a coffee etc and they don't have to first figure out where to seat the
> people. that comes later

> the screenshots are pretty bad, but you choose your items, then click Bill -> Pay

Today a Waitron waiter in a seating area must tap a table before ordering; only a Counter starts on
the menu. This spec makes "order first, place it later" available everywhere, keeps the table-first
way, gives the till one bar on every screen, and turns All zones into a short home page.

The owner chose to fold it into the redesign of the table screens ("Fold this into your table-screen
redesign"). The parts of that redesign not drawn here (the floor-plan layout editor, seating and
joining screens) stay held for the owner.

## 1. The owner's decisions, verbatim

Each line is the point as it was put to the owner, then the owner's answer, word for word. All were
given on 16 December 2026.

- **Taking an order first, then seating:** "i think we can keep our existing flow as well, ie you tap
  an empty table and it seats people. but we can add the choose items first, then seat flow as well"
- **The bar:** on Square's bottom bar, "yes, that bottom navigation bar looks quite useful"; then
  "Having that bar as a constant would be useful i think, easier to find your way to where you want
  to go. We can remove the home icon in the header bar then."
- **Floor in the bar:** "also, we previously said you should return to the floor plan of the zone you
  were in. perhaps "floor plan" just links to All Zones"
- **Today's bar controls** (the zone dropdown goes, Map | List moves to each zone's page): "yes";
  replaced the same day by Bills being the list (§4, §8)
- **Log out:** "i think logout inside the More is fine. You have to login again after 5 minutes of
  inactivity anyway."
- **The bar's second button:** "i'm not sure what Order links to? Square has a Menu button instead of
  Order." Then, asked whether the order's own Menu button can go because the bar's Menu does its job:
  "yes good"
- **All zones as home:** "also i'm thinking of making the All Zones page contain less information. it
  should be the home page which shows a button for each zone, and its highest priority status, so you
  can see which zone needs attention immediately"
- **Zone order on home** ("Zones stay in the venue's own order on home, never sorted by how urgent
  they are"): "agreed"
- **A quiet zone** (nothing, or a grey "3 free"): "3 free"
- **Parked orders on home:** "we should also show parked orders on the All Zones display"; who sees
  them: "everyone, and they should show the owner" (the owner of the order: who parked it)
- **The kitchen needs the place before Send:** "i think the kitchen needs to know where to send it (and
  in fact our routing rules depend on knowing where to send it to figure out which station should
  prepare it)"
- **The default counter:** "Even with "just a name" we need to know where to send it. If we only have
  one counter, then we can use that. If we have more than one then there is a choice. Perhaps a device
  has a default counter which it uses when no table or other counter is selected? And if there is
  only one counter then that becomes the default automatically"
- **A venue with no counter** ("an order left with no place sits under Parked on home, belonging to no
  counter"): "ok"
- **Where Send asks** ("Where does it go?" with "A table / An open bill / A name"): "that's ok"
- **The table list** ("puts the device's own zone first"): "agreed"
- **Guests:** asked whether guests are asked when the table is chosen, with a skip: "yes"
- **Eat here or take away?:** "if you've already selected a table, then no. so if you're starting from
  a counter or without a location, then yes (assuming the question is enabled in the zone/department)"
- **Courses depend on the place:** "One complication, when you build an order with courses, whether
  those courses are fire now or held depends on what has gone before, so we can't make that decision
  until we know the destination". To the answer in §5.6 (send at once when nothing would be held,
  otherwise show the order at its place and send again; a price the place changes counts too): "y"
- **Pay first or pay later at a counter:** "Hmmm, I think we want to make the chosen path frictionless,
  but still allow the user to choose the other path in the moment. Could we make that work?" To the
  answer in §5.9, who may use the smaller button: "everyone"
- **Park:** "No, we auto-park if we leave an open order"; asked about a Park button on a phone: "auto-park"
- **Where you land after Send or Pay** (the device's start setting decides): "i think so"
- **How a device starts:** "a setting to choose"
- **The menu's categories:** "oh one thing about the menu, when you click into a category, it shows the
  contents of the sub-categories as well. not just the folder of the sub-categories"; then "On the
  home page we probably don't want to show the category contents as there will be too many of them,
  just once we click into a category."
- **Writing this spec now:** "write the spec without waiting for the Square info, we can add that later"
- **The bar's third button**, after seeing what Square's Orders (Pedidos) opens: "yes, it's just a list
  of open orders and their states, across all zones by the looks of it"; then "so maybe orders is list
  mode, and you can look at all zones or filter by zone, just like with floor plans". To the answer in
  §8 (Bills is today's list, opening on All zones, stepping through zones as the floor does; the zone
  page keeps only the map): "Yes"

## 2. The bar (frames 1–3, 16, 17)

**What it does.** One bar at the bottom of every till screen, at every width: **Tables**, **Menu**,
**Bills** (§8), **More**. It replaces today's floor bar (zone dropdown, the
button naming the other view, ☰) and is also on the order screen, where today there is no bar (this
reverses A2043's "no bottom bar on a phone or a till" for the order screen). It stays under sheets
that rise from the order (the menu, Where does it go?, its steps) and under More. Pay covers the
bar. Use the back arrow at the top to leave Pay.

- **Tables** always opens home (§3), whatever screen you are on.
- **Menu** appears even in venues without a counter. It opens the order you are working on with the menu up; with none, a new order with no place
  (§5). On a table's order it opens the menu over that table's order.
- **More** opens the ☰ sheet with Log out last (frame 3). It includes the selected room’s layout
  and **Choose zones** under **This device** (watcher, 19 Dec 19:26). Help, which today sits in the wide
  bar, moves into More at every width. You open collection lists and kitchen screens from
  **Kitchen** on All zones (§3).
- The order screen's ⌂ goes; its top line is the title alone with ⋮ at the right (frame 5).

**How it looks.** Four equal buttons, each an icon above a 12 px label, 54 px tall, on the white
surface with a hairline along the bar's top; under it, the phone's bottom inset. Icons, outlined at
the till's stroke: Tables a 2 × 2 grid of two squares and two circles (tables); Menu an open book;
Bills a receipt with a second edge; More three lines (`hamburger`). The button for where you are is
teal, icon and label; the others are muted grey. Tables is teal on home and on any zone; Menu on any
order; More while its sheet is open. A count badge (More's "waiting for you", as today's ☰) sits at
the icon’s top right. On wide order screens the bar fits the right-hand order column under Pay
and Send. The signed-in name stays in More and does not appear on the bar.

> **20 December 2026.** The owner replaced the full-width order bar and the bar under Pay
> in frames 5, 13 and 14, and the name at the right in frames 16–17. The watcher relayed
> “the Menu button should always be visible” at 10:22 and “when you click Pay, it is like a modal
> so i think it is ok to cover the bottom bar”, “why do we have Ana on the right? That's not
> supposed to be there” and “at the bottom of the right hand window, not the menu window on the left” at 11:13.

> **20 December 2026, 21:06.** The watcher relayed the owner’s choice, “Right, like the order
> (Recommended)”. On wide screens the floor, Counter list and Bills keep a full-width strip
> with all four buttons in the rightmost 420 px. Phones keep the four buttons across the screen.

## 3. Home: All zones (frames 1, 1b, 16)

> **17 December 2026.** The owner changed the group order to Counters, Seating, Parked at every
> width. A room on home shows Forgotten before Late, then Collect. See [#6245](https://github.com/clintongormley/waitron/pull/6245), owner answers relayed
> by the watcher at 09:42 and 09:49.

> **19 December 2026, 19:26.** The owner chose option 1 for [#6420](https://github.com/clintongormley/waitron/pull/6420).
> Kitchen comes last on All zones, after Counters, Seating and Parked.

> **18 December 2026.** The first button is **Tables** (**Mesas** in Spanish), following A1900
> (watcher, 04:01). Where the drawings or later sections say Floor, use this label.

**What it does.** Press **Tables** to open All zones. Home shows one row per zone, then parked orders and kitchen stations. It
replaces All zones' cards and room maps (`~/waitron-campaign-shared/mockups/2026-12-14-all-zones-phone-map/`
and the Counter entry's `c4` cards). The Key is not on home.

- Rows keep the venue's order (seating areas under **Seating**, counters under **Counters**, the
  group labels only when the device has both) and never re-sort by urgency.
- Each row shows only its zone's most urgent state, in the floor's existing ranking, word and colour
  ("One word and one colour" and "A zone's alert dot" in DESIGN.md): a forgotten order beats a late
  one, which beats a due booking, and so on. The frames' "Booking 20:30" is a placeholder for that
  alert's existing words.
- With no alert, a counter says how many orders are ready ("2 ready") and a seating area how many
  tables are free ("5 free"), both grey. A counter with none ready shows nothing.
- Tapping a row opens that zone's page (§4).
- **Parked**, after the zones: every parked order in the venue, whoever parked it, newest first.
  Tapping one opens it. A venue with no counter still shows Parked (§6).
- **Kitchen** uses the same small grey heading and boxed rows as the zones, three across on a
  tablet or till. Show one row per station with its live status, such as “Bar · Collect 2 min ago”
  or “Pass · 1 to send out”. Tap the row to open the collection list or kitchen screen you could
  open from the zone menu. A kitchen screen stays available even when there’s nothing to collect.
  When both actions apply, show both marks on the same row and offer **To collect** and
  **Kitchen screens** on tap (watcher, 19 Dec 19:55). Omit the heading when there are no rows.

**How it looks.** Each zone is the till's boxed row, `wt-choice-tile size="row"`: bold 17 px name at
the left; at the right end of the same line, the state: a 12 px dot in the state's colour and the word
and minutes in that colour at 15 px semibold ("Forgotten 23 min"), or for "2 ready" and "5 free" grey
regular text with no dot; then the shared muted › (`chevron-right`). Rows are 56 px tall, 8 px apart,
16 px in from the screen's edges. A parked order is the same boxed row on two lines: bold "No. 31" (or
its name), under it in grey "2 Café con leche, Caña · Ana · 3 min" (dishes as the folded-row words in
"Quantities and weights", who parked it, minutes in the Durations format), the amount at the right in
semibold tabular figures, then ›. Group labels are the small grey capitals label. On a tablet or till
the rows sit three to a line, same order, left to right (frame 16).

## 4. A zone's page (frame 2)

**What it does.** The page a home row opens: that zone's room map. The list is no longer on this page:
it is Bills (§8). Swiping, and the arrows at the ends of the paging dots, still step through the
zones, as today; the zone dropdown goes. Everything on the map (tables, Key, badges, the jobs list) is
unchanged.

**How it looks.** A 60 px top line on the white surface with a hairline under it: the zone's name at
the left in 18 px semibold, nothing at the right. Frame 2 draws a Map | List switch at the right; it
goes (§8). Below it, the map as today; the paging dots and arrows above the bar.

## 5. Taking the order first

### 5.1 The order with no place (frames 4–5)

Menu opens a new order titled **New order**, with the menu up. A device set to start on the menu
(§7) opens here after sign-in. Dishes are added and grouped under their courses as on any order, but
a course heading shows no "sends now" or "held" until the order has a place, because that depends on
the place (§5.6). On a phone the foot is **Pay** and **Send**, no Menu button (the bar's Menu
replaces it); the starting zone determines the main button (§5.9).

### 5.2 The menu (frames 4, 9)

The menu's top level shows the category tiles only. **Opening a category shows every dish inside it on
one page**: each sub-category is a heading with its dishes under it, instead of a further folder tile
to open. A row of shortcut buttons under the breadcrumb scrolls to each heading. A sub-category inside
a sub-category is a heading too, in order. This applies wherever the till's menu is shown, on any
order, at every width.

**How it looks.** The breadcrumb as today ("Home › Coffee & tea", teal then bold). The shortcuts:
36 px outlined pills, 14 px semibold, 8 px apart, one per sub-category in menu order, scrolling
sideways when they do not fit. Each heading: the small grey capitals label (13 px, 0.06 em spacing),
14 px above its tiles. Tiles as today: three to a line on a phone, four on a till, the category's
colour, name and price, the teal count badge. On a phone the menu sheet stops at the bar.

### 5.3 Send asks where (frames 6, 17)

Send on an order with no place opens **Where does it go?**, a sheet with the order's dish count and
total under the title, and three rows:

- **A table** — at the end, how many tables are free ("8 free") — §5.4
- **An open bill** — how many bills are open ("11 open") — §5.5
- **A name** — the counter it will go to (the device's default, §7) — §5.7

Nothing goes to the kitchen until a place is chosen, because routing needs it. Send on an order that
already has a place (a table's order, one taken from a table) is unchanged: no sheet.

**How it looks.** The till's step sheet, rising from the foot, ending at the bar. Title 18 px semibold,
the grey "4 dishes · €8.20" under it. Rows are `wt-menu-row` with a leading icon (a menu about one
thing, the order): A table the two-people icon (`guests`), An open bill the receipt icon, A name the
tag icon; the muted value and the shared › at the end. On a till it opens inside the order column,
with the menu still usable on the left (frame 17).

### 5.4 A table, then guests (frames 7–8)

**A table** lists only the free tables, grouped by zone in the venue's order, the device's own zone
first, with **Find a table** at the top to narrow by name. A table with people at it is under An open
bill. Choosing one asks for its **guests** on the till's keypad, as seating does today, with **No
guests** to skip the count. Choosing the table seats a party there, exactly as tapping that empty
table on the floor does; the order becomes that party's bill (the same move as "A Counter order sent
to a table becomes that table's bill", §9).

The keypad's main button reads **Send n** when nothing at that table needs checking (the order then
sends at once, §5.6) and **Seat** when it does.

**How it looks.** The step sheet with the shared back arrow and the title "A table". The filled
search field with the search icon. Zone labels in small grey capitals; tables as 56 px outlined boxes
with 8 px corners, five to a line, bold name centred. The guests step: back arrow, title
"Terrace 2 · Guests", the number large (44 px) and centred, the till's one keypad (square outlined
keys, Clear, the erase key), then No guests (secondary) and Send n or Seat (main) side by side.

### 5.5 An open bill (frame 11)

Every bill still open, tables and named orders together, newest first, each with its place and how long
it has been open, and its amount; **Find a bill** at the top. A table with two bills lists each.
Choosing one adds the order to that bill, then §5.6 applies.

**How it looks.** The step sheet, back arrow, title "An open bill", the filled search field. Each bill
is `wt-answer-row`: the bill's name bold (a table's name, or the order's name), under it in grey its
place and time ("2 guests · 25 min", "Downstairs bar · 13 min"); the amount at the right in semibold
tabular figures.

### 5.6 When the place changes the order (frame 10)

Once a place is chosen, the till works out what the order does there. **If every dish would go out now
and no price changes, it sends at once.** Otherwise it shows the order under its new place, with the
usual course words ("sends now", "held") and an amber line at the top, **"Placed at Terrace 4. Check
before sending."**, and the waiter presses Send again. Two things count as something to check:

- a course in the new order would be held (because of what that bill has already had sent);
- a price the place changes (the place's own prices, and A1523's cover charge and zone supplement once
  they exist): the old price struck through beside the new one, and the dish's second line naming the
  reason ("Terrace price").

_2026-12-22. The [zone menu decision](../../backlog/service-periods.md#decisions-and-deliberate-limits)
replaces the proposed cover charge and supplement with the menu’s full price._

**How it looks.** The order screen as on any table, titled with the place. Under the top line, the
amber notice band (the warning tint, amber text 15 px semibold, the ⚠ icon). A changed price: the old
amount 13 px grey struck through, then the new one in amber semibold. Pay greyed until it is sent, as
on any table order.

### 5.7 A name (frame 12)

**A name** is the Counter's own Send check, reused piece for piece (the Counter entry's "The one
check"): **Name for collection** (required), then, only where they apply, **Which counter?**, **Eat
here or take away?**, **Allergies?** and the kitchen-closed part; **Cancel** and **Send n**.

- **Which counter?** shows only when the venue has two or more counters and this device has no
  default counter (§7).
- **Eat here or take away?** is asked only for an order going to a counter or with no place, and only
  where that zone or department has the question on; never once a table is chosen (owner's words, §1).

**How it looks.** As the Counter's check today: each question a small grey capitals label ending in ?,
two side-by-side choice tiles under it, the chosen one with a 2 px teal edge on the field colour; the
name the standard filled field with its *.

### 5.8 After Send or Pay (frame 9)

> **20 December 2026 · A2143.** The owner chose “Remove every such message”.
> This replaces the confirmations in frame 9 and §6 (A2110, frame 1b), including the
> toast listed among the shared pieces below. Sending and parking leave no confirmation.
> You can still find the numbered order in the Parked list.

The device's start setting (§7) decides where you land. **Starts on Menu:** a blank new order with
the menu up. The return screen shows the result without a success message (owner, 20 December 2026, A2143, superseding frame 9). **Starts on
Floor:** the page of the zone the order went to (for a counter, its list).

### 5.9 Pay first or pay later at a counter (frames 13–14)

For an order with no place, or at a counter, the counter's own setting picks the main button and the
other stays beside it, smaller:

- **A counter paid first:** **Pay €x** is the main button. **Send** beside it sends the order with no
  payment and keeps it open to pay later. Anyone may use it.
- **A counter paid afterwards:** **Send n** is the main button; **Pay €x** beside it settles at once.

**20 December 2026, A2110.** For an order with no place, Menu and Pay use the starting zone
or the first selected zone. At 22:28 the watcher applied the owner’s 16 December rule in §1
to dining rooms and chose **Send** as the main button, with **Pay** beside it (Lane H,
`questions.md`). The owner’s rule covers counters. With just one counter, **A name** shows
that counter and skips **Which counter?** (A2110 6d).

**How it looks.** The foot's two 52 px buttons: the secondary one at the left, the main teal one at
the right and wider (1 : 1.3).

## 6. Leaving an order parks it (frame 1b)

There is no Park button. **Leaving an order that has unsent dishes parks it at once, with no
question** (tapping Floor, Menu, the third button or More, or a device going to sign-in):

- an order with a table keeps its unsent dishes on that table, unsent, as the floor's "not sent" mark
  shows today;
- an order with no place gets a number and stays in the zone where it started (§5.9).
  Room orders appear under Parked on home.

A parked order shows under Parked on home (§3) and in its counter's Parked list. Opening it brings it
back as it was; Send then asks where (§5.3) if it still has no place. **Discard** stays in the order's
⋮, red, last. This replaces the Counter's "Leave this order?" sheet (Park, Discard, Keep ordering) and
its Park button.

## 7. The device chooses (frame 15)

In More › This device, two settings join the existing ones:

- **Starts on**: **Floor** or **Menu** — where the device opens after sign-in and lands after Send or
  Pay (§5.8).
- **Counter for named orders** — the device's default for collection (§5.7). Not shown when the
  venue has one counter: that counter is always the default. With several counters and none chosen,
  A name asks Which counter? each time.

Until the setting is available, a starting counter handles collection. With several counters
and a room start, choose one under **Which counter?**. If a dish costs a different amount
there, check the price and tap **Send** again.

A device profile can limit both choices, as for the device's other settings (choices live on the
device; the profile sets limits).

**How it looks.** Starts on: the small grey capitals label and two side-by-side choice tiles. Counter
for named orders: the label, then a `wt-menu-row` naming the counter with ›, opening the list of
counters the device can use.

## 8. Bills: the list, all zones or one

> 28 December 2026. [A2540, PR 2a](../plans/2026-12-27-a2540-bills.md#pr-2a--bills-in-the-bar) replaces this section, including the Preparing group, with one searchable Bills page.

**What it does.** The bar's third button, **Bills**, is today's list view, taken out of the zone page
and given its own button: **Floor** is the maps, **Bills** is the list. This is what Square's **Orders**
button opens (a list headed "Todos los pedidos": every active order from every zone, each with its
place, amount and state). The owner's words: "yes, it's just a list of open orders and their states,
across all zones by the looks of it", then "so maybe orders is list mode, and you can look at all
zones or filter by zone, just like with floor plans".

- **It opens on All zones**, every time, as Floor always opens home: every open bill in every zone,
  under a heading for each zone in the zones' own order, then the Parked group (§6), whose parked and
  named orders belong to no table. Free tables are left out here; the maps show them. A zone with no
  open bill has no heading.
- **One zone at a time, as on the floor.** Swiping, and the arrows at the ends of the paging dots,
  step from All zones through each zone and back round; the dots count All zones as the first page.
  One zone shows today's list for that zone, unchanged, free tables included.
- **Find a bill** sits at the top of All zones and opens today's Find a bill, which also finds
  closed receipts.
- **A tap** on a bill does what it does in today's list.

**How it looks.** No new drawing: the rows are today's list cards (`floor-list-cards`), unchanged,
with the table's ring, its alert word and colour, its guests and its amount. A parked or named
order's card is drawn as the Counter's row for it already is on home (§3). The top line is 60 px on
the white surface with a hairline under it, as a zone's page (§4): "All zones" or the zone's name at
the left in 18 px semibold. Under it, on All zones only, the filled search field "Find a bill". Each
zone's heading is the grey group label home uses for Parked. With no open bill anywhere, All zones
shows one muted sentence, "No open bills", centred, as every empty list does. Bills is teal in the
bar on every page of it.

## 9. What this builds on, and what it reuses

**Depends on.** Choosing a table or an open bill for an order with no place is the move in "A Counter
order sent to a table becomes that table's bill" (backlog, owner, 10 Dec 2026): a free table gets a
new party, a seated party gains the bill, the bill keeps its payments. Build that move once and use it
from §5.4 and §5.5. Routing an order to stations needs its place (owner's words, §1); nothing here
changes routing, it only makes sure a place exists before Send.

**Reused, not redrawn.** `wt-choice-tile size="row"` (home rows, parked rows); `wt-menu-row` with
leading icons (Where does it go?, This device); `wt-answer-row` (An open bill); the till's step sheet
and its back arrow; the till's one keypad (guests); the Counter's Send check (A name); the order
screen's course headings, words and foot; the shared search field; the till's toast; the floor's alert
ranking, words and colours; today's ☰ sheet (More); today's map, list, Key and paging (a zone's page);
today's list cards (Bills). New pieces: the bar, the menu's sub-category
headings and shortcuts, the amber "check before sending" band on an order, the struck-through changed
price.

## 10. What this replaces

For lane P, which keeps DESIGN.md, these rules change (each PR says so in a `Design rule change:`
line):

- The order screen's ⌂ (DESIGN.md "Top bar and title row", the till's one-line top) goes; ⌂ named
  after a Counter goes with it.
- "No bottom bar on a phone or a till" on the order screen (A2043) is reversed: the bar is on every
  till screen.
- The floor's bottom bar (zone dropdown, the other view's button, ☰; "The till's ☰ menu and bottom
  bar") becomes the bar of §2; the list view becomes Bills (§8), so the Map | List button and each zone's remembered choice of map or list go; Help moves into More on a wide
  screen.
- All zones' cards and room maps, and the zone sheet's role as the way between zones, give way to home
  (§3).
- The Counter's "Leave this order?" sheet, its Park button and the phone foot's Menu button go (§5.1,
  §6). The Counter order screen's ⌂ "goes back to the list" goes with ⌂.
- The till menu's folder-within-folder browsing inside a category gives way to headings (§5.2).

## 11. States and sizes to check

- Home with many zones on a phone: the rows scroll; Parked follows the last counter. With no parked
  order the Parked label is not shown.
- A long zone name with a long state ("Forgotten 1 h 23 min"): the state keeps its line end and never
  wraps; the name wraps to a second line.
- A parked order whose dishes do not fit: the dishes shorten with "…" first, as the Counter's rows do.
- Spanish and Catalan words in the bar fit four buttons at 360 px.
- Bills with no open bill (the muted sentence), with more bills than fit (the list scrolls; the
  search field stays at the top), and with one zone only (All zones and that zone are the two pages).
- Both themes, and phone (390 and 360 px) and till widths, for every frame.
