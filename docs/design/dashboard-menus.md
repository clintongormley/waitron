# Dashboard: menus, departments and floor plans

Menus, products, units, departments, periods, table QR codes, floor plans, the calendar and bookings.

The rules for every screen are in [DESIGN.md](../../DESIGN.md), and so is what `mockups/`, `till/` and
`shots/` stand for (its "Current drawings"). A Pattern named here without a file is in this file or
there; the list at the top of its Patterns says which file holds which. Who decided each point:
[design-decisions.md](../developers/design-decisions.md#dashboard).

## Current drawings

- **Menus and Set menus lists:** `shots/menus-list-tabs-desktop.png`, each tab read as its own page.
  Spec: `2026-11-24-menus-list-tabs-design.md`. Approved 24 Nov. Set aside:
  `menus-list-tabs-phone.png`; on a phone, "Dashboard lists on a phone" ([dashboard.md](dashboard.md)) and #5870's pictures
  apply (12 Dec). A menu that one zone uses names the period and the zone, "Lunch (Terrace)"
  (lane P's read, not an owner decision; A1523).
- **Menu editor:** `shots/menu-editor-mock-6.png`, `-7.png`, `-9.png`. Spec:
  `2026-11-24-menu-editor-redesign-design.md`. Approved 24 Nov.
- **Raise all prices (menu editor):** A1523 drawings v4, `action`, `raise`, `percent`, `filled`,
  `rounded` and `preview`. Approved 23 Dec 2026, "Yes, build it (Recommended)", with "Yes, amount or
  percentage (Recommended)" for this window. A menu that includes another has "Raise all prices…" in
  its own ⋮, after the Add rows. A compact window shows the menu's name, muted, under the title, then
  Amount or Percentage and one Increase field. Apply raises each dish or size price on this menu
  once, rounded to the cent, and leaves alone a price that would not change. Raised prices are drawn
  as the menu's own, bold with "usually {price}". The page's Undo bar ("4 prices raised") takes the
  whole raise back until the next edit or Save. The included menu, set menus and paid extras keep
  their prices; the window does not say so. A wrong increase shows its reason under the field once
  the person leaves it; a refusal by Apply is on the red line, and names the dish when a dish is the
  cause. In Preview, an added dish shows its price after its link, with the source menu beneath. The
  error's and the refusal's words, leaving unchanged prices alone, the arrow and the "…" are not
  owner decisions (#6982).
- **Customer menu tab (sharing, style, photos):** `mockups/2026-11-28-customer-menu-sharing/`
  `sharing-*`; style and print `shots/guest-menu-mock-19.png`, `-20.png`. Spec:
  `2026-11-24-customer-menu-design.md`. Approved 24 Nov; sharing 28 Nov.
- **Products list:** `shots/products-mock-b2-list.png`, `-b2-tree.png`, `-b2-add.png`. Spec:
  `2026-11-24-products-list-redesign-design.md`. Approved 24 Nov. The strip above it: `~/waitron-campaign-p/designs/a2624/pictures/`, `01` to `04b`, with the owner's later words (Page banner and notices). Approved 30 Dec 2026.
  A product, variant or option that is switched off says **Sold out** («Agotado»), the till's word, in its tag, in the counts and in **Mark sold out**; **Mark available** and the **Available** column and filter keep their names. Unavailable stays for device profiles and card readers. Not an owner decision: the watcher, 27 Dec 2026 09:55 (A2504, #7500).
- **Old allergens on a live menu, in Edit product:** `mockups/2026-12-31-old-allergens-line/pictures/`
  `01` to `03`, the amber strip, and `04`, the question it opens, with `design.md` in the folder above
  them. Spec: `2026-12-31-a2739-simpler-live-menu-design.md` §1. Approved 31 Dec 2026.
  One `wt-banner tone="warning"` under the window's title, 16 px above the first card, shows while any
  live menu has allergens or diets of the product, or of one of its variants, that differ from what is
  saved. One menu: "The live menu [menu] still shows the old allergens and diets." («La carta publicada
  [menu] aún muestra los alérgenos y las dietas anteriores.») Two: "The live menus [menu] and [menu]
  still show the old allergens and diets." («Las cartas publicadas [menu] y [menu] aún muestran los
  alérgenos y las dietas anteriores.») Three or more: "4 live menus still show the old allergens and
  diets." («4 cartas publicadas aún muestran los alérgenos y las dietas anteriores.»)
  The outlined **Update now** («Actualizar ahora») reads the menus again, then opens "Update the live
  menus now?". Under the live menus' names the question says "Nothing else on them changes." («No cambia
  nada más en ellas.»), also after a save. Not now or a failed update leaves the strip; a successful one
  removes it. If no live menu differs any more, the strip goes and no question opens. If the menus
  cannot be read, the strip stays and the reason has a red line of its own above Save. While allergens
  or diets are unsaved, the strip stays and Update now is switched off. There is no strip on a new
  product, in a variant's own window, or when only a scheduled version differs. Patch live menu has no
  allergens or diets.
- **Patch live menu:** a plain window with no drawing of its own. It keeps the version it opened on
  and says nothing when another version goes live meanwhile. Put live now puts the corrections on
  whatever is live then. Every section name, in every language, and every section photo can be
  corrected, also inside an included folder; no field is greyed out. Review lists each change as old
  → new, then says "The next publish puts the old values back unless you also correct the menu or the
  products." («La próxima publicación volverá a poner los valores anteriores, salvo que los corrijas
  también en la carta o en los productos.»)
  A correction that no longer fits the live menu is left out. After the window closes, the amber
  floating box just below the list's headings names the menu, the item and the field: "[menu]: the
  other corrections are live. Not applied: [item] ([field])." («[menu]: las demás correcciones están
  publicadas. Sin aplicar: [item] ([field]).») When none was applied: "[menu]: no corrections
  applied. Not applied: [item] ([field])." («[menu]: no se ha aplicado ninguna corrección. Sin
  aplicar: [item] ([field]).») It stays until ✕, the next action on the list or opening a menu.
