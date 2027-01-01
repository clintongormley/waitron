# Station service

When a guest needs special care, you need to know which dish is theirs and what to avoid.
Record the guest and assign their dishes through the table's
[allergy window](products.md#table-allergies). The station receives those instructions with its work.

To practise a card payment on a Demo or Prepare box, use the [Demo card reader](card-readers.md#demo-card-reader).

For whole or part payments at a table, open **Pay** and use the [payment window](table-service.md#pay-window).

To split a Counter payment between guests, follow [Share a Counter bill](table-service.md#counter-part-payments).

After the final payment, follow [Choose documents after paying](table-service.md#settlement-document) to print or email a receipt.

## Prep station {#device-station}

In **Devices**, edit the till you use to take orders. Under **Is this till at a prep station?**,
choose a station. Its dishes are made right there. They don't print a ticket or show on kitchen
screens. Choose **No** to send dishes to the kitchen as usual. Set this for each till separately,
even when they share a profile.

On kitchen screens, including **Make now**, read the extras under a dish per portion.
If **2 × Lime** and **250 g Cheese** appear under **2 × Croquette**, you need four limes and
half a kilogram of cheese in all.

The Counter preview and printed kitchen tickets also show extras per portion. The amount follows the name, as in **Lime × 2**.

## Retry a counter send after a lost reply {#counter-send-retry}

If the till cannot confirm a counter send, retry with the basket unchanged. When the first send
already reached the box, the retry returns its original result and moves the till on as placed.
It adds no second station ticket or collection-number slip. While the box is out of disk space,
the retry is refused and the till says the order was not saved, even if the first send already
reached the box.

## Read the allergy copy with its dish {#allergy-copies}

An assigned dish carries the guest's name, the allergens they avoid and their station note.
For example, Alex avoids Milk and asks for a separate pan. Alex's dish shows that block beneath it,
and its ticket or screen card has an allergy marker. A separately routed extra carries the same
guest's instructions to its own station.

On Station, you can still read the warning under the dish after you mark it **Ready**.

For a shared dish, read **For the table**. If May avoids milk and eggs and the dish contains
only milk, you see May’s name with milk. The list includes matches from extras. At the counter
you see the same list without the table heading. With no matches, the dish carries no warning.

Look for **For Alex** and read the full list under **Allergies**. **Sent anyway** means the
waiter confirmed the same clash for Alex, including the specific kinds of nuts or cereals.
A clash can still exist without that label. For example, an extra might have changed since
the waiter confirmed the order.

A printed ticket lists the allergens each dish declares on a
**Contains** line beneath it. An extra made with the dish lists its own after the extra's name; an extra made at another
station lists them on that station's ticket. No **Contains** line, like missing
nutritional information, does not establish that a dish is suitable. Check it with the waiter
before preparing it.

The guest's block keeps the instructions the station first received: later guest or menu
edits do not silently replace it on the dish card, the pass or a reprint. A dish's **Contains**
line shows its published allergens when the ticket was made; a reprint reads them again.

## Read and acknowledge a correction {#corrections}

If the waiter changes instructions for a dish your station still has to prepare or hand over,
you receive an **Allergy changed** notice with the new block. If you remove an assignment, the dish becomes shared.
You receive **Allergy removed** when no warning remains. Configured station
printers receive a correction slip as well.

Adding or removing an extra, or correcting a dish's allergens with **Update now** in **Edit product**, can change a
dish's clash warning too. If the warning changes for work
your station still holds, you receive a correction while the original copy stays with the dish.

A name change also brings a correction if the name appears in the warning. A **Moved** slip
shows the current warning. When a bill moves to the counter without an allergy answer, the kitchen
keeps the last shared warning without the table heading. The first answer there also applies to
dishes still outstanding from earlier rounds.

Read the correction alongside the original dish before you acknowledge it. For example, changing
Alex's note to Fresh tools leaves Separate pan on the original card and puts Fresh tools in the
notice. Acknowledging dismisses the notice; it does not rewrite the original card. An unacknowledged
allergy notice remains available across a box restart or a new business day.

A correction covers only the quantity still to serve. Fully served or cancelled work receives no
new allergy notice. If a dish moves to another station, its original copy follows it, together
with a correction when its current instructions differ.

Changing or removing the order's station note gives your station one notice listing every dish it
affects, and **Got it** clears it. Each station printer prints one slip listing the dishes of the
stations it serves. A party with more than one affected bill gets one notice per station and one
slip per printer, listing those bill numbers. Read the list before acknowledging it.

If **Got it** is refused because the box is out of disk space, the notice stays on screen.
Tell a manager and keep using its instructions until you can acknowledge it.

## Match changed names to the original orders {#party-names}

Correction slips show the party's current name beside the order number. If staff name, rename or
clear the name of a party with station work still outstanding, each affected printer receives a
**NAME CHANGED** slip. Match its order numbers to the original tickets and use the name shown after
**Now**. This slip changes the name; it does not ask you to cook the food again.

## Keep advance HOLD instructions with the work {#held-work}

On a fully held card, read **Table allergy** under the heading. It lists each guest who reported an allergy and the allergens they avoid, even if none of the dishes contains them. If the waiter changes an answer, the band shows the new answer. The band leaves out guest notes. While a dish is held, you can see a guest’s note on their dish only if the station has received an advance HOLD ticket.

A held dish can reach a station on an advance HOLD ticket. That station keeps the allergy copy
sent with that ticket and receives corrections while its work remains unserved. A station that
has received no advance ticket takes its first copy when the dish is fired.

A station set to **Print held groups in advance** when a group is held receives its HOLD ticket;
another station set so may start getting the group's HOLD paper later: a HOLD ticket when a held
dish is moved to it, or a HOLD CHANGED slip when a held dish is added to the group there. A station
that has the group's HOLD paper keeps getting it, its corrections and the ticket marked FIRE, even
if its switch is turned off. Any other station prints its part unmarked when the group is fired,
including on a shared printer: only the sections that already received HOLD paper are marked FIRE.

Firing held work at the same station does not duplicate an existing allergy correction.

## Read a group's heading on station paper {#group-headings}

On station paper, a group's heading names the courses of the dishes printed under it, in course
order: **GROUP 3 · STARTERS, MAINS**. A reprint shows them as they are when you reprint.

## Reprint the original, then check its notices {#reprints}

Waitron doesn't print a ticket still in the queue once every dish on it has been served or cancelled. A reprint you ask for still prints. A ticket already sent to the printer can come out late, so check whether its dishes have been served or cancelled. A cancellation, a move, an order note or a change Waitron couldn't match to a ticket can print without the original ticket.

A reprint repeats the original allergy block. It does not issue another correction notice, so
check the station's outstanding notices separately. Splitting dishes between bills keeps the
copies with the resulting station work; it does not replace the guest's instructions.

A reprint's heading shows when it was reprinted (`*** REPRINT 15:20 ***`). The time on the right
shows when the first dish was sent. Read both times in your venue's
time zone.

## Keep food visible until service ends {#service-lifetime}

A paid bill can still have food waiting for its guests. The pass and its monitor keep that food
visible until you mark it served or finish the table's service; food on a paid bill you
move to the counter stays until the order is handed over (below). The pass has no separate Done or Away action. Ready dishes keep their Ready label and late flags while they wait to be served. If tables have joined another
party, their paid bills' food stays on the pass until the surviving party finishes.

On the table, a ready dish stays **Ready** in its detail window until you mark it served.
The sent dishes at the top of the order show how long each has been ready, so you can see what
still needs serving. **Serve all** in a fired heading marks the dishes under it served.

Use each station’s ready chip on **Tables** to choose what to collect there. A weighed or measured
serving shows **1**, and three whole portions show **3**.
To see one station’s dishes across your table zones, tap **Tables** to open **All zones**.
Under **Kitchen**, tap the station. If you see two choices, tap **To collect**. The longest waits appear first. Tap **Collected** to mark the fully
ready dishes on that row as served. If a dish has parts at two stations, it is ready to collect
once both parts are ready, and **Collected** marks the whole dish served. Tap the row to open the
table’s order. The Floor list’s **Collected** button covers all fully ready dishes at the table.

When you serve one of two dishes on a line, the pass shows the one still to serve. Undo restores
the served quantity without restarting the station's preparation or ready time. A cancelled
quantity no longer counts as food to serve, even when its charge stays on the bill.

A counter order stays visible after payment until you collect or close it. When you move a
table's paid bill to the counter, it becomes such an order:
each station with a dish still to come on it is told it moved to the counter, and prints a **MOVED**
slip when its **Print a slip when sent dishes move table** switch is on; the food stays
on the pass until the order is handed over. Each pass handles only the stations and service zones
assigned to it; another station's dish on one of its cards shows dimmed, unless the pass hides
other stations' dishes (see [Work the pass](kitchen-service.md#pass-screen)).

You choose when to request cooking from the till. There is no venue-wide firing mode.

To set when the station marks dishes as **Late**, **Overdue** or **Forgotten**, edit the station in
**Prep stations** and open **Station screen**. Use − or +, or type the minutes. Set each time higher than the one before it.
**Ready warning after** counts from when a dish is ready. The table’s **To collect** row is highlighted after that time. See
[See which tables have food ready](table-service.md#ready-bar).

To set up a new station, open **Prep stations** and choose **Add a station**. Open **Tickets**,
**When it is closed** or **Station screen** to change those settings before you save.

Open **Tickets** in the station editor to choose how identical dishes print, whether held groups
print in advance and when a sent dish can be changed. The fields are
**Identical dishes on a station ticket**, **Print held groups in advance** and
**Changes after sending**: **Not allowed**, **While held**, or
**While held or waiting**. Use **Held at the pass** to choose whether its dishes wait for the pass
to fire them. See [Make a station wait for the pass](kitchen-service.md#station-waits).
**Close for today** starts with the station chosen under **When closed for the day, send its dishes to**.
A dish that went to no station, with no extra
that went to a station of its own, can be changed whatever the stations allow.

If you’re a supervisor, [choose a station in the Calendar](opening-hours.md#station-hours) to
check its **Changes after sending** rule.

## Work the station screen {#kitchen-screen}

Tap **Tables** and tap your station under **Kitchen**.
If you see two choices, tap **Kitchen screens**. Its name appears at the top. Tap another station above the board to switch, or use the
back button to return to **All zones**. Swipe a row with a faded edge sideways to see more stations
or columns. With a keyboard, use the arrows to find the station and
press Enter or Space to open it.

When a station has dishes waiting or being prepared, **Kitchen** shows how many are **cooking**.

The station screen shows a card for each group of dishes a table sent, and one for each counter
order. Look for the table’s short name or **Counter** at the top. The order number is below it.
If you offer online collection at more than one counter, the card and kitchen ticket show which department the guest chose.
On a card with several bills, find each order number beside its table or label.
A takeaway order's card heading, and its kitchen paper, say **Take away**, so
pack it. A card sits in the column of its least advanced dish, **Waiting**, **Preparing** or
**Ready**, with the card that has waited longest first. Its minutes count from when its first dish
was sent to this station. On **Ready**, the minutes count from the last recorded ready time. Tap a column's heading, which shows how many
cards the column holds, to collapse it to a narrow strip that keeps its name and count
(**Ready · 3**); tap it again to open it.

Tap **Start** when you begin a dish and **Ready** when you finish it. If a row shows several
portions, its button moves them together. **Start all** starts the dishes still waiting.
Once they’re cooking, **All ready** marks the remaining dishes ready.

If you finish a dish by mistake, tap **Undo** beside it to return that row to **Preparing**.
In the **Ready** column, **Back to Preparing** returns every dish on the card.

After you press a card’s button, you have five seconds to tap **Undo** at the bottom of
that screen. Only the dishes you just moved go back. If another cook has since moved
a dish, it stays at its new step.

Watch the whole border and the minutes label. They turn amber
and then red as dishes wait. Green marks Ready while the card is within its late limit. A
forgotten card’s border pulses when the device allows motion.

Before anyone starts a dish on the card, tap **Move…** and choose another station.
You can move dishes on hold too.
Check the names before you confirm. If the box refuses one bill, the window lists
that bill’s dishes and any still waiting to move.

A card whose dishes are all held is dashed and shows no minutes. It says **Held by the waiter**
until the waiter [requests cooking](kitchen-service.md#request-cooking), and **Waiting for the
pass** once the waiter has asked for every dish on it and the pass has not yet fired it. At first it
sits at the bottom of **Waiting**, under a **Held** heading that shows only while something is held;
if the screen shows the **Held** column, it sits there too.

The first column, **Overview**, lists each dish waiting or being made with how many, so you can see
at a glance how many of each to start. Under the count you see how many more are held
(**Pork shoulder 1** with **2 held**). Dishes with something to make come first, and the heading shows how many
of them there are. Overview is a column like the others: tap its heading to collapse it, and move or
hide it in **Columns**.

Where the screen is too narrow for the columns switched on, it shows one column at a time, and the
columns become tabs in the same order, each with its column's name over its count. By default a held card takes no column of its own: its
**Held** heading sits inside **Waiting**. The first tab is chosen until you tap another. A hidden
column has no tab, and a collapsed column's tab still shows its cards. Opening a collapsed column
can leave the others too little room: the screen then turns to tabs and shows the column you opened.
To see the columns side by side again on that screen, hide columns in **Columns** until they fit. A
tab whose column holds a late card has a red bar under it; a collapsed column holding a late card
has one across its top.

On a kitchen display, open **☰ → Stations**. When you control more than one station, choose
**Tabs** to work one station at a time or **Merged** to see all your work together. In **Tabs**, the
number beside each name is how many dishes are left to make. A red dot warns of late work. A red
dot with a halo marks forgotten work. The halo flashes unless you use reduced motion. If tabs run
off the screen, the most urgent warning on each side appears at that edge. Related dishes from your other controlled or watched stations appear under **Also on this order**.
Printer problems and order changes from your controlled stations stay visible on every tab.
In **Merged**, each card names the station preparing those dishes. On that board, the dots beside a dish in **Overview** show which stations share its total.

In **Merged**, tap the station name with a down arrow above the board and choose **Close for today**
or **Open for today**. The number beside an open station counts dishes left to make.

Use the close or open button for the selected station. In **Tabs**, the button names the station,
as in **Close Kitchen for today**. Tap **Columns** to arrange that station’s columns. On a till
you also see how many cards are late.
The **Columns** window lists **Overview**, **Waiting + Held**, **Waiting**, **Held**,
**Preparing** and **Ready**. Use the arrows to change the order of the columns, and **Show** to
show or hide a column. At first the screen shows Waiting + Held (headed **Waiting** on the screen),
Preparing and Ready. A wide screen also opens with **Overview**. On a narrower one, you can show it in **Columns**. If you also show the separate **Waiting** column, look for
**Waiting + Held** on the combined column. A screen wide enough can show **Waiting** and **Held**
as two columns instead: switch both on and switch **Waiting + Held** off. While the screen has any
card, a column switched on is drawn even when it is empty. Two columns switched on that hold the
same cards both show them: with **Waiting + Held** and **Held** both on, a held card shows in both. Each change
shows at once; **Done** closes the window. This device keeps the order, the columns shown and the
collapsed ones, for each board, even after the screen restarts. A hidden column's cards still count
in the row. With every column hidden, the row and **Columns** stay, so you can bring a column back.

Each card carries its order's station note and any printing problem. On a till, a card also offers
**Reprint**, and **Collect** once its order is paid and waiting to be collected; a station screen
that nobody signs in on shows neither.

If a dish correction slip fails, use **Reprint** on the till to see which dishes are still on
the order. The warning clears once the new ticket prints at that station on the same printer.
If the card has gone, open **Printers** and choose **Reprint** on the failed slip to resend it
to its original printer. Failed allergy slips show up in the printer alert. Open **Printers**
and choose **Reprint** on the failed slip to get the updated instructions on paper.

A dish leaves the station screens as soon as the waiter marks it served; one served in part stays,
showing only what is left.

On a kitchen display, open **☰ → Stations** to decide what you work on here. Choose **Control** for
stations whose dishes you prepare, **Watch** to see related dishes under **Also on this order**, or
**Off** to hide a station here. For example, control Kitchen and watch Deli prep to see how its part
of the same order is coming along. If you only watch stations, you see their orders on the
**View only** Pass display. The choices are saved on this device. Without **Marks dishes ready**,
you can watch stations but can’t control them. To turn the last visible station **Off**, first
choose **Watch** or **Control** for another station.

On the till’s Station screen, **Goes with Grill and Pastry** means those stations have dishes for
the pass in the same group. The station editor’s **Also list the order’s dishes from other stations**
switch applies to tickets and the till’s Station screen.
[Make a station wait for the pass](kitchen-service.md#station-waits)

## Work the pass {#pass-screen}

Open **All zones** and pick **Pass** or **Pass display** under **Kitchen**. Scroll down to see the columns, or tap **Columns** to change which ones you
see. Use the back button to return to **All zones**.

When dishes are ready to leave the pass, **Kitchen** shows how many are **to send out**.

The pass shows a card for each group of dishes a table sends, across all of its bills, and one for
each counter order. At first it shows the columns **To fire**, **In progress** and **Ready**, and a
card moves along them as its dishes do. A card whose dishes are all held sits at the bottom of
**To fire**, under a **Held** heading that shows only while something is held; if the pass shows the
**Held** column, it sits there too. A card is in **To fire** while it has dishes waiting for this
pass to fire them, in **In progress** while its dishes are at their stations, and in **Ready** once
every dish is ready. **Overview** is hidden until you show it in **Columns**, and then comes first.
It leaves out dimmed dishes and counts the rest as the station screen's does, with dishes held or
waiting for the pass shown under the count as **held**.

Find the table’s [short name](table-service.md#short-names) at the top, such as **T4** or **T4+T5**
for joined tables. Find the order number below it. On a card with several bills, each order
number sits beside its table or label. A card waiting to be fired has a dashed border. Look for **Held by the waiter**
until the waiter asks for it, then **Asked 1 min ago** in the heading. **Ready 3 min** counts from the
last dish’s ready time.
Watch the whole border and the minutes label for amber and red as dishes wait. A late Ready card
also turns red. A dish sent too long ago says
**Forgotten**. On a till the row above the columns counts the red cards (**2 overdue**). Each dish shows
its state and station, such as **Preparing · Grill**. A dish still on hold says **Held**
when another dish on the card has been sent to prepare or is waiting for the pass.

A dish whose [station waits for the pass](kitchen-service.md#station-waits) is not cooked until
the pass fires it. When the waiter
[requests cooking](kitchen-service.md#request-cooking), its card moves to **To fire** and the dish
says **Waiting for the pass · Grill**. Tap **Fire** on the card to send its dishes that wait for
this pass to their stations; the card then moves to **In progress**. If the table changed since the
screen last read it, nothing is sent. The screen says **The action did not go through. The screen
has been refreshed.**

If a dish waiting for this pass says **Grill is closed for today: this dish can't be sent**, **Fire** is off for the
whole card. Move the dish to another station from the till or open Grill for today.
An extra sent to its own station may say **Grill is closed: Fire still sends it there**.
That extra doesn’t block **Fire**.

Nothing this pass covers is dimmed until a station it covers waits for the pass, or one of its cards
holds a dish it covers that was sent to wait for the pass. While either is so, its dishes that wait
for this pass show in full, and the pass dims the dishes of its stations that do not wait and dishes
sent before their station began waiting: they say, for example, **Preparing · Already at Bar**. A
dish from a station or service zone this pass does not cover shows only on a card that also holds a
dish this pass covers, and is dimmed when drawn; while it waits for its own pass it says **Bar: waiting
for its pass**. Dimmed dishes are there for information only.

In **Device profiles**, choose one screen and its stations and zones. Every device using that
profile inherits these choices. For a pass view or pass display (view only), turn **Show other
stations' dishes on the pass** off to hide dimmed dishes. Use **Columns** on the pass to choose
and arrange its columns.

When switching to the pass, wait for the Pass board to appear before you tap **Ready**.

On each card **In progress**, tap **Ready** to mark its sent dishes ready at every station,
including dishes this pass hides. This covers the whole card, including counter orders and dishes
without a course. Dishes still held or waiting for the pass stay as they are. To use **Fire** and **Ready**,
[set up the device profile](kitchen-service.md#station-waits).

After you tap **Fire**, you have five seconds to tap **Undo** on that screen. If a cook
has already started a dish or a printer that got the ticket is switched off or deleted,
the card stays as it is. When you undo **Fire**, the card returns to **To fire**.
Each printer that got the ticket prints **FIRE CANCELLED · HOLD** for each dish,
with the current allergy warning, if any. Identical dishes can share a slip.
If you fire again, a changed allergy warning
can print again.

After you tap **Ready**, you have five seconds to tap **Undo** on that screen. Each dish
returns to its previous step, including dishes at hidden stations. Dishes that were already
ready stay ready. If someone has since served or moved one of the dishes you marked ready,
the whole card stays as it is.
A change to the table, such as adding a course, can also prevent you from undoing Ready for a course.

On a till, a card that is not held also offers **Reprint** for each of its bills.

A dedicated **Pass display** shows **View only** and opens with **To fire**, **In progress** and
**Ready**. Tap a heading to collapse that column for this visit. The board keeps its work visible
when it opens again. In the device profile, choose **Pass** or **Pass display**. On a narrow
Tables screen, open **All zones** and choose **Pass** or **Pass display** under **Kitchen**. On the till, both views have **Columns** and keep your saved layout.

Tap a column's heading to collapse it to a narrow strip that keeps its name and count; tap it again
to open it. **Columns**, at the end of the row above the columns, lists **Overview**, **Held + To
fire**, **Held**, **To fire**, **In progress** and **Ready**: the arrows move a column up or down the
list, which is the order the pass shows them in, **Show** shows or hides it, and **Done** closes the
window. **Held + To fire** is the column headed **To fire** on the board, with held cards at its
bottom. A screen wide enough can show **Held** and **To fire** as two columns instead: switch both on
and switch **Held + To fire** off. A column switched on is drawn even when it is empty. Two columns
switched on that hold the same cards both show them: with **Held + To fire** and **To fire** both
on, a card to fire shows in both. This device keeps the order, the columns
shown and the collapsed ones, for each board. Only when the columns switched on do not fit the
screen does the pass show them as sections of one list, in the same order; you collapse a section by
tapping its heading.

## Change the text size or get help on a kitchen screen {#kitchen-help}

To read the board from farther away, open **☰ → Text size** and choose **Large** or **Extra large**.
Choose **Normal** to go back. The setting stays on this device when you switch boards.

On **Station** or **Pass**, open **☰ → You**, choose your name and enter your PIN. You can
check your schedule, change your PIN, language or phone number and, if your venue uses clocking,
clock in or check your hours. Your language applies inside **You**. The board keeps its own language.
Tap **Done** to return to the board. The window closes after 30 seconds without activity.
**Pass display** has no **You** menu.

On a dedicated kitchen screen, open **☰** at the end of the top row. Use **Language** or **Theme** to
change how the screen looks, or tap **Help** to turn help on. **?** marks show on the first card and
where **Columns** is offered, on **Changes to
orders** while there are changes to read, and beside **Stations I control** in the **Stations** panel when it offers a choice of layouts. On the pass they also show on the first **Ready**. Tap
a mark to read a short note
about that part; some notes link to this guide. The rest of the screen works as usual while help is
on.

If the kitchen screen is showing a notice in place of its board, **Help** is the circled question
mark in the corner.

Help goes off by itself two minutes after the screen was last touched, and a guide page opened from
a note closes with it. Tap **Help** again to turn it off sooner. A till's **Prep station** and **Pass**
screens show the marks on the board. There, help goes off when the till locks.

## Identical dishes share a row {#identical-dishes}

When two burgers reach the station and are still identical, you see one row labelled **2 × Burger**
on the station screen and at the pass. Use the station button for that row to start or finish both portions.
Dishes with different extras, notes or stages appear on separate rows.

Set **Identical dishes on a station ticket** to print one line of 2 or two lines of 1. That setting
also applies to cancellation slips from **Finish table**. The **Also on this order** list and
corrections such as **HOLD CHANGED** print identical dishes together. Weighed dishes always print
one by one.

## A dish sent after last orders {#after-period}

To set when each station takes its last orders for a period, open [Periods](opening-hours.md#periods). In **Prep stations**, open **Routes**, choose a cell and select **A different station at certain times**. Then use **Any other time, and after last orders** to choose the station for times outside the listed periods.

On the till, an unsent dish whose period ended earlier the same business day shows a warning sign
and **Lunch ended**. A dish whose station has stopped taking orders shows **Kitchen closed**, with
the station's name.

When you send a table order with marked dishes, **Kitchen closed** lists them together, including
drinks from the bar. The order check at the counter uses the same list.

At a table, answer the allergy question if it appears. If the kitchen or bar has agreed,
choose **Send anyway**, then **Send**. **Remove these 3** takes all three portions off the order.
The rest stays unsent. At the counter the till checks the remaining dishes again.
**Cancel** keeps the order as it was.

If the box spots a closure before the till marks the dish, a separate window names the station,
for example **Kitchen closed at 14:45**. You can also see this window at the counter when you
pay for, send or park an order.

- **Cancel** closes the window and changes nothing.
- **Remove it**, or **Remove them** for several dishes, takes the dishes off the order.
- **Send the rest** appears only when you send a table's New order that also holds dishes that do
  not ask. It sends those and leaves the listed dishes in the New order.
- **Kitchen agreed — send all** carries on with every dish. On a park it reads **Kitchen agreed — save**.

When dishes of several stations ask, each station has its own heading and list, and the button
reads **Stations agreed — send all**. A dish no station makes is listed under its period, such as
**Lunch has ended**.

A dish saved before last orders on a parked counter order asks the same when you place it later;
**Kitchen agreed — send** sends it and **Don't send them** leaves it unsent. An extra added to a
parked dish after last orders asks the same when you place it, even when the station already agreed
to the dish.

Adding an extra to a sent dish after its station has stopped taking orders opens the same window:
**Kitchen agreed — send** adds the extra, and **Don't add them** leaves the dish as it was.

If the till says **A dish's station has stopped taking orders.** without listing dishes, review the
order and remove those dishes before sending again.

A dish that the period now running also sells is not marked and is sent as usual. A dish added on
an earlier business day and never parked or sent shows **Not on sale now** and cannot be sent: at
a table, **Remove** takes it off and **Keep** leaves it in the order unsent, and at the counter you
can take payment only once it is removed.

A dish sent after last orders, once the station agreed, carries a mark. On its station ticket a line
above it reads `** AFTER LAST ORDERS — AGREED **`. On the station screen, the card shows
**After last orders — agreed** above it. A dish sent without asking anyone, such as when a saved counter
bill is paid or a bill moves to a table, carries the mark without "agreed":
`** AFTER LAST ORDERS **` and **After last orders**. On the ticket, a divider ends the run before the
next unmarked dish, and a new group or station heading also ends it.

Each department sets whether sending such a dish needs a manager, or a manager's PIN, with
**Manager's PIN to send after last orders** under **Courses and stations** on its **Details**
tab in the dashboard. Off, anyone who can send confirms with the station. When it is on and the
person sending is not a manager, the till asks for a manager's PIN after the agree button.

## Request cooking from the till {#request-cooking}

For a new venue in Spain, Drinks, Sharing plates, Starters and Coffee fire right away by default.
Mains and Desserts start held for later. Choose the course on each product, then arrange the
table’s new dishes before sending them. At the counter, sending fires all the dishes together.

Request held food from the table's order screen. Station queues and the pass show held courses and groups
without a Fire button. On a station queue, held dishes have no step button.
On the pass, a card whose dishes are all held sits under **Held** at the bottom of
**To fire**, or in **Held** if the pass shows that column. On the table's order screen, a dish says
**At the pass** while it, or one of its extras, waits for the pass to fire it.
Once released, a dish can move through preparation to Ready at its station. A dish whose [station
waits for the pass](kitchen-service.md#station-waits) goes to the pass's **To fire** column
instead: see
[Work the pass](kitchen-service.md#pass-screen).
While the box is out of disk space, moving a dish on is refused. The station says
**Not saved: the box is out of disk space. Tell a manager.** and the dish stays where it was.

Confirm allergy instructions in the table's allergy window before requesting cooking. At a
station or the pass, read the copy already attached to each dish. The station screens do not open
the table's allergy editor. At the station, acknowledge any corrections.

When a held course is due, **Tables** shows its name, for example **Fire the mains**. Open the
table's order and tap **Fire** to send the group to the kitchen or **Snooze 5 min** to come back
to it. Set the warning delay in **Courses** on the dashboard. Choose **Hold · warn as soon as
earlier courses are served** for an immediate reminder, or **Hold · no warning** to turn it off.

## Make a station wait for the pass {#station-waits}

To have the pass decide when a station's dishes are cooked, edit the station in **Prep stations**
and switch on **Held at the pass**. The stations list then shows
**Held at the pass** as **Yes** for it. When the waiter then requests cooking, the station's dishes go
to the pass's **To fire** column, and they wait on the station's screen until the pass fires them.
Switching it on or off decides only where dishes requested afterwards go; a dish already requested
stays where it is. A configuration export carries the setting.

A dish waiting for the pass that moves to a station that does not wait, by hand or when its station
closes for today, starts there at once, and its ticket says **From Grill**. Moved to another station
that waits, it keeps waiting.

A dish that does not wait for the pass starts at once. When its group also has dishes for the pass,
waiting for it or fired by it and not yet served, the dish’s ticket and its card on the till’s
Station screen say **Goes with** and the names of those dishes' stations, such as **Goes with Grill and
Pastry**: send it out with those dishes, not on its own. An advance HOLD
ticket never says it. A ticket says it as things stand when it prints; a reprint checks again.

Only a pass view whose device can press **Fire** releases the dishes. For a station's dishes in a
service zone, that takes both of these:

- Under **Device profiles**, choose **Pass** and include the station and zone in its lists.
  Turn on **Marks orders ready, and fires courses that wait for the pass**.
  On a till, also turn on **Marks dishes ready**. If a POS device profile names a department,
  include the zone under **Where it serves** too.
- Under **Devices**, enable the device and choose that profile. The device inherits the profile's
  screen, stations and zones. A dish whose order has no service zone needs a pass view on every zone.

You can save a station that waits even when no pass covers it. Until one does, **Prep
stations** says so above its tabs, zone by zone, for example: **Nothing fires dishes from Grill in
Terrace: no pass covers them there. Set one up under Devices.** When the venue has more than
one zone, a station no pass covers in any of them gets a single line: **No pass covers
Grill in any zone. Set one up under Devices.** The warning also names a station whose dishes are
already waiting for the pass with nothing to fire them, even once the station no longer waits. It
checks again when stations, zones, devices or profiles change, and every minute.

## Delete a prep station {#delete-prep-station}

Choose **Delete** from the station's row menu. Open each station change to see which products
and zones it affects. The list shows usual stations only. Check which settings will be cleared
before you confirm. Follow any links under **Before you can delete it** to change
the route or device profile. Finish any dishes that are still waiting or being prepared, then try again.

## Choose the language on station paper {#paper-language}

To change the headings on station tickets and collection-number slips, open **Venue settings →
Languages** and choose **Edit**. Change the **Main language** and read **When you save** to see
the language the tickets will use before you save. Station paper is available in English,
Spanish, Catalan, Valencian, Galician and Basque. With any other main language, tickets print in
English. Use **Products and menus → Translations** to edit dish names.

The next ticket, correction or reprint uses the language you saved. A reprint keeps the original
dish names, notes and allergy details, with warning labels in the ticket’s language. To repeat a
failed job with its original wording, resend it.

## Choose where unrouted dishes go {#default-station}

In **Prep stations**, open **Routes** and select the top-left cell, **All categories, Every zone**.
Choose where dishes with no route should go and select **Save**. If a review opens, check which
dishes move and select **Confirm**. To delete the default station, choose another one here first.

Bold names show stations chosen in that cell. Paler cells follow another setting. Open a cell
to see where its choice comes from or to choose a different station there. Ctrl-click a cell
(Cmd-click on a Mac) to open it in a new tab.

On **Stations**, select a row to edit its settings. Follow a name in **Shown on** to edit
that device. For a station other than the default, open **When it is closed**. Choose the station
to offer first under **When closed for the day, send its dishes to**, or leave **Ask each time**
selected.