- **Extras and Options:** `mockups/2026-11-28-extras-options/modifiers-look-*`. Spec:
  `2026-11-28-extras-and-options-pages.md` §3. Approved 28 Nov. Set aside:
  `modifiers-look-page-options-phone.png`; on a phone, "Dashboard lists on a phone" ([dashboard.md](dashboard.md)) and #5859's
  pictures apply.
  In an extras list, Portion shows its unit inside the field, `200 g`, and the price beside it,
  which is for that portion, shows none: `€4.20`. A product sold by the each has no portion to type
  and keeps its short name beside the price, `€0.50 ea`. This replaces §3.3's units beside the price
  for a product with a portion (as built: owner, 25 Dec 2026 09:44, #7169).
  On a phone, a product with no unit shows its price alone, `€0.50`; the wide table still says Each
  («Sin unidad»). (The watcher, 30 Dec 2026 14:19, A2661, #7924; not an owner decision.)
- **Image library:** `mockups/2026-11-28-image-library/` `f1`–`f11`. Spec:
  `2026-11-28-image-library-design.md`. Approved 28 Nov.
- **Units:** `mockups/2026-11-28-units-screen/` `units-list`, `units-list-menu`, `units-edit`,
  `units-del-refused`, `units-del-ready`, `units-products`. Spec: `2026-11-28-units-screen-design.md`.
  Approved 28 Nov.
  Waitron's own units (gram, kilogram, litre, milligram, millilitre) carry the grey Built in badge:
  beside the name in the wide table (`listNameWithBadge`), and first on the line under the name on a
  phone. They cannot be edited, deleted or translated: the row opens **Products sold in Kilogram**
  and ends in ›. Their Decimal places cell is empty, a phone row leaves that part out, and the
  column's filter ignores them. Once the list has loaded and holds no units of the venue's own, the
  Filters button is not shown and Search stays (the watcher, 24 Dec 2026 16:01, not an owner
  decision). A venue's own unit opens Edit unit and keeps its ⋮. For every unit, the products window
  says only how many there are, "15 products" or "1 product"; with none, the list says "No products
  are sold in this unit." This replaces `units-list` for those five rows, and the sentence under the
  title in `units-products`. Drawings `units` and `units-phone`, approved by the owner, 24 Dec 2026
  13:57: "this is good" (desk `20261224-1351-a-a2364-units-page.md`).
- **Departments:** `mockups/2026-12-27-department-page/` `pictures-round-7`. Approved 27 Dec 2026
  ("yes, proceed"). It replaces all of `mockups/2026-11-29-departments-and-zones/`. There is no zone
  window and no page of periods or floor plans for the whole venue: a zone is changed on its
  department's tabs, and its old address opens the department's Details (lane E's choice, not an
  owner decision; #7680).
- **A department's Table service and Counter service tabs:** `mockups/2026-12-27-department-page/`
  `pictures-round-7`, 04 and 07. Approved 27 Dec 2026 ("yes, proceed"). They replace
  `mockups/2026-11-30-service-tab-joined-buttons/` option B. Orders are for («Los pedidos son»)
  shows wherever takeaway VAT applies, because it also decides how an order without a table sells:
  on Counter service, or, in a department with no Counter zone, on Details under Add zone, where it
  is called "Orders without a table are for" («Los pedidos sin mesa son»), since an order at a table
  is always eat-in. Starts as («Empieza como») stands only on Counter service, needs Chosen on the
  till, and sets only how Counter orders start. Both follow the choice on screen before Save, and a
  zone's own setting for how orders start wins over the department's. (The watcher, 28 Dec 2026
  02:33, 03:08 and 17:25; the place and the name without a counter: lane P; not owner decisions;
  #7603, #7664.)
- **A department's Online table orders tab:** `mockups/2026-12-27-department-page/` `pictures-round-7`, 05 and 06. Approved 27 Dec 2026 ("yes, proceed"). It replaces the "In every zone" card and the zone's window on Table QR codes. From the top: the switches "Guests can order from their phones" and "Guests can pay from their phones"; **Print codes…** and **Replace codes…**; "Orders a waiter must accept", with **First order** or **Every order**; "And any order that takes a table over either limit in 10 minutes" over **Dishes and drinks** and **Amount**, both required; and "Orders are accepted on", which takes one or more tills, or **Any till**. While SumUp or email is missing, "To let guests pay from their phones" and the missing buttons stand in the second switch's place. The line about choosing a short web address stands above the two code buttons, under the conditions given in "Table QR codes".
  **By zone** ends the tab, as on Counter service: each folded table zone says "Same as the department" or names what differs. Open, it offers Inherit beside each choice, and its own tills. An inherited till list names only the department's tills that serve that zone, or Any till when none does. The two limits belong to the department alone. They show, and are checked, while the department or any zone uses First order, with the same sentence. Choosing Any till clears the named tills.
  A zone paid before sending can take phone orders only while its guests can pay from their phones. When the department turns phone orders on, a zone that cannot is left off, and its section says, before and after Save, "Terrace is paid before the order is sent. Guests cannot pay from their phones." A choice that conflicts with a zone is refused under the control that was changed, in ordinary secondary text, never red, and the control is not marked as wrong; a screen reader still hears the reason (owner, 29 Dec 2026, 14:49, "shouldn't be red - it's not an error"). A real mistake, such as an empty limit, stays red: "Terrace takes orders from phones and is paid before sending." When that control is a zone's, its section opens. When several zones conflict, the first is named.
  Everything is saved with the page. The tab shows only when the department has a saved table zone, and stays hidden until guests can order. (The short words "Any till", the limits staying while a zone uses First order, the inherited tills, and the refusal beside the choice that caused it: the watcher, 29 Dec 2026 00:01. The reason in a zone's section and the place of the web-address line: lane P's read. No frame for these, except "Any till"; not owner decisions.)
- **A department's Online collection tab:** `mockups/2026-12-27-department-page/` `pictures-round-7`, 02, 02-two and 18. Approved 27 Dec 2026 ("yes, proceed"). It replaces Collection's settings under Ways to order, and stands after Counter service in a department with a saved counter. From the top: the switch "Customers can order online for collection"; Orders go to, a list with two or more counters and plain text with one; Preparation time and Times every side by side, with Most orders at each time below; one grey line, "Paid when ordering. Today: Lunch 13:00–16:00, Dinner 20:00–23:30, as set on the Calendar.", naming the periods and leaving out the hours when the counter is closed, or "No times today, as set on the Calendar.", or, until collection is saved as on with that counter, "Collection times on the Calendar."; then Link and QR code, with Customer menu's address, link, Copy link, Download and Print, and no Embed code. The line and the link show only while the switch is on. Times every offers 5, 10, 15, 20, 30, 45 and 60 minutes, starts at 15, and adds a saved value that is not in the list. Two departments cannot have the same address, and a department that is switched off keeps its own. Save stays on the tab, because the link appears after it; Cancel leaves the department without asking, as on the other tabs, unless an opened period has unsaved changes, and Cancel on another tab asks first when this one has unsaved changes. Turning collection off asks first, with Cancel and Turn off, when a saved link could be in use; changing the address asks as on Customer menu. The tab is hidden until guests can order, and until then the address may be empty and has no star. (The list of minutes and the empty address: the watcher, 28 Dec 2026 23:21 and 22:20; what Save and Cancel do, and the buttons of the question: lane P's reads; not owner decisions; #7726.)
- **A department's receipt printer:** as built (#6954),
  `~/waitron-campaign-n/receipts/a2011-ui/pr5/built/`. "Receipt printer" («Impresora de tickets») is
  the first field on a department's Receipts tab. With none of its own, it shows the venue's receipt
  printer as an inherited value, "↳ Bar" with its paper, or "↳ None" when the venue has none. The
  list starts with "↳ Inherit: Bar", then every receipt printer by name. There is no "No printer"
  choice. Under the field: "For bills closed unpaid at day end or on a device with no
  printer." («Para cuentas cerradas sin cobrar al final del día o en un dispositivo sin impresora.»).
  A save refused for the chosen printer keeps the choice and puts "That printer is unavailable." in
  red between the field and that line. The Printers page's Venue printers do the same under the field
  refused. Inheriting the venue's printer:
  owner, 22 Dec 2026, "a per department main printer which inherits from the venue main printer". The
  built field and the Printers page: owner, 23 Dec 2026 11:34, "Land it when green (Recommended)".
  The line under the field: the watcher, 23 Dec 2026 06:05, not an owner decision. Set aside, in
  `~/waitron-campaign-l/receipts/a2011/drawings/`: `d3-*-none-*`, `d3-*-open-*` and the longer line
  under the field in every `d3` picture.
- **Courses page:** `mockups/2026-11-28-courses-fire-hold/` `list`, `open`, `phone`. Spec:
  `2026-11-28-a1650-table-warnings-design.md` §4–5. Approved 28 Nov. A department's Tables tab is now
  Table service, round 7 picture 04, and its first heading is "Inactivity alerts".
- **Prep stations and Routes:** `mockups/2026-11-29-prep-stations/` `f1`–`f6`, `f8` and
  `f10` (`f3`, `f4` redrawn). Saving a route in its editor saves it at once, with no second window; a
  refused save keeps the editor open with its message. Deleting a station, and the products that
  change station in the Move window: `~/waitron-campaign-p/designs/a2769-3/pictures/`, with
  `design.md` in the folder above them. In the Delete pictures, the sentence "It comes off … and off
  …" is now two: "{printer} will stop printing tickets for this station." and "Devices with the
  {profile} profile will stop showing it.", each only when it applies. Spec:
  `2026-11-29-prep-stations-design.md` §3. Approved 29 Nov; the two lists of products, 1 Jan 2027. Set aside: the "Done on the screen" setting
  (removed 11 Dec, `2026-12-11-a2008-kitchen-boards-design.md` §1 answer 12).
  With no default station, Routes says "No default prep station is active." A product with nowhere
  to go reads "No station" («Sin estación») on Routes, on a closed station's row ("Closed for today
  → No station") and in the Delete and Move windows' list of products that change station ("Bar → No
  station"). The Delete window does not mention the station's own closing for today. An alert about
  a dish with nowhere to go gives a missing default station as the cause; one about a dish sent to a
  closed station, or waiting for it, says "closed", never "disabled".
- **Floor plans:** `mockups/2026-11-29-floor-plans/` `f1`–`f6`. Spec:
  `2026-11-29-floor-plans-design.md` §3. Approved 29 Nov (desk
  `a1670-floor-plans-owner-words.md`, which leaves one narrowed rule unconfirmed). The
  tables list's Made of column names a joined table's parts by their saved names in number order
  ("Bar 2, Bar 10"). After Save, the editor shows its booking warnings as one amber box under its
  title, one line per booking with a warning icon, worded as in the Seat window («La reserva de
  «Garcia» empieza en Table 12 a las 21:30.»); a joined table is named by its own saved name. The
  editor draws the box itself until a shared warning strip exists (the watcher, 20 Dec 2026 01:39;
  A2109, #6486; not an owner decision). The editor stays open after Save. The button beside Save
  says **Close** while nothing is unsaved and **Cancel** once something is (the watcher, 27 Dec 2026
  13:55; A2527, #7533; not an owner decision).
  The list is a department's tab: `mockups/2026-12-27-department-page/pictures-round-7` `10`,
  approved 27 Dec 2026. The editor and the windows stay as here.
  In the editor's list of tables, a filled teal square is a table on the plan, a filled grey one is
  part of a joined table on the plan, and an outlined one is spare. Under the outlined square, in
  the same button, stands **Place** («Colocar»), small, teal and underlined. Pressing it puts the
  table on the plan and selects it, and the word goes (A2662, #7921; lane P, 30 Dec 2026; not an
  owner decision).
- **Calendar:** `mockups/2026-11-29-calendar-colour/` `q1b`, `q2`, `q3`, `q4`, `q4b`, `s2`, `s3`,
  `s4`, `h1`, `d1`, `m1`. Spec: `2026-11-29-calendar-redesign-design.md` §3. Approved 29 Nov. Its Year/Month/Week switch and painter rows take
  one-of-each round 10. Approved 30 Dec 2026 ("lgtm"), built in part: the next entry, which wins
  over these pictures wherever both draw the same thing.
- **Calendar on a phone, its hours editors, and its Help words (A2671):** `mockups/2026-12-30-calendar-phone/pictures/`, with `design.md` in the folder above them, which also describes the states with no picture. The editor of a season's hours: `01`–`07`, `09` and `10`; Staffing: `08`, `08b`, `12b`; a special day: `11`–`12d`; Month and Week: `13`–`15`; the wide editors: `17`, `18` and `20`; Help: `16`, `19`; Spanish and dark: `90`–`96`. Approved 30 Dec 2026 ("lgtm"). Under 720 px wide or 480 px high an editor shows one day at a time: a strip of seven days, then that day's hours as rows, each opening a window. A special day's strip shows its dates, and a single date has no strip. Hours it takes from the season are grey after a small ↳ on a phone, and faded with the same ↳ on a wide screen. Its ⋮ has "Follow the season", in place of Clear in Opening hours and beside it in Staffing, and "Copy to…" only with more than one date. The day letters are the shared narrow weekday, as in the Calendar's Year («L M X J V S D»; Catalan "dl. dt. dc."). Under 480 px high the strip's columns are 24 px tall and its boxes 44 px. Add hours opens on the chosen period's hours from another weekday, or, when there are none or the day already has them, on the next free quarter hour after the day's hours. Add closed hours opens on the last open hour of the zone's last period, or, for a zone closed all through service, on the department's last open hour. A zone's closure outside its department's hours has its own striped row on a day the department opens. The wide grid stays, and there a block opens the same window in place of the "Change to" menu; its top and bottom handles never cover its hours. On a Staffing block shorter than four hours the handles are thin lines in the colour of the block's text, and its words do not move. No editor has instruction sentences or a "Shaded: …" line at any width; how it works is in Help. "Close the whole venue" stands above the department: on a phone as one tick for the chosen date, on a wide screen as a row with one tick per date. Under 720 px wide or 480 px high, a special day's Cancel, Delete special day and Save stay on one row at the bottom, each 44 px tall with 8 px at its sides: 8 px after Cancel, at least 12 px before Save, and Save at the right edge. Where Delete special day does not fit on one line, its label takes two lines, broken between words, and the button stays 44 px tall. Year and Month open at the top of the page at every width, and only Today scrolls. Under 720 px wide, Month and Week show the seasons on one row that slides sideways: today's season first, then the later ones, then the earlier ones, and Add season last. The row runs to both edges of the screen and fades at a side with more. The word "Seasons" is read out but not drawn, and with Help on its "?" is the first thing in the row. A long season name wraps inside its button. Sliding the row never changes the date. Year keeps its seasons on as many lines as they need, with "Seasons" drawn. In Month and Week the key stands below the days; from 720 px it stands above them. In the wide Week, a block without room for both shows the period's name and leaves out its times. In `20` the ⋮ is drawn too near the date: it stays at the column's right edge. In Staffing, a phone's rows give the role, its count and its times ("Kitchen × 2"), and roles needed at the same time stand side by side in the strip. Under the day's name stand its open times ("Open 09:00–00:00") or, for a prep station, "Orders 12:00–23:00"; a day without them says "Closed". A day with no blocks says "No staffing", and a date that follows a season day with none says "Follows the season". A block that crosses the start of the business day has its day and its row outlined in red, and the editor opens on that day. The area list shows its label, "Department or prep station". The same field comes first in the Add and Change windows at every width. In Change it lists the block's own area and the others where its role can work; saving another choice moves the block there, and the editor then shows that area. Add lists every area and clears a role that cannot work in the one chosen. Add staffing opens on the day's first period, or on the first quarter hour of a day with none; in the wide grid, pressing an empty hour opens it on the quarter hour pressed. Changing one block of a date that follows the season gives the whole date its own staffing. On a phone held sideways, How many, From and To share one line.
- **Table types (A1013 stage 1):** `mockups/2026-12-29-online-booking/pictures/` `07-table-types-*`,
  `08-table-type-*`, `09-floor-plan-*` and `09-add-tables-1280`, with `91-es-table-type-*` and
  `94-dark-table-type-*`. Approved 30 Dec 2026 ("The rest is approved. Build the plan and queue with the watcher"). Spec for this entry
  and the next two: `2026-12-29-online-booking-design.md`. In the floor plan
  editor, Type stands where the pictures of "Floor plans" above show Seats, both in the panel of one
  table and in Add tables, where every table added together gets the same type. A joined table has no
  type and keeps Seats. The closed field shows only the type's name. The open list shows each type's
  seats in grey under its name, the same line as in Made of (the watcher, 30 Dec 2026 02:57; not an
  owner decision), and ends with "Add table type…", which opens the type's window over the editor and
  chooses the type once it is saved. An empty Type turns red without a sentence, as every required
  field does. The line under the editor's title reads "Tables are shared by every set. Adding,
  editing or deleting one here does it in every set." Under the row that holds Moveable, one grey
  line says what the switch does. On: "For a bigger booking, Waitron can join this table to others in
  this zone." Off: "This table stays where it is. For a bigger booking, Waitron can join moveable
  tables to it." A screen reader hears it once, as the switch's description. A joined table, a table
  inside one and a table that is not on the plan have no line, and a refusal of the switch replaces
  it. Add tables shows the switch without the line. Deleting a type that tables use
  says only "10 tables use 'Table for 4'.", with Close (the watcher, 30 Dec 2026 01:43; not an owner
  decision). States with no picture, for all three entries: "States that are not drawn" in
  `design.md` beside the folder, except "Needs a type" and "Choose a department", which are not built,
  because no old data is converted (the spec's note, 30 Dec 2026).
- **Bookings (the list, Tables, the booking's window and pausing are built; requests are not, A1013):** `mockups/2026-12-29-online-booking/pictures/` `10-diary-*` (by sitting),
  `17-diary-any-time-*` (by period), `11-diary-tables-1280` (Tables, wide screens only),
  `12-edit-booking-*`, `13-table-taken-*`, `14-decline-*`, `15-pause-*`, `16-paused-*`, with
  `92-es-diary-*`, `93-dark-diary-tables-1280` and `95-dark-diary-*`. Approved 30 Dec 2026 ("The rest is approved. Build the plan and queue with the watcher").
  Requests waiting for an answer are not built. The windows for a booking's money keep their own entry, "No-show,
  Cancel, Refund… and Record a payment" ([dashboard-money.md](dashboard-money.md)). `00-today-*` shows the page as it was, for comparison.
  - **The list (built):** one group for each sitting where sittings are painted, headed by its time,
    otherwise one for each period, with its bookings and guests beside the name ("20:30 6 bookings,
    25 guests", "Dinner 3 bookings, 15 guests"). A booking between two sittings stands with the one
    before it in its own service; one before its service's first sitting stands under the period.
    Cancelled bookings are not counted, a no-show is, and a guest's
    waiting request is not. A period open twice in a day has two groups. Bookings outside every period come last, under "Other times"
    («Otras horas»), also on a day with sittings; one that comes exactly at a sitting stands under
    that sitting. With bookings in several departments, the department leads the name
    ("Bar · Lunch"). The columns start at the same place in every group.
  - **A row of the list (built):** on a phone the time stands before the name, in bold. An arrival
    after midnight has its date before its time. A sitting's group has no Time column; a party that
    comes at another time has that time in bold before the name, with its date after midnight. A
    booking kept until the end of the day, or until the next painted hours, shows no end time.
    "Late" («Con retraso») stands in bold amber after the name of a Booked party once the
    department's "Hold a late table for" has passed. Booked by («Tomada por») says Online or Staff
    («En línea», «Personal»); on a phone it follows the tables. "Allergic to: Nuts, Milk"
    («Alergia a: …») is bold red, above the note. The booking's note is grey, above its payments. For
    a Booked booking, "No table" («Sin mesa») stands in amber where the tables stand; for a Booked or
    Seated one, so does "Table 4 is booked twice" («Mesa 4 tiene dos reservas a la vez»). Both wrap
    whole. A Booked booking whose only table was removed also reads "No table", here and in Tables,
    never the removed table's name. Until it is answered, a guest's request shows both warnings as a
    Booked booking does, and counts as the other party in "booked twice". It has the status
    "Requested" («Solicitada») and no button or ⋮.
  - **Email not delivered (built):** a booking
    whose last email could not be delivered says "Email not delivered" («Correo no entregado») in the
    warning lozenge, on its own line under the name, after the allergies and the note, and before the payments, 4 px
    from the lines above and below, whatever its status. It goes when a later email is sent, or when
    the address that refused it is changed. A reminder that was too late to send does not show it.
    Find a customer and the till do not show it.
  - **Its actions (built):** on a wide screen Seat, or Complete once seated, is the row's only button,
    outlined, in the ⋮ column; on a phone it is first in ⋮. It reads "Seat…" when it asks for a table.
    Seat shows only on the booking's own business day, also on Find a customer. The ⋮ has Record a
    payment…, No-show, Edit…, each payment's Refund… and Email…, then Cancel booking last, in red
    under a line.
  - **Pausing (built):** the ⋮ after the title holds "Pause online bookings for today" («Pausar las
    reservas en línea de hoy»), with the pause sign, or "Resume online bookings" («Reanudar las
    reservas en línea») while paused, with the play sign. It shows only while a department takes
    online bookings. While paused, the amber warning strip under the title says "Online bookings are
    paused for today. Other dates stay open." («Las reservas en línea de hoy están en pausa. Las
    demás fechas siguen abiertas.») with Resume online bookings, whatever date is shown. When
    several departments take online bookings, each has its own line and strip, beginning with its
    name. Until the box answers, the strip's pressed button shows the spinner; for a press in the
    menu, the spinner takes the place of the ⋮ dots and stands beside the pressed line. A refusal or
    a lost answer is the floating red box over the list, and the pauses are read again. If the pause
    cannot be read, the failed-load panel says "The pause on online bookings could not be loaded."
    («No se pudo cargar la pausa de las reservas en línea.»), or "Can't reach the box." when that is
    the cause, and the list stays usable.
  - **Tables (built):** shows one period at a time and opens on the one running, otherwise the next,
    otherwise the last. A period staff choose stays chosen for that day when they go to List and
    back; another date opens by the same rule as the first time. One period is shown as text, two to
    four as the pick-one bar, more as a dropdown, always in order of their start, also across
    departments. With several departments, the department leads the name ("Bar · Dinner"); a
    department with no tables and no Booked or Seated booking is left out. A period name used twice
    in a department adds its start time. When there is no period to show that day, List is marked
    and the list shows instead, also after Tables is pressed. Where the page is 48 rem wide or less,
    there is only the list.
  - **Another period's bookings with no table (built):** every other period with a Booked or Seated
    booking that has no table is named under the choice of period, one line each in the same order:
    plain amber words of 14 px with no icon, 8 px under what stands above and 20 px over the grid,
    "Dinner · 1 booking has no table" («Cena · 1 reserva sin mesa»), "Dinner · 2 bookings have no
    table" («Cena · 2 reservas sin mesa»).
  - **The grid of Tables (built):** each table in the period's plan has a row under its zone, with
    its seats ("for 4" «para 4»), and each half hour a column. The grid scrolls inside its own frame
    and takes keyboard focus; the table names, with a line at their right, and the hours stay in
    view. "No table" is an amber row above the first zone, shown only while needed. A booked table
    that is not in the period's plan has a row with its saved name, also above the first zone. Two
    bookings at one table stand one under the other in a taller row, in amber, with "Table 4 is
    booked twice" before the guests. Booked and Seated bookings outside every period stand once
    below the grid, under the list's "Other times", with the department's name first when Tables
    shows several departments or the day has bookings in several.
  - **A booking in the grid (built):** a block from its start to its end, cut at the period's edges,
    with square corners where it is cut: one block across neighbouring rows with no zone heading
    between them and no other booking at that time, otherwise one for each table. The name is on the
    first line, and Late follows it in amber; under it stand the guest's allergies in red, the guests, Seated, and the tables when there are several; words that
    do not fit end in "…". Pressing it opens the phone list's ⋮ menu. Completed, No-show and
    Cancelled bookings are only in the list. A guest's request stands at the table it holds, or
    under "No table", with "Requested" («Solicitada») first on its second line, before any
    allergies, "booked twice" and the guests; a half-hour block may cut its last letters. Pressing it
    does nothing. Wherever Tables says Booked or Seated, a waiting request counts too.
  - **Department in the booking window (built):** when more than one department has tables, a required
    list, full width, directly above Table; no picture shows it. It starts empty on a new booking.
    Table offers only that department's tables, and changing the department sets Table back to
    Waitron chooses. A department with only counter tables is not listed, unless the booking has it.
    With one department it is not drawn. When a zone moves to another department, its coming
    bookings with a table there take the new department, also a late guest's, until the booking's stay ends.
  - **Seat's list of tables (built):** the list has only the tables of the booking's department. A
    table with a party says "In use" («Ocupada») in small grey text under its name. It is greyed and
    cannot be chosen, and the list starts on the first free table. With none of them free, no list
    opens and the page says "There is no table to seat this booking." In the Bookings list on a
    wide screen the Table box fills its cell, and a chosen name too long for it also stands in full
    under it, in the table's ordinary text, wrapping if needed; on a phone, and on Find a customer,
    the box fills Seat's window.
  - **The window to add and edit (built):** "A booking's window (Dashboard)", below.
- **Online booking tab (built):** `mockups/2026-12-29-online-booking/pictures/` `01-settings-*`,
  `01-settings-season-*`, `02-settings-open-*`, `02-dates-daily-1280`, `02-dates-weekly-1280` and the
  Spanish `90-*`. The tab shows only in a department with tables, and only when online booking is
  available on the box. In the department's editor it stands after Table service and, where it shows,
  Online table orders. Each profile's row opens it and has a ⋮ with Edit; Add profile stands under the
  list. Somebody who can only view gets the rows without a link or ⋮, and no Add profile or Paint
  button. Paint booking hours, with a calendar icon, stands beside Add profile, or under it where the
  two do not fit, and opens the current season's week for this department. A season's amber box has a
  bordered button with the season's name, "Paint Spring", which opens that season's week. Closing the
  painter returns to this tab. Until any booking hours are painted, "No booking hours are painted
  yet." stands under the profiles and there is no season warning. After that, the current season and
  the next each have their own amber box, under the profiles, while they have no booking hours. The current season's says "Guests can't
  book its dates." The next season's says when its first dates open or, once they are open, the day
  from which guests can't book. While a number is wrong, its card stays open and Save is greyed. The
  link and its QR code show only once the switch is on and saved. Saving with the switch turned on, in
  a department with no phone number, opens a small window, "This department has no phone number.",
  with Phone, Cancel and Save. Save stores the number under Receipts and then saves the tab. Cancel
  keeps the unsaved changes. Saving with the switch turned off asks "Turn off online booking?" first,
  with Cancel and Turn off. For a person who may only view, the tab stands last, after Floor plans,
  with the settings greyed and no link, QR code, Cancel or Save.
- **Booking profiles (built):** the same folder's `03-profile-quiet-*`, `04-profile-busy-*`,
  `04-profile-sizes-*` and `91-es-profile-*`.
  On a profile's page, Delete… stands beside Cancel; a new profile has no Delete…. When a profile
  cannot be deleted because it is painted, Delete… opens a window that says only where, "Busy is
  painted in Winter and on 24 Dec.", with Close. A date in another year has its year. "Zones guests
  can book" is left out when the department has one zone and the profile already has it. When the
  department has zones but the profile has none left, the field shows empty, with "Guests cannot
  book any zone." under it. Largest party has no star and may be left empty; it then shows, muted,
  the most guests any one table or join takes, up to 20. A new profile starts with the first colour
  not in use.
  A profile opens inside the department's Online booking tab, at its own address. The department's
  name, the tabs and the menu stay. An "Online booking" link and the profile's name, or "New
  profile", take the place of the switch, the list and the cards, and the profile's own Cancel,
  Delete… and Save take the place of the tab's. Somebody who can only view sees none of those three
  buttons. The link, Cancel, Save and Delete all return to the same tab. The keyboard starts on the
  profile's name and returns to the row or ⋮ that opened it, or to Add profile when that row is gone
  or a new profile was being added. Opening a profile while the tab has unsaved changes asks first.
  Account settings opens over a profile without asking and keeps its unsaved changes. A link to a
  deleted profile opens the list, with "That booking profile no longer exists." in the floating red
  box.
- **Painting online booking hours (built, A1013 stage 2):** the same folder's `05-paint-hours-*`,
  with `91-es-paint-hours-*` and the dark `94-dark-paint-hours-*`, is for a season's week and for a
  special day. `06-calendar-*` is in the next entry. "Calendar on a phone" replaces the grey
  sentences, the "Shaded: …" line and the phone layout of these pictures, and the rest of the two
  Calendar entries above stays. Set aside: `first-round/`.
  While online booking is available on the box, the switch has Opening hours, Staffing and Online
  booking; otherwise the painter and its choice do not appear. On a wide screen the department
  stands in its own row, as in Opening hours, in place of the drawn drop-down. Add profile stands
  after No bookings on a wide screen, and under the day's list on a phone, and opens the department's
  "New profile" page.
  A block's name and its hours, or its sittings, share one line; a block shorter than an hour
  shows only the name. On a phone, a block with no sitting in it says "No sittings in these
  hours". The opening hours stand behind in Staffing's faint wash, and a day without them says
  "Closed"; on a phone the day's open times, or "Closed", stand in small grey words under its
  name. Booking hours start and end on a quarter hour, also when the business day does not.
  A special day's date that follows the season says "Follows the season" under the date on a wide
  screen, and on a phone in its row when the season has no hours that day. Painting or copying the
  hours it already has leaves it following. Its ⋮ has both Clear, which leaves the date without
  online bookings, and "Follow the season". A special day without dates says "This special day has
  no dates yet." in place of the hours.
  Paint in several departments is kept and saved together; when one is refused, the message names
  it and those that were saved. After a failed read, "Online booking hours could not be loaded."
  stands under the department, which can still be changed, on a phone in the same pale blue list.
  On a wide screen the switch, the season and the department stay in their places while hours are
  read and after a failed read, with Cancel and a greyed Save; on a phone they stay on the screen.
  The title, stripe and season button name the season asked for.
- **Online booking on the Calendar (built, A1013 stage 2):** the same folder's `06-calendar-*`.
  While online booking is available on the box, Online booking is the last line of Show, in Month
  and Week only, with one row for each department. After its other marks the key names the profiles
  painted on the days shown, with the department in brackets where two share a name or a colour. In
  Week the key's grey mark reads "No booking hours", and "Zone closed" is left out. Hours painted
  outside the opening hours are not drawn, and a sitting at closing time or later is not listed.
  Opening periods that touch count as one opening. A block in Week gives its profile and its hours,
  or its sittings; a block too narrow for them gives only the name. In Week an open department with
  nothing to draw says "No booking hours"; a closed one keeps the Calendar's closed words and has no
  blocks. Pressing a day, or Enter on one date in Month, opens its season's week, or its special day,
  with Online booking chosen; it does not open the day window. Pressing a department's row, in Month
  or in Week, also chooses that department, and a phone opens on the day pressed. In Week the whole
  row is one button at least 44 px tall, also with no booking hours or on a closed day; while days
  are being selected it keeps that height but is not a button. The "Now" line stays. On a phone the
  seasons' row and the key's place follow "Calendar on a phone", not `06-calendar-390`.
- **A special day that comes back every year, in the three Calendar editors:** each date is shown
  on its real occurrence nearest the day pressed, never before its first year, and in the order of
  the dates shown. Saving keeps the original dates, and with Every year off Opening hours shows
  those saved dates. A long title wraps only between dates, and no date is split. On a wide screen
  the editor switch never breaks a word: at 1280 the title stands beside it and Staffing's
  department field goes below it; at 1080 the title has its own line above them.
- **Seasons:** `mockups/2026-11-29-seasons-periods/` `b1`, `b2`, `b3`. Spec:
  `2026-11-29-seasons-and-periods-design.md`. Approved 29 Nov.
- **Periods list:** `mockups/2026-12-01-periods-headings-now/desktop-2130.png`, `desktop-1430`;
  on a phone `mockups/2026-12-27-department-page/pictures-round-7/08-periods-390.png`, approved 27 Dec; delete
  windows `mockups/2026-11-29-seasons-periods/` `p3`, `p4`, `p5`. Spec:
  `2026-12-01-periods-headings-and-now.md`. Approved 1 Dec; the phone's "Now" at the row's end, 11
  Dec (List rows). Set aside: `p1` for the headings; `phone-390-2130` for where "Now" sits.
  The two desktop pictures are set aside for the page around the list and its department headings by
  `mockups/2026-12-27-department-page/pictures-round-7` `08`, approved 27 Dec 2026. The delete
  windows stay.
- **Period editor:** `mockups/2026-11-30-period-editor/e-*`. Spec:
  `2026-11-30-a1712-period-editor-cards.md`. Approved 30 Nov. Where it stands on the page: `mockups/2026-12-27-department-page/pictures-round-7` `09`, approved 27 Dec 2026. When the menu chosen in Customer menu
  or Online collection menu has never been on sale, an amber strip under that field says so: "[menu] is not on
  sale until 1 Jun 2027 12:00. Until then nothing can be ordered from this menu." («[menu] no estará
  a la venta hasta el 1 jun 2027 12:00. Hasta entonces no se podrá pedir nada de esta carta.»), or,
  with no date, "[menu] is not published. Nothing can be ordered from this menu until it is."
  («[menu] está sin publicar. No se podrá pedir nada de esta carta hasta que se publique.»). The date
  and time never break across lines, and Save still works (the watcher, 27 Dec 2026 15:34 and 15:52,
  A2535, #7540; not an owner decision).
- **Menu by zone (Period editor):** A1523 drawings v4, `period`, `zones`. Approved by the owner, 23
  Dec 2026 12:10, "Yes, build it (Recommended)". In the Menus card, below Staff-only menus, the bold
  heading "Menu by zone" («Carta por zona») is followed by one dropdown for each zone of the
  department, tables and counters alike, by name. A zone with no menu
  of its own shows the customer menu as an inherited value, "↳ Lunch menu", and "↳ Inherit: Lunch
  menu" is first in its list. The customer menu and the staff-only menus are not offered again below
  it, and a zone's menu is not offered under Staff-only menus. A department with no zones has no
  heading. Later rules win over the pictures: there is no grey sentence under Staff-only menus, and
  Save is grey until something changes. Deleting a menu says "{zone} will use the main menu for
  {department} · {period}."; deleting a zone says "Removes the zone's menu choice for {periods}."
  (No frame for either window, or for the menus left out of the lists; not owner decisions.)
- **Table QR codes:** a page, not a window:
  `mockups/from-lanes/a-a2373/draw/`, approved by the owner, 24 Dec 2026 16:11: "Yes, one
  choice for all (Recommended)"; the pictures' On their own and Once a waiter seats them are both
  replaced by **On**; Replace codes, `en-light-390-replace`, `en-light-1280-replace` and
  `es-light-390-replace` in `~/waitron-campaign-p/designs/a2373/`, which replace the two `replace`
  pictures of 24 Dec (owner, 26 Dec 2026 11:12, "Yes, choose the tables (Recommended)"); the printed
  label, `mockups/2026-12-22-online-ordering/` `s1` 1. Spec:
  `2026-12-24-a2373-table-codes-design.md`, which replaces `d2`. The owner turned the window down on
  24 Dec 2026: "there is no way to turn it on. and why does it have a print codes button if it is
  off?" The settings for phone orders and payment are on a department's Online table orders tab (its own entry above); this page has no card for every zone and no window for a zone. The page lists the zones under "Orders from
  phones", with no column chooser. Once a zone is on, a third column, **Orders to accept**, names
  the device or "Any till, alert after 90 seconds", with "—" for a zone that is not on. A phone row
  ends in On, Off or what is missing, and the grey line of a zone that is on, also while it needs
  Cloud, says "First orders: Counter till" (owner, 26 Dec 2026 11:18). The wide table's column keeps
  **Orders to accept**.
  A zone that cannot be on yet says why, with the hollow dot: "Needs Cloud", "Needs phone
  payment" or "No tables". On a phone, a long status wraps at the right of the row, so the zone's
  name keeps its words whole. A zone paid before sending needs phone payment. Without it, its codes only open the menu and its row says "Needs phone payment". While the payment settings are not known, the row shows "—" (lane P's read, not an owner decision). With no zones, the
  list says "No zones yet." above **Departments** (no frame; lane P's read, not an owner decision).
  **Print codes…** is the page's teal button once a zone is on, and prints only zones that are on.
  While the restaurant can still choose its web address in Waitron Cloud, "You can choose a short web
  address before you print." («Puedes elegir una dirección web corta antes de imprimir.») and the
  link **Choose it in Waitron Cloud** («Elegirla en Waitron Cloud»), which opens a new tab and ends
  in the shared new-tab icon, stand under the page heading, in ordinary ink, while **Print codes…**
  shows and the box has Waitron Cloud's yes. They go once the box hears that an address is chosen,
  normally within two minutes, also while that address is still being set up. The same line and link stand on a department's Online table orders tab, above **Print codes…**; there, if the link had the keyboard's focus when it goes, the "Orders a waiter must accept" heading takes it. They never show for a
  demo, with an own domain in use, or after Waitron switched a chosen address off. If the address
  cannot be read they are hidden and **Print codes…** stays. If the link had the keyboard's focus
  when it goes, the page heading takes it. (`~/waitron-campaign-p/designs/d800-reminder/`; owner,
  28 Dec 2026 02:26, "Yes, one line (Recommended)", and 10:22, "Yes, as drawn (Recommended)". The
  two minutes, the failed read and the focus: lane J's, accepted in lane P's read, not owner
  decisions.)
  With no online address, "To let guests order" (owner, 26 Dec 2026 11:18) and
  **Connect to Cloud**, or **Cloud services** once connected, stand in its place from the first
  visit, and **Replace codes…** is not offered. **Replace codes…** opens a window like Print's, with
  **Zone** and then **Tables**, both with the red star, which the drawings lack. It lists All zones
  and every zone on the page, also those that are off. Nothing is chosen beforehand, except the zone
  when there is only one, and letting go of the last table leaves none chosen. The button is a grey
  **Replace codes** until there is something to replace; this is an exception to Required. It is
  then red and counts: "Replace 1 code", "Replace 12 codes". Once a zone with tables, or All zones,
  is chosen, the window says "The printed codes for these tables will stop working.", then "This
  can't be undone." in bold. After a refusal or a sign-in the choices stay, less any table that no
  longer exists, and nothing is replaced until the button is pressed again. Print then opens on the
  same choice; All zones prints only the zones that are on, and Print does not open for a zone that
  is off. (No frame for the empty window, All zones, the refusal or the sign-in; lane A's, accepted
  in lane P's read, not owner decisions.) After something has printed, the Print window's way out
  says **Close** instead of Cancel. When the venue has a receipt printer, the window's button is
  **Print 12 codes ▾** and opens a list: every receipt printer, kitchen ones
  included, each with its paper in muted text ("Bar 80 mm"), a line, then **A4 sheet…**. Office
  printers are not listed. With no receipt printer, the button prints the A4 sheet at once. After a
  receipt printer is chosen, "12 codes queued for printing." stands under the tables until the zone
  or the tables change or another print starts. If the printers cannot be read, the failed-load
  panel says "The printers could not be loaded." and **A4 sheet…** can still be chosen. A refused
  print is the red line above the buttons; without the right to print, the button is a plain **Sign
  in for this action**, with no list (`~/waitron-campaign-p/designs/a2452/`; owner, 26 Dec 2026
  13:44, "yes build it"; A2452, #7372). An A4 sheet prints the tables on the floor or linked to a
  plan, never deleted ones, two labels to a row in number order with 4 mm of space inside each
  label's edge. A thin grey line just inside each edge shows where to cut, and labels in a row are
  equally tall (`labels-cut` in `~/waitron-campaign-p/designs/a2373/`, which draws the line outside
  the edge). (Close, A4 and the line: lane P's design pass, passed on by the watcher, 25 Dec 2026
  23:22; the line inside the edge and the equal heights: lane A, lane P's read; not owner
  decisions.) Each has the venue's name, the code, the table's name at twice the venue name's size,
  and always "Order from your phone", never anything about paying (owner, 26 Dec 2026 11:18, "Yes,
  Order from your phone (Recommended)"). That line is in the restaurant's main menu language, never
  the language of whoever prints (the watcher, 23 Dec 2026 11:17; not an owner decision), and in
  English where Waitron has no words in that language, as on the guest's menu. Printing again gives
  the same codes. On a receipt printer the labels come out one after another in table order, cut
  after each (owner, 26 Dec 2026 11:12, "if it's a receipt printer, then we should print one after
  the other."). Each has the restaurant's name, the code, the table and "Order from your phone",
  centred. Capitals are 18 dots tall in the name and the last line, 35 in a table's name, and 71
  where the table is a whole number without a leading zero; "01" prints at the size of a name. Long
  lines break between words. A character Noto Sans Bold lacks prints as a receipt prints it, "?" at
  worst. The code is 39.4 mm wide on 80 mm paper and 33.8 mm on 58 mm paper at 203 dpi, and 38.1 mm
  at 180 dpi, always in whole dots, with four white squares around it. Pay before sending can be
  turned on in a zone taking phone orders only while guests can pay from their phones; otherwise it is refused under that switch, in the same ordinary text, never red: "Guests can order from their phones in this zone." (owner, 29 Dec 2026, 14:49; the watcher took it for this sentence too) Switching
  a zone to counter service sets its ordering to Off (the watcher, 23 Dec 2026 17:09; not an owner
  decision). The page stays hidden until guests can order (the watcher, 23 Dec 2026 10:13, of the
  window it replaces; not an owner decision). (The label built in #6977; the page's first part in
  #7114; the device and the cutting lines in #7295; Off and On in #7529; choosing the tables to replace, and the two headings, in #7331; phone payment for zones
  paid before sending in #7635; the line about the web address in #7697.)
- **Translations, one item at a time (built):** `mockups/2026-12-31-translations/pictures/` `01`,
  `02b`, `03`, `03b`, `05` and `06`.
  Spec: `2026-12-31-a2736-translations-one-at-a-time-design.md`. Approved 31 Dec 2026. One item at a
  time, in a wide window 740 px high on a computer. Under the title stand Languages, Show (To
  review, Out of date, Missing, Everything, with the chosen one's count), Kind and Search: one row on
  a computer, two by two in equal halves on a phone, where Show leaves out its count because "2 of 3"
  stands just below. On a computer
  one row holds the item's name as a link, its kind in grey, and ‹ with "12 of 149" at the right; on
  a phone the name has its own line above the other two. Blocks stand two to a row, one on a phone,
  with no line under them. Save and next is the main button, with Skip beside it and Close at the
  left. After the last item a compact window says "Nothing left to review", with Close alone and no
  filters; with Kind or Search set the window keeps its size and its filters, and Show drops its
  number until a filter is changed. A list that was empty from the start shows "(0)". Everything has
  no end screen: its last item has Save and no Skip. An empty Missing list says "Nothing missing"; a
  search or kind with no result says "Nothing matches your search or filters."
  - **The counts on the page:** each language row shows its counts as buttons 8 px apart, "149 to
    review", "1 missing", then "2 out of date" in amber. A count opens the window on those items in
    that language, with the main language beside it; › opens Everything. A name whose suggestion waits is not counted as
    missing; a unit still is while its abbreviation is blank. The amber line above the table counts
    every blank, waiting or not. On a phone, in a language with suggestions waiting or names out of date, the badge and
    the group of counts share one wrapping row, 8 px apart both ways; other rows keep "badge ·
    count" on one line.
  - **Out of date** is a translation whose main-language text has changed since. An amber line under
    its field gives the old text: "Spanish name has changed. Was: Gambas al ajillo", or "Spanish
    abbreviation has changed." for a unit's abbreviation. The line stays while the person types.
  - **Keep as it is**, outlined, takes the place of Save and next, in every Show, while nothing is
    typed, suggested or undone and a language shown is out of date. It settles only the languages
    shown; Save and next leaves the others marked. When Keep cannot be confirmed, or the item changed
    meanwhile, the window reads the item again and a red line says so.
  - **A blank field** shows the value that would be used, as an inherited value (DESIGN.md, "↳"),
    whether the name is missing or meant to be blank. Where the main language has no text either, a
    product's field shows its Name. A photo's shows nothing inherited, and its hint asks for a name:
    "Enter a name", or "Add a main-language name too" in another language. A missing name still
    counts as missing.
- **Translations in a form (built: products, variants, menus, sections, included folders, set menus,
  courses, options lists, options, extras lists and live menus):**
  `mockups/2026-12-31-translations/pictures/` `07` to `11`, with ↳ and the value in a blank field
  where they say "Blank: shows in Spanish". Spec:
  `2026-12-31-a2736-translations-one-at-a-time-design.md`, "In a form". Approved 1 Jan 2027. The
  form has fields for the main language only. The other languages stand under each field to read:
  the language in grey, then its text, whole, or "Missing" («Sin traducir») in grey. An inherited
  value stands in grey after ↳, its later lines starting under its first word. Only these are
  inherited in this list: a regional version from its base language, a variant's description from
  its product, and an included folder's name from its menu when the menu has one in that language. A
  name that would fall back to the main language or the staff name is "Missing". A description blank
  in the main language lists only the languages that have or inherit one. On a phone each language
  stands 4 px above its description, with 12 px before the next language. A nested variant's form
  has names only.
  - **Edit translations** («Editar traducciones») is one outlined button under the last of these
    fields, in every venue with more than one language. Beside it, or under it where there is no
    room, in grey: "Suggestions to review", or "Not saved yet" after Done while what it put in the
    form is not saved. While the saved translations could not be read, the button is greyed and the
    panel under it has Try again.
  - **Out of date** is amber, under the text on its language's line. It goes when that text is
    changed. In a product's and a variant's form it has a small outlined **Keep as it is** («Dejar
    como está») beside it, or under it where there is no room, whose spoken name includes the
    language. Pressing it removes both, for that language only, shows "Not saved yet" and moves
    focus to Edit translations. The form's Save keeps that, and Cancel brings them back.
  - **The window** opens over the form, with the item's staff name as its heading (`11` shows the
    customer-facing name), its kind in grey, no filters, and Cancel and Done. Languages stand two to
    a row; on a phone one to a row, at full height. On a computer it is 680 px high with
    descriptions and the medium height with names alone. Opening it asks nothing of the AI. A blank
    description shows ↳ and the text that would be used, or nothing where there is none. A variant
    takes its product's descriptions only while it has none in any language.
  - **Translate** («Traducir»), in a product's and a variant's window, is a small button at the
    right end of the grey line under the heading, level with the right edge of the fields. That line
    gives the kind, then the product's category or the variant's product. The button shows only with
    the paid service, once the product has a name (for a variant, its product too), and while a name
    it can fill is blank. It fills blank names only, never a regional language's. It is teal, also
    while it works, until something is suggested or typed; then it is outlined and Done is teal. A
    circle turns in each name being filled, and typing goes on. A name typed meanwhile is never
    replaced, and Done or Cancel stops the request. The line keeps its height when the button goes,
    so the fields do not move.
  - **A suggestion** is the purple field with the undo arrow. If focus was still on Translate, it
    goes to the first one. Undo makes the field blank again, also after typing over it.
  - **A failed Translate** is the red line above Cancel and Done, with its reason where it is known
    ("This month's translation limit is reached."), otherwise "Request unsuccessful, please try
    again." It goes when something is typed or undone, or Translate is pressed again.
  - **Done** puts the texts in the form, and the form's Save keeps them. It is grey until something
    is suggested, typed or undone, and again when everything is as it was when the window opened.
    Undoing a suggestion that was already waiting counts as a change.
  - **A refused Save** shows the form's ordinary sentence. The window does not open by itself.
  - A live menu shows no suggestions and no Out of date notes. Not built yet: Suggest
    again, suggestions for descriptions, Translate and Keep as it is in the other forms, and the
    forms for units, images and reasons.
- **Ways to order:** the list and Collection's window are gone; each department's Online collection
  and Online table orders tabs replace them (A2523, #7726, #7729), and with them
  `mockups/2026-12-22-online-ordering/` `b6` (top half) and `d1`. The period editor's Online
  collection menu stays hidden until guests can order (the watcher, 23 Dec 2026 08:58; not an owner
  decision). It then shows only in departments that take collection orders
  (owner, 27 Dec 2026: "If it's turned off there, we should disable that"; A2522, #7521).
- **Cancellations and discounts:** `mockups/2026-11-29-cancellations-and-comps/` `c1`–`c6`. Spec:
  `2026-11-29-cancellations-and-discounts-design.md` §3. Approved 29 Nov. Set aside: the approval
  choice's round buttons in `c4` and `c5` (Patterns, "Choosing one").

## Patterns

### Couldn't load

- **Floor plan** — In the floor plan editor a failed read is the panel under the heading row. Zones and layout each have their own, 12 px apart, unless neither can reach the box, when one panel speaks for both; either Try again repeats every failed read and never saves. When a newer copy exists, its red line and Reload stay with the panel. A deleted zone is a red line with no Try again.
- **Units** — Units shows one panel for the units list, the content languages and a Products window's list of products, whatever the reason. When the list's own read failed it is the table's panel; otherwise it sits under the page description, 12 px above the search, and the rows under it stay ungreyed and usable. It says "Can't reach the box." when any of those reads could not reach it, otherwise it names the first that failed, in that order ("Units could not be loaded.", "Languages could not be loaded.", "Products could not be loaded."). Its Try again repeats only the failed reads; after a Products window failed to open, it opens that window with focus on Close and adds no Back step. Save, Delete and Move keep their own messages.
- **Special day hours** — In a special day's hours editor, a failed read of the season's hours ("The season's hours could not be loaded." «No se ha podido cargar el horario de la temporada.») shows the panel at the top of the hours column, above the Paint row. Painting carries on while it shows, and Try again brings the season back behind the painted hours without saving them.
- **Departments** — Departments shows one panel for its two reads (the departments and the opening hours). It says "Can't reach the box." when either cannot reach it; otherwise it names the first that failed, in that order ("Opening hours could not be loaded."). Its Try again repeats only the reads that failed. Now keeps its last values under it, or stays blank when the hours have not been read.
- **Periods** — Periods shows one panel for its three reads (the periods, the seasons and special days they are open in, and the floor plans), whatever the reason, and its Try again repeats all three. It says "Can't reach the box." when any of them cannot reach it; otherwise it names the first that failed, in that order. It stands in the table when the periods' own read failed and there are no rows, at the top of a period's page while one is open, where it also speaks for that period's Last orders, and otherwise under the introduction, above the table's toolbar and any kept rows, also over the grey shapes and over the empty sentence. While the Delete window shows its own failed load, the page's panel is not drawn.
- **Department tabs** — In a department, the page and its open tab never both show a panel for a failed read. While the page's panel is showing, the tab draws none, and the page's Try again also reads the tab's lists again. On Floor plans, the plans' panel also speaks for the table types, and its Try again reads both; when only the types fail, their own list shows the panel. A tab whose list has not been read yet stays empty under that panel, without the list's frame or "No periods"; Add period is greyed until the periods have been read. A department with no periods whose refresh fails shows the one panel and no list, and Add period still works. For a person who may only look, the panel stands between the department's name and the tabs.
- **Delete season** — In Delete [season], a failed read of the effects shows the panel under the window's title, 12 px above the sentences, and Delete stays available. It says "Which departments lose hours could not be read."; in an outage that sentence stays below "Can't reach the box." Its Try again only reads and never deletes. Every delete window that keeps its content under this panel leaves the same 12 px.
- **Names** — While the department and zone names have not arrived, still loading or failed, the Where it serves tab draws nothing (on a phone its section opens empty) and a pass screen's zone list is not drawn, unless the person has already changed them there; a Where check that fails on Save meanwhile is said in the form's message at the bottom.
- **Special day editor** — In opening hours' special day editor, a failed read of the day shows the panel in the header, 16 px under the top bar and as wide as the editor. Name, Every year, Paint and Save are greyed; Department, Zone and Cancel stay. Its Try again reads the day again, keeps a date being added and never saves.
- **Calendar** — The Calendar shows one panel for its reads, under its heading. It also speaks for the "Now" line's hours and for a ticked date that could not be checked. The date's failure is always named ("Could not check the selected date."), under "Can't reach the box." in an outage. The page scrolls just far enough to show the panel, and the selection bar keeps the date and its buttons. Try again checks the date again and opens the special day editor when that succeeds. While the day window shows a failed read of the same month, the "Now" line adds no panel to the page.
- **Day window** — While the Calendar's day window is open, a failed read of the station times shows at the top of the window instead of on the page. In the Year, so does a failed read of that day's month; in Month and Week that read stays the page's. There is one retry for station times, in the day window while it is open and on the page otherwise. When the page's read and the window's both cannot reach the box, only the window shows "Can't reach the box."; the page's panel comes back when the window closes. The period editor opened from a painter shows a failed Last orders read inside its Last orders section.
- **Menus** — Menus shows one panel for its publication and periods checks, under the page heading, 12 px above the search, with the rows at full strength; it says "Can't reach the box." when either could not reach it, otherwise it names the publication check first, and only a failed read of the menus themselves is the table's own panel. While the publication check has failed and the Status filter is on, the list's "Nothing matches your search or filters." is left out.
- **Menu editor** — In the menu editor, one lost connection shows one panel inside the open tab, and its Try again repeats every failed read; a publication check that fails while the tab's own content loads sits above the tabs. On Customer menu that panel stays in the tab, in the same place, until the settings and publication retries have both finished.
- **Translations** — Translations shows failed suggestions, and missing names that could not be loaded, under the introduction, or under the purple strip while it shows, 16 px above the languages, naming what failed first and then the reason, the suggestions' panel first and 12 px between the two when both show; after 5 s the slow notice for the missing names stands in the same place; while the missing names could not be loaded, the languages show no count; when the box cannot be reached, one panel there speaks for the languages, the missing names and the suggestions. The bell's notice and the page give the same number: the items to review that the person may edit, each counted once however many languages have a suggestion. A name the box would refuse is not counted, and Accept all leaves it out; its language row still opens it. The notice stays until none is left, also after the editor was opened, and is hidden while Translate all runs. When Accept all cannot read every suggestion, the suggestions' panel shows and no window opens; Try again reads them again and saves nothing.
- **Unit checks** — In the unit form and the product editor, a failed check of what uses a unit shows its panel 12 px under the field or switch it belongs to, and Save stays available. When both of the unit form's checks cannot reach the box, one panel under Sold by weight or volume speaks for both and keeps the warning about extras under "Can't reach the box.".
- **Extras** — In an Extras list, a product that could not be opened or read shows the panel under the Product field at every width. After a new product was saved, it says "The product was saved, but it could not be loaded.", under "Can't reach the box." in an outage. Its Try again reads the list and never saves again, and the page behind shows no second panel.
- **Conflicts** — When someone else changed a menu version or photo being edited, the conflict stays on the red line and Reload stays. Only a reload that then fails adds the panel, at the end of the window's content, 12 px from what is above it. A photo that no longer exists is the red line "This photo is no longer available.", with no Reload and no Try again, and Save is disabled.
- **Calendar controls** — On the Calendar the panel sits under the heading and its Year, Month and Week switch, 16 px above the date controls, in all three views, and the date controls and the season buttons stay at full strength.
- **Bookings and Departments** — On Bookings the panel sits under the Date field, 12 px above the kept bookings; a refused row action's floating red box sits 12 px under the panel, at the top of the list, where it may cover the first booking. When Seat is refused because of a table the booking holds, the box names that table, in the till's words: "Guests are still at T8." («T8 todavía tiene clientes.»), "T8 needs clearing." («T8 está por recoger.») or "T8 needs moving." («T8 está por mover.»). Any other refusal about one of its tables starts with the table's saved name and a colon: "T8: That table is off today's plan." («T8: Esa mesa está quitada hoy.»). On Departments the panel sits under the page heading and Add department, 12 px above the kept list, at every width.
- **Prep stations** — On Prep stations it sits under the tabs and Add a station, 12 px above the open tab's content, on both tabs; on Routes the search, the colour key and the grid stay at full strength. A failed check of which passes cover the stations shows its own panel in the same place, above the stations' own panel and 12 px from it. When both cannot reach the box, one panel speaks for both and its Try again repeats both. Before the stations have loaded, the panels sit under the page heading, 12 px apart and 12 px above any grey shapes.

### List rows

- **On a phone, Products and Floor plans:** a product's row has no Available switch; turning a product off or on is in its ⋮ menu. Floor plans is one row per set, with its periods; its zone count, such as "2 zones", opens the zones in place under it, one row per zone with its table count. A zone the person can edit ends in › and opens its plan.
- **Products' Tree on a phone:** one row per category, product and variant, each level starting 12 px further in. The count under the name ("2 variants") is the only thing that opens a branch; an empty category's count is plain grey text. The price sits beside the name, or below it at the right where a narrow list would squeeze the name. The photo or colour square sits before ⋮.
- **Owner decision:** the Available switch in ⋮ and zones through the set, 7 Dec 2026; zones opening in place, 11 Dec 2026; the Tree, 8 Dec 2026, and its build, 10 Dec 2026 ([receipts](../developers/design-decisions.md#list-rows)).
- **Periods on a phone:** a running period's **Now** sits at the end of its row, in the status place,
  never after the name; the list holds one department's periods, so it has no department row. A
  department with none shows **No periods** in the list's frame. **Closed now** is on the
  Departments list.
  The menus are one grey line joined by " · ": the customer menu, then each zone that has its own
  ("Terrace: Terrace menu"), then "Staff-only menus:" and their names. The wide table puts the
  zones' menus after the customer menu, in the same column (lane P's read, not an owner decision;
  A1523).
- **Owner decision:** Now at the row's end, 11 Dec 2026; one department's periods in its own tab, 27 Dec 2026 (A2523, round 7), which replaces §1–§2 of `2026-12-01-periods-headings-and-now.md` for Closed now and No periods ([receipts](../developers/design-decisions.md#list-rows)).
- **The Departments list:** one row for each department, with Name, Zones (by name, joined by commas)
  and Now ("Lunch until 16:00" or "Closed now"). A department with no zones says "No zones yet." On
  a phone, the name in bold, then any setup note, the zones and Now, each on its own line, with ⋮ at
  the right. Zones are not rows here and nothing is dragged. Owner, 27 Dec 2026 (A2523, round 7);
  "No zones yet.", muted in the wide table, is lane P's drawing, not an owner decision.
- **A department's page:** a "Departments" link on its own line, the department's name, then tabs in
  one row at every width, phones included; they do not become sections as on Device profiles. Where
  the tabs do not fit, the row slides and fades at its edges, and the chosen tab is kept in view. The
  page itself scrolls, with the tabs held at its top and Cancel and Save at its bottom; nothing on
  the page is drawn over them. The bottom row's background and line run across the page; Cancel and
  Save stay at the form's width. Changing tabs asks nothing; leaving the department with unsaved
  changes asks first.
  The department's zones are rows on Details: the zone's name, its Service (Table service or Counter
  service) and a bin at the right edge. The names, the Service buttons and the right edge line up in
  every row; on a phone, Service stands under the name. A refusal wraps under its own field and moves
  nothing else in the row. Add zone adds an empty row with neither service chosen; both the name and
  the service are required. A zone never takes its service from the department, and the department
  has no such choice. Rows are saved with the page. An unsaved row has a Remove button, which takes
  it away at once and offers Undo above Cancel and Save. A saved zone's bin asks, then deletes at once
  and keeps everything else as typed. Table service shows only when the department has a saved table
  zone, and Counter service only when it has a saved counter; Online collection follows the same rule,
  once guests can order. Online table orders follows Table service, under the same condition, and stays hidden until guests can order. With two or more counters, Counter
  service ends with By zone: each folded section says "Same as the department" or names what differs.
  A counter can still take when customers pay and the numbered ticket from its department. The Service
  buttons on Details say «De mesa | En mostrador» in Spanish and «De mesa | De mostrador» in Galician;
  the tabs keep their full names. Owner, 27 Dec 2026 (A2523, round 7); Undo, tabs following the saved
  zones, how the rows line up and the short button words are lane P's drawings and reads, not owner
  decisions (#7664); what is held in view, lane P's reads 1 to 3, not an owner decision
  (#7600).
  A department cannot be deleted while it has a Booked booking dated today or later, or a Seated one
  from any day. Its Delete window gives them in one line, earliest first: "Bookings in this
  department: Alex Martin · Sun 3 Jan 14:30, …". After four guests it ends "and 12 more". A zone's
  Delete window gives each booking that stops it a line of its own, with the date written the same
  way. A date never breaks over two lines.
- **Periods and Floor plans in a department:** two of its tabs, no longer pages in the sidebar;
  Search pages finds both. Floor plans shows only when the department has a table zone. Add period
  and Add set stand beside the tab's sentence, at the right when wide and under it on a phone, not
  at the end of the tab row, because the row is full (owner, 27 Dec 2026 21:31, "both fine"). With
  help switched on, the "?" follows the sentence. An opened period stands under the tabs: a
  "Periods" link, its name at 18 px, its fields, and its own Cancel and Save at the form's width.
  Changing tabs keeps it open as typed. Its Periods link, its Cancel, Cancel on any other tab of the
  department and leaving the department ask first when it has unsaved changes, an exception to
  Cancel's rule under "Unsaved changes". After a new period is saved, Calendar opens so its hours
  can be set; when the department has unsaved changes, the list of periods opens instead and those
  changes are kept. A floating red box over either list never covers the tabs, and is never drawn
  over by them where it stops below them; on the wide Floor plans table it scrolls away with the
  list. Owner, 27 Dec 2026 21:29, round 7; what asks first is the drawing's proposal, and Cancel on
  the other tabs, where a saved period leads and the red box's place are lane P's reads, not owner
  decisions. A person who may only look has these two tabs alone, with no Add, no ⋮ and rows that do
  not open; each row of their Departments list ends with a › under a blank heading (lane P's
  drawing, not an owner decision) (A2523).
  Under the plans, Table types is a second list with its own small heading: rows at a form's width
  (36rem) at every screen size, each with the name, its seats under it, how many tables use it at
  the end, and ⋮. Add table type stands under the list. Its window shows three joined tables with
  their chairs, and how many guests two and three seat (owner, 30 Dec 2026; A2630, #7878). On a wide
  screen Seats and Seats lost per joined side share a line, with Seats the narrower so that the
  longer label fits in every language; on a phone they stack. While a number is wrong, the picture
  is blank and keeps its space. (The narrower box and the blank picture are as built, not owner
  decisions.)
- **Setup notes on Departments, at every width:** a department's notes stand under its name in the
  list, a zone's under its row on the department's Details; an amber dot, then a sentence with a teal
  link to the fix. "Set up the tax-agency description" is the one note that is a link as a whole,
  level with its dot and about 25 px tall: a plain click opens the department at its description,
  and a new tab opens the department's Details (A2221, #6733; the
  watcher, 21 Dec 2026 22:59; inside the owner's real-links decision of 4 Dec 2026).
- **Owner decision:** 12 Dec 2026 ([receipts](../developers/design-decisions.md#list-rows)).
- **Extras and Options on a phone:** the list's name, with Active or Disabled at the end, then grey
  details joined by " · ": the products or options it offers, then "Used by:" and the product count,
  or "Not used". An extras list with no products starts at its use. The count is a small teal
  underlined link that opens the window listing those products. It stays on one line with its label
  and can be pressed over about 27 px, from 4 px above its words to 8 px below, one of the small
  targets listed in `docs/developers/design-system.md`.
- **Decision, Extras and Options:** the owner's phone rows of 7 Dec 2026 ([DESIGN.md](../../DESIGN.md#list-rows), "List rows"); the count's size, the watcher, 12 Dec 2026 ([receipts](../developers/design-decisions.md#list-rows)).
- **Menus and Set menus on a phone:** a menu is its name, with its state at the end, then grey
  details joined by " · ": when it was published, "Main menu:" and "Staff menus:" with their periods,
  and "Online:" with its address. "Unpublished changes" (amber dot) and the price clashes (red dot)
  are links on a line below, side by side where they fit, about 31 px tall. A set menu is its name,
  with its price at the end, then "Offered on:" and its menus, or "Not on any menu". The period,
  online and menu links are as tall as their text. Both sizes are listed in
  `docs/developers/design-system.md`.
- **Owner decision:** 12 Dec 2026 ([receipts](../developers/design-decisions.md#list-rows)).
- **Opened from a product:** an attached Extra or Option list, and an option opened from a product, have no address under the product. A new tab (Ctrl or Cmd click, or a middle click) opens the list or option on its own page in Extras or Options; a plain click still opens it in place over the product. This is the one exception to "a row that opens an item is a link to that item's address".
- **Decision:** the watcher, 7 Dec 2026, inside the owner's ask of 4 Dec 2026 (`2026-12-04-items-open-as-links-design.md` §1) ([receipts](../developers/design-decisions.md#list-rows)).
- **Prep stations on a phone:** the Stations tab's rows are in "Staff roles, Access roles and Prep stations on a phone" in [dashboard.md](dashboard.md#list-rows).

### A booking's window (Dashboard)

- **Layout:** Date and Time, Until and Party size, Name and Phone, and Email and Guest's language stand in pairs at every width, in that order, then the Allergies switch. Notes, Department (Current drawings, "Department in the booking window") and Table take the full width.
- **Until** fills in as soon as Date and Time are valid, and follows them. An end a person set stays when the date, time or party changes, until it no longer comes after the start. Cleared, it fills in again on leaving the field. Half a time reads "Enter a valid time."
- **The guest's fields:** Guest's language is required once there is an email, and is saved without one too. Switched on, Allergies has the red star and shows the 14 allergen buttons, and at least one is required. After a failed Save with none chosen, its name turns red with no sentence. Switching it off is how to say nothing. No cereals or nuts are asked.
- **The line under Date and Time:** one small line says in grey which evening a booking after midnight belongs to, "Night of Wed 30 Dec" («Noche del mié 30 dic»), or in amber "This time has passed." («Esta hora ya ha pasado.»), never both. A booking already saved shows the amber line only once its date or time changes. Saving stays possible.
- **An end that is lost:** when a new date or time would lose an end that somebody set, a grey line under that one says "Waitron will choose the end time (was 23:30)." («Waitron elegirá la hora de fin (antes, 23:30).»), and Until shows the end Waitron chooses. A set end that still fits stays, with no line.
- **The Table list:** "Waitron chooses" («Waitron elige»), then, with several zones, "Waitron chooses in Terrace" for each zone in name order, then the tables with their seats: "Table 1 · 2 seats". Several tables can be chosen, all in one zone. Zones with counter service and their tables are not listed, and neither are zones closed at the booking's time and their tables, except a table already chosen. The zone a booking was saved with is always listed.
- **The closed Table field** names the tables, "Waitron chooses: Table 5, Table 6", and wraps rather than cuts. A booking whose table staff chose, but which holds none now, reads "No table". When a change would give staff's own table back, the field names only the table, "Terrace 3"; when Waitron would give another, it reads "Waitron chooses: Table 12".
- **A taken table** shows an amber box under Table, "Table 4 is booked 20:30–22:30 for Hugo Marín. Table 7 is free.", with Use Table 7, and Save reads Save anyway. A party without a booking reads "Table 4 is in use."
- **No table is free:** the box reads "No table is free for 6 at 20:30." When Waitron looked in only some of the zones with tables, because the guest asked for one or the painted hours leave some out, it names those it looked in, in name order: "No table is free in Dining and Terrace for 6 at 20:30." It has no button, and Save stays Save. A department without tables shows no box.
- **Refused, in red under Table:** "Table 5 and Table 11 are in different zones.", "Table 4 isn't on Dinner's floor plan.", "Terrace is closed at that time." The last two come only when the tables, date or time change.
- **"Also booked"** ([till-floor.md](till-floor.md)) shows only for tables a person chose, and leaves out the booking the amber box names.
- **While the box answers,** the last answer stays until the next one arrives, except when Table changes. When an answer is lost, the failed-load panel stands under Table with Try again, the end and tables stay, the amber box goes, and Save stays usable.
- Fewer seats than guests gives no warning.
